# Tableau de bord d'administration — conception

**Depuis le 1er janvier 2027 (D42-296), plus de jeton d'administration ni de page servie par le serveur** : lien à usage unique, session et pages sont décrits dans
`2027-01-01-panneau-local-design.md`, qui l'emporte sur ce qui suit.

Date : 13 novembre 2026.

## Intention et pourquoi

Donner à l'exploitant une **vue d'ensemble et des commandes** du serveur en marche, sans passer par SSH + ligne de commande à chaque fois : voir la santé (disque, charge, signalements en attente), geler/dégeler les créations, traiter un lien signalé, basculer le stockage S3, et déclencher l'effacement d'urgence. Aujourd'hui tout cela existe en **ligne de commande** (`shhdrop admin freeze|unfreeze|destroy -|wipe`, `shhcheck health`) ; le tableau de bord les réunit dans une page.

## La contrainte de sécurité qui gouverne tout

Le serveur « ne voit rien » et n'a **pas de compte**. Un tableau de bord est une **surface privilégiée et authentifiée** : c'est la cible la plus intéressante du service, car une prise de contrôle donne `wipe` (tout effacer) et `freeze` (couper le service). Donc :

- Il ne révèle **jamais** de contenu, de nom, de clé, d'identifiant de partage/salon ni d'adresse IP (il n'y a rien de tel à montrer : seulement des agrégats).
- Il n'est **jamais** exposé sur le site public ni sur une URL devinable.
- Son pouvoir d'administration ne traverse **jamais** l'Internet public en clair.
- Il n'écrit aucune adresse IP ni identifiant sur disque (règle du projet).
- Un échec d'authentification ne distingue pas « mauvais jeton » de « route inconnue » (temps constant, réponse fixe), comme les actions du créateur de salon.

## Objectifs

Une **vue de tout le système** (demande du 13 novembre : « déterminons toutes les options qu'on peut afficher pour avoir une visu du système entier »), sous une seule règle : **tout ce qui est agrégé s'affiche ; rien qui touche un identifiant, une adresse IP ou un contenu**. Valeurs **lues en direct** à chaque affichage, **jamais enregistrées** (aucune série dans le temps sur disque). Inventaire complet ci-dessous.

## Inventaire complet de ce qui s'affiche

Légende — **Dispo** : la donnée existe déjà dans le serveur. **Nouveau** : un compteur ou une lecture agrégée à ajouter (en mémoire seulement). **Phase** : 1 = codé maintenant ; 2 = plus tard (dépend d'une autre conception).

### A. Santé et état général
| Information | Source | Dispo / Nouveau | Phase |
|---|---|---|---|
| Serveur en marche, depuis quand (durée de fonctionnement) | heure de démarrage gardée en mémoire | Nouveau | 1 |
| Version de Go et empreinte de compilation (si présente) | `runtime/debug.ReadBuildInfo` | Dispo | 1 |
| Créations gelées ou non | `Service.Frozen()` | Dispo | 1 |
| Salon activé ou non (`SHH_SALONS`) | configuration | Dispo | 1 |
| HTTP/3, origine du salon | configuration | Dispo | 1 |
| Alerte signalements (oui / non) | `reportCounter.alert` (booléen, §15.2) | Dispo | 1 |
| Stockage S3 actif ou non | drapeau du stockage objet | Nouveau | 2 (doc S3) |

### B. Stockage et disque
| Information | Source | Dispo / Nouveau | Phase |
|---|---|---|---|
| Espace disque libre et total | `statfsFree(SHH_DATA_DIR)` | Dispo | 1 |
| Plafond de stockage `SHH_STORAGE_MAX` | configuration | Dispo | 1 |
| Octets des partages | `Service.UsedShares()` | Dispo | 1 |
| Octets des pièces et conversations du salon | `salon.Manager.UsedBytes()` | Dispo | 1 |
| % du plafond utilisé, place restante | calculé | Dispo | 1 |
| Réserve « nouveaux venus » (dernier huitième) | calculé (`StorageLimit`) | Dispo | 1 |

### C. Mémoire et moteur d'exécution
| Information | Source | Dispo / Nouveau | Phase |
|---|---|---|---|
| Mémoire utilisée / limite `GOMEMLIMIT` | `runtime.MemStats`, `debug.SetMemoryLimit(-1)` | Dispo | 1 |
| Nombre de goroutines | `runtime.NumGoroutine` | Dispo | 1 |
| Fils du système (à comparer à `pids_limit`) | `/proc/self/status` (Threads) | Dispo | 1 |
| Ramasse-miettes : nombre de passes, dernière pause | `runtime.MemStats` | Dispo | 1 |
| Trames du salon en mémoire / plafond global | `tramesGlob` / `SHH_SALON_FRAMES_TOTAL` (S1) | Dispo | 1 |

### D. Capacité et charge (places)
| Information | Source | Dispo / Nouveau | Phase |
|---|---|---|---|
| Plafonds : envois, lectures, surveillances, WebSocket, appels disque | `config.Capacity` | Dispo | 1 |
| Surveillances tenues / plafond | `Service.WatchCount()` | Dispo | 1 |
| Octrois et budgets de lecture actifs | `Service.GrantCount()`, `BudgetCount()` | Dispo | 1 |
| Connexions WebSocket du salon ouvertes / plafond | `salon.Manager` (connexions servies) | Dispo | 1 |
| Appels disque en cours / plafond (`SHH_DISK_OPS_MAX`) | `blob.Gate` (usage) | Nouveau (lecture publique) | 1 |
| Envois et lectures de segments en cours | compteurs de places | Nouveau | 2 |

### E. Partages (agrégats, jamais un identifiant)
| Information | Source | Dispo / Nouveau | Phase |
|---|---|---|---|
| Partages vivants, par état (envoi en cours, prêt, en fin de lecture) | `SELECT state, count(*) … GROUP BY state` | Nouveau | 1 |
| Répartition par palier de taille | `GROUP BY bucket` | Nouveau | 2 ⚠️ |

### F. Salons (agrégats, jamais un identifiant)
| Information | Source | Dispo / Nouveau | Phase |
|---|---|---|---|
| Salons vivants / `SHH_SALONS_MAX` | `salon.Manager` | Nouveau (lecture agrégée) | 1 |
| Sièges occupés au total | somme des sièges, sans dire où | Nouveau | 1 |
| Octets des conversations | `octetsConv` | Dispo | 1 |
| Paniques récupérées dans l'entretien | `Manager.PaniquesTick()` | Dispo | 1 |

### G. Sécurité et abus (agrégats)
| Information | Source | Dispo / Nouveau | Phase |
|---|---|---|---|
| Alerte signalements (oui / non) | voir A | Dispo | 1 |
| Refus par limite de débit (nombre, sans adresse) | compteur global | Nouveau | 2 |
| Destructions au 5ᵉ / 10ᵉ mot de passe faux | compteur global | Nouveau | 2 |

### H. Actions (commandes depuis la page)
| Action | Réutilise | Phase |
|---|---|---|
| Geler / dégeler les nouveaux comptes, et à part les nouveaux fichiers (réversible) | fichiers `gel-comptes` et `gel-fichiers` (comme `admin freeze`) | 1 |
| Détruire un lien signalé (partage ou salon) | `DestroyAdmin`, destruction de salon | 1 |
| Basculer S3 actif / inactif | doc S3 | 2 |
| **Effacement d'urgence `wipe`** | — | **jamais dans la page** (voir décision) |

### I. Exclu, définitivement (le tableau de bord ne doit pas devenir une fuite)
- Liste ou identifiant de partage, de salon, de pièce.
- Adresses IP, blocs /48, tout compteur **par** adresse (le paquet `limits` n'expose que des décisions par adresse, précisément pour ça).
- Contenu, noms de fichiers, clés, liens, mots de passe, pseudonymes, membres d'un salon.
- Heure de création d'un partage ou d'un salon précis (fuite Z1).
- Historique, courbes, séries temporelles enregistrées sur disque ; journal des accès.

### Points signalés (⚠️), avec le choix par défaut retenu
- **Nombre exact de signalements** : l'alerte horaire de la spec (§15.2, §36 S21) reste un **booléen**, pour qu'un compteur ne révèle pas l'activité. Les agrégats par catégorie depuis le démarrage, ajoutés ensuite (spec §9.5 ; conception du compte par e-mail §21.10.3, R14), sont une autre ligne.
- **Répartition par palier de taille** (E) : agrégée, mais elle dessine la distribution des tailles. Mise en phase 2.
- **Faible trafic** : avec très peu d'utilisateurs, des agrégats (« 1 salon, 2 sièges ») peuvent désigner une activité précise. L'exploitant a de toute façon accès à la base par SSH : le tableau de bord n'ajoute aucune exposition nouvelle, mais il ne doit rien **enregistrer**.

## Décision : pas d'effacement d'urgence (`wipe`) dans la page

Un jeton d'administration volé doit pouvoir faire **le moins de mal possible**. Geler est réversible ; détruire un lien signalé ne touche qu'un partage. Mais `wipe` efface tout, sans retour. **Il reste en ligne de commande seulement** (`shhdrop admin wipe --yes`, par SSH), là où il exige déjà une confirmation explicite. Ainsi, même un tableau de bord compromis ne peut pas tout effacer.

## Non-objectifs

- Aucune statistique par partage, par salon, par personne ou par adresse. Agrégats seulement.
- Aucun historique persistant (pas de journal d'accès sur disque ; au plus un compteur en mémoire).
- Pas de gestion de comptes utilisateurs (il n'y en a pas), pas de multi-admin fin pour l'instant.
- Pas la conception du **stockage S3 lui-même** : c'est un document à part (`2026-11-13-stockage-s3-design.md`) ; ici on n'expose que la **bascule** et l'état.

## Anti-objectifs (ce qui serait un échec même si ça « marche »)

- Le tableau de bord atteignable depuis l'Internet public sans barrière forte.
- Une fuite d'identifiant, d'IP ou de contenu par une page d'administration.
- Une page d'administration qui, compromise, laisse faire `wipe` sans une seconde preuve.
- Un couplage qui, si le tableau de bord tombe ou est bogué, dégrade le service public (cloisonnement : un problème ici ne doit rien casser ailleurs — règle du projet).

## Approches envisagées

1. **Page servie en local seulement (127.0.0.1), atteinte par tunnel SSH — _(recommandé)_.** Le serveur Go sert les routes d'administration sur un **écouteur distinct lié à 127.0.0.1** (port séparé, jamais le port public, jamais derrière Caddy). L'exploitant y accède par `ssh -L` depuis sa machine. Auth : un **jeton admin** long tiré au déploiement (variable d'environnement, jamais sur disque de données), comparé en temps constant ; ou, mieux, rien de plus que l'accès SSH lui-même (qui est déjà la clé du royaume). Surface d'attaque **minimale** : aucune nouvelle porte ouverte sur Internet ; qui peut l'atteindre pouvait déjà tout faire en SSH. Inconvénient : il faut un tunnel SSH (une ligne), pas un simple favori.
2. **URL publique secrète + mTLS.** Accessible depuis Internet sur un chemin non devinable, protégé par **certificat client** (mTLS, vérifié par Caddy ou le serveur). Plus pratique à distance. Mais : une nouvelle porte authentifiée sur Internet, une PKI client à gérer, et une surface plus grande pour une utilité (confort à distance) faible face au risque. **Écarté** sauf besoin explicite.
3. **Rester en ligne de commande, enrichir `shhcheck`.** Pas de page : on ajoute des sous-commandes de lecture et la bascule S3 à `shhdrop admin` / `shhcheck`. Zéro nouvelle surface web. C'est le plus sûr, mais c'est ce qu'on a déjà, sans la « vue d'ensemble » demandée.

**Retenu : approche 1** *(proposé)*. Elle donne la page demandée tout en gardant le pouvoir d'administration **hors de l'Internet public** : c'est le meilleur rapport sécurité / utilité pour un service de ce niveau de confidentialité.

## Ce qui est décidé (sous réserve de validation)

- **Exposition** : écouteur HTTP distinct lié à `127.0.0.1:<port admin>` (défaut proposé : non exposé par `compose.yaml`, port publié seulement vers l'hôte, pas vers Internet). Jamais servi par Caddy. Variable `SHH_ADMIN_LISTEN` (vide = tableau de bord désactivé : par défaut **désactivé**, activé explicitement au déploiement).
- **Authentification** : jeton `SHH_ADMIN_TOKEN` (≥ 32 octets aléatoires), en-tête `Authorization`, comparé en temps constant ; absent ou faux → réponse fixe, aucune distinction de route. Jeton jamais écrit sur disque de données, jamais journalisé.
- **Données** : les lectures réutilisent les compteurs déjà tenus en mémoire (capacité, usage disque, salons/partages vivants, signalements) et `shhcheck health` ; **aucune nouvelle requête** qui lirait des identifiants. Agrégats uniquement.
- **Actions** : réutilisent les fonctions existantes — geler / dégeler (fichiers `gel-comptes` et `gel-fichiers`, comme `admin freeze`) et destruction d'un lien signalé (lien lu dans le **corps** d'un POST, jamais dans l'URL, comme `admin destroy -` le lit sur l'entrée standard). **`wipe` n'est pas dans la page** (décision ci-dessus).
- **S3** : la page lit et bascule un drapeau d'état du stockage objet ; le comportement de S3 lui-même est défini dans son propre document. La bascule ne fait que poser le drapeau (et le dire à l'exploitant) ; elle ne migre pas les données.
- **En-têtes et CSP** : la page d'administration a sa **propre CSP stricte** (`default-src 'self'`, pas de tiers, Trusted Types), `no-store`, `X-Frame-Options: DENY`. Aucune ressource tierce (règle du projet).
- **Cloisonnement** : l'écouteur d'administration est séparé ; une panique dans un gestionnaire d'administration ne touche pas le serveur public (récupération par gestionnaire, comme ailleurs). Si l'écouteur d'administration ne démarre pas, le serveur public démarre quand même (le tableau de bord est un plus, pas une dépendance).
- **Interface** : une seule page sobre, aux couleurs du site, lisible au téléphone ; une signification par couleur (bleu = agir, ambre = attention/gel, corail = détruire/wipe). Rien d'« joli » au prix de la clarté : c'est un poste de pilotage.
- **Tests** : auth en temps constant et réponse fixe (jeton absent, faux, de mauvaise longueur : même réponse) ; aucune IP ni identifiant dans les réponses (fouille de l'état JSON) ; aucune route `wipe` ; le lien signalé jamais accepté dans l'URL ; l'écouteur d'administration absent du port public et refusé hors boucle locale ; tableau de bord désactivé par défaut (`SHH_ADMIN_LISTEN` vide) ; jeton trop court refusé au démarrage ; un plantage d'un gestionnaire d'administration ne tue pas le serveur public.

## Laissé au constructeur

Noms internes, découpage des fichiers (un paquet `internal/adminui` servi par un écouteur dédié dans `main.go`), forme exacte des composants de la page, format précis des réponses JSON de lecture, et la forme des tests ci-dessus.

## Choix retenus

1. **Exposition** : local (127.0.0.1) + tunnel SSH. URL publique + mTLS écartée (porte de plus sur Internet).
2. **Authentification** : jeton admin long, temps constant. Comme la page n'est joignable que par SSH, c'est une seconde barrière, pas la seule.
3. **`wipe`** : hors de la page, ligne de commande seulement.
4. **Dernier accès admin** : rien n'est gardé (ni sur disque ni affiché) — moins on garde, moins il y a à voler.
5. **Signalements** : booléen (choix validé de la spec), pas de nombre.

## Ordre de réalisation

- **Phase 1 (maintenant)** : écouteur local, jeton, page unique, état JSON (A à G sauf ce qui est marqué phase 2), actions geler / dégeler / détruire un lien signalé, tests.
- **Phase 2** : bascule S3 (après sa conception), compteurs nouveaux (refus de débit, envois et lectures en cours, destructions par mots de passe faux), répartition par palier si validée.

## État de réalisation (phase 1 codée)

Codé et testé : paquet `server/internal/adminui` (page, état JSON, actions), câblage dans `server/cmd/shhdrop/admin_serve.go`, variables `SHH_ADMIN_LISTEN` et `SHH_ADMIN_TOKEN` (`server/internal/config`). Désactivé par défaut ; `deploy/compose.yaml` n'est **pas** modifié (activation décrite dans `deploy/README.md` §4, à décider par l'exploitant).

Précisions apportées à l'implémentation :

1. **Adresse d'écoute (moyenne, exploitation).** « Lié à 127.0.0.1 » ne marche pas en production : le serveur tourne dans un conteneur, dont la boucle locale n'est pas joignable par un tunnel SSH. Retenu : mêmes règles que `SHH_LISTEN` (boucle locale ; ou, derrière le proxy déclaré, l'adresse du réseau interne), et **chaque requête** n'est servie que si son pair est la boucle locale ou `SHH_TRUSTED_PROXY` (la machine). Une requête relayée par Caddy (`X-Shh-Client-IP`) est refusée.
2. **La page elle-même est servie sans jeton (faible).** Un navigateur ne peut pas envoyer d'en-tête `Authorization` en ouvrant une page. Les trois fichiers de la page (HTML, CSS, JS : aucune donnée, aucun secret) sont donc servis sans jeton, au pair autorisé seulement ; tout `/api/*` exige le jeton et répond de façon uniforme sinon. L'authentification « Basic » du navigateur a été écartée : le navigateur la rejoue tout seul, ce qui permettrait à un autre site de déclencher un gel ou une destruction.
3. **Adresse du pair lue hors de `clientip.go` (faible, §36 S2).** `adminui.peerOK` lit `RemoteAddr` pour le contrôle du point 1 ; le test `api/minimize_test.go` l'autorise à cet endroit précis. Aucun en-tête nouveau n'est lu (`Authorization` et `X-Shh-Client-IP` étaient déjà dans la liste blanche). §36 S2 de la spécification est à amender d'une ligne.
4. **HTTP/3 n'est pas affiché** : c'est un réglage de Caddy, le serveur Go ne le connaît pas.
5. **Le jeton n'est pas gardé en clair par le serveur** : seule son empreinte SHA-256 est en mémoire ; la comparaison se fait sur les empreintes, en temps constant.

Demandés et **non codés** : nombre de comptes ouverts, d'abonnés, total de liens ou de fichiers partagés. Un total cumulé de partages est interdit par §9.5 et §35.1 de la spécification (« compteurs de partages créés, d'ouvertures, d'octets servis ») ; le nombre de fichiers d'un partage est inconnu du serveur (manifeste chiffré). Comptes et abonnés : voir « Version finale » ci-dessous.

## Statistiques d'usage

Demande confirmée (« un dashboard admin complet avec des stats sur l'utilisation du site »). Codé : compteurs depuis le démarrage, en mémoire, un entier chacun (détail et limites : amendement du 13 novembre à la fin de la spécification principale). Cela remplace, dans ce document, « aucune statistique », « aucun compteur nouveau » et la note « Aucun total cumulé » de la page. Restent hors de la page : tout total gardé sur disque, toute courbe dans le temps, le nombre de fichiers, les comptes et les abonnés (rien à compter tant que §37 et §38 ne sont pas codés).

## Corrections de sécurité

Remplacent les passages correspondants plus haut (jeton, hôte, lien collé) :

- **Jeton** : le serveur ne reçoit que l'empreinte SHA-256 du jeton (`SHH_ADMIN_TOKEN_SHA256`) ; le jeton (`openssl rand -hex 32`) reste chez l'exploitant. `SHH_ADMIN_TOKEN` en clair : développement local seulement, refusé au démarrage avec `SHH_BEHIND_PROXY=1`. **Migration** : un serveur configuré avec l'ancienne variable refusera de démarrer (site public compris) tant qu'elle n'est pas remplacée par l'empreinte (`deploy/README.md` §4).
- **Frein global après un jeton faux** : 250 ms de plus par essai faux, plafond 2 s, rien gardé par adresse, réponse identique. C'est un frein, pas un verrou : avec C connexions simultanées, environ C essais toutes les 2 s.
- **Hôte** : seuls `localhost`, `127.0.0.1` et l'adresse d'écoute sont servis (n'importe quel port, le tunnel SSH le change) ; tout autre `Host` reçoit le refus uniforme, page comprise.
- **Page** : le jeton est oublié et la saisie réaffichée sur un refus, une réponse inattendue, trois échecs réseau de suite ou la fermeture de l'onglet ; plus aucun envoi sans jeton.
- **Lien collé** : traité en octets de bout en bout et ses copies effacées au mieux ; il reste le tampon de lecture de net/http et l'état interne de HMAC, hors de portée.
- **Destruction d'un salon** : faite par le gestionnaire du serveur en marche (salon fermé tout de suite) ; « détruit » n'est rendu que si la ligne et les pièces sont parties, sinon « l'effacement se termine en arrière-plan ».
- **Empreinte de compilation** : gravée dans le binaire à la construction de l'image (`SHH_BUILD_ID`).

Proposé, non codé : écouteur d'administration sur une socket Unix réservée à root ; valeurs de `/api/state` arrondies et au plus une lecture par seconde, pour ôter le capteur d'activité en temps réel à qui volerait le jeton.

## Tableau de bord finalisé

Renvoi : la page finalisée (onglets État, Signalements, Bannissements, Comptes, Usage, Actions ; salons signalés par référence de 10 min ; bannissements ; agrégats des comptes) est décrite dans `2026-11-14-compte-email-design.md` §21.14 et codée au lot 7 (`server/internal/adminui/comptes.go`, `server/internal/compte/{bannir,agregats}.go`, `server/cmd/shhdrop/admin_serve.go`, `shhdrop admin bannir -` et `shhdrop admin bannis …`). Les règles de ce document restent : écouteur local, jeton en empreinte, frein, contrôle de l'hôte, refus uniforme, aucun `wipe`, rien sur disque.

Écarts à §21.14.5 :

1. **Liste des bannissements en `POST /api/banned { filtre, page }`** (au lieu de `GET /api/banned?filtre=&page=`) : la page refuse tout paramètre d'URL (règle de ce document, test `TestRefusUniforme`) ; la garder est plus simple et plus sûr qu'une exception.
2. **Compteurs par catégorie lus dans `GET /api/state`** (`usage.signalements_partage`, `usage.signalements_salon`, déjà là depuis le lot 6) ; `GET /api/reports` ne rend que la liste des salons signalés.
3. **« Introuvable » répond 200 `{"introuvable":true}`**, pas 404 : un 404 est le refus uniforme, qui fait oublier le jeton à la page.
4. **Sans `SHH_COMPTES=1`**, les routes du compte répondent comme une route inconnue ; la liste des salons signalés reste (destruction), sans créateur.
5. `GET /api/state` gagne le booléen `sante.comptes_actif` (la page montre ou cache les onglets du compte).

## Version finale

Tout ce qu'un administrateur peut gérer. Ajouté, sous les mêmes règles (agrégats seulement, compteurs en mémoire depuis le démarrage ou `COUNT` sur les bases existantes, rien de nouveau sur disque) :

- **Comptes** : inscrits aujourd'hui et ces 7 jours (`cree_jour`, déjà gardé au jour).
- **Paiement** (onglet, `SHH_PAIEMENT=1`, `GET /api/payment`) : pass Plus et Pro valables, pass révoqués gardés, commandes en attente, abonnements qui se renouvellent, anomalies (lus dans `paiements.db`) ; plafond des commandes récentes ; par prestataire depuis le démarrage : pages créées, paiements crédités, anomalies, remboursements et litiges, webhooks refusés ; révocations à la main ; jetons émis et dépensés par offre, rendus. **Aucun montant**, même agrégé (le serveur ne garde aucun montant ; le chiffre d'affaires se lit chez le prestataire).
- **Appels** : relais configuré, appels proposés, salons aux appels ouverts, appels ouverts par un jeton et identifiants du relais donnés depuis le démarrage. Le serveur ne voit pas les appels eux-mêmes : « appels en cours » n'est pas mesurable sans toucher à la signalisation ; l'état réel du relais se lit sur la machine (il ne parle jamais au serveur).
- **Trafic sortant** : plafond par partage (`SHH_SHARE_EGRESS_MAX`) et refus à ce plafond ; ce plafond est par partage, il n'existe pas de plafond global à comparer aux octets servis.
- **Usage** : partages payants par offre.
- **Action** : suspendre et rétablir les ventes (`POST /api/payment/suspend|retablir`), en mémoire jusqu'au redémarrage ; nouvelles commandes refusées (503 `busy`), webhooks toujours traités, pass payés intacts. Réversible et sans perte, comme le gel.

Écarté : couper les appels depuis la page (les identifiants déjà donnés valent 4 h : seul l'arrêt du relais coupe, par SSH) ; montant ou chiffre d'affaires ; total cumulé de partages sur disque (§9.5, §35.1) ; sonde du relais TURN depuis le serveur (aucune route vers lui).

## Historique quotidien, accueil, erreurs et versions (2 décembre 2026, D42-57)

Décision du propriétaire : rendre la page utile dans la durée. Remplace, pour ce qui suit, « aucune série dans le temps sur disque » (Objectifs, I) et « montant ou chiffre d'affaires » (Écarté, « Version finale »).

**Historique quotidien (`server/internal/historique`, `stats.db`).**

- Base à part dans `SHH_DATA_DIR`, ouverte seulement avec `SHH_ADMIN_LISTEN` (sans page pour la lire, rien n'est gardé). Une table `jours` : `jour` (minuit UTC, secondes Unix) et une colonne INTEGER ≥ 0 par compteur (CHECK en base). `PRAGMA user_version` = 1 ; une colonne ajoutée plus tard l'est à l'ouverture (DEFAULT 0) ; une version plus récente laisse l'historique fermé, le service démarre.
- Compteurs : partages créés, envois terminés, ouvertures (déverrouillages), octets reçus et servis, destructions, salons créés, entrées, appels ouverts, inscriptions (comptes actifs), partages payants Plus et Pro, pass vendus par offre et durée (paiements crédités, `paiement.Service.Ventes`), signalements de partages et de salons, catégories d'erreurs (ci-dessous), expéditeurs distincts du jour (`limits.DistinctCreators`, plus haut relevé du jour : figé au dernier relevé avant minuit ; après un redémarrage, le plus haut des deux), pics d'envois et de lectures (`limits.Slots.PicFenetre`), disque libre et octets occupés (dernier relevé du jour).
- Relevé (`Historique.Releve`) chaque minute et à minuit UTC, plus un à l'arrêt : la différence avec le relevé précédent des compteurs du processus s'ajoute au jour ; à minuit, elle va au jour fini. La ligne n'est écrite que si elle a changé. Au redémarrage, la journée reprend sa ligne ; les compteurs du nouveau processus repartent de zéro, la différence reste juste. Purge : `jour <= aujourd'hui − 400 j`, à l'ouverture et à minuit.
- Le résumé (aujourd'hui, hier, 7 jours, 7 jours d'avant, chiffre d'affaires estimé, jours restants) est recalculé au relevé : `/api/state` le lit sans toucher à la base, et rien n'y est daté à mieux que la minute (comme les compteurs lents).
- Le nombre de fichiers et leurs types ne sont pas comptés : le serveur ne les connaît pas.

**Chiffre d'affaires estimé** : pass vendus × prix public de l'offre (`paiement.Prix`, `offres.go`), en centimes, par jour, mois UTC et sur l'historique gardé. Toujours affiché « estimé » : ni remboursement, ni rétractation, ni écart de cours ; le montant réel se lit chez le prestataire.

**Santé** : envois abandonnés sur 7 jours (créés − terminés) ; refus de débit et au plafond de sortie ; 5xx ; temps de réponse de l'API (`usage.Latences` : 60 minutes × histogramme à bornes fixes, en mémoire ; moyenne et borne haute de la case du 95e centile ; hors segments, surveillances et WebSocket) ; jours avant disque plein et plafond atteint au rythme des 7 derniers jours (-1 : moins de 7 jours d'historique ; -2 : rien ne se remplit). **Dernière sauvegarde réussie : non codée** — elle est notée sur la machine (`/var/lib/shhdrop-sauvegarde/ok`), hors du conteneur ; la monter dans le conteneur ajouterait une dépendance pour un doublon de l'alerte quotidienne.

**Alertes** (bandeau) : disque bas (`adminui.DisqueBas` : moins de 10 % de disque ou de plafond, ou moins de 14 jours), salons signalés en attente (compte de `GET /api/reports`, relu chaque minute par la page : `/api/state` ne prend jamais le verrou d'un salon), 5 signalements dans l'heure, gel, ventes suspendues, historique indisponible ou écriture ratée, vidages ratés, erreurs du jour.

**Erreurs et problèmes** (demande complémentaire du propriétaire, même jour) : catégories fixes, jamais un texte, une route exacte, une adresse ni un identifiant. 5xx par groupe de routes (partages, salons, compte, paiement, autres : `api.mesurer`) ; paniques récupérées (gestionnaires de l'API, entretien, entretien du salon) ; tours d'entretien ratés (`janitor`) ; vidages du WAL ratés ; nettoyages ratés, passes de persistance ratées (écritures sur disque) et WebSocket fermés en erreur 1011 (salon) ; webhooks refusés, anomalies et relectures refusées (paiement) ; refus pour limites (débit, plafond de sortie). Pour chacune : depuis le démarrage, aujourd'hui (jour repris après un redémarrage), 7 jours, et heure UTC (à l'heure près) du relevé où elle a monté pour la dernière fois depuis le démarrage, en mémoire seulement. Leur historique quotidien est dans la même table.

**Versions** (`GET /api/versions`) : version de Go, identifiant de build (le même pour le serveur et le site, `SHH_BUILD_ID`), date et état du commit si le binaire porte l'empreinte vcs (`runtime/debug.ReadBuildInfo`) ; plus de liste des modules Go depuis le 30 décembre 2026 (« Entretien » dit déjà leurs failles). Aucun accès réseau : les mises à jour des dépendances se suivent par Dependabot et la CI. Proposé, non codé : une étape de CI qui produit au build un petit fichier « dépendances en retard » (sortie de `go list -m -u -json all` et `npm outdated --json`, réduite à nom, version, dernière version), copié dans l'image et lu par cette route ; et une date de construction reproductible (date du commit passée en `-ldflags`, comme `SHH_BUILD_ID`).

**Routes** : `GET /api/history` (90 derniers jours, `historique.Jour` : un entier par champ, le jour en secondes Unix) et `GET /api/versions` ; `GET /api/state` gagne `api` (temps de réponse), `historique` (résumé, nil si indisponible) et `alertes`. Les tests de forme refusent toute chaîne dans l'état et dans l'historique (`TestEtatQueDesAgregats`, `TestHistoriqueQueDesEntiers`, `TestTableauDeBord`).

**Tests** : `historique.TestServeurNeVoitRien` (une seule table, colonnes entières, CHECK qui refuse texte, BLOB, réel, négatif, heure), `TestRepriseApresRedemarrage`, `TestPurge400Jours`, `TestReleveEtMinuit`, `TestResumeCAEtDisque`, `TestErreursEtDerniereHeure` ; `api.TestMesurer` ; `adminui.TestHistoriqueRoute`, `TestVersions`, `TestDisqueBas` ; `TestPasDHistoriqueSansTableauDeBord` ; dates de `stats.db` dans `TestBrouillageDesDatesDuDossierDeDonnees`.

**Totaux par mois (30 décembre 2026, D42-226).** Table `mois` de `stats.db` : comptes créés, effacés, au total et actifs, envois déposés dans les boîtes, octets reçus, identifiants d'appel donnés ; gardés sans limite de durée, que des entiers. « Envois » : le serveur ne distingue pas un message d'un accusé, d'une réaction ou d'un leurre. Actifs : nombre de comptes dont `vu_mois` est ce mois, au plus haut du mois (il baisse quand un compte est effacé ou revient le mois d'après) ; rien de plus n'est gardé par compte, aucun compte par jour. Moins de 10 actifs (`MinActifs`) : ni les actifs ni les envois ne sont rendus (« moins de 10 »). Carte « Évolution par mois » : une mesure à la fois, l'année d'avant à côté, écart avec le mois précédent et le même mois de l'an dernier. `stats.db` est sauvegardée chaque jour avec les comptes (`deploy/sauvegarder.sh`).

**Temps réel et exactitude (30 décembre 2026, demande du propriétaire).** Remplace ce qui, plus haut, parle de lecture toutes les 5 s, de relevé à la minute pour l'affichage et de `GET /api/accounts`.

- *Lecture* : la page redemande `/api/state` 100 ms après chaque réponse, une demande à la fois. Pas de flux tenu ouvert : le jeton est vérifié à chaque fois, rien ne pend après une fermeture, et rien n'est demandé onglet caché. `/api/state` contient tout ce qui bouge (comptes, jour et mois en cours, relevés en mémoire à la lecture) ; `/api/history`, les jours et mois finis, n'est relu qu'au changement de jour ou après une coupure. L'écriture de `stats.db` reste à la minute.
- *Coût* : l'agrégat des comptes, seul à lire toute une table sur l'unique connexion de `comptes.db`, se repose vingt fois sa propre durée, quel que soit le nombre d'onglets (5 % de cette connexion au plus).
- *Coupure* : au bout de 3 s sans réponse, « Figé depuis N s » et un bandeau. Le jeton n'est plus envoyé tant que le port ne sert pas de nouveau exactement la même page (demandée sans jeton) ; la page reprend alors seule. Page différente, refus (404) ou 5 minutes de coupure : session fermée, jeton et chiffres effacés. Limite : un programme local qui recopierait la page à l'octet près recevrait le jeton à la reprise, comme il l'aurait eu à la saisie.
- *Petits nombres* : sous 10 comptes actifs dans le mois, les identifiants d'appel ne changent qu'une fois par minute et les envois restent masqués ; sous 10 téléphones connectés, « moins de 10 ». Le reste est à l'instant : pour qui regarde la page, une inscription, une connexion ou un fichier se date à la seconde quand il y a très peu de comptes. Accepté : page réservée à l'exploitant, et rien de cet instant n'est écrit.
- *Actions* : second appui dans les 5 secondes, jamais un double-clic ; ce qui est exécuté est ce qui est écrit sur le bouton, même si un autre onglet a changé l'état entre-temps. Sans réponse du serveur : « non confirmé ».
- *Essais* : `cmd/shhdrop/stats_test.go` (vraies actions, chaque nombre comparé), `web/ui-e2e/admin-direct.spec.ts` (deux onglets, coupure, autre programme, fermeture).

**Risques signalés** : (a) moyenne, confidentialité : avec très peu d'utilisateurs, un total d'un jour peut désigner une personne, 400 jours durant ; (b) réglé le 30 décembre 2026 : `stats.db` est copiée avant une mise à jour et sauvegardée chaque jour ; (c) faible : l'heure de la dernière erreur date un incident à l'heure près (en mémoire, jamais sur disque).

## Campagne d'essais du 6 décembre 2026 (zone administration)

Décisions du propriétaire du 6 décembre (campagne d'essais, n° 1, 36, 37) et constats ADMIN-1 à ADMIN-27 (sauf ADMIN-7 et ADMIN-8, zone offres), ROBUSTESSE-5, 7, 12 et 16 (`docs/suivi/campagne-essais/`).

- **Signalements** (n° 1, ADMIN-1, ADMIN-2, ROBUSTESSE-16) : `/healthz` porte `salon_signale` et `salon_signale_grave` (booléens, sans nombre ni identifiant) ; `deploy/alerte.sh` envoie un e-mail dès qu'un salon est signalé (« URGENT » pour les catégories 1 et 2). Une voix suffit pour supprimer un partage signalé en catégorie 1 ou 2 ; l'alerte « signalements » demande au moins 3 connexions distinctes dans l'heure (une seule personne ne la déclenche plus).
- **Vue d'ensemble** : jauge de la part gratuite ; refus attendus (gel, maintenance, place) comptés à part des erreurs 5xx (ROBUSTESSE-5) ; feu « Maintenance » et phrase de maintenance annoncée ou imminente à côté du bouton de gel (ADMIN-4) ; carte Stockage avec l'intitulé au-dessus de la valeur (ADMIN-26) ; courbes vides : « rien sur cette période », sans axe (ADMIN-24).
- **Modération** : ~~âge du compte créateur affiché, ancienneté remise à zéro dite et expliquée (ADMIN-3)~~ retirés (décision du propriétaire du 6 décembre, campagne d'essais, réponse finale sur ADMIN-3 : ni âge ni ancienneté du compte, plus de « Rendre l'ancienneté » ; la modération garde le bannissement) ; « Détruire un lien signalé » vérifie la forme du lien avant la confirmation (ADMIN-18) ; lien déjà supprimé par l'administration : « déjà supprimé par Shhgone le JJ/MM/AAAA » (ADMIN-19, marque gardée 30 jours) ; vérification d'un contenu signalé sans consommer d'ouverture expliquée (ADMIN-20).
- **Textes** : pluriels accordés (0 et 1 au singulier), « 1er » (ADMIN-11, ADMIN-27) ; relais d'appel « jusqu'à 4 h » (ADMIN-9) ; intitulés des comptes sans « rester connecté » (ADMIN-10) ; note des appels (ADMIN-25).
- **Accès offerts** : émojis composés acceptés dans les noms (ADMIN-21) ; renommage dans la page, sans boîte `prompt` (ADMIN-22) ; nom effacé aussi du journal WAL (point de contrôle après chaque changement, ADMIN-23).
- **API** : `application/json; charset=utf-8` accepté (ROBUSTESSE-7, nécessaire aux futures apps).
- **Site** : bandeau de maintenance sur toute la largeur, gel annoncé dès le chargement, boutons de création désactivés avant tout chiffrement (ADMIN-5, ADMIN-6, ROBUSTESSE-12).
- **Ligne de commande et exploitation** : voir la spécification §15.3 (n° 36, 37 ; ADMIN-12 à ADMIN-17) ; `GET /healthz/admin` (boucle locale seulement) sert `shhdrop admin etat` et `signales`.
- **Non retenu** : heure de fin arrondie dans les messages de la ligne de commande (ADMIN-11) : contraire à la règle « jamais l'heure » des données gardées.

## Mise au net du 30 décembre 2026

- **Deux gels** au lieu d'un : nouveaux comptes (`gel-comptes`) et nouveaux fichiers (`gel-fichiers`), un bouton chacun, `POST /api/freeze|unfreeze/comptes|fichiers`, `shhdrop admin freeze|unfreeze [comptes|fichiers]` (sans rien : les deux, comme la commande d'urgence).
- **« Sessions ouvertes » retiré** : un compte n'a qu'une session, le nombre répétait « Comptes ». Liste des modules Go retirée.
- **Pas de courbe « comptes actifs par jour »** : le serveur ne le sait pas. Il garde le mois du dernier usage (`vu_mois`) et l'échéance de la session, qui ne change plus après deux mois environ ; le dernier usage en mémoire est oublié après 2 h. Compter juste demanderait d'écrire le jour d'activité de chaque compte.

## Reprise du 30 décembre 2026

Ce qui suit remplace les passages contraires plus haut ; les onglets et la relecture 100 ms après chaque réponse ne changent pas.

- `POST /api/state` et `POST /api/entretien` : le corps est la dernière `suite` reçue (une empreinte par section, sans valeur en dehors du processus) ; la réponse ne porte que les sections changées, `{}` si rien n'a bougé. `GET` rend tout.
- Totaux de comptes relus au plus toutes les 20 fois la durée d'une lecture ; index `passkeys(h, be)`.
- « 7 jours » : les 7 derniers jours finis, comparés aux 7 d'avant.
- `POST /api/banned` accepte `{id}` pour retrouver un seul banni par son numéro.
- Serveur injoignable : aucune action ne part, pour ne jamais donner le jeton à un autre programme sur ce port.
- Une section illisible n'est jamais dite bonne.
- En-têtes de page (CSP, cadre, permissions) sur les fichiers de la page seulement ; `no-store`, `nosniff` et CORP partout.

## Retour sur captures du 30 décembre 2026 (D42-239)

- **Machine** : une carte, trois jauges pareilles (processeur, mémoire, disque), chacune « utilisé sur total » de la machine entière. Lu dans `/proc/stat`, `/proc/meminfo` et `statfs` : essayé dans un conteneur durci comme `compose.yaml` (non root, lecture seule, sans capacité, 1 Gio et 2 processeurs au plus), les deux premiers y disent bien la machine. En dessous, la part de Shhgone face à la limite de son conteneur (cgroup v2), car c'est elle qui casse la première. Seuils : orange dès 80 %, rouge au-delà de 90 %, sur la moyenne des 15 dernières secondes. Un relevé par seconde au plus, en mémoire, seulement quand la page demande l'état ; `/proc/loadavg` écarté : il compte aussi l'attente du disque.
- **« Place et mémoire » retirée** : les messages en attente se lisent sous le disque où ils sont ; un seul feu « Machine » au lieu de « Place » et « Mémoire ». Carte « Erreurs aujourd'hui » retirée, le feu le dit déjà.
- **Plus de plafond du nombre de comptes** (`SHH_COMPTES_MAX`, posé le 14 novembre avec le compte par e-mail) : il ne bornait que le disque, à 512 Kio par compte au pire. Restent les plafonds d'inscriptions (`SHH_COMPTES_JOUR`, par connexion, par bloc) : 250 Mo par jour au pire, et l'alerte de disque prévient dès 75 %, ou 14 jours avant.
- **Comptes utilisés ou non** : comptes en tout, utilisés ce mois, pas utilisés, comptés ensemble dans la base ; rien de plus n'est gardé (`vu_mois`). Sous 10 comptes utilisés, « moins de 10 ».
- **Téléphone** : un bouton menu avec le nom de la page et le nombre de pages à regarder ; il remplace le titre et la rangée d'onglets. Élément `popover` du navigateur : fermeture dehors ou par Échap et focus rendu sans code.
- **Clair et sombre** selon l'appareil, couleurs du site.
