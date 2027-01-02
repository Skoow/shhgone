# Messagerie Shhgone : décisions du 22 au 24 décembre 2026

Statut : **décisions du propriétaire, prises sur la maquette** (`docs/conception/maquettes/lagon`, journal dans son
`journal.md`). **Rien de ce document n'est encore codé** dans le produit, sauf la logique et le format du §3 bis
(moteur Rust, sans écran) ; aucun écran n'a été vérifié sur ordinateur.
Il complète `2026-12-14-messagerie-design.md` (noté « MSG ») et prime sur lui en cas d'écart ; les écarts sont listés au §14
et seront reportés section par section au moment de coder. Les points encore ouverts sont au §13.

Numéros : D42-123 à D42-217.

## 1. Aspect

- **D42-123, tout à plat.** Ni relief, ni ombre, ni reflet, ni dégradé sur les boutons et les icônes. Un contour fin est permis.
- **D42-124, boutons.** Toujours un contour, y compris pour un bouton fait d'une seule icône. Bouton avec un mot : coins
  doux (16), fond bleu ciel léger qui laisse voir derrière, mot blanc sur thème sombre. Bouton rond à icône : même teinte et
  même contour partout (micro, « + », nouvel appel, envoyer, lecture d'un vocal), fond opaque. Secondaire : contour gris clair.
  Supprimer, raccrocher, refuser : contour rouge clair. « Ajouter » : bouton clair au contour net. Appel et vidéo d'une
  conversation : une seule capsule avec un trait au milieu, comme celle du nom.
- **D42-162, valider à gauche, refuser à droite** (décision du propriétaire, 26 décembre). Partout où l'app demande un choix :
  « Valider », « Accepter », « Confirmer », « OK » à gauche ; « Refuser », « Annuler », « Fermer » à droite. But : ne pas accepter par
  erreur. Boutons l'un sous l'autre : l'action en haut. Hors de notre main : les fenêtres du système (autorisations, Face ID, appel
  entrant sur iPhone) gardent l'ordre d'Apple et de Google. La barre où l'on écrit garde l'envoi à droite : ce n'est pas un choix.
- **D42-163, messages système** (décision du propriétaire, 26 décembre). Ce qui arrive à une personne ou à un groupe s'écrit **dans la
  conversation** et y reste, jamais dans une annonce qui disparaît : changement de téléphone, compte récupéré, vérification perdue ou
  retrouvée, capture, arrivées et départs, appel manqué ou quitté. Ordinaire : une ligne avec une icône ronde. Important : une carte
  avec la photo de la personne, ce qui s'est passé, quoi faire et « Vérifier » (un seul bouton dans le fil, celui de la dernière carte).
  L'annonce en haut ne sert plus qu'à confirmer mon propre geste (« Lien copié »). Proposé : ces lignes s'effacent après 7 jours, comme
  tout message ; la marque « plus vérifiée » à côté du nom reste jusqu'à une nouvelle vérification.
- **D42-125, annonces.** Une phrase s'affiche en haut au milieu, toujours au même endroit, à la largeur de son texte. Une
  action d'un mot ne produit pas d'annonce : le bouton touché répond lui-même (« Copié » avec une coche à la place de
  « Copier » ; coche dans « Débloquer », puis la ligne s'en va).
- Thème nuit : noir profond à peine teinté. Listes : chaque ligne sur un fond translucide. Aucun réglage de taille, aucun
  zoom en pinçant hors photo ou vidéo ouverte. Douze thèmes, pour l'app ou une discussion.

## 2. Discussions, contacts, demandes

- **D42-126.** Filtres « Toutes », « Conversations », « Groupes ». Ordre : épinglées, non lues, puis les autres, la plus
  récente d'abord. Favori : une étoile jaune dans la fiche, 6 au plus. « Notes pour moi » : un bouton en haut de Discussions.
- **D42-127, « Épingler 24 h »** remplace « garder un message » : un seul message à la fois, en haut de la conversation
  et sur la bulle, puis il s'efface comme prévu. Le bandeau en haut ne se voit que chez celui qui a épinglé ; l'autre voit
  seulement, sur la bulle, que ce message a été épinglé (D42-152, confirmé le 24 décembre).
- **D42-128, non-lus.** On arrive en bas, sur le dernier message. Si le premier message pas encore vu est plus haut que
  l'écran, une bulle flottante en haut le dit (« 6 messages non lus ») et y remonte ; elle part dès qu'il a été vu. Un
  bouton rond ramène en bas, avec le nombre de non-lus restants.
- **D42-129, demandes.** Visages et nombre dans une pastille à côté du titre. Trois boutons par demande : accepter,
  supprimer, bloquer. Une personne qui redemande après avoir été supprimée porte « ×3 » à côté du nom et n'a plus que
  accepter et bloquer. Le compte des demandes passées est tenu sur le téléphone.
- **Réactions** : à deux, une seule par personne et par message ; en groupe, voir D42-206. **Écrans** : construits directement dans les apps, pas sur un
  site d'essai (décisions du 24 décembre).
- Écrans vides, bandeau « Pas de réseau », vibrations désactivables, premier lancement en trois écrans avec « Passer ».

## 3. Messages

- **D42-130, message protégé** (ouverture et code : D42-193, proposé). Un seul contenu. Bulle sur une ligne : cadenas au trait, icône et silhouette de la sorte
  (message, vocal avec durée, photo, fichier), « Toucher pour ouvrir ». Derrière le toucher, selon le choix de
  l'expéditeur : **Face ID**, ou **un code de 4 chiffres** (chiffres seulement). La bulle s'allonge vers le bas pour le
  montrer. Trois teintes tirées du thème : normal, protégé, protégé ouvert (tirant vers le vert). L'heure entourée et le
  temps avant suppression restent affichés.
- **D42-131, question.** Jamais derrière « Toucher pour ouvrir » : la question s'affiche dans sa bulle, sous « Prouve que
  c'est toi ». La réponse **part chez l'expéditeur, qui la valide ou la refuse lui-même** (une faute de frappe ne détruit
  rien). Validée ou refusée, la bulle de question de l'expéditeur s'efface : le résultat ne se voit que chez l'autre.
- **D42-132, échec.** Trois essais pour le code (décision du 25 décembre, avant : un seul), une seule
  réponse à une question. Troisième mauvais code ou réponse refusée : le message est effacé et une bulle rouge avec
  une croix prend sa place chez le destinataire (« Mauvais code », « Réponse refusée »). Si l'expéditeur avait vérifié
  cette personne, elle perd sa coche.
- **D42-133, lecture.** Un message protégé ouvert reste **30 secondes, durée fixe**, avec un compte à rebours ; un vocal
  jusqu'à la fin de l'écoute ; une photo jusqu'à la fermeture. Il s'efface aussi si on quitte la discussion. Il ne se
  copie pas, ne s'épingle pas, ne se sélectionne pas, ouvert ou non : le menu ne propose que « Supprimer ».
- **D42-134, traduction.** Automatique, faite sur le téléphone. La bulle montre la traduction avec la pastille
  « EN | FR » (la langue affichée est pleine) au pied de la bulle ; toucher la pastille ou le texte montre les originaux de toute la conversation, retoucher
  revient. « Copier » copie l'original. Pas de réglage « les deux textes ».
- **D42-135, lire un vocal.** Pastille « Lire » au pied de la bulle d'un vocal reçu : le texte s'affiche dessous, « Écrit
  par ton téléphone ». Rien ne sort du téléphone.
- **D42-136.** « Envoyer plus tard » (le téléphone garde le message, seul l'expéditeur le voit en attente) ; « Par lien »
  (un fichier pour quelqu'un sans compte ni app) ; photo anti-capture, proposée à l'envoi ; « Nettoyer la discussion »
  (pour moi, ou pour nous deux) ; groupe avec « Cacher les noms de compte » ; aucune exportation de discussion.

## 3 bis. Message protégé et question : format et logique du moteur (codés le 24 décembre, sans écran)

Module `engine/salon/src/messages_conv.rs`, vecteurs `engine/vectors/protege-v1.json`. Logique pure : ni horloge
(l'heure est un paramètre), ni réseau. Branché aux conversations le 25 décembre 2026 (`engine/messagerie/src/discussions.rs`,
pour les apps) ; aucun écran encore.

- **Sept sortes nouvelles**, dans l'enveloppe JSON stricte des messages (aucune clé ajoutée à une sorte existante) :
  `protege`, `question`, `question_reponse`, `question_verdict`, `protege_echec`, et depuis le 25 décembre
  `epingle` (message, posé ou retiré) et `nettoyage`. Une version qui ne les connaît pas
  affiche le texte de secours `"x"` des trois premières (décision du 20 décembre) et ignore les autres.
- **`protege`** : genre (`texte`, `vocal`, `photo`), verrou (`face`, `code`), durée du vocal (lisible avant
  l'ouverture, pour la bulle), contenu : un texte, ou la référence d'une pièce (graine, identifiant, palier, type,
  taille).
  - `face` : le contenu est dans le message, chiffré par MLS comme tout message ; le verrou est tenu par l'app.
  - `code` : le contenu est chiffré une fois de plus, par XChaCha20-Poly1305 (RustCrypto, déjà utilisé par les
    trames) sous une clé tirée du code par Argon2id (`engine/core`, paramètres des partages : 3 passes, 64 Mio), sel de
    16 octets et nonce de 24 octets tirés au hasard, lié à l'identifiant du message et au genre. Le code n'est jamais
    envoyé : les deux personnes se le disent autrement. Un texte protégé par code tient en 2 700 octets environ (au
    lieu de 3 500) : le chiffré grossit d'un tiers dans le JSON.
- **Lecture** (destinataire), état `ferme`, `ouvert`, `efface` ou `echec` : trois essais (constante `TENTATIVES` = 3), comptés
  même si on quitte la discussion ou l'app (le compte est gardé avant la réponse à l'essai) ; troisième mauvais code → `echec` (contenu effacé, bulle rouge, `protege_echec` envoyé à l'expéditeur) ; texte ouvert →
  effacé 30 s après ; vocal → à la fin de l'écoute ; photo → à la fermeture ; tout message ouvert → effacé si on quitte
  la discussion. Un message jamais ouvert reste fermé quand on quitte. Un Face ID raté ou annulé n'est pas un essai.
  Un code qui n'est pas fait de 4 chiffres n'est pas un essai non plus (l'écran ne laisse taper que des chiffres).
- **Question** : `question` → `question_reponse` (une seule, les suivantes sont ignorées) → `question_verdict`.
  Chez celui qui pose : la bulle s'efface au verdict ; un refus fait tomber la coche verte du contact. Chez l'autre :
  `acceptee`, ou `refusee` (question effacée, bulle rouge).
- **Coche** : une coche verte devient grise à la réception d'un `protege_echec` du contact, ou quand je refuse sa
  réponse ; sans coche verte, rien ne change.

Choix faits en codant (gardés le 26 décembre, §13) :

1. Le genre « fichier » de D42-130 n'est pas codé (texte, vocal, photo seulement).
2. Une question ne protège aucun contenu : elle sert à vérifier la personne. Une réponse acceptée ne donne pas la
   coche verte par elle-même (D42-147 ne le dit pas clairement).
3. Message protégé pensé pour une conversation à deux ; dans un groupe, rien n'est décidé (qui perd sa coche, qui
   voit l'échec).

Choix faits le 25 décembre 2026 en codant le contenu des discussions (`engine/messagerie/README.md`, « Septième
tranche »), à confirmer :

4. **7 jours en tout.** Un message part au plus tard 7 jours après l'envoi, même lu le sixième jour avec le minuteur de
   7 jours.
5. **Heure de lecture** dite par l'autre, bornée entre l'envoi et maintenant, à l'heure du serveur (D42-218 ; la règle
   « horloge reculée de plus de 5 min » est retirée).
6. **Message protégé** : chez l'expéditeur, son contenu n'est pas gardé, et la bulle part 30 s après l'ouverture chez
   l'autre. Seul « Supprimer » y est permis ; de même pour une question (ni réaction, ni réponse citée, ni épingle).
7. **Épingler** : un message par personne ; l'autre le voit sur la bulle seulement (D42-152).
8. **« Dès lu », message protégé ou question jamais vus en 7 jours** : aucune copie pour « Renvoyer », seulement la mention.
9. **5 000 messages** gardés par personne et par discussion ; au-delà, le plus ancien de la même personne part.
10. **`protege_echec`** : la coche tombe même si le message n'est plus là.
11. **« Nettoyer » pour nous deux** : chaque personne peut effacer aussi les messages de l'autre (comme « Supprimer »,
    décision du 16 décembre) ; ceux que l'autre a écrits et qui ne sont pas encore partis restent et partiront.
12. **Quitter l'app** : c'est l'app qui dit « discussion quittée » ; un message protégé ouvert est effacé dès le passage en
    arrière-plan (D42-165).

## 4. Voix

- **D42-137.** Changeur de voix en appel et sur un vocal, fait sur le téléphone, toujours signalé à l'autre (« Voix
  modifiée »). Voix de tous les jours dans Réglages (« Ma voix »). Deux familles : « Sérieuses » (femme, homme, neutre,
  une de chaque) et « Pour rire » (12). Aucune voix qu'on pourrait prendre pour une vraie personne. La voix choisie
  pendant un appel tient jusqu'à sa fin.

## 5. Appels

- **D42-138, à plusieurs.** Une case par personne ; un anneau à plat bat avec la voix de celui qui parle. Toucher une
  personne l'agrandit ; les autres restent en colonne, qui se range le long du bord le plus proche et se cache par un
  bouton (une caméra dans un œil). Quand celui qui a lancé l'appel part, les autres continuent ; « Rejoindre » reste
  affiché ; deux notes annoncent une arrivée. La barre du bas se replie ; repliée, elle n'a pas de bouton Raccrocher.
- Appel entrant (décision du propriétaire, 27 décembre 2026) : plein écran dans l'app et téléphone verrouillé ; hors de l'app,
  une notification en haut de l'écran. Décrocher toujours à gauche, refuser à droite. Hors de l'app et verrouillé : sans le
  nom si « Nom dans les notifications » est éteint. Limite : sur iPhone, verrouillé ou dans une autre app, c'est l'écran d'appel d'Apple (CallKit) qui s'affiche, et le
  choix entre bandeau et plein écran est celui des réglages de l'iPhone. Android : notification d'appel en plein écran.
- Appel manqué : ligne en rouge, appels rangés par jour. Avis à partir de 180 appels par jour.

## 6. Identités

- **D42-139.** Plusieurs identités dans une même app, toutes tenues par **le même compte** (même passkey, même clé de
  récupération). **2 fixes et 1 jetable au plus** (D42-181 ; 2 jetables avant). Chacune a son nom de compte, ses contacts, ses discussions, ses
  non-lus. Une jetable s'efface seule après 1, 7 ou 30 jours ; le contour de sa photo se vide avec le temps restant.
- **D42-140.** Une création de jetable par jour (abonnés ; une par mois en gratuit, D42-181). Supprimer une jetable avant sa fin ne bloque pas la suivante (décision du
  24 décembre : le blocage de toutes les identités, D42-145, suffit contre le harcèlement).
- **D42-141.** La première identité ne se supprime jamais et ne se met pas hors ligne : elle a « Ne pas déranger » (1 heure,
  8 heures, ou jusqu'à l'arrêt) : les messages arrivent sans bruit ni notification, et les alertes graves passent (appel à
  l'aide, Famille, sécurité du compte). Les autres identités peuvent être vraiment hors ligne (ni message, ni appel, ni
  notification). Une identité ajoutée peut être supprimée : ses discussions et son nom de
  compte sont effacés, sur le téléphone et sur le serveur.
- **D42-142.** Ma photo remplace la roue de l'onglet Réglages, sans libellé : un toucher ouvre Réglages, un appui long
  ouvre « Mes identités ». Les non-lus des autres identités s'affichent en pastille sur la photo.

## 7. Blocage

- **D42-143.** Bloquer **efface tous les messages de la discussion chez les deux personnes**. Celui qui bloque perd la
  discussion, le contact et l'historique d'appels tout de suite.
- **D42-144.** La personne bloquée le sait : « Tu as été bloqué » sous le nom dans la recherche (aucune action possible)
  et à la place de la zone de saisie ; quand elle quitte la discussion, discussion et contact disparaissent chez elle.
- **D42-145** (remplacé par D42-177). Bloquer une identité bloque **toutes les identités de la personne**, en silence : chez celui qui bloque,
  rien ne change pour les autres identités, pour ne pas révéler qu'elles sont la même personne ; le serveur refuse leurs
  messages et leurs demandes.
- **D42-150, rien ne reste chez la personne bloquée** (décision du 24 décembre) : pas de délai de 24 h en lecture seule.
  Qui veut garder une preuve signale ou capture avant de bloquer (captures : D42-169) ; la confirmation du blocage le rappelle.
- **D42-151, groupe commun.** Dans un groupe où se trouve une personne que j'ai bloquée, je ne vois pas ses messages et
  elle ne voit pas les miens. En appel à plusieurs, les deux ne sont jamais ensemble : tant que l'une est dans l'appel,
  l'autre ne peut ni être invitée ni rejoindre, et l'app dit pourquoi à celui qui invite (« Tu ne peux pas inviter Lina tant
  que Max est dans l'appel : ils se sont bloqués ») ;
  dès que la première est partie, l'autre peut entrer. La première arrivée reste.
- **D42-146.** Réglages, Confidentialité, « Personnes bloquées » : une page avec le nom affiché, le nom de compte, la
  date, et « Débloquer ». Débloquer ne rend ni les messages ni le contact.

- **D42-156** (24 décembre, remplacé par D42-177). Le blocage de toutes les identités se fait **sur le téléphone**, pas par le serveur : demandes
  et messages arrivent sans session, le serveur ne sait pas qui écrit à qui et ne doit pas l'apprendre. Le téléphone de
  celui qui a bloqué reconnaît une autre identité de la même personne et l'écarte en silence. Moyen à concevoir avec les
  identités multiples (piste : une étiquette par destinataire jointe à la demande, comparée sur le téléphone), avec revue
  de sécurité. « Tu as été bloqué » dans la recherche (D42-144) est affiché par le téléphone, qui a reçu l'ordre chiffré.
  Corrige D42-145 (« le serveur refuse ») et le tableau du §11.

**Boîte fermée (codé côté serveur le 24 décembre, pour D42-143 et D42-150).** L'ordre d'effacement est un message
chiffré, gardé 7 jours au plus : s'il expirait avant le retour du téléphone bloqué, ce téléphone n'effaçait jamais
rien, et la boîte acceptait encore des dépôts. En bloquant, le téléphone envoie donc aussi au serveur « fermer »
(`0x09`) pour la boîte de la conversation, avec son jeton de lecture, comme pour ses autres demandes de lecteur.
Le serveur pose alors un seul bit sur la boîte (`fermee`, `messagerie.db` version 2), définitif, et dans la même
transaction efface les trames en attente et le point de reprise. Ensuite :

- tout dépôt, trame volatile, point posé ou lu et remplacement de lecteurs est refusé (`0x83`, code 9) ;
- chaque abonné reçoit `0x88` « fermée » aussitôt ; tout lecteur qui s'abonne plus tard le reçoit à la place de
  `0x85`, tant que la boîte existe. C'est ce signal, et non plus le seul message chiffré, qui fait effacer la
  discussion sur le téléphone bloqué (D42-144, D42-150), même après des mois d'absence ;
- la boîte est effacée par la purge habituelle, à l'échéance d'une boîte inactive (430 à 437 jours après son dernier dépôt
  ou abonnement, 30 jours si elle n'a jamais servi) : aucune durée nouvelle.

Le serveur ne garde ni qui a fermé, ni quand, ni pourquoi : pour lui, « fermée » veut dire « cette conversation est
finie », rien de plus. Un non-lecteur reçoit le même refus que pour une boîte inconnue. Protocole :
`server/internal/boites/protocole.go`, octets d'exemple `engine/vectors/boites-ws-v1.json`. Reste à faire : l'envoi
de `0x09` et la lecture de `0x88` et du code 9 par le site et les apps (aucun client ne les connaît encore).

- **Blocage, mise en œuvre** (24 décembre). « Tu as été bloqué » vient de la **boîte fermée** seule : le téléphone de la
  personne bloquée l'apprend à son prochain abonnement, efface la conversation et garde la mention dans son coffre privé.
  Aucun message chiffré « blocage » n'est nécessaire (la fermeture l'effacerait de toute façon avec le reste). Un blocage
  décidé hors ligne est gardé sur le téléphone et rejoué jusqu'à la réponse du serveur. Le « nettoyage pour nous deux »
  (D42-146) est le message `nettoyage` (25 décembre, §3 bis).
  Dans le moteur des apps (25 décembre) : la liste `blocages` de l'enregistrement de l'appareil garde, pour chaque
  blocage, la boîte et notre jeton de lecture (la conversation est déjà effacée) ; elle n'est vidée que lorsque le
  serveur a répondu et que la conversation est effacée. Une boîte **inconnue** du serveur (purgée) termine la
  conversation sans mention (« Boîte disparue sans annonce de fermeture », plus bas) ; pour ne pas la confondre avec des lecteurs remplacés par un autre téléphone
  du compte (même refus à l'abonnement), le téléphone lit d'abord le point de reprise : seule la réponse « boîte
  inconnue » efface.
  Coffre privé (25 décembre) : qui bloque écrit l'autre dans `bloques` et retire contact et `S_conv` ; qui est
  bloqué garde l'autre dans `bloque_par`, contact compris, jusqu'à ce qu'il quitte la discussion (mention et
  contact retirés) ; le moteur refuse toute demande vers ce compte, au nom de toutes les identités, même la discussion quittée, tant que
  l'autre n'a pas écrit le premier (`interdits`, D42-177, 27 décembre) ; débloquer
  retire de `bloques`, rien d'autre. Décisions du propriétaire, 25 décembre 2026 : la page « Personnes
  bloquées » lit `bloques_infos`, champ facultatif du coffre privé à côté de `bloques` (`ik`, `pseudo` : nom de
  compte, `nom` : nom affiché, `depuis` : jour du serveur), écrit par les apps au blocage, retiré au déblocage,
  relu et réécrit sans perte par le site ; une demande reçue d'un compte qui nous a bloqués est montrée comme
  une première demande, et l'accepter efface la mention et remplace l'ancien contact ; une demande vers un
  compte qu'on a bloqué est refusée (« débloque d'abord »). Limites : un compte bloqué depuis le site n'a pas
  d'entrée dans `bloques_infos` (la page n'a que son `ik`) ; le nom affiché manque si l'app s'est arrêtée
  entre le blocage et l'écriture du coffre, ou pour une demande bloquée (jamais contact : seul son nom de
  compte est connu) ; nom et nom de compte sont ceux du jour du blocage.

- **Boîte disparue sans annonce de fermeture** (décision du propriétaire, 25 décembre 2026). Quand le serveur répond
  seulement « boîte inconnue » (purge après 430 à 437 jours sans activité, ou blocage si ancien que la boîte fermée a été purgée),
  le téléphone ne peut pas savoir s'il y a eu blocage : il efface la conversation et affiche « Conversation terminée »,
  sans écrire de mention. « Tu as été bloqué » n'est affiché que sur l'annonce de fermeture (`0x88`). Limite : une
  personne bloquée absente très longtemps voit le message neutre. Moteur des apps (`engine/messagerie`, 25
  décembre 2026) : fait, `Action::Terminee { ik }` après l'effacement ; le message n'est dit qu'une fois et n'est
  gardé nulle part, et le contact reste au coffre privé sans conversation ni mention (à trancher : le retirer, ou
  laisser « Quitter » le faire).

## 8. Vérification

- **D42-147** (règles précisées par D42-190). « C'est bien toi ? » : Face ID ou une question dont celui qui demande juge lui-même la réponse.
  Signe à côté du nom (changé le 27 décembre 2026) : empreinte verte « Confirmé » (reconnu par moi), grise
  (confirmation perdue, à refaire), coche bleue « Vérifié » (personne connue, contrôlée par Shhgone). L'empreinte verte tombe à la première action suspecte : nouveau téléphone, clé de récupération, code de message
  protégé faux, réponse refusée. Alertes dans la conversation pour un nouveau téléphone et, en rouge, pour une
  récupération par clé.

## 9. Compte, site, durées

- **D42-157** (24 décembre). Un pseudo libéré (compte supprimé, identité jetable finie) reste réservé 30 jours, pour que
  personne ne le reprenne aussitôt et trompe les contacts. Le serveur n'en garde qu'une empreinte. Précise D42-148.
- **D42-148.** Un téléphone à la fois par compte. Compte jamais ouvert pendant 14 mois : supprimé. Durée de 395 jours
  portée à 430. Un pseudo libéré reste réservé 30 jours (D42-157). `parcoursRetenu` retiré. Paiement par carte : plus tard.
- **Ordinateur** (décision du 24 décembre) : pas de messagerie sur ordinateur ni par le site. Plus tard, si besoin, une
  app dédiée (Windows, Mac). Remplace « sur ordinateur, par le site » du 15 décembre. **« Tu »** partout, app et site.
- **Paiement dans les apps** (décision du 24 décembre) : achat intégré d'Apple et de Google, selon leurs règles. Apple ou
  Google savent alors qui achète ; notre serveur ne doit garder que la preuve d'achat le temps de l'échanger contre des
  jetons anonymes (Privacy Pass), jamais reliée au compte : à concevoir avec `2026-11-19-paiement-design.md`. L'achat sur
  le site (Apple Pay, Google Pay, par la page du prestataire) reste possible plus tard. `docs/regles-projet.md` (paiement
  par carte seulement) est à mettre à jour.
- **D42-149.** Le site ne garde que la présentation et les réglages du compte (page de secours : retirer un téléphone,
  supprimer le compte). Les salons du site sont retirés.
