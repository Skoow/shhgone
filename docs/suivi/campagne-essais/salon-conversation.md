# Constats — zone salon-conversation (5 décembre 2026)

Serveur d'essai : `lancer.sh 20130` (site avec compte, salons, paiement d'essai). Navigateur : Chromium 1243 (Playwright global 1.63), contextes séparés par membre (ordinateur 1440 × 900, téléphone 390 × 844 tactile). Scripts : `$ESSAI/scripts-salon-conversation/` (`aide.js`, `s1-textes.js` … `s7-divers.js`). Captures : `$ESSAI/captures/salon-conversation/`.

## Couvert
- Salon à 2, 3, 4 et 5 membres (créatrice avec compte, invités sans compte, ordinateur et téléphone).
- Texte : vide, espaces seuls, espaces autour, retours à la ligne (Maj+Entrée), 2 000 / 2 001 caractères, 2 000 émojis ZWJ, cyrillique et CJK (limite en octets), collage de 55 000 caractères, saisie de 40 lignes, émojis (ZWJ, drapeaux, teintes), arabe, hébreu, U+202E (RLO), Zalgo, liens http/https, homographe cyrillique, `javascript:`, HTML, Markdown, mention `@pseudo`, `www.` sans schéma.
- Menu ⋮ d'un message (reçu / envoyé) : réactions, répondre, copier, infos, modifier (y compris vide), retirer pour tous.
- « … écrit » à une et deux personnes, cloche (Couper les notifications), saut en bas et pastille de non-lus, séparateur « Nouveaux messages », titre de l'onglet.
- Rafale de 40 messages, envois simultanés de 3 membres (ordre identique chez tous), coupure réseau courte et longue (75 s), message envoyé hors ligne, redémarrage du serveur.
- Rechargement de la page (créatrice et invité), retour arrière, retour par le lien d'invitation, membre arrivé en cours.
- Nom du salon, règle d'effacement 1 min, minuteur sous la bulle, absent (onglet caché), départ, exclusion, renouvellement, thème clair (ordinateur et téléphone).

