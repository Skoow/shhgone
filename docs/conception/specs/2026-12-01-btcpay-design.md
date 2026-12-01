> **Abandonné le 1er décembre (D42-54) : OxaPay à la place ; gardé pour mémoire.**

# BTCPay Server hébergé par nous (conception)

**Statut** : proposition du 1er décembre 2026, à valider par le propriétaire. Rien n'est codé. Complète la conception du paiement (`2026-11-19-paiement-design.md`, §4) et D42-44, D42-52.

**Décisions reprises** : paiement unique (un mois ou un an, de date à date), Bitcoin seulement au départ, BTCPay Server sur la même machine, isolé du site ; aucun prestataire tiers ; remboursements à la main ; aucune TVA gérée (franchise).

**Recommandations principales** :

1. **Bitcoin on-chain seul, nœud élagué, portefeuille en lecture seule (xpub)**. Pas de Lightning à l'ouverture.
2. **Domaine de paiement séparé** (un autre nom enregistré, pas un sous-domaine de `shhgone.com`), servi par notre Caddy, chemins publics en liste fermée, administration par tunnel SSH seulement.
3. **Pile BTCPay écrite par nous** (`deploy/btcpay/compose.yaml`, images épinglées par empreinte, aucun journal, données sur le volume LUKS), plutôt que le script `btcpay-setup.sh`, qui modifie la machine.

---

## 1. Architecture sur la machine

| Conteneur | Image (version du 1er décembre) | Réseaux | Rôle |
|---|---|---|---|
| `btcpayserver` | `btcpayserver/btcpayserver:2.4.7` | `paiement`, `btcpay-interne`, `btcpay-sortie` | factures, page de paiement, API Greenfield |
| `nbxplorer` | `nicolasdorier/nbxplorer:2.6.23` | `btcpay-interne` | suit les adresses dérivées de la xpub |
| `postgres` | `btcpayserver/postgres:18.7` | `btcpay-interne` | base de BTCPay et de NBXplorer |
| `bitcoind` | `btcpayserver/bitcoin:32.1` | `btcpay-interne`, `btcpay-sortie` | nœud complet élagué |

**Réseaux** :

- `interne` (existant, `internal: true`) : Caddy ↔ serveur Go. Inchangé.
- `paiement` (nouveau, `internal: true`, `172.30.53.8/29`) : serveur Go (`.10`) et `btcpayserver` (`.11`) seulement. Aucune route vers Internet. Le serveur Go garde **zéro sortie Internet**.
- `btcpay-interne` (`internal: true`) : BTCPay, NBXplorer, Postgres, bitcoind.
- `btcpay-sortie` (sortie seulement, aucun port publié) : bitcoind (pairs Bitcoin, port 8333 sortant, `listen=0`) et `btcpayserver` (source du cours EUR/BTC).

**Ports publics** : aucun nouveau. Caddy (déjà sur 443) sert le domaine de paiement. Pas de 8333 entrant, pas de 9735 (pas de Lightning), pas de service Tor.

**Flux** :

| De | Vers | Pourquoi |
|---|---|---|
| Navigateur | Caddy, domaine de paiement | page de paiement |
| Caddy | `172.30.53.11:49392` | relais de la page, chemins permis seulement |
| Serveur Go | `172.30.53.11:49392` (HTTP, réseau interne) | créer et relire une facture |
| `btcpayserver` | `172.30.53.10:8181` (écouteur à part du serveur Go) | webhook signé |
| Propriétaire | `172.30.53.11:49392` par tunnel SSH | administration de BTCPay |

**TLS** : par Caddy (même compte ACME, certificats de 6 jours).

