# État des lieux pour le tournant « messagerie » (14 décembre 2026)

Inventaire en lecture seule du dépôt (commit `58da3781`), pour préparer la conception demandée par
`docs/suivi/2026-12-14-bilan-et-tournant.md` §4 (étape 1). Pour chaque partie : ce qui existe, ce qui
se garde tel quel, ce qui doit changer, ce qui manque. Rien n'est décidé ici.

Légende des gravités (règles du projet, « Vigilance permanente ») : **Bloquant** (empêche la cible),
**Élevé** (fuite de métadonnées ou rupture de format), **Moyen**, **Faible**.

## 0. Contexte qui pèse sur tout le reste

- **Pas d'utilisateurs publics.** La version en ligne est derrière la barrière de préproduction : la
  case « retrait de la barrière » de `docs/suivi/avant-production.md` l. 48 n'est pas cochée
  (`docs/suivi/reprise.md` l. 137). Seuls le propriétaire et ses essais ont des comptes et des salons.
  Conséquence : on peut changer les formats (trame, coffres, tables) sans migration lourde ; il
  suffit de ne pas casser les comptes existants (ou de les recréer, à décider).
- **Un seul appareil par compte** (13 décembre) : `server/internal/compte/sessions.go` l. 35-37
  (`sessionsMax = 1`). La conception multi-appareil du 12 décembre est marquée remplacée
  (`docs/conception/specs/2026-12-12-salon-multi-appareil-design.md`). Son analyse reste utile
  (§3 : jamais deux appareils sur la même feuille MLS, sinon réutilisation de nonce).
- Une conception « salons façon messagerie » (9 décembre) existe déjà pour l'interface
  (`docs/conception/specs/2026-12-09-salons-messagerie-design.md`) : liste + conversation à la
  WhatsApp, plusieurs salons connectés en même temps. L'écran se reprend, pas le modèle (lien +
  mot de passe, durée de vie).

## 1. Moteur Rust (`engine/`)

### 1.1 Ce qui existe

| Crate | Rôle | Fichiers clés |
|---|---|---|
| `shhdrop-core` (`engine/core`) | partages, KDF, compte (clés, enveloppes, pseudo), jetons aveugles, fournisseur natif RustCrypto | `compte.rs`, `kdf.rs`, `jetons.rs`, `native.rs`, `texte.rs` |
| `shhdrop-salon` (`engine/salon`) | groupe MLS, trame de taille fixe, messages, effacement, texte | `groupe.rs` (4 228 l.), `trame.rs`, `message.rs`, `effacement.rs`, `politique.rs`, `cles.rs`, `description.rs`, `stockage.rs` |
| `salon-wasm`, `wasm`, `jetons-wasm` | liaisons `wasm-bindgen` du site (cdylib) | `engine/salon-wasm/src/lib.rs` (1 528 l.) |
| `engine/vectors/` | vecteurs communs site/apps | `salon-v3.json`, `compte-v3.json`, `privacypass.json`, `paiement.json`… |

**Groupe MLS** (`groupe.rs`) : OpenMLS `=0.9.2`, suite 0x004E (X25519 + ML-KEM-768, AES-256-GCM),
`PURE_CIPHERTEXT`, `max_past_epochs(1)`, aucune proposition acceptée (l. 1-2). Type `Salon`
(l. 708) : `creer` (l. 1115), `key_package` (l. 1175), `ajouter` / `retirer` / `renouveler`
(l. 1672, 1733, 1763), `envoyer` / `recevoir_trame` (l. 1891, 1909), `exporter` / `importer`
(l. 2298, 2353 : état MLS sérialisé en postcard, sans les messages), `empreinte` et `code_salon`
(l. 2243, 2263, codes de vérification), groupe v4 à entrée libre par external commit
(`description`, `entrer_par_description`, l. 2660, 2711), rotation de l'invitation par colis
(l. 3003-3129). Ordre des Commits imposé par le rang `seq` du serveur (le premier gagne).

**Identité** (`groupe.rs` l. 336-420) : la credential MLS est `siège (1) ‖ nonce_arrivee (16)`,
17 octets, **tirés par le serveur**. La paire Ed25519 est éphémère (`nouvelle_identite`), sauf
celle du créateur, tirée de `S_gestion` (`identite_createur`). Aucun lien avec le compte.

