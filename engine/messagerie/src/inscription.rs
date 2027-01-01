//! Compte créé dans l'app (conception du compte par passkey §3.1, §5.2 ; serveur :
//! `signup/begin`, `username/check`, `signup/finish`). Ordre : [`crate::compte::inscrire`],
//! [`Inscription::ouvrir`], pseudo, passkey, clé notée puis vérifiée, [`Inscription::fin`]. Le compte
//! n'existe qu'après la fin ; rien ici ne se garde sur le disque.
//!
//! Tirées ici, la clé du compte et la clé de récupération ne partent jamais, ni la sortie PRF : seules
//! partent les enveloppes, l'empreinte `v_r` et les coffres scellés.
use crate::annuaire::{self, INVALIDE, Reponse, Requete, objet, tab};
use crate::coffres::{self, Langue, Prive, Profil, Sorte, donnees_authentifiees};
use crate::compte::{Appareil, Ouverte, credential, lire_ceremonie, passkey_lue, poster};
use crate::hasard;
use serde_json::{Value, json};
use shhdrop_core::Error;
use shhdrop_core::cles::{enveloppe_prf, enveloppe_recup, etiquette_passkey, sceller, tirer};
use shhdrop_core::compte::{
    Cle, CleRecup, cle_appareil, cle_prive, cle_profil, entree_prf, pseudo_canon, pseudo_nouveau,
    pseudo_reserve,
};
use shhdrop_core::encoding::b64u;
use zeroize::Zeroizing;

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Erreur {
    Serveur(annuaire::Erreur),
    /// Pseudo refusé (`pseudo_longueur`, `pseudo_caracteres`), ou aléa du système en panne.
    Moteur(Error),
    PseudoReserve,
    /// Réponse du système illisible, ou d'une autre passkey.
    Passkey,
    /// Il manque le pseudo, la passkey ou la clé vérifiée.
    TropTot,
}

impl From<annuaire::Erreur> for Erreur {
    fn from(e: annuaire::Erreur) -> Self {
        Self::Serveur(e)
    }
}

impl From<Error> for Erreur {
    fn from(e: Error) -> Self {
        Self::Moteur(e)
    }
}

type Resultat<T> = Result<T, Erreur>;

pub enum Prf {
    Recue,
    /// Un geste de plus, avec ces options ; puis [`Inscription::geste`]. Rien n'en part.
    Demander(String),
    /// Seule la clé de récupération rouvrira le compte.
    Absente,
}

pub enum Fin {
    Cree(Cree),
    /// Créé ou non : renvoyer [`Inscription::fin`], la même étape ne crée qu'un compte.
    Perdue,
    /// Étape disparue après une réponse perdue : entrer par la passkey ([`crate::compte::connecter`]),
    /// puis [`Inscription::rejointe`] ; 403 `identifiants` : pas de compte, tout recommencer.
    Connecter,
    /// `pseudo_pris` : en changer, passkey et clé restent ; `busy`, `closed` ou une limite : plus
    /// tard, la même étape ; le reste : tout recommencer.
    Refusee(annuaire::Erreur),
}

pub struct Cree {
    pub session: Zeroizing<String>,
    pub h: [u8; 16],
    pub k_compte: Cle,
}

struct Passkey {
    cred: Value,
    id: Vec<u8>,
    prf: Option<Cle>,
}

pub struct Inscription {
    etape: [u8; 32],
    options: Value,
    h: [u8; 16],
    k_compte: Cle,
    recup: CleRecup,
    /// Groupe à retaper, 1 à 8.
    groupe: u8,
    verifiee: bool,
    pseudo: Option<String>,
    passkey: Option<Passkey>,
    perdue: bool,
}

fn eval_prf() -> Value {
    json!({ "eval": { "first": b64u(&entree_prf()) } })
}

