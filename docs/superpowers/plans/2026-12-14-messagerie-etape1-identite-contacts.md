# Messagerie, étape 1 : identité, annuaire et demandes de contact (plan, 14 décembre 2026)

> Exécution : tâche par tâche, test d'abord, puis code, tests verts, commit signé (règles du projet).

**But** : deux comptes se trouvent par pseudo (ou QR), l'un envoie une demande, l'autre l'accepte, et ils
partagent un groupe MLS à deux dont chaque membre est prouvé par sa clé de compte. Aucun écran à cette étape :
moteur, serveur, bibliothèque TypeScript et tests de bout en bout. Les écrans viennent avec l'étape 2
(discussions), et seront validés sur maquette puis par captures.

**Conception** : `docs/conception/specs/2026-12-14-messagerie-design.md` §5, §6, §9 bis, §10, §11 ; décisions
détaillées `docs/suivi/2026-12-14-liste-a-faire.md` §5 (elles priment).

**Architecture** : la clé d'identité (Ed25519) vit dans le coffre privé ; chaque appareil a une clé certifiée
par elle, qui devient la credential MLS. Le serveur tient un annuaire (pseudo → `IK`, clé de demandes,
KeyPackages, entrée signée), répond aux recherches sans session contre un jeton anonyme, et garde des boîtes de
demandes scellées qu'il ne sait pas ouvrir. Les règles d'acceptation (2e demande, blocage) sont jugées sur
l'appareil seulement.

**Outils** : Rust (`engine/salon`, `ed25519-dalek =2.2.0`, `sha2`, `hpke-rs` déjà dans l'arbre, OpenMLS
0.9.2), Go 1.26 (`crypto/ed25519`, circl `blindrsa` déjà épinglé, SQLite modernc), Svelte/TS, vitest, e2e.

## Contraintes globales

- Aucune dépendance nouvelle : tout ce qui suit existe déjà dans l'arbre (ed25519-dalek, sha2, hpke-rs, circl).
- Le serveur ne reçoit jamais la graine de l'identité, la clé d'appareil privée, le contenu d'une demande ni la
  liste des contacts ou des blocages (test bloquant « le serveur ne voit rien »).
- Étiquettes nouvelles en `shhgone/v1/…` ; les anciennes `shhdrop/v2/…` ne bougent pas.
- Même résultat sur le site et dans les apps : chaque format a ses vecteurs dans `engine/vectors/`, rejoués en
  Rust et en TypeScript.
- Coffre privé : champs nouveaux **facultatifs**, toujours `v:1` (forme des coffres existants inchangée).
- Recherche : 30 par jour et par compte (jetons) ; réponse de même forme, taille et chemin pour « absent » et
  « introuvable ».
- Salons actuels intacts : le site les garde jusqu'à la sortie de l'app (décision du 14 décembre).
- Rapidité : chaque route nouvelle a un banc Go ; aucun module chargé avant d'être utile.

## Points d'attention (non couverts par la conception, tests ajoutés aux tâches)

1. **Code à 4 chiffres** : 10 000 essais au plus ; à 30 recherches par jour et par compte, il faut de nombreux
   comptes. Test : la recherche « pseudo seul » d'un compte « avec code » rend « absent » (T6).
2. **Demande rejouée** : un dépôt copié par le serveur ne doit pas créer deux contacts. Test : la même demande
   ouverte deux fois est reconnue (empreinte gardée) (T8).
3. **Certificat d'une autre `IK`** : une credential dont le certificat est valide mais d'une autre `IK` que celle
   de la demande est refusée (T2).
4. **Coffre plein** (256 Kio) : contacts et blocages ajoutés jusqu'à la limite ; au-delà, erreur claire, rien de
   perdu (T4).
5. **Horloge** : la date du certificat est le jour du serveur (en-tête `Date`), jamais celle de l'appareil (T8).

---

### Task 0: mesure de départ (rapidité)

**Fichiers** : `docs/suivi/2026-12-14-mesure-rapidite.md` (nouveau), `web/scripts/check-dist.mjs`,
`server/internal/compte/*_bench_test.go` (nouveau).

