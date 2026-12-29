package compte

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Schéma de comptes.db, version 3 (conception du compte par passkey §6.3 ; règles de la
// conception du compte §8.2 : mêmes PRAGMA que shares.db, WITHOUT ROWID, 0600). Seulement des
// BLOB et des INTEGER (sauf le pseudo des comptes « trouvables » de l'annuaire, ddlAnnuaire) ; longueurs exactes ; dates au jour (minuit UTC, multiple de 86 400) ou
// au mois (premier du mois, minuit UTC), jamais d'heure. Cette base survit aux redémarrages et
// est sauvegardée (§21.13), contrairement à shares.db.
//
// comptes : h (16, tiré par le serveur, user.id de WebAuthn) ; p_empreinte (empreinte à clé du
// pseudo) ; pseudo_jour, pseudo_jour2, pseudo_jour3 (jours des 3 derniers changements de pseudo
// comptés, le plus récent d'abord ; 0 = aucun ; schéma 10) ;
// v_r (SHA-256 de A_r, index unique : la clé de récupération seule retrouve le compte) ; env_r
// (K_compte enveloppée par la clé de récupération, 60) ; coffres de profil et privé au palier
// exact (4, 16, 64 ou 256 Kio + 45 octets) avec leur gen ; cree_jour (jour de l'inscription :
// fenêtre de correction du pseudo, « Membre depuis », export, inscrits du jour) ; plus
// d'ancienneté (compte_des retirée au schéma 11) ; p_exact (empreinte à
// clé du pseudo exact, D42-61, gardée pour le bannissement). Aucune adresse, aucun
// mot de passe, aucun TOTP, aucun séquestre.
// passkeys : cred_id (1 à 1 023) ; h ; clé publique COSE (≤ 1 024) ; algorithme (−7, −8,
// −257) ; be (passkey synchronisable) ; etiquette (libellé chiffré par l'appareil, 64, ou
// rien) ; mois d'ajout. sign_count : dernier compteur de signatures. Jamais d'AAGUID, de transports,
// d'attestation, de BS ni de date d'usage.
// enveloppes : K_compte enveloppée par une sortie PRF de la passkey cred_id (60), au plus 4 par
// passkey (n de 0 à 3) : une même passkey peut rendre des sorties différentes selon le chemin
// (local, QR) ou la version (iCloud, 1Password) ; chaque sortie observée a son enveloppe
// (« enveloppes multiples »). Ni date, ni ordre d'usage ; effacées
// avec la passkey, jamais une à une.
// sessions : t_v (SHA-256 du jeton) ; sid (identifiant montré) ; h (effacées avec le compte) ;
// etiquette (nom d'appareil chiffré par le client, 64) ; mois d'ajout ; jour d'échéance ;
// par_recup (session ouverte par la clé de récupération).
// bannis (D42-60, D42-167 ; la ligne survit au compte banni) : id
// (8, montré au fondateur) ; jour du bannissement ; motif (catégorie 1 à 10, §21.10.1) ; salons
// fermés ; p_exact (empreinte à clé du pseudo exact du compte, casse comprise, D42-61 : ce pseudo
// exact reste indisponible, jamais ses sosies ; NULL si le compte n'en avait pas) ; h du compte tant
// qu'il est bloqué (NULL dès son effacement). Ni empreinte de la forme canonique, ni identité ;
// aucune échéance : levé seulement à la main.
// comptes_pass (D42-61, décision du propriétaire) : empreinte Q d'un pass payé (la même que dans
// paiements.db : SHA-256 de « shhdrop/v2/pass » ‖ 0x00 ‖ P) → compte qui le détient, rattachée
// par l'appareil connecté ; le pass est révoqué à l'effacement d'un banni et à la suppression par la
// personne, puis le lien part avec le compte. Ni montant, ni date, ni identité.
// pseudos_liberes (schéma 13, conception de la messagerie §6, anti-usurpation) : empreinte de la
// forme canonique d'un pseudo libéré par un changement de pseudo ou un compte effacé (par la
// personne ou après 13 mois sans usage ; pas par un bannissement, D42-61), pris par personne,
// pas même son ancien titulaire, avant fin_jour (30 jours) ; effacée ensuite (Effacer). Ni h ni
// autre lien vers le compte.
// appareils (schéma 15, D42-119, conception du compte par passkey §3.7) : clés publiques
// d'appareil (ECDSA P-256, 65) d'un compte, par leur empreinte e ; refuse 0 : appareil connu
// (AppareilsMax), 1 : refusé (RefusesMax) ; mois d'ajout. Rien qui décrive l'appareil.
// demandes_appareil (schéma 15) : la demande d'un nouvel appareil, une par compte : sa clé ;
// t_v (SHA-256 du jeton d'attente) ; sorte (0 passkey, 1 clé de récupération) ; cred_id de la
// passkey (sorte 0) ; options de la session à ouvrir ; fin_jour (entrée sans réponse) ; accepte.
// comptes.refus_fin (schéma 15) : pas de nouvelle demande avant ce jour (0 : aucun refus récent).
// bannis_passkeys : SHA-256 de l'identifiant de chaque passkey du compte banni (cred_e, 32),
// refusée ensuite à l'inscription et à l'ajout, avec sa clé publique COSE, son algorithme et son
// drapeau BE (D42-61) : seule une signature vérifiée de cette passkey reçoit « banni » à la
// connexion (NULL pour les lignes venues du schéma 8, sans clé : jamais « banni ») ; effacées
// avec le bannissement.
var schemaComptes = `
CREATE TABLE IF NOT EXISTS comptes(
  h BLOB PRIMARY KEY CHECK(` + blobN("h", 16) + `),
  p_empreinte BLOB NOT NULL CHECK(` + blobN("p_empreinte", 32) + `),
  pseudo_jour INTEGER NOT NULL CHECK(` + jourCheck("pseudo_jour") + `),
  v_r BLOB NOT NULL CHECK(` + blobN("v_r", 32) + `),
  env_r BLOB NOT NULL CHECK(` + blobN("env_r", 60) + `),
  blob_profil BLOB NOT NULL CHECK(` + coffreCheck("blob_profil") + `),
  gen_profil INTEGER NOT NULL CHECK(gen_profil >= 0),
  blob_prive BLOB NOT NULL CHECK(` + coffreCheck("blob_prive") + `),
  gen_prive INTEGER NOT NULL CHECK(gen_prive >= 0),
  cree_jour INTEGER NOT NULL CHECK(` + jourCheck("cree_jour") + `),
  vu_mois INTEGER NOT NULL CHECK(` + moisCheck("vu_mois") + `),
  ` + colonnePExact + `,
  ` + colonnePseudoJour2 + `,
  ` + colonnePseudoJour3 + `,
  ` + colonneRefusFin + `) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS comptes_p_empreinte ON comptes(p_empreinte);
CREATE UNIQUE INDEX IF NOT EXISTS comptes_v_r ON comptes(v_r);
CREATE TABLE IF NOT EXISTS passkeys(
  cred_id BLOB PRIMARY KEY CHECK(typeof(cred_id)='blob' AND length(cred_id) BETWEEN 1 AND 1023),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  cle_pub BLOB NOT NULL CHECK(typeof(cle_pub)='blob' AND length(cle_pub) BETWEEN 1 AND 1024),
  alg INTEGER NOT NULL CHECK(alg IN (-7,-8,-257)),
  be INTEGER NOT NULL CHECK(be IN (0,1)),
  etiquette BLOB CHECK(etiquette IS NULL OR (` + blobN("etiquette", 64) + `)),
  ajoutee_mois INTEGER NOT NULL CHECK(` + moisCheck("ajoutee_mois") + `),
  sign_count INTEGER NOT NULL DEFAULT 0 CHECK(` + signCountCheck + `)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS passkeys_h ON passkeys(h);
CREATE TABLE IF NOT EXISTS enveloppes(
  cred_id BLOB NOT NULL REFERENCES passkeys(cred_id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND 3),
  env BLOB NOT NULL CHECK(` + blobN("env", 60) + `),
  PRIMARY KEY(cred_id, n)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sessions(
  t_v BLOB PRIMARY KEY CHECK(` + blobN("t_v", 32) + `),
  sid BLOB NOT NULL CHECK(` + blobN("sid", 16) + `),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  etiquette BLOB CHECK(etiquette IS NULL OR (` + blobN("etiquette", 64) + `)),
  cree_mois INTEGER NOT NULL CHECK(` + moisCheck("cree_mois") + `),
  expire_jour INTEGER NOT NULL CHECK(` + jourCheck("expire_jour") + `),
  persistante INTEGER NOT NULL CHECK(persistante IN (0,1)),
  par_recup INTEGER NOT NULL CHECK(par_recup IN (0,1)),
  cred BLOB CHECK(` + credSessionCheck + `), ` + colonneSessionE + `) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS sessions_sid ON sessions(sid);
CREATE INDEX IF NOT EXISTS sessions_h ON sessions(h);
` + ddlBannis + `;
` + ddlBannisPExact + `;
` + ddlBannisH + `;
` + ddlBannisPasskeys + `;
` + ddlBannisPasskeysID + `;
` + ddlBansLeves + `;
CREATE TABLE IF NOT EXISTS comptes_pass(
  q BLOB PRIMARY KEY CHECK(` + blobN("q", 32) + `),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS comptes_pass_h ON comptes_pass(h);
CREATE TABLE IF NOT EXISTS pseudos_liberes(
  p_empreinte BLOB PRIMARY KEY CHECK(` + blobN("p_empreinte", 32) + `),
  fin_jour INTEGER NOT NULL CHECK(` + jourCheck("fin_jour") + `)) WITHOUT ROWID;
` + ddlAppareils + ddlAnnuaire

// ddlAnnuaire (schéma 12, messagerie étape 1 ; conception de la messagerie §6 ; accès par
// internal/annuaire) : dans comptes.db pour que l'entrée et les KeyPackages partent avec le compte
// (suppression, bannissement, purge des comptes inactifs : cascade) et que le changement de
// pseudo remette cle_recherche à NULL dans la même transaction (ChangerPseudo).
// annuaire : id ; h (compte) de la première identité, id = h, NULL pour une identité ajoutée : rien
// n'écrit à quel compte elle appartient, ni ses sœurs (id au hasard ; WITHOUT ROWID : l'ordre des
// lignes ne dit pas l'ordre des créations) ; elle seule a p_exact (comme comptes),
// jetable et fin_jour (effacée ce jour-là : Effacer) ; cle_recherche (empreinte à clé du pseudo en minuscules, avec « # » et le code à
// 4 chiffres au niveau « avec code » ; NULL : introuvable par la recherche, ou pseudo changé
// depuis la dernière écriture) ; ik (clé d'identité Ed25519 du compte, publique) ; cle_demandes
// (clé publique X-Wing, 1 216), jour_cle (son jour de création, annoncé par l'appareil) et
// cert_cle (signature par ik du jour et de la clé, 64), vérifiés à l'écriture ; boite
// (identifiant de la boîte de demandes, 16) ; pseudo_affiche
// et canon (pseudo affiché, casse choisie, et le même en minuscules, pour les suggestions en tapant :
// décision du propriétaire du 14 décembre) : seules colonnes TEXT de comptes.db, remplies au
// niveau « trouvable » seulement (jamais sans clé de recherche), NULL aux niveaux « avec code » et
// « introuvable » et au changement de pseudo. Aucun autre pseudo en clair, ni entrée signée
// (rendue à l'appareil, jamais gardée), ni secret.
// kp : KeyPackages MLS publiés d'avance (opaques pour le serveur, bornés en taille), n de 0 à 19,
// exactement un « de dernier recours » (index unique partiel ; le « au moins un » est vérifié à
// l'écriture), effacés avec l'entrée. kp_pris : SHA-256 des KeyPackages ordinaires déjà donnés,
// gardé tant que l'appareil les repose (lot republié tel quel) pour qu'ils ne soient jamais redonnés ;
// oublié au premier lot qui ne les contient plus, ou avec l'entrée.
// annuaire_cles : clé privée RSA (PKCS #1) des jetons anonymes de l'annuaire, par jour de Paris
// et par sorte (1 recherche, 2 demande, 3 identité), effacée après le lendemain ; jamais sauvegardée
// (deploy/sauvegarder.sh la retire de la copie). annuaire_depenses : SHA-256 des jetons dépensés,
// avec le jour, deux jours (internal/annuaire/jetons.go).
// demandes : demandes de contact scellées déposées dans la boîte d'une entrée (boite), gardées
// telles quelles (TailleDemande octets, que le serveur ne sait pas ouvrir) avec un numéro tiré au
// hasard (n, 53 bits aléatoires, moins de 2^53 : entier exact en JSON ; unique par le hasard, la
// clé ne l'impose pas) et le jour du dépôt ; DemandesParBoite au plus
// par boîte ; effacées par l'appareil, à DemandesJours jours (Effacer) ou avec l'entrée, et
// suivent la boîte quand l'entrée en change (cascade). Ni expéditeur, ni heure, ni s_boite. Clé
// (boite, jour, n) : le relevé lit dans l'ordre de la clé, sans tri ; index demandes_jour pour
// la purge ; jour avant le blob : ni l'un ni l'autre ne lit les 16 Kio des dépôts qu'ils écartent.
var ddlAnnuaire = `CREATE TABLE IF NOT EXISTS annuaire(
  id BLOB PRIMARY KEY CHECK(` + blobN("id", 16) + `),
  h BLOB REFERENCES comptes(h) ON DELETE CASCADE CHECK(h IS NULL OR h = id),
  ` + colonnePExact + `,
  jetable INTEGER CHECK(jetable IS NULL OR jetable IN (0,1)),
  fin_jour INTEGER CHECK(fin_jour IS NULL OR (` + jourCheck("fin_jour") + `)),
  cle_recherche BLOB CHECK(cle_recherche IS NULL OR (` + blobN("cle_recherche", 32) + `)),
  ik BLOB NOT NULL CHECK(` + blobN("ik", 32) + `),
  cle_demandes BLOB NOT NULL CHECK(` + blobN("cle_demandes", 1216) + `),
  cert_cle BLOB NOT NULL CHECK(` + blobN("cert_cle", 64) + `),
  boite BLOB NOT NULL CHECK(` + blobN("boite", 16) + `),
  jour_cle INTEGER NOT NULL CHECK(` + jourCheck("jour_cle") + `),
  pseudo_affiche TEXT CHECK(pseudo_affiche IS NULL OR (typeof(pseudo_affiche)='text' AND length(CAST(pseudo_affiche AS BLOB)) BETWEEN 2 AND 24)),
  canon TEXT CHECK(canon IS NULL OR (typeof(canon)='text' AND length(CAST(canon AS BLOB)) BETWEEN 2 AND 24)),
  CHECK((pseudo_affiche IS NULL) = (canon IS NULL) AND (pseudo_affiche IS NULL OR cle_recherche IS NOT NULL)),
  CHECK((h IS NULL) = (p_exact IS NOT NULL)
    AND (h IS NULL) = (jetable IS NOT NULL) AND (h IS NULL) = (fin_jour IS NOT NULL))) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS annuaire_h ON annuaire(h);
CREATE UNIQUE INDEX IF NOT EXISTS annuaire_p_exact ON annuaire(p_exact);
CREATE INDEX IF NOT EXISTS annuaire_fin ON annuaire(fin_jour) WHERE fin_jour IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS annuaire_cle_recherche ON annuaire(cle_recherche);
CREATE INDEX IF NOT EXISTS annuaire_canon ON annuaire(canon);
CREATE INDEX IF NOT EXISTS annuaire_suggestions ON annuaire(substr(canon, 1, 3), length(pseudo_affiche), lower(pseudo_affiche), canon, pseudo_affiche)
  WHERE canon IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS annuaire_boite ON annuaire(boite);
CREATE TABLE IF NOT EXISTS kp(
  id BLOB NOT NULL REFERENCES annuaire(id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND ` + fmt.Sprint(KPMax-1) + `),
  kp BLOB NOT NULL CHECK(typeof(kp)='blob' AND length(kp) BETWEEN ` + fmt.Sprint(KPTailleMin) + ` AND ` + fmt.Sprint(KPTailleMax) + `),
  dernier_recours INTEGER NOT NULL CHECK(dernier_recours IN (0,1)),
  PRIMARY KEY(id, n)) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS kp_dernier_recours ON kp(id) WHERE dernier_recours=1;
CREATE TABLE IF NOT EXISTS kp_pris(
  id BLOB NOT NULL REFERENCES annuaire(id) ON DELETE CASCADE,
  e BLOB NOT NULL CHECK(` + blobN("e", 32) + `),
  PRIMARY KEY(id, e)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS annuaire_cles(
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `),
  sorte INTEGER NOT NULL CHECK(sorte IN (1,2,3)),
  sk BLOB NOT NULL CHECK(typeof(sk)='blob' AND length(sk) BETWEEN 1 AND 2048),
  PRIMARY KEY(jour, sorte)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS annuaire_depenses(
  h BLOB PRIMARY KEY CHECK(` + blobN("h", 32) + `),
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS demandes(
  boite BLOB NOT NULL REFERENCES annuaire(boite) ON DELETE CASCADE ON UPDATE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND ` + fmt.Sprint(int64(1)<<53-1) + `),
  jour INTEGER NOT NULL CHECK(` + jourCheck("jour") + `),
  blob BLOB NOT NULL CHECK(` + blobN("blob", TailleDemande) + `),
  PRIMARY KEY(boite, jour, n)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS demandes_jour ON demandes(jour)`

// KeyPackages de l'annuaire : au plus KPMax par compte ; taille d'un KeyPackage MLS de la suite
// 0x0011 (2 780 octets mesurés le 14 décembre) : au moins les deux clés X-Wing (clé d'init et
// clé de chiffrement de la feuille, 1 216 octets chacune), au plus 4 Kio. Le serveur ne lit pas
// MLS : seulement ces bornes.
const (
	KPMax       = 20
	KPTailleMin = 2 * 1216
	KPTailleMax = 4096
)

// Boîte de demandes : demande scellée de TailleDemande octets pile (TAILLE_DEMANDE du moteur,
// engine/salon/src/demande.rs), DemandesParBoite au plus par boîte (une boîte ne remplit pas le
// disque : 3,1 Mio au plus), gardée DemandesJours jours.
const (
	TailleDemande    = 16384
	DemandesParBoite = 200
	DemandesJours    = 30
)

// colonnePExact : empreinte à clé du pseudo exact (affiché, casse comprise ; D42-61), NULL pour
// un compte créé avant le schéma 9 (son pseudo exact n'a jamais été reçu) jusqu'à son prochain
// changement de pseudo.
const colonnePExact = `p_exact BLOB CHECK(p_exact IS NULL OR (typeof(p_exact)='blob' AND length(p_exact)=32))`

// colonneBannisH (schéma 18, D42-167) : le compte bloqué, NULL dès qu'il est effacé.
var colonneBannisH = `h BLOB REFERENCES comptes(h) ON DELETE SET NULL CHECK(h IS NULL OR (` + blobN("h", 16) + `))`

const ddlBannisH = `CREATE UNIQUE INDEX IF NOT EXISTS bannis_h ON bannis(h)`

const ddlBannisPExact = `CREATE INDEX IF NOT EXISTS bannis_p_exact ON bannis(p_exact)`

// colonnePseudoJour2, colonnePseudoJour3 (schéma 10) : jours des 2ᵉ et 3ᵉ derniers changements
// de pseudo comptés (0 = aucun), pour la règle des 3 changements sur 12 mois glissants.
var (
	colonnePseudoJour2 = `pseudo_jour2 INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("pseudo_jour2") + `)`
	colonnePseudoJour3 = `pseudo_jour3 INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("pseudo_jour3") + `)`
)

// colonneRefusFin, ddlAppareils : schéma 15 (D42-119).
var (
	colonneRefusFin = `refus_fin INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("refus_fin") + `)`
	ddlAppareils    = `CREATE TABLE IF NOT EXISTS appareils(
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  e BLOB NOT NULL CHECK(` + blobN("e", 32) + `),
  cle_pub BLOB NOT NULL CHECK(` + blobN("cle_pub", 65) + `),
  refuse INTEGER NOT NULL CHECK(refuse IN (0,1)),
  ajoute_mois INTEGER NOT NULL CHECK(` + moisCheck("ajoute_mois") + `), ` + colonneAttMois + `,
  PRIMARY KEY(h, e));
CREATE INDEX IF NOT EXISTS appareils_e ON appareils(e);
CREATE TABLE IF NOT EXISTS demandes_appareil(
  h BLOB PRIMARY KEY REFERENCES comptes(h) ON DELETE CASCADE,
  e BLOB NOT NULL CHECK(` + blobN("e", 32) + `),
  cle_pub BLOB NOT NULL CHECK(` + blobN("cle_pub", 65) + `),
  t_v BLOB NOT NULL CHECK(` + blobN("t_v", 32) + `),
  sorte INTEGER NOT NULL CHECK(sorte IN (0,1)),
  cred_id BLOB CHECK((sorte = 0) = (cred_id IS NOT NULL) AND (cred_id IS NULL OR (typeof(cred_id)='blob' AND length(cred_id) BETWEEN 1 AND 1023))),
  persistante INTEGER NOT NULL CHECK(persistante IN (0,1)),
  etiquette BLOB CHECK(etiquette IS NULL OR (` + blobN("etiquette", 64) + `)),
  fin_jour INTEGER NOT NULL CHECK(` + jourCheck("fin_jour") + `),
  accepte INTEGER NOT NULL CHECK(accepte IN (0,1))) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS demandes_appareil_t_v ON demandes_appareil(t_v);
`
)

