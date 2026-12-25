# Privixa : ce qui est gardé avant la suppression du dépôt (20 décembre 2026)

Privixa (`Skoow/privixa`, branche `dev`) était un ancien projet de messagerie chiffrée : app iOS en Swift, app
Android, serveur Go. Le dépôt a été relu en entier avant d'être supprimé. Les idées déjà reprises sont dans
`docs/suivi/2026-12-13-idees-messagerie.md` (§4 et « À ne pas reproduire »). Ce dossier garde le reste, à titre
de référence : rien n'y est compilé ni servi. Le code copié ici n'est pas celui de Shhgone, et il ne doit pas être
repris tel quel sans relecture : Privixa avait sa propre crypto, que Shhgone refuse.

Aucun secret dans ce qui est copié (vérifié) : seules des adresses de contact de Privixa, à remplacer.

## À reprendre, par priorité

1. **Plan de continuité, si le propriétaire devient injoignable** (exploitation, élevé) :
   `docs/CONTINUITY.md`, `docs/runbooks/estate-plan.md`, à adapter.
   - Les points uniques de défaillance : comptes Apple et Google, GitHub, registraire du domaine (renouvellement
     automatique, carte valable plus de 30 jours), OVH, clé `age` des sauvegardes, clé cosign.
   - Un délégué de confiance, accès sous enveloppe scellée hors du dépôt, avec des consignes écrites : ne publier
     aucune version, fusionner seulement les correctifs urgents.
   - Des scénarios par durée d'absence : moins de 48 h, 1 à 4 semaines, plus d'un mois, décès (avocat,
     transmission).
   - Sous la contrainte, ne publier aucun message « tout va bien ».
   - Une revue tous les 6 mois.
2. **`security.txt` et politique de divulgation** (sécurité, moyen) : `web/.well-known/security.txt`,
   `SECURITY.md`. La spécification de Shhgone (« Pages ») prévoit `security.txt`, mais aucune route ne le sert.
   - Format RFC 9116 : `Contact`, `Policy`, `Preferred-Languages: fr, en`, `Canonical`, `Expires` à moins d'un an.
   - Délais annoncés : accusé de réception sous 48 h, tri sous 7 jours, correctif sous 30 jours si la faille est
     grave, 90 jours sinon.
   - Bonne foi : pas de poursuite si le chercheur n'abîme rien, n'exploite pas plus que nécessaire et ne publie
     pas avant 90 jours. Hors champ : services tiers, ingénierie sociale, déni de service.
3. **Modèle de rapport de transparence** (légal, moyen) : `docs/legal/TRANSPARENCY_REPORT_TEMPLATE.md`. Annoncé
   par la conception de la messagerie (§12 bis), sans modèle jusqu'ici. Il contient : un tableau des demandes
   reçues et honorées, ce que l'on peut fournir, ce qui est techniquement impossible avec la raison, et la
   procédure de réponse.
4. **Magasins d'apps et export** (futures apps, moyen) :
   - `docs/legal/ANDROID_DATA_SAFETY.md` : le formulaire Data Safety de Google Play ;
   - `docs/ARCHITECTURE-extrait-6.3-7.md` §7.1 et §7.2 : les étiquettes de confidentialité d'Apple, catégorie par
     catégorie, et App Tracking Transparency ;
   - `ios/Privixa/PrivacyInfo.xcprivacy` : le manifeste (`NSPrivacyTracking=false`, raisons d'API `CA92.1`,
     `C617.1`) ;
   - `docs/runbooks/pre-mac-checklist.md` §1 à 10 : Apple Developer, ECCN 5D002,
     `ITSAppUsesNonExemptEncryption`, métadonnées App Store Connect, notes pour la revue.

   À vérifier avec le juriste : la distribution en France sur l'App Store peut demander la déclaration ANSSI.
