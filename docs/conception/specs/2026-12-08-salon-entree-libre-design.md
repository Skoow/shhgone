# Salon : entrée libre, invitation changée sans rien faire, mot de passe retrouvable — conception

Date : 8 décembre 2026 · Statut : **proposée, à approuver avant tout code** (changement du cœur du chiffrement des salons : numéro de décision au registre, revue de sécurité, vecteurs communs).
Amende la conception `2026-11-11-salon-v3-design.md` (§3.1, §3.6 « Règles retenues », §3.6.1, exigences 17, 22 et 24, §14.7, §15 C-F3, §18.2) et la spécification générale §39.13. Tout le reste est inchangé : trame SHC3 de 4 140 octets, suite 0x004E, OpenMLS =0.9.2, sièges, jetons, rattrapage, effacement.
Mise à jour du 24 décembre 2026 (décision du propriétaire ; revue `docs/conception/revues/2026-12-24-revue-openmls-0-10.md`) : OpenMLS =0.10.0, même suite sous le code 0x0011 ; la clé de retour suit le `DeriveKeyPair` de draft-ietf-hpke-pq (vecteurs `retour` de `salon-v4.json`). Les mentions 0x004E et 0.9.2 ci-dessous datent du 8 décembre.

Demandes du propriétaire du 8 décembre (`docs/suivi/reprise.md`, point 4, l. 60 et suivantes) :

1. **Entrée sans membre en ligne** : un invité entre quand il veut, même si personne n'est en ligne ; le créateur est membre d'office.
2. **Après une exclusion** : nouveau lien et nouveau mot de passe, visibles par l'admin dans « Salons » ; les membres non exclus n'ont rien à faire, même absents ; l'exclu ne peut jamais revenir seul.
3. **Mot de passe du salon retrouvable par l'admin** dans « Salons » : gardé seulement dans le coffre chiffré du compte, montré masqué avec « Afficher » et « Copier ».

## 1. Intention et pourquoi

Aujourd'hui, un invité ne peut entrer que si un membre est en ligne pour l'ajouter (Commit + Welcome). Le propriétaire : « tu ne sais pas quand la personne va rejoindre, il faudrait que tu restes en ligne tout le temps ». Un salon où l'on attend quelqu'un qui n'est pas là est perçu comme cassé. De même, après une exclusion, un membre absent revient aujourd'hui avec l'ancienne clé et ne peut plus rien lire (manque signalé en C-F3) ; et l'admin qui a perdu le mot de passe ne peut pas le redonner.

But : l'entrée, le retour et le changement d'invitation se font **sans personne en ligne**, avec les mêmes garanties qu'aujourd'hui : le serveur ne voit rien, l'arrivant ne lit rien d'avant son arrivée, l'exclu ne lit rien après son exclusion.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- O1. Un invité muni du lien et du mot de passe entre seul, en quelques secondes, à toute heure.
- O2. Le créateur est dans le groupe dès la création (couronne, « en ligne » dans la liste de droite).
- O3. Après une exclusion ou un « Nouveau lien d'invitation » : nouveau lien et mot de passe tirés sur l'appareil du créateur, gardés dans son coffre, montrés dans « Salons » ; chaque membre restant qui a gardé son retour (compte) ou son état (appareil) passe à la nouvelle invitation sans geste.
- O4. L'exclu ne revient jamais avec ce qu'il sait (ancien lien, ancien mot de passe, ancien jeton, ancienne description du groupe).
- O5. Le mot de passe du salon est retrouvable par l'admin (avec un compte), jamais par le serveur.
- O6. Mêmes résultats sur le site et dans les futures apps (moteur Rust commun, vecteurs communs).

**Non-objectifs**
- Faire revenir sans nouvelle invitation un membre qui n'a **ni compte ni état gardé** (autre appareil sans compte, navigation privée) : il redemande le lien, comme aujourd'hui.
- Faire revenir sans nouvelle invitation quelqu'un qui a choisi « Quitter » (question Q1).
- Relire les messages d'avant son arrivée ou d'avant son retour sans état (inchangé, confidentialité persistante).
- Co-administrateurs (Q-SAL11, toujours reporté).

