# Constats — zone `mobile` (essais exploratoires du 5 décembre 2026)

Serveur d'essai `http://localhost:20210` (lanceur commun, journal `serveur-20210.log`). Chromium 153 (Playwright 1.63 global) avec profils `Pixel 7`, `Galaxy S9+` (320 px), largeurs libres ; WebKit 27.2 (Playwright 1.65 du dépôt, le seul dont le WebKit est installé ici) avec `iPhone 15`. Encoche et barre d'accueil simulées dans Chromium par CDP `Emulation.setSafeAreaInsetsOverride` (portrait : haut 47, bas 34 ; paysage : gauche et droite 47, bas 21). Clavier virtuel simulé en réduisant la hauteur de la fenêtre (équivalent de `interactive-widget=resizes-content` de Chrome Android ; `visualViewport.height` suit). Passkeys par authentificateur virtuel CDP. Scripts : `$ESSAI/scripts-mobile/01-…16-*.js` ; captures : `$ESSAI/captures/mobile/` (préfixe `pNN-` = script). `$ESSAI = /tmp/claude-0/-home-user-shhgone/1f397355-dcac-56a6-b8bd-0223cbbbda02/scratchpad/essai`.

## Couvert
- 24 adresses (accueil FR/EN, envoi, Partages, Salons, création de salon, salon sans lien, compte : inscription, connexion, récupération, Compte ; Offres FR/EN, 8 pages d'information, `/s`, `/s#…`, 404) à 320, 360, 375, 390, 412, 430 px ; une sélection à 768, 1024 (tablette) et 844 × 390 (paysage) : défilement horizontal, éléments hors écran, textes < 12 px, cibles < 44 px, éléments fixes ou collants. **Aucun défilement horizontal de page** trouvé, à aucune largeur.
- Compte (Pixel 7, encoche) : inscription, « Compte créé », barre du bas (5 onglets, aussi à 320 px), Compte et ses 5 sections, déconnexion depuis la barre, menu ☰ connecté, Offres connecté ; thème sombre à 320 px.
- Envoi sans compte (Galaxy S9+ 320 px et iPhone 15) : « Choisir des fichiers » depuis l'accueil, feuille « Ajouter », Note avec clavier, Options, « Chiffrer et envoyer », Lien prêt (et sa rotation), capture photo (caméra simulée) en portrait et paysage, vocal (écran).
- Ouverture (iPhone 15 WebKit et Galaxy S9+) : écran « Ouvrir », contenu, défilement de la liste, visionneuse (portrait, paysage, paysage avec encoche).
- Salon : création sur Pixel 7, entrée d'un invité iPhone 15 (WebKit) puis Galaxy S9+ 320 px, 12 messages, clavier simulé (839 → 500 → 420 → 340 px), texte multi-lignes collé, adresse longue collée, émojis, actions d'un message, Options du salon, bouton d'appel (fermé ici), rotation en pleine conversation, paysage avec encoche.
- « Précédent » du téléphone : composition (sans feuille, feuille Ajouter, Options), menu ☰, Lien prêt, capture photo, visionneuse, conversation (créatrice et invitée), menu d'un message.
- Performance : accueil, `/send`, Offres, Sécurité, inscription, `/s#…` sur Galaxy S9+, normal puis CPU 4× + réseau lent (400 kbit/s, 400 ms) : FCP, LCP, CLS, temps jusqu'au bouton utile.
- PWA : manifeste (`Page.getAppManifest`, `Page.getInstallabilityErrors` : installable, aucune erreur), icônes (zone sûre « maskable » mesurée : contenu dans le cercle de 40 %), `theme-color` clair/sombre et après bascule du thème, en-têtes HTTP du manifeste.
- Taille de police des champs sur iPhone (zoom automatique de Safari sous 16 px) : tous les champs rencontrés sont à 16 px (rien à signaler).

## Pas couvert (et pourquoi)
- Vrais appareils (iOS Safari, Samsung Internet, Firefox Android), vrai clavier virtuel d'iOS (qui ne redimensionne pas la page mais recouvre les éléments fixes : ici seul le redimensionnement est simulable), vraie installation PWA et lancement en mode autonome (`display-mode: standalone` non émulable en tête sans écran), vraie rotation physique (simulée par permutation largeur/hauteur).
- Passkeys sur WebKit (pas d'authentificateur virtuel : le compte n'a été parcouru qu'en Chromium).
- Écran d'appel en cours : le relais n'existe pas ici et les boutons d'appel sont désactivés (« Appels bientôt disponibles »).
- Mesures de performance absolues : machine partagée (charge 4 à 14 sur 4 cœurs pendant les essais) ; les chiffres « lents » sont des ordres de grandeur.
- Encoche réelle d'iPhone dans WebKit (non simulable) : l'encoche a été simulée dans Chromium seulement.

---

### MOBILE-1 · Salon : une adresse ou un mot long collé pousse « Envoyer » hors de l'écran, et le message ne peut plus partir
- Type : bug
- Gravité : élevée
- Où : salon, ligne de saisie ; `web/src/routes/salon/Conversation.svelte:2209-2223` (`textarea { … field-sizing: content; }`) dans `.champ`
- Constat : invité à 320 px (Galaxy S9+) et créatrice à 412 px (Pixel 7) collent une adresse de 140 caractères sans espace. Mesure : champ de 56 à 728 px de large sur un écran de 320 ; bouton « Émojis » à x 728-772, bouton « Envoyer » à x 776-820, tous deux hors de l'écran (`13-salon2.js`, captures `p13-B320-url-collee.png`, `p13-A-appel.png`). Même chose après un texte collé contenant une longue suite de caractères (`p03-clavier-colle-340.png`, `p03-colle-839.png`). Sur téléphone, la touche Entrée insère un saut de ligne (`clavier()`, ligne 240 : `!tactile`) : il ne reste **aucun moyen d'envoyer**. Le message envoyé, lui, se coupe bien dans la bulle.
- Pourquoi c'est un problème : coller un lien est l'usage le plus courant d'une messagerie ; sur téléphone la personne est bloquée sans comprendre.
- Proposition : (1) recommandé : `overflow-wrap: anywhere; word-break: break-word;` sur le `textarea` et `max-width: 100%` (ou `width: 100%` sans `field-sizing` horizontal : garder `field-sizing: content` seulement pour la hauteur via `rows` + script) ; (2) ajouter un test e2e « adresse de 200 caractères collée à 320 px : bouton Envoyer visible ».
- Question au propriétaire : corrige-t-on en coupant les mots longs dans le champ de saisie (option 1) ? oui/non

### MOBILE-2 · Salon : « Précédent » du téléphone fait quitter le salon sans prévenir (invité : page vide ; créatrice : retour au formulaire « Créer un salon »)
- Type : illogique
- Gravité : élevée
- Où : salon, conversation ; historique du navigateur
- Constat : (a) invitée iPhone 15 arrivée par le lien : en pleine conversation, « Précédent » → `about:blank` (`p03-ios-apres-precedent.png`). (b) Invité 320 px qui ouvre le menu d'un message (« Actions du message ») puis fait « Précédent » pour le fermer, geste réflexe sur Android : il quitte le salon (`about:blank`, `p13-320-actions-precedent.png`). Comme un rechargement donne « Lien incomplet » (SALON-ACCES-3, déjà connu), il doit retrouver le lien et retaper le mot de passe. (c) Créatrice : « Précédent » ramène au formulaire « Créer un salon » du salon déjà créé, où le cadran affiche « 0 » à côté de « 1 ouvert sur 1 » (`p03-A-apres-precedent.png`). Aucune confirmation dans les trois cas.
- Pourquoi c'est un problème : sur Android, « Précédent » sert d'abord à fermer ce qui est ouvert (menu, feuille, clavier) ; ici il détruit la session de conversation, et pour un invité sans compte, la conversation d'avant est perdue (SALON-ACCES-10).
- Proposition : (1) recommandé : à l'entrée dans la conversation, pousser une entrée d'historique (`history.pushState`) et, sur `popstate`, fermer d'abord le menu, la feuille ou le panneau ouvert ; s'il n'y en a pas, demander « Quitter le salon ? » ; (2) remplacer l'entrée « Créer un salon » par « Salon prêt » (`history.replaceState`) après la création, pour que « Précédent » ne ramène jamais au formulaire ; (3) corriger le cadran « 0 » quand le texte dit « 1 ouvert sur 1 ».
- Question au propriétaire : « Précédent » dans un salon doit-il (A) fermer le menu ouvert puis demander confirmation avant de quitter, ou (B) quitter sans rien demander comme aujourd'hui ?

### MOBILE-3 · « Précédent » ne ferme ni les feuilles (Ajouter, Options, Note) ni le menu ☰ ; il change l'adresse sans changer l'écran
- Type : illogique
- Gravité : moyenne
- Où : page d'envoi (`/send`), menu ☰ ; `web/src/ui/Sheet.svelte`, `web/src/ui/MobileMenu.svelte`
- Constat (`05-precedent.js`, Chromium et WebKit, mêmes résultats) : composition avec un fichier, feuille « Ajouter » ouverte, « Précédent » → l'adresse passe de `/send` à `/` mais la feuille reste ouverte (`dialogs: 1`) et l'écran ne change pas (`p05-chromium-GalaxyS9-B-precedent.png`) ; même chose avec « Options ». Sans feuille, « Précédent » passe aussi à `/` sans rien changer à l'écran (le composeur reste) ; un second « Précédent » quitte le site (boîte « quitter la page ? »). Menu ☰ ouvert sur l'accueil : « Précédent » quitte la page (vers la page d'avant), le menu n'est pas fermé d'abord.
- Pourquoi c'est un problème : la personne appuie sur « Précédent » pour fermer la feuille, rien ne se passe ; au deuxième appui elle quitte la page et perd sa composition (ou doit répondre à une boîte du navigateur).
- Proposition : (1) recommandé : une entrée d'historique par feuille ou menu ouvert (`pushState` à l'ouverture, `history.back()` à la fermeture par ✕ ou Échap, fermeture sur `popstate`) ; (2) au minimum, ne pas changer l'adresse vers `/` tant que la composition est affichée.
- Question au propriétaire : veut-on que « Précédent » ferme d'abord la feuille ou le menu ouvert, comme dans une application ? oui/non

### MOBILE-4 · Destinataire : « Précédent » dans la visionneuse ou sur le contenu quitte le partage
- Type : illogique
- Gravité : moyenne
- Où : page d'ouverture `/s#…`, visionneuse plein écran (`web/src/viewers/ViewerPanel.svelte`)
- Constat (`06-ouverture.js`) : sur iPhone 15 et sur Galaxy S9+, partage de 5 ouvertures ouvert depuis un lien collé, photo affichée en plein écran, « Précédent » → `about:blank` (`p06-iPhone15-visionneuse-precedent.png`). Sur un téléphone, la visionneuse plein écran ressemble à un écran à part : « Précédent » est le geste naturel pour la fermer.
- Pourquoi c'est un problème : la personne sort du partage ; y revenir n'est possible que dans le même navigateur et coûte, selon les cas, une ouverture (OUV-21, OUV-22) ; sur un partage d'une seule ouverture, l'accès peut être perdu.
- Proposition : (1) recommandé : la visionneuse pousse une entrée d'historique et se ferme sur `popstate` ; (2) sur l'écran du contenu, `beforeunload` (ou confirmation sur `popstate`) tant que des éléments n'ont pas été téléchargés.
- Question au propriétaire : la visionneuse doit-elle se fermer avec « Précédent » ? oui/non

### MOBILE-5 · Visionneuse en paysage : boutons sous l'encoche et sous la barre d'accueil
- Type : mobile
- Gravité : moyenne
- Où : `web/src/viewers/ViewerPanel.svelte:391-394` (seulement `safe-area-inset-top` et `-right`)
- Constat : Galaxy S9+ tourné en paysage (740 × 320), encoche simulée à gauche et à droite (47 px) et barre d'accueil (21 px) : « Élément précédent » à x 12-56 (sous l'encoche gauche), « Télécharger » jusqu'à x 728 (sous l'encoche droite), rangée du bas à y 268-312 alors que la zone sûre s'arrête à 299 (`07-contenu.js`, `p07-visionneuse-paysage-encoche.png`). Seul « Fermer » respecte la marge droite.
- Pourquoi c'est un problème : sur iPhone en paysage (photo ou vidéo regardée en grand, le cas même de la visionneuse), les boutons tombent sous l'encoche ou sous la barre de geste.
- Proposition : (1) recommandé : `padding-left: max(var(--sp-2), env(safe-area-inset-left))` sur `.head` et la barre du bas, et `padding-bottom: max(…, env(safe-area-inset-bottom))` sur la barre d'outils ; (2) appliquer la même règle hors du `@media (max-width: 759px)` (un téléphone en paysage dépasse 759 px).
- Question au propriétaire : on corrige les marges sûres de la visionneuse dans les quatre directions ? oui/non

