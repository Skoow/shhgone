# Paiement des offres Plus et Pro : pass, jetons anonymes et OxaPay (conception)

> **État au 1er décembre 2026 (D42-54, décision du propriétaire)** : le paiement passe par **OxaPay**, par redirection vers sa page de paiement (§4) ; BTCPay Server est abandonné. Tant que la clé marchand d'OxaPay n'est pas posée sur le serveur, **aucun paiement n'est possible** : la page Offres et la bande d'offres montrent Plus et Pro avec « Bientôt », sans bouton de paiement actif ; `GET /api/payment` rend `"moyens": []` et `"vente": "bientot"`. Les anciens prestataires (Stripe, PayPal, NOWPayments) sont retirés (D42-44, D42-52). Ce document est réduit à ce qui reste vrai : pass au porteur et empreinte seule au serveur, jetons anonymes, limites des offres, TVA et note de vente, accès offerts, révocation à la main. Les numéros de section, de décision (DP-n) et de signalement (S-n) sont gardés, parce que le code les cite ; ceux qui ne s'appliquent plus sont dits « retirés ».

**Statut** : conception du 19 novembre 2026, réduite le 1er décembre. Complète la spécification principale §38 (offre payante), §36 (ce que voit le serveur) et la conception du salon v3 §8 (appels).

**Décisions reprises ici** :

1. **Paiement unique en cryptomonnaie seulement** (D42-44) : un mois ou un an, de date à date (D42-43) ; aucun abonnement, aucun prélèvement ; à la fin de la période le pass s'arrête, on rachète si on veut (un pass neuf par achat). **L'exploitant est le vendeur** (TVA, factures, remboursements, droit de la consommation).
2. **OxaPay** (D42-54) : seul prestataire, par redirection ; aucune identité envoyée (identifiant de commande, prix, description de l'offre) ; aucun remboursement automatique (§4, §5.5).
3. **Jetons anonymes Privacy Pass (RSA aveugle)** : un achat ne relie jamais les partages à une identité. Moteur Rust : `blind-rsa-signatures` (version épinglée) ; serveur Go : `github.com/cloudflare/circl` (version épinglée) ; mêmes résultats prouvés par des vecteurs communs ; exception écrite dans les règles du projet.
4. Le compte à rebours « à partir de la première ouverture » est **réservé à Plus et Pro** (pas encore codé).
5. Appels audio et vidéo des salons : **réservés à Plus et Pro, codés le 24 novembre** : un jeton anonyme ouvre les appels d'un salon pour tous ses membres jusqu'à sa fin (§7, §11 ; conception des appels §5.1). Paiement fermé : aucun appel.
6. Aucune ressource tierce sur le site : le paiement se fera par **redirection** vers la page de paiement, jamais de script tiers dans nos pages.
7. Le pays de l'acheteur n'est ni demandé, ni transmis, ni gardé (D42-45).

---

## 1. Ce qui est vendu (quand la vente sera ouverte)

| | Plus | Pro |
|---|---|---|
| Prix mensuel (sans TVA, franchise, D42-53 ; D42-103, 5 décembre, modifie D42-80) | 10 € | 25 € |
| Prix annuel (sans TVA, franchise, D42-53 ; D42-103) : 2 mois offerts | 100 € | 250 € |
| Taille par partage | 10 Go | 20 Go (D42-81) |
| Durée d'un partage | 2 ou 3 jours | 2, 3 ou 7 jours |
| Ouvertures (D42-90 : 10 pour toutes les offres, gratuit compris) | jusqu'à 10 | jusqu'à 10 |
| Compte à rebours à la première ouverture | oui (à coder) | oui (à coder) |
| Go inclus par mois (D42-97 : jetons de 10 Mo, un partage coûte ses octets réellement envoyés, à 10 Mo près ; D42-103 : 150 Go pour Plus) | 150 (15 360 jetons ; 1 536 émis par jour au plus) | 300 (30 720 jetons ; 3 072 par jour au plus) |
| Salons ouverts à la fois et places (D42-86, D42-87, D42-102 ; gratuit : 1 et 20) | 5, 20 places | 10, 20 places |
| Durée d'un salon (décision du propriétaire du 6 décembre, campagne d'essais ; gratuit : 1, 6, 12 ou 24 h) ; chaque message reste effacé 24 h au plus après son arrivée | jusqu'à 3 jours | jusqu'à 7 jours (3 ou 7 jours) |
| Durée de capture (caméra, micro du site ; D42-104 : la même pour toutes les offres, gratuit compris) | vidéo 5 min, vocal 30 min | vidéo 5 min, vocal 30 min |
| Appels audio et vidéo dans un salon (lancer un appel ; rejoindre est ouvert à tous) | **oui** (DP-14, même réserve de jetons) | **oui** |

Gratuit, pour comparaison (D42-104) : 2 Go par partage, 24 h, **4 Go par jour** et par connexion, 1 salon ouvert à la fois, salons de 24 h, appels de 2 min. Comparatif affiché (cartes et page Offres) : le prix, puis taille par partage, durée d'un partage, volume, salons ouverts à la fois, durée d'un salon (24 h, 3 jours, 7 jours ; 6 décembre), appels ; ce qui est le même pour tous dit en une phrase dessous.

Chiffres lus dans un seul endroit par couche : `web/src/limits.ts` (`PAID`) pour le site, `server/internal/paiement/offres.go` (`Offres`) pour le serveur ; un test compare les deux (prix, périodes, jetons).

- **De date à date (D42-43)** : un mois ou un an **du calendrier**. Le pass commence le jour (jour de Paris depuis le 5 décembre, point 14 ; jour UTC avant) du paiement confirmé (`debut_jour`) et finit à la même date du mois ou de l'an suivant ; pris le 29, 30 ou 31, il finit le dernier jour des mois plus courts puis revient à sa date. Paiement arrivé après la fin d'un pass : la période part du **jour du paiement**, qui devient la nouvelle date du pass. La réserve de jetons se recharge chaque mois aux mêmes dates. `30` et `365` restent les **identifiants** des deux périodes (API, colonne `jours`, `Formule.Jours`). Code : `ajouterMois`, `crediter` (`server/internal/paiement`).
- **Fin** : le pass s'arrête ; rien n'est prélevé, jamais.
- **Aucune promotion, aucun code promo, aucun essai gratuit, aucun prix barré** (§38.1). Cela vise l'offre publique : un **accès offert** (§5.8) n'est ni vendu, ni annoncé, ni demandable ; l'exploitant le donne de la main à la main à quelques personnes qu'il connaît.

## 2. Parcours (prévu, pas encore possible)