**Anti-objectifs (ce qu'on refuse de faire pour y arriver)**
- Aucun ajout fait par le serveur ni aucun membre « robot » tenu par le serveur : il lui faudrait des clés du groupe.
- Aucune clé privée de feuille fabriquée par quelqu'un d'autre que son titulaire (pas de places « pré-ajoutées »).
- Aucun GroupInfo en clair sur le serveur.
- Aucune crypto maison : seulement OpenMLS (external commit, GroupInfo), HPKE (RFC 9180) par le fournisseur d'OpenMLS, XChaCha20-Poly1305, HKDF-SHA-256 et Ed25519 de RustCrypto, déjà dans l'arbre.

## 3. Contraintes (règles du projet)

- Le serveur ne reçoit ni ne garde aucun contenu, nom, clé secrète ni mot de passe en clair ; test bloquant « le serveur ne voit rien » (`web/e2e/salon-sees-nothing.test.ts`) étendu à tout ce qui est nouveau.
- OpenMLS =0.9.2 épinglé (`engine/salon/Cargo.toml:24`, `engine/Cargo.lock` : `openmls 0.9.2`, `openmls_traits`, `openmls_rust_crypto`, `openmls_basic_credential` 0.6.0), sur RustCrypto, jamais libcrux. Aucune crate nouvelle.
- Tout dans le moteur Rust (`engine/salon`), rien qui ne marche que dans un navigateur (D42-20). Vecteurs communs dans `engine/vectors/salon-v4.json`.
- Aucune adresse IP enregistrée ; rien de nouveau dans les journaux.
- ~~Plafond du module du salon : 435 000 octets brotli~~ (chiffre déjà périmé : 475 000 le 8 décembre). **Plus de plafond bloquant depuis D42-112** (9 décembre) : `web/scripts/check-dist.mjs` affiche le poids, tout ajout de code OpenMLS reste mesuré. Mesure du 9 décembre : 467 877 o avant ce changement, 479 743 o avec le seul chemin d'external commit et HPKE.
- Avec un compte seulement, « Salons » garde quelque chose (D42-73) ; sans compte, rien n'est gardé.

## 4. Existant (lu dans le code et les conceptions)

**Conception.** `2026-11-11-salon-v3-design.md` l. 34 (§3.1) : « le nouveau publie un KeyPackage ; un membre en ligne l'ajoute (Commit + Welcome) ». L. 74 (« Règles retenues ») : « arbre dans le Welcome, aucun GroupInfo publié, **external commits refusés** ; […] si personne n'est en ligne, l'arrivant attend (« En attente d'un participant en ligne ») ». L. 154 (exigence 17) : groupe orphelin « à spécifier ». L. 159 (exigence 22) et §14.7 (l. 493) : un renouvellement recrée le groupe, et le créateur doit être en ligne. L. 163 (exigence 24) et §15 C-F3 (l. 522 à 527) : exclusion → retrait MLS → message `rotation` (K_maître_s') envoyé dans le groupe par le créateur → refondation ; **manque signalé** l. 526 : un membre absent pendant la rotation revient avec l'ancienne K_maître_s et ne peut plus rien. §18.2 (l. 705) : retour = `{ jeton, siege, kMaitre, pseudo, couleur }` et le lien, « **jamais le mot de passe** » (D42-69, D42-70 ; registre `2026-11-03-shhdrop-design.md` l. 2708).

**Moteur.** `engine/salon/src/groupe.rs` l. 1-3 : « aucun GroupInfo publié, aucun external commit ni aucune proposition ». L. 727-747 : groupes créés avec `use_ratchet_tree_extension(true)`, `PURE_CIPHERTEXT_WIRE_FORMAT_POLICY`, `max_past_epochs(1)`. L. 1524 : `.create_group_info(false)` à chaque Commit. L. 1894-1896 : tout message en clair (« dont external commit ») et tout GroupInfo reçus sont refusés (`MlsInvalide`). `politique.rs` l. 30-37 : `interdit` couvre `ExternalInit`. Clés : `cles.rs` l. 8-17 (étiquettes `shhdrop/v2/salon/*` ; `K_trame` et `tag_salon` tirés de `K_salon`). Découpage : `trame.rs` l. 205-212, 16 morceaux de 4 082 octets, `MAX_MLS` = 65 312 octets.

**Serveur.** Routes `server/internal/api/handlers_salon.go` l. 40-48. `rejoindre` (l. 263-334) donne jeton, siège, `seq`, `nonce_arrivée`. `exclure` (l. 468-522) et `server/internal/salon/exclusion.go` (`ExclureReq` l. 14-24, `Exclure`) : une transaction remplace `access_v`, `proof_v`, `salt`, `rotation_r`, révoque le jeton de l'exclu (gardé révoqué jusqu'à la fin), libère son siège et diffuse `0x09`. Les jetons des autres membres restent valables. Accueil : 0x0D au rang `max(depuis, rang d'émission du jeton)` (`connexion.go` l. 280-282). 20 sièges (`salon.go` l. 26).

