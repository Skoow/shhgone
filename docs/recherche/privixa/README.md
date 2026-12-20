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
    - ajouter un scan de secrets (gitleaks) dans la CI de Shhgone, qui n'en a pas.

## Laissé de côté

- Portefeuilles Bitcoin, Lightning et Monero.
- Crypto maison : Double Ratchet, Sealed Sender, SPAKE2.
- Fichier de récupération `.privixa`, `wire-fixtures`, `shared/` en Kotlin Multiplatform, wrappers UniFFI
  (Shhgone partira sur Flutter).
- Relais fédérés, SFU, maillage, boîtier matériel ; Postgres, Grafana.
- Hooks git, contraires au travail sur `main`.
- Warrant canary, PIN de contrainte, détection de jailbreak, App Attest.
- CGU, confidentialité et mentions : celles de Shhgone sont plus complètes.
