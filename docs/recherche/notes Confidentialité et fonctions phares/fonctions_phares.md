# Fonctions phares pour 2026-2027 : attirer au-delà des passionnés de confidentialité

Contexte lu avant la recherche : `docs/suivi/2026-12-14-liste-a-faire.md` §5 et `docs/recherche/Idées de fonctions et assistant IA.md`.
Déjà décidé (donc non reproposé comme nouveau) : contact temporaire 24 h / 7 j / 30 j, pseudo jetable (abonnement),
« Tout effacer partout », « Tout effacer » depuis le site, « Je suis bien rentré », message à ouvrir plus tard, vue « À voir »,
alerte arnaque par règles, certification « Officiel », sondages, position une fois, contacts partagés, notes pour moi,
rappel sur un message, discussions cachées, téléphone volé, proxy anti-censure (à étudier), succession des administrateurs.
Non tranché : outils de groupe (étiquettes, bienvenue, événements, historique aux nouveaux…).
Les propositions ci-dessous prolongent ces décisions ou en ajoutent de vraiment nouvelles.

## Quels besoins non servis reviennent, et lesquels sont déjà couverts ailleurs ?

### Takeaway
Les besoins les plus documentés hors du public « confidentialité » sont : (1) traiter avec des inconnus sans donner son
numéro (petites annonces, rencontres), (2) se protéger des arnaques à l'usurpation, désormais par voix clonée,
(3) la sécurité des proches (position, rendez-vous), (4) organiser la vie réelle en groupe (événements, dates, listes),
(5) que devient mon compte si je meurs ou perds tout. Les deux premiers sont ceux où l'absence de numéro de Shhgone
donne un avantage net.

