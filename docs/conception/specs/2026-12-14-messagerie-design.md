# Messagerie Shhgone : conception (14 décembre 2026)

Statut : **validée par le propriétaire le 14 décembre 2026** (décisions : `docs/suivi/2026-12-14-liste-a-faire.md` §5).
Les décisions détaillées de ce §5 (site vitrine, envoi par lien dans l'app, paiement sans cryptomonnaie, onglets,
fonctions, limites) priment sur ce document en cas d'écart ; elles y seront reportées section par section au fil du plan. Remplace, pour les comptes, le modèle « salon par lien et mot
de passe ». Sources : `docs/suivi/2026-12-14-bilan-et-tournant.md`, `docs/suivi/2026-12-14-etat-des-lieux-messagerie.md`
(noté « EDL » ci-dessous, avec ses références de code), `docs/recherche/Messagerie privée concurrents et attentes.md`.

**Mis à jour le 17 décembre 2026** (lot de corrections du 16 décembre, plan
`docs/superpowers/plans/2026-12-16-lot-corrections-messagerie.md`, et décisions du propriétaire des 15 et 16 décembre) :
§5 (clé d'appareil, écart du code), §6, §7, §8, §9, §9 bis, §11. Une décision de conception pas encore codée est
écrite comme telle.

**Décisions du 22 au 24 décembre 2026** (identités, blocage, message protégé, appels à plusieurs, voix, aspect) :
`2026-12-24-messagerie-decisions-design.md`, qui prime sur ce document en cas d'écart ; pas encore codées.

## 1. Intention

Faire de Shhgone une vraie messagerie, sans numéro de téléphone : on s'ajoute par pseudo, QR code ou lien, on
discute à deux ou en groupe dans des conversations qui durent, et ce sont les **messages** qui s'effacent.
« Comme Signal au minimum, en mieux » : même niveau de chiffrement, mais **le serveur ne connaît ni les comptes
derrière une conversation, ni qui parle à qui**, et les messages sont éphémères par défaut.

Interface (demande du 14 décembre) : plus belle et mieux pensée que les concurrentes, dans les règles d'interface
du projet (calme, peu d'écrans, une information à un seul endroit) ; maquettes validées avant d'être codées.

Le site sert de banc d'essai (décision du 14 décembre : « on teste tout sur la version web ») ; la cible
réelle, ce sont les apps iOS et Android (moteur Rust commun, interface Flutter, D42-20). Le site n'a pas besoin
d'être soigné au-delà de ce qu'il faut pour essayer.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Recherche par pseudo exact (obligatoire, décision du 14 décembre), QR code, lien d'invitation ; pas de NFC (décision du 14 décembre).
- Conversations à deux et en groupe (200 membres au plus), durables ; messages effacés selon un minuteur.
- Le serveur ne sait pas quels comptes sont dans une conversation, ni qui écrit à qui.
- Fichiers jusqu'à 5 Go ; appels audio et vidéo gratuits (à deux ; groupe jusqu'à 8).
- Bloquer et signaler (exigé par Apple, règle 1.2).
- Changer de téléphone sans perdre ses contacts ni ses conversations (l'historique, lui, ne suit pas en v1).

**Non-objectifs (pour cette version)**
- Plusieurs appareils en même temps (téléphone + ordinateur) : plus tard, l'identité est prévue pour.
- Transfert de l'historique d'un téléphone à l'autre, sauvegarde chiffrée de l'historique : plus tard.
- Cacher l'adresse IP au serveur (Tor, relais mélangeurs) : limite écrite honnêtement (§11).
- Soigner l'interface du site.

**Anti-objectifs (échec même si « ça marche »)**
- Le serveur peut dresser la carte « qui parle à qui » entre comptes.
- Un numéro de téléphone, un carnet d'adresses envoyé au serveur, de la publicité, des mesures d'audience.
- Un inconnu peut écrire à quelqu'un sans que sa demande ait été acceptée.
- Une fonction qui affaiblit le chiffrement de bout en bout (IA ou traduction côté serveur, sauvegarde en clair).

## 3. Contraintes

- Règles du projet (`docs/regles-projet.md`) : aucune crypto maison ; OpenMLS épinglé sur RustCrypto, suite
  0x0011 (0x004E avant le 24 décembre 2026 ; revue `docs/conception/revues/2026-12-24-revue-openmls-0-10.md`) ; le serveur ne reçoit jamais de contenu, nom, clé ou mot de passe en clair ; aucune IP sur disque ;
  aucune ressource tierce sur le site ; tout format utilisable tel quel par les apps (vecteurs communs) ; test
  bloquant « le serveur ne voit rien ».
- Pas d'utilisateurs publics (EDL §0) : les formats peuvent changer sans migration lourde.
- Un compte = un téléphone à la fois (`sessionsMax = 1`, 13 décembre).
- Apple : achat intégré pour débloquer des fonctions dans l'app (3.1.1) ; bloquer, signaler, contact (1.2) ;
  suppression du compte dans l'app.

## 4. Approches envisagées

| | Principe | Pour | Contre |
|---|---|---|---|
| A. Comme Signal | une boîte par compte ; l'expéditeur est caché (« sealed sender ») | simple, éprouvé | le serveur voit qui reçoit, quand, et combien ; il relie toutes les conversations d'un compte |
| B. Comme SimpleX | aucun identifiant de compte côté transport ; une paire de boîtes anonymes par conversation | le serveur ne relie rien à un compte | pas de recherche par pseudo (QR ou lien seulement) |
| **C. Mélange (choisi)** | le pseudo ne sert qu'à **déposer une demande de contact** ; chaque conversation vit dans **sa propre boîte anonyme** | recherche par pseudo + transport anonyme | le serveur sait qu'un compte a reçu une demande (pas de qui) ; voir §11 |

Choix du propriétaire (14 décembre) : **C**, la recherche par pseudo est nécessaire.

## 5. Identité

- **Clé d'identité du compte** (nouvelle) : paire Ed25519 tirée sur l'appareil à l'inscription, gardée dans le
  coffre privé `SHH-ACCT1` (donc récupérable par passkey ou clé de récupération). Sa clé publique `IK` est
  l'identité du compte pour les contacts. Le serveur ne garde `IK` que dans l'annuaire (§6), jamais reliée à
  une conversation.
- **Clé de l'appareil** : paire Ed25519 tirée sur l'appareil, signée par la clé d'identité (certificat
  `IK → clé d'appareil`, avec date : le jour du serveur, lu dans l'en-tête `Date` de sa réponse, en jours depuis le
  1er janvier 1970 UTC, jamais l'horloge de l'appareil). C'est la clé de signature MLS ; la credential MLS contient `IK`, la clé
  d'appareil et le certificat. Remplace la credential « siège ‖ nonce » donnée par le serveur (EDL §1.1, bloquant).
  **Écart du code, connu** (audit du 15 décembre, M1 ; reporté au changement de téléphone, §14 point 4) :
  aujourd'hui, la clé d'appareil est rangée dans le coffre privé et reprise par tout nouvel appareil du compte
  (`web/src/contacts/contacts.ts`). Limite écrite au §11.
- **Adhésion jugée par les membres, plus par le serveur** : un membre n'est accepté que si sa credential est
  valide (certificat signé par une `IK` connue ou présentée dans la demande). Le serveur ne numérote plus de
  sièges ; `politique.rs` ne s'appuie plus sur ses annonces.
- **Code de sécurité** par paire de comptes : empreinte des deux `IK` (triées), affichée en chiffres et en QR ;
  « vérifié » quand on a scanné le QR de l'autre en personne. Changement d'`IK` d'un contact (nouveau compte) :
  avertissement dans la conversation.
- **Changement de téléphone** : la nouvelle passkey ouvre le coffre, donc la clé d'identité ; le nouvel
  appareil tire une nouvelle clé d'appareil, la certifie, et **rejoint chaque conversation** par commit externe
  (mécanisme « entrée libre » v4 déjà codé, `groupe.rs` l. 2660-2711) en remplaçant son ancienne feuille. Les
  autres voient « X a changé de téléphone ». L'historique ne suit pas (dit à l'écran).

**Secret de conversation** (réponse à la relecture, choix du concepteur) : en plus de l'état MLS, chaque
conversation a un secret `S_conv` de 32 octets, tiré par celui qui la crée et transmis dans le Welcome (chiffré
par MLS). Il sert hors époque : identifiant de la boîte, clé de la trame qui porte un commit externe, clé de la
description scellée (point de reprise), jeton d'écriture (§7). Il est rangé dans le coffre privé avec la liste des
conversations (ce qui permet de revenir après un changement de téléphone). **Il change à chaque retrait d'un
membre** : le Commit de retrait porte, chiffré par MLS, le nouveau `S_conv` ; la boîte change avec lui. Un membre
retiré ou bloqué garde l'ancien secret, qui n'ouvre plus rien.

