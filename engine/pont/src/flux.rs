//! Cérémonies en plusieurs pas (inscription, entrée, geste) : écrites d'une traite en `async`, avancées
//! à la main à chaque événement. Attendre, c'est demander une action à l'hôte et lire sa réponse.
use crate::trame::{Secret, Sortie};
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_messagerie::annuaire::{Corps, Methode, Reponse, Requete};
use std::collections::{BTreeMap, BTreeSet};
use std::pin::Pin;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::task::{Context, Poll, Waker};
use zeroize::Zeroizing;

/// Réponse HTTP.
pub struct Recue {
    pub statut: u16,
    pub corps: Vec<u8>,
}

impl Recue {
    pub fn lue(&self) -> Reponse<'_> {
        Reponse {
            statut: self.statut,
            date_ms: None,
            corps: &self.corps,
        }
    }
}

/// Ce que l'hôte répond à une action numérotée.
pub enum Rep {
    /// `None` : pas de réponse du serveur.
    Http(Option<Recue>),
    /// Passkey ou puce ; `None` : abandon ou refus.
    Octets(Option<Secret>),
    /// Disque ou trousseau.
    Range(bool),
    /// Octets d'un fichier de la personne, puis sa taille et sa date.
    Original(Option<(Secret, u64, u64)>),
}

/// Preuve anti-robot prête.
pub struct Preuve {
    pub altcha: String,
    pub shown_at: String,
    /// Le serveur la refuse avant.
    pub des: u64,
}

#[derive(Default)]
pub struct Partage {
    pub t: u64,
    pub sortie: Sortie,
    pub session: Option<Zeroizing<String>>,
    pub preuve: Option<Preuve>,
    numero: u64,
    attendus: BTreeSet<u64>,
    reponses: BTreeMap<u64, Rep>,
    reveils: BTreeSet<u64>,
}

impl Partage {
    /// `t` : ms depuis le démarrage du téléphone. Jamais un numéro d'une tête d'avant, dont une réponse peut encore arriver.
    pub fn commencer(&mut self, t: u64) {
        (self.t, self.numero) = (t, t.saturating_mul(1_000));
    }

    pub fn numero(&mut self) -> u64 {
        self.numero += 1;
        self.numero
    }

    /// Requête du moteur, telle quelle : un essai.
    pub fn http(&mut self, q: &Requete) -> u64 {
        let session = self.session.clone();
        self.http_avec(q, session.as_ref())
    }

    /// Requête d'une identité ajoutée : sur des connexions à elle, et jamais avec la session du compte.
    pub fn http_a_part(&mut self, a_part: &str, q: &Requete) -> u64 {
        self.envoyer(Some(a_part), q, None)
    }

    pub fn http_avec(&mut self, q: &Requete, session: Option<&Zeroizing<String>>) -> u64 {
        self.envoyer(None, q, session)
    }

    fn envoyer(
        &mut self,
        a_part: Option<&str>,
        q: &Requete,
        session: Option<&Zeroizing<String>>,
    ) -> u64 {
        let n = self.numero();
        let methode = match q.methode {
            Methode::Get => "GET",
            Methode::Post => "POST",
            Methode::Put => "PUT",
        };
        let mut entetes = serde_json::Map::new();
        if let Some(s) = session.filter(|_| q.session) {
            entetes.insert("X-Shh-Session".to_owned(), json!(**s));
        }
        if let Some(j) = &q.jeton {
            let jeton = format!("PrivateToken token={}", b64u(j));
            entetes.insert("Authorization".to_owned(), json!(jeton));
        }
        let corps = match &q.corps {
            Corps::Aucun => None,
            Corps::Json(o) => Some(("application/json", o.clone())),
            Corps::Brut(o) => Some(("application/octet-stream", Zeroizing::new(o.clone()))),
        };
        let rang = corps.map(|(sorte, o)| {
            entetes.insert("Content-Type".to_owned(), json!(sorte));
            self.sortie.poser(o)
        });
        self.sortie.dire(
            json!({ "a": "http", "n": n, "a_part": a_part, "methode": methode,
            "chemin": format!("/api/{}", q.route), "entetes": entetes, "o": rang }),
        );
        n
    }

    /// `vider` : étiquettes dont tout s'efface d'abord ; `l` : nom sur le disque et octets scellés ; absents : effacé.
    /// D'un bloc.
    pub fn ranger(&mut self, vider: &[String], l: Vec<(String, Option<Secret>)>) -> u64 {
        let n = self.numero();
        let l = l.into_iter().map(|(range, o)| {
            let rang = o.map(|o| self.sortie.poser(o));
            json!([range, rang])
        });
        let l: Vec<Value> = l.collect();
        self.sortie
            .dire(json!({ "a": "ranger", "n": n, "vider": vider, "l": l }));
        n
    }

