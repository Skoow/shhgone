//! Entrer dans le compte : inscription, passkey, clé de récupération, code d'un autre téléphone, geste.
//! Rien ici ne change la tête : chaque cérémonie rend ce qu'elle a obtenu.
use crate::coffret::{Cle, tirer};
use crate::flux::{Lien, Preuve, Recue};
use crate::trame::Secret;
use serde_json::{Value, json};
use shhdrop_core::cles::{self, Enveloppe, compte_par_recup, enveloppe_prf, enveloppe_recup};
use shhdrop_core::compte::{CleRecup, entree_prf};
use shhdrop_core::encoding::b64u;
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::annuaire::{self, Corps, Erreur, Methode, Requete};
use shhdrop_messagerie::coffres::Langue;
use shhdrop_messagerie::compte::{self, Appareil, Entree, Ouverte, Ouvre};
use shhdrop_messagerie::hasard;
use shhdrop_messagerie::inscription::{self, Fin, Inscription, Prf};
use zeroize::Zeroizing;

/// Mot court rendu à l'écran : jamais un contenu, un identifiant ni un texte du serveur.
pub type Mot = &'static str;
type Resultat<T> = Result<T, Mot>;

/// Le serveur refuse une preuve rendue en moins de 3 s.
const PREUVE_MS: u64 = 3_100;
/// Il l'oublie après 10 min.
const PREUVE_VIE_MS: u64 = 8 * 60_000;
const SOLUTIONS_MAX: u64 = 10_000_000;
const ESSAIS: u64 = 5;

#[derive(Clone)]
pub struct Reglage {
    pub hote: String,
    /// Clé publique de la puce.
    pub puce: [u8; 65],
}

/// Entré : de quoi ouvrir le compte ici.
pub struct Entre {
    pub session: Zeroizing<String>,
    pub h: [u8; 16],
    pub k_compte: Cle,
    /// Passkey qui rouvre le compte, et ses enveloppes.
    pub passkey: Option<(Vec<u8>, Vec<Enveloppe>)>,
    pub par_cle: bool,
    /// Le compte était sur un autre téléphone : ce que celui-ci en gardait est dépassé.
    pub remplace: bool,
}

/// Ce qui attend le code donné par l'ancien téléphone.
pub struct Attente {
    jeton: Zeroizing<[u8; 32]>,
    fin_ms: u64,
    moyen: Moyen,
}

enum Moyen {
    Passkey(Secret),
    Cle(CleRecup),
}

pub enum Passage {
    Entre(Entre),
    Code(Attente),
    /// Ce que ce téléphone garde se rouvre, sans le serveur (D42-303).
    Ici(Cle, Sans),
    Banni(Banni),
}

/// Pourquoi le compte s'ouvre sans le serveur.
pub enum Sans {
    Reseau,
    /// Le serveur ne connaît plus sa passkey.
    Compte,
    Banni(Banni),
}

/// De quoi contester (D42-286).
pub struct Banni {
    pub numero: String,
    pub motif: u8,
    /// Jour de l'effacement, « AAAA-MM-JJ » ; `None` : déjà effacé.
    pub efface: Option<String>,
    pub pseudo: Option<String>,
}

fn banni(r: &Recue, moyen: &Moyen) -> Option<Banni> {
    let b = compte::lire_banni(&r.lue())?;
    let profil = b.coffre.and_then(|c| {
        let k = match (&c.par, moyen) {
            (Ouvre::Passkey { enveloppes, .. }, Moyen::Passkey(cred)) => {
                compte::rouvrir(&c.h, cred, enveloppes)
            }
            (Ouvre::Cle { enveloppe }, Moyen::Cle(recup)) => {
                compte_par_recup(&c.h, recup, enveloppe).ok()
            }
            _ => None,
        };
        c.profil(&k?)
    });
    Some(Banni {
        numero: b.numero,
        motif: b.motif,
        efface: b.efface,
        pseudo: profil.map(|p| p.pseudo),
    })
}

/// De quoi rouvrir ce que ce téléphone garde : le compte, sa passkey et ses enveloppes.
pub type Gardee = ([u8; 16], (Vec<u8>, Vec<Enveloppe>));

