# Audit du chiffrement des salons (9 décembre 2026)

Demande du propriétaire du 9 décembre : pour tout ce qui passe par un salon, établir **à partir du code** l'algorithme réel, la clé et son origine, l'authentification, la confidentialité persistante et la sécurité après compromission, la protection post-quantique, ce que voient le serveur et le relais, et l'absence de repli faible. Puis mesurer le coût d'une couche SFrame post-quantique sur les appels (ajout du propriétaire, même jour). Aucune modification de cryptographie, de protocole ni de format n'a été faite : tout écart est proposé ici.

Sources lues : `engine/salon/src/{groupe,trame,message,cles}.rs`, `engine/core/src/format.rs`, `web/src/salon/{appel,appel-media,parole,pieces,api,client,salon.svelte}.ts`, `web/src/routes/salon/Appel.svelte`, `deploy/shhcheck/turn.go`, `deploy/compose.yaml`, `deploy/commun.sh`, `deploy/Caddyfile`, `server/internal/api/handlers_salon_appel.go`, `server/internal/api/handlers_salon_pieces.go`, `server/cmd/shhdrop/main.go`. Mesures : bancs Playwright de ce jour (voir §6).

Gravités : **Haute** (fuite de contenu ou de clé possible), **Moyenne** (métadonnée notable, ou protection annoncée absente), **Faible** (métadonnée mineure, défense en profondeur), **Info**.

## 1. Socle commun : tout message du salon

