# Messagerie Shhgone : conception (14 décembre 2026)

Statut : **validée par le propriétaire le 14 décembre 2026** (décisions : `docs/suivi/2026-12-14-liste-a-faire.md` §5).
Les décisions détaillées de ce §5 (site vitrine, envoi par lien dans l'app, paiement sans cryptomonnaie, onglets,
fonctions, limites) priment sur ce document en cas d'écart ; elles y seront reportées section par section au fil du plan. Remplace, pour les comptes, le modèle « salon par lien et mot
de passe ». Sources : `docs/suivi/2026-12-14-bilan-et-tournant.md`, `docs/suivi/2026-12-14-etat-des-lieux-messagerie.md`
(noté « EDL » ci-dessous, avec ses références de code), `docs/recherche/Messagerie privée concurrents et attentes.md`.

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
  0x004E ; le serveur ne reçoit jamais de contenu, nom, clé ou mot de passe en clair ; aucune IP sur disque ;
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

Choix du propriétaire (14 décembre) : **C**, « il faut recherche par pseudo ».

## 5. Identité

- **Clé d'identité du compte** (nouvelle) : paire Ed25519 tirée sur l'appareil à l'inscription, gardée dans le
  coffre privé `SHH-ACCT1` (donc récupérable par passkey ou clé de récupération). Sa clé publique `IK` est
  l'identité du compte pour les contacts. Le serveur ne garde `IK` que dans l'annuaire (§6), jamais reliée à
  une conversation.
