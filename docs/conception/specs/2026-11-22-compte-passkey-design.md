# Compte par passkey et clé de récupération, sans e-mail — conception

> **Statut** : validée le 22 novembre 2026 (recommandations du §16 retenues ; domaine `shhgone.com` comme RP ID ; bannis : accepter et observer, Q5) et **codée** (`comptes.db` schéma 3, schéma 10 depuis le 6 décembre, `server/internal/compte/`, `web/src/account/`). Cette conception **remplace**, pour l'identité, la connexion et la récupération, la conception `2026-11-14-compte-email-design.md` (e-mail, mot de passe, TOTP, séquestre). Ce qui n'est pas dit ici **reste valable** (pseudo unique §21.5, coffres et leurs formats, sessions §8.5, ancienneté §11, bannissement §21.11 sauf la clé de recherche, accueil connecté §21.7, signalements §21.10, suppression totale §21.12, sauvegarde §21.13, tableau de bord §21.14 sauf la recherche par adresse). Les décisions tranchées sont en §16, chacune avec sa recommandation.

Références : règles du projet ; `2026-11-14-compte-email-design.md` (entier) ; spécification principale `2026-11-03-shhdrop-design.md` §37 (et compléments §37.11 : passkey, PRF, clé de secours) ; recherche juridique du 22 novembre (tenue hors du dépôt) ; `2026-11-19-paiement-design.md` (§6.2, DP-8) ; code : `engine/core/src/compte.rs`, `engine/vectors/README.md` et `compte.json`, `server/internal/compte/*` (notamment `base.go`, `sequestre.go`, `totp.go`, `cles.go`), `server/internal/api/handlers_compte.go`, `server/internal/api/headers.go`, `server/internal/courriel/`, `server/go.mod`, `web/src/account/*`, `web/src/routes/compte/*`, `web/e2e/compte-sees-nothing.test.ts`, `web/ui-e2e/compte*.ts`.

---

## 1. Intention et critères de réussite

Le compte sert à créer des salons (bannissement possible ; plus d'ancienneté depuis la décision du propriétaire du 6 décembre, campagne d'essais, réponse finale sur ADMIN-3), à garder un pseudo unique, et à synchroniser les coffres chiffrés entre appareils. Il doit maintenant exister **sans aucune adresse e-mail**.

Réussite :
- créer un compte demande **un pseudo, un geste de passkey et une clé à noter** ; aucune attente, aucun code reçu, aucun mot de passe à inventer (§3.1 : comparaison chiffrée avec l'e-mail) ;
- se connecter = **un clic et un geste** (passkey découvrable) ;
- le serveur ne reçoit **jamais** de quoi ouvrir un coffre : ni la sortie PRF, ni la clé de récupération, ni `K_compte` ; le séquestre du profil **disparaît** (§8), donc l'exception aux règles du projet validée le 14 novembre (R2, R-D1) n'a plus lieu d'être ;
- aucune donnée d'identité civile collectée (§12) ;
- le même compte marche sur le site et, plus tard, dans les apps iOS et Android (même RP ID, mêmes enveloppes, vecteurs communs, §10).

**Anti-objectifs** (échec même si « ça marche ») : le serveur voit une sortie PRF, une clé de récupération ou `K_compte` ; une passkey créée sur le site ne marche pas dans l'app (ou l'inverse) ; un cookie, une IP, une heure, un AAGUID ou un compteur de signatures sur disque ; une page dit si un pseudo a un compte autrement que par la vérification de disponibilité déjà prévue (§21.5, bornée).

## 2. Approches envisagées

### 2.1 Où vit la clé du coffre sans mot de passe

