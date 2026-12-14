# Modification de voix (appels, vocaux) et prix/paiement d'une offre « Plus »

Recherche du 14 décembre 2026. Limites : dans cette session, plusieurs domaines étaient bloqués par le réseau
(arxiv.org, apple.com/newsroom, support.google.com, android-developers.googleblog.com, telegram.org). Les chiffres
qui en dépendent viennent donc des extraits des moteurs de recherche ou de la presse, et pas d'une lecture
complète de la source primaire. Seule developer.apple.com (App Review Guidelines) a pu être lue en entier.

## A1. Qui propose déjà un changeur de voix, et comment c'est fait

### Takeaway
Aucune grande messagerie chiffrée ne propose de changeur de voix intégré. Discord aurait un « Voice Filter »
intégré depuis 2025, sans confirmation officielle trouvée, et Snapchat a des filtres vocaux pour les Snaps. Le reste
passe par des outils tiers (Voicemod, Clownfish, Voice.ai). En temps réel sur téléphone, la conversion neuronale est
faisable avec environ 70 ms de latence (StreamVC sur Pixel 7). RVC en tant que tel n'est pas conçu pour le flux
à faible latence.

### Cited Findings
- Discord : selon un blog d'éditeur de changeur de voix, un changeur intégré « Voice Filter » aurait été lancé en avril 2025, avec 15 effets, utilisable en appel vocal ou vidéo. Aucune annonce officielle trouvée, donc à confirmer. — [EaseUS, Discord Voice Filters](https://multimedia.easeus.com/voice-changer-tips/discord-voice-filters.html)
- Snapchat : les sources se contredisent. Certaines pages d'éditeurs disent que le changeur de voix marche en appel, d'autres qu'il ne marche pas en appel et ne sert qu'aux Snaps et vidéos. — [AirDroid](https://www.airdroid.com/remote-support/snapchat-voice-changer-during-call/) ; [EaseUS Snapchat](https://voicechanger.easeus.com/voice-changer-tips/snapchat-voice-changer.html)
- Telegram et WhatsApp : aucune fonction intégrée trouvée. Seuls des outils tiers sont proposés pour leurs appels et vocaux. — [Voice.ai pour Telegram](https://voice.ai/apps/telegram) ; [CapCut, WhatsApp](https://www.capcut.com/resource/voice-changer-for-whatsapp)
- Outils tiers cités partout : Voicemod (compatible WhatsApp, Discord, Snapchat) et Clownfish (gratuit, Windows seulement). — [EaseUS, chat apps](https://voicechanger.easeus.com/chat-apps/)
- Demande d'utilisateurs Discord pour un changeur intégré (forum officiel). — [Discord support community](https://support.discord.com/hc/ru/community/posts/360052764753-Feature-Request-Built-In-Voice-Changer)
- StreamVC (Google) : conversion de voix en continu, 70,8 ms de latence d'inférence par rapport au signal d'entrée sur un Pixel 7. Le détail donne environ 10 ms d'inférence plus 60 ms d'anticipation (3 trames). Le système reprend le conditionnement de hauteur de RVC (f0 remise à l'échelle, conditionnement harmonique plus bruit de type NSF). — [StreamVC, arXiv 2401.03078](https://arxiv.org/html/2401.03078v1) ; [poster StreamVC](https://google-research.github.io/seanet/stream_vc/poster/streamvc_poster.pdf)
- LLVC : moins de 20 ms de latence à 16 kHz, environ 2,8 fois plus rapide que le temps réel sur un processeur grand public (mesure sur ordinateur, pas sur téléphone). Selon l'article, les architectures citées, RVC comprise, ne sont pas entraînées pour du flux à faible latence. — [LLVC, arXiv 2311.00873](https://arxiv.org/pdf/2311.00873v1.pdf)
- Il existe un client RVC temps réel, mais pour Windows avec un GPU NVIDIA, et sans chiffre de latence. — [RVC Realtime GUI](https://huggingface.co/niel-blue/RVC-Realtime-GUI)
- Anonymisation de la parole en flux de bout en bout à faible latence : il existe des travaux de recherche (arXiv 2406.09277). Leurs chiffres n'ont pas pu être lus. — [arXiv 2406.09277](https://arxiv.org/pdf/2406.09277)

### Inferences
- Il y a un vrai créneau, puisque personne parmi Signal, WhatsApp, Telegram et Threema ne l'intègre. En revanche, le premier argument du marché est le divertissement (Discord, Snapchat), pas l'anonymat.
- Sur le web, le traitement doit se faire dans un AudioWorklet, avant le chiffrement (DTLS-SRTP pour les appels, chiffrement du vocal avant l'envoi). Le serveur ne reçoit donc jamais la voix d'origine, ce qui est cohérent avec la règle « le serveur ne voit rien ».
- Moteur commun Rust : un traitement du signal (hauteur plus formants, par exemple PSOLA ou un vocodeur de phase, ou un vocodeur de type WORLD) peut se compiler en wasm et en natif, avec les mêmes résultats prouvés par des vecteurs de test. C'est plus difficile pour un modèle neuronal (ONNX, poids de plusieurs Mo, différences numériques entre WebGPU, wasm et NPU des téléphones).
- Point à signaler : les poids d'un modèle neuronal doivent être servis par notre propre serveur (aucune ressource tierce) et épinglés par empreinte. Cela pose aussi une question de licence : les modèles RVC communautaires sont souvent entraînés sur des voix de personnes réelles, avec un risque légal et un risque d'imitation.
- Pour les vocaux enregistrés (pas en temps réel), on peut appliquer un traitement plus lourd hors ligne avant l'envoi, ce qui est plus simple et de meilleure qualité qu'en appel.

### Gaps
- Je n'ai pas trouvé de mesure de RVC en temps réel sur un téléphone (latence, CPU, batterie).
- Je n'ai pas trouvé de chiffre de CPU pour un changement de hauteur et de formants en AudioWorklet. On s'attend à ce que ce soit négligeable, mais ce n'est pas sourcé.
- Pas de confirmation officielle de Discord pour Voice Filter. Rien non plus sur Telegram Premium (telegram.org était inaccessible).
- Les outils propres aux journalistes et aux lanceurs d'alerte (par exemple SecureDrop, ou les plateformes d'alerte qui déforment la voix) n'ont pas été couverts, faute d'appels restants.

## A2. Quelle protection de l'anonymat ? (désanonymisation, VoicePrivacy)

### Takeaway
Un simple changement de hauteur ne protège pas contre un attaquant qui connaît la méthode : il est en grande
partie réversible, et la vérification automatique du locuteur peut même servir à le défaire. Même les systèmes
neuronaux du VoicePrivacy Challenge 2024 ne tiennent que rarement face à un attaquant « semi-informé ». Sur
36 systèmes, seuls 6 dépassaient 40 % d'EER. Les meilleurs attaquants de 2025 ont encore fait baisser l'EER de
25 à 44 %. On ne peut honnêtement promettre que du « déguisement », pas de l'« anonymat ».

### Cited Findings
- VoicePrivacy 2024 : la mesure de confidentialité est l'EER (taux d'égale erreur d'un système de vérification du locuteur, 50 % = hasard). Il y a trois modèles d'attaquant : ignorant, informé paresseux (« lazy-informed ») et semi-informé (il entraîne son système sur des données anonymisées par la même méthode). Les mesures d'utilité sont le WER (reconnaissance de la parole) et l'UAR (émotion). — [VoicePrivacy 2024, plan d'évaluation, arXiv 2404.02677](https://arxiv.org/html/2404.02677v1)
- Systèmes de base 2024 : B1 (conversion neuronale par x-vector et vocodeur neuronal) et B2 (traitement du signal par coefficients de McAdams, c'est-à-dire une déformation des formants). B1 obtient un meilleur EER moyen et un meilleur WER que B2. B2 conserve mieux l'émotion. — [arXiv 2404.02677](https://ar5iv.labs.arxiv.org/html/2404.02677)
- 36 systèmes ont été soumis en 2024 et seuls 6 ont atteint un EER supérieur à 40 % (attaquant semi-informé). — [arXiv 2410.07428](https://arxiv.org/html/2410.07428v2), cité via l'extrait de recherche
- First VoicePrivacy Attacker Challenge (ICASSP 2025) : il ciblait 7 systèmes de 2024 (B3, B4, B5 et 4 systèmes de participants). Il y a eu 41 équipes inscrites et 11 équipes classées (55 soumissions). Les meilleurs attaquants réduisent l'EER de 25 à 44 % par rapport à l'attaquant de référence. — [arXiv 2504.14183](https://arxiv.org/html/2504.14183v1)
- Les attaquants exploitent aussi la prosodie, la hauteur et la durée des sons (soumission « PPX-Anon »), ainsi que l'accent. — [ISI, PPX-Anon](https://www.isi.edu/results/publications/36075/ppx-anon-prosody-pitch-and-x-vectors-for-de-anonymization-our-submission-to-the-voice-attacker-challenge-2024/) ; [durées contextuelles, arXiv 2507.15214](https://arxiv.org/pdf/2507.15214) ; [fuite par l'accent, arXiv 2603.26843](https://arxiv.org/pdf/2603.26843)
- Déguisement automatique de la voix (changement de hauteur) : la vérification automatique du locuteur n'en est pas seulement la victime. Elle peut aussi servir d'outil pour défaire certains déguisements simples. — [arXiv 2009.06863](https://www.arxiv.org/pdf/2009.06863)
- Changement de hauteur par modification de l'échelle de temps (SOLA, vocodeur de phase) : à lui seul, il est jugé insuffisant pour la protection de la voix (Patino et al., cité). — [JAIST, Speaker Anonymization by Pitch Shifting](https://jaist.ac.jp/~okada-s/paper/Speaker%20Anonymization%20by%20Pitch%20Shifting%20Based%20on%20Time-Scale%20Modification)
- Réversibilité : un système de VoicePrivacy fondé sur une rotation des x-vectors a pu être inversé, avec jusqu'à 62 % des identités retrouvées. — [On the invertibility of a voice privacy system, arXiv 2110.05431](https://ar5iv.labs.arxiv.org/html/2110.05431)
- Une perturbation du débit de parole par un facteur constant gêne les attaquants ignorants ou paresseux, mais n'a pas été évaluée contre l'attaquant semi-informé, qui est désormais la norme. — [Tomashenko et al., Interspeech 2025](https://www.isca-archive.org/interspeech_2025/tomashenko25_interspeech.pdf)
- La recherche continue sur des garanties « prouvables » (confidentialité différentielle sur les représentations), signe que les méthodes actuelles n'en offrent pas. — [DP-VOXLET, arXiv 2608.30969](https://arxiv.org/pdf/2608.30969)

### Inferences
- Un déplacement fixe de hauteur (par exemple +4 demi-tons) s'inverse trivialement si le réglage est connu ou deviné : on applique −4 demi-tons, et la vérification du locuteur retrouve la personne. Il faut au minimum déplacer les formants et la hauteur ensemble, de façon aléatoire à chaque appel ou à chaque vocal. Cela reste du déguisement.
- Même une conversion neuronale vers une voix cible ne masque ni les mots, ni le style, ni l'accent, ni le rythme, ni les bruits de fond. Contre un proche ou un enquêteur qui dispose d'enregistrements de référence, la protection est faible.
- Point de sécurité à signaler : un réglage de voix constant devient lui-même un identifiant, puisque tous les vocaux d'une personne sonnent pareil et se relient entre eux. Des paramètres aléatoires par message limitent cela, au prix d'une voix moins constante.
- Formulation honnête proposée :
  - nom de la fonction : « Changer ma voix » ou « Déguiser ma voix », jamais « voix anonyme » ;
  - petit « i » : « Rend votre voix moins reconnaissable pour une oreille humaine. Ne protège pas contre une analyse informatique de la voix, ni contre ce que vous dites (mots, accent, bruits de fond). » ;
  - ne jamais écrire « anonyme », « irréversible », « intraçable » ni « 100 % ».
- Choix d'architecture sûr : la transformation se fait sur l'appareil, avant le chiffrement. La voix d'origine n'est jamais envoyée, même chiffrée, et le serveur ne reçoit aucun réglage.
- En France, se faire passer pour quelqu'un d'autre est encadré (usurpation d'identité, article 226-4-1 du Code pénal). Proposer des voix génériques plutôt que des imitations de personnes réelles évite ce risque. Ce point n'a pas été revérifié dans cette session.

### Gaps
- Les tableaux précis d'EER et de WER par système de 2024 n'ont pas pu être lus (arxiv.org bloqué). La synthèse complète se trouve dans arXiv 2601.11846 (Tomashenko et al., vue d'ensemble 2026).
- Je n'ai pas trouvé d'étude dédiée à un changeur de hauteur et de formants grand public de type Voicemod face à un attaquant semi-informé.

## B1. Prix des offres comparables et taux de conversion

### Takeaway
Les offres comparables se situent entre 3 et 5,50 € par mois et entre 30 et 46 € par an. Telegram Premium coûte
environ 5,49 €/mois ou 39,99 €/an (prix 2022 en Allemagne), Snapchat+ environ 3,99 à 4,59 €/mois et Discord
Nitro Basic 2,99 €/mois ou 29,99 €/an. Une offre Plus à 4,99 €/mois ou 39 à 49 €/an est donc dans la norme haute.
En freemium, la conversion médiane est d'environ 2 % des téléchargements à J35.

### Cited Findings
- Telegram Premium : 5,49 €/mois ou 39,99 €/an en Allemagne au lancement (2022). L'abonnement par le bot de Telegram est moins cher, car il ne subit pas les frais d'Apple et de Google. — [GIGA](https://www.giga.de/news/telegram-bestaetigt-abo-modell-wie-teuer-wird-die-whatsapp-alternative/) ; [Telegram Premium FAQ](https://telegram.org/faq_premium), via l'extrait de recherche ; lancé à 4,99 $/mois : [GSMArena](https://www.gsmarena.com/newscomm-54732.php)
- Snapchat+ : lancé à 3,99 $/mois en 2022. Une fuite de 2022 donnait 4,59 €/mois ou 45,99 €/an, et un guide non daté donne 3,99 €/mois en Europe. — [TechCrunch](https://techcrunch.com/2022/06/29/snapchat-officially-introduces-its-paid-subscription-at-3-99-per-month) ; [Android Central](https://www.androidcentral.com/apps-software/snapchat-plus-internal-testing) ; [getsby](https://getsby.com/en/creator-platform/how-to-subscribe-to-snapchat-plus)
- Discord Nitro Basic : 2,99 €/mois ou 29,99 €/an, selon un comparatif tiers. Les prix localisés ne concernent que certains pays. — [Pumble](https://pumble.com/discord-pricing) ; [Discord, prix localisés](https://support.discord.com/hc/en-us/articles/4407269525911)
- Threema : achat unique d'environ 6 (« selon le magasin et le pays »), sans abonnement. La licence ne passe pas d'une plateforme à l'autre. — [Threema, prix](https://www.threema.com/en/pricing) ; [Threema FAQ coût](https://threema.com/en/faq/cost) ; [heise](https://www.heise.de/tipps-tricks/Threema-Kosten-im-Ueberblick-5049542.html)
- Proton Mail Plus : 4,99 €/mois ou 3,99 €/mois en paiement annuel, selon des sources tierces dont les chiffres ne concordent pas tout à fait. — [tech-insider](https://tech-insider.org/secure-email-providers-proton-tuta-mailfence-posteo-fastmail-2026/)
- Tuta Revolutionary : 3,60 €/mois ou 3 €/mois en paiement annuel. — [Tuta, prix](https://tuta.com/pricing) ; [blog Tuta](https://tuta.com/blog/tuta-vs-startmail)
- RevenueCat, State of Subscription Apps 2026 (plus de 115 000 apps) : en freemium, 2,1 % des téléchargements deviennent payants à J35 (médiane), contre environ 10,7 % pour les apps à paywall strict. La rétention à un an est de 28 % en freemium contre 27 %. Le revenu par installation à J60 est de 0,38 $ en freemium contre 3,09 $. Les apps freemium continuent de convertir après la 6e semaine. — [RevenueCat SOSA 2026](https://www.revenuecat.com/state-of-subscription-apps-2026/) ; [synthèse SaaStr](https://saastr.com/the-top-10-learnings-from-revenuecats-state-of-subscription-apps-how-115000-mobile-apps-deliver-16b-in-revenue-whats-working-whats-quietly-killing-growth)

### Inferences
- Prix proposé : 4,99 €/mois et 39,99 €/an (2 mois offerts environ). C'est aligné sur Telegram et sous le plafond de 50 €. 49 €/an se justifierait mal face à Telegram à 39,99 €.
- Pour un produit de confort qui ne débloque aucune sécurité, compter sur environ 1 à 3 % des utilisateurs actifs. Les données RevenueCat sont des médianes toutes catégories confondues, sans chiffre propre aux messageries.
- Point à signaler : le modèle actuel (achat unique en crypto, sans abonnement, décisions D42-44 et D42-54) contredit l'idée d'un « abonnement ». Il faut trancher : soit un pass à durée fixe payé une fois (30 jours ou 1 an, sans renouvellement automatique), qui reste cohérent avec l'existant, soit un vrai abonnement qui se renouvelle.

### Gaps
- Prix 2026 de Telegram Premium en euros non confirmé (telegram.org inaccessible). Signal n'a pas d'offre payante (dons seulement), ce qui n'a pas été revérifié ici. WhatsApp n'a pas d'abonnement grand public, ce qui n'a pas été revérifié non plus.
- Aucun taux de conversion propre aux messageries n'a été trouvé.

## B2. Règles de paiement Apple, Google et UE (DMA), anonymat des acheteurs, crypto

### Takeaway
Dans une app iOS, débloquer des fonctions numériques impose l'achat intégré d'Apple (règle 3.1.1). Payer en
crypto à l'intérieur de l'app est explicitement interdit. Dans l'UE, depuis le 1er octobre 2026, Apple accepte aussi
un prestataire de paiement tiers (commission de 20 %, ou 10 % pour les petites entreprises) ou un lien vers
l'extérieur (15 %, ou 10 %), à côté de l'achat intégré (26 %, ou 15 %). Google a revu ses frais le 30 juin 2026.
L'achat intégré peut rester anonyme pour nous : Apple et Google connaissent l'acheteur, mais nous ne recevons
qu'une transaction. En échangeant ensuite la preuve d'achat contre des jetons aveugles, on coupe le lien entre
l'achat et l'usage.

### Cited Findings
- App Review Guideline 3.1.1, texte officiel : « If you want to unlock features or functionality within your app, (…subscriptions…) you must use in-app purchase. Apps may not use their own mechanisms to unlock content or functionality, such as license keys, augmented reality markers, QR codes, cryptocurrencies and cryptocurrency wallets, etc. » — [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- 3.1.1(a) : des droits « StoreKit External Purchase Link » permettent, dans certains pays et sur certaines plateformes, un lien vers un autre moyen d'achat. Ailleurs (sauf aux États-Unis), aucun bouton ni lien ne doit mener vers un achat hors achat intégré. Aux États-Unis, les liens et boutons sont libres. — [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- 3.1.5 Cryptomonnaies : cette règle ne traite que des portefeuilles, du minage, des plateformes d'échange (avec licence) et des ICO. Elle ne fait pas de la crypto un moyen de paiement admis pour débloquer des fonctions. — [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- Apple dans l'UE, conditions annoncées le 18 août 2026 et en vigueur au 1er octobre 2026 :
  - achat intégré : 26 % (15 % pour le Small Business Program, ainsi que pour les abonnements après la première année) ;
  - prestataire de paiement tiers dans l'app : 20 % (10 % pour les petits) ;
  - lien vers l'extérieur : 15 % (10 % pour les petits), sur les ventes faites dans les 7 jours qui suivent le clic ;
  - apps distribuées hors App Store (autre boutique ou web) : seulement la « Core Technology Commission » de 5 %, qui remplace l'ancien Core Technology Fee de 0,50 € par installation ;
  - suppression de l'Initial Acquisition Fee et du Store Services Fee ;
  - l'achat intégré peut désormais coexister avec un paiement tiers ;
  - le choix des moyens de paiement est bloqué 12 mois ;
  - la Commission européenne salue ces conditions et en surveille l'application, tandis qu'Article 19 les critique.
  — [The Next Web](https://thenextweb.com/news/apple-eu-app-store-fees-dma-core-technology-commission) ; [Nasdaq](https://www.nasdaq.com/articles/apple-cut-its-standard-eu-app-store-commission-30-26) ; [9to5Mac](https://9to5mac.com/2026/08/20/apples-long-running-app-store-battle-with-the-eu-appears-to-finally-be-over/) ; [eWeek](https://www.eweek.com/news/apple-app-store-fees-emea-eu/) ; [Article 19, lettre ouverte](https://www.article19.org/wp-content/uploads/2026/09/Open-letter-Apples-new-EU-business-terms-FINAL.pdf) ; communiqué Apple (non lu, domaine bloqué) : [Apple Newsroom](https://www.apple.com/uk/newsroom/2026/08/apple-announces-changes-for-apps-in-the-european-union/)
- Avant cette date (règles de juin 2025, désormais remplacées), on avait un Core Technology Fee de 0,50 € par installation, des frais d'acquisition initiale de 2 % et un Store Services Fee. — [RevenueCat, juin 2025](https://revenuecat.com/blog/growth/apple-eu-dma-update-june-2025) ; [MacRumors](https://www.macrumors.com/2025/06/26/app-store-eu-rule-change-dma)
- Google Play, à partir du 30 juin 2026 (EEE, Royaume-Uni et États-Unis d'abord) :
  - les frais de service sont séparés des frais de facturation ;
  - les frais de service commencent à 10 % sur le premier million de dollars de revenus annuels ;
  - les frais de facturation sont de 5 % quand on utilise Google Play Billing ;
  - avec une facturation alternative ou un lien web externe, les frais de facturation ne s'appliquent pas.
  — [Android Developers Blog, juin 2026](https://android-developers.googleblog.com/2026/06/play-expanded-billing.html) (extrait de recherche, page non lue) ; [Play Console, aide](https://support.google.com/googleplay/android-developer/answer/17161464)
- Programme « external offers » de Google dans l'EEE : des frais d'acquisition initiale sur deux ans (5 % pour les abonnements renouvelés automatiquement, 10 % pour le reste) et des frais de service continus (7 % pour les abonnements, 17 % pour le reste). Les dates de ces chiffres ne sont pas claires et ils sont peut-être antérieurs à juin 2026. — [Google Play, external offers EEE](https://support.google.com/googleplay/android-developer/answer/14372887) ; [TechCrunch, mars 2024](https://techcrunch.com/2024/03/06/google-announces-the-new-fees-that-come-with-its-play-stores-dma-compliance-plan/)
- Achat intégré Apple et identité : le développeur peut fournir son propre UUID (`appAccountToken`), qu'Apple renvoie dans la transaction. Les données de reçu ne contiennent pas d'information sur l'utilisateur, selon un fil du forum développeurs. Ce jeton n'est pas conservé lors d'une migration d'e-mail d'Apple ID. — [Apple, appAccountToken](https://developer.apple.com/documentation/appstoreserverapi/appaccounttoken) ; [Apple, données des reçus](https://developer.apple.com/documentation/appstorereceipts/app-store-receipt-data-types) ; [forum Apple 792248](https://developer.apple.com/forums/thread/792248)

### Inferences
- **Crypto seule dans les apps : non conforme sur iOS.** Payer en crypto dans l'app, ou afficher un bouton vers OxaPay, est interdit hors des droits « External Purchase Link » (UE ou États-Unis) ou d'un prestataire tiers déclaré. Il n'est pas certain qu'OxaPay soit accepté comme prestataire par Apple (qui en exige un « autorisé ») : c'est à vérifier.
- **Piste qui reste compatible :** la règle 3.1.3(b) « Multiplatform Services » permet à une app d'ouvrir ce qui a été acheté ailleurs (sur le site), à condition que ces mêmes éléments soient aussi en vente par achat intégré. Concrètement, un pass Plus acheté en crypto sur le site peut être utilisé dans l'app iOS, mais seulement si l'app propose aussi l'achat intégré et ne renvoie pas vers le site (sauf dans l'UE avec le droit de lien, ou aux États-Unis). Je cite ce point de mémoire : le texte de 3.1.3(b) n'a pas été cité par l'outil de lecture et doit être revérifié.
- **Android :** Google Play Billing est en principe obligatoire pour les biens numériques. Dans l'EEE, on peut utiliser une facturation alternative ou des « external offers » (avec frais). La distribution hors Play (APK, F-Droid ou autres boutiques permises par le DMA) avec paiement crypto échappe à ces règles.
- **Anonymat avec l'achat intégré, design proposé :**
  1. L'app achète par StoreKit ou Play Billing. Elle ne transmet ni `appAccountToken` ni identifiant de compte (ou un UUID jetable).
  2. Le serveur vérifie la transaction signée (JWS d'Apple ou API Google). Il ne garde que l'identifiant de transaction, haché, pour bloquer les rejeux.
  3. En échange, il signe des jetons aveugles (Privacy Pass ou RSA aveugle, déjà prévus au §7 de la conception paiement du 19 novembre). Le serveur ne peut alors plus relier l'usage à l'achat.
  Apple et Google gardent l'identité de l'acheteur, ce qu'il faut dire honnêtement (« l'achat est connu d'Apple ou de Google, pas de nous »).
- **Renouvellements :** avec un abonnement renouvelé automatiquement, les notifications serveur (App Store Server Notifications, RTDN de Google) relient les renouvellements à un même `originalTransactionId`. Il faut donc ré-émettre des jetons à chaque période sans relier les périodes à un appareil ou à un compte côté serveur. Un pass sans renouvellement (achat unique de 30 jours ou d'un an, géré comme un « non-renewing subscription » ou un achat consommable) simplifie l'anonymat et reste cohérent avec la décision « sans abonnement ».
- **Arithmétique des prix :** à 39,99 €/an dans l'UE par achat intégré avec le Small Business Program (15 %), il reste environ 34 € hors TVA, à calculer sur le prix hors taxes. Si les tarifs sont publiés au même prix TTC partout, le paiement crypto sur le site (frais OxaPay seulement) rapporte davantage. Une remise en crypto est permise sur le site, mais ne peut pas être annoncée dans l'app iOS hors droits de lien.
- **Points à signaler pour le projet :**
  - risque de rejet sur iOS et Play si l'app débloque Plus uniquement en crypto (gravité haute pour la sortie des apps) ;
  - les ventes par achat intégré relèvent de la TVA de la plateforme (Apple et Google sont revendeurs). Pour les ventes crypto sur le site, la TVA européenne sur les services numériques (guichet unique OSS) est due selon le pays du client, qui doit pourtant rester inconnu. C'est un conflit à faire étudier par un comptable ou un avocat. Point non vérifié dans cette session.

### Gaps
- Texte exact de 3.1.3(b) et liste des pays couverts par l'« External Purchase Link Entitlement » dans l'UE : non relus.
- Chiffres définitifs de Google pour l'EEE après le 30 juin 2026 (frais de service, frais de facturation et external offers) : support.google.com était inaccessible.
- Je n'ai pas vérifié si Apple ou Google acceptent un prestataire crypto comme moyen de paiement alternatif dans l'UE.
- Je n'ai pas trouvé de précédent d'app privée qui combine achat intégré et jetons aveugles. Mullvad et IVPN vendent des comptes anonymes, mais n'ont pas été recherchés ici.
