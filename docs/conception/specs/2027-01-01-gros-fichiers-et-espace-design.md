# Gros fichiers, et espace de 5 Go (D42-289, D42-294, D42-298, D42-303)

**Codé : serveur, durée, taille et un seul gros fichier par conversation (§1) ; moteur et app, envoi et réception sans copie (§5) ; jetons d'espace, serveur et moteur (§3). Conception seulement : permis (§2).** Les fichiers restent fermés (`SHH_FICHIERS=0`).
Chiffres et hypothèses : `docs/conception/etudes/2027-01-01-durees-et-place.md`.

## 1. Un gros fichier

- **Gros** : au-delà du palier de 50 Mo (800 morceaux). Le serveur ne voit que le palier, jamais la taille exacte. **2 Go au plus**, pour tous (D42-303), dans une discussion à deux ou un groupe de
  **10 personnes au plus**, auteur et invités compris ; le serveur compte les lecteurs de la boîte, quoi que dise l'app. Au-delà, 50 Mo au plus.
- **App modifiée** : le palier contient 2 Gio et le serveur ne voit que lui ; les 7 % au-dessus de 2 Go sont refusés par le téléphone qui reçoit, sur la taille du manifeste, avant d'écrire un octet.
- **6 h** (`HeuresGros`), comptées depuis la **fin de l'envoi** et arrondies à l'heure suivante ; le serveur les impose, quoi que dise l'app. Le propriétaire pensait à 1 h : recevoir 2 Go en 1 h demande 4,4 Mbit/s sans une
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

## 3. L'espace : 5 Go pour tous, des jetons tenus par le serveur (codé, D42-303)

Il n'est dans aucune offre et l'app n'en parle que plein : « attendez que le fichier précédent soit reçu ». Il protège le disque du serveur.

**Ce qui compte** : tout ce qui pèse. Photos, vidéos, vocaux et fichiers, dans une discussion ou un groupe, et les Moments, publics ou privés. Les messages écrits et les réglages pèsent trop peu pour un jeton : ils ont leur propre
plafond, plus bas.

1. **Un jeton donne 50 Mo de place dans une conversation** (800 morceaux), jusqu'à sept jours après le jour de sa clé, ce jour compris. Il est anonyme : signé en aveugle pour le compte, vérifié par la connexion des
   conversations, qui ne dit pas le compte (Privacy Pass, même bibliothèque que les autres jetons, sorte 6, une clé par jour).
2. **Un lot de 14 par jour**, toujours entier et pris que l'on envoie ou non : le prendre ne dit rien des envois. Un compte neuf, ou un téléphone resté éteint, prend les lots des sept derniers jours : 98 jetons, **5,1 Go**.
3. L'app envoie un fichier sans jeton. S'il manque de la place, le serveur répond combien de jetons, ne crée rien, et l'app refait la demande avec eux, les plus anciens d'abord : 1 pour une photo dans une nouvelle
   conversation, 41 pour 2 Go.
4. Dans cette conversation, un fichier effacé **rend sa place aussitôt**. Cinquante photos tiennent donc dans un seul jeton.
5. **Ailleurs, la place s'échange.** Dès que le serveur efface un fichier (reçu par tous, annulé ou échu), le jeton qui le portait vaut un jeton neuf. L'app le présente avec une demande en blanc ; si la place est
   libre, le serveur marque le jeton rendu et signe la demande. Le jeton neuf n'a aucun lien avec le premier, et sert dans une autre conversation. L'app le fait seule, quand sa réserve ne suffit plus. Trois fois 2 Go
   dans la semaine passent donc, chacun après la réception du précédent.
6. **Un Moment public prend la même place**, avec les mêmes jetons : un jeton porte dix photos ou une vidéo. Il la rend dans la minute qui suit sa fin ou sa suppression. Un Moment privé est un fichier envoyé.

