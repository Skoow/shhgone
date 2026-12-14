# Messageries anonymes / décentralisées « sans numéro » restées confidentielles : Session, SimpleX Chat, Briar, Berty, Status, Tox/qTox

Notes de recherche, état au 14 décembre 2026. Méthode et limites : recherche web seulement. L'ouverture des pages était bloquée dans cette session : briarproject.org, privacyguides.org et discuss.privacyguides.net ne sont pas autorisés par le réseau. Les constats ci-dessous viennent donc des extraits renvoyés par le moteur de recherche, pas d'une lecture complète des pages ; il faudra les vérifier avant de les citer tels quels. Reddit n'est apparu qu'à travers des miroirs (redlib). Je n'ai trouvé aucune synthèse d'avis des magasins d'applications, sauf pour Berty (petit échantillon). Les dates sont indiquées quand la source les donne.

## Q1 — Problèmes concrets par application : de quoi se plaignent les utilisateurs et les critiques, quelle est leur fréquence, ce qui a fait partir les gens ou les a empêchés de recommander l'app, et ce qui est apprécié

### Takeaway
Les plaintes reviennent dans les six projets : messages qui arrivent mal ou en retard dès que l'app n'est pas au premier plan, notifications peu fiables ou coûteuses en batterie (aucune passerelle Google/Apple), pas de multi-appareils ou un multi-appareils fragile, groupes qui passent mal à l'échelle, sauvegardes absentes. À cela s'ajoutent des polémiques de confiance : Session (choix cryptographiques, jeton, déménagement) et Status (jeton SNT, licenciements, application mobile abandonnée). Ce qui est apprécié partout : l'inscription sans numéro ni e-mail, l'absence de serveur central et des équipes qui répondent publiquement aux critiques (SimpleX, Session).

### Cited Findings

