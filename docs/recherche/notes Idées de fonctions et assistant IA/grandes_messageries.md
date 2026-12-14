# Fonctions des grandes messageries (2024-2026) et ce qui manque à Shhgone

Notes du 14 décembre 2026. Limites de la recherche : telegram.org et blog.whatsapp.com n'étaient pas joignables en direct (réseau de la session) ; tout vient de résultats de recherche (extraits), pas des pages complètes. Les chiffres d'usage sont quasi absents des sources trouvées. Les dates de la presse se contredisent parfois (signalé). « HORS LISTE » = absent de la section 5 de `docs/suivi/2026-12-14-liste-a-faire.md`.

## Quelles fonctions récentes (2024-2026) de chaque application, et lesquelles sont absentes de notre liste ?

### Takeaway
Les nouveautés 2026 convergent sur trois thèmes : identité sans numéro (pseudo WhatsApp), outils de groupe (étiquettes de membre, événements, sondages, communautés, fils) et IA dans la discussion. La liste de Shhgone couvre déjà presque tout le socle ; les manques réels et réalisables sans que le serveur voie quoi que ce soit sont : étiquettes de membre, événements/rappels de groupe, historique donné aux nouveaux membres, clé de pseudo, filtre inconnus/spam local, brouillons, messages de manque d'appel, traduction automatique locale, réactions multiples.

