# Retrait de l'ancien service : plan de suppression

Décision du propriétaire du 30 décembre 2026 (D42-216) : seule l'app fonctionne. Ce plan ne supprime rien, il dit quoi, dans quel ordre et
avec quelles preuves. État lu au commit `30b32ff`.

**Méthode.** Go : imports des paquets, puis chaque nom utilisé d'un paquet à l'autre (analyse de types). Rust : `Cargo.toml` et `use`.
Site : graphe des imports depuis les pages d'entrée, les workers et la page « Mon compte ». Aucun test n'a été lancé pour ce plan.
Lignes : code + tests, arrondies. Celles des parties à couper sont des ordres de grandeur.

## 1. Ce qu'on garde, ce qu'on supprime

### Site (`web/`)

| Partie | Lignes | Décision | Preuve ou détail |
|---|---|---|---|
| `src/salon`, `src/routes/salon` | 34 300 | supprimer | seuls liens avec ce qui reste : pseudo, verrou, nettoyage local (§2) |
| `src/flows`, `transfer`, `media`, `open`, `zip`, `qr`, `viewers` | 23 200 | supprimer, sauf 2 morceaux | anti-robot et `viewers/save.ts` (§2) ; `s.html` et `pdfjs-dist` partent avec |
| `src/paiement`, `account/offres.ts`, `pass.ts`, `sync.ts`, `liste-gardee.ts` | 3 000 et + | supprimer | offres Plus et Pro ; `paiement/moteur` sert encore aux tests (§4) |
| `src/contacts`, `src/messagerie`, `src/appel` | 9 400 | **déplacer dans les tests**, puis supprimer | déjà morts pour le site ; seuls clients qui parlent au vrai serveur dans les tests (§4) |
| `src/account`, `src/routes/compte`, `src/captcha` | 16 200 | garder, à couper | « Mon compte » (D42-149, D42-205) ; `Inscription` et `Capacites` partent |
| `src/accueil`, `pages`, `routes/pages`, `maintenance` | 3 200 et + | garder | présentation, pages légales, Contact et failles ; textes à reprendre |
| `src/storage`, `session`, `engine`, `i18n`, `demo`, `ui`, `app` | 41 400 | garder une partie | environ la moitié : ce que « Mon compte » et la présentation importent |
| `e2e` | 6 900 | garder `compte-sees-nothing`, `identites-sees-nothing`, `contacts`, `transport` et leurs outils | le reste teste liens et salons |
| `ui-e2e` | 19 700 | garder accueil, pages, compte, langue, mise en page, erreurs | le reste teste partages, offres, salons ; `appels-deux` suit `messagerie` |

### Serveur (`server/`)

| Partie | Lignes | Décision | Preuve ou détail |
|---|---|---|---|
| `internal/salon` | 26 400 | supprimer | importé seulement par `api`, `adminui`, `cmd` ; `boites/connexion.go` en a déjà sa propre version |
| `internal/share` | 13 600 | supprimer après déplacements | `boites`, `janitor`, `api` s'en servent (§2) |
| `internal/paiement` | 5 300 | supprimer après déplacements | `annuaire` et `boites` prennent ses jetons anonymes (§2) |
| `internal/nom` | 100 | supprimer | seulement les accès offerts |
| `boites`, `annuaire`, `compte`, `attestation`, `telephone`, `captcha`, `maintenance`, `paris` | 25 000 | garder | dans `compte` : `salons.go`, `pass.go` et les limites Plus et Pro partent |
| `blob`, `store`, `janitor`, `limits`, `token`, `usage`, `historique`, `config`, `adminui` | 21 000 | garder une partie | `blob` sert aux fichiers de la messagerie ; `store` garde `Pragmas`, `Checkpoint`, `Vidage` et perd le schéma de `shares.db` |
| `internal/api`, `cmd/shhdrop` | 32 000 | garder une partie | routes ci-dessous |

Aucune bibliothèque Go ne part : `circl`, `websocket`, `cbor`, `go-jose`, `webauthn` et SQLite servent au compte ou à la messagerie.

