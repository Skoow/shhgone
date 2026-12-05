# Constats · zone robustesse (5 décembre 2026)

Testeur : utilisateur trop actif et client modifié. Serveurs : `20160` (réglages du lanceur, 4 Gio) et `20161` (petit `SHH_STORAGE_MAX` : 64 Mio puis 256 Mio). Scripts : `scripts-robustesse/`, captures : `captures/robustesse/`.

Note sur l'adresse du client : le serveur d'essai écoute sur `127.0.0.1` seulement (`::1` : connexion refusée, rien à tester en IPv6 directement). Comme tout pair en boucle locale est un « proxy de confiance » (`server/internal/api/clientip.go:31`), l'en-tête `X-Shh-Client-IP` est cru : je l'ai utilisé (curl et `extraHTTPHeaders` de Playwright) pour simuler des connexions distinctes (IPv4 et IPv6). C'est le comportement documenté (deploy/README §« Confiance accordée à X-Shh-Client-IP »), pas un constat.

## Couvert
- Rafales sur `/api/status`, `/api/shares/day-left`, `/api/captcha`, `meta`, `unlock` (limite de 60 requêtes par minute, Retry-After, reprise du site après un 429).
- En-têtes forgés : `X-Shh-Access` (bourrage, base64 standard, longueur, doublon), `X-Shh-Grant`, `Authorization` (PrivateToken forgé), `X-Shh-Client-IP` (doublon, invalide), en-tête de 20 Kio, corps de 10 Mo, JSON imbriqué, `Content-Type` avec `charset`.
- Ouvertures répétées : déverrouillage d'un partage à 1 ouverture rejoué, octroi (`grant`) rejoué depuis 23 adresses (limite de 20 retours).
- Part gratuite du stockage (`gratuit_sature`) atteinte avec 6 connexions, message du site, état public et tableau de bord.
- Part équitable du jour avec un petit `SHH_STORAGE_MAX` (message et cadran du site).
- Redémarrage (SIGTERM et SIGKILL) au milieu d'un envoi de 114 Mo, au milieu d'un téléchargement de 43 Mo (fichier reçu comparé octet pour octet).
- Mode maintenance (fichier `maintenance` écrit à la main, format v1) : état public, refus d'envoi, bandeau.
- Journal du serveur et dossier de données fouillés (adresses, noms de fichiers, textes, User-Agent).
- Salons : compte créé par passkey virtuelle (CDP), créations et destructions en boucle (limite de l'offre, limite de 5 par jour et par connexion), redémarrage du serveur pendant une conversation, 10 WebSocket inactifs non authentifiés (8 acceptés par connexion, fermés à 5 s : correct).
- Inscriptions répétées depuis une connexion (3 par jour, message correct).
- Envois simultanés dans 3 et 4 onglets d'une même connexion (mémoire du serveur : 68 Mo au plus) ; double clic sur « Chiffrer et envoyer » (une seule création : correct).
- Réseau coupé (`setOffline`) 20 s au milieu d'un envoi de 114 Mo : reprise correcte.
- Horloge de l'appareil avancée de 13 h à l'ouverture : affichage cohérent (délais relatifs du serveur).
- Limites IPv6 : 600 requêtes par minute et par /48 vérifiées (660 requêtes sur 11 /64 : 60 refus) ; surveillances (2 par connexion) ; chemins statiques forgés (`..`, `%00`, `/API`, `%61pi`).
- Signalements de ses propres partages pour déclencher l'alerte du propriétaire.

Points vérifiés sans constat : aucune adresse IP, aucun nom de fichier, aucun texte de note ni pseudo en clair dans `donnees-20160` et `donnees-20161`, journal réduit à `SHH_LISTENING` ; erreurs uniformes (`not_found`, `bad_request`) quel que soit le défaut de l'en-tête ; corps de 10 Mo refusé en 0,7 ms ; un brouillon vide est balayé en 5 min (pas de réservation de stockage sans envoi) ; reprise après SIGTERM et SIGKILL pendant un envoi (114 Mo) et pendant un téléchargement (43 Mo, fichier identique).

## Pas couvert (et pourquoi)
- Minuit à Paris côté serveur : aucun outil pour avancer l'horloge du serveur (`faketime` absent, aucune variable d'horloge) ; seul l'appareil a été décalé. Minuit à Paris est par ailleurs « déjà connu ».
- `::1` et IPv6 de bout en bout : le serveur d'essai n'écoute que sur `127.0.0.1` ; IPv6 simulé par `X-Shh-Client-IP`.
- Jetons anonymes rejoués : les vrais jetons demandent un pass et le client de signature aveugle (wasm) ; seuls des jetons forgés ont été essayés (400 `bad_request`, sans effet).
- Charge réelle de production (centaines de transferts, 2 000 WebSocket) : bornée volontairement (machine partagée, 4 cœurs, charge moyenne 15 pendant la campagne).
- Inondation de trames dans un salon et pièces jointes de salon sous charge : laissées aux zones « salon ».
- Tableau de bord d'administration par navigateur (seule l'API `/api/state` a été lue).

