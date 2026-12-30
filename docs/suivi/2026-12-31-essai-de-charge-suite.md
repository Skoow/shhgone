# Essai de charge, suite : monter en charge sur le serveur loué (31 décembre 2026)

Suite de `2026-12-30-essai-de-charge.md` (même générateur, mêmes 3 000 téléphones et même mélange de tâches). Machine visée :
Xeon E-2236 (6 cœurs, 12 fils), 32 Go, 2 × 512 Go NVMe en miroir logiciel, 1 Gbit/s.

## 1. En bref

- **Le frein était l'écriture unique des conversations** : chaque message relisait le point de reprise (64 Kio) de sa
  conversation. Sorti de la table, l'écriture seule tient **1 500 à 1 800 → 3 000 à 5 100 messages par seconde**.
- **De bout en bout, sur 2 cœurs** : 1 000 messages/s passent maintenant dans trois passages sur quatre (avant : aucun sans
  retard) ; 1 400/s seulement quand la machine est calme.
- Rien n'est retiré à la durabilité : l'accusé part toujours après l'écriture sur le disque.
- Sur la machine visée, **rien n'a été mesuré**. Estimation prudente : 3 000 messages/s et 20 000 téléphones (§5).

## 2. Ce qui a été gardé

| Changement | Mesure isolée | Avant | Après |
|---|---|---|---|
| Point de reprise dans `morceaux_point`, hors de `boites` | écriture seule, 300 demandeurs, 3 passages alternés | 1 582 à 1 751 msg/s ; 443 à 483 µs de processeur par message | 3 339 à 5 145 msg/s ; 208 à 241 µs |
| Point de contrôle automatique tous les 32 Mio (avant : 4) | même banc, chaque `fsync` retardé de 2 ms, 4 passages | 2 243 à 2 945 msg/s | 2 753 à 3 656 |
| | chaque `fsync` retardé de 8 ms, 4 passages | 1 713 à 1 806 msg/s | 2 077 à 2 649 |
| Ping sans goroutine permanente, veille toutes les 5 s (avant : 1 s) | 3 000 téléphones inactifs, 2 passages | 4 à 6 % d'un cœur, 4 goroutines par téléphone | 2 %, 3 goroutines |

Prix de chacun :
- point : aucune ligne de plus. Le schéma de départ change sans changer de numéro (4), la base n'ayant jamais été mise en ligne.
  L'écriture du point et celle de l'époque restent dans une seule transaction ; un test coupe le journal à chaque demi-page et
  retrouve toujours un point entier ;
- point de contrôle : le journal peut atteindre 32 Mio. Une ligne effacée n'y reste pas plus longtemps : le vidage passe
  toujours dans la seconde. Sans disque lent, le gain ne sort pas du bruit ;
- veille : une connexion muette ou bloquée est fermée jusqu'à 5 s après son délai, au lieu d'1 s. La mémoire ne baisse pas.

De bout en bout, trois changements réunis, 2 cœurs, 4 passages alternés (dépôt, tenus par seconde et p50) :

| Demandés | Avant | Après |
|---|---|---|
| 600/s | 533 à 608 ; 4 à 79 ms | 597 à 604 ; 2 à 4 ms |
| 1 000/s | 259 à 910 ; 86 à 7 538 ms | 867 à 1 003 ; 6 à 882 ms |
| 1 400/s | 289 à 733 ; 1 615 à 10 157 ms | 439 à 1 399 ; 23 à 4 822 ms |

D'autres programmes tournaient pendant ces passages : la machine entière (4 cœurs), essai compris, était occupée à 190 à 346 %
avant et 230 à 283 % après, soit la même moyenne (≈ 265 %). L'écart entre les colonnes est net, les chiffres exacts ne le sont pas.
Avec un `fsync` retardé de 8 ms, 600/s passent en 19 à 23 ms de médiane.

**Défaut trouvé et corrigé** (présent depuis le 26 décembre) : la passe quotidienne des comptes relisait la ligne d'annuaire de
chaque compte, sans index sur l'âge de sa clé, en bloquant toute écriture de `comptes.db` : 0,9 s pour 50 000 comptes (446 000
lectures), et d'autant plus qu'ils sont nombreux. Avec l'index `annuaire_jour_cle` : 0,2 ms. Les messages (`messagerie.db`) n'étaient pas touchés.
Sous `strace`, qui simule le disque lent et ralentit ces lectures, le blocage dépassait 60 s sur une machine saturée : un essai sur
dix échouait avant le premier message.

## 3. Essayé et écarté

| Piste | Résultat |
|---|---|
| Cache SQLite de 64 Mio pour l'écriture | aucun gain, avant comme après la sortie du point : 2 Mio suffisent |
| Effacer et compter les trames lues en une requête (`RETURNING`) | 3 % en moyenne, dans le bruit |
| Lots de 1 024 demandes | gain sur disque à 8 ms avec 1 500 demandeurs seulement, donc en surcharge ; allonge chaque transaction |
| Ramasse-miettes moins fréquent (`GOGC=300`) | 2 à 5 % de processeur, mémoire presque doublée |
| Tampons par connexion | 8 Kio sur ≈ 83, imposés par `net/http` : rien à gagner sans code compliqué |
| Trames WebSocket regroupées | 4 à 5 % du processeur en tout pour l'écriture ; une seule trame à la fois en général, donc rien à regrouper |
| Compression | coupée exprès (fuite par la taille), et le contenu chiffré ne se compresse pas |
| Plusieurs fichiers de base pour les boîtes | pas codé, voir §6 |

