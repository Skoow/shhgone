# Vecteurs de test communs

Référence octet pour octet du chiffrement et des protocoles : le moteur, le site et le serveur redonnent chaque sortie à partir des
seules entrées du fichier. Un format est décrit une fois, en tête du module cité ; ici, qui écrit chaque fichier, qui le rejoue, et
comment le lire.

## Règles

- **Un seul auteur par fichier.** Son test échoue si le fichier n'est plus exactement le sien. Les valeurs de contrôle viennent d'un
  programme à part, d'une norme, ou d'un calcul refait dans le test sans le code du moteur.
- **Un changement voulu d'un format demande un nouveau fichier.** Régénérer n'est permis que pour ajouter des cas, après relecture du
  diff.
- Octets en hexadécimal minuscule, sauf mention ; JSON avec LF final. Erreur attendue : `{ "error": "<message exact>" }` à la place
  du résultat.
- Les entrées fixes viennent de SHA-256(`<préfixe>` + étiquette), tronqué ou répété ; les valeurs sont écrites dans chaque cas.
- **Détecteur de secrets de GitHub** : pas de chaîne base64url de 40 à 100 caractères qui code des octets, sauf si le format est
  lui-même du texte. Avant un commit, aucune chaîne bornée ne doit correspondre à `[A-Za-z0-9_-]{11}AAAAAAAAAA[A-Za-z0-9_-]{43}` :
  elle a la forme d'un jeton Dropbox et le push est refusé.

## Fichiers

Écrits par un test Rust, depuis `engine/` :

| Fichier | Contenu ; format | Écrit par | Rejoué aussi par |
|---|---|---|---|
| `compte-v3.json` | enveloppes, clé de récupération, coffres, pseudo ; `core/src/compte.rs` | `SHH_GEN_COMPTE_V3=1 cargo test -p shhdrop-core --test compte_v3` | site, serveur |
| `privacypass.json` | jeton anonyme, RFC 9578 type 2 ; `core/src/jetons.rs` | `SHH_GEN_JETONS=1 cargo test -p shhdrop-core --features jetons --test jetons -- --nocapture` | serveur |
| `salon-v4.json` | clés, trames et messages communs, texte, pseudonyme ; `salon/src/message.rs`, `salon/src/texte.rs` | `SHH_GEN_SALON=1 cargo test -p shhdrop-salon --test vecteurs` | serveur (pseudo) |
| `identite-v1.json` | clé d'identité, certificat d'appareil, code de sécurité ; `salon/src/identite.rs` | `SHH_GEN_IDENTITE=1 cargo test -p shhdrop-salon --test identite` | |
| `demande-v3.json` | demande de contact, clé de demandes, entrée d'annuaire, QR, lien ; `salon/src/demande.rs` | `SHH_GEN_DEMANDE=1 cargo test -p shhdrop-salon --test demande` | serveur |
| `transport-v1.json` | secrets d'une boîte ; `salon/src/transport.rs` | `SHH_GEN_TRANSPORT=1 cargo test -p shhdrop-salon --test transport` | serveur |
| `shc4-v1.json` | trame des boîtes ; `salon/src/trame4.rs` | `SHH_GEN_TRANSPORT=1 cargo test -p shhdrop-salon --lib trame4` | serveur (en-tête) |
| `protege-v1.json` | messages des apps, message protégé, question ; `salon/src/messages_conv.rs` | `SHH_GEN_PROTEGE=1 cargo test -p shhdrop-salon --lib messages_conv` | |
| `retrogradation-v1.json` | KeyPackage d'une suite plus faible, à refuser | `SHH_GEN_RETROGRADATION=1 cargo test -p shhdrop-salon --test compte_mls`, fichier effacé d'abord | vrai serveur |
| `lien-groupe-v1.json` | lien d'un groupe ; `salon/src/lien_groupe.rs` | `SHH_GEN_LIEN_GROUPE=1 cargo test -p shhdrop-salon --test lien_groupe` | |
| `canal-v1.json` | canal ; `salon/src/canal.rs` | `SHH_GEN_CANAL=1 cargo test -p shhdrop-salon --test canal` | serveur |
| `signalement-v1.json` | preuve « on s'est parlé », signalement, contestation ; `salon/src/signalement.rs` | `SHH_GEN_SIGNALEMENT=1 cargo test -p shhdrop-salon --test signalement` | serveur |
| `texte-scelle-v1.json` | texte et photo scellés pour l'exploitant ; `salon/src/signalement.rs` | `SHH_GEN_TEXTE=1 cargo test -p shhdrop-salon --test texte_scelle` | serveur, `shhlire` |
| `dossier-v1.json` | message « Nous contacter » et sa réponse ; `server/internal/lecture/dossier.go` | `go test ./internal/lecture -run TestVecteursDossier -ecrire` | serveur, `shhlire` |
| `trajet-v1.json` | points, étapes et purge d'un trajet ; `salon/src/trajet.rs` | `SHH_GEN_TRAJET=1 cargo test -p shhdrop-salon --test trajet` | |
| `client-transport-v1.json` | suites d'événements et d'actions du transport ; `messagerie/src/transport.rs` | `SHH_GEN_CLIENT_TRANSPORT=1 cargo test -p shhdrop-messagerie --test transport` | |
| `etat-messagerie-v1.json` | état gardé sur l'appareil ; `messagerie/src/garde.rs` | `SHH_GEN_ETAT_MESSAGERIE=1 cargo test -p shhdrop-messagerie --test etat` | |
| `coffre-prive-v1.json` | JSON des deux coffres ; `messagerie/src/coffres.rs` | `SHH_GEN_COFFRE_PRIVE=1 cargo test -p shhdrop-messagerie --test coffres` | site |