5. **Liste technique pour les futures apps** (moyen) :
   - **Extension de notification iOS** (`ios/PrivixaNotificationService/NotificationService.swift`) : réécrire
     toujours le titre et le texte, et vider `threadIdentifier`, `categoryIdentifier`, `attachments`,
     `targetContentIdentifier` et `filterCriteria`. Sinon, un serveur malveillant peut révéler l'expéditeur.
   - **Appels** (`ios/Privixa/Core/Network/CallKitProvider.swift`) :
     - CallKit avec `includesCallsInRecents=false`, pour que les appels n'apparaissent pas dans le journal du
       téléphone ;
     - un nom générique sur l'écran verrouillé ;
     - une notification VoIP doit être signalée à CallKit en moins d'environ 5 s, sinon iOS coupe le jeton ;
     - le contenu d'une notification VoIP fait 5 Kio au plus ;
     - CallKit est interdit en Chine.

     L'appel affiché sur l'écran verrouillé et le choix haut-parleur ou écouteur, décidés le 19 décembre, passent
     par là.
   - **Presse-papiers** (`ios/Privixa/Core/Security/ClipboardGuard.swift`) : laisser le système l'effacer
     (`UIPasteboard`, `.expirationDate` et `.localOnly`, 60 s) plutôt qu'un minuteur, qu'iOS suspend. Sur Android,
     `EXTRA_IS_SENSITIVE`.
   - **Sauvegardes du téléphone** : exclure les données de l'app.
     - Android : `allowBackup=false`, `dataExtractionRules` et un `network_security_config` sans trafic en clair
       (`android/app/src/main/AndroidManifest.xml`, `res/xml/`).
     - iOS : pas de sauvegarde iCloud.
     - Les clés en StrongBox quand l'appareil en a une.
   - **Vue unique** (`ios/Privixa/Features/Chat/FlashMessageOverlay.swift`) :
     - un voile contre les captures (astuce du `UITextField` sécurisé) ;
     - fermeture quand l'app passe en arrière-plan ou que l'écran est enregistré ;
     - VoiceOver ne lit pas le contenu ;
     - le cache est effacé après l'ouverture.
   - **Appareil photo intégré** (`ios/Privixa/Features/Chat/SecureCameraView.swift`,
     `ios/Privixa/Core/Media/MediaPrivacyFilter.swift`) :
     - rien n'est écrit dans la pellicule ;
     - l'image est ré-encodée depuis les pixels bruts, puis on vérifie qu'il ne reste aucune métadonnée, sinon
       refus ;
     - une liste blanche des formats est appliquée avant le décodage.
   - **Verrou par conversation** (`ios/Privixa/Features/Chat/ConfidentialMessageView.swift`) :
     `biometryCurrentSet` sans repli sur le code, pour qu'une empreinte ajoutée plus tard n'ouvre rien.
   - **Garde-fou CI** : un grep qui échoue si le code contient un SDK de pistage ou d'analyse, ou
     `ATTrackingManager` (extrait §7.2).
   - **Plantages** : aucun SDK. Un envoi manuel par e-mail d'un texte nettoyé, plus tard MetricKit en option
     désactivée par défaut (extrait §6.3).
   - **Clé APNs** : Privixa disait qu'il faut un certificat `.p12` pour la VoIP. C'est probablement faux, une clé
     `.p8` suffit aujourd'hui ; à vérifier.
6. **Version minimale des apps** (exactitude, moyen) : `server/internal/api/protocol_version_handler.go`.
   - Le client annonce sa version, le serveur refuse les versions trop anciennes, et l'app affiche « Mettez à
     jour ».
   - Indispensable pour retirer un client qui a un défaut de chiffrement. À prévoir dans l'API avant la première
     app.
7. **Heure du serveur pour les échéances** (exactitude, moyen) : `ios/Privixa/Core/Network/ServerClock.swift`.
   - La médiane des écarts avec les heures données par le serveur sert aux échéances et à l'ordre des messages ;
     l'heure locale reste pour l'affichage.
   - Shhgone utilise aujourd'hui l'horloge de l'appareil (conception de la messagerie §8). À regarder pour les
     7 jours avant lecture et le sablier (D42-116, D42-117).
8. **Essai de charge avec double sécurité** (faible à moyen) : `infra/load-test/`,
   `docs/runbooks/loadtest-relay.md`. L'« essai de charge local » est encore à faire dans Shhgone.
   - L'outil refuse de tourner sans une variable d'activation, et refuse un hôte « prod » sans une seconde
     variable.
   - Il mesure les connexions, le débit et les p50, p95 et p99.
   - Seuils de réussite : connexion p95 < 2 s, aller-retour p99 < 500 ms.
