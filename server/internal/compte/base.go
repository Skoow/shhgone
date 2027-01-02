package compte

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Schéma de comptes.db (PRAGMA de store.Pragmas, WITHOUT ROWID sauf comptes, 0600). Seulement des BLOB et des INTEGER
// (sauf le pseudo des comptes « trouvables » de l'annuaire, ddlAnnuaire) ; longueurs exactes ; dates au jour (minuit
// UTC, multiple de 86 400) ou au mois (premier du mois, minuit UTC), jamais d'heure, sauf l'échéance d'une demande
// (attentes) et la fin d'un blocage (blocages, à l'heure ronde). La base survit aux redémarrages et est sauvegardée.
//
// comptes : h (16, tiré par le serveur, user.id de WebAuthn) ; p_exact (empreinte à clé du pseudo affiché, casse
// ignorée, D42-61, D42-183 : EmpreinteExacte) ; pseudo_jour (jour du dernier changement de pseudo compté ; 0 = aucun) ;
// v_r (SHA-256 de A_r, index unique : la clé de récupération seule retrouve le compte) ; env_r (K_compte enveloppée par
// la clé de récupération, 60) ; coffres de profil et privé au palier exact (4, 16, 64 ou 256 Kio + 45 octets) avec leur
// gen ; cree_jour (jour de l'inscription : « Membre depuis », export, inscrits du jour). Aucune adresse, aucun mot de
// passe, aucun TOTP, aucun séquestre.
// Pas de WITHOUT ROWID, et les coffres en dernier : sinon SQLite relirait la ligne entière, coffres compris, à chaque
// comparaison de clé. rowid au hasard (inscription) : l'ordre des lignes ne dit pas l'ordre des inscriptions.
// passkeys : cred_id (1 à 1 023) ; h ; clé publique COSE (≤ 1 024) ; algorithme (−7, −8, −257) ; be (passkey
// synchronisable) ; etiquette (libellé chiffré par l'appareil, 64, ou rien) ; mois d'ajout. sign_count : dernier
// compteur de signatures. Jamais d'AAGUID, de transports, d'attestation, de BS ni de date d'usage.
// enveloppes : K_compte enveloppée par une sortie PRF de la passkey cred_id (60), au plus 4 par passkey (n de 0 à 3)
// : une passkey peut rendre des sorties différentes selon le chemin (local, QR) ou le fournisseur, et chaque sortie
// observée a son enveloppe. Ni date ni ordre d'usage ; effacées avec la passkey, jamais une à une.
// sessions : t_v (SHA-256 du jeton) ; h (effacée avec lui) ; site 1 : session du site, 0 : de l'app, une de chaque au
// plus par compte ; mois d'ajout ; jour d'échéance ; cred (passkey qui l'a ouverte ou confirmée, NULL si c'est la clé
// de récupération).
// bannis (D42-60, D42-167 ; la ligne survit au compte) : id (8, montré au fondateur) ; jour du bannissement ; motif
// (catégorie 1 à 10) ; p_exact (empreinte à clé du pseudo exact, D42-61 : jamais ses sosies) ; h tant que le compte
// est bloqué (NULL dès son effacement) ; telephones (téléphones marqués chez Apple ou Google pour ce bannissement,
// D42-208). Aucune identité, aucune échéance : levé seulement à la main.
// bans_leves : bannissements levés dont des marques restent à effacer, et combien. Ni téléphone, ni compte, ni date.
// pseudos_liberes (anti-usurpation) : p_exact d'un pseudo libéré par un changement ou un compte effacé (par la
// personne ou après 13 mois sans usage, pas par un bannissement, D42-61), pris par personne, pas même son ancien
// titulaire, avant fin_jour (30 jours), puis effacée (Effacer). Aucun lien vers le compte.
// appareils : le téléphone du compte, un seul : empreinte e de sa clé publique (ECDSA P-256) ; coupe 1 : déconnecté
// depuis le site, il ne revient qu'avec un code ; mois d'ajout ; att_mois, mois de la dernière attestation de l'app
// (0 : jamais, D42-155) ; t_v, empreinte du jeton de sa dernière session, gardée après la fin de celle-ci pour
// pouvoir lui dire de tout effacer (NULL : « Se déconnecter » l'a déjà fait, ou l'ordre est donné) ; cred, la passkey
// de cette session (NULL : clé de récupération). Rien qui le décrive.
// attentes : le geste grave demandé depuis le site : sorte, échéance (à la minute), si la clé de récupération l'a
// demandé, passkey à retirer (cred) ; effacée dès qu'il est fait, refusé, annulé ou perdu.
// a_effacer : empreinte du jeton de session d'un téléphone déconnecté, qui doit tout effacer à son prochain contact ;
// supprime 1 : son compte est supprimé ; lots : lots de laissez-passer qu'il peut encore demander pour prévenir ses
// contacts (PrendreLot) ; 2 : effacé faute d'usage (ErrDisparu). Sans lien avec le compte, sans date ; effacée quand le téléphone l'a fait.
// comptes.cle : 1, clé de récupération à changer (geste demandé avec elle refusé) ; 2, renouvelée depuis le site avec
// une seule preuve. passkeys.seule : ajoutée depuis le site avec une seule preuve.
// bannis_passkeys : SHA-256 de l'identifiant (cred_e, 32) de chaque passkey du compte banni, refusée à l'inscription
// et à l'ajout, avec clé publique COSE, algorithme et drapeau BE (D42-61) : seule une signature vérifiée de cette
// passkey reçoit « banni » à la connexion ; effacées avec le bannissement.
var schemaComptes = `
CREATE TABLE comptes(
  h BLOB PRIMARY KEY CHECK(` + blobN("h", 16) + `),
  p_exact BLOB NOT NULL CHECK(` + blobN("p_exact", 32) + `),
  pseudo_jour INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("pseudo_jour") + `),
  pseudo_jour2 INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("pseudo_jour2") + `),
  pseudo_jour3 INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("pseudo_jour3") + `),
  v_r BLOB NOT NULL CHECK(` + blobN("v_r", 32) + `),
  env_r BLOB NOT NULL CHECK(` + blobN("env_r", 60) + `),
  gen_profil INTEGER NOT NULL CHECK(gen_profil >= 0),
  gen_prive INTEGER NOT NULL CHECK(gen_prive >= 0),
  cree_jour INTEGER NOT NULL CHECK(` + jourCheck("cree_jour") + `),
  vu_mois INTEGER NOT NULL CHECK(` + moisCheck("vu_mois") + `),
  cle INTEGER NOT NULL DEFAULT 0 CHECK(cle IN (0,1,2)),
  blob_profil BLOB NOT NULL CHECK(` + coffreCheck("blob_profil") + `),
  blob_prive BLOB NOT NULL CHECK(` + coffreCheck("blob_prive") + `));
