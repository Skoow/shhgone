# Durées, place et surcharge : étude (1er janvier 2027)

Demande du propriétaire. Les durées viennent du code au commit `c20f24d`, ou de la conception quand rien n'est codé. Les tailles et les temps marqués « mesuré » l'ont été ce jour-là, sur la machine
d'essai partagée (4 cœurs à 2,3 GHz). Le reste est un calcul, avec ses hypothèses.

**En bref**

- **Durées** : une cinquantaine aujourd'hui, neuf défauts. Cinq durées suffisent pour tout ce que voit une personne : **6 h, 24 h, 7 jours, 30 jours, 13 mois**, plus celles des Moments (3, 7 ou 15 jours).
- **Place** : sur 500 Go, environ 240 Go pour les fichiers. **72 personnes** suffisent à les remplir si chacune remplit son espace ; un usage ordinaire en porte environ **60 000 actives par jour**.
- **La vraie limite** : 20 000 téléphones connectés en même temps, atteinte à peu près au même moment que le disque.
- **Le danger** n'est pas l'usage ordinaire, mais une centaine de faux comptes. Le serveur le freine maintenant ; les jetons d'espace bornent chaque compte ; il faut encore l'attestation de l'app obligatoire (§4).

## 1. Toutes les durées

### Ce qui attend sur le serveur

| Quoi | Aujourd'hui | Où | Proposé |
|---|---|---|---|
| Message, réaction, accusé | effacé dès que tous l'ont reçu, 7 jours au plus | `boites/purge.go` | 7 jours |
| Photo, vocal, vidéo | reçu par tous, ou 7 jours | `boites/fichiers.go` | 7 jours |
| Document | reçu par tous, ou **24 h** | `boites/fichiers.go` | 7 jours, codé (D42-299) |
| Gros fichier, plus de 50 Mo | **6 h après la fin de l'envoi**, arrondies à l'heure suivante ; 1 h de plus au maximum pour qui le télécharge | `fichiers.go`, codé ce jour (D42-298) | décidé |
| Envoi abandonné | 1 h sans rien recevoir ; Moment : 2 h ; morceaux d'un point de reprise : 1 à 2 jours | `fichiers.go`, `moments.go`, `purge.go` | inchangé, invisible |
| Droit de lire ou d'envoyer un fichier | 6 h, puis redemandé | `handlers_boites_fichiers.go` | inchangé |
| Publication d'un canal | 7 jours au plus | `2027-01-01-canaux-design.md` | 7 jours |
| Moment public | 3, 7 ou 15 jours selon l'offre | `offres/offres.go` | inchangé |
| Conversation (point de reprise) | 430 à 437 jours sans ouverture ; 30 jours si jamais utilisée | `boites/purge.go` | inchangé |

### Ce que la personne choisit, ou voit

| Quoi | Aujourd'hui | Proposé |
|---|---|---|
| Effacement des messages, après lecture | dès lu (30 s), 1 h, 1 jour, 7 jours | inchangé |
| Affichage protégé | 30 s | inchangé |
| Message épinglé | 24 h | inchangé |
| Question | 24 h | inchangé |
| Sondage | 1 h, 1, 3 ou 7 jours | 1 h, 1 ou 7 jours |
| Groupe à durée | toujours, 1, 3, 7 ou 30 jours | toujours, 1, 7 ou 30 jours |
| Identité jetable | 7 jours, prolongée une fois | codé (D42-303) |
| Position en direct | 15 min, 1 h ou 8 h | inchangé |
| Trajet | gardé 72 h ; vu sur 1, 6 ou 24 h | inchangé ; l'app ne montre pas les 72 h |
| Rendez-vous | 10 min de sursis, prolongé de 30 min | inchangé |
| Appel | 4 h, puis rappeler | inchangé |
| Vidéo filmée | 5 min dans une discussion, 3 min pour un Moment | décidé (D42-290) |
| Historique des appels, sur le téléphone | 30 jours | inchangé |
| Verrou de l'app | immédiat, 15 min, 1 h, 6 h ou désactivé | inchangé |

