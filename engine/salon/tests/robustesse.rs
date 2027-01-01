// Robustesse : 100 000 entrées pseudo-aléatoires (xorshift32, graine fixe, donc rejouable) pour
// chaque fonction qui lit des octets ou du texte venus de l'extérieur. Aucune ne doit paniquer
// (`catch_unwind`) ; les erreurs, elles, sont attendues. Durée : quelques secondes en debug
// (mesurée) : pas besoin de le réserver à la CI en release. Les lectures qui vérifient une signature
// ou ouvrent un chiffrement à clé publique ont moins d'entrées (`N_LENT`).
use openmls::prelude::BasicCredential;
use shhdrop_core::{KLien, KMdp};
use shhdrop_salon::{
    Activite, CleIdentite, ClesSalon, Demande, EN_TETE4_CONTROLE, EnTete, Enveloppe, Graine,
    Message, Parle, ProfilSigne, RefPiece, Regle, SortePiece, SorteSignal, TAILLE_TRAME, Trousseau,
    boite_demandes, certifier, cle_recherche, cles_boite, cles_salon, decoder, decoder_carnet,
    encoder, encoder_carnet, invitation_qr, lire_certificat, lire_credential_compte, lire_en_tete,
    lire_en_tete4, lire_entree_signee, lire_invitation_qr, nettoyer_nom, nettoyer_nom_salon,
    nettoyer_texte, ouvrir, ouvrir_colis, ouvrir_description, ouvrir4, preparer_texte, sceller,
    sceller_demande, sceller_description, sceller4, verifier_pseudo,
};
use std::panic::{AssertUnwindSafe, catch_unwind};

const N: usize = 100_000;
const N_LENT: usize = 2_000;

/// xorshift32 (x ^= x << 13, x ^= x >> 17, x ^= x << 5), état initial non nul.
struct Xs(u32);

impl Xs {
    fn next(&mut self) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        self.next() as usize % n
    }
    fn bytes(&mut self, len: usize) -> Vec<u8> {
        (0..len).map(|_| self.next() as u8).collect()
    }
}

/// Appelle `f` sur chacune des `n` entrées et compte les paniques ; les entrées en cause sont
/// affichées (en hex, tronquées) pour pouvoir les rejouer.
fn sans_panique_n<T: AsRef<[u8]>>(
    n: usize,
    nom: &str,
    mut entree: impl FnMut(usize) -> T,
    f: impl Fn(&T),
) {
    let mut paniques = 0;
    for i in 0..n {
        let x = entree(i);
        if catch_unwind(AssertUnwindSafe(|| f(&x))).is_err() {
            paniques += 1;
            if paniques <= 3 {
                let b = x.as_ref();
                let h: String = b.iter().take(64).map(|c| format!("{c:02x}")).collect();
                eprintln!("{nom} : panique à l'entrée {i} ({} octets) : {h}", b.len());
            }
        }
    }
    assert_eq!(paniques, 0, "{nom} : {paniques} paniques sur {n} entrées");
}

fn sans_panique<T: AsRef<[u8]>>(nom: &str, entree: impl FnMut(usize) -> T, f: impl Fn(&T)) {
    sans_panique_n(N, nom, entree, f);
}

fn cles() -> ClesSalon {
    cles_salon(&KLien::from_bytes([7; 32]), &KMdp::from_bytes([9; 32]))
}

/// Une trame valide de départ, puis des variantes : octets tirés au hasard, trame valide dont
/// quelques octets changent, tailles voisines de 4 140.
fn trame(rng: &mut Xs, base: &[u8]) -> Vec<u8> {
    match rng.below(4) {
        0 => {
            let n = rng.below(5000);
            rng.bytes(n)
        }
        1 => {
            let mut t = base.to_vec();
            for _ in 0..=rng.below(3) {
                let at = rng.below(t.len());
                t[at] ^= (rng.next() as u8) | 1;
            }
            t
        }
        2 => {
            let mut t = base.to_vec();
            let n = (TAILLE_TRAME + rng.below(5)).saturating_sub(2);
            t.resize(n, rng.next() as u8);
            t.truncate(n);
            t
        }
        _ => {
            // Marque et drapeaux valides, reste au hasard.
            let mut t = rng.bytes(TAILLE_TRAME);
            t[..4].copy_from_slice(b"SHC3");
            t[4] = (rng.next() % 16) as u8;
            t
        }
    }
}