9. **Petites idées** (faible) :
   - Après 3 refus, ignorer 30 jours les demandes de la même personne, sur l'appareil seulement, sans que le
     serveur l'apprenne (`docs/FAQ.md` §17).
   - Prévenir avant de renvoyer une image reçue, grâce à une empreinte perceptuelle locale, contre la diffusion
     d'images intimes (`ios/Privixa/Core/Media/ImageHasher.swift`, FAQ §18).
   - Un son de notification par contact seulement quand l'app est ouverte, sinon le son trahit l'expéditeur
     (`ios/Privixa/Core/Notifications/ContactNotificationSound.swift`).
   - Pour supprimer le compte, faire taper le pseudo (`docs/UX_DESIGN_GUIDELINES.md`).
10. **Compte GitHub ou CI compromis** (faible) : `docs/runbooks/ci-compromise.md`, `key-rotation.md`. Shhgone a
    déjà plus solide (verrous, cosign, `deploy/urgence.sh`). Il reste à noter :
    - couper Actions, révoquer les jetons et isoler les images de la période suspecte ;
    - noter chaque rotation de clé : empreinte ancienne et nouvelle, et date ;
    - scan de secrets (gitleaks) dans la CI de Shhgone : fait (`.github/workflows/secrets.yml`, 25 décembre).

## Code relu (deuxième passe, 20 décembre)

Côté serveur, Shhgone fait déjà mieux que Privixa. Ce qui suit vaut surtout pour les futures apps.

**iOS**

11. **Trousseau gardé après une désinstallation** (`IdentityStore.swift`, `firstLaunchWipeIfNeeded`). Au
    premier lancement, si un marqueur rangé dans UserDefaults est absent (iOS les efface à la désinstallation),
    on vide nos entrées du trousseau. Sinon, une réinstallation hérite de l'ancien compte. Vaut aussi pour
    `flutter_secure_storage`.
12. **Classes du trousseau et protection des fichiers** :
    - `WhenUnlockedThisDeviceOnly` pour les secrets de long terme ;
    - `AfterFirstUnlock` seulement pour ce que l'arrière-plan doit lire ;
    - l'extension de notification a son propre entitlement de protection ;
    - un fichier en protection `Complete` ne s'écrit pas quand le téléphone est verrouillé : la file des messages
      reçus en arrière-plan doit utiliser `CompleteUnlessOpen` ou `AfterFirstUnlock`.
13. **Voile du sélecteur d'apps** (`ScreenProtection.swift`) : le poser de façon synchrone dans
    `willResignActive`, sans `Task`. Sinon, iOS prend la capture avant (écrans à 120 Hz).
14. **Épinglage TLS** (`CertPinning.swift`) :
    - au moins 2 empreintes exigées en version publiée, sinon l'app ne démarre pas ;
    - couper l'URI de rapport de TrustKit, qui envoie à un tiers ;
    - refuser la connexion si l'épinglage ne peut pas être évalué ;
    - chaque `URLSession` appelle le contrôle elle-même.
15. **Appels VoIP** (`ios/Privixa/Core/Network/VoIPPushManager.swift`, copié) :
    - budget de 4,5 s ;
    - toujours signaler l'appel à CallKit, même illisible (« inconnu », puis fin immédiate), sinon le jeton est
      révoqué ;
    - si le signalement échoue (Ne pas déranger), noter un appel manqué ;
    - lire le détail de l'appel par la connexion, pas dans la notification ;
    - côté serveur : `apns-push-type: voip`, priorité 10, `apns-expiration: 0`, sujet `<bundle>.voip`.
16. **Relève quand la notification n'arrive pas** :
    - iOS (`ios/Privixa/Core/Network/BackgroundPoller.swift`, copié) : `BGAppRefreshTask` inscrite dans
      `didFinishLaunching`, tâche suivante reprogrammée d'abord, 25 s de travail sur 30 ;
    - Android : WorkManager toutes les 15 min, 20 s de connexion.
17. **Envoi de fichiers en arrière-plan** : une session `URLSession` d'arrière-plan, en gardant le gestionnaire de
    `handleEventsForBackgroundURLSession`. Une session `.default` coupe environ 30 s après le passage en
    arrière-plan.
