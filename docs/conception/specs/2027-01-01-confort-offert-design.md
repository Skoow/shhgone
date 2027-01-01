# Confort offert par un abonné Premium (D42-291, D42-294)

**ABANDONNÉ le 1er janvier 2027 par le propriétaire (D42-297) : Premium n'offre pas Confort. Gardé pour mémoire ; rien n'est codé.**

**Conception seulement : rien n'est codé, à faire avec les achats.** Premium offre Confort à **une seule personne**, sans changement ni retrait, tant que Premium est payé.

## 1. Comment

1. Chaque mois civil (UTC), le compte Premium reçoit **un jeton signé en aveugle** « Confort, mois M » (Privacy Pass, type 2, comme les autres). Le serveur note seulement « donné pour M ».
2. L'app l'envoie au contact choisi dans la conversation, chiffré de bout en bout, à une heure tirée au hasard les trois premiers jours du mois.
3. L'app du contact le remet avec sa session : le serveur ouvre Confort à son compte jusqu'à la fin de M, et note l'empreinte du jeton.

**Premium arrêté** : plus de jeton le mois suivant. Le contact garde Confort jusqu'à la fin du mois déjà donné, 31 jours au plus, et l'app l'annonce avant. Le couper
le jour même obligerait le serveur à savoir qui offre à qui.

**Une seule personne, pour de bon** : l'app garde ce choix dans le coffre du compte et envoie à cette personne seule, même après un changement de téléphone. Avant de confirmer, elle dit que le
choix est définitif. Nouveau choix : seulement après un arrêt de Premium. Personne bloquée ou compte supprimé : le cadeau ne part plus, et le choix reste pris.

**Ce que le serveur ne peut pas tenir** : il ne sait pas à qui va le jeton. Une app modifiée peut donc changer de personne chaque mois. Le tenir côté serveur obligerait à écrire qui offre à
qui. Sans gain pour un tricheur : toujours un seul Confort à la fois.

Confort perdu : mêmes règles que pour un abonnement fini, rien n'est effacé d'un coup.

## 2. Ce que le serveur apprend

- « Ce compte Premium a pris son jeton du mois », « ce compte a Confort, offert, pour le mois ». Jamais le lien entre les deux : le jeton est aveugle, le même pour tous ce mois-là.
- **Limite** : tant qu'il y a peu d'abonnés, l'heure suffit à les rapprocher. Le délai au hasard aide peu avec dix abonnés.

## 3. App modifiée

| Essai | Réponse |
|---|---|
| Deux jetons dans le mois | un par compte et par mois, dans la même écriture |
| Jeton rejoué, ou cumulé | empreinte gardée jusqu'à la fin de M ; plusieurs jetons d'un même mois n'en font qu'un |
| Jeton sans Premium | l'abonnement vient d'Apple ou de Google, vérifié par le serveur |
| Jeton vendu ou donné à un inconnu | **pas empêché** : un abonné ne fait jamais plus d'un Confort |
| Achat remboursé | le jeton du mois reste valable, pas le suivant |

## 4. Apple et Google

- **Apple**, règle 3.1.1, lue le 1er janvier 2027 : offrir à d'autres un article vendu dans l'app est permis ; il n'est remboursé qu'à l'acheteur et ne s'échange pas. Les « clés de
  licence » et les QR codes qui débloquent une fonction sont interdits. Donc : jamais de code à copier ni à scanner ; un geste dans l'app, vers un contact.
- **Zone grise** : notre cadeau n'est pas acheté à part, c'est un avantage de Premium. La règle ne le dit ni permis ni interdit. À demander à Apple avant de coder.
- **Google** : règles **pas lues**, le site n'est pas joignable d'ici. À lire avant de coder.
- **Écarté** : le partage familial d'Apple. Il exige une famille Apple, montre les noms à Apple et n'existe pas à l'identique chez Google.
