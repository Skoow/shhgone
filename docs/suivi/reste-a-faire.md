# Reste à faire

Point d'entrée unique : seul fichier à lire pour reprendre. Mis à jour le 2 janvier 2027. Une ligne par tâche ; une tâche faite est retirée.
L'ancien contenu, plus long, et les 71 fichiers de suivi terminés (audits et campagnes de décembre, plans, ancien design) se lisent au commit `e98db57`.

Abréviations : « MSG » = `docs/conception/specs/2026-12-14-messagerie-design.md` ; « DEC » = `docs/conception/specs/2026-12-24-messagerie-decisions-design.md`
(prime sur MSG) ; « journal » = `docs/suivi/2026-12-14-liste-a-faire.md` ; « README » = `deploy/README.md`. Les conceptions citées par leur seul nom sont dans `docs/conception/specs/`.

## 1. Où on en est

- **Maquette de l'app** (`docs/conception/maquettes/lagon`) : complète. C'est elle qui fait foi pour l'affichage. En ligne, privée : « Shhgone, l'app ».
- **Moteur et serveur** : discussions à deux, groupes, canaux, fichiers, signalements, Moments, identités, appels (sans le son) codés et essayés ensemble ; presque tout est fermé au public.
- **Vraie app** (`app/`, Flutter) : écrans faits, branchés au moteur pour l'essentiel. Elle suit encore l'ancienne disposition des pages (§3). Jamais essayée sur un vrai téléphone.
- **Site** : seulement la présentation et « Mon compte ». Nouvelle direction à trouver. En ligne : `web-v1.0.7` du 11 décembre, avec l'ancien service.
- **Panneau** : fait, sauf ce qui dépend des achats (§5).

## 2. À décider avec le propriétaire

1. **Haut des pages** : nacré avec trame (en place) ou tout blanc (essai montré le 2 janvier, D42-327) ? Retirer ensuite l'autre du CSS.
2. **Vidéo à 7 personnes au plus**, vocal à 8 ? Conseil : oui.
3. **Paramètres communs à toutes les identités** ? Conseil : oui ; propres à chacune : nom, photo, contacts, discussions, bloqués, Moments. Exception possible : « Suis-je trouvable ? ».
4. **Réponses aux Moments** : privées, publiques ou au choix de l'auteur ? Conseil : privées.
5. **« Sur Shhgone depuis… »** : tout retirer, ou garder l'ancienneté ? Conseil : tout retirer. Le signe d'âge et d'activité est abandonné (D42-316).
6. **Son des appels** : installer le moteur de Google (webrtc-sdk 150) pour nos essais, appels fermés ; le compiler nous-mêmes, à jour, avant d'ouvrir ? Conseil : oui
   (`docs/conception/revues/2027-01-01-revue-webrtc.md`, `2027-01-02-revue-ringrtc.md` ; D42-308).
7. **Plafond des messages par adresse** : une app modifiée peut bloquer 20 minutes ceux qui partagent son adresse. Conseil : dernier tiers réservé aux petits envois, 6 lots de
   laissez-passer par heure, refus comptés ; 768 Mio inchangés (`docs/conception/etudes/2027-01-02-plafond-des-messages-par-adresse.md`).
8. **Site** : les propositions faites sont refusées. Il veut un « coup de cœur », pas le style d'Apple. Supprimer les anciennes maquettes du site (`maquettes/accueil*`, `site`, `service`, 34 Mo) ?
9. **Compte effacé par la passe quotidienne** (13 mois sans ouvrir, ou banni) : le téléphone s'efface-t-il, ou garde-t-il ce qu'il a ?
10. **Secrets des boîtes au nouveau téléphone** (D42-228) : les laissez-passer d'une heure ferment l'accès à l'ancien ; faut-il en plus une boîte neuve ?
11. **Enregistrement d'un appel** : l'accord de l'autre d'abord (fait dans la maquette) ; faut-il le dire aussi dans la barre d'un appel réduit ?
12. **Contenu de Premium** (5,50 € ; Confort 3,50 €) à valider. Le serveur saura quels comptes ont une offre : à dire dans le registre.
13. **Groupes** : « Ajouter » chez soi seulement ou des deux côtés ; une clé de demandes par administrateur (`2027-01-01-membres-et-lien-de-groupe-design.md` §1, §2) ;
    limite plus basse que 5 Go dans les grands groupes ; dire que le serveur peut deviner des membres communs ?
