// Transport des boîtes : chaque scénario de web/src/messagerie/transport.test.ts, sous le même
// nom, sur la machine pure. Les pas de chaque scénario (événements, actions) sont les vecteurs
// communs engine/vectors/client-transport-v1.json, PRODUITS PAR CE MOTEUR.
//
// Régénérer (après un changement voulu, relu) :
//   SHH_GEN_CLIENT_TRANSPORT=1 cargo test -p shhdrop-messagerie --test transport
// Sans la variable, `vecteurs_client_transport` échoue si le fichier n'est plus exactement celui
// que produisent les scénarios, puis le rejoue à partir de ses seules entrées (lecture écrite à
// part dans tests/banc).
mod banc;

use banc::*;
use serde_json::{Map, Value, json};
use shhdrop_messagerie::protocole::{self, Id, IdBoite};
use shhdrop_messagerie::{
    Contexte, ECHECS_RECU_MAX, EtatEnvoi, Evenement, Garde, Issue, Transport,
};

const FICHIER: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../vectors/client-transport-v1.json"
);

macro_rules! scenarios {
    ($($nom:ident),* $(,)?) => {
        $(#[test] fn $nom() { scenario::$nom(); })*
        const TOUS: &[(&str, fn() -> Vec<Value>)] = &[$((stringify!($nom), scenario::$nom)),*];
    };
}

scenarios!(
    connexion,
    rien_ne_part_avant_ecriture,
    envoi,
    renvoi_apres_rattrapage,
    renvoi_apres_coupure,
    accuse_retire_envoi,
    pas_encore_remis_apres_10s,
    trame_relue_retire_envoi,
    trame_d_un_autre_contenu,
    lu_apres_ecriture,
    rang_ancien_ignore,
    curseur_acquitte_au_rattrapage,
    curseur_au_dela_du_rang,
    recevoir_rejete_trame_relue,
    trame_de_taille_inexacte,
    abonner_autre_depuis,
    refus_d_un_envoi_ne_bloque_pas_les_suivants,
    refus_boite_inconnue_d_un_depot,
    recu_rejete_trois_fois_suspend_la_boite_sans_boucle,
    suspension_levee_au_premier_plan,
    erreur_reseau_de_recevoir_jamais_comptee,
    echecs_comptes_de_suite_seulement,
    boite_oubliee_pendant_un_recevoir_rejete,
    reabonnee_sur_la_meme_connexion,
    fermeture_4003_signalee_et_comptee,
    conflit_arrete_le_transport,
    trou_remonte,
    file_videe_quand_perdue,
    oublier_pendant_le_rattrapage,
    abonnement_refuse_signale,
    refus_boite_pleine,
    attente_doublee_60s,
    ouverture_bornee,
    reveil_remet_l_attente,
    attente_tiree,
    reseau_revenu,
    page_revenue,
    abonnement_par_lots_64,
    au_dela_de_1024_boites,
    plafond_atteint_par_des_boites_lachees,
    acquittements_d_un_coup,
    un_depot_a_la_fois,
    ordre_garde_apres_refus_limite,
    depots_etales,
    ordre_des_rangs,
    creation_et_point_passent_par_le_websocket,
    requete_en_vol_au_renouvellement,
    rang_au_dela_de_2_53,
    refus_d_une_requete,
    boite_fermee_a_l_abonnement,
    boite_fermee_en_direct,
    depot_refuse_boite_fermee,
    fermer_une_boite,
    requete_refusee_boite_fermee,
    depot_sans_abonnement,
);

fn boites(n: usize, reste: u8) -> Vec<IdBoite> {
    (0..n)
        .map(|i| {
            let mut b = [reste; 16];
            b[0] = i as u8;
            b[1] = if n > 256 { (i >> 8) as u8 } else { reste };
            b
        })
        .collect()
}

fn id_depot(m: &[u8]) -> Id {
    m[1..17].try_into().unwrap()
}

mod scenario {
    use super::*;

    /// WebSocket de /api/boxes/ws (seule connexion demandée), abonnement avec lecture et depuis.
    pub fn connexion() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        let a = b.ev(Evenement::Abonner {
            boite: BOITE,
            lecture: LECTURE,
            depuis: 7,
        });
        assert_eq!(a[0], json!({ "type": "connecter", "connexion": 1 }));
        assert_eq!(shhdrop_messagerie::protocole::CHEMIN, "/api/boxes/ws");
        b.ouvrir();
        assert_eq!(
            b.ws[0].envoyes,
            [cat(&[&[0x01, 0, 1], &BOITE, &LECTURE, &7u64.to_be_bytes()])]
        );
        b.ev(Evenement::Fermer);
        assert!(b.ws[0].ferme);
        b.pas
    }

    /// Envoyer un id absent de la boîte d'envoi gardée est refusé.
    pub fn rien_ne_part_avant_ecriture() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        assert_eq!(b.envoyer(BOITE, ID).as_deref(), Some("envoi_absent"));
        assert!(b.ws[0].de(0x02).is_empty());
        b.pas
    }

    /// Dépôt id ‖ ecriture ‖ k ‖ trames de l'envoi gardé.
    pub fn envoi() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        b.garder_envoi(BOITE, un_envoi(ID, vec![t1(), t2()]));
        assert_eq!(b.envoyer(BOITE, ID), None);
        assert_eq!(
            b.ws[0].de(0x02),
            [cat(&[&[0x02], &ID, &ECRITURE, &[2], &t1(), &t2()])]
        );
        b.pas
    }

    /// Aucun dépôt avant 0x85 puis l'étape `a_jour` faite.
    pub fn renvoi_apres_rattrapage() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.retenir_a_jour = true;
        b.abonner(BOITE, LECTURE, 0);
        b.ouvrir();
        assert_eq!(b.envoyer(BOITE, ID), None);
        assert!(b.ws[0].de(0x02).is_empty());
        b.recoit(en_boite(0x85, &BOITE));
        assert_eq!(b.a_jour, [BOITE]);
        assert!(b.ws[0].de(0x02).is_empty());
        b.repondre(Issue::Ok);
        assert_eq!(b.ws[0].de(0x02).len(), 1);
        b.pas
    }

    /// L'envoi sans accusé repart, mêmes octets, après la reconnexion.
    pub fn renvoi_apres_coupure() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.pret(0);
        let avant = b.ws[0].de(0x02);
        assert_eq!(avant.len(), 1);
        b.coupe(1006);
        b.avancer(1000);
        assert_eq!(b.ws.len(), 2);
        b.ouvrir();
        b.recoit(en_boite(0x85, &BOITE));
        assert_eq!(b.ws[1].de(0x02), avant);
        b.pas
    }

    /// L'accusé retire l'envoi de l'état gardé.
    pub fn accuse_retire_envoi() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.pret(0);
        assert_eq!(b.garde.etat_envoi(&ID, DEPART), EtatEnvoi::Envoi);
        b.recoit(en_accuse(&ID, 4));
        assert!(b.envois(&BOITE).is_empty());
        assert_eq!(b.garde.etat_envoi(&ID, DEPART), EtatEnvoi::Depose);
        b.pas
    }

    /// Sans accusé 10 s après la mise en boîte d'envoi.
    pub fn pas_encore_remis_apres_10s() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.pret(0);
        assert_eq!(b.garde.etat_envoi(&ID, DEPART + 9_999), EtatEnvoi::Envoi);
        assert_eq!(
            b.garde.etat_envoi(&ID, DEPART + 10_000),
            EtatEnvoi::PasEncoreRemis
        );
        // Heure d'avant l'envoi : jamais « pas encore remis » par erreur.
        assert_eq!(b.garde.etat_envoi(&ID, 0), EtatEnvoi::Envoi);
        b.recoit(en_accuse(&ID, 1));
        assert_eq!(b.garde.etat_envoi(&ID, DEPART + 10_000), EtatEnvoi::Depose);
        b.pas
    }

    /// Trame identique à une trame gardée → envoi retiré, puis reçue, puis acquittée.
    pub fn trame_relue_retire_envoi() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1(), t2()])]);
        b.pret(0);
        b.journal.clear();
        b.recoit(en_trame(&BOITE, 1, &t2()));
        assert!(b.envois(&BOITE).is_empty());
        assert_eq!(b.journal, ["ecrire", "recevoir 1"]);
        assert_eq!(
            b.ws[0].de(0x03),
            [cat(&[&[0x03], &BOITE, &LECTURE, &1u64.to_be_bytes()])]
        );
        b.pas
    }

    /// Trame d'un autre contenu : l'envoi reste.
    pub fn trame_d_un_autre_contenu() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.pret(0);
        b.recoit(en_trame(&BOITE, 1, &t2()));
        assert_eq!(b.envois(&BOITE), [ID]);
        b.pas
    }

    /// 0x03 seulement après `recevoir` fait, un seul pour le lot (dernier rang).
    pub fn lu_apres_ecriture() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.retenir_recevoir = true;
        b.pret(0);
        for r in [1, 2, 3] {
            b.recoit(en_trame(&BOITE, r, &t1()));
        }
        assert_eq!(b.recus.len(), 1);
        assert!(b.ws[0].de(0x03).is_empty());
        b.repondre(Issue::Ok);
        b.repondre(Issue::Ok);
        assert!(b.ws[0].de(0x03).is_empty());
        b.repondre(Issue::Ok);
        assert_eq!(b.recus, [(BOITE, 1), (BOITE, 2), (BOITE, 3)]);
        assert_eq!(
            b.ws[0].de(0x03),
            [cat(&[&[0x03], &BOITE, &LECTURE, &3u64.to_be_bytes()])]
        );
        b.pas
    }

    /// Rang ≤ curseur, rejeu et trame volatile (rang 0) ne sont pas reçus ; la volatile est
    /// remise à part, sans acquittement.
    pub fn rang_ancien_ignore() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(7);
        let avant = b.ws[0].de(0x03).len();
        for r in [5, 7, 0] {
            b.recoit(en_trame(&BOITE, r, &t1()));
        }
        assert_eq!(b.ws[0].de(0x03).len(), avant);
        for r in [8, 8, 6] {
            b.recoit(en_trame(&BOITE, r, &t1()));
        }
        assert_eq!(b.recus, [(BOITE, 8)]);
        assert_eq!(b.volatiles, [(BOITE, t1())]);
        b.pas
    }

    /// Curseur au-delà du dernier rang (rang menteur) : remis à 0, rien d'acquitté, boîte relue.
    pub fn curseur_au_dela_du_rang() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.abonner(BOITE, LECTURE, (1 << 53) - 1);
        b.ouvrir();
        b.recoit(a_jour(&BOITE, 2));
        assert!(b.ws[0].ferme && b.ws[0].de(0x03).is_empty());
        assert_eq!(
            b.signaux,
            [json!({ "sorte": "relire", "boite": h(&BOITE) })]
        );
        b.ouvrir();
        assert_eq!(
            b.ws[1].de(0x01),
            [cat(&[&[0x01, 0, 1], &BOITE, &LECTURE, &0u64.to_be_bytes()])]
        );
        b.recoit(en_trame(&BOITE, 2, &t1()));
        b.recoit(a_jour(&BOITE, 2));
        assert_eq!(b.recus, [(BOITE, 2)]);
        b.pas
    }

    /// Au rattrapage : le curseur est acquitté une fois (boîte relue depuis le curseur gardé).
    pub fn curseur_acquitte_au_rattrapage() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(7);
        assert_eq!(
            b.ws[0].de(0x03),
            [cat(&[&[0x03], &BOITE, &LECTURE, &7u64.to_be_bytes()])]
        );
        b.pas
    }

    /// `recevoir` en échec (écriture ratée) : ni 0x03 ni curseur avancé, connexion coupée, trame
    /// relue.
    pub fn recevoir_rejete_trame_relue() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.issues_recevoir.push_back(Issue::Echec);
        b.pret(0);
        b.recoit(en_trame(&BOITE, 1, &t1()));
        assert!(b.ws[0].de(0x03).is_empty());
        assert!(b.ws[0].ferme);
        b.avancer(1000);
        b.ouvrir();
        assert_eq!(b.ws[1].de(0x01)[0][3 + 48..], 0u64.to_be_bytes());
        b.recoit(en_trame(&BOITE, 1, &t1()));
        assert_eq!(b.recus, [(BOITE, 1), (BOITE, 1)]);
        assert_eq!(
            b.ws[1].de(0x03),
            [cat(&[&[0x03], &BOITE, &LECTURE, &1u64.to_be_bytes()])]
        );
        b.pas
    }

    /// Trame 0x81 de taille inexacte : connexion coupée, rien de reçu.
    pub fn trame_de_taille_inexacte() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        b.recoit(en_trame(&BOITE, 1, &t1()[1..]));
        assert!(b.recus.is_empty());
        assert!(b.ws[0].ferme);
        b.pas
    }

    /// Abonner une boîte connue avec un autre depuis : réabonnée depuis ce curseur (boîte
    /// recréée, rangs repartis à 1).
    pub fn abonner_autre_depuis() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(7);
        b.abonner(BOITE, LECTURE, 0);
        assert!(b.ws[0].ferme);
        assert_eq!(b.ws.len(), 2);
        b.ouvrir();
        assert_eq!(
            b.ws[1].de(0x01),
            [cat(&[&[0x01, 0, 1], &BOITE, &LECTURE, &0u64.to_be_bytes()])]
        );
        b.recoit(en_boite(0x85, &BOITE));
        b.recoit(en_trame(&BOITE, 1, &t1()));
        assert_eq!(b.recus, [(BOITE, 1)]);
        assert_eq!(
            b.ws[1].de(0x03),
            [cat(&[&[0x03], &BOITE, &LECTURE, &1u64.to_be_bytes()])]
        );
        b.pas
    }

    /// Premier envoi refusé (trame) : retiré avec la raison et signalé ; le second déposé puis
    /// remis.
    pub fn refus_d_un_envoi_ne_bloque_pas_les_suivants() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()]), un_envoi(ID2, vec![t2()])]);
        b.pret(0);
        b.recoit(en_refus(&ID, 3));
        assert_eq!(
            b.signaux,
            [
                json!({ "sorte": "envoi_refuse", "boite": h(&BOITE), "id": h(&ID), "raison": "trame" })
            ]
        );
        let retrait = b.pas.iter().flat_map(|p| p["actions"].as_array().unwrap());
        assert_eq!(
            retrait
                .filter(|a| a["quoi"]["sorte"] == "retirer")
                .map(|a| a["quoi"]["refus"].clone())
                .collect::<Vec<_>>(),
            [json!("trame")]
        );
        assert_eq!(b.envois(&BOITE), [ID2]);
        assert_eq!(b.depots(0), [ID, ID2]);
        b.recoit(en_accuse(&ID2, 1));
        assert!(b.envois(&BOITE).is_empty());
        b.pas
    }

    /// Refus boîte inconnue d'un dépôt : envoi retiré, signalé, le suivant part.
    pub fn refus_boite_inconnue_d_un_depot() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()]), un_envoi(ID2, vec![t2()])]);
        b.pret(0);
        b.recoit(en_refus(&ID, 1));
        assert_eq!(
            b.signaux,
            [
                json!({ "sorte": "envoi_refuse", "boite": h(&BOITE), "id": h(&ID), "raison": "boite" })
            ]
        );
        assert_eq!(b.envois(&BOITE), [ID2]);
        assert_eq!(b.depots(0), [ID, ID2]);
        b.pas
    }

    /// 3 connexions au plus, boîte suspendue signalée, plus reçue ni rouverte ; l'envoi reste
    /// gardé.
    pub fn recu_rejete_trois_fois_suspend_la_boite_sans_boucle() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.issue_recevoir = Issue::Echec;
        b.pret(0);
        for i in 1..=ECHECS_RECU_MAX {
            b.recoit(en_trame(&BOITE, 1, &t2()));
            if i == ECHECS_RECU_MAX {
                break;
            }
            assert!(b.dernier().ferme);
            b.avancer(1000 << (i - 1));
            b.ouvrir();
            b.recoit(en_boite(0x85, &BOITE));
        }
        assert_eq!(b.signaux, [signal("boite_suspendue", &BOITE)]);
        assert!(!b.dernier().ferme);
        b.recoit(en_trame(&BOITE, 1, &t2()));
        b.avancer(600_000);
        assert_eq!(b.ws.len(), 3);
        assert_eq!(b.recus, [(BOITE, 1); 3]);
        b.abonner(BOITE, LECTURE, 0);
        assert_eq!(b.envoyer(BOITE, ID), None);
        assert_eq!((b.ws.len(), b.dernier().de(0x01).len()), (3, 1));
        assert_eq!(b.envois(&BOITE), [ID]);
        b.pas
    }

    /// Retour au premier plan : suspension levée et signalée, la boîte réabonnée est relue sur
    /// une connexion neuve ; trois nouveaux échecs la suspendent de nouveau.
    pub fn suspension_levee_au_premier_plan() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.issue_recevoir = Issue::Echec;
        b.pret(0);
        let echouer = |b: &mut Banc| {
            for _ in 1..ECHECS_RECU_MAX {
                b.recoit(en_trame(&BOITE, 1, &t2()));
                b.ev(Evenement::ReseauRevenu);
                b.ouvrir();
                b.recoit(en_boite(0x85, &BOITE));
            }
            b.recoit(en_trame(&BOITE, 1, &t2()));
        };
        echouer(&mut b);
        b.ev(Evenement::PremierPlan);
        assert_eq!(
            b.signaux,
            [
                signal("boite_suspendue", &BOITE),
                signal("boite_reprise", &BOITE)
            ]
        );
        b.ev(Evenement::PremierPlan);
        assert_eq!(b.signaux.len(), 2);
        b.abonner(BOITE, LECTURE, 0);
        assert!(b.ws[2].ferme);
        assert_eq!(b.ws.len(), 4);
        b.ouvrir();
        b.recoit(en_boite(0x85, &BOITE));
        echouer(&mut b);
        assert_eq!(b.signaux.len(), 3);
        assert_eq!(b.signaux[2], signal("boite_suspendue", &BOITE));
        b.issue_recevoir = Issue::Ok;
        b.ev(Evenement::PremierPlan);
        b.abonner(BOITE, LECTURE, 0);
        b.ouvrir();
        b.recoit(en_trame(&BOITE, 1, &t2()));
        assert_eq!(b.recus.len(), 2 * ECHECS_RECU_MAX as usize + 1);
        assert_eq!(b.dernier().de(0x03).len(), 1);
        b.pas
    }

    /// Erreur `reseau` de `recevoir` : jamais comptée, la boîte n'est pas suspendue et la trame
    /// passe quand le réseau revient.
    pub fn erreur_reseau_de_recevoir_jamais_comptee() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        let rejets = 2 * ECHECS_RECU_MAX as usize;
        b.issues_recevoir.extend(vec![Issue::Reseau; rejets]);
        b.pret(0);
        for i in 0.. {
            b.recoit(en_trame(&BOITE, 1, &t2()));
            if !b.dernier().ferme {
                break;
            }
            b.avancer(1000 * (1u64 << i).min(60));
            b.ouvrir();
            b.recoit(en_boite(0x85, &BOITE));
        }
        assert_eq!((b.recus.len(), b.ws.len()), (rejets + 1, rejets + 1));
        assert!(b.signaux.is_empty());
        assert_eq!(
            b.dernier().de(0x03).last().unwrap(),
            &cat(&[&[0x03], &BOITE, &LECTURE, &1u64.to_be_bytes()])
        );
        b.pas
    }

    /// Pas dans les tests du site : un `recevoir` réussi remet le compte des échecs à zéro (la
    /// boîte n'est suspendue qu'après trois échecs de suite).
    pub fn echecs_comptes_de_suite_seulement() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.issues_recevoir.extend([
            Issue::Echec,
            Issue::Echec,
            Issue::Ok,
            Issue::Echec,
            Issue::Echec,
        ]);
        b.pret(0);
        for (i, rang) in [1, 1, 1, 2, 2, 2].into_iter().enumerate() {
            b.recoit(en_trame(&BOITE, rang, &t1()));
            if !b.dernier().ferme {
                continue;
            }
            b.ev(Evenement::ReseauRevenu);
            b.ouvrir();
            b.recoit(en_boite(0x85, &BOITE));
            assert!(i != 2 && i != 5);
        }
        assert!(b.signaux.is_empty());
        assert_eq!(b.recus.len(), 6);
        assert_eq!(
            b.dernier().de(0x03).last().unwrap(),
            &cat(&[&[0x03], &BOITE, &LECTURE, &2u64.to_be_bytes()])
        );
        b.pas
    }

    /// Boîte oubliée pendant un `recevoir` qui échouera : ni suspendue ni signalée, et
    /// réabonnable.
    pub fn boite_oubliee_pendant_un_recevoir_rejete() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.retenir_recevoir = true;
        b.pret(0);
        b.recoit(en_trame(&BOITE, 1, &t1()));
        b.ev(Evenement::Oublier { boite: BOITE });
        b.repondre(Issue::Echec);
        assert!(b.signaux.is_empty() && !b.ws[0].ferme);
        b.abonner(BOITE, LECTURE, 0);
        b.ouvrir();
        assert_eq!((b.ws[0].de(0x01).len(), b.ws[1].de(0x01).len()), (1, 1));
        b.pas
    }

    /// Boîte oubliée puis réabonnée sur la même connexion : jamais un second abonnement (le
    /// serveur fermerait en 4003), la connexion est renouvelée ; pas encore ouverte : rien à
    /// renouveler.
    pub fn reabonnee_sur_la_meme_connexion() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.abonner(BOITE, LECTURE, 0);
        b.ev(Evenement::Oublier { boite: BOITE });
        b.abonner(BOITE, LECTURE, 0);
        b.ouvrir();
        assert_eq!((b.ws.len(), b.ws[0].de(0x01).len()), (1, 1));
        b.recoit(en_boite(0x85, &BOITE));
        b.ev(Evenement::Oublier { boite: BOITE });
        b.abonner(BOITE, LECTURE, 0);
        assert!(b.ws[0].ferme);
        assert_eq!((b.ws.len(), b.ws[0].de(0x01).len()), (2, 1));
        b.ouvrir();
        assert_eq!(b.ws[1].de(0x01).len(), 1);
        b.recoit(en_boite(0x85, &BOITE));
        assert!(b.t.pret(&BOITE));
        b.pas
    }

    /// 4003 et 4007 signalées ; comptées comme un échec (attente doublée même après 60 s de
    /// connexion).
    pub fn fermeture_4003_signalee_et_comptee() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        b.coupe(1006);
        b.avancer(1000);
        b.ouvrir();
        b.avancer(60_000);
        let n = b.ws.len();
        b.coupe(4003);
        assert_eq!(b.signaux, [json!({ "sorte": "fermeture", "code": 4003 })]);
        b.avancer(1999);
        assert_eq!(b.ws.len(), n);
        b.avancer(1);
        assert_eq!(b.ws.len(), n + 1);
        b.ouvrir();
        b.coupe(4007);
        assert_eq!(
            b.signaux.last().unwrap(),
            &json!({ "sorte": "fermeture", "code": 4007 })
        );
        b.avancer(60_000);
        b.ouvrir();
        b.coupe(1000);
        assert_eq!(b.signaux.len(), 2);
        b.pas
    }

    /// Conflit (l'état gardé appartient à un autre) : transport arrêté, signalé, plus rien ne
    /// part.
    pub fn conflit_arrete_le_transport() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.issue_recevoir = Issue::Conflit;
        b.pret(0);
        b.recoit(en_trame(&BOITE, 1, &t1()));
        assert_eq!(b.signaux, [json!({ "sorte": "conflit" })]);
        assert!(b.ws[0].ferme);
        assert!(b.ws[0].de(0x03).is_empty());
        assert_eq!(b.envoyer(BOITE, ID).as_deref(), Some("conflit"));
        b.avancer(120_000);
        assert_eq!(b.ws.len(), 1);
        b.pas
    }

    /// 0x86 signalé avant la trame suivante.
    pub fn trou_remonte() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        b.retenir_signaux = true;
        b.recoit(en_boite(0x86, &BOITE));
        b.recoit(en_trame(&BOITE, 9, &t1()));
        assert_eq!(b.signaux, [signal("trou", &BOITE)]);
        assert!(b.recus.is_empty());
        b.repondre(Issue::Ok);
        assert_eq!(b.recus, [(BOITE, 9)]);
        b.pas
    }

    /// Boîte oubliée pendant un trou ; trames en attente jetées, ni acquittement, ni dépôt, ni
    /// réabonnement.
    pub fn file_videe_quand_perdue() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.pret(0);
        b.retenir_signaux = true;
        assert_eq!(b.ws[0].de(0x02).len(), 1);
        b.recoit(en_boite(0x86, &BOITE));
        for r in [1, 2, 3] {
            b.recoit(en_trame(&BOITE, r, &t1()));
        }
        b.ev(Evenement::Oublier { boite: BOITE });
        b.repondre(Issue::Ok);
        assert!(b.recus.is_empty());
        assert!(b.ws[0].de(0x03).is_empty());
        assert_eq!(b.envoyer(BOITE, ID).as_deref(), Some("non_abonne"));
        b.recoit(en_trame(&BOITE, 4, &t1()));
        b.recoit(en_refus(&ID, 2));
        b.avancer(60_000);
        assert_eq!(b.ws[0].de(0x02).len(), 1);
        b.coupe(1006);
        b.avancer(1000);
        b.ouvrir();
        assert_eq!(b.ws.len(), 2);
        assert!(b.ws[1].envoyes.is_empty());
        assert!(b.recus.is_empty());
        b.pas
    }

    /// Oublier pendant le rattrapage (`a_jour` en cours) : rien n'est déposé ensuite.
    pub fn oublier_pendant_le_rattrapage() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.retenir_a_jour = true;
        b.abonner(BOITE, LECTURE, 0);
        b.ouvrir();
        b.recoit(en_boite(0x85, &BOITE));
        b.ev(Evenement::Oublier { boite: BOITE });
        b.repondre(Issue::Ok);
        assert!(b.ws[0].de(0x02).is_empty());
        b.pas
    }

    /// Abonnement refusé (0x84) signalé.
    pub fn abonnement_refuse_signale() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        b.recoit(en_boite(0x84, &BOITE));
        assert_eq!(b.signaux, [signal("refus", &BOITE)]);
        b.pas
    }

    /// Refus boîte pleine : l'envoi repart 60 s plus tard.
    pub fn refus_boite_pleine() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.pret(0);
        b.recoit(en_refus(&ID, 2));
        b.avancer(59_999);
        assert_eq!(b.ws[0].de(0x02).len(), 1);
        b.avancer(1);
        assert_eq!(b.ws[0].de(0x02).len(), 2);
        b.pas
    }

    /// 1 s doublée jusqu'à 60 s, remise à 1 s après 15 s de connexion stable.
    pub fn attente_doublee_60s() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.abonner(BOITE, LECTURE, 0);
        let mut attentes = Vec::new();
        for _ in 0..8 {
            let n = b.ws.len();
            b.coupe(1006);
            let mut ms = 0;
            while b.ws.len() == n {
                b.avancer(1000);
                ms += 1000;
            }
            attentes.push(ms);
        }
        assert_eq!(
            attentes,
            [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]
        );
        b.ouvrir();
        b.avancer(15_000);
        let n = b.ws.len();
        b.coupe(1006);
        b.avancer(1000);
        assert_eq!(b.ws.len(), n + 1);
        b.pas
    }

    /// Connexion pas ouverte en 15 s, abandonnée et refaite ; ouverte, elle reste.
    pub fn ouverture_bornee() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.abonner(BOITE, LECTURE, 0);
        b.avancer(14_999);
        assert!(!b.ws[0].ferme);
        b.avancer(1 + 1000);
        assert!(b.ws[0].ferme);
        assert_eq!(b.ws.len(), 2);
        b.ouvrir();
        b.avancer(120_000);
        assert_eq!(b.ws.len(), 2);
        b.ev(Evenement::Fermer);
        b.pas
    }

    /// Après le réseau revenu, une nouvelle coupure attend 1 s, pas l'attente doublée d'avant.
    pub fn reveil_remet_l_attente() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.abonner(BOITE, LECTURE, 0);
        for i in 0..4 {
            b.coupe(1006);
            b.avancer(1000 << i);
        }
        b.coupe(1006);
        b.ev(Evenement::ReseauRevenu);
        let n = b.ws.len();
        b.coupe(1006);
        b.avancer(1000);
        assert_eq!(b.ws.len(), n + 1);
        b.pas
    }

    /// Délai tiré entre la moitié et le tout de l'attente (appareils étalés après un
    /// redémarrage).
    pub fn attente_tiree() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.abonner(BOITE, LECTURE, 0);
        b.alea = 0xffff;
        b.coupe(1006);
        b.avancer(499);
        assert_eq!(b.ws.len(), 1);
        b.avancer(1);
        assert_eq!(b.ws.len(), 2);
        b.alea = 0x8000;
        b.coupe(1006);
        b.avancer(1499);
        assert_eq!(b.ws.len(), 2);
        b.avancer(1);
        assert_eq!(b.ws.len(), 3);
        b.pas
    }

    /// Le réseau revenu ouvre aussitôt la connexion attendue et renouvelle celle qui est
    /// ouverte ; rien après la fermeture.
    pub fn reseau_revenu() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        for _ in 0..4 {
            b.coupe(1006);
        }
        assert_eq!(b.ws.len(), 1);
        b.ev(Evenement::ReseauRevenu);
        assert_eq!(b.ws.len(), 2);
        b.avancer(14_000);
        assert_eq!(b.ws.len(), 2);
        b.ouvrir();
        assert_eq!(b.ws[1].de(0x01).len(), 1);
        b.ev(Evenement::ReseauRevenu);
        assert!(b.ws[1].ferme);
        assert_eq!(b.ws.len(), 3);
        assert!(!b.ws[0].ferme);
        b.ev(Evenement::Fermer);
        b.ev(Evenement::ReseauRevenu);
        b.ev(Evenement::ArrierePlan);
        b.avancer(60_000);
        b.ev(Evenement::PremierPlan);
        assert_eq!(b.ws.len(), 3);
        b.pas
    }

    /// Renouvelée après 30 s en arrière-plan, gardée avant ; connexion attendue ouverte
    /// aussitôt.
    pub fn page_revenue() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        b.avancer(10_000);
        b.ev(Evenement::ArrierePlan);
        b.avancer(29_999);
        b.ev(Evenement::PremierPlan);
        assert_eq!(b.ws.len(), 1);
        b.ev(Evenement::ArrierePlan);
        b.avancer(30_000);
        b.ev(Evenement::PremierPlan);
        assert!(b.ws[0].ferme);
        assert_eq!(b.ws.len(), 2);
        b.coupe(1006);
        b.ev(Evenement::ArrierePlan);
        b.ev(Evenement::PremierPlan);
        assert_eq!(b.ws.len(), 3);
        b.pas
    }

    /// Toutes les boîtes à l'ouverture, par messages de 64 au plus.
    pub fn abonnement_par_lots_64() -> Vec<Value> {
        let l = boites(130, 0x40);
        let mut b = Banc::new(l.iter().map(|x| (*x, conv(vec![]))).collect());
        for x in &l {
            b.abonner(*x, LECTURE, 0);
        }
        assert_eq!(b.ws.len(), 1);
        b.ouvrir();
        let m = b.ws[0].de(0x01);
        let n: Vec<usize> = m
            .iter()
            .map(|m| usize::from(m[1]) << 8 | usize::from(m[2]))
            .collect();
        assert_eq!(n, [64, 64, 2]);
        assert!(m.iter().zip(&n).all(|(m, n)| m.len() == 3 + n * 56));
        assert_eq!(m[0][3..19], l[0]);
        assert_eq!(m[2][3 + 56..3 + 56 + 16], l[129]);
        b.pas
    }

    /// Au-delà de 1 024 boîtes : les suivantes signalées « trop_de_boites », la connexion reste
    /// (jamais de 4007).
    pub fn au_dela_de_1024_boites() -> Vec<Value> {
        let l = boites(1026, 0x40);
        let mut b = Banc::new(l.iter().map(|x| (*x, conv(vec![]))).collect());
        for x in &l[..1025] {
            b.abonner(*x, LECTURE, 0);
        }
        b.ouvrir();
        let abonnees = |b: &Banc| -> usize {
            b.ws[0]
                .de(0x01)
                .iter()
                .map(|m| usize::from(m[1]) << 8 | usize::from(m[2]))
                .sum()
        };
        assert_eq!(abonnees(&b), 1024);
        b.abonner(l[1025], LECTURE, 0);
        assert!(!b.ws[0].ferme);
        assert_eq!(b.ws.len(), 1);
        assert_eq!(b.ws[0].de(0x01).len(), 16);
        assert_eq!(
            b.signaux,
            [
                signal("trop_de_boites", &l[1024]),
                signal("trop_de_boites", &l[1025])
            ]
        );
        b.pas
    }

    /// Plafond du serveur atteint par des boîtes lâchées (il compte chaque abonnement de la
    /// connexion) : 1 024 boîtes vivantes au plus → connexion renouvelée, toutes abonnées, aucune
    /// « trop_de_boites ».
    pub fn plafond_atteint_par_des_boites_lachees() -> Vec<Value> {
        let l = boites(1025, 0x40);
        let mut b = Banc::new(l.iter().map(|x| (*x, conv(vec![]))).collect());
        for x in &l[..1024] {
            b.abonner(*x, LECTURE, 0);
        }
        b.ouvrir();
        b.ev(Evenement::Oublier { boite: l[0] });
        b.abonner(l[1024], LECTURE, 0);
        assert!(b.ws[0].ferme);
        b.ouvrir();
        let n: usize = b.ws[1]
            .de(0x01)
            .iter()
            .map(|m| usize::from(m[1]) << 8 | usize::from(m[2]))
            .sum();
        assert_eq!((b.ws.len(), n), (2, 1024));
        assert!(b.signaux.is_empty());
        b.pas
    }

    /// Acquittements envoyés d'un coup, sans seau (le serveur ignore sans transaction un rang
    /// déjà acquitté).
    pub fn acquittements_d_un_coup() -> Vec<Value> {
        let l = boites(700, 0x40);
        let mut b = Banc::new(l.iter().map(|x| (*x, conv(vec![]))).collect());
        for x in &l {
            b.abonner(*x, LECTURE, 3);
        }
        b.ouvrir();
        for x in &l {
            b.recoit(en_boite(0x85, x));
        }
        assert_eq!(b.ws[0].de(0x03).len(), 700);
        b.pas
    }

    /// Deux envois gardés, le second ne part qu'après l'accusé du premier.
    pub fn un_depot_a_la_fois() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()]), un_envoi(ID2, vec![t2()])]);
        b.pret(0);
        assert_eq!(b.depots(0), [ID]);
        b.recoit(en_accuse(&ID, 1));
        assert_eq!(b.depots(0), [ID, ID2]);
        b.pas
    }

    /// Un envoi fait pendant que la boîte attend sa relance ne passe pas devant.
    pub fn ordre_garde_apres_refus_limite() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.pret(0);
        b.recoit(en_refus(&ID, 4));
        b.garder_envoi(BOITE, un_envoi(ID2, vec![t2()]));
        assert_eq!(b.envoyer(BOITE, ID2), None);
        b.avancer(500);
        assert_eq!(b.depots(0), [ID]);
        b.avancer(500);
        assert_eq!(b.depots(0), [ID, ID]);
        b.recoit(en_accuse(&ID, 1));
        assert_eq!(b.depots(0), [ID, ID, ID2]);
        b.pas
    }

    /// 40 boîtes à renvoyer, 30 dépôts d'un coup puis 10 par seconde.
    pub fn depots_etales() -> Vec<Value> {
        let l = boites(40, 0x50);
        let convs = l
            .iter()
            .enumerate()
            .map(|(i, x)| (*x, conv(vec![un_envoi([i as u8; 16], vec![t1()])])));
        let mut b = Banc::new(convs.collect());
        for x in &l {
            b.abonner(*x, LECTURE, 0);
        }
        b.ouvrir();
        for x in &l {
            b.recoit(en_boite(0x85, x));
        }
        assert_eq!(b.ws[0].de(0x02).len(), 30);
        b.avancer(999);
        assert_eq!(b.ws[0].de(0x02).len(), 39);
        b.avancer(1);
        assert_eq!(b.ws[0].de(0x02).len(), 40);
        b.pas
    }

    /// 40 envois sur 20 boîtes, serveur au seau de 30 (10 par seconde) ; dans chaque boîte,
    /// rangs dans l'ordre de l'état.
    pub fn ordre_des_rangs() -> Vec<Value> {
        let l = boites(20, 0x60);
        let ecriture = |x: &IdBoite| -> [u8; 32] { std::array::from_fn(|i| x[i % 16] ^ 0x5a) };
        let ids: Vec<[Id; 2]> = (0..20u8)
            .map(|i| [0, 1].map(|k| std::array::from_fn(|j| if j == 0 { i } else { 0xc0 | k })))
            .collect();
        let convs = l.iter().zip(&ids).map(|(x, ids)| {
            let envois = ids.iter().map(|id| un_envoi(*id, vec![t1()])).collect();
            (*x, conv_a(ecriture(x), envois))
        });
        let mut b = Banc::new(convs.collect());
        for x in &l {
            b.abonner(*x, LECTURE, 0);
        }
        b.ouvrir();
        // Faux serveur : seau de 30, 10 jetons par seconde ; accusé avec le rang, sinon refus
        // « limite ».
        let (mut jetons, mut vus) = (30, 0);
        let mut rangs: Vec<Vec<Id>> = vec![Vec::new(); 20];
        for x in &l {
            b.recoit(en_boite(0x85, x));
        }
        for _ in 0..100 {
            for m in b.ws[0].de(0x02).split_off(vus) {
                vus += 1;
                let id = id_depot(&m);
                if jetons < 1 {
                    b.recoit(en_refus(&id, 4));
                    continue;
                }
                jetons -= 1;
                let i = l.iter().position(|x| m[17..49] == ecriture(x)).unwrap();
                rangs[i].push(id);
                b.recoit(en_accuse(&id, rangs[i].len() as u64));
            }
            b.avancer(100);
            jetons = (jetons + 1).min(30);
        }
        for (r, ids) in rangs.iter().zip(&ids) {
            assert_eq!(r, ids);
        }
        b.pas
    }

    /// 0x05 à 0x07 sur la connexion des boîtes, résolues par 0x87 ; no_point → absent, boîte
    /// inconnue → inconnue, coupure → reseau.
    pub fn creation_et_point_passent_par_le_websocket() -> Vec<Value> {
        let ids: Vec<Id> = (1..=6).map(|x| [x; 16]).collect();
        let l2 = [0xd2; 32];
        let mut b = Banc::new(vec![]);
        let a = b.ev(Evenement::Creer {
            id: ids[0],
            ecriture: ECRITURE,
            lecteurs: vec![LECTURE, l2],
            jeton: vec![0x4a; 3],
        });
        assert_eq!(a[0], json!({ "type": "connecter", "connexion": 1 }));
        b.ouvrir();
        assert_eq!(
            b.ws[0].envoyes,
            [cat(&[
                &[0x05],
                &ids[0],
                &ECRITURE,
                &[2],
                &LECTURE,
                &l2,
                &[0, 3],
                &[0x4a; 3]
            ])]
        );
        b.recoit(cat(&[&[0x87], &[9; 16], &BOITE]));
        assert!(b.reponses.is_empty());
        b.recoit(cat(&[&[0x87], &ids[0], &BOITE]));
        assert_eq!(
            b.reponse(&ids[0]).unwrap()["resultat"],
            json!({ "boite": h(&BOITE) })
        );
        let point = cat(&[b"SHP1", &9u64.to_be_bytes(), &vec![0x50; 65536 - 12]]);
        b.ev(Evenement::PoserPoint {
            membre: None,
            id: ids[1],
            ecriture: ECRITURE,
            point: point.clone(),
        });
        assert_eq!(
            b.ws[0].de(0x06),
            [cat(&[&[0x06], &ids[1], &ECRITURE, &point])]
        );
        b.recoit(cat(&[&[0x87], &ids[1]]));
        assert_eq!(b.reponse(&ids[1]).unwrap()["resultat"], "point_pose");
        let lire = |b: &mut Banc, id: Id| {
            b.ev(Evenement::LirePoint {
                membre: None,
                id,
                ecriture: ECRITURE,
            })
        };
        lire(&mut b, ids[2]);
        assert_eq!(b.ws[0].de(0x07), [cat(&[&[0x07], &ids[2], &ECRITURE])]);
        b.recoit(cat(&[&[0x87], &ids[2], &point]));
        assert_eq!(
            b.reponse(&ids[2]).unwrap()["resultat"],
            json!({ "epoque": 9, "point": h(&point) })
        );
        lire(&mut b, ids[3]);
        b.recoit(en_refus(&ids[3], 7));
        assert_eq!(b.reponse(&ids[3]).unwrap()["resultat"], "point_absent");
        lire(&mut b, ids[4]);
        b.recoit(en_refus(&ids[4], 1));
        assert_eq!(b.reponse(&ids[4]).unwrap()["resultat"], "point_inconnu");
        b.ev(Evenement::PoserPoint {
            membre: None,
            id: ids[5],
            ecriture: ECRITURE,
            point,
        });
        b.coupe(1006);
        assert_eq!(b.reponse(&ids[5]).unwrap()["erreur"], "reseau");
        b.ev(Evenement::Fermer);
        b.pas
    }

    /// Requête partie : rejetée `reseau` ; pas encore partie : gardée et envoyée une fois à
    /// l'ouverture.
    pub fn requete_en_vol_au_renouvellement() -> Vec<Value> {
        let (id1, id2) = ([1; 16], [2; 16]);
        let mut b = Banc::new(vec![]);
        b.ev(Evenement::LirePoint {
            membre: None,
            id: id1,
            ecriture: ECRITURE,
        });
        b.ouvrir();
        assert_eq!(b.ws[0].de(0x07).len(), 1);
        b.ev(Evenement::ReseauRevenu);
        assert_eq!(b.reponse(&id1).unwrap()["erreur"], "reseau");
        b.ev(Evenement::LirePoint {
            membre: None,
            id: id2,
            ecriture: ECRITURE,
        });
        b.ev(Evenement::ReseauRevenu);
        assert!(b.reponse(&id2).is_none());
        assert!(b.dernier().de(0x07).is_empty());
        b.ouvrir();
        assert_eq!(b.dernier().de(0x07).len(), 1);
        b.recoit(en_refus(&id2, 7));
        assert_eq!(b.reponse(&id2).unwrap()["resultat"], "point_absent");
        b.ev(Evenement::Fermer);
        b.pas
    }

    /// Dépôt d'une boîte jamais abonnée (adieu d'une identité finie) : une requête comme une autre.
    pub fn depot_sans_abonnement() -> Vec<Value> {
        let ids: Vec<Id> = (1..=3).map(|x| [x; 16]).collect();
        let deposer = |b: &mut Banc, id: Id| {
            b.ev(Evenement::Deposer {
                membre: None,
                id,
                ecriture: ECRITURE,
                trames: vec![t1(), t2()],
                retire: None,
            })
        };
        let mut b = Banc::new(vec![]);
        deposer(&mut b, ids[0]);
        b.ouvrir();
        let attendu = cat(&[&[0x02], &ids[0], &ECRITURE, &[2], &t1(), &t2()]);
        assert_eq!(b.ws[0].de(0x02), [attendu]);
        assert!(b.ws[0].de(0x01).is_empty());
        b.recoit(cat(&[&[0x82], &ids[0], &7u64.to_be_bytes()]));
        assert_eq!(b.reponse(&ids[0]).unwrap()["resultat"], "depose");
        deposer(&mut b, ids[1]);
        b.recoit(en_refus(&ids[1], 4));
        assert_eq!(b.reponse(&ids[1]).unwrap()["erreur"], "limite");
        deposer(&mut b, ids[2]);
        b.coupe(1006);
        assert_eq!(b.reponse(&ids[2]).unwrap()["erreur"], "reseau");
        b.ev(Evenement::Fermer);
        b.pas
    }

    /// Rang au-delà de 2^53 − 1 : trame refusée, jamais arrondie (même borne que le site).
    pub fn rang_au_dela_de_2_53() -> Vec<Value> {
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        b.recoit(en_trame(&BOITE, 1 << 53, &t1()));
        assert!(b.recus.is_empty());
        b.recoit(en_trame(&BOITE, (1 << 53) - 1, &t1()));
        assert_eq!(b.recus, [(BOITE, (1 << 53) - 1)]);
        b.ev(Evenement::Fermer);
        b.pas
    }

    /// Refus d'une requête : code de la table commune ; résultat de taille fausse :
    /// reponse_invalide.
    pub fn refus_d_une_requete() -> Vec<Value> {
        let ids: Vec<Id> = (1..=5).map(|x| [x; 16]).collect();
        let mut b = Banc::new(vec![]);
        b.ev(Evenement::PoserPoint {
            membre: None,
            id: ids[0],
            ecriture: ECRITURE,
            point: vec![0; 65536],
        });
        b.ouvrir();
        b.recoit(en_refus(&ids[0], 2));
        assert_eq!(b.reponse(&ids[0]).unwrap()["erreur"], "boite_pleine");
        b.ev(Evenement::Creer {
            id: ids[1],
            ecriture: ECRITURE,
            lecteurs: vec![LECTURE],
            jeton: vec![1; 2],
        });
        b.recoit(en_refus(&ids[1], 5));
        assert_eq!(b.reponse(&ids[1]).unwrap()["erreur"], "jeton");
        b.ev(Evenement::LirePoint {
            membre: None,
            id: ids[2],
            ecriture: ECRITURE,
        });
        b.recoit(cat(&[&[0x87], &ids[2], &[0; 10]]));
        assert_eq!(b.reponse(&ids[2]).unwrap()["erreur"], "reponse_invalide");
        b.ev(Evenement::LirePoint {
            membre: None,
            id: ids[3],
            ecriture: ECRITURE,
        });
        b.recoit(en_refus(&ids[3], 11));
        assert_eq!(b.reponse(&ids[3]).unwrap()["erreur"], "demandes");
        // Code hors de la table, et création impossible à écrire (plus de 255 lecteurs).
        b.ev(Evenement::LirePoint {
            membre: None,
            id: ids[3],
            ecriture: ECRITURE,
        });
        b.recoit(en_refus(&ids[3], 12));
        assert_eq!(b.reponse(&ids[3]).unwrap()["erreur"], "reponse_invalide");
        b.ev(Evenement::Creer {
            id: ids[4],
            ecriture: ECRITURE,
            lecteurs: vec![LECTURE; 256],
            jeton: vec![],
        });
        assert_eq!(b.reponse(&ids[4]).unwrap()["erreur"], "requete");
        b.ev(Evenement::Fermer);
        b.ev(Evenement::LirePoint {
            membre: None,
            id: ids[3],
            ecriture: ECRITURE,
        });
        assert_eq!(b.reponse(&ids[3]).unwrap()["erreur"], "ferme");
        b.pas
    }

    // Boîte fermée (conception du 24 décembre §7) : pas sur le site, qui ne lit ni 0x88 ni le
    // code 9.

    fn fermee(boite: &IdBoite) -> Value {
        signal("boite_fermee", boite)
    }

    /// 0x88 à la place de 0x85 : signalée une fois, ni `a_jour` ni dépôt ; plus jamais abonnée,
    /// ce qui en arrive encore est ignoré.
    pub fn boite_fermee_a_l_abonnement() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()])]);
        b.abonner(BOITE, LECTURE, 0);
        b.ouvrir();
        b.recoit(en_boite(0x88, &BOITE));
        assert_eq!(b.signaux, [fermee(&BOITE)]);
        assert!(b.a_jour.is_empty() && b.ws[0].de(0x02).is_empty());
        assert!(!b.t.pret(&BOITE));
        b.recoit(en_boite(0x88, &BOITE));
        b.recoit(en_boite(0x85, &BOITE));
        b.recoit(en_trame(&BOITE, 1, &t2()));
        b.recoit(en_trame(&BOITE, 0, &t2()));
        b.recoit(en_boite(0x86, &BOITE));
        assert_eq!(b.signaux.len(), 1);
        assert!(b.recus.is_empty() && b.volatiles.is_empty() && b.a_jour.is_empty());
        assert_eq!(b.envoyer(BOITE, ID).as_deref(), Some("boite_fermee"));
        b.abonner(BOITE, LECTURE, 0);
        assert_eq!(b.ws[0].envoyes.len(), 1);
        b.coupe(1006);
        b.avancer(1000);
        b.ouvrir();
        assert_eq!(b.ws.len(), 2);
        assert!(b.ws[1].envoyes.is_empty());
        assert_eq!(b.envois(&BOITE), [ID]);
        b.pas
    }

    /// 0x88 en direct, un dépôt en vol et une trame en cours de réception : signalée, puis
    /// l'accusé et les trames qui suivent sont ignorés, rien n'est acquitté ni déposé.
    pub fn boite_fermee_en_direct() -> Vec<Value> {
        let mut b = Banc::avec(vec![un_envoi(ID, vec![t1()]), un_envoi(ID2, vec![t2()])]);
        b.pret(0);
        assert_eq!(b.depots(0), [ID]);
        b.retenir_recevoir = true;
        b.recoit(en_trame(&BOITE, 1, &[0x73; 4140]));
        b.recoit(en_trame(&BOITE, 2, &[0x74; 4140]));
        b.recoit(en_boite(0x88, &BOITE));
        assert_eq!(b.signaux, [fermee(&BOITE)]);
        b.repondre(Issue::Ok);
        b.recoit(en_accuse(&ID, 1));
        b.recoit(en_trame(&BOITE, 3, &[0x75; 4140]));
        assert_eq!(b.recus, [(BOITE, 1)]);
        assert!(b.ws[0].de(0x03).is_empty());
        assert_eq!(b.depots(0), [ID]);
        assert_eq!(b.envois(&BOITE), [ID, ID2]);
        assert!(!b.ws[0].ferme);
        b.pas
    }

    /// Dépôt refusé « fermée » (code 9) : même effet que 0x88 ; l'envoi n'est ni retiré ni
    /// signalé refusé, le suivant ne part pas ; une autre boîte continue.
    pub fn depot_refuse_boite_fermee() -> Vec<Value> {
        let autre = [0xb2; 16];
        let mut b = Banc::new(vec![
            (
                BOITE,
                conv(vec![un_envoi(ID, vec![t1()]), un_envoi(ID2, vec![t2()])]),
            ),
            (autre, conv(vec![un_envoi([0xcc; 16], vec![t1()])])),
        ]);
        b.pret(0);
        b.recoit(en_refus(&ID, 9));
        assert_eq!(b.signaux, [fermee(&BOITE)]);
        assert!(b.journal.is_empty());
        assert_eq!(b.depots(0), [ID]);
        assert_eq!(b.envois(&BOITE), [ID, ID2]);
        b.abonner(autre, LECTURE, 0);
        b.recoit(en_boite(0x85, &autre));
        assert_eq!(b.depots(0), [ID, [0xcc; 16]]);
        b.recoit(en_accuse(&[0xcc; 16], 1));
        assert!(b.envois(&autre).is_empty());
        b.pas
    }

    /// 0x09 par un lecteur, boîte abonnée ou non : résultat, boîte signalée fermée une seule fois
    /// (l'annonce 0x88 qui suit ne redit rien), plus abonnée à la reconnexion.
    pub fn fermer_une_boite() -> Vec<Value> {
        let (id1, id2, autre) = ([1; 16], [2; 16], [0xb2; 16]);
        let mut b = Banc::avec(vec![]);
        b.pret(0);
        b.ev(Evenement::FermerBoite {
            id: id1,
            boite: BOITE,
            lecture: LECTURE,
        });
        assert_eq!(b.ws[0].de(0x09), [cat(&[&[0x09], &id1, &BOITE, &LECTURE])]);
        assert!(b.signaux.is_empty());
        b.recoit(cat(&[&[0x87], &id1]));
        assert_eq!(b.reponse(&id1).unwrap()["resultat"], "boite_fermee");
        b.recoit(en_boite(0x88, &BOITE));
        assert_eq!(b.signaux, [fermee(&BOITE)]);
        // Pas abonnée ; refusée (pas lecteur) : rien n'est fermé ; résultat de taille fausse.
        b.ev(Evenement::FermerBoite {
            id: id2,
            boite: autre,
            lecture: LECTURE,
        });
        b.recoit(en_refus(&id2, 1));
        assert_eq!(b.reponse(&id2).unwrap()["erreur"], "boite_inconnue");
        b.ev(Evenement::FermerBoite {
            id: id2,
            boite: autre,
            lecture: LECTURE,
        });
        b.recoit(cat(&[&[0x87], &id2, &[0]]));
        assert_eq!(b.reponse(&id2).unwrap()["erreur"], "reponse_invalide");
        b.ev(Evenement::FermerBoite {
            id: id2,
            boite: autre,
            lecture: LECTURE,
        });
        b.recoit(cat(&[&[0x87], &id2]));
        assert_eq!(b.signaux, [fermee(&BOITE), fermee(&autre)]);
        b.ev(Evenement::ReseauRevenu);
        b.ouvrir();
        assert!(b.ws[1].envoyes.is_empty());
        b.pas
    }

    /// Point posé ou lu, lecteurs remplacés : refus « fermée » rendu à la requête, et la boîte
    /// du jeton d'écriture est signalée fermée, une fois.
    pub fn requete_refusee_boite_fermee() -> Vec<Value> {
        let ids: Vec<Id> = (1..=3).map(|x| [x; 16]).collect();
        let boite = shhdrop_salon::boite_de(&ECRITURE);
        let mut b = Banc::new(vec![(boite, conv(vec![un_envoi(ID, vec![t1()])]))]);
        b.abonner(boite, LECTURE, 0);
        b.ouvrir();
        b.ev(Evenement::PoserPoint {
            membre: None,
            id: ids[0],
            ecriture: ECRITURE,
            point: vec![0; 65536],
        });
        b.recoit(en_refus(&ids[0], 9));
        assert_eq!(b.reponse(&ids[0]).unwrap()["erreur"], "fermee");
        assert_eq!(b.signaux, [fermee(&boite)]);
        b.recoit(en_boite(0x85, &boite));
        assert!(b.ws[0].de(0x02).is_empty() && b.a_jour.is_empty());
        b.ev(Evenement::LirePoint {
            membre: None,
            id: ids[1],
            ecriture: ECRITURE,
        });
        b.recoit(en_refus(&ids[1], 9));
        b.ev(Evenement::Creer {
            id: ids[2],
            ecriture: ECRITURE,
            lecteurs: vec![LECTURE],
            jeton: vec![],
        });
        b.recoit(en_refus(&ids[2], 9));
        assert_eq!(b.reponse(&ids[2]).unwrap()["erreur"], "fermee");
        assert_eq!(b.signaux.len(), 1);
        b.pas
    }
}

