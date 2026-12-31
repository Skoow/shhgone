# Partages sans bourrage (D42-99) — plan et conception

> **Historique.** L'ancien service décrit ici est retiré depuis le 30 décembre 2026 (D42-216). Référence actuelle : `2026-12-14-messagerie-design.md` et `2026-12-24-messagerie-decisions-design.md`.

Décision du propriétaire du 4 décembre 2026 : plus de bourrage ni de paliers sur le disque. Un partage occupe sa taille réelle chiffrée. Raison : la taille se voit déjà pendant l'envoi et le contenu reste chiffré ; grossir ne fait que consommer du disque. Ce document remplace l'évaluation D42-93 (paliers tous les 1 Gio, abandonnée).

## 1. Ce qui change, ce qui ne change pas

- **Format du paquet v2 inchangé** (spec §29.3) : en-tête « SHH2 », morceaux AES-256-GCM de 64 Kio, nonce = numéro du morceau ‖ drapeau « dernier », manifeste dans le dernier morceau. Seul change le nombre de morceaux `B` d'un **nouveau** partage.
- **Taille réelle** : `B = ⌈fin des données / 64 Kio⌉ + 1` (les morceaux des données, puis celui du manifeste), au plus le plus grand palier de la formule (32 769, 163 841, 327 681 morceaux : 2, 10 et 20 Gio de données, plafonds inchangés). Fonction `format::exact_bucket` du moteur, `exactBucket` de `pure.ts`.
- **Granularité : le morceau (64 Kio), pas le segment (4 Mio).** Écart avec le texte de la décision (« au segment près »), à valider par le propriétaire : arrondir au segment ferait occuper 4 Mio à une note de quelques octets (contre 64 à 128 Kio aujourd'hui au palier 1 ou 16 et 128 Kio sans bourrage), contraire au but de la décision ; et le serveur voit déjà la taille au morceau près pendant l'envoi (D41-38 : longueur des requêtes de plages de morceaux). Changer d'avis plus tard ne demande qu'une autre fonction de taille et une deuxième forme lue (même mécanique qu'ici).
- **Trous intérieurs toujours remplis d'aléa** par le serveur à `finalize` (fin non envoyée d'un segment partagé, éléments retirés, `void`) : ce n'est pas du bourrage, le fichier doit être plein, et l'aléa empêche qui lit le disque de voir les frontières des éléments retirés. La borne D42-6/D42-17 (`padAllowed`) reste.
- **Réservations pendant l'envoi inchangées** (création au plus au palier 400, `grow` aux paliers, `growLimit`) : c'est de la place réservée le temps de l'envoi, rendue au disque à `finalize` (fichier ramené à la taille finale). Passer aussi les réservations au segment est possible plus tard (protocole du brouillon, `draft.ts`, `growLimit`) ; non nécessaire pour la décision.
- **Empaquetage contigu (décision du propriétaire du 6 décembre, campagne d'essais, n° 23)** : indépendant des deux temps ci-dessous (le lecteur lit toute place) ; voir spec §41.14, « 2 Go = 2 Go de fichiers ».
- **Pièces du salon inchangées** : elles gardent leurs paliers (`share.Buckets`, `salon/pieces.go`, `engine/salon/src/message.rs`, `PALIERS_VOCAUX`). Leur format est lu par d'autres règles (référence de pièce dans le message MLS) ; à traiter à part si le propriétaire le veut.

## 2. Lecture : deux formes acceptées

Le lecteur du moteur (`reader.rs`, le seul lecteur du site et des futures apps) accepte `B` pour la fin des données authentifiée `d` (manifeste) si et seulement si (`format::bucket_lisible`) :

1. `1 ≤ B ≤ READ_MAX_BUCKET` (491 521, vérifié avant toute lecture) ;
2. `B` est le **palier canonique** de `d` parmi tous les paliers connus (partages créés avec bourrage, y compris l'ancien palier de 30 Gio), **ou** `B` est la **taille réelle** de `d`.

Sécurité : le morceau du manifeste est chiffré sous `nonce(B − 1, dernier)` et chaque segment a une taille exacte déduite de `B` : un serveur ne peut ni tronquer le paquet ni annoncer une autre taille. La condition 2 garde aussi « aucune donnée dans le dernier morceau ». Accepter deux formes n'ouvre rien de plus : pour un `d` donné, au plus deux valeurs de `B`, toutes deux authentifiées par le manifeste.

Corrigés au passage (trouvés en lisant le code) :
- le site refusait **tout partage payant de plus de 2 Gio** avant même le lecteur (`client.ts`, `keysFromMeta` : `BUCKETS.includes(m.bucket)`, paliers gratuits seulement) ; remplacé par `isBucketRange` ;
- l'estimation du budget de lecture (`read-meter.ts`) appelait `bucketFor(fin, gratuit)`, qui lève « trop_gros » au-delà de 2 Gio ; elle prend désormais le `B` du paquet ouvert (`Opened.bucket`) ;
- le lecteur Rust refusait un partage déjà créé au palier de 30 Gio (`bucket_for_palier(…, Pro)` borné à 20 Gio depuis D42-81), contrairement à ce que disait `PAID_BUCKETS` (« reste un palier connu, lu »).

## 3. Serveur

- `finalize` accepte tout `B` de 1 au plus grand palier de la formule (`finalAllowed`, `tier.go`), toujours ≤ la réservation et ≤ `growLimit` ; le fichier est ramené à `48 + B × 65 552` octets. Le serveur ne peut pas vérifier que `B` est la taille réelle (manifeste chiffré) ; un client qui annonce plus grossit seulement son propre partage, que le lecteur refuse.
- **Plafonds par offre inchangés** (`MaxBucket` : 2, 10, 20 Gio). Jetons payants inchangés (segments envoyés, D42-85).
- **Budget de lecture et plafond de sortie** : `ReadBudget(B)` et `egressMax − totalSize(B)` (`service.go`, `createur.go`) sont fonction du `B` gardé en base : ils se calculent d'eux-mêmes sur la taille réelle.
- **Quota du jour** : à la fin de `finalize`, la réservation comptée est ramenée aux données de la taille finale (`lim.Reserve(id, ContentBytes(B))`, ne fait que rendre ; les octets reçus restent comptés).
- Base : aucune migration (`shares.bucket` n'a pas de contrainte de liste).

## 4. Déploiement en deux temps

- **Temps 1 (ce lot)** : lecteurs (moteur WebAssembly du site, `client.ts`, `read-meter.ts`), serveur et faux serveur de la démo acceptent les deux formes ; la création garde les paliers (`CREATION_SANS_BOURRAGE = false` dans `web/src/engine/pure.ts`). Rien ne change pour un partage créé.
- **Temps 2 (version suivante)** : passer `CREATION_SANS_BOURRAGE` à `true` (une ligne ; `sans-bourrage.test.ts` attend `false` : à inverser ; `draft.test.ts` couvre déjà les deux formes). Délai : le HTML est servi en `no-store` et il n'y a pas de service worker ; seul un onglet resté ouvert sur l'ancien site peut lire un nouveau partage avec l'ancien lecteur (« paquet corrompu »). **48 h** après le temps 1 suffisent largement. Les apps (D42-20) n'existent pas : elles devront implémenter la lecture double dès le départ (vecteurs `v7`).
- Retour arrière : après le temps 2, revenir à une version d'avant le temps 1 rendrait illisibles les partages créés sans bourrage (au plus 7 jours de partages). Ne revenir qu'au temps 1.

## 5. Vecteurs communs

`engine/vectors/v7-sans-bourrage.json`, produit par `engine/vectors/v7-sans-bourrage.py` (Python, indépendant des moteurs) : `exact_bucket` (fin des données, formule → `B` ou erreur) et `bucket_lisible` (fin des données, `B` → accepté ou non), `read_max_bucket`, `max_bucket`. Rejoués par le moteur Rust (`tests/sans_bourrage.rs`, avec deux paquets complets scellés et relus : taille réelle 209 et palier 400), par le site (`sans-bourrage.test.ts` : `pure.ts` et WebAssembly) et par le serveur Go (`sans_bourrage_test.go`). Les vecteurs figés (`v2.json`, `v5-paliers.json`) ne changent pas : ils décrivent l'ancienne forme, toujours lue.

## 6. Confidentialité

- **Au repos**, le serveur garde désormais la taille réelle au morceau (64 Kio) près, au lieu du palier (fourchettes ×2 à ×2,5). Pendant l'envoi, il la voyait déjà à 64 Kio près (D41-38). Contenu, noms, types, nombre d'éléments : toujours chiffrés.
- Protection de la taille au repos : volume chiffré LUKS2 du serveur (procédure `deploy/README.md` §2) — **à vérifier sur le serveur** (`cryptsetup status shhdrop`, `lsblk -f`). **Sauvegardes** : les partages ne sont **jamais** sauvegardés (`deploy/README.md`, « Sauvegardes ») ; seules `comptes.db` et `paiements.db` le sont, chiffrées par age. La mention « sauvegardes chiffrées » de la décision ne s'applique donc pas aux partages (mieux : aucune copie). À vérifier aussi sur le serveur (`deploy/sauvegarder.sh`, contenu du stockage distant).
- Pages : page Sécurité (FR, EN) corrigée ; la ligne « taille à 4 Mio près pendant l'envoi » était déjà fausse (64 Kio depuis D41-38).
