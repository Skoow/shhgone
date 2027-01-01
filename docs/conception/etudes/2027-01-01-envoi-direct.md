# Envoi direct entre deux téléphones

Question du propriétaire, 1er janvier 2027 : un fichier lourd peut-il passer d'un téléphone à l'autre, sans compter dans l'espace en ligne
ni occuper nos serveurs ? Étude sur le papier : rien n'a été mesuré ni codé.

## Réponse courte

Oui, en option, quand les deux personnes ont l'app ouverte. Cela ne peut pas remplacer l'envoi normal.

## Deux chemins

| | Par notre relais | Vraiment direct |
|---|---|---|
| Place sur nos disques | aucune | aucune |
| Trafic de notre serveur | deux fois la taille du fichier (entrée et sortie) | presque rien |
| Adresse IP | cachée à l'autre, comme pour les appels | **montrée à l'autre** |
| Ça passe toujours ? | oui | non : certains réseaux mobiles et d'entreprise l'empêchent |

L'adresse IP donne la ville et l'opérateur, et la police ou un procès peuvent remonter à la personne. C'est la raison pour laquelle les
appels passent toujours par le relais (`2026-11-20-appels-design.md`, décision du 6 décembre 2026).

## Ce qui gêne dans tous les cas

- **Les deux apps doivent rester ouvertes.** iPhone suspend une app peu après sa mise en arrière-plan ; 3 Go sur une connexion qui envoie
  à 20 Mbit/s prennent environ 20 minutes.
- **Coupure** : il faut reprendre au morceau manquant. Nos fichiers sont déjà découpés en morceaux chiffrés, la reprise est donc possible.
- **Rien n'attend** : si l'autre ferme l'app, le fichier n'est pas remis.

## Proposition

1. L'envoi normal reste la règle : il marche même si l'autre est absent.
2. Quand la place manque ou que le fichier dépasse la limite, et que l'autre est en ligne : « Envoyer en direct ». Par le **relais**, même
   chiffrement que les autres fichiers, sans rien ranger sur disque et sans compter dans l'espace.
3. Le chemin vraiment direct seulement sur le **même Wi-Fi**, où les deux adresses sont celles du réseau local : plus rapide, sans trafic
   chez nous. À vérifier : l'accord « réseau local » demandé par iPhone et Android.
4. Jamais de direct par Internet sans relais : il montrerait l'adresse IP.

Attaques à traiter avant de coder : quelqu'un qui utilise le relais comme tuyau gratuit (un débit et un volume par compte, sans nom), un
fichier annoncé d'une taille fausse, une app modifiée qui force le chemin direct (l'app qui reçoit refuse tout candidat hors relais et hors
réseau local).

**Coût** : le disque est épargné, pas le trafic. À chiffrer avec les mesures du relais avant de fixer une limite par jour.

**Quand** : après la première version ; les envois normaux et l'espace en ligne d'abord.
