# Constats · zone `salon-medias` (pièces jointes du salon)

Testeur exploratoire, 5 décembre 2026. Serveur d'essai `lancer.sh 20140` (vrai binaire, site avec compte), Chromium headless 153 (Playwright 1.63 global), créatrice sur ordinateur (1440 × 900), invitée sur téléphone (390 × 844, tactile), troisième membre sur ordinateur. Scripts : `scripts-salon-medias/s1-photos.js` à `s7-vocaux.js` ; journaux `s*.log` et résultats `s*.json` à côté ; captures `captures/salon-medias/`.

## Couvert
- Photos : une seule, plusieurs d'un coup (album de 6), envois séparés rapprochés, JPEG avec EXIF (fabricant, modèle, auteur, GPS) puis vérification du fichier reçu, PNG transparent avec texte `Author`, WebP avec EXIF, GIF animé, HEIC (fixture du dépôt), AVIF, JPEG de 17 Mo (> 16 Mio), PNG 20 000 × 20 000 (« bombe »), faux PNG (HTML renommé).
- Vidéos : MP4 H.264 5 s, WebM VP9, MOV HEVC, MP4 de 10 min, MP4 lourd (97 Mo) : envoi, lecture chez l'autre, durée de lecture.
- Fichiers quelconques : vide (0 octet), `.exe`, PDF au nom arabe, nom en émojis, nom de 240 caractères, `../../etc/passwd`, caractère RLO, SVG et HTML piégés.
- Taille maximale : fichier de exactement 524 222 464 octets (envoyé, 294 s), un octet de plus (refusé) ; enregistrement du 500 Mo par l'autre membre (52 s).
- Cadence et quotas : 130 fichiers d'un coup ; quota du jour par connexion (atteint en vrai, voir SM-3) ; budget de 2 Go du salon (lecture de code, voir « non couvert »).
- Téléchargement et aperçu par les autres (« Enregistrer », vidéo « Lire la vidéo »), accusés « Ouvert » / « Téléchargé » chez l'expéditrice.
- Sélection multiple : appui long au doigt (CDP), barre « Sélection », « Tout sélectionner », archive `.zip`, limite de 200 Mo.
- Vocaux : micro factice de Chromium ; toucher (verrou), maintenir et relâcher, maintenir et glisser (annuler), appui très court, à la souris et au doigt ; lecture chez l'autre, vitesse 2×.
- Rechargement (retour par le lien et le mot de passe), membre hors ligne pendant des envois (`setOffline`), expéditrice hors ligne pendant un envoi, membre arrivé après des envois.
- Écran « Fichiers », destruction du salon par la créatrice et effet sur les pièces chez l'invitée.
- Journal du serveur (aucune adresse IP, aucun nom de fichier) et stockage du navigateur de l'invitée (seulement la base `shhdrop-salon`).

## Non couvert (et pourquoi)
- **Budget de 2 Go du salon rempli pour de vrai** : 4 × 500 Mo réservés par `fallocate` sur un disque partagé qui n'avait que 7,3 Go libres (autres agents) ; et le quota du jour par connexion du serveur d'essai (`SHH_STORAGE_MAX` 4 Gio ⇒ 512 Mio par connexion et par jour) bloque avant. Le chemin a été lu dans le code (SM-12).
- **Renouvellement du salon** : réservé à Plus et Pro ; pas de pass posé dans cette campagne (la manipulation de `paiements.db` sort de ma zone). L'effacement des pièces au renouvellement n'a donc été vu que dans le code et la spécification.
- **Plafond de sortie par pièce (`egress_limit`) et budget de lecture (`relu`)** : non atteignables par l'interface, car une pièce déjà lue est gardée en mémoire et un rechargement fait perdre tout l'historique (SM-7) ; un client modifié serait nécessaire.
- **Vraie photo HEIC d'iPhone et Safari** : WebKit non lancé (passkey virtuelle réservée à Chromium) ; la fixture HEIC du dépôt fait 1 Ko.
- **Noms de fichiers non ASCII au téléchargement** : le Chromium headless de la machine renomme tout fichier non ASCII en `download` (même `café.txt` hors du site) : artefact de l'outil, non remonté.

## Constats

