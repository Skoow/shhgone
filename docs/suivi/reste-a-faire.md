# Reste à faire (tenu à jour : on retire ce qui est fait)

Mis à jour le 12 décembre 2026. Les améliorations relevées en chemin sont en fin de fichier.

## 1.0.8 : avancement
Décisions du 12 décembre : travail sur `main` ; push après chaque lot validé en captures, tests seulement à
la fin (suite complète et CI avant l'étiquette) ; barre du bas en ordre fixe (Nouveau, Partages, Salons,
Compte, Déconnexion) ; un nouvel arrivant dans un salon ne lit pas les messages d'avant son arrivée.
Captures : `web/ui-e2e/revue.spec.ts` (SHH_REVUE=1). Lots 1 à 3 faits et poussés.
- [ ] Lot 4, Salons (en revue ; 2 commits locaux, pas encore poussés). Fait : liste sans filtres, logo, date
  de fin, sablier sous 1 h, ⋮ sur la ligne du salon (ordinateur) ; sans session : passkey seule au centre ;
  en-tête : membres en ligne (pseudos jusqu'à 3, sinon le nombre), bulle Fichiers ; ⋮ admin (Inviter,
  Mettre en sourdine, Paramètres, Vérifier le chiffrement), ⋮ membre (Membres, sourdine, vérifier,
  Quitter) ; Détruire seulement dans les Paramètres ; nom changé dans les Paramètres ; Invitez : QR centré
  et nouveau lien. Reste (retours du 12 décembre) :
  - en-tête sur 3 lignes : nom, qui est en ligne, temps restant du salon ; téléphone : pastilles
    entrelacées au lieu des pseudos ;
  - Paramètres : nom affiché avec un crayon dans une petite carte, champ seulement en édition ;
  - « Signaler ce salon » : dans le ⋮ du membre (plus dans Membres) ;
  - en bas à gauche du fil : pastille, pseudo et action (« écrit… », « enregistre un vocal… »,
    « envoie un fichier… ») : nouveaux signaux chiffrés entre membres ;
  - bulle d'un message : temps restant avant effacement en haut à droite, dans une petite pastille ;
  - moteur : UN code du salon (epoch authenticator MLS) au lieu d'un code par membre ;
  - effacement après lecture : « Dès lu · 5 min · 1 h » (« Dès lu » remplace 1 min, quelques secondes
    pour finir de lire).
- [ ] Lots 5 à 9 : interface des appels, bugs des salons (dont la synchro ordinateur ↔ téléphone, plus bas),
  messagerie phase 2, port 443, tests complets.
- À reparler plus tard (demande du propriétaire du 12 décembre, rien de décidé) : évolution du service
  (particuliers ou professionnels, liens entre Partages et Salons, contacts, conversations à deux).
- À revoir aux tests de la fin : tests qui attendent l'ancien interrupteur du thème (role=switch),
  l'ordre alphabétique de la barre du bas, le pied de page sur toutes les pages, `data-offers-pieces`, le
  schéma de « La vie d'un lien », `data-vues`, `data-share-remove`, `shares.vue.*`, `shares.recus.empty.*`,
  le volet « Ouverts », `data-pw-off`, le bouton « Salon » de l'envoi, `data-share-tag`, la ligne de fin
  de Lien prêt ; salons : filtres retirés, crayon du nom (`data-salon-renommer`), codes dans Membres,
  « Couper le son » dans les Paramètres (`data-opt-notif` passé dans le ⋮), `data-opt-fichiers`,
  `data-opt-detruire`, libellés « 1 min après lecture » ; clés i18n devenues inutiles (`ready.col.when`,
  `ready.selfdestruct`, `ready.left`, `shares.tag.on/off`, `salon.code.plus`, `salon.code.createur`,
  `salon.code.voir`, `salon.code.annuler`, `salon.regle.honnete`, `salon.nom.renommer/nommer/annuler`).

