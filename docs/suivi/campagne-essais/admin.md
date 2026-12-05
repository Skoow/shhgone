# Constats · zone `admin` (exploitation par le propriétaire : tableau de bord, `shhdrop admin`, signalements, maintenance, documentation d'exploitation)

Serveur d'essai : `lancer.sh 20230 SHH_STORAGE_MAX=3758096384` (disque de la machine : 5 Gio libres ; avec 1 Gio, toute création de salon est refusée car elle réserve 2 Gio, ce n'est pas un constat), site `http://localhost:20230`, tableau de bord `http://127.0.0.1:30230`. Ligne de commande : `scripts-admin/adm` (mêmes variables que le lanceur). Scripts : `scripts-admin/`, captures : `captures/admin/`.

## Couvert
- Tableau de bord, toutes les vues, 1440 px clair et 390 px sombre : vue d'ensemble (feux, chiffres, courbes), Activité, Erreurs, Salons, Comptes, Paiement (accès offerts), Modération, Actions, Entretien, Versions ; avant et après activité réelle ; serveur arrêté puis relancé pendant la session.
- Authentification : jeton absent, faux (frein de 250 ms), paramètre d'URL, `Host` étranger, `X-Shh-Client-IP`, route `wipe`, `Origin` étranger, CORS : tout refusé de la même façon (aucun constat).
- Signalements réels depuis le site : un partage (catégorie Arnaque) et un salon (Harcèlement, « Quitter et signaler ») ; traitement côté propriétaire : liste des salons signalés, « Rendre l'ancienneté », « Bannir définitivement le créateur », liste des bannis, « Lever ».
- Actions : geler / dégeler, suspendre / rétablir les ventes, « Détruire un lien signalé » (lien de partage, de gestion, texte quelconque, lien + mot de passe, deux fois le même lien), ce que voit ensuite le destinataire.
- Accès offerts : création (mois, an, sans fin), noms (RTL, 40 caractères, 41, espaces, HTML, émoji composé, caractère de contrôle), copie, renommage, effacement du nom, révocation ; lien ouvert sur le site (valable, révoqué).
- `shhdrop admin` : sans argument, `help`, `--help`, `freeze`, `unfreeze`, `destroy -` (partage, salon, lien de gestion, vide, deux lignes, texte autour, déjà détruit, terminal interactif simulé), `bannir -` (motif hors bornes, lien de partage, salon), `bannis liste`, `bannis lever` (mauvais format, minuscules, deux fois), `paiement revoquer` (court, inconnu), `wipe` et `wipe --yes`.
- Maintenance : `deploy/annonce.sh` chargé sans privilège et `annonce_ecrire` / `annonce_etat` / `annonce_annuler` appliqués au dossier de données d'essai (le fichier que lit le serveur) : annonce lointaine (bandeau), imminente (créations refusées), annulation, entrées invalides ; site en 1440 / 390, clair / sombre, FR / EN, fuseau de New York.
- Lecture « le propriétaire le fait lui-même » : `deploy/README.md` (§1, §2, §3.2, Commandes du quotidien, §4, §5), `maintenance.sh`, `annonce.sh`, `admin-jeton.sh`, `deploy.sh` (partie `admin`), `maj.sh`, `alerte.sh` (signalements), `docs/suivi/avant-production.md`.
- Confidentialité : journal du serveur (deux lignes fixes, rien d'autre de toute la session), recherche des IP annoncées, pseudos, noms de salons, contenus et noms d'accès offerts dans le dossier de données.

## Non couvert (et pourquoi)
- Scripts de `deploy/` qui touchent au système (sudo, systemd, docker, nft, cryptsetup) : lecture seule, comme demandé. `maintenance.sh` lui-même exige root et un volume monté : seul son effet (fichier `maintenance`) a été reproduit, par `annonce.sh`.
- Section « Entretien » remplie et ses boutons d'action : pas de machine (fichier `entretien.json` absent, `possibles: false`).
- Paiement réel, appels (pas de clé OxaPay, pas de relais).
- Échéance d'une référence de salon signalé (10 min) : la page relit la liste chaque minute, cas non provoqué.
- Recoupements déjà remontés ailleurs et non répétés ici : refus attendus comptés en « erreurs 5xx » (ROBUSTESSE-5 : ici aussi, le gel et la maintenance, actions du propriétaire lui-même, mettent le feu « Erreurs » à l'orange), bandeau de maintenance sur ordinateur et texte « nouveaux envois » (ROBUSTESSE-12), alerte des 5 signalements déclenchée par une seule personne (ROBUSTESSE-16), « Le lien ne sert plus » d'un accès offert (OFFRES-6), aucune commande hors tableau de bord pour les accès offerts (OFFRES-19).

---

### ADMIN-1 · Un salon signalé (même « Abus sexuels sur mineurs ») ne prévient pas le propriétaire : il faut ouvrir le tableau de bord par tunnel SSH pour le savoir
- Type : à repenser
- Gravité : élevée
- Où : `deploy/alerte.sh:183` (seul `reports_alert` de `/healthz`, 5 signalements dans l'heure) ; `/healthz` = `{"ok":true,"reports_alert":false}` ; tableau de bord, Modération.
- Constat : un invité signale un salon (`scripts-admin/s2-salon.js`). `/healthz` reste `reports_alert:false`, donc aucun e-mail. Le salon n'apparaît que dans le tableau de bord (feu « Modération », liste « Salons signalés en cours », `captures/admin/m1-moderation.png`), qui est désactivé par défaut et ne s'ouvre que par tunnel SSH + jeton. Un salon vit au plus 24 h : s'il n'est pas vu avant, il disparaît sans trace et le créateur n'est jamais banni. README §4 fixe pourtant des délais légaux de 24 h et 1 h et compte sur les notifications de contact@.
- Pourquoi c'est un problème : le propriétaire, seul et non développeur, ne regarde pas le tableau de bord tous les jours ; un signalement grave peut passer entièrement inaperçu.
- Proposition : (A, recommandé) `/healthz` gagne un booléen `salon_signale` (et `salon_signale_grave` pour les catégories 1 et 2), sans nombre ni identifiant ; `alerte.sh` envoie « 1 salon signalé en attente : tableau de bord, Modération » (URGENT pour les catégories graves) ; (B) le bilan du lundi au minimum ; (C) `shhdrop admin signales` en ligne de commande (voir ADMIN-13).
- Question au propriétaire : recevoir un e-mail dès qu'un salon est signalé (A), oui ou non ?

### ADMIN-2 · Un partage signalé n'arrive jamais au propriétaire : un simple compteur, aucune voie d'action, et la personne qui signale n'est pas renvoyée vers l'écrit
- Type : à repenser
- Gravité : élevée
- Où : `server/internal/api/handlers_share.go:656-665` ; fenêtre « Signaler ce contenu » (`web/src/i18n/fr.ts` `report.share.body`) ; tableau de bord, Modération (« Signalements par catégorie »).
- Constat : un destinataire signale un partage de 3 ouvertures en « Arnaque » (`scripts-admin/s1-partage.js`, `captures/admin/p2-signaler-etape2.png`). Côté propriétaire : la case « Arnaque · Partages » passe à 1, le feu « Modération » reste « Normal, rien en attente », pas d'e-mail ; il n'existe aucun moyen de retrouver ce partage (normal : le serveur n'a pas le lien). Il n'est supprimé qu'avec 2 voix sur 3 (5 sur 10). La fenêtre dit « Nous ne voyons pas le contenu et ne gardons que la catégorie » et ne cite que PHAROS : rien ne dit que, pour une suppression immédiate, il faut nous écrire avec le lien (c'est sur la page « Signaler un abus », jamais montrée ici). Même parcours pour « Abus sexuels sur mineurs ».
- Pourquoi c'est un problème : un contenu pédocriminel envoyé à 10 personnes reste en ligne tant que 5 ne l'ont pas signalé, et le propriétaire ne peut rien faire faute de lien.
- Proposition : (A, recommandé) après un signalement de catégorie 1 à 3, afficher « Pour qu'il soit supprimé tout de suite, écrivez-nous en joignant le lien : contact@… » avec un bouton qui ouvre l'e-mail prérempli (lien compris, envoyé seulement si la personne le choisit) ; (B) catégories 1 et 2 : une seule voix suffit à supprimer ; (C) dans le tableau de bord, sous le tableau des catégories, une ligne « sans lien, un partage ne peut pas être supprimé d'ici : attendre un signalement écrit ».
- Question au propriétaire : pour les catégories 1 et 2, A seul, ou A + B (suppression dès la première voix) ?

### ADMIN-3 · « Créateur : 0 j d'ancienneté » est lu après la remise à zéro par ce signalement, et « Rendre l'ancienneté » n'est expliqué nulle part
- Type : à repenser
- Gravité : moyenne
- Où : Modération, carte d'un salon signalé (`server/internal/adminui/page/admin.js:592`, `:626`) ; `handlers_salon.go:579-590` (`a.comptes.Signale` remet `compte_des` à maintenant).
- Constat : le premier signalement remet l'ancienneté du créateur à zéro ; la carte affiche donc toujours « Créateur : 0 j d'ancienneté », que le compte ait 0 jour ou 2 ans. Le bouton « Rendre l'ancienneté » (`m2-confirmer.png`) n'a aucune explication : ni ce que l'ancienneté change pour la personne, ni qu'elle a été retirée par ce signalement. Le propriétaire doit pourtant décider (bannir à vie, détruire, rendre) sur ces seuls éléments : « 1 × Harcèlement », places, ancienneté.
- Pourquoi c'est un problème : l'information qui distinguerait un vieux compte de confiance d'un compte jetable est effacée avant d'être montrée ; un signalement abusif coûte au créateur sans que le propriétaire le sache.
- Proposition : (A, recommandé) afficher « Ancienneté avant ce signalement : N j (remise à zéro) » (valeur gardée en mémoire avec le signalement) et une phrase sous le bouton : « l'ancienneté donne … ; un signalement l'a remise à zéro ; la rendre si le signalement est abusif » ; (B) ne remettre l'ancienneté à zéro qu'à une décision du propriétaire.
- Question au propriétaire : l'ancienneté doit-elle tomber dès le signalement (actuel) ou seulement quand vous le décidez (B) ?

### ADMIN-4 · Maintenance annoncée ou imminente : le tableau de bord n'en dit rien et affiche « Créations : Ouvertes » pendant que tout est refusé
- Type : bug
- Gravité : moyenne
- Où : `server/internal/adminui` (aucune mention de la maintenance) ; Actions, feu « Créations ».
- Constat : annonce imminente écrite (`annonce_ecrire … '+5 min' 30 10`) : `/api/status` = `"imminente":true`, partages, salons, compte et paiement « maintenance » ; envoi refusé sur le site (`captures/admin/maint2-envoi.png`). Au même moment `/api/state` : `creations_gelees:false`, `alertes:{disque_bas, ventes_suspendues}` ; vue d'ensemble et Actions : « Créations : Ouvertes ». Rien non plus pour une annonce à venir, ni pour une annonce « dépassée sans redémarrage ».
- Pourquoi c'est un problème : le propriétaire qui ouvre la page pendant une maintenance (ou qui a oublié d'annuler) lit que tout est ouvert ; il ne peut pas non plus annoncer ni annuler une maintenance depuis la page.
- Proposition : (A, recommandé) lire le même état que `/api/status` dans `/api/state` : feu « Maintenance » (annoncée / imminente / dépassée) et phrase dans Actions ; (B) en plus, « Annuler l'annonce » dans Actions (dépôt d'une demande, comme les boutons d'Entretien).
- Question au propriétaire : afficher la maintenance dans le tableau de bord (A), oui ou non ; et pouvoir l'annuler de là (B), oui ou non ?

### ADMIN-5 · Maintenance imminente : le site ne désactive pas les boutons, contrairement à ce que dit le README ; l'envoi échoue après chiffrement
- Type : bug
- Gravité : moyenne
- Où : `deploy/README.md` §5 (« le serveur refuse les NOUVELLES créations … et le site désactive ces boutons ») ; page Envoyer.
- Constat : annonce imminente (`scripts-admin/s3-gel.js maint2`) : le bandeau « Le serveur va redémarrer : réessayez après la maintenance (vers 11 h 05) » s'affiche, mais « Choisir des fichiers » et « Chiffrer et envoyer » restent actifs ; la note est préparée, envoyée, et le serveur répond 503 : « L'envoi s'est arrêté » (`captures/admin/maint2-envoi.png`).
- Pourquoi c'est un problème : avec un fichier de 2 Go, la personne attend la préparation pour rien ; le README promet le contraire au propriétaire.
- Proposition : (A, recommandé) quand `/api/status` dit `imminente`, désactiver les boutons de création (partage, salon, inscription, achat) avec la phrase du bandeau ; (B) sinon corriger le README.
- Question au propriétaire : désactiver les boutons pendant la maintenance imminente (A), oui ou non ?

### ADMIN-6 · Créations gelées : aucun bandeau sur le site ; on le découvre après avoir tout préparé
- Type : illogique
- Gravité : moyenne
- Où : accueil et page Envoyer pendant un gel (`shhdrop admin freeze` ou bouton « Geler »).
- Constat : gel posé : `/api/status` dit `"partages":"suspendu","salons":"suspendu"`, mais l'accueil n'affiche rien (`captures/admin/gel-accueil.png`) ; la note est ajoutée, « Chiffrer et envoyer » cliqué, puis « Shhgone est en maintenance. Les nouveaux envois sont suspendus un moment » (`gel-envoi.png`). Le message parle de « maintenance » alors qu'aucune n'est annoncée.
- Pourquoi c'est un problème : même perte de temps que ADMIN-5 ; message trompeur (le gel sert aussi en cas d'abus ou d'incident).
- Proposition : (A, recommandé) même traitement que la maintenance imminente : bandeau « Les nouveaux envois et salons sont suspendus pour le moment » dès le chargement, boutons désactivés ; (B) au minimum, vérifier `/api/status` avant de chiffrer.
- Question au propriétaire : bandeau et boutons désactivés pendant un gel (A), oui ou non ?

### ADMIN-7 · « Suspendre les ventes » est oublié en silence au premier redémarrage
- Type : à repenser
- Gravité : moyenne
- Où : Actions, « Ventes des offres » (`paiement.Service.Suspendre`, en mémoire).
- Constat : ventes suspendues depuis la page, serveur arrêté puis relancé (`scripts-admin/redem.js`) : après reconnexion, « Ouvertes. Suspendre refuse… ». Aucune alerte, aucun e-mail, rien dans le journal. Or un redémarrage arrive sans le propriétaire : `deploy.sh`, retour arrière automatique, maintenance, plantage.
- Pourquoi c'est un problème : on suspend les ventes pour une raison (prestataire en panne, litige, fraude) ; la reprise doit être une décision, pas un effet de bord d'une mise à jour.
- Proposition : (A, recommandé) fichier `ventes-suspendues` dans le dossier de données, comme `frozen` (lu au démarrage, posé et retiré par la page et par `shhdrop admin ventes suspendre|retablir`) ; (B) garder la mémoire mais écrire dans l'état d'entretien « ventes rétablies par un redémarrage » et l'envoyer par e-mail.
- Question au propriétaire : une suspension des ventes doit-elle survivre à un redémarrage (A), oui ou non ?

### ADMIN-8 · Ventes « Ouvertes » et bouton « Suspendre » alors qu'aucune vente n'est possible (clé OxaPay absente)
- Type : illogique
- Gravité : faible
- Où : vue d'ensemble (feu « Ventes : Sans objet, clé marchand non posée ») et Actions (« Ventes des offres : Ouvertes »).
- Constat : sans clé, les deux disent l'inverse ; après « Suspendre », le feu passe à « À surveiller : suspendues » et le verdict compte un point de plus (`a3-gel-ventes.png`).
- Pourquoi c'est un problème : deux vérités sur la même page ; une fausse alerte orange pour une action sans effet.
- Proposition : (A, recommandé) sans prestataire vendable, carte « Ventes : aucune vente possible (clé OxaPay non posée) » sans bouton ; (B) laisser le bouton mais garder le feu « Sans objet ».
- Question au propriétaire : masquer le bouton tant qu'aucune vente n'est possible (A), oui ou non ?

### ADMIN-9 · « Identifiants du relais valables jusqu'à 6 h » : le code dit 4 h
- Type : texte
- Gravité : moyenne
- Où : Actions, carte « Par SSH seulement » (`server/internal/adminui/page/index.html`) ; `server/internal/api/handlers_salon_appel.go:58` (`turnTTL = 4 * time.Hour`) ; conception des appels §5 (« min(4 h, fin du salon) »).
- Constat : la page dit « ceux déjà donnés valent jusqu'à 6 h ».
- Pourquoi c'est un problème : en cas d'abus d'un appel, le propriétaire se trompe sur la durée pendant laquelle couper le relais ne suffit pas.
- Proposition : (A, recommandé) « jusqu'à 4 h » ; (B) tirer la valeur du serveur (`/api/state`) pour qu'elle ne puisse plus diverger.
- Question au propriétaire : corriger le texte seul (A) ou le lier au code (B) ?

### ADMIN-10 · Comptes : « Dont « rester connecté » » (case retirée le 2 décembre) et jargon « passkey synchronisable »
- Type : texte
- Gravité : faible
- Où : vue Comptes.
- Constat : lignes « Sessions ouvertes / Dont « rester connecté » » alors que D42-65 a retiré la case (session toujours gardée) ; « Comptes sans passkey synchronisable » et « Dont ouvrant les données (PRF) » ne disent rien à un non-développeur ni pourquoi ce nombre compte.
- Pourquoi c'est un problème : chiffre qui ne correspond plus à rien ; indicateurs illisibles.
- Proposition : (A, recommandé) retirer « Dont « rester connecté » » ; renommer « Comptes qui perdraient l'accès avec leur seul appareil (aucune passkey copiée sur un autre) » et « Passkeys qui ouvrent les données sans clé de récupération » ; (B) ajouter une bulle d'aide par ligne.
- Question au propriétaire : retirer la ligne « rester connecté » et renommer les deux autres (A), oui ou non ?

### ADMIN-11 · Pluriels « (s) » et approximations dans la page et la ligne de commande
- Type : texte
- Gravité : faible
- Où : Modération (« 0 autre(s) salon(s) vivant(s) », « 1 salon(s) fermé(s) et effacé(s) », « 1 bannissement(s) ; 1 à 1 ici »), accès offerts (« 30 720 jeton(s) restant(s) »), feu Erreurs (« 3 5xx, 2 catégorie(s) »), CLI (« 1 partages en place », « 1 bannissements », « salons fermés : 1 »), carte d'un salon d'1 h : « s'efface dans moins de 6 h ».
- Constat : relevé sur `m1-moderation.png`, `m4-apres-bannir.png`, `o2-liste.png` et les sorties de `scripts-admin/adm`.
- Pourquoi c'est un problème : page de pilotage moins lisible ; « 3 5xx » se lit « 35xx » ; « 30 720 jetons » ne dit pas « 300 Go » au propriétaire.
- Proposition : (A, recommandé) accorder selon le nombre ; « 3 erreurs serveur, 2 sortes » ; « 300 Go restants sur cette période » ; donner l'heure de fin arrondie au quart d'heure plutôt que « moins de 6 h ».
- Question au propriétaire : afficher les accès offerts en Go plutôt qu'en jetons (A), oui ou non ?

### ADMIN-12 · `destroy -` et `bannir -` attendent en silence, affichent le lien à l'écran, et exigent Ctrl-D (difficile sur un téléphone)
- Type : à repenser
- Gravité : moyenne
- Où : `server/cmd/shhdrop/admin.go:94-104` (`lireLien` lit jusqu'à la fin de l'entrée) ; README §4 « Détruire un lien depuis un téléphone ».
- Constat : terminal simulé (pty) : `shhdrop admin destroy -` n'affiche rien ; le lien collé est réaffiché en clair (`http://…/s#l…` dans la sortie) ; après Entrée, rien ne se passe ; il faut Ctrl-D, puis la réponse arrive quelques secondes plus tard. Sur Termius ou Blink, Ctrl-D est une touche cachée ; c'est la procédure prévue pour tenir les délais d'1 h et 24 h.
- Pourquoi c'est un problème : un non-développeur, au téléphone, sous délai légal, croit que la commande est bloquée ; le lien (clé comprise) reste dans le défilement du terminal.
- Proposition : (A, recommandé) si l'entrée est un terminal : invite « Collez le lien, puis Entrée : », saisie sans écho (`x/term.ReadPassword`), première ligne prise, réponse immédiate ; garder la lecture jusqu'à la fin pour un tuyau ; (B) au minimum, l'invite et la validation à Entrée.
- Question au propriétaire : saisie masquée validée par Entrée (A), oui ou non ?

### ADMIN-13 · Sans tableau de bord, la ligne de commande ne permet ni de voir les salons signalés ni de lire l'état ; aucune aide
- Type : limite à ajouter
- Gravité : moyenne
- Où : `server/cmd/shhdrop/admin.go:36-44` ; `shhdrop help`, `shhdrop admin help`, `shhdrop admin --help`.
- Constat : `shhdrop help` → « commande inconnue ; usage: shhdrop serve|admin » ; `admin help` / `--help` → « commande admin inconnue » + usage (code 2). Sous-commandes : freeze, unfreeze, destroy, wipe, bannir, bannis, paiement revoquer ; aucune pour lister les salons signalés (ni les détruire ou bannir par référence), lire les compteurs du jour, l'état du gel, les accès offerts (déjà OFFRES-19). Le tableau de bord étant désactivé par défaut (README §4), un propriétaire qui ne l'a pas installé ignore jusqu'à l'existence d'un salon signalé. Chaque erreur réaffiche les 4 lignes d'usage.
- Pourquoi c'est un problème : la commande de secours (téléphone, SSH seul) ne couvre pas la modération la plus courante ; découvrabilité nulle.
- Proposition : (A, recommandé) `shhdrop admin help` (une phrase par commande, exemples), `admin signales` (liste avec références, comme la page) et `admin signales detruire|bannir <ref>`, `admin etat` (gel, maintenance, ventes, alertes, sans identifiant) ; erreur suivie d'une seule ligne « shhdrop admin help » ; (B) au minimum `help`.
- Question au propriétaire : ajouter `help`, `signales` et `etat` à la ligne de commande (A), oui ou non ?

### ADMIN-14 · README §4 : commandes d'administration incomplètes ou inexactes pour qui les tape tel quel
- Type : texte
- Gravité : moyenne
- Où : `deploy/README.md` §4 (lignes « deploy/deploy.sh admin … », « Détruire un lien depuis un téléphone »), §12.5 et §13 ; `docs/suivi/avant-production.md` §1.
- Constat : (1) `deploy/deploy.sh admin …` sans `sudo`, alors que tout le reste du README met `sudo` et que `deploy.sh` lit `deploy/.env` (root) et parle à Docker ; (2) « `cd /chemin/vers/shhgone` » au lieu de `/opt/shhdrop` (§2) ; (3) « Réponse attendue : `partage` ou `salon` » : la vraie sortie est « 1 partage détruit (/data) » ou « introuvable (… ; 0 partage détruit) » ; (4) « wipe : efface tous les partages » : il efface aussi tous les salons ; (5) `bannir -`, `bannis liste|lever`, `paiement revoquer` absents du bloc §4 ; (6) §12.5 et §13 écrivent `shhdrop admin paiement revoquer`, qui n'existe pas sur la machine (c'est `sudo deploy/deploy.sh admin paiement revoquer <commande>`).
- Pourquoi c'est un problème : le propriétaire copie les commandes ; chacune de ces différences le bloque ou l'inquiète au mauvais moment.
- Proposition : (A, recommandé) un seul bloc §4 complet, toutes les commandes avec `cd /opt/shhdrop && sudo deploy/deploy.sh admin …`, la sortie exacte attendue de chacune, et les renvois de §12.5, §13 et avant-production vers ce bloc.
- Question au propriétaire : réécrire §4 en bloc unique et complet (A), oui ou non ?

### ADMIN-15 · README : `admin-jeton.sh` « affiche le secret une fois » d'un côté, « jamais affiché » de l'autre
- Type : texte
- Gravité : faible
- Où : `deploy/README.md`, tableau « Commandes du quotidien » (colonne « Secret affiché ? » : « **oui**, une fois ») et §4 « Le plus simple : admin-jeton.sh » (« il n'est jamais affiché ; audit du 5 décembre ») ; même section : « Différence … : le jeton est tiré **sur le serveur** ».
- Constat : le script (`deploy/admin-jeton.sh:57-70`) ne tire ni n'affiche rien : il fait coller deux fois, sans écho, un jeton généré par le gestionnaire de mots de passe.
- Pourquoi c'est un problème : le propriétaire ne sait pas s'il doit s'attendre à voir le jeton, ni d'où il vient.
- Proposition : (A, recommandé) tableau : « non : collé deux fois, sans écho » ; paragraphe « Différence » : « le jeton passe par la mémoire du serveur le temps du calcul de l'empreinte ».
- Question au propriétaire : aucune décision ; corriger le texte (oui / non) ?

### ADMIN-16 · Ce que le propriétaire tape à la main pourrait être un seul script, sans affaiblir la sécurité
- Type : à repenser
- Gravité : moyenne
- Où : `deploy/README.md` §1 (une vingtaine de réglages système : rsyslog, journald, sshd, conntrack, registres de connexion, apport, docker `daemon.json`, sysctl…), §2, §5 (redémarrage : `cryptsetup open /dev/sdb shhdrop`, `mount -o noatime,nodev,nosuid,noexec …`, `deploy.sh "$(cat deploy/.release)"`), §4 (tunnel à retaper à chaque fois).
- Constat : `deploy.sh` sait vérifier chacun des réglages de §1 et dit lequel manque, mais ne les pose pas ; le propriétaire enchaîne des dizaines de commandes à copier. Au redémarrage, `/dev/sdb` est un exemple « à adapter » : le nom d'un disque peut changer d'un démarrage à l'autre, et une faute de frappe dans `mount` oublie `noexec`. Le tunnel `ssh -N -L 127.0.0.1:9191:172.30.53.2:9191 compte@IP` est à retaper à chaque ouverture.
- Pourquoi c'est un problème : étapes nombreuses et risquées pour un non-développeur ; une erreur d'un réglage de journal laisse des adresses IP sur le disque.
- Proposition : (A, recommandé) `sudo deploy/preparer-machine.sh` qui applique les réglages de §1 qu'il sait vérifier (idempotent, liste ce qu'il change, demande « o/N », aucun secret) ; `sudo deploy/deverrouiller.sh` qui retrouve le volume par l'UUID noté à l'installation, laisse `cryptsetup` demander la phrase (saisie masquée, dans la fenêtre SSH du propriétaire), monte avec les bonnes options, relance la version en service puis affiche `etat.sh` ; `admin-jeton.sh` qui affiche un bloc `~/.ssh/config` (`Host shhgone-admin`, `LocalForward 127.0.0.1:9191 172.30.53.2:9191`) pour n'avoir plus qu'à taper `ssh -N shhgone-admin`.
- Question au propriétaire : faire ces trois scripts (A), oui ou non (ou lesquels) ?

### ADMIN-17 · Annonce de maintenance : dates en anglais dans une phrase française
- Type : texte
- Gravité : faible
- Où : `deploy/annonce.sh:20` (`annonce_heure`).
- Constat : sur une machine sans la locale `fr_FR.UTF-8` (cas de la machine d'essai, et d'une Debian minimale), `date` ne rate pas : il passe en anglais, et le repli numérique ne joue jamais : « maintenance annoncée : Saturday 5 December 2026 à 12:30 (Paris, 11:30 UTC) », « IMMINENTE : … prévu Saturday 5 December 2026 à 11:35 ».
- Pourquoi c'est un problème : texte mélangé dans `maintenance.sh`, `etat.sh` et le bilan du lundi.
- Proposition : (A, recommandé) écrire jours et mois depuis deux listes françaises dans le script (aucune dépendance) ; (B) tester `locale -a | grep -qi fr_FR.utf8` avant, sinon le format numérique.
- Question au propriétaire : aucune ; corriger (oui / non) ?

### ADMIN-18 · « Détruire un lien signalé » : confirmation demandée avant de vérifier le lien ; lien + mot de passe collés ensemble refusés
- Type : illogique
- Gravité : faible
- Où : Actions, « Détruire un lien signalé ».
- Constat : `scripts-admin/s6-detruire.js` : « bonjour » ou un lien de gestion demandent d'abord « Confirmer la destruction définitive », puis « Ce n'est pas un lien de partage ou de salon ». Un signalement écrit doit joindre « le lien complet et son mot de passe » (page Signaler un abus) : collés ensemble depuis l'e-mail, « lien mot_de_passe » est refusé de la même façon, sans dire pourquoi. Le champ est vidé à chaque fois : il faut tout recoller.
- Pourquoi c'est un problème : on confirme une destruction « définitive » de rien ; le cas le plus probable (copie de l'e-mail) échoue sans explication.
- Proposition : (A, recommandé) vérifier la forme dans la page avant d'armer la confirmation ; message « collez seulement le lien (jusqu'à la fin de la clé, sans le mot de passe) » ; (B) accepter un lien suivi d'un espace et d'un texte, en ne gardant que le lien.
- Question au propriétaire : A seul, ou A + B ?