### Routes

| Routes | Décision |
|---|---|
| `/api/status`, `/api/captcha`, `/healthz`, `/healthz/admin`, `security.txt`, fichiers d'association des apps | garder |
| `/api/directory/*`, `/api/identities*`, `/api/requests/*` | garder (annuaire, identités, demandes) |
| `/api/boxes/ws`, `/api/boxes/files/segments/{n}` | garder (messages, appels, fichiers) |
| `/api/account/*` : inscription, connexion, récupération, appareils, attestation, bannissement, passkeys, sessions, coffres, pseudo, export, suppression | garder |
| `/api/account/rooms`, `rooms/destroy`, `pass`, `username/available` | supprimer (`username/check`, utilisé à l'inscription, reste) |
| `/api/shares/*`, `/api/manage/*`, `/api/payment*`, `/api/rooms/*` | supprimer |
| Administration : état, historique, versions, entretien, bannis, comptes | garder |
| Administration : détruire un lien, salons signalés, paiement, accès offerts | supprimer ; geler et signalements : §6 |

Le moteur ne nomme aujourd'hui que `/api/boxes/ws` : l'absence d'une route dans `engine/` **ne prouve pas** qu'elle est inutile.

### Moteur (`engine/`)

| Partie | Décision | Preuve ou détail |
|---|---|---|
| `messagerie` | garder | c'est l'app |
| `salon` : `conversation`, `demande`, `identite`, `message`, `messages_conv`, `point`, `trame`, `trame4`, `transport`, `effacement`, `texte`, `stockage`, `trajet` | **garder** | utilisés par `messagerie`, directement ou par `conversation.rs` ; `trajet` est du code de l'app, pas encore branché |
| `salon` : reste de `groupe.rs`, `politique.rs` | **garder pour l'instant** | aucun usage par l'app, mais seul code de groupe et d'appel à plusieurs (§6) |
| `salon` : `cles.rs`, `description.rs` | suivent `groupe.rs` | utilisés seulement par `groupe.rs`, `trame.rs` et les tests ; à trier quand les groupes de l'app seront codés |
| `core` : manifeste, enveloppe, lecture, clés, compte, texte, jetons | garder | format prévu des pièces jointes (MSG §9), compte, jetons |
| `core` : `link.rs`, `whatwg.rs` | supprimer (1 300) | liens de partage ; utilisés seulement par `engine/wasm` et des tests |
| `wasm` | garder la partie compte | clés du coffre, récupération ; le reste ouvre et crée des liens |
| `salon-wasm`, `jetons-wasm` | supprimer en dernier | seul le site, puis les tests, s'en servent |
| Vecteurs `v3-liens`, `v4-liens-s`, `v6-sans-mdp`, `paiement` | supprimer | liens et offres ; `salon-v4` suit le code de groupe, les autres restent |

### Installation, contrôles, documents

- **Garder** : Caddy, relais TURN (`shhcheck/turn.go`, utilisé par les appels de la messagerie), sauvegarde, urgence, intégrité, verrous.
- **Supprimer** : `lien-acces.sh`, variables `SHH_SALONS*`, `SHH_PAIEMENT*`, `SHH_SHARE_EGRESS_MAX`, `SHH_GRATUIT_PART`, secret `shh_salons_cle`.
- **Documents** : anciennes conceptions laissées en place avec une ligne « service retiré, D42-216 ». À mettre à jour : `regles-projet.md`,
  `reste-a-faire.md`, `deploy/README.md`, `continuite.md`, registre des traitements, AIPD, textes juridiques.

## 2. À déplacer avant de supprimer

| Quoi | Où aujourd'hui | Qui s'en sert encore |
|---|---|---|
| Calcul des segments, flux qu'on peut couper, budget de lecture, limite de stockage et leurs erreurs | `share/sizing.go`, `streams.go`, `budget.go`, `service.go` | `boites/fichiers.go`, `api` |
| Effacement des dates de fichiers (`ScrubDataTimes`) | `share/kill.go` | `janitor` ; **sans lui, les dates des bases redisent l'heure d'activité** |
| Fichier `frozen` (gel) | `share.Service` | santé, maintenance, administration |
| Jetons anonymes : `Cle`, `LireCle`, `Marquer`, `VerifierJeton`, `Places`, `Executeur`, `JoursAvance`, erreurs | `paiement/jetons.go`, `service.go` | `annuaire`, `boites`, `api` |
| Identifiants du relais (`Turn`) | `api/handlers_salon_appel.go` | appels de la messagerie |
| Outils WebSocket : `origineAnonyme`, `poigneeWS`, `wsLien`, plafonds | `api/handlers_salon_ws.go` | `api/handlers_boites.go`, `api.go` |
| `antiRobot`, route `captcha`, `checkToken`, `readBody`, `refuseUnread`, tampons | `api/handlers_share.go` | compte, passkeys, fichiers de la messagerie |
| `privateToken` | `api/handlers_paiement.go` | annuaire |
| Anti-robot du site (`prepareCaptcha`, `proofForm`…) | `web/src/index.ts`, `transfer/` | connexion à « Mon compte » |
| Règles du pseudo (`pseudoValide`, `cleUnicite`…) | `engine/salon-wasm`, code dans `core` | « Mon compte » : à exposer dans `engine/wasm` (environ 50 Ko de plus) |
| Enregistrer un fichier | `web/src/viewers/save.ts` | clé de récupération, export |

Pièges : `cmd/main.go` (`prepareDataDir`) et `cmd/admin.go` (`adminDataDir`) refusent un dossier de données sans `shares.db` (et `blobs/` pour le premier) : les passer à
`comptes.db`, sinon **le serveur ne démarre plus**. `deploy/integrite.sh` (l. 373) lit la version attendue dans `store.go`.
La place disponible des fichiers (`ouvrirFichiers`) additionne partages et salons : à recalculer.

## 3. Données du site en ligne (`web-v1.0.7`)

| Données | Devenir |
|---|---|
| `comptes.db` | **gardée**, migrée sur place (schéma 11 → 22 déjà codé, → 23 ici) ; la 23 retire seulement `comptes_pass` |
| `messagerie.db`, dossier `fichiers/`, `supprimes`, secrets du compte | gardés ; `fichiers/` n'est pas `blobs/` |
| `stats.db` | gardée ; colonnes des partages, salons et ventes laissées, plus affichées |
| `shares.db`, `blobs/`, `salons/`, `salon-pieces/`, `kill/`, `kill.key`, `shh_salons_cle` | effacés |
| `paiements.db`, marque des ventes suspendues | effacés après contrôle (étape 3) |
| Coffre privé : listes `salons`, `recus`, `rejoints`, `envois`, `pass` | **format inchangé** : `messagerie/src/coffres.rs` les lit ; les ôter rendrait illisibles d'anciens coffres |
| Dans les navigateurs : bases des salons, partages et pass | effacées une fois par le nouveau site |

Danger : dès que le nouveau serveur tourne, **plus rien ne purge les partages et salons expirés**. L'effacement ne doit donc pas attendre un geste.

1. Annoncer la fin. Un jour à 7 jours avant : geler les créations sur la 1.0.7 (`deploy.sh admin freeze`). Un partage vit 24 h au plus, un salon
   7 jours : après 7 jours il ne reste rien de vivant.
2. Installer : serveur arrêté, copie des trois bases (`bases.sh`, déjà en place), nouvelle image, contrôle de santé.
3. Avant d'installer, `deploy.sh` refuse si `paiements.db` contient une commande payée. Zéro attendu : les règles du projet disent qu'aucun prestataire n'est branché, mais je n'ai pas vu la base en ligne ;
   les accès offerts s'arrêtent, à dire aux personnes concernées. Les sauvegardes déjà faites la contiennent encore, jusqu'à leur rotation (30 jours).
4. Santé bonne : `deploy.sh` efface les fichiers de l'ancien service **au même moment que la copie de retour** (`commun.sh`, près de l. 1025). Liste
   fixe de noms, jamais un motif ; refus si `comptes.db` est absente ou illisible ; relançable après une coupure.
5. Santé mauvaise : retour automatique à la 1.0.7, bases remises, rien de l'ancien service touché.

Après l'étape 4, revenir à la 1.0.7 est impossible. Ce n'est pas une perte nouvelle : elle refuse déjà un `comptes.db` plus récent.
`bases.sh` doit garder `shares` et `paiements` dans sa liste pour cette installation, puis les perdre à la suivante.
Limite honnête : sur un disque SSD, réécrire un fichier ne garantit pas la disparition de chaque bloc ; le volume reste chiffré.

Anciennes adresses (`/s`, `/room`, `/rooms`, `/send`, `/shares`, `/pricing`) : une seule page « Ce service est arrêté », qui ne lit ni n'envoie ce
qui suit `#` (la clé des anciens liens).

## 4. Tests à garder

- **« Le serveur ne voit rien »** : les quatre essais `e2e` gardés sont les seuls à faire passer annuaire, demandes et messages par le vrai serveur.
  Ils utilisent `web/src/contacts`, `web/src/messagerie`, `salon-wasm` et `jetons-wasm`. Le moteur Rust, lui, n'est testé que contre un faux serveur.
  **Supprimer ce code web tout de suite ferait perdre la preuve.** En deux temps :
  1. le déplacer dans `web/e2e/client/`, hors du site publié ; avec `salon/appel.ts`, `salon/engine.ts` et
     `paiement/moteur`, qu'il importe ; `salon-wasm` et `jetons-wasm` construits pour les tests seulement ;
  2. écrire un petit programme de test qui pilote le vrai moteur Rust contre le vrai serveur, mêmes contrôles ; ensuite seulement, supprimer.
     Fait le 30 décembre 2026 : `engine/messagerie/tests/vrai_serveur.rs` (job `engine`) ; puis supprimés, avec `appels-deux` et le job `appels`.
- `sees-nothing` (partages) fouille mémoire, disque et journaux : **reprendre cette fouille pour les fichiers de la messagerie** avant de le supprimer.
  Aujourd'hui, ces fichiers n'ont que des tests Go.
- `compte-sees-nothing` crée un salon : retirer ce passage et resserrer la règle (session envoyée au compte et à l'annuaire seulement).
- `securite.yml` lance `FuzzTrame` et `FuzzFlux` sur `internal/salon` : passer aux tests de `internal/boites`.
- `test-proxy.sh` et `shhcheck/salonws_test.go` prouvent le WebSocket à travers Caddy sur un salon : passer à `/api/boxes/ws`.
- `release.yml` exige le job `appels`, fait d'essais de salon : le remplacer par `appels-deux`, sinon il devient vide ou bloque la signature.
- Builds reproductibles : `repro.sh`, `ci.yml` (`repro-docker`), `Dockerfile` et `check-dist.mjs` nomment les trois modules wasm : à changer ensemble.
- Nouveau : base réelle de la 1.0.7 (factice) installée, comptes et passkeys retrouvés, anciens fichiers partis, retour arrière essayé.

## 5. Lots

Chaque lot est vert et poussé seul. Dernier commit avec l'ancien service entier : `30b32ff` (pas d'étiquette : elles sont au propriétaire).

| Lot | Contenu | Contrôles |
|---|---|---|
| 1. Serveur, déplacements | §2, côté Go, sans changer le comportement | `go vet ./...`, `go test -race ./...` |
| 2. Moteur, ajout | règles du pseudo dans `engine/wasm` | `make test-engine`, `npm test` |
| 3. Tests | client web déplacé vers `e2e/client`, fouille des fichiers de la messagerie, fuzz et proxy sur les boîtes, job `appels` | `make test-e2e`, `deploy/test-proxy.sh` |
| 4. Site | salons, partages, offres, inscription retirés ; page « service arrêté » ; nettoyage local ; textes | `npm test`, `npm run check`, build, `check-dist`, e2e, captures téléphone et ordinateur |
| 5. Serveur, suppression | paquets, routes, administration, démarrage sans `shares.db`, schéma 23, variables de `compose.yaml` | ceux du lot 1, e2e, `test-sortie.sh` |
| 6. Installation | contrôle des commandes payées, effacement, copies, sauvegarde, intégrité, README | `make lint-deploy`, `make test-restauration`, `test-bases.sh`, essai en préproduction |
| 7. Moteur, suppression | liens, vecteurs de liens, puis `salon-wasm` et `jetons-wasm` une fois le programme de test Rust prêt | `make test-engine`, e2e, `repro.sh` |
| 8. Documents | règles, suivi, registre, AIPD, textes juridiques | relecture |

- **En parallèle sans conflit** : 1 (`server/`) et 2 (`engine/`) ; la page « service arrêté » et les textes du site ; le début du lot 8.
- **À la suite** : 2 → 3 → 4 → 5 → 6. Le 7 après le 4. Les lots 4, 5 et 6 partent en ligne **dans la même version**.
- Avant l'étiquette de version : `ci` entière, job `ui` compris.

Code déjà mort pour le site : `web/src/contacts`, `web/src/messagerie` et `web/src/appel` (aucune page d'entrée ne les atteint, seulement des tests).
Dans `blob`, `Resize`, `Erase`, `OpenFile`, `OpenWriter`, `OpenRead`, `ReaderAt`, `Sync` et `WriteAt` n'auront plus d'appelant après le lot 5.

## 6. Risques et décisions du propriétaire

**Groupes et appels à plusieurs.** L'app n'a aujourd'hui que la conversation et l'appel à deux. Les groupes, les rôles et l'appel à plusieurs
n'existent que dans les salons.
- Perdu si on supprime tout : `engine/salon/src/groupe.rs` et `politique.rs`, avec leurs essais à 200 membres et d'attaque.
- Moins grave : l'appel à plusieurs du site (`web/src/salon/appel*.ts`) est du code de navigateur, à réécrire pour l'app de toute façon.
- **Conseil** : supprimer les salons du site et du serveur maintenant, garder le code de groupe du moteur jusqu'aux groupes de l'app, et noter
  l'étiquette git et les fichiers de référence dans `reste-a-faire.md`.

| À décider | Conseil |
|---|---|
| Liens, salons et accès offerts encore vivants | geler, attendre 7 jours, puis installer ; ne rien couper en plein usage |
| Quand mettre en ligne ? L'app n'est pas publiée : le site n'offrirait plus aucun service, ni création de compte (D42-205) | coder maintenant, ne mettre en ligne qu'avec une présentation honnête (« app à venir ») |
| Bouton « geler » : il ne bloque que partages et salons, donc plus rien ensuite | lui faire bloquer les nouveaux comptes et les nouveaux fichiers ; sinon le retirer. Le laisser serait un faux garde-fou |
| Signalements du tableau de bord : ils ne portent que sur partages et salons | retirer l'écran ; le refaire avec le signalement de l'app |
| Paiement unique sur le site (D42-180 le garde encore) | le retirer aussi : seule reste l'offre Confort par les magasins, dont **aucun code n'existe** |
| Verrou d'ouverture du site : il protège des listes qui n'existeront plus | le retirer du site ; l'app a le sien |

Autres risques :
- **Moyen**, tests du site en baisse forte pendant le lot 4 : ne jamais supprimer un test avant d'avoir dit ce qui le remplace (§4).
- **Moyen**, `web/src/messagerie/appels.ts` reçoit encore des corrections : porter les prochaines, garde-fous compris, dans `engine/messagerie`.
- **Faible**, une ancienne page ouverte dans un navigateur appellera des routes disparues : réponse 404, à vérifier à l'écran au lot 5.
