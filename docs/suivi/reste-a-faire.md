# Reste à faire

Mis à jour le 31 décembre 2026. Point d'entrée unique du suivi : c'est le seul fichier à lire pour reprendre.
Une ligne par tâche, avec l'endroit où elle est décrite. Une tâche faite est retirée, pas cochée.

Abréviations : « MSG » = `docs/conception/specs/2026-12-14-messagerie-design.md` ; « DEC » =
`docs/conception/specs/2026-12-24-messagerie-decisions-design.md` (prime sur MSG) ; « journal » =
`docs/suivi/2026-12-14-liste-a-faire.md` (journal des décisions, non réécrit) ; « README » = `deploy/README.md`.

État : version en ligne `web-v1.0.7` (11 décembre), rien d'étiqueté depuis. Relecture intégrale du 23 décembre
finie et corrigée (`docs/suivi/2026-12-23-relecture-integrale.md`). Messagerie : moteur, annuaire, transport et
appels à deux faits, aucun écran. La 1.0.7 en ligne sert encore l'ancien service, jusqu'à la prochaine
installation, qui repart de bases neuves (DEC D42-221).

## 0. Où on en est (30 décembre 2026)

**Ancien service retiré le 30 décembre 2026** (DEC D42-216, plan `docs/plans/2026-12-30-retrait-ancien-service.md`) : partages par lien,
salons du site, offres Plus et Pro, paiement sur le site, création de compte et démo. Le site garde la présentation et « Mon compte ».
- Dernier commit avec l'ancien service entier : `30b32ff`.
- Cœur du moteur vidé de l'ancien service le 31 décembre 2026 : lecteur en flux, plusieurs éléments, notes, titres, droits, offres payantes et leurs vecteurs. Il reste un fichier par paquet
  (`engine/core/src/fichier.rs`), mêmes octets, prouvés par `engine/vectors/fichier-v1.json`. Dernier commit avec l'ancien code : `efd2687`.
- Essais de l'ancien service supprimés le 30 décembre 2026 (D42-222) : `web/e2e/client`, `salon-wasm`, `jetons-wasm`, `appels-deux`. Le vrai moteur
  contre le vrai serveur et le vrai relais les remplace (`engine/messagerie/tests/vrai_serveur.rs`, `make test-moteur-serveur`).

**Garde-fous** (DEC D42-217, `docs/conception/specs/2026-12-30-garde-fous.md`) : codés dans le moteur ; reste la partie des apps (§6 de la
conception). Campagne de contrôle du 30 décembre : `docs/suivi/2026-12-29-controle-ecoute.md`.

**Deux sessions, moteur fait** (D42-225 ; contrat de l'app : README du moteur, « Deux sessions » et « Compte supprimé »). Reste :
- **Secrets des boîtes au nouveau téléphone** (D42-228) : à son retour il remplace déjà les lecteurs par son propre jeton de lecture. Mais tous les jetons, celui d'écriture
  compris, viennent de `S_conv`, que l'ancien téléphone connaît : une app modifiée peut les recalculer et reposer les siens. Les changer vraiment demande un `S_conv` neuf,
  donc une boîte neuve et un message à l'autre. Les laissez-passer d'une heure (D42-228, faits) ferment cet accès sans cela : à trancher si on veut plus.
- **À trancher** : téléphone d'un compte effacé par la passe quotidienne (13 mois sans ouvrir, ou banni) : il propose de se reconnecter et garde ce qu'il a, au lieu de s'effacer.
- Moyen : marquer le téléphone réécrit tout le coffre de profil, photos comprises (256 Kio au plus), toutes les 15 min au plus. À mesurer ; sinon, écart plus long.
- Faible : conception du compte §6.4, un code faux y donne 403 `identifiants` ; le serveur répond `code`.
- Faible : `Prive.cle_verifiee` du moteur ne sert plus (coffre de profil depuis le 30 décembre).

**À améliorer, trouvé le 30 décembre**
- **Tout fermer** (D42-267) : fait sur le serveur, le site, le panneau et le moteur (`maintenance.rs`). App : l'écran de maintenance.
- **Mes listes, retouche des prises, carte par groupes** (D42-268) : maquette faite. Catégories : faites dans le moteur (D42-281). App : les montrer. Reste : carte par groupes après les groupes ; retouche avec l'interface.
- **Appareil photo, enregistrement d'appel, Moments** (D42-269) : maquette faite. Moteur : demande et accord d'enregistrement signés dans l'appel, Moments comme un envoi à plusieurs. Idées à trancher : `2026-12-31-propositions.md`.
- **Moments publics** (D42-292) : serveur, panneau, moteur, pont et écrans faits, fermés (`SHH_MOMENTS_PUBLICS`, et l'app ne les montre qu'aux essais). Reste (conception `2026-12-31-moments-publics-design.md` §9) : filtre demandé par Apple et Google, conservation et autorités avec l'avocat, registre et analyse d'impact.
  Dépend du serveur :
  - **Durée selon l'offre** (7 et 15 jours) : il donne 3 jours à tous. Il lui faut un droit anonyme qui dise l'offre sans dire le compte ; ni format ni route aujourd'hui.
  - **« Vu par »** : ni format ni route aujourd'hui. L'app ne peut rien montrer pour un Moment public.
  - **Contester** : la clé publique du propriétaire n'est pas encore dans l'app, comme pour tout signalement.
  Appareil photo et vidéo faits, sans dépendance (`docs/conception/specs/2027-01-02-camera-et-video-design.md`) ; à essayer sur de vrais
  téléphones (§5) : l'iPhone n'a jamais filmé. Manquent la vidéo choisie dans la galerie et la marque « Prise à l'instant ».
- **Photo ou vidéo choisie comme document** : si elle dit où elle a été prise, l'app demande « Envoyer sans le lieu » ou « Envoyer tel quel » (fait). Pour un autre fichier (PDF, Word), l'app ne cherche pas et
  ne promet rien. À vérifier sur de vrais téléphones : un HEIC d'iPhone, et Android, qui peut retirer le lieu lui-même avant de donner le fichier.
- **Adresses sur le téléphone** (D42-275) : étudier la Base Adresse Nationale par région (taille, licence, recherche hors ligne).
- **Deux offres** (D42-280) : Confort 3,50 €, Premium 5,50 € ; contenu de Premium montré au propriétaire, à valider.
- **Neuvième série de retours** (D42-280) : maquette, puis moteur (membres hors contacts, lien et invitations de groupe, jetable prolongée, thème à deux), puis app.
- **Site** : les trois propositions du 31 décembre sont refusées ; nouvelle direction à trouver avec le propriétaire.
- **Demandes croisées** (D42-252) : fait dans le moteur. App : sur `Erreur::DejaRecue { n }`, ouvrir la demande reçue `n`.
- **Photo du profil** (D42-253) : fait dans le moteur. App : fournir la vignette avec la photo (128 points, qualité 90, 7 500 octets au plus), et redessiner celle reçue avant de l'afficher.
- **Messages système, notification et couleur** (D42-255) : à coder avec les notifications et les groupes.
- **Lien d'invitation** (D42-264, forme courte D42-282) : fait dans le serveur et le moteur. Reste avec l'app : page `/i` du site et ouverture directe dans l'app. **Trajet complet** (D42-262) : logique faite dans le moteur (points, envois, dernier signe, coupures, boussole, endroits nommés). Reste : porter ces messages dans le groupe Famille, donc avec les groupes (§4, point 4), puis les apps.
- **Trajet sobre en batterie, mode recherche, derniers mètres** (demande du propriétaire, 31 décembre 2026 ; maquette faite) : compte rendu `docs/suivi/2026-12-31-trajet-batterie-recherche.md`. À coder avec les apps : position en direct sobre (un point, GPS précis seulement quand un proche regarde), trajet gardé en local et envoyé par paquets, mode recherche (2 s, 1 h, consentement d'avance, pas de notification pendant — à valider juriste), derniers mètres en Bluetooth, précision en mètres. **Rappel loi** : art. 226-1, pas de suivi sans consentement ; magasins : pas de stalkerware.
- **Carte (D42-248)** : Google Maps et guidage dans l'app ; vérifier prix, points sans nom mais touchables, adresse écrite, Android sans services Google ; page Confidentialité.
- Faible : `Registre.parties` sans borne (à régler avec les groupes).
- Limite : coffre privé plein vers 940 contacts (dit à la personne ; ne pas agrandir pour l'instant).
- Faible : geste sans état d'avant (suppression, nettoyage, épingle) pris par la boîte d'envoi puis refusé au dépôt : pas dit.
- Faible : `effacement::etat` d'`engine/salon` (règles 1 à 3 effacées par le `0x0E` de l'ancien serveur) ne sert plus qu'aux vecteurs ; à trancher avec les groupes.
- Limite : un voleur de passkey peut annuler sans fin une demande faite sur le site ; la vraie personne passe avec ses deux preuves.
- Serveur, essai de charge du 30 décembre (`2026-12-30-essai-de-charge.md`) : 600 messages/s tenus sur 2 cœurs. Reste : l'essai sur la vraie machine ; une alerte à 70 % des
  places de connexion (après une coupure, une connexion morte garde la sienne 45 s). Base d'essai ou de préproduction créée avant le 31 décembre (table des liens d'invitation) : à recréer.
- Avant la sortie : recherche des dessins, marques et brevets déposés (interface, vocal, vue unique) par un conseil en propriété industrielle (D42-223).
- Moyen : l'appel entre deux vraies piles WebRTC par le relais n'est plus essayé (média simulé) ; à refaire avec les vraies apps, avant leur sortie.
- Moyen : demande faite depuis le site : aucune notification si l'app est fermée (relier l'adresse de notification au compte relierait les identités) ; l'app la lit à
  chaque réveil, même par un message. À mesurer sur de vrais téléphones.
