# Étude : Web Push pour la demande d'un nouvel appareil (20 décembre 2026)

Demandée par le propriétaire le 20 décembre 2026, après D42-119. Question : prévenir l'appareil connu d'une
demande de nouvel appareil **même app fermée**. Rien n'est codé.

**Décision du propriétaire (20 décembre 2026) : pas de Web Push ni de notification du navigateur sur le site ; seules
comptent les apps natives.** La demande se voit sur le site app ouverte (au plus 20 s) ou en y revenant. Les apps
natives préviendront l'appareil connu par une notification vide à texte fixe (iOS : service d'Apple, seul moyen ;
Android : UnifiedPush ou Google, à choisir à la construction des apps). L'étude ci-dessous reste pour mémoire.

## 1. Comment ça marche

1. Sur l'appareil connu, la personne active l'alerte. Le navigateur s'abonne au service de notification
   de son éditeur (Google pour Chrome et Android, Apple pour Safari et iOS, Mozilla pour Firefox,
   Microsoft pour Edge) et rend une **adresse d'abonnement** (URL opaque).
2. Le site envoie cette adresse à notre serveur.
3. À une nouvelle demande, notre serveur envoie une requête à cette adresse ; le service réveille le
   **service worker** du site sur l'appareil, qui affiche la notification. Un clic ouvre la page Compte,
   où Accepter demande la passkey (Face ID) comme aujourd'hui.

## 2. Version proposée, la plus petite

- **Notification vide** : aucune donnée envoyée, donc pas de chiffrement de charge (RFC 8291) à écrire
  ni à auditer. Le service worker affiche un texte fixe : « Un nouvel appareil demande à entrer dans
  votre compte. » Ni pseudo, ni date, ni appareil.
- **Signature VAPID** (RFC 8292, ES256) : bibliothèque standard de Go (`crypto/ecdsa`), aucune
  dépendance. Clé VAPID tirée par le serveur au premier démarrage et gardée dans son dossier de données :
  rien à taper pour le propriétaire.
- **Abonnement en mémoire seulement** (comme le prévoit déjà spec §38.9.8) : rien sur disque. Le site le
  renvoie à chaque ouverture ; après un redémarrage du serveur, l'alerte manque seulement si l'appareil
  connu n'a pas rouvert l'app depuis (dit à l'écran). Un par appareil connu, 10 au plus par compte ;
  oublié à « Se déconnecter », à la désactivation et quand le service répond 404 ou 410.
- **Liste fermée d'hôtes** contre la falsification de requête côté serveur : `fcm.googleapis.com`,
  `updates.push.services.mozilla.com`, `web.push.apple.com`, `*.notify.windows.com`. Toute autre
  adresse est refusée.
- **Désactivée par défaut**, réglage « Me prévenir sur cet appareil » dans « Appareils et passkeys »,
  avec le « i » : « Apple, Google ou Mozilla sauront que cet appareil reçoit une alerte de Shhgone,
  jamais son contenu. »
- **Service worker minimal** : seulement `push` et `notificationclick`, **aucune** interception des
  requêtes ni cache (pas de risque de vieille version du site servie). CSP : `worker-src` passe de
  `blob:` à `blob: 'self'` pour ce seul fichier.
- **Apps natives** (plus tard) : mêmes services (APNs, FCM), même notification vide et même texte. Le
  choix reste valable tel quel.

## 3. Où ça marche

| Appareil | App fermée |
|---|---|
| Android (Chrome, Firefox, Edge) | Oui |
| Ordinateur | Seulement si le navigateur tourne (fenêtre ou en arrière-plan) |
| iPhone, iPad (iOS 16.4 et plus) | **Seulement si Shhgone est ajouté à l'écran d'accueil** ; jamais dans Safari ouvert normalement |

À vérifier sur appareils réels avant d'annoncer (notification vide sur iOS surtout).

## 4. Risques (signalés)

- **Grave, confidentialité** : l'adresse d'abonnement identifie une installation du navigateur chez
  Google ou Apple. Notre serveur, en la tenant liée au compte, relie le compte anonyme à un appareil que
  Google ou Apple peuvent rattacher à une personne (compte Google, identifiant Apple), sur réquisition
  chez nous **et** chez eux. Atténué par : mémoire seulement, option désactivée par défaut, dite
  honnêtement. Non supprimable : c'est le principe même de Web Push.
- **Moyenne** : Google ou Apple apprennent « cet appareil a reçu une alerte de Shhgone à telle heure ».
  Événement rare (une demande de nouvel appareil), sans contenu.
- **Contradiction** : le propriétaire a retiré Web Push des messages le 10 décembre (conception de la
  messagerie : « un tiers et des métadonnées »). Cette étude ne vaut que pour cette alerte rare ; ne pas
  l'étendre aux messages sans nouvelle décision.
- **Premier service worker du site** : UI §14.1 dit « sans service worker » ; à modifier si accepté.

## 5. Coût

Environ 1,5 à 2 jours : serveur (2 routes, envoi signé, liste d'hôtes, bancs), site (service worker,
réglage, abonnement, textes FR et EN), tests (Go avec faux service de notification, navigateur pour le
service worker), captures, conception. Le test « le serveur ne voit rien » ne change pas : rien n'est
écrit sur disque.

## 6. Recommandation

Le faire, dans la version de §2 (vide, en mémoire, désactivée par défaut, alerte du nouvel appareil
seulement). Gain réel pour la sécurité : la vraie personne apprend tout de suite qu'un voleur essaie
d'entrer, sans attendre d'ouvrir l'app, et peut refuser. Le risque de §4 reste au choix de chacun.
