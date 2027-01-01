# Grosse base locale : ni l'ouverture ni un message ne doivent ralentir

1er janvier 2027. Demande du propriétaire. Complète `2026-12-31-pont-app-moteur-design.md` §4.

## 1. Mesures

`make banc-app` : vrai serveur, vrai hôte, moteur en version optimisée, environ 140 conversations (le serveur limite la
création de groupes, 200 ne s'atteignent pas), messages semés sur le disque. Machine de développement, pas un téléphone :
seules les proportions comptent.

| Messages | Ouverture, avant | après | Message reçu, avant | après | Envoyé, avant | après |
|---|---|---|---|---|---|---|
| 1 000 | 102 ms | 45 ms | 23 ms | 13 ms | 16 ms | 11 ms |
| 10 000 | 378 ms | 106 ms | 71 ms | 13 ms | 65 ms | 11 ms |
| 50 000 | 2 002 ms | 535 ms | 144 ms | 18 ms | 139 ms | 18 ms |

Un message vit 7 jours au plus : 10 000 messages gardés à la fois est déjà un usage très fort.

Pas mesuré : le défilement sur un vrai téléphone (la liste ne construit que les bulles visibles, sur 200 messages reçus du
moteur, plus une page à chaque remontée) ; la recherche dans les messages, que l'app n'a pas encore.

## 2. Ce qui grandissait, et ce qui a été fait

1. L'écran recevait tout le fil à chaque message. Il reçoit les 200 derniers, puis seulement ce qui change ; les plus
   anciens en remontant (`fil_test.dart`).
2. Chaque événement relisait toutes les lignes de toutes les discussions (échéances, non lus, invitations). Chaque fil
   garde un bilan en mémoire, refait seulement quand une de ses lignes change.
3. Ouvrir réécrivait le fichier entier. Il ne fait plus que s'y ajouter.
4. Cinq secondes après chaque message, le fichier entier était recopié, pour retirer l'ancien état de la conversation. Il
   l'est quand quelque chose a été **effacé**, quand l'app passe en arrière-plan, ou quand le fichier est surtout fait de restes.

**Ce que le point 4 change pour la sécurité** : un ancien état de conversation (clés de déchiffrement déjà dépassées) peut
rester sur le disque, scellé, tant que l'app est à l'écran et que rien n'est effacé. Il n'ouvre que des messages reçus depuis,
encore lisibles à côté de lui. Dès qu'un message est effacé, ou que l'app est quittée, plus rien n'en reste, comme avant.

## 3. Ce qui reste proportionnel

| Reste | 1 000 | 10 000 | 50 000 |
|---|---|---|---|
| Ouvrir : tout lire et tout déchiffrer | 45 ms | 106 ms | 535 ms |
| Recopier le fichier après un effacement, hors du fil d'affichage, 5 s plus tard | 5 ms, 0,5 Mio | 29 ms, 5 Mio | 133 ms, 23 Mio |

La deuxième ligne compte le plus : avec des messages de 30 s, chaque effacement recopie la base (usure et batterie).

## 4. Proposition : le journal en tranches

À valider avant de coder, c'est un nouveau format de fichier.

- Le fichier unique devient des tranches de 1 Mio au plus, numérotées. On n'écrit qu'à la fin de la dernière.
- Effacer un enregistrement ne recopie que la tranche où il est : 1 Mio au plus, quel que soit le total.
- Une liste des tranches, avec le numéro du dernier lot, est remplacée d'un bloc (renommage) : une tranche absente, en trop
  ou d'un autre âge se voit, rien ne repart d'un état ancien. Même garantie qu'aujourd'hui, pas davantage : une copie
  complète d'un ancien dossier, remise par quelqu'un qui tient le téléphone, n'est pas détectée par le fichier seul.
- Aucune bibliothèque ; aucun changement dans le moteur ni dans ce qui est scellé.

**Lecture à la demande**, pour que l'ouverture soit constante : le moteur n'ouvrirait que la tête de chaque discussion, et les
messages quand on la regarde. Il faudrait garder à part les échéances, les non lus et les identifiants, donc deux vérités à tenir
d'accord dans le moteur. Avis : ne pas le faire tant qu'un vrai téléphone n'ouvre pas en plus d'une demi-seconde avec
10 000 messages. C'est le juste milieu (règles du projet) : des messages qui vivent 7 jours ne justifient pas ce risque.
