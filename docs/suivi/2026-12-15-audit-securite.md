# Audit de sécurité et de confidentialité : messagerie, étapes 1 et 2 (15 décembre 2026)

Audit en lecture seule. Code lu au commit `9112a63` (version gardée dans git). Un autre agent modifiait au même
moment `engine/salon/src/conversation.rs`, `trame4.rs`, `engine/salon-wasm/src/lib.rs` et
`web/src/messagerie/conversations.ts` : ces modifications en cours ne sont pas auditées.

Références : `docs/regles-projet.md`, conception `docs/conception/specs/2026-12-14-messagerie-design.md`
(§5 à §14), plan `docs/superpowers/plans/2026-12-15-messagerie-etape2-transport.md` (décisions 1 à 29, plan B).

## Bilan

| Gravité | Nombre |
|---|---|
| Critique | 0 |
| Haute | 2 |
| Moyenne | 3 |
| Basse | 10 |

Aucune faille qui donne le contenu des messages au serveur. Les deux points hauts touchent la disponibilité
(disque plein) et la promesse « le serveur ne sait pas qui parle à qui ».

---

## Haute

### H1. Disque rempli par les boîtes, sans aucun budget

- **Où** : `server/internal/boites/boites.go:28` (`MaxTrames = 4096`), `:222` (seule borne du dépôt) ;
  `server/internal/boites/purge.go:10,29` (30 jours) ; `server/internal/limits/compte.go:60`
  (`JetonsDemandeParJour = 20`) ; `server/cmd/shhdrop/main.go:396-398` (`usedAtStart` ne compte que
  partages et salons, pas `messagerie.db`).
