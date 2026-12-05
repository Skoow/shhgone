# Constats · zone salon-acces (vie d'un salon hors conversation)

Testeur : agent salon-acces, 5 décembre 2026, serveur d'essai `http://localhost:20120` (binaire `$ESSAI/shhdrop`, site `$ESSAI/site`, version affichée 533c679), Chromium headless (Playwright), contextes séparés avec `X-Shh-Client-IP` distinct pour simuler des connexions différentes (le serveur croit cet en-tête venant de la boucle locale, `server/internal/api/clientip.go`).
Scripts : `$ESSAI/scripts-salon-acces/` (`lib.js`, `s1-…` à `s9-…`). Captures : `$ESSAI/captures/salon-acces/`.

## Couvert
- Création sans compte (vitrine, renvoi vers l'inscription) et avec compte (passkey virtuelle) ; durées 1, 6, 12, 24 h ; nom du salon (vide, espaces, 40/41 caractères, 40 émojis, hébreu/arabe RTL, U+202E) ; limite gratuite 1 salon ; offre Plus/Pro par accès offert inscrit en base (3 salons à la fois).
- « Salon prêt » : lien, mot de passe, QR, heure de fin, lien « Salons » ; téléphone 390 px sombre ; ordinateur 1440 px.
- Entrée par le lien : mot de passe faux (1 à 4 essais), blocage de 3 essais par connexion (et voisin de même adresse), anti-robot après 5 essais (corps de `join` vérifié), pseudo (16 cas : accents, cyrillique, émoji, RTL, longueurs 1/24/25, tirets, « Shhgone », « admin »), photo, page d'explication, français et anglais (locale `en-US`), WebKit.
- Salon rempli à 20 (créateur + 19 contextes à adresses distinctes) puis 21ᵉ ; places fantômes (mot de passe tapé sans entrer).
- Créateur qui ouvre sa propre invitation (2ᵉ onglet) ; invité en deux onglets ; rechargement ; fermeture puis retour sans compte ; retour d'un clic par « Mes salons » (avec compte) ; départ (« Quitter ») et retour ; exclusion (membre en ligne et hors ligne) et effet sur l'ancien lien.
- Réglages : places (au pas, sous l'occupation, au-dessus de 20), renommage, renouvellement (Pro), nouvelle invitation via exclusion ; destruction ; « Gérer le salon » depuis « Salons » ; « Retirer de la liste ».
- Fin à l'échéance (salon d'1 h suivi jusqu'au bout : alertes 30/15/5 min et compte à rebours, écran de fin des deux côtés, « Terminés », lien rouvert) ; salon introuvable ; liens incomplets, tronqués, trop longs, `#s` inconnu.
- Serveur redémarré proprement puis tué (`SIGKILL`) avec un salon actif : salon, places, noms et historique repris pour les onglets ouverts ; retour d'un membre hors ligne.
- Salon créé jamais ouvert (toujours vivant après 16 min) ; réseau coupé à la création.
- Accessibilité : axe WCAG 2.1 A/AA sur `/room/new`, `/room` (incomplet, introuvable), `/rooms`, mot de passe (avec erreur), explication (avec erreur) en sombre 1440, sombre 390, clair 390 : aucune violation ; ordre de tabulation de la page « terminée ».
- Confidentialité : journal du serveur vide (2 lignes de démarrage) pendant toute la campagne ; fragment retiré de la barre d'adresse ; aucun `localStorage`/`sessionStorage` ; invité sans compte : base `shhdrop-salon`, magasin `preuves` (sel, iv, paquet chiffré, `purge_apres`) ; titre d'onglet « Salon · Shhgone » sans le nom du salon.

## Non couvert
- Verrou de « Mes salons » (code en cours de passage à 6 chiffres, déjà connu) et Face ID : non essayés.
- Vraie passkey sur téléphone, Safari iOS, Firefox : seulement Chromium et WebKit de Playwright.
- Salon renouvelé en offre Plus à l'échéance d'un pass, pass révoqué pendant un salon : non essayés (pas d'outil d'administration simple pour révoquer).
- Effacement automatique d'un salon vide à 15 min (`videMax`) : non observé (le salon jamais ouvert vivait encore après 16 min ; la création compte peut-être comme une entrée) ; pas creusé.
- Réseau coupé pendant la conversation : `context.setOffline` ne coupe pas le WebSocket déjà ouvert dans Chromium, résultat non concluant (pas de constat).
- Abus en volume (quota de 5 créations par connexion, 5 salons vivants par bloc) : non poussés, pour ne pas bloquer les autres essais.

---

### SALON-ACCES-1 · Exclure un membre ferme la porte à tous les invités sans compte, qui lisent « terminée ou n'existe plus »
- Type : bug | à repenser
- Gravité : élevée
- Où : exclusion (`Membres.svelte` → `S.exclureSiege`, rotation `rotation_r`), page `/room` avec l'ancien lien ; textes `salon.invitation.confirm`, `salon.invitation.note`, `salon.termine.inconnu.*`
- Constat : `s4-vie.js`. Salon « Vie » : créatrice A (compte), Bruno (sans compte), Ess8defc3 (compte), Dora. A exclut Dora → l'invitation tourne. Bruno, toujours membre (sa place est gardée), ouvre ensuite **l'ancien lien** dans un nouvel onglet du même navigateur : « Cette conversation est terminée ou n'existe plus — Ce lien ne mène plus à aucune conversation. Un salon qui se termine est effacé du serveur… » (capture `52-B-ancien-lien.png`), alors que le salon vit et que sa place l'attend. Un invité sans compte n'a pas d'autre chemin de retour (pas de « Mes salons », la nouvelle invitation n'est montrée qu'au créateur), et un rechargement de son onglet ouvert le renvoie aussi à « Lien incomplet » (SALON-ACCES-3). Or la confirmation dit : « Les personnes déjà dans le salon ne sont pas touchées. »
- Pourquoi c'est un problème : chaque exclusion (ou « Nouveau lien d'invitation ») expulse en pratique tous les invités sans compte dès qu'ils ferment l'onglet, avec un message faux qui leur fait croire que le salon est fini. La promesse affichée au créateur est fausse.
- Proposition : (A, recommandé) garder sur l'appareil de chaque membre, dans sa preuve de membre chiffrée (`shhdrop-salon`), la correspondance « ancien `K_lien` → nouvelle invitation » reçue en direct par la rotation, et l'utiliser quand l'ancien lien est rouvert ; (B) à défaut, quand `meta` répond 404 pour un lien dont une preuve de membre existe sur l'appareil, afficher « L'invitation de ce salon a changé. Demandez le nouveau lien au créateur. » au lieu de « terminée » ; (C) corriger au minimum la confirmation : « Les invités sans compte devront recevoir le nouveau lien pour revenir. »
- Question au propriétaire : faut-il qu'un invité sans compte puisse revenir après une exclusion sans redemander le lien (A), ou suffit-il de lui dire la vérité (B + C) ?

### SALON-ACCES-2 · Trois mots de passe faux bloquent 24 h toute la connexion, voisins de réseau compris, au-delà de la vie du salon
- Type : à repenser | limite à assouplir
- Gravité : élevée
- Où : `server/internal/salon/essais.go` (`EssaisParConnexion = 3`, `BlocageEssais = 24 h`, clé = IPv4 ou /64) ; message `salon.join.err.limite.duree`
- Constat : `s2-entree.js` (même adresse pour deux contextes). Essais faux 1 et 2 : « Mot de passe incorrect. Essais restants : 2 / 1. » ; 3ᵉ : « Trop d'essais depuis cette connexion. Réessayez dans 24 h. » Le bon mot de passe est ensuite refusé de même (capture `22-bon-mdp-apres-blocage.png`), et un **autre navigateur sur la même adresse** (« voisin », bon mot de passe du premier coup) est refusé aussi (`23-voisin-bloque.png`). Le salon s'effaçait dans 23 h 45 : « Réessayez dans 24 h » veut dire « jamais » pour ce salon. Le champ et le bouton « Continuer » restent actifs (capture `21-mdp-faux-3.png`) et chaque nouvel essai recalcule Argon2 (≈ 3 à 6 s) pour rien.
- Pourquoi c'est un problème : une famille, une classe, un bureau ou un réseau mobile en CGNAT partage une IPv4 : un enfant qui se trompe trois fois (ou un mot de passe mal recopié, `l`/`I`, `0`/`O` dans `!rM?57rTE+C`) exclut tout le foyer du salon pour sa durée de vie. Le salon a déjà le seuil anti-robot à 5 essais (ALTCHA pour tous) qui protège contre la force brute répartie ; 24 h × 3 essais est bien plus strict que nécessaire contre Argon2id 64 Mio.
- Proposition : (A, recommandé) blocage progressif par connexion : 3 essais, puis 1 min, 5 min, 15 min, 1 h (comme le verrou de « Mes salons ») plafonné à la fin du salon, avec le délai réel affiché ; (B) garder 24 h mais passer à 10 essais par connexion en s'appuyant sur l'ALTCHA dès 5 ; (C) dans tous les cas, désactiver « Continuer » pendant le blocage et dire « Vous ne pourrez plus entrer dans ce salon depuis ce réseau » si le délai dépasse la fin du salon.
- Question au propriétaire : remplacer le blocage de 24 h par un blocage progressif (A) ?

### SALON-ACCES-3 · Recharger la page (invité sans compte) fait sortir du salon et affiche « Lien incomplet »
- Type : illogique | texte
- Gravité : moyenne
- Où : `/room` (`Salon.svelte`, `lireLien` retire le fragment ; garde `beforeunload`) ; texte `salon.join.empty.*`
- Constat : `s4-vie.js`, Bruno (sans compte) dans la conversation fait F5 (le navigateur prévient, on accepte) : « Lien incomplet — Ouvrez le lien d'invitation complet que l'on vous a envoyé. Déjà entré dans ce salon ? Rouvrez son lien d'invitation et redonnez le mot de passe : votre place est gardée sur ce navigateur. » (`40-B-recharge.png`). Il faut retrouver le lien dans la messagerie d'origine et retaper le mot de passe (Argon2 ≈ 5 s). Le titre « Lien incomplet » est faux : le lien était complet, c'est la page qui l'a retiré de la barre.
- Pourquoi c'est un problème : un rechargement est un geste courant (page figée, téléphone qui recharge l'onglet en arrière-plan) ; le message accuse l'utilisateur.
- Proposition : (A, recommandé) garder pour l'onglet (sessionStorage, effacé à la fermeture) l'identifiant non secret de la preuve de membre déjà rangée dans `shhdrop-salon` et proposer au rechargement « Revenir dans le salon » (mot de passe redemandé si nécessaire, mais sans retrouver le lien) ; (B) au minimum, distinguer « Vous avez rechargé la page : rouvrez le lien d'invitation… » de « Lien incomplet » (le fragment absent sur une page qui avait une session dans cet onglet).
- Question au propriétaire : accepter de garder un repère non secret pour l'onglet afin qu'un rechargement ne fasse pas sortir (A) ?

