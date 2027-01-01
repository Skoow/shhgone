// Vecteurs écrits ailleurs, rejoués ici : engine/vectors/boites-ws-v1.json (écrit par le serveur
// Go : octets exacts de chaque message du WebSocket des boîtes) et engine/vectors/transport-v1.json
// (écrit par engine/salon : boîte et jetons tirés de S_conv). Mêmes scénarios que
// `vecteurs_boites_ws_v1` de web/src/messagerie/transport.test.ts.
mod banc;

use banc::*;
use serde_json::{Value, json};
use shhdrop_messagerie::Evenement;
use shhdrop_messagerie::protocole::{self, Code, Id, IdBoite, Jeton, Recu, lire_place};
use shhdrop_salon::{cles_boite, jeton_lecture};

fn fichier(nom: &str) -> Value {
    let chemin = format!("{}/../vectors/{nom}", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(chemin).expect(nom)).expect(nom)
}

struct Vecteur {
    m: Vec<u8>,
    champs: Value,
}

impl Vecteur {
    fn de(v: &Value, cote: &str, label: &str) -> Self {
        let l = v[cote].as_array().unwrap();
        let x = l.iter().find(|x| x["label"] == label).expect(label);
        assert_eq!(
            x["type"],
            x["octets"].as_str().map(|o| de_h(&o[..2])[0]).unwrap()
        );
        Self {
            m: de_h(x["octets"].as_str().unwrap()),
            champs: x["champs"].clone(),
        }
    }
    fn o(&self, k: &str) -> Vec<u8> {
        de_h(self.champs[k].as_str().expect(k))
    }
    fn t<const N: usize>(&self, k: &str) -> [u8; N] {
        self.o(k).try_into().expect(k)
    }
    /// Entier de 64 bits écrit en hex.
    fn u64(&self, k: &str) -> u64 {
        u64::from_be_bytes(self.t(k))
    }
    /// Compte écrit en décimal.
    fn n(&self, k: &str) -> usize {
        self.champs[k].as_str().expect(k).parse().expect(k)
    }
}

fn ws() -> Value {
    fichier("boites-ws-v1.json")
}

#[test]
fn table_des_codes_de_refus() {
    let v = ws();
    let table = [
        ("boite", Code::BoiteInconnue),
        ("pleine", Code::BoitePleine),
        ("trame", Code::Trame),
        ("limite", Code::Limite),
        ("jeton", Code::Jeton),
        ("perime", Code::Perime),
        ("no_point", Code::NoPoint),
        ("requete", Code::Requete),
        ("fermee", Code::Fermee),
    ];
    assert_eq!(v["codes"].as_object().unwrap().len(), table.len());
    for (nom, code) in table {
        let c = u8::try_from(v["codes"][nom].as_u64().unwrap()).unwrap();
        assert!(Code::lire(c) == Some(code) && code as u8 == c, "{nom}");
    }
    let x = &fichier("boites-fichiers-ws-v1.json")["codes"]["fichier"];
    assert!(*x == 10 && Code::lire(10) == Some(Code::Fichier));
    assert!(Code::lire(11) == Some(Code::Demandes));
    assert!(Code::lire(0).is_none() && Code::lire(12).is_none());
}