CREATE UNIQUE INDEX comptes_p_exact ON comptes(p_exact);
CREATE INDEX comptes_vu_mois ON comptes(vu_mois);
CREATE UNIQUE INDEX comptes_v_r ON comptes(v_r);
CREATE TABLE passkeys(
  cred_id BLOB PRIMARY KEY CHECK(typeof(cred_id)='blob' AND length(cred_id) BETWEEN 1 AND 1023),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  cle_pub BLOB NOT NULL CHECK(typeof(cle_pub)='blob' AND length(cle_pub) BETWEEN 1 AND 1024),
  alg INTEGER NOT NULL CHECK(alg IN (-7,-8,-257)),
  be INTEGER NOT NULL CHECK(be IN (0,1)),
  etiquette BLOB CHECK(etiquette IS NULL OR (` + blobN("etiquette", 64) + `)),
  ajoutee_mois INTEGER NOT NULL CHECK(` + moisCheck("ajoutee_mois") + `),
  sign_count INTEGER NOT NULL DEFAULT 0 CHECK(typeof(sign_count)='integer' AND sign_count BETWEEN 0 AND 4294967295),
  seule INTEGER NOT NULL DEFAULT 0 CHECK(seule IN (0,1))) WITHOUT ROWID;
CREATE INDEX passkeys_h ON passkeys(h, be);
CREATE TABLE enveloppes(
  cred_id BLOB NOT NULL REFERENCES passkeys(cred_id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND 3),
  env BLOB NOT NULL CHECK(` + blobN("env", 60) + `),
  PRIMARY KEY(cred_id, n)) WITHOUT ROWID;
CREATE TABLE sessions(
  t_v BLOB PRIMARY KEY CHECK(` + blobN("t_v", 32) + `),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  cree_mois INTEGER NOT NULL CHECK(` + moisCheck("cree_mois") + `),
  expire_jour INTEGER NOT NULL CHECK(` + jourCheck("expire_jour") + `),
  persistante INTEGER NOT NULL CHECK(persistante IN (0,1)),
  cred BLOB CHECK(cred IS NULL OR (typeof(cred)='blob' AND length(cred) BETWEEN 1 AND 1023)),
  site INTEGER NOT NULL CHECK(site IN (0,1))) WITHOUT ROWID;
CREATE UNIQUE INDEX sessions_h ON sessions(h, site);
CREATE TABLE bannis(
  id BLOB PRIMARY KEY CHECK(` + blobN("id", 8) + `),
  debut_jour INTEGER NOT NULL CHECK(` + jourCheck("debut_jour") + `),
  motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 10),
  p_exact BLOB NOT NULL CHECK(` + blobN("p_exact", 32) + `),
  h BLOB REFERENCES comptes(h) ON DELETE SET NULL CHECK(h IS NULL OR (` + blobN("h", 16) + `)),
  telephones INTEGER NOT NULL DEFAULT 0 CHECK(telephones BETWEEN 0 AND 10)) WITHOUT ROWID;
CREATE INDEX bannis_p_exact ON bannis(p_exact);
CREATE UNIQUE INDEX bannis_h ON bannis(h);
CREATE TABLE bannis_passkeys(
  cred_e BLOB PRIMARY KEY CHECK(` + blobN("cred_e", 32) + `),
  id BLOB NOT NULL REFERENCES bannis(id) ON DELETE CASCADE,
  cle_pub BLOB NOT NULL CHECK(typeof(cle_pub)='blob' AND length(cle_pub) BETWEEN 1 AND 1024),
  alg INTEGER NOT NULL CHECK(alg IN (-7,-8,-257)),
  be INTEGER NOT NULL CHECK(be IN (0,1))) WITHOUT ROWID;