## Constats

### ROBUSTESSE-1 · Salons détruits toujours affichés « En cours » dans la page Salons, même après rechargement
- Type : bug
- Gravité : élevée
- Où : page `/rooms` (Salons), après « Gérer le salon » → « Détruire le salon » → confirmation.
- Constat : script `scripts-robustesse/salons-boucle.js` (compte créé par passkey virtuelle, puis création/destruction en boucle, `DETRUIRE=1`). Après 5 salons créés puis détruits (chaque destruction confirmée : « Ce salon a été détruit. Tout ce qu'il contenait a été effacé du serveur. »), la page Salons rechargée (8 s d'attente) affiche « En cours (5) · Terminés (0) », cinq cartes identiques « Salon · En cours · Se termine le 6 déc. à 9 h 45 (dans 23 h 49) » avec « Ouvrir le salon », « Gérer le salon », « Copier l'invitation ». Un clic sur « Gérer le salon » d'une carte détruite mène à « Cette conversation est terminée ou n'existe plus » (404 `/api/rooms/manage`). Capture : `captures/robustesse/salon-liste-1.png` (deux cartes « En cours » dont une détruite). Le serveur, lui, a bien libéré la place (la création suivante passe, l'offre gratuite ne permet qu'un salon ouvert à la fois).
- Pourquoi c'est un problème : l'utilisateur ne sait plus quel salon est vivant ; il peut « Copier l'invitation » d'un salon mort et l'envoyer ; « Terminés (0) » contredit la destruction ; avec l'offre à 1 salon, le cadran dit « 1 restant » pendant que la liste montre des salons « En cours ».
- Proposition : (A, recommandé) à la destruction réussie depuis la page de gestion, marquer l'entrée locale comme terminée (date de fin = maintenant) dans la liste de l'appareil et dans la liste du compte ; (B) au chargement de `/rooms`, recouper chaque carte « En cours » avec l'état serveur (le 404 de `manage`/`meta` la fait passer en « Terminés ») ; (C) au minimum, griser « Copier l'invitation » quand l'état n'est pas confirmé.
- Question au propriétaire : un salon détruit doit-il passer tout de suite dans « Terminés » (A), oui ou non ?

### ROBUSTESSE-2 · « La vérification anti-robot a échoué » quand plusieurs envois partent en même temps d'une même connexion
- Type : bug
- Gravité : moyenne
- Où : `server/internal/captcha/captcha.go:281` (`level < c.levelLocked(...)` → refus) ; client `web/src/flows/send.svelte.ts:336` (un seul nouvel essai).
- Constat : `scripts-robustesse/onglets.js` ouvre 3 ou 4 onglets d'une même connexion (même box) et clique « Chiffrer et envoyer » en même temps. Sur 4 essais, 2 fois un onglet finit en erreur « L'envoi s'est arrêté · La vérification anti-robot a échoué. Réessayez. » (400 `bad_request` sur `POST /api/shares`), et les 2 autres fois un 400 est rattrapé par le nouvel essai unique du site. Cause : chaque création réussie relève la difficulté de la connexion ; un défi déjà résolu au niveau précédent par l'onglet voisin est alors refusé, comme une fausse preuve. Capture : `captures/robustesse/onglets-3.png`.
- Pourquoi c'est un problème : une famille ou un bureau derrière une même box, ou une personne qui envoie dans deux onglets, reçoit un message qui l'accuse d'être un robot ; il faut recommencer à la main.
- Proposition : (A, recommandé) accepter un défi du niveau immédiatement inférieur s'il a été émis avant la dernière hausse (le sel porte déjà l'heure d'expiration) ; (B) rendre un code distinct (`captcha_stale`) que le site traite par un nouveau défi automatique, sans limite à un seul essai ni message d'erreur ; (C) au minimum, message neutre (« Un autre envoi vient de partir depuis cette connexion, nouvel essai… »).
- Question au propriétaire : on accepte un défi d'un cran sous le niveau courant (A), oui ou non ?