- **Clé de l'appareil** : paire Ed25519 tirée sur l'appareil, signée par la clé d'identité (certificat
  `IK → clé d'appareil`, avec date : le jour du serveur, lu dans l'en-tête `Date` de sa réponse, en jours depuis le
  1er janvier 1970 UTC, jamais l'horloge de l'appareil). C'est la clé de signature MLS ; la credential MLS contient `IK`, la clé
  d'appareil et le certificat. Remplace la credential « siège ‖ nonce » donnée par le serveur (EDL §1.1, bloquant).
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
groupe (extension du contexte de groupe, chiffrée par MLS) : on peut revenir (nouveau téléphone, absence de plus
de 30 jours : la feuille n'est jamais retirée pour absence), on ne peut pas entrer si l'on n'y était pas.

## 6. Annuaire et contacts

**Annuaire** (serveur) : pour chaque compte « trouvable » (réglage, **oui par défaut**, décision du 14 décembre),
une entrée sous `p_empreinte` (déjà unique, EDL §3.2) : `IK`, l'identifiant de sa **boîte de demandes** et des
KeyPackages MLS publiés d'avance (au moins un « de dernier recours » réutilisable).

**Recherche par pseudo exact**
- Requête **sans session de compte**, avec un jeton anonyme de recherche (jetons aveugles déjà dans le projet),
  limitée par jour et par connexion (clés HMAC du jour, comme les autres limites).
- Réponse identique en forme, taille et temps pour « absent » et « non trouvable » : une personne qui a coupé
  « me trouver par mon pseudo » est **introuvable par la recherche** (décision du 14 décembre) ; elle reste
  joignable par son QR code ou un lien d'invitation qu'elle donne elle-même.
- Le serveur voit le pseudo cherché, pas quel compte cherche (limite honnête §11 : il voit l'adresse IP).
- **Jetons anonymes** (recherche, dépôt de demande, fichiers) : délivrés par lots à un compte connecté (session),
  par signature aveugle (déjà dans le projet) : le serveur sait combien un compte en a pris, jamais lequel est
  dépensé où. Nombre par jour à fixer dans le plan ; la création de comptes reste limitée (anti-multicomptes).

**Demande de contact**
1. A trouve B (pseudo, QR ou lien) et obtient `IK_B`, un KeyPackage de B et la boîte de demandes de B.
2. A crée la conversation MLS à deux (groupe avec B), et dépose dans la boîte de demandes de B, chiffré pour B
   (HPKE sur la clé du KeyPackage, comme le Welcome MLS) : le Welcome, l'`IK_A`, le profil de A (pseudo, photo).
   Dépôt **sans session**, contre un jeton anonyme de dépôt (anti-spam), limité par jour.
   La demande joint l'**entrée d'annuaire de A signée par le serveur** (pseudo ↔ `IK_A`, avec date) : B vérifie
   le pseudo sans nouvelle recherche (qui dirait au serveur que B s'intéresse à A). Un compte non trouvable joint
   une entrée signée obtenue à l'inscription ; sans entrée valide, le pseudo s'affiche « non vérifié ».
3. B voit « A veut discuter avec toi » : Accepter, Refuser (silencieux), Bloquer, Signaler. Tant que B n'a pas
   accepté, A ne peut rien envoyer d'autre (décision du 14 décembre).
4. QR en personne : l'invitation contient aussi un secret à usage unique ; le contact est accepté des
   deux côtés et marqué « vérifié ».
- **Lien d'invitation** (pour faire venir un groupe, décision du 14 décembre) : lien `#…` à usage limité et
  qui expire. Comme Telegram (décision du 14 décembre) : sans l'app, la page du lien renvoie au store du
  téléphone pour créer son compte dans l'app (pas d'inscription sur le site) ; avant le bouton du store, la page
  montre qui invite et le nom du groupe (aperçu, décision du 14 décembre après signalement). Aucun outil tiers : l'invitation ne
  traverse pas l'installation ; la page affiche un code court à saisir au premier lancement (ou on rouvre le lien).
- **Liste des contacts et des blocages** : dans le coffre privé (256 Kio suffisent ; EDL §3.1), jamais sur le
  serveur en clair.
- Pseudo libéré (compte supprimé ou pseudo changé) : repris au plus tôt 30 jours après (anti-usurpation).

## 7. Transport : boîtes anonymes

- Chaque conversation a **une boîte** sur le serveur, identifiée par une valeur tirée du groupe MLS (exporteur
  MLS) ; le serveur ne sait pas à quels comptes elle appartient.
- **Dépôt** : trame de taille fixe (format actuel, 4 140 octets, nouvelle version §8) ; le serveur donne un rang
  `seq` par boîte (ordre des Commits, « le premier gagne », comme aujourd'hui).
- **Écriture** : seul qui connaît `S_conv` dépose (jeton d'écriture tiré de `S_conv`, vérifié par le serveur) ;
  un inconnu qui devine l'identifiant ne peut rien déposer.
- **Lecture** : le serveur tient le **nombre de lecteurs** de la boîte (pour l'effacement), pas leur identité. Ce
  nombre est posé par une requête signée par le jeton d'écriture, envoyée par l'auteur de chaque Commit d'ajout
  ou de retrait ; un faux lecteur ne peut donc être inscrit que par un membre. Chaque lecteur relève avec un
  jeton tiré de sa feuille et de `S_conv`.
- **Une seule connexion par appareil** (WebSocket), sans session de compte, qui s'abonne à toutes ses boîtes
  de conversation (remplace « un WebSocket par salon et par siège », EDL §2.4). Limite honnête §11.
- **Boîte de demandes** : relevée par une **autre** connexion, courte, ouverte avec la session du compte, jamais
  par la connexion des conversations ni dans l'inscription aux notifications des conversations ; une seconde
  inscription aux notifications, propre aux demandes. Sinon, le pseudo serait relié à toutes les conversations.
  Limite restante : la même adresse IP (§11).
- **Présence, « écrit… », accusés de lecture** : seulement à l'intérieur de MLS (chiffrés), jamais lus par le
  serveur. Pas de « en ligne » ni de « vu à » (décision du 14 décembre) ; « écrit… » et accusés activés mais
  désactivables.
- **Rétention** : le serveur garde une trame jusqu'à ce que tous les lecteurs l'aient relevée, **au plus 30 jours
  après son dépôt**, quelle que soit la règle (un message « 7 jours » non relevé en 30 jours disparaît).
  Un membre absent plus longtemps rejoint par commit externe (comme un changement de téléphone).
- **Trames de contrôle** (Commits) : plus « jusqu'à la fin du salon » (il n'y a plus de fin) ; un **point de
  reprise** périodique (description scellée du groupe) remplace l'historique des Commits ; les Commits plus vieux
  que le point de reprise sont effacés. Le renouvellement des clés toutes les heures est gardé, borné aux
  conversations actives.

## 8. Messages et minuteurs

- **Minuteur par conversation** (réglable par chaque membre pour ses envois ; valeur par défaut de la conversation
  par les deux membres à deux, par les administrateurs dans un groupe) : Dès lu (30 s après lecture), 5 min, **1 h (défaut, décision du 14 décembre)**, 1 jour,
  7 jours et 30 jours (ajouté par le propriétaire le 15 décembre), **gratuits pour tous** (décision du 14 décembre : l'abonnement vend du confort, jamais de la confidentialité).
- Nouvelle version de trame `SHC4` : règle d'effacement sur 3 bits (EDL §1.3), **scellée** (décision du
  15 décembre : le serveur ne la voit pas, elle ne lui sert à rien) ; le serveur efface une trame quand tous les
  lecteurs l'ont relevée, et au plus tard 30 jours après dépôt (§7) ; l'effacement selon le minuteur se fait sur
  les appareils. Vecteurs neufs dans `engine/vectors/`.
- **Effacement au même moment partout** (décision du propriétaire, 16 décembre) : à la fin du minuteur, un
  message (texte, photo, vidéo, document, vocal) disparaît au même instant de l'écran, du stockage chiffré de
  l'appareil (y compris toute copie en clair gardée pour un renvoi : boîte d'envoi, `recents`, aperçu de
  notification) et du serveur. Côté serveur, la trame est déjà effacée dès que tous les lecteurs l'ont relevée,
  donc avant la fin du minuteur ; un fichier non encore relevé par tous est effacé à la demande de l'expéditeur
  à la fin de son minuteur (le serveur ne voit pas le minuteur, scellé).
- **Vue unique** (photo, vidéo) : effacée après une ouverture ; capture bloquée sur Android, signalée sur iPhone.
- **Modifier** (marqué « modifié ») et **supprimer pour tous**, sans limite de temps tant que le message existe.
- **Message protégé** : l'expéditeur choisit d'exiger, pour l'ouvrir, Face ID / empreinte du destinataire ou un
  mot de passe convenu entre eux (dérivé par Argon2id, jamais envoyé ; une couche de chiffrement en plus de MLS).
- **Notes pour moi** : conversation avec soi-même, chiffrée, dans le coffre ou une boîte à un seul membre.
- Messages, réponses, réactions, vocaux, photos : formats actuels de `message.rs` gardés.
- Pas de minuteur « jamais » : éphémère toujours.

## 8 bis. Groupes (décision du 14 décembre : administrateurs)

- Le créateur est administrateur et peut en nommer d'autres. Seuls les administrateurs ajoutent, retirent,
  règlent le minuteur par défaut, le nom et la photo, et ferment le groupe. Tout membre peut quitter.
- Rôles dans une extension du contexte de groupe (chiffrée par MLS), vérifiée par chaque membre : un Commit
  d'ajout ou de retrait signé par un non-administrateur est refusé (`politique.rs`).
- **Lien d'invitation à un groupe** : il dépose une demande d'entrée ; un administrateur l'accepte (ajout normal).
  Jamais d'entrée sans accord, conformément à l'anti-objectif.
- 200 membres au plus.

## 9. Fichiers, appels, notifications

- **Fichiers** : format des partages (segments, paliers jusqu'à 20 Gio déjà prouvés, `share/tier.go`), plafonné
  à **5 Go par fichier** ; **10 Go par jour** en gratuit, compté par connexion (clés HMAC du jour, pas par compte).
  Clé du fichier dans le message MLS. Effacé au premier arrivé : relevé par tous les lecteurs de la boîte, ou
  fin du minuteur du message (demande d'effacement de l'expéditeur : le serveur ne voit pas le minuteur, §8).
- **Appels** : gratuits, audio et vidéo. À deux : direct (DTLS-SRTP), relais TURN si besoin ; groupe jusqu'à 8
  (maillage direct). Identifiants TURN demandés avec le jeton de lecture de la boîte, plus avec un siège.
- **Notifications** (apps) : une inscription par appareil auprès d'Apple ou Google ; la notification est **vide**
  (« nouveau message ») ; l'app relève ses boîtes elle-même. Site : notifications du navigateur, même principe,
  sans effort particulier.

## 9 bis. Options de confidentialité (demande du 14 décembre : « plus d'options »)

Toutes sur l'appareil ou chiffrées, jamais un profil lisible par le serveur :
- **Me trouver** (trois niveaux, décision du 14 décembre) : par mon pseudo (défaut) / par pseudo + code à 4
  chiffres que je donne / introuvable (QR et lien seulement).
- **Suggestions en tapant** (décision du propriétaire, 14 décembre) : à partir de 3 caractères, au plus 5 pseudos de
  comptes « trouvables » qui commencent par ce qui est tapé, les plus proches d'abord (le pseudo exact, puis les plus
  courts, puis l'ordre alphabétique), ajustées à chaque caractère (attente de 300 ms après la frappe : une rafale = une
  requête). Chaque requête dépense un jeton de recherche (30 par jour). Seuls les pseudos des comptes « trouvables » sont
  gardés en clair par le serveur, pour ces suggestions ; « avec code » et « introuvable » n'y apparaissent jamais et
  restent sous empreinte seulement. Risque accepté : un listage lent des comptes trouvables reste possible (30 par jour
  et par compte). Majuscules : un seul compte pour « Eric33 » et « eric33 », la recherche ignore la casse, l'affichage
  garde les majuscules choisies.
- **Qui peut m'envoyer une demande** : tout le monde (défaut) / personne (QR et liens que je donne seulement).
- **Qui peut m'ajouter à un groupe** : mes contacts (défaut) / personne sans mon accord.
- **Appels** : de mes contacts seulement (toujours) ; appels manqués d'un non-contact jamais affichés.
- **Accusés de lecture**, **« écrit… »** : activés par défaut, désactivables (réciproque : qui les coupe ne voit
  plus ceux des autres).
- **Photo et nom du profil** : visibles par mes contacts seulement (défaut) ou par tous ceux qui me trouvent.
- **Verrou de l'app** (empreinte, visage, code) et **verrou par conversation** (apps).
- **Aperçu des notifications** : aucun contenu (toujours) ; option « nom de l'expéditeur » désactivée par défaut.
- **Captures d'écran** : bloquées sur Android (`FLAG_SECURE`), voile et alerte sur iPhone ; dit honnêtement
  contournable (photo d'un autre téléphone) ; impossible sur le site.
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

| Donnée | Le serveur voit | Il ne voit pas |
|---|---|---|
| Annuaire | pseudo (empreinte), `IK`, KeyPackages, boîte de demandes | qui cherche (pas de session) |
| Recherche | le pseudo cherché, l'heure, l'IP en mémoire | le compte qui cherche |
| Demande de contact | qu'une demande arrive dans la boîte de demandes de B | qui l'envoie, son contenu |
| Conversation | une boîte, ses lecteurs (un jeton pseudonyme et un curseur par membre), nombre et jour des trames (l'heure en mémoire seulement), époque du point de reprise | quels comptes, le contenu, la taille réelle |
| Connexion d'un appareil | **l'ensemble des boîtes qu'il écoute et les trames qu'il y dépose**, son IP en mémoire | les comptes derrière |
| Notifications | le jeton Apple/Google de l'appareil et ses boîtes | le contenu (vide) |
| Signalement | ce que la personne choisit d'envoyer | le reste |

**Limite à dire honnêtement** : un appareil relève toutes ses boîtes par la même connexion ; un serveur
malveillant peut donc savoir que ces conversations ont un membre commun (sans savoir lequel), et rapprocher par
l'adresse IP une session de compte et une connexion de boîtes. Il voit aussi quelle connexion dépose chaque
trame : dans une conversation à deux, il sait donc lequel des deux appareils écrit (sans savoir quel compte).
Une boîte est créée juste avant le dépôt de la demande qu'elle accompagne : par l'heure et l'IP en mémoire, un
serveur malveillant peut relier cette boîte à la boîte de demandes du destinataire. Pour les comptes : jamais de
session sur la connexion des boîtes. (Corrigé le 15 décembre, plan de l'étape 2, décision 27 : « ne voit pas qui
écrit » était faux ; validé par le propriétaire le 15 décembre.)

**Connexion à part, mais pas indépendante** (lot de corrections du 16 décembre, tâche 7) : les WebSocket
anonymes (boîtes, annuaire) passent par leur propre connexion HTTP/1.1, jamais multiplexés sur la connexion
HTTP/2 ou HTTP/3 de la session (Caddy : `GODEBUG=http2xconnect=0`, 421 hors HTTP/1.1 ; vu le 16 décembre :
Chromium 158 et Firefox 159 ouvrent ces WebSocket en HTTP/1.1 même quand la page est en HTTP/3).

**Limite, tickets de reprise TLS** (à décider par le propriétaire) : Caddy laisse Go émettre des tickets de
reprise de session TLS 1.3 (aucun bloc `session_tickets` dans sa configuration : clés de Go, une nouvelle
toutes les 24 h, chacune acceptée 7 jours ; un ticket vit au plus 7 jours). Un navigateur qui ouvre la connexion
du WebSocket anonyme en reprenant la session TLS de la page présente un ticket émis sur une connexion de la
session de compte. Un serveur malveillant (qui tient Caddy) relie alors les deux connexions **avec certitude**,
ce que l'adresse IP et l'heure ne permettent pas : même derrière un NAT partagé par beaucoup de personnes, même
après un changement d'adresse (autre réseau, téléphone qui passe du Wi-Fi au mobile), et tant que le
navigateur réutilise des tickets de cette chaîne, jusqu'à 7 jours selon le navigateur. Le couper est possible :
`apps.tls.session_tickets.disabled` dans la configuration JSON de Caddy (le Caddyfile n'a pas cette option ;
passer Caddy en JSON, ou un module, ou une autre option à venir). Coût : une poignée de main TLS complète à
chaque nouvelle connexion (pas d'aller-retour de plus en TLS 1.3, le 0-RTT étant déjà coupé ; certificat
envoyé et signature calculée à chaque fois, quelques kilo-octets et un peu de calcul côté serveur). Non fait
dans la tâche 7 (décision du contrôleur : Caddy reste en Caddyfile) ; à trancher par le propriétaire.

## 12. Offres et paiement

- **Gratuit** : tout ce qui touche à la confidentialité et à l'échange (messages, tous les minuteurs, groupes de
  200, appels de groupe à 8, fichiers de 5 Go, 5 Go en attente par compte).
- **Abonnement** (décision du 14 décembre) : 7,99 € pour 30 jours, 59 € pour un an, sans renouvellement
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

- **Garder** : moteur MLS et suite 0x004E, trame fixe, relais ordonné, fichier de conversation chiffré et reprise
  après redémarrage, pièces chiffrées par segments, compte par passkey et coffres, jetons aveugles, TURN, limites
  HMAC du jour, modération (tableau de bord), « Envoyer par lien » sans compte.
- **Changer** : credential MLS, clés de trame (tirées du groupe, plus du lien et du mot de passe), un WebSocket
  par appareil, rétention (30 jours, plus 24 h), coffre privé (contacts, blocages, conversations : nouvelle
  version du JSON, l'ancienne lue puis réécrite).
- **Disparaît** : salons par lien et mot de passe, **pour tous, avec ou sans compte** (décision du 14 décembre ;
  création désactivée, salons en cours laissés finir, puis code retiré), sièges numérotés, Argon2 du mot de passe de salon, Plus et Pro, OxaPay, `comptes_pass`.

## 14. Ordre de construction (chaque étape validée avant la suivante)

1. **Identité** : clé de compte dans le coffre, clé d'appareil certifiée, credential MLS, code de sécurité ;
   vecteurs communs.
2. **Annuaire et demandes** : recherche sans session, boîte de demandes, KeyPackages, demande / acceptation /
   refus / blocage, QR ; tests « le serveur ne voit rien ».
3. **Transport** : boîtes anonymes, connexion unique, `SHC4`, rétention 30 jours, point de reprise.
4. **Conversations à deux** sur le site (banc d'essai), puis **groupes** (200), puis changement de téléphone.
5. **Fichiers 5 Go**, **appels** (à deux, puis groupe de 8).
6. **Signaler, bloquer, supprimer le compte** ; nouvel accueil.
7. **Paiement** (offre Confort) ; règles du projet mises à jour.
8. **Apps** (FFI Rust, Flutter, notifications, achat intégré).

## 15. Laissé au constructeur

Détails de format (encodage des certificats, des invitations QR, des demandes), noms des routes, taille des
lots de KeyPackages, période du point de reprise, valeurs exactes des limites par jour, découpage en commits ;
à fixer dans le plan, avec vecteurs de test communs pour tout ce qui passe entre le moteur, le site et les apps.
