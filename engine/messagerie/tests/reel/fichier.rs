//! Un fichier de la messagerie, comme l'app le scellera et l'enverra : format commun de
//! `shhdrop-core`, boîte sur une connexion à part, segments en HTTP. Le moteur de la messagerie n'en
//! connaît que la référence (`discussions::Piece`).
use crate::serveur::{Aiguille, Serveur, alea};
use shhdrop_core::Seed;
use shhdrop_core::elements::{ElementSealer, FinalEntry, seal_final_forme};
use shhdrop_core::encoding::b64u;
use shhdrop_core::envelope::{content_keys, content_keys_checked};
use shhdrop_core::format::{Palier, read_header};
use shhdrop_core::kdf::hkdf;
use shhdrop_core::native::RustCrypto;
use shhdrop_core::platform::Platform;
use shhdrop_core::reader::{Reader, Segments};
use std::cell::RefCell;
use std::pin::pin;
use std::rc::Rc;
use std::task::{Context, Poll, Waker};
use std::time::Duration;

const ENTETE: usize = 48;
const MORCEAU: usize = 65552;
const SEGMENT: usize = 64 * MORCEAU;

/// Le fournisseur natif n'attend jamais rien.
fn finir<T>(f: impl Future<Output = T>) -> T {
    match pin!(f).poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(x) => x,
        Poll::Pending => unreachable!(),
    }
}

thread_local! {
    /// Tirages de 32 octets : graines du fichier et de ses éléments.
    static TIRAGES: RefCell<Vec<[u8; 32]>> = const { RefCell::new(Vec::new()) };
}

fn fournisseur() -> Rc<RustCrypto> {
    Rc::new(RustCrypto::new(Box::new(|b| {
        getrandom::fill(b).unwrap();
        if let Ok(x) = (&*b).try_into() {
            TIRAGES.with_borrow_mut(|l| l.push(x));
        }
        Ok(())
    })))
}

pub struct Scelle {
    pub morceaux: u32,
    pub graine: [u8; 32],
    k: [u8; 32],
    octets: Vec<u8>,
}

pub fn sceller(nom: &str, mime: &str, contenu: &[u8]) -> Scelle {
    finir(async {
        let (p, graine) = (fournisseur(), alea::<32>());
        TIRAGES.take();
        let el = ElementSealer::new(&p, contenu.len() as u64, 0)
            .await
            .unwrap();
        let k = TIRAGES.take()[0];
        let cles = content_keys(&p, &Seed::from_slice(&graine).unwrap())
            .await
            .unwrap();
        let entree = [FinalEntry::file(&el, None, nom.to_owned(), mime.to_owned())];
        let s = seal_final_forme(&entree, &cles, None, None, Palier::Gratuit, None, false);
        let s = s.await.unwrap();
        let mut octets = vec![0; ENTETE + s.bucket as usize * MORCEAU];
        p.random(&mut octets).unwrap();
        for (j, x) in el.pieces().iter().enumerate() {
            let (a, b) = el.range(j).unwrap();
            let c = el.piece(j, &contenu[a as usize..b as usize]).await.unwrap();
            let m = x.seg as usize * 64 + x.from as usize;
            let ou = if m == 0 { 0 } else { ENTETE + m * MORCEAU };
            octets[ou..ou + c.len()].copy_from_slice(&c);
        }
        octets[..ENTETE].copy_from_slice(&s.header);
        let fin = octets.len() - MORCEAU;
        octets[fin..].copy_from_slice(&s.tail);
        Scelle {
            morceaux: s.bucket,
            graine,
            k,
            octets,
        }
    })
}

impl Scelle {
    fn segments(&self) -> Vec<&[u8]> {
        let (premier, reste) = self
            .octets
            .split_at(self.octets.len().min(ENTETE + SEGMENT));
        std::iter::once(premier)
            .chain(reste.chunks(SEGMENT))
            .collect()
    }

    /// Ce qui ouvre le fichier.
    pub fn secrets(&self) -> Vec<Aiguille> {
        let (contenu, element) = ("shhdrop/v2/contenu", "shhdrop/v2/element");
        vec![
            Aiguille::octets("graine du fichier", &self.graine),
            Aiguille::octets("clé du fichier", &*hkdf::<32>(&self.graine, contenu)),
            Aiguille::octets("graine d'un élément", &self.k),
            Aiguille::octets("clé d'un élément", &*hkdf::<32>(&self.k, element)),
        ]
    }

    /// Un bout du chiffré : lui, le serveur l'a.
    pub fn extrait(&self) -> Aiguille {
        let m = self.octets.len() / 2;
        Aiguille::octets("chiffré du fichier", &self.octets[m..m + 64])
    }
}

/// Le serveur, et de quoi y ouvrir une connexion à part.
pub struct Voie<'a> {
    pub srv: &'a Serveur,
    pub passe: Vec<u8>,
}