### Liens, demandes, compte

| Quoi | Aujourd'hui | Proposé |
|---|---|---|
| QR, code pour relier un appareil | 2 min | inchangé |
| Lien de contact | 24 h, arrondies à l'heure suivante | inchangé |
| Lien de groupe | rien de codé ; durée ou permanent | 24 h, 7 jours ou permanent |
| Demande de contact | 30 jours au serveur, 29 dans l'app | inchangé : la marge évite une réponse perdue |
| Demande d'entrée dans un canal | 7 jours | inchangé |
| Nom de compte libéré | réservé 30 jours | inchangé |
| Étape de connexion ; inscription | 15 min ; 30 min | inchangé, invisible |
| Geste grave en attente | 24 h | inchangé |
| Session du téléphone | 30 jours sans ouvrir l'app, et **90 jours au plus** | 13 mois sans ouvrir, sans autre plafond, codé (D42-299) |
| Session du site | 2 h sans usage | inchangé |
| Compte jamais ouvert | effacé entre 13 et 14 mois | inchangé |

### Modération et exploitation

| Quoi | Aujourd'hui | Proposé |
|---|---|---|
| Blocages successifs | 24 h, 3, 7, puis 30 jours | inchangé |
| Compte banni | effacé après 7 jours | inchangé |
| Signalement : compté ; gardé sans suite | 30 jours ; 90 jours | inchangé |
| Texte d'une contestation, preuve d'un Moment retiré | 30 jours | inchangé |
| Sauvegarde des comptes | 30 jours | inchangé |
| Traces d'un incident | 6 mois | inchangé |
| Lien du panneau ; session | 10 min ; 7, 15 ou 30 jours | inchangé |
| Chiffres du panneau | 400 jours par jour, puis par mois sans limite | 5 ans par mois |

Les délais techniques (attestation 35 min, captcha 10 min, laissez-passer 1 h, clés de demande 30 jours) ne se voient pas. Ils restent.

### Les défauts trouvés