### ADMIN-19 · Déjà supprimé par modération : la page et la commande répondent « introuvable », sans date
- Type : texte
- Gravité : faible
- Où : `adminDestroy`, `runAdmin` (destroy) ; pierre tombale de modération (D42-77, 30 jours).
- Constat : un lien détruit depuis la page puis redonné : « Introuvable : déjà détruit, expiré, ou lien inconnu » ; en ligne de commande « introuvable (… ; 0 partage détruit) ». Le serveur sait pourtant qu'il l'a supprimé, et quand (pierre tombale).
- Pourquoi c'est un problème : pour répondre à une autorité (heure du retrait, règlement 2021/784 art. 3.6) ou à un second signalement, le propriétaire ne peut pas prouver ni dater le retrait.
- Proposition : (A, recommandé) répondre « déjà supprimé par Shhgone le JJ/MM (pierre tombale) » quand la pierre tombale existe ; (B) le dire seulement en ligne de commande.
- Question au propriétaire : afficher la date de suppression d'un lien déjà modéré (A), oui ou non ?

### ADMIN-20 · Signalement écrit : le propriétaire ne peut vérifier un partage qu'en consommant une ouverture
- Type : à repenser
- Gravité : moyenne
- Où : parcours « signalement par écrit » (page Signaler un abus) puis destruction ; aucune vue d'administration du contenu.
- Constat : pour juger un signalement écrit (DSA art. 16 : décision motivée), le propriétaire doit ouvrir le lien dans un navigateur comme un destinataire : une ouverture est décomptée (« Ce lien peut encore être ouvert 2 fois » après une ouverture, `scripts-admin/s1-partage.js`), et si c'était la dernière, le partage disparaît pour les vrais destinataires ou l'expéditeur voit une ouverture de plus. Rien ne l'en avertit.
- Pourquoi c'est un problème : la vérification change la preuve et peut avertir l'expéditeur ; le propriétaire peut aussi détruire sans regarder, ce qui laisse des signalements abusifs sans contrôle.
- Proposition : (A, recommandé) dire dans « Détruire un lien signalé » : « l'ouvrir pour vérifier compte une ouverture ; préférez la capture jointe au signalement » et demander une capture dans la page Signaler ; (B) une vue de vérification du tableau de bord qui déchiffre dans la page avec le lien collé, sans décompter (à concevoir : le serveur ne doit toujours rien voir).
- Question au propriétaire : A seul, ou étudier B ?

