# Écrire un commentaire

Un commentaire sert à la personne qui lira le code dans un an. S'il ne lui apprend rien, il n'existe pas.

**À écrire**, en une phrase, deux au plus :
- pourquoi ce code est ainsi, quand ce n'est pas évident : règle de sécurité, limite, ordre obligatoire, cas limite ;
- une unité, un format, une borne, une erreur rendue ;
- la référence d'une norme (`RFC 9474 §4`) ou d'une décision (`D42-148`), seule et entre parenthèses, si elle explique une règle surprenante.

**À ne pas écrire** :
- ce que le code dit déjà, le nom de la fonction redit en phrase ;
- l'histoire : dates, « avant », « depuis », « plus de… », numéro de revue, de campagne ou de tâche ; Git la garde ;
- qui a demandé ou décidé, et les mots d'une conversation ;
- une consigne à soi-même, une hésitation, un raisonnement qui appartient à la conception ;
- du code mis en commentaire.

**Style** : phrase complète, simple, au présent, ton neutre, français partout sauf dans un fichier déjà en anglais. Un fichier commence par une phrase qui dit son rôle, pas son histoire. Un long raisonnement va dans la
conception, avec un renvoi.

| Avant | Après |
|---|---|
| `// Plus de lien « Français » (D42-108, 8 décembre) : la version est en bas à droite.` | `// La version s'affiche en bas à droite.` |
| `// Un seul appareil par compte (13 décembre) : la connexion ferme S ; la suite part de la…` | `// Se connecter ferme l'autre session : un compte n'a qu'un appareil.` |
| `// purge efface les trames` au-dessus de `func purge` | rien |