impl Inscription {
    /// Réponse à [`crate::compte::inscrire`].
    pub fn ouvrir(r: &Reponse) -> Resultat<Self> {
        let c = lire_ceremonie(r)?;
        let options: Value = serde_json::from_str(&c.options).map_err(|_| INVALIDE)?;
        if !options["extensions"].is_object() {
            return Err(INVALIDE.into());
        }
        let p = hasard();
        Ok(Self {
            etape: c.etape,
            h: tab(options["user"].get("id"))?,
            options,
            k_compte: tirer(&p)?,
            recup: CleRecup::new(tirer(&p)?),
            groupe: tirer::<1>(&p)?[0] % 8 + 1,
            verifiee: false,
            pseudo: None,
            passkey: None,
            perdue: false,
        })
    }

    /// À signer par la puce ([`crate::compte::a_signer`]).
    pub fn etape(&self) -> &[u8; 32] {
        &self.etape
    }

    /// Prend ce pseudo ; la requête demande s'il est libre et le réserve ; [`Self::lire_pseudo`].
    pub fn pseudo(&mut self, saisie: &str) -> Resultat<Requete> {
        self.pseudo = None;
        let pseudo = pseudo_nouveau(saisie)?;
        let canon = pseudo_canon(&pseudo);
        if pseudo_reserve(&canon) {
            return Err(Erreur::PseudoReserve);
        }
        let corps = json!({ "etape": b64u(&self.etape), "p_canon": canon,
            "pseudo": pseudo.to_lowercase() });
        self.pseudo = Some(pseudo);
        Ok(poster("username/check", false, corps))
    }

    pub fn lire_pseudo(r: &Reponse) -> Resultat<bool> {
        let libre = objet(r)?.get("libre").and_then(Value::as_bool);
        Ok(libre.ok_or(INVALIDE)?)
    }

    /// Options de création de la passkey, au nom du pseudo ; puis [`Self::passkey`].
    pub fn options(&self) -> Resultat<String> {
        let pseudo = self.pseudo.as_ref().ok_or(Erreur::TropTot)?;
        let mut o = self.options.clone();
        o["user"]["name"] = json!(pseudo);
        o["user"]["displayName"] = json!(pseudo);
        o["extensions"]["prf"] = eval_prf();
        Ok(o.to_string())
    }

    /// Réponse du système à la création.
    pub fn passkey(&mut self, cred: &[u8]) -> Resultat<Prf> {
        let (id, prf, annoncee) = passkey_lue(cred).map_err(|_| Erreur::Passkey)?;
        let suite = if prf.is_some() {
            Prf::Recue
        } else if annoncee {
            let permise = json!([{ "type": "public-key", "id": b64u(&id) }]);
            let o = json!({ "challenge": b64u(&*tirer::<32>(&hasard())?),
                "rpId": self.options["rp"]["id"], "allowCredentials": permise,
                "userVerification": "required", "extensions": { "prf": eval_prf() } });
            Prf::Demander(o.to_string())
        } else {
            Prf::Absente
        };
        let cred = credential(cred).map_err(|_| Erreur::Passkey)?;
        self.passkey = Some(Passkey { cred, id, prf });
        Ok(suite)
    }

    /// Réponse du système au deuxième geste ; faux : toujours pas de sortie PRF.
    pub fn geste(&mut self, cred: &[u8]) -> Resultat<bool> {
        let (id, prf, _) = passkey_lue(cred).map_err(|_| Erreur::Passkey)?;
        let p = self.passkey.as_mut().filter(|p| p.id == id);
        let p = p.ok_or(Erreur::Passkey)?;
        p.prf = prf;
        Ok(p.prf.is_some())
    }

    /// La clé de récupération à noter, en 8 groupes de 4.
    pub fn cle(&self) -> Zeroizing<String> {
        self.recup.affichage()
    }

    /// Numéro (1 à 8) du groupe à retaper.
    pub fn groupe(&self) -> u8 {
        self.groupe
    }

    /// Le groupe demandé, ou la clé entière.
    pub fn verifier(&mut self, saisie: &str) -> bool {
        let entiere = |r: CleRecup| r.octets() == self.recup.octets();
        let juste = self.recup.groupe_juste(self.groupe, saisie)
            || CleRecup::lire(saisie).is_ok_and(entiere);
        self.verifiee |= juste;
        juste
    }

