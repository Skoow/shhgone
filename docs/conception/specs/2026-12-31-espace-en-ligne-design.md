# Espace en ligne : 5 Go en attente par compte, 10 Go avec Confort (D42-273)

**Remplacé, si le propriétaire le confirme, par `2027-01-01-gros-fichiers-et-espace-design.md` (D42-295).** **Proposé, à confirmer par le propriétaire (§5). Rien n'est codé, les fichiers restent fermés (`SHH_FICHIERS=0`).**
Le but : borner ce qui attend sur le serveur pour un compte, sans jamais relier un fichier à un compte.

## 1. Ce qui existe

- 5 Go au plus par auteur **et par boîte** (`PlaceAuteur`), plafond global `SHH_STORAGE_MAX`. Avec dix conversations, un compte
  peut donc réserver 50 Go, et réserver de la place ne coûte rien.
- L'app compte déjà ce qu'elle a en attente. Une app modifiée ne compte pas : le serveur doit décider (D42-178).

## 2. Recommandation : des jetons d'espace et des casiers anonymes

- **Lot de la semaine** : la session du compte reçoit 10 jetons signés en aveugle (Privacy Pass type 2, comme les autres), 20 avec
  Confort. Un jeton vaut 512 Mio et la semaine en cours. Le serveur note seulement « lot de la semaine donné » pour le compte.
- **Casier** : un numéro tiré au hasard par l'app, un par identité, jamais partagé entre deux identités. L'app y dépose
  ses jetons, par la connexion des boîtes, à mesure des besoins. Chaque fichier est créé dans un casier.
- **Le serveur compte** les octets en attente de chaque casier et refuse au-delà des jetons déposés. Un fichier effacé rend
  sa place aussitôt : l'espace est un stock, pas un débit.
- **Lot perdu ou téléphone changé** : jetons et numéros sont dérivés d'une clé du coffre et de la semaine. L'app refait la même demande et
  reçoit la même réponse ; une demande différente la même semaine est refusée.
- **Changement de semaine** : un casier n'accepte plus de fichier après sa semaine, ses fichiers vont à leur terme (7 jours au plus),
  puis il est effacé. Une app modifiée tient donc au plus **deux fois son espace** pendant quelques jours. L'app normale compte
  ses fichiers des deux semaines et s'arrête à 5 ou 10 Go.
- **Coût** : 10 signatures par compte et par semaine, 30 ms de processeur ; un compteur lu et écrit à la création et à l'effacement.

## 3. Ce que le serveur apprend de plus

- **Les fichiers en attente d'un même casier vont ensemble**, donc les conversations où ils sont, pour cette identité, 7 jours au plus. Aujourd'hui il
  peut seulement le voir passer sur la connexion ; ce serait écrit dans `messagerie.db`. C'est la contrepartie réelle.
- Un casier au-delà de 5 Go est celui d'un abonné Confort. Aucun nom, aucun compte.
- Jamais : quel compte a ouvert quel casier. La demande des jetons et leur dépôt sont espacés d'une durée tirée au hasard, sauf le tout premier
  envoi de la semaine, que l'heure et l'adresse IP permettent de rapprocher, comme pour les laissez-passer.

## 4. Attaques

| App modifiée | Réponse du serveur |
|---|---|
| Rejouer un jeton | empreinte des jetons dépensés, gardée jusqu'à la fin de la semaine |
| Demander deux lots | un seul lot par compte et par semaine, contrôlé dans la même transaction |
| Demander 20 jetons sans Confort | le nombre vient de l'abonnement connu du serveur |
| Utiliser le casier d'un autre | numéro de 256 bits, jamais envoyé aux destinataires ; le serveur n'en garde que l'empreinte |
| Réserver sans envoyer | la place réservée compte tout de suite ; un envoi arrêté 1 h est effacé |
| Prêter ses jetons | possible, sans gain : l'espace total ne change pas |

## 5. À trancher

1. **Accepter la contrepartie du §3** (fichiers d'une identité reliés entre eux 7 jours au plus) ? **Recommandé** : sans elle, rien ne tient les 5 Go.
2. Sinon, ouvrir les fichiers avec les seules limites d'aujourd'hui (5 Go par conversation, plafond global) : aucun lien de plus, mais quelques comptes
   peuvent remplir le disque.

Écartés : **jetons par jour selon la taille** (bornent un débit : 5 Go par jour pendant 7 jours font 35 Go) ; **jetons rendus à
l'effacement** (un jeton perdu perd la place, et le remboursement se relie à l'envoi) ; **compteur dans le compte** (relie
un fichier à un compte, interdit).

## 6. Étapes, une fois tranché

Émission (`compte`, clé et quota de la semaine), casiers (`boites`, une table et une colonne, message `0x12`, champ de plus dans `0x0A`), moteur et vecteurs communs,
banc de temps des deux routes, essai de bout en bout, puis `SHH_FICHIERS=1`. Aucune dépendance de plus.