- Faible : le champ `pass` du coffre et `cle_acces`, `jeton_gestion`, `pseudo_reserve_salon` d'`engine/salon` restent de l'ancien service.

**Pont entre l'app et le moteur** (1er janvier, conception `2026-12-31-pont-app-moteur-design.md`) : `engine/pont`, `app/lib/hote`. Inscription, clé de
récupération, code d'un nouveau téléphone, verrou, hors ligne, demande, discussion à deux, effacement : essayés entre deux hôtes Dart et par les vrais écrans, sur le
vrai serveur (`make test-hotes`, CI). Reste :
- Code natif iPhone et Android : compilé chaque nuit par GitHub (`telephones.yml`) ; l'app démarre jusqu'au premier écran sur un simulateur iPhone (iOS 26) et un
  émulateur Android (16), où le trousseau et la puce répondent (1er janvier 2027). Élevé, reste : les passkeys et de vrais téléphones (Secure Enclave, StrongBox).
  Les noms des champs de passkey d'Android (sources d'AndroidX) et l'API PRF d'iOS 18 (documentation d'Apple) ont été relus le 1er janvier 2027, et le nom du compte ajouté pour la
  fenêtre d'Android. Reste à essayer sur de vrais téléphones avant toute version d'essai.
- Vérification d'identité (1er janvier 2027) : branchée au moteur, essayée sur le vrai serveur jusqu'au changement de téléphone. Reste : clé du visage,
  scan en personne, « C'est bien toi ? ».
- Moyen, avant les identités ajoutées : une clé de puce par identité (D42-199). Le moteur la demande et refuse la même pour deux ; reste à la créer dans la puce
  (`Plateforme.swift`, `Plateforme.kt`) et à la passer par le pont.
- Ajouter par nom ou par lien collé, lien et QR code neufs, code de l'ancien téléphone : branchés, essayés sur le vrai serveur (1er janvier 2027). Reste, moyen : la page `/i`
  du site n'existe pas et l'app ne s'ouvre pas en touchant un lien : il se copie et se colle dans « Rechercher ou ajouter » ; scanner un QR code (appareil photo).
- Élevé, avant toute sortie : « Signaler » n'est pas proposé dans l'app (`Fonction.signalement` non branchée). Le serveur a ses routes, fermées ; le moteur sait
  signaler (`Evenement::Signaler`) et sceller le texte (`sceller_signalement`, conception `2026-12-31-blocages-design.md` §9), et trois photos (`sceller_photo`, `Action::Photos`).
- Nom : le nom de compte ne change pas dans l'app (décision du propriétaire du 25 décembre : pas pour maintenant ; le moteur ne le porte pas). Le nom affiché n'existe
  ni dans le moteur ni chez les contacts : les deux champs restent cachés.
- Pièces jointes : le pont sait les sceller, envoyer, recevoir et effacer (photo de 5 Mo essayée entre deux hôtes, vrai serveur) ; une photo reçue se montre. Reste, moyen :
  choisir une photo (redessinée sur le téléphone, sans lieu ni appareil), prendre et écouter un son, écrire un document dans Téléchargements : code natif. Serveur de
  production fermé (`SHH_FICHIERS=0`).
- Message protégé, écran et moteur à accorder avant de le brancher : l'écran retient le contenu jusqu'à une réponse jugée bonne, le moteur a la question à part et l'envoie tout de
  suite ; l'écran compte trois visages non reconnus, le moteur seulement les codes faux ; et « visage ou code du téléphone » demande du code natif. D42-193 est encore « proposé ».
- Groupes et sondages (1er janvier 2027) : branchés (créer, inviter, proposer, admettre, administrer, retirer, quitter, écrire, réagir, épingler, sonder, photo), essayés entre
  trois hôtes sur le vrai serveur ; **fermés dans l'app** par une seule bascule (`SourceMoteur.ouvre(groupes:)`), à ouvrir sur décision du propriétaire. Reste, moyen : bouton
  de la photo de groupe (code natif) ; groupe à durée, noms de compte cachés.
- Moyen : ménage app fermée (D42-227), notifications.
- Passkeys avant Android 14 : `androidx.credentials` branchée, jamais essayée sur un vrai téléphone (ni passkey, ni sortie PRF par les services de Google).

**Écrans de l'app** (1er janvier, `app/lib/ecrans`, essayés avec des données inventées). Faits : sélection de messages et de mots, document, position, rendez-vous sûr,
photos d'un signalement, discussions cachées et verrouillées, mes identités, mes notes, photo de profil, création de thème, ma voix, canal, répondeur, demande à une
personne hors contacts depuis un Moment, discussions archivées, nettoyage, thème partagé, qui a réagi, appui long sur envoyer (voix d'un vocal, envoi programmé,
message protégé), barre « Hors contacts », Famille, écran d'enregistrement d'un appel, caméra unique, partage d'un Moment, abonnement et comparaison des offres
(D42-280 à D42-297). Reste :
- Moyen, **caméra** : l'écran seul existe (`ouvreCamera` de `Source`). Il faut du code natif (Android CameraX ou Camera2, iOS AVFoundation), sans rien écrire dans la
  galerie ni garder le lieu, et arrêter la caméra quand l'app quitte l'écran. Manquent avec elle : la bande des dernières photos du téléphone (demande l'accès à la
  galerie), le refus de la marque « Prise à l'instant » devant un écran, le visage à flouter avant un Moment public, la lecture d'une vidéo.
- Moyen, **abonnement** : l'écran seul existe. Prix, dates et offre doivent venir du magasin d'apps et du serveur ; les prix écrits dans l'app sont à remplacer par
  ceux du magasin. Confort offert est abandonné.
- Moyen, **gros fichiers** (50 Mo et plus, 2 Go au plus, 6 h ; constantes dans `modele.dart`) : bulles d'envoi, d'attente et « Renvoyer » faites. Reste : les relier au pont,
  choisir de nouveau un original perdu, envoyer en gardant le reste de la discussion libre.
- Moyen, **On se rejoint** : écrans seuls (`Fonction.rejoint`). Le moteur doit porter la demande, l'accord, les deux positions et la fin : rien ne part avant l'accord,
  une heure au plus, un seul des deux suffit à arrêter, et la rencontre arrête tout. Le tracé de la route entre les deux demande un calcul d'itinéraire : absent.
- Faible, **Suis-je trouvable** : recherche et messages des groupes suivent les réglages ; l'état du lien et sa coupure (`Fonction.coupeLien`) manquent au moteur ; « Nouveaux
  Moments : tout le monde » ne fait que préparer le choix du partage.
- Faible, **Moments publics** d'une personne hors contacts, sur sa fiche, et leur signalement : dans la maquette, pas dans l'app.
- Moyen, **public d'un Moment** : réduire le public d'un Moment déjà partagé ne protège rien tant que le moteur et le serveur ne retirent pas les clés déjà remises.
- Un bouton dont la fonction n'est pas branchée ne se montre plus avec le vrai moteur : `Fonction` et `branchees` dans `app/lib/modele/source.dart`, un essai pour
  chacune (`app/test/branchees_test.dart`). L'hôte ajoute une fonction à `branchees` le jour où elle marche vraiment.
- Moyen, à faire respecter par le moteur, jamais par l'écran : une seule vue et pas de transfert d'un document à vue unique ; fin du partage de position ; qui écrit dans un
  canal ; marque « Voix modifiée » ; nombre d'essais du code des discussions verrouillées (celui des cachées l'est) ; message protégé (seulement pour une personne vérifiée ou après une réponse acceptée, trois essais, ouvert
  une fois, 30 secondes) ; vocal à écoute unique ; envoi programmé gardé sur le téléphone ; droit aux thèmes créés et à la voix (Confort).
