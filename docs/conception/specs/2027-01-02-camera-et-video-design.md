# Appareil photo et vidéo de l'app

Écrans : `docs/conception/maquettes/lagon/`. Moments publics : `2026-12-31-moments-publics-design.md`.

## 1. Ce qui est tenu

| Règle | Comment | Limite |
|---|---|---|
| Image et film jamais en clair sur le disque ni dans la galerie | Le système rend la photo et les morceaux du film en mémoire ; le fichier MP4 s'y assemble, et la lecture s'y fait | La mémoire d'une app peut être écrite par le système (compression, échange) : hors de notre portée |
| Caméra et micro coupés dès qu'on quitte l'écran ou l'app | Deux fois : par l'écran (fermé, app cachée, voilée ou verrouillée) et par le code natif (`onStop`, `didEnterBackground`) ; endormie, elle refuse une photo ou un film en retard | Le film en cours s'arrête là ; ce qui est filmé est gardé jusque-là |
| Autorisation refusée : dite, avec un chemin | « Caméra non permise », bouton « Réglages » | Sans micro, la vidéo se fait sans son, et le dit |
| Ni lieu, ni date, ni appareil | Photo redessinée ; film fait par notre code, sans les boîtes qui les disent ; le moteur revérifie et refuse (`traces.rs`) | Ce que l'image montre, et le bruit propre à un capteur, restent |

## 2. Choix

Aucune dépendance nouvelle.

| | Android (7 et plus) | iPhone |
|---|---|---|
| Visée, photo | Camera2, JPEG en mémoire | AVCaptureSession, AVCapturePhotoOutput |
| Film | MediaCodec : H.264 et AAC | VideoToolbox et AVAudioConverter |
| Lecture | MediaPlayer sur une source en mémoire | AVPlayer, octets donnés par `AVAssetResourceLoaderDelegate` |

Écartés :
- CameraX : une dépendance de plus, et ses vidéos passent par un fichier ;
- MediaRecorder, MediaMuxer, AVAssetWriter : ils écrivent un fichier, ou un MP4 par fragments que `traces.rs` refuse ;
- l'app Caméra du système : elle garde la photo et son lieu dans la galerie.

D'où `app/lib/hote/mp4.dart` : 220 lignes, le même code pour les deux systèmes, seulement les boîtes que le moteur
accepte. Ce n'est pas un chiffrement : une erreur rend un film illisible, jamais lisible par un autre.

Film : 1280 × 720, 30 images par seconde, 4 Mbit/s au plus, moins si la durée permise l'impose : 29 Mio visés, pour tenir
dans les 32 Mio que le pont prend d'un coup (`engine/pont/src/trame.rs`). Trois minutes : environ 1,3 Mbit/s ; cinq : 0,7,
une image visiblement moins nette. À 50 Mio, la limite du serveur, ce serait 2 et 1,2 : à ouvrir dans le pont, par
morceaux, si la qualité déçoit.

## 3. Coût

- Environ 1 100 lignes natives et 220 en Dart, à réessayer sur de vrais téléphones à chaque nouvelle version des systèmes.
- Un film en cours prend sa taille en mémoire, jusqu'à 30 Mio environ, et le double au moment de l'assembler. Un téléphone de
  2 Gio peut tuer l'app : le film est perdu, rien ne reste sur le disque.
- Une vidéo de conversation arrive d'elle-même, comme une photo, jusqu'à 50 Mio : cela compte sur un forfait. Celle d'un
  Moment public n'arrive que si elle est regardée.

## 4. Ce que peut faire une app modifiée

- Publier une image venue d'ailleurs, ou cacher qu'elle l'est : personne ne peut l'en empêcher. « Prise à l'instant » ne
  se montre donc pas tant que le moteur ne sait pas le garantir.
- Envoyer un lieu dans sa propre image, en ôtant aussi le contrôle du moteur : elle ne trahit que son auteur.
- Dire une fausse durée ou un film piégé : la durée affichée à la lecture vient du film ; il est lu par le lecteur du système, hors
  de nos processus sur Android et sur iPhone, et un film illisible se dit.
- Dépasser la taille : le serveur compte les octets (50 Mio par Moment public).

## 5. Ce qui est prouvé, et où

- Assemblage du MP4, droits, veille, écrans : tests de l'app, à chaque push.
- Envoi, réception et Moments avec un film, vrai moteur et vrai serveur : `test/hote/moments_test.dart`, à chaque push.
- Android : caméra, film et lecture sur émulateur seulement (caméra simulée, micro muet), workflow `telephones`.
- iPhone : la lecture sur simulateur. Un simulateur n'a pas de caméra : la visée, la photo et le film ne sont que compilés.

À essayer sur de vrais téléphones : sens de la photo et du film tenus debout et couchés, des deux caméras ; son en phase
avec l'image ; lampe ; film de trois minutes sur un téléphone modeste ; appel reçu pendant qu'on filme ; tablette
tournée pendant la visée.