18. **Accessibilité des contenus secrets** :
    - aplat opaque à la place du flou si « Réduire la transparence » est activé ;
    - VoiceOver ne lit ni les vues uniques, ni les numéros de sécurité, ni les noms des votants ;
    - chaque geste de glissement a aussi une action d'accessibilité (sur le site : un équivalent au clavier) ;
    - le sablier et le minuteur annoncent le temps restant.
19. **Claviers tiers** refusés (`shouldAllowExtensionPointIdentifier` pour `.keyboard`), et sur Android
    `IME_FLAG_NO_PERSONALIZED_LEARNING` : un compromis (accessibilité, certaines langues), à décider.
20. **Journaux** :
    - Android : `-assumenosideeffects android.util.Log` dans ProGuard retire tous les `Log.*` de la version
      publiée ;
    - iOS : `os.Logger` avec `privacy: .private`.
21. **Base locale Android** : SQLCipher avec `secure_delete=ON` et `auto_vacuum=FULL`, clés en StrongBox,
    effacement en supprimant les alias du Keystore.
22. **Compiler iOS sans Mac** (`.github/workflows/ios-testflight.yml`, `ios/fastlane/Fastfile`, copiés) :
    - runner `macos-15` ;
    - trousseau temporaire au mot de passe aléatoire ;
    - clé API App Store Connect `.p8`, donc ni identifiant Apple ni 2FA ;
    - numéro de build = `GITHUB_RUN_NUMBER` ;
    - déclenché à la main.

**Petits points**

23. **Notifications côté serveur** :
    - plafond de réveils par destinataire, toutes sources confondues (60 par minute, rafale de 10) ;
    - `recover` pour chaque envoi, pas pour chaque worker ;
    - jeton invalidé sur `BadDeviceToken` ou `Unregistered` ;
    - file pleine : notification abandonnée et comptée ;
    - jeton jamais écrit dans les journaux.
24. **Compteur de transferts** chiffré dans le message : badge « transféré de nombreuses fois » dès 5, et les vues
    uniques ne se transfèrent pas. Si Shhgone ajoute le transfert.
25. **Tests de migration** de l'état local : un ancien état doit toujours se décoder après l'ajout de champs.
26. **`robots.txt`** refusant les robots d'IA (GPTBot, ClaudeBot, Google-Extended, CCBot, PerplexityBot) : un choix
    du propriétaire.
27. **CodeQL** dans la CI, en plus de gitleaks (point 10).

Couverture de cette passe : 684 fichiers de code ouverts sur 684. Les gros fichiers propres au protocole de
Privixa (`WebSocketClient`, `MessageRouter`, `handlers.go`, `postgres.go`) ont été lus par leurs commentaires
seulement.

## Laissé de côté

- Portefeuilles Bitcoin, Lightning et Monero.
- Crypto maison : Double Ratchet, Sealed Sender, SPAKE2.
- Fichier de récupération `.privixa`, `wire-fixtures`, `shared/` en Kotlin Multiplatform, wrappers UniFFI
  (Shhgone partira sur Flutter).
- Relais fédérés, SFU, maillage, boîtier matériel ; Postgres, Grafana.
- Hooks git, contraires au travail sur `main`.
- Warrant canary, PIN de contrainte, détection de jailbreak, App Attest.
- CGU, confidentialité et mentions : celles de Shhgone sont plus complètes.

## Troisième passe : tout le code lu ligne par ligne (20 décembre)

649 fichiers de code (≈ 165 000 lignes) répartis en 7 lots, chacun lu en entier. Seulement ce qui n'était pas
déjà noté plus haut.

### Lot 2 : iOS, appels, réglages, inscription, composants (58 fichiers sur 58, 18 744 lignes)

- **Récupération sous contrôle de l'appareil en place** (`PrivixaUI.swift:518-541`, `RecoveryRestoreView.swift`,
  `PrixivaApp.swift:546-591, 754-811`, `DeviceManagementView.swift:137-166`). Aujourd'hui, dans Shhgone, une clé
  de récupération volée prend le compte tout de suite : l'attente de 7 jours a été retirée le 22 novembre
  (`compte-passkey-design.md`). Privixa faisait autrement, à proposer en option :
  - l'appareil connecté est prévenu et peut accepter ou refuser pendant 48 h (bandeau les 24 premières heures,
    écran bloquant ensuite) ;
  - pour aller plus vite, il peut afficher un code à 8 chiffres valable 10 min ;
  - après une récupération, une seconde est bloquée 48 h ;
  - seul un appareil ancien peut en approuver ou en retirer un autre.
