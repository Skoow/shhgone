# Appels audio et vidéo du salon : conception

20 novembre 2026. Appels audio et vidéo à plusieurs dans le salon. Complète la spécification du salon v3 §8 (`2026-11-11-salon-v3-design.md`), qui posait les contraintes et renvoyait à ce document.

**État.** Codé et testé (moteur, serveur, site, relais). Sans rien à installer (21 novembre : « il ne faut pas que les utilisateurs aient quoi que ce soit à installer, il faut que cela marche directement ») : le relais TURN fait partie de notre image et `deploy.sh` le met en place (`deploy/README.md` §14). **Depuis le 2 décembre (D42-66)** : appels gratuits de 2 minutes puis 30 minutes d'attente, sans limite pour le siège qui a Plus ou Pro (§5.1). Les appels sont proposés dès que le relais est configuré, paiement ouvert ou non.

## 1. Ce que fait la fonction

- Dans un salon, deux boutons : « Appel audio » et « Appel vidéo ». Un seul appel par salon à la fois.
- **Appels fermés** (décision du propriétaire du 6 décembre, campagne d'essais, APPELS-5) : en production, les appels sont ouverts par défaut (`deploy/commun.sh` : `SHH_APPELS=1`, relais TURN de notre image tiré et configuré tout seul, vérifié par `deploy/etat.sh`). Les deux boutons ne restent grisés (`aria-disabled`, raison dite au toucher) que si l'exploitant coupe les appels (`SHH_APPELS=0`) ou sur un serveur d'essai sans relais ; leur texte est alors « Les appels sont fermés sur ce service pour le moment. » (EN « Calls are closed on this service for now. »), jamais « bientôt ». Pas d'appel direct sans relais ouvert à tous : il montrerait l'adresse IP de chacun aux autres ; il reste réservé aux appels directs Plus et Pro choisis explicitement.
- Les autres membres voient « Appel en cours (n) » et peuvent le rejoindre, avec ou sans caméra.
- Jusqu'à **6 participants**. Chacun peut couper son micro, allumer ou éteindre sa caméra, raccrocher. L'appel continue tant qu'il reste quelqu'un.
- La conversation écrite reste utilisable pendant l'appel.
- Rien n'est enregistré, nulle part.

## 2. Choix d'architecture

| Sujet | Choix | Raison |
|---|---|---|
| Transport | WebRTC, **maillage** : une connexion par paire de participants | Aucun serveur de média à écrire ni à exploiter ; suffisant jusqu'à 6. Les salons passent à 20 places (D42-102) mais un appel reste à 6 au plus (`APPEL_MAX`) : à 20 en maillage, 19 connexions par personne et 380 allocations du relais pour un seul appel |
| Chemin du média | **Toujours par notre relais TURN** (`iceTransportPolicy: "relay"`), pour tout le monde, gratuit comme Plus ou Pro, sans option. Les « appels directs » Plus/Pro du 5 décembre (menu ⋮, politique `"all"`) sont **retirés** : décision du propriétaire du 6 décembre (campagne d'essais, réponse finale sur les appels : « toujours avec relais, plus simple, pas de choix ») | Aucun participant ne voit l'adresse IP d'un autre (spec §39.3.1, salon v3 §8) ; un seul chemin à tester et à expliquer ; c'est le relais qui coupe les appels gratuits à 2 min |
| Chiffrement | **DTLS-SRTP** de bout en bout entre les deux navigateurs d'une paire | C'est celui de WebRTC : aucune crypto à nous |
| Authentification | L'empreinte DTLS de chacun voyage dans l'offre et la réponse, qui sont des **messages du salon chiffrés et signés par MLS** | Un intermédiaire (relais, serveur) ne peut pas substituer sa propre empreinte |
| Signalisation | Messages volatils du salon (`appel_present`, `appel_fin`, `appel_signal`) | Le serveur ne voit pas qui appelle qui ; rien n'est écrit sur disque |
| Relais | `shhcheck turn` dans notre image (bibliothèque pion/turn v4.1.4, épinglée), identifiants temporaires | Rien à installer ni à épingler en plus ; même image que le serveur ; le serveur Go ne relaie rien |

### 2.1 Écart avec la spécification du salon v3 §8

La v3 §8 écrivait : « chiffrés de bout en bout par SFrame (RFC 9605), avec une clé tirée de l'exporteur MLS ». **Ce document ne l'applique pas**, pour cette raison :

- SFrame sert quand un serveur de média (SFU) termine le DTLS : il faut alors une seconde couche de chiffrement. En maillage, le DTLS va d'un participant à l'autre et le relais TURN ne le termine pas : le média est déjà chiffré de bout en bout.
- L'ajouter demanderait une bibliothèque SFrame de plus (revue de chaîne d'approvisionnement), un Worker par flux et une API (`RTCRtpScriptTransform`) absente de certains navigateurs, sans gain de sécurité dans ce montage. **Corrigé le 29 décembre 2026 (D42-209)** : le gain existe, contre un enregistrement gardé jusqu'aux futurs ordinateurs quantiques ; le moteur dit déjà la clé, la couche reste à écrire avec les apps.
- `exporterSframe` reste dans le moteur, prêt pour le jour où un SFU remplacerait le maillage (plus de 6 participants).

**Conséquence à connaître :** la sécurité de l'appel repose sur l'authenticité des messages du salon. Qui est membre du groupe MLS peut appeler ; qui n'en est pas ne peut ni lire la signalisation ni se faire passer pour un membre.

## 3. Messages (moteur, `engine/salon/src/message.rs`)

Cinq sortes, toutes **volatiles** (relayées, jamais rangées) :

| Sorte | Champs (JSON) | Sens |
|---|---|---|
| `appel_present` | `c` (identifiant de l'appel, 16 octets), `video` (booléen), `muet` (facultatif, `true` seulement) | « Je suis dans cet appel », à l'entrée puis toutes les 15 s, et aussitôt quand le micro change (`muet` : micro coupé, APPELS-4) |
| `appel_fin` | `c`, `gratuit` (facultatif, `true` seulement) | « Je quitte cet appel » ; `gratuit` : parce que mon appel gratuit est fini (APPELS-10) |
| `appel_sonne` | `c`, `video` (booléen), `pour` (sièges appelés, croissants, sans doublon, 1 à 50, chacun ≤ 254) | « J'appelle ces sièges » (D42-67) : ça sonne chez eux seulement |
| `appel_refus` | `c`, `attente` (facultatif, `true` seulement) | « Je refuse cet appel » (D42-67) ; `attente` : refus automatique pendant l'attente des appels gratuits (n° 28, APPELS-9) |
| `appel_signal` | `c`, `pour` (siège, 0 à 254), `s` (`offre`, `reponse`, `glace`), `i`, `n`, `x` | Morceau `i` sur `n` d'une offre ou d'une réponse SDP (8 morceaux au plus), ou un candidat ICE (`n` = 1) |

Règles du moteur : `pour` d'`appel_sonne` croissant, sans doublon, de 1 à 50 sièges ≤ 254 ; `x` de 1 à 3 600 octets, ASCII imprimable et fins de ligne seulement ; `i` < `n` ; champs en trop refusés. Vecteurs communs : `engine/vectors/salon-v4.json` (21 cas « appel »), rejoués par le site.

**Drapeaux facultatifs (décision du propriétaire du 6 décembre, campagne d'essais n° 28 ; APPELS-4, APPELS-9, APPELS-10).** `muet`, `gratuit` et `attente` ne sont écrits que s'ils valent `true` ; à la lecture, absents ou `true` (tout autre valeur refusée). Un message sans drapeau est donc octet pour octet celui d'avant : les vecteurs existants ne changent pas. **Limite** : un client d'avant ce changement refuse un message qui porte un drapeau (champ en trop) ; tous les clients du site se mettent à jour ensemble, mais les apps (D42-20) devront lire ces champs dès leur première version. Vecteurs communs des trois drapeaux à ajouter (`engine/salon/tests/vecteurs.rs`, puis régénération) : pas encore faits.

Les apps natives utiliseront les mêmes messages : WebRTC existe sur iOS et Android (bibliothèque du système ou `flutter_webrtc`). Rien ici ne dépend du navigateur.

## 4. Déroulement (site, `web/src/salon/appel.ts`)

1. **Entrer.** Le droit d'appel est demandé **d'abord** (APPELS-3 : un appel refusé ne demande ni micro ni caméra) : `POST /api/rooms/call` sans jeton ; sur 402, avec un jeton d'appel si l'appareil a un pass ; sinon (ou refusé) la sonde gratuite, qui n'ouvre rien (§5.1). Puis le micro (et la caméra). Puis, en gratuit, les identifiants gratuits : tout de suite pour qui rejoint un appel où quelqu'un est déjà (ou décroche), **au premier décroché** pour qui lance l'appel (n° 8 : il fait sonner sans identifiants ; les offres reçues entre-temps sont gardées puis rejouées). Sans droit ou sans micro : pas d'appel, rien ne reste allumé. **Complet à 6, l'arrivant compris** (n° 28). Pendant l'attente de 30 minutes : boutons inactifs (`aria-disabled` : touchés, ils disent pourquoi, APPELS-5), décompte et lien vers `/pricing`.
2. **Se dire présent.** `appel_present` part aussitôt, puis toutes les 15 s. Un participant muet 40 s est retiré.
3. **Se connecter.** Entre deux sièges, **le plus petit numéro propose**, l'autre répond : jamais deux offres croisées. Une offre venue d'un siège plus grand est ignorée.
4. **Deux appels lancés en même temps.** Le plus petit identifiant l'emporte ; l'autre s'y rallie.
5. **Connexion perdue.** Le plus petit siège repropose : trois fois vite, puis à chaque présence redite.
6. **Départ ou exclusion du salon.** La connexion d'appel de ce siège est fermée aussitôt, sans attendre.
7. **Raccrocher.** `appel_fin`, connexions fermées, micro et caméra arrêtés. **Seul une minute** (n° 29) : le décompte s'affiche dès qu'on est seul et que plus personne ne sonne (« Seul dans l'appel : il se terminera dans 0:59 », dit aussi au lecteur d'écran), puis on raccroche ; il s'arrête dès que quelqu'un arrive. Recharger ou fermer l'onglet pendant l'appel demande confirmation (`beforeunload`, n° 9, APPELS-19). Place reprise par un autre onglet : les autres membres ferment aussitôt son appel (événement « reprise » du salon, APPELS-21).
8. **Sonnerie (D42-67).** Qui lance un appel choisit qui appeler parmi les membres en ligne (seuls eux reçoivent une trame volatile) : personne d'autre en ligne, l'appel part sans sonnerie ; une seule personne, elle sonne ; plusieurs, une liste à cocher, « Tout le monde » coché par défaut. Une fois dans l'appel, `appel_sonne` part pour ces sièges ; « Ajouter un participant » en renvoie un pendant l'appel (seulement pour ceux qui n'y sont pas). Chez l'appelé hors de l'appel : une carte au milieu du salon (qui appelle, sa photo, audio ou vidéo), sonnerie et vibration, « Décrocher » (vert : rejoindre, avec la caméra si l'appel est vidéo) ou « Refuser » (rouge : `appel_refus`). La sonnerie s'arrête après 30 s, ou si l'appelant raccroche ou part. **Sans réponse, l'appel raccroche** (décision du propriétaire, 30 décembre 2026) : quand plus personne ne sonne (30 s passées, ou refus de tous) et que personne n'est venu, l'appelant est raccroché tout de suite, micro et caméra arrêtés ; « … ne répond pas » ou « … a refusé l'appel » reste quelques secondes à l'écran, et le fil dit « Appel sans réponse » ou « Appel refusé ». Tant que quelqu'un sonne encore, l'appel ne raccroche pas. Qui décroche alors que l'appelant vient de raccrocher (micro encore en cours d'autorisation) lit « L'appel est terminé. », micro relâché. Chez l'appelant : « Ça sonne chez … », « … a refusé l'appel », « … ne répond pas », et une tonalité de retour d'appel tant qu'il est seul. Ceux qui ne sont pas appelés voient toujours « Appel en cours » et peuvent rejoindre. Le serveur ne voit ni qui appelle ni qui est appelé (messages chiffrés par MLS) ; les autres membres du groupe, eux, peuvent lire la liste `pour` (tout membre déchiffre tous les messages du salon). Ordre de la carte (D42-68) : « Décrocher » à gauche, « Refuser » à droite. Écran d'appel (D42-68) : boutons ronds de même taille, nommés dessous ; réduit, une barre au-dessus de la conversation (téléphone, photos, nombre, durée, Micro, Agrandir, Raccrocher).

**Campagne d'essais du 6 décembre (décisions du propriétaire n° 8, 9, 28, 29, 30).** On ne fait sonner que les **places restantes** (6 moins les présents, moins ceux qui sonnent déjà) : « Qui appeler ? » et « Ajouter » ne laissent pas cocher davantage, « Tout le monde » n'apparaît que si tout le monde tient ; « Rejoindre » et « Ajouter » sont inactifs quand l'appel est complet. Un membre **en attente des appels gratuits** (sans pass sur l'appareil) ne sonne pas : refus automatique avec `attente`, une ligne discrète chez lui (« X vous a appelé : appel gratuit possible dans … »), « X ne peut pas rejoindre pour le moment » chez l'appelant. Le **mode silencieux** du salon coupe aussi la sonnerie et la vibration des appels (la carte s'affiche, APPELS-11). Micro coupé des autres visible (APPELS-4). Départ montré quelques secondes, avec « fin de son appel gratuit » s'il y a lieu (APPELS-10). Appel entrant, arrivées, départs et raccroché proche dits au lecteur d'écran ; focus sur le micro après « Décrocher » (APPELS-17). Connexion au salon perdue dite dans l'écran d'appel (APPELS-20) ; un participant sans présence depuis 20 s est montré « connexion perdue » avant d'être retiré à 40 s. Nom des tuiles blanc sur fond sombre (APPELS-13), deux colonnes au téléphone dès 3 participants (APPELS-14), libellé « Son » (APPELS-15), Échap qui ferme une fenêtre ne réduit plus l'appel (APPELS-16).

Défense en profondeur sur les adresses IP : tout candidat qui n'est pas « relay » est jeté, à l'envoi comme à la réception, dans le SDP comme en candidat seul, même si le navigateur respecte déjà la politique « relais seulement ». Sans exception depuis le 6 décembre (appels directs retirés).

**Ajouts du 21 novembre** (aucun changement de message, de serveur ni de relais) :

- **Qui parle** : la tuile de qui parle s'allume. Le niveau du son déjà reçu (ou capté, pour soi) est mesuré dans le navigateur, 10 fois par seconde (`web/src/salon/parole.ts`) ; rien n'est envoyé ni gardé. Depuis le 9 décembre, sans Web Audio : le niveau vient des statistiques WebRTC que le navigateur tient déjà (`totalAudioEnergy` et `totalSamplesDuration` ; son reçu : `inbound-rtp`, notre micro : `media-source` d'une connexion établie, donc pas de halo pour soi quand on est seul). Sur iPhone, un `AudioContext` branché sur un flux d'appel peut changer la session audio et la sortie du son.
- **Caméra de face ou de dos** : bouton affiché quand l'appareil a plusieurs caméras. La nouvelle image est obtenue avant d'arrêter l'ancienne ; refusée ou absente, rien ne change. Image de face en miroir pour soi seulement.
- **Écran gardé allumé** pendant l'appel (Screen Wake Lock, repris au retour sur l'onglet).
- **Micro ou caméra arrêtés d'eux-mêmes** (débranchés, autorisation retirée, pris par une autre application) : sans micro, on quitte l'appel en le disant (`appel_fin`) et un message l'explique ; sans caméra, l'appel continue en audio et les autres le voient.
- **Onglet fermé** : on raccroche en le disant (`pagehide`), au lieu de laisser les autres attendre 40 s.

Apps natives : les mêmes comportements existent dans les API du système (niveau audio, choix de caméra, écran allumé) ; rien à changer au protocole.

**Son des autres participants (bogue du 9 décembre).** Deux iPhone (Chrome et Firefox sur iOS, donc deux WebKit) : l'appel se connectait, le halo « qui parle » s'allumait, mais aucun son. Cause (reproduite dans le WebKit de Playwright, banc `web/ui-e2e/appel-webkit.spec.ts`) : le son passait par un `<video>` caché dont le flux portait la piste audio **et** la piste vidéo, présente même caméra coupée (ligne vidéo toujours négociée), qui ne reçoit alors aucune image ; WebKit laisse cet élément à `readyState` 0 et `play()` ne se termine jamais. Le halo, mesuré à côté, ne dépendait pas de l'élément. Correction : chaque piste reçue va dans **un flux neuf à elle**, rempli avant d'être donné à l'écran (`Participant.son` et `Participant.image`, `web/src/salon/appel.ts`) ; le son de chaque participant est joué par un **`<audio>` à lui**, jamais muet, toujours monté (même écran réduit), lecture demandée par `play()` ; l'image par un `<video>` muet, seulement caméra allumée. Si le navigateur refuse la lecture sans geste (`NotAllowedError`), un bandeau « Le navigateur n'a pas lancé le son de l'appel. » avec **« Activer le son »** relance la lecture (`web/src/salon/appel-media.ts`). Rien ne change au relais (toujours obligatoire) ni au chiffrement DTLS-SRTP.

**Appel entrant pendant la saisie (9 décembre).** Si le clavier est ouvert, il se ferme : le champ de saisie actif perd le focus (`blur`), sans que le focus aille ailleurs ; la carte de l'appel reste annoncée au lecteur d'écran.

**Boutons à deux états (9 décembre).** Micro coupé et caméra allumée (`aria-pressed`) : enfoncés, le bouton devient plein (couleur du texte, icône de la couleur du fond) avec un anneau autour, contrastés AA dans les deux thèmes (vérifié par `ui-e2e/appel.spec.ts`). Sur iPhone, le bouton de sortie du son n'existe pas (pas de `setSinkId`) : on y voit Micro, Caméra, Changer de caméra (caméra allumée, s'il y en a plusieurs), Ajouter, Raccrocher.

**Partage d'écran : retiré le 25 novembre.** Un bouton « Partager l'écran » (`getDisplayMedia`) avait été codé sans figurer dans cette conception, et l'en-tête `Permissions-Policy` du site refuse `display-capture` (audit F3 : un script injecté ne doit pas pouvoir capturer l'écran) : le bouton ne pouvait qu'échouer. Le rouvrir demanderait une décision, puis `display-capture=(self)` et cette section.

