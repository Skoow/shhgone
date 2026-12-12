# Reste à faire (tenu à jour : on retire ce qui est fait)

Mis à jour le 12 décembre 2026.

## 1.0.8 : avancement (lots validés en captures par le propriétaire)
Décisions du 12 décembre : travail sur `main` ; push après chaque lot validé, tests seulement à la fin
(suite complète et CI avant l'étiquette) ; barre du bas en ordre fixe (Nouveau, Partages, Salons,
Compte, Déconnexion) ; un nouvel arrivant dans un salon ne lit pas les messages d'avant son arrivée.
Captures : `web/ui-e2e/revue.spec.ts` (SHH_REVUE=1).
- [x] Lot 1 (accueil, cadre) : composant « i » commun (`.info-note`, base.css) ; « Basique » ; phrases sous
  les offres retirées ; « Mode nuit » / « Mode jour » ; pseudo en rectangle avec avatar et badge de
  l'offre ; menu mobile (fermeture en touchant ailleurs, même fond que la barre) ; « La vie d'un lien »
  en texte seul ; pied de page seulement sur l'accueil, les pages d'information et chez le
  destinataire, en 3 colonnes centrées à libellés courts sur téléphone ; page Offres sans tableau en
  double sur téléphone ; offres de l'accueil réduites sur téléphone ; « Hors de notre portée » simplifié
  sur téléphone ; Compte en liste de réglages sur téléphone ; « Mes capacités » sans répétition ;
  barre du bas toujours en bas de l'écran (elle se calait sur #app, conteneur CSS).
- [x] Lot 2 (créer un partage, Lien prêt, Partages) : carte de l'offre en haut (« 2 Go par partage »),
  types acceptés sous le titre, mot de passe régénéré dans son champ, résumé des options en bas,
  « Ajouter » trié, nettoyage confirmé au centre ; Lien prêt : « ● Actif encore 12 h · jusqu'au … »
  sans « i », une seule phrase de conseil, « Copier le lien de gestion » centré ; Partages : sans
  phrase ni « Nouveau partage », plus de badge « En cours »/« Terminé », une rangée En cours/Terminés
  avec un petit ↑ Envoyés / ↓ Reçus ; « Lien prêt » attend la fin de l'animation du scellement.
  Retouches validées : composeur sur toute la hauteur du téléphone (mesure de --app-h corrigée) ;
  Lien prêt tout centré (pastille, titre, ligne de fin dessous ; boutons dans la carte du lien) ;
  Partages : envoyés et reçus ensemble (icône ↑ / ↓), volets En cours · Ouverts · Terminés,
  plus de « Retirer de la liste », boutons alignés. Ordinateur : deux colonnes, « Chiffrer et envoyer »
  plus léger au pied des options, offre en une ligne dessous, plus de bouton « Salon » ; résumé des
  options et phrase « Sans mot de passe » retirés du pied (répétitions) ; « Suivi et suppression »
  refait (tuile du lien de gestion, Supprimer et Nouveau partage en bas).
- [x] Lot 3 (compte) : clé de récupération expliquée directement (sans « À quoi sert-elle ? ») ;
  le reste du compte fait au lot 1.
- À reparler plus tard (demande du propriétaire du 12 décembre, rien de décidé) : évolution du service
  (particuliers ou professionnels, liens entre Partages et Salons, contacts, conversations à deux).
- [ ] Lots 4 à 9 : salons, appels, bugs des salons, messagerie phase 2, port 443, tests complets.
- À revoir aux tests de la fin : tests qui attendent l'ancien interrupteur du thème (role=switch),
  l'ordre alphabétique de la barre du bas, le pied de page sur toutes les pages, les phrases sous les
  offres (`data-offers-pieces`), le schéma de « La vie d'un lien », les vues Envoyés / Reçus et « Retirer de la liste » de Partages (`data-vues`,
  `data-share-remove`, clés `shares.vue.*`, `shares.recus.empty.*`), le volet « Ouverts », `data-pw-off` et le résumé du pied (ordinateur), le bouton « Salon » de l'envoi, les badges des cartes de Partages
  (`data-share-tag` en-cours/termine), la ligne de fin de Lien prêt (Deadline, Tip, « Quand »), les
  clés i18n devenues inutiles (`ready.col.when`, `ready.selfdestruct`, `ready.left`, `shares.tag.on/off`).

