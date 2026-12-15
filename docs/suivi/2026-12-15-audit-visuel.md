# Audit visuel et d'usage du site (15 décembre 2026)

Audit en lecture seule. Aucun fichier du code n'a été modifié.

## Méthode

- Site construit avec le compte (`SHH_SITE_COMPTES=1`) dans un dossier à part (pas `web/dist`), servi par une copie du binaire `server/shhdrop` sur le port 3917, avec un dossier de données dans le scratchpad (salons et comptes activés, appels fermés).
- Chromium (Playwright), avec une passkey simulée par l'authentificateur virtuel de Chromium (comme `ui-e2e/inscription-helpers.ts`).
- Deux appareils : téléphone (émulation iPhone 13, 390 × 844) et ordinateur (1440 × 900). Thèmes clair et sombre.
- Écrans vus : accueil, connexion, création de compte (clé de récupération, vérification, « Compte créé »), compte (4 sections), offres, sécurité, page 404, partages, liste des discussions (vide et remplie), création d'une discussion, conversation, carte « Invitez » et QR code, menu d'un message, paramètres de la discussion, fichiers, réglages (thème), états d'erreur (pseudo trop court, groupe de clé faux, trop de comptes créés).
- Contrôles automatiques sur chaque capture : défilement horizontal, éléments qui sortent de l'écran, texte coupé, erreurs de console, requêtes vers un autre site. Audit axe (WCAG 2 A et AA) sur l'accueil, la connexion, l'inscription, les offres, la sécurité, les discussions et la conversation. Parcours au clavier (Tab) sur l'accueil et la conversation.
- Captures : `/tmp/claude-0/s/868387176258/scratchpad/audit-captures/` (noms : `écran-appareil-thème.png`, `phone` = téléphone, `desk` = ordinateur).

## Ce qui va bien

- Aucune requête vers un site tiers, sur aucun écran.
- Aucun défilement horizontal de la page, sur aucun écran, téléphone et ordinateur.
- axe : 0 défaut sur toutes les pages testées, dans les deux thèmes.
- Aucune erreur JavaScript (`pageerror`).
- Les états d'erreur vus sont clairs et bien placés (pseudo, groupe de clé, trop de comptes créés).
- La messagerie est bien une app : plein écran, colonne à gauche sur ordinateur, liste puis conversation sur téléphone.

## Ce qui n'a pas pu être vérifié

- **Contacts** (recherche par pseudo, demandes, QR) : aucun écran n'existe encore. `web/src/contacts/` ne contient que l'API et le moteur, aucun composant `.svelte` ne les utilise.
- **Appels** : fermés dans cette configuration (pas de relais TURN). Seuls les boutons grisés ont été vus.
- **WebKit (Safari)** : non testé ici (passkey virtuelle seulement dans Chromium).

## Résumé

| Gravité | Nombre |
|---|---|
| Haute | 1 |
| Moyenne | 9 |
| Basse | 16 |

## Gravité haute

### H1. Nouvelle discussion : la carte « Invitez » est hors de l'écran

- **Écran** : conversation, juste après « Créer la discussion ». Téléphone et ordinateur, deux thèmes.
- **Problème** : le fil est collé en bas. La carte « Invitez » (lien, mot de passe, QR code) est en haut du fil, mais le fil s'ouvre défilé vers le bas (mesure : carte à −362 px, `scrollTop` 438). La personne voit une conversation vide. Rien ne dit qu'il faut remonter. C'est pourtant la seule chose à faire à ce moment : inviter quelqu'un. Cela contredit « ce qui est important se voit tout de suite ».
- **Correction** : à l'ouverture d'un salon sans message, placer le fil en haut (ou faire `scrollIntoView` sur la carte « Invitez »). Autre solution : quand le fil est presque vide, ne pas pousser le contenu en bas. Ajouter un test : la carte est dans la zone visible après la création.
- **Captures** : `salon-cree-vue-initiale-phone-light.png`, `salon-cree-vue-initiale-desk-light.png`, `conversation-invitez-phone-dark.png`, `conversation-invitez-desk-light.png` (vue réelle) ; `invitez-carte-phone-light.png`, `invitez-carte-desk-light.png` (la carte après défilement).

## Gravité moyenne