// ------------------------------------------------------------------ vecteurs communs

fn construire() -> Value {
    let mut m = Map::new();
    m.insert(
        "about".into(),
        "Transport des boîtes côté client (engine/messagerie, porté de web/src/messagerie/transport.ts), produit par le moteur Rust (engine/messagerie/tests/transport.rs, SHH_GEN_CLIENT_TRANSPORT=1). \
Chaque scénario part d'un transport neuf et d'un état gardé vide ; chaque pas donne l'heure monotone t (ms), le tirage alea (u16), l'état gardé changé avant le pas (garde : conversations remplacées en entier), l'événement et les actions attendues, dans l'ordre. \
Octets : hex minuscule ; une suite de 8 octets égaux ou plus s'écrit xx*n (octet, astérisque, nombre en décimal) ; morceaux séparés par une espace. Entiers : nombres JSON (tous sous 2^53). \
Après une étape « retirer », l'état gardé du pas suivant ne contient plus l'envoi. Voir engine/vectors/README.md."
            .into(),
    );
    // Volume seul (700 boîtes), sans comportement de plus : pas dans le fichier.
    let retenus = TOUS
        .iter()
        .filter(|(nom, _)| *nom != "acquittements_d_un_coup");
    let scenarios = retenus.map(|(nom, f)| json!({ "nom": nom, "pas": f() }));
    m.insert("scenarios".into(), scenarios.collect());
    Value::Object(m)
}