| Élément | Où |
|---|---|
| Lots | `POST /api/directory/space`, session du compte (`annuaire/espace.go`) ; clés signées dans `GET /api/directory/token-keys`, champ `espace`, absentes quand les fichiers sont fermés |
| Dépôt | demande `0x0A`, 0 à 41 jetons à la fin ; réponse `0x87` `2 ‖ n` : il en manque n (`boites/places.go`) |
| Échange | `POST /api/directory/space/return`, **sans session** : 1 à 41 jetons et autant de demandes en blanc ; pour chacun `prise`, `rendue` et sa signature, `neuf` ou `perdu` |
| Moments publics | `POST /api/moments`, champ `jetons` ; 409 `espace` et `manque` : il en manque ce nombre (`annuaire/moments.go`, `PlacerMoment` dans `boites/places.go`). Le moteur ne publie pas encore de Moments |
| App | `engine/messagerie/src/espace.rs` ; réserve chiffrée du téléphone, effacée par « Se déconnecter » : les jetons, et sept jours au plus ceux présentés, par conversation |

**Pourquoi le jeton suffit comme preuve.** Il n'est connu que de l'app et du serveur, et le serveur sait dans quelle boîte il est. L'échange ne nomme donc ni boîte ni compte. Le jeton neuf est signé sous la clé du même
jour : il ne vaut pas plus longtemps que le premier. Aucune cryptographie nouvelle : c'est la même signature en aveugle que pour les lots.

**File de signature à part.** Un lot prend 55 ms, les jetons de recherche et de demande sont attendus à l'écran. Lots et échanges d'espace ont leur propre file : si tous les comptes prennent leur lot au même moment,
personne n'attend pour chercher ou demander quelqu'un. Un compte ou un jeton n'y a qu'une demande à la fois ; file pleine, la réponse est « réessayer » et rien n'est changé.

**Ce que le serveur garde** : l'empreinte de chaque jeton déposé, la boîte, le lecteur anonyme et le jour de la clé, sept jours au plus ; jeton rendu, aussi
l'empreinte de la demande en blanc signée. Il sait déjà que ce lecteur envoie dans cette boîte ; rien ne relie deux boîtes entre elles
ni au compte. L'app y veille : elle inscrit un jeton à sa conversation avant de le présenter, ne le présente jamais ailleurs, et ne mêle jamais deux conversations dans un échange. Le nombre de lots pris par un compte n'est qu'en mémoire, sous une empreinte à clé.

| App modifiée | Ce qui se passe |
|---|---|
| Ne pas compter | le serveur refuse le fichier sans place |
| Rejouer un jeton, même dans vingt boîtes en même temps | empreinte unique en base : une seule boîte le garde |
| Demander plus de jetons | deux lots par jour et par compte : le second sert après une déconnexion ou une réponse perdue. Au pire **10 Go** au lieu de 5 |
| Redémarrage du serveur | les lots se redemandent : 10 Go de plus, une fois par redémarrage |
| Inventer un jeton, ou en présenter d'une autre sorte | signature vérifiée sous la clé d'espace du jour |
| Rendre deux fois la même place | le jeton est marqué rendu en base, dans la même écriture que le contrôle ; la même demande redonne la même signature, une autre n'a rien |
| Rendre sans avoir envoyé | jeton jamais déposé : rien n'est signé, il sert encore tel quel |
| Rendre pendant que le fichier est là, ou pendant qu'on en crée un autre | place et fichiers comptés dans la même écriture : `prise` |
| Redéposer un jeton rendu | refusé |
| Rejouer après un redémarrage | les jetons rendus sont en base, pas en mémoire |
| Envoyer, effacer, rendre en boucle | jamais plus de place à la fois. Chaque tour coûte une signature (4 ms) et une ligne de sept jours, sous les limites par adresse (1 000 appels par heure, 10 000 par /48) |
| Servir un jeton à un Moment et à une conversation | une seule base garde tous les jetons : un seul des deux l'obtient |
| Publier sans place, ou supprimer puis republier en boucle | place vérifiée avant d'écrire ; 10 photos et 10 vidéos par jour comme avant |
| Prêter ses jetons | sans gain : le total ne change pas |
| Déposer le dernier jour | le fichier reste jusqu'à sa propre échéance : deux fois l'espace au plus, quelques jours |
| Créer des comptes | l'attestation de l'app, un compte par téléphone ; c'est le vrai plafond |

**Limites**

