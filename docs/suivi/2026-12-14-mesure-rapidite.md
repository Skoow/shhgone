# Mesure de départ de la rapidité (14 décembre 2026)

Point de départ de la décision « Rapidité » (règles du projet, 14 décembre) et de l'étape 1 de la
messagerie. Toutes les tailles sont des octets transférés (brotli, comme les sert le serveur). Le
plafond de taille (mesure de départ + 10 %) de `web/scripts/check-dist.mjs` a été retiré par décision
du propriétaire le 14 décembre 2026 : ces mesures restent une référence, rien ne bloque.

Conditions : commit `02225c16` (avant la tâche), `SHH_SITE_COMPTES=1 npm run build` (production
réelle, comme `deploy/Dockerfile`) et `npm run build` (sans compte).
Machine de développement (Xeon 2,1 GHz, 4 cœurs) : les temps Go servent de référence relative, pas
de valeur absolue.

## 1. Fichiers suivis

| Fichier | Rôle | Avec compte (production) | Sans compte |
|---|---|---:|---:|
| `assets/index-*.js` | script d'entrée | 203 070 | 89 339 |
| `assets/index-*.css` | feuille de style principale | 38 104 | 19 781 |
| `assets/salon-*.wasm` | module du salon | 486 187 | absent |
| `assets/engine-*.wasm` | moteur des partages | 150 790 | 150 790 |
| `assets/jetons-*.wasm` | jetons anonymes (paiement) | 55 949 | 55 949 |
| `pdf-frame.js` | aperçu PDF (1 641 685 o bruts) | 407 587 | 407 587 |
| `assets/AppShell-*.js` | coque de l'app | 86 338 | 83 638 |
| `assets/locale-en-*.js` | langue anglaise | 29 759 | 29 759 |
| `assets/page-*.js` | pages d'information | 24 245 | 24 153 |
| `assets/s-*.js` | page de réception | 21 781 | 24 763 |

Autres fichiers de `assets/` (brotli, production) : `ReportSheet-*.js` 44 410, `Offres-*.js` 12 330,
`engine-pieces` 4 747, `engine-kdf` 3 531, `pow-worker` 576, feuilles `AppShell` 11 701, `ReportSheet`
4 026, `s` 3 746, `Offres` 2 554, `page` 1 776. Polices (woff2, déjà compressées, non suivies) :
Mona Sans 98 124, JetBrains Mono 40 404. Pages HTML : accueil 12 317, `en` 11 786, `terms` 10 077,
`security` 9 481, `verify` 9 316, `pricing` 7 402, autres entre 5 400 et 8 600, `app.html` 4 985,
`s.html` 1 732.

## 2. Ce que chaque page charge à l'ouverture

Playwright (Chromium, langue fr-FR, 390 x 844 puis 1280 x 800, attente du réseau au repos plus 1,5 s)
contre le `dist` de production servi par un petit serveur statique en brotli, sans le serveur Go :
les routes `/api/*` répondent 404. Téléphone et ordinateur chargent exactement les mêmes fichiers.