## Version 1.0.6 (correctif d'installation)
L'installation de la 1.0.5 s'est arrêtée le 10 décembre : « ARRÊT : des fichiers ont changé ».
Rien de suspect : les 328 fichiers changés sont ceux de la mise à jour, mais le contrôle n'en listait
que 200 et ne pouvait donc pas accepter les 128 autres (corrigé : `integrite.sh verifier
--sans-courriel` liste tout). Le site tourne toujours en 1.0.4. **Ne pas lancer `urgence.sh
integrite`** pour ce cas : il prendrait la mise à jour pour une compromission.
L'étiquette `web-v1.0.5` reste en place, sans être installée.

Commandes, dans l'ordre (serveur : en root, `sudo -i`, dans sa propre fenêtre SSH) :
1. Fait le 10 décembre : copie du dépôt remise sur la 1.0.4, droits de tous les fichiers du dépôt remis
   à ceux de git (644 et 755 ; les 0600 venaient de la 1.0.1), base d'intégrité refaite avec la liste
   exacte, contrôle « rien de changé » ; `SHH_VOLUME_UUID` ajouté (base `ea5c-9ebe-86af-d8aa`) ;
   `/root/attendu-1.0.4` supprimé ; versions du système notées dans `deploy/README.md`.
2. PC (`C:\Users\Skoo-PC\shhgone`), commit `1893fa474d64300c5200af0ef7bd6056d4bcb1b1` (CI verte, tests navigateur compris) :
   `git fetch origin`, `git tag web-v1.0.6 1893fa474d64300c5200af0ef7bd6056d4bcb1b1`, `git push origin web-v1.0.6`.
3. Serveur : `cd /opt/shhdrop && git fetch origin && deploy/maj.sh 1.0.6 1893fa474d64300c5200af0ef7bd6056d4bcb1b1`.
4. Serveur, après l'installation :
   - facultatif : jeton GitHub du rapport du lundi, `deploy/README.md` « Jeton GitHub en lecture
     seule » étapes 1 à 5, puis `cd /opt/shhdrop && deploy/secret.sh alerte_github_jeton` (saisie masquée) ;
   - e-mail d'essai : `/opt/shhdrop/deploy/alerte.sh --essai` ;
   - `reboot` au moment choisi (règles d'audit) ; l'e-mail « le serveur a redémarré » qui suit est normal.

## 1.0.7 : correction des appels (11 décembre)
Commit `7fcb17e9259952b4c8fb71a1237cae65a4bd69ac` : appels ouverts sans paiement, et Go 1.27.5 (correctif de
sécurité GO-2026-7052). CI verte : contrôle du push, tests navigateur des appels (job `appels`) et test
« production : paiement fermé ».
1. PC (`C:\Users\Skoo-PC\shhgone`) : `git fetch origin`, `git tag web-v1.0.7 7fcb17e9259952b4c8fb71a1237cae65a4bd69ac`,
   `git push origin web-v1.0.7` ; attendre que le workflow `release` soit vert (onglet Actions).
2. Serveur (root) : `cd /opt/shhdrop && git fetch origin && deploy/maj.sh 1.0.7 7fcb17e9259952b4c8fb71a1237cae65a4bd69ac`.
3. Vérifier : `deploy/etat.sh` doit dire « appels annoncés par le site : ouverts » ; puis appel réel entre deux
   appareils, après un rechargement et depuis la page Salons.
4. Puis l'étape 4 ci-dessus (e-mail d'essai, `reboot`).