/// Forme canonique : un pas par ligne.
fn texte(v: &Value) -> String {
    let ligne = |v: &Value| serde_json::to_string(v).unwrap();
    let mut s = format!("{{\n\"about\": {},\n\"scenarios\": [\n", ligne(&v["about"]));
    let scenarios = v["scenarios"].as_array().unwrap();
    for (i, x) in scenarios.iter().enumerate() {
        s += &format!("{{\"nom\": {}, \"pas\": [\n", ligne(&x["nom"]));
        let pas: Vec<String> = x["pas"].as_array().unwrap().iter().map(ligne).collect();
        s += &pas.join(",\n");
        s += if i + 1 < scenarios.len() {
            "\n]},\n"
        } else {
            "\n]}\n"
        };
    }
    s + "]\n}\n"
}

#[test]
fn vecteurs_client_transport() {
    let construit = construire();
    if std::env::var_os("SHH_GEN_CLIENT_TRANSPORT").is_some() {
        std::fs::write(FICHIER, texte(&construit)).unwrap();
    }
    let brut = std::fs::read_to_string(FICHIER).expect("engine/vectors/client-transport-v1.json");
    let v: Value = serde_json::from_str(&brut).expect("JSON de client-transport-v1.json");
    assert!(
        brut == texte(&v),
        "client-transport-v1.json n'est pas sous forme canonique"
    );
    assert!(
        v == construit,
        "client-transport-v1.json n'est plus celui du moteur"
    );

    // Rejeu à partir des seules entrées du fichier.
    for s in v["scenarios"].as_array().unwrap() {
        let mut t = Transport::new();
        let mut garde = Garde::default();
        for (i, pas) in s["pas"].as_array().unwrap().iter().enumerate() {
            for c in pas["garde"].as_array().into_iter().flatten() {
                let (boite, c) = conv_de(c);
                garde.convs.insert(boite, c);
            }
            let cx = Contexte {
                garde: &garde,
                t: pas["t"].as_u64().unwrap(),
                alea: u16::try_from(pas["alea"].as_u64().unwrap()).unwrap(),
            };
            let actions: Vec<Value> = t
                .traiter(&cx, evenement_de(&pas["evenement"]))
                .iter()
                .map(json_action)
                .collect();
            assert_eq!(Value::from(actions), pas["actions"], "{} pas {i}", s["nom"]);
        }
    }
}