- **Problème** : créer une boîte coûte un jeton « demande ». Un compte en reçoit 20 par jour. Chaque boîte
  peut garder 4 096 trames de 4 140 octets, soit environ 16 Mio. Le déposant choisit les jetons de lecture :
  il peut donner des lecteurs que personne ne tient. Rien n'est alors jamais acquitté et tout reste 30 jours.
  Un seul compte garde donc en régime établi 20 × 30 × 16 Mio ≈ 9,5 Gio. Le débit nécessaire est faible :
  10 dépôts de 16 trames par seconde remplissent une boîte en moins de 30 s. Avec 30 comptes par jour depuis un
  /48 (limite d'inscription), on dépasse 280 Gio en un mois. `messagerie.db` n'entre pas dans `SHH_STORAGE_MAX`
  (200 Gio pour les partages) et vit sur le même volume que `shares.db` et `comptes.db`. Un disque plein arrête
  tout le service. La purge quotidienne efface alors des millions de lignes en une seule transaction, sur la
  seule connexion SQLite : toutes les boîtes attendent pendant ce temps.
- **Correction** :
  1. Compter `messagerie.db` dans le budget de stockage (`usedAtStart`, `checkStorage`) et refuser les dépôts
     (`boite_pleine`) au-delà d'une part fixe, par exemple 20 % de `SHH_STORAGE_MAX`.
  2. Baisser `MaxTrames` à ce qu'il faut pour une conversation à deux (par exemple 512, soit 2 Mio), à revoir
     pour les groupes.
  3. Borner les trames non acquittées par tous les lecteurs : tant qu'aucun autre lecteur que le déposant n'a
     acquitté, au plus quelques dizaines de trames (une demande en attente n'a besoin que du Commit et du point).
  4. Purger par lots (par exemple 10 000 lignes par transaction).
  5. Ajouter un test qui prouve le refus quand le budget est atteint.

### H2. Le serveur peut relier une conversation aux deux comptes par l'ordre des requêtes

- **Où** : `web/src/contacts/contacts.ts:166-183` (`remplir` : jetons émis avec la session, juste avant la
  dépense) ; `:453-472` (`envoyerDemande`) ; `web/src/messagerie/conversations.ts:518-544` (`creer` : coffre
  écrit avec la session, puis `POST /api/boxes`, puis dépôt dans la boîte de demandes de B) ;
  `contacts.ts:550-563` (`accepter` : coffre écrit avec la session, puis profil déposé dans la boîte) ;
  conception §11, tableau, ligne « Demande de contact : il ne voit pas qui l'envoie ».
- **Problème** : chez A, en moins d'une seconde et depuis la même page, le serveur reçoit
  `PUT vault/private` (session de A), souvent `POST /api/directory/tokens` (session de A), puis
  `POST /api/boxes` (jeton d'écriture, donc la boîte X), puis `POST /api/requests/{boîte de B}` (le serveur
  sait à quel compte appartient cette boîte, table `annuaire`). Les appels `fetch` partagent en plus la même
  connexion HTTP/2. Chez B, l'acceptation écrit le coffre (session de B) puis dépose le profil dans la boîte X.
  Un serveur qui note l'ordre des requêtes en mémoire (ou un simple journal d'accès du proxy) obtient « A parle
  à B » pour chaque nouveau contact, sans adresse IP. Le §11 reconnaît le lien par l'adresse IP, mais son
  tableau affirme encore que le serveur ne voit pas qui envoie une demande : c'est faux avec ce code. C'est
  l'anti-objectif n° 1 de la conception (§2). Le plan B prévoit des jetons « à une heure tirée au hasard »,
  mais l'écriture du coffre juste avant reste.
- **Correction** :
  1. Corriger le tableau du §11 (ligne « Demande de contact ») tout de suite, pour dire la vérité.
  2. Jetons : lot pris à une heure tirée au hasard, gardé chiffré dans l'état de l'appareil (plan B), jamais
     émis juste avant une dépense.
  3. Découpler dans le temps : créer la boîte et déposer la demande après une attente aléatoire (par exemple
     5 à 60 min) après l'écriture du coffre, par une file gardée sur l'appareil ; chez B, déposer le profil
     après une attente aléatoire.
  4. Envoyer les requêtes sans session (boîtes, demandes) sur une connexion distincte de celles avec session
     (au minimum : `fetch` des boîtes passé par le WebSocket des boîtes, qui est déjà sans session).
  5. Ajouter au test « le serveur ne voit rien » une vérification d'ordre : aucune requête avec session dans
     les N secondes qui précèdent un `POST /api/boxes` ou un dépôt de demande.

---

## Moyenne

### M1. Clé d'appareil partagée par le coffre, jamais révocable ; un ancien appareil peut revenir

- **Où** : `web/src/contacts/contacts.ts:28-31` et `:279-299` (identité d'appareil copiée dans le coffre
  privé et reprise par tout nouvel appareil) ; `web/src/account/vaults.ts:135-136` ;
  `engine/salon/src/conversation.rs:439-508` (`revenir`) et `:790-830` (`appliquer` : un commit externe est
  accepté si la nouvelle feuille est certifiée par la même `IK`) ; `server/internal/api/handlers_boites.go:16-24`
  (boîtes sans session).
- **Problème** : la conception §5 dit que chaque appareil tire sa propre clé et qu'un nouveau téléphone
  « remplace son ancienne feuille ». Le code donne la même clé d'appareil à tous les appareils du compte. Un
  ancien appareil (perdu, volé, ou simplement déconnecté par « Déconnecter les autres appareils ») garde dans sa
  base `shhdrop-compte` sa clé d'appareil certifiée, l'état MLS et donc `S_conv`. Les boîtes ne demandent aucune
  session. Tant que la page n'a pas reçu de 401, ou si quelqu'un lit la base avec les outils du navigateur, cet
  appareil peut lire le point de reprise, faire un commit externe accepté par l'autre membre (même `IK`) et
  évincer le nouveau téléphone. Aucun mécanisme ne retire une clé d'appareil. La décision 16 accepte le risque
  d'un appareil volé déverrouillé, mais pas qu'il reste utilisable après que le propriétaire a réagi.
- **Correction** : une clé d'appareil neuve par appareil (comme la conception), jamais dans le coffre ; le
  coffre ne garde que `IK` et `S_conv`. Le nouvel appareil revient par `revenir` avec sa nouvelle clé (OpenMLS
  retire alors la feuille de l'ancienne clé, à adapter dans `revenir`, qui exige aujourd'hui la même clé). Au
  changement d'appareil, renouveler les `S_conv` (nouvelle boîte, exportateur de l'époque suivante, comme la
  décision 2) pour couper l'ancien. Garder la liste des clés d'appareil valides dans le coffre et la vérifier
  dans `appliquer`.

