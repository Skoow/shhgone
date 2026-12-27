# Shhdrop — règles du projet

Partage chiffré de bout en bout, sans compte, avec liens qui s'autodétruisent.
Spécification de référence : `docs/conception/specs/2026-11-03-shhdrop-design.md`.

## Priorités (dans cet ordre)

1. Sécurité et confidentialité.
2. Exactitude (aucune erreur de logique).
3. Simplicité : ne rien coder qui ne serve pas la spécification.

## Vigilance permanente

À chaque étape (spécification, plan, code, revue, mise en ligne), signaler de soi-même, sans attendre qu'on le demande :

- ce qui **manque** et dont on n'a pas encore parlé ;
- toute **erreur**, contradiction ou ambiguïté, y compris dans la spécification ou dans un choix déjà validé ;
- ce qui est **inutile** ou trop complexe pour ce que ça apporte ;
- tout **risque** de sécurité, de confidentialité, légal ou d'exploitation ;
- ce qui peut être **automatisé** pour que le propriétaire ait le moins possible à faire lui-même, sans jamais affaiblir la sécurité : un secret n'est jamais affiché par une session partagée ni collé dans une conversation ; le propriétaire ne tape un secret que dans sa propre fenêtre SSH, en saisie masquée.

Chaque signalement donne la gravité, l'endroit, le problème et une correction concrète. On ne corrige pas en silence un choix validé : on le signale et on propose.

## Le serveur décide (décision du propriétaire, 26 décembre 2026, D42-178)

Tout ce que le serveur peut vérifier sans rien apprendre de plus est vérifié et autorisé par lui, jamais par l'app
seule. Chaque nouvelle fonction dit ce que peut faire une app modifiée et qui l'en empêche, et repasse la liste
d'attaques de `docs/suivi/2026-12-26-audit-securite.md` §6 (injections, XSS, CSRF, chemins, débordements, secrets,
sessions…).

## Rapidité (décision du propriétaire, 14 décembre 2026)

Serveur, base de données, API, moteur et site sont pensés pour répondre le plus vite possible, sans rien
retirer des fonctions, de la stabilité, de la sécurité ni de la confidentialité :
- aucune bibliothèque ni aucun code qui ne sert pas : chaque dépendance se justifie, celles qu'on n'utilise plus
  sont retirées ;
- le site ne télécharge que ce que l'écran affiché utilise : modules lourds (moteur wasm, aperçu PDF, langues)
  chargés seulement quand on en a besoin ;