CREATE INDEX bannis_passkeys_id ON bannis_passkeys(id);
CREATE TABLE bans_leves(
  id BLOB PRIMARY KEY CHECK(` + blobN("id", 8) + `),
  reste INTEGER NOT NULL CHECK(reste BETWEEN 0 AND 10)) WITHOUT ROWID;
CREATE TABLE pseudos_liberes(
  p_exact BLOB PRIMARY KEY CHECK(` + blobN("p_exact", 32) + `),
  fin_jour INTEGER NOT NULL CHECK(` + jourCheck("fin_jour") + `)) WITHOUT ROWID;
CREATE TABLE appareils(
  h BLOB PRIMARY KEY REFERENCES comptes(h) ON DELETE CASCADE,
  e BLOB NOT NULL CHECK(` + blobN("e", 32) + `),
  coupe INTEGER NOT NULL CHECK(coupe IN (0,1)),
  ajoute_mois INTEGER NOT NULL CHECK(` + moisCheck("ajoute_mois") + `),
  att_mois INTEGER NOT NULL DEFAULT 0 CHECK(` + moisCheck("att_mois") + `),
  t_v BLOB CHECK(t_v IS NULL OR (` + blobN("t_v", 32) + `)),
  cred BLOB REFERENCES passkeys(cred_id) ON DELETE SET NULL) WITHOUT ROWID;
CREATE INDEX appareils_e ON appareils(e);
CREATE INDEX appareils_cred ON appareils(cred);
CREATE TABLE attentes(
  h BLOB PRIMARY KEY REFERENCES comptes(h) ON DELETE CASCADE,
  geste INTEGER NOT NULL CHECK(geste BETWEEN 1 AND 7),
  fin INTEGER NOT NULL CHECK(typeof(fin)='integer' AND fin >= 0 AND fin % 60 = 0),
  par_cle INTEGER NOT NULL CHECK(par_cle IN (0,1)),
  cred BLOB REFERENCES passkeys(cred_id) ON DELETE SET NULL) WITHOUT ROWID;
CREATE TABLE a_effacer(t_v BLOB PRIMARY KEY CHECK(` + blobN("t_v", 32) + `),
  supprime INTEGER NOT NULL CHECK(supprime IN (0,1)),
  lots INTEGER NOT NULL CHECK(lots BETWEEN 0 AND 6*supprime)) WITHOUT ROWID;
` + ddlAnnuaire

// ddlAnnuaire (accès par internal/annuaire) : dans comptes.db pour que l'entrée et les KeyPackages partent avec le
// compte (suppression, bannissement, purge des comptes inactifs : cascade) et que ChangerPseudo remette cle_recherche
// à NULL dans la même transaction.
// annuaire : id ; h (compte) de la première identité (id = h), NULL pour une identité ajoutée : rien n'écrit à quel
// compte elle appartient ni quelles sont ses sœurs (id au hasard ; WITHOUT ROWID : l'ordre des lignes ne dit pas
// l'ordre des créations) ; elle seule a p_exact (comme comptes), jetable et fin_jour (voir schemaPermis) ;
// cle_recherche (empreinte à clé du pseudo en minuscules ; NULL : introuvable par la recherche, ou pseudo changé
// depuis la dernière écriture) ; ik (clé d'identité Ed25519 du compte, publique) ; cle_demandes (clé publique X-Wing,
// 1 216), jour_cle (jour de création annoncé par l'appareil) et cert_cle (signature par ik du jour et de la clé, 64),
// vérifiés à l'écriture ; boite (identifiant de la boîte de demandes, 16) ; pseudo_affiche et canon (pseudo affiché,
// casse choisie, et le même en minuscules, pour les suggestions en tapant) : seules colonnes TEXT de comptes.db,
// remplies au niveau « trouvable » seulement (jamais sans clé de recherche), NULL au niveau « introuvable » et au
// changement de pseudo. Aucun autre pseudo en clair, ni entrée signée (rendue à l'appareil, jamais gardée), ni
// secret.
// kp : KeyPackages MLS publiés d'avance (opaques pour le serveur, bornés en taille), n de 0 à 19, exactement un « de
// dernier recours » (index unique partiel ; le « au moins un » est vérifié à l'écriture), effacés avec l'entrée.
// kp_pris : SHA-256 des KeyPackages ordinaires déjà donnés, gardé tant que l'appareil les repose (lot republié tel
// quel) pour ne jamais les redonner ; oublié au premier lot qui ne les contient plus, ou avec l'entrée.
// annuaire_cles : clé privée RSA (PKCS #1) des jetons anonymes de l'annuaire, par jour de Paris et par sorte (1
// recherche, 2 demande, 3 identité, 5 signalement ; 4 laissez-passer, par demi-heure ; 6 espace, gardée sept jours),
// effacée après le lendemain ; jamais sauvegardée (deploy/sauvegarder.sh la retire de la copie). annuaire_depenses :
// SHA-256 des jetons dépensés, avec le jour, gardés deux jours.
// annuaire_liens (D42-264, D42-282) : SHA-256 du jeton de chaque lien d'invitation pas encore ouvert, son bloc scellé
// (TailleBlocLien octets, que le serveur ne sait pas ouvrir) et son échéance à l'heure ronde ; effacé dès qu'il a
// servi. Ni qui l'a reçu, ni qui l'a ouvert.
// demandes : demandes de contact scellées déposées dans la boîte d'une entrée (boite), gardées telles quelles
// (TailleDemande octets) avec un numéro aléatoire (n, moins de 2^53 : entier exact en JSON ; unicité due au hasard,
// la clé ne l'impose pas) et le jour du dépôt ; DemandesParBoite au plus par boîte ; effacées par l'appareil, à
// DemandesJours jours (Effacer) ou avec l'entrée, et suivent la boîte quand l'entrée en change (cascade). Ni
// expéditeur, ni heure, ni s_boite. Clé (boite, jour, n) : le relevé lit sans tri ; index demandes_jour pour la purge
// ; jour avant le blob pour ne pas lire les 16 Kio des dépôts écartés.
var ddlAnnuaire = `CREATE TABLE annuaire(
  id BLOB PRIMARY KEY CHECK(` + blobN("id", 16) + `),
  h BLOB REFERENCES comptes(h) ON DELETE CASCADE CHECK(h IS NULL OR h = id),
  p_exact BLOB CHECK(p_exact IS NULL OR (` + blobN("p_exact", 32) + `)),
  jetable INTEGER CHECK(jetable IS NULL OR jetable IN (0,1)),
  fin_jour INTEGER CHECK(fin_jour IS NULL OR (` + jourCheck("fin_jour") + `)),
  cle_recherche BLOB CHECK(cle_recherche IS NULL OR (` + blobN("cle_recherche", 32) + `)),
  ik BLOB NOT NULL CHECK(` + blobN("ik", 32) + `),
  cle_demandes BLOB NOT NULL CHECK(` + blobN("cle_demandes", 1216) + `),
  cert_cle BLOB NOT NULL CHECK(` + blobN("cert_cle", 64) + `),
  boite BLOB NOT NULL CHECK(` + blobN("boite", 16) + `),
  jour_cle INTEGER NOT NULL CHECK(` + jourCheck("jour_cle") + `),
  pseudo_affiche TEXT CHECK(pseudo_affiche IS NULL OR (typeof(pseudo_affiche)='text' AND length(CAST(pseudo_affiche AS BLOB)) BETWEEN 3 AND 24)),
  canon TEXT CHECK(canon IS NULL OR (typeof(canon)='text' AND length(CAST(canon AS BLOB)) BETWEEN 3 AND 24)),
  CHECK((pseudo_affiche IS NULL) = (canon IS NULL) AND (pseudo_affiche IS NULL OR cle_recherche IS NOT NULL)),
  CHECK((h IS NULL) = (p_exact IS NOT NULL)
    AND (h IS NULL) = (jetable IS NOT NULL) AND (h IS NULL) = (fin_jour IS NOT NULL))) WITHOUT ROWID;