### ROBUSTESSE-3 · Création de salon : le bouton reste actif alors que la limite de l'offre est déjà connue (calcul anti-robot puis refus)
- Type : illogique
- Gravité : moyenne
- Où : `/room/new` ; serveur `handlers_salon.go:184-217` (anti-robot avant le contrôle du palier).
- Constat : compte gratuit avec 1 salon ouvert. La page affiche déjà le cadran « 0 · Salons ouverts · 1 ouvert sur 1 » et l'encadré « Limite de votre offre : 1 salon ouvert à la fois, 20 places par salon. », mais « Créer le salon » reste cliquable : le navigateur calcule la preuve anti-robot (5 à 27 s selon le nombre de créations de l'heure), envoie `POST /api/rooms`, reçoit `409 {"error":"palier"}` ; 6 essais d'affilée, même résultat. Capture : `captures/robustesse/salon-boucle-1.png`. Aucun lien vers le salon ouvert ni vers « Détruire » pour libérer la place.
- Pourquoi c'est un problème : attente et calcul inutiles, impression de panne ; l'utilisateur ne sait pas quoi faire pour créer un nouveau salon.
- Proposition : (A, recommandé) quand le cadran dit 0 restant, désactiver « Créer le salon » et afficher « Fermez d'abord votre salon en cours » avec un lien « Voir mes salons » ; (B) côté serveur, vérifier le palier avant l'anti-robot (la session du compte est déjà lue) pour répondre tout de suite.
- Question au propriétaire : bouton désactivé avec lien vers « Salons » quand la limite est atteinte (A), oui ou non ?

### ROBUSTESSE-4 · Part gratuite pleine invisible avant l'envoi (état « ok », Go du jour inchangés) et refus seulement après l'anti-robot
- Type : illogique
- Gravité : moyenne
- Où : `GET /api/status`, `GET /api/shares/day-left`, page d'envoi, page « État du service ».
- Constat : serveur `SHH_STORAGE_MAX=268435456` (part gratuite 50 % = 128 Mio), 5 envois de 25 Mo depuis 5 connexions, puis un 6ᵉ : « L'envoi s'est arrêté · Service gratuit très demandé, réessayez plus tard. » (503 `gratuit_sature`, deux fois : le site réessaie). Capture : `captures/robustesse/sature-6.png`. Au même moment, `/api/status` répond `"partages":"ok"` et `/api/shares/day-left` répond `33554432` à une connexion neuve : rien n'avertit avant que la personne ait choisi ses fichiers, attendu l'anti-robot et cliqué. La liste des étapes reste à « Vérification anti-robot · à venir » alors que la preuve a été envoyée.
- Pourquoi c'est un problème : temps perdu, et la page « État du service » dit « Fonctionne » pendant que tout envoi gratuit est refusé.
- Proposition : (A, recommandé) ajouter un état `gratuit_sature` à `services.partages` de `/api/status` (un booléen global, rien de personnel) et l'afficher dans le composeur dès l'arrivée (« Les envois gratuits sont momentanément complets ») et sur « État du service » ; (B) faire rendre 0 par `day-left` dans ce cas ; (C) marquer l'étape anti-robot « faite » quand la réponse n'est pas un refus de preuve.
- Question au propriétaire : annoncer la saturation gratuite dès l'ouverture du composeur et sur « État du service » (A), oui ou non ?