- Moyen, **canaux** (D42-289, `docs/conception/specs/2027-01-01-canaux-design.md`) : moteur, serveur (fermé, `SHH_CANAUX` vide) et pont faits, essayés entre trois hôtes sur le vrai
  serveur. Reste : les écrans. Un abonné ne voit plus aucun administrateur : `groupe.dart` montre encore leurs noms, à retirer ; « suspendu » et « alerte » à dire ; aucun texte
  ne promet que le serveur ne peut jamais savoir qui publie. Reste aussi : signaler une publication depuis l'app (attend la clé du propriétaire, comme tout signalement), un essai à
  1 000 abonnés sur le vrai serveur, et l'avis de l'avocat avant l'ouverture.
- Faible : la clé de récupération copiée reste dans le presse-papiers, où une autre app affichée peut la lire (D42-280, choix du propriétaire). Elle est cachée dans
  l'aperçu d'Android et ne part pas vers un autre appareil Apple.
- Moyen, **discussion cachée** : la personne quitte aussi Contacts, Appels, les Moments et le choix d'un contact. Elle se voit encore dans la carte, les catégories, les
  listes de la confidentialité et les membres d'un groupe commun ; à trancher avec la maquette.
- Moyen, **enregistrement d'un appel** : seul l'écran existe, rien n'est enregistré. Avant de le brancher : une app modifiée peut enregistrer sans le dire, et l'écran de la
  maquette enregistre dès le premier instant, avant tout refus ; l'accord de l'autre d'abord serait plus sûr, aussi pour la loi. Question au propriétaire.
- Moyen : pendant un appel réduit, la barre du haut ne dit pas que l'appel s'enregistre (la maquette non plus). À trancher avec la question précédente.
- Faible : thèmes créés à garder dans le coffre. La photo de fond est ramenée à 1 600 points et perd son lieu et sa date (`app/lib/commun/reduis.dart`).
- Faible : Flutter seul n'écrit que du PNG, lourd pour une photo (fond d'un thème, photo de profil). Sans bibliothèque : une fonction `compresse` de plus dans
  `Plateforme.kt` (`Bitmap.compress`, WebP) et `Plateforme.swift` (`jpegData`), avant que ces photos partent sur le réseau.
- Faible : thème d'un groupe choisi par ses administrateurs, le même chez tous les membres.
- Moyen, **position** : le moteur n'en porte aucune, ni pour un temps ni en permanence ; rien n'est envoyé. Le jour où il le fera, chaque partage aura sa fin et son arrêt par
  personne, cachée ou non. L'écran « Qui voit ma position » ne montre pas encore un contact caché une fois le code donné : il lit `Source.visibles`.
- Moyen, **identités ajoutées** : branchées jusqu'au vrai serveur, fermées au public (`Fonction.identites`). Avant de les ouvrir : essai sur un iPhone et un Android (clé de
  puce par identité) ; choisir ou changer le nom de compte tiré au hasard, si le propriétaire le veut ; « Ne pas déranger » est gardé et affiché, mais ne fait taire
  aucune sonnerie.
- Moyen, **permis d'identité** (`docs/conception/specs/2027-01-02-permis-identites-design.md`) : le serveur est prêt et accepte encore une création sans permis
  (`permisExige`, `server/internal/annuaire/permis.go`). Reste le moteur (§4 de la conception), puis retirer ce passage avant d'ouvrir les identités ajoutées.
- Moyen, **compte banni ou disparu** (`docs/conception/specs/2027-01-02-compte-banni-disparu-design.md`) : « Ce compte n'existe plus » ne doit plus venir que de 401 `disparu`
  (moteur) ; le serveur retire ensuite numéro et coffre de la réponse à l'app. Au propriétaire : le lien « Conditions » sur la page du banni (§4).
- Moyen, à trancher, **plafond des messages par adresse** (`docs/conception/etudes/2027-01-02-plafond-des-messages-par-adresse.md`) : une app modifiée bloque en 20 minutes
  tous ceux de son IPv4. Proposition : dernier tiers réservé aux petits envois, 6 lots de laissez-passer par heure, refus comptés. Le plafond de 768 Mio ne bouge pas.