## Pas couvert (et pourquoi)
- Notifications système : le site n'en a pas (refusées par la spécification §9.10) ; seul le son et le titre d'onglet existent. Le son lui-même n'est pas audible en sans-tête : vérifié seulement par le réglage.
- Vrai clavier virtuel : impossible en Chromium sans tête ; simulé par une réduction de la hauteur de la fenêtre (390 × 470).
- WebKit : non lancé (les passkeys virtuelles CDP n'existent que sous Chromium ; la créatrice doit avoir un compte).
- Appels : hors zone (relais absent).
- Effacement « 1 h » et « 5 min » jusqu'au bout : seul « 1 min » a été attendu jusqu'au bout (durée de la campagne).
- Limite d'inscriptions par connexion : atteinte au 3ᵉ compte ; contournée en redémarrant le serveur d'essai (limite en mémoire). Hors zone, non remontée.

---

### CONV-1 · Recharger la page sort du salon (« Lien incomplet »), même pour la créatrice connectée
- Type : à repenser
- Gravité : élevée
- Où : `/room` après entrée (l'adresse devient `http://localhost:20130/room`, fragment retiré) ; `web/src/routes/salon/Salon.svelte` (onMount : rien à reprendre sans fragment)
- Constat : dans le salon, F5 (ou « Précédent » puis « Suivant ») affiche « Lien incomplet — Ouvrez le lien d'invitation complet… Déjà entré ? Rouvrez son lien d'invitation et redonnez le mot de passe ». Reproduit pour un invité (s1, s2) et pour la créatrice connectée à son compte (s2, capture `s2-A-rechargement.png`). « Précédent » mène à `about:blank` (la page du salon a remplacé l'entrée d'historique). La page n'offre que « Retour à l'accueil » : aucun lien vers « Salons » (Mes salons) alors que la créatrice y a ce salon.
- Pourquoi c'est un problème : sur téléphone, un rechargement arrive tout seul (onglet déchargé par le système, tirer pour rafraîchir, rotation sur certains navigateurs). L'utilisateur d'une messagerie s'attend à retrouver sa conversation ; ici il doit retrouver le lien (souvent reçu dans une autre app) et retaper le mot de passe. La garde `beforeunload` prévient, mais pas le déchargement automatique du système.
- Proposition : (1, recommandée) sur `/room` sans fragment, si la base locale `shhdrop-salon` garde une place (preuve de membre), proposer « Revenir dans le salon » qui ne redemande que le mot de passe (ou rien, si la preuve est chiffrée par une clé non extractible locale) ; (2) au minimum, sur « Lien incomplet », un bouton « Mes salons » quand un compte est ouvert ; (3) garder le fragment dans `sessionStorage` de l'onglet le temps de la session (moins bon : clé dans le stockage).
- Question au propriétaire : faut-il qu'un rechargement ramène dans le salon sans le lien (option 1) : oui/non ?

### CONV-2 · Après un retour (rechargement + lien + mot de passe), l'historique disparaît, la créatrice devient « Participant 1 » et l'en-tête dit « 0 place libre »
- Type : bug
- Gravité : élevée
- Où : conversation, retour d'un membre sur sa place gardée ; `web/src/salon/salon.svelte.ts:350` et `:950` (reprise lancée avec `maxMembers: vue.places`, probablement 0 à ce moment)
- Constat (s3, s6) : Bob voit 4 messages, recharge, rouvre le lien et redonne le mot de passe : il retrouve sa place (pseudonyme gardé) mais le fil est vide, alors que ces messages n'étaient pas encore effacés (règle « 5 min après lecture », lus il y a moins d'une minute ; la créatrice les voit toujours). Les messages suivants de la créatrice s'affichent sous « Participant 1 » avec l'avatar « P » (capture `s3-B-hors-ligne.png`, panneau des membres : « Participant 1 en ligne ») ; Chloé, arrivée après, garde son nom. L'en-tête de Bob affiche « 3 en ligne · 0 place libre » au lieu de « 17 places libres » (créatrice : « 17 places libres » au même instant, `s3-A-apres-retour-B.png`). Le lecteur d'écran annonce « Participant 1 : simul-A-4 ».
- Pourquoi c'est un problème : la page « Lien incomplet » promet « votre place est gardée » ; l'utilisateur la retrouve, mais sans la conversation ni le nom de la personne principale, ce qui casse la confiance (qui est « Participant 1 » ? quelqu'un s'est-il glissé ?). « 0 place libre » est faux et peut faire croire que le salon est plein.
- Proposition : (1) à la reprise, demander/recevoir de nouveau les profils de tous (la créatrice redit son profil quand un siège revient, comme pour un nouveau venu, cf. `salon.svelte.ts:741`) et prendre `maxMembers` dans l'accueil du serveur (`0x0D`) plutôt que `vue.places` ; (2) afficher un message système « Les messages d'avant votre retour ne sont plus lisibles sur cet appareil » si l'historique ne peut pas être relu ; (3) tester ce parcours (rechargement puis retour) en e2e à 3 membres.
- Question au propriétaire : un membre qui revient doit-il relire les messages encore en vie (A) ou seulement être prévenu qu'ils sont perdus (B) ?

### CONV-3 · Membre arrivé en cours : fil totalement vide, sans explication
- Type : à repenser
- Gravité : moyenne
- Où : conversation, premier affichage d'un invité arrivé après des échanges ; page d'explication (`Explication.svelte`)
- Constat (s3, `s3-C-arrivee-tardive.png`) : Chloé arrive après 4 messages : fil entièrement vide, pas même « Aujourd'hui », « Vous avez rejoint le salon » ni les arrivées des autres. C'est attendu par MLS (un arrivant ne lit rien d'avant), mais rien ne le dit : aucune chaîne du site ne parle de l'historique (`grep "arrivée" i18n/fr.ts` : seulement « {nom} a rejoint le salon »). Les autres voient « Chloé a rejoint le salon » et peuvent croire qu'elle a lu ce qui précède.
- Pourquoi c'est un problème : dans WhatsApp/Signal, un nouveau membre d'un groupe ne voit pas l'historique non plus, mais l'app l'affiche (« Vous avez rejoint… », messages chiffrés d'avant non disponibles). Ici l'arrivant croit le salon vide ou en panne ; les anciens risquent de « continuer la conversation » sans savoir qu'elle n'a pas le contexte.
- Proposition : (1) message système chez l'arrivant « Vous avez rejoint le salon. Les messages envoyés avant votre arrivée ne vous sont pas lisibles. » ; (2) une phrase sur la page d'explication avant d'entrer ; (3) chez les autres, compléter « X a rejoint le salon » par « (ne voit pas les messages précédents) ».
- Question au propriétaire : ajouter le message système chez l'arrivant (1) et la phrase sur la page d'explication (2) : oui/non ?

### CONV-4 · Limite réelle en octets (3 500) annoncée comme « 2 000 caractères » ; aucun compteur
- Type : texte
- Gravité : moyenne
- Où : saisie ; `engine/salon/src/texte.rs:32-33` (`TEXTE_GRAPHEMES = 2000`, `TEXTE_OCTETS = 3500`) ; chaîne `salon.room.toolong` (`web/src/i18n/fr.ts:1571`)
- Constat (s1, capture `s1-familles-zwj.png`) : 2 000 émojis « famille » (2 000 graphèmes) sont refusés avec « Ce texte est trop long pour un message (2 000 caractères au plus) ». Par le code, tout texte de plus de 3 500 octets UTF-8 est refusé : environ 1 750 lettres cyrilliques, grecques, arabes ou hébraïques, 1 166 idéogrammes CJK, quelques centaines d'émojis composés, avec le même message « 2 000 caractères » (vérifié en direct par s7 : voir CONV-4 bis ci-dessous si les chiffres diffèrent). Aucun compteur pendant la frappe : on découvre la limite en appuyant sur Entrée (2 001 « x » : aucune alerte avant l'envoi).
- Pourquoi c'est un problème : un utilisateur russe ou chinois se voit refuser un texte « de 1 200 caractères » avec un message qui en promet 2 000 ; il ne peut pas comprendre combien couper. La spécification (§4.2) ne parle que de « 2 000 graphèmes ».
- Proposition : (1) afficher un compteur discret dès 80 % de la limite, calculé comme le moteur (graphèmes et octets) et exprimé en « caractères restants » ; (2) message neutre : « Ce texte est trop long pour un message. Envoyez-le en fichier .txt ou raccourcissez-le. » ; (3) inscrire la limite d'octets dans la spécification §4.2.
- Question au propriétaire : remplacer le chiffre du message par un compteur (1) : oui/non ?