### ROBUSTESSE-5 · Tableau de bord : refus attendus comptés comme « erreurs serveur 5xx », et aucune jauge de la part gratuite
- Type : à repenser
- Gravité : moyenne
- Où : `server/internal/api/api.go:495` (`mesurer` : tout code ≥ 500) ; `/api/state` du tableau de bord.
- Constat : après 4 refus `gratuit_sature` (503), le tableau de bord de 20161 montre `"erreurs_serveur":[4,0,0,0,0]` et `erreurs_5xx_partages: 4` ; sur 20160, 2 refus « maintenance » (503) donnent `erreurs_5xx_partages: 2` ; la création de salon refusée faute de place (503 `busy`) aussi. Le bloc `stockage` donne `plafond`, `utilise`, `restant`, `reserve_nouveaux_venus`, mais rien sur la part gratuite (`gratuit_utilise` existe dans le service : `share/gratuit.go:113`).
- Pourquoi c'est un problème : le propriétaire voit des « erreurs serveur » qui n'en sont pas (fausses alertes, vraie panne noyée) et ne voit pas que le gratuit est saturé.
- Proposition : (A, recommandé) ne compter en 5xx que les réponses `internal` (500) et compter à part les refus de capacité (`gratuit_sature`, `busy`, `maintenance`, `frozen`) ; ajouter `gratuit_utilise` et `gratuit_max` au bloc `stockage` ; (B) au minimum, exclure 503 du compteur.
- Question au propriétaire : séparer « refus de capacité » et « erreurs serveur » dans le tableau de bord (A), oui ou non ?

### ROBUSTESSE-6 · Salons impossibles à créer (place insuffisante) annoncés comme « service très demandé » et « Fonctionne »
- Type : texte
- Gravité : moyenne
- Où : `POST /api/rooms` → 503 `busy` ; page `/room/new` ; « État du service ».
- Constat : serveur avec `SHH_STORAGE_MAX=268435456` et `SHH_SALONS=1` : chaque création exige 2 Gio libres sous le plafond (deploy/env.example), donc aucune n'est possible. Le serveur démarre sans avertissement, `/api/status` dit `"salons":"ok"`, la page « État du service » affiche « Salons · Fonctionne », et la création répond `503 {"error":"busy","retry_after_s":5}`, affiché « Le service est très demandé. Réessayez dans quelques minutes. » (`scripts-robustesse/salons-boucle.js 20161`). En production, le même message apparaîtra quand le disque sera presque plein (moins de 2 Gio sous `SHH_STORAGE_MAX`), sans fin prévisible.
- Pourquoi c'est un problème : message faux (ce n'est pas une affluence passagère), état public faux, et la configuration incohérente n'est pas signalée au propriétaire.
- Proposition : (A, recommandé) code distinct `plein` (507, comme `full` des partages) et message « Plus de place pour de nouveaux salons pour le moment » ; état `salons` = `plein` dans `/api/status` ; (B) refuser de démarrer (ou avertir sur la sortie standard) si `SHH_SALONS=1` et `SHH_STORAGE_MAX` < 2 Gio.
- Question au propriétaire : code et message « plein » distincts de « très demandé » pour les salons (A), oui ou non ?

### ROBUSTESSE-7 · `Content-Type: application/json; charset=utf-8` refusé : piège pour les futures apps Flutter
- Type : à repenser
- Gravité : moyenne
- Où : `server/internal/api/api.go:610` (`jsonType` exige exactement `application/json`) ; voulu par `autre_site_test.go:22`.
- Constat : `curl -H 'Content-Type: application/json; charset=utf-8' -d '{}' /api/shares` → `400 bad_request`, comme toute route à corps JSON. Le paquet `http` de Dart ajoute `; charset=utf-8` de lui-même dès que le corps est une chaîne (`Request.body =`), sauf à passer des octets (`bodyBytes`).
- Pourquoi c'est un problème : règle du projet « signaler ce qui ne marcherait que dans un navigateur » : un client Flutter écrit simplement recevra 400 partout, avec le même message qu'une requête mal formée (débogage pénible). La protection visée (refuser les types « simples » sans préflight CORS) n'en dépend pas : `application/json; charset=utf-8` n'est pas un type CORS sûr, il exige lui aussi un préflight, que le serveur n'accorde jamais.
- Proposition : (A, recommandé) accepter `application/json` suivi exactement de `; charset=utf-8` (casse ignorée), rien d'autre, et adapter `autre_site_test.go` ; (B) garder la règle et l'écrire dans le contrat d'API des apps (`bodyBytes` obligatoire) avec un vecteur de test commun.
- Question au propriétaire : accepter `application/json; charset=utf-8` (A) ou documenter l'interdiction pour les apps (B) ?

