# Salons façon messagerie — conception (9 décembre 2026)

> Service retiré le 30 décembre 2026 (D42-216).

Décisions du propriétaire du 9 décembre : les choix sont délégués à l'assistant, avec
l'interface de WhatsApp pour modèle. On reprend la disposition et les usages de WhatsApp. On ne reprend jamais
son logo ni ses couleurs (décision n° 4 du 9 décembre) : les couleurs restent celles de Shhdrop.
> **Note du 17 décembre 2026** : la « fenêtre glissante de 60 min » et « liste fermée après 60 min » citées
> ci-dessous sont remplacées le 16 décembre par le verrou d'ouverture (décision du propriétaire ; conception du
> compte par passkey §5.8) : la liste ne se ferme plus d'elle-même, l'app se verrouille ; l'heure du serveur ne sert
> plus à la passkey.

Les décisions marquées « décision de l'assistant » ont été prises sur délégation du propriétaire et
peuvent être revues.

Rien ici ne change la cryptographie (MLS, suite 0x0011 depuis le 24 décembre 2026, avant 0x004E), le protocole ni ce que voit le serveur. Le
test « le serveur ne voit rien » reste bloquant. Les apps natives (D42-20) reprendront la même
disposition.

## 1. Un seul écran de messagerie

- **Parcours.** « Salons » mène, après la passkey si elle est demandée (fenêtre glissante de 60 min,
  inchangée), directement à l'écran de messagerie. La page de cartes, l'étape « Entrer dans le
  salon » et la page « Salon prêt » disparaissent.