**Trame** (`trame.rs`) : 4 140 octets fixes, `"SHC3" ‖ drapeaux (1) ‖ nonce (24) ‖
XChaCha20-Poly1305(K_trame, …)`. Drapeaux lus en clair par le serveur : bit volatil + règle
d'effacement sur **2 bits** (`Regle` l. 27 : désactivé, dès lu, 5 min, 1 h) ; `lire_en_tete`
refuse tout autre bit (l. 101). Morceaux pour les gros Commits (16 au plus, l. 210).

**Clés du salon** (`cles.rs`) : tout dérive de `K_lien` et `K_mdp` (lien + mot de passe) :
`K_accès`, `K_maître`, `K_preuve`, `K_trame`, `tag`, `K_desc`, jeton de gestion.

**Effacement** (`effacement.rs`) : fonction pure `etat()`, délais 30 s / 5 min / 1 h
(`delai_ms`, l. 31) ; le `0x0E` du serveur fait foi.

**Politique** (`politique.rs`) : l'adhésion se juge sur les **annonces du serveur** (0x02, 0x0A,
0x03, 0x09) : le serveur est l'autorité des sièges. Risque déjà écrit : « membres fantômes » ajoutés
par un serveur malveillant, visibles seulement par les codes de vérification (`groupe.rs` l. 63-66).

**Préparation FFI (apps Flutter)** : le moteur est en Rust pur, sans dépendance au navigateur
(`salon/src/lib.rs` l. 1-3), `getrandom` natif sans feature, fournisseur AES-GCM natif
(`core/src/native.rs`, « branché avec les apps, pas maintenant »). **Aucune couche FFI** : pas de
`uniffi` ni `flutter_rust_bridge`, pas de crate `staticlib`/`cdylib` native ; seules les trois
liaisons wasm existent. Les types exposés (`Salon`, `ClesSalon`) sont des poignées avec état, à
envelopper pour Dart.

### 1.2 Réutilisable tel quel

- Suite MLS, `stockage.rs` (stockage effaçable), découpage en morceaux, `message.rs` (formats texte,
  réactions, réponses, pièces, vocaux, profils signés), `texte.rs` (nettoyage Unicode, pseudo),
  `exporter`/`importer`, codes de vérification, jetons aveugles, clés et coffres du compte.
- Le principe « tout le calcul dans le moteur, vecteurs communs ».

### 1.3 Doit changer

| Gravité | Endroit | Problème | Proposition |
|---|---|---|---|
| Bloquant | `groupe.rs` l. 336-420, `politique.rs` | credential = siège donné par le serveur ; membres jugés sur les annonces du serveur | credential = clé d'identité du **compte** (signée), membres jugés sur la liste chiffrée du groupe ; le serveur ne numérote plus de sièges |
| Bloquant | `cles.rs` | `K_trame` et `tag` tirés du lien + mot de passe | clé de trame tirée du groupe (exporteur MLS par époque) ou d'un secret de conversation échangé à l'ajout du contact |
| Élevé | `trame.rs` l. 27, l. 101 | 4 règles d'effacement seulement (2 bits) ; « 1 jour » et « 7 jours » n'y tiennent pas | nouvelle version de trame (`SHC4`) ou 3ᵉ bit ; vecteurs neufs ; le serveur lit ce champ |
| Élevé | contrat « renouveler toutes les heures » (`groupe.rs` en-tête) et trames de contrôle gardées jusqu'à la fin du salon | sans fin de salon, les Commits s'accumulent sans borne et un membre absent longtemps doit tous les rejouer | point de reprise (re-Welcome ou external commit depuis une description scellée, déjà codé en v4) ; borne d'absence |
| Moyen | `effacement.rs` | règle 0 « jusqu'à la fin du salon » n'a plus de sens | règle 0 retirée ou bornée (éphémère par défaut) |
| Moyen | `ATTENTE_MAX` 2 000 trames, `MAX_MORCEAUX` | dimensionnés pour des salons de 24 h à 7 j | à revoir pour des absences longues |

### 1.4 Manque

- Clé d'identité long terme du compte (aucune dans `core/src/compte.rs`, qui ne tire que des clés de
  coffres et d'enveloppes) et sa certification des feuilles MLS (changement de téléphone).
