# Offre Confort : quoi vendre, à quel prix (26 décembre 2026)

Demande du propriétaire : partir du vrai coût de l'app (disque, bande passante, puissance), des besoins présents et futurs, et en
déduire le contenu et le prix. **Décidé (D42-180)** : 3,50 € par
mois (27 décembre ; 4,50 € la veille) ; thèmes et « Mes couleurs » dans l'abonnement. Le reste est une proposition (§5).

## 1. Ce que coûte une personne active

Usage supposé (à remplacer par des mesures après la sortie) : 40 messages par jour, 20 Mo de photos et vidéos par jour, une heure d'appel
par mois passant par notre relais.

| Ressource | Par personne | Ce que tient une machine à 235 € HT par mois | Limite atteinte vers |
|---|---|---|---|
| Bande passante | ≈ 1,5 Go sortants par mois | 3 Gbit/s sans compteur | 80 000 actifs (heures de pointe à 5 fois la moyenne) |
| Écriture en base | ≈ 250 par jour | ≈ 2 000 par seconde, mesuré ici (0,46 ms par dépôt) | 100 000 actifs |
| Disque | ≈ 12 Mo en attente (fichiers effacés dès réception) | 1,9 To | 150 000 actifs, sauf abus |
| Calcul des jetons | ≈ 0,1 s par jour | négligeable | — |

