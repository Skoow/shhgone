//! Laissez-passer des boîtes (conception
//! `docs/conception/specs/2026-12-31-laissez-passer-design.md`) : jetons anonymes d'une heure au plus,
//! signés pour la session du compte, un par connexion. Posé entre les connexions (une par identité) et
//! l'app : une ouverture attend ici son laissez-passer, le présente en premier, et le renouvelle sur la
//! connexion ouverte ; le transport n'en voit rien.
//!
//! - Une identité, un jeton : jamais donné à une autre ; gardé avec elle, présenté de nouveau à chaque
//!   reconnexion tant qu'il vaut.
//! - La clé de la session est comparée à celle que la connexion annonce à tous **avant** de présenter
//!   quoi que ce soit : différente, le serveur marque peut-être quelqu'un ; rien n'est présenté.
//! - Renouvelé pendant les 20 premières minutes de la demi-heure suivante, à un moment tiré au
//!   hasard ; chaque connexion présente ensuite le sien à un autre moment.
use crate::annuaire::{self, Reponse, Requete};
use crate::app::Soi;
use crate::conversations::{Action, Cx, Evenement};
use crate::protocole::{self, Recu};
use crate::transport::Signal;
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::jetons;
use std::collections::BTreeMap;
use zeroize::Zeroizing;

/// Une clé signe pendant sa période ; ses jetons valent deux périodes depuis son début.
const PERIODE_MS: u64 = 1_800_000;
const VIE_MS: u64 = 2 * PERIODE_MS;
/// Jetons par demande, toujours : leur nombre ne dit pas celui des identités.
pub const LOT: usize = 6;
const DEMANDE_MS: u64 = 20 * 60_000;
const PRESENTATION_MS: u64 = 8 * 60_000;
/// Un laissez-passer qui finit d'ici là ne sert plus.
const MARGE_MS: u64 = 10_000;
const ATTENTE_MIN: u64 = 10_000;
const ATTENTE_MAX: u64 = 300_000;

struct Passe {
    periode: u64,
    jeton: Vec<u8>,
}

struct Annonce {
    periode: u64,
    /// Période passée, en cours, suivante ; zéros : pas de clé.
    kids: [[u8; 32]; 3],
}

enum Etat {
    /// Connexion demandée, pas encore dite à l'app : aucun laissez-passer.
    Attend,
    /// Ouverte par l'app ; premier message du serveur, une fois reçu.
    Ouverture(Option<Vec<u8>>),
    /// `periode` : laissez-passer présenté ; `a` : heure de présenter le suivant.
    Ouverte {
        periode: u64,
        annonce: Annonce,
        a: Option<u64>,
    },
}

struct Flux {
    connexion: u64,
    etat: Etat,
}

/// Demande partie ; `etats` vide : les clés seules.
struct Demande {
    requete: u64,
    partie: u64,
    periode: u64,
    spki: Vec<u8>,
    etats: Vec<Zeroizing<Vec<u8>>>,
}

pub(crate) enum Sortie {
    Boites(Soi, Action),
    Requete(u64, Requete),
    Reveiller(u64),
}

pub(crate) struct Passes {
    hote: String,
    /// Heure du serveur moins l'horloge monotone, d'après sa dernière réponse d'ici.
    ecart: Option<i64>,
    cles: Vec<(u64, Vec<u8>)>,
    passes: BTreeMap<Soi, Passe>,
    /// Du dernier lot, à aucune identité encore ; jamais gardés sur l'appareil.
    libres: Vec<Passe>,
    flux: BTreeMap<Soi, Flux>,
    demande: Option<Demande>,
    renouveler: Option<u64>,
    /// Après un échec : pas avant cette heure.
    reprise: Option<u64>,
    attente: u64,
    reveil: Option<u64>,
    /// `passes` n'est plus ce que l'appareil garde.
    pub a_garder: bool,
}

/// Entre 0 et `max`, du générateur du système.
fn hasard(max: u64) -> u64 {
    let mut o = [0; 4];
    // Sans aléa : aucun délai, rien d'autre n'en dépend.
    let _ = getrandom::fill(&mut o);
    (u64::from(u32::from_le_bytes(o)) * max) >> 32
}

fn fin(periode: u64) -> u64 {
    periode * PERIODE_MS + VIE_MS
}

impl Passe {
    /// Sa clé est-elle celle que la connexion annonce ? `None` : pas annoncée.
    fn meme_cle(&self, a: &Annonce) -> Option<bool> {
        let i = (self.periode + 1).checked_sub(a.periode)?;
        let kid = a.kids.get(usize::try_from(i).ok()?)?;
        (*kid != [0; 32]).then(|| self.jeton.get(66..98) == Some(&kid[..]))
    }
}