#[test]
fn octets_des_vecteurs() {
    let b = cat(&[&[1, 2], &[7; 8], &[3], &[0; 7], &[9; 20]]);
    assert_eq!(h(&b), "0102 07*8 0300000000000000 09*20");
    assert_eq!(de_h(&h(&b)), b);
    assert_eq!(h(&[]), "");
    assert_eq!(de_h(""), Vec::<u8>::new());
}

/// Connexion stable coupée par l'app elle-même (trame fausse) : reprise en 1 s, comme quand c'est
/// le serveur qui la perd ; un refus du serveur (4003, 4007) garde l'attente longue.
#[test]
fn attente_revenue_a_une_seconde_apres_une_connexion_stable() {
    use shhdrop_messagerie::Action;
    for (code, attendu) in [(None, 1_000), (Some(1006), 1_000), (Some(4003), 60_000)] {
        let garde = Garde::default();
        let mut tr = Transport::new();
        let mut t = 0;
        let mut connexion = 0;
        let mut va = |tr: &mut Transport, t: u64, e| {
            let garde = &garde;
            let l = tr.traiter(&Contexte { garde, t, alea: 0 }, e);
            let mut reveil = None;
            for a in l {
                match a {
                    Action::Connecter { connexion: c } => connexion = c,
                    Action::Reveiller { a } => reveil = Some(a),
                    _ => {}
                }
            }
            (connexion, reveil)
        };
        let (boite, lecture) = (BOITE, LECTURE);
        let e = Evenement::Abonner {
            boite,
            lecture,
            depuis: 0,
        };
        let mut conn = va(&mut tr, t, e).0;
        for _ in 0..8 {
            let e = Evenement::Fermee {
                connexion: conn,
                code: 1006,
            };
            t = va(&mut tr, t, e).1.unwrap();
            conn = va(&mut tr, t, Evenement::Heure).0;
        }
        va(&mut tr, t, Evenement::Ouverte { connexion: conn });
        t += 3_600_000;
        let e = match code {
            Some(code) => Evenement::Fermee {
                connexion: conn,
                code,
            },
            None => Evenement::Recu {
                connexion: conn,
                octets: vec![0x81, 0],
            },
        };
        assert_eq!(va(&mut tr, t, e).1, Some(t + attendu), "{code:?}");
    }
}

