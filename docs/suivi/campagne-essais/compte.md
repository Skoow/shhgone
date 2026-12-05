# Constats — zone `compte` (essais exploratoires du 5 décembre 2026)

Serveur d'essai `http://localhost:20150` (lanceur commun, journal `serveur-20150.log`), Chromium (Playwright 1.63 global, le 1.65 du dépôt n'a pas son navigateur ici) avec authentificateur WebAuthn virtuel (CDP, avec et sans PRF), plusieurs contextes pour simuler plusieurs appareils, et l'en-tête `X-Shh-Client-IP` (cru depuis la boucle locale, `server/internal/api/clientip.go`) pour simuler plusieurs connexions. Scripts : `$ESSAI/scripts-compte/01-…19-*.js`, captures : `$ESSAI/captures/compte/`. Chemins relatifs à `$ESSAI = /tmp/claude-0/-home-user-shhgone/1f397355-dcac-56a6-b8bd-0223cbbbda02/scratchpad/essai`.

## Couvert
- Inscription : 55 pseudos essayés (longueurs 1/2/24/25, majuscules, accents, cyrillique, chiffres arabes, émoji, espaces, `.`, `'`, `<script>`, séparateurs mal placés, invisibles U+200B et U+202E, réservés du moteur, interdits du serveur, sosies `adm1n`/`admln`), pseudo pris (autre casse, avec tiret), course entre deux appareils sur le même pseudo, limite de 3 comptes par jour et par connexion (atteinte pour de vrai), clic avant la preuve anti-robot.
- Clé de récupération : copier, télécharger (contenu du fichier lu), « Je l'ai notée » bloqué avant copie, mauvais groupe, groupe d'un autre numéro, « Revoir la clé », groupe en minuscules avec espaces, saisie de la clé sous 7 formes (O/I pour 0/1, points, tirets longs, texte du fichier collé, 26 et 28 caractères, contrôle faux), « Vérifier ma clé » (vide, faux, juste), nouvelle clé abandonnée en route.
- Connexion : même appareil, « autre appareil » (passkey copiée dans un 2ᵉ contexte : la sortie PRF diffère, repli par la clé), retour à la page d'avant (/rooms, /shares, /pricing, /room/new), déjà connecté sur `/account/sign-in`, `/account/sign-up`, `/account/recovery`, `?next=room`, vérification de l'utilisateur refusée, aucune passkey, `/login`.
- Paramètres : une section à la fois (5 onglets), pseudo (changement puis 2ᵉ changement), photo (PNG 64 px, faux PNG, PNG 6000×6000), Mes capacités, Votre offre, Code d'accès (vu seulement).
- Appareils : liste, « Déconnecter » un appareil, « Déconnecter tous les autres appareils », effet sur l'appareil déconnecté (au rechargement et en pleine saisie).
- Passkeys : renommer (vide, 200 caractères, émoji + RTL, HTML), ajouter (même authentificateur : refus ; 2ᵉ authentificateur : ajoutée), retirer (confirmation), dernière passkey (bouton désactivé), reconnexion après retrait.
- Récupération par la clé sur un nouvel appareil, « Plus tard » sans créer de passkey.
- « Se déconnecter » (ordinateur et barre du bas du téléphone) : IndexedDB, localStorage, sessionStorage, caches, cookies inspectés avant et après.
- Suppression du compte (avec un salon ouvert) : écran, fin, stockage restant, passkey restante dans l'authentificateur, pseudo libéré.
- Synchronisation entre deux appareils (Mes salons ; Partages par le même mécanisme, lu dans le code), conflit de deux onglets qui écrivent le coffre du profil en même temps (photo + thème), coffre privé qui revient en arrière (ancien blob servi par interception), session fermée ailleurs, compte banni (`shhdrop admin bannir -` puis passkey, clé de récupération, pseudo, autre appareil), limites anti-abus (3 comptes par jour réellement atteints).
- Téléphone 390 px en thème sombre (inscription, clé, Compte et ses onglets : aucun défilement horizontal), anglais (navigateur en-US), clavier seul sur la connexion, WebKit (page d'inscription).
- Confidentialité côté serveur : journal (2 lignes, rien de personnel), dossier de données parcouru pour un pseudo et des adresses IP simulées : rien trouvé.

## Pas couvert (et pourquoi)
- Vrai QR / hybride CTAP, vrais iPhone, Mac, Android, gestionnaires synchronisés : impossible avec l'authentificateur virtuel.
- Limites par /48, plafond global de 500 comptes par jour, 20 échecs de connexion par heure, 10 récupérations par heure : la vérification locale du caractère de contrôle de la clé bloque la plupart des essais avant le serveur, et atteindre les plafonds /48 demandait des dizaines d'inscriptions avec preuve anti-robot (machine partagée). Seule la limite de 3 comptes par jour et par connexion a été vraiment atteinte.
- Rappel des 6 mois sur l'accueil (déjà couvert par `compte.spec.ts`), expiration naturelle d'une session (durée serveur non raccourcissable sans relancer) : la session « fermée ailleurs » a servi de substitut.
- WebKit avec passkey : pas d'authentificateur virtuel ; la page dit « Ce navigateur ne gère pas les passkeys ».
- Offres payantes attachées au compte (paiement « Bientôt » ici).

---

### COMPTE-1 · Un coffre privé plus ancien est accepté sans rien dire et efface « Mes salons »
- Type : bug (sécurité, intégrité)
- Gravité : élevée
- Où : réouverture d'une session gardée, `web/src/account/session.svelte.ts` (`restaurerSession` → `ouvrirSession` avec `relire: s.genPrive`, l. 1282) et `web/src/account/vaults.ts` (`voir`, l. 252) ; règle D42-43 des règles du projet (« les plus grands numéros de version vus des coffres, pour refuser un retour en arrière »).
- Constat : script `12-conflits-rollback.js`. Compte créé, salon créé, page rechargée (le coffre privé passe à `gen 2`, PUT 200 dans la trace), puis le navigateur reçoit pour `GET /api/account/vault/private` l'ancien corps (`gen 1`, capturé à la première ouverture) et la page `/account` est rouverte. Sur 4 essais, **3 fois** le compte s'ouvre normalement, sans aucun message, et « Salons » affiche « Aucun salon » : l'entrée du salon (avec son mot de passe de gestion, `k_maitre`) a été retirée de l'appareil par la fusion. 1 fois sur 4 seulement, le retour en arrière est vu (« Vos données chiffrées ne s'ouvrent pas sur cet appareil. Reconnectez-vous. », capture `coffre-retour-arriere.png`).
- Pourquoi c'est un problème : la règle D42-43 promet le refus d'un retour en arrière ; ici un serveur compromis, ou restauré depuis une sauvegarde, fait disparaître des salons (et leur gestion) de l'appareil sans que la personne le sache. Le résultat dépend en plus de l'ordre des événements (non déterministe).
- Proposition : 1) comparer le `gen` relu à `max(gens vus, gen de la session gardée)` à chaque lecture (`relire` comme connexion), lu dans la base `gens` et pas seulement dans l'enregistrement de session ; 2) écrire `gens` dans la même transaction IndexedDB que la session, et avant toute fusion ; 3) ajouter un test e2e « ancien blob servi au rechargement » (interception de route, comme ce script).
- Question au propriétaire : faut-il bloquer la réouverture (A) ou ouvrir en lecture seule avec un avertissement (B) quand un coffre recule ?

### COMPTE-2 · Retour en arrière détecté : message faux et état incohérent
- Type : texte / illogique
- Gravité : moyenne
- Où : `/account` après détection (`account.erreur = "coffre_illisible"`, `session.svelte.ts` l. 1287) ; captures `coffre-retour-arriere.png`, `coffre-retour-arriere-reconnexion.png`.
- Constat : quand le recul est vu, la page dit « Vos données chiffrées ne s'ouvrent pas sur cet appareil. Reconnectez-vous. », alors que l'en-tête affiche toujours « Mon compte » et que « Salons » liste encore le salon (cache local). Un nouvel accès à `/account/sign-in` renvoie à l'accueil (session gardée rouverte).
- Pourquoi c'est un problème : la cause réelle (le serveur a rendu une version plus ancienne que celle déjà vue) n'est pas dite ; « Reconnectez-vous » ne résout rien tant que le serveur rend l'ancien coffre, et une restauration de sauvegarde légitime bloquerait chaque appareil sans explication.
- Proposition : 1) message dédié « Le serveur a rendu une version plus ancienne de vos données que celle déjà vue sur cet appareil. Rien n'a été modifié. Réessayez plus tard ; si cela dure, contactez-nous. » ; 2) en-tête cohérent (état « verrouillé ») ; 3) prévoir dans la procédure de restauration de sauvegarde ce que voient les appareils.
- Question au propriétaire : après une restauration de sauvegarde, accepte-t-on (oui/non) que les appareils concernés soient bloqués jusqu'à « Se déconnecter » ?

