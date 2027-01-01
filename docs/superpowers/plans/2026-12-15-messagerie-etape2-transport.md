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
WebSocket sans session par appareil. Le moteur reçoit les trames (`Conversation::recevoir_trame`) et les scelle
(`Conversation::sceller`) : la clé des trames et celle du point ne quittent jamais le moteur. Le site garde
l'état de l'appareil (identité, conversations MLS, boîte d'envoi, curseurs) chiffré dans `shhdrop-compte`, et
`S_conv` de chaque conversation dans le coffre privé (§5) ; il n'envoie rien qui ne soit d'abord gardé et
n'ouvre la messagerie que dans un seul onglet.

**Outils** : Rust (`engine/salon`, OpenMLS `=0.9.2`, `chacha20poly1305 =0.10.1`, `hkdf`, `sha2`, `postcard`,
déjà dans l'arbre), Go 1.26 (`coder/websocket` v1.8.15 déjà épinglé, SQLite modernc), TypeScript, vitest, e2e.

## Décisions prises (à relire par le propriétaire)

Prises sans le propriétaire (consigne du 15 décembre : avancer sans lui poser de questions) ; chacune se défait sans casser
le reste.

1. **`S_conv` = exportateur MLS** (`"shhgone/v1/s-conv"`, 32 o) de l'**époque 1** (après l'Add fusionné, la
   seule commune aux deux), gardé ensuite tel quel, au lieu d'un secret tiré et « transmis dans le Welcome »
   (§5) : même secret des deux côtés, aucun nouveau format de Welcome ni de demande. Rangé dans le coffre privé
   avec `ikAutre` (§5, décision 24).
2. **Erreur dans la conception (élevée, §5, pour l'étape 4)** : « le Commit de retrait porte, chiffré par MLS, le
   nouveau `S_conv` » ne protège rien, car le membre retiré peut déchiffrer le Commit qui le retire (chiffré à
   une époque où il est encore membre). Correction retenue : le nouveau `S_conv` est l'exportateur de l'époque
   **qui suit** le retrait, que le retiré ne peut pas calculer. Rien à coder ici (conversations à deux, aucun
   retrait) ; noté pour le plan B et l'étape 4.
3. **Boîte auto-certifiée** : `ecriture = HKDF(S_conv, "shhgone/v1/boite/ecriture")`, `v = SHA-256("shhgone/v1/boite/verif" ‖ ecriture)`,
   `boite = SHA-256("shhgone/v1/boite/id" ‖ v)[:16]`. Le serveur calcule `v` et `boite` à partir du jeton
   d'écriture : personne ne peut réserver ou squatter la boîte d'un autre. Créer une boîte coûte **un jeton
   `demande`** (anonyme, 20 par jour, étape 1) : borne le remplissage du disque sans relier la boîte à un compte.
4. **Lecteurs** : `jeton_lecture = HMAC-SHA-256(HKDF(S_conv, "shhgone/v1/boite/lecture"), clé de signature de la
   feuille)` (`kdf::hkdf` ne prend qu'une info texte ; `hmac` est déjà une dépendance directe) ; le serveur garde `SHA-256("shhgone/v1/boite/lecteur" ‖ jeton)` et un curseur par lecteur (jamais un compte). Tout
   membre peut calculer le jeton des autres (donc acquitter à leur place) : sans effet à deux (seul l'autre
   membre le pourrait, contre ses propres messages) ; à revoir pour les groupes (plan B).
5. **Chaque membre est lecteur, l'expéditeur aussi** : il relit sa propre trame par le flux (c'est ainsi qu'il
   sait si son Commit a gagné) et l'acquitte comme les autres.
6. **Clé des trames `SHC4` tirée de `S_conv`** (fixe, pas par époque), XChaCha20-Poly1305 comme `SHC3` (aucune
   dépendance nouvelle), données authentifiées `"SHC4" ‖ drapeaux ‖ boite`. La confidentialité persistante vient
   de MLS à l'intérieur ; la couche `SHC4` cache au serveur les en-têtes MLS (groupe, époque).
7. **Minuteur sur 3 bits, scellé** (§8) : 0 contrôle, 1 dès lu, 2 5 min, 3 1 h, 4 1 jour, 5 7 jours, 6 30 jours
   (décision du propriétaire du 15 décembre) ; 7 refusé. **Décision du propriétaire (15 décembre)** : le serveur ne voit pas le minuteur, qui ne lui sert à
   rien (il efface une trame quand tous les lecteurs l'ont relevée, ou au 30e jour, §7). Il est dans la partie
   chiffrée : `O` = mot (u16 BE : bit 15 à zéro, bits 12-14 minuteur, bits 0-11 `len`) ‖ charge ‖ zéros
   (charge toujours 4 093 o au plus). En clair, seul le bit volatil (le serveur relaie une trame volatile sans
   la ranger). Conception §8 corrigée dans le même commit.
8. **Dépôt atomique de 1 à 16 trames** (rangs consécutifs) : un Commit découpé arrive d'un bloc, le recollage ne
   dépend plus du siège attesté par le serveur (il n'y en a plus).
9. **Dépôt idempotent** : chaque dépôt porte un identifiant aléatoire de 16 o ; un renvoi rend le même rang
   (accusé de dépôt), jamais un doublon. « Pas encore remis » : pas d'accusé 10 s après la mise en boîte d'envoi ;
   renvoi automatique à chaque reconnexion, attente 1 s doublée jusqu'à 60 s. Le transport reçoit l'`id` de
   l'envoi (`envoyer(boite, id)`) et relit trames et `ecriture` dans l'état gardé.
10. **Invariant « gardé avant envoyé »** : aucun octet chiffré ne quitte l'appareil avant que l'état MLS qui l'a
    produit et la boîte d'envoi soient écrits (sinon une reprise rechiffrerait à la même génération : nonce
    réutilisé). Un seul onglet tient la messagerie (Web Locks `shhgone-messagerie`) et chaque écriture d'état
    est conditionnelle à sa version (refus si un autre l'a changée). Les deux gardes ne font pas doublon : le
    verrou écarte le second onglet en temps normal ; la version attrape l'onglet gelé (mise en veille, cache
    de navigation) qui reprend après avoir perdu le verrou.
11. **Base `messagerie.db`** (SQLite, `secure_delete=ON`), hors des sauvegardes (`deploy/sauvegarder.sh` ne prend
    que `comptes.db` et `paiements.db`) : la rétention de 30 jours vaut aussi pour les copies. Trames rangées
    telles que reçues (déjà chiffrées de bout en bout) ; seul le **jour** du dépôt est gardé, jamais l'heure.
12. **Rétention** : passe à chaque changement de jour UTC et au démarrage, efface les trames de jour
    ≤ aujourd'hui − 30 ; le serveur retient, par boîte, le plus grand rang effacé par l'âge (`trou`) : un lecteur
    dont le curseur est en dessous l'apprend à l'abonnement et revient par le point de reprise.
13. **Point de reprise** = GroupInfo avec l'arbre, scellé à 65 536 o (`"SHP1"`, clé `HKDF(S_conv, "shhgone/v1/boite/point")`),
    posé par l'auteur de **chaque** Commit après fusion ; époque en clair (u64), le serveur garde le plus haut.
    Renouvellement de soi toutes les heures **seulement** si la conversation a eu des messages depuis le dernier
    Commit de l'appareil (« borné aux conversations actives »). **Signalé (bas, plan B)** : un membre peut poser
    l'époque 2^64−1 et bloquer tout point. *Phrase corrigée le 17 décembre 2026 (audit de bugs du 15 décembre, B3) :*
    ce n'est pas sans effet à deux : l'autre membre peut ainsi bloquer **notre** retour (aucun point plus récent
    n'est accepté, et le site refuse une époque au-delà de 2^53). Corrigé en partie par le lot du 16 décembre
    (tâche 4) : le serveur lit l'époque dans le point scellé (`"SHP1"` puis u64), sans champ séparé, et refuse
    une époque au-delà de 2^53 ; le retour est borné (décision 3 de ce lot : conversation « perdue », visible).
    Reste : un membre, qui connaît `S_conv`, peut encore sceller un point d'époque 2^53 ; à reprendre avec les
    groupes.
14. **Vie d'une boîte** : effacée (lecteurs et point compris) 395 jours après son dernier dépôt (plus que la
    suppression des comptes inactifs à 12 mois) ; une boîte jamais utilisée, 30 jours après sa création.
15. **Limites** : 1 024 boîtes par connexion ; 4 096 trames gardées par boîte (au-delà `boite_pleine`, le message
    reste « pas encore remis » et repart plus tard) ; 10 dépôts par seconde par connexion (rafale 30) ; 8
    connexions de boîtes simultanées par /64 (clé HMAC du jour, mémoire) ; 200 lecteurs par boîte.
16. **État de l'appareil dans la base `shhdrop-compte`** (règle : « seule la base `shhdrop-compte` garde le
    compte »), par de nouvelles fonctions de `account/persist.ts` (seul fichier qui la nomme), effacé par « Se
    déconnecter ». **À reporter dans les règles du projet** (liste de ce que garde la base) : règle du
    propriétaire, la ligne est proposée par T11 et n'est posée qu'après son accord. Pas de fermeture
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

Décisions ajoutées par le scan avant exécution (15 décembre, toutes recommandées et adoptées ; ledger
`.superpowers/sdd/2026-12-15-messagerie-etape2-transport/progress.md`, « Pre-flight ») :

21. **Réception par trames dans le moteur** (P4) : `Conversation` garde son `Recollage4` (exporté avec elle) et
    expose `recevoir_trame(rang, trame)` (ouvre `SHC4`, recolle, traite) et `sceller(en_tete, mls)` ; le site
    ne manipule jamais `k_trame` ni `k_point`. Sans cela, aucun chemin ne mène des trames reçues à MLS.
22. **Seuls les Commits d'une époque passée sont ignorés** (S3) : un message applicatif de l'époque n−1 est lu
    (`max_past_epochs(1)`, déjà réglé) ; plus ancien, ou rejoué : `Ignore`. OpenMLS permet d'écrire avec un
    Commit en attente : ignorer ces messages ferait perdre ceux écrits pendant chaque mise à jour.
23. **Boîte d'envoi : clair gardé, rattrapage avant renvoi** (X1) : chaque envoi garde son époque et, pour un
    message (pas un Commit), son clair, chiffré sur l'appareil comme tout l'état. À la reconnexion, une boîte
    est d'abord rattrapée (`0x85`) ; une trame relue identique, octet pour octet, à une trame gardée retire
    l'envoi (déjà rangé : l'expéditeur est lecteur, décision 5) ; un envoi restant dont l'époque est inférieure
    à l'époque courante − 1 est rechiffré depuis son clair (nouvel `id`, ancien retiré dans la même écriture),
    les autres repartent tels quels. Un Commit à nous abandonné est retiré et la mise à jour refaite. Sans cela,
    un message en attente pendant deux Commits de l'autre devient illisible.
24. **`S_conv` et `ikAutre` dans le coffre privé** (P13, spec §5) : écrits à la création ou à l'acceptation,
    avant tout dépôt. C'est ce qui permet `revenir` quand l'état de l'appareil est perdu ou illisible. `S_conv`
    sort donc du moteur exprès (pour le coffre), ainsi que `ecriture` et les jetons de lecture (pour le
    serveur) ; `k_trame` et `k_point` jamais (P8 : un seul chemin, `clesBoite(sConv)` ne rend que
    `{boite, ecriture}`).
25. **Jeton `demande` dépensé avant la création de la boîte** (P10) : `annuaire.(*Service).DepenserJeton`
    exporté ; les deux bases sont distinctes (pas de transaction commune) ; si la création échoue après la
    dépense, le jeton est perdu (dit ; au pire un des 20 jetons du jour).
26. **Limites des routes HTTP des boîtes** (X4), par /64, clés HMAC du jour, mémoire : `POST /api/boxes`
    1 par seconde, rafale 30 ; `PUT /api/boxes/point` 2 par seconde, rafale 120 (un point par Commit, au plus un
    Commit horaire par conversation active). Le remplacement des lecteurs ne coûte pas de jeton : sans limite,
    il remplit le disque.
27. **Conception §11 corrigée (moyen, signalé, à valider par le propriétaire)** (X2, X7) : avec des jetons de
    lecteur pseudonymes et des dépôts sur la connexion de l'appareil, le serveur **voit quelle connexion dépose**
    chaque trame (à deux : lequel des deux appareils écrit, sans le compte) ; « ne voit pas qui écrit » était
    faux. Une boîte créée juste avant le dépôt de la demande peut être reliée, par l'heure et l'IP en mémoire,
    à la boîte de demandes de B. Le §11 le dit depuis ce plan ; T11 vérifie chaque ligne.
28. **État dans le magasin existant** (S9) : clés préfixées `messagerie/…` dans `entries` de `shhdrop-compte`
    et primitive `putSi` dans `storage/idb.ts` ; aucune montée de version de la base partagée.
29. **Preuves de bout en bout faisables** (S13, S14) : rétrogradation prouvée par une réponse d'annuaire
    interceptée (le serveur refuse tout KeyPackage de moins de 2 432 o, `compte.KPTailleMin`) ; coupures
    « avant l'écriture d'état » et « après l'accusé, avant la fusion » prouvées en test unitaire TS avec un faux
    moteur (aucun point d'arrêt dans le code servi) ; les deux autres par interception réseau.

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
   de nonce (T9 `rien_ne_part_avant_ecriture`, T10 `coupure_avant_ecriture`, T11 coupures (b) et (c)).
2. **Deux onglets** : le second n'ouvre pas la messagerie (T8 `second_onglet_refuse`).
3. **Absent plus de 30 jours** : l'abonnement dit `trou`, l'appareil revient par le point de reprise sans
   intervention (T6 `TestTrouApresPurge`, T10 `retour_apres_trou`).
4. **Accusé perdu** : le renvoi rend le même rang, l'autre ne voit qu'un message (T6 `TestDepotIdempotent`, T9).
5. **Serveur qui rejoue ou réordonne** : une trame déjà vue, ou de rang ≤ curseur, est ignorée sans erreur ni
   message en double (T3 `rejeu_ignore`, T9 `rang_ancien_ignore`).
6. **Message en attente pendant deux Commits de l'autre** : rechiffré depuis son clair après rattrapage, jamais
   perdu (décision 23 ; T9 `renvoi_apres_rattrapage`, T10 `rechiffre_apres_deux_commits`).
7. **Base de l'appareil perdue** : `S_conv` relu du coffre privé, retour par le point (décision 24 ; T10
   `retour_sans_etat`).

---

### Task 1: secrets de transport (moteur)

**Fichiers** : créer `engine/salon/src/transport.rs` ; `engine/salon/src/lib.rs` ; tests
`engine/salon/tests/transport.rs` ; vecteurs `engine/vectors/transport-v1.json`.

**Produit** :
- `pub struct ClesBoite { k_trame: Zeroizing<[u8;32]>, k_point: Zeroizing<[u8;32]>, ecriture: Zeroizing<[u8;32]>, boite: [u8;16] }`
  avec accesseurs ; `pub fn cles_boite(s_conv: &[u8;32]) -> ClesBoite` (HKDF-SHA-256, sans sel, infos
  `"shhgone/v1/boite/trame"`, `"…/point"`, `"…/ecriture"` ; `boite` comme la décision 3).
- `pub fn verif_ecriture(ecriture: &[u8;32]) -> [u8;32]`, `pub fn boite_de(ecriture: &[u8;32]) -> [u8;16]`.
- `pub fn jeton_lecture(s_conv: &[u8;32], cle_signature: &[u8]) -> [u8;32]` : `HMAC-SHA-256(HKDF(s_conv,
  "shhgone/v1/boite/lecture"), cle_signature)` (`hmac`, déjà dépendance directe ; `kdf::hkdf` ne prend
  qu'une info texte) ; `pub fn empreinte_lecteur(jeton: &[u8;32]) -> [u8;32]`.

- [ ] Tests : `boite_auto_certifiee` (`boite_de(ecriture) == cles_boite(s).boite`), `cles_distinctes` (les
      quatre sorties diffèrent), `jeton_lecture_par_feuille` (deux clés de feuille → deux jetons),
      `vecteurs_transport` (`SHH_GEN_TRANSPORT=1` régénère, comme `identite-v1.json`).
- [ ] Les voir échouer ; coder ; `cargo test -p shhdrop-salon --test transport` vert ; `cargo clippy` propre.
- [ ] Commit « moteur : secrets de transport des boîtes ».

### Task 2: trame `SHC4` (moteur)

**Fichiers** : créer `engine/salon/src/trame4.rs` (`decouper` et `DONNEES_MORCEAU` de `trame.rs` réutilisés :
déjà `pub(crate)`/`pub`, `trame.rs` inchangé) ; tests `engine/salon/tests/trame4.rs` ; vecteurs
`engine/vectors/shc4-v1.json`.

**Consomme** : `ClesBoite` (T1). **Produit** :
- `pub enum Minuteur { Controle = 0, DesLu = 1, CinqMinutes = 2, UneHeure = 3, UnJour = 4, SeptJours = 5, TrenteJours = 6 }`.
- `pub struct EnTete4 { pub volatile: bool, pub minuteur: Minuteur }`, `pub const EN_TETE4_CONTROLE`.
- Format : `"SHC4" ‖ drapeaux ‖ nonce (24) ‖ XChaCha20-Poly1305(k_trame, O)`, `O` = 4 095 o (mot u16 BE ‖
  charge ‖ zéros ; mot : bit 15 à zéro, bits 12-14 minuteur, bits 0-11 `len`) ; drapeaux (en clair) : bit 0
  volatil, bits 1-7 à zéro (décision 7 : minuteur scellé, décision du propriétaire du 15 décembre).
- `pub fn lire_en_tete4(t: &[u8]) -> Result<bool>` (volatil) : refuse taille ≠ 4 140, marque ≠ `SHC4`, bits
  1-7 (`EnTeteInvalide`). Minuteur 7, bit 15, volatil avec `Controle` : refusés à l'ouverture
  (`trame_corrompue`), invisibles du serveur.
- `pub fn sceller4(c: &ClesBoite, e: EnTete4, charge: &[u8]) -> Result<[u8; 4140]>`,
  `pub fn ouvrir4(c: &ClesBoite, t: &[u8]) -> Result<(EnTete4, Zeroizing<Vec<u8>>)>` (toute ouverture ratée :
  `trame_corrompue`).
- `pub fn sceller_controle4(c: &ClesBoite, mls: &[u8]) -> Result<Vec<[u8; 4140]>>` (1 à 16 trames, dépôt
  atomique) ; `pub(crate) struct Recollage4` (sérialisable postcard, T4 l'exporte) :
  `fn ajouter(&mut self, rang: u64, morceau: &[u8]) -> Option<Zeroizing<Vec<u8>>>`, recolle des morceaux de
  **rangs consécutifs**, oublie un message dont un rang manque.
- `pub(crate) fn sceller4_avec_nonce(c, e, charge, nonce: &[u8;24])` (comme `sceller_avec_nonce` de `SHC3`) :
  les vecteurs `trames` sont générés par un test unitaire de `trame4.rs` (`SHH_GEN_TRANSPORT=1`), reproductibles.
- Section `refus` de `shc4-v1.json` : chaque cas porte `"couche": "en-tete"` (refusé par `lire_en_tete4`, rejoué
  aussi par Go en T6) ou `"couche": "aead"` (`trame_corrompue` à l'ouverture, ex. `autre_boite_refusee`, que le
  serveur ne peut pas voir).

- [ ] Tests : `aller_retour`, `taille_fixe`, `autre_boite_refusee` (même clé, autre `boite` en AAD →
      `trame_corrompue`), `shc3_refusee`, `bits_reserves_refuses`, `minuteur_invisible_au_serveur`, `minuteur_7_refuse`,
      `volatil_controle_refuse`, `commit_16_morceaux`, `17_morceaux_trop_grand`, `morceau_non_consecutif_oublie`,
      `vecteurs_shc4` (sections `trames` et `refus`, chaque cas de refus parcouru, `couche` présente et juste).
- [ ] Échec, code, succès (`cargo test -p shhdrop-salon --test trame4`). Commit « moteur : trame SHC4 ».

### Task 3: Commits dans la conversation à deux (moteur)

**Fichiers** : `engine/salon/src/conversation.rs` ; tests `engine/salon/tests/compte_mls.rs` (étendu) ;
`engine/salon-wasm/src/lib.rs` et `web/src/contacts/moteur.ts` (forme minimale du nouveau `Recu`, pour que le
wasm compile et que la CI reste verte à chaque tâche ; T5 complète).

**Consomme** : T1, T2 (`Recollage4`, `sceller4`, `sceller_controle4`, `ouvrir4`), `certificat_attendu` (étape 1).
**Produit** :
- `Conversation` garde `s_conv` (exportateur de l'époque 1, décision 1), `ClesBoite` et un `Recollage4` :
  `pub fn s_conv(&self) -> &[u8;32]`, `pub fn cles(&self) -> &ClesBoite` (le wasm n'en sort que `boite` et
  `ecriture`), `pub fn epoque(&self) -> u64`.
- `pub fn mettre_a_jour(&mut self, id: &IdentiteCompte) -> Result<Vec<u8>>` : Commit de soi (UpdatePath), en
  attente, non fusionné.
- `pub enum Recu { Message(Vec<u8>), Commit { de_nous: bool, notre_abandonne: bool }, EnCours, Ignore }` ;
  `pub fn recevoir(&mut self, mls: &[u8]) -> Result<Recu>` (remplace `-> Result<Vec<u8>>`) : notre Commit en
  attente reçu → fusionné (`de_nous: true`) ; un autre Commit de la même époque arrivé avant → le nôtre est
  abandonné, le leur appliqué (`notre_abandonne: true` : l'appelant refait sa mise à jour, T10) ; **Commit**
  d'une époque passée → `Ignore` ; **message applicatif** de l'époque n−1 → lu (`Message`, `max_past_epochs(1)`,
  décision 22) ; plus ancien, ou génération déjà vue → `Ignore`.
- `pub fn recevoir_trame(&mut self, rang: u64, trame: &[u8]) -> Result<Recu>` : `ouvrir4` avec ses clés ;
  rang 0 (volatile : une seule trame, jamais recollée) ou trame de contrôle passée au `Recollage4` ; message
  incomplet → `EnCours` ; complet → `recevoir`.
- `pub fn sceller(&self, e: EnTete4, mls: &[u8]) -> Result<Vec<[u8; 4140]>>` : `Controle` → `sceller_controle4`
  (1 à 16 trames), sinon une seule trame (`trop_grand` au-delà).
- Commit accepté seulement s'il vient de l'autre membre, sans proposition Add, Remove ni GroupContextExtensions,
  et si **chaque** feuille nouvelle (UpdatePath) passe `certificat_attendu` avec l'`IK` de la feuille remplacée.

- [ ] Tests : `s_conv_identique_des_deux_cotes` (exportateur de l'époque 1 des deux côtés, inchangé après une
      mise à jour), `mise_a_jour_des_deux_cotes`, `commits_croises_premier_gagne`
      (A et B se mettent à jour, ordre du serveur A puis B : les deux finissent à la même époque, avec le Commit
      de A ; chez B `notre_abandonne: true`), `feuille_autre_ik_refusee` (`CertificatInvalide`),
      `proposition_add_refusee`, `gce_refusee`, `rejeu_ignore` (même message reçu deux fois : `Ignore` la
      seconde), `message_epoque_precedente_lu` (A écrit avec son Commit en attente, et B écrit croisé avec ce
      Commit : les deux messages arrivent après le Commit et sont lus), `commit_ancien_ignore`,
      `trames_recollees` (Commit de 3 trames par `sceller`, puis `recevoir_trame` ×3 : `EnCours`, `EnCours`,
      `Commit`), `retrogradation_refusee` (KeyPackage 0x0001 → `creer_conversation` refuse avec
      `suite_refusee`, suite vérifiée avant la credential ; Welcome d'un groupe 0x0001 → refusé ; message d'un
      autre groupe en 0x0001 → refusé, jamais lu ; nos KeyPackages n'annoncent que 0x004E). Le test écrit aussi
      un KeyPackage 0x0001 au certificat de B dans `engine/vectors/retrogradation-v1.json`
      (`SHH_GEN_TRANSPORT=1`), servi par T11.
- [ ] Échec, code, succès ; `cargo clippy` propre ; module wasm du salon reconstruit, `npm test` et
      `npm run check` verts. Commit « moteur : Commits de la conversation à deux ».

### Task 4: état exporté, point de reprise et retour (moteur)

**Fichiers** : `engine/salon/src/conversation.rs` ; créer `engine/salon/src/point.rs` ; tests
`engine/salon/tests/reprise_conversation.rs`.

**Produit** :
- `Conversation::exporter(&self) -> Result<Zeroizing<Vec<u8>>>`, `Conversation::importer(o: &[u8]) -> Result<Conversation>`
  (postcard, octet de version 1, comme `Salon::exporter` ; contient stockage MLS, Commit en attente, `s_conv`,
  certificat de l'autre, `Recollage4` en cours (T3) ; autre version ou octets faux : `etat_illisible`).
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
      `export_recollage_en_cours` (exporté entre la 1re et la 2e trame d'un Commit de 3, importé : les deux
      suivantes donnent `EnCours` puis `Commit`), `etat_illisible`, `identite_export_import` (un Welcome fait pour un KeyPackage d'avant l'export s'ouvre),
      `point_taille_fixe`, `point_autre_boite_refuse`, `retour_par_point`, `retour_autre_ik_refuse`,
      `retour_sans_retrait_refuse`, `point_autre_suite_refuse`.
- [ ] Échec, code, succès. Commit « moteur : état exporté, point de reprise, retour par commit externe ».

### Task 5: liaison wasm (site)

**Fichiers** : `engine/salon-wasm/src/lib.rs` (types neufs après `EtatEffacementBrut` et son commentaire, pas
au milieu) ; `web/src/contacts/moteur.ts` ; tests `web/src/contacts/moteur.test.ts`.

**Produit** (exports wasm, poignées comme l'étape 1 ; décision 24 : `k_trame` et `k_point` ne sortent jamais) :
- libres : `clesBoite(sConv)` → `{boite, ecriture}` (objet simple, sans clé ; sert au retour quand l'état est
  perdu), `jetonLecture(sConv, cleSignature)`, `empreinteLecteur`, `lireEnTete4` (→ volatil), `ouvrirTrame4(sConv, trame)`
  → `{volatil, minuteur, charge}` (rejeu des vecteurs `shc4-v1.json`) ; `revenir`.
- sur `Conversation` : `sConv` (pour le coffre privé), `boite`, `ecriture`, `lecture` (notre jeton de
  lecture), `lectureAutre`, `epoque`, `mettreAJour`, `sceller(enTete, mls)` → trames,
  `recevoirTrame(rang, trame)` et `recevoir` → `{sorte: "message"|"commit"|"en_cours"|"ignore", donnees?,
  deNous?, notreAbandonne?}`, `exporter`, `importer`, `point`.
- sur `IdentiteCompte` : `exporter`, `importer`.

- [ ] Tests : `transport-v1.json` et `shc4-v1.json` rejoués en TS, chaque section de refus parcourue en entier ;
      aller-retour `exporter`/`importer` d'une conversation et d'une identité ; `recevoir` d'un rejeu → `ignore` ;
      `sceller` puis `recevoirTrame` de l'autre côté → `message` ; `clesBoite(c.sConv)` égal à
      `{c.boite, c.ecriture}` ; aucun objet rendu ne porte la clé des trames ni celle du point.
- [ ] `npm test`, `npm run check`, build verts ; taille du module du salon notée (mesure de rapidité).
- [ ] Commit « wasm : transport des boîtes ».

### Task 6: boîtes (serveur, stockage)

**Fichiers** : créer `server/internal/boites/` (`boites.go`, `base.go`, `purge.go`, `trame4.go`
(`LireEnTete4`, ici et pas dans `salon`, qui reste intact), tests) ; `server/internal/config` (chemin
`messagerie.db`) ; `server/internal/annuaire/jetons.go` et `annuaire.go` (`DepenserJeton` exporté) ;
`server/internal/janitor/janitor.go` (`Boites(ctx, svc, now, every)`, sur le modèle de `Comptes`) et
`server/cmd/shhdrop/main.go` (ouverture de `messagerie.db`, `Purger` au démarrage puis au premier tour de chaque
jour UTC) ; `deploy/sauvegarder.sh` inchangé (vérifié par un test de script : `messagerie.db` jamais
sauvegardée).

**Tables** (`WITHOUT ROWID`) :
`boites(boite BLOB(16) PK, v BLOB(32) NOT NULL, cree INTEGER, dernier INTEGER, rang INTEGER, trou INTEGER, epoque INTEGER, point BLOB NULL)` ;
`lecteurs(boite, l BLOB(32), curseur INTEGER, PRIMARY KEY(boite, l))` ;
`trames(boite, rang INTEGER, jour INTEGER, id BLOB(16), trame BLOB(4140), PRIMARY KEY(boite, rang))`, index unique
`(boite, id)`. Jours depuis 1970 UTC ; aucune heure, aucun compte, aucune IP.

**Produit** (`type Service`, horloge injectée comme `annuaire`) :
- Annuaire : `func (s *Service) DepenserJeton(so Sorte, jeton []byte) error` (exporte `jetons.depenser`) ;
  `boites.Service` le reçoit injecté (`Depenser func(jeton []byte) error`, sorte `Demande` fixée par
  l'appelant).
- `Creer(ecriture [32]byte, lecteurs [][32]byte, jeton []byte) ([16]byte, error)` : boîte neuve contre un jeton
  `demande` **dépensé avant** la création (bases distinctes, pas de transaction commune : création ratée après
  dépense → jeton perdu, décision 25), ou lecteurs remplacés si elle existe (jeton non lu, non dépensé) ; un
  lecteur gardé garde son curseur, un nouveau part du dernier rang ; 1 à 200 lecteurs (`ErrRequete`).
- `Deposer(ecriture [32]byte, id [16]byte, trames [][]byte) (premier uint64, err error)` : 1 à 16 trames dont
  l'en-tête `SHC4` est valide (`LireEnTete4`, Go, mêmes refus que le moteur) et non volatil ; rangs consécutifs ;
  même `id` → même `premier`, rien d'ajouté ; `ErrBoite` (inconnue ou jeton faux, même erreur), `ErrPleine`
  (4 096 trames).
- `Verifier(ecriture [32]byte) ([16]byte, error)` : boîte de ce jeton si elle existe (`ErrBoite` sinon), sans
  rien écrire ; sert au volatil `0x04` (T7).
- `func LireEnTete4(t []byte) (volatil bool, err error)` (`trame4.go`) : le serveur ne lit que le bit volatil
  (minuteur scellé, décision 7).
- `Abonner(boite [16]byte, lecture [32]byte) (curseur uint64, trou bool, err error)` ; `Lire(boite, apres uint64, n int) ([]Trame, error)` ;
  `Acquitter(boite [16]byte, lecture [32]byte, rang uint64) error` (curseur croissant seulement) ; trames de rang
  ≤ min des curseurs effacées dans la même transaction.
- `PoserPoint(ecriture [32]byte, epoque uint64, p []byte) error` (65 536 o ; époque ≤ actuelle : refusé, rien ne
  change) ; `LirePoint(ecriture [32]byte) (uint64, []byte, error)`.
- `Purger(maintenant time.Time) error` : décisions 12 et 14.

- [ ] Tests : `TestBoiteDeriveeDuJeton` (vecteurs `transport-v1.json`), `TestCreationContreJeton`,
      `TestLecteursRemplacesCurseursGardes`, `TestDepotIdempotent`, `TestDepotAtomique16`, `TestDepot17Refuse`,
      `TestEnTeteInvalideRefuse` (tous les cas `"couche": "en-tete"` de la section `refus` de `shc4-v1.json` ;
      les cas `aead` sautés), `TestJetonDepenseAvantCreation` (jeton déjà dépensé : refus, rien de créé),
      `TestVerifierSansEcrire`, `TestVolatilJamaisRange`, `TestBoitePleine`,
      `TestEffaceQuandTousOntLu`, `TestCurseurNeReculePas`, `TestPurge30Jours` (jour J gardé à J+29, effacé à J+30),
      `TestTrouApresPurge`, `TestPointPlusHautGarde`, `TestBoite395Jours`, `TestBoiteJamaisUtilisee30Jours`,
      `TestColonnesBoites` (colonnes exactement celles ci-dessus), `TestJamaisSauvegardee` ; `janitor` :
      `TestBoitesAuDemarrageEtChaqueJour`.
- [ ] Bancs : `BenchmarkCreer`, `BenchmarkDeposer`, `BenchmarkAcquitter`, `BenchmarkLire`, `BenchmarkPoserPoint`,
      `BenchmarkLirePoint`, `BenchmarkPurger` (10 000 boîtes) ; chiffres notés.
- [ ] `go test -race ./internal/boites ./internal/annuaire ./internal/janitor` vert. Commit « serveur : boîtes de
      conversation ».

### Task 7: connexion unique et routes (serveur)

**Fichiers** : créer `server/internal/boites/protocole.go`, `connexion.go`, `relais.go`, tests ;
`server/internal/api/handlers_boites.go` ; `api/api.go` (enregistrement) ; `internal/limits/compte.go`
(`AllowConnexionBoites(ip) (rendre func(), ok bool)`, `AllowDepot` par connexion, `AllowCreerBoite(ip)`,
`AllowPoint(ip)` : par /64, clés HMAC du jour, mémoire, décision 26).

**Routes, toutes sans session** :
- `POST /api/boxes` `{ecriture, lecteurs[], jeton?}` (base64url) → `{boite}` (`Service.Creer`) ; 1 par seconde,
  rafale 30, par /64 (429 au-delà).
- `PUT /api/boxes/point` (octets : `ecriture (32) ‖ epoque u64 ‖ point (65 536)`) ; 2 par seconde, rafale 120,
  par /64 (429 au-delà) ; `POST /api/boxes/point/read`
  `{ecriture}` → octets `epoque ‖ point`, 404 si aucun.
- `GET /api/boxes/ws` : WebSocket binaire, entiers gros-boutistes, `SetReadLimit(66 300)`.

**Protocole** (client → serveur) : `0x01` abonner `n u16 ‖ n × (boite 16 ‖ lecture 32 ‖ depuis u64)`, n ≤ 64 par
message, 1 024 au total ; `0x02` déposer `id 16 ‖ ecriture 32 ‖ k u8 ‖ k × trame` ; `0x03` lu `boite ‖ lecture ‖ rang u64` ;
`0x04` volatil `ecriture ‖ trame` (`Service.Verifier`, puis `LireEnTete4` volatil ; relayé aux abonnés en
direct, jamais rangé). Serveur → client : `0x81` trame `boite ‖ rang u64 ‖ trame` (rang 0 : volatile) ; `0x82`
accusé `id ‖ premier u64` ; `0x83` refus `id ‖ code u8` (1 boîte, 2 pleine, 3 trame, 4 limite ; pour un `0x04`,
`id` = 16 zéros) ; `0x84` abonnement refusé `boite` (inconnue et jeton faux : même message) ;
`0x85` à jour `boite` (fin du rattrapage) ; `0x86` trou `boite`. Rattrapage puis direct sans trou ni doublon,
même écrivain à deux modes que `salon/connexion.go`, repris et non importé ; le commentaire du fichier dit
pourquoi en une ligne (pas de sièges ici, et les salons seront retirés plus tard, conception §13).

- [ ] Tests : `TestAbonnementRattrapagePuisDirect`, `TestAucunTrouNiDoublon` (dépôts pendant le rattrapage),
      `TestAccuseApresRangement` (l'accusé n'est envoyé qu'après la transaction), `TestRenvoiMemeRang`,
      `TestAbonnementRefuseIdentique` (boîte inconnue et jeton faux : mêmes octets),
      `TestTrouSignale`, `TestVolatilRelayeNonRange`, `TestVolatilBoiteInconnueRefuse` (`0x83`, `id` nul),
      `Test1025BoitesRefuse`, `TestLimiteDepots`, `TestLimiteCreerBoites`, `TestLimitePoint`,
      `TestHuitConnexionsParBloc`, `TestSessionJamaisLueBoites` (l'en-tête `X-Shh-Session` n'est lu par aucune
      route des boîtes, comme `TestSessionJamaisLueAilleurs`), `TestAucuneAdresseGardee`, `TestPointRoutes`.
- [ ] Bancs : `BenchmarkRouteCreer`, `BenchmarkRoutePoint`, `BenchmarkRouteLirePoint`, `BenchmarkRelais4`
      (une trame vers 2 et 200 abonnés) ; `TestMesurer` couvre les routes nouvelles.
- [ ] `go test -race ./internal/boites ./internal/api` vert. Commit « serveur : connexion unique des boîtes ».

### Task 8: état de l'appareil gardé (site)

**Fichiers** : `web/src/storage/idb.ts` (`putSi`), test `web/src/storage/idb.test.ts` ; `web/src/account/persist.ts` (fonctions
nouvelles, seul fichier qui nomme la base) ; créer `web/src/messagerie/etat.ts` ; tests
`web/src/messagerie/etat.test.ts`, `web/src/account/persist.test.ts` ; `web/src/contacts/contacts.ts` (l'état
en mémoire de l'étape 1 passe ici).

**Produit** :
- `idb.ts` : `Backend.putSi(id: string, rec: Rec, versionLue: number): Promise<boolean>` (une transaction
  `readwrite` : relit la version de `id` (0 si absent), écrit seulement si elle vaut `versionLue`) ; base
  toujours en version 1, aucun magasin neuf (décision 28).
- `persist.ts` : enregistrements de clés préfixées `messagerie/…` dans le magasin `entries` de `shhdrop-compte`,
  chiffrés AES-256-GCM par la clé non extractible existante, AD `"shhgone/v1/appareil" ‖ clé d'enregistrement` ;
  `lireMessagerie(cle: string): Promise<{ version: number; valeur: Uint8Array } | null>`,
  `ecrireMessagerie(cle: string, valeur: Uint8Array, versionLue: number): Promise<"ok" | "conflit">` (par
  `putSi`) ; effacé par « Se déconnecter » avec le reste.
- `etat.ts` : `ouvrirEtat(h): Promise<Etat | "autre_onglet">` (Web Locks `shhgone-messagerie`, `ifAvailable`) ;
  `Etat` garde l'identité exportée (T4), les empreintes de demandes vues, et par conversation : `ikAutre`,
  `boite`, `ecriture`, `lecture` (relus par le transport pour déposer et se réabonner), état MLS exporté,
  curseur, boîte d'envoi `{id, trames[], depuis, epoque, clair: Uint8Array | null}[]` (`clair` : le message en
  clair, `null` pour un Commit ; décision 23), `accepte: boolean`. `Etat.ecrire(conv, maj)` écrit conversation,
  curseur et boîte d'envoi **d'un bloc**. Les jetons non dépensés restent au plan B.
- `contacts.ts` : identité et KeyPackages relus de l'état au lieu d'être tirés à chaque page (limite « une page
  rechargée republie des KeyPackages neufs ») ; un Welcome fait pour une identité gardée s'ouvre après
  rechargement.

- [ ] Tests : `putSi_refuse_version_changee` (`idb.ts`), `cles_prefixees_messagerie` (aucun autre préfixe écrit),
      `chiffre_et_relu`, `conflit_de_version_refuse`, `second_onglet_refuse` (point d'attention 2),
      `onglet_gele_refuse` (verrou perdu, écriture avec une version ancienne → `conflit`),
      `deconnexion_efface`, `rechargement_garde_identite` (même clé d'appareil, Welcome ancien ouvert),
      `aucun_clair_dans_la_base` (ni `S_conv`, ni clé, ni texte, ni `clair` d'un envoi), `source-rules` inchangé
      (`indexedDB` toujours seulement dans les fichiers permis).
- [ ] `npm test`, `npm run check` verts. Commit « site : état de messagerie gardé sur l'appareil ».

### Task 9: transport du site

**Fichiers** : créer `web/src/messagerie/transport.ts`, `web/src/messagerie/api.ts` (routes de T7, sur le
modèle de `contacts/api.ts`) ; tests `web/src/messagerie/transport.test.ts` (faux WebSocket, horloge simulée) ;
`web/src/source-rules.test.ts` (règle resserrée, jamais relâchée : `WebSocket` hors de `salon/` permis
seulement dans `messagerie/transport.ts`, `new WebSocket` aussi ; `fetch` seulement dans `messagerie/api.ts` ;
aucun stockage navigateur dans `messagerie/`).

**Consomme** : `Etat` (T8), wasm (T5). **Produit** :
- `ouvrirTransport(d: { net: Net; etat: Etat; recevoir: (boite: string, rang: number, trame: Uint8Array) => Promise<void>; aJour: (boite: string) => Promise<void> })`
  → `{ abonner(boite, lecture, depuis), envoyer(boite, id): Promise<void>, lu(boite, rang), etatEnvoi(id): "envoi" | "depose" | "pas_encore_remis", fermer() }`.
- `envoyer(boite, id)` relit dans l'état gardé l'envoi `id` (trames) et l'`ecriture` de la conversation, et
  refuse un `id` absent de la boîte d'envoi gardée (invariant de la décision 10) ; retrait d'un envoi à son
  accusé `0x82`, ou quand une trame reçue (`0x81`) est identique, octet pour octet, à l'une de ses trames
  (décision 23).
- Reconnexion d'une boîte : abonnement, rattrapage jusqu'à `0x85`, puis `d.aJour(boite)` attendu (T10 y
  rechiffre ce qui a trop vieilli), puis seulement renvoi des envois restants de cette boîte.
- `recevoir` est attendu (état écrit) **avant** `lu` ; rang ≤ curseur ignoré ; `0x86` → `trou` remonté à T10.
- Reconnexion : 1 s doublée jusqu'à 60 s, remise à 1 s après 60 s de connexion stable ; abonnement de toutes
  les boîtes, par lots de 64.

- [ ] Tests : `rien_ne_part_avant_ecriture` (point d'attention 1 : `envoyer` d'un `id` absent de la boîte
      d'envoi gardée → refus), `renvoi_apres_coupure`, `renvoi_apres_rattrapage` (aucun `0x02` avant `0x85` puis
      `aJour` résolu), `trame_relue_retire_envoi`, `accuse_retire_envoi`, `pas_encore_remis_apres_10s`,
      `lu_apres_ecriture` (ordre : `recevoir` résolu, puis `0x03`), `rang_ancien_ignore`, `attente_doublee_60s`,
      `abonnement_par_lots_64`, `trou_remonte`, `source-rules` étendu (un `WebSocket` dans un autre fichier de
      `messagerie/` le fait échouer).
- [ ] `npm test`, `npm run check` verts. Commit « site : transport des boîtes ».

### Task 10: conversations sur le transport (site)

**Fichiers** : créer `web/src/messagerie/conversations.ts` ; `web/src/contacts/contacts.ts` (envoi et
acceptation ; seulement l'écriture d'un contact dans le coffre, `ajouterContact(ik, pseudo, verifie)`, tirée de
l'acceptation actuelle) ; `web/src/account/vaults.ts` (`CoffrePrive.conversations`, validé à la lecture comme
les autres listes) ; tests `web/src/messagerie/conversations.test.ts`, `web/src/account/vaults.test.ts`.

**Produit** :
- Coffre privé : `CoffrePrive.conversations?: { ik: string; sConv: string }[]` (hex, 32 o chacun ; décision 24),
  écrit à la création (A) ou à l'acceptation (B), **avant** tout dépôt dans la boîte.
- `envoyerDemande` (étape 1) crée aussi la boîte : `POST /api/boxes` avec les deux lecteurs et un jeton `demande`,
  conversation gardée `accepte: false`, puis dépôt de la demande ; A n'envoie rien dans la boîte avant
  l'acceptation (décision 17).
- `accepter` (B) : conversation gardée, abonnement, `Message::Profil` déposé, puis `mettre_a_jour` (décision 18).
- Réception chez A d'un `Profil` de `ikAutre` dans une conversation `accepte: false` (ici, dans
  `conversations.ts`) : `ajouterContact` (coffre), puis état gardé, « vérifié » si le QR de B avait été scanné.
- Réception : `recevoir` de T9 = `conv.recevoirTrame(rang, trame)` puis `Etat.ecrire` (état MLS et curseur d'un
  bloc). `notreAbandonne` → notre Commit retiré de la boîte d'envoi et `mettreAJour` refait.
- `ecrire(conv, octets, minuteur)` : `envoyer` MLS, `conv.sceller`, envoi gardé avec `epoque` et `clair`, puis
  `transport.envoyer(boite, id)`. Commit de soi à l'heure si actif (décision 13), point posé après chaque
  Commit fusionné.
- `aJour(boite)` (rappel de T9) : chaque envoi restant d'époque < `conv.epoque() − 1` est rechiffré depuis
  `clair` (nouvel `id`, ancien retiré, une seule écriture) ; un Commit restant d'une époque passée est retiré.
- `trou`, état illisible **ou absent** (base perdue, nouvel appareil) → `S_conv` relu du coffre,
  `clesBoite(sConv)`, point lu, `revenir`, nouveaux lecteurs posés.

- [ ] Tests : `acceptation_ecrit_le_contact_chez_A`, `qr_verifie_des_deux_cotes`, `rien_avant_acceptation`,
      `mise_a_jour_apres_acceptation`, `mise_a_jour_horaire_seulement_si_actif`, `point_apres_chaque_commit`,
      `retour_apres_trou` (point d'attention 3), `retour_sans_etat` (base vidée, coffre gardé : la conversation
      reprend), `s_conv_au_coffre_avant_depot`, `message_pendant_commit_lu` (écrit avec Commit en attente),
      `rechiffre_apres_deux_commits` (envoi d'époque n non déposé, l'autre fait 2 Commits : rechiffré, lu une
      fois), `mise_a_jour_refaite_si_perdue`, `contacts_apres_rechargement_continuent` (limite de l'étape 1 :
      plus de « déjà vue ») ; coupures avec faux moteur (décision 29) : `coupure_avant_ecriture` (page tuée après
      `mettreAJour`, avant l'écriture d'état : rien n'est parti, reprise à la même époque, nouveau Commit),
      `coupure_apres_accuse_avant_fusion` (le Commit relu par le flux est fusionné à la reprise).
- [ ] `npm test`, `npm run check` verts. Commit « site : conversations à deux sur les boîtes ».

### Task 11: bout en bout, « le serveur ne voit rien », documents

**Fichiers** : créer `web/e2e/transport.test.ts` ; étendre `web/e2e/compte-sees-nothing.test.ts` ;
`docs/conception/specs/2026-12-14-messagerie-design.md` §11 (déjà corrigé par ce plan, décision 27 : relu, rien
de plus sauf écart constaté) ; `docs/suivi/2026-12-14-liste-a-faire.md` §3 (limites levées cochées, renvoi au
plan B) ; `engine/vectors/README.md` (`transport-v1`, `shc4-v1`, `retrogradation-v1`) ; mesure de rapidité ;
ligne proposée pour `docs/regles-projet.md` (décision 16 : liste de ce que garde `shhdrop-compte`), donnée dans
le rapport, **non posée** sans le propriétaire.

- [ ] Deux comptes (passkeys simulées) : demande, acceptation par la boîte, A a B dans ses contacts, 20 messages
      dans chaque sens, une mise à jour croisée, tout reçu une fois et dans l'ordre.
- [ ] Coupures (point d'attention 1, liste-a-faire §4 « tue l'app pendant un commit ») par interception réseau
      (`page.routeWebSocket`) : page de A fermée de force (b) après l'écriture d'état, avant le dépôt (`0x02`
      retenu), (c) après le dépôt, avant l'accusé (`0x82` retenu) ; à chaque fois, rouverte, même époque que B
      et messages suivants lisibles des deux côtés. (a) et (d) sont prouvées par T10 (faux moteur, décision 29),
      sans point d'arrêt dans le code servi.
- [ ] B hors ligne pendant 15 messages de A, puis revient : tout arrive. Le cas des 30 jours n'a pas de mode
      d'essai côté serveur (aucune horloge réglable aujourd'hui) : il est prouvé par `TestTrouApresPurge` (Go,
      horloge injectée) et `retour_apres_trou` (TS) ; aucun réglage d'horloge n'est ajouté au binaire servi.
- [ ] Rétrogradation : réponse d'annuaire interceptée (`page.route`) qui sert pour B le KeyPackage 0x0001 de
      `engine/vectors/retrogradation-v1.json` (le vrai serveur le refuserait : `compte.KPTailleMin`) → A refuse
      de créer la conversation (`suite_refusee`), aucune boîte créée, aucun jeton dépensé.
- [ ] « Le serveur ne voit rien » (une vérification par ligne du §11 touchée) : aucune requête des boîtes ne
      porte de session, d'`IK`, de pseudo, de `S_conv`, de clé ni de texte ; toute trame fait 4 140 o, tout point
      65 536 o ; `messagerie.db` relue après l'essai : aucune donnée hors des colonnes de T6 ; le coffre privé
      envoyé au serveur reste chiffré (aucun `S_conv` en clair dans `PUT vault/private`).
- [ ] Locaux verts (`npm test`, `npm run check`, build, e2e des parties modifiées, `go test -race`, `cargo test`),
      push, suivi du workflow `ci` ; mesures avant/après notées. Commit « messagerie : transport, bout en bout ».

## Plan B (à écrire après le plan A)

Limites de l'étape 1 et de la conception qui ne tiennent pas dans le plan A :
- **Jetons** : lot obtenu à une heure tirée au hasard, gardé chiffré sur l'appareil (à ajouter à l'état de T8),
  dépensé plus tard.
- **Point de reprise des groupes** : époque 2^64−1 posée par un membre (décision 13).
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
