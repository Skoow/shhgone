# Médias éphémères dans les messageries (vue unique, messages éphémères, captures d'écran, caméra, séries)

Notes rédigées le 14 décembre 2026. Avertissement de méthode : les sites officiels (faq.whatsapp.com, support.signal.org, help.snapchat.com, telegram.org, techcrunch.com, 9to5mac.com) n'étaient pas joignables depuis la session (réseau limité) ; seules les recherches web (extraits) ont fonctionné. Les faits ci-dessous viennent donc des extraits de recherche, sources secondaires pour la plupart ; chaque fait daté avant 2025 est signalé « (ancien) ». À revérifier sur les pages officielles avant de s'en servir dans un document public.

## 1. Comportements exacts par app : vue unique, captures, revisionnage

### Takeaway
Aucune app n'empêche réellement la copie : WhatsApp bloque la capture de la vue unique sur mobile (sans prévenir l'expéditeur) ; Snapchat, Instagram (mode éphémère) et Telegram (chats secrets sur iOS) **préviennent** l'expéditeur ; Telegram (chats secrets sur Android) bloque. Signal bloque les captures depuis novembre 2026, mais pour écarter les assistants IA, pas pour la vue unique, et ne prévient jamais. La vue unique de WhatsApp a été contournable en 2024 (clients modifiés, Web).

