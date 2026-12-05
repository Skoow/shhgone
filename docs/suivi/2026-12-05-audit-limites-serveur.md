# Audit « rien ne se modifie depuis le navigateur » (5 décembre 2026)

Demande du propriétaire du 4 décembre, point 15. Question posée pour chaque limite : le serveur Go (`server/`) la vérifie-t-il lui-même, de sorte qu'un site modifié, une console de développement ou une requête forgée (curl) ne débloque rien ?

Méthode : lecture des handlers (`server/internal/api/`) jusqu'au service qui décide (`share`, `salon`, `compte`, `paiement`, `limits`), puis recherche du test qui envoie la requête forgée. Là où la preuve n'existait qu'au niveau d'un paquet (pas par HTTP), un test HTTP a été ajouté : `server/internal/api/audit_limites_test.go` (4 tests, écrits le 5 décembre, **pas encore lancés** : consigne du propriétaire ; `go vet ./...` les compile).

Rappel du principe qui rend la plupart des limites sûres : la formule d'un partage ne vient jamais de la requête. Elle vient d'un jeton anonyme vérifié puis dépensé (`jetonDeCreation`, `server/internal/api/handlers_paiement.go:126`) et reste en mémoire côté serveur (`tierOf`). L'offre d'un compte vient des pass rattachés en base (`compte.OffreDuCompte`, `server/internal/compte/parametres.go:38`). Le corps JSON est strict : un champ inconnu (`tier`, `offre`…) donne 400 (`strictKeys`, `server/internal/api/api.go:916`). L'adresse du client ne vient que du pair TCP, ou de `X-Shh-Client-IP` posé par Caddy derrière le proxy ; `X-Forwarded-For` n'est jamais lu (`server/internal/api/clientip.go:35`).

Légende de l'état : **serveur** = imposée par le serveur et prouvée ; **en cours** = modifiée en parallèle par un autre agent, non touchée ici ; **impossible** = le serveur ne peut pas l'imposer (dit honnêtement, avec la conséquence) ; **site seul** = seul le site l'impose.

## 1. Partages

