# Plaintes et lacunes de confidentialité, sécurité et contrôle dans les messageries (2024–2026)

Limites de la collecte : environ 12 appels. Hôtes inaccessibles depuis la session (news.ycombinator.com, www.thorn.org) : aucune page lue en entier, tout vient de synthèses de recherche web. Pas de citations Reddit directes. Les témoignages sont des anecdotes de forums ; les chiffres sont des enquêtes de tiers (parfois d'éditeurs de sécurité) non vérifiées à la source.

## Q1. Plaintes les plus fréquentes : spam de groupes, inconnus, appels, arnaques, sextorsion, traque, accusés de lecture

### Takeaway
Le motif le mieux documenté est l'ajout non sollicité à des groupes d'arnaque (WhatsApp, réglage « Tout le monde » par défaut), suivi des arnaques par messagerie en hausse et de la sextorsion des mineurs qui commence sur un réseau grand public puis migre vers une messagerie privée. Les preuves sur la traque via « vu à » et la pression des accusés de lecture sont minces dans cette collecte.

### Cited Findings
- Des escrocs ajoutent en masse des inconnus à de faux groupes (placements, crypto, emploi, cadeaux) ; WhatsApp a ajouté en août 2025 un écran d'alerte quand un non-contact vous ajoute (nom du groupe, qui, date, nombre de membres) — [ghacks](https://www.ghacks.net/2025/08/06/whatsapp-to-display-safety-overview-when-you-are-added-to-unknown-group-chats/), [Engadget](https://www.engadget.com/social-media/whatsapp-adds-new-warning-about-potential-group-chat-messaging-scams-160013367.html)
- Le contrôle de qui peut vous ajouter existe depuis 2019 mais est sur « Tout le monde » par défaut ; des écoles britanniques ont signalé des enfants dès 9 ans ajoutés à des groupes diffusant pornographie et violence (selon Bitdefender, qui cite la police) — [Bitdefender](https://www.bitdefender.com/en-us/blog/hotforsecurity/kids-automatically-added-whatsapp-groups-without-consent)
- Plainte d'utilisateur (oct. 2025, anecdote) : messages d'arnaque depuis des numéros internationaux (+243) — [Sikayetvar](https://www.sikayetvar.com/en/whatsapp-us/whatsapp-needs-better-spam-protection-receiving-243-scam-messages)
- Contre-mesure existante mais cachée : Réglages > Confidentialité > Groupes ; Appels > « Silence unknown callers » — [Bitdefender](https://www.bitdefender.com/blog/hotforsecurity/how-to-block-spammy-group-invites-and-silence-unwanted-calls-on-whatsapp)
- Consumer Reports (avril 2025, 2 158 adultes) : 3 victimes de cyberattaque ou d'arnaque numérique sur 10 disent que cela a commencé par SMS ou messagerie, contre 20 % l'année précédente — [Consumer Reports](https://www.consumerreports.org/money/scams-fraud/texting-and-messaging-scam-attempts-increased-by-50-percent-a1001405682)
- Pew (juillet 2025, 9 397 adultes) : environ trois quarts des Américains ont vécu une arnaque ou attaque en ligne — [Pew](https://www.pewresearch.org/wp-content/uploads/sites/20/2025/07/PI_2025.07.31_Scams_REPORT.pdf)
- Google/Qualtrics (mars 2025) : 40 % reçoivent plusieurs appels de numéros inconnus par jour, 69 % les jugent gênants ; Malwarebytes : 44 % rencontrent une arnaque mobile chaque jour — [Google](https://services.google.com/fh/files/misc/2025_phone_by_google_call_scam_report.pdf), [Malwarebytes](https://www.malwarebytes.com/blog/scams/2025/06/44-of-people-encounter-a-mobile-scam-every-single-day-malwarebytes-finds)
- Ofcom (juillet 2024) : étude sur les appels, SMS et messages d'appli suspects, y compris WhatsApp ; la raison principale de ne pas répondre est d'éviter démarchage et appels suspects — [Ofcom](https://ofcom.org.uk/phones-and-broadband/scam-calls-and-messages/experiences-of-suspicious-calls-texts-and-app-messages)
- Telegram : fonction « Personnes à proximité » retirée en 2024 car envahie de bots et d'escrocs (selon Durov, via le suivi de bugs) ; chiffre Revolut cité par des blogs VPN : +233 % de cas d'arnaque issus de Telegram en 2025 (secondaire, non vérifié) — [bugs.telegram.org](https://bugs.telegram.org/c/43188/135), [NordVPN](https://nordvpn.com/blog/telegram-scams/)
- Sextorsion : Thorn (juin 2025, 1 200 jeunes de 13 à 20 ans) : 20 % des adolescents l'ont vécue, 1 sur 7 victimes mineures dit s'être fait du mal ; schéma fréquent : premier contact sur une plateforme grand public puis passage à une messagerie privée (Discord, WhatsApp) — [Thorn](https://www.thorn.org/blog/the-state-of-sextortion-in-2025/), [NCMEC](https://www.missingkids.org/blog/2025/using-sextortion-to-groom-kids-for-violence-pain)
- Snap : sondage commandité (deux tiers de la génération Z ciblés, toutes plateformes) ; ajout d'un motif de signalement « sextorsion » ; Snapchat cité presque autant qu'Instagram dans les signalements mais en soumettant environ 4 fois moins au NCMEC (Fast Company) — [Snap](https://values.snap.com/news/fighting-back-against-online-sexual-extortion), [Fast Company](https://www.fastcompany.com/91077278/sextortion-schemes-teen-boys-ncmec-report)
- Discord : demandes de messages par défaut pour les ados, filtre anti-spam des MP, floutage des médias sensibles, alertes quand un inconnu écrit ; l'âge n'est exigé que pour changer ces réglages — [Discord](https://discord.com/safety/360044153831-helping-your-teen-stay-safe-on-discord), [Discord Safety](https://discord.com/safety-news)
- WhatsApp permet « Mes contacts sauf… » pour vu à, photo, À propos, mais la réciprocité s'applique : masquer « vu à » à quelqu'un vous le masque aussi — [MacRumors](https://www.macrumors.com/2022/08/09/whatsapp-update-hide-last-seen-status/), [Android Central](https://www.androidcentral.com/whatsapp-new-last-seen-privacy-option)

### Inferences
- Le défaut compte plus que l'option : le réglage existe depuis 2019, le problème persiste en 2025 parce qu'il est ouvert par défaut. Pour Shhgone, sans numéro, la surface de spam est naturellement plus petite, mais l'ajout à un groupe par un inconnu reste le vecteur à fermer par construction (aucun ajout sans acceptation).
- La sextorsion suit un schéma « rencontre ailleurs, migration vers le privé » : une messagerie qui n'a pas de découverte publique est moins exposée, mais doit prévoir des outils pour mineurs et le signalement.

### Gaps
- Pas de preuve directe trouvée sur la traque via « vu à »/en ligne, ni sur la pression des accusés de lecture : seul le mécanisme de masquage est documenté.
- Aucun chiffre fiable propre à l'ajout forcé à des groupes (pas de statistique agrégée ni d'action de régulateur trouvée).
- Pas de lecture de fils Reddit ou Hacker News (accès réseau refusé) ; tout est de seconde main.

## Q2. Ce que les utilisateurs demandent et que les applis refusent ou font mal

### Takeaway
La demande récurrente est le contrôle fin par contact et le numéro non obligatoire ; les applis livrent des réglages grossiers, globaux, réciproques ou cachés. Le numéro de téléphone à l'inscription reste la critique principale contre Signal.

### Cited Findings
- Signal : les pseudonymes (début 2024) permettent de ne plus montrer son numéro et de couper la découverte par numéro, mais le numéro reste obligatoire pour s'inscrire ; la critique principale est ce prérequis ; Signal le justifie par la lutte contre le spam et la découverte des amis — [The Intercept](https://theintercept.com/2024/03/04/signal-app-username-phone-number-privacy/), [Signal](https://support.signal.org/hc/en-us/articles/6712070553754), [TechRadar](https://techradar.com/computing/cyber-security/signal-officially-abandons-phone-numbers-sharing-in-the-name-of-privacy)
- Un pseudonyme ne protège pas le numéro d'une réquisition ; The Intercept conseille de changer ou supprimer le pseudonyme après usage — [The Intercept](https://theintercept.com/2024/03/04/signal-app-username-phone-number-privacy/)
- Réciprocité imposée sur WhatsApp (cacher « vu à » = ne plus voir celui des autres), exemple de réglage qui punit celui qui se protège — [Android Central](https://www.androidcentral.com/whatsapp-new-last-seen-privacy-option)
- Contournement SimpleX pour le multi-appareil : un profil par appareil ajouté à chaque groupe, ce qui montre une demande non satisfaite d'identités multiples/appareils multiples — [Privacy Guides](https://discuss.privacyguides.net/t/private-messaging-app-that-works-smoothly/23981)

### Inferences
- Demandes non satisfaites ressortant (par déduction, preuves directes limitées) : réglages par contact sans réciprocité, identités multiples sans compte multiple, contacts temporaires/jetables, lien d'invitation révocable plutôt qu'identifiant permanent.
- Idée pour Shhgone : identifiant jamais permanent par défaut (lien d'invitation à usage unique ou à durée limitée), réglages par contact, non réciproques.

### Gaps
- Aucune source trouvée sur : horaires de disponibilité, masquage de conversations, « tout effacer » en un geste, quitter un groupe silencieusement, contrôle du transfert. Ce sont des souhaits connus mais non documentés dans cette collecte.

## Q3. Plaintes d'ergonomie Signal/SimpleX/Session qui ramènent vers WhatsApp

### Takeaway
Trois blocages dominent : l'effet de réseau (les contacts ne suivent pas), le changement de téléphone / les sauvegardes (longtemps le point faible de Signal) et l'absence de multi-appareil réel hors téléphone + ordinateur.

### Cited Findings
- Signal : changement de téléphone décrit comme le point douloureux majeur ; sans sauvegarde locale soignée, l'historique est perdu (Daring Fireball, oct. 2025 : « still sucks when you switch phones ») ; sauvegardes chiffrées de bout en bout lancées en septembre 2025, jugées très tardives — [Daring Fireball](https://daringfireball.net/linked/2025/10/22/signal-quantum), [Michael Tsai](https://mjtsai.com/blog/2025/11/28/secure-signal-backups/), [PhoneArena](https://www.phonearena.com/news/this-beloved-messaging-app-is-finally-getting-one-highly-requested-feature-but-with-a-catch_id173849)
- Limites restantes selon l'aide de Signal : sauvegarde sur appareil Android vers Android seulement, restauration avec le même numéro ; plusieurs téléphones non pris en charge — [Signal support](https://support.signal.org/hc/en-us/articles/10074659364122-Backups-and-Device-Transfers-on-Signal); un article de 2026 mentionne des sauvegardes locales chiffrées sur iOS et ordinateur avec restauration multiplateforme (à vérifier, date postérieure à la collecte principale) — [Help Net Security](https://www.helpnetsecurity.com/2026/09/30/signal-encrypted-backups-ios-8-30/)
- Effet de réseau : « on utilise WhatsApp parce que tout le monde l'utilise » ; sans assez de contacts même un groupe informel est impossible ; un utilisateur de GrapheneOS est revenu à WhatsApp à cause de la gestion des photos envoyées et de l'impossibilité de transférer les messages d'Android vers iOS ; environ 25 % des amis convertis après des semaines d'efforts (anecdotes) — [Privacy Guides](https://discuss.privacyguides.net/t/i-hate-that-people-dont-just-use-signal/39836), [GrapheneOS](https://discuss.grapheneos.org/d/15100-what-is-the-best-messenger-today/45), [Android Authority](https://www.androidauthority.com/why-i-prefer-signal-but-use-whatsapp-3574081)
- SimpleX : pas de multi-appareil (critique la plus constante), fiabilité de livraison jugée inégale par un ancien utilisateur, notifications moins fiables que Signal selon Privacy Guides ; avis positifs sur l'ergonomie aussi — [Privacy Guides](https://discuss.privacyguides.net/t/private-messaging-app-that-works-smoothly/23981), [Lemmy](https://lemmy.4rs.nl/post/7160)
- Session : environ 1,7 million d'utilisateurs mensuels, recherche de viabilité financière (offre Session Pro prévue) ; appels en bêta ; fuite d'IP dans les appels pair à pair évoquée dans un fil (titre seulement, non ouvert) — [TechRadar](https://techradar.com/vpn/vpn-privacy-security/a-critical-tool-for-fighting-against-an-orwellian-future-why-users-of-this-encrypted-messaging-app-are-helping-keep-the-project-alive), [App Store](https://apps.apple.com/us/app/id1470168868)

### Inferences
- Priorités d'adoption pour Shhgone : migration d'appareil sans perte (transfert chiffré par code/QR plus sauvegarde chiffrée optionnelle), et multi-appareil dès le départ via MLS (chaque appareil est un membre).
- Un « effet de réseau » se contourne par l'invitation en un lien et l'absence de friction à l'inscription, pas par des fonctions.

### Gaps
- Aucun fil Reddit r/signal, r/simplexchat, r/Session_Messenger, ni community.signalusers.org lu directement.
- Rien trouvé de documenté sur les messages perdus de Session ni sur la latence du routage en oignon.
- Fiabilité des notifications : seulement des anecdotes ; pas de mesure.

## Q4. Attentes de prévention des abus sans casser le chiffrement de bout en bout

### Takeaway
Le signalement par l'utilisateur (le destinataire choisit de transmettre un message) est la voie reconnue et ne casse pas le chiffrement ; les craintes portent sur ce que la plateforme reçoit. Pour une messagerie à identités masquées (type Signal), la littérature propose des constructions adaptées, mais elles sont encore de la recherche.

### Cited Findings
- Le franking de message permet au destinataire de signaler un message abusif de façon vérifiable, les autres messages restant chiffrés — [Hecate (USENIX Security 2022)](https://www.usenix.org/conference/usenixsecurity22/presentation/issa), [arXiv 2306.10478](https://arxiv.org/html/2306.10478v1)
- Les mécanismes classiques exigent que la plateforme voie les identifiants des utilisateurs, donc inutilisables avec l'identité masquée (Signal) ; des variantes asymétriques (Hecate, article 2025/1872 et 2026) visent ce cas — [Hecate](https://www.usenix.org/conference/usenixsecurity22/presentation/issa), [IACR 2025/1872](https://eprint.iacr.org/2025/1872)
- Des utilisateurs hésitent à signaler si le contexte révèle des informations sensibles à la modération — [UW, Leijie Wang](https://homes.cs.washington.edu/~leijiew/projects/privacy-of-reporting.html)
- Un fil non officiel indique que le signalement WhatsApp envoie les derniers messages de la conversation, l'identifiant du groupe ou de l'utilisateur, l'heure et le type — [Privacy Guides](https://discuss.privacyguides.net/t/whatsapp-account-blocked/18508.md)
- Outils de sécurité côté client chez Discord pour les ados (alertes, floutage, demandes de messages) montrent un modèle de protection sans lecture serveur, à mettre en balance : Discord n'est pas chiffré de bout en bout dans les MP — [Discord](https://discord.com/safety-news)

### Inferences
- Pour Shhgone (le serveur ne voit rien) : filtrage et floutage faits sur l'appareil ; signalement par le destinataire qui choisit lui-même les messages joints ; demandes de contact en boîte séparée ; mode mineur par défaut restrictif ; liens et pièces jointes d'inconnus avertis localement.
- Les arnaques par message se détectent partiellement côté appareil (inconnu + lien + urgence), sans que le serveur lise quoi que ce soit.

### Gaps
- Aucune attente réglementaire précise (Ofcom, eSafety, Digital Services Act) lue en détail ; à approfondir.
- Pas de données sur l'efficacité de ces outils côté client.

## Classement provisoire des lacunes (par force de preuve et fréquence), avec pistes pour Shhgone

Ce classement relève de l'inférence ; chaque rang renvoie aux sections ci-dessus. Motif largement documenté = plusieurs sources indépendantes ; anecdote = témoignages de forum seuls.

1. Ajout forcé à des groupes et messages d'inconnus (motif largement documenté). Piste : aucun ajout sans acceptation, demandes en boîte à part, sans notification.
2. Arnaques par messagerie (motif largement documenté, enquêtes 2025). Piste : avertissement local sur inconnu + lien, signalement, blocage définitif.
3. Changement de téléphone et sauvegardes (motif largement documenté pour Signal). Piste : transfert chiffré par QR, sauvegarde chiffrée optionnelle, multi-appareil par MLS.
4. Numéro obligatoire et identifiant permanent (critique principale contre Signal). Piste : déjà sans numéro ; liens d'invitation révocables, identifiants jetables.
5. Sextorsion et mineurs (motif largement documenté). Piste : mode mineur, floutage local, signalement avec envoi volontaire de contexte.
6. Réglages par contact et réciprocité (preuve : WhatsApp ; souhaits plus larges non documentés ici). Piste : réglages par contact sans réciprocité.
7. Effet de réseau (anecdotes convergentes). Piste : invitation par lien, inscription sans friction.
8. Appels non désirés (enquêtes sur les appels téléphoniques ; peu sur les appels en messagerie). Piste : appels seulement de contacts acceptés par défaut.
9. Traque via « vu à »/en ligne, accusés de lecture, ex-partenaires, appareils liés (peu de preuves dans cette collecte). Piste : présence et accusés désactivés par défaut, liste des appareils liés visible avec alerte.

Non couverts faute de preuves : horaires de disponibilité, conversations masquées, effacement total, quitter un groupe en silence, contrôle du transfert.
