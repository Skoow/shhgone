# Gros fichiers, et espace de 3, 5 et 10 Go (D42-289, D42-294, D42-298)

**Codé, serveur : durée, taille et un seul gros fichier par conversation (§1). Conception seulement : permis (§2) et jetons d'espace (§3).** Les fichiers restent fermés (`SHH_FICHIERS=0`).
Chiffres et hypothèses : `docs/conception/etudes/2027-01-01-durees-et-place.md`.

## 1. Un gros fichier

- **Gros** : au-delà du palier de 50 Mo (800 morceaux). Le serveur ne voit que le palier, jamais la taille exacte. **3 Go au plus**, pour tous, payant ou non.
- **6 h** (`HeuresGros`), comptées depuis la **fin de l'envoi** et arrondies à l'heure suivante ; le serveur les impose, quoi que dise l'app. Le propriétaire pensait à 1 h : recevoir 3 Go en 1 h demande 6,7 Mbit/s sans une
  coupure. Une seule constante à changer.
- **Reçu** : l'app vérifie tout, puis le dit ; effacé. Dans un groupe, quand le dernier l'a dit. Le serveur croit l'app : il ne peut pas vérifier un fichier qu'il ne lit pas.
- **Échu** : effacé, le serveur n'a plus rien. Un téléchargement en cours garde le fichier tant qu'un segment a été lu depuis moins de 5 min, 1 h de plus au maximum.
- **« Renvoyer »** : un envoi neuf depuis le téléphone, avec une clé neuve. Fichier absent du téléphone : il faut le choisir de nouveau.
- **Trois lectures entières** par destinataire : l'app ne garde rien en cours de route et repart du début après un arrêt.
- **Disque trop plein** : refus avant le premier octet. Le dernier quart de la place ne va qu'aux fichiers de 50 Mo au plus : les photos passent encore quand les gros fichiers sont refusés.

## 2. « Un seul à la fois » par compte : un permis

Aujourd'hui le serveur tient « un seul » par personne **et par conversation** : il ne peut pas aller plus loin sans relier les conversations. Le permis, signé en aveugle (Privacy Pass, comme les autres jetons), tient le compte :

1. Chaque compte reçoit un permis par période de 6 h, qu'il en ait besoin ou non. Le serveur note seulement « donné ».
2. Créer un gros fichier **dépense** le permis, par la connexion des conversations, qui ne dit pas le compte. L'app joint une **demande en blanc** pour le suivant.
3. Le fichier effacé, le serveur **signe cette demande** : l'app a de nouveau un permis, sans attendre.

Le permis rendu ne se relie ni au fichier d'avant, ni au compte. Aucun plafond par jour. Deux gros fichiers au plus autour d'un changement de période. Téléphone perdu : un permis neuf à la période suivante.

## 3. L'espace : des jetons, tenus par le serveur

L'app seule ne suffit pas : une app modifiée ne compterait pas (décision du propriétaire, D42-298). Au plus simple :

1. **Un jeton vaut 50 Mo pendant 7 jours.** Gratuit : 60. Confort : 100. Premium : 200. Le serveur sait combien il en a donné à un compte ces 7 derniers jours, et n'en donne pas plus.
2. L'app **dépose** un jeton dans une conversation quand elle en a besoin : elle y a 50 Mo de place pendant 7 jours. Un gros fichier en demande autant que sa taille : 60 pour 3 Go.
3. Dans cette conversation, un fichier effacé **rend sa place aussitôt**, sans rien demander. Cinquante photos tiennent donc dans un seul jeton.
4. À 7 jours, la place disparaît et le compte a droit à un jeton neuf.

**Ce qui est relié** : rien de plus qu'aujourd'hui. Le serveur sait déjà que tel lecteur anonyme a envoyé tels fichiers dans telle conversation ; la place est comptée à cet endroit, et nulle part ailleurs. Les casiers de
`2026-12-31-espace-en-ligne-design.md`, qui reliaient les conversations entre elles, sont abandonnés.