impl Passes {
    /// `gardes` : [`Self::en_json`] ; autre forme : rien.
    pub fn nouveau(hote: String, gardes: Option<&Value>) -> Self {
        let un = |v: &Value| {
            let soi = match v.get(0)? {
                Value::Null => None,
                s => Some(unb64u(s.as_str()?).ok()?.try_into().ok()?),
            };
            let periode = u64::from(u32::try_from(v.get(1)?.as_u64()?).ok()?);
            let jeton = unb64u(v.get(2)?.as_str()?).ok()?;
            (jeton.len() == jetons::JETON_LEN).then_some((soi, Passe { periode, jeton }))
        };
        let gardes = gardes.and_then(|v| v.as_array()?.iter().map(un).collect());
        Self {
            hote,
            ecart: None,
            cles: Vec::new(),
            passes: gardes.unwrap_or_default(),
            libres: Vec::new(),
            flux: BTreeMap::new(),
            demande: None,
            renouveler: None,
            reprise: None,
            attente: ATTENTE_MIN,
            reveil: None,
            a_garder: false,
        }
    }

    pub fn en_json(&self) -> Value {
        let un =
            |(soi, p): (&Soi, &Passe)| json!([soi.map(|id| b64u(&id)), p.periode, b64u(&p.jeton)]);
        self.passes.iter().map(un).collect()
    }

    /// « Se déconnecter ».
    pub fn vider(&mut self) {
        let hote = std::mem::take(&mut self.hote);
        let flux = std::mem::take(&mut self.flux);
        *self = Self {
            flux,
            ..Self::nouveau(hote, None)
        };
    }

    /// Heure du serveur.
    fn heure(&self, cx: &Cx) -> u64 {
        self.ecart
            .map_or(cx.maintenant, |e| cx.t.saturating_add_signed(e))
    }

    /// Le réseau est revenu, ou l'app : l'échec d'avant ne dit plus rien.
    pub fn reessayer(&mut self) {
        (self.reprise, self.attente) = (None, ATTENTE_MIN);
    }

    fn echec(&mut self, cx: &Cx) {
        let a = cx.t + self.attente / 2 + hasard(self.attente / 2);
        self.attente = (self.attente * 2).min(ATTENTE_MAX);
        self.reprise = Some(a);
        self.renouveler = Some(a);
    }

    /// Laissez-passer valable de `soi`, le plus récent qui soit là.
    fn choisir(&mut self, cx: &Cx, soi: Soi) -> bool {
        let h = self.heure(cx) + MARGE_MS;
        let valable = |p: &&Passe| fin(p.periode) > h;
        let sien = self.passes.get(&soi).filter(valable).map(|p| p.periode);
        let libre = self.libres.last().filter(valable).map(|p| p.periode);
        if libre > sien
            && let Some(p) = self.libres.pop()
        {
            self.passes.insert(soi, p);
            self.a_garder = true;
        }
        sien.max(libre).is_some()
    }

    fn jeter(&mut self, soi: Soi) {
        self.a_garder |= self.passes.remove(&soi).is_some();
    }

    /// Clé différente : tout ce qu'elle a signé est jeté.
    fn cle_differente(&mut self, soi: Soi, out: &mut Vec<Sortie>) {
        self.libres.clear();
        self.cles.clear();
        out.push(Sortie::Boites(soi, Action::Signaler(Signal::CleDifferente)));
    }

    /// Action d'une connexion, telle que l'app doit la recevoir ; `None` : pas maintenant.
    pub fn sortir(&mut self, cx: &Cx, soi: Soi, a: Action) -> Option<Action> {
        match a {
            Action::Connecter { connexion } => {
                let pret = self.choisir(cx, soi);
                let etat = if pret {
                    Etat::Ouverture(None)
                } else {
                    Etat::Attend
                };
                self.flux.insert(soi, Flux { connexion, etat });
                pret.then_some(a)
            }
            Action::Fermer { connexion } => {
                let sien = self
                    .flux
                    .get(&soi)
                    .is_some_and(|f| f.connexion == connexion);
                let f = if sien { self.flux.remove(&soi) } else { None };
                (!f.is_some_and(|f| matches!(f.etat, Etat::Attend))).then_some(a)
            }
            a => Some(a),
        }
    }

