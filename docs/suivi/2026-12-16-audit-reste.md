# Audit du reste de Shhgone (16 décembre 2026)

Audit en lecture seule, au commit `116812f`. Il couvre ce que les audits du 15 décembre (messagerie, écrans
principaux) n'ont pas couvert : partages, compte et passkeys, coffres, paiement et jetons anonymes, appels
(TURN), salons, routes d'administration, limites et places, entretien (janitor), statistiques, en-têtes et
intermédiaires de sécurité. Les constats déjà notés dans `2026-12-15-audit-*.md` et `2026-12-05-audit-*.md`
ne sont pas répétés.

Références : `docs/regles-projet.md` (version du 16 décembre), conceptions de `docs/conception/specs/`.

## Bilan

| Gravité | Nombre |
|---|---|
| Critique | 0 |
| Haute | 0 |
| Moyenne | 2 |
| Basse | 5 |

Aucune faille trouvée qui donne au serveur un contenu, un nom de fichier, une clé ou un mot de passe en
clair. Aucune adresse IP trouvée sur disque ni dans un journal. Les deux points moyens touchent la
disponibilité (connexions tenues 300 s) et un secret de salon écrit en clair sur le disque de l'appareil.

## Tests lancés

- `go vet ./...` (serveur) : rien à signaler.
- `go test -count=1 ./...` (serveur, cache dans le dossier de travail temporaire) : tous les paquets au
  vert (api 159 s, annuaire 50 s, salon 29 s, paiement 26 s, share 20 s…).
- Essai écrit pour M1 (programme Go à part, hors du dépôt), avec Go 1.24.7 et avec la chaîne du projet,
  Go 1.27.5 : résultat identique, détaillé plus bas.

---

## Moyenne

### M1. Un corps envoyé au goutte-à-goutte tient la connexion 300 s sur toute route qui ne lit pas de JSON