Machine : OVH Advance-1, 64 Go de mémoire, 4 disques de 960 Go (115 + 42 + 78 € HT ; catalogue public d'OVH du 26 décembre).
Mesures prises sur la machine de développement, à refaire sur le vrai serveur.

| Étape | Machines | Coût par mois | Par actif |
|---|---|---|---|
| Lancement, 5 000 actifs | celle d'aujourd'hui | ≈ 55 € | 1,1 centime |
| 50 000 actifs | une grosse, une pour les appels | ≈ 350 € HT | 0,7 centime |
| 200 000 actifs | quatre à six | ≈ 1 200 € HT | 0,6 centime |

**Conclusion : les machines ne coûtent presque rien par personne.** Ce qui coûtera, c'est le reste : audit extérieur, juriste,
signalements à traiter, aide, ton temps. Signal montre l'ordre de grandeur : 14 millions de dollars de technique par an, 19 de salaires
([Signal, 2023](https://signal.org/blog/signal-is-expensive/)) ; et sa première dépense technique, la vérification des numéros de
téléphone (6 millions), n'existe pas chez nous.

Deux points de vigilance :
- **5 Go en attente par compte, gratuits** : 400 comptes malveillants suffisent à remplir le disque. Le quota par jetons et un plafond
  général sont obligatoires avant d'ouvrir les fichiers.
- **Appels de groupe en vidéo** : à 6, jusqu'à 16 Mbit/s au relais, réglé aujourd'hui à 150 Mbit/s pour tout le monde, soit neuf
  appels à la fois. Premier plafond réel, à remonter avec une machine à part.

**Le serveur actuel (≈ 500 € par an ; modèle, disque et débit à confirmer).** App ouverte en même temps : depuis le 29 décembre 2026, d'après la
mémoire (20 % à 64 Kio par téléphone : ≈ 2 900 sur 4 Gio, 11 800 sur 16 Gio, 47 000 sur 64 Gio ; 10 000 fixes avant), au-delà réponse « occupé ». Mesuré le 26 décembre avec 7 502 connexions au repos : ≈ 50 Ko
chacune dans notre serveur, soit ≈ 0,5 Go pour 10 000 (Caddy et le chiffrement TLS non comptés, essai sans trafic). Avec l'usage du §1 et des
heures de pointe à 5 fois la moyenne, le réseau limite avant : ≈ 13 000 personnes actives par jour à 500 Mbit/s, ≈ 26 000 à 1 Gbit/s (60 % du
débit). Appels relayés : 150 Mbit/s et 200 places, soit ≈ 80 appels vidéo à deux ; les appels directs ne passent pas par nous. Disque
mécanique : bien moins de messages par seconde, à mesurer. Équilibre : 42 € par mois ÷ 2,48 € ≈ 17 abonnés.

## 2. Ce qui nous reste sur chaque abonné

TVA de 20 % et commission de 15 % des magasins retirées (petites entreprises, à vérifier à la signature), avant cotisations et impôts.

| Prix | Net par mois, au mois | Net par mois, à l'année | Pour payer 350 € de machines | Pour dégager 4 000 € par mois |
|---|---|---|---|---|
| 7,99 € et 59 € | 5,66 € | 3,48 € | 77 abonnés | 875 abonnés |
| 5,99 € et 49,99 € | 4,24 € | 2,95 € | 98 | 1 110 |
| 4,50 € et 39,99 € | 3,19 € | 2,36 € | 126 | 1 440 |
| **3,50 € (décidé), au mois seulement** | 2,48 € | — | 141 | 1 613 |
| 4,99 € et 39,99 € | 3,53 € | 2,36 € | 119 | 1 360 |

(moitié au mois, moitié à l'année.) Avec 2 % d'abonnés, ordre de grandeur courant pour une app gratuite, 1 000 abonnés demandent
50 000 personnes actives. Repères en France : Telegram Premium 5,49 € par mois ; Snapchat+ 3,99 € par
mois et environ 46 € par an (relevés de tiers, qui varient de 3,99 à 4,59 €).

À 7,99 € on serait 45 % plus cher que Telegram, pour une app que personne ne connaît encore. Mais à 4,99 € il faut 55 % d'abonnés
en plus pour gagner autant. Baisser un prix se fait en un jour ; l'augmenter fâche ceux qui sont déjà là.

## 3. Quoi vendre

Trois règles : la protection de base est gratuite, l'anonymat en plus est payant (D42-181) ; ce qui sert à parler est gratuit, l'autre n'a jamais besoin de payer ; ce qui est vendu
est, autant que possible, **donné par le serveur** (D42-178), sinon une app modifiée l'a sans payer.

| Fonction | Qui l'accorde | Coût pour nous | Avis |
|---|---|---|---|
| Pseudo : 1 changement par mois au lieu de 1 par an (D42-306) | serveur | nul | **Confort**, déjà décidé |
| Appels+ : partage d'écran en haute définition, fond flou ou en image | téléphone, relais en partie | quelques centimes | **Confort**, déjà décidé |
| Envoyer plus tard, réponse d'absence | téléphone | nul | **Confort** |
| Traduction sur le téléphone | téléphone | nul | **Confort** |
| Thèmes, « Mes couleurs », fonds dessinés, effets, réactions et stickers animés | téléphone | nul | **Confort**, décidé ; 3 thèmes gratuits sur 12 (proposé) |
| Profil animé, bannière, pseudo en couleur dans les discussions | téléphone, chiffré | presque nul | **Confort** ; la couleur du pseudo est nouvelle |
| Belles icônes de l'app, sonneries et sons | téléphone | nul | **Confort**, nouveau ; l'icône discrète reste gratuite |
| Un thème et un lot de stickers nouveaux chaque mois | téléphone | ton temps | **Confort**, nouveau : donne une raison de rester |
| Dossiers et épingles | téléphone | nul | **Gratuit**, sans limite |
| Badge « Soutien » | téléphone | nul | **Confort**, éteint au départ |
| 2e profil fixe | app | nul | **Confort** ; hors ligne si l'abonnement s'arrête |
| Pseudo jetable, 1 en même temps | serveur pour les créations | nul | 1 création par mois gratuite, 1 par jour en **Confort** |
| Changer sa voix | téléphone | nul | **Confort** |
| Icône discrète, minuteurs, message protégé, verrou | téléphone | nul | **Gratuit**, déjà décidé |
| Appels, groupes, fichiers de 5 Go | serveur | le vrai coût | **Gratuit** : sert à parler |

Écartés :
- **20 Go en attente au lieu de 5** : jusqu'à 1,90 € par mois de disque pour un abonné qui remplit tout (235 € pour 1,9 To), la moitié de
  ce qu'il rapporte ; et le 14 décembre a décidé que l'abonnement ne touche pas aux fichiers.
- **Plus de pseudos jetables** : on vendrait un moyen de revenir après un blocage.

**Faiblesse honnête** : presque tout ce qui est vendu vit dans le téléphone ; une app modifiée l'aurait donc sans payer. Acceptable, car cela
ne coûte rien au serveur et ne met personne en danger ; seuls le changement de pseudo et la création de jetables sont vraiment gardés par le serveur.

Plus tard, si l'usage le demande : ordinateur relié au téléphone (gratuit, attendu de tous), offre pour associations et petites
entreprises, à part. Jamais : publicité, données vendues, abonnement exigé de l'autre.

Le serveur sait qu'un pass est valable, jamais à quel compte il appartient : ces avantages doivent passer par des jetons anonymes.
Limite honnête : un 4e changement de pseudo dans l'année montre au serveur que ce compte est abonné.

## 4. Offre

- **3,50 € par mois** (décidé). Proposé : un mois d'essai à la sortie.
- Contenu : les lignes « Confort » du §3. Ce que les autres voient (profil, couleur du pseudo, stickers) donne le plus envie de s'abonner,
  et l'autre les voit sans payer.
- Refusé, même si Snapchat+ vend de telles choses : voir qui a regardé un profil ou relu un message, meilleur ami, lire sans que l'autre le sache.
  Ce serait vendre la vie privée de l'autre.
- Prix revu après six mois, sur trois mesures : actifs, abonnés, départs.

## 5. À trancher

Rien. Décidé le 27 décembre : au mois seulement, pas d'offre à l'année.

Décidé le 26 décembre : renouvellement automatique dans les apps, à la place de « sans renouvellement automatique » (14 décembre). Le site
garde le paiement unique (D42-121).