### COMPTE-3 · Un salon créé sur un appareil n'apparaît sur les autres qu'après plusieurs minutes, et jamais sans recharger
- Type : à repenser
- Gravité : moyenne
- Où : `session.svelte.ts` `ecrirePrive({ differe: true })` et `delai()` (l. 1147 : 2 à 12 min, §37.11 A-G2) ; aucune relecture périodique du coffre sur l'autre appareil.
- Constat : script `10-sync.js`. A et B sont connectés au même compte ; A crée un salon à +21,7 s. B, sur « Salons », affiche « Aucun salon » pendant 40 s, après un aller-retour interne et après rechargement (+67 s). Aucun `PUT vault/private` n'est parti de A. Le salon n'arrive dans le coffre que quand A recharge (PUT `gen 2` à +81,9 s), ou à « Se déconnecter » (script `11-perte-salon.js` : PUT juste avant `signout`, rien n'est perdu dans ce cas). B ne le voit qu'à son propre rechargement suivant.
- Pourquoi c'est un problème : la personne qui crée un salon sur son téléphone et ouvre son ordinateur ne le trouve pas, sans rien qui dise d'attendre. Si le salon est créé dans une fenêtre privée fermée avant le délai, l'entrée (et le mot de passe de gestion du salon) n'atteint jamais le compte. Le délai est un choix de confidentialité validé (signalé, pas corrigé).
- Proposition : 1) garder le délai mais vider l'attente au `pagehide` / `visibilitychange: hidden` (envoi `keepalive`) ; 2) sur l'autre appareil, relire les coffres au retour au premier plan (`visibilitychange`) ; 3) dans « Salons », une ligne « Un salon créé sur un autre appareil peut mettre quelques minutes à apparaître ici. »
- Question au propriétaire : vider l'écriture différée à la fermeture de l'onglet (oui/non), sachant que l'heure d'écriture datera alors le salon à la fermeture près ?