## E-mails sans répétition (11 décembre, fait)
- [x] Retour du propriétaire sur l'e-mail de connexion SSH : titre plus répété dans le corps (l'objet le
  donne), phrase de reconnaissance en haut à droite de la gravité, pas d'état du site ni de résumé pour une
  connexion SSH, heure seulement dans les détails (plus dans l'objet), une seule consigne sans « 1. »,
  consigne raccourcie (renvoi au README retiré : la commande suffit). Modèle commun : tous les e-mails.

## Retours du propriétaire sur la 1.0.6 (10 décembre, à faire plus tard, rien de codé)
Règle générale : **ne jamais se répéter** sur le site (même information dite deux fois sur une page). Passer
toute la page d'accueil, puis le compte et les salons, pour retirer chaque répétition.

Page d'accueil :
- [ ] « La vie d'un lien » : retirer l'encadré « À l'échéance, plus aucune ouverture : le contenu chiffré est
  effacé du serveur » (redit ce qui est au-dessus). La partie entière plaît peu au propriétaire : à revoir.
- [ ] Mobile : alléger toute la page (trop de contenu) ; animation de « La vie d'un lien » avec moins de
  cases d'ouverture, pour ne pas déborder.
- [ ] Offres : renommer l'offre « Gratuit » en « Basique » (partout : accueil, compte, offres ; « Basic » en anglais).
- [ ] Offres : retirer les deux phrases sous les cartes (« Pour tous : chiffrement de bout en bout,
  10 ouvertures… » et « Fichiers dans les salons : 2 Go (Gratuit), 6 Go (Plus)… »).
- [ ] Pied de page : le bouton « Mode nuit » devient « Mode jour » une fois le thème sombre choisi (et inversement).

En-tête :
- [ ] Compte (en haut à droite) : pseudo dans un rectangle qui le fait ressortir, avatar à sa gauche, petit
  badge du nom de l'offre en haut à droite du pseudo.

Compte :
- [ ] Clé de récupération : afficher directement le texte d'explication, sans le titre « À quoi sert-elle ? ».
- [ ] Mes capacités : retirer les répétitions (ex. « Salons : 1 salon créé par jour » dans « Limites fixes »
  redit « Salons créés aujourd'hui 0 sur 1 ») ; présentation plus courte.

Salons :
- [ ] Ouverture de « Salons » sans session : fond uni (blanc ou noir selon le thème), seulement la demande de
  passkey au centre ; une fois confirmée, l'interface s'affiche, sans la carte de passkey en haut à gauche.
- [ ] Barre du pseudo (avatar, pseudo, réglages) toujours fixée en bas à gauche de la colonne.
- [ ] Liste : salon terminé, afficher à droite la date de fin au lieu de « Terminé » (aujourd'hui « Terminé »
  apparaît deux fois par ligne).
- [ ] Liste : retirer les filtres « Tous / Non lus / Créés par moi » ; tout afficher au même endroit.
- [ ] Fenêtre « Invitez » : « Afficher le QR code » et le QR centrés dans la fenêtre.
- [ ] Ordinateur : boutons Fichiers en haut à droite de la conversation, avec Téléphone et Vidéo ; le menu ⋮
  déplacé dans la colonne de gauche (sur la ligne de la conversation), et non plus à droite de la conversation.
- [ ] « Mettre en sourdine » : option du menu ⋮ de la conversation (colonne de gauche).
- [ ] Logo de Shhgone en haut à gauche, à côté du titre « Salons ».
- [ ] Chiffrement, visible par tous les membres : cadenas à côté du nom du salon dans l'en-tête de la
  conversation ; un clic ouvre une petite fenêtre « Chiffrement de bout en bout » avec les codes de
  vérification de chacun et une ligne courte (« Mêmes codes de vive voix = personne d'autre n'écoute »).
  Les codes quittent les paramètres du salon.
- [ ] « s'efface dans » : dans la colonne de gauche, sur la ligne du salon (petit sablier et temps restant à
  droite, à la place de l'heure du dernier message quand il reste moins d'une heure ? à trancher à la mise en
  page) ; dans la conversation, **à droite du nom du salon** dans l'en-tête (retour du 11 décembre).
- [ ] Qui est en ligne : petite interface soignée (avatars et pseudos des membres en ligne), pas seulement
  « 2 en ligne ».
- [ ] Paramètres du salon : retirer la ligne « s'efface dans … » en haut (déplacée, ci-dessus) ; retirer « Couper le son des nouveaux messages » (passe dans le menu ⋮ de la conversation,
  « Mettre en sourdine ») ; retirer les textes « Comparez ces codes de vive voix… », « En savoir plus » et
  « Le code du créateur prouve… » (les codes passent dans la fenêtre du cadenas, ci-dessus) ; « Effacement après lecture » plus compact, choix courts (« 1 min », « 5 min », « 1 h » :
  reprendre les valeurs existantes) ; « Nouveau lien d'invitation » déplacé dans la fenêtre « Invitez ».