### M2. Clés de jetons et clé de l'annuaire non épinglées : jetons traçables par un serveur malveillant

- **Où** : `web/src/contacts/contacts.ts:124-128` (`cleServeur` relit `GET /api/directory/key` à chaque
  page) ; `:166-173` (`remplir` accepte toute clé de jetons signée par cette clé) ;
  `server/internal/annuaire/jetons.go:21-22` (commentaire : clés vues non gardées).
- **Problème** : la signature des clés de jetons est vérifiée avec une clé que le même serveur fournit. Un
  serveur malveillant peut donner une clé de jetons différente à chaque compte. L'identifiant de clé d'un jeton
  dépensé dit alors quel compte cherche tel pseudo, crée telle boîte, dépose telle demande. L'anonymat des jetons
  aveugles disparaît. Connu (décision 19, choix A, renvoyé au plan B), mais toujours ouvert dans le code.
- **Correction** : appliquer le choix A avant toute ouverture : clé de l'annuaire épinglée dans le site et les
  apps (constante de build) ; clés de jetons vues gardées par jour dans l'état de l'appareil ; refus d'une autre
  clé pour un jour déjà vu sans annonce de restauration signée par une clé hors du serveur. Option : comparer la
  clé du jour par deux connexions distinctes.

### M3. Niveau « avec code » : 10 000 codes, énumérables en deux semaines

- **Où** : `server/internal/annuaire/recherche.go:31-45` (`Rechercher`) ; limites
  `server/internal/limits/compte.go:59-66` ; conception §9 bis.
- **Problème** : le code a 4 chiffres. Un attaquant qui connaît le pseudo essaie 30 codes par compte et par
  jour (jetons) et 120 par heure et par /64. Avec 30 comptes par jour depuis un /48, il fait 900 essais par
  jour : il trouve le code en moins de 12 jours en moyenne, et en un jour avec plus de comptes. La réponse
  « trouvé » arrive sans avertir la personne. Le niveau « avec code » promet pourtant de ne pas être trouvable
  sans le code.