- [ ] Relever, build de production : octets brotli de chaque fichier de `web/dist/assets` et des pages ;
      quels modules chaque page charge à l'ouverture (Playwright, onglet Réseau) ; `pdf-frame.js` (1,6 Mo) doit
      n'être demandé qu'à l'ouverture d'un PDF, le module des jetons (177 Ko) qu'au paiement.
- [ ] Bancs Go des routes de compte existantes (`BenchmarkSession`, `BenchmarkLireCoffre`) : ns/op et allocs.
- [ ] Écrire les chiffres dans le document de mesure, avec la liste de ce qui se charge sans servir.
- [ ] Plafond **bloquant** dans `web/scripts/check-dist.mjs` (décision du propriétaire, 14 décembre, remplace
      D42-112) : pour chaque fichier suivi, mesure de départ + 10 % ; dépassement = échec du build, avec le nom du
      fichier et les deux tailles ; test vitest du script (dépassement refusé, taille égale acceptée).
- [ ] Commit : « Mesure de départ de la rapidité ».

### Task 1: identité du compte, certificat d'appareil, code de sécurité (moteur)

**Fichiers** : créer `engine/salon/src/identite.rs` ; `engine/salon/src/lib.rs` (exports) ;
tests `engine/salon/tests/identite.rs` ; vecteurs `engine/vectors/identite-v1.json`.

**Produit** :
- `pub struct CleIdentite` (graine 32 o, `Zeroize`) ; `CleIdentite::depuis_graine(&[u8;32])`,
  `CleIdentite::ik(&self) -> [u8;32]`.
- `pub struct Certificat { ik: [u8;32], appareil: [u8;32], jour: u32, sig: [u8;64] }`, 132 o encodés
  `ik ‖ appareil ‖ jour (u32 BE) ‖ sig` ; signé sur `"shhgone/v1/identite/appareil" ‖ ik ‖ appareil ‖ jour`.
- `pub fn certifier(cle: &CleIdentite, appareil: &[u8;32], jour: u32) -> Certificat`
- `pub fn lire_certificat(octets: &[u8]) -> Result<Certificat>` (vérifie la signature, `verify_strict`).
- `pub fn code_securite(ik_a: &[u8;32], ik_b: &[u8;32]) -> String` : 60 chiffres, construction « NumericFingerprint »
  de Signal (SHA-512 itéré 5 200 fois sur `version ‖ ik`, 30 chiffres par côté, côtés triés).

- [ ] Tests : `certificat_aller_retour`, `certificat_signature_fausse_refusee`, `certificat_ik_changee_refusee`,
      `code_symetrique` (`code(a,b) == code(b,a)`), `code_60_chiffres`, `vecteurs_identite` (fichier à jour,
      `SHH_GEN_IDENTITE=1` le régénère, comme `compte_v3.rs`).
- [ ] Les voir échouer ; coder ; les voir passer (`cargo test -p shhdrop-salon identite`).
- [ ] Commit.

### Task 2: credential MLS de compte et groupe à deux (moteur)

**Fichiers** : `engine/salon/src/groupe.rs` ; tests `engine/salon/tests/compte_mls.rs`.