### COMPTE-4 · « Mes capacités » : Go du jour faux (« 3,5 Go utilisés sur 4 Go » sans rien avoir envoyé)
- Type : bug
- Gravité : moyenne
- Où : `web/src/ui/capacites.ts` `cadranPartages` (`max = GO_PAR_JOUR` = 4, `web/src/limits.ts` l. 36) face à `server/internal/limits/limits.go` `SetStorage` (part équitable `storageMax / FairShare`, l. 211) ; capture `onglet-sec-capacites.png`.
- Constat : compte neuf, aucun partage. `GET /api/shares/day-left` rend `536870912` (512 Mio : 4 Gio / 8 sur ce serveur). Le cadran affiche « 0,5 Go — Go du jour — 3,5 Go utilisés sur 4 Go ». Le cadran « Salons ouverts » affiche en gros « 1 » avec « 0 ouvert sur 1 » (le gros chiffre est le reste, sans le dire).
- Pourquoi c'est un problème : un chiffre faux sur la page qui sert justement à dire ce qui reste ; dès que le disque est petit ou que la part équitable s'applique, la personne croit avoir déjà consommé 3,5 Go.
- Proposition : 1) faire rendre aussi le plafond par le serveur (`{"day_left": n, "day_max": m}`) et l'afficher ; 2) sinon, n'afficher que « 0,5 Go restants aujourd'hui » sans « utilisés sur » ; 3) sous le gros chiffre des salons, écrire « restant ».
- Question au propriétaire : ajouter `day_max` à `GET /api/shares/day-left` (oui/non) ?