Écrits par le serveur, depuis `server/`, avec `SHH_GEN_BOITES_WS=1 go test ./internal/boites/` :

| Fichier | Contenu | Rejoué aussi par |
|---|---|---|
| `boites-ws-v1.json` | chaque message du WebSocket des boîtes et les codes de refus ; `server/internal/boites/protocole.go` | moteur |
| `boites-fichiers-ws-v1.json` | de même pour les fichiers (`0x0A` à `0x0C`) | moteur |

Écrits sans le moteur ni le serveur ; ceux sans commande ne se régénèrent pas :

| Fichier | Contenu ; format | Écrit par | Rejoué par |
|---|---|---|---|
| `fichier-v1.json` | fichier d'une conversation, par segments ; `core/src/fichier.rs` | `python3 -I engine/vectors/fichier-v1.py > engine/vectors/fichier-v1.json` | moteur, serveur |
| `age-v1.json` | mois de création signé d'une identité ; `salon/src/demande.rs` | `python3 -I engine/vectors/age-v1.py > engine/vectors/age-v1.json` | moteur, serveur |
| `primitives-v1.json` | Argon2id, base64url strict, HKDF-SHA-256, SHA-256 | | moteur |
| `contenu-v1.json` | clé du contenu d'un appareil ; `core/src/cles.rs` | | moteur |
| `etiquette-v2.json` | nom scellé d'une passkey ou d'une session | | moteur, site |
| `moment-public-v1.json` | Moment public signé et scellé ; `salon/src/moment.rs` | | moteur, serveur |
| `attestation-v1.json` | ce que signe l'attestation de l'app ([conception](../../docs/conception/specs/2026-12-25-attestation-design.md) §4) | | serveur |
| `telephone-v1.json` | téléphone déclaré au coffre de profil ([conception](../../docs/conception/specs/2026-11-22-compte-passkey-design.md) §3.7) | | moteur, site |

**Parts tirées au hasard.** HPKE et MLS tirent leur aléa eux-mêmes : les demandes scellées, le colis de `salon-v4.json`, les blocs
`scelles`, les textes scellés et le KeyPackage de `retrogradation-v1.json` ont été tirés une fois, puis gardés. Un rejeu les ouvre ; il
ne scelle jamais pour comparer.