## Audit de sécurité du 12 décembre (demande du propriétaire, 20 points)
- [ ] Rapport au propriétaire, point par point.
- Corrigé (non poussé) : relecture OxaPay qui refuse une facture du bac à sable quand le service est réel
  (et l'inverse) ; limite des échecs de connexion par passkey réservée d'un coup (plus de requêtes
  simultanées qui passent toutes) ; en-têtes de sécurité ajoutés par Caddy aux réponses d'erreur que le
  serveur Go écrit avant ses gestionnaires (400, 431) et à ses propres 413/502.
- [x] Notes vocales des salons (point 12) : 3 notes en cours au plus par place, 60 commencées par heure
  et par connexion (180 par /48) ; toujours hors des budgets d'octets (14 décembre).
- [x] Réexamen des 5 exceptions Rust (14 décembre) : aucun correctif atteignable avec OpenMLS 0.9.2 (seule
  la préversion 0.10.0-rc.2 avance) ; nouvelle date le 15 janvier 2027 dans `engine/.cargo/audit.toml` et
  `deploy/osv-exceptions.txt`.
- [ ] Propriétaire : `libcrux-sha3` 0.0.10 est compilé et exécuté dans le salon (dépendance obligatoire de
  hpke-rs 0.7.0 : SHAKE256 de la dérivation des clés HPKE X-Wing de la suite 0x004E), contrairement à
  « libcrux non utilisé » (revue du 1er décembre) et à la règle « jamais libcrux » ; hpke-rs 0.8 le garde
  (0.0.13). Décider : exception écrite, ou correctif à proposer en amont.
- [ ] Propriétaire : `altcha-lib-go` v1 a une faille (GO-2026-7011) dans une fonction que nous n'appelons pas
  (`govulncheck` : 0 appel). Revue du 14 décembre (`docs/conception/revues/2026-12-14-revue-altcha-v2.md`) :
  la v2 est un autre protocole (format du défi et de la solution incompatible avec le site) ; passage refusé.
  À décider : retirer la dépendance (deux calculs SHA-256 et HMAC-SHA-256 de la bibliothèque standard,
  même format, vecteur figé ; recommandé) ou garder la v1.0.0 avec une exception datée.
- [ ] Propriétaire : anciennes branches encore sur GitHub (`plan-1-*`, `plan-2-ecrans`, 3 branches Dependabot,
  branche locale `s3-paypal-connu`) : elles gardent l'historique d'avant le 2 décembre ; à supprimer.

## Version 1.0.6 (correctif d'installation)
L'installation de la 1.0.5 s'est arrêtée le 10 décembre : « ARRÊT : des fichiers ont changé ».
Rien de suspect : les 328 fichiers changés sont ceux de la mise à jour, mais le contrôle n'en listait
que 200 et ne pouvait donc pas accepter les 128 autres (corrigé : `integrite.sh verifier
--sans-courriel` liste tout). Le site tourne toujours en 1.0.4. **Ne pas lancer `urgence.sh
integrite`** pour ce cas : il prendrait la mise à jour pour une compromission.
L'étiquette `web-v1.0.5` reste en place, sans être installée.

Commandes, dans l'ordre (serveur : en root, `sudo -i`, dans sa propre fenêtre SSH) :
1. Fait le 10 décembre : copie du dépôt remise sur la 1.0.4, droits de tous les fichiers du dépôt remis
   à ceux de git (644 et 755 ; les 0600 venaient de la 1.0.1), base d'intégrité refaite avec la liste
   exacte, contrôle « rien de changé » ; `SHH_VOLUME_UUID` ajouté (base `ea5c-9ebe-86af-d8aa`) ;
   `/root/attendu-1.0.4` supprimé ; versions du système notées dans `deploy/README.md`.
2. PC (`C:\Users\Skoo-PC\shhgone`), commit `1893fa474d64300c5200af0ef7bd6056d4bcb1b1` (CI verte, tests navigateur compris) :
   `git fetch origin`, `git tag web-v1.0.6 1893fa474d64300c5200af0ef7bd6056d4bcb1b1`, `git push origin web-v1.0.6`.
3. Serveur : `cd /opt/shhdrop && git fetch origin && deploy/maj.sh 1.0.6 1893fa474d64300c5200af0ef7bd6056d4bcb1b1`.
4. Serveur, après l'installation :
   - facultatif : jeton GitHub du rapport du lundi, `deploy/README.md` « Jeton GitHub en lecture
     seule » étapes 1 à 5, puis `cd /opt/shhdrop && deploy/secret.sh alerte_github_jeton` (saisie masquée) ;
   - e-mail d'essai : `/opt/shhdrop/deploy/alerte.sh --essai` ;
   - `reboot` au moment choisi (règles d'audit) ; l'e-mail « le serveur a redémarré » qui suit est normal.

## 1.0.7 : correction des appels (11 décembre)
Commit `7fcb17e9259952b4c8fb71a1237cae65a4bd69ac` : appels ouverts sans paiement, et Go 1.27.5 (correctif de
sécurité GO-2026-7052). CI verte : contrôle du push, tests navigateur des appels (job `appels`) et test
« production : paiement fermé ».
1. PC (`C:\Users\Skoo-PC\shhgone`) : `git fetch origin`, `git tag web-v1.0.7 7fcb17e9259952b4c8fb71a1237cae65a4bd69ac`,
   `git push origin web-v1.0.7` ; attendre que le workflow `release` soit vert (onglet Actions).
2. Serveur (root) : `cd /opt/shhdrop && git fetch origin && deploy/maj.sh 1.0.7 7fcb17e9259952b4c8fb71a1237cae65a4bd69ac`.
3. Vérifier : `deploy/etat.sh` doit dire « appels annoncés par le site : ouverts » ; puis appel réel entre deux
   appareils, après un rechargement et depuis la page Salons.
4. Puis l'étape 4 ci-dessus (e-mail d'essai, `reboot`).

## Bugs et retours encore ouverts (10 et 11 décembre)
- [ ] **Bug** (capture du 10 décembre, 22 h 19) : même compte ouvert dans un salon sur l'ordinateur, puis sur
  le téléphone. Le téléphone affiche « Vous êtes revenu : les messages envoyés avant votre retour ne peuvent
  pas être relus sur cet appareil », aucun message, et « Doucement : envoi repris dans 1 s » en boucle.
  Piste : les deux appareils prennent la même place (siège) et se remplacent l'un l'autre à chaque
  reconnexion, ce qui déclenche le frein d'envoi. À reproduire (test à deux navigateurs, même compte), puis
  décider : une place par appareil, ou le second appareil prévient que le salon est ouvert ailleurs.
- [ ] **Bug** (capture du 11 décembre, 1.0.7) : retour dans un salon de la veille, « Vous êtes revenu : les
  messages envoyés avant votre retour ne peuvent pas être relus sur cet appareil ». Règle (salon v3 §5.3,
  décision du 6 décembre) : un membre qui revient retrouve tous les messages encore en vie (24 h au plus) ;
  cette ligne est le repli (état de l'appareil absent, illisible, siège pris ailleurs ou état en retard).
  Trouver lequel (même compte sur un autre appareil entre-temps ? redémarrage du serveur ?), le reproduire
  par un test, corriger. Lié au bug « même compte sur deux appareils ». Question au propriétaire : un
  nouvel arrivant (pas un retour) doit-il lire les messages d'avant son arrivée ? Réponse du propriétaire
  (12 décembre) : non. Même compte sur deux appareils : la même place, et chaque appareil voit les messages
  encore à lire et peut envoyer (vrai multi-appareil) ; conception à écrire avant de coder.
- [ ] **Bug appels en vrai** (11 décembre, 1.0.7 en service) : iPhone Chrome appelle, Firefox sur PC ne voit pas la
  carte « Décrocher » et ça sonne sans fin chez l'appelant ; iPhone Firefox ↔ iPhone Chrome : ne marche pas
  non plus. Premier appel du jour, page ouverte, un seul appareil chacun. Au labo, tout passe (WebKit ↔
  Firefox, 11 décembre, et toute la matrice) : la cause est propre aux vrais appareils ou à la production.
  Pistes : file d'envoi bloquée après une reprise (rien n'est chiffré avant le Commit de renouvellement),
  frein d'envoi, minuteries d'iOS. Essai de bout en bout contre la production à faire. Plus aucun essai de
  navigateur (Firefox, matrice) : décision du propriétaire du 13 décembre, le service ne sera accessible que
  par les apps natives iOS et Android, pas par le web.
- [ ] Image de l'appel (corrigée sur `main`) : à essayer sur vrais téléphones ; reste le téléphone tourné en
  cours d'appel et le même réglage pour les photos et vidéos d'un partage (`web/src/media/capture.ts`).
- [ ] **Boutons de l'appel sur deux lignes** (demande du 11 décembre) : en haut Micro, Caméra, Haut-parleur,
  Son ; dessous Ajouter, Raccrocher (rangement à revoir si besoin, mais toujours sur deux lignes).
  « Haut-parleur » passe le son de l'écouteur au haut-parleur (voir ci-dessous) ; « Son » coupe le son
  des autres (muet), ce que ne fait pas le bouton « Son » actuel (choix de la sortie audio). Où placer
  « Retourner » (caméra), à proposer. Captures téléphone et ordinateur.
- [ ] **Son de l'appel par l'écouteur** (demande du 11 décembre) : sur téléphone, le son sort par défaut de
  l'écouteur (en haut), le bouton « Haut-parleur » le passe sur le haut-parleur (mains libres). iPhone :
  `navigator.audioSession` (WebKit) ; Android : à vérifier ; à essayer sur vrais appareils.
- [ ] **Sonnerie débloquée** : son activé au premier geste dans le salon, sinon mention « Touchez pour
  activer la sonnerie ». Page fermée : impossible sans notifications push (tiers : Apple, Google) ; décision
  du propriétaire attendue.
- [ ] Historique des salons : « Effacer l'historique » (ou retirer un salon terminé) sur un appareil efface aussi
  sur tous les autres appareils du compte, sans attendre (par la liste de salons chiffrée du compte, déjà
  synchronisée : le serveur ne voit toujours rien ; les appareils ouverts la relisent aussitôt).

## En cours (code)
- [ ] Messagerie des salons, phase 2 (demandes du propriétaire du 10 décembre, choix techniques délégués) :
  - tous les salons de la liste restent connectés, un WebSocket par salon (décision du
    propriétaire du 10 décembre : une connexion commune relierait les salons d'une personne aux
    yeux du serveur). Fait : 32 WebSocket par adresse (au lieu de 8), 64 par /48. Reste : le site
    garde tous les salons connectés, ceux en arrière-plan allégés ;
  - un appel qui sonne quel que soit le salon ouvert, et bandeau « Appel en cours » ;
  - non-lus en direct : pastille avec le nombre sur la ligne de chaque salon, dans la colonne de
    gauche (logo, nom du salon, membres) ; pas dans le titre de l'onglet ;
  - notifications pendant que le site est ouvert : « Nouveau message » par défaut ; réglage pour
    montrer le nom du salon, sa photo et l'auteur ; jamais le texte du message ;
  - « 1/3 lu », Rechercher, thème dans ⚙.
- [ ] **1.0.8** (décision du propriétaire du 11 décembre : tout dans la 1.0.8, avec la refonte de l'interface et les
  e-mails sans répétition). Tout sur le port 443, une seule adresse IP (demande du propriétaire du 10 décembre) : appels
  ET HTTP/3 sur l'UDP 443, ports 3478 et 49160-49999 fermés de l'extérieur ; restent 22, 80, 443.
  Tri des paquets dans le noyau (nftables, déjà utilisé), pas de programme maison sur le chemin :
  le premier paquet d'un flux UDP 443 décide (deux premiers bits à 00 : STUN, vers le relais ;
  sinon QUIC, vers Caddy), puis tout le flux suit (conntrack) ; l'adresse d'origine est gardée.
  À prouver par des tests : HTTP/3 et appels ensemble, limites par adresse intactes, trafic entre
  deux relais dans le serveur, essais sur vrais appareils. Secours TCP 443 pour les appels
  (réseaux sans UDP) : module Caddy `caddy-l4`, seulement après revue de chaîne d'approvisionnement.
  Validé par le propriétaire le 10 décembre (nftables pour l'UDP, caddy-l4 pour le secours TCP).
  HTTP/3 partout où le navigateur le prend : pages, fichiers, envois et réceptions des partages
  (vérifier l'annonce Alt-Svc et le repli HTTP/2). Connexion des salons : WebSocket ne passe pas
  en HTTP/3 dans les navigateurs ; WebTransport seulement s'il marche dans TOUS les navigateurs
  (Safari compris), sinon WebSocket gardé (même règle que le post-quantique des appels).

## Prochain chantier (après validation du propriétaire)
- [ ] Conception de la messagerie des apps (décisions du propriétaire, 14 décembre) : plus de lien
  de salon pour qui a un compte, on crée une conversation avec un contact, comme une app de
  messagerie ; sans compte, pas de salon (donc ni contact ni conversation à deux). Ajout d'un
  contact : en personne par QR code ou NFC (apps) ; à distance par recherche de pseudo, « comme sur
  Snap ». Risques à traiter dans la conception : un annuaire de pseudos dit qu'un compte existe
  (recherche exacte seulement, jamais par préfixe ni liste ; limite de recherches ; choix « ne pas
  être trouvable ») ; demande de contact à accepter avant tout message (harcèlement) ; le serveur ne
  doit pas connaître qui parle à qui (identifiants anonymes de conversation, jamais les comptes).
  Puis la page d'accueil, centrée sur la messagerie et le téléchargement des apps.
  Conversations durables (14 décembre) : plus de durée de conversation ni de suppression de
  conversation à vendre ; seuls les messages s'effacent (minuteur « Dès lu · 5 min · 1 h »). Offres
  à revoir : fichiers plus gros, groupes plus grands, minuteurs plus longs ; les appels audio et
  vidéo restent gratuits pour tous ; la sécurité ne se paie jamais. À concevoir : effacement d'une
  conversation après des mois sans activité, bloquer un contact, quitter une conversation,
  signalement d'une conversation durable, passes déjà vendus honorés. Page « Partages » : retrait
  proposé (en attente de la réponse du propriétaire).
  Offres (14 décembre, proposition du propriétaire) : une offre gratuite avec tout (messagerie,
  appels audio et vidéo, fichiers) et une seule offre payante pour le confort : plus de thèmes et
  d'icônes de l'app, pseudo modifiable à volonté, minuteurs de 1 jour et 7 jours. Fichiers :
  5 Go au plus par fichier, 10 Go par jour en gratuit ; un fichier s'efface au premier des deux :
  fin du minuteur de son message, ou téléchargement. Points à trancher dans la conception : fichier
  dans un groupe (effacé quand tous l'ont téléchargé, pas au premier) ; durée maximale d'un fichier
  jamais ouvert ; comptes gratuits créés en nombre pour remplir le disque (limite à la création
  des comptes, garde globale du disque) ; délai avant qu'un pseudo abandonné soit repris
  (usurpation).
  Décisions du 14 décembre (après l'enquête `docs/recherche/`) : empêcher les captures d'écran
  (apps : blocage sur Android, détection et voile sur iPhone, qui ne sait pas bloquer ; site :
  impossible, à dire honnêtement dans le « i ») ; traduction d'un message à la demande, faite
  sur l'appareil (modèles ouverts, servis par notre serveur, jamais de service tiers), aussi
  sur le site.
- [ ] Couche post-quantique SFrame sur les appels : reportée à une prochaine version (décision du
  propriétaire, 9 décembre). Seulement si le choix marche dans TOUS les navigateurs (Brave, Firefox,
  Chrome, Safari, Edge ; PC, Mac, iPhone, Android) ; sinon, on ne la met pas. Conception à reprendre.
- [ ] Masquer quand on parle : retirer `ssrc-audio-level` et passer Opus en débit constant. Même
  condition : reporté, seulement si compatible avec tous les navigateurs.

## À décider par le propriétaire
- [ ] Bibliothèque de chiffrement SFrame : nouvelle exception à la règle « aucune crypto maison ».
- [ ] Audit, points faibles :
  - drapeau `vocal` visible du serveur ;
  - le test bloquant des pièces doit passer par le vrai format.

## Code serveur restant
- [ ] Facultatif : journal des suppressions côté serveur.

## Tâches du propriétaire (serveur et essais)
- [ ] Sauvegardes : rétention de 30 jours chez le fournisseur de stockage.
- [ ] OxaPay : aucune clé de retrait, 2FA, liste blanche.
- [ ] Commandes du serveur pour la 1.0.6 : voir « Version 1.0.6 » en haut.
- [ ] QR : essai de lecture avec l'appareil photo d'un iPhone et d'un Android.

## Améliorations relevées en chemin (propositions, rien de décidé)
- Paiement : une commande est purgée au bout de 7 jours ; un paiement confirmé plus tard est ignoré sans
  bruit (à compter comme anomalie pour que le propriétaire le voie et le rembourse).
- Jetons anonymes : marquer un jeton dépensé par son nonce et sa clé (RFC 9578) plutôt que par le jeton
  entier (sûr aujourd'hui, plus robuste demain).
- Fait (14 décembre) : `hist.Run` rattrape une panique (relevé compté comme raté ; `sm.Run` le faisait
  déjà) ; `form-action 'none'` dans la CSP du site (aucun formulaire n'est envoyé par le navigateur).


## Décisions du propriétaire (12 décembre, après l'audit)
- Animations : sobres, avec une signature (dissolution à l'effacement partout, animation d'accueil jouée une fois,
  transitions ≈ 200 ms, CSS et transitions Svelte seulement, coupées par « réduire les animations »).
- Animations validées le 13 décembre (page de démonstration) : disparition en grain (message, partage détruit,
  déconnexion), envoi d'un message (bulle qui monte, coches dessinées), lien qui se scelle (anneau, cadenas,
  « Copié » sur place), appel entrant (bannière + salon qui respire, hors conversation), chiffres qui roulent,
  ouverture sur place (menu depuis le bouton, feuille du bas sur téléphone), accueil joué une fois. Système :
  3 durées (150, 250, 450 ms), entrée `cubic-bezier(0.16, 1, 0.3, 1)`, sortie plus rapide ; mouvement réduit = fondus.
- Passkey des Salons : voile sombre sur la page, carte au centre ; bouton « + » plein (menthe), « Nouveau » sur
  ordinateur (accord du propriétaire, 13 décembre). Refonte de l'interface du salon et du site : maquette en cours.
- Notes vocales : limiter le nombre de notes en cours par membre et par /64 (faille moyenne de l'audit, point 12) : fait le 14 décembre.
- Ordre après validation du lot 4 : bugs d'abord (appels non reçus, synchro ordinateur ↔ téléphone, appel hors
  conversation, e-mails), puis le reste.
- Relier Partage et Salons (« Demander un fichier », « Partage avec réponse », liste Activité commune, contacts
  dans le coffre) : pour la 1.0.9 (décision du propriétaire, 12 décembre), à reparler.
- [ ] Lot 9 : tests unitaires à remettre au niveau des lots 0 à 3 (job `web` rouge sur `main` depuis a77a4827) :
  add-actions, options, Home, Partages, Ready.copies, Compte, content, share-title, OffersCheckout,
  offers-soon, ordre-menus, paid (textes et mises en page changés, pas de défaut trouvé).
- [ ] Effacement après lecture réglable par le créateur seul (décision du propriétaire, 12 décembre) : retirer le
  sélecteur des « Membres » côté invité, et refuser côté moteur un réglage d'un autre siège que le créateur.
