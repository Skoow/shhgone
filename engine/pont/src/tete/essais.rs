//! Une tête face à un hôte simulé : disque en mémoire, serveur joué par l'essai.
use super::*;

const VEILLE_: [u8; 32] = [1; 32];
const CONTENU: [u8; 32] = [2; 32];
const COMPTE_: [u8; 32] = [3; 32];
const H: [u8; 16] = [4; 16];
const AMI: Ik = [7; 32];

type Reponse = Option<(u16, Value)>;

struct Poste {
    tete: Tete,
    disque: BTreeMap<String, Vec<u8>>,
    /// Répond à une requête, selon son chemin ; rien : pas de réseau.
    serveur: Box<dyn Fn(&str) -> Reponse>,
    demandees: Vec<String>,
    t: u64,
    reveil: Option<u64>,
    vue: Value,
    vues: usize,
    fins: BTreeMap<u64, Value>,
    /// Numéros des actions qui attendent une réponse.
    numeros: BTreeSet<u64>,
}

fn recu(v: &Value, o: &[Vec<u8>]) -> Recu {
    let json = v.to_string().into_bytes();
    let l = [&json].into_iter().chain(o);
    let l = l.flat_map(|b| [&(b.len() as u32).to_le_bytes()[..], b].concat());
    Recu::lire(&l.collect::<Vec<u8>>()).unwrap()
}

fn lire(mut o: &[u8]) -> (Vec<Value>, Vec<Vec<u8>>) {
    let mut l = Vec::new();
    while let Some((n, r)) = o.split_first_chunk() {
        let (b, r) = r.split_at(u32::from_le_bytes(*n) as usize);
        l.push(b.to_vec());
        o = r;
    }
    (serde_json::from_slice(&l[0]).unwrap(), l.split_off(1))
}

const AMIS: [Ik; 2] = [AMI, [6; 32]];

/// Ce qu'un téléphone garde d'un compte déjà ouvert, avec l'heure et les noms de ses amis.
fn disque() -> BTreeMap<String, Vec<u8>> {
    let (veille, contenu) = (Coffret::nouveau(&VEILLE_), Coffret::nouveau(&CONTENU));
    let scelle =
        sceller_contenu(&hasard(), &COMPTE_, &H, &CONTENU).unwrap_or_else(|_| panic!("sceau"));
    let compte = Compte {
        h: H,
        pseudo: "alice".to_owned(),
        contenu: scelle,
        passkey: None,
        verrou: Verrou {
            actif: false,
            ..Verrou::DEFAUT
        },
    };
    let session = Zeroizing::new("jeton".to_owned());
    let ancre = json!({ "c": b64u(&H), "demarrage": "d", "ecart": 1_798_800_000_000_u64, "t": 1, "exacte": true });
    let noms = AMIS.map(|ik| json!([b64u(&ik), "bruno"]));
    let hors_ligne = json!({ "c": b64u(&H), "noms": noms, "vu_masque": false });
    let mut l = BTreeMap::from([(contenu.etiquette.clone(), scelle.to_vec())]);
    let l_ = [
        (&veille, COMPTE, compte.en_octets(Some(&session)).to_vec()),
        (&veille, ANCRE, ancre.to_string().into_bytes()),
        (&contenu, "cle", COMPTE_.to_vec()),
        (&contenu, "hors_ligne", hors_ligne.to_string().into_bytes()),
    ];
    for (c, nom, o) in l_ {
        l.insert(c.range(nom), c.sceller(nom, &o).unwrap().to_vec());
    }
    l
}

/// Le serveur ne rend que les coffres : les contacts s'ouvrent, pas les conversations.
fn coffres_seuls(chemin: &str) -> Reponse {
    coffres_de(AMIS, chemin)
}

fn coffres_de(amis: impl IntoIterator<Item = Ik>, chemin: &str) -> Reponse {
    let mut prive = coffres::Prive::default();
    let ami = |ik| coffres::Contact::nouveau(ik, "bruno".to_owned(), false, 20_000);
    prive.premiere.contacts = amis.into_iter().map(ami).collect();
    let profil = coffres::Profil::nouveau("alice".to_owned(), coffres::Langue::Fr);
    let (s, json) = match chemin.rsplit_once('/')? {
        ("/api/account/vault", "profile") => (Sorte::Profil, profil.en_json()),
        ("/api/account/vault", "private") => (Sorte::Prive, prive.en_json()),
        _ => return None,
    };
    let blob = sceller_coffre(s, &Zeroizing::new(COMPTE_), &H, 1, &json.unwrap()).unwrap();
    Some((200, json!({ "gen": 1, "blob": b64u(&blob) })))
}