| Limite | Valeur (serveur) | Où le serveur la vérifie | Test qui le prouve | État |
|---|---|---|---|---|
| Taille max d'un partage | Gratuit 2 Gio, Plus 10 Gio, Pro 20 Gio (paliers) | `share/tier.go:33` `MaxBucket`, `tier.go:75` `bucketAllowed` ; création `share/service.go:601` `Validate` (et `CreateMaxBucket` 400, `service.go:598`) ; agrandissement `share/draft.go:205` ; finalisation `service.go:634` `ValidateFinalizeTier` | `share/tier_test.go` (paliers par formule) ; `api/audit_limites_test.go:TestAuditPartageGratuitForge` (palier payant sans jeton à la création et au grow : 400) ; `api/jetons_go_test.go:TestMalveillantPayerPlus` (au-delà de 10 Go en Plus : 400) | serveur |
| Taille réservée d'avance | 3 segments au-delà du dernier reçu | `share/draft.go:153` `growLimit` | `api/draft_test.go:TestDraftAmplificationRefused`, `TestDraftGrowDebitsQuota` | serveur |
| Durée max | Gratuit 1, 6, 12, 24 h ; Plus + 2 et 3 j ; Pro + 7 j | `share/tier.go:52` `TTLAllowed`, appelé par `service.go:635` | `api/jetons_test.go:TestPartagePayantParJeton` (Plus à 7 j, gratuit à 2 j : 400) ; `api/audit_limites_test.go:TestAuditPartageGratuitForge` (gratuit à 2, 3, 7 j, 25 h, 0, -1 : 400) | serveur |
| Ouvertures au plus | 10 pour toutes les offres (D42-90) | `share/service.go:626` `MaxOpens`, vérifié `service.go:635` | `api/jetons_test.go:TestPartagePayantParJeton` (11 et 20 refusés en Gratuit, Plus, Pro) ; `api/api_test.go:TestCreateConflictAndFinalizeV2` ; `api/audit_limites_test.go:TestAuditPartageGratuitForge` (0, -1, 11, 100) | serveur |
| Retours d'une même ouverture | 20 | `share/grant.go:29` `MaxReopens` | `api/grant_test.go:TestGrantHTTP` | serveur |
| Partages gratuits par jour | **Retiré** (D42-104, 5 décembre) : seuls les octets du jour comptent ; avant : 3 par connexion, 10 par /48 | `limits/limits.go:25`, vérifié `limits.go:509` (`begin`) | `api/api_test.go:TestCreateQuota` ; `limits/limits_test.go` ; `api/audit_limites_test.go:TestAuditAdresseForgee` (adresse forgée par `X-Forwarded-For` ou `X-Shh-Client-IP` : ignorée) | serveur (jour UTC : **minuit à Paris en cours**) |
| Octets gratuits par jour | 4 Gio par connexion, 12 Gio par /48 (D42-104 ; 6 Gio avant) ; plus de nombre de partages par jour | `limits/limits.go:27`, `begin` `limits.go:513`, `Receive` `limits.go:630`, `Reserve` `limits.go:683` | `api/draft_test.go:TestDraftReceivedBytesQuota`, `TestDraftGrowDebitsQuota`, `TestGrowQuotaNeverBelowDisk` | serveur |
| Octets payants par jour | Plus 40/80 Gio, Pro 100/200 Gio (connexion, /48) | `limits/limits.go:32` (`octets`, `begin`) | `limits/limits_test.go` | serveur |
| Envois en préparation à la fois | 2 par connexion, 6 par /48 | `limits/limits.go:56`, vérifié `limits.go:529` | `api/api_test.go:TestCreateQuota` ; `api/audit_limites_test.go:TestAuditAdresseForgee` | serveur |
| Octets abandonnés par jour | 12 Gio par connexion, 24 Gio par /48 | `limits/limits.go:59`, `begin` | `limits/limits_test.go` | serveur |
| Quota mensuel Plus et Pro | 1 024 et 3 072 jetons de 100 Mio (100 et 300 Go) par période | `paiement/jetons.go:339` `prendreDuJour` (réserve `paiement/offres.go:75`) ; émission par jour `jetons.go:61` (320 et 640) ; 50 par demande `jetons.go:55` | `api/jetons_go_test.go:TestMalveillantEmissionMensuelle` ; `paiement/jetons_test.go:TestJetonsRefus` | serveur (**jetons à 10 Mo, D42-97, en cours**) |
| Taille payée par jetons | 1 jeton par 100 Mio envoyés ; 402 au-delà | `share/service.go:332` `payeJusqua` ; `share/service.go:355` `Payer` ; handler `api/handlers_share.go:681` | `api/jetons_go_test.go:TestMalveillantPayerPlus`, `TestMalveillantFinSansPayer`, `TestJetonsParTranches` | serveur (**D42-97 en cours**) |
| Jeton anonyme forgé, altéré, rejoué, d'une autre offre, expiré | refusé (400), le vrai jeton n'est pas brûlé | `paiement/jetons.go:260` `Depenser` (type, défi, clé du jour ou de la veille, signature RSA aveugle, `INSERT OR IGNORE` sur l'empreinte `jetons.go:292`) | `paiement/jetons_test.go:TestJetonsEmissionDepense`, `TestJetonsRefus` ; `api/jetons_test.go:TestPartagePayantParJeton` (rejoué) ; `api/jetons_go_test.go:TestMalveillantPayerPlus` (forgé, autre offre, double, rejoué) ; `api/audit_limites_test.go:TestAuditJetonAltere` (un bit changé dans le nonce, le défi, la clé ou la signature ; tronqué ; clé d'avant-hier) | serveur |
| Formule forgée dans le corps | refusée | JSON strict `api/api.go:916` | `api/audit_limites_test.go:TestAuditPartageGratuitForge` (`tier`, `offre`, `ttl_hours`, `max_opens` à la création) | serveur |
| Anti-robot à la création | preuve ALTCHA à usage unique, liée à l'heure d'affichage signée | `api/handlers_share.go:74` `antiRobot`, appelé `handlers_share.go:125` pour **toute** création, payante comprise | `api/api_test.go:TestCreateRefusals` ; `api/antirobot_test.go` | serveur |
| Mots de passe faux | 5, puis le partage est détruit | `share/service.go:62` `maxAttempts` | `api/api_test.go:TestFifthBadPasswordIsNotFound` | serveur |
| Plafond de sortie (octets servis) | par partage (`EgressMax`) et par ouverture (`ReadBudget`) | `share/budget.go:26`, `budget.go:93` | `api/egress_test.go:TestFailEgressLimit` ; `api/transfers_test.go:TestDownloadBudget` | serveur |
| Débit des requêtes | 60 par min et par connexion, 600 par /48 ; segments 1 500 par min | `limits/limits.go:753` `AllowRequest`, `limits.go:775` `AllowSegment` | `api/api_test.go:TestRateLimit`, `TestSegmentRateLimit` | serveur |
| Signalement d'un partage | compté une fois par ouverture et par connexion | `share/report.go:132` `ReportDe` | `api/signaler_test.go`, `api/hardening_test.go` | serveur |
| Éléments par partage | 200 | aucun : le manifeste est chiffré, le serveur ne voit pas le nombre d'éléments | — | **impossible** (et sans enjeu : la taille, elle, est bornée) |
| Durée d'une capture vidéo ou d'un vocal sur la page d'envoi | 5 min et 30 min | aucun : c'est un fichier du partage | — | **site seul**, sans enjeu pour le serveur : la taille et les quotas bornent tout |

