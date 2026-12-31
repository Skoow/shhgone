# Tout ce qui reste à faire (14 décembre 2026)

Liste unique, réunie à partir de : `docs/suivi/reste-a-faire.md`, `docs/suivi/2026-12-14-bilan-et-tournant.md`,
`docs/conception/specs/2026-12-14-messagerie-design.md`, `docs/suivi/2026-12-13-idees-messagerie.md` (dont les
idées reprises de Privixa), `docs/recherche/Messageries qui ont échoué et solutions.md`.
Les décisions encore ouvertes sont posées au propriétaire avant tout développement.

**Ce fichier est le journal des décisions. Ce qui reste à faire est dans `docs/suivi/reste-a-faire.md` (24 décembre 2026).**

## 1. Fait aujourd'hui (14 décembre)
- Audit : limite des notes vocales, panique de l'historique rattrapée, `form-action 'none'`.
- altcha retiré (bibliothèque standard de Go), exceptions Rust revues (prochaine date : 15 janvier 2027),
  exception écrite pour `libcrux-sha3`.
- Textes corrigés, 72 textes inutilisés retirés, anciennes branches locales supprimées.
- Signalements : seuil de la moitié, détails, sans rappel ; e-mails à 3 niveaux.
- Conception de la messagerie écrite (à valider) ; état des lieux du code ; deux enquêtes sur les messageries.

## 2. Propriétaire, sur le serveur
- Installer la 1.0.8, puis `urgence.sh reglages` (fin de location 2027-11-24), DKIM chez OVH, enregistrement CAA.
- Sauvegardes : rétention de 30 jours chez le fournisseur de stockage.
- Réinstaller avec la prochaine Release (`deploy.sh`) : Caddy vient désormais de l'image du site (`/caddy`, 21 décembre),
  plus de l'image officielle ; son conteneur est recréé, puis redémarré à chaque mise en ligne.
- Déclaration de moyen de cryptologie auprès de l'ANSSI ; adresse publiée pour les autorités.

## 3. Messagerie : à construire (ordre de la conception §14)
État au 22 décembre : 1, 2 et 3 faits dans le moteur, le serveur et la bibliothèque, sans aucun écran.
1. [x] Identité : clé de compte, clé d'appareil certifiée, code de sécurité, vecteurs communs.
2. [x] Annuaire, recherche par pseudo exact, « ne pas être trouvable », demandes de contact, QR, lien d'invitation.
3. [x] Transport : boîtes anonymes, connexion unique, trame `SHC4`, conservation 7 jours, point de reprise.
4. Conversations à deux (site d'essai), groupes à administrateurs (200), changement de téléphone.
5. Fichiers 5 Go, appels (à deux, puis groupe de 8).
6. Options de confidentialité (§9 bis de la conception), bloquer, signaler, supprimer le compte.
7. Fonctions en plus, selon les réponses du propriétaire (§5 ci-dessous).
8. Paiement : offre Confort, carte, Apple Pay, Google Pay (Paddle ou Lemon Squeezy), achat intégré dans les apps ;
   OxaPay, Plus, Pro et `comptes_pass` retirés ; règles du projet mises à jour.
9. Apps iOS et Android (FFI Rust, Flutter, notifications vides, verrou, captures, achat intégré).
10. Lancement : nouvel accueil, page « Partages » retirée, salons par lien retirés, conditions et confidentialité,
    fiches des magasins, publication de l'entité, de l'hébergeur et de la juridiction.
    Avec les salons : l'écrivain, le ping et le signal de la connexion des boîtes
    (`server/internal/boites/connexion.go`) sont copiés de `server/internal/salon/connexion.go` ; supprimer la
    copie du salon.

Étape 2 de la messagerie : limites laissées par l'étape 1 (bibliothèque `web/src/contacts/contacts.ts`, tâche 8),
chacune avec sa correction prévue. [x] : levée par l'étape 2 (plan `docs/superpowers/plans/2026-12-15-messagerie-etape2-transport.md`,
preuve de bout en bout `web/e2e/transport.test.ts`) ; les autres restent au plan B (groupes, plusieurs appareils)
ou à l'étape indiquée :
- Jetons émis juste avant d'être dépensés : le serveur peut relier une recherche ou une demande au compte par
  l'heure (et l'IP), comme l'écart S16 des offres. Correction : lot obtenu à une heure tirée au hasard, gardé
  chiffré sur l'appareil, dépensé plus tard.
  Lot du 16 décembre : non fait (tâche 9 retirée par le tri « juste milieu » ; les tickets TLS gardés relient déjà
  la session et les connexions anonymes). Limite écrite au §11 de la conception.
- Clé de jetons signée par la clé de l'annuaire : l'appareil accepte toute clé ainsi signée et ne garde aucune clé
  vue (rattrapage signé après une restauration, décidé par le propriétaire). Or le signataire est le serveur
  lui-même : ce rattrapage annule S17 face à un serveur qui donnerait une clé propre à un compte pour relier
  émission et dépense. Décidé par le propriétaire le 15 décembre (choix A) : clé de l'annuaire épinglée
  (apps, coffre privé), clés vues gardées sur l'appareil, et une autre clé pour un jour déjà vu acceptée seulement
  avec une annonce de restauration signée par une clé gardée hors du serveur.
  **Reporté** (décision 20 du lot du 16 décembre, tâche 9 retirée) : l'épingle seule ne coupe pas le lien par
  l'heure, qui reste ; sans l'annonce de restauration, elle bloquerait aussi les comptes après une restauration du
  serveur. Limite écrite au §11 de la conception (M2).
- Plusieurs onglets ou appareils (onglets : [x] étape 2, un seul onglet tient la messagerie, état gardé ;
  appareils : plan B, KeyPackages par appareil) : chaque `inscrireAnnuaire` remplace les KeyPackages du serveur ; une demande faite
  sur le KeyPackage d'un autre onglet échoue à `rejoindre` ici. Atténué dès l'étape 1 : un Welcome refusé n'est
  plus acquitté (il effaçait le dépôt) ; il est laissé à la purge des 30 jours et l'onglet qui a le KeyPackage peut
  encore l'ouvrir. [x] (lot du 16 décembre, tâche 11) Revers corrigé : un dépôt au Welcome de pacotille restait 30 jours et `/read` rendait toujours les 32 plus anciens ; `/read` prend un curseur (`apres: {jour, n}`), le site lit tant que le lot revient plein, et un Welcome refusé est acquitté dès que son jour de dépôt est antérieur à la veille.
  Correction : un état d'appareil gardé (point plus bas) et des KeyPackages par appareil, publiés sans effacer ceux
  des autres.
- Plan B, plusieurs appareils d'un compte (tâche 10 de l'étape 2) : une redemande faite d'un autre appareil remplace
  le `S_conv` de la conversation au coffre ; un `trou` sur le premier appareil revient alors dans la boîte de la
  nouvelle conversation, et la demande en cours du premier appareil reste « pas encore acceptée » dans son état.