impl Poste {
    fn demarrer(
        disque: BTreeMap<String, Vec<u8>>,
        serveur: impl Fn(&str) -> Reponse + 'static,
    ) -> Self {
        Self::demarrer_a(5, disque, serveur)
    }

    fn demarrer_a(
        t: u64,
        disque: BTreeMap<String, Vec<u8>>,
        serveur: impl Fn(&str) -> Reponse + 'static,
    ) -> Self {
        let v = json!({ "e": "demarrer", "t": t, "hote": "localhost", "demarrage": "d", "puce": 0,
            "veille": 1, "contenu": 2 });
        let mut r = recu(&v, &[vec![4; 65], VEILLE_.to_vec(), CONTENU.to_vec()]);
        let gardes = disque
            .iter()
            .map(|(k, o)| (k.clone(), Zeroizing::new(o.clone())));
        let mut tete = Tete::demarrer(&mut r, gardes.collect()).unwrap();
        let o = tete.suite();
        let mut p = Self {
            tete,
            disque,
            serveur: Box::new(serveur),
            demandees: Vec::new(),
            t,
            reveil: None,
            vue: Value::Null,
            vues: 0,
            fins: BTreeMap::new(),
            numeros: BTreeSet::new(),
        };
        p.faire(&o);
        p.attendre(t + VUE);
        p
    }

    fn dire(&mut self, mut v: Value, o: &[Vec<u8>]) {
        v["t"] = json!(self.t);
        let o = self.tete.traiter(recu(&v, o)).expect("événement refusé");
        self.faire(&o);
    }

    fn demander(&mut self, n: u64, quoi: &str, mut v: Value) {
        (v["e"], v["n"]) = (json!(quoi), json!(n));
        self.dire(v, &[b"octets".to_vec()]);
    }

    /// Toutes les actions d'un coup, puis les réponses de l'hôte, chacune à son tour.
    fn faire(&mut self, o: &[u8]) {
        let mut reponses = Vec::new();
        let (actions, morceaux) = lire(o);
        for a in actions {
            let n = &a["n"];
            if a["a"] != "fin" {
                self.numeros.extend(n.as_u64());
            }
            match a["a"].as_str().unwrap() {
                "ranger" => {
                    for e in a["vider"].as_array().unwrap() {
                        let e = e.as_str().unwrap();
                        self.disque.retain(|nom, _| !de_l_etiquette(nom, e));
                    }
                    for x in a["l"].as_array().unwrap() {
                        let nom = x[0].as_str().unwrap().to_owned();
                        match x[1].as_u64() {
                            Some(i) => self.disque.insert(nom, morceaux[i as usize].clone()),
                            None => self.disque.remove(&nom),
                        };
                    }
                    reponses.push((json!({ "e": "range", "n": n, "ok": true }), vec![]));
                }
                "trousseau" => reponses.push((json!({ "e": "range", "n": n, "ok": true }), vec![])),
                "http" => {
                    let chemin = a["chemin"].as_str().unwrap();
                    self.demandees.push(chemin.to_owned());
                    match (self.serveur)(chemin) {
                        Some((statut, v)) => {
                            let corps = v.to_string().into_bytes();
                            let e = json!({ "e": "http", "n": n, "statut": statut, "o": 0 });
                            reponses.push((e, vec![corps]));
                        }
                        None => reponses.push((json!({ "e": "http", "n": n }), vec![])),
                    }
                }
                "ws_ouvrir" => reponses.push((
                    json!({ "e": "ws_ferme", "c": a["c"], "code": 1006 }),
                    vec![],
                )),
                "reveil" => self.reveil = a["t"].as_u64(),
                "vue" => {
                    self.vue = a;
                    self.vues += 1;
                }
                "fin" => {
                    let n = n.as_u64().unwrap();
                    assert!(self.fins.insert(n, a).is_none(), "deux réponses à {n}");
                }
                _ => {}
            }
        }
        for (v, o) in reponses {
            self.dire(v, &o);
        }
    }