Débit : vidéo 640 × 360, 24 images par seconde (VP8 en pratique), **800 kbit/s au plus vers chaque participant jusqu'à 3 autres, puis 2,4 Mbit/s partagés** (600 kbit/s à 5, 480 kbit/s à 6), recalculé quand une connexion s'établit ou se ferme (`debitVideo`) ; avant le 6 décembre : 500 kbit/s fixes. Son : Opus (FEC intégrée), et **Opus avec redondance (RED, RFC 2198) préféré** quand les deux appareils le connaissent (`avecRedondance`, `setCodecPreferences`) : chaque paquet porte aussi le précédent, environ 50 kbit/s par flux au lieu de 25. Sur un réseau propre, aucun délai ajouté ; sous pertes, RED fait prendre 20 à 40 ms de plus au tampon audio (son jamais reconstitué en échange). L'estimateur de débit du navigateur descend de lui-même sur un réseau faible. Chaque flux reste sous le plafond du relais par allocation (`SHH_TURN_KBPS`, 2 500 kbit/s). Mesures réelles du 6 décembre (relais local, faux micro et fausse caméra de Chromium, réseau dégradé simulé) : `docs/suivi/2026-12-06-campagne-essais.md`, « Appels : décision finale et mesures ». File d'envoi de la signalisation cadencée sous la limite du serveur pour les trames volatiles.