// Schéma 20 (attestation de l'app, D42-155) : mois de la dernière attestation de l'appareil (0 :
// jamais) ; appareil connu qui a ouvert la session (NULL pour les sessions d'avant).
var (
	colonneAttMois  = `att_mois INTEGER NOT NULL DEFAULT 0 CHECK(` + moisCheck("att_mois") + `)`
	colonneSessionE = `e BLOB CHECK(e IS NULL OR (` + blobN("e", 32) + `))`
)

// ddlBannis : table des bannissements (schéma 18), créée avec ce même texte par une
// base neuve et par les migrations depuis 7 et 8 (recreerBannisTx).
var ddlBannis = `CREATE TABLE IF NOT EXISTS bannis(
  id BLOB PRIMARY KEY CHECK(` + blobN("id", 8) + `),
  debut_jour INTEGER NOT NULL CHECK(` + jourCheck("debut_jour") + `),
  motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 10),
  salons_fermes INTEGER NOT NULL CHECK(salons_fermes >= 0),
  ` + colonnePExact + `,
  ` + colonneBannisH + `, ` + colonneTelephones + `) WITHOUT ROWID`

// Schéma 21 (téléphone banni, D42-208) : nombre de téléphones marqués chez Apple ou Google pour ce
// bannissement ; bans_leves : bannissements levés dont des marques restent à effacer, combien. Ni
// téléphone, ni compte, ni date.
const (
	colonneTelephones = `telephones INTEGER NOT NULL DEFAULT 0 CHECK(telephones BETWEEN 0 AND 10)`
	ddlBansLeves      = `CREATE TABLE IF NOT EXISTS bans_leves(
  id BLOB PRIMARY KEY CHECK(typeof(id)='blob' AND length(id)=8),
  reste INTEGER NOT NULL CHECK(reste BETWEEN 0 AND 10)) WITHOUT ROWID`
)