### M1. Pseudo trop court : la même erreur dite trois fois, et la liste bouge

- **Écran** : création de compte, téléphone et ordinateur.
- **Problème** : avec « a », on lit « 2 caractères au moins » en rouge, puis la règle « De 2 à 24 caractères » en rouge, et le carré du champ devient une croix rouge. Une seule information, dite trois fois. La ligne d'erreur s'insère au-dessus des règles et les fait descendre (élément qui bouge).
- **Correction** : ne pas ajouter de ligne d'erreur quand une règle de la liste la couvre déjà ; la règle rouge suffit. Sinon, réserver la place de la ligne d'erreur.
- **Captures** : `inscription-pseudo-court-phone-light.png`, `inscription-pseudo-court-phone-dark.png`.

### M2. Discussions vides sur ordinateur : deux messages qui se contredisent

- **Écran** : `/rooms` sans discussion, ordinateur.
- **Problème** : à gauche, « Aucune discussion » avec un bouton « Nouvelle discussion ». À droite, « Choisissez une discussion ou créez-en une ». Il n'y a rien à choisir. Le même message est dit deux fois.
- **Correction** : quand la liste est vide, laisser la zone de droite sans texte (ou y mettre le seul état vide, et pas à gauche).
- **Captures** : `salons-vide-desk-light.png`, `salons-vide-desk-dark.png`.

### M3. Fichiers sur téléphone : le filtre « Documents » est coupé

- **Écran** : conversation, menu ⋮, « Fichiers ». Téléphone.
- **Problème** : les quatre filtres « Tout · Photos · Vidéos · Documents » ne tiennent pas dans la carte. « Documents » est coupé en « Docume » (le groupe sort de 2 px de l'écran, défilement interne caché).
- **Correction** : réduire le padding des segments sur téléphone, ou libellés plus courts (« Docs »), ou icônes seules avec libellé accessible. Vérifier à 360 px de large.
- **Captures** : `salon-fichiers-phone-light.png`, `salon-fichiers-phone-dark.png`.

### M4. Passkey redemandée juste après la création du compte

- **Écran** : création de compte depuis l'accueil, puis onglet « Discussions ». Téléphone et ordinateur.
- **Problème** : quelques secondes après « Compte créé », la carte « Confirmez que c'est vous » redemande la passkey. C'est une étape de plus. Sur téléphone, la carte dit en plus « Sur ordinateur, votre téléphone vous la demandera » : phrase inutile sur ce téléphone, posée en vrac.
- **Correction** : garder la clé de la liste ouverte après l'inscription (la passkey vient d'être utilisée), comme le parcours `?next=room` qui ne la redemande pas. N'afficher la phrase « Sur ordinateur… » que sur ordinateur, et dans le composant « i ».
- **Captures** : `salons-confirmation-phone-light.png`, `salons-confirmation-phone-dark.png`.

### M5. Compte sur ordinateur : « Mes capacités » mal aligné