**Consomme** : `Certificat`, `CleIdentite` (T1). **Produit** :
- `pub struct IdentiteCompte { signataire: SignatureKeyPair, certificat: Certificat }`,
  `IdentiteCompte::nouvelle(cle: &CleIdentite, jour: u32) -> Result<Self>` (clé d'appareil tirée au hasard).
- `fn credential(&self) -> CredentialWithKey` : `BasicCredential` = certificat (132 o), `signature_key` = clé
  d'appareil.
- `pub fn lire_credential_compte(c: &Credential, cle_signature: &[u8]) -> Result<Certificat>` : refuse si le
  certificat est faux ou si la clé d'appareil diffère de `cle_signature`.
- `pub fn key_package_compte(id: &IdentiteCompte) -> Result<Vec<u8>>` (dernier recours, comme `key_package`).
- `pub fn creer_conversation(id: &IdentiteCompte, kp_autre: &[u8], ik_attendue: &[u8;32]) -> Result<(Conversation, Vec<u8> /* Welcome */)>`
  et `pub fn rejoindre_conversation(id: &IdentiteCompte, welcome: &[u8], ik_attendue: &[u8;32]) -> Result<Conversation>`.
  L'ancienne `Identite` (siège ‖ nonce) reste pour les salons.

- [ ] Tests : `conversation_a_deux`, `credential_certificat_faux_refuse`, `credential_autre_ik_refusee`
      (point d'attention 3), `kp_suite_0x004e_seulement`, `salon_existant_inchange` (les tests de `groupe.rs`
      passent toujours).
- [ ] Échec, code, succès ; `cargo clippy` sans avertissement.
- [ ] Commit.

### Task 3: demande scellée et QR (moteur)

**Fichiers** : créer `engine/salon/src/demande.rs` ; vecteurs `engine/vectors/demande-v1.json`.

**Produit** :
- Clé de demandes : paire HPKE X-Wing (suite de 0x004E) dérivée de la graine d'identité par HKDF
  (`"shhgone/v1/demandes"`) ; `pub fn cle_demandes_publique(cle: &CleIdentite) -> Vec<u8>`.
- `pub struct Demande { ik: [u8;32], entree_signee: Vec<u8>, welcome: Vec<u8>, message: String /* ≤ 200 car., texte seul */ }`
- `pub fn sceller_demande(d: &Demande, cle_pub_b: &[u8]) -> Result<[u8; TAILLE_DEMANDE]>` : HPKE base (RFC 9180,
  hpke-rs), contenu bourré à taille fixe `TAILLE_DEMANDE = 16 384`.
- `pub fn ouvrir_demande(cle: &CleIdentite, blob: &[u8]) -> Result<(Demande, [u8;32] /* empreinte */)>`.
- QR : `pub fn invitation_qr(cle: &CleIdentite, secret: &[u8;16]) -> String` et `lire_invitation_qr`
  (`shg1:` + base64url de `ik ‖ cle_demandes ‖ secret` ; aucun lien d'appareil possible par ce format).

- [ ] Tests : `demande_aller_retour`, `demande_taille_fixe`, `demande_message_trop_long_refuse` (201 car.),
      `demande_lien_ou_controle_refuse` (texte nettoyé, comme `texte.rs`), `demande_mauvaise_cle_refusee`,
      `qr_aller_retour`, `vecteurs_demande`.
- [ ] Échec, code, succès. Commit.

### Task 4: liaison wasm et coffre (site, banc d'essai)

**Fichiers** : `engine/salon-wasm/src/lib.rs` (exports `identiteNouvelle`, `certifier`, `codeSecurite`,
`cleDemandesPublique`, `certifierCleDemandes`, `scellerDemande(d, ik_b, cle_b, cert_b)` (le moteur vérifie
le certificat de clé lui-même), `ouvrirDemande`, `verifierDemande`, `lireEntreeSignee`, `preuveQr`,
`boiteDemandes`, `invitationQr`, `lireInvitationQr`, `keyPackageCompte`) ;
`web/src/account/vaults.ts` (champs facultatifs) ; créer `web/src/contacts/moteur.ts` (chargé à la demande,
jamais à l'ouverture d'une page) ; tests `web/src/contacts/moteur.test.ts`, `web/src/account/vaults.test.ts`.

**Coffre privé, champs facultatifs** (écrits seulement s'ils existent) : `identite` (graine, hex),
`contacts: {ik, pseudo, verifie, depuis}[]`, `refuses: ik[]`, `bloques: ik[]`, `boite` (`s_boite`, hex),
`qr` (secret du QR en cours, hex), `entree` (dernière entrée signée reçue du serveur).

- [ ] Tests : vecteurs `identite-v1.json` et `demande-v1.json` rejoués en TS, chaque section de refus
      parcourue en entier (aucun cas choisi à la main : un cas ajouté au fichier est testé d'office) ; coffre ancien relu et réécrit à
      l'identique (forme inchangée) ; coffre avec les nouveaux champs aller-retour ; coffre plein → erreur
      `coffre_trop_grand`, coffre précédent intact (point d'attention 4).
- [ ] `npm test`, `npm run check`, build : verts ; taille du module du salon notée dans le document de mesure.
- [ ] Commit.

### Task 5: annuaire (serveur)

**Fichiers** : créer `server/internal/annuaire/` (`annuaire.go`, `base.go`, `signature.go`, tests) ;
`server/internal/api/handlers_annuaire.go` ; enregistrement dans `api/api.go` ; spec §9.5 si une table de
compteurs est ajoutée (`TestNoUnlistedCounter`).

**Table** `annuaire(h BLOB(16) PK, cle_recherche BLOB(32) UNIQUE NULL, ik BLOB(32) NOT NULL, cle_demandes BLOB NOT NULL, cert_cle BLOB(64) NOT NULL, boite BLOB(16) UNIQUE NOT NULL, jour INTEGER) WITHOUT ROWID` ;
`kp(h BLOB(16), n INTEGER, kp BLOB, dernier_recours INTEGER, PRIMARY KEY(h, n)) WITHOUT ROWID`.

**Niveaux** : trouvable → `cle_recherche = EmpreintePseudo(canon)` ; avec code → `EmpreintePseudo(canon ‖ "#" ‖ code4)` ;
introuvable → `NULL` (l'entrée existe pour le QR et les liens). La même clé `K_pseudo` sert.

**Entrée signée** : Ed25519 (`crypto/ed25519`), graine dérivée par HKDF de la clé serveur (`"shhgone/v1/serveur/annuaire"`) ;
format exact du moteur (`demande.rs`, `lire_entree_signee`) : `len u8 ‖ pseudo canon (1..=64 o) ‖ ik ‖ jour u32 BE ‖ sig64`,
signature sur `"shhgone/v1/annuaire" ‖ len ‖ pseudo ‖ ik ‖ jour`. Le pseudo signé est déjà sous la forme que le moteur
accepte (NFC, sans blanc autour, sans caractère de contrôle, d'inversion ni d'étiquette). Clé publique servie par
`GET /api/directory/key`. Le serveur ne garde aucun pseudo en clair (seulement `p_empreinte` et `p_exact`) : à
`PUT /api/directory/entry` l'appareil envoie son pseudo affiché, le serveur vérifie `EmpreinteExacte(pseudo) = p_exact`
(ou, si `p_exact` est vide, `EmpreintePseudo(canon) = p_empreinte`), signe et rend l'entrée sans la stocker ; l'appareil la
garde (champ `entree` du coffre) et la joint à ses demandes. Changement de pseudo : `cle_recherche` remise à `NULL`
jusqu'au prochain `PUT` de l'appareil. À l'écriture, le serveur vérifie `cert_cle` (Ed25519 de `ik` sur
`"shhgone/v1/cle-demandes" ‖ cle_demandes`, clé de 1 216 o) et refuse sinon.

**Routes (session)** : `PUT /api/directory/entry` (ik, cle_demandes, cert_cle, boite, niveau, code ; rend l'entrée signée) ;
`POST /api/directory/keypackages` (≤ 20, dont 1 de dernier recours) ; `DELETE /api/directory/entry`.

- [ ] Tests Go : `TestEntreeNiveaux` (3 niveaux), `TestEntreeSigneeVerifiable` (rejoue les sections `entrees` et
      `refus_entree` de `engine/vectors/demande-v1.json` avec la graine serveur du fichier, octet pour octet, plus un
      pseudo non ASCII en NFC, « Chloé »), `TestCertCleRefuse`, `TestPseudoChangeMetAJour`,
      `TestSuppressionCompteVideAnnuaire`, `TestRienDeSecretStocke` (colonnes = celles ci-dessus seulement).
- [ ] `go test -race ./internal/annuaire ./internal/api` vert ; banc `BenchmarkEcrireEntree`.
- [ ] Commit.

### Task 6: jetons gratuits et recherche sans session (serveur)

**Fichiers** : `server/internal/annuaire/jetons.go` (réutilise le schéma de `paiement/jetons.go` : clés par jour,
`cles_jetons`, circl `blindrsa`) ; `internal/limits/compte.go` ; `handlers_annuaire.go`.

**Produit** :
- Émetteurs `recherche` et `demande` ; `POST /api/directory/tokens` (session) rend au plus 30 jetons de
  recherche et 20 de demande par compte et par jour (`AllowJetonsAnnuaire(h)`, compteur HMAC du jour).
- `POST /api/directory/search` **sans session** : `{pseudo, code?, jeton}` → `{trouve:false}` ou
  `{trouve:true, ik, cle_demandes, boite, kp}` ; un KeyPackage non de dernier recours est
  consommé, sinon le dernier recours est rendu. Jeton dépensé même si absent. La réponse porte aussi `cert_cle`.
- `POST /api/requests/{boite}/key` **sans session**, jeton `demande` (chemin du QR, qui ne porte que
  `ik ‖ boite ‖ secret`) : `{ik, cle_demandes, cert_cle, kp}` pour la boîte, KeyPackage consommé
  comme pour la recherche ; boîte inconnue → même réponse et même code que « absent ».
- Limite par connexion en plus (`AllowRecherche(ip)`, clé HMAC du jour, en mémoire).
- `POST /api/directory/suggest` **sans session**, jeton `recherche` : `{debut}` (3 caractères ou plus, forme canonique)
  → au plus 5 pseudos affichés de comptes « trouvables » commençant par `debut`, tri : égal, puis plus court, puis
  alphabétique. Colonne `pseudo_affiche TEXT NULL` de `annuaire`, remplie seulement au niveau « trouvable » (et `canon`
  indexé pour le préfixe), vidée à tout autre niveau et au changement de pseudo. Tests : `TestSuggestionsTrouvablesSeuls`,
  `TestSuggestionsTri`, `TestSuggestionsMoinsDe3Refusees`, `TestSuggestionsJeton`.

- [ ] Tests : `TestRechercheAbsentEtIntrouvableIdentiques` (même corps, même code, même nombre de requêtes SQL),
      `TestRechercheAvecCodeSansCodeAbsent` (point d'attention 1), `TestJetonUneFois`, `TestJetons30ParJour`,
      `TestRechercheSansSession` (l'en-tête de session n'est jamais lu, comme `TestSessionJamaisLueAilleurs`),
      `TestKeyPackageConsomme`, `TestCleParBoite` (QR : boîte connue, inconnue identique à absent, jeton exigé).
- Rattrapage après restauration (décision du propriétaire, 14 décembre) : les clés de jetons ne sont jamais dans une
  sauvegarde ; après une restauration le serveur en tire de nouvelles et publie, pour chaque jour, la clé publique
  (SPKI) signée par la clé Ed25519 de l'annuaire (`"shhgone/v1/annuaire/cle-jetons" ‖ sorte ‖ jour u32 BE ‖ spki`).
  L'appareil accepte une clé différente pour un jour déjà vu seulement si cette signature est valable (au lieu du
  refus S17) ; sinon il refuse comme avant. Serveur fait en T7, appareil en T8.
- [ ] Banc `BenchmarkRecherche` (cible notée dans le document de mesure).
- [ ] Commit.

### Task 7: boîte de demandes (serveur)

**Fichiers** : `server/internal/annuaire/boites.go`, tests ; routes dans `handlers_annuaire.go`.

**Produit** : boîte = `SHA-256("shhgone/v1/boite-demandes" ‖ s_boite)[:16]` (`s_boite` tiré par l'appareil,
gardé dans le coffre). `POST /api/requests/{boite}` (sans session, jeton `demande`, corps de 16 384 o exactement) ;
`POST /api/requests/{boite}/read` (preuve `s_boite`) rend les dépôts ; `POST /api/requests/{boite}/ack` les
efface. Purge à 30 jours (`historique` / tâche de purge existante). Table `demandes(boite, n, blob, jour)`.
Boîte dérivée par le serveur : `PUT /api/directory/entry` reçoit `s_boite` (plus `boite`) et calcule la boîte ; une
boîte déjà prise par un autre compte ne peut donc plus être réclamée (contrainte d'unicité traduite en 409, jamais 500).
Le serveur ne garde jamais `s_boite` : seulement la boîte. Rattrapage signé des clés de jetons (Task 6) : route
`GET /api/directory/token-keys` rendant, par sorte et par jour publié, `{jour, spki, sig}` signé par la clé de l'annuaire.

- [ ] Tests : `TestDepotTailleFixe`, `TestReleveSansSecretRefusee`, `TestAckEfface`, `TestPurge30Jours`,
      `TestDepotSansJetonRefuse`, `TestServeurNeLitPasLeContenu` (blob stocké tel quel).
- [ ] Commit.

### Task 8: bibliothèque de contacts (TypeScript)

**Fichiers** : créer `web/src/contacts/api.ts` (appels, sur le modèle de `account/api.ts`),
`web/src/contacts/regles.ts` (règles pures), `web/src/contacts/contacts.ts` (flux) ; tests à côté.

**Règles** (`regles.ts`, fonction pure `decider(demande, etat) -> "nouvelle" | "seconde" | "ignoree" | "deja_vue"`) :
1re demande d'une `IK` → « nouvelle » (notification, Accepter / Refuser) ; demande d'une `IK` refusée →
« seconde » (sans notification, centre de l'app avec pastille, Accepter / Bloquer) ; `IK` bloquée → « ignorée »
(jetée sans réponse) ; empreinte déjà ouverte → « déjà vue » (point d'attention 2).

**Flux** : `inscrireAnnuaire(niveau, code?)` (création de l'identité si absente, jour du certificat = en-tête
`Date` du serveur, point d'attention 5) ; `chercher(pseudo, code?)` ; `envoyerDemande(resultat, message)` ;
`releverDemandes()` ; `accepter`, `refuser`, `bloquer` (coffre mis à jour avant l'accusé de relève).

**Authentification** (ordre imposé) : à l'envoi, `ik` du QR ou de la recherche comparée à celle de la réponse du
serveur, puis `scellerDemande` (qui vérifie `cert_cle`) ; à la réception, `ouvrirDemande`, puis `verifierDemande`
(échec = « non vérifié » affiché, la demande n'est pas rejetée pour autant), puis `rejoindre_conversation` avec
`ik_attendue = d.ik` ; rien n'est montré comme venant de cette `IK` avant. Secret du QR à usage unique : la
première demande acceptée avec une `preuve_qr` valide fait tirer un nouveau secret (`qr` du coffre, nouveau QR) ;
une preuve d'un ancien secret ne vaut rien. Le code de sécurité n'est jamais calculé avec sa propre `IK` des deux côtés.

- [ ] Tests unitaires : toutes les branches de `decider` ; flux avec un faux serveur (ordre : coffre écrit,
      puis `ack`) ; recherche avec et sans code ; `ik` du serveur différente de celle du QR → envoi refusé ;
      entrée invalide → « non vérifié » ; secret QR réutilisé → preuve sans valeur.
- [ ] Commit.

### Task 9: bout en bout et « le serveur ne voit rien »

**Fichiers** : `web/e2e/contacts.test.ts` (nouveau) ; `web/e2e/compte-sees-nothing.test.ts` (étendu).

- [ ] Deux comptes (passkeys simulées) : A trouve B par pseudo, envoie une demande avec message ; B l'accepte ;
      le groupe à deux échange un message ; le code de sécurité est le même des deux côtés.
- [ ] B refuse, A redemande : « seconde » ; B bloque, A redemande : rien n'arrive.
- [ ] B « introuvable » : recherche → absent ; QR → demande reçue.
- [ ] « Le serveur ne voit rien » : aucune requête ne contient la graine, la clé privée d'appareil, le message de
      la demande ni la liste des contacts ; la recherche ne porte aucune session.
- [ ] Tests locaux verts (`npm test`, `npm run check`, build, e2e des parties modifiées, `go test -race`), push,
      suivi du workflow `ci` ; mesures finales dans le document de mesure (avant / après).
- [ ] Commit.

## Hors de cette étape

Transport des conversations (boîtes anonymes, `SHC4`) : étape 2. Pseudo jetable, certification « Officiel »,
suppression après 12 mois, retrait d'OxaPay, renommage Shhgone : plans à part.