### SM-1 · La page se fige pendant le chiffrement d'un gros fichier
- Type : performance
- Gravité : élevée
- Où : salon, envoi d'une pièce ; `web/src/salon/pieces.ts:156` (`sealFinal` de tout le fichier avant `creerPiece`, dans la page)
- Constat : `s8-file.js`. Pendant l'envoi de `lourde.mp4` (97 Mo), une sonde `setInterval(100 ms)` posée dans la page de l'expéditrice mesure 53 relevés en 50 s : retard maximal 2,6 s, 95ᵉ centile 2,4 s, 23 relevés à plus d'une seconde. Un clic sur « Envoyer » (texte tapé juste après la vidéo) n'est pris en compte qu'après **41 s** (`clic Envoyer accepté après 41173 ms`). Le fichier de 500 Mo (`s6-gros.js`) a pris **294 s** dans les mêmes conditions : l'onglet reste presque inutilisable pendant ces 5 minutes (machine d'essai à 4 cœurs partagés ; l'ordre de grandeur sera plus faible sur un ordinateur récent, mais un téléphone milieu de gamme sera pire).
- Pourquoi c'est un problème : la messagerie ne répond plus (saisie, défilement, lecture des messages des autres, bouton micro) dès qu'on joint une vidéo ; l'utilisateur croit à un plantage et ferme l'onglet, ce qui perd l'envoi.
- Proposition : (1) recommandé : faire le chiffrement de la pièce dans un Worker (le moteur wasm y est chargeable), la page ne recevant que la progression ; (2) à défaut, chiffrer par segments au fil de l'envoi (`elementSealer` par tranche de 4 Mio, avec `await` entre les tranches) au lieu de sceller tout le fichier avant le premier segment.
- Question au propriétaire : déplacer le chiffrement des pièces du salon dans un Worker (oui/non) ?

### SM-2 · Barre de progression immobile à 0 pendant tout le chiffrement
- Type : performance
- Gravité : moyenne
- Où : bulle d'une pièce en cours d'envoi, `web/src/salon/pieces.ts:156-174` (progrès seulement après chaque segment envoyé)
- Constat : 97 Mo : `prog=0` de t = 1 s à t = 57 s, puis directement « Vu » (`s5.log`). 500 Mo : `prog=0` à chaque relevé de 6 s à 288 s, puis « Envoyé » à 294 s (`s6.log`). Capture `s8-file-attente-pc.png` : barres vides et icône d'horloge, aucun texte « Chiffrement… », aucun pourcentage.
- Pourquoi c'est un problème : rien ne distingue un envoi qui travaille d'un envoi bloqué ; avec SM-1, l'utilisateur n'a aucun retour pendant des minutes.
- Proposition : (1) recommandé : deux phases visibles, « Chiffrement… n % » (progrès du scellement, à remonter de `elementSealer`) puis « Envoi… n % » ; (2) au minimum une barre indéterminée animée et le texte « Préparation du fichier… » tant que `prog` vaut 0.
- Question au propriétaire : afficher deux phases (chiffrement puis envoi) dans la bulle (oui/non) ?