    /// Jusqu'à l'heure `t`, chaque réveil à son tour.
    fn attendre(&mut self, t: u64) {
        while let Some(a) = self.reveil.filter(|a| *a <= t) {
            self.t = self.t.max(a);
            self.reveil = None;
            self.dire(json!({ "e": "heure" }), &[]);
        }
        self.t = t;
    }

    fn contacts(&self) -> Vec<&str> {
        let l = self.vue["compte"]["contacts"].as_array().unwrap();
        l.iter().map(|c| c["ik"].as_str().unwrap()).collect()
    }
}

/// Chaque demande au moteur, avec de quoi être comprise.
fn demandes() -> Vec<(&'static str, Value)> {
    let (ik, id, lien) = (b64u(&AMI), b64u(&[8; 16]), b64u(&[9; 16]));
    let x = json!({ "ik": ik, "id": id, "qui": ik, "groupe": ik, "lien": lien, "texte": "Un nom", "message": "",
        "pseudo": "bruno", "depot": 1, "oui": true, "couper": false, "minuteur": 3, "delai": 900_000,
        "jours": 7, "unique": true, "ids": [ik], "reponses": ["a", "b"], "plusieurs": false,
        "cache": false, "duree": 3_600_000, "choix": [0], "coches": [true], "rang": 0 });
    let l = [
        "ajouter",
        "ajouter_lien",
        "qr",
        "lien",
        "etat_lien",
        "relever",
        "accepter",
        "repondre_demande",
        "ajouter_contact",
        "refuser",
        "bloquer_demande",
        "bloquer",
        "debloquer",
        "reconnaitre",
        "introuvable",
        "verrou",
        "masquer_vu",
        "creer_groupe",
        "creer_groupe",
        "creer_canal",
        "ouvrir_canal",
        "entrer_canal",
        "lien_canal",
        "membres_canal",
        "fermer_canal",
        "inviter",
        "retirer",
        "nommer",
        "renommer_groupe",
        "minuteur_groupe",
        "photo_groupe",
        "membres_invitent",
        "accord_groupe",
        "lien_groupe",
        "couper_groupe",
        "nommer_lien",
        "repondre_groupe",
        "ouvrir_groupe",
        "demander_groupe",
        "admettre",
        "accepter_invitation",
        "quitter",
        "ajouter_membre",
        "sonder",
        "voter",
        "ecrire",
        "modifier",
        "effacer",
        "telecharger",
        "reagir",
        "epingler",
        "garder_en_haut",
        "lister",
        "cocher",
        "epingler_fil",
        "nettoyer",
        "renvoyer",
        "lus",
        "appeler",
        "raccrocher",
        "regarder",
        "piece",
    ];
    l.map(|q| (q, x.clone())).into()
}

#[test]
fn hors_reseau_chaque_demande_a_une_reponse() {
    for (cas, serveur) in [
        ("rien", (|_| None) as fn(&str) -> Reponse),
        ("les coffres", coffres_seuls),
    ] {
        let mut p = Poste::demarrer(disque(), serveur);
        for (i, (quoi, v)) in demandes().into_iter().enumerate() {
            p.demander(100 + i as u64, quoi, v);
        }
        for i in 1..=3 {
            p.attendre(i * 120_000);
        }
        let l = demandes().into_iter().enumerate();
        let muettes = l.filter(|(i, _)| !p.fins.contains_key(&(100 + *i as u64)));
        let muettes: Vec<_> = muettes.map(|(_, (quoi, _))| quoi).collect();
        assert!(muettes.is_empty(), "répond : {cas}, muettes : {muettes:?}");
    }
}

#[test]
fn bloque_hors_reseau_des_le_geste_et_apres_un_arret() {
    for serveur in [(|_| None) as fn(&str) -> Reponse, coffres_seuls] {
        let mut p = Poste::demarrer(disque(), serveur);
        let autres = p.contacts().len();
        let ami = json!({ "ik": b64u(&AMI) });
        p.demander(1, "bloquer", ami.clone());
        assert_eq!(p.fins[&1]["ok"]["attend"], true);
        for _ in 0..2 {
            assert!(!p.contacts().contains(&ami["ik"].as_str().unwrap()));
            let b = &p.vue["compte"]["bloques"];
            assert_eq!(
                (&b[0]["ik"], &b[0]["pseudo"]),
                (&ami["ik"], &json!("bruno"))
            );
            p = Poste::demarrer(p.disque, serveur);
        }
        p.demander(2, "debloquer", ami);
        assert_eq!(p.fins[&2]["ok"], json!({}));
        assert_eq!(
            (p.contacts().len(), &p.vue["compte"]["bloques"]),
            (autres, &json!([]))
        );
        p.demander(3, "bloquer", json!({ "ik": b64u(&[5; 32]) }));
        assert_eq!(p.fins[&3]["erreur"], "absent");
    }
}