### Cited Findings
**WhatsApp**
- Blocage des captures de la vue unique annoncé puis déployé en 2022 (ancien) ; sur iOS, la capture montre une page « Screenshot Blocked » au lieu de l'image ; sur Android, la capture est empêchée — [Lowyat 2022](https://www.lowyat.net/2022/290698/whatsapp-view-once-screenshot-blocking/) ; [Android Police](https://www.androidpolice.com/whatsapp-starts-blocking-screenshots-view-once-images-videos/).
- Aucune notification à l'expéditeur en cas de tentative de capture — [Lowyat](https://www.lowyat.net/2022/290698/whatsapp-view-once-screenshot-blocking/) ; [AirDroid](https://www.airdroid.com/app-tips/whatsapp-screen-capture-blocked/).
- Le blocage ne couvre pas les Statuts ; un second téléphone qui photographie l'écran reste possible — [AirDroid](https://www.airdroid.com/app-tips/whatsapp-screen-capture-blocked/).
- WhatsApp a retiré l'ouverture des vues uniques sur sa version PC (2023, ancien) — [Deccan Herald](https://www.deccanherald.com/technology/whatsapp-ends-support-for-view-once-images-and-videos-on-pc-version-1158702).
- WABetaInfo explique pourquoi WhatsApp ne bloque pas les captures en général (hors vue unique) — [WABetaInfo](https://wabetainfo.com/why-doesnt-whatsapp-block-screenshots/) (contenu non lu en entier).
- **Contournement 2024** (Zengo) : la vue unique était « completely broken and can be trivially bypassed » ; le média était envoyé à **tous** les appareils du destinataire et il suffisait de mettre le drapeau « view once » à faux pour télécharger, transférer, partager ; contournable via WhatsApp Web et extensions — [The Register, sept. 2024](https://www.theregister.com/2024/09/09/whatsapp_view_once_flaw/) ; [Security Affairs](https://securityaffairs.com/168242/hacking/whatsapp-view-once-privacy-feature.html).
- Premier correctif contourné en moins d'une semaine ; correctif durable en décembre 2024 (drapeau « View Once » ajouté dans les **métadonnées non chiffrées**) ; Tal Be'ery : « The fix still allows other sender's devices that should not display a View Once message to get it » — [TechCrunch, déc. 2024](https://techcrunch.com/2024/12/09/whatsapp-fixes-bug-that-let-users-bypass-view-once-privacy-feature) ; [The Register, déc. 2024](https://www.theregister.com/2024/12/10/whatsapp_view_once/) ; [TechRadar](https://www.techradar.com/vpn/vpn-privacy-security/whatsapp-has-fixed-its-view-once-feature-but-has-left-more-of-your-data-at-risk).
- 4e contournement signalé par Zengo, que Meta ne corrigera pas car il suppose un client modifié — [SecurityWeek](https://www.securityweek.com/researcher-discovers-4th-whatsapp-view-once-bypass-meta-wont-patch/).

**Signal**
- Vue unique : option par message, le média expire après ouverture ; n'empêche pas le destinataire d'en garder une copie — [GeekChamp](https://geekchamp.com/?p=616241) (source secondaire).
- « Screen Security » (Android) / « Hide Screen in App Switcher » (iOS) : historiquement, masque l'aperçu dans le sélecteur d'apps (écran bleu avec logo) — [Signal Support](https://support.signal.org/hc/en-us/articles/360043469312-Screen-Security) ; [Android Central](https://www.androidcentral.com/how-enable-screen-security-prevent-signal-previews-showing-your-phones-multitasking-view).
- **Novembre 2026** : sur iOS 27, nouveau réglage « Block Siri AI » **activé par défaut**, qui bloque captures et enregistrements d'écran dans l'app, masque le sélecteur d'apps et empêche les assistants de lire l'écran ; désactivable, ou désactivable 10 minutes pour une capture. Sur Android, « Screen security » s'active automatiquement la première fois qu'un assistant IA essaie de lire l'écran, avec un message d'explication — [9to5Mac, 20 nov. 2026](https://9to5mac.com/2026/11/20/signal-now-blocks-screenshots-on-iphone-to-stop-siri-ai-from-seeing-chats/) ; [Digital Trends](https://digitaltrends.com/phones/signal-adds-screenshot-protections-to-stop-ai-agents-reading-chats) ; [Neoteo](https://www.neoteo.com/en/signals-ai-screenshot-blocking-differs-by-platform) (extraits de recherche, article non lu en entier).
- Signal ne notifie pas les captures — [EaseUS 2026](https://recorder.easeus.com/screen-recording-resource/does-signal-notify-screenshots.html) (source commerciale, à confirmer).

**Snapchat**
- Notification à l'expéditeur pour captures **et** enregistrements d'écran de snaps, chats et stories (pas de l'écran d'accueil) — [iGeeksBlog](https://www.igeeksblog.com/how-to-screenshot-on-snapchat-without-them-knowing/) ; [Guiding Tech](https://www.guidingtech.com/take-a-screenshot-on-snapchat-without-them-knowing/).
- Revisionnage : un replay par snap pour les comptes gratuits, davantage avec Snapchat+ (deux selon une source) — [Online Tech Tips](https://www.online-tech-tips.com/how-to-replay-a-snap-on-snapchat/) ; [Digital Trends](https://www.digitaltrends.com/social-media/how-to-replay-a-snapchat/). L'expéditeur est-il prévenu du replay ? Sources **contradictoires** : oui selon [Mic](https://mic.com/articles/164478/how-to-replay-a-snapchat-here-s-who-finds-out-when-you-watch-their-snaps-again), non selon [Lilach Bullock](https://www.lilachbullock.com/does-snapchat-notify-when-you-replay-a-snap/).
- Contournements connus : second appareil, mode avion sur iPhone (peu fiables) ; risque de suspension du compte si Snapchat détecte un outil tiers — [Guiding Tech](https://www.guidingtech.com/take-a-screenshot-on-snapchat-without-them-knowing/) ; [Appuals](https://appuals.com/how-to-reopen-snap).

**Telegram**
- Chats secrets : sur Android, capture bloquée (« Can't take screenshots due to security policy ») ; sur iOS, capture possible mais l'expéditeur est prévenu (une source dit que la capture est noire) — [AirDroid](https://www.airdroid.com/app-tips/does-telegram-notify-screenshot/) ; [Android Central](https://www.androidcentral.com/how-prevent-people-saving-or-taking-screenshot-your-texts-telegram).
- Une capture d'une photo/vidéo à autodestruction déclenche une notification quel que soit le type de chat — [AirDroid](https://www.airdroid.com/app-tips/does-telegram-notify-screenshot/).
- Le minuteur démarre à l'ouverture par le destinataire ; documentation officielle ancienne — [Telegram, Secret Chats](https://core.telegram.org/blackberry/secretchats).
- Bugs historiques : auto-suppression qui ne se fait pas (iOS), minuteur figé (Android, corrigé en 2020, ancien) — [Telegram Bugs](https://bugs.telegram.org/c/446).

**Instagram (mode éphémère / Vanish mode)**
- Capture ou enregistrement d'écran d'un message éphémère : les participants sont notifiés (page d'aide Instagram) — [Instagram Help](https://help.instagram.com/android-app/888592124998543).
- Pas de notification pour les DM ordinaires, stories, posts — [Kapwing](https://kapwing.com/resources/can-people-see-when-you-screenshot-on-instagram) ; [SlashGear](https://www.slashgear.com/1926451/does-instagram-seen-screenshot-notifications-what-you-need-to-know/).
- Uniquement en DM à deux (pas de groupe) ; activation en glissant vers le haut — [Proton VPN](https://protonvpn.com/blog/vanish-mode-instagram) ; [Android Authority](https://www.androidauthority.com/vanish-mode-instagram-3383318/).
- Notification envoyée même si la capture est prise en mode avion, au retour du réseau (article de lancement, ancien) ; une photo prise par un autre appareil n'est pas détectée — [Inverse](https://www.inverse.com/input/culture/instagram-makes-sexting-effortless-with-new-vanish-mode).

**Threema / Olvid**
- Threema (article non daté) : sur Android, en cas de capture détectée, le nom de l'expéditeur est retiré ; sur iPhone, simple notification — [Orange Cyber Defense](https://www.orangecyberdefense.com/be/blog/very-niche-messaging-apps-but-highly-secured). Fiabilité moyenne, à vérifier.
- Olvid : seule info trouvée, la notification lue sur un appareil disparaît des autres — [App Store Olvid](https://apps.apple.com/app/id1414865219).

### Inferences
- Deux modèles s'opposent : **bloquer sans prévenir** (WhatsApp, Telegram Android, Signal 2026) et **prévenir sans bloquer** (Snapchat, Instagram, Telegram iOS). Le second n'est qu'un dissuasif social.
- Le cas WhatsApp 2024 montre que la vue unique n'est appliquée que par le **client du destinataire** : un client modifié l'ignore toujours. Toute app qui envoie la clé du média au destinataire lui donne de quoi le garder.
- Les captures de Signal en 2026 visent les IA du système : nouveau motif de blocage, plus parlant que « empêcher la copie ».

### Gaps
- Règles exactes de la vue unique WhatsApp (expiration du média non ouvert, signalement) et de Signal (comportement sur ordinateur) : pages officielles inaccessibles.
- Détails officiels Snapchat (durée de conservation des snaps non ouverts, notification du replay en 2026).
- iMessage : aucune source trouvée sur une vue unique ; à ma connaissance iMessage n'a ni vue unique ni messages éphémères (seule une rétention 30 jours/1 an des messages existe), **non vérifié**.
- Threema et Olvid : existence et réglages de messages éphémères / lecture unique non confirmés par une source récente.

## 2. Ce qui est techniquement applicable (iOS, Android, navigateur) et la limite du second appareil

### Takeaway
Android peut **bloquer** (FLAG_SECURE) et, depuis Android 14/15, **détecter** captures et enregistrements ; iOS ne peut que **détecter** (notification après coup, `isCaptured` pour l'enregistrement), aucun API public ne bloque la capture. Rien n'empêche de photographier l'écran avec un autre appareil.

### Cited Findings
- iOS : `userDidTakeScreenshotNotification` arrive **après** la capture ; réponse sur les forums Apple : « There is no means by which an application can prevent a screenshot » — [Apple Developer Forums](https://developer.apple.com/forums/thread/93362) ; [thread iOS 17](https://developer.apple.com/forums/thread/736112).
- `UIScreen.isCaptured` indique si l'écran est cloné (enregistrement, recopie AirPlay) ; `capturedDidChangeNotification` à chaque changement ; Apple QA1970 propose d'arrêter la lecture et d'afficher un message — [Apple, isCaptured](https://developer.apple.com/documentation/uikit/uiscreen/iscaptured) ; [Apple QA1970](https://developer.apple.com/library/content/qa/qa1970/_index.html).
- Astuce répandue (champ `isSecureTextEntry` caché) : ne bloque pas la première capture sur iOS 17 bêta selon un développeur — [Apple Forums 736112](https://developer.apple.com/forums/thread/736112). Signal a pourtant obtenu un blocage sur iOS 27 en 2026 — [9to5Mac](https://9to5mac.com/2026/11/20/signal-now-blocks-screenshots-on-iphone-to-stop-siri-ai-from-seeing-chats/) ; le mécanisme (API nouvelle d'iOS 27 ou astuce) n'est pas précisé dans les extraits.
- Android `FLAG_SECURE` : empêche captures et affichage sur un écran non sécurisé (TV, projecteur) ; ne détecte rien — [Android Developers, Secure sensitive activities](https://developer.android.com/security/fraud-prevention/activities?hl=en).
- Android 14 : permission `DETECT_SCREEN_CAPTURE` et rappel `onScreenCapture()` ; seulement pour la combinaison de touches matérielles, pas d'ADB ; aucun accès à l'image — [Android Developers, Screenshot detection](https://developer.android.com/about/versions/14/features/screenshot-detection).
- Android 15 : permission `DETECT_SCREEN_RECORDING` et rappel via WindowManager ; détecte aussi les apps MediaProjection ; masque automatiquement les champs de mot de passe pendant l'enregistrement — [Guardsquare](https://guardsquare.com/blog/android-15-screen-spying-protection) ; [ProAndroidDev](https://proandroiddev.com/screen-recording-detection-android-15-26ee709b66b4).
- Expo (React Native) expose une API de capture d'écran — [Expo ScreenCapture](https://docs.expo.dev/versions/latest/sdk/screen-capture).
- Communication honnête : Instagram reconnaît qu'une caméra physique échappe à la détection ; WhatsApp ne prévient pas ; Signal en 2026 permet de désactiver 10 min et explique quand la protection s'active — [Inverse](https://www.inverse.com/input/culture/instagram-makes-sexting-effortless-with-new-vanish-mode) ; [9to5Mac](https://9to5mac.com/2026/11/20/signal-now-blocks-screenshots-on-iphone-to-stop-siri-ai-from-seeing-chats/).

### Inferences
- **Pour un site web (Shhdrop aujourd'hui)** : aucun API de navigateur ne bloque ni ne signale une capture (connaissance générale, aucune source trouvée qui dise le contraire) ; un « voir une fois » web ne peut garantir que l'effacement côté serveur et côté page, pas l'absence de copie. À dire franchement dans l'interface (une ligne dans l'info « i »), jamais « impossible à capturer ».
- **Pour les futures apps Flutter** : FLAG_SECURE sur Android, détection `isCaptured` + flou sur iOS sont faisables sans SDK tiers ; une notification « capture prise » sur iOS révélerait au serveur un événement (métadonnée) : à envoyer chiffré de bout en bout dans le salon si on le fait.
- Une notification de capture est contournable (second appareil, client modifié) et crée une fausse assurance ; le blocage Android est plus honnête mais n'existe pas sur iOS de façon garantie.

### Gaps
- Mécanisme exact utilisé par Signal sur iOS 27 et nouvelles API d'iOS 26/27 sur la capture : article non lisible (domaine bloqué).
- Comportement de Chrome/Safari sur les contenus protégés (DRM EME rend la vidéo noire en capture sur certains systèmes) : non recherché ; ce serait de toute façon un détournement de DRM, peu adapté.

## 3. Messages éphémères : minuteurs, réglage par défaut, « supprimer pour tous »

### Takeaway
Signal propose le plus de choix (30 s à 4 semaines, personnalisé, défaut pour les nouveaux chats, désactivé au départ) ; WhatsApp 24 h / 7 j / 90 j avec défaut global ; tous laissent le minuteur par chat. Les délais de « supprimer pour tous » varient fortement (WhatsApp ≈ 60 h, Telegram sans limite, iMessage 2 min ou 15 min selon les sources).

### Cited Findings
- Signal : Off ou 4 semaines, 1 semaine, 1 jour, 8 h, 1 h, 5 min, 30 s, plus durée personnalisée jusqu'à 4 semaines ; « Default timer for new chats » (Réglages > Confidentialité) depuis 2021 ; désactivé par défaut ; le défaut ne change pas les conversations existantes ; réglage par chat possible — [Signal blog](https://signal.org/blog/disappearing-by-default/) ; [Signal Support](https://support.signal.org/hc/en-us/articles/360007320771-Set-and-manage-disappearing-messages) ; [TechCrunch 2021](https://techcrunch.com/2021/08/10/signal-disappearing-message-settings) (ancien mais non contredit).
- WhatsApp : 24 h, 7 jours, 90 jours, Off ; minuteur par défaut pour les nouveaux chats (Compte > Confidentialité) ; ne touche pas les chats existants ; en groupe, tout participant peut changer sauf si l'admin le réserve — [WhatsApp blog, déc. 2021](https://blog.whatsapp.com/more-control-and-privacy-with-default-disappearing-messages-and-multiple-durations/?lang=en) ; [MacRumors](https://www.macrumors.com/2021/12/07/whatsapp-disappearing-messages-default-option/).
- WhatsApp « supprimer pour tous » : 7 min en 2017, ≈ 1 h en 2018, 60 h (2 j 12 h) depuis août 2022 ; modification d'un message : 15 min — [TechCrunch 2022](https://techcrunch.com/2022/08/09/whatsapp-extends-time-limit-to-delete-a-message-to-60-hours) ; [MacRumors 2018](https://www.macrumors.com/2018/03/12/whatsapp-delete-sent-messages-over-1-hour/) ; [TechCrunch, modification](https://techcrunch.com/?p=2546830).
- Telegram : suppression sans limite de temps (selon TechCrunch) ; fenêtre de 48 h citée pour la modification — [TechCrunch 2022](https://techcrunch.com/2022/08/09/whatsapp-extends-time-limit-to-delete-a-message-to-60-hours).
- iMessage « annuler l'envoi » : 15 min en bêta iOS 16 puis 2 min selon Daring Fireball (2022) ; un guide plus récent dit 15 min — **contradiction** — [Daring Fireball](https://daringfireball.net/linked/2022/08/09/whatsapp-message-unsending) ; [Techpoint Africa](https://techpoint.africa/guide/delete-text-messages-on-iphone/).
- Instagram : messages éphémères en DM à deux, effacés à la fermeture du chat — [Proton VPN](https://protonvpn.com/blog/vanish-mode-instagram).

### Inferences
- Le modèle dominant est « minuteur par conversation + défaut global pour les nouvelles conversations, sans effet rétroactif ». Les choix du salon Shhdrop (« Dès lu · 5 min · 1 h ») sont plus courts que tous les concurrents : cohérent avec une app d'éphémère, mais il n'existe pas de durée longue (1 j, 7 j) que les utilisateurs de WhatsApp/Signal attendent ; à valider avec le propriétaire.
- « Supprimer pour tous » repose aussi sur la bonne foi du client distant : même limite que la vue unique.

### Gaps
- Délai « supprimer pour tous » de Signal (souvent cité à 24 h, récemment allongé selon des rumeurs) : aucune source trouvée.
- Options actuelles de Telegram (auto-suppression 1 j / 1 sem / 1 mois, minuteurs des chats secrets) et réglages Snapchat (supprimer après lecture ou 24 h) : non confirmés (sites officiels bloqués).
- iMessage n'a pas de minuteur éphémère selon ma connaissance, non vérifié.

## 4. Caméra et créativité (Snapchat) ; ce qu'une app privée pourrait reprendre

### Takeaway
Les Lenses sont massivement utilisées (plus de 8 milliards par jour selon un article) et Snapchat les monétise (Lenses IA sponsorisées) ; les séries (« streaks ») créent attachement mais aussi pression et anxiété, au point que Snap a facilité leur restauration et les fait payer via Snapchat+.

### Cited Findings
- Lenses utilisées plus de 8 milliards de fois par jour ; Lenses IA sponsorisées introduites en début d'année (2025/2026, date à vérifier) — [t3n](https://t3n.de/news/kurz-vor-einer-milliarde-user-snapchat-rollt-zwei-lang-ersehnte-features-aus-1707600/).
- Snap : les séries sont un « fun reminder to stay in touch » ; retour de la communauté sur la pression ressentie, d'où la restauration facilitée des séries perdues (avril 2024) — [Snap Newsroom](https://newsroom.snap.com/en-GB/best-friends-streaks-and-the-solar-system).
- Étude EDRi 2025 : 33 % des jeunes ayant une série disent qu'elle influe sur leur temps d'écran — [EDRi](https://edri.org/our-work/new-study-reveals-how-young-people-are-influenced-by-gamification-features-on-snapchat/).
- « Snap-sitting » (confier ses identifiants pour garder ses séries) ; gel/restauration payants via Snapchat+, critiqués comme monétisation de l'anxiété — [ScreenWise](https://screenwiseapp.com/guides/snapchat-streaks-and-social-obligation) ; [Mobicip](https://app.mobicip.com/blog/snapchat-streaks-benefits-risks) (sites de contrôle parental, intérêt commercial).
- Snap Map : critique de partage de position en temps réel, mode fantôme recommandé — [Mobicip](https://app.mobicip.com/blog/snapchat-streaks-benefits-risks).
- Signal floute automatiquement les visages (outil de flou, pas toujours fiable) — [nextpit](https://www.nextpit.com/signal-how-to-send-photos-securely).

### Inferences
- Faisables sans traceur ni SDK tiers, sur l'appareil : dessin à main levée, texte, recadrage, flou manuel/visages (détection de visage du système sur iOS/Android, ou Canvas côté web), autocollants embarqués, filtres colorimétriques simples (Canvas/WebGL). Les Lenses de réalité augmentée reposent sur Camera Kit de Snap (SDK tiers) : exclues par les règles du projet ; une version minimale (masques 2D) demanderait un modèle de suivi du visage embarqué, coûteux pour peu d'apport.
- Les séries et « meilleurs amis » sont des mécanismes d'engagement qui exigent de compter l'activité côté serveur (métadonnées) : contraires à la confidentialité et à la règle « simplicité » ; à ne pas reprendre.
- Penser à **effacer les métadonnées EXIF** (position GPS) de toute photo envoyée : attente de base d'une app privée (connaissance générale, non sourcée ici).

### Gaps
- Données chiffrées sur l'usage des « Memories », légendes et stickers : non trouvées.
- Avis utilisateurs (stores, Reddit) sur ce qu'ils aiment ou détestent : non collectés faute de temps/accès.

## 5. Abus et sécurité : sextorsion, signalement, recours en France

### Takeaway
La sextorsion des mineurs est massive et passe par les messageries privées ; les recommandations officielles demandent de **garder les preuves** (ne pas supprimer messages et profil), ce qui entre en tension avec l'éphémère et la vue unique. Recours : 3018 (e-Enfance) en France, CyberTipline / Take It Down (NCMEC), StopNCII pour les adultes.

### Cited Findings
- NCMEC : bloquer l'auteur mais **ne pas supprimer** son profil ni les messages ; signaler à la plateforme, à la police et à la CyberTipline — [NCMEC, Sextortion](https://www.missingkids.org/theissues/sextortion) ; données 2025 publiées en 2026 — [NCMEC blog 2026](https://us.missingkids.org/blog/2026/ncmec-releases-new-sextortion-data-2025).
- Take It Down (NCMEC) pour les mineurs, StopNCII pour les adultes : retrait d'images intimes par empreinte — [GSMA, nov. 2026](https://www.gsma.com/solutions-and-impact/connectivity-for-good/public-policy/wp-content/uploads/2026/11/Recognising-and-responding-to-sexual-extortion-all-resources.pdf) ; Meta en est membre fondateur et les propose lors des signalements — [Meta Safety](https://www.meta.com/safety/topics/bullying-harassment/ncii/).
- Article de novembre 2026 sur les choix des entreprises qui rendent les abus plus difficiles à arrêter (chiffrement, éphémère) — [ADN / AP, 17 nov. 2026](https://www.adn.com/nation-world/2026/11/17/as-teen-sextortion-surges-us-tech-companies-choices-make-abuse-harder-to-stop/) (non lu en entier).
- France : un tiers des appels au 3018 concerne l'extorsion sexuelle ; en 2025, 1 231 cas signalés via messageries privées, dont 442 sur Telegram ; e-Enfance est « signaleur de confiance » (Arcom, nov. 2024) ; aide gratuite, anonyme, 7j/7 9 h–23 h (3018, appli, 3018.fr) — [e-Enfance, rapport de transparence 2025](https://e-enfance.org/en/transparency-report-2025-reports/) ; [fiche e-Enfance sextorsion](https://e-enfance.org/wp-content/uploads/2026/07/Lextorsion-sexuelle.pdf).
- Infractions : chantage (art. 312-10 C. pén.), aggravé par Internet (312-11), atteinte à l'intimité (226-2-1) — [fiche e-Enfance](https://e-enfance.org/wp-content/uploads/2026/07/Lextorsion-sexuelle.pdf).
- Campagne nationale CIIVISE/gouvernement à partir du 25 septembre 2026 sur TikTok et Snapchat — [solidarites.gouv.fr](https://solidarites.gouv.fr/la-ciivise-et-le-gouvernement-lancent-une-campagne-nationale-de-sensibilisation-la-sextorsion).
- Instagram : le mode éphémère a été critiqué dès son lancement comme facilitant le sexting — [Inverse](https://www.inverse.com/input/culture/instagram-makes-sexting-effortless-with-new-vanish-mode).

### Inferences
- Tension centrale : la vue unique rassure l'expéditeur (et peut être utilisée pour obtenir des images de mineurs) alors que la victime a besoin de preuves. Une app éphémère chiffrée de bout en bout ne peut pas modérer le contenu ; le levier honnête est : (1) dire clairement que la vue unique n'empêche pas une copie (photo d'un autre appareil) ; (2) permettre à la victime de garder une preuve **elle-même** (capture, export local) et l'orienter vers le 3018 / Pharos / plainte dans l'info « i » ; (3) un bouton de signalement qui n'envoie au serveur que ce que la victime choisit de joindre (modèle des « signalements » chiffrés de bout en bout de WhatsApp, non sourcé ici).
- Risque légal pour Shhdrop : DSA (signalement, signaleur de confiance) et obligations envers les mineurs ; à traiter dans un document juridique séparé.

### Gaps
- Comment WhatsApp/Snapchat traitent le signalement d'un média éphémère (le média est-il joint ? conservé combien de temps ?) : pages officielles inaccessibles.
- Recommandations précises d'e-Enfance sur les contenus éphémères (capture avant disparition) : non trouvées dans les extraits.