### SM-3 · Rafale de fichiers : la limite de 60 requêtes par minute casse l'envoi après 47 pièces
- Type : bug
- Gravité : élevée
- Où : `server/internal/limits/limits.go:51` (`RequestsPerMin = 60`, par connexion), `web/src/salon/salon.svelte.ts:1239-1250` (file d'envoi : échec définitif au premier refus)
- Constat : `s3-cadence.js` : 130 petits fichiers choisis d'un coup. Les 47 premiers partent, puis 429 « limit » (fenêtre fixe à la minute, `Retry-After` 25 s) : **les 83 suivants échouent tous en quelques secondes**, chacun marqué « Doucement : réessayez dans 25 s. » et « Pas envoyé » (capture `s3-cadence-fin-pc.png`). Rien n'est relancé ensuite (relevés jusqu'à t = 330 s). La règle annoncée par la spécification (v3 §14.3) est 120 pièces par heure et par personne ; c'est la limite générale des requêtes, commune à toutes les personnes derrière la même box (les trois membres de l'essai partagent 127.0.0.1), qui coupe bien avant.
- Pourquoi c'est un problème : choisir 50 photos de vacances (geste courant) en perd la moitié ; à deux sur le même Wi-Fi, encore moins passent. Le message promet un nouvel essai qui n'a jamais lieu.
- Proposition : (1) recommandé : la file d'envoi respecte `Retry-After` (attente puis même création, comme le fait déjà le client pour `0x0B`) au lieu d'échouer, en gardant une seule pièce en vol ; (2) côté serveur, compter `POST /api/rooms/attachments` à part (seau des pièces seulement) ou le faire passer par `AllowSegment` ; (3) au minimum, à la sélection, refuser au-delà de N fichiers avec un message clair.
- Question au propriétaire : faire attendre la file d'envoi au lieu d'échouer sur un 429 (oui/non) ?

### SM-4 · Une pièce qui échoue n'est jamais relancée et ne peut pas l'être
- Type : à repenser
- Gravité : élevée
- Où : bulle « Pas envoyé » d'une pièce ; `web/src/routes/salon/Conversation.svelte:731-732` (seul `trop_grand` a un bouton) ; `pieces.ts:158` (`creerPiece` hors de `EnvoiRepris`)
- Constat : `s4-retour.js` : l'expéditrice passe hors ligne (`setOffline`), joint `album-4.jpg`, revient en ligne 30 s plus tard : la pièce reste « Pas envoyé », l'autre membre ne la reçoit jamais. Seul bouton sur la bulle : « Enregistrer » ; le menu « Actions du message » n'existe pas sur cette bulle (pas d'`id`). Même chose pour les 83 pièces de SM-3 et pour le refus de quota de SM-5. Le texte, lui, est repris automatiquement après une coupure.
- Pourquoi c'est un problème : il faut retrouver et rechoisir chaque fichier à la main ; avec 83 échecs, c'est impraticable ; un trajet en métro suffit à perdre une photo.
- Proposition : (1) recommandé : faire passer aussi la création (`creerPiece`) par la reprise patiente (`EnvoiRepris.avecPatience`) pour les coupures réseau et 5xx, et ajouter « Réessayer » (une pièce) et « Tout réessayer » (barre au-dessus de la saisie) pour les refus temporaires ; (2) au minimum « Retirer » sur une bulle en échec.
- Question au propriétaire : ajouter « Réessayer » sur les pièces en échec et la reprise automatique après une coupure (oui/non) ?

### SM-5 · Quota du jour atteint : « Doucement : réessayez dans 13 h 34. »
- Type : texte
- Gravité : moyenne
- Où : `web/src/routes/salon/Conversation.svelte:157` (tout 429 « limit » devient « Doucement… ») ; `server/internal/api/handlers_salon_pieces.go:117-125` (`BeginPiece` : volume du jour de la connexion, commun aux partages et aux pièces de tous les salons)
- Constat : `s5-volume.js` : après une vidéo de 97 Mo, un fichier de 500 Mo est refusé à la création : bulle « gros-1.bin 500 Mo … Doucement : réessayez dans 13 h 34. … Pas envoyé ». Sur le serveur d'essai, la part par connexion est 512 Mio par jour (`SHH_STORAGE_MAX` 4 Gio ÷ 8) ; en production, 4 Gio par connexion (IPv4 ou /64) et par jour, **partagés avec les partages et avec toutes les personnes de la même box**, alors que le salon annonce 2 Go par salon.
- Pourquoi c'est un problème : « Doucement » laisse croire à un excès de vitesse ; « 13 h 34 » sans contexte paraît absurde ; personne ne comprend qu'un partage fait ce matin par un proche, sur le même Wi-Fi, réduit ce qu'on peut joindre dans un salon.
- Proposition : (1) recommandé : code distinct côté serveur pour le quota du jour (par exemple 429 `quota`), message « Volume d'envoi du jour atteint pour cette connexion (partages et salons, appareils du même réseau compris). Réessayez après minuit. » ; (2) dire dans l'aide du salon que les pièces comptent dans le volume du jour.
- Question au propriétaire : distinguer le quota du jour de la cadence dans l'API et dans l'écran (oui/non) ?

### SM-6 · Délai « réessayez dans 14 s » figé, sans relance
- Type : illogique
- Gravité : faible
- Où : `Conversation.svelte:157` (pièces) comparé à `Conversation.svelte:981` (messages : `salon.room.ralenti`, compte à rebours et reprise)
- Constat : capture `s3-cadence-fin-pc.png` : 83 bulles affichent « Doucement : réessayez dans 14 s. » (ou 13 s) plusieurs minutes après, sans décompte ni nouvel essai. Pour un message texte limité (`0x0B`), l'écran dit « Doucement : envoi repris dans N s » avec un vrai compte à rebours et renvoie seul.
- Pourquoi c'est un problème : texte faux dès la seconde suivante ; deux comportements différents pour le même mot « Doucement ».
- Proposition : (1) recommandé : avec SM-3/SM-4, reprise automatique et même texte que les messages (« envoi repris dans N s », décompté) ; (2) sinon un texte sans durée : « Trop d'envois d'un coup. Réessayez dans un instant. » plus « Réessayer ».
- Question au propriétaire : aligner les pièces sur le comportement des messages (compte à rebours puis renvoi automatique) (oui/non) ?

### SM-7 · Retour après rechargement, ou arrivée tardive : fil vide sans explication
- Type : texte
- Gravité : moyenne
- Où : conversation à l'arrivée ; spec v3 §3.6 (« Il ne relit pas les messages d'avant son retour »)
- Constat : `s4-retour.js` : l'invitée a reçu une photo, une vidéo et un document, recharge la page (« Lien incomplet »), rouvre le lien et tape le mot de passe : elle retrouve sa place mais un **fil entièrement vide** (capture `s4-retour1-tel.png`), quatre fois de suite. Un troisième membre arrivé après les envois voit aussi un fil vide (`s4-tardif-pc.png`) ; il ne reçoit que les pièces envoyées après lui. Aucune ligne ne dit que l'historique n'est pas lisible.
- Pourquoi c'est un problème : comportement voulu (MLS), mais sans phrase, l'utilisateur croit que les fichiers ont été effacés ou que le salon a été vidé ; il redemande tout. Les expéditeurs voient pourtant « Ouvert »/« Téléchargé » d'avant.
- Proposition : (1) recommandé : ligne système en tête du fil après un retour ou une arrivée : « Les messages et fichiers envoyés avant votre arrivée (ou avant le rechargement) ne peuvent pas être lus sur cet appareil : ils restent chiffrés pour les autres. » ; (2) avertir avant de recharger (`beforeunload` déjà présent ailleurs) que l'historique et les fichiers reçus seront perdus sur cet appareil.
- Question au propriétaire : ajouter la ligne système « messages d'avant illisibles » au retour et à l'arrivée (oui/non) ?

### SM-8 · Une photo attend derrière une vidéo lourde ; aucune annulation possible
- Type : à repenser
- Gravité : moyenne
- Où : `web/src/salon/salon.svelte.ts:1238-1239` (« Une pièce à la fois »)
- Constat : `s8-file.js` : vidéo de 97 Mo, puis aussitôt une photo de 8 Ko et un texte. Le texte arrive chez l'autre en 41 s (retard dû à SM-1), la photo seulement après **49 s** ; l'ordre est inversé (texte avant la vidéo et la photo envoyées avant lui, capture `s8-file-attente-pc.png`). Derrière un fichier de 500 Mo, une photo attendrait environ 5 minutes. La bulle d'un envoi en cours n'offre que « Enregistrer » : pas d'« Annuler » (le `signal` d'abandon existe dans `envoyerPiece`, mais rien ne l'expose).
- Pourquoi c'est un problème : un gros envoi bloque toute la conversation en pièces jointes ; un fichier choisi par erreur ne peut pas être arrêté (sauf fermer l'onglet).
- Proposition : (1) recommandé : bouton « Annuler » sur la bulle en cours d'envoi (abandon, pièce rendue côté serveur par `PieceSansSegment`), et faire passer en tête les pièces de moins de 16 Mo ; (2) au minimum afficher « En attente » sur les pièces de la file.
- Question au propriétaire : ajouter « Annuler » sur une pièce en cours d'envoi (oui/non) ?