### COMPTE-5 · « 3 changements par an » : en réalité un seul tous les 123 jours, même juste après l'inscription
- Type : illogique / texte
- Gravité : moyenne
- Où : Paramètres → pseudo ; `server/internal/compte/service.go` `PseudoEcart` (l. 480) ; texte `account.pseudo.rule.info` ; captures `pseudo-edit-par_nouveau2.png`.
- Constat : compte créé, pseudo changé une fois (« Pseudo enregistré. », sans date du prochain changement), puis tentative d'un 2ᵉ changement aussitôt : « Vous pourrez changer de pseudo le 7 avril 2027 (3 fois par an au plus). » Le texte affiché pendant la saisie dit « 3 changements par an au plus ».
- Pourquoi c'est un problème : la règle réelle est « un changement tous les 4 mois » ; une faute de frappe corrigée le jour de l'inscription, puis une seconde, bloque le pseudo 4 mois. La personne n'est prévenue qu'après coup.
- Proposition : 1) texte exact : « Un changement tous les 4 mois au plus. » et, avant d'enregistrer, « Prochain changement possible le {date}. » ; 2) laisser 24 h de correction libre après l'inscription (sans compter) ; 3) ou passer à un vrai compteur de 3 sur 12 mois glissants (une colonne de plus).
- Question au propriétaire : accorder une correction libre dans les 24 h qui suivent l'inscription (oui/non) ?

### COMPTE-6 · Inscription alors qu'on est connecté : le compte ouvert est remplacé sans prévenir
- Type : illogique
- Gravité : moyenne
- Où : `/account/sign-up` et `/account/recovery` avec une session ouverte (seule `/account/sign-in` redirige) ; script `14-double.js`, `03-connexion.js`.
- Constat : connecté en « Un501932 », la page `/account/sign-up` s'affiche normalement (l'en-tête montre « Un501932 ») ; l'inscription de « Deux45766f » aboutit et le compte ouvert devient « Deux45766f », sans avertissement. L'appareil garde deux passkeys ; la session de « Un… » n'est plus sur l'appareil (et, vu le code, probablement pas révoquée au serveur : elle reste dans « Connexions ouvertes » de l'autre compte). Même chose pour `/account/recovery` (formulaire affiché alors qu'on est connecté).
- Pourquoi c'est un problème : la personne peut croire ajouter quelque chose à son compte ; ses listes « Partages » et « Salons » changent de compte sous ses yeux ; une session orpheline reste ouverte au serveur.
- Proposition : 1) connecté, `/account/sign-up` et `/account/recovery` affichent « Vous êtes connecté en {pseudo}. Se déconnecter pour créer un autre compte ? » ; 2) sinon, rediriger comme `/account/sign-in` ; 3) révoquer la session remplacée.
- Question au propriétaire : bloquer la création d'un 2ᵉ compte tant qu'une session est ouverte (A) ou la permettre après « Se déconnecter » proposé sur place (B) ?

### COMPTE-7 · Session fermée depuis un autre appareil : retour muet à « Se connecter », saisie perdue
- Type : illogique / texte
- Gravité : moyenne
- Où : tout écran du compte quand une requête rend 401 ; script `13-expiree-suppression.js`, captures `session-fermee-saisie.png`, `session-fermee-action.png`.
- Constat : A clique « Déconnecter tous les autres appareils » (aucune confirmation). B, sur sa page Compte, ouvre « Modifier le pseudo » et tape : dès la vérification du pseudo (401), la page devient « Se connecter », sans aucun message, la saisie est perdue. Même chose au rechargement, et pour un appareil dont le compte a été banni (« Salons » affiche « Retrouvez vos salons / Créer un compte »).
- Pourquoi c'est un problème : la personne ne comprend pas pourquoi elle est déconnectée (panne ? vol ?), ni qu'il s'agit d'une action faite depuis son autre appareil.
- Proposition : 1) bandeau sur la page de connexion : « Cette session a été fermée (depuis un autre appareil, ou elle a expiré). Reconnectez-vous. » ; 2) confirmation légère sur « Déconnecter tous les autres appareils ».
- Question au propriétaire : afficher ce bandeau après toute session fermée par le serveur (oui/non) ?

### COMPTE-8 · Fichier de la clé de récupération : ni pseudo ni date, et son contenu collé tel quel est refusé
- Type : à repenser
- Gravité : moyenne
- Où : bouton « Télécharger (.txt) » (texte `account.key.file`) et champ « Clé de récupération » ; scripts `02-inscription.js`, `17-recup.js`.
- Constat : fichier `shhgone-cle-de-recuperation.txt` : « Clé de récupération Shhgone. Elle ouvre votre compte si vous perdez vos passkeys. Gardez-la hors ligne.\n\n3DZ0-TMZS-DC88-9Q43-8DW4-KECG-KCS\n ». Aucun pseudo, aucune date ; même nom de fichier pour tous les comptes (le 2ᵉ devient « (1).txt »). Coller tout le contenu du fichier dans « Clé de récupération » est refusé (« Clé mal recopiée »). Les points comme séparateurs aussi, alors que les tirets longs passent.
- Pourquoi c'est un problème : avec deux comptes (cas vu en COMPTE-6) ou une nouvelle clé, on ne sait plus quelle clé ouvre quel compte ni laquelle est la bonne ; le geste naturel « tout sélectionner, copier, coller » échoue.
- Proposition : 1) fichier `shhgone-cle-{pseudo}-{AAAA-MM-JJ}.txt` avec « Compte : {pseudo} » et la date dedans (le pseudo n'est pas secret, le fichier reste sur l'appareil) ; 2) à la saisie, extraire la seule suite de 27 caractères valides d'un texte collé ; 3) accepter `.` et espaces comme séparateurs.
- Question au propriétaire : mettre le pseudo dans le fichier et son nom (oui/non) ?