### Cited Findings
**Petites annonces et inconnus**
- Arnaque type de Facebook Marketplace : l'escroc demande le numéro du vendeur, puis lui fait lire un code de vérification Google Voice, ce qui lui permet d'ouvrir un numéro Google Voice lié au téléphone de la victime et de se faire passer pour elle — synthèse de [AARP](https://www.aarp.org/money/scams-fraud/facebook-marketplace/), [ProPublica](https://propublica.org/article/how-to-avoid-being-scammed-on-facebook-marketplace) (extraits de recherche).
- Conseil répété par les guides : ne jamais donner son numéro sur Marketplace et rester dans la messagerie de la plateforme ; vouloir sortir de la plateforme est un signal d'alerte — [ProPublica](https://propublica.org/article/how-to-avoid-being-scammed-on-facebook-marketplace) ; [Bitdefender](https://www.bitdefender.com/blog/hotforsecurity/how-to-protect-against-scams-on-facebook-marketplace/).
- Octobre 2026 : une fausse annonce Marketplace utilise le nom et le numéro réels d'une victime, probablement issus de fuites de données — [Malwarebytes](https://www.malwarebytes.com/blog/threat-intelligence/2026/10/facebook-marketplace-phish-uses-your-name-and-number).
- Les arnaques par QR code « pour vérifier un paiement » sont aussi courantes sur Marketplace — [ExpressVPN](https://www.expressvpn.com/blog/facebook-marketplace-scams-how-to-spot-them-and-protect-yourself/) (source commerciale).

**Rencontres**
- Tinder « Share My Date » (avril 2024) : envoyer lieu, heure et photo du match à des proches, jusqu'à 30 jours à l'avance, modifiable ; Tinder dit que plus de la moitié des célibataires de moins de 30 ans parlent déjà de leurs rendez-vous à leurs amis — [ABC7](https://abc7.com/post/tinder-app-new-safety-feature-share-my-date-online-dating-apps/14733110/) ; [Fox9](https://www.fox9.com/news/tinder-hinge-safety-feature-save-my-date-hidden-words).
- Pew : environ 1 femme sur 10 de moins de 50 ans a reçu des menaces de violence physique sur des sites ou applis de rencontre (cité par la couverture de Tinder/Hinge) — [Fox9](https://www.fox9.com/news/tinder-hinge-safety-feature-save-my-date-hidden-words).

**Usurpation et voix clonée**
- Hiya (T4 2024, six pays dont la France) : un tiers des répondants a rencontré une fraude par voix synthétique en 2024 — cité par [TechRadar](https://www.techradar.com/ai-platforms-assistants/it-100-percent-sounded-just-like-her-ai-voice-scams-are-getting-frighteningly-convincing-heres-how-to-protect-your-family) (extrait ; « 30 % en ont été victimes » à vérifier dans le rapport d'origine).
- Malwarebytes (juin 2026) : 85 % disent avoir du mal à distinguer une arnaque du vrai, contre 66 % l'année précédente — cité par [Fortune](https://fortune.com/2026/10/24/ai-voice-cloning-scam-fake-kidnapping-safe-word/) ; même article : 12 % des arnaques déclarées impliquaient l'IA ou un deepfake, probablement sous-estimé.
- McAfee (2023) : 64 % des adultes américains ne se croient pas capables de reconnaître une voix clonée — [McAfee](https://qa1-www.mcafee.com/content/dam/npcld/ecommerce/en-us/docs/fact-sheets/fs-mcafee-ai-voice-scam-survey-us.pdf).
- Parade recommandée par ESET et Scientific American : un « mot de passe familial » convenu en personne, aléatoire ; il ne bloque pas le deepfake mais fait échouer l'arnaque qui suit — [ESET / WeLiveSecurity](https://www.welivesecurity.com/en/cybersecurity/safe-word-what-why-need-one/) ; [Scientific American](https://www.scientificamerican.com/article/a-safe-word-can-protect-against-ai-impostor-scams/).
- Signal (mai 2026) ajoute « Nom non vérifié » sur les profils hors carnet, un avertissement « aucun groupe en commun », une confirmation supplémentaire pour accepter une demande, et des rappels « Signal ne demande jamais votre code » — [Help Net Security](https://www.helpnetsecurity.com/2026/05/13/signal-phishing-social-engineering-protections/) ; [Digital Trends](https://www.digitaltrends.com/phones/signal-messenger-wants-to-protect-you-from-phishing-with-these-new-in-app-changes/). Une campagne fin mai 2026 se faisait passer pour le support Signal pour voler les clés de sauvegarde — [Malwarebytes](https://www.malwarebytes.com/blog/news/2026/05/signal-users-targeted-in-backup-stealing-phishing-attacks).

**Sécurité des proches et position**
- Life360 : 95,8 millions d'utilisateurs actifs mensuels fin 2025 (+16,2 M sur l'année, +20 %), dont 45,3 M hors États-Unis ; 2,8 M de « Circles » payants — [Barchart (communiqué Life360)](https://www.barchart.com/story/news/37183006/life360-to-report-record-q4-2025-operational-performance).
- Life360 (sondage maison) : 1 senior américain sur 2 partage sa position ; 89 % disent que le partage de position leur est utile (à prendre avec prudence) — [Life360](https://www.life360.com/blog/location-sharing-for-seniors).
- WhatsApp teste des « contrôles principaux pour les parents » (bêta Android) — [LatestLY](https://www.latestly.com/technology/whatsapp-testing-primary-controls-for-parents-and-group-chat-history-sharing-features-7265760.html) (source secondaire, détails non vérifiés).

**Organiser la vie réelle**
- Partiful : +2 M d'utilisateurs en 2025 (chiffre de l'entreprise) ; Sensor Tower estime 500 000 actifs mensuels au T1 2025, +400 % sur un an ; plus de 60 % des actifs l'ouvrent chaque semaine ; Apple Invites lancé en février 2025 sans faire fuir ses utilisateurs (selon sa PDG) — [NBC / CNBC](https://www.nbcnewyork.com/news/business/money-report/meet-partiful-the-gen-z-party-planning-staple-thats-taking-on-apple/6231135/) ; [Sacra](https://sacra.com/research/partiful).
- Sa source de revenus principale est la « commande de groupe » (panier partagé de fournitures) — [Sacra](https://sacra.com/research/partiful).
- iOS 26 ajoute les sondages dans Messages (à deux et en groupe, résultats en direct, qui a voté quoi) — [MacRumors](https://www.macrumors.com/2025/06/09/apple-announces-ios-26-messages-app-features/) ; [9to5Mac](https://9to5mac.com/2025/09/17/heres-everything-new-in-the-messages-app-with-ios-26/).
- WhatsApp : étiquettes de membre et rappels d'événements de groupe (janvier 2026) — [MacRumors](https://www.macrumors.com/2026/01/07/whatsapp-group-chats-three-new-features/) ; bêta d'août 2026 : mention @tous, sondages avec date limite — [The News](https://www.thenews.com.pk/latest/1411701-whatsapp-tests-new-update-with-animated-chat-wallpapers).
- Aucun rapport WABetaInfo trouvé sur une liste de tâches partagée dans WhatsApp ; ses « Listes » servent à ranger les discussions, pas à partager des tâches — [GSMArena](https://www.gsmarena.com/whatsapp_chats_filter_custom_lists_development-news-64338.php).

**Héritage numérique**
- Which? (mai 2024, 14 631 membres) : trois quarts n'ont aucun plan pour leurs comptes après leur mort ; 18 % ont noté comment y accéder, 3 % l'ont mis dans leur testament — [Which?](https://www.which.co.uk/news/article/what-happens-to-your-data-when-you-die-heres-how-to-prepare-adFn17q4wymO).
- Apple « Contact légataire » : clé d'accès générée à l'avance + certificat de décès ; accès limité à 3 ans puis suppression du compte — [Apple](https://support.apple.com/102631) ; [Apple](https://support.apple.com/102678).

**Coupure du réseau**
- Bitchat (Jack Dorsey, juillet 2025) : maillage Bluetooth Low Energy, sans compte ni numéro, repli sur relais Nostr — [The Register](https://www.theregister.com/2025/07/08/jack_dorsey_debuts_bitchat/).
- Pics de téléchargements lors de manifestations et coupures : 48 781 au Népal le 8 septembre 2025 (contre ≈ 3 344 une semaine avant), 11 324 en Indonésie le 3 septembre — [Forklog](https://forklog.com/en/bitchat-kept-communication-flowing-during-protests-in-indonesia-and-nepal/) ; puis Myanmar, Ouganda, Madagascar, Iran ; l'Inde a demandé son retrait de GitHub — [Rest of World](https://restofworld.org/2026/india-github-geoblock-jack-dorsey-bitchat/). Chiffres issus d'outils d'analyse, non audités.

### Inferences
- Le besoin « parler à un inconnu sans lui donner de quoi me retrouver » est massif (Marketplace, Leboncoin, rencontres, locations) et mal servi : les plateformes gardent la discussion chez elles, puis les gens passent au numéro. Shhgone peut être le « numéro jetable » que l'on donne à la place.
- La voix clonée rend les appels et vocaux d'un proche moins dignes de confiance ; une messagerie dont chaque contact est lié à une clé vérifiée peut offrir une preuve d'identité que le téléphone classique n'a pas.
- La sécurité des proches est un marché payant de près de 100 M d'utilisateurs (Life360) construit sur la position en continu stockée chez l'éditeur, alors que les usages déclencheurs (trajet, rendez-vous) sont ponctuels.

### Gaps
- Aucun classement chiffré des demandes d'utilisateurs de messagerie (Reddit, forums) n'a été consulté ; l'ordre des besoins est une inférence.
- Pas de chiffre français sur les arnaques Leboncoin / Vinted liées au numéro ; à chercher (Cybermalveillance.gouv.fr) avant d'en faire un argument.
- Apple « Check In » (iOS 17) non retrouvé dans les sources de cette recherche.
- Taux d'adoption réel du « mot de passe familial » : aucune mesure trouvée.

## Quelles nouveautés concurrentes 2025-2026 marchent, et qu'est-ce qui manque partout ?

### Takeaway
Les concurrents convergent sur les outils de groupe (étiquettes, événements, historique aux nouveaux, bienvenue),
les sondages, l'IA et la lutte anti-usurpation par avertissements. Manquent partout : l'identité séparée par contexte
pour le grand public, une preuve d'identité contre la voix clonée, des listes et dépenses partagées chiffrées, un
héritage numérique pour la messagerie, et la récupération de compte par des proches dans une messagerie grand public.

### Cited Findings
- Telegram 2026 : étiquettes de membre, connexion avec Telegram, désactivation du partage (1er mars) ; « AI Editor » et sondages enrichis (31 mars) ; admins IA qui filtrent les nouveaux membres, montres (11 juin) ; éditeur de texte riche, Communautés, messages éphémères en groupe (14 juillet) ; messages de bienvenue et boutons dans les messages (25 août) ; transfert de propriété de groupe (9 février) ; 75+ fonctions en 13 mises à jour en 2025 — [Telegram blog](https://telegram.org/blog).
- WhatsApp : partage aux nouveaux membres de jusqu'à 100 messages des 14 derniers jours (bêta) — [9to5Mac](https://9to5mac.com/2026/01/23/whatsapp-share-recent-chat-history-with-new-group-members/) ; mode « réflexion » IA et traduction automatique en bêta — [WhatsApp 2026, synthèse](https://www.ubergizmo.com/2025/12/whatsapp-in-2026/).
- Signal 2026 : messages épinglés avec durée (janvier) — [Signal](https://signal.org/blog/pinned-messages/) ; étiquettes de membre (mars) ; appels de groupe à 75 personnes (avril) — [The Star](https://www.thestar.com.my/tech/tech-news/2026/04/18/signal-has-two-nifty-new-group-chat-features-one-not-yet-on-whatsapp) ; synchronisation chiffrée de l'historique vers les appareils liés (août) — [Android Authority](https://androidauthority.com/signal-android-device-linking-3695169).
- iOS 26 : filtrage des expéditeurs inconnus (séparés, non marqués « connus » par une simple réponse) — [Apple](https://support.apple.com/en-gb/125068).
- SimpleX : profil « incognito » avec un nom aléatoire différent par contact (depuis v3.2), liens à usage unique ; limite relevée par des utilisateurs : un contact incognito ne peut pas vous recontacter, il faut un nouveau lien — [SimpleX blog](https://www.github.com/simplex-chat/simplex-chat/blob/stable/blog/20220901-simplex-chat-v3.2-incognito-mode.md) ; [Privacy Guides forum](https://discuss.privacyguides.net/t/simplex-workflow/40646) ; v6.4 (juillet 2025) permet de se connecter en incognito à quelqu'un qui l'est aussi — [SimpleX](https://simplex.chat/blog/20250703-simplex-network-protocol-extension-for-securely-connecting-people.html).
- Le numéro reste obligatoire à l'inscription WhatsApp même avec les pseudos de 2026 (rapport précédent) — [FAQ WhatsApp](https://www.whatsapp.com/usernames-faq/).

### Inferences
- Les outils de groupe sont devenus un socle : ne pas les avoir sera un manque, les avoir ne fera pas venir. Ils servent la fidélisation (déjà la conclusion du rapport précédent).
- L'identité par contexte existe chez SimpleX mais reste réservée aux initiés (interface et vocabulaire techniques) ; personne ne l'a rendue simple et liée à un usage concret (« une annonce »).
- Les avertissements de Signal (« nom non vérifié ») informent mais ne prouvent rien ; aucune messagerie ne propose une vérification active « est-ce bien toi ? » utilisable pendant un appel téléphonique classique.

### Gaps
- Pas trouvé de liste de tâches ou de partage de dépenses intégré dans WhatsApp, Signal, Telegram ou iMessage dans les sources lues ; non prouvé qu'aucun n'existe (LINE/Kakao non vérifiés).
- Annonces WWDC 2026 non consultées.

## Quelles fonctions l'absence de numéro et les boîtes anonymes rendent-elles possibles ?

### Takeaway
Une boîte anonyme par conversation permet de donner « une adresse » qui ne mène qu'à une seule conversation et se
ferme sans rien laisser : un lien par annonce, par rendez-vous, par client. C'est l'avantage structurel le plus net.

### Cited Findings
- Le partage de numéro est le point de départ de l'arnaque Google Voice et de la réutilisation du numéro issu de fuites — [ProPublica](https://propublica.org/article/how-to-avoid-being-scammed-on-facebook-marketplace) ; [Malwarebytes](https://www.malwarebytes.com/blog/threat-intelligence/2026/10/facebook-marketplace-phish-uses-your-name-and-number).
- SimpleX montre que les identités par contact sont faisables, mais la limite « il faut un nouveau lien pour chaque personne » gêne les usages un-à-plusieurs comme une annonce — [Privacy Guides forum](https://discuss.privacyguides.net/t/simplex-workflow/40646).

### Inferences
- Shhgone a déjà le pseudo jetable (payant) et le contact temporaire (gratuit). Ce qui manque est le format « un lien, plusieurs inconnus, chacun dans sa propre conversation, fermé d'un geste » — le bon outil pour une annonce.

### Gaps
- Aucune source ne mesure la demande pour un « lien par annonce » ; c'est une inférence à tester.

## Liste longue (22 candidates)

Légende : N = nouveau ; A = améliore une décision du §5 ; Socle = attendu, pas phare.

| # | Fonction | Statut | Preuve de demande |
|---|---|---|---|
| 1 | **Lien d'annonce** : un lien/QR par annonce, chaque répondant a sa conversation séparée, sans voir mon pseudo ; fermé d'un geste (« vendu ») | A (contact temporaire, pseudo jetable) | Arnaques Marketplace ci-dessus |
| 2 | **« C'est bien toi ? »** : code familial tournant (anti-voix clonée), lisible pendant un appel téléphonique classique | N | Hiya, Malwarebytes, ESET, Sci. Am. |
| 3 | **Rendez-vous sûr** : détails du rendez-vous scellés chez un ami, ouverts seulement si l'alerte part | A (« Je suis bien rentré ») | Tinder Share My Date, Pew |
| 4 | **Plan de groupe** : événement + choix de date + liste « qui apporte quoi » + qui doit quoi | A (événements non tranchés, sondages) | Partiful, iOS 26, WhatsApp |
| 5 | **Lettres de dernière volonté** : messages scellés remis à des proches si le compte s'éteint | A (message à ouvrir plus tard, compte supprimé après 12 mois) | Which?, Apple Contact légataire |
| 6 | **Récupération par des proches** (3 sur 5 contacts gardent chacun un morceau de la clé de récupération) | N | Gap (voir plus bas) |
| 7 | **Mode coupure** : messages de proche en proche par Bluetooth quand le réseau tombe | N | Bitchat |
| 8 | Liste partagée chiffrée (courses, valise) dans une discussion | partie de 4 | Absence chez WhatsApp |
| 9 | Partage de dépenses (Tricount dans le groupe) | partie de 4 | Inférence |
| 10 | Position en direct le temps d'un trajet | Déjà décidé (Je suis bien rentré) | Life360 |
| 11 | Contrôles parentaux sans lecture (le parent approuve les nouveaux contacts) | N, faible (âge min. 15 ans) | WhatsApp bêta |
| 12 | Avertissements de premier contact : « aucun groupe en commun », « pseudo créé il y a 2 jours », « ne demande jamais de code » | A (alerte arnaque) | Signal mai 2026 |
| 13 | Cercle d'urgence (SOS : position + message à 3 proches d'un geste) | A (Je suis bien rentré) | Life360 |
| 14 | Remise d'un secret (code Wi-Fi, digicode) en vue unique, non copiable, avec accusé | A (message protégé, vue unique) | Héritage Shhdrop |
| 15 | Profil par contexte pour le travail (même compte, nom et photo différents par contact) | A (pseudo jetable) | SimpleX incognito |
| 16 | Horaires de travail (le contact pro voit « hors horaires ») | A (réponse d'absence) | Inférence |
| 17 | Rendez-vous « à usage unique » : QR montré en personne, crée le contact puis s'efface | Déjà proche (contact temporaire) | — |
| 18 | Groupe d'événement qui s'autodétruit le lendemain | A (minuteurs) | Partiful (événements ponctuels) |
| 19 | Rejoindre un groupe sans que les membres voient le vrai pseudo (pseudo de groupe) | N | SimpleX |
| 20 | Pseudos réservés et anti-sosie (alerte « ressemble à un contact ») | A (pseudos réservés proposés) | Signal « Nom non vérifié » |
| 21 | Messages programmés | Déjà décidé (abonnement) | — |
| 22 | Résumé IA, agents | Écarté (décision : pas d'IA) | — |

## Liste courte : les 7 plus fortes

### 1. Lien d'annonce (« un lien par annonce ») — taille M
- **Histoire** : Léa vend un vélo sur Leboncoin. Elle met dans l'annonce un lien Shhgone « Vélo ». Huit personnes écrivent ; chacune a sa propre conversation, ne voit ni son pseudo ni les autres. Vélo vendu : elle appuie sur « Fermer », toutes les conversations du lien disparaissent ; le lien ne mène plus nulle part.
- **Pourquoi** : réponse directe au conseil « ne donnez jamais votre numéro » et à l'arnaque du code ([ProPublica](https://propublica.org/article/how-to-avoid-being-scammed-on-facebook-marketplace)). Usage grand public, sans parler de chiffrement.
- **Concurrents** : les plateformes gardent la discussion chez elles ; WhatsApp exige un numéro ([FAQ](https://www.whatsapp.com/usernames-faq/)) ; SimpleX demande un lien par personne pour l'incognito ([forum](https://discuss.privacyguides.net/t/simplex-workflow/40646)).
- **Différence avec le §5** : le contact temporaire est un-à-un et limité dans le temps ; le pseudo jetable est payant et durable. Le lien d'annonce est un-à-plusieurs, gratuit, fermé à la main ou à date.
- **Sans que le serveur apprenne rien** : le lien porte une clé publique éphémère et l'adresse d'une boîte de dépôt anonyme ; chaque répondant crée une conversation à deux (MLS) via une nouvelle boîte ; le serveur voit des boîtes sans lien entre elles ni avec le compte. Le titre (« Vélo ») vit dans le fragment du lien, jamais envoyé au serveur.
- **Risques** : spam vers un lien public → plafond de conversations par lien, jetons anonymes, demande de contact obligatoire ; usage par des escrocs pour paraître sérieux → aucun badge, avertissement « contact par annonce » dans la conversation.

### 2. « C'est bien toi ? » (code familial anti-voix clonée) — taille S
- **Histoire** : la mère de Hugo reçoit un appel d'un numéro inconnu : « Maman, j'ai eu un accident, envoie de l'argent. » Elle ouvre Shhgone, contact « Hugo » : un code de 3 mots qui change chaque minute. « Dis-moi les mots. » L'escroc ne peut pas.
- **Pourquoi** : un tiers des personnes interrogées dans six pays dont la France ont rencontré une fraude par voix synthétique en 2024 ([TechRadar, Hiya](https://www.techradar.com/ai-platforms-assistants/it-100-percent-sounded-just-like-her-ai-voice-scams-are-getting-frighteningly-convincing-heres-how-to-protect-your-family)) ; 85 % ont du mal à reconnaître une arnaque ([Fortune](https://fortune.com/2026/10/24/ai-voice-cloning-scam-fake-kidnapping-safe-word/)). Le mot de passe familial est la parade recommandée ([ESET](https://www.welivesecurity.com/en/cybersecurity/safe-word-what-why-need-one/)) ; l'app le rend automatique et non devinable.
- **Concurrents** : aucune messagerie trouvée ne le propose ; Signal se limite à des avertissements ([Help Net Security](https://www.helpnetsecurity.com/2026/05/13/signal-phishing-social-engineering-protections/)).
- **Sans que le serveur apprenne rien** : secret partagé dérivé de la conversation MLS (exportateur MLS → HKDF), code calculé sur chaque téléphone à partir de l'heure (principe TOTP, HMAC de RustCrypto) ; rien ne passe par le réseau. Mêmes résultats sur iPhone et Android, prouvés par vecteurs communs.
- **Risques** : un téléphone volé et déverrouillé donne le code → verrou de l'app exigé pour l'afficher ; décalage d'horloge → fenêtre de ±1 période ; ne fonctionne qu'entre contacts vérifiés (à expliquer par le « i »).

### 3. Rendez-vous sûr (améliore « Je suis bien rentré ») — taille S/M
- **Histoire** : avant un premier rendez-vous, Sarah remplit « Où, avec qui (photo, pseudo), jusqu'à quelle heure » et choisit Inès. Inès voit seulement « Sarah a un rendez-vous jusqu'à 23 h ». Si Sarah ne confirme pas « Tout va bien », Inès reçoit l'alerte et les détails s'ouvrent.
- **Pourquoi** : Tinder a montré l'usage (Share My Date) ([ABC7](https://abc7.com/post/tinder-app-new-safety-feature-share-my-date-online-dating-apps/14733110/)) mais l'enferme dans son app et partage tout d'emblée ; menaces en rencontre : ≈ 1 femme sur 10 de moins de 50 ans (Pew, via [Fox9](https://www.fox9.com/news/tinder-hinge-safety-feature-save-my-date-hidden-words)).
- **Sans que le serveur apprenne rien** : détails chiffrés pour Inès dès le départ, mais sous une seconde clé ; Sarah envoie la clé au moment de l'alerte. Si le téléphone de Sarah s'éteint, l'alerte doit partir quand même : la seconde clé peut être envoyée d'avance avec une heure d'ouverture respectée par l'app d'Inès (scellé « de confiance », comme le message à ouvrir plus tard). Le dire honnêtement : l'ami pourrait techniquement lire plus tôt avec une app modifiée.
- **Risques** : usage pour surveiller quelqu'un → c'est l'utilisateur qui partage sur lui-même, jamais sur un autre ; fausses alertes → rappel 15 min avant.

### 4. Plan de groupe (événement + date + liste + comptes) — taille M
- **Histoire** : « Week-end à Annecy » : on vote la date, la liste « qui apporte quoi » se coche, chacun note ce qu'il a payé, l'app dit qui rembourse qui ; le lundi, le groupe s'efface.
- **Pourquoi** : Partiful a ajouté 2 M d'utilisateurs en 2025 et vit des achats de groupe ([NBC/CNBC](https://www.nbcnewyork.com/news/business/money-report/meet-partiful-the-gen-z-party-planning-staple-thats-taking-on-apple/6231135/) ; [Sacra](https://sacra.com/research/partiful)) ; Apple et WhatsApp ajoutent sondages et événements ([MacRumors](https://www.macrumors.com/2026/01/07/whatsapp-group-chats-three-new-features/)). Personne ne réunit date + liste + dépenses dans la discussion chiffrée.
- **Différence avec le §5** : sondages décidés, événements non tranchés ; ici un seul objet « plan », qui répond au manque relevé par le rapport précédent.
- **Sans que le serveur apprenne rien** : messages MLS structurés (état « dernier qui écrit gagne » par élément), calcul des remboursements sur le téléphone, vecteurs communs. Le fichier des dépenses s'efface avec le minuteur du groupe ; export local possible.
- **Risques** : conflits d'édition hors ligne (à tester) ; trop de fonctions → un seul écran « Plan ».

### 5. Lettres de dernière volonté — taille M
- **Histoire** : Marc écrit à ses enfants un message et y joint le code de son coffre de mots de passe. Si son compte reste silencieux 6 mois (après deux rappels), les lettres sont remises.
- **Pourquoi** : trois quarts des gens n'ont aucun plan ([Which?](https://www.which.co.uk/news/article/what-happens-to-your-data-when-you-die-heres-how-to-prepare-adFn17q4wymO)) ; Apple le fait pour iCloud ([Apple](https://support.apple.com/102631)) mais aucune messagerie. Pour une app où tout s'efface, c'est la seule trace voulue.
- **Sans que le serveur apprenne rien** : chaque lettre est chiffrée d'avance pour la clé du destinataire et déposée dans sa boîte avec un drapeau « retenue » ; le serveur ne la remet qu'après le délai d'inactivité du compte (il connaît déjà l'inactivité, puisqu'il supprime à 12 mois). Il ne voit ni contenu ni destinataire en clair si les boîtes restent anonymes ; à vérifier : la retenue relie une boîte au compte (métadonnée nouvelle, à signaler).
- **Risques** : déclenchement à tort (personne hospitalisée) → rappels multiples et annulation ; conflit avec « supprimé après 12 mois » → délai < 12 mois et ordre précis ; contradiction avec l'éphémère → exception explicite, comme les notes pour moi.

### 6. Récupération par des proches — taille M
- **Histoire** : Nadia a perdu son téléphone et sa clé de récupération. Trois de ses cinq « gardiens » confirment dans leur app ; son compte revient.
- **Pourquoi** : passkey + clé de récupération est le seul chemin ; perdre les deux = compte perdu. C'est le plus grand frein des messageries sans numéro pour le grand public (inférence). Signal a été visé par du phishing sur les clés de sauvegarde ([Malwarebytes](https://www.malwarebytes.com/blog/news/2026/05/signal-users-targeted-in-backup-stealing-phishing-attacks)), ce qui montre que les clés écrites sont fragiles.
- **Sans que le serveur apprenne rien** : partage de secret de Shamir de la clé de récupération (bibliothèque reconnue, à choisir et revoir, aucune crypto maison) ; chaque part chiffrée pour un gardien ; délai de 48 h avec alerte au compte, pour qu'un vrai propriétaire puisse bloquer.
- **Risques** : 3 gardiens complices (ou piégés par ingénierie sociale) prennent le compte → délai, alerte, gardiens choisis parmi des contacts vérifiés, désactivé par défaut. À écrire dans la conception comme nouveau traitement.

### 7. Mode coupure (Bluetooth, de proche en proche) — taille L, à étudier
- **Histoire** : concert, panne ou coupure d'Internet : les messages aux contacts proches passent quand même, puis rattrapent le serveur au retour du réseau.
- **Pourquoi** : Bitchat a été installé par dizaines de milliers lors de coupures ([Forklog](https://forklog.com/en/bitchat-kept-communication-flowing-during-protests-in-indonesia-and-nepal/) ; [Rest of World](https://restofworld.org/2026/india-github-geoblock-jack-dorsey-bitchat/)).
- **Sans que le serveur apprenne rien** : les messages sont déjà chiffrés MLS ; le transport local ne transporte que des chiffrés.
- **Risques** : limites iOS du Bluetooth en arrière-plan, batterie, pressions des États (retrait demandé en Inde), ordre des commits MLS hors ligne, surface d'attaque Bluetooth. Effort L : à garder pour plus tard, sauf si les coupures deviennent un argument en Europe.

### Inferences (sur la liste courte)
- Les fonctions 1, 2 et 3 s'expliquent en une phrase à quelqu'un qui ne s'intéresse pas à la vie privée, et toutes tirent parti de l'absence de numéro ou des clés vérifiées : ce sont les meilleures candidates pour la communication de lancement.
- 2 est la moins coûteuse (S) et sans équivalent trouvé : la meilleure fonction « vitrine ».
- 4 fait rester (comme « À voir »), 5 et 6 rassurent ceux qui hésitent à confier leur vie à une app sans numéro.

### Gaps
- Aucune source sur la demande de récupération sociale dans une messagerie ; les portefeuilles crypto (Argent) l'utilisent, non vérifié ici.
- Faisabilité d'un exportateur MLS stable pour le code familial avec la suite 0x004E dans OpenMLS : à vérifier dans le code.
- Statut légal des lettres de dernière volonté (succession, RGPD sur les données d'une personne décédée, loi pour une République numérique art. 85) : à vérifier avec l'avocat.
- Signalements pour le propriétaire : (moyenne) lettres de dernière volonté = nouvelle métadonnée « boîte retenue liée à un compte » ; (moyenne) récupération par des proches = nouveau chemin de prise de compte, à revoir en sécurité ; (basse) le lien d'annonce public appelle un plafond anti-spam à chiffrer avant de développer.