- [x] (29 décembre 2026, D42-213) Contact ajouté par QR (tâche 10 de l'étape 2) : son pseudo n'est pas vérifié (le QR ne porte pas d'entrée
  d'annuaire signée) ; l'écran le montre comme contact sans pseudo. Correction : le profil de B porte son entrée
  d'annuaire signée, vérifiée par A.
- [x] (étape 2, tâche 10 : profil de B par la conversation, contact écrit chez A, QR « vérifié » des deux côtés)
  L'expéditeur n'écrit rien dans son coffre : après l'acceptation par B, A n'a pas B dans `contacts` tant que le
  transport de l'étape 2 n'existe pas ; la vérification par QR est à sens unique (celui qui scanne n'est jamais
  marqué « vérifié »). Correction : réponse d'acceptation par la conversation (étape 2), contact écrit des deux
  côtés, et QR scanné noté « vérifié » chez celui qui scanne.
- [x] (étape 2 : `certificat_attendu` sur chaque UpdatePath, mise à jour de B juste après son profil, KeyPackages
  et dernier recours refaits après 10 décisions) Obligations T2 pour l'étape 2 : chaque feuille d'un UpdatePath et chaque proposition Add ou Update passe par
  `certificat_attendu` ; rotation du KeyPackage de dernier recours ; une mise à jour de soi (self-update) tôt
  après l'entrée dans la conversation.
- Clé de demandes statique : pas de confidentialité persistante des demandes (qui obtient un jour la graine
  d'identité ouvre toutes les demandes gardées). Correction : clé de demandes tournante, certifiée par l'`IK`.
- [x] (lot du 16 décembre, tâche 8 : `TestFicheSansKeyPackage`, KeyPackage pris contre 3 jetons de demande par
  `POST /api/requests/{boîte}/key` au moment d'envoyer)
  KeyPackages ordinaires d'un compte « trouvable » vidés par n'importe qui : chaque recherche ou lecture de QR en
  consomme un, même sans demande (30 + 20 par jour et par compte qui cherche) ; ensuite, celui de dernier recours
  est resservi. Correction : la recherche et le QR ne rendent plus de KeyPackage ; il est servi à part, contre un
  jeton de demande, au moment d'envoyer ; l'appareil republie sa réserve quand elle baisse.
- [x] (lot du 16 décembre, tâche 11 : curseur sur `/read`, tous les lots lus, chacun acquitté avant le suivant)
  Relève d'un seul lot : les demandes pas encore tranchées n'étant pas acquittées, au-delà d'un lot les plus
  récentes restent cachées jusqu'aux décisions. Correction : relire après acquittement, ou pagination côté serveur.
- [x] (étape 2, tâche 8, sauf les jetons, toujours en mémoire : point des jetons plus haut) État de l'appareil en
  mémoire seulement (identité d'appareil et clés privées des KeyPackages, conversations,
  jetons, empreintes vues) : une page rechargée republie des KeyPackages neufs et perd les demandes faites pour les
  anciens. Correction : état chiffré sur l'appareil (clé non extractible), comme la session du compte.
- [x] (étape 2 : état MLS gardé, retour par le point de reprise) Après un rechargement, deux contacts ne peuvent pas
  refaire leur conversation : la demande arrive d'une `IK` déjà
  contact, jetée comme « déjà vue ». Correction : état MLS gardé (point précédent) et, pour un changement
  d'appareil, une reprise prévue par la conception (pas une nouvelle demande).
- [x] (22 décembre : `demandes_croisees` dans `contacts.test.ts`, les deux ordres de relève) Demandes croisées
  (chacun envoie avant d'avoir vu celle de l'autre) : deux groupes, l'un des deux côtés garde le
  mauvais. Correction : règle de départage (la demande de la plus petite `IK` gagne, l'autre est abandonnée) ;
  la gagnante est acceptée sans geste en face (la personne avait déjà demandé), sa propre demande retirée sans
  être montrée « abandonnée ».
- [x] (lot du 16 décembre, tâche 3 : `demande_abandonnee_apres_30_jours`, demande sortante abandonnée après
  29 jours) Demande refusée : l'expéditeur, qui n'en sait rien, ne peut pas en renvoyer une dans la même page
  (`deja_demande`) ; il le peut après un rechargement. Correction : conversation sortante abandonnée après un délai
  ou par « Annuler la demande ».

## 4. Exigences tirées des enquêtes (primordial)
- [x] Aucun message perdu : accusé de dépôt, renvoi automatique, état « pas encore remis » (étape 2 ;
  `web/e2e/transport.test.ts`, `web/src/messagerie/transport.test.ts`).
- [x] État MLS qui reprend après une coupure, prouvé par un test qui tue l'app pendant un commit (étape 2 :
  coupures (b) et (c) dans `web/e2e/transport.test.ts`, (a) et (d) dans `web/src/messagerie/conversations.test.ts`).
- Délai des notifications mesuré sur de vrais téléphones avant la sortie.
- Premier contact en un geste ; vérification du code proposée après, jamais exigée avant.
- Socle complet à la sortie : réponses, réactions, modifier, supprimer pour tous, recherche locale, appels.
- [x] Test bloquant contre la rétrogradation (aucune suite MLS autre que 0x004E) : moteur
  (`engine/salon/tests/compte_mls.rs`) et bout en bout (`web/e2e/transport.test.ts`, vecteur `retrogradation-v1.json`).
- Serveur dimensionné pour un pic d'inscriptions, avec une file d'attente lisible.

## 5. Décisions à prendre ensemble avant de développer
Posées au propriétaire le 14 décembre ; réponses reportées ici et dans la conception.

Réponses du propriétaire (14 décembre 2026) :

| Sujet | Décision |
|---|---|
| Message protégé | Au choix de l'expéditeur : Face ID / empreinte, ou mot de passe convenu entre les personnes. |
| Changement de clé d'un contact | La clé est dans le coffre du compte : changer de téléphone ne la change pas. Elle ne change qu'en cas de compte supprimé puis recréé, ou de fausse clé glissée par le serveur. Une seule ligne discrète dans la conversation, avec « Revérifier ». |
| Blocage | Silencieux (la personne bloquée n'est pas prévenue). |
| Être trouvé | Trois niveaux : trouvable par pseudo, trouvable par pseudo + code, introuvable. |
| Suggestions en tapant | 5 au plus, dès 3 caractères, comptes « trouvables » seulement (pseudo gardé en clair pour eux seuls), chaque requête compte dans les 30 recherches par jour. Majuscules : un seul compte, recherche sans tenir compte de la casse, affichage avec les majuscules choisies. |
| Vue unique (photo, vidéo) | Oui. |
| Modifier / supprimer pour tous | Les deux ; un message modifié est marqué « modifié ». |
| Lien d'invitation sans l'app | Comme Telegram : le lien renvoie au store pour créer son compte dans l'app. Limite : aucun outil tiers, donc l'invitation ne traverse pas l'installation ; la page du lien affiche un code court à saisir au premier lancement (ou on rouvre le lien). |
| Notes pour moi | Oui. |
| Minuteurs 1 j et 7 j | Gratuits pour tous ; l'abonnement vend du confort, jamais de la confidentialité. |
| Abonnement (~5 €/mois) | Fichiers jusqu'à 2 Go et sauvegarde chiffrée ; plusieurs pseudos (3) ; personnalisation (thèmes, icône discrète, messages programmés, changeur de voix, traduction sur l'appareil) ; vocal → texte sur l'appareil ; pseudo jetable qui expire ; confort : dossiers et épingles illimités, réponse d'absence (choix du concepteur, « des choses utiles confort »). |
| Android sans Google | Jamais (Play Store seulement). |
| Ordinateur | Après le téléphone, relié par QR. |
| Transparence | Tout publié : éditeur et pays, page « si on ferme », rapport de transparence. |

Erreur relevée après coup (14 décembre) : la question sur l'abonnement disait « fichiers gratuits 100 Mo, 2 Go
payant », alors que la conception garde 5 Go gratuits. À trancher : on garde 5 Go gratuits (proposé) et
« gros fichiers » sort de l'abonnement, ou on le remplace par un quota quotidien plus haut.

Conception et ordre (1. moteur, compte, contacts par pseudo ; 2. discussions à deux ; 3. groupes ; 4. fichiers,
vocaux, appels ; 5. abonnement ; 6. ordinateur) : validés le 14 décembre.
Tranché le 14 décembre : 5 Go par fichier, gratuit pour tous ; « gros fichiers » retiré de l'abonnement.

Série suivante (14 décembre) :

| Sujet | Décision |
|---|---|
| Site web | Vitrine : renvoie vers les stores (aucun téléchargement direct sur le site), pages d'invitation. |
| Envoyer par lien | Déplacé dans l'app : on génère dans l'app un lien de téléchargement pour une personne, qui l'ouvre dans son navigateur pour récupérer le fichier. Le site ne crée plus de lien (la page de réception reste sur le site). |
| Cryptomonnaie (OxaPay) | Retirée : carte (Paddle ou Lemon Squeezy) et achats intégrés seulement. Code OxaPay à supprimer. |
| Comptes et pass existants | Repartir de zéro (remboursement ou geste au cas par cas). |
| Réseau social | Rien pour l'instant ; des chaînes plus tard. |
| Âge minimum | 15 ans, case à cocher, aucune pièce d'identité. |
| Aperçu des liens | Fait par l'appareil de l'expéditeur, désactivable, coupé en mode strict. |
| Petites fonctions | Sondages, position (une fois), stickers maison (pas de recherche GIF), contacts partagés. |
| Nom | Shhgone partout ; les étiquettes internes déjà figées (« shhdrop/v2/… ») restent pour ne rien casser. |
| Changer de pseudo | Gratuit 3 fois par an ; à volonté avec l'abonnement ; ancien pseudo bloqué 30 jours. |
| Connexion | Passkey + clé de récupération, aucun mot de passe. |
| Langues | Français, anglais, espagnol. |
| Sauvegarde | Retirée de l'abonnement (messages ≤ 7 jours) : transfert gratuit des messages encore vivants de l'ancien au nouveau téléphone par QR. |
| Notes pour moi | Gardées jusqu'à suppression (seule exception à l'éphémère), chiffrées, taille limitée. |
| Captures | « X a fait une capture » dans la discussion quand le téléphone le détecte ; bloquées sur Android. |
| Demande de contact | Petit message texte (200 caractères, sans lien ni image) avec Accepter / Refuser. Si la même personne redemande après un refus : la 2e demande arrive sans notification, avec un bouton Bloquer ; les demandes se voient dans l'onglet des demandes avec une pastille (1, 2…). Choix du concepteur, à confirmer : après 2 refus, plus de nouvelle demande possible pendant 30 jours. |
| Ajout dans un groupe | Admins seulement par défaut ; un admin peut l'ouvrir à tous les membres. |
| Compte inactif | Supprimé après 12 mois sans connexion, prévenu avant dans l'app ; pseudo libéré 30 jours après. |
| Recherche par pseudo | 30 par jour. |
| Demande répétée (précisé) | 1re demande : Accepter ou Refuser (avec notification). 2e demande de la même personne : aucune notification, seulement le centre de notifications de l'app avec une pastille ; à l'ouverture : Accepter ou Bloquer (plus de Refuser). Une personne bloquée ne peut plus faire de demande. |
| Onglets | Discussions · Appels · Contacts · Réglages ; demandes dans le centre de notifications de l'app. |
| Vocal | 10 min au plus ; 5 Go = taille max d'un fichier. |

Repris des enquêtes sans question (choix du concepteur, exigences de construction) : accusé de dépôt, renvoi
automatique et état « pas encore remis » (aucun message perdu) ; reprise des états MLS après coupure, prouvée par un
test qui tue l'app pendant un commit ; le QR d'un contact n'ouvre jamais une liaison d'appareil ; texte fixe
« Shhgone ne vous écrit jamais dans une conversation » ; socle complet à la sortie (réponses, réactions, modifier,
supprimer pour tous, recherche locale, appels) ; serveurs dimensionnés pour un pic, avec file d'attente lisible ;
engagement publié de prévenir avant tout rachat ; notifications iPhone testées tôt sur vrais appareils ; relève
groupée et jeton de notification non relié aux boîtes (test « le serveur ne voit rien ») ; aucune série ni compteur
d'amitié, aucune publicité, aucun bot.

| Sujet | Décision (14 décembre, après signalement) |
|---|---|
| Invitation sans l'app | Aperçu web puis store : la page montre qui invite et le nom du groupe, puis le bouton du store ; aucune discussion sur le site. |
| Chaînes (plus tard) | Sans annuaire : on rejoint par lien ou QR seulement, jamais par recherche publique ; signalement intégré. |
| Photo en qualité d'origine | Oui, gratuit, choix visible à l'envoi ; métadonnées (lieu, appareil) toujours retirées. |
| Site actuel en attendant les apps | Laissé tel quel ; plus de nouveau travail (Lot B, Lot C, bugs 1.0.8 abandonnés sauf sécurité) ; salons et comptes retirés à la sortie de l'app, avec préavis. |
| Messages épinglés | Oui ; ils s'effacent quand même avec leur minuteur. |
| Trafic de couverture | Pas maintenant ; à réévaluer après la sortie. |
| Prix de l'abonnement | À recalculer (contenu de l'abonnement et rentabilité) : contradiction relevée entre « pas de pass annuel » (13 décembre) et 39,99 €/an (14 décembre). |

Fichiers (14 décembre, idée du propriétaire, remplace « 10 Go / 5 Go par jour ») :
- 5 Go par fichier ; 5 Go en attente au plus par compte, pour tous (jeton anonyme par envoi, rendu quand le fichier
  quitte le serveur) ; plafond anti-abus large (50 Go par jour, proposé).
- Photos, vidéos, documents : retirés du serveur dès réception ; retirés de la conversation une fois vus ou
  enregistrés. Réglage « Enregistrer automatiquement » coupé par défaut ; sinon bouton « Enregistrer » avec un anneau
  d'une minute après la vue, puis suppression. Côté expéditeur : « Photo · vue ».
- Texte et vocaux : 7 jours au plus.
- Photo ou vidéo prise en direct : jamais enregistrable ; photo visible 10 s ; vidéo lue une fois en entier, puis
  « Va être supprimée » 3 s.
- Groupes : même logique ; fichier gardé 24 h au plus sur le serveur ; rappel avant suppression pour qui ne l'a pas
  vu (notification locale calculée par l'appareil, le serveur ne sait pas qui l'a vu ; 1 h avant, proposé) ; petits
  fichiers (< 25 Mo) reçus en arrière-plan.
- Pseudo : changement 3 fois par an en gratuit, 1 fois par mois avec l'abonnement (remplace « à volonté »).
- Pseudo jetable (abonnement) : identité séparée ; ceux qui l'ont ajouté ne connaissent jamais le vrai pseudo ;
  quand on le supprime, tous les contacts et conversations venus par lui sont supprimés automatiquement.
- Vocal → texte retiré de l'abonnement (déjà fait par l'iPhone).
- Prix (décision du propriétaire, 14 décembre) : 7,99 € par mois, 59 € par an, sans renouvellement automatique.
  Net estimé après TVA, part Apple/Google (15 %) ou frais carte, et serveur : ≈ 5,6 à 5,8 € par mois au mensuel,
  ≈ 3,4 à 3,8 € par mois à l'année ; hors cotisations et impôts. Frais fixes ≈ 55 € par mois (serveurs 500 € par an).
  Risque signalé : prix au-dessus de Telegram Premium pour du confort ; taux d'abonnés à mesurer dès la sortie.
- Contenu final de l'abonnement (14 décembre) : pseudo jetable ; changement de pseudo 1 fois par mois ; icône
  discrète et thèmes ; changer sa voix et traduction sur le téléphone ; messages programmés, réponse d'absence,
  dossiers et épingles illimités ; stickers et réactions animées exclusifs, badge « Soutien » facultatif ; profil
  animé et bannière ; effets de message ; fond par discussion et réponses rapides ; appels+ (partage d'écran HD,
  fond flou ou image en vidéo, calculés sur le téléphone). Pas de pseudos durables multiples. Rien de ce qui touche
  à la confidentialité ou aux fichiers (5 Go en attente pour tous).
- Certification « Officiel » (14 décembre) : gratuite, sur demande ; la personne publie un code sur un compte
  officiel déjà connu (chaîne, réseau, site), vérification à la main, aucune pièce d'identité ; badge retiré en
  cas d'abus. Jamais vendue (usurpations de X).
- Offrir l'abonnement (14 décembre) : 1 mois ou 1 an pour un contact, par code à usage unique (le serveur ne sait
  pas qui offre à qui). Pas de formule famille ni de stickers à l'unité.