### ROBUSTESSE-8 · Petit `SHH_STORAGE_MAX` : quota du jour réel inférieur à 4 Go, mais le site annonce « 4 Go » et « 3,5 Go utilisés »
- Type : texte
- Gravité : faible
- Où : `server/internal/limits/limits.go:205` (`SetStorage` : quota = plafond / 8) ; `web/src/ui/capacites.ts:56-68` (maximum fixé à `GO_PAR_JOUR`) ; message `err.limit.day`.
- Constat : serveur à 4 Gio (lanceur commun) : `day-left` = 536 870 912 (0,5 Gio) ; une connexion neuve voit sur `/send` « 0,5 Go aujourd'hui · 3,5 Go utilisés sur 4 Go » sans avoir rien envoyé. Serveur à 64 Mio : quota 8 Mio ; premier envoi de 6,7 Mo refusé : « Limite du jour atteinte : 4 Go de partages gratuits par jour et par connexion, 12 Go pour tout un réseau… Réessayez dans 13 h 58. » (`captures/robustesse/sature-1.png`). En production (200 Gio, quota 25 Gio ramené à 4) rien ne se voit, mais toute préproduction ou petite instance (moins de 32 Gio) affiche des chiffres faux.
- Pourquoi c'est un problème : chiffres faux, « utilisés » inventés ; la préproduction ne montre pas ce que verra le public.
- Proposition : (A, recommandé) faire rendre aussi le maximum du jour par `day-left` (`{"day_left":…,"day_max":…}`) et l'utiliser dans le cadran et le message ; (B) documenter qu'une instance de moins de 32 Gio réduit le quota, et l'écrire au démarrage.
- Question au propriétaire : `day-left` rend aussi le maximum réel du jour (A), oui ou non ?

### ROBUSTESSE-9 · Compteur de la part gratuite remis à zéro au redémarrage : dépassement prouvé
- Type : limite à ajouter
- Gravité : faible
- Où : `server/internal/share/gratuit.go:12-15` (limite documentée).
- Constat : serveur 20161 saturé (5 × 25 Mo, part gratuite 128 Mio), redémarré : un nouvel envoi gratuit de 25 Mo passe aussitôt ; le tableau de bord montre ensuite 157 Mo de partages, tous gratuits, au-delà des 134 Mo de la part gratuite. Chaque redémarrage (maintenance, plantage, mise à jour) rouvre toute la part gratuite pendant jusqu'à 30 h.
- Pourquoi c'est un problème : la garantie « le payant reste servi » ne tient plus après une mise à jour un jour de forte demande ; plusieurs redémarrages rapprochés peuvent remplir le disque de gratuit.
- Proposition : (A, recommandé) au démarrage, compter prudemment comme gratuits tous les partages finalisés repris (taille du fichier, échéance connue) : on surestime le gratuit, jamais le contraire, sans écrire la formule sur disque ; (B) garder la limite documentée et l'écrire dans le README d'exploitation.
- Question au propriétaire : compter tous les partages repris comme gratuits après un redémarrage (A), oui ou non ?

### ROBUSTESSE-10 · Budget de lecture épuisé et « trop de retours » : 429 alors que l'état est définitif (et Retry-After 60 trompeur)
- Type : à repenser
- Gravité : faible
- Où : `server/internal/api/api.go:1003` (`budget` → `writeRetry(…, 60 s)`) et `reopen_limit` (429 sans délai).
- Constat : partage de 2 Mo sans mot de passe, déverrouillé une fois par curl, puis `GET /api/shares/segments/0` répété : 3 réponses 200, puis `429 {"error":"budget","retry_after_s":60}` avec `Retry-After: 60` ; 30 minutes plus tard la réponse serait la même (le commentaire du code le dit : « le budget ne se recharge pas »). L'octroi rejoué : 20 fois 200 puis `429 {"error":"reopen_limit"}`, définitif aussi.
- Pourquoi c'est un problème : un client générique (app, bibliothèque HTTP avec reprise automatique) attendra 60 s et recommencera sans fin ; 429 dit « trop vite », pas « plus jamais ».
- Proposition : (A, recommandé) répondre 403 (comme `egress_limit`, définitif) sans `Retry-After` pour `budget` et `reopen_limit`, le site gardant son traitement par code ; (B) garder 429 mais retirer `Retry-After` et l'écrire dans le contrat d'API des apps.
- Question au propriétaire : passer `budget` et `reopen_limit` en 403 définitif (A), oui ou non ?

