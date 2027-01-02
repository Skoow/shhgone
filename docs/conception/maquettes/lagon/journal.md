# Journal de la maquette de l'app (depuis le 22 décembre 2026)

Choix faits sur la maquette, entrée par entrée ; en cas d'écart, la plus récente prime. Présentation : `LISEZMOI.md`.

29 décembre 2026 : caméras du trajet et « Par lien » retirés (D42-203) ; ce qui en est dit plus bas est l'historique.

- **L'idée** : la voix est un ruban de soie. Il s'enroule en S (« shh »), sa fin s'effile et disparaît (« gone »).
- **Le même ruban partout** (`soie.js`, WebGL sans bibliothèque ; à refaire avec les shaders de Flutter dans les apps) :
  ouverture, en-têtes, fonds, anneau qui suit la voix en appel, photo par défaut d'un compte. Les vocaux se lisent comme
  un ruban ; un message effacé disparaît sur lui-même, de gauche à droite, sans couleur (dix versions dans `effacements/`).
- **Verre** (`verre.js`) : barres, boutons, menus et feuilles flottent en verre à la manière d'Apple. Les bords ne
  déforment le fond que dans Chromium ; ailleurs, flou et reflets. Dans l'app iPhone : le verre du système.
- **Trait du minuteur** : bord du bas de la bulle, se resserre vers le centre, change deux fois de couleur ; il suit une heure de
  fin fixe, donc ne se recharge jamais quand on quitte puis rouvre la discussion.
- **Réactions** accrochées sous la bulle, du côté du centre, sans jamais couvrir le trait ; heure et coches cerclées, toujours en bas à droite ; coches lues, réactions, trait et compteurs ont une couleur à eux.
- **Toucher la photo en haut d'une discussion** : effacement de mes messages, notifications, thème, code de sécurité,
  tout effacer, bloquer (quitter pour un groupe), signaler. Le « + » ne sert qu'à envoyer : photos, document,
  position (en direct pour une durée, ou un point fixe), contact, rendez-vous sûr, et sondage dans un groupe ; l'appareil photo et le micro
  sont deux boutons à part, à droite de la barre.
- **Demandes de contact** : une ligne par personne, accepter ou refuser ; la toucher ouvre sa demande : photo, mot, Accepter, Refuser, Bloquer.
- **Écrans de l'étape 2** (`ecrans.js`, lancés par `lancement.js`) : groupe (créer, gérer, demandes d'entrée, lien,
  sondage), document (« Télécharger ? », ouvert puis effacé), photo à vue unique, position, contact à ajouter avec
  quelques mots, appel entrant, réduit et sans réponse, confidentialité, notifications, verrou (Face ID, sinon le code du téléphone), « Tout effacer »,
  compte, création de compte, nouveau téléphone, brouillons, messages non vus à renvoyer. En bas des Réglages,
  « Pour essayer la maquette » ouvre ceux qui n'arrivent pas par un geste.
- **Logo** : le ruban en S est refusé (22 décembre). `logos/index.html` montre quatre logos sobres ; le
  propriétaire retient le deuxième, « le S », sur bleu nuit. Ouverture (`ouverture.js`, `ouverture.css`) : le nom
  devient le S, de gauche à droite, sans couleur ; puis l'écran se retire de gauche à droite. Dessin par la
  carte graphique (WebGL 2). Pas de logo dans les pages de travail : ouverture, verrou, création de compte, QR code, bas des Réglages. Le nom part en fumée, la fumée se
  condense en S ; sur un papier
  peint d'éléments de sécurité (repris du pied de page du site) que le souffle éclaire en passant ; clair le jour, bleu nuit en thème sombre.
- **Fonds** (`dessins.js`) : un socle de dessins communs et un choix propre à chaque thème, sur la soie, derrière les
  conversations ; un réglage les coupe. Le même semis sert à l'ouverture.
- **Couleur de l'app** : le bleu-vert « Lagon » est refusé (22 décembre). Cinq propositions : Encre, Mûre, Cuivre,
  Minuit, Orchidée (`couleurs/index.html`, ou les ronds en haut de la maquette ; Minuit par défaut en attendant).
- **Réaction** : dans la bulle, sur le côté du centre. **Répondeur** : dans la discussion, en tête du vocal.
- **Message protégé** : un seul contenu ; il s'ouvre dans sa bulle, qui devient vert pâle. Trois marques montrent les essais : une croix par échec, un point plein par essai restant. Chez l'expéditeur, la bulle reste fermée ; un toucher la rouvre.
- **Douze thèmes**, pour l'app ou une seule discussion : couleurs et tombé de la soie changent, rien d'autre.
- Mouvement réduit demandé par l'appareil : S fixe, aucun balayage.
- Écriture : Onest (OFL). Icônes : Phosphor (MIT). Émojis : les nôtres, dessinés par `../outils/emojis.cjs` (qui écrit `emojis.js`), mains comprises
  (`mains.cjs`, D42-224).
  La photo et la vidéo d'exemple sont dessinées par le code.
- 24 décembre, trajet simplifié (le propriétaire demande une présentation plus belle et plus simple) : remplace la présentation de la ligne « relecture du
  trajet » ci-dessous, la lecture reste la même. Sur la carte, quatre choses seulement : tout le chemin en un seul bleu pâle (même épaisseur,
  plus de pointillés par mode) ; le bleu plein qui repasse dessus jusqu'au point ; un point, rond bleu avec le pictogramme du mode, sans
  photo, bec ni étiquette ; les deux bouts : départ de la période en rond creux, arrivée en pastille verte. Un arrêt est un petit point
  plein, qu'on peut toucher. Tout le reste se lit dans le panneau, en deux lignes courtes : ce que fait la personne (« À vélo »,
  « Arrêté 6 min », « Arrivé à 17:34 » en vert, « En route » sans vert si elle bouge encore), puis l'heure et le lieu (« Jeu. 17:16 · Gare »,
  « 12 rue des Tilleuls »). Les adresses sont trouvées par le téléphone, jamais par notre serveur (dit dans le « i »). Caméras masquées
  derrière le bouton à contour « Caméras 4 » ; affichées : petites marques, rond plein (liste de la ville) ou pointillé (signalée, non
  vérifiée), pâles tant que le point n'y est pas passé ; en toucher une donne son lieu, l'heure de passage et sa source dans le panneau.
  Panneau : l'instant, la période, lecture + curseur + vitesse, « Caméras » et « Enregistrer ». Le nom n'y est plus : il est dans le titre.
  Lieux, adresses et caméras restent des exemples inventés.