- **L'heure et l'adresse** : en mémoire, le serveur peut voir un échange, puis un dépôt ailleurs, arriver presque ensemble de la même adresse. Il le pouvait déjà pour deux envois qui se suivent. Rien n'en est écrit.
- **Un fichier reçu sur un téléphone éteint depuis** : la place se rend quand tous ont dit « fini » ; sinon à l'échéance du fichier.
- **« Se déconnecter »** efface la liste des jetons présentés : leurs places attendent alors l'échéance.
- **Serveur muet pendant l'échange** : l'envoi se refait plus tard, avec les mêmes demandes ; rien n'est perdu.
- **Troisième déconnexion en sept jours** : plus de lot pour les jours déjà pris deux fois ; au plus tard le lendemain, 14 jetons.
- **App tuée** avant la réponse : rien n'est perdu. Les jetons restent inscrits à la conversation et repartent avec l'envoi suivant ; un jeton que le serveur n'a jamais vu revient dans la réserve à l'échange.
- **Messages écrits** : hors de l'espace, chacun sous plusieurs plafonds : 60 par minute et 26 Mo en attente par conversation, 7 jours ; 256 Mio par jour et par connexion, 768 Mio par IPv4 ou bloc /48 (D42-116), soit environ
  6 Go en attente au plus depuis une même adresse. **Ce n'est pas un plafond par compte** : le serveur ne sait pas quel compte écrit dans une boîte, et c'est voulu. Une app modifiée peut donc dépasser un peu 5 Go par ce chemin, et plus en changeant
  d'adresse ; au pire, la messagerie entière ne prend que 20 % du disque, et les fichiers n'en souffrent pas.
- **Réglages, profil, demandes** : deux coffres de 256 Kio au plus par compte, remplacés et non ajoutés ; une demande de contact coûte trois jetons anonymes sur 150 par jour ; un point de reprise fait 1 Mio au plus par groupe et
  compte dans les octets du jour ; trois signalements par compte et par jour.
- **Moments publics** : un jeton dit alors de quelle identité publique il vient, déjà connue par le Moment. Un jeton rendu puis échangé n'a plus ce lien. Un Moment gardé comme preuve après sa fin rend quand même sa place : la
  garder dirait à l'auteur qu'il est signalé. Plus de sept jours en ligne (offres à venir) : la place n'est comptée que sept jours ; à régler avec l'abonnement.

### Coût

Machine d'essai partagée : un lot prend 55 ms, la vérification d'un jeton 0,05 à 0,08 ms. Créer un fichier prend 1,0 ms sans jeton, 1,2 ms avec un et 14 ms avec 41, 100 000 places déjà gardées. 170 000 comptes qui
prennent tous leur lot : 28 signatures par seconde en moyenne, soit 11 % d'un cœur. Les premières ouvertures du jour se suivent, et la file des signatures les étale.
Un échange prend 6,5 ms pour un jeton, 212 ms pour 41, dont 12 ms en base ; il n'a lieu que réserve vide.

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

## 5. Sur les téléphones : aucune copie (codé le 1er janvier 2027)

**Limite exacte** : gros au-delà de 52 363 264 octets (799 morceaux de 64 Kio, le contenu du palier de 800), 2 000 000 000 octets au plus. Plus grand palier : 32 769 morceaux. Le bourrage jusqu'au palier fait
envoyer jusqu'à moitié plus : un fichier de 2,2 Go en voyage 3,2. C'est le prix de ne pas dire la taille au serveur.

### Envoyer

- Le fichier est **lu où il est**, par 4 Mio, chiffré, envoyé, oublié. L'app ne garde que son chemin, sa date, et l'empreinte de chaque segment envoyé, scellés avec le message.
- **Jamais deux contenus sous la même clé et le même nonce.** L'empreinte d'un segment est sur le disque avant son départ. Chaque lecture rend aussi la taille et la date du fichier, prises après elle. App relancée :
  tout ce qui est déjà parti est relu et comparé avant d'envoyer la suite, même si la taille et la date n'ont pas changé. Un écart, et l'envoi repart de zéro : clé, sel et identifiant neufs, l'ancien fichier effacé du
  serveur. Trois fois au plus, puis « Pas envoyé ».
- **Limite** : un fichier modifié pendant l'envoi, sans changer ni de taille ni de date, arrive mélangé (début ancien, suite nouvelle). La clé n'en souffre pas.
- **Plus là** : l'app le dit et propose de le choisir. **Pas de place** (serveur plein, plafond du jour, autre gros fichier en attente) : cinq essais de plus en plus espacés, puis c'est dit.

### Choisir un fichier (codé le 1er janvier 2027)