CREATE UNIQUE INDEX annuaire_h ON annuaire(h);
CREATE UNIQUE INDEX annuaire_p_exact ON annuaire(p_exact);
CREATE INDEX annuaire_fin ON annuaire(fin_jour) WHERE fin_jour IS NOT NULL;
CREATE INDEX annuaire_jour_cle ON annuaire(jour_cle) WHERE canon IS NOT NULL;
CREATE UNIQUE INDEX annuaire_cle_recherche ON annuaire(cle_recherche);
CREATE INDEX annuaire_canon ON annuaire(canon);
CREATE INDEX annuaire_suggestions ON annuaire(substr(canon, 1, 3), length(pseudo_affiche), lower(pseudo_affiche), canon, pseudo_affiche)
  WHERE canon IS NOT NULL;
CREATE UNIQUE INDEX annuaire_boite ON annuaire(boite);
CREATE UNIQUE INDEX annuaire_ik ON annuaire(ik);
CREATE TABLE kp(
  id BLOB NOT NULL REFERENCES annuaire(id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND ` + fmt.Sprint(KPMax-1) + `),
  kp BLOB NOT NULL CHECK(typeof(kp)='blob' AND length(kp) BETWEEN ` + fmt.Sprint(KPTailleMin) + ` AND ` + fmt.Sprint(KPTailleMax) + `),
  dernier_recours INTEGER NOT NULL CHECK(dernier_recours IN (0,1)),
  PRIMARY KEY(id, n)) WITHOUT ROWID;
CREATE UNIQUE INDEX kp_dernier_recours ON kp(id) WHERE dernier_recours=1;
CREATE TABLE kp_pris(
  id BLOB NOT NULL REFERENCES annuaire(id) ON DELETE CASCADE,
  e BLOB NOT NULL CHECK(` + blobN("e", 32) + `),
  PRIMARY KEY(id, e)) WITHOUT ROWID;
CREATE TABLE annuaire_cles(
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0 AND jour % iif(sorte=4, 1800, 86400) = 0),
  sorte INTEGER NOT NULL CHECK(sorte IN (1,2,3,4,5)),
  sk BLOB NOT NULL CHECK(typeof(sk)='blob' AND length(sk) BETWEEN 1 AND 2048),
  PRIMARY KEY(jour, sorte)) WITHOUT ROWID;
