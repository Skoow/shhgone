# Maquette de l'app

Ouvrir `index.html` dans un navigateur ; sur un téléphone, l'app occupe tout l'écran. Maquette seulement : aucun code du
produit, personnes et messages d'exemple, aucune requête vers l'extérieur.

L'app Flutter (`app/`) reproduit ces écrans et en tire ses icônes et ses dessins (`app/outils/icones.py`,
`app/outils/dessins.py`). Les choix faits sur la maquette sont dans `journal.md` ; les décisions, dans
`docs/conception/specs/2026-12-24-messagerie-decisions-design.md`.

| Fichiers | Contenu |
|---|---|
| `app.js`, `ecrans.js`, `lancement.js` | écrans, actions et navigation ; postes affichés au départ |
| `prive.js`, `listes.js`, `phares.js` | discussions, catégories et notes ; recherche, signalement, rendez-vous sûr |
| `appels.js`, `enregistre.js`, `moments.js` | appels et leur enregistrement, Moments et âge d'une identité |
| `carte.js`, `famille.js` | position, carte et groupes de proches |
| `retouche.js`, `couleurs.js`, `themes.js`, `dessins.js` | retouche d'une photo, thèmes, fonds |
| `entree.js`, `envol.js`, `ouverture.js` | bienvenue, connexion, création du compte, ouverture de l'app, logo |
| `gestes.js`, `sons.js`, `soie.js`, `verre.js` | gestes, sons, ruban de soie (WebGL), verre |
| `icones.js`, `emojis.js`, `qr.js` | données dessinées ; `emojis.js` est écrit par `../outils/emojis.cjs` |
| `accueil.html`, `lien.html`, `minuteurs.html` | page d'accueil du site, page d'un lien sans l'app, essais de minuteur |
| `couleurs/`, `effacements/`, `logos/` | propositions comparées |

Pour essayer :

- en bas des Réglages, « Pour essayer la maquette » ouvre les états qu'aucun geste n'amène ;
- `?fixe` dans l'adresse coupe les mouvements, pour les captures ;
- `index.html#g.Club photo` ouvre une demande d'entrée dans un groupe (`#c.` pour un canal, `#p.` pour un groupe qui a trop de
  demandes).

Limites : les bords du verre ne déforment le fond que dans Chromium. Le rendu des shaders et du verre de l'iPhone se juge
dans l'app, pas ici.

Écriture : Onest et autres polices sous licence OFL. Icônes : Phosphor (MIT). Émojis, photo et vidéo d'exemple : dessinés pour
le projet.