### SALON-ACCES-4 · Après toute reprise (nouvel onglet, retour, « Mes salons », redémarrage) : « 0 place libre » et noms « Participant N »
- Type : bug
- Gravité : moyenne
- Où : `web/src/salon/salon.svelte.ts:350` et `:950` (`demarrer(..., maxMembers: vue.places, ...)` alors que `vue.places` vaut 0 dans une page neuve) ; `Conversation.svelte:72` (`libres = vue.places - presents`)
- Constat : B qui revient (`s4-vie.js` : « Vie 4 en ligne · 0 place libre » alors que le créateur voit 16 places libres) ; C revenu par « Mes salons » (`51-C-retour-un-clic.png` : « 3 en ligne · 0 place libre », créateur et membres en « Participant 1 », « Participant 2 », soi-même affiché « Vous » sans pseudo) ; C revenu après redémarrage du serveur (`104-C-revenu.png`, même chose). Le bon nombre ne revient qu'au prochain `0x10` (réglage des places par le créateur).
- Pourquoi c'est un problème : chiffre faux affiché en permanence dans l'en-tête ; membres anonymisés pour celui qui revient (il ne sait plus à qui il parle ; codes de vérification à rapprocher sans nom).
- Proposition : (A, recommandé) passer `maxMembers` et `expiresInS` rendus par le serveur à la reprise (ils sont déjà dans la réponse de `join`/`meta`, spec places-durée « `meta` et `rejoindre` rendent déjà `max_members` ») au lieu de `vue.places` ; et à l'arrivée d'un membre (Welcome), que chaque membre en ligne renvoie son profil chiffré (pseudo, couleur, avatar) pour l'arrivant ; (B) tant que `vue.places` est inconnu, masquer « places libres » plutôt qu'afficher 0.
- Question au propriétaire : corriger les deux (places du serveur + renvoi des profils aux arrivants) dans le même lot ?