- Plan de l'étape 1 validé (14 décembre) ; un agent par tâche, relu par un autre.
- Taille du site (14 décembre, remplace D42-112) : « ne mets pas de taille inutile » ; le plafond bloquant de la CI
  (mesure de départ + 10 %) a été retiré le même jour par le propriétaire : `check-dist.mjs` affiche les poids,
  rien ne bloque.
- Demandes des forums retenues (14 décembre, gratuites sauf mention) : mentions @ (groupe en sourdine mais notifié
  si mentionné), répondre en privé, fils de discussion ; vocaux pratiques (vitesse 1,5×/2×, pause, écoute avant
  envoi, lecture écran éteint), mise en forme (gras, italique, code, spoiler), rappel sur un message (calculé sur le
  téléphone), albums ; discussions cachées (dossier secret ouvert par un code à part) ; téléphone volé (depuis le
  site, avec la clé de récupération : déconnecter et effacer le compte sur l'appareil perdu) ; proxy anti-censure
  (relais pour les pays qui bloquent l'app ; risque légal et d'exploitation à étudier avant) ; montre et voiture
  (Apple Watch, CarPlay, Android Auto : contenu déchiffré sur le téléphone, affiché seulement si l'option est
  activée, coupée par défaut) ; ne pas déranger (horaires, son par contact, exceptions) ; accessibilité.

Après la recherche « Idées de fonctions et assistant IA » (14 décembre) :
- Dernier administrateur parti (ou compte supprimé) : le plus ancien membre devient admin ; un admin peut désigner
  son successeur avant de partir.
- Vue « À voir » : gratuite ; réunit, pour tous les groupes, mentions, réponses à mes messages, sondages et
  événements sans réponse, épinglés et fichiers qui vont expirer ; calculée sur le téléphone.
- IA : aucune (seule la traduction sur le téléphone, déjà prévue), le propriétaire ne la juge pas utile.
- Alerte arnaque : oui, gratuite, par règles sur le téléphone, sans IA.
- Fonctions phares retenues : contact temporaire (durée 24 h / 7 j / 30 j choisie au partage du QR, du lien ou du
  pseudo jetable ; tout disparaît des deux côtés à la fin) ; « Tout effacer partout » (une conversation, sur tous les
  téléphones) ; « Tout effacer » depuis le site, avec la clé de récupération : conversations, fichiers, contacts,
  appels, en un bouton (commande signée par la clé d'identité, exécutée par le téléphone à sa prochaine connexion ;
  le serveur efface aussitôt coffre, annuaire et boîtes) ; « Je suis bien rentré » (position en direct le temps d'un
  trajet, alerte aux proches si pas arrivé) ; message à ouvrir plus tard (scellé jusqu'à une date).
- Outils de groupe (étiquettes, bienvenue, événements, historique aux nouveaux, réactions multiples, vocal après
  appel manqué, brouillons) : question laissée sans réponse, non tranché.

Petits points laissés par les relectures de l'étape 1 (14 décembre) :
- Bancs de temps de réponse manquants : `PoserKeyPackages`, `EffacerEntree`, `CleParBoite`.
- gosec : `rand.Read` non vérifié dans `Deposer`, conversions étroites de l'annuaire (avec le workflow `securite`).
- `TestMalveillantPayerPlus` a échoué une fois sous charge (instable).
- Test du 503 « occupé » de l'annuaire : appelle `failAnnuaire` directement, pas par HTTP.
- `Sorte.String()` panique hors 0..2 (interne seulement).
- salon-wasm `lib.rs` : nouveaux types insérés entre un commentaire de doc et `EtatEffacementBrut`.

Caddy (15 décembre) : l'image officielle 2.11.9 (la dernière) est compilée avec go1.27.3 et porte 18 failles connues
(govulncheck, job `caddy` du workflow `securite`, rouge), dont un plantage du serveur HTTP/1 (GO-2026-6859) : déni
de service, aucune lecture de données. Décision du propriétaire : on attend la prochaine version officielle, sans
exception ajoutée ; la monter dès sa sortie. Repli si elle tarde : compiler Caddy 2.11.9 avec un Go à jour dans la
CI, image signée et vérifiée comme celle du serveur (3 à 5 h).
Fait le 21 décembre (repli) : `deploy/caddy`, Go 1.27.5 et modules montés, dans l'image du site. Restent 4 avis de
`go-jose/v3` (GO-2026-6810 à 6813, aucune version corrigée en v3) : **fait le 22 décembre**,
`github.com/smallstep/certificates` v0.31.0 montée sans attendre les 7 jours (décision du propriétaire : « on ne
reporte rien »), écarts relus (`docs/conception/revues/2026-12-22-montee-caddy.md`) ; govulncheck de `deploy/caddy`
ajouté au job `go` de la CI.

Réponses du propriétaire (15 décembre 2026) :

| Sujet | Décision |
|---|---|
| Durée de vie des messages | Cachée au serveur : le minuteur va dans la partie chiffrée de la trame `SHC4`. |
| Verrou | Au choix : verrou de l'ouverture de l'app par code ou Face ID / empreinte ; verrou d'une conversation ou d'un salon précis (code ou Face ID) ; conversations cachées derrière un compte secret. Pas de verrou forcé après 60 min dans l'app. |
| Notifications du site | Aucune quand le site est fermé (aucun service de notification du navigateur) ; seulement site ouvert. Apps : notifications vides. |
| Ce que voit le serveur (§11) | Phrase corrigée validée. |
| Règle du projet | L'appareil garde l'état chiffré des conversations de la messagerie (ajouté aux règles). |

Consignes du propriétaire (15 décembre 2026), pour toute la suite :
- L'app doit être aussi fluide qu'une app concurrente : penser chaque mécanisme (accepter, refuser, ajouter,
  suggestions, vocaux), animations fluides là où c'est possible, design propre à Shhgone, UI et UX soignées.
- Chaque choix orienté sécurité et surtout confidentialité.
- Beaucoup d'options de confidentialité au choix de chacun (activer, désactiver) : être trouvable ou non, pas
  d'appels entre telle et telle heure, ajout aux groupes automatique / sur demande / par mes contacts seulement,
  etc. Ne jamais faire moins bien que les concurrents (recherche « Confidentialité et fonctions phares »).
- Au moins 4 ou 5 vraies fonctions phares nouvelles, utiles, pour se démarquer (pas des stickers ni des thèmes).
- Nouvelle page d'accueil tournée vers la messagerie, qui met en avant la confidentialité face aux autres apps,
  crédible (comparaison objective et vérifiable).

Réponses du propriétaire (15 décembre 2026, après la recherche « Confidentialité et fonctions phares ») :
- Appels : relais en option (« Masquer mon adresse IP »), appel direct par défaut.
- Durées de vie : ajout de 30 jours (dès lu, 5 min, 1 h, 1 jour, 7 jours, 30 jours).
- Options ajoutées : horaires sans appels (avec exceptions), alerte d'inconnu (écran avant d'ouvrir), blocage de
  l'export et du transfert par conversation, accusés de lecture et « écrit… » réglables contact par contact.
- Ajout aux groupes : trois choix (automatique, sur demande, par mes contacts seulement).
- Fonctions phares : les 5 proposées (« C'est bien toi ? », lien d'annonce, rendez-vous sûr, plan de groupe,
  récupération par des proches) sont jugées secondaires, de confort. Demande : de grosses fonctions vraiment utiles
  (du niveau des appels audio et vidéo), expliquées en détail. Nouvelle recherche lancée.

Fonctions retenues par le propriétaire (15 décembre 2026), aucune étape de plus à l'inscription :
- Récupération par des proches : 3 proches sur 5 suffisent ; la clé de récupération personnelle marche toujours
  seule ; alerte et délai d'annulation si une récupération est lancée ; réciprocité proposée en un geste ; proposée
  quelques jours après l'inscription, jamais pendant.
- Rendez-vous sûr : heure de fin, amis à prévenir, enveloppe chiffrée (lieu, personne, photo) gardée chez les amis,
  clé gardée par notre serveur et remise seulement à l'heure sans réponse ; rappel 5 min avant (« Je vais bien »,
  « +30 min », « Besoin d'aide »), deuxième sonnerie à l'heure, alerte des amis 10 min après ; code de détresse
  (affiche « Je vais bien », alerte en silence).
- « C'est bien toi ? » : conception dans docs/recherche/C'est bien toi analyse.md. Choix du propriétaire
  (15 décembre) : 3 mots changés toutes les 2 minutes, pour tous les contacts (badge « vérifié » en plus pour
  ceux scannés en personne) ; pas d'âge du compte dans l'annuaire ; clé changée d'un contact vérifié : alerte
  qui bloque l'envoi (remplace la ligne discrète pour ces contacts seulement, les autres la gardent).
  Pris par moi, à corriger si besoin : question envoyée dès l'appui, mot de famille en conseil dans le « i »,
  mots dans la langue de celui qui les lit (même rang dans chaque liste), liste française de 2 048 mots à établir.
- Position en direct et SOS : une seule fonction (partage de position pour un temps, avec bouton SOS), pas deux.
- Réponses du propriétaire (15 décembre, suite) :
  - appels de groupe : relais dès qu'un participant n'est pas ton contact, direct sinon ; 8 personnes au plus ;
  - ordinateur : site seulement, pas d'app à installer ;
  - partage d'écran : gratuit ;
  - position en direct : une carte depuis le 22 décembre (voir plus bas), servie par notre serveur, jamais par un tiers (avant : pas de carte, une carte chargée chez un tiers révélerait l'IP et la zone suivie) ;
  - chaînes publiques : non ; statuts privés (contacts, chiffrés) gardés tant que le propriétaire ne dit pas non ;
  - conversation secrète : même compte, la conversation est seulement cachée sur l'appareil (ouverte par code
    ou Face ID) ; rien de nouveau côté serveur ;
  - badge « vérifié » : un seul (« personne connue, compte authentique ») ; comment l'obtenir : à voir plus tard.
- Salon vocal de groupe (on entre, on est en vocal ; on sort librement) : intéressant, à voir.

## Limites revues par le propriétaire (15 décembre 2026)

Principe : aucune limite là où rien n'est consommé ; on garde seulement ce qui protège le disque, la vie privée
ou les utilisateurs contre le spam.

[x] Toutes appliquées par le lot du 16 décembre (tâches 6, 8 et 12), avec les décisions du 16 au soir (plus de
plafond par jour, garde de 7 jours) :

- Demandes de contact (et QR) : 50 par jour (au lieu de 20). Tâche 8 : `TestJetonsParJour100Et150` (une demande
  coûte 3 jetons de demande sur 150).
- Recherche de pseudo (tâche 8 : `TestFenetreUnJetonPourTouteLaFrappe`, `fenetre_expiree_rouverte_sans_erreur`) :
  une recherche complète (toutes les lettres tapées pendant 2 minutes, suggestions
  comprises) compte pour 1 ; 100 par jour (au lieu de 30 recherches).
- Messages en attente pour un contact hors ligne : 16 Mo de texte par conversation gardés (photos et vocaux à
  part, par fichiers) ; jamais de message jeté en silence. Garde 30 jours d'un message non remis ; le minuteur
  de la conversation compte à partir de la lecture. Remplacé le 16 décembre au soir : garde de 7 jours
  (`TestPurge7Jours`), anti-spam de 60 messages par minute et par conversation (`TestAntiSpamParConversation`),
  budget disque de la messagerie (`TestBudgetMessagerieRefuse`, `budget_atteint_reste_pas_encore_remis`) ;
  tâches 6 et 12.
- Connexions de messagerie par adresse : 500 (au lieu de 8 : bureaux, écoles). Tâche 7 :
  `TestConnexionsAnonymes500Par64` (et 1 500 par /48).
- Retirées : accusés de lecture (un accusé déjà connu est ignoré en mémoire), création de conversation par
  seconde (déjà payée par un jeton), appels par heure, vocaux de salon par heure (disque protégé par la limite
  globale), écritures de l'annuaire par heure.
- Boîte effacée seulement si personne ne l'a ouverte depuis 13 mois (toute ouverture de l'app compte, pas
  seulement un message) ; sinon une conversation gardée ne pourrait plus reprendre. Tâche 12 (`JoursBoite` 395).
