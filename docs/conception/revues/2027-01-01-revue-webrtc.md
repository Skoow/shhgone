# Revue de chaîne d'approvisionnement : libwebrtc de webrtc-sdk (1er janvier 2027)

> Choix du propriétaire (D42-308) : libwebrtc compilée par webrtc-sdk, appelée directement par notre Kotlin et notre Swift, sans greffon
> Flutter. Cette revue passe avant toute installation.

**Décision : pas installée.** Le chiffrement des trames convient (AES-256), mais la bibliothèque est basée sur Chromium 150 alors que Chrome en est à
159 : des failles de WebRTC publiées depuis n'y semblent pas corrigées (§3). Choix à faire au §6.

## 1. Fiche

| | |
|---|---|
| Android | `io.github.webrtc-sdk:android` = 150.7871.10, Maven Central, 8 décembre 2026 (24 jours), aucune dépendance |
| Empreinte | SHA-256 de l'AAR `a7fce0bd117e52e7dcf5f89a8a706ff4b7c03fb54f496fb404a03f87b215e343`, calculée ici |
| Signature | PGP, clé `3CCBD94F6FC0F446` ; **pas vérifiée** : clé publique introuvable d'ici |
| iPhone | `WebRTC.xcframework.zip` 150.7871.10, 11 décembre 2026 (21 jours), SHA-256 annoncé par leur `Package.swift` `932388d130d5ff97adcee4a03f217a66f5ed24826d498e41bf4f45875e3bd572` ; fichier pas téléchargé |
| Source annoncée | `webrtc-sdk/webrtc` `45da21b2e48019b9b7c4ef158e73aad7cfb7793e` ; compilation pas refaite, donc lien entre source et binaire **pas prouvé** |
| Licence | BSD à 3 clauses (Google), Apache-2.0 (LiveKit, Shiguredo) : notices à montrer dans l'app |
| Manifeste | aucune permission, aucun composant |
| Poids | compressé, par téléphone : 5,9 Mo (arm64), 4,2 Mo (armv7), plus 0,3 Mo de classes ; sur l'iPhone, pas mesuré |
| Pages de 16 Ko | oui (arm64, x86_64) |
| Télémétrie | aucune adresse de serveur dans le binaire (seulement des noms d'extensions RTP), aucune classe HTTP ; mesures gardées en mémoire. À confirmer par une écoute du réseau |

## 2. Chiffrement des trames (D42-209)

Lu dans la branche `m150_release` (`api/crypto/frame_crypto_transformer.cc`) ; l'option de 256 bits existe bien dans les classes de l'AAR.

- **AES-256-GCM : oui, mais pas par défaut.** `keySize` vaut 128 ; toute autre valeur que 256 redevient 128 **sans erreur**. Notre code donne 256, et un essai
  doit prouver qu'une trame s'ouvre avec la clé de 256 bits attendue.
- **Nonce** : source (4 octets), horodatage RTP (4), horodatage moins compteur (4). Unique tant que l'horodatage ne fait pas le tour : 24 h pour le son,
  13 h pour l'image, pour un appel de 4 h au plus et une clé neuve par connexion.
- **Une clé par piste** : possible, deux clés données séparément, dérivées dans notre moteur.
- **Le format n'est pas SFrame (RFC 9605)**, que D42-209 nomme. Même protection : contenu chiffré, début de trame laissé lisible mais authentifié (1 octet pour
  le son). Écart à accepter : aucune autre app n'a à lire nos trames.
- **Réglages obligatoires** : HKDF, 256 bits, trames jetées sans clé, aucun changement de clé tout seul (`ratchetWindowSize` 0). Éteint à sa création, le
  chiffrement laisse passer les trames sans cette couche : l'allumer avant d'activer la piste.
- DTLS échange ses clés avec X25519MLKEM768 par défaut depuis cette version : une deuxième protection contre les futurs ordinateurs quantiques.

## 3. Défaut qui bloque : retard sur les corrections de sécurité

- Chrome stable : 159.0.8154.112 (17 décembre 2026). Cette bibliothèque : branche 7871, soit Chromium 150.
- Failles de WebRTC publiées et corrigées dans Chrome après la 150, d'après des bases publiques : CVE-2026-17951 (corrigée en 151), CVE-2026-87430
  (débordement de mémoire, en 153), CVE-2026-148124 (mémoire réutilisée, en 159) ; d'autres, dont deux élevées (CVE-2026-141858 et CVE-2026-148048), dans les
  versions de décembre.
- Les 35 derniers changements de `m150_release` (22 octobre au 18 décembre) ne reprennent aucune de ces corrections ; les notes de version non plus.
- **Pas vérifié** : si chacune touche le code présent dans la bibliothèque (certaines ne touchent que le navigateur), et la branche 7871 de Google. Les sites de Google et
  de NVD ne sont pas joignables d'ici.
- **Qui pourrait s'en servir** : un contact ajouté des deux côtés, avec une app modifiée ; ses paquets sont lus par du code C++ avant d'être refusés. Ni le
  serveur ni un inconnu ne peuvent appeler. Le moteur filtre déjà les descriptions et les candidats, pas les paquets.

## 4. Autres points

- Code C++ de plusieurs millions de lignes dans le même processus que les messages : la plus grosse surface d'attaque de l'app.
- Une partie des changements du projet est écrite avec des assistants de code et relue par peu de personnes.
- Décodeurs vidéo logiciels inclus : inutiles tant que l'appel est au son seul. La variante allégée existe sous un autre nom de paquet.

## 5. Ce qui reste à prouver si elle est prise

Empreinte vérifiée à la compilation (Gradle, `Package.swift`), signature PGP, appel entre deux émulateurs par le vrai relais, aucun candidat direct émis, aucune sortie vers un
autre serveur, trame illisible avec une autre clé, poids de l'app avant et après.

## 6. Choix

1. **Recommandé : s'en servir pour coder et essayer, jamais pour ouvrir.** Les appels restent fermés au public, et le restent tant qu'une version sans faille de WebRTC
   connue n'est pas prise. Le code écrit servira tel quel à la version suivante.
2. **La compiler nous-mêmes** à partir de la même source, avec les corrections de Google. Plus sûr, et le lien entre source et binaire est prouvé ; en échange, une longue
   compilation à refaire à chaque correction, pour Android et pour l'iPhone.
3. **Attendre** une version de webrtc-sdk plus récente. Rien n'avance sur le son d'ici là.
