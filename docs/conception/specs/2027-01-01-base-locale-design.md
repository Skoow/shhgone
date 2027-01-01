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

La deuxième ligne comptait le plus : avec des messages de 30 s, chaque effacement recopiait la base (usure et batterie). Réglé au §4.

## 4. Le journal en tranches

Validé et codé le 1er janvier 2027 (`app/lib/hote/gardes.dart`).

- Des tranches d'environ 1 Mio (`gardes-1`, `gardes-2`…), numérotées, et leur liste (`gardes`). On n'écrit qu'à la fin de la dernière ; un
  numéro ne sert qu'une fois.
- Effacer un enregistrement marque toutes les tranches où il a laissé un état. Cinq secondes plus tard, ce qu'elles ont d'utile, et la
  dernière tranche avec, passe dans une tranche neuve : 2 Mio recopiés en général, quel que soit le total.
- La liste est remplacée d'un bloc (renommage), une fois les tranches neuves assurées ; les anciennes ne s'effacent qu'une fois la liste
  assurée.
- **Une coupure n'est jamais prise pour une altération** : app tuée, batterie vide ou disque plein, à n'importe quel geste, le téléphone
  retrouve l'état d'avant ou le nouveau, entier. La liste n'annonce que des octets assurés ; une panne de disque en cours de route ne relit
  rien, elle revient à ce qui était assuré.
- **Refus** : une tranche absente, échangée, plus courte que la liste ne le dit (ancienne) ou abîmée, une liste abîmée ou disparue, et
  rien ne s'ouvre : un ancien état de chiffrement réutiliserait des clés. L'app le dit (« Les messages de ce téléphone ne se lisent plus »), à
  chaque ouverture, et n'efface rien tant que la personne ne s'est pas reconnectée. Un lot coupé à la fin de la dernière tranche reste seulement absent.
- Même garantie qu'avant, pas davantage : un ancien dossier entier, ou la dernière tranche coupée à un lot plus tôt, remis par quelqu'un
  qui tient le téléphone, ne se voit pas par les fichiers seuls.
- Un ancien état remplacé quitte le disque au plus tard quand l'app passe en arrière-plan ; un effacé, 5 s après.
- L'ancien fichier devient des tranches à la première ouverture, d'un bloc ; disque plein, il sert encore.

| Effacer, puis recopier | un fichier | en tranches |
|---|---|---|
| 1 000 enregistrements | 4 à 6 ms, 0,5 Mio | 5 à 6 ms, 0,5 Mio |
| 10 000 | 28 à 30 ms, 5 Mio | 17 à 18 ms, 1,2 Mio |
| 50 000 | 122 à 144 ms, 23 Mio | 18 à 40 ms, 2 Mio |

Relevé sur la même machine, chargée, à la suite l'un de l'autre. Écrire un message ne change pas (moins de 1,5 ms) ; lire le journal à
l'ouverture coûte environ 15 % de plus à 50 000 (20 ms).

Essais : `coupures_test.dart` coupe à chaque geste du disque, l'un après l'autre : app tuée, tuée de nouveau en rouvrant, batterie vide (octets et
noms non assurés perdus, chacun à part), disque plein plus ou moins longtemps puis batterie vide. `gardes_test.dart` : chaque refus, la
migration. `trousseau_test.dart` : l'altération dite par la vraie app, avec le vrai moteur. Pas prouvé : une vraie batterie vide. Sur iPhone, un message
enregistré juste avant une panne de courant peut manquer (`fsync` n'y vide pas le cache du disque) ; l'état reste entier.

**Lecture à la demande** (écartée pour l'instant, décision du 1er janvier 2027), pour que l'ouverture soit constante : le moteur n'ouvrirait que la tête de chaque discussion, et les
messages quand on la regarde. Il faudrait garder à part les échéances, les non lus et les identifiants, donc deux vérités à tenir
d'accord dans le moteur. Avis : ne pas le faire tant qu'un vrai téléphone n'ouvre pas en plus d'une demi-seconde avec
10 000 messages. C'est le juste milieu (règles du projet) : des messages qui vivent 7 jours ne justifient pas ce risque.