    /// Segment d'une pièce, qui commence à l'octet `de`.
    pub fn lire_piece(&mut self, dossier: &str, de: u64) -> u64 {
        let n = self.numero();
        self.sortie
            .dire(json!({ "a": "piece_lire", "n": n, "dossier": dossier, "de": de }));
        n
    }

    pub fn ecrire_piece(&mut self, dossier: &str, de: u64, scelle: Secret) -> u64 {
        let n = self.numero();
        let rang = self.sortie.poser(scelle);
        self.sortie
            .dire(json!({ "a": "piece_ecrire", "n": n, "dossier": dossier, "de": de, "o": rang }));
        n
    }

    /// Octets `[de, a)` d'un fichier à copier.
    pub fn lire_source(&mut self, chemin: &str, de: u64, a: u64) -> u64 {
        let n = self.numero();
        self.sortie
            .dire(json!({ "a": "source_lire", "n": n, "chemin": chemin, "de": de, "fin": a }));
        n
    }

    /// Octets `[de, a)` d'un fichier de la personne.
    pub fn lire_original(&mut self, chemin: &str, de: u64, a: u64) -> u64 {
        let n = self.numero();
        self.sortie
            .dire(json!({ "a": "original_lire", "n": n, "chemin": chemin, "de": de, "fin": a }));
        n
    }

    /// À la place `de` du fichier `nom` que la personne télécharge, sans copie ici.
    pub fn telecharger(&mut self, piece: &str, nom: &str, de: u64, o: Secret, fin: bool) -> u64 {
        let n = self.numero();
        let rang = self.sortie.poser(o);
        self.sortie.dire(
            json!({ "a": "telecharger", "n": n, "piece": piece, "nom": nom,
            "de": de, "fin": fin, "o": rang }),
        );
        n
    }

    /// Sur une connexion à part, sans rien du compte.
    pub fn segment(
        &mut self,
        a_part: Option<&str>,
        chemin: &str,
        jeton: &str,
        max: usize,
        o: Option<Vec<u8>>,
    ) -> u64 {
        let n = self.numero();
        let methode = if o.is_some() { "PUT" } else { "GET" };
        let rang = o.map(|o| self.sortie.poser(Zeroizing::new(o)));
        self.sortie.dire(
            json!({ "a": "segment", "n": n, "a_part": a_part, "methode": methode, "chemin": chemin,
            "jeton": jeton, "max": max, "o": rang }),
        );
        n
    }

    pub fn signer(&mut self, enonce: Vec<u8>) -> u64 {
        self.puce("signer", None, Some(enonce))
    }

    /// `puce` : la clé publique ; `signer` : l'énoncé signé. `cle` : celle d'une identité ajoutée.
    fn puce(&mut self, quoi: &str, cle: Option<&str>, enonce: Option<Vec<u8>>) -> u64 {
        let n = self.numero();
        let rang = enonce.map(|o| self.sortie.poser(Zeroizing::new(o)));
        self.sortie
            .dire(json!({ "a": quoi, "n": n, "cle": cle, "o": rang }));
        n
    }

    /// Faux : personne n'attend cette réponse ici.
    pub fn repondre(&mut self, n: u64, r: Rep) -> Result<(), Rep> {
        if !self.attendus.remove(&n) {
            return Err(r);
        }
        self.reponses.insert(n, r);
        Ok(())
    }

    /// Prochaine heure attendue par une cérémonie.
    pub fn reveil(&self) -> Option<u64> {
        self.reveils.first().copied()
    }
}

#[derive(Clone, Default)]
pub struct Lien(Arc<Mutex<Partage>>);