// ddlBannisPasskeys : passkeys des comptes bannis (schéma 9) : empreinte de l'identifiant ; clé
// publique, algorithme et BE tous trois présents, ou tous trois absents (lignes du schéma 8).
var ddlBannisPasskeys = `CREATE TABLE IF NOT EXISTS bannis_passkeys(
  cred_e BLOB PRIMARY KEY CHECK(` + blobN("cred_e", 32) + `),
  id BLOB NOT NULL REFERENCES bannis(id) ON DELETE CASCADE,
  cle_pub BLOB CHECK(cle_pub IS NULL OR (typeof(cle_pub)='blob' AND length(cle_pub) BETWEEN 1 AND 1024)),
  alg INTEGER CHECK(alg IS NULL OR alg IN (-7,-8,-257)),
  be INTEGER CHECK(be IS NULL OR be IN (0,1)),
  CHECK((cle_pub IS NULL) = (alg IS NULL) AND (alg IS NULL) = (be IS NULL))) WITHOUT ROWID`

const ddlBannisPasskeysID = `CREATE INDEX IF NOT EXISTS bannis_passkeys_id ON bannis_passkeys(id)`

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

// VersionBase : version du schéma de comptes.db (PRAGMA user_version). 3 : compte par
// passkey ; 4 : colonne passkeys.sign_count (ajout en place, 0 pour les passkeys déjà
// enregistrées) ; 5 : table sur_mesure (comptes sur mesure, 25 novembre) ; 6 : table sur_mesure
// retirée (décision du propriétaire du 26 novembre ; une base de version 4 passe directement à
// 6). Les versions 1 et 2 (compte par e-mail) ne sont jamais migrées : le service n'a jamais été
// ouvert (conception du compte par passkey §15).
// 7 : colonne sessions.cred (passkey qui a ouvert ou confirmé la session ; NULL pour les sessions
// d'avant et celles ouvertes par la clé de récupération), 30 novembre.
// 8 : bannissement définitif (D42-60, 2 décembre) : bannis sans h, sans échéance ni suspension,
// avec l'empreinte du pseudo ; table bannis_passkeys ; le compte banni est effacé (migrerBannis).
// 9 (D42-61, 2 décembre) : comptes.p_exact (pseudo exact, NULL pour les comptes d'avant) ;
// bannissements : empreinte du pseudo exact à la place de celle de la forme canonique (les sosies
// d'un pseudo banni redeviennent libres), clé publique, algorithme et BE de chaque passkey bannie,
// pour ne répondre « banni » qu'à une signature vérifiée (migrerBannis9) ; table comptes_pass
// (pass payé rattaché au compte, révoqué au bannissement).
// 10 (décision du propriétaire du 6 décembre, campagne d'essais, n° 13) : comptes.pseudo_jour2 et
// pseudo_jour3 (jours des changements de pseudo précédents, 0 pour les comptes d'avant) : 3
// changements sur 12 mois glissants au lieu d'un tous les 123 jours.
// 11 (décision du propriétaire du 6 décembre, campagne d'essais, réponse finale sur ADMIN-3) :
// colonne comptes.compte_des (ancienneté, remise à zéro par un signalement) supprimée ; elle ne
// servait qu'à l'ancienneté, qui ne changeait plus rien (D42-94) et n'est plus montrée
// (retirerAnciennete). cree_jour reste : il sert à d'autres fins.
// 12 (messagerie étape 1, 14 décembre) : tables annuaire, kp, annuaire_cles, annuaire_depenses et
// demandes (ddlAnnuaire), créées vides ; un binaire d'avant ne remettrait pas cle_recherche à NULL au
// changement de pseudo : refusé par ErrBasePlusRecente.
// 13 (20 décembre) : table pseudos_liberes, créée vide ; un binaire d'avant rendrait un pseudo
// libéré avant 30 jours : refusé par ErrBasePlusRecente.
// 14 (20 décembre) : table kp_pris, créée vide ; un binaire d'avant redonnerait un KeyPackage
// reposé : refusé par ErrBasePlusRecente.
// 15 (20 décembre, D42-119) : tables appareils et demandes_appareil, créées vides, colonne
// comptes.refus_fin (0) ; un binaire d'avant ouvrirait une session à un nouvel appareil : refusé
// par ErrBasePlusRecente.
// 16 (24 décembre, décision du propriétaire) : suite MLS 0x0011 d'OpenMLS 0.10 à la place de
// 0x004E, clé de demandes en version 2 (EtiquetteCleDemandes de l'annuaire). Les entrées
// d'annuaire d'avant, leurs KeyPackages et leurs demandes sont de l'ancien format, que plus aucun
// appareil ne lit : effacés ; chaque appareil republie les siens à sa prochaine
// ouverture. Comptes, passkeys, coffres et pseudos ne changent pas. Un binaire d'avant accepterait
// de nouveau l'ancien format : refusé par ErrBasePlusRecente.
// 17 (24 décembre, décision du propriétaire) : clé de demandes tournante (version 3, certificat
// avec le jour de création). La colonne annuaire.jour (jour de la dernière écriture, jamais lue)
// devient jour_cle (jour de la clé de demandes) ; les entrées d'avant, leurs KeyPackages et leurs
// demandes sont effacés comme à la version 16, pour la même raison ; comptes, passkeys, coffres
// et pseudos ne changent pas. Un binaire d'avant accepterait une clé sans jour : refusé par
// ErrBasePlusRecente.
// 18 (26 décembre, D42-167) : colonne bannis.h (compte bloqué 7 jours avant son effacement), NULL
// pour les bannissements d'avant (comptes déjà effacés) ; un binaire d'avant ouvrirait une session à
// un compte bloqué : refusé par ErrBasePlusRecente.
// 19 (26 décembre, identités ajoutées ; conception 2026-12-25-identites §4.4) : annuaire.id à la place
// de h comme clé, colonnes des identités ajoutées, sorte de jeton 3. Les tables de l'annuaire (sauf
// les jetons dépensés) sont recréées vides ; chaque appareil republie son entrée à son ouverture ;
// comptes, passkeys, coffres et pseudos ne changent pas. Un binaire d'avant donnerait le pseudo d'une
// identité : refusé par ErrBasePlusRecente.
// 20 (27 décembre, attestation de l'app, D42-155) : colonnes appareils.att_mois et sessions.e, index
// appareils_e ; rien d'autre ne change.
// 21 (29 décembre, téléphone banni, D42-208) : colonne bannis.telephones (0), table bans_leves, vide.
// 22 (29 décembre, un seul nom quelle que soit la casse, D42-183) : p_empreinte = p_exact ; un compte
// d'avant le schéma 9 (p_exact NULL) garde l'empreinte de sa forme canonique jusqu'au prochain
// changement. Tables de l'annuaire recréées vides (canon : le pseudo en minuscules ; plus de
// p_empreinte), comme à la version 19. Un binaire d'avant ne verrait plus un pseudo pris : refusé
// par ErrBasePlusRecente.
const VersionBase = 22