### COMPTE-9 · Libellé de passkey vide accepté : ligne sans nom et bouton « Renommer » sans objet
- Type : accessibilité / bug
- Gravité : faible
- Où : Paramètres → Appareils et passkeys → Renommer ; script `07-appareils-passkeys.js`.
- Constat : nom vidé puis « Enregistrer » : la passkey s'affiche sans titre (seulement « Utilisée ici »), et le nom accessible du bouton devient « Renommer » au lieu de « Renommer Passkey sans nom » (texte `account.passkeys.unnamed` existant mais pas utilisé ici). Le champ tronque en silence à 35 caractères ; un caractère U+202E (inversion de sens) est gardé et retourne l'affichage du nom.
- Pourquoi c'est un problème : une ligne sans nom ne se distingue pas ; un lecteur d'écran lit « Renommer » / « Retirer » sans savoir de quelle passkey.
- Proposition : 1) nom vide → « Passkey sans nom » à l'affichage et dans les libellés ; 2) retirer les contrôles de sens (même nettoyage que le pseudo) ; 3) compteur « 35 caractères au plus ».
- Question au propriétaire : refuser un nom vide (A) ou le remplacer par « Passkey sans nom » (B) ?

### COMPTE-10 · « Connexions ouvertes » : tous les appareils s'appellent « Chrome · ordinateur »
- Type : illogique
- Gravité : moyenne
- Où : Paramètres → Appareils et passkeys → Connexions ouvertes ; captures `onglet-sec-passkeys.png`, `appareils-A.png`.
- Constat : deux ordinateurs connectés apparaissent comme « Chrome · ordinateur / Ajouté en décembre 2026 » deux fois ; seul « Cet appareil » les distingue. On ne peut pas renommer une connexion (seulement une passkey). La date n'est qu'au mois.
- Pourquoi c'est un problème : pour « Déconnecter » un appareil perdu, il faut savoir lequel c'est ; ici on ne peut que deviner ou tout déconnecter.
- Proposition : 1) permettre de renommer une connexion (même étiquette chiffrée que les passkeys, `K_etiquette`) ; 2) afficher « dernière activité : aujourd'hui / cette semaine / ce mois-ci » (granularité grossière, sans date exacte) ; 3) préfixer par le système (« Chrome · Windows », lu dans l'agent sur l'appareil).
- Question au propriétaire : ajouter un nom modifiable aux connexions ouvertes (oui/non) ?

### COMPTE-11 · Pseudos réservés : seulement l'égalité exacte ; « Réservé » ou « Déjà pris » selon la liste
- Type : limite à ajouter / texte
- Gravité : faible
- Où : `engine/core/src/compte.rs` `PSEUDOS_RESERVES` (l. 26) et `server/internal/compte/interdits.txt` ; script `01-pseudo.js`.
- Constat : refusés : `admin`, `Admin`, `adm1n`, `admln`, `a-d-m-i-n`, `shh-gone`, `ShhGone_Support` ; acceptés : `support1` (et, par la règle « exact », `admin1`, `Moderateur2`, `Support-Team`…). Les mots du moteur disent « Ce pseudo est réservé. », ceux du serveur (`moderator`, `root`, `staff`, `security`, `team`, `official`, `owner`, `help`) disent « Ce pseudo est déjà pris » sur un serveur où aucun compte ne les a pris. Les entrées accentuées de la liste (`modérateur`, `équipe`…) ne servent plus depuis que le pseudo est en ASCII seulement (D42-47).
- Pourquoi c'est un problème : `support1` ou `admin-1` peut se faire passer pour l'équipe dans un salon ; deux messages différents pour la même famille de refus.
- Proposition : 1) passer `admin`, `support`, `moderat`, `shhgone`, `officiel`, `official`, `staff` en règle « contient » (préfixe/suffixe) ; 2) un seul message « Ce pseudo n'est pas disponible » pour réservé, interdit et pris ; 3) retirer les formes accentuées mortes.
- Question au propriétaire : bloquer tout pseudo qui contient « admin », « support » ou « moderat » (oui/non) ?

