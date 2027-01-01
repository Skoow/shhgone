# Canal : un membre ne reçoit que les administrateurs (proposition)

**Remplacée le même jour par `2027-01-01-canaux-design.md`, plus complète.** Gardée pour mémoire.

1er janvier 2027, d'après D42-202, D42-206 et D42-256. **Rien n'est codé.** Le canal reste fermé tant que le propriétaire n'a pas choisi.

## 1. MLS ne le permet pas

Un groupe d'aujourd'hui (`engine/salon/src/groupe_conv.rs`) est un groupe MLS. Le téléphone de chaque membre y reçoit :

- l'arbre, avec la clé d'identité et le nom de compte de chaque membre. Il en a besoin pour vérifier les signatures et calculer les clés ;
- la liste des comptes admis, dans le contexte du groupe ;
- chaque entrée, chaque retrait et l'auteur de chaque message : réactions, votes et accusés compris.

Cacher les noms à l'écran ne protège de rien : une app modifiée les lit. Des feuilles sous pseudonyme cacheraient les noms, mais chacun
suivrait encore chaque pseudonyme, ses réactions et ses allées et venues. La règle demandée ne se tient donc pas avec un seul groupe MLS.

## 2. Ce qui est proposé

**Les administrateurs seuls forment le groupe MLS**, tel qu'il existe. Les lecteurs n'y sont pas.

- **Clé du canal** : 32 octets au hasard, tirés par un administrateur et partagés dans leur groupe. Chaque publication est chiffrée par une clé dérivée
  (HKDF-SHA-256, AES-256-GCM) et signée par l'administrateur (Ed25519).
- **Entrée** : le lecteur donne à l'administrateur qui l'invite une clé publique et l'empreinte d'un jeton, faites pour ce canal. Il reçoit la clé du canal
  scellée pour lui (HPKE, comme une demande), et la liste signée des administrateurs. Jamais le nombre ni la liste des lecteurs.
- **Retrait** : nouvelle clé, scellée pour chaque lecteur restant : environ 1,2 Ko chacun, 240 Ko pour 200. Pareil quand un administrateur part.
- **Réactions et votes** : scellés vers les administrateurs seuls. L'app d'un administrateur compte et publie des nombres, groupés dans le temps.
- **Serveur** : deux droits sur la boîte, avec les jetons de D42-276. Lecteur : lire les publications, déposer vers les administrateurs. Administrateur : publier,
  lire les réponses, changer la liste.

| App modifiée | Arrêtée par |
|---|---|
| Lecteur : voir les autres lecteurs, ou qui a réagi | Rien ne lui parvient |
| Lecteur : publier | Serveur (droit) et chaque app (signature d'un administrateur) |
| Lecteur : réagir deux fois | App de l'administrateur : une par jeton |
| Lecteur retiré : lire la suite | Clé changée, jeton retiré |
| Lecteur : donner la clé ou les messages à d'autres | Rien ; sans jeton, la clé seule ne télécharge rien |
| Administrateur : publier de faux nombres | Rien : les lecteurs le croient |

## 3. Limites

- **Moyenne.** La protection est un peu plus faible que dans un groupe : clé du canal volée sur un téléphone, les publications se lisent jusqu'au prochain
  changement de clé. Proposé : en changer aussi chaque semaine.
- **Moyenne.** Cet assemblage est le nôtre, même si chaque pièce vient d'une bibliothèque reconnue. Il demande une exception écrite aux règles de
  cryptographie et une relecture extérieure avant d'ouvrir.
- **Moyenne.** Les administrateurs voient les lecteurs et qui a réagi : il faut bien compter et retirer.
- **Faible.** Les nombres attendent qu'un administrateur ouvre l'app.
- **Faible.** Le serveur apprend qu'une boîte est un canal, et combien de jetons y lisent. Ni compte ni nom.
- **Faible.** Deux lecteurs qui se connaissent peuvent se dire qu'ils lisent le même canal.

## 4. Écarté

- **Une discussion à deux par lecteur** : aucune cryptographie nouvelle, mais chaque publication part autant de fois qu'il y a de lecteurs. Le téléphone de
  l'administrateur doit rester ouvert, un second administrateur n'atteint pas les lecteurs du premier, et une vidéo serait envoyée 200 fois.
- **Ouvrir le canal tel quel et prévenir que les membres sont visibles** : contraire à D42-256.

## 5. À décider par le propriétaire

1. Cette construction, avec l'exception et la relecture extérieure ; sinon, pas de canal à la première version (**proposé** : les groupes d'abord).
2. Les administrateurs voient-ils qui a réagi ? Proposé : oui, et les lecteurs en sont prévenus à l'entrée.
3. Nombre de lecteurs : 200, comme un groupe, pour commencer.