14. **Lien « Conditions »** sur la page d'un compte banni (`2027-01-02-compte-banni-disparu-design.md` §4).
15. **Sauvegarde locale chiffrée** au choix (D42-314) : conception à écrire, puis à montrer.
16. **Limites hors réseau** (conception §4) : créer un groupe, un canal, une identité ou un lien, et demander à entrer, exigent le réseau ; un Moment repris un autre jour est refusé ; les gestes en attente
    ne sont pas listés ; supprimer le compte redemande la passkey au retour du réseau. Conseil : accepter.
17. ~~Modifier un message~~ : accepté (D42-325) ; reste à l'écrire dans l'aide.
18. **Message cité** : la citation reste dans la réponse (D42-325). Si l'auteur supprime exprès le message cité, montrer « Message supprimé » à la place ? Conseil : oui, sinon son texte survit chez l'autre.
19. **Dossier « photo de moi »** : effacé après 30 jours sans décision du propriétaire (choix fait en codant, à valider).
20. ~~Appel d'un contact caché, iPhone fermé~~ : pas de réveil d'appel pour sa boîte (D42-324), à coder avec les notifications et à vérifier sur un vrai iPhone.
21. Plus petites : message protégé scellé pour la clé du visage et verrou (DEC D42-193, D42-195) ; « Hors ligne » après 7 jours ; effacement à distance depuis le site ; appels tout sur le
    port 443 ; couche post-quantique et débit constant des appels ; installer une version depuis le panneau, panneau sur téléphone ; idées (`2026-12-31-propositions.md`, `options-futures.md`).

## 3. Vraie app : suivre la maquette

Dans l'ordre. Décisions D42-309 à D42-327. Fait le 2 janvier : quatre onglets, en-tête, menu du compte, « + », feuille « Ajouter un contact », grille des Moments, `age.dart`
retiré. Ordre conseillé ensuite : 1) dernière maquette du haut, des feuilles et du bouclier ; 2) lecteur des Moments ; 3) fiche en cartes ; 4) Paramètres et Aide ;
5) plusieurs documents, compte bloqué ; 6) photo de profil (pont : `photo_profil`, `photo_de` ; écran à brancher ; pas gardée hors réseau, `attente.rs`).
- **Disposition** : onglets Appels, Moments, Carte, Discussions ; plus d'onglet Contacts ni Réglages. Haut des pages flottant, nacré, la liste passe dessous, même hauteur partout : compte à gauche, titre, loupe, notes
  (un point), ajout de contact (nombre des demandes). Menu du compte : nom de compte sous chaque identité, Paramètres. Légère ombre sous chaque ligne ; cadre derrière les photos d'un groupe.
- **Feuilles** : « Nouvelle discussion » (Groupe et Canal en deux grandes touches, cinq favoris en couleur sur une ligne, écrire, appeler et vidéo pour chacun), « Nouvel appel », « Ajouter un contact »
  (recherche, Scanner, Mon QR code, demandes à accepter sur place, « Bloquer » dès la troisième demande de la même personne).
