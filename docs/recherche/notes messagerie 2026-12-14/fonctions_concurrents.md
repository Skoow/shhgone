# Fonctions des messageries concurrentes (état au 14 décembre 2026)

Notes de recherche pour concevoir une messagerie chiffrée de bout en bout sans numéro de téléphone, à identifiants (pseudos), éphémère par défaut, hébergée en France et post-quantique.

Avertissements sur la méthode :
- 14 appels d'outils au total. Plusieurs sites n'étaient pas joignables depuis l'environnement (textsecurely.com et postquantumsecurity.org, qu'il faudrait autoriser dans les réglages réseau de la session). Beaucoup de résultats viennent de blogs secondaires. Les sources primaires sont signalées quand il y en a.
- Les éléments marqués **[connaissance antérieure]** viennent de mes connaissances (arrêtées vers mi-2026) avec l'URL officielle que je crois exacte. Ils n'ont **pas été revérifiés en ligne pendant cette session** et doivent être contrôlés avant publication.

---

## 1. Fonctions par application (identité, contacts, groupes, éphémère, appels, fichiers, multi-appareil, extras)

### Takeaway
Les dix applis partagent un socle (1:1, groupes, vocaux, appels audio et vidéo, réactions, réponses, messages éphémères, multi-appareil). Elles se distinguent surtout par l'identité : numéro de téléphone (Signal, WhatsApp, Telegram, iMessage), pseudo ou ID aléatoire (Threema, Session, Wire), aucun identifiant (SimpleX, Olvid). En 2026, les trois géants « à numéro » ont tous ajouté des pseudos pour ne plus avoir à montrer le numéro, mais aucun n'a supprimé le numéro à l'inscription.

### Cited Findings