/// Chaque message du client refait par le codec à partir de ses seuls champs.
#[test]
fn octets_du_client() {
    let v = ws();
    let c = |label| Vecteur::de(&v, "client", label);
    let x = c("abonner, deux boîtes");
    let lot: Vec<(IdBoite, Jeton, u64)> = (0..x.n("n"))
        .map(|i| {
            (
                x.t(&format!("boite_{i}")),
                x.t(&format!("lecture_{i}")),
                x.u64(&format!("depuis_{i}")),
            )
        })
        .collect();
    assert_eq!(protocole::abonner(&lot), x.m);
    let x = c("déposer, une trame");
    let trames: Vec<Vec<u8>> = (0..x.n("k")).map(|i| x.o(&format!("trame_{i}"))).collect();
    assert_eq!(
        protocole::deposer(&x.t("id"), &x.t("ecriture"), &trames, None),
        x.m
    );
    let x = c("déposer en retirant");
    let retire = x.t("retire");
    assert_eq!(
        protocole::deposer(&x.t("id"), &x.t("ecriture"), &trames, Some(&retire)),
        x.m
    );
    let x = c("lu");
    assert_eq!(
        protocole::lu(&x.t("boite"), &x.t("lecture"), x.u64("rang")),
        x.m
    );
    let x = c("volatil");
    assert_eq!(protocole::volatil(&x.t("ecriture"), &x.o("trame")), x.m);
    for label in ["créer contre un jeton", "remplacer les lecteurs"] {
        let x = c(label);
        let lecteurs: Vec<Jeton> = (0..x.n("n"))
            .map(|i| x.t(&format!("lecture_{i}")))
            .collect();
        assert_eq!(
            protocole::creer(&x.t("id"), &x.t("ecriture"), &lecteurs, &x.o("jeton")),
            Some(x.m)
        );
    }
    let x = c("poser le point");
    assert_eq!(
        protocole::poser_point(&x.t("id"), &x.t("ecriture"), &x.o("point")),
        x.m
    );
    let x = c("lire le point");
    assert_eq!(protocole::lire_point(&x.t("id"), &x.t("ecriture")), x.m);
    let x = c("relais d'appel");
    assert_eq!(
        protocole::relais(&x.t("id"), &x.t("boite"), &x.t("lecture")),
        x.m
    );
    let x = c("déposer au nom d'un membre");
    let trames: Vec<Vec<u8>> = (0..x.n("k")).map(|i| x.o(&format!("trame_{i}"))).collect();
    let m = protocole::deposer(&x.t("id"), &x.t("ecriture"), &trames, None);
    assert_eq!(protocole::au_nom(Some(&x.t("membre")), m), x.m);
    let x = c("liste d'un groupe");
    let membres: Vec<(Jeton, bool)> = (0..x.n("n"))
        .map(|i| (x.t(&format!("l_{i}")), x.n(&format!("administre_{i}")) == 1))
        .collect();
    let (id, ecriture) = (x.t("id"), x.t("ecriture"));
    let m = protocole::lister(&id, &ecriture, x.u64("epoque"), &membres, &x.o("jeton"));
    assert_eq!(protocole::au_nom(Some(&x.t("membre")), m.unwrap()), x.m);
    let x = c("prendre sa place");
    let m = protocole::prendre_place(&x.t("id"), &x.t("ecriture"), &x.t("l"));
    assert_eq!(protocole::au_nom(Some(&x.t("membre")), m), x.m);
    let x = c("fermer");
    assert_eq!(
        protocole::fermer(&x.t("id"), &x.t("boite"), &x.t("lecture")),
        x.m
    );
    let x = c("laissez-passer");
    assert_eq!(protocole::passe(&x.o("jeton")), x.m);
    assert_eq!(v["client"].as_array().unwrap().len(), 15);
}

/// Chaque message du serveur lu par le codec : mêmes champs que le fichier.
#[test]
fn octets_du_serveur() {
    let v = ws();
    for x in v["serveur"].as_array().unwrap() {
        let label = x["label"].as_str().unwrap();
        let x = Vecteur::de(&v, "serveur", label);
        let lu = protocole::lire(&x.m).expect(label);
        let attendu = match x.m[0] {
            0x81 => {
                Recu::Trame {
                    boite: x.t("boite"),
                    rang: x.u64("rang"),
                    trame: &x.o("trame"),
                } == lu
            }
            0x82 => {
                Recu::Accuse {
                    id: x.t("id"),
                    premier: x.u64("premier"),
                } == lu
            }
            0x83 => {
                Recu::Refus {
                    id: x.t("id"),
                    code: x.n("code") as u8,
                } == lu
            }
            0x84 => Recu::AbonnementRefuse(x.t("boite")) == lu,
            0x85 => Recu::AJour(x.t("boite"), x.n("rang") as u64) == lu,
            0x86 => Recu::Trou(x.t("boite")) == lu,
            0x88 => Recu::Fermee(x.t("boite")) == lu,
            0x89 => Recu::Base(x.t("base")) == lu,
            0x8A => {
                Recu::Passes {
                    periode: x.n("periode") as u64,
                    kids: [x.t("kid_0"), x.t("kid_1"), x.t("kid_2")],
                } == lu
            }
            0x87 => {
                Recu::Resultat {
                    id: x.t("id"),
                    donnees: &x.o("donnees"),
                } == lu
            }
            t => panic!("type inconnu : {t:#x}"),
        };
        assert!(attendu, "{label}");
        // Tronqué ou allongé d'un octet : refusé (seul 0x87 porte des données de taille libre).
        assert!(
            protocole::lire(&x.m[..x.m.len() - 1])
                .is_none_or(|r| r == Recu::TrameInvalide || x.m[0] == 0x87)
        );
        let long = cat(&[&x.m, &[0]]);
        assert!(protocole::lire(&long).is_none_or(|r| r == Recu::TrameInvalide || x.m[0] == 0x87));
    }
    assert!(protocole::lire(&[]).is_none() && protocole::lire(&[0x8A; 17]).is_none());
}