- [ ] Ordinateur, en-tête de la conversation : avatars des membres en ligne sous le nom du salon, et « N en ligne » sur une ligne en dessous.
- [ ] **Bug** (capture du 10 décembre, 22 h 19) : même compte ouvert dans un salon sur l'ordinateur, puis sur
  le téléphone. Le téléphone affiche « Vous êtes revenu : les messages envoyés avant votre retour ne peuvent
  pas être relus sur cet appareil », aucun message, et « Doucement : envoi repris dans 1 s » en boucle.
  Piste : les deux appareils prennent la même place (siège) et se remplacent l'un l'autre à chaque
  reconnexion, ce qui déclenche le frein d'envoi. À reproduire (test à deux navigateurs, même compte), puis
  décider : une place par appareil, ou le second appareil prévient que le salon est ouvert ailleurs.
- [x] **Bug, corrigé en 1.0.7** (10 décembre, 1.0.6 en service, relais d'appels OK selon `etat.sh`) : « Les appels sont fermés sur
  ce service pour le moment ». Entré par le lien d'invitation : appel possible une fois ; après rechargement,
  plus possible ; ouvert par la page Salons : jamais possible. Piste : la reprise d'un salon (rechargement,
  liste Salons) prend `appels` dans `GET /api/status` (`appelsDuServeur`, `salon.svelte.ts`) au lieu de
  l'entrée (`calls`). **Cause trouvée** : en production `/api/status` répond `"appels":"ferme"` car
  `server/internal/api/api.go` (`offres.appels`) exige `sal.Paiement != nil`, et le paiement est désactivé en
  production (`SHH_PAIEMENT` à 0 dans `compose.yaml`) ; l'entrée, elle, ne demande que le relais
  (`salonAPI.appels()`). Correction : `offres.appels` = salons et relais seulement (comme `calls`, README §14 :
  « paiement ouvert ou non »), test Go du statut sans paiement, puis essai des trois chemins (lien, rechargement,
  page Salons).
  Fait (11 décembre) : correction de `offres.appels` ; test Go du statut sans paiement ; test navigateur
  « production : paiement fermé » (`appel.spec.ts` : statut, rechargement, l'appel sonne et se décroche), qui
  échoue sans la correction ; job `appels` de `ci.yml`, lancé par chaque étiquette de version (`release.yml` ne
  signe rien s'il échoue) ; `deploy.sh` et `etat.sh` vérifient que le site annonce les appels ouverts.
  À faire par le propriétaire après l'installation : appel réel entre deux appareils, après un rechargement et
  depuis la page Salons.
- [ ] **Bug** (capture du 11 décembre, 1.0.7) : retour dans un salon de la veille, « Vous êtes revenu : les
  messages envoyés avant votre retour ne peuvent pas être relus sur cet appareil ». Règle (salon v3 §5.3,
  décision du 6 décembre) : un membre qui revient retrouve tous les messages encore en vie (24 h au plus) ;
  cette ligne est le repli (état de l'appareil absent, illisible, siège pris ailleurs ou état en retard).
  Trouver lequel (même compte sur un autre appareil entre-temps ? redémarrage du serveur ?), le reproduire
  par un test, corriger. Lié au bug « même compte sur deux appareils ». Question au propriétaire : un
  nouvel arrivant (pas un retour) doit-il lire les messages d'avant son arrivée ?
- [ ] **Bug appels en vrai** (11 décembre, 1.0.7 en service) : iPhone Chrome appelle, Firefox sur PC ne voit pas la
  carte « Décrocher » et ça sonne sans fin chez l'appelant ; iPhone Firefox ↔ iPhone Chrome : ne marche pas
  non plus. Premier appel du jour, page ouverte, un seul appareil chacun. Au labo, tout passe (WebKit ↔
  Firefox, 11 décembre, et toute la matrice) : la cause est propre aux vrais appareils ou à la production.
  Pistes : file d'envoi bloquée après une reprise (rien n'est chiffré avant le Commit de renouvellement),
  frein d'envoi, minuteries d'iOS. Essai de bout en bout contre la production à faire. Firefox à ajouter
  à la matrice de la CI.
- [x] **Image de l'appel coupée** (11 décembre : « la vidéo ne voit pas bien ma tête, le carré est trop petit,
  il faut pencher le téléphone ») : corrigé sur `main` pour la 1.0.8. Deux coupes : la caméra était demandée
  en largeur (640 × 360) ; un téléphone tenu droit filme en hauteur, le navigateur découpait un carré au
  milieu (prouvé : 360 × 360 au lieu de 360 × 640). Puis la tuile 16/9 recoupait ce carré en bande.
  Maintenant : image demandée dans le sens de l'écran ; tuile à la forme réelle de l'image (rien de coupé) ;
  à deux, l'image de l'autre en grand et la nôtre en vignette dans son coin. Test `appel.spec.ts` « image
  en hauteur » (caméra factice en hauteur, téléphone et ordinateur, captures `appel-duo-hauteur-*`), qui
  échoue sans la correction. À essayer sur vrais téléphones avec l'essai des appels. Reste : téléphone
  tourné en cours d'appel (l'image garde le sens du début) ; même réglage en largeur pour les photos et
  vidéos prises dans un partage (`web/src/media/capture.ts`), à vérifier sur téléphone.