#### Session (Oxen Privacy Tech Foundation, puis Session Technology Foundation, Suisse)
- **Confidentialité persistante (PFS) retirée en 2021**, pour des raisons de stabilité liées à la décentralisation. C'est la critique de sécurité la plus reprise. Un protocole « V2 » qui rétablit la PFS et ajoute une couche post-quantique a été annoncé en décembre 2025 ; il n'était alors pas finalisé, avec des détails promis pour 2026. — [Privacy Guides News, 3 déc. 2025](https://www.privacyguides.org/news/2025/12/03/session-messenger-adds-pfs-pqe-and-other-improvements/)
- **Article de Soatok « Don't Use Session (Signal Fork) », janvier 2025** : les clés Ed25519 ne reposeraient que sur 128 bits d'entropie, ce qui affaiblit les attaques groupées sur un grand nombre de comptes. Session répond que ce choix permet une phrase de récupération de 13 mots au lieu de 25, que l'audit Quarkslab l'avait déjà relevé et qu'une attaque contre un compte précis coûte toujours ≈2^127 opérations. La controverse n'est pas tranchée, mais elle a beaucoup circulé (oss-security, Privacy Guides, Lemmy). — [oss-security, 15 jan. 2025](https://openwall.com/lists/oss-security/2025/01/15/2) ; [fil Privacy Guides](https://discuss.privacyguides.net/t/don-t-use-session-signal-fork-article/24006) ; [réponse de Session](https://getsession.org/blog/a-response-to-recent-claims-about-sessions-security-architecture)
- D'après le fil Privacy Guides, l'audit de 2025 n'a duré que 10 jours. — [Privacy Guides forum](https://discuss.privacyguides.net/t/don-t-use-session-signal-fork-article/24006.md)
- **Attaques académiques publiées en 2026** :
  - WOOT '26 (Urushigaki, Kimura, Tanaka, Isobe) : pas d'authentification mutuelle des clés publiques et pas de lien cryptographique avec des compteurs monotones. Des nœuds serveurs malveillants peuvent donc substituer des clés, supprimer ou dupliquer des messages en silence et en changer l'ordre apparent. — [USENIX WOOT '26](https://www.usenix.org/node/320162) ; [ePrint 2026/1247](https://eprint.iacr.org/2026/1247)
  - Un second article, « Practical Attacks on Session Messenger and Oxen Blockchain » (Yu, Haines), a été présenté à EuroS&P. — [ePrint 2026/773](https://eprint.iacr.org/2026/773)
- **Livraison et notifications** :
  - Un utilisateur rapporte des messages en retard « jusqu'à une demi-heure » dans un groupe familial et envisage de passer à SimpleX (témoignage isolé). — [Privacy Guides News / commentaires](https://www.privacyguides.org/news/2025/12/03/session-messenger-adds-pfs-pqe-and-other-improvements.md)
  - En mode « lent », sans Firebase, les notifications ne fonctionnent pas sur GrapheneOS. Selon un utilisateur, Session a « plus de bugs que les autres messageries », ce qui est un problème difficile pour une messagerie décentralisée. — [GrapheneOS forum](https://discuss.grapheneos.org/d/14422-session-messenger-slow-mode-notifications-not-working)
  - La relève en arrière-plan peut être retardée ou peu fiable quand le système limite les activités de fond. — [Cointelegraph](https://cointelegraph.com/explained/the-future-of-secure-messaging-why-decentralization-matters-more-than-ever)
- **Bugs historiques (2020)**, d'après les notes de version de Session :
  - messages bloqués sur « encrypting message » à cause de la preuve de travail ;
  - erreurs quand l'horloge de l'appareil dérive par rapport aux nœuds ;
  - photos de profil non synchronisées entre appareils liés ;
  - groupes fermés de taille limitée, avec des « shared sender keys » prévues pour les agrandir.
  — [Session release roundup 1](https://getsession.org/session-release-roundup-1) ; [roundup 5](https://getsession.org/session-release-roundup-5)
- **Confiance et gouvernance** :
  - L'équipe a quitté l'Australie pour la Suisse (oct.-nov. 2024) après une visite de la police fédérale chez un employé. — [404 Media](https://www.404media.co/encrypted-chat-app-session-leaves-australia-after-visit-from-police-2/) ; [TechRadar](https://techradar.com/computing/cyber-security/undermining-your-privacy-session-says-no-and-leaves-australia)
  - Le 21 mai 2025, le réseau est passé des nœuds Oxen au « Session Network » avec un nouveau Session Token (jeton de staking des nœuds, sans fonction de confidentialité). — [CyberInsider](https://cyberinsider.com/?p=253837)
  - Les tensions financières sont publiques : un article TechRadar porte sur les utilisateurs qui « aident à garder le projet en vie ». — [TechRadar](https://techradar.com/vpn/vpn-privacy-security/a-critical-tool-for-fighting-against-an-orwellian-future-why-users-of-this-encrypted-messaging-app-are-helping-keep-the-project-alive)
  - Vitalik Buterin a donné 128 ETH à Session et autant à SimpleX. — [Cointelegraph via TradingView](https://ru.tradingview.com/news/cointelegraph:fde652eda094b:0-buterin-donates-to-2-projects-pushing-next-steps-of-digital-privacy)
- **Ce qui est apprécié** : aucun numéro de téléphone à l'inscription, routage en oignon, identifiant + phrase de récupération, équipe qui répond publiquement aux critiques. — [Similarweb](https://www.similarweb.com/app/google/network.loki.messenger/) ; [réponse Session](https://getsession.org/blog/a-response-to-recent-claims-about-sessions-security-architecture)

#### SimpleX Chat
- **Batterie et notifications sur Android** : c'est la plainte la plus fréquente sur les forums (Privacy Guides, GrapheneOS, Lemmy, 2022-2025).
  - Le mode « instantané » consomme trop au repos et certains ont désinstallé l'app pour cette raison. Le mode « périodique » règle la batterie mais retarde les messages.
  - Cause : pas de passerelle Google (FCM). Une demande UnifiedPush est ouverte (issue #1081).
  - D'après un message de 2024, la consommation a baissé « pas mal » après l'arrivée du routage privé et des correctifs de stabilité.
  — [GrapheneOS forum](https://discuss.grapheneos.org/d/1437-simplex-chat/28) ; [Privacy Guides « How's SimpleX? »](https://discuss.privacyguides.net/t/hows-simplex/16593) ; [page 3 : UnifiedPush #1081](https://discuss.privacyguides.net/t/hows-simplex/16593?page=3)
- **Messages qui n'arrivent pas ou plus** : fil r/SimpleXChat « Sometimes SimpleX stops receiving messages » (2025) et fil « service inconsistency » (27 nov. 2024). Selon un utilisateur, un bug de messages perdus semblait corrigé dans la dernière version. — [r/SimpleXChat (miroir)](https://reddit.birdcat.cafe/r/SimpleXChat/comments/1l1jhn5/sometimes_simplex_stops_receiving_messages) ; [r/SimpleXChat nov. 2024 (miroir)](https://axebps-redlib.hf.space/r/SimpleXChat/comments/1h1edwb/simplex_chat_service_inconsistency)
- **Pas de vrai multi-appareils** : c'est la plainte n°1 sur Lemmy.
  - Ce qui existe : relier l'ordinateur au téléphone sur le réseau local. Le contournement courant est un compte par appareil, tous ajoutés aux groupes.
  - Les développeurs refusent le multi-appareils pour des raisons techniques.
  - Un utilisateur veut « mobile et ordinateur sans perdre l'historique ».
  — [Lemmy « A few SimpleX shortcomings »](https://lemmy.4rs.nl/post/7160/27310) ; [Mastodon via scribe.disroot](https://scribe.disroot.org/post/1699233/3232536) ; [salon Matrix](https://view.matrix.org/room/!gZIybRcSrvAeBgLTmm:matrix.org)
- **Groupes en maillage complet** : chaque message est envoyé à chaque membre, donc le trafic explose avec la taille du groupe et la fiabilité baisse. Le développeur le reconnaît et dit y travailler. — [Lemmy](https://lemmy.4rs.nl/post/7160/27097) ; [fil X du développeur](https://threadreaderapp.com/thread/1841559656495554684.html)
- **Métadonnées** : sur HN, maqp affirme qu'un serveur peut déduire une partie du graphe social ; le fondateur répond que le routage privé protège les IP des serveurs de destination. — [HN (miroir)](https://hn.svelte.dev/item/41355781)
- **Réputation** : un article Wired, repris par la presse, a présenté SimpleX comme un refuge de l'extrême droite après Telegram ; la communauté parle d'une « attaque ». — [inkl](https://www.inkl.com/news/far-right-extremists-flee-from-telegram-to-simplex-over-privacy-features) ; [scribe.disroot](https://scribe.disroot.org/post/1056831/2174840)
- **Financement** :
  - Capital-risque : pré-amorçage mené par Jack Dorsey, ≈1,3 M$, et ≈370 k$ en juillet 2022 selon Wikipedia ; campagne de financement participatif Wefunder ; don de Buterin.
  - Des « Community Vouchers », jetons d'usage pour financer les serveurs, sont annoncés pour 2026. Je n'ai trouvé aucune critique publiée de ces jetons.
  — [Wikipedia](https://en.wikipedia.org/wiki/SimpleX_Chat) ; [Wefunder](https://wefunder.com/simplexchat) ; [IQ.wiki](https://iq.wiki/wiki/simplex-chat)
- **Ce qui est apprécié** : aucun identifiant d'utilisateur, même pas une clé publique permanente ; connexion par lien ou QR ; serveurs auto-hébergeables ; développeur très présent pour répondre. — [Privacy Guides forum](https://discuss.privacyguides.net/t/hows-simplex/16593) ; [HN](https://hn.svelte.dev/item/41355781)

#### Briar
- **En maintenance depuis le 9 juillet 2026** : seulement des correctifs de sécurité et de bugs. Il n'y a pas de financement et l'équipe ne voulait pas en chercher sans plan à long terme ; elle a failli arrêter complètement et ne continue que parce que de nouveaux utilisateurs arrivent toujours.
  - D'après la couverture du sujet, l'annonce cite comme problèmes de longue date : forte consommation de batterie et fonctionnement de fond peu fiable sur Android, pas de sauvegarde du compte, pas de pièces jointes.
  — [Briar news](https://briarproject.org/news/2026-maintenance-mode/) ; [AlternativeTo](https://alternativeto.net/news/2026/7/secure-messaging-app-briar-enters-maintenance-mode-will-only-receive-bug-and-security-fixes/) ; [fil Privacy Guides](https://discuss.privacyguides.net/t/briar-is-in-maintenance-mode/39160)
- **Batterie** : un ticket rapporte qu'environ 25 % de l'énergie totale du téléphone part dans Briar et que le téléphone est vide « en quelques heures ». Une autre proposition consiste à ne se connecter qu'en charge, après des tests où la consommation était élevée. — [Briar issue #1025](https://code.briarproject.org/briar/briar/issues/1025) ; [issue #2246](https://code.briarproject.org/briar/briar/-/issues/2246)
- **Pas d'iOS** : Apple n'autorise pas les connexions réseau longues en arrière-plan (déclaration de 2018). C'est un mur architectural : je n'ai trouvé aucune version iOS sortie depuis, ce qui exclut tous les contacts sur iPhone. — [GSMArena 2018](https://www.gsmarena.com/torbased_messenger_briar_gets_its_first_stable_version-news-30996.php) ; [briar-devel 2018](https://sourceforge.net/p/briar/mailman/message/36415432)
- **Ce qui est apprécié** : fonctionne sans Internet (Bluetooth, Wi-Fi, Tor), pensé pour les militants et les coupures de réseau ; les utilisateurs ont demandé que le projet continue. — [AlternativeTo](https://alternativeto.net/news/2026/7/secure-messaging-app-briar-enters-maintenance-mode-will-only-receive-bug-and-security-fixes/)

#### Berty
- **Peu d'avis, et médiocres** :
  - 3,05/5 sur 22 notes (AppBrain).
  - Plaintes : plantages fréquents, app qui ne s'ouvre pas, impossible d'envoyer photos ou vocaux via Tor (avis de 2026).
  — [AppBrain](https://www.appbrain.com/appstore/berty-messenger/ios-1535500412) ; [JustUseApp](https://justuseapp.com/en/app/1535500412/berty-messenger/reviews)
- **L'équipe elle-même dit que l'app n'est pas « war-ready »** : problèmes de stabilité en 4G découverts après une version de fin 2021, et Berty ne doit pas encore servir de messagerie « à l'épreuve de la guerre ». — [Berty blog](https://berty.tech/blog/berty-not-war-ready/)
- **Fonctions manquantes** : pas d'appels voix ou vidéo, pas de sauvegarde chiffrée. — [itechguides](https://www.itechguides.com/products/berty-messenger/)
- **Activité incertaine** :
  - La page des fonctions disait l'app Android « indisponible » pendant une mise à jour de sécurité (date inconnue).
  - Le protocole a été séparé dans Wesh Network, un kit pour développeurs.
  - Je n'ai trouvé aucune nouvelle de développement pour 2025-2026.
  — [berty.tech features](https://berty.tech/pl/features) ; [weshnet](https://gh.r-mj.com/berty/weshnet)
- **Ce qui est apprécié** : P2P hors ligne (BLE, mDNS) et absence de serveur, en principe. — [berty.tech](https://berty.tech)

#### Status (status.app, Institute of Free Technology)
- **Expérience non compétitive** : Status admet que l'expérience de « Status Mobile 1.0 » n'était pas compétitive face aux grandes apps centralisées, d'où une réécriture. — [Status blog](https://our.status.im/we-have-been-building-the-whole-time/)
- **Application mobile historique arrêtée en mai 2025** : la lettre ouverte communautaire « Status mobile is dead, long live Status mobile » l'attribue à l'IFT et critique le comportement de l'équipe desktop envers les contributeurs mobiles. Version officielle : dernière version v2.34.4 (oct. 2025), puis nouvelle app mobile unifiée tirée du code desktop, avec migration. — [forum Status](https://discuss.status.app/t/status-mobile-is-dead-long-live-status-mobile/5010) ; [Status blog](https://status.app/blog/legacy-mobile-app-v2-34-4-unified-mobile-app-and-whats-next)
- **Décentralisation partielle** : les apps mobiles dépendent entièrement de flottes de nœuds Relay et History hébergés dans le cloud par Status. Certaines fonctions des Communautés ont été retirées du desktop faute d'équivalent sur mobile. — [Status blog](https://our.status.im/status-desktop-why-and-what/) ; [hackmd Status desktop](https://hackmd.io/@status-desktop/Hy9E2Mqh_)
- **Instabilité de l'équipe** :
  - Licenciements de 25 % en 2018, liés au marché crypto.
  - « Licenciements massifs » d'août 2024, qui ont réduit de moitié les équipes de l'app.
  — [CoinDesk 2018](https://coindesk.com/ethereum-chat-startup-status-lays-off-25-of-staff) ; [forum Status](https://discuss.status.app/t/status-mobile-is-dead-long-live-status-mobile/5010)
- **Jeton SNT** : Status annonçait plus de 50 000 utilisateurs actifs mensuels en avril 2026, alors que l'activité on-chain du SNT est bien plus faible selon le suivi de tiers. L'adoption réelle est donc contestée. — [yellow.com](https://yellow.com/pt-br/asset/snt)
- **Ce qui est apprécié** : intègre messagerie, portefeuille Ethereum et Communautés ; inscription par clé, sans numéro. — [Gemini Cryptopedia](https://www.gemini.com/en-SG/cryptopedia/status-app-snt-coin-status-network)

#### Tox / qTox
- **Client phare abandonné** : le dépôt qTox est archivé depuis le 12 février 2023 (« unmaintained »). TokTok, l'équipe de toxcore, a repris un fork, dont je n'ai pas vérifié l'activité. — [GitHub qTox](https://www.github.com/qTox/qTox) ; [Wikipedia Tox](https://Www.Wikipedia.org/wiki/Tox_(protocol))
- **Sécurité** :
  - Poignée de main vulnérable au KCI (c-toxcore #426) ; un utilisateur cite ce défaut pour avoir arrêté Tox (2020).
  - Une refonte de la poignée de main a été publiée en mars 2023.
  - Ancienne faille toxcore : l'IP d'une cible pouvait être retrouvée à partir de son seul Tox ID.
  — [Wikipedia Tox](https://Www.Wikipedia.org/wiki/Tox_(protocol)) ; [libreplanet 2020](https://lists.libreplanet.org/archive/html/remotecommunication/2020-05/msg00004.html) ; [blog Tox](https://blog.tox.chat/page/2)
- **Pas de vrai message hors ligne** : un message ne part que quand les deux contacts sont en ligne (« pseudo-offline »). aTox n'a ni messages hors ligne ni groupes. — [wiki Tox](https://wiki.tox.chat/users/offline_messaging) ; [Linux Pro Magazine](https://www.linuxpromagazine.com/Online/Features/Tox/(offset)/6)
- **Batterie sur mobile** : le P2P permanent consomme plus. TRIfA a dû utiliser Firebase et un serveur tiers pour les notifications. Constat des développeurs : impossible d'approcher l'efficacité des notifications push avec du Tox pur. — [TRIfA OFFLINE_MESSAGES](https://www.github.com/zoff99/ToxAndroidRefImpl/blob/zoff99/dev003/OFFLINE_MESSAGES.md) ; [toxcore #1251](https://github.com/irungentoo/toxcore/issues/1251)
- **Ce qui est apprécié** : voix, vidéo et fichiers en P2P sans serveur, logiciel libre. — [gHacks](https://www.ghacks.net/?p=158050)

### Inferences
- Le motif d'abandon qui revient le plus souvent est l'enchaînement « mes messages arrivent en retard ou pas du tout » puis « je ne peux pas convaincre ma famille ». Il touche Session, SimpleX, Briar et Tox. Les polémiques de sécurité (Session) font surtout perdre les recommandations des prescripteurs (Privacy Guides, chercheurs). C'est grave, car ces projets n'ont pas de marketing et vivent de ces recommandations.
- Le manque de multi-appareils et de sauvegardes fait perdre l'historique au premier changement de téléphone. C'est un irritant fort même pour les utilisateurs convaincus.
- Les jetons crypto (Session Token, SNT, et bientôt les « vouchers » de SimpleX) créent un soupçon de conflit d'intérêts. Pour Status, le jeton a en plus lié l'équipe aux cycles du marché, d'où des licenciements en 2018 et en 2024.

### Gaps
- Je n'ai obtenu aucun fil Reddit, Hacker News ou YouTube dans le texte complet : les pages sont bloquées par le réseau et la recherche n'a renvoyé que des miroirs.
- Je n'ai trouvé aucune synthèse fiable des avis App Store et Play Store pour Session, SimpleX ou Status.
- Je n'ai trouvé aucune source sur la limite actuelle des groupes Session (100 membres pour les groupes fermés selon des connaissances antérieures, non confirmé ici).
- Je n'ai trouvé aucune critique publiée des « Community Vouchers » de SimpleX.
- Je n'ai trouvé aucune source sur l'état réel de Berty et du fork qTox de TokTok en 2025-2026.

## Q2 — Problèmes inhérents à l'architecture (pas d'identifiant, P2P, routage en oignon) ou défauts d'exécution corrigibles ?

### Takeaway
Ce qui est inhérent : les notifications sans le push d'Apple ou de Google, le P2P pur sur iOS, les groupes en maillage complet et le multi-appareils sans serveur qui garde un état. Les projets qui s'en sortent le mieux acceptent un relais ou un serveur de stockage et un compromis sur le push. Ce qui est corrigible : les bugs de livraison, les sauvegardes, la stabilité réseau, et une partie des choix cryptographiques (PFS de Session, KCI de Tox), qui ont d'ailleurs commencé à être corrigés.

### Cited Findings
- **Inhérent, iOS** : Apple n'autorise pas les connexions longues en arrière-plan, donc pas de Briar sur iOS. — [GSMArena 2018](https://www.gsmarena.com/torbased_messenger_briar_gets_its_first_stable_version-news-30996.php)
- **Inhérent, push** :
  - Sans FCM, il faut un service permanent qui coûte de la batterie (SimpleX, Session en mode lent).
  - Tox pur ne peut pas égaler l'efficacité du push ; TRIfA a fini par utiliser Firebase.
  — [GrapheneOS forum](https://discuss.grapheneos.org/d/1437-simplex-chat/28) ; [GrapheneOS forum Session](https://discuss.grapheneos.org/d/14422-session-messenger-slow-mode-notifications-not-working) ; [TRIfA](https://www.github.com/zoff99/ToxAndroidRefImpl/blob/zoff99/dev003/OFFLINE_MESSAGES.md)
- **Inhérent au P2P strict** : pas de stockage intermédiaire, donc un message attend que les deux appareils soient en ligne (Tox, Briar). — [wiki Tox](https://wiki.tox.chat/users/offline_messaging)
- **Inhérent aux groupes décentralisés** : le maillage complet et l'envoi à chaque membre font que le coût croît avec la taille du groupe (SimpleX, reconnu par le développeur). — [fil X](https://threadreaderapp.com/thread/1841559656495554684.html)
- **Choix de conception de Session** : la PFS a été retirée pour la stabilité, ce n'était pas une fatalité, et le V2 annonce son retour. Les 128 bits de clé ont été choisis pour une phrase de 13 mots. — [Privacy Guides News](https://www.privacyguides.org/news/2025/12/03/session-messenger-adds-pfs-pqe-and-other-improvements/) ; [réponse Session](https://getsession.org/blog/a-response-to-recent-claims-about-sessions-security-architecture)
- **« Décentralisé » en pratique** : le mobile Status repose entièrement sur des nœuds cloud gérés par Status. — [Status blog](https://our.status.im/status-desktop-why-and-what/)
- **Exécution** :
  - Bugs de preuve de travail et d'horloge corrigés (Session, 2020).
  - Batterie réduite après des correctifs (SimpleX, 2024).
  - Stabilité 4G (Berty).
  — [Session roundup 1](https://getsession.org/session-release-roundup-1) ; [Privacy Guides forum](https://discuss.privacyguides.net/t/hows-simplex/16593) ; [Berty blog](https://berty.tech/blog/berty-not-war-ready/)

### Inferences
- Un service qui garde des messages chiffrés temporairement (boîte de dépôt, comme les files de SimpleX ou les nœuds de stockage de Session) est indispensable pour une livraison asynchrone fiable. Le P2P pur (Briar, Tox, Berty) échoue sur mobile.
- Des notifications fiables demandent soit APNs/FCM avec une charge vide (« réveille-toi », sans contenu), soit d'accepter des retards. Refuser toute passerelle revient à accepter la batterie ou les retards.

### Gaps
- Je n'ai trouvé aucune mesure indépendante comparée de latence ou de batterie entre ces apps.

## Q3 — Chiffres d'adoption, et pourquoi la croissance a stagné

### Takeaway
Les chiffres sont rares et souvent fournis par les projets eux-mêmes. SimpleX annonce ≈430-480 k utilisateurs actifs mensuels et 2,5 à 3 M de téléchargements. Session compte ≈4,9 M d'installations Android selon des estimations tierces. Status annonce plus de 50 k actifs mensuels (avril 2026). Aucun chiffre n'a été trouvé pour Briar, Berty ou Tox. La stagnation tient à l'effet de réseau (il faut convaincre ses proches), à la friction de fiabilité et au financement fragile : Briar en maintenance, qTox archivé, Status a licencié.

### Cited Findings
- SimpleX : « 430 000+ utilisateurs actifs mensuels sans marketing, 2,5 M de téléchargements », puis « 480 000 actifs mensuels, plus de 3 M de téléchargements » (chiffres de l'entreprise sur Wefunder). It's FOSS parle de « 400 k+ utilisateurs ». — [Wefunder](https://wefunder.com/simplexchat) ; [It's FOSS](https://itsfoss.com/news/simplex-chat-investment-drive/)
- Session : ≈4,9 M d'installations Android et ≈152 k par mois (estimation AppGoblin, début 2026) ; iOS ≈206 k installations et ≈20 k actifs mensuels (estimation). Aucun chiffre officiel d'actifs mensuels trouvé. — [AppGoblin Android](https://appgoblin.info/apps/network.loki.messenger) ; [AppGoblin iOS](https://appgoblin.info/apps/1470168868)
- Status : plus de 50 000 actifs mensuels annoncés en avril 2026 (déclaration de l'entreprise, contredite par la faible activité on-chain du SNT). — [yellow.com](https://yellow.com/pt-br/asset/snt)
- Briar : pas de chiffre, mais le projet dit que « de nouveaux utilisateurs continuent d'arriver ». La cause de la stagnation est le financement. — [AlternativeTo](https://alternativeto.net/news/2026/7/secure-messaging-app-briar-enters-maintenance-mode-will-only-receive-bug-and-security-fixes/)
- Berty : 22 notes sur l'App Store (AppBrain), ce qui indique une audience très faible. — [AppBrain](https://www.appbrain.com/appstore/berty-messenger/ios-1535500412)

### Inferences
- Même le plus gros de ce groupe (Session, quelques millions d'installations) reste à quelques ordres de grandeur de Signal. Les installations ne deviennent pas des utilisateurs actifs : l'estimation iOS de Session donne environ 10 % d'actifs mensuels par rapport aux installations.

### Gaps
- Je n'ai trouvé aucune donnée de rétention ni d'enquête sur les raisons de départ. Les causes sont déduites de témoignages de forums, pas de statistiques.