| Page | Total (o) | Modules lourds chargés |
|---|---:|---|
| `/` | 586 103 | index 203 070, AppShell 86 338, ReportSheet 44 410, Offres 12 330 |
| `/send`, `/shares` | 537 740 | idem |
| `/en` | 615 331 | idem + locale-en 29 759 |
| `/s#…` (ouverture d'un lien) | 304 583 | AppShell 86 338, ReportSheet 44 410, s 21 781 |
| `/pricing`, `/security` (pages d'information) | 317 599 / 319 678 | AppShell 86 338, page 24 245, Offres 12 330 |
| `/account`, `/account/sign-in` | 692 061 | index, AppShell, ReportSheet, Offres, moteur wasm 150 790 |
| `/pricing/buy` | 578 771 | index, AppShell, ReportSheet, Offres |
| `/room/new` | 539 864 | index, AppShell, ReportSheet, Offres |

Vérifié : `pdf-frame.js` (1,6 Mo), le module des jetons (177 Ko) et le module du salon ne sont
demandés sur aucune de ces pages ; ils restent à la demande (PDF, paiement, salon). Limite de la
mesure : sans serveur Go, les écrans qui dépendent d'une réponse de l'API (salon ouvert, liste de
partages remplie) ne sont pas atteints ; le module du salon n'a donc pas été vu se charger.

## 3. Chargé sans servir (à traiter par les tâches de rapidité)

1. **`ReportSheet` (44 410 o + 4 026 o de style)** : chargé à l'ouverture de `/`, `/send`, `/shares`,
   `/s`, `/account`… alors que la feuille de signalement ne s'ouvre que sur un geste.
2. **`Offres` (12 330 o + 2 554 o)** : chargé sur `/`, `/send`, `/pricing`, `/security`, `/account`…
   alors que les offres ne s'affichent que sur `/pricing/buy` et au retour de paiement.
3. **`AppShell` (86 338 o) sur les pages d'information** (`/pricing`, `/security`, `/en/…`) : ces pages
   ont leur propre script (`page-*.js`, 24 245 o) mais tirent aussi la coque de l'app, soit 86 Ko pour
   une page de lecture.
4. **Moteur wasm (150 790 o) sur `/account`** à l'ouverture, avant tout geste de connexion.
5. **Avatars de démonstration** (`avatar-camille|ines|noe|vous-*.svg`, 4 x 0,5 Ko) demandés sur
   `/room/new` en production : à confirmer, ce sont des images d'essai.
6. **Polices** : Mona Sans (98 124 o) est demandée sur toutes les pages, JetBrains Mono (40 404 o) sur
   l'accueil, les pages d'information et `/pricing/buy` ; à vérifier si le mono sert sur ces écrans.

`locale-en` (29 759 o) n'est demandé qu'avec la langue anglaise (`/en`), comme attendu.

## 4. Bancs Go des routes de compte existantes

`server/internal/compte/routes_bench_test.go`, base SQLite sur disque (dossier temporaire),
`go test -run '^$' -bench 'Session|LireCoffre' -benchmem -count 3 ./internal/compte/`.
`BenchmarkSession` vérifie un jeton de session (chaque requête du compte la fait) ;
`BenchmarkLireCoffre` lit un coffre de 4 Kio (palier du compte neuf) pour une session valide.

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `Session` | 15 970 / 17 520 / 15 800 | 1 152 | 37 |
| `LireCoffre/profil` | 14 188 / 12 043 / 12 433 | 10 584 | 26 |
| `LireCoffre/prive` | 12 070 / 12 744 / 13 683 | 10 568 | 26 |

Mesure de départ : `Session` ≈ 16 µs, `LireCoffre` ≈ 12,5 µs. Les routes HTTP elles-mêmes (en-têtes,
limiteurs, JSON) ne sont pas dans ces bancs : ils mesurent le service, pas la pile HTTP.

## 5. Contrôle en CI

Le plafond de taille a été retiré par décision du propriétaire le 14 décembre 2026 : `check-dist.mjs`
affiche seulement les poids (module du salon, moteur des partages, script d'entrée).

## 6. Messagerie, étape 1, tâche 4 (liaison wasm des contacts, champs du coffre)

Même méthode que la section 1 (`SHH_SITE_COMPTES=1 npm run build`, octets brotli des `.br` du
build), avant (commit `e7befbea`) et après la tâche 4. Plafonds inchangés.

| Fichier | Avant | Après | Écart | Plafond (`SUIVIS`) |
|---|---:|---:|---:|---:|
| `assets/salon-*.wasm` (brotli) | 488 818 | 498 018 | + 9 200 (+ 1,9 %) | 534 805 |
| `assets/salon-*.wasm` (bruts) | 1 591 947 | 1 620 502 | + 28 555 | — |
| `assets/index-*.js` | 202 648 | 203 176 | + 528 | 223 377 |

Tous les autres fichiers de `assets/` : inchangés à l'octet. Le module du salon passe à 2,4 % au-dessus
de la mesure de départ du 14 décembre (486 187), sous le plafond. `+ 528` sur le script d'entrée :
lecture et écriture des champs facultatifs du coffre privé (`vaults.ts`, lus à chaque ouverture du
compte) et la classe `IdentiteCompte` de la colle wasm-bindgen (gardée par son registre de
libération même inutilisée). `web/src/contacts/moteur.ts` n'est importé par aucune page (test
« chargé à la demande » de `moteur.test.ts`) : aucun morceau du build ne contient
`chargerMoteurContacts` ni les fonctions de demande (`scellerDemande`, `ouvrirDemande`), retirées de
la colle par le tree-shaking ; le module wasm du salon n'est toujours lu qu'au premier besoin.

## 7. Messagerie, étape 1, tâche 5 (annuaire, serveur)

`server/internal/annuaire/annuaire_test.go`, base SQLite sur disque (dossier temporaire),
`go test -run '^$' -bench 'EcrireEntree' -benchmem -count 3 ./internal/annuaire/`.
`BenchmarkEcrireEntree` mesure `PUT /api/directory/entry` sans la pile HTTP : vérification du
certificat de la clé de demandes (Ed25519), comparaison du pseudo aux empreintes du compte (HMAC),
écriture de l'entrée dans une transaction, signature de l'entrée (Ed25519).

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `EcrireEntree` | 754 733 / 765 039 / 691 258 | 7 455 à 7 525 | 125 |

Route neuve, sans mesure d'avant. Le temps est celui de la validation de la transaction sur le disque
(`synchronous=FULL`, comme toute écriture de `comptes.db`) ; la cryptographie (une vérification et une
signature Ed25519, un HMAC) n'en est qu'une petite part. Un appareil n'écrit son entrée qu'à l'inscription, au changement de réglage ou de pseudo ;
60 écritures par heure et par compte au plus. Cible : rester sous 2 ms sur cette machine.

## 8. Messagerie, étape 1, tâche 6 (jetons gratuits et recherche sans session, serveur)

`server/internal/annuaire/recherche_test.go`, base SQLite sur disque (dossier temporaire), annuaire de
1 000 entrées « trouvables », `go test -run '^$' -bench 'Recherche' -benchmem -count 3 ./internal/annuaire/`.
`BenchmarkRecherche` mesure `POST /api/directory/search` sans la pile HTTP, pseudo trouvé : forme du
pseudo, vérification du jeton (RSA-2048, clé du jour en cache), écriture de son empreinte, empreinte
de recherche (HMAC), lecture de l'entrée et de son KeyPackage par l'index, dans une transaction.

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `Recherche` | 440 078 / 452 623 / 464 570 | 17 755 à 17 758 | 108 |

Route neuve, sans mesure d'avant. Comme pour l'écriture de l'entrée, le temps est surtout celui de
l'écriture de l'empreinte du jeton sur le disque (`synchronous=FULL`) ; la vérification RSA en est une
petite part. Les suggestions et la clé par boîte suivent le même chemin (jeton, puis une lecture par
index). Au plus 120 requêtes par heure et par connexion. Cible : rester sous 2 ms sur cette machine.

## 9. Messagerie, étape 1, tâche 7 (boîte de demandes et clés de jetons signées, serveur)

`server/internal/annuaire/boites_test.go`, base SQLite sur disque (dossier temporaire),
`go test -run '^$' -bench 'Depot|Releve|Cles' -benchmem -count 3 ./internal/annuaire/`.
`BenchmarkDepot` mesure `POST /api/requests/{boite}` sans la pile HTTP : vérification du jeton de
demande (RSA-2048), écriture de son empreinte, puis écriture de la demande de 16 Kio (boîte connue,
plafond vérifié dans la même requête). `BenchmarkReleve` mesure `POST /api/requests/{boite}/read`
pour un lot plein (32 demandes de 16 Kio). `BenchmarkCles` mesure `GET /api/directory/token-keys`
(16 clés signées).

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `Depot` | 1 284 781 / 1 331 338 / 1 421 283 | 6 270 à 6 274 | 46 |
| `Releve` (avant : clé (boite, n), tri) | 892 147 / 893 124 / 891 640 | 1 053 199 à 1 053 201 | 152 |
| `Releve` (clé (boite, jour, n), sans tri) | 635 462 / 665 856 / 619 290 | 1 053 197 à 1 053 201 | 152 |
| `Acquitter` | 2 183 434 / 2 453 502 / 2 514 616 | 2 467 à 2 476 | 13 |
| `Cles` (avant : sans signature) | 1 544 / 1 541 / 1 765 | 1 152 | 1 |
| `Cles` (signée à chaque appel) | 364 985 / 354 387 / 348 722 | 8 320 | 33 |
| `Cles` (signature gardée avec la clé) | 1 654 / 1 712 / 1 629 | 1 152 | 1 |

Dépôt et relevé : routes neuves, sans mesure d'avant ; le dépôt fait deux validations sur le disque
(`synchronous=FULL` : l'empreinte du jeton, puis la demande), le relevé copie 512 Kio de demandes.
Relevé : la clé (boite, jour, n) rend les dépôts dans l'ordre sans les trier (le tri lisait les
16 Kio de chaque dépôt de la boîte) ; la purge quotidienne passe par l'index `demandes_jour` sans lire
les dépôts gardés (`TestDemandesIndex`). Effacement d'un lot plein (32 dépôts) : au-dessus de la cible,
accepté : `secure_delete` réécrit les 512 Kio effacés avant la validation, c'est voulu (rien ne reste
sur le disque) ; une fois par lot relevé, par l'appareil du destinataire.
Clés de jetons : signer les 16 clés à chaque appel coûtait 230 fois plus sur une route sans session ni
limite ; la signature est maintenant faite une fois, quand la clé est lue ou tirée, et gardée avec
elle. Cible : rester sous 2 ms sur cette machine.

## 10. Messagerie, étape 1 : bilan final (tâche 9)

Tailles : `node scripts/check-dist.mjs` après `npm run build` (sans compte) et après
`SHH_SITE_COMPTES=1 npm run build` (production), octets brotli des `.br` du build, au commit de la
tâche 9 (aucun code du site modifié par elle : tests seulement). Avant : mesure de départ (section 1,
commit `02225c16`).

| Fichier | Avant | Après | Écart |
|---|---:|---:|---:|
| `assets/salon-*.wasm` (production) | 486 187 | 503 870 | + 17 683 (+ 3,6 %) |
| `assets/index-*.js` (production) | 203 070 | 203 290 | + 220 |
| `assets/index-*.js` (sans compte) | 89 339 | 89 648 | + 309 |
| `assets/AppShell-*.js` (production) | 86 338 | 86 358 | + 20 |
| `assets/engine-*.wasm` | 150 790 | 150 790 | 0 |
| `assets/jetons-*.wasm` | 55 949 | 55 949 | 0 |

Le module du salon porte les contacts (identité, demandes, QR, conversations à deux, clés de jetons
signées) : + 9 200 à la tâche 4, + 5 852 depuis (vérification des clés de jetons, conversations
liées). Il n'est lu qu'au premier besoin ; aucun morceau du build ne contient la bibliothèque des
contacts (`scellerDemande`, `ouvrirDemande`, `directory/search` : absents), qu'aucun écran n'importe
encore.

Routes neuves du serveur (bancs Go des sections 7 à 9, sans la pile HTTP, base sur disque) :

| Route | Temps par opération |
|---|---:|
| `PUT /api/directory/entry` (`EcrireEntree`) | ≈ 0,74 ms |
| `POST /api/directory/search` (`Recherche`) | ≈ 0,45 ms |
| `POST /api/requests/{boite}` (`Depot`) | ≈ 1,3 ms |
| `POST /api/requests/{boite}/read`, lot plein (`Releve`) | ≈ 0,64 ms (avant : 0,89 ms) |
| `POST /api/requests/{boite}/ack`, lot plein (`Acquitter`) | ≈ 2,4 ms (au-dessus de la cible, accepté : `secure_delete`) |
| `GET /api/directory/token-keys` (`Cles`) | ≈ 1,7 µs (avant : 355 µs signée à chaque appel) |

Toutes sous la cible de 2 ms sauf l'effacement d'un lot plein (section 9). Bout en bout
(`web/e2e/contacts.test.ts`, vrai binaire) : 4 inscriptions (dont 3,1 s d'attente ALTCHA chacune),
recherches, suggestions, QR, 5 demandes et leurs décisions en 14,7 s sur cette machine.

## 11. Messagerie, étape 1 : bancs des routes lourdes (revue finale)

`server/internal/annuaire/recherche_test.go`, base SQLite sur disque (dossier temporaire),
`go test -run '^$' -bench 'EmettreJetons|Suggerer|Acquitter' -benchmem -count 3 ./internal/annuaire/`.
`BenchmarkEmettreJetons` mesure `POST /api/directory/tokens` sans la pile HTTP pour le lot de
l'appareil (5 jetons de recherche, 2 de demande) : vérification des 7 demandes, limite du compte, 7
signatures aveugles RSA-2048 (clés du jour en cache). `BenchmarkSuggerer` mesure
`POST /api/directory/suggest` pour un début de 3 caractères commun à 1 000 entrées « trouvables »
(5 rendues) : jeton vérifié et dépensé, lecture par intervalle de l'index, tri. `Acquitter` est remesuré
avec `ResetTimer` (la préparation n'est plus comptée).

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `EmettreJetons` (7 jetons) | 20 213 794 / 21 573 251 / 20 577 989 | 200 815 à 200 858 | 557 |
| `Suggerer` (1 000 débuts communs) | 11 318 296 / 7 994 691 / 7 967 180 | 7 013 à 7 025 | 67 |
| `Acquitter` | 2 117 811 / 2 092 894 / 1 966 628 | 2 368 | 12 |

Routes neuves, sans mesure d'avant ; toutes deux au-dessus de la cible de 2 ms :
- **Jetons** : ≈ 2,9 ms par signature RSA-2048 (clé privée), le coût du protocole (RFC 9474) ; au plus
  50 jetons par compte et par jour, et les signatures simultanées sont bornées par les places de
  signature de l'annuaire (`paiement.NouvellesPlaces`). Accepté.
- **Suggestions** : corrigé, voir la section 12.

## 12. Suggestions sans tri (revue finale, seconde vague)

Avant : le tri (l'égal d'abord, puis les plus courts, puis l'ordre alphabétique des minuscules) lisait
toutes les entrées dont la forme canonique commence par le début tapé (≈ 7,5 µs par entrée). Après :
l'égal par l'index `annuaire_canon`, puis les autres lus dans l'ordre d'un index qui les couvre,
`annuaire_suggestions` (3 premiers caractères de la forme canonique, longueur du pseudo affiché,
minuscules, forme canonique, pseudo affiché ; entrées « trouvables » seulement) : sans tri, lecture
arrêtée au `LIMIT`. Même ordre et mêmes résultats que le tri complet
(`TestSuggestionsMemeOrdreQueLeTriComplet`, 400 pseudos tirés au hasard) ; plan vérifié
(`TestSuggestionsTri` : index couvrant, aucun `TEMP B-TREE`).
`go test -run '^$' -bench 'Suggerer' -benchmem -count 3 ./internal/annuaire/`, 1 000 entrées de début
« lea » :

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `Suggerer` avant (« lea », 1 000 qui commencent par lui) | 11 318 296 / 7 994 691 / 7 967 180 | 7 013 à 7 025 | 67 |
| `Suggerer/1000` après (« lea ») | 502 562 / 581 121 / 574 564 | 7 518 à 7 522 | 80 |
| `Suggerer/aucune` après (« leao » : aucune, pire cas) | 789 881 / 708 171 / 616 857 | 7 231 à 7 233 | 68 |

Sous la cible de 2 ms ; l'essentiel du temps est la dépense du jeton (≈ 0,45 ms, section 8). Pire
cas restant : un début de 4 caractères ou plus qu'aucune entrée ne prend, alors que beaucoup partagent
ses 3 premiers caractères : ces entrées sont lues dans l'index seul (≈ 0,2 µs chacune ici), sans
toucher la table.

## 13. Messagerie, étape 2, tâche 5 (liaison wasm du transport)

Module du salon (`web/src/salon/pkg/shhdrop_salon_wasm_bg.wasm`, profil `wasm-salon`), avant (commit
`2a073da4`, moteur des tâches 1 à 4 déjà dedans) et après la tâche 5 ; brotli qualité 11 (zlib de Node).

| Fichier | Avant | Après | Écart |
|---|---:|---:|---:|
| module du salon (brotli) | 506 913 | 518 243 | + 11 330 (+ 2,2 %) |
| module du salon (bruts) | 1 645 146 | 1 692 860 | + 47 714 |

L'écart vient surtout du code des tâches 1 à 4 que la liaison rend atteignable (point de reprise,
commit externe, export et import de l'état, recollage `SHC4`), retiré jusqu'ici par l'éditeur de liens.
`web/src/contacts/moteur.ts` reste importé par aucune page (test « chargé à la demande ») : le module
n'est lu qu'à l'ouverture de la messagerie.

## 14. Messagerie, étape 2, tâche 6 (boîtes de conversation, serveur)

Première mesure (fonctions neuves de `server/internal/boites`, routes servies à la tâche 7) ;
`go test -run '^$' -bench . -benchmem -count 3 ./internal/boites/`, `messagerie.db` neuve sur le disque
de la machine de développement (Xeon 2,3 GHz, 4 cœurs ; `synchronous=FULL` : chaque écriture attend
le disque).

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `Creer` (2 lecteurs, jeton factice) | 403 921 / 481 461 / 468 318 | 4 167 à 4 189 | 113 |
| `Deposer/1` (une trame) | 608 179 / 569 343 / 562 493 | 4 101 à 4 103 | 113 |
| `Deposer/1_avec_point` (point de 64 Kio dans la ligne de la boîte) | 649 497 / 672 061 / 627 755 | 4 095 à 4 096 | 112 |
| `Deposer/16` (un bloc de 16 trames) | 1 287 091 / 1 264 267 / 1 280 924 | 11 911 à 11 917 | 176 |
| `Acquitter` (trame effacée à chaque fois) | 457 337 / 459 720 / 490 542 | 2 037 à 2 039 | 61 |
| `Lire` (16 trames) | 101 175 / 105 878 / 106 123 | 158 462 | 118 |
| `PoserPoint` | 396 785 / 425 027 / 311 315 | 1 869 à 1 870 | 51 |
| `LirePoint` | 53 240 / 56 706 / 51 877 | 132 072 | 32 |
| `Purger` (10 000 boîtes, rien à effacer) | 2 929 966 / 2 916 086 / 2 791 345 | 952 | 32 |

Les écritures sont dominées par l'attente du disque (une transaction chacune). Le point de reprise
dans la ligne de la boîte ne coûte qu'environ 10 % au dépôt : SQLite réécrit en place la ligne de
même taille et ne touche pas les pages de débordement inchangées.

## 15. Messagerie, étape 2, tâche 7 : compte des trames gardées (boîte presque pleine)

Avant : chaque dépôt comptait les trames gardées de la boîte (`count(*)`, jusqu'à 4 096 lignes de
4 140 octets parcourues). Après : les trames gardées forment un suffixe des rangs (les lues sont
effacées par le début, la purge par jour croissant), comptées par `rang − min(rang) + 1`, lu dans
l'index de la clé primaire (`TestPleineApresPurge`, `TestBoitePleine`).
`go test -run '^$' -bench 'DeposerPresquePleine|BenchmarkDeposer$' -benchmem -count 3 ./internal/boites/`,
même machine que la section 14 ; `DeposerPresquePleine` : une trame déposée dans une boîte de 4 000
trames gardées (acquittement de la plus ancienne hors mesure).

| Banc | ns/op avant (3 mesures) | ns/op après (3 mesures) | allocs/op avant → après |
|---|---|---|---:|
| `DeposerPresquePleine` | 586 421 / 572 417 / 584 028 | 465 201 / 524 217 / 402 723 | 113 → 116 |
| `Deposer/1` (boîtes de 0 à 4 096 trames) | 462 581 / 536 231 / 488 555 | 408 081 / 426 193 / 412 578 | 113 → 116 |
| `Deposer/16` | 1 220 427 / 1 005 575 / 988 738 | 990 733 / 1 065 785 / 999 649 | 176 → 179 |

L'attente du disque domine toujours (une transaction par dépôt) ; le parcours retiré coûtait
environ 0,1 ms par dépôt dans une boîte presque pleine.

## 16. Messagerie, étape 2, tâche 7 : routes et connexion unique des boîtes

Première mesure (routes neuves, sans mesure d'avant), même machine. Routes par la pile HTTP entière
(limiteurs, JSON, `messagerie.db` sur le disque) : `server/internal/api/boites_test.go`,
`go test -run '^$' -bench 'BenchmarkRoute' -benchmem -count 3 ./internal/api/` (`RoutePoint` compte
aussi la construction du corps de 64 Kio par le banc). Relais : `server/internal/boites/bench_test.go`,
`go test -run '^$' -bench 'Relais4' -benchmem -count 3 ./internal/boites/` : une trame déposée par la
connexion unique (transaction comprise) puis mise dans la file de 2 ou 200 abonnés en direct
(enregistrement `0x81` construit une fois pour tous).

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `RouteCreer` (`POST /api/boxes`, 2 lecteurs) | 587 253 / 594 812 / 562 863 | 22 964 à 22 982 | 316 |
| `RoutePoint` (`PUT /api/boxes/point`) | 489 848 / 554 119 / 477 259 | 163 184 à 163 185 | 180 |
| `RouteLirePoint` (`POST /api/boxes/point/read`) | 131 554 / 119 735 / 110 986 | 220 545 à 220 586 | 153 |
| `Relais4/2` | 458 918 / 451 491 / 539 851 | 9 284 à 9 292 | 124 |
| `Relais4/200` | 782 735 / 670 746 / 725 853 | 18 802 à 18 866 | 518 à 519 |

Sous la cible de 2 ms. Les écritures attendent le disque (une transaction chacune) ; remettre une trame à
200 abonnés coûte environ 0,2 ms de plus qu'à 2 (verrou de chaque connexion, ajout à sa file).
`RouteLirePoint` : avant écriture directe de l'époque puis du point (sans recopie de 64 Kio),
142 451 / 156 170 / 182 243 ns/op et 294 437 B/op.

## 17. Messagerie, étape 2, tâche 11 : bout en bout et chargement

Aucune route ni aucun code serveur neuf dans cette tâche. Bancs de la section 16 refaits sur le même
`main`, sans autre charge, pour vérifier qu'il n'y a pas de dérive. Commandes identiques.

| Banc | ns/op, tâche 7 (§16) | ns/op, tâche 11 | B/op | allocs/op |
|---|---|---|---:|---:|
| `RouteCreer` | 587 253 / 594 812 / 562 863 | 628 283 / 656 652 / 627 251 | 22 943 à 22 975 | 316 à 317 |
| `RoutePoint` | 489 848 / 554 119 / 477 259 | 509 826 / 578 779 / 464 494 | 163 184 à 163 188 | 180 |
| `RouteLirePoint` | 131 554 / 119 735 / 110 986 | 203 002 / 212 193 / 181 471 | 220 536 à 220 557 | 153 |
| `Relais4/2` | 458 918 / 451 491 / 539 851 | 677 039 / 681 465 / 580 702 | 9 287 à 9 348 | 123 |
| `Relais4/200` | 782 735 / 670 746 / 725 853 | 866 145 / 774 113 / 725 293 | 19 001 à 19 222 | 508 à 513 |

Allocations inchangées ; les temps suivent le disque du conteneur (autre conteneur que celui de la
tâche 7), toujours sous la cible de 2 ms.

Bout en bout (`web/e2e/transport.test.ts`, vrai binaire, trois passages, durée de chaque test) :

| Cas | ms (3 passages) |
|---|---|
| Demande, acceptation, 20 messages dans chaque sens, mise à jour croisée, un message dans chaque sens | 2 090 / 1 763 / 2 039 |
| Coupure (b), page rouverte, deux échanges | 492 / 521 / 475 |
| Coupure (c), page rouverte, deux échanges | 502 / 486 / 537 |
| 15 messages rattrapés au retour de B | 495 / 421 / 435 |
| Rétrogradation (deux inscriptions comprises, preuve anti-robot de 3 s chacune) | 6 554 / 6 490 / 6 420 |

Chargement (build de production avec le compte, `SHH_SITE_COMPTES=1`) : le module du salon
(`assets/salon-*.wasm`, 1 696 017 o, 518 968 o en brotli) n'est cité (adresse et empreinte, jamais ses
octets) que par le script principal, et n'est lu qu'au premier `loadSalonEngine()` : écrans du salon,
règles du pseudo du compte (inscription, changement de pseudo), contacts et messagerie (aucun écran
encore : `contacts`, `conversations` et `transport` ne sont dans aucun script construit). Aucune autre
page ne cite le module ; `s.html` et les pages d'information ne chargent aucun script qui le cite.

## 18. Lot de corrections du 16 décembre, tâche 3 : `LirePoint` distingue « pas de point »

`boites.Service.LirePoint` rend `ErrPasDePoint` (boîte connue, aucun point) au lieu de `(0, nil)` ;
la même requête SQL, un test de plus sur une valeur déjà lue. Route HTTP inchangée (404 `not_found`
dans les deux cas, retirée par la tâche 7). Commande :
`go test ./internal/boites/ -run '^$' -bench 'BenchmarkLirePoint$' -benchmem -count 3`, même conteneur,
avant et après.

| Banc | ns/op avant | ns/op après | B/op | allocs/op |
|---|---|---|---:|---:|
| `LirePoint` | 42 920 / 44 493 / 45 690 | 48 707 / 43 717 / 45 585 | 132 072 | 32 |

Allocations identiques ; écart des temps dans le bruit de la machine.

## 19. Lot de corrections du 16 décembre, tâche 4 : trou pendant le rattrapage, acquittement, époque du point

`boites.Service.PoserPoint(e, p)` lit l'époque dans le point (`"SHP1"` puis u64 aux octets 4 à 11 ;
marque fausse ou époque au-delà de 2^53 : `ErrRequete`) : deux comparaisons de plus avant la même
transaction. `Acquitter` borne le rang au dernier rang au lieu de refuser : même requête. Rattrapage
(`rattraper`) et remise en direct (`remettre`) comparent le premier rang au curseur et ajoutent 0x86 s'il
en manque : une comparaison par lot. `Lire` elle-même est inchangée (banc noté parce que le rattrapage
s'appuie dessus) ; `Relais4` couvre `remettre`. Commande :
`go test ./internal/boites/ -run '^$' -bench 'BenchmarkLire$|BenchmarkPoserPoint$|BenchmarkAcquitter$|BenchmarkRelais4$' -benchmem -count 3`,
même conteneur, avant et après.

| Banc | ns/op avant | ns/op après | B/op | allocs/op |
|---|---|---|---:|---:|
| `PoserPoint` | 267 244 / 257 529 / 287 932 | 300 093 / 305 293 / 284 605 | 1 870 | 51 |
| `Lire` (16 trames) | 101 947 / 102 662 / 82 014 | 84 633 / 90 964 / 82 054 | 158 462 | 118 |
| `Acquitter` | 379 376 / 363 305 / 392 777 | 346 126 / 376 748 / 320 457 | 2 038 | 61 |
| `Relais4/2` | 410 077 / 414 446 / 419 207 | 411 067 / 394 953 / 382 143 | 9 289 | 124 |
| `Relais4/200` | 581 648 / 563 057 / 581 675 | 563 955 / 565 643 / 580 713 | 18 805 à 18 871 | 518 à 519 |

Allocations identiques ; écarts des temps dans le bruit de la machine (transaction SQLite sur disque).
La route HTTP `PUT /api/boxes/point` n'est pas changée par cette tâche (corps inchangé, champ d'époque
séparé ignoré) et sera retirée à la tâche 7 (WebSocket).

## 20. Lot de corrections du 16 décembre, tâche 6 : budget disque des boîtes, purge par lots

`boites.Service` tient en mémoire les octets gardés (trames × 4 140 et points × 65 536, lus au
démarrage par deux `count`) : `Deposer` et le premier `PoserPoint` d'une boîte réservent leurs octets
sous le budget (une addition atomique), `Acquitter` et `Creer` retirent les trames effacées (nombre
déjà rendu par le `DELETE`). `abonner` lit aussi le jour de la boîte et ne l'écrit qu'une fois par
jour. `Purger` efface par lots de 10 000 trames dans l'ordre de l'index `trames_jour`, `trou` et
effacement du lot dans la même transaction, puis les boîtes échues par lots. Le WebSocket des boîtes
prend en plus les octets du jour de l'adresse (`limits.AllowDepotOctets`, un verrou et deux HMAC
par dépôt). Commandes, même conteneur, avant et après :
`go test ./internal/boites/ -run '^$' -bench 'BenchmarkDeposer$|BenchmarkPurger/rien|BenchmarkAcquitter$|BenchmarkPoserPoint$|BenchmarkCreer$|BenchmarkAbonner' -benchmem -count 3`
et `go test ./internal/boites/ -run '^$' -bench 'BenchmarkPurger/25000' -benchtime 3x -benchmem -count 3`
(`BenchmarkPurger/rien` est l'ancien `BenchmarkPurger` ; `25000_echues` et `BenchmarkAbonner` sont
neufs, mesurés aussi sur le code d'avant).

| Banc | ns/op avant | ns/op après | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| `Creer` | 338 881 / 348 166 / 341 087 | 345 754 / 351 869 / 347 414 | 4 184 → 4 186 | 113 → 113 |
| `Deposer/1` | 376 233 / 390 510 / 393 674 | 394 442 / 392 279 / 397 918 | 4 176 → 4 176 | 116 → 116 |
| `Deposer/1_avec_point` | 482 490 / 423 461 / 456 170 | 452 633 / 427 033 / 461 708 | 4 170 → 4 171 | 115 → 115 |
| `Deposer/16` | 926 331 / 855 786 / 875 271 | 952 909 / 954 888 / 931 970 | 11 986 → 11 984 | 179 → 179 |
| `Acquitter` | 346 071 / 322 796 / 323 750 | 358 548 / 392 048 / 371 427 | 2 038 → 2 038 | 61 → 61 |
| `PoserPoint` | 233 650 / 209 653 / 221 299 | 254 389 / 256 483 / 258 552 | 1 871 → 1 935 | 51 → 52 |
| `Abonner` | 11 320 / 10 888 / 11 042 | 11 789 / 11 745 / 11 585 | 928 → 1 008 | 28 → 31 |
| `Purger/rien` (10 000 boîtes, rien d'échu) | 2 770 064 / 2 752 201 / 2 699 893 | 855 536 / 780 852 / 816 402 | 952 → 2 112 | 32 → 61 |
| `Purger/25000_echues` (3 lots) | 594 156 518 / 614 439 001 / 614 384 837 | 615 656 478 / 638 266 726 / 662 394 820 | 960 → 3 786 | 32 → 118 |

`PoserPoint` lit en plus `point IS NULL` (premier point) : ≈ 10 % de plus, dans la même transaction.
`Abonner` lit une colonne de plus, sans écriture dans le même jour : ≈ 5 %. `Deposer` et `Acquitter` :
écarts dans le bruit de la machine (transaction SQLite sur disque). `Purger/rien` est trois fois plus
rapide : le lot est lu dans l'ordre de l'index `trames_jour` au lieu d'un regroupement sur toute la
table. `Purger/25000_echues` reste dominé par l'effacement (`secure_delete`) ; une transaction par lot
de 10 000 au lieu d'une seule. Aucune route n'est ajoutée ; `PUT /api/boxes/point` rend en plus 507
`boite_pleine` (retirée à la tâche 7).

## 21. Lot de corrections du 16 décembre, tâche 7 : création et point par le WebSocket anonyme

Les routes HTTP `POST /api/boxes`, `PUT /api/boxes/point` et `POST /api/boxes/point/read` sont
retirées avec leurs bancs. La création (`0x05`), la pose (`0x06`) et la lecture (`0x07`) du point
passent par le WebSocket des boîtes, résultat `0x87`, refus `0x83`. Bancs neufs : `BenchmarkCreerWS`
et `BenchmarkPointWS` (`internal/api`, une connexion ouverte, une requête et sa réponse par tour).
Ils remplacent les bancs de route, mesurés avant dans le même conteneur. Commandes :
`go test ./internal/api/ -run '^$' -bench 'BenchmarkCreerWS|BenchmarkPointWS' -benchmem -count 3`
et `go test ./internal/boites/ -run '^$' -bench . -benchmem -count 3`.

| Opération | Avant (route HTTP) ns/op | Après (WebSocket) ns/op | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| Créer une boîte | 608 894 (`RouteCreer`) | 597 926 / 568 200 / 513 669 (`CreerWS`) | 23 010 → 6 780 | 317 → 144 |
| Poser le point | 571 296 (`RoutePoint`) | 716 833 / 651 095 / 687 565 (`PointWS/poser`) | 163 258 → 227 833 | 181 → 185 |
| Lire le point | 216 446 (`RouteLirePoint`) | 293 237 / 296 279 / 315 543 (`PointWS/lire`) | 220 402 → 357 859 | 152 → 161 |

Créer : plus de JSON ni de base64, ≈ 3,4 fois moins d'octets alloués. Poser et lire le point : un
message WebSocket est lu en entier (65 536 octets copiés une fois de plus qu'avec un corps HTTP lu en
flux), et les octets comptés incluent le client du banc, dans le même processus, qui lit aussi la
réponse entière. Le temps de la pose est dominé par la transaction SQLite. Les mesures d'avant sont
d'un seul passage : l'écart de la pose est dans le bruit de la machine ; celui de la lecture
(≈ + 80 µs) vient des copies de 64 Kio. C'est acceptable pour une lecture faite seulement au retour
d'une conversation perdue (lenteur justifiée, aucune boucle).

Paquet `boites` (service inchangé sauf `rattraper`, qui relit `trou` seulement quand le rattrapage
est vide) : `Creer` 402 712 / 321 892 / 378 201 (avant 494 764), `PoserPoint` 284 355 / 282 641 /
307 904 (avant 380 442), `LirePoint` 47 062 / 46 875 / 47 587 (avant 106 649), `Relais4/2` 526 920 /
500 148 / 408 046 (avant 769 025), `Relais4/200` 564 843 / 515 885 / 589 641 (avant 1 005 244) ;
allocations identiques (113, 52, 32, 124, 519). Les écarts des temps viennent de la charge de la
machine au moment de la mesure d'avant (un seul passage), pas du code.

## 22. Lot de corrections du 16 décembre, tâche 8 : fenêtre de recherche, fiche sans KeyPackage

Route neuve `POST /api/directory/window` (jeton de recherche vérifié et dépensé, identifiant de
16 octets tiré, fenêtre gardée en mémoire 2 min) : banc `BenchmarkOuvrirFenetre`. `POST
/api/directory/search` et `/suggest` ne vérifient plus de jeton : ils prennent une requête de la
fenêtre (mémoire, un verrou), et la recherche ne lit plus de KeyPackage (ni jointure lue, ni
transaction, ni effacement). La clé par boîte (`POST /api/requests/{boite}/key`) est inchangée. Même
conteneur, avant puis après : `go test ./internal/annuaire/ -run '^$' -bench
'BenchmarkRecherche|BenchmarkSuggerer|BenchmarkOuvrirFenetre' -benchmem -benchtime 2000x -count 3`.

| Banc | Avant ns/op | Après ns/op | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| `Recherche` | 335 383 / 313 579 / 417 107 | 25 388 / 38 014 / 25 378 | 17 755 → 4 560 | 108 → 51 |
| `Suggerer/1000` | 283 075 / 285 536 / 240 298 | 31 413 / 38 389 / 42 252 | 7 520 → 1 672 | 80 → 51 |
| `Suggerer/aucune` | 389 754 / 385 418 / 365 595 | 168 606 / 167 795 / 111 885 | 7 231 → 1 384 | 68 → 39 |
| `OuvrirFenetre` (neuf) | — | 229 728 / 214 202 / 212 461 | 6 002 | 30 |

Le coût du jeton (vérification RSA, écriture de son empreinte) se paie une fois par fenêtre au lieu
d'une fois par requête : une recherche complète (6 suggestions et la recherche exacte, par exemple)
passe d'environ 2 ms à environ 0,45 ms de serveur. La lecture de la fiche n'écrit plus rien.

## 23. Lot de corrections du 16 décembre, tâche 11 : relève des demandes par curseur

`POST /api/requests/{boite}/read` prend `apres: {jour, n}` : la requête devient `WHERE boite=? AND (jour, n) >
(?, ?) ORDER BY jour, n LIMIT 32`, toujours une recherche sur la clé primaire (boite, jour, n), sans tri (plan
de SQLite : `SEARCH demandes USING PRIMARY KEY (boite=? AND (jour,n)>(?,?))`). `BenchmarkReleveSuite` (neuf) :
second lot plein, après le curseur du premier. Même conteneur, avant puis après : `go test ./internal/annuaire/
-run '^$' -bench 'Releve' -benchmem -count 3`.

| Banc | Avant ns/op | Après ns/op | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| `Releve` (premier lot, sans curseur) | 454 886 / 452 163 / 463 338 | 467 577 / 518 321 / 496 485 | 1 054 431 → 1 054 517 | 155 → 156 |
| `ReleveSuite` (neuf, second lot) | — | 616 802 / 527 921 / 534 019 | 1 054 511 | 155 |

Écart dans le bruit du conteneur (le temps est fait de la copie de 512 Kio de demandes) : deux paramètres de plus,
une allocation de plus. Le site lit désormais tous les lots (200 dépôts au plus par boîte, soit 7 relevés au plus).

## 24. Lot de corrections du 16 décembre, tâche 12 : limites revues par le propriétaire

Acquittement `0x03` sur le WebSocket des boîtes : plus de seau (20 par seconde, rafale 600) ; un rang déjà couvert par le
curseur connu de l'abonnement (ou une boîte non abonnée sur la connexion, ou un autre jeton de lecture) est ignoré en
mémoire, sans transaction de `messagerie.db`. Dépôt `0x02` : plus de compteur d'octets par adresse et par jour
(`AllowDepotOctets`, deux tables sous HMAC du jour), mais un seau anti-spam par boîte (`AllowMessage`, 60 par minute,
une table sous le même verrou). Écritures de l'annuaire, demandes d'identifiants d'appel, vocaux commencés : limites par
heure retirées (un compteur de moins). Bancs neufs, écrits et mesurés sur le code d'avant puis sur le code d'après :
`BenchmarkLuWS` (connexion servie, un acquittement par message, message suivant pris quand le lecteur a traité le
précédent ; « connu » : même rang renvoyé ; « avance » : un rang de plus à chaque fois) et `BenchmarkDeposerWS` (dépôt
d'une trame et son accusé, vrai WebSocket). Même conteneur : `go test ./internal/boites -run '^$' -bench
'BenchmarkLuWS|BenchmarkRelais4|BenchmarkAcquitter$' -benchmem -count 3`, `go test ./internal/api -run '^$' -bench
'BenchmarkDeposerWS|BenchmarkCreerWS' -benchmem -count 3`, `go test ./internal/annuaire -run '^$' -bench
'BenchmarkEcrireEntree' -benchmem -count 3`.

| Banc | Avant ns/op | Après ns/op | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| `LuWS/connu` (neuf) | 20 252 / 25 387 / 24 692 | 623 / 524 / 694 | 2 808 → 118 | 43 → 3 |
| `LuWS/avance` (neuf) | 597 730 / 558 518 / 411 340 | 654 857 / 590 940 / 555 535 | 30 505 → 28 648 | 84 → 84 |
| `Acquitter` (rend le curseur) | 494 791 / 384 783 / 444 120 | 432 140 / 440 182 / 346 896 | 2 038 → 2 038 | 61 → 61 |
| `Relais4/2` (seau de la boîte compris) | 530 032 / 493 299 / 543 439 | 431 839 / 469 506 / 485 657 | 9 286 → 9 288 | 124 → 124 |
| `Relais4/200` | 678 687 / 750 692 / 734 142 | 742 228 / 720 779 / 865 499 | 18 796 → 18 804 | 519 → 519 |
| `DeposerWS` (neuf) | 751 686 / 736 328 / 791 243 | 795 627 / 822 045 / 731 802 | 25 270 → 23 920 | 219 → 200 |
| `CreerWS` | 645 575 / 676 663 | 669 191 / 563 658 / 649 547 | 6 762 → 6 769 | 144 → 144 |
| `EcrireEntree` (sans limite) | 593 101 / 583 586 / 518 990 | 592 093 / 692 810 / 695 679 | 7 920 → 7 220 | 138 → 129 |

Un acquittement déjà connu coûte désormais environ 0,6 µs au lieu de 20 à 25 µs (une transaction en lecture) : un
client qui en renvoie sans fin ne charge plus la connexion unique de SQLite. Le reste est dans le bruit du conteneur
(le temps des dépôts est fait de la transaction) ; le dépôt fait 19 allocations de moins (plus de fermeture d'octets
du jour par connexion, ni de clés HMAC calculées à chaque dépôt).

Correction de la relecture (même jour) : un acquittement est borné au dernier rang remis à l'abonnement (curseur lu sous
le verrou de la tranche, que le rattrapage prend désormais à chaque lot), et un abonnement dont les lecteurs ont été
remplacés n'acquitte plus rien ; ajouts de passkey comptés à la fin réussie (un appel au limiteur, sans banc propre). Même
conteneur, `ab72d86` puis la correction : `go test ./internal/boites -run '^$' -bench
'BenchmarkLuWS|BenchmarkRelais4|BenchmarkAbonner' -benchmem -count 3`.

| Banc | Avant ns/op | Après ns/op | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| `LuWS/connu` | 511 / 646 / 560 | 640 / 678 / 578 | 113 → 121 | 3 → 3 |
| `LuWS/avance` | 530 520 / 477 447 / 503 815 | 203 350 / 176 375 / 169 498 | 28 099 → 7 000 | 84 → 31 |
| `Relais4/2` | 555 346 / 624 030 / 513 775 | 448 967 / 428 380 / 479 578 | 9 286 → 9 287 | 124 → 124 |
| `Relais4/200` | 854 448 / 771 324 / 567 800 | 616 036 / 668 286 / 708 773 | 18 795 → 18 833 | 519 → 518 |
| `Abonner` | 12 247 / 12 190 / 12 617 | 12 559 / 12 507 / 12 833 | 1 008 → 1 008 | 31 → 31 |

`LuWS/avance` baisse parce que les acquittements d'un rang pas encore remis (le banc acquitte plus vite que l'écrivain ne
remet) sont désormais bornés et, déjà couverts, ignorés sans transaction : ce n'est pas un gain sur un acquittement utile.
Le reste est dans le bruit ; le verrou pris à chaque lot complet du rattrapage ne se voit pas.

### Description d'un salon absente : 204 (lot du 16 décembre, tâche 14, décision 34)

`GET /api/rooms/description` répond désormais 204 sans corps quand aucune description n'est déposée (404
`no_description` avant). Banc neuf `BenchmarkRouteDescription` (une adresse par requête, pour que la limite générale ne
compte pas ; « déposée » : 64 Kio servis en base64url). Même conteneur : `go test ./internal/api -run '^$' -bench
'BenchmarkRouteDescription' -benchmem -count 3`.

| Banc | Avant ns/op | Après ns/op | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| `Description/deposee` | 239 839 / 297 135 / 305 678 | 277 687 / 260 562 / 301 685 | 442 256 → 443 345 | 76 → 77 |
| `Description/absente` (404 → 204) | 9 445 / 9 795 / 9 924 | 8 757 / 8 646 / 10 282 | 10 591 → 10 077 | 76 → 68 |

La réponse vide évite l'encodage JSON de l'erreur (8 allocations de moins) ; le temps est dans le bruit du conteneur.
La route déposée est faite de la copie et de l'encodage des 64 Kio : rien à corriger.

### Inscription : la préparation ne compte plus dans aucune limite (lot du 16 décembre, tâche 15)

`POST /api/account/signup/begin` ne compte plus rien (décision du propriétaire du 16 décembre : le rechargement de la page
et la préparation de l'inscription ne sont jamais limités) : la limite des 20 débuts par heure (60 par /48) est retirée, avec
ses deux compteurs. Reste, en lecture seule, la limite des 10 comptes par jour, comptée quand un compte est créé : « Trop de
comptes créés » dit toujours le délai jusqu'à minuit. Bancs `BenchmarkInscriptionDebut` (début permis, une connexion
différente à chaque tour) et `BenchmarkInscriptionDebutRefusJour` (connexion à 10 comptes du jour), neufs. Même conteneur :
`go test ./internal/compte -run '^$' -bench 'InscriptionDebut' -benchmem -count 3`, l'ancien code puis le nouveau.

| Banc | Avant ns/op | Après ns/op | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| `InscriptionDebut` | 24 063 / 23 317 / 23 150 | 23 253 / 21 812 / 22 016 | 11 097 → 9 550 | 145 → 125 |
| `InscriptionDebutRefusJour` | 1 665 / 1 816 / 1 789 | 2 033 / 1 833 / 1 937 | 1 376 → 1 376 | 21 → 21 |

Début permis : un HMAC et deux entrées de compteur en moins par appel (≈ 1 µs, 1,5 Kio, 20 allocations). Refus du jour :
chemin inchangé, l'écart est dans le bruit.

### Suppression du compte : note dans la file des comptes supprimés (lot du 16 décembre, tâche 19)

`POST /api/account/delete` (`compte.Service.Supprimer`) écrit en plus, dans la transaction qui efface le compte, un fichier
vide nommé par son `h` dans `SHH_DATA_DIR/supprimes`, puis rend le dossier durable (`fsync`) avant la validation (D42-114 :
la liste des comptes supprimés doit survivre à une panne). Banc `BenchmarkSupprimer`, neuf (sans salon ni pass ; une
inscription par tour, hors du temps mesuré). Même conteneur : `go test ./internal/compte -run '^$' -bench Supprimer
-benchmem -count 5`, l'ancien code puis le nouveau.

| Banc | Avant ns/op | Après ns/op | B/op avant → après | allocs/op avant → après |
|---|---|---|---:|---:|
| `Supprimer` | 1 063 115 / 1 074 873 / 886 775 / 942 082 / 964 554 | 1 116 586 / 1 378 510 / 1 410 857 / 1 403 403 / 1 535 798 | 2 500 → 3 070 | 74 → 85 |

≈ 0,4 ms de plus, dues au `fsync` du dossier : accepté (route rare, une fois par compte ; sans lui, une coupure de courant
pourrait perdre la note d'un compte effacé, qu'une copie restaurée ferait revenir).

### Page d'accueil : sa propre entrée, sans l'application d'envoi (lot du 16 décembre, tâche 18)

L'accueil (« / », « /en ») devient la présentation de la messagerie, avec son propre point d'entrée (`accueil.html` →
`index.html` et `en.html` au build, script `src/accueil/main.ts`) : il ne charge plus le composeur, le client d'envoi, les
Offres ni l'écran « navigateur non pris en charge » ; ni moteur wasm, ni salon, ni compte (vérifié par `check-dist`, qui
contrôle désormais aussi index.html et en.html). L'application d'envoi reste sur `/send` (app.html). Mesure : `dist` de
production servi en statique, Chromium, page chargée jusqu'au repos du réseau, tout ce qui est demandé (HTML, scripts,
styles, polices, images) compté brut et en gzip -9 (polices et images non recompressées). Même conteneur, avant (commit
précédent) puis après.

| Page | Requêtes avant → après | Brut avant → après | gzip avant → après |
|---|---:|---:|---:|
| `/` (390 px) | 19 → 20 | 1 264,8 → 597,6 Ko | 478,7 → 292,6 Ko (−39 %) |
| `/` (1 440 px) | — → 20 | — → 597,6 Ko | — → 292,6 Ko |
| `/en` (390 px) | — → 21 | — → 716,2 Ko | — → 326,0 Ko (dictionnaire anglais en plus) |

Plus gros restes : la coque commune (`AppShell`, 93 Ko gzip, barre du haut, pied de page, ambiance, partagée avec les pages
d'information) et les deux polices (138 Ko). Le script propre à l'accueil pèse 4,9 Ko gzip. Aucun fichier `.wasm` demandé.

## 25. Lot de corrections du 16 décembre : bilan (tâche 17, 17 décembre)

Chaque route ou opération du lot nouvelle ou changée a son banc, mesuré avant et après dans le même conteneur :

| Tâche | Ce qui change | Où |
|---|---|---|
| 3 | `LirePoint` distingue « pas de point » | §18 |
| 4 | trou pendant le rattrapage, acquittement borné, époque lue dans le point | §19 |
| 6 | budget disque des boîtes, purge par lots | §20 |
| 7 | création et point par le WebSocket anonyme | §21 |
| 8 | fenêtre de recherche, fiche sans KeyPackage | §22 |
| 11 | relève des demandes par curseur | §23 |
| 12 | limites revues (acquittement connu, anti-spam par boîte, limites par heure retirées) | §24 |
| 14 | description d'un salon absente : 204 | §24, « Description d'un salon absente » |
| 15 | préparation de l'inscription sans limite | §24, « Inscription » |
| 19 | note dans la file des comptes supprimés (+0,4 ms, `fsync`, accepté) | §24, « Suppression du compte » |
| 18 | accueil sur sa propre entrée (`/` : 478,7 → 292,6 Ko gzip) | §24, « Page d'accueil » |

Sans banc, rien de neuf côté serveur : tâches 1 (Node 26), 2 (copies en clair effacées, site), 5 (transport du site),
13 (verrou d'ouverture : site seulement, la confirmation `reauth` existante sert telle quelle, un test la
vérifie), 16 (écrans du compte), 17 (documents). Tâches 9 et 10 retirées par le tri du 16 décembre : rien à
mesurer. Aucune route n'a été jugée lente ; seule la suppression du compte prend un peu plus de temps, pour une raison
écrite plus haut.

## 26. Étapes WebAuthn plafonnées par groupe (19 décembre, après le lot)

`go test ./internal/compte/ -run '^$' -bench 'BenchmarkEtapeRemplacee' -benchmem`, conteneur de développement
(4 cœurs). Pire cas : table remplie aux trois quarts, groupe (bloc, sorte) au plafond de 60 ; chaque nouvelle étape
remplace la plus ancienne du groupe. Premier essai, plus ancienne cherchée en parcourant toute la table :
349 042 ns/op (écarté : verrou du service tenu 0,35 ms). Retenu, clés de chaque groupe rangées de la plus
ancienne à la plus récente : 814 ns/op, 112 o/op, 1 allocation. Hors plafond, la création d'une étape ne change
pas (aucun parcours de plus).

## 27. Plafond d'octets par jour des boîtes remis, 26 Mo par conversation (19 décembre)

Conteneur de développement (4 cœurs), `-count 3`.

| Banc | Avant | Après |
|---|---|---|
| `limits` `BenchmarkAllowDepotOctets` (prendre puis rendre les octets d'un dépôt de 16 trames, clés HMAC du /64 et du /48) | — (retiré le 16 décembre) | 1 917 / 1 721 / 1 689 ns/op, 1 448 o, 21 allocations |
| `boites` `BenchmarkDeposerPresquePleine` (MaxTrames − 96 trames gardées) | 4 096 : 512 609 / 556 451 / 521 134 ns/op, 116 allocations | 6 288 : 515 627 / 460 982 / 402 841 ns/op, 116 allocations |

Le plafond ajoute moins de 2 µs à un dépôt d'environ 0,5 ms (0,4 %) ; le passage à 6 288 trames par boîte ne change
pas le coût d'un dépôt dans une boîte presque pleine (même requête de compte, indexée).

## 28. `GET /.well-known/security.txt` (20 décembre)

Nouvelle route. `go test ./internal/api -run '^$' -bench SecurityTxt -benchmem -count 3` : 1 085 / 1 121 / 1 104 ns/op,
1 288 o, 11 allocations (enregistreur httptest compris). Texte bâti à chaque requête (date du jour) : rien à gagner
à le garder en mémoire.

## 29. Pseudo libéré gardé 30 jours (20 décembre)

Une requête de plus dans `pseudoPrisTx` (table `pseudos_liberes`, clé primaire) et un `INSERT … SELECT` avant la
suppression d'un compte ou un changement de pseudo. `BenchmarkSupprimer` (2 000 tours, 3 mesures) : avant 1,03 à
1,27 ms, 85 allocations ; après 1,15 à 1,21 ms, 96 allocations. Écart dans le bruit ; rien à corriger.

## 30. KeyPackage déjà donné jamais redonné (20 décembre)

`BenchmarkPoserKeyPackages` (nouveau ; 20 KeyPackages, pire cas : lot reposé après que ses 19 ordinaires ont été
donnés, 3 000 tours, 3 mesures) : avant 0,59 à 0,63 ms (20 KeyPackages réinsérés) ; après 0,51 à 0,53 ms (19
empreintes lues, 1 KeyPackage réinséré, 19 empreintes réécrites). `CleParBoite` : un `INSERT` de 32 octets de plus
dans la transaction qui efface le KeyPackage donné ; pas de banc à part (route à jeton de demande).

## 31. Appareil connu (D42-119, 20 décembre)

`go test ./internal/compte/ -run '^$' -bench 'VerifierAppareil|RecupAppareilConnu|AttendreDemande' -benchmem -count 3`,
conteneur de développement. Bancs neufs :

| Banc | Mesure |
|---|---|
| `BenchmarkVerifierAppareil` (signature ECDSA P-256 vérifiée, ajoutée à inscription/fin, connexion/fin et recup) | 65 à 66 µs, 30 allocations |
| `BenchmarkRecupAppareilConnu` (recup depuis un appareil connu ; signature du banc et mise à jour de `v_r` comprises) | 0,72 à 0,74 ms, 264 allocations |
| `BenchmarkAttendreDemande` (`POST device/wait`, demande en attente ; appelée toutes les 5 s par le nouvel appareil) | 27 µs, 71 allocations |

Le coût ajouté aux trois routes est la vérification de la signature (≈ 66 µs), à côté de la vérification de la
passkey et de la preuve anti-robot déjà faites ; `device/answer` est un geste rare (une écriture). Rien à corriger.

## 32. Squelette de « /s » et scripts en priorité basse (22 décembre)

`s.html` porte le même squelette qu'`app.html` (ambiance et logo), remplacé au montage ; les scripts de ces deux
pages passent en `fetchpriority="low"`. Chromium, Pixel 7 simulé, 1,6 Mbit/s, 150 ms, processeur × 4, 7 passages
alternés avant / après, médiane (min – max), site construit avec le compte :

| Page | Mesure | Avant | Après |
|---|---|---|---|
| lien `/s` | premier affichage | 1 976 ms (1 848 – 2 100) | 744 ms (632 – 864) |
| lien `/s` | bouton « Ouvrir » | 4 536 ms (4 258 – 4 813) | 4 290 ms (4 047 – 5 066), dans le bruit |
| `/send` | premier affichage | 1 832 ms (1 740 – 2 192) | 1 420 ms (1 356 – 1 436) |
| `/send` | écran prêt | 4 105 ms (3 792 – 4 945) | 4 096 ms (3 798 – 5 883), inchangé |

`s.html` passe de 1 990 à 5 000 octets en brotli. Décalage de mise en page inchangé : 0 sur `/send`, 0,141 sur `/s`
(déjà là avant, reste à corriger).

## 33. Version minimale de l'app (24 décembre, D42-155)

Vérification ajoutée à la garde de toute l'API (`server/internal/api/apps.go`). `go test -run '^$' -bench
'VersionMinApp|RouteVersionApp' -benchmem -count 3 ./internal/api/`, Xeon 2,30 GHz, 4 cœurs :

| Banc | ns/op (3 mesures) | B/op | allocs/op |
|---|---|---:|---:|
| `VersionMinApp/a_jour` (la vérification seule) | 71,3 / 59,2 / 71,2 | 0 | 0 |
| `VersionMinApp/ancienne` | 59,6 / 50,0 / 66,5 | 0 | 0 |
| `RouteVersionApp/sans_reglage` (`GET /api/status`, comme avant) | 21 179 / 20 464 / 19 260 | 10 667 | 77 |
| `RouteVersionApp/a_jour` (réglage posé, app à jour) | 21 354 / 20 589 / 23 518 | 10 668 | 77 |
| `RouteVersionApp/refusee` (403 `app_outdated`) | 25 777 / 18 401 / 19 604 | 9 968 | 73 |

Écart sur la route : dans le bruit (≈ 60 ns sur ≈ 20 µs), aucune allocation de plus.

## 34. Boîte fermée (24 décembre, D42-143, D42-150)

`fermee` lue avec la ligne de la boîte dans `Deposer`, `Verifier`, `PoserPoint`, `LirePoint`, `Creer` et `abonner`
(aucune requête de plus) ; l'abonnement lit l'état et s'inscrit sous le verrou de la tranche de la boîte ; nouvelle
demande `0x09` (`fermerPrevenir`). `go test -run '^$' -bench 'BenchmarkDeposer$|DeposerPresquePleine|BenchmarkAbonner$|
Relais4|BenchmarkFermer' -benchmem -count 1 ./internal/boites/`, trois passages alternés avant / après, même
conteneur (4 cœurs), `messagerie.db` sur le disque :

| Banc | Avant, ns/op | Après, ns/op | allocs/op |
|---|---|---|---:|
| `Deposer/1` | 599 728 / 590 972 / 590 984 | 624 058 / 571 337 / 661 155 | 106 → 108 |
| `Deposer/1_avec_point` | 645 767 / 708 406 / 645 154 | 673 850 / 651 336 / 681 514 | 105 → 107 |
| `Deposer/16` | 1 397 192 / 1 286 303 / 1 223 968 | 1 357 233 / 1 428 201 / 1 446 918 | 170 → 172 |
| `DeposerPresquePleine` | 568 705 / 586 540 / 552 285 | 579 976 / 617 881 / 656 356 | 106 → 108 |
| `Relais4/2` (dépôt remis à 2 abonnés) | 624 283 / 607 975 / 572 425 | 604 443 / 676 866 / 712 344 | 114 → 116 |
| `Relais4/200` | 725 249 / 763 545 / 727 145 | 745 423 / 756 539 / 837 190 | 509 → 511 |
| `Abonner` (lecture seule) | 16 194 / 14 109 / 13 606 | 14 966 / 17 057 / 17 678 | 28 → 31 |
| `Fermer` (boîte de 16 trames et un point ; nouveau) | | 1 841 444 / 1 901 014 / 2 077 997 | 51 |

Dépôt : deux allocations de plus (la colonne lue), temps dans le bruit de l'écriture sur disque (≈ 0,6 ms).
Abonnement : une colonne de plus, ≈ 1 à 3 µs. Fermeture : une transaction, geste rare (un blocage). Rien à corriger.

## Identités ajoutées : routes sans session (26 décembre 2026)

`go test -run '^$' -bench 'Identite$' -benchmem -count 3 -benchtime 60x ./internal/annuaire/`, base sur disque :

| Banc (nouveau) | ns/op | allocs/op |
|---|---|---:|
| `CreerIdentite` (jeton vérifié et dépensé, entrée signée) | 921 117 / 1 027 295 / 989 991 | 200 |
| `EcrireIdentite` (sans changement de clé) | 731 172 / 711 756 / 800 993 | 150 |
| `SupprimerIdentite` (20 KeyPackages) | 1 316 336 / 1 318 057 / 1 594 827 | 95 |

Une transaction chacune, comme l'écriture de l'entrée d'un compte (≈ 0,78 ms). Rien à corriger.

## Connexion : option « persistante » retirée (1er janvier 2027)

`go test -run '^$' -bench 'RouteConnexionFin|RouteEtatCompte|BenchmarkSession$|RecupAppareilConnu' -benchmem -count 3`,
avant et après le retrait, machine partagée avec d'autres travaux :

| Banc | Avant | Après | allocs/op |
|---|---|---|---:|
| `RouteConnexionFin` | 1,74 / 1,67 / 1,60 ms | 1,68 / 1,78 / 1,60 ms | |
| `RouteEtatCompte` | 39,9 / 39,9 / 42,3 µs | 35,4 / 34,6 / 57,2 µs | |
| `Session` | 4,68 / 4,79 / 4,83 µs | 4,59 / 4,50 / 4,60 µs | 33 → 30 |
| `RecupAppareilConnu` | 1,09 / 1,14 / 1,02 ms | 1,00 / 0,96 / 1,11 ms | |

La lecture d'une session prend un peu moins de mémoire (1 319 → 1 095 octets) ; les routes ne changent pas au-delà du
bruit. Rien à corriger.