/// Abonner, déposer, lu : octets envoyés par le transport.
#[test]
fn abonner_deposer_lu() {
    let v = ws();
    let (ab, dep, lu) = (
        Vecteur::de(&v, "client", "abonner, deux boîtes"),
        Vecteur::de(&v, "client", "déposer, une trame"),
        Vecteur::de(&v, "client", "lu"),
    );
    let (b0, b1): (IdBoite, IdBoite) = (ab.t("boite_0"), ab.t("boite_1"));
    assert_eq!(lu.t::<16>("boite"), b0);
    let ecrite = conv_a(dep.t("ecriture"), vec![]);
    let mut b = Banc::new(vec![(b0, ecrite), (b1, conv(vec![]))]);
    b.abonner(b0, ab.t("lecture_0"), ab.u64("depuis_0"));
    b.abonner(b1, ab.t("lecture_1"), ab.u64("depuis_1"));
    b.ouvrir();
    assert_eq!(b.ws[0].envoyes, [ab.m]);
    b.recoit(en_boite(0x85, &b0));
    b.recoit(en_trame(&b0, lu.u64("rang"), &t1()));
    assert_eq!(b.ws[0].de(0x03).last().unwrap(), &lu.m);
    let id: Id = dep.t("id");
    b.garder_envoi(b0, un_envoi(id, vec![dep.o("trame_0")]));
    assert_eq!(b.envoyer(b0, id), None);
    assert_eq!(b.ws[0].de(0x02), [dep.m]);
}

/// Créer, remplacer les lecteurs, poser et lire le point : octets du client, résultats et refus
/// du serveur.
#[test]
fn creer_remplacer_poser_lire_le_point() {
    let v = ws();
    let c = |label| Vecteur::de(&v, "client", label);
    let s = |label| Vecteur::de(&v, "serveur", label);
    let (cr, rl, po, li) = (
        c("créer contre un jeton"),
        c("remplacer les lecteurs"),
        c("poser le point"),
        c("lire le point"),
    );
    let id: Id = cr.t("id");
    let mut b = Banc::new(vec![]);
    b.ev(Evenement::Creer {
        id,
        ecriture: cr.t("ecriture"),
        lecteurs: vec![cr.t("lecture_0"), cr.t("lecture_1")],
        jeton: cr.o("jeton"),
    });
    b.ouvrir();
    assert_eq!(b.ws[0].envoyes, [cr.m]);
    let rc = s("résultat de créer");
    b.recoit(rc.m.clone());
    assert_eq!(
        b.reponses[0]["resultat"],
        json!({ "boite": h(&rc.o("donnees")) })
    );
    b.ev(Evenement::Creer {
        id,
        ecriture: rl.t("ecriture"),
        lecteurs: vec![rl.t("lecture_0")],
        jeton: vec![],
    });
    assert_eq!(b.ws[0].de(0x05)[1], rl.m);
    b.recoit(rc.m);
    assert_eq!(b.reponses.len(), 2);
    b.ev(Evenement::PoserPoint {
        membre: None,
        id,
        ecriture: po.t("ecriture"),
        point: po.o("point"),
    });
    assert_eq!(b.ws[0].de(0x06), [po.m]);
    b.recoit(s("résultat de poser le point").m);
    assert_eq!(b.reponses[2]["resultat"], "point_pose");
    let lire = |b: &mut Banc| {
        b.ev(Evenement::LirePoint {
            membre: None,
            id,
            ecriture: li.t("ecriture"),
        })
    };
    lire(&mut b);
    assert_eq!(b.ws[0].de(0x07), std::slice::from_ref(&li.m));
    let point = s("résultat de lire le point").o("donnees");
    b.recoit(s("résultat de lire le point").m);
    let epoque = u64::from_be_bytes(point[4..12].try_into().unwrap());
    assert_eq!(
        b.reponses[3]["resultat"],
        json!({ "epoque": epoque, "point": h(&point) })
    );
    lire(&mut b);
    b.recoit(s("refus, aucun point").m);
    assert_eq!(b.reponses[4]["resultat"], "point_absent");
    lire(&mut b);
    b.recoit(s("refus, boîte pleine").m);
    assert_eq!(b.reponses[5]["erreur"], "boite_pleine");
}

