# App authentique seulement : attestation de l'app (D42-155)

Statut : conception du 25 décembre 2026, choix tranchés le 26 (§13). **Côté serveur codé le 27 décembre, éteint par défaut**
(`server/internal/attestation`, `compte/attestation.go`, `api/handlers_attestation.go` ; revue `../revues/2026-12-27-revue-go-jose.md`).
Reste : les apps, puis `deploy/` (réglages et clé AES en saisie masquée) au passage en `mesure`.
Base : « DEC » = `2026-12-24-messagerie-decisions-design.md`, §9 quinquies, §9 sexies, §11, §12 ; compte :
`2026-11-22-compte-passkey-design.md` §3.7 (appareil connu, D42-119). Sources officielles au §14, lues le 25 décembre.

## 1. En bref

- Une attestation dit une seule chose : **« cette clé d'appareil a été créée par notre app officielle, sur un vrai téléphone,
  ce mois-ci »**. Le serveur la vérifie **sur place**, sans appeler ni Apple ni Google, puis la jette. Il garde **un mois**.
- Elle est demandée à la création du compte, à chaque nouveau téléphone avant tout usage de l'annuaire, puis une fois par mois.
- Elle ne passe **que par des routes du compte**. Les routes anonymes ne la voient jamais : le jeton anonyme y suffit, puisqu'il
  n'est donné qu'à un compte attesté.
- Elle rend les robots rares et coûteux, pas impossibles (§11).

## 2. Faits vérifiés

| | Apple, App Attest | Google, Play Integrity (requête « classic ») |
|---|---|---|
| Qui est contacté | le **téléphone** appelle Apple (`attestKey`) | le **téléphone** appelle Google |
| Vérification par notre serveur | locale : certificats jusqu'à la racine d'Apple | locale possible : clés téléchargées de la Play Console |
| Forme | CBOR, chaîne X.509, extension portant un haché | JWE (A256KW, A256GCM) qui contient un JWS (ES256) |
| Lien avec notre défi | `clientDataHash`, 32 octets | `nonce`, base64 URL, 16 à 500 caractères |
| Refus normal | extensions d'app, app sur Mac (`isSupported` faux) | pas de services Google, téléphone modifié, émulateur |
| Débit | moins de 100 attestations par seconde conseillées, seuil variable | 10 000 par jour au départ, hausse sur demande, sans garantie |

- Une requête Google « standard » **ne peut pas** être déchiffrée sur place ; une « classic » le peut. D'où « classic »,
  prévue pour un usage rare (quelques secondes de délai).
- Les clés de déchiffrement locales ne sont offertes qu'à une app **disponible sur Google Play**. Google conseille plutôt de le
  laisser gérer les clés ; on s'en écarte, raison au §5.
- La clé App Attest ne survit ni à une réinstallation, ni à un changement de téléphone, ni à une restauration.
- Exemple officiel d'Apple rejoué en Go le 25 décembre (bibliothèque standard et `fxamacker/cbor`) : objet de 5 906 octets,
  haché, clé, App ID, compteur et environnement justes ; certificat valable 3 jours ; chaîne vérifiée jusqu'à
  l'intermédiaire seulement (racine non téléchargeable d'ici).
- **Pièges de cette documentation** : l'exemple met le défi **brut** là où le texte demande son SHA-256 ; l'empreinte de clé
  « attendue » de l'étape du certificat ne correspond pas à l'exemple (celle du `keyId` est la bonne) ; l'environnement
  d'essai y a deux noms, `appattestdevelop` et `appattestsandbox`. On suit le texte pour notre code, l'exemple tel quel en test.

## 3. Quand attester

