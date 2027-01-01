//! Messages du WebSocket des boîtes, côté client (`GET /api/boxes/ws` ;
//! `server/internal/boites/protocole.go` ; octets d'exemple `engine/vectors/boites-ws-v1.json`) :
//! messages binaires, entiers gros-boutistes. Porté de `web/src/messagerie/transport.ts`.
use shhdrop_core::kdf::sha256;
use shhdrop_salon::{TAILLE_POINT, TAILLES4};

pub type IdBoite = [u8; 16];
/// Identifiant de requête ou de dépôt, choisi par le client.
pub type Id = [u8; 16];
/// Jeton d'écriture ou de lecture d'une boîte.
pub type Jeton = [u8; 32];

pub const CHEMIN: &str = "/api/boxes/ws";
/// Abonnements par message `0x01`, et par connexion.
pub const LOT: usize = 64;
pub const MAX_ABONNEMENTS: usize = 1024;
/// Plus grand entier rendu exactement par le site (2^53 − 1) : un rang ou une époque au-delà est
/// refusé partout, pour que site et apps voient la même chose.
pub const ENTIER_MAX: u64 = (1 << 53) - 1;

const ABONNER: u8 = 0x01;
const DEPOSER: u8 = 0x02;
const DEPOSER_RETIRER: u8 = 0x0D;
const LU: u8 = 0x03;
const VOLATIL: u8 = 0x04;
const CREER: u8 = 0x05;
const POSER_POINT: u8 = 0x06;
const LIRE_POINT: u8 = 0x07;
const RELAIS: u8 = 0x08;
const FERMER: u8 = 0x09;
const CREER_FICHIER: u8 = 0x0A;
const OUVRIR_FICHIER: u8 = 0x0B;
const FINIR_FICHIER: u8 = 0x0C;
const PASSE: u8 = 0x0E;
const AU_NOM: u8 = 0x0F;
const LISTER: u8 = 0x10;
const PRENDRE_PLACE: u8 = 0x11;
const TRAME: u8 = 0x81;
const ACCUSE: u8 = 0x82;
const REFUS: u8 = 0x83;
const REFUSE: u8 = 0x84;
const A_JOUR: u8 = 0x85;
const TROU: u8 = 0x86;
const RESULTAT: u8 = 0x87;
const FERMEE: u8 = 0x88;
const BASE: u8 = 0x89;
const PASSES: u8 = 0x8A;

/// Laissez-passer absent, faux ou fini.
pub const FERMETURE_PASSE: u16 = 4008;

/// Codes de refus de `0x83`, table commune du serveur.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Code {
    BoiteInconnue = 1,
    BoitePleine = 2,
    Trame = 3,
    Limite = 4,
    Jeton = 5,
    Perime = 6,
    NoPoint = 7,
    Requete = 8,
    /// Boîte fermée : conversation finie, ne pas renvoyer.
    Fermee = 9,
    /// Fichier inconnu, effacé, ou qui ne nous attend pas.
    Fichier = 10,
    /// Lien d'un groupe : trop de demandes en attente.
    Demandes = 11,
}

impl Code {
    pub fn lire(c: u8) -> Option<Self> {
        Some(match c {
            1 => Self::BoiteInconnue,
            2 => Self::BoitePleine,
            3 => Self::Trame,
            4 => Self::Limite,
            5 => Self::Jeton,
            6 => Self::Perime,
            7 => Self::NoPoint,
            8 => Self::Requete,
            9 => Self::Fermee,
            10 => Self::Fichier,
            11 => Self::Demandes,
            _ => return None,
        })
    }
}

fn message(t: u8, parts: &[&[u8]]) -> Vec<u8> {
    let mut m = Vec::with_capacity(1 + parts.iter().map(|p| p.len()).sum::<usize>());
    m.push(t);
    for p in parts {
        m.extend_from_slice(p);
    }
    m
}

/// `0x01` : `lot` de 1 à [`LOT`] abonnements (boîte, jeton de lecture, curseur).
pub fn abonner(lot: &[(IdBoite, Jeton, u64)]) -> Vec<u8> {
    let mut m = message(ABONNER, &[&(lot.len() as u16).to_be_bytes()]);
    for (boite, lecture, depuis) in lot {
        m.extend_from_slice(boite);
        m.extend_from_slice(lecture);
        m.extend_from_slice(&depuis.to_be_bytes());
    }
    m
}

