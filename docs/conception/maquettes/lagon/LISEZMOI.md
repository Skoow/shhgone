# Maquette de l'app, charte « la soie » (22 décembre 2026)

Ouvrir `index.html` (sur un téléphone, l'app occupe l'écran). Maquette seulement : aucun code du produit, messages
d'exemple.

- **L'idée** : la voix est un ruban de soie. Il s'enroule en S (« shh »), sa fin s'effile et disparaît (« gone »).
- **Le même ruban partout** (`soie.js`, WebGL sans bibliothèque ; à refaire avec les shaders de Flutter dans les apps) :
  ouverture, en-têtes, fonds, anneau qui suit la voix en appel, photo par défaut d'un compte. Les vocaux se lisent comme
  un ruban ; un message effacé disparaît sur lui-même, de gauche à droite, sans couleur (dix versions dans `effacements/`).
- **Verre** (`verre.js`) : barres, boutons, menus et feuilles flottent en verre à la manière d'Apple. Les bords ne
  déforment le fond que dans Chromium ; ailleurs, flou et reflets. Dans l'app iPhone : le verre du système.
- **Ouverture** : S formé en 0,7 s pendant que l'app se charge, puis le ruban balaie l'écran en 0,56 s. Hors thèmes.
- **Trait du minuteur** : bord du bas de la bulle, se resserre vers le centre, change deux fois de couleur ; il suit une heure de
  fin fixe, donc ne se recharge jamais quand on quitte puis rouvre la discussion.
- **Réactions** accrochées sous la bulle, du côté du centre, sans jamais couvrir le trait ; heure et coches cerclées, toujours en bas à droite ; coches lues, réactions, trait et compteurs ont une couleur à eux.
- **Toucher la photo en haut d'une discussion** : effacement de mes messages, notifications, thème, code de sécurité,
  tout effacer, bloquer (quitter pour un groupe), signaler. Le « + » ne sert qu'à envoyer : photos, document,
  position, contact, et sondage dans un groupe ; l'appareil photo est déjà dans la barre.
- **Demandes de contact** : une ligne par personne, Accepter à gauche, Refuser à droite ; bloquer ou signaler en touchant la personne ; un refus s'annule pendant 5 s.
- **Écrans de l'étape 2** (`ecrans.js`, lancés par `lancement.js`) : groupe (créer, gérer, demandes d'entrée, lien,
  sondage), document (« Télécharger ? », ouvert puis effacé), photo à vue unique, position, contact à ajouter avec
  quelques mots, appel entrant, réduit et sans réponse, confidentialité, notifications, verrou avec code de détresse,
  compte, création de compte, nouveau téléphone, brouillons, messages non vus à renvoyer. En bas des Réglages,
  « Pour essayer la maquette » ouvre ceux qui n'arrivent pas par un geste.
- **Logo** : le ruban en S est refusé (22 décembre). `logos/index.html` montre quatre logos sobres ; le
  propriétaire retient le deuxième, « le S », sur bleu nuit. Ouverture (`ouverture.js`, `ouverture.css`) : le nom, dessiné dans le
  trait du logo, devient le S, de gauche à droite, en blanc et argent sur une nuit de soie et de signes ; puis la nuit se retire de gauche
  à droite. Pas de logo dans les pages de travail : ouverture, verrou, création de compte, QR code, bas des Réglages. Deux versions dans `ouvertures/`.
- **Couleur de l'app** : le bleu-vert « Lagon » est refusé (22 décembre). Cinq propositions : Encre, Mûre, Cuivre,
  Minuit, Orchidée (`couleurs/index.html`, ou les ronds en haut de la maquette ; Minuit par défaut en attendant).
- **Réaction** : dans la bulle, sur le côté du centre. **Répondeur** : carte sombre, comme l'appel.
- **Message protégé** : un seul contenu ; il s'ouvre dans sa bulle, qui devient vert pâle.
- **Douze thèmes**, pour l'app ou une seule discussion : couleurs et tombé de la soie changent, rien d'autre.
- Mouvement réduit demandé par l'appareil : S fixe, aucun balayage.
- Écriture : Funnel Display et Funnel Sans (OFL). Icônes : Phosphor (MIT). Réactions : Fluent Emoji de Microsoft (MIT).
  La photo et la vidéo d'exemple sont dessinées par le code. `figtree.woff2`, `images.js` et `logo.js` ne servent plus.
- 22 décembre, groupes et envoi : « Week-end au lac » montre un groupe à durée de vie (anneau autour de l'image), « Club
  photo » un groupe où seuls les administrateurs écrivent. À essayer : écrire « Le digicode est 4817 », supprimer un
  message pour les deux, « @ » dans un groupe, l'appui long sur Envoyer (question ou vive voix), Réglages, « Écrire tard le soir », « Retoucher » sur une photo.