- **Notification touchée pendant que l'app est verrouillée** (`PrixivaApp.swift:464-477, 860-884`) : la
  conversation demandée est gardée dans un emplacement à usage unique, et ne s'ouvre qu'après le déverrouillage.
  Sinon, elle s'ouvre derrière le voile. À prévoir avec le verrou d'ouverture.
- **Appels, courses à éviter** (`CallManager.swift`) :
  - vérifier l'annulation avant l'offre, après l'offre et juste avant l'envoi, sinon une invitation « fantôme »
    part si l'on raccroche pendant l'aller-retour ;
  - ne pas garder l'état « fini » 1,5 s pour une animation : cela refusait un rappel immédiat ;
  - fermer l'écran « ça sonne » dès que l'appel n'est plus sortant (appels croisés) ;
  - ne commencer ICE qu'après le décroché.
- **Saisie** :
  - un code à chiffres n'accepte que l'ASCII (`isNumber` laisse passer les chiffres arabes-indiens) ;
  - un fichier importé est plafonné à 64 Kio, vérifié par sa taille avant lecture ;
  - les erreurs du serveur sont précises, mais un échec de déchiffrement reste générique ;
  - un QR ou un NFC lu est plafonné en taille et refusé s'il contient des caractères de contrôle (retours à la
    ligne, inversion de sens). Vaut pour les liens d'invitation scannés.
- **Journal d'appels minimal**, si les apps en ont un (`CallHistoryStore.swift`) :
  - heure arrondie à l'heure pleine ;
  - durée en classes : 0, moins d'une minute, quelques minutes, long ;
  - 300 entrées et 7 jours au plus, hors des sauvegardes.
- **États de connexion** (`PrivixaUI.swift:448-562, 664-846`) :
  - « reconnexion » (orange, animé) est distincte de « hors ligne » (gris, messages en file) ;
  - le toast « Reconnecté » dure 2 s, seulement sur un vrai retour du réseau ;
  - « Réessayer » attend 0, 5 puis 15 s, puis dit « vérifiez votre réseau ».
- **Pièges** :
  - `.privacySensitive()` n'empêche pas les captures d'écran ;
  - une propriété oubliée dans `CodingKeys` est perdue au redémarrage sans erreur ;
  - un `try?` sur toute une liste vide tous les contacts dès qu'une seule entrée est illisible. Décoder entrée
    par entrée.

### Lot 5 : serveur Go hors API (voir aussi le lot 5 bis)

- **Groupe sans administrateur** (`store/group_store.go:161-212`, `postgres.go:2735-2825`). Chez Privixa :
  - le dernier administrateur qui part fait du membre le plus ancien un administrateur ;
  - le compte seul administrateur d'un canal ne peut pas être supprimé ;
  - une course est corrigée : deux administrateurs qui partaient en même temps laissaient le groupe sans aucun
    administrateur.

  Shhgone ne prévoit rien pour ce cas (conception de la messagerie §8 bis) : à décider, et la règle doit être
  appliquée de la même façon par chaque appareil (`politique.rs`).
- **Même clé d'identité sous deux pseudos** (`postgres.go:334-340`, contrainte d'unicité). À vérifier dans
  Shhgone, voir le suivi.
- **Lien d'invitation à usage unique** (`channels_pg.go:245-300`, défaut de Privixa) : le lien était marqué
  « utilisé », puis remis à « non utilisé » si le salon ne correspondait pas, donc réutilisable sans fin. À faire
  en une seule requête conditionnelle (`UPDATE … WHERE NOT consommé AND salon = ?`), sans jamais rien défaire.
- **APNs** (`push/voip.go:216-221`) :
  - la bibliothèque apns2 n'envoie pas `apns-expiration` quand la date est vide : Apple garde alors la
    notification, et l'appel sonne en retard. Mettre 0 explicitement, avec un test ;
  - ne pas mettre l'expéditeur (`from`) dans la notification VoIP.