/// `0x02` : 1 à 16 trames (au-delà, le serveur ferme en 4003 ; la boîte d'envoi n'en garde jamais plus).
/// `0x0D` avec `retire` : ce dépôt, s'il attend encore, est vidé par le serveur.
pub fn deposer(id: &Id, ecriture: &Jeton, trames: &[Vec<u8>], retire: Option<&Id>) -> Vec<u8> {
    let n = [trames.len() as u8];
    let mut m = match retire {
        None => message(DEPOSER, &[id, ecriture, &n]),
        Some(r) => message(DEPOSER_RETIRER, &[id, ecriture, r, &n]),
    };
    for t in trames {
        m.extend_from_slice(t);
    }
    m
}

pub fn lu(boite: &IdBoite, lecture: &Jeton, rang: u64) -> Vec<u8> {
    message(LU, &[boite, lecture, &rang.to_be_bytes()])
}

pub fn volatil(ecriture: &Jeton, trame: &[u8]) -> Vec<u8> {
    message(VOLATIL, &[ecriture, trame])
}

/// `0x05` : crée la boîte contre un jeton « demande », ou, `jeton` vide, remplace ses lecteurs.
/// `None` : plus de 255 lecteurs ou jeton de plus de 65 535 octets (pas d'octets pour le dire).
pub fn creer(id: &Id, ecriture: &Jeton, lecteurs: &[Jeton], jeton: &[u8]) -> Option<Vec<u8>> {
    let n = u8::try_from(lecteurs.len()).ok()?;
    let l = u16::try_from(jeton.len()).ok()?;
    let mut m = message(CREER, &[id, ecriture, &[n]]);
    for x in lecteurs {
        m.extend_from_slice(x);
    }
    m.extend_from_slice(&l.to_be_bytes());
    m.extend_from_slice(jeton);
    Some(m)
}

pub fn poser_point(id: &Id, ecriture: &Jeton, point: &[u8]) -> Vec<u8> {
    message(POSER_POINT, &[id, ecriture, point])
}

pub fn lire_point(id: &Id, ecriture: &Jeton) -> Vec<u8> {
    message(LIRE_POINT, &[id, ecriture])
}

/// Morceau `n` (1 et suivants) d'un point de grand groupe ([`morceaux_point`]).
pub fn lire_morceau(id: &Id, ecriture: &Jeton, n: u8) -> Vec<u8> {
    message(LIRE_POINT, &[id, ecriture, &[n]])
}

pub fn relais(id: &Id, boite: &IdBoite, lecture: &Jeton) -> Vec<u8> {
    message(RELAIS, &[id, boite, lecture])
}

/// `0x09` : ferme la boîte pour de bon, par un de ses lecteurs, abonné ou non.
pub fn fermer(id: &Id, boite: &IdBoite, lecture: &Jeton) -> Vec<u8> {
    message(FERMER, &[id, boite, lecture])
}

/// `0x0A` : fichier de `morceaux` morceaux, gardé `jours` jours au plus (1 ou 7), et jetons d'espace déposés ; `fichier`
/// identifie aussi la requête, refaite telle quelle après une coupure.
pub fn creer_fichier(
    fichier: &Id,
    ecriture: &Jeton,
    lecture: &Jeton,
    morceaux: u32,
    jours: u8,
    jetons: &[Vec<u8>],
) -> Vec<u8> {
    let (morceaux, jetons) = (morceaux.to_be_bytes(), jetons.concat());
    message(
        CREER_FICHIER,
        &[fichier, ecriture, lecture, &morceaux, &[jours], &jetons],
    )
}

/// `0x0B`, ou `0x0C` avec `finir`.
pub fn ouvrir_fichier(
    id: &Id,
    boite: &IdBoite,
    lecture: &Jeton,
    fichier: &Id,
    finir: bool,
) -> Vec<u8> {
    let t = if finir { FINIR_FICHIER } else { OUVRIR_FICHIER };
    message(t, &[id, boite, lecture, fichier])
}

/// Fichier au serveur : réponse à `0x0A` et `0x0B`.
#[derive(Clone, PartialEq, Eq)]
pub struct Place {
    /// Tous ses segments sont arrivés.
    pub pret: bool,
    pub morceaux: u32,
    /// À présenter pour chaque segment, 6 h au plus : `Authorization: Bearer`.
    pub jeton: String,
    masque: Vec<u8>,
}

impl Place {
    /// Le segment `n` est arrivé.
    pub fn arrive(&self, n: u32) -> bool {
        let o = self.masque.get(n as usize / 8);
        self.pret || o.is_some_and(|o| o >> (n % 8) & 1 == 1)
    }

