# Gros fichiers, et espace de 3, 10 et 20 Go (D42-289, D42-294)

**Conception, rien n'est codé.** Deux valeurs attendent une confirmation ; elles seront deux constantes : `DureeGros` (12 h proposées) et `MorceauxGros` (2 Go proposés). « Gros » : à partir de 100 Mo, à
confirmer aussi.

## 1. « Un seul à la fois » : le serveur peut le tenir sans rien relier

Un **permis** qui tourne, signé en aveugle (Privacy Pass, comme les autres jetons) :

1. Chaque compte reçoit un permis par période de `DureeGros`, par sa session. Le serveur note seulement « donné ».
2. Créer un gros fichier **dépense** le permis, par la connexion des boîtes, qui ne dit pas le compte. L'app joint une **demande en blanc** pour le suivant.
3. Le fichier effacé (reçu, échu, annulé), le serveur **signe cette demande**. L'app la reprend avec le droit d'auteur du fichier : elle a de nouveau un permis.

Le permis rendu ne se relie ni au fichier d'avant, ni au compte : la signature est aveugle. Les fichiers d'une même personne ne se relient donc pas non plus entre eux. Aucun plafond par jour :
le permis revient dès que le fichier est parti.

| App modifiée | Ce qui se passe |
|---|---|
| Deux gros fichiers en même temps | un permis, un fichier. **Deux au plus**, autour du changement de période, le temps que le premier finisse |
| Même permis deux fois | empreinte des permis dépensés, gardée jusqu'à la fin de la période |
| Envoyer un gros fichier en morceaux de 99 Mo | **pas empêché** par le permis ; la limite des autres fichiers s'applique (§3) |
| Prêter son permis | sans gain : le total ne change pas |
| Garder la demande en blanc sans la reprendre | elle s'efface à la fin de la période |

- **Téléphone perdu** : le permis en cours l'est aussi. Un nouveau à la période suivante, 12 h au plus.
- **Ce que le serveur apprend** : qu'un compte utilise, ou non, des gros fichiers. Pour l'éviter, l'app prend son permis à chaque période, qu'elle en ait besoin ou non. Coût : une signature, 3 ms.
- **Limite** : avec très peu de personnes connectées, l'heure suffit à rapprocher un compte et un fichier, comme pour les laissez-passer.

## 2. Vie d'un gros fichier

- **Disque trop plein** : refus avant le premier octet. C'est déjà le cas : la place est réservée à la création (`CreerFichier`), et le disque doit l'accorder en entier. Un essai le couvre déjà.
- **Durée** : depuis la création, et non depuis l'heure ronde comme aujourd'hui. Le serveur écrit alors la minute de fin ; l'heure suffisait jusqu'ici. À accepter.
- **Reçu** : l'app vérifie tout le fichier, puis le dit ; effacé 30 s après. Dans un groupe, quand le dernier l'a dit. Le serveur croit l'app : il ne peut pas vérifier un fichier qu'il ne lit pas.
- **Échu** : effacé. L'avis dans la discussion et « Renvoyer » sont faits par l'app, des deux côtés, d'après la durée écrite dans le message.
- **Place** : 2 Go × 200 fichiers remplissent 400 Go. Au-delà, l'envoi est refusé : quelques centaines de personnes suffisent. L'app doit dire quand réessayer.

## 3. Espace de 3, 10 et 20 Go : deux façons sans lien

| | A. Compté par l'app, limite plus large au serveur | B. Jetons d'espace |
|---|---|---|
| Comment | l'app additionne ce qui attend et s'arrête à 3, 10 ou 20 Go. Le serveur borne par conversation et en tout | un jeton aveugle pour 64 Mio, rendu à l'effacement comme le permis |
| Ce qui est relié | rien | rien entre fichiers ; un jeton par tranche de 64 Mio |
| App modifiée | dépasse son espace : 1 Go par conversation, autant de conversations qu'elle en a | tenue à son espace, doublé au changement de semaine |
| Coût | une constante | 48, 160 ou 320 signatures par compte et par semaine, presque autant à chaque envoi ; une photo de 1 Mio prend 64 Mio |
| Perte du téléphone | rien | l'espace est perdu jusqu'à la semaine suivante |

**Recommandé : A**, avec le permis du §1 pour les gros fichiers.

- Une app modifiée garde quelques Go de plus, 7 jours, et seulement dans des conversations où quelqu'un d'autre est présent. Elle ne gagne que de la place d'attente, rien d'autre.
- Le plafond du disque protège tout le monde, et un blocage ne dépend pas de ce compte.
- `PlaceAuteur` (5 Go par conversation aujourd'hui) descendrait à 1 Go pour tout ce qui n'est pas un gros fichier.
- **À dire honnêtement** : avec A, payer pour plus d'espace est tenu par l'app, pas par le serveur (écart à D42-178). Ce que paie vraiment un abonné doit donc être tenu ailleurs.

Les casiers de `2026-12-31-espace-en-ligne-design.md` sont écartés : ils relient les fichiers d'une identité entre eux pendant 7 jours.

**Moments publics** : comptés par l'app dans l'espace ; le serveur les borne à part, par jour et par identité.