## 5. Serveur (`server/internal/api/handlers_salon_appel.go`)

- `POST /api/rooms/call` (en-tête `X-Shh-Membre`, corps `{}`, et facultatif `Authorization: PrivateToken token=<jeton d'appel>`) → `{urls, username, credential, ttl_s, gratuit, attente_s}` ; corps `{"gratuit":true}` pour la fenêtre gratuite ; `{"gratuit":true,"sonde":true}` pour savoir si un appel gratuit est possible sans rien ouvrir (`{gratuit, ttl_s}`). Route absente sans relais configuré (§5.1).
- Identifiants temporaires TURN (« REST ») : nom = `<échéance>:<étiquette de 8 octets><8 octets aléatoires>` (en hexadécimal), mot de passe = `base64(HMAC-SHA1(secret, nom))`. L'étiquette est `HMAC-SHA256(secret, "shhdrop/turn/siege\0" ‖ salon ‖ 0 ‖ siège)` tronqué : la même pour tous les identifiants d'un siège, pour que le relais compte ses allocations par siège (audit du 5 décembre 2026), et illisible sans le secret. Le nom ne désigne donc ni salon, ni siège, ni compte, mais deux identifiants d'un même siège sont reliables par le relais. Valables 4 heures au plus (D42-43), **jamais au-delà de la fermeture des appels du salon** (donc de sa fin ; un renouvellement qui raccourcit le salon raccourcit aussi les identifiants donnés ensuite, `finAppelsLocked`, corrigé le 25 novembre). Plus de limite de demandes par heure depuis le 15 décembre (décision du propriétaire, lot de corrections du 16 décembre, tâche 12) : la fenêtre gratuite et les jetons d'appel bornent déjà ce qui est ouvert ; auparavant 20, puis 60 demandes par heure et par membre.
- `rejoindre` répond `calls: true` dès que le relais est configuré.