    pub(crate) fn marquer(&mut self, n: u32) {
        if let Some(o) = self.masque.get_mut(n as usize / 8) {
            *o |= 1 << (n % 8);
        }
    }
}

pub fn lire_place(d: &[u8]) -> Option<Place> {
    let (pret, morceaux) = (*d.first()?, d.get(1..5)?.try_into().ok()?);
    let l = usize::from(u16::from_be_bytes(d.get(5..7)?.try_into().ok()?));
    let (jeton, masque) = d[7..].split_at_checked(l)?;
    // Mis tel quel dans un en-tête HTTP.
    if pret > 1 || pret == 0 && jeton.is_empty() || !jeton.iter().all(u8::is_ascii_graphic) {
        return None;
    }
    let place = Place {
        pret: pret == 1,
        morceaux: u32::from_be_bytes(morceaux),
        jeton: String::from_utf8(jeton.to_vec()).ok()?,
        masque: masque.to_vec(),
    };
    let segments = place.morceaux.div_ceil(shhdrop_core::format::SEG_CHUNKS);
    (place.pret || masque.len() == segments.div_ceil(8) as usize).then_some(place)
}

/// `0x0F` : le message `m` au nom du membre d'un groupe dont voici le jeton. Sans `membre` : `m`, à deux.
pub fn au_nom(membre: Option<&Jeton>, m: Vec<u8>) -> Vec<u8> {
    match membre {
        Some(j) => message(AU_NOM, &[j, &m]),
        None => m,
    }
}

/// `0x10` : membres d'un groupe (empreinte de leur jeton, administrateur) à l'`epoque`. `jeton` :
/// « demande », pour une boîte neuve ; vide sinon. `None` : plus de 255 membres ou jeton trop long.
pub fn lister(
    id: &Id,
    ecriture: &Jeton,
    epoque: u64,
    membres: &[(Jeton, bool)],
    jeton: &[u8],
) -> Option<Vec<u8>> {
    let n = u8::try_from(membres.len()).ok()?;
    let l = u16::try_from(jeton.len()).ok()?;
    let mut m = message(LISTER, &[id, ecriture, &epoque.to_be_bytes(), &[n]]);
    for (l, administre) in membres {
        m.extend_from_slice(l);
        m.push(u8::from(*administre));
    }
    m.extend_from_slice(&l.to_be_bytes());
    m.extend_from_slice(jeton);
    Some(m)
}

/// `0x11`, au nom d'un jeton d'accès : il ne vaut plus rien, l'empreinte `l` prend sa place.
pub fn prendre_place(id: &Id, ecriture: &Jeton, l: &Jeton) -> Vec<u8> {
    message(PRENDRE_PLACE, &[id, ecriture, l])
}

/// Gestes d'un canal, au nom d'un de ses membres (`server/internal/boites/canaux.go`).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SurCanal {
    Changer = 0x12,
    Remettre = 0x13,
    Lire = 0x14,
    PoserRemise = 0x15,
    Repondre = 0x16,
    PoserLien = 0x17,
    RefuserDemande = 0x18,
    Quitter = 0x19,
}

pub fn canal(id: &Id, ecriture: &Jeton, membre: &Jeton, quoi: SurCanal, corps: &[u8]) -> Vec<u8> {
    au_nom(Some(membre), message(quoi as u8, &[id, ecriture, corps]))
}

/// `0x1A` : accueil du canal dont voici le jeton du lien.
pub fn ouvrir_lien_canal(id: &Id, lien: &Jeton) -> Vec<u8> {
    message(0x1A, &[id, lien])
}

/// Premier octet d'un [`SurCanal::Lire`] : demandes d'entrée.
pub const LIRE_DEMANDES: u8 = 3;

/// Empreinte du jeton d'un lien, canal ou groupe, que garde le serveur.
pub fn empreinte_lien(jeton: &Jeton) -> [u8; 32] {
    sha256(&[b"shhgone/v1/boite/lien", &jeton[..]].concat())
}

/// `0x1A` : réponse à notre demande d'entrée dans un groupe, sous notre jeton d'accès.
pub fn lire_reponse_groupe(id: &Id, acces: &Jeton) -> Vec<u8> {
    message(0x1A, &[id, &[1], acces])
}

/// `0x1B` pour un groupe : avant le jeton, la preuve anti-robot, { altcha, shown_at } en JSON, 65 535 octets au plus.
pub fn demander_groupe(
    id: &Id,
    lien: &Jeton,
    l: &Jeton,
    demande: &[u8],
    preuve: &[u8],
    jeton: &[u8],
) -> Vec<u8> {
    let n = (preuve.len() as u16).to_be_bytes();
    demander_entree(id, lien, l, demande, &[&n, preuve, jeton].concat())
}

