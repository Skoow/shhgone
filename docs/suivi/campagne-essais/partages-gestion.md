# Constats · zone partages-gestion (ce que vit l'expéditeur après l'envoi)

Serveur d'essai : http://localhost:20170 (`lancer.sh 20170`), Chromium (Playwright), 1440 × 900 et 390 × 844, FR.
Scripts : `scripts-partages-gestion/p*.js` ; captures : `captures/partages-gestion/`.

## Couvert
- « Lien prêt » → « Partages » (lien de la page, garde de sortie), sans compte et avec compte ; liste vide ; 1, 2 et 48 partages (tri, ordre, suivi limité à 40, hauteur sur téléphone, temps de rendu).
- Onglets « En cours / Terminés », « Envoyés / Reçus » (compte), états actif, épuisé (toutes les ouvertures prises), supprimé par l'expéditeur (carte et « Lien prêt »), supprimé par le dernier destinataire, détruit par 5 mots de passe faux, échu (horloge du navigateur avancée), retrait automatique à 7 jours.
- Actions : « Vérifier le contenu » (dont partage épuisé), « Supprimer » (en ligne, hors ligne, deux onglets), « Retirer de la liste », « Retirer » d'un terminé, « Effacer l'historique ».
- Suivi en direct des ouvertures (≈ 50 ms), réseau coupé puis rétabli.
- Page de gestion ouverte par le lien de suppression seul, dans un autre navigateur (390 px) : état, ouverture d'un destinataire, suppression, rechargement.
- Sans compte : liste propre à l'onglet (nouvel onglet, `window.open`, rechargement), stockage (`sessionStorage` chiffré, clé dans `shhdrop-partages-onglet`).
- Envoi avant inscription puis inscription dans le même onglet (migration) ; envoi avec compte ; retrait puis rechargement ; déconnexion avec écritures en attente puis autre appareil.
- Deux appareils du même compte (passkey + clé de récupération) : délai d'apparition, suppression vue en direct ; deux onglets du même compte.
- Code d'accès (verrou) sur « Partages » : écran fermé, déverrouillage, requêtes pendant le verrou.
- Suppression du compte : écran, effet sur la liste et les partages.
- Cadran « Go du jour » sur la page (absent), téléphone 390 px sombre, ordinateur 1440 px, clavier, titres RTL et émojis, anglais `/en/shares`, WebKit (liste et suivi en direct), journal du serveur (aucune adresse ni secret : 2 lignes de démarrage seulement).