- Moyen, **« Nous contacter » et captures** (`docs/conception/specs/2027-01-02-nous-contacter-design.md`) : serveur et panneau faits, avec la capture d'une contestation
  de Moment et le nombre de vues. Reste le moteur (vecteurs `engine/vectors/dossier-v1.json`, journal fait d'une liste de codes), puis les écrans. Au juriste : le registre
  des traitements et la politique de confidentialité ne disent encore rien de ces messages.
- Faible : pages d'un document (PDF) à rendre par le téléphone.
- Dans la maquette, pas dans l'app : se réécouter avant d'envoyer un vocal, tenir le micro et glisser, ouvrir une photo ou un vocal reçu à vue unique (attendent la lecture
  du son et des photos par l'hôte) ; proposition « On dirait un code » au-dessus de la saisie ; photo protégée avant l'envoi.

**Inscription et clé du contenu (D42-251)** : faites dans le moteur le 31 décembre (README du moteur). Reste avec les apps :
attestation jointe à la fin de l'inscription, passkey orpheline oubliée par le système.

**Fait les 25 et 26 décembre** : moteur des apps pour le contenu des discussions à deux ; serveur des fichiers (fermé, `SHH_FICHIERS=0`) ;
relecture de sécurité corrigée ; ordre des messages renvoyés ; signalement des failles sur notre
site ; trois conceptions (rendez-vous sûr, app authentique, identités) ; quatre sites en maquette.

**Audit de sécurité du 26 décembre** : `docs/suivi/2026-12-26-audit-securite.md` (aucune faille critique, 20 défauts corrigés ; liste à
repasser pour chaque nouvelle fonction).

**Décisions du 26 décembre** : toutes les questions importantes ont leur réponse, dans
`docs/conception/specs/2026-12-24-messagerie-decisions-design.md` §13 (D42-162 à D42-198). Étude des autres apps :
`docs/conception/etudes/2026-12-26-lacunes-messageries.md`.

**Site** : adapté à l'app le 30 décembre (DEC D42-222), dans le code, pas en ligne. À revoir par le propriétaire.

**Ensuite, dans cet ordre**
1. Décisions du 26 décembre. Codées dans le moteur des apps : message protégé effacé en arrière-plan (D42-165), coches « Vu »
   coupables (D42-168), « photo enregistrée » et « capture faite » (D42-166, D42-169), clé de récupération jamais envoyée (D42-176).
   Reste, chacune avec le morceau dont elle dépend : marque « jetable » (D42-170) avec les identités (§4, point 8) ; alertes de
   consultation du trajet (D42-171) avec le branchement du trajet dans les messages ; code à comparer (D42-164) avec le changement de
   téléphone (§4, point 5) ; rien à coder pour les moins de 18 ans
   (D42-172 : trouvables comme tout le monde).
2. ~~Bannissement avec recours et 7 jours (D42-167)~~ : fait le 26 décembre (serveur, administration, site, textes légaux).
3. Coder ce qui était prêt : étape 8 des identités (écrans ; étapes 1 à 7 faites), restes du moteur des discussions (§4, point 1), quota de 5 Go par jetons
   anonymes (conçu, `2026-12-31-espace-en-ligne-design.md`, §5 à trancher par le propriétaire). Attestation de l'app (D42-155) : côté serveur fait le 27 décembre, éteint ; reste les apps, puis les
   réglages de `deploy/` (dont la clé de Google en saisie masquée) au moment des essais.
4. Le vrai site, une fois `l-points` validée (« La ville » est écartée). À revoir alors : elle dit que le serveur voit « que tes identités vont ensemble », ce qui
   sera faux ; extraits de code copiés à la main ; rien de publié avant que l'app sache le faire (§1).
5. Mises à jour des dépendances une fois passés leurs 7 jours (dates dans `docs/suivi/2026-12-25-tri-dependabot.md`).

**Comment travailler avec le propriétaire** (ses consignes)
- Réponses courtes et simples, sans jargon. Il dicte : dire ce qu'on a compris.
- Faire tout ce qui peut l'être sans attendre et corriger les défauts trouvés ; demander seulement avant de changer une décision prise ensemble.
- Questions à choix, une image pour tout ce qui se voit. Plusieurs agents en parallèle bienvenus.
- Goût : soigné, moderne, animé, sobre ; jamais de texte brut posé en vrac ; app au thème lagon. Site riche, « dur à réaliser », qui montre la vraie app.
- L'app et le panneau parlent de façon neutre, « vous » si besoin, jamais « tu » (D42-273). La maquette du site dit encore « tu » : à reprendre avec le nouveau site.

**Outils** : `docs/conception/maquettes/outils/` : `consigne-site.md` (consigne donnée aux agents pour les sites), `assembler.py` (`python3 assembler.py DOSSIER page.html` : une
page seule), `captures.cjs` (`node captures.cjs page`, copié à côté de `page.html`, avec `NODE_PATH=$(npm root -g)` : six vues ordinateur et téléphone). 16 anciens arbres de travail dans `.claude/worktrees`, sur la machine de
développement seulement : regarder avant d'effacer.

## 1. Bloque une mise en ligne

- Job `ui` : 3 échecs la nuit du 25 décembre, corrigés le même jour (retour en haut du fil, style téléchargé deux fois par
  WebKit 27.2 : défaut du navigateur avec les empreintes SRI, gardées ; le test l'admet pour lui seul, à retirer quand WebKit le corrige) ; aucune étiquette avant un workflow `ci` entièrement vert, job `ui` compris (`docs/regles-projet.md`, « Git »).
- Propriétaire : installer cosign v3.1.6 sur le serveur avant la prochaine installation, dans l'ordre du README (§3.2).
- Nettoyage du code fait le 25 décembre (code mort, imports, textes de durée ; `noUnusedLocals` l'empêche de revenir).
- Failles : signalées par notre site, jamais par GitHub (décision du propriétaire, 25 décembre). Fait : page Contact et champ `Policy` de
  `security.txt`. À reprendre dans le nouveau site.
- Contenu du site (décision du propriétaire, 25 décembre) : ni Face ID, ni QR code, ni appels audio ou vidéo, que toutes les
  messageries ont. Seulement ce qui est propre à l'app : effacement à l'heure choisie, « Tout effacer », photo « Prise à
  l'instant », message protégé, identités jetables. Au premier plan, avant ces
  fonctions : ni numéro ni e-mail, sécurité, code ouvert (AGPL-3.0), confidentialité.
- **Avant l'ouverture, durée des Moments publics** : le tableau des avantages (`app/lib/ecrans/confort.dart`) annonce 3, 7 et 15 jours selon l'offre ; le serveur donne 3 jours à tous (§0, « Durée selon
  l'offre »). Ne pas vendre Confort ni Premium avant que le serveur le fasse, ou que le tableau ne le dise plus.
- Avant de publier la nouvelle page d'accueil : ce qu'elle montre doit exister dans le produit (journal, 23 décembre ;
  `docs/conception/specs/2026-12-16-accueil-design.md`).

## 2. Sécurité et confidentialité

- Mises à jour laissées par le tri du 25 décembre (`docs/suivi/2026-12-25-tri-dependabot.md`) : Rust 1.101, règles de
  Semgrep (2 résultats à accepter : RSA 2048 bits de la RFC 9578), TypeScript 7.1.2, versions exactes à revoir, `unicode-segmentation` (décision).
- 5 exceptions d'audit Rust à revoir avant le 15 janvier 2027 (`engine/.cargo/audit.toml`, `deploy/osv-exceptions.txt`).
- Mises à jour du site et du serveur à faire après lecture des notes de version ; moteur Rust à vérifier
  (`docs/suivi/2026-12-23-relecture-integrale.md`, dernière section).
- Exclure les messages des sauvegardes du téléphone, dans les apps (journal, 23 décembre).
- Notifications : ne jamais garder le même jeton Apple ou Google en face de la boîte de demandes et des conversations.
- Épingler dans les apps les clés qui signent les jetons anonymes.
- Un test « le serveur ne voit rien » par ligne du tableau DEC §11, au moment de coder chaque nouveauté.
- Audit complet par la session une fois toute l'app finie (journal, 16 décembre au soir).

## 3. Exactitude

- **Appel entre deux vraies piles WebRTC par le relais** : plus essayé depuis le retrait d'`appels-deux` (30 décembre 2026) ; l'essai du moteur passe
  par le vrai relais, avec un média faux. À faire avec les vraies apps, avant leur sortie.
- **`messagerie.db` n'est ni copiée ni remise lors d'un retour arrière** (README §3.4). À régler avant la première version qui change son schéma
  une fois la messagerie ouverte : l'ancienne image refuserait la base.
- Route `GET /api/account/export` : plus aucun client, gardée pour le droit d'accès ; à trancher avec un juriste (§6).
- Écarts DEC §14 à reporter dans MSG, section par section, au moment de coder.
- MSG §7 à mettre à jour (« En ligne à… ») et format `demande-v1` à compléter (mot de 200 caractères) (journal, 22 décembre).
- Mineurs reportés du lot du 16 décembre (`docs/suivi/2026-12-19-reprise.md`).
- Restes reportés au plan B (plusieurs appareils, KeyPackages par appareil, QR avec entrée d'annuaire signée, contenu du
  coffre, bourrage des Commits de groupe) (journal §3 et « étape 2 : restes »).
- À l'ouverture de l'app, poser dans `deploy/.env` (`compose.yaml` les transmet déjà) : `SHH_FICHIERS`, `SHH_ATTESTATION` et ses réglages,
  `SHH_WEBAUTHN_ORIGINES_APPS`.
- À la version qui suit la prochaine : retirer de `deploy/bases.sh` la section « Ancien service », et `shares` et `paiements` de `BASES_NOMS` ;
  retirer `deploy/test-depart-107.sh`.

## 4. Messagerie (ordre de construction)

Écrans dessinés en maquette et validés avant tout code (`docs/conception/maquettes/lagon/journal.md`).

1. Conversation à deux : écran, réponses, réactions, modifier, supprimer pour moi ou pour les deux, recherche sur
   l'appareil (MSG §8 ; DEC §1 à §3). Contenu codé dans le moteur des apps (`engine/messagerie/src/fil.rs`,
   `discussions.rs`). Reste : coche verte retirée au coffre, minuteur par défaut de la discussion, vue unique, envoi
   plus tard, « déposé » dit trop tôt après un renvoi.
2. Contacts, demandes, profil avec les deux noms et le QR (MSG §6 ; DEC §2, D42-129).
3. Appels à deux dans ces écrans (`docs/conception/specs/2027-01-01-appels-app-design.md`) : pont, app et historique faits le
   1er janvier 2027, fermés au public tant que rien ne tient le micro. Reste : la bibliothèque WebRTC (D42-308), puis le média
   (exemple qui marchait dans un navigateur : `web/e2e/client/appels.ts` et `appel.ts`, commit `43d66a9`), sonnerie app fermée.
4. Groupes à administrateurs, 200 personnes (MSG §8 bis ; DEC D42-151 ; journal, 22 décembre, huitième retour).
   Tailles prêtes depuis le 29 décembre 2026 : un groupe s'arrêtait à 64 Ko (46 membres, ou environ 24 une fois que chacun avait
   écrit). Accueil et Commit découpés en 255 morceaux au plus, déposés par 16 ; point de reprise en 16 morceaux de 64 Ko au plus
   (« SHP2 », table `morceaux_point`). Prouvé par `engine/salon/tests/groupe_200.rs` (arbre plein, 557 Ko, retraits et retours) et
   `TestPointEnMorceaux`.
   Moteur fait le 31 décembre 2026 (créer, inviter, accepter, écrire, gérer, quitter, retour, contenu, sondages ; `engine/messagerie/README.md`, huitième
   tranche) ; boîte fermée aux membres retirés (D42-276, `2026-12-31-boites-de-groupe-design.md`). Membres qui proposent un contact
   et succession du dernier administrateur, fichiers, épingle et photo du groupe : faits le 1er janvier 2027. Reste : messages protégés dans un groupe ;
   retirer `cles.rs`, `description.rs`, `effacement.rs`, la trame SHC3 et les calculs de nom, de rôle et de code de `groupe.rs`, gardés par le seul
   `salon-v4.json`, dont le serveur ne lit que `pseudo` : à faire avec un nouveau fichier de vecteurs.
   Accusés « Vu » (mesuré, `BenchmarkRelais4`) : un accusé remis à 200 membres coûte 0,7 ms au serveur, 0,54 ms à 50 ; un message
   lu par tous fait sortir ≈ 1,3 Mo à 50 membres et ≈ 21 Mo à 200, tous téléphones réunis (calcul : membres² × 0,53 Ko, paquets de
   512 octets ; 10 et 166 Mo avant). « Vu » gardé partout (décision du propriétaire, 29 décembre 2026).
5. Changement de téléphone : une clé d'appareil par téléphone, l'ancienne révoquée, messages vivants transférés par un code à choisir (D42-164, pas de QR)
   (MSG §5 ; journal §5 et « étape 2 : restes »). À vérifier alors : un second appareil du même compte ne doit ni lire
   notre propre blocage comme « Tu as été bloqué », ni prendre une demande en cours pour une conversation acceptée.
- **D42-291** (1er janvier 2027), à porter dans l'app et le serveur : message protégé ouvert une seule fois ; Carte réservée aux groupes ; six catégories ; Moment public par défaut ; poignée de la barre ; marque « Téléchargée ». À décider : envoi direct (`docs/conception/etudes/2027-01-01-envoi-direct.md`).
- **D42-294** (1er janvier 2027), à porter dans l'app et le moteur : Moments 3, 7 ou 15 jours (serveur fait), privés par défaut, plusieurs catégories ; code de 4 ou 6 chiffres ; gros fichiers (un à la fois, avis et « Renvoyer »), conception `2027-01-01-gros-fichiers-et-espace-design.md`. Serveur des gros fichiers fait (D42-298).
- **D42-280, membres hors contacts, lien d'un groupe, réglages des administrateurs** : conception écrite (`docs/conception/specs/2027-01-01-membres-et-lien-de-groupe-design.md`), tout codé sur le serveur, dans le moteur et le pont ; branché dans l'app le 1er janvier 2027, groupes encore fermés au public. Reste : Moyen, le **premier message** ne va dans le fil du moteur d'aucun des deux côtés (il voyage avec la demande) : l'app le garde en mémoire jusqu'au verrouillage, puis il ne se relit plus, même sans réponse ; Moyen, ouvrir un lien de groupe depuis le navigateur (liens de l'app, code natif), d'ici là il se colle dans la recherche de Contacts ; Faible, bouton « Partager » le lien (feuille de partage du téléphone, code natif), il se copie ; Faible, l'essai `test/hote/membres_test.dart` a attendu en vain une entrée par lien deux fois, pas revu en trente essais de suite. À décider : une clé de demandes par administrateur (limite du §2) ; « Ajouter » chez soi seulement, au lieu des deux côtés (§1). À l'ouverture des groupes et des canaux : un blocage de niveau 3 doit refuser d'en créer ou d'y entrer.
- **D42-299** (1er janvier 2027), dans l'app, écrans seuls : durées, heures et décomptes, barre des Discussions, demandes dans Contacts, ordre des onglets, menu sur une ligne, infos d'un message, hexagone de l'âge, identité jetable de 7 jours prolongeable. Reste :
  - **Moteur** : épingle et âge de son propre compte faits le 1er janvier. Heure de lecture et lien personnel (valable, à couper) faits le même jour. Pas d'heure de réception : un accusé de plus dirait à l'autre quand ce téléphone est allumé. Reste : `prolongeIdentite` avec le reste des identités multiples, que le pont n'a pas.
  - **Liens d'un groupe** : écrans faits (20 au plus, nommés, leur feuille à part). Serveur et moteur : plusieurs liens, chacun supprimé seul, faits. Pont et app branchés : liste, création avec nom, nom changé, suppression d'un seul, nom du lien sur chaque demande. Reste : ouvrir un lien de groupe touché hors de l'app.
  - **Vibration quand l'autre décroche** : branchée. **Demande d'enregistrement** : moteur, pont et source faits, fermée tant que le média n'écrit pas la copie.
  - **Gros fichiers** : « Renvoyer » fait (périmé, sans place). « Choisir le fichier » fait, par le sélecteur du téléphone, pour un premier envoi comme pour un fichier introuvable ; à essayer sur un vrai téléphone (iCloud, Drive, accès retiré).
- **D42-300** (1er janvier 2027), l'épingle finit dans les notes, aucun transfert vers quelqu'un d'autre : maquette, moteur, pont et app faits. Dans un groupe, épingler le message d'un autre ne le retire à personne (choix de sécurité, le propriétaire peut revenir dessus).
- **D42-301** (1er janvier 2027), tenir l'onglet Appels pour supprimer plusieurs appels : app et source réelle faites.
- **D42-302** (1er janvier 2027), la glace partout (`lagon/glace.css`) : app faite, une seule matière (`app/lib/commun/verre.dart`), pleine si le téléphone demande plus de contraste ; menu étroit (variante 1, tailles en constantes), épingle dans la fiche, notes sans question, petites confirmations. Reste : fluidité du flou à mesurer sur un téléphone Android modeste ; « Réduire la transparence » de l'iPhone, lu par un petit canal natif (`shhgone/clarte`), à essayer sur un iPhone.
- **D42-303** (1er janvier 2027), réponses du propriétaire, **fait foi sur les lignes ci-dessus** : épingle pour les messages écrits seulement, notes sans auteur ; 2 Go et 10 personnes pour un gros fichier ; 5 Go pour tous, hors des offres ; jetable prolongée une fois ; lien de groupe pour une ou plusieurs personnes ; âge signé par le serveur ; position 2 min après l'heure ; menu. Maquette lagon faite (menu : ronds de 28, lignes de 38, texte 15, verre 38 %, flou 12 ; notes, lien, fichiers, offres, jetable, rendez-vous, enregistrement, discussion cachée). Serveur, moteur et pont faits : gros fichier, jetable, lien de groupe, âge signé, montré sur la fiche d'un contact. Espace de 5 Go fait au serveur et dans le moteur (`2027-01-01-gros-fichiers-et-espace-design.md` §3) ; une place libérée ressert partout dès la réception ; les Moments publics y comptent au serveur, le moteur ne les publie pas encore. En cours : app.
  App, fait le 1er janvier 2027 : seuls les messages écrits s'épinglent, note sans auteur (l'app n'envoie plus le nom au moteur), notes sans photo ni fichier, plus aucune mention d'espace, attente du fichier précédent, jetable prolongée une fois, position 2 min après l'heure, accord avant d'enregistrer un appel, personne cachée absente de la carte, des catégories et des listes de contacts. Aussi : lien pour une personne ou pour plusieurs (7 jours ou 1 mois, un seul à la fois), anti-robot et « Trop de demandes » ; menu de la maquette, plus opaque de jour (.55 au lieu de .38, pour lire « Effacer » sur une photo sombre) ; dans les notes, garder en haut, listes à cocher et recherche, branchées au moteur. Reste : feuille « Un fichier attend déjà » de la maquette, non faite (l'état « En attente de la réception du fichier précédent » le dit déjà).
- **D42-304** (1er janvier 2027), fait foi sur D42-303 pour ces points : plusieurs liens par groupe (20 au plus), chacun avec un nom gardé
  sur le téléphone, jamais envoyé au serveur ; « Une personne » vaut une entrée et 7 jours, « Plusieurs » 7 jours ou 1 mois, et chaque lien
  disparaît seul après usage ou à sa date ; les liens créés ont leur propre feuille. Demande d'enregistrement : bandeau de verre entre le temps
  et la photo, trois notes, vibration. Vibration aussi quand l'autre décroche. Tout ce qui est gardé sur le serveur (photos, vidéos, vocaux,
  fichiers, Moments) compte dans les 5 Go. Même icône (photo et plus) pour les demandes de contact et d'entrée. Verre pour les champs de
  recherche, filtres et boutons des pages. Logo en haut des pages : 10 essais envoyés, choix attendu.
- **D42-305** (1er janvier 2027) : l'âge d'une identité se pose sur la photo, en bas à gauche, jamais près des noms ; six traits par an, un tous
  les deux mois. « Abonnement » devient « Avantages » ; Confort et Premium y sont toujours visibles côte à côte, abonné ou non. Passer à Premium
  est immédiat, passer à Confort attend la fin payée et s'annule d'ici là. Appel reçu : « Accepter ». Jaune des messages système plus doux.
  Logo en haut des pages : carré plein ou carré de glace, façon de l'intégrer à choisir parmi six.
  App faite (hors logo). Supprimer un lien ou une note avec « Annuler » : la suppression est notée dans l'état chiffré dès l'appui, finie au
  retour dans l'app ou du réseau. Reste : l'offre du moment, sa fin et le passage en attente, à donner par le serveur d'après les magasins
  (`Abonnement.suite` ; différé chez Google, à la fin de la période chez Apple) ; aucun code de magasin n'existe.
- **D42-306** (1er janvier 2027), remplace D42-305 sur deux points : l'âge d'une identité n'est pas sur la photo (place encore
  à choisir) ; une fois abonné, seule mon offre s'affiche, l'autre s'ouvre par « Passer à… » : vers Premium, ce qui s'ajoute ; vers Confort, ce qui est gardé et ce qui est retiré. Tableau des offres en
  escalier : gratuit, puis ce qu'ajoute Confort, puis Premium. Nom de compte en gratuit : 1 changement par an, tenu par le serveur.
  Reste : 1 par mois pour Confort et Premium, quand le serveur connaîtra l'offre (`compte.ChangerPseudo`, `offres`).
  App faite ; le dessin de l'âge est prêt (`app/lib/commun/age.dart`), posé nulle part.
- **D42-307** (1er janvier 2027) : logo sur Discussions, Contacts, Appels et Carte. Une barre de verre avec le S en tête ; son point est vert
  en ligne, rouge hors réseau, et le S se redessine quand le réseau revient. Ni grand S derrière la page, ni geste pour rafraîchir. Discussions et
  appels : chaque ligne sur sa carte douce, la même pour toutes ; non lue : nom en gras et pastille, sans autre fond ni contour. Cartes
  transparentes, unies si le téléphone demande moins de transparence. Nombres : à côté de l'icône, dans la même capsule, jamais dessus, partout.
  Moments : contour qui se vide comme celui de l'heure d'un message, temps restant sous le nom, puis le même effacement de droite à gauche, et les
  autres se rapprochent ; plus de photo de profil en haut. Barre du bas : l'icône choisie s'anime une fois (rien en mouvement réduit). Reste à décider : montrer si
  un profil est actif (quatre niveaux), et où.
  App faite, sauf l'activité d'un profil. Le point suit la vraie connexion (`app/lib/hote/reseau.dart`), rouge après 3 s sans réponse du
  serveur, vert dès qu'il répond. « Pas de réseau » est dans Discussions ; la conversation ne le dit pas encore.
- **D42-308** (1er janvier 2027) : pour le son des appels, libwebrtc compilée par webrtc-sdk, appelée par notre Kotlin et notre Swift, sans greffon Flutter. Revue faite,
  **pas installée** (`docs/conception/revues/2027-01-01-revue-webrtc.md`) : basée sur Chromium 150, elle ne semble pas reprendre des failles de WebRTC corrigées dans Chrome depuis.
  RingRTC de Signal comparé le 2 janvier (`docs/conception/revues/2027-01-02-revue-ringrtc.md`) : écarté, sa licence AGPL ferme l'App Store.
  À valider : webrtc-sdk pour coder, appels fermés ; libwebrtc de Google compilée par nous avant d'ouvrir.
- **D42-309** (2 janvier 2027), pages et navigation. Plus d'onglet Contacts : ils sont dans le « + » de Discussions et celui d'Appels, avec les demandes et le QR code.
  Identité et réglages sortent de la barre du bas ; un onglet Moments, désactivable dans les réglages : créer, voir ceux de ses contacts, passer au
  suivant vers le haut, accélérer en restant appuyé, fermer sur le côté. Sur iPhone, la barre et les éléments flottants sont ceux d'Apple, pas une
  imitation. Recherche repliée derrière une loupe. Choix attendus : haut des pages, bouton « Tous », nombre des catégories.
- **D42-310** (2 janvier 2027), appels. Moteur de Signal à étudier avant webrtc-sdk. Un contact caché ne sonne que si les cachés sont montrés ; sinon l'appelant
  entend une indisponibilité, et l'appel apparaît comme manqué une fois le code tapé. Disposition des appels vidéo à plusieurs : modèle attendu du propriétaire.
- **D42-311** (2 janvier 2027), hors réseau. Tout ce qui est fait sans réseau est gardé chiffré sur l'appareil et part au retour du réseau, même après la
  fermeture de l'app. L'app dit qu'un geste attend le réseau.
- **D42-312** (2 janvier 2027), compte fini. Banni ou effacé : une page seule, plus aucune donnée visible. Banni : motif seulement, ni recours, ni adresse, ni numéro dans
  l'app. « Nous écrire » remplace l'adresse e-mail : un message et une capture, le numéro joint seul, réponse en 2 semaines à 1 mois sans engagement.
- **D42-313** (2 janvier 2027), identités. Le serveur tient lui-même le nombre d'identités ; il peut les relier au compte si aucune voie sans lien ne tient.
- **D42-314** (2 janvier 2027), sauvegarde. Sauvegarde locale chiffrée, au choix à la place de celle du serveur. Liste proposée au propriétaire.
- **D42-315** (2 janvier 2027), Moments et envois. Nombre de vues pour l'auteur ; une capture dans « Contester » ; documents envoyés tels quels par défaut, sans leur lieu si
  le réglage le dit, plus de question à l'envoi ; autorisations du téléphone demandées à la création du compte et revérifiées à chaque ouverture.
- **D42-316** (2 janvier 2027), signe d'âge et d'activité abandonné (« Oublie l'idée »), retiré de la maquette ; à retirer
  de l'app (`age.dart`). L'âge donné par le serveur reste en attente de réponse.
- **D42-317** (2 janvier 2027), « Tous » devient un rond ; icône des catégories recentrée dans une zone plus petite ; nombre
  sur le coin ou point : à choisir sur image.
- **D42-318** (2 janvier 2027), dépôt par connexion laissé à 768 Mio : une adresse mobile est partagée par beaucoup de
  personnes. « Photo de moi sans mon accord » : jamais masquée pour tous au premier signalement, le propriétaire décide.
- **D42-319** (2 janvier 2027), maquette : compte en haut à gauche avec son menu, contacts dans le « + », fiche et Paramètres en
  cartes aux icônes sans couleur, Aide avec journal de débogage, accès du téléphone à la création et à l'ouverture,
  plusieurs photos en un message, appel vidéo à six images et vignettes, compte bloqué sans recours dans l'app.
- **D42-320** (2 janvier 2027), retours sur la maquette, faits : onglets Appels, Moments, Carte, Discussions ; « Tous » revient
  au texte (remplace D42-317) et les nombres sont sur le coin, sans découpe ; zone du haut sur son propre fond ; notes : un point ; bouton
  « Ajouter un contact » ; nom de compte sous chaque identité ; « + » : groupe, canal, favoris, et pour chacun écrire,
  appeler, vidéo, pareil dans Appels ; plusieurs documents d'un coup ; Moments éteints : ni vus, ni publiés, ni geste ;
  « Nettoyer la discussion » en bas ; compte bloqué : aucun autre compte sur ce téléphone (D42-208, à activer avec la clé d'Apple).
- **À trancher** : place du QR code dans le menu du compte (trois propositions) ; 7 personnes au plus en vidéo ; réglages communs
  à toutes les identités. Textes de l'Aide à mettre en entier dans l'app, sans renvoi vers le site.
6. Fichiers jusqu'à 2 Go (MSG §9) : serveur codé, fermé (`SHH_FICHIERS=0`). L'espace de 5 Go par compte est fait. Condition pour ouvrir :
   le permis « un seul gros fichier » (`2027-01-01-gros-fichiers-et-espace-design.md` §2) ; avant l'ouverture aussi, attestation de l'app obligatoire et places du relais d'appel
   (`docs/conception/etudes/2027-01-01-durees-et-place.md` §4) ; moteur fait le 31 décembre (envoi, réception, reprise ; reste `palier_valide`, qui bloque vers 500 Mo, et la photo ou le vocal protégés) ;
   écrans du parcours « Télécharger ? » ; test « le serveur ne voit rien » depuis une app ; `SHH_FICHIERS` dans `deploy/.env` et `deploy/README.md` à l'ouverture.
7. Appels de groupe (MSG §9 ; DEC D42-138, D42-151 ; 8 personnes au plus, audio et vidéo).
8. Identités multiples : conçu (`2026-12-25-identites-design.md`), choix tranchés le 26 décembre ; étapes 1 (coffres), 2 (base), 3 (routes du serveur) 4 (moteur, coffre et réserve partagés) et début de la 5 (créer, ouvrir) faites ; « Supprimer mon compte » du site les supprime toutes.
9. Message protégé et question (DEC D42-130 à D42-133) : codés dans le moteur pour les discussions à deux ; reste les
   écrans et les groupes.
10. Blocage à deux, signalement dans l'app (DEC D42-182, D42-208 ; §7), proposé avant le blocage, suppression du compte, options de confidentialité
    (DEC §7, §12 ; MSG §9 bis, §10).
11. Fonctions en plus : épingle 24 h, envoyer plus tard, nettoyer la discussion, « C'est bien toi ? »,
    traduction, lecture d'un vocal, voix, position et Famille, rendez-vous sûr, récupération par des proches
    (DEC §2 à §4, §8, §9 ; journal §5).
12. Paiement de l'offre Confort par les magasins d'Apple et de Google (DEC D42-180 ; MSG §12) : aucun code.
13. Apps iOS et Android : moteur Rust, Flutter, notifications vides, appels du système, verrou (Face ID ou code du téléphone, sans code propre à l'app),
   « Tout effacer » et son raccourci (DEC §9 bis-3),
    captures, version minimale des apps dans l'API (MSG §14 ; journal, 17, 19 et 20 décembre).
14. Lancement : page d'accueil, textes de l'app à écrire (conditions, confidentialité, aide, §6), fiches des magasins, publication de l'éditeur (DEC §9).

À faire en chemin : délai des notifications mesuré sur de vrais téléphones ; serveur prêt pour un pic d'inscriptions,
avec une file d'attente lisible (journal §4).

## 5. Versions

- En ligne : `web-v1.0.7`. `main` porte toutes les corrections faites depuis le 11 décembre, non publiées.
- Prochaine version : numéro à fixer. L'étiquette est posée par le propriétaire sur un commit dont le workflow `ci`
  est entièrement vert, puis `deploy/maj.sh` sur le serveur (README §3).
- À cette installation : Caddy vient de l'image du site, son conteneur est recréé (journal §2).
- À cette installation, l'ancien service part (README §3.4). Une semaine avant : prévenir les personnes qui ont un accès offert et geler les créations
  (`sudo deploy/deploy.sh admin freeze`). Après un contrôle réussi, ses données sont effacées et **le retour à la 1.0.7 est impossible**.
- Après l'installation : `urgence.sh reglages`, e-mail d'essai `deploy/alerte.sh --essai` (journal §2 ; README §4).

## 6. À faire par le propriétaire

Aucun secret dans une conversation : saisie masquée, dans sa propre fenêtre SSH.

Comptes
- Compte développeur Apple, d'abord pour les passkeys de l'iPhone : déclarer dans `app/` le domaine associé `webcredentials:shhgone.com` (droit
  « Associated Domains », absent aujourd'hui) et poser `SHH_APPLE_APP_IDS`, qui contient l'identifiant d'équipe. Puis demander aussitôt le droit de filtrer les notifications (D42-230) : l'accord d'Apple peut prendre des semaines.
- Variable du dépôt `SHH_SONDE_HOTE` : sans elle, la sonde de surveillance du site est sautée (`.github/workflows/sonde.yml`).
- Double authentification sur GitHub, l'hébergeur et les boîtes mail ; domaine verrouillé (README §1).
- Notifications de l'adresse de contact sur le téléphone, pour les délais légaux des signalements (README §4).
- Application SSH sur le téléphone (README §4).
- Jeton GitHub en lecture seule du bilan du lundi (`deploy/secret.sh alerte_github_jeton`, README §4).
- Anciennes branches sur GitHub à supprimer, si elles y sont encore (demande du 12 décembre).
- Démo sur GitHub Pages à dépublier (réglages du dépôt, « Pages ») : vérifié le 31 décembre 2026, `skoow.github.io/shhgone` répond toujours, version du 30 décembre.
- Comptes existants : repartir de zéro, geste au cas par cas (journal §5).
- Continuité (`docs/suivi/continuite.md`) : personne de confiance, enveloppe, domaine payé d'avance, accès de secours.

Serveur
- Redémarrage, `deverrouiller.sh`, puis `auditctl -s` : jamais essayé en vrai (README §5).
- Sauvegardes : règle des 30 jours pour tous les objets, listes des comptes supprimés comprises (README §12.4).
- Une restauration d'essai sur le vrai serveur (README §12.5).
- Copie hors ligne de `shh_comptes_cle` (README §12).
- Session de vérification du serveur et essais mesurés (`docs/suivi/verification-serveur.md`, `docs/suivi/essais-serveur-reel.md`) : à refaire pour la
  messagerie avant de s'en servir, ils essaient encore des partages et des salons.
- Retirer l'accès `sudo` de développement (liste d'ouverture du 30 novembre, ancien `avant-production.md`, commit `cf8cf12`).
- Plus tard : clé SSH sur clé physique, second serveur de préproduction.

DNS
- DKIM des alertes et enregistrement CAA lié au compte ACME (README §1 et §4 ; journal §2).

Juridique
- Textes de l'app (`docs/juridique/app-conditions-projet.md`, `app-confidentialite-projet.md`), à relire par un juriste ; lever
  chaque `[À CONFIRMER]` avant publication. D'abord la question du décret 2021-1362 : elle décide de la promesse sur l'adresse IP.
- Relecture de la session faite le 31 décembre 2026 (conditions, confidentialité, registre, AIPD, liste avant la vente). Questions les plus graves pour
  l'avocat : décret 2021-1362 et adresse IP ; limitation automatique d'un compte ; position et mineurs. T19 et T20 du registre à ouvrir une fois codés.
- À coder d'après cette relecture : réponse à la personne qui signale (« reçu », « traité ») ; écran d'une limite qui dit « automatique », la règle et le recours.
- Mentions légales complètes et emplacements `[À COMPLÉTER]` (`docs/juridique/avant-la-vente.md`).
- Nom et pays du stockage des sauvegardes dans `docs/juridique/registre-traitements.md` (T8).
- Relecture par un juriste : conditions, confidentialité, page Signaler, bannissement, renonciation à la rétractation,
  présentation du code de détresse (`docs/juridique/` ; journal, 17 décembre).
- Déclaration de moyen de cryptologie à l'ANSSI ; adresse publiée pour les autorités (journal §2).
- Avant toute vente dans l'app : `docs/juridique/avant-la-vente.md`, à reprendre pour l'offre Confort.
- Droit d'accès : garder ou non la route `GET /api/account/export`, sans bouton sur le site (décision du 25 novembre, D42-27).

Essais sur de vrais téléphones
- Appel audio et vidéo entre deux réseaux, sonnerie, écouteur et haut-parleur, téléphone tourné (`docs/suivi/essais-appels.md`,
  à refaire pour l'app : il part encore d'un salon).
- Appel : casque branché ou débranché en cours, micro coupé par le système, caméra retournée sur iPhone (soupçons de la relecture du 29 décembre, jamais prouvés).
- Passkey par QR entre ordinateur et téléphone, Face ID ou empreinte (`docs/conception/specs/2026-11-22-compte-passkey-design.md`).
- Lecture d'un QR par l'appareil photo d'un iPhone et d'un Android (jamais essayée).
- Petits sons d'envoi et de réception, mode sans réseau (journal, 22 décembre ; DEC §13).

## 7. Décisions en attente

- Capacité : places calculées d'après la mémoire (`deploy/README.md` §11) ; reste l'essai de charge sur le vrai modèle de serveur, jamais sur la
  production, avant l'ouverture.
- **Bloquant avant la sortie** (DEC D42-190) : une clé par téléphone dans la puce sécurisée, jamais dans le coffre ; code de sécurité qui l'inclut ; nom en vert lié aux deux clés ; un test par cas du tableau. Réponse par visage ou empreinte seulement, jamais le code (DEC D42-192). Message protégé scellé pour la clé du visage, question avant l'envoi sinon, code à 4 chiffres retiré du moteur (DEC D42-193, à valider ; revue de la bibliothèque HPKE). Verrou : écran sans toucher, ancien téléphone volé qui refuse le nouveau (DEC D42-195, à valider). Jugement « même téléphone, même visage » codé (`preuve.rs`, DEC D42-197) ; demande et réponse reliées aux discussions ; reste : clés de la puce dans le certificat et le contact, message protégé scellé, essais sur vrais téléphones.
- Appels (DEC D42-209, D42-210), avec les apps : couche qui chiffre chaque trame (SFrame, une clé par piste), TLS du relais, retard mesuré sur
  de vrais réseaux.
- Bannir le téléphone (DEC D42-208) : serveur fait, éteint (`2026-12-25-attestation-design.md` §7.1). Reste : clé DeviceCheck d'Apple, bêta du
  rappel d'appareil de Google, sortie réseau vers ces trois adresses seulement, écran de l'app.
- **Pauses, message à tous, mise à jour obligatoire** (DEC D42-277) : serveur et panneau faits. App : lire `pauses`, `message` et `version_min` dans
  `GET /api/status`, à l'ouverture puis au retour dans l'app, et sur 503 `frozen` ou 403 `app_outdated` ; ne plus envoyer de message ni de position en pause, sauf « Appeler à l'aide ».
- **Accès offerts** (rubrique « Offerts » de la maquette) : rien n'est codé, le serveur n'a plus rien pour porter le droit depuis le retrait de Plus et Pro (D42-216). Il manque, avec les
  achats : un droit Confort attaché au compte (fin, origine achetée ou offerte) ; un lien à usage unique gardé en empreinte, lié au compte qui l'ouvre ; ce que le serveur donne en plus
  quand ce droit est là ; son retrait et son décompte dans le panneau. Le nom « pour t'y retrouver » de la maquette serait une donnée personnelle gardée au serveur : à remplacer par
  un numéro. Question : le serveur saura donc quels comptes ont Confort, ce que le registre doit dire.
- Panneau (DEC D42-210, D42-211, maquette `docs/conception/maquettes/admin/`) : présentation, restauration et historique d'un an faits. Reste à coder : comptes robots,
  achats en pause (avec les achats), historique de 5 ans (à lire dans les totaux par mois, déjà
  gardés sans limite), paquets Debian dans la recherche de failles, avis des magasins. À confirmer : installer une version depuis le panneau,
  panneau sur téléphone par VPN et passkey, retrait du lien de fichier.
- Signalement (DEC D42-208, D42-287, `docs/conception/specs/2026-12-31-blocages-design.md`) : serveur et panneau faits, fermés (`SHH_SIGNALEMENTS`). Moteur : attestation, envoi,
  « signaler et bloquer » d'un seul geste, lecture et contestation de son blocage faits. Reste (§8) :
  écrans, clé du propriétaire à créer (`shhlire cle`) et sa partie publique dans l'app, photos redessinées par l'app, réponses écrites, ce que l'échelle retire dans les groupes et canaux, avocat.
- Notifications (DEC D42-189, D42-191) : réglage général et par personne, trois choix ; texte déchiffré sur le téléphone, signal d'arrivée vide.
- Historique des notifications d'Android (DEC D42-185) : supprimer et recréer le canal à l'ouverture ; à essayer sur de vrais téléphones (Pixel, Samsung, Xiaomi).
- Offre Confort (3,50 € par mois, D42-180, renouvellement automatique, au mois seulement ; partage gratuit et payant, D42-181) : à coder avec le paiement ; voir
  `docs/conception/etudes/2026-12-26-offre-confort.md` §5.
- Paiement unique sur le site : retiré avec les offres (D42-216) ; reste l'offre Confort par les magasins.

Le reste est tranché (§0). Aucune ne bloque un morceau.

- Dire publiquement que le serveur peut deviner des membres communs entre groupes ?
- 20 anciennes images de `docs/conception/maquettes/accueil/` : à supprimer ?
- Fichiers : une limite plus basse que 5 Go dans les grands groupes (jusqu'à 200 personnes) ?
- Pour le juriste : moins de 18 ans trouvables dans la recherche comme tout le monde (D42-172) ; phrase sur les traces d'une attaque (adresses IP, 6 mois au plus) dans l'app et sur le site ; durée de garde d'un
  message signalé ; cyberrésilience et accessibilité (étude du 26 décembre).
- Phrase de la page 1 de la première ouverture, trop forte : à adoucir, puis à montrer.
- « Hors ligne » après 7 jours sans connexion : proposé (journal, 22 décembre, troisième retour).
- Maquettes à valider : ouverture et connexion (`docs/conception/maquettes/ouverture/`), page d'accueil parmi 24 propositions
  (`docs/conception/maquettes/site/`, puis quatre sites dans `docs/conception/maquettes/service/`), fonds dessinés, Famille. Avant de publier une page 07, 11 ou 20 : relire leurs promesses
  (téléphone volé, lieu du rendez-vous chiffré), le rendez-vous sûr n'est pas codé.
- Limites : attente d'un nouvel appareil avec la clé de récupération, « Refuser » par
  erreur, plafonds de comptes du serveur (journal, 22 décembre).
- Effacement à distance depuis le site : comment l'alerte part (journal, 17 décembre).
- Tout sur le port 443 pour les appels : validé le 10 décembre, pas fait ; toujours voulu ? (ancien `reste-a-faire.md`, commit `cf8cf12`).
- Couche post-quantique des appels et débit constant : reportés le 9 décembre « si tous les navigateurs suivent » ; à
  reprendre pour les apps ? (ancien `reste-a-faire.md`, commit `cf8cf12`).
- Idées sans réponse : statuts privés, salon vocal de groupe (journal §5) ; idées venues de Privixa (`docs/suivi/options-futures.md`).

## Repères pour travailler

- Règles, tests avant un push, étiquettes : `docs/regles-projet.md`. Mise à jour du serveur : README §3.
- Site : `cd web && npm test && npm run check`, puis build ; serveur : `cd server && go test ./... && go vet ./... && gofmt -l .` ;
  scripts : `make lint-deploy`.
