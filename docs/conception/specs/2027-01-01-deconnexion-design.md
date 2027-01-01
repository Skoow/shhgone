# Se déconnecter ne perd rien

1er janvier 2027. Conception de D42-161, redemandée par le propriétaire le même jour. Apps seulement : le site, lui, efface
toujours tout en se déconnectant.

## 1. Règle

| Geste | Messages, discussions, catégories, brouillons | Session, clés, jetons, nom du compte |
|---|---|---|
| « Se déconnecter », changer de compte | restent, chiffrés | effacés |
| Se reconnecter au même compte, même téléphone | reprennent | neufs |
| Code demandé à la connexion : le compte était passé sur un autre téléphone | effacés | neufs |
| « Supprimer mon compte », ordre d'effacer, téléphone remplacé | effacés | effacés |
| Un autre compte s'ouvre | les siens ; ceux du premier restent, chiffrés | les siens |

Les messages arrivés à leur fin entre-temps sont effacés avant tout affichage : le moteur le fait déjà à chaque ouverture.

## 2. Comment

Tout ce que l'app garde d'un compte est scellé par `K_contenu` (32 octets tirés au hasard, D42-251), elle-même scellée par la
clé du compte, que seule la passkey ou la clé de récupération rend. Il suffit donc de garder la clé scellée à côté du contenu.

- Chaque compte a sur ce téléphone une **étiquette** : 8 octets dérivés (HKDF) de `K_contenu`, donc du hasard. L'enregistrement nommé par
  l'étiquette porte `K_contenu` scellée (60 octets) ; ceux du compte s'appellent « étiquette.nom ».
- **Se déconnecter** : d'un bloc, l'enregistrement du compte (session, nom, passkey), la veille et les jetons s'effacent ; puis
  les deux clés du trousseau ; puis le serveur l'apprend. Coupé au milieu : au démarrage, des clés sans compte sont effacées.
- **Se connecter** : la clé du compte est essayée sur chaque étiquette. Une s'ouvre : ce compte reprend. Aucune : il commence.
- **Effacer** : tout ce qui porte l'étiquette, pièces jointes comprises.
- Clés du trousseau perdues (téléphone restauré) : la même chose permet de tout retrouver en se reconnectant.

Aucune crypto nouvelle, aucun changement du serveur ni du moteur : seulement le pont et l'hôte.

## 3. Menaces

| Menace | Réponse |
|---|---|
| Téléphone saisi après déconnexion | Aucune clé n'est sur le téléphone. Il reste à ouvrir une clé de 256 bits scellée par la clé du compte |
| Le même, avec le code du téléphone | Limite : ce code peut ouvrir la passkey gardée par le téléphone, donc le compte, comme avant la déconnexion. « Supprimer mon compte », ou déconnecter depuis le site, reste la réponse |
| Savoir qu'un compte a existé ici | Limite : le nombre de comptes, le nombre et la taille de leurs enregistrements se voient ; jamais lesquels |
| Retour à un vieil état, clés MLS réutilisées | L'état gardé est le dernier écrit, jamais une copie : rien ne recule. Si le compte a servi ailleurs, le code demandé à la connexion fait tout effacer ; sinon la conversation reprend par son point de reprise, comme après une longue absence |
| Ancien dossier remis en place par qui tient le téléphone | Comme aujourd'hui : non détecté par le fichier ; le moteur voit le trou dans la conversation et repart du point de reprise |
| App modifiée | Elle peut garder les clés au lieu de les effacer, chez elle seulement. Le serveur, lui, a fermé la session |
| Un autre compte sur ce téléphone | Il ne peut pas ouvrir le premier : autre clé. Il ne sait pas l'effacer non plus |

## 4. Limites

- Se déconnecter n'efface plus ses traces : pour cela, « Tout effacer », supprimer le compte ou l'app. L'app le dit en une phrase.
- App fermée ou compte déconnecté, un message arrivé à sa fin reste sur le disque, illisible, jusqu'à la reconnexion.
- Déconnecté, ce téléphone ne peut pas donner le code pour passer sur un autre : il faut s'y reconnecter, ou le demander au
  site. C'était déjà le cas.
- Un message que le serveur a cessé de garder pendant l'absence n'arrive pas.
- Un compte jamais rouvert laisse ses données, illisibles, jusqu'à la suppression de l'app.