**MLS n'a pas de vecteurs** : la même version d'OpenMLS des deux côtés garantit l'identité, et `engine/salon/tests/compte_mls.rs`,
`engine/salon/tests/reprise_conversation.rs` et `engine/salon/src/groupe_conv.rs` prouvent les règles d'envoi et de réception.

## Lire `salon-v4.json`

Préfixe des entrées : `shhdrop/vecteurs/salon-v3/`, blocs numérotés sur 4 octets gros-boutistes.

Octets décrits (`charge`, `bytes`, `in`) : `{"hex"}`, `{"utf8"}`, `{"repeat": {"unit", "n", "then"}}` (`unit` et `then` en hex,
`then` facultatif) ou `{"xorshift32": {"seed", "len"}}` (x ^= x << 13, x ^= x >>> 17, x ^= x << 5 sur 32 bits ; chaque état donne 4 octets
petit-boutistes). Une sortie de plus de 256 octets est donnée par `out_len` et `out_sha256`.

| Clé | Contenu |
|---|---|
| `constants` | tailles et bornes, et `unicode` : la version d'Unicode de chaque table. Monter l'une d'elles demande de relire `texte` et `pseudo` |
| `cles` | `k_lien`, `k_mdp` → les clés ; `cles_depuis_maitre(k_maitre)` redonne les mêmes `k_preuve`, `k_trame` et `tag` |
| `trames.seal` | `en_tete`, `charge`, `nonce` → trame, puis `read_header` et `open` |
| `trames.reject` | trame `from` altérée par `mutation` (`xor`, `truncate`, `append`, `autre_mdp`) → refus |
| `trames.coherence` | `en_tete` et `contenu` → `ok` ou `message_invalide` |
| `messages.encode`, `messages.decode` | enveloppe ↔ octets ; `k: "inconnu"` : sorte inconnue, ignorée sans erreur |
| `texte` | `nettoyer_texte` |
| `pseudo` | `verifier_pseudo` et `cle_unicite` ; les cas acceptés d'un même `same_key_as` donnent la même clé, et eux seuls |
| `effacement` | `regle`, `maintenant_ms`, `vu_par_moi_ms`, `efface_par_serveur` → `visible`, `rebours` ou `efface` |
| `empreinte` | clé Ed25519 → code de vérification, 5 groupes de 5 chiffres |
| `role`, `nom`, `description`, `retour`, `colis` | formats du groupe du salon ; `salon/src/description.rs`, `salon/src/groupe.rs` |

## Lire `compte-v3.json`

Préfixe : `shhdrop/vecteurs/compte-v3/`. Textes d'entrée en hex UTF-8 (`entree_hex`, `json_hex`). Étiquettes, constructions et tailles :
[conception du compte](../../docs/conception/specs/2026-11-22-compte-passkey-design.md) §5.

| Clé | Contenu |
|---|---|
| `constants` | entrée et sel PRF, étiquettes HKDF, alphabet de la clé de récupération, paliers des coffres, mots réservés |
| `enveloppe_prf`, `recup` | clé du compte scellée par la sortie PRF, et par la clé de récupération ; `a_r` est seul envoyé, `v_r` seul gardé par le serveur |
| `cle_recup.texte`, `cle_recup.saisie` | clé → texte ; saisie → clé, ou la première erreur parmi longueur, caractère, contrôle. `ancien` : texte de 27 caractères, lu seulement |
| `cles` | clé du compte → clés des coffres et des étiquettes |
| `coffre_profil`, `coffre_prive` | coffre scellé au palier exact ; au-delà de 4 Kio, `blob_len` et `blob_sha256` |
| `pseudo` | entrée → `affiche_hex`, `p_canon_hex`, `reserve`, ou l'erreur |

`p_canon` passe par le squelette UTS #39 (« m » devient « rn », d'où `adrnin`). Monter `unicode-security` ou
`unicode-normalization` peut changer des `p_canon` dont le serveur garde l'empreinte : relire ces cas d'abord.