- [ ] **Boutons de l'appel sur deux lignes** (demande du 11 décembre) : en haut Micro, Caméra, Haut-parleur,
  Son ; dessous Ajouter, Raccrocher (rangement à revoir si besoin, mais toujours sur deux lignes).
  « Haut-parleur » passe le son de l'écouteur au haut-parleur (voir ci-dessous) ; « Son » coupe le son
  des autres (muet), ce que ne fait pas le bouton « Son » actuel (choix de la sortie audio). Où placer
  « Retourner » (caméra), à proposer. Captures téléphone et ordinateur.
- [ ] **Son de l'appel par l'écouteur** (demande du 11 décembre) : sur téléphone, le son sort par défaut de
  l'écouteur (en haut), le bouton « Haut-parleur » le passe sur le haut-parleur (mains libres). iPhone :
  `navigator.audioSession` (WebKit) ; Android : à vérifier ; à essayer sur vrais appareils.
- [ ] **Sonnerie débloquée** : son activé au premier geste dans le salon, sinon mention « Touchez pour
  activer la sonnerie ». Page fermée : impossible sans notifications push (tiers : Apple, Google) ; décision
  du propriétaire attendue.
- [ ] Historique des salons : « Effacer l'historique » (ou retirer un salon terminé) sur un appareil efface aussi
  sur tous les autres appareils du compte, sans attendre (par la liste de salons chiffrée du compte, déjà
  synchronisée : le serveur ne voit toujours rien ; les appareils ouverts la relisent aussitôt).