### COMPTE-12 · Règles du pseudo : la mauvaise règle passe au rouge
- Type : texte
- Gravité : faible
- Où : liste des règles sous « Pseudo » (inscription et Paramètres) ; captures `signup-accent.png`.
- Constat : pour `a b`, `abc.def`, `o'neil`, `<script>`, `ab😀`, la règle 1 « Lettres sans accent et chiffres (A-Z, 0-9) » reste « respectée » et c'est la règle 3 « Majuscules et minuscules ; - et _ seulement, entre deux lettres ou chiffres » qui passe « non respectée ». L'intitulé de la règle 3 mêle la casse (qui n'est pas une contrainte) et les séparateurs. Le champ a `maxlength=64` pour une limite de 24.
- Pourquoi c'est un problème : la personne cherche la faute dans la mauvaise règle ; « Majuscules et minuscules » se lit comme une obligation d'en mettre.
- Proposition : 1) règle 1 : « Seulement A-Z, a-z, 0-9, - et _ » (tout caractère hors liste la fait passer au rouge) ; 2) règle 3 : « - et _ seulement entre deux lettres ou chiffres » ; 3) ajouter en note « Majuscules permises ; Léa et lea sont le même pseudo ».
- Question au propriétaire : réécrire les trois règles ainsi (oui/non) ?

### COMPTE-13 · Limite de comptes atteinte : le bouton reste actif et ne fait rien
- Type : illogique
- Gravité : faible
- Où : `/account/sign-up` après 3 comptes dans la journée depuis la même connexion ; captures `signup-429.png`, `signup-429-apres-clic.png`.
- Constat : bandeau rouge « Trop de comptes créés depuis cette connexion aujourd'hui… Réessayez dans 13 h 50. » dès l'ouverture (bien), mais le champ, les règles (toutes cochées), « La disponibilité sera vérifiée à l'étape suivante » et « Créer avec mon téléphone » restent actifs ; le clic ne fait rien (au premier essai, « Vérification en cours… » s'affiche un instant puis disparaît).
- Pourquoi c'est un problème : on invite à remplir un formulaire qui ne peut pas aboutir ; « vérifiée à l'étape suivante » est faux.
- Proposition : 1) désactiver le formulaire et le bouton tant que la limite court, et garder le bandeau seul avec l'heure ; 2) ou remplacer le bouton par « J'ai déjà un compte ».
- Question au propriétaire : désactiver le formulaire pendant la limite (oui/non) ?

### COMPTE-14 · Retaper la clé « une fois » sur son propre appareil déclenche l'alerte « Votre clé de récupération a servi »
- Type : illogique / texte
- Gravité : faible
- Où : repli « Cet appareil ne permet pas d'ouvrir vos données avec cette passkey. Entrez votre clé de récupération une fois… » ; script `03-connexion.js`, onglet « Clé de récupération ».
- Constat : connexion par passkey réussie, la sortie PRF ne colle pas, la clé est retapée comme demandé ; ensuite la section dit « Votre clé de récupération a servi. Si elle a pu être vue, créez-en une nouvelle ». L'écran de succès dit ensuite « Connexion réussie » sans bouton et part seul après 4 s (`Connexion.svelte` l. 105).
- Pourquoi c'est un problème : le site demande la clé puis reproche de l'avoir utilisée ; l'avertissement perd de sa force pour le vrai cas (récupération sans passkey). La redirection minutée sans bouton gêne les lecteurs d'écran (WCAG 2.2.1).
- Proposition : 1) ne pas poser l'alerte quand la clé n'a servi qu'à réparer l'enveloppe après une vraie connexion par passkey ; 2) ajouter « Continuer » sur l'écran de succès et ne partir seul qu'après focus/lecture.
- Question au propriétaire : retirer l'alerte dans ce cas de réparation (oui/non) ?

