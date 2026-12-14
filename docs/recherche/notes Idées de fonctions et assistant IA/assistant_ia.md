# Assistant IA dans une messagerie chiffrée de bout en bout : offres existantes, réception, faisabilité locale, risques (notes du 14 décembre 2026)

Remarque de méthode : 21 appels d'outils, surtout des recherches (extraits de résultats), peu de pages ouvertes en entier ; arxiv.org et la page développeur Android ML Kit n'ont pas pu être lus (réseau / 404). Les points non confirmés sont dans les sections « Lacunes ».

## 1. Qu'offrent les messageries et systèmes (Meta, Apple, Google, Telegram, Snapchat, Samsung, Discord) ?

### Takeaway
Les acteurs se répartissent en deux architectures : cloud « privé » vérifiable par matériel (Meta Private Processing, Apple PCC, Google Private AI Compute) et modèle local (Apple Foundation Models, Gemini Nano). Telegram et Snapchat envoient les contenus à un tiers/serveur, sans E2E pour ces échanges.

### Cited Findings
- Meta a annoncé « Private Processing » le 29 avril 2025 : les requêtes sont chiffrées sur l'appareil puis déchiffrées seulement dans une machine virtuelle confidentielle (TEE), sans stockage des messages ; fonction optionnelle ; comparée au Private Cloud Compute d'Apple — [Meta Engineering](https://engineering.fb.com/2025/04/29/security/building-private-processing-for-ai-tools-on-whatsapp/) ; [9to5Mac](https://9to5mac.com/2025/04/30/whatsapp-borrowing-apples-private-cloud-compute-approach-to-ai-privacy/) ; [Bitdefender](https://bitdefender.com/en-us/blog/hotforsecurity/whatsapps-new-private-processing-feature-aims-to-balance-ai-and-privacy)
- WhatsApp « Message Summaries » (résumé des messages non lus) basé sur Private Processing : lancé aux États-Unis en juin 2025, en anglais seulement au départ, désactivé par défaut ; « Advanced Chat Privacy » permet de choisir les discussions qui peuvent servir aux fonctions IA ; extension à d'autres marchés annoncée en octobre 2025 — [Blog WhatsApp](https://blog.whatsapp.com/catch-up-on-conversations-with-private-message-summaries?lang=de) ; [9to5Mac](https://9to5mac.com/2025/06/25/whatsapp-rolls-out-meta-ai-powered-message-summaries-in-the-u-s/) ; [MacRumors](https://www.macrumors.com/2025/06/26/whatsapp-now-summarizes-unread-messages-ai/)
- Apple : le cadre Foundation Models (iOS 26, sept. 2025) donne aux développeurs le modèle local d'Apple Intelligence, hors ligne, inférence gratuite — [Apple Newsroom](https://www.apple.com/newsroom/2025/09/apples-foundation-models-framework-unlocks-new-intelligent-app-experiences/). Modèle d'environ 3 milliards de paramètres ; fenêtre de contexte de 4096 jetons (entrée + sortie) par session ; le dépassement est à gérer par le développeur ; Apple ne garantit pas que la limite reste identique entre appareils/versions — [Apple Developer, contexte](https://developer.apple.com/documentation/foundationmodels/managing-the-context-window.md) ; [forum Apple](https://developer.apple.com/forums/thread/833642) ; [rapport technique Apple](https://arxiv.org/pdf/2507.13575v2)
- Google : les API ML Kit GenAI reposent sur AICore (service système) et Gemini Nano ; tâches : résumé (dont conversations), relecture, réécriture, description d'image ; disponibles sur puces Tensor, Snapdragon, MediaTek « optimisées », liste d'appareils variable d'une version de la doc à l'autre — [Android Developers](https://developer.android.com/ai/gemini-nano/ml-kit-genai) ; [blog Android Developers, mai 2025](https://android-developers.googleblog.com/2025/05/on-device-gen-ai-apis-ml-kit-gemini-nano.html)
- Google Messages : détection d'arnaques avec traitement des messages sur l'appareil ; mode « Enhanced Protection » optionnel (annoncé vers le 14 octobre 2026) qui envoie le contexte des conversations d'expéditeurs inconnus à Gemini dans le « Private AI Compute » — [Google Blog](https://blog.google/security/new-ai-powered-scam-detection-features/) ; [9to5Google](https://9to5google.com/2026/10/14/google-messages-enhanced-protection-mode/) ; critique : [TechRepublic](https://techrepublic.com/article/news-google-messages-enhanced-protection-privacy/)
- Telegram : accord annoncé en mai 2025 avec xAI (300 M$ en espèces et actions, 50 % des revenus d'abonnements Grok vendus via Telegram, durée d'un an) ; fonctions prévues : questions, résumés de discussions, liens et documents ; Musk a dit « aucun accord signé », Durov « accord de principe » ; Durov : xAI n'accède qu'aux données explicitement partagées avec Grok — [TechCrunch](https://techcrunch.com/2025/05/28/xai-to-pay-300m-in-telegram-integrate-grok-into-app) ; [Engadget](https://engadget.com/ai/elon-musks-xai-is-paying-telegram-300-million-to-adopt-grok-154232007.html) ; [Yahoo](https://www.yahoo.com/news/durov-announces-telegrams-partnership-musks-065148709.html)
- Snapchat My AI : le 16 janvier 2025 la FTC a transmis au ministère de la Justice une plainte sur les risques pour les jeunes ; l'Utah a poursuivi Snap en juin 2025 (volet My AI inclus) ; l'ICO britannique a clos son enquête en mai 2024 — [FTC](https://www.ftc.gov/system/files/ftc_gov/pdf/commission-statement-snap.pdf) ; [Reuters via The Star](https://www.thestar.com.my/tech/tech-news/2025/01/17/us-ftc-refers-snapchat-complaint-over-ai-chatbot-to-justice-dept)
- Samsung Galaxy AI : traduction en direct (appels, applis) et Interprète décrits comme traités sur l'appareil (page Samsung d'entreprise), mais d'autres pages Samsung mentionnent un réseau/compte Samsung : sources divergentes ; 13 langues au lancement (2024), 20 sur Galaxy S25 ; packs de langue à télécharger — [Samsung Newsroom](https://news.samsung.com/global/interview-fast-lightweight-and-on-device-ai-how-samsung-rese) ; [Samsung Canada](https://www.Samsung.com/ca/galaxy-ai/) ; [TechCrunch 2024](https://techcrunch.com/2024/01/17/samsungs-latest-galaxy-phones-offer-live-translation-over-phone-calls-texts)

### Inferences
- Même chez les « privés » (Meta, Google Enhanced), le contenu quitte l'appareil vers un serveur du fournisseur, protégé seulement par une attestation matérielle ; ce n'est pas compatible avec la règle Shhgone « le serveur ne voit rien ».
- Les seuls modèles compatibles avec la règle sont les modèles du système (Apple, Gemini Nano) ou un modèle embarqué dans l'application.
- Le contrat de 4096 jetons d'Apple impose un découpage (résumé par morceaux) pour tout rattrapage de groupe long.

### Gaps
- Discord (Clyde supprimé, résumés « Summaries ») : aucune source recueillie.
- Apple Messages (résumés de notifications, réponses suggérées, traduction en direct) : seul le cas des notifications d'actualité est documenté (section 2) ; liste des appareils compatibles Apple Intelligence non obtenue.
- Google Messages / Gboard (réponses intelligentes, aides à l'écriture) : non documentés ici ; la liste officielle des appareils AICore n'a pas pu être lue (page ML Kit introuvable en 404, les listes en cache se contredisent).
- Statut 2026 de l'accord Telegram-xAI : aucune source de 2026 trouvée.

## 2. Quelles fonctions IA les utilisateurs utilisent et apprécient, lesquelles rejettent-ils ?

### Takeaway
L'usage réel des fonctions IA intégrées aux messageries est faible et se concentre sur la réécriture/rédaction ; le rejet est fort quand l'IA est imposée (bouton Meta AI non retirable) ou inexacte (résumés Apple d'actualités).

### Cited Findings
- YouGov (États-Unis, 2026) : 67 % n'ont utilisé aucune fonction IA intégrée à une messagerie le mois précédent ; les usages les plus cités sont réécrire/éditer et rédiger un message (13 % chacun) — [YouGov US](https://yougov.com/en-us/articles/54176-how-americans-communicate-in-2026-the-rise-of-messaging-ai-trends)
- YouGov (Royaume-Uni, mars 2026, 2 312 adultes) : réponses générées 9 % (15 % chez la génération Z, 4 % chez les 60+), traduction 8 % — [YouGov UK](https://yougov.com/en-gb/articles/54490-how-brits-communicate-in-2026-messaging-dominates-while-ai-use-is-emerging)
- Enquête SellCell (antérieure à 2026, de moindre qualité) : 73 % des utilisateurs d'iPhone et 87 % de Samsung jugent les fonctions IA peu ou pas utiles — rapportée par la recherche, source primaire non vérifiée ([YouGov/recherche](https://yougov.com/en-us/articles/54176-how-americans-communicate-in-2026-the-rise-of-messaging-ai-trends) ne la contient pas ; à vérifier avant citation)
- Meta AI dans WhatsApp (avril-mai 2025) : bouton/cercle bleu non retirable, colère des utilisateurs en Europe, au Royaume-Uni et en Australie ; Meta le dit « entièrement optionnel » et ne prévoit pas de le rendre amovible ; un député européen a demandé si cela respecte les règles de l'UE ; plaintes de noyb dans 11 pays sur l'usage des données — [TechRadar](https://www.techradar.com/computing/websites-apps/whatsapp-users-fume-over-new-meta-ai-button-that-you-cant-remove-heres-what-it-does) ; [Euronews](https://www.euronews.com/2025/05/11/metas-new-optional-ai-chatbot-in-apps-like-whatsapp-is-proving-controversial-heres-why) ; [9to5Mac](https://9to5mac.com/2025/04/24/anger-as-meta-ai-chatbot-added-to-whatsapp-raising-privacy-fears/)
- Apple a suspendu en janvier 2025 (iOS 18.3 bêta) les résumés de notifications pour l'actualité/divertissement après des erreurs signalées par la BBC (fausse alerte sur Luigi Mangione, fausse victoire de Luke Littler) ; résumés en italique, avertissement « peut contenir des erreurs », désactivation par appli ; les résumés pour messagerie/réseaux sociaux sont restés — [TechCrunch](https://techcrunch.com/2025/01/16/apple-pauses-ai-notification-summaries-for-news-after-generating-false-alerts) ; [MacRumors](https://www.macrumors.com/2025/01/16/ios-18-3-news-notifications-removed/)
- Snapchat My AI : contentieux (FTC, Utah), voir section 1.

### Inferences
- Fonctions qui semblent porter : réécrire/corriger un message que l'utilisateur écrit lui-même, traduire ; ce sont des actions déclenchées par l'utilisateur sur son propre texte ou un message précis.
- Fonctions à risque de rejet : bouton permanent, chatbot imposé, résumés automatiques non demandés.
- Les chiffres YouGov mesurent l'usage à un instant donné, pas la satisfaction ; ils ne disent pas si les résumés de non-lus précisément sont aimés.

### Gaps
- Aucune donnée d'adoption chiffrée de Meta AI, des résumés WhatsApp ou des réponses suggérées (Google/Apple) n'a été trouvée.
- Le rapport complet Pew 2026 (Americans and AI) n'a pas été lu ; il ne semble pas traiter les messageries.
- Source primaire de l'enquête SellCell non vérifiée.

## 3. Que disent EFF, Signal, ACLU, Trail of Bits et la recherche académique sur IA et chiffrement de bout en bout ?

### Takeaway
Consensus des analystes : le traitement local sur l'appareil est la seule approche compatible avec le chiffrement de bout en bout ; le traitement en TEE dépend de la confiance dans le matériel et de l'attestation, avec des failles déjà trouvées chez Meta ; Signal tient une ligne dure contre les agents.

### Cited Findings
- Article « How To Think About End-To-End Encryption and AI: Training, Processing, Disclosure, and Consent » (arXiv 2412.20231, déc. 2024, v2 mars 2025 ; Mallory Knodel et coauteurs de NYU et Cornell) : l'entraînement de modèles partagés avec du contenu E2EE est jugé incompatible avec l'E2EE ; le traitement peut être compatible seulement sous conditions, dont en premier « privilégier le traitement local à l'appareil quand c'est possible » ; autres axes : divulgation et consentement — [arXiv](https://arxiv.org/abs/2412.20231v2) ; [Tech Policy Press](https://techpolicy.press/can-bots-read-your-encrypted-messages-encryption-privacy-and-the-emerging-ai-dilemma) ; [Matt Green](https://blog.cryptographyengineering.com/2025/01/) (lus via résumés de recherche, texte intégral non ouvert)
- Meredith Whittaker (Signal) : en mars 2025 (SXSW), l'IA agentique intégrée aux messageries compromet la vie privée même pour résumer des messages entrants ; en novembre 2025 « menace existentielle » ; à Davos (janvier 2026) : « notre chiffrement ne compte plus si il suffit de détourner cette fenêtre de contexte » ; Signal a bloqué les captures d'écran pour limiter la capture par des agents — [TechCrunch](https://techcrunch.com/2025/03/07/signal-president-meredith-whittaker-calls-out-agentic-ai-as-having-profound-security-and-privacy-issues) ; [Fortune](https://fortune.com/2025/11/27/ai-agents-are-an-existential-threat-to-secure-messaging-signals-president-whittaker-says) ; [Bloomberg](https://www.bloomberg.com/news/articles/2026-01-20/ai-agents-perilous-for-secure-apps-such-as-signal-whittaker) ; [Inc.](https://www.inc.com/aaron-mok/signal-blocks-screenshots-ai-agents-privacy/91440348)
- ACLU : la confiance en l'attestation TEE repose sur les signatures des fabricants de matériel ; des extractions de clés SGX ont déjà eu lieu — [ACLU](https://www.aclu.org/news/privacy-technology/secure-messaging-and-ai-dont-mix)
- Trail of Bits (audit d'août 2025, publié avril 2026) sur le Private Processing/Private Inference de WhatsApp : 28 problèmes dont 8 de gravité haute (attestation sans garantie de fraîcheur, non liée aux machines Meta, versions TCB AMD non vérifiées, attestation GPU NVIDIA non vérifiée, images non reproductibles) ; la fraîcheur a été corrigée en liant l'attestation au nonce TLS — [Trail of Bits](https://blog.trailofbits.com/2026/04/07/what-we-learned-about-tee-security-from-auditing-whatsapps-private-inference/)
- Meta s'est engagée à publier des composants et à étendre son programme de primes — [Meta Engineering](https://engineering.fb.com/2025/04/29/security/whatsapp-private-processing/)

### Inferences
- Pour Shhgone, le positionnement « aucun contenu ne quitte l'appareil » est cohérent avec la recommandation académique n° 1 et avec la ligne Signal ; il est aussi un argument de différenciation face à WhatsApp.
- Un mode cloud/TEE, même « optionnel », contredirait la règle du projet et ajouterait la surface d'attaque documentée par Trail of Bits : à écarter.

### Gaps
- Position précise de l'EFF : non trouvée dans cette recherche (aucune page EFF obtenue).
- Texte intégral de l'article arXiv non lu (arxiv.org inaccessible) ; les recommandations exactes (divulgation, consentement) sont à lire avant citation formelle.

## 4. Faisabilité d'une IA 100 % locale : API système, couverture, tâches, coût batterie/taille

### Takeaway
Les API système (Apple Foundation Models, ML Kit GenAI / Gemini Nano) permettent du résumé, de la réécriture et de la détection d'arnaque sans réseau, mais sur un parc d'appareils limité, avec un contexte court et des débits modestes ; le coût batterie est réel mais peu chiffré en sources publiques.

### Cited Findings
- Apple : modèle ~3 Md de paramètres, contexte 4096 jetons, pas de verrouillage de version du modèle ; un jeton ≈ 3-4 caractères en alphabet latin, ≈ 1 caractère en chinois/japonais/coréen — [Apple Developer](https://developer.apple.com/documentation/foundationmodels/managing-the-context-window.md) ; [forum Apple](https://developer.apple.com/forums/thread/833642)
- Android : Gemini Nano 3 mesuré à environ 9,6 jetons/s en moyenne (test Android Authority), proche de la vitesse de lecture ; Google signale que la génération sur appareil peut ralentir et vider la batterie, d'où une méthode de prédiction multi-jetons — [Android Authority](https://www.androidauthority.com/p-3655763/) ; [Google Research](https://research.google/blog/accelerating-gemini-nano-models-on-pixel-with-frozen-multi-token-prediction/)
- Étude académique (arXiv 2410.03613) : environ 8 mAh par tour d'inférence sur une tablette haut de gamme, ~20 mAh pour une autre configuration CPU (64 jetons en entrée, 128 en sortie) ; sur CPU Armv8-A anciens, 2 à 4 jetons/s — [arXiv](https://arxiv.org/html/2410.03613v5) (chiffres de configurations différentes, non comparables entre eux)
- Détection d'arnaques de Google Messages : traitement local, Gemini Nano sur les appareils récents, modèles plus petits sur Pixel 6+ — [Google Blog](https://blog.google/security/new-ai-powered-scam-detection-features/)
- Traduction Samsung décrite comme locale avec packs de langue — [Samsung Newsroom](https://news.samsung.com/global/interview-fast-lightweight-and-on-device-ai-how-samsung-rese)

### Inferences (tâches, avec niveau de confiance faible à moyen faute de benchmarks directs)
- Bien adapté en local : réécriture/correction du texte que l'on écrit ; traduction (déjà décidée en offre payante) ; résumé court d'un petit nombre de messages non lus (tient dans ~4096 jetons ; au-delà, découpage et risque de perte) ; détection d'arnaque/hameçonnage par règles + petit classifieur (peu coûteux, pas besoin d'un LLM).
- Mal adapté : rattrapage d'un grand groupe sur plusieurs jours (contexte et temps de calcul) ; assistant conversationnel généraliste ; réponses suggérées de qualité (peu d'usage selon YouGov).
- Une application multi-plateforme ne peut pas supposer la présence d'un modèle système : couverture inégale ; embarquer son propre modèle (Llama/Phi/Qwen petits via llama.cpp ou MLC) coûte plusieurs centaines de Mo à quelques Go de stockage et contredit la règle de simplicité/de rapidité du projet ; non mesuré ici.
- Compatibilité avec le futur moteur Rust/Flutter : les API Apple et ML Kit sont des API natives par plateforme, donc incompatibles avec « un seul moteur commun » ; à isoler derrière une interface optionnelle, sans conséquence sur le format de message.

### Gaps
- Liste des appareils compatibles Apple Intelligence et AICore : non obtenue de source fiable.
- Aucun benchmark trouvé pour le modèle Apple sur iPhone, ni de consommation batterie par jeton pour Gemini Nano.
- Petits modèles ouverts (Qwen, Phi, Llama 3.2 1B/3B) via llama.cpp/MLC sur téléphone : aucune source recueillie (taille, vitesse, batterie).
- Qualité de la détection d'arnaque locale sans modèle système : non étudiée.

## 5. Risques : injection de prompt, résumés faux, droit (AI Act européen), perception

### Takeaway
Tout texte reçu est une entrée non fiable pour un modèle : l'injection de prompt indirecte est démontrée sur des notifications de messageries et n'a pas de correctif fiable ; les résumés peuvent être faux ; l'article 50 de l'AI Act impose la transparence pour les systèmes qui interagissent avec les personnes.

### Cited Findings
- SafeBreach Labs (« Gemini's Secret Affair ») : des instructions cachées dans des notifications WhatsApp, Slack, SMS, Signal, Instagram, Messenger étaient suivies par l'assistant vocal Gemini sur Android (messages falsifiés, mémoire empoisonnée, objets connectés, appels Zoom) ; Google a corrigé côté serveur par des classifieurs ; aucune exploitation réelle constatée ; dates divergentes selon les sources (novembre 2025 pour la confirmation du correctif, juin 2026 pour la publication) ; désactivable via le réglage « lire, répondre et contrôler les notifications » — [SecurityWeek](https://www.securityweek.com/gemini-voice-assistant-hijacked-via-messaging-notifications/) ; [The Hacker News](https://thehackernews.com/2026/06/whatsapp-slack-notifications-could.html?m=0) ; [TechRadar](https://www.techradar.com/pro/security/hackers-could-use-poisoned-whatsapp-and-slack-notifications-to-take-over-your-google-gemini-and-make-it-work-on-their-behalf)
- Kaspersky : large consensus des chercheurs, l'injection de prompt n'a pas de solution fiable — [Kaspersky](https://kaspersky.com/blog/gemini-assistant-attacks/56134)
- Résumés faux : cas Apple de janvier 2025 (section 2).
- AI Act, article 50 : les lignes directrices de la Commission (publiées le 20 juillet 2026, applicables au 2 août 2026, non contraignantes) exigent que les utilisateurs sachent qu'ils interagissent avec une IA, avec une information précise au point d'interaction (une mention générique ne suffit pas ; l'exception « évident » est lue strictement) ; marquage lisible par machine des contenus synthétiques ; un accord provisoire « Omnibus » de mai 2026 laisserait aux systèmes déjà sur le marché jusqu'au 2 décembre 2026 (statut final à vérifier) — [DLA Piper](https://www.dlapiper.com/en/insights/publications/2026/08/the-eus-new-guidelines-on-ai-transparency) ; [artificialintelligenceact.eu](https://artificialintelligenceact.eu/it/transparency-rules-article-50/)
- Perception : le bouton Meta AI non retirable et les plaintes noyb (section 2) montrent que « l'IA lit mes messages » est un sujet de confiance, même quand Meta affirme ne rien voir.

### Inferences
- Un modèle local qui ne peut agir que sur du texte affiché (résumer, traduire), sans outils, sans mémoire, sans envoi de message, limite l'injection de prompt à un résultat faux, sans exfiltration ; les agents avec outils sont à exclure.
- Tout résumé/traduction doit être étiqueté « généré par IA, peut contenir des erreurs », avec accès au message d'origine, ce qui sert aussi la transparence de l'article 50 (à faire valider juridiquement : l'application des règles à une fonction locale d'un éditeur n'a pas été vérifiée ici).
- Perception : la fonction doit être off par défaut, sans bouton permanent, déclenchée message par message, avec une mention claire que rien ne quitte l'appareil.

### Gaps
- Texte officiel de l'article 50 et statut final de l'Omnibus non lus.
- Aucune source sur les résultats de sécurité de petits modèles locaux contre l'injection de prompt.

## 6. Recommandation : 2 à 4 fonctions IA à retenir, gratuites ou payantes, et celles à éviter

### Takeaway
Proposer au plus trois fonctions locales, déclenchées à la demande, sans compte ni réseau : traduction (déjà décidée, payante), réécriture/correction du brouillon, et résumé court des non-lus avec un garde-fou ; y ajouter, sans LLM, des alertes d'hameçonnage par règles. Éviter tout assistant conversationnel, agent ou traitement cloud.

### Cited Findings
- Aucune nouvelle donnée : cette section synthétise les sections 1 à 5 ; les usages les plus cités par YouGov sont réécrire et rédiger (13 %), puis réponses (9 %) et traduction (8 %, UK) — [YouGov US](https://yougov.com/en-us/articles/54176-how-americans-communicate-in-2026-the-rise-of-messaging-ai-trends) ; [YouGov UK](https://yougov.com/en-gb/articles/54490-how-brits-communicate-in-2026-messaging-dominates-while-ai-use-is-emerging)

### Inferences (proposition, à valider par le propriétaire)
1. Traduction locale (payante, déjà décidée) : forte demande, tâche bien bornée, exploitable par les futures apps.
2. Réécriture/correction du brouillon (candidate à la gratuité si elle s'appuie sur l'API système, sinon payante) : usage principal observé, texte écrit par l'utilisateur donc risque d'injection faible.
3. Résumé de non-lus court, à la demande et sur un nombre limité de messages (payant, ou absent si l'appareil n'a pas de modèle système) : valeur réelle mais risque d'erreur ; avec l'étiquette IA et lien vers les messages d'origine.
4. Alerte d'hameçonnage/arnaque par règles (liens, IBAN, urgence), sans LLM : peu coûteuse, aucune dépendance à un modèle, cohérente avec le gain de confiance ; à tester avant de promettre une efficacité.
- À éviter : chatbot ou bouton IA permanent, agent avec outils ou mémoire, réponses suggérées automatiques (peu d'usage, risque de perception), tout traitement cloud/TEE (contraire à la règle du projet, failles d'attestation documentées), toute dépendance à une IA tierce, résumé automatique des notifications, vocal-vers-texte (déjà abandonné).
- Contraintes à noter dans la spécification : modèle système uniquement dans un premier temps (sinon taille et rapidité à budgéter par la CI) ; aucune télémétrie, donc mesurer l'usage et la qualité seulement par tests internes ; fonction masquée si l'appareil n'a pas de modèle.

### Gaps
- Coût de développement et couverture réelle du parc d'appareils : à mesurer avant décision.
- Disponibilité réelle de Foundation Models / AICore dans un moteur Rust + Flutter : non vérifiée.