## Retours du propriétaire du 11 décembre (mobile surtout, à faire plus tard, rien de codé)
Contenu de la 1.0.8 (décision du propriétaire du 11 décembre) : ces retours, les deux bugs ci-dessus, les e-mails sans
répétition (déjà sur `main`) et le passage des appels sur le port 443 (plus bas). Décision du 11 décembre (modifiée le même jour) : la 1.0.7 ne corrige que les appels fermés, avec les tests
navigateur des appels seulement ; tous les autres retours des 10 et 11 décembre (et les deux autres bugs
ci-dessus) partent ensemble dans la 1.0.8.
Consigne générale (règle « Interface » de `docs/regles-projet.md`) : avant de coder la 1.0.8, passer **tout le
site** en revue, écran par écran, sur téléphone et sur ordinateur (captures), et lister ce qui se répète, ce
qui est en trop, les fenêtres et étapes à supprimer, les textes à raccourcir ; puis tout harmoniser. Les
points ci-dessous en font partie, la liste n'est pas limitative.

Accueil et cadre du site :
- [ ] « La vie d'un lien » : l'image et le texte dessous font un gros pavé, surtout sur mobile ; l'animation
  n'apporte rien : simplifier, texte seul si c'est mieux (au choix de la conversation).
- [ ] Menu mobile ouvert : se ferme quand on touche ailleurs sur la page.
- [ ] Menu mobile : même couleur de fond que la barre de titre, en haut de page comme après défilement
  (aujourd'hui un écart de teinte).
- [ ] Barre du bas sur mobile : « Nouveau » tout à gauche, « Compte » à côté de « Déconnexion »
  (Nouveau, Partages, Salons, Compte, Déconnexion).
- [ ] Pied de page mobile : revoir les menus, réduire l'espace du bas (nom du site, © et version).

Créer un partage :
- [ ] Mobile : vide sous la carte de l'offre (capture du 11 décembre, 9 h 22) à supprimer.
- [ ] Carte de l'offre : « 2 Go » (taille d'un partage) à côté d'une barre « 0 Go sur 4 Go » (envois du jour)
  paraît illogique : rendre clair (taille par partage, envois par jour), sans répétition.
- [ ] Capacités (« Photo, vidéo, vocal, note ou fichiers », taille) : en petit, toujours en haut de la zone,
  aussi une fois un fichier ajouté.
- [ ] Menu « + » en bas à gauche : retirer « Salon » ; entrées en ordre alphabétique.
- [ ] Options : la phrase « 3 ouvertures au plus, pendant 12 h… » simplifiée (« maximum », pas « au plus »),
  en plus petit, en bas, juste avant le bouton de fin.
- [ ] Mot de passe : « Générer un autre » intégré dans le champ du mot de passe ; retirer le texte dessous.
  Le mot de passe s'affiche aussi sur la page « Lien prêt », avec le lien.
- [ ] Nettoyer : en ouvrant « Détails », l'icône du fichier et le ⋯ ne bougent plus ; détails résumés et plus
  clairs ; fenêtre « Nettoyer » centrée comme « Tout supprimer », texte bien plus court ; texte des détails
  d'un élément non nettoyé résumé.
- [ ] « Chiffrer et envoyer » : animation de la page qui s'ouvre sans saccade.

Lien prêt :
- [ ] Retirer « Copier » sur la ligne du lien (redit « Copier le lien » juste dessous).
- [ ] « Se termine le … (dans 12 h) » et son paragraphe : retirés, l'échéance va en haut, à côté de « Lien prêt ».
- [ ] Bas de page (lien de gestion, suppression, nouveau partage) : refait, plus joli et mieux intégré.
- [ ] Textes d'information (« Sans mot de passe, quiconque a ce lien… », etc.) : en italique, dans un petit
  bloc avec une icône « i » soignée, au lieu de phrases posées n'importe où ; **le même composant partout**
  sur le site.

## En cours (code)
- [ ] Messagerie des salons, phase 2 (demandes du propriétaire du 10 décembre, choix techniques délégués) :
  - tous les salons de la liste restent connectés, un WebSocket par salon (décision du
    propriétaire du 10 décembre : une connexion commune relierait les salons d'une personne aux
    yeux du serveur). Fait : 32 WebSocket par adresse (au lieu de 8), 64 par /48. Reste : le site
    garde tous les salons connectés, ceux en arrière-plan allégés ;
  - un appel qui sonne quel que soit le salon ouvert, et bandeau « Appel en cours » ;
  - non-lus en direct : pastille avec le nombre sur la ligne de chaque salon, dans la colonne de
    gauche (logo, nom du salon, membres) ; pas dans le titre de l'onglet ;
  - notifications pendant que le site est ouvert : « Nouveau message » par défaut ; réglage pour
    montrer le nom du salon, sa photo et l'auteur ; jamais le texte du message ;
  - « 1/3 lu », Rechercher, thème dans ⚙.