CREATE TABLE annuaire_depenses(
  h BLOB PRIMARY KEY CHECK(` + blobN("h", 32) + `),
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `)) WITHOUT ROWID;
CREATE INDEX annuaire_depenses_jour ON annuaire_depenses(jour);
CREATE TABLE annuaire_liens(
  boite BLOB NOT NULL REFERENCES annuaire(boite) ON DELETE CASCADE ON UPDATE CASCADE,
  e BLOB PRIMARY KEY CHECK(` + blobN("e", 32) + `),
  bloc BLOB NOT NULL CHECK(` + blobN("bloc", TailleBlocLien) + `),
  fin INTEGER NOT NULL CHECK(typeof(fin)='integer' AND fin >= 0 AND fin % 3600 = 0)) WITHOUT ROWID;
CREATE INDEX annuaire_liens_boite ON annuaire_liens(boite);
CREATE INDEX annuaire_liens_fin ON annuaire_liens(fin);
CREATE TABLE demandes(
  boite BLOB NOT NULL REFERENCES annuaire(boite) ON DELETE CASCADE ON UPDATE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND ` + fmt.Sprint(int64(1)<<53-1) + `),
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `),
  blob BLOB NOT NULL CHECK(` + blobN("blob", TailleDemande) + `),
  PRIMARY KEY(boite, jour, n)) WITHOUT ROWID;
CREATE INDEX demandes_jour ON demandes(jour);
` + ddlBlocages

// ddlBlocages (D42-208 ; accès par internal/annuaire) : id est celui de l'identité visée (annuaire.id, ou comptes.h
// pour la première) ; les déclencheurs effacent tout avec elle.
// blocages : une ligne par blocage ou alerte (niveau 0) ; rang (ordre pour cette identité), fin (à l'heure ronde),
// etat (0 en cours ou fini, 1 à décider, 2 levé, 3 gardé, 4 banni), conteste (0 non, 1 attend, 2 répondu).
// contestations : texte chiffré vers la clé du propriétaire, que le serveur ne sait pas ouvrir ; à part pour que les
// sauvegardes ne l'emportent pas, comme signalements.
// signalements : lien (empreinte à clé de la personne qui signale et de l'identité visée : un seul par couple),
// auteur (empreinte à clé de son compte, pour la limite de 30 jours ; NULL : ne compte pas), blocage (celui qu'il a
// déclenché), photos (numéro aléatoire de leur fichier ; recues : un bit par photo arrivée). Ni qui a signalé, ni
// l'attestation, ni l'heure.
var ddlBlocages = `CREATE TABLE blocages(
  n INTEGER PRIMARY KEY CHECK(n BETWEEN 0 AND ` + fmt.Sprint(int64(1)<<53-1) + `),
  id BLOB NOT NULL CHECK(` + blobN("id", 16) + `),
  rang INTEGER NOT NULL CHECK(rang >= 1),
  niveau INTEGER NOT NULL CHECK(niveau BETWEEN 0 AND 4),
  motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 6),
  debut_jour INTEGER NOT NULL CHECK(` + jourCheck("debut_jour") + `),
  fin INTEGER NOT NULL CHECK(typeof(fin)='integer' AND fin >= 0 AND fin % 3600 = 0),
  etat INTEGER NOT NULL CHECK(etat BETWEEN 0 AND 4),
  conteste INTEGER NOT NULL DEFAULT 0 CHECK(conteste BETWEEN 0 AND 2),
  decide_jour INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("decide_jour") + `));
CREATE UNIQUE INDEX blocages_id ON blocages(id, rang);
CREATE INDEX blocages_ouverts ON blocages(n) WHERE etat=1 OR conteste=1;
CREATE INDEX blocages_fin ON blocages(fin);
CREATE TABLE contestations(
  n INTEGER PRIMARY KEY REFERENCES blocages(n) ON DELETE CASCADE,
  texte BLOB NOT NULL CHECK(` + blobN("texte", TailleTexte) + `));
CREATE TABLE signalements(
  lien BLOB PRIMARY KEY CHECK(` + blobN("lien", 32) + `),
  id BLOB NOT NULL CHECK(` + blobN("id", 16) + `),
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `),
  motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 6),
  auteur BLOB CHECK(auteur IS NULL OR (` + blobN("auteur", 32) + `)),
  blocage INTEGER REFERENCES blocages(n) ON DELETE CASCADE,
  texte BLOB NOT NULL CHECK(` + blobN("texte", TailleTexte) + `),
  photos BLOB CHECK(photos IS NULL OR (` + blobN("photos", 16) + `)),
  nb_photos INTEGER NOT NULL DEFAULT 0 CHECK(nb_photos BETWEEN 0 AND 3),
  recues INTEGER NOT NULL DEFAULT 0 CHECK(recues BETWEEN 0 AND 7));
CREATE UNIQUE INDEX signalements_photos ON signalements(photos) WHERE photos IS NOT NULL;
CREATE INDEX signalements_id ON signalements(id, blocage, jour);
CREATE INDEX signalements_auteur ON signalements(auteur, jour) WHERE auteur IS NOT NULL;
CREATE INDEX signalements_blocage ON signalements(blocage);
CREATE INDEX signalements_jour ON signalements(jour);
CREATE TRIGGER blocages_compte AFTER DELETE ON comptes BEGIN
  DELETE FROM signalements WHERE id=OLD.h;
  DELETE FROM blocages WHERE id=OLD.h;
END;
CREATE TRIGGER blocages_identite AFTER DELETE ON annuaire WHEN OLD.h IS NULL BEGIN
  DELETE FROM signalements WHERE id=OLD.id;
  DELETE FROM blocages WHERE id=OLD.id;