**Signal**
- Identité : numéro requis à l'inscription. Pseudos depuis 2024 pour être joint sans donner son numéro. Les pseudos réduisent le partage du numéro mais ne rendent pas le compte anonyme — [aboutsignal / veilnorth (secondaire)](https://veilnorth.com/articles/signal-review-2026-is-signal-really-private.html) ; billet officiel de février 2024 [connaissance antérieure] : [signal.org/blog/phone-number-privacy-usernames](https://signal.org/blog/phone-number-privacy-usernames/)
- Groupes : 1 000 membres au plus — [support.signal.org, Group chats](https://support.signal.org/hc/articles/360007319331-Group-chats)
- Appels de groupe : 40 en décembre 2021 ([Business Today, 2021](https://www.businesstoday.in/technology/story/signal-increases-group-video-call-limit-to-40-users-says-it-could-allow-more-users-to-join-in-the-future-316020-2021-12-17)), puis 50 avec les liens d'appel (novembre 2024, [signal.org/blog/call-links](https://signal.org/blog/call-links/)). Le résumé de recherche tiré de la page d'aide indique **75 en 2026** ([support.signal.org, Group Video Calling](https://support.signal.org/hc/en-us/articles/360052977792-Group-Video-Calling)). Les sources se contredisent : un comparatif de 2026 donne encore 50 ([shattered.io](https://shattered.io/signal-vs-whatsapp-vs-telegram/)). À vérifier sur la page d'aide.
- Liens d'appel (2024) : on rejoint un appel sans créer de groupe, depuis l'onglet Appels du téléphone ou de l'ordinateur — [signal.org/blog/call-links](https://signal.org/blog/call-links/)
- Fichiers : 100 Mo selon les sources anciennes, 200 Mo depuis juillet 2026 selon une source récente non primaire. **Conflit non résolu** — [comparatif agrégé via recherche (tech-insider / aziqdev)](https://tech-insider.org/signal-vs-telegram-2026/)
- Sauvegardes : « Secure Backups » chiffrées, hébergées par Signal, généralisées en 2025 (Signal 8.0 sur Android, iOS et ordinateur) ; pas de protection post-quantique annoncée pour ces sauvegardes — [abit.ee](https://abit.ee/en/soft/messengers/signal-secure-backups-backup-end-to-end-encryption-signal-80-spqr-post-quantum-encryption-news-en) ; [aboutsignal, bilan 2025](https://aboutsignal.com/news/this-was-2025-for-signal-strong-growth-and-many-new-features/)
- [connaissance antérieure, à revérifier] : messages éphémères (30 s à 4 semaines, avec un minuteur par défaut pour toutes les nouvelles discussions), média à vue unique, stories (2022), paiements MobileCoin (pays limités), jusqu'à 5 appareils liés, application de bureau sans version web, pas de bots, financement par dons (Signal Foundation) — [signal.org/blog](https://signal.org/blog/)

**WhatsApp**
- Identité : numéro. Réservation de pseudos ouverte le 29 juin 2026, déploiement pays par pays. Le numéro reste lié au compte, mais les nouveaux contacts ne voient que le pseudo. Les dates diffèrent selon les sources — [WABetaInfo](https://wabetainfo.com/whatsapp-launches-username-reservation-update/) ; [barristery.in, juin 2026](https://www.barristery.in/2026/06/whatsapp-usernames-new-features-2026.html)
- Passkeys : plus d'un milliard d'utilisateurs en ont ajouté une. Depuis 2026, plusieurs passkeys par compte, et une passkey peut protéger la sauvegarde chiffrée (au lieu de la clé de 64 chiffres). Le 25 août 2026, la vérification en deux étapes passe d'un code PIN à 6 chiffres à un mot de passe alphanumérique — [Sammy Fans, 25 août 2026 (secondaire)](https://www.sammyfans.com/2026/08/25/whatsapp-gets-3-big-security-features-you-should-know-about/)
- Groupes : 1 024 membres. Appels vidéo de groupe : 32 personnes (une source ancienne dit 8). Fichiers : 2 Go en document ou vidéo — [sqmagazine](https://sqmagazine.co.uk/whatsapp-vs-telegram/) ; [shattered.io](https://shattered.io/signal-vs-whatsapp-vs-telegram/)
- [connaissance antérieure, à revérifier] : Chaînes (2023, non chiffrées de bout en bout), Communautés, statuts sur 24 h, vue unique, messages éphémères (24 h, 7 j, 90 j), modification pendant 15 min, suppression pour tous, sondages, autocollants, Meta AI intégrée, WhatsApp Business et paiements (Inde, Brésil), jusqu'à 4 appareils liés, application web — [faq.whatsapp.com](https://faq.whatsapp.com/)

**Telegram**
- Chiffrement : les discussions « cloud » (par défaut, et seule option pour les groupes et les chaînes) ne sont chiffrées qu'entre client et serveur. Seuls les « Secret Chats » 1:1 (à activer) et les appels sont chiffrés de bout en bout — [sqmagazine](https://sqmagazine.co.uk/whatsapp-vs-telegram/) ; [lupyd (2026)](https://blogs.lupyd.com/blog/is-telegram-end-to-end-encrypted/)
- Appels de groupe chiffrés de bout en bout (version 11.9.1, avril 2025) : jusqu'à 200 participants, sans groupe préalable, invitation par lien ou QR, vérification par emojis identiques. Telegram dit utiliser une technique « de type blockchain » pour empêcher l'écoute discrète ; je n'ai trouvé aucune vérification indépendante — [BW Businessworld](https://www.businessworld.in/article/telegram-rolls-out-major-update-with-encrypted-group-calls-business-automation-555612) ; [dev.ua](https://dev.ua/en/news/onovlennia-telegram-1746110408)
- Groupes : jusqu'à 200 000 membres ; chaînes sans limite d'abonnés selon un guide. Fichiers : 2 Go en gratuit, 4 Go avec Premium — [sqmagazine](https://sqmagazine.co.uk/whatsapp-vs-telegram/) ; [poster.ly](https://www.poster.ly/guides/telegram-guide)
- Écosystème : Stars (cadeaux, réactions payantes, contenus payants, achats dans les mini-apps) ; cadeaux (2024) puis place de marché de cadeaux à collectionner (2025) ; Mini App Store ; Stories avec albums ; traduction automatique des chaînes ; comptes d'entreprise automatisés — [telegram.org/evolution (primaire)](https://telegram.org/evolution) ; [railsfast](https://railsfast.com/how-does-telegram-make-money) ; [mobigyaan](https://www.mobigyaan.com/telegram-update-secure-group-calls-business-automation-gesture-controls)
- [connaissance antérieure] : numéro requis, @noms d'utilisateur publics (aussi vendus en NFT sur Fragment), bots ouverts, client web, multi-appareil natif grâce au cloud.

**Threema (Suisse)**
- Identité : Threema ID aléatoire de 8 caractères, numéro et e-mail facultatifs, ajout par QR [connaissance antérieure] — [threema.ch](https://threema.ch/)
- Groupes : 256 membres. Appels de groupe : 16 personnes (32 dans Threema Work). Fichiers : 100 Mo — [calendar0 (comparatif)](https://www.calendar0.app/blog/threema-vs-signal)
- Multi-appareil : un concurrent (Wire, novembre 2025, source partiale) écrit que Threema n'a ni synchronisation multi-appareil complète ni fédération. Un comparatif de 2026 parle d'un appairage manuel, moins fluide que chez Signal — [wire.com/en/wire-vs-threema](https://wire.com/en/wire-vs-threema) ; [teamzlab](https://apps.teamzlab.com/blog/threema-alternatives-2026-why-users-are-switching/)
- Modèle économique : achat unique, pas d'abonnement, et offre professionnelle Threema Work [connaissance antérieure].

**Olvid (France)**
- Identité : ni numéro, ni e-mail, ni accès au carnet d'adresses, aucun annuaire côté serveur. On ajoute un contact par échange direct (QR, lien), sans recherche — [europeanpurpose](https://europeanpurpose.com/tool/olvid) ; [Wikipedia](https://en.wikipedia.org/wiki/Olvid_(software))
- Fonctions : texte, fichiers sans limite de taille, réponses citées, réactions, messages éphémères, groupes. Manques signalés : recherche dans les messages, suppression multiple, indicateur de frappe — [blogdumoderateur](https://www.blogdumoderateur.com/tools/olvid/) ; [lafabriquedunet](https://www.lafabriquedunet.fr/logiciel/olvid)
- Appels : sources divergentes. Selon l'une, la version gratuite permet de recevoir des appels, et passer des appels sécurisés demande l'offre payante (4,99 €/mois par utilisateur) — [blogdumoderateur](https://www.blogdumoderateur.com/tools/olvid/)
- 2026 : boutique officielle ouverte le 8 avril 2026 ; offre Business avec console d'administration et déploiement sur site ; pièces jointes sur un cloud européen ; serveur rendu open source en janvier 2026. Certification CSPN de l'ANSSI (iOS 2020, Android 2021) — [cyber-securite.fr](https://www.cyber-securite.fr/olvid-une-revolution-dans-la-messagerie-securisee/) ; [ia-cyber-securite.fr](https://www.ia-cyber-securite.fr/signal-vs-threema-vs-olvid-messagerie-chiffree-communications-professionnelles-2026/)

**Session**
- Identité : Account ID (clé publique), ni numéro ni e-mail [connaissance antérieure] — [getsession.org/faq](https://getsession.org/faq)
- Groupes : 100 membres au plus. Les « Communities » servent aux grands groupes. Groups v2 activés le 20 mars (année non précisée par la source, probablement 2025) : l'administrateur doit recréer le groupe — [getsession.org/faq](https://getsession.org/faq) ; [aide Session](https://sessionapp.zendesk.com/hc/en-us/articles/42848534131097-How-do-I-upgrade-my-Session-group-chats-to-Groups-v2)
- Session Pro (bêta) : groupes « Pro » prévus jusqu'à 300 membres, chiffre « susceptible de changer », non confirmé comme livré — [getsession.org, Pro beta](https://getsession.org/blog/pro-beta-development-update-august)
- Réseau : migration en 2025 vers son propre « Session Network » — [Wikipedia](https://en.wikipedia.org/wiki/Session_(software))

**SimpleX Chat**
- Identité : se présente comme « le premier réseau de messagerie sans aucun identifiant d'utilisateur ». Contacts ajoutés par liens ou QR — [GitHub simplex-chat](https://github.com/simplex-chat/simplex-chat)
- Liens courts (moins de 80 caractères, profil inclus, les anciens liens longs restent valides), encore marqués « en cours » dans la feuille de route — [simplex.chat/blog](https://simplex.chat/blog/)
- Chaînes : bêta en v6.5 (le propriétaire garde les clés, plusieurs relais) ; v7 : relais auto-hébergeables, aperçu web d'une chaîne ; « noms publics » pour chaînes et entreprises annoncés le 22 juillet 2026, vente ouverte le 12 décembre 2026 ; v7.1.8 (12 décembre 2026) : modérateurs et signature des messages de chaîne — [freedom.tech, v7.1.8](https://freedom.tech/posts/2026-12-12-simplex-chat-7-1-8/) ; [freedom.tech, 7.1.0-beta.8](https://freedom.tech/posts/2026-10-31-simplex-chat-7-1-0-beta-8/)
- Grands groupes et chaînes publiques encore « en construction » dans la feuille de route — [GitHub](https://github.com/simplex-chat/simplex-chat)

**Wire (Suisse et Allemagne)**
- MLS en disponibilité générale en avril 2025, activé pour tous les utilisateurs et équipes de Wire Cloud ; testé jusqu'à 2 000 membres par groupe et 8 appareils par membre — [wire.com, annonce MLS (primaire)](https://wire.com/en/blog/wire-mls-is-now-generally-available)
- Fédération toujours en développement (API de fédération V5, changelog d'octobre 2026) — [SourceForge, wire-server 2026-10-26](https://sourceforge.net/projects/wire-server.mirror/files/2026-10-26/)
- Positionnement entreprise et secteur public ; identité par e-mail ou @pseudo [connaissance antérieure] — [wire.com](https://wire.com/)

**iMessage (Apple)**
- PQ3 depuis iOS 17.4 (2024) — [trainingexpress (secondaire)](https://trainingexpress.org.uk/end-to-end-encryption/) ; source primaire [connaissance antérieure] : [security.apple.com/blog/imessage-pq3](https://security.apple.com/blog/imessage-pq3/)
- RCS chiffré de bout en bout entre iPhone et Android : tests dans iOS 26.4 bêta (février 2026), bêta publique avec iOS 26.5 (mai 2026). Il faut iOS 26.5+, la dernière version de Google Messages et un opérateur compatible des deux côtés ; un cadenas et la mention « Encrypted » s'affichent — [MacRumors](https://www.macrumors.com/2026/02/16/ios-26-4-rcs-encryption-testing/) ; [9to5Mac, 27 mai 2026](https://9to5mac.com/2026/05/27/ios-26-5-gave-messages-app-encrypted-rcs-heres-how-to-check-its-working/) ; [Engadget](https://www.engadget.com/2164303/ios-26-5-will-add-end-to-end-encryption-for-rcs-messages/)
- Lacune : je n'ai pas obtenu de source sur les fonctions d'iOS 26 (sondages, arrière-plans, filtrage des inconnus).

**Snapchat**
- Chiffrement : Snaps photo et vidéo 1:1 décrits comme chiffrés de bout en bout depuis 2019, mais Snap ne le documente pas sur ses pages actuelles. Discussions texte et groupes généralement décrits comme non chiffrés de bout en bout. « My Eyes Only » est la seule fonction que Snap décrit explicitement comme chiffrée de bout en bout. Les sources se contredisent sur les appels — [lupyd (2026)](https://blogs.lupyd.com/blog/is-snapchat-end-to-end-encrypted/) ; [cyberunit](https://cyberunit.com/insights/how-secure-is-snapchat/)
- Le produit repose sur l'éphémère par défaut (Snaps effacés après lecture, discussions effacées après lecture ou après 24 h), les Stories, la Snap Map, les « streaks », les filtres et lentilles en réalité augmentée et Snapchat+ [connaissance antérieure] — [help.snapchat.com](https://help.snapchat.com/)

### Inferences
- L'identité par pseudo est devenue la norme attendue en 2026 : Signal (2024) et WhatsApp (2026) en ont ajouté. Mais chez eux, le pseudo cache le numéro sans le remplacer. Seuls Threema, Session, SimpleX et Olvid fonctionnent vraiment sans numéro.
- Les applis sans identifiant (SimpleX, Olvid) perdent la recherche par pseudo et dépendent des liens et des QR. Les deux misent beaucoup sur le lien d'invitation court.
- Snapchat montre que l'éphémère par défaut attire un public de masse (jeunes) quand il est au cœur du produit. Mais Snapchat n'est pas une référence en sécurité.

### Gaps
- Limites exactes non vérifiées pour iMessage (groupes, FaceTime de groupe), Snapchat (taille des groupes, appels), SimpleX (taille des groupes), Wire (participants aux appels) et Olvid (taille des groupes).
- Accessibilité et personnalisation (thèmes, tailles de texte, lecteurs d'écran) : aucune source comparative trouvée.
- Paiements chez Signal (MobileCoin), état en 2026 : non trouvé.

---

## 2. Modèle de sécurité et de confidentialité (E2EE par défaut, métadonnées, post-quantique, open source, audits, juridiction, modèle économique)

### Takeaway
Le chiffrement de bout en bout par défaut est acquis chez Signal, WhatsApp, Threema, Olvid, Session, SimpleX, Wire et iMessage, mais pas chez Telegram ni pour les discussions Snapchat. Fin 2026, seuls Signal (PQXDH en 2023, puis SPQR et la « triple ratchet » en octobre 2025), iMessage (PQ3, 2024) et SimpleX (sntrup761, 1:1 seulement) protègent les messages contre les ordinateurs quantiques. Threema vise fin 2026 (non confirmé), Olvid 2027, et Wire n'a rien montré en production.

### Cited Findings
- Signal SPQR : la « Sparse Post-Quantum Ratchet » s'ajoute à la Double Ratchet pour former une « Triple Ratchet ». Elle injecte des secrets ML-KEM-768 au fil de la conversation. Annonce le 2 octobre 2025, déploiement progressif. Une fois tous les clients compatibles, Signal l'imposera et archivera les sessions non protégées — [signal.org/blog/spqr (primaire)](https://signal.org/blog/spqr/) ; [BleepingComputer](https://www.bleepingcomputer.com/news/security/signal-adds-new-cryptographic-defense-against-quantum-attacks/)
- Signal PQXDH (X25519 + Kyber/ML-KEM pour l'échange initial) depuis 2023 [connaissance antérieure] — [signal.org/blog/pqxdh](https://signal.org/blog/pqxdh/)
- Je n'ai trouvé aucune preuve, fin 2026, que SPQR soit imposé partout : à considérer comme non confirmé — [résultats de recherche, absence de source](https://signal.org/blog/spqr/)
- Les Secure Backups de Signal ne mentionnent pas de protection post-quantique — [skopx](https://skopx.com/post-quantum/is-signal-quantum-safe)
- Threema : partenariat avec IBM Research annoncé en février 2026. Selon le CTO interrogé par la NZZ en juillet 2026, l'objectif est un déploiement dans les applis d'ici fin 2026 (non confirmé) — [Cyber Kendra](https://www.cyberkendra.com/quantum-safe/threema)
- Olvid : pas de chiffrement post-quantique pour l'instant, mécanisme hybride ML-KEM prévu pour 2027 — [résumé de qdayexplained / autourdelimage](https://qdayexplained.com/post-quantum-apps/)
- SimpleX : hybride avec sntrup761, par défaut depuis la v5.7 pour les discussions directes, pas pour les groupes — [qdayexplained (tracker)](https://qdayexplained.com/post-quantum-apps/)
- Wire : passé de Proteus à MLS. Aucune preuve publique d'échange de clé post-quantique en production, même si la bibliothèque CoreCrypto a ajouté des suites MLS post-quantiques — [atlantsecurity](https://atlantsecurity.com/learn/top-7-secure-messaging-apps) ; [wire.com MLS](https://wire.com/en/blog/wire-mls-is-now-generally-available). Wire n'a publié aucun audit de son implémentation MLS — [privacypick](https://privacypick.com/messengers/wire/)
- iMessage PQ3 depuis iOS 17.4 (2024) — [trainingexpress](https://trainingexpress.org.uk/end-to-end-encryption/)
- WhatsApp : aucune source sur un passage au post-quantique en 2026 (gap).
- Telegram : groupes et chaînes non chiffrés de bout en bout — [lupyd](https://blogs.lupyd.com/blog/is-telegram-end-to-end-encrypted/)
- SimpleX : nouvel audit Trail of Bits publié en novembre 2026 avec la v7.1.8 — [freedom.tech](https://freedom.tech/posts/2026-12-12-simplex-chat-7-1-8/)
- Olvid : certification CSPN de l'ANSSI ; serveur open source depuis janvier 2026 ; infrastructure européenne — [cyber-securite.fr](https://www.cyber-securite.fr/olvid-une-revolution-dans-la-messagerie-securisee/) ; [ia-cyber-securite.fr](https://www.ia-cyber-securite.fr/signal-vs-threema-vs-olvid-messagerie-chiffree-communications-professionnelles-2026/)
- Session : réseau propre (Session Network, 2025), pas de numéro, routage en oignon [connaissance antérieure pour le routage] — [Wikipedia Session](https://en.wikipedia.org/wiki/Session_(software)). Session a retiré le « Perfect Forward Secrecy » en 2020, ce que des chercheurs ont critiqué [connaissance antérieure, à vérifier]
- Modèles économiques : Telegram vit de Premium, de la publicité, des Stars et d'accords liés au Toncoin — [railsfast](https://railsfast.com/how-does-telegram-make-money). Session teste un abonnement « Pro » — [getsession.org](https://getsession.org/session-pro-beta). Olvid vend des offres payantes (appels, Business) — [blogdumoderateur](https://www.blogdumoderateur.com/tools/olvid/). Signal vit de dons, Threema de l'achat unique, WhatsApp de l'entreprise et des publicités dans Statuts et Chaînes [connaissance antérieure].
- Métadonnées [connaissance antérieure] : « sealed sender » chez Signal (2018) ; graphe social chiffré côté serveur chez Signal ; SimpleX sans identifiant (files de messages unidirectionnelles par contact) ; Olvid sans annuaire — [signal.org/blog/sealed-sender](https://signal.org/blog/sealed-sender/) ; [europeanpurpose (Olvid)](https://europeanpurpose.com/tool/olvid)

### Inferences
- Le post-quantique dès le premier jour, pour le 1:1 **et** les groupes, est un vrai différenciateur fin 2026 : aucune appli européenne (Threema, Olvid, Wire) ne l'a en production d'après ces sources, et SimpleX ne protège que le 1:1. Une suite MLS hybride X25519 + ML-KEM-768 (cas du projet) serait en avance sur Wire, qui utilise MLS sans suite post-quantique par défaut.
- Sauvegardes : même Signal n'a pas de sauvegarde post-quantique. C'est un point à traiter explicitement (ou à éviter : « éphémère par défaut » rend la sauvegarde moins nécessaire).
- Hébergement en France : seul Olvid le revendique parmi les dix, avec certification ANSSI. C'est le concurrent direct sur ce terrain.

### Gaps
- Pas de source primaire 2026 sur la juridiction et l'hébergement de chaque appli (Signal aux États-Unis, Threema en Suisse, Wire en Allemagne et Suisse, Session en Suisse [connaissance antérieure], SimpleX au Royaume-Uni [connaissance antérieure]).
- Pas d'information 2026 sur un passage de WhatsApp ou de Snapchat au post-quantique.
- Le comparatif securemessagingapps.com n'a pas été consulté (budget d'appels).

---

## 3. Nouveautés 2024-2026 et leurs raisons

### Takeaway
Trois tendances : (1) cacher le numéro (pseudos chez Signal en 2024 et WhatsApp en 2026), (2) passkeys et sauvegardes chiffrées faciles à restaurer (WhatsApp 2026, Signal 2025), (3) protection post-quantique et appels de groupe sans groupe préalable (liens d'appel). Côté écosystème, Telegram et SimpleX se tournent vers les chaînes et la monétisation.

### Cited Findings
- 2024, Signal : pseudos pour protéger le numéro — [veilnorth](https://veilnorth.com/articles/signal-review-2026-is-signal-really-private.html) ; liens d'appel (novembre 2024), pour concurrencer Zoom et Teams en privé — [signal.org/blog/call-links](https://signal.org/blog/call-links/) ; [TechRadar](https://www.techradar.com/pro/signal-wants-to-offer-a-more-private-alternative-to-zoom-and-microsoft-teams-group-calls)
- 2024, iMessage : PQ3 — [trainingexpress](https://trainingexpress.org.uk/end-to-end-encryption/)
- 2025, Signal : Secure Backups (Signal 8.0) et SPQR (2 octobre 2025) — [abit.ee](https://abit.ee/en/soft/messengers/signal-secure-backups-backup-end-to-end-encryption-signal-80-spqr-post-quantum-encryption-news-en) ; [signal.org/blog/spqr](https://signal.org/blog/spqr/)
- 2025, Telegram : appels de groupe chiffrés de bout en bout jusqu'à 200 personnes, place de marché de cadeaux — [BW Businessworld](https://www.businessworld.in/article/telegram-rolls-out-major-update-with-encrypted-group-calls-business-automation-555612) ; [telegram.org/evolution](https://telegram.org/evolution)
- 2025, Wire : MLS en disponibilité générale (avril) — [wire.com](https://wire.com/en/blog/wire-mls-is-now-generally-available)
- 2025, Session : Groups v2 et Session Network — [aide Session](https://sessionapp.zendesk.com/hc/en-us/articles/42848534131097-How-do-I-upgrade-my-Session-group-chats-to-Groups-v2) ; [Wikipedia](https://en.wikipedia.org/wiki/Session_(software))
- 2026, WhatsApp : pseudos (réservation le 29 juin), plusieurs passkeys, passkey pour la sauvegarde, mot de passe alphanumérique pour la vérification en deux étapes (25 août) — [WABetaInfo](https://wabetainfo.com/whatsapp-launches-username-reservation-update/) ; [Sammy Fans](https://www.sammyfans.com/2026/08/25/whatsapp-gets-3-big-security-features-you-should-know-about/)
- 2026, Apple : RCS chiffré de bout en bout (iOS 26.5, mai) — [9to5Mac](https://9to5mac.com/2026/05/27/ios-26-5-gave-messages-app-encrypted-rcs-heres-how-to-check-its-working/)
- 2026, Olvid : serveur open source (janvier), boutique (avril), offre Business — [cyber-securite.fr](https://www.cyber-securite.fr/olvid-une-revolution-dans-la-messagerie-securisee/)
- 2026, Threema : travaux post-quantiques avec IBM (février) — [Cyber Kendra](https://www.cyberkendra.com/quantum-safe/threema)
- 2026, SimpleX : v7 (chaînes, relais, noms publics, signature des messages, audit Trail of Bits) — [freedom.tech](https://freedom.tech/posts/2026-12-12-simplex-chat-7-1-8/)
- 2026, Signal : appels de groupe portés à 75 (selon la page d'aide, à confirmer) ; fichiers à 200 Mo (source secondaire, à confirmer) — [support.signal.org](https://support.signal.org/hc/en-us/articles/360052977792-Group-Video-Calling)

### Inferences
- Les « pourquoi » officiels (protéger le numéro, remplacer Zoom, anticiper « récolter maintenant, déchiffrer plus tard ») confirment les choix du projet : sans numéro, appels par lien, post-quantique.
- Les passkeys deviennent la norme pour protéger le compte et la sauvegarde (WhatsApp : plus d'un milliard de comptes). Le projet en a déjà pour son compte : c'est cohérent avec le marché.

### Gaps
- Raisons officielles des pseudos WhatsApp (pas de communiqué Meta primaire obtenu).
- Pas de liste fiable des nouveautés Snapchat et iMessage 2025-2026 côté fonctions.

---

## 4. Fonctions indispensables (« table stakes ») et fonctions distinctives

### Takeaway
Une messagerie doit offrir dès le départ : 1:1 et groupes, vocaux, appels audio et vidéo 1:1 et de groupe, envoi de photos, vidéos et fichiers, réactions, réponses citées, modification et suppression pour tous, messages éphémères, ajout par QR ou lien, multi-appareil avec version ordinateur, et un moyen de récupération ou de sauvegarde. Les succès viennent d'un trait fort : la portée (WhatsApp), la plateforme de chaînes et de bots (Telegram), la confiance cryptographique (Signal), l'éphémère et le visuel (Snapchat), l'intégration au système (iMessage), l'anonymat sans identifiant (SimpleX, Session, Threema, Olvid).

### Cited Findings
- Fonctions de base attendues : les avis sur Olvid reprochent l'absence de recherche dans les messages, de suppression multiple et d'indicateur de frappe. Des fonctions jugées secondaires deviennent donc des points faibles visibles — [lafabriquedunet](https://www.lafabriquedunet.fr/logiciel/olvid)
- Le multi-appareil est un critère de comparaison clé : Wire attaque Threema sur ce point, et les comparatifs 2026 le citent comme un retard de Threema — [wire.com/en/wire-vs-threema](https://wire.com/en/wire-vs-threema) ; [teamzlab](https://apps.teamzlab.com/blog/threema-alternatives-2026-why-users-are-switching/)
- Les appels de groupe chiffrés sont désormais attendus jusqu'à des dizaines de personnes : WhatsApp 32, Signal 50 à 75, Telegram 200, Threema 16 ou 32 — [shattered.io](https://shattered.io/signal-vs-whatsapp-vs-telegram/) ; [businessworld](https://www.businessworld.in/article/telegram-rolls-out-major-update-with-encrypted-group-calls-business-automation-555612) ; [calendar0](https://www.calendar0.app/blog/threema-vs-signal)
- Différenciateurs Telegram : groupes de 200 000, fichiers de 2 à 4 Go, Stars, mini-apps, cadeaux — [sqmagazine](https://sqmagazine.co.uk/whatsapp-vs-telegram/) ; [telegram.org/evolution](https://telegram.org/evolution)
- Différenciateur Olvid : pas d'annuaire, certification ANSSI, origine française — [cyber-securite.fr](https://www.cyber-securite.fr/olvid-une-revolution-dans-la-messagerie-securisee/)
- Différenciateur SimpleX : aucun identifiant, relais auto-hébergeables, audits — [GitHub](https://github.com/simplex-chat/simplex-chat)
- Différenciateur Wire : MLS jusqu'à 2 000 membres, orientation entreprise — [wire.com](https://wire.com/en/blog/wire-mls-is-now-generally-available)

### Inferences
- **Indispensables** pour une nouvelle messagerie (synthèse) : (1) inscription sans friction (pseudo, QR, lien court) ; (2) 1:1 et groupes ; (3) messages éphémères avec minuteurs simples ; (4) vocaux ; (5) appels audio et vidéo 1:1 et de groupe, rejoignables par lien ; (6) photos, vidéos et fichiers d'au moins 100 Mo (les références vont de 100 Mo à 2 Go) ; (7) réactions, réponses, modification et suppression pour tous ; (8) notifications fiables ; (9) multi-appareil et ordinateur ; (10) récupération du compte (passkey) ; (11) recherche locale ; (12) indicateurs de frappe et de lecture, désactivables.
- **Souvent attendus mais secondaires** : sondages, autocollants et GIF (attention : une recherche de GIF via un service tiers est contraire à la règle « aucune ressource tierce »), stories, thèmes.
- **À éviter ou différer** (contraires à la confidentialité ou à la simplicité) : chaînes publiques géantes, bots et mini-apps, paiements intégrés, IA intégrée, découverte par carnet d'adresses.
- **Positionnement possible du projet** : « sans numéro + éphémère par défaut + post-quantique en 1:1 **et** en groupe + hébergé en France ». Aucun des dix concurrents ne réunit ces quatre points fin 2026 d'après ces sources. Olvid est le plus proche : français, sans numéro, éphémère en option, mais pas post-quantique avant 2027. SimpleX vient ensuite : sans identifiant, post-quantique en 1:1 seulement, pas en France.
- Risque : l'éphémère par défaut contredit l'attente d'historique et de sauvegarde. Snapchat prouve qu'il est accepté quand il est assumé dès le départ. Il faudra des minuteurs clairs et peut-être un moyen explicite de garder un message.

### Gaps
- Pas d'enquête utilisateurs chiffrée (sondage) sur les fonctions jugées indispensables : la liste ci-dessus est une synthèse, pas une donnée mesurée.
- Accessibilité (VoiceOver, TalkBack, contraste, sous-titres des vocaux) : non documentée dans les sources trouvées.