**Commit externe accepté** seulement si la credential présente une `IK` qui figure dans la liste des membres du
groupe (extension du contexte de groupe, chiffrée par MLS) : on peut revenir (nouveau téléphone, absence plus
longue que la rétention des trames, 7 jours depuis le 16 décembre : la feuille n'est jamais retirée pour absence), on ne peut pas entrer si l'on n'y était pas.

## 6. Annuaire et contacts

**Annuaire** (serveur) : pour chaque compte « trouvable » (réglage, **oui par défaut**, décision du 14 décembre),
une entrée sous `p_exact`, l'empreinte à clé du pseudo sans sa casse (unique, D42-183) : `IK`, l'identifiant de sa **boîte de demandes** et des
KeyPackages MLS publiés d'avance (au moins un « de dernier recours » réutilisable). Un KeyPackage ordinaire donné
n'est jamais redonné, même si l'appareil republie son lot tel quel (état écrit avant la fin de la publication,
puis relu) : le serveur garde son empreinte (SHA-256, `kp_pris`) tant que le lot reposé le contient, et l'écarte
sans erreur (20 décembre, revue Privixa).

**Deux noms** (décision du propriétaire, 22 décembre 2026)
- **Nom de compte** : le pseudo choisi à la création, unique, avec ses règles actuelles de changement. C'est le seul
  qu'on cherche ; il s'écrit « @nom » à l'écran.
- **Nom affiché** : libre (prénom, nom professionnel…), pas unique, changé quand on veut. Il voyage chiffré vers les
  contacts seulement : le serveur ne le voit pas et ne peut pas le chercher. Sans choix, c'est le nom de compte.
- Risque (moyen, usurpation) : n'importe qui peut afficher « Lina ». Donc le nom de compte reste toujours visible sous
  le nom affiché dans une demande de contact, la liste des contacts et la fiche, et un changement de nom affiché laisse
  une ligne dans la conversation.

**Recherche par pseudo exact**
- Requêtes **sans session de compte**. Un jeton anonyme de recherche (jetons aveugles déjà dans le projet) ouvre
  une **fenêtre de recherche** de 2 min (`POST /api/directory/window` : identifiant tiré au hasard, gardé en
  mémoire, rien sur disque, `server/internal/annuaire/fenetre.go`). Dans une fenêtre : 60 suggestions et
  10 recherches exactes au plus. Une recherche complète (toute la frappe, suggestions
  comprises) coûte donc un seul jeton. Fenêtre expirée : la frappe suivante en ouvre une autre, sans erreur. En
  plus, 1 000 requêtes sans session par heure et par connexion, 10 000 par /48 ou par IPv4 (3 000 avant le 22 décembre 2026 ;
  texte corrigé le 24 décembre 2026, D42-120 ; clés HMAC du jour).
- Réponse identique en forme, taille et temps pour « absent » et « non trouvable » : une personne qui a coupé
  « me trouver par mon pseudo » est **introuvable par la recherche** (décision du 14 décembre) ; elle reste
  joignable par son QR code ou un lien d'invitation qu'elle donne elle-même.
- Le serveur voit le pseudo cherché, pas quel compte cherche (limite honnête §11 : il voit l'adresse IP).
- **Jetons anonymes** (recherche, dépôt de demande, fichiers) : délivrés par lots à un compte connecté (session),
  par signature aveugle (déjà dans le projet) : le serveur sait combien un compte en a pris, jamais lequel est
  dépensé où (limite : §11, jetons pris juste avant d'être dépensés, clés non épinglées). Par compte et par jour
  de Paris : **100 jetons de recherche** (100 recherches complètes) et **150 jetons de demande** (lot du
  16 décembre, décision 17 ; `server/internal/limits/compte.go`). La création de comptes reste limitée
  (anti-multicomptes : 10 comptes par jour et par connexion en IPv6, 100 pour une adresse IPv4, qui n'a que le
  plafond du bloc, D42-120, correction du 24 décembre 2026 ; comptés à la création).

**Demande de contact**
1. A trouve B (pseudo, QR ou lien) et obtient `IK_B` et la boîte de demandes de B. Le KeyPackage de B n'est
   plus dans la fiche de recherche : il est pris au moment d'envoyer, contre un jeton de demande
   (`POST /api/requests/{boite}/key`), pour qu'une recherche ne vide pas les KeyPackages de B (lot du
   16 décembre, décision 16). La fiche lue par un QR le porte encore.
2. A crée la conversation MLS à deux (groupe avec B), et dépose dans la boîte de demandes de B, chiffré pour B
   (HPKE sur la clé de demandes de B, plus bas) : le Welcome, l'`IK_A`, le profil de A (pseudo, photo en petit, D42-253).
   La demande scellée est **liée à la boîte de B** (identifiant de 16 octets en AAD HPKE, revue Privixa du
   20 décembre) : un compte M qui republie sous son pseudo l'`IK`, la clé de demandes et le certificat de B
   (rejouables) reçoit les demandes scellées pour B, mais ne peut pas les recopier dans la boîte de B, où elles
   ne s'ouvrent plus ; B ne parle donc jamais à quelqu'un qui croit parler à M. Depuis le 1er janvier 2027 (D42-278),
   M ne peut plus publier cette copie : le certificat porte la boîte de B.
   Dépôt **sans session**, contre un jeton anonyme de demande (anti-spam). Une demande dépense 3 jetons de
   demande (KeyPackage, boîte, dépôt) : **50 demandes par jour**, QR compris (décision du propriétaire du
   15 décembre).
   La demande joint l'**entrée d'annuaire de A signée par le serveur** (pseudo ↔ `IK_A`, avec date) : B vérifie
   le pseudo sans nouvelle recherche (qui dirait au serveur que B s'intéresse à A). Un compte non trouvable joint
   une entrée signée obtenue à l'inscription ; sans entrée valide, le pseudo s'affiche « non vérifié ».
3. B voit « A veut discuter avec toi » : Accepter, Refuser (silencieux), Bloquer, Signaler. Tant que B n'a pas
   accepté, A ne peut rien envoyer d'autre (décision du 14 décembre).
4. QR en personne : l'invitation contient aussi un secret à usage unique ; le contact est accepté des
   deux côtés et marqué « vérifié ». **Le QR change dès qu'il a servi** (décision du propriétaire, 29 décembre 2026, D42-214) : à la relève
   d'une demande qui prouve l'avoir scanné, avant qu'elle ne soit montrée, qu'elle soit ensuite acceptée ou refusée ; deux scans du même :
   un seul est « vérifié » (`Ecriture::Scan`, champ `scannes` du coffre). L'écran du QR relève les demandes tant qu'il est ouvert.
   **La photo d'un ancien QR n'ouvre rien** (décision du propriétaire, 29 décembre 2026) : chaque affichage tire un secret neuf
   (`Evenement::AfficherQr`), dont l'app dépose le jeton, `HMAC-SHA-256(secret, « shhgone/v1/qr-affiche »)`, par
   `POST /api/requests/{boite}/qr` (preuve `s_boite`). Le serveur garde le dernier par boîte, et celui d'avant s'il n'a pas servi (`garde`), deux minutes chacun, en mémoire seulement, et
   n'apprend jamais le secret. `requests/{boite}/key` exige ce jeton, ou le nom d'un compte trouvable : une app modifiée n'obtient
   rien de plus. L'app en affiche un neuf chaque minute et après chaque demande reçue (D42-264). *Limites* : pendant qu'il est affiché,
   une photo du QR marche encore ; une demande reçue plus de dix QR après le sien, ou après fermeture de l'app, arrive sans « vérifié » ; qui a scanné à temps
   garde de quoi envoyer cette seule demande plus tard.
5. Lien d'invitation, pour quelqu'un qui n'est pas là (D42-264) : 24 h, une seule personne, jamais « vérifié ». Jeton `HMAC-SHA-256(secret, « shhgone/v1/lien »)` posé par
   `POST /api/requests/{boite}/link` (preuve `s_boite`), gardé en base par son empreinte SHA-256 et effacé dans la transaction qui donne le KeyPackage. Limites : DEC D42-264.
- **Clé de demandes tournante** (acceptée le 22 décembre, codée le 24 décembre 2026 ; `engine/salon/src/demande.rs`,
  vecteurs `engine/vectors/demande-v3.json`). La demande est scellée (HPKE) pour la **clé de demandes** de B, publiée
  dans son entrée d'annuaire. Cette clé n'est plus tirée de la graine d'identité : elle est tirée au hasard sur
  l'appareil et **remplacée chaque semaine** (7 jours), à l'ouverture de l'app, au moment où l'entrée est réécrite.
  `IK` signe la clé, **son jour de création** et, depuis le 1er janvier 2027 (D42-278, étiquette `v4`), **la boîte de l'entrée** ; qui écrit à B vérifie la signature, puis l'âge de la clé à
  l'heure du serveur (§8 ; avant le 30 décembre 2026 : à l'horloge de l'appareil) :
  **30 jours** au plus, 1 jour d'écart toléré, sinon rien n'est scellé (`cle_demandes_perimee`).
  Les clés privées (courante et anciennes) vivent dans le coffre privé, donc suivent le compte d'un appareil à
  l'autre ; une ancienne est gardée **31 jours** après la publication de sa remplaçante (une demande vit 30 jours),
  puis effacée. La clé neuve est gardée au coffre avant d'être publiée.
  Le serveur refuse à l'écriture une clé de plus de 8 jours ou datée de plus d'un jour dans l'avenir
  (`400 cle_perimee`) et ne sert plus une clé de plus de 31 jours (recherche et clé par boîte : « absent », aucun
  KeyPackage pris). Il garde le **jour de la clé**, rien de plus : la colonne du jour de la dernière écriture de
  l'entrée, jamais lue, est remplacée par celui-ci (`comptes.db` version 17 ; les entrées de l'ancien format sont
  effacées à la migration et republiées par les appareils ; comptes, passkeys, coffres et pseudos gardés).
  Les anciens formats (certificat sans jour ou sans boîte, étiquettes `v2` et `v3`) sont refusés.
  **Limites, dites honnêtement** :
  - une clé de demandes volée (appareil ou coffre compromis) ouvre encore les demandes scellées pour elle : celles
    déjà déposées, et celles que des expéditeurs lui scelleraient tant qu'elle est acceptée, soit **31 jours au
    plus** après sa création, si le serveur (ou qui le tient) la leur sert à la place de la neuve. Avant, la clé ne
    changeait jamais ; le voleur lit aussi le reste du coffre, cette protection ne vaut qu'après qu'il n'y a plus accès ;
  - la rotation se fait quand l'app s'ouvre : une personne absente plus de 31 jours n'est plus joignable par une
    nouvelle demande (pseudo ou QR) jusqu'à sa prochaine ouverture, qui publie une clé neuve. Les suggestions
    peuvent encore montrer son pseudo ;
  - l'heure est celle du serveur (D42-218), qui sert aussi la clé : un serveur malveillant qui ment sur l'heure dès
    l'ouverture de l'app peut faire accepter une clé plus vieille que 31 jours. Cela ne lui sert que s'il a aussi volé
    cette clé (elle quitte le coffre 31 jours après son remplacement) ;
  - le jour de la clé dit au serveur, à la semaine près, qu'un appareil du compte a ouvert l'app (il le sait déjà
    par la session).
- **Lien d'invitation** (pour faire venir un groupe, décision du 14 décembre) : lien `#…` à usage limité et
  qui expire. Comme Telegram (décision du 14 décembre) : sans l'app, la page du lien renvoie au store du
  téléphone pour créer son compte dans l'app (pas d'inscription sur le site) ; avant le bouton du store, la page
  montre qui invite et le nom du groupe (aperçu, décision du 14 décembre après signalement). Aucun outil tiers : l'invitation ne
  traverse pas l'installation ; la page affiche un code court à saisir au premier lancement (ou on rouvre le lien).
- **Liste des contacts et des blocages** : dans le coffre privé, jamais sur le
  serveur en clair. **Limite** (mesurée le 30 décembre 2026) : 256 Kio au plus, soit environ 940 contacts avec leur conversation, toutes
  identités comprises, moins avec des boucliers et des blocages. Plein, l'ajout est refusé et dit (`CoffrePlein`, ou `TropGrand`) ; en effacer
  un refait de la place.
- **Moteur des apps : demandes reçues** (25 décembre 2026, `engine/messagerie/src/contacts/demandes.rs` ; le
  site garde son comportement). Mêmes règles que le site, avec ces écarts :
  - une décision à la fois pour tout le compte (le site n'en bloque qu'une par demande) ; les suivantes
    attendent leur tour ;
  - le jour du serveur retenu est le plus grand vu (le site prend le dernier lu) : un serveur qui recule sa
    date ne rajeunit pas une demande ;
  - accusé de relève perdu après une décision gardée (coffre et appareil écrits) : la décision est rendue
    réussie, sans erreur (le site rend l'erreur) ; le dépôt resté au serveur est jeté à la relève suivante
    (empreinte déjà vue) ;
  - aucune demande ne s'accepte toute seule, même croisée ou après un refus (D42-252) ;
  - à chaque décision (accepter, refuser, bloquer), la clé du KeyPackage de la demande tranchée quitte
    l'identité gardée sur l'appareil, même si d'autres demandes attendent (le site la garde jusqu'à la
    dernière décision) : le Welcome de la demande est rejoué sur une copie de l'identité gardée, ce qui
    consomme cette clé et aucune autre ; les clés des demandes encore en attente y restent, pour les
    rouvrir après un arrêt de l'app. Le KeyPackage de dernier recours garde sa clé, comme partout.

  Limites qui restent, comme sur le site :
  - conversation qui ne s'enregistre pas après une acceptation gardée : l'erreur est rendue, le contact est au
    coffre sans conversation sur cet appareil ; elle revient par le point de reprise à l'ouverture suivante si
    l'autre en a posé un, sinon par une nouvelle demande ;
  - les demandes laissées au serveur (Welcome refusé) et les empreintes vues pendant une relève ne vivent
    qu'en mémoire : après un arrêt, elles sont jugées de nouveau.
- **Moteur des apps : coffre privé** (25 décembre 2026, `engine/messagerie/src/contacts.rs` et
  `src/coffres/ecriture.rs` ; le site garde son comportement). Le moteur lit et écrit lui-même le coffre privé :
  l'app ne fait que le réseau et le chiffrement (clé du coffre au trousseau du système). Comme sur le site :
  écriture au numéro connu plus un, coffre relu et modification rejouée sur un conflit (3 envois au plus),
  numéro plus petit que le plus grand vu refusé, plus grand numéro retenu sur l'appareil, coffre relu avant
  chaque demande envoyée. Depuis le 30 décembre 2026, l'app garde aussi, avec ce numéro, le dernier coffre
  scellé : si le serveur revient en arrière (`comptes.db` restaurée), elle le remet au-dessus de ce numéro, pour
  le coffre privé comme pour celui de profil. La copie plus ancienne n'est jamais lue. Le serveur accepte donc un
  numéro plus grand que le sien, pas seulement le suivant ; une app modifiée n'y gagne que de gêner son compte. Le moteur relit aussi le coffre au retour au premier plan et avant chaque relève
  (décision du propriétaire, 25 décembre 2026) ; une relève dont le coffre ne se lit pas échoue sans lire la
  boîte de demandes. En plus du site :
  - bloquer un contact écrit le coffre : l'autre aux bloqués, contact et `S_conv` retirés (D42-143) ; ce que
    la page « Personnes bloquées » montre (nom de compte, nom affiché, jour) est écrit dans `bloques_infos`,
    champ facultatif que le site relit et réécrit sans le perdre, et retiré au déblocage ;
  - être bloqué (boîte fermée ou purgée) ajoute l'autre à `bloque_par` (« Tu as été bloqué », D42-144) et
    retire le `S_conv` ; le contact reste, sous la mention ;
  - débloquer (D42-146) retire le compte des bloqués, rien ne revient ; quitter la discussion d'un compte
    qui nous a bloqués (D42-144) retire sa mention et le contact ; tant que la mention est là, aucune demande
    ne part vers ce compte ; aucune non plus vers un compte qu'on a bloqué (à débloquer d'abord) ; la demande
    reçue d'un compte qui nous a bloqués est montrée comme une première, et l'accepter efface la mention et
    remplace l'ancien contact (décisions du propriétaire, 25 décembre 2026) ;
  - une conversation ne se fait que par une demande envoyée ou acceptée : l'app ne peut pas en créer ni en
    rejoindre une elle-même ;
  - l'app apprend pourquoi une lecture ou une écriture a raté : hors ligne (à réessayer), session expirée (se
    reconnecter), autre ;
  - un contact accepté sur un autre appareil est vu à la relecture qui précède une demande : elle est refusée
    avant toute dépense.

  Limites qui restent :
  - le coffre ne s'écrit qu'en ligne : hors ligne, une inscription, une décision et l'acceptation vue chez
    celui qui a demandé échouent et sont à refaire, sans file d'attente (décision du propriétaire, 25 décembre
    2026) ; la mention « bloqué » et le coffre d'un blocage sont rejoués au retour du réseau, au retour au
    premier plan et à l'ouverture suivante (le blocage lui-même, gardé sur l'appareil, ferme la boîte dès que
    le réseau revient) ;
  - aucun signal ne dit à un appareil que le coffre a changé sur un autre : il le voit au retour au premier
    plan, à une relève, à une demande envoyée ou à son écriture suivante (conflit) ; une demande déjà montrée,
    tranchée entre-temps sur l'autre appareil, reste montrée jusqu'à l'ouverture suivante ;
  - les listes hors messagerie du coffre (salons, reçus, rejoints, envois, pass) sont gardées telles quelles ;
    le moteur n'a pas encore d'événement pour les modifier ;
  - un champ inconnu à la racine du coffre (version future) est gardé et réécrit en dernier, comme sur le site ;
  - `bloques_infos` : pas d'entrée pour un compte bloqué depuis le site ; nom affiché vide pour une demande
    bloquée, ou si l'app s'est arrêtée entre le blocage et l'écriture du coffre ; noms du jour du blocage.