pub fn mot(e: &Erreur) -> Mot {
    match e {
        Erreur::ReponseInvalide => "interne",
        Erreur::Serveur { statut: 429, .. } => "limite",
        Erreur::Serveur { statut: 500.., .. } => "reseau",
        Erreur::Serveur { code, .. } if code == "pseudo_pris" => "pris",
        Erreur::Serveur { .. } => "refuse",
    }
}

fn recue(r: Option<Recue>) -> Resultat<Recue> {
    r.ok_or("reseau")
}

// ---------------------------------------------------------------- preuve anti-robot

/// Cherche une preuve d'avance, pour que la personne n'attende pas.
pub async fn prevoir(l: Lien) {
    if l.prendre().preuve.is_some() {
        return;
    }
    let p = chercher(&l).await;
    l.prendre().preuve = p.ok();
}

async fn chercher(l: &Lien) -> Resultat<Preuve> {
    let q = Requete {
        methode: Methode::Get,
        route: "captcha".to_owned(),
        session: false,
        corps: Corps::Aucun,
        jeton: None,
    };
    let r = recue(l.http(q).await)?;
    let des = l.prendre().t + PREUVE_MS;
    resoudre(&r, des).ok_or("refuse")
}

fn resoudre(r: &Recue, des: u64) -> Option<Preuve> {
    let d: Value = serde_json::from_slice(&r.corps).ok()?;
    let (sel, defi) = (d["salt"].as_str()?, d["challenge"].as_str()?);
    let max = d["maxNumber"].as_u64()?.min(SOLUTIONS_MAX);
    let mut voulu = [0; 32];
    if defi.len() != 64 {
        return None;
    }
    for (o, x) in voulu.iter_mut().zip(defi.as_bytes().as_chunks::<2>().0) {
        *o = u8::from_str_radix(str::from_utf8(x).ok()?, 16).ok()?;
    }
    let n = (0..=max).find(|n| sha256(format!("{sel}{n}").as_bytes()) == voulu)?;
    let p = json!({ "algorithm": d["algorithm"], "challenge": defi, "number": n, "salt": sel,
        "signature": d["signature"] });
    Some(Preuve {
        altcha: base64(p.to_string().as_bytes()),
        shown_at: d["shown_at"].as_str()?.to_owned(),
        des,
    })
}

/// base64 ordinaire, bourrage compris, que demande ALTCHA.
fn base64(o: &[u8]) -> String {
    let mut s = b64u(o).replace('-', "+").replace('_', "/");
    while !s.len().is_multiple_of(4) {
        s.push('=');
    }
    s
}

async fn preuve(l: &Lien) -> Resultat<Preuve> {
    let prete = {
        let mut p = l.prendre();
        let t = p.t;
        p.preuve.take().filter(|x| t < x.des + PREUVE_VIE_MS)
    };
    let p = match prete {
        Some(p) => p,
        None => chercher(l).await?,
    };
    l.attendre(p.des).await;
    Ok(p)
}

/// Preuve jointe à une demande d'entrée dans un groupe.
pub async fn preuve_groupe(l: Lien) -> Resultat<Vec<u8>> {
    let p = preuve(&l).await?;
    Ok(json!({ "altcha": p.altcha, "shown_at": p.shown_at })
        .to_string()
        .into_bytes())
}

fn champs(p: &Preuve) -> compte::Preuve<'_> {
    compte::Preuve {
        altcha: &p.altcha,
        hp: "",
        shown_at: &p.shown_at,
    }
}

async fn appareil(l: &Lien, r: &Reglage, defi: &[u8]) -> Resultat<Appareil> {
    let s = l.signer(compte::a_signer(defi)).await.ok_or("interne")?;
    Appareil::signe(r.puce, &s).ok_or("interne")
}

// ---------------------------------------------------------------- compte neuf

