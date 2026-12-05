# Constats — zone « envoi » (ports 20100-20109)

Serveur d'essai : `lancer.sh 20100 SHH_STORAGE_MAX=6442450944` (6 Gio, pour pouvoir envoyer un gros fichier sans remplir le disque partagé ; quota gratuit du jour ramené par le serveur à 768 Mio, voir ENVOI-1). Scripts : `scripts-envoi/`, captures : `captures/envoi/`.

## Couvert
- Page d'envoi vide et remplie, ordinateur 1440 px et téléphone 390 px, thème clair et sombre, français et anglais (`/en` → composeur), WebKit au téléphone (envoi complet).
- Ajout de fichiers de tous types par le sélecteur : JPEG, PNG, HEIC, TIFF, SVG piégé, HTML, PDF (simple, avec auteur, signé, chiffré), DOCX, XLSX, ZIP, TAR.GZ, EXE, exécutable déguisé en .jpg, WebM, MOV, MP4, AVI, OGG, MP3 ; fichiers sans extension, 0 octet, nom de 245 caractères, noms arabes, émojis, contrôle, RTL override, `..`, `CON`, `.bashrc` ; doublons.
- 205 éléments d'un coup (refus des 5 en trop), 200 fichiers de 8,1 Mio (blocage « segments »), 200 noms CJK de 120 caractères (blocage « manifeste »).
- Collage (image, texte avec `text/html`), glisser-déposer synthétique (fichiers, texte seul), voile de dépôt.
- Notes : vide, blanche, 100 000 émojis, 14 286 familles, 100 001 caractères, titre RTL de 120 caractères. Nom du partage (émojis, drapeaux, HTML). Renommage (vide, `/`, contrôle, 130 caractères, `..`).
- Options : durée, ouvertures, mot de passe généré (affiché, régénéré), téléchargement.
- Nettoyage : « Tout nettoyer », balai, confirmation, « Détails » ; vérification de bout en bout chez le destinataire (fichiers téléchargés, marqueurs « Reper… » absents pour JPEG, HEIC, PNG, MP4, WebM, MP3, PDF ; gardés comme prévu pour PDF signé/chiffré, AVI, TIFF, commentaires et vignette du DOCX).
- Capture dans la page (caméra et micro simulés) : photo, vidéo, mémo vocal ; noms donnés ; envoi.
- Envoi complet : écran de scellement, pause, reprise, annulation, coupure réseau (`setOffline`, 30 s), redémarrage du serveur en plein envoi, Retour du navigateur, clic sur l'en-tête pendant l'envoi, fichier de 700 Mo et 300 Mo (fichiers creux), 2,2 Go, 2 Gio pile, 2 Gio + 1.
- Limites : quota du jour (ramené à 512, 768 Mio ou 1 Gio par le serveur d'essai), cadran « Go du jour », 2 envois en préparation (3 onglets), onglets fermés / rechargés / tués, preuve anti-robot qui se durcit.
- « Lien prêt » avec et sans mot de passe : copier, partager, QR, « Nouveau partage », Retour, rechargement, `beforeunload` ; « Partages » sans compte ; avec compte (passkey virtuelle) : envoi et « Lien prêt ».
- Destinataire : ouverture avec et sans mot de passe, cohérence nom, taille, nombre et ordre des éléments, téléchargements.
- Confidentialité : journal du serveur (aucune adresse), bases (aucune adresse), stockage du navigateur (chiffré, ni clé ni nom en clair).
- Clavier : ordre de tabulation complet de la page d'envoi, focus visible.

## Pas couvert (et pourquoi)
- Quota réel de 4 Go et envoi de plus de 2 Go jusqu'au serveur : disque partagé (6 à 11 Go libres) ; le serveur refuse SHH_STORAGE_MAX > espace libre. Quota testé à l'échelle (512 Mio à 1 Gio) ; la borne 2 Gio vérifiée côté site avec des fichiers creux.
- Glisser-déposer d'un vrai dossier : impossible à simuler sans navigateur à fenêtre (lecture de code seulement : refus prévu par `webkitGetAsEntry`).
- Bouton « Partager » natif (`navigator.share`) et copie lue dans le presse-papier : absents en mode sans fenêtre (lecture du presse-papier bloquée par la `Permissions-Policy`, ce qui est voulu).
- Vrais téléphones (appareil photo du système, arrière-plan, verrou d'écran), lecteurs d'écran réels.
- Durée de 13 min de reprise après coupure (testé 30 s seulement), pause de 10 min jusqu'à la reprise automatique.

## Constats

### ENVOI-1 · « Go du jour » invente des Go « utilisés » quand le serveur a une limite plus basse
- Type : bug
- Gravité : moyenne
- Où : page d'envoi, carte « Votre offre » (cadran « Go du jour ») ; `web/src/ui/capacites.ts` (`cadranPartages`, `max = GO_PAR_JOUR`) ; serveur `server/internal/limits/limits.go:205` (`SetStorage` : quota = min(4 Gio, SHH_STORAGE_MAX / 8))
- Constat : sur un serveur neuf, sans aucun envoi, `GET /api/shares/day-left` rend 536 870 912 (512 Mio, car SHH_STORAGE_MAX = 4 Gio → part équitable 4/8). La page affiche « 0,5 Go du jour · 3,5 Go utilisés sur 4 Go » (capture `send-vide-1440.png`, `send-vide-390.png`). Relancé à 6 Gio : « 0,75 … 3,25 Go utilisés ». Rien n'a été utilisé : le site calcule « utilisés = 4 Go − reste » en supposant que le plafond est toujours 4 Go.
- Pourquoi c'est un problème : chiffre faux affiché à la personne (« 3,5 Go utilisés » alors qu'elle n'a rien envoyé) ; sur tout serveur de moins de 32 Gio de stockage (petit VPS, préproduction, démo, saturation future), et aussi dès que le plafond /48 (12 Go pour un réseau) est le plus bas, la personne croit avoir consommé ce qu'elle n'a pas consommé. Contraire à la règle « Exactitude ».
- Proposition : (A, recommandée) que `GET /api/shares/day-left` rende aussi le plafond réel du jour (`{"day_left": n, "day_max": m}`) et que le cadran affiche « reste / day_max » ; (B) n'afficher que le reste (« 0,5 Go restants aujourd'hui ») sans phrase « utilisés » ; (C) garder 4 Go mais n'afficher « utilisés » que si le serveur dit day_max = 4 Gio.
- Question au propriétaire : le serveur doit-il dire au site son plafond réel du jour (A), oui/non ?

### ENVOI-2 · Après un onglet tué, « Un autre envoi est déjà en préparation… réessayez dans 1 min » ment pendant environ 15 min, et le refus est muet tant qu'on n'a pas cliqué
- Type : illogique / texte
- Gravité : moyenne
- Où : page d'envoi (`flows/send.svelte.ts`, message `LimitError` « envois en préparation ») ; serveur `POST /api/shares` → 429 `{"error":"limit","retry_after_s":60}` ; `server/internal/share/service.go:67` (stallSweep = 900 s)
- Constat : deux onglets d'envoi fermés brutalement (navigateur tué : `browser.close()` sans `pagehide`, comme une app mobile tuée par le système ou une batterie vide) laissent deux brouillons `uploading` en base. Nouvel onglet, aucun autre ouvert : l'ajout d'un fichier part en `POST /api/shares` → 429, **sans rien dire à l'écran** (bouton « Chiffrer et envoyer » actif, aucun bandeau). Au clic : « Un autre envoi est déjà en préparation depuis votre connexion, dans un autre onglet par exemple (2 au plus à la fois). Terminez-le ou fermez-le, puis réessayez dans 1 min. » + « Réessayer dans 1 min 01 s » (capture `envoi-429-1440.png`). Mesuré : les deux brouillons ne sont effacés qu'après ~15 min (sondage de la base : purge constatée 702 s après le début de la surveillance, soit ~16 min après la mort des onglets). Pendant tout ce temps, chaque « Réessayer » après 1 min échoue de nouveau. Fermer l'onglet normalement (fermeture, navigation, rechargement) efface bien le brouillon (vérifié, `e5.js`) : seul le cas « tué » est en cause.
- Pourquoi c'est un problème : la personne n'a aucun autre onglet ouvert ; on lui dit de « terminer ou fermer » quelque chose qui n'existe plus et de réessayer dans 1 min, ce qui échoue ~15 fois de suite. Le refus à l'ajout n'est pas montré : elle remplit ses options pour rien.
- Proposition : (A, recommandée) le serveur rend dans le 429 « envois en préparation » le délai réel jusqu'à la libération de la plus ancienne place (purge à `progress_at + 15 min`, ou 5 à 20 min sans segment), et le texte dit « Un envoi commencé depuis votre connexion n'est pas terminé (onglet encore ouvert, ou fermé brutalement). Sa place se libère au plus tard à {heure}. » ; (B) afficher le refus dès l'ajout (bandeau sous la liste) au lieu d'attendre le clic ; (C) raccourcir le délai d'effacement d'un brouillon qui n'a reçu aucun segment depuis 2 min.
- Question au propriétaire : faut-il dire l'heure réelle de libération plutôt que « réessayez dans 1 min » (A), oui/non ?

### ENVOI-3 · « Lien prêt » met en avant « Copier le lien et le mot de passe » alors que le site répète de les envoyer séparément
- Type : à repenser (contradiction entre choix validés)
- Gravité : élevée
- Où : « Lien prêt », bouton principal (vert, plein) « Copier le lien et le mot de passe » et feuille « Partager » (`web/src/routes/Ready.svelte:153`, `:274`, `:381` ; texte `ready.share.text` « Lien : … / Mot de passe : … ») ; options du composeur (« Envoyez-le par un autre moyen que le lien. Les deux dans la même messagerie, c'est comme ne pas en mettre. »)
- Constat : partage protégé, 3 ouvertures (capture `lien-pret-mdp-1440.png`) : l'action la plus visible copie le lien ET le mot de passe dans un seul texte ; la mise en garde « par un autre moyen » n'apparaît plus sur « Lien prêt » (retirée le 28 novembre, commentaire l. 271), alors qu'elle est affichée juste avant dans les options. Le 4 décembre (point 17), le mot de passe a été retiré du QR code précisément parce que « sinon le conseil "deux moyens différents" ne sert plus à rien » (commentaire `Ready.svelte` l. 391) : le bouton principal fait exactement ce que ce choix voulait empêcher. La justification de D41-29 (« une seule ouverture par défaut ») ne tient plus quand on choisit 2 à 10 ouvertures : un tiers qui lit le message peut ouvrir sans que le destinataire le voie.
- Pourquoi c'est un problème : la protection par mot de passe ne sert à rien si le site pousse à mettre les deux au même endroit ; message incohérent entre les options et « Lien prêt » (confiance, sécurité).
- Proposition : (A, recommandée) bouton principal « Copier le lien », bouton secondaire « Copier le mot de passe », et la phrase « Envoyez le mot de passe par un autre moyen » sous le champ du mot de passe ; retirer « Copier le lien et le mot de passe » ; (B) garder la copie groupée seulement quand ouvertures = 1, en bouton secondaire, avec la mise en garde ; (C) garder tel quel mais retirer la phrase « c'est comme ne pas en mettre » des options (cohérence).
- Question au propriétaire : retire-t-on « Copier le lien et le mot de passe » de « Lien prêt » (A), oui/non ?

### ENVOI-4 · La preuve anti-robot double à chaque fichier remplacé dans la liste, et peut faire attendre plus d'une minute sous « Préparation des clés »
- Type : performance / à repenser
- Gravité : élevée
- Où : serveur `server/internal/captcha/captcha.go:36-41` (difficulté doublée à chaque création de la connexion dans l'heure, niveau 6 = 1 280 000) ; site : envoi anticipé (`transfer/draft.ts`, redémarrage d'un brouillon quand un élément déjà chiffré est retiré, spec §29.4 point 3) ; écran d'envoi (`routes/Sealing.svelte`)
- Constat : (1) serveur neuf (port 20103), un seul onglet : ajouter un fichier, le retirer, en ajouter un autre, etc. Chaque retrait d'un fichier déjà envoyé détruit le brouillon et en crée un nouveau, et chaque création double la difficulté : `maxNumber` 20 000 → 40 000 → 80 000 → 160 000 en 90 s, **sans aucun partage envoyé** (`e21.js`). (2) Après une série d'essais normaux (une quinzaine de créations dans l'heure, brouillons compris), un partage de 3 octets a demandé **67 s puis 96 s** de calcul sur ordinateur (`e22.js`, `maxNumber` 1 280 000) ; sur un téléphone moyen, plusieurs minutes. (3) Pendant ces 67 s, l'écran affichait « Préparation des clés · Sur cet appareil, avant tout envoi. », sans la phase « Vérification anti-robot » ni aucun avancement (capture `antirobot-long.png`) ; dans un autre essai la phase « Vérification anti-robot · Calcul sur votre appareil. » est restée plus de 40 s, sans durée ni progression. (4) Dans l'essai à 96 s, le serveur a ensuite refusé la création (429, deux brouillons en attente, voir ENVOI-2) : 96 s de calcul pour rien, car le serveur ne regarde les quotas qu'**après** la preuve.
- Pourquoi c'est un problème : une personne qui ajuste sa liste (cas courant : se tromper de photo) est punie comme un robot pendant une heure ; l'attente longue sans retour visuel fait croire à un blocage et pousse à recharger (ce qui recommence tout) ; batterie et processeur du téléphone consommés.
- Proposition : (A, recommandée) ne pas compter dans la difficulté les recréations d'un brouillon détruit par son propre `S_gestion` (le serveur sait que la création suivante remplace un brouillon détruit dans la minute : compter « envois finalisés + brouillons abandonnés sans destruction ») ; (B) afficher la phase « Vérification anti-robot » dès que le calcul dure plus de 2 s, avec la part essayée (`tried` / `maxNumber` est déjà posté par le Worker toutes les 250 ms) et « environ N s » ; (C) vérifier « envois en préparation » et quota avant le calcul, par `GET /api/shares/day-left` (ajouter `pending` à la réponse), pour ne pas faire calculer une preuve vouée au refus.
- Question au propriétaire : les recréations d'un brouillon (fichier retiré ou remplacé) doivent-elles cesser de durcir la preuve anti-robot (A), oui/non ?

### ENVOI-5 · Compteur de la note : « 100 000 caractères maximum » compte les points de code, pas les caractères vus
- Type : texte
- Gravité : faible
- Où : éditeur de note (`routes/Compose.svelte:263`, `:929-931`, `text.tooLong`, `text.count`)
- Constat : 14 286 émojis « famille » (👨‍👩‍👧‍👦, 7 points de code chacun) → « 100 002 / 100 000 », « 100 000 caractères maximum », bouton « Ajouter » désactivé (`e16.js`, capture `note-trop-longue.png`) ; chaque émoji tapé fait avancer le compteur de 7 (2 pour un drapeau, 4 pour 🏳️‍🌈). À l'inverse 100 000 émojis simples passent (« 100 000 / 100 000 »).
- Pourquoi c'est un problème : la personne voit 14 286 caractères et lit qu'elle en a mis 100 002 ; le dépassement semble faux.
- Proposition : (A, recommandée) garder la borne en points de code (moteur, vecteurs communs) mais écrire « 100 000 signes (un émoji peut en compter plusieurs) » ; (B) compter en graphèmes à l'écran et ne bloquer qu'à la borne technique.
- Question au propriétaire : ajoute-t-on la précision « un émoji peut compter plusieurs signes » (A), oui/non ?

### ENVOI-6 · Nom du partage : `maxlength` du champ compte des unités UTF-16, la règle compte 80 points de code
- Type : bug
- Gravité : faible
- Où : `routes/Options.svelte:111` (`maxlength={TITLE_MAX}`) ; règle `TITLE_MAX` = 80 points de code (`limits.ts:31`, moteur `manifest::TITLE_MAX`)
- Constat : en collant 30 × « 🏳️‍🌈 », le champ s'arrête à 80 unités UTF-16 (13 drapeaux et un morceau du 14ᵉ : un drapeau blanc seul apparaît à la fin, capture `nom-drapeaux.png`) ; un nom en émojis ou en écriture hors du plan de base est donc limité à ~40 caractères au lieu de 80, et un graphème peut être coupé en deux sans message. Même cas pour le titre de note (`maxlength={NAME_MAX}`, `Compose.svelte:910`).
- Pourquoi c'est un problème : limite plus stricte que la règle, et caractère tronqué affiché au destinataire (« Vacances 🏳 »).
- Proposition : (A, recommandée) retirer `maxlength` et laisser la validation existante (`options.name.tooLong`, en points de code) afficher l'erreur ; (B) couper à la saisie sur une frontière de graphème (`Intl.Segmenter`, déjà utilisé dans `takeCodePoints`).
- Question au propriétaire : remplace-t-on `maxlength` par le message d'erreur existant (A), oui/non ?

### ENVOI-7 · « Lien prêt » : « Le lien ne sera plus jamais affiché » est faux (Partages le garde), et la phrase « sans mot de passe, quiconque a ce lien… » manque
- Type : texte / illogique
- Gravité : moyenne
- Où : « Lien prêt » (`routes/Ready.svelte`, textes `ready.done.confirm.link`, garde du bouton Retour « Quitter cette page ? Le lien ne sera plus jamais affiché. Copiez-le d'abord. ») ; « Partages » (`/shares`, bouton « Vérifier le contenu »)
- Constat : (1) après un envoi sans compte, « Nouveau partage » sans copie demande « Vous n'avez pas encore copié le lien. Il ne pourra plus être affiché. Continuer ? » (capture `lien-pret-nouveau-confirm.png`) et le Retour du navigateur « Quitter cette page ? Le lien ne sera plus jamais affiché. Copiez-le d'abord. ». Or « Partages » garde le partage, et son lien « Vérifier le contenu » est `<a href="/s#<K_lien>">` : le lien entier se recopie d'un clic droit, et il ouvre le partage sans compter d'ouverture (`e28.js`, `e29.js` : la clé du lien est dans le `href`, même pour un partage protégé). (2) Partage sans mot de passe : la phrase prévue sur « Lien prêt » (« Sans mot de passe, quiconque a ce lien peut ouvrir le partage », spec §5.1 point 4 et UI §9.5 D42-28) n'est pas affichée ; seuls « Copier le lien » et « Partager » (capture `m-lien-pret-390.png`, `lien-pret-nouveau-confirm.png`).
- Pourquoi c'est un problème : la mise en garde fait peur pour rien (la personne croit perdre son partage) alors qu'il est retrouvable ; à l'inverse, elle ne sait pas que le lien complet reste lisible dans « Partages » de ce navigateur (le contraire de « plus jamais affiché »). La phrase de sûreté sans mot de passe, exigée par la spécification, a disparu.
- Proposition : (A, recommandée) aligner le texte sur le comportement : « Le lien reste dans Partages tant que ce navigateur est ouvert (sans compte) » et remettre la phrase « Sans mot de passe, quiconque a ce lien peut ouvrir le partage » sous le lien ; (B) ne plus garder la clé du lien dans « Partages » (seulement la gestion) si « plus jamais affiché » est la règle voulue.
- Question au propriétaire : « Partages » doit-il pouvoir rouvrir le lien complet (et donc le texte « plus jamais affiché » doit changer) (A), oui/non ?

### ENVOI-8 · Site anglais : l'envoi n'a pas d'adresse anglaise, et un rechargement repasse en français
- Type : illogique
- Gravité : faible
- Où : `/en` → « Choose files » → composeur sur `/send` ; `/en/send` → 404 « This page does not exist »
- Constat : navigateur réglé en français, visite de `/en` : « Choose files » ouvre le composeur en anglais sur `/send` (`e25.js`). Un rechargement de `/send` (ou un retour depuis un autre onglet) affiche tout en français (« Nouveau partage », « Votre partage ») ; la liste est perdue de toute façon, mais la langue change sous les yeux. `/en/send`, adresse qu'on devinerait, rend la page 404 anglaise (capture `en-_en_send.png`), qui affirme « Nothing was requested from the server », alors que la page vient du serveur.
- Pourquoi c'est un problème : une personne anglophone sur un ordinateur francophone (hôtel, travail) se retrouve en français après un rechargement ; incohérence avec les autres pages `/en/...`.
- Proposition : (A, recommandée) servir `/en/send` (et `/en/shares`) avec la langue anglaise fixée par l'adresse, comme les pages d'information ; (B) garder la langue choisie dans `sessionStorage` (pas de donnée personnelle).
- Question au propriétaire : ajoute-t-on une adresse `/en/send` (A), oui/non ?

### ENVOI-9 · Un album de grosses photos est refusé bien sous 2 Go, avec un message faux (« chaque fichier occupe au moins 4 Mo… petits fichiers »)
- Type : bug / limite à assouplir / texte
- Gravité : élevée
- Où : composeur, blocage `segments` (`compose.block.segments`, `flows/compose.svelte.ts`) ; arrondi `segmentsFor` = ⌈taille / 4 Mio⌉ pour tout fichier ≥ 4 Mio (`web/src/engine/pure.ts:261`, `:346`) ; `DATA_SEGMENTS` = 511
- Constat : 200 fichiers de 8,1 Mio (8 493 466 octets) : la jauge affiche « 200 / 200 éléments · 1,6 Go / 2 Go » (barre loin d'être pleine) mais « Chiffrer et envoyer » est bloqué : « Trop de fichiers pour la place : chaque fichier occupe au moins 4 Mo. Regroupez les petits fichiers dans une archive .zip. » (`e30.js`, capture `segments-200x8Mo.png`). Chaque fichier de 8,1 Mio prend 3 segments (12 Mio) : 600 segments > 511. Cas réel : 130 photos de 12,5 Mo (48 Mpx) = 1,6 Go refusées ; 180 photos de 9 Mo = 1,6 Go refusées. Le message parle de « petits fichiers » et de « 4 Mo au moins » alors qu'aucun n'est petit, et la jauge ne montre pas ce qui bloque.
- Pourquoi c'est un problème : la limite annoncée partout est « 2 Go » ; la personne voit 1,6 Go / 2 Go, un refus incompréhensible, et une solution (zip) qu'elle ne peut pas deviner pour des photos de 9 Mo. Jusqu'à 4 Mio − 1 octet de perte par fichier, soit jusqu'à 800 Mio sur 200 fichiers.
- Proposition : (A, recommandée) empaqueter aussi la fin des gros fichiers (seul le début d'un gros élément a besoin d'une frontière de segment ; sa dernière partie peut partager un segment, comme les petits éléments) : la place perdue tombe à 64 Kio par fichier ; (B) à défaut, mesurer la jauge en « place occupée » (segments × 4 Mio) et dire « Ces fichiers prennent 2,3 Go une fois découpés en blocs de 4 Mo : retirez-en quelques-uns ou regroupez-les dans une archive .zip » ; (C) relever `DATA_SEGMENTS` pour couvrir 200 fichiers arrondis (format inchangé ? à vérifier avec les paliers).
- Question au propriétaire : faut-il changer l'empaquetage pour que « 2 Go » veuille dire 2 Go de fichiers quel que soit leur nombre (A), oui/non ?

### ENVOI-10 · Un fichier qui dépasse le reste du jour est quand même envoyé en avance et brûle tout le quota : « retirez des éléments » ne marche plus ensuite
- Type : bug
- Gravité : élevée
- Où : envoi anticipé (`web/src/transfer/draft.ts`, `grow` et segments) ; blocage `quota` du composeur (`compose.block.quota`) ; serveur : octets reçus comptés même sans `finalize` (spec §24 « tenir une place n'est jamais gratuit »)
- Constat : serveur neuf, quota du jour 512 Mio (SHH_STORAGE_MAX 4 Gio). Ajout d'un fichier de 700 Mo : le composeur affiche aussitôt « Limite du jour atteinte depuis cette connexion : retirez des éléments, ou réessayez demain. » et bloque l'envoi… mais l'envoi anticipé continue : 106 requêtes `PUT` de segments en 32 s (≈ 420 Mio), `day_left` tombe de 512 Mio à 12 Mio (`e32.js`, `e33.js`, capture `quota-700M-512M.png`). En suivant le conseil (retirer le fichier de 700 Mo, ajouter un fichier de 100 Mo), l'envoi reste bloqué : « Limite du jour atteinte » ; le serveur répond 429 `retry_after_s: 47094` au `grow` (capture `quota-apres-retrait.png`). La journée est perdue sans qu'aucun partage soit parti. En production (4 Go par jour), même cas pour qui a déjà envoyé 3 Go et ajoute un fichier de 1,5 Go.
- Pourquoi c'est un problème : le site consomme le quota de la personne pour un envoi qu'il sait impossible, puis lui donne un conseil qui ne marche pas ; bande passante et disque du serveur gaspillés.
- Proposition : (A, recommandée) arrêter l'envoi anticipé dès que la composition dépasse `day_left` (ne téléverser que ce qui tient, ou rien) et effacer le brouillon ; (B) ne pas compter dans le quota les octets d'un brouillon détruit par son propre `S_gestion` dans la minute (comme pour un fichier retiré) ; (C) au minimum, corriger le texte : « Ce fichier dépasse ce qu'il vous reste aujourd'hui ({reste}) : retirez-le avant qu'il ne soit envoyé ».
- Question au propriétaire : l'envoi anticipé doit-il s'arrêter dès que la liste dépasse le reste du jour (A), oui/non ?

### ENVOI-11 · Le cadran « Go du jour » ne se met pas à jour pendant la composition
- Type : bug
- Gravité : moyenne
- Où : page d'envoi, carte « Votre offre » (`ui/capacites.ts`, lu par `GET /api/shares/day-left` au chargement)
- Constat : dans l'essai d'ENVOI-10, après 32 s d'envoi anticipé, le serveur ne laisse plus que 12 Mio (`day_left` = 12 648 448) mais le cadran affiche toujours « 0,5 Go du jour » ; même après le retrait du fichier et le refus 429 du `grow`. Il ne bouge qu'au rechargement (ou par paliers de 10 Mo selon les essais : 0,5 → 0,49 → 0,48).
- Pourquoi c'est un problème : la personne voit 0,5 Go disponible et un message « Limite du jour atteinte » en même temps : deux chiffres contradictoires à l'écran.
- Proposition : (A, recommandée) relire `day-left` après chaque `grow`, chaque refus 429 et chaque retrait (requête légère, sans donnée personnelle) ; (B) déduire localement les octets réservés par le brouillon.
- Question au propriétaire : relit-on le reste du jour après chaque agrandissement du brouillon (A), oui/non ?

### ENVOI-12 · « Annuler l'envoi » laisse les fichiers sur le serveur, et le message est ambigu
- Type : à repenser / texte
- Gravité : moyenne
- Où : écran d'envoi, « Annuler » → « Annuler l'envoi ? Le lien ne sera pas créé ; vos éléments restent dans la liste. » → bandeau « Envoi annulé. Vos éléments restent dans la liste, déjà envoyés ; videz-la pour les effacer du serveur. »
- Constat : envoi de 300 Mo, annulé à 48 % (`e12.js pause`, captures `envoi-annuler-confirm.png`, `envoi-annule.png`) : le brouillon reste en base (`uploading`), le chiffré déjà envoyé reste sur le serveur tant que la liste n'est pas vidée ou la page fermée. La spécification UI §9.4.5 disait « Ce qui a été envoyé sera effacé du serveur ».
- Pourquoi c'est un problème : on annule souvent parce qu'on s'est trompé de fichier ; « Annuler » qui garde le fichier sur le serveur surprend, et « déjà envoyés » fait croire que le destinataire peut les recevoir. Le contenu reste illisible (clé en mémoire seulement), mais la personne n'a pas ce modèle en tête.
- Proposition : (A, recommandée) le bandeau dit « Envoi arrêté. Rien n'a été partagé : personne ne peut lire ce qui est déjà parti. Vos éléments restent dans la liste ; « Tout supprimer » l'efface aussi du serveur. » ; (B) proposer deux boutons dans la confirmation : « Mettre en pause » et « Tout effacer ».
- Question au propriétaire : garde-t-on le comportement (données gardées) avec un texte plus clair (A), oui/non ?

### ENVOI-13 · Un fichier trop gros (ou qui ne tient pas) crée quand même un brouillon sur le serveur
- Type : illogique / performance
- Gravité : faible
- Où : envoi anticipé (`transfer/draft.ts`) ; `POST /api/shares`
- Constat : ajout d'un fichier de 2,2 Go (« Trop gros : 2,1 Go sur 2 Go. Supprimez 152 Mo. », envoi bloqué) puis d'un fichier de 2 Gio + 1 octet : chaque ajout déclenche `POST /api/shares` (201) puis `POST /api/manage/destroy` (`e10.js`, captures `trop-gros-2200M.png`, `2Gio-plus1.png`). Chaque création double la preuve anti-robot de l'heure (ENVOI-4) et réserve du quota.
- Pourquoi c'est un problème : travail serveur et durcissement anti-robot pour un envoi que le site sait impossible.
- Proposition : (A, recommandée) ne pas créer ni agrandir de brouillon tant que la composition est bloquée (trop gros, segments, manifeste, quota) ; (B) au moins ne pas compter ces créations dans la difficulté.
- Question au propriétaire : l'envoi anticipé attend-il que la liste soit envoyable (A), oui/non ?

### ENVOI-14 · « Détails » avant nettoyage ne dit pas ce que le fichier contient vraiment, mais montre une empreinte SHA-256
- Type : à repenser
- Gravité : faible
- Où : ligne d'un fichier, « Détails » (`ui/ItemNotes.svelte`)
- Constat : photo avec position GPS fictive, marque et modèle (`photo-gps.jpg`) : « Détails » affiche « Peut contenir des informations cachées. « Nettoyer » : Retire … lieu, appareil et dates… » et « SHA-256 78fd92… » (capture `clean-details-photo-avant.png`). Rien ne dit que CE fichier contient une position. Une photo sans aucune métadonnée affiche le même texte.
- Pourquoi c'est un problème : la décision de nettoyer serait plus juste avec « Contient : position, appareil (ReperMake ReperModel), date de prise de vue » ; l'empreinte SHA-256 est du jargon pour la plupart des gens.
- Proposition : (A, recommandée) lire les étiquettes déjà analysées par le nettoyeur (sans rien envoyer) et lister les familles trouvées (« position », « appareil », « dates », « auteur ») ; (B) déplacer l'empreinte derrière « Avancé ».
- Question au propriétaire : affiche-t-on les informations réellement trouvées dans « Détails » (A), oui/non ?

### ENVOI-15 · Noms modifiés sans le dire : « .bashrc » devient « bashrc », « .. » devient « fichier », renommer en « .. » dit « Nom vide »
- Type : texte / illogique
- Gravité : faible
- Où : `cleanName` à l'ajout (`flows/compose.svelte.ts`, `named`) ; renommage (`compose.rename.vide`)
- Constat : ajout de `.bashrc` → ligne « bashrc » ; ajout d'un fichier nommé `..` → « fichier » ; `a\nb\tc.txt` → « abc.txt » ; nom de 245 caractères → coupé à 120 (`e2.js`). Aucun message ; le destinataire reçoit le nom modifié. Renommer en « .. » ou en espaces affiche « Nom vide » (`e17.js`).
- Pourquoi c'est un problème : faible, mais un fichier de configuration sans son point ne marche plus chez le destinataire, et « Nom vide » est faux pour « .. ».
- Proposition : (A, recommandée) annonce discrète « Nom ajusté : bashrc (le point de tête a été retiré) » et message « Nom non valide » au lieu de « Nom vide » ; (B) garder le point de tête (il n'est dangereux que pour un chemin, et les noms sont déjà sans `/`).
- Question au propriétaire : prévient-on la personne quand un nom est ajusté (A), oui/non ?

### ENVOI-16 · Safari (WebKit) : feuilles de style refusées par la CSP pendant l'envoi
- Type : bug (à confirmer sur un vrai Safari)
- Gravité : faible
- Où : envoi complet sous WebKit 390 px (`e35.js`) ; en-tête `Content-Security-Policy: … style-src 'self'`
- Constat : pendant l'envoi (entre « Chiffrer et envoyer » et « Lien prêt »), WebKit écrit deux fois « Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive ». Absent au simple chargement des pages (`e36.js`) et absent sous Chromium. Pas d'effet visible repéré sur les captures (`webkit-lien-pret-390.png`), mais une feuille de style est bel et bien ignorée.
- Pourquoi c'est un problème : un style (animation du scellement ou de « Lien prêt » ?) manque peut-être sur iPhone ; c'est la cible principale au téléphone.
- Proposition : (A, recommandée) retrouver l'élément `<style>` ou `style=` créé dynamiquement (bibliothèque, transition Svelte injectée en `<style>`) et le remplacer par une classe ; (B) ajouter un test e2e WebKit qui échoue sur toute violation CSP.
- Question au propriétaire : ajoute-t-on un test WebKit « aucune violation CSP » sur le parcours d'envoi (B), oui/non ?

### ENVOI-17 · PDF signé : le balai est proposé alors que le nettoyage échouera toujours
- Type : illogique
- Gravité : faible
- Où : ligne d'un PDF signé ou chiffré (`canClean`, `flows/compose.svelte.ts`)
- Constat : `signed.pdf` et `encrypted.pdf` (copies des fichiers d'essai du dépôt) portent le balai « Nettoyer ce fichier » et comptent dans « Tout nettoyer » (« Nettoyer 10 fichiers ? ») ; après le nettoyage : « 2 fichiers n'ont pas pu être nettoyés » (`e8.js`, captures `clean-apres-1440.png`, `sombre-composeur-1440.png`). Le format (`/Encrypt`, `/ByteRange`) est pourtant reconnaissable à l'ajout, comme le TIFF ou l'AVI qui, eux, sont marqués d'emblée « format non pris en charge ».
- Pourquoi c'est un problème : un geste proposé qui échoue à coup sûr, puis un avertissement d'échec ; décompte « N fichiers à nettoyer » faux.
- Proposition : (A, recommandée) détecter `protege` à l'ajout (lecture déjà faite des premiers octets ; sinon une passe rapide sur la fin du fichier) et afficher « Fichier signé ou protégé : laissé intact » sans balai ; (B) laisser le balai mais l'exclure de « Tout nettoyer ».
- Question au propriétaire : marque-t-on les PDF signés ou protégés dès l'ajout (A), oui/non ?