**Site.** `web/src/salon/exclusion.ts` l. 29-63 : à l'exclusion, nouveau `K_lien'`, **mot de passe généré** et sel sont **déjà** tirés sur l'appareil du créateur. `salon.svelte.ts` l. 2252-2264 : la nouvelle invitation n'est qu'affichée (`vue.nouvelleInvitation`), le mot de passe n'est gardé nulle part. À la création, le mot de passe est aussi généré (`salon.svelte.ts` l. 742 : `generatePassword()`), jamais choisi par la personne. Type `Retour` : `web/src/storage/partages.ts` l. 60-62 ; coffre : `web/src/account/sync.ts` l. 5-7 et 51-59. Textes d'attente : `web/src/i18n/fr.ts` l. 1593, 1659-1660. Un enregistrement serveur inconnu est ignoré par le client (`web/src/salon/protocole.ts` l. 5).

**OpenMLS 0.9.2 permet l'entrée par external commit** (vérifié dans les sources du registre) :
- `MlsGroup::external_commit_builder()` → `ExternalCommitBuilder` (`group/mls_group/commit_builder/external_commits.rs` l. 72-84), réglages `with_config`, `with_aad` (l. 113-123), `build_group(provider, VerifiableGroupInfo, CredentialWithKey)` (l. 139) qui exige l'extension `ExternalPub` (l. 182-187, sinon `MissingExternalPub`) et l'arbre (dans le GroupInfo ou par `with_ratchet_tree`), puis `CommitBuilder::finalize(provider)` (l. 371) qui rend le groupe **déjà fusionné** et le Commit. `join_by_external_commit` est déprécié depuis 0.7.1 (`creation.rs` l. 93) : ne pas l'utiliser.
- Un external commit est **toujours** un `PublicMessage` (l. 113-117) ; il ne porte en ligne que `ExternalInit`, des PSK et **un seul retrait automatique : la feuille qui a la même clé de signature** que l'arrivant (l. 255-265). On ne peut pas y retirer d'autres feuilles.
- Les membres le traitent malgré `PURE_CIPHERTEXT` : la vérification de format entrant est sautée pour les messages « externes » (`processing.rs` l. 316-325, `is_external` dans `framing/message_in.rs` l. 216-227, qui couvre `Sender::NewMemberCommit`). À prouver par un test (§10).
- GroupInfo : `MlsGroup::export_group_info(crypto, signer, with_ratchet_tree)` (`exporting.rs` l. 234), qui ajoute lui-même `ExternalPub` ; tout membre peut l'exporter, signé par sa feuille.
- HPKE : `hpke_seal`, `hpke_open`, `derive_hpke_keypair` du trait `OpenMlsCrypto` (`openmls_traits` 0.6.0, `crypto.rs` l. 119, 130, 165), fournis par `openmls_rust_crypto` (hpke-rs sur RustCrypto, X-Wing compris).

## 5. Approches

### A. External commit et description du groupe déposée chiffrée (recommandée)

Après chaque Commit gagnant, son auteur dépose sur le serveur la **description** du groupe (GroupInfo signé avec l'arbre et `ExternalPub`), chiffrée par une clé tirée de `K_salon` (donc du lien et du mot de passe). L'arrivant prend un siège (`join`, inchangé), lit la description, et entre seul par un external commit, envoyé comme une trame de son siège. Chaque membre le vérifie avant fusion (siège attesté, `nonce_arrivée` annoncé).
- Pour : norme MLS (RFC 9420 §12.4.3.2), API d'OpenMLS épinglée, aucune clé privée partagée, le serveur reste aveugle, le « groupe orphelin » disparaît (§7.8), le renouvellement n'a plus à recréer le groupe (§7.9).
- Contre : quiconque a le lien et le mot de passe **et** un siège entre sans validation humaine (c'est la demande) ; le serveur garde un blob de 64 Kio par salon et apprend à peu près quand ont lieu les Commits (§8) ; nouveau code de politique (external commit) à relire ; taille du module à mesurer.

### B. Places pré-ajoutées ou Welcomes pré-calculés (écartée)

Un Welcome se chiffre pour la clé d'initialisation **du KeyPackage de l'arrivant**, qui n'existe pas avant son arrivée : on ne peut pas le pré-calculer. La seule variante faisable : un membre fabrique d'avance N « places » (paires de clés tirées par lui), les ajoute au groupe, et dépose leurs clés privées chiffrées sous une clé tirée du lien et du mot de passe.
- **Rejet (critique, confidentialité)** : une place est membre dès son ajout ; toute personne qui a le lien et le mot de passe (invité qui n'est jamais entré, exclu avant la rotation) **lit toute la conversation depuis l'ajout de la place, sans prendre de siège, sans 0x02, invisible des membres**. L'arrivant lirait aussi ce qui précède son arrivée. Les codes de vérification ne prouveraient plus rien (clé fabriquée par un autre).

### C. Ajout par le serveur, ou membre toujours en ligne (écartée)

- Le serveur ne peut pas faire un Commit : il faut les secrets de l'époque. Le faire « expéditeur externe » (RFC 9420 `external_senders`) ne sert à rien : sa proposition d'ajout doit encore être validée par le Commit d'un membre en ligne.
- Un appareil toujours en ligne (onglet du créateur, appli en arrière-plan, ou robot sur le serveur) : impossible sur le site, non garanti sur téléphone, et interdit sur le serveur (il tiendrait les clés du groupe).

**Recommandation : A**, avec la remise de la nouvelle invitation par « colis » chiffré par siège (§7.6), et les règles ci-dessous.

## 6. Clés et formats (approche A)

HKDF-SHA-256 à sel vide, comme les autres dérivations du salon (`cles.rs`). Nouvelles étiquettes en `v4` : elles ne servent qu'aux salons de ce protocole.

| Élément | Dérivation ou contenu | Où il vit |
|---|---|---|
| `K_desc` | HKDF(`K_salon`, « shhdrop/v4/salon/description »), 32 o | appareils des membres ; jamais envoyée |
| Description | `"SHD4"` (4) ‖ nonce (24, aléatoire) ‖ XChaCha20-Poly1305(`K_desc`, nonce, `O`, AD = « shhdrop/v4/salon/description » ‖ `tag_salon` (16) ‖ `R_d` (8)) ; `O` = len GroupInfo (4) ‖ GroupInfo MLS (arbre et `ExternalPub` compris) ‖ len carnet (2) ‖ carnet (profils signés, §5.3 de la v3) ‖ zéros ; **65 536 o en tout, toujours** | serveur (chiffrée), un exemplaire par salon |
| `graine_retour` | 32 o aléatoires, une par titulaire de siège (gardée à travers les rotations et les reprises) | état gardé de l'appareil (§5.3 v3), retour du coffre (champ nouveau) |
| Clé de retour | `derive_hpke_keypair`(HPKE de la suite 0x004E : X-Wing, HKDF-SHA-384, AES-256-GCM ; IKM = HKDF(`graine_retour`, « shhdrop/v4/salon/retour/hpke »)) ; publique 1 216 o | publique : serveur, avec sa signature ; privée : jamais gardée, refaite depuis la graine |
| Signature de la clé de retour | Ed25519 de la **feuille MLS** du titulaire sur « shhdrop/v4/salon/retour » ‖ 0x00 ‖ `clé_rôle` (32) ‖ siège ‖ `nonce_arrivée` ‖ clé publique | serveur |
| Colis de rotation | HPKE mode base vers la clé de retour du siège, info = « shhdrop/v4/salon/colis » ‖ `clé_rôle` ‖ siège ‖ `n` (4), clair = `n` (4) ‖ `K_maître_s'` (32) ; puis Ed25519 de la **clé de rôle** sur « shhdrop/v4/salon/colis-signe » ‖ 0x00 ‖ `clé_rôle` ‖ siège ‖ `n` ‖ enc ‖ chiffré ; 1 120 + 52 + 64 = **1 236 o, toujours** | serveur, un par siège restant |