/// Base neuve : une seule connexion refaite, boîtes relues depuis 0 ; l'étape d'une trame de l'ancienne
/// base, finie ensuite, n'avance pas le curseur. Rien à relire : la connexion reste.
#[test]
fn relire_depuis_le_debut_une_seule_connexion() {
    const BOITE2: IdBoite = [0xb2; 16];
    let relire = |b: &mut Banc| {
        let boites = vec![BOITE, BOITE2];
        b.ev(Evenement::Relire { boites })
    };
    let mut b = Banc::avec(vec![]);
    b.abonner(BOITE, LECTURE, 3);
    b.abonner(BOITE2, LECTURE, 2);
    b.ouvrir();
    b.retenir_recevoir = true;
    b.recoit(en_trame(&BOITE, 7, &t1()));
    relire(&mut b);
    b.repondre(Issue::Ok);
    b.ouvrir();
    assert_eq!(b.ws.len(), 2);
    let abonnes = [(BOITE, LECTURE, 0), (BOITE2, LECTURE, 0)];
    assert_eq!(b.ws[1].de(0x01), [protocole::abonner(&abonnes)]);
    assert!(b.ws[1].de(0x03).is_empty());
    relire(&mut b);
    assert_eq!(b.ws.len(), 2);
}

/// Trames volatiles d'un contact pendant une étape qui dure (retour, coffre) : au plus 64 en
/// attente, les autres jetées ; aucun message ne l'est.
#[test]
fn volatiles_bornees_pendant_une_etape() {
    let mut b = Banc::avec(vec![]);
    b.retenir_recevoir = true;
    b.pret(0);
    b.recoit(en_trame(&BOITE, 1, &t1()));
    for _ in 0..200 {
        b.recoit(en_trame(&BOITE, 0, &t2()));
    }
    b.recoit(en_trame(&BOITE, 2, &t1()));
    b.repondre(Issue::Ok);
    b.repondre(Issue::Ok);
    assert_eq!(b.recus, [(BOITE, 1), (BOITE, 2)]);
    assert_eq!(b.volatiles.len(), 64);
}

/// Abonnement refusé, puis boîte recréée : réabonnée sur la même connexion.
#[test]
fn boite_recreee_reabonnee_sur_la_meme_connexion() {
    let mut b = Banc::avec(vec![]);
    b.abonner(BOITE, LECTURE, 0);
    b.ouvrir();
    b.recoit(en_boite(0x84, &BOITE));
    b.abonner(BOITE, LECTURE, 0);
    b.abonner(BOITE, LECTURE, 0);
    assert_eq!((b.ws.len(), b.ws[0].de(0x01).len()), (1, 2));
    b.recoit(a_jour(&BOITE, 0));
    assert!(b.t.pret(&BOITE));
}