## Lire `demande-v3.json`

Préfixe : `shhgone/vecteurs/demande-v1/`. Demandes scellées en base64url (`blob_b64u`) ; jours en u32 depuis 1970. Un nom de section
`refus_…` donne des entrées à refuser avec `error`.

- `ouvertures` : demande scellée et `trousseau` du destinataire → contenu et empreinte ; `ancienne_cle` s'ouvre par la clé d'avant la
  rotation.
- `refus_ouverture` part de la demande n° `ouverture`, changée par `xor_octet`, `longueur`, une autre boîte ou un autre trousseau.
- `verifications`, `refus_age_entree` : l'entrée d'annuaire jugée au jour du dépôt (`jour_depot`).
- `rotation` : vie d'un trousseau, étape par étape (`nouveau`, `tourner`, `publiee`).
- `entrees` donne la graine du serveur des vecteurs : le serveur doit produire les mêmes signatures, aussi pour `cles_jetons`.

Rien n'est authentifié par l'ouverture seule : `ik`, entrée, message et preuve ne valent qu'après `verifier_demande` et l'entrée dans
la conversation.

## Lire `shc4-v1.json`

`refus[].couche` dit qui refuse : `en-tete` sans aucune clé (le serveur rejoue ces cas), `aead` sous les clés de `s_conv` (invisible du
serveur). Toute ouverture ratée donne `trame_corrompue`. Les minuteurs 2 et 6 s'ouvrent encore et ne s'envoient pas.

## Lire `protege-v1.json`

| Clé | Contenu |
|---|---|
| `coffres`, `ouvertures` | message protégé par un code : sceller, ouvrir ; même réponse à toute altération et à un code faux |
| `messages.valides` | `json` lu puis réécrit octet pour octet ; `secours` : ce qu'en montre un moteur qui ne connaît pas la sorte |
| `messages.refuses`, `messages.autres` | à refuser ; à laisser à un autre module |
| `lectures`, `questions`, `coches` | gestes joués dans l'ordre → état après chacun |

## Lire `client-transport-v1.json`

Chaque scénario part d'un transport neuf et d'un état gardé vide ; chaque pas est un appel à la machine.

| Clé d'un pas | Contenu |
|---|---|
| `t`, `alea` | horloge monotone en ms ; tirage u16, pour le délai de reconnexion : attente − ⌈alea × (attente / 2) / 65 536⌉ ms |
| `garde` | absent, ou l'état gardé remplacé en entier avant le pas |
| `evenement`, `actions` | ce qui entre ; ce qui doit sortir, dans l'ordre |

Octets en hex, morceaux séparés par une espace ; `xx*n` : l'octet `xx` répété `n` fois (`"010001 b1*16 d1*32 00*8"`).

## Lire `etat-messagerie-v1.json` et `coffre-prive-v1.json`

`json` → `relu` : ce qui est réécrit après lecture. Un champ absent d'un enregistrement prend sa valeur par défaut.

- État gardé : octets en base64url, identifiants en hex. `echeances` : échéance de chaque minuteur ; `purges` et `sorties` : l'état
  après l'effacement des copies échues, et après le départ d'un envoi. `refus_moteur` : tailles et formes jamais écrites.
- Coffres : le site et le moteur réécrivent les mêmes octets. Écart connu : une entrée de liste à la forme inhabituelle (espaces, nombres
  non canoniques) est remise en forme par le site et gardée telle quelle par le moteur ; un secret en hex échappé, ou un JSON précédé
  d'une marque d'ordre d'octets, est lu par le site et refusé par le moteur. Aucun des deux n'écrit ces formes.

## Lire `trajet-v1.json`

Point, octets et constantes : `about` du fichier. Les distances ne passent que par +, −, ×, ÷ et la racine carrée : un moteur qui
appellerait le cosinus du système pourrait différer au dernier chiffre. Positions inventées.