    /// Événement d'une connexion, tel que la machine doit le recevoir.
    pub fn entrer(
        &mut self,
        cx: &Cx,
        soi: Soi,
        e: Evenement,
        out: &mut Vec<Sortie>,
    ) -> Vec<Evenement> {
        let (Evenement::Ouverte { connexion }
        | Evenement::Recu { connexion, .. }
        | Evenement::Fermee { connexion, .. }) = &e
        else {
            return vec![e];
        };
        let connexion = *connexion;
        let sien = |f: &&mut Flux| f.connexion == connexion;
        let Some(f) = self.flux.get_mut(&soi).filter(sien) else {
            return vec![e];
        };
        match (e, &mut f.etat) {
            (Evenement::Ouverte { .. }, _) => Vec::new(),
            (Evenement::Recu { octets, .. }, Etat::Ouverture(base)) => {
                match (protocole::lire(&octets), base.take()) {
                    (Some(Recu::Base(_)), None) => {
                        *base = Some(octets);
                        Vec::new()
                    }
                    (Some(Recu::Passes { periode, kids }), Some(premier)) => {
                        let annonce = Annonce { periode, kids };
                        self.presenter(cx, soi, connexion, premier, annonce, out)
                    }
                    _ => self.couper(soi, connexion, out),
                }
            }
            (Evenement::Recu { octets, .. }, Etat::Ouverte { annonce, .. }) => {
                if let Some(Recu::Passes { periode, kids }) = protocole::lire(&octets) {
                    *annonce = Annonce { periode, kids };
                    return Vec::new();
                }
                vec![Evenement::Recu { connexion, octets }]
            }
            (Evenement::Fermee { code, .. }, etat) => {
                if let (protocole::FERMETURE_PASSE, Etat::Ouverte { periode, .. }) = (code, etat) {
                    let periode = *periode;
                    if self.passes.get(&soi).is_some_and(|p| p.periode == periode) {
                        self.jeter(soi);
                    }
                }
                self.flux.remove(&soi);
                vec![Evenement::Fermee { connexion, code }]
            }
            _ => Vec::new(),
        }
    }

    fn couper(&mut self, soi: Soi, connexion: u64, out: &mut Vec<Sortie>) -> Vec<Evenement> {
        self.flux.remove(&soi);
        out.push(Sortie::Boites(soi, Action::Fermer { connexion }));
        let code = 1006;
        vec![Evenement::Fermee { connexion, code }]
    }

    /// Clé annoncée : le laissez-passer part, puis la connexion est ouverte pour la machine.
    fn presenter(
        &mut self,
        cx: &Cx,
        soi: Soi,
        connexion: u64,
        premier: Vec<u8>,
        annonce: Annonce,
        out: &mut Vec<Sortie>,
    ) -> Vec<Evenement> {
        // L'heure tenue ici ne retarde jamais sur la période que le serveur annonce.
        if self.heure(cx) < annonce.periode * PERIODE_MS {
            self.ecart = Some((annonce.periode * PERIODE_MS) as i64 - cx.t as i64);
        }
        let meme = self.passes.get(&soi).and_then(|p| p.meme_cle(&annonce));
        let passe = self.passes.get(&soi).filter(|_| meme == Some(true));
        let Some(p) = passe else {
            if meme == Some(false) {
                self.cle_differente(soi, out);
            }
            self.jeter(soi);
            return self.couper(soi, connexion, out);
        };
        let octets = protocole::passe(&p.jeton);
        out.push(Sortie::Boites(soi, Action::Envoyer { connexion, octets }));
        let etat = Etat::Ouverte {
            periode: p.periode,
            annonce,
            a: None,
        };
        self.flux.insert(soi, Flux { connexion, etat });
        let octets = premier;
        vec![
            Evenement::Ouverte { connexion },
            Evenement::Recu { connexion, octets },
        ]
    }

    pub fn attend(&self, requete: u64) -> bool {
        self.demande.as_ref().is_some_and(|d| d.requete == requete)
    }

    /// Réponse de la requête attendue ; `None` : pas de réponse.
    pub fn reponse(&mut self, cx: &Cx, r: Option<&Reponse>) {
        let Some(d) = self.demande.take() else {
            return;
        };
        let lus = r.and_then(|r| annuaire::lire_passes(r).ok());
        match lus.and_then(|x| self.recus(cx, &d, x)) {
            Some(()) => (self.reprise, self.attente) = (None, ATTENTE_MIN),
            None => self.echec(cx),
        }
    }

    fn recus(&mut self, cx: &Cx, d: &Demande, x: annuaire::Passes) -> Option<()> {
        let p = x.periode;
        // À l'heure où la demande est partie : jamais après l'heure du serveur.
        let h = fin(p).checked_sub(x.reste_ms)?;
        if h / PERIODE_MS != p {
            return None;
        }
        self.ecart = Some(h as i64 - d.partie as i64);
        let [cle, suivante] = x.cles;
        let meme = cle == d.spki && p == d.periode;
        self.cles = vec![(p, cle), (p + 1, suivante)];
        if d.etats.is_empty() {
            return Some(());
        }
        if !meme || x.signatures.len() != d.etats.len() {
            return None;
        }
        let finir = |(etat, sig): (&Zeroizing<Vec<u8>>, &Vec<u8>)| {
            jetons::finaliser(&d.spki, &self.hote, etat, sig).ok()
        };
        let l = d.etats.iter().zip(&x.signatures).map(finir);
        let l: Vec<Vec<u8>> = l.collect::<Option<_>>()?;
        self.libres = (l.into_iter())
            .map(|jeton| Passe { periode: p, jeton })
            .collect();
        let h = self.heure(cx);
        self.passes.retain(|_, x| fin(x.periode) > h);
        for (soi, f) in &mut self.flux {
            if let Etat::Ouverte { periode, a, .. } = &mut f.etat {
                let reste = fin(*periode).saturating_sub(h + MARGE_MS);
                *a = Some(cx.t + hasard(reste.min(PRESENTATION_MS)));
            }
            if let Some(p) = self.libres.pop() {
                self.passes.insert(*soi, p);
            }
        }
        self.renouveler = None;
        self.a_garder = true;
        Some(())
    }

