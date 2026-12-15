# Grandes fonctions de messagerie possibles pour 2026–2027 (Shhgone)

Périmètre : fonctions de l'ampleur des « appels audio/vidéo », utiles au quotidien, nouvelles ou mal faites ailleurs, et faisables sans que le serveur apprenne quoi que ce soit (traitement sur l'appareil, chiffrement de bout en bout, MLS post-quantique déjà en place).
Méthode : recherche web du 15 décembre 2026 (18 requêtes). Les sites officiels (apple.com, signal.org, whatsapp.com, discord.com) sont cités d'après les extraits des moteurs de recherche ; aucune page n'a été ouverte en entier, donc **les chiffres viennent des extraits et sont à revérifier avant toute décision**. Ce qui est déduit (pas sourcé) est marqué « Inférence ». Les efforts M/L/XL sont des estimations (inférence) à partir des specs déjà présentes dans `docs/conception/specs/` (appels, salons, multi-appareil du 12 décembre, messagerie du 14 décembre).
Échelle d'effort : M = quelques semaines, une brique ; L = 1 à 3 mois, plusieurs briques ; XL = plus de 3 mois ou dépendance forte (modèles, matériel, apps natives).

## 1. Traduction en direct des appels et des messages, sur l'appareil

### Takeaway
Apple (iOS 26, sept. 2025) et Samsung (Galaxy AI) ont rendu la traduction en direct grand public, sur l'appareil ; Apple ouvre une API aux apps d'appel tierces, Samsung traduit déjà les appels de Signal, WhatsApp, Telegram. Une messagerie privée multiplateforme (web + Android + iOS, tous appareils) qui le fait elle-même, sans dépendre du modèle de téléphone, n'existe pas encore.