- 26 décembre, réponses du propriétaire (D42-164 à D42-176) : verrou (tout de suite, 15 min, 1 h, 6 h, jamais), « Vu » coupable, photo
  enregistrée dite dans la conversation, marque « Jetable » (demande d'Inès), onglet « Carte » si une position est partagée, alerte quand
  on regarde ma position (essai : bas de Réglages).
- 26 décembre (décisions du propriétaire, D42-162 et D42-163) : valider à gauche, refuser à droite, partout ; messages système refaits :
  une ligne (`sys`) ou une carte (`grave`), qui restent dans la conversation. Essais : bas de Réglages, « Lina change de téléphone ».
- 24 décembre, mouvement (demande du propriétaire : des transitions partout, toujours à plat) : un seul système, dans `style.css` et `app.js`.
  Trois durées : `--t1` 120 ms (réponse au doigt, sorties courtes), `--t2` 200 ms (changement d'état : menu, annonce, pastille, fondu),
  `--t3` 300 ms (une surface qui se déplace : écran, feuille, photo, ligne de liste). Deux courbes : `--vite` (décélère : entrées et
  déplacements) et `--file` (accélère : sorties). Toutes les anciennes durées du fichier sont ramenées à ces trois-là ; exceptions voulues :
  le balayage d'un message effacé chez les deux (520 ms), le rappel du message épinglé, les horloges (minuteur, positions, relecture).
  Règles : (1) la réponse est immédiate, l'app est dans son nouvel état dès le toucher ; ce qui sort finit son mouvement dans un calque à
  part (`.fant`, `sort()`), qu'on ne peut ni toucher ni compter ; (2) les barres ne bougent pas : dans un changement d'écran seul le contenu
  glisse, entre la barre du haut et celle du bas ; (3) sens du geste : on avance vers la droite, on revient vers la gauche, d'un onglet à
  l'autre dans le sens de la barre, un appel grandit sur place ; (4) rien ne saute : une liste qui se réordonne ou perd une ligne fait
  glisser les autres (`glisseVers`), une bulle qui change de taille passe de l'ancienne à la nouvelle (`grandit`) ; (5) uniquement
  `transform` et `opacity`, sauf la hauteur d'une bulle ou d'une ligne qui se referme ; (6) mouvement réduit : rien ne bouge (durées à
  0,01 s, animations de script sautées). `?fixe` dans l'adresse fait pareil, pour les captures et les tests.
  Transitions : onglets (la goutte glisse par `transform`), entrée et retour d'une discussion et des sous-pages, appel et retour, feuille
  (montée, descente, voile ; une feuille qui en remplace une autre ne redescend pas, son bord va à la nouvelle hauteur), menu d'une bulle
  (sort du coin le plus proche, repart en 120 ms), message envoyé ou reçu (chacun depuis son côté), message effacé pour moi (s'éteint puis
  la place se referme ; la fermeture ne s'animait plus, corrigé), protégé raté (la bulle rouge se pose, les suivantes glissent), « Traduit »
  et « Lire » (le texte se fond, la bulle s'ajuste), bouton qui répond (« Copié »), annonce, photo ouverte depuis sa bulle et qui y
  retourne, changement d'identité (fondu du contenu), filtres, épingle, suppression et déblocage (les lignes glissent), viseur. Jour, nuit
  et thème : fondu de toute la page par les View Transitions du navigateur quand il les a, sinon changement direct ; elles ne servent
  pas aux changements d'écran, parce qu'elles retardent la mise à jour d'une image et figent la page entière. Retiré : le reflet qui
  passait sur un message envoyé (`moire`) et le rebond (`--rebond`), contraires au « tout à plat ».
  Outils (hors dépôt) : inventaire par script de ce qui change sans transition, séquences d'images à 60 ms, mesure des mises en page.
- 24 décembre, relecture du trajet (demande du propriétaire) : le chemin entier reste visible, pâle ; le trait plein et le point disent où la
  personne en était. Bouton lecture : le point repart du début de la période (« Aujourd'hui », « Cet après-midi », « 72 h ») et le trait
  plein se redessine derrière lui ; pause, curseur, vitesse (1×, 2×, 4×). Le point porte le mode du tronçon (à pied, en courant, à vélo, en
  voiture, en train), s'anime légèrement pendant la lecture et montre le sens de la marche par un bec ; la pastille de mode change au
  passage. À l'arrêt, une pastille dit la durée et l'heure d'arrivée (« 6 min · 17:16 »). Une caméra est pâle tant que le point n'y est
  pas passé, s'allume à son passage avec l'heure. Mouvement réduit : ni lecture ni vitesse, la période place le curseur.
  Caméras, règle d'exactitude : chacune dit sa source. Rond plein : « Ville, données publiques, mise à jour le… » ; rond en pointillé :
  « Signalée par des contributeurs, non vérifiée », jamais présentée comme certaine. Le « i » dit que la liste peut être incomplète et
  qu'aucune image n'est accessible. Dans la maquette, lieux et caméras sont des exemples inventés. À écrire dans la conception avant tout
  code : quelles listes publiques (et leur licence), comment la date est tenue à jour, et d'où viendraient les signalements.
- 24 décembre, logo d'ouverture (demande du propriétaire) : à l'ouverture de l'app, le point bleu écrit « Shhgone » d'un seul geste et revient se
  poser sous le S ; le mot reste un quart de seconde ; ses lettres deviennent des points qui s'en vont, de gauche à droite ; le S, qui est le
  logo, glisse au milieu, à la place du mot, et le cartouche se resserre en rond autour de lui. Environ 2 s (`plume.js`), tout en
  `transform`, à plat. Jamais bloquant : un toucher saute à la fin, le bouton de déverrouillage répond pendant l'écriture. Mouvement
  réduit ou `?fixe` : le logo seul, tout de suite. Premier lancement (« bienvenue ») inchangé : le mot y part déjà en fumée pour écrire
  les phrases suivantes, sans logo ; à décider.
- 24 décembre, appareil photo (décision du propriétaire) : plus de bouton galerie dans le viseur, qui ne sert qu'aux photos prises à
  l'instant. Une photo ou une vidéo déjà faite passe par « + », « Photo, vidéo », et n'a jamais la marque : la marque ne se pose que
  depuis l'aperçu d'une photo prise à l'instant, encore à l'écran.
- 24 décembre, trajet des proches (D42-153) : Famille, toucher un proche qui partage sa position, « Trajet, 72 h » (ou son rond sur la carte, bouton
  trajet) : tracé sur la carte dessinée, curseur de temps, mode de déplacement par tronçon (à pied, en courant, à vélo, en voiture ; train en
  pointillé, « approximatif »), caméras publiques le long du trajet avec l'heure de passage (jamais d'images), « Enregistrer » (volontaire, à
  remettre à la police ; « Trajets enregistrés » dans Famille). Côté personne suivie : « Mon trajet, 72 h » dans Famille, à part de la position ;
  tant qu'il est partagé, un bandeau « Papa et Sarah voient ton trajet » reste en haut de Discussions, avec l'arrêt pour chacun ou pour tous.
  Choix de la maquette, à confirmer : le trajet se partage dans Famille seulement ; la personne suivie sait qu'un trajet a été enregistré.
- 24 décembre, photo « Prise à l'instant » (D42-154) : l'heure de prise à côté de la marque ; la marque en haut de la photo ouverte en grand ;
  l'appareil photo dit « Pas enregistrée sur ton téléphone. Perdue si tu fermes. » ; fermer l'aperçu sans envoyer perd la photo ; une photo de
  la galerie, transférée, ou prise d'un écran (essai : bas de Réglages, « Photographier un écran ») part sans marque, avec « Partira sans
  marque » et son « i » chez l'expéditeur seulement.
- 24 décembre, « C'est bien toi ? » pendant un appel à deux : une pastille sous le chrono lance la vérification sans raccrocher (Face ID,
  3 mots, question) ; elle devient « Vérifié à 18:07 » en vert ou « Pas vérifié » en rouge, et le reste si on réduit l'appel. De mauvais mots
  font tomber la coche de la personne.
- 24 décembre, blocage (D42-151) : inviter dans un appel une personne bloquée par un participant est refusé, avec la raison en haut (« Tu ne
  peux pas inviter Lina tant que Max est dans l'appel : ils se sont bloqués » ; essai : appeler Max, « Ajouter », Lina) ; dans un groupe
  commun, les messages d'une personne que j'ai bloquée ne s'affichent plus (essai : bloquer Max, ouvrir Famille).
- 24 décembre, mode sans réseau (essai : bas de Réglages, « Sans réseau, par les téléphones proches ») : bandeau en haut de Discussions avec
  « Je vais bien », qui prévient la famille en un geste ; dans une discussion, texte, position et « Je vais bien » ; vocal court et photo
  réduite seulement vers un contact à portée (Lina) ; appels, document, contact, rendez-vous sûr et sondage grisés, la raison s'affiche en
  haut quand on les touche. Le bandeau « Pas de réseau » (messages en attente) reste un état à part.
- 24 décembre, épingle (D42-152) : mon épingle pose le bandeau en haut chez moi seulement ; un message épinglé par l'autre ne porte que la
  marque sur sa bulle (exemple chez Lina ; « Infos » dit par qui). Réactions : une seule par personne et par message, vérifié.
- 22 décembre, groupes et envoi : « Week-end au lac » montre un groupe à durée de vie (anneau autour de l'image), « Club
  photo » un groupe où seuls les administrateurs écrivent. À essayer : écrire « Le digicode est 4817 », supprimer un
  message pour les deux, « @ » dans un groupe, l'appui long sur Envoyer (question ou vive voix), Réglages, « Écrire tard le soir ».
- 22 décembre, gestes (`prive.js`, `carte.js`, `phares.js`) : dans les discussions, glisser à gauche supprime, à droite
  archive, l'appui long ouvre épingler, silence, catégorie, verrou, cacher, supprimer ou quitter. Tenir le micro forme la bulle en direct.
  Position en direct : la carte est dans la fiche de la personne qui partage (dessinée, pas une vraie ville).
- 23 décembre, taille et appels : le réglage de taille (125 à 200 %) est retiré (décision du propriétaire) ;
  aucun zoom en pinçant, sauf une photo ou une vidéo ouverte (`loupe`) ; « Adresses IP masquées, activé par Noé » en
  appelant Noé ; Réglages, « Appel manqué pendant un appel ».
- 23 décembre, thème nuit (décision du propriétaire) : un noir profond, à peine teinté par le thème, une seule lueur en
  haut ; l'ouverture prend le même noir.
- 23 décembre, nuit : les lignes des listes tirent vers le blanc pour ressortir du noir. Famille : « Appel à l'aide » est une ligne,
  petit bouton rouge au bout, à tenir 1,5 s.
- 23 décembre, cartes : chaque position dit quand elle a été reçue (« il y a 2 min ») ; toucher la carte l'ouvre en plein écran ; dans la carte de la
  famille, toucher un proche amène son repère au milieu. Famille s'ouvre depuis Réglages (plus de ligne dans Contacts).
  Où voir une position partagée (comme Telegram, WhatsApp et Localiser) : un bandeau « Position en direct » sous l'en-tête de la conversation tant
  que la personne partage ; une seule carte de tous les partages, par le bouton carte de Contacts ; la carte de la fiche reste.
- 23 décembre, « C'est bien toi ? » : en plus de Face ID et des 3 mots, on peut poser une question ; celui qui demande lit la réponse et juge
  lui-même (une faute de frappe ne compte pas, rien ne se devine au hasard).
  Alertes dans la conversation : « utilise un nouveau téléphone » et, en rouge, « a récupéré son compte avec sa clé de récupération » ; la personne
  n'est plus « vérifiée » et le message propose de la vérifier. Une simple déconnexion ne prévient personne.
  Site : page de secours (passkey, sinon clé de récupération seule) pour retirer un téléphone ou supprimer son compte.
- 23 décembre, vérifié (décision du propriétaire) : une personne que j'ai vérifiée moi-même porte une coche verte entourée (plus le sceau, qui
  faisait penser à un compte officiel) ; dans sa fiche, « Vérifié » en vert, non cliquable ; elle la perd à la première action suspecte.
  Conversation : glisser une bulle vers la droite pour y répondre.
- 23 décembre, validé par le propriétaire : écrans vides (une image, une phrase, un bouton) ; bandeau « Pas de réseau » ; vibrations, désactivables
  dans Notifications ; premier lancement guidé en trois écrans (effacement, anneau du temps, verrou), avec « Passer » ; l'anneau du temps aussi
  sur les photos et fichiers gardés. Essais : bas de Réglages.
- 23 décembre (décision du propriétaire) : filtres « Toutes / Conversations / Groupes » ; garder un message = « Épingler 24 h » : l'épingle,
  entourée de l'anneau du temps, se pose en haut de la conversation et sur la bulle, un seul message à la fois, puis s'efface comme prévu.
- 23 décembre (décision du propriétaire) : favori = une étoile jaune à toucher, à côté du nom dans la fiche (seul jaune de l'app), 6 favoris au plus ; « Notes pour moi » s'ouvre
  par un bouton en haut de Discussions, plus dans la liste ; bouton « + » rond,
  avec un halo ; écrans vides sur un fond à motifs, à plat. Rappel : un groupe « Toujours » n'a pas d'anneau, un groupe à durée en a un.
- 23 décembre (décision du propriétaire) : tout à plat, ni reflet, ni ombre, ni dégradé sur les boutons et les icônes ; écrans vides : une icône
  grise, sans pastille. Signe à côté du nom : rien (jamais vérifié), coche verte (vérifié par moi), coche blanche sur gris (vérification perdue :
  nouveau téléphone, clé de récupération), coche à la couleur du thème (compte officiel, vérifié par Shhgone ; exemple : Awa). Épingles en violet doux.
- 24 décembre (décision du propriétaire) : changeur de voix, en appel (pastille sous le nom) et sur un message vocal (appui long sur Envoyer),
  fait sur le téléphone, toujours signalé à l'autre personne ; voix de tous les jours choisie dans Réglages (« Ma voix »), modifiable le temps d'un appel ; message « Envoyer plus tard » (appui long sur Envoyer) : le téléphone le garde et l'envoie à l'heure
  choisie ; moi seul vois « Partira… », la personne reçoit un message ordinaire. Épingles en bleu-vert ; l'étoile de favori suit le signe de vérification.
- 24 décembre (décision du propriétaire) : en appel, deux anneaux à plat suivent la voix (plus de halo) ; « Par lien » dans Nouveau : envoyer un
  fichier à quelqu'un sans compte ni app ; photo anti-capture (essai en bas de Réglages) ; groupe « sans trace » : option « Cacher les noms de
  compte » à la création ; « Nettoyer la discussion » dans la fiche : pour moi, ou pour nous deux.
- 24 décembre : voix revues (« Une autre voix » : chaude, de nuit, conteur, présentateur, de film, murmure, méconnaissable ; « Pour rire » : 12 voix) ;
  lien de partage sur une seule ligne, raccourci, avec la copie ; un message en attente d'envoi n'a pas de coche ; un vocal envoyé avec une voix
  par défaut porte « Voix modifiée » ; « Anti-capture » proposé à l'envoi d'une photo (appui long sur Envoyer).
- 24 décembre (décision du propriétaire) : aucune voix proche d'une vraie voix, qu'on pourrait reconnaître ou prendre pour quelqu'un : deux
  familles (décision du même jour) : « Sérieuses », des voix naturelles et reposantes qui ne sont pas la nôtre (femme, homme, neutre :
  une seule de chaque), et « Pour rire » ; avec la vraie voix, rien n'est affiché ; la voix choisie pendant un appel tient jusqu'à la fin
  de l'appel, même réduit.
- 24 décembre : appel à plusieurs, une case par personne (plus de grand rond) ; un anneau net entoure la photo de la personne qui parle et bat
  au rythme de sa voix ; en vidéo, un liseré sur sa case (il ne prend pas de place), et toucher une personne l'agrandit ; flèches du bouton
  « réduire » dans l'autre diagonale ; « Voix » rejoint la ligne des boutons du bas (plus de pastille sous le nom) ; la barre du bas se replie d'un
  toucher sur sa poignée ; repliée, elle n'a plus de bouton Raccrocher (pas de raccroché par erreur). Appel à plusieurs (décision du
  propriétaire) : quand la personne qui a lancé l'appel raccroche, les autres continuent ; l'appel finit quand il reste moins de deux personnes ;
  tant qu'il continue, « Rejoindre » s'affiche en haut d'Appels et dans le groupe ; deux notes annoncent chaque arrivée. Une personne agrandie :
  les petites caméras des autres restent en colonne à droite, toucher ou glisser le doigt dessus change la personne vue en grand ;
  un appui long déplace cette colonne : lâchée, elle se range le long du bord le plus proche (à droite, à gauche, en ligne en haut ou en bas) ;
  un bouton en haut à droite cache les petites caméras ; ma caméra reste en bas à droite.
- 24 décembre (décision du propriétaire) : photo « Prise à l'instant », marque verte sous l'image, dans la bulle (Club photo).
- 27 décembre (demandes du propriétaire, après trois dispositions puis cinq gestes comparés) : « Mes identités » en cartes compactes, sans
  bouton visible. Sous le nom : le nom de compte, puis le type ou le temps restant. Sur la ligne du nom, le logo du mode (en ligne, hors
  ligne, ne pas déranger) ; touché, une petite info-bulle le nomme. Glisser la carte de droite à gauche (ou appui
  long) découvre « Hors ligne » et « Supprimer » ; le profil principal n'a que « Ne pas déranger ». À la première ouverture, une carte bouge un peu pour montrer
  le geste. 2 fixes et 1 jetable, 3 et 2 avec Premium (D42-280) ; les boutons de création ne s'affichent que s'il reste une place.
- 27 décembre (le propriétaire choisit l'apparence proche d'Apple, parmi trois) : `apple.css`, chargé après `style.css`. Fond blanc ou gris
  neutre, une seule couleur vive, celle du thème, gardée pour les actions ; listes séparées d'un filet au lieu d'une carte par ligne ;
  boutons pleins sans contour ; bulles reçues dans un voile très clair du thème ; 
  « Dessins en fond » est éteint au départ. Barre du bas : libellés plus petits, le repère de l'onglet ouvert prend toute sa place.
  Carte (onglet et bouton des Contacts) : seulement si une position est partagée.
- 27 décembre (retours du propriétaire sur cette apparence) : icônes des réglages noires sur gris, rouge seulement pour « Tout effacer » et
  « Supprimer mon compte », texte noir ; bulles tirées de la teinte du thème et adoucies, reçues grisées et écrites en blanc, plus pâles la nuit, sur un fond de discussion légèrement grisé ; discussion non lue de
  nouveau entourée, d'un trait fin ; épingle sur l'angle du haut de la bulle, et un rectangle à part sous l'en-tête, avec le temps qui reste, qui mène au message épinglé ; bouclier vert « vérifié par moi », sceau bleu au S de
  Shhgone « compte officiel » (le même bleu dans tous les thèmes) ; champ du message qui grandit jusqu'à 30 % de la place laissée par le clavier (5 lignes sur un iPhone 15, 4 sur un petit), puis défile ; après « Ajouter »,
  une coche, puis la carte du contact s'en va ; « Aide » en rouge plein ; le temps toujours sous le lieu ; ligne du 112 retirée.
  Appel entrant : plein écran dans l'app et téléphone verrouillé, notification en haut hors de l'app ; décrocher à gauche, refuser à
  droite ; sans le nom si « Nom dans les notifications » est éteint. Tout effacer : un seul geste, cinq appuis sur le volume bas.
- 28 décembre (demandes du propriétaire) : bienvenue, se connecter, créer et ouverture dans un seul décor (`entree.js`, `entree.css`). Le
  S en points, comme sur le QR code, y reste toujours ; une vague le traverse à chaque phrase, puis les points ondulent autour de la photo.
  Même matière pour les photos de profil (`trameDe`, sans relief). Nom confirmé en personne : écrit en vert (`nomSur`). Vu une fois :
  la bulle dit « Photo vue », puis s'efface après 30 s (`vueUne`). Le logo et le nom restent en haut, toujours pareils. Création en deux étapes (nom et accord ; puis Face ID). Le champ du nom de
  compte est le même à la création et dans les réglages, les signes permis en touches de clavier,
  la case du bout sur toute la hauteur ; un seul nom quelle que soit la casse ; les noms qui se ressemblent ne sont plus bloqués. « Autre compte » : la liste vient du téléphone,
  l'app ne la voit pas ; un seul compte ouvert à la fois. « Se déconnecter » ajouté. Remplace la fumée des phrases, le cercle et la conversation.
- 27 décembre (demandes du propriétaire) : demande ouverte sur place, réglage pour la couper ; 1 en pointillé pour « une seule fois », dans
  une découpe du rond du vocal, de la photo, de la vidéo ou du fichier ; fond de départ clair et neutre, un seul jour et nuit, quatre tons à comparer (`TONS`).
- 27 décembre (demandes du propriétaire) : groupe, une seule page ; demande reçue en direct posée en haut, puis rangée avec les autres ;
  même fond bleu vivant, un peu plus clair, au premier lancement, à la connexion, à la création et au déverrouillage.
- 27 décembre (demandes du propriétaire) : temps qui reste, même pastille à droite partout (en-tête, fiche et liste pour un groupe) ;
  signaler une personne et un motif, plus un message ; demande refusée ou bloquée sans message d'annulation ; langue affichée « EN | FR » ;
  coche bleue « Vérifié » pour les personnes connues, empreinte verte « Confirmé » pour les siennes ; déverrouillage en nuit bleue.
- 27 décembre (demandes du propriétaire) : appel sans réponse, « Rappeler », « Répondeur », « Raccrocher ». Document : le pourcentage dans le
  rond ; envoi classique, « Télécharger » l'enregistre sur le téléphone ; une seule vue, « Ouvrir » seulement, effacé en fermant.
- 27 décembre (demandes du propriétaire) : sans réseau, le message envoyé reste dans la discussion, son état dans la bulle ; il se relance
  seul 5 fois au plus (toutes les 30 s dans l'app, 6 s ici), puis un point rouge attend qu'on le touche ; au retour du réseau, tout part.
  Épingle : vue des deux ; vers le haut elle se masque, vers la droite elle se retire, pour les deux si c'est la mienne, pour moi seul sinon ;
  la fiche les garde dans « Épinglés ». Créer un thème se fait une étape à la fois : fond (uni, dégradé, dessins, photo), couleur,
  bulles, police, nom ; il se réutilise dans l'app ou dans une seule discussion. Dessins : douze passions de cinq dessins chacune
  (plage, danse, football, pêche, chasse…) et six univers ; un fond ne mélange plus ses dessins avec les cadenas et les clés communs. Cinq polices embarquées, sans empattement (Onest,
  Figtree, Outfit, Nunito, Atkinson Hyperlegible ; licence OFL). La recherche dans une discussion est retirée ; « Vérifié » est à côté du nom.
  Mes couleurs : unie ou dégradé (début et fin), et l'intensité, de pâle à forte ; le texte passe seul en clair ou en foncé.
- 27 décembre (demande du propriétaire) : une photo ou une vidéo ouverte est toujours au milieu de l'écran, entière, même en hauteur ou avec
  un mot dessous. La pastille des réglages compte les messages non lus des autres identités, jamais les demandes de contact.
- 27 décembre (demande du propriétaire : l'app iPhone d'après la compétence « apple-design », `.claude/skills/apple-design/`) :
  `gestes.js` et `gestes.css`. Revenir en glissant depuis le bord gauche, l'écran d'avant dessous ; tirer une fenêtre vers le bas la
  ferme ; tirer une photo ouverte la range ; glisser une ligne ou un message garde l'élan du doigt. Un retour se rattrape en plein
  mouvement, et rien n'est quitté tant qu'il n'est pas allé au bout. Une fenêtre qui attend une réponse résiste. Chaque bouton répond
  dès que le doigt se pose. Réglages du téléphone suivis : mouvement réduit, transparence réduite, contraste renforcé.
  Écarté : la police d'Apple (la nôtre est retenue), le grand titre qui rétrécit au défilement (rien ne bouge en haut).
- 27 décembre (demande du propriétaire : tout homogène) : un seul geste de glisser. Une discussion se glisse comme une identité, de droite
  à gauche, et découvre « Archiver » et « Supprimer » ; elle ne part plus d'un seul grand glissement.
- 27 décembre (le propriétaire demande de montrer « jetable », le temps et les non-lus sans charger l'écran) : un seul signe, le
  trait plein de base collé à la photo (celui des groupes temporaires), à la place de l'étiquette au sablier, qui se confondait avec le
  temps des messages. Chez moi, il se vide, la pastille reste dessus et le temps est écrit en grand à droite de la carte. Chez l'autre, il reste entier : la
  date de fin n'est jamais dite ; toucher le logo dit « Identité jetable » dans une info-bulle, la même partout (liste,
  recherche, demande) : elle ne couvre rien, les lignes s'écartent s'il le faut ; dans la conversation, la photo ouvre la fiche, qui le dit ; le mot est écrit dans la demande ouverte et dans la fiche. Un petit logo est posé sur la photo, de la couleur
  du trait ; les deux passent au rouge vers la fin, chez moi seulement. L'en-tête garde la présence. Même dessin que le groupe (`anneau`).
- 24 décembre (décisions du propriétaire) : la première identité n'a pas « hors ligne » mais « Ne pas déranger » (1 heure, 8 heures, ou
  jusqu'à l'arrêt) : les messages arrivent sans bruit, les alertes graves passent. Plus de blocage d'un jour après la suppression
  d'une jetable.
- 24 décembre (décision du propriétaire) : validée ou refusée, ma bulle « Ta question » s'efface ; le résultat ne se voit que chez
  l'autre (message ouvert, ou bulle rouge). Toutes les décisions du 22 au 24 décembre sont écrites dans
  `docs/conception/specs/2026-12-24-messagerie-decisions-design.md`.
- 24 décembre (décisions du propriétaire) : la réponse à une question n'est plus vérifiée toute seule : elle part chez l'expéditeur, qui
  la valide ou la refuse (bulle « Ta question » avec la réponse et deux boutons). Refusée ou mauvais code : bulle rouge avec une croix à
  la place du message, et la vérification de la personne tombe. Message protégé ouvert : 30 s, durée fixe, compte à rebours affiché.
  Demande répétée : seulement accepter et bloquer. La première identité ne se supprime jamais mais peut se mettre hors ligne.
  Toute la bulle traduite et toute la ligne « Lire » se touchent. Bloquer une identité bloque les autres en silence : chez celui qui
  bloque, rien ne montre que deux identités sont la même personne.
- 24 décembre (corrections après tests) : une personne bloquée disparaît aussi de l'historique des appels ; bloquer depuis les demandes
  l'ajoute à « Bloqués » ; un message protégé ne se copie pas, ne s'épingle pas, ne se sélectionne pas (menu : « Supprimer » seul) ;
  une réponse faite d'espaces n'est pas une réponse ; code limité à 4 chiffres même collé ; rouge lisible en thème clair ; zone de
  toucher agrandie pour « Traduit » et « Lire ».
- 24 décembre (décisions du propriétaire) : appel et vidéo dans une seule capsule avec un trait au milieu, comme celle du nom. Demandes
  répétées : « ×3 » à côté du nom. Vocal reçu : le rond « Aa » devient une pastille « Lire » au pied de la bulle, comme « Traduit ».
- 24 décembre (décisions du propriétaire) : teintes du message protégé tirées du thème choisi (moins d'écart avec les bulles), heure
  entourée et temps de suppression affichés dessus. Non lus : plus de pastille dans le fil ; on arrive en bas, et une bulle flottante
  « 2 messages non lus » en haut y remonte tant qu'ils n'ont pas été vus ; le bouton rond ramène en bas. Demandes : trois boutons
  pour chacune, accepter, supprimer, bloquer.
- 24 décembre (décisions du propriétaire) : tous les boutons refaits. Toujours un contour, coins doux (16), fond léger qui laisse voir
  derrière (bleu ciel à 22 %), mot en blanc sur thème sombre ; plus aucun dégradé. Bouton secondaire : contour gris clair ; « Supprimer » :
  contour rouge clair ; « Ajouter » : bouton clair au contour net. Micro, lecture d'un vocal, « Je veille » compris.
- 24 décembre (décisions du propriétaire) : bulle d'un message protégé refaite. Une ligne, sur fond plein avec un contour fin : cadenas au
  trait dans un rond, icône et silhouette de ce qu'il y a derrière (lignes pour un message, trait et durée pour un vocal, bloc pour une
  photo), « Toucher pour ouvrir » dessous ; plus de bouton « Ouvrir ». Après le toucher, la bulle s'allonge vers le bas : Face ID, ou les 4
  cases du code, centrés. Jamais de question derrière « Toucher pour ouvrir » : une question se pose à part, directement dans la bulle,
  sous le titre « Prouve que c'est toi ». Trois essais pour le code, une réponse à une question, puis le message s'efface (dans la
  maquette : 0000 ou « faux »). Trois teintes : message normal, protégé (bleu), protégé ouvert (vert). « Traduit » : pastille au pied
  de la bulle, sur la ligne de l'heure. Remplace « rien n'indique la sorte avant l'ouverture ».
- 24 décembre (décisions du propriétaire) : bloquer efface tous les messages de la discussion, chez les deux personnes. La personne bloquée
  ne peut plus rien faire avec celui qui l'a bloquée : « Tu as été bloqué » en rouge clair sous son nom, sans aucune action. « Bloqués »
  montre le nom affiché, le nom de compte et la date. Plus d'annonce près du geste : le bouton touché répond lui-même (« Copié » avec une
  coche, puis il revient ; « Débloquer » montre une coche, puis la ligne s'en va).
- 24 décembre (décisions du propriétaire) : la personne bloquée voit « Tu as été bloqué » dans la discussion ; quand elle en sort, la
  discussion et le contact disparaissent chez elle (chez celui qui bloque, ils disparaissent tout de suite). « Personnes bloquées » est une
  page qui défile, avec la date du blocage sous chaque nom. Une annonce d'un seul mot (« Copié », « Débloqué ») s'affiche près du geste ;
  une phrase s'affiche en haut au milieu.
- 24 décembre (décisions du propriétaire) : bloquer une identité bloque toutes les identités de la personne, et elle le voit : « Tu as été
  bloqué » sous son résultat de recherche et à la place de la zone de saisie dans la discussion (remplace « la personne n'est pas
  prévenue »). Réglages, Confidentialité, « Personnes bloquées » : la liste, avec « Débloquer ». Les messages non lus d'une autre identité
  s'affichent en pastille sur sa photo, dans la liste comme sur l'onglet. Une annonce prend la largeur de son texte.
- 24 décembre (décisions du propriétaire) : toutes les annonces (« Identité supprimée », « Copié »…) s'affichent au même endroit, en haut au
  milieu, même forme et même largeur. Ma photo occupe seule l'onglet Réglages, sans libellé. Dans « Mes identités », chaque identité ajoutée
  peut être supprimée (corbeille) ou mise hors ligne (lune : ni message, ni appel, ni notification) ; le tour de la photo d'une jetable se
  vide avec le temps qui lui reste.
- 24 décembre (décisions du propriétaire) : plusieurs identités dans la même app, toutes tenues par le même compte (même passkey, même clé de
  récupération) ; 2 identités fixes au plus (perso et pro, amis et famille) et 2 jetables à la fois (une soirée, une vente) ; une jetable jetée avant sa fin bloque la suivante (un jour dans la
  maquette, durée à confirmer). Ma photo remplace la roue de l'onglet Réglages : un toucher ouvre Réglages, un appui long ouvre « Mes
  identités » : chacune a son nom de compte, ses discussions et ses non-lus ; « Jetable » s'efface seule après 1, 7 ou 30 jours. L'icône qui
  cache les petites caméras est une caméra dans un œil.
- 24 décembre (décision du propriétaire) : lire un message vocal reçu (bouton dans la bulle, écrit par le téléphone, rien ne sort) ; traduction
  automatique d'un message reçu dans une autre langue : la bulle montre la traduction avec la marque « Traduit » ; toucher cette marque montre
  les originaux de toute la conversation, retoucher revient aux traductions ; « Copier » copie l'original.
- 23 décembre, discussions : filtres « Toutes », « Non lues », « Groupes » sous la recherche ; recherche d'un mot dans une conversation, depuis
  la fiche (les autres bulles s'estompent).
- 23 décembre, demandes (choix du propriétaire parmi dix dessins) : les visages de ceux qui demandent et leur nombre, dans une pastille à côté du
  titre « Discussions », seulement quand il y en a.
  Fiche d'une personne : « Photos et fichiers » (ce qui n'est pas encore effacé) et « Groupes en commun » avec « Créer un groupe avec… ». Fiche d'une personne : « Tout effacer » retiré (il reste dans Notes). Messages système graves (capture d'écran) en rouge.
- 23 décembre, compte : la page Compte dit, par le « i » de « Partir », qu'un compte jamais ouvert pendant 14 mois est supprimé.
- 23 décembre, carte : toucher le rond d'une personne donne, dans la seule carte du bas, son adresse, la distance, l'heure de la dernière position et « Y aller » (itinéraire dans l'app de cartes du téléphone). « Y aller » guide dans l'app sans aucun serveur : une flèche, la distance et un trait vers la personne, qui continue
  de bouger sur la carte ; « Plans » reste proposé pour un itinéraire rue par rue. Limite à
  écrire dans la conception : l'adresse est cherchée par le téléphone (Apple ou Google voient alors le point), jamais par notre serveur ; l'app de
  cartes reçoit le point quand on demande l'itinéraire.
- 23 décembre, appel manqué (décision du propriétaire) : le téléphone devant « Appel manqué », toute la ligne en rouge (aucune icône au bout des lignes ; les appels sont rangés par jour, la date en titre), dans l'onglet
  Appels comme dans l'avis pendant un appel. Listes (décision du propriétaire) : chaque ligne sur un fond translucide,
  pour la délimiter ; nouveau : léger fond rouge (appel manqué) ou bleu (non lu), retiré une fois la page vue, le
  nombre de messages reste jusqu'à la lecture ; les coches suivent le texte du dernier message, à sa droite ; Discussions : épinglées en haut (appui long), puis non lues, puis les autres,
  la plus récente d'abord, message envoyé ou reçu ; Contacts : une ligne de 5 « Favoris » au plus en haut, choisis dans la fiche du contact (« Favori »).
- 23 décembre : le pan de soie derrière les listes et les conversations est retiré (deux lueurs douces du thème à la
  place ; la soie ne reste que dans les avatars). Minuteur : contour de l'heure (`.mince`). `couleurs.js` : « Mes couleurs ». Couleur de l'app : bleu. Bouton rond « Aller en bas »
  avec le nombre de non lus. `accueil.html` : page d'accueil, avec la vraie maquette de l'app dans le téléphone ;
  `lien.html` : la page ouverte par le lien d'un groupe ou d'un canal sans l'app (le nom se lit après « # ») ;
  `minuteurs.html` : les huit idées de minuteur, la 2 est choisie.
- 31 décembre : ouverture de l'app dans `envol.js` (D42-266) ; elle se revoit en touchant le signe en bas des Réglages.
- 31 décembre, soir (D42-268) : `listes.js` (mes listes de discussions), `retouche.js` (modifier une prise), `famille.js` refait par groupes.
- 31 décembre, soir (D42-269) : `enregistre.js` (enregistrer un appel ; appeler Max pour voir son enregistrement annoncé), `moments.js`.
- 31 décembre, nuit (D42-270) : `appels.js` (page Appels et fiche d'une personne).
- 1er janvier 2027 (D42-280) : `fiches.css` et `hautFiche` (`ecrans.js`), le haut commun de toutes les fiches : contact, proche, appel, membre, groupe, canal.
- 1er janvier 2027 (D42-280), Moments et Carte : `momentneuf` ouvre l'appareil photo à trois modes (`viseurm`), jamais la galerie ; la fiche
  d'une personne hors contacts porte l'âge de son identité (`anciennete`, voir D42-289). Carte : qui voit ma position se règle dans la liste de la page ;
  un endroit se place en glissant la carte sous le repère, avec un cercle de 50, 100 ou 200 m.
- 1er janvier 2027 (D42-280) : « Abonnement », deux cartes à glisser (Confort 3,50 €, Premium 5,50 €) et un tableau ; clé de récupération
  copiée puis vérifiée par un groupe retapé au hasard ; jetable de 7 jours, prolongée une fois ; groupe : réglages des administrateurs
  grisés pour les autres, demandes d'entrée sur leur page, lien pour une personne (une fois, 7 jours au plus) ou pour plusieurs (7 jours ou 1 mois) ; nom de compte cherché seul, exact, après une pause.
- 1er janvier 2027 (D42-280) : `discussions.css`, les retouches de Discussions et des conversations : catégories en icônes et couleurs, appuis longs,
  archives, discussions cachées, envoi d'une photo ou d'un document, position, message protégé, envoi plus tard, thème à deux.
- 1er janvier 2027 (D42-285) : un seul dessin d'appui long pour une discussion et un message (`appuiLong`) ; code des discussions cachées, 4 à 6 chiffres ;
  une personne cachée quitte aussi la Carte, le groupe « Cachées » y revient avec le code ; thème à deux essayé en aperçu, puis accepté ou refusé, et coupé dans la fiche.
  Rendez-vous sûr (`phares.js`) : rappels à 5 et 1 minute, 2 minutes après l'heure, puis position en direct. Pour l'essayer sans attendre,
  toucher l'heure dans la bulle passe à l'étape suivante ; chez l'autre, ouvrir Noé, « Je veille », puis toucher l'heure.
- 1er janvier 2027 (D42-289) : l'âge d'une identité est une constellation (`moments.js`, `constellation`) qui trace le S du logo en 15 ans, une petite étoile par
  mois, une grande par an ; toucher montre la date, au mois près. « Suis-je trouvable ? » part de Confidentialité (`ecrans.js`), où « Qui voit ma position » arrête chaque partage ; c'est
  le seul endroit où se règlent le nom de compte, les groupes en commun et la visibilité par défaut des Moments. « Je rentre » est dans la Carte (`famille.js`) :
  toucher l'heure passe à l'étape suivante sans attendre ; après « Itinéraire », l'arrivée se signale seule au bout de 6 secondes. « On se rejoint » est dans Joindre, Position (`carte.js`) ; demande reçue : ouvrir Papa. Canal : un abonné voit
  le nombre de membres (Club photo), l'administrateur voit la liste et les demandes (Sorties nature).
- 1er janvier 2027 (D42-303) : appui long, un rond derrière chaque icône, verre à 38 % (`glace.css`) ; seul un message écrit s'épingle, et sa note ne dit jamais de
  qui il vient ; notes (`listes.js`) : textes et vocaux, « Garder en haut », liste à cocher, recherche dans l'en-tête. Gros fichier : 2 Go, groupe de 10 au plus ; tant qu'un
  fichier attend, l'envoi suivant le dit (dans Max : « Renvoyer », puis envoyer un document). L'espace en ligne n'est plus dans les offres. Enregistrer un appel
  demande d'abord l'accord (Lina accepte, Papa refuse, Max demande). Demande d'entrée : `index.html#g.Club photo`, et `#p.Club photo` pour « Trop de demandes ».
- 2 janvier 2027 : une photo ou une vidéo choisie comme document, qui dit où elle a été prise, le dit dans la feuille d'envoi (`ecrans.js`, `envoiedoc` ; dans Lina, Joindre,
  Document) : « Envoyer sans le lieu », puis « Envoyer tel quel ». Sans lieu dedans, et pour tout autre fichier, la feuille ne change pas. Moment écrit : le texte garde une
  marge de chaque côté, même sur l'écran le plus étroit (`retouche.js`).

2 janvier 2027 (D42-309 à D42-319) : quatre onglets (Appels, Carte, Moments, Discussions) sous un en-tête commun ;
contacts et demandes dans le « + » ; les Moments se parcourent vers le haut, se ferment de côté, vont deux fois plus vite
tenus ; fiche, Paramètres et Aide en cartes ; photos groupées, accès du téléphone, image noire d'une capture (`pages.js`,
`envois.js`). Le signe d'âge et la barre au logo des pages sont retirés.

2 janvier 2027 (D42-320, D42-321) : ordre des onglets, bandeau du haut commun et ses quatre fonds (`data-zone`), feuilles « + » et
« Ajouter un contact », menu du compte avec QR code et scanner, bouclier dans `av()`, plusieurs documents.