1. **Page Offres** (`/pricing`) : offre et durée ; moyen (cryptomonnaie, paiement unique, sans choix à faire) ; case **non cochée** « Je demande l'accès immédiat et je renonce à mon droit de rétractation pour la période commencée » (§9.4). Aujourd'hui : « Bientôt » sur Plus, Pro et le bouton, qui reste inactif.
2. **Pass** : le navigateur tire `P` (32 octets, `crypto.getRandomValues`) et le range **avant** la redirection dans le stockage de l'appareil (§6.1), avec la commande en attente.
3. **Commande** : `POST /api/payment/order` (en-tête `X-Shh-Pass: P`, corps : offre, période, moyen, renonciation, preuve anti-robot). Le serveur crée la commande (`id` aléatoire de 16 octets), demande la page de paiement au prestataire et rend son adresse ; le site la revérifie (§4.4), puis `location.assign(url)`. Sans clé OxaPay : aucun prestataire, la commande est refusée (400) et le site n'appelle pas la route.
4. **Page de paiement** d'OxaPay (`https://pay.oxapay.com/…`) : la personne choisit sa cryptomonnaie et paie.
5. **Retour** : `/pricing/return` (même adresse en cas de réussite ou d'abandon, **sans paramètre**). La page lit le pass en attente sur l'appareil, interroge `POST /api/payment/status` et affiche « Paiement reçu », « Paiement en attente » ou « Paiement non abouti ».
6. **Webhook signé** d'OxaPay → notre serveur, qui **relit le paiement chez OxaPay** avant tout crédit (§4.3). Le retour de la personne ne prouve rien.
7. **Droit** : paiement confirmé → le pass reçoit sa période et sa réserve de jetons (§5). Les jetons anonymes sont émis plus tard, à la demande de l'appareil, et dépensés à la création d'un partage payant ou à l'ouverture des appels d'un salon (§7).

**Sans compte** : tout marche. **Avec compte** : le pass est en plus rangé dans le coffre **privé** (§6.2), pour le retrouver sur un autre appareil.

## 3. Ce que voit chaque partie

| Partie | Voit | Ne voit jamais |
|---|---|---|
| OxaPay (tiers, D42-54) | de nous : l'**identifiant de commande** (aléatoire), le prix en euros, la description de l'offre (avec l'heure de la demande d'exécution immédiate, D42-55) ; sur sa page : l'adresse IP et le navigateur de la personne qui paie, ce qu'elle y saisit, la cryptomonnaie, la transaction et les portefeuilles | `P`, `Q`, jetons, partages, salons, compte |
| Notre serveur (au repos, `paiements.db`) | `Q` = empreinte du pass, offre, jours de début et de fin, jetons restants, commande (identifiant aléatoire), empreintes SHA-256 des références de paiement, jours ; pour un accès offert, le nom que l'exploitant lui donne (§5.8) | nom, e-mail, adresse, portefeuille, pays, adresse IP, heure précise, montant (déduit de l'offre), lien avec un partage, un salon ou un compte |
| Notre serveur (en direct) | `P` à l'état, à l'émission des jetons et à la révocation ; l'adresse IP de la requête (mémoire seulement, limites anti-abus) | — |
| Un voleur du disque | ce que garde `paiements.db` : combien de pass existent, leurs offres et leurs fins | `P` (seul `Q` est gardé : il ne permet ni de demander des jetons ni de lire l'état) |

**Règle** : `paiements.db` est une **base séparée** de `shares.db` et `comptes.db`, sans aucune colonne commune. Seulement des BLOB et des INTEGER (plus le nom d'un accès offert), dates au jour, jamais d'heure.

- **DP-2** : le prestataire reçoit un identifiant de commande aléatoire, jamais `Q` : il n'apprend rien de lié au pass.
- Qui réunirait les données du paiement et notre base pourrait relier une identité à un pass et à son offre (S6), **jamais** aux partages ni aux salons (jetons aveugles, §7).

## 4. OxaPay (D42-54)

Le paiement passe par **OxaPay**, passerelle de paiement en cryptomonnaie (décision du propriétaire du 1er décembre 2026, D42-54 ; BTCPay Server abandonné). Code : `server/internal/paiement/oxapay.go`, repris de l'ancien prestataire NOWPayments (même modèle : facture, redirection, webhook signé, relecture), branché sur l'interface `Prestataire` de `service.go`, sans SDK (bibliothèque standard Go).

### 4.1 Sources lues (1er décembre 2026)

`docs.oxapay.com` n'était pas joignable depuis la machine de développement (réseau limité) : les pages ci-dessous ont été lues par recherche, et le comportement confirmé dans le code des **deux bibliothèques officielles d'OxaPay** (`oxapay-python` 1.1.0, PyPI, `github.com/OxaPay/oxapay-python` ; `n8n-nodes-oxapay` 1.0.x, npm, `github.com/OxaPay/n8n-nodes-oxapay`). À relire par le propriétaire avant l'ouverture, sur le site d'OxaPay :

- `https://docs.oxapay.com/api-reference/payment/generate-invoice` : `POST https://api.oxapay.com/v1/payment/invoice`, en-tête `merchant_api_key` ; champs `amount`, `currency` (monnaie fiat permise : `EUR`), `lifetime` (15 à 2 880 min), `order_id`, `callback_url`, `return_url`, `fee_paid_by_payer`, `under_paid_coverage` (0 à 60 %), `mixed_payment`, `description`, `sandbox`, et `email` (**jamais envoyé**) ; réponse `{ data: { track_id, payment_url, expired_at, date }, message, error, status: 200, version }` ; `payment_url` sur `https://pay.oxapay.com/…`.
- `https://docs.oxapay.com/api-reference/payment/payment-information` : `GET https://api.oxapay.com/v1/payment/{track_id}`, même en-tête ; `data` porte `track_id`, `type`, `amount`, `currency`, `status`, `order_id`, `under_paid_coverage`, `txs`…
- `https://docs.oxapay.com/webhook` (et l'ancienne page `…/legacy/webhook`) : POST JSON vers `callback_url` ; en-tête **`HMAC`** = HMAC-SHA-512 du **corps brut**, en hexadécimal ; réponse attendue **200 et « ok »**, sinon jusqu'à 5 nouveaux essais ; un premier webhook « paying », puis « paid ».
- Statuts (filtre officiel de l'historique des paiements) : `waiting`, `paying`, `paid`, `manual_accept`, `underpaid`, `refunding`, `refunded`, `expired` ; la casse varie dans les webhooks (`Paid`) : ramenés en minuscules (espaces et tirets en `_`).
- **Clé de signature** : la page actuelle du webhook parle d'une clé « secrète » (`API_SECRET_KEY`), l'ancienne de la clé marchand ; la page actuelle, lue par recherche, dit aussi « your MERCHANT_API_KEY as the HMAC shared secret key », et les deux bibliothèques officielles signent les webhooks de paiement avec la **clé marchand** (et ceux des retraits avec une clé « payout », que nous n'avons pas). **Choix : la clé marchand**, un seul secret (`shh_oxapay_cle`). Si OxaPay donne un jour une clé de signature distincte, il faudra un second fichier : tous les webhooks seraient alors refusés (400), jamais acceptés à tort, et aucun crédit ne serait perdu (OxaPay réessaie ; la commande reste « en attente » 7 jours).
- **Bac à sable** : champ `sandbox: true` de la facture, même hôte et même clé. Non vérifié : que le bac à sable envoie les webhooks et que la relecture rende ses factures (README deploy §13.4).

### 4.2 Création de la facture

`Creer` : `amount` = prix du catalogue en euros (`Demande.Montant`, `"7.00"`), `currency` `EUR`, `lifetime` 60 min, `fee_paid_by_payer` 0 (le prix payé est le prix affiché), `under_paid_coverage` 0 (aucune tolérance), `mixed_payment` faux, `order_id` = identifiant de commande (32 hexadécimaux), `callback_url` = `<SHH_ORIGIN>/api/payment/webhook/oxapay`, `return_url` = `<SHH_ORIGIN>/pricing/return`, `description` = offre, durée et heure de la demande d'exécution immédiate (§9.4, D42-55), `sandbox` = `SHH_PAIEMENT_ESSAI`. Réponse HTTP 200 **et** `status` 200, sinon `ErrPrestataire` ; `payment_url` vérifiée contre `https://pay.oxapay.com/` (§4.4). Rien de personnel : ni e-mail, ni nom.

### 4.3 Webhook et relecture

Route `POST /api/payment/webhook/oxapay` (`handlers_paiement.go`) : corps lu jusqu'à 16 Kio en 3 s au plus, places équitables (`NewFairSlots`), plafond à part (`AllowWebhook`), exempté du contrôle `Sec-Fetch-Site` ; seul l'en-tête `HMAC` est copié vers le prestataire.

1. **Signature** : exactement un en-tête `HMAC`, 128 chiffres hexadécimaux, égal à HMAC-SHA-512(clé marchand, corps brut), comparé en temps constant (`hmac.Equal`) ; sinon 400, rien n'est lu.
2. **Lecture minimale** : un seul objet JSON ; `type` autre que `invoice` (retrait…) : rien ; `track_id` de 1 à 64 lettres ou chiffres ASCII, sinon rien (il entre dans le chemin de la relecture).
3. **Relecture** `GET /v1/payment/{track_id}` : **seule la réponse d'OxaPay décide** (le webhook ne sert qu'à dire « regarde cette facture »). Réponse refusée ou `track_id` différent : erreur 500 (OxaPay renvoie le webhook). `order_id` qui n'est pas une de nos commandes : rien.
4. **Traduction** : `paid` → « confirmé » avec le montant relu en centimes exacts et la devise ; le service crédite seulement si le montant est **exactement** le prix de la formule et la devise `eur` (sinon anomalie comptée, aucun crédit) ; `under_paid_coverage` relue non nulle → anomalie. `underpaid`, `manual_accept` → anomalie comptée, jamais créditée (le propriétaire règle à la main). `expired` → « non abouti ». `waiting`, `paying` : en attente. `refunding`, `refunded` : **sans effet** (D42-50 : le propriétaire rembourse et révoque à la main). Statut inconnu : rien.
5. **Idempotence** : l'empreinte de `track_id` (`empreinteRef`, préfixée « oxapay ») est rangée dans `refs` au premier « confirmé » (crédit ou anomalie) ; un rejeu ne change rien. Limite : une facture d'abord relue `underpaid` puis complétée (`paid`) reste en anomalie (référence déjà rangée) : réglée à la main.
6. Réponse 200 « ok » (texte), exigée par OxaPay.

### 4.4 Garde-fous communs

- **Adresse de redirection** vérifiée deux fois (serveur : `Origines`, `adressePermise` ; site : `ORIGINES`, `adresseSure`) contre la seule origine `https://pay.oxapay.com/` ; toute autre réponse → 502 `prestataire`, la commande s'efface.
- **Montant et devise** vérifiés à chaque confirmation (euros, centimes exacts), sur la relecture ; un écart → commande en « anomalie », aucun crédit.
- **Aucun journal** : rien du corps, des en-têtes ni de l'adresse n'est écrit (règle de tout le serveur).
- **Sortie** : le seul client HTTPS sortant (`http.go` : délai 20 s, aucune redirection suivie, 1 Mio lu au plus, aucune variable de proxy, une connexion par appel, User-Agent fixe) joint `api.oxapay.com` à travers le relais verrouillé `relais-oxapay` (`deploy/compose.yaml`, `shhcheck relais`, seule cible `api.oxapay.com:443`) ; le serveur reste sur le réseau `interne`.

## 5. Données gardées, idempotence, cycle de vie

### 5.1 `paiements.db` (schéma 6 : `passes.jetons` et `emis_n` comptent des jetons de 10 Mo, D42-97 ; migration v5 → v6 : `jetons × 10`, `emis_n × 10`, dans une transaction, sans perte ; v4 → v5 : `× 1 024 / 100`, D42-85)

```
passes(q BLOB(32) PK, offre INTEGER (1 Plus, 2 Pro), debut_jour, fin_jour,
       jetons INTEGER ≥ 0, recharge_jour, revoque INTEGER (0/1),
       emis_jour, emis_n,                 -- émissions du jour par pass (borne S9)
       offert INTEGER (0/1)) WITHOUT ROWID -- 1 : accès offert par l'exploitant (§5.8)
commandes(id BLOB(16) PK, q BLOB(32), offre, jours (30/365), renouvelle (toujours 0),
          moyen (3 crypto), etat (1 en attente, 2 payée, 3 non aboutie, 4 anomalie,
          5 révoquée), abonnement (toujours NULL), cree_jour, garde_jour) WITHOUT ROWID
refs(r BLOB(32) PK = SHA-256(« shhdrop/v2/paiement/ref » ‖ 0x00 ‖ prestataire ‖ 0x00 ‖ référence),
     commande BLOB(16), jour) WITHOUT ROWID
cles_jetons(jour, offre, sk BLOB PKCS#8) PK(jour, offre) WITHOUT ROWID
depenses(h BLOB(32) PK = SHA-256(jeton), jour) WITHOUT ROWID
noms_offerts(q BLOB(32) PK REFERENCES passes(q) ON DELETE CASCADE,
             nom BLOB(1..160)) WITHOUT ROWID   -- UTF-8, 1 à 40 caractères, offert = 1 seulement
```

- Fichier `SHH_DATA_DIR/paiements.db`, 0600, mêmes PRAGMA que `shares.db` (`secure_delete`, WAL), une connexion ; une base plus ancienne est migrée à l'ouverture. Colonnes `renouvelle` et `abonnement` : gardées vides depuis D42-44, à retirer à la prochaine migration. **Sauvegardée chaque jour avec `comptes.db`** (`deploy/sauvegarder.sh`, `deploy/README.md` §12.4, §13.1), dans son propre fichier chiffré, **sans les clés privées des jetons** ; à la restauration, tout jeton émis avant ne passe plus.
- Marquée « essai » ou « réelle » à sa création (`MarquerMode`, `base.go`) : refus de démarrer dans l'autre mode (S23).

### 5.2 Le pass `P` et son empreinte `Q`

- `P` : 32 octets aléatoires tirés par l'appareil (WebCrypto ; apps : générateur du système), ou par le serveur pour un accès offert (§5.8). Envoyé en base64url sans bourrage dans l'en-tête `X-Shh-Pass` (jamais dans l'adresse, jamais dans un corps), seulement vers `/api/payment/*`.
- `Q` = SHA-256(« shhdrop/v2/pass » ‖ 0x00 ‖ `P`), calculée **par le serveur** (**DP-6**). Vecteurs : `engine/vectors/paiement.json`, rejoués par le test Go.

### 5.3 Idempotence

- **Un paiement ne crédite qu'une fois** : chaque confirmation porte une référence de paiement du prestataire ; son empreinte est insérée dans `refs` **dans la même transaction** que le crédit ; une empreinte déjà présente → rien.
- Révocation, « non aboutie » : opérations idempotentes (état final).

### 5.4 Crédit d'une période

Dans une transaction (`crediter`) : nouveau pass → `debut_jour` = aujourd'hui, fin à la même date du mois ou de l'an suivant, réserve de la période (Plus 30, Pro 100) ; pass en cours → la période s'ajoute à sa fin ; pass fini → la période part d'aujourd'hui. Commande → « payée ». Un pass révoqué ne se recrédite pas (anomalie). Une commande n'accepte qu'un pass neuf : un pass déjà payé ou offert, révoqué compris, est refusé (`conflit`).

**Réserve de jetons** : à chaque demande d'émission (§7), si `recharge_jour` ≤ aujourd'hui < `fin_jour`, la réserve est **remise** à sa valeur (pas de report) et `recharge_jour` avance d'un mois (autant de fois que nécessaire).

### 5.5 Remboursement et révocation à la main

- **Remboursements faits à la main** par l'exploitant (D42-50), en renvoyant la cryptomonnaie ; rien n'est automatique. Le pass se révoque alors par **`shhdrop admin paiement revoquer <commande>`** (hors du serveur, sur `paiements.db`), commande lue chez le serveur de paiement : `revoque` = 1, `jetons` = 0, `fin_jour` = aujourd'hui ; la commande passe « révoquée ». Même chose pour un abus constaté.
- **Ligne de commande de l'exploitant (OFFRES-19, OFFRES-15, décision du propriétaire du 6 décembre, campagne d'essais, n° 35)** : `shhdrop admin paiement revoquer-pass <empreinte Q en hexadécimal>` révoque un pass par son empreinte (même effet ; accès offert compris) ; `shhdrop admin paiement offerts` liste les accès offerts (identifiant, nom, fin, révoqué), **sans jamais le lien** (P n'est pas gardé ; la création reste au tableau de bord : un lien ne doit pas sortir dans un terminal partagé) ; `shhdrop admin paiement ventes suspendre|retablir|etat`.
- **Suspension des ventes écrite sur disque (n° 35)** : la suspension (tableau de bord ou ligne de commande) crée le fichier vide `ventes-suspendues` (0600) dans le dossier des données ; le serveur le relit à chaque commande et à chaque état, si bien qu'elle **survit au redémarrage** ; le rétablissement l'efface. Fichier illisible pour une autre raison que son absence : ventes tenues pour suspendues (échec fermé). La carte « Ventes » du tableau de bord n'a pas de bouton tant que la clé OxaPay n'est pas posée (rien à suspendre), sauf une suspension à rétablir.
- **État du service** (`GET /api/status`, ADMIN-8, OFFRES-15) : `paiement` vaut `ferme` sans moyen de paiement (clé OxaPay absente), `suspendu` quand les ventes sont suspendues, sinon `ok`.
- Les **jetons déjà émis restent utilisables** jusqu'à la fin de validité de leur clé (ils sont aveugles : personne ne sait lesquels), d'où l'émission par petits lots (§7).
- **DP-11** : remboursement partiel : aucun effet automatique ; l'exploitant décide.

### 5.6 État et révocation par le porteur

- `POST /api/payment/status` (`X-Shh-Pass`) → `{ "v": 1, "etat": "attente" | "payee" | "non_aboutie" | "anomalie" | "revoquee" | "inconnue", "offre": "plus" | "pro" | null, "debut"?: "AAAA-MM-JJ", "fin": "AAAA-MM-JJ" | null, "droits": [...], "offert"?: true, "jetons_restants"?: n, "jetons_jour_restants"?: n, "recharge"?: "AAAA-MM-JJ" }`. `inconnue` : aucun pass ni commande pour ce `P` ; un `P` mal formé → 400 `bad_request`. **Campagne d'essais du 6 décembre** : `debut` (premier jour du pass, jour de Paris, imprimé tel quel par la note de vente, OFFRES-12), `offert` (accès offert, OFFRES-16 : le porteur connaît déjà P, rien de plus n'est appris ; remplace « rien ne dit offert dans l'API ») et `jetons_jour_restants` (jetons encore à obtenir aujourd'hui, au plus `jetons_restants` ; décision du propriétaire, n° 3).
- **Pass rattaché à un compte** (n° 14) : `POST /api/payment/revoke` ne révoque pas un pass rattaché à un compte (204 neutre, sans effet) : sans cela, n'importe quel porteur de P aurait pu arrêter l'offre d'un compte. Seules la suppression et le bannissement de ce compte le révoquent, côté serveur (§6.4).
- `POST /api/payment/revoke` (`X-Shh-Pass`, corps vide ; suppression du compte) → le porteur révoque son pass : `revoque` = 1, réserve vidée, `fin_jour` ramenée à aujourd'hui. **204 sans corps** que le pass ait été révoqué maintenant, l'ait déjà été ou soit inconnu (réponse neutre). Limite : celle des commandes, en plus de la limite générale. Aucun remboursement.
- `POST /api/payment/cancel` : supprimée (D42-44, 404 uniforme).

### 5.7 Purge (passe quotidienne)

- Commande « en attente » ou « non aboutie » : effacée 7 jours après sa création.
- Commande payée ou révoquée : gardée jusqu'à `garde_jour` = fin du pass + 180 jours (délai des contestations), puis effacée avec ses références.
- Pass : effacé 31 jours après `fin_jour` (après la fin de validité des jetons émis, §7) ou 31 jours après sa révocation. **DP-12**.

### 5.8 Accès offerts (25 novembre, demande du propriétaire)

Un accès Pro sans paiement, pour quelques personnes que l'exploitant connaît. Le serveur ne relie toujours aucun pass à un compte : on crée un **pass offert**. Aujourd'hui, c'est le seul moyen d'obtenir un pass.

- **Création** : tableau de bord, onglet Paiement, carte « Accès offerts » (`POST /api/payment/gift { duree, nom? }`, second appui de confirmation). Durées : 1 mois, 1 an ou « sans fin » = **10 ans** (borne fixe), **de date à date comme un mois payé** (décision du propriétaire du 6 décembre, campagne d'essais, n° 38 ; OFFRES-2 ; avant : 30, 365 ou 3 650 jours). Le serveur tire `P` (`crypto/rand`), insère la ligne `passes` (offre Pro, `offert` = 1, réserve pleine) et rend **une seule fois** le lien `SHH_ORIGIN/pricing/gift#<P en base64url>` (réponse `no-store`). `P` n'est jamais écrit sur disque ni journalisé. Aucune commande, aucun prestataire. **Nom de l'accès** (décision du propriétaire, 25 novembre) : gardé **en clair** dans `noms_offerts`, seulement pour une ligne `offert` = 1, effacé avec la ligne du pass ; 1 à 40 caractères (`internal/nom`) ; il ne sort que vers la page d'administration et la sauvegarde de `paiements.db`.
- **Liste** (`GET /api/payment/gifts`) : identifiant court (6 premiers caractères hexadécimaux de `Q`), nom, jour de création, fin, jetons restants, état (actif, révoqué, échu). Jamais `P`.
- **Révocation** (`POST /api/payment/gifts/revoke { id }`) : comme §5.5 ; seulement sur une ligne `offert` = 1.
- **Droits** (D42-92, 3 décembre) : **exactement ceux d'un pass Pro payé** : limites de partage et d'appel Pro, réserve de **30 720 jetons de 10 Mo par période** (300 Go, D42-97) et **3 072 émissions par jour** (`EmisParJour(Pro)`, un dixième du mois, D42-103). Un accès créé avant D42-92 (10 240 jetons de 100 Mo, soit 102 400 de 10 Mo après la migration v6) est ramené à 30 720 à l'ouverture de `paiements.db`. Un lien qui fuit permet au plus 3 072 jetons (30 Go) par jour jusqu'à sa révocation ; les jetons déjà émis restent dépensables jusqu'à la fin de validité de leur clé. Mêmes clés d'émission que Pro : à la dépense, rien ne distingue un jeton offert d'un jeton payé.
- **État** : `POST /api/payment/status` répond comme pour un pass Pro payé sans commande, avec `"offert": true` (OFFRES-16, campagne d'essais du 6 décembre) ; aucune note de vente. La page `/pricing/return` dit « Votre offre », « Accès offert actif jusqu'au … » (OFFRES-1) ; un paiement fermé sur le serveur (404) y est dit « offres fermées pour le moment », pas « le serveur ne répond pas » (OFFRES-14).
- **Site** (`/pricing/gift`, `noindex`) : lit le fragment à l'initialisation puis l'efface de l'adresse, vérifie l'état, range le pass sur l'appareil avec l'origine `"offert"` si l'état le dit (sinon `"crypto"`, sans date de commande ni note de vente ; OFFRES-16) (§6.1), affiche l'offre lue (Plus ou Pro) et prévient que le lien donne l'accès à quiconque l'ouvre (à effacer, OFFRES-6), puis dans le coffre privé du compte (tout de suite si une session est ouverte, sinon à la prochaine connexion). **Limite** : la page ne garde pas l'état lu ; la carte « Votre compte » dit « date de fin inconnue sur cet appareil » jusqu'à la relecture de l'état (une fois par jour).
- **Agrégats** : comptés à part (`acces_offerts`).
- **Apps (D42-20)** : même lien, même en-tête ; la valeur `"offert"` du champ `moyen` d'une entrée `pass` du coffre privé est à accepter telle quelle.

## 6. Où vit le pass

### 6.1 Sur l'appareil

- Base IndexedDB `shhdrop-pass` (module `web/src/paiement/`), chiffrée par une clé AES-256-GCM **non extractible** gardée dans la base ; cela ne protège que d'une lecture naïve du stockage (dit sur la page). Enregistrements : `P`, offre, période, origine (`crypto` ou `offert` ; les moyens retirés ne sont plus lus, D42-52), commande en attente oui/non, date de commande ; jetons (`j:`), clés vues (`c:`) et état gardé (`e:`) à part (§7). **Exception écrite** à « aucun stockage navigateur » (`source-rules.test.ts`).
- « Oublier ce pass » efface l'enregistrement ; perdre l'appareil sans compte = perdre le pass. **DP-7** : pas de clé de secours ; le compte la remplace.

### 6.2 Dans le compte (facultatif)

- **DP-8** : le pass est rangé dans le coffre **privé** du compte (champ `pass`, absent tant qu'il est vide), lisible seulement sur l'appareil. À l'ouverture d'une session, chaque côté reçoit ce qui lui manque ; une commande encore en attente ne part pas. Les jetons ne sont pas rangés (`web/src/account/pass.ts`).

### 6.4 Pass et compte (décision du propriétaire, 28 novembre)

**Remplacé en partie le 2 décembre 2026 (D42-61, décision du propriétaire) : le pass est rattaché au compte sur le serveur.** L'appareil connecté présente chaque pass payé qu'il détient (`POST /api/account/pass`, session + P ; une fois par pass et par session) ; `comptes.db` garde `comptes_pass` (empreinte Q → `h`, ni montant ni date), seulement pour un pass connu de `paiements.db`. **Premier compte, pour toujours (décision du propriétaire du 6 décembre, campagne d'essais, n° 14 ; OFFRES-11)** : un pass est rattaché d'office au compte qui a passé la commande (un compte est exigé avant de payer) ou, pour un accès offert, au premier compte qui le présente ; il ne passe **jamais** à un autre compte : un autre compte qui le présente reçoit 409 `pass_autre_compte` (le site le dit sur la page d'accès offert, ne réessaie pas dans la session et ne copie **jamais** ce pass dans le coffre privé du compte ; il l'en retire s'il y était déjà ; l'appareil présente donc chaque pass au serveur **avant** de le ranger dans le coffre, et un pass pas encore vérifié, réseau, attend la veille suivante). Avant, le dernier compte qui le présentait le gardait : ranger le pass dans un second compte suffisait à contourner le bannissement du premier. `shhdrop admin bannir` dit le nombre de pass révoqués. **Compte perdu (n° 34)** : sans passkey ni clé de récupération, le compte et son offre sont perdus, sans transfert. Bannissement et suppression du compte par la personne : chaque pass rattaché est révoqué (`RevoquerEmpreinte`), puis le lien part avec le compte ; effacement après 13 mois sans connexion : le lien seul. Les jetons restent aveugles (aucun lien partage ↔ pass ou compte) ; le serveur peut désormais savoir combien de jetons le pass d'un compte demande, et quel jour. La phrase « aucune table ne les relie, les requêtes du paiement ne portent jamais de session de compte » ci-dessous ne vaut plus pour un compte connecté.

Le serveur garde **toujours** pass et compte séparés : aucune table ne les relie, les requêtes du paiement ne portent jamais de session de compte, et le coffre privé est illisible pour le serveur. **Sur l'appareil**, ils se comportent comme liés : un pass rangé dans le coffre (marque `compte`) suit le compte et le quitte avec lui (déconnexion, démarrage sans session gardée) ; un pass pas encore rangé ne quitte jamais l'appareil, et la veille de la session réessaie de le ranger. **Suppression du compte** : révocation de chaque pass connu (coffre relu et appareil), puis suppression du compte, puis effacement des données du site sur l'appareil ; une révocation en échec : rien n'est supprimé, « Réessayer ».

**Limite écrite** (confidentialité de l'enchaînement) : à la suppression du compte, les requêtes du pass et celles du compte se suivent de près ; rien n'est gardé, mais quelqu'un qui observerait le serveur en direct pourrait les rapprocher par l'heure.

### 6.3 Apps (D42-20)

Même format : `P` en base64url, en-tête `X-Shh-Pass`, mêmes routes ; stockage dans le trousseau du système. **S7, tranché le 24 novembre (A1)** : les apps natives ne vendent rien ; elles lisent le pass acheté sur le site (ou offert).

## 7. Jetons anonymes (Privacy Pass, RSA aveugle)

**État** : fait pour les **partages** et pour les **appels des salons** (`POST /api/rooms/call`, conception des appels §5.1 ; jetons d'appel à part depuis le 6 décembre, ci-dessous) ; la création d'un salon payant ne dépense pas encore de jeton (salons payants non codés).

- **Protocole** : Privacy Pass, émission RFC 9578 type **0x0002** (RSA aveugle publiquement vérifiable), **RSABSSA-SHA384-PSS-Deterministic**, module de 2 048 bits (RFC 9474 ; S8). Défi (`TokenChallenge`) : `0x0002 ‖ len(issuer) ‖ issuer ‖ 0x00 ‖ 0x0000`, `issuer` = hôte de `SHH_ORIGIN` ; `token_key_id` = SHA-256 de la clé publique SPKI ; jeton de 354 octets.
- **Bibliothèques** : site et apps, moteur Rust `blind-rsa-signatures` **= 0.19.0** (module wasm à part, `engine/jetons-wasm`) ; serveur, `github.com/cloudflare/circl` **v1.6.5** (`blindsign/blindrsa`). Vecteurs communs : `engine/vectors/privacypass.json`, rejoués en Rust, en wasm et en Go.
- **Clés d'émission (S9, S17)** : une paire par **offre** et par **jour de Paris** (Europe/Paris, heure d’été comprise ; jour UTC avant le 5 décembre), tirée **7 jours à l'avance** et gardée dans `paiements.db` (`cles_jetons`) ; un jeton n'est accepté que **le jour de sa clé et le lendemain**. `GET /api/payment/tokens/keys` sert les clés d'aujourd'hui à J+7. L'appareil garde les clés vues et refuse, avec un avertissement, une clé différente pour un jour déjà annoncé.
- **Émission** : `POST /api/payment/tokens` (`X-Shh-Pass`, 1 à **100** `TokenRequest`, D42-97 ; corps ≤ 40 Kio) ; réserve décrémentée dans la même transaction, tout ou rien ; **au plus 1 536 (Plus) ou 3 072 (Pro) jetons par pass et par jour de Paris**, un dixième de la réserve du mois (`EmisParJour`, D42-103 ; un accès offert comme un pass Pro, D42-92). Le site ramène sa demande aux Go restants du dernier état lu, et à ceux du jour quand l'état date d'aujourd'hui.
- **Limite du jour annoncée et distincte (décision du propriétaire du 6 décembre, campagne d'essais, n° 3 ; OFFRES-5)** : 15 Go (Plus) ou 30 Go (Pro) par jour, dite sur la page Offres (comparatif et récapitulatif), dans les conditions de vente et dans « Mes capacités ». Le serveur répond **409 `{"error":"limite_jour"}`** quand la réserve du mois suffirait mais pas celle du jour (`aucun_jeton` reste pour la réserve du mois épuisée, un pass révoqué ou échu, et passe en premier) ; le site dit « Limite du jour atteinte : de nouveau à minuit (heure de Paris) ».
- **Déni de service (OFFRES-4)** : avant toute signature RSA, dans cet ordre : au plus **40 demandes par pass et par minute** (`LotsParMinute`, en mémoire, fenêtre fixe ; au-delà 429), lecture seule de la réserve du mois et du jour (refus sans calcul), validation des demandes, puis **2 émissions à la fois** au plus sur tout le serveur (sémaphore ; place attendue 2 s, sinon 503 `busy`). Après signature, le décompte se fait en transaction et refuse une course perdue (aucune réponse sans décompte). Pas de limite propre par connexion : la limite générale de l'API s'applique.
- **État relu avant d'émettre (OFFRES-9, OFFRES-17)** : le site relit l'état d'un pass (`/status`) avant une émission quand l'état gardé a plus d'une heure ou n'est pas d'aujourd'hui ; un pass révoqué ou échu n'envoie alors aucune demande. P part de toute façon avec la demande d'émission : rien de plus n'est appris.
- **Jour du serveur (OFFRES-13)** : le site choisit la clé du jour d'après le premier jour de la liste `GET /api/payment/tokens/keys` (aujourd'hui pour le serveur), pas d'après l'horloge de l'appareil ; l'écart est gardé en mémoire, par base.
- **Coût en Go (D42-97, remplace D42-85 et D42-81)** : 1 jeton = 10 Mio (`share.OctetsParJeton`) ; un partage payant coûte ses octets **réellement envoyés**, comptés au segment de 4 Mio près puis arrondis aux 10 Mio supérieurs (`JetonsPour(top) = max(1, ⌈top × 4 Mio / 10 Mio⌉)`, `Couvert`) : 1 jeton à la création, puis `POST /api/shares/pay {"jetons":[…]}` (1 à 100, corps ≤ 50 Kio, tout ou rien, rendus au refus) avant d'écrire un segment au-delà des tranches payées (sinon 402 `{"error":"jetons","manque":n}`) ; `grow` ne prend plus de jeton ; le bourrage jusqu'au palier n'est jamais payé. Ouvrir les appels d'un salon ou renouveler un salon : **10 jetons** (`paiement.JetonsAcces`, 100 Mo, la même valeur qu'avant), le premier en `Authorization: PrivateToken`, les 9 autres dans le champ `jetons` du corps ; un autre nombre est refusé (400) avant toute dépense ; tous dépensés ou aucun. Coût d'émission mesuré : 2,7 ms par signature aveugle (Pro : environ 1 min 50 s de calcul par pass et par mois). **S16** : réapprovisionnement à une heure tirée au hasard après chaque partage payant ; jetons « mûrs » dépensés d'abord.
- **Dépense** : `Authorization: PrivateToken token=<base64url>` sur `POST /api/shares` (ou l'ouverture des appels d'un salon) ; la formule est celle de la clé ; jeton déjà vu refusé (`depenses`, purgée après deux jours) ; rendu si la création échoue ; rien ne relie le partage au jeton.
- **Jetons d'appel (décision du propriétaire du 6 décembre, campagne d'essais n° 30 ; remplace la dépense de 10 jetons de partage par salon, D42-97, D42-103)** : une clé du jour **propre aux appels**, la même pour Plus et Pro (`cles_appel`, servie avec les autres par `GET /api/payment/tokens/keys`, `offre: "appel"`) ; émission par `POST /api/payment/tokens` `{"usage":"appel","requetes":[une seule]}`, **5 par pass et par jour de Paris avec Plus, 20 avec Pro** (`AppelsParJour`), comptés dans `appels_jour` (empreinte Q, jour, nombre ; tout ou rien ; 409 `limite_appels` avec `retry_after_s` jusqu'à minuit, ou 409 `aucun_jeton`) ; rien n'est décompté de la réserve de partage. Un jeton d'appel n'est accepté que **le jour de sa clé** (pas le lendemain), à la dépense sur `POST /api/rooms/call` ; dépense notée dans `depenses`. Avec une clé à part, un jeton de partage n'ouvre pas les appels ni l'inverse, et le plafond peut être compté à l'émission (aveugle). Ce que le serveur garde en plus : par pass, le dernier jour de jetons d'appel et leur nombre (effacés avec le pass) ; jamais de salon ni de siège. Tables créées par `CREATE TABLE IF NOT EXISTS`, sans changer la version du schéma (6). Conception des appels §5.1.
- **Révocation (S9)** : un pass révoqué ne reçoit plus aucun jeton ; ceux déjà reçus meurent au plus tard le surlendemain. Un jeton émis ne peut pas être annulé seul sans relier jeton et pass.
- **Limites honnêtes**, dites sur la page Confidentialité : le jour de la clé réduit l'ensemble d'anonymat (S19) ; sans jeton en réserve, émission et dépense se suivent (S16, résiduel) ; une clé personnelle dès le premier contact n'est pas détectée par un seul appareil (S17, résiduel).

## 8. Limites et abus

- **Création de commande** (route gardée pour le futur prestataire) : preuve anti-robot ALTCHA ; 10 par heure et par connexion (/64), 30 par /48 ; 1 000 commandes à la fois « en attente » **et récentes** au plus (au-delà : 503). Aujourd'hui toute commande est refusée (aucun moyen proposé).
- **État** : limite générale de l'API ; **révocation par le porteur** : limite des commandes.
- **Pass partagé publiquement** : la réserve de jetons s'épuise ; un abus constaté se révoque (`shhdrop admin paiement revoquer`).
- **Paiement partiel, insuffisant ou accepté à la main chez OxaPay** : anomalie comptée, jamais créditée ; réglé à la main (remboursement, ou accès offert). Paiement en retard (facture expirée) : « non abouti » tant qu'OxaPay ne relit pas la facture comme payée.

## 9. Conformité (l'exploitant est le vendeur)

### 9.1 TVA

- **Franchise en base de TVA, sans réglage (D42-53, décision du propriétaire du 1er décembre 2026)** : le vendeur ne facture aucune TVA (art. 293 B du CGI). Plus aucun régime à choisir : les anciens régimes `franchise`, `france` et `oss`, leur variable, le calcul HT/TVA (`tva.go`, `Ventiler`) et le champ `tva` de `GET /api/payment` sont retirés. Une ancienne valeur de la variable du régime encore posée fait refuser `deploy.sh` (`deploy/commun.sh`) et le démarrage du serveur (`config/paiement.go`, `ErrTVARetiree`), avec un message qui dit de l'effacer.
- **Prix identiques pour tous, sans TVA** : le prestataire reçoit le prix du catalogue (`Demande.Montant`, centimes) ; la note de vente porte ce prix et la mention « TVA non applicable, art. 293 B du CGI », sans ventilation HT/TVA, sans taux, sans numéro de TVA intracommunautaire.
- **Risque (gravité moyenne, légal)** : la franchise ne vaut que **sous le seuil de chiffre d'affaires de l'article 293 B** ; au-delà, la TVA est due quel que soit le moyen de paiement (cryptomonnaie comprise), et pour un service numérique vendu à un particulier elle dépend de son pays (que le site ne demande plus, D42-45). À voir avec le comptable **avant l'ouverture des ventes** ; dépasser le seuil exigerait une nouvelle décision et du code (`docs/juridique/avant-la-vente.md`).

### 9.2 Registre et conservation

- Pièces comptables : 10 ans (Code de commerce L123-22), tenues par l'exploitant hors de notre serveur ; `paiements.db` ne garde ni montant ni pays.

### 9.3 Factures et note de vente

- France, particulier : note obligatoire pour une prestation d'au moins 25 € TTC, sinon sur demande. **Les numéros de facture sont tenus dans l'outil comptable de l'exploitant** (S18).
- **Note de vente sur l'appareil (S4)** : sur `/pricing/return`, paiement reçu, « Télécharger la note de vente » produit un fichier HTML autonome assemblé sur l'appareil (`web/src/paiement/note.ts`) : offre, période (du premier jour rendu par le serveur, `debut`, à la veille de la fin ; OFFRES-12), « cryptomonnaie », date de commande, fin du pass ; **toutes les dates au jour de Paris** (note, commande, référence, nom du fichier), comme le serveur ; prix sans TVA et mention de la franchise (D42-53). Aucune requête (plus de régime à lire sur le serveur) ; aucune n'emporte de montant ni d'identité. Mentions du vendeur en « [À COMPLÉTER : …] » (`VENDEUR`, nom suivi de « EI ») : tant qu'elles le sont, ou qu'un emplacement reste dans les pages juridiques (`content.ts`), `deploy.sh` refuse un paiement réel (lignes de commentaire ignorées). La note confirme l'exécution immédiate demandée et la renonciation expresse au droit de rétractation (D42-56) et donne l'adresse des conditions de vente. Aucune note pour un accès offert.

### 9.4 Droit de la consommation

- Information précontractuelle et **CGV** accessibles avant le paiement ; prix (sans TVA, franchise), durée, paiement unique sans reconduction.
- **Rétractation retirée des pages par D42-56** (2 décembre 2026, décision du propriétaire ; risque légal de L221-20 et L221-25 au registre) : plus de paragraphe ni de formulaire dans les conditions ; case gardée, qui vaut demande d'exécution immédiate et renonciation expresse (« Je demande que l'offre commence dès le paiement et je renonce expressément à mon droit de rétractation. ») ; note de vente : « Exécution immédiate demandée et renonciation expresse au droit de rétractation par le client. » ; description envoyée à OxaPay : « … ; exécution immédiate demandée <heure>, renonciation à la rétractation ». Texte antérieur, pour mémoire : **Rétractation 14 jours** (L221-18), **au prorata** (D42-55, 1er décembre 2026, option la plus sûre : service numérique, L221-25 ; remplace la renonciation de DP-10) : exécution immédiate demandée expressément par une case **non cochée** (« Je demande que l'offre commence dès le paiement, avant la fin du délai de rétractation de 14 jours. Si je me rétracte, je paierai la part de la période déjà écoulée. ») ; sans case cochée, le bouton reste inactif. En cas de rétractation : remboursement à la main du prix moins la part de la période écoulée, sous 14 jours, en cryptomonnaie vers l'adresse donnée par l'acheteur, au cours du jour, et révocation du pass (§5.5) ; formulaire type (annexe R221-1) dans les conditions. La preuve (demande d'exécution immédiate et son heure) est transmise à OxaPay dans la description de la facture (§4.2 : « … ; exécution immédiate demandée <heure>, rétractation au prorata »). Le champ `renonciation` de `POST /api/payment/order` et `Demande.RenonciationHeure` gardent leur nom (format inchangé pour les apps).
- **Médiateur de la consommation** (L612-1) : nom et adresse dans les CGV et les mentions légales.

### 9.5 RGPD

- Responsable de traitement : l'exploitant (pass, commandes, accès offerts). OxaPay est responsable de ses propres traitements (paiement, lutte contre la fraude, obligations légales) ; sa juridiction et ses conditions sont à vérifier avant la première vente (risque D42-54).
- Aucune donnée personnelle dans `paiements.db` (pas d'e-mail, de nom de client, de pays, d'IP), sauf le nom qu'un exploitant donne à un accès offert ; `Q` et l'identifiant de commande sont des pseudonymes.
- Mentions légales d'un professionnel (LCEN art. 1-1, I ; C. com. R526-26) : l'éditeur est une micro-entreprise ; structure en place avec des emplacements `[À COMPLÉTER : …]` (1er décembre 2026), à remplir avant l'ouverture au public.

## 10. Configuration du serveur

Désactivé par défaut : sans `SHH_PAIEMENT=1`, seule `GET /api/payment` répond (aucun moyen, vente « bientot ») ; aucune autre route `/api/payment/*`, aucun fichier lu, aucune base ouverte.

| Variable | Rôle |
|---|---|
| `SHH_PAIEMENT` | `1` : pass, jetons anonymes, accès offerts et révocation à la main (`paiements.db`) ; exige `SHH_ORIGIN` (émetteur des jetons, liens des accès offerts). Vente seulement avec `SHH_OXAPAY_CLE_FILE` |
| `SHH_PAIEMENT_ESSAI` | `1` : factures du bac à sable d'OxaPay et base d'essai (refus de démarrer en réel sur une base d'essai et inversement, S23) ; refusé par `deploy.sh` sans la barrière de préproduction |
| `SHH_OXAPAY_CLE_FILE` | chemin absolu, hors de `SHH_DATA_DIR`, du fichier de la clé marchand (posé par `deploy.sh` d'après `secrets/shh_oxapay_cle`) ; vide : aucun prestataire, « Bientôt » |

Le seul secret est la clé OxaPay (fichier, droits 0400, lu au démarrage, message sans valeur) ; d'anciens fichiers secrets ou variables de prestataires retirés font refuser l'installation (`deploy/commun.sh`, `deploy/README.md` §13). **Sortie réseau** : le serveur n'a **aucune route vers Internet** (`compose.yaml`, réseau `internal`), même paiement activé ; sa seule sortie est le relais `relais-oxapay`, vers `api.oxapay.com:443` seulement (`make test-sortie`).

## 11. Droits et format, pour les apps et le salon

Liste fermée de droits, en texte, rendue par `/api/payment/status` et attachée à l'offre (donc à la clé d'émission des jetons) :

| Droit | Plus | Pro | Disponible |
|---|---|---|---|
| `partage_plus` (10 Gio, 2 ou 3 j, 10 ouvertures) | oui | — | **fait** |
| `partage_pro` (20 Gio depuis D42-81, 2, 3 ou 7 j, 10 ouvertures depuis D42-90) | — | oui | **fait** |
| `premiere_ouverture` | oui | oui | à coder |
| `salon_plus`, `salon_pro` | `salon_plus` | `salon_pro` | à coder |
| `appel_audio`, `appel_video` | oui (DP-14) | oui | **fait** (24 novembre) |

- Le droit d'appel est un droit **du salon**, ouvert par le premier membre qui lance un appel avec un jeton d'une offre qui le comprend, pour tous les membres jusqu'à la fin du salon ; sans jeton, 402 `offre_requise`. **Paiement fermé : aucun appel** (S22).
- `GET /api/payment` : `{ "v": 1, "moyens": [...], "vente": "ouverte" | "bientot", "bientot": [...] }` (plus de champ `tva` depuis D42-53 ; un client ancien qui l'attendait ne propose simplement pas de note de vente) ; aujourd'hui `"moyens": []` et `"vente": "bientot"`. Un champ ou un droit inconnu est ignoré par un client ancien.
- **Limites payantes** appliquées côté site et côté serveur (`share/tier.go`, paliers `engine/vectors/v5-paliers.json`), quotas du jour à part pour le payant, plafond de sortie par partage (`SHH_SHARE_EGRESS_MAX`). Pas encore faits : `premiere_ouverture`, salons payants, réserve de stockage séparée.

## 12. Chaîne d'approvisionnement

- **Aucun SDK de paiement.** OxaPay est appelé par la bibliothèque standard Go (`net/http`, `crypto/hmac`, `crypto/sha512`) ; ses bibliothèques officielles ont seulement été lues.
- **Jetons** : Go `github.com/cloudflare/circl` **v1.6.5** (BSD-3-Clause) ; Rust `blind-rsa-signatures` **0.19.0** (MIT) et ses dépendances (`rsa` 0.10.0, `crypto-bigint` 0.7.11, etc., `Cargo.lock`), licences compatibles. `cargo audit` et `govulncheck` à lancer avant la première vente.

## 13. Ce que l'exploitant doit fournir

**Avant la première vente** :

1. Le compte marchand **OxaPay** : conditions d'utilisation, politique de confidentialité et pays d'établissement lus ; clé posée (`sudo deploy/secret.sh shh_oxapay_cle`) ; couverture des paiements insuffisants à 0 % ; essai dans son bac à sable en préproduction (README deploy §13.4).
2. Statut, SIREN ; **franchise en base de TVA confirmée par le comptable** (D42-53 ; seuil de l'art. 293 B du CGI, §9.1).
3. Mentions légales d'un professionnel, **CGV**, médiateur de la consommation, texte exact de la renonciation, page Confidentialité relue (ce que voit OxaPay, D42-54).
4. Comptable : registre des ventes et factures, traitement des paiements en cryptomonnaie (valeur en euros à la date de réception).
5. Validation des DP et des signalements ci-dessous.
6. **Mentions de la note de vente** (`VENDEUR`, `web/src/paiement/note.ts`).
7. **Activation** : `SHH_PAIEMENT: "1"` dans `deploy/compose.yaml`, commité ; sauvegarde du §12.4 en place le même jour.
8. `cargo audit` sur `engine/Cargo.lock` et `govulncheck` sur `server/`.

## 14. Décisions par défaut

| # | Décision |
|---|---|
| DP-1 | Mensuel en paiement unique (seule forme depuis D42-44) |
| DP-2 | Le prestataire reçoit un identifiant de commande aléatoire, jamais `Q` |
| DP-3, DP-4, DP-5 | Retirées (anciens prestataires) |
| DP-6 | `Q` = SHA-256(« shhdrop/v2/pass » ‖ 0x00 ‖ `P`), calculée par le serveur ; l'appareil n'envoie que `P` |
| DP-7 | Pas de clé de secours du pass |
| DP-8 | Pass rangé dans le coffre **privé** du compte |
| DP-9 | Retirée (D42-45 : ventes sans limite de pays) |
| DP-10 | Renonciation au droit de rétractation obligatoire pour payer |
| DP-11 | Remboursement partiel : aucun effet automatique |
| DP-12 | Rétention : commande non payée 7 jours ; commande payée jusqu'à la fin + 180 jours ; pass jusqu'à la fin + 31 jours |
| DP-13 | Retour unique `/pricing/return`, sans paramètre ; l'état vient du serveur |
| DP-14 | Appels audio **et** vidéo dans Plus **et** dans Pro ; lancer un appel exige l'une des deux offres |

## 15. Signalements

| # | Gravité | Endroit | Problème | Correction |
|---|---|---|---|---|
| S1 | Moyenne, sécurité (D42-54) | `deploy/compose.yaml` | Sortie réseau du paiement | Une seule sortie, par le relais verrouillé `relais-oxapay` vers `api.oxapay.com:443` ; serveur sur `interne` (`test-sortie.sh`) ; limite : le relais joint toute adresse que le DNS donne pour ce nom |
| S2 | **corrigée pour les partages** | `server/internal/share` | Limites Plus/Pro | Fait (§11) ; restent `premiere_ouverture` et les salons payants : ne pas les annoncer comme disponibles |
| S3 | Élevée, légal ; **corrigée** | §9.1 | Crypto : une seule preuve de localisation | `oss` refusé avec le paiement ; depuis D42-53, plus aucun régime de TVA (franchise en base) : avis du comptable au passage du seuil de l'art. 293 B |
| S4 | Élevée, légal | §9.3 | Note obligatoire dès 25 € TTC | Note de vente sur l'appareil ; mentions du vendeur à compléter ; série continue chez l'exploitant (S18) |
| S6 | Moyenne, confidentialité | §3 | Données du paiement + notre base : qui a payé quel pass (pas quels partages) | Assumé ; dit sur la page Confidentialité ; purge §5.7 |
| S7 | **tranchée** (A1) | §6.3 | Paiement dans les apps | Aucun achat dans les apps |
| S8 | Faible, exactitude | spec §38.4 | « Randomized » contre RFC 9578 | Corrigé en §7 (Deterministic) |
| S9 | Moyenne, sécurité | §5.5, §7 | Jetons émis survivant à une révocation | Clés du jour, petits lots, aucune clé dans les sauvegardes ; limite écrite |
| S11 | Moyenne, exploitation | §5.1 | `paiements.db` perdue = pass perdus | Sauvegarde quotidienne chiffrée |
| S14 | Moyenne, légal | §1 | Appels affichés à côté d'un prix | CGV : appels compris, lancer un appel dépense un partage de la réserve, rejoindre est gratuit (avis du juriste) |
| S16, S17, S19 | Moyenne à faible, confidentialité | §7 | Heure de l'émission, même clé pour tous, jour de la clé | Fait en partie (§7) ; restes dits sur la page Confidentialité |
| S18 | **tranchée** | §9.3 | Série continue des factures | Tenue dans l'outil comptable de l'exploitant |
| S20 | Moyenne, exploitation | §7, sauvegarde | Une restauration fait tirer de nouvelles clés déjà annoncées : avertissement « clé différente » jusqu'à 8 jours | Au choix de l'exploitant |
| S21 | Moyenne, confidentialité | §7, §11 | Le jeton qui ouvre les appels dit qu'un siège du salon a Plus ou Pro (créateur : son compte) | Écrit sur la page Confidentialité |
| S22 | Élevée, exploitation | §10, §11 | Paiement fermé : plus personne ne peut appeler, sauf avec un accès offert | Voulu et dit ; ouvrir le paiement (clé OxaPay posée) |
| S23 | **corrigée** | §5.1 | Pass d'essai valables en réel | Base marquée à sa création ; base d'essai à écarter (`deploy/README.md` §13.5) |
| S25 | **corrigée** | §6.1, §7 | Commande payée restée « en attente » sur l'appareil | `formulesDisponibles` la range comme payée |
| S26 | Faible, exactitude (D42-52) ; **corrigé le 1er décembre 2026** | §5.8, `OffersGift.svelte` | Un accès offert ouvert par son lien n'avait pas de date de fin connue sur l'appareil jusqu'à la relecture de l'état (« date de fin inconnue sur cet appareil » sur la carte « Votre compte ») : la page rangeait le pass par `garder()`, qui oublie l'état gardé, sans jamais appeler `garderEtat()` avec l'état qu'elle venait de lire (contrairement à `OffersReturn.svelte` après un achat) | L'état lu est gardé pour la journée (`garderEtat`, sur l'enregistrement neuf ou déjà rangé) ; tests `OffersGift.test.ts` (S26) et Playwright `partages.spec.ts` (date exigée) |
| S27 | Élevée tant que non fait, légal (D42-54) | §4, §9.5 | Juridiction, statut et conditions d'OxaPay non vérifiés ; OxaPay voit l'adresse IP et la transaction de l'acheteur | Le propriétaire lit ses conditions avant l'ouverture ; pages Confidentialité et conditions de vente (FR, EN) et registre des traitements le disent |
| S28 | Moyenne, sécurité (D42-54) | §4.1, §4.3 | Clé de signature des webhooks : clé marchand d'après les bibliothèques officielles, la documentation parlant aussi d'une clé « secrète » | Échec fermé (400, aucun crédit) si OxaPay signe avec une autre clé ; la relecture empêche tout crédit forgé, même avec la clé fuitée ; à confirmer à l'essai (§4.1) |