// credSessionCheck : identifiant de la passkey liée à une session (WebAuthn : 1 à 1023 octets).
const credSessionCheck = `cred IS NULL OR (typeof(cred)='blob' AND length(cred) BETWEEN 1 AND 1023)`

// signCountCheck : compteur de signatures WebAuthn (entier de 32 bits non signé).
const signCountCheck = `typeof(sign_count)='integer' AND sign_count BETWEEN 0 AND 4294967295`

// ErrBasePlusRecente : comptes.db écrite par une version plus récente ; message fixe, sans chemin.
var ErrBasePlusRecente = errors.New("comptes.db créée par une version plus récente de Shhgone : refus d'ouvrir " +
	"(retour arrière : réinstaller la version récente ; ne jamais effacer cette base, elle garde les comptes)")

// ErrBaseEmail : comptes.db de schéma 1 ou 2 (compte par e-mail) qui contient des comptes ;
// jamais effacée en silence (conception du compte par passkey §15). Message fixe, sans chemin.
var ErrBaseEmail = errors.New("comptes.db contient des comptes par e-mail (schéma 1 ou 2, retiré le 22 novembre) : " +
	"refus d'ouvrir ; la sauvegarder, puis la retirer à la main si ces comptes ne servent plus")

// OuvrirBase ouvre (ou crée) comptes.db : fichier créé en 0600 avant SQLite, droits resserrés
// (base, -wal, -shm), mêmes PRAGMA que shares.db, une seule connexion, schéma exact. Une base
// d'une version plus récente n'est pas touchée ; une base de schéma 1 ou 2 sans compte est
// recréée, avec des comptes refusée (ErrBaseEmail). chemin : absolu, sans « ? », « # » ni « % »
// (SHH_DATA_DIR, vérifié par config).
func OuvrirBase(chemin string) (*sql.DB, error) {
	f, err := os.OpenFile(chemin, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, err
	}
	f.Close()
	if err := serrer(chemin); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", "file:"+chemin+"?"+store.Pragmas)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	var v int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		db.Close()
		return nil, fmt.Errorf("lecture de la version de comptes.db : %w", err)
	}
	if v > VersionBase {
		db.Close()
		return nil, ErrBasePlusRecente
	}
	if v == 1 || v == 2 {
		if err := retirerSchemaEmail(db); err != nil {
			db.Close()
			if errors.Is(err, ErrBaseEmail) {
				return nil, err
			}
			return nil, fmt.Errorf("retrait du schéma 2 de comptes.db : %w", err)
		}
	}
	if v == 3 && !colonne(db, "passkeys", "sign_count") {
		// Version 3 → 4 : compteur de signatures, 0 pour les passkeys existantes (rien n'était
		// gardé : le premier compteur reçu le pose, sans refus).
		if _, err := db.Exec(`ALTER TABLE passkeys ADD COLUMN sign_count INTEGER NOT NULL DEFAULT 0 CHECK(` +
			signCountCheck + `)`); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 3 → 4 de comptes.db : %w", err)
		}
	}
	if v >= 3 && v <= 6 && colonne(db, "sessions", "sid") && !colonne(db, "sessions", "cred") {
		// Version 6 → 7 : passkey liée à la session, gardée (NULL pour les sessions existantes).
		if _, err := db.Exec(`ALTER TABLE sessions ADD COLUMN cred BLOB CHECK(` + credSessionCheck + `)`); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 6 → 7 de comptes.db : %w", err)
		}
	}
	if v == 5 {
		// Version 5 → 6 : comptes sur mesure retirés (limites et noms donnés par l'exploitant).
		if err := retirerSurMesure(db); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 5 → 6 de comptes.db : %w", err)
		}
	}
	if colonne(db, "comptes", "h") && !colonne(db, "comptes", "p_exact") {
		// Version 8 (ou avant) → 9 : empreinte du pseudo exact, NULL pour les comptes existants.
		if _, err := db.Exec(`ALTER TABLE comptes ADD COLUMN ` + colonnePExact); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 8 → 9 de comptes.db (pseudo exact) : %w", err)
		}
	}
	if colonne(db, "comptes", "h") && !colonne(db, "comptes", "pseudo_jour2") {
		// Version 9 (ou avant) → 10 : jours des changements de pseudo précédents, 0 (aucun).
		for _, c := range []string{colonnePseudoJour2, colonnePseudoJour3} {
			if _, err := db.Exec(`ALTER TABLE comptes ADD COLUMN ` + c); err != nil {
				db.Close()
				return nil, fmt.Errorf("migration 9 → 10 de comptes.db (pseudo) : %w", err)
			}
		}
	}
	if colonne(db, "comptes", "h") && !colonne(db, "comptes", "refus_fin") {
		// Version 14 (ou avant) → 15 : aucun refus d'appareil.
		if _, err := db.Exec(`ALTER TABLE comptes ADD COLUMN ` + colonneRefusFin); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 14 → 15 de comptes.db (appareils) : %w", err)
		}
	}
	if v >= 12 && v <= 21 {
		// Version 21 (ou avant) → 22 : tables de l'annuaire retirées, recréées vides avec le schéma.
		if _, err := db.Exec(`DROP TABLE IF EXISTS demandes; DROP TABLE IF EXISTS kp_pris; DROP TABLE IF EXISTS kp;
			DROP TABLE IF EXISTS annuaire; DROP TABLE IF EXISTS annuaire_cles`); err != nil {
			return nil, errors.Join(fmt.Errorf("migration 21 → 22 de comptes.db (annuaire) : %w", err), db.Close())
		}
	}
	if colonne(db, "comptes", "compte_des") {
		// Version 10 (ou avant) → 11 : ancienneté retirée.
		if err := retirerAnciennete(db); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 10 → 11 de comptes.db (ancienneté) : %w", err)
		}
	}
	if colonne(db, "bannis", "jusqu_jour") {
		// Version 7 (ou avant) → 9 : bannissements définitifs.
		if err := migrerBannis(db, time.Now()); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 7 → 9 de comptes.db (bannissements) : %w", err)
		}
	} else if colonne(db, "bannis", "p_empreinte") {
		// Version 8 → 9 : empreinte du pseudo retirée, colonnes de clé publique ajoutées.
		if err := migrerBannis9(db); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 8 → 9 de comptes.db (bannissements) : %w", err)
		}
	}
	if colonne(db, "bannis", "id") && !colonne(db, "bannis", "h") {
		// Version 17 (ou avant) → 18 : aucun compte bloqué.
		if _, err := db.Exec(`ALTER TABLE bannis ADD COLUMN ` + colonneBannisH); err != nil {
			return nil, errors.Join(fmt.Errorf("migration 17 → 18 de comptes.db (bannissements) : %w", err), db.Close())
		}
	}
	if colonne(db, "bannis", "id") && !colonne(db, "bannis", "telephones") {
		// Version 20 (ou avant) → 21 : aucun téléphone marqué.
		if _, err := db.Exec(`ALTER TABLE bannis ADD COLUMN ` + colonneTelephones); err != nil {
			return nil, errors.Join(fmt.Errorf("migration 20 → 21 de comptes.db (téléphones) : %w", err), db.Close())
		}
	}
	// Version 19 (ou avant) → 20 : aucun appareil attesté, sessions sans appareil.
	for _, c := range [][3]string{{"appareils", "att_mois", colonneAttMois}, {"sessions", "e", colonneSessionE}} {
		if colonne(db, c[0], "h") && !colonne(db, c[0], c[1]) {
			if _, err := db.Exec(`ALTER TABLE ` + c[0] + ` ADD COLUMN ` + c[2]); err != nil {
				return nil, errors.Join(fmt.Errorf("migration 19 → 20 de comptes.db (attestation) : %w", err), db.Close())
			}
		}
	}
	if v < 22 && colonne(db, "comptes", "h") {
		if _, err := db.Exec(`UPDATE comptes SET p_empreinte=p_exact WHERE p_exact IS NOT NULL`); err != nil {
			return nil, errors.Join(fmt.Errorf("migration 21 → 22 de comptes.db (pseudos) : %w", err), db.Close())
		}
	}
	if _, err := db.Exec(schemaComptes); err != nil {
		db.Close()
		return nil, fmt.Errorf("création du schéma de comptes.db : %w", err)
	}
	if _, err := db.Exec(fmt.Sprintf(`PRAGMA user_version=%d`, VersionBase)); err != nil {
		db.Close()
		return nil, err
	}
	if err := serrer(chemin); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