- **Le sélecteur du téléphone**, sans bibliothèque : `ACTION_OPEN_DOCUMENT` sur Android, `UIDocumentPickerViewController` sur iPhone. L'app ne demande aucun accès aux fichiers : elle n'a que celui que la personne montre.
- **Petit ou gros, rien n'est copié** : l'app garde l'accès donné par le système (adresse `content://` ou signet), scellé avec le message, et relit le fichier sous lui. Taille et date viennent du fichier ouvert pour la
  lecture, jamais d'une question posée avant.
- **L'accès se rend** à « Se déconnecter » et à la suppression du compte. **Refusé ou perdu** (fichier effacé, droit retiré) : « introuvable », et l'app propose de le choisir de nouveau ; le nouveau choix part, l'ancien envoi
  s'arrête.
- **App modifiée** : elle ne lit que ce que la personne de ce téléphone lui a montré. Chez l'autre, la taille, le nom et le contenu passent par les mêmes contrôles que tout fichier.
- **Limites** : un service de fichiers qui ne dit pas la taille, ou qui refuse un accès durable, ne marche pas pour un gros fichier. Un fichier d'iCloud ou de Drive se télécharge d'abord par son service. Jamais essayé sur un
  vrai téléphone ; le code natif est seulement compilé (`telephones`).

### Recevoir

- Chaque segment est vérifié (AES-GCM, avec le manifeste) **avant** d'être écrit, directement dans le fichier final, encore caché. Il se montre entier ; alors seulement le serveur l'efface et l'auteur l'apprend.
- **Arrêté, supprimé, faux, disque plein** : ce qui est écrit s'efface aussitôt. **App tuée** : au démarrage suivant. Le téléchargement repart du début (trois lectures entières permises) ; une coupure du réseau
  seule reprend où il en était.
- **Où il est** : il est à la personne, hors de l'app, en clair.

| | Dossier | Téléphone verrouillé |
|---|---|---|
| Android 10 et plus | Téléchargements | chiffré par le système ; lisible dès le premier déverrouillage après l'allumage, même verrouillé ensuite. Les autres apps ne le voient que si la personne leur donne accès aux fichiers |
| Android 7 à 9 | Téléchargements | pareil si le téléphone est chiffré ; toute app qui a l'accès au stockage le lit, et voit le fichier partiel (`.part`) |
| iPhone | dossier choisi une fois, sinon celui de l'app dans Fichiers | protégé jusqu'au premier déverrouillage après l'allumage, lisible ensuite ; dans iCloud Drive, il part chez Apple |

Entier, il ne s'efface ni avec le message, ni avec « Se déconnecter » ; encore en route, « Se déconnecter » l'efface.

### À l'échéance

6 h après la fin de l'envoi, l'heure du message est celle-là : chez qui reçoit, « n'est plus disponible » ; chez l'auteur, « Renvoyer », tant que quelqu'un ne l'a pas. Dans un groupe, jusqu'à ce que tous l'aient.

### App modifiée

| Elle peut | Qui l'empêche, ou ce qu'il en reste |
|---|---|
| Annoncer un petit fichier et en envoyer un gros | le serveur compte les morceaux ; l'autre app refuse un contenu qui ne suit pas le manifeste |
| Garder un gros plus de 6 h, ou en mettre deux en attente dans une conversation | le serveur |
| Dire « téléchargé » sans l'avoir fait | l'auteur ne voit plus « Renvoyer » ; sans effet sur les autres membres, le serveur attend chacun |
| Envoyer un segment faux | rien n'est écrit de ce segment ; trois fois faux, le début s'efface |
| Choisir un nom de fichier piégé (`../`, caractères cachés) | nettoyé à l'envoi et à la réception ; jamais un fichier écrasé |
| Envoyer un fichier dangereux | personne : il n'est ni ouvert ni installé par l'app |

### Mesures

3 Go fabriqués au vol, sans disque ni réseau, machine d'essai : chiffrer 4,5 s, vérifier 7 s (le deuxième scellement du faux serveur compris). **Mémoire 16 Mio, la même pour 52 Mo et pour 3 Go.** L'app y ajoute quelques
copies d'un segment de 4 Mio entre le moteur et le système.

### Reste

- **App au fond** : iPhone l'arrête après quelques secondes, Android quand il veut. L'envoi reprend au retour, le téléchargement repart du début si l'app a été tuée. Le continuer au fond demande un service visible
  (Android) et un autre transport (iPhone) : à décider.
