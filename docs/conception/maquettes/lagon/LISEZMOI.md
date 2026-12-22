# Maquette de l'app, charte « la soie » (22 décembre 2026)

Ouvrir `index.html` (sur un téléphone, l'app occupe l'écran). Maquette seulement : aucun code du produit, messages
d'exemple.

- **L'idée** : la voix est un ruban de soie. Il s'enroule en S (« shh »), sa fin s'effile et disparaît (« gone »).
- **Le même ruban partout** (`soie.js`, WebGL sans bibliothèque ; à refaire avec les shaders de Flutter dans les apps) :
  ouverture, en-têtes, fonds, anneau qui suit la voix en appel, photo par défaut d'un compte. Les vocaux se lisent comme
  un ruban ; un message effacé s'effile en fils ; un fil passe d'un onglet à l'autre.
- **Ouverture** : S formé en 0,7 s pendant que l'app se charge, puis le ruban balaie l'écran en 0,56 s. Hors thèmes.
- **Trait du minuteur** : bord du bas de la bulle, se resserre vers le centre, change deux fois de couleur.
- **Réactions** du côté du centre ; coches lues, réactions, trait et compteurs ont une couleur à eux.
- **Demandes de contact** : une ligne par personne, Refuser et Accepter en boutons ronds ; un refus s'annule pendant 5 s.
- **Huit thèmes**, pour l'app ou une seule discussion : couleurs et tombé de la soie changent, rien d'autre.
- Mouvement réduit demandé par l'appareil : S fixe, aucun balayage.
- Écriture : Funnel Display et Funnel Sans (OFL). Icônes : Phosphor (MIT). Réactions : Fluent Emoji de Microsoft (MIT).
  La photo et la vidéo d'exemple sont dessinées par le code. `figtree.woff2`, `images.js` et `logo.js` ne servent plus.