### COMPTE-15 · « Se déconnecter » sans confirmation sur ordinateur, avec confirmation sur téléphone
- Type : illogique
- Gravité : faible
- Où : Paramètres (ordinateur) et barre du bas (téléphone) ; captures `m390-deconnexion-1-appui.png`, `apres-deconnexion.png`.
- Constat : sur téléphone, « Déconnexion » ouvre une feuille « Se déconnecter ? … il faudra votre passkey, ou votre clé de récupération si la passkey n'y ouvre pas vos données ». Sur ordinateur, « Se déconnecter » de la page Compte agit tout de suite, même quand la note dit « Se déconnecter efface cette clé : votre clé de récupération sera redemandée sur cet appareil ». L'effacement local est complet (IndexedDB `shhdrop-compte` et `shhdrop-partages` vides, rien dans localStorage, sessionStorage, caches, cookies) : bien.
- Pourquoi c'est un problème : le cas le plus coûteux (clé locale sans PRF) est le moins protégé sur ordinateur.
- Proposition : 1) même confirmation partout quand une clé locale sera effacée ; 2) sinon, au moins sur ordinateur dans ce cas.
- Question au propriétaire : confirmation partout (A) ou seulement quand la clé de récupération sera redemandée (B) ?

### COMPTE-16 · Message « pas de passkeys » faux : l'achat d'une offre aussi demande un compte
- Type : texte
- Gravité : faible
- Où : `account.nopasskey` (`web/src/i18n/fr.ts` l. 1840) ; WebKit de Playwright, capture `webkit-signup.png`.
- Constat : « Ce navigateur ne gère pas les passkeys. Tout Shhgone marche sans compte ; seule la création de salon en demande un. » Or depuis D42-65 l'achat d'une offre payante exige aussi un compte.
- Pourquoi c'est un problème : promesse inexacte, et la personne ne sait pas quoi faire (aucune piste : autre navigateur, téléphone).
- Proposition : « Ce navigateur ne gère pas les passkeys. Les partages marchent sans compte ; pour un salon ou une offre payante, ouvrez Shhgone dans un navigateur récent ou sur votre téléphone. »
- Question au propriétaire : adopter ce texte (oui/non) ?

### COMPTE-17 · Section « Code d'accès » : un interrupteur sans aucune explication
- Type : texte
- Gravité : faible
- Où : Paramètres → Code d'accès ; captures `onglet-sec-verrou.png`, `m390-dark-sec-verrou.png`.
- Constat : la section ne contient qu'un titre « Code d'accès » répété et un interrupteur « Code d'accès ». Rien ne dit ce que protège ce code, où il est demandé, ni ce qui se passe si on l'oublie. (Le passage à 6 chiffres est connu ; ce constat porte sur l'absence de texte.)
- Pourquoi c'est un problème : on n'active pas une protection qu'on ne comprend pas, ou on l'active sans savoir qu'un oubli coûte quelque chose.
- Proposition : une phrase sous l'interrupteur : « Demandé à l'ouverture de Shhgone sur cet appareil. Oublié : déconnectez-vous et reconnectez-vous avec votre passkey. »
- Question au propriétaire : ajouter cette phrase (oui/non) ?

### COMPTE-18 · Vérification de la clé : un champ vide donne « Clé mal recopiée »
- Type : texte
- Gravité : faible
- Où : « Vérifier ma clé » et `/account/recovery` ; script `19-verif-nouvelle.js`.
- Constat : champ vide ou « abc » → « Clé mal recopiée : vérifiez chaque groupe. »
- Pourquoi c'est un problème : rien n'a été recopié ; le message envoie chercher une faute de groupe inexistante.
- Proposition : vide → « Tapez votre clé de récupération (27 caractères). » ; trop court → « Il manque {n} caractères. » ; contrôle faux → message actuel.
- Question au propriétaire : distinguer ces trois cas (oui/non) ?

### COMPTE-19 · « Revoir la clé » tire un nouveau numéro de groupe
- Type : à repenser
- Gravité : faible
- Où : inscription, écran « Vérification » ; script `02-inscription.js`.
- Constat : « Tapez le groupe n° 6 » ; après « Revoir la clé » puis « Je l'ai notée », c'est « le groupe n° 2 ». On peut ainsi relire la clé à l'écran juste avant de taper, ce qui vide la vérification de son sens (prouver que la clé a été notée ailleurs). Le champ a `maxlength=8` pour 4 caractères.
- Pourquoi c'est un problème : la vérification ne prouve presque rien ; mais la rendre stricte pourrait agacer.
- Proposition : 1) garder le même numéro après « Revoir la clé » ; 2) ou demander 2 groupes tirés au hasard ; 3) laisser tel quel si la vérification n'est voulue que comme rappel.
- Question au propriétaire : la vérification est-elle un simple rappel (A, laisser) ou une preuve (B, même numéro gardé) ?

