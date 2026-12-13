# Idées à intégrer : Shhgone, app de messagerie (13 décembre 2026)

Mémoire des décisions et des idées discutées le 13 décembre. Sources : les échanges avec le
propriétaire, et la lecture du projet Privixa (branche `dev`, en lecture seule). Rien de ce qui
suit n'est codé, sauf ce qui est marqué **fait**.

## 0. Orientation (décision du propriétaire, 13 décembre)

- **Shhgone devient d'abord une messagerie** (façon Signal, WhatsApp, Telegram). Le partage de fichiers
  devient secondaire : une option dans la discussion (« Envoyer par lien », quand on ne veut pas l'envoyer
  dans le fil).
- **Éphémère par défaut.**
- **Un seul appareil par compte.** Remplace le multi-appareil validé le 12 décembre
  (`docs/conception/specs/2026-12-12-salon-multi-appareil-design.md`). Si le compte s'ouvre ailleurs,
  l'ancien appareil est déconnecté et le dit clairement. Prévoir le changement de téléphone (passkey ou
  clé de récupération).
- **Notifications comme Signal.** Signal vide (« nouveau message »), sans contenu ni expéditeur, par le
  service d'Apple ou de Google ; l'app réveillée va chercher le message chiffré chez nous.
- **Apps iOS et Android** : elles portent la messagerie.
- **Site.** En attendant les apps, on le garde tel quel, pour voir vers quoi vont les apps. Une fois les
  apps faites, la messagerie web est supprimée ; le site garde trois rôles :
  1. vitrine et téléchargement des apps ;
  2. ouverture des liens de partage dans le navigateur, pour qui n'a pas l'app ;
  3. compte et offre (paiement), si besoin.

## 1. Décisions déjà prises