- **Journal d'administration chaîné par HMAC**, si l'option future n° 10 est faite (`auditlog.go`) :
  - préfixer chaque champ par sa longueur ;
  - garder le dernier numéro hors du journal, sinon les dernières lignes effacées passent inaperçues ;
  - écrire chaque ligne sur le disque (fsync) avant la suivante ;
  - garder la clé hors du serveur ;
  - revérifier la chaîne régulièrement et alerter si elle casse.
- **Alertes** :
  - plus de 5 % des notifications VoIP en échec pendant 10 min, sinon des appels se perdent sans bruit ;
  - ne jamais étiqueter une mesure avec une valeur choisie par le client (sa version, par exemple).
- **Contrôle de la base au démarrage** (`schema_verify.go`) : refuser de servir si un déclencheur ou une vue
  inattendus sont présents (avec SQLite, en lisant `sqlite_master`). Intérêt faible.
- **Pièges** :
  - `time.Duration(x)*time.Second` peut déborder et devenir négatif, et le message expire alors tout de suite ;
  - une valeur réservée (`_sealed_`) doit être interdite comme pseudo ;
  - la suppression de compte doit rendre une erreur si l'écriture échoue, sinon l'appareil efface tout alors que
    le compte existe encore.

### Lot 4 : API du serveur (94 fichiers sur 94, 26 160 lignes)

- **Pseudos qui imitent l'interface** (`handlers.go:1657-1700`) : Privixa réservait deleted, unknown, anonymous,
  null, undefined, everyone, all, self, bot, legal, privacy, dmca et operator. Voir le suivi (`reserves.txt` de
  Shhgone).
- **Version minimale** (complète le point 6) : un en-tête de version absent ou malformé est refusé, jamais tenu
  pour acceptable, et un seul analyseur de version sert à tout le serveur (Privixa en avait deux, en désaccord).
- **Blocage après des codes faux** : le compteur ne monte que sur une preuve fausse, et le contrôle du blocage à
  l'entrée ne fait que lire. Un tiers ne peut donc pas pousser la victime vers le blocage.
- **Chaque table de limiteurs a sa purge**, prouvée par un test : Privixa en avait oublié deux, d'où une fuite
  de mémoire.

### Lot 6 : Android et `shared/` (100 fichiers sur 100, 18 030 lignes)

- **Aléa dans la reconnexion** (`WebSocketClient.kt:176-208`) : délai tiré au hasard dans [0, base], 500 ms au
  moins, base doublée jusqu'à 60 s et remise à zéro à l'ouverture. Sinon, tous les clients se reconnectent en
  même temps après un redémarrage. Voir le suivi pour Shhgone.
- **Règle** : un mauvais code ne doit jamais pouvoir être testé plus vite qu'Argon2. Chez Privixa (fichier de
  récupération V5), un HMAC d'en-tête tiré du code par HKDF seul permettait de tester les codes hors ligne à la
  vitesse d'un HMAC ; la V6 tire cette clé de la sortie d'Argon2. Shhgone n'est pas touché (clé de récupération
  aléatoire), mais la règle vaut pour tout futur fichier protégé par mot de passe.
- **Pièges pour les apps** :
  - la relève en arrière-plan doit avoir sa propre connexion et renvoyer `Result.retry()` en cas d'échec ;
  - le trafic en clair vers localhost doit rester dans `<debug-overrides>` seulement ;
  - si le stockage chiffré échoue, refuser plutôt que se rabattre sur des préférences en clair (vaut pour
    `flutter_secure_storage`) ;
  - n'effacer le presse-papiers que s'il contient encore ce que l'app y a mis ;
  - `auto_vacuum=FULL` ne prend effet qu'avant la première table (sinon, `VACUUM`) ; ajouter
    `cipher_memory_security`.
- **Message d'une sorte inconnue** (venu d'une version plus récente) : Privixa affichait une bulle. Shhgone
  l'ignore sans trace (`engine/salon/src/message.rs`). Proposition : « Message illisible par cette version,
  mettez à jour ».

### Lot 1 : iOS, conversation, contacts, canaux, liaison d'appareil (52 fichiers sur 52, 18 127 lignes)