| Moment | Où | Sans attestation valable |
|---|---|---|
| Création du compte | dans `signup/finish` | pas de compte |
| Nouveau téléphone (après l'accord de D42-119) | `attest/begin` puis `attest/finish`, dès la session ouverte | ni annuaire, ni jetons |
| Chaque mois | mêmes deux routes | ni annuaire, ni nouveaux jetons, une fois le délai passé |

- **Validité** : le mois de l'attestation et le mois suivant (31 à 62 jours). L'app renouvelle à son ouverture, à partir d'un jour
  tiré au hasard entre le 1er et le 21 du mois suivant. Il reste au moins 7 jours pour absorber une panne.
- Un mois plutôt qu'un jour : le compte garde déjà le mois de sa dernière visite (`vu_mois`), le serveur n'apprend donc pas mieux
  quand la personne est là.
- **Une attestation périmée ne coupe jamais** : lire, écrire dans une conversation ouverte, appeler un contact, se connecter,
  exporter, supprimer le compte. Elle ne bloque que les nouveaux jetons, l'entrée d'annuaire et les KeyPackages.
- À la connexion, rien ne change dans D42-119 : l'attestation ne dit pas qui est la vraie personne.

## 4. Ce que l'attestation signe

```
D = SHA-256( « shhdrop/v3/compte/attestation » ‖ 0x00 ‖ défi (32) ‖ clé publique d'appareil (65) )
```

- `défi` : jeton d'étape tiré par le serveur, à usage unique (`compte/defis.go`) : celui de l'inscription, ou celui de `attest/begin`.
- `clé publique d'appareil` : celle de D42-119 (ECDSA P-256, dans la Secure Enclave ou l'Android Keystore). Elle signe déjà le défi.
  L'app officielle n'atteste que la clé qu'elle vient de créer ou qu'elle possède : un robot ne peut pas y glisser la sienne.
- iOS : nouvelle clé App Attest à chaque fois, `attestKey(clé, clientDataHash: D)`. Android : `nonce` = `D` en base64 URL sans bourrage.
- Apple et Google voient `D`, un haché qui contient un défi au hasard : ni compte, ni pseudo, ni clé n'en sortent.
- Le téléphone prépare l'attestation dès `signup/begin`, pendant que la personne note sa clé de récupération : aucune attente visible.

## 5. Vérification sur le serveur

Nouveau paquet `server/internal/attestation`, deux fonctions pures : `Apple(objet, D, réglages, maintenant)` et
`Google(jeton, D, réglages, maintenant)`. Elles rendent la version de l'app, ou une seule erreur.

**Apple**
1. CBOR strict : `fmt` = `apple-appattest`, deux certificats, rien après la fin.
2. Chaîne jusqu'à la racine App Attest d'Apple, embarquée dans le code, à l'heure du serveur.
3. Extension `1.2.840.113635.100.8.2` = SHA-256(`authData` ‖ `D`).
4. SHA-256 de la clé du certificat = `credentialId`.
5. `rpIdHash` = SHA-256 d'une valeur de `SHH_APPLE_APP_IDS` ; compteur 0 ; `aaguid` = `appattest` suivi de sept zéros.
6. Version : `apple_bundle_version_01`, comparée à `SHH_APP_VERSION_MIN` (§8). `apple_validation_category_01` n'est pas exigée :
   l'App ID ne peut être signé que par notre équipe, et la valeur attendue pour l'App Store reste à relever.
7. Le reçu (`receipt`) n'est ni lu ni gardé : il ne sert qu'à interroger Apple.

**Google**
1. JWE : `alg` A256KW et `enc` A256GCM imposés ; puis JWS : `alg` ES256 imposé. Tout autre algorithme est refusé avant tout calcul.
2. `requestPackageName` et `packageName` = `SHH_ANDROID_APP_PACKAGE` ; `nonce` = `D` ; `timestampMillis` de moins de 35 min
   (30 min d'inscription, plus la marge d'horloge) et pas à plus de 2 min dans le futur.
3. `appRecognitionVerdict` = `PLAY_RECOGNIZED` ; `certificateSha256Digest` dans `SHH_ANDROID_APP_SHA256` ; `versionCode` suffisant.
4. `deviceRecognitionVerdict` contient `MEETS_DEVICE_INTEGRITY`.
5. Pas exigé : `LICENSED` (une copie intacte de l'app officielle reste l'app officielle) ; `MEETS_STRONG_INTEGRITY` (exclurait des
   téléphones anciens). Options laissées éteintes : liste des apps à risque, Play Protect, rappel d'appareil.

**Pourquoi pas le déchiffrement chez Google**
- Le serveur n'a **aucune sortie vers Internet** (`deploy/compose.yaml`, réseau `internal: true`, test `TestNoOutgoingHTTP`).
  L'appel à Google casserait cette barrière et ajouterait un compte de service à protéger.
- Prix : une clé AES de plus parmi les secrets, et le rejeu à empêcher nous-mêmes (déjà fait par le défi unique). Si cette clé fuit,
  on peut lire des jetons, pas en fabriquer : la signature reste celle de Google.

**Bibliothèques**

| Besoin | Choix | Raison |
|---|---|---|
| X.509, ECDSA, ASN.1, SHA-256 | bibliothèque standard | suffit |
| CBOR (Apple) | `fxamacker/cbor/v2`, version du dépôt | déjà compilée et revue pour les passkeys ; devient directe |
| JWE et JWS (Google) | `go-jose/go-jose/v4`, version exacte après revue | A256KW n'est pas dans la bibliothèque standard ; l'écrire serait de la crypto maison ; `golang-jwt`, déjà là, ne fait pas de JWE |

Écarté : `google.golang.org/api` (sortie réseau) et toute bibliothèque App Attest tierce. `go-jose` : accord du propriétaire et revue avant.

## 6. Jetons anonymes : aucun lien possible

Le serveur sait déjà quel compte **reçoit** des jetons, et ne sait pas lequel les **dépense** (signature aveugle). À garder tel quel :

1. L'attestation n'est lue que dans `signup/finish` et `attest/*`. Aucune route sans session ne l'accepte ni ne la réclame
   (recherche, demandes, boîtes, messages, pièces, appels). Test qui lit les sources, comme pour `X-Shh-Session`.
2. **Une seule clé de jetons par jour et par sorte, pour tous.** Jamais une clé par plateforme, version ou état d'attestation : elle
   marquerait les jetons.
3. La réponse d'émission ne dit rien de l'attestation : oui, ou `attestation_requise`.
4. **Signalé (moyen)** : `X-Shh-App-Version` part aujourd'hui avec chaque requête, donc aussi avec les jetons dépensés. Une version
   rare (essai, app pas mise à jour) réduit la foule où l'on se cache. Proposé : une fois l'attestation exigée, l'app n'envoie
   l'en-tête que sur les routes avec session ; le refus d'émettre des jetons suffit à écarter une vieille version en 2 jours.
5. Limite inchangée : l'adresse IP et l'heure restent visibles en direct à l'émission comme à la dépense, jamais écrites sur disque.

## 7. Un compte par téléphone attesté

App Attest et Play Integrity ne donnent **aucun identifiant de téléphone**, exprès. Ce qui existe :

| Moyen | Résiste à | Prix |
|---|---|---|
| **Clé d'appareil déjà liée à un autre compte** (proposé) | un second compte dans la même app | aucun : la clé est déjà gardée, rien n'est envoyé |
| DeviceCheck d'Apple, 2 bits par téléphone | une réinstallation | sortie Internet du serveur ; Apple garde « ce téléphone a créé un compte chez eux » ; à remettre à zéro nous-mêmes à la revente |
| Compteur de risque d'Apple | des dizaines de clés en 30 jours | sortie Internet, reçu gardé par compte ; faussé par nos clés mensuelles |
| Rappel d'appareil de Google, 3 bits | une remise à zéro | bêta fermée, réservée aux apps qui utilisent déjà la facturation de Google ; sortie Internet ; gardé 3 ans |
| Numéro de série, IMEI, empreinte d'appareil | presque tout | contraire à nos règles ; pistage interdit par les conditions de Google |

**Proposé** : à `signup/finish`, si la clé d'appareil est connue (`refuse` = 0) d'un autre compte, refus `telephone_deja_lie`. L'app
propose alors d'ouvrir ce compte, de le récupérer, ou « Tout effacer ». Supprimer le compte libère le téléphone tout de suite.

- **Honnêtement** : « Tout effacer » ou une réinstallation donne une nouvelle clé, donc un nouveau compte possible. La règle évite les
  comptes en double dans l'usage normal et oblige un robot à tout refaire à chaque compte, sur un vrai téléphone. Les plafonds
  existants (ALTCHA, 10 comptes par jour et par connexion, plafond du serveur) font le reste.
- DeviceCheck écarté : sans équivalent ouvert à tous sur Android, un robot passerait simplement par Android. On paierait en
  confidentialité pour rien.
- Conséquence : deux personnes ne peuvent pas avoir chacune leur compte sur le même téléphone.

## 8. Routes, erreurs, limites, réglages

| Route | Corps ajouté | Réponse |
|---|---|---|
| `POST /api/account/signup/finish` | `attestation: { sorte: "apple" \| "google", preuve }` | inchangée |
| `POST /api/account/attest/begin` (session) | `{}` | `{ jeton }`, étape de 15 min, une par compte |
| `POST /api/account/attest/finish` (session) | `{ jeton, appareil, attestation }`, `appareil` comme dans D42-119 | 204 |

- `attest/finish` n'accepte que la clé de l'appareil qui a ouvert la session. `preuve` : base64 URL, 16 Kio au plus (Apple : environ
  8 Kio ; Google : taille à mesurer).
- Contrôle : une fonction `attestee(session)`, appelée dans `PUT directory/entry`, `POST directory/keypackages` et
  `POST directory/tokens`, avant tout autre travail.

| Erreur | Sens | Ce que fait l'app |
|---|---|---|
| 403 `attestation_requise` | absente ou périmée | atteste, puis recommence une fois |
| 403 `attestation_refusee` | vérification ratée, **sans dire laquelle** | un nouvel essai, puis « Installe l'app officielle » |
| 403 `app_outdated` | preuve juste, version trop ancienne | « Mets à jour l'app » |
| 409 `telephone_deja_lie` | §7 | ouvrir, récupérer ou « Tout effacer » |
| 429 | plus de 10 essais d'`attest/begin` par jour et par compte | attendre minuit |

- À l'inscription, une attestation refusée laisse l'étape valable : la passkey n'est pas à refaire.
- **Version** : iOS `CFBundleVersion` = `majeure.mineure.n` et Android `versionCode` = `majeure × 10⁷ + mineure × 10⁴ + n`, avec
  `n` = `correctif × 100 + construction` ; mineure ≤ 999, correctif et construction ≤ 99, majeure ≤ 209 (plafond de Google Play).
  `SHH_APP_VERSION_MIN` reste le seul réglage de version. Si un ancien iOS ne donne pas l'extension, l'en-tête reste la seule indication
  (à mesurer).
- **`SHH_ATTESTATION`** : `0` (défaut) ; `mesure` : vérifie et compte, ne refuse rien, `att_mois` écrit si la preuve est juste ;
  `exigee`. Dans ces deux modes, quatre compteurs en mémoire, sans plateforme ni compte : juste, absente, refusée, version.
- `exigee` refuse de démarrer sans identifiants d'apps ni clés Google : jamais d'ouverture silencieuse. Clés : `SHH_PLAY_CLE_FILE` (AES,
  secret : fichier de 32 octets, 0400) et `SHH_PLAY_CLE_PUBLIQUE` (vérification, base64 de la Play Console).
- Éteinte (`0`) : `attest/*` répond 404 avec une session, et une attestation envoyée à l'inscription est ignorée.
- `telephone_deja_lie` (§7) ne joue qu'en `exigee` : avant, le site doit pouvoir créer plusieurs comptes sur un même navigateur.
- Plusieurs étapes d'`attest/begin` peuvent vivre à la fois (10 par jour de toute façon) : pas de règle « une par compte » en plus. Un environnement d'essai d'Apple n'est jamais accepté en production.

## 9. Ce que chacun garde ou apprend

| Qui | Apprend | N'apprend pas |
|---|---|---|
| Notre serveur, sur disque | `appareils.att_mois` : mois de la dernière attestation (0 : jamais) ; `sessions.e` : quel appareil connu a ouvert la session | plateforme, modèle, version, certificat, verdict |
| Notre serveur, en mémoire, le temps de la requête | iPhone ou Android, version de l'app, verdict | un identifiant de téléphone |
| Apple | qu'un téléphone atteste notre app, quand, et `D` ; dit tenir des mesures par appareil | compte, pseudo, contacts, messages |
| Google | paquet, version, licence des comptes Google du téléphone, preuve matérielle, `D` ; effacé « après une durée fixe », non précisée | idem ; ni l'adresse du serveur, ni l'usage du jeton |

- Schéma 20 : ces deux colonnes, plus un index sur `appareils.e` (§7). Durée : celle de la ligne de l'appareil ou de la session ; tout
  part avec le compte. L'export du compte montre `att_mois`. Registre des traitements et politique de confidentialité à compléter.
- **Clé App Attest non gardée (choix)** : Apple conseille de la garder et de demander ensuite des « assertions », sans rappeler Apple. Mais
  Apple certifie cette clé : la garder mettrait sur notre disque un repère commun entre un compte et un iPhone. On préfère une clé neuve
  par mois et rien à garder. Prix : un contact par mois avec Apple, et plus de clés qu'il ne le conseille ; à surveiller en essai.
- **Limite honnête** : quelqu'un qui tiendrait à la fois un serveur modifié pour noter `D` et les données d'Apple ou de Google
  relierait un compte à un téléphone. Avec le code publié, `D` n'est jamais écrit.

## 10. Pannes, téléphone changé, site

- **Panne d'Apple ou de Google : échec fermé.** C'est le téléphone qui les contacte ; le serveur ne peut pas distinguer une vraie panne
  d'un robot qui la prétend. Création : « Réessaie un peu plus tard », rien n'est perdu pendant 30 min. Renouvellement : invisible
  grâce aux 7 jours au moins de marge. Panne longue : le propriétaire repasse à `mesure`, à la main.
- **Google change ou coupe les clés** (retour aux clés gérées par Google : effet immédiat) : tous les Android sont refusés. Les compteurs le
  montrent ; passer à `mesure` le temps de réparer.
- **App réinstallée ou téléphone restauré** : clé App Attest perdue, sans effet puisqu'elle n'est pas gardée. Clé d'appareil perdue
  (Android) : c'est un nouvel appareil, règles de D42-119. Sur iOS, elle peut survivre dans le trousseau : à vérifier sur un vrai iPhone.
- **Changement de téléphone** : la clé d'appareil ne se transfère jamais ; le nouveau téléphone atteste la sienne.
- **Téléphone revendu** : une remise à zéro détruit la clé ; l'acheteur crée son compte sans blocage. Vendu sans remise à zéro : l'app
  annonce qu'un compte existe ; « Tout effacer » libère.
- **Site web** : une page web ne peut pas être attestée. En `exigee`, le site ne crée plus de compte, et sa session n'a ni jetons, ni
  annuaire, ni KeyPackages. Elle garde ce que veut D42-149 : voir le compte, retirer un téléphone ou une passkey, répondre à un nouvel
  appareil, exporter, supprimer. Partages et présentation ne changent pas.
- **Exclus** : Android sans services Google (décision du 24 décembre), certains systèmes alternatifs, émulateurs, app iOS sur Mac ; l'app le dit d'abord.

## 11. Limites honnêtes

- Un vrai téléphone piloté par une machine (ferme de téléphones) passe : l'app et le téléphone sont authentiques.
- Un téléphone au système modifié peut parfois tromper Apple ou Google. Avant Android 13, la preuve de Google peut n'être que logicielle.
- L'attestation vaut à l'instant où elle est faite. Entre deux, un jeton de session ou des jetons anonymes sortis d'un téléphone
  débridé marchent ailleurs, dans les limites par jour (100 recherches, 150 jetons de demande).
- Les routes de messages ne vérifient pas l'app, pour rester anonymes : une app modifiée qui a déjà ses conversations peut les lire et ne
  pas effacer. **L'attestation ne rend donc pas sûrs « trois essais » ou « effacé chez l'autre »** (DEC §12) ; elle les rend plus durs à tricher.
- Apple et Google décident qui passe. S'ils refusent notre app ou un modèle de téléphone, ces personnes ne peuvent plus créer de compte.

## 12. Tests et ordre de construction

1. **Apple** : exemple officiel (App ID d'exemple, heure du 21 avril 2026) accepté ; puis chaque champ faussé : un refus par étape du §5.
2. **Google** : jetons fabriqués par le test avec ses propres clés ; `alg` : `none`, HS256, RSA ; `nonce`, paquet, certificat, verdict, date faux.
3. **Vecteur commun** `D` (Go, moteur Rust), dans `engine/vectors`.
4. **Service** : défi rejoué, échu, d'un autre compte ; clé d'un autre appareil ; fin de mois et passage d'année ; `telephone_deja_lie` puis
   suppression du compte ; attestation périmée qui ne coupe ni les boîtes, ni l'export, ni la suppression.
5. **Bloquant, « le serveur ne voit rien »** : ni `D`, ni objet, ni jeton, ni certificat, ni plateforme dans la base, les journaux ou les
   erreurs ; schéma exact ; `TestNoOutgoingHTTP` sans exception ; aucune route sans session ne lit une attestation.
6. **Réglages** : `exigee` incomplète refuse de démarrer ; `mesure` ne refuse rien. **Fuzz** des deux lecteurs. Banc de temps des deux routes.
7. **Vrais téléphones** : iPhone (TestFlight, App Store), Android 13 et plus, Android plus ancien, téléphone débridé, avion, réinstallation.

Ordre : serveur Apple ; revue de `go-jose` ; serveur Google ; schéma et routes en `0` ; apps ; `mesure` pendant les essais ; hausse du quota
Google ; `exigee` à l'ouverture publique. Quota : 10 000 par jour sur 21 jours de renouvellement ≈ 210 000 comptes Android, créations en moins.
Propriétaire, plus tard : activer App Attest pour l'App ID ; lier le projet Google à la Play Console ; télécharger les clés de
réponse et les poser sur le serveur en saisie masquée. (Racine d'Apple : prouvée par l'exemple officiel, revue du 27 décembre §3.)

## 13. À trancher par le propriétaire

**Tranché le 26 décembre 2026, partout selon la recommandation** (`2026-12-24-messagerie-decisions-design.md` §13).

1. Un compte par téléphone par la clé d'appareil seule, sans marque chez Apple (§7) ? **Recommandé : oui.**
2. Panne d'Apple ou de Google : création fermée, sauf passage à la main en `mesure` (§10) ? **Recommandé : oui.**
3. Attestation périmée : bloquer seulement recherche et nouveaux contacts, jamais les conversations (§3) ? **Recommandé : oui.**
4. Ajouter `go-jose` après revue, plutôt qu'ouvrir Internet au serveur (§5) ? **Recommandé : oui.**
5. Ne plus envoyer la version de l'app sur les routes anonymes (§6) ? **Recommandé : oui** ; change la règle de DEC §9 quinquies.

## 14. Sources

- Apple (`developer.apple.com/documentation/devicecheck`) : `validating-apps-that-connect-to-your-server`,
  `establishing-your-app-s-integrity`, `attestation-object-validation-guide`, `assessing-fraud-risk`,
  `preparing-to-use-the-app-attest-service`, `accessing-and-modifying-per-device-data`, `dcdevice`.
- Google (`developer.android.com/google/play/integrity`) : `overview`, `classic`, `standard`, `verdicts`, `setup`, `error-codes`,
  `device-recall`, `terms`.