## 4. Où passe le processeur (1 500 messages/s, 2 cœurs)

Écriture des conversations 28 %, signature RSA des jetons anonymes 19 %, ramasse-miettes 9 %, reste réparti (réseau, compte, coffres).

## 5. La machine visée

**Plus de 2 cœurs.** Rien ne l'empêche : les 2 cœurs étaient ceux de l'essai. `ressources_machine` donne au serveur tous les fils
sauf un (11) et Go s'y règle seul. Lectures, réseau, chiffrement et signatures se répartissent ; seule l'écriture de chaque base
reste une à la fois. Essai de 2 contre 3 cœurs, 3 tours : **non
concluant**. La machine d'essai, partagée, était saturée (320 à 424 % sur 400, essai compris) ; 3 cœurs devant à deux tours,
derrière au troisième, et toujours en retard. Quatre cœurs n'ont pas pu être essayés.

| | Mesuré | Estimé pour la machine visée |
|---|---|---|
| Messages par seconde, écriture seule | 3 000 à 5 100 (cœur à 2,3 GHz partagé) ; 2 750 à 3 660 avec un `fsync` de 2 ms | 4 000 à 8 000 |
| Messages par seconde, toutes tâches | 1 000, et 1 400 au calme, sur 2 cœurs | 3 000, l'écriture limitant avant les 11 fils |
| Téléphones | 3 000 ici, 3 600 la veille | 20 000 (plafond écrit) |
| Mémoire du serveur par téléphone | ≈ 83 Kio au repos, ≈ 120 Kio sous charge | la même |
| Une ouverture de connexion TLS | 0,8 ms pour les deux bouts (2,3 GHz) | 20 000 retours : quelques secondes des 6 fils de Caddy |

**Par Go de mémoire** : ≈ 12 000 téléphones inactifs ou 9 000 sous charge pour le serveur seul ; ≈ 5 000 avec Caddy (≈ 100 Ko
chacun, mesure de décembre).

**Limites écrites, calculées seules à chaque installation** (32 Go) :

| Limite | Valeur | Coupe avant la machine ? |
|---|---|---|
| Mémoire : serveur, Caddy, relais | ≈ 7,8 Gio, 3 Gio, 256 Mio | non ; ≈ 20 Gio restent au système et au cache disque |
| Téléphones connectés | 20 000 (la mémoire en permettrait ≈ 23 000) | **oui, la première** |
| Ports entre Caddy et le serveur | 28 232 | juste après : c'est la raison du plafond de 20 000 |
| Téléphones d'une même adresse IPv4 ou d'un même /48 IPv6 | 1 500 | **oui, si un opérateur mobile en regroupe plus** (§6) |
| Derniers 5 000 téléphones | réservés à une adresse qui n'en a aucun | oui, au-delà de 15 000 |
| Fichiers ouverts du serveur | 262 144 (49 152 téléphones) | non |
| Fichiers ouverts de Caddy | valeur de Docker, 2 par téléphone, 40 000 à 20 000 téléphones | non avec 524 288, valeur habituelle ; à vérifier sur la machine |
| Connexions suivies par le noyau | 524 288 | non |
| Files d'attente du noyau (`somaxconn`) | 4 096 | non |

Aucune n'a été relevée : aucune ne gêne avant 15 000 téléphones, et un plafond plus haut ne serait pas prouvé.

**Disque.** Le miroir attend le plus lent des deux disques ; un NVMe sans protection contre les coupures met en général 1 à 3 ms par
`fsync` (estimation, à mesurer sur le volume chiffré). Un disque dur est à ≈ 8 ms ou plus : 600/s passent encore, l'écriture seule
baisse d'environ 40 %, et ses écritures dispersées, que le retard simulé ne montre pas, coûteraient davantage. Le NVMe est le bon choix.

## 6. À décider

1. **Signature des jetons anonymes** (gravité moyenne). `circl` calcule sans la méthode des restes chinois : 2,5 ms par signature
   au lieu de 0,8 (mesuré). Un compte peut en demander 250 par jour, donc 0,6 s de processeur ; avec 2 places de signature, ≈ 3
   comptes par seconde au plus s'ils demandent tout. Corriger chez `circl` (proposition au projet, puis montée de version) : pas de calcul RSA maison.
2. **1 500 téléphones par /48** (gravité moyenne). Un opérateur mobile peut loger bien plus d'abonnés dans un /48 IPv6 ou derrière
   une adresse IPv4. À relever le jour où le tableau de bord montre des refus ; le relever affaiblit la protection contre un abus.
3. **Plus de 20 000 téléphones** : une seconde adresse ou un second port entre Caddy et le serveur, et plus de mémoire à Caddy.
   À faire seulement après un essai réel à 20 000.
4. **Plusieurs fichiers de base pour les boîtes** : une écriture par fichier, donc jusqu'à ≈ 2 fois plus de messages à 2 fichiers
   (estimé). Coûte la répartition, les purges, la place, le vidage et le retour en arrière à refaire par fichier. Inutile avant
   ≈ 3 000 messages par seconde.
5. **Essai sur la vraie machine avant l'ouverture** : `fsync` sur le volume chiffré, palier de rupture depuis une autre machine à
   travers Caddy, 20 000 téléphones.