/// Demande `sorte` sur une connexion à part ; `Err` : code du refus.
fn demander(v: &Voie, sorte: u8, id: [u8; 16], champs: &[&[u8]]) -> Result<Vec<u8>, u8> {
    let srv = v.srv;
    let mut ws = srv.connecter().unwrap();
    ws.envoyer(srv, &[&[0x0E][..], &v.passe].concat());
    ws.envoyer(srv, &[&[sorte][..], &id, &champs.concat()].concat());
    let mut autres = Vec::new();
    let r = loop {
        let (n, m) = srv
            .recevoir(Duration::from_secs(20))
            .expect("aucune réponse");
        match m {
            Ok(m) if n == ws.numero && m[0] == 0x87 && m[1..17] == id => break Ok(m[17..].to_vec()),
            Ok(m) if n == ws.numero && m[0] == 0x83 && m[1..17] == id => break Err(m[17]),
            m => autres.push((n, m)),
        }
    };
    srv.cote.borrow_mut().extend(autres);
    r
}

/// Jeton d'une réponse, fichier prêt ou non.
fn jeton(r: &[u8]) -> (bool, String) {
    let n = u16::from_be_bytes([r[5], r[6]]) as usize;
    let jeton = String::from_utf8(r[7..7 + n].to_vec()).unwrap();
    (r[0] == 1, format!("Bearer {jeton}"))
}

/// Son identifiant, et le jeton d'envoi.
pub fn envoyer(
    v: &Voie,
    s: &Scelle,
    ecriture: &[u8; 32],
    lecture: &[u8; 32],
) -> ([u8; 16], String) {
    let (srv, id) = (v.srv, alea());
    let champs = [&ecriture[..], lecture, &s.morceaux.to_be_bytes()];
    let (pret, jeton) = jeton(&demander(v, 0x0A, id, &champs).unwrap());
    assert!(!pret);
    for (n, x) in s.segments().iter().enumerate() {
        let r = srv.requete(
            "PUT",
            &format!("/api/boxes/files/segments/{n}"),
            &[("Authorization", jeton.clone())],
            Some(("application/octet-stream", x)),
        );
        assert_eq!(r.unwrap().statut, 204);
    }
    (id, jeton)
}

/// Statut de la lecture du premier segment avec ce jeton.
fn premier(srv: &Serveur, jeton: &str) -> u16 {
    let entete = [("Authorization", jeton.to_owned())];
    let r = srv.requete("GET", "/api/boxes/files/segments/0", &entete, None);
    r.unwrap().statut
}

struct Source<'a>(&'a Serveur, String);

impl Segments for Source<'_> {
    async fn fetch(&self, n: u32) -> shhdrop_core::Result<Vec<u8>> {
        let chemin = format!("/api/boxes/files/segments/{n}");
        let r = self
            .0
            .requete("GET", &chemin, &[("Authorization", self.1.clone())], None);
        let r = r.unwrap();
        assert_eq!(r.statut, 200);
        Ok(r.corps)
    }
}

/// Refusé à qui n'a pas la bonne lecture, la bonne boîte ou le bon jeton ; lu ; puis « fini » : le
/// serveur l'efface après son dernier lecteur. Nom, type et contenu.
pub fn lire(
    v: &Voie,
    fichier: &[u8; 16],
    graine: &[u8; 32],
    morceaux: u32,
    boite: &[u8; 16],
    lecture: &[u8; 32],
    envoi: &str,
) -> (String, String, Vec<u8>) {
    let srv = v.srv;
    let champs = [&boite[..], lecture, fichier];
    for (b, l) in [(boite, &alea()), (&alea(), lecture)] {
        let r = demander(v, 0x0B, alea(), &[b, l, fichier]);
        assert_eq!(r, Err(10));
    }
    let (pret, jeton) = jeton(&demander(v, 0x0B, alea(), &champs).unwrap());
    assert!(pret);
    for j in [envoi, &format!("Bearer {}", b64u(&alea::<64>()))] {
        assert_ne!(premier(srv, j), 200);
    }
    let ancien = jeton.clone();
    let lu = finir(async {
        let (p, src) = (fournisseur(), Source(srv, jeton));
        let (_, engagement) = read_header(&src.fetch(0).await.unwrap()).unwrap();
        let graine = Seed::from_slice(graine).unwrap();
        let cles = content_keys_checked(&p, &graine, &engagement)
            .await
            .unwrap();
        let r = Reader::open(&p, src, morceaux, &cles).await.unwrap();
        let contenu = r.item(0).await.unwrap();
        let e = &r.manifest().items[0];
        (
            e.name.as_str().to_owned(),
            e.mime.as_str().to_owned(),
            contenu,
        )
    });
    assert_eq!(demander(v, 0x0C, alea(), &champs), Ok(Vec::new()));
    // Un seul lecteur attendu : effacé pour tous.
    assert_eq!(demander(v, 0x0B, alea(), &champs), Err(10));
    assert_eq!(premier(srv, &ancien), 404);
    lu
}