**Domaine** : un **nom enregistré distinct** (exemple : `shhgone-paiement.com`, à choisir). Raison : une page servie sous `*.shhgone.com` peut lancer une cérémonie de passkey pour `rp.id = shhgone.com` et lire la sortie PRF dans le navigateur, même si notre serveur refuse ensuite l'assertion. Un BTCPay compromis sur un sous-domaine pourrait donc ouvrir le coffre d'un compte. Jamais sous un chemin de `shhgone.com` (même origine : accès direct à IndexedDB, donc au pass).

### Risques de l'architecture

| # | Gravité | Endroit | Problème | Correction |
|---|---|---|---|---|
| B1 | Élevée, sécurité | domaine | Sous-domaine : cérémonie de passkey possible pour `shhgone.com` | Nom enregistré distinct ; DNSSEC, CAA comme le site |
| B2 | Élevée, sécurité | administration | Le premier compte créé sur BTCPay devient administrateur | Créer l'administrateur par tunnel SSH **avant** d'ouvrir le domaine ; puis « inscriptions fermées » ; Caddy ne relaie ni `/login`, ni `/register`, ni `/api/` |
| B3 | Élevée, confidentialité | `btcpayserver-docker` | Nginx journalise sur disque (`driver: local`) ; `BTCPAY_DEBUGLOG=btcpay.log` écrit un fichier ; volumes dans `/var/lib/docker`, hors LUKS ; `btcpay-host` modifie `PermitRootLogin` | Notre compose : `logging: none`, `BTCPAY_DEBUGLOG` vide, bind mounts sous `<SHH_DATA_ROOT>/btcpay/`, rien d'installé sur la machine |
| B4 | Moyenne, sécurité | même machine | Une évasion de conteneur depuis BTCPay (C#, plus grosse surface) donne la machine | `no-new-privileges`, `cap_drop` où l'image le permet, aucun port public direct, mises à jour rapides ; risque restant écrit |
| B5 | Moyenne, sécurité | réseau `paiement` | BTCPay compromis peut joindre le serveur Go | Seul l'écouteur du webhook écoute sur ce réseau ; il n'accepte que `172.30.53.11` et une signature valide |
| B6 | Faible, confidentialité | `btcpay-sortie` | bitcoind révèle qu'un nœud tourne à notre adresse ; BTCPay interroge une Bourse pour le cours | Aucune donnée d'acheteur ; un seul fournisseur de cours ; vérification de mise à jour coupée (`BTCPAY_UPDATEURL` vide) |

## 2. Parcours d'achat sans identité

1. Page Offres : offre, durée, case de renonciation. Le navigateur tire `P` et le range (inchangé).
2. `POST /api/payment/order` (`X-Shh-Pass`). Le serveur crée la commande (id aléatoire de 16 octets), puis appelle `POST /api/v1/stores/{storeId}/invoices` :
   - `amount` : prix TTC en texte (`"7.00"`), `currency` : `"EUR"` ;
   - `metadata` : `orderId` = id de commande en hexadécimal, `itemDesc` = « Shhdrop Plus, 1 mois », `renonciation` = heure de la case (preuve §9.4). **Rien d'autre** : ni `P`, ni `Q`, ni adresse IP, ni e-mail ;
   - `checkout` : `paymentMethods: ["BTC-CHAIN"]`, `speedPolicy: "MediumSpeed"` (1 confirmation), `expirationMinutes: 30`, `redirectURL: "<SHH_ORIGIN>/pricing/return"` (sans paramètre, sans `{OrderId}`), `redirectAutomatically: true`, `lazyPaymentMethods: true` ;
   - `receipt.enabled: false` (pas de reçu public).
3. Le serveur vérifie que `checkoutLink` commence par l'origine de paiement, puis la rend. Le site la revérifie (`ORIGINES`) et redirige.
4. La personne paie depuis son portefeuille. Aucun e-mail demandé : réglage du magasin « ne pas demander l'e-mail », aucun SMTP configuré.
5. Retour sur `/pricing/return`, qui interroge `POST /api/payment/status` (inchangé). « En attente » tant qu'il n'y a pas une confirmation (10 à 60 minutes environ).

**Adresse IP** : Caddy retire `X-Forwarded-For` et `X-Real-IP` vers BTCPay (`header_up -…`). BTCPay ne voit que l'adresse de Caddy. Aucun journal nulle part.

## 3. Webhook, puis crédit du pass

Événements abonnés : `InvoiceSettled`, `InvoiceExpired`, `InvoiceInvalid`. Redélivrance automatique active (BTCPay réessaie après 10 s, 1 min, puis jusqu'à 6 fois toutes les 10 min).

**Réception** (écouteur `SHH_PAIEMENT_WEBHOOK_LISTEN=172.30.53.10:8181`, route `POST /webhook/btcpay`, jamais relayée par Caddy) :

1. Source = `172.30.53.11`, sinon 403. Corps ≤ 16 Kio, lu en 3 s, places réparties (`NewFairSlots`), comme avant.
2. En-tête `BTCPay-Sig` = `sha256=` + HMAC-SHA-256(secret, corps brut), comparé en temps constant (`hmac.Equal`) **avant** toute lecture de base. Faux ou absent : 400.
3. JSON strict ; `storeId` et `webhookId` attendus, sinon 200 ignoré.
4. **Le corps du webhook ne porte pas le montant.** Pour `InvoiceSettled`, le serveur relit la facture (`GET /api/v1/invoices/{invoiceId}`) et exige : `status = Settled`, `currency = EUR`, `amount` = prix de la commande au centime, `metadata.orderId` = commande. BTCPay injoignable : 500 (BTCPay réessaie).
5. Événement `Confirme` (référence = `invoiceId`) vers `appliquer` : crédit et empreinte de la référence dans `refs`, dans la même transaction.

**Idempotence et rejeu** : un corps rejoué garde une signature valide, mais l'empreinte de l'`invoiceId` déjà dans `refs` fait que rien ne se passe. Aucun crédit sans relecture de la facture. Pas de fenêtre de temps à gérer.

**Cas particuliers** :

| Cas (statut BTCPay) | Effet chez nous |
|---|---|
| `Settled`, `None` | crédit |
| `Settled`, `PaidOver` | crédit ; compteur « en trop » au tableau de bord ; surplus rendu à la main si demandé |
| `Settled`, `Marked` (marqué réglé par le propriétaire) | crédit : c'est la voie manuelle pour un paiement partiel ou en retard accepté |
| `Expired`, partiellement payé (`PaidPartial`) | « non aboutie » ; compteur d'anomalies ; le propriétaire rembourse ou marque réglée |
| `Expired` puis paiement en retard (`PaidLate`) | aucun crédit automatique ; même traitement à la main (comportement exact à vérifier en préproduction) |
| `Invalid` | « non aboutie » |
| montant ou devise différents | « anomalie », aucun crédit (déjà codé) |

## 4. Ce que garde chaque base

| Base | Garde | Ne garde jamais |
|---|---|---|
| `paiements.db` (nous) | inchangé : `Q`, offre, jours, commande, **empreinte** de l'`invoiceId` | `P` sur disque, montant, adresse Bitcoin, transaction, IP |
| Postgres de BTCPay | factures (montant, devise, cours, `orderId`, `itemDesc`, `renonciation`, heures à la seconde), paiements (transaction, adresse, montant), adresses dérivées, compte administrateur | nom, e-mail, IP de l'acheteur (à prouver par test, §8), `P`, `Q` |
| NBXplorer | adresses et transactions du portefeuille | — |
| bitcoind | blocs récents, état des UTXO | — |

**Lien restant (S6)** : `orderId` relie une facture à une commande, donc à `Q`, tant que la commande existe chez nous (fin du pass + 180 jours). Ensuite le lien est rompu. BTCPay garde ses factures sans limite : elles servent à la comptabilité (valeur en euros à la réception) et ne contiennent pas d'identité.

**Chaîne publique** : les montants et adresses sont visibles par tous. La xpub permet de les rattacher à nous ; c'est assumé (D42-44).

## 5. Portefeuille et clés

- Seed tirée **hors du serveur** : portefeuille matériel ou machine hors ligne. BTCPay reçoit **seulement la xpub** (« Connect an existing wallet »). Jamais de portefeuille « chaud » : réglage serveur « portefeuilles chauds interdits ». En 2026, des portefeuilles chauds de BTCPay non à jour ont été vidés (versions ≤ 2.4.1).
- Une adresse neuve par facture (aucune réutilisation). Des factures expirées laissent des trous : régler la « gap limit » du portefeuille de restauration à 1 000.
- Remboursement : envoyé du portefeuille matériel par le propriétaire, puis `shhdrop admin paiement revoquer <commande>` (`orderId` lu dans BTCPay).

## 6. Secrets

| Secret | Où il vit | Qui le saisit |
|---|---|---|
| Seed du portefeuille | hors ligne (papier ou métal), jamais sur la machine | propriétaire |
| Mot de passe et passkey de l'administrateur BTCPay | gestionnaire du propriétaire | propriétaire |
| Clé d'API Greenfield | `<SHH_DATA_ROOT>/secrets/shh_btcpay_cle` (65532, 0400) | propriétaire : `sudo deploy/secret.sh shh_btcpay_cle`, saisie masquée |
| Secret du webhook | `<SHH_DATA_ROOT>/secrets/shh_btcpay_webhook` | tiré par `deploy.sh` (`secrets_auto`), jamais affiché ; le propriétaire le recopie dans BTCPay depuis sa propre fenêtre (`sudo cat`, puis effacement de l'écran) |
| Mot de passe Postgres | fichier tiré par `deploy.sh`, lu par les conteneurs de BTCPay | personne |

**Droits minimaux de la clé d'API** : `btcpay.store.cancreateinvoice` et `btcpay.store.canviewinvoices`, limités au seul magasin. Aucun droit serveur, aucun droit de paiement sortant ni de réglage du magasin.

## 7. Exploitation

**Ressources** :

| Élément | Disque | Mémoire (plafond) | Processeurs |
|---|---|---|---|
| bitcoind élagué (`prune=25000`) | ~25 Go de blocs + ~12 à 15 Go d'état | 2 Gio (`dbcache` 1 Gio ; 4 Gio pendant la synchronisation) | 2 |
| NBXplorer | < 2 Go | 512 Mio | 1 |
| Postgres | < 2 Go | 512 Mio | 1 |
| btcpayserver | < 1 Go | 1 Gio | 1 |
| **Total** | **~45 à 55 Go** | **~4 à 6 Gio** | — |

Nœud non élagué : la chaîne pèse environ 770 Go (septembre 2026). Il ne tient pas dans les ~370 Go libres. **L'élagage est donc imposé.** Plafonds posés par `commun.sh` (D42-51).

**Synchronisation initiale** : environ 770 Go téléchargés et vérifiés, plusieurs heures à une journée, disque et processeurs chargés. La faire **maintenant, en préproduction**, site fermé.

**Mises à jour** : images épinglées par empreinte ; version suivie par `deploy/outils-a-jour.sh` (délai de 7 jours, sauf avis de sécurité : alors sans délai). Sauvegarde Postgres avant chaque montée de version.

**Surveillance** (`alerte.sh`, tableau de bord) : conteneurs en vie ; `GET /api/v1/health` (synchronisé) ; écart entre blocs et en-têtes de bitcoind ; webhooks refusés ; anomalies de paiement.

**Sauvegarde** (`sauvegarder.sh`, chaque jour) : `pg_dump` de BTCPay, chiffré par age, à côté de `paiements.db`. La chaîne n'est jamais sauvegardée (resynchronisation). La seed et la xpub sont gardées hors ligne.

**Restauration** : pile neuve, `pg_dump` rechargé, resynchronisation ; essai mensuel (`restaurer.sh`).

| # | Gravité | Endroit | Problème | Correction |
|---|---|---|---|---|
| B7 | Élevée, exploitation | mises à jour | BTCPay a eu des failles exploitées en 2026 | Alerte de version, montée sous 48 h sur avis de sécurité, aucun portefeuille chaud |
| B8 | Moyenne, exploitation | disque | Synchronisation et partages se disputent les E/S | Synchroniser avant l'ouverture ; plafonds de processeurs |
| B9 | Moyenne, exploitation | sauvegarde | Perdre Postgres = perdre le lien facture ↔ commande et l'historique comptable | `pg_dump` quotidien chiffré, testé chaque mois |
| B10 | Moyenne, exactitude | frais Bitcoin | À 7 €, des frais de réseau élevés rebutent l'acheteur | Suivre ; Lightning à reconsidérer (Q2) |

## 8. Tests

- **Webhook signé** (Go) : signature juste, fausse, absente, sans `sha256=`, longueur fausse ; corps > 16 Kio ; source autre que `.11` ; `storeId` étranger.
- **Rejeu** : même corps deux fois, redélivrance (`isRedelivery`) : un seul crédit.
- **Relecture** : montant, devise ou `orderId` différents → anomalie ; BTCPay injoignable → 500 ; `Settled` + `PaidOver`, `Marked` ; `Expired` partiel.
- **Création** : le corps envoyé à BTCPay ne contient que les champs de la liste du §2 (pas de `P`, `Q`, IP) ; `checkoutLink` hors origine → 502 `prestataire`.
- **« Le serveur ne voit rien »** étendu : après un achat d'essai en préproduction (testnet), `pg_dump` de BTCPay et `paiements.db` lus en entier : ni l'adresse IP de l'essai, ni `P`, ni `Q`, ni le navigateur. Bloquant.
- **Page de paiement** : Playwright charge la page ; toutes les requêtes vont à l'origine de paiement (aucune ressource tierce).
- **Barrière** : depuis Internet, `/login`, `/register`, `/api/`, `/server/` du domaine de paiement → 404 ; l'écouteur du webhook n'est joignable que depuis `.11`.
- **Sortie** : `make test-sortie` prouve toujours que le serveur Go n'a aucune route vers Internet.

## 9. Mise en place

**Par le propriétaire** :

1. Trancher les questions du §10.
2. Enregistrer le domaine de paiement ; `A`, `AAAA`, DNSSEC, CAA.
3. Tirer la seed sur un portefeuille matériel ; noter la xpub (BIP84, `zpub`).
4. `deploy/preprod.sh <commit>` lance la pile BTCPay (testnet en préproduction).
5. Par tunnel SSH : créer l'administrateur (avec passkey), fermer les inscriptions, interdire les portefeuilles chauds, créer le magasin, importer la xpub, régler 1 confirmation, 30 minutes, pas d'e-mail, reçu public coupé, un seul fournisseur de cours.
6. Créer la clé d'API (deux droits du §6), puis `sudo deploy/secret.sh shh_btcpay_cle`.
7. Créer le webhook (URL interne, trois événements, redélivrance) avec le secret tiré par `deploy.sh`.
8. Achat d'essai ; tests du §8.
9. Passage au réel : pile en `mainnet`, base d'essai écartée (§13.2 du README), synchronisation terminée, sauvegarde en place le même jour.

**Par le code** :

| Fichier | Changement |
|---|---|
| `server/internal/paiement/btcpay.go` + `_test.go` | nouveau : `Prestataire` (`Creer`, `Lire` avec relecture de la facture, `Origines`) ; montant décimal → centimes exact |
| `server/internal/config/paiement.go` | `SHH_BTCPAY_URL`, `SHH_BTCPAY_STORE`, `SHH_BTCPAY_CLE_FILE`, `SHH_BTCPAY_WEBHOOK_FILE`, `SHH_BTCPAY_PAGE`, `SHH_PAIEMENT_WEBHOOK_LISTEN` |
| `server/cmd/shhdrop/paiement.go` | branchement et écouteur à part |
| `server/internal/api/handlers_paiement.go` | route du webhook sur l'écouteur à part ; `moyens: ["crypto"]`, `vente: "ouverte"` |
| `web/src/paiement/api.ts`, `web/src/ui/OffersCheckout.svelte` | `ORIGINES` = origine de paiement ; bouton actif |
| `deploy/btcpay/compose.yaml` | nouveau : les quatre conteneurs, réseaux, plafonds, aucun journal |
| `deploy/compose.yaml` | réseau `paiement`, écouteur, secrets |
| `deploy/Caddyfile` | bloc du domaine de paiement : chemins permis (liste relevée en préproduction), en-têtes d'IP retirés, aucun journal |
| `deploy/commun.sh`, `deploy.sh`, `preprod.sh` | ressources, secrets, refus sans xpub ni synchronisation |
| `deploy/sauvegarder.sh`, `restaurer.sh`, `alerte.sh`, `etat.sh`, `outils-a-jour.sh` | §7 |
| README §13 ; conception du paiement §3, §4 ; spécification §38 ; page Confidentialité | textes |

## 10. Questions ouvertes

| # | Question | Recommandation |
|---|---|---|
| Q1 | Nœud élagué ou non ? | Élagué, 25 Go : non élagué ne tient pas sur le disque |
| Q2 | Lightning ? | **Non à l'ouverture.** LND ou CLN : clés chaudes sur le serveur (contraire au §5), liquidité entrante à acheter, port 9735, sauvegarde d'état des canaux délicate, 0,5 à 2 Gio de plus. phoenixd est léger mais ACINQ, un tiers, voit les paiements et prend des frais. À revoir si les frais on-chain dépassent ~5 % d'un achat |
| Q3 | Domaine de paiement ? | Nom distinct (B1) ; sous-domaine seulement en acceptant le risque passkey |
| Q4 | Confirmations ? | 1 (`MediumSpeed`) ; 0 confirmation exposerait à la double dépense |
| Q5 | Fournisseur de cours EUR ? | Un seul, choisi par le propriétaire |

## 11. Signalements hors BTCPay

| # | Gravité | Endroit | Problème | Correction |
|---|---|---|---|---|
| B11 | Moyenne, exactitude | registre de la spécification | D42-53 (franchise, aucune TVA gérée) n'est pas encore inscrite : le prochain numéro libre est D42-53 (`docs/suivi/reprise.md`) | L'inscrire ; décider si `SHH_TVA=france` reste accepté ou si seul `franchise` l'est |

## Sources

- btcpayserver-docker, README, `docs/specs.md`, `docs/lightning.md`, `docs/networking.md`, `docs/configuration.md`, `docs/updating.md`, `docs/backup-restore.md`, `docs/supported-images.md`, fragments `nginx.yml` et `btcpayserver.yml` : https://github.com/btcpayserver/btcpayserver-docker (lus le 1er décembre 2026)
- API Greenfield, factures et webhooks : `BTCPayServer/wwwroot/swagger/v1/swagger.template.invoices.json` et `swagger.template.webhooks.json`, https://github.com/btcpayserver/btcpayserver
- Exemple de vérification de `BTCPay-Sig` : https://docs.btcpayserver.org/Development/GreenFieldExample-NodeJS
- Avis de sécurité, portefeuilles chauds : https://blog.btcpayserver.org/security-advisory-btcpay-server-2-4-2/ ; https://coinmarketcap.com/academy/article/btcpay-server-flags-new-hot-wallet-attack-vector-on-outdated-builds
- Taille de la chaîne : https://ycharts.com/indicators/bitcoin_blockchain_size