// retirerSchemaEmail : base de schéma 1 ou 2. Un compte au moins : ErrBaseEmail, rien n'est
// touché. Aucun compte : les tables de l'ancien schéma (et leurs index) sont effacées dans une
// transaction (pages écrasées : secure_delete) ; sessions et bannissements d'une base sans
// compte ne désignent plus personne qui puisse se connecter.
func retirerSchemaEmail(db *sql.DB) error {
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type='table' AND name='comptes'`).Scan(&n); err != nil {
		return err
	}
	if n == 1 {
		if err := db.QueryRow(`SELECT count(*) FROM comptes`).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return ErrBaseEmail
		}
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	for _, t := range []string{"sessions", "bannis", "comptes"} {
		if _, err := tx.Exec(`DROP TABLE IF EXISTS ` + t); err != nil {
			tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}

// retirerSurMesure : table sur_mesure (version 5) réécrite de zéros puis supprimée, dans une
// transaction (secure_delete écrase aussi les pages libérées), puis WAL vidé : les noms donnés
// par l'exploitant ne restent ni dans la base ni dans le WAL. Table absente : rien à faire.
func retirerSurMesure(db *sql.DB) error {
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type='table' AND name='sur_mesure'`).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return nil
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range []string{`UPDATE sur_mesure SET nom=zeroblob(length(nom))`, `DELETE FROM sur_mesure`,
		`DROP TABLE sur_mesure`} {
		if _, err := tx.Exec(q); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return store.Checkpoint(db)
}