### ADMIN-21 · Accès offert : nom avec émoji composé refusé avec un message faux
- Type : bug
- Gravité : faible
- Où : `server/internal/nom/nom.go:38-41` (seules les catégories L, M, N, P, S, Zs) ; message de la page « Nom refusé : 40 caractères au plus, sans saut de ligne ni caractère de contrôle ».
- Constat : « 👩‍👩‍👧‍👦 famille 🎉 » (17 caractères) est refusé (`scripts-admin/off.js`) : le liant U+200D des émojis composés est de catégorie Cf. La page dit « 40 caractères au plus, sans saut de ligne ni caractère de contrôle », ce qui est faux pour ce nom.
- Pourquoi c'est un problème : le propriétaire ne comprend pas pourquoi ; il recommence plusieurs fois.
- Proposition : (A, recommandé) accepter U+200D et U+FE0F entre deux symboles ; (B) sinon message « les émojis composés ne sont pas acceptés ».
- Question au propriétaire : A ou B ?

### ADMIN-22 · Renommer un accès offert passe par la boîte « prompt » du navigateur ; doublons sans avertissement
- Type : accessibilité
- Gravité : faible
- Où : `server/internal/adminui/page/admin.js:804` (`prompt(...)`).
- Constat : « Renommer » ouvre une boîte système sans limite de longueur (41 caractères tapés, refus seulement après envoi), non stylée, bloquante, qu'un lecteur d'écran ou un navigateur mobile gère mal ; deux accès « Tante Mireille » créés sans remarque (`o2-liste.png`).
- Pourquoi c'est un problème : saisie peu fiable, le nom sert justement à distinguer les accès.
- Proposition : (A, recommandé) champ en place dans la ligne (`maxlength=40`, Entrée pour valider, Échap pour annuler) ; signaler « un autre accès porte déjà ce nom ».
- Question au propriétaire : aucune ; faire A (oui / non) ?