### ROBUSTESSE-11 · Téléchargement pendant une coupure du serveur : vitesse et « encore 1 s » figés, aucun signal de connexion perdue
- Type : à repenser
- Gravité : faible
- Où : écran « Contenu » du destinataire, barre de téléchargement.
- Constat : `scripts-robustesse/redemarrage-ouverture.js` : fichier de 43 Mo, serveur arrêté (SIGTERM) à 74 %, relancé 4 s plus tard. Pendant la coupure, la barre affiche toujours « 0 / 1 · 32 Mo / 43 Mo · 72 Mo/s · encore 1 s » (`captures/robustesse/ouverture-redemarrage-pendant.png`). Après la relance, le téléchargement reprend et le fichier reçu est identique octet pour octet (bonne nouvelle). Côté envoi, la même coupure affiche « Connexion perdue. Nouvel essai dans 4 s… L'envoi est conservé encore 13 min sans connexion. » Trois paires « pause / arrêt » sont visibles en même temps (barre globale, groupe « Autres », ligne du fichier).
- Pourquoi c'est un problème : le destinataire croit que tout va bien (« encore 1 s ») alors que rien n'avance ; incohérent avec l'écran d'envoi.
- Proposition : (A, recommandé) afficher « Connexion perdue, nouvel essai… » et masquer débit et temps restant quand aucun octet n'arrive depuis plus de 3 s, comme à l'envoi ; (B) ne garder qu'une paire de commandes (barre globale) quand un seul fichier est en cours.
- Question au propriétaire : même message « Connexion perdue » au téléchargement qu'à l'envoi (A), oui ou non ?