### SALON-ACCES-5 · Un arrivant ne connaît jamais le pseudo des membres hors ligne (« Participant 2 … Participant 18 »)
- Type : illogique
- Gravité : moyenne
- Où : conversation, liste des participants (`Membres.svelte`, `conv.nom(s)`) ; profils annoncés par message MLS à l'entrée
- Constat : `s3-plein.js`. 19 invités entrent l'un après l'autre puis ferment leur onglet ; le 20ᵉ voit : « Essc03fbd en ligne, Participant 2 vu il y a 4 min, Participant 3 …, Participant 18 » (`32-salon-20e.png`). Le créateur, présent depuis le début, voit bien « Invite1 … Invite19 ». Le pseudo n'est transmis qu'à ceux qui sont dans le groupe au moment de l'annonce ; l'arrivant ne peut pas lire les annonces d'avant (MLS).
- Pourquoi c'est un problème : dans un salon de 20, le dernier arrivé ne sait pas qui est là ; il ne peut pas vérifier les codes avec des noms ; « Participant 7 » n'a aucun sens pour lui (les numéros diffèrent d'un appareil à l'autre).
- Proposition : (A, recommandé) le membre qui fait entrer l'arrivant (Commit + Welcome) lui envoie juste après, chiffré pour la nouvelle époque, le carnet des profils connus (siège → pseudo, couleur ; avatar à la demande) ; le moteur ne fait confiance qu'au profil signé par chaque siège (garder la signature d'origine) ; (B) chaque membre renvoie son propre profil quand il voit une arrivée (marche seulement pour les membres en ligne).
- Question au propriétaire : faire relayer le carnet des profils par le membre qui fait entrer (A) ?

### SALON-ACCES-6 · Le créateur qui ouvre son salon dans un 2ᵉ onglet reçoit « votre lien de gestion a fuité : détruisez le salon »
- Type : texte | illogique
- Gravité : moyenne
- Où : fin « remplacé » pour le créateur (`salon.end.remplace.createur`, `Salon.svelte` → `fin()`) ; entrée du créateur par sa propre invitation (`gestionPour`, point 20)
- Constat : `s5-onglets.js`. Créateur dans son salon (onglet 1), il ouvre le lien d'invitation dans un onglet 2 du **même navigateur** : l'onglet 2 entre directement (sans mot de passe, bien), l'onglet 1 passe à « Fin du salon — Votre place de créateur a été reprise depuis un autre appareil. Si ce n'était pas vous, votre lien de gestion a fuité : détruisez le salon. [Reprendre la main ici] [Détruire le salon] » (`64-createur-onglet1-apres.png`). Fermer l'onglet 2 ne rend pas la main à l'onglet 1. Dans l'onglet 2, la barre dit « 0 place libre » (SALON-ACCES-4) et « Envoi dans un instant : le salon met ses clés à jour après le départ d'un participant » alors que personne n'est parti (`63-createur-propre-invitation-dedans.png`).
- Pourquoi c'est un problème : un geste banal (deux onglets) produit une alerte de sécurité qui pousse à détruire le salon ; un bouton « Détruire le salon » rouge juste à côté.
- Proposition : (A, recommandé) quand l'appareil sait que l'autre onglet est le sien (canal `BroadcastChannel` du même navigateur, sans rien envoyer au serveur), dire « Ce salon est ouvert dans un autre onglet. [Utiliser cet onglet] » sans parler de fuite ; garder le texte d'alerte pour une reprise venue d'ailleurs ; (B) au minimum, mettre « Si ce n'était pas vous (autre onglet ou autre appareil à vous) … » et ne pas mettre « Détruire » en premier.
- Question au propriétaire : distinguer « autre onglet de ce navigateur » d'« autre appareil » (A) ?

### SALON-ACCES-7 · Limite « 1 salon ouvert » (gratuit) : le bouton reste actif, 8 s de calcul avant le refus
- Type : illogique | performance | texte
- Gravité : moyenne
- Où : `/room/new` (`Nouveau.svelte`, `lancer`, texte `salon.new.err.palier`)
- Constat : `s5-onglets.js`. Compte gratuit avec un salon ouvert : le cadran dit déjà « 0 · Salons ouverts · 1 ouvert sur 1 » (`60-second-salon-avant.png`), mais « Créer le salon » reste actif ; le clic lance « Préparation des clés… » (Argon2id) puis « Vérification anti-robot… », et après ≈ 8 s : « Limite de votre offre : 1 salon ouvert à la fois, 20 places par salon. » (`61-second-salon-refus.png`, réponse `409 POST /api/rooms`). Le message parle de places (hors sujet) et ne propose ni « Mes salons » (pour fermer l'ancien) ni « Voir les offres ».
- Pourquoi c'est un problème : attente et calcul inutiles (batterie au téléphone), preuve anti-robot consommée, message peu utile.
- Proposition : (A, recommandé) quand `etatCompte()` dit 0 restant : bouton désactivé, texte « Vous avez déjà 1 salon ouvert (limite de l'offre gratuite). Détruisez-le dans Salons ou passez à Plus. » avec les deux liens ; (B) au moins vérifier la limite avant Argon2 et l'anti-robot, et retirer « 20 places par salon » du message.
- Question au propriétaire : désactiver le bouton avec les deux liens (A) ?

### SALON-ACCES-8 · Un salon « 1 h » dure 45 à 60 min ; « Salon prêt » le dit, mais le choix affiché reste « 1 h »
- Type : illogique | à repenser
- Gravité : moyenne
- Où : `server/internal/salon/manager.go` (échéance au quart d'heure inférieur, D42-63) ; `/room/new` (segments 1 h…24 h) ; `salon.ready.fin`
- Constat : créé à 09 h 58 avec « 1 h » : « Le salon s'efface à 10 h 45, dans 47 min (fin arrondie au quart d'heure inférieur : jamais plus que la durée choisie). » (`04-pret-nom-blanc.png`). Même chose à 10 h 12 → 11 h 00 (48 min). Jusqu'à 25 % de moins sur 1 h. Les partages, eux, arrondissent au quart d'heure supérieur (D42-63 le signale « à trancher » : toujours ouvert). Voir aussi SALON-ACCES-12 (renouvellement 24 h sans effet).
- Pourquoi c'est un problème : « 1 h » promis, 45 min tenues ; la phrase entre parenthèses est du jargon technique pour une personne qui veut juste savoir quand ça finit.
- Proposition : (A, recommandé) arrondir au quart d'heure **le plus proche sous la borne de l'offre** : création + durée arrondie au supérieur, sauf si cela dépasse 24 h (seul cas où l'offre interdit le dépassement), où l'on prend l'inférieur ; (B) afficher dans les segments la vraie fin (« 1 h → jusqu'à 10 h 45 ») avant de créer ; (C) remplacer la parenthèse par « (arrondi au quart d'heure) ».
- Question au propriétaire : arrondi supérieur sauf au plafond de 24 h (A) ?

### SALON-ACCES-9 · « Retirer de la liste » un salon créé le laisse compter dans la limite, sans plus aucun moyen de le fermer
- Type : bug | illogique
- Gravité : élevée
- Où : `/rooms` (bouton « Retirer de la liste », texte `shares.remove.confirm.room`) ; limite gratuite `limitesGratuit = { Salons: 1 }` (`server/internal/compte/parametres.go:31`)
- Constat : `s10-retirer.js`. Compte gratuit, salon « Retirer » ouvert (24 h). « Retirer de la liste » → « Retirer ce salon de la liste ? Il reste ouvert jusqu'à son échéance, mais vous ne pourrez plus le gérer d'ici. » → Retirer. « Salons » dit « Aucun salon », mais `/room/new` affiche « 0 · Salons ouverts · 1 ouvert sur 1 », et « Créer le salon » échoue après ≈ 8 s : « Limite de votre offre : 1 salon ouvert à la fois, 20 places par salon. » (`132-limite-apres-retrait.png`, `409 POST /api/rooms`). Le compte (`/account`) dit aussi « 1 ouvert sur 1 ». Le lien de gestion a disparu avec l'entrée : ni destruction, ni « Gérer », et le serveur n'offre la fermeture des salons du compte qu'au bannissement ou à la suppression du compte (`server/internal/compte/bannir.go`, `effacement.go`).
- Pourquoi c'est un problème : en un clic, un utilisateur gratuit se prive de salon pour jusqu'à 24 h, sans le savoir ni pouvoir revenir en arrière ; le salon continue de vivre sans « admin ».
- Proposition : (A, recommandé) pour un salon **créé** et en cours, remplacer « Retirer de la liste » par « Détruire le salon » (seul geste cohérent), garder « Retirer » pour les terminés ; (B) garder le retrait mais le confirmer par « Il continuera de compter dans vos salons ouverts jusqu'à sa fin (10 h 30) » et proposer « Détruire et retirer » ; (C) côté serveur, route `POST /api/account/rooms/close` (session récente) pour fermer les salons du compte, et bouton « Fermer mes salons ouverts » dans le compte.
- Question au propriétaire : supprimer « Retirer de la liste » pour un salon créé encore ouvert (A) ?

### SALON-ACCES-10 · Retour d'un clic par « Mes salons » : la conversation d'avant a disparu (et rien ne le dit)
- Type : à repenser
- Gravité : moyenne
- Où : `/rooms` → « Ouvrir le salon » (`reprendreParLeRetour`, `salon.svelte.ts`) ; même effet pour un invité sans compte qui rouvre le lien ou après fermeture de l'onglet
- Constat : `s9-messalons.js`. A écrit « bonjour avant » ; B (compte) quitte la page puis revient d'un clic : il retrouve sa place en 6 s, mais le fil est vide (« B voit « bonjour avant » ? 0 », `121-B-retour-un-clic.png`), le créateur s'appelle « Participant 1 ». Même chose pour C sans compte revenu après redémarrage (`s7-redemarrage.js` : A et B, restés connectés, voient tout l'historique ; C, revenu, ne voit rien). L'état MLS n'est gardé qu'en mémoire de l'onglet : un retour refait une entrée (KeyPackage, Welcome) et ne peut plus lire ce qui précède. La spec §5.2 promet « un salon ouvert reprend avec ses membres et son historique » (vrai seulement pour un onglet resté ouvert).
- Pourquoi c'est un problème : « retour d'un clic » laisse croire qu'on retrouve la discussion ; l'utilisateur pense que les messages ont été effacés ou qu'il est dans un autre salon.
- Proposition : (A, recommandé) garder l'état MLS du membre chiffré sur l'appareil (avec un compte : dans le coffre ou la base de session `shhdrop-partages` ; sans compte : dans la preuve de membre `shhdrop-salon`), pour reprendre le même groupe et rattraper l'historique comme une coupure réseau ; (B) à défaut, une ligne dans le fil : « Vous êtes revenu : les messages envoyés avant votre retour ne peuvent pas être relus sur cet appareil (chiffrement de bout en bout). »
- Question au propriétaire : faut-il garder l'état de chiffrement du salon sur l'appareil pour retrouver l'historique au retour (A) ?

### SALON-ACCES-11 · Message faux après une reprise ou dans un salon vide : « … après le départ d'un participant »
- Type : texte | bug
- Gravité : moyenne
- Où : conversation, note `salon.room.wait.short` (« Envoi dans un instant : le salon met ses clés à jour après le départ d'un participant. ») ; bandeau `salon.room.waitgroup`
- Constat : vu trois fois sans aucun départ : créateur rouvrant sa propre invitation (`63-…`), C revenu par « Mes salons » (`51-…`), invité WebKit entré quand personne n'est en ligne (`s11-webkit.js`, `141-webkit-personne-en-ligne.png` : « En attente d'un participant en ligne pour vous faire entrer. Vos messages partiront ensuite. » **et** « Envoi dans un instant : le salon met ses clés à jour après le départ d'un participant. »). Deux messages contradictoires (« dans un instant » / « quand quelqu'un sera en ligne »).
- Pourquoi c'est un problème : explication fausse ; l'invité ne comprend pas qu'il doit attendre le retour du créateur ou d'un membre.
- Proposition : (A, recommandé) n'afficher `wait.short` que si un `0x03`/`0x09` a réellement été reçu (retrait en attente) ; sinon seulement le bandeau « En attente… », complété de « Personne n'est en ligne pour l'instant : vous entrerez dès qu'un membre reviendra. » quand la présence dit 0 autre en ligne ; (B) un seul message à la fois, le plus précis.
- Question au propriétaire : ajouter la précision « personne n'est en ligne » au bandeau d'attente (A) ?

### SALON-ACCES-12 · Renouveler « 24 h » un salon de 24 h ne change pas sa fin ; la confirmation promet « 24 h au lieu de 23 h 52 » ; aucun message de réussite
- Type : illogique | texte
- Gravité : moyenne
- Où : réglages du salon, « Renouveler le salon » (`Gestion.svelte`, `salon.gestion.renouveler.confirm`) ; serveur `reglages.go` (quart d'heure inférieur)
- Constat : `s6-pro.js` (accès Pro offert). À 10 h 23, salon de 24 h (fin 10 h 15 demain, « 23 h 52 »). Durée par défaut du renouvellement : 24 h. Confirmation : « Le salon se terminera dans 24 h au lieu de 23 h 52. Toute la conversation sera effacée… » (`86-renouveler-confirm.png`). Après confirmation : « s'efface dans 23 h 52 » (même fin, arrondie au quart d'heure inférieur), conversation effacée, ligne « Le salon a été renouvelé… » puis « Blaise a rejoint le salon » (Blaise était déjà là) ; aucun message « Salon renouvelé » dans les réglages (`message = erreur(null)` vaut ""), seul l'ancien « Nom du salon changé pour tous les membres. » reste affiché.
- Pourquoi c'est un problème : on efface toute la conversation de tout le monde pour zéro minute de gagnée, avec une promesse chiffrée fausse ; un renouvellement compte comme une création (quota, anti-robot).
- Proposition : (A, recommandé) calculer la nouvelle fin comme le serveur (quart d'heure inférieur) et l'écrire en heure : « Le salon se terminera à 10 h 15 demain (comme maintenant) » ; désactiver « Renouveler » si la nouvelle fin n'est pas plus tard que l'actuelle, sauf intention explicite « Effacer la conversation » ; (B) afficher « Salon renouvelé jusqu'à … » après succès ; remplacer « a rejoint » par rien (ou « est toujours là ») pour les membres réajoutés au nouveau groupe.
- Question au propriétaire : séparer « Effacer la conversation » et « Prolonger » (renouveler seulement si la fin recule) ?

### SALON-ACCES-13 · « Mes salons » : un salon nommé à la création s'appelle « Salon » tant que le créateur n'y est pas entré
- Type : bug
- Gravité : faible
- Où : `/rooms` (cartes `data-share-card`), nom gardé seulement dans le groupe MLS (`creer_avec_nom` à l'entrée du créateur)
- Constat : `s6-pro.js`. Trois salons créés « Un », « Deux », « שלום عالم RTL » ; seul le dernier a été ouvert. « Salons » : « Salon · En cours … », « Salon · En cours … », « Nouveau nom · En cours » (`89-pro-mes-salons.png`). Les deux premiers sont indiscernables (seule l'heure de fin diffère).
- Pourquoi c'est un problème : le créateur ne sait plus quel lien envoyer à qui ; le nom tapé est perdu s'il n'entre pas.
- Proposition : (A, recommandé) ranger le nom tapé à la création dans l'entrée chiffrée du coffre (champ `nom`, déjà prévu pour `rejoint`) dès « Salon prêt » ; (B) à défaut, afficher « Salon sans nom · créé à 10 h 19 ».
- Question au propriétaire : garder le nom de création dans l'entrée de « Mes salons » (A) ?

### SALON-ACCES-14 · « Gérer le salon » (depuis « Salons ») mène à une impasse : « ouvrez le lien d'invitation et tapez le mot de passe »
- Type : à repenser | texte
- Gravité : moyenne
- Où : `/rooms` → « Gérer le salon » → page « Lien de gestion » (`salon.gestionseule.*`)
- Constat : `s10-retirer.js`. Le créateur clique « Gérer le salon » : « Lien de gestion — Personnes dans le salon : 1. Le salon s'efface dans 23 h 52. Ce lien seul ne fait entrer personne. Pour entrer avec vos droits de créateur, ouvrez maintenant le lien d'invitation dans cet onglet et tapez le mot de passe. [Détruire le salon] » (`131-gerer-depuis-rooms.png`). Or le mot de passe n'est gardé nulle part (règle D42-30), et « Ouvrir le salon », juste à côté, fait entrer sans mot de passe. Les réglages (places, renouvellement, nouvelle invitation, exclusion) ne sont pas accessibles de là.
- Pourquoi c'est un problème : deux boutons pour le même salon, dont un qui demande un mot de passe que l'utilisateur n'a probablement plus ; la consigne « ouvrez le lien d'invitation dans cet onglet » est technique.
- Proposition : (A, recommandé) sur la carte d'un salon créé, un seul bouton « Ouvrir le salon » (entrée créateur) et, dans un menu, « Détruire le salon » ; supprimer « Gérer le salon » ; (B) garder la page mais remplacer le texte par un bouton « Entrer comme créateur » qui fait le même retour d'un clic.
- Question au propriétaire : retirer « Gérer le salon » des cartes au profit d'« Ouvrir » + « Détruire » (A) ?

### SALON-ACCES-15 · Pseudonyme « Shhgone », « admin », « Createur » acceptés dans un salon
- Type : limite à ajouter | confidentialité
- Gravité : moyenne
- Où : page « Un salon qui s'efface », règle du pseudonyme (moteur `verifierPseudo`, spec §39.4) ; liste des participants (« · créateur » accolé au nom)
- Constat : `s8-mobile-en.js` : « Shhgone », « admin », « Esstest » acceptés (seuls la forme, la longueur et l'unicité sont vérifiées). Un invité peut donc s'appeler « Shhgone » et écrire « Shhgone : votre salon va fermer, recopiez le mot de passe ici… », ou « Createur ».
- Pourquoi c'est un problème : hameçonnage dans un salon chiffré où le service ne peut pas modérer ; confusion avec les lignes système et le rôle « créateur ».
- Proposition : (A, recommandé) liste courte de noms réservés, comparés après la même canonisation que l'unicité (casse, sosies) : `shhgone`, `shhdrop`, `admin`, `administrateur`, `moderateur`, `support`, `createur`, `creator`, `systeme`, `system`, `participant\d+` ; même liste pour les pseudos de compte ; (B) afficher un badge non imitable pour les lignes système et le créateur (déjà en partie) et ne rien réserver.
- Question au propriétaire : réserver ces noms (A) ?

### SALON-ACCES-16 · Nom du salon : « ne doit pas être vide » pour un nom trop long ; champ limité à 80 au lieu de 40 ; nom fait d'espaces accepté sans rien dire à la création
- Type : texte
- Gravité : faible
- Où : `/room/new` (`Nouveau.svelte`, `TextField maxlength={80}`), renommage (`NomSalon.svelte:53`, `maxlength="80"`) ; textes `salon.new.err.nom`, `salon.nom.invalide`
- Constat : `s1-creation.js` / `s6-pro.js`. 41 « é » ou 41 « x » : « Le nom ne doit pas être vide, et 40 caractères au plus. » (le nom n'est pas vide) ; le champ laisse taper 80 caractères. « 40 🎉 » accepté (40 points de code, le compteur n'est pas montré). À la création, un nom de 3 espaces est accepté en silence (salon sans nom), alors qu'au renommage il est refusé (« ne doit pas être vide »). Le caractère de contrôle bidi U+202E est bien retiré.
- Pourquoi c'est un problème : message qui ne correspond pas à l'erreur ; deux règles différentes pour le même nom.
- Proposition : (A, recommandé) `maxlength` à 40 points de code (compteur « 12/40 » sous le champ) et deux messages : « 40 caractères au plus. » / « Le nom ne peut pas être fait que d'espaces. » ; au renommage, un nom vide = « retirer le nom » ; (B) garder 80 mais message « 40 caractères au plus (41 tapés) ».
- Question au propriétaire : compteur et `maxlength` à 40 (A) ?

### SALON-ACCES-17 · Taper le mot de passe suffit à prendre une place pour toute la vie du salon, sans jamais entrer (« places fantômes »)
- Type : bug | limite à ajouter
- Gravité : élevée
- Où : entrée (`POST /api/rooms/join` dès le bon mot de passe, avant la page « Un salon qui s'efface ») ; liste des participants ; réglage des places
- Constat : `s16-fantome.js`. Trois invités tapent le bon mot de passe, arrivent sur « Un salon qui s'efface » (choix du pseudo) et **ferment l'onglet sans cliquer « Entrer dans le salon »**. Le créateur voit « 16 places libres », « Participant 2 vu à l'instant », « Participant 3 … », « Participant 4 hors ligne », et « Participant 2 a rejoint le salon » dans le fil (`180-fantomes.png`). Ces places restent prises (le jeton n'est jamais rendu) ; le créateur ne peut plus descendre les places (« Impossible : plus de personnes occupent déjà le salon. », `181-fantomes-places.png`) et doit exclure chaque fantôme, ce qui fait tourner l'invitation pour tout le monde (SALON-ACCES-1). Les fantômes ont même été ajoutés au groupe MLS (le créateur les a fait entrer) avant d'avoir consenti ni choisi de pseudo. Qui connaît le mot de passe peut ainsi remplir un salon de 20 en 19 ouvertures, sans laisser de nom.
- Pourquoi c'est un problème : salon « complet » sans personne dedans ; noms anonymes ; un curieux qui ouvre le lien pour voir occupe une place ; abus facile.
- Proposition : (A, recommandé) ne prendre la place (`join`) qu'au clic « Entrer dans le salon » : la page « Un salon qui s'efface » ne demande que `meta` et la preuve du mot de passe ; (B) sinon, rendre automatiquement une place dont le jeton n'a jamais ouvert de WebSocket au bout de 10 min (« jamais connecté » est déjà suivi par le serveur) ; (C) n'ajouter au groupe MLS qu'un siège qui a annoncé son profil.
- Question au propriétaire : ne prendre la place qu'au clic « Entrer » (A) ?

### SALON-ACCES-18 · Réglage des places : le bouton « − » descend jusqu'à 2 quel que soit le nombre de présents, puis refus vague
- Type : illogique | texte
- Gravité : faible
- Où : `Gestion.svelte` (`Stepper min={PLACES_MIN}`, valeur initiale `vue.places` lue une seule fois) ; texte `salon.gestion.err.occupied`
- Constat : `s16-fantome.js` : 4 sièges occupés, « − » jusqu'à 2, « Enregistrer les places » → « Impossible : plus de personnes occupent déjà le salon. » Le stepper affiche aussi la valeur deux fois (« 3 » puis « 3 places », `85-places.png`). « Enregistrer les places » sans changement dit quand même « Places enregistrées. » (`s4-vie.js`). Les messages restent affichés indéfiniment sous la section, mêlés au « Nom du salon changé… » d'une autre action.
- Pourquoi c'est un problème : on laisse choisir une valeur impossible, puis l'erreur ne dit pas le minimum.
- Proposition : (A, recommandé) `min` = sièges occupés (plus le siège 0 s'il est vide), comme le serveur, et texte sous le stepper « Au moins 4 : 4 personnes ont une place. » ; bouton « Enregistrer » désactivé tant que la valeur n'a pas changé ; (B) message d'erreur avec le minimum : « Au moins 4 places : 4 personnes en ont déjà une. »
- Question au propriétaire : borner le « − » au nombre de places occupées (A) ?

### SALON-ACCES-19 · « Conseil : ouvrez ce lien dans une fenêtre de navigation privée » contredit la place gardée et « Mes salons »
- Type : texte | à repenser
- Gravité : moyenne
- Où : page « Salon de discussion » (mot de passe), `salon.join.private`
- Constat : affiché à tout invité, avec ou sans compte (`20-join.png`, `115-tel-en-join.png`). Or la place n'est gardée « sur ce navigateur » que par la base `shhdrop-salon` (vue dans `s8-mobile-en.js` : magasin `preuves`), effacée à la fermeture d'une fenêtre privée ; et un invité avec compte perd « Mes salons » et le retour d'un clic en fenêtre privée (session absente). Le texte « Déjà entré dans ce salon ? … votre place est gardée sur ce navigateur » (`salon.join.empty.body2`) suppose l'inverse.
- Pourquoi c'est un problème : le conseil, suivi, fait perdre la place au premier onglet fermé (et l'invité ne peut plus revenir si l'invitation a changé, SALON-ACCES-1) ; deux consignes contradictoires.
- Proposition : (A, recommandé) remplacer par « Sur un appareil partagé, ouvrez ce lien en navigation privée ; sinon, ce navigateur garde votre place pour revenir. » ; (B) ne l'afficher qu'aux invités non connectés.
- Question au propriétaire : reformuler le conseil (A) ?

### SALON-ACCES-20 · Invité délogé par son propre 2ᵉ onglet : aucun moyen de reprendre dans le 1ᵉʳ
- Type : illogique
- Gravité : faible
- Où : fin « remplacé » d'un invité (`salon.end.remplace`, `Salon.svelte`)
- Constat : `s5-onglets.js`. Berthe (sans compte) ouvre le lien dans un 2ᵉ onglet et redonne le mot de passe : l'onglet 2 entre (sans repasser par le pseudo, bien) ; l'onglet 1 affiche « Fin du salon — Votre place a été reprise depuis un autre appareil ou un autre onglet. [Créer un salon] [Retour à l'accueil] » (`66-B-onglet1.png`). Après fermeture de l'onglet 2, l'onglet 1 reste mort ; seul le créateur a « Reprendre la main ici ». « Fin du salon » est faux : le salon continue.
- Pourquoi c'est un problème : il faut retrouver le lien et retaper le mot de passe ; titre trompeur.
- Proposition : (A, recommandé) titre « Ouvert ailleurs » et bouton « Revenir ici » pour tout membre (la preuve de membre est sur l'appareil) ; (B) au minimum retirer « Fin du salon » et « Créer un salon » de cet écran.
- Question au propriétaire : donner « Revenir ici » aux invités (A) ?

### SALON-ACCES-21 · Tant que le créateur n'est pas entré, personne ne peut entrer ; « Salon prêt » ne le dit pas
- Type : texte | à repenser
- Gravité : moyenne
- Où : « Salon prêt » (`Pret.svelte`), page « Un salon qui s'efface » (`salon.intro.wait`)
- Constat : `s12-vide.js` sur le salon « Un » (créé, jamais ouvert par son créateur) : l'invité tape le bon mot de passe, arrive sur « Un salon qui s'efface » avec « En attente d'un participant en ligne pour vous faire entrer… », nom affiché « Salon », et attend sans fin : le groupe chiffré n'est fondé qu'à la première entrée du créateur. « Salon prêt » présente « Entrer dans le salon » comme facultatif et dit « Le salon est prêt » ; rien n'indique qu'il faut entrer (et rester en ligne) pour que les invités puissent entrer. Le texte d'attente ne dit pas qui attendre.
- Pourquoi c'est un problème : cas typique : on crée, on envoie le lien par e-mail, on ferme ; les invités arrivent et restent bloqués sans explication.
- Proposition : (A, recommandé) sur « Salon prêt » : « Entrez dans le salon maintenant : vos invités ne pourront y entrer qu'une fois que vous l'aurez ouvert, puis dès qu'un membre est en ligne. » ; côté invité : « Le créateur n'a pas encore ouvert ce salon. Vous entrerez dès qu'il ou elle le fera. » quand aucun siège n'est jamais entré (le serveur sait « jamais connecté ») ; (B) fonder le groupe dès la création (le créateur est déjà dans la page, la clé de rôle aussi), pour que le premier invité puisse être ajouté dès que le créateur revient.
- Question au propriétaire : ajouter les deux textes (A) ?

### SALON-ACCES-22 · « Salon prêt » sur téléphone : pas de bouton « Partager » (feuille de partage du système)
- Type : mobile
- Gravité : faible
- Où : `web/src/routes/salon/Pret.svelte` (aucun import de `canShareLink`/`shareText`, contrairement à `routes/Ready.svelte:35`, 144, 375 pour les partages)
- Constat : lecture de code et capture `112-tel-sombre-pret.png` (390 px) : « Copier » pour le lien et le mot de passe, QR code, mais pas de « Partager ». « Lien prêt » des partages, lui, l'a.
- Pourquoi c'est un problème : au téléphone, envoyer le lien par une messagerie passe naturellement par la feuille de partage ; incohérence avec les partages.
- Proposition : (A, recommandé) bouton « Partager le lien » (lien seul, jamais le mot de passe dans le même envoi), comme `Ready.svelte` ; (B) rien, garder « Copier ».
- Question au propriétaire : ajouter « Partager le lien » (A) ?

### SALON-ACCES-23 · Heure de fin sans « demain » : « Le salon s'efface à 9 h 45 » dit à 9 h 59
- Type : texte
- Gravité : faible
- Où : « Salon prêt » (`salon.ready.fin`), « Un salon qui s'efface » (`salon.intro.l2`)
- Constat : `s2-entree.js`, salon de 24 h créé à 9 h 59 : « Le salon s'efface à 9 h 45, dans 23 h 46 » et « Tout s'efface à 9 h 45 au plus tard (dans 23 h 46) ». Lu vite, « 9 h 45 » est déjà passé. « Mes salons » dit bien « Se termine le 6 déc. à 10 h 00 ».
- Pourquoi c'est un problème : ambiguïté sur un point clé (quand tout disparaît).
- Proposition : (A, recommandé) « demain à 9 h 45 » quand la fin tombe le lendemain (même fonction que « Mes salons ») ; (B) date complète toujours.
- Question au propriétaire : ajouter « demain » (A) ?

### SALON-ACCES-24 · Salon complet : on ne le sait qu'après avoir tapé le mot de passe (et attendu Argon2)
- Type : illogique
- Gravité : faible
- Où : page « Salon de discussion » (`meta` puis `join` 409 `full`)
- Constat : `s3-plein.js`. 21ᵉ personne : la page d'arrivée ne dit rien (« Il s'efface dans 5 h 53. Mot de passe du salon »), puis après le mot de passe : « Ce salon est complet. » ; le champ et « Continuer » restent actifs.
- Pourquoi c'est un problème : attente et saisie inutiles ; dans un salon de 20, le cas est fréquent.
- Proposition : (A, recommandé) faire rendre par `meta` un booléen « complet » (le serveur connaît déjà `max_members` et les sièges ; information de même niveau que la durée restante) et l'afficher dès l'arrivée, champ désactivé ; (B) au moins désactiver « Continuer » après « complet » et proposer « Réessayer plus tard ».
- Question au propriétaire : annoncer « complet » dès l'ouverture du lien (A) ?

### SALON-ACCES-25 · Après 5 essais faux, l'entrée de tous prend ≈ 10 s sans que l'écran dise pourquoi
- Type : performance | texte
- Gravité : faible
- Où : page « Salon de discussion », bouton « Continuer » (preuve ALTCHA de `essais.go`, `SeuilSalon = 5`)
- Constat : `s3-plein.js` et `s11-webkit.js` : après 5 essais faux (deux connexions), un invité de bonne foi : 1ʳᵉ requête `join` sans preuve → 403, puis calcul ALTCHA, 2ᵉ requête avec `altcha,hp,shown_at` (vu dans le corps) ; ≈ 10 s au total, seul un rond tourne dans « Continuer » (`30-continuer-en-cours.png`), alors que la création affiche « Vérification anti-robot en cours… ». La console montre une erreur 403 à chaque entrée.
- Pourquoi c'est un problème : attente doublée sans explication ; erreur dans la console qui inquiète les curieux.
- Proposition : (A, recommandé) libellé du bouton par étape comme à la création (« Vérification du mot de passe… », « Vérification anti-robot… ») ; faire rendre par `meta` le besoin de preuve pour éviter la requête refusée ; (B) libellé seulement.
- Question au propriétaire : afficher les étapes (A) ?

### SALON-ACCES-26 · Accords : « Dora a été exclu » ; « 0 place libre »
- Type : texte
- Gravité : faible
- Où : `salon.exclure.fait`, `salon.room.sys.exclusion` (« {nom} a été exclu du salon »)
- Constat : `s4-vie.js` : « Dora a été exclu. La nouvelle invitation est dans les réglages, plus bas. » alors que la confirmation dit « Elle ou il garde… ». Le pseudo ne dit pas le genre.
- Pourquoi c'est un problème : accord masculin imposé, incohérent avec la confirmation épicène.
- Proposition : (A, recommandé) tournure neutre : « Dora ne fait plus partie du salon. » / « Exclusion de Dora : faite. » ; (B) « exclu·e ».
- Question au propriétaire : tournure neutre (A) ?