/// Nom libre ? L'étape d'inscription commence avec le premier essai et sert aux suivants ; échue, une
/// autre la remplace.
pub async fn libre(
    l: Lien,
    deja: Option<Inscription>,
    nom: String,
) -> (Option<Inscription>, Resultat<bool>) {
    if let Some(mut i) = deja {
        match nom_libre(&l, &mut i, &nom).await {
            Err("refuse") => {}
            r => return (Some(i), r),
        }
    }
    match commencer(&l).await {
        Ok(mut i) => {
            let r = nom_libre(&l, &mut i, &nom).await;
            (Some(i), r)
        }
        Err(e) => (None, Err(e)),
    }
}

async fn nom_libre(l: &Lien, i: &mut Inscription, nom: &str) -> Resultat<bool> {
    let Ok(q) = i.pseudo(nom) else {
        return Ok(false);
    };
    let r = recue(l.http(q).await)?;
    Inscription::lire_pseudo(&r.lue()).map_err(|e| match e {
        inscription::Erreur::Serveur(e) => mot(&e),
        _ => "interne",
    })
}

async fn commencer(l: &Lien) -> Resultat<Inscription> {
    let p = preuve(l).await?;
    let r = recue(l.http(compte::inscrire(&champs(&p))).await)?;
    Inscription::ouvrir(&r.lue()).map_err(|e| match e {
        inscription::Erreur::Serveur(e) => mot(&e),
        _ => "interne",
    })
}

/// Crée la passkey ; rend la clé de récupération, à montrer une fois. Le compte n'existe pas encore.
pub async fn creer(l: Lien, mut i: Inscription) -> (Inscription, Resultat<Zeroizing<String>>) {
    let r = passkey_neuve(&l, &mut i).await.map(|()| i.cle());
    (i, r)
}

async fn passkey_neuve(l: &Lien, i: &mut Inscription) -> Resultat<()> {
    let options = i.options().map_err(|_| "interne")?;
    let cred = l.passkey("creer", &options).await.ok_or("abandon")?;
    if let Prf::Demander(o) = i.passkey(&cred).map_err(|_| "interne")? {
        let cred = l.passkey("obtenir", &o).await.ok_or("abandon")?;
        i.geste(&cred).map_err(|_| "interne")?;
    }
    Ok(())
}

/// La personne dit avoir noté sa clé : le compte se crée. Une réponse perdue se redemande, la même
/// étape n'en crée qu'un. L'inscription revient si elle peut encore servir.
pub async fn finir(
    l: Lien,
    r: Reglage,
    mut i: Inscription,
) -> (Option<Inscription>, Resultat<Entre>) {
    let cle = i.cle();
    i.verifier(&cle);
    let a = match appareil(&l, &r, i.etape()).await {
        Ok(a) => a,
        Err(e) => return (Some(i), Err(e)),
    };
    let Ok(q) = i.fin("Téléphone", Langue::Fr, &a) else {
        return (Some(i), Err("interne"));
    };
    for essai in 1..=ESSAIS {
        let rep = l.http(q.clone()).await;
        let c = match i.lire_fin(rep.as_ref().map(Recue::lue).as_ref()) {
            Fin::Cree(c) => c,
            Fin::Perdue => {
                let t = l.prendre().t;
                l.attendre(t + essai * 1_000).await;
                continue;
            }
            Fin::Connecter => match connecter(&l, &r).await {
                Ok(o) => match i.rejointe(&o.0) {
                    Ok(c) => c,
                    Err(_) => return (None, Err("interne")),
                },
                Err(e) => return (Some(i), Err(e)),
            },
            Fin::Refusee(e) => return (Some(i), Err(mot(&e))),
        };
        let e = Entre {
            session: c.session,
            h: c.h,
            k_compte: c.k_compte,
            passkey: None,
            par_cle: false,
            remplace: false,
        };
        return (None, Ok(e));
    }
    (Some(i), Err("reseau"))
}

// ---------------------------------------------------------------- entrer

async fn connexion(l: &Lien, r: &Reglage, c: Option<Recue>) -> Resultat<(Recue, Secret)> {
    let c = recue(c)?;
    let c = compte::lire_ceremonie(&c.lue()).map_err(|e| mot(&e))?;
    let cred = l.passkey("obtenir", &avec_prf(&c.options)?).await;
    let cred = cred.ok_or("abandon")?;
    let p = preuve(l).await?;
    let a = appareil(l, r, &c.etape).await?;
    let q = compte::connecter_fin(&c.etape, &cred, &champs(&p), &a).map_err(|_| "interne")?;
    Ok((recue(l.http(q).await)?, cred))
}