END;
` + ddlMoments

// ddlMoments (D42-292 ; accès par internal/annuaire).
// moments : fin (heures depuis 1970 UTC ; 0 : supprimé par l'auteur), masque (segments reçus ; NULL : complet), etat
// (0 visible, 1 masqué, 2 laissé en ligne, 3 retiré), dossier (attend le propriétaire), conteste (0 non, 1 attend, 2
// répondu), texte (contestation scellée).
// signalements_moments : lien (empreinte à clé de la personne et du Moment), compte (il compte pour le seuil). Jamais
// sauvegardées.
var ddlMoments = `CREATE TABLE moments(
  m BLOB PRIMARY KEY CHECK(` + blobN("m", 16) + `),
  id BLOB NOT NULL REFERENCES annuaire(id) ON DELETE CASCADE,
  sorte INTEGER NOT NULL CHECK(sorte IN (1,2)),
  morceaux INTEGER NOT NULL CHECK(morceaux BETWEEN 1 AND 800),
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0),
  empreinte BLOB NOT NULL CHECK(` + blobN("empreinte", 32) + `),
  sig BLOB NOT NULL CHECK(` + blobN("sig", 64) + `),
  fin INTEGER NOT NULL CHECK(typeof(fin)='integer' AND fin >= 0),
  masque BLOB CHECK(masque IS NULL OR (typeof(masque)='blob' AND length(masque) BETWEEN 1 AND 2)),
  etat INTEGER NOT NULL DEFAULT 0 CHECK(etat BETWEEN 0 AND 3),
  dossier INTEGER NOT NULL DEFAULT 0 CHECK(dossier IN (0,1)),
  motif INTEGER NOT NULL DEFAULT 0 CHECK(motif BETWEEN 0 AND 6),
  conteste INTEGER NOT NULL DEFAULT 0 CHECK(conteste BETWEEN 0 AND 2),
  decide_jour INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("decide_jour") + `),
  texte BLOB CHECK(texte IS NULL OR (` + blobN("texte", TailleTexte) + `))) WITHOUT ROWID;
CREATE INDEX moments_id ON moments(id, fin);
CREATE INDEX moments_fin ON moments(fin);
CREATE INDEX moments_dossiers ON moments(m) WHERE dossier=1;
CREATE TABLE signalements_moments(
  lien BLOB PRIMARY KEY CHECK(` + blobN("lien", 32) + `),
  m BLOB NOT NULL REFERENCES moments(m) ON DELETE CASCADE,
  motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 6),
  compte INTEGER NOT NULL CHECK(compte IN (0,1))) WITHOUT ROWID;
CREATE INDEX signalements_moments_m ON signalements_moments(m)`

// TailleTexte : texte scellé d'un signalement ou d'une contestation, toujours cette taille.
const TailleTexte = 16384

// TailleReponse : réponse scellée d'un dossier (lecture.TailleReponse).
const TailleReponse = 8192

// KeyPackages de l'annuaire : au plus KPMax par compte ; un KeyPackage MLS de la suite 0x0011 fait 2 780 octets (au
// moins les deux clés X-Wing de 1 216 octets) et au plus 4 Kio. Le serveur ne lit pas MLS : seulement ces bornes.
const (
	KPMax       = 20
	KPTailleMin = 2 * 1216
	KPTailleMax = 4096
)

// Boîte de demandes : demande scellée de TailleDemande octets pile (TAILLE_DEMANDE du moteur), DemandesParBoite au
// plus par boîte (3,1 Mio au plus, pour ne pas remplir le disque), gardée DemandesJours jours.
const (
	TailleDemande    = 16384
	DemandesParBoite = 200
	DemandesJours    = 30
	// TailleBlocLien : IK, boîte de demandes et tirage, scellés (TAILLE_BLOC_LIEN d'engine/salon/src/demande.rs).
	TailleBlocLien = 80
)

func blobN(col string, n int) string {
	return fmt.Sprintf("typeof(%s)='blob' AND length(%s)=%d", col, col, n)
}

func jourCheck(col string) string {
	return fmt.Sprintf("typeof(%s)='integer' AND %s >= 0 AND %s %% 86400 = 0", col, col, col)
}

// moisCheck : premier du mois, minuit UTC (fonctions de date sans « now » : déterministes).
func moisCheck(col string) string {
	return fmt.Sprintf("typeof(%s)='integer' AND %s >= 0 AND strftime('%%d %%H:%%M:%%S', %s, 'unixepoch') = '01 00:00:00'",
		col, col, col)
}

// coffreCheck : « SHH-ACCT1 » ou « SHH-PROF1 » (9) ‖ gen (8) ‖ nonce (12) ‖ chiffré du clair
// bourré au palier ‖ étiquette (16) : palier + 45 octets (engine/vectors/compte-v3.json).
func coffreCheck(col string) string {
	return fmt.Sprintf("typeof(%s)='blob' AND length(%s) IN (%d,%d,%d,%d)", col, col,
		4096+45, 16384+45, 65536+45, 262144+45)
}

// VersionBase : PRAGMA user_version de comptes.db. Toute nouvelle version ajoute son étape à OuvrirBase et monte ce
// numéro (lu par deploy/integrite.sh). 25 : annuaire.prolongee ; 26 : clés des jetons d'espace ;
// 27 : sessions sans persistante ; 28 : un seul jour de changement de pseudo ; 29 : motifs 7 et 8 d'un Moment ;
// 30 : permis d'identité ; 31 : compte effacé faute d'usage ; 32 : dossiers « Nous contacter », captures, vues d'un Moment.
const VersionBase = 32