- **Moteur des apps : coffre de profil** (25 décembre 2026, `engine/messagerie/src/profil.rs`). Photo,
  langue, thème et verrou d'ouverture s'écrivent par des changements nommés, chacun sur son champ, rejoués
  après un conflit comme pour le coffre privé. Le changement de pseudo n'y est pas : à concevoir (validation
  par le serveur, puis coffre de profil et entrée d'annuaire).
- **Moteur des apps : machine de tête** (25 décembre 2026, `engine/messagerie/src/app.rs`). Les apps appellent
  une seule machine, qui ouvre le compte dans l'ordre (coffre de profil, coffre privé, inscription à l'annuaire,
  conversations, appels) : le pseudo vient du coffre de profil, le niveau et le code du coffre privé
  (« trouvable » pour un compte qui n'a encore rien choisi), l'inscription est refaite à chaque ouverture, comme
  le site à chaque chargement. « Se déconnecter » : le moteur lâche tout ce qu'il tient ; ce qui est gardé sur
  l'appareil (enregistrements, réserve de jetons, numéros des coffres, copie du verrou) est effacé par l'app,
  ce que le moteur ne peut pas vérifier. Limites : `engine/messagerie/README.md`, « Sixième tranche, part 2 ».
- Pseudo libéré (compte supprimé, effacé après 13 mois sans usage, ou pseudo changé) : repris au plus tôt 30 jours
  après (anti-usurpation), sosies compris, par personne, pas même son ancien titulaire (il suffit d'attendre ; pas de
  lien gardé entre le compte et son ancien pseudo). Pas après un bannissement (D42-61 : le pseudo exact reste pris,
  les sosies sont libres). Codé le 20 décembre (`comptes.db` schéma 13, table `pseudos_liberes`).

## 7. Transport : boîtes anonymes

Mis à jour le 17 décembre 2026 : étape 2 (plan `docs/superpowers/plans/2026-12-15-messagerie-etape2-transport.md`) et
lot de corrections du 16 décembre.

- Chaque conversation a **une boîte** sur le serveur, tirée de `S_conv` (§5) : `ecriture` = HKDF(`S_conv`),
  `v` = SHA-256(« shhgone/v1/boite/verif » ‖ `ecriture`), boîte = SHA-256(« shhgone/v1/boite/id » ‖ `v`), 16
  premiers octets (vecteurs `engine/vectors/transport-v1.json`). Le serveur ne garde que la boîte et `v` ; il ne
  sait pas à quels comptes elle appartient.
- **Dépôt** : trame `SHC4` (§8) de 512, 1 024, 2 048 ou 4 140 octets, palier dit par les bits 1-2 de ses drapeaux
  (décision du propriétaire du 29 décembre 2026 ; 4 140 octets toujours avant), 1 à 16 trames d'un bloc (un Commit découpé) ; le
  serveur donne un rang `seq` par boîte (ordre des Commits, « le premier gagne », comme aujourd'hui).
- **Écriture** : seul qui connaît `S_conv` dépose (jeton d'écriture `ecriture`, vérifié par le serveur contre
  `v`) ; un inconnu qui devine l'identifiant ne peut rien déposer.
- **Lecteurs pseudonymes** : le serveur garde, par boîte, l'empreinte du jeton de lecture de chaque membre et son
  curseur (dernier rang acquitté), jamais un compte. La liste est posée à la création de la boîte et **remplacée
  d'un bloc** par l'auteur de chaque Commit d'ajout ou de retrait (même requête, avec le jeton d'écriture) ; un
  faux lecteur ne peut donc être inscrit que par un membre. Le jeton de lecture d'un membre est tiré de `S_conv` et
  de la clé de sa feuille (`transport-v1.json`) : tout membre peut le calculer, donc acquitter à sa place (plan de
  l'étape 2, décision 4). Pour un groupe, chacun a un jeton à lui et les administrateurs seuls changent la liste
  (D42-276, `2026-12-31-boites-de-groupe-design.md`). 200 lecteurs au plus. Une trame relevée par tous est effacée.
- **Une seule connexion anonyme par appareil** : le WebSocket des boîtes (`GET /api/boxes/ws`), sans session de
  compte ni accueil ; ouverte et gardée par un laissez-passer anonyme d'une heure au plus (D42-228, D42-247,
  `2026-12-31-laissez-passer-design.md`). Toute opération qui nomme une boîte passe par lui : abonnement (1 024 boîtes au plus par
  connexion), dépôt, accusé de lecture, trame volatile, création, pose et lecture du point de reprise, identifiants du relais d'appel (protocole :
  `server/internal/boites/protocole.go`, octets d'exemple `engine/vectors/boites-ws-v1.json`, rejoués en Go et en
  TypeScript, pour les apps). Il passe par sa propre connexion HTTP/1.1, jamais multiplexé sur la connexion
  HTTP/2 ou HTTP/3 de la session (§11). 500 connexions anonymes par /64, 1 500 voulues par /48 (1 250 par la part
  équitable), 10 000 en tout, à part des places des salons ; `Origin` absente acceptée (apps), présente et
  différente refusée. Remplace « un WebSocket par salon et par siège » (EDL §2.4). Limite honnête §11.
  **Base perdue** (30 décembre 2026) : `messagerie.db` n'est jamais sauvegardée. Elle porte un identifiant de 16 octets
  tiré à sa création, dit à chaque connexion avant tout le reste (`0x89`), le même pour tous et jamais renvoyé par
  l'app : il ne permet de suivre personne. Quand il a changé, « boîte inconnue » ne veut plus dire « conversation
  finie » : l'app garde tout, recrée la boîte avec les mêmes jetons, redépose son point de reprise et ses messages des
  deux dernières époques. Un serveur qui ment sur l'identifiant ne fait que faire relire, redéposer et dépenser des
  jetons. Limites : `engine/messagerie/README.md`, « Base du serveur perdue ».
  Reconnexion (20 décembre, revue Privixa) : délai tiré entre la moitié et le tout de 1 s doublée jusqu'à 60 s
  (après un redémarrage du serveur, les appareils ne reviennent pas tous ensemble) ; réseau revenu (`online`) ou
  page revenue au premier plan après 30 s : connexion ouverte aussitôt, ou renouvelée (une mise en veille ou un
  changement de réseau peut la laisser morte). Limite : une connexion morte au premier plan, sans changement de
  réseau, n'est vue qu'à sa fermeture par le système (le serveur ne ping qu'au niveau WebSocket, invisible pour la
  page ; un ping applicatif changerait le protocole, écarté).
  Plafond de 1 024 (24 décembre 2026) : le serveur compte chaque abonnement d'une connexion, même d'une boîte que
  l'appareil ne suit plus (il n'y a pas de désabonnement), ferme en 4007 au-delà et en 4003 si une boîte est
  abonnée deux fois. Le moteur des apps (`engine/messagerie`) ne provoque ni l'un ni l'autre : boîte déjà abonnée
  sur la connexion, ou plafond atteint alors que l'appareil suit 1 024 boîtes au plus, il renouvelle la connexion
  (fermée, rouverte aussitôt, boîtes suivies réabonnées depuis leur curseur). Limite : un appareil ne suit que
  1 024 boîtes à la fois ; les suivantes ne sont pas reçues et sont signalées (« trop de boîtes »), jusqu'à ce
  que d'autres soient quittées. Le site, plus modifié, garde l'ancien comportement (fermeture 4003 puis
  reconnexion après une boîte quittée puis reprise sur la même connexion). Une boîte dont la réception échoue
  trois fois de suite est suspendue ; le moteur lève la suspension au retour de l'app au premier plan (le site :
  au prochain lancement).