### COMPTE-20 · Adresses courantes `/login`, `/signin`, `/signup` en 404
- Type : à repenser
- Gravité : faible
- Où : serveur (routes du compte), `curl http://localhost:20150/login` → 404.
- Constat : seules `/account/sign-in`, `/account/sign-up`, `/account/recovery` existent ; `/login` (citée dans la consigne de campagne) et les variantes usuelles tombent sur « Page introuvable ». `/en/account/*` aussi en 404 (langue suivie par le navigateur seulement).
- Pourquoi c'est un problème : les gens tapent ces adresses ou les donnent à l'oral ; un lien « /en/account/sign-up » partagé ne marche pas.
- Proposition : redirections 308 de `/login`, `/signin`, `/signup`, `/register` vers les pages du compte (liste `ANCIENNES` de `web/src/app/router.svelte.ts` et routes du serveur).
- Question au propriétaire : ajouter ces redirections (oui/non) ?

### COMPTE-21 · Retour après connexion depuis une page d'information : toujours l'accueil
- Type : illogique
- Gravité : faible
- Où : `pagePrecedente()` (`web/src/app/router.svelte.ts` l. 316) ; script `04-retour-deconnexion.js`.
- Constat : départ `/rooms` → connexion → `/rooms` ; `/shares` → `/shares` ; `/room/new` → `/room/new` (bien). Départ `/pricing` → « Se connecter » → connexion → **accueil `/`**.
- Pourquoi c'est un problème : quelqu'un qui lit les offres et se connecte pour acheter perd sa page (choix assumé : autre fichier HTML, pas de référent).
- Proposition : sur les pages d'information, mettre `?next=pricing` (valeur fixe de plus dans `suite()`), sans donnée.
- Question au propriétaire : ajouter `next=pricing` (oui/non) ?

### COMPTE-22 · Banni sur un autre appareil : déconnecté sans explication
- Type : texte
- Gravité : faible
- Où : appareil B connecté par la clé quand le compte est banni ; script `09-salon-sync-ban.js`.
- Constat : `shhdrop admin bannir -` fonctionne (« compte banni définitivement B-ZKR7-FYGB-1CEW0 (motif 3) ; 1 salon fermé ; compte effacé »). La passkey de A reçoit bien « Ce compte a été banni définitivement… » ; la clé de récupération donne « Cette clé de récupération n'ouvre aucun compte. » ; le pseudo exact reste « déjà pris ». Mais B, au rechargement, se retrouve simplement sur « Retrouvez vos salons / Créer un compte », sans message ; A, resté ouvert sur « Salons », voit encore son salon fermé « En cours » jusqu'à la navigation suivante. Côté administration, `bannir` exige `SHH_ORIGIN`, `SHH_COMPTES`, `SHH_SALONS` et les fichiers de clés dans l'environnement : messages d'erreur clairs, mais à documenter dans l'aide de `shhdrop admin`.
- Pourquoi c'est un problème : la personne bannie, sur son autre appareil, croit à une panne et peut recréer un compte en pensant à un bug.
- Proposition : 1) a minima, le message générique de COMPTE-7 (« Cette session a été fermée… ») ; 2) documenter dans `shhdrop admin` les variables exigées par `bannir` et `bannis`.
- Question au propriétaire : le message générique de COMPTE-7 suffit-il ici (oui/non) ?

---

Constats vérifiés et sans problème (pour mémoire, pas de correction) : conflit de deux onglets (photo et thème écrits en même temps : 409, relecture, fusion, les deux gardés) ; course de deux appareils sur le même pseudo (le second voit « Ce pseudo est déjà pris » avant la feuille) ; suppression du compte (écran complet, salons fermés, appareil vidé, passkey oubliée par l'authentificateur, pseudo libéré) ; aucune donnée sensible dans le journal ni le dossier de données ; aucun défilement horizontal à 390 px ; ajout d'une passkey déjà connue refusé (« Cette passkey est déjà enregistrée pour ce compte. »), dernière passkey non retirable.