| Sujet | Décision | État |
|---|---|---|
| Nom | « Salon(s) » devient « Discussion(s) » en français et « Chat(s) » en anglais, dans les textes visibles. L'adresse `/rooms`, le code, les clés i18n et la spécification gardent « salon ». | **Fait** (en local) |
| Partages | Plus de Note ni de Vocal dans les partages. Un lien déjà envoyé qui en contient s'ouvre toujours. | **Fait** (en local) |
| Texte collé | Dans la page d'envoi, un texte collé part comme fichier « Texte collé N.txt ». | **Fait** (en local) |
| Saisie | Plus de vert autour de la zone de saisie d'une discussion. | **Fait** (en local) |
| Vocal en cours | Chez les autres membres : un point rouge qui pulse et une onde, à la place des trois points. | **Fait** (en local) |
| Créer une discussion (téléphone) | Une feuille qui monte du bas (comme WhatsApp) au lieu de la grande fenêtre : nom, durées, gros bouton « Créer ». | À faire, maquette d'abord |
| Derniers réglages retenus | Durée et effacement après lecture retenus pour la prochaine création, dans le **coffre chiffré du compte** (illisible par le serveur, sur les 2 appareils). Ajouter une ligne aux règles du projet. | À faire |
| Ajouter un contact | Quatre façons : depuis une discussion (⋮ d'un membre), lien d'invitation à usage unique, QR en face à face, recherche par pseudo (protections : voir § 3). | Conception à écrire |
| Discussion à deux | Durable tant que les deux sont contacts ; les messages restent éphémères (24 h au plus, ou après lecture). Sur MLS, comme les groupes. | Conception à écrire |
| Abonnement | Pas de pass annuel pour l'instant. | — |
| Partage de fichiers | On le garde, à côté de la messagerie. | — |

## 2. Contacts : principes proposés

- **Pas d'annuaire ouvert.** Le serveur ne publie aucune liste. La recherche par pseudo ne répond qu'au pseudo exact (voir § 3).
- **Invitation à usage unique.** La clé publique est dans la partie `#` du lien, que le serveur ne reçoit jamais. Le lien s'invalide après usage.
- **Confirmation explicite** avant d'ajouter : on voit le pseudo et le code du contact.
- **Liste des contacts et des blocages chiffrée dans le coffre du compte** : le serveur ne connaît jamais le graphe des contacts.
- **Demande de contact** : l'autre accepte avant de voir quoi que ce soit.
- Tout le calcul (codes, QR, invitations) se fait dans le moteur Rust, avec vecteurs de test communs au site et aux apps.

## 3. Questions encore ouvertes

1. **Protections de la recherche par pseudo.** Proposition : pseudo exact seulement, pas de suggestions ; demande à accepter ; recherches limitées par jour ; réglage « Me trouver par mon pseudo » que chacun peut couper. Activé ou désactivé par défaut ?
2. **Changement de clé d'un contact vérifié** : alerte qui bloque l'envoi jusqu'à confirmation (proposé), ou simple message dans le fil ?
3. **Blocage** : silencieux (proposé), ou la personne bloquée est prévenue ?
4. **Idées de Privixa à garder** (§ 4) : vue unique, note à soi-même, recherche et épinglés, changeur de voix.

## 4. Repris de Privixa (avis)

À reprendre, par priorité :

1. **Contacts sans annuaire** (§ 2).
2. **Vérifier un contact** : un code stable par paire de comptes, un QR à scanner, et une alerte si la clé change. Shhgone a déjà un code par membre dans une discussion (`web/src/salon/engine.ts`) ; il faut l'étendre aux contacts.
3. **Demandes de contact**, refus silencieux, blocage.
4. **Photo ou vidéo à vue unique**, en plus des règles d'effacement.
5. **Note à soi-même** : messages et fichiers entre ses deux appareils.
6. **Recherche et messages épinglés**, entièrement sur l'appareil.
7. **Pour les futures apps** : notifications sans contenu ni expéditeur, contenu déchiffré sur l'appareil ; écran masqué dans le sélecteur d'apps et contre les captures (`FLAG_SECURE`) ; verrou par empreinte ou visage ; épinglage TLS avec une clé de secours ; appels avec CallKit et notification VoIP signée.
8. **Test bloquant contre la rétrogradation** : refuser toute suite MLS autre que 0x004E, côté moteur et côté serveur.
9. **Journal d'administration infalsifiable** (chaîné par HMAC), sans adresse IP.
10. **Trafic de couverture** : à évaluer en dernier ; coût élevé pour un gain limité.

Déjà fait dans Shhgone, souvent mieux que Privixa : trames de taille unique, retrait des métadonnées des photos, relais d'appel imposé, groupes MLS post-quantiques, réactions et réponses, nettoyage Unicode.

À ne pas reproduire (faiblesses de Privixa) :
- crypto maison (Sealed Sender, Double Ratchet Kotlin, SPAKE2 assemblé à la main) ;
- crypto différente entre iOS et Android ;
- serveur qui peut voir qui parle à qui pendant 30 jours ;
- adresses IP gardées 7 jours ;
- code PIN cassable hors ligne ;
- détection de jailbreak, App Attest, « effacement sécurisé » sur mémoire flash ;
- warrant canary qui bloque l'app ;
- annuaire de pseudos qu'on peut parcourir ;
- code PIN de contrainte (complexe, effet trompeur) ;
- sauvegarde de l'historique (contraire à l'éphémère).

## 5. Reste à faire déjà connu

- Lot B (téléphone) : glisser pour changer de conversation, retour par le bord gauche, menus en feuille du bas, glisser pour répondre, appui long, animations.
- Lot C : réception en arrière-plan (non-lus, aperçu, sonnerie, brouillon sans ouvrir), avec le bug des appels non reçus.
- Bugs 1.0.8 : appels, synchronisation ordinateur ↔ téléphone et multi-appareil (2 appareils par compte), e-mails.
- Nettoyage après le retrait de Note et Vocal :
  - éditeur de texte du composeur (`openEditor`, sert encore à modifier une note restaurée) ;
  - `web/src/ui/VoiceRecorder.svelte` (seul son type `Voice` sert encore, dans `routes/salon/Micro.svelte`) ;
  - `addVoice` dans `web/src/flows/compose.svelte.ts` ;
  - textes i18n `nav.share.texte`, `nav.share.vocal`, `add.voice`, `add.note`, `hero.lede.voice`, `hero.lede.notes`.
- Spécification : la mettre à jour pour le retrait de Note et Vocal des partages, et pour le nouveau nom visible.
