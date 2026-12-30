# Essai de charge du serveur (30 décembre 2026)

Demande du propriétaire : ce qui compte est le nombre de requêtes **en même temps**, toutes tâches confondues ; trouver ce
qui bloque et accélérer, sans rien retirer à la sécurité ni à la confidentialité.

Suite, avec des gains de plus et la machine visée : `2026-12-31-essai-de-charge-suite.md`.

## 1. En bref

- **Avant** : le serveur cassait dès **200 messages par seconde** (1,3 s d'attente médiane pour un dépôt), parce qu'une seule
  file sur la base des conversations relisait des points de 64 Kio, puis attendait le disque à chaque écriture.
- **Après** : **600 messages par seconde** sans peine avec toutes les autres tâches autour (4 à 15 ms de médiane), et
  **environ 1 000 au plus** : là, le processeur (2 cœurs) manque et l'attente dépend de l'état de la machine.
- Au retour d'une panne de réseau, 3 000 téléphones sont à jour en 2 à 2,5 s (avant : 31 à 60 s, sur machine en partie occupée).
- Essayé jusqu'à 3 600 téléphones connectés, pas plus : limite de la machine d'essai (§6).

## 2. Méthode

- Serveur lancé en local, base jetable de 50 000 comptes, 3 000 téléphones de 10 conversations chacun, chaque conversation
  avec un point de reprise de 64 Kio. Serveur tenu sur 2 cœurs (`taskset -c 0,1`), générateur sur les 2 autres (80 % d'un
  cœur au plus, donc pas le goulot), `GOMEMLIMIT` de 3 600 Mio.
- **Aucune limite changée**, sauf les comptes créés par jour et au total (`SHH_COMPTES_JOUR`, `SHH_COMPTES_MAX`, réglages
  prévus). Chaque téléphone a son adresse simulée (un /48 par téléphone, `X-Shh-Client-IP`, comme derrière Caddy). Preuve de travail,
  jetons anonymes et écriture sur le disque avant chaque accusé sont réels.
- Pour M messages déposés par seconde, en même temps : « vu » M/2, volatils M/2, accusés ; compte lu M/10 ; coffres lus M/20
  et écrits M/20 ; suggestions M/10, recherches M/25, fenêtres M/50 ; demandes relevées M/10 et déposées M/100 ; boîtes
  créées, points lus, points posés, identifiants du relais d'appel : M/100 chacun ; fichiers de 256 Kio déposés puis lus
  M/50 ; lots de 10 jetons M/200 ; inscriptions et connexions M/100 ; reconnexions M/20 ; tableau de bord toutes les 5 s.
- Paliers de 20 à 60 s, profils pprof (processeur, mémoire, verrous, attentes) à chacun.
- **Disque lent simulé** : 2 ms ajoutées à chaque `fsync` par `strace -D -f --seccomp-bpf -e trace=fsync,fdatasync
  -e inject=fsync,fdatasync:delay_enter=2000`. Le disque d'essai répond en 0,2 ms, bien mieux qu'un disque ordinaire.
- Le générateur est `server/cmd/shhdrop/charge_test.go` (étiquette `charge` : jamais dans la CI ni dans le serveur), gardé pour
  l'essai sur la vraie machine.

## 3. Avant et après

3 000 téléphones, mêmes réglages, disque rapide. Temps en ms. Plages : plusieurs passages.

| | Avant | Après |
|---|---|---|
| Ouverture de l'app par tous à la fois : tous à jour | 22,4 s | 1,5 à 1,7 s |
| Dépôt à 100 messages/s, p50 / p99 | 4,8 / 141 | 2,0 / 11 |
| Dépôt à 200/s | 1 303 / 7 693 (**rupture**, 185/s tenus) | non mesuré seul (mieux que la ligne suivante) |
| Dépôt à 300/s | 5 462 / 19 361 (186/s tenus) | 2,1 à 3,2 / 15 à 45 |
| Dépôt à 600/s | non essayé | 4 à 15 / 39 à 124 |
| Dépôt à 1 000/s | non essayé | **limite** : de 27 / 162 à la rupture (1 175 / 5 441, 812/s tenus) selon le passage |
| Compte lu à 100/s, p99 | 488 | 5 |
| Tableau de bord, p50 | 450 à 560 (100 à 300/s) | 78 à 129 (600/s) |
| Une reconnexion pendant la charge, p50 | 26 à 100/s ; plus de 20 s à 200/s | 2 à 4 à 600/s |
| Mémoire, 3 000 téléphones sous charge | 340 à 380 Mio | 350 à 400 Mio |

Disque lent (2 ms), dépôt, p50 / p99 : une écriture par message (rowid seul corrigé), 100/s au plus et 4 s d'attente dès
150/s ; après, 9 / 41 à 600/s et 27 à 225 / 120 à 2 881 à 1 000/s (limite). C'est là que le regroupement compte le plus.

Retour après une panne : 2,0 s, et 2,5 s juste après une surcharge à 1 300/s. Machine prise par d'autres programmes : 4,4 s,
et une fois 83 s, avec un téléphone sur 3 000 au-delà des 60 s d'attente du générateur.

Au repos : 3 000 téléphones prennent 5 à 8 % d'un cœur, environ 80 Kio et 4 goroutines chacun.

## 4. Corrections, une cause à la fois

| Cause | Correction | Effet mesuré |
|---|---|---|
| SQLite relit la ligne entière à chaque comparaison de clé d'une table `WITHOUT ROWID` : 64 Kio par boîte croisée, coffres entiers par compte croisé | `boites` et `comptes` en table ordinaire, **rowid tiré au hasard** : l'ordre des lignes ne dit toujours pas l'ordre des créations | ouverture de 3 600 téléphones 22,6 → 7,8 s |
| Un `fsync` par écriture, l'une après l'autre | écritures arrivées ensemble validées ensemble (`store.Lots`) ; **l'accusé part toujours après le `fsync`** ; une demande refusée ne défait que la sienne | dépôt à 600/s : p50 4,6 s → 3,6 ms |
| Chaque requête SQL analysée à chaque fois | requêtes préparées gardées | rupture de 942/s à plus de 1 200/s |
| Les lectures attendaient l'écriture en cours | connexions de lecture à part, qui ne peuvent pas écrire (`store.Lecture`), pour les deux bases | ouverture 5,9 → 1,4 s, avec l'abonnement direct |
| Un abonnement sans rien à rattraper relisait la base | il passe en direct aussitôt | (même mesure) |
| 256 verrous pour toutes les conversations, tenus pendant l'attente du disque | 65 536 verrous (1 Mio) | reconnexion à 1 300/s : p50 288 à 1 559 → 8 à 12 ms |
| Purge quotidienne par lots de 10 000 trames : tout dépôt attend | lots de 1 000 | pause ≈ 290 → ≈ 28 ms, durée totale égale |
| L'échéance de lecture d'un corps restait armée : passée pendant une réponse longue, elle annulait la requête, **puis la suivante de la même connexion**, donc celle d'une autre personne derrière Caddy (rares erreurs 500) | échéance levée une fois le corps lu ; elle protège toujours la lecture (tests du client lent au vert) | défaut reproduit par un test, disparu |

Tests écrits d'abord et vus échouer, sauf pour le passage de `comptes.db` aux lectures à part : simple remplacement, couvert
par les tests existants. Vérifié sur le code final : `go vet`, `go test ./...`, `-race` des paquets touchés, essais de bout
en bout du site, moteur contre le vrai serveur, essais de bases, d'intégrité et de restauration de `deploy/`.

## 5. Essayé sans rien trouver, ou écarté

- **Clients qui ne lisent plus** (300 sur 3 000) : aucun effet sur les autres.
- **Requêtes sans index** : aucune sur un chemin fréquent. Balayages restants : démarrage, purges et tableau de bord.
- **Mémoire** : elle redescend après la charge (240 à 365 Mio), le journal SQLite revient à 0. Aucun vidage raté avec les lecteurs à part.
- Écarté : regrouper aussi les écritures de `comptes.db` (peu nombreuses, ne limitent rien) ; `fermee` avant `point` dans
  `boites` (sans objet : le point est sorti de la table le 31) ; un minuteur commun aux connexions (2 % d'un cœur par 1 000 téléphones).

## 6. Limites de cet essai

- **Machine partagée** : d'autres programmes ont occupé 2 à 3 cœurs par moments. Leur part a été relevée pendant les derniers
  passages, et le tableau du §3 ne garde que ceux où elle était faible, sauf la ligne à 100/s « après » et les essais du
  disque lent, faits avant ce relevé. Les gains par cause (§4) viennent aussi d'avant : leur ordre de grandeur
  compte, pas le chiffre exact.
- Les mêmes réglages donnent, d'un passage calme à l'autre, 27 ms ou la rupture à 1 000/s : ne pas compter dessus.
- 20 000 descripteurs au plus ici, donc **3 750 téléphones** au plus. Au-delà, rien n'est prouvé.
- Générateur et serveur sur la même machine : ni vrai réseau, ni TLS, ni Caddy.
- 50 000 comptes ; une base bien plus grosse que la mémoire n'a pas été essayée.

## 7. Risques restants

| Gravité | Où | Problème | Proposition |
|---|---|---|---|
| Moyenne | `comptes.db`, `messagerie.db` | le schéma de départ change sans changer de numéro (24 et 4), comme les autres changements du jour, car il n'est pas encore en ligne. Une base d'essai ou de préproduction déjà créée à ces numéros refuserait toute inscription et toute conversation nouvelle | la recréer ; ne plus toucher au schéma sans monter le numéro après la mise en ligne |
| Moyenne | places des téléphones (`limits/slots.go`) | après une coupure, l'ancienne connexion morte garde sa place 45 s au plus : au-delà de 80 % des places prises, une part des retours reçoit « occupé » (503) et doit réessayer | garder de la marge ; alerter à 70 % des places |
| Faible | `compte.Agregats` | parcourt tous les comptes : ≈ 70 ms pour 50 000, donc ≈ 1,4 s pour un million, à chaque relevé du tableau de bord ouvert (ne bloque plus personne) | garder le résultat une minute au-delà de 200 000 comptes |
| Faible | jetons anonymes | leur signature RSA prend ≈ 20 % du processeur à la rupture | rien pour l'instant |
| Faible | `docs/suivi/essais-serveur-reel.md` | cite `charge.test.ts`, qui n'existe plus | corriger la page |

## 8. À mesurer sur le vrai modèle de serveur

1. Temps d'un `fsync` sur le volume chiffré (p50, p99) : c'est lui qui fixe l'attente d'un message.
2. Le palier de rupture, générateur sur une **autre** machine, à travers Caddy et TLS.
3. 10 000 puis 20 000 téléphones connectés (plafond du code : 20 000, ou 20 % de `GOMEMLIMIT` à 64 Kio chacun), puis une
   coupure de tous et leur retour.
4. La purge de minuit avec une vraie semaine de messages.