// schemaProlongee : prolongations d'une identité jetable (annuaire.ProlongationsMax au plus) ; mois de création de chaque
// identité, depuis janvier 1970 (0 : inconnu), attesté par annuaire.Age.
const schemaProlongee = `ALTER TABLE annuaire ADD COLUMN prolongee INTEGER NOT NULL DEFAULT 0 CHECK(prolongee IN (0, 1))
;ALTER TABLE annuaire ADD COLUMN mois INTEGER NOT NULL DEFAULT 0 CHECK(typeof(mois)='integer' AND mois >= 0)`

// schemaEspace : annuaire_cles accepte la sorte 6 ; SQLite ne sait pas changer un CHECK en place.
const schemaEspace = `CREATE TABLE cles_neuves(
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0 AND jour % iif(sorte=4, 1800, 86400) = 0),
  sorte INTEGER NOT NULL CHECK(sorte IN (1,2,3,4,5,6)),
  sk BLOB NOT NULL CHECK(typeof(sk)='blob' AND length(sk) BETWEEN 1 AND 2048),
  PRIMARY KEY(jour, sorte)) WITHOUT ROWID;
INSERT INTO cles_neuves SELECT * FROM annuaire_cles;
DROP TABLE annuaire_cles;
ALTER TABLE cles_neuves RENAME TO annuaire_cles`

// schemaSessions : toute session est gardée. Celles de 2 h sans usage sont fermées : les garder les aurait allongées.
const schemaSessions = `DELETE FROM sessions WHERE persistante=0;
ALTER TABLE sessions DROP COLUMN persistante`

// schemaPseudo : la règle (pseudoAttente) ne lit que le dernier changement de pseudo ; les deux jours d'avant s'effacent.
const schemaPseudo = `ALTER TABLE comptes DROP COLUMN pseudo_jour2;
ALTER TABLE comptes DROP COLUMN pseudo_jour3`

// schemaMotifs : motifs 7 et 8 d'un Moment ; SQLite ne sait pas changer un CHECK en place. La table fille suit la sienne
// quand elle change de nom, et s'efface avant elle.
var schemaMotifs = `DROP INDEX moments_id;
DROP INDEX moments_fin;
DROP INDEX moments_dossiers;
DROP INDEX signalements_moments_m;
ALTER TABLE moments RENAME TO moments_avant;
ALTER TABLE signalements_moments RENAME TO signalements_avant;
` + strings.NewReplacer("motif BETWEEN 0 AND 6", "motif BETWEEN 0 AND 8", "motif BETWEEN 1 AND 6", "motif BETWEEN 1 AND 8").Replace(ddlMoments) + `;
INSERT INTO moments SELECT * FROM moments_avant;
INSERT INTO signalements_moments SELECT * FROM signalements_avant;
DROP TABLE signalements_avant;
DROP TABLE moments_avant`

// schemaDisparu : a_effacer.supprime 2 : compte effacé faute d'usage. Seule preuve que ce téléphone en ait.
var schemaDisparu = `CREATE TABLE a_effacer_neuve(t_v BLOB PRIMARY KEY CHECK(` + blobN("t_v", 32) + `),
  supprime INTEGER NOT NULL CHECK(supprime IN (0,1,2)),
  lots INTEGER NOT NULL CHECK(lots BETWEEN 0 AND 6*(supprime=1))) WITHOUT ROWID;
INSERT INTO a_effacer_neuve SELECT * FROM a_effacer;
DROP TABLE a_effacer;
ALTER TABLE a_effacer_neuve RENAME TO a_effacer`

// schemaDossiers (conception docs/conception/specs/2027-01-02-nous-contacter-design.md). dossiers : jour du dernier mouvement ;
// etat : annuaire.DossierAttend et suivants. messages_dossier : copie : notre réponse, scellée pour nous ; absente : la
// personne écrit. captures : une par message ou par Moment contesté. moments.vues : lectures, jamais de qui.
var schemaDossiers = `CREATE TABLE dossiers(
  h BLOB PRIMARY KEY CHECK(` + blobN("h", 16) + `) REFERENCES comptes(h) ON DELETE CASCADE,
  numero BLOB NOT NULL CHECK(` + blobN("numero", 5) + `),
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `),
  etat INTEGER NOT NULL DEFAULT 0 CHECK(etat BETWEEN 0 AND 2)) WITHOUT ROWID;
CREATE UNIQUE INDEX dossiers_numero ON dossiers(numero);
CREATE INDEX dossiers_etat ON dossiers(etat, jour);
CREATE TABLE messages_dossier(
  n INTEGER PRIMARY KEY,
  h BLOB NOT NULL REFERENCES dossiers(h) ON DELETE CASCADE,
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `),
  scelle BLOB NOT NULL CHECK(typeof(scelle)='blob' AND length(scelle)=iif(copie IS NULL, ` + fmt.Sprint(TailleTexte) + `, ` + fmt.Sprint(TailleReponse) + `)),
  copie BLOB CHECK(copie IS NULL OR (` + blobN("copie", TailleReponse) + `)));
CREATE INDEX messages_dossier_h ON messages_dossier(h);
CREATE TABLE captures(
  p BLOB PRIMARY KEY CHECK(` + blobN("p", 16) + `),
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `),
  recue INTEGER NOT NULL DEFAULT 0 CHECK(recue IN (0,1)),
  message INTEGER REFERENCES messages_dossier(n) ON DELETE CASCADE,
  moment BLOB REFERENCES moments(m) ON DELETE CASCADE,
  CHECK((message IS NULL) <> (moment IS NULL))) WITHOUT ROWID;