## 2. Salons

| Limite | Valeur (serveur) | Où le serveur la vérifie | Test qui le prouve | État |
|---|---|---|---|---|
| Compte exigé pour créer | session valable (SHH_COMPTES=1) | `api/handlers_salon.go:171` `sessionCreation` | `api/salon_compte_test.go:TestCreationSansSessionRefusee` ; `api/salon_offre_test.go:TestSalonsPayantsHTTP` (session forgée : 401) | serveur |
| Salons ouverts à la fois | Gratuit 1, Plus 5, Pro 10 | `salon/manager.go:529` `palierCreationLocked` (compte en base, offre des pass rattachés) | `api/salon_compte_test.go:TestPalierGratuitHTTP`, `TestSalonGratuitHTTP` ; `api/salon_offre_test.go:TestSalonsPayantsHTTP`, `TestSalonsPlusOuvertsHTTP` (jeton forgé : rien), `TestSalonsOffreEchueHTTP` ; `api/audit_limites_test.go:TestAuditSalonOffreForgee` (champ d'offre au corps, `X-Shh-Pass`, jeton forgé) | serveur |
| Places par salon | Gratuit **4**, Plus 10, Pro 10 ; plafond technique 10 | création `salon/manager.go:422` `Valide` et `manager.go:537` ; réglages `salon/reglages.go:221` ; entrée `manager.go:798` (`ErrFull`) | `api/salon_compte_test.go:TestPalierGratuitHTTP` (5 places, réglages compris) ; `api/salon_test.go:TestCreerSalonGelEtFormat` (11) ; `api/salon_reglages_test.go:TestReglagesPlacesHTTP` ; `api/salon_ws_test.go:TestWSPlaces` ; `api/audit_limites_test.go:TestAuditSalonOffreForgee` | serveur (**20 places en cours**) |
| Durée d'un salon | 1, 6, 12 ou 24 h | `salon/manager.go:423` `Valide` ; palier `manager.go:537` | `api/salon_test.go:TestCreerSalonGelEtFormat` ; `api/audit_limites_test.go:TestAuditSalonOffreForgee` (Pro à 2 j, 7 j, 25 h : 400) | serveur |
| Nouvelle durée (renouvellement) | Plus et Pro seulement (offre du compte ou jeton anonyme dépensé), preuve anti-robot, 5 par jour et par connexion | `api/handlers_salon.go:358` `reglages` (402 `offre_requise` `handlers_salon.go:437`) | `api/salon_reglages_test.go:TestRenouvelerReserveAuxOffresHTTP`, `TestRenouvelerHTTP`, `TestRenouvelerQuotaHTTP` | serveur |
| Créations par jour | anti-robots : 5 par connexion, 15 par /48 (compte gratuit) ; aucune pour Plus et Pro | `limits/limits.go:807` `AllowSalonCreate`, appelé `api/handlers_salon.go:194` | `api/salon_test.go:TestCreerSalonQuota` ; `api/salon_compte_test.go:TestSalonGratuitHTTP` | serveur (**D42-100, salons par jour et par compte, en cours**) |
| Anti-robot à la création | exigé pour **toute** création, Plus et Pro compris | `api/handlers_salon.go:184` | `api/salon_test.go:TestCreerSalonSansCaptcha` ; `api/antirobot_test.go:TestAntiRobotSalonFausseReutiliseeEchue` | serveur (voir la remarque R5) |
| Entrées | 20 par heure et par connexion, 60 par /48 | `limits/limits.go:866` `AllowJoin` | `api/salon_test.go:TestRejoindreLimite` | serveur |
| Mots de passe faux | 10 par salon, 3 par connexion puis anti-robot | `salon/manager.go:39` `maxEssais`, `salon/essais.go:31` | `api/salon_test.go:TestRejoindreFaux`, `api/antirobot_test.go` ; `salon/redteam*_test.go` | serveur |
| Pièces jointes : taille | 500 Mio par pièce (palier 8 000), 2 Gio par salon ; vocal : paliers 1, 16, 80 et réserve du siège | `salon/pieces.go:90` `PalierValide`, `pieces.go:40` `Budget`, `pieces.go:298` réserve vocale | `api/salon_pieces_test.go:TestPieceEnvoiLecture` (16 385 et vocal 160 : 400), `TestQuotasPieces`, `TestOnzePieces` ; `salon/pieces_test.go` | serveur |
| Pièces : nombre, réécriture, lecture | 120 par heure et par siège ; 2 × la taille écrite ; budget de lecture et plafond de sortie par pièce | `salon/pieces.go:62`, `pieces.go:66`, `pieces.go:83` `SortieMax` | `api/salon_pieces_test.go:TestLectureBudget`, `TestLecturePlafondDeSortie`, `TestSegmentsPiecesHorsLimite` | serveur |
| Trames WebSocket | 480 par min et par connexion, 960 par /48 ; 60 par siège | `limits/limits.go:901` `AllowFrame` ; `salon/limites.go` | `api/salon_ws_test.go:TestMessageTropGrand`, `TestTrameMauvaiseTaille` ; `salon/redteam_dos_test.go` | serveur |
| Signalement d'un salon | une fois par salon | `api/handlers_salon.go:608` | `api/salon_signaler_test.go:TestSignalerUneFoisParSalon`, `api/salon_detruire_test.go:TestDetruireSignalementUneFoisParSalon` | serveur |

## 3. Appels

| Limite | Valeur (serveur) | Où le serveur la vérifie | Test qui le prouve | État |
|---|---|---|---|---|
| Appels gratuits relayés | 2 min par salon, puis 30 min d'attente | `salon/appels.go:111` `AppelGratuit` ; identifiants TURN valables jusqu'à la fin de la fenêtre `api/handlers_salon_appel.go:150` ; le relais ferme l'allocation à l'échéance (`deploy/shhcheck/turn.go:246` `armer`) | `api/salon_appel_test.go:TestAppelGratuit` ; `salon/appels_test.go:TestAppelGratuitFenetre` ; `deploy/shhcheck/turn_test.go` | serveur, pour les appels **par le relais** |
| Appels sans limite (Plus, Pro) | jeton anonyme dépensé, droit du siège jusqu'à la fin du salon | `api/handlers_salon_appel.go:169` `ouvrirAppelPaye` | `api/salon_appel_test.go:TestAppelReserveAuxOffres`, `TestAppelOuvertParUnJeton`, `TestAppelJetonRefuse` | serveur, pour les appels par le relais |
| Demandes d'identifiants | 20 par heure et par membre | `api/handlers_salon_appel.go:110` `AllowAppel` | `api/salon_appel_test.go:TestAppelLimite` | serveur |
| Relais lui-même | 60 allocations, 2,5 Mbit/s chacune ; seulement vers une autre allocation du relais | `deploy/shhcheck/turn.go:384` à `400`, `turn.go:262` `permis` | `deploy/shhcheck/turn_test.go` | serveur |
| Appels directs (pair à pair, sans relais) | réservés Plus et Pro côté site | **aucun** | — | **impossible** (R1) |

## 4. Compte

| Limite | Valeur (serveur) | Où le serveur la vérifie | Test qui le prouve | État |
|---|---|---|---|---|
| Anti-robot d'inscription, de connexion, de récupération | preuve ALTCHA | `api/handlers_compte.go:268` et suivants | `api/antirobot_test.go:TestAntiRobotInscriptionDebut`, `TestAntiRobotConnexionFin`, `TestAntiRobotRecup` | serveur |
| Comptes créés | 500 par jour (SHH_COMPTES_JOUR), 10 000 au total | `compte/inscription.go:60` | `api/passkey_test.go:TestPlafondJour` | serveur |
| Passkeys et enveloppes | 10 passkeys, 4 enveloppes par passkey | `compte/service.go:210`, `service.go:212`, `compte/passkeys.go:146` | `api/passkey_test.go:TestLimitesPasskeyHTTP` ; `api/passkeys_compte_test.go:TestEnveloppesHTTP` | serveur |
| Sessions | 20 par compte (les plus anciennes fermées) | `compte/sessions.go:35` | `compte/` (tests des sessions) | serveur |
| Pseudo : forme, réservés, interdits, unicité | 2 à 24 caractères ASCII ; listes `reserves.txt`, `interdits.txt` | `compte/pseudo.go:120` `EmpreintePseudo`, `pseudo.go:144` `PseudoExactForme` | `api/passkey_test.go:TestPseudoReserveAEtape` ; `api/compte_test.go:TestParcoursCompteHTTP` | serveur, **pour un client honnête** (R2) |
| Changement de pseudo | 1 par 123 jours (3 par an) | `compte/service.go:465` `PseudoEcart`, `service.go:492` | `api/compte_test.go:TestParcoursCompteHTTP` (2e changement : 429) ; `compte/bannir_test.go` | serveur |
| Vérification du pseudo d'un invité | 30 par heure et par connexion | `limits/limits.go:876` `AllowPseudoInvite` | `api/compte_test.go:TestParcoursCompteHTTP` (31e : 429) | serveur |
| Pseudo affiché dans un salon | aucun contrôle possible | — | — | **impossible** (R2) |
| Code d'accès (verrou de l'appareil) | 4 chiffres, attente après des échecs | aucun : tout est sur l'appareil, rien n'est envoyé | — | **impossible** (R3) |