### Cited Findings
- Live Translation livré en sept. 2025 avec iOS 26 : traduction des messages à la frappe et des réponses, sous-titres traduits dans FaceTime, traduction parlée des appels ; Apple dit que les modèles tournent sur l'appareil et que rien ne part vers des serveurs — [Apple Newsroom, sept. 2025](https://www.apple.com/ca/newsroom/2025/09/new-apple-intelligence-features-are-available-today/) ; [MacRumors, juin 2025](https://www.macrumors.com/2025/06/09/apple-live-translation-messages-facetime-phone/)
- Langues au lancement (dont le français) et limite : appels Téléphone en 1 à 1 seulement, iPhone 15 Pro ou plus récent requis — [AppleInsider](https://appleinsider.com/articles/25/06/11/new-ios-26-translation-tool-works-inside-calls-chats-video) ; [MacRumors how-to](https://www.macrumors.com/how-to/ios-26-translate-phone-calls-real-time/)
- Apple annonce une « Call Translation API » pour les apps d'appel/messagerie tierces ; un fil développeur indique que le seul contrôle exposé serait `CXSetTranslatingCallAction` (activer/désactiver), avec l'interface d'appel du système — [Forums Apple Developer](https://developer.apple.com/forums/thread/795830) (statut de la réponse non confirmé)
- Samsung Live Translate fonctionne dans des apps tierces : WhatsApp, Messenger, Instagram, Signal, Line, WeChat, Telegram, Meet, KakaoTalk ; liste « susceptible de changer » — [Samsung support](https://www.samsung.com/us/support/answer/ANS10000935) ; [GSMArena](https://www.gsmarena.com/samsung_live_translate_third_party_voice_calling_apps-news-63751.php)

### Inferences
- Inférence : la demande est prouvée par le fait que les deux plus grands fabricants en font un argument de vente phare ; je n'ai trouvé aucun sondage chiffré sur l'usage réel.
- Inférence : Shhgone peut se brancher sur ces moteurs système dans les futures apps natives (Call Translation API sur iOS, Samsung côté Android) à coût faible, mais le site web et les autres téléphones Android n'en ont pas. Une version maison demanderait un modèle de reconnaissance vocale + traduction embarqué (ex. type Whisper/NLLB, à évaluer) chargé à la demande, en wasm/WebGPU côté site : lourd (centaines de Mo), contraire au principe « le site ne télécharge que ce que l'écran utilise » sauf en téléchargement explicite.
- Ce que l'utilisateur obtient : sous-titres traduits pendant l'appel, messages traduits à l'affichage (le texte d'origine reste le message chiffré ; la traduction n'est qu'une vue locale).
- Construction « serveur ne voit rien » : tout sur l'appareil, aucun service de traduction en ligne ; le modèle est un fichier statique servi par notre serveur (pas de CDN), vérifié par empreinte.
- Effort : M pour brancher les API système dans les apps natives (plus tard) ; XL pour une version maison multiplateforme.
- Risques : qualité inégale selon les langues (traduction fausse dans une conversation sensible), poids des modèles, consommation batterie ; risque de dépendance à des API fermées qui changent.

### Gaps
- Pas de chiffre d'usage de Live Translation ni de Samsung Live Translate.
- Liste exacte des langues à fin 2026 et état réel de la Call Translation API (aucune app tierce l'utilisant trouvée).

## 2. Transcription des messages vocaux et sous-titres en direct dans les appels (accessibilité)

### Takeaway
WhatsApp transcrit les vocaux sur l'appareil depuis nov. 2024 (désactivé par défaut, peu de langues). Les sous-titres en direct dans un appel chiffré de bout en bout restent rares hors écosystème Apple/Google. Public potentiel énorme : plus de 1,5 milliard de personnes malentendantes.

### Cited Findings
- WhatsApp : transcriptions des vocaux créées sur l'appareil, chiffrées de bout en bout, non partagées avec WhatsApp ; annoncées le 21 nov. 2024 — [Blog WhatsApp](https://blog.whatsapp.com/introducing-voice-message-transcripts) ; [TechCrunch](https://techcrunch.com/2024/11/21/whatsapp-rolls-out-voice-message-transcripts)
- Au lancement : anglais, portugais, espagnol, russe ; désactivé par défaut, transcription à la demande (appui long) ; meilleure sur iPhone que sur Android (dépend de Siri sur iOS) — [The Star](https://thestar.com.my/tech/tech-news/2024/11/22/whatsapp-rolling-out-transcription-for-voice-messages-in-multiple-languages) ; [BGR](https://www.bgr.com/tech/whatsapp-supports-voice-message-transcription-and-the-iphone-got-the-better-deal/)
- OMS : plus de 1,5 milliard de personnes ont une perte auditive ; près de 2,5 milliards (1 sur 4) en 2050 ; les sous-titres sont cités comme moyen d'accessibilité — [OMS, 2021](https://www.who.int/news/item/02-03-2021-who-1-in-4-people-projected-to-have-hearing-problems-by-2050) ; [OMS fiche](https://www.who.int/news-room/fact-sheets/detail/deafness-and-hearing-loss)
- FaceTime propose des sous-titres en direct (traduits) depuis iOS 26 — [Apple Newsroom](https://www.apple.com/ca/newsroom/2025/09/new-apple-intelligence-features-are-available-today/)

### Inferences
- Inférence : la transcription de vocaux est la brique d'IA locale la plus simple et la plus utile (lecture en silence, réunion, transport), et elle est le socle des fonctions 1 et 2.
- Construction : modèle de reconnaissance vocale embarqué (téléchargé à la demande), audio jamais envoyé ; la transcription est stockée localement (ou partagée chiffrée si l'émetteur la joint lui-même).
- Effort : L (vocaux) ; L à XL (sous-titres en direct dans les appels, latence et CPU pendant l'appel vidéo).
- Risques : texte faux présenté comme fiable (afficher « transcription automatique ») ; poids des modèles ; sur le site, performances wasm à mesurer ; accessibilité = aussi une obligation (Acte européen sur l'accessibilité, en vigueur depuis juin 2025 — à vérifier si Shhgone est concerné, non sourcé ici).

### Gaps
- Aucune donnée sur la part d'utilisateurs qui activent la transcription WhatsApp.
- Pas de source sur la demande spécifique « sous-titres dans les appels vidéo » chez les sourds et malentendants.

## 3. Espace partagé chiffré par groupe (fichiers, photos, notes, listes, agenda)

### Takeaway
Les groupes de messagerie servent de « drive » de fortune, mais les fichiers s'y perdent dans le fil. Proton Drive a ajouté des albums chiffrés partagés en 2025 (top demande de ses utilisateurs), mais hors messagerie ; Telegram offre un cloud sans chiffrement de bout en bout. Un espace de groupe chiffré, intégré à la conversation, est un manque réel.

### Cited Findings
- Proton Drive : albums photo chiffrés de bout en bout (noms et métadonnées dont lieux compris), présentés comme une demande majeure, sortis au printemps 2025 ; partage avec 100 utilisateurs Proton au plus, puis liens publics avec expiration et mot de passe — [Proton blog albums](https://proton.me/blog/proton-drive-photo-albums) ; [Proton roadmap été 2025](https://proton.me/blog/drive-roadmap-summer-2025) ; [Proton support](https://proton.me/support/drive-album-share-manage)
- Un retour utilisateur juge l'expérience photo de Proton trop lente (anecdote) — [AlternativeTo](https://alternativeto.net/news/2025/5/proton-drive-adds-albums-with-end-to-end-encryption-and-privacy-controls)
- Signal Secure Backups (sept. 2025) : 100 Mio gratuits (texte + 45 jours de médias), 1,99 $/mois pour tout l'historique jusqu'à 100 Go ; Signal justifie le prix par le coût du stockage des médias — [Signal blog](https://signal.org/blog/introducing-secure-backups/) ; [TechCrunch](https://techcrunch.com/2025/09/08/signal-introduces-free-and-paid-backup-plans-for-your-chats)
- Juillet 2025 : WeTransfer recule après une levée de boucliers sur une clause de CGU évoquant l'apprentissage automatique sur les fichiers des utilisateurs ; Zoom, Adobe, Slack, Dropbox ont connu des polémiques semblables — [The Next Web](https://thenextweb.com/news/how-wetransfer-reignited-fears-about-training-ai-on-user-data) ; [The Register](https://www.theregister.com/2025/07/18/llm_products_terms_of_service/)

### Inferences
- Inférence : la polémique WeTransfer et le payant de Signal montrent deux choses : forte méfiance envers les hébergeurs de fichiers, et coût réel du stockage — donc fonction à rattacher aux offres payantes existantes (jetons anonymes Privacy Pass).
- Construction : chaque élément (fichier, note, liste, événement) chiffré par une clé dérivée de l'époque MLS du groupe ou par une clé de contenu propre transmise dans le groupe ; le serveur stocke des blocs opaques de taille arrondie (padding) ; index et noms chiffrés ; synchronisation de listes/notes par CRDT chiffré (inférence : type Automerge/Yjs sur données chiffrées, à évaluer).
- Point dur : retrait d'un membre = rechiffrer ou au moins changer la clé des éléments futurs ; les anciens éléments déjà téléchargés restent chez lui (à dire clairement).
- Effort : XL (stockage, quotas, CRDT, interface). Découpable : d'abord « Fichiers et photos du groupe » (L), puis listes/notes (L), agenda (L).
- Risques : coût de stockage, abus (hébergement de contenus illicites sans pouvoir les voir) → limites de taille/durée, signalement par les membres ; complexité interface (règle « le moins d'écrans possible »).

### Gaps
- Pas de nombre d'utilisateurs Proton Drive ; pas de sondage sur « drive de groupe dans la messagerie ».

## 4. Transfert de gros fichiers avec reprise

### Takeaway
Signal et WhatsApp plafonnent les pièces jointes autour de 100 Mo (WhatsApp a testé plus) ; Telegram va à 2 Go (4 Go payant) mais sans chiffrement de bout en bout par défaut. Shhdrop fait déjà du partage chiffré de fichiers : l'étendre dans la messagerie avec reprise est un avantage concret.

### Cited Findings
- Signal : 100 Mo par pièce jointe ; Telegram : 2 Go gratuit, 4 Go Premium (sources secondaires) — [fast.io Signal](https://fast.io/resources/signal-file-size-limit/) ; [fast.io Telegram](https://fast.io/resources/telegram-file-size-limit/)
- WhatsApp a testé une limite plus haute pour concurrencer Telegram — [Android Central](https://androidcentral.com/apps-software/whatsapp-is-testing-a-bigger-file-size-limit-to-challenge-telegram)

### Inferences
- Construction : chiffrement par morceaux (AES-GCM par segment, nonce dérivé de l'index, morceau final marqué pour empêcher la troncature), envoi reprenable (protocole type tus, inférence), clé dans le message MLS ; option pair-à-pair via WebRTC quand les deux sont en ligne pour ne rien stocker.
- Effort : M à L (Shhdrop a déjà la base de chiffrement de fichiers — inférence, à vérifier dans le moteur).
- Risques : coût disque/bande passante, abus ; métadonnée de taille visible (arrondir).

### Gaps
- Limites officielles actuelles (signal.org, whatsapp.com) non vérifiées directement.

## 5. Partage d'écran et visionnage/écoute ensemble dans les appels ; salons vocaux « on passe quand on veut » ; talkie-walkie

### Takeaway
WhatsApp a généralisé en 2025 les « voice chats » sans sonnerie à tous les groupes ; Discord a chiffré de bout en bout tous ses appels et partages d'écran via MLS (DAVE), terminé en mars 2026. Le visionnage synchronisé chiffré (type SharePlay) reste propre à Apple ou non chiffré ailleurs.

### Cited Findings
- WhatsApp voice chats : lancés en 2023 pour les grands groupes, étendus à tous les groupes en 2025 ; pas de sonnerie, fin automatique après une heure vide, chiffrés de bout en bout — [Blog WhatsApp](https://blog.whatsapp.com/voice-chat-on-whatsapp-audio-hangouts-for-groups-of-all-sizes) ; [Lowyat, 2025](https://www.lowyat.net/2025/353491/whatsapp-expands-voice-chat-to-all-groups/) ; [Engadget](https://www.engadget.com/social-media/whatsapp-audio-hangouts-are-now-open-to-group-chats-of-any-size-194504841.html)
- Discord DAVE : MLS pour l'échange de clés de groupe, clé par émetteur, le SFU relaie sans pouvoir déchiffrer ; audité par Trail of Bits ; obligatoire pour tous les appels et le « Go Live » (partage d'écran) depuis début mars 2026, hors Stage ; textes non chiffrés — [Discord blog](https://discord.com/blog/every-voice-and-video-call-on-discord-is-now-end-to-end-encrypted) ; [daveprotocol.com](https://daveprotocol.com/) ; [TechRepublic](https://www.techrepublic.com/fr/article/news-discord-dave-end-to-end-encryption/)
- Discord Watch Together : YouTube synchronisé avec playlist commune ; aucune statistique d'usage publiée trouvée — [Discord support](https://support-apps.discord.com/hc/en-us/articles/26502500234519-Watch-Together)

### Inferences
- Inférence : DAVE prouve qu'un appel de groupe MLS + SFU aveugle à grande échelle est faisable ; Shhgone a déjà une spec d'appels (`2026-11-20-appels-design.md`) : partage d'écran = un flux vidéo de plus dans le même chiffrement (getDisplayMedia sur le site ; sur mobile, API système plus tard).
- Visionnage ensemble : ne pas relayer de contenu tiers (YouTube = ressource tierce interdite sur le site) ; synchroniser seulement un fichier local/partagé chiffré (lecture/pause/position envoyées en messages MLS). Écoute ensemble idem.
- Salon vocal permanent et talkie-walkie : un « appel » de groupe sans sonnerie, ouvert dans le Salon ; talkie-walkie = message vocal court diffusé et lu automatiquement si le destinataire l'a autorisé.
- Effort : partage d'écran M ; salon vocal sans sonnerie M ; talkie-walkie M ; visionnage synchronisé L.
- Risques : partage d'écran qui montre par erreur une notification ou un mot de passe (avertissement, choix d'une fenêtre) ; droits d'auteur pour le visionnage partagé ; la liste des présents dans un salon vocal est une métadonnée que le serveur voit (SFU) — à minimiser.

### Gaps
- Pas de chiffre d'usage des voice chats WhatsApp ni de SharePlay.

## 6. Vrai multi-appareil (ordinateur, web, changement de téléphone sans perte)

### Takeaway
Chez Signal, l'ordinateur reste un appareil « lié » qui dépend du téléphone : un historique gardé sur l'ordinateur ne peut pas être restauré sur un nouveau téléphone, et le transfert ordinateur→téléphone n'existe pas. C'est la douleur la plus citée. Shhgone a déjà une spec multi-appareil (12 décembre 2026) : c'est l'occasion d'en faire un argument visible.

### Cited Findings
- Signal (janv. 2025, « link-and-sync ») : transfert des messages du téléphone vers un nouvel ordinateur ou iPad lié, dans un sens seulement — [Signal blog](https://signal.org/blog/a-synchronized-start-for-linked-devices/)
- Support Signal : un appareil lié ne peut pas restaurer l'historique sur le téléphone ; conseil de « s'inscrire sans transférer » — [Support Signal](https://support.signal.org/hc/articles/360007320551) ; [Support Signal](https://support.signal.org/hc/articles/360007320451)
- Presse : les utilisateurs Desktop sont désavantagés, aucun moyen de transférer les conversations vers un nouvel appareil — [Screen Rant](https://screenrant.com/signal-transfer-conversations-new-iphone-android/)
- Signal corrige en 2026 une limite de liaison sur Android — [Android Headlines, août 2026](https://www.androidheadlines.com/2026/08/signal-finally-fixes-a-major-limitation-with-android-device-linking.html)
- Demandes ouvertes sur GitHub — [signal-android #14513](https://github.com/signalapp/signal-android/issues/14513) ; [Signal-iOS #5763](https://www.github.com/signalapp/Signal-iOS/issues/5763)

### Inferences
- Construction : dans MLS, chaque appareil est une feuille du groupe ; l'historique passe par une sauvegarde chiffrée par la clé du compte (passkey PRF ou clé de récupération déjà prévues) ; aucun appareil « principal ».
- Effort : L (spec déjà écrite ; reste historique, sauvegarde et migration).
- Risques : chaque appareil ajouté est une surface d'attaque (afficher la liste des appareils, alerter à chaque ajout) ; plus de feuilles MLS = commits plus lourds dans les grands groupes ; web = clé dans le navigateur (risque XSS/extension).

### Gaps
- Pas de sondage chiffré sur cette douleur ; les preuves sont des pages de support et des tickets.

## 7. Chaînes publiques et communautés chiffrées, modérées sans que le serveur lise

### Takeaway
Les Chaînes WhatsApp ont près de 52 millions d'utilisateurs actifs mensuels dans l'UE (S1 2025), mais elles ne sont pas chiffrées de bout en bout ; Telegram non plus. Aucune grande messagerie ne propose une diffusion à grande échelle chiffrée avec modération par la communauté.

### Cited Findings
- Chaînes WhatsApp : près de 52 M d'utilisateurs actifs mensuels dans l'UE au S1 2025 (46,8 M au S2 2024), chiffre déclaré au titre du DSA — [WhatsApp DSA](https://www.whatsapp.com/legal/dsa-reporting/current-states) ; [Statista](https://statista.com/statistics/1559173/whatsapp-channels-eu-mau)
- 500 M d'utilisateurs mondiaux revendiqués en juin 2024 (source secondaire non vérifiée) — [Infobip](https://www.infobip.com/blog/whatsapp-statistics-2025-global-usage-market-overview)
- WhatsApp a plus de 3 milliards d'utilisateurs mensuels (T1 2025) — même source secondaire

### Inferences
- Inférence : une chaîne publique « chiffrée de bout en bout » n'a de sens que pour une chaîne à accès restreint (lien d'invitation) ; pour une chaîne vraiment publique, l'intérêt est de cacher au serveur qui lit (abonnés anonymes, lecture par récupération de blobs chiffrés avec une clé contenue dans le lien, comme Shhdrop).
- Modération sans lecture : signalement par un lecteur qui joint le message déchiffré et une preuve (« message franking », technique publiée par Facebook — non sourcé ici) ; modérateurs choisis par la communauté ; le serveur ne fait que supprimer des blobs sur décision.
- Effort : XL (diffusion à grand nombre, anti-spam, modération, DSA).
- Risques : forts. Légal (DSA : obligations de signalement et de traitement pour un hébergeur ; contenus terroristes en 1 h — à vérifier par un juriste) ; image (« outil des réseaux criminels ») ; spam. Recommandation : reporter, ou limiter à des diffusions privées par lien.

### Gaps
- Pas de chiffre sur les communautés WhatsApp ; pas d'exemple trouvé de chaîne chiffrée de bout en bout à grande échelle.

## 8. Preuves d'attributs sans révéler l'identité (âge, majorité), signature et partage de justificatifs

### Takeaway
L'UE pilote en 2026 une appli de vérification d'âge à preuves à divulgation nulle, avec la France parmi les pays pilotes ; le portefeuille d'identité européen (EUDI) arrive. Une messagerie qui sait recevoir et vérifier ces preuves (« cette personne a plus de 18 ans », « est la propriétaire de ce document ») sans voir l'identité serait une première.

### Cited Findings
- Commission européenne : premier « blueprint » de vérification d'âge publié le 14 juillet 2025, pilote avec le Danemark, la France, la Grèce, l'Italie et l'Espagne ; preuves à divulgation nulle qui ne révèlent que le seuil d'âge ; preuve à usage unique ; v2 (oct. 2025) avec passeport/carte d'identité — [Commission](https://digital-strategy.ec.europa.eu/en/news/commission-makes-available-age-verification-blueprint) ; [ageverification.dev](https://ageverification.dev/) ; [FAQ Commission](https://digital-strategy.ec.europa.eu/en/faqs/eu-age-verification-solution)
- Avril 2026 : appli déclarée techniquement prête — [The Next Web](https://thenextweb.com/news/eu-age-verification-app-children-social-media)
- EFF : les preuves à divulgation nulle sont « une partie de la solution, pas la solution » — [EFF](https://www.eff.org/deeplinks/2025/04/age-verification-european-union-mini-id-wallet)

### Inferences
- Usages : salon « majeurs seulement », vente entre particuliers (prouver un attribut), location, rendez-vous ; l'utilisateur partage une preuve vérifiable dans la conversation, vérifiée localement par le destinataire.
- Construction : vérification côté client de la preuve émise par le portefeuille national/EUDI ; le serveur ne voit qu'un message chiffré. Signature de documents : signature par la clé de l'appareil + horodatage (attention : pas de valeur de signature électronique qualifiée eIDAS sans prestataire qualifié — inférence juridique à vérifier).
- Effort : L (dépend des formats EUDI/ISO mdoc et des bibliothèques disponibles — règle « aucune crypto maison » : n'utiliser que les bibliothèques de référence).
- Risques : dépendance aux calendriers nationaux ; faux sentiment de sécurité ; ne marche que si les apps natives existent (portefeuille sur téléphone).

### Gaps
- Calendrier exact de France Identité / EUDI pour des services tiers ; bibliothèques de vérification disponibles en Rust.

## 9. Partage de dépenses (« qui doit quoi ») dans le groupe

### Takeaway
Splitwise a durci son offre gratuite (minuterie de 10 s, limites journalières) et mécontente une partie de ses utilisateurs ; Tricount est cité comme alternative. Le calcul « qui doit quoi » dans un groupe de messagerie chiffré est simple à faire localement.

### Cited Findings
- Avis App Store : minuterie de 10 s sur l'ajout de dépense, limites journalières, passage à des alternatives — [App Store Splitwise](https://apps.apple.com/us/app/splitwise/id458023433)
- Splitwise Pro à 49,99 $/an ; Tricount gratuit sans limites (revue unique) — [Locals Insider](https://localsinsider.com/?p=27826)

### Inferences
- Construction : dépenses = messages structurés MLS, soldes calculés sur chaque appareil ; aucun paiement réel (Shhgone n'accepte que la crypto pour lui-même ; transférer de l'argent entre utilisateurs = statut d'établissement de paiement, à exclure).
- Effort : M.
- Risques : faibles ; erreurs d'arrondi (tests de vecteurs communs site/apps) ; fonction « petite » à l'échelle demandée → à classer comme brique de l'espace partagé (§3) plutôt que grande fonction.

### Gaps
- Pas de nombre d'utilisateurs Splitwise/Tricount en 2025.

## 10. Sécurité : SOS avec position en direct à des proches choisis

### Takeaway
Life360 atteint 95,8 M d'utilisateurs actifs mensuels fin 2025 (+20 %/an) et vend un abonnement familial : le partage de position et l'alerte sont une demande de masse, mais servis par une entreprise dont le modèle repose sur la donnée de localisation. Une version chiffrée de bout en bout, limitée dans le temps, manque.

### Cited Findings
- Life360 : ~95,8 M d'utilisateurs actifs mensuels au T4 2025, +16,2 M sur l'année ; ~2,8 M de « Circles » payants ; chiffre d'affaires 2025 de 489,5 M$ (+32 %) — [Barchart (communiqué T4 2025)](https://www.barchart.com/story/news/518205/life360-reports-record-q4-2025-results) ; [Life360 T1 2025](https://www.life360.com/press/life360-reports-record-q1-2025-results)
- SOS par satellite : iPhone 14+ ; Messages par satellite (États-Unis, Canada, Mexique) ; Pixel 10 : appels WhatsApp et partage de position par satellite — [Apple support](https://support.apple.com/en-mk/101573) ; [MacRumors](https://www.macrumors.com/2025/10/10/apple-satellite-features-which-countries/) ; [Android Authority](https://www.androidauthority.com/iphone-satellite-android-phones-3614225)

### Inferences
- Construction : position chiffrée en MLS vers un petit groupe « proches de confiance », durée limitée (ex. 1 h) ; bouton SOS = message prioritaire + position + son, sans passer par un service tiers ; aucune position stockée sur le serveur au-delà du message chiffré éphémère.
- Effort : L (apps natives nécessaires pour la localisation en arrière-plan et le déclenchement rapide ; le site seul ne peut pas suivre en arrière-plan — à signaler selon les règles du projet).
- Risques : forts. Contrôle coercitif (conjoint violent qui exige le partage) → rappel périodique visible, arrêt facile ; responsabilité si le SOS n'arrive pas (ne jamais remplacer le 112, le dire) ; batterie.

### Gaps
- Pas de sondage sur la confiance accordée à Life360 ; pas de données France.

## 11. Messagerie hors réseau (maillage Bluetooth/Wi-Fi) en cas de coupure

### Takeaway
Bitchat (maillage Bluetooth) a vu ses téléchargements bondir lors des coupures et protestations de 2025–2026 (Népal, Indonésie, Ouganda, Madagascar, Iran) ; la panne ibérique d'avril 2025 a relancé l'intérêt pour Meshtastic. La demande existe, mais par pics, et la portée est très courte.

### Cited Findings
- Népal, 8 sept. 2025 : 48 781 téléchargements contre ~3 344 une semaine avant (données du développeur relayées par la presse crypto) ; Indonésie 11 324 le 3 sept. ; pics ensuite au Myanmar, Ouganda, Madagascar, Iran (pic en janv. 2026) — [Cointelegraph](https://cointelegraph.com/news/48000-nepalis-install-jack-dorseys-bitcoin-amid-protests) ; [Forklog](https://forklog.com/en/bitchat-kept-communication-flowing-during-protests-in-indonesia-and-nepal/) ; [Gizmodo](https://gizmodo.com/jack-dorseys-bitchat-sees-downloads-spike-in-uganda-over-internet-shutdown-worries-2000706828)
- Inde 2026 : avis de la cybercriminalité et géoblocage GitHub visant Bitchat — [Rest of World](https://restofworld.org/2026/india-github-geoblock-jack-dorsey-bitchat/) ; [Bitcoin Magazine](https://bitcoinmagazine.com/politics/bitchat-mesh-app-defies-india-cybercrime-notice-after-protesters-use-it-during-network-restrictions)
- Portée Bluetooth 30–100 m par saut — [Cointelegraph](https://cointelegraph.com/news/48000-nepalis-install-jack-dorseys-bitcoin-amid-protests)
- Panne ibérique du 28 avril 2025 ; Discord Meshtastic à plus de 25 000 membres en juin 2025 (blog citant WIRED) ; pas de pic d'adoption mesuré — [Wave Access](https://www.wave-access.com/public_en/blog/when-the-grid-goes-dark-meshtastic-for-resilient-networks/) ; [blog](https://techbyslopes.blogspot.com/2025/06/whispers-in-dark-meshtastics-network.html)

### Inferences
- Construction : seulement dans les apps natives (le navigateur n'a pas d'accès Bluetooth/Wi-Fi Direct en arrière-plan — à signaler) ; messages MLS déjà chiffrés, relayés en stockage-et-retransmission par les appareils proches ; les commits MLS hors ligne posent un problème d'ordre (pas de serveur pour les ordonner) → limiter au 1 à 1 et petits groupes, ou messages de secours séparés.
- Effort : XL.
- Risques : batterie, vie privée (les annonces Bluetooth peuvent pister un appareil), contexte légal (Inde), fausse promesse de portée ; intérêt faible en France hors crise → priorité basse.

### Gaps
- Chiffres de téléchargement venant du développeur seulement ; aucune donnée France.

## 12. Synthèse et classement proposé (inférence)

### Takeaway
Par rapport utilité/effort/risque pour Shhgone : (1) multi-appareil sans téléphone principal, (2) transcription des vocaux sur l'appareil, (3) partage d'écran + salon vocal sans sonnerie (sur la base des appels existants), (4) fichiers lourds avec reprise puis espace partagé de groupe, (5) SOS/position chiffrée (apps natives), (6) traduction en direct ; à reporter : chaînes publiques (risque DSA), maillage hors ligne (XL, demande ponctuelle), preuves d'âge (dépend de l'EUDI).

### Cited Findings
- Voir les sections 1 à 11 (aucune source nouvelle ici).

### Inferences
- Toutes les fonctions d'IA (traduction, transcription, sous-titres) partagent une même brique : un modèle vocal local téléchargé à la demande ; la construire une fois sert trois fonctions.
- Les fonctions 5 (talkie-walkie), 9 (dépenses) et la partie « listes » de 3 sont plus petites que l'échelle « appels » demandée ; elles sont à présenter comme parties d'une grande fonction (« espace du groupe »), pas seules.
- Signalements selon les règles du projet : localisation en arrière-plan, maillage Bluetooth et appels traduits par le système ne marchent que dans les apps natives (pas sur le site) ; chaînes publiques et espace de fichiers ouvrent des obligations d'hébergeur (DSA) à faire relire par un juriste ; tout modèle d'IA servi doit l'être par notre serveur (pas de CDN), avec empreinte vérifiée.

### Gaps
- Aucun sondage récent (2024–2026) trouvé qui classe directement ces fonctions par demande des utilisateurs de messageries privées ; les signaux sont indirects (lancements des concurrents, chiffres d'usage, tickets, polémiques).