    /// Crée le compte, avec deux coffres neufs ; [`Self::lire_fin`]. `nom` : celui de la passkey dans
    /// « Mon compte » ; `a` : signature de [`Self::etape`].
    pub fn fin(&self, nom: &str, langue: Langue, a: &Appareil) -> Resultat<Requete> {
        let (Some(pseudo), Some(cle), true) = (&self.pseudo, &self.passkey, self.verifiee) else {
            return Err(Erreur::TropTot);
        };
        let (p, h, k) = (hasard(), &self.h, &self.k_compte);
        let env = match &cle.prf {
            Some(prf) => b64u(&enveloppe_prf(&p, h, &cle.id, prf, k)?),
            None => String::new(),
        };
        let etiquette = etiquette_passkey(&p, &cle_appareil(k), h, &cle.id, nom)?;
        let profil = Profil::nouveau(pseudo.clone(), langue).en_json();
        let corps = json!({
            "etape": b64u(&self.etape),
            "credential": cle.cred,
            "p_canon": pseudo_canon(pseudo),
            "pseudo": pseudo.to_lowercase(),
            "env": env,
            "v_r": b64u(&self.recup.verificateur()),
            "env_r": b64u(&enveloppe_recup(&p, h, &self.recup, k)?),
            "blob_profil": self.coffre(Sorte::Profil, profil)?,
            "blob_prive": self.coffre(Sorte::Prive, Prive::default().en_json())?,
            "persistante": true,
            "cred_etiquette": b64u(&etiquette),
            "appareil": a.json(),
        });
        Ok(poster("signup/finish", false, corps))
    }

    /// Coffre scellé, version 1.
    fn coffre(
        &self,
        sorte: Sorte,
        json: Result<Zeroizing<Vec<u8>>, coffres::Erreur>,
    ) -> Result<String, Error> {
        let cle = match sorte {
            Sorte::Profil => cle_profil(&self.k_compte),
            Sorte::Prive => cle_prive(&self.k_compte),
        };
        let clair = json.and_then(|j| coffres::clair(&j));
        let ad = donnees_authentifiees(sorte, &self.h, 1);
        let (Ok(clair), Ok(ad)) = (clair, ad) else {
            return Err(Error::ChiffrementEchec);
        };
        let c = sceller(&hasard(), cle, &ad, &clair)?;
        let c = c.split_first_chunk();
        let c = c.and_then(|(nonce, c)| coffres::sceller(sorte, 1, nonce, c).ok());
        Ok(b64u(&c.ok_or(Error::ChiffrementEchec)?))
    }

    /// `None` : pas de réponse.
    pub fn lire_fin(&mut self, r: Option<&Reponse>) -> Fin {
        let lue = r.map(|r| {
            let o = objet(r)?;
            match tab::<16>(o.get("h")) {
                Ok(h) if h == self.h => tab::<32>(o.get("session")),
                _ => Err(INVALIDE),
            }
        });
        match lue {
            Some(Ok(s)) => Fin::Cree(self.cree(Zeroizing::new(b64u(&*Zeroizing::new(s))))),
            Some(Err(annuaire::Erreur::Serveur { statut: 404, .. })) if self.perdue => {
                Fin::Connecter
            }
            // Une panne, ou un relais qui répond à sa place, ne dit pas si le compte est créé.
            Some(Err(annuaire::Erreur::Serveur { statut, code }))
                if statut < 500 || code != "internal" && !code.starts_with("http_") =>
            {
                Fin::Refusee(annuaire::Erreur::Serveur { statut, code })
            }
            _ => {
                self.perdue = true;
                Fin::Perdue
            }
        }
    }

    /// Entré par la passkey après une réponse perdue : c'est bien ce compte.
    pub fn rejointe(&self, o: &Ouverte) -> Resultat<Cree> {
        if o.h != self.h {
            return Err(INVALIDE.into());
        }
        Ok(self.cree(o.session.clone()))
    }

    fn cree(&self, session: Zeroizing<String>) -> Cree {
        Cree {
            session,
            h: self.h,
            k_compte: self.k_compte.clone(),
        }
    }
}