- **Annuaire** : en HTTP, sans session (fenêtre, recherche, suggestions, KeyPackage, dépôt de demande ; §6). Le
  plan du lot du 16 décembre prévoyait un second WebSocket anonyme pour l'annuaire (décision 13) : retiré par le
  tri « juste milieu » du 16 décembre, car son seul gain (ne pas partager la connexion HTTP/2 de la session) est
  annulé par les tickets TLS gardés (§11). Ces requêtes partent sans en-tête de session, mais peuvent passer par
  la même connexion HTTP/2 que la session.
- **Boîte de demandes** : relevée **sans session**, par la preuve `s_boite` (le secret de la boîte, que le serveur
  ne garde pas ; il garde la boîte qui en est tirée), par curseur (32 demandes par lot, tous les lots lus), et
  jamais par la connexion des conversations ni dans l'inscription aux notifications des conversations ; une
  seconde inscription aux notifications, propre aux demandes. **Décision du propriétaire du 17 décembre** : relève
  sans session gardée, plus discrète (la conception du 14 décembre disait « relevée par une autre connexion, courte,
  ouverte avec la session du compte » ; le code relève sans session depuis l'étape 1, tâche 7). La boîte de demandes désigne déjà
  le compte (annuaire) : la relever sans session n'apprend rien de plus au serveur et ne la relie pas aux
  conversations. Limite restante : la même adresse IP (§11).
- **Présence, « écrit… », accusés de lecture** : seulement à l'intérieur de MLS (chiffrés), jamais lus par le
  serveur. « En ligne », puis « Vu il y a… », puis « Hors ligne » (décision du 22 décembre, remplace
  celle du 14) : désactivable, réciproque, envoyé aux contacts acceptés seulement ; « écrit… » activé mais désactivable ;
  accusés de lecture toujours activés (décision du propriétaire du 19 décembre, D42-117).
- **Rétention** : le serveur garde une trame jusqu'à ce que tous les lecteurs l'aient relevée, **au plus 7 jours
  après son dépôt** (30 jusqu'au 16 décembre ; le minuteur le plus long est désormais 7 jours, §8), purgée à chaque
  changement de jour UTC par lots de 10 000 (`server/internal/boites/purge.go`). Un lecteur dont des trames non
  relevées ont été purgées l'apprend (`0x86` « trou ») et revient par le point de reprise, comme un membre absent
  plus longtemps (commit externe). **Retour borné** : 7 jours d'essais (24 h jusqu'au 30 décembre 2026 ; le point manquant est reposé par l'autre à l'ouverture de son app) depuis le premier échec répondu par le serveur (une coupure réseau ne compte pas), ou 3 réponses « boîte
  inconnue » de suite ; ensuite la conversation est « perdue » (visible), ses envois aussi, et elle n'est plus
  écoutée (lot du 16 décembre, décision 3).
- **Vie d'une boîte** : effacée (lecteurs et point compris) **430 à 437 jours** (un peu plus de 14 mois ; 395 jours avant le 24 décembre, D42-148) après sa dernière ouverture,
  c'est-à-dire le dernier dépôt ou abonnement (un abonnement n'est noté que si le jour gardé a plus de 7 jours : une écriture
  par semaine et par conversation au lieu d'une par jour, et un jour moins précis dans la base ; d'où la marge de 7 jours), pour qu'une conversation gardée
  puisse toujours reprendre ; une boîte jamais utilisée, 30 jours après sa création. Une demande jamais acceptée
  est abandonnée chez l'expéditeur après 29 jours (avant la purge du serveur, comptée au jour UTC).
- **Place sur le disque** : 6 288 trames gardées par boîte (≈ 26 Mo de messages en attente par conversation ;
  4 096, ≈ 16 Mo, jusqu'au 19 décembre, décision du propriétaire) ;
  budget de toute la messagerie : 20 % de `SHH_STORAGE_MAX` (trames et points, comptés au démarrage puis tenus en
  mémoire). Au-delà, refus « pleine » : le message reste « pas encore remis » et repart quand la place revient,
  jamais jeté en silence. **Anti-spam** : 60 messages par minute et par conversation (seau en mémoire par boîte ;
  au-delà, l'envoi attend quelques secondes) et 10 dépôts par seconde par connexion (rafale 30). **Plafond par adresse** (24 décembre 2026) : toutes
  les connexions d'une adresse ensemble, 6 000 demandes par minute par /64 et 60 000 par /48 ou par IPv4, un lot
  d'abonnements comptant pour son nombre de boîtes (compteurs en mémoire sous la clé HMAC du jour) ; au-delà, une
  demande reçoit le refus « à renvoyer plus tard », un acquittement est ignoré (le suivant le couvre) et un
  abonnement ferme la connexion (4006), que l'app rouvre après son attente ; ce qui arrive continue d'être reçu.
  Limite restante : au redémarrage du serveur, une IPv4 partagée qui réabonne plus de 60 000 boîtes dans la minute
  (1 250 appareils à 48 conversations) voit le reste de ses appareils se reconnecter la minute suivante. **Plafond par
  jour** (retiré le 16 décembre, remis le 19 décembre, décision du propriétaire, D42-116) : 256 Mio de trames
  déposées et de points posés par jour de Paris et par connexion, 768 Mio par /48 ou par IPv4, comptés en mémoire sous la clé HMAC du jour,
  jamais une adresse ; au-delà, même refus « pleine » et même renvoi. Le compteur n'est pas libéré quand les
  messages sont lus : il faudrait relier chaque message à l'adresse qui l'a déposé. Limite restante : avec un budget
  de 40 Gio, environ 160 connexions différentes (ou 53 blocs /48) le remplissent encore en un jour ; les messages des autres
  restent alors « pas encore remis » jusqu'à ce que la place revienne (7 jours au plus).
  **Points de reprise** (31 décembre 2026) : seule la place ajoutée compte ; un point qui en remplace un autre ne coûte
  rien. Les morceaux d'un point resté incomplet sont effacés entre 24 et 48 h après le premier. Limite restante : un point
  entier vit autant que sa boîte, et ce budget est commun. Avec 40 Gio, une app modifiée le remplit de points en 160 jours
  depuis une seule connexion (256 Mio par jour, 256 boîtes neuves d'un point de 1 Mio, soit les jetons de deux comptes), en
  54 jours depuis une seule IPv4, ou en un jour depuis 54 IPv4 ; la place ne revient alors qu'à la mort de ces boîtes.
  Une limite plus basse gênerait les grands groupes ; le panneau montre la place prise, et `SHH_STORAGE_MAX` relevé relève ce budget.
- **Trames de contrôle** (Commits) : plus « jusqu'à la fin du salon » (il n'y a plus de fin) ; un **point de
  reprise** (description scellée du groupe, 65 536 octets, « SHP1 » puis l'époque sur 8 octets) est posé par
  l'auteur de chaque Commit et remplace l'historique des Commits ; le serveur lit l'époque dans le point, garde
  le plus haut et refuse une époque au-delà de 2^53. Limite (plan B, groupes) : un membre, qui connaît `S_conv`,
  peut sceller un point d'époque 2^53 et bloquer les points suivants, donc le retour des autres. Le renouvellement
  des clés toutes les heures est gardé, borné aux conversations actives.

## 8. Messages et minuteurs

- **Minuteur par conversation** (réglable par chaque membre pour ses envois ; valeur par défaut de la conversation
  par les deux membres à deux, par les administrateurs dans un groupe) : Dès lu (30 s après lecture),
  **1 h (défaut, décision du 14 décembre)**, 1 jour, 7 jours, **gratuits pour tous** (décision du 14 décembre :
  l'abonnement vend du confort, jamais de la confidentialité). 5 min et 30 jours, ajoutés le 15 décembre, sont
  retirés le 16 décembre (décision du propriétaire) : un message ne vit jamais plus de 7 jours.
- Nouvelle version de trame `SHC4` : règle d'effacement sur 3 bits (EDL §1.3), **scellée** (décision du
  15 décembre : le serveur ne la voit pas, elle ne lui sert à rien) ; codes 1 Dès lu, 3 1 h, 4 1 jour, 5 7 jours ;
  2 (5 min) et 6 (30 jours) sont refusés à l'envoi par le site et encore lus dans un état gardé (format inchangé,
  vecteurs `engine/vectors/shc4-v1.json`). Le serveur efface une trame quand tous les lecteurs l'ont relevée, et
  au plus tard 7 jours après dépôt (§7) ; l'effacement selon le minuteur se fait sur les appareils.
- **L'heure vient du serveur** (décision du propriétaire, 30 décembre 2026, D42-218), partout dans le moteur : minuteurs,
  ordre, heures affichées, copies à renvoyer, sonneries retenues, signatures, jetons et clés du jour. L'horloge murale du
  téléphone n'entre pas dans le moteur : la changer ne change rien.
  - Règle : la plus tardive des dates reçues du serveur (en-tête `Date` de ses réponses HTTP et de l'ouverture du
    WebSocket), plus le temps passé depuis à l'horloge monotone du téléphone, qui compte la veille. Une réponse lente,
    vieille ou rejouée ne recule donc rien. L'heure n'est jamais en avance sur le serveur ; elle retarde du trajet de la
    réponse et d'une seconde au plus (`Date` est à la seconde), un peu
    différemment à chaque lancement de l'app.
  - Sans réseau : le temps monotone continue, les minuteurs finissent à l'heure.
  - App relancée sans réseau, téléphone pas redémarré (30 décembre 2026) : l'app garde, chiffrés, la dernière heure du serveur,
    le compteur du téléphone (veille comprise) et l'identifiant de son démarrage. Le temps écoulé au compteur redonne l'heure
    exacte : les messages gardés se lisent, ceux qui sont échus sont effacés avant tout affichage, les autres à leur heure. Ce
    qu'on écrit attend le réseau. Gardés avec : le pseudo des contacts et le réglage « Vu », que seul le coffre du serveur
    donnait. Rien d'autre ne s'ouvre : ni appel, ni recherche, ni bouclier ; la session et le compte ne sont vérifiés qu'au retour du réseau.
  - Téléphone redémarré sans réseau, compteur qui recule, démarrage inconnu : l'heure exacte est inconnue, donc rien ne s'ouvre ni ne
    s'affiche (`SansHeure`), jamais l'horloge murale à la place. L'effacement continue à une « heure au moins » (dernière heure
    gardée plus le temps compté allumé) : en retard au pire, jamais trop tôt (D42-229).
  - App fermée : le ménage tourne à chaque réveil accordé par le téléphone, sinon à l'ouverture, avant tout affichage (D42-230,
    `2026-12-30-garde-fous.md` §7).
  - Limite : un téléphone déverrouillé de force (root, jailbreak) peut mentir sur son compteur et son démarrage ; il peut aussi
    lire la mémoire de l'app, ce qu'aucune messagerie n'empêche.
  - Horloge monotone qui n'aurait pas compté la veille (app mal faite) : effacement en retard, rattrapé à la réponse suivante.
  - Limite : un serveur qui ment ou se trompe. En avance : messages effacés trop tôt chez qui a reçu cette date, jusqu'à la
    relance de l'app ; ceux écrits ou lus pendant ce temps partent en retard d'autant. En retard dès l'ouverture : effacés trop tard, jusqu'à une date juste. Aucune borne : sans l'horloge du
    téléphone, rien ne départage. Le serveur doit donc être à l'heure (NTP) avant de démarrer.