fn trame_valide(cles: &ClesSalon) -> Vec<u8> {
    let charge = encoder(&Enveloppe {
        id: [1; 16],
        heure_ms: 1,
        regle: Regle::Desactive,
        message: Message::Texte { x: "Allo".into() },
    })
    .unwrap();
    let en_tete = EnTete {
        volatile: false,
        regle: Regle::Desactive,
    };
    sceller(cles, en_tete, &charge).unwrap().to_vec()
}

#[test]
fn ouvrir_et_lire_en_tete_sans_panique() {
    let c = cles();
    let base = trame_valide(&c);
    let mut rng = Xs(0x1234_5678);
    sans_panique(
        "ouvrir",
        |_| trame(&mut rng, &base),
        |t| {
            let _ = ouvrir(&c, t);
        },
    );
    let mut rng = Xs(0x0BAD_CAFE);
    sans_panique(
        "lire_en_tete",
        |_| trame(&mut rng, &base),
        |t| {
            let _ = lire_en_tete(t);
        },
    );
}

/// Charges de message : octets quelconques, JSON presque valide (un octet change, ou la fin est
/// coupée), JSON de structure variée.
fn charge(rng: &mut Xs, modeles: &[Vec<u8>]) -> Vec<u8> {
    match rng.below(5) {
        0 => {
            let n = rng.below(4200);
            rng.bytes(n)
        }
        1 | 2 => {
            let mut m = modeles[rng.below(modeles.len())].clone();
            for _ in 0..=rng.below(2) {
                let at = rng.below(m.len());
                m[at] = rng.next() as u8;
            }
            m
        }
        3 => {
            let mut m = modeles[rng.below(modeles.len())].clone();
            m.truncate(rng.below(m.len() + 1));
            m
        }
        _ => {
            // Fragments de JSON mis bout à bout.
            const MORCEAUX: [&str; 16] = [
                "{",
                "}",
                "[",
                "]",
                "\"",
                ":",
                ",",
                "null",
                "1e999",
                "-0",
                "\\u0000",
                "\\ud800",
                "\"k\":\"texte\"",
                "\"v\":3",
                "\"x\":\"a\"",
                "9007199254740993",
            ];
            let mut s = String::new();
            for _ in 0..=rng.below(40) {
                s.push_str(MORCEAUX[rng.below(MORCEAUX.len())]);
            }
            s.into_bytes()
        }
    }
}

fn modeles() -> Vec<Vec<u8>> {
    let appel = [8; 16];
    let sorte = |sorte| Message::Piece {
        r: Graine::new([4; 32]),
        piece: [3; 16],
        palier: 16,
        nom: "a.png".into(),
        mime: "image/png".into(),
        taille: 5,
        sorte,
        duree_ms: Some(1),
    };
    [
        Message::Texte {
            x: "Allo été".into(),
        },
        sorte(SortePiece::Image),
        sorte(SortePiece::Vocal),
        Message::Reaction {
            cible: [2; 16],
            emoji: "😀".into(),
        },
        Message::Reponse {
            cible: [2; 16],
            x: "oui".into(),
        },
        Message::Modif {
            cible: [2; 16],
            x: "non".into(),
        },
        Message::Retrait { cible: [2; 16] },
        Message::Ecrit,
        Message::Activite { a: Activite::Vocal },
        Message::Recu {
            ids: vec![[1; 16], [2; 16]],
        },
        Message::Vu { ids: vec![[1; 16]] },
        Message::PieceOuverte { ids: vec![[1; 16]] },
        Message::PieceTelechargee { ids: vec![[1; 16]] },
        Message::Regle {
            regle: Regle::CinqMinutes,
        },
        Message::Profil {
            pseudo: "Alice".into(),
            couleur: 3,
            avatar: Some(RefPiece {
                r: Graine::new([4; 32]),
                piece: [3; 16],
                palier: 16,
            }),
        },
        Message::Depart,
        Message::Carnet {
            profils: vec![profil(1), profil(2)],
        },
        Message::Rotation {
            n: 3,
            cle: Graine::new([6; 32]),
        },
        Message::AppelPresent {
            appel,
            video: true,
            muet: true,
            masque: true,
        },
        Message::AppelFin {
            appel,
            gratuit: true,
        },
        Message::AppelSonne {
            appel,
            video: false,
            pour: vec![0, 7],
        },
        Message::AppelRefus {
            appel,
            attente: true,
        },
        Message::AppelSignal {
            appel,
            pour: 2,
            sorte: SorteSignal::depuis_nom("glace").unwrap(),
            i: 0,
            n: 1,
            x: "a".into(),
        },
    ]
    .into_iter()
    .map(|message| {
        encoder(&Enveloppe {
            id: [5; 16],
            heure_ms: 1_700_000_000_000,
            regle: Regle::UneHeure,
            message,
        })
        .unwrap()
        .to_vec()
    })
    .collect()
}