- pas de plafond de taille (décision du propriétaire, 14 décembre 2026) : on n'utilise que ce qui est nécessaire, chaque
  ajout se justifie à la relecture, et le code inutile des bibliothèques (surface d'attaque) est retiré ou évité ;
- chaque nouvelle route du serveur a son banc de temps de réponse (Go), noté avant et après chaque optimisation ; une
  route lente se justifie ou se corrige, sans blocage de la CI ;
- on mesure avant et après chaque optimisation (preuve, comme pour les tests).
- code sobre, comme écrit par une équipe soigneuse (décision du propriétaire, 14 décembre 2026) : pas de commentaire
  qui répète le code, pas de couche, d'abstraction ni de vérification en double sans raison, pas de code « au cas où »,
  noms courts et justes ; la relecture de chaque tâche le vérifie.

## Juste milieu (décision du propriétaire, 16 décembre 2026)

Sécurité (pour toutes les apps) et confidentialité (surtout pour la nôtre) restent les deux points cruciaux, et on
reste toujours un cran au-dessus des autres messageries. Mais avant d'ajouter une protection, une limite ou un
filtre, on se demande si elle vaut ce qu'elle coûte, au regard de ce qui est déjà fait et de ce qui viendra :
- on refuse ce qui ralentit l'app, alourdit le code, crée des cas trop exceptionnels à retester à chaque mise à
  jour (et qu'on oublierait aux versions suivantes), des bugs ou des problèmes de logique ;
- filtres et limites restent simples et peu nombreux ;
- quand une protection est écartée pour ces raisons, la limite qui reste est écrite honnêtement dans la conception.

## Interface (décision du propriétaire, 11 décembre 2026)

Le site se pense comme une app, sur ordinateur comme sur téléphone (le téléphone n'est jamais une version
réduite de l'ordinateur) :

- simple, beau, calme : aucun bruit, aucune répétition (une information n'est dite qu'à un seul endroit) ;
- le moins de fenêtres, de pages et d'étapes possible ; ce qui est important se voit tout de suite ;
- aucun texte posé en vrac : une information secondaire passe par le même petit composant d'information
  (icône « i »), partout ; des libellés courts ;
- des éléments qui ne bougent pas quand on ouvre un détail ; des animations fluides, ou aucune ;
- chaque écran est vérifié par des captures, sur téléphone et sur ordinateur, avant d'être annoncé fait.

## Règles techniques

- Apps iOS et Android natives prévues plus tard (spécification D42-20 : moteur commun en Rust, interface Flutter), **pas développées pour l'instant**. Tout choix de format, de chiffrement, d'API ou de lien doit rester utilisable tel quel par ces apps ; signaler tout ce qui ne marcherait que dans un navigateur.

- Aucune crypto maison : bibliothèques reconnues uniquement, avec les paramètres de la spécification. Site : WebCrypto pour AES-GCM et les nombres aléatoires, bibliothèques Rust reconnues (RustCrypto : hkdf, sha2, hmac, argon2, subtle) dans le moteur pour le reste ; apps : RustCrypto, libsodium ou bibliothèques du système (moteur Rust, sous-projet 1, validé le 10 novembre). Exception, salon : OpenMLS (version épinglée) sur RustCrypto, avec son propre AES-GCM (OpenMLS ne peut pas utiliser WebCrypto), dans le même moteur Rust pour le site (module wasm à part) et les apps (validé par le propriétaire, 12 novembre) ; suite hybride post-quantique X25519 + ML-KEM-768 en AES-256-GCM depuis le 1er décembre (D42-48, D42-49), sous le code 0x0011 depuis le 24 décembre 2026 (décision du propriétaire : OpenMLS 0.10.0, code de draft-ietf-mls-pq-ciphersuites-08, encore provisoire ; avant : 0x004E ; la norme finale viendra par montée de version), toujours sur RustCrypto, jamais libcrux, sauf `libcrux-sha3` (= 0.0.13, SHAKE256 seulement), dépendance obligatoire de hpke-rs 0.8.3 pour dériver les clés X-Wing de la suite 0x0011 (exception du propriétaire, 14 décembre 2026, version changée le 24 décembre 2026, à retirer dès qu'OpenMLS ou hpke-rs s'en passent ; revues `docs/conception/revues/2026-12-01-revue-mls-post-quantique.md` et `docs/conception/revues/2026-12-24-revue-openmls-0-10.md`). Exception, jetons anonymes des offres payantes (Privacy Pass, RSA aveugle, RFC 9474 et 9578 type 2, RSABSSA-SHA384-PSS-Deterministic) : crate Rust `blind-rsa-signatures` (= 0.19.0) dans le moteur pour le site et les apps, et `github.com/cloudflare/circl` (v1.6.5, `blindsign/blindrsa`) dans le serveur Go, versions exactes épinglées après revue de chaîne d'approvisionnement, mêmes résultats prouvés par des vecteurs communs (décision du propriétaire, 19 novembre ; conception `docs/conception/specs/2026-11-19-paiement-design.md` §7, §12 ; ajoutées le 19 novembre). Compte (décision du propriétaire, 22 novembre) : passkeys vérifiées par `github.com/go-webauthn/webauthn` v0.18.2 (et ses dépendances aux versions exactes de `docs/conception/revues/2026-11-22-revue-go-webauthn.md`, épinglées après revue de chaîne d'approvisionnement ; signatures vérifiées par la bibliothèque standard de Go), clé du coffre ouverte par l'extension PRF de WebAuthn ou par une clé de récupération, avec HKDF-SHA-256 et AES-256-GCM (conception `docs/conception/specs/2026-11-22-compte-passkey-design.md` §5, §6). Attestation de l'app (décision du propriétaire, 26 décembre 2026, D42-155) : jetons Play Integrity de Google ouverts et vérifiés sur le serveur, sans sortie réseau, par `github.com/go-jose/go-jose/v4` v4.1.9 (A256KW, A256GCM et ES256 seulement ; revue `docs/conception/revues/2026-12-27-revue-go-jose.md`), attestations d'Apple par la bibliothèque standard de Go et `fxamacker/cbor/v2`. Exception, HMAC-SHA1 imposé par un protocole standard, jamais pour protéger un contenu (validé par le propriétaire, 22 novembre) : identifiants temporaires du relais d'appel TURN (« REST », `crypto/hmac` et `crypto/sha1` de Go, vérifiés par pion/turn épinglé ; le média reste chiffré de bout en bout par DTLS-SRTP ; conception `docs/conception/specs/2026-11-20-appels-design.md` §5). Paiement dans les apps (décision du propriétaire, 26 décembre 2026, D42-174) : tout ce qui protège est gratuit, offre Confort par abonnement avec l'achat intégré d'Apple et de Google. Paiement sur le site (décision du 19 novembre, modifiée les 1er et 23 décembre, D42-44 et D42-121) : paiement unique par carte bancaire, sans abonnement ni prélèvement, chez un prestataire à choisir (tant qu'aucun n'est branché : aucun paiement possible, les offres payantes s'affichent avec « Bientôt »), par redirection vers sa page de paiement, jamais de script tiers dans nos pages ; le serveur ne garde que l'empreinte du pass, jamais d'identité, de pays ni de montant, sauf le nom que le propriétaire donne lui-même à un accès offert, pour des personnes qu'il connaît (décision du propriétaire, 25 novembre ; comptes sur mesure retirés le 26 novembre). Le site et les apps doivent donner les mêmes résultats, prouvés par des vecteurs de test communs (décision du propriétaire, 10 novembre).
- Le serveur ne doit jamais recevoir ni stocker de contenu, de nom de fichier, de clé ou de mot de passe en clair. Le test « le serveur ne voit rien » bloque toute mise en ligne.
  Aucune exception : le séquestre du profil a été retiré le 22 novembre (conception `docs/conception/specs/2026-11-22-compte-passkey-design.md` §8). Le serveur ne reçoit jamais la sortie PRF d'une passkey, la clé de récupération ni la clé du compte ; il ne garde que les clés publiques des passkeys, les enveloppes chiffrées (4 au plus par passkey) et l'empreinte `v_r` (test bloquant « le serveur ne voit rien » du compte).
- Aucune ressource tierce sur le site : pas de CDN, de police externe, d'analytics ni de traceur, sans exception (le repli Google reCAPTCHA de la spécification §26 a été retiré le 24 novembre, décision du propriétaire).
- Aucune adresse IP enregistrée sur disque. Seule exception (décision du propriétaire, 8 décembre 2026, D42-107) : les traces d'un incident de sécurité présumé, prises par `deploy/urgence.sh` (compromission présumée seulement), gardées pour l'enquête puis détruites, 6 mois au plus, ou, si une plainte est déposée, jusqu'à la fin de la procédure (décision du propriétaire, 9 décembre 2026, D42-110) ; transmises seulement à la police ou à la gendarmerie (plainte), à l'avocat et à la CNIL (conception `docs/conception/specs/2026-12-08-alertes-urgence-design.md` §8 ; registre des traitements, T13).
- Passkeys du compte : `navigator.credentials` n'est appelé que dans `web/src/account/navigateur.ts` (la démo le remplace par une passkey simulée, jamais de vraie passkey) ; aucune requête entre le geste et la cérémonie ; la sortie PRF ne quitte jamais l'appareil (liste blanche de `clientExtensionResults`). Sur l'appareil, seule la base `shhdrop-compte` garde le compte (la session, toujours gardée depuis le 2 décembre (D42-65, plus de case « Rester connecté »), clé locale si la passkey n'ouvre pas les données, et sur ordinateur le chemin de passkey retenu pour la connexion : téléphone ou cet ordinateur, décision du propriétaire du 26 novembre ; depuis le 2 décembre (D42-59), une passkey n'est plus jamais créée sur l'ordinateur, seulement sur le téléphone, et « cet ordinateur » ne sert plus qu'aux passkeys d'ordinateur déjà existantes ; et les plus grands numéros de version vus des coffres, pour refuser un retour en arrière : deux entiers et une empreinte du compte, décision du propriétaire du 1er décembre, D42-43 ; et l'état chiffré des conversations de la messagerie (décision du propriétaire, 15 décembre 2026) ; et la clé de la liste de Salons, chiffrée ; et une copie du réglage du verrou d'ouverture (activé ou non, délai), liée à l'empreinte du compte, lue seulement au chargement avant le coffre de profil, où le réglage vit et suit la personne (verrou d'ouverture depuis le 16 décembre 2026, décision du propriétaire, à la place de l'effacement après 60 min : Face ID, empreinte ou code du téléphone par la passkey, activé par défaut, désactivable, redemandé après 5 min en arrière-plan, jamais pendant un appel (décision du propriétaire, 19 décembre 2026), délai réglable : immédiat, 1 min, 5 min, 15 min, 1 h ; décision du propriétaire du 17 décembre 2026 pour cette copie ; apps, décision du propriétaire, 26 décembre 2026 : immédiat, 15 min, 1 h, 6 h ou désactivé), chiffrées par une clé non extractible et effacées par « Se déconnecter ». Seule exception (décision du propriétaire, 20 décembre 2026, D42-119) : la base `shhdrop-appareil` garde la clé d'appareil (ECDSA P-256 non extractible, une par appareil, qui prouve au serveur un appareil déjà connu du compte), ni effacée ni changée par « Se déconnecter » ; rien d'autre n'y est gardé. Apps (décision du propriétaire, 25 décembre 2026) : le moteur commun garde en plus sur l'appareil la réserve de jetons anonymes de recherche et de demande (jetons du jour seulement, qui ne disent rien de la personne), chiffrée par le trousseau du système et effacée par « Se déconnecter ».
- Toute modification passe par des tests. On n'annonce rien comme « fait » sans preuve (tests passés, captures).
- Ne jamais écrire « 100 % sécurisé ».

## Git

- Commits : auteur ET committer = adresse anonyme GitHub du propriétaire (`Skoow <190851638+Skoow@users.noreply.github.com>`, réglée dans la configuration locale du dépôt : `git config user.name Skoow` et `git config user.email 190851638+Skoow@users.noreply.github.com`), signés par la clé de l'environnement de développement (acceptée par le serveur, verrou V1). Jamais l'e-mail personnel du propriétaire. Aucune ligne Co-Authored-By ni mention d'outil dans les messages (décision du propriétaire, 2 décembre 2026 ; historique remplacé par un seul commit le même jour).
- Travail poussé régulièrement sur GitHub : la machine de développement peut être réinitialisée à tout moment.
- Tout le travail se fait directement sur la branche `main` (décision du propriétaire) : pas de branche de travail.
- Tests : la suite complète ne tourne qu'à un seul endroit, la CI de GitHub (décision du propriétaire, 10 décembre 2026, pour aller plus vite et ménager le quota). Avant chaque push, en local : tests unitaires (`npm test`), `npm run check`, build du site et tests de bout en bout des parties modifiées, au vert. Après le push, la session de développement suit le workflow `ci` de ce commit ; un test rouge est revu, corrigé et repoussé aussitôt. Les tests navigateur (job `ui`, ≈ 1 h 30) ne tournent ni à chaque push ni dans `release.yml` : seulement la nuit ou lancés à la main (onglet Actions, « Run workflow »), ce que la session fait sur le commit candidat. On ne pose une étiquette de version que sur un commit dont le workflow `ci`, job `ui` compris, est entièrement vert. Correctif urgent (décision du propriétaire, 11 décembre 2026 ; la 1.0.7 en est le premier) : en local, seulement les tests de ce qui a changé (paquet Go touché, script touché, test navigateur du défaut, qui doit échouer sans la correction) ; dans la CI, le workflow `ci` du push, jamais sauté (il porte le test bloquant « le serveur ne voit rien » et les builds reproductibles sur lesquels repose la signature), et le job `ui` lancé à la main avec le filtre `ui_filtre` sur les tests concernés, jamais toute la suite ; l'étiquette se pose quand ces deux-là sont verts, et la suite complète de la nuit suivante vérifie le reste. Appels (décision du propriétaire, 11 décembre 2026) : `release.yml` relance toujours les tests navigateur des appels (job `appels` de `ci.yml`, configuration de production « paiement fermé » comprise) et ne signe rien s'ils échouent ; après l'installation, `deploy.sh` et `etat.sh` vérifient que le site annonce les appels ouverts.

## Langue

Échanges et documentation en français ; code et messages de commit techniques en français ou en anglais, au choix, mais de façon cohérente dans un même fichier.