### 5.1 Appels gratuits de 2 minutes par salon, sans limite de durée avec Plus ou Pro (D42-66, 2 décembre ; campagne d'essais du 6 décembre)

Remplace la règle du 24 novembre (appels réservés aux offres, ouverts pour tout le salon par un seul jeton).

**Règle.**

- **Gratuit, par salon.** La première demande gratuite (`{"gratuit":true}`) ouvre une **fenêtre de 2 minutes** (`AppelGratuitDuree`), partagée par tous les membres sans droit payant, pour le temps qui en reste (moins de 10 s restantes : refusé, 429 `appel_se_termine`, que le site dit : « Cet appel gratuit se termine dans quelques secondes : impossible de le rejoindre », APPELS-3). À la fin de la fenêtre, **30 minutes d'attente après la fin des 2 minutes** (`AttenteGratuite` ; APPELS-2, texte précisé) avant la suivante : 429 `appel_attente` avec `retry_after_s`. **Depuis le 6 décembre (décision du propriétaire, campagne d'essais n° 8, APPELS-1), la fenêtre part au premier décroché** : l'appelant gratuit ne demande que la sonde (`{"gratuit":true,"sonde":true}`, qui n'ouvre rien), fait sonner sans identifiants, et ne demande les siens que quand un autre siège est entré dans l'appel ; c'est la demande `{"gratuit":true}` de celui qui décroche (ou rejoint) qui ouvre la fenêtre. Un appel sans réponse ne coûte donc rien au salon. Les identifiants « de sonnerie » de courte durée de la proposition (1) n'ont pas été retenus : sans identifiants, l'appelant ne peut rien relayer, et rien ne lui sert avant qu'un autre soit là.
- **Payant, par siège.** Un membre qui a Plus ou Pro présente **un jeton d'appel** anonyme (Privacy Pass, RFC 9578 type 2, comme pour les partages payants, mais signé par une **clé du jour propre aux appels**, la même pour Plus et Pro ; en `Authorization: PrivateToken`) : jeton dépensé, **ce siège** appelle sans limite de durée jusqu'à la fin du salon. Les autres restent en gratuit : seuls les gratuits sont coupés, les payants restent dans l'appel. **Plafond (décision du propriétaire du 6 décembre, campagne d'essais n° 30, qui change D42-103)** : un pass reçoit au plus **200 jetons d'appel par jour, Plus comme Pro** (`paiement.AppelsParJour` ; 5 avec Plus et 20 avec Pro avant le 9 décembre ; **D42-111** : plafond anti-abus seulement, au moins 10 fois l'usage humain, « Illimité » affiché), remis à zéro à **minuit heure de Paris** (paquet `server/internal/paris`) ; un jeton n'est accepté que le jour de sa clé. **Rien n'est plus décompté du volume de partage** (avant : 10 jetons de 10 Mo par salon, D42-97, D42-103). Plafond atteint : `POST /api/payment/tokens` `{"usage":"appel","requetes":[…une…]}` répond 409 `limite_appels` avec `retry_after_s` jusqu'à minuit ; le site le dit dans l'écran d'appel et l'appel suit la règle gratuite. **Durée du droit (décision du propriétaire du 6 décembre, après la campagne d'essais)** : un jeton dépensé vaut pour ce siège **jusqu'à la fin du salon**, même pour un salon de 3 ou 7 jours ; il n'est pas redemandé chaque jour (un salon compte une seule fois dans les 200 du jour). Le relais d'appel garde ses propres limites.
- **Coupure faite par le serveur, pas par le site.** Les identifiants gratuits expirent à la fin de la fenêtre ; le relais (`deploy/shhcheck/turn.go`) ferme l'allocation à l'échéance des identifiants (§7). Tout le média passe par le relais : modifier le site (inspecteur) ou l'heure de l'appareil ne prolonge rien. Le décompte du site utilise une horloge monotone (`performance.now()`) et les durées dites par le serveur, jamais l'heure de l'appareil.

| Demande | Réponse |
|---|---|
| `{}`, siège avec le droit payant | 200, identifiants jusqu'à min(4 h, fin du salon), `gratuit: false` |
| `{}`, sans droit, sans `Authorization` | 402 `offre_requise` |
| `{}` + jeton valable (offre avec `appel_audio`) | jeton dépensé, droit payant du siège, 200 |
| Jeton faux, mal formé, déjà dépensé, sans le droit ; jeton avec `{"gratuit":true}` ; `{"gratuit":false}` | 400 `bad_request` |
| `{"gratuit":true}`, fenêtre ouverte ou libre | 200, `ttl_s` = temps restant de la fenêtre, `gratuit: true`, `attente_s` |
| `{"gratuit":true}` pendant l'attente (ou moins de 10 s restantes) | 429 `appel_attente`, `retry_after_s` |
| `{"gratuit":true}` d'un siège payant | 200 payant (`gratuit: false`) |

**Ce que garde le serveur, en mémoire seulement** (`server/internal/salon/appels.go`) : la fin de la fenêtre gratuite du salon (`appelLibre`) et, pour chaque siège payant, l'empreinte de son jeton de siège avec la fin du salon (`appelsPayes`). Rien sur disque (l'ancien champ de `salons.db` est écrit à 0 et ignoré). Perdu au redémarrage : l'attente de 30 minutes repart de zéro, un payant redépense un jeton.