| Approche | Pour | Contre | Retenue |
|---|---|---|---|
| **A. Clé maîtresse aléatoire `K_compte`, enveloppes multiples** : une par passkey qui offre PRF, une par la clé de récupération | aucune clé ne dépend d'un seul objet ; ajouter ou retirer une passkey ne rechiffre rien ; c'est le modèle de §37.2, déjà relu, et celui de Bitwarden et 1Password pour le déverrouillage par passkey | deux chemins à tester (avec et sans PRF) | **Oui** |
| B. Chiffrer le coffre directement par la sortie PRF d'une passkey | simple | une deuxième passkey ou un autre écosystème ne l'ouvre pas ; perdre la passkey perd tout | Non |
| C. Clé de récupération seule (aucune enveloppe PRF) | marche partout, aucune dépendance à PRF | il faut taper 27 caractères sur **chaque** nouvel appareil, même avec une passkey synchronisée : contraire à « au moins aussi simple » | Non (mais c'est le **repli** quand PRF manque, §5.5) |
| D. Séquestre serveur de `K_compte` | aucune clé à noter | le serveur lit tout ; contraire à D42-26 point 5 et à la règle « aucune clé en clair » | Non |
| E. Clé gardée par le serveur, rendue après passkey seule | aucune clé à noter, aucune dépendance à PRF | équivaut à D : le serveur (ou qui vole la machine) ouvre tous les coffres | Non |

### 2.2 Format de la clé de récupération

| Format | Saisie | Entropie | Dépendance | Retenue |
|---|---|---|---|---|
| **32 caractères base32 de Crockford** (128 bits + 4 octets de contrôle), en 8 groupes de 4 (depuis le 25 décembre ; avant : 27 caractères, contrôle mod 37, toujours lus) | tolérante (minuscules, espaces, tirets, `I`/`L` → `1`, `O` → `0`), contrôle local avant tout appel | 128 bits | aucune (codage dans le moteur, règles de §37.1 et A-G6 déjà écrites) | **Oui** (recommandé, Q2) |
| 12 mots BIP-39 (128 bits, somme de contrôle SHA-256 intégrée) | plus facile à recopier à la main | 128 bits | une liste de 2 048 mots par langue (la liste française officielle existe) et un crate de plus (`bip39`), revue de chaîne d'approvisionnement ; mots différents selon la langue : une clé notée en français ne se tape pas dans une app réglée en anglais sans gérer les deux listes | Non (possible si des mots sont préférés) |
| 24 mots BIP-39 ou 53 caractères (256 bits, ancien code de secours) | longue | 256 bits | — | Non : 128 bits suffisent pour une clé aléatoire non tapée de tête ; aucun calcul hors ligne n'est possible sur `v_r` (§5.3) |

**Signalement (faible, sécurité)** : 128 bits gardent une marge de 2⁶⁴ même contre un calculateur quantique (Grover) ; c'est la marge de AES-128, jugée suffisante pour une clé qui ne protège que des coffres de quelques kilo-octets. Pour 256 bits, la clé passerait à 53 caractères (format de §37.1) sans autre changement.

---

## 3. Parcours, écran par écran

Règles d'écran communes de la conception du compte (§12, §21.15) inchangées : étiquettes visibles, `LiveRegion`, focus sur l'erreur, 44 px, 320 px, tout au clavier, rien dans l'URL ni le titre d'onglet. Annuler la feuille de passkey (`NotAllowedError`) n'affiche **aucune** erreur et ne crée rien.

**Contrainte technique qui fixe l'ordre des appels (signalement moyen, exactitude)** : Safari exige que `navigator.credentials.create` et `get` partent du geste de l'utilisateur ; un `fetch` des options entre le clic et l'appel fait échouer la cérémonie. Les options (défi) sont donc **chargées avant le clic** : à l'ouverture de la page de connexion, et à l'inscription dès que la preuve ALTCHA est prête ; défi valable 5 min, rechargé sans bruit s'il a expiré. **Anti-robot (décision du 26 novembre, §21)** : la preuve ALTCHA est calculée en tâche de fond dès l'ouverture de l'écran ; elle part **avant** le geste avec `signup/begin`, **après** le geste avec `signin/finish`, et avec `recovery` ; jamais aucun calcul, aucune attente ni aucune requête entre le clic et `navigator.credentials`.

### 3.1 Créer un compte (`/account/sign-up`)

| # | Écran | Ce que fait la personne | Ce qui se passe |
|---|---|---|---|
| 1 | « Créer un compte » — sans sous-titre depuis le 16 décembre (audit visuel B2 : « Sans e-mail ni mot de passe » est déjà la promesse de la scène et son premier point ; avant : « Sans e-mail ni mot de passe. Votre téléphone vous reconnaît. ») ; sur ordinateur, l'encadré du QR n'a plus de titre (il redisait le bouton) et « Pas de Bluetooth ? » passe dans sa note « i » ; champ **Pseudo** (vérifié pendant la saisie : « Disponible » / « Déjà pris ») ; case « J'ai au moins 15 ans et j'accepte les conditions d'utilisation » ; bouton **« Créer avec une passkey »** ; lien « J'ai déjà un compte » | tape le pseudo (1), coche (2), clique (3) | preuve ALTCHA calculée dès l'ouverture ; `signup/begin` appelé dès qu'elle est prête (rend `etape` et les options) ; `username/check` réserve le pseudo pour l'étape |
| 2 | **Feuille du système** : « Créer une passkey pour shhgone.com ? » (iCloud, Google, Windows Hello, gestionnaire, ou « Utiliser un autre appareil » : QR) | Face ID, empreinte ou code de l'appareil (4) | `create` avec `prf.eval.first = E_prf` ; tirage de `K_compte` et de `R` sur l'appareil |
| 2 bis | seulement si le gestionnaire n'a pas rendu la sortie PRF à la création mais l'annonce (`prf.enabled`) : « Une deuxième confirmation est nécessaire pour chiffrer vos données. » | un geste de plus (4 bis) | `get` limité à cette passkey |
| 3 | **« Votre clé de récupération »** : 8 groupes en police à chasse fixe ; « Elle remplace vos passkeys si vous les perdez toutes. Sans elle ni passkey, le compte et son offre sont perdus. » (un seul paragraphe depuis le 16 décembre, audit visuel B3 ; « Nous ne pouvons pas la retrouver », le rangement et « Le compte n'existe qu'après « Terminer » » dans la note « i ») ; boutons « Copier », « Télécharger (.txt) », côte à côte, même style ; bouton « Je l'ai notée » | note la clé (5 : copier, télécharger ou recopier), clique (6) | rien n'est envoyé |
| 4 | « Vérification : tapez le groupe n° {k} » (k tiré au hasard parmi 1 à 8, 4 caractères) ; « Revoir la clé » ; bouton « Terminer » | tape 4 caractères (7), clique (8) | `signup/finish` : le compte existe sur disque **à partir d'ici seulement** ; « Compte créé. » puis retour à la page d'origine (création de salon le plus souvent) |

**Photo de profil** : retirée de l'inscription (elle reste dans le profil, §21.15.3). Une étape de moins, rien de perdu.

**Fermer la page à l'écran 3 ou 4** : rien n'est créé côté serveur (l'étape expire), mais la passkey existe déjà dans le gestionnaire. Correction : l'écran 3 dit « Le compte n'existe qu'après « Terminer » » ; à l'échec définitif, le client appelle `PublicKeyCredential.signalUnknownCredential` là où il existe (Chrome 132 et suivants, Safari récent) pour que le gestionnaire oublie la passkey ; sinon le texte dit « Vous pouvez supprimer la passkey « {pseudo} » de votre gestionnaire. »

**Comparaison avec la création actuelle par e-mail** (§12.1 et §21.15.2 de la conception du compte) :

| | Par e-mail (aujourd'hui) | Par passkey (proposé) |
|---|---|---|
| Champs à remplir | 3 (adresse, mot de passe de 10 caractères à inventer, pseudo) + case | 1 (pseudo) + case |
| Clics et gestes | « Recevoir un code », « Créer le compte » | « Créer avec une passkey », 1 geste (2 sur certains gestionnaires), « Je l'ai notée », « Terminer » |
| Attente extérieure | **oui** : l'e-mail (quelques secondes à plusieurs minutes, parfois dans les indésirables), changer d'application, lire, revenir, taper 6 chiffres ; Argon2id de 1 à 3 s | **aucune** ; on ne quitte pas la page |
| À retenir | un mot de passe | rien ; une clé à **ranger** (pas à retenir) |
| Total | **8 actions + attente + changement d'application** | **8 actions** (9 avec la deuxième confirmation), aucune attente |

Est-ce facile de se créer un compte ? **Oui, au moins aussi simple, et plus rapide** (aucune attente d'e-mail). La seule étape nouvelle est la clé de récupération ; sans elle, la création tiendrait en **4 actions**. La rendre facultative est la question Q1 (recommandation : obligatoire).

### 3.2 Se connecter (`/account/sign-in`)

| # | Écran | Action |
|---|---|---|
| 1 | « Se connecter » ; bouton **« Se connecter avec une passkey »** ; case « Rester connecté sur cet appareil » (inchangée, décochée, D7) ; liens « J'ai ma clé de récupération », « Créer un compte » | clic (1) |
| 2 | feuille du système : choix du compte (libellé = pseudo, Q6) et Face ID / empreinte / code | geste (2) |

Puis le client ouvre l'enveloppe PRF de cette passkey → `K_compte` → coffres. **2 actions** (aujourd'hui : adresse, mot de passe, clic, Argon2id, plus le code TOTP s'il est actif).

### 3.3 Nouvel appareil

| Cas | Parcours | Actions |
|---|---|---|
| **a. Passkey synchronisée** (même trousseau iCloud, même compte Google, même gestionnaire) | comme §3.2 ; la sortie PRF est la même sur tous les appareils du trousseau | 2 |
| **b. Passkey d'un autre appareil, par QR** (hybride CTAP 2.2) : par exemple un PC Windows et une passkey sur un iPhone | « Se connecter avec une passkey » → la feuille du navigateur propose « Utiliser un téléphone ou une tablette » → QR → le téléphone le lit, Bluetooth de proximité, geste sur le téléphone → connecté sur le PC. Si la sortie PRF arrive : coffres ouverts. Puis bandeau « Ajouter une passkey sur cet appareil ? » (facultatif ; refusé, le QR resservira) | 4 à 5 (+2 pour ajouter une passkey locale) |
| **c. Clé de récupération** | « J'ai ma clé de récupération » → champ unique (collage permis, contrôle local : « Clé mal recopiée : vérifiez chaque groupe. ») → `recovery` → `K_compte` par `Env_r` → écran « Ajouter une passkey sur cet appareil » (proposé tout de suite, §3.5) | 3 + 2 |

**Repli quand l'enveloppe ne s'ouvre pas** (sortie PRF absente ou différente, §5.5) : « Cet appareil ne permet pas d'ouvrir vos données avec cette passkey. Entrez votre clé de récupération une fois : cet appareil s'en souviendra. »

### 3.4 Récupération (toutes les passkeys perdues)

1. `/account/sign-in` → « J'ai ma clé de récupération » → saisie → `recup` (10 essais par heure et par connexion).
2. Session récente ouverte ; `K_compte` ← `Env_r` ; coffres ouverts : **rien n'est perdu** (pseudo, photo, salons, liens, pass).
3. Écran obligatoire « Créez une passkey sur cet appareil » (sinon le compte n'a plus de moyen de connexion courant).
4. Écran « Vos passkeys » : les anciennes, avec « Retirer » (la passkey perdue).
5. Bandeau persistant tant que ce n'est pas fait : « Votre clé de récupération a servi. Si elle a pu être vue, créez-en une nouvelle. » (Q10 : proposée ou imposée). Depuis le 30 décembre 2026, avec un téléphone sur le compte, créer cette passkey ou une nouvelle clé attend son accord (§3.8) ; un autre téléphone demande le code du site (§3.7).

Sans passkey **ni** clé : compte **irrécupérable** (aucun e-mail, aucun séquestre) ; effacé après 13 mois sans connexion ; le pseudo redevient libre 30 jours après (anti-usurpation, `pseudos_liberes`, schéma 13, 20 décembre). Dit à l'écran 3 de l'inscription et dans les paramètres.

### 3.5 Ajouter ou retirer une passkey (Paramètres → « Passkeys »)

- Liste : libellé local (« iPhone », « YubiKey bleue », chiffré par `K_etiquette`, jamais lu par le serveur), « ajoutée en novembre 2026 », « liée à cet appareil » si la passkey n'est pas synchronisable (`be = 0`), « ouvre vos données » si elle a une enveloppe PRF, « cette passkey » pour la courante.
- **Ajouter** : session récente (sinon geste de passkey d'abord), « Ajouter une passkey » → feuille du système → geste → libellé proposé (modifiable) → enveloppe téléversée si PRF. **3 actions.** `excludeCredentials` = passkeys du compte (10 au plus).
- **Retirer** : session récente ; `InlineConfirm` « Retirer cette passkey ? Elle ne pourra plus ouvrir ce compte. » ; **la dernière ne se retire pas** (« Ajoutez d'abord une autre passkey ») ; puis `signalUnknownCredential` sur cet appareil si l'API existe, sinon « Supprimez-la aussi de votre gestionnaire ».
- **Nouvelle clé de récupération** : session récente → nouvelle clé (écrans 3 et 4 de §3.1) → l'ancienne ne sert plus.
- **Depuis le site, ajouter, retirer et changer la clé attendent le téléphone, sauf deux preuves** (§3.8).
- **Vérifier ma clé, rappel tous les 6 mois** (décision du propriétaire, 28 novembre ; spec D42-35) : la personne retape sa clé ; l'appareil lit `Env_r` (`GET recovery/envelope`, session ouverte) et l'ouvre avec `KEK_r` de la clé saisie : juste si elle rend `K_compte` (comparaison sans sortie anticipée). **Rien de la clé ne part** (ni `R`, ni `A_r`, ni `v_r`). Le mois de la dernière preuve (`cle_verifiee`, « AAAA-MM », coffre de **profil** depuis le 30 décembre 2026, le site n'écrivant plus le coffre privé) est posé à l'inscription, à chaque clé vérifiée ou renouvelée, après une ouverture par la clé, et à la première ouverture d'un compte d'avant. Six mois après : bandeau dans la section « Clé de récupération » et sur l'accueil, « Mes partages » et « Mes salons », bouton « Vérifier » ; « Vous ne l'avez plus ? » mène à « Créer une nouvelle clé ». Apps : même champ et même route.

### 3.6 Suppression du compte et export

- Depuis le site, avec une seule preuve : 24 h d'attente (§3.8). Exécutée par le serveur à l'échéance, elle ne peut pas effacer les identités ajoutées (il n'en connaît pas le lien) : l'app le fait à l'ordre d'effacement, sinon elles s'effacent à leur date de fin.
- **Supprimer** : écran de §21.12 (ce qui est supprimé, ce qui reste), **geste de passkey** à la place du mot de passe (session récente), fenêtre Oui / Non (« Êtes-vous sûr ? », et avec un abonnement « Vous allez perdre votre abonnement {offre}, valable jusqu'au {date} »). Après : `signalUnknownCredential` pour chaque passkey du compte, puis « Compte supprimé. Supprimez aussi la passkey « {pseudo} » de votre gestionnaire si elle y est encore. »
- **Abonnement et appareil (décisions du propriétaire, 28 novembre)** : supprimer le compte supprime **toujours** l'abonnement (pass Plus ou Pro, accès offert, trouvé dans le coffre privé relu ou sur l'appareil) : arrêt du renouvellement, puis révocation du pass sur le serveur (`POST /api/payment/cancel` puis `revoke`, sans session), **avant** `POST /api/account/delete` ; un échec arrête tout, rien n'est supprimé (« Réessayer »). Puis l'appareil efface **toutes** les données du site (base `shhdrop-compte`, pass et jetons, Mes partages, même ceux créés sans compte, téléchargements, partages et salons rouverts) : la case « Effacer aussi les données de cet appareil » est retirée. Une commande encore en attente reste (un paiement qui aboutirait plus tard ne serait pas perdu). Le serveur ne relie toujours pas pass et compte ; l'enchaînement des requêtes dans le temps est dit dans la conception du paiement §6.4.
- **Exporter** : **retiré le 25 novembre** (D42-27, §20). La route `GET export` reste au serveur, sans client (signalé : droit d'accès et de portabilité, avis d'un juriste).

---

### 3.7 Deux sessions : une app, un site (décision du propriétaire du 30 décembre 2026, D42-225)

Remplace l'appareil connu et la demande d'un nouvel appareil du 20 décembre (D42-119).

- **Deux sessions au plus par compte** : une de l'app, une du site (`sessions.site`, index unique (`h`, `site`)). En ouvrir une ferme la précédente de la même sorte, jamais l'autre. Une requête qui porte `Origin` ou `Sec-Fetch-Site` vient d'un navigateur : session du site. L'app n'envoie ni l'un ni l'autre et signe avec sa clé d'appareil.
- **Une session du site n'a pas la messagerie** : ni annuaire, ni KeyPackages, ni jetons, ni écriture du coffre privé (403 `sorte`). Elle lit le coffre privé dans les 2 min d'un geste de passkey seulement, pour effacer les identités ajoutées en supprimant le compte.
- **Un seul téléphone** (`appareils`, `e` = SHA-256 de la clé d'appareil). Preuve `appareil = { cle, sig }`, exigée de l'app par `signup/finish`, `signin/finish` et `recovery` : `cle` publique P-256 (65 octets), `sig` (64 octets, r‖s) sur SHA-256 de `« shhdrop/v3/compte/appareil » ‖ 0x00 ‖ défi`, défi = jeton d'étape, ou SHA-256 de la preuve ALTCHA pour la clé de récupération.
- **Code** : même téléphone qui se reconnecte, ou premier téléphone du compte : aucun. Autre téléphone, ou téléphone déconnecté depuis le site : 202 `{ code_demande: true, jeton, fin }`, puis `signin/code { jeton, code }`. Le code (8 chiffres, 10 min, un à la fois, usage unique, 5 essais) vient d'une session ouverte et récente : bloc « Ton téléphone » du site, ou l'ancien téléphone (`phone/code`, 20 par jour). Empreinte à clé en mémoire seulement ; même réponse pour un code faux, échu ou absent. L'entrée du nouveau téléphone ferme l'ancien dans la même transaction et lui ordonne de tout effacer.
- **Pas d'enfermement** : sans aucun appareil, le site s'ouvre depuis n'importe quel navigateur, celui du nouveau téléphone compris, par la passkey synchronisée ou la clé de récupération, et donne le code (§3.8 pour l'attente).

### 3.8 Gestes graves depuis le site : une seule preuve attend 24 h (D42-225)

But : une personne sans son téléphone (volé, perdu, confisqué) le déconnecte depuis le site ; un voleur qui n'a que la clé, ou que la passkey, ne fait rien sans que le téléphone le sache.

- **Sept gestes, un seul mécanisme** (`server/internal/compte/attentes.go`) : déconnecter le téléphone, le même en retirant sa passkey, donner un code, supprimer le compte, changer la clé de récupération, ajouter une passkey, en retirer une. `request { geste }` : `null` si le geste peut se faire, sinon la demande, une à la fois par compte, échéance à 24 h (heure du serveur, à la minute).
- **Qui attend** : une session du site, si le compte a un téléphone, sa session ouverte ou non. Compte sans téléphone, ou téléphone déjà déconnecté depuis le site : personne à prévenir, rien n'attend.
- **Deux preuves** : passkey **et** clé de récupération, prouvées dans la même session depuis moins de 15 min (`reauth/finish`, `reauth/key`) : tout de suite, sans refus possible. Une seule condition, `deuxPreuves`. Une preuve ne peut pas en fabriquer une seconde : une passkey ajoutée ou une clé renouvelée depuis le site avec une seule preuve ne compte jamais comme l'autre (`passkeys.seule`, `comptes.cle = 2`), ni une clé à changer (`comptes.cle = 1`).
- **Le téléphone** lit la demande dans `GET /api/account` (`demande`), se verrouille, la montre et répond par `request/answer { geste, fin, accepter }`, après un geste de passkey de moins de 2 min. Accepter : fait aussitôt. Refuser : demande annulée, session du site fermée, clé de récupération à changer si elle a servi à demander.
- **Sans réponse** : à l'échéance le serveur déconnecte ou supprime lui-même ; les autres gestes sont accordés et se font une fois, dans les 24 h suivantes. 3 demandes par jour, par preuve et par compte. « Annuler » sur le site à tout moment.
- **Téléphone déconnecté** : sa session est fermée ; à son prochain contact, sans limite de durée, il ne reçoit que 401 `effacer` : il efface tout, contacts compris (ils restent dans le coffre du compte), puis l'annonce par `signout`.
- **Ordinateur sans la passkey** (souvent Windows) : le site dit « 24 h d'attente » et qu'on va plus vite en l'ouvrant sur un téléphone relié au même compte Apple ou Google.
- **Gardé** : sorte de geste, échéance, « demandé par la clé » (sans quoi on ne saurait pas qu'elle est à changer), jusqu'à la clôture ; deux drapeaux sur la clé et les passkeys ; l'empreinte du jeton d'un téléphone à effacer, sans lien avec le compte. Jamais une adresse, un navigateur ni une heure de demande autre que l'échéance. Demandes absentes des sauvegardes.
- **Limites** : un téléphone éteint ou sans réseau pendant 24 h ne voit pas la demande. Aucune notification : la demande se lit à l'ouverture de l'app, la connexion des boîtes étant anonyme. Qui tient le téléphone déverrouillé et sa passkey passe pour la personne et peut refuser une demande à une preuve. Qui a la passkey et la clé passe aussi pour elle. Qui vend son téléphone après s'être seulement déconnecté attend 24 h pour en connecter un autre avec une seule preuve. Entre un téléphone déconnecté et le suivant, une seule preuve suffit. Une app modifiée peut ignorer l'ordre d'effacer ce qu'elle a déjà : le serveur ne lui donne plus rien, il ne peut pas effacer à sa place.

## 4. Prise en charge réelle de PRF (recherche du 22 novembre 2026)

Recherche faite sur sources publiques ; plusieurs sont secondaires (blogs, suivis de bogues, forums) et se contredisent parfois. **À recontrôler sur appareils réels avant ouverture** (§14, test manuel bloquant).

| Plateforme ou gestionnaire | PRF | Synchronisée (même sortie partout) | Notes |
|---|---|---|---|
| Chrome / Edge ordinateur | oui depuis 116 | selon le gestionnaire | PRF **à la création** sous Windows seulement depuis Chrome 147 ; avant, deuxième geste (§3.1, 2 bis) |
| Chrome Android + Gestionnaire de mots de passe Google | oui | oui | le cas le plus fiable selon toutes les sources |
| Safari macOS 15 / iOS 18 + trousseau iCloud | oui | oui à partir d'**iOS / iPadOS 18.4 et macOS 15.4** | de 18.0 à 18.3, sortie différente entre usage local et hybride ; un message de forum signale à nouveau l'écart sous iOS 26.3.1 : **risque R6** |
| Firefox ordinateur | oui depuis 135 (Windows) / 139 | selon le gestionnaire | un bogue ouvert signale PRF absent sous macOS ; à vérifier |
| Firefox Android | corrigé en 149 selon le suivi de Mozilla | — | à vérifier ; **WebView Android : non** |
| Windows Hello | oui depuis la mise à jour cumulative de février 2026 (24H2, 25H2) ; Firefox 148, Chrome 147 | **non** (liée à la machine, TPM) | sans cette mise à jour : pas de PRF → repli §5.5 |
| Clés physiques (YubiKey ≥ 5.2, `hmac-secret`) | oui | non (liée à la clé) | places de passkeys découvrables limitées sur les anciens modèles |
| Hybride (QR) | oui | suit le gestionnaire du téléphone | voir l'écart iCloud ci-dessus |
| Bitwarden | oui (signalé par plusieurs sources) | oui | — |
| 1Password | **incertain** (sources contradictoires, problèmes signalés en 2026 dans les extensions Chrome et Firefox) | — | traité comme « peut manquer » : repli §5.5 |

Conclusion : PRF est présent chez la grande majorité des personnes (iPhone récent, Android, Chrome), mais **pas partout** (Windows non mis à jour, 1Password, WebView, anciens iOS). Le repli par la clé de récupération est donc **nécessaire**, et c'est une raison de plus de la rendre obligatoire (Q1).

Sources : [matrice PRF (projet stacks-passkey-wallet, juillet 2026)](https://raw.githubusercontent.com/DeOrganized/stacks-passkey-wallet/HEAD/docs/prf-support-matrix.md) ; [Corbado, « Passkeys & WebAuthn PRF »](https://www.corbado.com/blog/passkeys-prf-webauthn) (lu par extraits de recherche, l'hôte n'est pas joignable depuis cet environnement) ; [Chromium, Intent to Ship: WebAuthn PRF extension](https://groups.google.com/a/chromium.org/g/blink-dev/c/iTNOgLwD2bI) ; [Mozilla bug 1958716 (PRF sur Android)](https://bugzilla.mozilla.org/show_bug.cgi?id=1958716) ; [Mozilla bug 1985777](https://bugzilla.mozilla.org/show_bug.cgi?id=1985777) ; [Mozilla bug 1863819](https://bugzilla.mozilla.org/show_bug.cgi?id=1863819) ; [WebKit bug 311099](https://bugs.webkit.org/show_bug.cgi?id=311099) ; [Apple Developer Forums 764730 (sortie PRF différente en hybride)](https://developer.apple.com/forums/thread/764730) ; [Apple Developer Forums 774112](https://developer.apple.com/forums/thread/774112) ; [Apple, ASAuthorizationPublicKeyCredentialPRFRegistrationInput](https://developer.apple.com/documentation/authenticationservices/asauthorizationpublickeycredentialprfregistrationinput-swift.struct) ; [Apple, ASAuthorizationPublicKeyCredentialPRFAssertionInput](https://developer.apple.com/documentation/authenticationservices/asauthorizationpublickeycredentialprfassertioninput-swift.struct) ; [Bitwarden, Windows Hello et PRF](https://community.bitwarden.com/t/encryption-prf-via-windows-hello-passkey/94236/21) ; [1Password Community, prise en charge de PRF](https://www.1password.community/discussions/1password/prf-support/153278) ; [1Password Community, extension non conforme](https://www.1password.community/developers-69/browser-extension-webauthn-prf-extension-not-spec-compliant-24672) ; [Android, GetPublicKeyCredentialOption](https://developer.android.com/reference/androidx/credentials/GetPublicKeyCredentialOption) ; [Android, Sign in with a passkey](https://developer.android.com/identity/passkeys/sign-in-with-passkeys) ; [go-webauthn, versions](https://github.com/go-webauthn/webauthn/releases).

---

## 5. Modèle cryptographique (appareil)

Aucune construction maison. HKDF-SHA-256 du moteur Rust (RustCrypto `hkdf`, `sha2`), AES-256-GCM de WebCrypto sur le site (RustCrypto `aes-gcm` dans les apps), aléa de `crypto.getRandomValues` (système dans les apps), codage base32 de Crockford dans le moteur. Même répartition qu'aujourd'hui (`engine/vectors/README.md`, `compte.json`) : le site chiffre, le moteur dérive, les deux sont prouvés par un nouveau fichier `engine/vectors/compte-v3.json` (un changement de format demande un nouveau fichier, règle du README). Libellés en `shhdrop/v3/compte/…` pour tout ce qui est nouveau ; ceux qui ne changent pas gardent leur libellé v2.

### 5.1 Éléments

| Élément | Création | Où il vit |
|---|---|---|
| `h` | 16 octets tirés par le serveur à `signup/begin` ; c'est `user.id` de WebAuthn | serveur (clé), appareil |
| `K_compte` | 32 octets aléatoires tirés par l'appareil à la création ; **jamais changé** (§5.6) | mémoire ; IndexedDB enveloppée par une clé WebCrypto non extractible si « Rester connecté » ou appareil sans PRF (§5.5) ; trousseau du système dans les apps |
| `E_prf` | SHA-256(UTF-8 « shhdrop/v3/compte/prf/1 »), 32 octets, public, fixe (le `/1` permet une rotation) | constante ; envoyée dans `prf.eval.first` |
| `sel_prf` | SHA-256(UTF-8 « WebAuthn PRF » ‖ 0x00 ‖ `E_prf`) : ce que l'authentificateur reçoit en `hmac-secret` (calcul fait par le navigateur, défini par WebAuthn niveau 3) | constante des vecteurs, pour les apps (§10.1) |
| `P_i` | `prf.results.first` de la passkey `i` pour `E_prf`, 32 octets | mémoire, le temps d'ouvrir ou de faire l'enveloppe |
| `KEK_i` | HKDF(`P_i`, sel vide, info = « shhdrop/v3/compte/enveloppe/prf », 32) → AES-256-GCM | mémoire |
| `Env_i` | nonce (12) ‖ AES-256-GCM(`KEK_i`, nonce, `K_compte`, AD = « SHH-CENV2 » ‖ `h` ‖ SHA-256(`cred_id_i`)) = **60 octets** | serveur, ligne de la passkey `i` |
| `R` | clé de récupération : 16 octets aléatoires | chez la personne seulement ; montrée une fois |
| `R_texte` | base32 de Crockford de `R` ‖ 4 premiers octets de SHA-256(« shhdrop/v3/compte/recup/controle » ‖ `R`) = 32 caractères (25 décembre). Ancien texte, toujours lu, plus jamais écrit : base32 de `R` (128 bits → 26 caractères, les 2 bits de bourrage de fin à zéro, refusés sinon) ‖ caractère de contrôle (valeur de `R` comme entier gros-boutiste, mod 37, alphabet de contrôle de Crockford à 37 symboles `0123456789ABCDEFGHJKMNPQRSTVWXYZ*~$=U`, corrigé le 22 novembre) = 27 caractères ; affichage en groupes de 4 séparés par « - » ; saisie normalisée (majuscules, blancs et tirets retirés, `I`/`L` → `1`, `O` → `0`) | écran, fichier `.txt` téléchargé |
| `A_r` | HKDF(`R`, sel vide, info = « shhdrop/v3/compte/recup/acces », 32) | envoyé à `recup` |
| `v_r` | SHA-256(`A_r`) | serveur, **index unique** (la clé seule retrouve le compte) |
| `KEK_r` | HKDF(`R`, sel vide, info = « shhdrop/v3/compte/recup/enveloppe », 32) → AES-256-GCM | mémoire |
| `Env_r` | nonce (12) ‖ AES-256-GCM(`KEK_r`, nonce, `K_compte`, AD = « SHH-CENV2 » ‖ `h` ‖ « recup ») = 60 octets | serveur |
| `K_prive` | HKDF(`K_compte`, « shhdrop/v2/compte/blob ») (**inchangé**) | mémoire |
| `K_profil` | HKDF(`K_compte`, « shhdrop/v3/compte/profil ») (**changé** : était HKDF(`s_profil`, « shhdrop/v2/compte/profil »), §8) | mémoire |
| `K_etiquette` | HKDF(`K_compte`, « shhdrop/v2/compte/appareil ») (**inchangé**) ; chiffre aussi le libellé d'une passkey (même format de 64 octets) | mémoire |
| `B_prive`, `B_profil` | formats « SHH-ACCT1 » et « SHH-PROF1 » **inchangés** (AD, paliers 4 à 256 Kio, `gen`) | serveur |

- **Pourquoi HKDF et pas Argon2id** : `P_i` et `R` sont des secrets aléatoires de 256 et 128 bits ; Argon2id n'ajoute rien (règle de §37.2 et de `K_lien`, §29). Le site n'exécute plus Argon2id pour le compte (1 à 3 s gagnées par connexion sur téléphone).
- **Pourquoi `v_r` = SHA-256 et pas HMAC à clé du serveur** : 128 bits aléatoires ne se devinent pas, même avec la base ; recherche par index sur une empreinte que l'attaquant calcule lui-même, donc aucune fuite de temps (§37.11 A-G11, §29.8). La clé du serveur n'entre pas dans la récupération : sa perte ne perd plus les comptes (§7.4).
- **AD de l'enveloppe PRF** : `SHA-256(cred_id)` lie l'enveloppe à sa passkey (une enveloppe recopiée sur une autre ligne ne s'ouvre pas) ; `h` la lie au compte.

### 5.2 Création (côté appareil)

1. `create` (§6.2) → si `prf.results.first` présent : `P` ; sinon si `prf.enabled` : `get` sur cette seule passkey (geste 2 bis) → `P` ; sinon : passkey sans PRF (§5.5).
2. Tirer `K_compte`, `R`. Calculer `Env_i` (si `P`), `A_r`, `v_r`, `Env_r`, `B_profil` (pseudo, langue ; photo vide), `B_prive` (vide ; listes de l'historique retirées, §19).
3. Écrans 3 et 4, puis `signup/finish`. Effacer `P`, `R`, `A_r`, `KEK_*` de la mémoire au mieux (§18.4).

### 5.3 Connexion

`get` (découvrable, `prf.eval.first = E_prf`) → `signin/finish` rend `cred_id`, `enveloppes` (liste de 0 à 4, §17 « enveloppes multiples »), les coffres → `K_compte` ← la première des `Env_i` qui s'ouvre avec `P_i`. Aucune ne s'ouvre (étiquette GCM fausse : sortie PRF différente) ou liste vide : clé locale de l'appareil si elle existe (§5.5), sinon clé de récupération demandée une fois ; `K_compte` ouverte, si `P_i` existe, l'appareil ajoute son enveloppe (`passkeys/envelope`). Retour en arrière du coffre : règle de §37.2 inchangée (plus grand `gen` vu).

**Réparation de l'enveloppe par la session de la passkey** (16 décembre 2026, commit `1dd22fd`) : depuis le 13 décembre, un compte n'a plus qu'une session (`sessionsMax = 1`) ; passer par `recup` pour ouvrir `K_compte` ouvrait une seconde session qui fermait celle de la passkey, et l'enveloppe partait ensuite avec une session fermée (401) : la clé de récupération était redemandée à chaque connexion. Désormais, quand une connexion par passkey attend la clé de récupération, l'appareil lit `Env_r` par la session de la passkey (`GET recovery/envelope`, la route de la vérification des 6 mois), l'ouvre avec la clé tapée (autre clé : « clé d'un autre compte », la clé attendue reste, on peut réessayer), pose l'enveloppe de la passkey par cette même session (liée et récente) et garde cette session : ni `recup`, ni seconde session, ni preuve anti-robot. Le serveur ne reçoit toujours ni la clé de récupération, ni `A_r`, ni la sortie PRF. Le chemin « clé seule » (sans passkey, §5.4) ne change pas (`web/src/account/session.svelte.ts`, `reparerParCle` ; test `session.test.ts`, « sortie PRF changée sans clé locale »).

### 5.4 Récupération

`R_texte` → contrôle local → `A_r` → `recup` → `{ h, env_r, coffres }` → `K_compte` ← `Env_r` (une étiquette fausse ici veut dire une base altérée : erreur franche).

### 5.5 Quand PRF manque

Une passkey sans PRF **authentifie** (session) mais n'**ouvre** rien. Sur un tel appareil :
- première fois : la clé de récupération est demandée **une fois** ; `K_compte` est ensuite gardée sur l'appareil, enveloppée par une clé AES-GCM **non extractible** de WebCrypto (IndexedDB `shhdrop-compte`, module `web/src/account/persist.ts` existant), **même sans « Rester connecté »** (sinon chaque rechargement redemanderait la clé) ; dans les apps, trousseau du système (Keychain, Keystore) ;
- protection honnête : celle du verrouillage de l'appareil (même phrase que §33) ; dit à l'écran : « Sur cet appareil, vos données s'ouvrent grâce à une clé gardée ici. »
- « Se déconnecter » efface cette clé locale : la prochaine fois, la clé de récupération est redemandée (dit dans la confirmation ; plus de phrase sous le bouton depuis le 9 décembre, point D) ;
- **jamais de repli silencieux** : l'écran dit toujours pourquoi la clé de récupération est demandée.

Si, à la création, la passkey n'a pas PRF : rien ne change pour la personne (elle note la clé de toute façon) ; le premier appareil garde `K_compte` localement comme ci-dessus.

### 5.6 Ce qui n'est **pas** prévu (simplicité, signalé)

- **Rotation de `K_compte`** (« Révoquer et rechiffrer » de §37.6) : retirée. Elle ne protège que d'un attaquant qui aurait obtenu `K_compte` **et** pourrait encore lire les coffres sur le serveur ; or retirer la passkey ou changer la clé de récupération lui ôte toute session. Reste le cas d'un serveur malveillant allié au voleur : il lit déjà les métadonnées, et ne lit les coffres qu'avec `K_compte` volée avant. **Faible** ; pourra revenir si un besoin apparaît.
- **Plusieurs clés de récupération** : une seule.

### 5.7 Liste de « Salons » : confirmation par passkey (décision du propriétaire du 6 décembre)

> **Note du 17 décembre 2026** : la fermeture de la liste après 1 h sans activité et la « clé de la liste gardée 60 min » (deux premiers points ci-dessous, et leurs tests) sont **remplacées le 16 décembre** par le verrou d'ouverture (§5.8, décision du propriétaire). La clé de la liste (K_L) est désormais gardée chiffrée sur l'appareil sans limite de temps, jusqu'à « Se déconnecter » ; le reste de cette section (cérémonie, sel PRF de la liste, but `salons`) est inchangé. Le texte d'origine est gardé pour l'historique.

Décision du propriétaire du 6 décembre : code d'accès retiré, confirmation par passkey sur Salons. Remplace D42-70, D42-79, D42-88, D42-91 (point 1 et 2) et D42-105 de la spécification principale, et §18.3 de la conception du salon v3. Plus de code à 6 (ou 4) chiffres, plus de Face ID par passkey locale, plus d'écran de déverrouillage, de bouton « Verrouiller » ni de section « Code d'accès » dans Paramètres. « Partages » et « Paramètres » ne demandent plus rien.

- **Quand** : sur la page « Salons » (`/rooms`), avec un compte ouvert (et, liste fermée, sur la page d'un salon : « Reprendre ma place », « Créer le salon », « Entrer dans le salon », ci-dessous). À chaque nouvelle page ou nouvel onglet, et après 1 h sans activité (`INACTIVITE_MS`, `web/src/app/activite.ts` ; jamais pendant un envoi ou un appel ; vérifié chaque minute et au retour sur l'onglet), la liste est fermée : la page montre seulement la carte « Confirmez que c'est vous » (EN « Confirm it's you »), ni liste ni nom de salon. Un salon ouvert (conversation) n'est pas coupé. **Depuis la décision du propriétaire du 6 décembre « Garder 60 min »** (ci-dessous), une nouvelle page ou un nouvel onglet ne ferment plus la liste tant qu'une activité a eu lieu sur l'appareil depuis moins de 60 min.
- **Clé de la liste gardée 60 min** (décision du propriétaire du 6 décembre, « Garder 60 min », et ses précisions du même jour) : une personne avec un compte qui quitte un salon et y revient, passe d'un salon à l'autre, ou rouvre la page ou l'app, ne repasse pas sa passkey si elle n'a pas été inactive.
  - **Ce qui est gardé** : après une confirmation réussie, K_L dans la base `shhdrop-compte` (enregistrement `liste`), chiffrée AES-256-GCM par la clé non extractible de la base (comme la session), et l'heure de la dernière activité (enregistrement `activite`), les deux liés au compte (empreinte SHA-256 de h, comme `gens`). Jamais K_L en clair sur disque, ni dans un autre stockage du navigateur ; jamais la sortie PRF (`web/src/account/persist.ts`, `web/src/account/liste-gardee.ts`).
  - **Fenêtre glissante** : chaque visite (liste rouverte au chargement) et chaque activité remettent 60 min (une personne qui revient à 45 min repart pour 60 min pleines). L'heure est réécrite au plus une fois par minute ; la réouverture au chargement l'écrit tout de suite ; un envoi ou un appel en cours compte comme activité (`activiteEnCours`), comme pour l'inactivité dans la page.
  - **Heure du serveur, jamais celle de l'appareil** : changer l'horloge de l'appareil (la reculer, l'avancer, ou la remettre juste après la dernière activité) ne dispense jamais de la passkey, sur ordinateur comme sur mobile. L'heure gardée est l'heure du **serveur** : en-tête `Date` (RFC 9110, UTC, à la seconde) de la dernière réponse du compte, avancée ensuite par l'horloge monotone de la page (`performance.now()`) ; jamais `Date.now()`. Au chargement, la liste n'est rouverte qu'après la réouverture de la session du compte, dont les réponses donnent l'heure : **aucune requête de plus**, rien de plus révélé au serveur (ni salon, ni liste). Fuseau horaire et heure d'été sans effet (tout est en ms UTC ; vérifié par un test).
  - **Au chargement** : liste rouverte sans cérémonie si l'heure du serveur est connue, n'est pas en retard sur la dernière activité gardée (tolérance de 2 s : l'en-tête `Date` est à la seconde) et lui est postérieure de **moins de 60 min**. Sinon (hors ligne ou échec : heure absente ; heure en retard ; 60 min ou plus ; enregistrement illisible ; autre compte) : l'enregistrement est effacé, la liste reste fermée, la passkey est demandée.
  - **Dans la page** : l'inactivité est mesurée par l'horloge monotone de la page, insensible à un changement de l'heure de l'appareil.
  - **Effacé** : à la fermeture par inactivité (`fermerListe`), à « Se déconnecter » et à l'effacement du compte (base `shhdrop-compte` entière), et quand le compte de l'appareil change.
  - **Plusieurs onglets** : ils partagent l'enregistrement. Un onglet qui se ferme par sa propre inactivité oublie K_L de sa mémoire et efface l'enregistrement, **sauf** si un autre onglet du même appareil a noté une activité depuis moins de 60 min (heure du serveur) : l'appareil est alors en usage, et un rechargement rouvrira la liste. Aucun canal entre onglets n'est nécessaire.
  - **Préchargement de la cérémonie** : liste rouverte ainsi, « Créer le salon » et « Entrer dans le salon » ne lancent plus la cérémonie ; pendant la réouverture (quelques instants au chargement), leur bouton attend, et la page d'un salon attend la réouverture avant de chercher le retour d'un clic.
  - **Honnêtement** : quelqu'un qui prend l'appareil **déverrouillé dans les 60 min** qui suivent la dernière activité voit la liste (noms, retours d'un clic) sans passkey. Au-delà, la passkey reste nécessaire. La clé de la base est sur le même appareil : comme pour la session, cela ne protège que d'une lecture naïve du stockage.
- **Salon rechargé avant la confirmation** (décision du propriétaire du 6 décembre, campagne d'essais) : la page d'un salon (`/room#c…`) dont le retour est gardé mais fermé dans cette page (salon présent dans la liste, sans retour lisible : `retourFermePour`, lecture locale) montre, au-dessus du mot de passe, la même carte avec « Reprendre ma place » (EN « Get my seat back ») et « Ou tapez le mot de passe du salon. ». Même cérémonie, même but `salons`, même ouverture de la liste ; le retour revenu reprend la place sans mot de passe. Le mot de passe reste le repli : sans compte, passkey refusée ou annulée, salon absent de la liste, ou aucun retour revenu (« Aucune place gardée pour ce salon dans vos salons. »).
- **« Créer le salon » et « Entrer dans le salon » avec la liste fermée** (décision du propriétaire du 6 décembre, campagne d'essais, « salon créé ou rejoint liste fermée, puis page rechargée tôt », option a) : avant, un salon créé ou rejoint pendant que la liste était fermée dans la page (cas ordinaire : lien d'invitation ouvert dans une page neuve, création juste après l'inscription) était gardé sans nom ni retour (rien à sceller sans K_L) et ne les retrouvait qu'à l'écriture différée du coffre (2 à 12 min) ; rechargé avant, il les perdait. Désormais, avec un compte ouvert sur l'appareil et la liste fermée, ces gestes (« Créer le salon », « Entrer dans le salon » de la page d'explication et de « Salon prêt ») lancent **d'abord** la même cérémonie (chargée avant le geste et rechargée toutes les 4 min ; aucune requête entre le geste et la cérémonie, pas même la vérification du pseudo ni le chargement du moteur du salon) ; une note le dit sous le bouton : « Votre passkey vous est d'abord demandée : elle range ce salon dans « Salons », à rouvrir d'un clic, même après un rechargement. » La liste s'ouvre, et le salon est rangé scellé par K_L comme liste ouverte : avec PRF, il revient après un rechargement par l'enveloppe de la passkey (nom, « Ouvrir le salon », « Reprendre ma place »). Le coffre garde son écriture différée (§37.11 A-G2 : l'heure d'écriture ne date pas l'entrée). **Annulée ou en échec** : rien n'est créé ni pris ; l'écran le dit (« Passkey non confirmée : le salon n'a pas été créé. » ou « … vous n'êtes pas entré dans le salon. ») avec ce que la passkey apporte, et propose de réessayer par le même bouton ou « Continuer sans confirmer » (EN « Continue without confirming »). Ce second choix existe parce que la passkey ne sert ici qu'à garder le salon dans la liste : un invité peut entrer sans compte (D42-26 (2)) et le créateur a déjà le lien et le mot de passe sur « Salon prêt » ; le bloquer serait plus dur qu'entrer sans compte. Choisi, la passkey n'est plus redemandée pour ce salon (création puis entrée du créateur) et le comportement d'avant s'applique, en connaissance de cause. Sans session du compte ouverte dans la page (réseau coupé à la réouverture), rien n'est demandé (la cérémonie ne peut pas être chargée).
- **Limite restante** : sans PRF (ou avec une autre passkey que celle de l'enveloppe), K_L n'est tenue qu'en mémoire : un salon rangé avant un rechargement n'est refait que depuis le coffre, donc perd son retour s'il est rechargé avant l'écriture différée, comme liste ouverte. Le mot de passe et le lien le rouvrent toujours.
- **Un seul geste** : « Confirmer avec ma passkey » lance la cérémonie WebAuthn `get` avec les passkeys du **compte**. Elle passe par la réauthentification existante (`/api/account/reauth/begin` chargée **avant** le geste, `/api/account/reauth/finish` après ; aucune requête entre le geste et la cérémonie ; `navigator.credentials` seulement dans `web/src/account/navigateur.ts`). Sur ordinateur, le navigateur propose le QR du téléphone (ou une passkey d'ordinateur déjà existante) ; aucune passkey n'est créée. Démo : la passkey simulée.
- **Vraie protection de la liste** : sur l'appareil, le retour d'un clic et le nom de chaque salon sont toujours scellés par K_L (32 octets aléatoires ; AES-256-GCM de WebCrypto, AD `shhdrop/v3/salons/liste/entree`), par-dessus le chiffrement de la base. K_L n'est en mémoire qu'après la confirmation (`web/src/storage/cle-liste.ts`).
  - **Avec PRF** : l'entrée PRF est un sel propre à la liste (32 octets aléatoires de l'appareil, public, réglage `salons-cle` de la base `shhdrop-partages`), jamais `E_prf` : la sortie ne peut rien ouvrir du compte. HKDF-SHA-256(sortie, `shhdrop/v3/salons/liste/prf`, 32) du moteur enveloppe K_L (AES-256-GCM, AD `shhdrop/v3/salons/liste/cle`), gardée avec l'identifiant de la passkey. La sortie PRF est effacée après la dérivation et ne quitte jamais l'appareil (liste blanche de `clientExtensionResults`).
  - **Sans PRF, ou avec une autre passkey** : l'assertion est vérifiée par le serveur ; une K_L neuve est tirée, tenue en mémoire (et gardée 60 min, ci-dessus ; enveloppée si cette passkey a rendu une sortie PRF). Les entrées scellées par une autre K_L sont oubliées et refaites depuis le coffre privé du compte.
- **Serveur** : rien de nouveau n'est gardé ni reçu (ni sel, ni sortie PRF, ni IP). La réauthentification porte le **but** `salons` (décision du propriétaire du 6 décembre, campagne d'essais) : l'assertion est vérifiée et comptée comme les autres, mais la session ne devient **pas** récente, n'est pas liée à cette passkey et aucune enveloppe n'est rendue. Seul le but `compte` (« Confirmer avec une passkey » des Paramètres, suppression) ouvre les actions sensibles (§6.4). Le but n'est gardé que dans l'étape, en mémoire. Le test bloquant « le serveur ne voit rien » du compte reste vrai.
- **Migration de l'ancien code d'accès** : le réglage `verrou` est effacé à la première préparation de la carte ; aucune donnée utile n'est perdue : les salons scellés par l'ancien code sont refaits depuis le coffre privé à la première confirmation, et les entrées encore en clair y sont scellées. Une ancienne passkey locale de Face ID reste dans le trousseau de l'appareil, inutilisée (la personne peut la retirer dans les réglages du système).
- **Limite dite honnêtement** (page Confidentialité) : le coffre privé du compte garde aussi ces retours sous `K_compte`, présente sur l'appareil tant que la session est gardée (D42-65). La confirmation arrête quelqu'un qui utilise l'écran, pas quelqu'un qui copie les données du navigateur. La vraie protection reste le verrouillage de l'appareil.
- **Apps** : format local à l'appareil (comme la preuve de membre), aucun échange avec le serveur ni d'autres appareils ; les apps peuvent faire la même chose avec la passkey du compte et le trousseau du système (rien qui ne marche que dans un navigateur, sauf l'outil : WebCrypto côté site).
- **Tests** : `web/src/account/liste-gardee.test.ts` (60 min pile, fenêtre glissante, horloge de l'appareil, hors ligne, heure du serveur en retard, fuseau et heure d'été, octets bruts sans K_L), `web/src/salon/confirmation.svelte.test.ts` (clé gardée 60 min : rechargement sans cérémonie ni requête, fermeture d'inactivité, déconnexion ; dont `retourFermePour` et la passkey d'abord à « Créer le salon » et « Entrer dans le salon », rechargement avant l'écriture du coffre), `web/src/routes/salon/Nouveau.test.ts` (cérémonie au clic, sans requête avant ; annulée : rien de créé, « Continuer sans confirmer »), `server/internal/api/passkeys_compte_test.go` (`TestReauthBut`), `web/src/storage/salons-cle.test.ts`, `web/src/engine/salons-cle.test.ts`, `web/src/account/session.test.ts` (reauth/begin avant le geste, sel en entrée PRF), `web/src/routes/Partages.test.ts`, `web/src/source-rules.test.ts`, `ui-e2e/salons-confirmation.spec.ts` (authentificateur virtuel CDP avec PRF), `ui-e2e/salons-rejoints.spec.ts` (salon rechargé : « Reprendre ma place » ; salon créé et salon rejoint liste fermée, page rechargée tout de suite : nom et « Ouvrir le salon » dans « Salons »).

### 5.8 Verrou d'ouverture (décision du propriétaire du 16 décembre 2026)

Remplace l'effacement de la liste des salons après 60 min sans activité (§5.7). Lot de corrections du 16 décembre, tâche 13 (commits `1959688`, `fa020ee`, `351be0a`).

- **Réglage** : `{ actif, delai }` dans les réglages du **coffre de profil** chiffré (`reglages.verrou`, écrit seulement s'il est choisi ; vecteur `engine/vectors/compte-v3.json`, cas `reglages_verrou`) : il suit la personne sur un nouvel appareil ; désactivé, il revient désactivé. Absent : activé, 5 min. Délais : immédiat, 1 min, 5 min, 15 min, 1 h. Une copie sur l'appareil (enregistrement `verrou` de la base `shhdrop-compte`, liée à l'empreinte du compte) sert seulement au chargement, avant la lecture du profil, qui la remplace ; absente ou d'un autre compte : activé, 5 min.
- **Quand** : verrouillé à chaque chargement de page avec une session, et au retour après au moins le délai en arrière-plan. Temps passé = le plus grand de l'écart de l'horloge monotone (`performance.now()`) et de l'écart de l'heure murale (`Date.now()`) : une horloge figée (page gelée sur iPhone) ou reculée ne dispense pas. Déverrouillé juste après une connexion ou une inscription (la passkey vient de servir). Une période d'arrière-plan qui commence pendant une cérémonie de passkey, ou dans les 3 s qui suivent un appui sur un champ de fichier (sélecteur, appareil photo), a 5 min de plus que le délai réglé : sinon « Immédiat » reverrouillerait au retour. Au-delà du délai + 5 min, le verrou se pose quand même (`ceremonie_longue_en_arriere_plan_verrouille`).
- **Déverrouiller** : la confirmation existante de la liste des salons (§5.7 : réauthentification `salons`, vérification de l'utilisateur exigée, assertion vérifiée par le serveur, sel PRF de la liste) : un seul geste, aucune requête entre le geste et la cérémonie, préparée avant et renouvelée par l'écran verrouillé. Désactiver le verrou ou allonger le délai demande la passkey (but `compte`) ; l'activer ou raccourcir le délai, non.
- **Écrans couverts** : Partages, Discussions, nouvelle discussion, Compte, et un salon ouvert depuis la liste. Jamais les pages ouvertes par un lien (réception d'un partage, entrée d'un salon par lien). Écran `web/src/routes/Verrou.svelte` (« Déverrouiller » ; « Se déconnecter » dans le « i », avec confirmation), posé par-dessus la page, le reste devenant `inert`.
- **Honnêtement** : c'est un verrou d'écran. Les écrans couverts restent montés (un appel ou un envoi continue dessous) : les noms des salons restent dans le document sous l'écran. K_L et les clés de la messagerie restent gardées sur l'appareil (clé non extractible), pour relever en arrière-plan ; le renfort prévu (effacer K_L de la base au verrouillage quand la passkey a PRF) est retiré : deux chemins à retester pour ne protéger que la liste des salons. La vraie protection reste le verrouillage de l'appareil (conception de la messagerie §11).
- **Tests** : `web/src/app/verrou.svelte.test.ts` (dont `verrouille_apres_le_delai_en_arriere_plan`, `verrou_horloge_monotone_figee_utilise_l_heure_murale`, `heure_murale_reculee_ne_dispense_pas`, `deverrouiller_ne_reverrouille_pas_au_retour_de_la_ceremonie`, `pages_de_lien_jamais_verrouillees`, `desactiver_demande_la_passkey`), `web/src/account/persist.test.ts` (`reglage_absent_actif_5_min`), `web/src/account/session.test.ts` (le réglage suit la personne, jamais en clair pour le serveur), `ui-e2e/verrou.spec.ts`, `ui-e2e/salons-confirmation.spec.ts`, `server/internal/api/passkeys_compte_test.go` (`TestReauthExigeUV`).

---

## 6. Serveur

### 6.1 Bibliothèque WebAuthn

- **`github.com/go-webauthn/webauthn`**, version **v0.18.2** (publiée le 19 septembre 2026, plus de 7 jours : règle §24), licence BSD-3-Clause **à revérifier**, épinglée dans `go.mod`, notée dans `THIRD_PARTY_LICENSES.md`, `govulncheck` vert. Elle ne fait que vérifier des signatures avec la bibliothèque standard de Go (ECDSA, RSA, Ed25519) : aucune crypto maison.
- **Revue de chaîne d'approvisionnement à faire avant ajout** (tâche S1 du plan) : elle tire, d'après ses `go.mod` habituels, `github.com/go-webauthn/x`, `github.com/fxamacker/cbor/v2`, `github.com/golang-jwt/jwt/v5` (métadonnées FIDO), `github.com/google/go-tpm` (attestation TPM), `github.com/google/uuid` (déjà indirect ici). Avec l'attestation « none », le code TPM et les métadonnées ne servent pas mais sont compilés : liste exacte relevée par `go mod graph`, chaque module noté (mainteneurs, licences, avis connus) ; refus si un module n'est pas acceptable, **sans** repli maison (on ne réécrit pas la vérification WebAuthn).
- **Signalement (faible, simplicité)** : la bibliothèque sait tout faire (attestation, métadonnées, conditions) ; on n'en utilise que `BeginRegistration`/`CreateCredential` et `BeginDiscoverableLogin`/`ValidateDiscoverableLogin`, avec une configuration figée (§6.2). Test : toute autre configuration fait échouer le démarrage.

### 6.2 Paramètres des cérémonies

| Paramètre | Valeur |
|---|---|
| `rp.id` | hôte de `SHH_ORIGIN` (variable existante, `server/internal/config/config.go`) ; **définitif** : changer de domaine rend toutes les passkeys inutilisables (R1) |
| `rp.name` | « Shhgone » (nom à fixer avec R24) |
| Origines acceptées | `SHH_ORIGIN` ; plus, quand les apps existeront, `SHH_WEBAUTHN_ORIGINES_APPS` : origines Android exactes `android:apk-key-hash:<base64url du SHA-256 du certificat de signature>` (l'app iOS présente l'origine `https://<rp.id>`). Rien d'autre (ni sous-domaine, ni `http` hors boucle locale) |
| `user.id` | `h` ; `user.name` et `user.displayName` : mis par le **client** (le serveur ne les vérifie pas et ne les voit pas) : pseudo (Q6) |
| `authenticatorSelection` | `residentKey: "required"`, `userVerification: "required"` ; **aucun** `authenticatorAttachment` ni `hints` (téléphone, ordinateur, QR et clé physique permis) |
| `attestation` | `"none"` |
| Algorithmes | `-7` (ES256), `-8` (EdDSA), `-257` (RS256, Windows Hello) |
| Extensions | `prf: { eval: { first: E_prf } }` (le serveur ne lit pas la réponse PRF : elle n'y est pas, le navigateur la rend au script seulement) ; `credProps` pour savoir si la passkey est découvrable |
| Défi | 32 octets `crypto/rand`, usage unique, **5 min** (contrainte Safari §3), en mémoire, clé = SHA-256 de l'`etape` (jeton de 32 octets rendu au client, comme aujourd'hui) ; au plus 20 000 défis vivants, table ajoutée à `allowedMaps` ; **60 au plus par bloc (/48, ou compte pour un ajout de passkey) et par sorte d'étape** : au-delà, la plus ancienne du même bloc et de la même sorte est remplacée ; table pleine : un bloc qui tient déjà une étape de cette sorte remplace aussi sa plus ancienne, le dernier quart ne va qu'à un bloc qui n'en tient aucune, et sinon 503 `busy` (19 décembre : avant, environ 17 blocs remplissaient la table par `signin/begin`, et toute personne qui tenait déjà une étape recevait « occupé »). **Limite écrite** : dans un bloc qui envoie `signin/begin` à la limite (180 par minute), une étape de connexion vit environ 20 s ; une personne du même bloc (même box, même adresse IPv4 partagée) peut devoir recommencer sa connexion ; de même, 60 `signup/begin` en 15 min depuis le même bloc (une preuve chacun) remplacent l'étape d'une personne qui note sa clé de récupération : sa passkey reste alors orpheline dans son gestionnaire et elle recommence l'inscription. Réauthentification (déverrouillage, salons) et ajout de passkey : comptés par compte, jamais par adresse |
| `allowCredentials` | vide à la connexion (découvrable) ; passkeys du compte pour `reauth` et pour obtenir PRF après `create` |
| `excludeCredentials` | vide à l'inscription ; passkeys du compte à l'ajout |
| Compteur de signatures | lu et gardé depuis le schéma 4 (§6.3) : un compteur qui recule ou stagne est refusé. Sans date, il dit seulement combien de fois une clé physique a signé ; les passkeys synchronisées rendent 0 |
| Drapeaux | `UV` exigé ; `BE` (passkey synchronisable) **gardé** : go-webauthn refuse une connexion dont `BE` diffère de l'enregistrement, et l'écran en a besoin (« liée à cet appareil ») ; `BS` (sauvegardée maintenant) ni gardé ni montré |

### 6.3 Ce que garde le disque (`comptes.db`, schéma 4 ; mêmes règles qu'aujourd'hui : BLOB et INTEGER seulement, dates au jour ou au mois, `secure_delete`, `WITHOUT ROWID`)

Schéma 4 : la table `passkeys` garde aussi `sign_count` (compteur de signatures WebAuthn). Un compteur qui ne progresse pas alors que la passkey en tient un est refusé comme une signature fausse ; une passkey synchronisée (compteur 0) n'est pas concernée.

| Table | Colonnes | Pourquoi |
|---|---|---|
| `comptes` | `h` BLOB(16) clé ; `p_empreinte` BLOB(32) unique ; `pseudo_jour` ; `v_r` BLOB(32) unique ; `env_r` BLOB(60) ; `blob_profil`, `gen_profil` ; `blob_prive`, `gen_prive` ; `cree_jour` ; `vu_mois` ; `cle` (0, 1 à changer, 2 renouvelée depuis le site avec une seule preuve ; schéma 24, §3.8) (`compte_des` supprimée au schéma 11, migration `retirerAnciennete` : décision du propriétaire du 6 décembre, campagne d'essais, réponse finale sur ADMIN-3) | **retirées** : `e_canon`, `e_envoi`, `v_mdp`, `env_mdp`, `cle_profil`, `totp`, `totp_retrait_jour`, `recup_jour` |
| `passkeys` | `cred_id` BLOB(1 à 1 023) clé ; `h` BLOB(16) → `comptes` `ON DELETE CASCADE` ; `cle_pub` BLOB (COSE, ≤ 1 024) ; `alg` INTEGER ; `be` 0/1 ; `env` BLOB(60) NULL ; `etiquette` BLOB(64) NULL (chiffrée par l'appareil) ; `ajoutee_mois` INTEGER (**`env` retirée**, §17) | connexion, liste. **Jamais** : AAGUID (modèle du gestionnaire), transports, attestation, compteur, `BS`, date de dernier usage |
| `appareils` | `h` clé → `comptes` `ON DELETE CASCADE` ; `e` BLOB(32) (SHA-256 de la clé) ; `coupe` 0/1 ; `ajoute_mois` ; `att_mois` (schéma 24, §3.7) | le téléphone du compte, un seul. **Jamais** : modèle, nom, adresse de l'appareil |
| `attentes` | `h` clé → `comptes` `ON DELETE CASCADE` ; `geste` 1 à 7 ; `fin` (secondes, à la minute) ; `par_cle` 0/1 (schéma 24, §3.8) | un geste grave demandé depuis le site ; effacé à sa clôture |
| `a_effacer` | `t_v` BLOB(32) clé (schéma 24, §3.8) | téléphone déconnecté qui doit tout effacer ; ni compte ni date ; effacé quand il l'a fait |
| `passkeys.seule` | 0/1 (schéma 24, §3.8) | ajoutée depuis le site avec une seule preuve |
| `enveloppes` | `cred_id` BLOB → `passkeys` `ON DELETE CASCADE` ; `n` INTEGER 0 à 3 ; `env` BLOB(60) ; clé (`cred_id`, `n`) | enveloppes PRF de la passkey, **4 au plus** (§17). **Jamais** : date, ordre ou appareil d'usage |
| `sessions` | deux lignes par compte au plus, une par sorte (`site` 0/1, index unique (`h`, `site`), 30 décembre 2026) ; ni `par_recup`, ni identifiant montré, ni nom d'appareil : plus de liste | session ouverte |
| `pseudos_liberes` (schéma 13, 20 décembre ; conception de la messagerie §6) | `p_empreinte` BLOB(32) clé (même empreinte que `comptes`) ; `fin_jour` | pseudo libéré par un changement de pseudo, une suppression ou la purge des inactifs (pas un bannissement, D42-61) : pris par personne, pas même son ancien titulaire, 30 à 31 jours (au jour près) ; effacé ensuite par la passe quotidienne. Aucun lien vers le compte |
| `comptes.pseudo_jour2`, `pseudo_jour3` (schéma 10, 6 décembre, décision du propriétaire, campagne d'essais, n° 13) | jours des 2ᵉ et 3ᵉ derniers changements de pseudo comptés (0 = aucun ; jours seulement) | 3 changements de pseudo sur 12 mois glissants (§ « Pseudo (n° 13 ; COMPTE-5) ») |
| `sessions.cred` (schéma 7, 30 novembre) | identifiant de la passkey qui a ouvert ou confirmé la session ; NULL sinon | au retrait d'une passkey, fermer ses sessions et seulement elles, même après un redémarrage (D42-42) |
| `bannis` | `id` BLOB(8) ; **`h` BLOB(16)** → `comptes` `ON DELETE CASCADE` (remplace `e_canon`) ; `debut_jour` ; `jusqu_jour` ; `actif` ; `motif` ; `salons_fermes` | il n'y a plus d'adresse à bannir (R2). **Remplacée le 2 décembre (schéma 8, D42-60)** : `id` ; `p_empreinte` BLOB(32) ; `debut_jour` ; `motif` ; `salons_fermes` (ni `h`, ni échéance, ni suspension) ; plus `bannis_passkeys` (`cred_e` = SHA-256 de l'identifiant de passkey, `id` → `bannis` `ON DELETE CASCADE`) ; voir §7.4. **Schéma 9 (D42-61)** : `bannis.p_empreinte` remplacée par `p_exact` (HMAC du pseudo exact, NULL possible) ; `bannis_passkeys` + `cle_pub`, `alg`, `be` (NULL pour les lignes du schéma 8) ; `comptes.p_exact` ; table `comptes_pass` (`q` empreinte du pass → `h`, `ON DELETE CASCADE`) |

Limites : 10 passkeys par compte ; 20 sessions (inchangé).

**Jamais sur disque** : sortie PRF, `K_compte`, `R`, `A_r`, pseudo affiché, photo en clair, `p_canon`, AAGUID, IP, en-têtes, heure.

### 6.4 Routes (`/api/account/`, règles de §8.6 inchangées : JSON strict, base64url sans bourrage, longueurs exactes, rien dans l'URL)

Session vérifiée avant de lire le corps, puis encore une fois le corps lu, et dans la transaction pour l'ajout d'une passkey et la nouvelle clé de récupération : une requête commencée avant « Se déconnecter » ne passe pas après (audit du 26 décembre 2026).

Les objets WebAuthn suivent les formats JSON de WebAuthn niveau 3 (`PublicKeyCredentialCreationOptionsJSON`, `RegistrationResponseJSON`, `AuthenticationResponseJSON`), ceux que lisent go-webauthn et les API natives (§10). Erreur commune `identifiants` (403, même corps) pour passkey inconnue, signature fausse, `userHandle` qui ne correspond pas, clé de récupération inconnue.

| Route | Authentification | Corps | Réponse |
|---|---|---|---|
| `POST signup/begin` | ALTCHA (champs de `POST /api/shares`) | `{ altcha, hp, shown_at }` | `{ etape, options }` (`user.id` = `h`) |
| `POST username/check` | étape ou session (inchangée) | `{ etape?, p_canon, pseudo }` (`pseudo` : pseudo affiché en minuscules, D42-61 ; `p_canon` doit être sa forme canonique recalculée par le serveur, sinon 400, §22) | `{ libre }` ; libre → **réservé à l'étape** jusqu'à son échéance (évite une passkey créée pour un pseudo pris entre-temps) |
| `POST signup/finish` | étape | `{ etape, credential, p_canon, pseudo, env, v_r, env_r, blob_profil, blob_prive, persistante, etiquette, cred_etiquette }` (`env`, `etiquette`, `cred_etiquette` : `""` pour « aucune », jamais `null` ; `env` devient l'enveloppe `n = 0`) | 201 `{ session, h }` ; `pseudo_pris` (409, étape gardée) |
| `POST signin/begin` | — | `{}` | `{ etape, options }` |
| `POST signin/finish` | étape et ALTCHA (§21) | `{ etape, credential, persistante, etiquette, altcha, hp, shown_at }` ; preuve vérifiée **avant** l'étape : refusée, 400 `bad_request`, étape gardée, aucun échec compté | `{ session, h, cred_id, enveloppes, blob_profil, gen_profil, blob_prive, gen_prive }` (`enveloppes` : celles de la passkey qui a signé, ordre `n`, `[]` si aucune) ; met `vu_mois` à jour ; la session est **liée** à cette passkey |
| `POST recovery` | `A_r` et ALTCHA (§21) | `{ a_r, persistante, etiquette, altcha, hp, shown_at }` ; preuve vérifiée avant l'essai de la clé (refusée : 400 `bad_request`, aucun essai compté) | `{ session, h, env_r, blob_profil, gen_profil, blob_prive, gen_prive }` (session **récente**) |
| `POST reauth/begin`, `reauth/finish` | session | `{ but }` puis `{ but, etape, credential }` ; `but` : `compte` ou `salons` (absent ou autre : 400 `bad_request` ; but de la fin autre que celui de l'étape : 404 `not_found`, l'étape reste) | `{ options }` puis `{ enveloppes }`. But `compte` : session récente, 5 min, liée à la passkey qui a signé, ses enveloppes rendues. But `salons` (§5.7) : rien ne change, `enveloppes` vide. La passkey doit être du compte (décision du propriétaire du 6 décembre, campagne d'essais : la confirmation de « Salons » n'ouvre plus les actions sensibles) |
| `GET passkeys` | session | — | `{ passkeys: [{ cred_id, ajoutee: "2026-11", etiquette, be, prf, courante }] }` |
| `POST passkeys/begin`, `passkeys/finish` | session récente | `{}` puis `{ etape, credential, env, etiquette }` (`env` : `""` ou enveloppe `n = 0`) | `{ options }` puis `{}` |
| `POST passkeys/envelope` | session **récente** liée à une passkey (sinon `recent`, 403 : une session volée ne peut pas remplir les 4 places) | `{ env }` (**pas de `cred_id`** : la passkey est celle qui a signé la dernière assertion de cette session, `signin/finish` ou `reauth/finish`) | `{}` ; même enveloppe déjà là : `{}` sans effet ; cinquième : `enveloppes_max` (409) ; session sans passkey liée (ouverte par `recovery`, serveur redémarré, passkey retirée) : `sans_passkey` (403), faire `reauth` d'abord. Aucune route n'en retire : elles partent avec la passkey |
| `POST passkeys/rename` | session | `{ cred_id, etiquette }` | `{}` |
| `POST passkeys/remove` | session récente | `{ cred_id }` | `{}` ; `derniere` (409) pour la dernière |
| `POST recovery/renew` | session récente | `{ v_r, env_r }` | `{}` |
| `GET recovery/envelope` | session | — | `{ env_r }` (vérification de la clé sur l'appareil, rappel des 6 mois ; `Env_r` ne s'ouvre qu'avec `R`) |
| `GET /api/account` | session | — | `{ h, cree_le, telephone, site, demande, attend, cle_a_changer }` ; téléphone déconnecté : 401 `effacer` |
| `sessions`, `sessions/close`, `sessions/label` | retirées le 30 décembre 2026 (une session par sorte) : 404 | | |
| `signout`, `vault/*`, `username`, `username/available`, `export`, `rooms`, `rooms/destroy` | inchangées | | |
| `POST delete` | session récente | `{}` | `{ salons_fermes }` (plus d'attente `attente`) |
| `POST signin/code` | jeton rendu par le 202 (§3.7) | `{ jeton, code }` | réponse de `signin/finish` ou de `recovery` ; code faux, échu ou absent : `identifiants` (403) |
| `POST phone/code` | session récente | `{}` | `{ code, fin }` ; `attente` (403) |
| `POST phone/close` | session récente du site | `{ passkey }` | `{}` ; `attente` (403) ; `derniere` (409) : sa passkey est la seule du compte, ou celle d'ici |
| `POST site/close` | session récente de l'app | `{}` | `{}` |
| `POST request`, `request/cancel` | session récente du site (§3.8) | `{ geste }` ; `{}` | `{ demande: null ou { geste, fin, accord } }` ; `demande` (409) : une autre est en cours |
| `POST request/answer` | session de l'app, `reauth` de moins de 2 min | `{ geste, fin, accepter }` | `{}` ; `not_found` (404) : ce n'est plus cette demande |
| `POST reauth/key` | session | `{ a_r }` | `{}` ; `identifiants` (403) ; limites de `recovery` |
| **Retirées** | `inscription/renvoyer`, `connexion` (mot de passe), `connexion/totp`, `oubli/*`, `reauth` (mot de passe), `mdp`, `email/*`, `totp/*` | | |

Règle de §8.5 inchangée : `X-Shh-Session` ne part que vers `/api/account/*` et `POST /api/rooms`.

### 6.5 Fichiers servis pour les apps (plus tard, quand une app existe)

- `/.well-known/apple-app-site-association` : `{ "webcredentials": { "apps": ["<TEAMID>.<identifiant de l'app>"] } }`, `Content-Type: application/json`, sans redirection, sans extension.
- `/.well-known/assetlinks.json` : relation `delegate_permission/common.get_login_creds`, nom du paquet et empreinte SHA-256 du certificat de signature.
- Fichiers statiques du site, construits depuis la configuration ; ils ne disent rien des personnes (Apple et Google les lisent depuis leurs propres serveurs). Test : présents seulement si les identifiants d'app sont configurés, sinon 404 comme une route inconnue.
- `Permissions-Policy` : ajouter `publickey-credentials-create=(self), publickey-credentials-get=(self)` explicitement (aujourd'hui permis par défaut, `server/internal/api/headers.go`), et `()` sur `/pdf-frame.html` (signalement de §37.9 repris).

### 6.6 Ce que voit le serveur (remplace S64 à S66, S70, S73, S75, S78 de §14 et §21.16)

| # | Ce qu'il voit | Exposition | Réduction |
|---|---|---|---|
| S83 | Clé publique et identifiant de chaque passkey, algorithme, `BE`, mois d'ajout | disque | aucune donnée d'identité ; clé publique utile à rien d'autre |
| S84 | AAGUID (modèle du gestionnaire : iCloud, Google, 1Password…) et transports | dans la requête d'enregistrement, en direct | jamais gardés ni journalisés ; test |
| S85 | Usage de la clé de récupération | en direct ; `v_r` au repos | aucune date d'usage gardée |
| S86 | Pseudo canonique `p_canon` et pseudo affiché en minuscules (D42-61) | dans la requête (inchangé, S76) ; `p_canon` recalculé depuis le pseudo et comparé (§22) | seulement `p_empreinte` et `p_exact` au repos |
| S75 | | **supprimée** (§8) | — |

---

## 7. Abus sans e-mail

### 7.1 Ce que coûte un compte

Avant : une adresse confirmée non jetable. Maintenant : une preuve de travail et un geste de passkey, qu'un programme peut simuler (authentificateur logiciel ; l'attestation « none » ne prouve aucun matériel, et l'exiger exclurait les gestionnaires synchronisés). **Signalement (élevée, objectif du compte, R2)** : la raison d'être de D42-26 (« un compte qui coûte un peu à recréer ») s'affaiblit ; un banni recrée un compte en une minute. Ce qui reste comme frein : le **palier neuf** (1 salon, 4 places, 24 h pendant 7 jours), la preuve de travail, les quotas ci-dessous.

### 7.2 Limites (toutes en mémoire, par `server/internal/limits` : clés HMAC du jour pour les connexions, aucune IP sur disque ; nouvelles tables dans `allowedMaps`)

| Quoi | Limite |
|---|---|
| `signup/begin` | ALTCHA ; difficulté de base pour les 10 premières créations de la même connexion dans l'heure, puis qui **double** à chaque tranche de 10, trois paliers au plus (comme une création de partage, spec §22 D4 ; avant le 22 décembre 2026 : elle doublait à chaque compte créé) (texte corrigé le 24 décembre 2026 pour dire ce que fait le code, D42-120) ; aucune limite de nombre (décision du propriétaire du 16 décembre 2026 : rien n'y est consommé, la page peut se recharger sans fin ; avant : 20 par heure par connexion, 60 par /48) ; seule la limite des comptes créés du jour y est lue, sans rien compter (refus : délai jusqu'à minuit) |
| Comptes créés (`signup/finish`) | **10 par jour par connexion (/64), 100 par /48 ou par IPv4** : une IPv4, souvent partagée, n'a que le plafond du bloc (30 par /48 avant le 22 décembre 2026) (texte corrigé le 24 décembre 2026 pour dire ce que fait le code, D42-120) (3 et 10 avant le 7 décembre, décision du propriétaire : au moins 10 fois l'usage d'un humain) ; **plafond global de 500 par jour** (coupe-circuit contre une ferme d'adresses, 503 `busy`, réglable `SHH_COMPTES_JOUR` ; depuis le 24 décembre 2026, le dernier quart de ce plafond ne va qu'à un bloc, /48 ou IPv4, qui n'a créé aucun compte ce jour-là : quelques adresses ne ferment plus l'inscription à tous ; limite restante : beaucoup de blocs différents le peuvent encore) ; `SHH_COMPTES_MAX` inchangé |
| `signin/begin` | 60 par minute par connexion, 600 par /48 ou par IPv4 (sans preuve : la connexion doit rester un clic) ; défis vivants bornés (§6.2) |
| `signin/finish` | ALTCHA (§21) ; 20 échecs par heure par connexion, 200 par /48 ou par IPv4 (60 avant le 22 décembre 2026) (texte corrigé le 24 décembre 2026 pour dire ce que fait le code, D42-120) |
| `recup` | ALTCHA (§21) ; clé inconnue : comptée comme une création pour la difficulté de la connexion ; 10 essais par heure par connexion, 100 par /48 ou par IPv4 (30 avant le 22 décembre 2026) (texte corrigé le 24 décembre 2026 pour dire ce que fait le code, D42-120) (128 bits : la limite protège la machine, pas la clé) |
| `username/check`, `username/available` | `username/check` : 300 par heure, par étape d'inscription ou par compte ; `username/available` (invité d'un salon) : 300 par heure par connexion, 1 000 par /48 ou par IPv4 (30 et 90 avant le 22 décembre 2026) (texte corrigé le 24 décembre 2026 pour dire ce que fait le code, D42-120) |
| Passkeys | 10 par compte ; **5 ajouts par jour** de Paris et par compte, comptés à l'ajout réussi (une cérémonie annulée ne compte pas ; décision du propriétaire du 15 décembre, lot du 16 décembre, tâche 12 ; avant : `passkeys/begin` 10 par heure) |
| Codes de téléphone ; gestes graves demandés | 20 par jour et par compte ; 3 par jour, par preuve et par compte (§3.7, §3.8) |
| Écritures des coffres (`PUT /api/account/vault/*`) | **600 par heure par compte**, les deux coffres ensemble (60 avant le 7 décembre) |
| Toutes les routes du compte | limite générale de la connexion : **600 requêtes par minute**, 6 000 par /48 (60 et 600 avant le 7 décembre) ; refus 429 `{"error":"rate"}` avec `Retry-After` |
| **Textes des refus** (7 décembre : chaque refus dit ce qui bloque et quand ça repart, plus de « Trop de tentatives ») | `rate` : « Trop de requêtes depuis votre connexion. Réessayez dans {durée}. » ; `limit` à l'inscription : « Trop de comptes créés depuis cette connexion aujourd'hui. … Réessayez dans {durée}. » ; à la connexion : « Trop d'essais de connexion depuis votre connexion. Réessayez dans {durée}. » ; avec la clé de récupération : « Trop d'essais de clé de récupération depuis votre connexion. Réessayez dans {durée}. » ; dans les paramètres : « Trop de modifications du compte depuis votre connexion. Réessayez dans {durée}. » (`web/src/routes/compte/erreurs.ts`) |

### 7.3 Prise de pseudos en masse

Bornée par les quotas (10 comptes par jour et par connexion depuis le 7 décembre, 3 avant ; 100 pour une adresse IPv4, qui n'a que le plafond du bloc depuis le 22 décembre, correction du 24 décembre 2026 ; 500 par jour en tout) et la preuve de travail croissante. Pas de délai avant le premier salon (contraire à la demande de simplicité). Pas de « libération de pseudo » par le fondateur en V1 (Q5 bis) : un pseudo ne prouve rien (R7 de la conception du compte), le préjudice est faible.

### 7.4 Bannissement sans adresse

- Clé du bannissement : `h` (le compte), plus d'adresse ; « Bannir par adresse » et « Recherche par adresse » disparaissent du tableau de bord (§21.14.4) ; « Bannir par lien de salon » et « par salon signalé » restent.
- ~~**Recours** : la personne connectée voit l'identifiant `B-…` et le motif ; elle écrit à l'adresse de contact en donnant cet identifiant ; le fondateur agit par l'identifiant (`shhdrop admin bannis … <id>`). Rien de plus à garder.~~
- ~~Supprimer un compte banni efface le bannissement (cascade) : il ne protégeait plus rien, puisqu'un nouveau compte se crée sans coût.~~
- **Remplacé le 2 décembre 2026 (D42-60, décision du propriétaire) : un seul bannissement, définitif.** Plus de durées (30 jours, 1 an, 3 ans), de suspension, d'échéance ni d'« annuler » ; seule action : « lever » (corriger une erreur). Au bannissement, tout ce qui est lié au compte est arrêté et effacé tout de suite : ses salons (fermés, conversation, pièces et reprise effacées, WebSocket et lectures de pièces coupés ; deux passes comme la suppression) puis le compte lui-même (coffres, `v_r`, Env_r, passkeys, enveloppes, sessions). Il ne reste qu'une entrée `bannis` minimale : identifiant `B-…`, jour, motif, salons fermés, `p_empreinte` (empreinte à clé du pseudo, la même que pour l'unicité) et, dans `bannis_passkeys`, le SHA-256 de l'identifiant de chaque passkey (aucune clé du serveur n'existe pour ces identifiants ; aléatoires, ils ne se devinent pas). Ce pseudo est refusé à l'inscription, au changement de pseudo et comme pseudo d'invité (« Ce pseudo n'est pas disponible », même réponse qu'un pseudo pris) ; ces passkeys sont refusées à l'inscription et à l'ajout (même réponse qu'une passkey déjà connue). La passe quotidienne n'efface plus aucun bannissement. Le compte banni n'existe plus : sa passkey et sa clé de récupération n'ouvrent plus rien (« identifiants »), l'état du compte n'a plus de champ de bannissement, l'API ne répond plus jamais `banni` (création de salon : `compte_requis`).
- **Modifié le 2 décembre 2026 (D42-61, décisions du propriétaire)** : seul le **pseudo** du banni, quelle que soit la casse (`p_exact` = HMAC « pseudo-exact » sous `K_pseudo` du pseudo en minuscules, seule forme reçue de l'appareil, dans le champ `pseudo` à côté de `p_canon`), reste indisponible, plus ses autres sosies (« le-a »). La passkey d'un banni reçoit **403 `banni`** à la connexion, **après** vérification de sa signature avec la clé publique gardée dans `bannis_passkeys` (jamais avant : sans la passkey, rien ne dit qu'un identifiant est banni) ; le site affiche que le compte a été banni définitivement, supprimé avec ses salons, et que l'offre payante attachée est perdue, sans remboursement (sans adresse de contestation). La clé de récupération d'un banni reste « identifiants » (`v_r` effacé). L'offre payante présentée par un appareil connecté est rattachée au compte (`comptes_pass`) et **révoquée au bannissement et à la suppression du compte** (voir la conception du paiement §6.4).
- **Modifié le 26 décembre 2026 (D42-167, décision du propriétaire)** : compte bloqué 7 jours, puis effacé avec ses pass ; motif, numéro et adresse pour contester affichés à la connexion (`docs/conception/specs/2026-12-24-messagerie-decisions-design.md` §13). `bannis.h` (schéma 18, NULL après l'effacement) relie le bannissement au compte bloqué. Remplace « Recours » ci-dessous.
- **Recours** (D42-60) : la personne ne voit plus d'identifiant (son compte est effacé) ; elle écrit à l'adresse de contact. **Manque signalé** : aucun outil ne retrouve encore un bannissement à partir du pseudo que la personne donne (il faudrait calculer `p_empreinte` avec `K_pseudo` sur le serveur, par exemple `shhdrop admin bannis chercher -` lisant le pseudo sur l'entrée standard).
- Limite assumée : une nouvelle passkey et un autre pseudo font un nouveau compte ; rien n'identifie un appareil sur le web sans traçage, contraire aux principes du service.
- `K_serveur` ne sert plus qu'à `K_pseudo` : sa perte perd l'unicité des pseudos (index illisible, à reconstruire au fil des changements de pseudo), **pas les comptes**. Sauvegarde hors ligne gardée.

---

## 8. Ce qui disparaît

| Élément | Où (code existant) | Raison |
|---|---|---|
| Adresse e-mail, normalisation, domaines jetables, `e_canon`, `e_envoi` | `engine/core/src/compte.rs` (`normaliser`, `sel`), `server/internal/compte/adresse.go`, `jetables*.go/txt`, vecteurs `normaliser` et `sel` | plus d'e-mail |
| Mot de passe, Argon2id du compte, `A_auth`, `v_mdp`, `Env_mdp`, règles du mot de passe | `compte.rs` (`deriver`, `mot_de_passe_valide`), `web/src/routes/compte/MotDePasse.svelte`, `ReglesMdp.svelte` | remplacé par la passkey ; Argon2id reste dans le moteur pour les partages protégés par mot de passe |
| Fournisseur d'e-mails (D1), SMTP, relais `shhcheck relais`, exception de `TestNoOutgoingHTTP`, secrets SMTP, enregistrements SPF/DKIM/DMARC | `server/internal/courriel/`, `server/internal/stats_test.go`, `deploy/` | **plus aucune sortie SMTP** (corrigé le 22 novembre : la sortie des prestataires de paiement reste, avec son exception de `TestNoOutgoingHTTP` ; reCAPTCHA retiré le 24 novembre, jamais codé) : gain de sécurité et d'exploitation net |
| Codes envoyés, renvois, quotas d'e-mails (S4), file d'envoi | `etapes.go`, `limits` | idem |
| TOTP (double authentification) | `server/internal/compte/totp.go`, routes `totp/*`, `K_totp` | une passkey vérifiée (`UV`) est déjà deux facteurs (l'appareil et le visage, le doigt ou le code) ; la garder n'ajouterait qu'une étape. **Recommandé : retirée** (Q4) |
| Récupération par e-mail (`oubli/*`), attente de 7 jours après récupération (`recup_jour`), retrait de TOTP après 7 jours (`totp_retrait_jour`) | `oubli.go` | leur raison d'être était la **boîte mail volée** (elle devenait la clé du compte, R4) ; une clé de 128 bits que seule la personne détient n'a pas ce défaut. Pas d'attente (Q10 pour le renouvellement de la clé) ; le signalement juridique de l'attente avant suppression (RGPD art. 12.3) disparaît |
| **Séquestre du profil** `s_profil`, `cle_profil`, `K_sequestre` | `server/internal/compte/sequestre.go`, `compte.rs` (`cle_profil`), `web/src/account/keys.ts` | il ne servait qu'à rendre le profil **après une récupération par e-mail sans mot de passe**. Sans e-mail, la récupération passe par `R`, qui ouvre `K_compte` : le profil peut être chiffré par `K_compte` comme le coffre privé. Le séquestre n'apporterait plus qu'un cas (passkey sans PRF, clé perdue, profil seul rendu), qui ne vaut pas de donner au serveur la lecture des pseudos, photos et réglages. **Recommandé : supprimé** (Q3). Effets : l'exception R2 aux règles du projet (« aucune clé en clair sur le serveur ») **n'a plus lieu d'être** ; R5 (pass lisible) déjà réglé par DP-8, inchangé ; S75 supprimée ; la note de confidentialité du profil (§21.15.3) devient « Votre pseudo, votre photo et votre abonnement sont chiffrés sur vos appareils : le service ne peut pas les lire. » |
| Deux coffres | — | **gardés** (formats, `gen` et routes existants, écritures indépendantes) ; seul `K_profil` change de source |
| « Rester connecté » | `persist.ts` | **gardé** (D7) ; moins utile (se reconnecter coûte un geste), toujours décoché par défaut |
| Promesse « Ni e-mail » sur le site | `fr.ts`/`en.ts` `home.priv.account.p`, `content.ts` | redevient vraie ; les textes du lot 16 (« une adresse e-mail que nous ne gardons pas en clair ») sont à remplacer par « Pour créer un salon, un compte sans e-mail ni mot de passe, par passkey. » |

**Pass payant (DP-8)** : déjà rangé dans le coffre privé (`web/src/account/pass.ts`) : rien à changer ; il devient récupérable par la clé de récupération, plus jamais par le serveur.

---

## 9. Sur l'appareil (site)

- `web/src/account/` reste seul détenteur du jeton et de `K_compte` ; nouveau `webauthn.ts` (appels `create`/`get`, conversion JSON niveau 3 avec `PublicKeyCredential.parseCreationOptionsFromJSON` quand il existe, sinon conversion base64url locale ; lecture de `prf.results` et `credProps`) et `recup.ts` (saisie, contrôle, appels au moteur).
- Détection : `PublicKeyCredential` absent → « Ce navigateur ne gère pas les passkeys. Tout Shhgone marche sans compte ; seule la création de salon en demande un. » ; `PublicKeyCredential.getClientCapabilities()` sert seulement à annoncer d'avance le deuxième geste, jamais à refuser.
- Repli reCAPTCHA retiré le 24 novembre (spec §26) : ALTCHA seul.
- Se déconnecter attend au plus 5 s que les écritures en cours arrivent au serveur (`VIDER_MAX_MS`), puis efface tout de l'appareil, réseau figé ou non ; un changement fait hors ligne juste avant est alors perdu.
- Aucun `mediation: "conditional"` (remplissage automatique) : il demande un champ d'identifiant, que nous n'avons plus ; le bouton suffit.

## 10. Apps natives futures (D42-20)

### 10.1 Compatibilité

| Point | iOS (`AuthenticationServices`) | Android (`androidx.credentials`, Credential Manager) |
|---|---|---|
| Passkeys | `ASAuthorizationPlatformPublicKeyCredentialProvider` (iOS 16+) ; clés physiques par `ASAuthorizationSecurityKeyPublicKeyCredentialProvider` | `CreatePublicKeyCredentialRequest` / `GetPublicKeyCredentialOption` avec le **JSON WebAuthn** que rend notre serveur (mêmes routes, mêmes objets) |
| Même passkey que le site | oui, si l'app déclare `webcredentials:<rp.id>` et que le site sert l'AASA (§6.5) | oui, avec `assetlinks.json` (§6.5) |
| Origine vue par le serveur | `https://<rp.id>` | `android:apk-key-hash:…` → à ajouter aux origines acceptées (§6.2) |
| PRF | iOS 18+ (`ASAuthorizationPublicKeyCredentialPRFRegistrationInput`, `…AssertionInput`) | passé dans le JSON des extensions ; rendu selon le fournisseur (Gestionnaire Google : oui sur Chrome Android ; **depuis une app : non confirmé par la recherche**) |
| QR (hybride) | proposé par le système | proposé par le système |
| Garde locale de `K_compte` | Keychain (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`) | Keystore |

**Signalement (moyenne, exactitude, R5)** : il faut prouver que les API natives appliquent le même hachage « WebAuthn PRF » ‖ 0x00 ‖ entrée que le navigateur ; sinon l'enveloppe faite sur le site ne s'ouvre pas dans l'app. Correction : les vecteurs donnent `E_prf` **et** `sel_prf` ; le premier prototype d'app ouvre une enveloppe créée sur le site avec la même passkey (test manuel sur iPhone et Android, avant tout autre travail d'app). Si une API attend le sel brut, l'app passe `sel_prf` (calculé par le moteur).

**Flutter** : pas de greffon tiers pour les passkeys ; un petit canal de plateforme vers les API du système (moins de dépendances, aucune crypto dans le canal : la sortie PRF va au moteur Rust).

### 10.2 Ce qui ne marche que dans le navigateur (signalé)

- clé non extractible de WebCrypto (apps : trousseau du système) ;
- `getClientCapabilities`, `parseCreationOptionsFromJSON` (apps : `isSupported` des sorties PRF, JSON natif) ;
- `signalUnknownCredential` et `signalCurrentUserDetails` (navigateurs récents ; équivalents natifs à vérifier, par exemple `ASCredentialUpdater` sous iOS récent) : toujours doublés d'un texte « supprimez-la de votre gestionnaire » ;
- la démo GitHub Pages (§11).

Rien dans les formats (enveloppes, clé de récupération, routes, JSON) ne dépend du navigateur.

## 11. Démo GitHub Pages

Aujourd'hui essayable avec un faux serveur (§22 de la conception du compte). Une vraie passkey de la démo serait enregistrée pour `skoow.github.io` dans le gestionnaire de la personne et y resterait. **Recommandé (Q8)** : en démo, passkey **simulée** (bouton « Simuler la passkey », texte « Dans la démo, aucune passkey n'est créée »), clé de récupération réelle (calculs du moteur), tout le reste comme aujourd'hui. Les e2e de démo restent sans authentificateur.

## 12. Juridique (questions au juriste tenues hors du dépôt)

Deux points de gravité élevée de cette recherche restent à soumettre au juriste : l'injonction « sécurité nationale » du décret n° 2026-920 (identifiant et heure de chaque partage et de chaque salon, 1 an) et le statut d'opérateur du salon (CPCE L32 et L34-1, spec §39.7).

| Donnée | Collectée ? | Catégorie (décret 2021-1362, numérotation à vérifier par le juriste) | Durée de conservation possible |
|---|---|---|---|
| Identité civile (nom, adresse e-mail, téléphone) | **plus rien** | art. 2 (5 ans si collectée) | — : l'obligation de 5 ans ne s'applique plus, puisque rien n'est collecté (art. 8 du décret ; CE 30 juin 2023, n° 459724) |
| Pseudonyme | `p_canon` reçu dans la requête, `p_empreinte` gardée ; pseudo affiché chiffré, **illisible par le serveur** (séquestre retiré) | « catégorie 2 » : identifiant et pseudonymes (art. 3) | 1 an après la clôture **si** l'empreinte compte comme « collectée » : question 2 de l'avocat, reformulée |
| Données de vérification | clés publiques des passkeys, `v_r` | « catégorie 2 » : données permettant de vérifier ou modifier l'authentifiant | idem ; à confirmer : une clé publique est-elle une « donnée de vérification du mot de passe » ? |
| Identifiant du compte `h`, dates au jour | oui | art. 3 (identifiant) | idem |
| IP | en mémoire seulement (inchangé) | art. 5 | question 1 de l'avocat, inchangée |

- **Conflit à faire trancher (élevée, inchangé dans sa nature)** : une conservation d'un an après clôture contredirait la suppression immédiate (§21.12). La passkey **réduit** le problème (plus d'identité civile, pseudo illisible) sans l'effacer.
- RGPD : la clé publique et `h` sont des données pseudonymes (considérant 26) : registre, page Confidentialité ; ne jamais écrire « nous n'avons aucune donnée personnelle ».
- Plus de sous-traitant d'envoi (art. 28) ; plus d'attente de 7 jours avant suppression ; mineurs, DSA, TCO, motif de bannissement : inchangés.
- Apple et Google (trousseaux synchronisés) apprennent que la personne a un compte Shhgone et son pseudo (Q6) : c'est leur traitement, pas le nôtre ; à dire dans la page Confidentialité.

---

## 13. Risques (vigilance)

| # | Gravité | Endroit | Problème | Correction |
|---|---|---|---|---|
| R1 | **Élevée**, exploitation | `rp.id` = domaine | changer de domaine (Shhgone ou Shhdrop, R24 de la conception du compte) rend **toutes** les passkeys inutilisables ; les « origines liées » de WebAuthn (`/.well-known/webauthn`) ne sont pas prises en charge partout | domaine définitif choisi **avant** l'ouverture (Q7) ; `rp.id` figé dans un test de configuration ; la clé de récupération permet toujours de recréer une passkey |
| R2 | **Élevée**, objectif | §7.1 | sans e-mail, recréer un compte ne coûte presque rien : le bannissement ne tient qu'au palier neuf | **D42-94** : plus de palier neuf (mêmes limites depuis D42-87) ; restent la preuve de travail et les créations par jour ; assumé (Q5) ; palier neuf réglable ; preuve de travail croissante, plafond journalier |
| R3 | **Élevée**, perte de données | §3.4 | passkeys et clé perdues = compte et coffres perdus, sans recours | clé obligatoire et vérifiée (Q1) ; bandeau si aucune passkey synchronisable (`be = 0` partout) : « Ajoutez une deuxième passkey ou gardez bien votre clé » |
| R4 | Élevée, sécurité | clé de récupération | qui lit la clé (photo, fichier `.txt` synchronisé dans un nuage, presse-papiers) prend le compte et peut retirer les passkeys du titulaire | texte à l'écran 3 (« Rangez-la hors ligne ou dans votre gestionnaire ») ; usage visible sur les autres appareils connectés : la session ouverte par `recovery` est marquée « ouverte par la clé de récupération » dans la liste des appareils (drapeau de la ligne `sessions`, effacé avec elle ; aucune date de plus sur disque) ; renouvellement après usage (Q10) |
| R5 | Moyenne, exactitude | apps, §10.1 | hachage PRF des API natives non prouvé ; PRF depuis une app Android non confirmé | vecteurs `sel_prf` ; test croisé site ↔ app sur appareils avant le travail d'app ; repli §5.5 |
| R6 | Moyenne, exactitude | iCloud et hybride, §4 | sortie PRF différente entre local et QR (iOS 18.0–18.3, écart signalé de nouveau sous iOS 26.3.1) | l'étiquette GCM détecte l'écart ; repli par la clé une fois par appareil ; message clair ; test manuel sur iPhone en QR |
| R7 | Moyenne, exactitude | Safari, §3 | `fetch` entre le clic et `create`/`get` annule la cérémonie | options chargées avant le clic ; défi de 5 min ; test e2e qui vérifie l'absence de requête entre le clic et l'appel |
| R8 | Moyenne, chaîne d'approvisionnement | go-webauthn | 5 à 8 modules de plus, dont du code d'attestation inutilisé | revue S1 avant ajout ; versions exactes ; `govulncheck` ; mise à jour mensuelle |
| R9 | Moyenne, confidentialité | AAGUID, §6.6 S84 | le serveur voit en direct quel gestionnaire la personne utilise | jamais gardé ni journalisé ; test « le serveur ne voit rien » qui cherche l'AAGUID du faux authentificateur dans le disque et les sorties |
| R10 | Moyenne, perte | export ou changement de gestionnaire (échange de passkeys CXP) | le secret PRF peut ne pas suivre la passkey : l'enveloppe ne s'ouvre plus | repli par la clé (§5.5) ; puis `passkeys/envelope` refait l'enveloppe avec la nouvelle sortie |
| R11 | Moyenne, exactitude | inscription interrompue, §3.1 | passkey orpheline dans le gestionnaire | `signalUnknownCredential` ; texte ; l'étape reste valable 5 min pour réessayer `signup/finish` avec le même `credential` |
| R12 | Faible, confidentialité | `user.name`, Q6 | le pseudo est gardé par Apple, Google ou le gestionnaire | choix de l'exploitant (Q6) ; « Compte Shhgone » fixe reste possible (mais plusieurs comptes deviennent indiscernables dans la feuille) |
| R13 | Faible, sécurité | appareil sans PRF, §5.5 | `K_compte` gardée sur l'appareil, protégée seulement par son verrouillage | dit à l'écran ; « Se déconnecter » l'efface ; CSP et Trusted Types existants |
| R14 | Faible, essais | e2e WebKit | aucun authentificateur virtuel dans WebKit | Chromium (CDP `WebAuthn.addVirtualAuthenticator`, `hasPrf`) en CI ; passage manuel sur iPhone et Mac (ouverture faite sans lui, risque assumé le 24 novembre ; captures gardées hors du dépôt) |
| R15 | Faible, inutile retiré | §37.6 | rotation de `K_compte`, plusieurs clés de récupération | non repris (§5.6) |
| R16 | Faible, sécurité | `signin/begin` sans preuve | création massive de défis | borne de 20 000 défis, 60 par minute par connexion |
| R17 | Faible, abus (usurpation) | pseudo, `p_canon` calculé par l'appareil | le serveur ne voit que `p_canon` (forme canonique tirée par le client) et son empreinte : un **client modifié** peut envoyer un `p_canon` qui ne correspond pas au pseudo affiché, donc enregistrer un pseudo qui **ressemble** à celui d'un autre (lettres semblables d'autres écritures, espaces invisibles) ; le pseudo affiché est chiffré, le serveur ne peut pas le contrôler | **Corrigé le 5 décembre pour le compte (§22, audit R2)** : le pseudo n'admet que l'ASCII (D42-47) et le serveur, qui reçoit déjà le pseudo en minuscules (D42-61), recalcule `p_canon` et refuse tout écart (400). **Reste une limite** dans un salon, où le pseudo circule chiffré : un client modifié peut y afficher un autre pseudo ; le code de vérification du salon (empreinte de la clé, salon v3 §9 point 4) reste la seule preuve d'identité ; le dire dans l'aide du salon |

## 14. Tests (bloquants)

- **Vecteurs** `engine/vectors/compte-v3.json` (moteur Rust natif, WebAssembly, Go pour ce qui le concerne) : `constants` (`E_prf`, `sel_prf`, libellés) ; `enveloppe_prf` (`P`, `h`, `cred_id`, nonce → `Env`) ; `cle_recup` (`R` → `R_texte` ; ≥ 30 saisies : minuscules, espaces, tirets, `I`/`L`/`O`, longueur fausse, contrôle faux, bits de bourrage non nuls, caractère hors alphabet) ; `recup` (`R` → `A_r`, `v_r`, `KEK_r`, `Env_r`) ; `cles` (`K_compte` → `K_prive`, `K_profil`, `K_etiquette`) ; `coffre_profil` avec la nouvelle clé ; `pseudo` repris de `compte.json`. Go rejoue `recup.v_r` et les longueurs. `compte.json` gelé puis retiré avec le code e-mail.
- **Serveur** : `TestSchemaComptes` v3 exact (aucune colonne d'adresse, de mot de passe, de TOTP, de séquestre, d'AAGUID, de compteur) ; cérémonies avec un authentificateur logiciel de test (ES256, EdDSA, RS256), défi rejoué, défi échu, mauvaise origine, mauvais `rp.id`, `UV` absent, `BE` changé, `userHandle` d'un autre compte, onzième passkey, retrait de la dernière, `recup` faux, quotas ; `TestNoOutgoingHTTP` **sans exception** (le paquet `courriel` n'existe plus) ; `allowedMaps` à jour ; `TestAucunSequestre` : aucune route ne rend de quoi ouvrir un coffre.
- **Site** : `web/src/account` (enveloppes, repli sans PRF, deuxième geste, clé locale, saisie de la clé) ; `source-rules.test.ts` : `navigator.credentials` n'apparaît que dans `web/src/account/webauthn.ts` ; aucun `fetch` entre le gestionnaire du clic et `create`/`get`.
- **« Le serveur ne voit rien »** (`web/e2e/compte-sees-nothing.test.ts`, étendu ; `web/ui-e2e/compte.spec.ts` par l'interface réelle, Chromium avec authentificateur virtuel PRF **et** un second sans PRF) : création, connexion, nouvel appareil par la clé, ajout et retrait de passkey, salon créé, suppression. Repères cherchés dans `comptes.db`, son WAL, `shares.db`, le dossier de données, stdout, stderr et toutes les réponses : sortie PRF (lue dans la page par un crochet de test), `K_compte`, `R` sous toutes ses formes (octets, texte, groupé, minuscules), `A_r` (permis dans la seule requête `recovery`, jamais sur disque), pseudo affiché, photo, libellés de passkey et d'appareil, AAGUID du faux authentificateur, jeton de session ; aucune requête vers les partages ou le salon (sauf `POST /api/rooms`) avec `X-Shh-Session` ; le pseudo affiché n'apparaît dans **aucune** requête (seul `p_canon` part) ; dates multiples de 86 400 ; après suppression : ni `h`, ni `cred_id`, ni clé publique dans les fichiers.
- **Manuel** (**le compte et le salon sont ouverts au public dès le premier déploiement sans ce passage, risque assumé, décision du 24 novembre** ; à faire quand même, captures gardées hors du dépôt) : iPhone (iOS 18.4+) avec iCloud, en local et par QR depuis un PC ; Android avec le Gestionnaire Google ; Windows 11 à jour avec Windows Hello ; Firefox ; une clé physique ; 1Password ou Bitwarden ; un appareil sans PRF (repli).

## 15. Migration et plan de travail

**Migration : aucune.** Le service n'a jamais été ouvert (`deploy.sh` refusait d'installer sans fournisseur d'e-mails) : aucun compte n'existe. Le schéma 3 remplace le schéma 2 ; au démarrage, une base `comptes.db` de schéma 2 **non vide** fait refuser le démarrage avec un message (jamais d'effacement silencieux) ; vide, elle est recréée. Le code du compte par e-mail est retiré, pas gardé « au cas où » (simplicité).

| Lot | Sous-projet | Contenu | Estimation |
|---|---|---|---|
| P1 | Moteur Rust + vecteurs | `compte.rs` : clé de récupération (codage, contrôle, saisie), HKDF des nouvelles clés, `sel_prf` ; retrait de `normaliser`, `sel`, `deriver`, `mot_de_passe_valide`, `cle_profil` (s_profil) ; WebAssembly ; `compte-v3.json` ; README des vecteurs | 1,5 jour |
| S1 | Serveur : revue go-webauthn | `go mod graph`, licences, avis, décision ; épinglage | 0,5 jour |
| S2 | Serveur : compte | schéma 3, `passkeys`, routes §6.4, défis en mémoire, quotas §7.2, bannis par `h`, retrait de `courriel`, `totp`, `oubli`, `adresse`, `jetables`, `sequestre`, relais SMTP de `deploy/` ; tableau de bord (recherche par adresse retirée) ; `Permissions-Policy` ; AASA et `assetlinks.json` conditionnels | 4 jours |
| W1 | Site | `webauthn.ts`, `recup.ts`, écrans §3 (inscription, connexion, clé, vérification, passkeys, récupération, suppression), repli sans PRF, textes FR et EN, textes publics (§8 dernière ligne, page Sécurité « Ce que le compte ne protège pas » : la clé de récupération est la clé du compte) ; retrait des écrans e-mail, mot de passe, TOTP | 4 jours |
| W2 | Démo | faux serveur passkey simulée (§11) | 1 jour |
| T1 | Tests de bout en bout | « le serveur ne voit rien » étendu, parcours par l'interface avec authentificateurs virtuels, passage manuel sur appareils (§14) | 2 jours |
| D1 | Documents | liste d'ouverture (D1 caduque, juriste mis à jour ; tenue hors du dépôt depuis le 24 novembre), §37 de la spécification (renvoi), conception du compte (en-tête « remplacée pour l'identité »), `deploy/README.md` (plus de SMTP) | 0,5 jour |
| | **Total** | | **≈ 13,5 jours** |

Ordre : P1 → S1 → S2 → W1 → W2 → T1 → D1, chaque lot avec ses tests au vert avant le push sur `main`.

## 16. Questions tranchées (recommandations retenues ; Q7 : `shhgone.com`)

1. **Q1 — Clé de récupération obligatoire à la création**, vérifiée par un groupe tiré au hasard. Facultative, la création tomberait à 4 actions, mais toute passkey perdue (ou un gestionnaire sans PRF sur un nouvel appareil) ferait perdre le compte. **Recommandé : obligatoire.**
2. **Q2 — Format de la clé** : 27 caractères (128 bits, base32 de Crockford avec contrôle) ou 12 mots. **Recommandé : 27 caractères** (aucune liste de mots ni dépendance, identique dans toutes les langues).
3. **Q3 — Séquestre du profil supprimé**, profil chiffré par `K_compte` : le serveur ne peut plus lire pseudo, photo, réglages ; l'exception aux règles du projet du 14 novembre est retirée. **Recommandé : oui.**
4. **Q4 — Double authentification TOTP retirée** (la passkey vérifiée est déjà à deux facteurs). **Recommandé : oui.**
5. **Q5 — Bannissement par compte seulement**, freins : palier neuf de 7 jours, preuve de travail croissante, 3 comptes par jour et par connexion (10 depuis le 7 décembre), 500 par jour en tout. **Recommandé : accepter, et observer** ; allonger le palier neuf (14 jours) seulement si des abus apparaissent. Q5 bis : pas de « libérer un pseudo » au tableau de bord en V1 (recommandé).
6. **Q6 — Nom de la passkey dans le gestionnaire** (`user.name`) : le pseudo (lisible, plusieurs comptes distincts, mais connu d'Apple ou Google) ou « Compte Shhgone » fixe. **Recommandé : le pseudo.**
7. **Q7 — Domaine définitif (RP ID)** avant l'ouverture, avec R24 (Shhgone ou Shhdrop). **Recommandé : trancher maintenant** ; ensuite il ne change plus.
8. **Q8 — Démo** : passkey simulée. **Recommandé : oui** (aucune passkey de démo laissée dans le gestionnaire des visiteurs).
9. **Q9 — Appareils sans PRF acceptés** (clé de récupération une fois par appareil, puis clé gardée sur l'appareil, protégée par son verrouillage). **Recommandé : oui** ; les refuser exclurait Windows non mis à jour et certains gestionnaires.
10. **Q10 — Après usage de la clé de récupération** : nouvelle clé proposée (bandeau jusqu'à ce que ce soit fait) ou imposée tout de suite. **Recommandé : proposée** ; l'imposer ajoute une étape à un moment stressant, pour un risque (clé vue en la tapant) que la personne peut juger elle-même. À l'inverse, si la sécurité prime sans réserve : imposée.
11. **Q11 — « Rester connecté »** : gardé tel que codé (décoché, 30 jours sans usage, 90 au plus), alors que se reconnecter ne coûte plus qu'un geste. **Recommandé : gardé** (rien à recoder, utile sur ordinateur).

## 17. Corrections après relecture de l'implémentation du moteur

- Alphabet du caractère de contrôle : 37 symboles de Crockford (le texte d'origine en listait 41).
- « Aucune sortie » : faux, reCAPTCHA et le paiement sortent encore ; seule la sortie SMTP disparaît. reCAPTCHA retiré (jamais codé côté serveur) ; seul le paiement sort.
- `rp.id` : il découle de `SHH_ORIGIN`. Quand les comptes sont activés, `deploy.sh` refuse tout `SHH_ORIGIN` autre que `https://shhgone.com`, et le démarrage refuse une ancienne variable `SHH_SMTP_*` ou `SHH_MAIL_FROM` au lieu de l'ignorer. Les tests du compte tournent sur `localhost` (les navigateurs refusent une adresse IP comme `rp.id`).
- **Enveloppes multiples** : une seule colonne `passkeys.env` ne suffit pas. Une même passkey synchronisée peut donner des sorties PRF différentes selon le gestionnaire ou l'appareil (R6, R10), et la dernière enveloppe posée écraserait celle d'un autre appareil. La colonne est remplacée par la table `enveloppes` (§6.3), avec 4 enveloppes au plus par passkey, sans date ni ordre d'usage. `signin/finish` et `reauth/finish` rendent la liste `enveloppes`, que l'appareil essaie une à une. `passkeys/envelope` n'ajoute que pour la passkey qui a signé l'assertion de **cette** session : le lien est gardé en mémoire avec la session, jamais pris dans le corps, pour qu'une session ne pose rien sur une autre passkey. Une enveloppe fait exactement 60 octets, la cinquième renvoie 409 et un doublon est sans effet. Aucune route ne retire d'enveloppe. Le lien entre session et passkey est perdu au redémarrage du serveur : `sans_passkey` (403), puis `reauth`.
- **Étape d'inscription de 15 min** (après le lot W) : l'étape d'inscription couvre aussi le temps de noter puis de vérifier la clé de récupération, entre la feuille de passkey et `signup/finish`. À 5 min, une personne lente obtenait `not_found` et sa passkey restait orpheline dans le gestionnaire. Les étapes de connexion, de réauthentification et d'ajout de passkey restent à 5 min ; le pseudo reste réservé 15 min au plus (borne : 20 000 étapes vivantes).

## 18. Comptes sur mesure : retirés (décision du propriétaire, 26 novembre)

Ajoutés le 25 novembre (limites posées par l'exploitant au tableau de bord, recherche d'un compte par son pseudo exact, salons jusqu'à 50 personnes et 30 jours, nom ou note gardé en clair dans `comptes.db`), **retirés le 26 novembre** : ils créaient des cas d'exception pour tous (index de 32 octets par trame au lieu de 24, 50 sièges, durées de 72 à 720 h, appels plafonnés à 24 h 15 par jeton, `CHECK` de `max_members` à 50). Tout revient aux paliers neuf et confirmé (§11 de la conception du compte) : 10 places et 24 h au plus pour tout salon.

- **Gardé** : le nom que l'exploitant donne à un **accès offert** Pro (`noms_offerts`, `internal/nom`, conception du paiement).
- **Migrations vers l'avant** (bases de préproduction) : `comptes.db` 5 → 6, table `sur_mesure` réécrite de zéros, supprimée, WAL vidé (`compte.retirerSurMesure`, test `TestMigrationSansSurMesure`) ; `shares.db` 4 → 5, table `salons` reconstruite avec `CHECK(max_members BETWEEN 2 AND 10)` : un salon d'un compte sur mesure encore vivant est **gardé** (lien et mot de passe valables), ramené à 10 places et à 24 h au plus à partir de la migration ; s'il avait plus de 10 personnes, son état rangé ne se reprend pas et les membres rentrent par « rejoindre », 10 au plus (`store.migrerPlaces`, test `TestMigreV4VersV5`).
- **Plus de recherche par pseudo** : le tableau de bord ne retrouve plus aucun compte ; le serveur ne canonise plus de pseudo tapé par l'exploitant.

## 19. Sur ordinateur, la passkey sur le téléphone (décision du 25 novembre)

> **Modifié le 2 décembre (D42-59, décision du propriétaire)** : la passkey est **toujours** créée sur le téléphone. Sur ordinateur, plus de repli « Créer avec cet ordinateur » ni « Ajouter une passkey sur cet ordinateur » ; création, ajout (« Ajouter mon téléphone ») et passkey créée après une récupération passent par le QR (`cross-platform`, `hints: ["hybrid"]`), avec la consigne « Scannez le code avec l'appareil photo de votre téléphone » et l'explication du Bluetooth. À la connexion, « Utiliser une passkey de cet ordinateur » reste en second pour les passkeys d'ordinateur déjà existantes. Ce qui suit décrit l'état du 25 novembre.

**Décision du propriétaire** : « Si le QR facilite, fais-le ; si ça facilite la création sur PC, on peut passer que par ça. » Un compte créé sur PC avec Windows Hello reste sur ce PC ; le but est que le compte vive sur le téléphone et serve aussi sur l'ordinateur.

- **Téléphone ou ordinateur** (`estMobile`, `web/src/account/device.ts`) : `navigator.userAgentData.mobile === true`, sinon pointeur principal grossier (`matchMedia("(pointer: coarse)")`). Aucun reniflage de l'agent. Dans le doute : ordinateur (le repli reste offert et la feuille du navigateur garde ses choix).
- **Création sur ordinateur** : bouton « Créer avec mon téléphone », précédé de l'explication (« Votre navigateur va afficher un QR code. Scannez-le avec l'appareil photo de votre téléphone. La passkey reste sur le téléphone et marche ensuite sur le téléphone et sur cet ordinateur (par QR). »). Options : `hints: ["hybrid"]` (WebAuthn niveau 3) et `authenticatorSelection.authenticatorAttachment: "cross-platform"`, que la norme recommande avec cet indice pour les navigateurs qui ignorent les indices. Repli discret « Garder le compte sur cet ordinateur » : options d'avant, plus `hints: ["client-device"]`, **sans** imposer `platform` (un ordinateur sans passkey de plateforme, Firefox sous Linux par exemple, garde ses autres choix).
- **Connexion sur ordinateur** : « Se connecter avec mon téléphone » (`hints: ["hybrid"]`), puis « Utiliser une passkey de cet ordinateur » (`hints: ["client-device"]`). Téléphone et tablette : rien ne change (aucun indice).
- **Ajouter mon téléphone** : proposé à la fin de la création si la passkey est restée sur l'ordinateur (d'après `PublicKeyCredential.authenticatorAttachment`, lu sur l'appareil et jamais envoyé ; à défaut, d'après le parcours choisi), et dans Paramètres → Passkeys sur ordinateur. C'est l'**ajout de passkey standard** de §3.5 (même route, même `excludeCredentials`, même enveloppe), avec `hints: ["hybrid"]` : aucun protocole de transfert de clé. La session neuve est récente 5 min ; au-delà, l'offre reste dans les paramètres (confirmation par passkey d'abord).
- **Rien ne change pour le serveur** : il ne reçoit ni l'indice ni l'attachement (la réponse reste en liste blanche, §9), et go-webauthn ne vérifie pas l'attachement. Les apps (D42-20) n'ont pas ce choix à faire : elles sont déjà sur le téléphone.

**Quand PRF ne revient pas par le QR** (selon le navigateur de l'ordinateur et le gestionnaire du téléphone, §4) : le chemin de §5.5 s'applique tel quel.
- À la création : la passkey du téléphone n'a pas d'enveloppe ; l'ordinateur garde `K_compte` (clé locale non extractible). L'écran le dit : « Votre téléphone n'a pas transmis de quoi ouvrir vos données. Sur cet ordinateur, elles s'ouvrent grâce à une clé gardée ici. Sur le téléphone, votre clé de récupération sera demandée une fois. » Sur le téléphone, la première connexion demande la clé de récupération une fois ; si le téléphone rend PRF en local, l'enveloppe est alors posée (réparation de §5.3), sinon il garde la clé localement.
- À l'ajout du téléphone : la passkey est ajoutée sans enveloppe (« Votre téléphone n'a pas transmis de quoi ouvrir vos données. Sur le téléphone, votre clé de récupération sera demandée une fois, puis il s'en souviendra. »).
- Sortie PRF différente entre QR et usage local (iCloud, R6) : l'enveloppe posée par le QR ne s'ouvre pas sur le téléphone ; même repli, puis une deuxième enveloppe (4 au plus par passkey, §17).
- Deuxième geste (`prf.enabled` sans sortie, §3.1 2 bis) : il garde l'indice `hybrid`, la passkey étant sur le téléphone (un second QR).

**Signalements.**
- *Moyen, simplicité d'usage* : sur un Mac avec trousseau iCloud ou un PC avec le gestionnaire de Google, la passkey du téléphone est souvent **déjà** sur l'ordinateur (synchronisée) ; le QR proposé d'abord ajoute un pas inutile. **Corrigé le 26 novembre (§21.2)** : le chemin qui a marché est retenu sur l'appareil et proposé d'abord.
- *Faible, compatibilité* : `hints` est récent (Chrome et Edge le lisent ; Safari et Firefox peuvent l'ignorer). Sans lui, `cross-platform` à la création suffit le plus souvent à ouvrir le parcours « téléphone ou clé de sécurité » ; à la connexion, la feuille habituelle s'affiche (le QR y reste proposé). Test manuel bloquant (§14) sur Windows (Chrome, Edge, Firefox) et macOS (Safari, Chrome) avec un iPhone et un Android.
- *Faible, exactitude* : le parcours « téléphone » accepte aussi une clé de sécurité (même attachement) ; c'est voulu, elle marche comme avant.

**Autres demandes du même jour (écrans du compte).**
- *Téléphone, pages en panneaux* (`Cadre.svelte`) : le formulaire d'abord, centré dans la hauteur de l'écran sous l'en-tête, bouton principal visible dès l'arrivée (390 × 844 et 360 × 740) ; la scène passe dessous, réduite aux trois points forts ; le surtitre, la promesse et le sous-titre de l'inscription, qui redisaient ces points, ne sont pas montrés sur téléphone.
- *Clé de récupération* (§3.1, écran 3 ; aussi pour une nouvelle clé, §3.5) : « Je l'ai notée » reste grisé (`aria-disabled`, focalisable) tant que ni « Copier » ni « Télécharger » n'a servi ; cliqué quand même, « Copiez ou téléchargez d'abord votre clé : sans elle, le compte peut être perdu. » (`role=status`) et le focus va sur « Copier ». **Signalement (faible, simplicité)** : qui recopie la clé à la main doit quand même cliquer « Copier » (un clic de plus) ; « Revoir la clé » ne fait pas perdre l'état.

## 20. Page Compte réunie, historique des liens retiré (décision du propriétaire, 25 novembre ; D42-27)

Remplace, pour le site, les écrans de la conception compte §21.15.1 (accueil connecté), §21.15.3 (Profil) et §21.15.4 (Paramètres), et §21.7 (listes du coffre privé).

- **Une page `/account`** (titre « Compte » ; `web/src/routes/compte/Compte.svelte`) ; `/account/profile` y mène (adresse remplacée). Sections, dans l'ordre : **Profil** (photo, pseudo et « Enregistrer », carte « Votre compte » : « Membre depuis » (date de création, `cree_jour`, qui sert aussi à la fenêtre de correction du pseudo), palier, abonnement et « Voir les offres », bannissement ; note de confidentialité), **Passkeys**, **Clé de récupération**, **Appareils**, **Confidentialité** (« Proposer mon pseudo et ma photo dans les salons », « Historique des téléchargements sur cet appareil », « Rester connecté sur cet appareil »), **Vos données** (13 mois sans connexion ; « Effacer les données de cet appareil »), puis **« Se déconnecter »** (seul endroit du site) et « Supprimer le compte ». Plus de section « Abonnement » à part (dite dans la carte), plus de bouton « Paramètres » ni de lien « Voir et modifier le profil ».
- **Carte « Votre compte »** : chargement (squelette), état, ou **erreur dans la carte avec « Réessayer »** ; une requête `GET /api/account` sans réponse échoue au bout de 15 s. Avant, l'erreur partait dans un bandeau en haut de page et la carte restait en squelette (« comme en chargement »). Le bannissement montre aussi son identifiant (`{id}`, oublié jusque-là).
- **Retirés** : accueil connecté (liste salons, reçus, envois ; bouton flottant « Nouveau » et sa feuille), « Garder les liens que j'ouvre » (`garder_recus` ignoré à la lecture, plus écrit), synchronisation des listes (`account/sync.ts`), destruction des partages connus à la suppression du compte, « Exporter mes données ». Les quatre listes du coffre privé restent dans son format, vides ; un coffre qui en porte encore est vidé à l'ouverture de session.
- *(Amendé par D42-33, 28 novembre : plus de page ni d'onglet « Téléchargements », plus de réglage « Historique des téléchargements » ; « Mes partages » et « Mes salons » dans la ligne du haut, le menu ☰ et la barre du bas.)*
- **Navigation** : en-tête (ordinateur) « Mon compte » → `/account`, plus d'« Accueil » ni de « Mes partages » ; menu du téléphone : plus de « Nouveau partage » ni d'« Accueil », une seule entrée de compte « Mon compte » ; barre d'onglets (connecté seulement) : « Nouveau » (page d'envoi : c'est le bouton « Nouveau partage » du bas), « Fichiers » (Téléchargements), « Compte ».
- **« Se déconnecter »** : retiré aussi de l'état « déjà connecté » de la page de connexion (`Connexion.svelte`) ; il ne reste que sur la page Compte.

## 21. Anti-robot partout, chemin de passkey retenu sur ordinateur (décision du propriétaire, 26 novembre ; spec D42-29)

### 21.1 Anti-robot ALTCHA sur les points d'entrée du compte

- **Où** : `signup/begin` (inchangé : avant le geste), `signin/finish` (nouveau : après le geste) et `recovery` (nouveau). Mêmes champs, même vérification que `POST /api/shares` (`antiRobot`, spec §22 D4) : défi signé, usage unique, lié au bloc d'adresses en mémoire, 2 min, 3 s au moins après l'affichage, champ piège ; toute preuve absente, fausse, réutilisée, échue, d'une autre connexion ou trop rapide rend la même réponse 400 `bad_request` (aucun oracle). Les limites de §7.2 restent.
- **Pourquoi `signin/finish` et pas `signin/begin`** : la cérémonie est chargée avant le clic (Safari) ; une preuve à `signin/begin` obligerait à attendre 3 s et le calcul avant de pouvoir cliquer, ou à cliquer deux fois. Jointe à `signin/finish`, elle est calculée pendant que la personne regarde l'écran et répond à la feuille de passkey ; le serveur ne fait aucun travail coûteux (base, session) sans elle. `signin/begin` reste sans preuve (60 par minute, défis vivants bornés, §6.2) : **signalé (faible, charge)**, un robot peut encore créer des défis en mémoire dans ces limites.
- **Vérifiée avant l'étape** : une preuve refusée ne consomme ni l'étape de connexion ni un échec de connexion, ni un essai de clé de récupération ; l'appareil peut renvoyer la même assertion avec une nouvelle preuve, sans nouveau geste.
- **Adaptatif** : `recup` avec une clé inconnue double la difficulté de la connexion pour l'heure qui suit (même compteur que les créations, spec §22 D4). Une connexion réussie ne la change pas.
- **Site** (`web/src/routes/compte/preuve.ts`) : défi lu et résolu dans le Worker vérifié dès l'ouverture des écrans d'inscription, de connexion et de récupération ; renouvelé sans bruit avant son échéance (toutes les 30 s, s'il lui reste moins de 45 s). `seConnecter` reçoit une **fonction** qui rend la preuve et ne l'appelle qu'après `navigator.credentials.get` ; `ouvrirAvecCle` l'appelle après le contrôle local de la clé (une clé mal recopiée ne consomme pas de défi). Règle de source (`source-rules.test.ts`) : rien de la preuve avant la cérémonie, ni dans `account/session.svelte.ts`, ni dans le geste de `Connexion.svelte`.
- **Textes** : rien de visible quand le calcul est fini à temps. Sinon : à la connexion et à la récupération, le bouton dit « Vérification en cours… » (annoncé par une région `role=status`) le temps que la preuve finisse, après la cérémonie ; à l'inscription, un clic avant la fin ne lance **pas** la feuille (Safari la refuserait après une attente), le bouton dit « Vérification en cours… », puis « Vérification terminée. Appuyez de nouveau sur le bouton. » est annoncé. Calcul impossible sur l'appareil : « La vérification anti-robot n'a pas pu se faire sur cet appareil. … ».
- **Évalués, sans preuve** : `username/check` pendant l'inscription (l'étape vient déjà d'une preuve, 300 par heure et par étape depuis le 22 décembre 2026, 30 avant) ; `username/available` des invités d'un salon (vérifié pendant la frappe : une preuve par frappe serait visible ; 30 par heure par connexion) : **signalé (faible, confidentialité)**, il permet de savoir si un pseudo est pris, ce que montre déjà sa présence dans un salon ; correction possible : une preuve par saisie validée plutôt que par frappe. Les routes avec session (`reauth`, `passkeys/*`) n'en ont pas besoin.
- **Démo** : son faux serveur exige les champs, la preuve est factice (aucun Worker livré).

### 21.2 Chemin de passkey retenu sur ordinateur (§19)

> **Retiré le 24 décembre (D42-148)** : plus aucun chemin n'est retenu (`parcoursRetenu` et l'enregistrement « parcours » retirés ; un ancien enregistrement est effacé au chargement). Depuis D42-59, plus aucun écran ne le lisait.
>
> **Depuis D42-59 (2 décembre)** : le chemin retenu ne sert plus qu'à la **connexion** ; l'inscription l'ignore (toujours le téléphone). Un « local » déjà enregistré se lit toujours (passkey d'ordinateur existante proposée d'abord) ; le format de l'enregistrement ne change pas.

- Sur ordinateur seulement, après une cérémonie **réussie** (compte créé ; connexion par passkey), l'appareil retient le chemin qui a marché : « local » si le navigateur dit que la passkey était de plateforme (`authenticatorAttachment: "platform"`, passkey synchronisée sur ce Mac ou ce Chrome, même demandée « par le téléphone »), « hybride » si elle était sur un autre appareil, sinon le chemin demandé. La fois suivante, à la connexion comme à la création, ce chemin est le bouton principal ; l'autre reste en second (le QR n'est expliqué que si le téléphone est proposé d'abord).
- **Rangé dans la base `shhdrop-compte`** (`persist.ts`, enregistrement « parcours », chiffré comme les autres par la clé non extractible) plutôt que dans un nouveau stockage : `source-rules.test.ts` interdit `localStorage` et toute autre base au compte. Un mot (« hybride » ou « local »), jamais envoyé ; écrit même sans « Rester connecté » ; **effacé par « Se déconnecter »** (la base entière part, comme le veut la règle de `docs/regles-projet.md`). Téléphone et tablette : rien n'est écrit.
- **Signalé (moyen, règle du dépôt)** : `docs/regles-projet.md` dit que la base `shhdrop-compte` garde « la session si “Rester connecté”, la clé locale si la passkey n'ouvre pas les données » ; ce troisième enregistrement l'étend. À valider par le propriétaire, et la phrase de `docs/regles-projet.md` à compléter (« … et le chemin de passkey retenu sur ordinateur »).
- **Signalé (faible, confidentialité)** : la base existe alors sur l'appareil même sans « Rester connecté » ; qui a accès à la session du navigateur voit qu'un compte Shhgone a servi ici (pas lequel). « Se déconnecter » l'efface.

## 22. Pseudo canonique recalculé par le serveur (audit R2, 5 décembre 2026)

Décision du propriétaire du 5 décembre, sur l'audit `docs/suivi/2026-12-05-audit-limites-serveur.md` (R2, premier volet).

- **Avant** : le serveur recevait `p_canon` tiré par l'appareil et ne le comparait pas au pseudo ; un client modifié pouvait inscrire le pseudo affiché « admin » sous un `p_canon` libre sans rapport, et passer ainsi les réservés, les interdits et l'unicité (§21.5 de la conception du compte par e-mail, R17).
- **Ce que reçoit le serveur** (inchangé) : à `signup/finish`, `username/check`, `username` et `username/available`, `p_canon` et le pseudo affiché **en minuscules** (champ `pseudo`, depuis D42-61, pour l'empreinte `p_exact` des bannis ; la casse affichée reste sur l'appareil). Rien de plus n'est envoyé ni gardé : au repos, toujours `p_empreinte` et `p_exact` seulement.
- **Calcul** (`server/internal/compte/pseudo.go`, `CanonPseudo`) : le pseudo n'admet que A-Z, a-z, 0-9, « - » et « _ » (D42-47, `PseudoExactForme`) ; pour ces caractères, `pseudo_canon` du moteur (`engine/core/src/texte.rs` : NFKC, minuscules, squelette UTS #39, « i » → « l », lettres et chiffres seulement) se réduit à : minuscules ; « - » et « _ » retirés ; « 0 » → « o » ; « 1 » et « i » → « l » ; « m » → « rn ». Ce sont les seuls caractères ASCII de cette plage dans la table des sosies d'UTS #39 de `unicode-security` (= 0.1.3, épinglée dans le moteur). Aucune bibliothèque Unicode côté Go.
- **Contrôle** (`CanonCorrespond`) : `p_canon` doit être exactement ce calcul, sinon **400 `bad_request`**, avant tout compteur (la requête n'est pas comptée) et sans rien changer. Appelé par `PseudoVerifierEtape`, `PseudoVerifier`, `PseudoVerifierInvite`, `pseudoLibre`, `ChangerPseudo`, `InscriptionFin` et `creerCompteTx`.
- **Preuve** (vecteurs communs, décision du 10 novembre) : `compte/pseudo_canon_test.go` (`TestCanonPseudoVecteurs`) rejoue tous les vecteurs pseudo de `engine/vectors/compte-v3.json` (y compris `constants.reserves`) et de `engine/vectors/salon-v4.json` : même canon que le moteur pour chaque pseudo accepté, et aucune entrée refusée par le moteur n'a la forme acceptée par le serveur. Tests HTTP : `api/compte_test.go` (`TestPseudoCanonRecalculeHTTP`), `api/passkey_test.go` (`TestInscriptionFinRefus`).
- **Apps (D42-20)** : elles envoient le `p_canon` du moteur Rust commun et le pseudo en minuscules, comme le site ; tout autre canon est refusé.
- **Signalés** : (a) faible : 5 mots réservés accentués (« modérateur », « modération », « équipe », « système », « sécurité ») ont un canon non ASCII qu'aucun pseudo permis ne peut avoir : sans effet, leurs formes sans accent étant aussi réservées ; à retirer du moteur et des vecteurs pour simplifier ; (b) faible, documentation : §14 dit encore que « le pseudo affiché n'apparaît dans aucune requête » ; c'est vrai de la casse affichée, pas du pseudo en minuscules (D42-61) ; (c) le second volet de R2 (pseudo attesté dans les salons) reste à trancher.

## 23. Campagne d'essais (6 décembre)

Décisions du propriétaire du 6 décembre (campagne d'essais) et constats `docs/suivi/campagne-essais/compte.md` appliqués.

- **Coffre plus ancien (n° 12 ; COMPTE-1 et 2)** : l'appareil retient le plus grand `gen` authentifié de chaque coffre (coffre déchiffré, ou écriture acceptée) **dès qu'il le voit**, avant toute fusion (`creerCoffre({ surGen })`, `account/vaults.ts` ; `retenirGen`, `account/session.svelte.ts`, écritures en file). Une session gardée relue au démarrage compare le `gen` servi au plus grand de son `gen` gardé et des `gen` vus (D42-43) : avant, une écriture faite pendant la session puis l'ancien coffre servi au rechargement passaient, et la fusion effaçait des salons. Un `gen` annoncé mais illisible (non authentifié) n'est jamais retenu : le serveur ne peut pas bloquer l'appareil en inventant un grand nombre. Refus : erreur dédiée `coffre_recule` (texte `account.err.recule`), rien n'est ouvert, écrit ni effacé ; bandeau sur la page du compte (connexion ou paramètres) avec la seule sortie, « Se déconnecter » (confirmé), qui efface aussi les `gen` vus ; bandeau court sur les autres pages, vers la page du compte. Recharger la page réessaie (le bon coffre revenu, la session rouvre).
- **« Se déconnecter » confirmé partout (COMPTE-15)** : aussi sur la page Compte, même boîte que la barre du bas et le menu du haut.
- **Page Compte revue (point D, 9 décembre)** : « Se déconnecter » n'est plus sur la page ; il reste dans la barre du bas (téléphone) et le menu du pseudo (ordinateur), et, depuis la page Compte, mène à la page de connexion comme le bouton de la page le faisait. La phrase « Se déconnecter efface cette clé… » qui l'accompagnait (clé locale, §5.5) est retirée : la confirmation dit déjà qu'il faudra « votre clé de récupération si la passkey n'y ouvre pas vos données », et « Passkeys » dit toujours que les données s'ouvrent grâce à une clé gardée ici. « Supprimer le compte » n'est plus que dans « Vos données », en dernier. En-tête : photo à gauche, pseudo et crayon à sa droite sur une ligne (64 px sur téléphone). Une ligne par réglage dans des groupes (libellé à gauche, valeur ou action à droite) ; limites de l'offre en lignes au lieu de pastilles ; notes en petit (`.info-note`) ; l'explication de la clé de récupération repliée (« À quoi sert-elle ? »).
- **Pseudo (n° 13 ; COMPTE-5)** : choisi à l'inscription, puis tout changement compte, dès le premier jour (décision du propriétaire, 26 décembre 2026, D42-179 : les corrections libres des premières 24 à 48 h sont retirées, elles permettaient à un compte de réserver des milliers de pseudos pendant 30 jours ; changer seulement les majuscules ou les séparateurs ne compte pas) : **3 changements sur 12 mois glissants** (`compte.PseudoChangementsAn`), à la place d'un tous les 123 jours (`PseudoEcart`, retiré). Schéma 10 de `comptes.db` : colonnes `pseudo_jour2` et `pseudo_jour3` (jours des changements précédents, 0 = aucun ; jours seulement), ajoutées en place (0 pour les comptes existants). Refus : `limit` avec l'attente jusqu'au jour où le plus ancien des trois a un an (29 février → 1er mars). Textes `account.pseudo.rule.info` et `account.profile.limit` alignés. Tests `compte.TestPseudoTroisParAnDesLInscription`, `TestPseudoAttente` ; `web/e2e/compte-sees-nothing.test.ts` contrôle les deux colonnes (jours).
- **Déjà connecté (n° 15 ; COMPTE-6)** : `/account/sign-up` et `/account/recovery` avec un compte ouvert sur l'appareil n'affichent plus le formulaire : « Vous êtes connecté en {pseudo}. Se déconnecter pour créer un autre compte ? » (ou « pour ouvrir un autre compte avec sa clé de récupération ? »), « Se déconnecter » (confirmé) et « Revenir à mon compte » (`routes/compte/DejaConnecte.svelte`). Le compte ouvert n'est plus jamais remplacé en silence, et aucune session orpheline ne reste au serveur (la déconnexion révoque la session).
- **Session fermée par le serveur (COMPTE-7, 22)** : un 401 (« Déconnecter tous les autres appareils », échéance, compte banni) oublie la session comme avant, et le dit : « Cette session a été fermée (depuis un autre appareil, ou elle a expiré). Reconnectez-vous. » sur la page de connexion, et en bandeau sur les autres pages de la visite (`account.sessionFermee`, en mémoire seulement ; le serveur ne dit pas pourquoi : un compte banni n'est pas distingué). « Déconnecter tous les autres appareils » demande une confirmation légère. L'aide de `shhdrop admin` cite les variables exigées par `bannir` et `bannis`.
- **Clé de récupération (COMPTE-8, 18, 19)** : le fichier téléchargé porte le pseudo et le jour, dans son nom (`shhgone-cle-{pseudo}-{AAAA-MM-JJ}.txt`, `shhgone-key-…` en anglais) et dans son texte (« Compte : {pseudo} », « Créée le {jour} ») ; il ne quitte pas l'appareil. Saisie : vide → « Tapez votre clé de récupération (27 caractères). », trop courte → « Il manque {n} caractères. », sinon « Clé mal recopiée » (même comptage que le moteur, blancs et tirets retirés). Vérification à l'inscription et à la nouvelle clé : le groupe à retaper est tiré une fois par clé, « Revoir la clé » redemande le même. **Reporté** : extraire la clé d'un texte collé (tout le fichier) et accepter « . » comme séparateur : c'est la saisie tolérante du moteur (`CleRecup::lire`), commune au site et aux apps, à changer avec ses vecteurs (`compte-v3.json`).
- **Règles du pseudo (COMPTE-12)** : « Seulement A-Z, a-z, 0-9, - et _ » (tout autre caractère la fait passer au rouge), « - et _ seulement entre deux lettres ou chiffres », note « Majuscules permises : Lea et lea sont le même pseudo » ; champ limité à 32 caractères (24 permis, « trop long » reste dit). Règle qui fait foi inchangée (moteur). Depuis le 30 décembre 2026 (comptes remis à zéro, D42-221) : plus de « - », 3 à 24 caractères, une seule règle pour tous les comptes.
- **Limite des comptes de la connexion (COMPTE-13)** : le formulaire d'inscription laisse la place au bandeau seul (avec l'heure) et au lien « J'ai déjà un compte » ; il revient dès que la préparation (réessayée toutes les 15 s) passe.
- **Sans passkeys (COMPTE-16)** : « Les partages marchent sans compte ; pour un salon ou une offre payante, ouvrez Shhgone dans un navigateur récent ou sur votre téléphone. »
- **Adresses courantes (COMPTE-20)** : `/login`, `/signin`, `/sign-in` → `/account/sign-in` ; `/signup`, `/sign-up`, `/register` → `/account/sign-up` (308 du serveur quand le compte est actif, `raccourcisCompte` ; même liste côté page, `ANCIENNES`). `/en/account/…` répond déjà (décision n° 16).
- **Retour à la page Offres (COMPTE-21)** : sur `/pricing`, « Se connecter » mène à `/account/sign-in?next=pricing` ; après la connexion, la page Offres (valeur fixe de plus dans `suite()`, aucune donnée).
- **Noms des passkeys et des appareils (COMPTE-9, proposition B)** : nom vide → « Passkey sans nom » (« Appareil sans nom ») à l'écran et dans les libellés des boutons ; caractères de contrôle et d'inversion de sens retirés avant le scellement de l'étiquette et à sa lecture (`nettoyerNom`, `account/device.ts`) ; « 35 caractères au plus » dit sous le champ.
- **Clé retapée pour réparer (COMPTE-14)** : après une vraie connexion par passkey dont la sortie PRF n'ouvre pas les données, la clé retapée une fois ne pose plus l'alerte « Votre clé de récupération a servi » (elle reste pour une récupération sans passkey). « Continuer » sur l'écran de réussite : **non appliqué**, l'écran sans bouton qui repart seul est un choix du propriétaire du 4 décembre (signalé : WCAG 2.2.1).
- **Pseudos de rôle (COMPTE-11)** : nouvelle règle serveur `bord` dans `interdits.txt` (refus si `p_canon` commence ou finit par la forme) pour `admin`, `support`, `moderat`, `officiel`, `official` : « admin1 », « Support-Team », « TheAdmin » refusés ; « badminton », « Staffan » restent acceptés (`staff` reste une forme exacte : « contient staff » refuserait « Staffan »). Un seul message, que le pseudo soit pris ou réservé : « Ce pseudo n'est pas disponible » (« This username is not available »), bulle « Pas disponible ». Formes accentuées mortes de la liste du moteur : **non traitées** (vecteurs communs).
- **Pseudos qui imitent l'interface (20 décembre, revue Privixa)** : `interdits.txt` refuse aussi « supprimé » et « deleted » au début ou à la fin (« CompteSupprimé », « DeletedUser »), et exactement inconnu, unknown, anonyme, anonymous, null, undefined, tous, everyone, all, personne, self, bot, legal, privacy, dmca, operator (un tel compte se ferait passer pour un compte effacé, le système ou tout un groupe). Même réponse qu'un pseudo pris. Un compte qui a déjà l'un de ces pseudos le garde (la liste ne vaut qu'à l'inscription et au changement).
- **Salon créé sur un autre appareil (COMPTE-3)** : « Salons » dit, avec un compte, « Un salon créé sur un autre appareil peut mettre quelques minutes à apparaître ici. » ; le coffre est déjà relu au retour sur l'onglet (`verifierAuRetour`, PG-9). Vider l'écriture différée à la fermeture de l'onglet : **non appliqué** (question ouverte au propriétaire : l'heure d'écriture daterait alors le salon à la fermeture près, contre §37.11 A-G2 ; et le chiffrement est asynchrone, un envoi `keepalive` lancé au `pagehide` n'est pas garanti).
- **Noms des connexions ouvertes (COMPTE-10, point 3)** : le nom proposé sur l'appareil donne la famille du système (« Chrome · Windows », « Safari · iPhone », « Firefox · Linux »), sinon la sorte d'appareil ; jamais de version ; toujours scellé par `K_etiquette`. Les noms déjà gardés ne changent pas. Nom modifiable d'une connexion (point 1, question ouverte au propriétaire) et « dernière activité » grossière (point 2, demande une donnée de plus au serveur) : **reportés**.