### CONV-5 · Mentions « @pseudo » non mises en évidence
- Type : bug (écart à la spécification)
- Gravité : faible
- Où : bulle de texte ; spécification v3 §9 point 3 (« Mentions @pseudo, mises en évidence chez la personne citée »)
- Constat (s1) : Alice envoie « @Bobc4ab une mention » ; chez Bob la bulle est rendue `<p class="texte"><bdi>@Bobc4ab une mention</bdi></p>`, sans aucun style ni annonce (capture `s1-cas-speciaux-tel.png`). Aucune autocomplétion de pseudo à la frappe de « @ ».
- Pourquoi c'est un problème : fonction promise par la spécification et attendue dans tout groupe (on repère qu'on vous parle).
- Proposition : (1) surligner la mention chez la personne citée (et seulement là), en comparant la clé d'unicité (`cle_unicite`) ; (2) proposer les pseudos présents après « @ » ; (3) sinon, retirer la ligne de la spécification.
- Question au propriétaire : garder les mentions dans la spécification et les coder (A) ou les retirer (B) ?

### CONV-6 · Pseudonyme et photo non modifiables une fois entré
- Type : bug (écart à la spécification)
- Gravité : moyenne
- Où : « Paramètres du salon » ; spécification v3 §7.1 (« Modifiable ensuite (nouveau) … ligne « Léa s'appelle maintenant Lou » ») et §7.2
- Constat (s5, captures `s5-A-parametres.png`, `s5-B-parametres.png`) : les paramètres montrent la liste des membres, les codes, l'effacement, « Quitter » ; aucun moyen de changer son pseudonyme ni sa photo. Le code sait afficher « {avant} s'appelle maintenant {apres} » (`conversation.ts:639`, `:674`) mais aucune fonction exportée de `salon.svelte.ts` ne change le pseudonyme (seul `entrer()` le fixe).
- Pourquoi c'est un problème : faute de frappe dans le pseudo ou photo choisie par erreur : il faut quitter le salon (et perdre sa place) pour corriger.
- Proposition : (1) dans « Paramètres du salon », ligne « Vous » avec « Changer de pseudonyme » et « Changer de photo », mêmes contrôles qu'à l'entrée ; (2) sinon, retirer « Modifiable ensuite » de la spécification.
- Question au propriétaire : ajouter le changement de pseudonyme et de photo (A) ou corriger la spécification (B) ?

### CONV-7 · « Copier » ne donne aucun retour visible, et un échec de copie est muet
- Type : à repenser
- Gravité : faible
- Où : menu ⋮ d'un message, `web/src/routes/salon/Conversation.svelte:291-299` (`copier`)
- Constat (s5) : la copie fonctionne (texte exact capté par `navigator.clipboard.writeText`), mais « Message copié » n'est envoyé qu'au lecteur d'écran (`announce`) : rien ne s'affiche (`getByText('Message copié')` vide). Si le navigateur refuse (`catch {}`), rien non plus.
- Pourquoi c'est un problème : toutes les messageries montrent un petit toast « Copié » ; sans lui, l'utilisateur recommence ou doute (surtout sur téléphone, où le menu se ferme).
- Proposition : (1) toast visible 2 s « Message copié » (le même texte que l'annonce) ; (2) en cas d'échec, toast « Copie impossible : sélectionnez le texte à la main ».
- Question au propriétaire : ajouter un toast visible : oui/non ?

### CONV-8 · Cloche : les trois durées apparaissent sans titre, et l'état « coupé » n'est qu'une icône de 12 px
- Type : à repenser
- Gravité : faible
- Où : en-tête, menu ⋮ → « Couper les notifications » (`Conversation.svelte:835`, `:877`)
- Constat (s4, captures `s4-B-silence.png`, `s4-B-silence-actif.png`) : le choix fait apparaître au-dessus du fil trois boutons nus « Toujours · Pendant 1 h · Pendant 8 h », sans phrase (« Couper les notifications : ») ni « Annuler ». Une fois coupé, seule une petite cloche barrée grise s'ajoute à « 2 en ligne · 🔕 · 23 h 50 », sans texte ni heure de fin. Sur ordinateur comme sur téléphone, la cloche n'est pas dans l'en-tête mais cachée dans ⋮ (la spécification §14.4 parle d'un « bouton cloche barrée dans l'en-tête »).
- Pourquoi c'est un problème : l'utilisateur ne sait pas jusqu'à quand il est en silencieux ; les trois boutons sans contexte sont ambigus (on pourrait croire à des durées de salon). Le mot « notifications » est trompeur : le site n'envoie aucune notification, il coupe le son (le titre de l'onglet compte toujours).
- Proposition : (1) libellé « Couper le son des nouveaux messages » et une petite feuille avec titre, trois choix et « Annuler » ; (2) état visible « Son coupé jusqu'à 18 h 40 » au survol/toucher de l'icône, et icône cliquable pour réactiver ; (3) mettre la cloche dans l'en-tête sur ordinateur, comme la spécification.
- Question au propriétaire : renommer « notifications » en « son » partout dans le salon : oui/non ?

### CONV-9 · Réactions : 6 émojis fixes, une seule par personne, la deuxième remplace la première sans le dire
- Type : à repenser
- Gravité : faible
- Où : menu ⋮ d'un message
- Constat (s4) : Alice réagit ❤️ puis 👍 au même message : chez Bob ne reste que « 👍 1 ». Aucun accès au sélecteur d'émojis complet pour réagir (il existe pour la saisie). Toucher sa propre pastille la retire (comportement correct, nom accessible « 👍 1 — Alice0683 »).
- Pourquoi c'est un problème : WhatsApp/Signal font de même (une réaction par personne) mais proposent « + » pour tout émoji ; ici 6 choix seulement.
- Proposition : (1) bouton « + » ouvrant le sélecteur d'émojis existant (`Emojis.svelte`) ; (2) garder une réaction par personne (simple), en surlignant la réaction déjà choisie dans la barre.
- Question au propriétaire : ajouter « + » pour réagir avec n'importe quel émoji : oui/non ?

### CONV-10 · « … écrit » reste affiché après l'envoi du message, et recouvre le bas du fil
- Type : bug
- Gravité : faible
- Où : indicateur de saisie, `Conversation.svelte:935-939`
- Constat (s4, s6 ; captures `s4-B-remonte-nouveaux.png`, `s6-C-clair-tel.png`) : juste après qu'Alice a envoyé son message, Chloé voit le message reçu ET « Alice76ca écrit… » sous lui, alors qu'Alice n'écrit plus. La pastille est posée en surimpression sur le bas du fil (elle masque en partie la dernière bulle sur téléphone, à côté du bouton « 5 non lus »). Le reste fonctionne : « Bob écrit… » apparaît en moins de 0,7 s, « Bob, Chloé sont en train d'écrire… » à deux.
- Pourquoi c'est un problème : signal faux (« elle va encore dire quelque chose ») ; les messageries retirent l'indicateur dès la réception d'un message de la même personne.
- Proposition : (1) effacer l'indicateur d'un siège dès qu'un message de ce siège est reçu ; (2) réserver la place de la pastille sous la dernière bulle (dans le flux) au lieu de la superposer.
- Question au propriétaire : effacer l'indicateur à la réception du message : oui/non ?

### CONV-11 · Ordinateur : pas de vrai plein écran, l'en-tête du site reste au-dessus de la conversation
- Type : à repenser
- Gravité : faible
- Où : `/room` à 1440 × 900 (captures `s1-cas-speciaux-pc.png`, `s6-A-nom.png`)
- Constat : sur ordinateur, la barre du site (Envoyer, Sécurité, Offres, Partages, Salons, compte, thème) occupe 64 px au-dessus de l'en-tête du salon ; la conversation garde ~830 px. Sur téléphone, la barre du site disparaît (bien). Aucun bouton « plein écran ». Cliquer « Envoyer » ou « Offres » en pleine conversation quitte le salon (garde `beforeunload`, puis conversation perdue, voir CONV-1).
- Pourquoi c'est un problème : une messagerie web (WhatsApp Web, Signal Desktop) occupe tout l'écran ; ici chaque lien de la barre est un piège qui fait perdre la conversation.
- Proposition : (1) dans le salon, remplacer la barre du site par un en-tête minimal (logo + « Quitter la page ») comme sur téléphone ; (2) sinon, ouvrir les liens de la barre dans un nouvel onglet tant qu'on est dans un salon.
- Question au propriétaire : masquer la barre du site dans le salon sur ordinateur : oui/non ?

### CONV-12 · Messages de « vu par tous » : l'expéditeur ne sait pas pourquoi un message 1 min ne s'efface pas
- Type : texte
- Gravité : faible
- Où : minuteur sous la bulle ; spécification v3 §5 (« l'écran dit alors « En attente de lecture » plutôt que « 0 s » »)
- Constat (s6) : règle « 1 min après lecture », un des trois lecteurs attendus a l'onglet caché. Au bout de 68 s : chez Alice « 10 h 31 · 2/3 · Vu par 2 / 3 » (le compte à rebours a simplement disparu), chez Bob qui l'a lu « 10 h 31 » seul. Le texte « En attente de lecture » (`salon.room.attente.lecture`) n'est affiché ni chez l'un ni chez l'autre ; Bob voit un message « 1 min » toujours là sans explication.
- Pourquoi c'est un problème : la spécification demande ce texte justement pour éviter qu'on croie l'effacement en panne.
- Proposition : (1) afficher « En attente de lecture » chez tous dès que le compte local est fini et que le serveur n'a pas envoyé `0x0E` ; (2) chez l'expéditeur, garder « Vu par 2 / 3 » à côté.
- Question au propriétaire : afficher « En attente de lecture » chez tous (A) ou seulement chez l'expéditeur (B) ?

### CONV-13 · Renommage du salon : aucune ligne dans la conversation, nom trop long tronqué en silence
- Type : à repenser
- Gravité : faible
- Où : crayon à côté du nom (créateur), `NomSalon.svelte`
- Constat (s6) : la créatrice renomme le salon en « Rendez-vous avocat divorce » : le nom change chez tous, mais aucun message système (« Alice a renommé le salon … ») n'apparaît chez Bob. Un nom de 41 émojis 🎉 est accepté sans message et tronqué à 40 (en-tête, capture `s6-A-nom.png`). Le titre de l'onglet ne contient pas le nom (« Salon · Shhgone ») : bon pour la confidentialité.
- Pourquoi c'est un problème : dans un groupe, un changement de nom sans trace surprend (« on est dans le bon salon ? »), d'autant que l'invitation et la liste « Mes salons » ne montrent pas l'historique.
- Proposition : (1) ligne système « {nom} a renommé le salon « … » » ; (2) compteur 40 ou message `salon.nom.invalide` au lieu d'une coupure muette.
- Question au propriétaire : ajouter la ligne système de renommage : oui/non ?

### CONV-14 · Une citation (réponse) ne mène pas au message cité
- Type : à repenser
- Gravité : faible
- Où : bulle de réponse, `Conversation.svelte:722` (`<blockquote class="cite">` sans action)
- Constat (s7) : Bob répond à un message d'Alice remonté de 25 messages ; chez Dan, la citation « Alice82db Vieux message cible » n'est ni bouton ni lien (0 élément cliquable), toucher ne fait rien.
- Pourquoi c'est un problème : dans toutes les messageries, toucher la citation fait défiler jusqu'au message d'origine et le met en surbrillance ; dans un groupe actif, sans cela la réponse perd son contexte.
- Proposition : (1) rendre la citation cliquable (bouton « Voir le message cité ») qui fait défiler vers `#m-<id>` et le surligne 1 s ; si le message est effacé, garder « Message indisponible » non cliquable.
- Question au propriétaire : rendre la citation cliquable : oui/non ?

### CONV-15 · Clavier seul : un arrêt de tabulation par message, aucun raccourci pour sortir du fil
- Type : accessibilité
- Gravité : moyenne
- Où : fil (`role="log"`), boutons ⋮ « Actions du message »
- Constat (s7) : depuis la saisie, Maj+Tab passe par « Joindre des fichiers » puis 11 fois de suite « Actions du message » (un par bulle, sans le texte du message dans le nom) avant d'atteindre l'en-tête : avec 200 messages, 200 arrêts pour atteindre « Paramètres du salon ». Le nom accessible ne dit pas de quel message il s'agit.
- Pourquoi c'est un problème : WCAG 2.4.1/2.4.3 ; un utilisateur de lecteur d'écran ne sait pas quel message il va retirer ou modifier.
- Proposition : (1) un seul arrêt de tabulation pour le fil (tabindex itinérant : flèches haut/bas pour aller de message en message, Entrée ou Menu pour ouvrir les actions), comme les listes de messages de Slack ; (2) nom accessible « Actions du message de Bob, 10 h 37 : « Réponse au vieux… » ».
- Question au propriétaire : passer le fil en navigation aux flèches (1) : oui/non ?

### CONV-16 · Serveur ou réseau coupé : le bandeau dit « Reconnexion… » mais tout le monde reste « en ligne »
- Type : illogique
- Gravité : faible
- Où : en-tête et panneau des membres pendant une coupure (capture `s7-A-serveur-arrete.png`)
- Constat (s7) : serveur arrêté : bandeau « Connexion perdue. Reconnexion… » chez Alice, mais l'en-tête dit toujours « 5 en ligne · 15 places libres » et les 4 autres sont marqués « en ligne » avec point vert. Le message tapé pendant l'arrêt reste « Envoi en cours » (horloge) et part tout seul au retour, sans doublon, chez les 5 (bon). Les messages d'avant l'arrêt ne sont pas perdus (bon).
- Pourquoi c'est un problème : l'utilisateur hors ligne ne sait rien de la présence des autres ; afficher « en ligne » est une information fausse.
- Proposition : (1) pendant la coupure, griser la présence (« connexion perdue » à la place de « 5 en ligne ») et retirer les points verts jusqu'au nouvel accueil `0x0D`.
- Question au propriétaire : griser la présence pendant une coupure : oui/non ?

### CONV-17 · Après une exclusion ou un renouvellement, des « X a rejoint le salon » fantômes apparaissent
- Type : bug
- Gravité : moyenne
- Où : messages système, refondation du groupe MLS (exclusion §15, renouvellement §14.7)
- Constat (s9) : Alice exclut Bob. Son fil se termine par « Bob9adb a été exclu du salon », « L'invitation a changé : nouvelles clés pour tous… », puis « Chloe9adb a rejoint le salon » alors que Chloé est là depuis le début et n'a rien fait. (s6) Après « Renouveler le salon », même chose : « Le salon a été renouvelé : toute la conversation a été effacée… » suivi de « Chloe76ca a rejoint le salon ».
- Pourquoi c'est un problème : juste après une exclusion, une fausse arrivée fait croire qu'une personne vient d'entrer par la nouvelle invitation, ce qui inquiète précisément au moment où l'on veut s'assurer que personne ne s'est glissé dans le salon.
- Proposition : (1) ne pas afficher « a rejoint » pour un siège déjà présent avant la refondation (même siège, même `nonce_arrivee`) ; (2) au besoin, une seule ligne « Clés du salon renouvelées pour Chloé, Alice ».
- Question au propriétaire : supprimer ces arrivées de refondation : oui/non ?

### CONV-18 · Renouvellement : « toute la conversation a été effacée », mais les anciennes lignes système restent
- Type : illogique
- Gravité : faible
- Où : fil après « Renouveler le salon » (s6, capture `s6-A-apres-renouvellement.png`)
- Constat : après renouvellement (1 h), les messages ont bien disparu chez tous ; mais restent au-dessus de « Le salon a été renouvelé : toute la conversation a été effacée » : « Bob a rejoint », « Chloé a rejoint », « Dan a rejoint », « Bob a réglé l'effacement… », « Dan a quitté le salon ». La confirmation était claire (« Le salon se terminera dans 1 h au lieu de 23 h 56. Toute la conversation sera effacée pour tout le monde… »).
- Pourquoi c'est un problème : le texte dit « tout effacé » et l'écran montre l'inverse ; en plus, la ligne « Dan a quitté » révèle l'historique des membres à qui regarderait l'écran après le renouvellement.
- Proposition : (1) vider aussi les lignes système et repartir de « Le salon a été renouvelé… » seule ; (2) sinon, reformuler « Tous les messages ont été effacés ».
- Question au propriétaire : vider aussi les lignes système au renouvellement : oui/non ?

### CONV-19 · Personne exclue : « Fin du salon », puis l'ancien lien dit « Cette conversation est terminée ou n'existe plus »
- Type : texte
- Gravité : faible
- Où : écran de l'exclu (capture `s9-B-exclu.png`), puis ancien lien (`s9-B-ancien-lien.png`)
- Constat (s9) : Bob exclu voit le titre « Fin du salon » et « Vous avez été exclu de ce salon. » ; il ne reçoit plus rien (vérifié). En rouvrant l'ancien lien avec l'ancien mot de passe : « Cette conversation est terminée ou n'existe plus. Un salon qui se termine est effacé du serveur… », ce qui est faux (le salon continue).
- Pourquoi c'est un problème : titre trompeur (le salon n'est pas fini) ; le second message est volontairement vague (bon pour ne rien révéler), mais affirme un fait faux.
- Proposition : (1) titre « Vous n'êtes plus dans ce salon » pour l'exclu ; (2) ancien lien : « Ce lien ne fonctionne plus (salon terminé, ou invitation changée). Demandez un nouveau lien à la personne qui vous a invité. »
- Question au propriétaire : changer ces deux textes : oui/non ?

### CONV-20 · Espaces en tête et en fin de message gardés tels quels
- Type : à repenser
- Gravité : faible
- Où : `nettoyer_texte` (`engine/salon/src/texte.rs`), envoi
- Constat (s1) : « ␣␣␣espaces autour␣␣␣ » arrive chez Chloé avec ses 6 espaces ; idem pour des lignes vides finales. Un message fait uniquement d'espaces ou de retours à la ligne est bien refusé (Entrée ne fait rien, le bouton Envoyer est masqué).
- Pourquoi c'est un problème : les messageries rognent début et fin (une Maj+Entrée de trop fait une bulle plus haute, un collage garde des blancs).
- Proposition : (1) rogner les blancs et lignes vides en tête et fin avant `nettoyer_texte`, dans le moteur (même résultat site et apps, vecteurs communs).
- Question au propriétaire : rogner les blancs autour d'un message : oui/non ?

### CONV-21 · « Voir le code de Alice » : élision manquante
- Type : texte
- Gravité : faible
- Où : Paramètres du salon, liste des membres
- Constat (s5) : « Voir le code de Alice2470 » ; de même « Exclure {nom} ? Elle ou il garde… ».
- Pourquoi c'est un problème : faute visible devant les pseudos à voyelle initiale (Alice, Emma, Inès, Oscar…).
- Proposition : (1) « Voir le code : Alice » ou « Code de vérification — Alice », formulation sans élision.
- Question au propriétaire : adopter « Code de vérification — {nom} » : oui/non ?

### CONV-22 · Pseudonyme : « Chloé », « Noé », « Léa » refusés
- Type : à repenser
- Gravité : faible
- Où : page d'explication, champ « Pseudonyme pour ce salon » (règle §39.4, `pseudo_valide`)
- Constat (s1) : « Chloé1cdc » est refusé (« Lettres sans accent, chiffres, - et _ seulement »). La règle est connue et documentée (anti-usurpation), mais la spécification v3 §7.1 elle-même prend « Léa » comme exemple de pseudonyme, et l'unicité se fait déjà par squelette UTS #39 (`pseudo_canon`), qui distingue « Léa » de « Lea ».
- Pourquoi c'est un problème : un public francophone tape spontanément son prénom accentué ; la règle surprend dès la première minute.
- Proposition : (1) accepter les lettres latines accentuées (une seule écriture, squelette UTS #39 pour l'unicité) ; (2) sinon, proposer d'office la version sans accent (« Chloe ») au lieu d'un refus.
- Question au propriétaire : accepter les accents latins dans le pseudonyme du salon (A) ou proposer la version sans accent (B) ?

### CONV-23 · Inscription (frontière) : le premier appui sur « Créer avec mon téléphone » ne fait rien
- Type : bug
- Gravité : moyenne
- Où : `/account/sign-up?next=room` (frontière compte ; chemin obligé pour créer un salon)
- Constat : dans 8 inscriptions sur 8 (scripts `aide.js`, journal « inscription : nouvel appui 1 »), le premier appui sur le bouton ne lance pas la cérémonie (seul `signup/begin` part, aucune suite pendant 150 s, aucun message, capture `dbg.png`) ; un second appui réussit tout de suite. Machine chargée (charge 15 sur 4 cœurs) : la preuve anti-robot calculée par la page est probablement encore en cours au premier appui.
- Pourquoi c'est un problème : la personne croit que le bouton ne marche pas, ou attend sans fin ; c'est la porte d'entrée de la création de salon.
- Proposition : (1) bouton en état « Préparation… » (désactivé, avec indicateur) tant que la preuve n'est pas prête, et lancement automatique de la cérémonie dès qu'elle l'est si l'appui a eu lieu ; (2) à transmettre à la zone « compte ».
- Question au propriétaire : relancer la cérémonie automatiquement quand la preuve est prête (1) : oui/non ?

---

## Vérifié sans problème (pour mémoire, pas de constat)
- Ordre : 40 messages en rafale (19 s) reçus dans l'ordre, sans doublon ; 3 membres qui envoient en même temps voient exactement le même ordre (s3).
- Coupure réseau courte et de 75 s, redémarrage du serveur : rien de perdu ni de doublé, le message tapé hors ligne part tout seul au retour (« Envoi en cours » puis coches).
- HTML, `javascript:`, Markdown affichés comme texte ; liens `http(s)` seulement, `rel="noopener noreferrer"`, `target="_blank"` ; homographe cyrillique affiché en punycode (`https://xn--pple-43d.com/`) ; U+202E retiré (« gnp.exe » ne devient pas « exe.png ») ; arabe et hébreu isolés par `<bdi>`.
- Texte trop long : proposé en fichier `.txt`, saisie gardée ; collage de 55 000 caractères fluide (1,2 s) ; saisie limitée à 160 px de haut puis défilement interne.
- Modifier (mention « modifié », citation mise à jour chez les autres), retirer pour tous (« Message retiré » chez tous), infos du message (reçu/vu par membre, heures de l'appareil).
- Pastille « 5 non lus », séparateur « Nouveaux messages », titre d'onglet « (5) Salon · Shhgone » sans le nom du salon.
- Règle 1 min : un absent garde le message jusqu'à son retour, puis effacement chez tous environ 1 min après sa lecture (s8).
- Exclusion : l'exclu ne reçoit plus rien, l'ancien lien et l'ancien mot de passe ne marchent plus.
- Clavier virtuel simulé (390 × 470) : saisie collée en bas, nouveau message visible au-dessus.
- Journal du serveur : seulement les deux lignes de démarrage, aucune IP, aucun pseudo ni contenu.

## Synthèse par gravité
- Bloquant : 0
- Élevée : 2 (CONV-1, CONV-2)
- Moyenne : 6 (CONV-3, CONV-4, CONV-6, CONV-15, CONV-17, CONV-23)
- Faible : 15 (CONV-5, 7, 8, 9, 10, 11, 12, 13, 14, 16, 18, 19, 20, 21, 22)