- Position : carte unique des partages, « Y aller » sans serveur, page Famille avec « Appel à l'aide » tenu 1,5 s.
- **Serveur sans les salons** (codé le 24 décembre, serveur seulement). Le compte, l'annuaire, la messagerie
  (`SHH_COMPTES=1`) et les appels (`SHH_TURN_URLS`, `SHH_TURN_SECRET_FILE`) ne dépendent plus de `SHH_SALONS` :
  `SHH_COMPTES=1` exige `SHH_ORIGIN` (identifiant des passkeys, origine du WebSocket des boîtes). Avec `SHH_SALONS` absent
  ou à 0 : aucune route `/api/rooms/*` ni `/api/account/rooms*` (404 d'une route inconnue), aucun dossier de salon créé ;
  `/api/status` annonce les salons fermés, et les appels ouverts si le relais est réglé et le compte ouvert. Rien ne
  change avec `SHH_SALONS=1`. Tests : table des combinaisons dans `server/internal/config`, `server/internal/api` et
  `server/cmd/shhdrop` (`TestInterrupteurs`). Depuis le 25 décembre, `SHH_SITE_SALONS=0`
  construit le site avec le compte et sans les salons ; `SHH_SALONS_CLE_FILE` posée sans salon est ignorée (README §10).

## 9 bis. Trajet des proches (décision du 24 décembre, D42-153, à concevoir)

- Quand une position est partagée, les proches autorisés peuvent revoir le trajet des **72 dernières heures**, avec le
  mode de déplacement (marche, course, vélo, voiture, donné par le téléphone ; train, tram, métro déduits, approximatifs).
  Le trajet est gardé chiffré sur les téléphones, jamais lisible par le serveur, effacé après 72 h, sauf enregistrement
  volontaire (à remettre à la police).
- (Retiré le 29 décembre 2026, D42-203 : les rues et les numéros à la place.) La carte montre l'emplacement des caméras connues publiquement le long du trajet, avec l'heure de passage. Jamais
  d'images : elles ne sont pas publiques, seule la police les obtient.
- Relecture : le chemin entier reste visible en transparence ; la lecture rejoue le trajet en avance rapide depuis le
  départ, le point bleu suit le chemin et le trait plein se redessine derrière lui, pour voir le sens, les arrêts (durée
  et heure) et les reprises. Période au choix (journée, après-midi, 72 h), pause, curseur, vitesse. Le marqueur montre
  le mode en mouvement (marche, course, vélo, voiture, tram ou train).
- Caméras, exactitude : seules des sources nommées et datées sont affichées. Deux marques distinctes : donnée publique
  d'une collectivité, ou signalement de contributeurs (non vérifié, dit comme tel). Aucune caméra n'est inventée ni
  déduite ; la liste est dite incomplète ; aucune image n'est jamais accessible. Sources, licences et fraîcheur à
  vérifier pays par pays avant d'ouvrir la fonction ; sans source fiable dans une zone, rien n'est affiché.
- Garde-fous : la personne suivie voit toujours qui voit son trajet ; entre adultes elle arrête quand elle veut, l'autre
  est prévenu ; le mode enfant se règle avec les deux téléphones côte à côte. Une app ne peut pas empêcher de couper la
  localisation : le parent est prévenu si le partage s'arrête.
- Limites : source et fraîcheur des emplacements de caméras à vérifier ; risque de surveillance d'un conjoint, d'où les
  garde-fous ; règles d'Apple et de Google sur le suivi à relire.

### Moteur du trajet (codé le 24 décembre : `engine/salon/src/trajet.rs`, vecteurs `engine/vectors/trajet-v1.json`)

Seule la logique est codée (format, purge, étapes, relecture) ; écrans, localisation, carte et caméras restent à faire
dans les apps, et les trois sortes de message ne sont pas encore branchées dans `message.rs`. Le serveur n'a rien de
nouveau : un point voyage dans un message chiffré ordinaire. Choix faits en codant, à confirmer par le propriétaire :

- **Point** (21 octets depuis le 31 décembre, D42-262 ; le format d'avant n'avait jamais servi) : heure à la seconde, latitude et longitude au dix-millionième de degré (1 cm), précision
  annoncée par le téléphone (mètres), mode (inconnu, à pied, course, vélo, voiture, tram-métro-train, immobile), batterie et charge, réseau (aucun, Wi-Fi, 3G, 4G, 5G), vitesse, altitude, boussole. Messages :
  `position` (un lot de 1 à 130 points), `partage_debut`, `partage_fin` (sans champ), `regard` (position ou trajet, D42-263). Une version qui ne les connaît
  pas les ignore.
- **Collecte, sobre en batterie et en données** : un point au plus toutes les 10 s, seulement si on a bougé de 15 m ou
  changé de mode ; à l'arrêt, un point toutes les 5 min. Un point aussi quand le réseau se perd ou revient, et quand la batterie passe à 5 % ; un
  téléphone qui a dormi à l'arrêt en note un seul, au départ. Au pire 25 932 points pour 72 h (545 Ko, chiffrés, par personne suivie).
- **Envoi** (`a_envoyer`) : toutes les 13 à 17 min en route ; à l'arrivée, après 3 min sans bouger ; puis rien ; tout de suite si un proche regarde ou si la batterie passe à 5 %.
- **Refus** : heures qui ne croissent pas d'au moins 10 s (lot rejoué ou arrivé dans le désordre), point hors du
  globe, lot vide ou de plus de 130 points, point en avance de plus de 2 min sur l'horloge de celui qui reçoit. Un
  point annoncé à plus de 100 m (antenne ou Wi-Fi) est écarté sans erreur.
- **72 h** : un point est effacé à 72 h pile, à chaque ajout et à chaque ouverture ; la fenêtre « 72 h » ne montre
  jamais un point que la purge effacerait. « Aujourd'hui » : depuis minuit, heure du téléphone ; « cet après-midi » :
  de 12 h à 18 h.
- **Arrêt** : rester à 40 m au plus du même point pendant 3 min au moins (plus long qu'un feu rouge ; 40 m couvrent
  le bruit du GPS en ville). L'heure de début est juste à ces 40 m près (une demi-minute à pied).
- **Sans données** : plus de 15 min sans point. Rien n'est tracé à cet endroit et le marqueur attend sur le dernier
  point connu : on n'invente pas un chemin.
- **Mode** : une étape par mode ; un mode tenu moins d'une minute est un flottement du téléphone et prend le mode
  voisin.
- **Tracé** : simplifié à 10 m près (Douglas-Peucker, étape par étape), bouts d'étape et arrêts toujours gardés.
- **Relecture** : position et étape à chaque instant, en ligne droite entre deux points gardés ; point de départ,
  dernier point connu, et « en route », « arrivé depuis telle heure » (dernière étape : un arrêt) ou « sans
  nouvelles » (en route, plus de 35 min de silence ; 15 min si la batterie était presque vide, et c'est alors la raison).
  À l'arrêt, le téléphone n'envoie rien : « arrivé » porte l'heure du dernier signe, seule à trahir un téléphone éteint sur place.
- **Coupures** : les heures sans réseau, pour le trait gris. **Boussole** : une direction tenue 5 s à 40° près, sinon rien.
- **Endroits nommés** : arrivé après 3 min à 100 m au plus (passer devant ne compte pas), parti à plus de 150 m. Ils restent sur le téléphone, qui donne les plus proches à surveiller au système.
- **Trajet enregistré** : copie figée de la période choisie, dans le même format, que la purge ne touche plus.
- **Mesuré** (72 h à un point toutes les 10 s, 25 920 points, machine de développement, Xeon 2,3 GHz) : recevoir les
  130 lots 0,6 à 0,8 ms ; écrire 0,1 à 0,3 ms ; relire 0,2 à 0,3 ms ; préparer la relecture (étapes, arrêts,
  simplification) 1,1 à 2,1 ms ; 10 000 positions du marqueur 0,4 à 0,5 ms ; pire tracé fabriqué 34 à 56 ms. Un
  téléphone est quelques fois plus lent : cela reste sous une image d'animation, sauf le tracé fabriqué.

Limites :

- La précision est celle du téléphone : un point faux mais annoncé précis est tracé tel quel ; entre deux points, le
  trait est une ligne droite, pas la rue.
- Le mode de déplacement est une estimation du téléphone, redite telle quelle ; tram, métro et train ne sont pas
  distingués.
- Un trajet enregistré n'est ni signé ni daté par un tiers : il aide une enquête, il ne prouve pas à lui seul où
  était la personne. Celui qui partage peut envoyer de faux points (app modifiée, fausse localisation).
- L'adresse du point d'arrivée est cherchée par le téléphone (Apple ou Google voient le point, §12), jamais par
  notre serveur.
- Fréquence, seuils et rayon sont choisis sur le papier : à régler sur de vrais téléphones.

## 9 bis-2. Rendez-vous sûr (confirmé par le propriétaire le 25 décembre 2026, D42-158, à concevoir)

Repris des notes du 15 et du 22 décembre (`docs/suivi/2026-12-14-liste-a-faire.md`), confirmé tel quel :

- Dans une discussion (menu « + »), on fixe une **heure de fin** et les **amis à prévenir**. L'ami est prévenu tout de
  suite et **confirme qu'il veille**.
- Une **enveloppe chiffrée** garde le lieu, la personne rencontrée et une photo ; elle est gardée chez les amis, qui ne
  peuvent pas l'ouvrir tant que tout va bien.
- Rappel 5 min avant l'heure, deuxième sonnerie à l'heure : « Je vais bien », « +30 min » ou « Besoin d'aide ».
- Sans réponse **10 min après l'heure**, ou sur « Besoin d'aide », les amis sont alertés et l'enveloppe s'ouvre pour eux.

À régler à la conception, avant tout code :

- **Clé de l'enveloppe.** La note du 15 décembre la faisait garder par notre serveur, remise à l'heure sans réponse.
  C'est contraire à la règle « le serveur ne reçoit ni ne garde aucune clé en clair, aucune exception ». Il faut une
  forme où le serveur ne peut jamais ouvrir l'enveloppe seul (par exemple une part de clé qui ne sert à rien sans celle
  que les amis ont déjà), ou aucune clé au serveur.
- **Code de détresse.** La note du 15 décembre en prévoyait un (affiche « Je vais bien », alerte en silence). Le code de
  contrainte a été refusé le 24 décembre (§10) : il n'est donc pas repris ici, sauf décision contraire.
- Ce que le serveur voit (une échéance, sans lieu ni nom), téléphone éteint ou sans réseau à l'heure dite, fausses
  alertes.

## 9 bis-3. Ouverture, création de compte et connexion (décisions du 25 décembre 2026, D42-160)

Maquette : `docs/conception/maquettes/ouverture/`.

- **Création**, quatre étapes : âge et conditions (une seule case), nom de compte, clé de récupération, un groupe de la clé
  à retaper. Pas d'écran de contrôle du visage : la fenêtre du téléphone qui enregistre la passkey se pose sur l'écran du
  nom. Elle appartient à iOS ou à Android, l'app ne peut ni la supprimer ni la dessiner.
- **Connexion et écran verrouillé** : le logo en haut, la photo du compte en rond, le nom, le nom de compte, et Face ID
  dessous, qui se lance tout seul. **Face ID est un seul logo, sans aucun texte** (demande du propriétaire, 25 décembre) :
  un bouton rond à plat, un visage au trait entre quatre coins. Il cherche : une ligne balaie, les yeux bougent. Reconnu : le
  bouton prend le bleu du thème et le sourire devient une coche. Échec : le bouton prend le rouge du thème, une croix, puis
  la flèche « recommencer » ; un toucher relance. Les lecteurs d'écran annoncent l'état.
- **Icônes** (demande du propriétaire, 25 décembre) : partout le jeu du thème, Phosphor (MIT), même trait, à plat, sans
  dégradé ni reflet. Rien de dessiné à la main, sauf le logo et le visage de Face ID, au même trait.
- **Le même écran après une déconnexion**, sans « Bon retour » : le téléphone garde la photo, le nom et le nom de compte du
  dernier compte. Limite : qui ouvre l'app sur ce téléphone les voit, comme sur l'écran verrouillé ; supprimer le compte ou
  l'app les efface.
- **Sans réseau**, un compte déjà connu de ce téléphone s'ouvre quand même (Face ID et les conversations gardées sont sur
  l'appareil) ; la liste dit « Hors ligne ». À vérifier sur de vrais téléphones : la passkey et sa sortie PRF sans réseau. Le
  réseau n'est obligatoire que sur un téléphone qui ne connaît pas le compte.
- **Téléphone qui ne connaît pas le compte** : l'app demande au système une passkey disponible sur place. S'il y en a une,
  sa fenêtre s'ouvre, et la photo et le nom apparaissent après. S'il n'y en a pas, Face ID n'est jamais montré : écran
  « Retrouve ton compte », avec la clé de récupération.
- **Échec de Face ID** : au deuxième échec, le téléphone demande de lui-même son code, dans sa propre fenêtre (iOS :
  « visage, empreinte ou code » ; Android : empreinte, visage, code, schéma ou mot de passe). L'app n'apprend que oui ou
  non, jamais le code. Pas de code propre à l'app
  (décision du 25 décembre, remplace le choix « Face ID » ou « code à 4 chiffres » du 17 décembre). Un téléphone sans aucun verrou ne peut pas protéger l'app : elle le dit et propose d'en régler un.
- **Pendant la création**, le rond porte le logo (l'initiale n'apparaît qu'ensuite, comme photo du compte).
- **« Changer de compte »** : une icône seule en haut à droite (son nom est lu par les lecteurs d'écran) ; une confirmation, puis « Se déconnecter ». Ni Face ID ni code demandés :
  rien n'est perdu et rien n'est lisible, et une personne que Face ID ne reconnaît plus doit pouvoir sortir.
- **Se déconnecter ne supprime plus les conversations (D42-161, remplace l'effacement local, apps seulement ;
  fait le 1er janvier 2027, `2027-01-01-deconnexion-design.md`).** À la reconnexion au même compte sur ce téléphone, conversations et messages reprennent où ils en étaient,
  moins les messages arrivés à leur fin entre-temps, effacés avant tout affichage. Principe à valider en conception :
  l'état des conversations reste sur le téléphone, chiffré par une clé que seul le compte rouvre (passkey ou clé de
  récupération) ; la session, la clé locale, les jetons et tout ce qui est lisible sont effacés. Un autre compte ouvert sur
  ce téléphone a son propre état, sans voir le premier. « Supprimer mon compte » efface toujours tout.
  Limites : se déconnecter ne sert plus à effacer ses traces (supprimer les conversations ou l'app) ; app fermée, un message
  expiré reste sur le téléphone, chiffré et illisible, jusqu'à la prochaine ouverture ; un message que le serveur a cessé de
  garder pendant l'absence n'arrive pas.
- **Clé de récupération en 8 groupes de 4** (dans le moteur, les vecteurs et le site le 25 décembre) : même secret de
  16 octets, suivi de 4 octets de contrôle au lieu d'un symbole : 32 lettres et chiffres, jamais de `*~$=`. Rien ne change
  pour le serveur ni pour les enveloppes. Une clé déjà notée (27 caractères) est toujours acceptée.
- **Cas dessinés aussi** : passkey annulée (création et connexion), deuxième confirmation (téléphone sans PRF à la
  création), clé bien écrite mais inconnue, attente de l'autre téléphone hors ligne (reprend seule). « Lire les
  conditions » ouvre l'essentiel en cinq lignes ; le texte complet reste à écrire et à faire relire par un avocat.
- **Supprimer l'app du téléphone** (question du propriétaire, 25 décembre). Pour soi : conversations, groupes, historique
  d'appels et fichiers de ce téléphone disparaissent ; le compte reste, et se rouvre avec la passkey ou la clé de
  récupération (contacts et profil reviennent, pas les conversations). Pour les autres : rien n'est effacé, car ni iOS ni
  Android ne préviennent une app qu'on la supprime ; leurs copies partent à la fin de leur minuterie. Sur iOS, le
  trousseau survit à la suppression : à la première ouverture après une installation, l'app efface ce qu'elle y trouve.
- **« Tout effacer »** (définition du propriétaire, 25 décembre) : supprime, chez les autres, tous les messages et fichiers
  qu'on a envoyés ; supprime toutes ses conversations sur ce téléphone ; quitte tous ses groupes. Le compte et les contacts
  restent. Ce que les autres ont écrit reste chez eux. Place : Réglages, Compte, avec une confirmation. Limites : celles du
  §12, effacement chez l'autre ; un téléphone éteint n'efface qu'une fois rallumé et connecté.
  **Raccourci dans l'app** (validé le 25 décembre ; décision du propriétaire du 27 décembre : le même geste sur iPhone et
  Android, à la place du bouton appareil photo ; à prouver sur iPhone, app ouverte) : appuis rapides sur « volume bas »,
  éteint par défaut, activé dans Réglages, puis la même question « Annuler » ou « Confirmer ». À partir de cinq appuis rapprochés ; les
  suivants sont ignorés pendant une seconde pour ne pas toucher « Annuler ».
  **Raccourci de partout** (demande du propriétaire, 25 décembre : écran verrouillé ou autre app ; gestes validés le même jour) :
  - Même apparence et même question sur iOS et Android ; le geste est le vrai bouton que chaque téléphone permet
    (décision du propriétaire, 25 décembre, à la place des coups au dos pour tous).
  - Android : appuis rapides sur le bouton « volume bas » ; cinq appuis rapides ou plus
    (moins d'une demi-seconde entre deux ; décision du propriétaire, 25 décembre). Baisser vite le son peut donc afficher la question : sans gravité, rien ne s'efface sans « Confirmer ». Demande un service
    permanent, avec sa notification. À prouver : écran éteint, musique d'une autre app ; accord de Google Play si la voie
    de l'accessibilité est nécessaire.
  - iPhone : Apple ne transmet aucun appui de volume à une app fermée ; le contournement par un son silencieux est écarté
    (batterie, refus possible d'Apple). L'app fournit une action « Tout effacer » que la personne attribue une fois au
    bouton Action (un appui long), ou au réglage « Toucher le dos de l'appareil » si le téléphone n'a pas ce bouton. À
    prouver téléphone verrouillé : des développeurs signalent un déverrouillage demandé malgré tout.
  - Partout : le téléphone vibre et demande « Tout effacer ? », avec « Annuler » et « Confirmer », par-dessus l'app en
    cours comme sur l'écran verrouillé, sans déverrouiller. Rien ne s'efface sans « Confirmer » ; ensuite, c'est immédiat. La
    question reste jusqu'à la réponse (décision du propriétaire, 25 décembre, à la place du décompte de cinq secondes).
    iPhone : activité en direct, pour que les boutons soient visibles sans ouvrir la notification ; Android :
    notification prioritaire.
  - Dès le geste, tout est caché et l'app se verrouille. « Annuler » ne montre rien : il faut Face ID ou le code du
    téléphone pour revoir ses discussions. Limite : téléphone arraché avant « Confirmer », rien n'est effacé, mais l'app reste
    verrouillée.
  - « Confirmer » efface d'abord ce téléphone, puis envoie la demande aux autres (hors réseau : dès le retour du réseau).
    Pour cela, l'ordre d'effacement doit pouvoir partir sans Face ID.
  - Cinq appuis sur le bouton latéral restent aux secours. Présentation (risque juridique,
  décision du 17 décembre) : contre un voleur ou un proche violent, jamais contre une autorité.

## 9 ter. Photo « Prise à l'instant » (décision du 24 décembre, D42-154, à concevoir)

- Une photo prise avec l'appareil photo de l'app porte une marque verte « Prise à l'instant », sous l'image, dans la
  bulle : jamais sur l'image, qu'une autre image pourrait imiter. Une photo venue de la galerie n'en a pas. Un toucher
  dit qui l'a prise et quand ; l'heure de prise est écrite à côté de la marque, et la marque se retrouve en haut de la
  photo ouverte en grand.
- Photo d'un écran ou d'une feuille imprimée : le téléphone cherche, sur l'appareil, les signes d'une image re-photographiée (surface plate et
  proche mesurée par la profondeur ou par le léger mouvement entre plusieurs vues, trame de pixels, moiré, bandes de
  rafraîchissement, bord d'écran). Au moindre doute, la photo part sans marque, sans accuser personne. Réduit
  beaucoup la triche, ne la supprime pas ; à mesurer sur de vrais téléphones.
- L'appareil photo de l'app n'a pas de bouton galerie (décision du 24 décembre) : une photo ou une vidéo de la galerie
  passe seulement par le « + » de la discussion et n'a jamais la marque. Un seul chemin donne la marque.
- La photo ne passe jamais par la galerie : prise (caméra avant ou arrière) puis envoyée, sans enregistrement sur le
  téléphone, sans retouche ni import ; si on ferme sans envoyer, elle est perdue. Elle ne peut pas être transférée avec sa
  marque : transférée ou enregistrée par le destinataire puis renvoyée, elle redevient une photo ordinaire.
- La marque repose sur une déclaration de l'app de l'expéditeur, liée à l'empreinte de l'image et à l'heure, dans le
  message chiffré. Le serveur n'apprend rien.
- Limites : une app modifiée peut mentir (l'attestation d'appareil d'Apple et de Google le rendrait plus dur, à étudier) ;
  photographier un écran qui montre une fausse image reste possible. La marque dit « prise avec l'appareil, à cette
  heure », pas « la scène est vraie ».

## 9 quater. Notés le 24 décembre, à concevoir plus tard

- **Mot de famille pendant un appel** : lancer « C'est bien toi ? » sans raccrocher, contre les voix imitées. Retenu ;
  la façon de l'intégrer reste à définir.
- **Mode voyage** (l'app se vide avant un départ, se remplit après avec la clé) : noté, pas à faire pour l'instant.
- **Message envoyé sans réseau** (décision du propriétaire, 27 décembre 2026) : il s'affiche tout de suite dans la discussion, avec
  son état dans la bulle. L'app le relance toutes les 30 s, 5 fois au plus, pour ménager la batterie ; ensuite, un signe rouge, qu'on touche
  pour relancer. Dès que le téléphone annonce le retour du réseau, tout part, dans l'ordre. Chaque relance garde le même identifiant
  de message : le serveur et l'autre téléphone ne le comptent qu'une fois. Le temps avant effacement ne part qu'une fois le message
  lu. Limite : app fermée, iPhone ne garantit pas une relance ; elle se fait alors à la prochaine ouverture.
- **D42-182, signalement** (décision du propriétaire, 27 décembre 2026, remplace le signalement de messages) : on signale une personne et
  un motif, jamais un message. Nous recevons le nom de compte visé et le motif, rien de la discussion. Depuis une demande de contact :
  « Bloquer » seulement, sans motif. Limites : sans message, nous n'avons aucune preuve ; un signalement seul ne bannit donc jamais
  personne, un humain décide (D42-167), et le serveur ne compte qu'un signalement par compte et par personne visée. À vérifier avant la
  mise en ligne : les règles d'Apple et de Google sur le signalement des contenus.
- **Demande reçue en direct** (décision du propriétaire, 27 décembre 2026) : app ouverte, elle arrive en haut, avec accepter, refuser et
  bloquer. Sans réponse au bout de 7 secondes, ou poussée vers le haut, elle rejoint les demandes à côté du titre de Discussions. Une
  seule à la fois, jamais pendant un appel ni en « Ne pas déranger ». Touchée, elle s'ouvre sur place (mot entier, membres), sans carte au
  milieu de l'écran. Réglage « Demandes de contact » dans Notifications : coupé, seul le nombre augmente. App fermée : notification du téléphone, sans le mot écrit.
- **Groupe : une seule page** (décision du propriétaire, 27 décembre 2026), plus de fiche : toucher son nom ouvre la page.
- **Temps qui reste** (décision du propriétaire, 27 décembre 2026) : la même pastille à droite, au contour qui se vide, pour un message,
  une épingle, un groupe temporaire et une identité jetable.
- **Document reçu** (décision du propriétaire, 27 décembre 2026) : l'expéditeur choisit, comme pour une photo. Envoi classique :
  « Télécharger », seul bouton (sans réponse, il s'efface avec le message), l'enregistre dans les fichiers du téléphone, et l'autre le voit (comme D42-166). Une seule vue : « Ouvrir » seulement,
  dans l'app, sans copie, partage ni impression, puis effacé des deux côtés en fermant. Limite : une copie enregistrée ne s'efface plus avec
  le message et n'est plus protégée par l'app ; et rien n'empêche de photographier l'écran avec un autre appareil.
- **Message épinglé** (décision du propriétaire, 27 décembre 2026 ; bandeau retiré par D42-302) : le bandeau est vu des deux. Glissé vers le haut, il est masqué ;
  vers la droite, il est retiré. Qui a mis l'épingle agit pour les deux ; l'autre, de son côté seulement, et rien ne prévient le premier.
  Une épingle masquée, ou retirée de son côté, se retrouve dans la fiche, « Épinglés », jusqu'à la fin de son temps. L'ordre de masquer
  ou de retirer voyage chiffré, comme un message ; l'app qui le reçoit vérifie qu'il vient bien de qui a mis l'épingle, car le serveur ne
  voit pas les épingles et ne peut pas le vérifier.
- **Thème créé** (décision du propriétaire, 27 décembre 2026) : une étape à la fois, fond, couleur, bulles, police, nom ; réutilisable dans
  l'app ou dans une seule discussion. Réglages gardés dans le coffre du profil. La photo de fond reste sur l'appareil : ni envoyée, ni
  sauvegardée, à remettre sur un nouveau téléphone. « Le même chez l'autre » n'est pas proposé pour un thème avec photo.
- **iPhone et Android identiques** (décision du propriétaire, 27 décembre 2026) : mêmes écrans, couleurs, polices (embarquées, jamais celle
  du système), icônes, mouvements et gestes, dessinés par Flutter. Seules différences, imposées par les systèmes : l'écran d'appel quand le
  téléphone est verrouillé, les notifications, le clavier et les fenêtres d'autorisation. Sur Android, le geste de retour part des deux
  bords : aucun geste de l'app ne doit commencer là. À vérifier sur de vrais téléphones, dont un Android d'entrée de gamme (flous).
- **Mode sans réseau** : Bluetooth entre téléphones, chaque téléphone qui a l'app relaie. On n'écrit qu'à ses contacts
  (les clés doivent exister avant la coupure), mais les relais n'ont pas à être des contacts : ils portent un paquet
  chiffré sans savoir de qui ni pour qui. Relayés de téléphone en téléphone : texte, position et « Je vais bien ». Entre
  deux téléphones à portée l'un de l'autre, le Bluetooth sert à se trouver puis un lien Wi-Fi direct porte un vocal
  court ou une photo réduite (décision du 24 décembre ; ce qui est trop gros est bloqué) (sûr entre iPhone, et entre Android ; entre iPhone et Android à vérifier). Fichiers et
  appels désactivés. Portée, délais et batterie à mesurer sur de vrais téléphones.

## 9 quinquies. App authentique seulement (décision du 24 décembre, D42-155, à concevoir)

- Le serveur n'accepte que l'app officielle, non modifiée, sur un vrai téléphone : attestation du système (App Attest
  d'Apple, Play Integrity de Google), vérifiée par le serveur à la création du compte, à chaque nouveau téléphone, puis
  régulièrement ; une version trop ancienne est refusée (version minimale dans l'API).
- L'app se contrôle aussi elle-même (téléphone débridé ou « rooté », débogueur, signature) et refuse de s'ouvrir.
- Le serveur continue de ne faire confiance à aucun client : toutes ses limites restent vérifiées de son côté.
- Limites : aucune attestation n'est infaillible (un téléphone débridé peut parfois la tromper) : cela rend la triche
  rare et coûteuse, pas impossible. Apple ou Google apprennent qu'un téléphone utilise l'app, jamais ce qui s'y dit. Les
  Android sans services Google sont exclus (décision du 24 décembre). L'attestation ne doit pas pouvoir relier un compte
  à ses jetons anonymes : à vérifier à la conception.
- Fait le 24 décembre, côté serveur (`server/internal/api/apps.go`) : version minimale. Une app annonce sa version
  dans l'en-tête `X-Shh-App-Version` (`majeure.mineure.correctif`, trois nombres de 1 à 5 chiffres), à chaque requête
  de l'API et à l'ouverture du WebSocket de la messagerie ; le site ne l'envoie jamais. Avec le réglage
  `SHH_APP_VERSION_MIN` (vide par défaut : aucune exigence), une version plus ancienne ou illisible reçoit
  `403 {"error":"app_outdated"}`, que l'app affiche comme « mets à jour l'app ». Le refus passe après la limite de
  débit, comme toute requête.
- Ce que le serveur lit en plus : cet en-tête, seulement quand le réglage est posé, comparé puis oublié (jamais gardé,
  journalisé ni recopié) ; ajouté à la liste blanche des en-têtes lus (spécification §36 S2, à amender ; test
  `TestNoHeaderReadOutsideAllowList`). Il distingue une app du site et dit sa version, rien sur la personne.
- Limite de la version minimale seule : l'en-tête est une déclaration, pas une preuve. Un client modifié peut annoncer
  une autre version, ou ne rien annoncer et passer pour le site ; elle écarte les vieilles versions de l'app
  officielle, pas un client hostile. Seule l'attestation fermera ce point.
- Reste à faire : l'attestation (App Attest, Play Integrity) et sa conception ; lier la version à l'attestation plutôt
  qu'à l'en-tête ; le contrôle de l'app sur elle-même (`SHH_APP_VERSION_MIN` et les
  identifiants d'apps sont transmis par `deploy/compose.yaml` depuis le 25 décembre) ; l'écran « mets à jour l'app ».

## 9 sexies. Retenus le 24 décembre, à concevoir plus tard

- **Montre** : appel à l'aide depuis le poignet, alerte automatique en cas de chute, vers Famille.
- **Voiture et mains libres** : message lu à voix haute et réponse dictée, tout sur le téléphone.
- **Satellite** : compléter le mode sans réseau quand Apple et Google l'ouvrent aux apps ; à surveiller.
- **Contre les machines** : seuls de vrais téléphones avec l'app authentique parlent au serveur (D42-155) ; un compte par
  téléphone attesté ; demandes à des inconnus limitées par jour. Face ID ou code à chaque demande de contact : refusé
  par le propriétaire (24 décembre). Limite : on ne lit pas les messages, donc un humain peut
  toujours coller un texte écrit par une IA ; la promesse est « de vrais téléphones, pas de robots en masse », pas
  « aucun texte d'IA ».
- **Assistant privé** : la recherche dans le passé est écartée (tout s'efface). Reste possible : résumé des non-lus,
  sur le téléphone ; non décidé.

## 10. Refusé par le propriétaire

- Idées écartées le 24 décembre : coffre de preuves, code de contrainte, « Protégé par un proche », accord entre deux
  personnes, courrier calme, comptes et listes à plusieurs, pousser pour parler.

Album commun, entrée dans un groupe sans app, « Mes papiers », ruban, projecteur, Verre, Éclipse, « Le direct »,
« cercle de proches », « lien pour tous », exportation d'une discussion, réglage de taille.

## 11. Ce que le serveur voit en plus (à reporter dans MSG §11, un test par ligne)

| Nouveauté | Ce que le serveur apprend | Ce qu'il n'apprend pas |
|---|---|---|
| Identités (D42-139 ; ligne remplacée par la conception des identités §9) | une fiche « ajoutée », fixe ou jetable, et son jour de fin | son compte, ses sœurs, leur nombre |
| Blocage de toutes les identités (D42-145, D42-156) | rien : c'est le téléphone qui reconnaît et écarte | qui bloque qui, le motif, les messages |
| Effacement à deux (D42-143) | rien de plus : l'ordre d'effacement est un message chiffré | le contenu effacé |
| Boîte fermée (D42-143, D42-150, §7) | qu'une boîte est fermée (un bit, sans date), donc que cette conversation est finie ; au moment de la demande, comme pour toute demande, l'adresse qui la fait, jamais écrite sur disque | lequel des lecteurs a fermé, pourquoi (blocage ou autre), qui sont les lecteurs, le contenu effacé |
| Message protégé (D42-130, D42-132) | rien de plus : le message et l'échec sont des messages chiffrés | le contenu, le code, s'il a été ouvert ou raté |
| Question (D42-131) | rien de plus : question, réponse et verdict sont des messages chiffrés | la question, la réponse |
| Traduction, lecture d'un vocal, voix | rien : tout se fait sur le téléphone | |
| Compte des demandes répétées (D42-129) | rien : tenu sur le téléphone | |

## 12. Limites écrites honnêtement

- **Identités.** Rien n'écrit qu'elles vont ensemble (D42-177) ; un serveur malveillant peut le deviner, par l'heure et l'adresse IP. Les
  contacts ne le savent pas, sauf si la personne se trahit elle-même.
- **Effacement chez l'autre** (blocage, nettoyage, message protégé raté). Il est fait par l'app de l'autre téléphone : une
  app modifiée, une capture ou une photo de l'écran y échappent. Un téléphone éteint n'efface qu'à son retour.
- **Boîte fermée** (§7). Le serveur vide et ferme la boîte tout de suite, mais ce qui est déjà sur le téléphone de
  l'autre n'est effacé que par son app, quand elle se reconnecte : un téléphone jamais rallumé n'efface rien, et une
  app modifiée peut ignorer « fermée » comme elle ignore l'ordre chiffré. Une trame déjà en route vers un téléphone
  connecté au moment de la fermeture peut encore lui arriver ; l'app l'ignore. Si le téléphone bloqué ne revient
  qu'après la purge de la boîte (430 à 437 jours sans dépôt ni abonnement ; 30 jours pour une boîte jamais utilisée), il
  reçoit « boîte inconnue » et non « fermée » : l'app doit alors traiter une boîte disparue comme une conversation
  finie, sauf si le serveur a perdu sa base (conception du 14 décembre §7, « Base perdue ») : elle la recrée. Un blocage
  que l'autre n'avait pas encore appris est alors perdu, et la conversation reste chez lui, muette. Le serveur sait qu'une conversation est finie, pas qu'il y a eu blocage ; mais tant que « fermer » ne sert
  qu'au blocage, « fermée » veut dire en pratique « un des deux a bloqué l'autre » : à garder en tête avant de
  l'utiliser, ou non, pour d'autres fins de conversation (suppression de compte, groupe dissous).
- **Blocage tenu pour fait** seulement quand la boîte est fermée ou n'existe plus ; bloquer une demande ferme aussi sa
  boîte. Un contact dont la conversation est terminée ou perdue peut être redemandé ; si l'autre la croit encore vivante,
  son téléphone jette la demande jusqu'à ce qu'il apprenne la fin. Le serveur peut simuler un blocage ou une fin.
- **Face ID** passe aussi par le code du téléphone : qui connaît ce code ouvre le message.
- **Code à 4 chiffres, trois essais** : trois chances sur 10 000 au hasard.
  Le code ne protège que contre quelqu'un qui tient le téléphone avec l'app officielle. Qui possède le message chiffré
  et la clé de la conversation (app modifiée, téléphone fouillé avec des outils) essaie les 10 000 codes hors ligne,
  en moins d'une heure sur un ordinateur : Argon2id ralentit chaque essai, il ne peut pas compenser 4 chiffres.
- **Trois essais, 30 secondes, effacement** : tenus par l'app, pas par le chiffrement. Une app modifiée réessaie
  autant qu'elle veut, garde le contenu ouvert et n'envoie pas l'échec ; d'où l'app authentique seulement (D42-155),
  qui rend cela rare, pas impossible. L'expéditeur n'apprend un échec que si le téléphone de l'autre le lui dit.
- **Message protégé par Face ID** : aucun chiffrement de plus que celui de la conversation ; seul l'écran de l'app
  le retient.
- **Coche perdue par un échec** : celui qui tient le téléphone d'un autre et rate le code fait tomber la coche du
  propriétaire du téléphone ; c'est voulu (action suspecte), mais c'est aussi un moyen de nuire.
- **Blocage et preuves.** Bloquer efface aussi ce qu'on aurait voulu garder pour porter plainte : il faut signaler ou
  capturer avant. Le signalement (MSG §10) doit donc rester possible **avant** le blocage et être proposé dans la
  confirmation. Celui qui menace puis bloque efface ses menaces chez sa victime : limite acceptée (D42-150).
- **Groupe commun** (D42-151). Les messages sont cachés par l'app, pas par le chiffrement : tous les membres ont la clé du
  groupe, une app modifiée les lirait. En appel, le refus d'inviter dit aux autres qu'un blocage existe entre deux membres,
  sans dire lequel a bloqué : accepté (décision du 24 décembre), pour qu'on ne croie pas à une panne. La personne bloquée qui entre la première tient l'autre dehors : limite acceptée, les
  appels à plusieurs étant rares.
- **Traduction et lecture d'un vocal** demandent un modèle sur le téléphone : taille, langues et appareils couverts ne
  sont pas mesurés. Si le téléphone ne peut pas, la fonction n'est pas proposée ; rien n'est jamais envoyé à un serveur.
- **Changeur de voix** : « Voix modifiée » est affiché par l'app de l'autre ; ce n'est pas une preuve.
- **Adresse et itinéraire** : cherchés par le téléphone (Apple ou Google voient le point), jamais par notre serveur.

Validé par le propriétaire le 24 décembre : le code à 4 chiffres chiffre le contenu une fois de plus (Argon2id puis
XChaCha20-Poly1305, bibliothèques déjà présentes) ; une question acceptée ne donne pas la coche verte, seul un refus la
fait tomber ; l'en-tête `X-Shh-App-Version` entre dans la liste fermée des en-têtes lus par le serveur (spécification
§36 S2), lu seulement si une version minimale est réglée.

## 13. Tranché par le propriétaire le 26 décembre 2026 (l'emporte sur le reste du document)

- **D42-164, nouveau téléphone.** Un code court s'affiche sur l'ancien et le nouveau téléphone ; on accepte seulement s'il est identique.
- **D42-165, message protégé ouvert** : effacé dès que l'app passe en arrière-plan, vocal compris.
- **D42-166, photo reçue.** « Enregistrer » est permis et l'autre le voit dans la conversation. Jamais pour une photo à vue unique ou
  protégée.
- **D42-167, bannissement** (change D42-60 et D42-61) : motif affiché, adresse pour contester, compte bloqué 7 jours avant l'effacement,
  toujours décidé par un humain.
  Codé le 26 décembre (serveur, schéma 18, et site). Au bannissement : salons effacés, sessions, demandes d'appareil et fiche de
  l'annuaire retirées, compte bloqué. La passkey ou la clé de récupération, une fois vérifiée, reçoit le motif, le numéro `B-…` et la
  date d'effacement. La passe quotidienne efface le compte et révoque ses pass après 7 jours pleins ; `bannis.h` ne vit que jusque-là.
  Levé avant : compte rendu sans ses salons. Limites : pendant les 7 jours, un pass payé marche encore pour les partages de
  fichiers ; les demandes de contact en attente sont perdues même si le bannissement est levé ; après l'effacement, la clé de
  récupération ne dit plus rien (seule la passkey retrouve le numéro).
- **D42-168, coches « Vu »** (change D42-117) : affichées au départ, on peut les couper, dans les deux sens. L'effacement marche
  toujours. À écrire dans l'app : la fin d'un minuteur peut laisser deviner l'heure de lecture.
  Codé le 26 décembre : réglage au coffre privé, la lecture part en `vu_discret` (l'app de l'autre efface sans montrer « Vu »).
- **D42-169, captures d'écran sur Android** : permises pour les messages ordinaires, avec « Lina a fait une capture » dans la
  conversation ; toujours bloquées pour la vue unique et les messages protégés. Android ne prévient d'une capture que depuis la version
  14 : avant, elle est permise sans mention.
- **D42-170, identité jetable** : la personne en face voit une petite marque « jetable ». Codé le 27 décembre (moteur, serveur) : le serveur la
  signe dans l'entrée d'annuaire, une app modifiée ne peut pas l'enlever (conception des identités §6).
- **D42-171, trajet** (change §9 bis) : les 72 h restent, mais la personne suivie est alertée sur son téléphone quand quelqu'un regarde
  sa position, et quand quelqu'un regarde ses trajets passés. But : servir en cas de besoin, pas à surveiller. Une alerte par personne
  et par consultation, pas une par seconde. Limite : une app modifiée pourrait ne pas prévenir.
- **D42-172, moins de 18 ans** (remplacé le même jour par le propriétaire) : trouvables comme tout le monde, aucune fonction à part.
  L'app ne demande donc pas l'âge : la réponse ne servirait à rien. Les protections sont celles de tous : demande à accepter avant
  d'écrire, réglage « introuvable », blocage, signalement. Limite : un adulte inconnu peut trouver le nom d'un
  mineur et lui envoyer une demande ; à faire valider par le juriste (`docs/juridique/app-confidentialite-projet.md`).
- **D42-173, notifications** : jamais le texte, sauf choix de la personne (D42-189). Le nom est une option, allumée au départ depuis le 28 décembre (D42-185) ; la notification est retirée dès que le
  message est vu ou effacé. Limite à écrire à côté du réglage : le téléphone peut en garder une trace à lui.
- **D42-174, argent** (remplace D42-121 et D42-148 sur ce point) : tout ce qui protège est gratuit ; offre Confort par abonnement dans
  l'app, 7,99 € par mois ou 59 € par an. L'icône discrète protège : elle est gratuite.
- **D42-175, sortie** : toutes les fonctions en même temps, pas de première version réduite.
- **D42-176, tiré de l'étude des autres apps** (`docs/conception/etudes/2026-12-26-lacunes-messageries.md`, proposé, petit et sans
  donnée envoyée) : l'app refuse d'envoyer une clé de récupération collée dans un message ; « Nous ne te demanderons jamais ta clé » à
  côté de la clé ; dans une demande d'inconnu, « Ne donne ni argent ni code » ; page « Mes notifications marchent-elles ? » ; taille
  du texte du téléphone suivie et lecteurs d'écran essayés sur chaque écran ; un message perdu est dit « Pas remis ».
- **D42-177, blocage et identités** (remplace D42-145 et D42-156) : aucun lien entre les identités. Bloquer une identité finit sa
  discussion et empêche toutes les autres d'envoyer une **nouvelle demande** ; une discussion déjà acceptée avec une autre identité
  continue, pour ne pas révéler que c'est la même personne (`2026-12-25-identites-design.md` §5).
- **D42-178, le serveur décide** : tout ce que le serveur peut vérifier sans rien apprendre de plus est vérifié et autorisé par lui, jamais
  par l'app seule. Chaque fonction nouvelle dit dans sa conception : ce que fait quelqu'un avec une app modifiée, qui l'en empêche
  (serveur, chiffrement, app de l'autre), et ce qui reste possible. Elle passe aussi par la liste d'attaques de
  `docs/suivi/2026-12-26-audit-securite.md`.
- **D42-181, gratuit ou abonnement** (remplace « tout ce qui protège est gratuit » de D42-174) : la protection de base est gratuite, l'anonymat en
  plus est dans l'abonnement.
  - Gratuit : messages, minuteurs, message protégé, appels, groupes, fichiers, 1 profil fixe, 1 jetable en même temps et 1 création par mois,
    1 changement de nom de compte par an (D42-306), 3 thèmes, dossiers sans limite, icône discrète, bloquer, signaler, verrouiller, effacer.
  - Abonnement : 2e profil fixe, 1 création de jetable par jour, changer sa voix, 1 changement de pseudo par mois, tout le reste de Confort.
  - **Abonnement arrêté** : le 2e profil fixe passe hors ligne (D42-141) : ni message, ni appel, ni notification. Rien n'est effacé ; il revient avec
    l'abonnement. Les messages reçus pendant ce temps attendent 7 jours au serveur, puis sont perdus. Les contacts ne sont pas prévenus et ne
    savent pas pourquoi. On peut toujours le supprimer. Le premier profil n'est jamais touché ; une jetable en cours va jusqu'à sa fin.
  - Limite : c'est l'app qui le met hors ligne, car le serveur ne sait pas quels profils vont ensemble (D42-139, conception des identités §4). Une app
    modifiée pourrait le garder ouvert ; l'attestation (D42-155) la freine. Les créations, elles, sont comptées par le serveur (jetons, à coder
    avec le paiement).
- **D42-183, nom de compte** (décision du propriétaire, 28 décembre 2026) : un seul nom quelle que soit la casse (« Nina_B » et « nina_b »).
  Les majuscules choisies sont gardées : on trouve la personne en tapant n'importe quelle casse, on la voit comme elle s'est écrite.
  Les noms qui se ressemblent ne sont plus bloqués (« l1na » et « lina », « a_wa » et « awa ») : on ne pourra jamais tous les bloquer.
  Codé le 29 décembre 2026 (schéma 22 de comptes.db) : l'unicité passe à l'empreinte du nom en minuscules. L'app envoie toujours l'ancienne
  forme, qui ne sert plus qu'aux noms interdits. Un compte créé avant le 2 décembre garde ses sosies pris jusqu'à ce qu'il redise son nom.
  Limite : « Iina » (i majuscule) et « lina » se lisent pareil dans beaucoup de polices. Restent le nom en vert (confirmé en personne),
  le sceau bleu et le motif de signalement « Se fait passer pour quelqu'un ».
  **Noms du service et mots interdits refusés, même déguisés** (décision du propriétaire, 28 décembre), par le serveur seul : chiffres pour des
  lettres (« 5upp0r7 »), lettres doublées ou oubliées (« suport »), une lettre d'écart avec Shhgone (« shhgon »). Codé :
  `interdit` (`server/internal/compte/pseudo.go`). Limite : un compte qui porte déjà un nom devenu interdit ne se trouve plus par la recherche.
  À coder : `pseudo_canon` (moteur) et `CanonPseudo` (serveur), avec leurs vecteurs communs ; affichage des majuscules (D42-61 n'envoie
  que des minuscules au serveur).
- **D42-189, trois choix pour les notifications** (décision du propriétaire, 28 décembre 2026) : « Nom et message », « Nom seul » (au départ),
  « Shhgone seul » (« Nouveau message »). Le mode strict met « Shhgone seul ». Le texte est déchiffré sur le téléphone, jamais envoyé au serveur ni à
  Apple ou Google : le signal d'arrivée est vide, l'app ouvre le message et écrit elle-même la notification (iPhone : extension de service de
  notification ; Android : l'app en arrière-plan). Message protégé ou à voir une seule fois : le nom et « Message
  protégé » pour toute sorte de contenu, ou « Photo à vue unique » (vidéo, vocal, document de même), jamais le contenu (propriétaire, 28 décembre).
  Limite écrite à côté du réglage : avec « Nom et message », le téléphone et les apps qui ont accès aux notifications voient le texte.
- **D42-188, longueur du nom** (décision du propriétaire, 28 décembre 2026) : 3 à 24 caractères (2 avant). Lettres seules permises : chiffres et `_` ne
  sont jamais obligatoires ; `_` toujours refusé au début. Les noms de 2 caractères déjà pris restent à leur propriétaire. Codé le 29 décembre 2026.
- **D42-190, nom en vert : ce qu'il garantit** (demande du propriétaire, 28 décembre 2026 : revoir tous les cas ; règles proposées, à valider).
  Le vert veut dire « c'est le même téléphone que le jour où je l'ai reconnu ». Il est lié à **deux** clés : la clé d'identité du compte **et** la
  clé de ce téléphone. L'app de celui qui regarde en juge seule, jamais le serveur ni l'app de l'autre.
  - Vert : aucun bouton pendant un appel. « Lui demander maintenant » reste dans la fiche (D42-192).
  - Jamais confirmé, ou téléphone changé : bouton pendant l'appel ; premier envoi retenu (« Vérifier » ou « Envoyer quand même », une fois par
    changement). On ne revient au vert que par une reconnaissance humaine : code scanné ensemble, voix ou visage avec les mêmes chiffres,
    question dont on juge la réponse. **Jamais par Face ID** : il ne prouverait que le nouveau téléphone.
  | Cas | Ce qui se passe |
  |---|---|
  | Nouveau téléphone, avec sa passkey | clé de téléphone neuve : vert perdu, carte dans la discussion, envoi retenu |
  | Clé de récupération, compte volé ou non | pareil, carte rouge |
  | Quelqu'un reprend son nom après suppression | autre clé d'identité : nouvelle personne, jamais en vert |
  | Le serveur ment ou cache le changement | un nouveau téléphone ne peut ni lire ni écrire sans se présenter avec sa clé : l'app le voit elle-même |
  | App modifiée chez l'autre | elle ne peut pas signer avec la clé de l'ancien téléphone |
  | Données copiées sur un autre téléphone | clé tirée et gardée dans la puce sécurisée, impossible à copier |
  | Je suis hors ligne pendant le changement | vu avant tout nouveau message ; un appel vérifie la clé avant de sonner |
  | Mon propre téléphone change | mes noms en vert suivent dans mon coffre, avec les deux clés ; chez les autres, je suis à reconfirmer |
  | Groupe | même marque que dans la discussion à deux |
  | Autre identité de la même personne | marque à part : aucun lien n'est dit |
  | **Son téléphone est volé ouvert, ou le voleur connaît son code** | **reste vert, l'app ne peut pas le savoir** : question ou voix |
  | Voix imitée | sans son téléphone, pas de vert |
  **Deux écarts du code, bloquants avant la sortie** : (1) la clé d'appareil est aujourd'hui dans le coffre et reprise par un nouveau téléphone
  (écart M1, `2026-12-14-messagerie-design.md` §5) : personne ne serait prévenu ; il faut une clé par téléphone, dans la puce sécurisée
  (P-256 : Secure Enclave, Keystore), qui signe la clé MLS ; (2) le code de sécurité ne porte que sur les clés d'identité, donc ne change pas
  avec le téléphone : il doit inclure la clé de téléphone. Tests bloquants : un par ligne du tableau.
  La réponse par Face ID signe un défi neuf, lié aux deux clés et à cet instant : elle ne se rejoue pas.
  Les 3 mots sont retirés (D42-192).
- **D42-192, redemander à une personne en vert** (décision du propriétaire, 28 décembre 2026 : Face ID et une question, plus de 3 mots). Le vert suffit
  tous les jours ; on redemande en cas de doute : téléphone peut-être volé, demande d'argent ou de code, façon d'écrire étrange. Dans la fiche seulement.
  Pour répondre (décision du propriétaire, 28 décembre) : **visage ou empreinte seulement, jamais le code du téléphone**. Clé à part dans la puce, réservée à cette
  réponse, perdue dès qu'un visage ou un doigt est ajouté au téléphone (iPhone : `biometryCurrentSet` ; Android : `BIOMETRIC_STRONG` et
  `setInvalidatedByBiometricEnrollment`) : qui connaît le code ne peut ni répondre, ni ajouter son visage pour répondre. Clé perdue : « Lina ne
  peut plus répondre par son visage », le vert part, reconnaissance humaine. Sans visage ni empreinte sur le téléphone : la question seulement.
  Pas de réponse ou refus : dit tel quel, le vert reste. Mauvaise réponse à la question : vert perdu.
  Limites : visage ou doigt d'un proche déjà enregistré avant ; personne forcée (elle peut répondre faux exprès à la question).
- **D42-193, vue unique, protégé et nom en vert : étude d'ensemble** (demandée par le propriétaire, 28 décembre 2026 ; proposé, à valider).
  Deux niveaux, une seule différence, la preuve de qui ouvre :
  | | Vue unique | Protégé |
  |---|---|---|
  | Qui peut ouvrir | qui tient le téléphone déverrouillé | seulement la personne confirmée |
  | Combien de fois | une | une (texte : 30 s) |
  | Groupe | oui, une fois par membre | non |
  **Protégé dépend du vert** ; l'app choisit seule, il n'y a qu'un bouton :
  - personne en vert : son visage ou son empreinte ouvre ;
  - jamais confirmée, à reconfirmer, ou sans visage ni empreinte sur son téléphone : elle répond d'abord à une question. **Le message reste sur le
    téléphone de l'expéditeur** et ne part que s'il juge la réponse bonne ; la personne passe alors en vert (change le choix 2 du §3 bis).
  Failles trouvées dans ce qui est décidé ou codé, et correction :
  1. *Grave.* « Protégé par Face ID » n'est qu'un écran : le contenu est déjà déchiffré à l'arrivée, une app modifiée le lit. Correction : le contenu est
     scellé pour une clé d'accord P-256 gardée dans la puce du téléphone, utilisable seulement par le visage ou l'empreinte (HPKE, RFC 9180 ; Secure
     Enclave ; Keystore, Android 12 et plus), en plus de MLS qui garde le post-quantique. Bibliothèque et paramètres à faire relire avant de coder.
     Plus vieux Android : question.
  2. *Grave.* Personne non confirmée : son Face ID prouve seulement que le porteur du téléphone est… le porteur du téléphone. Correction : question.
  3. *Moyen.* Code à 4 chiffres : 10 000 essais, faisables hors ligne par une app modifiée, malgré Argon2id ; et un tiers qui se trompe exprès faisait perdre
     le vert. Correction : code retiré.
  4. *Moyen.* La maquette laissait la réponse écrite ouvrir le message toute seule, contre D42-131. Correction : l'expéditeur juge toujours.
  5. *Moyen.* Téléphone changé, visage ou doigt ajouté entre l'envoi et l'ouverture : la clé n'existe plus, le message ne s'ouvre pas ; les deux le voient,
     et l'expéditeur doit reconfirmer.
  6. *Grave.* Pirate avec le compte sur un autre téléphone et son propre visage, sans que je l'aie remarqué : sa réponse n'est pas signée par la clé retenue
     le jour de la confirmation, elle est refusée et le vert part. **Un visage ne met ni ne remet jamais en vert.** Une clé de visage créée après la
     confirmation ne compte pas non plus.
  Une même confirmation retient donc trois clés : identité du compte, téléphone, visage. Une seule change : vert perdu.
  Visage ou doigt ajouté par la personne elle-même : l'app la prévient que ses contacts devront la reconfirmer.
  Limites : photo de l'écran avec un autre appareil ; app modifiée qui garde le contenu une fois ouvert ; visage ou doigt d'un proche enregistré avant la
  confirmation ; visage ajouté vu seulement à la prochaine ouverture de l'app ou à la prochaine réponse ; pirate qui repose ma question à la vraie
  personne ; personne forcée ; les deux doivent être joignables pour la question.
- **D42-194, code de sécurité** (question du propriétaire, 28 décembre 2026) : retiré de la fiche d'une personne en vert, il n'y servait à rien.
  Au téléphone : « Tu reconnais Lina ? », voix ou visage en vidéo. Comparer les chiffres reste une option en dessous : c'est la seule preuve à distance que
  notre serveur n'a pas glissé une fausse clé le premier jour. Un code scanné ensemble le fait tout seul. En ligne : écrit sans couleur ; le vert
  de l'en-tête ne veut dire que « confirmé ».
- **D42-195, qui a quoi en main** (cas demandés par le propriétaire, 28 décembre 2026 ; proposé, à valider). Raisonné sur la conception, essayé dans la maquette pour
  pirate, voleur et proche ; rien n'est prouvé tant que ce n'est pas codé et essayé sur de vrais téléphones.
  | Qui | Lit les discussions | Ouvre un protégé | Répond « c'est bien moi » | Écrit à sa place |
  |---|---|---|---|---|
  | Pirate, compte sur un autre téléphone | non : rien d'ancien ne le suit s'il n'a pas aussi le coffre | non | non, vert perdu | oui, mais plus en vert |
  | Pirate du serveur, ou serveur saisi | non | non | non | non, sauf premier contact jamais comparé |
  | Voleur, téléphone verrouillé | non | non | non | non |
  | Voleur, téléphone arraché ouvert, app ouverte | **oui** | non | non | **oui, en vert** |
  | Proche qui connaît le code du téléphone | **oui** | non | non | **oui, en vert** |
  | Proche qui ajoute son visage | **oui** | non, clé perdue | non, vert perdu | oui, plus en vert |
  | Proche dont le doigt était déjà enregistré, vrai jumeau | **oui** | **oui** | **oui** | **oui, en vert** |
  | Collègue ou enfant, téléphone prêté ouvert | **oui** | non | non | **oui, en vert** |
  | Personne forcée d'ouvrir | **oui** | **oui** | **oui** | **oui, en vert** |
  | Logiciel espion, téléphone piraté | **oui** | ce qui s'affiche | à sa demande si on montre son visage | **oui, en vert** |
  | Police, gendarmerie | selon le téléphone et le droit | pareil | sans objet | sans objet |
  Police : aucune fonction contre une autorité (décision du 17 décembre), et « Tout effacer » n'est jamais présenté pour cela. Le serveur ne peut remettre que
  ce qu'il a : jamais un contenu. Un message effacé n'est plus dans l'app ; une sauvegarde, une capture ou l'autre téléphone peuvent l'avoir encore.
  En France, refuser le code du téléphone à la justice peut être un délit (Cass., ass. plén., 7 novembre 2022, n° 21-83.146). Visage et doigt : aucun
  arrêt trouvé ; à faire préciser par l'avocat.
  Failles trouvées et correction :
  1. *Grave.* **Le code du téléphone ouvre l'app entière** (décision du 25 décembre) : un proche qui le connaît lit tout et écrit en vert. Réglage « Le code du
     téléphone ouvre l'app », à éteindre. **Écarté** (propriétaire, 28 décembre) : comme dans toute app, qui connaît le code lit les discussions ; le
     message protégé, lui, tient.
  2. *Grave.* Téléphone arraché pendant que l'app est ouverte : le verrou ne compte que le temps hors de l'app. Correction : aussi après 5 min sans toucher
     l'écran, jamais pendant un appel, un vocal ou une vidéo.
  3. *Grave.* Voleur avec le téléphone déjà connu : il pourrait refuser le nouveau téléphone de la vraie personne (compte passkey, §5 : l'ancien accepte ou
     refuse). Correction : accepter, refuser ou déconnecter un téléphone exige le visage ou l'empreinte, et la clé de récupération passe toujours. À vérifier
     dans le code du compte.
  4. *Moyen.* Visage ou doigt ajouté : l'app le voit à son ouverture, le dit en rouge et redemande la clé de récupération si le réglage 1 est éteint.
  5. *Moyen.* Refus ou silence à « c'est bien toi ? » : l'app conseille la question ou l'appel vidéo ; elle ne retire pas le vert, ce n'est pas une preuve.
  Reste vrai : le vert dit « même téléphone », pas « même main ». Contre une main étrangère sur le bon téléphone, seuls le message protégé, le visage redemandé et la
  question tiennent ; contre une personne forcée ou un espion dans le téléphone, rien ne tient.
- **D42-196, signe « confirmé »** (demande du propriétaire, 28 décembre 2026 ; forme validée le même jour ; remplace le nom en vert et le cadre de D42-192 : là où
  ce document dit « en vert », lire « avec le bouclier »). Le nom ne change plus de couleur. Bouclier au coin de la photo, après le nom en appel :
  bleu avec une coche, confirmée ; rouge avec « ! » et « À reconfirmer » à la place de « En ligne », vert perdu ; rien, jamais confirmée. Le vert revient
  à « En ligne ». Il va sur la photo, jamais à côté du nom là où une
  photo est montrée.
  - L'app conclut seule : la personne ne voit jamais « pirate », « voleur » ou « proche », seulement ce qu'il faut faire.
  - Alerte : plus aucun appel proposé vers le téléphone douteux. Une simple information, fermée par « OK » (« Prévenir » retiré, propriétaire).
    Visage ajouté : ton plus doux, elle a pu l'ajouter elle-même. Pas de réponse : « Poser une question » ou « Fermer ».
  - **Comparaison de chiffres retirée** (décision du propriétaire ; change D42-194). Limite écrite : à distance, plus rien ne montre qu'un serveur menteur a
    glissé sa clé au tout premier contact ; seul le code scanné ensemble le prouve. Une voix ou une question prouve la personne, pas la clé.
- **D42-197, même téléphone, même visage** (décisions du propriétaire, 28 décembre 2026, sauf mention). Jugement codé : `engine/messagerie/src/preuve.rs`, 12 cas
  dans `tests/preuve.rs`. Demande et réponse reliées aux discussions (`preuve_demande`, `preuve_reponse`) : une à la fois, un refus n'envoie rien.
  Clés gardées avec le contact, dans le coffre privé chiffré (`Reconnaitre`, `PerdreBouclier`). Signature du téléphone à chaque reconnexion : D42-199. Reste : clés de la puce dans les apps, écrans ; rien essayé sur un vrai téléphone.
  - Deux clés P-256 par installation, créées dans la puce, jamais sorties : téléphone et visage. Mes contacts retiennent leurs parties publiques le jour où ils
    me confirment. P-256 : la seule courbe de ces puces ; `p256` 0.14.0 de RustCrypto, déjà présent par OpenMLS.
  - **À chaque reconnexion**, le téléphone signe avec sa clé. Même téléphone : bouclier gardé, « Se déconnecter » ne l'efface pas. App supprimée puis
    réinstallée, téléphone remis à zéro : clé perdue, à reconfirmer, pareil sur iPhone et Android.
  - **Dans le coffre** (28 décembre) : trois états, jamais confirmée, reconnue (clés du téléphone et du visage), perdu. La perte se voit tout de suite, même
    hors ligne, et s'écrit au coffre à l'ouverture suivante s'il était injoignable. Discussion refaite avec le même compte : bouclier perdu, jamais effacé en
    silence. Reconnue de nouveau : les demandes d'avant s'en vont, elles jugeaient l'ancien téléphone. Limites : tant que le coffre n'est pas écrit, mes autres
    appareils montrent encore l'ancien bouclier ; un nouveau téléphone se repère à la reconnexion (D42-199).
  - **Restauration sur un autre téléphone** : la sauvegarde peut ramener l'entrée du trousseau, jamais une clé utilisable. L'app ne se fie donc pas à sa
    présence, elle exige une signature. À prouver avec deux vrais iPhone, câble et iCloud, et deux Android.
  - **Jailbreak ou root** : la clé ne se copie pas vers un autre téléphone. Sur ce téléphone même, un espion peut se servir de la clé du téléphone, et lire ce qui
    s'affiche ; la clé du visage demande toujours un visage à la puce. L'attestation (D42-155) en repère une partie.
  - **Visage ou doigt ajouté** : le système détruit la clé du visage. **Les contacts n'en savent rien** (vie privée) jusqu'à ce que l'un d'eux demande une preuve
    ou qu'un de ses messages protégés soit ouvert : le message reste fermé, le bouclier part, et la discussion dit « Un visage ou une empreinte a été ajouté sur son téléphone ».
    L'app ne publie donc jamais une nouvelle clé de visage d'elle-même. Annule « ou à la prochaine ouverture de l'app » de D42-193.
  - **Face ID est celui du téléphone** : l'app reçoit oui ou non, jamais le visage.
  - **Garder 20 à 30 points du visage : abandonné** (propriétaire, 28 décembre). Apple et Google ne donnent pas ceux de Face ID ; il faudrait
    faire notre propre mesure, donc garder une donnée biométrique (RGPD, article 9), avec son consentement et ses risques de fuite. Une app
    modifiée renverrait des points copiés : rien de plus que la clé de la puce, qui prouve déjà « ce téléphone, ce visage enregistré ».
  - Accepté tel quel (propriétaire, 28 décembre) : visage d'un proche enregistré **avant** la confirmation, vrai jumeau, personne
    forcée. Geste d'alerte discret (appui long) refusé : trop technique, personne ne s'en souviendrait. Refuser : la demande reste « vue », sans réponse (point suivant).
  - **La demande est une bulle de la discussion, avec les coches d'un message** (décision du propriétaire, 28 décembre ; remplace la fenêtre
    « Pas de réponse » de D42-196) : une coche envoyée, deux reçue, deux bleues vue, une troisième
    verte confirmée, sans autre texte. La question posée suit la même règle : même bulle, mêmes coches, sa réponse dedans, « Accepter » ou « Refuser ». Elle s'efface 24 h après avoir été vue ; la supprimer permet d'en refaire une.
  - **30 secondes pour montrer son visage, dès que la demande est vue** (décision du propriétaire, 28 décembre), avec un décompte chez la personne.
    Une fois sans réponse : rien n'est dit, le bouclier reste. Deux de suite en 24 h : bouclier perdu. L'app de qui demande compte
    60 s après l'accusé de lecture (temps du réseau) ; une bonne réponse faite à temps mais arrivée après est encore acceptée, à la deuxième demande aussi : elle est
    montrée, mais un bouclier déjà perdu ne revient qu'en se reconnaissant de nouveau. Une question
    écrite n'a pas de délai : il faut le temps de taper. « Vu » coupé : montré quand même pour cette demande, et elle seule
    (décision du propriétaire), à dire dans le réglage. Un voleur qui n'ouvre pas la discussion ne fait pas tomber le bouclier.
  - **Coches entières** (demande du propriétaire, 28 décembre), dans toute l'app : chaque coche est complète, l'une à côté de l'autre, et non plus un
    trait derrière la première ; à trois, un dégradé du bleu au vert (validé par le propriétaire).
  - La demande vaut tant que sa bulle existe, 7 jours au plus sans être vue : avec une limite de 5 min, une personne absente l'aurait « vue » sans pouvoir
    y répondre. Limites : le serveur peut retarder une réponse, qui prouve donc un moment après la demande, pas l'instant présent ; une app modifiée peut taire « Vu ».
- **D42-200, un message sensible ne suit jamais un changement de téléphone** (décision du propriétaire, 29 décembre 2026). Protégé ou à vue unique : il s'ouvre sur le
  téléphone où il est arrivé, sinon jamais. Dès qu'un des deux reprend la conversation, les siens pas encore ouverts deviennent « pas vus » chez
  l'expéditeur, sans copie, et ne sont pas renvoyés ; il réécrit s'il veut. Les messages ordinaires suivent. Codé dans le moteur pour les protégés ; la vue
  unique n'est pas encore dans le moteur et suivra la même règle.
  - Limite : même téléphone, resté très longtemps hors ligne : un protégé déjà arrivé s'y ouvre encore, alors que l'expéditeur lit « pas vu ». Il peut
    le supprimer pour les deux à tout moment, même « pas vu » (testé).
- **D42-201, sensibles : une seule ouverture, et captures** (décision du propriétaire, 29 décembre 2026).
  - Protégé = une seule ouverture **et** le visage ou l'empreinte (déjà D42-193) : pas de troisième niveau à ajouter.
  - Android : captures et enregistrement d'écran bloqués pour les deux (D42-169).
  - iPhone (corrigé le 29 décembre, demande du propriétaire) : capture **bloquée** aussi, comme dans des apps bancaires. L'écran est dessiné dans la couche
    protégée d'un champ de mot de passe (`UITextField`, `isSecureTextEntry`) : la capture sort vide. Apple n'offre pas de fonction officielle : ce
    comportement peut changer avec une version d'iOS, et l'avis de l'App Store n'est pas garanti. Écrit par nous en quelques lignes, sans bibliothèque ;
    essayé sur de vrais iPhone à chaque version d'iOS. En secours, s'il ne marche plus : contenu caché pendant un enregistrement ou une recopie
    d'écran, et « Lina a fait une capture » chez l'expéditeur.
  - Seulement ces deux sortes de messages ; ailleurs, la capture reste permise et dite (D42-169).
  - L'expéditeur est prévenu dans la discussion, bloquée ou réussie : « Awa a essayé de capturer ta photo à vue unique. Shhgone l'a bloquée. », ou, en
    rouge, « Awa a réussi à capturer ton message protégé ». Codé dans le moteur (`capture`, sorte et issue) ; une réussie n'est jamais cachée par une bloquée.
  - Bloquée ou réussie : l'app ne peut pas regarder l'image prise. Sur iPhone, le système la prévient de toute capture ; elle dit « bloquée » seulement si la
    couche protégée est en place et si nous avons vérifié cette version d'iOS ; dans le doute, « réussie ». Sur Android, le blocage est celui du système,
    mais une tentative bloquée **n'est pas signalée à l'app** (`Activity.ScreenCaptureCallback`) : aucune ligne dans ce cas.
  - Limites : l'écran photographié avec un autre appareil ; une app modifiée, qui ne cache rien et ne prévient pas.
- **D42-199, le téléphone se prouve à chaque reconnexion et à chaque déverrouillage** (décision du propriétaire, 29 décembre 2026). Codé dans le moteur.
  La clé du téléphone signe dans sa puce, sans rien demander à la personne : numéro et heure du message, compte qui signe, compte qui lit (`telephone`,
  P-256, ECDSA SHA-256). Depuis le 1er janvier 2027, le message porte aussi la clé publique : sans elle, rien ne disait quelle clé retenir le jour où
  une personne en reconnaît une autre. Mon app retient la clé du dernier téléphone qui a signé, l'oublie au retour de l'autre, et c'est elle que
  « C'est bien… ? » garde. Limite : cette clé est la même pour tous les contacts d'une identité, qui la connaissent
  déjà sous la même `IK`.
  Une signature ne sert donc ni à un autre contact, ni pour un autre message.
  - **Une clé de puce par identité** (1er janvier 2027) : sinon les contacts de deux identités d'une même personne les rapprochaient. La première garde la clé
    du téléphone, que le serveur connaît (preuve d'appareil) comme il connaît déjà son compte ; une identité ajoutée a la sienne, jamais montrée au serveur. La clé
    du visage suit la même règle : une signature suffit à retrouver la clé publique. Le moteur refuse d'envoyer une preuve faite avec la clé
    d'une autre identité (le message part sans elle) ; il ne voit pas la clé du visage, que le code natif doit donc séparer lui-même.
  - **Reconnexion** (conversation reprise, par ce téléphone ou un autre) : chez ses contacts, le bouclier est caché jusqu'à la preuve. Bonne signature : il
    revient, personne n'a rien vu. Autre téléphone : il est perdu aussitôt. Pas de preuve 60 s après son premier message : perdu aussi.
  - **Ces 60 s ne courent que chez une app ouverte et à jour** (30 décembre 2026, ici et pour D42-197) : app fermée, figée ou sans réseau, sa preuve attend peut-être au
    serveur ; le délai repart quand la conversation est relue jusqu'au bout. Limite : une app jamais ouverte 60 s de suite ne conclut pas ; après un retour, le bouclier
    reste caché d'ici là.
  - **Déverrouillage** : la preuve part avec le prochain message de chaque discussion, jamais avant ; l'app n'envoie rien à l'ouverture, sinon les contacts et le
    serveur sauraient quand elle est ouverte.
  - Je reviens moi-même : le retour de l'autre a pu m'échapper. Son bouclier reste, mais son prochain message doit être prouvé.
  - Limites : une preuve omise au simple déverrouillage ne se voit pas (l'autre app ne sait pas qu'il a eu lieu) ; le serveur voit passer une trame de plus ;
    un téléphone volé, déverrouillé, signe toujours ; les messages ordinaires en attente repartent vers l'appareil revenu **avant** sa preuve
    (les protégés jamais : D42-200) ; la clé d'appareil du coffre reste partagée (écart M1).
- **D42-198, compte officiel, et ce que font les autres** (28 décembre 2026). **Décision du propriétaire : aucun signe officiel
  pour l'instant**, il faudrait contrôler chaque demande à la main ; seul le bouclier reste. Retire le sceau bleu de D42-183 et du §13.
  Telegram : coche pour de grands canaux, groupes et bots publics, pas pour les comptes de personnes (telegram.org/verify). WhatsApp : badge pour les
  entreprises, après contrôle de Meta (faq.whatsapp.com/794517045178057). Snapchat : étoile pour créateurs et personnalités (creators.snap.com).
  Partout, c'est l'éditeur qui décide ; aucun ne dit « c'est bien ton amie, sur son téléphone » : c'est notre bouclier, deux signes distincts.
  - Sans signe, rien ne distingue un faux « support Shhgone » : le service n'écrit jamais à personne dans l'app, l'aide le dit, et les noms du service restent
    refusés, même déguisés (D42-183). Si le signe revient un jour : signé par une clé de Shhgone, jamais vendu, contrôle humain.
  - WhatsApp, Signal et iMessage remplacent la comparaison de chiffres par un registre public des clés, contrôlé automatiquement. C'est ce qui fermerait la
    limite écrite en D42-196 sans rien demander à la personne : à étudier après la sortie.
- **D42-191, réglages et entrée** (décision du propriétaire, 28 décembre 2026) : notifications réglées pour toute l'app, avec un autre choix possible
  pour une personne ou un groupe (« Comme l'app » au départ ; le mode strict passe avant). « J'ai au moins 15 ans et j'accepte les conditions » :
  à la dernière étape, avant « Créer mon compte ». Appel : « Chiffré de bout en bout » en haut, la durée sous le nom.
- **D42-184, demandes et signes** (décision du propriétaire, 28 décembre 2026) : on ne trouve quelqu'un que par son nom de compte ; le réglage « Me trouver »
  et le code à 4 chiffres pour être trouvé sont retirés. « Demandes » : tout le monde, ou personne (nom introuvable, même réponse qu'un nom
  qui n'existe pas ; QR code et lien marchent toujours). Compte officiel : le sceau bleu coché, gardé (une étiquette dorée a été essayée le même jour). Appel à
  l'aide : on glisse jusqu'au bout. Maquette `docs/conception/maquettes/lagon/`. Codé le 29 décembre pour la recherche (serveur, moteur, site).
- **D42-185, nom dans les notifications** (décision du propriétaire, 28 décembre 2026) : allumé au départ, coupé par le mode strict. Le texte seulement si la personne le choisit (D42-189).
  Limite : qui voit l'écran verrouillé voit qui écrit, sauf si le téléphone cache les aperçus ; le nom passe par l'historique du téléphone.
  **Historique d'Android** : à chaque ouverture, quand aucune notification n'est affichée, l'app supprime son canal de notifications et le
  recrée avec le même identifiant ; Android efface alors l'historique de ce canal (code source d'Android 12, 13, 14 et suivant :
  `NotificationManagerService.deleteNotificationChannel` ; absent d'Android 11). Jamais pendant un appel ni un trajet (canal d'un
  service actif). **iPhone** : pas d'historique visible ; une base interne gardait des notifications supprimées, corrigé par Apple dans
  iOS 26.4.2 et 18.7.8, pour toutes les apps ; l'app retire les siennes dès que le message est vu. Limites : entre l'arrivée et l'ouverture, le nom y est ; une app à qui
  la personne a donné l'accès aux notifications peut les copier ; les surcouches des marques sont à vérifier. À prouver sur de vrais téléphones.
- **D42-186, confirmé en personne** (décision du propriétaire, 28 décembre 2026) : plus d'empreinte verte. Le nom lui-même est
  écrit en vert, sans fond ni trait ; confirmation perdue : un simple contour, sans couleur. Le lecteur d'écran dit « confirmé ».
- **D42-187, vu une seule fois** (décision du propriétaire, 28 décembre 2026) : photo, vidéo, vocal, document. Le contenu est effacé dès qu'on
  ferme ; il ne reste que « Photo vue » pendant 30 s, puis plus rien chez les deux, comme un message protégé lu.
- **D42-180, prix** (remplace le prix de D42-174) : 3,50 € par mois (le 27 décembre ; 4,50 € la veille), au mois seulement, pas d'offre à l'année ; renouvellement automatique
  dans les apps (achat intégré d'Apple et de Google), arrêtable quand on veut ; le site garde le paiement unique ; thèmes et « Mes couleurs » dans l'abonnement.
  Contenu : `docs/conception/etudes/2026-12-26-offre-confort.md`.
- **D42-179, pseudo** : choisi à l'inscription, puis tout changement compte, dès le premier jour ; plus de corrections libres. Nombre de
  changements : D42-306.
- **D42-306, nom de compte** (1er janvier 2027) : **1 changement par an** en gratuit, à compter du dernier ; 1 par mois avec Confort ou Premium ;
  l'ancien nom reste bloqué 30 jours. Le serveur décide seul (`offres.Offre.MoisPseudo`) : une app modifiée n'y change rien. Il ne connaît encore
  l'abonnement de personne, donc la règle gratuite vaut pour tous jusqu'à l'achat intégré. Qui a déjà changé deux ou trois fois dans l'année
  attend un an après son dernier changement. Écart assumé : un mois après le 31 janvier tombe le 3 mars.
- **Verrou de l'app** : redemandé tout de suite, après 15 min, 1 h ou 6 h, ou désactivé. Au départ : 15 min (proposé). Jamais
  pendant un appel.
- **« Notes pour moi »** : gardées jusqu'à ce qu'on les supprime, seule exception aux 7 jours.
- **« Message à ouvrir plus tard »** : abandonné. « Envoyer plus tard » reste.
- **Carte des proches** : cinquième onglet seulement si un partage est actif avec au moins une personne.
- **Première ouverture** : bouton « Passer » ; les conditions restent à accepter.
- **Identités** : le serveur ignore qu'elles sont à la même personne ; un bannissement n'atteint que l'identité signalée ; le blocage
  suit D42-177.
- **Rendez-vous sûr** : « Tout effacer » laisse l'alerte chez l'ami jusqu'à la fin ; trois sonneries, la dernière 5 min après l'heure.

Choix techniques pris par la session, comme le propriétaire l'a demandé, tous selon la recommandation écrite : les autres points des §13
de `2026-12-25-identites-design.md`, `2026-12-25-rendez-vous-sur-design.md` et `2026-12-25-attestation-design.md` ; les choix du §3 bis ;
les clés d'une conversation définitivement perdue sont effacées de l'appareil ; épingle de 24 h. Le propriétaire peut revenir dessus.

Plus tard : mode sans réseau et relais, après un essai sur deux vrais téléphones.

## 14. Écarts avec les documents existants (à reporter en codant)

- **MSG §10** dit « bloquer : silencieux, la personne n'est pas prévenue, sur l'appareil ». Remplacé par D42-143 à
  D42-146 : la personne le sait, les messages sont effacés des deux côtés, et le serveur applique le blocage à toutes les
  identités.
- **MSG §5 et §6** décrivent un compte, un pseudo, une clé d'identité. D42-139 demande plusieurs identités par compte :
  clés, annuaire, boîtes et KeyPackages par identité, à concevoir (un sous-projet à part, avec sa revue de sécurité).
- **MSG §8** : « garder un message » devient « Épingler 24 h » ; le message protégé change de forme et de règles.
- **MSG §9** : appels à plusieurs (qui part, qui continue), changeur de voix.
- **`docs/regles-projet.md`** parle encore des salons et du site comme produit : à mettre à jour quand les salons du
  site seront retirés du code (D42-149).
- **Apps natives.** Traduction, lecture d'un vocal, voix, Face ID et anti-capture reposent sur le téléphone : rien de
  cela ne marche dans un navigateur.
- **D42-202, retouches du propriétaire (29 décembre 2026)**, visibles dans la maquette `lagon` :
  - **Groupe et canal** : on choisit à la création, ensuite cela ne change plus. Groupe : tout le monde écrit. Canal : seuls
    les administrateurs écrivent, les noms de compte sont cachés par défaut. La durée (éphémère ou non) se choisit aussi à la
    création et ne change plus, dans aucun sens. À reporter dans le moteur.
  - **Écriture** : une bulle à trois points, à la place du futur message, qui s'ouvre en message. Plus rien en haut.
  - **Non lus** : le bouton « 6 messages non lus » reste jusqu'à ce que le premier non lu soit vu, même si on répond avant.
  - **Recherche dans Discussions** : contacts, groupes, messages, noms de fichiers et jours (« mardi », « hier »,
    « 22 décembre »), sur le téléphone seulement ; jamais une discussion verrouillée ou cachée, ni un message protégé ou à vue unique.
  - **Traduction** : proposée seulement si la langue du message, reconnue sur le téléphone, n'est pas celle du téléphone ;
    vers la langue du téléphone.
  - **Clair ou nuit** : automatique (comme le téléphone) par défaut, ou toujours clair, ou toujours nuit.
  - **Fichiers** : le bouton « Télécharger » se replie, l'anneau tourne autour du fichier, puis une coche ; même geste pour tous.
  - **Anti-capture** des photos ordinaires retirée : les captures ne sont bloquées que pour protégé et vue unique (D42-201).
  - **Rendez-vous sûr** : sans réponse 10 min après l'heure, la personne qui veille reçoit le lieu et la position en direct
    jusqu'à « Je vais bien » ; téléphone éteint : la dernière position connue. Proposé par le propriétaire.
  - **Bouclier** : sur la photo partout, appels compris ; touché dans la fiche, il dit « Confirmé ».
  - **Nettoyer** une discussion : aussi depuis la liste, par appui long ou en glissant.
- **D42-203, deuxième série de retouches du propriétaire (29 décembre 2026)**, visibles dans la maquette `lagon` :
  - **Trajet : plus de caméras.** Vérifié : aucune liste nationale, quelques villes seulement, souvent anciennes, et des relevés de
    bénévoles incomplets. À la place, le panneau dit la rue et le numéro, qui changent en avançant. Ils sont lus sur la carte déjà
    téléchargée, jamais demandés à Apple, à Google ni à notre serveur : une demande d'adresse leur dirait où est la personne.
    Le numéro est approximatif. Sous terre ou en train : pas de rue.
  - **Captures, la phrase suit ce qui est capturé** : message, photo, vidéo, document (capturer) ou vocal (enregistrer), protégé ou à
    vue unique. Moteur : `Nature`, champ `g` du message « capture ».
  - **Bouclier** : « Identité vérifiée » quand on le touche ; en appel, en bas à droite de la photo, comme partout.
  - **Cacher** : ne demande jamais le code. Il faut l'avoir choisi avant, dans Réglages, Verrou de l'app. Pour revoir : le code dans
    Rechercher, puis valider au clavier. Pour en sortir : balayage, « Ne plus cacher ».
  - **Un geste, un seul endroit** : nettoyer et archiver dans le balayage seulement ; retirer un proche aussi, avec « Annuler ». Dans
    les apps, VoiceOver et TalkBack doivent proposer ces actions sans le geste.
  - **Envoi par lien** retiré de l'app. **Demande de contact** : « Ton message pour Zoé » au-dessus du champ.
  - **Mouvement** : mes messages partent vers la droite, ceux de l'autre vers la gauche, à l'arrivée comme à l'effacement. La bulle à
    trois points grandit jusqu'au message.
  - **Traduction** : sur le téléphone, avec les modèles de Firefox (Mozilla, MPL-2.0, environ 30 Mo par sens et par langue, passage par
    l'anglais) : 57 langues au 29 décembre 2026. Pas ML Kit de Google, qui lui envoie les langues choisies et des mesures d'usage.
    Appui long sur la pastille : choisir la langue du message et celle de la traduction. À faire avant de coder : revue de la
    bibliothèque, essai sur de vrais téléphones, modèles servis par notre serveur (qui verra donc qu'un téléphone inconnu prend telle
    langue).
- **D42-204, captures répétées** (décision du propriétaire, 29 décembre 2026) : plusieurs captures pareilles à la suite font une seule
  ligne, avec « ×2 », « ×3 »… Codé dans le moteur (`Corps::Capture { quoi, fois }`), gardé après une relance.
- **D42-205, site** : ni « La ville », ni la conversation géante. Page complète proposée dans `maquettes/service/l-points/` : une seule
  nuée de points, ceux des photos de l'app, qui devient tour à tour messages, nom de compte, anneau, serveur, bouclier et téléphone vidé.
  Style validé par le propriétaire le 29 décembre 2026. Ajouté le même jour, à sa demande :
  - quatre scènes (vue unique, voix modifiée, identités séparées, trajet du retour) et « Ce qui change avec Shhgone », sans nommer
    d'autre app ; chaque ligne est à vérifier avec une source avant la mise en ligne (publicité comparative) ;
  - « Se connecter » : ouvre « Mon compte » (D42-149), jamais la messagerie. Passkey, ou clé de récupération ; déconnecter le téléphone,
    supprimer le compte, se déconnecter du site. Pas de création de compte sur le site.
  - Risque (moyen) : un faux site peut demander la clé de récupération. À faire en codant : la passkey d'abord (elle ne marche que
    sur la vraie adresse), la clé en second choix, et une nouvelle confirmation avant de déconnecter le téléphone ou de supprimer.
- **D42-206, troisième série de retouches du propriétaire (29 décembre 2026)**, visibles dans la maquette `lagon` :
  - **Vu et minuteur ensemble** : les deux coches bleuissent et l'anneau d'effacement apparaît autour de l'heure au même instant, celui de
    la lecture. Si l'autre a coupé « Vu », l'expéditeur ne voit ni le bleu ni l'anneau (l'anneau dirait qu'il a lu) ; le message s'efface
    quand même à l'heure, et sa disparition dit après coup qu'il avait été lu. Limite qui reste, écrite honnêtement.
  - **Captures** : l'icône et le nombre (« ×4 ») dans une seule pastille, en tête de la ligne ; le texte passe à la ligne, rien ne sort.
  - **« Supprimer »** est le seul mot des balayages et des suppressions de personnes ; « Déconnecter » pour un téléphone du compte. Un seul
    bouton dans le code (`glisseSup`), pour que les écrans ne puissent plus diverger.
  - **Réactions en groupe** : une vague creusée dans le bas du message (la même que sur le côté à deux), un émoji par sorte, avec le nombre de personnes à partir de deux. Toucher met ou enlève la
    même réaction, un appui long montre qui a réagi. Chacun choisit un émoji à lui, et peut toucher en plus autant d'émojis déjà affichés qu'il veut (décision du
    propriétaire, 29 décembre 2026) ; les miens sont sur fond bleu. La vague ne couvre jamais l'heure, l'anneau ni les coches : faute de
    place, l'heure passe au-dessus. Au-delà de quatre sortes elles
    se resserrent, au-delà de six les dernières passent dans « +N ». À deux, rien ne change. Dans un canal, on ne voit que les nombres.
    À coder côté moteur ; dans un canal, l'app de chaque membre doit recevoir des nombres, jamais des noms seulement cachés à l'écran.
  - **Langues** : deux grands boutons (message en, traduit en), recherche, langues déjà sur le téléphone puis langues à télécharger. La taille
    affichée (30 Mo) est provisoire, à mesurer avec les vrais modèles.
  - **Émojis** : les nôtres, plats, dessinés par `maquettes/outils/emojis.cjs` ; tracés des mains de Noto Emoji (Apache 2.0). La licence doit
    figurer dans l'app. Les réactions voyagent toujours en Unicode, seul le dessin est à nous.
  - **Émojis, suite** : 164 dessins, pour les réactions et pour les messages (bouton dans la barre de saisie). Une à trois images seules
    s'affichent en grand. Un émoji pas encore dessiné, ou avec une couleur de peau, garde le dessin du téléphone. Dans les apps, ils
    seront livrés en police de caractères, pour se voir aussi pendant qu'on écrit.
  - **Le chiffre d'une réaction est toujours affiché**, même « 1 » : rien ne bouge quand on la touche.
  - **Sondage : il ne s'efface jamais avant la fin du vote.** Tout sondage a une fin (1 h, 1 jour, 3 jours, 7 jours ; plus de « Sans »), au
    plus tard celle du groupe à durée de vie. Une fois le vote fini, le résultat s'affiche en texte simple, et le temps d'effacement
    part quand tout le monde a vu ce résultat, au plus tard 7 jours après la fin du vote ; avant, pas d'anneau. Même
    règle pour le rendez-vous sûr, qui avait le même défaut : son temps ne part qu'à « Tout va bien ». L'auteur peut toujours supprimer.
    À coder côté moteur : la fin du vote voyage dans le message chiffré ; chaque app la borne à 7 jours, pour qu'une app modifiée ne
    puisse pas faire garder un message plus longtemps.
  - **D42-207, effacement en groupe** (décision du propriétaire, 29 décembre 2026) : les coches bleuissent et le temps d'effacement part, chez
    tous, quand **tous les membres** ont vu le message, et non chacun de son côté. La règle des 7 jours en tout reste : sans elle, un seul
    absent garderait les messages chez tous. **Limite qui reste** : un message « Dès lu » ou « 1 h » peut rester jusqu'à 7 jours chez ceux qui
    l'ont lu si un membre n'ouvre pas l'app. À coder côté moteur : un seul accusé « vu jusqu'à ce message » par membre, pas un par message ;
    un membre parti ou retiré ne compte plus ; un accusé en trop ou d'un inconnu est refusé. Un membre qui coupe ses « Vu » envoie quand
    même cet accusé, sans quoi rien ne s'effacerait ; l'app n'affiche alors pas son nom parmi ceux qui ont vu. Dans un canal, seule l'app
    de l'administrateur compte les vues, et annonce le départ : un membre n'apprend jamais qui d'autre a lu.
  - **Écrans ajoutés à la maquette** (29 décembre 2026) : Confort (D42-181, 3,50 € par mois), À propos (conditions, ce que nous voyons, code
    ouvert, licences), app trop ancienne (`app_outdated`), compte bloqué et contestation (D42-167), première demande de notification, essai
    d'une notification (D42-176), micro refusé. Adresse pour écrire et contester : contact@shhgone.com, la seule.
  - **Réponses du propriétaire** (29 décembre 2026) :
    - **Verrouillage sans y toucher** : au choix de la personne (1, 5, 15 min ou jamais ; 5 min au départ), en plus du délai hors de l'app.
    - **Nouveau téléphone** : le visage ou l'empreinte est demandé sur l'ancien téléphone, pour accepter comme pour refuser.
    - **« C'est bien toi ? » proposé avant un envoi sensible** : reporté.
    - **Réactions de devant** (appui long) : les six plus utilisées, par ordre d'utilisation. Comptées sur le téléphone, gardées chiffrées,
      jamais envoyées. L'ordre ne change qu'à l'ouverture suivante, jamais sous le doigt.
    - **Message protégé** : mêmes couleurs que les autres bulles, le cadenas et un contour fin le distinguent. L'appui long
      sur Envoyer fait monter les autres envois au-dessus du bouton (protégé, plus tard, changer ma voix) ; toucher à côté referme et garde le texte. Personne non confirmée : la question
      d'abord ; réponse acceptée, le message arrive fermé, puis Face ID ou empreinte à l'ouverture.
      Visage ou empreinte non reconnu : trois essais, comptés à l'écran et chez l'expéditeur ; au troisième, le message est effacé des deux
      côtés. Annuler ne compte pas. À vérifier sur de vrais téléphones : l'iPhone ne donne à l'app que le résultat final de sa propre
      fenêtre, qui laisse déjà réessayer ; un essai compté est donc une fenêtre entière. Limite : qui tient le téléphone peut faire effacer un message.
    - **Sondage** : la question a sa zone, avec un trait qui se remplit et porte le nombre de votants, « 3/4 » (le même à 4 ou à 200) ; le temps du vote se vide autour de sa
      fin, comme pour un message. À la fin, mêmes places, la réponse choisie est pleine et cochée.
    - **Pastille Confort** à côté du nom, visible des autres, qu'on peut cacher. Jamais sur une identité jetable : elle aiderait à la relier. Elle
      voyage dans le profil chiffré, donc le serveur n'apprend pas quel compte paie ; revers : une app modifiée peut l'afficher sans payer.
      Elle ne ressemble pas au bouclier bleu, pour ne pas faire croire à une identité vérifiée.
    - **Thèmes gratuits** : Minuit, Pétale, Forêt (décision du propriétaire, 29 décembre 2026).
    - **Coches « Vu »** : les mêmes partout, quel que soit le nombre de membres (décision du propriétaire, 29 décembre 2026).
    - **Taille des paquets** (décision du propriétaire, 29 décembre 2026, remplace la taille unique de 4 140 octets) : 512, 1 024, 2 048 ou 4 140
      octets, le plus petit qui convient. Limite : le serveur voit ce palier, donc un message court ou long, jamais lequel est une coche, une
      réaction ou un texte court. Compression des textes mesurée et écartée : rien sous 230 caractères, un palier au-delà.
    - **Téléchargement** : l'anneau autour du fichier (décision du propriétaire, 29 décembre 2026). Fichier au trait dans un rond, son type
      écrit dedans, l'anneau au bord du rond ; au plus une pastille en bas à droite : coche verte (sur le téléphone), « ! » rouge
      avec un bouton « Réessayer » (échec), 1 dans un rond en tirets (une seule vue ; même dessin pour photo, vidéo et vocal).
    - **Heure et coches** (décision du propriétaire, 29 décembre 2026) : fond foncé autour des coches seulement ; heure de la même taille
      qu'avant, sans gras, d'une couleur pleine (elle était à moitié transparente). « Vu » en vert, choisi seul selon le thème pour rester
      lisible, jaune sur une bulle verte. Trois coches (message protégé ou à vue unique ouvert, « C'est bien toi ? » confirmé) :
      les deux premières comme « Vu », la troisième d'un vert plus clair et plus vif. Contour de l'heure : blanc, rose, orange, orange foncé, puis rouge vif. Dans un thème créé, la personne choisit la couleur de ses coches ; elle est corrigée si elle se lit mal.
    - **Confirmer une personne** (décision du propriétaire, 29 décembre 2026) : par le QR code ou par une bonne réponse à la question ; ensuite
      Face ID suffit pour ses messages protégés.
    - **Signaler** (décision du propriétaire, 29 décembre 2026, complète D42-182) : une seule fois par personne, ensuite « Signalé » ; un motif
      obligatoire et un texte facultatif (demandé pour « Autre », proposition).
    - **Confort, nom et pastille** (décision du propriétaire, 29 décembre 2026) : carte de l'offre violette. La pastille est toujours le « S »
      de notre logo, dans une couleur au choix parmi dix, ou absente ; pas d'autre signe, pour qu'elle se reconnaisse d'un coup d'œil. Le nom
      a sa propre couleur : une seule, un dégradé, ou lettre par lettre ; et un fond au choix. Chaque lettre est éclaircie ou foncée pour
      rester lisible de jour, de nuit et sur son fond. Pastille jamais bleue comme le bouclier. Couleurs dans une liste fixe. Réglés pour
      chaque identité, sans rien reprendre d'une autre, pour ne pas les relier. À voir dans les apps : écritures liées (arabe), où une
      couleur par lettre casse les liaisons.
- **D42-208, signalement automatique et faux signalements** (principe validé par le propriétaire, 29 décembre 2026 ; complète D42-182).
  **Codé le 31 décembre 2026 sur le serveur et dans le panneau, fermé (`SHH_SIGNALEMENTS`) ; moteur et app à faire.** Détail, écarts et
  limites : `2026-12-31-blocages-design.md`.
  - **Preuve qu'ils se sont parlé.** Le serveur ne sait pas qui parle à qui et ne doit pas l'apprendre. À la première réponse, chaque app
    remet à l'autre une attestation signée par son identité : « j'ai parlé avec telle identité, tel jour ». Elle reste sur le téléphone ;
    seul un signalement la montre au serveur, pour cette personne-là. L'app refuse les messages d'un contact qui ne l'a pas remise ou
    dont elle est fausse : une app modifiée ne peut donc ni l'inventer, ni s'en passer pour écrire.
  - **Qui compte.** Un signalement compte si le compte a au moins 30 jours et si l'attestation est bonne. Le serveur le sait sans lier
    les identités : il donne à un compte connecté de 30 jours des jetons anonymes « signalement » (même protocole que les autres sortes),
    dépensés sans session. Un seul signalement compté par couple d'identités. Sans jeton, le signalement est lu mais ne compte pas.
  - **Trop de signalements.** 3 jetons par jour et 10 sur 30 jours, au plus. Au-delà, le compte ne reçoit plus de jeton : ses signalements
    sont en pause. Il peut toujours bloquer. Aucun motif n'échappe
    à la limite, « Danger pour un enfant » compris : ce passage servirait aux abus (décision du propriétaire, 29 décembre 2026, limites 3 et 10
    validées).
  - **Effet** (durées changées à la demande du propriétaire, 29 décembre 2026). 5 personnes différentes en 7 jours : blocage, chaque fois plus fort.

    | Fois | Durée | Ne peut plus |
    |---|---|---|
    | 1re | 24 heures | ajouter de nouvelles personnes |
    | 2e | 3 jours | ajouter, écrire, appeler ; il reçoit toujours |
    | 3e | 7 jours | la même chose ; mail au propriétaire |
    | 4e et suivantes | 7 jours | la même chose ; « À décider » : lever, garder ou bannir |

    L'appel à l'aide et « Rentre tranquille » marchent toujours : jamais de blocage qui mette quelqu'un en danger. Le niveau redescend après
    90 jours sans blocage. Jamais de bannissement automatique : un humain décide (D42-167).
  - **Bannir le téléphone** (demande du propriétaire, 29 décembre 2026 ; revient en partie sur l'attestation §7, qui écartait ce moyen contre les
    robots). Au bannissement seulement, le serveur demande à Apple (DeviceCheck, 2 bits) ou à Google (rappel d'appareil, 3 bits) de marquer ce
    téléphone « banni » ; à la création d'un compte, il lit la marque et refuse. Nous n'apprenons aucun numéro de téléphone ni de série. La
    marque survit à la réinstallation (Google : aussi à la remise à zéro, gardée 3 ans). Lever le bannissement l'efface.
    - **Codé côté serveur le 29 décembre, éteint sans réglage** : parcours, limites et réglages dans l'attestation §7.1.
    - *Moyenne.* Google : encore en bêta, à demander pour notre app. *Moyenne.* Sortie réseau du serveur vers Apple et Google, à fermer à ces deux
      adresses. *Faible.* Pour marquer, il faut un jeton récent du téléphone : pris à l'ouverture qui montre le bannissement ; qui n'ouvre plus
      jamais l'app sur ce téléphone y échappe. Un autre téléphone passe. Un téléphone banni puis revendu gêne son nouveau
      propriétaire : l'écran de refus donne l'adresse pour le faire lever.
  - **Signaler** (proposé) : une explication d'au moins 10 caractères est obligatoire ; 5 photos au maximum, conseillées, jamais obligatoires : une
    menace peut être dite de vive voix, un message protégé ne se capture pas, et une capture se truque. Aucune photo pour « Contenu sexuel non voulu »
    ni « Danger pour un enfant ».
  - **Attaque de groupe.** 5 signalements ou plus le même jour contre la même personne : aucune mesure automatique, un mail au propriétaire.
    « Danger pour un enfant » : un mail dès le premier ; on ne demande jamais d'image, l'app renvoie vers la police.
  - **La personne limitée** voit le motif et la fin de la mesure, jamais qui l'a signalée, et peut contester. La décision lui
    arrive par une notification : « Ton blocage est levé » ou « Ton blocage reste actif jusqu'au … », écrite par l'app elle-même ; le serveur d'envoi n'en sait rien. Sa contestation est chiffrée vers la clé du
    propriétaire et la réponse vers la clé de son identité : le serveur ne lit ni l'une ni l'autre.
  - **Contestation** (décision du propriétaire, 29 décembre 2026) : une seule par blocage, 2 000 caractères et cinq photos au maximum, ni vidéo ni PDF.
    L'app redessine et réduit chaque photo avant l'envoi : rien de caché dedans, ni lieu ni appareil. Photos et texte sont chiffrés sur le téléphone vers la clé du propriétaire, effacés 30 jours après la décision (durée proposée).
    Motif « Danger pour un enfant » : aucune photo. Une capture peut être truquée : elle aide à décider, elle ne prouve pas.
  - **Panneau d'administration** (décision du propriétaire, 29 décembre 2026) : section Modération, une liste, une ligne par compte : nom,
    motif, nombre de personnes, limites passées, fin, état ; onglets « Contestent », « À décider », « En cours », « Bannis » et recherche. Toucher une ligne
    ouvre son détail : limites passées, explication, photos, réponse facultative, « Lever », « Garder » ou « Bannir ». Le détail montre chaque blocage
    passé (date, motif, durée, issue), les explications des signalements sans les noms, et la contestation. Un blocage fini quitte la liste seul ; un
    « Conteste » ou « À décider » y reste jusqu'à la décision, un banni toujours. L'historique est gardé 90 jours après la fin du dernier blocage,
    puis effacé (proposé). Lever efface aussi le niveau. Le texte et les preuves se déchiffrent dans la page, avec une clé que le
    propriétaire garde sur son ordinateur et qui n'est jamais envoyée au serveur ; sans elle, on voit la liste et on peut lever. Une photo vient
    d'un inconnu, et une app modifiée peut envoyer autre chose : chiffré, le serveur n'en contrôle que le nombre et la taille. La page n'accepte que
    JPEG, PNG et WebP, redessine l'image avant de l'afficher et refuse le reste ; elle ne télécharge et n'ouvre rien d'autre. Chaque action laisse une trace sans
    contenu. Maquette : `docs/conception/maquettes/admin/`. Limite : 24 h passent vite, la réponse peut arriver après la fin ; elle compte quand
    même, puisqu'elle efface le niveau.
  - **Le texte** du signalement est chiffré sur le téléphone vers une clé du propriétaire, absente du serveur, qui ne peut pas le lire.
  - **App modifiée.** Elle ne peut ni fabriquer un jeton, ni une attestation, ni dépasser 3 par jour : le serveur vérifie tout.
  - **Limites.** Cinq amis patients, à qui la personne a vraiment parlé, peuvent encore la limiter 24 h s'ils étalent leurs signalements.
    Une personne qui a plusieurs comptes de 30 jours compte plusieurs fois. Une personne qui n'a jamais eu de réponse ne peut pas être
    signalée automatiquement : on la refuse ou on la bloque. L'attestation prouve qu'on s'est parlé, jamais ce qui a été dit.
  - **À résoudre avant de coder.** Les demandes arrivent sans session, sans nom d'expéditeur : le serveur ne peut pas refuser celles d'une
    identité limitée. Même question pour « ne plus écrire » : une app modifiée passerait outre ; piste, un droit d'écrire anonyme et court, que le
    serveur cesse de donner. Piste pour les demandes : il signe la limite dans l'annuaire, et l'app qui reçoit la demande l'écarte. Durée de garde des compteurs,
    motif et contestation (règlement européen sur les services numériques) : à valider par le juriste.
  - **Ordre décidé par le propriétaire** (29 décembre 2026) : finir le visuel de l'app (le même sur Android et iPhone), puis celui du site, puis
    mettre le site en ligne, puis les fonctions de l'app.
  - **Site, « Se connecter »** : confirmé, seulement pour gérer le compte (29 décembre 2026).
  - **Site** : les dessins en points ont du relief et tournent ; un essai chiffre pour de vrai ce que le visiteur tape, dans sa page, sans rien
    envoyer.

- **D42-209, écoute des appels et effacement : relecture du 29 décembre 2026** (demande du propriétaire : le niveau le plus haut possible).
  Relecture du moteur, du serveur et du site ; les apps n'existent pas encore, leurs vrais téléphones ne sont donc pas vérifiés.
  - **Constat.** Entre deux contacts dont les clés sont les bonnes, ni l'opérateur, ni le relais, ni le serveur, ni quelqu'un sur le réseau ne
    peut se placer au milieu d'un appel : les clés du son passent par la conversation chiffrée et signée.
  - **Fait.** Le moteur refuse une offre ou une réponse d'appel qui n'a pas exactement un son et une image, chiffrés par DTLS, avec une seule
    empreinte SHA-256 et aucune clé en clair (`description_saine`). Avant, un correspondant modifié pouvait affaiblir l'appel.
  - **Fait dans le moteur** (29 décembre 2026, demande du propriétaire).
    1. Clé de plus par connexion et par sens, tirée au hasard, envoyée dans la conversation (post-quantique) : description sans clé, à clé
       nulle ou égale à la nôtre refusée. **Reste** : la couche qui chiffre chaque trame avec elle (SFrame, RFC 9605), à écrire avec les apps,
       une clé dérivée par piste, compteur jamais remis à zéro. Sans elle, le son n'est pas protégé des futurs ordinateurs quantiques.
    2. Relais par défaut ; direct seulement si les deux ont coupé « Masquer mon adresse IP en appel ». Retard ajouté par notre relais, mesuré
       en local : 0,06 à 0,2 ms en moyenne, 1,1 ms au pire (20 appels à la fois). Le trajet jusqu'au serveur s'ajoute : à mesurer sur de vrais réseaux.
    3. Retour d'un contact, peut-être d'un autre téléphone : une ligne dans la discussion, bouclier ou non (`Corps::Retour`).
    4. Message effacé avant d'être remis : l'app dépose sa demande et le serveur vide sa copie chiffrée (trame `0x0D`). Un message modifié
       garde l'ancienne version sur le serveur, 7 jours au plus.
    5. Débit du son constant, sans pause de transmission, quel que soit le codec opus proposé.
    6. L'écran d'appel dit déjà « jamais confirmée » (maquette).
  - **À faire.** TLS jusqu'au relais (*faible*) : demande un port et un certificat sur la machine.
- **D42-210, attaque des appels et des messages** (29 décembre 2026, demande du propriétaire). Neuf défauts prouvés par un test, puis corrigés ;
  aucun ne laissait écouter ni modifier entre deux contacts dont les clés sont les bonnes.
  1. *Moyenne.* Le volume de la voix voyageait en clair (RFC 6464) : le relais savait qui parle et à quel rythme. Retiré, moteur et site : seuls
     le tri des pistes et la mesure du débit restent dans les en-têtes.
  2. *Moyenne.* Cinq signaux d'appel remis avant un message le détruisaient sans rien dire. Un message se lit désormais après 256 plus récents, et
     10 000 jamais remis n'empêchent pas la suite. Au-delà, il serait encore perdu sans être dit. En échange, le téléphone garde les clés des
     messages manqués plus longtemps (jusqu'à la mise à jour des clés).
  3. *Moyenne.* Appel audio changé en vidéo juste avant « Décrocher » : la caméra s'ouvrait. `Decrocher` dit ce que la personne a vu.
  4. *Faible à moyenne.* Sonnerie sans fin qui empêchait d'appeler : un appel sonne une fois, et appeler quelqu'un refuse celui qui sonne.
     Un contact peut encore lancer un nouvel appel après l'autre ; le bloquer l'arrête.
  5. *Faible à moyenne.* Les appels seuls ne renouvelaient pas les clés : ils comptent maintenant comme des messages.
  6. *Faible.* Micro ou caméra coupés pendant l'entrée oubliés ; débit constant contournable ; clé renvoyée acceptée ; candidats sans plafond (64).
  - **Non vérifié** : vrai son, vrais téléphones, annuaire. Audit extérieur toujours nécessaire avant le lancement.
  - **Limites, à ne jamais cacher.** Téléphone piraté, micro dans la pièce, contact qui enregistre avec un autre appareil : aucune app ne
    l'empêche. L'opérateur voit qu'il y a du trafic, quand et combien. Audit extérieur conseillé avant le lancement.
  - **Phrase du site.** « Effacé de ton téléphone, de notre serveur, et du sien dès qu'il se connecte. » À ne mettre en ligne qu'une fois
    l'effacement prouvé sur de vrais téléphones ; la question « Un message effacé peut-il être retrouvé ? » dit les 7 jours et la copie du contact.
- **Page d'accueil du site** (29 décembre 2026) : une seule page, `docs/conception/maquettes/service/q-page/`. Ouverture en deux moitiés (ce que Lina lit,
  ce que nous voyons), un seul message qui s'efface, trois tuiles, « Bientôt sur iPhone et Android » une seule fois, en bas. Rien n'est dit deux fois
  (demande du propriétaire).
- **Panneau** (proposé, 29 décembre 2026, `docs/conception/maquettes/admin/`) : une seule façon de faire, la liste à gauche, le détail à droite,
  l'action en bas. Six rubriques au lieu de dix : Accueil, Modération, Activité (avec Salons et Comptes), Offerts (avec Paiement), Santé (avec
  Erreurs, Entretien et Versions), Commandes. Compteurs à ajouter au serveur, des totaux seulement : messages remis, téléphones connectés, abonnés
  Confort, blocages.
  *Fait le 31 décembre 2026* dans le vrai panneau, avec cinq rubriques : « Offerts » attend un compteur côté serveur. La sauvegarde envoyée par le
  panneau reste chiffrée ; la restauration se finit par SSH (`restaurer.sh recue`), pour que la clé des sauvegardes ne passe jamais par la page.

- **D42-211, téléphone banni, panneau, messages système, caméra** (demandes du propriétaire, 29 décembre 2026).
  - **Téléphone banni : plus aucun compte.** Ni nouveau compte, ni compte existant pas banni. Codé côté serveur (attestation, §7.1).
  - **Caméra : chacun la sienne.** Pendant un appel vocal, l'un allume sa caméra, l'autre le voit et la sienne reste éteinte tant qu'il ne touche pas
    « Caméra ». C'est déjà le comportement prévu du moteur et du site (appels, §1) ; la maquette allumait les deux, corrigé.
  - **Messages système** : une ligne fine, sans bulle, un filet de points de chaque côté. Pas d'étiquette « message système » : l'absence de bulle le dit.
    Écrits : capture de la discussion, d'un contenu protégé ou à vue unique, écran filmé. Pas écrit : capture d'un vocal, qui n'en garde rien.
    « Enregistrée, Lina le voit » se pose sur la photo elle-même. *Limite, moyenne* : un autre appareil qui filme ne se voit jamais ; Android ne
    signale la capture que depuis la version 14 et l'enregistrement de l'écran que depuis la 15. Avant, seuls les contenus protégés sont bloqués.
  - **Signaler n'est pas porter plainte** : après l'envoi, une feuille le dit et donne le 17, et le 119 pour un enfant.
  - **Panneau, essais en continu.** Des comptes robots font le vrai chemin toutes les 5 minutes : message, vocal, photo, fichier, téléchargement, appels
    vocal et vidéo, compte, connexion, contact, groupe, position, notification, effacement. Deux échecs de suite : rouge, et e-mail. Chaque rouge ou
    orange dit quoi faire. *Limite* : ils prouvent le serveur et le moteur, pas l'app sur un vrai téléphone. Leurs comptes ne sont pas comptés, ne sont pas
    trouvables, et leur clé reste sur la machine.
  - **Panneau, interrupteurs** : messages, appels vocaux, appels vidéo, fichiers, position, nouveaux comptes, nouveaux contacts, achats ; message à tous ;
    version minimale. Le serveur refuse, l'app n'est que prévenue, par la connexion ouverte ou à l'ouverture (D42-178). « Appeler à l'aide » n'est jamais
    coupé. *Limite* : le serveur ne voit pas si un appel est vocal ou vidéo ; il borne le débit du relais, trop bas pour une image. Un appel direct
    en cours lui échappe.
  - **Panneau, failles** : la base OSV réunit déjà GitHub, Go, Rust, npm et Debian ; `deploy/dependances.sh` la lit chaque jour. À ajouter : les paquets de la
    machine. Une faille de nos bibliothèques se corrige par une version signée, jamais depuis le panneau seul.
  - **Panneau, installer une version** : *élevé*, change le verrou V3 (installation en SSH seulement). La maquette demande le code de la version, donné hors du
    panneau : un panneau volé n'installe pas une fausse version. **À confirmer par le propriétaire.**
  - **Panneau, durées** : 1 jour à 5 ans ; le serveur garde 400 jours aujourd'hui, passer à 5 ans (des totaux par jour, rien sur les personnes).
  - **Panneau sur le téléphone** (proposé) : la même page, ouverte depuis l'e-mail d'alerte, Face ID par passkey, seulement par un réseau privé (VPN) installé sur
    ses appareils. Pas de mode administrateur dans l'app : le code serait dans le téléphone de tout le monde. **À confirmer.**
  - **Lien pour un fichier** (proposé) : à retirer avec l'arrivée des apps. N'importe qui peut l'utiliser pour héberger n'importe quoi à notre nom, et
    l'app envoie déjà les fichiers. **À confirmer.**
- **D42-212, téléphone banni revendu, contacts, appels, encoche, site** (demandes du propriétaire, 29 décembre 2026) :
  - **Téléphone banni** : il le reste, même revendu ou prêté. Pas de numéro de levée.
  - **Contacts** : toucher une personne, ou la glisser vers la droite, ouvre la discussion ; la glisser vers la gauche l'appelle. Sa fiche s'ouvre
    depuis la discussion.
  - **Appels** : un nombre rouge sur l'onglet, les appels manqués et les répondeurs pas encore vus.
  - **Appel** : des barres de son, comme dans un vocal, suivent la voix autour de la photo ; quand ça sonne, deux halos discrets en partent et sa lettre s'agite. Le bouclier est
    découpé dans la photo, partout. Raccrocher a le rouge de Refuser.
  - **Encoche** : une seule mesure, donnée par le téléphone, place le haut de tous les écrans (aucune, petite, grande, île).
  - **Filmer** : les secondes s'affichent ; la vidéo a son bouton de lecture. « Prise à l'instant » ne répète plus l'heure.
  - **Site** : `docs/conception/maquettes/service/q-page/`, vraie barre de menu, vrai pied de page, jour et nuit. Pas de bouton « Télécharger » tant que l'app n'existe pas. Le site attend ; le fond passe d'abord.
- **D42-213, contrôle contre l'écoute** (demande du propriétaire, 29 décembre 2026) : résultat et limites dans `docs/suivi/2026-12-29-controle-ecoute.md`.
  Nouveau message de conversation `entree` : qui a été ajouté par QR code envoie, avant son profil, son entrée d'annuaire signée ; l'autre la vérifie et
  range son nom. Rien de neuf n'est dit : le profil portait déjà ce nom, non vérifié.
- **D42-214, QR code à usage unique** (décision du propriétaire, 29 décembre 2026) : il change dès qu'il a servi, demande acceptée ou refusée.
  La photo d'un ancien QR ne permet plus aucune demande : dix minutes au plus, refus par le serveur. Codé dans le serveur, le moteur et le site ; détail et limites : `2026-12-14-messagerie-design.md` §6, point 4.
- **D42-215, sons d'appel** (décision du propriétaire, 30 décembre 2026) : une tonalité chez qui appelle, tant que ça sonne chez l'autre ; une sonnerie
  chez l'autre ; une tonalité de fin, des deux côtés, quand l'appel se termine. Sans réponse, l'app raccroche seule à 30 secondes. Visible dans la maquette `lagon`.
- **D42-216, l'ancien service est supprimé** (décision du propriétaire, 30 décembre 2026) : partage de fichiers par lien et page « Partages », offres Plus et Pro,
  salons du site et tout code que l'app n'utilise pas. Le site ne garde que la présentation et « Mon compte » (D42-149). Remplace l'ordre de D42-122.
  Ce que l'app réutilise est gardé ; plan : `docs/plans/2026-12-30-retrait-ancien-service.md`.
- **D42-217, garde-fous** (demande du propriétaire, 30 décembre 2026) : chaque action importante a un résultat attendu, un délai et une réaction sûre, vérifiés
  dans les essais et dans l'app : `2026-12-30-garde-fous.md`.
- **D42-218, l'heure vient du serveur** (décision du propriétaire, 30 décembre 2026) : minuteurs, ordre et heures affichées suivent l'heure du serveur,
  jamais celle du téléphone, avancée ou reculée. Sans réseau, le téléphone compte depuis la dernière heure reçue avec son horloge monotone. Remplace la
  règle « horloge reculée de plus de 5 min : tout effacer ». Règle exacte, cas sans réseau et limites : MSG §8. Limite : un serveur malveillant peut mentir
  sur l'heure, y compris sur l'âge d'une clé de demandes (MSG §6).
- **D42-219, appels** (décisions du propriétaire, 30 décembre 2026) : on peut rappeler autant de fois qu'on veut, sans limite de sonneries. Dès que l'autre
  raccroche, l'appel se ferme ici aussi, avec la tonalité de fin. Sans réponse : Rappeler en vert, Répondeur en bleu, Fermer en rouge. Limite qui reste : un
  contact peut faire sonner sans arrêt ; « Bloquer » l'arrête.
- **D42-220, quitter un groupe** (décision du propriétaire, 30 décembre 2026) : mes messages y restent jusqu'à la fin de leur minuteur ; « Tout effacer »
  reste possible avant de partir.
- **D42-221, remise à zéro** (décision du propriétaire, 30 décembre 2026) : personne n'utilise la 1.0.7. À l'installation de la prochaine version, tous
  les comptes repartent de zéro : ni gel, ni attente de 7 jours, ni migration de l'ancienne base.
  Codé (`deploy/bases.sh`, README du déploiement §3.4) : ne se déclenche que devant `comptes.db` au schéma 11 de la 1.0.7, une seule fois ; données
  effacées après un contrôle réussi, remises en place sinon. La clé du serveur est gardée. `comptes.db` part d'un seul schéma (24), que la version suivante saura migrer.
- **D42-222, site** (décision du propriétaire, 30 décembre 2026) : le site est adapté à l'app ; le pied de page et ses liens restent, en clair et en sombre ;
  la connexion reste telle quelle ; les autres pages sont relues pour parler de l'app. Les essais de l'ancien service qui ne servent plus sont supprimés.
- **D42-223, notre propre dessin** (demande du propriétaire, 30 décembre 2026 : reprendre les bonnes idées des autres apps, jamais leur dessin) :
  - **Vocal** (demande du propriétaire, 30 décembre 2026) : il s'enregistre dans la barre de saisie, sur une ligne : corbeille, barre claire comme le champ du message, pause, envoyer. La barre
    porte le ruban de la voix, la durée dans une étiquette posée au milieu du bord haut et, au bout, l'œil « une seule écoute » (rond de couleur quand il est choisi) ; les ronds et les marges se
    réduisent un peu pour lui laisser la place. En pause, la barre devient grise : on se réécoute ou on reprend au micro. Jeté, le ruban s'effrite en points ; au-delà
    de 3 s, « Annuler » le rend quelques secondes. Au pouce : on glisse sur le bouton voulu ; lâcher ailleurs envoie.
  - **Copier une partie d'un message** (demande du propriétaire, 30 décembre 2026) : deux touchers choisissent un mot, dont on tire les deux bouts ; trois touchers, tout le
    message ; un seul bouton, « Copier », accroché au bout du choix. Le choix s'arrête à la lettre : jamais d'espace au bord (mots de passe). L'appui long garde le menu complet. Deux touchers n'envoient donc plus un cœur. Le texte choisi échange les deux couleurs de la
    bulle, donc il se voit sur toutes. Un message protégé ne se sélectionne pas.
  - **État d'un message** : les coches restent (décision du propriétaire, 30 décembre 2026 : signe courant dans beaucoup d'apps).
  - **Une seule fois** : un œil qui porte un « 1 » (choix du propriétaire).
  - **Réactions** (validé par le propriétaire) : seul l'émoji bouge, sur la bulle, et chaque famille d'émojis a son geste (le cœur bat, le rire se secoue, la fusée
    monte, le ballon rebondit) ; jamais de confettis, de points ni de vol à travers l'écran. Aucun mouvement si le téléphone demande de les réduire.
  - **Droit** (recherche, pas un avis d'avocat) : une fonction ou une idée est libre ; un dessin précis (icône, écran) peut être protégé, même sans dépôt pendant 3 ans dans
    l'Union, et une copie d'ensemble peut être attaquée (parasitisme). Règle : icônes, sons, émojis et fonds sont à nous ou sous licence libre ; jamais une icône,
    un nom ou une mise en page propre à une autre app. Reste : recherche des dessins et brevets déposés par un conseil en propriété industrielle avant la sortie.
- **D42-224, tous nos émojis sont à nous** (décision du propriétaire, 30 décembre 2026) : les 22 mains sont redessinées, validées par le propriétaire (`docs/conception/maquettes/outils/mains.cjs`),
  plus aucun tracé de Noto Emoji. L'écriture (Onest, OFL) et les icônes (Phosphor, MIT) restent : leurs licences permettent une app payante, il suffit de
  les citer ; refaire une écriture pour toutes les langues coûterait beaucoup et se lirait moins bien.
- **D42-225, deux sessions au plus par compte** (décision du propriétaire, 30 décembre 2026) : une dans l'app, une sur le site, jamais deux apps. Le site sert à
  déconnecter un téléphone perdu, volé ou confisqué, sans qu'un voleur de la clé de récupération puisse en chasser la personne :
  - **Demande depuis le site** : le téléphone se verrouille aussitôt (visage, empreinte ou code pour rouvrir l'app) et affiche la demande. Accepter ou refuser exige de
    se déverrouiller. Refuser ferme la session du site et propose une nouvelle clé de récupération. Sans réponse en 24 h : l'app efface messages, fichiers et appels,
    puis le téléphone est déconnecté. Plus rien ne reste sur ce téléphone, contacts compris : ils sont dans le compte et reviennent à la connexion suivante. L'app elle-même ne peut pas être désinstallée à distance.
  - **Même attente** pour les autres gestes graves faits depuis le site : connecter un téléphone, supprimer le compte, changer la clé de récupération, ajouter ou
    retirer une passkey.
  - **Aller plus vite** (validé) : qui prouve sur le site la passkey **et** la clé de récupération n'attend pas, et le téléphone ne peut pas refuser. Une seule des
    deux : 24 h. Sans la passkey (ordinateur Windows, par exemple), on ouvre le site sur un téléphone relié au même compte Apple ou Google, sinon on attend.
  - **Limites** : app fermée, aucune notification ne prévient de la demande (il faudrait relier l'adresse de notification au compte, donc les identités entre elles) : l'app
    la lit dès qu'elle s'ouvre ou qu'un message la réveille ; téléphone resté sans réseau 24 h, l'alerte n'est pas vue ; un voleur qui a le téléphone et son code peut refuser une demande faite avec une seule
    preuve ; un voleur qui a la passkey et la clé de récupération est, pour le serveur, la personne ; un téléphone sans réseau reçoit l'ordre d'effacer dès que le réseau revient.
- **D42-226, statistiques** (décision du propriétaire, 30 décembre 2026) : le tableau de bord compare les mois et les années (comptes créés, comptes actifs, messages).
  Des totaux seulement, jamais une donnée par personne ; les comptes actifs se comptent par mois, avec le mois du dernier usage déjà gardé.
- **D42-227, appels et hors ligne** (décision du propriétaire, 30 décembre 2026) : raccrocher passe par le serveur et ferme aussitôt chez l'autre ; l'autre disparu est
  raccroché après 16 s de silence. L'app relancée sans réseau montre les messages encore valides, si le téléphone n'a pas redémarré ; les échus sont effacés avant l'affichage
  (redémarré : D42-229).
  Une réaction ou une modification faite hors ligne attend jusqu'à 7 jours. Un téléphone absent retrouve ses discussions jusqu'à 7 jours.
- **D42-228, un téléphone déconnecté ne peut plus rien** (demande du propriétaire, 30 décembre 2026 : rien ne se décide dans l'app, une app modifiée ne doit pas marcher).
  Principe « ne jamais faire confiance, toujours vérifier » : chaque accès se prouve de nouveau, souvent, au serveur.
  - **Laissez-passer d'une heure** : ouvrir ou garder la connexion des boîtes (lire, écrire, appeler, fichiers) exige un jeton anonyme de l'heure. Le serveur ne le signe qu'à une
    session d'app ouverte, d'un compte ni banni ni en attente d'effacement, attestée quand l'attestation est allumée (D42-155). Jeton aveugle (RFC 9474, déjà en place) : le
    serveur sait que le droit est valable, jamais à qui il est ; les identités restent séparées. Téléphone déconnecté, app modifiée ou banni : plus de jeton, donc plus aucun
    accès au bout d'une heure au plus, sans que le nouveau téléphone ait rien à faire. Pas de réserve d'avance : la clé qui signe change chaque heure.
  - **Nouveau téléphone** : à sa première ouverture, il change aussi les secrets de lecture des boîtes ; les anciens ne valent plus rien.
  - **Alerte, app fermée** : l'adresse de notification du téléphone est gardée au compte scellée par une clé tirée de la clé du compte, avec une empreinte salée. Le site, qui
    ouvre le compte, la descelle au moment de la demande et la donne ; le serveur vérifie l'empreinte (une demande sans la bonne adresse est refusée), envoie l'alerte et
    l'oublie. Il ne peut donc relier l'adresse au compte qu'à cet instant, jamais au repos. À coder avec les notifications.
  - **Limites** : ce que le téléphone volé a déjà reçu et déchiffré, une app modifiée peut le garder ; un téléphone sans réseau n'est ni verrouillé ni effacé avant son retour ;
    une personne qui a la passkey et la clé de récupération est, pour le serveur, la vraie personne.
- **D42-229, effacer à l'heure, même sans réseau** (demande du propriétaire, 30 décembre 2026) : l'app décompte seule dès la coupure, efface à l'échéance et se remet d'accord
  avec le serveur au retour, sans rien dire à la personne.
  - **L'heure du téléphone n'est jamais lue** pour effacer : dernière heure reçue du serveur, plus le compteur interne du téléphone, que le réglage de l'heure ne change pas. Rien
    à détecter, donc : une heure changée à la main, avec ou sans réseau, n'a aucun effet.
  - **Fuseaux** : une durée est un nombre de secondes, la même partout ; seule l'heure affichée à côté d'un message suit le fuseau de la personne qui la lit.
  - **Téléphone redémarré sans réseau** : le temps passé éteint est inconnu. Les messages restent fermés, et l'effacement continue avec le temps compté allumé, donc plus tard au
    pire, jamais trop tôt.
  - **App fermée** : ménage par une tâche de fond, sans ouvrir l'app. Limite : iOS ne garantit pas le moment où il la lance.
- **D42-230, tout marche app fermée, iPhone compris** (demande du propriétaire, 30 décembre 2026) : messages, appels, effacement, alerte de déconnexion.
  - **iPhone** : un signal d'arrivée affichable lance l'extension de notification même app fermée ; elle déchiffre, écrit la notification, lit une demande de déconnexion et fait le
    ménage. Le serveur ne voit pas les minuteurs : en passant en arrière-plan, l'app
    lui demande un réveil à l'heure de son prochain effacement, un seul à la fois, à la minute ; le serveur envoie alors un signal vide et l'oublie. Il apprend seulement qu'une
    adresse de notification veut un réveil, ni le message ni la conversation. L'extension efface sans rien afficher. Cela demande l'accord d'Apple
    (droit `com.apple.developer.usernotifications.filtering`, sur demande, délai inconnu) : à demander dès l'ouverture du compte développeur. Appels : PushKit et CallKit.
  - **Sans cet accord** : ménage à chaque notification reçue, à chaque réveil accordé par iOS et à l'ouverture. Jamais de notification visible pour dire qu'un message s'efface.
  - **Android** : alarme sur le compteur interne, message FCM, retour au premier plan.
  - **Texte dans une notification** (« Nom et message ») : le minuteur ne part qu'à la lecture, donc app ouverte, et la notification est retirée à ce moment ; elle ne survit pas au
    message. Seul reste : « Supprimer pour les deux » avant lecture, retirée au réveil suivant.
  - **Dans tous les cas** un message échu n'est jamais montré : l'effacement passe avant l'affichage ; en attendant il reste chiffré sur le téléphone.
  - **À l'ouverture** (app relancée, ou reprise dans le multitâche ; idée du propriétaire, 30 décembre 2026) : les messages échus pendant l'absence sont déjà absents à la première
    image, sans animation, puis effacés de la base du téléphone aussitôt. App ouverte : animation d'effacement à la seconde. L'aperçu du multitâche ne montre jamais une discussion.
    Sur le serveur, un message est effacé dès que tous l'ont reçu, donc avant la fin du minuteur ; jamais reçu, il y reste chiffré, 7 jours au plus.
  - **Limites** : iPhone sans réseau et app fermée, aucun réveil à l'heure n'est garanti ; à mesurer sur de vrais téléphones, app balayée par la personne comprise.
- **D42-231, « Mon compte » relu avec les yeux du client** (demandes du propriétaire, 30 décembre 2026) :
  - Plus de phrase « se changent dans l'app » ; dernière connexion avec l'heure ; dessin qui rappelle la forme du téléphone (découpe de l'écran, coins, pliant), dessiné par nous.
  - **Toutes les fenêtres au milieu de l'écran** (remplace la règle du 8 décembre) ; sur téléphone, une fenêtre avec un champ reste en haut, le clavier la couvrirait.
  - Clé de récupération qui a servi : plus de « Vérifier ma clé », seulement « Créer une nouvelle clé ».
  - Le menu « Sécurité » quitte la barre du haut sur ordinateur (ses pages sont dans le pied de page). Sur téléphone, il reste dans le menu.
  - « Partir » devient « Compte » ; chaque groupe a son petit « i » ; la page s'appelle « Mon compte » partout.
- **D42-232, retouches de « Mon compte »** (demandes du propriétaire, 30 décembre 2026) : croix de fermeture ronde, dans le coin ; fond flouté derrière chaque fenêtre (il manquait
  dans Chrome et Firefox) ; photo ou lettre en rond de 76 px sur la couleur de l'app, la même dans le menu. **Supprimer le compte** : quatre chiffres affichés, à recopier, avant les
  preuves ; contre un clic de trop seulement, la protection reste la passkey et la clé.
- **D42-233, une barre en haut de tous les écrans pour ce qui continue** (demande du propriétaire, 30 décembre 2026 ; dans la maquette) :
  - **Appel réduit** : photo, nom, durée, haut-parleur, raccrocher ; la toucher rouvre l'appel.
  - **Vocal écouté depuis une autre discussion** : photo, nom, avancée, vitesse, pause, arrêter ; la toucher ramène à la discussion, où la bulle reprend la main. En pause, elle
    reste. Elle s'enlève seule à la fin. Un appel, ou un vocal qu'on enregistre, met l'écoute en pause.
  - Elle pousse la page, sans rien couvrir. Une seule à la fois : l'appel passe avant.
  - **Jamais pour un vocal protégé ou à une seule écoute** : quitter la discussion l'arrête.
  - **Vitesse** : un bouton paraît pendant l'écoute, 1×, 1,5×, 2×, 0,5×.
- **D42-234, changer de téléphone** (précise D42-225 ; remplace le code comparé de D42-164) : l'ancien téléphone (Réglages, Compte) ou le site donne 8 chiffres, valables 2 min (10 avant le 31 décembre), une
  fois ; le nouveau se connecte avec la passkey ou la clé de récupération, puis les tape. Le code seul n'ouvre rien : qui le lirait par-dessus l'épaule ne pourrait pas entrer.
  Passkey : retrouvée d'elle-même d'Android à Android (même compte Google) et d'iPhone à iPhone (même compte Apple) ; d'une marque à l'autre, QR code lu par l'ancien téléphone,
  ou clé de récupération.
- **D42-235, la barre du haut va d'un bord à l'autre** (demande du propriétaire, 30 décembre 2026 ; remplace le dessin de D42-233) : sans arrondi, jusque sous l'encoche ; même
  dessin sur Android. Bleu nuit pour un vocal, vert pour un appel. Photo avec, dessus, un micro ou un téléphone ; nom et temps ; les boutons ensemble à droite : pause et
  arrêter, ou haut-parleur et raccrocher. Le trait bleu qui avance est dessous. La vitesse ne se règle que dans la discussion. Un appel qui arrive pendant qu'on est dans l'app
  prend la même place : refuser, décrocher.
- **D42-236, supprimer son compte efface aussi ses messages chez les autres**, lus ou non (demande du propriétaire, 30 décembre 2026 ; remplace la phrase « s'effacent à l'heure
  choisie, pas avant »). C'est « Tout effacer », envoyé avant de partir. Le serveur ne sait pas quelles conversations sont à qui : c'est le téléphone qui envoie l'ordre, avant de
  s'effacer lui-même, aussi quand la suppression vient du site. Limites, dites à l'écran : sans téléphone connecté, les messages partent à leur heure ; le téléphone de l'autre doit
  avoir du réseau ; ce qui a été copié reste. Moteur, serveur et pont **codés**
  (contrat : `engine/messagerie/README.md`, « Compte supprimé »). Le serveur répond 401 `supprime` au téléphone d'un compte supprimé, et 401 `effacer` à un téléphone déconnecté
  ou remplacé, qui n'efface rien chez les autres, comme un compte banni. L'ordre est un message chiffré (`adieu`) dans chaque conversation de chaque identité : ni le serveur ni un
  tiers ne peut l'écrire. Il n'efface que ce que la personne partie a écrit ; ce que l'autre a écrit reste jusqu'à son heure, « Conversation terminée ». Refait jusqu'à 7 jours, aussi
  après un arrêt de l'app. Reste possible : un serveur malveillant qui répond `supprime` à tort fait partir l'ordre ; les dépôts, tous ensemble, lui disent quelles boîtes sont sans
  doute à une même personne, comme les connexions ouvertes ensemble le font déjà.
- **D42-237, historique d'appels** : 30 jours sur le téléphone (décision du propriétaire, 30 décembre 2026 ; avant : 7 jours). Balayer une ligne la supprime aussitôt.
- **D42-238, petits dessins** (demandes du propriétaire, 30 décembre 2026) : position en direct, un repère qui émet des ondes dans l'en-tête, à la place du bandeau ; le toucher
  ouvre la carte. Répondeur : la bulle d'un vocal, son nom et sa durée au-dessus. Message système : « Message système » en étiquette sur le bord, l'important en gras, tout tient en
  deux lignes. « Hors ligne » n'est plus affiché sous un nom : « En ligne » ou « Vu… ». Site : le temps du code se voit au contour qui se vide ; aucun téléphone dessiné quand il n'y
  en a pas ; les 30 jours du nom de compte ne sont plus dits à la suppression (ils restent dans la page Confidentialité).
- **D42-239, page d'administration** (retours du propriétaire sur captures, 30 décembre 2026) : processeur, mémoire et disque de la machine entière dans la vue d'ensemble ; plus aucun plafond du
  nombre de comptes (`SHH_COMPTES_MAX` retiré ; restent les plafonds d'inscriptions par jour) ; comptes utilisés ou non ce mois ; menu à la place des onglets sur téléphone. Détail :
  `docs/conception/specs/2026-11-13-tableau-de-bord-admin-design.md`, dernière section.
- **D42-240, barre du haut, suite** (retours du propriétaire, 30 décembre 2026) : photo, icône et nom plus grands, tout en blanc, plus près de l'encoche. Le temps est dans une
  pastille posée sur le bord du bas : ce qui reste du vocal, ou la durée de l'appel. Appel réduit, appel reçu et vocal : mêmes tailles.
- **D42-241, une couleur par identité** (idée du propriétaire, 30 décembre 2026) : autour de sa photo, et sur ses messages non lus. Dans la barre du bas, une pastille par autre
  identité (deux au plus) au lieu d'un seul total. Donnée par l'app, différente pour chacune ; elle reste dans le coffre de l'app : ni le serveur ni les contacts ne la connaissent.
- **D42-242, messages système** (retours du propriétaire, 30 décembre 2026) : plus d'étiquette « Message système » ; la forme suffit : au milieu, une icône, jamais de photo ni
  d'heure de message, donc une personne ne peut pas l'imiter. Une croix l'efface, chez soi seulement. Sans croix : ce qui demande une décision ou touche à la sécurité (téléphone
  changé, personne à reconfirmer).
- **D42-243, carte d'une personne** (demande du propriétaire, 30 décembre 2026) : le nom des rues, elle et moi sur la carte, son adresse et « à 1,2 km de toi ». Mon point et la
  distance sont calculés sur mon téléphone, sans rien envoyer. L'adresse est cherchée dans la carte déjà reçue, sur le téléphone, jamais demandée à un service : le numéro n'est
  dit que si la carte le connaît et si la position est assez précise, sinon la rue seule. Le repère est dans la bulle du nom, sur la ligne du bas.
- **D42-244, balayer un appel** (demande du propriétaire, 30 décembre 2026) : un peu, le bouton « Supprimer » reste affiché ; jusqu'au bout, la ligne part. « Annuler » dans les deux
  cas.
- **D42-245, « Mon compte »** (retours du propriétaire, 30 décembre 2026) : tout message court s'affiche en haut, au milieu, comme dans l'app. Le code n'a plus de contour : la pastille du
  temps se vide. Suppression en trois lignes : compte et passkeys, toutes tes données, tes messages chez les autres.
- **D42-246, barres, carte, appels, couleurs** (retours du propriétaire, 30 décembre 2026) : vocal, appel réduit et appel reçu font la même hauteur partout ; décrocher à gauche,
  raccrocher à droite ; le temps est sous le nom (remplace la pastille de D42-240), et une ligne qui avance dit où en est le vocal. La carte montre tout ce que ses données
  contiennent (rues, numéros, parcs, cours d'eau, gares, commerces utiles). Chaque appel est sur son fond ; le supprimer ne dit rien, donc plus d'« Annuler » (D42-244). La couleur
  d'une identité se choisit parmi huit ; prise par une autre, les deux s'échangent. Les non lus des autres identités sont à droite de la photo, jamais dessus. Fermer un message
  système ne l'efface que chez soi.
- **D42-247, laissez-passer d'une heure, comment** (30 décembre 2026 ; applique D42-228 ; serveur et moteur **codés** ; détail et mesures :
  `docs/conception/specs/2026-12-31-laissez-passer-design.md`) : un jeton anonyme par identité, présenté en premier sur sa connexion, puis renouvelé dessus.
  - **La clé change toutes les demi-heures** et vaut une heure (D42-228 disait « chaque heure ») : sinon tous les téléphones renouvelleraient à la même seconde. La promesse tient :
    plus aucun accès une heure au plus après la déconnexion.
  - Toujours 6 jetons par demande : le serveur ne sait pas combien d'identités a la personne. Il annonce les clés à chaque connexion, et l'app les compare avant de rien présenter.
  - **Gardés sur l'appareil** avec la réserve de jetons, effacés par « Se déconnecter » : une app réveillée par une notification ouvre sa connexion aussitôt.
  - **Un appel ne se coupe jamais pour cela** : il tient tant que le lien direct tient. Un fichier ouvert garde ses 6 h.
  - **Compte supprimé** : son téléphone reçoit 6 lots en tout, le temps d'effacer ses messages chez ses contacts (D42-236).
- **D42-248, Google Maps** (décision du propriétaire, 31 décembre 2026 ; remplace la carte servie par notre serveur, D42-243 et D42-246) : la carte de l'app est celle de Google, sur
  iPhone comme sur Android ; rien à stocker sur le serveur. Rues, numéros, parcs et cours d'eau écrits ; un lieu est un point sans nom, son vrai nom s'affiche au toucher. Moi, je suis
  une flèche bleue tournée dans le sens de la marche. « Y aller » guide dans l'app, sans en sortir : la route suivie sur les rues, le prochain virage et la distance. « Trajet » montre
  la route de la personne des 72 dernières heures, si elle la partage.
  - **Limites, à dire dans la page Confidentialité** : Google voit l'adresse IP, un identifiant propre à son module et la zone affichée, donc à peu près où se trouve la personne
    regardée ; jamais son nom, son compte ni la conversation. Le module n'est chargé que quand une carte s'ouvre, jamais au lancement. L'adresse écrite d'une personne demande d'envoyer son
    point exact à un service : seulement carte ouverte.
  - **Guidage** : Google reçoit en plus le départ et l'arrivée, à l'appui sur « Y aller » seulement. Deux voies : l'itinéraire seul (Routes API, 10 000 gratuits par mois, puis environ 5 $
    les 1 000), dessiné par nous, ou le module de guidage vocal de Google (Navigation SDK, 1 000 destinations gratuites par mois, prix au-delà à vérifier). On part sur la première.
  - **À vérifier** : prix de la carte et de la recherche d'adresse, points sans nom mais touchables, téléphones Android sans services Google. Le site n'est pas touché (aucune ressource
    tierce).
- **D42-249, suppression d'une seule identité** (décision du propriétaire, 31 décembre 2026) : chez soi, toute la discussion part aussitôt. Chez le contact, rien ne part d'un coup : les
  messages reçus s'effacent à la fin de leur minuteur, et il garde les siens. Remplace l'effacement entier par `fin`. La suppression du compte ne change pas (`adieu`, D42-236).
  Limite : une identité supprimée avant le compte est déjà partie ; ses messages finissent chez le contact à leur heure, 7 jours au plus sans être vus, même si le compte est supprimé ensuite.
- **D42-250, téléphone sans réseau** (décision du propriétaire, 31 décembre 2026, tranche D42-225 contre D42-228) : un téléphone qui a reçu la demande de déconnexion s'efface seul au bout de
  24 h, même sans réseau. Limite : une demande annulée entre-temps sur le site ne l'arrête pas ; un téléphone coupé avant la demande ne la reçoit pas.
- **D42-251, 24 h sans réseau : compte déconnecté** (décision du propriétaire, 31 décembre 2026 ; couvre le téléphone mis en mode avion avant la demande) : un téléphone resté 24 h sans
  joindre le serveur déconnecte le compte de ce téléphone (le compte, lui, reste ouvert). Plus rien n'est lisible ni ouvrable ; les messages restent, chiffrés. Au retour du réseau, le serveur est interrogé d'abord : effacement demandé, tout
  part ; sinon la passkey rouvre tout.
  - La clé locale ne doit plus être lisible sans la passkey (enveloppée par sa sortie PRF) : un simple écran de verrou ne suffit pas.
    Fait dans le moteur (31 décembre 2026) : clé du contenu scellée par la clé du compte, que la passkey ou la clé de récupération rouvre. Passkey sans PRF : clé de récupération
    à chaque fois.
  - 24 h comptées téléphone allumé, veille comprise, jamais par la date : la reculer ne prolonge rien. Heure inconnue : fermé.
  - **Limites** : 24 h de lecture possible pour un voleur qui a aussi le code du téléphone ; plus de lecture hors ligne au-delà de 24 h (avion, montagne, étranger sans forfait) ; une app
    modifiée sur un téléphone déjà déverrouillé peut ignorer la règle. Compte fermé, ni message ni appel n'arrive avant la passkey. Le mode sans réseau prévu plus tard (entre téléphones
    proches) s'arrêterait aussi au bout de 24 h : à revoir à ce moment-là.
- **D42-252, aucune demande de contact ne s'accepte toute seule** (décision du propriétaire, 31 décembre 2026) : ni après un refus, ni quand deux demandes se croisent, et sans
  notion de durée. Bob a refusé Alice puis lui demande : elle voit une demande ordinaire, à accepter ou refuser ; acceptée, la sienne restée sans réponse disparaît. Demandes
  croisées : chacun voit celle de l'autre, un seul geste suffit ; les deux acceptent à la fois : une seule conversation reste, la même des deux côtés, sans message perdu.
  Bob tape le nom d'Alice dont la demande l'attend : l'app ouvre cette demande.
  - **Limite** : un refus n'est jamais dit ; Alice peut le deviner si Bob lui demande ensuite.
- **D42-253, la photo du profil se voit avec le pseudo dans une demande de contact** (décision du propriétaire, 31 décembre 2026) : une demande que j'envoie montre ma photo à
  son destinataire ; s'il accepte, je reçois la sienne, et chaque changement va aux contacts. Redimensionner suffit, sans trop compresser : l'app fait une vignette de 128 points
  de côté, qualité 90, et ne baisse la qualité que si elle dépasse la place (3,0 à 6,7 Ko mesurés sur quatre photos en WebP). Le moteur borne seulement les octets : 7 500 au plus
  (8 798 restent dans une demande avec un message de 200 lettres accentuées), JPEG ou WebP, sinon l'image est ignorée et la demande reste. L'app redessine l'image reçue.
  - Chaque identité montre sa seule photo, jamais celle d'une autre. Le serveur ne voit aucune photo.
  - **Limite** : qui reçoit une demande garde la photo s'il le veut, même s'il refuse.
- **D42-254, carte, suite** (retours du propriétaire, 31 décembre 2026) : moi, c'est ma photo cerclée de bleu, dans une petite goutte dont la pointe tourne avec la boussole du téléphone (lue sur place, jamais envoyée) (la flèche seule de D42-248 est remplacée ;
  choisi le 31 décembre). Un seul bouton de fermeture, en haut à droite, dans toutes les vues plein écran ; « Arrêter » finit le guidage. L'itinéraire et le trajet suivent les rues.
  - **Trajet** : 1 h, 6 h, 24 h ou 72 h. Tant que la position est partagée, le téléphone garde toujours les 72 dernières heures, jamais plus ; choisir moins ne fait que montrer moins. Il s'ouvre sur 24 h. L'aller et le retour font deux traits, des chevrons et une onde donnent le sens ; la lecture repart du début, jusqu'à 8×.
  - **Ordre** : les flèches avancent dans le sens de la marche, la photo du proche, avec sa pointe, parcourt le chemin d'elle-même du départ à l'arrivée ; bleu pâle sans flèche, ce qui n'est pas encore parcouru.
  - **Pauses** : le trait lui-même se colore, orange clair, orange ou rouge. Un point : la personne n'a pas bougé ; un bout de trait : elle a tourné sur place. Durée et heures dans une petite bulle à côté,
    posée là où elle cache le moins le chemin. À pied, en courant, à vélo : dès 2, 10 et 30 min. En véhicule (voiture, moto, bus, tram, train) : dès 5, 15 et 45 min, pour ne pas compter feux rouges et stations.
    Garé puis reparti à pied, la pause finit au premier pas. Le contour de la photo prend la même couleur pendant la pause ; vert à l'arrivée. Mode déduit de la vitesse et des capteurs, donc approximatif.
  - **Trajets enregistrés** : vingt au plus, jamais supprimés par l'app, seulement par la personne. Un seul envoi, deux fichiers faits des mêmes données : PDF à lire (police) et GPX (app de cartes, relu par Shhgone) ; l'app avertit qu'ils ne sont plus chiffrés.
  - **Ondes autour d'une personne** : une par position reçue ; plus de position, plus d'onde.
  - **Trajet enregistré** : visible de la seule personne qui l'enregistre. La personne suivie voit une seule ligne, « a regardé », qui devient « a regardé et enregistré » : le garder au-delà de 72 h change ce qu'on lui a promis.
  - **Consultation** : regarder la position ou le trajet écrit un message système chez la personne regardée, avec une notification (applique D42-171).
  - **Prix** : c'est l'éditeur qui paie Google, pas l'utilisateur. Routes API : 10 000 itinéraires gratuits par mois, puis environ 5 $ les 1 000 (à revérifier avant l'ouverture).
- **D42-255, tout message système prévient** (demande du propriétaire, 31 décembre 2026 ; complète D42-163, qui l'écrivait seulement dans la conversation) : app fermée, une notification du téléphone ; app ouverte ailleurs, une
  bulle tout en haut de l'écran, qui descend dessous pour que rien ne soit caché ; discussion ouverte, la ligne seule. Dans la liste, la discussion prend un fond et une pastille jaune d'or au lieu du bleu des messages ; cette couleur n'est jamais proposée pour une identité. La notification suit le réglage d'affichage (nom, ou
  « Shhgone » seul). Mon propre geste ne prévient pas. Une discussion en sourdine ne tait pas ce qui touche à la sécurité (téléphone changé, position regardée).
- **D42-256, membres de mes groupes hors contacts** (demande du propriétaire, 31 décembre 2026) : on peut écrire à quelqu'un d'un groupe commun sans l'avoir en contact. Une barre fine, toujours en haut de la discussion, dit le groupe commun et porte « Ajouter » et « Bloquer ».
  Réglage « Membres de groupes » : tout, messages (défaut proposé), rien. Dans un canal, les membres ne se voient pas : seuls les administrateurs y sont joignables.
  - À concevoir avec les groupes : c'est l'app du destinataire qui filtre, car le serveur ne sait pas qui est dans quel groupe ; il borne seulement le nombre de messages non demandés par jour. Mode strict : personne.
  - **Codé le 1er janvier 2027, première partie** : un membre est cherché par le pseudo qu'il dit dans le groupe (`ChercherMembre`), l'annuaire
    doit rendre son `IK` du groupe, puis la demande ordinaire part, avec son premier message. Chez lui, `groupes_communs` dit le
    groupe. Rien de neuf pour le serveur : 50 demandes par jour et par compte, un jeton anonyme chacune. Qui ne se trouve pas par son nom ne reçoit rien.
    Une app modifiée ne peut pas se dire membre : l'app qui reçoit compare elle-même l'`IK` de la demande à celles du groupe.
  - **À décider par le propriétaire** : la discussion s'ouvre-t-elle avant « Ajouter » ? D42-252 (aucune demande ne s'accepte toute seule) et
    l'anti-objectif de la conception (« un inconnu peut écrire sans que sa demande ait été acceptée ») disent non. Proposé : le premier message
    se lit dans la demande, « Ajouter » ouvre la suite. Le réglage « Membres de groupes » n'aurait alors plus d'objet, « Qui peut me trouver » suffit :
    filtrer les seuls membres de groupes laisserait passer les mêmes personnes par la recherche.
- **D42-257, effacement et taille des fichiers** (rappel du propriétaire, 31 décembre 2026 ; remplace, dans la conception de la messagerie §9, « vidéos et documents effacés dès qu'ils sont vus ») :
  - **Messages, photos, vocaux et vidéos** : la même règle, le minuteur de la conversation.
  - **Fichiers** : 24 h au plus au serveur, quel que soit le minuteur ; effacés du serveur dès que le téléphone qui les reçoit les a écrits et vérifiés en entier. Un seul téléchargement : ensuite, il faut les renvoyer.
  - **Où** (précisé par le propriétaire le 31 décembre) : le dossier Téléchargements, sur Android comme sur iPhone. Un iPhone n'y laisse pas écrire une app sans accord : au premier fichier, il
    demande une fois de choisir ce dossier, et l'app garde l'autorisation. Refus : dossier Shhgone de l'app Fichiers. À vérifier sur un vrai iPhone. Pas de réglage dans l'app.
  - **Codé le 31 décembre 2026** (serveur et moteur) : une photo, un vocal ou une vidéo non reçus attendent 7 jours, comme leur message ; un document, 24 h. L'app le dit à la création (1 ou 7 jours) ; le serveur apprend donc
    si c'est un document, rien d'autre.
  - **Plus dans l'abonnement, à confirmer** : 10 Go en attente au lieu de 5. Un abonné qui remplit tout coûte environ 1,20 € de disque par mois sur 2,48 € reçus ; 20 Go en coûteraient presque tout.
- **D42-258, « Hors ligne depuis »** (demande du propriétaire, 31 décembre 2026 ; revient sur le « plus affiché » du même jour) : trois états. « En ligne ». « Vu il y a 30 min » : l'app n'est pas ouverte, mais le compte est
  connecté sur un téléphone. « Hors ligne depuis le 28 décembre » : le compte n'est connecté nulle part.
  - **Déconnexion voulue** : l'app le dit à ses contacts, chiffré, avant de partir.
  - **App supprimée, téléphone éteint ou coupé** : elle ne peut plus rien dire. Le serveur donne alors, dans une conversation, le dernier jour où l'autre lecteur s'est présenté ; au-delà de 24 h, D42-251 a
    déconnecté ce téléphone, donc « hors ligne » est vrai. Le serveur n'apprend rien de neuf : il voit déjà ces passages, boîte par boîte, sans savoir de quel compte. Il garde le jour, jamais l'heure.
  - Même réglage que « En ligne », dans les deux sens ; rien pour une personne bloquée. Seuls les contacts le voient.
  - **Limites** : jusqu'à 24 h de retard ; app supprimée et téléphone éteint se ressemblent. À prouver sur de vrais iPhone : une app jamais ouverte doit joindre le serveur au moins une fois par jour, sinon
    D42-251 la déconnecte à tort.
- **D42-259, passkey qui ne suffit pas seule** (demande du propriétaire, 31 décembre 2026) : pas de liste de modèles, elle vieillirait. À la création et à chaque connexion, l'app regarde si la passkey a rendu de quoi ouvrir les
  données : si oui, la clé de récupération n'est jamais demandée ; sinon l'app le dit tout de suite et la demande après la passkey.
- **D42-164, rappel** : l'ancien téléphone donne les messages au nouveau par un code à choisir, sans QR.
- **D42-260, se cacher prend effet tout de suite** (demande du propriétaire, 31 décembre 2026) : couper « En ligne », « écrit… », sa position, être trouvable ou activer le mode strict est appliqué aussitôt sur le téléphone, puis dit
  aux contacts connectés et au serveur dans la même seconde. Sans réseau, l'app n'envoie plus rien et prévient dès le retour. Un contact hors ligne garde sa dernière information jusqu'à son retour.
  - **Mode strict** : coupé au départ. Activé, tout ce qui montre quelque chose de la personne est coupé et grisé. « Accepter avant d'entrer » et « Protéger mon adresse IP dans les appels » s'allument, mais restent
    libres : curseur bleu, jamais grisé. Coupé, chacun retrouve sa valeur d'avant.
- **D42-261, cadrer sa photo** (demande du propriétaire, 31 décembre 2026) : après le choix, la photo se glisse et s'agrandit dans un cadre qui a la forme exacte du logo, le reste de l'image visible autour, sans vide possible. Seul le carré cadré est gardé et envoyé, sans date, lieu ni modèle d'appareil.
- **Compteurs** : 99 au plus, partout (remplace 999 dans les discussions).
- **D42-262, trajet utile pour retrouver quelqu'un** (demande du propriétaire, 31 décembre 2026) : à chaque point, le téléphone suivi note l'heure, la position et sa précision, la vitesse, l'altitude, la batterie (en charge ou non),
  le réseau (aucun ou présent) et la direction de sa boussole. « Étapes » en donne la liste : quoi, où, de quelle heure à quelle heure, batterie, coupures.
  - **Sans réseau** : le chemin est gardé sur le téléphone suivi et envoyé au retour du réseau ; il se montre en gris. Sans GPS non plus (tunnel) : rien n'est inventé, le tronçon est en pointillé.
  - **Dernier signe** : heure, lieu, batterie et raison quand elle est connue (batterie presque vide, partage arrêté par la personne, plus de réseau). Batterie sous 5 % : la position part une dernière fois.
  - **Boussole** : lissée ; seule une direction tenue se montre. Elle dit où est tourné le téléphone, pas le regard ; téléphone en poche ou posé, elle ne dit rien.
  - **Confidentialité** : ces données suivent la règle du trajet : chiffrées de bout en bout, 72 h, vues des seuls proches choisis, la personne suivie sait ce qui est montré et peut arrêter. Jamais le nom d'un réseau Wi-Fi.
  - **L'heure avance avec le lieu** : pendant la lecture, le panneau dit à chaque instant l'heure, l'adresse, le moyen de déplacement et la vitesse, arrêts compris.
  - **Batterie** : celle du téléphone suivi, lue par l'app sur ce téléphone et jointe à la position ; à côté, le nom de la personne. Un iPhone peut l'arrondir à 5 % près. Réseau : son type seulement, sans barres, car un iPhone ne donne pas la force du signal aux apps.
  - **Moyen de déplacement** : capteurs de mouvement du système, vitesse, puis plan (routes, voies ferrées, arrêts). La boussole ne donne que la direction. En cas de doute, « En déplacement », jamais un moyen inventé.
  - **Envois** (demande du propriétaire, 31 décembre 2026) : en mouvement, un paquet toutes les 15 min environ ; immobile, rien ; tout de suite quand un proche ouvre le trajet et que le téléphone a du réseau. L'heure
    d'envoi varie un peu, pour ne pas dessiner la journée. Départs et arrivées sont trouvés seuls, partout : les endroits enregistrés ne changent pas le nombre d'envois.
  - **Batterie, estimation à mesurer** : environ 1 % par jour presque sans bouger, 2 à 4 % avec une à deux heures de déplacement, 5 à 8 % avec quatre à cinq heures de route. En continu : plusieurs dizaines de %, écarté.
  - **Partage** : position en direct et trajet de 72 h se partagent avec le groupe Famille entier, pas personne par personne.
  - **« Dire quand j'arrive »** : autant d'endroits nommés que voulu (Maison et Travail proposés), chacun avec son interrupteur, chiffrés, jamais lus par le serveur. Un iPhone n'en surveille que 20 à la fois par
    app : l'app lui donne les plus proches.
  - **« Me localiser en urgence »** remplace le nom « En cas de danger ». **Derniers mètres** : Bluetooth seul, qui dit si on se rapproche ; ni direction ni mètres (UWB écarté pour l'instant : trop complexe).
  - **À prouver sur de vrais téléphones** : boussole app fermée et ce que tout cela coûte en batterie. Le PDF aide une enquête ; il ne prouve rien à lui seul.
- **D42-263, deux messages différents** (demande du propriétaire, 31 décembre 2026) : « A regardé ta position » (où je suis) et « A regardé ton trajet » (où je suis passé), chacun avec son icône, dans la discussion et la notification.
  - **Bulle en haut** (remplace, dans D42-255, l'écran qui descend) : elle se pose par-dessus, sans rien déplacer, 4 s ; « Trajet de… » sur la carte, 3 s. Un glissement vers le haut les enlève. Les titres montent au ras de l'encoche.
- **D42-264, QR et lien toujours neufs** (demande du propriétaire, 31 décembre 2026 ; change D42-214) : un nouveau à chaque ouverture de « Mon profil », un seul usage.
  - **QR** : il change seul chaque minute tant que l'écran est ouvert. Celui d'avant marche encore une minute s'il n'a pas servi (qui vient de le scanner n'est pas coupé) : 2 min au plus par QR, deux à la fois. Codé le 31 décembre
    (serveur et moteur).
  - **Lien** : 24 h, une seule personne, jamais « vérifié » (un lien se transfère). Codé le 31 décembre (serveur et moteur). Il sert à se faire ajouter par
    quelqu'un qui n'est pas à côté. Le serveur ne garde que l'empreinte d'un jeton, avec la boîte et l'heure de fin arrondie à l'heure suivante (24 à 25 h) ; dix liens en attente par boîte, le plus
    ancien cède la place. Forme du lien : D42-282.
  - **Limites du lien** : il est usé dès qu'il est ouvert, même si la demande n'est jamais envoyée ou si la réponse se perd (il faut en redemander un) ; envoyé, il se coupe depuis « Suis-je trouvable ? » (D42-282) ; qui
    l'intercepte avant la bonne personne peut demander un contact à sa place, que la personne reste libre de refuser.
  - Ils marchent même introuvable et en mode strict : c'est la personne qui choisit à qui les donner.
- **Mode strict, précision** : il ne ferme pas les groupes. Seuls les contacts peuvent inviter, et la personne accepte avant d'entrer, sauf si elle coupe elle-même ce réglage.
- **D42-265, retours sur la maquette** (demande du propriétaire, 31 décembre 2026 ; liste point par point : `docs/suivi/2026-12-31-retours-maquette.md`) :
  - **Notifications** (mots de D42-189) : « Le nom et le message », « Le nom seulement » (au départ), « Ni nom ni message ». « Ne pas déranger » suit le téléphone au départ.
  - **Photo et nom** : plus de réglage à part. Trouvable, ils se voient ; introuvable, tout est caché.
  - **Mes données** (ancien « Compte ») s'ouvre avec Face ID. La clé de récupération ne se réaffiche jamais ; elle se change, et l'ancienne ne marche plus. « Se déconnecter » passe dans Réglages.
  - **Tout effacer** garde le compte, les contacts et les trajets enregistrés.
  - **Groupes** : un membre invite ses contacts ou donne un lien (24 h, une personne) ; un administrateur accepte chaque entrée. Un membre voit les réglages sans pouvoir les changer.
  - **Appel quitté** : rien ne propose de le rejoindre ; il faut être rappelé. Un appel vidéo ouvre la caméra dès le départ.
  - **Position dans une discussion** : « En direct », jusqu'à l'arrêt par la personne, ou « Ce lieu seulement ».
  - **Me localiser en urgence** allume d'office la position en direct et le trajet pour les personnes choisies.
  - **« En route »** ne donne plus d'heure d'arrivée : l'app ne connaît pas la destination.
- **D42-266, ouverture de l'app** (31 décembre 2026 ; choix fait pour le propriétaire, qui hésitait, à confirmer à l'usage) : le signe se trace, monte en haut, puis la photo, le nom et le visage de Face ID arrivent. Reconnu, la photo apparaît dans son onglet, sans traverser l'écran (D42-270), et les discussions sont déjà là. Sans verrou, le signe seul, moins d'une seconde. La toute première fois, le point écrit « Shhgone ». Face ID part tout seul. Si le téléphone réduit les animations, aucune n'est jouée. Dans l'app réelle, l'animation n'attend jamais : Face ID est demandé tout de suite et une reconnaissance rapide passe directement à la fin.
- **D42-267, tout fermer** (demande du propriétaire, 31 décembre 2026 : retours P3 ; codé le même jour, serveur, site et panneau) :
  - Commande : carte « Maintenance » du panneau (message de 120 caractères au plus et heure de retour, facultatifs, deux appuis), ou `shhdrop admin fermer` et `ouvrir` par SSH. Rien ne rouvre tout seul. L'état est un fichier du dossier de données (`ferme`) : il survit à un redémarrage ; abîmé, il ferme quand même, sans message.
  - Serveur : toute l'API répond 503 `closed`, sauf `GET /api/status`, qui porte `ferme: { texte, retour }` (absent : ouvert ; `retour` 0 : pas d'heure). Les connexions des téléphones se ferment en 5 secondes environ (1001). Une app modifiée n'obtient rien de plus.
  - App (écran à faire avec l'interface) : montrer l'écran « Maintenance en cours » avec le message, ou « Nous revenons vite. Les messages sont gardés. » Les discussions déjà sur le téléphone restent lisibles, rien n'est effacé.
  - Moteur (fait le 1er janvier 2027, `maintenance.rs`) : sur 503 `closed` ou une connexion refusée, il lit `GET /api/status` ; seul cet état ferme ou rouvre, donc ni une panne, ni une surcharge, ni une pause d'une fonction (autres 503) ne passent pour une maintenance. Fermé, il relit l'état toutes les 20 à 40 secondes, tirées au hasard pour que les téléphones ne reviennent pas tous ensemble ; rouvert, tout reprend sans relancer l'app, et un message écrit pendant la fermeture part une seule fois. Mesuré contre le vrai serveur : 2 requêtes par minute et par téléphone pendant la fermeture, plus les essais de connexion (1 seconde, puis jusqu'à 60). Une app modifiée peut lire l'état plus souvent : cette route publique garde sa limite par adresse, et rien d'autre ne répond. Limites : l'écran peut rester jusqu'à 40 secondes après la réouverture ; sur un réseau instable, la fermeture peut n'être dite qu'après 30 secondes.
  - Site : le même écran à la place de l'accueil et du compte ; les pages d'information et légales restent ouvertes.
  - Limites : l'appel à l'aide et la position s'arrêtent aussi ; un appel en cours peut continuer (4 h au plus) ; les effacements prévus par le serveur continuent. Le message est affiché tel quel, sans traduction.
- **D42-268, sixième série de retouches du propriétaire (31 décembre 2026)**, visibles dans la maquette `lagon` :
  - **Mes listes** : dans Discussions, chacun crée ses listes (10 au plus, 20 lettres) et y range personnes et groupes. La
    barre glisse ; chaque liste porte son nombre de non lus, et ce qui dépasse s'annonce au bord. Elles vivent dans le
    coffre chiffré : ni le serveur ni les personnes rangées ne les connaissent. Moteur : D42-281.
  - **Carte par groupes** (Famille, Amis… 5 groupes, 20 personnes chacun) : chaque groupe a ses réglages (position en
    direct, trajet de 72 h, arrivées, qui peut me chercher). Tout est éteint au départ. Chacun accepte d'entrer. Deux
    groupes différents ne se voient pas. L'appel à l'aide va toujours à la famille. Dans le moteur : un groupe chiffré
    par groupe de carte, donc après les groupes (D42-256).
  - **Qui peut me chercher** remplace « Me localiser en urgence » : trois étapes dites simplement, la marque « Peut te
    chercher » sous la personne, et un essai qui montre ce qu'elle verra. Seules les personnes choisies reçoivent alors
    position et trajet ; les réglages du groupe ne changent plus (avant : ils s'allumaient pour tous).
  - **Modifier une photo ou une vidéo prise dans l'app**, avant l'envoi : rogner, dessiner, écrire, flouter ; pour une
    vidéo, couper, enlever le son, dessiner, écrire. Revient sur « aucune retouche dans l'app » (14 décembre). Jamais pour une
    photo du téléphone. Tout se fait sur l'appareil, l'image envoyée est refaite (le flou remplace les pixels, aucune
    vignette de l'original). Une prise modifiée perd « Prise à l'instant ». Limite : un flou cache un visage à l'œil,
    il ne garantit pas l'anonymat (lieu, vêtements, voix).
  - **Confidentialité** : « Qui peut m'ajouter », « Qui peut m'inviter », « Qui peut m'écrire à part » ; « Tout le monde »
    toujours en premier. En mode strict, les réglages bloqués sont gris et disent pourquoi.
  - **Appels** : sens de l'appel en couleur et en toutes lettres, filtre « Tous / Manqués » ; écran d'appel clair en thème
    clair, sombre dès qu'il y a une image.
- **D42-269, appareil photo, enregistrement d'appel, Moments** (demandes du propriétaire, 31 décembre 2026), dans la maquette `lagon` :
  - **Appareil photo** : flash (il reste allumé pour filmer), dernières photos et vidéos du téléphone au-dessus du
    déclencheur, bouton vers toutes. Ce qui vient du téléphone part sans « Prise à l'instant » et ne se modifie pas dans
    l'app. Le sélecteur est celui du système, intégré à l'écran : l'app n'a pas accès à la galerie, seulement à ce qui est
    choisi (à prouver sur iPhone et Android). Un mot peut accompagner l'image. Écartés : note vidéo, GIF, autocollants, filtres.
  - **Enregistrer un appel** (remplace le « non » de `docs/recherche/Concurrents, ce qui nous manque.md`) : **l'accord préalable
    est retiré le même jour, voir D42-270**. L'autre accepte d'abord, un son part chez tous, un signal rouge reste affiché, chacun peut arrêter. Rangé sur la ligne de
    l'appel, chiffré, chez chacun ; rien sur le serveur. À plusieurs, tous acceptent ; une personne qui entre ensuite
    suspend l'enregistrement jusqu'à son accord. L'accord est plus strict que l'avertissement demandé, parce que la loi
    protège les paroles privées et que d'autres pays exigent l'accord de tous (à confirmer par le juriste). Limite : une app
    modifiée ou un second téléphone peut enregistrer en cachette, aucune app ne l'empêche.
  - **Moments** (nos stories) : photo ou vidéo de 24 h, adressée à chaque fois à tous mes contacts ou à une de mes listes.
    En haut des Contacts, sans pastille ni notification. Aucun compteur public ; seul l'auteur voit qui a regardé. On répond
    dans la discussion. Techniquement, un fichier chiffré une fois et sa clé envoyée à chacun comme un message : le serveur
    ne sait pas que c'est un Moment. Limites : le serveur voit la taille et le nombre d'envois ; une capture reste possible.
- **D42-270, huitième série de retours** (demandes du propriétaire, 31 décembre 2026), dans la maquette `lagon` :
  - **Position** : une seule notion, « Ma position partagée », toujours à jour, avec des personnes une par une, quel que
    soit le groupe de la carte ; on enlève quelqu'un en balayant sa ligne. Qui ne partage pas n'apparaît ni sur la carte ni
    dans sa liste. Sous le nom : l'adresse et l'heure de réception. Le trajet de 72 h reste un choix par groupe.
  - **Chercher en danger** : la personne que j'autorise reçoit une notification et une ligne dans la discussion.
  - **Rendez-vous sûr** (complète D42-158) : dès l'acceptation, la personne qui veille voit ma position et peut me
    chercher ; à la fin, chacun retrouve exactement ce qu'il avait avant. Dans un groupe : celle qui accepte seulement.
  - **Enregistrer un appel** (remplace l'accord de D42-269, choix du propriétaire) : commence tout de suite ; un son
    distinctif et « L'appel est enregistré » à l'écran chez les autres, pendant tout l'enregistrement. Qui refuse
    raccroche. L'app de celui qui enregistre envoie le signal ; une app modifiée peut ne pas l'envoyer, rien ne l'empêche.
    Risque légal : l'article 226-1 du Code pénal présume l'accord quand c'est fait au vu et au su de la personne sans
    qu'elle s'y oppose ; d'autres pays exigent l'accord de tous. À faire confirmer par le juriste avant la sortie.
  - **Appels** : filtres Tous, Manqués, Enregistrés ; appeler vite ; fiche par personne avec tout l'historique et les
    enregistrements. Le nombre de manqués s'en va dès qu'ils ont été vus.
  - **Photo modifiée** : « Prise à l'instant » reste, avec « Modifiée » écrit sur l'image. **Flou** : un rond tracé au doigt,
    ou les visages trouvés sur le téléphone ; aucune image n'en sort. Une détection peut manquer un visage : on vérifie.
  - **Vidéo** : toute la pellicule en haut, toujours visible. **Ma voix** : un interrupteur, puis la voix, pour les appels,
    les vocaux et les vidéos ; l'autre voit « Voix modifiée ».
  - **Trajet** : pendant la lecture, le trait s'efface derrière la personne ; à l'arrêt et dans les fichiers, tout y est.
  - **Catégories** (nom choisi pour les listes de discussions) : « Conversations » et « Groupes » se suppriment, « Toutes »
    reste. **Ne pas déranger** : plus « Mes heures ». Une heure fixée s'affiche en compte à rebours réel.
  - **Réglages** : la valeur s'écrit sous le titre. **Confort** payé : plus de prix ni d'offre, mais ce qu'on peut faire ;
    l'abonnement est rangé dans Compte.
- **D42-271, neuvième série de retours** (demandes du propriétaire, 31 décembre 2026), dans la maquette `lagon` :
  - **Nommer** un vocal ou un appel enregistré (40 lettres) : le nom reste chez moi, chiffré avec la discussion ; ni l'autre
    ni le serveur ne le voient. Pour un vocal, c'est la ligne « Nommer » du menu du message.
  - **Refuser un enregistrement** (ajout à D42-270, proposé, à confirmer par le propriétaire) : l'autre a un bouton
    « Refuser » ; l'enregistrement s'arrête et s'efface, l'appel continue. Raison : l'article 226-1 du Code pénal présume
    l'accord seulement si la personne pouvait s'y opposer. Où la loi exige l'accord de tous (Allemagne), il faudra le demander
    avant, ou fermer la fonction : à trancher avec le juriste. L'app de celui qui enregistre obéit au refus ; une app
    modifiée peut l'ignorer, rien ne l'empêche.
  - **Flou** : le doigt trace la forme, en pointillés ; le flou se pose quand le tour est fermé. Un tour non fermé ne fait rien.
  - **Dernier signe de vie** : vers 5 % de batterie, le téléphone envoie sa position une dernière fois, seulement à ceux qui la
    voient déjà ou qui peuvent me chercher, par le même chemin chiffré. La carte montre alors le point en gris, « Téléphone
    éteint », l'heure et la batterie. Rien si le téléphone est éteint d'un coup ou sans réseau : le point reste le dernier reçu.
  - **Numériser un document** : refusé, trop compliqué pour ce que ça apporte.
  - **Fiche d'une personne** : la même partout (photo centrée dans un cadre, gestes, puis réglages en cartes).
  - **Faille corrigée dans la maquette** : le nom d'un groupe était écrit tel quel dans la page, un nom piégé pouvait lancer
    du code. Pour l'app réelle : tout texte venu d'une personne (nom, nom de groupe, légende, nom d'enregistrement) est
    affiché comme du texte, jamais interprété.
- **D42-272, dixième série de retours** (demandes du propriétaire, 31 décembre 2026), dans la maquette `lagon` :
  - **Refuser un enregistrement** (confirme D42-271) : rien n'est gardé d'aucun côté, et personne ne peut relancer
    l'enregistrement pendant cet appel. Au prochain appel, c'est de nouveau possible. Une app modifiée peut l'ignorer.
  - **Appels enregistrés** : on les lit directement sur leur ligne, avec une barre et le temps. L'onglet montre tous les
    enregistrements, même des appels anciens.
  - **Verrouillage automatique** (remplace les deux réglages « Quand je quitte l'app » et « Si je ne touche plus l'app ») :
    un seul délai sans utiliser l'app, ouverte ou non : Immédiat, 15 min, 1 h, 6 h, Désactivé.
  - **Mots des réglages** : phrases neutres et courtes, sans tutoiement (« Demandes de contact », « Contacts uniquement »).
    Le tutoiement reste ailleurs dans l'app.
  - **Moments**, règles complètes : vus seulement par les contacts choisis, jamais par un inconnu ; 24 h, puis effacés
    partout (chez eux, sur le serveur, sur le téléphone de l'auteur) ; rien ne reste dans le compte. Contre le remplissage du
    serveur : 10 par jour, vidéo de 30 s, un seul fichier chiffré quel que soit le nombre de personnes. Le serveur ne sait
    pas que c'est un Moment : la limite de 10 est donc tenue par l'app, et le plafond d'envoi du compte, tenu par le
    serveur, arrête une app modifiée.
  - **Arrivée à un endroit** : 150 m autour de l'adresse, confirmée après 2 min sur place (passer devant en voiture ne
    prévient personne). L'app est réveillée par le système vers 200 m, puis vérifie avec le GPS. À prouver sur de vrais
    téléphones ; sans Wi-Fi allumé, l'alerte peut être en retard.
  - **Réseau en couleur** : vert, orange, rouge. Valeur donnée par le téléphone suivi, jamais estimée : niveau de signal
    sur Android ; sur iPhone, qualité de liaison (`nw_path_get_link_quality`, iOS 26). Sinon gris, type seul. À prouver.
  - **Mon lien** quitte la page du QR code et va dans Contacts.
  - **Émojis** : groupes et contenus par ordre alphabétique, sauf les visages, rangés par humeur ; en haut, 7 favoris ou
    plus utilisés ; appui long pour garder ou retirer.
  - **Catégories** : celles qui ont du nouveau sont entourées et teintées ; la flèche du bord mène à la suivante.
  - **Rechercher** (carte, trajet) : jumelles et mot écrit, pour ne plus ressembler à Face ID.
  - **Saisie** : relecture du serveur, du panneau et du site, chaque champ suivi jusqu'à son usage : aucune exécution possible trouvée.
- **D42-273, onzième série de retours** (demandes du propriétaire, 31 décembre 2026), dans la maquette `lagon` :
  - **Appels** : plus de contacts en haut. Une seule icône par ligne, au bout : téléphone ou caméra, avec une flèche qui entre ou qui
    sort ; dessous, la durée seule. Seul un appel manqué est en couleur (rouge).
  - **Enregistrés** : lecture sur la ligne, avec onde où l'on se déplace, retour et avance de 15 s, vitesse, nom, suppression.
  - **Moments** (remplace les règles de D42-269 et D42-272) : pour mes contacts (par défaut), une catégorie, ou **en public** ; effacés
    partout après 1, 3 ou 7 jours (3 par défaut, 7 au plus) ; 10 photos et 10 vidéos d'une minute par jour, limite tenue par l'app ;
    l'auteur voit qui a regardé, contacts puis hors contacts (photo, nom, nom de compte).
    **Un Moment public n'est pas secret** : sa clé est donnée à tout compte qui la demande, donc le serveur pourrait le lire. La
    fenêtre le dit. À trancher avant de le coder : exception écrite à la règle « le serveur ne voit rien », signalement et retrait
    des contenus publics (obligations d'hébergeur, règles d'Apple et de Google).
  - **Espace en ligne** : 5 Go en attente par compte, 10 Go avec Confort (confirme le point ouvert de D42-262 et de l'étude Confort).
    Compte seulement ce qui attend sur le serveur ; se libère seul.
  - **Catégories** : 8 au plus, nombre écrit ; un bouton les ouvre toutes en tuiles, avec leurs non lus.
  - **Sondage** : la fenêtre de création ressemble au sondage envoyé ; une réponse vide attend toujours en bas (6 au plus). Dans la
    discussion : cercle (une réponse) ou carré (plusieurs), barre selon la part des votants, nombre de votants.
  - **Recherche d'urgence** (remplace « Rechercher en urgence » et « Peut me chercher ») : un seul accord, dans les deux sens, valable
    quand l'autre l'a accepté, retiré des deux côtés d'un geste. Plus de bouton sur la carte ni sur le trajet : dans la fiche.
  - **Arrivée** (remplace les 150 m de D42-272) : 50 m autour de l'adresse et 2 min sur place. Si le téléphone annonce une précision
    moins bonne, le cercle s'élargit d'autant, 100 m au plus. Le réveil par le système reste large (≈ 200 m). À prouver sur de vrais téléphones.
  - **Réseau** : le nombre de barres du téléphone, sans le mot « Wi-Fi ». Android donne 0 à 4 ; l'iPhone ne donne pas ses barres aux
    apps, seulement trois niveaux de qualité (iOS 26), montrés sur la même échelle ; sinon gris.
  - **Fond d'écran** : seulement dans les conversations (à deux, groupes, canaux).
  - **Ton de l'app** (remplace « l'app dit tu ») : phrases neutres, sans tutoiement ; « vous » quand il faut s'adresser à la personne.
  - **Réglages qui se ressemblaient**, renommés : « Nouvelles demandes » (notifications), « Durée proposée aux membres » (groupe),
    « Effacement par volume », « Ma position partagée » (même nom partout).
- **D42-274 (31 décembre 2026, retours du propriétaire sur la maquette)** :
  - **Appels** : sous le nom, le sens puis la durée, séparés par un petit trait (« Entrant – 12 min »). Un enregistrement se lit sur
    une ligne : nom de la personne et nom de l'enregistrement, puis lecture, onde et durée. Dans l'historique d'une personne, le nom
    de l'enregistrement d'abord, la date ensuite ; sans nom, la date seule. « Nommer » et la corbeille remplacent le crayon.
  - **Catégories** (remplace les tuiles de D42-273) : une liste où les huit tiennent ensemble, même sur un petit téléphone. Tout se
    gère là (créer, modifier, supprimer), rien dans les réglages.
  - **Moments** : public ou contacts se choisit une fois, dans Confidentialité (« Mes contacts » par défaut, et en mode strict) ;
    chacun peut ensuite être changé. « Supprimer » n'efface que le Moment affiché. « Vu par » : tirer à droite pour écrire, à gauche
    pour ajouter ; la photo ouvre le profil, avec les Moments publics. Écrire à une personne hors contacts reste une demande soumise à
    acceptation. Passer un Moment de public à contacts ne reprend pas ce qui a déjà été vu ou copié : la clé change, le contenu est
    renvoyé aux contacts seulement (à prévoir en le codant).
  - **Espace en ligne** : messages, fichiers et Moments. Un fichier ne peut pas dépasser l'espace libre de l'expéditeur ; le serveur
    refuse l'envoi au-delà. L'offre Confort montre 5 et 10 Go côte à côte.
  - **Famille** : la fiche d'un proche a Appeler, Message et Vidéo ; son adresse, avec un plan, mène à la carte. Un endroit se crée avec
    son plan, l'adresse et des noms proposés. Les panneaux posés sur une carte sont opaques.
  - **App réelle** : commencée en Flutter 3.50.4 dans `app/`, sans aucune bibliothèque extérieure. Les écrans ne lisent qu'une source
    abstraite : une source d'essai en mémoire aujourd'hui, le moteur Rust ensuite. Aucune règle de sécurité ne vit dans les écrans.
- **D42-275 (31 décembre 2026, retours du propriétaire sur la maquette)** :
  - **Moments publics, gardés** (décision du propriétaire) : Shhgone peut les lire et traite les signalements. Au partage : Privé (tous mes
    contacts, ou une catégorie) ou Public ; en public, une phrase le dit. Un Moment privé reste chiffré de bout en bout.
  - **Signaler un Moment public** : un drapeau sur le Moment, un motif, rien d'autre ne part. Il disparaît aussitôt chez la personne qui signale.
    3 signalements par jour au plus. Limite : le signalement est vérifié et compté par le serveur, un par compte et par Moment.
  - **Au serveur** (proposé, à confirmer) : masqué en attente au 3e signalement de comptes différents, au 1er si le motif est un danger pour un
    enfant. Dans le panneau : l'image, les motifs, puis Garder, Retirer, ou Retirer et bloquer 24 h (échelle des blocages existante). L'auteur
    reçoit le motif et peut contester. Image d'un Moment retiré : durée de conservation et obligations de transmission aux autorités à fixer
    avec l'avocat avant l'ouverture. Tant que ce n'est pas fait, le mode Public reste fermé.
  - **Écrire sur un Moment** : quatre polices, taille, couleur, bande (aucune, pleine, légère), place au doigt ; Moment écrit sans photo, sur un
    fond de couleur ; temps à l'écran 3, 5 ou 10 s. Les textes sont fondus dans l'image, sur le téléphone.
  - **Vu par** (remplace le sens de D42-274) : vers la gauche, écrire à tous ; vers la droite, ajouter une personne hors contacts ; toucher ouvre la
    fiche. Les boutons de la ligne sont retirés : la fiche porte Ajouter et Écrire. La première fois, une ligne montre les gestes.
  - **Endroits** : nom, adresse, plan. Les adresses sont cherchées **sur le téléphone**, dans des données téléchargées par région, jamais demandées à
    un service : ce qui est tapé ne part nulle part. Le repère se tire jusqu'à la bonne porte ; sous 60 m l'adresse écrite ne change pas.
    Source à étudier : Base Adresse Nationale (licence ouverte) pour la France ; hors de France, le repère se pose à la main.
  - **Catégories** : nombre de contacts et de non lus, sans photos ; maintenir pour déplacer, glisser pour supprimer (avec Annuler).
  - **Trajet** : l'heure, la rue, puis le déplacement. Pauses : un point dans une lueur orange ou rouge, sa durée dans une bulle collée au point.
  - **Enregistrements** : crayon près du nom, commandes centrées. **Sondage** : « 3 votants sur 4 » sous la question.
  - **Deux offres** (proposé, prix à confirmer ; D42-180 reste valable d'ici là) : Confort 3,50 €, Plus 5,50 €. Plus : 25 Go, un troisième profil, deux
    jetables à la fois, Moments de 30 jours, Confort offert à deux proches. Rien de ce qui protège n'est payant. Net après TVA de 20 % et commission
    de 15 % (programme petites entreprises, à demander) : 2,48 € et 3,90 €. À 2,50 € et 5 €, il faudrait plus de 40 % d'abonnés Plus pour gagner
    autant qu'avec 3,50 € seul.
  - **Site** : les trois propositions du 31 décembre sont refusées par le propriétaire.
- **D42-276 (31 décembre 2026, correction de sécurité, à confirmer par le propriétaire)** : un membre retiré d'un groupe, ou un invité qui a
  refusé, n'a plus aucun droit sur sa boîte. Chaque membre a un jeton connu de lui seul ; le serveur tient la liste, que seuls les
  administrateurs changent. Il apprend donc, sans compte ni nom, qu'une boîte est celle d'un groupe et lesquels de ses membres anonymes
  l'administrent. Détail : `2026-12-31-boites-de-groupe-design.md`.
- **D42-277, pauses, message à tous, mise à jour obligatoire (1er janvier 2027)** : codé sur le serveur et dans le panneau, d'après la maquette
  validée ; l'app reste à faire.
  - **Ce que dit `GET /api/status`** (sans session, le même pour tous) : `pauses` (liste parmi `comptes`, `contacts`, `messages`, `appels`, `fichiers`,
    `position`), `message` (120 caractères) et `version_min`. Absent : rien. Une app trop ancienne lit encore cette route, et elle seule.
  - **Ce que le serveur tient** : nouveaux comptes et demandes de contact (503 `frozen`, jeton gardé), identifiants d'appel (refus « appels fermés »),
    fichiers neufs. Un appel en cours va au bout ; une autorisation déjà donnée vaut 4 h.
  - **Ce que l'app seule tient** : messages et position. Le serveur ne distingue pas un message d'une position ni d'un appel à l'aide ; tout refuser
    couperait l'appel à l'aide. « Tout fermer » (D42-267) reste là pour cela.
  - **Écart à la maquette** : une seule pause « Appels » ; le serveur ne voit pas si un appel a une image. « Achats » viendra avec eux.
  - **Version minimale** : la plus haute de `SHH_APP_VERSION_MIN` et du panneau ; fichier abîmé : le réglage du serveur reste. Une version pas encore
    dans les magasins bloquerait tout le monde : le panneau le dit.
  - **App modifiée** : elle peut ignorer les pauses de l'app, taire le message, ou mentir sur sa version ; elle n'obtient ni compte, ni contact, ni
    appel, ni fichier pendant leur pause. Seule l'attestation (D42-155, éteinte) prouverait la version ; elle ne lit que `SHH_APP_VERSION_MIN`.
  - **Attaques** (`2026-12-26-audit-securite.md` §6) : nom de fonction pris dans une liste fermée, jamais un chemin ; texte imprimable de 120 caractères,
    à afficher comme du texte ; fichiers en 0600, dates effacées ; routes du panneau derrière son jeton et deux appuis ; rien d'une personne
    n'est lu, gardé ni journalisé. Essais : `TestEtatAnnonces`, `TestPausesEtAnnonces`, `TestTableauDeBord`, `web/ui-e2e/admin-direct.spec.ts`.
  - **Temps** : `GET /api/status` 0,014 ms (`BenchmarkRouteEtatService`).
- **D42-278, une clé d'identité, une seule entrée (1er janvier 2027, correction de sécurité)** :
  - **Défaut** : clé d'identité, clé de demandes et certificat sont publics. Un autre compte pouvait les publier sous son pseudo : blocages détournés
    (`2026-12-31-blocages-design.md` §4) et, dans la recherche, le pseudo de l'un montré avec la clé de l'autre. Personne ne pouvait pour autant
    lire une demande ni écrire au nom d'un autre : la demande, liée à la boîte, ne s'ouvrait chez aucun des deux, et la clé privée manquait.
  - **Preuve** : `IK` signe « shhgone/v4/cle-demandes » ‖ boîte (16) ‖ jour ‖ clé de demandes. La boîte vient d'un secret que seule l'entrée visée
    connaît : ailleurs, le certificat ne vaut rien, pour le serveur comme pour l'app qui écrit. Ni champ, ni signature, ni envoi de plus : le
    serveur reçoit ce qu'il recevait déjà.
  - **Une entrée par clé** : refus `cle_prise` (409), même à qui tient la clé, jugé dans la transaction et par un index unique. La première la garde.
  - **Cas** : autre téléphone ou récupération, même compte, même entrée ; entrée effacée ou compte supprimé, clé libre aussitôt ; identité ajoutée
    supprimée, clé libre à la passe du jour (l'app en fait toujours une neuve) ; deux comptes à la fois, un seul passe ; copie tentée avant la vraie,
    refusée, la vraie passe. Clé privée volée : le voleur peut publier si l'entrée n'existe pas ; rien ne distingue alors les deux.
  - **Entrées déjà en base** : aucune. La 1.0.7, seule en ligne, est au schéma 11 et sera effacée (D42-221) ; le schéma 24 n'a jamais été installé et
    change donc sans migration. Une base d'essai au schéma 24 se recrée.
  - **Attaques** (`2026-12-26-audit-securite.md` §6) : copie, rejeu dans une autre boîte, ancien format, course : refusés (`une_cle_test.go`, vecteurs
    `boite_autre`, `certificat_sans_boite`, `certificat_version_3`, essai `entree_recopiee_refusee` face au vrai serveur).
  - **Temps, avant puis après** : écrire l'entrée 0,67 puis 0,64 ms ; créer une identité 0,96 puis 0,96 ms ; la réécrire 0,67 puis 0,70 ms.
- **D42-279, le point de reprise d'un administrateur l'emporte (1er janvier 2027, correction de sécurité)** :
  - **Défaut** : un membre posait un faux point à une époque énorme, et le serveur refusait ensuite tous les vrais. Plus personne n'entrait ni ne
    revenait d'un nouveau téléphone, même ce membre retiré.
  - **Serveur** : le point d'un administrateur remplace celui d'un membre, quelle que soit son époque, et efface ce que des membres avaient
    commencé. Un membre ne dépasse le point gardé que par une époque plus haute, comme avant.
  - **App** : après un retrait, le point part une fois la liste reçue, sinon le retiré pouvait encore glisser le sien entre les deux. Un point illisible
    n'empêche plus d'en lire un plus bas.
  - **Cas** : membre retiré, son point tombe avec le Commit du retrait ; administrateur rétrogradé ou retiré, la liste affaiblit le point
    gardé, sans chercher qui l'a posé ; aucun administrateur en ligne, les membres posent le leur, et un faux attend le retour d'un
    administrateur (`2026-12-31-boites-de-groupe-design.md` §4).
  - **Ce que le serveur garde de plus** : un bit par boîte et par morceau, « posé par un administrateur », sans dire lequel.
  - **Base** : `messagerie.db` passe à la version 6, points gardés recopiés ; aucune version en ligne n'en a.
  - **Essais** : `point_groupe_test.go`, `faux_point_*` du moteur, faux point puis retrait face au vrai serveur.
  - **Temps, avant puis après** : poser 0,44 puis 0,49 ms ; par la connexion 0,82 puis 0,81 ms ; lire 0,05 puis 0,05 ms ; liste de 200 membres 1,22 puis
    1,28 ms.
- **D42-280, réponses aux dix-sept choix et neuvième série de retours (1er janvier 2027)** :
  - **Accepté** : message protégé à deux, avec question (valide D42-193) ; administrateurs d'un groupe vus du serveur sous un numéro anonyme (valide
    D42-276) ; serveur qui sait quels comptes ont droit à l'abonnement ; `androidx.credentials`, après contrôle ; un groupe de la clé de récupération, tiré
    au hasard, à retaper ; prix 3,50 € et 5,50 € (remplace D42-180) ; espace en ligne, fichiers en attente vus ensemble 7 jours au plus ;
    discussion cachée : la personne est cachée aussi dans Contacts et Appels.
  - **Moments publics** : les deux identités publient, jamais une jetable. Photo et vidéo, prises à l'instant dans l'app : rien ne vient de la
    galerie. Le serveur n'a pas à les lire : il garde des octets chiffrés, et seul un Moment signalé part, scellé, vers le propriétaire. La règle
    du projet reste donc sans exception. Limites : ce qui est public peut être ouvert par tous, nous compris ; une app modifiée peut envoyer une
    image qui n'a pas été prise à l'instant, et le serveur ne vérifie plus le format : chaque app redessine ce qu'elle reçoit.
  - **Écrire à un membre d'un groupe commun, hors contacts** (remplace, pour ce seul cas, la proposition de D42-256) : un vrai message. Qui
    reçoit choisit : ajouter, bloquer, ou répondre sans devenir contact. Pas d'appel tant qu'on n'est pas contacts. D42-252 reste vrai :
    personne ne devient contact tout seul.
  - **Lien d'un groupe** : n'ajoute personne en contact. Durée choisie ou permanent ; un administrateur accepte toujours chaque arrivée. Sans l'app,
    la page du lien propose de l'installer.
  - **Inviter dans un groupe ou un canal** : deux réglages d'administrateur, « Les membres peuvent inviter » et « Accepter chaque arrivée ». Un
    membre voit les réglages grisés ; il peut inviter si c'est permis, et quitter.
  - **Groupe et canal** : on quitte, on ne supprime pas ; quitter retire la discussion de la liste. Membres visibles dans un groupe, jamais
    dans un canal. Une seule durée d'effacement. Thème du groupe ou du canal : celui des administrateurs, ou celui par défaut.
  - **Identité jetable** : 7 jours, prolongée trois fois au plus (28 jours), puis supprimée. *Remplacé par D42-298 : 1, 7 ou 30 jours.*
  - **Code des discussions cachées** : remplacé par D42-285 (4 ou 6 chiffres) ; il se tape dans la recherche de Discussions.
  - **Clé de récupération** : plus jamais effacée du presse-papiers par l'app ; affichée de nouveau ou remplacée dans les réglages, après le
    visage ou l'empreinte.
  - **Notes pour moi** : sans coches. **Répondeur** : écouté dans la discussion. **Thème personnalisé** : pour soi, ou le même pour les deux dans une
    discussion à deux, si l'autre accepte.
  - **Deuxième offre** : elle s'appelle Premium, pas Plus (ancienne offre du site). Dans Réglages, une ligne « Abonnement ».
  - **Arrivée à une adresse** : rayon de 50 m par défaut, 100 ou 200 m pour un grand lieu. L'arrivée compte après deux positions de suite dans le
    cercle ; une position moins précise que le cercle ne compte pas.
  - **Je vais bien** (rendez-vous) : rappels à 5 min et 1 min de la fin, puis une minute de plus pour répondre ; ensuite seulement la position part en
    direct. Vibration et son propres. Seule la personne arrête son partage ; l'autre ne peut pas l'arrêter.
  - **Échelle des blocages** (proposée, à valider) :

    | Blocage | Durée | Ce qui est bloqué |
    |---|---|---|
    | 1er | 24 heures | chercher quelqu'un, demandes de contact, Moments publics |
    | 2e | 3 jours | le même, plus nouvelles identités, QR codes et liens |
    | 3e | 7 jours | le même, plus créer un groupe ou un canal, et y entrer |
    | 4e | 30 jours | le même ; le propriétaire décide : lever, garder ou bannir |

    Jamais coupés : messages et appels avec ses contacts, « Appeler à l'aide ».
  - **Encore ouvert** : lecture des signalements par le propriétaire seul, canaux dans la première version, recherche d'adresses.
- **D42-281, catégories dans le coffre** (moteur, 1er janvier 2027 ; D42-268, D42-273, D42-280) : 8 au plus en plus de « Toutes », « Conversations » et
  « Groupes » comprises ; nom de 20 lettres ; une icône et une couleur, en codes de deux listes fermées (codes 1 à 63 et 1 à 15 ; la maquette en dessine 45 et 8) que l'app dessine et dont un code ne
  change jamais de sens. Chaque identité a les siennes, et elles partent avec elle. Forme et gestes : `engine/messagerie/README.md`.
  - **Le nouveau téléphone** les retrouve avec le coffre. Deux appareils qui les changent en même temps gardent les deux changements ; une catégorie
    supprimée d'un côté ne revient pas. Un contact bloqué ou quitté, un groupe quitté en sortent par l'écriture qui les retire.
  - **Ce que voit le serveur** : rien de neuf. Un coffre a quatre tailles possibles ; avec 5, 40 ou 150 contacts, tous rangés, la sienne ne change pas. Passer à la
    suivante arrive aussi en ajoutant un contact : il ne sait pas lequel des deux s'est produit. Une écriture du coffre se voit, comme pour un blocage ou le réglage « Vu », sans sa raison.
  - **App modifiée** : elle ne change que son propre coffre. Un coffre déformé est refusé à la lecture par les autres appareils de la personne, comme avant.
  - **Limite** : rangé dans une catégorie, un contact pèse 67 octets de plus. 200 contacts rangés dans les huit tiennent ; le coffre plein (256 Kio) refuse
    l'ajout et le dit, comme pour les contacts.
- **D42-283, dixième série de retours (1er janvier 2027)** :
  - **Appels** : un tilde entre le sens et la durée, vert pour un appel reçu, bleu pour un appel passé ; l'heure sous l'icône, comme dans Discussions.
  - **Compte bloqué** : photo, nom affiché et nom de compte d'abord. Contester ouvre un e-mail dont l'objet porte déjà le numéro « B-… » ; collé dans la
    recherche du panneau, ce numéro ouvre le dossier. Écrire fait connaître son adresse e-mail à Shhgone.
  - **Arrêter l'abonnement** : ce qui change et la date. L'offre reste active jusqu'à cette date et peut être reprise ; le magasin d'apps demande de confirmer.
  - **Open source** : lien vers GitHub et empreinte de la version. Sur iPhone, Apple modifie le fichier : on lit le code, on ne compare pas l'app.
  - **Se déconnecter ne perd rien** (rappel de D42-161, que le moteur ne tient pas encore) : les messages restent sur le téléphone, chiffrés.
  - **Nouvelle identité**, jetable comprise : un nom de compte, aux mêmes règles et aussi unique que le premier.
  - **Un code se valide seul** au dernier chiffre, partout : aucun bouton. Huit cases, chaque chiffre au milieu de la sienne.
  - **Lien de contact plus court** : 22 caractères après le « # » (D42-282).
  - **Le « i »** ne reste que là où la conséquence ne se devine pas ; son texte tient en une ou deux phrases.
  - **Base locale** : ouverture et coût d'un message ne doivent pas grandir avec le nombre de messages gardés ; à mesurer sur 50 000 messages.
- **D42-284, retours du 1er janvier 2027** :
  - **Filmer** : le temps s'affiche sous le bouton, pour un Moment comme dans une discussion.
  - **Clé de récupération, à l'inscription** : « Copier » seul ; une fois copiée, « Copier » et « Suivant ». Page suivante : « Précédent » devient « Suivant »
    quand le groupe retapé est juste. « Je l'ai gardée » est retiré.
  - **Signaler** : tout est centré.
  - **Panneau, fiche d'une personne bloquée** : l'échelle tient en une barre ; chaque signalement a sa carte avec motif, texte et photos ; sur téléphone,
    « Signalements » et « Sa réponse » se choisissent d'un toucher. Les personnes qui signalent restent « Personne 1, 2… » : le serveur ne garde pas leur nom.
  - **Discussions** : le bouton Notes quitte la rangée des catégories et passe à droite de Rechercher.
- **D42-282, lien de contact court** (demande du propriétaire, 1er janvier 2027 ; change la forme de D42-264, pas ses règles ; codé le même jour, serveur et moteur) :
  - **Forme** : `https://<site>/i#` puis 22 caractères (16 octets), au lieu de 91. Rien après le « # » n'est envoyé au serveur par le navigateur. Le QR ne change pas.
  - **Calcul** : secret = 16 premiers octets de SHA-256(étiquette ‖ clé d'identité ‖ boîte ‖ tirage de 16 octets). Du secret, HKDF-SHA-256 tire deux
    valeurs séparées : le jeton, présenté au serveur, et la clé AES-256-GCM qui scelle clé d'identité, boîte et tirage, 80 octets toujours. Une clé
    ne scelle qu'un bloc. Bibliothèques déjà présentes.
  - **Le lien engage son contenu** : ajout à la demande. Avec un secret seulement tiré au hasard, qui lit le lien en chemin pouvait l'ouvrir, puis le reposer à
    son propre nom : la bonne personne aurait ajouté l'intrus en croyant ajouter l'auteur. L'app refait le calcul après ouverture : un
    autre contenu donne un autre lien, et elle refuse. Le serveur n'y peut rien non plus. Coût : 16 octets et une empreinte.
  - **Serveur** : `POST /api/requests/{boite}/link` garde l'empreinte du jeton, le bloc et l'heure de fin ; `POST /api/links` (jeton anonyme de
    demande) rend une fois le bloc et la fiche, et efface la ligne dans la même transaction. Il sait, comme avant, à quelle boîte un lien mène et
    quand il est ouvert ; jamais par qui, ni le lien lui-même. Un jeton déjà posé, même pour une autre boîte, ne change rien.
  - **App modifiée** : bloc d'une autre taille refusé (400) ; lien deviné, 2 puissance 128 essais, chacun payé d'un jeton ; lien posé sans tenir la boîte,
    refusé (403) ; bloc plein de n'importe quoi, il ne trompe que qui ouvre ce lien-là, et l'app le refuse.
  - **Limites** : celles de D42-264. Ouvrir son propre lien l'use aussi : l'app ne sait à qui il mène qu'après l'avoir ouvert.
  - **Valable ou coupé** (codé le 1er janvier 2027 ; change « envoyé, il ne s'annule pas » de D42-264) : `POST /api/requests/{boite}/links` (preuve `s_boite`, `couper`) rend l'heure
    de fin du dernier lien encore valable, 0 sinon ; `couper` efface d'abord tous les liens de la boîte. « Suis-je trouvable ? » le montre et le coupe. Le serveur n'apprend rien : il tient déjà ces
    lignes et reçoit déjà cette preuve à chaque relève. L'auteur, lui, voit qu'un lien a été ouvert, jamais par qui, même si aucune demande ne suit.
    **App modifiée** : l'état ou la coupe des liens d'une autre boîte demande son secret (403, même réponse pour une boîte inconnue) ; même limite de requêtes que les routes voisines. **Limite** : qui a ouvert
    le lien avant la coupe peut encore envoyer sa demande, à refuser. Temps : 0,012 ms, pose d'un lien 0,44 ms sur la même machine.
  - **Essais** : `TestEtatLien`, `etat_et_coupe_d_un_lien`, le vrai serveur ; `lien_test.go`, `TestCleParLien`, `lien_*` du moteur, vecteur `lien` de `demande-v3.json`, secret d'un lien en attente cherché sans succès
    dans tout ce que le vrai serveur reçoit et garde.
  - **Temps, avant puis après** : poser un lien 0,36 puis 0,29 ms ; obtenir la clé, 0,41 ms par la voie d'avant (mesurée avec un QR), 0,44 ms par le lien, bloc compris.
- **D42-285, réponses du propriétaire du 1er janvier 2027** :
  - **Offres** (remplace le contenu des offres de D42-275 et D42-280, prix inchangés) :

    | | Gratuit | Confort, 3,50 € | Premium, 5,50 € |
    |---|---|---|---|
    | Espace en ligne (chiffres proposés) | 2 Go | 8 Go | 20 Go |
    | Profils fixes | 1 | 2 | 2 |
    | Identité jetable | non | non | 1, une nouvelle par jour |
    | Moments visibles | 3 jours | 7 jours | 30 jours |
    | Thèmes | 3 | tous ceux de l'app | tous, et les siens |
    | Nom en couleurs, traduction, envoi programmé | non | oui | oui |
    | Modifier sa voix | non | non | oui |

    Plus de Confort offert à des proches. Un fichier compte dans l'espace de la personne qui l'envoie jusqu'à sa réception, 7 jours au plus. Limite à
    dire : l'identité jetable protège la vie privée et devient payante ; le nom, le blocage et le refus des demandes restent gratuits.
  - **Durée d'un Moment** : plus demandée ; c'est celle de l'offre.
  - **Signalements** : mesure automatique à 10 personnes différentes en 30 jours ; un dossier n'arrive au propriétaire que si la personne conteste, au 4e
    blocage, ou pour un danger pour un enfant (dès le 1er). Un Moment public est masqué à 10, même règle ; sa photo part scellée dans le dossier.
    Panneau : « Maintenir » et « Débloquer » remplacent « Garder » et « Lever » ; pour un Moment, « Laisser en ligne ».
  - **Validé** : échelle des blocages ; lecture des signalements par le propriétaire seul ; canaux dans la première version, membres cachés ; nom du groupe
    visible dans son lien ; noms qui se ressemblent autorisés, sans avertissement ; une nouvelle identité par jour.
  - **Discussions cachées** : code de 4 ou 6 chiffres, au choix (remplace D42-280). La personne n'apparaît plus sur la Carte ; un groupe « Cachées » s'y montre
    avec le code, pour voir et arrêter le partage. Codé le 1er janvier 2027 (pont) : au 5e code faux de suite, une pause de 1 min, doublée à chaque faux, 1 h au
    plus, gardée après un redémarrage et jamais montrée.
  - **Message protégé** : 3 à 5 questions prêtes et la sienne ; trois essais montrés par des marques ; ouvert, un cadenas ouvert. L'expéditeur ne voit plus le
    contenu dans sa bulle fermée. **Thème à deux** : nommé, proposé, accepté, puis un interrupteur dans la fiche.
  - **Caméra** : la même pour un Moment et une discussion, Photo ou Vidéo, un toucher lance et un autre arrête, temps et limite sous le bouton (1 min pour
    un Moment, 3 min proposées dans une discussion), Fermer toujours là. Glisser la barre du bas vers le haut ouvre la caméra d'un Moment.
  - **Adresses et carte** : liste de la France et carte téléchargées sur le téléphone si c'est simple à faire, comme une langue à traduire ; Google reste en
    attendant pour la carte affichée.
- **D42-286, du numéro « B-… » à la fiche du compte banni** (demande du propriétaire, 1er janvier 2027 ; codé le même jour : serveur, panneau, moteur) :
  - **Panneau** : « Chercher un nom » et « Comptes bannis » acceptent le numéro, tapé ou collé, avec ou sans « B- », en minuscules, avec des espaces ou des
    tirets d'un e-mail. Il ouvre la fiche : date, motif, jour de l'effacement, signalements par motif, blocages d'avant, « Débloquer ». Sans « B- », un nom de 13
    signes peut avoir l'allure d'un numéro : il n'est pris pour un numéro que s'il en existe un.
  - **Seul un bannissement a un numéro.** Un blocage temporaire se conteste dans l'app et se retrouve par le nom de compte.
  - **Le panneau ne montre pas le nom** : l'entrée publique est effacée au bannissement, le serveur n'en garde qu'une empreinte à clé. L'app l'écrit
    dans l'e-mail ; la personne peut le retirer.
  - **L'app montre le nom et la photo** : après une passkey ou une clé de récupération prouvée, la réponse « banni » rend aussi le coffre de profil
    scellé et de quoi l'ouvrir, sans session, ni coffre privé. Le serveur ne peut pas le lire. Compte effacé (7 jours) : il n'y a plus de coffre, l'app ne peut montrer
    que ce que le téléphone a encore.
  - **Qui le reçoit** : qui a la preuve, et personne d'autre ; signature fausse, même réponse qu'un compte inconnu. Aucun code n'est demandé à un
    téléphone jamais vu, comme pour le site, qui reçoit ce coffre à la connexion. Au site, rien de plus qu'avant.
  - **App modifiée** : elle peut taire le bannissement ; sans session, elle ne lit ni n'envoie rien.
  - **Essais** : `TestIDBan`, `TestBanniSansSession`, `TestCroisesBannirLever`, `TestDuCompte`, `compte_banni_*` du moteur, face au vrai serveur aussi,
    `admin-moderation.spec.ts`.
- **D42-287, échelle des blocages et seuil à dix** (D42-280 et D42-285 ; codé le 1er janvier 2027 : serveur, panneau, moteur ; toujours fermé) :
  - **Seuil** : dix personnes différentes en 30 jours ; un même jour en compte neuf au plus. Une foule d'un seul jour ne bloque donc personne et n'ouvre
    plus de dossier (elle en ouvrait un à cinq).
  - **Échelle** : 24 h, 3 j, 7 j, 30 j. Au 1er blocage, ni recherche ni demande de contact ; dès le 2e, ni identité neuve, ni QR, ni lien. Groupes, canaux
    et Moments publics : à tenir à leur ouverture.
  - **Dossier et mail** : contestation, 4e blocage, « Danger pour un enfant » dès le premier. Plus de mail au 3e blocage.
  - **Contournements** et limites : conception `2026-12-31-blocages-design.md` §3.
  - **Essais** : `TestEchelle`, `TestFouleDUnJour`, `TestFenetre`, `TestAlertes`, `TestAlerteAuSeuil`, `bloquee_signale_encore`, `blocage_face_au_serveur` (messages avec un
    contact au plus haut niveau).
- **D42-288, signalements lus par le propriétaire seul** (validé, D42-285 ; codé le 1er janvier 2027 : moteur, serveur, panneau, programme `shhlire`) :
  - **Scellés sur le téléphone** vers la clé du propriétaire (HPKE, mêmes paramètres que les demandes de contact, vecteurs communs). Ni le serveur ni le panneau ne
    peuvent les lire.
  - **Lire** : dans le panneau, sur son ordinateur, clé en saisie masquée (D42-296).
  - **Écart à la proposition** : l'identité visée et le motif sont dans le texte scellé, pas à côté ; sinon tout devenait illisible dès que la personne changeait de clé.
  - **Reste** : créer la clé, mettre sa partie publique dans l'app, les photos (avec les Moments). Conception `2026-12-31-blocages-design.md` §9.
- **D42-289, réponses du propriétaire** (1er janvier 2027) :
  - **Espace en ligne** : 3, 10 et 20 Go (remplacé par D42-298 : 3, 5 et 10 Go ; remplace D42-285 ; choisi parmi les trois répartitions qu'il proposait). Y comptent les messages et fichiers envoyés, jusqu'à leur
    réception (7 jours au plus), et les Moments en ligne. Rien de ce qui est reçu ou gardé sur le téléphone n'y compte.
  - **Identités Premium** : 2 profils et 1 jetable. **Vidéo filmée dans une discussion** : 3 min ; Moment : 1 min (remplacé par D42-290 : 5 et 3 min).
  - **Code des discussions cachées** : 4 ou 6 chiffres (jamais 5), autant de cases que le code en a ; après 5 codes faux, une pause qui s'allonge, sans rien afficher.
  - **Canaux** : 1 000 abonnés ; l'administrateur voit les demandes et accepte ou non, comme dans un groupe ; il voit les membres et leur profil ; chacun voit le nombre de membres,
    jamais qui ils sont. Pas de relecture extérieure payée : relecture par nous, comme le reste. Limite à écrire : notre propre relecture ne vaut pas un regard extérieur sur un
    chiffrement nouveau.
  - **Lecture des signalements** : par une interface web, comme la maquette du panneau. Retenu : elle s'ouvre sur l'ordinateur du propriétaire, à travers SSH ; jamais par le site ni par
    l'app. Les pages viennent du programme local, le serveur ne donne que des données scellées : une page servie par un serveur compromis pourrait sinon voler la clé.
  - **Âge de l'identité** : remplacer la coquille par un dessin propre à l'app, qui évolue sur 15 ans. Au toucher, la date de création, au mois près et de cette identité : une date
    exacte ou celle du compte relierait deux identités d'une même personne.
  - **À dessiner** : « Suis-je trouvable », « Je rentre », « On se rejoint », « Qui voit quoi de moi ». **Site** : plus tard.
- **D42-290, gestes et caméra** (demande du propriétaire, 1er janvier 2027 ; dans la maquette) :
  - **Tenir l'onglet Discussions** : la liste passe en choix multiple (Tout, Archiver, Supprimer). Supprimer plusieurs discussions ne vaut que pour ce téléphone ; les effacer
    aussi chez l'autre reste un geste par discussion, pour ne pas vider par erreur le téléphone de plusieurs personnes.
  - **Tenir l'onglet Contacts** ouvre l'appareil photo d'un Moment, comme glisser la barre vers le haut. Dans l'app : aussi un appui long sur son icône, à l'écran d'accueil.
  - **Durée d'une vidéo** : 3 min pour un Moment, 5 min dans une discussion (remplace D42-289).
  - **« Non conservée »** retiré de la caméra : une photo prise dans l'app n'est jamais rangée dans la galerie.
  - **Clé de récupération fausse** : plus de phrase ; le cadre tremble, la croix et le groupe rouges. Le texte reste pour les lecteurs d'écran.
- **D42-291, retouches et réponses** (demande du propriétaire, 1er janvier 2027 ; dans la maquette sauf mention contraire) :
  - **Message protégé** : une ligne, cadenas à gauche, texte en traits masqués ; ouvert, le cadenas passe au vert, anse levée. Il ne s'ouvre qu'une fois, chez celui qui le
    reçoit ; celui qui l'envoie ne le rouvre plus. Question : trois propositions, ou la sienne.
  - **Code secret** : un seul champ, en points ; jamais écrit en clair.
  - **Position à deux** : visible seulement dans la discussion et sur la fiche du contact (« En temps réel »), jamais dans la Carte, réservée aux groupes. Chaque sens est
    indépendant : voir l'autre n'oblige pas à se montrer. Le groupe « Cachées » n'existe que pendant que les discussions cachées sont révélées.
  - **Catégories** : six au plus en plus de « Tous », toutes visibles même sur un petit écran ; une couleur prise n'est plus proposée.
  - **Moment** : Public par défaut, à gauche ; en Privé, « Tous » puis les catégories. Le bouton dit « Publier pour tout le monde » en public : c'est la seule barrière contre une
    publication par erreur. Cinq secondes à l'écran, sans réglage. Le profil se choisit au partage, s'il y en a plusieurs. Une lampe remplace l'éclair.
  - **Demandes** : une rangée en tête de liste, avec visages et noms (remplace la pastille).
  - **Poignée** sur la barre du bas : la tirer ouvre la caméra d'un Moment. L'appui long sur Contacts et sur l'icône de l'app sont abandonnés (corrige D42-290). « Tout » est retiré du
    choix multiple.
  - **Photos et fichiers** : rien ne va dans la galerie, ni chez l'un ni chez l'autre. Un document se télécharge par son bouton, une photo ou une vidéo une fois ouverte ; une marque le
    montre ensuite sur la bulle.
  - **Confort offert** (abandonné, D42-297) : Premium offre Confort à un contact, tant que Premium est payé (remplace « pas de cadeau »). À concevoir avec les achats : un jeton anonyme par mois,
    remis de bout en bout, pour que le serveur ne sache pas qui offre à qui ; règles d'Apple et de Google à lire avant de coder.
  - **Identité recréée après un blocage** : aucune nouvelle demande ne part vers la personne qui a bloqué, d'aucune identité du compte, même créée plus tard. C'est déjà D42-177
    (`2026-12-25-identites-design.md` §5), limites comprises.
  - **Identité jetable** : une fonction en plus, pas une protection ; elle peut donc être réservée à Premium.
  - **Accès au panneau et aux signalements** (à coder) : une commande SSH donne un lien à usage unique ; ouvert, il garde le navigateur connecté 7, 15 ou 30 jours au choix. L'interface n'écoute
    que sur l'ordinateur, à travers SSH : rien n'est joignable d'Internet. Un raccourci rouvre le tunnel et la page. Pas de filtre par adresse IP : elle change, elle est partagée par
    toute la box, et le tunnel est plus strict. La clé des signalements reste demandée à chaque lecture. Une commande coupe toutes les sessions.
  - **Envoi direct entre téléphones** : étude `docs/conception/etudes/2027-01-01-envoi-direct.md`, à décider.
- **D42-292, Moments publics sur le serveur** (D42-280, D42-285 ; codé le 1er janvier 2027 : serveur et panneau ; fermé, `SHH_MOMENTS_PUBLICS`) :
  - **Chiffrés, jamais lus** : le serveur garde des octets, leur empreinte et la signature de l'auteur. Sans session : les deux profils d'une personne ne sont pas reliés. Jamais une
    identité jetable, introuvable ou bloquée ; 10 photos et 10 vidéos par jour ; 3 jours pour tous tant que le serveur ne connaît pas les offres (`server/internal/offres`).
  - **Signalés** : masqués à dix comptes, sans dossier ; dossier si l'auteur conteste, et dès le premier « Danger pour un enfant ». « Photo de moi sans mon accord » (décision du
    propriétaire, 2 janvier 2027) : un dossier par Moment dès le premier, sans masquer, qui compte les suivants ; rangé après les autres, effacé après 30 jours sans décision. Un blocage décidé après
    « Violence ou menaces » porte « Harcèlement ou menaces », après « Photo de moi », « Autre » (confirmé). « Laisser en ligne », « Retirer », « Retirer et bloquer ».
  - **Écart à signaler** : la photo du dossier est celle du serveur, signée par l'auteur, et non une copie scellée par l'app de qui signale. Une copie pourrait être truquée pour accuser
    quelqu'un. Elle n'est pas scellée une deuxième fois vers le propriétaire : un Moment public peut être ouvert par tous.
  - **À confirmer** : un seul compte, même neuf, masque trois Moments par jour avec « Danger pour un enfant » ; 550 Mio par jour et par identité ; Moment retiré gardé 30 jours.
  - **Limite** : D42-289 compte les Moments dans l'espace en ligne ; le serveur ne peut pas les additionner aux messages sans relier une identité à ses boîtes.
  - **Essais** : `moments_test.go` (annuaire, api, adminui), chaque protection vérifiée par une mutation, `admin-moderation.spec.ts`. Temps : publier une photo de 5 Mio 12,4 ms, liste de 60 Moments
    0,25 ms, mes Moments 0,35 ms.
- **D42-293, conceptions écrites** (1er janvier 2027 ; rien de codé) : panneau sur l'ordinateur du propriétaire (`2027-01-01-panneau-local-design.md`) et Confort offert
  (`2027-01-01-confort-offert-design.md`). À savoir : une session de 30 jours est moins stricte qu'un jeton collé à chaque fois ; les règles de Google restent à lire, et Apple est à interroger
  avant de coder le cadeau. L'essai `jetable_recreee_apres_le_blocage_n_envoie_pas_de_demande` prouve D42-177 pour une jetable recréée.
- **D42-294, retouches et gros fichiers** (demande du propriétaire, 1er janvier 2027 ; dans la maquette, à porter dans l'app et le serveur ; corrige D42-291) :
  - **Demandes** : une pastille à droite du titre « Discussions » ; absente sans demande. La rangée en tête de liste est retirée.
  - **Catégories** : le bouton à part est retiré. Toucher « Tous » quand il est déjà choisi ouvre la gestion des catégories.
  - **Choix multiple** : aucune discussion n'a de contour à l'entrée ; il apparaît sur celles que l'on coche. Les pastilles de non-lus restent.
  - **Menu d'un message** : Répondre, Épingler, Choisir, puis Copier. Sur une photo reçue ou un document, Télécharger prend la place de Copier. Glisser une bulle à gauche ou à droite répond.
  - **Message protégé** : fermé, l'icône de son genre (texte, photo, vocal) revient devant ; ouvert, cadenas blanc levé, sans vert. « Visage non reconnu » : toute la bulle se touche pour réessayer.
  - **Code secret** : 4 ou 6 chiffres, jamais 5 ; les cases affichées suivent le code enregistré.
  - **Moments** : Privé par défaut, à gauche, avec « Tous » ou une ou plusieurs catégories. Visibles 3 jours, 7 avec Confort, 15 avec Premium (30 avant). On publie avec l'identité ouverte ; pour une
    autre, on change d'identité.
  - **Position sur la fiche** : « En temps réel » sur le contour de la carte ; dans la carte, la distance et l'heure de la mesure.
  - **Confort offert** : abandonné (D42-297).
  - **Gros fichiers**, mêmes règles pour tous, payant ou non. Décidé : un seul en attente à la fois, aucun plafond par jour ; durée comptée depuis l'envoi et affichée sur la bulle ; effacé du serveur
    30 s après un téléchargement complet et vérifié ; à l'échéance sans téléchargement, effacé de la discussion et du serveur, avec un avis dans la discussion et « Renvoyer ».
    **Proposé, à confirmer** : 12 h (le propriétaire hésite entre 6 et 12 h ; 6 h ne couvrent pas une nuit), 2 Go au plus (il hésite avec 3 Go ou plus), et « gros » à partir de 100 Mo.
    Dans un groupe, effacé quand tous l'ont reçu, ou à l'échéance. Disque trop plein : l'envoi est refusé avant de commencer. « Renvoyer » demande que le fichier soit encore sur le téléphone.
  - **Calcul du disque** : 400 Go utilisables sur 500 font 200 fichiers de 2 Go en attente en même temps, 133 de 3 Go, 80 de 5 Go.
- **D42-295, photos d'un signalement** (1er janvier 2027 ; serveur et moteur faits, fermés avec les signalements) : trois au plus, chiffrées vers le propriétaire seul (`2026-12-31-blocages-design.md` §9).
  - L'app les scelle (`sceller_photo`), garde les copies chiffrées, et les envoie quand le moteur le dit (`contacts::Action::Photos`), même après un arrêt, pendant 7 jours au plus.
  - **Limites** : une photo jointe n'est pas une preuve, une app modifiée envoie l'image qu'elle veut ; photo perdue en route : le dossier dit combien sont arrivées, aucune reprise.
  - **Essais** : vrai serveur (signaler et bloquer, arrêt, deux photos reçues), vecteurs communs ouverts en Go, neuf mutations. Temps : recevoir une photo de 1 Mio 2,3 ms.
  - **Gros fichiers et espace de 3, 10 et 20 Go** : conception écrite, rien de codé (`2027-01-01-gros-fichiers-et-espace-design.md`). « Un seul à la fois » peut être tenu sans relier un compte à ses
    boîtes. Espace : compte tenu par l'app recommandé, à confirmer, car c'est un écart à « le serveur décide ».
  - Serveur : durée d'un Moment ramenée à 15 jours avec Premium (D42-294).
- **D42-296, panneau sur l'ordinateur du propriétaire** (D42-289, D42-291, D42-294 ; codé le 1er janvier 2027, conception `2027-01-01-panneau-local-design.md`) :
  - **Entrer** : `sudo deploy/admin-lien.sh` donne un lien valable 10 minutes, une seule fois ; le navigateur reste connecté 7, 15 ou 30 jours. `--couper` ferme tout. Le jeton d'administration est retiré.
  - **Programme** `shhlire`, Windows et Mac, joint aux Releases et signé : pages embarquées, le serveur ne donne plus que des données, par SSH.
  - **Lire** : textes, photos et Moments signalés s'ouvrent sur l'ordinateur ; la clé, redemandée à chaque dossier, n'en sort jamais.
  - **Limites** : un autre programme du même ordinateur peut lire le cookie ou le clavier ; une vidéo est décodée par le navigateur sans être redessinée ; programme sans certificat d'éditeur, donc
    un avertissement à la première ouverture.
- **D42-297, mêmes formes partout** (demande du propriétaire, 1er janvier 2027 ; dans la maquette, à porter dans l'app ; corrige D42-291 et D42-294) :
  - **Règle** : une même chose a la même forme et la même place partout. L'heure est petite, grise, en bas à droite (Discussions, Appels, historique, avis). Ce qui finit tient dans un seul bouton en bas
    de la bulle : le geste, puis le temps qui reste (« 5 h 42 », « 59 min », « 45 s »), et le contour qui se vide (gros fichier, position en direct, On se rejoint, rendez-vous sûr, Je rentre).
  - **Onglets sans titre** : Appels, Discussions, Contacts, Carte et Réglages commencent par leur contenu ; le nom de l'onglet est déjà en bas.
  - **Demandes** : un visage et un nombre à droite de la recherche. Provisoire : six places proposées au propriétaire.
  - **Catégories** : non choisie, seul le logo est en couleur ; choisie, la bulle est en couleur. Même forme au partage d'un Moment, toutes visibles.
  - **Code secret** : quatre cases, six dès le cinquième chiffre ; 4 ou 6 chiffres, jamais 5 ; aucun réglage.
  - **Position sur la fiche** : contour fin, « En temps réel » posé dessus en haut à gauche. **Visage non reconnu** : une flèche prend la place du cadenas, sans phrase.
  - **Renvoyer un gros fichier** : un envoi neuf depuis le téléphone, avec son avancée ; fichier absent du téléphone, on le choisit de nouveau. Gros à partir de 50 Mo, 3 Go au plus, gardé 6 h
    (le propriétaire pensait à 1 h ; 6 h recommandées, à confirmer).
  - **Infos d'un message** : Envoyé, Reçu, Lu, Effacé, reliés. **Menu d'un message** : dix formes proposées, à choisir.
  - **Âge d'une identité** : la constellation est remplacée par un petit astre à côté du nom ; le toucher dit le mois. Cinq séries proposées, à choisir.
  - **Retirés** : Confort offert, « Qui voit quoi » (reste « Qui voit ma position », dans Confidentialité), neuf « i ». **Espace** : 3, 5 et 10 Go ; les messages écrits ne comptent pas.
  - **Fin d'abonnement** : rien n'est effacé ; deuxième profil en lecture et réponse ; jetable jusqu'à sa fin ; au-delà de l'espace, ni fichier ni Moment nouveaux.
  - **Je rentre** : l'itinéraire s'ouvre dans Plans, Google Maps ou Waze, qui reçoit l'adresse. Ces apps ne donnent pas leur heure d'arrivée : Shhgone ne connaît pas les bouchons.
  - **Canaux** : administrateurs cachés (accord du propriétaire) ; un canal signalé dont l'auteur reste introuvable n'est pas fermé seul, il passe en tête de la file et ne publie plus.
- **D42-298, durées, place et surcharge** (réponses du propriétaire, 1er janvier 2027 ; étude `docs/conception/etudes/2027-01-01-durees-et-place.md`) :
  - **Espace** : 3, 5 et 10 Go, tout compté, sauf les messages écrits. Tenu par le serveur, pas par l'app : jetons anonymes de 50 Mo (`2027-01-01-gros-fichiers-et-espace-design.md` §3). Rien de codé.
  - **Gros fichier** : plus de 50 Mo, 3 Go au plus, un seul à la fois par compte, 6 h depuis la fin de l'envoi. « Renvoyer » est un envoi neuf, avec une clé neuve. Codé sur le serveur, sauf « un seul par compte » : un seul par
    conversation tant que le permis (§2) n'existe pas.
  - **Gros fichier, sur les téléphones** (codé, fermé au public) : aucune copie ; chiffré pendant l'envoi, vérifié et écrit pendant le téléchargement, montré entier (même document, §5). Le choix d'un document reste à faire.
  - **Identité jetable** : 1, 7 ou 30 jours au choix, sans prolongation (*remplacé par D42-299 : 7 jours, prolongeable*). **Vidéo** : 5 min dans une discussion, 3 min pour un Moment.
  - **Contre la surcharge** (codé) : 30 Go de fichiers créés par jour et par connexion, 100 Go par adresse IPv4 ; 25 000 et 200 000 segments par jour ; dernier quart du disque sans gros fichiers ; dernier quart du relais
    d'appel pour les adresses qui n'y ont rien. Une app modifiée ne peut que se faire refuser. Limite : beaucoup d'adresses et de faux comptes remplissent encore le disque, d'où les jetons et l'attestation.
  - **Canal** : un fichier va jusqu'au palier de 50 Mo (800 morceaux). À 764, ceux de 26 à 50 Mo étaient refusés.
- **D42-299, tout s'écrit et se place pareil** (demande du propriétaire, 1er janvier 2027 ; dans la maquette, à porter dans l'app ; corrige D42-127, D42-297 et D42-298) :
  - **Règle d'uniformité, pour chaque écran, présent et à venir** :
    - une durée s'écrit « 42 s », « 12 min », « 5 h 42 », « 2 h », puis « 2 jours » à partir d'un jour ; jamais « 1 h 00 », « 36 h » ni une autre forme. Une seule fonction l'écrit (`rebours`) ;
    - l'heure d'un message, d'un appel, d'un avis ou d'une notification est petite, grise, en bas à droite, toujours à la même distance du bord ;
    - ce qui finit dans une bulle s'écrit « Encore 5 h 42 », petit, en bas à gauche, en face de l'heure (gros fichier, position en direct, On se rejoint, rendez-vous sûr, sondage). Un bouton garde son
      mot seul au centre et un contour qui se vide, dessiné comme celui de l'heure. Dans une liste, la même durée tient dans une pastille à droite, avec le même contour (épinglé, s'efface) ;
    - aucun texte posé brut : une information nouvelle prend une forme qui existe déjà, ou n'est pas ajoutée ;
    - des captures envoyées au propriétaire, seulement ce qui a changé et qu'il n'a pas déjà validé.
  - **Discussions** : recherche, « Tous » et photos sur le même bord gauche ; « Tous » a la hauteur des catégories, gris au repos, clair avec un contour quand il est choisi ; le bouton des notes touche la
    recherche, qui ne cherche que dans Discussions. Ordre des onglets : Appels, Carte, Contacts, Discussions, Profil ; Carte toujours là.
  - **Demandes** : dans Contacts, sur un bouton tout à droite, avec leur nombre, repris sur l'onglet. Le QR code est collé à la recherche.
  - **Menu d'un message** et d'une discussion : une seule ligne droite de ronds avec leur nom (*remplacé par D42-301 : deux colonnes*).
  - **Infos d'un message** : le message en haut, puis Envoyé, Reçu et Lu avec chacun son heure ; « Épinglé » et « S'efface » seulement quand il y a lieu, avec le temps qui reste.
  - **Épingle** : un message épinglé ne s'efface pas avant la fin de l'épingle ; à la fin, le message et le bandeau partent ensemble. Épingle retirée avant : le message reprend son propre décompte.
  - **Âge d'une identité** : le nombre d'années au centre d'un hexagone, une facette de plus tous les deux mois, une couleur par année. Choisi parmi six séries.
  - **Carte de la fiche** : elle suit la personne ; distance et âge de la mesure en petit, en bas à droite.
  - **Je rentre** : retiré. Plans, Google Maps et Waze ne laissent aucune autre app lire leur heure d'arrivée.
  - **Lien d'un groupe** : sert plusieurs fois, valable 1, 7 (par défaut) ou 30 jours, ou toujours ; un administrateur accepte chaque entrée ; « Remplacer le lien » coupe l'ancien ; 50 demandes en
    attente au plus, tenues par le serveur.
  - **Photo** : « Prise à l'instant » et « Modifiée » côte à côte ; sans la mention si la photo est celle d'un écran ou d'un papier.
  - **« i »** : fermés, sur un fond teinté, refermés seuls après 10 s.
  - **Identité jetable** : 7 jours, « + 7 jours » trois fois au plus (28 jours), comme le montre l'écran retravaillé par le propriétaire ; remplace « sans prolongation » de D42-298. *Remplacé par D42-303 : une seule fois, 14 jours au plus.*
  - **Rendez-vous sûr** : rappels 5 minutes avant puis à l'heure, position envoyée 10 minutes après sans réponse. La maquette disait 1 minute ; la spécification fait foi.
  - **Décidé sans nouvelle question, à sa demande** : gros fichier gardé 6 h ; document non reçu, 7 jours ; session du téléphone, 13 mois ; un envoi programmé part même après la fin de l'abonnement ; gros
    fichiers à deux ou dans un groupe de 20 au plus ; attestation de l'app obligatoire à l'ouverture au public.
  - **Corrigé au passage** : un message reçu pendant la sélection de discussions l'annulait.
  - **Codé, serveur et moteur** (1er janvier 2027) : document, 7 jours, imposés par le serveur, qui ne distingue plus un document d'une photo ; session du téléphone, 13 mois sans
    l'ouvrir, sans autre plafond (celle du site ne change pas : 30 jours, 90 au plus) ; identité jetable, 7 jours et trois prolongations (une seule depuis D42-303), comptées par le serveur ; gros fichier refusé au-delà
    de 20 membres, auteur et invités en attente compris.
  - **Codé, moteur et pont** (1er janvier 2027) :
    - **épingle** : un message vu et épinglé reste jusqu'à la fin de l'épingle, 24 h après l'heure où elle a été posée, la même des deux côtés. Retirée avant, il reprend son heure, et part aussitôt si elle est passée.
      Sinon il part avec l'épingle, même si sa propre durée finissait plus tard (D42-300). **Une app modifiée** qui épingle sans fin ne retient pas le message de l'autre au-delà de 8 jours après l'envoi : c'est le téléphone de
      l'autre qui compte. Une heure dans le futur est ramenée à l'heure de réception ; une heure trop ancienne n'épingle rien. Le serveur ne voit ni l'épingle ni sa fin. Limite, comme avant : rien n'empêche
      une app modifiée de garder sa propre copie. Dans un groupe, chacun ne retient que la dernière épingle des autres : une plus ancienne ne tient plus le message que chez son auteur ;
    - **âge d'une identité** : celui que le serveur atteste, pour soi et pour ses contacts (détail sous D42-303) ;
    - **prolonger une jetable** : serveur et moteur seulement. Le pont ne sait encore ni créer ni ouvrir une seconde identité.
  - **Limite de la session longue** : un jeton volé dans un téléphone ouvert vaut aussi longtemps qu'il sert. La déconnexion du téléphone depuis « Mon compte » le coupe aussitôt.
- **D42-300, l'épingle finit dans les notes, aucun transfert** (décision du propriétaire, 1er janvier 2027 ; complète D42-127 et D42-299) :
  - **Aucun transfert** d'un message vers quelqu'un d'autre : ce qui est écrit à une personne reste avec elle. « Transférer » est retiré de la sélection de messages. Copier un texte reste possible.
  - **Fin de l'épingle** : au bout des 24 h, le message quitte la discussion chez tout le monde et entre dans « Notes pour moi » de la personne qui a mis l'épingle, **à gauche**, avec le nom de son auteur et son
    heure d'origine (changé par D42-303 : sans nom ni heure d'origine). Ce qu'on écrit soi-même dans ses notes est **à droite**. Sans réaction, sans coche, sans minuteur.
  - **Jamais dans les notes** : épingle retirée avant la fin ou remplacée par une autre ; message effacé par son auteur avant la fin ; message protégé, à vue unique, question, sondage, rendez-vous sûr, position en
    direct, contact, gros fichier pas encore téléchargé.
  - **Les notes ne s'effacent jamais seules**, même si leur auteur est bloqué ensuite. Toucher une note ouvre son menu (choisir, copier, supprimer, D42-302) ; la fiche des notes les nettoie toutes.
  - **L'auteur le sait** : l'épingle se voit sur sa bulle, et les infos du message disent « Épinglé par Lina », puis « Ensuite, dans ses notes ». Il peut effacer son message avant la fin : il n'entre alors pas dans les notes.
  - **Serveur** : il n'apprend rien. L'épingle voyage chiffrée et la note naît sur l'appareil, une seule fois, même si l'app était fermée à l'heure dite.
  - **Limite qui reste** : un message qui devait s'effacer peut donc être gardé par l'autre, et effacer la discussion après coup ne retire pas la note. Une capture d'écran ou une app modifiée le permettait déjà ; pour
    un texte qui ne doit jamais rester, il y a le message protégé et la vue unique, qui ne s'épinglent pas.
  - **Codé, moteur, pont et source de l'app** (1er janvier 2027) :
    - les notes sont une discussion à part sur l'appareil, sans personne en face : rien n'en part. Leur clé n'est celle d'aucun compte. Elles sont chiffrées et survivent à « Se déconnecter » comme les discussions ;
    - **une seule fois** : la note est écrite avant que le message quitte la discussion, sous le même identifiant. App tuée entre les deux : une note, ni zéro ni deux ;
    - **effacé par son auteur avant la fin** : le passage attend que les boîtes soient relues jusqu'au bout. Sans réseau, le message reste donc dans la discussion de qui l'a épinglé jusqu'à la connexion suivante ;
    - **mon propre message** épinglé que l'autre n'a pas encore vu : la note naît à l'heure dite, le message attend toujours d'être vu, puis suit sa durée ;
    - **fichier** : une photo, un vocal ou un document ; l'épingler le télécharge. Un gros fichier pas encore téléchargé, ou le mien (jamais copié par
      l'app), part sans note ;
    - **un compte, un téléphone** : les notes restent sur celui-ci, comme les messages. Un nouveau téléphone ne les a pas ;
    - **app modifiée** : épingler un message le fait partir de chez son auteur au bout de 24 h, et elle peut en garder une copie de toute façon. À deux, effacer pour
      les deux le permettait déjà ;
    - **dans un groupe, épingler le message d'un autre ne le retire à personne** (choix de sécurité, signalé au propriétaire, qui peut revenir dessus) : sinon un membre, ou une app modifiée, ferait disparaître chez
      tous ce qu'il n'a pas le droit d'effacer. À la fin des 24 h, la note naît chez qui a épinglé et le message reprend son heure, ou part si elle est passée. Il ne part avec l'épingle que si son auteur l'a posée.
      Chaque téléphone le vérifie avec l'auteur prouvé par MLS. Un administrateur n'efface pas encore les messages des autres : le jour où il le pourra, son épingle les emportera aussi.
- **D42-301, menu sur deux colonnes, effacer plusieurs appels** (demande du propriétaire, 1er janvier 2027 ; les deux colonnes sont remplacées par D42-302) :
  - **Menu d'un appui long**, sur un message, une note ou une discussion : un petit panneau de deux colonnes, l'icône puis son nom, du côté de la bulle ; ce qui efface en dernier, en rouge. Remplace la ligne de D42-299.
  - **Tenir l'onglet Appels** : on choisit plusieurs appels et on les supprime, comme tenir l'onglet Discussions. Sur ce téléphone seulement ; l'enregistrement d'un appel part avec lui, et la confirmation le dit.
- **D42-302, la glace partout, l'épingle dans la fiche, des notes plus simples** (demandes du propriétaire, 1er janvier 2027) :
  - **Une seule matière, la glace**, sur le modèle d'iOS 26, pour tout ce qui flotte : en-tête, barre de saisie, onglets, menus, réactions, feuilles, panneaux de la carte et de l'appel, petits mots. Le contenu (bulles,
    listes, cartes) reste plein, et jamais de glace sur de la glace. Sur une photo, la glace claire. Le bouton principal est une glace teintée de la couleur du thème.
  - **Tous les thèmes**, clairs, sombres et personnalisés : la glace se calcule à partir des couleurs du thème, sans réglage de plus. Personne ne peut donc faire un thème qui en sort.
  - **Lisible d'abord** : la glace éclaircit le fond le jour et l'assombrit la nuit, pour que les mots se détachent ; elle devient pleine si le téléphone demande moins de transparence ou plus de contraste.
  - **Menu d'un appui long** : une seule colonne étroite, l'icône puis le mot, ce qui efface en dernier, en rouge. Six variantes proposées ; la première est en place en attendant son choix.
  - **Plus de bandeau d'épingle** en haut de la discussion. La bulle garde sa marque ; la fiche montre chaque message épinglé, le temps qui reste et où il ira (« Ensuite, dans mes notes »). Le toucher y ramène.
  - **Notes** : pas de réponse. Menu : choisir, copier, supprimer. Glisser vers la droite supprime. Aucune question, « Annuler » pendant 5 s. Un nombre sur le bouton des notes dit les notes arrivées et pas encore vues ; il ne
    quitte pas le téléphone.
  - **Confirmer une suppression** (appels, discussions, nettoyage) : le même petit panneau, un titre, une ligne, deux boutons.
- **D42-303, réponses du propriétaire** (1er janvier 2027, questions posées une à une ; à porter dans la maquette, l'app, le moteur et le serveur) :
  - **Épingle** : elle garde le message 24 h, même si sa propre durée finissait avant. Seule la personne qui l'a mise peut la retirer. Effacé par son auteur avant la fin, le message n'entre pas dans les notes.
    **Seuls les messages écrits s'épinglent** : ni photo, ni vidéo, ni fichier, ni vocal (remplace « fichier » de D42-300).
  - **Une note venue d'une épingle ne dit pas de qui elle vient** : ni nom, ni photo, ni groupe, à l'écran comme dans ce que l'app garde ; elle pourrait sinon servir de preuve contre son auteur. À gauche, même bulle que dans une
    discussion (remplace « avec le nom de son auteur » de D42-300). Limite : le texte peut nommer quelqu'un.
  - **Notes** : texte et ses propres vocaux, rien d'autre. Garder une note en haut, liste à cocher, chercher. Pas de rappel. Elles passent sur le nouveau téléphone avec le reste du transfert. Compte effacé (13 mois, banni) :
    les notes restent, les messages s'effacent chacun à son heure.
  - **Gros fichier** : 2 Go au plus (et non 3), dans un groupe de 10 personnes au plus (et non 20), auteur et invités compris, pour qu'un groupe ne serve pas au téléchargement illégal. Aucun débit freiné. Au-delà, 50 Mo au plus.
  - **Espace** : retiré des offres et jamais mis en avant. Une même limite de 5 Go pour tous protège le serveur ; pleine, l'app dit d'attendre que le fichier précédent soit reçu.
  - **Identité jetable** : 7 jours, prolongée une seule fois, 14 jours au plus (et non trois fois).
  - **Lien d'un groupe** : on choisit « Pour une personne » (le lien meurt une fois utilisé, 7 jours au plus) ou « Pour plusieurs » (7 jours ou 1 mois). Plus de lien sans fin. Un administrateur accepte toujours. 100 demandes en
    attente au plus ; au-delà, « Trop de demandes pour l'instant, réessayez plus tard ». Contrôle anti-robot avant d'envoyer la demande, le même qu'à la création du compte.
  - **Membre d'un groupe hors contacts** : on s'appelle quand les deux se sont ajoutés.
  - **Épingler le message d'un autre dans un groupe** : ne l'efface jamais chez les autres ; il garde sa durée chez eux.
  - **Âge d'une identité sur la fiche d'un contact** : attesté par le serveur, pour qu'une app modifiée ne puisse pas mentir. Le serveur signe le mois de création de cette identité, lié à sa clé ; l'attestation voyage scellée
    avec le profil et l'app du contact la vérifie. Le serveur n'apprend pas qui la lit. Jamais pour une jetable, jamais la date du compte.
  - **Rendez-vous sûr** : sans réponse, la position part en direct **2 minutes** après l'heure (et non 10).
  - **Canaux** : un compte bloqué n'en crée pas et n'y entre pas, dès le 1er blocage, pendant la durée du blocage seulement (remplace « 3e » de D42-280).
  - **Enregistrer un appel** : rien ne s'enregistre avant l'accord de l'autre.
  - **Discussion cachée** : cachée aussi de la Carte, des catégories et des listes de confidentialité. Dans un groupe commun, la personne reste membre visible.
  - **Menu d'un appui long** : rond derrière chaque icône (n° 3), transparence du n° 5, taille entre le n° 5 et le n° 6.
  - **Envoi direct de téléphone à téléphone** : plus tard (choix de la session, non contesté).
  - **Site** : pas de présentation à la manière d'Apple. Montrer au propriétaire des directions très différentes avant de choisir.
  - **Codé, moteur et pont : épingle et notes** (1er janvier 2027) :
    - **message écrit seulement**, refusé ailleurs à l'envoi comme à la réception : une app modifiée qui épingle une photo ne retient rien chez l'autre. Retirer l'épingle d'un autre ne fait rien ;
    - **la note ne mène à personne** : ni nom, ni clé, ni discussion, ni groupe, ni identifiant du message, ni heure d'origine (elle prend celle où elle entre dans les notes). Son identifiant est tiré au hasard quand on épingle
      et attend dans la discussion ; l'épingle finie, il en part. App tuée entre les deux écritures : une note, pas deux ; il n'y a que dans cet instant que le disque relie les deux. Une ancienne écriture de la
      discussion peut rester chiffrée dans le journal du téléphone jusqu'au tassement suivant ;
    - **épingler de nouveau** un message déjà noté fait une seconde note : rien ne permet plus de savoir qu'il l'était ;
    - **notes d'avant** : à l'ouverture, l'auteur, le nom, l'heure d'envoi et l'identifiant d'origine partent, du disque aussi. Un fichier épinglé, scellé au nom de sa discussion, ne se garde pas ;
    - **à soi** : un texte, une liste (un titre facultatif, une ligne par case, modifiée d'un coup) ou un vocal. Photo, vidéo et document sont refusés par le moteur. Une seule note en haut ;
    - **compte effacé du serveur ou banni** : le serveur refuse la passkey ; elle rouvre alors ce que ce téléphone garde, sans le serveur. Les messages s'effacent à leur heure, les notes restent, rien ne part. Après chaque
      lancement, la passkey est demandée deux fois (le téléphone ne sait pas d'avance que le compte n'existe plus). Ouvrir un autre compte sur ce téléphone ne les efface pas ;
    - **nouveau téléphone** : le transfert n'existe pas encore ; les notes y entreront avec les messages. D'ici là elles restent sur l'ancien ;
    - **app modifiée** : elle peut garder le nom de l'auteur, comme une capture d'écran. Le serveur ne voit ni épingle ni note.
  - **Codé, moteur et pont : âge d'une identité** (1er janvier 2027) :
    - le serveur joint le mois signé à la réponse de chaque écriture d'annuaire ; l'app le vérifie et le garde au coffre privé, avec son entrée ;
    - **aucun message de plus** : il part dans la demande de contact, à la suite de la vignette, et dans l'acceptation, avec la preuve de s'être parlé. Les deux gardent leur taille : le serveur ne voit pas s'il y est ;
    - qui le reçoit vérifie la signature pour l'identité avec qui il parle, puis garde le mois dans son contact. Faux ou absent : pas d'hexagone, la demande ou l'acceptation vaut tout de même ;
    - **app modifiée** : elle peut taire son âge, pas le changer, le prendre à un autre ni le signer. **Serveur menteur** : il peut dire un faux mois, comme il tient déjà l'annuaire ;
    - une **jetable** n'a pas d'âge : le serveur n'en signe pas. Une clé d'identité neuve repart du mois en cours ;
    - **limite** : une personne devenue contact avant que son app ait reçu l'attestation reste sans hexagone jusqu'à une nouvelle demande. Un membre de groupe hors de ses contacts n'en montre pas.

## 15. Décisions du 1er et du 2 janvier 2027

État au 2 janvier ; ce qui reste à faire est dans `docs/suivi/reste-a-faire.md`. Une décision plus récente l'emporte.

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
- **D42-321** (2 janvier 2027), maquette faite : demandes de contact dans « Ajouter un contact », leur nombre sur son bouton, à droite des notes ;
  « Mon QR code » et « Scanner » sur la ligne de l'identité ouverte du menu ; Groupe, Canal, Scanner et Mon QR code en grandes touches ; favoris plus
  petits ; bouclier « vérifié » sur toutes les photos d'une personne, carte et favoris compris, sauf les petites photos d'un groupe ; bandeau du haut
  de même hauteur sur les quatre onglets (Moments : Tous, À voir, Les miens). Fond du bandeau : quatre propositions, choix attendu.
- **D42-322** (2 janvier 2027), maquette faite : le haut des pages flotte à 8 px des bords, la liste passe dessous ; fond nacre un peu transparent avec une
  trame de points légère (encre et uni abandonnés ; nacre seul, trame et bord à bord gardés à l'essai, `data-zone` et `data-bande`) ; légère ombre sous chaque
  ligne ; cadre derrière les photos d'un groupe ; cinq favoris sur une ligne ; QR code et scanner retirés du menu du compte (remplace D42-321) ; « Bloquer »
  dès la troisième demande de la même personne ; thème sombre : rien de clair dans le haut.
- **D42-323** (2 janvier 2027), maquette faite : haut nacré avec trame légère, choix final. En descendant dans une page, il tient sur une ligne (54 px : photo,
  filtres, gestes ; le titre s'efface) et redevient entier en remontant. La loupe s'élargit sur toute la ligne. « + » et nouvel appel en verre teinté (70 %).
  Identité ouverte : coche dans un rond plein. Identité jetable : temps restant sous son nom ; le toucher propose 7 jours de plus, une seule fois (D42-303).
  « Nouvelle discussion » : appeler et écrire, plus de vidéo ; « Nouvel appel » garde les trois.
- **D42-324** (2 janvier 2027), appel d'un contact caché, iPhone fermé (proposé, à vérifier sur un vrai iPhone) : l'app ne demande pas de réveil d'appel pour la boîte
  de cette conversation. Le serveur n'envoie donc pas de réveil PushKit, et Apple n'impose aucun écran. Le manqué est un message rangé, montré après le code.
  Pareil pour un contact en sourdine : le serveur ne sait pas lequel des deux. L'appelant voit un téléphone éteint, comme aujourd'hui.
- **D42-325** (2 janvier 2027), messages : ne plus pouvoir modifier un message lu est accepté, même si cela révèle la lecture ; l'écrire dans l'aide. Une citation reste
  dans la réponse quand le message cité s'efface ; elle part avec la réponse. À trancher : message cité supprimé exprès par son auteur.
- **D42-326** (2 janvier 2027), maquette faite : haut réduit, les gestes ont leur propre fond ; identité ouverte cerclée et teintée de sa couleur, coche blanche sur
  rond plein ; temps d'une jetable à côté de son nom, à toucher ; un seul trait de temps, toujours de la même longueur, qui se vide deux fois moins vite une fois
  prolongé (remplace les deux traits) ; favoris plus larges, même hauteur.
- **D42-327** (2 janvier 2027), maquette faite : la recherche s'élargit jusqu'à la photo du compte, sans la couvrir, dans un seul mouvement. Haut réduit : filtres sans
  pastille de fond, nombres en points, capsule des gestes blanche comme en haut de page. De nuit, coche de couleur sur rond blanc. Nombre de contacts au-dessus
  de la liste. Titre et favoris suivent la largeur de l'écran (essayé de 320 à 480). Petite vibration en épinglant, en archivant et en ajoutant 7 jours.
  Pas de filtre « Non lus ». Haut tout blanc : essai à comparer (`data-haut="blanc"`), à garder ou à retirer selon le choix.
