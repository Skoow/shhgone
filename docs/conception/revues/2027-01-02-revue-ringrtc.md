# RingRTC de Signal, ou webrtc-sdk (2 janvier 2027)

> Question du propriétaire : prendre le moteur d'appel de Signal à la place de webrtc-sdk (D42-308). Lecture seule, rien n'est installé. Suite de
> `2027-01-01-revue-webrtc.md`.

**Recommandation : ne pas prendre RingRTC. Écrire et essayer le média avec webrtc-sdk 150, appels fermés au public ; avant de les ouvrir,
compiler nous-mêmes libwebrtc de Google à jour, avec notre couche de chiffrement des trames.** Raisons : la licence de Signal ferme l'App
Store, et sa version n'apporte pas la preuve des dernières corrections non plus (§2, §3).

## 1. Ce qui a été lu

- RingRTC v2.79.0 (`60446f0`, 23 décembre 2026) ; `webrtc.version=8127b`, soit Chromium 158.
- `signalapp/webrtc`, étiquette `8127b` (`9e10eba`, 11 décembre 2026).
- Maven Central et npm. **Pas joignables d'ici** : `build-artifacts.signal.org` (leurs binaires), les dépôts de Google, les notes de version de Chrome.
  Aucun binaire récent de Signal n'a donc été ouvert.

## 2. Licence : le point qui décide

| | |
|---|---|
| RingRTC | AGPL-3.0 seulement, droits à Signal |
| `signalapp/webrtc` | BSD à la racine, **mais son dossier `ringrtc/` est en AGPL-3.0** (30 fichiers), et la bibliothèque compilée, `libringrtc_rffi.so`, le contient |
| webrtc-sdk, et libwebrtc de Google | BSD, plus Apache-2.0 pour webrtc-sdk |

- **Android** : aucun obstacle, notre dépôt est déjà en AGPL-3.0.
- **App Store** : les conditions d'Apple ajoutent des limites que la famille GPL interdit d'ajouter. VLC en a été retiré en 2011 pour cela, à la demande d'un de ses
  auteurs. Signal y publie parce qu'il tient tous les droits de son code : chaque contributeur signe un accord (CLA). Nous pouvons faire de même avec **notre** code, pas
  avec le leur. Il faudrait une autorisation écrite de Signal.
- C'est une lecture technique, pas un avis d'avocat.

Le « seulement libwebrtc de Signal » n'échappe donc à l'AGPL que si on le recompile sans ce dossier. Leurs binaires prêts à l'emploi sont exclus sur iPhone.

## 3. Les trois voies

| | (a) RingRTC entier | (b) libwebrtc de Signal | (c) webrtc-sdk 150 |
|---|---|---|---|
| Base | Chromium 158 | Chromium 158 | Chromium 150 |
| Failles d'avant 158 (CVE-2026-17951, CVE-2026-87430) | corrigées | corrigées | pas trouvées |
| CVE-2026-141858 (Chrome 158, 1er décembre), CVE-2026-148048 et CVE-2026-148124 (Chrome 159) | **pas prouvé** : dernier changement repris de Google le 4 novembre | idem | pas trouvées |
| App Store | **non**, sans accord de Signal | non avec leurs binaires ; oui recompilée sans `ringrtc/` | oui |
| Chiffrement | SRTP AES-256-GCM, clés X25519 échangées dans leurs messages ; **DTLS éteint, aucune couche par trame à deux** | DTLS-SRTP ; trames : rien de prêt | DTLS-SRTP et trames en AES-256-GCM prêtes, à régler sur 256 |
| Nos clés (D42-209) | pas possible à deux sans modifier leur moteur | oui, avec un adaptateur C++ à écrire | oui |
| Notre signalisation | **remplacée** : leurs propres offres, leur sonnerie, leurs états | gardée | gardée |
| Relais seulement | oui (`hideIp`) | oui (réglage de libwebrtc) | oui (idem) |
| Appels de groupe | par **leur** type de serveur (SFU), à faire tourner nous-mêmes ; trames en AES-256-CTR et HMAC-SHA-256 coupé à 16 octets | rien de fourni | rien de fourni |
| Poids Android arm64, compressé | 18,8 Mo (v2.61.0, la dernière visible) | 17,4 Mo (idem) | 5,9 Mo |
| Binaire Android | Maven Central **arrêté à 2.61.0** (17 décembre 2025, Chromium 142) ; ensuite, seulement `build-artifacts.signal.org` | idem, archive `webrtc-8127b-android` | Maven Central, 150.7871.10 |
| Binaire iPhone | paquet Swift, même serveur de Signal, empreinte donnée | idem | GitHub, empreinte donnée |
| Règle des 7 jours | v2.79.0 a 10 jours : tenue | 8127b, 22 jours : tenue | 25 jours : tenue |

Le paquet npm (`@signalapp/ringrtc`) ne sert qu'à Electron et télécharge son binaire à l'installation : inutile pour nous.

**Appels vers leurs serveurs** : aucun à l'exécution. L'adresse de leur SFU n'est que dans un outil et dans des essais ; l'app donne les relais, et fait elle-même les
requêtes HTTP. Seule la compilation télécharge chez eux. Lu dans le code, pas écouté sur le réseau.

**Ce que RingRTC nous coûterait** : environ 25 000 lignes de Rust pour son cœur, dont près de 10 000 pour ses groupes, une dépendance à leur bibliothèque de groupes
(`zkgroup`), et l'abandon d'`engine/messagerie/src/appels.rs` : bail du micro, filtre des adresses, accord d'enregistrement, historique et essais.
Notre moteur exige DTLS et une empreinte : il refuserait leurs offres.

**Ce qu'il a de mieux** : des années d'usage réel, une base récente et suivie, le son tenu sur mauvais réseau. Ses réglages peuvent nous guider, sans copier son code.

## 4. Compiler nous-mêmes

- **Pourquoi celle de Google** : BSD, les corrections arrivent là en premier, et le lien entre source et binaire est prouvé.
- **Couche par trame** : Chromium 158 contient déjà un début de SFrame (RFC 9605), avec AES-256-GCM, mais **pas branché pour le son** (`audio/channel_send.cc` le dit et jette la trame). D'ici là, un petit adaptateur
  C++ branché sur `FrameEncryptorInterface`, qui existe pour le son et l'image, et quelques lignes de passage vers Kotlin et Swift.
- **Moyens** : Android se compile sous Linux, l'iPhone exige un Mac. La source de Google et ses outils prennent des dizaines de Go : impossible sur la machine de développement (4,5 Go libres). À
  faire dans une tâche à part de la CI, à la main ; place et durée **pas mesurées**.
- **Entretien** : à refaire à chaque correction de WebRTC dans Chrome. C'est le vrai prix.

## 5. Suite proposée

1. Valider cette recommandation. webrtc-sdk n'est installée que pour coder ; rien n'est distribué.
2. Écrire le média derrière `MediaAppel`, sans se lier à webrtc-sdk : les classes `org.webrtc` et `RTC…` sont les mêmes partout, seule la couche par trame change.
3. Essayer une fois la compilation de Google dans la CI et noter durée et place.
4. N'ouvrir les appels qu'avec une version à jour, et les essais du §5 de la revue du 1er janvier.

À réexaminer si webrtc-sdk publie une base à jour avant l'ouverture : elle éviterait de compiler.