fn profil(siege: u8) -> ProfilSigne {
    ProfilSigne {
        siege,
        pseudo: format!("Membre{siege}"),
        couleur: 1,
        sig: [siege; 64],
    }
}

#[test]
fn decoder_sans_panique() {
    let m = modeles();
    let mut rng = Xs(0xDEC0_DE01);
    sans_panique(
        "decoder",
        |_| charge(&mut rng, &m),
        |b| {
            let _ = decoder(b);
        },
    );
}

/// Variantes d'octets valides : tirés au hasard, un à trois octets changés, coupés, rallongés.
fn altere(rng: &mut Xs, base: &[u8]) -> Vec<u8> {
    let mut b = base.to_vec();
    match rng.below(5) {
        0 => {
            let n = rng.below(base.len() + 50);
            return rng.bytes(n);
        }
        1 => b.truncate(rng.below(base.len() + 1)),
        2 => {
            let n = 1 + rng.below(3);
            b.extend(rng.bytes(n));
        }
        _ => {
            for _ in 0..=rng.below(3) {
                let at = rng.below(b.len());
                b[at] = rng.next() as u8;
            }
        }
    }
    b
}

#[test]
fn trame4_sans_panique() {
    let c = cles_boite(&[5; 32]);
    let base = sceller4(&c, EN_TETE4_CONTROLE, b"charge").unwrap();
    let mut rng = Xs(0x5C40_0001);
    sans_panique(
        "ouvrir4 et lire_en_tete4",
        |_| altere(&mut rng, &base),
        |t| {
            let _ = (lire_en_tete4(t), ouvrir4(&c, t));
        },
    );
}

#[test]
fn carnet_et_description_sans_panique() {
    let base = encoder_carnet(&[profil(1), profil(2), profil(3)]).unwrap();
    let mut rng = Xs(0xCA47_0001);
    sans_panique(
        "decoder_carnet",
        |_| altere(&mut rng, &base),
        |c| {
            let _ = decoder_carnet(c);
        },
    );
    // Contenu hostile sous un scellement valide : `description.rs` (forme interne).
    let (k, tag) = ([7; 32], [9; 16]);
    let base = sceller_description(&k, &tag, 1, &[1; 900], &base).unwrap();
    sans_panique_n(
        N_LENT,
        "ouvrir_description",
        |_| altere(&mut rng, &base),
        |d| {
            let _ = ouvrir_description(&k, &tag, 1, d);
        },
    );
}

