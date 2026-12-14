# Erreurs à éviter et contraintes externes pour une messagerie privée (UE/France, E2EE, sans numéro, par pseudonyme), état au 14 décembre 2026

Note de méthode : 16 recherches et lectures. Les faits sans source trouvée lors de cette passe sont placés en « Lacunes » ou signalés « non vérifié ». Les faits antérieurs à 2025 sont datés pour signaler leur ancienneté.

## 1. Échecs et polémiques des concurrents : quelles leçons ?

### À retenir
Les échecs se classent en quatre familles : (a) promesses de sécurité fausses ou affaiblies (Telegram sans E2EE par défaut, Session sans PFS, Snapchat et l'éphémère) ; (b) refus ou impossibilité de répondre aux autorités, qui expose personnellement les dirigeants (Durov) ; (c) disparition ou abandon du produit grand public après rachat ou pivot (Wickr Me, Keybase) ; (d) abus (CSAM, arnaques) qui font fermer le service ou le font retirer des magasins. Changer de politique de confidentialité sans prévenir (WhatsApp 2021) fait fuir les utilisateurs du jour au lendemain.

### Constats sourcés

**Telegram et Pavel Durov (France, 2024)**
- Durov a été mis en examen à Paris le 28 août 2024, après quatre jours de garde à vue, pour l'ensemble des infractions visées par le réquisitoire introductif ; contrôle judiciaire avec caution de 5 M€ et interdiction de quitter la France — [Tribunal judiciaire de Paris, communiqué](https://www.tribunal-de-paris.justice.fr/sites/default/files/2024-08/2024-08-28%20-%20CP%20TELEGRAM%20mise%20en%20examen.pdf) ; [NPR](https://www.npr.org/2024/08/28/nx-s1-5091295/telegram-ceo-pavel-durov-france-indicted)
- L'enquête (section cybercriminalité du parquet de Paris, ouverte en février 2024) est partie de « l'absence quasi totale de réponse » de Telegram aux réquisitions judiciaires. Les chefs comprennent la complicité de trafic de stupéfiants, d'escroquerie en bande organisée et de blanchiment, ainsi que la **fourniture d'un moyen de cryptologie sans déclaration préalable** — [Axios](https://www.axios.com/2024/08/28/telegram-ceo-pavel-durov-probe) ; [TechCrunch](https://techcrunch.com/2024/08/29/france-formally-charges-telegram-founder-pavel-durov-over-organized-crime-on-app)
- Durov a répondu que sa localisation et son compte étaient connus des autorités et que certains services avaient écrit aux « mauvaises adresses e-mail » pour signaler des crimes — [The Register](https://www.theregister.com/2024/08/30/french_telegram_ceo/)
- Telegram n'est pas chiffré de bout en bout par défaut, contrairement à Signal et WhatsApp — [Fortune](https://fortune.com/2021/01/15/whatsapp-delays-privacy-policy-changes-after-users-defect-to-rivals-signal-and-telegram/)
- Les pseudonymes Telegram sont cherchables, ce qui permet de trouver quelqu'un sans son numéro. Les escrocs exploitent pseudonymes, groupes publics, bots et liens d'invitation, et il existe une arnaque spécifique à la « revente de pseudonyme » contre des cryptomonnaies — [NordVPN (source commerciale)](https://nordvpn.com/blog/telegram-scams/) ; [dev.to](https://dev.to/scofieldidehen/the-telegram-username-scam-how-people-are-losing-thousands-in-ton-140n). Le chiffre de 43,5 millions de groupes et canaux bloqués en 2025 pour arnaque vient d'un blog secondaire et n'est **pas vérifié**.

**Session (Oxen, Australie puis Suisse)**
- Session a retiré la confidentialité persistante (PFS) en 2021, invoquant des problèmes de stabilité de son architecture décentralisée ; Privacy Guides a cessé de le recommander pour cette raison. En décembre 2025, Session a annoncé le retour de la PFS et du post-quantique (protocole V2), non finalisé, détails attendus en 2026 — [Privacy Guides, 3 déc. 2025](https://www.privacyguides.org/news/2025/12/03/session-messenger-adds-pfs-pqe-and-other-improvements/)
- Session a quitté l'Australie pour la Suisse fin 2024 après la visite de la police au domicile d'un employé et sous la menace des pouvoirs de la législation australienne (date : octobre ou novembre 2024 selon les sources) — [404 Media](https://404media.co/encrypted-chat-app-session-leaves-australia-after-visit-from-police-2) ; [CyberInsider](https://cyberinsider.com/encrypted-messenger-session-moves-to-switzerland-amid-privacy-concerns/)
- Session dépend d'un réseau de plus de 2 000 nœuds adossés à une cryptomonnaie ; le 21 mai 2025, il est passé du réseau Oxen à son propre « Session Network » — [CyberInsider](https://cyberinsider.com/session-migrates-to-its-own-blockchain-network-for-better-control-and-security/)
- Un article ePrint de 2026 (Australian National University) signale sept vulnérabilités dans Session et la chaîne Oxen, dont une faille de consensus pouvant permettre une prise de contrôle du réseau — [IACR ePrint 2026/773](https://eprint.iacr.org/2026/773)

**Wickr Me (Amazon)**
- AWS a annoncé en novembre 2022 la fin de l'app grand public gratuite : plus d'inscriptions fin 2022, arrêt total le 31 décembre 2023. Seuls AWS Wickr et Wickr Enterprise ont été gardés — [Computerworld](https://www.computerworld.com/article/1615107/amazon-shuts-wickr-me-encrypted-messaging-service-enterprise-service-remains.html) ; [404 Media](https://404media.co/wickr-closed-down-is-dead)
- Amazon n'a pas donné de raison officielle, mais NBC News avait révélé en juin 2022 que Wickr Me était devenu un outil de choix pour échanger du matériel pédocriminel — [CNBC](https://www.cnbc.com/2023/01/01/wickr-me-amazons-encrypted-chat-app-stops-accepting-new-users.html) ; [BankInfoSecurity](https://www.bankinfosecurity.com/amazon-to-shut-down-controversial-encrypted-messaging-app-a-20520)

**Keybase (Zoom, 2020)**
- Zoom a racheté Keybase le 7 mai 2020 pour son savoir-faire en chiffrement de bout en bout et a dit ne pas vouloir développer Keybase tel quel — [TechCrunch](https://techcrunch.com/2020/05/07/zoom-acquires-keybase-to-get-end-to-end-encryption-expertise/) ; [Keybase blog](https://keybase.io/blog/keybase-joins-zoom)
- Révolte des utilisateurs après le rachat — [Decrypt](https://decrypt.co/28121/keybase-users-revolt-following-zoom-acquisition). Aucune source trouvée ne documente une fermeture officielle : le service a continué de tourner en mode quasi abandonné — [Peergos](https://peergos.org/posts/keybase-left-building)

**Signal (financement, MobileCoin)**
- Novembre 2023 : Signal prévoyait environ 50 M$ de coûts annuels en 2025 (déjà environ 14 M$ d'infrastructure et 19 M$ de salaires) ; les petits dons couvraient 25 % des coûts — [TechCrunch](https://techcrunch.com/2023/11/17/signal-costs/amp) ; [netzpolitik.org](https://netzpolitik.org/2023/transparenzoffensive-der-messenger-signal-kostet-bald-50-millionen-dollar-im-jahr/). Chiffre ancien (2023), budget réel 2025-2026 non trouvé.
- En 2021, Signal a testé un paiement en MobileCoin, cryptomonnaie conseillée par Moxie Marlinspike, fondateur de Signal ; des articles ont mis en question son rôle (prévente de 37,5 M de jetons évoquée dans un livre blanc renié) — [TechCrunch](https://techcrunch.com/2021/03/09/mobilecoin-a-cryptocurrency-involving-signal-founder-moxie-marlinspike-just-raised-venture-funding) ; [Yahoo Finance](https://ca.finance.yahoo.com/news/signal-founder-may-more-tech-214505106.html)
- 2026 : le FBI alerte sur des messages d'hameçonnage se faisant passer pour le « support » de Signal afin de prendre le contrôle de comptes — [IC3, PSA 20 mars 2026](https://www.ic3.gov/PSA/2026/PSA260320) ; [The Star, juin 2026](https://www.thestar.com.my/tech/tech-news/2026/06/08/the-clever-trick-hackers-are-using-to-break-into-signal-accounts). Signal a ajouté des alertes anti-arnaque dans l'app — [Digital Trends](https://www.digitaltrends.com/phones/signal-messenger-wants-to-protect-you-from-phishing-with-these-new-in-app-changes/)

**WhatsApp (politique de confidentialité 2021) et pseudonymes**
- Janvier 2021 : « accepter ou partir » ; exode vers Signal et Telegram, report de la mise en œuvre du 8 février au 15 mai 2021 — [Fortune](https://fortune.com/2021/01/15/whatsapp-delays-privacy-policy-changes-after-users-defect-to-rivals-signal-and-telegram/) ; [TechCrunch](https://techcrunch.com/2021/02/18/following-backlash-whatsapp-to-roll-out-in-app-banner-to-better-explain-its-privacy-update)
- WhatsApp a ouvert la réservation des pseudonymes (29 juin, année à vérifier : probablement 2026). SOCRadar note qu'avec un pseudonyme, le destinataire perd le seul repère hors bande qu'il pouvait vérifier, le numéro de téléphone — [SOCRadar](https://socradar.io/blog/whatsapp-usernames-privacy-risks/)

**Snapchat et l'éphémère (FTC, 2014)**
- La FTC a jugé fausses les promesses de disparition des snaps (le destinataire pouvait les garder) ; l'accord interdit toute nouvelle tromperie et impose un programme de confidentialité audité pendant 20 ans — [Computerworld](https://www.computerworld.com/article/1383310/snapchat-settles-ftc-deception-charges-will-be-monitored-for-20-years.html) ; [Winston & Strawn](https://www.winston.com/en/blogs-and-podcasts/privacy-law-corner/snapchat-settles-privacy-claims-with-ftc)

**Olvid (adoption par l'État, puis recul)**
- Circulaire de la Première ministre du 22 novembre 2023 (21 novembre selon une question écrite) : ministres et cabinets doivent passer à Olvid avant le 8 décembre 2023 et retirer WhatsApp, Telegram et Signal ; Tchap reste autorisé — [Public Sénat](https://www.publicsenat.fr/actualites/societe/elisabeth-borne-demande-aux-ministres-de-supprimer-whatsapp-signal-et-telegram-de-leurs-telephones-et-dutiliser-olvid) ; [Acteurs publics](https://acteurspublics.fr/articles/les-ministres-et-leurs-cabinets-pries-de-changer-dapplication-de-messagerie-instantanee)
- La circulaire du 25 juillet 2025 remplace celle de 2023 et fait de Tchap l'outil de référence ; Olvid reste toléré dans les cabinets — [texte de la circulaire (copie CFDT)](https://www.cfdt-ufetam.org/wp-content/uploads/2025/08/circ_pm_25-07-25_com_electroniques_messagerie_sphere_publique.pdf) ; [Acteurs publics](https://acteurspublics.fr/articles/les-agents-desormais-sommes-de-se-tourner-vers-la-messagerie-detat-tchap/)

### Déductions
- **Déclaration de cryptologie (France)** : l'un des chefs retenus contre Durov est la fourniture d'un moyen de cryptologie non déclaré. Un service français qui fournit du chiffrement doit vérifier ses obligations auprès de l'ANSSI (régime de la loi pour la confiance dans l'économie numérique, LCEN, art. 30-31). C'est un point **à vérifier avant toute mise en ligne publique** (gravité haute, coût faible).
- **Avoir un point de contact pour les réquisitions** : ce qui a été reproché à Telegram, c'est le silence, pas le chiffrement. Une adresse publique et suivie pour les autorités, avec une réponse type (« nous ne détenons ni contenu, ni IP, ni identité ») et un rapport de transparence, coûte peu et protège le propriétaire.
- **Ne rien promettre de faux sur l'éphémère** (leçon Snapchat) : « s'autodétruit » doit dire clairement que le destinataire peut faire une capture d'écran ou recopier le message. Cela rejoint la règle du projet « ne jamais écrire 100 % sécurisé ».
- **Ne jamais affaiblir la PFS pour des raisons d'ingénierie** (leçon Session) ; toute régression cryptographique doit être annoncée publiquement.
- **Les pseudonymes cherchables créent du spam, des arnaques et du harcèlement** (Telegram, mise en garde SOCRadar sur WhatsApp). Pour une app sans numéro, mieux vaut des pseudonymes non énumérables, des liens ou codes d'invitation à usage limité, des demandes de contact filtrées et une alerte « premier contact » contre l'usurpation de « support ».
- **Pérennité** : rachat (Keybase) ou fermeture (Wickr Me) ont laissé les utilisateurs sans solution. Publier le code, documenter un format ouvert et prévoir l'export des données réduit ce risque perçu.
- **Une app ouverte et anonyme attire les abus** (Wickr Me) : prévoir dès le départ signalement, blocage et limites, sans casser le chiffrement.

### Lacunes
- Threema (barrière du paiement), Wire (rachat par des fonds américains en 2019 et pivot vers l'entreprise), ChatSecure (abandon) et l'ergonomie de Matrix/Element : aucune source vérifiée dans cette passe, limite de recherches atteinte.
- Le harcèlement par recherche de pseudonyme : pas de source chiffrée trouvée, seulement des articles généraux sur Telegram.
- Aucune source 2025-2026 trouvée sur des abus propres aux pseudonymes Signal.
- L'issue judiciaire de l'affaire Durov en 2025-2026 (non-lieu, procès, levée du contrôle judiciaire) n'a pas été vérifiée.

## 2. Exigences de l'App Store et de Google Play pour les apps de discussion

### À retenir
Apple impose quatre garde-fous à toute app de contenu généré par les utilisateurs : filtrage, signalement avec réponse rapide, blocage et contact publié. Apple interdit aussi les apps de « discussion anonyme ou aléatoire ». Apple et Google exigent la suppression du compte depuis l'app ; Google exige en plus un lien web de suppression. Les notifications push (APNs, FCM) exposent des métadonnées que les États peuvent réclamer à Apple et Google.

### Constats sourcés
- **Apple, règle 1.2** (texte exact) : les apps de contenu généré par les utilisateurs doivent inclure « a method for filtering objectionable material from being posted », « a mechanism to report offensive content and timely responses to concerns », « the ability to block abusive users from the service » et « published contact information » — [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- **Apple, règle 1.2** : les services utilisés principalement pour « Chatroulette-style experiences, random or anonymous chat » n'ont pas leur place sur l'App Store et peuvent être retirés sans préavis. Le développeur doit retirer les contenus non conformes ; à défaut, l'app peut être retirée, voire le compte développeur — [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- **Apple, règle 1.1.6** : les apps permettant des appels ou SMS anonymes ou des canulars sont refusées — [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- **Apple, règle 5.1.1(v)** : si l'app permet de créer un compte, elle doit offrir sa suppression dans l'app ; l'app ne peut exiger de données personnelles que si elles sont nécessaires — [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/). Une suppression manuelle ou lente est acceptée si l'utilisateur connaît le délai et reçoit une confirmation. Une suppression « inutilement difficile » est refusée ; les contenus partagés avec d'autres doivent être supprimés avec le compte — [Apple, Offering account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app) ; [Apple, 5.1.1 account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion). Témoignage d'un développeur (non officiel) : le parcours doit commencer dans l'app, un lien vers Safari a été refusé — [Apple Developer Forums](https://developer.apple.com/forums/thread/765160)
- **Apple, âge** : répondre honnêtement au questionnaire d'âge (2.3.6). Les captures restent classées 4+ même si l'app est classée plus haut (2.3.8) — [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- **Google Play, suppression de compte** : chemin dans l'app **et** lien web qui marche sans réinstaller l'app, mentionnant le nom de l'app ou du développeur, déclaré dans le formulaire « Data safety » — [Google Play Console Help](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en) ; [Android Developers Blog, avril 2023](https://android-developers.googleblog.com/2023/04/giving-people-more-control-over-their-data.html)
- **Notifications push** : en 2023, le sénateur Ron Wyden a confirmé que des gouvernements obtiennent d'Apple et Google des données de notifications push — [Threema](https://threema.ch/bp/push-notifications-and-data-privacy) ; [PETS 2024](https://petsymposium.org/popets/2024/popets-2024-0151.php)
- Une étude PETS 2024 a montré que 11 messageries « sécurisées » laissent fuir des métadonnées dans leurs notifications FCM, dont des identifiants d'utilisateur (10 apps) — [PETS 2024, « The Medium is the Message »](https://petsymposium.org/popets/2024/popets-2024-0151.php) ; [arXiv](https://www.arxiv.org/abs/2407.10589)
- Signal enverrait des notifications FCM vides (simple réveil) : affirmation tirée de forums GrapheneOS, **non confirmée** par une documentation de Signal — [GrapheneOS forum](https://discuss.grapheneos.org/d/1279-sandboxed-google-play-for-push-notifications-breaks-privacy/16). Threema : notification vide sur Android, chiffrée sur iOS — [Threema](https://threema.ch/bp/push-notifications-and-data-privacy)

### Déductions
- **Risque de refus par Apple** (gravité haute pour les futures apps) : une app « sans compte, anonyme » peut tomber sous « random or anonymous chat ». Pour l'éviter : pas de mise en relation aléatoire, contacts seulement sur invitation ou par pseudonyme connu, blocage et signalement visibles, contact publié. Il faut le dire clairement dans les notes destinées à l'App Review.
- **Filtrer sans casser le chiffrement** : l'exigence de filtrage peut se remplir côté appareil (floutage d'images à la réception, « demande de message » avant d'afficher un premier contact). Le signalement peut se faire par envoi volontaire, par le destinataire, du message déchiffré, à préciser et à faire valider.
- **Suppression de compte** : prévoir dans l'app **et** une page web (Google). Pour le compte par passkey, effacer le compte et ses enveloppes côté serveur ; les messages déjà reçus chez des tiers sont le point délicat (attente d'Apple sur les contenus partagés).
- **Push** : envoyer des notifications vides ou chiffrées, sans identifiant d'expéditeur ni aperçu. Un jeton push lié au compte crée tout de même un lien que les États peuvent réclamer à Apple et Google. Prévoir aussi un mode sans Google (UnifiedPush ou récupération périodique) sur Android.

### Lacunes
- La politique « User Generated Content » de Google Play (signalement et blocage obligatoires) n'a pas été lue dans cette passe.
- Le nouveau système de classement d'âge d'Apple (13+, 16+, 18+, annoncé en 2025) n'apparaissait pas dans la partie lue des règles ; il reste à vérifier.
- Conformité export du chiffrement (App Store Connect, `ITSAppUsesNonExemptEncryption`, déclaration annuelle américaine, BIS) : non vérifiée dans cette passe.
- Date de dernière mise à jour des règles Apple : non lue (page tronquée).

## 3. Cadre réglementaire européen et français en 2026

### À retenir
Le règlement permanent « Chat Control » n'est **pas adopté** à la mi-décembre 2026 : le trilogue du 8 décembre 2026 a échoué sur la détection et le dossier passe à la présidence lituanienne en janvier 2027. Le régime provisoire de scan **volontaire** est prolongé jusqu'au 3 avril 2028. En France, la porte dérobée de la loi narcotrafic a été rejetée en mars 2025, mais le débat revient. Le DSA touche peu une messagerie privée, sauf si elle offre des groupes ou canaux publics. L'interopérabilité DMA avec WhatsApp existe depuis novembre 2025.

### Constats sourcés

**Chat Control (règlement CSAM)**
- Cinquième trilogue, 29 juin 2026 : accord provisoire sur presque tout, sauf la détection — [Conseil de l'UE, ST 11501/2026](https://data.consilium.europa.eu/doc/document/ST-11501-2026-INIT/en/pdf)
- Trilogue du 8 décembre 2026 terminé sans accord sur la détection dans les communications privées. Le Parlement aurait proposé de retirer tout le chapitre des injonctions de détection, ce que le Conseil a refusé. Plus de trilogue avant fin 2026, reprise prévue sous la présidence lituanienne en janvier 2027 — [CyberInsider](https://cyberinsider.com/eu-chat-control-2-negotiations-end-without-agreement/) ; [Crypto Briefing](https://cryptobriefing.com/eu-chat-control-talks-end-without-deal/) ; [Patrick Breyer](https://www.patrick-breyer.de/en/posts/chat-control/). Sources militantes ou secondaires : à confirmer par un communiqué officiel du Conseil ou du Parlement.
- Un projet ayant fuité permettrait à une autorité administrative, sans juge, d'émettre des injonctions de détection — [CyberInsider](https://cyberinsider.com/eu-chat-control-2-negotiations-end-without-agreement/) (non vérifié sur le texte du Conseil)
- Régime provisoire (« Chat Control 1.0 ») : rétabli par le règlement (UE) 2026/1881 du 24 juillet 2026, publié au JO le 28 juillet 2026, applicable jusqu'au 3 avril 2028 ; il permet le scan **volontaire** — [eucrim](https://eucrim.eu/news/interim-rules-on-voluntary-csam-detection-reinstated-until-2028/). Un tracker signale un désaccord de sources sur ce statut ; eucrim est la source la plus fiable trouvée.
- Contexte : avancée et enjeux fin 2025 — [EFF, déc. 2025](https://www.eff.org/deeplinks/2025/12/after-years-controversy-eus-chat-control-nears-its-final-hurdle-what-know) ; [EDRi](https://edri.org/?p=62945) ; [netzpolitik.org 2026](https://netzpolitik.org/2026/interne-dokumente-trilog-zur-chatkontrolle-geht-in-entscheidende-phase/)

**France : narcotrafic et cybersécurité**
- 20 mars 2025 : l'Assemblée rejette l'amendement n° 640 (rétablissant l'article 8 ter), qui aurait obligé les messageries chiffrées à donner accès aux services de renseignement : 24 voix pour, 119 contre, contre l'avis du ministre de l'Intérieur Bruno Retailleau. Signal avait annoncé qu'il refuserait — [LCP](https://lcp.fr/actualites/narcotrafic-l-assemblee-refuse-l-acces-aux-messageries-chiffrees-contre-l-avis-de-bruno) ; [EFF](https://www.eff.org/deeplinks/2025/03/win-encryption-france-rejects-backdoor-mandate) ; [compte rendu AN, 20 mars 2025](https://www.assemblee-nationale.fr/dyn/17/comptes-rendus/seance/session-ordinaire-de-2024-2025/troisieme-seance-du-jeudi-20-mars-2025.pdf)
- Projet de loi cybersécurité (transposition NIS2) : les députés ont supprimé par 69 voix contre 37 l'article 16 bis ajouté par le Sénat, qui garantissait l'inviolabilité du chiffrement. L'engagement du gouvernement de ne pas toucher aux messageries chiffrées ne vaudrait que jusqu'à la fin de la session — [LCP](https://lcp.fr/actualites/loi-sur-la-cybersecurite-la-mesure-decriee-sur-les-messageries-chiffrees-supprimee-par) ; [Journal du Coin](https://journalducoin.com/analyses/messageries-chiffrees-deputes-portes-derobees/) ; [Phonandroid](https://www.phonandroid.com/la-police-ne-pourra-pas-lire-vos-conversations-whatsapp-signal-ou-telegram-le-gouvernement-a-tranche.html). Dates exactes et état final de la loi **non vérifiés**.

**DSA**
- Considérant 14 : courriel et messagerie privée sont exclus de la définition de « plateforme en ligne », car ils servent à communiquer entre un nombre fini de personnes choisies par l'expéditeur. Les obligations de plateforme peuvent s'appliquer si le service rend des informations accessibles à un nombre potentiellement illimité de personnes (groupes publics, canaux ouverts) — [Future of Privacy Forum](https://fpf.org/?p=236753) ; ambiguïté de ce considérant — [ILP Lab, nov. 2025](https://ilplab.nl/wp-content/uploads/sites/2/2025/11/ILP-ACM_PolicyPaper_HybridServices_DSA_NOV2025-1.pdf)
- Les hébergeurs doivent offrir un mécanisme de notification et d'action (art. 16). Les micro et petites entreprises sont exemptées des obligations propres aux plateformes — [Crowell](https://www.crowell.com/en/insights/client-alerts/notice-and-action-mechanisms-in-the-dsa-balancing-the-removal-of-illegal-content-and-the-freedom-of-expression) ; [Prighter, art. 16](https://prighter.com/resources/laws/dsa/articles/article-16)
- Lignes directrices EDPB sur l'articulation DSA et RGPD (v2, septembre 2026) — [EDPB](https://www.edpb.europa.eu/system/files/2026-09/edpb_guidelines_202503_interplay-dsa-gdpr_v2_en.pdf)

**DMA : interopérabilité avec WhatsApp**
- Depuis novembre 2025, WhatsApp (contrôleur d'accès) permet en Europe de discuter avec des messageries tierces ; les deux premières sont BirdyChat et Haiket. Opt-in, mobile seulement, groupes pas encore disponibles ; l'app tierce doit offrir un chiffrement équivalent — [Meta](https://about.fb.com/news/2025/11/messaging-interoperability-whatsapp-enables-third-party-chats-for-users-in-europe/) ; [Commission européenne, portail DMA](https://digital-markets-act.ec.europa.eu/developer-portal/messaging-interoperability_et) ; [TechCrunch](https://techcrunch.com/2025/11/14/whatsapp-to-launch-third-party-chat-integration-in-europe-soon/?sidebar=a)

### Déductions
- **Chat Control** : aucune obligation de scan à ce jour ; le régime provisoire est volontaire. Une petite messagerie E2EE n'a donc pas à scanner. Il faut toutefois suivre le dossier en 2027 : si des injonctions de détection sont adoptées, l'architecture (pas de contenu côté serveur) devient un sujet juridique, plus seulement technique. Prévoir une position publique, comme Signal et Session, sur ce que l'on ferait (partir plutôt que scanner).
- **France** : le risque de porte dérobée par la loi reste réel (amendements récurrents, protection supprimée en 2025). C'est un risque de juridiction pour une société française, à documenter.
- **DSA** : si l'app reste privée (salons sur invitation, pas d'annuaire public ni de canaux), elle échappe en principe au statut de plateforme. Ajouter des groupes publics ou des liens largement diffusés peut la faire basculer. Les liens de partage publics du produit existant (fichiers) doivent être analysés au titre de l'hébergement : mécanisme de notification (art. 16), point de contact (art. 11-12).
- **DMA** : l'interopérabilité avec WhatsApp impose d'adopter le protocole et les conditions de Meta (Signal Protocol, inscription de l'app, opt-in côté WhatsApp) et de traiter des identités à numéro de téléphone. Cela contredit le modèle « sans numéro, MLS, post-quantique ». C'est inutile au lancement et risqué pour la confidentialité (métadonnées vues par Meta).

### Lacunes
- ePrivacy (directive 2002/58, règlement abandonné), RGPD appliqué aux métadonnées, LCEN/PHAROS (signalement des contenus illicites et blocage administratif) : pas de source lue dans cette passe.
- Régime français de déclaration des moyens de cryptologie auprès de l'ANSSI (LCEN art. 30) et contrôle des exportations (règlement UE 2021/821 sur les biens à double usage, catégorie 5 partie 2) : non sourcés ici, à vérifier, car pertinents (affaire Durov).
- Statut final de la loi narcotrafic (promulguée en 2025) et du projet de loi cybersécurité : non vérifié.
- Développements 2026 de l'interopérabilité DMA (nouveaux partenaires, groupes, Messenger) : non trouvés.

## 4. Modèle économique et lutte contre les abus sans identité

### À retenir
Une messagerie privée gratuite coûte cher à grande échelle (Signal prévoyait environ 50 M$ par an pour 2025, dont environ 14 M$ d'infrastructure, avec seulement 25 % couverts par les petits dons en 2023). Les montages en cryptomonnaie (MobileCoin, jetons Oxen) ont nui à la crédibilité. La lutte contre les abus sans identité doit reposer sur des limites de débit, des jetons anonymes et un premier contact contrôlé.

### Constats sourcés
- Coûts et part des dons de Signal (2023) — [TechCrunch](https://techcrunch.com/2023/11/17/signal-costs/amp) ; [CyberInsider](https://cyberinsider.com/signal-estimates-operational-costs-to-reach-50-million-by-2025/)
- Liens entre Signal et une cryptomonnaie (MobileCoin), objet de controverse — [TechCrunch](https://techcrunch.com/2021/03/09/mobilecoin-a-cryptocurrency-involving-signal-founder-moxie-marlinspike-just-raised-venture-funding) ; dépendance de Session à un réseau adossé à une cryptomonnaie, failles signalées en 2026 — [IACR ePrint 2026/773](https://eprint.iacr.org/2026/773)
- Wickr Me gratuit fermé au profit d'offres entreprise payantes — [Computerworld](https://www.computerworld.com/article/1615107/amazon-shuts-wickr-me-encrypted-messaging-service-enterprise-service-remains.html)

### Déductions
- Le stockage de fichiers et la bande passante (relais d'appel TURN en particulier) sont les postes de coût principaux d'un service gratuit. Plafonds de taille et de durée, effacement automatique et offres payantes ciblées (stockage, durée) sont cohérents avec ce constat.
- Le paiement en cryptomonnaie seule (choix actuel du projet, OxaPay) est un **risque d'image** dans la lignée de MobileCoin et d'Oxen : soupçon d'activité spéculative ou de blanchiment, attention des régulateurs (MiCA, lutte anti-blanchiment). Il faut l'expliquer clairement (paiement unique, pas de jeton maison) et vérifier les obligations de l'intermédiaire.
- Contre les abus sans identité : jetons anonymes Privacy Pass (déjà prévus pour les offres payantes) réutilisables comme jetons anti-spam ; limites par jeton plutôt que par IP (règle « aucune IP sur disque ») ; preuve de travail seulement en complément (pénalise les téléphones) ; « demandes de message » avant affichage d'un premier contact.

### Lacunes
- Budget réel de Signal en 2025-2026, modèles de Threema (achat unique) et d'Olvid (freemium) : non sourcés dans cette passe.
- Retours d'expérience publiés sur Privacy Pass ou la preuve de travail comme anti-spam de messagerie : non trouvés (limite de recherches atteinte).