/// Trame, trame volatile, accusé, à jour, trou, abonnement refusé : lus du serveur.
#[test]
fn messages_du_serveur() {
    let v = ws();
    let s = |label| Vecteur::de(&v, "serveur", label);
    let (tr, vol) = (s("trame"), s("trame volatile (rang 0)"));
    let dep = Vecteur::de(&v, "client", "déposer, une trame");
    let b0: IdBoite = tr.t("boite");
    let id: Id = dep.t("id");
    let ecrite = conv_a(dep.t("ecriture"), vec![]);
    let mut b = Banc::new(vec![(b0, ecrite)]);
    b.abonner(b0, LECTURE, 0);
    b.ouvrir();
    b.recoit(s("trou").m);
    b.recoit(s("à jour").m);
    b.recoit(tr.m.clone());
    b.recoit(vol.m.clone());
    assert_eq!(b.recus, [(b0, tr.u64("rang"))]);
    assert_eq!(b.volatiles, [(b0, vol.o("trame"))]);
    assert!(b.signaux.contains(&signal("trou", &b0)));
    b.garder_envoi(b0, un_envoi(id, vec![dep.o("trame_0")]));
    assert_eq!(b.envoyer(b0, id), None);
    b.recoit(s("accusé").m);
    assert!(b.envois(&b0).is_empty());
    b.recoit(s("abonnement refusé").m);
    assert!(b.signaux.contains(&signal("refus", &b0)));
}

/// Relais d'appel et trame volatile : octets du client, réponse du serveur ; rien sans boîte
/// prête.
#[test]
fn relais_d_appel_et_trame_volatile() {
    let v = ws();
    let (r, vol) = (
        Vecteur::de(&v, "client", "relais d'appel"),
        Vecteur::de(&v, "client", "volatil"),
    );
    let (b1, id): (IdBoite, Id) = (r.t("boite"), r.t("id"));
    let ecrite = conv_a(vol.t("ecriture"), vec![]);
    let mut b = Banc::new(vec![(b1, ecrite)]);
    let relais = |b: &mut Banc| b.ev(Evenement::Relais { id, boite: b1 });
    let volatil = |b: &mut Banc| {
        b.ev(Evenement::Volatil {
            boite: b1,
            trame: vol.o("trame"),
        })
    };
    assert_eq!(relais(&mut b)[0]["erreur"], "non_abonne");
    b.abonner(b1, r.t("lecture"), 0);
    b.ouvrir();
    assert!(!b.t.pret(&b1));
    assert_eq!(
        volatil(&mut b),
        [json!({ "type": "volatil_perdu", "boite": h(&b1) })]
    );
    b.recoit(en_boite(0x85, &b1));
    assert!(b.t.pret(&b1));
    volatil(&mut b);
    assert_eq!(b.ws[0].de(0x04), std::slice::from_ref(&vol.m));
    relais(&mut b);
    assert_eq!(b.ws[0].de(0x08), [r.m]);
    b.recoit(Vecteur::de(&v, "serveur", "résultat du relais d'appel").m);
    assert_eq!(
        b.reponses.last().unwrap()["resultat"],
        json!({ "relais": {
            "urls": ["turn:relais.example:3478"], "username": format!("1:{}", "a".repeat(32)),
            "credential": format!("{}=", "b".repeat(27)), "ttl_s": 14400, "gratuit": false, "attente_s": 0,
        } })
    );
    relais(&mut b);
    b.recoit(en_refus(&id, 8));
    assert_eq!(b.reponses.last().unwrap()["erreur"], "requete");
    b.ev(Evenement::Fermer);
    assert!(!b.t.pret(&b1));
    assert_eq!(volatil(&mut b)[0]["type"], "volatil_perdu");
}

