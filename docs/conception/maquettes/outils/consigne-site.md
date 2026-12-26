# Consigne : un site de messagerie spectaculaire (Shhgone)

Verdict du propriétaire sur les 6 sites de `docs/conception/maquettes/service/` : « pas mal. J'aime les sites qui ont beaucoup d'éléments, pro, compliqués, où l'on voit
que ce sont des sites durs à réaliser. » La structure de site de service est bonne ; il manque l'ambition technique et la richesse. Vise le niveau des sites primés de lancement de
produit : le visiteur se dit « ils ont dû y passer des mois ». Mais on comprend toujours en 3 secondes que c'est une app de messagerie, et on voit la vraie app.

Regarde aussi `a-clair`, `e-essai` et `f-galerie` (ordi.jpg, puis leur code) : reprends leurs écrans, bulles, textes justes ; dépasse-les nettement, ne les recopie pas.

## Ce que « dur à réaliser » veut dire ici
- De la vraie technique : WebGL2 écrit à la main (aucune bibliothèque, aucune ressource extérieure), scènes pilotées par le défilement avec une chorégraphie continue (rien qui apparaît juste en
  fondu vers le haut), matière et lumière crédibles, profondeur, transitions entre sections qui se transforment l'une en l'autre, interface de l'app vivante dans la scène.
- De la densité maîtrisée : beaucoup de vrais éléments par écran (interface, détails, données, états qui bougent), alignés sur une grille stricte, hiérarchie claire. Riche, jamais brouillon.
- Du détail au pixel : reflets, bords, ombres, états de survol et de focus, micro-mouvements qui répondent au pointeur et au défilement, typographie très travaillée.
- Chaque effet sert à montrer une fonction. Pas de particules décoratives, pas de néon, pas de violet, pas de lueurs partout, pas de cartes identiques.
## Tenue
- Fluide : une seule boucle de rendu, arrêtée hors écran et onglet caché ; résolution adaptée ; vise 60 i/s sur un ordinateur ordinaire, un téléphone doit suivre. Le rendu logiciel d'ici est lent : mesure le coût en
  nombre de passes, de sommets et de pixels, pas en images par seconde. Sans WebGL ou en mouvement réduit : version fixe, belle et complète.
- Téléphone (390×844, 375×640) : une composition aussi ambitieuse, pensée pour lui, pas une réduction. Le défilement n'est jamais bloqué ni détourné ; les sections fixes restent courtes (page ≤ 16 écrans).
- Texte toujours net et lisible (HTML, jamais dans une texture sauf l'interface de l'app), contrastes vérifiés, menu et clavier utilisables.
- Fichiers : `docs/conception/maquettes/service/NOM/` : index.html, script.js, style.css, images ; chemins relatifs simples et écrits en toutes lettres (jamais construits par morceaux dans le code, pour pouvoir les
  intégrer automatiquement), polices `../funnel-*.woff2`, plus ordi.jpg (1440×900) et tel.jpg (390×844) du premier écran. Code clair, non minifié. Aucun commit, rien d'autre à toucher.
- Travaille dans ton dossier un dossier temporaire. Au moins trois passes de captures : à chaque étape importante du défilement, regarde l'image et corrige ce qui n'a pas l'air
  d'un travail de studio (proportions du téléphone, coins, lumière plate, vide, texte qui touche une image). Enregistre aussi une vidéo du défilement complet (`parcours.mp4`, 1280×800, 20 à 30 s, fluide : capture image par image
  avec un temps commandé, puis ffmpeg) dans ce dossier de travail.
Rapport final court : ce qui est fait, ce que tu as vérifié, limites réelles.

# Décision du propriétaire (25 décembre, soir), prime sur tout ce qui précède
« Aucun intérêt d'afficher sur le site l'option Face ID ou QR code ou appel vidéo ou audio. » Donc : aucune section, aucun écran, aucune icône, aucune promesse sur Face ID (ni « C'est bien toi ? », ni visage au trait),
QR code, appels audio ou vidéo, ni étapes d'inscription qui les montrent. Une mention brève reste possible dans les questions seulement si elle répond à une vraie question. L'écran de l'app utilisé dans une
scène ne met pas ces fonctions en avant (les onglets et icônes normaux de l'interface peuvent rester).
Le site montre seulement ce que les autres messageries n'ont pas, ou pas aussi bien :
1. chaque message s'efface, chez les deux, à l'heure choisie (contour de l'heure qui se vide) ;
2. « Tout effacer » : une question, « Confirmer », et tout disparaît d'un coup, tes messages chez les autres compris ; compte et contacts restent ;
3. photo « Prise à l'instant » (marque verte : vient de l'appareil photo de l'app, pas de la galerie) ;
4. message protégé par une question ou un code, trois essais au code puis effacé ;
5. plusieurs identités, dont des jetables qui s'éteignent ;
6. ce que le serveur reçoit : des blocs illisibles ; code public ; ni numéro ni e-mail.
Vérité : une capture d'écran reste possible ; un téléphone éteint n'efface qu'une fois rallumé et connecté ; l'app n'est pas sortie.

# Précision du propriétaire (25 décembre, soir)
« Pas de numéro, pas d'e-mail, etc., ça c'est des vrais plus, la sécurité, open source, confidentialité, et nos fonctionnalités. » Ces plus passent AU PREMIER PLAN, pas dans une ligne de bas de page :
- premier écran : « Ni numéro, ni e-mail » se lit tout de suite, avec le titre ;
- une grande scène à part pour l'inscription sans rien donner : ce que les autres demandent d'habitude (numéro, e-mail, carnet d'adresses) se désagrège, il ne reste qu'un nom de compte (ne nommer aucune autre messagerie) ;
- une grande scène « sécurité et confidentialité » : chiffré sur le téléphone, le serveur ne reçoit que des blocs illisibles, aucun traceur, aucune publicité ;
- une scène « code ouvert » : de vrais extraits du code du dépôt (lire les fichiers, ne rien inventer), le lien, et ce que chacun peut vérifier.
Puis les fonctions de l'app (effacement, Tout effacer, photo prise à l'instant, message protégé, identités).
Ne jamais écrire « 100 % sécurisé », « anonyme » ni « impossible à pirater ». Dire honnêtement ce que le serveur voit.