- **Effacement au même moment partout** (décision du propriétaire, 16 décembre) : à la fin du minuteur, un
  message (texte, photo, vidéo, document, vocal) disparaît au même instant de l'écran, du stockage chiffré de
  l'appareil (y compris toute copie en clair gardée pour un renvoi : boîte d'envoi, `recents`, aperçu de
  notification) et du serveur. Côté serveur, la trame est déjà effacée dès que tous les lecteurs l'ont relevée,
  donc avant la fin du minuteur ; un fichier non encore relevé par tous est effacé à la demande de l'expéditeur
  à la fin de son minuteur (le serveur ne voit pas le minuteur, scellé).
  Copies en clair (lot du 16 décembre, décisions 1 et 2) : chaque copie gardée pour un renvoi porte son échéance,
  comptée dès l'envoi pour l'expéditeur (il ne sait pas quand l'autre lit), à l'heure du serveur (ci-dessous). « Dès lu » : le clair n'entre jamais dans les messages
  gardés pour un renvoi et quitte la boîte d'envoi à l'accusé du serveur. Après l'échéance, un envoi pas encore
  remis garde ses trames chiffrées (aucun message jeté) ; s'il doit être rechiffré sans clair, il est retiré et
  l'écran le dit (« expiré »). Revers : un message « Dès lu » ou échu, déjà déposé, n'est plus renvoyé si l'autre
  revient par le point de reprise ; il est perdu pour lui.
  Messages gardés pour un renvoi, une époque de plus (décision du propriétaire, 24 décembre 2026, moteur des
  apps) : les `recents` gardent les messages de l'époque courante et de la précédente (le site ne garde que la
  courante). Un message déjà déposé, effacé du serveur par l'âge avant d'être lu, est ainsi encore renvoyé au
  retour de l'autre après un Commit de l'expéditeur. Limite qui reste : après deux Commits (le sien et celui de
  l'autre, ou deux heures d'échanges), il n'est plus renvoyé, et rien ne le dit à l'expéditeur.
- **Deux durées à l'écran** (décision du propriétaire du 19 décembre, à faire avec l'écran de conversation) :
  un message **pas encore ouvert** attend 7 jours au plus ; passé 24 h sans ouverture, un sablier et le temps
  restant (« 5 j ») s'affichent sur la bulle de l'expéditeur et sur la ligne de la conversation chez le
  destinataire. **À l'ouverture**, le sablier disparaît et la barre du minuteur choisi (Dès lu, 1 h, 1 jour,
  7 jours) prend le relais. Une seule explication, par le « i » du réglage du minuteur : « Après lecture : 1 h.
  Pas ouvert : effacé au bout de 7 jours. »