/// Fermer, résultat, refus « fermée » et annonce `0x88` : octets du client, messages du serveur.
#[test]
fn boite_fermee() {
    let v = ws();
    let s = |label| Vecteur::de(&v, "serveur", label);
    let fe = Vecteur::de(&v, "client", "fermer");
    let dep = Vecteur::de(&v, "client", "déposer, une trame");
    let (b0, id): (IdBoite, Id) = (fe.t("boite"), fe.t("id"));
    let fermee = json!({ "sorte": "boite_fermee", "boite": h(&b0) });
    let fermer = |b: &mut Banc| {
        b.ev(Evenement::FermerBoite {
            id,
            boite: b0,
            lecture: fe.t("lecture"),
        })
    };
    // Demandée par nous : résultat, puis l'annonce aux abonnés ne signale pas deux fois.
    let mut b = Banc::new(vec![]);
    b.abonner(b0, fe.t("lecture"), 0);
    b.ouvrir();
    fermer(&mut b);
    assert_eq!(b.ws[0].de(0x09), std::slice::from_ref(&fe.m));
    b.recoit(s("résultat de fermer").m);
    assert_eq!(b.reponses[0]["resultat"], "boite_fermee");
    b.recoit(s("fermée").m);
    assert_eq!(b.signaux, std::slice::from_ref(&fermee));
    // Fermée par l'autre : annonce à la place de 0x85, l'envoi gardé ne part pas.
    let ecrite = conv_a(
        dep.t("ecriture"),
        vec![un_envoi(id, vec![dep.o("trame_0")])],
    );
    let mut b = Banc::new(vec![(b0, ecrite.clone())]);
    b.abonner(b0, fe.t("lecture"), 0);
    b.ouvrir();
    b.recoit(s("fermée").m);
    assert_eq!(b.signaux, std::slice::from_ref(&fermee));
    assert!(b.a_jour.is_empty() && b.ws[0].de(0x02).is_empty());
    // Dépôt refusé « fermée » : même effet.
    let mut b = Banc::new(vec![(b0, ecrite)]);
    b.abonner(b0, fe.t("lecture"), 0);
    b.ouvrir();
    b.recoit(s("à jour").m);
    assert_eq!(b.ws[0].de(0x02), [dep.m]);
    b.recoit(s("refus, boîte fermée").m);
    assert_eq!(b.signaux, [fermee]);
    assert_eq!(b.envoyer(b0, id).as_deref(), Some("boite_fermee"));
}

/// transport-v1.json : la boîte et les jetons tirés de `S_conv` par engine/salon sont ceux que le
/// transport met sur le fil (création, abonnement, dépôt, acquittement).
#[test]
fn boites_et_jetons_de_transport_v1() {
    let v = fichier("transport-v1.json");
    let lecteur = &v["lecteurs"][0];
    let t = |x: &Value| -> Vec<u8> { de_h(x.as_str().unwrap()) };
    for x in v["boites"].as_array().unwrap() {
        let s_conv: [u8; 32] = t(&x["s_conv"]).try_into().unwrap();
        let cles = cles_boite(&s_conv);
        let (boite, ecriture) = (*cles.boite(), *cles.ecriture());
        assert_eq!(
            (boite.to_vec(), ecriture.to_vec()),
            (t(&x["boite"]), t(&x["ecriture"]))
        );
        let lecture = jeton_lecture(&s_conv, &t(&lecteur["cle_signature"]));
        let (id, depot) = ([7; 16], [8; 16]);
        let c = conv_a(ecriture, vec![un_envoi(depot, vec![t1()])]);
        let mut b = Banc::new(vec![(boite, c)]);
        b.ev(Evenement::Creer {
            id,
            ecriture,
            lecteurs: vec![lecture],
            jeton: vec![1],
        });
        b.ouvrir();
        assert_eq!(
            b.ws[0].envoyes,
            [cat(&[
                &[0x05],
                &id,
                &t(&x["ecriture"]),
                &[1],
                &lecture,
                &[0, 1, 1]
            ])]
        );
        b.recoit(cat(&[&[0x87], &id, &t(&x["boite"])]));
        assert_eq!(b.reponses[0]["resultat"], json!({ "boite": h(&boite) }));
        b.abonner(boite, lecture, 2);
        b.recoit(en_boite(0x85, &boite));
        let depuis = 2u64.to_be_bytes();
        assert_eq!(
            b.ws[0].envoyes[1..],
            [
                cat(&[&[0x01, 0, 1], &t(&x["boite"]), &lecture, &depuis]),
                cat(&[&[0x02], &depot, &t(&x["ecriture"]), &[1], &t1()]),
                cat(&[&[0x03], &t(&x["boite"]), &lecture, &depuis]),
            ]
        );
    }
    let s_conv: [u8; 32] = t(&lecteur["s_conv"]).try_into().unwrap();
    assert_eq!(
        jeton_lecture(&s_conv, &t(&lecteur["cle_signature"])).to_vec(),
        t(&lecteur["jeton"])
    );
}