### SM-9 · Albums : des envois séparés s'enchaînent sans fin, ni « +N » ni limite à 4
- Type : bug
- Gravité : moyenne
- Où : `web/src/routes/salon/Conversation.svelte:47-66` (chaîne tant que deux photos consécutives ont moins d'une minute d'écart) ; spec v3 §14.3 (« grille de 2 à 4 vignettes, « +N » »)
- Constat : `s1-photos.js` : une photo seule, puis 6 photos choisies ensemble 30 s après, puis trois photos envoyées une à une à 2,5 s d'intervalle : **une seule grille de 10 photos** (captures `s1-album-tel.png`, `s1-formats-tel.png`), sans « +N » (`plus: ''`). La photo de 17 Mo et l'image non affichable sont aussi rangées dans la grille (SM-10).
- Pourquoi c'est un problème : contraire à la spécification ; des photos envoyées à part (avec un texte prévu entre elles, ou par deux personnes qui alternent) se fondent dans un même album ; une grille de 30 photos remplit l'écran du téléphone.
- Proposition : (1) recommandé : un album = les fichiers d'une même sélection (marquer le lot dans le message `piece`, par exemple un identifiant de lot chiffré), au plus 4 cases visibles, la 4ᵉ avec « +N » qui ouvre la galerie ; (2) à défaut, couper la chaîne à 1 min depuis la **première** photo et limiter l'affichage à 4 + « +N ».
- Question au propriétaire : un album = une seule sélection de fichiers, affiché en 4 cases au plus avec « +N » (oui/non) ?

### SM-10 · Grille d'album : cases cassées et accusés qui débordent
- Type : mobile
- Gravité : moyenne
- Où : `Conversation.svelte:2030-2110` (styles `.album`) ; `Piece.svelte`
- Constat : capture `s1-grandes-tel.png` : la photo de 17 Mo et le PNG 20 000 × 20 000 occupent deux cases de la grille sans vignette ; le nom (« grande-20mo.jpg ») passe sous le bouton « ⋮ », « Enregistrer » chevauche l'heure, le message d'erreur de huit lignes déborde de la case. Capture `s1-album-pc.png` (expéditrice, ordinateur) : sous les vignettes, « Ouvert » se coupe en « Ouver / t », « Téléchargé » en « Télécharg », et chevauchent l'heure.
- Pourquoi c'est un problème : la grille devient illisible dès qu'une seule photo n'est pas affichable ; les accusés, voulus par la spécification (§14.2), sont illisibles.
- Proposition : (1) recommandé : ne mettre dans un album que les images effectivement affichées (les autres en bulle « fichier » normale) et afficher les accusés d'un album en une ligne sous la grille (« Ouvert par 2 / 3 ») ; (2) sinon `overflow: hidden` et texte tronqué dans les cases.
- Question au propriétaire : sortir de l'album les images non affichées et regrouper les accusés sous la grille (oui/non) ?