- **Messages effacés sans avoir été vus** (décision du propriétaire du 19 décembre, D42-117 ; à faire avec
  l'écran de conversation) : 7 jours après l'envoi, un message sans accusé de lecture est effacé partout.
  - **Chez l'expéditeur** : une ligne de système dans la conversation, « 3 messages non vus ont été effacés ·
    Renvoyer » ; un toucher les renvoie tous, comme de nouveaux messages, avec un nouveau délai de 7 jours. Pour
    cela, son appareil garde la copie chiffrée (texte, photo, vocal, fichier) **24 h de plus**, puis l'efface avec
    la ligne. C'est la seule exception à « un message ne vit jamais plus de 7 jours », et seulement sur l'appareil
    de l'expéditeur.
  - **« Dès lu »** : aucune copie n'est gardée (§8, copies en clair) ; la bulle reste marquée « non vu, effacé »
    sans bouton, et l'expéditeur le renvoie lui-même s'il le veut.
  - **Chez le destinataire** revenu trop tard (« trou » `0x86`) : une ligne « Des messages ont expiré avant
    d'arriver ».
- **Vue unique** (photo, vidéo) : effacée après une ouverture ; capture bloquée sur Android, signalée sur iPhone.
- **Modifier** (marqué « modifié ») tant que le destinataire ne l'a pas vu ; une fois vu, plus de modification
  (décision du propriétaire du 16 décembre, qui remplace « sans limite de temps »). **Supprimer** à tout moment,
  par l'expéditeur comme par le destinataire, avec toujours la question « Supprimer pour moi » ou « Supprimer pour
  les deux » (même décision) ; « pour les deux » efface aussi chez l'autre et sur le serveur s'il n'a pas encore
  été relevé ; « pour moi » efface aussi la copie du serveur si elle y est encore (choisi par l'expéditeur avant
  la réception, l'autre ne le recevra jamais). Décisions de conception, **pas encore codées**.
- **Message protégé** : l'expéditeur choisit d'exiger, pour l'ouvrir, Face ID / empreinte du destinataire ou un
  mot de passe convenu entre eux (dérivé par Argon2id, jamais envoyé ; une couche de chiffrement en plus de MLS).
- **Notes pour moi** : conversation avec soi-même, chiffrée, dans le coffre ou une boîte à un seul membre.
- Messages, réponses, réactions, vocaux, photos : formats actuels de `message.rs` gardés.
- Pas de minuteur « jamais » : éphémère toujours.

## 8 bis. Groupes (décision du 14 décembre : administrateurs)

- Le créateur est administrateur et peut en nommer d'autres. Seuls les administrateurs ajoutent, retirent,
  règlent le minuteur par défaut, le nom et la photo, et ferment le groupe. Tout membre peut quitter.
- Rôles dans une extension du contexte de groupe (chiffrée par MLS), vérifiée par chaque membre : un Commit
  d'ajout ou de retrait signé par un non-administrateur est refusé (`groupe_conv.rs`).
- **Tailles** (29 décembre 2026) : à 200 membres, arbre plein, l'accueil et le point de reprise font 557 Ko. Un message
  de contrôle est découpé en 255 trames au plus, déposées par 16 ; d'autres trames peuvent passer entre deux
  dépôts. Un point qui dépasse 65 480 octets est scellé en 2 à 16 morceaux `SHP2` de 65 536 octets ; le serveur
  garde le précédent jusqu'au dernier morceau. Aucun message du protocole ne grandit : même mémoire par
  connexion. **Limite** : le nombre de morceaux dit au serveur la taille approximative du groupe, que le nombre
  de lecteurs de la boîte lui disait déjà.
- **Lien d'invitation à un groupe** : il dépose une demande d'entrée ; un administrateur l'accepte (ajout normal).
  Jamais d'entrée sans accord, conformément à l'anti-objectif.
- **Demandes d'entrée** (décision du propriétaire du 20 décembre) : aucun plafond du nombre de demandes en
  attente ; « Tout accepter », ou accepter / refuser une par une. La demande d'un ancien membre retiré porte
  « Retiré du groupe le … » (reconnu par les appareils des administrateurs, qui gardent l'historique du groupe ;
  le serveur ne sait pas qui est membre) ; « Refuser et bloquer » : plus de demande de ce compte pour ce groupe.
- **Dernier administrateur qui part** (décision du propriétaire du 20 décembre) : le membre présent depuis le plus
  longtemps devient administrateur, sans geste de personne, et une ligne du fil le dit (« X est maintenant
  administrateur »). Règle vérifiée par chaque membre (`groupe_conv.rs`) : l'extension des rôles garde l'époque
  d'entrée de chaque membre ; le Commit qui retire le dernier administrateur doit nommer le plus ancien des
  membres restants (même époque : le plus petit indice de feuille), sinon il est refusé. Groupe vidé : fermé.
  **Limite** : un administrateur qui ne part pas (appareil perdu, compte abandonné) reste administrateur ; les
  autres administrateurs, s'il y en a, gardent la main.
- 200 membres au plus.

## 9. Fichiers, appels, notifications

- **Fichiers** (photos, vocaux, vidéos, documents ; décisions du propriétaire du 16 décembre au soir,
  `docs/suivi/2026-12-14-liste-a-faire.md`). **Serveur codé le 25 décembre 2026, fermé** (`SHH_FICHIERS=0`) tant que
  rien ne tient les 5 Go par compte. **Moteur codé le 31 décembre 2026** (`engine/messagerie/README.md`, « Photos, vocaux et
  fichiers » ; environ 500 Mo par fichier pour l'instant) ; apps à faire (étape 5 du §14). Remplacent « 10 Go par jour » et « 5 Go en attente
  gardés 30 jours ».
  - Format des partages (segments, paliers jusqu'à 20 Gio déjà prouvés, `share/tier.go`), **5 Go par fichier** (2 Go depuis D42-303) ;
    clé du fichier dans le message MLS.
  - (remplacé par D42-298 : 3, 5 ou 10 Go) **5 Go en attente au plus par compte, en même temps**, en un ou plusieurs fichiers ; pour en envoyer d'autres,
    attendre que la place se libère (compté par jetons anonymes, sans relier un fichier à un compte : à préciser
    au plan de l'étape 5).
  - À l'arrivée, le destinataire reçoit une demande « Télécharger ? ». Refus : effacé du serveur. Téléchargé :
    l'app prévient que la copie du serveur va être effacée, puis l'efface. Sans réponse : il s'efface
    avec son message (décision du 27 décembre 2026). S'il ne revient jamais : effacé à la fin du
    minuteur du message, et au plus tard **24 h après le dépôt pour un document, 7 jours pour une photo, un vocal ou une
    vidéo**, autant que leur message (D42-257, codé le 31 décembre 2026).
  - **Vidéos et documents** : effacés dès qu'ils sont vus (ouverts une première fois dans l'app) ou téléchargés
    (enregistrés hors de l'app), du fil, du stockage chiffré du téléphone et du serveur, même si le minuteur de la
    conversation est plus long. **Photos et vocaux** : minuteur de la conversation. **Vocaux** : jamais
    téléchargeables, écoutés dans l'app seulement.
  - Modifier tant que le destinataire ne l'a pas vu ; « Supprimer pour moi » ou « pour les deux » à tout moment
    (§8).
  - Effacement à la fin du minuteur : à la demande de l'expéditeur (le serveur ne voit pas le minuteur, §8).
    Test : `TestFichierEffaceALaFinDuMinuteur`.
  - **Transport** (`server/internal/boites/fichiers.go`) : `0x0A` créer, `0x0B` ouvrir ou reprendre, `0x0C` finir sur le
    WebSocket des boîtes, refus 10 ; segments en HTTP avec un jeton de 6 h qui ne nomme pas la boîte. Effacé quand le
    dernier destinataire a fini, à la demande de l'auteur, à la fermeture de la boîte, ou 1 ou 7 jours au plus après la
    fin de l'envoi, durée choisie à la création ; envoi arrêté depuis 1 h : effacé. Téléchargé et refusé sont la même demande pour le serveur.
    `messagerie.db` version 3 (`fichiers`, `attendus`) ; seule heure gardée : la fin d'un fichier.
  - **Disque** : le plafond global (`SHH_STORAGE_MAX`, 200 Gio) ne change pas et compte déjà ce qui est réservé ; plein, les
    nouveaux fichiers sont refusés. Une photo jamais reçue tient la place 7 fois plus longtemps. Une app modifiée peut demander
    7 jours pour un document : le serveur ne le sait pas, le plafond par auteur et par boîte (5 Go) la borne.
  - **Limites** : le serveur voit la taille (à 64 Kio près), s'il s'agit d'un document ou non (durée de garde), l'empreinte du lecteur qui envoie, qui a fini et l'heure de
    fin. L'app doit envoyer les segments hors de la connexion de la session, sinon un serveur malveillant pourrait relier
    le compte et le fichier. Un fichier de 5 Go lu par 200 personnes fait environ 1 To de sortie.
- **Appels** : gratuits, audio et vidéo. À deux : direct (DTLS-SRTP), relais TURN si besoin ; groupe jusqu'à 8
  (maillage direct). Identifiants TURN demandés avec le jeton de lecture de la boîte, plus avec un siège.
  - **À deux : codé le 23 décembre 2026, sans écran** (`web/src/messagerie/appels.ts`, écrans à l'étape de la
    maquette). Plus aucun lien avec un salon : pas de siège, pas de limite de 2 min, pas de pass.
  - Messages d'appel : ceux des salons (`appel_present`, `appel_signal`…), chiffrés par la conversation et
    envoyés en **trames volatiles** (0x04) : relayées en direct, jamais rangées. L'état MLS est écrit avant
    l'envoi, pour qu'une page rechargée ne reprenne pas une clé de message. Acceptés d'un contact seulement.
  - **Raccrocher ferme aussitôt chez l'autre** (décision du propriétaire, 30 décembre 2026) : le dernier mot d'un appel
    (`appel_fin`, `appel_refus`) est un **dépôt ordinaire** (0x02), pas une volatile : gardé avant d'être envoyé, renvoyé
    jusqu'à l'accusé, poussé à l'autre aussitôt, redonné à sa reconnexion. Pour le serveur, c'est un message de plus dans une
    boîte où il voit déjà l'appel ; il n'apprend rien de nouveau, sauf que ce message reste rangé jusqu'à sa lecture (7 jours
    au plus). Une vieille fin est sans effet : elle porte l'identifiant de son appel. Un serveur ou un contact qui la retient,
    l'invente ou la rejoue ne peut que couper cet appel-là ou le laisser finir par la règle suivante.
  - **L'autre disparu sans un mot** (app morte, téléphone éteint) : l'appel se ferme quand le lien direct est coupé **et** que
    sa présence, alors redite toutes les 5 s, manque depuis 16 s. Une coupure de 10 s (Wi-Fi vers 4G) ne ferme rien ; un
    tunnel plus long, si. Décidé par l'app, pas par le serveur : il aurait fallu lui dire quelle connexion est en appel, et
    il ne voit la perte d'un réseau qu'après 45 s. Lien direct tenu, il ne peut rien fermer avant 40 s de silence.
  - Relais : demande **0x08** sur la connexion des boîtes, pour une boîte abonnée sur cette connexion avec son
    jeton de lecture ; identifiants de 4 h, avec une étiquette tirée de l'empreinte du lecteur : le relais compte ses
    connexions par appareil sans connaître ni la boîte ni le compte.
  - **Gratuits et sans limite de durée**, entre contacts seulement (décision du propriétaire, 23 décembre) ; le
    bouton d'appel n'existe pas hors d'une discussion avec un contact. Seule borne technique : les identifiants du
    relais, 4 h.
  - Adresse IP : en direct, les deux contacts voient l'adresse IP l'un de l'autre. « **Masquer mon adresse IP** »
    chez l'un **vaut pour les deux** (décision du propriétaire, 23 décembre) : l'autre le voit activé sans rien
    faire (champ `masque` de la présence), l'appel passe par le relais, et aucune adresse directe ne part, ni
    d'un côté ni de l'autre. Pris en compte au début de chaque appel.
  - **Jamais de double appel** (décision du propriétaire, 23 décembre) : pendant un appel, un autre contact qui
    appelle lit « occupé », et l'appelé reçoit seulement une notification d'appel manqué. L'appel s'arrête dès
    qu'il est refusé, occupé ou sans réponse.
  - **Sonnerie redite** (30 décembre 2026, site et moteur) : une trame volatile peut se perdre ; présence et
    sonnerie sont redites toutes les 5 s, 30 s au plus ; l'appelé ne ressonne pas, il redit sa réponse. Décroché
    sans relais : ça ressonne, jusqu'à la même heure. Moteur : un nouvel appel du même contact remplace l'ancien tant que les deux ne sont pas ensemble ; trois
    appels sans réponse en 5 min, les suivants ne sonnent plus.
  - **Micro et caméra permis** : le moteur le dit à l'app par un seul état, vrai seulement dans l'appel ou pendant
    l'ouverture du micro (une minute au plus). **Sons** (décision du propriétaire, 30 décembre 2026) : retour
    d'appel, sonnerie, occupé, fin d'appel ; un seul à la fois.
  - Prouvé avec un vrai WebRTC, son et image, en direct et par le relais (`web/ui-e2e/appels-deux.spec.ts`).
  - **Moteur des apps** (25 décembre 2026) : la signalisation et les décisions sont portées dans
    `engine/messagerie/src/appels.rs` (mêmes règles, mêmes délais, 56 scénarios) ; le média reste à l'app.
    Contact bloqué ou retiré : l'appel s'arrête et plus rien n'en reste dans le moteur ; l'historique d'appels
    est à l'app, qui l'efface au blocage (D42-143). Limites : `engine/messagerie/README.md`, « Sixième tranche ».
  - Limite, tant que les apps n'existent pas : un contact hors ligne ne sonne pas, et n'a pas de trace de l'appel
    manqué. Voir « Sonner app fermée » ci-dessous.
- **Sonner app fermée** (décision du propriétaire, 23 décembre ; à construire avec les apps) : app ouverte, en
  arrière-plan ou fermée, le téléphone sonne ou notifie pour un message, un appel, une demande de contact et tout
  ce qui le demande.
  - Appel : l'appelant demande au serveur de **réveiller** les autres lecteurs de la boîte ; iPhone : notification
    d'appel (PushKit) et écran d'appel du système (CallKit, qu'Apple impose alors) ; Android : message FCM
    prioritaire et notification d'appel plein écran. Un appel sans réponse laisse un message rangé, lu comme
    « appel manqué ».
  - Le reste : notification ordinaire, vide, comme ci-dessous.
  - Ce que le serveur apprend en plus : qu'il s'agit d'un appel (il le sait déjà par la demande de relais) ; Apple
    ou Google : qu'un appel ou un message arrive, et quand, jamais de qui ni quoi.
  - Limites dites honnêtement : « Forcer l'arrêt » sur Android coupe les notifications jusqu'à la réouverture ;
    certaines marques arrêtent les apps en arrière-plan ; le mode silencieux et « Ne pas déranger » du téléphone
    restent respectés.
- **Notifications** (apps) : une inscription par appareil auprès d'Apple ou Google ; la notification est **vide**
  (« nouveau message ») ; l'app relève ses boîtes elle-même. Site : notifications du navigateur, même principe,
  sans effort particulier.

## 9 bis. Options de confidentialité (demande du 14 décembre : « plus d'options »)

Toutes sur l'appareil ou chiffrées, jamais un profil lisible par le serveur :
- **Me trouver** (D42-184, 28 décembre) : par mon nom (défaut), ou introuvable (QR et lien seulement). Le niveau « nom + code
  à 4 chiffres » du 14 décembre est retiré.
- **Suggestions en tapant** (décision du propriétaire, 14 décembre) : à partir de 3 caractères, au plus 5 pseudos de
  comptes « trouvables » qui commencent par ce qui est tapé, les plus proches d'abord (le pseudo exact, puis les plus
  courts, puis l'ordre alphabétique), ajustées à chaque caractère (attente de 300 ms après la frappe : une rafale = une
  requête). Suggestions et recherches se font dans une **fenêtre de recherche** de 2 min payée par un seul jeton (§6) :
  60 suggestions et 10 recherches exactes au plus ; **100 recherches complètes par jour** et par
  compte (décision du propriétaire du 15 décembre ; avant : 30 requêtes). Seuls les pseudos des comptes « trouvables »
  sont gardés en clair par le serveur, pour ces suggestions ; les introuvables n'y apparaissent jamais
  et n'ont aucune clé de recherche. Risque accepté par le propriétaire (16 décembre : un pseudo seul n'ouvre rien,
  il n'y a aucun mot de passe à trouver) : un listage des comptes trouvables est possible, plus vite qu'avant
  (60 suggestions de 5 pseudos par fenêtre, 100 fenêtres par jour et par compte, contre 30 requêtes avant).
  Majuscules : un seul compte pour « Eric33 » et « eric33 », la recherche ignore la casse, l'affichage garde les
  majuscules choisies.
- **Qui peut m'envoyer une demande** : tout le monde (défaut) / personne (QR et liens que je donne seulement).
- **Qui peut m'ajouter à un groupe** : mes contacts (défaut ; eux seuls peuvent proposer) / tout le monde. **Me demander avant** : oui (défaut) / non, l'ajout par un contact est alors automatique ; quelqu'un d'autre demande toujours (22 décembre).
- **Appels** : de mes contacts seulement (toujours) ; appels manqués d'un non-contact jamais affichés.
- **« écrit… »** : activé par défaut, désactivable (réciproque : qui le coupe ne voit plus celui des autres).
  **Accusés de lecture** : toujours activés, sans réglage (décision du propriétaire du 19 décembre, D42-117 : ils
  disent à l'expéditeur quels messages ont été effacés sans avoir été vus, §8). Revers, dit honnêtement : on ne
  peut pas lire un message sans que l'autre le sache, ce que d'autres messageries permettent.
- **Photo et nom du profil** : la photo est visible par mes contacts et par ceux à qui j'envoie une demande (D42-253), le nom par ceux qui me
  trouvent aussi. La recherche ne montre jamais la photo.
- **Verrou de l'app** (empreinte, visage, code) et **verrou par conversation** (apps). Sur le site, le **verrou
  d'ouverture** est codé (lot du 16 décembre, tâche 13 ; conception du compte par passkey §5.8) : déverrouillé par
  la passkey du compte (Face ID, empreinte ou code du téléphone), activé par défaut, redemandé après 5 min en
  arrière-plan (délai réglable : immédiat, 1 min, 5 min, 15 min, 1 h), désactivable ; le réglage est rangé dans le
  coffre de profil chiffré et suit la personne sur un nouvel appareil. Il remplace l'effacement de la liste des
  salons après 60 min sans activité. C'est un verrou d'écran (limite au §11).
- **Aperçu des notifications** : aucun contenu (toujours) ; option « nom de l'expéditeur » désactivée par défaut.
- **Captures d'écran** : bloquées sur Android (`FLAG_SECURE`), voile et alerte sur iPhone ; dit honnêtement
  contournable (photo d'un autre téléphone) ; impossible sur le site.
- **Favoris** (décision du propriétaire, 23 décembre) : 5 au plus, sur une ligne en haut des contacts, choisis dans la fiche de
  chacun ; gardés dans le coffre chiffré avec les contacts, jamais annoncés à la personne ni connus du serveur.
- **Ordre des discussions** (décision du propriétaire, 23 décembre) : épinglées en haut, puis celles qui ont des messages
  non lus, puis les autres ; dans chaque bloc, date et heure du dernier message envoyé ou reçu, la plus récente d'abord.
  Les épingles restent dans le coffre chiffré, inconnues du serveur et des autres.
- **Nouveautés dans les listes** (décision du propriétaire, 23 décembre) : léger fond bleu sur une discussion non lue, rouge
  sur un appel manqué ; retiré dès que la page a été vue puis quittée (page ou app) ; le nombre de messages reste
  jusqu'à la lecture.
- **Taille de l'app** (décision du propriétaire, 23 décembre) : une seule, sans réglage (125 à 200 % essayés puis retirés) ; jamais de
  zoom en pinçant dans l'app, sauf sur une photo ou une vidéo ouverte.
- **Mode strict**, en un geste : tout ce qui précède au plus fermé.

## 10. Bloquer, signaler, supprimer

- **Bloquer** (silencieux, décision du 14 décembre : la personne n'est pas prévenue) : sur l'appareil (liste dans le coffre privé) ; les demandes et messages de cette `IK` sont jetés
  sans réponse ; la conversation est quittée.
- **Signaler** : la personne choisit les messages à joindre ; l'appli envoie au serveur, **avec son accord
  explicite**, ces messages en clair, le pseudo et l'`IK` du compte signalé et la catégorie. Le tableau de bord
  de modération existant les reçoit ; l'administration peut retirer le compte de l'annuaire et le bannir. Limite :
  un message signalé n'est pas prouvable cryptographiquement (« franking » à étudier plus tard) ; le signalement
  est une exception assumée à « le serveur ne voit rien », déclenchée par la personne seule.
- **Supprimer le compte** dans l'app : retire l'annuaire, les KeyPackages, la boîte de demandes, le coffre ;
  les conversations sont quittées.

## 11. Ce que le serveur voit (tableau à tenir à jour, un test par ligne)

Mis à jour le 17 décembre 2026 (lot de corrections du 16 décembre). Tests : `web/e2e/sees-nothing.test.ts`,
`web/e2e/compte-sees-nothing.test.ts` (aucune session sur les routes anonymes, ni contenu, ni `S_conv`, ni clé),
`server/internal/api` (`TestRechercheSansSession`, `TestRoutesCompteAbsentes`), `web/e2e/transport.test.ts`.

| Donnée | Le serveur voit | Il ne voit pas |
|---|---|---|
| Annuaire | pseudo (empreinte ; en clair pour un compte « trouvable »), `IK`, clé publique de demandes et son jour de création (changée chaque semaine ; plus le jour de la dernière écriture, 24 décembre 2026), KeyPackages (et empreintes de ceux déjà donnés), boîte de demandes | qui cherche (pas de session), les clés privées de demandes (coffre privé) |
| Recherche | chaque préfixe tapé (suggestions) et le pseudo cherché, quelles frappes vont ensemble (même fenêtre), l'heure, l'IP en mémoire | le compte qui cherche (sauf par l'heure, ci-dessous) |
| Demande de contact | qu'une demande arrive dans la boîte de demandes de B ; par l'heure et l'IP en mémoire, la boîte de conversation créée juste avant par le même appareil : il peut relier cette boîte à la boîte de demandes de B, donc au compte de B | qui l'envoie (sauf par l'heure et l'IP), son contenu |
| Conversation | une boîte, ses lecteurs (un jeton pseudonyme et un curseur par membre), nombre et jour des trames (l'heure en mémoire seulement), **nombre de trames de chaque dépôt** (1 pour un message, jusqu'à 16 pour un Commit, suivi aussitôt d'un point de reprise : il distingue un Commit d'un message, voit l'heure des renouvellements horaires et, dans un groupe, devine le nombre de membres par la taille d'un Commit), époque du point de reprise | quels comptes, le contenu, le minuteur, la taille réelle d'un message |
| Canal (fermé, `2027-01-01-canaux-design.md`) | les jetons anonymes des membres, lesquels administrent et combien ; les clés d'auteur, sans savoir de quel jeton dans ce qu'il garde, effacées 8 jours après un départ. En direct, quel jeton dépose chaque publication ; après un signalement, l'identité de son auteur, et, pour un serveur malveillant qui a tout noté, ses autres dépôts dans ce canal | le nom, le contenu, qui est membre, qui administre tant que rien n'est signalé |
| Connexion d'un appareil | **l'ensemble des boîtes qu'il écoute et les trames qu'il y dépose**, son IP en mémoire | les comptes derrière |
| Appel à deux | qu'un appel a lieu dans une boîte, quand et combien de temps (trames volatiles, demande de relais) ; si l'appel passe par le relais, les deux adresses IP en mémoire et le volume | le son, l'image, qui sont les comptes ; un appel en direct ne passe pas par lui |
| Notifications | le jeton Apple/Google de l'appareil et ses boîtes | le contenu (vide) |
| Signalement | ce que la personne choisit d'envoyer | le reste |
| Réglage du verrou d'ouverture | rien : il est dans le coffre de profil chiffré | s'il est activé, son délai |

**Limite à dire honnêtement** : un appareil relève toutes ses boîtes par la même connexion ; un serveur
malveillant peut donc savoir que ces conversations ont un membre commun (sans savoir lequel), et rapprocher par
l'adresse IP une session de compte et une connexion de boîtes. Il voit aussi quelle connexion dépose chaque
trame : dans une conversation à deux, il sait donc lequel des deux appareils écrit (sans savoir quel compte).
Une boîte est créée juste avant le dépôt de la demande qu'elle accompagne : par l'heure et l'IP en mémoire, un
serveur malveillant peut relier cette boîte à la boîte de demandes du destinataire. Pour les comptes : jamais de
session sur la connexion des boîtes. (Corrigé le 15 décembre, plan de l'étape 2, décision 27 : « ne voit pas qui
écrit » était faux ; validé par le propriétaire le 15 décembre.)

**Aucun décalage dans le temps** (décision du propriétaire du 16 décembre : risque de retards et de bugs, option que
personne ne demande ; décisions 21 et 22 du plan du lot) : la boîte est créée, la demande déposée et le coffre écrit
juste après le geste, et la connexion des boîtes s'ouvre à l'ouverture de l'app, comme la session. Par l'heure et
l'IP, un serveur malveillant peut donc rapprocher une session de compte, l'ensemble des boîtes d'un appareil, et
une boîte neuve de la boîte de demandes de son destinataire. Avec les tickets TLS (plus bas), le rapprochement des
connexions est même certain.

**Jetons pris juste avant d'être dépensés** (décision 19 du plan du lot, non faite : tâche 9 retirée par le tri du
16 décembre) : le site demande ses jetons anonymes avec la session, juste avant la recherche ou la demande. Une
demande prend un lot de 3 jetons de demande juste avant de lire la fiche de B (`POST /api/requests/{boîte de B}/key`,
sans session) : par l'ordre des requêtes, un serveur malveillant relie A à B. Ce n'était pas mieux avant (le
remplissage était déjà suivi du dépôt dans la boîte de B). Correction écartée pour l'instant (juste milieu) : un lot
plus grand, ou une réserve remplie à une heure tirée au hasard.

**Moteur des apps : réserve de jetons remplie d'avance et gardée sur l'appareil** (25 décembre 2026,
`engine/messagerie/src/contacts.rs` ; le site garde le comportement ci-dessus) : la réserve (2 jetons de
recherche, 6 de demande : deux fenêtres de recherche, deux demandes entières) est gardée sur l'appareil, par la
même voie que l'enregistrement de l'appareil (l'app la chiffre avec le trousseau du système ; « Se déconnecter »
l'efface), et relue à l'ouverture. Après l'inscription, l'ouverture ne demande que ce qui manque, les deux
sortes dans la même requête : des ouvertures sans dépense n'émettent rien. Après une dépense, elle est regarnie
1 min plus tard, plus jusqu'à 4 min 22 s tirées au hasard, de ce qui a été dépensé seulement. Un jeton est
retiré de la réserve gardée **avant** d'être présenté : il n'est jamais présenté deux fois, même après une
coupure ou un arrêt de l'app (si la réserve ne s'écrit pas, il n'est pas présenté). Les jetons d'un jour passé,
au jour du serveur, sont jetés, à l'ouverture comme en cours de route, et jamais mêlés à ceux d'un autre jour ; des clés de jetons
d'un jour d'avant celui que le serveur a déjà annoncé sont refusées (aucun jeton demandé).
Limites qui restent :
- **quotas** : 100 jetons de recherche et 150 de demande par compte et par jour. Une journée sans dépense en
  coûte 2 et 6 (la réserve du jour) ; au-delà, chaque jeton émis remplace un jeton dépensé, perdu (écriture
  ratée, app arrêtée entre l'écriture et la requête) ou jeté. Le quota atteint, le serveur refuse l'émission
  jusqu'à minuit (heure de Paris) : recherche et demande ne marchent plus ce jour-là une fois la réserve vide ;
- **repli au dernier moment** : réserve vide (remplissage d'avance raté, troisième demande ou troisième fenêtre
  de recherche dans les minutes qui suivent, réserve jetée), les jetons sont émis juste avant la dépense, comme
  sur le site, avec la même limite ;
- le remplissage qui suit une dépense reste une émission du compte quelques minutes après une dépense
  anonyme : avec peu de comptes actifs au même moment, un serveur malveillant peut encore les rapprocher, moins
  sûrement qu'avant ;
- les jetons de la veille, que le serveur accepterait encore, sont jetés dès que l'appareil voit le jour du
  serveur changer : la première dépense après minuit passe souvent par le repli ;
- une réserve jetée en mémoire (jeton refusé) n'est réécrite sur l'appareil qu'à l'écriture suivante (dépense
  ou remplissage) : si l'app s'arrête avant, les jetons restants, jamais présentés, le seront une fois à la
  prochaine ouverture, et refusés ;
- la réserve gardée contient des jetons anonymes, pas de secret du compte ; un appareil compromis peut les
  dépenser (8 au plus), rien de plus.

**Clés des jetons et de l'annuaire non épinglées** (audit de sécurité du 15 décembre, M2 ; décision 20 du plan du
lot, reportée) : le site relit la clé de l'annuaire à chaque page et accepte toute clé de jetons signée par elle.
Un serveur malveillant peut donc donner à un compte sa propre clé de jetons et reconnaître ses jetons à la
dépense : l'anonymat des jetons ne tient que face à un serveur honnête. Correction prévue (choix A du propriétaire,
15 décembre) : clé de l'annuaire épinglée, clés de jetons vues gardées par jour sur l'appareil, autre clé refusée
sans annonce de restauration signée hors du serveur ; reportée par le tri du 16 décembre (elle ne coupait pas le
lien par l'heure, qui reste).

**Clé d'appareil partagée par le coffre** (audit de sécurité du 15 décembre, M1 ; décision 23 du plan du lot,
reportée au changement de téléphone, §14 point 4) : tous les appareils d'un compte reprennent la même clé d'appareil
par le coffre privé (§5). Un ancien appareil (perdu, volé, ou déconnecté) qui garde sa base peut lire le point de
reprise et revenir dans une conversation par un commit externe, accepté par l'autre membre (même `IK`), jusqu'à
évincer le nouveau téléphone ; aucune clé d'appareil n'est révocable. Pourquoi reporté : pour le corriger, l'autre
membre doit savoir quelles clés d'appareil sont révoquées, ce qu'il ne peut lire nulle part aujourd'hui (le coffre
de A lui est fermé) ; sans format de révocation commun, une demi-mesure ne retirerait rien.

**Verrou d'ouverture : un verrou d'écran** (lot du 16 décembre, tâche 13 ; §9 bis) : comme chez les autres
messageries, il arrête quelqu'un qui prend l'écran, pas quelqu'un qui lit le stockage du navigateur. L'écran est
posé par-dessus la page : les écrans couverts restent ouverts dessous (pour ne pas couper un appel ni un envoi),
donc les noms des salons restent dans le document sous l'écran. Les clés de la messagerie et la clé de la liste des
salons restent gardées sur l'appareil (clé non extractible), pour relever en arrière-plan. Une période
d'arrière-plan qui commence pendant une demande de passkey, ou dans les 3 s qui suivent un appui sur un champ de
fichier (sélecteur, appareil photo), a 5 min de plus que le délai réglé : sinon « Immédiat » reverrouillerait au retour
de la cérémonie ou du sélecteur. Au-delà du délai + 5 min, le verrou se pose quand même. Pendant cette marge,
quelqu'un qui prend l'écran le trouve ouvert. La vraie protection reste le verrouillage de l'appareil.

**Connexion à part, mais pas indépendante** (lot de corrections du 16 décembre, tâche 7) : le WebSocket anonyme des
boîtes passe par sa propre connexion HTTP/1.1, jamais multiplexé sur la connexion HTTP/2 ou HTTP/3 de la session
(Caddy : `GODEBUG=http2xconnect=0`, 421 hors HTTP/1.1 ; vu le 16 décembre : Chromium 158 et Firefox 159 ouvrent ce
WebSocket en HTTP/1.1 même quand la page est en HTTP/3). Les requêtes de l'annuaire, sans session, sont en HTTP et
peuvent partager la connexion de la session (§7).

**Limite, retour après un trou** : un point de reprise en retard de plus d'une époque sur celle connue est refusé (site et
moteur) ; un serveur malveillant peut encore faire reculer d'une époque. Un rang sauté sans « trou » (`0x86`) n'est pas
signalé, car il peut être honnête : un serveur qui cache un message n'est donc pas démasqué.

**Limite, tickets de reprise TLS** (décidé le 16 décembre par le propriétaire : **gardés**, règle « juste milieu ») :
Caddy laisse Go émettre des tickets de reprise de session TLS 1.3 (aucun bloc `session_tickets` dans sa
configuration : clés de Go, une nouvelle toutes les 24 h, chacune acceptée 7 jours ; un ticket vit au plus 7 jours).
Un navigateur qui ouvre la connexion du WebSocket anonyme en reprenant la session TLS de la page présente un ticket
émis sur une connexion de la session de compte. Un serveur malveillant (qui tient Caddy) relie alors les deux
connexions **avec certitude**, ce que l'adresse IP et l'heure ne permettent pas : même derrière un NAT partagé par
beaucoup de personnes, même après un changement d'adresse (autre réseau, téléphone qui passe du Wi-Fi au mobile),
et tant que le navigateur réutilise des tickets de cette chaîne, jusqu'à 7 jours selon le navigateur. Le couper
reste possible : `apps.tls.session_tickets.disabled` dans la configuration JSON de Caddy (le Caddyfile n'a pas
cette option). Coût : une poignée de main TLS complète à chaque nouvelle connexion (certificat envoyé et signature
calculée à chaque fois), et Caddy à passer en JSON ; écarté par le propriétaire.

## 12. Offres et paiement

- **Gratuit** : tout ce qui touche à la confidentialité et à l'échange (messages, tous les minuteurs, groupes de
  200, appels de groupe à 8, fichiers de 5 Go, 5 Go en attente par compte).
- **Abonnement** (prix remplacé par D42-180 : 3,50 € par mois, renouvellement automatique dans les apps ; décision du 14 décembre) : 7,99 € pour 30 jours, 59 € pour un an, sans renouvellement
  automatique. Contenu : voir `docs/suivi/2026-12-14-liste-a-faire.md` §5 (« Contenu final de l'abonnement »).
- Site : carte, Apple Pay, Google Pay par redirection vers Paddle ou Lemon Squeezy (vendeur officiel, TVA gérée ;
  pas de cryptomonnaie, OxaPay retiré le 14 décembre) ;
  apps : achat intégré Apple et Google. Le serveur ne garde que l'empreinte d'un pass anonyme (jetons aveugles).
- **Règle du projet à changer** (décision du 14 décembre) : « le prestataire de paiement connaît l'acheteur
  (e-mail, pays, moyen de paiement) ; notre serveur jamais » ; le pass reste anonyme et n'est relié à aucun compte.
- **Couper le lien pass ↔ compte** : la table `comptes_pass` disparaît ; le pass est gardé dans le coffre privé
  et prouvé par jeton aveugle quand il faut (changement de pseudo). Remplace D42-44/52/54 (cryptomonnaie
  seulement) : règles du projet à mettre à jour avec cette conception.

## 12 bis. Confiance (décision du 14 décembre)

- Publiés : l'éditeur et son pays, une page « si Shhgone ferme » (préavis, export), un rapport de transparence.
- Android : Play Store seulement, jamais de version sans services Google.
- Changement de clé d'un contact : la clé est dans le coffre, un changement de téléphone ne la change pas. Si
  elle change (compte recréé, ou fausse clé du serveur), une ligne discrète dans la conversation, avec « Revérifier ».
- Ordinateur : après le téléphone, relié par QR.

## 13. Ce qui se garde, change, disparaît

- **Garder** : moteur MLS et suite 0x0011, trame fixe, relais ordonné, fichier de conversation chiffré et reprise
  après redémarrage, pièces chiffrées par segments, compte par passkey et coffres, jetons aveugles, TURN, limites
  HMAC du jour, modération (tableau de bord), « Envoyer par lien » sans compte.
- **Changer** : credential MLS, clés de trame (tirées du groupe, plus du lien et du mot de passe), un WebSocket
  par appareil, rétention (7 jours depuis le 16 décembre, 30 avant ; plus 24 h), coffre privé (contacts, blocages, conversations : nouvelle
  version du JSON, l'ancienne lue puis réécrite).
- **Disparaît** : salons par lien et mot de passe, **pour tous, avec ou sans compte** (décision du 14 décembre ;
  création désactivée, salons en cours laissés finir, puis code retiré), sièges numérotés, Argon2 du mot de passe de salon, Plus et Pro, OxaPay, `comptes_pass`.

## 14. Ordre de construction (chaque étape validée avant la suivante)

1. **Identité** : clé de compte dans le coffre, clé d'appareil certifiée, credential MLS, code de sécurité ;
   vecteurs communs.
2. **Annuaire et demandes** : recherche sans session, boîte de demandes, KeyPackages, demande / acceptation /
   refus / blocage, QR ; tests « le serveur ne voit rien ».
3. **Transport** : boîtes anonymes, connexion unique, `SHC4`, rétention (7 jours depuis le 16 décembre), point de
   reprise.
4. **Conversations à deux** sur le site (banc d'essai), puis **groupes** (200), puis changement de téléphone.
5. **Fichiers 5 Go**, **appels** (à deux, puis groupe de 8).
6. **Signaler, bloquer, supprimer le compte** ; nouvel accueil.
7. **Paiement** (offre Confort) ; règles du projet mises à jour.
8. **Apps** (FFI Rust, Flutter, notifications, achat intégré).

## 15. Laissé au constructeur

Détails de format (encodage des certificats, des invitations QR, des demandes), noms des routes, taille des
lots de KeyPackages, période du point de reprise, valeurs exactes des limites par jour, découpage en commits ;
à fixer dans le plan, avec vecteurs de test communs pour tout ce qui passe entre le moteur, le site et les apps.