Tous les messages ci-dessous (texte, réponse, réaction, modification, retrait, accusés, « écrit… », profil, carnet, rotation, signalisation d'appel, références de pièces) suivent le même chemin.

| Point | Constat (code) |
|---|---|
| Algorithme | Message applicatif **MLS** (OpenMLS 0.9.2, `groupe.rs`), suite **0x004E** `MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519`, format `PURE_CIPHERTEXT` (l'expéditeur est chiffré dans MLS). Puis enveloppe de **taille fixe 4 140 octets** (`trame.rs`) : XChaCha20-Poly1305 sous `K_trame`, nonce aléatoire de 24 octets, données authentifiées `"SHC3" ‖ drapeaux ‖ tag du salon`. |
| Clé | Clés d'époque MLS (arbre de secrets, une clé par message et par expéditeur). `K_trame` = HKDF-SHA-256 de `K_maître_s` (lui-même dérivé du lien et du mot de passe, `cles.rs`). |
| Authentification | Signature Ed25519 de la feuille MLS de l'expéditeur ; le siège de la credential doit égaler le siège attesté par le serveur, et les drapeaux en clair doivent égaler les données authentifiées MLS, sinon `message_invalide` (`groupe.rs`, en-tête du fichier). |
| Confidentialité persistante | Oui dans MLS (clé de message effacée après usage) ; **une époque passée reste lisible** (`max_past_epochs(1)`) jusqu'au Commit suivant. |
| Après compromission | Oui : chaque membre renouvelle sa feuille (Commit) toutes les 100 trames envoyées ou toutes les heures (`client.ts`, `RENOUVELER_TRAMES`, `RENOUVELER_MS`). |
| Post-quantique | **Confidentialité : oui** (secrets d'époque protégés par ML-KEM-768 + X25519 hybride ; AES-256-GCM ; XChaCha20 256 bits pour l'enveloppe). **Authentification : non** (Ed25519) : sans effet sur un enregistrement fait aujourd'hui, seulement contre un attaquant quantique actif le jour de l'échange. |
| Serveur voit | Siège expéditeur (attesté), heure, nombre de trames, drapeau **volatile** (accusés, « écrit… », signalisation d'appel) ou non, règle d'effacement (2 bits). Jamais la taille du message (taille fixe), ni sa sorte au-delà de volatile ou non. Sur disque : trames non volatiles sous une seconde couche AES-256-GCM dont la clé ne vit qu'en mémoire. |
| Relais TURN voit | Rien (il ne transporte pas le salon). |
| Repli faible | Aucun trouvé : suite unique, refus de tout KeyPackage, Welcome ou groupe d'une autre suite (`groupe.rs` l. 721, 1139, 1147, 2233). |

## 2. Par fonction

### 2.1 Messages, réponses, réactions, modifications, suppressions

| Point | Constat |
|---|---|
| Algorithme, clé, authentification, PQ | Socle §1 (`Message::Texte`, `Reponse`, `Reaction`, `Modif`, `Retrait`). |
| Serveur voit | Une trame non volatile par action : il voit qu'un siège a « écrit quelque chose » à telle heure, sans distinguer texte, réaction, modification ou retrait. |
| Écart | **Faible** : un retrait (« supprimer pour tous ») n'efface pas la trame d'origine du serveur ; elle reste chiffrée jusqu'à la fin du salon, au renouvellement ou à la règle d'effacement, et n'est plus lisible une fois l'époque passée. Les appareils qui l'ont déjà lue l'ont pu copier (comportement attendu, déjà dit à l'écran pour le compte). Recommandation : rien à changer ; le dire dans l'aide (« supprimer pour tous » retire l'affichage, pas les copies). |

### 2.2 Accusés de réception, « écrit… », pièce ouverte ou téléchargée

| Point | Constat |
|---|---|
| Algorithme | Socle §1, messages **volatiles** (`est_volatile`, `message.rs` l. 1031) : relayés, jamais rangés. |
| Serveur voit | Le rythme des trames volatiles par siège : qui lit à peu près quand, qui tape. Il ne distingue pas un accusé d'un « écrit… » ni d'un signal d'appel. |
| Écart | **Faible** (métadonnée d'activité), déjà dit pour les appels (conception des appels §6). Recommandation : accepter, ou regrouper les accusés par lot (déjà jusqu'à 100 identifiants par trame) avec un délai aléatoire de quelques secondes. |

### 2.3 Pièces jointes : photos, vidéos, fichiers, messages vocaux

| Point | Constat (code) |
|---|---|
| Algorithme | Paquet **SHH2** d'un élément (`pieces.ts`, moteur `engine/core`) : morceaux AES-256-GCM de 64 Kio, nonce = numéro du morceau ‖ drapeau « dernier » (`format.rs`, `nonce`), manifeste chiffré dans le dernier morceau, **engagement de clé** de 32 octets dans l'en-tête (`header`). |
| Clé | **Une graine R neuve par pièce** (`newSeed`, aléa du moteur), 32 octets ; clés de contenu dérivées de R par HKDF. R voyage dans le message MLS `piece` (avec nom, type MIME, taille exacte, sorte, durée, palier), jamais au serveur. |
| Intégrité | GCM par morceau ; ordre et troncature protégés par le numéro et le drapeau « dernier » ; manifeste authentifié ; taille du manifeste comparée à celle du message (`lirePiece`) ; engagement contre une seconde clé. |
| Métadonnées en clair | **Aucun nom, type, taille exacte ni durée en clair** : seuls le **palier** (`bucket`) et le drapeau **`vocal`** partent au serveur (`api.creerPiece` : `{ bucket, vocal }`). |
| Bourrage | **Oui** : les pièces du salon gardent les paliers (1, 16, 80, 160, 400, 800… morceaux de 64 Kio ; vocaux 1, 16, 80, 160), non concernées par la décision « sans bourrage » des partages (`2026-12-05-sans-bourrage.md` §1, `CREATION_SANS_BOURRAGE = false`). |
| Confidentialité persistante | **Partielle** : le chiffré reste sur le serveur jusqu'à la fin du salon (ou retrait) et R vit dans l'historique des membres ; qui obtient plus tard R (appareil d'un membre) et le chiffré peut lire la pièce. MLS ne protège que le transport de R. |
| Post-quantique | Oui pour le contenu (AES-256) et pour R (transporté par MLS hybride). |
| Serveur voit | Siège qui envoie, heure, palier, vocal ou non ; **qui télécharge quelle pièce et combien** (budget de lecture par membre, en mémoire, `salon/pieces.go`). |
| Écarts | **Faible** : le drapeau `vocal` dit au serveur qu'une pièce est un message vocal, et le palier vocal donne une fourchette de durée (≈ 4 s, 1 min, 5 min, 10 min). Il sert à exempter les vocaux du budget de fichiers. Recommandation : accepter, ou compter les vocaux dans un budget à part sans drapeau (le serveur ne peut alors plus les exempter). **Faible** : lectures par membre connues du serveur (en mémoire). |

### 2.4 Profils et photos de profil

| Point | Constat |
|---|---|
| Algorithme | `Message::Profil { pseudo, couleur, avatar }` et `Carnet` de profils signés, socle §1 ; la photo est une pièce (§2.3), sa graine R dans le profil. |
| Authentification | Signature MLS de l'expéditeur ; le carnet relayé porte des profils signés par leurs auteurs, vérifiés par le moteur (`message.rs`, `Carnet`). |
| Serveur voit | Une pièce de palier « photo » et une trame non volatile : il peut deviner qu'un siège a posé une photo à son entrée (rythme), pas laquelle. |
| Écart | Aucun notable. |

### 2.5 Signalisation d'appel

| Point | Constat |
|---|---|
| Algorithme | Messages MLS volatiles `appel_present`, `appel_fin`, `appel_sonne`, `appel_refus`, `appel_signal` (socle §1). L'offre et la réponse SDP (avec l'**empreinte DTLS**) et les candidats ICE ne passent **que** par `appel_signal`. |
| Authentification | Voir point 1 ci-dessous. |
| Serveur voit | Des trames volatiles d'un siège (présence redite toutes les 15 s : qui est en appel et combien de temps, déjà écrit en conception des appels §6) ; la demande d'identifiants du relais (`POST /api/rooms/call`). |
| Relais voit | Rien de la signalisation. |
| Repli faible | Aucun : candidats non « relay » jetés à l'envoi et à la réception (`candidatRelais`, `filtrerSdp`), adresse liée remise à 0.0.0.0 (`sansAdresseLiee`), `iceTransportPolicy: "relay"` sans option. |

### 2.6 Son et vidéo des appels

| Point | Constat (code et mesures du 9 décembre) |
|---|---|
| Algorithme | **DTLS-SRTP** du navigateur, maillage de pair à pair, média relayé par TURN sans être déchiffré. Mesuré (`getStats`, transport) dans les 9 paires de moteurs : **DTLS 1.3** (`tlsVersion` FEFC), `TLS_AES_128_GCM_SHA256` ; SRTP **`AES128_CM_HMAC_SHA1_80`** dès qu'un Chromium ou un WebKit est dans la paire, **`AEAD_AES_128_GCM`** seulement entre deux Firefox. |
| Clé | Échange de clés éphémère du DTLS (groupe ECDHE non exposé par `getStats` : non mesurable ici). Certificats auto-signés par appel, liés par l'empreinte SHA-256 de la signalisation MLS. |
| Confidentialité persistante | Oui (clés éphémères par connexion). Après compromission : sans objet (clés neuves à chaque appel). |
| Post-quantique | **Non** (voir point 3). |
| Relais voit | Adresses IP et ports des deux bouts, horaires, débit, **taille et cadence des paquets**, et les **en-têtes RTP en clair**, dont l'extension `ssrc-audio-level` (niveau du son de chaque paquet, RFC 6464), négociée par les trois moteurs (mesuré). |
| Écarts | Voir §3 (points 2 et 3) et §4. |

## 3. Points demandés

### Point 1 — Les empreintes DTLS passent-elles uniquement par MLS ?

**Oui, et chacune est liée au siège MLS de l'expéditeur.** Preuve dans le code :
- l'offre et la réponse ne sont lues que dans `Appel.recu(siege, m)` (`appel.ts`), appelé seulement par `salon.svelte.ts` (`case "message"`) avec `ev.siege`, le siège de l'expéditeur MLS, que le moteur a vérifié égal au siège attesté par le serveur et à la credential signée ;
- une offre de `siege` crée ou remplace **la connexion de ce siège-là** (`#repondre(siege, …)`), seulement si `siege` est plus petit que le nôtre ; une réponse n'est acceptée que sur la connexion que **nous** avons ouverte vers ce siège (`#reponse` : `p.offre && !p.distante`) ; un message dont `pour` n'est pas notre siège est ignoré ;
- aucune autre voie : `POST /api/rooms/call` ne rend que les identifiants du relais (`handlers_salon_appel.go`) ; le navigateur refuse une description sans empreinte et vérifie le certificat DTLS contre elle.

Limites (déjà connues, **Moyenne**, conception du salon) : l'identité est « qui tient le siège MLS », pas une personne vérifiée ; un serveur malveillant peut faire entrer un membre fantôme, qui pourrait alors appeler ou répondre comme un membre. Seuls les codes de vérification comparés hors du salon le révèlent. Recommandation : rappeler les codes de vérification dans l'écran d'appel (« Vérifier qui est là »), sans changement de protocole.

### Point 2 — Quel SRTP, et peut-on imposer AES-GCM ?

Mesuré : `SRTP_AES128_CM_HMAC_SHA1_80` (Chromium, WebKit et toute paire qui en contient un), `SRTP_AEAD_AES_128_GCM` entre deux Firefox. Aucun repli plus faible observé (`NULL` ou 32 bits d'étiquette jamais négociés).

On **ne peut pas l'imposer** depuis une page : aucune API standard ne choisit les profils SRTP (Chromium ne propose pas GCM sans option interne). Seule voie : lire `srtpCipher` après la connexion et raccrocher s'il n'est pas GCM, ce qui **couperait tous les appels avec Chrome, Edge, Opera et Safari**. **Info** : AES-CM-128 avec HMAC-SHA1-80 reste sûr (HMAC-SHA1 n'est pas touché par les collisions de SHA-1). Recommandation : ne rien faire ; noter le profil dans les essais. Les apps natives (libwebrtc) pourront activer GCM (`CryptoOptions`).

### Point 3 — Le DTLS n'est pas post-quantique ; SFrame ?

Constat : le DTLS des appels repose sur un échange ECDHE classique ; un enregistrement du trafic vers le relais, fait aujourd'hui, pourrait être déchiffré par un ordinateur quantique futur (« enregistrer maintenant, déchiffrer plus tard »). **Moyenne** : seul trou post-quantique trouvé dans le salon (les messages et les pièces sont protégés). Le groupe réellement négocié n'est pas lisible dans `getStats` ; certains navigateurs testent des groupes hybrides en DTLS 1.3, sans garantie ni preuve possible ici.

Option : chiffrer en plus chaque trame audio et vidéo par **SFrame** (RFC 9605), clé dérivée de l'exportateur MLS (`exporter_sframe`, déjà dans le moteur, mêmes refus qu'`envoyer`), par `RTCRtpScriptTransform` dans un worker. Le média serait alors protégé par la clé post-quantique de MLS même si le DTLS tombe.

| Sujet | Constat |
|---|---|
| Navigateurs (mesuré ici) | `RTCRtpScriptTransform` présent dans **Chromium 153** (et `createEncodedStreams`), **Firefox 159** ; **absent du WebKit de Playwright 27.2 (Linux)**. Documenté ailleurs, non vérifiable ici : Safari 15.4+ sur Mac et iPhone (tous les navigateurs de l'iPhone) l'ont ; Chrome, Edge et Opera récents l'ont (Chromium) ; Samsung Internet suit Chromium avec retard. À vérifier sur appareils. |
| Bibliothèques reconnues | Pas de bibliothèque SFrame JavaScript largement relue. Côté Rust, le crate `sframe` (implémentation de la RFC 9605) existe ; sa prise en charge de RustCrypto (règle du projet) et sa revue de chaîne d'approvisionnement sont **à vérifier** avant tout choix. Alternative conforme à la règle : construire l'en-tête SFrame et le chiffrement AEAD avec les briques déjà admises (RustCrypto `aes-gcm`, `hkdf`) dans le moteur wasm ; c'est de l'assemblage de primitives reconnues selon une RFC, à faire relire. Apps natives : libwebrtc a `FrameEncryptor`/`FrameDecryptor`, flutter_webrtc un `FrameCryptor` (AES-GCM, format non RFC 9605 : à aligner). |
| Coût mesuré (prototype jetable, §6.3) | Moins de 0,1 ms par trame en moyenne dans Chromium (99e centile 0,2 à 0,3 ms), audio comme vidéo ; 25 octets de plus par trame (prototype) ; latence et CPU : pas d'écart mesurable au-delà du bruit de la machine. |
| Risques | (a) Participant sans prise en charge : il faut choisir entre **refuser l'appel** (sûr, mais appel impossible avec ce navigateur) et **appel sans la couche avec un avertissement** (repli faible, contraire à la règle « sans repli faible » si on le fait en silence). (b) Trames qui passent avant la pose du transform : mesuré, 9 à 11 trames audio au début rejetées par le prototype ; il faut poser la transformation avant toute négociation. (c) H.264 : le paquetiseur du navigateur lit les unités NAL ; une trame entièrement chiffrée peut casser l'envoi entre Safari et Chrome en H.264 (à éprouver ; VP8 est sans souci). (d) Changement de clé à chaque Commit MLS (une présence d'appel toutes les 15 s compte dans les 100 trames : renouvellement plusieurs fois par heure) : garder l'ancienne clé quelques secondes, identifiant de clé dans l'en-tête. (e) `exporter_sframe` refusé pendant un Commit en attente ou un retrait en attente : garder la clé précédente. (f) Le niveau sonore de l'en-tête RTP (§4) reste en clair même avec SFrame. |
| Coût de développement | Worker de transformation, gestion des clés par époque, tests dans les trois moteurs, vecteurs communs pour les apps, revue de la bibliothèque. |

Décision au propriétaire (§7).

### Point 4 — Pièces jointes et vocaux

Voir §2.3 : chiffrement AES-256-GCM authentifié, clé par fichier, engagement de clé, bourrage par paliers ; aucun nom, type, taille exacte ni durée en clair ; restent le palier et le drapeau `vocal`. **Écart de test (Faible)** : `web/e2e/salon-sees-nothing.test.ts` simule le contenu des pièces par son propre AES-GCM (« le format des pièces du salon n'étant pas encore écrit côté client ») au lieu du vrai `pieces.ts` ; recommandation : le faire passer par `envoyerPiece` du site pour que le test bloquant couvre le vrai format.

### Point 5 — Journaux du serveur et du relais

- Serveur Go : `ErrorLog` des serveurs HTTP jeté (`log.New(io.Discard…)`, `main.go` l. 402, `adminui.go` l. 252) ; sorties restantes : messages fixes du nettoyeur et de démarrage, sans adresse ni contenu ; `X-Forwarded-For` jamais lu (`clientip.go`).
- Relais TURN : journaliseur de pion/turn coupé (`silence()`, niveau désactivé, `io.Discard`) ; une seule ligne au démarrage (adresse **du relais** et plage de ports).
- Docker : `logging: driver: none` pour les quatre services (`compose.yaml`) ; Caddy sans journal (`Caddyfile`).
- Exception prévue : `deploy/urgence.sh` (D42-107, D42-110), non examinée ici.

Aucune adresse IP ni contenu écrit sur disque par ces chemins. Les tests « le serveur ne voit rien » (§5) fouillent aussi stdout et stderr.

## 4. Autres constats

| Gravité | Endroit | Problème | Correction proposée |
|---|---|---|---|
| Moyenne | Appels, en-têtes RTP | L'extension `ssrc-audio-level` est négociée (mesuré, trois moteurs) : le relais lit le niveau de la voix de chaque paquet, en clair (SRTP ne chiffre pas les en-têtes). Avec la taille variable des paquets Opus, cela permet de savoir qui parle et quand, voire de deviner des mots dans certaines conditions (recherche publiée sur le débit variable). | Retirer cette extension de la négociation (`setHeaderExtensionsToNegotiate`, Chromium seulement ; ailleurs, retouche du SDP) et passer Opus en débit constant (`cbr=1`). « Qui parle » ne s'en sert pas (énergie décodée). Modification de la négociation : **à décider**. |
| Moyenne | Relais | Seulement UDP et TCP sur 3478 (`commun.sh`) : pas de TURN sur TLS 443. Un réseau qui ne laisse sortir que le 443 fait échouer l'appel. | Ajouter `turns:` sur 443 (partage du port de Caddy, ou deuxième adresse IP), ou accepter. **À décider.** |
| Faible | Appels | Le relais voit les adresses IP des deux bouts (inévitable), en mémoire seulement. | Rien. |
| Info | Appels, codecs | Mesuré : vidéo VP8 en général, H.264 de WebKit vers Chromium et entre deux WebKit (selon le sens et l'offre). | Essais sur appareils (iPhone ↔ Android). |

## 5. Tests « le serveur ne voit rien »

`web/e2e/sees-nothing.test.ts`, `salon-sees-nothing.test.ts`, `compte-sees-nothing.test.ts` (vitest, vrai binaire Go), le 9 décembre sur la machine chargée :
- premier passage : **26 sur 27**, un échec dans `salon-sees-nothing.test.ts`, « mémoire du processus serveur » (message complet non gardé ; cause probable : délai de la fouille mémoire sous charge, **non prouvée**) ;
- ce fichier seul aussitôt après : **10 sur 10** ;
- les trois fichiers de nouveau : **27 sur 27**.
Un échec non expliqué d'un test bloquant doit être regardé avant la prochaine mise en ligne (relancer sur une machine calme et garder la sortie).

## 6. Mesures de ce jour

Machine de test partagée, chargée (charge moyenne entre 12 et 30 sur 4 cœurs pendant les mesures) : les temps sont des ordres de grandeur, l'écart avec et sans SFrame est sous le bruit.

### 6.1 Matrice des appels entre moteurs

`web/ui-e2e/appel-matrice.spec.ts` : vrai serveur Go, vrai relais TURN de l'image, vrai site ; deux invités X et Y, chacun dans son moteur (A, créateur, compte par passkey dans Chromium, crée le salon et n'appelle pas). Pour chaque paire : a) audio X→Y ; b) vidéo Y→X ; c) caméras coupées une puis deux, rallumées ; d) micros coupés puis réactivés ; son mesuré sur l'élément `<audio>` (lecture, `readyState` ≥ 2, non muet, `totalAudioEnergy` qui croît, `audioLevel` > 0, silence numérique micro coupé), image (`framesDecoded` qui croît, `videoWidth` > 0), paire de candidats « relay » des deux côtés.

Mesures faites sur la base `99a588ae`. Sur `10bfa7b1` (salon à entrée libre), la matrice n'a pas pu être relancée ici : le module wasm du salon de cet environnement est antérieur au moteur Rust de `main` (`tsc` signale `estV4`, `description`, `entrerParDescription`… absents de `Salon`), et le moteur ne peut pas être reconstruit sur cette machine (disque). Les 4 paires relancées échouent toutes avant l'appel, au premier message du groupe. Il faut relancer la matrice une fois le wasm reconstruit (`SHH_APPEL_MOTEURS=chromium,webkit,firefox`).

| X (offre WebRTC) → Y | a audio | b vidéo | c caméras | d micros | Remarque |
|---|---|---|---|---|---|
| Chromium ↔ Chromium | passe | passe | passe | passe | VP8 |
| Chromium ↔ WebKit | passe | passe | passe | passe | VP8 dans les deux sens (une fois H.264 de WebKit vers Chromium) |
| Chromium ↔ Firefox | passe | passe | passe | passe | VP8 |
| WebKit ↔ Chromium | passe | passe | passe | passe | H.264 de WebKit vers Chromium |
| WebKit ↔ WebKit | passe | passe | passe | passe | 4 passages réussis sur 7 ; échecs sous forte charge : 2 dépassements du temps du test (clic sur « Éteindre la caméra » jamais abouti, cause non établie ; captures d'écran désormais jointes à l'échec), 1 fois l'élément `<audio>` de X resté à `readyState` < 2 alors que le son arrivait (symptôme du bogue iPhone, non reproduit ensuite) |
| WebKit ↔ Firefox | passe | **son : passe ; image WebKit → Firefox : figée** | son : passe ; image WebKit → Firefox figée | passe | défaut ci-dessous |
| Firefox ↔ Chromium | passe | passe | passe | passe | SRTP AES-GCM côté Firefox seulement si les deux sont Firefox |
| Firefox ↔ WebKit | passe | **son : passe ; image WebKit → Firefox : figée** | idem | passe | défaut ci-dessous |
| Firefox ↔ Firefox | passe | passe | passe | passe | SRTP AEAD_AES_128_GCM |

**Défaut hors de notre code : image envoyée par WebKit à Firefox figée.** Banc sans serveur (deux pages reliées directement, sans relais) : l'encodeur vidéo de WebKit se réinitialise à presque chaque image (`keyFramesEncoded` ≈ `framesEncoded`), passe parfois de VP8 à VP9, puis n'envoie plus rien, après quelques secondes, même sans toucher à la caméra et même avec VP8 seul ; Firefox → WebKit et toutes les autres paires marchent. Rien dans `appel.ts` (ordre offre/réponse, `replaceTrack`, codecs) ne le change. C'est peut-être propre au WebKit de Playwright sous Linux (encodeur logiciel) : **à vérifier entre un vrai Safari (Mac ou iPhone) et Firefox** (protocole `docs/suivi/essais-appels.md`). Le test mesure ce sens et le note en annotation au lieu de l'exiger ; le son y est exigé.

Par défaut (CI), la matrice tourne sur Chromium et WebKit ; `SHH_APPEL_MOTEURS=chromium,webkit,firefox` ajoute Firefox (installé ici par `npx playwright install firefox`, sans blocage du réseau).

### 6.2 Latence actuelle (Chromium ↔ Chromium, par le relais, même machine)

| Mesure | Audio seul | Audio + vidéo |
|---|---|---|
| `currentRoundTripTime` (relais local) | 1 à 2 ms | 0 à 1 ms |
| Tampon de gigue audio (`jitterBufferDelay / jitterBufferEmittedCount`) | 29 ms (cible 22 ms) | 39 ms (cible 22 ms) |
| Tampon de gigue vidéo | — | 7 ms |
| Trame Opus | 20 ms (pas de `a=ptime`, `minptime=10`) | 20 ms |
| Encodage / décodage vidéo moyen | — | 2,2 ms / 0,7 ms |
| **Bip bout à bout** (bip injecté par Web Audio dans la piste envoyée, détecté à l'arrivée par un analyseur, 15 bips) | **74 ms** (p50 74, max 79) | **85 ms** (p50 86, max 91) |

Le bip couvre : mise en trame Opus (20 ms + 6,5 ms d'anticipation), réseau local, tampon de gigue, décodage, et le rendu Web Audio des deux côtés. Il **ne couvre pas** la captation du micro ni la sortie haut-parleur réelles (périphériques factices, mode sans tête), ni un vrai réseau.

Firefox : tampon de gigue audio 35 à 46 ms ; bip non mesurable (contexte audio laissé suspendu par Firefox sans tête).

**Estimation de bouche à oreille en conditions réelles (estimation, non mesurée)** : 75 à 85 ms mesurés ici, plus la captation et la lecture des appareils (environ 20 à 60 ms ; davantage sur certains Android et en Bluetooth : 100 à 200 ms de plus), plus le trajet réseau par le relais : depuis la France vers un serveur en Europe de l'Ouest, environ 10 à 30 ms d'aller-retour par personne, soit 10 à 30 ms de plus en sens unique pour les deux trajets cumulés (A → relais → B), plus un tampon de gigue plus grand sur un réseau réel (Wi-Fi, 4G : 40 à 80 ms au lieu de 30). Total attendu : **environ 120 à 200 ms** sur des appareils ordinaires en filaire ou bon Wi-Fi, davantage en Bluetooth ou 4G chargée. Repères UIT-T G.114 : < 150 ms très bon, 150 à 400 ms acceptable : **très bon à acceptable**.

### 6.3 Coût de SFrame (prototype jetable, non commité)

Prototype : `RTCRtpScriptTransform`, un worker par page, AES-256-GCM par WebCrypto, en-tête de 9 octets (compteur) et étiquette de 16 octets ; par le vrai relais ; même machine ; 15 bips par essai.

| Mesure | Chromium sans | Chromium avec | Firefox sans | Firefox avec |
|---|---|---|---|---|
| Temps ajouté par trame audio (chiffrer + déchiffrer), moyenne | — | 0,07 + 0,05 à 0,09 + 0,07 ms | — | 0,3 à 0,6 + 0,6 à 0,9 ms |
| idem, 99e centile | — | 0,2 + 0,2 ms | — | 4 à 5 + 6 à 7 ms (minuterie de Firefox arrondie à la ms : surestimé) |
| Temps ajouté par trame vidéo, moyenne (p99) | — | 0,08 (0,3) + 0,07 (0,2) ms | — | 0,7 (7) + 0,9 (7) ms |
| CPU des deux pages (cœurs), audio seul | 0,11 | 0,13 | 0,12 | 0,16 |
| CPU, audio + vidéo | 0,21 | 0,20 | 0,24 | 0,29 |
| Tampon de gigue audio, audio seul | 29 ms | 40 ms | 46 ms | 55 ms |
| Tampon de gigue audio, audio + vidéo | 39 ms | 35 ms | 35 ms | 51 ms |
| Bip bout à bout, audio seul | 74 ms | 82 ms | — | — |
| Bip bout à bout, audio + vidéo | 85 ms | 72 ms | — | — |
| Octets en plus par trame | — | 25 (audio et vidéo) | — | 25 |
| Trames rejetées au début (arrivées avant la pose du transform) | — | 9 | — | 11 |

Lecture : dans Chromium, le temps de chiffrement est négligeable (moins de 0,3 ms au 99e centile pour 20 ms de son par trame). Les écarts de tampon de gigue et de bip (± 10 ms dans les deux sens) sont du bruit de la machine chargée : **aucune hausse de latence attribuable n'a été mesurée dans Chromium**. Dans Firefox, le tampon de gigue audio a été plus haut avec la couche dans les deux essais (+9 et +16 ms) : possible effet réel, à remesurer sur une machine calme. Débit : 25 octets × 50 trames audio par seconde = **10 kbit/s de plus par flux audio** (une RFC 9605 bien réglée fait 17 à 20 octets : environ 7 kbit/s), 25 × 24 = 5 kbit/s par flux vidéo ; à 6 participants, environ 75 kbit/s de plus envoyés par personne. Non mesuré : iPhone et Android (pas de WebKit avec `RTCRtpScriptTransform` ici).

### 6.4 Pistes d'optimisation de la latence et de la fluidité

Aucun réglage n'a été appliqué : aucun n'est à la fois sans risque et mesurable ici (réseau local sans perte ; machine chargée).

| Piste | Gain attendu | Risque |
|---|---|---|
| Trames Opus de 10 ms (`ptime=10`) | ≈ 10 ms de moins (mise en trame) | Deux fois plus de paquets (+16 kbit/s d'en-têtes par flux, plus de charge du relais), RED moins efficace ; certains appareils l'ignorent. À essayer sur appareils. |
| DTX (`usedtx=1`) | Débit moindre en silence | Silence complet (bruit de confort), premiers phonèmes parfois coupés, « qui parle » inchangé ; gain de latence nul. Non recommandé. |
| FEC intégrée Opus | Déjà active (`useinbandfec=1`) | — |
| RED (déjà préféré) | Rattrape une perte isolée | Environ +25 kbit/s par flux (mesures du 6 décembre) ; 20 à 40 ms de tampon en plus **seulement sous pertes**. Garder. |
| `jitterBufferTarget` (ou `playoutDelayHint`) | Peut descendre la cible sur réseau propre | La cible actuelle (22 ms mesurés) est déjà basse ; forcer plus bas augmente les coupures sur réseau réel. Non recommandé. |
| Priorité réseau (`priority`/`networkPriority` des encodages audio : `high`) | Le son passe avant la vidéo dans le navigateur et, si le réseau respecte DSCP, dans la box | DSCP souvent effacé sur Internet ; sans effet mesurable ici. Faible risque : candidat à essayer avec un test sur réseau limité. |
| TURN : UDP d'abord, TCP en repli, TLS 443 ensuite | UDP déjà préféré par ICE ; TCP déjà proposé | TLS 443 absent (§4). Ajouter `turns:` 443 n'ajoute de latence que pour qui en a besoin. |
| Dégradation qui protège le son | Le son passe avant la vidéo sous débit faible | Déjà : débit vidéo borné (800 kbit/s), estimation de débit du navigateur ; `degradationPreference` n'agit pas sur le son. Rien de plus utile ici. |
| Position du relais | Chaque passage par le relais ajoute le trajet vers le serveur ; un relais loin (autre continent) ajoute 50 à 150 ms | Relais en Europe de l'Ouest pour des personnes en France : bon choix. Un second relais ailleurs seulement si des appels hors d'Europe se plaignent. |

## 7. Décisions à prendre par le propriétaire

1. **SFrame post-quantique** : faire ou non ; si oui, comportement face à un participant sans `RTCRtpScriptTransform` : refuser l'appel (recommandé, sans repli faible) ou appel sans la couche avec avertissement visible ; choix de la bibliothèque (crate `sframe` à examiner, ou assemblage RustCrypto selon la RFC dans le moteur).
2. **Niveau sonore en clair** (`ssrc-audio-level`) et **Opus en débit constant** : les retirer de la négociation (recommandé, Moyenne).
3. **TURN sur TLS 443** : à ajouter ou non (réseaux d'entreprise).
4. **Drapeau `vocal`** et lectures par membre visibles du serveur : accepter (recommandé) ou changer le budget.
5. Faire passer `salon-sees-nothing.test.ts` par le vrai format des pièces.

## 8. Résumé par gravité

- **Haute** : aucun écart trouvé.
- **Moyenne** : média des appels non post-quantique (DTLS ECDHE) ; niveau sonore de chaque paquet lisible par le relais (`ssrc-audio-level`) et taille variable d'Opus ; pas de TURN sur TLS 443 ; identité d'appel = siège MLS (membres fantômes possibles, codes de vérification seuls remparts, déjà connu).
- **Faible** : rythme des trames volatiles visible du serveur ; drapeau `vocal` et palier vocal ; lectures de pièces par membre connues du serveur (mémoire) ; confidentialité persistante partielle des pièces (chiffré gardé jusqu'à la fin du salon) ; retrait qui n'efface pas la trame du serveur ; test bloquant des pièces sur un format simulé.
- **Info** : SRTP AES-CM-128/HMAC-SHA1-80 hors Firefox ↔ Firefox (sûr, non imposable) ; DTLS 1.3 partout.
