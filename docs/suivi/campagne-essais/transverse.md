# Constats — zone `transverse` (essais exploratoires du 5 décembre 2026)

Serveur d'essai `http://localhost:20200` (lanceur commun, journal `serveur-20200.log`), Chromium (Playwright 1.63 global), authentificateur WebAuthn virtuel (CDP, avec PRF ; « internal » pour le téléphone), axe-core 4 du dépôt injecté (`bypassCSP`), horloge simulée de Playwright (`page.clock`) pour les délais du code d'accès. Scripts : `$ESSAI/scripts-transverse/01-…30-*.js` (sorties `*.out`), captures : `$ESSAI/captures/transverse/`. `$ESSAI = /tmp/claude-0/-home-user-shhgone/1f397355-dcac-56a6-b8bd-0223cbbbda02/scratchpad/essai`. Serveur d'essai = code d'accès à 4 chiffres (le passage à 6 est sur main : non remonté).

## Couvert
- **Code d'accès** (ordinateur et téléphone) : activation (code court, codes différents, lettres et espaces collés), trois protections (Paramètres, Salons, Partages) et leur retrait verrou ouvert, rechargement, 2ᵉ onglet, toutes les pages protégées et non protégées (`/rooms`, `/shares`, `/account`, `/send`, `/room/new`, `/pricing/buy`, accueil) en navigation interne et par l'en-tête, mauvais codes (1 à 8), attente de 30 s puis 1 min puis 5 min, double envoi, rechargement pendant l'attente, reverrouillage après 4 et 5 min d'onglet caché et après 2 h d'onglet visible (horloge simulée), Face ID simulée (passkey locale PRF : refusée puis acceptée), « Code oublié ? » (Annuler, Échap, Se déconnecter, stockage après, reconnexion, code à refaire), anglais.
- **Thème** : 22 adresses × FR/EN × clair/sombre × 1440/390 (176 captures pleine page + axe `color-contrast`), salon (conversation créatrice + invité, clair et sombre, 1440 et 390), Offres, cartes d'erreur (lien incomplet, page introuvable, salon), Paramètres ; bascule sans compte (navigation interne, en-tête, pied de page, retour arrière, `/en`), avec compte (rechargement, pages d'information, page d'ouverture, 2 onglets, hors ligne, déconnexion), `theme-color`.
- **Anglais** : navigateur en-US sur 21 adresses et navigateur fr-FR sur `/en/*` (texte visible, `aria-label`, `title`, `placeholder` cherchés pour du français, liens), compte complet en anglais (5 sections de Paramètres, code d'accès et ses erreurs, envoi, « Link ready », Partages), formats de date et d'heure.
- **Accessibilité** : ordre de tabulation et focus visible sur 5 pages (45 arrêts chacune), lien d'évitement sur 21 adresses, parcours clavier seul envoi (note → « Chiffrer et envoyer » → « Lien prêt » → copier) puis ouverture (mot de passe absent, « Ouvrir », visionneuse de note, Échap), salon au clavier (Options du salon, Actions du message, Émojis ; ordinateur et téléphone), feuille « Ajouter » (piège à focus, Échap, retour du focus), menu du téléphone, arbre d'accessibilité (`ariaSnapshot`) de l'accueil, du salon, de Paramètres, de « Lien prêt », régions `aria-live`, zoom 200 % (640×360) et 320 px sur 13 pages (défilement horizontal, éléments qui débordent, éléments fixes), `prefers-reduced-motion` (animations en cours et captures successives), tailles des cibles.
- **En-tête, pied de page, navigation** : en-tête et pied comparés sur 21 adresses (1440 et 390), liens du pied en anglais, bouton « Retour » du téléphone (5 départs différents), retour arrière et avance depuis « Lien prêt », logo.

**Sans défaut trouvé** (pour mémoire) : aucun contraste insuffisant relevé par axe dans les deux thèmes (176 pages + salon) ; aucun défilement horizontal à 320 px ni à 200 % ; `prefers-reduced-motion` respecté partout (0 animation en cours, écran figé) ; lien « Aller au contenu » et cible `#contenu` sur toutes les pages ; aucune chaîne française dans les pages anglaises ; feuille « Ajouter » : `dialog` modal, focus piégé, Échap rend le focus ; menu du téléphone : Échap rend le focus au bouton ; aucune page protégée visible verrou fermé (25 chemins de navigation essayés).

## Pas couvert (et pourquoi)
- Code à 6 chiffres (sur main seulement) ; vrai Face ID / empreinte (authentificateur virtuel seulement) ; reverrouillage réel d'un onglet en arrière-plan (simulé par `visibilitychange` forcé).
- Lecteurs d'écran réels (VoiceOver, NVDA, TalkBack) : seulement l'arbre d'accessibilité de Chromium et axe.
- Écran d'appel : relais absent, appels fermés (« Appels bientôt disponibles ») ; seuls les boutons désactivés ont été vus.
- WebKit pour le thème et le clavier (temps : machine partagée).
- Espagnol et portugais : non construits dans ce site d'essai (seuls FR et EN).

---

### TRANS-1 · Code d'accès : le délai « Réessayez dans 30 s » ne décompte pas, et reste affiché une fois l'attente finie
- Type : bug
- Gravité : moyenne
- Où : écran de déverrouillage (`web/src/routes/VerrouEcran.svelte`, `erreur` calculé une seule fois dans `ouvrir()` ; `web/src/routes/verrou-texte.ts`), même chose dans Paramètres (cadre « Retirer le code d'accès »)
- Constat : 5 codes faux sur `/rooms` → « Trop d'essais. Réessayez dans 30 s. », bouton grisé. 15 s plus tard : toujours « 30 s ». 35 s plus tard : bouton de nouveau actif mais le texte dit toujours « Réessayez dans 30 s. » (`27-reverrou.js`, horloge simulée ; même chose en temps réel dans `03-verrou.js` : « Réessayez dans 57 s » affiché à 10 s puis à 31 s). Capture : `captures/transverse/reverrou-fin-attente.png`.
- Pourquoi c'est un problème : la personne ne sait pas quand réessayer ; une fois l'attente finie, le message contredit le bouton actif. Avec 1 h d'attente, « Réessayez dans 1 h » reste figé pendant toute l'heure.
- Proposition : (1, recommandée) calculer le texte d'attente à partir de `attente` (déjà réactif, mis à jour chaque seconde) au lieu de le garder dans `erreur`, et l'effacer quand `attente` tombe à 0 ; annoncer seulement le début et la fin de l'attente (`role=alert` une fois, pas chaque seconde). (2) Au minimum, effacer le message quand l'attente finit.
- Question au propriétaire : afficher un compte à rebours qui se met à jour chaque seconde (oui) ou seulement l'heure de fin (« Réessayez à 14 h 05 », non) ?

### TRANS-2 · Code d'accès : après un rechargement pendant l'attente, bouton grisé sans aucune explication
- Type : bug
- Gravité : moyenne
- Où : `VerrouEcran.svelte` (le message n'est posé qu'après un essai)
- Constat : 6ᵉ code faux (attente 5 min), puis rechargement de la page : l'écran montre « Code d'accès / Code à 4 chiffres / Déverrouiller (grisé) / Code oublié ? », sans aucun message (`03-verrou.js`, dernière ligne : « après reload pendant attente: … disabled= true »).
- Pourquoi c'est un problème : la personne croit le site en panne ; elle ne sait ni pourquoi ni combien de temps attendre ; elle peut appuyer sur « Code oublié ? » (qui la déconnecte) par dépit.
- Proposition : (1) afficher le message d'attente dès que `verrou.attenteJusqua > maintenant` à l'affichage de l'écran (même calcul que TRANS-1). (2) Ne pas griser le bouton mais refuser l'essai avec le message.
- Question au propriétaire : d'accord pour que l'écran dise l'attente en cours dès son affichage (oui/non) ?

### TRANS-3 · Code d'accès : aucun retour pendant la vérification (≈ 2 s), le bouton reste actif
- Type : performance / accessibilité
- Gravité : faible
- Où : `VerrouEcran.svelte` (`ouvrir`), `Verrou.svelte` (activer, retirer)
- Constat : après « Déverrouiller », Argon2 tourne environ 2 s (activation mesurée : 1,7 à 2,1 s) ; pendant ce temps le bouton reste actif, sans `aria-busy` ni libellé « Vérification… » (`05-verrou2.js` : « pendant calcul: {"dis":false,"aria":null,"txt":"Déverrouiller"} »), et le message d'erreur précédent disparaît. Un 2ᵉ appui est accepté sans effet visible.
- Pourquoi c'est un problème : sur un téléphone lent (Argon2 64 Mio), l'attente peut dépasser 5 s sans aucun signe ; la personne retape le code.
- Proposition : (1) bouton désactivé avec `aria-busy="true"` et libellé « Vérification… » pendant le calcul (même chose pour « Activer » et « Retirer le code d'accès »).
- Question au propriétaire : afficher « Vérification… » sur le bouton pendant le calcul (oui/non) ?

### TRANS-4 · Code d'accès : le focus est perdu après l'activation et après un déverrouillage réussi
- Type : accessibilité
- Gravité : moyenne
- Où : `Verrou.svelte` (`valider` : le cadre disparaît), `VerrouEcran.svelte` (l'écran disparaît après `deverrouiller` réussi)
- Constat : après « Activer », `document.activeElement` = `<body>` (`05-verrou2.js` : « focus après activation: <body> ») ; après le bon code sur `/rooms` : `<body>` aussi (« bon code: (aucun écran) | h1 focus: <body> »). Au clavier, la tabulation repart du haut de la page ; un lecteur d'écran n'annonce rien du contenu qui vient d'apparaître (seule l'annonce « Code d'accès activé. » existe pour l'activation).
- Pourquoi c'est un problème : WCAG 2.4.3 (ordre du focus) ; la personne au clavier doit repasser tout l'en-tête pour atteindre la liste qu'elle vient d'ouvrir.
- Proposition : (1) après le déverrouillage, mettre le focus sur le titre de la page (`h1` a déjà `tabindex=-1`) ou sur le premier élément de la liste ; après l'activation, sur l'interrupteur « Code d'accès » ou le groupe « Protéger ».
- Question au propriétaire : focus sur le titre de la page après le déverrouillage (A) ou sur le premier élément de la liste (B) ?

### TRANS-5 · « Code oublié ? » : la confirmation ne se ferme pas avec Échap
- Type : accessibilité
- Gravité : faible
- Où : `VerrouEcran.svelte` → `ui/InlineConfirm.svelte`
- Constat : « Code oublié ? » → la confirmation « Se déconnecter ? À la reconnexion… » s'ouvre, focus sur « Annuler » (bien). Échap : la confirmation reste ouverte (`05-verrou2.js` : « après Échap: … Se déconnecter ? … / Annuler / Se déconnecter »). « Annuler » rend bien le focus au bouton « Code oublié ? ».
- Pourquoi c'est un problème : partout ailleurs (menus, feuilles, visionneuse) Échap ferme ; ici non, la personne au clavier doit chercher « Annuler ».
- Proposition : Échap dans `InlineConfirm` = « Annuler » (et focus rendu au déclencheur), pour toutes ses utilisations.
- Question au propriétaire : Échap ferme toutes les confirmations en ligne (oui/non) ?

### TRANS-6 · Code d'accès : un onglet resté visible ne se reverrouille jamais, et il n'y a plus de « Verrouiller maintenant »
- Type : à repenser (sécurité)
- Gravité : moyenne
- Où : `web/src/salon/verrou.svelte.ts` `veiller()` (seul `visibilitychange` reverrouille) ; aucun bouton de verrouillage manuel (absent des textes `verrou.*`)
- Constat : horloge simulée : onglet caché 4 min → ouvert (correct), caché 5 min → verrouillé (correct) ; **onglet visible et inactif 2 h → toujours ouvert** (`27-reverrou.js`). D42-79 citait « Verrouiller maintenant » ; il n'existe plus dans l'interface. Sur ordinateur, quitter son poste en laissant l'onglet au premier plan laisse Salons, Partages et Paramètres ouverts sans limite ; la seule façon de refermer est de recharger la page (ce que personne ne devine).
- Pourquoi c'est un problème : le code d'accès sert justement contre « quelqu'un qui prend l'appareil » ; sur ordinateur, l'onglet visible est le cas le plus courant.
- Proposition : (1, recommandée) reverrouiller aussi après N minutes sans activité (pointeur, clavier) même onglet visible, N = 5 comme pour l'onglet caché ; (2) remettre un bouton « Verrouiller » (icône cadenas) dans l'en-tête ou le menu du compte quand le verrou est ouvert ; (3) les deux.
- Question au propriétaire : ajouter un reverrouillage après 5 min d'inactivité même onglet visible (A), un bouton « Verrouiller » (B), ou les deux (C) ?

### TRANS-7 · Passkey locale de Face ID nommée « Salons »
- Type : texte / à repenser
- Gravité : faible
- Où : `web/src/salon/verrou.svelte.ts` `passkeyDuNavigateur().creer` : `user: { name: "Salons", displayName: "Salons" }`, `residentKey: "discouraged"`
- Constat (lecture du code ; l'authentificateur virtuel l'a créée non résidente, `08-faceid.js`) : la passkey de Face ID du code d'accès porte le nom « Salons », alors que le code protège maintenant Paramètres, Salons et Partages et s'appelle « Code d'accès » partout (D42-91). Sur iPhone et Android, les passkeys de la plateforme sont en pratique toujours visibles dans le gestionnaire (Trousseau iCloud, Gestionnaire de mots de passe Google), même avec `residentKey: "discouraged"` : la personne verra « Salons — shhgone.com » à côté de son compte, et une passkey de plus à chaque code refait (D42-91 b).
- Pourquoi c'est un problème : nom incompréhensible dans le gestionnaire ; risque de la supprimer en croyant qu'elle ne sert à rien, ou de la choisir à la connexion si le système la propose (non vérifiable ici).
- Proposition : (1) nom explicite : « Code d'accès Shhgone (cet appareil) » / « Shhgone access code (this device) » ; (2) le dire dans la FAQ « J'ai oublié mon code d'accès ».
- Question au propriétaire : renommer la passkey locale en « Code d'accès Shhgone (cet appareil) » (oui/non) ?

### TRANS-8 · Thème choisi perdu au moindre passage par Offres, Sécurité ou le pied de page (sans compte), et ignoré hors de l'application (avec compte)
- Type : à repenser
- Gravité : moyenne
- Où : `web/src/app/theme.svelte.ts` (choix en mémoire de l'onglet) ; pages d'information et `/s` servies par d'autres fichiers HTML
- Constat (`10-theme-compte.js`, appareil en sombre) : sans compte, clic sur le soleil (clair) → `/shares` reste clair ; clic sur « Sécurité » du pied → **sombre** ; retour arrière vers `/shares` → **toujours sombre** ; depuis `/send`, clic sur « Offres » de l'en-tête → sombre. Avec compte : clair gardé dans le coffre, mais au rechargement l'écran reste sombre ~1 à 2 s avant de passer au clair (« reload 150ms: data=- … reload 2.6s: data=light ») ; `/security` et `/s#…` restent sombres. Les limites (1) et (2) de UI §28 sont écrites, mais leur effet réel est que le choix saute dès qu'on clique sur « Offres » ou « Sécurité » de l'en-tête, présents sur toutes les pages.
- Pourquoi c'est un problème : un réglage qui ne tient pas d'une page à l'autre paraît cassé ; le bouton est dans l'en-tête de toutes les pages, y compris celles qui l'oublient.
- Proposition : (1, recommandée) garder le choix sans compte dans `sessionStorage` (une valeur `light`/`dark`, aucune donnée personnelle, effacée à la fermeture de l'onglet) et le lire par le script de chaque page ; avec compte, garder aussi une copie en clair locale (`localStorage`, même valeur) pour éviter l'éclair ; (2) sinon, masquer le bouton sur les pages qui ne peuvent pas garder le choix ; (3) sinon, dire « Pour cette page » dans le libellé.
- Question au propriétaire : accepter de garder le seul mot « clair »/« sombre » dans le stockage du navigateur (sessionStorage sans compte, localStorage avec compte) pour que le choix tienne partout (oui/non) ?

### TRANS-9 · Bascule du thème hors ligne (compte ouvert) : le clic ne fait rien, sans message
- Type : bug (retour silencieux)
- Gravité : faible
- Où : `theme.svelte.ts` `basculerTheme` (l'écriture refusée annule le choix sans rien dire)
- Constat : compte ouvert, réseau coupé (`context.setOffline(true)`), clic sur le soleil : après 3 s le thème est inchangé, aucun message dans les régions `status`/`alert` (`10-theme-compte.js` : « hors ligne clic: data=- … » et annonces vides).
- Pourquoi c'est un problème : la personne croit le bouton cassé ; le thème pourrait au moins s'appliquer pour l'onglet.
- Proposition : (1) appliquer le choix à l'onglet même si l'écriture échoue (comme sans compte) et le réécrire au retour du réseau ; (2) sinon, annoncer « Thème non enregistré : pas de connexion ».
- Question au propriétaire : appliquer le thème tout de suite et l'enregistrer plus tard (A) ou refuser avec un message (B) ?

### TRANS-10 · Pages anglaises : « Shares », « Rooms », « Sign in », « Create an account » mènent à des pages en français
- Type : illogique (langue)
- Gravité : moyenne
- Où : en-tête et menu de `/en/*` ; `web/src/app/langues.ts` (hors pages bilingues, la langue suit le navigateur)
- Constat (`06-en.js`, navigateur fr-FR) : sur `/en`, `/en/security`, `/en/pricing`…, les liens de l'en-tête vont vers `/shares`, `/rooms`, `/account/sign-in`, `/account/sign-up` sans `/en` ; ces pages s'affichent en français (`lang=fr`). Une personne qui a choisi la version anglaise (lien « English version ») bascule en français au premier clic dans l'application, puis « Plans » la ramène en anglais (`/en/pricing`). Complète ENVOI-8 et OUV-13 (envoi et ouverture) : ici Partages, Salons et le compte.
- Pourquoi c'est un problème : mélange FR/EN dans un même parcours ; une personne non francophone sur un navigateur réglé en français (ordinateur partagé, cybercafé) ne peut pas rester en anglais.
- Proposition : (1, recommandée) faire suivre la langue de la page d'où l'on vient pendant la visite (paramètre en mémoire de l'onglet, déjà prévu par la spec langues §1 « choisie à la main vaut pour la visite en cours ») ; (2) adresses `/en/shares`, `/en/rooms`, `/en/account/*` servies par la même application.
- Question au propriétaire : la langue choisie sur une page `/en` doit-elle valoir pour toute la visite, application comprise (oui/non) ?

### TRANS-11 · « 1 ouverture(s) permise(s) » / « 1 open(s) allowed »
- Type : texte
- Gravité : faible
- Où : accueil, « La vie d'un lien » ; clé `home.life.opens.n` (`web/src/i18n/fr.ts:146`, `en.ts:146`)
- Constat : les 10 boutons de l'exemple ont pour nom « 1 ouverture(s) permise(s) », « 2 ouverture(s) permise(s) »… (`04.out`) et « 1 open(s) allowed » en anglais. Les pluriels CLDR existent ailleurs (`.one`/`.other`).
- Pourquoi c'est un problème : style relâché, lu tel quel par les lecteurs d'écran (« ouverture s permise s »).
- Proposition : clés `home.life.opens.n.one` / `.other` (« 1 ouverture permise », « 2 ouvertures permises » ; « 1 open allowed », « 2 opens allowed »).
- Question au propriétaire : corriger avec les pluriels (oui/non) ?

### TRANS-12 · Salon : le sélecteur d'émojis n'est pas atteignable en avançant au clavier
- Type : accessibilité
- Gravité : moyenne
- Où : salon, bouton « Émojis » de la zone de saisie (ordinateur et téléphone)
- Constat (`28-salon-clavier.js`, `29-salon-clavier2.js`) : Entrée sur « Émojis » ouvre un `role=dialog` (non modal) au-dessus de la saisie ; le focus reste sur le bouton (renommé « Fermer les émojis »). Tab : « Message vocal » puis `<body>` : aucun émoji. Il faut deviner Maj+Tab (le sélecteur est avant la saisie dans le DOM) : « Joindre des fichiers → 💤 → 💭 → 🗯️ » (on arrive par la fin de la grille). Les flèches ne déplacent rien. Capture : `salon-Émojis-1440.png`.
- Pourquoi c'est un problème : au clavier seul, insérer un émoji demande de traverser plusieurs centaines de boutons à l'envers ; le dialogue n'a pas le focus à l'ouverture (WCAG 2.4.3).
- Proposition : (1) à l'ouverture, focus sur la catégorie active ou le premier émoji ; grille en `role=grid` avec flèches (un seul arrêt de tabulation) ; Échap rend le focus à la saisie (déjà le cas) ; (2) au minimum, placer le sélecteur après le bouton dans le DOM.
- Question au propriétaire : grille d'émojis navigable aux flèches avec un seul arrêt de tabulation (oui/non) ?

### TRANS-13 · Salon : Échap dans le menu « Actions du message » perd le focus
- Type : accessibilité
- Gravité : moyenne
- Où : salon, bouton « Actions du message » (⋮) d'une bulle
- Constat (`30-actions.js`) : focus sur ⋮, Entrée → menu ouvert (Réagir ×6, Répondre, Copier, Infos, Modifier, Retirer pour tous) ; Tab parcourt bien ses boutons ; **Échap → `document.activeElement` = `<body>`**. (Échap sur le bouton lui-même, menu ouvert sans y entrer, rend le focus à la saisie.) Les flèches ne déplacent rien dans le menu.
- Pourquoi c'est un problème : la personne au clavier perd sa place dans un fil qui peut être long (CONV-15 : un arrêt par message) et doit tout reparcourir.
- Proposition : Échap rend le focus au bouton ⋮ qui a ouvert le menu (motif « disclosure » comme les menus de l'en-tête).
- Question au propriétaire : Échap rend toujours le focus au bouton d'origine dans le salon (oui/non) ?

### TRANS-14 · Salon : ses propres messages n'ont pas d'auteur pour un lecteur d'écran
- Type : accessibilité
- Gravité : moyenne
- Où : fil du salon (`role=log`), bulles
- Constat (`09-salon-theme.js`, arbre d'accessibilité) : message reçu → `text: Theafc` puis le paragraphe ; message envoyé → seulement le paragraphe et « s'efface dans 5 min · 11 h 19 · Vu ». Rien ne dit « Vous ». La seule différence est visuelle (bulle à droite, verte).
- Pourquoi c'est un problème : avec un lecteur d'écran, une conversation à deux devient une suite de messages dont on ne sait pas qui les a écrits dès que l'auteur n'est pas répété.
- Proposition : ajouter « Vous » (texte masqué visuellement) en tête de chaque bulle envoyée, comme le pseudo des autres ; même chose pour l'annonce `status` des nouveaux messages.
- Question au propriétaire : ajouter « Vous : » lu par les lecteurs d'écran sur ses propres messages (oui/non) ?

### TRANS-15 · Téléphone : « Retour » ramène toujours à l'accueil, et n'apparaît que sur certaines pages
- Type : illogique (navigation)
- Gravité : moyenne
- Où : en-tête du téléphone (`web/src/ui/AppShell.svelte`)
- Constat (`24-chrome.js`, `25-retour.js`) : à 390 px, un bouton « Retour » remplace le logo sur `/shares`, `/rooms` et la page introuvable, pas sur `/send`, `/pricing`, `/security`, `/room/new`, `/account/sign-in`. Depuis `/security` → `/shares`, « Retour » mène à **l'accueil**, pas à `/security` ; même chose depuis un onglet neuf ou une autre page. Le bouton du navigateur, lui, revient à `/security`.
- Pourquoi c'est un problème : « Retour » promet la page précédente ; il fait « Accueil ». Deux gestes « retour » qui font deux choses différentes, et un logo qui disparaît sur 3 pages seulement.
- Proposition : (1, recommandée) renommer et dessiner ce bouton « Accueil » (icône maison) ou remettre le logo partout ; (2) faire `history.back()` quand la page précédente est sur le site, l'accueil sinon.
- Question au propriétaire : garder le logo sur toutes les pages du téléphone et retirer ce bouton (A), ou un vrai « Retour » (B) ?

### TRANS-16 · Menu du téléphone : ni « Envoyer » ni « Sécurité », contrairement à l'ordinateur
- Type : illogique (navigation)
- Gravité : faible
- Où : `web/src/ui/MobileMenu.svelte`
- Constat (`13-menu.js`) : menu du téléphone sans compte : Partages, Salons, Offres, Se connecter, Créer un compte, thème. L'en-tête de l'ordinateur propose en plus « Envoyer ▾ » (Fichiers, Note, Vocal, Photo) et « Sécurité ▾ » (Comment ça marche, Ce que voit le serveur). Sur une page d'information (`/security`) au téléphone, il faut passer par le logo pour envoyer quoi que ce soit. Capture : `menu-en-US-dark.png`.
- Pourquoi c'est un problème : l'action principale du site (envoyer) est absente du menu là où l'écran est le plus petit.
- Proposition : ajouter « Nouveau partage » (vers `/send`) en tête du menu et « Sécurité » dans la liste.
- Question au propriétaire : ajouter « Nouveau partage » et « Sécurité » au menu du téléphone (oui/non) ?

### TRANS-17 · « Lien prêt » : la copie n'est pas annoncée aux lecteurs d'écran
- Type : accessibilité
- Gravité : faible
- Où : « Lien prêt » (`web/src/routes/Ready.svelte`, `ui/CopyField.svelte`)
- Constat (`16-clavier-envoi.js`, `17-live.js`) : Entrée sur « Copier » : le bouton devient « Copié », mais la région `status` garde « Partage créé. » ; rien n'est annoncé. Par ailleurs l'écran a deux boutons qui copient le même lien (« Copier » du champ et « Copier le lien »).
- Pourquoi c'est un problème : un changement de nom du bouton qui a le focus n'est pas toujours lu ; la personne ne sait pas si la copie a marché (CONV-7 relève la même chose dans le salon).
- Proposition : annoncer « Lien copié. » dans la région `status` à chaque copie (et « Copie impossible » en cas d'échec) ; garder un seul bouton de copie du lien.
- Question au propriétaire : annoncer chaque copie dans tout le site (oui/non) ?

### TRANS-18 · Pied de page : lien « Version 533c670 » de 15 px de haut
- Type : accessibilité (cible tactile)
- Gravité : faible
- Où : pied de page de toutes les pages
- Constat (`04.out`) : « Version 533c670, Vérifier cette version » mesure 82 × 15 px (les autres liens du pied : 40 px de haut ; boutons de l'en-tête : 36 à 44 px). WCAG 2.5.8 demande 24 × 24 px au moins.
- Pourquoi c'est un problème : difficile à toucher au doigt, alors qu'il mène à « Vérifier cette version », mise en avant ailleurs.
- Proposition : `min-height: 44px` (ou 24 px au moins) avec `display: inline-flex; align-items: center`.
- Question au propriétaire : agrandir la zone de ce lien (oui/non) ?

### TRANS-19 · Paramètres : « Votre offre » lue deux fois (« Essentiel, Essentiel »)
- Type : accessibilité
- Gravité : faible
- Où : Paramètres → « Mes capacités » → carte « Votre offre » (`web/src/ui/CurrentOffer.svelte`)
- Constat (`02-verrou-explore.js`, arbre d'accessibilité) : `region "Votre offre": paragraph "Votre offre", paragraph "Essentiel", paragraph "Essentiel"` ; à l'écran un seul « Essentiel » (`v-compte-1440.png`).
- Pourquoi c'est un problème : texte doublé pour les lecteurs d'écran (élément caché visuellement mais pas `aria-hidden`).
- Proposition : `aria-hidden="true"` sur la copie décorative (ou la retirer).
- Question au propriétaire : corriger (oui/non) ?

### TRANS-20 · Inscription : animation qui tourne sans fin, sans bouton pause
- Type : accessibilité
- Gravité : faible
- Où : `/account/sign-up` (animations `passe-1/2`, `allume-2/3`, 7 s, infinies)
- Constat (`15-motion.js`) : sans réglage « réduire les animations », 4 animations infinies tournent pendant la saisie du pseudo (en plus de l'aurore de fond) ; aucune commande pour les arrêter. Avec `prefers-reduced-motion`, tout est bien arrêté.
- Pourquoi c'est un problème : WCAG 2.2.2 (mouvement de plus de 5 s à côté d'un contenu à lire) ; distrait pendant la saisie.
- Proposition : (1) jouer l'animation 1 ou 2 fois puis s'arrêter ; (2) ou l'arrêter au premier focus d'un champ.
- Question au propriétaire : limiter l'animation de l'inscription à deux passages (oui/non) ?