## 5. Paiement et accès offert

| Limite | Valeur (serveur) | Où le serveur la vérifie | Test qui le prouve | État |
|---|---|---|---|---|
| Commandes | 10 par heure et par connexion, 30 par /48 ; compte exigé (D42-65) | `limits/limits.go:886` `AllowCommande` ; `api/handlers_paiement.go:268` (anti-robot) | `api/paiement_test.go:TestPaiementCommandesLimitees`, `TestPaiementCommandeRefus` ; `api/compte_pass_test.go:TestCommandeExigeUnCompteEtRattacheLePass` | serveur |
| Webhook du prestataire | signature vérifiée, rejeu refusé, 600 par min | `paiement/oxapay.go` ; `limits/limits.go:765` | `api/paiement_test.go:TestPaiementWebhookSignatureEtRejeu` ; `api/webhook_places_test.go` | serveur |
| Accès offert | seulement depuis l'écouteur d'administration (SHH_ADMIN_LISTEN, jeton d'administration) ; aucune route `/api/` | `cmd/shhdrop/admin_serve.go:58`, `admin_serve.go:105` | `adminui/offerts_test.go` ; `cmd/shhdrop/admin_serve_test.go` ; `api/offert_test.go:TestAccesOffertCommeUnPassPro` | serveur |
| Paiement fermé (« Bientôt ») | aucun jeton accepté sans service de paiement | `api/handlers_paiement.go:131` | `api/jetons_test.go:TestJetonSansPaiement` ; `api/salon_appel_test.go:TestAppelSansPaiement` | serveur |

## 6. Remarques (gravité, endroit, problème, correction)

**R1, moyenne : appels directs et appels gratuits hors relais.** Endroit : `web/src/salon/appel.ts:627` (`iceTransportPolicy: "relay"`) et toute la logique des droits d'appel. Problème : la signalisation d'un appel passe par les messages du salon, chiffrés de bout en bout ; le serveur ne la voit pas. Un client modifié peut mettre `iceTransportPolicy: "all"`, utiliser n'importe quel serveur STUN public et appeler en pair à pair, sans demander d'identifiants au serveur. Ni la limite gratuite de 2 min, ni la réservation des appels directs à Plus et Pro ne peuvent alors être imposées : **aucun serveur ne peut limiter un échange qui ne passe pas par lui**. Ce qui reste vrai : le serveur ne paie que les appels relayés, et ceux-là sont bornés (fenêtre gratuite, jeton, 60 allocations). Le participant qui fait cela montre son adresse IP à l'autre (c'est son choix, pas une fuite du serveur). Correction : aucune côté serveur. Écrire sur la page des offres et dans les conditions que la limite porte sur les appels relayés par Shhdrop, et ne pas présenter « appels directs » comme un avantage que le serveur garantit.