- **Où** : `server/cmd/shhdrop/main.go:421` (`ReadTimeout: 300 * time.Second`) ;
  `server/internal/api/api.go:1000` (échéance courte posée seulement par `readJSONMax`) ;
  `server/internal/api/handlers_compte.go:159-163` (idem, `lireCorps`) ;
  `server/internal/api/handlers_paiement.go:448-455` (`sansCorps`, sans échéance) ;
  `server/internal/api/handlers_manage.go:19-24` (`manageSecret`, sans échéance) ; toutes les routes `GET`
  (`/api/status`, `/api/captcha`, `/api/shares/meta`, `/api/rooms/meta`, `/api/account/*`…), qui ne lisent
  pas le corps ; `deploy/Caddyfile:195` (Caddy relaie le corps au fil de l'eau, `read_body 5m`).
- **Problème** : le commentaire de `readJSONMax` dit qu'un corps lent « tenait sinon sa connexion jusqu'à
  ReadTimeout (300 s) » et pose une échéance de 10 à 42 s. Cette protection ne vaut que pour les routes à
  corps JSON. Sur toutes les autres, `net/http` lit et jette le reste du corps après la réponse, et attend
  jusqu'à `ReadTimeout`. Preuve (essai hors dépôt) : serveur avec `ReadTimeout` de 6 s, requête
  `Content-Length: 100` avec un seul octet envoyé : la réponse d'un gestionnaire qui ignore le corps ne part
  qu'après 6 s, et la connexion reste ouverte 6 s, même avec `Connection: close` (cas de `refuseUnread`).
  En production, cela fait 300 s par requête. La limite est de 600 requêtes par minute par connexion et
  6 000 par /48 : un seul /48 peut donc tenir environ 30 000 connexions (et autant de descripteurs côté
  Caddy et côté serveur) ; le conteneur a `nofile: 65536`. Aucun plafond global de connexions
  (`LimitListener`) n'existe. Quelques /48 suffisent à épuiser les descripteurs et à couper le service.
- **Correction** :
  1. Dans `guard` (`api.go:511`), poser une échéance de lecture courte pour toute requête `/api/*`, par
     exemple `jsonReadTimeout` (10 s). Les routes qui en ont besoin la repoussent déjà elles-mêmes :
     `readJSONMax` et `lireCorps` (selon le plafond), segments par `pacer.arm` (débit minimal),
     WebSocket (échéances effacées avant la mise à niveau), webhook (`webhookReadTimeout`).
  2. Refuser tout de suite (400 et `Connection: close`) une requête `GET` qui annonce un corps
     (`ContentLength != 0` ou `Transfer-Encoding`), avant le gestionnaire.
  3. Ajouter un test qui envoie un corps au goutte-à-goutte sur `GET /api/status` et sur
     `POST /api/payment/status`, et vérifie la coupure en moins de 15 s.

### M2. Lien d'invitation du salon écrit en clair dans le `sessionStorage`, donc sur le disque

- **Où** : `web/src/salon/liens.ts:41-59` (`garderPourOnglet`, clé `shhdrop-salon-lien`) ; appelé par
  `web/src/salon/salon.svelte.ts:356` et `:822` ; relu par `web/src/routes/salon/Salon.svelte:98`.
  Choix validé (décision n° 4 du 6 décembre) : signalé, pas corrigé.
- **Problème** : le fragment `#c<K_lien>` (32 octets, de quoi entrer dans le salon, sans le mot de passe s'il
  y en a un) est gardé en clair dans le `sessionStorage` de l'onglet. Chrome et Firefox écrivent le
  `sessionStorage` sur le disque du profil pour restaurer la session après un redémarrage. Le lien reste donc
  sur le disque tant que l'onglet existe, et parfois au-delà dans les fichiers de la base du navigateur.
  Le reste du projet traite ce genre de clé avec plus de soin : la liste des Salons est chiffrée par une clé
  non extractible, et le lien confié d'une page à l'autre ne passe que par la mémoire (`confierFragment`).
  Cet écart contredit l'esprit de la règle « Sur l'appareil, seule la base `shhdrop-compte` garde le
  compte », et sa nouvelle forme (verrou d'ouverture) : quelqu'un qui copie le profil du navigateur
  retrouve le lien sans passer par le verrou.
- **Correction** : garder dans le `sessionStorage` le lien chiffré par une clé AES-GCM non extractible
  gardée dans IndexedDB (comme la clé de la liste des Salons), ou ne garder qu'un identifiant aléatoire qui
  désigne l'entrée de la liste chiffrée des Salons. À faire valider par le propriétaire, puisqu'il s'agit
  d'un choix déjà pris.

---

## Basse

### B1. Commentaire faux : « profil, séquestré »

- **Où** : `server/internal/compte/coffres.go:9`.
- **Problème** : le commentaire dit « SHH-PROF1 (profil, séquestré) ». Le séquestre du profil a été retiré le
  22 novembre (règles ; `web/src/account/vaults.ts:4-8` le dit bien). Un agent qui lit ce fichier peut
  croire que le serveur ouvre le profil.
- **Correction** : écrire « SHH-PROF1 (profil, chiffré par l'appareil ; le serveur ne l'ouvre pas) ».

### B2. Commentaires faux sur les appels : « paiement fermé : pas d'appels »

- **Où** : `server/internal/api/api.go:397-399` (champ `Turn` de `Salons`), `:450-451` (« les appels en
  dépendent (réservés aux offres payantes) »), `server/internal/api/handlers_salon.go:30`.
- **Problème** : depuis D42-66, les appels sont ouverts dès que le relais est configuré, paiement ouvert ou
  non : `salonAPI.appels()` (`handlers_salon_appel.go`) rend `a.turn.actif()` seulement, et
  `newHandler` (`api.go`) fait de même pour `GET /api/status`. Les trois commentaires disent l'inverse.
- **Correction** : écrire « URLs vide : pas d'appels (gratuits D42-66, payants si un jeton d'appel est
  présenté) » aux trois endroits.

### B3. Plusieurs appareils par compte : code, route et écran devenus inutiles

- **Où** : `server/internal/compte/sessions.go:16-27` (commentaire « simple : 2 h », « rester connecté »,
  liste des appareils), `:37` (`sessionsMax = 1`), `:338` (`FermerAutres`) ;
  `server/internal/api/handlers_compte.go:54-55` (`sessions/close`, `sessions/label`), `:236-240`
  (`persistante` encore lu) ; `web/src/account/session.svelte.ts:526` (`nommerSession`, à chaque
  connexion), `:1606-1619` (liste et fermeture des autres sessions) ;
  `web/src/routes/compte/sections/Appareils.svelte`.
- **Problème** : depuis le 13 décembre, une nouvelle session ferme la précédente (un seul appareil). La liste
  des appareils n'a donc jamais qu'une ligne, « fermer les autres » ne ferme rien, et le site envoie
  toujours `persistante: true` (D42-65), si bien que la branche « session simple, 2 h sans usage » ne sert
  plus. Pourtant, à chaque connexion, le site envoie au serveur un nom d'appareil chiffré, gardé en base pour
  rien (donnée de plus, même chiffrée). C'est contraire à « Simplicité » et à la minimisation des données.
- **Correction** : retirer l'étiquette de session (envoi, route `sessions/label`, colonne), la fermeture des
  autres sessions et la section « Appareils » (ou la réduire à « Se déconnecter »). Côté serveur, exiger
  `persistante` vrai ou retirer le champ et la branche « simple », puis mettre à jour le commentaire de
  `sessions.go`. Tests à adapter.

### B4. Règle changée aujourd'hui, code pas encore aligné : effacement après 60 min

- **Où** : `docs/regles-projet.md` (commit `116812f` : « plus d'effacement après 60 min d'inactivité depuis
  le 16 décembre 2026 … remplacé par le verrou d'ouverture ») ; `web/src/account/liste-gardee.ts:1-33`,
  `:58`, `:78` (efface toujours la clé de la liste après 60 min).
- **Problème** : la règle et le code se contredisent. Sans doute un travail en cours d'un autre agent ; à ne
  pas oublier, car un agent qui lit la règle croira la fonction faite.
- **Correction** : coder le verrou d'ouverture (passkey, délai réglable) et retirer l'effacement à 60 min dans
  le même changement, avec les tests de `liste-gardee.test.ts` et les captures exigées par les règles.

### B5. Commentaire inexact sur la fin des identifiants TURN

- **Où** : `server/internal/api/handlers_salon_appel.go`, commentaire de `turnTTL` (« Le relais les vérifie à
  chaque renouvellement de l'allocation ») ; `deploy/shhcheck/turn.go:296-309` (`armer`).
- **Problème** : le relais ne se contente pas de revérifier au renouvellement : il ferme la prise relayée à
  l'échéance exacte de l'identifiant (`time.AfterFunc`). Le commentaire laisse croire qu'un appel peut
  déborder jusqu'au renouvellement suivant (jusqu'à 10 min pour une fenêtre gratuite de 2 min), ce qui
  n'est pas le cas.
- **Correction** : écrire « le relais ferme l'allocation à l'échéance de l'identifiant
  (`deploy/shhcheck/turn.go`, `armer`) ».

---

## Vérifié et sain

- **En-têtes** (`server/internal/api/headers.go`, `static_paths.go`) : CSP stricte sans ressource tierce,
  `require-trusted-types-for 'script'`, `worker-src blob:` seul, `frame-ancestors 'none'`, COOP et CORP,
  HSTS, Permissions-Policy qui refuse les fonctions inutiles ; cadre PDF à part (`sandbox allow-scripts`,
  `connect-src 'none'`, CORS `*` seulement sur ses deux fichiers publics).
- **Adresse du client** (`clientip.go`, `guard`) : `X-Shh-Client-IP` cru seulement d'un proxy de confiance,
  échec fermé derrière le proxy, en-tête retiré avant les gestionnaires ; Caddy pose l'en-tête et retire
  `X-Forwarded-*`, `Cookie`, `User-Agent`, `Referer`… ; journaux de Caddy jetés, `ErrorLog` de `net/http`
  jeté, `logging: none` dans Docker.
- **Requêtes d'un autre site** : `Sec-Fetch-Site: cross-site` refusé avant le limiteur, `Content-Type`
  JSON exigé, clés JSON strictes (casse, doublons, `null`, tableaux de taille fixe).
- **Jetons signés** (`internal/token`) : HMAC-SHA-256, `hmac.Equal`, type et échéance vérifiés, longueur
  bornée, alphabet contrôlé.
- **Partages** : secrets en en-tête seulement, recherche par `SHA-256(K_accès)` et comparaisons en temps
  constant (`match`, `subtle.ConstantTimeCompare`), paramètres Argon2id imposés (3, 64 Mio), essais faux
  comptés par connexion (5) et au total (50, puis effacement), ouverture du créateur sans oracle (S_gestion
  faux : 404 sans essai compté), octrois comparés en temps constant, plafond de sortie vérifié avant de
  consommer une ouverture, paiement par segments sous la réservation de l'envoi (`Payer`).
- **Anti-robot** (`internal/captcha`) : défi signé, lié à la connexion, usage unique, temps minimal
  d'affichage par jeton signé, difficulté qui double à chaque création.
- **Paiement** (`internal/paiement`) : webhook OxaPay vérifié par HMAC-SHA-512 en temps constant, puis
  relu chez OxaPay ; seule la relecture décide (statut, montant exact en centimes, devise, bac à sable) ;
  référence comptée une seule fois ; adresse de paiement limitée à `https://pay.oxapay.com/` ; corps du
  webhook borné, places et échéance de lecture propres.
- **Jetons anonymes** : RSA aveugle par `circl` épinglé, défi lié à l'émetteur, clé du jour ou de la veille
  seulement, dépense marquée par empreinte (`INSERT OR IGNORE`), réserve et limite du jour revérifiées
  dans une transaction après la signature, jetons rendus si la création échoue ; lots par minute et places
  de signature bornés.
- **Appels** : identifiants TURN « REST » (HMAC-SHA1 imposé par le protocole, exception validée), étiquette
  du siège par HMAC-SHA-256, 4 h au plus ; relais qui ne joint que ses propres allocations, ferme chaque
  prise à l'échéance, compte par origine et par étiquette ; 20 demandes par heure et par membre.
- **Compte et passkeys** : attestation `none` seulement, algorithmes −7, −8, −257, réponse refusée si elle
  porte une sortie PRF ou `hmac-secret`, compteur de clonage vérifié, passkey bannie reconnue seulement après
  la signature ; côté site, `navigator.credentials` seulement dans `navigateur.ts` et liste blanche de
  `clientExtensionResults` (`webauthn.ts`) ; session gardée par empreinte, coffres vérifiés par forme,
  palier et `gen`, 600 écritures par heure ; clé de récupération cherchée par index, 10 essais par heure.
- **Administration** (`internal/adminui`) : boucle locale, hôte vérifié, refus de toute requête relayée par
  Caddy, jeton comparé par empreinte en temps constant, frein global après un jeton faux, aucun paramètre
  d'URL ; `/healthz` et `/healthz/admin` en boucle locale seulement, sans identifiant.
- **Fichiers du site** (`cmd/shhdrop/static.go`) : `os.Root`, aucun fichier caché, chemin exact, statut 404
  réel.
- **Entretien et statistiques** (`internal/janitor`, `internal/historique`) : une ligne fixe sur stderr par
  série d'erreurs, jamais d'identifiant ; `stats.db` ne garde que des totaux entiers par jour, 400 jours.
- **Limites** (`internal/limits`) : compteurs en mémoire sous HMAC du jour, secret tiré à minuit à Paris,
  jamais écrits.