- **Coches** (`ChatViewModel.swift:858-871, 939-960`) :
  - une coche pour l'accusé du serveur (« déposé ») ; deux seulement avec l'accusé de l'appareil du
    destinataire ;
  - un message resté « en envoi » plus de 60 s passe en « échec » avec « Réessayer » (contrôle toutes les 10 s).
- **Clé d'un contact changée** (`KeyChangeAlertView.swift:150-185`) : bandeau orange, envoi bloqué jusqu'à ce
  que la personne touche ×, sans fermeture automatique (réponse de Privixa à la question ouverte n° 2 des idées).
- **Transfert de fichier** : toujours renvoyer avec une nouvelle clé, jamais le même chiffré ni le même
  identifiant. Sinon, le serveur relie la copie à l'original.
- **Position partagée** : arrondie à environ 100 m, mais le géocodage et l'aperçu de carte d'Apple reçoivent la
  position. Pas de géocodage ni de tuiles distantes, ou le dire.
- **Masquage sur une photo** :
  - un aplat opaque, pas un flou (rayon 18, trop faible) ;
  - refuser l'envoi si le montage échoue. Privixa envoyait alors l'original.
- **Transfert d'appareil par QR**, plus tard :
  - n'envoyer aucun secret avant les deux confirmations et le MAC vérifié ;
  - données associées liées au créneau ;
  - QR valable 5 min ;
  - code à 6 chiffres sur les deux appareils.
- **Recherche** :
  - repérer les extraits dans le texte d'origine, sans tenir compte de la casse (« ß » devient « ss » en
    minuscules et décale les positions) ;
  - 2 caractères au moins, 300 ms d'attente, 200 résultats au plus avec « tronqué » ;
  - exclure les messages expirés, vus une fois ou bloqués.
- **Petits points** :
  - fusionner les alertes de capture répétées, avec un compteur ;
  - « Bloquer pour harcèlement » seulement à la deuxième demande après un refus ;
  - le bandeau « compte verrouillé » reste net sous le flou.

### Lot 7 : tests iOS, extensions, CI, outils, web, infra (135 fichiers sur 140 en entier ; les 5 autres sont du code généré par UniFFI et la mise en page d'un tableau Grafana, lus par leur API et leurs requêtes)

- **Une clé épinglée vide bloque, elle ne laisse jamais passer.** Privixa acceptait un certificat sans vérifier
  sa signature quand la clé épinglée était vide. Vaut pour toute clé posée à la compilation (annuaire, cosign) :
  vide, l'app ou le serveur refuse de démarrer.
- **Licences vérifiées par la CI** (`dependency-review.yml` : `deny-licenses`, `fail-on-severity: high`).
  `THIRD_PARTY_LICENSES.md` est tenu à la main et a déjà eu du retard : un test pourrait le comparer à `go.mod`,
  `Cargo.lock` et `package-lock`, avec une liste de licences permises.
- **Code de sécurité lu à voix haute** avec la liste de mots PGP : deux listes de 256 mots sans mot commun,
  alternées selon la position, pour repérer un mot inversé ou sauté. Une liste de mots doit être épinglée par
  son SHA-256 et testée contre les vecteurs officiels : une copie à la main de BIP-39 avait perdu « affair ».