/// Demandes sur les fichiers, et réponses du serveur Go : les tronquées et les fausses, jamais lues.
#[test]
fn fichiers() {
    let v = fichier("boites-fichiers-ws-v1.json");
    let c = |label| Vecteur::de(&v, "client", label);
    for label in ["créer un fichier", "créer un fichier, deux jetons d'espace"] {
        let x = c(label);
        let (morceaux, jours) = (x.n("morceaux") as u32, x.n("jours") as u8);
        let (id, ecriture, lecture) = (x.t("id"), x.t("ecriture"), x.t("lecture"));
        let jetons = ["jeton_0", "jeton_1"].into_iter();
        let jetons: Vec<_> = (jetons.filter(|k| x.champs.get(k).is_some()))
            .map(|k| x.o(k))
            .collect();
        let m = protocole::creer_fichier(&id, &ecriture, &lecture, morceaux, jours, &jetons);
        assert_eq!(m, x.m, "{label}");
    }
    let x = Vecteur::de(&v, "serveur", "il manque deux jetons d'espace");
    assert_eq!(x.m[17..], [2, 2]);
    for (label, finir) in [("ouvrir un fichier", false), ("finir un fichier", true)] {
        let x = c(label);
        let (id, boite, lecture) = (x.t("id"), x.t("boite"), x.t("lecture"));
        let m = protocole::ouvrir_fichier(&id, &boite, &lecture, &x.t("fichier"), finir);
        assert_eq!(m, x.m, "{label}");
    }

    let s = |label| Vecteur::de(&v, "serveur", label);
    for (label, arrives) in [
        (
            "envoi à continuer, segments 0 et 2 reçus",
            [true, false, true],
        ),
        ("prêt, pour un lecteur attendu", [true; 3]),
        ("prêt, pour son auteur", [true; 3]),
    ] {
        let x = s(label);
        let p = lire_place(&x.m[17..]).expect(label);
        assert_eq!((p.pret, p.morceaux), (x.n("pret") == 1, 130), "{label}");
        assert_eq!(p.jeton, x.champs["jeton"].as_str().unwrap(), "{label}");
        assert_eq!([0, 1, 2].map(|n| p.arrive(n)), arrives, "{label}");
    }

    let bon = &s("envoi à continuer, segments 0 et 2 reçus").m[17..];
    assert!((0..bon.len()).all(|n| lire_place(&bon[..n]).is_none()));
    let faux = |de: usize, o: &[u8]| {
        let mut m = bon.to_vec();
        m[de..de + o.len()].copy_from_slice(o);
        lire_place(&m).is_none()
    };
    // Ni prêt ni à continuer ; masque d'une autre taille ; en-tête HTTP ajouté par le jeton.
    assert!(faux(0, &[2]) && faux(1, &[255; 4]) && faux(7, b"a\r\nX: 1"));
    assert!(lire_place(&[0, 0, 0, 0, 130, 0, 0, 5]).is_none());
}