- KeyPackages publiés à l'avance (dont un « de dernier recours ») pour ajouter un contact hors ligne.
- Demande de contact chiffrée (HPKE vers la clé du contact), invitation à usage unique, QR et NFC,
  code de sécurité stable par paire de comptes.
- Couche FFI native et ses tests ; aucun vecteur pour les nouveaux formats.

## 2. Serveur Go (`server/internal/`)

### 2.1 Cycle de vie d'un salon aujourd'hui

| Sujet | Où | Ce qui existe |
|---|---|---|
| Création | `salon/manager.go` l. 404-533 (`CreerReq`, `Creer`), route `POST /api/rooms` (`api/handlers_salon.go` l. 40) | durée 1, 6, 12, 24 h, 3 j (Plus), 7 j (Pro) (`salon/effacement.go` l. 51-58) ; preuve anti-robot ; 5 salons vivants par bloc /48 (`VivantsParBloc`, l. 50) ; 1 par jour en gratuit (`salon/jour.go`) |
| Places | `salon/salon.go` l. 27 | 20 sièges (0 = créateur), `CHECK(max_members BETWEEN 2 AND 20)` |
| Entrée | `POST /api/rooms/join`, `Manager.Rejoindre` l. 732 | `K_accès` (lien) puis `K_preuve` (mot de passe passé par Argon2id **sur l'appareil** ; le serveur ne garde que `salt`, `kdf_ops = 3`, `kdf_mem = 64 Mio` et `proof_v`) ; jeton de membre (le serveur n'en garde que SHA-256) |
| Entrée libre v4 | `api/handlers_salon_entree.go` l. 22-26 | description du groupe scellée, clés de retour, colis de rotation |
| Relais | `GET /api/rooms/ws`, `salon/connexion.go`, `salon/protocole.go` | **un WebSocket par salon et par siège** ; types 0x01 à 0x12 (trame, arrivée, départ, présence `0x07` avec dernière connexion à la minute, exclusion, liste, effacé `0x0E`, renouvellement `0x10`…) |
| Stockage des trames | `salon/conversation.go`, `salon/persistance.go`, `salon/reprise.go` | fichier de conversation chiffré par salon ; état du salon rangé chiffré (`salons_reprise*`) sous une clé maîtresse hors base |
| Effacement | `salon/effacement.go` | règles 1-3 après la dernière lecture des lecteurs attendus ; **tout message effacé à 24 h** (`VieMessageMax`, l. 44) ; trames de contrôle gardées jusqu'à la fin ou au renouvellement |
| Fin | `salon/fin.go` (`Detruire`, `DetruireDuCompte`, `FermerDuCompte`) | fin à l'échéance ou par le créateur, un membre (réglage), le compte, l'administration |
| Exclusion | `salon/exclusion.go`, `POST /api/rooms/exclude` | exclusion + rotation de l'invitation |
| Pièces | `salon/pieces.go` l. 40-66, routes `/api/rooms/attachments*` | 2 Gio par salon (`Budget`) ; par compte 2 / 6 / 10 Gio (gratuit / Plus / Pro) ; pièce ≤ 8 000 morceaux ≈ 500 Mo (`PalierMax`) ; effacée avec son message ou à 24 h |
| Appels | `salon/appels.go`, `api/handlers_salon_appel.go`, `POST /api/rooms/call` | identifiants TURN « REST » (HMAC-SHA1) valables 4 h, étiquette par siège ; gratuit 2 min puis 30 min d'attente ; illimité avec jeton d'appel Plus/Pro |
| Signalement | `POST /api/rooms/report`, `salon/relais.go` l. 424-441, `api/api.go` l. 689-718 | « Quitter et signaler », catégories, remonté au propriétaire si au moins la moitié des participants signalent (catégories 1-2 : dès le premier) ; mémoire seulement |

### 2.2 Tables (SQLite)

| Base | Tables | Fichier |
|---|---|---|
| salons / partages | `salons` (id, `access_v`, `manage_v`, `proof_v`, sel et paramètres Argon2, `expires_at`, `max_members`, `pieces_bytes`, `rotation_r`, **`compte`** = h du créateur), `salon_pieces`, `salons_reprise`, `salons_reprise_blocs`, `salons_reprise_entree`, `shares*`, `moderations`, `fins_partages` | `store/store.go` l. 37-180 |
| comptes | `comptes` (h, `p_empreinte`, `p_exact`, `v_r`, `env_r`, coffres + `gen`, jours), `passkeys`, `enveloppes`, `sessions`, `bannis`, `bannis_passkeys`, `comptes_pass` | `compte/base.go` l. 56-140 |
| paiements | `passes`, `commandes`, `refs`, `cles_jetons`, `cles_appel`, `appels_jour`, `depenses`, `noms_offerts` | `paiement/base.go` l. 29-90 |