### ROBUSTESSE-12 · Bandeau de maintenance coincé dans la moitié gauche de l'écran sur ordinateur, et texte incomplet
- Type : texte
- Gravité : faible
- Où : bandeau du haut de toutes les pages (1440 px) pendant une annonce.
- Constat : fichier `donnees-20160/maintenance` écrit au format v1 (annonce dans 30 min, 45 min, avance 10). Sur ordinateur, le bandeau n'occupe que les 560 premiers pixels (fond beige ou gris jusqu'à x = 560, vide à droite), texte centré dans cette moitié : `captures/robustesse/maintenance-annonce-1440-light.png`, `maintenance-envoi.png`. Téléphone : correct (`maintenance-annonce-390-dark.png`). Le texte dit « Les nouveaux envois seront fermés à partir de 10 h 29 » alors que le serveur ferme aussi la création de salons, l'inscription et les commandes (maintenance.go, en-tête).
- Pourquoi c'est un problème : rendu cassé sur ordinateur ; quelqu'un qui veut créer un salon ou un compte n'est pas prévenu.
- Proposition : (A, recommandé) bandeau sur toute la largeur (`width: 100%` / sortie de la grille de l'en-tête) ; texte « Les nouveaux envois, salons et comptes seront fermés à partir de 10 h 29 » ; (B) garder le texte court mais ajouter un lien « Détails » vers « État du service ».
- Question au propriétaire : élargir le texte du bandeau aux salons et comptes (A), oui ou non ?

### ROBUSTESSE-13 · « État du service » : « Paiement des offres · Fonctionne » alors qu'aucune offre n'est en vente
- Type : texte
- Gravité : faible
- Où : `/status`, `server/internal/api/maintenance.go` (`offres.paiement` = service de paiement présent).
- Constat : serveur d'essai (paiement activé, sans clé OxaPay : offres « Bientôt ») : la page « État du service » dit « Paiement des offres · Fonctionne » (`captures/robustesse/etat-sature-1440-light.png`), alors que `GET /api/payment` rend `vente: "bientot"` et qu'aucun achat n'est possible.
- Pourquoi c'est un problème : information contradictoire entre deux pages publiques ; une personne qui ne trouve pas comment payer croit à une panne de son côté.
- Proposition : (A, recommandé) état `paiement` = `ferme` (« Pas encore ouvert », comme les appels) tant qu'aucun moyen de paiement n'est configuré ; (B) libellé « Bientôt ».
- Question au propriétaire : afficher « Pas encore ouvert » pour le paiement tant que la clé OxaPay manque (A), oui ou non ?

### ROBUSTESSE-14 · Cadran des salons : « 0 · Salons ouverts » quand un salon est ouvert
- Type : texte
- Gravité : faible
- Où : `/room/new`, cadran (`web/src/ui/capacites.ts`, `cadranSalons`).
- Constat : compte gratuit avec un salon ouvert : gros chiffre rouge « 0 », libellé « Salons ouverts », sous-ligne « 1 ouvert sur 1 » (`captures/robustesse/salon-boucle-1.png`). Sans salon : « 1 · Salons ouverts · 0 ouvert sur 1 » (`salon-boucle-5.png`).
- Pourquoi c'est un problème : le chiffre est le nombre restant mais le libellé dit « ouverts » : lu d'un coup d'œil, « 0 salons ouverts » est le contraire de la vérité. Accord aussi faux pour « 1 Salons ».
- Proposition : (A, recommandé) libellé « Salons disponibles » (ou « Salon restant / Salons restants » selon le nombre) ; (B) afficher le nombre ouvert en gros et « sur 1 » à côté.
- Question au propriétaire : libellé « restant(s) » sous le chiffre (A), oui ou non ?

### ROBUSTESSE-15 · Limite « 5 nouveaux salons par jour » sans chiffre ni explication du réseau partagé
- Type : texte
- Gravité : faible
- Où : `/room/new`, refus 429 `limit` (`handlers_salon.go:197`).
- Constat : après 5 créations/destructions dans la journée depuis une même connexion, 6ᵉ essai : « Trop de nouveaux salons depuis cette connexion. Réessayez dans 13 h 07. » (`captures/robustesse/salon-boucle-5.png`), après le calcul anti-robot (27 s pour la 5ᵉ création). Le message des partages, lui, donne les chiffres et explique que « les appareils d'une même box ou d'un même réseau comptent ensemble » ; celui de l'inscription aussi (« Trop de comptes créés depuis cette connexion aujourd'hui. Les appareils d'une même box… »).
- Pourquoi c'est un problème : la personne ne sait pas combien elle peut en créer, ni qu'un proche sur la même box a pu consommer la limite ; le bouton reste cliquable ensuite (même défaut que ROBUSTESSE-3).
- Proposition : (A, recommandé) « Limite de 5 nouveaux salons par jour depuis cette connexion (les appareils d'une même box comptent ensemble). Réessayez dans 13 h 07. » et bouton désactivé jusqu'à l'heure dite ; (B) garder le texte, désactiver seulement le bouton.
- Question au propriétaire : donner le chiffre 5 dans le message (A), oui ou non ?

### ROBUSTESSE-16 · Une seule personne déclenche l'alerte « signalements » du propriétaire en une minute, en signalant ses propres partages
- Type : limite à ajouter
- Gravité : faible
- Où : `server/internal/api/api.go:296` (`reportCounter`, seuil 5 par heure, sans distinction d'auteur) ; `share/report.go:169` (voix dédupliquées par partage seulement) ; `deploy/alerte.sh:183` (courriel « au moins 5 signalements dans l'heure »).
- Constat : 5 notes envoyées par le site (`liens-signal.txt`), puis pour chacune `unlock` et `POST /api/shares/destroy` avec `reason:"report"` (curl, clés dérivées du lien par `scripts-robustesse/cles.js`) : chaque réponse `{"detruit":1}`, et `/healthz` passe de `"reports_alert":false` à `"reports_alert":true`. Ici depuis 5 connexions, mais la déduplication n'existe que par partage : une seule connexion suffit (lecture de code). Coût total : environ une minute.
- Pourquoi c'est un problème : courriel d'alerte provoqué à volonté (une fois par heure), qui use l'attention du propriétaire et noie un vrai signalement.
- Proposition : (A, recommandé) compter pour l'alerte les signalements de connexions distinctes dans l'heure (clés pseudonymisées du jour déjà disponibles, `limits.Connexion`), par exemple au moins 3 connexions ; (B) ne pas compter le signalement d'un partage créé depuis la même connexion le même jour (compteur en mémoire, jamais écrit).
- Question au propriétaire : l'alerte exige des signalements venus d'au moins 3 connexions différentes (A), oui ou non ?

### ROBUSTESSE-17 · Recharger la page d'un salon (F5) fait sortir : « Lien incomplet »
- Type : à repenser
- Gravité : faible
- Où : page du salon après entrée (zone salon, vu pendant l'essai de redémarrage).
- Constat : créatrice entrée dans son salon, un message envoyé ; serveur arrêté (SIGTERM) puis relancé : « Connexion perdue. Reconnexion… », puis reprise sans perte (le message tapé pendant la coupure part après le retour : bon point). En revanche un simple rechargement de la page affiche « Lien incomplet · Ouvrez le lien d'invitation complet que l'on vous a envoyé… redonnez le mot de passe » (`captures/robustesse/salon-redemarrage-recharge.png`), car le fragment est retiré de l'adresse après l'entrée.
- Pourquoi c'est un problème : un rechargement (ou un navigateur mobile qui recharge l'onglet en arrière-plan) éjecte la personne ; avec un compte, elle doit retrouver le lien et le mot de passe alors que « Salons » les connaît.
- Proposition : (A, recommandé) avec un compte connecté, proposer sur cet écran « Rouvrir depuis Mes salons » (bouton vers `/rooms`) ; (B) garder le fragment en mémoire de session (`sessionStorage`, effacé à la fermeture de l'onglet) le temps de l'onglet, si la règle de confidentialité le permet.
- Question au propriétaire : ajouter « Rouvrir depuis Mes salons » sur l'écran « Lien incomplet » quand un compte est connecté (A), oui ou non ?

### ROBUSTESSE-18 · Attente due à la limite de 60 requêtes par minute : rien ne l'explique (« Lecture du partage… », « Préparation des clés · en cours »)
- Type : à repenser
- Gravité : moyenne
- Où : page d'ouverture d'un lien (`/s#l…`) et écran d'envoi, quand la connexion a déjà fait 60 requêtes dans la minute (`limits.RequestsPerMin`, fenêtre fixe alignée sur la minute).
- Constat : 60 requêtes `GET /api/status` depuis une connexion (curl, `X-Shh-Client-IP`), puis ouverture d'un lien depuis la même connexion : `meta` reçoit `429 {"error":"limit","retry_after_s":36}` et la page reste sur « Un partage chiffré vous attend · Lecture du partage… » sans rien d'autre pendant toute l'attente (`captures/robustesse/ouvrir-limite2-chargement.png`) ; le bouton « Ouvrir » n'apparaît qu'au bout de 26 à 40 s. À l'envoi, même situation : « Préparation des clés · en cours » pendant 50 s (`captures/robustesse/envoi-limite-attente.png`), envoi réussi au bout de 57 s. Le site attend correctement (aucune erreur), mais la cause n'est jamais dite. En IPv4, toutes les personnes derrière une même box ou un même réseau (bureau, wifi public, opérateur mobile qui partage ses adresses) partagent ces 60 requêtes.
- Pourquoi c'est un problème : une attente muette de 30 à 60 s ressemble à une panne ; la personne recharge, ce qui consomme encore des requêtes.
- Proposition : (A, recommandé) quand une requête reçoit 429 `limit` avec plus de 3 s d'attente, afficher « Beaucoup de requêtes depuis votre réseau : reprise dans 36 s » avec un décompte (envoi et ouverture), sans nouvel essai avant l'heure dite ; (B) en plus, ne plus compter `GET /api/status` (réponse publique identique pour tous) dans les 60 requêtes, ou lui donner sa propre limite.
- Question au propriétaire : afficher un décompte « reprise dans N s » sur les attentes de limite (A), oui ou non ?