CREATE UNIQUE INDEX captures_message ON captures(message) WHERE message IS NOT NULL;
CREATE UNIQUE INDEX captures_moment ON captures(moment) WHERE moment IS NOT NULL;
ALTER TABLE moments ADD COLUMN vues INTEGER NOT NULL DEFAULT 0 CHECK(typeof(vues)='integer' AND vues >= 0)`

// JoursExercice : durée d'un exercice des permis d'identité, compté en jours UTC depuis 1970 (annuaire/permis.go).
const JoursExercice = 28

// schemaPermis (conception docs/conception/specs/2027-01-02-permis-identites-design.md).
// annuaire : exercice (dernier payé), efface_jour (la ligne est effacée) ; fin_jour (elle est refusée) : le premier des
// deux, exercice payé ou vie finie. Les identités déjà là ont l'exercice en cours.
// comptes : permis (dernier exercice demandé), permis_demandes et permis_avant (empreintes des demandes en blanc de cet
// exercice et du précédent). permis_rendus : permis d'une identité partie, rendus à qui tient sa boîte ; demande :
// empreinte de celle qui a été signée.
var schemaPermis = `ALTER TABLE annuaire ADD COLUMN exercice INTEGER NOT NULL DEFAULT 0 CHECK(typeof(exercice)='integer' AND exercice >= 0);
ALTER TABLE annuaire ADD COLUMN efface_jour INTEGER CHECK(efface_jour IS NULL OR (` + jourCheck("efface_jour") + `));
UPDATE annuaire SET efface_jour=fin_jour, exercice=unixepoch() / ` + fmt.Sprint(JoursExercice*jourS) + ` WHERE h IS NULL;
UPDATE annuaire SET fin_jour=min(efface_jour, (exercice + 1) * ` + fmt.Sprint(JoursExercice*jourS) + `) WHERE h IS NULL;
CREATE INDEX annuaire_efface ON annuaire(efface_jour) WHERE efface_jour IS NOT NULL;
DROP INDEX annuaire_fin;
CREATE INDEX annuaire_fin ON annuaire(fin_jour) WHERE fin_jour IS NOT NULL AND canon IS NOT NULL;
ALTER TABLE comptes ADD COLUMN permis INTEGER NOT NULL DEFAULT 0 CHECK(typeof(permis)='integer' AND permis >= 0);
ALTER TABLE comptes ADD COLUMN permis_demandes BLOB CHECK(permis_demandes IS NULL OR (` + blobN("permis_demandes", 32) + `));
ALTER TABLE comptes ADD COLUMN permis_avant BLOB CHECK(permis_avant IS NULL OR (` + blobN("permis_avant", 32) + `));
CREATE TABLE permis_rendus(
  boite BLOB NOT NULL CHECK(` + blobN("boite", 16) + `),
  exercice INTEGER NOT NULL CHECK(typeof(exercice)='integer' AND exercice >= 0),
  jetable INTEGER NOT NULL CHECK(jetable IN (0,1)),
  demande BLOB CHECK(demande IS NULL OR (` + blobN("demande", 32) + `)),
  PRIMARY KEY(boite, exercice)) WITHOUT ROWID;
CREATE TABLE cles_neuves(
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0 AND jour % iif(sorte=4, 1800, 86400) = 0),
  sorte INTEGER NOT NULL CHECK(sorte BETWEEN 1 AND 8),
  sk BLOB NOT NULL CHECK(typeof(sk)='blob' AND length(sk) BETWEEN 1 AND 2048),
  PRIMARY KEY(jour, sorte)) WITHOUT ROWID;
INSERT INTO cles_neuves SELECT * FROM annuaire_cles;
DROP TABLE annuaire_cles;
ALTER TABLE cles_neuves RENAME TO annuaire_cles`

// ErrBaseVersion : comptes.db d'une autre version, pas touchée ; message fixe, sans chemin.
var ErrBaseVersion = errors.New("comptes.db créée par une autre version de Shhgone : refus d'ouvrir " +
	"(réinstaller cette version ; ne jamais effacer cette base, elle garde les comptes)")

// schemas : schéma de départ (version 24), puis une étape par version.
var schemas = []string{schemaComptes, schemaProlongee, schemaEspace, schemaSessions, schemaPseudo, schemaMotifs, schemaPermis, schemaDisparu, schemaDossiers}

// OuvrirBase ouvre (ou crée) comptes.db (store.Ouvrir).
func OuvrirBase(chemin string) (*sql.DB, error) {
	db, err := store.Ouvrir(chemin, VersionBase, schemas...)
	if errors.Is(err, store.ErrVersion) {
		return nil, ErrBaseVersion
	}
	if err != nil {
		return nil, fmt.Errorf("comptes.db : %w", err)
	}
	return db, nil
}