- Ajout de passkeys : 5 par jour (au lieu de 10 par heure). Tâche 12 : `TestAjoutPasskeyCinqParJour`, compté à
  l'ajout réussi.
- Échecs de connexion : limite gardée (20 par heure), avec un message clair sur la cause et un nouvel essai
  possible tout de suite sous la limite. Tâche 12 : `echec_connexion_au_dela_dit_l_heure`.
- Coffre : petit fichier chiffré (contacts, réglages, une clé par conversation), jamais de messages ni de
  fichiers ; contenu et taille à revoir ensemble. **Reporté** au plan B (décision 33 du lot du 16 décembre).

## Messagerie étape 2 : restes de la revue finale (15 décembre 2026)

À traiter avec le lot des audits du 15 décembre (docs/suivi/2026-12-15-audit-*.md) et des limites revues :
Bilan : lot de corrections du 16 décembre (plan `docs/superpowers/plans/2026-12-16-lot-corrections-messagerie.md`).

- [x] retour après `epoque_perdue` sans limite d'essais (audit bugs M2) : tâche 3, `retour_borne`,
  `boite_inconnue_trois_fois_perdue` ;
- `epoque_perdue` : c'est le dernier appareil reconnecté qui reprend, pas le dernier ouvert. **Reporté** au plan B
  (décision 33 : un seul appareil par compte aujourd'hui, risque inchangé) ;
- [x] `recu` rejeté durablement : reconnexions en boucle hors du compteur d'échecs : tâche 5,
  `recu_rejete_trois_fois_suspend_la_boite_sans_boucle` ;
- [x] refus `boite` ou `trame` : toute la boîte bloquée derrière le premier envoi : tâche 5,
  `refus_d_un_envoi_ne_bloque_pas_les_suivants` ;
- deux décisions de demandes entremêlées peuvent ramener des clés de KeyPackages élaguées (exposition pas pire
  qu'avant). **Reporté** au plan B (décision 33, risque inchangé) ;
- [x] le serveur voit le nombre de trames d'un dépôt (1 pour un message, 1 à 16 pour un Commit) : ligne écrite au §11
  de la conception (tâche 17). Bourrage des Commits de groupe (audit B2) **reporté** au plan B (décision 33) ;
- ligne à proposer au propriétaire pour docs/regles-projet.md (rapport de la tâche 11) : proposée de nouveau dans le
  rapport de la tâche 17 (base `shhdrop-compte` : réglage du verrou d'ouverture), en attente du propriétaire ;
- [x] tests du site sous Node 22 en local, Node 26 dans la CI (audit bugs M3) : tâche 1, Node 26.13.1 partout,
  `npm test` refuse une autre version (`refuse_une_autre_version`).
- [x] Découplage dans le temps (décision 21) : **retiré** (propriétaire, 16 décembre : aucun décalage) ; limite
  écrite au §11.
- Clé d'appareil partagée par le coffre (audit sécurité M1, décision 23) : **reportée** au changement de téléphone
  (§3 point 4) : l'autre membre devrait savoir quelles clés d'appareil sont révoquées, ce qu'il ne peut lire nulle
  part aujourd'hui ; une demi-mesure ne retirerait rien. Limite écrite au §11 et au §5 de la conception.
- Écrans voués au retrait au lancement (décision 31) : **reportés** Partages vide (B10, page retirée au lancement),
  Offres (B14, Plus et Pro retirés avec le paiement) et Accueil (B15 ; l'accueil a depuis été refait, tâche 18) :
  le reste des salons, en ligne aujourd'hui, est corrigé (tâche 14).
- [x] Verrou d'ouverture à la place de l'effacement après 60 min : tâche 13,
  `verrou_horloge_monotone_figee_utilise_l_heure_murale`, `reglage_absent_actif_5_min`, `TestReauthExigeUV`.
- [x] Description d'un salon absente : 204 au lieu de 404 : tâche 14, `TestDescriptionAbsente204`. Passage en
  production noté dans `docs/suivi/avant-production.md` (ancien client en cache).
- [x] Lien d'invitation d'un salon gardé chiffré dans l'onglet : tâche 14, « garde l'invitation chiffrée (jamais en
  clair), la relit après un rechargement, l'oublie » (`web/src/salon`).
- [x] Boîte de demandes relevée par curseur : tâche 11, `TestReleverCurseur`.
- [x] Trou pendant le rattrapage, acquittement borné, époque lue dans le point : tâche 4, `TestTrouPendantRattrapage`,
  `TestAcquitterAuDelaDuDernier`, `TestPointEpoqueTropGrande`.
- [x] Inscription (décision du propriétaire, 16 décembre : « le nombre de rechargements ne doit pas être limité ») : la
  préparation n'est comptée dans aucune limite ; seule reste la limite de 10 comptes par jour (et par /64, 30 par
  /48), comptée à la création. Tâche 15 : `TestInscriptionDebutSansLimite` (commit `853e5d6`).
- [x] **Corrigé (tâche 2)** : écart à la décision du 16 décembre ci-dessous, `clair_efface_a_l_echeance_1_h`,
  `des_lu_quitte_la_boite_d_envoi_a_l_accuse`.
- Fichiers de la messagerie (décision 32) : aucun transport de fichier n'existe encore ; **exigence de l'étape 5** :
  test `fichier_efface_a_la_fin_du_minuteur` (un fichier pas encore relevé est effacé du serveur à la demande de
  l'expéditeur à la fin du minuteur, et au plus tard 24 h après le dépôt).
- **À corriger avant toute mise en ligne (écart à la décision du 16 décembre)** : l'état de l'appareil garde en
  clair les messages déjà remis de l'époque courante (`recents`, pour les renvoyer après un retour de l'autre) et
  la boîte d'envoi garde le clair d'un message pas encore remis ; ces copies peuvent survivre au minuteur (par
  exemple « 5 min » gardé jusqu'au prochain renouvellement de clés). Correction : chaque copie en clair porte son
  échéance et est effacée au plus tard à la fin du minuteur, compté dès l'envoi pour l'expéditeur (il ne sait pas
  quand l'autre lit) ; « Dès lu » : effacée dès l'accusé du serveur.
- Fichiers : le serveur ne voit pas le minuteur ; un fichier pas encore relevé par tous est effacé à la demande
  de l'expéditeur à la fin du minuteur (§9 de la conception corrigé le 16 décembre).

## Décisions du propriétaire du 16 décembre 2026 (soir)

- **Messages, volume** : plus de plafond par jour (le 256 Mio par /64 et 768 Mio par /48 posé par la tâche 6 est
  retiré) ; seulement un anti-spam : **60 messages par minute et par conversation**, au-delà l'envoi attend quelques
  secondes. Le budget disque global de la messagerie (20 % de `SHH_STORAGE_MAX`) reste. [x] Fait : tâche 12
  (`TestAntiSpamParConversation`).
- **Fichiers de la messagerie** (photos, vocaux, vidéos, documents) :
  - **5 Go en attente au plus par compte, en même temps**, en un ou plusieurs fichiers (un fichier de 5 Go ou
    plusieurs qui font 5 Go en tout) ; pour en envoyer d'autres, attendre que la place se libère ;
  - à l'arrivée, le destinataire **reçoit une demande** : « Télécharger ? » ; refus → effacé du serveur ;
  - **téléchargé** → on prévient que la copie du serveur va être effacée, puis elle est effacée ;
  - **pas de réponse** → effacé **5 min** après la demande ; au pire, l'expéditeur renvoie ;
  - choix de Claude, à confirmer : « après la demande » = 5 min après que la demande s'affiche chez le destinataire ;
    s'il ne revient jamais, le fichier part à la fin du minuteur du message et **au plus 24 h** après le dépôt (le
    disque ne doit pas se remplir).
  - Remplace « 5 Go en attente par compte » gardé 30 jours (conception messagerie §9, ligne 272) : conception à
    mettre à jour (tâche 17).
- **Verrou d'ouverture** : le choix (activé, désactivé) et le délai suivent la personne sur un nouvel appareil, dans
  le coffre de profil chiffré ; désactivé, il revient désactivé (modifie la décision 26 du plan du lot ; tâche 13).
- **Coffre de profil** gardé tel qu'il est ; tous les réglages neufs y vont.
- **Pas de sauvegarde de l'historique des messages** pour le moment.
- **Offres Plus et Pro** : n'existent plus ; textes du site et conception du paiement à nettoyer.
- **Minuteur des messages** : choix ramenés à **Dès lu, 1 h, 1 jour, 7 jours** ; **5 min et 30 jours retirés** (pas
  les capacités pour 30 jours). Un message ne vit donc jamais plus de 7 jours. Conséquence proposée par Claude : la
  garde des messages non relevés sur le serveur passe de 30 à **7 jours** (au-delà, le message est échu de toute
  façon). Les codes du format restent les mêmes (1 Dès lu, 3 1 h, 4 1 j, 5 7 j) ; 2 et 6 sont refusés à l'envoi.
  [x] Fait : tâche 12 (`minuteur_2_et_6_refuses_a_l_envoi`, `TestPurge7Jours`), conception §8 (tâche 17).
- **Vidéos et documents envoyés dans une conversation** : règle à part, **effacés tout de suite une fois vus ou
  téléchargés**, du chat, du stockage chiffré du téléphone et du serveur, même si le minuteur de la conversation est
  de 7 jours. Choix de Claude, à confirmer : les **photos et les vocaux** suivent le minuteur de la conversation ;
  « vu » = ouvert une première fois dans l'app ; « téléchargé » = enregistré hors de l'app (la copie enregistrée
  par la personne n'est plus sous notre contrôle). À faire avec les fichiers de la messagerie (conception §9).
- **Photos et vocaux** : suivent le minuteur de la conversation (confirmé). **Chaque conversation a son propre
  minuteur.**
- **Modifier un message envoyé** (texte, photo, vidéo, vocal, document) : possible tant que le destinataire ne l'a
  pas vu ; **une fois vu, plus de modification**.
- **Supprimer à la main, à tout moment, avant le minuteur** : pour tout ce qui est envoyé (message, photo, vidéo,
  vocal, document), **par celui qui envoie comme par celui qui reçoit**. Une question est toujours posée :
  **« Supprimer pour moi » ou « Supprimer pour les deux »**. « Pour les deux » efface aussi chez l'autre et sur le
  serveur (s'il n'a pas encore été relevé).
- **« Supprimer pour moi »** efface aussi la copie du serveur si elle y est encore, comme sur le téléphone. Choisi par
  l'expéditeur avant que l'autre ait reçu le message, il efface donc la copie du serveur : l'autre ne le recevra
  jamais (décision du propriétaire, en connaissance de cause).
- **Vocaux** : on ne peut pas les télécharger (aucun enregistrement hors de l'app) ; ils s'écoutent dans l'app et
  suivent le minuteur de la conversation.
- **Pas de décalage dans le temps** des requêtes (création de conversation, premier envoi) : risque de retards et de
  bugs, option que personne ne demande. La limite est écrite au §11 de la conception (le serveur pourrait rapprocher
  par l'heure une session et une conversation).
- **Récolte des pseudos** : pas un risque (aucun mot de passe à trouver) ; 60 suggestions par recherche.
- **Lien d'invitation d'un salon** : gardé chiffré dans l'onglet (plus jamais lisible sur le disque).
- **Fichiers** : effacés au plus tard 24 h après le dépôt si le destinataire ne revient jamais (confirmé).
- **Page d'accueil** : pas d'avocat ; **aucune comparaison ni concurrent affiché** (même sans nom) : la page fait
  ressortir ce que Shhgone fait que les autres ne font pas, ou pas aussi bien. Publiée **avant** la sortie des apps,
  pour le référencement ; on y travaille en attendant. Aucun e-mail demandé, personne n'est prévenu (publicité à la
  sortie).
- **Audit indépendant** : fait par Claude une fois toute l'app finie, en une ou plusieurs passes complètes.
- **Tickets TLS** (reprise de session de Caddy) : gardés ; la limite est écrite au §11 (règle « juste milieu »).
- **Suppression du compte** : supprimé du serveur **tout de suite, sans retour en arrière**. Si une copie de secours
  plus ancienne doit être remise après une panne, **un script fait le ménage avant la remise en ligne** : tout compte
  supprimé depuis la date de la copie est effacé de la copie restaurée. La liste des comptes supprimés (empreintes
  seulement, jamais de pseudo en clair) doit survivre à la panne : elle part avec chaque suppression vers le stockage
  des sauvegardes, en écriture seule, et vit 30 jours comme les copies. L'écran dit : « Supprimé tout de suite, sans
  retour possible. » (au lieu de « copies de sauvegarde, jusqu'à 7 jours »).

## Décisions du propriétaire du 17 décembre 2026 : déverrouillage sur téléphone et code de détresse

Pour les apps iOS et Android seulement (le site ne le fait pas : un code à 4 chiffres y serait essayé hors ligne
10 000 fois ; dans les apps, la puce de sécurité du téléphone borne les essais).

- **Choix exclusif** : Face ID ou empreinte (selon le téléphone), **ou** un code à 4 chiffres, jamais les deux.
  Sur le site (ordinateur), rien ne change : la passkey ouvre les Discussions.
- **Deux codes** : le premier ouvre normalement. Le second (code de détresse) est proposé d'abord comme l'inverse du
  premier, ou choisi librement ; un code qui se lit pareil dans les deux sens (1221, 1111) oblige à en choisir un autre.
  Taper le second ouvre l'app et efface sur le téléphone conversations, appels, fichiers et partages ; **contacts et
  réglages sont gardés** (l'app paraît normale, sans reconnexion). Les messages en attente sur le serveur pour cet
  appareil sont effacés aussi.
- **3 codes faux** : même effacement, **réglable** (activé ou non), à cause des déclenchements involontaires (enfant,
  poche).
- **Délai avant de redemander** : désactivé (jamais demandé), 30 min, 1 h, ou un nombre de minutes choisi de 1 à 59.
- **Suppression du compte à distance** depuis le site : toujours possible.
- **Présentation** (risque juridique) : protection contre un voleur, un proche violent ou un racket ; jamais contre une
  autorité (art. 434-15-2 et 434-4 du Code pénal). On ne promet pas que l'effacement passe inaperçu : le compte existe
  toujours et quelqu'un qui connaît Shhgone sait que ce code existe.
- Le code de détresse prend le même temps et la même animation que le bon code.
- **Compléments du 17 décembre** :
  - Le « i » du réglage rappelle le geste d'urgence du téléphone (iPhone : 5 appuis sur le bouton latéral ; Android :
    « Verrouillage ») qui coupe Face ID ou l'empreinte et rend le code obligatoire.
  - **Effacement à distance** : se connecter sur le site ferme la session du téléphone (un seul appareil par compte) ;
    à sa prochaine connexion, le téléphone efface ses conversations, appels et fichiers. Le compte reste.
  - **Tout est effacé** (pas de variante « cacher seulement les conversations secrètes ») : le plus simple et le plus
    logique, sans détails à expliquer publiquement.
  - **L'effacement quitte les groupes et les conversations** : les autres voient que la personne est partie, ce qui
    alerte ses amis qu'il s'est passé quelque chose. Hors ligne, le départ est envoyé à la prochaine connexion.
- **Alerte de sécurité (17 décembre)** : envoyée par le téléphone (le serveur ne voit qu'un message chiffré ordinaire),
  affichée à part (bandeau, ni message de la personne ni message du serveur), avec la date et l'heure, **sans
  localisation**. Un seul texte neutre pour les trois causes (code de détresse, 3 codes faux, effacement à distance).
  En mode avion : effacement immédiat ; l'alerte part **en premier dès le retour du réseau**, l'app ne permet rien
  d'autre avant. Pas de signal périodique au serveur. Limite : connexion forcée sur un autre appareil par la passkey
  (l'alerte du premier téléphone ne part pas). L'effacement à distance depuis le site : envoi de l'alerte à concevoir.

## Décisions du propriétaire du 19 décembre 2026 : appels

1. **Jamais de verrou d'ouverture pendant un appel** : l'app est utilisée (fait, c49a3b4). Seul le verrouillage du
   téléphone par son bouton s'applique ; l'appel doit alors s'afficher sur l'écran verrouillé comme un appel normal.
2. **Écran d'appel** : Raccrocher ; Micro (couper, réactiver) ; Caméra (allumée, l'appel audio devient vidéo ;
   éteinte, l'écran repasse en appel audio) ; Haut-parleur (haut-parleur du téléphone pour les mains libres, ou
   écouteur du haut, à l'oreille, pour que les gens autour n'entendent pas) ; Ajouter à l'appel (un contact de plus,
   appel à 3 et plus).
   - Site : Raccrocher, Micro, Caméra, Ajouter existent ; « Sortie du son » existe seulement là où le navigateur
     sait choisir (ordinateur, Android). **Limite** : Safari sur iPhone ne laisse pas choisir haut-parleur ou
     écouteur, ni afficher l'appel sur l'écran verrouillé.
   - Apps iOS et Android : haut-parleur et écouteur, et l'appel sur l'écran verrouillé, par les services d'appel du
     système (CallKit sur iOS, ConnectionService sur Android). À prévoir dans la conception des appels de la
     messagerie et des apps.

## Reprise de Privixa (20 décembre 2026)

Le dépôt `Skoow/privixa` a été relu en entier avant sa suppression ; ce qui a de la valeur est gardé dans
`docs/recherche/privixa/` (README : 10 points par priorité, fichiers copiés pour référence). À faire en premier :
`/.well-known/security.txt` (servi depuis le 20 décembre ; reste la page de politique de divulgation, champ Policy), écrire le plan de continuité, ajouter un
scan de secrets à la CI, prévoir la version minimale des apps dans l'API avant la première app.

Points sur Shhgone lui-même trouvés en relisant Privixa (20 décembre ; détail dans `docs/recherche/privixa/README.md`) :
1. ~~**Même `IK` sous deux pseudos**~~ **fait le 20 décembre** : la demande scellée est liée à la boîte visée
   (AAD HPKE), une demande recopiée dans la boîte d'un autre compte ne s'ouvre plus (conception de la messagerie
   §6, vecteurs `demande-v1.json` regénérés, cas `autre_boite`). `ik` unique écarté : un compte qui efface son
   entrée verrait son `ik` pris par un autre et ne pourrait plus se republier. Reste vrai : M peut afficher sous
   son pseudo la clé de A ; les demandes qu'il reçoit ainsi ne lui servent à rien (il ne peut pas les ouvrir).
2. ~~**Pseudo libéré gardé 30 jours**~~ **fait le 20 décembre** (`comptes.db` schéma 13, `pseudos_liberes` ;
   changement de pseudo, suppression et purge des inactifs ; au jour près : 30 à 31 jours).
3. ~~**Reconnexion de la messagerie**~~ **fait le 20 décembre** (`web/src/messagerie/transport.ts`) : aléa,
   `online`, page revenue après 30 s ; connexion morte au premier plan : limite écrite (conception §7).
4. ~~**Pseudos qui imitent l'interface**~~ **fait le 20 décembre** (`interdits.txt`, serveur seul) à réserver : supprimé, inconnu, anonyme, tous, personne, deleted, unknown,
   anonymous, null, undefined, everyone, all, self, bot, legal, privacy, dmca, operator.
5. ~~**KeyPackage déjà distribué**~~ **fait le 20 décembre** (`comptes.db` schéma 14, `kp_pris`) : écarté sans
   erreur s'il est reposé ; empreinte gardée tant que le lot reposé le contient (pas 7 jours : un lot reposé après
   7 jours l'aurait redonné), oubliée au premier lot neuf.
6. ~~**Heures d'un autre membre**~~ **fait le 20 décembre** (`web/src/salon/conversation.ts`) : bornées de −7 jours
   à +5 min à l'affichage (salon ; la messagerie n'affiche pas encore d'heure d'un autre appareil).
7. ~~**Actions sensibles après la clé de récupération**~~ **fait le 20 décembre** : appareil connu (D42-119, qui
   remplace D42-118). ~~Membre retiré d'un groupe, plafond des demandes~~ **décidé le 20 décembre** : aucun plafond ;
   « Tout accepter », ou accepter / refuser une par une ; la demande d'un ancien membre dit « Retiré du groupe le … »,
   « Refuser et bloquer » possible (conception de la messagerie §8 bis). ~~Message d'une sorte inconnue~~ **fait le 20 décembre** : texte de secours `"x"` affiché comme un texte par une ancienne
   version (conception du salon v3) ; ~~groupe dont le dernier administrateur part~~ **décidé le 20 décembre** : le membre le
   plus ancien devient administrateur (conception de la messagerie §8 bis).

## Décision du propriétaire du 20 décembre 2026 : notifications

- Site : pas de Web Push, pas de notification du navigateur (« tout ce qui compte, ce sont les apps ») ; la demande
  d'un nouvel appareil se voit app ouverte (relue toutes les 20 s) ou au retour dans l'app.
- Apps natives (à construire) : notification vide à texte fixe « Un nouvel appareil demande à entrer dans votre
  compte. » sur l'appareil connu ; iOS par le service d'Apple (seul moyen) ; Android : par Google (décision du
  propriétaire, 20 décembre 2026). Étude : `docs/conception/revues/2026-12-20-etude-web-push.md`.

## Décisions du propriétaire du 22 décembre 2026

- **Recommandations acceptées** : écrans de la messagerie en maquettes, validées avant tout code ; clé des demandes de
  contact changée régulièrement (certifiée par `IK`) ; une clé d'appareil par téléphone, l'ancienne révoquée (audit
  M1) ; outils de groupe au lancement : réactions multiples, brouillons, vocal après un appel manqué (étiquettes,
  bienvenue, événements, historique aux nouveaux : plus tard) ; fichiers : effacement 5 min après l'affichage de la
  demande gardé, photos et vocaux suivent le minuteur ; Paddle et Lemon Squeezy comparés avant l'étape du paiement.
- **Limites élargies** : D42-120 (fait). Restent à trancher : volume gratuit par adresse IPv4 (4 Gio), octets de
  messagerie (256 Mio), attente d'un nouvel appareil avec la clé de récupération (48 à 72 h), « Refuser » par erreur,
  plafonds de comptes du serveur.
- **Charte graphique : Lagon** (maquette `docs/conception/maquettes/lagon/`) ; clair par défaut, nuit au choix ; site,
  app iOS et app Android identiques.
  - Écran d'ouverture et page d'accueil : la signature de Shhgone, jamais changée par un thème.
  - Thèmes au choix, pour l'app et pour chaque discussion (sérieuse ou non, pour tous les goûts) ; seuls les couleurs
    et le fond changent.
  - Précisions du 22 décembre, après la première maquette :
    - temps restant : le trait est le bord du bas de la bulle et se resserre de gauche et de droite vers le centre
      (choix du 12 décembre, déjà dans le site) ; il change de couleur sous 40 % puis sous 15 % ;
    - réactions toujours du côté du centre : à gauche de mes messages, à droite des messages reçus ; l'heure est du
      côté opposé ; une réaction par personne, la mienne ne remplace jamais celle de l'autre ;
    - coches lues, fond des réactions, trait et compteurs ont une couleur à eux (iris ; prune en Océan, Lavande et
      Braise), jamais celle de la bulle ;
    - QR code dans « Mon profil », ouvert depuis Contacts et Réglages, plus dans la page Contacts ;
    - ouverture : le nom de l'app se défait en points et devient le S. Sans verrou, l'app s'ouvre juste après.
    - deuxième retour (« un peu cheap », « ressemble trop aux autres », logo à retravailler) : charte « la soie », un
      ruban unique pour l'ouverture, les en-têtes, les fonds, les appels, les vocaux et l'effacement ; nouveau S, à
      valider avant de remplacer le logo actuel du site et des icônes ; demandes de contact sur une seule ligne.
    - troisième retour (22 décembre) : verre à la manière d'Apple ; message effacé qui monte en fragments (remplace
      l'effacement en fils) ; trait qui ne se recharge jamais ; heure et coches cerclées, toujours en bas à droite ;
      réaction sur le bord du haut, pour ne pas gêner le trait ; vitesse d'un vocal à côté de la lecture, seulement
      une fois lancé ; ouverture d'une discussion sans photo qui se déplace ; Accepter à gauche, Refuser à droite ;
      sous le nom : « En ligne », « Vu il y a 14 min », « Vu hier à 22:10 », ou « Hors ligne » (app retirée comprise).
      Proposé, à confirmer : « Hors ligne » après 7 jours sans connexion (une app retirée ne prévient personne).
    - quatrième retour (22 décembre) : réactions toujours en bas, sous la bulle, sans toucher le trait (remplace
      « bord du haut ») ; trait figé pendant l'effacement ; durée d'effacement et options dans la fiche ouverte par la
      photo en haut, plus dans le « + » ; sondage dans les groupes seulement ; « Appareil » retiré du « + ».
      Proposé : « Contact » n'envoie qu'un contact Shhgone (nom de compte), jamais le carnet du téléphone ; le
      minuteur d'un vocal reçu part à l'écoute, pas à l'ouverture de la discussion (à confirmer).
    - cinquième retour (22 décembre) : un contact reçu dans une discussion a un bouton « Ajouter », avec quelques mots
      pour se faire reconnaître (200 caractères, aussi depuis la recherche ; lus dans la demande) ; minuteur d'un vocal
      à l'écoute : confirmé ; nom de celui qui parle dans un groupe : confirmé. À reporter dans le format de la demande
      (`demande-v1`) au moment du code : le champ n'existe pas encore.
    - étape 2 dessinée le 22 décembre (`ecrans.js`), à valider. Proposé : position reçue en distance et direction, sans
      carte ; « Répondre à l'appel » à gauche, comme Accepter. À trancher : délai du verrou des apps (16 décembre :
      immédiat à 1 h ; 17 décembre : jamais, 30 min, 1 h ou 1 à 59 min) ; où choisir « Message protégé ».
    - sixième retour (22 décembre), décisions du propriétaire :
      - logo ruban, écriture du nom, animation et teinte de l'ouverture refusés : « pas professionnel ». Quatre
        logos proposés (`maquettes/lagon/logos/`), choix attendu ;
      - réaction soudée au côté de la bulle (remplace « sous la bulle ») ; halos d'appel tous sur le même rythme ;
      - photo reçue : on peut l'enregistrer, sauf une photo à voir une seule fois ;
      - l'app dit « tu » ;
      - verrou : 5 min, 15 min, 30 min, 1 h, ou une durée choisie (1 à 59 min) ; remplace les listes des 16 et
        17 décembre. « Tout de suite » n'est plus proposé ;
      - message protégé : appui long sur le bouton d'envoi, puis Face ID ou mot de passe. Troisième coche, verte,
        quand il a été ouvert ; deux coches de couleur = bulle vue, pas ouverte. Proposé : le minuteur part à
        l'ouverture. À prévoir dans le format au moment du code : un accusé « ouvert », distinct de « vu » ;
      - répondeur : appel sans réponse, on enregistre depuis l'écran d'appel ; carte à part dans la discussion et
        ligne dans Appels. Même chiffrement et même durée de vie qu'un vocal.
    - septième retour (22 décembre), décisions du propriétaire :
      - message protégé : un seul contenu par message (texte, photo, vidéo, vocal ou document) ; après Face ID ou mot
        de passe, le contenu apparaît par une animation dans la même bulle, qui change de couleur ;
      - réaction à l'intérieur de la bulle, sur le côté (remplace la languette soudée au bord) ;
      - « En ligne » en vert ;
      - la teinte vert foncé (Lagon) est refusée : cinq couleurs proposées, choix à faire ensemble.
      - logo : « le S » (proposition 2), sur bleu nuit ; ouverture : le nom entier d'abord, qui s'efface comme un
        message, remplacé par le logo, puis la demande de déverrouillage. Reste à remplacer le logo du site
        (`web/src/ui/Logo.svelte`) au moment du code.
    - huitième retour (22 décembre), dans la maquette :
      - anneau de temps autour de l'image (ancienne décision : conception du 14 novembre, §21.15.1) : repris pour les
        groupes à durée de vie. L'autre anneau décidé, une minute autour du bouton « Enregistrer » d'une photo déjà vue
        (14 décembre), reste à dessiner ;
      - groupe où seuls les administrateurs écrivent (« Qui peut écrire »), les autres lisent, réagissent et votent ;
      - durée du groupe : toujours, 1, 3, 7 ou 30 jours ; à la fin il s'efface chez tous. À faire au moment du code : la
        fin est dans l'état chiffré du groupe, chaque téléphone efface à l'heure, le serveur retire ses messages en
        attente ; seul un administrateur la change et tous le voient ;
      - un administrateur supprime le message d'un membre ; tous voient « Un administrateur a supprimé un message de … » ;
      - envoi sensible : IBAN, carte, mot de passe ou code repérés sur le téléphone ; « On dirait un code », « Protéger » ;
        l'envoi normal reste possible, rien ne bloque ;
      - « Effacé chez Lina » : après une suppression pour les deux, une ligne à la place du message (« Effacement chez
        Lina », puis « Effacé chez Lina » en vert, qui se referme ; « Sera effacé quand Noé aura du réseau » sinon ;
        « Effacé chez 2 sur 3 » dans un groupe). Rien dans la discussion pour l'effacement par le minuteur : l'état est
        dans la fiche de la personne. Format : accusé d'effacement chiffré à ajouter. Limite écrite dans l'app : photo de
        l'écran ou app trafiquée ;
      - photo : flouter au doigt, dessiner, recadrer, annuler, sur le téléphone seulement (visages trouvés tout seuls :
        plus tard, avec le détecteur du système) ; sondage avec fin et résultats cachés ; « @Tous » réservé aux administrateurs.
    - neuvième retour (22 décembre) :
      - réactions : elles gâchaient les images et les bulles. Elles entrent dans la pastille de l'heure ; la bulle et
        l'image ne changent plus. L'arrondi du côté est retiré. Confirmé par le propriétaire ;
      - « Sans son » sort de l'appui long : une barre « Envoyer sans son » apparaît seulement tard le soir (22 h à 7 h),
        l'heure est celle du téléphone, l'envoi normal reste possible ;
      - mot de passe d'un message protégé : la personne sait toujours comment l'ouvrir. « Une question » : elle la voit et
        sa réponse ouvre le message ; « De vive voix » : elle lit « Demande le mot de passe » avec un bouton d'appel, et
        l'expéditeur a « Appeler ». Au moment du code : la question voyage dans le message chiffré ; réponse sans
        majuscules, accents ni espaces de trop ; clé dérivée par Argon2id. Risque moyen : une réponse facile se devine si
        quelqu'un tient le téléphone ; correction proposée : 5 essais, puis le message s'efface (à décider).
    - dixième retour (22 décembre) :
      - réaction dans la pastille de l'heure : confirmée, sur son propre fond, plus visible de jour comme de nuit ;
      - message protégé (onzième retour, 22 décembre ; la bulle dorée est rejetée) : ton violet clair,
        cadenas à plat de l'app. Le contenu prend la place des mots « Message protégé », dans la même bulle et du même
        côté ; la bulle glisse vers le bleu. Lu, il s'efface : un texte après 30 s, ou tout de suite si l'on change de
        discussion, ferme l'app ou passe à une autre app ; un vocal à la fin de l'écoute, une photo ou une vidéo en quittant le plein écran. Chez l'expéditeur :
        troisième coche verte, puis l'effacement ;
      - photo et vidéo à voir une seule fois : plein écran, effacées en le quittant. Captures : bloquées sur Android
        (`FLAG_SECURE`, aussi pour un message protégé ouvert) ; sur iPhone, Apple ne permet pas de les bloquer
        officiellement : image voilée pendant un enregistrement d'écran, et « Awa a fait une capture de ta photo » dans la
        discussion. Limite à dire : un autre téléphone peut toujours filmer l'écran ;
      - la question comme mot de passe : retenue. La liste des discussions dit « Message protégé », jamais le contenu.
      - ajout aux groupes (remplace les trois choix « automatique, sur demande, mes contacts ») : « Qui peut m'ajouter »
        (mes contacts, par défaut : eux seuls peuvent proposer un groupe ; ou tout le monde) et « Me demander avant »
        (activé par défaut ; coupé, l'ajout par un contact est automatique ; quelqu'un d'autre demande toujours). La
        proposition arrive dans « Demandes » ;
      - réglages rangés par sections titrées, dans tous les écrans ; « En ligne » et « écrit… » sous « Présence, dans les deux sens »,
        avec la règle écrite dessous : si tu caches les tiens, tu ne vois plus ceux des autres.
      - petit son d'envoi et de réception quand les deux sont dans la discussion : trois au choix (navette, comète,
        satellite) ou aucun, dans Notifications ; calculés par le téléphone, aucun fichier. Jamais en silencieux, en
        sourdine, pendant « Ne pas déranger » ni pour un envoi sans son. Au moment du code : iPhone, session audio
        « ambient » ; Android, mode de sonnerie lu avant de jouer. « Les deux » se déduit de « En ligne », rien de plus
        n'est envoyé : qui a coupé « En ligne » n'a pas ces sons. À vérifier sur de vrais téléphones ;
    - douzième retour (22 décembre) :
      - demandes : « De tes contacts » et « Tu ne les connais pas » ; toucher la ligne ouvre un petit carré : photo, nom,
        message entier, ou les membres du groupe et qui le propose ; accepter, refuser, bloquer depuis le carré ;
      - ouverture : le nom qui part en fragments ne plaît pas. Trois versions à comparer (`maquettes/lagon/ouvertures/`).
        Proposé, dans la maquette : le logo seul chaque jour (là dès la première image, le point s'ouvre sur l'app), le
        logo qui se déplie en nom la première fois seulement. À confirmer par le propriétaire.
      - effacement : plus de texte « Effacé chez … ». Le message s'efface sur lui-même, sans rien
        couvrir autour : le trait remonte (dix versions à comparer dans `maquettes/lagon/effacements/`). Cela veut dire
        « effacé chez vous deux », pour ses messages comme pour les miens. En attendant l'autre téléphone, le message reste pâle, avec un sablier. « Supprimer
        pour moi » : il se replie, sans le trait ;
      - titre et liste sur le même fond : plus de bandeau sombre ni de coupure, sur toutes les pages ;
      - réaction : la vague qui entre dans la bulle, sur le côté (image choisie par le propriétaire ; remplace la pastille de
        l'heure). Le texte se décale pour lui laisser la place ; sur une photo, elle couvre un petit bout du bord ;
      - petits mots (« Lien copié »…) : à la place du titre ou du nom, plus par-dessus l'écran ; le carré d'une demande sort
        de la ligne touchée ;
      - ouverture : les trois premières sont rejetées. Dix autres, du nom vers le logo ; le logo se pose ensuite devant
        « Discussions », sa place dans l'app. À choisir (`maquettes/lagon/ouvertures/`) ;
    - étude des concurrents (22 décembre) : `docs/recherche/Concurrents, ce qui nous manque.md`. Sources lues en
      extraits de recherche seulement. Contradictions relevées dans nos décisions, à trancher :
      - ordinateur « par le site seulement », alors que s'y connecter ferme la session du téléphone et efface ses
        conversations, et que le site est aussi dit « sans discussion » (gravité haute) ;
      - « message à ouvrir plus tard », alors qu'aucun message ne vit plus de 7 jours (gravité haute) ;
      - « réactions multiples » et « une réaction par personne » : proposé, garder une par personne ;
      - transférer un message : nulle part permis ni refusé ; appels à 6 dans le code, 8 dans la décision.
    - relevé complet des écarts maquette / décisions fait le 22 décembre : corrigés pour la conversation, les
      demandes, le menu et les vocaux ; reste avec les écrans de l'étape 2 : groupes, options de confidentialité,
      fichiers (« Télécharger ? », visionneuse), appel entrant, réduit et manqué, messages système, brouillons,
      sourdine, code de détresse. À trancher : « Enregistrer » une photo (14 et 16 décembre diffèrent) ; « tu » ou
      « vous » dans l'app (la maquette dit « tu », le site « vous »).
  - Deux noms : conception de la messagerie §6. À coder avec l'écran du profil.
  - Bouton « + » fixe en bas à droite, au-dessus des onglets ; temps restant d'un message : un trait en bas, sur sa
    longueur (pas de rond) ; réactions intégrées au bord du message ; pas de bouton « Inviter » dans « Nouveau ».
  - Avatars, plus tard : une seule famille au même style (mêmes traits, mêmes teintes de peau), panel large, couleurs
    au choix, avatar à composer soi-même ; animaux et paysages dans le même univers. Pas d'émoticônes.
- **Corrections** : la session corrige directement ce qu'elle trouve, sans changer ce qui a été décidé ensemble.
- **Écrans** : bouton « + » en bas de la liste des discussions ; appel vocal à gauche de l'appel vidéo ; coches
  envoyé, reçu, lu ; onde qui suit la voix dans les vocaux ; logo au centre du QR code ; fonds de discussion ; pas de
  minuteur sous le pseudo.
- **« En ligne à… » sous le pseudo** : oui (remplace la décision du 14 décembre). Activable et désactivable ; qui le
  coupe ne voit plus celui des autres. Heure envoyée chiffrée aux contacts acceptés seulement, jamais lisible par le
  serveur. Conception de la messagerie §7 à mettre à jour avec l'écran.

### Décisions du propriétaire, 22 décembre 2026 (ouverture, logo, effacement)

- Animations sans couleur (blanc et argent) et de gauche à droite.
- Ouverture : « Projecteur », « Chiffré », « Silence », « Verre » et « Éclipse » refusées. Retenue pour être retravaillée : le nom part en fumée et devient le S (`ouvertures/`), sur un papier peint d'éléments de sécurité dans l'esprit du pied de page du site et des fonds de WhatsApp ou Telegram ; version finale à valider.
- Fonds dessinés (demande du propriétaire, à valider) : 81 dessins (`maquettes/lagon/dessins.js`), 16 communs sur le secret, puis 8 environ par couleur : fleurs et animaux pour Orchidée, Pétale et Lavande ; sombre pour Encre et Ardoise (crâne, corbeau, loup, toile, poignard) ; mystère pour Mûre ; espace pour Minuit ; mer, bois, instruments, voyage et feu pour les autres. À l'ouverture, le souffle ferme ce qui est ouvert (cadenas, lettre, appareil photo…). Derrière les conversations seulement ; réglage « Dessins en fond ». Pour l'app : un masque par thème, calculé une fois (≈ 45 ms, 300 Ko, sur ordinateur), aucun téléchargement en plus.
- Réaction : la vague est plus petite que la bulle (48 points au plus, 74 % de sa hauteur sur une bulle courte).
- Pas de logo dans les conversations ni en haut des pages. Rond au centre de la barre du bas essayé et refusé. Le logo reste à l'ouverture, au verrou, à la création de compte, dans le QR code et en bas des Réglages.
- Contacts : un seul champ « Rechercher ou ajouter » (mes contacts, puis les noms de compte dès 3 lettres) ; plus de bouton + sur cet écran. Les résultats sont collés au champ, dans le même bloc ; « encore 2 lettres » s'écrit dans le champ, à droite.
- Un message effacé disparaît sur lui-même, de gauche à droite.

Maquette de l'app, 22 décembre 2026 (à valider par le propriétaire) :
- Écrans ajoutés : viseur photo et vidéo, ajout d'une personne pendant un appel (cases, « Sonne… »), recherche dans
  les discussions et les messages (sur l'appareil seulement), signalement (messages choisis un par un, sans motif ni blocage : bloquer est sur la fiche),
  « C'est bien toi ? » (question, puis 3 mots cachés jusqu'à les avoir entendus), rendez-vous sûr.
- Nom de l'app redessiné, dans le même trait que le S ; marge égale autour de la cloche.
- Limite à respecter au codage : la recherche ne lit ni les messages protégés, ni les photos, ni les vocaux, ni les
  discussions verrouillées ou cachées.
- Décisions du propriétaire, 23 décembre 2026 (remplacent les précédentes sur ces points) :
  - minuteur : plus de trait en bas de la bulle ; le contour de l'heure, fin, se retire peu à peu ; il part de la
    couleur de l'heure et va vers le rouge ;
  - l'heure et les coches sont toujours sur leur propre ligne, sous le message ; coches vues : bleues ;
  - plus de violet ni de rose dans l'app : bleu franc (« Minuit »), une seule couleur par thème ; message protégé bleu
    soutenu fermé, bleu ciel ouvert (à valider) ;
  - « Mes couleurs » (Réglages, Thème) : bulles envoyées, bulles reçues, boutons et coches, en couleurs prêtes ou
    libres ; le texte passe seul en clair ou en foncé. À trancher : la liste du 14 décembre rangeait les thèmes dans
    l'abonnement ;
  - coches à droite, sous l'heure, dans la liste des discussions ;
  - messages système : gris, trois petits traits de chaque côté ; en arrivant dans une conversation, une petite bulle
    « 2 messages non lus » au-dessus du premier message pas encore vu ;
  - page d'accueil : maquette `accueil.html`, à valider. Ce qu'elle montre et qui n'existe pas encore dans le produit
    (messagerie à deux, thèmes) doit exister avant sa mise en ligne. Demandé : dire sans numéro ni e-mail, que tout ce
    qui passe est chiffré, ce que le serveur et le téléphone gardent, et les fonctions en plus. Formulé d'après le code :
    un message chiffré reste sur le serveur jusqu'à sa réception, 7 jours au plus ; sur le téléphone il est chiffré,
    pas absent. À faire dans les apps pour que ce soit vrai : exclure les messages des sauvegardes du téléphone.
  - premier lancement (`bienvenue.js`, à valider) : la version à bulles et dessins est refusée ; à la place, quatre
    phrases en grand dont la fumée écrit la suivante, « Créer un compte » et « Se connecter » ;
  - déverrouillage : la photo de la personne et son pseudo dessous. À prévoir au code : la photo et le pseudo doivent
    être lisibles avant l'ouverture du coffre (gardés sur l'appareil, chiffrés par la clé locale non extractible), et un
    réglage pour les cacher, car quiconque tient le téléphone les voit ;
- Décisions du propriétaire, 22 décembre 2026 :
  - photo et vidéo toujours en qualité d'origine, aucune retouche dans l'app (remplace la retouche prévue ; changé par D42-268 pour les prises faites dans l'app) ; les données
    cachées du fichier (lieu, appareil) restent retirées ;
  - discussions : glisser de droite à gauche supprime, de gauche à droite archive ; appui long : silence, quitter, verrouiller (Face ID, code
    ou les deux, au choix dans les réglages), cacher. Une discussion cachée revient en tapant son code dans la recherche,
    puis Entrée ; ses appels sont silencieux, sans notification et absents de l'historique. Ajout proposé : elle
    disparaît aussi des Contacts ;
  - messages choisis : transférer, supprimer, signaler ; un message protégé ou unique ne se transfère pas ;
  - appels : une lueur autour de chacun, plus forte pour qui parle ; « Sonne… » ou « Ne sonne pas » ;
  - vocal : tenir et relâcher envoie ; on peut aussi garder les mains libres, puis toucher pour envoyer. Proposition à
    valider : la bulle se forme dans la discussion pendant qu'on parle ; lever le pouce laisse les mains libres, glisser
    sur la barre choisit « Une seule écoute » ou « Annuler » ;
  - vue unique : la même bulle pour photo, vidéo et vocal, avec son petit logo ; la toucher ouvre le contenu ;
  - règles du vocal unique : « Une seule écoute » est un choix montré par un « 1 » dans la bulle, jamais un envoi ;
    relâcher ou la flèche envoie. À l'écoute : ni pause ni retour ; effacé chez les deux à la fin, si un autre vocal
    démarre, si on quitte la discussion ou l'app. Jamais transférable. À coder : marquer « écouté » seulement une fois
    le fichier entier arrivé, sinon une coupure réseau le perdrait. Limite à dire : un autre appareil peut enregistrer ;
  - appareil photo et micro séparés de la barre de message ;
  - rendez-vous sûr dans la discussion : la personne est prévenue tout de suite et confirme qu'elle veille ;
  - position en direct : activée ou coupée sur la fiche de la personne ; chacun décide pour soi ; quand la
    personne partage la sienne, sa photo est cerclée et la carte est dans sa fiche. À coder : positions chiffrées de bout en bout ; fond de carte (OpenStreetMap) servi par notre serveur en
    grandes zones, sinon il verrait le quartier demandé ; rappel visible tant que le partage dure (risque de
    surveillance par un proche) ; liste de qui voit ma position dans Confidentialité.
- Fonctions nouvelles (réponses du propriétaire, 23 décembre) : « Mes papiers » refusé. Famille : sans groupe,
  depuis Contacts (`famille.js`), à valider sur la maquette. Chaque proche accepte d'entrer, décide de ce qu'il
  montre et voit qui partage ; arrivée reconnue par le téléphone, sans partager le trajet ; gros bouton d'appel à
  l'aide à tenir appuyé. Limite : sur iPhone, sonner en silencieux demande une autorisation d'Apple.
- Ouverture (23 décembre) : le nom s'écrit d'un geste (`plume.js`), en haut au-dessus de la photo si le compte
  existe, au milieu de l'écran sinon. Avec un compte, le nom entier reste, dans un cadre de verre
  (demande du propriétaire ; cadre autour du S seul refusé). Messages système sur une bulle claire, avec une petite icône.