- **En descendant**, le haut tient sur une ligne ; loupe animée ; « + » en verre teinté ; coche pleine et temps d'une jetable dans le menu du compte ; « Nouvelle discussion » : appeler, écrire (D42-323).
- **Citation** gardée dans la réponse quand l'original s'efface (moteur : elle disparaît aujourd'hui).
- **Conversation** : toujours une marge entre le dernier message et la barre, clavier ouvert compris (28 px dans la maquette).
- **Bouclier « vérifié » sur toutes les photos d'une personne, partout**, carte et favoris compris ; jamais sur les petites photos d'un groupe.
- **Moments** : Tous, À voir, Les miens ; lecteur ; éteints : ni onglet, ni geste, ni publication, ni lecture.
- **Fiche et Paramètres** en cartes, icônes sans couleur, « Nettoyer la discussion » en bas ; Aide avec journal de débogage, tous ses textes dans l'app, sans lien vers un site (conditions en entier).
- **Envois** : plusieurs photos, vidéos et documents d'un coup ; accès du téléphone demandés à la création et revus à l'ouverture ; documents envoyés tels quels, sans le lieu si le réglage le dit.
- **Compte banni ou effacé** : une page seule, motif seulement, aucun autre compte sur ce téléphone.
- **iPhone** : vraie barre de verre d'Apple, pas une imitation. Fluidité du verre à mesurer sur un Android modeste.
- **Hors réseau** (D42-311, `2027-01-02-hors-reseau-design.md`) : fait, essayé contre le vrai serveur (`app/test/hote/hors_reseau_test.dart`). Reste : signaler une personne n'est pas gardé ; essais sur de vrais téléphones.

## 4. Vraie app : fonctions à brancher

Un bouton non branché ne se montre pas (`Fonction` et `branchees`, `app/lib/modele/source.dart`).
- Élevé, **Signaler** : `Fonction.signalement`. Serveur et moteur prêts ; manquent les écrans, la clé du propriétaire (`shhlire cle`) et sa partie publique dans l'app, réponse « reçu » et « traité »
  (`2026-12-31-blocages-design.md` §8). La même clé manque pour contester un Moment et signaler un canal.
- Élevé, **passkeys et puce sécurisée** sur de vrais téléphones, avant toute version d'essai.
- **Nous contacter** (`2027-01-02-nous-contacter-design.md`) : serveur et panneau faits ; reste moteur (`engine/vectors/dossier-v1.json`), pont, écrans. L'app demande s'il y a une réponse à l'ouverture.
- **Appels** : le son et l'image (§2, 6), sonnerie app fermée, appels de groupe, chiffrement de chaque trame, TLS du relais. Contact caché : le moteur ne sonne pas et l'appelant croit le téléphone éteint ; reste à l'écran :
  « Indisponible » au lieu de « Pas de réponse » (`app/lib/ecrans/appel.dart:279`), retirer le filtre `cachee` d'`appels.dart:71` et `coquille.dart:79,183` (la source filtre déjà).
- **Notifications** : vides, texte déchiffré sur le téléphone, réglage par personne (DEC D42-189, D42-191) ; « Ne pas déranger » ; ne jamais garder le même jeton en face de deux boîtes ; historique d'Android.
- **Groupes** (fermés, `SourceMoteur.ouvre(groupes:)`) et **canaux** (fermés, `SHH_CANAUX`) : écrans des canaux, noms des administrateurs à cacher aux abonnés, photo de groupe, groupe à durée, messages
  protégés, premier message gardé, essai à 1 000 abonnés ; un blocage de niveau 3 doit refuser d'en créer.
- **Liens** : page `/i` du site et ouverture directe de l'app (contact et groupe) ; scanner un QR code ; bouton Partager.
- **Moments publics** (fermés, `SHH_MOMENTS_PUBLICS`, `2026-12-31-moments-publics-design.md` §9) : durée selon l'offre (le serveur donne 3 jours à tous), vues et contestation à brancher, filtre demandé par les magasins,
  flou des visages. Réduire le public d'un Moment partagé doit retirer les clés remises.
- **Identités ajoutées** (fermées, `Fonction.identites`) : clé de puce par identité, permis dans le moteur, puis `permisExige = true` au serveur (`2027-01-02-permis-identites-design.md` ; d'ici là leur nombre n'est pas borné), prolonger une jetable.
- **Position, trajet, On se rejoint** : rien n'est envoyé aujourd'hui. Moteur à faire, sobre en batterie, accord d'abord, fin toujours fixée (`2026-12-31-trajet-batterie-recherche.md`) ; Google Maps (D42-248) ; adresses
  hors ligne (D42-275) ; rendez-vous sûr ; « Appeler à l'aide ».
- **Caméra, vidéo, vocal** : essais sur de vrais téléphones (`2027-01-02-camera-et-video-design.md` §5), vidéo de la galerie, « Prise à l'instant », vue unique reçue, se réécouter, lecture d'un son, écrire dans Téléchargements,
  photos compressées (pas de PNG), pages d'un PDF.
- **Gros fichiers** (`2027-01-01-gros-fichiers-et-espace-design.md` §2) : permis « un seul gros fichier », `palier_valide` qui bloque vers 500 Mo, parcours « Télécharger ? », places du relais. Serveur fermé (`SHH_FICHIERS=0`).
- **Message protégé** : accorder l'écran et le moteur (question à part, visages comptés, code natif), groupes, D42-193.
- **Vérification d'identité** : clé du visage, scan en personne, « C'est bien toi ? » ; bloquant avant la sortie : une clé par téléphone dans la puce (DEC D42-190, D42-192, D42-197).
- **Achats** : aucun code. Prix et dates du magasin, droit anonyme qui dit l'offre, accès offerts, nom de compte 1 fois par mois pour les abonnés. Ne rien vendre avant que le serveur donne les 7 et 15 jours.
- **Pauses, message à tous, mise à jour obligatoire, maintenance** (D42-267, D42-277) : lire `GET /api/status`, réagir à 503 `frozen` et 403 `app_outdated`.
- **Attestation de l'app** (`2026-12-25-attestation-design.md`) : apps, réglages de `deploy/`, puis `SHH_ATTESTATION=exigee`. **Bannir le téléphone** (D42-208) : clé DeviceCheck d'Apple, rappel d'appareil de Google,
  moyen de lever le blocage depuis le panneau (téléphone revendu ou partagé).
- **À faire respecter par le moteur, jamais par l'écran** : vue unique, fin d'un partage de position, qui écrit dans un canal, « Voix modifiée », essais du code des discussions verrouillées, écoute unique, droits des offres.
- **Divers** : nom affiché (ni moteur, ni contacts), enregistrement d'appel, catégories du moteur, demande croisée (`DejaRecue`), photo de profil redessinée, messages système (D42-255), thème de groupe, thèmes créés
  dans le coffre, lien personnel à couper, traduction, lecture d'un vocal, récupération par des proches, « Tout effacer » et son raccourci, messages exclus des sauvegardes du téléphone, ménage app fermée (D42-227),
  « hors ligne » dans la conversation, « Ce compte n'existe plus » sur 401 `disparu` seulement (moteur), puis retirer numéro et coffre de la réponse « banni » (serveur).

## 5. Sécurité, exactitude, serveur

- Mises à jour, 7 jours après leur sortie (`2026-12-25-tri-dependabot.md`) : curve25519-dalek (2 janvier) ; go-strftime 1.3.0, tokio 1.55.1, proc-macro2 (3) ; magic-string (5) ; serde_json, syn, svelte 5.64.0, image golang (6) ;
  thiserror, uuid, bitflags, wasm-bindgen 0.2.132 (7) ; pastey, cc ; TypeScript 7.1.2, Rust 1.101, règles de Semgrep à lire.
- 5 exceptions d'audit Rust à revoir avant le 15 janvier 2027 (`engine/.cargo/audit.toml`, `deploy/osv-exceptions.txt`).
- Élevé, avant le premier changement de schéma : `messagerie.db` n'est ni copiée ni remise lors d'un retour arrière (README §3.4).
- Appel entre deux vraies piles WebRTC par le relais : plus essayé ; à refaire avec les apps.
- Essai de charge sur le vrai modèle de serveur, alerte à 70 % des places de connexion (`2026-12-30-essai-de-charge.md`). Mesurer la réécriture du coffre de profil toutes les 15 min.
- Un test « le serveur ne voit rien » par nouveauté (DEC §11) ; épingler dans les apps les clés des jetons anonymes ; audit complet une fois l'app finie.
- Une modification ou une app relancée entre deux envois peut doubler un message ; après un redémarrage hors réseau, rien ne s'affiche tant que l'heure est inconnue.
- Ancien code à retirer : `cles.rs`, `description.rs`, `effacement.rs` et SHC3 d'`engine/salon` (avec de nouveaux vecteurs) ; `Prive.cle_verifiee` ; champ `pass` du coffre ; « Ancien service » de `deploy/bases.sh` et
  `deploy/test-depart-107.sh`, une version après la prochaine.
- Faibles : `Registre.parties` sans borne ; code faux qui donne 403 `code` au lieu d'`identifiants` ; geste refusé au dépôt jamais dit ; coffre privé plein vers 940 contacts.
- Commentaires du code : courts et utiles, sans date ni historique (`docs/conception/commentaires.md`) ; nettoyage commencé, à finir.
- Panneau : comptes robots, achats en pause, historique de 5 ans, paquets Debian dans la recherche de failles, avis des magasins.
- Conception à tenir à jour en codant : écarts DEC §14 dans MSG, MSG §7, format `demande-v1`.

- Essais de l'app : reconstruire le pont et le serveur avant `test/hote` ; le serveur refuse de démarrer sous 2 Gio libres (`TMPDIR=/dev/shm/…`) ; `ecrans_test` dépasse 10 min, à lancer par moitiés (`--total-shards 2`).
- `flutter analyze` modifie `app/analysis_options.yaml` : à rétablir avant de committer. Dans les essais, `accueil(t)` ferme Paramètres avant de changer d'onglet ; `test/hote` a besoin de l'outil `semer`.
- Pièges du serveur : toute nouvelle map se déclare en spécification §9.5 et dans `server/internal/stats_test.go` ; un push de code annule la CI en cours ; le nom de compte d'un dossier « Nous contacter » est
  déclaré par l'app, ne jamais agir sur un compte d'après lui ; son journal n'accepte qu'une écriture (JSON compact, ordre fixe).

- Essai manquant : message cité, chez les deux, après relance ; une photo citée ne montre rien. Départ dit pendant que le seul administrateur est à part : le membre reste listé jusqu'à son retrait à la main.
- Essais instables : `source_moteur_test` sous charge (délai de 3 s), `canaux_test.go:974` au hasard. Essai au hasard des groupes : `GRAINE=n` pour en rejouer un.

## 6. Mise en ligne

- Étiquette posée par le propriétaire sur un commit dont la CI est entièrement verte, job `ui` compris (pas relancé en entier depuis les derniers lots), puis `deploy/maj.sh` (README §3).
- Cette installation retire l'ancien service, sans retour possible à la 1.0.7 (README §3.4) : prévenir une semaine avant, geler les créations (`sudo deploy/deploy.sh admin freeze`).
- Après : `urgence.sh reglages`, `deploy/alerte.sh --essai`. À l'ouverture de l'app : `SHH_FICHIERS`, `SHH_ATTESTATION`, `SHH_WEBAUTHN_ORIGINES_APPS` dans `deploy/.env`.
- Site : rien de publié que l'app ne sait pas faire ; ni Face ID, ni QR code, ni appels mis en avant ; d'abord ni numéro ni e-mail, sécurité, code ouvert. Mentions des failles par notre site.
- Lancement : fiches des magasins, textes de l'app, recherche des marques, dessins et brevets par un conseil.

## 7. À faire par le propriétaire

Aucun secret dans une conversation : saisie masquée, dans sa propre fenêtre SSH.
- **Comptes** : compte développeur Apple (passkeys `webcredentials:shhgone.com`, `SHH_APPLE_APP_IDS`, droit de filtrer les notifications D42-230, clé DeviceCheck) ; dépublier la démo `skoow.github.io/shhgone` ;
  variable `SHH_SONDE_HOTE` ; double authentification partout ; jeton GitHub du bilan du lundi ; anciennes branches ; continuité (`continuite.md`).
- **Serveur** : cosign avant la prochaine installation (README §3.2) ; redémarrage puis `auditctl -s` ; restauration d'essai (README §12.5) ; copie hors ligne de `shh_comptes_cle` ; règle des 30 jours des sauvegardes ;
  session de vérification (`verification-serveur.md`, `essais-serveur-reel.md`, à refaire pour la messagerie) ; retirer l'accès `sudo` de développement.
- **DNS** : DKIM des alertes, CAA lié au compte ACME (README §1, §4).
- **Avocat** : décret 2021-1362 et adresse IP ; limitation automatique d'un compte ; absence de recours dans l'app pour un banni (règlement européen sur les services numériques) ; position et mineurs, moins de 18 ans trouvables ;
  durée de garde d'un message signalé ; « Nous contacter » à ajouter au registre et à la confidentialité ; Moments publics, canaux ; mentions légales, `[À CONFIRMER]` et `[À COMPLÉTER]` de `docs/juridique/` ; cryptologie (ANSSI) ;
  `GET /api/account/export`.
- **Vrais téléphones** : appels (`essais-appels.md`), passkey par QR, Face ID et empreinte, lecture d'un QR, fichiers iCloud et Drive, HEIC, sons, hors réseau, notifications.

## 8. Repères pour travailler

- Règles : `docs/regles-projet.md`. Nouvelle fonction : liste d'attaques de `2026-12-26-audit-securite.md` §6.
- Site : `cd web && npm test && npm run check`, puis build ; serveur : `cd server && go test ./... && go vet ./... && gofmt -l .` ; scripts : `make lint-deploy` ; moteur contre le vrai serveur : `make test-moteur-serveur`, `make test-hotes`.
- Native (iPhone, Android) : workflow `telephones.yml`, à lancer à la main. Flutter : `/opt/fl/flutter` sur la machine de développement.
- Avec le propriétaire : réponses courtes, sans jargon ; il dicte, avec parfois des bruits de fond ; décider soi-même le technique et le dire ; questions en un seul bloc ; images seulement de ce qui change, 3 ou 4 écrans par image, jour et nuit à part.
- Goût : sobre, soigné, même chose même forme partout ; pas de texte brut ; rien qui coupe une icône ; peu de couleurs d'icônes ; jamais « tu » dans l'app ; rien qui rappelle WhatsApp.
- Pages privées à tenir à jour, jamais à supprimer : app, panneau, site.