#[test]
fn colis_demande_et_identite_sans_panique() {
    let v: serde_json::Value =
        serde_json::from_str(include_str!("../../vectors/salon-v4.json")).unwrap();
    let hex = |v: &serde_json::Value| -> Vec<u8> {
        let s = v.as_str().unwrap();
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect()
    };
    let colis = hex(&v["colis"]["colis_hex"]);
    let valide = &v["colis"]["ouverture"][0];
    let graine: [u8; 32] = hex(&valide["graine"]).try_into().unwrap();
    let role: [u8; 32] = hex(&valide["cle_role"]).try_into().unwrap();
    let mut rng = Xs(0xC0_115A);
    sans_panique_n(
        N_LENT,
        "ouvrir_colis",
        |_| altere(&mut rng, &colis),
        |c| {
            let _ = ouvrir_colis(&graine, &role, 4, 7, c);
        },
    );
    let cle = CleIdentite::depuis_graine(&[3; 32]);
    let boite = boite_demandes(&[4; 32]);
    let trousseau = Trousseau::nouveau(&[5; 32], 20_000);
    let demande = sceller_demande(
        &Demande {
            ik: cle.ik(),
            parle: Parle::signer(&cle, 20_000, &cle.ik()),
            preuve_qr: Some([1; 32]),
            vignette: None,
            entree_signee: vec![2; 110],
            welcome: vec![3; 500],
            message: "Bonjour".into(),
        },
        &cle.ik(),
        &trousseau.cle_certifiee(&cle, &boite).unwrap(),
        &boite,
        20_000,
    )
    .unwrap();
    sans_panique_n(
        N_LENT,
        "ouvrir_demande",
        |_| altere(&mut rng, &demande),
        |d| {
            let _ = trousseau.ouvrir_demande(d, &boite);
        },
    );
    let entree = [&[5][..], b"Alice", &cle.ik(), &[0, 0, 0x51, 0x41], &[7; 64]].concat();
    sans_panique_n(
        N_LENT,
        "lire_entree_signee",
        |_| altere(&mut rng, &entree),
        |e| {
            let _ = lire_entree_signee(e, &cle.ik());
        },
    );
    let appareil = CleIdentite::depuis_graine(&[6; 32]).ik();
    let certificat = certifier(&cle, &appareil, 20_801).octets();
    sans_panique_n(
        N_LENT,
        "lire_certificat et lire_credential_compte",
        |_| altere(&mut rng, &certificat),
        |c| {
            let _ = lire_certificat(c);
            let _ = lire_credential_compte(&BasicCredential::new(c.clone()).into(), &appareil);
        },
    );
    let qr = invitation_qr(&cle, &boite, &[5; 16]);
    sans_panique_n(
        10 * N_LENT,
        "lire_invitation_qr",
        |_| altere(&mut rng, qr.as_bytes()),
        |q| {
            let _ = lire_invitation_qr(&String::from_utf8_lossy(q));
        },
    );
}

/// Texte tiré de points de code choisis pour les cas durs (marques, étiquettes, invisibles,
/// émojis, écritures variées) ou de n'importe quel caractère valide.
fn texte(rng: &mut Xs) -> String {
    const POOL: [char; 40] = [
        'a',
        'Z',
        '0',
        ' ',
        '\n',
        '\t',
        '\u{0}',
        '\u{7f}',
        '\u{85}',
        '\'',
        '\u{2019}',
        '-',
        '\u{301}',
        '\u{334}',
        '\u{200B}',
        '\u{200D}',
        '\u{202E}',
        '\u{2066}',
        '\u{FE0F}',
        '\u{E0067}',
        '\u{E007F}',
        '\u{1F3F4}',
        '😀',
        '🇫',
        '\u{1F3FD}',
        'é',
        'Å',
        '\u{212B}',
        'А',
        'α',
        '한',
        '\u{1100}',
        '日',
        'ひ',
        'ㄅ',
        'م',
        'ש',
        'न',
        '\u{94D}',
        '\u{FFFD}',
    ];
    let n = if rng.below(50) == 0 {
        rng.below(5000)
    } else {
        rng.below(40)
    };
    (0..n)
        .map(|_| {
            if rng.below(4) == 0 {
                loop {
                    if let Some(c) = char::from_u32(rng.next() % 0x11_0000) {
                        break c;
                    }
                }
            } else {
                POOL[rng.below(POOL.len())]
            }
        })
        .collect()
}

#[test]
fn nettoyer_texte_sans_panique() {
    let mut rng = Xs(0x7E57_0001);
    sans_panique(
        "nettoyer_texte",
        |_| texte(&mut rng),
        |s| {
            let _ = nettoyer_texte(s);
        },
    );
}

#[test]
fn verifier_pseudo_sans_panique() {
    let mut rng = Xs(0x7E57_0002);
    sans_panique(
        "verifier_pseudo",
        |_| texte(&mut rng),
        |s| {
            let _ = verifier_pseudo(s);
        },
    );
}

/// Un texte déjà nettoyé ne change plus : ce que l'un envoie, l'autre l'accepte et l'affiche tel
/// quel.
#[test]
fn nettoyages_idempotents() {
    let mut rng = Xs(0x7E57_0003);
    for _ in 0..20_000 {
        let s = texte(&mut rng);
        let n = nettoyer_nom(&s);
        assert_eq!(nettoyer_nom(&n), n, "{s:?}");
        for f in [
            nettoyer_texte,
            preparer_texte,
            nettoyer_nom_salon,
            verifier_pseudo,
        ] {
            if let Ok(p) = f(&s) {
                assert_eq!(f(&p).as_ref(), Ok(&p), "{s:?}");
            }
        }
        let c = cle_recherche(&s);
        assert_eq!(cle_recherche(&c), c, "{s:?}");
    }
}