- **Plein écran, comme une app** (décision de l'assistant) : ni barre du haut du site ni pied de
  page.
  - Le logo, en bas de la colonne, ramène au site.
  - ⚙ ouvre les Paramètres du compte.
  - L'interrupteur du thème se trouve aussi dans le menu ⚙ : sans pied de page, il serait sinon
    introuvable.
- **Ordinateur (≥ 900 px).**
  - Colonne de gauche, d'environ 360 px :
    - en tête, « Salons », un bouton « + » (nouveau salon), la recherche et les filtres « Tous ·
      Non lus · Créés par moi » ;
    - la liste des salons ;
    - en pied de colonne, une barre fixe : ma pastille, mon pseudo, le logo (retour au site) et ⚙.
  - À droite, la conversation du salon choisi.
  - Les membres et les fichiers s'ouvrent dans un panneau à droite depuis le ⋮ de l'en-tête, comme
    les « Infos du groupe » de WhatsApp.
  - Sans salon choisi, la zone de droite affiche un écran d'accueil sobre : le logo et
    « Choisissez un salon ou créez-en un ».
- **Téléphone.**
  - La liste prend tout l'écran ; toucher un salon ouvre la conversation en plein écran.
  - « ‹ » et le balayage vers la droite ramènent à la liste sans question : décision du 9 décembre,
    qui remplace le n° 9 du 6 décembre.
- **Ligne d'un salon.** Pastille du salon, nom, couronne si je suis admin, aperçu du dernier
  message (« Vous : … », « Lina : … », « 🎤 Message vocal », « 📷 Photo »), heure ou « hier », et
  pastille ronde du nombre de non-lus en couleur d'accent.
  - Tri : le salon le plus récemment actif en premier. C'est une liste de conversations, pas un
    menu : la règle de l'ordre alphabétique ne s'y applique pas.
  - L'aperçu n'est calculé que sur l'appareil, à partir des messages déjà déchiffrés.
- **Création d'un salon.** « + » ouvre une feuille : nom (facultatif), durée de vie, puis « Créer ».
  - Le salon s'ouvre aussitôt dans la liste.
  - En tête de la conversation, une carte « Invitez » propose le lien, le mot de passe, « Copier le
    lien », « Copier le mot de passe » et un QR replié (décision de l'assistant : la question du QR
    reste ouverte, il est donc gardé mais replié).
  - La même carte se retrouve ensuite dans ⋮ → « Inviter ». Le bouton « Partager le lien » reste
    retiré (décision du 9 décembre).
- **Invité sans compte.** Il arrive par le lien et le mot de passe directement dans la conversation,
  dans le même écran, sans colonne de gauche. Sur téléphone, le « ‹ » ramène au site.

## 2. Plusieurs salons connectés en même temps

- **Connexions** (décision de l'assistant, qui remplace « un seul salon ouvert à la fois » proposé
  plus tôt dans la journée) : tant que le site est ouvert dans l'onglet, sur n'importe quelle page,
  chaque salon de la liste garde sa connexion.
  - Les non-lus se comptent en direct.
  - Un appel sonne même quand on n'est pas dans la conversation.
  - Le serveur ne voit pas plus qu'aujourd'hui : une connexion par salon, comme si l'on avait
    plusieurs onglets ouverts.
- **Plafond** (révisé le 10 décembre, décision du propriétaire : le plus haut possible, un WebSocket par
  salon gardé pour que le serveur ne relie pas les salons d'une personne). Le serveur accepte
  désormais 32 WebSocket par adresse (250 par /48 ou par IPv4 depuis le 22 décembre 2026, 64 avant ; correction du
  24 décembre 2026). Le site garde connectés jusqu'à 30 salons, les
  plus récents (2 places laissées à un second onglet ou à un proche derrière la même adresse) ;
  les autres se mettent à jour à l'ouverture de la liste ou du salon. Les salons en arrière-plan
  sont allégés : pas de profil ni de présence envoyés, seulement la réception.
- **Onglet fermé.** Rien ne sonne. Pas de « Web Push » (services de Google, d'Apple ou de Mozilla :
  un tiers et des métadonnées) ; retiré par le propriétaire le 10 décembre.
- **Pastille du nombre de non-lus.**
  - Elle compte les messages reçus depuis ma dernière visite du salon, sur cet appareil. Elle
    s'efface à l'ouverture de la conversation.
  - Sur la ligne de chaque salon, dans la colonne de gauche (photo, nom, membres), comme WhatsApp.
    Pas dans le titre de l'onglet (décision du propriétaire du 10 décembre).
  - Pastille sur l'onglet « Salons » de la barre du bas et du menu.
- **Notification du système** (facultative, demandée seulement après un geste, depuis ⚙ →
  « Notifications ») : quand l'onglet est caché, « Nouveau message » ou « Appel entrant » par
  défaut. Réglage « Détails dans les notifications » (décision du 10 décembre, façon WhatsApp) :
  nom et photo du salon, et qui écrit ; jamais le texte du message. Coupé par défaut : le centre
  de notifications de l'appareil garde ce qu'il affiche.
- **Appel entrant hors de la conversation.**
  - Une feuille d'appel s'affiche par-dessus l'écran en cours (liste, autre salon ou autre page du
    site) avec le nom du salon, qui appelle, « Refuser » en rouge et « Accepter » en vert-accent, et
    la sonnerie.
  - Le clavier se ferme s'il est ouvert.
  - « Accepter » ouvre la conversation de ce salon et rejoint l'appel.
- **Appel en cours et navigation.** Quitter la conversation ne raccroche plus. Un bandeau « Appel en
  cours · 02:31 — Revenir » reste en haut de l'écran, comme dans WhatsApp. Raccrocher reste un geste
  explicite.

## 3. Messages système

- **Rendu.** Une ligne centrée, en petit, avec une icône, entre deux traits fins :
  « ——  Lina a rejoint le salon  —— ». Le fond est neutre, pas en bulle. Les messages système ne
  sont pas des messages : ils n'ont ni ⋮ ni réaction, et ne comptent pas dans les non-lus, sauf un
  appel manqué.
- **Types** :
  - arrivée, départ et exclusion d'un membre ;
  - changement de la règle d'effacement ;
  - nouveau lien et mot de passe ;
  - fin du salon bientôt (1 h, 10 min) ;
  - appel : lancé, manqué (icône rouge), refusé, terminé avec sa durée, rejoint ;
  - messages d'avant illisibles sur cet appareil ;
  - messages expirés sans lecture.
- **Mise en avant.** L'appel manqué et la fin du salon bientôt ressortent en couleur d'alerte.

## 4. Conversation (demandes G à O du 9 décembre)

- **Bulles.** Le ⋮ d'une bulle est à sa droite, même pour mes messages. L'appui long, ou ⋮, ouvre le
  menu d'un message :
  - la barre de réactions rapides, avec « + » ;
  - la carte Répondre, Copier, Modifier (mes messages), Infos (mes messages), puis Supprimer en
    rouge, séparé par un trait.
- **En-tête.**
  - « ‹ » (téléphone), pastille et nom du salon, puis en dessous « N en ligne » ou « Lina écrit… ».
  - Une pilule avec l'appel vocal à gauche et la vidéo à droite.
  - Le ⋮ du salon :
    - « Paramètres du salon », « Fichiers », « Inviter » et « Rechercher », dans l'ordre
      alphabétique ;
    - puis « Quitter le salon » (non-admins) ou « Détruire le salon » (admin), en rouge et en
      dernier ; une seule confirmation.
- **Clavier ouvert.** L'en-tête est compact et la liste occupe toute la hauteur.
- **Saisie.**
  - Sur téléphone, pas de bouton émoji (le clavier en a) ; sur ordinateur, choisir un émoji
    l'insère dans le texte.
  - Champ vide : un micro, qui lance un message vocal (enregistrement façon WhatsApp). Champ
    rempli : un bouton Envoyer.
- **Messages vocaux, Fichiers et Paramètres du salon** : comme décidé (I, M et K).
- **Effacement après lecture.** Chez l'expéditeur, le décompte attend le dernier lecteur, 24 h au
  plus. La bulle affiche alors « 1/3 lu ».
- **Arrivants.** Ils ne voient jamais l'historique d'avant leur arrivée.

## 5. Ce qui ne change pas

- Le relais TURN reste obligatoire pour les appels.
- Les limites de l'offre ne changent pas : 1 salon créé par jour en gratuit, rejoindre sans limite.
- Aucune ressource tierce.
- L'heure du serveur sert pour la passkey (60 min).
- Le serveur ne reçoit aucun pseudo, aucun nom de salon ni aucun contenu en clair.

## 6. Tests exigés

- **Disposition.** Liste et conversation à 1280 et 390 px, en thème clair et sombre.
- **Navigation.** Balayage vers la liste sans question.
- **Appel entrant.** Appel sonné depuis un autre salon ou une autre page, accepté puis refusé.
- **Appel en cours.** Le bandeau reste quand on quitte la conversation.
- **Non-lus.** Pastilles et titre de l'onglet.
- **Notifications.** Notification générique, sans aucun nom.
- **Messages système.** Chaque type a son rendu.
- **Invité sans compte.** Il n'a pas de colonne de gauche.
- **Sécurité.** Le test « le serveur ne voit rien » passe toujours.

## 7. Reste à décider (propriétaire)

1. **Notifications onglet fermé (Web Push).** Elles passent par un service tiers du fabricant du
   navigateur. Recommandation : non pour le site, oui dans les apps natives.
2. **QR code** : le garder replié (choix actuel), l'afficher en grand ou le supprimer.
3. **Barre du bas du téléphone.** L'ordre alphabétique la fait changer d'une langue à l'autre.
   Recommandation : un ordre fixe pour la barre d'onglets, l'ordre alphabétique pour les menus
   seulement.

## 8. Décisions de l'agent (phase 1, là où la conception est muette)

Chaque fois, le choix le plus proche de WhatsApp ; à confirmer ou à changer par le propriétaire.

- **Vocal.**
  - Plus de bouton « Enregistrer » sous une bulle vocale (WhatsApp n'en a pas), et les vocaux ne
    sont plus dans « Fichiers » (demande M) : un vocal ne se télécharge donc plus. À confirmer.
  - Onde de la bulle : 48 barres, calculées sur l'appareil (`decodeAudioData` d'un
    `OfflineAudioContext`, jamais sur un flux d'appel), lues seulement depuis une adresse `blob:`
    locale (`web/src/salon/onde-vocal.ts`).
- **Fichiers.**
  - Le badge « Nouveau » disparaît (WhatsApp n'en a pas).
  - L'état « téléchargé » (coche) n'est gardé qu'en mémoire de la page : rien n'est écrit sur
    l'appareil ; après un rechargement, l'icône redevient « télécharger ».
- **Liste des salons.**
  - Aperçu et non-lus : en mémoire de la page seulement (rien sur l'appareil ni sur le serveur),
    oubliés quand la liste se ferme (60 min, déconnexion). En phase 1, un seul salon est connecté :
    seule sa ligne a un aperçu (« Vous : … », « Lina : … », ou la sorte d'une pièce) ; les autres
    lignes n'en ont pas encore (phase 2, §2).
  - Pastille d'un salon : initiale du nom et couleur tirée de l'identifiant local de l'entrée
    (jamais envoyé).
  - Filtres « Tous · Non lus · Créés par moi » en contrôle segmenté sur une ligne ; recherche par
    nom, sans accents ni casse.
  - Salons terminés : grisés en bas de la liste, avec « × » (retirer de la liste) et « Effacer
    l'historique », comme avant.
  - Téléphone : ⚙ dans l'en-tête de la liste (la barre d'onglets du compte occupe le bas) ; la
    barre de profil (pastille, pseudo, logo, ⚙) n'apparaît qu'à partir de 768 px.
- **Navigation.**
  - « Suivant » après « Précédent » : l'entrée d'historique de « /room » garde l'identifiant local
    de l'entrée de la liste (jamais le lien ni une clé) ; la page du salon rouvre ce salon depuis
    la liste du compte (passkey d'abord si la liste est fermée), jamais « Lien incomplet ». Salon
    absent ou terminé : retour à la liste.
  - Téléphone : « ‹ » de l'en-tête ramène à la liste (même effet que Précédent quand on vient de
    la liste) ; sur ordinateur, il est caché (la liste est à gauche). L'invité sans compte garde
    « Retour au site ».
  - Sans compte, sur téléphone, la page « Salons » garde la barre du site (son menu ☰ est le seul
    chemin vers le reste du site).
- **Création.**
  - Le créateur entre aussitôt, sans la page « Salon prêt », quand le salon est gardé dans la
    liste et que rien n'est à confirmer. Sinon (appareil qui ne peut rien garder : lien de gestion
    à garder soi-même ; passkey à confirmer), l'ancienne page reste le repli.
  - « Inviter » dans ⋮ : seulement pour le créateur (lui seul peut créer un nouveau lien). Le mot
    de passe n'étant connu qu'à la création (jamais gardé), après un rechargement la feuille
    propose « Nouveau lien d'invitation » avec sa confirmation.

- **Conversation.**
  - Menu d'un message (H1) : la sélection de texte dans le fil est retirée (l'appui long ouvre le
    menu, comme WhatsApp) ; « Copier » la remplace. « Supprimer » garde son libellé actuel,
    « Retirer pour tous », et sa confirmation.
  - En-tête (H2) : la colonne des participants disparaît ; les membres (une ligne chacun, la mienne
    en tête, en ligne d'abord), la fin du salon et « Couper le son » passent dans « Paramètres du
    salon ». Mon code de vérification est dans ma ligne.
  - Clavier ouvert (L2) : l'état sous le nom est caché et l'en-tête réduit ; la saisie est limitée
    à 30 % de la hauteur visible.
- **Messages système (§3).**
  - Rendu : ligne centrée, icône, deux traits fins ; la fin bientôt et l'appel manqué en couleur
    d'alerte. Ni ⋮ ni réaction.
  - Appels : lancé, rejoint, refusé, manqué, terminé avec la durée. Ces lignes sont déduites sur
    l'appareil des changements d'état de l'appel (`web/src/salon/suivi-appel.ts`) : rien n'est
    envoyé, et chacun ne voit que ce que son appareil a vu (pas de ligne pour un appel entre
    d'autres qui ne nous vise pas).

### Écarts et risques signalés

- **Moyenne — « Rechercher » dans ⋮ (§4) contre la demande K.** §4 met « Rechercher » dans le ⋮ du
  salon ; la demande K ne le cite pas, et la recherche dans la conversation n'existe pas encore. La
  phase 1 suit K (Fichiers, Inviter, Paramètres du salon). Correction proposée : décider si la
  recherche dans le fil (sur l'appareil seulement) fait partie de la phase 2.
- **Faible — appel manqué et non-lus (§3).** L'appel manqué n'est pas encore compté dans les
  non-lus de la ligne : un message système n'a pas d'état « vu ». Correction proposée : le compter
  jusqu'à l'ouverture du salon, avec les non-lus de la phase 2.
- **Corrigé — session du compte restaurée après le chargement.** Un lien d'invitation ouvert dans
  une page neuve, avec un compte, remontait la page du salon quand la session revenait : le lien,
  déjà lu, manquait (« Lien incomplet »). La messagerie garde désormais la même page du salon avec
  ou sans compte (seule la mise en page change).

- **Moyenne — création dans une feuille (§1).** La conception demande une feuille (nom, durée,
  « Créer ») ; la phase 1 garde la page de création (« /room/new »), ouverte dans la zone de droite
  sur ordinateur et en plein écran sur téléphone, parce qu'elle porte aussi les limites de l'offre
  et la passkey avant création. Correction proposée : la transformer en feuille dans un lot à part.
- **Moyenne — retirer de la liste un salon en cours.** La page de cartes le permettait ; la liste
  de messagerie ne le permet plus que pour un salon terminé. WhatsApp le fait par un appui long sur
  la ligne. Correction proposée : appui long ou ⋮ sur la ligne → « Retirer de la liste ».
- **Corrigé — mot de passe gardé du créateur (D42-113, 4).** La page de cartes le montrait masqué,
  avec « Afficher » et « Copier » ; la liste de messagerie l'avait perdu, et « Inviter » proposait
  seulement un nouveau lien après un rechargement. Désormais ⋮ → « Inviter » reprend, pour le
  créateur, le lien et le mot de passe gardés scellés avec le retour, le mot de passe masqué (œil
  pour l'afficher, « Copier ») ; rien pour un salon rejoint (`Invitez.test.ts`,
  `salon-entree-libre.spec.ts`).
- **Corrigé — filtres sur deux lignes.** « Tous · Non lus · Créés par moi » prend toute la largeur
  de la colonne, libellés jamais coupés (`salons-messagerie.spec.ts` le mesure à 1280 et 390 px).
- **Faible — places libres.** L'en-tête ne montre plus les places libres (H2) ; la vitrine
  (`Vitrine.svelte`, texte `salon.vitrine.resume`) dit encore « L'en-tête montre les places
  libres ». Correction proposée : retirer les places de la vitrine, ou les remettre dans
  « Paramètres du salon ».
- **Faible — copier l'invitation depuis la liste.** Retiré de la liste : il passe par ⋮ → Inviter
  dans le salon.