1. **Le téléphone est déconnecté tous les 2 à 3 mois**, même utilisé chaque jour (`compte/sessions.go`, 90 jours comptés depuis le mois d'ajout), et après 30 jours d'absence, alors que le compte vit 13 mois. **À corriger en
   premier.** *Risque* : un téléphone volé reste connecté plus longtemps. Le verrou de l'app et la déconnexion à distance le couvrent.
2. **Un document attend 24 h, une photo 7 jours.** Un proche absent un week-end perd le document et garde la photo. De plus, le serveur apprend ainsi que c'est un document. Une seule durée supprime les deux problèmes.
3. **D42-257 se contredit** : « 24 h au plus » pour les fichiers, puis 7 jours pour les photos, vocaux et vidéos.
4. **Identité jetable, vidéos, Moments** : chaque fois deux ou trois durées selon le texte lu. Corrigé par D42-298 et D42-299 : 7 jours, prolongeable ; 5 et 3 min ; 3, 7 ou 15 jours.
5. **Espace** : 5 Go par compte en sept jours, pour tous (`2027-01-01-gros-fichiers-et-espace-design.md` §3).
6. **Durée d'un fichier arrondie à l'heure vers le bas** : un document vit entre 23 et 24 h. Sans gravité ; corrigé pour les gros fichiers.
7. **Minuteurs de 5 min et de 30 jours** : encore lus par le moteur, plus jamais proposés. Sans danger ; à retirer avec le prochain format.
8. **Trajet** : gardé 72 h, montré sur 24 h au plus.
9. **Chiffres du panneau** : 5 ans demandés, les mois sont gardés sans limite.

### La règle proposée

> Reçu, c'est effacé du serveur. Pas encore reçu : **7 jours**, ou **6 h** pour un gros fichier. Un lien ou une question : **24 h**. Une demande ou une preuve : **30 jours**. Un compte jamais ouvert : **13 mois**.

**Pourquoi 6 h et non 1 h pour un gros fichier.** En 1 h, recevoir 3 Go demande 6,7 Mbit/s sans une coupure, app ouverte, et la personne doit être là. En 6 h, 1,1 Mbit/s suffit. Le
disque y perd peu : un fichier est effacé dès qu'il est reçu, donc seuls les fichiers que personne ne prend attendent 6 h.

## 2. Ce qui compte dans l'espace

L'espace (3, 5 ou 10 Go) est **ce qui attend encore sur le serveur**. Rien de ce qui est sur le téléphone n'y entre.

| | Compte ? | En une phrase |
|---|---|---|
| Photo, vocal, vidéo, document envoyés | oui | jusqu'à ce que tous les destinataires les aient reçus, 7 jours au plus |
| Gros fichier | oui | jusqu'à sa réception, 6 h au plus |
| Même fichier envoyé à un groupe | oui, une fois | une seule copie pour tout le groupe |
| Même fichier envoyé à trois personnes | oui, trois fois | trois copies, chacune avec sa clé |
| Moment public | oui | pendant 3, 7 ou 15 jours |
| Moment pour mes contacts | oui, une fois par contact | un envoi chiffré à chacun, effacé dès qu'il est reçu |
| Publication d'un canal | oui, pour l'administrateur qui publie | une copie pour tous les abonnés |
| Message écrit, réaction, sondage, position | non | trop petit ; le débit de chaque conversation est borné |
| Fichier reçu | non | il compte pour qui l'envoie |
| Appel | non | rien n'est gardé |
| Profil, contacts, réglages | non | 36 Ko par compte |
| Photo jointe à un signalement | non | signaler ne doit rien coûter |

**Un gros fichier** : un seul à la fois par conversation, 2 Go au plus, compté comme le reste.

**À regarder** : un Moment de 50 Mo pour 100 contacts ferait 100 copies, soit 5 Go : plus que l'espace gratuit. Il faut une seule copie pour tous, comme pour un groupe ; rien n'est codé, c'est à régler
dans la conception des Moments.

## 3. Le serveur de 500 Go

### Les parts

| Part | Go | Raison |
|---|---|---|
| Système, Docker, images, journaux | 20 | |
| Marge jamais remplie | 75 | 15 % : l'alerte urgente part à 90 % |
| Comptes | 11 | 36 Ko par compte, mesuré sur 5 000 : 170 000 comptes, et la place d'une copie pendant la sauvegarde |
| **Messages** | 60 | 20 % de `SHH_STORAGE_MAX` |
| **Fichiers** | 240 | 80 % |
| **Moments publics** | 75 | un quart de `SHH_STORAGE_MAX`, en plus |
| **Photos des signalements** | 19 | un seizième, en plus |
| Total | 500 | avec `SHH_STORAGE_MAX` = 300 Go |

Le réglage actuel est de 200 Gio (215 Go) : 172 Go de fichiers, et 120 Go environ qui ne servent à rien. Il pourra passer à 280 Gio. Les sauvegardes de 30 jours sont sur un autre serveur ; les
deux disques en miroir protègent d'une panne, ils n'ajoutent pas de place.

### Si chacun remplit son espace

| Offre | Comptes pour remplir 240 Go |
|---|---|
| Gratuit, 3 Go | 80 |
| Confort, 5 Go | 48 |
| Premium, 10 Go | 24 |
| 90 % gratuits, 7 % Confort, 3 % Premium | **72** |

L'espace est donc une limite par personne, pas une place réservée. Il faut empêcher quelques comptes de tout prendre (§4).

### Usage réaliste

**Hypothèses**, par personne active et par jour, à remplacer par les vraies mesures dès l'ouverture :

- 4 photos de 0,4 Mo, un vocal de 30 s, une vidéo de 30 s tous les 5 jours (9,4 Mo), un document de 3 Mo tous les 20 jours : **3,8 Mo** ;
- un gros fichier de 500 Mo par mois : **17 Mo** par jour en moyenne, gardé 3 h ;
- 80 % reçus en 10 min, 15 % en 12 h, 5 % jamais, donc effacés après 7 jours : attente moyenne de **10 h** ;
- 10 conversations à deux par compte : une moitié chacun, **350 Ko** avec les points de reprise (66 Ko par conversation, mesuré) ;
- une personne sur 20 publie des Moments : 4 Mo par jour.

| Ce qui limite | Par personne | Nombre possible |
|---|---|---|
| Fichiers, 240 Go | 3,7 Mo | **65 000 actives par jour** |
| Messages, 60 Go | 350 Ko, active ou non | **170 000 comptes** |
| Moments publics, 75 Go | 0,7 Mo | 107 000 actives par jour |
| Téléphones connectés | un | **20 000 en même temps**, soit 65 000 à 100 000 actives par jour si 20 à 30 % sont là à l'heure de pointe |
| Sortie réseau | 27 Mo par jour | 90 000 actives par jour |

**Réponse : environ 60 000 personnes actives par jour, ou 170 000 comptes.** Le chiffre le moins sûr est « 5 % jamais reçus » : à 10 %, le disque tombe à 48 000
actives par jour.

### Sortie réseau

- Ligne de 1 Gbit/s. 70 % utilisables, moins 150 Mbit/s réservés aux appels relayés : **550 Mbit/s** pour les fichiers.
- Par personne : 27 Mo par jour, un dixième à l'heure de pointe, soit 6 kbit/s. Donc 90 000 personnes.
- À 60 000 actives : 370 Mbit/s à l'heure de pointe, et **50 To par mois**. À vérifier dans le contrat de l'hébergeur avant de louer.
- Au pire : 550 Mbit/s, ce sont 5,9 To par jour, soit 2 000 fichiers de 3 Go.

### Quand agrandir

Au premier de ces seuils, atteint trois jours de suite :

| Mesure | Seuil | Environ |
|---|---|---|
| Fichiers en attente | 70 % de leur part (168 Go) | 45 000 actives par jour |
| Messages | 70 % de leur part (42 Go) | 120 000 comptes |
| Téléphones connectés à la pointe | 14 000 | 47 000 à 70 000 actives par jour |
| Sortie à l'heure de pointe | 400 Mbit/s | 65 000 actives par jour |

Deux disques de 2 To multiplient la place par quatre, mais pas le nombre de téléphones. Le disque se change donc en premier, puis la machine.

## 4. Surcharger le serveur

Une app modifiée, ou beaucoup de faux comptes. « Ajouté » : codé avec cette étude.

### Disque

| Attaque | Ce qui bloque | Ce qui manque |
|---|---|---|
| Réserver des fichiers sans rien envoyer | **Ajouté** : 30 Go créés par jour et par connexion, 100 Go par adresse IPv4 ou /48 (`limits/compte.go`) ; envoi muet effacé après 1 h (`boites/fichiers.go`) | un compte : 5 Go en sept jours, 10 Go au pire avec une app modifiée (`2027-01-01-gros-fichiers-et-espace-design.md` §3) |
| Remplir la place des fichiers | plafond `SHH_STORAGE_MAX`, place réservée avant le premier octet. **Ajouté** : le dernier quart refuse les gros fichiers ; un seul gros par personne et par conversation | avec les jetons, il faudra encore environ 80 comptes gratuits. Seule l'attestation de l'app rend ces comptes chers |
| Remplir la place des messages | 256 Mio par jour et par connexion, 768 Mio par IPv4 ou /48 ; 26 Mo par conversation ; un jeton par conversation créée | rien : 80 adresses pendant un jour entier, et l'alerte part avant |
| Remplir la place des Moments | 10 photos et 10 vidéos par jour et par identité ; place à part. **Ajouté** : mêmes 30 et 100 Go que les fichiers | **fait** : ils comptent dans l'espace, par jetons |
| Remplir les comptes de demandes | 200 par boîte, 150 jetons par jour et par compte, 30 jours (`annuaire/boites.go`) | 150 par jour, contre 50 dans l'app : à ramener à 50 quand la création des conversations aura son propre jeton |
| Grossir ses coffres | 256 Kio chacun, donc 512 Kio par compte au lieu de 20 ; 600 écritures par heure | rien : 10 000 faux comptes prennent 5 Go, et il faut 20 jours pour les créer |

### Processeur et base

| Attaque | Ce qui bloque | Ce qui manque |
|---|---|---|
| Demander des signatures en boucle | 254 jetons par jour et par compte, 24 lots de laissez-passer par heure, deux calculs à la fois, file courte puis refus (`privacypass.go`) | rien |
| Faux jetons à vérifier | 1 000 par heure et par connexion ; 0,08 ms chacun | rien |
| Essais de connexion, codes, récupération | 60 débuts par minute, 20 codes par jour, échecs comptés (`limits/compte.go`) | rien |
| Requêtes en masse | 600 par minute et par connexion, 6 000 par bloc ; pare-feu devant Caddy (`debit-pare-feu.nft`) | une attaque de très nombreuses adresses dépend de la protection de l'hébergeur |
| Ouvrir des connexions | 500 par connexion, 1 500 par bloc, un huitième des places au plus | rien |
| Écrire sans arrêt dans une conversation | 60 messages par minute et par conversation | rien |

### Comptes

| Attaque | Ce qui bloque | Ce qui manque |
|---|---|---|
| Créer des comptes en série | 10 par jour et par connexion, 100 par bloc, captcha, 500 par jour pour tout le serveur | **l'attestation de l'app** : codée, éteinte (`SHH_ATTESTATION`). À rendre obligatoire à l'ouverture |
| Fermer l'inscription à tous | le dernier quart des 500 ne va qu'à des adresses neuves | 4 blocs prennent déjà les trois quarts. 500 par jour font aussi 170 000 comptes en 11 mois au mieux : à relever avec le succès |

### Sortie réseau

| Attaque | Ce qui bloque | Ce qui manque |
|---|---|---|
| Télécharger sans fin | deux fois la taille par lecteur, trois pour un gros fichier ; 1 500 segments par minute. **Ajouté** : 25 000 segments par jour et par connexion (100 Go), 200 000 par bloc (800 Go), sur 5,9 To que passe la ligne | huit blocs prennent encore la ligne pour un jour |
| Un fichier pour un groupe de 200 faux comptes | le plafond ci-dessus : c'est l'adresse qui lit qui est bornée | un gros fichier de 3 Go dans un vrai groupe de 200 fait sortir 600 Go, un dixième de la journée. Décidé et codé (D42-303) : 2 Go, groupes de 10 au plus, soit 18 Go |
| Publication d'un canal | 50 Mo au plus, réservée aux administrateurs | 50 Go pour 1 000 abonnés : acceptable |

### Notifications

Rien n'est codé. À tenir dès le départ : une notification par conversation et par minute au plus, toujours vide, jamais pour un inconnu sauf une demande ; un jeton d'appareil refusé par Apple ou Google est effacé.

### Relais d'appel

| Attaque | Ce qui bloque | Ce qui manque |
|---|---|---|
| S'en servir comme tuyau gratuit | vers nos seules places, 2,5 Mbit/s chacune, 4 h, 10 par appareil, 24 par adresse (`shhcheck/turn.go`) | rien |
| Prendre toutes les places | **Ajouté** : le dernier quart ne va qu'à une adresse qui n'en tient aucune. Avant, neuf adresses fermaient les appels à tous | 200 places font **100 appels à deux** en même temps : trop peu pour 60 000 personnes. À relever avec des mesures ; 150 Mbit/s portent plus de 1 000 voix |

### Ce qui reste vrai

Un attaquant qui a beaucoup d'adresses et beaucoup de vrais téléphones ralentit ou remplit le serveur. Les limites rendent l'attaque chère, longue et visible ; elles ne la rendent pas impossible. Dans l'ordre, pour
l'ouverture : attestation obligatoire, puis protection de l'hébergeur vérifiée au contrat.

Limite des ajouts : une adresse IPv4 partagée par des milliers de téléphones (réseau mobile) partage ses 100 Go. À 4 Mo de photos et de documents par personne, elle en porte 25 000 ; avec les gros
fichiers, 5 000.