async fn connecter(l: &Lien, r: &Reglage) -> Resultat<(Box<Ouverte>, Secret)> {
    let (e, cred) = connexion(l, r, l.http(compte::connecter()).await).await?;
    match compte::lire_entree(&e.lue()).map_err(|e| mot(&e))? {
        Entree::Ouverte(o) => Ok((o, cred)),
        Entree::Code { .. } => Err("code"),
    }
}

/// Par la passkey, avec le serveur ; `ici` : le compte de ce téléphone, qui s'ouvre aussi sans réseau.
pub async fn par_passkey(l: Lien, r: Reglage, ici: Option<Gardee>) -> Resultat<Passage> {
    let c = l.http(compte::connecter()).await;
    if let (None, Some((h, passkey))) = (&c, &ici) {
        let k = deverrouiller(l, r, *h, passkey.clone()).await;
        return k.map(|k| Passage::Ici(k, Sans::Reseau));
    }
    let (e, cred) = connexion(&l, &r, c).await?;
    let ici = ici.and_then(|(h, (_, enveloppes))| compte::rouvrir(&h, &cred, &enveloppes));
    let moyen = Moyen::Passkey(cred);
    let banni = banni(&e, &moyen);
    match (compte::lire_entree(&e.lue()), ici, banni) {
        (Err(_), Some(k), Some(b)) => Ok(Passage::Ici(k, Sans::Banni(b))),
        (Err(Erreur::Serveur { code, .. }), Some(k), None) if code == "identifiants" => {
            Ok(Passage::Ici(k, Sans::Compte))
        }
        (Err(_), None, Some(b)) => Ok(Passage::Banni(b)),
        (e, ..) => passer(e.map_err(|e| mot(&e))?, moyen),
    }
}

/// Par la clé de récupération, dont seule la clé d'accès part.
pub async fn par_cle(l: Lien, r: Reglage, saisie: Zeroizing<String>) -> Resultat<Passage> {
    let recup = CleRecup::lire(&saisie).map_err(|_| "refuse")?;
    let p = preuve(&l).await?;
    let a = appareil(&l, &r, &compte::defi_recup(&p.altcha)).await?;
    let q = compte::recuperer(&recup.acces(), &champs(&p), &a);
    let e = recue(l.http(q).await)?;
    let moyen = Moyen::Cle(recup);
    if let Some(b) = banni(&e, &moyen) {
        return Ok(Passage::Banni(b));
    }
    passer(compte::lire_entree(&e.lue()).map_err(|e| mot(&e))?, moyen)
}

/// Le code donné par l'ancien téléphone ; faux, il se retape.
pub async fn par_code(
    l: Lien,
    a: Attente,
    code: String,
    maintenant: u64,
) -> (Option<Attente>, Resultat<Entre>) {
    if maintenant >= a.fin_ms {
        return (None, Err("absent"));
    }
    let Some(r) = l.http(compte::entrer_par_code(&a.jeton, &code)).await else {
        return (Some(a), Err("reseau"));
    };
    match compte::lire_entree(&r.lue()) {
        Ok(Entree::Ouverte(o)) => {
            let e = entrer(*o, &a.moyen).map(|e| Entre {
                remplace: true,
                ..e
            });
            (None, e)
        }
        Ok(Entree::Code { .. }) => (None, Err("interne")),
        Err(Erreur::Serveur { statut: 404, .. }) => (None, Err("absent")),
        Err(e) => (Some(a), Err(mot(&e))),
    }
}

fn passer(e: Entree, moyen: Moyen) -> Resultat<Passage> {
    Ok(match e {
        Entree::Ouverte(o) => Passage::Entre(entrer(*o, &moyen)?),
        Entree::Code { jeton, fin_ms } => Passage::Code(Attente {
            jeton,
            fin_ms,
            moyen,
        }),
    })
}

