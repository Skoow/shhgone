# Lot de corrections de la messagerie, des limites et du verrou (plan, 16 décembre 2026)

> **Pour les agents qui exécutent** : sous-compétence requise, superpowers:subagent-driven-development (recommandé)
> ou superpowers:executing-plans, tâche par tâche. Test d'abord, puis code, tests verts, commit signé
> (`git commit -S`, auteur et committer Skoow, sans ligne Co-Authored-By ni mention d'outil), poussé sur `main`.
> Cases `- [ ]` pour le suivi.

**But** : fermer, avant toute ouverture au public, ce que les trois audits du 15 décembre, la revue finale de
l'étape 2 et les décisions du propriétaire des 15 et 16 décembre ont laissé ouvert : copies en clair qui
survivent au minuteur, retour sans fin, disque rempli par les boîtes, lien « A parle à B » par l'ordre des
requêtes, jetons traçables, limites revues, verrou d'ouverture à la place de l'effacement après 60 min, et les
défauts d'écran relevés.

**Architecture** : côté serveur, les opérations anonymes ne passent plus par le HTTP partagé avec la session :
les boîtes (création, point) rejoignent le WebSocket des boîtes, l'annuaire (recherche, suggestions, KeyPackage,
dépôt de demande) a son propre WebSocket anonyme et court, avec une « fenêtre » de recherche payée par un seul
jeton. Côté site, l'état chiffré de l'appareil garde la réserve de jetons, les écritures de coffre différées et
les dépôts différés, chacun à une heure tirée au hasard ; les copies en clair portent leur échéance. Le verrou
d'ouverture est une couche de l'app (cérémonie passkey avec vérification de l'utilisateur), honnête sur ce
qu'il protège.

**Outils** : Go 1.26 (`coder/websocket` v1.8.15, SQLite modernc), Rust (`engine/salon`, aucun ajout), TypeScript,
Svelte 5, vitest, Playwright (`web/ui-e2e`), scripts `deploy/`.

**Conception** : `docs/conception/specs/2026-12-14-messagerie-design.md` §7, §8 (« Effacement au même moment
partout »), §9, §9 bis, §11. Entrées : `docs/suivi/2026-12-14-liste-a-faire.md` (« Limites revues par le
propriétaire (15 décembre 2026) », « Messagerie étape 2 : restes de la revue finale », les deux points du
16 décembre), `docs/suivi/2026-12-15-audit-securite.md`, `docs/suivi/2026-12-15-audit-bugs.md`,
`docs/suivi/2026-12-15-audit-visuel.md`, `docs/regles-projet.md` (verrou d'ouverture, 16 décembre). Conventions
et décisions 1 à 29 : `docs/superpowers/plans/2026-12-15-messagerie-etape2-transport.md`.

## Décisions prises (à relire par le propriétaire)

Prises sans le propriétaire (consigne : pas de questions) ; chacune se défait sans casser le reste.

1. **Échéance d'une copie en clair** (16 décembre) : chaque `Envoi` porte `echeance` = `depuis` + durée du
   minuteur (5 min, 1 h, 24 h, 7 j, 30 j) ; « Dès lu » (minuteur 1) : le clair n'entre jamais dans `recents`
   et quitte la boîte d'envoi à l'accusé du serveur. Horloge : celle de l'appareil (l'échéance doit survivre au
   rechargement) ; une horloge qui recule de plus de 5 min sous `depuis` vaut échéance passée (le sens sûr).
2. **Après l'échéance, un envoi pas encore remis garde ses trames chiffrées** (aucun message jeté) ; s'il doit
   être rechiffré (deux Commits de l'autre) alors qu'il n'a plus de clair, il est retiré et sa remise devient
   `expire`, visible : jamais en silence.
3. **Retour par le point borné** : 24 h d'essais depuis le premier échec, ou 3 réponses « boîte inconnue » de
   suite ; ensuite la conversation est `perdue` (état gardé), ses envois rendent la remise `perdue`, sa file est
   vidée et elle n'est plus abonnée. Le serveur distingue « boîte inconnue » de « pas encore de point ».
4. **Demande jamais acceptée abandonnée après 30 jours** (boîte vide purgée à 30 jours) : `S_conv` retiré du
   coffre, état effacé, contact sortant « abandonnée ».
5. **Époque du point lue dans le point** (`"SHP1"` puis u64 aux octets 4 à 11) ; champ séparé retiré ;
   époque au-delà de 2^53 refusée. Pas de `CHECK` SQL (refus déjà fait par le code, pas de double vérification).
6. **Acquittement au-delà du dernier rang = acquittement du dernier rang** (plus de fermeture 4003).
7. **Une trame que `recu` rejette 3 fois de suite suspend sa boîte** jusqu'à la prochaine ouverture
   (statut `boite_suspendue` signalé) au lieu de reconnexions sans fin ; un envoi refusé (`boite`, `trame`)
   sort de la tête de file et ne bloque plus les suivants.
8. **Fonctions du moteur réservées aux vecteurs retirées du site** (`ouvrirTrame4`, `jetonLecture`,
   `empreinteLecteur`, `lireEnTete4`, `Conversation.recevoir`) : les vecteurs de ces fonctions sont rejoués en
   Rust (même code que le wasm) et en Go ; le site ne rejoue que ce qu'il calcule lui-même.
9. **Budget disque de la messagerie** : 20 % de `SHH_STORAGE_MAX` (`PartMessagerie = 5`), compté au démarrage
   (`usedAtStart`) et tenu en mémoire ; au-delà, `boite_pleine` (le message reste « pas encore remis »).
   En plus, octets déposés par jour : 64 Mio par /64, 192 Mio par /48 (clés HMAC du jour, mémoire).
   `MaxTrames` reste 4 096 (≈ 16 Mo, décision du propriétaire : 16 Mo par conversation en attente).
10. **Pas de plafond « boîte en attente »** (proposé par l'audit, H1.3) : tout membre peut calculer le jeton de
    chaque lecteur (décision 4 de l'étape 2), donc acquitter à leur place ; ce plafond ne protégerait rien et
    gênerait le cas légitime d'un contact absent. Le disque est tenu par les budgets de la décision 9.
11. **Durée de vie d'une boîte comptée depuis la dernière ouverture** (13 mois, propriétaire) : la colonne
    `dernier` devient « dernier dépôt ou abonnement » (mise à jour au plus une fois par jour et par boîte) ;
    aucune montée de schéma, donc rien à faire au retour arrière (`deploy/bases.sh`, audit B9 sans objet ici).
12. **Purge par lots de 10 000 lignes** par transaction.
13. **Deux connexions anonymes distinctes de la connexion avec session** : toutes les opérations qui nomment une
    boîte ou un pseudo passent par un WebSocket sans session : le WebSocket des boîtes (abonnement, dépôt,
    création, point) et un **WebSocket d'annuaire** neuf `GET /api/directory/ws` (recherche, suggestions,
    KeyPackage, dépôt de demande), court (fermé après 2 min sans requête). Les routes HTTP
    `POST /api/boxes`, `PUT /api/boxes/point`, `POST /api/boxes/point/read`, `POST /api/directory/search`,
    `/suggest`, `POST /api/requests/{boite}/key` et `POST /api/requests/{boite}` sont retirées (les apps
    parleront le même protocole). Seules restent en HTTP les routes avec session et la relève de sa propre
    boîte de demandes (qui désigne déjà le compte).
14. **WebSocket jamais multiplexé** : ni Caddy ni le serveur n'annoncent `SETTINGS_ENABLE_CONNECT_PROTOCOL`
    (RFC 8441, et son équivalent HTTP/3, RFC 9220) : `GODEBUG=http2xconnect=0` pour les deux conteneurs,
    vérifié par un essai bloquant de préproduction ; sinon un WebSocket partagerait la connexion HTTP/2 de la
    session et le lien reviendrait.
15. **Fenêtre de recherche** (point 4) : un jeton `recherche` ouvre, sur la connexion d'annuaire, une fenêtre
    de 2 min ; dedans : 60 suggestions, 10 recherches exactes, dont 3 avec code, au plus. La fenêtre appartient à
    la connexion (aucun identifiant de ticket, rien sur disque), donc à aucun compte. Fenêtre expirée : la
    frappe suivante en ouvre une autre, sans erreur.
16. **La fiche de recherche ne porte plus de KeyPackage** : il est pris au moment d'envoyer, contre un jeton
    `demande` (`FICHE_KP`, qui rend aussi la fiche : sert au QR). Sinon une fenêtre de 10 recherches viderait
    les KeyPackages du compte cherché.
17. **Jetons par jour** : `recherche` 100 (= 100 recherches complètes) ; `demande` 150 (une demande dépense
    3 jetons : KeyPackage, boîte, dépôt ; donc 50 demandes, QR compris, décision du propriétaire).
18. **Code d'accès à 4 chiffres** (audit M3) : au plus 20 codes faux par pseudo et par jour (compteur en mémoire
    sous clé HMAC du jour du pseudo canonique) ; au-delà, « absent » jusqu'au lendemain, même avec le bon code.
    Revers dit à l'écran (« i ») : quelqu'un peut rendre un compte introuvable par code pour la journée ; QR et
    lien restent.
19. **Réserve de jetons gardée chiffrée** dans l'état de l'appareil (`Appareil.jetons`), remplie à une heure
    tirée entre 1 et 30 min après être passée sous la moitié (cibles : 10 `recherche`, 6 `demande`), jamais
    juste avant une dépense ; jetons d'un jour antérieur à la veille jetés. Réserve vide au moment d'une
    recherche : remplie aussitôt (lien possible par l'heure, dit au §11 ; rare).
20. **Clés épinglées** (audit M2, choix A du propriétaire) : clé de l'annuaire épinglée à la première vue dans le
    coffre privé (`cleAnnuaire`) ; clé de jetons vue gardée par (jour, sorte) dans l'état de l'appareil ; toute
    autre clé refusée (`cle_annuaire_changee`, `cle_jetons_changee`). L'annonce de restauration signée hors du
    serveur est **reportée** (signalée) : sans elle, une clé de jetons changée bloque au plus deux jours (clés
    du jour suivant neuves), une clé d'annuaire changée bloque jusqu'à une version du site qui change l'épingle.
21. **Découplage dans le temps** (audit H2) : l'écriture de `S_conv` et du contact au coffre (session) est
    différée de 2 à 30 min (tirage uniforme), regroupée, gardée dans l'état de l'appareil jusque-là (change la
    décision 24 de l'étape 2 : perte de l'appareil dans cet intervalle = demande à refaire) ; la boîte est
    créée 1 à 5 min après le geste, la demande déposée 1 à 5 min après la création, chacune sur sa connexion
    anonyme ; chez B, l'accusé de relève de la demande est différé de 2 à 30 min. Le KeyPackage, lui, est pris
    au geste (il faut le Welcome). Toute file différée est gardée chiffrée et reprise après un rechargement.
22. **Limite qui reste, dite au §11** : la connexion des boîtes s'ouvre à l'ouverture de l'app, comme la
    session ; par l'heure d'ouverture et l'IP, un serveur malveillant peut toujours rapprocher l'ensemble des
    boîtes d'un appareil et son compte. Ce lot retire les liens **causés** par une même action.
23. **Clé d'appareil partagée par le coffre (audit M1) reportée** au changement de téléphone (§14, point 4) :
    la corriger demande que l'autre membre sache quelles clés d'appareil sont révoquées, ce qu'il ne peut lire
    nulle part aujourd'hui (le coffre de A lui est fermé) ; sans format de révocation commun, une demi-mesure ne
    retirerait rien. Écrit au §11 comme limite.
24. **Connexions anonymes** : 500 par /64 et 1 500 par /48 (propriétaire : 500 par adresse ; /48 : audit B3),
    dans un ensemble de places propre (10 000), séparé des 2 000 places des salons ; point de reprise : seau par
    /48 en plus (trois fois celui du /64). `Origin` absente acceptée (apps), présente et différente refusée.
25. **Limites retirées** (propriétaire) : acquittements par seconde (un acquittement ≤ curseur connu est
    ignoré en mémoire, sans transaction), boîtes créées par seconde, appels par heure, vocaux de salon par heure
    et par /48, écritures de l'annuaire par heure. Ajout de passkeys : 5 par jour. Échecs de connexion : 20 par
    heure gardés, message qui dit la cause et l'heure du prochain essai, essai immédiat sous la limite.
26. **Verrou d'ouverture** (16 décembre) : réglage de l'appareil (`{actif, delai}`, base `shhdrop-compte`),
    absent = actif, 5 min ; vaut aussi pour les comptes existants (l'effacement après 60 min disparaît, rien ne
    doit s'affaiblir). Délais : 0, 1, 5, 15, 60 min. Verrouillé à chaque chargement de page avec une session, et
    au retour après au moins le délai en arrière-plan ; temps passé = max(écart de `performance.now()`, écart de
    `Date.now()`) (une horloge figée ou reculée ne dispense pas). Désactiver ou allonger le délai demande la
    passkey ; activer ou raccourcir, non.
27. **Déverrouiller = la confirmation de la liste existante** (`confirmerSalons`, vérification de l'utilisateur
    exigée, assertion vérifiée par le serveur, sel PRF de la liste) : un seul geste, aucune requête avant la
    cérémonie. Couvre les écrans du compte (Discussions, Partages, Compte, messagerie), pas les pages ouvertes par
    un lien (réception d'un partage, entrée d'un salon par lien).
28. **Honnêteté du verrou** : c'est un verrou d'écran, comme chez les concurrents : les clés de la messagerie
    restent sur l'appareil (clé non extractible) pour relever en arrière-plan. Renfort bon marché retenu : une
    fois verrouillé, `K_L` est oubliée de la mémoire et, si la passkey a PRF (enveloppe gardée), aussi effacée de
    la base : la liste des Salons redevient alors chiffrée jusqu'à la passkey. Sans PRF, `K_L` reste gardée
    chiffrée sur l'appareil (verrou d'écran seulement).
29. **Après l'inscription, l'app est déverrouillée** (la passkey vient de servir) et `K_L` est créée tout de
    suite (audit visuel M4).
30. **Node 26.13.1 partout** (audit bugs M3) : `engines` `>=26.13.1` et `npm test` refuse une autre version
    que `web/.node-version`.
31. **Écrans voués au retrait au lancement** : on corrige ce qui est haut, moyen ou bon marché sur les salons
    (en ligne aujourd'hui) ; on reporte Partages vide (B10, page retirée au lancement, liste §3 point 10),
    Offres (B14, Plus et Pro retirés avec le paiement, §12) et Accueil (B15, nouvel accueil au lancement).
32. **Fichiers de la messagerie** (16 décembre : effacement demandé par l'expéditeur à la fin du minuteur) :
    aucun transport de fichier n'existe encore ; l'exigence et son test (`fichier_efface_a_la_fin_du_minuteur`)
    sont posés dans la liste pour l'étape 5. Rien à coder ici.
33. **Reportés au plan B (plusieurs appareils, groupes)**, sans changement de risque : `epoque_perdue` repris par
    le dernier appareil reconnecté ; deux décisions de demandes entremêlées qui ramènent des clés de KeyPackages
    élaguées (exposition pas pire qu'avant) ; bourrage des Commits de groupe (audit B2, seule la ligne du §11 est
    faite ici) ; contenu et taille du coffre (« à revoir ensemble », propriétaire).
34. **Description d'un salon absente : 204** au lieu de 404 (audit visuel B12).

## Contraintes globales

- Aucune dépendance nouvelle (Go, Rust, npm) ; aucune crypto maison ; aucune ressource tierce.
- Le serveur ne reçoit jamais contenu, `S_conv`, clé, mot de passe ni pseudo du compte sur une route anonyme ;
  aucune session sur les deux WebSocket anonymes (test bloquant « le serveur ne voit rien », `web/e2e/sees-nothing.test.ts`,
  `web/e2e/compte-sees-nothing.test.ts`, étendu ici).
- Aucune adresse IP sur disque ; limites par clés HMAC du jour, en mémoire.
- `navigator.credentials` seulement dans `web/src/account/navigateur.ts` ; requêtes du site seulement dans les
  fichiers `api.ts` ; WebSocket seulement dans `web/src/messagerie/transport.ts` et
  `web/src/contacts/connexion-annuaire.ts` (`source-rules.test.ts` étendu).
- Formats utilisables tels quels par les apps : protocoles des deux WebSocket décrits dans
  `engine/vectors/boites-ws-v2.json` et `engine/vectors/annuaire-ws-v1.json` (octets d'exemple), rejoués en Go et
  en TypeScript.
- Chaque route nouvelle ou changée et chaque opération de WebSocket nouvelle : banc Go `Benchmark…`, temps et
  allocations notés avant/après dans `docs/suivi/2026-12-14-mesure-rapidite.md`, jamais bloquant.
- Écrans : captures téléphone (390 × 844) et ordinateur (1440 × 900), clair et sombre, avant de dire « fait » ;
  une information dite à un seul endroit ; le secondaire dans le composant « i » ; libellés courts.
- Avant chaque push : `npm test`, `npm run check`, build du site, e2e des parties touchées ; `go test ./...` et
  `go vet` des paquets touchés ; `cargo test -p shhdrop-salon --locked` si le moteur change. Puis suivre le
  workflow `ci` du commit.
- Ne jamais écrire « 100 % sécurisé ».

## Points d'attention (non couverts par les entrées ; test ajouté à la tâche qui les porte)

1. **Page gelée en arrière-plan** (iPhone : `performance.now()` arrêté) : le verrou doit tout de même se poser
   au retour (T13 `verrou_horloge_monotone_figee_utilise_l_heure_murale`).
2. **App fermée avant une écriture de coffre ou un dépôt différés** : la file est relue et reprise au
   chargement suivant, à une nouvelle heure tirée (T10 `file_differee_survit_au_rechargement`).
3. **« Se déconnecter » avec des écritures de coffre en attente** : elles sont écrites d'abord, sinon les
   conversations seraient perdues (T10 `se_deconnecter_ecrit_d_abord_le_coffre_differe`).
4. **Budget atteint** : le message reste « pas encore remis » et repart quand la place revient, jamais jeté
   (T6 `budget_atteint_reste_pas_encore_remis`).
5. **Fenêtre de recherche expirée au milieu d'une frappe** : la suggestion suivante ouvre une autre fenêtre
   avec un nouveau jeton, sans erreur visible (T8 `fenetre_expiree_rouverte_sans_erreur`).

---

### Task 1: Node 26 en local comme dans la CI

**Fichiers** : `web/package.json` (`engines`, script `test`) ; créer `web/scripts/verifier-node.mjs` ; test
`web/scripts/verifier-node.test.ts`.

**Produit** : `verifierNode(version: string, attendue: string): string | null` (null si égales, sinon le message
« Node <v> : le projet est testé sous <attendue> (web/.node-version) ») ; `npm test` commence par
`node scripts/verifier-node.mjs`.

- [ ] Test `refuse_une_autre_version` (`verifierNode("v22.23.5", "26.13.1")` non nul), `accepte_la_meme`
      (`verifierNode("v26.13.1", "26.13.1") === null`) ; les voir échouer.
- [ ] Coder ; installer Node 26.13.1 sur la machine de développement ; `npm test` vert sous 26.13.1.
- [ ] Commit « site : Node 26.13.1 en local comme dans la CI ».

### Task 2: copies en clair effacées à la fin du minuteur

**Fichiers** : `web/src/messagerie/etat.ts`, `web/src/messagerie/conversations.ts`,
`web/src/messagerie/transport.ts` (type `EtatEnvoi`) ; tests `etat.test.ts`, `conversations.test.ts`.

**Interfaces**
- Produit : `Envoi.echeance: number` (ms) ; `echeance(minuteur: number, depuis: number): number` (1 → `depuis`
  + 30 j, borne de la boîte d'envoi ; 2 → +300 000 ; 3 → +3 600 000 ; 4 → +86 400 000 ; 5 → +604 800 000 ;
  6 → +2 592 000 000 ; 0 → `depuis`, Commit sans clair) ; `purgerClairs(c: ConvGardee, maintenant: number):
  ConvGardee` (pure) ; `Remise` gagne `"expire"`.
- Consomme : `ConvGardee.envois`, `recents`, `retenus` (étape 2).

- [ ] Tests (horloge simulée) : `echeance_par_minuteur` (table des 7 valeurs) ;
      `clair_efface_a_l_echeance_5_min` (présent dans `recents` à t + 299 999 ms, absent à t + 300 000, et absent
      de l'état relu depuis la base) ; `des_lu_jamais_dans_recents` ; `des_lu_quitte_la_boite_d_envoi_a_l_accuse` ;
      `envoi_non_remis_perd_son_clair_et_garde_ses_trames` ; `envoi_sans_clair_a_rechiffrer_rend_expire` (deux
      Commits de l'autre après l'échéance : remise `expire`, `ecrire` déjà résolue, rien de silencieux) ;
      `horloge_reculee_efface` (maintenant < `depuis` − 300 000) ; `retenus_suivent_la_meme_regle`.
- [ ] Les voir échouer.
- [ ] Coder : `purgerClairs` appliquée à l'ouverture, à chaque écriture de la conversation, et par une minuterie
      réglée sur la plus proche échéance (bornée à 2^31 − 1 ms) ; écriture gardée avant tout effacement visible.
- [ ] `npx vitest run src/messagerie` vert ; e2e `web/e2e/transport.test.ts` vert.
- [ ] Commit « messagerie : copies en clair effacées à la fin du minuteur ».

### Task 3: retour borné, conversation perdue, demande abandonnée, fermeture propre

**Fichiers** : `web/src/messagerie/conversations.ts`, `etat.ts`, `transport.ts`, `api.ts` ;
`server/internal/api/handlers_boites.go` (code `no_point`) ; tests `conversations.test.ts`, `transport.test.ts`,
`api.test.ts`, `server/internal/api/boites_test.go`.

**Interfaces**
- Produit : `RETOUR_MAX_MS = 86_400_000`, `INCONNUE_MAX = 3`, `ABANDON_DEMANDE_MS = 2_592_000_000` ;
  `ConvGardee.perdue: boolean`, `ConvGardee.cree: number` ; `lirePoint(...)` rend
  `{ epoque, point } | "absent" | "inconnue"` ; `Remise` gagne `"perdue"` ; `Transport.oublier(boite: string): void`
  (vide `b.file`, désabonne) ; `Statut` des contacts sortants gagne `"abandonnee"`.
- Serveur : boîte connue sans point → 404 `{"error":"no_point"}` ; boîte inconnue → 404 `not_found` (inchangé).

- [ ] Tests : `retour_sans_point_finit_perdue_apres_24h` ; `boite_inconnue_trois_fois_perdue` ;
      `ecrire_sur_conversation_perdue_rejette_perdue` (la promesse finit, erreur nommée) ;
      `file_videe_quand_perdue` (transport) ; `demande_abandonnee_apres_30_jours` (`S_conv` retiré du coffre,
      état effacé) ; `insister_ne_rappelle_pas_apres_fermeture` (audit bugs B2 : aucun appel de `f` après
      `arreter`, aucun jeton dépensé) ; `conversation_ajoutee_apres_fermer_liberee` (B4 : `free()` appelé) ;
      Go `TestLirePointAbsent` (`no_point`) et `TestLirePointBoiteInconnue`.
- [ ] Les voir échouer ; coder ; `npx vitest run src/messagerie` et `go test ./internal/api/...` verts ; banc
      `BenchmarkLirePoint` noté.
- [ ] Commit « messagerie : retour borné, conversation perdue, demande abandonnée ».

### Task 4: boîtes (serveur) : trou pendant le rattrapage, acquittement, époque du point

**Fichiers** : `server/internal/boites/connexion.go`, `boites.go`, `server/internal/api/handlers_boites.go` ;
`web/src/messagerie/api.ts` (`poserPoint` sans `epoque`) ; tests `server/internal/boites/connexion_test.go`,
`boites_test.go`, `web/src/messagerie/api.test.ts`.

**Interfaces**
- Produit : `func (s *Service) PoserPoint(e [32]byte, p []byte) error` (époque = `binary.BigEndian.Uint64(p[4:12])`,
  marque `"SHP1"` exigée, époque > `EpoqueMax = 1 << 53` → `ErrRequete`) ; `Acquitter` borne `rang` au dernier
  rang ; `Service.Abonner` (exporté, tests seulement) retiré au profit de `abonner`.
- Site : `poserPoint(n: Net, ecriture: Uint8Array, point: Uint8Array): Promise<void>`.

- [ ] Tests Go : `TestTrouPendantRattrapage` (purge entre deux lots de `rattraper`, `0x86` reçu avant le lot
      suivant) ; `TestAcquitterAuDelaDuDernier` (aucune fermeture, curseur = dernier) ;
      `TestPointEpoqueLueDansLePoint` ; `TestPointMarqueFausse` ; `TestPointEpoqueTropGrande` (2^53 + 1 refusé) ;
      TS `poser_point_sans_epoque_separee`.
- [ ] Les voir échouer ; coder (`rattraper` : première trame lue de rang ≠ `a.curseur + 1` → `0x86` d'abord) ;
      `go test -race ./internal/boites/... ./internal/api/...` vert ; bancs `BenchmarkPoserPoint`, `BenchmarkLire`
      notés.
- [ ] Commit « boîtes : trou signalé pendant le rattrapage, époque lue dans le point ».

### Task 5: transport du site : un refus ne bloque plus, fermetures signalées, faux serveur fidèle

**Fichiers** : `web/src/messagerie/transport.ts`, `conversations.ts`, `faux-boites.test-helper.ts`,
`web/src/contacts/moteur.ts`, `engine/salon-wasm/src/lib.rs` ; tests `transport.test.ts`,
`conversations.test.ts`, `web/src/contacts/moteur.test.ts`.

**Interfaces**
- Produit : `ECHECS_RECU_MAX = 3` ; `Statut` gagne `"boite_suspendue"` ; signal `{ sorte: "fermeture", code:
  4003 | 4007 }` ; retirés : `Transport.lu`, `MoteurContacts.recevoir`, `Conversation.recevoir` (wasm),
  exports wasm `ouvrirTrame4`, `jetonLecture`, `empreinteLecteur`, `lireEnTete4` (décision 8).
- Faux serveur : mêmes règles que `boites.go` (acquittement borné au dernier rang, trames lues par tous
  effacées, dépôt rejoué reconnu tant que sa dernière trame est gardée).

- [ ] Tests : `refus_d_un_envoi_ne_bloque_pas_les_suivants` (premier envoi refusé `trame`, le second remis) ;
      `recu_rejete_trois_fois_suspend_la_boite_sans_boucle` (au plus 3 connexions) ;
      `fermeture_4003_signalee_et_comptee` ; `faux_serveur_efface_les_lus` ;
      `faux_serveur_depot_rejoue_apres_effacement_est_neuf`. Retirer le test vide « abonner deux fois la même
      boîte » et le filtre `b.abonnee !== gen` qu'aucun chemin n'atteint (audit bugs B6).
- [ ] Les voir échouer ; coder ; `cargo test -p shhdrop-salon --locked` et `npm test` verts ;
      `moteur.test.ts` ne rejoue plus les vecteurs de ces fonctions (ils restent dans `engine/salon/tests/`).
- [ ] Commit « transport : refus sans blocage, fermetures signalées, code de test retiré du site ».

### Task 6: budget disque des boîtes

**Fichiers** : `server/internal/boites/boites.go`, `purge.go`, `connexion.go` ; `server/internal/limits/compte.go` ;
`server/cmd/shhdrop/main.go` (`usedAtStart`, construction du service) ; tests `boites_test.go`,
`limits/compte_boites_test.go`, `server/cmd/shhdrop/salon_test.go` (`usedAtStart`), `web/src/messagerie/conversations.test.ts`.

**Interfaces**
- Produit : `func NewService(db *sql.DB, depenser func([]byte) error, now func() time.Time, budget int64) *Service` ;
  `func (s *Service) Octets() int64` (trames gardées × 4 140, lu au démarrage par `COUNT(*)`, tenu à jour) ;
  `PartMessagerie = 5` ; `PurgeLot = 10000` ; `func (l *Limiter) AllowDepotOctets(ip netip.Addr) func(n int) bool`
  avec `DepotOctetsPer64Jour = 64 << 20`, `DepotOctetsPer48Jour = 192 << 20` ; `dernier` mis à jour à
  l'abonnement (au plus une fois par jour et par boîte).

- [ ] Tests Go : `TestBudgetMessagerieRefuse` (budget atteint → `ErrPleine`) ; `TestBudgetLibereApresEffacement` ;
      `TestDepotOctetsPar64EtPar48` ; `TestPurgeParLots` (25 000 trames échues → 3 transactions, crochet de test) ;
      `TestBoiteGardeeSiOuverte` (abonnée à J + 394, pas effacée à J + 395 depuis son dernier dépôt) ;
      `TestUsedAtStartCompteMessagerie`. TS : `budget_atteint_reste_pas_encore_remis` (point d'attention 4 :
      `boite_pleine` → remise `pas_encore_remis`, renvoyé quand la place revient).
- [ ] Les voir échouer ; coder ; `go test -race ./internal/boites/... ./internal/limits/... ./cmd/...` vert ; bancs
      `BenchmarkDeposer`, `BenchmarkPurger` notés.
- [ ] Commit « boîtes : budget disque, octets par adresse, purge par lots ».

### Task 7: connexions anonymes : boîtes sur le WebSocket, multiplexage coupé, 500 connexions

**Fichiers** : `server/internal/boites/protocole.go`, `connexion.go`, `relais.go` ;
`server/internal/api/handlers_boites.go`, `api.go` ; `server/internal/limits/compte.go` ; `deploy/compose.yaml`,
`deploy/essais.sh` ; `web/src/messagerie/transport.ts`, `api.ts`, `conversations.ts`, `faux-boites.test-helper.ts` ;
vecteurs `engine/vectors/boites-ws-v2.json` ; tests `connexion_test.go`, `bench_test.go`, `transport.test.ts`,
`web/src/source-rules.test.ts`, `deploy/test-preprod.sh`.

**Interfaces**
- Requêtes ajoutées au WebSocket des boîtes (chacune préfixée d'un identifiant de requête u32 BE) :
  `0x05 CREER` (écriture 32 ‖ n u8 ‖ n × jeton de lecteur 32 ‖ longueur u16 ‖ jeton `demande`, longueur 0 pour
  remplacer les lecteurs d'une boîte existante) ; `0x06 POSER_POINT` (écriture 32 ‖ point 65 536) ;
  `0x07 LIRE_POINT` (écriture 32). Réponse `0x87` : identifiant u32 ‖ code u8 (0 ok, 1 `boite_inconnue`,
  2 `boite_pleine`, 3 `jeton`, 4 `perime`, 5 `no_point`, 6 `requete`, 7 `limite`) ‖ données (`CREER` : boîte 16 ;
  `LIRE_POINT` : point 65 536).
- Site : `Transport.creer(ecriture, lecteurs, jeton?): Promise<Uint8Array>`, `Transport.poserPoint(ecriture,
  point): Promise<void>`, `Transport.lirePoint(ecriture): Promise<{epoque, point} | "absent" | "inconnue">` ;
  `creerBoite`, `poserPoint`, `lirePoint` retirés d'`api.ts`.
- Limites : `ConnexionsAnonymesPer64 = 500`, `ConnexionsAnonymesPer48 = 1500`, places propres
  `limits.NewFairSlots(10000, 500, 1500)` ; seau du point par /48 (`PointSeconde × 3`, `PointRafale × 3`).
- Routes retirées : `POST /api/boxes`, `PUT /api/boxes/point`, `POST /api/boxes/point/read` (et leurs bancs).

- [ ] Tests Go : `TestCreerParWebSocket`, `TestPointParWebSocket`, `TestOrigineAbsenteAcceptee`,
      `TestOrigineDifferenteRefusee`, `TestConnexionsAnonymes500Par64`, `TestRoutesHTTPDesBoitesRetirees` (404) ;
      `TestPasDeConnectEtendu` (le serveur n'annonce pas `SETTINGS_ENABLE_CONNECT_PROTOCOL` en HTTP/2) ;
      TS : `creation_et_point_passent_par_le_websocket`, `vecteurs_boites_ws_v2` ; règle de sources : aucune
      requête HTTP vers `/api/boxes` hors du WebSocket.
- [ ] Les voir échouer ; coder ; `GODEBUG=http2xconnect=0` sur les conteneurs `caddy` et `shhdrop` ;
      essai de préproduction : client Go qui lit les SETTINGS de Caddy en HTTP/2 et refuse si
      `ENABLE_CONNECT_PROTOCOL` = 1 (`deploy/test-preprod.sh` le couvre).
- [ ] e2e `web/e2e/transport.test.ts` et `sees-nothing.test.ts` verts ; bancs `BenchmarkCreerWS`,
      `BenchmarkPointWS` notés.
- [ ] Commit « boîtes : création et point par le WebSocket anonyme ; connexions séparées de la session ».

### Task 8: connexion d'annuaire, fenêtre de recherche, KeyPackage hors de la fiche

**Fichiers** : créer `server/internal/annuaire/connexion.go` (+ `connexion_test.go`, `bench_test.go`) ;
`server/internal/annuaire/recherche.go`, `jetons.go` ; `server/internal/api/handlers_annuaire.go` ;
`server/internal/limits/compte.go` ; créer `web/src/contacts/connexion-annuaire.ts` (+ test) ;
`web/src/contacts/contacts.ts`, `api.ts`, `faux-serveur.test-helper.ts` ; vecteurs
`engine/vectors/annuaire-ws-v1.json` ; `web/e2e/contacts.test.ts`.

**Interfaces**
- Route `GET /api/directory/ws` (sans session, mêmes contrôles que le WebSocket des boîtes, places de la
  tâche 7 ; fermée après 2 min sans requête). Requêtes (identifiant u32) : `0x01 OUVRIR_RECHERCHE` (jeton
  `recherche`) ; `0x02 SUGGERER` (début, u8 + UTF-8) ; `0x03 CHERCHER` (pseudo, u8 + UTF-8 ‖ code u8 + chiffres,
  longueur 0 sans code) ; `0x04 FICHE_KP` (boîte de demandes 16 ‖ jeton `demande`) ; `0x05 DEPOSER` (boîte 16 ‖
  demande 16 384 ‖ jeton `demande`). Réponse `0x81` : identifiant ‖ code (0 ok, 1 `absent`, 2 `jeton`,
  3 `fenetre`, 4 `requete`, 5 `limite`) ‖ données (fiche sans KeyPackage ; `FICHE_KP` : fiche et KeyPackage).
- Fenêtre (état de la connexion, mémoire) : `FenetreRecherche = 2 * time.Minute`, `SuggestionsParFenetre = 60`,
  `RecherchesParFenetre = 10`, `CodesParFenetre = 3`. Codes faux : `CodesFauxParPseudoJour = 20`.
- Jetons : `JetonsRechercheParJour = 100`, `JetonsDemandeParJour = 150`.
- Site : `ouvrirAnnuaire(net: Net): ConnexionAnnuaire` avec `suggerer(debut)`, `chercher(pseudo, code?)`,
  `ficheKp(boite, jeton)`, `deposer(boite, demande, jeton)`, `fermer()` ; la fenêtre ouverte à la demande, un
  jeton par fenêtre. `Resultat` n'a plus de `kp` : `envoyerDemande` appelle `ficheKp` au geste.
- Routes retirées : `POST /api/directory/search`, `/suggest`, `POST /api/requests/{boite}/key`,
  `POST /api/requests/{boite}` (et leurs bancs).

- [ ] Tests Go : `TestFenetreUnJetonPourTouteLaFrappe` (60 suggestions et 10 recherches, un seul jeton dépensé) ;
      `TestFenetreExpiree` (requête à 2 min → `fenetre`) ; `TestFicheSansKeyPackage` ;
      `TestFicheKpDepenseUnJetonDemande` ; `TestCodesFauxBornesParPseudo` (21e essai du jour → `absent`, même
      avec le bon code ; lendemain : trouvé) ; `TestJetonsParJour100Et150` ; `TestAnnuaireWSSansSession` (un
      en-tête de session est ignoré, jamais lu).
- [ ] Tests TS : `une_recherche_complete_un_jeton` (frappe de 8 caractères, suggestions comprises, un jeton) ;
      `fenetre_expiree_rouverte_sans_erreur` (point d'attention 5) ; `vecteurs_annuaire_ws_v1` ; e2e
      `contacts.test.ts` vert par la connexion d'annuaire.
- [ ] Les voir échouer ; coder ; bancs `BenchmarkAnnuaireWSChercher`, `…Suggerer`, `…FicheKp`, `…Deposer`
      notés ; texte « i » du niveau « avec code » (décision 18) en français, anglais, espagnol.
- [ ] Commit « annuaire : connexion anonyme, une recherche complète pour un jeton ».

### Task 9: réserve de jetons et clés épinglées

**Fichiers** : créer `web/src/contacts/reserve.ts` (+ `reserve.test.ts`) ; `web/src/contacts/contacts.ts` ;
`web/src/messagerie/etat.ts` (`Appareil`) ; `web/src/account/vaults.ts` (champ `cleAnnuaire` du coffre privé) ;
tests `contacts.test.ts`, `etat.test.ts`.

**Interfaces**
- Produit : `Appareil.jetons: { recherche: JetonGarde[]; demande: JetonGarde[] }`, `JetonGarde = { jour: number;
  jeton: Uint8Array }` ; `Appareil.clesVues: { jour: number; sorte: Sorte; empreinte: string }[]` (deux jours) ;
  `RESERVE = { recherche: 10, demande: 6 }` ; `delaiRemplissage(hasard: () => number): number` (60 000 à
  1 800 000 ms) ; `prendre(s: Sorte): JetonGarde | undefined` ; `garderCle(...)` qui refuse une autre clé pour
  un (jour, sorte) déjà vu (`cle_jetons_changee`) ; coffre privé `cleAnnuaire?: string` (hex), autre clé
  refusée (`cle_annuaire_changee`).
- Consomme : `api.emettreJetons` (session), `ConnexionAnnuaire` (tâche 8).

- [ ] Tests : `jetons_jamais_emis_juste_avant_une_depense` (réserve non vide : aucune requête `tokens` pendant
      une recherche ni une demande) ; `remplissage_a_heure_tiree_au_hasard` (passée sous la moitié : émission
      entre 1 et 30 min après, `hasard` injecté) ; `reserve_gardee_chiffree_relue_apres_rechargement` ;
      `jetons_d_avant_la_veille_jetes` ; `cle_annuaire_epinglee_au_coffre` ; `autre_cle_annuaire_refusee` ;
      `autre_cle_de_jetons_meme_jour_refusee` ; `cle_de_jetons_d_un_jour_neuf_acceptee`.
- [ ] Les voir échouer ; coder ; `npx vitest run src/contacts src/messagerie` vert ; e2e `contacts.test.ts` vert.
- [ ] Commit « contacts : réserve de jetons à heure tirée, clés épinglées ».

### Task 10: découplage dans le temps des requêtes avec et sans session

**Fichiers** : créer `web/src/messagerie/differe.ts` (+ `differe.test.ts`) ; `web/src/contacts/contacts.ts`,
`web/src/messagerie/conversations.ts`, `etat.ts` ; `web/src/account/session.svelte.ts` (« Se déconnecter ») ;
tests `contacts.test.ts`, e2e `web/e2e/compte-sees-nothing.test.ts`.

**Interfaces**
- Produit : `Appareil.differes: Differe[]`, `Differe = { sorte: "coffre" | "creer" | "deposer" | "acquitter";
  apres: number; ... }` (données de chaque sorte : boîte, demande scellée, numéros à acquitter) ;
  `tirer(min: number, max: number, hasard: () => number): number` ; `DELAIS = { coffre: [120_000, 1_800_000],
  creer: [60_000, 300_000], deposer: [60_000, 300_000], acquitter: [120_000, 1_800_000] }` (`deposer` compté
  depuis la création) ; `ConvGardee.auCoffre: boolean` ; `viderCoffreDiffere(): Promise<void>` (une seule
  écriture du coffre pour toutes les conversations en attente).
- Flux A : geste → `ficheKp` (connexion d'annuaire) → conversation MLS → `creer` et `deposer` différés (chacun
  sur sa connexion anonyme, nouvelle connexion d'annuaire pour le dépôt) → coffre différé.
  Flux B : accepter → profil déposé au geste (connexion des boîtes) → coffre et accusé de relève différés.

- [ ] Tests (horloge et `hasard` injectés, requêtes notées) :
      `aucune_requete_avec_session_a_moins_de_60_s_d_une_operation_anonyme` (A puis B, chaque horodatage) ;
      `creation_avant_depot_et_jamais_au_geste` ; `file_differee_survit_au_rechargement` (point d'attention 2) ;
      `se_deconnecter_ecrit_d_abord_le_coffre_differe` (point d'attention 3) ; `coffre_differe_regroupe`
      (deux conversations, une écriture) ; `accuse_de_releve_differe`. e2e : la vérification d'ordre ajoutée au
      test « le serveur ne voit rien » du compte (aucune requête avec session dans les 60 s autour de
      `CREER` ou `DEPOSER`, délais réduits par injection dans le test).
- [ ] Les voir échouer ; coder ; `npm test` et e2e `compte-sees-nothing.test.ts`, `transport.test.ts` verts.
- [ ] Commit « messagerie : écriture du coffre, création et dépôt différés à heure tirée ».

### Task 11: boîte de demandes : relève par curseur

**Fichiers** : `server/internal/annuaire/boites.go`, `server/internal/api/handlers_annuaire.go` (`relever`) ;
`web/src/contacts/api.ts`, `contacts.ts` ; tests `annuaire/boites_test.go`, `contacts.test.ts`.

**Interfaces**
- `POST /api/requests/{boite}/read` : corps `{ preuve, apres?: { jour, n } }` ; lot de 32 dépôts après le
  curseur. Site : `releverDemandes` lit tant que le lot revient plein ; un Welcome refusé est acquitté (différé,
  tâche 10) dès que son jour de dépôt est antérieur à la veille.

- [ ] Tests : Go `TestReleverCurseur` (70 dépôts → 3 lots) ; TS `releve_tous_les_lots`,
      `welcome_refuse_acquitte_apres_la_veille`.
- [ ] Les voir échouer ; coder ; banc `BenchmarkRelever` noté avant/après.
- [ ] Commit « annuaire : relève des demandes par curseur ».

### Task 12: limites revues par le propriétaire

**Fichiers** : `server/internal/limits/compte.go`, `limits.go` ; `server/internal/api/` (appels, vocaux,
annuaire, passkeys, connexion) ; `server/internal/boites/connexion.go` (acquittements) ;
`web/src/routes/compte/Connexion.svelte`, `web/src/i18n/fr.ts` (+ en, es) ; tests `limits/*_test.go`,
`boites/connexion_test.go`, `web/src/routes/compte/Connexion.test.ts`.

**Interfaces**
- `AjoutsPasskeyParJour = 5` (remplace 10 par heure) ; retirés : `LuSeconde`, `LuRafale`, `AllowLu`,
  `CreerBoiteSeconde`, `CreerBoiteRafale`, `AllowCreerBoite`, `AppelsParHeure`, `AllowAppel`, `VocauxParHeure`,
  `VocauxPer48Heure`, `AllowVocal`, `EcrituresAnnuaireParHeure`, `AllowEcritureAnnuaire` ; acquittement de rang
  ≤ curseur connu de l'abonnement : ignoré sans transaction.
- Échecs de connexion : 20 par heure gardés ; refus 429 avec `Retry-After` ; l'écran dit « Trop d'essais
  manqués. Réessayez à <heure> » seulement au-delà ; sous la limite, nouvel essai immédiat.

- [ ] Tests : `TestAjoutPasskeyCinqParJour` ; `TestAcquittementConnuSansTransaction` ;
      `TestAppelsSansLimiteParHeure` ; `TestVocauxSansLimiteParHeure` ; `TestAnnuaireSansLimiteDEcriture` ;
      TS `echec_connexion_sous_la_limite_reessai_immediat`, `echec_connexion_au_dela_dit_l_heure`. Retirer les
      tests des limites supprimées.
- [ ] Les voir échouer ; coder ; `go test ./...` et `npm test` verts.
- [ ] Commit « limites : revues par le propriétaire le 15 décembre ».

### Task 13: verrou d'ouverture à la place de l'effacement après 60 min

**Fichiers** : créer `web/src/app/verrou.svelte.ts` (+ `verrou.svelte.test.ts`), `web/src/routes/Verrou.svelte` ;
`web/src/account/persist.ts`, `liste-gardee.ts` (+ test), `session.svelte.ts`, `navigateur.ts` ;
`web/src/salon/confirmation.svelte.ts` (+ test), `web/src/salon/salon.svelte.ts`, `web/src/app/wakelock.ts`,
`web/src/routes/salon/Appel.svelte` ; supprimer `web/src/app/activite.ts` (+ test) ;
`web/src/routes/compte/sections/Passkeys.svelte` (réglage du verrou, avec les passkeys) ;
`web/src/routes/compte/Inscription.svelte` ; `web/src/i18n/fr.ts` (+ en, es) ; `server/internal/api/`
(réauthentification : drapeau UV exigé) ; tests ui `web/ui-e2e/verrou.spec.ts` (créé),
`salons-confirmation.spec.ts`, `salons-rejoints.spec.ts`.

**Interfaces**
- Produit : `DELAIS_VERROU = [0, 60_000, 300_000, 900_000, 3_600_000]`, `DELAI_DEFAUT = 300_000` ;
  `ReglageVerrou = { actif: boolean; delai: number }` ; `lireReglageVerrou(idb, h): Promise<ReglageVerrou>`
  (absent → `{ actif: true, delai: 300_000 }`), `ecrireReglageVerrou(idb, h, r)` dans `persist.ts` ;
  `doitVerrouiller(cache: { mono: number; mur: number } | null, maintenant: { mono: number; mur: number },
  delai: number): boolean` (pure : écart = max des deux écarts ; `cache` null = chargement → vrai) ;
  `verrou = $state({ verrouille: boolean })` ; `deverrouiller(): Promise<void>` (par `confirmerSalons`, UV
  exigé) ; `changerReglage(r: ReglageVerrou): Promise<void>` (cérémonie si `actif` passe à faux ou `delai`
  augmente).
- `liste-gardee.ts` ne garde plus d'heure : `garder`, `rouvrir`, `effacer` seulement ; retirés `decider`,
  `noterActivite`, `fermer`, `TOLERANCE_MS`, `INACTIVITE_MS`, `lireActivite`, `sauverActivite`, la veille
  d'inactivité de `confirmation.svelte.ts`, `ajouterSonde` et `retenirActivite`.

- [ ] Tests unitaires : `verrouille_au_chargement_avec_session` ; `verrouille_apres_le_delai_en_arriere_plan`
      (5 min − 1 ms : non ; 5 min : oui) ; `immediat_verrouille_a_chaque_retour` ;
      `verrou_horloge_monotone_figee_utilise_l_heure_murale` (point d'attention 1) ;
      `heure_murale_reculee_ne_dispense_pas` ; `desactiver_demande_la_passkey` ; `allonger_demande_la_passkey` ;
      `raccourcir_sans_passkey` ; `reglage_absent_actif_5_min` ; `verrouille_oublie_K_L_et_l_efface_avec_PRF` ;
      `sans_PRF_K_L_reste_gardee` ; `pages_de_lien_jamais_verrouillees` ; `apres_inscription_deverrouille` ;
      `liste_rouverte_sans_limite_de_temps` (remplace les tests 60 min de `liste-gardee.test.ts`) ; Go
      `TestReauthExigeUV`.
- [ ] Tests ui (`verrou.spec.ts`) avec captures téléphone et ordinateur, clair et sombre : écran verrouillé
      (un seul bouton « Déverrouiller », « Se déconnecter » dans le « i ») ; réglage dans le compte (interrupteur
      et cinq délais) ; retour après 5 min simulées ; inscription sans seconde demande de passkey (audit M4) ;
      la phrase « Sur ordinateur… » seulement sur ordinateur, dans le « i ».
- [ ] Les voir échouer ; coder ; `npm test`, `npm run check`, ui `verrou.spec.ts` et `salons-confirmation.spec.ts`
      verts ; captures relues.
- [ ] Commit « compte : verrou d'ouverture, fin de l'effacement après 60 min ».

### Task 14: écrans des salons

**Fichiers** : `web/src/routes/salon/` (conversation, carte « Invitez », `Gestion.svelte`, fichiers, en-tête),
`web/src/routes/` (liste des discussions), `web/src/salon/preuve.ts` ; `server/internal/api/` (description de
salon) ; `web/src/i18n/fr.ts` (+ en, es) ; tests ui `web/ui-e2e/` (spec du salon existante, captures).

Audit visuel : H1 (carte « Invitez » visible à l'ouverture d'un salon sans message : fil placé en haut), M2
(liste vide sur ordinateur : zone de droite sans texte), M3 (filtres des fichiers : « Docs » ; tiennent à
360 px), M7 (« Places » à gauche avec l'unité, couronne à côté du pseudo, renouvellement dans le « i »), M8
(preuve anti-robot lancée à l'ouverture du formulaire ; squelette stable au lieu de « … »), B5 (même pastille),
B6 (boutons d'appel masqués quand les appels sont fermés), B7 (« Fichiers » en feuille du bas comme
« Paramètres »), B8 (« Masquer le QR code »), B9 (marge de 16 px), B12 (description absente : 204, décision 34).

- [ ] Tests ui : `invitez_visible_apres_creation` (carte dans la zone visible, téléphone et ordinateur) ;
      `filtres_fichiers_tiennent_a_360px` ; `liste_vide_ordinateur_un_seul_message` ;
      `preuve_lancee_a_l_ouverture_du_formulaire` ; Go `TestDescriptionAbsente204` ; captures des écrans touchés.
- [ ] Les voir échouer ; coder ; ui des salons vert ; banc de la route de description noté.
- [ ] Commit « salons : carte Invitez visible, paramètres et fichiers revus ».

### Task 15: inscription et connexion

**Fichiers** : `web/src/routes/compte/Inscription.svelte`, `CleRecup.svelte`, `VerifCle.svelte`,
`Connexion.svelte` ; styles du champ ; tests `Inscription.test.ts`, ui `web/ui-e2e/compte.spec.ts`.

Audit visuel : M1 (pas de ligne d'erreur quand une règle la couvre ; rien ne bouge), B1 (rien à droite d'un
champ vide), B2 (une seule mention « Sans e-mail ni mot de passe » ; phrase Bluetooth dans le « i »), B3 (un
paragraphe, « Copier » et « Télécharger » côte à côte, même style), B4 (anneau de focus de la couleur d'erreur) ;
« À vérifier » : deux délais différents pour « Trop de comptes créés » (même compteur, même calcul : `Retry-After`
du serveur affiché tel quel).

- [ ] Tests : `pseudo_court_une_seule_erreur` ; `regles_ne_bougent_pas` (positions mesurées) ;
      `meme_delai_telephone_et_ordinateur` (429) ; captures.
- [ ] Les voir échouer ; coder ; `npm test`, ui `compte.spec.ts` verts.
- [ ] Commit « compte : inscription plus calme ».

### Task 16: compte et cadre

**Fichiers** : `web/src/routes/compte/Compte.svelte`, `sections/Capacites.svelte`, `CarteCompte.svelte`,
`Cadre.svelte` ; styles globaux du fond ; barre du bas ; interrupteur du thème ; tests ui
`web/ui-e2e/cadre-compte.spec.ts`, `capacites.spec.ts`.

Audit visuel : M5 (une grille : libellé à gauche, valeur à droite, barre pleine largeur ; « Appels » au même
format, précision dans le « i »), M6 (fond sur un calque `position: fixed; inset: 0`), M9 (bord droit des
sections aligné sur la carte du profil), B11 (libellé « Thème » fixe, l'interrupteur montre l'état), B13
(« Se déconnecter » dans le compte, plus dans la barre du bas), B16 (carte de titre retirée, offre dite une fois,
ligne sans aperçu sur une ligne) ; « À vérifier » : anneau de focus visible sur une ligne de discussion.

- [ ] Tests ui : `capacites_valeurs_alignees` (bords mesurés) ; `fond_continu_page_longue` ;
      `deconnexion_hors_barre_du_bas` ; `focus_visible_ligne_discussion` ; captures.
- [ ] Les voir échouer ; coder ; ui verts.
- [ ] Commit « compte : capacités alignées, fond continu, déconnexion rangée ».

### Task 17: documents, tableau du §11, registre

**Fichiers** : `docs/conception/specs/2026-12-14-messagerie-design.md` ; `docs/superpowers/plans/2026-12-15-messagerie-etape2-transport.md`
(phrase de la décision 13) ; `docs/suivi/2026-12-14-liste-a-faire.md` ; `docs/suivi/2026-12-14-mesure-rapidite.md` ;
tests e2e qui vérifient chaque ligne du §11.

- [ ] Conception : §5 (coffre différé, décision 21) ; §7 (boîte tirée de `S_conv`, lecteurs pseudonymes
      remplacés d'un bloc, deux connexions anonymes, relève des demandes sans session par `s_boite`) ; §9 bis
      (fenêtre de 2 min, 100 recherches complètes par jour, 50 demandes, 20 codes faux par pseudo) ; §11 : ligne
      « Demande de contact » vraie (le serveur peut relier la boîte à la boîte de demandes de B par l'heure et
      l'IP), nombre de trames d'un dépôt (1 message, 2 à 16 Commit), limites des décisions 19, 22 et 23.
- [ ] Plan de l'étape 2, décision 13 : phrase corrigée (l'autre membre pouvait bloquer **notre** retour ;
      corrigé par la tâche 4).
- [ ] Liste : chaque point traité coché avec sa preuve (tâche, test) ; reports des décisions 20, 23, 31, 32, 33
      écrits avec leur raison ; exigence de l'étape 5 (`fichier_efface_a_la_fin_du_minuteur`).
- [ ] Mesures avant/après de chaque banc du lot reportées.
- [ ] e2e « le serveur ne voit rien » (site et compte) verts ; workflow `ci` du commit suivi, job `ui` lancé à
      la main sur le commit candidat.
- [ ] Commit « docs : conception et suivi à jour du lot de corrections ».

## Couverture des entrées

| Entrée | Tâche |
|---|---|
| Copies en clair au minuteur, « Dès lu » à l'accusé (16 déc.) | 2 |
| Fichiers effacés à la demande de l'expéditeur (16 déc.) | reporté, décision 32 |
| Sécurité H1 (disque) | 6 (et 8 : boîte payée par un jeton) |
| Sécurité H2 (ordre des requêtes) | 7, 8, 9, 10, 17 |
| Sécurité M1 / M2 / M3 | reporté (décision 23) / 9 / 8 |
| Sécurité B1, B2, B3, B4, B5, B6, B7, B8, B9, B10 | 4, 17, 7, 7, 5, 3, 3, 11, sans objet (décision 11), 17 |
| Bugs M1 / M2 / M3 | 4 / 3 / 1 |
| Bugs B1, B2, B3, B4, B5, B6, B7, B8 | 4 et 5, 3, 17, 3, 5, 5, 4 et 5, 17 |
| Visuel H1, M2, M3, M7, M8, B5 à B9, B12 | 14 |
| Visuel M1, B1 à B4, délai 429 | 15 |
| Visuel M4 | 13 |
| Visuel M5, M6, M9, B11, B13, B16, focus | 16 |
| Visuel B10, B14, B15 | reportés (décision 31) |
| Limites revues (15 déc.) : demandes 50, recherche 100, 16 Mo, 30 jours, 500 connexions, retirées, 13 mois, passkeys, échecs, coffre | 8, 8, 6, déjà fait, 7, 12, 6, 12, 12, reporté (décision 33) |
| Restes étape 2 : retour sans limite ; `epoque_perdue` ; `recu` en boucle ; refus bloquant ; KeyPackages élagués ; ligne §11 ; ligne des règles ; Node | 3 ; reporté (33) ; 5 ; 5 ; reporté (33) ; 17 ; déjà posée (règles du 15 et du 16 décembre) ; 1 |
| Verrou d'ouverture (16 déc.) | 13 |
| Recherche par pseudo, demandes | 8, 9 |
