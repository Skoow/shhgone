# Constats — zone appels (5 décembre 2026)

## Couvert

- Serveur sans relais (port 20180) : boutons d'appel, messages, route `/api/rooms/call`, ordinateur et téléphone 390 px en thème clair.
- Relais TURN local mis en route en reproduisant la méthode de `web/ui-e2e/appel.spec.ts` : binaire `shhcheck` construit depuis `deploy/shhcheck` (hors dépôt, dans `scripts-appels/`), `SHH_TURN_IP=192.0.2.2` (adresse de la machine hors boucle locale, donnée explicitement), port 20189, ports relayés 49500-49700, secret 0600 hors du dossier de données ; serveur 20181 avec `SHH_TURN_URLS=turn:192.0.2.2:20189?transport=udp` et `SHH_TURN_SECRET_FILE`. Les appels marchent alors vraiment : paires de candidats « relay »/« relay », son et image reçus (faux micro et fausse caméra de Chromium).
- Appels gratuits (2 min, puis 30 min d'attente) à 2 et 3 personnes : choix de qui appeler, sonnerie, carte d'appel entrant (décrocher, refuser), « ne répond pas », rejoindre tard, coupure, messages, décompte, rechargement.
- Appels payants (accès offert Pro et Plus rangé par la vraie page, comme `web/ui-e2e/pass-helpers.ts`) : 402 puis lot de 10 jetons, rappel sans jeton, participant gratuit coupé à 2 min pendant que les payants restent, sonnerie d'un membre en attente.
- Appels directs Plus/Pro (menu ⋮ « Activer les appels directs ») : politique `all`, paire « host »/« host » entre deux directs, l'adresse de A présente dans le SDP reçu par B (voulu) ; un participant gratuit reste en relais (« relay »/« relay »).
- 7 membres en ligne : 6 sonneries, entrée des suivants, refus pour « complet », « Ajouter un participant », départ puis entrée.
- Écran d'appel : plein écran, réduit (barre au-dessus de la conversation, message écrit pendant l'appel), micro, caméra, haut-parleur, ajouter, raccrocher, anneau de parole, tuile caméra éteinte ; téléphone 390 px en thème clair à 2 et 4 en vidéo ; ordinateur en thème sombre ; anglais (après passage par `/en`).
- Robustesse : 3 × 30 Mo envoyés par un autre membre pendant l'appel (aucun effet sur l'appel), réseau du salon coupé 25 s et 50 s (`setOffline`), relais figé 25 s (SIGSTOP), rechargement en appel (invité et créateur), place reprise par un 2ᵉ onglet, exclusion en plein appel (fermeture immédiate, bien), appels croisés lancés en même temps (fusion correcte), appelant qui raccroche pendant la sonnerie (carte retirée aussitôt, bien), mode silencieux, limite de 20 demandes/heure, clavier, journaux (aucune adresse IP ni donnée d'appel dans `serveur-20181.log` ; relais sans journal).
- Scripts : `scripts-appels/s1` à `s13` ; sorties `sN.out` ; captures `captures/appels/`.

## Pas couvert (et pourquoi)

- Vrai Safari / iPhone, vrais micros et caméras, vraies sorties audio : impossibles ici (Chromium sans tête, périphériques factices).
- Le son lui-même (bips de fin, voix locale, sonnerie) : le navigateur sans tête n'a pas de sortie audio ; seule la logique est observée (espions sur `vibrate` et `createOscillator`).
- Une vraie coupure UDP : `setOffline` ne coupe que HTTP et WebSocket ; la coupure du média a été imitée en figeant le relais.
- Appel de 4 h (coupure et avertissement 10 min avant), fin du salon pendant un appel, changement de caméra (une seule caméra factice), Safari/WebKit (pas de faux micro) : trop longs ou impossibles ici.
- Temps de mise en relation à 6 : 5 participants liés en ~3 min, mais la machine était chargée (charge ≈ 14 sur 4 cœurs) : pas de conclusion.

---

### APPELS-1 · Un appel sans réponse consomme les 2 minutes gratuites et bloque tout le salon 31 minutes
- Type : à repenser
- Gravité : élevée
- Où : serveur `server/internal/api/handlers_salon_appel.go` (`appel`, branche `gratuit`) et `server/internal/salon/appels.go` ; site `web/src/salon/appel.ts` `rejoindre()` (la demande d'identifiants part avant que quiconque ait décroché).
- Constat : salon neuf, A (sans pass) appelle B en audio. La fenêtre gratuite s'ouvre dès la demande de A (`{"gratuit":true}` → `ttl_s:120`), alors que B n'a pas encore décroché. B ne répond pas : la sonnerie s'arrête après 30,5 s, A voit « Bob ne répond pas » et « Appel gratuit : encore 1:29 ». A raccroche à 1:04 : aussitôt, « Prochain appel gratuit dans ce salon dans 30:56 », boutons d'appel désactivés pour A. Aucun échange n'a eu lieu, mais le salon entier est bloqué plus de 30 minutes (script `scripts-appels/s2-gratuit.js`, sortie `s2.out` ; captures `s2-a-ne-repond-pas.png`).
- Pourquoi c'est un problème : un utilisateur ordinaire comprend « 2 minutes par appel » comme 2 minutes de conversation. Ici la sonnerie, l'attente d'un correspondant absent et un raccrochage rapide comptent comme un appel complet. Une fausse manœuvre (appel lancé par erreur, raccroché aussitôt) prive tout le salon d'appels pendant une demi-heure. Les pages Offres et Confidentialité disent « 2 minutes par appel ».
- Proposition : (1, recommandée) n'ouvrir la fenêtre gratuite qu'au premier décroché : l'appelant gratuit demande des identifiants de courte durée pour la sonnerie (par exemple 35 s, non comptées), et la vraie fenêtre de 2 min part quand un deuxième siège demande ses identifiants ; (2) si personne n'a rejoint quand l'appelant raccroche, rendre la fenêtre (le serveur annule `appelLibre` si un seul siège l'a demandée) ; (3) a minima, le dire dans la fenêtre « Qui appeler ? » : « Appel gratuit : 2 minutes à partir de maintenant, sonnerie comprise ».
- Question au propriétaire : la fenêtre gratuite doit-elle partir au premier décroché plutôt qu'au premier appel ? (oui/non)

### APPELS-2 · L'attente annoncée « 30 minutes » s'affiche à 30:56 ou 30:06
- Type : texte
- Gravité : faible
- Où : `server/internal/salon/appels.go` (attente comptée depuis la fin de la fenêtre, pas depuis le raccrochage) ; message `salon.appel.attente`.
- Constat : après un raccrochage à 1:04, le décompte affiche « 30:56 » ; un membre qui tente de rejoindre à 1:52 reçoit `retry_after_s: 1809` et voit « 30:06 ». La règle partout écrite est « puis 30 minutes d'attente ».
- Pourquoi c'est un problème : un chiffre supérieur à la règle annoncée fait croire à une erreur ; l'attente réelle après raccrochage peut aller jusqu'à 32 minutes.
- Proposition : (1) dire dans le texte « puis 30 minutes d'attente après la fin des 2 minutes » ; (2) compter l'attente depuis le dernier départ de l'appel gratuit si on garde la règle actuelle.
- Question au propriétaire : faut-il garder « 30 min après la fin de la fenêtre de 2 min » (texte à préciser) plutôt que « 30 min après le raccrochage » ? (A : garder et préciser / B : compter depuis le raccrochage)

### APPELS-3 · Rejoindre un appel gratuit en cours peut échouer sans dire pourquoi, après avoir demandé micro et caméra
- Type : illogique
- Gravité : moyenne
- Où : `web/src/salon/appel.ts` `rejoindre()` (micro et caméra demandés avant les identifiants du relais) ; `web/src/routes/salon/Appel.svelte` l. 223-242.
- Constat : appel gratuit en cours entre A et B (« Appel en cours (2) », bouton « Rejoindre » actif chez C). C clique « Rejoindre » à 1:52 : le site prend le micro, le serveur répond 429 `appel_attente` (moins de 10 s restantes), C voit seulement « Prochain appel gratuit dans ce salon dans 30:06. Avec Plus ou Pro, appelez sans limite. » alors que le bandeau « Appel en cours (2) » et ses boutons « Rejoindre » sont toujours affichés juste en dessous (capture `s3-c-rejoindre-tard.png`). Rien ne dit que l'appel en cours est gratuit et sur le point de finir, ni pourquoi C ne peut pas y entrer.
- Pourquoi c'est un problème : la personne voit un appel en cours, est refusée, et lit un message qui parle d'un « prochain appel » ; sur un vrai navigateur, elle a d'abord dû accepter la demande d'accès au micro (et à la caméra) pour rien.
- Proposition : (1) demander les identifiants du relais avant `getUserMedia` (aucune autorisation demandée si l'appel est refusé) ; (2) message dédié : « Cet appel gratuit se termine dans quelques secondes : impossible de le rejoindre. Prochain appel gratuit dans 30:06. » ; (3) dans le bandeau « Appel en cours », montrer le temps gratuit restant connu (diffusé dans `appel_present` ou déduit), et désactiver « Rejoindre » sous 10 s.
- Question au propriétaire : faut-il demander les identifiants du relais avant le micro et la caméra ? (oui/non)

### APPELS-4 · On ne voit pas quand un autre participant a coupé son micro
- Type : illogique
- Gravité : moyenne
- Où : `web/src/routes/salon/Appel.svelte` l. 285 (icône « muet » seulement sur sa propre tuile) ; message `appel_present` (`engine/salon/src/message.rs`) qui ne porte que `video`.
- Constat : appel A–B ; B coupe son micro et éteint sa caméra. Chez A, la tuile de B montre l'initiale (caméra éteinte) mais aucune icône de micro coupé (capture `s3-a-b-muet.png`) ; seule ma propre tuile affiche l'icône.
- Pourquoi c'est un problème : dans un appel, « tu es en muet » est la première chose qu'on vérifie. Sans indicateur, A croit à une panne de son.
- Proposition : (1) ajouter un champ facultatif `micro` (booléen) à `appel_present`, renvoyé aussitôt à chaque bascule (vecteurs communs à régénérer pour les apps) ; (2) à défaut, déduire « muet » côté réception d'une piste audio silencieuse (moins fiable).
- Question au propriétaire : ajoute-t-on l'état du micro au message `appel_present` ? (oui/non)

### APPELS-5 · Sans relais, les boutons d'appel grisés ne s'expliquent que par une bulle de survol, invisible au doigt
- Type : mobile
- Gravité : faible
- Où : `web/src/routes/salon/Conversation.svelte` l. 816-819 (`title="Appels bientôt disponibles"`, texte `sr-only`).
- Constat : serveur sans `SHH_TURN_URLS` : les deux boutons sont `disabled`, l'explication n'existe que dans `title` (survol à la souris) et un texte réservé aux lecteurs d'écran. Au téléphone (390 px), toucher le bouton grisé ne fait rien et n'affiche rien (capture `s1-sans-relais-tel-clair.png`). Pendant ce temps, la page Offres, le menu Compte (« Appels audio et vidéo de 2 minutes ») et la vitrine du salon annoncent les appels.
- Pourquoi c'est un problème : la personne ne sait pas si c'est une panne, un manque d'autorisation ou une offre à acheter.
- Proposition : (1) bouton non désactivé (`aria-disabled`) qui, touché, affiche une bulle « Les appels ne sont pas encore ouverts sur ce service » ; (2) masquer les boutons quand `calls:false`, et masquer la ligne « Appels » des offres et du compte quand le serveur n'a pas de relais.
- Question au propriétaire : sans relais, faut-il masquer les boutons d'appel plutôt que les griser ? (A : masquer / B : griser avec un message au toucher)

### APPELS-6 · Les pages Offres et Confidentialité parlent de « 2 minutes par appel » et disent que les autres « n'ont besoin d'aucune offre pour vous rejoindre »
- Type : texte
- Gravité : moyenne
- Où : `web/src/routes/pages/content.ts` l. 464 (fr) et 955 (en) ; `offers.cmp.callsFree` « {min} min par appel » ; `offers.calls.libre`.
- Constat : la règle réelle (prouvée par APPELS-1 et APPELS-3) est « une fenêtre de 2 minutes par salon, ouverte par la première demande, partagée par tous les gratuits, puis 30 min d'attente pour tout le salon ». Un membre gratuit qui rejoint un payant est coupé à la fin de la fenêtre (ou refusé s'il arrive pendant l'attente), alors que la page dit qu'il n'a « besoin d'aucune offre pour vous rejoindre ».
- Pourquoi c'est un problème : le texte promet plus que le service ; l'abonné Plus croit pouvoir appeler sans limite des amis gratuits.
- Proposition : (1) écrire « Gratuit : 2 minutes d'appel par salon, partagées par les participants sans offre, puis 30 minutes d'attente. Avec Plus ou Pro, vous restez sans limite ; les participants sans offre sont soumis à la règle gratuite. » ; (2) dire la même chose dans l'écran d'appel du payant quand un gratuit est coupé (« Bob a été coupé : appel gratuit terminé pour lui »).
- Question au propriétaire : valide-t-on ce nouveau texte (« 2 minutes d'appel par salon, partagées ») ? (oui/non)

### APPELS-7 · L'appel est déclaré « complet » à 5 participants, pas à 6
- Type : bug
- Gravité : élevée
- Où : `web/src/salon/appel.ts` l. 285 : `if (this.#presents.size >= APPEL_MAX - 1)` ; test `web/src/salon/appel.test.ts` l. 581-588 (« le septième est refusé » avec seulement 5 présents simulés).
- Constat : 7 membres en ligne, tous Pro (`scripts-appels/s5-six.js`, sortie `s5.out`). A appelle « Tout le monde » ; B, C, D, E décrochent l'un après l'autre (5 dans l'appel). F décroche : il n'entre pas (aucune demande d'identifiants envoyée). G voit « Appel en cours (5) », clique « Rejoindre » et lit « L'appel est complet (6 participants au plus). » (capture `s5-g-complet.png`). `#presents` ne compte que les autres participants (pas soi) : avec 5 présents, l'arrivant serait le 6ᵉ, mais il est refusé. Le test unitaire valide ce comportement en le décrivant comme le refus du 7ᵉ.
- Pourquoi c'est un problème : la limite annoncée (6) n'est jamais atteinte ; le message affirme « 6 au plus » à quelqu'un qui voit « Appel en cours (5) ». La limite côté connexions (`#paires.size < APPEL_MAX - 1`, l. 650) est, elle, juste.
- Proposition : (1) `if (this.#presents.size >= APPEL_MAX)` à l'entrée, et corriger le test (5 présents : entrée acceptée ; 6 présents : refus) ; (2) ajouter au test de bout en bout un appel à 6 réels.
- Question au propriétaire : confirme-t-on que la limite est 6 personnes en tout, l'arrivant compris ? (oui/non)

### APPELS-8 · « Qui appeler ? » et « Ajouter à l'appel » font sonner plus de personnes qu'il n'y a de places
- Type : limite à ajouter
- Gravité : moyenne
- Où : `web/src/routes/salon/ChoixAppel.svelte` ; `Appel.svelte` l. 36-41 (`candidats`).
- Constat : avec 6 autres membres en ligne, « Qui appeler ? » coche « Tout le monde » par défaut et fait sonner les 6 (capture `s5-a-choix-6.png`, « Ça sonne chez Bob… Chloe… David… Emma… Farid… Gina… »), alors qu'au plus 5 peuvent entrer. Avec 5 personnes dans l'appel, « Ajouter à l'appel » propose encore « Tout le monde, Farid, Gina ». Ceux qui décrochent en trop reçoivent « L'appel est complet » ; l'appelant ne le voit pas (A n'a aucun retour pour F).
- Pourquoi c'est un problème : faire sonner quelqu'un pour lui dire ensuite « complet » est frustrant, et dans un salon de 20 places la situation est courante.
- Proposition : (1) limiter les cases cochables au nombre de places restantes (6 − participants), avec la phrase « 5 places dans l'appel : choisissez au plus 5 personnes » ; « Tout le monde » remplacé par « Les 5 premiers » ou désactivé au-delà ; (2) désactiver « Ajouter » et « Rejoindre » quand l'appel est plein, avec « Appel complet (6/6) ».
- Question au propriétaire : faut-il empêcher de faire sonner plus de personnes que de places restantes ? (oui/non)

### APPELS-9 · Un membre en attente gratuite reçoit la sonnerie avec « Décrocher » grisé, et l'appelant lit « ne répond pas »
- Type : illogique
- Gravité : moyenne
- Où : `web/src/routes/salon/Appel.svelte` l. 210 (`disabled={attente > 0}`) ; affichage chez l'appelant (`salon.appel.appele.absent`).
- Constat : A (Pro) et B (Pro) en appel ; C (sans pass) a été coupé à 2 min et attend 30 min. A clique « Ajouter un participant » → C. Chez C : la carte « Alice vous appelle » s'affiche, sonne et vibre 30 s, mais « Décrocher » est grisé, sans aucune explication sur la carte (capture `s4-c-sonnerie-pendant-attente-tel.png`). Chez A : « Ça sonne chez Chloe… » puis « Chloe ne répond pas ».
- Pourquoi c'est un problème : faire sonner quelqu'un qui ne peut pas répondre n'a aucun sens ; l'appelant croit à un refus ou une absence.
- Proposition : (1) chez l'appelé en attente : pas de sonnerie ni de vibration, une ligne discrète « Alice vous appelle : appel gratuit possible dans 28:10 » avec le lien vers les offres, et `appel_refus` envoyé automatiquement ; (2) chez l'appelant, « Chloe ne peut pas rejoindre pour l'instant (appel gratuit en attente) » (nouveau motif dans `appel_refus`, à ajouter aux vecteurs communs).
- Question au propriétaire : un membre en attente doit-il refuser automatiquement l'appel, sans sonnerie ? (oui/non)

### APPELS-10 · Le participant payant ne sait pas pourquoi un participant gratuit disparaît à 2 minutes
- Type : texte
- Gravité : faible
- Où : `web/src/routes/salon/Appel.svelte` (aucun message chez les autres) ; `web/src/salon/appel.ts` (la coupure gratuite envoie un `appel_fin` ordinaire).
- Constat : A (Pro) et B (Pro) en appel avec C (gratuit). À 2:00, C est coupé ; chez A la tuile de C disparaît sans aucune mention (sortie `s4.out`, « A après coupure C » : « 2 dans l'appel … Bob »). Chez C : « Appel gratuit terminé : 2 minutes par appel ».
- Pourquoi c'est un problème : l'abonné croit à une panne ou à un départ volontaire, et ne comprend pas l'intérêt de dire à ses amis que l'appel gratuit est limité.
- Proposition : (1) ligne courte dans l'écran d'appel : « Chloe a quitté l'appel (fin de l'appel gratuit) » — demande un motif dans `appel_fin` (champ facultatif, vecteurs communs) ; (2) à défaut, « Chloe a quitté l'appel » pour tout départ, ce qui manque aussi aujourd'hui.
- Question au propriétaire : ajoute-t-on un motif facultatif à `appel_fin` (raccroché / fin du gratuit) ? (oui/non)

### APPELS-11 · « Couper les notifications » ne coupe pas la sonnerie ni la vibration des appels
- Type : illogique
- Gravité : moyenne
- Où : `web/src/salon/sons.ts` `sonnerieAppel()` (l. 110-131) n'interroge pas `vue.silence` ; `web/src/salon/salon.svelte.ts` l. 700.
- Constat : B règle « Couper les notifications » → « Toujours » (en-tête : « Notifications coupées »). A appelle B : en 5 s, B a reçu 3 vibrations `[300,150,300]` et 12 oscillateurs de sonnerie (espions sur `navigator.vibrate` et `createOscillator`, `scripts-appels/s7-divers.js`, sortie `s7.out`).
- Pourquoi c'est un problème : la personne qui a demandé le silence (réunion, nuit) est dérangée quand même ; rien ne dit que les appels font exception.
- Proposition : (1, recommandée) en silencieux, afficher la carte sans son ni vibration ; (2) ou garder la sonnerie mais l'écrire sous l'option : « Les appels sonnent toujours » ; (3) ajouter une case distincte « Couper aussi la sonnerie des appels ».
- Question au propriétaire : le mode silencieux doit-il aussi couper la sonnerie des appels ? (oui/non)

### APPELS-12 · Limite de 20 demandes par heure : message « Réessayez dans un moment » pour une attente d'une heure, et les 402 comptent
- Type : texte
- Gravité : moyenne
- Où : serveur `handlers_salon_appel.go` (`AllowAppel` compté avant tout, 402 compris) ; site `appel-offre.ts` (toujours `{}` d'abord) ; message `salon.appel.err.relais`.
- Constat : A (Pro) raccroche et relance un appel 19 fois : la 21ᵉ demande reçoit 429 `{"error":"limit","retry_after_s":3600}` et le site affiche « Appel indisponible pour l'instant. Réessayez dans un moment. » (capture `s8-a-limite.png`, sortie `s8.out`). Le même message sert à une panne du relais. Chaque entrée gratuite coûte 2 demandes (`{}` → 402, puis `{"gratuit":true}`), la première entrée payante aussi : un membre gratuit n'a donc que 10 essais par heure, reconnexions comprises.
- Pourquoi c'est un problème : « dans un moment » pour 60 minutes fait réessayer en boucle ; un réseau instable (plusieurs entrées) peut épuiser le quota sans abus.
- Proposition : (1) message dédié avec la durée du serveur : « Trop d'appels en peu de temps. Réessayez dans 58 min. » ; (2) ne pas compter une réponse 402 ni une demande d'un siège qui a déjà le droit payant ; (3) le site peut retenir « ce siège est gratuit » et envoyer `{"gratuit":true}` directement la fois suivante (sans pass sur l'appareil).
- Question au propriétaire : les réponses 402 doivent-elles cesser de compter dans les 20 demandes par heure ? (oui/non)

### APPELS-13 · Thème clair : le nom sur la tuile vidéo est presque illisible (texte foncé sur fond foncé)
- Type : accessibilité
- Gravité : moyenne
- Où : `web/src/routes/salon/Appel.svelte`, style de `.tuile .nom`.
- Constat : au téléphone en thème clair, `.nom` a `color: rgb(17,20,27)` sur `background: rgba(17,20,27,0.45)` posé sur l'image (sortie `s12.out`) : « Alice4daa (vous) », « Bob », « Chloe » se lisent à peine (captures `s12-a-quatre-video-tel-clair.png`, `s3-b-video-tel-clair.png`).
- Pourquoi c'est un problème : contraste très inférieur à 4,5:1 (WCAG AA) ; on ne sait plus qui est qui.
- Proposition : (1) garder le texte blanc sur fond sombre semi-transparent quel que soit le thème (l'image vidéo est la même en clair et en sombre) ; (2) ajouter un test axe sur l'écran d'appel en thème clair.
- Question au propriétaire : le nom sur la vidéo doit-il toujours être blanc sur fond sombre, quel que soit le thème ? (oui/non)

### APPELS-14 · Téléphone : à 4 en vidéo, les tuiles empilées en une colonne sont coupées en haut et en bas
- Type : mobile
- Gravité : moyenne
- Où : `web/src/routes/salon/Appel.svelte` (grille des tuiles à 390 px).
- Constat : 390 × 844, appel vidéo à 4 : quatre tuiles de 346 × 195 empilées ; la première commence à y = −19 (sous l'en-tête), la quatrième est coupée par les boutons (captures `s12-a-quatre-video-tel-clair.png`, `s12-a-haut-parleur-tel-clair.png`). On ne voit jamais tout le monde à la fois ; à 6 ce serait pire.
- Pourquoi c'est un problème : dans un appel de groupe au téléphone, on veut voir tous les visages sans faire défiler.
- Proposition : (1) grille 2 × 2 dès 3 participants au téléphone (2 × 3 à 5-6), tuiles en 3:4 ; (2) sa propre image en vignette flottante dans un coin, pour laisser la place aux autres.
- Question au propriétaire : passe-t-on à une grille 2 colonnes au téléphone dès 3 participants ? (oui/non)

### APPELS-15 · Au téléphone, les libellés « Haut-parleur » et « Ajouter » se touchent ; en réduit, les vignettes n'ont pas de nom
- Type : mobile
- Gravité : faible
- Où : `Appel.svelte`, barre des commandes et barre réduite.
- Constat : à 390 px, les cinq boutons ronds tiennent mais « Haut-parleur » déborde et colle « Ajouter » (« Haut-parleurAjouter », captures `s3-b-video-tel-clair.png`, `s6-b-hors-ligne-tel.png`). En réduit (ordinateur), la barre montre deux pastilles vidéo de 30 px sans nom ni initiale (capture `s4-b-reduit-ordi.png`) : impossible de savoir qui est là, ni qui parle.
- Pourquoi c'est un problème : lisibilité et repérage dans l'appel.
- Proposition : (1) libellé court « Son » au téléphone (ou deux lignes centrées) ; (2) en réduit, initiale ou pseudo au survol et dans `aria-label`, et anneau de parole conservé.
- Question au propriétaire : remplace-t-on « Haut-parleur » par « Son » sous le bouton ? (oui/non)

### APPELS-16 · Échap dans « Ajouter à l'appel » ferme la fenêtre ET réduit l'appel
- Type : bug
- Gravité : faible
- Où : `web/src/routes/salon/Appel.svelte` l. 74-77 (écoute globale de `keydown` « Escape » → `reduit = true`).
- Constat : en plein écran, « Ajouter un participant » puis Échap : la fenêtre se ferme et l'écran d'appel passe en barre réduite (`s13.out` : « après Échap sur Ajouter : dialog 0 réduit ? 1 » ; aussi observé dans `s12.out`).
- Pourquoi c'est un problème : un seul Échap fait deux choses ; l'utilisateur au clavier perd l'écran d'appel sans le vouloir.
- Proposition : ignorer Échap quand un `dialog[open]` est ouvert ou que l'événement a déjà été traité (`e.defaultPrevented`), ou écouter Échap sur la section de l'appel seulement.
- Question au propriétaire : aucune (correction évidente) — la corrige-t-on ? (oui/non)

### APPELS-17 · L'appel entrant n'est pas annoncé aux lecteurs d'écran, et le focus ne suit pas l'entrée dans l'appel
- Type : accessibilité
- Gravité : moyenne
- Où : `Appel.svelte` l. 202-219 (carte `role="alertdialog"` volontairement sans focus) ; aucune `announce()` dans `Appel.svelte` ni `appel.ts` (vérifié par recherche).
- Constat : pendant la sonnerie, `document.activeElement` reste `<body>` ; après « Décrocher », toujours `<body>` (`s7.out`). Un `alertdialog` qui apparaît sans recevoir le focus n'est pas lu par la plupart des lecteurs d'écran ; aucune annonce polie non plus pour « X vous appelle », « X a rejoint l'appel », « X a quitté l'appel », « Appel gratuit : 15 secondes ».
- Pourquoi c'est un problème : une personne aveugle n'a que la sonnerie (et rien si le mode silencieux s'en mêlait) ; elle ne sait pas qui appelle ni comment atteindre « Décrocher ».
- Proposition : (1) `announce("Alice vous appelle, appel vidéo. Décrocher ou Refuser.")` à l'arrivée de la sonnerie, sans voler le focus ; (2) raccourci clavier documenté (par exemple Alt+D / Alt+R) ou focus sur la carte si le focus était sur `<body>` ; (3) après « Décrocher », focus sur « Couper le micro » ; annonces polies pour arrivées et départs.
- Question au propriétaire : faut-il annoncer l'appel entrant au lecteur d'écran sans prendre le focus ? (oui/non)

### APPELS-18 · Bouton « Haut-parleur » toujours affiché, contrairement à la conception, et inutile sur la plupart des téléphones
- Type : illogique
- Gravité : faible
- Où : `Appel.svelte` l. 124-139 et 336-339 ; conception des appels §5.1 (« sortie du son (seulement si le navigateur sait la changer et qu'il y a au moins deux sorties) »).
- Constat : le bouton est toujours là. Sur ordinateur avec trois sorties, il s'appelle « Sortie du son : Fake Default Audio Output (changer) » et passe à la suivante à chaque clic, sans liste (`s13.out`). Avec moins de deux sorties (cas d'un iPhone et de nombreux Android), le code affiche seulement pendant 5 s : « Ce navigateur ne laisse pas choisir la sortie du son : changez-la dans les réglages de l'appareil » (lecture de code ; l'avis n'a pas pu être capturé avec les périphériques factices).
- Pourquoi c'est un problème : un bouton « Haut-parleur » qui ne bascule pas le haut-parleur trompe ; le choix par clics successifs ne dit pas quelles sorties existent.
- Proposition : (1) appliquer la conception : bouton masqué sans `setSinkId` ou avec moins de deux sorties ; (2) sur ordinateur, menu listant les sorties ; (3) corriger la conception si l'on garde le bouton partout.
- Question au propriétaire : masque-t-on le bouton quand le navigateur ne peut pas changer la sortie ? (oui/non)

### APPELS-19 · Recharger ou fermer l'onglet en plein appel : aucune confirmation, et le rechargement fait sortir du salon
- Type : à repenser
- Gravité : moyenne
- Où : site, page du salon (pas de `beforeunload` pendant un appel) ; voir aussi CONV-1 et SALON-ACCES-3 (rechargement → « Lien incomplet »), dont c'est la conséquence côté appels.
- Constat : A (créateur, avec compte, Pro) recharge la page pendant un appel : aucune demande de confirmation ; A tombe sur « Lien incomplet » à `/room` (capture `s7-a-apres-reload.png`) et n'est pas revenu au salon en 60 s ; B voit A partir aussitôt (bon `pagehide`) et reste seul « En attente des autres participants… ». Même chose pour un invité (capture `s6-b-apres-reload-tel.png`). Recharger est le réflexe courant quand le son ou l'image se figent.
- Pourquoi c'est un problème : un geste banal coupe l'appel et le salon, et oblige à retrouver le lien et le mot de passe.
- Proposition : (1) `beforeunload` actif seulement pendant un appel (« Quitter la page coupera l'appel ») ; (2) régler CONV-1 (reprise après rechargement) ; (3) après reprise, proposer « Revenir dans l'appel en cours ».
- Question au propriétaire : ajoute-t-on une confirmation avant de quitter la page pendant un appel ? (oui/non)

### APPELS-20 · En plein écran d'appel, la perte de connexion au salon n'est pas montrée ; on lit « En attente des autres participants… »
- Type : illogique
- Gravité : moyenne
- Où : `Appel.svelte` (écran plein qui couvre le bandeau « Reconnexion… » du salon, voir CONV-16) ; présence perdue après 40 s (`PRESENCE_PERDUE_MS`).
- Constat : appel A–B (B au téléphone). B passe hors ligne (`context.setOffline`, qui coupe le WebSocket du salon) : pendant ~35 s rien ne change, puis chez les deux la tuile de l'autre disparaît purement et simplement. B, hors ligne, voit « 1 dans l'appel — En attente des autres participants… » sans aucun signe de coupure (capture `s6-b-hors-ligne-tel.png`) ; A voit B disparaître, sans « connexion perdue ». Au retour du réseau, la reprise est bonne (≈ 3 s). Par contraste, quand c'est le relais qui se fige (SIGSTOP 25 s), les deux voient bien « Bob · connexion perdue » puis « connexion… » et la reprise se fait en 2 s (`s9.out`) : ce cas-là est bien traité.
- Pourquoi c'est un problème : la personne coupée croit que les autres ont raccroché ; les autres croient qu'elle est partie.
- Proposition : (1) dans l'écran d'appel, bandeau « Connexion au salon perdue, reconnexion… » quand le WebSocket tombe ; (2) chez les autres, garder la tuile en « connexion perdue » jusqu'à l'expiration de la présence au lieu de la retirer sans mot.
- Question au propriétaire : montre-t-on l'état de connexion du salon dans l'écran d'appel ? (oui/non)

### APPELS-21 · Place reprise par un autre onglet en plein appel : les autres voient un fantôme « connexion perdue » pendant ~40 s
- Type : bug
- Gravité : faible
- Où : `web/src/salon/salon.svelte.ts` (fin « place reprise ») : l'appel est fermé sans `appel_fin`.
- Constat : B en appel avec A ; B ouvre le salon dans un 2ᵉ onglet. Le 1er onglet affiche « Fin du salon — Votre place a été reprise depuis un autre appareil ou un autre onglet » ; ses pistes micro et caméra sont bien arrêtées et la connexion fermée (bien). Mais A voit « Bob » lié, puis « Bob · connexion perdue », puis « connexion… » pendant ~40 s (`s11.out`), et le 2ᵉ onglet n'affiche pas l'appel en cours de A pendant ce temps (`s9.out`).
- Pourquoi c'est un problème : les autres attendent quelqu'un qui est parti ; le titre « Fin du salon » est faux (le salon continue).
- Proposition : (1) envoyer `appel_fin` avant de fermer quand la place est reprise (comme pour `pagehide`) ; (2) titre « Salon ouvert ailleurs » au lieu de « Fin du salon ».
- Question au propriétaire : envoie-t-on `appel_fin` dans ce cas ? (oui/non)

### APPELS-22 · Rester seul dans l'appel : aucune fin automatique, ni proposition de raccrocher
- Type : à repenser
- Gravité : faible
- Où : `web/src/salon/appel.ts` (« L'appel continue tant qu'il reste quelqu'un », conception §1).
- Constat : A raccroche ; B reste « 1 dans l'appel — En attente des autres participants… », durée qui court, micro et caméra allumés, relais occupé (jusqu'à 4 h en payant) (`s13.out`, `s4.out` « B après départ A »).
- Pourquoi c'est un problème : au téléphone, quand l'autre raccroche, l'appel se termine ; ici on laisse micro et caméra ouverts sans le savoir, et une allocation du relais est occupée.
- Proposition : (1) après le départ du dernier autre participant, bandeau « Tout le monde est parti — Raccrocher / Rester » et raccrochage automatique après 2 min seul ; (2) au minimum, son de fin et texte « Vous êtes seul dans l'appel ».
- Question au propriétaire : raccroche-t-on automatiquement après 2 minutes seul ? (oui/non)

### APPELS-23 · Avec Plus, le premier appel d'un salon dépense 10 jetons (100 Mo de partage) sans le dire
- Type : texte
- Gravité : faible
- Où : `web/src/salon/appel-offre.ts` (lot de 10 jetons) ; conception §5.1 et §8 (« pris sur la réserve des partages payants ») ; aucune mention dans `/pricing` ni dans l'écran d'appel (recherche dans `i18n/fr.ts`).
- Constat : à chaque premier appel d'un salon, la page envoie `{"jetons":[…10…]}` + `Authorization: PrivateToken` (sortie `s4.out`, demandes de A et B). Rien ne dit à l'abonné que ses appels consomment son volume de partage.
- Pourquoi c'est un problème : faible en volume (100 Mo sur 150 Go pour Plus), mais c'est un décompte invisible ; un abonné qui crée beaucoup de salons verra son volume baisser sans comprendre.
- Proposition : (1) une ligne sur `/pricing` : « Chaque salon où vous appelez compte 100 Mo de votre volume » ; (2) ou ne pas décompter (jeton dédié aux appels).
- Question au propriétaire : faut-il l'écrire sur la page Offres (A) ou ne plus décompter les appels du volume (B) ?