### ADMIN-23 · Nom d'accès offert effacé : il reste dans `paiements.db-wal` jusqu'au vidage suivant
- Type : confidentialité
- Gravité : faible
- Où : `server/internal/paiement/offerts.go:154-189` (`NommerOffert`, aucun vidage du WAL) ; comparer `compte/base.go:312` (noms des comptes : « puis WAL vidé »).
- Constat : nom « Cousin Paul » donné puis effacé : `grep -c Cousin donnees-20230/paiements.db-wal` = 1 juste après ; disparu seulement après redémarrage (vidage à la fermeture).
- Pourquoi c'est un problème : « effacé » à l'écran, encore lisible sur le disque (et dans une sauvegarde faite entre-temps) ; incohérent avec le traitement des pseudos.
- Proposition : (A, recommandé) `store.Checkpoint` (TRUNCATE) après un effacement ou une révocation, comme pour les comptes ; (B) vidage regroupé de la minute.
- Question au propriétaire : aucune ; aligner sur les comptes (oui / non) ?

### ADMIN-24 · Courbes sans données : graduations « 0 octets / 1 octets / 1 octets » et « 0,01 € »
- Type : texte
- Gravité : faible
- Où : Activité (courbes « Volume chiffré reçu / servi », « Chiffre d'affaires estimé »).
- Constat : serveur neuf : axes « 0 octets, 1 octets, 1 octets » (graduation répétée, pluriel faux) et « 0,00 €, 0,01 €, 0,01 € » (`captures/admin/vide-1440-light-activite.png`).
- Pourquoi c'est un problème : un axe inventé fait croire à de l'activité ; aspect bâclé le premier jour, qui est aussi celui où l'on découvre la page.
- Proposition : (A, recommandé) aucune donnée : pas d'axe, phrase « rien sur cette période » ; sinon graduations dédoublonnées et « 1 octet ».
- Question au propriétaire : aucune ; corriger (oui / non) ?

### ADMIN-25 · Vue Salons : « Le serveur ne voit … que les salons où un jeton payant a ouvert les appels » à côté de « Appels gratuits lancés »
- Type : texte
- Gravité : faible
- Où : vue Salons, carte « Appels audio et vidéo ».
- Constat : la note ne parle que d'appels payants ; deux lignes plus haut figurent « Appels gratuits lancés, depuis le démarrage » et « Droits d'appel payants pris (10 jetons de 10 Mo) ».
- Pourquoi c'est un problème : le propriétaire ne sait plus ce que mesure chaque ligne.
- Proposition : (A, recommandé) « Le serveur ne voit aucun appel : seulement les appels lancés (gratuits ou payants) et les identifiants du relais qu'il a donnés ».
- Question au propriétaire : aucune ; corriger (oui / non) ?

### ADMIN-26 · Carte « Stockage » à 1440 px : intitulés coupés un mot par ligne
- Type : mobile
- Gravité : faible
- Où : vue d'ensemble, carte « Stockage » (tiers de largeur).
- Constat : `captures/admin/plein-1440-light-ensemble.png` : « Place / restante / sous le / plafond », « Dont / réservée / aux / nouveaux / venus » sur 4 à 5 lignes, valeurs à droite ; « Disque plein dans / inconnu (< 7 jours d'historique) » écrase l'intitulé.
- Pourquoi c'est un problème : la carte la plus importante pour l'exploitation est la moins lisible.
- Proposition : (A, recommandé) intitulé au-dessus de la valeur dans cette carte, ou carte en pleine largeur ; textes plus courts (« Avant disque plein : —, il faut 7 jours d'historique »).
- Question au propriétaire : aucune ; corriger (oui / non) ?

### ADMIN-27 · « valable jusqu'au 1 décembre 2036 »
- Type : texte
- Gravité : faible
- Où : accès offerts (`admin.js:468`, `dateFr`) ; partout où une date tombe le 1er.
- Constat : « Accès da787e créé, valable jusqu'au 1 décembre 2036 ».
- Pourquoi c'est un problème : faute de français visible.
- Proposition : (A, recommandé) « 1er » quand le jour vaut 1.
- Question au propriétaire : aucune ; corriger (oui / non) ?

## Ce qui a été vérifié et ne pose pas de problème
- Journal du serveur : deux lignes fixes (`SHH_LISTENING`, `SHH_ADMIN_LISTENING`) pendant toute la session (signalements, bannissements, gel, maintenance, redémarrage) ; aucune des IP annoncées (`198.51.100.x`), aucun pseudo, nom de salon ni contenu dans le dossier de données ; dates des fichiers à l'epoch (sauf `stats.db-wal/-shm`, réécrits chaque minute).
- Tableau de bord : références de salons signalés tirées au hasard (pas l'identifiant), noms d'accès offerts affichés comme texte (`<b>x</b>` non interprété), le pass n'est affiché qu'une fois, « Copier » marche, en-têtes stricts (CSP, `clipboard-read=()`, no-store) ; refus uniformes vérifiés ; jeton oublié après trois échecs réseau, avec un message clair.
- Bannissement : motif proposé = catégorie la plus grave du salon ; « Lever » accepte les minuscules ; révocation d'un accès offert visible sur le site (« Cet accès offert a été arrêté par Shhgone »).
- Maintenance : bornes de `annonce_ecrire` (heure inexistante, heure d'été manquante, format, durée) ; bandeau en heure locale du visiteur, FR et EN ; annulation prise en compte en 15 s.