### Cited Findings
**WhatsApp**
- 7 janv. 2026 : étiquettes de membre (rôle affiché par groupe), « stickers texte », rappels d'événements dans les groupes, déployés mondialement — [MacRumors](https://www.macrumors.com/2026/01/07/whatsapp-group-chats-three-new-features/) ; [WhatsApp blog](https://blog.whatsapp.com/level-up-your-whatsapp-group-chats-with-new-member-tags-text-stickers-and-more)
- Pseudos : réservation ouverte 29-30 juin 2026, lancement « plus tard dans l'année », 3 à 35 caractères, pas d'annuaire ni de suggestions, numéro masqué au premier contact si pseudo activé ; « clé de pseudo » facultative que l'autre doit connaître pour écrire — [Ghacks](https://www.ghacks.net/2026/07/06/whatsapp-opens-username-reservations-ahead-of-later-2026-launch/) ; [MacRumors](https://www.macrumors.com/2026/06/29/whatsapp-username-reservations/) ; [Meta](https://about.fb.com/news/2026-06/its-time-to-reserve-your-whatsapp-username/) (recoupé par la synthèse de recherche, détails de la clé non précisés par Meta)
- Selon un guide marketing (source secondaire, à vérifier) : sondages, transcriptions de vocaux, vocal de groupe, code secret pour discussions verrouillées, vocaux à écoute unique, historique de groupe pour les nouveaux membres — [Omnichat](https://blog.omnichat.ai/whatsapp-features/)
- Résumés de messages par Meta AI via « Private Processing » (machine confidentielle TEE, relais tiers masquant l'IP), facultatif, désactivé par défaut, exclusion par « Advanced Chat Privacy » ; lancé en anglais aux États-Unis puis marchés choisis — [Meta Engineering](https://engineering.fb.com/2025/04/29/security/building-private-processing-for-ai-tools-on-whatsapp/) ; [WhatsApp blog](https://blog.whatsapp.com/catch-up-on-conversations-with-private-message-summaries?lang=fr)
- Fonctions de calendrier de blog : messages de manque d'appel (message vocal/vidéo laissé), nouveaux stickers de statut — [WhatsApp blog](https://blog.whatsapp.com/new-feature-roundup-missed-call-messages-new-status-stickers-and-more)

**Telegram** (dates du blog, parfois contradictoires selon la presse)
- Janv. 2026 : résumés IA de publications de chaînes et pages Instant View ; plus de verre liquide iOS — via [recherche sur telegram.org/blog](https://telegram.org/blog)
- Févr. 2026 : refonte Android, transfert automatique de propriété d'un groupe, boutons colorés pour bots, « fabrication » de cadeaux — [Telegram](https://telegram.org/blog/crafting-android-design-and-more/ko?setln=en)
- Mars 2026 : étiquettes de membre, connexion avec Telegram, désactiver le partage de messages dans une discussion à deux, édition de GIF ; 31 mars : éditeur IA (traduire, corriger, transformer en 2 touches), améliorations des sondages, photos « live » — [Telegram](https://telegram.org/blog/member-tags-disable-sharing-and-more/kk?setln=en)
- Mai 2026 : appeler un bot IA dans n'importe quelle discussion par @pseudo ; bot connecté au profil pour répondre à sa place — [Telegram](https://telegram.org/blog/ai-bot-revolution-11-new-features/?setln=en)
- 11 juin 2026 : apps de montre, texte riche pour bots, « gardiens IA » de groupe qui filtrent les nouveaux arrivants — [Telegram](https://telegram.org/blog)
- 14 juil. 2026 : éditeur de texte riche (Premium), Communautés (groupes/chaînes/bots reliés, ajout collaboratif par défaut), messages éphémères de bot visibles d'une seule personne, GIF 350 M en 36 langues — [Telegram](https://telegram.org/blog/communities-editor-invisible-messages)
- Août 2026 (13 ans) : messages de bienvenue privés pour nouveaux membres, boutons interactifs, cadeaux signés — [Business Today](https://www.businesstoday.in/technology/news/story/telegram-turns-13-with-private-welcome-messages-interactive-buttons-and-signed-gifts-551682-2026-08-27)

**iMessage (iOS 26, sorti sept. 2025)**
- Sondages (groupes et 1-à-1), fonds par conversation (génération IA sur iPhone compatible), indicateur « qui écrit » en groupe, Apple Cash en groupe, filtres séparés inconnus/spam, dossier Brouillons, traduction en direct (texte et audio) — [MacRumors](https://www.macrumors.com/guide/ios-26-messages-app/) ; [9to5Mac](https://9to5mac.com/2025/09/17/heres-everything-new-in-the-messages-app-with-ios-26/) ; [Tom's Guide](https://www.tomsguide.com/phones/iphones/ios-26-messages)
- Chiffrement de bout en bout de RCS : annoncé, livraison non confirmée dans mes résultats.

**Snapchat**
- Topic Chats (salons publics par thème, nov. 2025, Canada/NZ/États-Unis ; modération par LLM, conservation jusqu'à 5 ans) — [TechCrunch](https://techcrunch.com/2025/11/18/snapchat-rolls-out-topic-chats-for-public-conversations)
- Mémoires : stockage gratuit plafonné à 5 Go, plans payants (déc. 2025-févr. 2026) ; Snap Map : maison personnalisée pour abonnés Snapchat+, Snap Map à 400 M d'utilisateurs (titre Fast Company) ; bilan de fin d'année — [Snap newsroom](https://newsroom.snap.com/snap-1b-direct-revenue-25m-subscription?lang=ar) ; [TechCrunch](https://techcrunch.com/2025/12/15/snapchat-rolls-out-its-end-of-year-recaps/)
- Snap annonce 1 Md$ de revenus directs et 25 M d'abonnés payants (titre d'URL, févr. 2026) : preuve que l'abonnement de confort fonctionne chez les jeunes — [Snap newsroom](https://newsroom.snap.com/snap-1b-direct-revenue-25m-subscription?lang=ar)

**Discord**
- Paramètres « ado » par défaut mondiaux dès mars 2026 ; Conseil des ados — [Discord](https://discord.com/press-releases/discord-launches-teen-by-default-settings-globally)
- Cadres de profil, refonte mobile (juin 2026), limite d'envoi Nitro doublée à 1 Go, organisation des serveurs (oct. 2026), nouveau palier Nitro, Quêtes — [Dexerto](https://www.dexerto.com/entertainment/discord-doubles-nitro-upload-limit-to-1gb-alongside-server-organization-features-3421162/) ; [Discord blog](https://discord.com/blog/discord-update-june-25-2026-changelog)

**KakaoTalk**
- Mises à jour tous les ~2 mois en 2026 : réactions emoji sur bulles (jusqu'à 6 à la fois), fils de réponse en discussion ouverte (mai 2026), traduction automatique sous les messages, avis épinglés regroupés + archive, vérification de salon ouvert par carte numérique, résumé IA après un appel, suppression de messages de chaîne sous 24 h, ChatGPT dans les salons, conversion de photos en dessin — [Kakao](https://www.kakaocorp.com/page/detail/12103?lang=ENG) ; [Asiae](https://www.asiae.co.kr/en/article/IT/2026051509540101061) ; [Herald](https://biz.heraldcorp.com/article/10942209) ; [Kakao ChatGPT](https://www.kakaocorp.com/page/detail/12107?lang=ENG)

**LINE (LY Corp)**
- « Agent i in chat » : agent IA appelé dans la discussion (annoncé pour 2026) ; « analyse d'humeur » des relations ; abonnement LYP Premium (650 ¥/mois) prévu dès l'automne 2026 : édition de message, blocage premium, messages programmés, enregistrement d'appel ; Calendrier LINE (mars 2026) ; lien LINE-PayPay (été 2026) — [LY Corp](https://www.lycorp.co.jp/ja/news/release/020594/) ; [Digital Today](https://www.digitaltoday.co.kr/en/view/136130/line-to-let-users-call-ai-agent-in-chatrooms-paid-plan-to-be-unveiled-soon) ; [LY Corp](https://www.lycorp.co.jp/ja/news/release/020147/)

**WeChat**
- Juin 2026 : agent IA qui active des mini-programmes (commande repas, vols, paiement WeChat Pay), assistant natif « Xiao Wei » (écrire aux amis, appeler) ; Meituan premier partenaire ; Tencent +10 % en bourse — [Caixin](https://www.caixinglobal.com/2026-06-09/wechat-opens-ai-agent-ecosystem-for-food-orders-and-flight-bookings-102452631.html) ; [SCMP](https://www.scmp.com/tech/big-tech/article/3355651/tencent-shares-jump-expectations-ai-agent-within-wechat-super-app)

### Inferences
- Déjà couverts par la liste : sondages, mentions, fils, minuteur, appels, traduction locale, messages programmés, épingles, stickers, fonds par discussion, résumé vocal (retiré), réactions, modifier/supprimer, vue unique, chaînes (plus tard), dossiers.
- **HORS LISTE, faisables (calcul sur l'appareil, aucun savoir serveur)** :
  1. Étiquettes de membre par groupe (rôle choisi, chiffré dans l'état MLS) — WhatsApp et Telegram l'ont sorti à 2 mois d'écart en 2026, signe de demande.
  2. Événements/rappels de groupe (date + RSVP, message d'application MLS ; rappel local).
  3. Historique donné aux nouveaux membres : envoi chiffré par un membre, choix du membre, jamais du serveur ; compatible avec l'éphémère (seulement les messages encore vivants).
  4. Clé de pseudo (variante du « trouvable par pseudo + code » déjà décidé : même idée que WhatsApp, à noter comme validation externe).
  5. Séparation locale inconnus / spam et dossier Brouillons (iMessage) : calcul local ; le serveur ne voit aucun contenu.
  6. Message de manque d'appel (laisser un vocal quand on ne décroche pas) : vocal normal chiffré.
  7. Traduction automatique sous le message (Kakao, iMessage) : déjà « traduction sur l'appareil » en abonnement ; variante : réglage par discussion.
  8. Plusieurs réactions par message, indicateur « qui écrit » en groupe (chiffré, sans trace serveur ; à comparer aux métadonnées).
  9. Transfert de propriété automatique d'un groupe inactif (Telegram, févr. 2026) : règle MLS d'admin, sans le serveur.
  10. Mode « message de bienvenue privé » aux nouveaux membres : message MLS par un admin.
  11. Étiquette « modifié » déjà décidée ; édition de GIF : inutile (pas de recherche GIF décidée).
- Valable seulement avec adaptation : « bot IA appelé par @pseudo » (Telegram, WhatsApp, LINE, Kakao) : voir question IA et à éviter.

### Gaps
- Chiffres d'usage précis (nombre d'utilisateurs d'une fonction) introuvables dans les extraits ; seuls Snap (25 M abonnés payants) et Snap Map (400 M) donnent un ordre de grandeur, tirés de titres.
- Pages complètes telegram.org et blog.whatsapp.com non lues (réseau) ; détails des sondages, vocaux à écoute unique et code secret de WhatsApp non confirmés par source primaire.
- Aucune recherche concluante sur les fonctions 2026 de LINE Keep/Album/Voom, de WeChat Moments/Channels côté messagerie, ni de Snapchat Memories/Chat 2026 hors extraits.
- Statut final d'E2E RCS d'Apple non confirmé.

## Quelles fonctions sont les plus utilisées ou aimées ?

### Takeaway
Les sources trouvées ne donnent presque pas de mesures d'usage ; l'indice le plus net d'appétit pour l'abonnement de confort vient de Snap (25 M d'abonnés payants, 1 Md$) et de la reprise rapide par WhatsApp et Telegram de la même fonction (étiquettes de membre).

### Cited Findings
- Snap : 1 Md$ de revenus directs, 25 M d'abonnés (titre d'article, févr. 2026) — [Snap newsroom](https://newsroom.snap.com/snap-1b-direct-revenue-25m-subscription?lang=ar)
- Snap Map atteint 400 M d'utilisateurs (titre) — [Fast Company](https://www.fastcompany.com/section/snapchat)
- LINE dépasse 100 M d'utilisateurs au Japon, ~15 ans après le lancement — [KPL](https://kpl.gov.la/detail.aspx?id=97087)
- KakaoTalk publie une mise à jour tous les deux mois, dont des fonctions de réaction et de fil demandées par les salons ouverts — [Kakao](https://www.kakaocorp.com/page/detail/12103?lang=ENG)
- Discord : la limite d'envoi Nitro à 1 Go est mise en tête des annonces payantes — [Dexerto](https://www.dexerto.com/entertainment/discord-doubles-nitro-upload-limit-to-1gb-alongside-server-organization-features-3421162/)

### Inferences
- Les abonnements qui marchent (Snapchat+, Nitro, Telegram Premium) vendent personnalisation et statut, ce que la liste de Shhgone prévoit déjà (thèmes, stickers exclusifs, badge, profil animé).
- Appétit pour la super-app (paiement, mini-programmes WeChat/LINE/Kakao) : fort en Asie, hors sujet pour un messager privé sans identité.

### Gaps
- Aucune source chiffrée sur stickers (LINE, Kakao), statuts, ou transferts d'argent.

## Compatibles E2E sans connaissance serveur ?

### Takeaway
Tout ce qui est message d'application dans MLS ou calcul local passe ; ce qui exige un annuaire, un index serveur, ou un traitement du contenu hors appareil ne passe pas.

### Cited Findings
- WhatsApp traite l'IA dans un TEE avec relais, preuve qu'un fournisseur peut le faire, mais la confiance repose sur le matériel et Meta — [Meta Engineering](https://engineering.fb.com/2025/04/29/security/building-private-processing-for-ai-tools-on-whatsapp/)
- iMessage fait ses fonds IA et la traduction en direct sur l'appareil (iPhone compatible Apple Intelligence) — [MacRumors](https://www.macrumors.com/guide/ios-26-messages-app/)
- WhatsApp : pas d'annuaire de pseudos, il faut connaître le pseudo exact (modèle déjà retenu par Shhgone) — [Ghacks](https://www.ghacks.net/2026/07/06/whatsapp-opens-username-reservations-ahead-of-later-2026-launch/)

### Inferences
- Compatibles (message MLS ou local) : étiquettes, événements, sondages (déjà), historique transmis par un membre, brouillons, filtres, traduction/résumé locaux, rappels.
- Compatibles avec réserve : indicateur de frappe (fuite de métadonnée de timing, à envoyer comme message MLS éphémère, pas via le serveur en clair) ; messages éphémères d'un bot visibles par une seule personne : sans objet, pas de bot.
- Résumé/réponse IA : seulement sur l'appareil (petit modèle) ; un TEE distant contredit « le serveur ne voit rien ». Poids du modèle et batterie à mesurer.

### Gaps
- Faisabilité mesurée d'un modèle de résumé sur appareil (taille, appareils d'entrée de gamme) : non recherchée ici.

## Quelles fonctions éviter ?

### Takeaway
Éviter : salons publics modérés par IA (Snap Topic Chats : conservation jusqu'à 5 ans, contraire à l'éphémère), position partagée en continu (Snap Map), super-app avec paiement, annuaire/recherche publique, bots tiers, gardiens IA serveur, vérification d'âge par pièce d'identité.

### Cited Findings
- Topic Chats : modération par LLM, messages gardés jusqu'à 5 ans — [TechCrunch](https://techcrunch.com/2025/11/18/snapchat-rolls-out-topic-chats-for-public-conversations)
- Discord impose des réglages ado par défaut mondiaux en 2026 (pression réglementaire sur l'âge et la sécurité des mineurs) — [Discord](https://discord.com/press-releases/discord-launches-teen-by-default-settings-globally)
- Telegram « gardiens IA » filtrent les nouveaux arrivants : traitement côté plateforme/bot — [Telegram](https://telegram.org/blog)
- WeChat : l'agent IA passe par WeChat Pay et mini-programmes, donc identité et paiement liés — [Caixin](https://www.caixinglobal.com/2026-06-09/wechat-opens-ai-agent-ecosystem-for-food-orders-and-flight-bookings-102452631.html)
- Kakao : vérification des salons ouverts par carte numérique d'identité — [Kakao](https://www.kakaocorp.com/page/detail/12103?lang=ENG)

### Inferences
- Éviter : carte/position en direct, annuaire public, salons ouverts, agents IA dans le cloud, mini-apps/paiement (coût légal, identité), cadeaux monétisés (Telegram) qui ressemblent à de la monnaie.
- Signalement et blocage restent à renforcer côté client (la liste le prévoit pour les chaînes), car sans modération serveur le coût légal retombe sur l'éditeur.
- Risque légal « éditeur d'un service de communication » (DSA/LCEN) pour les chaînes : à étudier avant leur ouverture.

### Gaps
- Aucune source juridique lue sur le DSA et les messageries chiffrées ; à traiter par un autre chercheur.
