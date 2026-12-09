# Salons façon messagerie — conception (9 décembre 2026)

Décisions du propriétaire du 9 décembre : « prends les meilleures décisions, cale-toi au mieux sur
l'interface de WhatsApp ». On reprend la disposition et les usages de WhatsApp. On ne reprend jamais
son logo ni ses couleurs (décision n° 4 du 9 décembre) : les couleurs restent celles de Shhdrop.
Les décisions marquées « décision de l'assistant » ont été prises sur délégation du propriétaire et
peuvent être revues.

Rien ici ne change la cryptographie (MLS, suite 0x004E), le protocole ni ce que voit le serveur. Le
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
- **Plafond.** Au-delà de 20 salons, seuls les 20 plus récents restent connectés en continu. Les
  autres se mettent à jour à l'ouverture de la liste.
- **Onglet fermé.** Rien ne sonne. Les notifications « Web Push » passeraient par les services de
  Google, d'Apple ou de Mozilla, ce qui est un tiers et un risque de métadonnées : à décider par le
  propriétaire, voir §7.
- **Pastille du nombre de non-lus.**
  - Elle compte les messages reçus depuis ma dernière visite du salon, sur cet appareil. Elle
    s'efface à l'ouverture de la conversation.
  - Total des non-lus dans le titre de l'onglet : « (3) Shhdrop ».
  - Pastille sur l'onglet « Salons » de la barre du bas et du menu.
- **Notification du système** (facultative, demandée seulement après un geste, depuis ⚙ →
  « Notifications ») : quand l'onglet est caché, une notification générique « Nouveau message » ou
  « Appel entrant ». Elle ne montre jamais le nom du salon, le pseudo ni le contenu : le centre de
  notifications de l'appareil les garderait.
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
