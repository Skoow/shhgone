# Messagerie, étape 2 : transport (plan A, 15 décembre 2026)

> Exécution : tâche par tâche (superpowers:subagent-driven-development ou superpowers:executing-plans), test
> d'abord, puis code, tests verts, commit signé (règles du projet). Cases `- [ ]` pour le suivi.

**But** : deux contacts de l'étape 1 échangent des messages MLS par une **boîte anonyme** par conversation,
relevée par **une seule connexion** par appareil, en trames `SHC4` de taille fixe, gardées **au plus 30 jours**,
avec un **point de reprise** ; aucun message perdu (accusé de dépôt, renvoi automatique, état « pas encore
remis »), état de l'appareil gardé chiffré et repris après une coupure, même au milieu d'un Commit. Aucun écran
(étape 4) : moteur, serveur, bibliothèque TypeScript, tests de bout en bout.

**Conception** : `docs/conception/specs/2026-12-14-messagerie-design.md` §5 (secret de conversation, commit
externe), §7, §8 (`SHC4`), §11, §14 point 3 ; `docs/suivi/2026-12-14-liste-a-faire.md` §3 (limites de l'étape 1)
et §4 (aucun message perdu, reprise après coupure, rétrogradation). Plan précédent :
`docs/superpowers/plans/2026-12-14-messagerie-etape1-identite-contacts.md` (interfaces reprises ici).

**Architecture** : le moteur tire de chaque conversation un secret `S_conv` (exportateur MLS), d'où l'identifiant
de la boîte, la clé des trames `SHC4`, le jeton d'écriture et un jeton de lecture par feuille. Le serveur (paquet
neuf `server/internal/boites`, base `messagerie.db`) range les trames par boîte et par rang, les efface quand
tous les lecteurs les ont acquittées ou au 30e jour, garde le dernier point de reprise, et sert une connexion
WebSocket sans session par appareil. Le site garde l'état de l'appareil (identité, conversations MLS, boîte
d'envoi, curseurs) chiffré dans `shhdrop-compte`, n'envoie rien qui ne soit d'abord gardé, et n'ouvre la
messagerie que dans un seul onglet.

**Outils** : Rust (`engine/salon`, OpenMLS `=0.9.2`, `chacha20poly1305 =0.10.1`, `hkdf`, `sha2`, `postcard`,
déjà dans l'arbre), Go 1.26 (`coder/websocket` v1.8.15 déjà épinglé, SQLite modernc), TypeScript, vitest, e2e.

## Décisions prises (à relire par le propriétaire)

Prises sans le propriétaire (consigne du 15 décembre : « pas de questions ») ; chacune se défait sans casser
le reste.

1. **`S_conv` = exportateur MLS** (`"shhgone/v1/s-conv"`, 32 o) de l'époque de création, gardé ensuite tel quel,
   au lieu d'un secret tiré et « transmis dans le Welcome » (§5) : même secret des deux côtés, aucun nouveau
   format de Welcome ni de demande.
2. **Erreur dans la conception (élevée, §5, pour l'étape 4)** : « le Commit de retrait porte, chiffré par MLS, le
   nouveau `S_conv` » ne protège rien, car le membre retiré peut déchiffrer le Commit qui le retire (chiffré à
   une époque où il est encore membre). Correction retenue : le nouveau `S_conv` est l'exportateur de l'époque
   **qui suit** le retrait, que le retiré ne peut pas calculer. Rien à coder ici (conversations à deux, aucun
   retrait) ; noté pour le plan B et l'étape 4.
3. **Boîte auto-certifiée** : `ecriture = HKDF(S_conv, "shhgone/v1/boite/ecriture")`, `v = SHA-256("shhgone/v1/boite/verif" ‖ ecriture)`,
   `boite = SHA-256("shhgone/v1/boite/id" ‖ v)[:16]`. Le serveur calcule `v` et `boite` à partir du jeton
   d'écriture : personne ne peut réserver ou squatter la boîte d'un autre. Créer une boîte coûte **un jeton
   `demande`** (anonyme, 20 par jour, étape 1) : borne le remplissage du disque sans relier la boîte à un compte.
4. **Lecteurs** : `jeton_lecture = HKDF(S_conv, "shhgone/v1/boite/lecture" ‖ clé de signature de la feuille)` ; le
   serveur garde `SHA-256("shhgone/v1/boite/lecteur" ‖ jeton)` et un curseur par lecteur (jamais un compte). Tout
   membre peut calculer le jeton des autres (donc acquitter à leur place) : sans effet à deux (seul l'autre
   membre le pourrait, contre ses propres messages) ; à revoir pour les groupes (plan B).
5. **Chaque membre est lecteur, l'expéditeur aussi** : il relit sa propre trame par le flux (c'est ainsi qu'il
   sait si son Commit a gagné) et l'acquitte comme les autres.
6. **Clé des trames `SHC4` tirée de `S_conv`** (fixe, pas par époque), XChaCha20-Poly1305 comme `SHC3` (aucune
   dépendance nouvelle), données authentifiées `"SHC4" ‖ drapeaux ‖ boite`. La confidentialité persistante vient
   de MLS à l'intérieur ; la couche `SHC4` cache au serveur les en-têtes MLS (groupe, époque).
7. **Minuteur sur 3 bits** (§8) : 0 contrôle, 1 dès lu, 2 5 min, 3 1 h, 4 1 jour, 5 7 jours ; 6 et 7 refusés.
   **Signalé (moyen, §7/§8)** : avec la règle du §7 (« gardée jusqu'à ce que tous les lecteurs l'aient relevée »),
   le serveur n'a aucun usage de ce minuteur ; il le valide sans s'en servir. Proposition : le retirer de
   l'en-tête en clair (fuite inutile) dans une version suivante ; gardé ici car validé.
8. **Dépôt atomique de 1 à 16 trames** (rangs consécutifs) : un Commit découpé arrive d'un bloc, le recollage ne
   dépend plus du siège attesté par le serveur (il n'y en a plus).
9. **Dépôt idempotent** : chaque dépôt porte un identifiant aléatoire de 16 o ; un renvoi rend le même rang
   (accusé de dépôt), jamais un doublon. « Pas encore remis » : pas d'accusé 10 s après la mise en boîte d'envoi ;
   renvoi automatique à chaque reconnexion, attente 1 s doublée jusqu'à 60 s.
10. **Invariant « gardé avant envoyé »** : aucun octet chiffré ne quitte l'appareil avant que l'état MLS qui l'a
    produit et la boîte d'envoi soient écrits (sinon une reprise rechiffrerait à la même génération : nonce
    réutilisé). Un seul onglet tient la messagerie (Web Locks `shhgone-messagerie`) et chaque écriture d'état
    est conditionnelle à sa version (refus si un autre l'a changée).
11. **Base `messagerie.db`** (SQLite, `secure_delete=ON`), hors des sauvegardes (`deploy/sauvegarder.sh` ne prend
    que `comptes.db` et `paiements.db`) : la rétention de 30 jours vaut aussi pour les copies. Trames rangées
    telles que reçues (déjà chiffrées de bout en bout) ; seul le **jour** du dépôt est gardé, jamais l'heure.
12. **Rétention** : passe à chaque changement de jour UTC et au démarrage, efface les trames de jour
    ≤ aujourd'hui − 30 ; le serveur retient, par boîte, le plus grand rang effacé par l'âge (`trou`) : un lecteur
    dont le curseur est en dessous l'apprend à l'abonnement et revient par le point de reprise.
13. **Point de reprise** = GroupInfo avec l'arbre, scellé à 65 536 o (`"SHP1"`, clé `HKDF(S_conv, "shhgone/v1/boite/point")`),
    posé par l'auteur de **chaque** Commit après fusion ; époque en clair (u64), le serveur garde le plus haut.
    Renouvellement de soi toutes les heures **seulement** si la conversation a eu des messages depuis le dernier
    Commit de l'appareil (« borné aux conversations actives »).
14. **Vie d'une boîte** : effacée (lecteurs et point compris) 395 jours après son dernier dépôt (plus que la
    suppression des comptes inactifs à 12 mois) ; une boîte jamais utilisée, 30 jours après sa création.
15. **Limites** : 1 024 boîtes par connexion ; 4 096 trames gardées par boîte (au-delà `boite_pleine`, le message
    reste « pas encore remis » et repart plus tard) ; 10 dépôts par seconde par connexion (rafale 30) ; 8
    connexions de boîtes simultanées par /64 (clé HMAC du jour, mémoire) ; 200 lecteurs par boîte.
16. **État de l'appareil dans la base `shhdrop-compte`** (règle : « seule la base `shhdrop-compte` garde le
    compte »), par de nouvelles fonctions de `account/persist.ts` (seul fichier qui la nomme), effacé par « Se
    déconnecter ». **À reporter dans les règles du projet** (liste de ce que garde la base). Pas de fermeture
    après 60 min comme la liste des Salons : la messagerie doit relever en arrière-plan ; risque d'un appareil
    déverrouillé volé, comme l'état des salons (accepté le 6 décembre).
17. **Acceptation = premier message de B** dans la conversation : `Message::Profil` (format actuel de
    `message.rs`) ; à sa réception, A écrit B dans ses contacts (limite « l'expéditeur n'écrit rien ») et le
    marque « vérifié » s'il avait scanné son QR. A ne dépose rien d'autre avant (règle sur l'appareil, §6).
18. **Boîte créée par A à l'envoi de la demande**, avec ses deux lecteurs (A connaît la feuille de B par le
    KeyPackage). B se met à jour (Commit de soi) juste après son premier message (obligation T2 : feuille issue
    d'un KeyPackage peut-être de dernier recours).
19. **Clés de jetons après restauration** : tranché par le propriétaire le 15 décembre (choix A) : clé de
    l'annuaire épinglée, clés vues gardées sur l'appareil, nouvelle clé acceptée seulement avec une annonce de
    restauration signée par une clé gardée hors du serveur (liste-a-faire §3). Construit au plan B.
20. **Rapidité** : chaque route nouvelle a son banc Go (temps et allocations notés avant/après dans
    `docs/suivi/2026-12-14-mesure-rapidite.md`, sans blocage de la CI) ; le transport se charge avec le module
    du salon, à l'ouverture de la messagerie seulement.

## Contraintes globales

- Aucune dépendance nouvelle (Rust, Go, npm).
- Suite MLS 0x004E seulement ; tout autre suite est refusée partout (KeyPackage, Welcome, Commit, point).
- Le serveur ne reçoit jamais `S_conv`, la clé des trames, la clé du point, un contenu, une `IK`, un pseudo ni
  une session sur les routes des boîtes ; il ne reçoit que `ecriture`, des jetons de lecture et des trames
  scellées (test bloquant « le serveur ne voit rien »).
- Trame : 4 140 o exactement ; point : 65 536 o exactement ; étiquettes neuves en `shhgone/v1/…`.
- Mêmes résultats site et apps : vecteurs `engine/vectors/transport-v1.json` et `shc4-v1.json`, rejoués en Rust,
  TypeScript et Go (ce que le serveur recalcule).
- Aucune adresse IP sur disque ; limites par clés HMAC du jour en mémoire.
- Salons actuels (`SHC3`, `server/internal/salon`) intacts.
- Chaque route nouvelle : banc Go `Benchmark…`, mesuré, jamais bloquant.

## Points d'attention (non couverts par la conception ; test ajouté à la tâche qui les porte)

1. **Coupure entre chiffrement et écriture de l'état** : rien n'est parti, la reprise rechiffre sans réutiliser
   de nonce (T9 `rien_ne_part_avant_ecriture`, T11 test qui tue la page).
2. **Deux onglets** : le second n'ouvre pas la messagerie (T8 `second_onglet_refuse`).
3. **Absent plus de 30 jours** : l'abonnement dit `trou`, l'appareil revient par le point de reprise sans
   intervention (T6 `TestTrouApresPurge`, T10 `retour_apres_trou`).
4. **Accusé perdu** : le renvoi rend le même rang, l'autre ne voit qu'un message (T6 `TestDepotIdempotent`, T9).
5. **Serveur qui rejoue ou réordonne** : une trame déjà vue, ou de rang ≤ curseur, est ignorée sans erreur ni
   message en double (T3 `rejeu_ignore`, T9 `rang_ancien_ignore`).

---

### Task 1: secrets de transport (moteur)

**Fichiers** : créer `engine/salon/src/transport.rs` ; `engine/salon/src/lib.rs` ; tests
`engine/salon/tests/transport.rs` ; vecteurs `engine/vectors/transport-v1.json`.

**Produit** :
- `pub struct ClesBoite { k_trame: Zeroizing<[u8;32]>, k_point: Zeroizing<[u8;32]>, ecriture: Zeroizing<[u8;32]>, boite: [u8;16] }`
  avec accesseurs ; `pub fn cles_boite(s_conv: &[u8;32]) -> ClesBoite` (HKDF-SHA-256, sans sel, infos
  `"shhgone/v1/boite/trame"`, `"…/point"`, `"…/ecriture"` ; `boite` comme la décision 3).
- `pub fn verif_ecriture(ecriture: &[u8;32]) -> [u8;32]`, `pub fn boite_de(ecriture: &[u8;32]) -> [u8;16]`.
- `pub fn jeton_lecture(s_conv: &[u8;32], cle_signature: &[u8]) -> [u8;32]`,
  `pub fn empreinte_lecteur(jeton: &[u8;32]) -> [u8;32]`.

- [ ] Tests : `boite_auto_certifiee` (`boite_de(ecriture) == cles_boite(s).boite`), `cles_distinctes` (les
      quatre sorties diffèrent), `jeton_lecture_par_feuille` (deux clés de feuille → deux jetons),
      `vecteurs_transport` (`SHH_GEN_TRANSPORT=1` régénère, comme `identite-v1.json`).
- [ ] Les voir échouer ; coder ; `cargo test -p shhdrop-salon --test transport` vert ; `cargo clippy` propre.
- [ ] Commit « moteur : secrets de transport des boîtes ».

### Task 2: trame `SHC4` (moteur)

**Fichiers** : créer `engine/salon/src/trame4.rs` ; `engine/salon/src/trame.rs` (`decouper` et
`DONNEES_MORCEAU` réutilisés, `pub(crate)`) ; tests `engine/salon/tests/trame4.rs` ; vecteurs
`engine/vectors/shc4-v1.json`.

**Consomme** : `ClesBoite` (T1). **Produit** :
- `pub enum Minuteur { Controle = 0, DesLu = 1, CinqMinutes = 2, UneHeure = 3, UnJour = 4, SeptJours = 5 }`.
- `pub struct EnTete4 { pub volatile: bool, pub minuteur: Minuteur }`, `pub const EN_TETE4_CONTROLE`.
- Format : `"SHC4" ‖ drapeaux ‖ nonce (24) ‖ XChaCha20-Poly1305(k_trame, O)`, `O` = 4 095 o comme `SHC3`
  (`len` u16 BE ‖ charge ‖ zéros) ; drapeaux : bit 0 volatil, bits 1-3 minuteur, bits 4-7 à zéro.
- `pub fn lire_en_tete4(t: &[u8]) -> Result<EnTete4>` : refuse taille ≠ 4 140, marque ≠ `SHC4`, bits 4-7,
  minuteur 6 ou 7, volatil avec `Controle` (`EnTeteInvalide`).
- `pub fn sceller4(c: &ClesBoite, e: EnTete4, charge: &[u8]) -> Result<[u8; 4140]>`,
  `pub fn ouvrir4(c: &ClesBoite, t: &[u8]) -> Result<(EnTete4, Zeroizing<Vec<u8>>)>` (toute ouverture ratée :
  `trame_corrompue`).
- `pub fn sceller_controle4(c: &ClesBoite, mls: &[u8]) -> Result<Vec<[u8; 4140]>>` (1 à 16 trames, dépôt
  atomique) ; `pub(crate) struct Recollage4` : recolle des morceaux de **rangs consécutifs**, oublie un message
  dont un rang manque.

- [ ] Tests : `aller_retour`, `taille_fixe`, `autre_boite_refusee` (même clé, autre `boite` en AAD →
      `trame_corrompue`), `shc3_refusee`, `bits_reserves_refuses`, `minuteur_6_7_refuse`,
      `volatil_controle_refuse`, `commit_16_morceaux`, `17_morceaux_trop_grand`, `morceau_non_consecutif_oublie`,
      `vecteurs_shc4` (sections `trames` et `refus`, chaque cas de refus parcouru).
- [ ] Échec, code, succès (`cargo test -p shhdrop-salon --test trame4`). Commit « moteur : trame SHC4 ».

### Task 3: Commits dans la conversation à deux (moteur)

**Fichiers** : `engine/salon/src/conversation.rs` ; tests `engine/salon/tests/compte_mls.rs` (étendu).

**Consomme** : T1, T2, `certificat_attendu` (étape 1). **Produit** :
- `Conversation` garde `s_conv` (exportateur à la création, décision 1) et `ClesBoite` :
  `pub fn s_conv(&self) -> &[u8;32]`, `pub fn cles(&self) -> &ClesBoite`, `pub fn epoque(&self) -> u64`.
- `pub fn mettre_a_jour(&mut self, id: &IdentiteCompte) -> Result<Vec<u8>>` : Commit de soi (UpdatePath), en
  attente, non fusionné.
- `pub enum Recu { Message(Vec<u8>), Commit { de_nous: bool }, Ignore }` ;
  `pub fn recevoir(&mut self, mls: &[u8]) -> Result<Recu>` (remplace `-> Result<Vec<u8>>` ; wasm et
  `web/src/contacts` suivent) : notre Commit en attente reçu → fusionné (`de_nous: true`) ; un autre Commit de la
  même époque arrivé avant → le nôtre est abandonné, le leur appliqué (le premier rang gagne) ; Commit ou message
  d'une époque passée, ou génération déjà vue → `Ignore`.
- Commit accepté seulement s'il vient de l'autre membre, sans proposition Add, Remove ni GroupContextExtensions,
  et si **chaque** feuille nouvelle (UpdatePath) passe `certificat_attendu` avec l'`IK` de la feuille remplacée.

- [ ] Tests : `s_conv_identique_des_deux_cotes`, `mise_a_jour_des_deux_cotes`, `commits_croises_premier_gagne`
      (A et B se mettent à jour, ordre du serveur A puis B : les deux finissent à la même époque, avec le Commit
      de A), `feuille_autre_ik_refusee` (`CertificatInvalide`), `proposition_add_refusee`, `gce_refusee`,
      `rejeu_ignore` (même message reçu deux fois : `Ignore` la seconde), `retrogradation_refusee`
      (KeyPackage, Welcome et Commit d'une autre suite, 0x0001 : refusés ; nos feuilles n'annoncent que 0x004E).
- [ ] Échec, code, succès ; `cargo clippy` propre. Commit « moteur : Commits de la conversation à deux ».

### Task 4: état exporté, point de reprise et retour (moteur)

**Fichiers** : `engine/salon/src/conversation.rs` ; créer `engine/salon/src/point.rs` ; tests
`engine/salon/tests/reprise_conversation.rs`.

**Produit** :
- `Conversation::exporter(&self) -> Result<Zeroizing<Vec<u8>>>`, `Conversation::importer(o: &[u8]) -> Result<Conversation>`
  (postcard, octet de version 1, comme `Salon::exporter` ; contient stockage MLS, Commit en attente, `s_conv`,
  certificat de l'autre, recollage en cours ; autre version ou octets faux : `etat_illisible`).
- `IdentiteCompte::exporter` / `importer` (clé d'appareil, certificat, clés privées des KeyPackages publiés).
- `point.rs` : `pub const TAILLE_POINT: usize = 65_536` ; format `"SHP1" ‖ epoque u64 BE ‖ nonce (24) ‖
  XChaCha20-Poly1305(k_point, len u32 ‖ GroupInfo ‖ zéros)`, AAD `"SHP1" ‖ epoque ‖ boite` ;
  `pub fn sceller_point(c: &ClesBoite, epoque: u64, group_info: &[u8]) -> Result<Vec<u8>>`,
  `pub fn ouvrir_point(c: &ClesBoite, p: &[u8]) -> Result<(u64, Zeroizing<Vec<u8>>)>`.
- `Conversation::point(&self, id: &IdentiteCompte) -> Result<Vec<u8>>` (GroupInfo signé avec l'arbre, scellé).
- `pub fn revenir(id: &IdentiteCompte, s_conv: &[u8;32], ik_autre: &[u8;32], point: &[u8]) -> Result<(Conversation, Vec<u8>)>` :
  commit externe qui remplace notre ancienne feuille (même `IK`). Côté de l'autre, `recevoir` l'accepte seulement
  si la credential nouvelle a l'`IK` de la feuille retirée, que cette feuille est la seule retirée et que le
  groupe reste à deux.

- [ ] Tests : `export_import_aller_retour` (on continue d'écrire après import), `import_ancien_rattrape`
      (état exporté, l'autre avance de 3 Commits ; l'import relit les trames dans l'ordre et rejoint l'époque),
      `export_commit_en_attente` (exporté avec Commit en attente, importé, le Commit reçu est fusionné),
      `etat_illisible`, `identite_export_import` (un Welcome fait pour un KeyPackage d'avant l'export s'ouvre),
      `point_taille_fixe`, `point_autre_boite_refuse`, `retour_par_point`, `retour_autre_ik_refuse`,
      `retour_sans_retrait_refuse`, `point_autre_suite_refuse`.
- [ ] Échec, code, succès. Commit « moteur : état exporté, point de reprise, retour par commit externe ».

### Task 5: liaison wasm (site)

**Fichiers** : `engine/salon-wasm/src/lib.rs` (types neufs après `EtatEffacementBrut` et son commentaire, pas
au milieu) ; `web/src/contacts/moteur.ts` ; tests `web/src/contacts/moteur.test.ts`.

**Produit** (exports wasm, poignées comme l'étape 1) : `clesBoite(sConv)` → `{boite, ecriture}` (les clés
restent dans la poignée), `jetonLecture`, `empreinteLecteur`, `lireEnTete4`, `scellerTrame4`, `ouvrirTrame4`,
`scellerControle4` ; sur `Conversation` : `sConv`, `epoque`, `mettreAJour`, `recevoir` → `{sorte: "message"|"commit"|"ignore", donnees?, deNous?}`,
`exporter`, `importer`, `point` ; `revenir` ; sur `IdentiteCompte` : `exporter`, `importer`.

- [ ] Tests : `transport-v1.json` et `shc4-v1.json` rejoués en TS, chaque section de refus parcourue en entier ;
      aller-retour `exporter`/`importer` d'une conversation et d'une identité ; `recevoir` d'un rejeu → `ignore`.
- [ ] `npm test`, `npm run check`, build verts ; taille du module du salon notée (mesure de rapidité).
- [ ] Commit « wasm : transport des boîtes ».

### Task 6: boîtes (serveur, stockage)

**Fichiers** : créer `server/internal/boites/` (`boites.go`, `base.go`, `purge.go`, tests) ;
`server/internal/config` (chemin `messagerie.db`) ; `deploy/sauvegarder.sh` inchangé (vérifié par un test de
script : `messagerie.db` jamais sauvegardée).

**Tables** (`WITHOUT ROWID`) :
`boites(boite BLOB(16) PK, v BLOB(32) NOT NULL, cree INTEGER, dernier INTEGER, rang INTEGER, trou INTEGER, epoque INTEGER, point BLOB NULL)` ;
`lecteurs(boite, l BLOB(32), curseur INTEGER, PRIMARY KEY(boite, l))` ;
`trames(boite, rang INTEGER, jour INTEGER, id BLOB(16), trame BLOB(4140), PRIMARY KEY(boite, rang))`, index unique
`(boite, id)`. Jours depuis 1970 UTC ; aucune heure, aucun compte, aucune IP.

**Produit** (`type Service`, horloge injectée comme `annuaire`) :
- `Creer(ecriture [32]byte, lecteurs [][32]byte, jeton []byte) ([16]byte, error)` : boîte neuve contre un jeton
  `demande` (annuaire), ou lecteurs remplacés si elle existe (jeton non lu, non dépensé) ; un lecteur gardé
  garde son curseur, un nouveau part du dernier rang ; 1 à 200 lecteurs (`ErrRequete`).
- `Deposer(ecriture [32]byte, id [16]byte, trames [][]byte) (premier uint64, err error)` : 1 à 16 trames dont
  l'en-tête `SHC4` est valide (`LireEnTete4`, Go, mêmes refus que le moteur) et non volatil ; rangs consécutifs ;
  même `id` → même `premier`, rien d'ajouté ; `ErrBoite` (inconnue ou jeton faux, même erreur), `ErrPleine`
  (4 096 trames).
- `Abonner(boite [16]byte, lecture [32]byte) (curseur uint64, trou bool, err error)` ; `Lire(boite, apres uint64, n int) ([]Trame, error)` ;
  `Acquitter(boite [16]byte, lecture [32]byte, rang uint64) error` (curseur croissant seulement) ; trames de rang
  ≤ min des curseurs effacées dans la même transaction.
- `PoserPoint(ecriture [32]byte, epoque uint64, p []byte) error` (65 536 o ; époque ≤ actuelle : refusé, rien ne
  change) ; `LirePoint(ecriture [32]byte) (uint64, []byte, error)`.
- `Purger(maintenant time.Time) error` : décisions 12 et 14.

- [ ] Tests : `TestBoiteDeriveeDuJeton` (vecteurs `transport-v1.json`), `TestCreationContreJeton`,
      `TestLecteursRemplacesCurseursGardes`, `TestDepotIdempotent`, `TestDepotAtomique16`, `TestDepot17Refuse`,
      `TestEnTeteInvalideRefuse` (section `refus` de `shc4-v1.json`), `TestVolatilJamaisRange`, `TestBoitePleine`,
      `TestEffaceQuandTousOntLu`, `TestCurseurNeReculePas`, `TestPurge30Jours` (jour J gardé à J+29, effacé à J+30),
      `TestTrouApresPurge`, `TestPointPlusHautGarde`, `TestBoite395Jours`, `TestBoiteJamaisUtilisee30Jours`,
      `TestColonnesBoites` (colonnes exactement celles ci-dessus), `TestJamaisSauvegardee`.
- [ ] Bancs : `BenchmarkCreer`, `BenchmarkDeposer`, `BenchmarkAcquitter`, `BenchmarkLire`, `BenchmarkPoserPoint`,
      `BenchmarkLirePoint`, `BenchmarkPurger` (10 000 boîtes) ; chiffres notés.
- [ ] `go test -race ./internal/boites` vert. Commit « serveur : boîtes de conversation ».

### Task 7: connexion unique et routes (serveur)

**Fichiers** : créer `server/internal/boites/protocole.go`, `connexion.go`, `relais.go`, tests ;
`server/internal/api/handlers_boites.go` ; `api/api.go` (enregistrement) ; `internal/limits/compte.go`
(`AllowConnexionBoites(ip) (rendre func(), ok bool)`, `AllowDepot` par connexion).

**Routes, toutes sans session** :
- `POST /api/boxes` `{ecriture, lecteurs[], jeton?}` (base64url) → `{boite}` (`Service.Creer`).
- `PUT /api/boxes/point` (octets : `ecriture (32) ‖ epoque u64 ‖ point (65 536)`) ; `POST /api/boxes/point/read`
  `{ecriture}` → octets `epoque ‖ point`, 404 si aucun.
- `GET /api/boxes/ws` : WebSocket binaire, entiers gros-boutistes, `SetReadLimit(66 300)`.

**Protocole** (client → serveur) : `0x01` abonner `n u16 ‖ n × (boite 16 ‖ lecture 32 ‖ depuis u64)`, n ≤ 64 par
message, 1 024 au total ; `0x02` déposer `id 16 ‖ ecriture 32 ‖ k u8 ‖ k × trame` ; `0x03` lu `boite ‖ lecture ‖ rang u64` ;
`0x04` volatil `ecriture ‖ trame` (relayé aux abonnés en direct, jamais rangé). Serveur → client : `0x81` trame
`boite ‖ rang u64 ‖ trame` (rang 0 : volatile) ; `0x82` accusé `id ‖ premier u64` ; `0x83` refus `id ‖ code u8`
(1 boîte, 2 pleine, 3 trame, 4 limite) ; `0x84` abonnement refusé `boite` (inconnue et jeton faux : même message) ;
`0x85` à jour `boite` (fin du rattrapage) ; `0x86` trou `boite`. Rattrapage puis direct sans trou ni doublon,
même écrivain à deux modes que `salon/connexion.go` (repris, pas importé : les sièges n'existent plus).

- [ ] Tests : `TestAbonnementRattrapagePuisDirect`, `TestAucunTrouNiDoublon` (dépôts pendant le rattrapage),
      `TestAccuseApresRangement` (l'accusé n'est envoyé qu'après la transaction), `TestRenvoiMemeRang`,
      `TestAbonnementRefuseIdentique` (boîte inconnue et jeton faux : mêmes octets),
      `TestTrouSignale`, `TestVolatilRelayeNonRange`, `Test1025BoitesRefuse`, `TestLimiteDepots`,
      `TestHuitConnexionsParBloc`, `TestSessionJamaisLueBoites` (l'en-tête `X-Shh-Session` n'est lu par aucune
      route des boîtes, comme `TestSessionJamaisLueAilleurs`), `TestAucuneAdresseGardee`, `TestPointRoutes`.
- [ ] Bancs : `BenchmarkRouteCreer`, `BenchmarkRoutePoint`, `BenchmarkRouteLirePoint`, `BenchmarkRelais4`
      (une trame vers 2 et 200 abonnés) ; `TestMesurer` couvre les routes nouvelles.
- [ ] `go test -race ./internal/boites ./internal/api` vert. Commit « serveur : connexion unique des boîtes ».

### Task 8: état de l'appareil gardé (site)

**Fichiers** : `web/src/account/persist.ts` (fonctions nouvelles, seul fichier qui nomme la base) ; créer
`web/src/messagerie/etat.ts` ; tests `web/src/messagerie/etat.test.ts`, `web/src/account/persist.test.ts` ;
`web/src/contacts/contacts.ts` (l'état en mémoire de l'étape 1 passe ici).

**Produit** :
- `persist.ts` : magasin `messagerie` de `shhdrop-compte`, enregistrements chiffrés AES-256-GCM par la clé non
  extractible existante, AD `"shhgone/v1/appareil" ‖ clé d'enregistrement` ;
  `lireMessagerie(cle: string): Promise<{ version: number; valeur: Uint8Array } | null>`,
  `ecrireMessagerie(cle: string, valeur: Uint8Array, versionLue: number): Promise<"ok" | "conflit">` (une
  transaction IndexedDB, refus si la version a changé) ; effacé par « Se déconnecter » avec le reste.
- `etat.ts` : `ouvrirEtat(h): Promise<Etat | "autre_onglet">` (Web Locks `shhgone-messagerie`, `ifAvailable`) ;
  `Etat` garde l'identité exportée (T4), les empreintes de demandes vues, les jetons non dépensés, et par
  conversation : `ikAutre`, `boite`, état MLS exporté, curseur, boîte d'envoi `{id, trames[], depuis}[]`,
  `accepte: boolean`. `Etat.ecrire(conv, maj)` écrit conversation, curseur et boîte d'envoi **d'un bloc**.
- `contacts.ts` : identité et KeyPackages relus de l'état au lieu d'être tirés à chaque page (limite « une page
  rechargée republie des KeyPackages neufs ») ; un Welcome fait pour une identité gardée s'ouvre après
  rechargement.

- [ ] Tests : `chiffre_et_relu`, `conflit_de_version_refuse`, `second_onglet_refuse` (point d'attention 2),
      `deconnexion_efface`, `rechargement_garde_identite` (même clé d'appareil, Welcome ancien ouvert),
      `aucun_clair_dans_la_base` (ni `S_conv`, ni clé, ni texte), `source-rules` inchangé (`indexedDB` toujours
      seulement dans les fichiers permis).
- [ ] `npm test`, `npm run check` verts. Commit « site : état de messagerie gardé sur l'appareil ».

### Task 9: transport du site

**Fichiers** : créer `web/src/messagerie/transport.ts`, `web/src/messagerie/api.ts` (routes de T7, sur le
modèle de `contacts/api.ts`) ; tests `web/src/messagerie/transport.test.ts` (faux WebSocket, horloge simulée).

**Consomme** : `Etat` (T8), wasm (T5). **Produit** :
- `ouvrirTransport(d: { net: Net; etat: Etat; recevoir: (boite: string, rang: number, trame: Uint8Array) => Promise<void> })`
  → `{ abonner(boite, lecture, depuis), envoyer(boite, trames): Promise<void>, lu(boite, rang), etatEnvoi(id): "envoi" | "depose" | "pas_encore_remis", fermer() }`.
- `envoyer` exige que les trames soient déjà dans la boîte d'envoi gardée (invariant de la décision 10) ;
  renvoi de toute la boîte d'envoi à chaque reconnexion ; retrait d'un envoi à son accusé `0x82`.
- `recevoir` est attendu (état écrit) **avant** `lu` ; rang ≤ curseur ignoré ; `0x86` → `trou` remonté à T10.
- Reconnexion : 1 s doublée jusqu'à 60 s, remise à 1 s après 60 s de connexion stable ; abonnement de toutes
  les boîtes, par lots de 64.

- [ ] Tests : `rien_ne_part_avant_ecriture` (point d'attention 1 : `envoyer` d'une trame absente de la boîte
      d'envoi gardée → refus), `renvoi_apres_coupure`, `accuse_retire_envoi`, `pas_encore_remis_apres_10s`,
      `lu_apres_ecriture` (ordre : `recevoir` résolu, puis `0x03`), `rang_ancien_ignore`, `attente_doublee_60s`,
      `abonnement_par_lots_64`, `trou_remonte`.
- [ ] `npm test` vert. Commit « site : transport des boîtes ».

### Task 10: conversations sur le transport (site)

**Fichiers** : créer `web/src/messagerie/conversations.ts` ; `web/src/contacts/contacts.ts` (envoi et
acceptation) ; tests `web/src/messagerie/conversations.test.ts`.

**Produit** :
- `envoyerDemande` (étape 1) crée aussi la boîte : `POST /api/boxes` avec les deux lecteurs et un jeton `demande`,
  conversation gardée `accepte: false`, puis dépôt de la demande ; A n'envoie rien dans la boîte avant
  l'acceptation (décision 17).
- `accepter` (B) : conversation gardée, abonnement, `Message::Profil` déposé, puis `mettre_a_jour` (décision 18).
- Réception chez A d'un `Profil` de `ikAutre` dans une conversation `accepte: false` : contact écrit dans le
  coffre (puis état gardé), « vérifié » si le QR de B avait été scanné.
- `ecrire(conv, octets, minuteur)`, Commit de soi à l'heure si actif (décision 13), point posé après chaque
  Commit fusionné ; `trou` ou état illisible → `revenir` par le point, nouveaux lecteurs posés.

- [ ] Tests : `acceptation_ecrit_le_contact_chez_A`, `qr_verifie_des_deux_cotes`, `rien_avant_acceptation`,
      `mise_a_jour_apres_acceptation`, `mise_a_jour_horaire_seulement_si_actif`, `point_apres_chaque_commit`,
      `retour_apres_trou` (point d'attention 3), `contacts_apres_rechargement_continuent` (limite de l'étape 1 :
      plus de « déjà vue »).
- [ ] `npm test`, `npm run check` verts. Commit « site : conversations à deux sur les boîtes ».

### Task 11: bout en bout, « le serveur ne voit rien », documents

**Fichiers** : créer `web/e2e/transport.test.ts` ; étendre `web/e2e/compte-sees-nothing.test.ts` ;
`docs/conception/specs/2026-12-14-messagerie-design.md` §11 (lignes Conversation et Connexion précisées :
lecteurs pseudonymes avec curseur, jour des trames, époque du point) ; `docs/suivi/2026-12-14-liste-a-faire.md`
§3 (limites levées cochées, renvoi au plan B) ; `engine/vectors/README.md` ; mesure de rapidité.

- [ ] Deux comptes (passkeys simulées) : demande, acceptation par la boîte, A a B dans ses contacts, 20 messages
      dans chaque sens, une mise à jour croisée, tout reçu une fois et dans l'ordre.
- [ ] Coupures (point d'attention 1, liste-a-faire §4 « tue l'app pendant un commit ») : page de A fermée de
      force (a) après `mettre_a_jour` avant l'écriture d'état, (b) après l'écriture avant le dépôt, (c) après le
      dépôt avant l'accusé, (d) après l'accusé avant la fusion ; à chaque fois, rouverte, même époque que B et
      messages suivants lisibles des deux côtés.
- [ ] B hors ligne pendant 15 messages de A, puis revient : tout arrive. Le cas des 30 jours n'a pas de mode
      d'essai côté serveur (aucune horloge réglable aujourd'hui) : il est prouvé par `TestTrouApresPurge` (Go,
      horloge injectée) et `retour_apres_trou` (TS) ; aucun réglage d'horloge n'est ajouté au binaire servi.
- [ ] Rétrogradation : KeyPackage 0x0001 publié pour B → A refuse de créer la conversation.
- [ ] « Le serveur ne voit rien » (une vérification par ligne du §11 touchée) : aucune requête des boîtes ne
      porte de session, d'`IK`, de pseudo, de `S_conv`, de clé ni de texte ; toute trame fait 4 140 o, tout point
      65 536 o ; `messagerie.db` relue après l'essai : aucune donnée hors des colonnes de T6.
- [ ] Locaux verts (`npm test`, `npm run check`, build, e2e des parties modifiées, `go test -race`, `cargo test`),
      push, suivi du workflow `ci` ; mesures avant/après notées. Commit « messagerie : transport, bout en bout ».

## Plan B (à écrire après le plan A)

Limites de l'étape 1 et de la conception qui ne tiennent pas dans le plan A :
- **Jetons** : lot obtenu à une heure tirée au hasard, gardé chiffré (état de T8), dépensé plus tard.
- **Boîte de demandes** (important avant toute ouverture au public) : curseur sur `/read` (lire après
  `{jour, n}`, tant que le lot revient plein) ; acquittement d'un Welcome refusé dès que son jour de dépôt est
  plus ancien que la veille.
- **Demandes croisées** : la demande de la plus petite `IK` gagne, l'autre conversation est abandonnée.
- **Annuler une demande** et abandon après délai (conversation sortante jamais acceptée).
- **KeyPackages** : rotation du dernier recours ; KeyPackage servi à part, contre un jeton de demande, au moment
  d'envoyer (plus par la recherche ni le QR) ; réserve republiée quand elle baisse ; KeyPackages par appareil
  publiés sans effacer ceux des autres.
- **Clé de demandes tournante**, certifiée par l'`IK` (confidentialité persistante des demandes).
- **Groupes (avec l'étape 4)** : nouveau `S_conv` par l'exportateur de l'époque qui suit un retrait, donc nouvelle
  boîte (décision 2) ; jetons de lecture qu'un membre ne peut pas calculer pour un autre (décision 4) ; point de
  reprise de 512 Kio pour 200 membres ; `certificat_attendu` sur Add et Update de groupe.
- **Notifications du navigateur** (vides), relève groupée.
- **Petits restes** : bancs `PoserKeyPackages`, `EffacerEntree`, `CleParBoite` ; `rand.Read` non vérifié dans
  `Deposer` et conversions étroites (gosec) ; `TestMalveillantPayerPlus` instable ; test du 503 de l'annuaire par
  HTTP ; `Sorte.String()` hors 0..2 ; ordre des types de `salon-wasm/src/lib.rs`.
- **Signalé (moyen)** : les demandes de contact sont dans `comptes.db`, sauvegardée chaque jour et gardée 30 jours
  chez le fournisseur : une demande peut survivre jusqu'à 60 jours. Correction proposée : table `demandes`
  déplacée dans `messagerie.db` (non sauvegardée).
- Clés de jetons après restauration : choix A du propriétaire (15 décembre), voir décision 19.