**Compteur du plafond, le moins identifiant possible** (`server/internal/paiement/appels.go`, demandé par le propriétaire) : le serveur compte, **par pass** (empreinte Q, la seule chose qu'il en garde déjà), le **nombre de jetons d'appel émis aujourd'hui** (table `appels_jour` : Q, jour, nombre ; une ligne par pass, réécrite chaque jour, effacée avec le pass). L'émission est aveugle : il ne voit pas le salon ; la dépense ne montre ni le pass ni l'offre (clé commune Plus et Pro) : il voit le salon, pas le pass. Rien ne relie donc un salon, un siège ou un compte au pass, au-delà de ce qui existait déjà (empreinte du pass, jetons de partage émis). Ce qui s'ajoute sur disque : pour chaque pass, le dernier jour où il a pris des jetons d'appel et combien (au plus 20). Écart résiduel, comme S16 : une émission faite au moment de l'appel (réserve vide) se suit d'une dépense à quelques secondes ; le site garde donc **un** jeton d'appel d'avance, obtenu à une heure tirée au hasard, jeté le lendemain.

**Site.** `web/src/salon/appel-offre.ts` : `{}` d'abord ; sur 402, **un** jeton d'appel si l'appareil a un pass (réserve du jour, sinon émis tout de suite ; `web/src/paiement/appel.ts`) ; sinon (ou jeton refusé, ou plafond du jour atteint) la sonde gratuite ; les identifiants gratuits au décroché (§4). Écran d'appel plein écran (`web/src/routes/salon/Appel.svelte`) : nombre de participants, durée, temps gratuit restant (jauge), micro, caméra, sortie du son (seulement si le navigateur sait la changer et qu'il y a au moins deux sorties), réduire. Sons synthétisés sur l'appareil (`web/src/salon/sons.ts`) : arrivée, départ, trois bips sur les 3 dernières secondes ; puis le message dit à voix haute par une **voix locale** seulement (`localService`, aucune voix en ligne : ressource tierce). Pendant l'attente : décompte sous les boutons, boutons d'appel désactivés, lien vers `/pricing`.

**Ce que voit le serveur, en plus** : qu'un siège a ouvert la fenêtre gratuite, à cette heure ; qu'un siège a dépensé un jeton d'appel (jamais de quel pass, ni si c'est Plus ou Pro) ; par pass, le nombre de jetons d'appel émis le jour même. Limites (page Confidentialité) : si le **créateur** dépense un jeton, le serveur relie son compte au fait d'avoir une offre payante ; S16 résiduel (émission puis dépense rapprochées par l'heure sans jeton en réserve).

Apps (D42-20) : même route, même jeton, même ordre (sans jeton, puis avec) ; rien de propre au navigateur.

- Configuration : `SHH_TURN_URLS`, `SHH_TURN_SECRET_FILE` (les deux ou aucune ; fichier 0400 ou 0600 hors du dossier de données).

**HMAC-SHA1** est imposé par le protocole TURN (identifiants temporaires « REST ») pour ces identifiants. Ce n'est pas un choix de chiffrement du projet : il ne protège que l'accès au relais. À ajouter aux exceptions écrites des règles du projet.

## 6. Ce que chacun voit

| Qui | Voit | Ne voit pas |
|---|---|---|
| Serveur Go | Quel siège a demandé des identifiants de relais ; des trames volatiles chiffrées, et de quel siège (présence redite toutes les 15 s) : donc quels sièges sont en appel, et combien de temps (audit du 5 décembre 2026 ; écrit sur la page Confidentialité). Qu'un siège a ouvert la fenêtre gratuite ou dépensé un jeton Plus ou Pro (§5.1), et les échéances (en mémoire) | Qui appelle qui, le son, l'image, le contenu de la signalisation ; de quel pass vient le jeton |
| | *Masquer la présence demanderait que chaque membre connecté envoie des trames de couverture et des demandes d'identifiants factices, à cadence fixe, appel ou non : coût réseau et relais pour tous, et les rafales de signalisation au début d'un appel resteraient visibles. Non retenu (5 décembre 2026).* | |
| Relais TURN | Les adresses IP des deux bouts, le volume et les horaires, en mémoire ; une étiquette opaque du siège (HMAC du secret du relais, du salon et du siège), la même pour tous les identifiants de ce siège, qui sert à son quota d'allocations | Le son, l'image, le salon, l'identité |
| Autres participants | Votre son et votre image ; l'adresse du relais | Votre adresse IP |
| Disque | Rien | |

## 7. Relais (`deploy/shhcheck/turn.go`)

- Écoute UDP et TCP sur 3478, réseau de la machine ; ports relayés 49160 à 49999 (UDP).
- Adresse publique : `SHH_TURN_IP`, sinon celle de la route par défaut ; une adresse détectée privée est refusée (machine derrière un routeur), avec un message qui dit quoi faire.
- Destinations : adresses publiques seulement ; la machine elle-même seulement sur sa plage relayée (un participant joint l'autre par son allocation). Jamais d'adresse privée, de boucle locale, de réseau interne Docker ni d'autre service de la machine.
- Bornes : 200 allocations simultanées, 10 par siège (étiquette des identifiants, §5), 24 par adresse, 2,5 Mbit/s par allocation et 150 Mbit/s pour tout le relais (paquets au-delà jetés) ; réglables (audit du 5 décembre 2026 : avant, une personne avec quelques identifiants pouvait occuper les 60 allocations).
- **Coupure à l'échéance** : chaque allocation est fermée à l'heure d'échéance de ses identifiants (`echeances`, D42-66) ; c'est ce qui coupe un appel gratuit à 2 minutes même si le site est modifié.
- Aucun journal : le journaliseur de la bibliothèque est coupé ; conteneur sans journal.
- Tests : `deploy/shhcheck/turn_test.go` (vrai client TURN : relais entre deux allocations, destinations interdites, débit, plafond, identifiants faux ou échus) et `web/ui-e2e/appel.spec.ts` (trois navigateurs, ce même relais).

## 8. Risques et points ouverts

| Gravité | Sujet | État |
|---|---|---|
| Moyenne | **Bande passante.** Un appel vidéo à 6 demande au plus environ 16 Mbit/s au relais (30 flux de 480 + 50 kbit/s) ; à 2, au plus environ 1,7 Mbit/s (800 + 50 kbit/s dans chaque sens, 1,1 avant le 6 décembre). Mesuré avec une fausse caméra : environ 200 kbit/s réels par flux vidéo | Plafond par défaut environ 150 Mbit/s (réglable) ; à surveiller avec l'usage |
| Moyenne | **Réseaux qui bloquent l'UDP et le port 3478** (certaines entreprises) : l'appel échoue | TURN sur TCP 3478 prévu ; TURN sur TLS 443 demanderait de partager le port de Caddy : pas fait |
| Faible | **Identifiants non révocables.** Un membre exclu garde l'accès au relais jusqu'à 4 heures (6 avant le 1er décembre, D42-43) | Il n'y gagne qu'un relais bridé, sans accès au salon ni aux appels |
| Faible | **Métadonnées.** Le relais sait qu'une adresse IP a été en appel, et quand | Inévitable avec un relais ; rien n'est gardé |
| Faible | **Appel de plus de 4 heures** coupé (le site prévient dix minutes avant) à l'échéance des identifiants | Rappeler |
| Moyenne | **Safari et iPhone** : l'appel de bout en bout n'est testé que dans Chromium (passkeys par l'authentificateur virtuel de Chromium) ; le son dans WebKit est prouvé par un banc à une page (`ui-e2e/appel-webkit.spec.ts`), pas sur un vrai iPhone. Les sons d'arrivée, de départ et de sonnerie (`web/src/salon/sons.ts`) passent encore par Web Audio, sans lien avec les flux d'appel | À essayer sur deux vrais iPhone, en audio puis en vidéo |
| Faible | **Cadre légal** d'un service d'appels (v3 §8) | Avis du juriste, comme pour le salon |
| Moyenne, exploitation | **Le relais sert désormais en production** (appels gratuits) : bande passante et 60 allocations simultanées | À surveiller dans le tableau de bord (« Appels gratuits lancés ») |
| Faible, contournement | **Fenêtre et attente par salon, en mémoire** : un redémarrage du serveur remet l'attente à zéro ; créer un autre salon donne une autre fenêtre | Accepté (un salon demande un compte, limité par jour) |
| Faible | **Voix** : sans voix locale dans la langue du site (Chrome sur ordinateur n'en a parfois que d'en ligne), rien n'est dit ; le message écrit et les bips restent | Voulu (aucune ressource tierce) |
| Moyenne, confidentialité | **Créateur qui ouvre les appels** : le serveur relie son compte au fait d'avoir Plus ou Pro (en mémoire, le temps de la requête) | Écrit sur la page Confidentialité ; correction possible : ne jamais présenter le jeton depuis le siège 0 (un autre membre ouvre), au prix d'un appel impossible au créateur seul |
| Moyenne, confidentialité | **S16 résiduel** : sans jeton en réserve, émission (avec le pass) puis dépense à quelques secondes : rapprochement possible du pass et du salon par l'heure | Écrit ; le réapprovisionnement à heure tirée au hasard réduit les cas suivants |
| Faible, exploitation | **Redémarrage du serveur** : les droits payants sont perdus (en mémoire) ; un nouveau jeton est dépensé au prochain appel | Rare |
| ~~Faible, économie~~ | ~~Un jeton par siège payant et par salon, pris sur la réserve des partages payants~~ | Remplacé le 6 décembre (campagne d'essais n° 30) : un jeton d'appel par siège et par salon, 5 (Plus) ou 20 (Pro) par jour, rien pris sur le volume |
| Faible, confidentialité | **Compteur du jour par pass** (n° 30) : sur disque, par pass, le dernier jour de jetons d'appel et leur nombre ; avec le rattachement du pass au compte (campagne d'essais n° 14), le serveur sait qu'un compte a ouvert les appels de N salons tel jour, jamais lesquels | Accepté comme le moins identifiant possible ; une ligne par pass, réécrite chaque jour |
| Faible | **Jeton d'appel obtenu juste avant minuit** : refusé après minuit (clé du jour) ; le site en prend un autre, qui compte dans le jour nouveau | Accepté |
| Faible | **Jeton de réserve jamais servi** : il occupe une des places du jour | Accepté (une seule réserve) |
| Faible | **Jeton dépensé puis micro refusé** : le droit d'appel est demandé avant le micro (APPELS-3) ; un jeton peut donc être dépensé pour un appel qui n'a pas lieu. Le droit reste au siège jusqu'à la fin du salon : rappeler ne redépense rien | Accepté |
| Moyenne, compatibilité | **Drapeaux facultatifs des messages** (`muet`, `gratuit`, `attente`, §3) : un client d'avant refuse ces messages ; vecteurs communs pas encore écrits | À faire avant les apps (D42-20) |

## 9. Preuves


- Moteur : `cargo test -p shhdrop-salon` ; vecteurs régénérés.
- Serveur : `go test ./...` (`salon_appel_test.go` : sans relais, sans paiement, 402 sans jeton, ouverture par un jeton Plus ou Pro pour tout le salon, jeton en trop non dépensé, jetons faux, dépense jamais avant les refus du membre ; `salon/appels_test.go` ; `paiement/offres_test.go`, `TestDroitsAppels` ; `config/appels_test.go`).
- Site : `src/salon/appel.test.ts` (appel à deux, à plusieurs, candidats filtrés, appels simultanés, exclusion, reprise, cadence, erreur « offre », son et image reçus dans des flux séparés, énergie lue dans les statistiques), `src/salon/parole.test.ts` (qui parle, sans Web Audio), `src/salon/appel-media.test.ts` (lecture, refus et « Activer le son », clavier fermé à la sonnerie), `src/salon/appel-offre.test.ts` (jeton seulement sur 402), `src/paiement/appel.test.ts` (pass lu sur l'appareil seulement).
- Relais : `go test -race ./...` dans `deploy/shhcheck`.
- Relais : `TestCoupureAEcheance`, `TestEcheanceNom` (`deploy/shhcheck/turn_test.go`, avec `-race`).
- Gratuit : `salon/appels_test.go` (`TestAppelGratuitFenetre`, `TestAppelPayeParSiege`), `api/salon_appel_test.go` (`TestAppelGratuit`), `ui-e2e/appel.spec.ts` « appel gratuit » (A payant, B gratuit : coupé à 2 minutes, A reste, décompte de l'attente, boutons désactivés).
- De bout en bout : `ui-e2e/appel.spec.ts`, trois navigateurs, vrai serveur (paiement activé), notre relais : A, B et C ont chacun un pass Plus rangé par la vraie page (`ui-e2e/pass-helpers.ts`) et font chacun une demande sans jeton (402) puis une avec ; trois dans l'appel ; image et son reçus, paires de candidats « relay » des deux côtés sur chaque connexion ; chaque autre a son `<audio>` qui joue (non muet, pas en pause, flux de son seul), l'image dans un `<video>` muet sans son ; boutons enfoncés avec anneau, contrastés dans les deux thèmes ; clavier fermé à la sonnerie ; « Activer le son » quand la lecture est refusée.
- WebKit : `ui-e2e/appel-webkit.spec.ts` (WebKit et Chromium de Playwright, une page, deux connexions reliées) : un `<audio>` avec la piste audio seule joue ; l'ancien montage (flux audio et vidéo sans image sur un `<video>`) est noté (readyState 0, `play()` jamais fini).
- Déploiement : `deploy/test-sortie.sh` (contrôles statiques du service `relais-turn`).