/// Une réponse à l'ancienne tête ne vaut rien pour la neuve.
/// Gestes gardés sur le disque de ce poste.
fn gardes(p: &Poste) -> Vec<String> {
    let c = Coffret::nouveau(&CONTENU);
    let l = p.disque.iter().filter_map(|(k, o)| Some(c.ouvrir(k, o)?.0));
    l.filter(|nom| nom.contains("g/")).collect()
}

#[test]
fn hors_reseau_un_geste_se_garde_et_survit_a_un_arret() {
    for (cas, serveur) in [
        ("rien", (|_| None) as fn(&str) -> Reponse),
        ("les coffres", coffres_seuls),
    ] {
        for (quoi, v) in demandes() {
            let garde = [
                "ajouter",
                "ajouter_lien",
                "accepter",
                "ajouter_contact",
                "refuser",
                "bloquer_demande",
                "bloquer",
                "debloquer",
                "introuvable",
                "verrou",
                "masquer_vu",
                "fermer_canal",
                "inviter",
                "retirer",
                "nommer",
                "renommer_groupe",
                "minuteur_groupe",
                "membres_invitent",
                "accord_groupe",
                "repondre_groupe",
                "quitter",
                "ajouter_membre",
                "lien_canal",
            ];
            if !garde.contains(&quoi) {
                continue;
            }
            let mut p = Poste::demarrer(disque(), serveur);
            p.demander(1, quoi, v);
            p.attendre(10_000);
            let refuse = quoi == "inviter" && p.fins[&1]["erreur"] == "absent";
            if refuse
                || cas == "les coffres" && p.fins[&1]["ok"] != json!({ "attend": true, "m": null })
            {
                // Le coffre a répondu, ou personne à inviter : plus rien n'attend.
                assert_eq!(gardes(&p), [""; 0], "{cas}, {quoi}");
                continue;
            }
            assert_eq!(
                p.fins[&1]["ok"]["attend"], true,
                "{cas}, {quoi} : {}",
                p.fins[&1]
            );
            p = Poste::demarrer(p.disque, serveur);
            assert_eq!(gardes(&p).len(), 1, "{cas}, {quoi}");
        }
    }
}

#[test]
fn hors_reseau_un_reglage_vaut_ici_et_se_deconnecter_efface_tout() {
    let mut p = Poste::demarrer(disque(), |_| None);
    p.demander(1, "verrou", json!({ "oui": true, "delai": 3_600_000 }));
    p.demander(2, "masquer_vu", json!({ "oui": true }));
    p.demander(3, "verrou", json!({ "oui": true, "delai": 0 }));
    for _ in 0..2 {
        assert_eq!(p.vue["compte"]["verrou"], json!([true, 0]));
        assert_eq!(p.vue["compte"]["vu_masque"], true);
        assert_eq!(gardes(&p).len(), 2, "le dernier réglage vaut seul");
        p = Poste::demarrer(p.disque, |_| None);
    }
    p.demander(4, "deconnecter", json!({}));
    assert_eq!(gardes(&p), [""; 0]);
}

#[test]
fn hors_reseau_la_suppression_du_compte_attend_la_passkey() {
    let mut p = Poste::demarrer(disque(), |_| None);
    p.demander(1, "supprimer", json!({}));
    assert_eq!(p.fins[&1]["ok"]["attend"], true);
    assert_eq!(gardes(&p).len(), 1);
    p = Poste::demarrer(p.disque, |_| None);
    assert_eq!(
        p.vue["porte"], "ouverte",
        "rien ne s'efface avant le serveur"
    );
    p.demander(2, "garder_compte", json!({}));
    assert_eq!(gardes(&p), [""; 0]);
}

#[test]
fn numeros_jamais_repris_par_une_tete_neuve() {
    let avant = Poste::demarrer(disque(), coffres_seuls);
    let apres = Poste::demarrer_a(6, disque(), coffres_seuls);
    assert!(!avant.numeros.is_empty() && avant.numeros.is_disjoint(&apres.numeros));
}