- `clé_rôle` (clé publique de rôle du créateur, `cle_publique_role(S_gestion)`) est stable à travers les rotations : chaque membre la connaît (identifiant du groupe). C'est elle, et non `tag_salon`, qui lie clés de retour et colis au salon, car le membre absent ne connaît pas encore le nouveau `tag_salon'`.
- `R_d` : rang (`seq`) jusqu'auquel le déposant a tout traité quand il a exporté le GroupInfo, à son époque courante. Le mettre dans l'AD empêche le serveur de le changer.
- Taille : un GroupInfo avec arbre à 20 membres en 0x004E est estimé à environ 54 Ko (le Welcome de 4 arrivants à 20 membres mesure environ 59 Ko, v3 §3.6). Le carnet ajoute environ 3 Ko. **À mesurer avant d'écrire le format** (test du pire cas : 20 feuilles, arbre avec trous et feuilles non fusionnées). Si la marge est trop faible, on porte la description à 2 × 65 536 o (le serveur la garde de toute façon à taille fixe).

## 7. Détail de l'approche recommandée

### 7.1 Création : le créateur est membre d'office

1. `POST /api/rooms` (inchangé), puis `join` du siège 0 avec `X-Shh-Manage` (inchangé), puis `Salon::creer(…, createur = true, S_gestion)` (inchangé, clé de rôle).
2. Le créateur dépose la première description (`PUT /api/rooms/description`, §7.4) et publie sa clé de retour. La page « Salon prêt » n'apparaît **qu'après** ces deux dépôts (sinon : « Réessayer »). L'encart « Entrez dans le salon maintenant… puis dès qu'un membre est en ligne » est retiré ; le créateur apparaît dans la liste de droite avec la couronne.
3. Salon créé mais page fermée avant le dépôt : à sa prochaine ouverture (« Salons »), le créateur dépose. D'ici là, un invité voit « Le salon n'est pas encore prêt : son créateur doit l'ouvrir une fois. » (cas rare, borné à quelques secondes en usage normal).

### 7.2 Entrée d'un invité

1. `join` (inchangé) : siège, jeton, `nonce_arrivée` ; le serveur diffuse `0x02`.
2. WebSocket : accueil avec `depuis` ≥ **plancher des trames** du jeton = `R_d` de la description courante au moment du `join` (au lieu du rang d'émission du jeton ; le plancher des pièces, lui, ne change pas). L'arrivant passe toutes les trames à `recevoir_trame` dès la création de son `Salon`, comme aujourd'hui.
3. `GET /api/rooms/description` → (`R_d`, blob). Le moteur ouvre (`K_desc`, AD avec `tag_salon` et `R_d`), vérifie la suite (0x004E), l'identifiant du groupe (`tag_salon` ‖ 0 ‖ `clé_rôle`), la feuille du créateur (siège 0, clé de rôle) et que les (siège, `nonce_arrivée`) de l'arbre ne contredisent pas la liste `0x0D` : **les mêmes contrôles qu'au Welcome** (v3 §3.6.1 l. 100), puis le carnet (signatures des feuilles).
4. Le moteur construit l'external commit : `ExternalCommitBuilder::new().with_config(config_jonction()).with_aad(vec![drapeaux])`, `build_group(…, CredentialWithKey { credential = (siège, nonce_arrivée), clé de signature })`, capacités `0xF5A1` et `0xF5A2` dans les paramètres de la feuille, puis `finalize`. Le groupe obtenu reste **provisoire** : rien n'est envoyé ni exporté (`commit_en_cours`) jusqu'à l'écho.
5. L'external commit part comme trame de contrôle (`EN_TETE_CONTROLE`, découpée si besoin). À son écho : s'il est le premier Commit de l'époque E dans l'ordre `seq` (§7.3), l'arrivant est membre à E+1 ; il dépose aussitôt la description de E+1, publie sa clé de retour signée, envoie son carnet. Sinon, il jette le groupe provisoire (stockage effacé) et recommence au point 3.
6. Si l'arbre contient des feuilles à retirer (sièges partis ou exclus, ancienne feuille d'une reprise : `a_retirer`), l'arrivant fait **tout de suite** un Commit de retrait (`retirer` ou `renouveler`, qui les retirent d'office) ; `envoyer` reste refusé avant (`retrait_en_attente`, inchangé). Raison : OpenMLS ne laisse pas retirer ces feuilles dans l'external commit (§4). Conséquence : une feuille à retirer reçoit les secrets de l'époque E+1, où rien n'est chiffré que ce Commit de retrait.

### 7.3 Course de deux arrivants (ou d'un arrivant et d'un membre)

- Règle inchangée, appliquée par tous de la même façon : **le premier Commit d'une époque dans l'ordre `seq` gagne**, interne ou externe.
- L'arrivant voit tout depuis `R_d` (point 2 de §7.2). L'en-tête MLS d'un `PrivateMessage` (identifiant du groupe, époque, type de contenu) et celui d'un `PublicMessage` sont lisibles sous `K_trame` : il sait donc, sans pouvoir le déchiffrer, si un Commit de l'époque E d'un autre siège précède le sien. Si oui, il a perdu, attend la description suivante (enregistrement `0x12`, §7.4, ou au plus 10 s puis nouvelle lecture) et recommence avec un délai aléatoire de 0 à 500 ms (`crypto.getRandomValues` ; aléa du système dans les apps).
- Limite (29 décembre) : l'arrivant ne lit que l'en-tête. Un Commit de l'époque E que tous les membres refusent (son auteur n'a pas encore vu un départ), rangé avant le sien, lui fait croire qu'il a perdu alors que les membres l'ont fait entrer. Il se rattrape seul : un membre en ligne redépose la description (4 à 6 s), l'arrivant recommence avec elle et sa nouvelle feuille remplace l'ancienne. Sans membre en ligne, il attend le premier qui revient, et l'écran le lui dit. Garder le groupe provisoire jusqu'à une trame lisible toucherait à la sécurité de l'entrée : écarté.
- Un membre dont le Commit perd contre un external commit reçoit `CommitPerdu` et rejoue son intention (inchangé).
- 19 membres qui entrent à la fois (après une rotation, §7.6) : au plus 19 tours successifs, chacun d'environ un aller-retour et un traitement de Commit ; quelques secondes.
- Description périmée (déposant parti avant son dépôt) : tout membre, à la fin de son rattrapage (pong), compare `R_d` stocké au rang du Commit qui a ouvert son époque ; s'il est plus ancien, il redépose. Le serveur garde le plus grand `R_d` (à égalité, le premier).
  *(Modifié à la réalisation, 9 décembre, D42-113, à confirmer par le propriétaire : à égalité, **le dernier remplace**. Un pseudonyme donné après le dépôt de l'époque (la créatrice le donne au clic « Entrer », l'invité après avoir pris sa place) ou changé n'aurait sinon été vu d'aucun arrivant tant qu'aucun membre n'est en ligne. Chaque membre redépose quand son profil signé (`carnet`) est accepté. Un `R_d` plus petit reste refusé ; aucun pouvoir nouveau : tout membre pouvait déjà déposer une description à un `R_d` plus grand. Reste : deux redépôts croisés peuvent laisser un carnet sans le dernier changement de l'un, jusqu'au prochain dépôt.)*

### 7.4 Ce que le serveur garde et voit

| Route ou enregistrement | Qui | Corps | Serveur |
|---|---|---|---|
| `PUT /api/rooms/description` | `X-Shh-Membre` | `R_d` (8) ‖ blob (65 536) | accepte si `R_d` ≤ dernier rang attribué et > `R_d` gardé (sinon 409 `stale`) ; remplace ; diffuse `0x12` |
| `GET /api/rooms/description` | `X-Shh-Membre` | — | `R_d` ‖ blob, ou 204 sans corps (aucune ; décision 34 du 16 décembre 2026, 404 `no_description` avant) |
| `0x12` description à jour (serveur → client) | tous | `R_d` (8), sans rang, 17 o | ignoré par les anciens clients (`protocole.ts` l. 5) |
| `PUT /api/rooms/return-key` | `X-Shh-Membre` | clé publique (1 216) ‖ signature (64) | gardée pour le titulaire du jeton |
| `GET /api/rooms/return-keys` | `X-Shh-Manage` (`J_gestion`) | — | liste (siège, `nonce_arrivée`, clé, signature) des titulaires présents |
| `POST /api/rooms/exclude` (étendu) | `X-Shh-Manage` | + `description` (blob) + `colis` [{siège, nonce, blob 1 236 o}] | tout dans la même opération que la rotation ; `R_d` = rang du `0x09` |
| `GET /api/rooms/parcel` | `X-Shh-Membre` | — | colis du titulaire, ou 404 |

- **Stockage** : description dans `salons/{id}.desc`, taille fixe, AES-256-GCM sous la clé du salon côté serveur, AD « shhdrop/salon/description/v1 », écrite à côté puis renommée après `fsync`, écrasée d'aléa et supprimée à la fin du salon. Clés de retour et colis dans la ligne de reprise chiffrée (tête de reprise version 6), oubliés quand le siège est libéré ou le salon fini. Mémoire : 64 Kio par salon, plus 20 × 2,5 Ko.
- **Ce que le serveur voit** : des blobs chiffrés de taille fixe ; l'heure de chaque dépôt (donc, à quelques secondes près, l'heure de chaque Commit : arrivées, départs, renouvellements horaires) ; `R_d` ; une clé **publique** de retour par titulaire, tirée au hasard pour ce salon, sans lien avec un compte ni avec un autre salon. Jamais `K_desc`, le GroupInfo, l'arbre, le nom du salon, les pseudonymes, `K_maître_s'`, la graine ni le mot de passe.
- **Accès** : description, colis et clé de retour seulement pour un jeton valable de ce salon ; jeton révoqué (exclu) : 403 `excluded` ; inconnu : 404. Cadence : un dépôt de description par seconde et par siège (rafale de 5), dans les limites existantes.