fn entrer(o: Ouverte, moyen: &Moyen) -> Resultat<Entre> {
    let (k, passkey, par_cle) = match (o.par, moyen) {
        (
            Ouvre::Passkey {
                cred_id,
                enveloppes,
            },
            Moyen::Passkey(cred),
        ) => {
            // Passkey sans sortie PRF : seule la clé de récupération rouvre le compte.
            let k = compte::rouvrir(&o.h, cred, &enveloppes).ok_or("clef")?;
            (k, Some((cred_id, enveloppes)), false)
        }
        (Ouvre::Cle { enveloppe }, Moyen::Cle(recup)) => {
            let k = compte_par_recup(&o.h, recup, &enveloppe).map_err(|_| "interne")?;
            (k, None, true)
        }
        _ => return Err("interne"),
    };
    Ok(Entre {
        session: o.session,
        h: o.h,
        k_compte: k,
        passkey,
        par_cle,
        remplace: false,
    })
}

// ---------------------------------------------------------------- gestes

/// Options du serveur, avec l'entrée PRF du compte.
fn avec_prf(options: &str) -> Resultat<String> {
    let mut o: Value = serde_json::from_str(options).map_err(|_| "interne")?;
    if !o["extensions"].is_object() {
        o["extensions"] = json!({});
    }
    o["extensions"]["prf"] = json!({ "eval": { "first": b64u(&entree_prf()) } });
    Ok(o.to_string())
}

/// Ouvre le compte de ce téléphone par sa passkey, sans réseau : rien n'en part.
pub async fn deverrouiller(
    l: Lien,
    r: Reglage,
    h: [u8; 16],
    passkey: (Vec<u8>, Vec<Enveloppe>),
) -> Resultat<Cle> {
    let defi = tirer().map_err(|_| "interne")?;
    let o = json!({ "challenge": b64u(&*defi), "rpId": r.hote, "userVerification": "required",
        "allowCredentials": [{ "type": "public-key", "id": b64u(&passkey.0) }] });
    let cred = l.passkey("obtenir", &avec_prf(&o.to_string())?).await;
    let cred = cred.ok_or("abandon")?;
    compte::rouvrir(&h, &cred, &passkey.1).ok_or("refuse")
}

/// Geste vérifié par le serveur ; rend la passkey, ses enveloppes et la réponse du système. `None` : le
/// compte n'a aucune passkey.
async fn geste(l: &Lien) -> Resultat<Option<(Vec<u8>, Vec<Enveloppe>, Secret)>> {
    let r = recue(l.http(compte::geste()).await)?;
    let Some(c) = compte::lire_geste(&r.lue()).map_err(|e| mot(&e))? else {
        return Ok(None);
    };
    let cred = l.passkey("obtenir", &avec_prf(&c.options)?).await;
    let cred = cred.ok_or("abandon")?;
    let q = compte::geste_fin(&c.etape, &cred).map_err(|_| "interne")?;
    let r = recue(l.http(q).await)?;
    let enveloppes = compte::lire_enveloppes(&r.lue()).map_err(|e| mot(&e))?;
    let (id, _, _) = compte::passkey_lue(&cred).map_err(|_| "interne")?;
    Ok(Some((id, enveloppes, cred)))
}

pub async fn prouver(l: Lien) -> Resultat<(Vec<u8>, Vec<Enveloppe>)> {
    let (id, enveloppes, _) = geste(&l).await?.ok_or("absent")?;
    Ok((id, enveloppes))
}