    /// Ce qui est à faire maintenant, une fois tout événement traité.
    pub fn avancer(&mut self, cx: &Cx, numero: &mut u64, out: &mut Vec<Sortie>) {
        for soi in self.flux.keys().copied().collect::<Vec<_>>() {
            self.suivre(cx, soi, out);
        }
        if self.flux.is_empty() {
            return;
        }
        if self.demande.is_none() {
            let h = self.heure(cx);
            if self.renouveler.is_none()
                && let l = self.flux.keys().filter_map(|soi| self.passes.get(soi))
                && let Some(p) = l.map(|p| p.periode).min()
            {
                let suivante = (p + 1) * PERIODE_MS;
                let debut = h.max(suivante);
                let large = (suivante + DEMANDE_MS).saturating_sub(debut);
                self.renouveler = Some(cx.t + (debut - h) + hasard(large));
            }
            let attend = |f: &Flux| matches!(f.etat, Etat::Attend);
            let du = |a: Option<u64>| a.is_some_and(|a| a <= cx.t);
            if (self.flux.values().any(attend) || du(self.renouveler))
                && self.reprise.is_none_or(|a| a <= cx.t)
            {
                self.demander(cx, numero, out);
            }
        }
        let presentations = self.flux.values().filter_map(|f| match f.etat {
            Etat::Ouverte { a, .. } => a,
            _ => None,
        });
        let l = presentations.chain(self.renouveler).chain(self.reprise);
        let prochain = l.filter(|a| *a > cx.t).min();
        if self.reveil != prochain {
            self.reveil = prochain;
            out.extend(prochain.map(Sortie::Reveiller));
        }
    }

    /// Connexion en attente d'un laissez-passer, ou suivant à présenter.
    fn suivre(&mut self, cx: &Cx, soi: Soi, out: &mut Vec<Sortie>) {
        let pret = self.flux.get(&soi).is_some_and(|f| match &f.etat {
            Etat::Attend => true,
            Etat::Ouverture(_) => false,
            Etat::Ouverte { a, .. } => a.is_some_and(|a| a <= cx.t),
        });
        if !pret || !self.choisir(cx, soi) {
            return;
        }
        let (Some(f), Some(p)) = (self.flux.get_mut(&soi), self.passes.get(&soi)) else {
            return;
        };
        let connexion = f.connexion;
        let Etat::Ouverte {
            periode,
            annonce,
            a,
        } = &mut f.etat
        else {
            f.etat = Etat::Ouverture(None);
            return out.push(Sortie::Boites(soi, Action::Connecter { connexion }));
        };
        *a = None;
        match p.meme_cle(annonce) {
            Some(true) => {
                *periode = p.periode;
                let octets = protocole::passe(&p.jeton);
                out.push(Sortie::Boites(soi, Action::Envoyer { connexion, octets }));
            }
            Some(false) => {
                self.cle_differente(soi, out);
                self.jeter(soi);
                self.echec(cx);
            }
            // Comparée à la prochaine ouverture.
            None => {}
        }
    }

    /// Un lot sous la clé en cours ; pas connue : elle d'abord.
    fn demander(&mut self, cx: &Cx, numero: &mut u64, out: &mut Vec<Sortie>) {
        let periode = self.heure(cx) / PERIODE_MS;
        let cle = self.cles.iter().find(|(p, _)| *p == periode);
        let spki = cle.map_or(Vec::new(), |c| c.1.clone());
        let n = if spki.is_empty() { 0 } else { LOT };
        let l = (0..n).map(|_| jetons::preparer(&spki, &self.hote));
        let Ok(l) = l.collect::<Result<Vec<_>, _>>() else {
            self.cles.clear();
            return self.echec(cx);
        };
        let (requetes, etats): (Vec<_>, _) = l.into_iter().map(|d| (d.requete, d.etat)).unzip();
        *numero += 1;
        out.push(Sortie::Requete(
            *numero,
            annuaire::emettre_passes(periode, &requetes),
        ));
        self.demande = Some(Demande {
            requete: *numero,
            partie: cx.t,
            periode,
            spki,
            etats,
        });
    }
}