- [ ] **1.0.8** (décision du propriétaire du 11 décembre : tout dans la 1.0.8, avec la refonte de l'interface et les
  e-mails sans répétition). Tout sur le port 443, une seule adresse IP (demande du propriétaire du 10 décembre) : appels
  ET HTTP/3 sur l'UDP 443, ports 3478 et 49160-49999 fermés de l'extérieur ; restent 22, 80, 443.
  Tri des paquets dans le noyau (nftables, déjà utilisé), pas de programme maison sur le chemin :
  le premier paquet d'un flux UDP 443 décide (deux premiers bits à 00 : STUN, vers le relais ;
  sinon QUIC, vers Caddy), puis tout le flux suit (conntrack) ; l'adresse d'origine est gardée.
  À prouver par des tests : HTTP/3 et appels ensemble, limites par adresse intactes, trafic entre
  deux relais dans le serveur, essais sur vrais appareils. Secours TCP 443 pour les appels
  (réseaux sans UDP) : module Caddy `caddy-l4`, seulement après revue de chaîne d'approvisionnement.
  Validé par le propriétaire le 10 décembre (nftables pour l'UDP, caddy-l4 pour le secours TCP).
  HTTP/3 partout où le navigateur le prend : pages, fichiers, envois et réceptions des partages
  (vérifier l'annonce Alt-Svc et le repli HTTP/2). Connexion des salons : WebSocket ne passe pas
  en HTTP/3 dans les navigateurs ; WebTransport seulement s'il marche dans TOUS les navigateurs
  (Safari compris), sinon WebSocket gardé (même règle que le post-quantique des appels).
- [ ] Relancer la matrice d'appels (Chromium, WebKit, Firefox) avec le wasm reconstruit.

## Prochain chantier (après validation du propriétaire)
- [ ] Couche post-quantique SFrame sur les appels : reportée à une prochaine version (décision du
  propriétaire, 9 décembre). Seulement si le choix marche dans TOUS les navigateurs (Brave, Firefox,
  Chrome, Safari, Edge ; PC, Mac, iPhone, Android) ; sinon, on ne la met pas. Conception à reprendre.
- [ ] Masquer quand on parle : retirer `ssrc-audio-level` et passer Opus en débit constant. Même
  condition : reporté, seulement si compatible avec tous les navigateurs.

## À décider par le propriétaire
- [ ] Bibliothèque de chiffrement SFrame : nouvelle exception à la règle « aucune crypto maison ».
- [ ] Barre du bas sur téléphone : ordre fixe (recommandé) ou alphabétique.
- [ ] « Nouveau partage » en bouton à part, hors du menu alphabétique (recommandé).
- [ ] Audit, points faibles :
  - drapeau `vocal` visible du serveur ;
  - le test bloquant des pièces doit passer par le vrai format.

## Code serveur restant
- [ ] Facultatif : journal des suppressions côté serveur.

## Tâches du propriétaire (serveur et essais)
- [ ] Sauvegardes : rétention de 30 jours chez le fournisseur de stockage.
- [ ] OxaPay : aucune clé de retrait, 2FA, liste blanche.
- [ ] Commandes du serveur pour la 1.0.6 : voir « Version 1.0.6 » en haut.
- [ ] Essais d'appels sur de vrais appareils : `docs/suivi/essais-appels.md`, entre iPhone, Android, Windows,
  Mac, Chrome, Safari, Firefox, Edge et Opera.
- [ ] QR : essai de lecture avec l'appareil photo d'un iPhone et d'un Android.