- **Écran** : Compte, section « Mes capacités », ordinateur.
- **Problème** : dans le bloc d'usage, les valeurs (« 0 Go sur 0,5 Go », « 0 sur 1 », « 2 Go au total ») s'arrêtent vers 975 px alors que la carte va jusqu'à 1136 px ; les deux barres n'ont pas la même longueur. Juste dessous, le tableau aligne ses valeurs à droite. La ligne « Appels audio et vidéo » est décalée vers la droite et sur deux lignes, sans rapport avec les lignes du dessus.
- **Correction** : une seule grille pour tout le bloc : libellé à gauche, valeur alignée à droite, barre pleine largeur sous la ligne. Mettre « Appels » dans le même format que « Places par discussion » ; la précision (« partagées, puis 30 min d'attente ») dans le composant « i ».
- **Capture** : `compte-desk-light.png` (page entière).

### M6. Fond clair coupé en bas des pages longues

- **Écran** : Compte (et ses sections), ordinateur, thème clair.
- **Problème** : le dégradé du fond s'arrête à la hauteur de la fenêtre (900 px). En dessous, une bande grise plate apparaît, avec une limite nette. On la voit en faisant défiler la page. Pas visible en sombre.
- **Correction** : poser le fond sur `body` avec `background-attachment: fixed` ou sur un calque `position: fixed; inset: 0`, au lieu d'un bloc de `100vh`.
- **Captures** : `compte-desk-light.png`, `compte-sec-passkeys-desk-light.png`.

### M7. Paramètres de la discussion : libellés et alignements peu clairs

- **Écran** : conversation, ⋮, « Paramètres de la discussion ». Téléphone et ordinateur.
- **Problème** : « Gestion de la discussion » est le titre d'un compteur « − 20 + » qui règle en fait des places ; le chiffre n'a pas d'unité. Ce titre est centré, alors que « Effacement après lecture » est à gauche. La couronne est seule sur sa ligne sous « (vous) ». « Renouveler la discussion : avec Plus ou Pro. Voir les offres » est un texte posé en vrac.
- **Correction** : titre « Places » (ou « Membres au plus »), aligné à gauche comme les autres sections ; couronne à côté du pseudo ; phrase sur le renouvellement dans le composant « i ».
- **Captures** : `salon-parametres-phone-light.png`, `salon-parametres-desk-light.png`.

### M8. Création d'une discussion : 9 à 13 secondes d'attente

- **Écran** : « Créer la discussion », téléphone et ordinateur.
- **Problème** : le bouton affiche « Vérification anti-robot en cours… » pendant 9 s (ordinateur) à 13 s (téléphone émulé) sur une machine de développement rapide. Sur un vrai téléphone moyen, ce sera plus long. Puis la zone de droite n'affiche que « … » pendant l'ouverture.
- **Correction** : lancer la preuve anti-robot dès l'ouverture du formulaire, pas au clic. Remplacer le « … » par l'en-tête de la discussion et un fil vide (squelette stable).
- **Captures** : `salon-ouverture-attente-phone-light.png`, `salon-ouverture-attente-desk-light.png`.

### M9. Compte sur ordinateur : colonne de contenu plus étroite que la carte du profil

- **Écran** : Compte, toutes les sections, ordinateur.
- **Problème** : la carte « Compte » et la carte du profil font toute la largeur ; le contenu des sections (passkeys, capacités) ne fait qu'environ 370 px et laisse un grand vide à droite. Les bords ne s'alignent pas.
- **Correction** : aligner le bord droit des sections sur celui de la carte du profil, ou réduire la largeur des deux cartes du haut à celle du contenu.
- **Captures** : `compte-sec-passkeys-desk-light.png`, `compte-desk-light.png`.

## Gravité basse

### B1. Carré vide dans le champ « Pseudo »
Création de compte, téléphone et ordinateur. Le carré vide à droite du champ ressemble à une case à cocher. Correction : ne rien afficher tant que le champ est vide. Captures : `inscription-phone-dark.png`, `inscription-desk-light.png`.

### B2. Création de compte sur ordinateur : textes répétés et texte en vrac
« Sans e-mail ni mot de passe » apparaît dans le grand titre, sous « Créer un compte » et dans la liste à gauche. « Pas de Bluetooth ? Créez le compte depuis votre téléphone. » est un texte libre. « Utilisez votre téléphone » (étapes 1 et 2) répète le bouton « Créer avec mon téléphone ». Correction : garder une seule mention ; passer la phrase Bluetooth dans le composant « i ». Captures : `inscription-desk-light.png`, `connexion-desk-light.png`.

### B3. Clé de récupération : beaucoup de texte et deux styles de boutons
Deux paragraphes de texte libre. « Copier » est dans le cadre de la clé, « Télécharger (.txt) » est dehors, avec un autre style. Le nom de l'étape (« 2 Clé de récupération ») est sur deux lignes sous la barre du milieu seulement. Correction : un seul paragraphe court, le reste dans « i » ; les deux boutons côte à côte, même style. Captures : `cle-recuperation-phone-light.png`, `cle-recuperation-desk-light.png`.

### B4. Champ en erreur avec deux contours
Vérification de la clé : le champ a un contour rouge (erreur) et l'anneau vert du focus en même temps. Correction : en erreur, anneau de focus de la couleur d'erreur. Captures : `verif-cle-erreur-phone-light.png`, `verif-cle-erreur-phone-dark.png`.

### B5. Discussion sans nom : deux pastilles différentes
L'en-tête montre « # », la liste montre « D ». Correction : la même pastille aux deux endroits. Captures : `invitez-qr-desk-light.png`, `salon-cree-vue-initiale-phone-light.png`.

### B6. Appels fermés : boutons grisés sans explication au toucher
L'explication n'est que dans l'attribut `title`, invisible au doigt. Correction : masquer les boutons quand les appels sont fermés, ou montrer l'explication dans le composant « i » au toucher. Captures : `conversation-phone-light.png`, `conversation-desk-light.png`.

### B7. Fenêtres de forme différente sur téléphone
« Paramètres » s'ouvre en feuille depuis le bas, « Fichiers » en carte au centre. Correction : la même forme (feuille du bas) pour les deux. Captures : `salon-parametres-phone-light.png`, `salon-fichiers-phone-light.png`.

### B8. « Afficher le QR code » ne change pas quand le QR est ouvert
Correction : « Masquer le QR code » une fois ouvert, ou un chevron qui tourne. Captures : `invitez-qr-desk-light.png`, `invitez-qr-phone-light.png`.

### B9. Carte « Invitez » collée aux bords sur téléphone
La carte touche les bords de l'écran, alors que le reste a une marge de 16 px. Capture : `invitez-carte-phone-light.png`.

### B10. Partages vides : pas d'action, style différent des Discussions
« Aucun partage de fichiers » n'a pas de bouton, et l'état vide n'a pas la même forme que « Aucune discussion ». Correction : même composant d'état vide, avec « Nouveau partage ». Captures : `partages-phone-light.png`, `salons-vide-phone-light.png`.

### B11. Interrupteur de thème ambigu
En sombre, le libellé dit « Mode jour » à côté de la lune allumée (il nomme l'action, pas l'état). Correction : libellé « Thème » fixe, l'interrupteur montre l'état. Captures : `menu-reglages-desk-dark.png`, `404-desk-light.png`.

### B12. Erreur de console à chaque création de discussion
`GET /api/rooms/description` répond 404 juste après la création (normal : pas encore de description), mais le navigateur l'écrit en erreur rouge dans la console. Correction : répondre 204 sans contenu quand il n'y a pas de description.

### B13. « Déconnexion » prend un onglet de la barre du bas sur téléphone
Action rare et sans retour à côté des onglets de tous les jours. Correction : la mettre dans « Compte » ou dans le menu. Capture : `salons-liste-phone-light.png`.

### B14. Offres : informations répétées
« Gratuit, sans compte » en haut, puis « 0 € sans compte » dans la carte ; la note a deux icônes (« i » et cadenas). Correction : une seule mention, une seule icône. Capture : `offres-phone-dark.png`.

### B15. Accueil très long et très écrit
Six sections de paragraphes (« Comment ça marche », « La vie d'un lien », « Ce qui reste hors de notre portée », etc.). Beaucoup de texte en vrac pour une page d'app. Correction : garder l'action et 2 ou 3 points courts ; le détail dans « i » ou sur la page Sécurité. Capture : `accueil-phone-light-full.png`.

### B16. Répétitions dans le compte
Le mot « Compte » est un grand titre dans une carte, puis « ‹ Compte » juste dessous sur téléphone. L'offre « Basique » est dans une pastille sur le bouton du compte (ordinateur, posée à cheval sur son bord) et à nouveau dans « Mes capacités ». Une ligne de discussion sans aperçu garde une deuxième ligne vide. Correction : retirer la carte de titre ; une seule mention de l'offre ; hauteur de ligne adaptée. Captures : `compte-sec-passkeys-phone-light.png`, `compte-desk-light.png`, `invitez-qr-desk-light.png`.

## À vérifier (non classé)

- Limite « Trop de comptes créés » : même adresse, même moment, le téléphone a affiché « Réessayez dans 2 h 21 » et l'ordinateur « Réessayez dans 21 min ». Deux compteurs différents ou un calcul différent ? Captures : `inscription-erreur-429-phone-light.png`, `inscription-erreur-429-desk-light.png`.
- Focus clavier d'une ligne de discussion sur ordinateur : la capture ne montre qu'un fond gris, sans l'anneau vert prévu par le style (`outline-offset: -2px` peut être caché par la pastille). Capture : `focus-conversation-desk.png`.