/// `0x1B` : demande d'entrée, `l` étant l'empreinte de notre jeton, contre un jeton « demande ».
pub fn demander_entree(id: &Id, lien: &Jeton, l: &Jeton, demande: &[u8], jeton: &[u8]) -> Vec<u8> {
    message(0x1B, &[id, lien, l, demande, jeton])
}

/// `0x0E` : laissez-passer, premier message d'une connexion, puis avant la fin du précédent.
pub fn passe(jeton: &[u8]) -> Vec<u8> {
    message(PASSE, &[jeton])
}

/// Message du serveur. `rang` 0 : trame volatile.
#[derive(PartialEq, Eq)]
pub enum Recu<'a> {
    Trame {
        boite: IdBoite,
        rang: u64,
        trame: &'a [u8],
    },
    /// `0x81` d'une autre taille que 25 + 4 140 octets : la connexion est coupée.
    TrameInvalide,
    Accuse {
        id: Id,
        premier: u64,
    },
    Refus {
        id: Id,
        code: u8,
    },
    AbonnementRefuse(IdBoite),
    /// Fin du rattrapage, et rang atteint.
    AJour(IdBoite, u64),
    Trou(IdBoite),
    /// `0x88` : conversation finie, à la place de `0x85` ou à tout moment ; définitif.
    Fermee(IdBoite),
    /// `0x89` : identifiant de la base des boîtes, premier message de chaque connexion.
    Base([u8; 16]),
    /// `0x8A` : empreintes des clés des laissez-passer, les mêmes pour tous : période passée (zéros :
    /// aucune), en cours, suivante. Après `0x89`, et à chaque laissez-passer accepté.
    Passes {
        periode: u64,
        kids: [[u8; 32]; 3],
    },
    Resultat {
        id: Id,
        donnees: &'a [u8],
    },
}

fn seize(m: &[u8]) -> [u8; 16] {
    let mut x = [0; 16];
    x.copy_from_slice(&m[1..17]);
    x
}

fn u64_a(m: &[u8], o: usize) -> u64 {
    let mut x = [0; 8];
    x.copy_from_slice(&m[o..o + 8]);
    u64::from_be_bytes(x)
}

/// `None` : type inconnu ou taille fausse (ignoré, comme le site).
pub fn lire(m: &[u8]) -> Option<Recu<'_>> {
    let t = *m.first()?;
    Some(match (t, m.len()) {
        (TRAME, l) if l > 25 && TAILLES4.contains(&(l - 25)) => Recu::Trame {
            boite: seize(m),
            rang: u64_a(m, 17),
            trame: &m[25..],
        },
        (TRAME, _) => Recu::TrameInvalide,
        (ACCUSE, 25) => Recu::Accuse {
            id: seize(m),
            premier: u64_a(m, 17),
        },
        (REFUS, 18) => Recu::Refus {
            id: seize(m),
            code: m[17],
        },
        (REFUSE, 17) => Recu::AbonnementRefuse(seize(m)),
        (A_JOUR, 25) => Recu::AJour(seize(m), u64_a(m, 17)),
        (TROU, 17) => Recu::Trou(seize(m)),
        (FERMEE, 17) => Recu::Fermee(seize(m)),
        (BASE, 17) => Recu::Base(seize(m)),
        (PASSES, 101) => Recu::Passes {
            periode: u64::from(u32::from_be_bytes([m[1], m[2], m[3], m[4]])),
            kids: [5, 37, 69].map(|o| {
                let mut k = [0; 32];
                k.copy_from_slice(&m[o..o + 32]);
                k
            }),
        },
        (RESULTAT, 17..) => Recu::Resultat {
            id: seize(m),
            donnees: &m[17..],
        },
        _ => return None,
    })
}

/// Morceaux du point dont `p` est le premier.
pub fn morceaux_point(p: &[u8]) -> usize {
    match p {
        [b'S', b'H', b'P', b'2', ..] => p.get(13).map_or(1, |n| usize::from(*n)),
        _ => 1,
    }
}

/// Époque en clair d'un point, ou d'un de ses morceaux, rendu par `0x07` ; `None` : taille fausse ou époque au-delà
/// de [`ENTIER_MAX`].
pub fn epoque_point(point: &[u8]) -> Option<u64> {
    if point.len() != TAILLE_POINT {
        return None;
    }
    Some(u64_a(point, 4)).filter(|e| *e <= ENTIER_MAX)
}