- **Champs retirés réservés**, pour qu'ils ne soient jamais réutilisés par erreur (formats binaires, API).
- **CI iOS** :
  - créer un simulateur avec `simctl create` (le runner n'en a parfois aucun) ;
  - garder le journal brut avec `tee` (xcpretty cache les erreurs) ;
  - minutes macOS comptées ×10 sur un dépôt privé ;
  - avec xcodegen, l'extension de notification doit déclarer `NSExtension` ;
  - l'éditeur de liens d'iOS 26.2 refuse CommonCrypto déclaré comme framework.
- **Essai de charge** :
  - connexions étalées sur la chauffe ;
  - 100 000 mesures au plus ;
  - échec si plus de 1 % d'erreurs, si moins de 99 % des messages reviennent ou si p99 > 1 s ;
  - écart des compteurs de messages abandonnés.
- **Heure de l'expéditeur** bornée de 7 jours dans le passé à 5 min dans le futur, et ramenée dans ces bornes
  au-delà.
- **Petites règles** :
  - l'état de livraison ne fait qu'avancer (sauf « échec ») ;
  - l'extrait d'une réponse est coupé à 240 octets sans casser un emoji.

### Lot 3 : iOS, cœur de l'app (99 fichiers sur 99, 27 157 lignes)

- **Reconnexion** (`WebSocketClient.swift:61-67, 889-922`) :
  - délai tiré au hasard entre 0,5 s et min(plafond, 1 s × 2^n) ;
  - plafond porté de 60 s à 10 min après 3 coupures en moins de 60 s ;
  - compteur remis à zéro à l'ouverture.
- **Retour immédiat et connexion morte** (`WebSocketClient.swift:219-228, 86-92, 824-840`) :
  - reconnexion dès le retour au premier plan ;
  - connexion jetée si rien n'est reçu pendant 90 s.

  Voir le suivi pour le site Shhgone. Dans les apps : `AppLifecycleState.resumed`.
- **Une erreur de lecture passagère n'est pas une absence** (`MessageStore.swift:705-712, 789-836`,
  `SignalProtocolStore.swift`, `KeyPair.swift`). Au démarrage à froid, téléphone verrouillé, le trousseau peut
  répondre par une erreur ; seul « élément absent » veut dire première installation. Donc :
  - ne jamais régénérer la clé d'identité ;
  - ne jamais écrire un état vide par-dessus un état illisible ;
  - bloquer toute écriture jusqu'à une lecture réussie.

  Vaut pour `flutter_secure_storage`.
- **Session HTTP sans cache disque** : `urlCache = nil`, `urlCredentialStorage = nil`, TLS 1.3 au moins. Sinon,
  iOS écrit les réponses dans `Cache.db`, lisible lors d'un examen du téléphone.
- **Heures données par un autre membre** bornées à l'affichage, de 7 jours dans le passé à 5 min dans le futur
  (`MessageRouter.swift:1632-1651`). Voir le suivi pour Shhgone.
- **Petits points** :
  - écritures de l'état regroupées sur 300 ms, jamais plus d'1 s de retard, et immédiates au passage en
    arrière-plan ;
  - en cas de changement de la clé locale, garder l'ancienne en `.prev` jusqu'à la lecture suivante réussie ;
  - renvoyer le jeton de notification seulement s'il a changé, et l'oublier à la déconnexion.

### Lot 5 bis : base du serveur et portefeuille (33 fichiers sur 33, 12 297 lignes)

- **Pseudo libéré gardé 30 jours** : la ligne qui le garde est écrite dans la même transaction que la
  suppression ou le changement. Sinon, un plantage entre les deux rend le pseudo reprenable. Seul l'ancien
  propriétaire peut le reprendre pendant ces 30 jours ; une ligne échue est effacée quand on la consulte. Voir le
  suivi pour Shhgone.
- **« Anciennement X »** affiché 10 jours aux contacts après un changement de pseudo (sur l'appareil dans
  Shhgone).
- **Après une récupération** :
  - pendant 48 h, le nouvel appareil ne peut ni supprimer le compte ni refaire la récupération ;
  - une nouvelle demande est refusée 15 min après un refus ;
  - une demande en cours ne peut pas être écrasée avant 10 min.
- **Groupes** :
  - l'exclusion est gardée, même pour quelqu'un qui n'est pas membre : un lien encore valide ne permet pas de
    revenir ;
  - 50 demandes d'entrée en attente au plus, une seule par demandeur ;
  - acceptation et refus en un seul `DELETE … RETURNING`, pour que deux administrateurs n'acceptent pas la même
    demande deux fois ;
  - un administrateur qui cède son rôle reste membre ;
  - idées : des permissions par groupe (mode annonce) et une sourdine d'un membre jusqu'à une date.
- **KeyPackages** :
  - une clé déjà vue pour ce compte est refusée sans message d'erreur ;
  - la plus ancienne est distribuée en premier ;
  - une clé distribuée est gardée 7 jours, contre le rejeu.

## Bilan de la troisième passe

7 lots et un complément. Tout le code a été lu ligne par ligne, sauf 4 fichiers générés par UniFFI et la mise en
page JSON d'un tableau Grafana, lus par leur API et leurs requêtes. Les points qui touchent Shhgone lui-même sont
dans `docs/suivi/2026-12-14-liste-a-faire.md`, section « Reprise de Privixa ».