### SM-11 · Photo de plus de 16 Mo : ni vignette ni bouton pour l'afficher
- Type : limite à enlever/assouplir
- Gravité : moyenne
- Où : `web/src/routes/salon/Piece.svelte:20,85-90` (`auto` ≤ `AFFICHE_MAX` ; bouton « Lire » réservé aux vidéos)
- Constat : `grande-20mo.jpg` (18,1 Mo, 6 000 × 4 000) arrive chez l'autre en « 17 Mo · Enregistrer » sans aucun moyen de la voir dans le salon (`img: false`, capture `s1-grandes-tel.png`). Les vidéos de 500 Mo, elles, ont « Lire la vidéo ».
- Pourquoi c'est un problème : les photos de téléphones 48 Mpx dépassent souvent 16 Mo ; le destinataire doit enregistrer le fichier puis l'ouvrir ailleurs, alors que la vidéo, bien plus lourde, se lit sur place.
- Proposition : (1) recommandé : bouton « Afficher la photo » pour les images de 16 à 50 Mo (même contrôle de dimensions `previewable` qu'aujourd'hui) ; (2) relever `AFFICHE_MAX` à 32 Mio pour les images seulement.
- Question au propriétaire : ajouter « Afficher la photo » au-delà de 16 Mo (oui/non) ?