- **Correction** : dire honnêtement la limite à l'écran, ou passer à un code plus long (6 à 8 caractères), ou
  borner les essais par pseudo cherché (compteur en mémoire par empreinte du pseudo, clé HMAC du jour, par
  exemple 10 échecs par jour et par pseudo, après quoi la réponse est « absent » jusqu'au lendemain).

---

## Basse

### B1. Époque du point : le serveur croit un champ en clair séparé, et le passage en `int64` déborde

- **Où** : `server/internal/api/handlers_boites.go:135` ; `server/internal/boites/boites.go:336,339` ;
  `engine/salon/src/point.rs:1-5` (l'époque est déjà dans le point, octets 4 à 11, authentifiée).
- **Problème** : le serveur compare l'époque du corps (`c[32:40]`), pas celle du point scellé. Un membre peut
  poser n'importe quels 65 536 octets avec une époque énorme. Au-delà de 2^63, `int64(epoque)` devient négatif
  et `uint64(ep)` énorme : plus aucun point n'est accepté. Côté site, `lirePoint` refuse une époque au-delà de
  2^53 (`web/src/messagerie/api.ts:73`) et `retour` attend sans fin. Seul un membre le peut (connu, décision 13).
- **Correction** : le serveur lit l'époque dans le point (`"SHP1"` puis u64), retire le champ séparé, refuse
  une époque au-delà de 2^53 et toute marque autre que `SHP1` ; colonne `CHECK(epoque >= 0)`.

### B2. Le serveur distingue les Commits des messages

- **Où** : `engine/salon/src/trame4.rs:160-169` (Commit en 1 à 16 trames d'un bloc) ;
  `web/src/messagerie/conversations.ts:422-424` (point posé juste après chaque Commit).
- **Problème** : le minuteur est scellé (décision 7), mais un dépôt de plusieurs trames suivi d'un
  `PUT /api/boxes/point` dit « Commit ». Le serveur voit l'heure des mises à jour horaires (donc l'activité) et,
  pour les groupes, la taille d'un Commit donne une idée du nombre de membres. Le §11 dit « il ne voit pas la
  taille réelle ».
- **Correction** : l'écrire au §11 ; pour les groupes, bourrer les Commits à un nombre fixe de trames par palier
  et poser le point après un délai aléatoire.

### B3. Limites des boîtes par /64 seulement

- **Où** : `server/internal/limits/compte.go:364-412` (`AllowCreerBoite`, `AllowPoint`, `AllowConnexionBoites`).
- **Problème** : l'audit du 5 décembre a ajouté une limite par /48 partout ; ici, un /48 découpé en /64
  multiplie ces limites par 65 536. L'effet reste borné (jeton pour créer, places de WebSocket par /48), mais le
  remplacement gratuit des lecteurs et la pose de points écrivent sur le disque.
- **Correction** : seaux par /48 en plus (par exemple trois fois la limite du /64), comme `allowPairLocked`.

### B4. WebSocket des boîtes : `Origin` exacte exigée, ce que les apps ne font pas d'elles-mêmes

- **Où** : `server/internal/api/handlers_boites.go:176` ; `handlers_salon_ws.go:82-87`.
- **Problème** : une app Flutter n'envoie pas d'en-tête `Origin` ; elle devra le forger pour se connecter. La
  route n'a pas de session : ce contrôle ne protège que le quota de l'adresse. Règle du projet : signaler ce qui
  ne marche que dans un navigateur.
- **Correction** : accepter l'absence d'`Origin` (client qui n'est pas un navigateur) et refuser seulement une
  `Origin` présente et différente ; le dire dans le protocole.

### B5. `ouvrirTrame4`, `jetonLecture`, `empreinteLecteur` exposés au site

- **Où** : `engine/salon-wasm/src/lib.rs` (exports `ouvrirTrame4`, `jetonLecture`, `empreinteLecteur`,
  `lireEnTete4`) ; `web/src/contacts/moteur.ts:225-231,270-273`.
- **Problème** : ils ne servent qu'aux vecteurs de test, mais sont dans l'interface du moteur chargée en
  production. `ouvrirTrame4(sConv, trame)` ouvre une trame depuis JavaScript, ce que la décision 24 voulait
  éviter (« `k_trame` ne sort jamais »). Règle : pas de code qui ne sert pas.
- **Correction** : les mettre derrière une fonctionnalité de test du crate (ou un module de test à part), et
  les retirer de `MoteurContacts`.

### B6. `S_conv` d'une demande jamais acceptée gardé sans fin dans le coffre

- **Où** : `web/src/messagerie/conversations.ts:525` (écrit avant le dépôt), `:536-539` (retiré seulement si le
  dépôt échoue).
- **Problème** : un refus est silencieux : A ne l'apprend jamais. `S_conv` (et l'état de la conversation sur
  l'appareil) restent pour toujours. Le coffre grossit et garde un secret inutile.
- **Correction** : abandon après 30 jours sans acceptation (la boîte vide est purgée à 30 jours) : `S_conv`
  retiré du coffre et état effacé (plan B, « abandon après délai »).

### B7. Retour par le point qui attend sans fin

- **Où** : `web/src/messagerie/conversations.ts:308-338` (`retour`, boucle jusqu'à une heure entre deux
  essais, sans sortie).
- **Problème** : si la boîte a été purgée (395 jours sans dépôt) ou si le point est bloqué (B1), la boucle
  tourne pour toujours, une requête par heure et par conversation, et la conversation reste muette sans rien dire.
- **Correction** : après N essais ou sur `not_found` répété, marquer la conversation « perdue » et le dire à
  l'écran.

### B8. Boîte de demandes inondable

- **Où** : `server/internal/compte/base.go:188-195` (`DemandesParBoite = 200`) ;
  `server/internal/annuaire/boites.go:47-60` ; `web/src/contacts/contacts.ts:488` (un seul lot de 32).
- **Problème** : 10 comptes à 20 jetons remplissent la boîte de B en un jour. Les demandes réelles ne sont plus
  gardées (boîte pleine, même réponse) ou restent derrière les 32 plus anciennes. Connu (plan B, curseur sur
  `/read`).
- **Correction** : curseur sur `/read` (plan B) ; quand la boîte est pleine, effacer d'abord les dépôts les plus
  anciens d'expéditeurs non vérifiables, ou garder une part pour les demandes avec preuve QR.

### B9. `messagerie.db` hors de la copie de retour arrière

- **Où** : `deploy/bases.sh:28-33`.
- **Problème** : écrit dans le commentaire : après une première montée de schéma, un retour arrière automatique
  laisserait le service arrêté (l'ancienne image refuse d'ouvrir la base).
- **Correction** : à la première montée de schéma, prévoir dans `restaurer_bases` l'effacement de
  `messagerie.db` (ses données ne vivent que 30 jours) plutôt qu'une copie.

### B10. Documents qui ne disent plus ce que fait le code

- **Où** : plan, section « Plan B », point « Signalé (moyen) » sur les demandes dans les sauvegardes ;
  conception §7, « Boîte de demandes : relevée … avec la session du compte ».
- **Problème** : `deploy/sauvegarder.sh:194-203` retire déjà la table `demandes` des copies : le point du plan B
  est réglé. Le relevé des demandes se fait sans session, avec `s_boite` (`handlers_annuaire.go:420-457`) : le
  lien boîte ↔ compte est le même (table `annuaire`), mais le texte de la conception est faux.
- **Correction** : mettre à jour les deux textes.

---

## Vérifié et trouvé sain

**Serveur, boîtes** (`server/internal/boites/`, `handlers_boites.go`)
- Boîte auto-certifiée : identifiant et `v` tirés du jeton d'écriture ; personne ne réserve la boîte d'un autre.
  Comparaison de `v` à temps constant (`boites.go:91-97`).
- `messagerie.db` : fichier 0600 créé avant SQLite, `secure_delete`, `journal_size_limit(0)`, une connexion,
  refus d'une base plus récente, jamais sauvegardée ni copiée. Aucune heure, IP, compte ni jeton en clair : jour du
  dépôt seulement, empreintes des lecteurs seulement. Aucun journal dans le paquet.
- Jeton « demande » dépensé avant toute création, jamais pour un remplacement de lecteurs ; course avec la purge
  traitée (`ErrReessayer`) ; deux créations simultanées paient chacune.
- Dépôt atomique de 1 à 16 trames, idempotent par identifiant ; en-tête `SHC4` vérifié ; trame volatile jamais
  rangée ni relayée à son expéditeur.
- Acquittement jamais en arrière, jamais au-delà du dernier rang ; effacement quand tous les lecteurs ont lu.
- WebSocket : tailles exactes, limite de lecture 66 300 octets, compression coupée, files bornées (256 trames,
  2 048 réponses), fermeture d'un client lent, ping, silence de 45 s, panique récupérée ; aucune lecture d'une
  boîte sans abonnement vérifié ; 0x84 identique pour boîte inconnue et jeton faux. Places de WebSocket partagées
  avec les salons et justes par /64 et /48. Aucune session lue sur ces routes.
- Purge : trou retenu par boîte, signalé à l'abonnement ; boîtes vides à 30 jours, autres à 395 jours.
- Bancs Go présents pour chaque route.

**Serveur, annuaire** (`server/internal/annuaire/`, `handlers_annuaire.go`)
- Jetons aveugles : clé par sorte et par jour, valables le jour et le lendemain, dépense unique
  (`INSERT OR IGNORE` sur l'empreinte, purge cohérente avec la validité : aucun double usage possible).
- Recherche : « absent », « avec code faux » et « introuvable » suivent le même chemin et la même réponse ;
  jeton dépensé avant la recherche ; pseudo en clair seulement au niveau « trouvable ».
- Boîte de demandes : preuve `s_boite` à temps constant ; dépôt sans dire si la boîte existe ; taille fixe
  16 384 ; demandes retirées des sauvegardes (`sauvegarder.sh:194-203`) et effacées à 30 jours.
- Certificat de la clé de demandes vérifié comme `verify_strict` (petits ordres refusés).
- Entrée signée : pseudo du compte vérifié dans la même transaction.

**Moteur** (`engine/salon/src/`)
- Séparation des clés : `k_trame`, `k_point`, `ecriture`, clé de lecture par HKDF à étiquettes distinctes ;
  `S_conv` par exportateur MLS à étiquette propre ; secrets dans `Zeroizing`.
- `SHC4` et `SHP1` : XChaCha20-Poly1305 à nonce aléatoire de 24 octets (getrandom, donc
  `crypto.getRandomValues` dans le navigateur) ; données authentifiées avec la boîte (et l'époque pour le point) :
  une trame ne passe pas d'une boîte à l'autre ; bourrage vérifié à zéro ; une seule erreur à l'ouverture.
- Recollage : rangs consécutifs, même identifiant, forme unique ; rejeu et rang ancien ignorés.
- MLS : suite 0x004E seule (KeyPackage, Welcome, point) ; `PURE_CIPHERTEXT` ; seul un commit externe passe en
  clair ; aucune proposition acceptée ; feuille de l'autre toujours certifiée par l'`IK` attendue ; commit externe
  limité au retrait d'une feuille qui n'est pas la nôtre ; Welcome à deux membres exactement, sans extension.
- Invariant « gardé avant envoyé » : aucun chiffré ne part avant l'écriture de l'état qui l'a produit ; une
  écriture ratée relit l'état d'avant sans que rien soit parti : pas de nonce MLS réutilisé à l'extérieur.
- Demande : HPKE de la suite 0x004E, taille fixe ; rien n'est affiché avant la double vérification (entrée signée
  et Welcome certifié par la même `IK`) ; preuve QR comparée à temps constant ; empreinte contre le rejeu.

**Site** (`web/src/messagerie/`, `contacts/`, `account/persist.ts`, `storage/idb.ts`)
- État de l'appareil chiffré AES-256-GCM par une clé non extractible, IV aléatoire, données authentifiées par
  clé d'enregistrement ; écriture conditionnelle à la version ; un seul onglet (Web Locks) ; état d'un autre compte
  effacé ; tout effacé par « Se déconnecter » et à la réception d'un 401.
- `S_conv`, identité et clairs jamais journalisés ; copies en octets remises à zéro après usage.
- Routes des boîtes et des demandes sans en-tête de session ; requêtes seulement dans `api.ts`, WebSocket
  seulement dans `transport.ts` (`source-rules.test.ts`).
- Émetteur des jetons épinglé à l'hôte du site.

**Exploitation** : `deploy/sauvegarder.sh` (clés de jetons et demandes retirées des copies, `VACUUM`,
`secure_delete`), `deploy/integrite.sh:329` (version de `messagerie.db` contrôlée), `deploy/bases.sh` (copie
de retour sans `messagerie.db`, voulu).

**Règles du projet** : aucune adresse IP sur disque ; aucune crypto maison (RustCrypto, OpenMLS épinglé,
circl) ; la base `shhdrop-compte` porte l'état de la messagerie comme la règle le dit depuis le 15 décembre ;
formats (`SHC4`, `SHP1`, QR `shg1:`, demande, coffre) utilisables tels quels par les apps, sauf B4.