### 7.5 Lien de l'arrivant à son siège, vérification par chaque membre

Politique (`politique.rs`) étendue au `Sender::NewMemberCommit`, vérifiée **avant fusion** par chaque membre, en direct comme au rattrapage (annonces avant trames, exigence serveur 3, donc aussi par un membre qui revient plus tard) :
- propositions permises : `ExternalInit` (une) et le retrait automatique d'**une** feuille de même clé de signature ; PSK, ajouts, toute autre proposition : refus (`commit_refuse`) ;
- la credential de la feuille ajoutée porte (siège, `nonce_arrivée`) = **annonce courante** du siège (`0x02` ou `0x0A`), non marquée partie ni exclue ; le siège attesté de la trame = siège de la credential. Ensemble, ils remplacent « la clé du KeyPackage publié par le siège même » : la feuille est signée par sa clé, la trame vient de ce siège, le `nonce_arrivée` (signé dans la credential) dit de quelle arrivée il s'agit ;
- clé de rôle admise seulement au siège 0 ; un retour du créateur sans état retire d'office son ancienne feuille (même clé : retrait automatique d'OpenMLS), d'où `createurRevenu` (inchangé) ;
- une seconde feuille du même siège n'est admise que si l'autre est dans `a_retirer` (ancienne feuille d'une reprise) ;
- **exception à la priorité du retrait** pour l'external commit seul (il ne peut pas retirer, §4) ; elle reste pour tout autre Commit, et `envoyer` reste refusé tant que `a_retirer` n'est pas vide ;
- durée de vie (0, u64::MAX), suite 0x004E, capacités `0xF5A1` et `0xF5A2`, sinon refus.

Dans le moteur, `recevoir_trame` (`groupe.rs` l. 1894-1896) accepte un `PublicMessage` **seulement** s'il est un Commit de `Sender::NewMemberCommit` dont l'AD = drapeaux ; tout autre message en clair reste refusé.

### 7.6 Exclusion et nouvelle invitation, sans rien à faire pour les autres

Chez le créateur, en ligne et à jour (rattrapage fini), en un seul geste « Exclure » (ou « Nouveau lien d'invitation ») :
1. Comme aujourd'hui (`exclusion.ts`) : `K_lien'`, mot de passe généré, sel, `K_mdp'`, `K_maître_s'`, clés'.
2. Nouveau groupe G' créé par le créateur seul (même clé de rôle, donc même code de vérification), description de G' scellée sous `K_desc'`.
3. `GET /api/rooms/return-keys` ; pour chaque siège restant (jamais l'exclu) dont la signature est valable avec la clé de la feuille de ce (siège, `nonce_arrivée`) dans **son** arbre courant : un colis (`n` = `r` de cette rotation).
4. `POST /api/rooms/exclude` avec description et colis. Le serveur fait **tout ou rien** : rotation en base, exclu révoqué, description et colis rangés, puis `0x09`. Réponse perdue : relire `GET /api/rooms/manage` (qui rend `rotation_r`) avant de recommencer.
5. Le créateur passe dans G' et range le nouveau lien **et le nouveau mot de passe** dans l'entrée du salon de son coffre (§7.10). Il voit la liste des sièges qui n'ont pas pu recevoir de colis (pas de clé de retour valable) : « Ces participants devront recevoir le nouveau lien : … ».

Chez chaque membre restant, en ligne ou plus tard à son retour (son jeton reste valable) :
1. Au `0x09` (en direct ou au rattrapage) : `marquer_exclu` (inchangé), puis `GET /api/rooms/parcel`.
2. Le moteur vérifie la signature de rôle, ouvre le colis avec la clé de retour refaite depuis `graine_retour`, vérifie `n` = `r` du dernier `0x09` et > `n` de la dernière rotation acceptée, met à zéro le clair après `clesDepuisMaitre`.
3. Il lit la description de G', vérifie l'identifiant (`tag_salon'` ‖ 0 ‖ `clé_rôle`) et la feuille du créateur, entre par external commit **avec la même identité** (même code de vérification, comme `refonder`), puis jette l'état de l'ancien groupe.
4. Son retour (coffre) prend `K_maître_s'` ; son état gardé est réécrit sous la nouvelle époque.

- Plusieurs rotations pendant une absence : seul le dernier colis compte (il porte la dernière clé ; la clé de retour ne change pas).
- Le message MLS `rotation` n'est plus envoyé dans un salon v4 : une seule voie pour tous (le colis), plus simple, et la clé ne voyage jamais dans l'ancien groupe. Le moteur continue de l'accepter dans un groupe v3 (§7.11).
- **L'exclu ne revient jamais seul** : ancien `K_accès_s` et ancienne preuve refusés (`access_v`, `proof_v` changés en base) ; jeton révoqué jusqu'à la fin (WebSocket 4002, description, colis et clé de retour 403) ; aucun colis pour lui ; G' est sous `K_desc'` et `K_trame'`, qu'il ignore ; il n'a aucune feuille de G'.
- Membre sans compte et sans état gardé, ou arrivé sans avoir encore publié sa clé de retour : il ne reçoit rien ; à son retour, « L'invitation de ce salon a changé. Demandez le nouveau lien à son créateur. » (texte de C-F3 repris).
  *(Précisé à la réalisation, 9 décembre, D42-113 : un membre **avec compte** revenu sans état gardé (autre appareil, état effacé) après une rotation faite pendant son absence reçoit aussi ce texte : le colis ne s'ouvre qu'avec un état qui connaît la clé de rôle et a vu le `0x09` ; il voit le `0x09` au rattrapage, la description de G' lui est illisible, et il s'arrête au lieu d'attendre. Avec son état gardé, il suit seul.)*

### 7.7 Mot de passe retrouvable par l'admin

- Gardé **seulement** dans l'entrée `salon` (salons créés) du coffre privé du compte, **scellé** avec le retour et le nom (clé `K_L`, conception du compte §5.7), et dans la base chiffrée `shhdrop-partages` pendant la session (même scellé) ; effacé avec l'entrée. Jamais dans une entrée `rejoint`, jamais sans compte (D42-73), jamais envoyé au serveur.
- « Salons » : lien d'invitation et mot de passe sur deux lignes ; mot de passe masqué (`••••••`), boutons « Afficher » (bascule, remasqué en quittant la page) et « Copier » ; « Copier l'invitation » copie le lien seul (deux moyens différents, conseil gardé en petit italique).
- Mis à jour à chaque rotation (§7.6 point 5). Salon créé avant ce changement : « Mot de passe non gardé (salon créé avant le 8 décembre). » et le bouton « Nouveau lien d'invitation ».
- **Revient sur §18.2 de la v3 (« jamais le mot de passe »)** : à inscrire au registre. Le risque ajouté est faible : l'entrée garde déjà le lien et `K_maître_s` (dans le retour), qui donnent la même entrée ; le mot de passe est toujours généré, jamais réutilisé ailleurs.

### 7.8 Salon vide puis rechargé (exigence 17 de la v3)

Le groupe ne vit plus seulement dans les appareils en ligne : la description suffit pour entrer. Tous les membres partis sans état gardé reviennent chacun par external commit, dans n'importe quel ordre, sans le créateur. Description absente ou illisible (dépôt jamais fait, fichier abîmé) : le premier membre en ligne qui a un état à jour redépose (tout membre peut exporter un GroupInfo) ; si aucun membre n'a d'état, le créateur refonde (repli actuel). L'exigence 17 est close par cette règle.

### 7.9 Renouvellement du salon (`0x10`)

**Proposition (change §14.7 et l'exigence 22 de la v3, question Q3)** : le groupe n'est plus recréé au renouvellement. Les Commits effacés ne servent plus à personne : l'arrivant entre par la description, que le serveur garde au renouvellement. Le créateur, en ligne puisqu'il renouvelle, redépose la description avec `R_d` = départ. Gains : plus de dépendance au créateur pour reconstituer le groupe, codes de vérification inchangés, plus de « groupe orphelin » après un renouvellement fait depuis un autre appareil.

### 7.10 Coffre et retours

- `Retour` (`partages.ts` l. 62) gagne `graineRetour` (base64url, 32 o) ; coffre (`sync.ts`) : champ `graine_retour` ; entrée `salon` : `mdp` (dans le scellé). Ancienne entrée sans ces champs : relue telle quelle.
- La graine est aussi dans l'état gardé de l'appareil (`shhdrop-salon`, état version 3).

### 7.11 Compatibilité : salons ouverts, versions mélangées

- Un groupe v4 porte `0xF5A2` dans `RequiredCapabilities` de son contexte (comme `0xF5A1`, D42-69) : un moteur ancien ne peut pas y être ajouté ni le prendre pour un groupe v3.
- Un salon ouvert avant la mise en ligne garde les règles v3 jusqu'à sa fin (KeyPackage, Welcome, membre en ligne, message `rotation`). Il passe en v4 à sa prochaine refondation (exclusion, nouveau lien). Le nouveau moteur garde les deux chemins tant qu'un salon v3 peut vivre (24 h, plus les renouvellements) ; le chemin v3 est retiré à la version suivante.
- Ancien onglet resté ouvert dans un salon v4 : il refuse l'external commit (`MlsInvalide`), décroche (`epoque_perdue`) et rentre comme nouvel arrivant en v3, ce qui échoue (personne ne l'ajoute). Le client affiche « Rechargez la page : le salon a été mis à jour. » sur `0x12` reçu par un client v3 ; à défaut, l'attente reste visible. Risque R9.
- Serveur : routes nouvelles seulement ; un salon v3 ne les appelle jamais.

## 8. Confidentialité persistante et sécurité après compromission

- **Confidentialité persistante** : inchangée pour le contenu. Le GroupInfo ne porte aucun secret (contexte, arbre de clés publiques, `ExternalPub`) ; l'arrivant ne reçoit que les secrets de l'époque qu'il ouvre. `max_past_epochs(1)` inchangé.
- **Après compromission** : chaque external commit porte un chemin complet (`force_self_update`) : de l'entropie neuve à chaque entrée. Les renouvellements horaires restent.
- **Nouvelle surface** : la paire `ExternalPub` d'une époque est connue de ses membres. Qui a été membre à l'époque E (un parti, pas exclu) peut calculer les secrets d'une entrée faite sur la description de E. Cela ne compte que si un serveur hostile sert une description périmée **et** cache les Commits suivants (R2). Une rotation (exclusion) fait changer de groupe : l'exclu n'a aucune époque de G'.
- **Colis** : une compromission de la graine de retour (coffre, appareil) donne les `K_maître_s'` futures de ce titulaire, donc l'entrée, pas le contenu ; c'est déjà le cas de `kMaitre` dans le coffre. Colis en X-Wing : pas de « récolter maintenant, déchiffrer plus tard » sur la clé d'entrée.
- **Ce que voit en plus une personne qui a le lien et le mot de passe et prend un siège** : avant même d'entrer, l'arbre, le nom du salon et les pseudonymes (carnet) de la description ; et l'enveloppe (drapeaux, époques, types) des trames depuis `R_d`, jamais leur contenu. Prendre un siège reste visible de tous (`0x02`).

## 9. Risques résiduels

| N° | Gravité | Où | Risque | Ce qu'on fait |
|---|---|---|---|---|
| R1 | Moyenne (voulue) | entrée | Quiconque a le lien et le mot de passe entre sans qu'aucun membre l'accepte, même la nuit. | C'est la demande. Ligne « X a rejoint » chez tous, codes de vérification, « Exclure ». Dire sur la page Sécurité : le lien et le mot de passe suffisent, à toute heure. |
| R2 | Moyenne si serveur hostile | entrée | Un serveur hostile, avec un ancien membre parti (pas exclu), sert une description périmée et cache les Commits suivants : l'arrivant entre dans un groupe à part que cet ancien membre lit, jusqu'à ce que l'arrivant décroche (`mls_invalide`). | Contrôle de l'arbre contre `0x0D` ; retrait immédiat des feuilles à retirer (§7.2 point 6, qui le coupe à l'époque suivante) ; codes de vérification. Même classe que le « membre fantôme » (v3 §3.6.1). |
| R3 | Faible | serveur | Le serveur sait quand a lieu chaque Commit (heure des dépôts) et combien il y en a. | Accepté (Q2) ; arrivées et départs sont déjà visibles (`0x02`, `0x03`). |
| R4 | Faible | entrée | L'arrivant voit l'enveloppe des trames entre `R_d` et son arrivée (au plus environ 1 h ou 100 trames par membre, cadence des renouvellements). | Accepté (Q2) ; même limite que C-P1. |
| R5 | Faible | dépôt | Un membre malveillant dépose une fausse description : les arrivants entrent dans un groupe à lui (il lit ce qu'il lirait déjà) ou n'entrent pas. | Signature de feuille, contrôles du Welcome repris, cadence des dépôts ; l'exclure le coupe. |
| R6 | Faible | rotation | Un membre sans compte ni état, ou qui n'a pas encore publié sa clé de retour, ne reçoit pas la nouvelle invitation. | Dit au créateur (liste) et au membre (texte C-F3). |
| R7 | Faible | rotation | Page du créateur perdue entre la préparation et la réponse de `exclude` : rien n'est fait (tout ou rien) ou tout est fait. | Relecture de `rotation_r` avant de recommencer. |
| R8 | Faible (exploitation) | module wasm | Le code d'external commit et de HPKE alourdit le module (+11 866 o brotli mesurés pour la seule partie OpenMLS, 9 décembre). | Plus de plafond bloquant (D42-112) ; poids affiché par `check-dist.mjs`. |
| R9 | Faible | versions mélangées | Ancien onglet dans un salon v4 : bloqué jusqu'à rechargement. | Texte « Rechargez la page » sur `0x12`. |
| R10 | Faible | entrée | Le seul arrivant qui gagne une course puis disparaît avant son dépôt bloque les suivants jusqu'au retour d'un membre. | Redépôt par tout membre à son retour (§7.3) ; fenêtre de quelques secondes. |
| R11 | Faible | coffre | Mot de passe dans le coffre : un appareil connecté et déverrouillé le montre. | Scellé `K_L` (passkey) ; la même entrée garde déjà lien et `K_maître_s`. |

## 10. Tests à écrire (avant le code, puis verts avant chaque push)

**Moteur** (`engine/salon/tests/groupe.rs`, `redteam.rs`, `croise.rs`) :
- entrée par external commit d'abord, créateur hors ligne ; external commit traité par un membre en `PURE_CIPHERTEXT` (preuve de §4) ; deux arrivants à la même époque (le second perd, voit le Commit gagnant depuis `R_d`, recommence) ; arrivant contre renouvellement d'un membre, dans les deux ordres ;
- refus : siège attesté ≠ credential, `nonce_arrivée` non annoncé, arrivée partie ou exclue, PSK ou autre proposition, clé de rôle hors du siège 0, `PublicMessage` qui n'est pas un external commit, description d'un autre salon, AD changée, `R_d` changé, suite autre ;
- reprise sans état : nouvelle feuille, ancienne retirée au Commit suivant, `envoyer` refusé entre les deux ; retour du créateur sans état : un seul Commit, `createurRevenu` ;
- rotation : colis ouvert par chaque restant, refusé pour un autre siège, pour une signature fausse, pour `n` ancien ou rejoué ; l'exclu avec ancien lien, ancien mot de passe, ancienne description et ancien colis n'entre ni ne lit (G' et enveloppe) ;
- salon vide : tous les membres rechargent sans état et reviennent dans n'importe quel ordre, sans le créateur ; renouvellement sans recréation (§7.9) ;
- groupe v3 (sans `0xF5A2`) : external commit refusé, Welcome toujours accepté ;
- mesures : description à 20 membres ≤ taille fixe ; temps d'une entrée à 20 membres dans Chromium ; natif ↔ wasm octet pour octet.

**Vecteurs communs** (`engine/vectors/salon-v4.json`, nouvelles sections) : `description` (`K_desc` depuis `K_salon`, scellement à nonce donné, AD), `retour` (graine → clé publique, énoncé signé), `colis` (ouverture d'un colis donné, signature de rôle ; le scellement HPKE tire son aléa, il est testé par aller-retour) ; rejoués par le moteur natif et par `web/src/salon/engine.test.ts`.

**Serveur (Go)** : accès description, colis, clés de retour (jeton valable seulement ; exclu 403 ; autre salon 404) ; taille exacte ; règle du plus grand `R_d` ; `0x12` ; `exclude` tout ou rien avec description et colis (panne simulée entre les étapes) ; plancher des trames = `R_d` pour un jeton neuf, plancher des pièces inchangé ; persistance après redémarrage propre et brutal, rien en clair sur le disque ; effacement à la fin ; cadence des dépôts ; aucune IP.

**Site** : `web/e2e/salon-sees-nothing.test.ts` (**bloquant**) étendu : mot de passe, lien, `K_maître_s`, `K_desc`, graine, nom du salon, pseudonymes et octets du GroupInfo cherchés dans tout ce que le serveur reçoit et écrit (base, fichiers `.desc`, lignes de reprise) ; e2e : invité qui entre créateur hors ligne, deux invités à la fois, exclusion puis retour d'un absent par « Salons » sans rien taper ; « Salons » : mot de passe masqué, « Afficher », « Copier », mise à jour après exclusion (ui-e2e, Chromium et WebKit, téléphone et ordinateur), captures avant et après.

## 11. Migration et mise en ligne

1. Mesures d'abord (taille de la description à 20 membres, poids du module) ; si l'une échoue, retour au propriétaire avant tout autre code.
2. Moteur (politique, entrée, description, retour, colis) et vecteurs ; revue de sécurité du moteur par une relecture séparée ; mise à jour de la revue OpenMLS (`docs/conception/revues/`) pour les chemins d'external commit, à lire avec le rapport SRLabs.
3. Serveur : routes, stockage, tête de reprise version 6 (une ligne de version 5 est relue sans description ni colis).
4. Site : création, entrée, rotation, « Salons » ; textes FR et EN (attente retirée, « Rechargez la page », « L'invitation a changé… », mot de passe masqué) ; page Sécurité (R1) et Confidentialité (mot de passe gardé dans le coffre).
5. Registre : nouveau numéro de décision (proposé : D42-108) qui amende la v3 (§3.6, exigences 17, 22, 24, §14.7, §18.2) et §39.13.
6. Salons déjà ouverts : rien à faire (§7.11). Aucune donnée à convertir sur le serveur.

## 12. Questions au propriétaire

- **Q1. « Même s'ils partent et reviennent plus tard » couvre-t-il « Quitter » ?** Proposition : non. Fermer la page, se déconnecter, changer d'appareil avec son compte : oui, sans rien faire. « Quitter » libère le siège et oublie le jeton : revenir demande l'invitation courante. Garder un colis pour quelqu'un qui est parti obligerait le serveur à garder un lien avec lui.
- **Q2. Accepter les deux fuites faibles R3 et R4** (heure des Commits connue du serveur ; enveloppe des trames depuis le dernier Commit visible de l'arrivant) ? Proposition : oui ; les cacher demanderait des dépôts factices et un autre format, pour peu de gain.
- **Q3. Ne plus recréer le groupe au renouvellement (§7.9)**, ce qui change un choix validé le 13 novembre ? Proposition : oui (plus simple, codes de vérification stables, plus de groupe orphelin).