#[test]
fn rien_ne_reste_sans_reponse_quand_le_compte_se_ferme() {
    let mut p = Poste::demarrer(disque(), |_| None);
    p.tete
        .demandes
        .insert(50, Demande::Creer(1, BTreeSet::new()));
    let code = Zeroizing::new("1234".to_owned());
    p.tete.attendre(51, Pour::Code(2, code));
    p.tete.attendre(52, Pour::Dit(3));
    p.tete.lacher();
    let dits: Vec<_> = p
        .tete
        .fins
        .iter()
        .map(|f| f["n"].as_u64().unwrap())
        .collect();
    assert_eq!(dits, [1, 2, 3]);
}

/// Ce qui finit en fond ne laisse pas passer une seconde cérémonie pendant la première.
#[test]
fn une_ceremonie_a_la_fois() {
    let mut p = Poste::demarrer(disque(), |_| None);
    p.tete.occupe = true;
    p.tete.finir(Fini::Passkey(None, Err("reseau")));
    p.tete.demandes.insert(1, Demande::Muette);
    p.tete
        .finir(Fini::Prouve(1, Zeroizing::new([0; 16]), Err("reseau")));
    assert!(p.tete.occupe);
    p.tete.finir(Fini::Passkey(Some(2), Err("reseau")));
    assert!(!p.tete.occupe);
}

#[test]
fn verrouillee_les_discussions_cachees_se_recachent() {
    let mut p = Poste::demarrer(disque(), |_| None);
    p.tete.ici.cachees.montrees = true;
    p.tete.verrouiller();
    assert!(!p.tete.ici.cachees.montrees);
}

/// Une rafale d'événements ne refait pas la vue à chacun ; la dernière arrive toujours, la porte et les réponses d'abord.
#[test]
fn la_vue_attend_la_fin_d_une_rafale() {
    let mut p = Poste::demarrer(disque(), |_| None);
    p.attendre(1_000);
    p.dire(json!({ "e": "heure" }), &[]);
    let change = |p: &mut Poste| {
        p.tete.ici.cachees.montrees ^= true;
        p.t += 1;
        p.dire(json!({ "e": "heure" }), &[]);
    };
    let n = p.vues;
    (0..5).for_each(|_| change(&mut p));
    assert_eq!(p.vues, n);
    p.attendre(p.t + VUE);
    assert_eq!(
        (p.vues, &p.vue["cachees"]["montrees"]),
        (n + 1, &json!(true))
    );

    change(&mut p);
    p.demander(1, "recacher", json!({}));
    assert_eq!(p.vues, n + 2);
    p.tete.verrouiller();
    p.dire(json!({ "e": "heure" }), &[]);
    assert_eq!(p.vue["porte"], "verrouillee");
}

/// `cargo test --release -p shhdrop-pont --lib -- --ignored --nocapture temps_de_la_vue`
#[test]
#[ignore = "mesure"]
fn temps_de_la_vue() {
    let beaucoup = |chemin: &str| {
        coffres_de(
            (0..900_u16).map(|i| {
                let mut ik = [0; 32];
                ik[..2].copy_from_slice(&i.to_be_bytes());
                ik
            }),
            chemin,
        )
    };
    let mut p = Poste::demarrer(disque(), beaucoup);
    assert_eq!(p.contacts().len(), 900);
    let debut = std::time::Instant::now();
    for _ in 0..1_000 {
        p.tete.montrer();
    }
    println!("montrer {:?}", debut.elapsed() / 1_000);
    let debut = std::time::Instant::now();
    for _ in 0..1_000 {
        p.t += 1;
        p.dire(json!({ "e": "heure" }), &[]);
    }
    println!("mille événements en une seconde {:?}", debut.elapsed());
}

#[test]
fn une_connexion_et_un_enregistrement_reviennent_a_leur_identite() {
    for (rang, c) in [(0, 7), (3, 7), (3, CONNEXIONS + 7)] {
        let n = depart::ligne(rang, c);
        assert_eq!(depart::connexion(n), (rang, 7));
        assert_eq!(n & CONNEXIONS, c & CONNEXIONS);
    }
    for soi in [None, Some([5; 8])] {
        let nom = depart::prefixe(soi) + "b/x";
        assert_eq!(depart::a_qui(&nom), (soi, "b/x"));
    }
}
