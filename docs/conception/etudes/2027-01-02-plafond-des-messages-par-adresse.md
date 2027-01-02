# Plafond des messages par adresse

Étude seule : rien n'est changé. Plafond actuel (D42-116) : 768 Mio par jour pour une adresse IPv4 ou un bloc /48, 256 Mio par connexion IPv6 (/64).
Une IPv4 n'a que le premier. Question : que se passe-t-il quand beaucoup de clients d'un opérateur mobile sortent par la même IPv4 ?

## 1. Ce que dépose une personne

Mesuré entre les vrais moteurs et un faux serveur (`engine/messagerie/tests/conversations.rs`, essai provisoire, 2 janvier 2027) :

| Geste | Trames | Octets |
|---|---|---|
| Texte jusqu'à 150 lettres, « Vu », fin d'appel | 1 | 512 |
| Texte de 300, 1 000, 2 000 lettres | 1 | 1 024, 2 048, 4 140 |
| Heure où une conversation à deux a servi (clés changées) | 2 par personne | 4 652 par personne |
| Groupe de 20, jour où il a servi (clés changées) | 76 pour tous | 13 400 par personne |
| Créer un groupe de 20, une fois | 141 pour tous | 352 000 pour tous |
| Sonnerie, présence et signaux d'un appel, « en train d'écrire » | relayés, jamais rangés | 0 |

Journée normale, **hypothèse** : 40 messages envoyés et 40 lus à deux, trois conversations actives 5 heures chacune, un groupe de 20 (5 envoyés, 95 lus), 3 appels,
10 réactions ou corrections.

| Part | Octets |
|---|---|
| Messages et « Vu » à deux | 48 000 |
| Clés des conversations à deux | 70 000 |
| Groupe de 20, dont 49 000 de « Vu » | 66 000 |
| Appels, réactions | 7 000 |
| **Total** | **environ 190 000, pour 230 trames** |

## 2. Quand le plafond est atteint

| Sur une même IPv4 | Personnes actives dans la journée |
|---|---|
| Usage normal | **4 200** |
| Usage cinq fois plus fort | 850 |

- Le plafond vaut 1,6 million de trames de 512 octets. Le calcul de 190 000 trames date d'une trame unique de 4 140 octets.
- D'autres plafonds d'une IPv4 tombent avant ou en même temps : **100 comptes créés par jour**, puis **1 500 téléphones connectés à la fois** (soit 5 000 personnes actives
  si 30 % sont là à la pointe). Relever un seul des trois ne sert à rien.
- Combien de clients un opérateur met derrière une IPv4 : non vérifié, et variable. En IPv6, chaque téléphone a d'ordinaire son /64 : pas de partage.

**La foule n'est donc pas le premier danger : c'est un voisin.** Le plafond se remplit au premier arrivé. Une app modifiée, avec un seul compte et 10 conversations à elle,
dépose 0,66 Mo par seconde et le remplit en **20 minutes**. Tous les autres de cette IPv4 restent « pas encore remis » jusqu'à minuit. Gravité : moyenne.
Rien ne le montre aujourd'hui : ce refus n'est compté nulle part.

## 3. Proposition

Garder 768 Mio, et réserver le dernier tiers aux petits envois.

1. **Réserve** : au-delà de 512 Mio pour l'adresse, un laissez-passer d'une heure ne dépose plus que **256 Kio** pendant sa durée. Une heure normale en demande 20 à 50.
   La réserve sert 1 400 journées normales entières, même à côté d'un voisin qui a pris tout le reste. Même règle pour un /64.
2. **Laissez-passer** : 6 lots par compte et par heure au lieu de 24 (2 suffisent). Sans cela, un compte aurait 144 parts de réserve par heure.
3. **Mesure** : un total par jour des refus de ce plafond, sans adresse, dans `stats.db` et dans le panneau. Il dira s'il faut un jour relever les trois plafonds ensemble.

**Ce que le serveur apprend : rien.** Le laissez-passer est un jeton anonyme déjà présenté par la connexion ; on ajoute un nombre à côté de son empreinte, en mémoire. L'empreinte
resterait en mémoire jusqu'à la fin de l'heure, au lieu de la fin de la connexion : sinon, se reconnecter rendrait la part entière.

**Écarté : compter par laissez-passer à la place de l'adresse.** Le serveur ne sait pas que deux laissez-passer viennent du même compte, c'est leur but. Seul le nombre de comptes
bornerait alors le disque. Avec 256 Kio et 6 lots, un compte déposerait 216 Mio par jour depuis n'importe où : 190 comptes, créés en un jour depuis deux IPv4, rempliraient les 40 Gio
de la messagerie. Il faut 53 IPv4 aujourd'hui. À revoir quand l'attestation de l'app sera obligatoire.

## 4. Ce que peut une app modifiée

| Elle essaie | Aujourd'hui | Avec la réserve |
|---|---|---|
| Bloquer les voisins de son IPv4 | un compte, 20 minutes | la réserve demande 28 heures à un compte, 14 à deux, 3 à dix. **Ralenti, pas empêché** |
| Remplir le disque de la messagerie | 53 IPv4 pendant un jour | pareil : le total ne bouge pas |
| Se reconnecter pour ravoir sa part | sans objet | même laissez-passer, même compte |
| Donner ses laissez-passer à un complice | rien à y gagner | 36 parts par heure au plus par compte |
| Déposer sans laissez-passer | connexion fermée | pareil |

Qui l'en empêche : le serveur, à chaque dépôt, avant d'écrire.

**Coût** : une vingtaine de lignes dans `server/internal/limits/compte.go` et `server/internal/boites/connexion.go`, une colonne dans `stats.db`, rien dans l'app.