// retirerAnciennete (version 10 → 11) : colonne comptes.compte_des supprimée dans une
// transaction (ALTER TABLE … DROP COLUMN réécrit la table ; secure_delete écrase les pages
// libérées), puis WAL vidé : les jours d'ancienneté ne restent ni dans la base ni dans le WAL.
func retirerAnciennete(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`ALTER TABLE comptes DROP COLUMN compte_des`); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return store.Checkpoint(db)
}

// banPasskey : une ligne de bannis_passkeys (clé publique nil : ligne venue du schéma 8).
type banPasskey struct {
	e      [32]byte
	id     []byte
	clePub []byte
	alg    sql.NullInt64
	be     sql.NullInt64
}

// recreerBannisTx : bannis et bannis_passkeys effacées (pages écrasées : secure_delete) puis
// recréées au schéma courant (même texte qu'une base neuve), avec ces lignes.
func recreerBannisTx(tx *sql.Tx, bans []ligneBan, pks []banPasskey) error {
	for _, q := range []string{`DROP INDEX IF EXISTS bannis_p_empreinte`, `DROP INDEX IF EXISTS bannis_h`,
		`DROP INDEX IF EXISTS bannis_passkeys_id`, `DROP TABLE IF EXISTS bannis_passkeys`, `DROP TABLE IF EXISTS bannis`,
		ddlBannis, ddlBannisPExact, ddlBannisH, ddlBannisPasskeys, ddlBannisPasskeysID} {
		if _, err := tx.Exec(q); err != nil {
			return err
		}
	}
	for _, l := range bans {
		// Pseudo exact : jamais connu des bannissements d'avant le schéma 9 (NULL).
		if _, err := tx.Exec(`INSERT INTO bannis(id, debut_jour, motif, salons_fermes) VALUES(?,?,?,?)`,
			l.id[:], l.debut, l.motif, l.fermes); err != nil {
			return err
		}
	}
	for _, p := range pks {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO bannis_passkeys(cred_e, id, cle_pub, alg, be) VALUES(?,?,?,?,?)`,
			p.e[:], p.id, p.clePub, p.alg, p.be); err != nil {
			return err
		}
	}
	return nil
}

// lireBansTx : id, jour, motif et salons fermés de chaque ligne de bannis (schéma 7 ou 8).
func lireBansTx(tx *sql.Tx) ([]ligneBan, error) {
	rows, err := tx.Query(`SELECT id, debut_jour, motif, salons_fermes, 0 FROM bannis`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ligneBan
	for rows.Next() {
		l, err := scanBan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// lirePasskeysTx : lignes pour bannis_passkeys, lues par q (identifiant, id du bannissement,
// cle_pub, alg, be) ; hacher : q rend l'identifiant de passkey en clair (empreinte prise ici),
// sinon déjà son empreinte.
func lirePasskeysTx(tx *sql.Tx, q string, hacher bool) ([]banPasskey, error) {
	rows, err := tx.Query(q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []banPasskey
	for rows.Next() {
		var p banPasskey
		var c []byte
		if err := rows.Scan(&c, &p.id, &p.clePub, &p.alg, &p.be); err != nil {
			return nil, err
		}
		switch {
		case hacher:
			p.e = empreinteCred(c)
		case len(c) == 32:
			p.e = [32]byte(c)
		default:
			return nil, errors.New("compte : empreinte de passkey bannie illisible")
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// migrerBannis (version 7 → 9, D42-60, D42-61), dans une transaction : les bannissements échus
// (échéance passée, que la passe quotidienne aurait effacés) et suspendus (mis hors d'effet par
// le fondateur) sont effacés : les rendre définitifs imposerait une sanction déjà finie ou
// écartée. Les autres (actifs, non échus) deviennent définitifs, avec l'empreinte, la clé
// publique, l'algorithme et BE des passkeys de leur compte, et ce compte est effacé (passkeys,
// enveloppes, sessions par cascade), comme le fait désormais Bannir. Leurs salons avaient été
// fermés au bannissement et toute création leur était refusée depuis ; un salon créé avant reste
// impossible à créer de nouveau (compte inconnu) et finit à son échéance.
func migrerBannis(db *sql.DB, now time.Time) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM bannis WHERE jusqu_jour<=? OR actif=0`, jourDe(now)); err != nil {
		return err
	}
	bans, err := lireBansTx(tx)
	if err != nil {
		return err
	}
	// Passkeys lues avant l'effacement des comptes.
	pks, err := lirePasskeysTx(tx, `SELECT p.cred_id, b.id, p.cle_pub, p.alg, p.be FROM bannis b JOIN passkeys p ON p.h = b.h`, true)
	if err != nil {
		return err
	}
	// h copiés d'abord : effacer un compte efface sa ligne bannis (cascade du schéma 7).
	for _, q := range []string{`CREATE TEMP TABLE bannis_h8 AS SELECT h FROM bannis`,
		`DELETE FROM comptes WHERE h IN (SELECT h FROM temp.bannis_h8)`, `DROP TABLE temp.bannis_h8`} {
		if _, err := tx.Exec(q); err != nil {
			return err
		}
	}
	if err := recreerBannisTx(tx, bans, pks); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return store.Checkpoint(db)
}