**R2, moyenne : pseudo.** Endroit : `server/internal/compte/pseudo.go:113` à `130` (limite déjà notée « §21.5 »). Problème : le serveur reçoit `p_canon` du client sans le recalculer depuis le pseudo affiché. Un client modifié peut inscrire le pseudo affiché `admin` avec un `p_canon` libre et sans rapport : réservés, interdits et unicité ne valent que pour les clients honnêtes. De plus, dans un salon, le pseudo de chacun circule chiffré par MLS : le serveur ne peut rien vérifier, et un client modifié peut y afficher le pseudo d'un autre compte (usurpation dans un salon). Correction proposée, à valider : (1) le pseudo n'admet plus que de l'ASCII (`PseudoExactForme`) ; le serveur peut donc recalculer lui-même la forme canonique (minuscules, séparateurs retirés, `0`→`o`, `1`/`i`→`l`, `m`→`rn`, et les autres correspondances ASCII du squelette UTS #39 du moteur) et exiger l'égalité avec `p_canon`, prouvée par les vecteurs communs `engine/vectors/compte-v3.json`. Non fait ici : sans lancer ces vecteurs, un écart avec le moteur bloquerait des inscriptions légitimes. (2) Pour le salon, seul un pseudo attesté (signé par le serveur pour la session du compte, vérifié par les autres membres) l'empêcherait ; c'est un choix de conception à faire par le propriétaire (le serveur apprendrait alors quel compte entre, mais pas dans quel salon si l'attestation ne porte pas le salon).

**R3, moyenne : code d'accès de l'appareil.** Endroit : `web/src/salon/verrou.svelte.ts:1`, `web/src/storage/verrou.ts`. Problème : 4 chiffres, compteur d'échecs et attente gardés sur l'appareil. Quelqu'un qui a le navigateur ouvert et ses outils de développement peut remettre le compteur à zéro et essayer les 10 000 codes. Le serveur ne peut rien imposer : le code ne lui est jamais envoyé (choix de confidentialité). Correction : le dire sur la page Sécurité (« protège d'un regard rapide sur un appareil prêté, pas d'une personne qui a l'appareil et du temps ») ; proposer en option un code plus long ou Face ID seul.