/// Passkey de ce téléphone, après une entrée par la clé ; rend ce qui rouvrira le compte.
pub async fn ajouter_passkey(l: Lien, h: [u8; 16], k: Cle) -> Resultat<(Vec<u8>, Vec<Enveloppe>)> {
    let r = recue(l.http(compte::creer_passkey()).await)?;
    let c = compte::lire_ceremonie(&r.lue()).map_err(|e| mot(&e))?;
    let cred = l.passkey("creer", &avec_prf(&c.options)?).await;
    let cred = cred.ok_or("abandon")?;
    let (id, prf, _) = compte::passkey_lue(&cred).map_err(|_| "interne")?;
    let sceller =
        |id: &[u8], prf: Cle| enveloppe_prf(&hasard(), &h, id, &prf, &k).map_err(|_| "interne");
    let env = prf.map(|prf| sceller(&id, prf)).transpose()?;
    let q = compte::creer_passkey_fin(&c.etape, &cred, env.as_ref(), None);
    let r = recue(l.http(q.map_err(|_| "interne")?).await)?;
    annuaire::lire_rien(&r.lue()).map_err(|e| mot(&e))?;
    if let Some(env) = env {
        return Ok((id, vec![env]));
    }
    // La création n'a pas donné la sortie PRF : un geste la donne.
    let (id, _, cred) = geste(&l).await?.ok_or("interne")?;
    let (_, prf, _) = compte::passkey_lue(&cred).map_err(|_| "interne")?;
    let env = sceller(&id, prf.ok_or("absent")?)?;
    let r = recue(l.http(compte::enveloppe(&env)).await)?;
    annuaire::lire_rien(&r.lue()).map_err(|e| mot(&e))?;
    Ok((id, vec![env]))
}

/// Clé de récupération neuve ; l'ancienne ne vaut plus rien. Après un geste. Une réponse perdue se
/// redemande : le serveur accepte une clé qu'il a déjà. Faux : toujours sans réponse, il a pu la prendre ;
/// la personne garde les deux.
pub async fn nouvelle_cle(l: Lien, h: [u8; 16], k: Cle) -> Resultat<(Zeroizing<String>, bool)> {
    let (q, montree) = {
        let p = hasard();
        let recup = CleRecup::new(cles::tirer(&p).map_err(|_| "interne")?);
        let env = enveloppe_recup(&p, &h, &recup, &k).map_err(|_| "interne")?;
        let q = compte::renouveler_cle(&recup.verificateur(), &env);
        (q, recup.affichage())
    };
    for essai in 1..=ESSAIS {
        let r = l.http(q.clone()).await;
        match r.map(|r| annuaire::lire_rien(&r.lue())) {
            Some(Ok(_)) => return Ok((montree, true)),
            Some(Err(e)) if essai == 1 && mot(&e) != "reseau" => return Err(mot(&e)),
            _ => {}
        }
        let t = l.prendre().t;
        l.attendre(t + essai * 1_000).await;
    }
    Ok((montree, false))
}

/// Supprime le compte, sans retour. Après un geste.
pub async fn supprimer(l: Lien) -> Resultat<()> {
    let q = Requete {
        methode: Methode::Post,
        route: "account/delete".to_owned(),
        session: true,
        corps: Corps::Json(Zeroizing::new(b"{}".to_vec())),
        jeton: None,
    };
    let r = recue(l.http(q).await)?;
    annuaire::lire_rien(&r.lue()).map_err(|e| mot(&e))
}

/// Code pour connecter un autre téléphone. Après un geste.
pub async fn code(l: Lien) -> Resultat<(String, u64)> {
    let r = recue(l.http(compte::code_telephone()).await)?;
    compte::lire_code(&r.lue()).map_err(|e| mot(&e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resout_la_preuve_anti_robot() {
        let hex = |o: &[u8]| -> String { o.iter().map(|x| format!("{x:02x}")).collect() };
        let defi = hex(&sha256(b"sel1234"));
        let corps = |defi: &str, max: u64| {
            let v = json!({ "algorithm": "SHA-256", "challenge": defi, "salt": "sel",
                "maxNumber": max, "signature": "s", "shown_at": "x" });
            let corps = v.to_string().into_bytes();
            Recue { statut: 200, corps }
        };
        let p = resoudre(&corps(&defi, 5000), 7).unwrap();
        assert!(p.des == 7 && p.altcha.len() % 4 == 0);
        for r in [corps(&defi, 10), corps("zz", 5000), corps("", 5000)] {
            assert!(resoudre(&r, 7).is_none());
        }
    }

    #[test]
    fn base64_ordinaire() {
        for (o, s) in [(&b"\xFB\xFF"[..], "+/8="), (b"abc", "YWJj"), (b"a", "YQ==")] {
            assert_eq!(base64(o), s);
        }
    }
}