## Pas couvert (et pourquoi)
- Échéance réelle côté serveur (12 h minimum d'attente) : simulée par l'horloge du navigateur seulement.
- Restauration de session du navigateur après fermeture (« Reprendre là où vous en étiez ») : impossible sous Playwright ; dit par lecture de code (PG-1).
- Liste de plus de 48 partages : la preuve anti-robot passait de 7 s à près de 60 s par envoi sur cette machine chargée (relevé, zone envoi).
- Reçus en détail, « Rouvrir », textes de l'ouverture du créateur : déjà couverts par la zone ouverture (OUV-15, OUV-16, OUV-20), non répétés.
- Partages payants (prolonger, ajouter des fichiers) : offres non vendues (« Bientôt »).
- Code d'accès à 6 chiffres : l'écran de déverrouillage n'accepte que 4 chiffres (`maxlength=4`, « Code à 4 chiffres ») alors que le réglage dit « Code à 6 chiffres » ; non remonté, passage à 6 chiffres déjà connu en cours.

---

### PG-1 · Sans compte, la liste « Partages » est propre à l'ONGLET, pas au navigateur : un nouvel onglet la montre vide
- Type : illogique / texte
- Gravité : élevée
- Où : `/shares` sans compte (`storage/partages.svelte.ts` mode « onglet », `ongletBackend` sur `sessionStorage`) ; textes `shares.session` (« Cette liste s'efface quand vous fermez le navigateur. »), `shares.sub` (« Les partages envoyés depuis ce navigateur. »), « Lien prêt » (« sans compte, la liste s'efface à la fermeture du navigateur »), EN `shares.session` (« when you close the browser »)
- Constat : envoi sans compte, puis `/shares` dans le même onglet : 1 partage. Même navigateur, NOUVEL onglet tapé à la main sur `/shares` (premier onglet toujours ouvert) : « Gardez vos partages · Cette liste s'efface quand vous fermez le navigateur » et liste vide (`p2.js`, captures `04-liste-apres-clic.png`, `05-nouvel-onglet-vide.png`). Seul un onglet ouvert par `window.open` depuis le premier (copie du `sessionStorage`) la voit. Inversement, la restauration de session du navigateur (« Reprendre là où vous en étiez ») recopie le `sessionStorage` : la liste peut survivre à la « fermeture du navigateur » (lecture de code, non reproductible sous Playwright).
- Pourquoi c'est un problème : l'expéditeur qui ouvre un nouvel onglet pour suivre son envoi croit avoir perdu son partage et sa gestion ; le texte affirme un comportement différent du vrai (spec D42-73 dit bien « stockage de l'onglet » : c'est le texte qui est faux). Risque : la personne ne peut plus supprimer un partage sensible.
- Proposition : (A, recommandée) corriger les textes FR/EN : « Cette liste ne vit que dans cet onglet : elle s'efface quand vous le fermez, et un autre onglet ne la voit pas. » (sous-titre « envoyés depuis cet onglet ») ; (B) partager la liste entre onglets du même navigateur (clé IndexedDB déjà commune ; entrées dans `localStorage` effacées par un marqueur de session) — plus complexe, et contraire à l'intention « s'efface à la fermeture ».
- Question au propriétaire : corrige-t-on seulement le texte (« cet onglet ») (A), oui/non ?

### PG-2 · Avec un compte, « Retirer de la liste » et « Effacer l'historique » sont annulés par un rechargement : l'entrée revient
- Type : bug
- Gravité : élevée
- Où : `account/session.svelte.ts` `ecrirePrive({differe:true})` (retrait gardé en mémoire 2 à 12 min) et `account/sync.ts` `fusionner` (entrée du coffre absente de l'appareil → `importer`)
- Constat : compte connecté, 2 partages envoyés. « Retirer de la liste » sur « Avant connexion » → confirmation → la carte disparaît (« Envoyés (1) »). Rechargement de la page aussitôt : « Envoyés (2) », la carte « Avant connexion » est revenue (`p6.js`, `18-retirer-confirm.png`, `19-retrait-puis-rechargement.png`). Journal des écritures du coffre : aucune écriture entre le retrait et le rechargement (retrait en attente en mémoire), puis la fusion du rechargement ré-importe l'entrée depuis le coffre. Même mécanisme pour « Effacer l'historique » et pour un onglet fermé (ou un téléphone qui tue l'onglet) dans les 2 à 12 min : le retrait n'atteint jamais le coffre ni les autres appareils.
- Pourquoi c'est un problème : un geste explicite de la personne est défait sans le dire ; pour un partage qu'elle voulait faire disparaître de ses appareils (confidentialité), il réapparaît partout.
- Proposition : (A, recommandée) garder les retraits en attente sur l'appareil (liste « à retirer » dans la base `shhdrop-partages`, chiffrée comme le reste) et les appliquer à la fusion avant `importer`, puis les écrire avec la prochaine écriture différée ; (B) écrire les retraits tout de suite (un retrait ne date pas la création d'un partage, l'argument A-G2 vaut surtout pour les ajouts) ; (C) écrire les attentes à `pagehide` (`keepalive`), moins fiable.
- Question au propriétaire : un retrait de la liste est-il écrit dans le coffre tout de suite (B), plutôt que gardé en attente sur l'appareil (A) ?

### PG-3 · Un rechargement écrit aussitôt dans le coffre l'ajout d'un partage tout juste envoyé (le délai de 2 à 12 min est contourné)
- Type : confidentialité
- Gravité : faible
- Où : `account/sync.ts` `fusionner` (entrée locale absente du coffre → `ecrireTout` immédiat) ; `session.svelte.ts` `synchroniser`
- Constat : compte connecté, envoi « Avec compte » à ≈ 09:57:05, rechargement de `/shares` : `PUT /api/account/vault/private` à 09:57:14, soit quelques secondes après l'envoi (`p6.js`, journal des requêtes). Le délai aléatoire (§37.11 A-G2 : « l'heure d'écriture du coffre ne date pas le partage ») ne s'applique donc pas dès qu'on recharge ou rouvre l'application — cas fréquent sur téléphone.
- Pourquoi c'est un problème : la protection annoncée ne tient que si l'onglet reste ouvert ; le serveur peut rapprocher la création d'un partage et l'écriture du coffre d'un compte.
- Proposition : (A, recommandée) à la fusion, passer les ajouts locaux de moins de 12 min par l'écriture différée (comme les reçus `differer`) ; (B) accepter et le dire dans la spec.
- Question au propriétaire : les ajouts récents vont-ils aussi dans l'écriture différée à la fusion (A), oui/non ?

### PG-4 · Page de gestion (lien de suppression) : pas de suivi en direct, alors que « Partages » l'est
- Type : à repenser
- Gravité : faible
- Où : `routes/Manage.svelte` (`REFRESH_MS = 60_000`, `GET /api/manage/status`)
- Constat : lien de suppression ouvert dans un autre navigateur (390 px) : « Suivi du partage · Votre partage · En cours · Ouvert 0 / 1 ». Un destinataire ouvre le partage : 12 s plus tard la page dit toujours « Ouvert 0 / 1 » (`p5.js`, `12-gestion-autre-nav-390.png`, `13-gestion-apres-ouverture-390.png`), alors que « Partages » se met à jour en ≈ 50 ms (`p3.js`, `POST /api/manage/watch`). Le titre dit « Suivi du partage ».
- Pourquoi c'est un problème : deux vues du même partage, deux comportements ; la page « Suivi » est la seule vue de l'expéditeur sans compte sur un autre appareil.
- Proposition : (A, recommandée) utiliser la même surveillance `POST /api/manage/watch` (un seul partage) tant que la page est visible ; (B) garder 60 s et dire « mis à jour chaque minute ».
- Question au propriétaire : la page de gestion suit-elle les ouvertures en direct comme « Partages » (A), oui/non ?

### PG-5 · Page de gestion : un rechargement renvoie à l'accueil, sans prévenir ; trois noms pour la même page
- Type : illogique / texte
- Gravité : faible
- Où : `routes/Manage.svelte` (lien pris une fois, adresse nettoyée en `/`), titre d'onglet « Gérer un partage · Shhgone », en-tête « Suivi du partage », carte « Votre partage », bouton de « Lien prêt » « Copier le lien de suppression », texte `shares.unavailable.body` « lien de gestion »
- Constat : après l'ouverture de `…/s#m…`, l'adresse devient `http://localhost:20170/` ; un rechargement (F5, tirer pour rafraîchir sur téléphone) affiche l'accueil, sans aucune trace (`p5.js`, « MANAGE rechargé : Un lien chiffré, puis ça s'efface… »). Rien ne dit avant qu'il faudra recoller le lien. Le même objet s'appelle « lien de suppression », « lien de gestion », « Gérer un partage », « Suivi du partage ».
- Pourquoi c'est un problème : la personne croit que le partage ou la page a disparu ; vocabulaire incohérent pour un secret important.
- Proposition : (A, recommandée) une ligne discrète sur la page : « Pour revenir ici, rouvrez votre lien de suppression (il n'est pas gardé dans l'adresse). » et un seul nom partout (« lien de suppression » + page « Suivi du partage ») ; (B) garder le secret en `sessionStorage` de l'onglet pour survivre au rechargement (il y est déjà pour « Partages » sans compte).
- Question au propriétaire : garde-t-on le lien de gestion le temps de l'onglet pour survivre au rechargement (B), oui/non ?

### PG-6 · L'expéditeur ne sait jamais POURQUOI son partage a disparu (5 mots de passe faux, suppression par le destinataire, signalement)
- Type : à repenser
- Gravité : moyenne
- Où : `/shares`, carte terminée (`shares.gone` « Effacé du serveur avant son échéance. ») ; page de gestion (`manage.gone.body`) ; serveur `POST /api/manage/watch` (état `absent`)
- Constat : (1) partage protégé, un tiers tape 5 mots de passe faux : il lit « Mot de passe incorrect. Le partage a été supprimé. Demandez à l'expéditeur de vous l'envoyer à nouveau. » ; l'expéditeur voit seulement, en Terminés : « Effacé du serveur avant son échéance. » (`p4.js`, `08-dest-5-faux.png`, `09-exp-apres-5-faux.png`). (2) le destinataire de la dernière ouverture supprime le partage : même phrase, avec « Ouvert 1 / 1 » (`10-exp-apres-suppr-dest.png`, `11-termines.png`). Le suivi en direct a bien vu la disparition (moins de 3 s).
- Pourquoi c'est un problème : 5 essais faux peuvent être une tentative de deviner le mot de passe (alerte utile) ou une erreur du destinataire, qui va redemander le partage : l'expéditeur, sans la cause, ne sait pas s'il doit renvoyer, changer de canal ou s'inquiéter.
- Proposition : (A, recommandée) le serveur garde, jusqu'à l'échéance prévue, une pierre tombale anonyme indexée par `manage_v` (cause : `wrong_password` | `recipient` | `report` | `owner`), rendue seulement au détenteur de `S_gestion` ; la carte dit « Supprimé après 5 mots de passe faux » / « Supprimé par le destinataire » ; (B) seulement pour les mots de passe faux (le cas d'alerte). À revoir avec l'audit « le serveur ne voit rien » : aucune donnée nouvelle, seulement la cause déjà connue du serveur.
- Question au propriétaire : l'expéditeur doit-il voir la cause de la suppression (A), oui/non ?

### PG-7 · « Partages » garde le lien du partage mais n'offre pas « Copier le lien » : l'expéditeur qui l'a perdu n'a aucun geste prévu
- Type : à repenser
- Gravité : moyenne
- Où : `routes/Partages.svelte` (carte d'un envoi : « Vérifier le contenu », « Supprimer le partage », « Retirer de la liste ») ; `storage/partages.ts` (champ `lien` gardé depuis le 5 décembre)
- Constat : la carte d'un envoi n'a que trois actions (`p2.js`, `04-liste-apres-clic.png`). Le lien du partage est pourtant gardé (chiffré) pour « Vérifier le contenu » (`href="/s#<K_lien>"`). Cas réel : la personne a fermé « Lien prêt » sans copier (ou veut renvoyer le lien à quelqu'un d'autre) : il ne lui reste que « Vérifier le contenu » puis copier l'adresse de la barre (que la page `/s` nettoie aussitôt), ou un clic droit « Copier l'adresse du lien » sur le bouton. Sur « Lien prêt », le lien « Partages » recommandé par la page (« Retrouvez ce partage dans Partages ») déclenche lui-même « Quitter cette page ? Le lien ne sera plus jamais affiché » (`p2.js`, boîte de dialogue journalisée) — texte déjà signalé par ENVOI-7, ici c'est le geste manquant qui compte.
- Pourquoi c'est un problème : le besoin n° 1 après un envoi (« je n'ai plus le lien ») n'a pas de réponse, alors que la donnée est là ; le contournement (clic droit sur « Vérifier ») n'est pas découvrable et n'existe pas sur téléphone.
- Proposition : (A, recommandée) bouton « Copier le lien » sur la carte d'un envoi actif (pas le mot de passe, jamais gardé), avec la phrase « Sans mot de passe, quiconque a ce lien peut ouvrir le partage » ; (B) ne rien ajouter et dire sur « Lien prêt » que le lien ne se retrouve pas — mais alors ne plus le garder du tout.
- Question au propriétaire : ajoute-t-on « Copier le lien » sur les cartes « Envoyés » en cours (A), oui/non ?

### PG-8 · Suppression ratée (hors ligne) : la carte dit « État non mis à jour », jamais « le partage n'a PAS été supprimé » ; message répété sur chaque carte et resté après le retour du réseau
- Type : bug (message faux) / accessibilité
- Gravité : moyenne
- Où : `routes/Partages.svelte` `erreurTexte` (mêmes textes `shares.err.*` pour la relecture et pour la suppression) ; `storage/partages-relecture.ts` (`erreurs` effacées seulement à la réponse suivante de `watch`, jusqu'à 25 s + 5 s)
- Constat : `/shares` avec 2 partages, réseau coupé (`context.setOffline`) : après 30 s, chaque carte affiche « État non mis à jour : connexion impossible. » (`24-hors-ligne.png`), chacune dans un `role="status"` (un lecteur d'écran l'annonce autant de fois qu'il y a de cartes : 2 ici, 40 sur une longue liste). « Supprimer le partage » → « Supprimer » : la carte reste « En cours » avec le même texte « État non mis à jour… » ; aucune annonce d'échec (seule l'annonce de réussite existe) (`p9.js`, `25-suppr-hors-ligne.png`). Réseau rétabli : 8 s plus tard, les deux messages d'erreur sont toujours là (la surveillance relancée ne répond qu'après un changement ou 25 s).
- Pourquoi c'est un problème : après un geste de sécurité (supprimer un partage sensible), la personne doit savoir sans ambiguïté que rien n'a été supprimé ; « État non mis à jour » parle d'autre chose. Bruit pour les lecteurs d'écran.
- Proposition : (A, recommandée) message propre à la suppression, en `role="alert"` sur la carte : « Pas supprimé : connexion impossible. Réessayez. » (le texte existe déjà : `manage.delete.net`) ; une seule ligne d'état réseau en tête de liste au lieu d'une par carte ; relancer la surveillance à l'événement `online`.
- Question au propriétaire : remplace-t-on les messages par carte par une seule ligne d'état en haut de la liste, et un message d'échec propre à la suppression (A), oui/non ?

### PG-9 · Deux appareils du même compte : un nouvel envoi n'apparaît sur l'autre qu'après 2 à 12 min ET un rechargement
- Type : à repenser
- Gravité : moyenne
- Où : `account/session.svelte.ts` (`ecrirePrive({differe:true})`, `delai()` 120 à 720 s ; coffre relu seulement à l'ouverture de session)
- Constat : appareil A (passkey) et appareil B (même compte, clé de récupération), B sur `/shares`. A envoie « Sync un » à +23 s. B recharge toutes les 30 s : absent à +59, +94, +128, +162, +197, +231, +266, +300, +335 s ; A écrit le coffre à +355 s ; B le voit au rechargement de +369 s (`p7.js`, `p7.out`, `20-sync-B.png`). Sans recharger, B ne le verrait jamais (aucune relecture du coffre au retour sur l'onglet : `verifierAuRetour` ne lit que l'état du compte). En sens inverse, une suppression faite sur B est vue en direct par A (moins de 3 s, `21-sync-A-apres-suppr-B.png`), parce que A surveille le serveur, pas le coffre.
- Pourquoi c'est un problème : « gardé dans votre compte, sur vos appareils » laisse attendre une liste à jour ; l'expéditeur qui envoie depuis l'ordinateur et veut suivre ou supprimer depuis son téléphone dans les minutes qui suivent ne voit rien et croit à une panne. Le délai est un choix de confidentialité (A-G2), mais il n'est dit nulle part.
- Proposition : (A, recommandée) le dire : sous « Envoyés », « Un partage envoyé depuis un autre appareil apparaît ici après quelques minutes. » ; relire le coffre au retour sur l'onglet (`visibilitychange`) pour supprimer le besoin de recharger ; (B) réduire le délai pour les envois (par exemple 30 à 120 s).
- Question au propriétaire : garde-t-on le délai de 2 à 12 min et l'annonce-t-on à l'écran (A), oui/non ?

### PG-10 · Supprimer le compte ferme les salons mais laisse vivre tous les partages en cours, sans proposer de les supprimer
- Type : à repenser / confidentialité
- Gravité : moyenne
- Où : `routes/compte/Supprimer.svelte` (texte `account.delete.stays.shares`), `storage/appareil.ts` (`effacerPartages` efface la liste, ne détruit rien)
- Constat : compte avec un partage en cours → « Supprimer le compte » : « Les salons que vous avez créés : fermés pour tous leurs membres » mais « Vos partages en cours : ils s'effacent à leur échéance. La liste Partages part avec le compte … leur gestion est perdue, sauf si vous avez gardé leur lien de suppression. » ; après confirmation, `/shares` est vide (« Gardez vos partages »), les partages restent ouvrables jusqu'à leur échéance (`p10.js`, `31-suppression-compte.png`). Les liens de gestion étaient tous sur l'appareil au moment de la suppression.
- Pourquoi c'est un problème : la personne qui supprime son compte pour « tout effacer » s'attend à ce que ses partages partent ; les salons sont fermés, pas les partages (incohérence) ; une fois la liste effacée, plus rien ne permet de les supprimer.
- Proposition : (A, recommandée) une case cochée par défaut sur l'écran de suppression : « Supprimer aussi mes N partages en cours » (appels `POST /api/manage/destroy` faits avant l'effacement, avec le nombre) ; (B) au minimum, bouton « Supprimer tous mes partages en cours » sur l'écran, avant la confirmation.
- Question au propriétaire : la suppression du compte supprime-t-elle aussi les partages en cours (case cochée par défaut) (A), oui/non ?

### PG-11 · Cartes : les boutons ne disent pas de quel partage ils parlent (lecteur d'écran) ; Échap ne ferme pas la confirmation
- Type : accessibilité
- Gravité : faible
- Où : `routes/Partages.svelte` (`carte`) et `ui/InlineConfirm.svelte`
- Constat : au clavier, l'ordre est « Nouveau partage › En cours (2) › Vérifier le contenu › Supprimer le partage › Retirer de la liste › Vérifier le contenu › Supprimer le partage › … » (`p12.js`) : en navigation par boutons ou par liste de contrôles, rien ne relie « Supprimer le partage » au nom du partage (ni `aria-describedby` vers le titre, ni `aria-labelledby` sur le `li`). Ouvrir la confirmation au clavier met le focus sur « Annuler » (bien) ; Échap ne la referme pas (le focus reste sur « Annuler », la confirmation reste ouverte).
- Pourquoi c'est un problème : sur une liste de 50 partages, un utilisateur de lecteur d'écran peut supprimer le mauvais partage ; Échap est le geste attendu pour annuler.
- Proposition : (A, recommandée) `aria-describedby` des actions vers le titre de la carte (« Supprimer le partage, Clavier 🎉 ») et `aria-labelledby` du `li` vers son titre ; Échap = Annuler dans `InlineConfirm`.
- Question au propriétaire : ajoute-t-on le nom du partage au nom accessible des actions (A), oui/non ?

### PG-12 · La page reste sur « En cours (0) · Rien en cours » quand le dernier partage se termine sous les yeux de l'expéditeur
- Type : illogique
- Gravité : faible
- Où : `routes/Partages.svelte` (`onglet` jamais changé seul)
- Constat : un seul partage, page affichée ; le destinataire le supprime (ou il expire) : le suivi en direct le fait passer en « Terminés (1) », la page montre « En cours (0) · Rien en cours. » (`p4.js`, `p7.js`, `21-sync-A-apres-suppr-B.png`) ; il faut cliquer « Terminés » pour voir ce qui s'est passé et pourquoi.
- Pourquoi c'est un problème : l'événement attendu (« mon partage a été ouvert / détruit ») disparaît de la vue ; rien n'est annoncé aux lecteurs d'écran.
- Proposition : (A, recommandée) annoncer (`announce`) « « Nom » est terminé » et, si « En cours » devient vide, passer seul sur « Terminés » ; (B) ne garder qu'une liste unique triée (en cours puis terminés).
- Question au propriétaire : bascule-t-on seul sur « Terminés » quand plus rien n'est en cours (A), oui/non ?

### PG-13 · Échéance jugée sur l'horloge de l'appareil : « Terminé » sans « Supprimer » alors que le partage est encore ouvrable ; aucune cause « arrivé à échéance »
- Type : illogique
- Gravité : faible
- Où : `storage/partages.ts` `etatVu` (échu dès `now >= echeance`, sans requête), `routes/Partages.svelte` (aucune action « Supprimer » sur une carte terminée ; texte de cause seulement pour `detruit`)
- Constat : horloge du navigateur avancée de 13 h (fausse horloge Playwright), rechargement : la carte passe « Terminé le 5 déc. à 23 h 15 (il y a 54 min) », sans bouton « Supprimer », et la surveillance n'est plus faite (aucune requête `watch`) ; au même moment, un destinataire ouvre le partage normalement (« Actif ») (`p11.js`, `26-apres-echeance.png`, `27-termines-echeance.png`). La carte d'un partage échu n'a pas de ligne de cause (une carte détruite en a une).
- Pourquoi c'est un problème : cas extrême ici, mais réel avec une horloge de téléphone fausse ou changée : l'expéditeur perd le moyen de supprimer un partage encore actif. Pour un partage échu, rien ne dit « arrivé à échéance ».
- Proposition : (A, recommandée) tant que le serveur n'a pas répondu « absent », garder « Supprimer » sur une carte échue depuis moins de 1 h (grâce du serveur comprise) et la surveiller ; ligne « Arrivé à échéance. » pour `expire`.
- Question au propriétaire : garde-t-on « Supprimer » sur un partage échu tant que le serveur ne l'a pas confirmé disparu (A), oui/non ?

### PG-14 · Cadran « Go du jour » : retiré de « Partages » sans décision écrite (la spec D42-91 (3) le demande encore)
- Type : texte (documentation)
- Gravité : faible
- Où : `routes/Partages.svelte:12-14` (commentaire d'en-tête : « Page Partages (D42-91) : le petit cadran… ») et `:116` (« Plus de cadran ici (5 décembre, demande du propriétaire) ») ; spec `2026-11-03-shhdrop-design.md` D42-91 point (3) « Cadran sur la page Partages … en haut de la liste »
- Constat : `/shares` (sans compte, avec compte, 390 et 1440 px) n'affiche aucun cadran (`01-vide-sans-compte-1440.png`, `17-avec-compte-envoyes.png`) ; aucune entrée de décision ne remplace D42-91 (3), et le commentaire d'en-tête du composant dit encore le contraire.
- Pourquoi c'est un problème : spec et code divergent ; un prochain changement risque de « réparer » le cadran retiré.
- Proposition : (A, recommandée) ajouter une décision D42-1xx « cadran retiré de Partages (5 décembre) » et corriger le commentaire d'en-tête ; (B) remettre le cadran si le retrait n'était pas voulu.
- Question au propriétaire : le cadran est-il bien retiré de « Partages » pour de bon (A), oui/non ?

### PG-15 · Deux onglets avec un compte : « Supprimer » annonce « Partage supprimé. » mais ne supprime RIEN si l'entrée a été retirée de la liste dans l'autre onglet
- Type : bug (sécurité)
- Gravité : élevée
- Où : `storage/partages-relecture.ts` `detruire` (`const p = await s.get(id); if (!p) return null;` : entrée introuvable = succès, sans appel au serveur) ; `routes/Partages.svelte` `supprimer` (`announce(t("shares.destroyed"))`) ; aucune mise à jour entre onglets (la liste n'est relue qu'au chargement)
- Constat : compte connecté, partage « Deux onglets ». Onglet 1 et onglet 2 sur `/shares`. Onglet 1 : « Retirer de la liste » (onglet 2 ne change pas, 5 s plus tard la carte y est toujours). Onglet 2 : « Supprimer le partage » → « Supprimer » : la carte disparaît et l'annonce dit « Partage supprimé. ». Aucun `POST /api/manage/destroy` n'est parti : un destinataire ouvre ensuite le partage normalement (« Actif · Contenu, Deux onglets »), et l'onglet 1 rechargé le montre de nouveau « En cours » (PG-2) (`p13.js`, `34-onglet2-suppr-fantome.png`). Même effet si l'entrée a été retirée par la synchronisation (retrait fait sur un autre appareil) pendant que la page était ouverte.
- Pourquoi c'est un problème : confirmation mensongère sur le geste de sécurité principal de l'expéditeur : il croit le partage détruit, il reste ouvrable jusqu'à l'échéance.
- Proposition : (A, recommandée) `detruire` reçoit la carte affichée (lien de gestion en mémoire de la page) et appelle toujours le serveur ; l'entrée absente n'est jamais un succès ; (B) en plus, écouter les changements de la base entre onglets (`BroadcastChannel`) pour relire la liste.
- Question au propriétaire : « Supprimer » appelle-t-il toujours le serveur avec le lien de la carte affichée, même si l'entrée a disparu de la base entre-temps (A), oui/non ?

### PG-16 · Au-delà de 40 partages en cours, les PLUS RÉCENTS ne sont plus suivis : leurs ouvertures ne s'affichent jamais
- Type : bug
- Gravité : élevée
- Où : `storage/partages-relecture.ts` `boucle` (`liste().filter(envoi actif).slice(0, SUIVI_MAX)` sur une liste triée par échéance CROISSANTE ; le commentaire d'en-tête dit « 40 au plus, les plus récents ») ; `SUIVI_MAX = 40`
- Constat : 48 partages envoyés dans le même onglet (`p8.js 48`). `POST /api/manage/watch` porte 40 envois. Le dernier de la liste (« Lot 46 », échéance la plus lointaine, donc parmi les plus récents) est ouvert par un destinataire : 30 s plus tard sa carte dit toujours « Ouvert 0 / 1 · En cours » ; le premier de la liste ouvert de la même façon passe à « Ouvert 1 / 1 · Toutes les ouvertures sont utilisées » en moins de 5 s (`p8.out`, `22-liste-longue-1440.png`). Les 8 partages hors suivi restent figés (ni ouverture, ni suppression, ni disparition) tant que 40 partages plus anciens sont en cours, sans aucun signe à l'écran.
- Pourquoi c'est un problème : ce sont justement les envois qu'on vient de faire qu'on veut suivre ; l'écran affirme un état faux (« Ouvert 0 / 1 ») sans le dire. 40 partages en cours est atteignable (409 partages gratuits par jour, Plus et Pro davantage).
- Proposition : (A, recommandée) suivre par lots successifs (plusieurs surveillances de 40, ou rotation) pour que tout envoi en cours soit suivi ; (B) suivre les 40 plus RÉCENTS (trier par `creeLe` décroissant avant `slice`, comme le dit le commentaire) et marquer les autres « État non suivi en direct » ; (C) relever la limite du serveur (`surveillerMax`).
- Question au propriétaire : tous les partages en cours doivent-ils être suivis, par lots de 40 (A), oui/non ?

### PG-17 · Ordre de la liste : à échéance égale (même quart d'heure), l'ordre est aléatoire, ni chronologique ni stable entre appareils
- Type : illogique
- Gravité : moyenne
- Où : `storage/partages.ts` `trier` (actifs par `echeance` seule ; égalité → ordre de `backend.all()`, c.-à-d. l'ordre des identifiants tirés au hasard)
- Constat : 48 partages, durée par défaut, échéance arrondie au quart d'heure : ordre affiché « Lot 05, Lot 02, Lot 04, Lot 03, Lot 01, Lot 31, Lot 34, Lot 20, Lot 27, Lot 25, Lot 37, Lot 29, Lot 08, … » (`p8.out`, identique après rechargement mais sans rapport avec l'heure d'envoi). Comme presque tous les partages d'une même demi-journée ont la même échéance, la liste est en pratique dans le désordre ; le partage qu'on vient d'envoyer peut être n'importe où (ici, le dernier envoyé est 42ᵉ sur 48).
- Pourquoi c'est un problème : on ne retrouve pas « le partage d'il y a 2 minutes » ; sur un autre appareil (autres identifiants), l'ordre diffère encore.
- Proposition : (A, recommandée) départager par `creeLe` décroissant (le plus récent d'abord) ; ou trier les « En cours » par date d'envoi décroissante et afficher l'échéance ; (B) laisser l'échéance seule mais sans arrondi (échéance exacte gardée côté client).
- Question au propriétaire : à échéance égale, le partage le plus récemment envoyé passe-t-il en premier (A), oui/non ?

### PG-18 · Longue liste : ni recherche, ni regroupement, ni pagination ; 48 partages = 16 000 px sur téléphone
- Type : limite à ajouter / mobile
- Gravité : faible
- Où : `routes/Partages.svelte`
- Constat : 48 partages en cours : la page fait 15 951 px de haut à 390 px (`23-liste-longue-390.png`), chaque carte porte trois boutons pleine largeur ; aucun champ de recherche par nom, aucun regroupement par jour, aucun compteur d'ouvertures en attente. Le rendu reste rapide (≈ 650 ms après rechargement, `p8.out`).
- Pourquoi c'est un problème : retrouver un partage pour le supprimer vite devient long sur téléphone.
- Proposition : (A, recommandée) un champ « Chercher un partage » (filtre local sur le nom, aucune requête) dès 10 cartes, et des intertitres par jour d'envoi ; (B) carte compacte sur téléphone (actions dans un menu « ⋯ »).
- Question au propriétaire : ajoute-t-on une recherche locale par nom dès 10 partages (A), oui/non ?

### PG-19 · Textes de la liste : « éléments » désigne à la fois des partages et le contenu d'un partage ; « Supprimé depuis ce site » ; « En cours » sur un partage déjà entièrement ouvert
- Type : texte
- Gravité : faible
- Où : `i18n/fr.ts` `shares.history.confirm.*`, `shares.history.cleared.*`, `shares.items.*`, `shares.gone.here`, `shares.tag.on` (et EN)
- Constat : (1) la même carte dit « 1 élément · 21 octets » (contenu du partage) et « Effacer l'historique » demande « Retirer de la liste les 2 éléments terminés ? » puis annonce « 2 éléments terminés retirés de la liste. » (il s'agit de 2 partages) (`p15.js`, `35-effacer-historique-confirm.png`). (2) Un partage supprimé par l'expéditeur lui-même (carte ou « Lien prêt ») porte « Supprimé depuis ce site. » — « site » ne dit pas qui ; un partage qu'il a supprimé par son lien de suppression dans un autre onglet porte, lui, « Effacé du serveur avant son échéance. ». (3) Partage dont toutes les ouvertures sont prises : étiquette verte « En cours » + « Ouvert 1 / 1 » + « Toutes les ouvertures sont utilisées » (`06-apres-ouverture.png`).
- Pourquoi c'est un problème : ambiguïtés de lecture sur une page où l'on prend des décisions de suppression.
- Proposition : (A, recommandée) « Retirer de la liste les 2 partages terminés ? » / « 2 partages retirés de la liste. » ; « Supprimé par vous. » ; étiquette « Ouvert » (ou « Plus d'ouverture ») pour l'état `epuise`, distincte de « En cours ».
- Question au propriétaire : adopte-t-on ces trois libellés (A), oui/non ?

### PG-20 · Temps restant : l'expéditeur et le destinataire ne voient pas le même chiffre au même moment
- Type : texte (cohérence)
- Gravité : faible
- Où : `routes/Partages.svelte` (`minute()` arrondit l'échéance, puis `formatEcart`) ; écran du destinataire (compte à rebours « 12 h 07 min ») ; « Lien prêt » (« dans 12 h »)
- Constat : même partage, à quelques secondes d'intervalle : carte « Se termine le 5 déc. à 23 h 30 (dans 12 h 06) », écran d'ouverture « 12 h 07 min » (`p15.js`) ; idem `p3.js` (« dans 12 h 11 » contre « 12 h 12 min ») ; « Lien prêt » dit « (dans 12 h) » arrondi à l'heure. Trois arrondis et trois formats (« 12 h 06 », « 12 h 07 min », « 12 h »).
- Pourquoi c'est un problème : petit écart, mais l'expéditeur et le destinataire comparent souvent ce qu'ils voient (« il te reste combien ? »).
- Proposition : (A, recommandée) une seule fonction de durée restante (même arrondi : à la minute inférieure, même format « 12 h 06 min ») pour les trois écrans.
- Question au propriétaire : aligne-t-on les trois écrans sur le même arrondi et le même format (A), oui/non ?

### PG-21 · « Vérifier le contenu » met le lien secret du partage dans l'adresse (historique du navigateur et sa synchronisation), contrairement aux salons
- Type : confidentialité
- Gravité : moyenne
- Où : `routes/Partages.svelte:338` (`<a class="act principal" href={lienRecuIci(p)} data-share-check>` = `/s#<K_lien>`), même chose pour « Rouvrir » d'un reçu (`:343`) ; comparer `ouvrirSalonIci` (`confierFragment` puis `navigate`, « le secret n'entre jamais dans l'adresse … ni dans l'historique du navigateur ni dans sa synchronisation (audit du 5 décembre) »)
- Constat : « Vérifier le contenu » est un lien ordinaire : cliquer navigue vers `/s#<K_lien>` (navigation complète vers `s.html`), ce qui inscrit l'adresse secrète dans l'historique du navigateur (et, avec la synchronisation du navigateur, sur les autres appareils du compte Google/Apple) ; le survol affiche le lien complet dans la barre d'état, « Ouvrir dans un nouvel onglet » et « Copier l'adresse du lien » le donnent aussi (`p15.js`, `36-verifier-epuise.png` ; lecture de code pour l'historique). Pour un partage sans mot de passe, ce lien suffit à l'ouvrir.
- Pourquoi c'est un problème : la règle posée pour les salons le 5 décembre (« jamais le secret dans l'adresse ») n'est pas appliquée aux partages, dont le lien est tout aussi secret ; la liste chiffrée perd son intérêt si le lien finit en clair dans l'historique.
- Proposition : (A, recommandée) même mécanisme que les salons : bouton (pas `<a href>`) qui confie le fragment en mémoire / `sessionStorage` à la page `/s` puis y navigue sans fragment ; (B) au minimum, `history.replaceState` immédiat sur `/s` (ne retire pas l'entrée déjà enregistrée par certains navigateurs).
- Question au propriétaire : applique-t-on aux partages (« Vérifier le contenu », « Rouvrir ») la règle des salons « jamais le secret dans l'adresse » (A), oui/non ?