// migrerBannis9 (version 8 → 9, D42-61), dans une transaction : l'empreinte du pseudo est
// retirée des bannissements (pages écrasées par secure_delete, WAL vidé) ; le pseudo d'un banni
// redevient libre. Les empreintes des passkeys sont gardées sans clé publique (le compte est déjà
// effacé, la clé n'existe plus sur le serveur) : toujours refusées à l'inscription et à l'ajout,
// mais jamais « banni » à la connexion (aucune signature à vérifier).
func migrerBannis9(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	bans, err := lireBansTx(tx)
	if err != nil {
		return err
	}
	pks, err := lirePasskeysTx(tx, `SELECT cred_e, id, NULL, NULL, NULL FROM bannis_passkeys`, false)
	if err != nil {
		return err
	}
	if err := recreerBannisTx(tx, bans, pks); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return store.Checkpoint(db)
}

// serrer : base et annexes en 0600 (SQLite crée -wal et -shm avec les droits de la base).
func serrer(chemin string) error {
	for _, f := range []string{chemin, chemin + "-wal", chemin + "-shm"} {
		if err := os.Chmod(f, 0o600); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}

// colonne : la table a cette colonne (migration rejouée sans erreur).
func colonne(db *sql.DB, table, nom string) bool {
	var n int
	return db.QueryRow(`SELECT count(*) FROM pragma_table_info(?) WHERE name=?`, table, nom).Scan(&n) == nil && n == 1
}