### MOBILE-6 · Conversation en paysage : pièce jointe, titre et micro sous l'encoche
- Type : mobile
- Gravité : moyenne
- Où : `web/src/routes/salon/Conversation.svelte:2134-2135` (`.saisie` : `padding-inline` sans `env(safe-area-inset-left/right)`), `:1366-1369` (marge haute sûre seulement sous 600 px)
- Constat : Pixel 7 en paysage (839 × 412), encoche simulée 47 px à gauche et à droite : « Joindre des fichiers » à x 12-56, « Message vocal » à x 783-827 (zone sûre : 47 → 792), titre « Salon » à x 12 (`16-conv-paysage.js`, `p16-conv-paysage-encoche.png`). La conversation passe en plein écran (`.tete` en haut), mais au-dessus de 600 px de large la marge haute sûre n'est plus appliquée.
- Pourquoi c'est un problème : iPhone en paysage (fréquent pour taper sur un grand clavier) : boutons à moitié sous l'encoche.
- Proposition : (1) recommandé : `padding-inline: max(var(--marge), env(safe-area-inset-left)) max(var(--marge), env(safe-area-inset-right))` sur `.tete`, `.saisie` et le fil ; marge haute sûre sans condition de largeur ; (2) test e2e avec `Emulation.setSafeAreaInsetsOverride` (disponible dans le Chromium d'ici) pour chaque écran plein écran (salon, visionneuse, capture, vocal).
- Question au propriétaire : ajoute-t-on un test automatique « encoche » sur les écrans plein écran ? oui/non

### MOBILE-7 · Contenu reçu : le cadre « Se termine le… » collant passe sous l'en-tête sur un téléphone à encoche, et 221 px restent figés
- Type : mobile
- Gravité : moyenne
- Où : page du contenu (`/s#…` déverrouillé), `div.capsule.bar` collante (`web/src/routes/Content.svelte` / `Open.svelte`)
- Constat : Galaxy S9+ 320 × 658, encoche haute 47 px : l'en-tête occupe 0-107 px (60 + 47), le cadre collant reste à 72-221 px : ses 35 premiers pixels (icône du cadenas) sont sous l'en-tête (`07-contenu.js`, `p07-contenu-defile-300.png`). Pendant tout le défilement de la liste, 221 px sur 658 (34 %) restent figés.
- Pourquoi c'est un problème : sur iPhone (encoche), le cadre est coupé ; la liste des fichiers, ce que la personne est venue chercher, n'a que deux tiers de l'écran.
- Proposition : (1) recommandé : `top: calc(<hauteur de l'en-tête> + env(safe-area-inset-top))` pour le cadre collant, et version compacte d'une ligne une fois la page défilée (« 12 h 03 min · Actif ») ; (2) ne pas le rendre collant sous 700 px de haut.
- Question au propriétaire : le cadre de l'échéance devient-il une ligne compacte quand on fait défiler sur téléphone ? oui/non

### MOBILE-8 · Salon avec clavier ouvert : l'en-tête et la saisie mangent l'écran ; avec un texte collé, le fil disparaît
- Type : mobile
- Gravité : moyenne
- Où : conversation, Pixel 7 (encoche 47 px)
- Constat (`03-salon.js`) : en-tête de conversation + rangée des pastilles des membres = 165 px (dont 47 d'encoche). Clavier simulé : hauteur 500 → fil de 247 px ; 420 → 167 px ; 340 → 87 px (une demi-bulle). Texte de 9 lignes collé à 340 px : la saisie monte à 160 px et **le fil tombe à 0 px** (`log: [165,165]`, `p03-clavier-colle-340.png`). Sur iPhone 15 (WebKit, 360 px) : fil de 178 px.
- Pourquoi c'est un problème : avec le clavier ouvert, la personne ne voit plus le message auquel elle répond.
- Proposition : (1) recommandé : quand le clavier est ouvert (`html.kbd-open`, déjà calculé par `app/viewport.ts`), masquer la rangée des pastilles des membres et réduire l'en-tête à une ligne ; plafonner la saisie à 40 % de la hauteur visible (`max-height: 40dvh`) ; (2) laisser l'en-tête défiler avec le fil quand le clavier est ouvert.
- Question au propriétaire : clavier ouvert, cache-t-on la rangée des membres et réduit-on l'en-tête ? oui/non

### MOBILE-9 · Page d'envoi sur petit téléphone : barre d'envoi collante de 190 px + cadre « Votre offre » ; un seul fichier visible
- Type : mobile
- Gravité : moyenne
- Où : `/send`, Galaxy S9+ 320 × 658 ; `div.sendbar` collante (`web/src/routes/Compose.svelte`)
- Constat : avec 3 fichiers, l'écran montre : en-tête 60 px, cadre « Votre offre » (~120 px), titre et jauge, **une seule ligne de fichier**, puis la barre collante (« Options · 12 h · 1 ouverture · téléchargement autorisé » sur 2 lignes, « + », « Chiffrer et envoyer », phrase d'aide) de ~190 px, soit 29 % de l'écran (`p05-chromium-GalaxyS9-A-precedent.png`, `p04-chromium-GalaxyS9-liste.png`). Avec encoche et barre d'accueil, plus encore.
- Pourquoi c'est un problème : on ne voit pas ce qu'on va envoyer ; vérifier la liste demande de défiler dans une petite fenêtre.
- Proposition : (1) recommandé : une fois un élément ajouté, déplacer « Votre offre » sous la liste (ou en une ligne) et réduire « Options » à une ligne (« 12 h · 1 ouverture ») ; (2) passer la barre en version compacte sous 700 px de haut.
- Question au propriétaire : « Votre offre » passe-t-il sous la liste dès qu'un élément est ajouté ? oui/non

### MOBILE-10 · Compte sur téléphone : changer de section ne montre rien (contenu sous la barre du bas) ; sections en bande coupée
- Type : mobile
- Gravité : moyenne
- Où : `/account`, Galaxy S9+ 320 × 658 (encoche) et Pixel 7
- Constat (`14-compte320.js`, `p14-compte-320.png`, `p14-compte-320-Vos_donn_es.png`) : titre « Compte » + carte du profil occupent 450 px ; la bande des 5 sections est à ~515 px, juste au-dessus de la barre du bas (560 px) ; le contenu de la section choisie commence **sous** la barre. Toucher « Vos données » ne fait rien de visible (pas de défilement vers le contenu). La bande déborde (boutons jusqu'à x 704 sur 320) : « Appo… » coupé, aucun signe qu'elle défile ; boutons de 40 px de haut.
- Pourquoi c'est un problème : on croit que le bouton ne marche pas ; « Supprimer le compte » et « Se déconnecter » sont trois écrans plus bas.
- Proposition : (1) recommandé : au choix d'une section, faire défiler jusqu'à son titre (`scrollIntoView({ block: 'start' })` sous l'en-tête) ; réduire la carte du profil sur téléphone (photo 56 px, une ligne) ; (2) remplacer la bande par une liste de 5 lignes (motif Réglages d'iOS/Android), chaque ligne ouvrant sa section ; boutons de 44 px.
- Question au propriétaire : sur téléphone, préfère-t-on (A) la bande actuelle avec défilement automatique vers la section, ou (B) une liste de sections façon « Réglages » ?

### MOBILE-11 · Connecté, « Offres » (menu ☰) recharge une autre page : barre du bas disparue, thème choisi perdu, « sans compte » affiché
- Type : illogique
- Gravité : moyenne
- Où : menu ☰ → Offres (`/pricing`, `pricing.html`), compte ouvert
- Constat (`03-salon.js`) : depuis « Salons », menu ☰ → « Offres » : document rechargé (marqueur `window` perdu), **barre du bas absente**, carte « Essentiel · Gratuit · sans compte · Votre offre » alors que la personne est connectée (`p03-offres-connecte.png`). Le thème choisi au bouton soleil/lune est aussi perdu sur toute page d'information (limite reconnue par l'UI §28, mais ici c'est une page du menu principal). `tabbar.ts` range pourtant « offres » parmi les écrans où la barre est visible.
- Pourquoi c'est un problème : l'utilisateur connecté perd sa navigation en passant par un lien du menu ; rien ne lui dit si son offre est liée au compte.
- Proposition : (1) recommandé : depuis l'application, mener à `/pricing/buy` (route de l'application, session ouverte) au lieu de `pricing.html` quand un compte est ouvert ; (2) sinon, afficher la barre du bas sur les pages d'information à partir du seul drapeau de présence du compte, comme pour « Téléchargements » (UI §26).
- Question au propriétaire : connecté, « Offres » doit-il rester dans l'application (barre du bas, offre du compte) ? oui/non

### MOBILE-12 · Paysage sur téléphone (844 × 390) : mise en page d'ordinateur ; « Chiffrer et envoyer » à 2 écrans plus bas
- Type : mobile
- Gravité : moyenne
- Où : toutes les pages ; points de rupture en largeur seule (≥ 768 px = ordinateur)
- Constat (`01-pages.js` H=390, `10-tablette.js`, `p01-chromium-844-_send.png`) : un téléphone tourné (844 × 390, écran tactile) reçoit l'en-tête d'ordinateur (menus déroulants « Envoyer ▾ », « Sécurité ▾ », boutons Partages, Salons, Se connecter) et la page d'envoi en deux colonnes sans barre d'envoi collante : « Chiffrer et envoyer » est à y = 889 pour un écran de 390 px. Les tuiles « Photo, Vocal, Note, Salon » n'ont plus que leur icône (MOBILE-13). Pour un compte ouvert, la barre du bas disparaît aussi au-delà de 767 px.
- Pourquoi c'est un problème : la personne qui tourne son téléphone (vidéo, clavier plus large) change d'application sous ses doigts ; le bouton principal sort de l'écran.
- Proposition : (1) recommandé : traiter `(max-height: 500px) and (pointer: coarse)` comme un téléphone (en-tête et barre du bas du téléphone, barre d'envoi collante) ; (2) au minimum, garder la barre d'envoi collante quand la hauteur est faible.
- Question au propriétaire : un téléphone en paysage garde-t-il la mise en page du téléphone ? oui/non

### MOBILE-13 · Tablette (768 px) et téléphone en paysage : tuiles « Photo ou vidéo, Vocal, Note, Salon » réduites à leur icône
- Type : mobile
- Gravité : faible
- Où : `web/src/routes/Compose.svelte:1765-1780` (`@container (max-width: 380px)` masque le libellé)
- Constat (`10-tablette.js`, `p10-send-768x1024.png`, `p10-send-844x390.png`) : à 768 et 844 px, la colonne de la liste fait moins de 380 px : les quatre tuiles (122 × 72 px, assez larges pour « Vocal ») n'affichent qu'une icône ; à 1024 px les libellés reviennent. L'UI §27 prévoit des « libellés courts » sur tablette, pas des icônes seules. À 768 px, le stepper « Ouvertures » est à moitié caché sous le résumé « S'efface dans 12 h… » (colonne des options qui défile, 638/489 px).
- Pourquoi c'est un problème : une icône de micro ou de bulle sans mot n'est pas évidente (la bulle = « Salon ») ; contraire à la spécification.
- Proposition : (1) recommandé : abaisser le seuil à 300 px ou poser le libellé sous l'icône (comme sur téléphone) au lieu de le masquer ; (2) laisser respirer la colonne des options à 768 px (résumé non collant).
- Question au propriétaire : garde-t-on toujours un libellé sous l'icône des tuiles ? oui/non

### MOBILE-14 · Menu ☰ : page qui défile et focus qui sort sous le voile
- Type : accessibilité
- Gravité : faible
- Où : `web/src/ui/MobileMenu.svelte`
- Constat (`11-capture-menu.js`) : menu ouvert à y = 600, molette (ou glissé) : la page défile dessous (600 → 1000) alors qu'un voile la recouvre ; au clavier, après « Passer en thème sombre », Tab passe à « Choisir des fichiers », « Photo ou vidéo »… de la page voilée (marqués « HORS MENU »), puis le menu se referme ; Échap ne rend pas le focus au bouton ☰.
- Pourquoi c'est un problème : un voile annonce une fenêtre modale ; un lecteur d'écran ou un clavier se perd dans une page qu'on ne voit pas.
- Proposition : (1) recommandé : `inert` sur le reste de la page et `overflow: hidden` sur `html` tant que le menu est ouvert ; focus rendu au bouton ☰ à la fermeture ; (2) ou garder le motif « disclosure » mais sans voile.
- Question au propriétaire : le menu ☰ devient-il modal (page inerte et figée dessous) ? oui/non

### MOBILE-15 · Sans compte, le menu ☰ n'a plus d'entrée « Nouveau partage » (« c'est le bouton du bas », qui n'existe qu'avec un compte)
- Type : illogique
- Gravité : faible
- Où : `web/src/ui/MobileMenu.svelte:23-31` ; UI §27 ligne 1599 (« Nouveau partage » en pastille menthe)
- Constat : sans compte, le menu montre Partages, Salons, Offres, Se connecter, Créer un compte, thème (`p12-menu-y600-chromium.png`). Le commentaire du code justifie le retrait par « c'est le bouton du bas » ; or la barre du bas n'existe qu'avec un compte (`tabbar.ts`). Depuis Partages, Salons, Offres ou une page d'information, il faut passer par le logo puis « Choisir des fichiers ».
- Pourquoi c'est un problème : l'action principale du site n'est pas dans le menu principal du téléphone ; la spécification et le code se contredisent.
- Proposition : (1) recommandé : remettre « Nouveau partage » en tête du menu quand il n'y a pas de barre du bas ; (2) sinon, mettre la spécification à jour.
- Question au propriétaire : sans compte, remet-on « Nouveau partage » dans le menu ☰ ? oui/non

### MOBILE-16 · Feuille « Nouveau texte » avec clavier : le bouton « Ajouter » est hors de la zone visible
- Type : mobile
- Gravité : faible
- Où : feuille Note (`web/src/ui/Sheet.svelte`)
- Constat (`05-precedent.js`, Galaxy S9+ et iPhone 15) : hauteur visible 362 px (clavier), feuille de 36 à 362 px qui défile (647/325), bouton « Ajouter » à y 437-485 : il faut faire défiler la feuille sous son doigt pour valider (`p05-chromium-GalaxyS9-E-note-clavier.png`). Sur iPhone réel (clavier qui recouvre sans redimensionner), le bouton serait sous le clavier.
- Pourquoi c'est un problème : la note écrite, la personne cherche où valider.
- Proposition : (1) recommandé : bouton « Ajouter » dans l'en-tête de la feuille (à côté de ✕) ou barre d'action collante en bas de la feuille ; (2) limiter la hauteur du champ quand le clavier est ouvert.
- Question au propriétaire : met-on « Ajouter » en haut de la feuille (à droite du titre) ? oui/non

### MOBILE-17 · Cibles tactiles sous 44 px (et sous 24 px)
- Type : accessibilité
- Gravité : faible
- Où : plusieurs écrans (mesures `L.audit`, `p01-chromium.json`)
- Constat : salon « Renommer le salon » 28 × 28 ; « Actions du message » 24 × 44 à 32 × 32 ; réactions 32 × 32 ; sur les listes de fichiers, pastilles d'état 24 × 24 et « Détails » 50 × 24 ; « Partages » dans Lien prêt 68 × 22, « Salons » dans Salon prêt 52 × 22 ; lien « Version 533c670 » du pied 82 × 15 ; sections du Compte 40 px de haut ; « Voir les offres » 117 × 36 ; liens « conditions d'utilisation », « Conditions de vente » 17-19 px. Le reste (barre du bas 61 × 52, menu ☰ 44 × 44, boutons) est bon.
- Pourquoi c'est un problème : erreurs de toucher (« Renommer » à côté du titre, « Actions » à côté de la bulle), en particulier à 320 px.
- Proposition : (1) recommandé : zone de toucher de 44 × 44 par `::after` invisible (sans changer le dessin) pour Renommer, Actions, réactions, pastilles, Détails ; (2) `padding-block` sur les liens isolés (version, Partages, Salons).
- Question au propriétaire : impose-t-on 44 px de zone tactile à tout bouton isolé (test automatique) ? oui/non

### MOBILE-18 · Textes trop petits sur téléphone (7 à 11 px)
- Type : accessibilité
- Gravité : faible
- Où : salon, listes de fichiers, pied de page, accueil
- Constat : salon « s'efface dans 5 min » 10 px, heures, « Vu », « Reçu » 11 px ; badge du type de fichier « JPG », « PDF » 7,2 px ; empreintes « SHA-256 … » 11 px ; version du pied 10 px ; infographie de l'accueil 7 à 11 px (décorative) ; « Bientôt » des Offres 11 px. Le zoom du navigateur reste possible (pas de `maximum-scale`).
- Pourquoi c'est un problème : la durée avant effacement d'un message est une information de sécurité, illisible à 10 px pour beaucoup.
- Proposition : (1) recommandé : 12 px au moins pour toute information (durées, état, heures), garder < 12 px seulement pour le décoratif (`aria-hidden`) ; (2) test automatique sur les jetons de taille.
- Question au propriétaire : plancher de 12 px pour les textes d'information ? oui/non

### MOBILE-19 · Boutons d'appel désactivés : l'explication n'est que dans `title`, invisible au toucher
- Type : mobile
- Gravité : faible
- Où : en-tête du salon, « Appel audio », « Appel vidéo » (`disabled`, `title="Appels bientôt disponibles"`)
- Constat : sur téléphone, toucher l'icône grisée ne fait rien et n'affiche rien (`13-salon2.js`, `p13-A-appel.png`) ; l'info n'existe que dans `title` (survol) et un texte pour lecteur d'écran.
- Pourquoi c'est un problème : la personne croit à une panne ; même schéma pour tout bouton désactivé avec raison.
- Proposition : (1) recommandé : `aria-disabled="true"` au lieu de `disabled` et, au toucher, annonce visible (« Bientôt : … ») comme le fait déjà la barre du bas (`soon()` de `TabBar.svelte`) ; (2) masquer les boutons tant que les appels sont fermés.
- Question au propriétaire : un bouton indisponible doit-il dire pourquoi quand on le touche ? oui/non

### MOBILE-20 · Inscription sur un téléphone lent : 26 s avant « Disponible »
- Type : performance
- Gravité : moyenne
- Où : `/account/sign-up`
- Constat (`08-perf.js`, Galaxy S9+, CPU 4× + réseau 400 kbit/s, 400 ms) : pseudo tapé dès l'affichage, « Disponible » après **25,7 s** (4,2 s sans limitation) ; la page elle-même est chargée en 11,4 s (FCP 5,7 s). Machine d'essai chargée : ordre de grandeur. Pour comparaison : accueil FCP 4,5 s / chargé 12,5 s, `/send` FCP 5,7 s / 11,4 s, Offres 2,4 s / 7,5 s, CLS ≤ 0,06 partout.
- Pourquoi c'est un problème : un téléphone d'entrée de gamme sur réseau moyen attend une demi-minute avant de pouvoir créer son compte (preuve anti-robot + vérification du pseudo).
- Proposition : (1) recommandé : démarrer la preuve anti-robot dès l'affichage de la page (avant le pseudo) et afficher un temps restant ; (2) adapter la difficulté si le calcul dépasse 10 s (si la conception le permet).
- Question au propriétaire : affiche-t-on une progression (« encore ~15 s ») pendant la preuve anti-robot ? oui/non

### MOBILE-21 · Manifeste PWA : servi en `text/plain`, français seulement, orientation verrouillée en portrait
- Type : mobile
- Gravité : faible
- Où : `web/public/manifest.webmanifest` ; `server/cmd/shhdrop/static.go` (pas de type pour `.webmanifest`)
- Constat : `GET /manifest.webmanifest` → `Content-Type: text/plain; charset=utf-8` avec `X-Content-Type-Options: nosniff` (attendu : `application/manifest+json`). Chromium l'accepte (installable, aucune erreur), d'autres outils peuvent le refuser. `lang: fr`, description française : installée depuis `/en`, l'application porte la description française. `"orientation": "portrait"` : une fois installée, l'application ne tourne plus (tablette, vidéo en grand dans la visionneuse, clavier paysage). Le reste est bon : icônes 192/512, maskable dans la zone sûre, `theme-color` clair et sombre suivis, et réglés tous deux sur le thème choisi après la bascule.
- Pourquoi c'est un problème : type faux = fragilité ; portrait forcé = gêne pour les vidéos et les tablettes.
- Proposition : (1) recommandé : `mime.AddExtensionType(".webmanifest", "application/manifest+json")` au démarrage du serveur ; retirer `orientation` (ou `any`) ; (2) ajouter `"short_name"`/`description` anglais par un second manifeste servi par `/en`.
- Question au propriétaire : retire-t-on le verrouillage en portrait de l'application installée ? oui/non

### MOBILE-22 · Lien prêt sur 320 px : deux boutons « Copier » pour le même lien ; « Précédent » efface l'écran sans prévenir
- Type : à repenser
- Gravité : faible
- Où : « Lien prêt » (`web/src/routes/Ready.svelte`)
- Constat (`04-envoi.js`, `p04-chromium-GalaxyS9-pret.png`) : le champ du lien a son « Copier », suivi d'un gros « Copier le lien » puis « Partager ». À 320 px, le lien est abrégé « http:… yokU7cBU ». « Précédent » sur Lien prêt ramène à l'accueil (`06-ouverture.js`), sans prévenir que le mot de passe affiché (s'il y en a un) ne sera plus montré.
- Pourquoi c'est un problème : deux boutons identiques pour la même action prennent la place des informations utiles sur petit écran ; perte possible du mot de passe.
- Proposition : (1) recommandé : retirer « Copier » du champ sur téléphone (garder « Copier le lien » et « Partager ») ; (2) sur `popstate` depuis Lien prêt avec mot de passe, demander confirmation.
- Question au propriétaire : supprime-t-on le petit « Copier » du champ sur téléphone ? oui/non

### MOBILE-23 · Offres à 320 px : une seule carte visible, aucune indication que la rangée défile
- Type : mobile
- Gravité : faible
- Où : `/pricing` à 320-390 px
- Constat (`p01-chromium-320-_pricing.png`) : la carte « Essentiel » occupe la largeur ; « Plus » dépasse de 50 px, coupée (« 10 € », badge « Bien… ») ; « Pro » invisible ; aucun point ni flèche ; le tableau comparatif dessous défile aussi à l'horizontale. Une coupure nette du fond apparaît derrière les cartes (bande claire qui s'arrête à mi-hauteur des cartes).
- Pourquoi c'est un problème : sur téléphone, la personne ne sait pas qu'il existe une troisième offre.
- Proposition : (1) recommandé : sur téléphone, cartes empilées verticalement (trois cartes courtes) ; (2) sinon, points de pagination sous la rangée.
- Question au propriétaire : sur téléphone, empile-t-on les cartes d'offres ? oui/non