### 2.3 Ce que le serveur apprend aujourd'hui

- **Lien compte ↔ salon** : seulement pour le créateur (`salons.compte`, `store/store.go` l. 92-95 ;
  liste par refs éphémères, `compte/salons.go`). Un invité n'envoie pas sa session
  (`X-Shh-Session` n'est demandée qu'à la création d'un salon et à l'achat).
- **Par salon, en mémoire** : sièges occupés, qui envoie quoi et quand (siège + rang), qui a lu quoi
  et quand (accusés pour l'effacement), présence et dernière connexion à la minute (`0x07`), heure
  des pièces. Rien de cela n'est en clair sur disque.
- **Adresses IP** : jamais sur disque ; en mémoire, clés HMAC du jour pour les limites
  (`limits/compte.go` l. 9-14, blocs /48). Une même adresse ouvre la session du compte et les
  WebSockets des salons : un serveur malveillant peut relier les deux (honnêtement : non protégé).
- Taille et rythme sont masqués par la trame fixe de 4 140 octets ; le nombre de trames et leur
  heure ne le sont pas.

### 2.4 Réutilisable, à changer, à créer

| | Éléments |
|---|---|
| Garder | trame fixe et relais ordonné (`seq`), fichier de conversation chiffré + reprise après redémarrage, effacement par règle et `0x0E`, pièces chiffrées par segments et reprise d'envoi, garde globale du disque et part équitable, TURN et `shhcheck`, limites HMAC du jour, modération (tableau de bord, catégories, pierres tombales) |
| Changer | (**Bloquant**) salon = durée de vie, lien + mot de passe, 20 sièges numérotés, `salons.compte`, Argon2 du mot de passe, `0x10` renouvellement qui vide l'historique, fin à l'échéance ; (**Élevé**) `VieMessageMax` = 24 h contre des minuteurs de 7 jours payants ; (**Élevé**) un WebSocket par salon : avec 50 conversations durables, 50 connexions liées par l'adresse et l'heure ; (**Moyen**) `PalierMax` ≈ 500 Mo par pièce contre 5 Go visés (les partages, eux, vont déjà jusqu'à 20 Gio : `share/tier.go` l. 22-24) ; (**Moyen**) signalement = « quitter » : en conversation à deux, le seuil de la moitié est atteint par une seule personne |
| Créer | boîtes de réception anonymes (identifiant tiré d'un secret de conversation, sans compte), dépôt de demandes de contact, annuaire au pseudo exact avec limite et « ne pas être trouvable », KeyPackages par compte, jetons de dépôt anonymes contre le spam (jetons aveugles déjà là), effacement au téléchargement d'une pièce, 10 Go par jour, délai de 30 jours avant reprise d'un pseudo libéré, notifications vides (APNs/FCM), bloquer (sur l'appareil) et signaler un compte |

## 3. Compte (`server/internal/compte`, `web/src/account`)

### 3.1 Ce qui existe

- **Passkeys** : `compte/webauthn.go` (go-webauthn épinglé), routes `/api/account/*`
  (`api/handlers_compte.go` l. 37-70) ; `navigator.credentials` seulement dans
  `web/src/account/navigateur.ts`. `K_compte` (32 octets de l'appareil) enveloppée par la sortie PRF
  de chaque passkey (4 enveloppes au plus) et par la clé de récupération ; le serveur garde `v_r`.
- **Coffres** (`web/src/account/vaults.ts` l. 1-16, serveur `compte/coffres.go`) :
  `SHH-PROF1` (profil : pseudo, photo ≤ 64 Ko, langue, réglages, pass ; rien de secret) et
  `SHH-ACCT1` (privé). AES-256-GCM, AD = en-tête ‖ h ‖ gen, paliers 4 / 16 / 64 / **256 Kio au
  plus** ; `gen` croissant, refus d'un retour en arrière.
- **Contenu du coffre privé** (`web/src/account/sync.ts` l. 4-20, type `CoffrePrive` de
  `vaults.ts` l. 116) : `salons` (créés : invitation, gestion, nom, retour d'un clic avec jeton,
  siège, `K_maître`, graine de retour, mot de passe), `rejoints`, `envois`, `recus`, `pass`.
- **Liste des salons sur l'appareil** : clé `K_L` gardée 60 min (fenêtre glissante, heure du
  serveur ; `web/src/account/liste-gardee.ts`), enveloppée par PRF (`web/src/storage/salons-cle.ts`).
- **État MLS sur l'appareil** : base IndexedDB `shhdrop-salon`, magasin `etats`
  (`web/src/salon/preuve.ts` l. 23-40) : `Salon.exporter`, jeton, journal des messages encore en
  vie ; clé WebCrypto non extractible ; **purgé à la fin du salon** (`purge_apres`).
- **Pseudo** (`compte/pseudo.go`) : le pseudo exact est **reçu en clair** à l'inscription et au
  changement (D42-61), puis gardé en deux empreintes HMAC-SHA-256 sous `K_pseudo` (sous-clé de
  `K_serveur`, `compte/cles.go`) : `p_empreinte` sur la forme canonique (sosies confondus : `0`→`o`,
  `1`/`i`→`l`, `m`→`rn`, séparateurs retirés ; index unique) et `p_exact` (minuscules, pour les
  bannis). Pseudo ASCII seulement, 2 à 24 caractères.
- **Un seul appareil** : `sessionsMax = 1`, une nouvelle session ferme l'ancienne.

### 3.2 Recherche au pseudo exact : faisable, avec ce qu'elle révèle

- **Faisable sans nouvelle donnée** : le client envoie le pseudo, le serveur calcule
  `EmpreintePseudo(CanonPseudo(p))` et trouve `h` par l'index unique `comptes_p_empreinte`.
  Comme le canon est unique, un sosie (« Lea » / « le-a ») ne peut appartenir qu'à un seul compte :
  bonne protection contre l'usurpation. Pour « pseudo exact », comparer aussi `p_exact`.
- **Ce que cela ne cache pas (Élevé)** : le HMAC sous une clé du serveur protège contre une fuite de
  la base seule, **pas contre le serveur** : il voit le pseudo cherché, la session qui cherche (donc
  l'intérêt de A pour B) et peut tester un dictionnaire. Propositions : recherche **sans session**
  (jeton anonyme de recherche, limité par jour), réponse qui ne rend qu'un dépôt opaque (pas `h`),
  réglage « me trouver par mon pseudo », même réponse et même temps pour « absent » et « non
  trouvable ».
- **Manque** : la clé publique d'identité du compte et ses KeyPackages, que la recherche doit rendre ;
  la liste des contacts et des blocages dans le coffre privé (256 Kio au plus : suffit pour des
  contacts, **pas** pour l'état MLS des conversations).

### 3.3 À changer

| Gravité | Endroit | Problème | Proposition |
|---|---|---|---|
| Élevé | un seul appareil + état MLS seulement sur l'appareil | changer de téléphone ou effacer le site perd toutes les conversations durables et l'identité MLS | identité de compte dans `K_compte` (récupérable) qui certifie la nouvelle feuille ; contacts réajoutés par external commit ou re-Welcome ; dire que l'historique ne suit pas |
| Moyen | `SHH-ACCT1` listes `salons`/`rejoints` | modèle « lien + mot de passe » | listes `contacts`, `bloques`, `conversations` (secret de conversation, pas d'état MLS) ; nouvelle version du JSON |
| Moyen | `K_L` 60 min | pensée pour une liste de salons ouverte au besoin | à revoir avec le verrou de l'app (empreinte, visage) |
| Faible | pseudo ASCII seulement | limite connue (D42-47) | garder : simplifie la recherche exacte |

## 4. Site (`web/src/`)

### 4.1 Écrans

| Route (`web/src/app/router.svelte.ts` l. 40-200) | Fichiers | Avenir |
|---|---|---|
| `/rooms` (Salons, plein écran) | `routes/salon/Messagerie.svelte`, `ListeSalons.svelte` (756 l.), `Conversation.svelte` (3 285 l.), `Membres`, `Fichiers`, `Piece`, `Vocal`, `Micro`, `Emojis`, `MenuMessage`, `Visionneuse`, `Appel`, `ChoixAppel`, `Anneau` | reprendre : base des écrans de conversation |
| `/room`, `/room/new` | `Nouveau`, `Invitez`, `Pret`, `Explication`, `AvantSalon`, `Vitrine`, `Gestion`, `Reglages`, `Termine`, `NomSalon`, `Chiffrement`, `SortieSite` | propres au salon par lien : à retirer ou à refaire (création de groupe, invitation, fin) |
| `/account*` | `routes/compte/*` (inscription, connexion, récupération, passkeys, clé, suppression) | garder ; ajouter contacts, QR, « me trouver » |
| `/pricing`, `/pricing/buy`, `/pricing/gift`, `/pricing/return` | `routes/Offres`, `Achat`, `Offert` ; `ui/Offers*`, `ui/CurrentOffer`, `ui/CapacityGauge` | refaire pour une offre unique et un autre prestataire |
| `/send`, `/s#…`, `/shares`, `/manage` | `Compose`, `SendFlow`, `Open`, `Partages`, `Manage` | garder « Envoyer par lien » ; « Partages » en attente de décision |

### 4.2 Logique propre au salon

`web/src/salon/` (≈ 60 modules) : `salon.svelte.ts` (2 506 l., état et envoi), `client.ts`
(2 012 l., WebSocket, reprise), `engine.ts`, `protocole.ts`, `preuve.ts` (IndexedDB),
`confirmation.svelte.ts` (passkey avant création), `fermeture.ts` (fin du salon), `exclusion.ts`,
`creation.ts` (durées, places), `appel*.ts`, `pieces*.ts`. Tout est construit sur « une
connexion par salon, un siège, une fin ». Les morceaux neutres (affichage, mentions, liens,
vocaux, pièces, visionneuse, sons) se gardent.

Tests qui portent la promesse : `web/e2e/salon-sees-nothing.test.ts`,
`compte-sees-nothing.test.ts`, `sees-nothing.test.ts` (à étendre aux contacts, boîtes et recherche).

## 5. Paiement et offres

| Ce qui dépend des formules Plus / Pro | Où |
|---|---|
| Prix, jetons du mois, libellés | `server/internal/paiement/offres.go` l. 15-20, 53-81 ; `web/src/limits.ts` l. 62-71 (`PAID`) |
| Durée des salons (24 h / 3 j / 7 j), salons par jour | `salon/effacement.go` l. 51-58, `salon/jour.go`, `web/src/limits.ts` l. 85-89 (`SALONS`) |
| Espace des pièces par compte (2 / 6 / 10 Gio) | `salon/pieces.go` l. 44-49, `PIECES_SALONS_GO` |
| Appels illimités (jeton d'appel) | `salon/appels.go`, `paiement/appels.go`, table `cles_appel`, `appels_jour` |
| Partages payants (10 et 20 Gio, 2 à 7 jours) | `share/tier.go`, `limits/limits.go` l. 43-46, `PAID` |
| Clés de jetons par formule et par jour | table `cles_jetons(jour, offre IN (1,2))` |
| Interface | `ui/OffersStrip`, `OffersCheckout`, `OffersGift`, `CurrentOffer`, `CapacityGauge`, `TopNav`, `quotas.ts`, `paiement/*.ts` |
| Prestataire | `paiement/oxapay.go`, route `POST /api/payment/webhook/{nom}`, colonne `commandes.moyen` |

Points à signaler :
- **Élevé (anonymat)** : `comptes_pass` relie l'empreinte du pass au compte (D42-61) et `commandes`
  + `refs` relient ce pass à la référence du prestataire. Avec une carte, le prestataire connaît
  l'identité : par lui, le serveur pourrait relier identité ↔ compte. La promesse « l'achat est
  connu du prestataire, pas de nous » demande de couper ce lien (pas de `comptes_pass`, ou pass
  rattaché par jeton aveugle seulement) ou de l'écrire honnêtement.
- **Moyen** : passer à une offre suppose `offre IN (1,2)` dans 3 tables, `Offre` en Go et en TS,
  et les vecteurs `paiement.json` ; garder un seul code d'offre évite une migration.
- **Moyen** : l'achat intégré Apple / Google (obligatoire dans les apps) devra créditer le même pass
  anonyme : à prévoir dans `paiement/` (vérification des reçus côté serveur).

## 6. Risques et contraintes du tournant

| Gravité | Risque | Où | Proposition |
|---|---|---|---|
| Bloquant | « Le serveur ne sait pas qui parle à qui » n'est pas tenu par le modèle actuel : sièges et connexions par salon, présence, accusés de lecture, même adresse que la session du compte | §2.3 | boîtes anonymes par conversation (identifiant tourné, tiré du secret MLS), dépôt sans session et contre jeton anonyme, retrait groupé par une seule connexion, présence et « lu » chiffrés dans MLS seulement |
| Bloquant | Notifications : le jeton APNs/FCM d'un appareil, associé aux boîtes qu'il écoute, rend au serveur (et à Apple/Google) la carte des conversations de l'appareil | absent aujourd'hui | une seule inscription par appareil, notification vide « il y a du nouveau », l'app relève ses boîtes elle-même ; écrire la limite honnêtement |
| Élevé | Conversations durables sans fin : trames de contrôle, journal, état serveur sans borne | `salon/effacement.go` (contrôle gardé jusqu'à la fin), `journalMax` 4 096 | point de reprise MLS, purge des Commits anciens, réadmission d'un membre trop en retard |
| Élevé | État MLS seulement sur un appareil, un seul appareil : perte totale à chaque changement de téléphone | §3.3 | identité de compte récupérable, réajout automatique ; pas d'historique transféré (à dire) |
| Élevé | Annuaire : le serveur voit le pseudo cherché et qui cherche ; dictionnaire possible | §3.2 | recherche sans session, limites, refus d'être trouvé |
| Élevé | Minuteurs 1 j / 7 j : hors du format de trame (2 bits) et au-delà de `VieMessageMax` = 24 h | `trame.rs` l. 27, `effacement.go` l. 44 | nouvelle version de trame ; borne serveur par règle |
| Élevé | Fichiers de 5 Go : pièces bornées à ≈ 500 Mo, budget de 2 Gio par salon ; garde globale du disque à recalculer (5 Go × destinataires lents) | `salon/pieces.go` l. 43-50 | reprendre le format des partages (paliers jusqu'à 20 Gio déjà prouvés) ; effacement au dernier téléchargement attendu ; quota de 10 Go par jour par jeton anonyme plutôt que par compte |
| Élevé | Spam et harcèlement sans numéro de téléphone : demandes de contact illimitées | absent | demande à accepter, refus silencieux, jetons de dépôt, limite de créations de comptes (déjà : `limits/compte.go` l. 16-20), délai de 30 jours avant reprise d'un pseudo |
| Moyen | Modération : aujourd'hui par salon (« quitter et signaler », seuil de la moitié, destruction par l'administration). Dans une conversation à deux ou durable, rien n'identifie le compte signalé côté serveur | `salon/relais.go` l. 424-441 | signalement qui joint, au choix de la personne, les messages signalés (franking à étudier) et la clé d'identité du compte ; blocage sur l'appareil ; exigence Apple 1.2 |
| Moyen | Appels : identifiants TURN liés à un siège de salon | `api/handlers_salon_appel.go` l. 20-32 | étiquette tirée de la conversation, sans compte ; garder HMAC-SHA1 (exception validée) |
| Moyen | Règles du projet et spécification parlent encore de salons à lien, de cryptomonnaie, de « Shhdrop », de plusieurs appareils | `docs/regles-projet.md`, spec du 3 novembre | mettre à jour avec la conception (déjà noté au bilan §3) |
| Faible | Migration : salons existants (≤ 7 jours) ; comptes du propriétaire et des essais | §0 | laisser finir les salons, désactiver la création ; garder les comptes (nouvelle version du coffre privé, l'ancienne lue puis réécrite) |

## 7. Ordre suggéré pour la conception

1. Modèle d'identité (clé de compte, certification des feuilles, code de sécurité par paire).
2. Contacts : invitation à usage unique (QR, NFC, lien `#`), recherche exacte, demande à accepter.
3. Transport : boîtes anonymes, dépôt et relève, notifications vides ; ce que le serveur voit,
   écrit en tableau, avec un test « le serveur ne voit rien » par ligne.
4. Conversations MLS durables à deux puis en groupe ; reprise après longue absence ; minuteurs.
5. Fichiers 5 Go ; offre unique ; modération (bloquer, signaler).