impl Lien {
    pub fn prendre(&self) -> MutexGuard<'_, Partage> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    async fn demander(&self, action: impl FnOnce(&mut Partage) -> u64) -> Rep {
        let n = {
            let mut p = self.prendre();
            let n = action(&mut p);
            p.attendus.insert(n);
            n
        };
        std::future::poll_fn(|_| match self.prendre().reponses.remove(&n) {
            Some(r) => Poll::Ready(r),
            None => Poll::Pending,
        })
        .await
    }

    pub async fn http(&self, q: Requete) -> Option<Recue> {
        match self.demander(|p| p.http(&q)).await {
            Rep::Http(r) => r,
            _ => None,
        }
    }

    async fn octets(&self, action: impl FnOnce(&mut Partage) -> u64) -> Option<Secret> {
        match self.demander(action).await {
            Rep::Octets(o) => o,
            _ => None,
        }
    }

    async fn range(&self, action: impl FnOnce(&mut Partage) -> u64) -> bool {
        matches!(self.demander(action).await, Rep::Range(true))
    }

    /// Cérémonie de passkey ; `genre` : `creer` ou `obtenir`.
    pub async fn passkey(&self, genre: &str, options: &str) -> Option<Secret> {
        let action = |p: &mut Partage| {
            let n = p.numero();
            p.sortie
                .dire(json!({ "a": "passkey", "n": n, "genre": genre, "options": options }));
            n
        };
        self.octets(action).await
    }

    pub async fn signer(&self, enonce: Vec<u8>) -> Option<Secret> {
        self.octets(|p| p.signer(enonce)).await
    }

    /// Par la clé de puce de l'identité ajoutée `cle`, créée au premier besoin : elle, et la signature.
    pub async fn signer_a_part(&self, cle: String, enonce: Vec<u8>) -> Option<([u8; 65], Vec<u8>)> {
        let publique = self.octets(|p| p.puce("puce", Some(&cle), None)).await?;
        let signee = self.octets(|p| p.puce("signer", Some(&cle), Some(enonce)));
        Some((publique[..].try_into().ok()?, signee.await?.to_vec()))
    }

    /// Clé du trousseau ; absente : effacée.
    pub async fn trousseau(&self, nom: &str, cle: Option<Secret>) -> bool {
        let action = |p: &mut Partage| {
            let n = p.numero();
            let rang = cle.map(|o| p.sortie.poser(o));
            p.sortie
                .dire(json!({ "a": "trousseau", "n": n, "nom": nom, "o": rang }));
            n
        };
        self.range(action).await
    }

    /// Octets `[de, a)` du fichier choisi par la personne.
    pub async fn lire_source(&self, chemin: &str, de: u64, a: u64) -> Option<Secret> {
        self.octets(|p| p.lire_source(chemin, de, a)).await
    }

    /// De même, laissé à sa place par la personne.
    pub async fn lire_original(&self, chemin: &str, de: u64, a: u64) -> Option<Secret> {
        match self.demander(|p| p.lire_original(chemin, de, a)).await {
            Rep::Original(o) => o.map(|(o, ..)| o),
            _ => None,
        }
    }

    /// Taille et date d'un fichier de la personne.
    pub async fn original(&self, chemin: &str) -> Option<(u64, u64)> {
        match self.demander(|p| p.lire_original(chemin, 0, 0)).await {
            Rep::Original(o) => o.map(|(_, taille, date)| (taille, date)),
            _ => None,
        }
    }

    pub async fn lire_piece(&self, dossier: &str, de: u64) -> Option<Secret> {
        self.octets(|p| p.lire_piece(dossier, de)).await
    }

    pub async fn ecrire_piece(&self, dossier: &str, de: u64, scelle: Secret) -> bool {
        self.range(|p| p.ecrire_piece(dossier, de, scelle)).await
    }

    pub async fn ranger(&self, vider: &[String], l: Vec<(String, Option<Secret>)>) -> bool {
        self.range(|p| p.ranger(vider, l)).await
    }

    /// Jusqu'à l'heure monotone `a`.
    pub async fn attendre(&self, a: u64) {
        std::future::poll_fn(|_| {
            let mut p = self.prendre();
            if p.t >= a {
                p.reveils.remove(&a);
                return Poll::Ready(());
            }
            p.reveils.insert(a);
            Poll::Pending
        })
        .await;
    }
}

pub type Flot<T> = Pin<Box<dyn Future<Output = T> + Send>>;

pub fn avancer<T>(f: &mut Flot<T>) -> Option<T> {
    match f.as_mut().poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(x) => Some(x),
        Poll::Pending => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn une_ceremonie_avance_a_chaque_reponse() {
        let l = Lien::default();
        let m = l.clone();
        let mut f: Flot<bool> = Box::pin(async move {
            m.attendre(50).await;
            m.trousseau("x", None).await && m.passkey("creer", "{}").await.is_none()
        });
        assert!(avancer(&mut f).is_none());
        assert_eq!(l.prendre().reveil(), Some(50));
        l.prendre().t = 50;
        assert!(avancer(&mut f).is_none());
        assert_eq!(l.prendre().reveil(), None);
        assert!(l.prendre().repondre(2, Rep::Range(true)).is_err());
        assert!(l.prendre().repondre(1, Rep::Range(true)).is_ok());
        assert!(avancer(&mut f).is_none());
        assert!(l.prendre().repondre(2, Rep::Octets(None)).is_ok());
        assert_eq!(avancer(&mut f), Some(true));
    }
}