**R4, faible : fenêtre d'appel gratuit perdue au redémarrage.** Endroit : `server/internal/salon/appels.go:11` (en mémoire seulement). Problème : un redémarrage du serveur remet à zéro l'attente de 30 min d'un salon. Effet limité (un redémarrage par mise à jour). Correction : aucune nécessaire ; à garder en mémoire pour ne pas écrire d'heures d'appel sur disque.

**R5, faible (texte) : anti-robot des salons payants.** Endroit : `docs/suivi/reprise.md`, D42-100 (« aujourd'hui Plus et Pro en sont dispensés pour les salons »). Problème : le code exige déjà la preuve anti-robot pour toute création de salon, payante comprise (`server/internal/api/handlers_salon.go:184`) ; Plus et Pro ne sont dispensés que de la limite de 5 créations par jour et par connexion (`handlers_salon.go:193`). Correction : corriger la phrase de D42-100 pour que l'agent qui code D42-100 ne cherche pas une dispense qui n'existe pas.

**R6, faible (écart de valeur) : places des salons.** La demande d'audit dit « 10 pour toutes les offres » ; le serveur donne aujourd'hui **4 en Gratuit** et 10 en Plus et Pro (`server/internal/compte/parametres.go:28`). Le passage à 20 places est en cours dans un autre travail ; vérifier que Gratuit y est bien aligné et que `limits.test.ts` suit.

**R7, faible (configuration) : salons sans comptes.** Endroit : `server/internal/api/handlers_salon.go:170`. Problème : avec `SHH_SALONS=1` et `SHH_COMPTES=0`, aucun palier d'offre ne s'applique (10 places pour tous, plusieurs salons ouverts, seule la limite par connexion reste). La production a `SHH_COMPTES=1` (`deploy/compose.yaml`). Correction proposée : que la configuration refuse `SHH_SALONS=1` sans `SHH_COMPTES=1` hors tests, ou que `shhcheck` le signale.

**En cours ailleurs, non codé ici** : D42-97 (jetons à 10 Mo), D42-100 (salons créés par jour et par compte), 20 places par salon, jour compté à minuit à Paris (aujourd'hui minuit UTC, `server/internal/limits/limits.go:4`).

## 7. Aucune limite imposée par le site seul

Hors R1 à R3 (impossibles par construction) et les deux limites sans enjeu de la §1 (éléments par partage, durée d'une capture), aucune limite d'offre ou de service n'a été trouvée qui ne soit vérifiée que par le site. Rien n'a donc été corrigé côté serveur.

## 8. Tests à lancer

```
cd server
go test -race -run 'TestAudit' ./internal/api/
go test -race ./...
```

Les quatre tests ajoutés : `TestAuditPartageGratuitForge`, `TestAuditJetonAltere`, `TestAuditAdresseForgee`, `TestAuditSalonOffreForgee` (`server/internal/api/audit_limites_test.go`).