| App modifiée | Ce qui se passe |
|---|---|
| Ne pas compter | le serveur refuse le fichier sans place |
| Rejouer un jeton | empreinte des jetons dépensés, gardée 7 jours |
| Demander plus de jetons | le nombre vient de l'offre connue du serveur |
| Prêter ses jetons | sans gain : le total ne change pas |
| Attendre le dernier jour pour déposer | deux fois l'espace au plus, pendant quelques jours |

- **Téléphone perdu, ou jetons perdus** : la place revient seule, au plus tard 7 jours après.
- **Messages écrits** : hors de l'espace. Un plafond par conversation suffit (60 par minute, 26 Mo en attente), déjà codé.
- **Moments publics** : le serveur connaît leur taille et leur identité, mais pas toujours le compte. L'app y dépose des jetons comme dans une conversation ; leur durée suit celle du Moment (3, 7 ou 15 jours), donc un jeton pour
  15 jours en coûte deux ou trois. À préciser avant de coder.
- **Limite à dire** : la place est par tranches de 50 Mo **par conversation**. Un compte gratuit peut envoyer des photos dans 60 conversations différentes en 7 jours, pas plus. Des jetons de 20 Mo en permettraient 150, pour
  deux fois et demie le calcul : proposé si 60 paraît court.

### Coût

Mesuré sur la machine d'essai partagée : 4,3 ms par signature (2,5 à 3 ms sur une machine libre), 0,08 ms pour en vérifier une.

| | Jetons en 7 jours | Processeur par compte |
|---|---|---|
| Usage ordinaire, 10 conversations avec photos | 10 | 0,04 s |
| Gratuit, tout pris | 60 | 0,26 s |
| Premium, tout pris | 200 | 0,86 s |

170 000 comptes qui prendraient tout à 60 jetons : 17 signatures par seconde, soit **7 % d'un cœur**. L'app prend ses jetons d'avance, par petits lots : aucun envoi n'attend une signature. Sur le disque : 32 octets par
jeton dépensé, et une ligne par conversation où l'on envoie.

## 4. Fin d'abonnement et deuxième profil (étude, rien n'est codé)

La règle (D42-297) : le deuxième profil passe en lecture et réponse, ni nouveau contact ni nouveau Moment. **Le serveur peut en tenir la plus grande partie sans relier les deux profils**, avec un **droit du mois** :

1. Chaque compte abonné reçoit chaque mois un droit signé en aveugle, « Confort, mois M » ou « Premium, mois M », qu'il ait un deuxième profil ou non.
2. L'app le présente avec le deuxième profil, à une heure tirée au hasard les premiers jours. Le serveur note sur ce profil « actif jusqu'à la fin de M », sans savoir de quel compte il vient.
3. Sans droit, après quelques jours de grâce, le profil est « en lecture ».

| Action d'un profil en lecture | Qui la refuse |
|---|---|
| Être trouvé, recevoir une demande, poser un lien ou un QR | le serveur : ils passent par la fiche de ce profil |
| Publier un Moment public | le serveur : le Moment est signé par ce profil |
| **Envoyer** une demande | le serveur ne voit pas qui l'envoie. L'app de la **personne qui la reçoit** refuse, d'après la fiche signée par le serveur, qui dit « actif jusqu'à ». Une app modifiée ne peut pas la contrefaire |
| Entrer dans un groupe | l'app seulement : le serveur ne sait pas qui entre |
| Lire et répondre | toujours permis |

Le même droit donnerait la durée des Moments (3, 7 ou 15 jours), qui attend aujourd'hui un moyen de connaître l'offre sans connaître le compte. **Coût** : une signature par abonné et par mois, une date sur la fiche.
**Limites** : la fiche dit alors à tous jusqu'à quel mois un deuxième profil est payé, donc qu'il s'agit d'un profil ajouté ; il faudrait donner la même date au profil principal. Avec très peu d'abonnés, l'heure suffit à
rapprocher deux profils.