### SM-12 · Salon plein ou serveur plein : messages faux ou absents
- Type : texte
- Gravité : moyenne
- Où : `Conversation.svelte:155-161` (`echec`) ; `server/internal/salon/pieces.go:248-262` (réservation de la taille du palier : `ErrBudget`, puis `ErrFull`) ; `server/internal/api/handlers_salon.go:83-86`
- Constat (lecture de code, non reproduit : voir « Non couvert ») : la création réserve d'un coup la taille du palier ; un fichier de 500 Mo dans un salon qui a 1,7 Go de pièces est refusé `409 budget`, et l'écran dit « Le salon est plein : 2 Go atteints. » alors qu'il reste 300 Mo et que de petits fichiers passent encore. Si c'est le disque du serveur qui est plein (`ErrFull` → `409 full`), `echec()` ne connaît que `plein` : la bulle n'affiche que « Pas envoyé », sans cause.
- Pourquoi c'est un problème : chiffre faux, utilisateur qui croit le salon bloqué ; aucune explication quand le serveur est saturé.
- Proposition : (1) recommandé : « Pas assez de place dans le salon pour ce fichier (reste : 300 Mo sur 2 Go). » (place restante à ajouter dans la réponse `budget`, ou calculée sur l'appareil à partir des pièces vues) et traduire `full` en « Le serveur est plein pour l'instant. Réessayez plus tard. » ; (2) au minimum mapper `full`.
- Question au propriétaire : afficher la place restante du salon dans le refus « budget » (oui/non) ?

### SM-13 · Photos HEIC (iPhone) et AVIF traitées comme des documents
- Type : limite à enlever/assouplir
- Gravité : moyenne
- Où : `web/src/salon/affichage.ts:9` (`IMAGES_SURES` : JPEG, PNG, WebP, GIF)
- Constat : `photo-iphone.heic` et `photo.avif` arrivent en ligne de document (« photo-iphone.heic 1,1 Ko · Enregistrer », capture `s1-formats-tel.png`), sans vignette ni place dans l'album ou l'onglet « Photos » de l'écran Fichiers. AVIF est décodé par tous les navigateurs actuels ; HEIC par Safari (iPhone, Mac).
- Pourquoi c'est un problème : le format par défaut de l'appareil photo de l'iPhone ne s'affiche jamais, même entre deux iPhone ; les apps natives à venir (Flutter) sauront décoder HEIC, le site doit avoir le même tri (« photo » ou « document »).
- Proposition : (1) recommandé : ajouter `image/avif` à `IMAGES_SURES`, et `image/heic`/`image/heif` en « image » quand le navigateur sait décoder (essai `createImageBitmap` dans `previewable`), sinon ligne « Photo HEIC · Enregistrer » ; (2) classer au moins HEIC/AVIF dans « Photos » de l'écran Fichiers.
- Question au propriétaire : afficher AVIF partout et HEIC là où le navigateur sait le décoder (oui/non) ?

### SM-14 · Pas de visionneuse, et « Ouvert » est envoyé dès que la vignette s'affiche
- Type : illogique
- Gravité : moyenne
- Où : `web/src/routes/salon/Piece.svelte:47` (`onload` + `estVu` ⇒ `piece_ouverte`) ; spec v3 §14.2 et §14.6 (« affiché dans la visionneuse », « toucher un fichier l'ouvre dans la visionneuse »)
- Constat : toucher une photo ne fait rien (`après clic image { dialog: false }`, capture `s1-clic-image.png`) : aucune visionneuse, aucun agrandissement, pas de galerie. Chez l'expéditrice, chaque photo passe à « Ouvert » dès que l'autre a fait défiler le fil (`s1-album-pc.png`, `s9-reponse-photo-pc.png`), alors que l'écran « Fichiers » de la destinataire dit encore « Nouveau » pour la même photo (`s7-fichiers-tel.png`).
- Pourquoi c'est un problème : « Ouvert » double « Vu » et apprend à l'expéditeur une information que la spécification présente comme un geste volontaire ; deux écrans se contredisent ; sur téléphone, une photo de 6 000 px reste réduite à 300 px sans zoom.
- Proposition : (1) recommandé : visionneuse plein écran au toucher (photos et vidéos du salon, balayage entre elles, « Enregistrer »), et n'envoyer « Ouvert » qu'à l'ouverture de la visionneuse ; (2) à défaut, supprimer l'accusé « Ouvert » des photos (« Vu » suffit) et aligner « Nouveau » sur « Vu ».
- Question au propriétaire : faire une visionneuse et ne compter « Ouvert » qu'à son ouverture (oui/non) ?

### SM-15 · Vidéo : aucun aperçu, et tout le fichier est chargé avant la lecture
- Type : performance
- Gravité : faible
- Où : `Piece.svelte:85-90` ; `salon.svelte.ts:1264-1268` (`lire(…, PIECE_MAX)` pour une vidéo)
- Constat : les vidéos arrivent en « courte.mp4 79 Ko · Lire la vidéo · Enregistrer » sans image (`s2-videos-tel.png`). « Lire la vidéo » télécharge et déchiffre la vidéo entière avant d'afficher le lecteur : 5,4 s pour 97 Mo en local (`s5.log`), soit plusieurs minutes pour 500 Mo sur un vrai réseau, sans progression visible (bouton seulement « occupé »). Le fichier reste ensuite en mémoire pour la session.
- Pourquoi c'est un problème : on ne sait pas ce qu'est la vidéo avant de payer tout le téléchargement ; aucune estimation d'attente.
- Proposition : (1) recommandé : pourcentage dans le bouton pendant la lecture (« Lecture… 34 % ») et, à l'envoi, une petite vignette JPEG (première image, prise sur l'appareil de l'expéditeur) jointe chiffrée au message `piece` ; (2) au minimum la durée affichée avant lecture (`dureeMs` existe déjà pour les vocaux).
- Question au propriétaire : joindre une vignette chiffrée aux vidéos envoyées (oui/non) ?

### SM-16 · Noms très longs : débordement hors de la bulle et de l'écran Fichiers
- Type : mobile
- Gravité : faible
- Où : `Piece.svelte` (`.fic .nom`) ; `Fichiers.svelte`
- Constat : nom de 240 caractères (gardé à environ 120 par le moteur) : chez l'expéditrice, sur ordinateur, le nom sort de la bulle à droite et passe sous « Enregistrer » (`s2-telquel.png`). Écran Fichiers sur ordinateur : « album-1.jpg » se coupe sur deux lignes et « Ana95e481 » chevauche « Enregistrer » (`s7-fichiers-pc.png`).
- Pourquoi c'est un problème : texte illisible, bouton partiellement couvert.
- Proposition : (1) recommandé : `min-width: 0; overflow-wrap: anywhere` sur le nom, ou une ligne avec ellipse au milieu (« xxxxx…xxxx.txt ») et le nom complet en `title` ; (2) dans Fichiers, boutons sous le nom quand la place manque.
- Question au propriétaire : couper les noms trop longs au milieu avec « … » en gardant l'extension (oui/non) ?

### SM-17 · Image illisible : image cassée chez l'expéditeur, message d'erreur chez les autres
- Type : bug
- Gravité : faible
- Où : `salon.svelte.ts:1235-1236` (adresse `blob:` de l'original sans contrôle `previewable`)
- Constat : `faux.png` (HTML nommé `.png`, type `image/png`) : chez l'expéditrice, icône d'image cassée, « 125 octets » et « Enregistrer » se chevauchent (`s2-telquel.png`) ; chez l'autre, « Cette image ne peut pas être affichée ici… » (correct). Même cas pour le PNG 20 000 × 20 000.
- Pourquoi c'est un problème : l'expéditeur ne voit pas ce que les autres verront ; une bombe de décompression est décodée chez lui.
- Proposition : (1) recommandé : appliquer `previewable` aussi à l'original de l'expéditeur avant de créer l'adresse `blob:` ; (2) sinon le même message d'erreur des deux côtés.
- Question au propriétaire : contrôler aussi les images chez l'expéditeur (oui/non) ?

### SM-18 · « Envoyer tel quel » : nom arabe mal orienté, ordre changé, accord
- Type : texte
- Gravité : faible
- Où : bandeau « Ces fichiers n'ont pas pu être nettoyés… », `Conversation.svelte:954-960` ; `salon.svelte.ts:1205-1210`
- Constat : capture `s2-telquel.png` : « عقد العمل النهائي.pdf » est affiché « pdf.عقد العمل النهائي » (pas d'isolation bidirectionnelle dans la liste) ; ce PDF, 3ᵉ de la sélection, arrive **en dernier** chez l'autre, après les fichiers nettoyés ; la question dit « Les envoyer tels quels ? » et le bouton « Envoyer tel quel » (singulier) même pour plusieurs fichiers. Le bandeau ne dit pas que les autres fichiers sont déjà partis.
- Pourquoi c'est un problème : nom méconnaissable, ordre de la conversation différent de la sélection, faute d'accord.
- Proposition : (1) recommandé : `<bdi>` autour de chaque nom, bouton « Envoyer tels quels » au pluriel (« tel quel » si un seul), et phrase « Les autres fichiers sont partis. » ; (2) garder l'ordre : attendre la réponse avant d'envoyer la suite de la sélection.
- Question au propriétaire : garder l'ordre de la sélection quitte à attendre la réponse au bandeau (oui/non) ?

### SM-19 · « Modifier » sur un fichier : texte invisible, mais « modifié » chez tous
- Type : bug
- Gravité : moyenne
- Où : menu d'un message-pièce, `Conversation.svelte:776-777` (« Modifier » proposé pour toute bulle de soi, pièce comprise)
- Constat : `s9-menu.js` : « Modifier » sur `rapport.txt` ouvre la saisie vide ; « Voici la légende ajoutée au fichier » puis Entrée : chez l'autre, la bulle affiche « rapport.txt · 18 octets · Enregistrer · modifié · 10 h 49 », **sans le texte** ; chez l'expéditrice, pareil (`s9-reponse-photo-pc.png`).
- Pourquoi c'est un problème : la mention « modifié » fait croire à un changement du fichier ; le texte tapé est envoyé (chiffré) mais jamais montré.
- Proposition : (1) recommandé : retirer « Modifier » du menu des pièces (comme « Copier ») ; (2) ou en faire une vraie légende affichée sous la pièce.
- Question au propriétaire : retirer « Modifier » des messages-pièces (A) ou en faire une légende visible (B) ?

### SM-20 · « Copier » sur un fichier vide le presse-papiers
- Type : bug
- Gravité : faible
- Où : `Conversation.svelte:774` (« Copier » pour toute bulle)
- Constat : `s9-menu.js` : « Copier » sur `rapport.txt` appelle `navigator.clipboard.writeText("")` (espion : `""`) : le presse-papiers de l'utilisateur est remplacé par une chaîne vide.
- Pourquoi c'est un problème : perte silencieuse de ce que l'utilisateur avait copié.
- Proposition : (1) recommandé : masquer « Copier » quand la bulle n'a pas de texte ; (2) ou copier le nom du fichier.
- Question au propriétaire : masquer « Copier » sur les pièces sans texte (oui/non) ?

### SM-21 · Réponse à une photo : la citation ne montre que le pseudo
- Type : à repenser
- Gravité : faible
- Où : citation d'une réponse (`Conversation.svelte`, bloc de réponse)
- Constat : l'invitée répond « jolie photo » à une photo : la citation affiche « Ana3efeda » et rien d'autre (`s9-reponse-photo-pc.png`), ni vignette, ni « Photo », ni nom de fichier.
- Pourquoi c'est un problème : dans un album de 10 photos, impossible de savoir à laquelle on répond.
- Proposition : (1) recommandé : « 📷 Photo » ou « 📎 nom du fichier » dans la citation, avec la vignette si elle est déjà en mémoire ; (2) au minimum le nom du fichier.
- Question au propriétaire : montrer le type et le nom de la pièce citée (oui/non) ?

### SM-22 · Écran Fichiers : liste au lieu de grille, pièces jamais envoyées listées
- Type : illogique
- Gravité : faible
- Où : `web/src/routes/salon/Fichiers.svelte` ; spec v3 §14.6 (« grille pour les photos et vidéos »)
- Constat : `s7-vocaux.js` : les photos et vidéos sont en liste avec une petite vignette (`s7-fichiers-tel.png`) ; les vocaux restés « Pas envoyé » (réserve vocale) figurent dans la liste de leur auteur avec « Enregistrer » et « Voir dans la conversation » (`s7-fichiers-pc.png` : « vocal.webm · 29 Ko » d'Ana, jamais reçu par l'autre). Sur ordinateur, les filtres « Tout / Photos / Vidéos / Documents / Vocaux » passent sur deux lignes inégales.
- Pourquoi c'est un problème : écart avec la spécification ; l'écran donne pour partagé un fichier que personne n'a reçu.
- Proposition : (1) recommandé : exclure de l'écran les pièces sans `ref` en échec (ou les marquer « Pas envoyé ») et passer l'onglet « Photos »/« Vidéos » en grille ; (2) filtres en une ligne défilante.
- Question au propriétaire : retirer de « Fichiers » les pièces jamais envoyées (oui/non) ?

### SM-23 · Fichier trop gros : message qui ne dit pas lequel
- Type : texte
- Gravité : faible
- Où : `salon.svelte.ts:1192-1194`, `Conversation.svelte:954` (`salon.piece.err.trop_gros`)
- Constat : `trop-gros.bin` (524 222 465 octets, un de plus que le maximum) : refus immédiat, sans envoi, « Fichier trop lourd : 500 Mo au plus par fichier. » sous la saisie (`s2-trop-gros.png`) : correct. Mais dans une sélection de plusieurs fichiers, le message est le même, sans nom, et reste affiché jusqu'au prochain envoi ; espace ordinaire avant les deux-points (les autres textes du salon utilisent l'espace insécable fine).
- Pourquoi c'est un problème : avec 20 fichiers choisis, on ne sait pas lequel n'est pas parti.
- Proposition : (1) recommandé : « Non envoyé, trop lourd (500 Mo au plus) : nom1, nom2. » avec `<bdi>` et bouton de fermeture ; (2) espace insécable fine ` `.
- Question au propriétaire : nommer les fichiers refusés pour leur taille (oui/non) ?

### SM-24 · Texte du refus « relu » inexact
- Type : texte
- Gravité : faible
- Où : `web/src/i18n/fr.ts:1791` (`salon.piece.err.relu`), spec v3 §14.3
- Constat (lecture de code et de spec) : le texte dit « chaque participant ne peut le télécharger qu'une fois » ; en réalité le budget par jeton vaut deux lectures du fichier plus les segments 0 et dernier (`share.ReadBudget`), et une pièce déjà lue s'enregistre ensuite sans limite depuis la mémoire (`salon.svelte.ts:1131-1132`). La spécification annonce un autre texte (« Vous avez atteint votre limite de lecture pour ce fichier… »).
- Pourquoi c'est un problème : règle annoncée différente de la règle réelle et de la spécification.
- Proposition : (1) recommandé : reprendre le texte de la spécification ; (2) ou mettre la spécification à jour avec le texte actuel corrigé (« plus d'une fois »).
- Question au propriétaire : revenir au texte de la spécification (oui/non) ?

## Vérifié sans défaut (pour mémoire, pas de constat)
- EXIF retiré : `exif-gps.jpg` (fabricant, modèle, auteur, GPS) reçu et enregistré par l'autre : aucune balise EXIF, seulement JFIF (`dl-exif-gps.jpg`, Pillow : `{}`).
- SVG et HTML piégés jamais rendus (ligne de document, « Enregistrer » seulement) ; faux PNG refusé à l'affichage chez le destinataire ; PNG 20 000 × 20 000 non décodé (message clair).
- Noms : caractère RLO retiré (`‮gpj.exe` → `gpj.exe`), `../../etc/passwd` → `etcpasswd`, émojis et arabe affichés correctement dans les bulles.
- Fichier vide (0 octet) envoyé et reçu ; fichier de exactement 524 222 464 octets accepté, un octet de plus refusé avant tout envoi.
- Membre hors ligne pendant deux envois : les pièces arrivent à son retour en ligne (`s4.log`).
- Coller une image dans la saisie et glisser-déposer un fichier : reçus par l'autre (`s8.log`).
- Vocaux : toucher (verrou), maintenir et relâcher, glisser pour annuler, à la souris et au doigt ; lecture à 2× chez l'autre (hors réserve vocale, déjà en cours de correction).
- Archive de plus de 200 Mo refusée avec le message prévu ; destruction du salon : écran de fin chez l'invitée, adresses `blob:` révoquées, pièces du salon effacées du disque (les fichiers des pièces ont une date mise à zéro).
- Journal du serveur : seulement `SHH_LISTENING` et `SHH_ADMIN_LISTENING` sur cinq démarrages, aucune adresse IP ni nom de fichier ; stockage du navigateur de l'invitée : base `shhdrop-salon` seulement, rien dans `localStorage` ni `sessionStorage`.
- Interface anglaise (navigateur `en-US`) : « Play the video », « Save », tailles « 97 MB ».

## Bilan
24 constats : 3 élevés (SM-1, SM-3, SM-4), 11 moyens, 10 faibles.
