# Options de confidentialité et de sécurité des messageries grand public (état fin 2026)

Avertissement de méthode : WebFetch a été bloqué (hôtes non autorisés : faq.whatsapp.com, telegram.org, core.telegram.org, support.apple.com, discord.com, blog.whatsapp.com, eff.org, which.co.uk, bitdefender.com, techrepublic.com). Tout ce qui suit vient de résumés de WebSearch ; aucune page officielle n'a pu être lue en entier. Beaucoup de sources sont des guides tiers (marqués « tiers »). L'inventaire est donc PARTIEL : les lacunes sont listées par section. Rien n'est affirmé sans lien.

## 1. Qui peut me contacter, m'ajouter à un groupe, demandes de messages d'inconnus

### Takeaway
Le standard de fait : contrôle d'ajout aux groupes (tous / contacts / personne), dossier filtré pour inconnus (Apple, Viber, LINE, Discord), et en 2026 l'identifiant sans numéro (usernames WhatsApp, avec clé optionnelle). Shhgone, sans numéro ni nom d'utilisateur, doit offrir au minimum : invitation sur demande, boîte de demandes silencieuse, et un secret d'accès optionnel.

### Cited Findings
- WhatsApp, usernames annoncés en juin 2026 : pas d'annuaire public, pas d'autocomplétion, nom exact nécessaire pour un premier contact ; une clé/PIN optionnelle peut être exigée pour écrire ; déploiement progressif par pays — [Which?/BleepingComputer/Al Jazeera via recherche](https://bleepingcomputer.com/news/security/whatsapp-rolls-out-usernames-to-help-users-hide-their-phone-number) ; [Al Jazeera](https://www.aljazeera.com/news/2026/6/30/what-privacy-settings-has-whatsapp-changed) ; un média (EWN) parle de « pin », les autres de « username key » : [EWN](https://www.ewn.co.za/2026/07/20/whatsapps-new-username-feature-a-massive-win-for-privacy)
- WhatsApp : Réglages > Confidentialité > Groupes, choix « Mes contacts » recommandé contre les arnaques par ajout forcé (granularité exacte tous/contacts/contacts sauf non confirmée ici) — [Easytechguides (tiers)](https://www.easytechguides.com/whatsapp-privacy-settings/)
- Telegram : par défaut tout le monde ayant votre numéro peut vous ajouter à un groupe ; réglage « Groupes et canaux » restreignable aux contacts — [Kaspersky](https://www.kaspersky.co.in/blog/telegram-privacy-security/22413/)
- Telegram Premium : réglage Confidentialité > Messages, les inconnus ne peuvent écrire qu'en payant des Stars ; exceptions gratuites pour certains utilisateurs ou membres de groupes ; remboursement en un toucher ; retrait des Stars 21 jours après gain ; champ API `noncontact_peers_paid_stars` — [Telegram blog](https://telegram.org/blog/star-messages-gateway-2-0-and-more/?setln=en) ; [API privacy](https://core.telegram.org/api/privacy)
- Telegram, mars 2026 : désactivation du partage (transfert/copie) en conversation privée (Premium), balises de membre — [Neowin](https://www.neowin.net/news/telegram-gets-big-update-with-sharing-prevention-member-tags-and-more/)
- Apple iOS 26 : « Filtrer les expéditeurs inconnus » (Screen Unknown Senders), désactivé par défaut (activé à la mise à jour si le filtre iOS 18 l'était) ; messages d'inconnus dans un filtre dédié ; notifications autorisées visibles 8 h dans la liste puis déplacées ; options de notification selon région (États-Unis, Brésil, Inde) ; « Filtrer le spam » activé par défaut, dossier spam purgé après 90 jours — [Apple Support](https://support.apple.com/en-us/125068) ; [MacRumors](https://www.macrumors.com/how-to/ios-screen-unknown-senders-messages/)
- Viber : invitations de non-contacts placées dans le dossier « Message Requests » ; réglage « Contrôler qui peut vous ajouter aux groupes » (Réglages > Confidentialité) — [Viber Help, guide ados](https://help.viber.com/hc/en-us/articles/25771800726557-Teens-privacy-guide)
- LINE : « Autoriser les autres à m'ajouter par ID » désactivable ; « Filtrer les messages » rejette les messages d'inconnus (sources tierces, étiquettes peut-être obsolètes) — [JoinDeleteMe](https://joindeleteme.com/is-site-safe/is-line-app-safe/)
- Discord : « Message Requests » activé par défaut pour les ados ; filtre de spam des MP ; réglage « Autoriser les messages privés des membres du serveur » (par serveur) ; trois cases de demandes d'ami décochables ; défaut du filtre de spam incertain selon les pages — [Discord Safety](https://discord.com/safety/360044153831-Helping-your-teen-stay-safe-on-Discord) ; [Discord, 4 étapes](https://discord.com/safety/360043857751-Four-steps-to-a-super-safe-account)
- Snapchat : « Me contacter » = Tout le monde / Amis (un article récent dit « Tout le monde » désormais limité aux comptes créateur/entreprise) ; « Me voir dans Ajout rapide » désactivable (parfois renommé « Trouver des amis ») — [Tech2Geek](https://www.tech2geek.net/10-snapchat-privacy-settings-you-should-change-right-now-in-2026/) ; [MakeUseOf](https://www.makeuseof.com/snapchat-privacy-settings-you-need-to-change-to-secure-your-account/) (tiers)

### Inferences
- Pour Shhgone (pas d'identifiant public), l'équivalent des usernames WhatsApp + clé est le lien/code d'invitation secret ; le « minimum à ne pas offrir moins » = invitation de groupe sur demande + boîte de demandes silencieuse + code de contact révocable.
- Le modèle Telegram « payer pour écrire à un inconnu » est incompatible avec le choix sans paiement de Shhgone ; à écarter (paiement lié à identité).

### Gaps
- Granularités exactes WhatsApp (tous / contacts / contacts sauf) pour groupes, et « invitation de groupe sur demande » : page officielle illisible.
- Options exactes Messenger de demandes de messages, Discord « Message Requests » pour adultes, Snapchat 2026 officiel : non vérifiés.

## 2. Appels : qui peut appeler, inconnus, ne pas déranger, relais anti-IP

### Takeaway
Silence des appelants inconnus et protection de l'adresse IP via relais sont présents chez WhatsApp et Telegram ; Apple filtre les appels en 2026. Un relais systématique est le choix le plus protecteur.

### Cited Findings
- WhatsApp : « Silence Unknown Callers » (Réglages > Confidentialité > Appels), les appels restent dans l'historique ; « Protéger l'adresse IP dans les appels » (Confidentialité > Avancé) — [Easytechguides (tiers)](https://www.easytechguides.com/whatsapp-privacy-settings/) ; [VPNRice (tiers)](https://vpnrice.com/news/whatsapp-privacy-settings-guide)
- WhatsApp, juin 2026 : « contexte de l'appelant » pour les appelants hors contacts — [TechRepublic](https://www.techrepublic.com/article/news-whatsapp-security-updates-2fa-passkeys-caller-context/)
- Telegram : Confidentialité > Appels, restriction de qui peut appeler et des appels pair-à-pair (qui expose l'IP) — [Online Tech Tips](https://www.online-tech-tips.com/hide-phone-number-last-seen-telegram-privacy-settings/) ; [Kaspersky](https://www.kaspersky.co.in/blog/telegram-privacy-security/22413/)
- Discord : tous les appels vocaux/vidéo sont chiffrés de bout en bout (protocole DAVE) depuis mars 2026, hors salons « scène » ; le texte et les fichiers ne le sont pas — [Discord blog](https://discord.com/blog/every-voice-and-video-call-on-discord-is-now-end-to-end-encrypted) ; [Hypertext](https://htxt.co.za/2026/05/discord-has-been-encrypting-all-voice-and-video-calls-since-march/)
- Apple : filtrage des appels de numéros inconnus dans l'app Téléphone (iOS 26) — [Tom's Guide](https://www.tomsguide.com/phones/iphones/how-to-screen-texts-from-unknown-senders-in-ios-26-messages) (détails non obtenus)

### Inferences
- Shhgone devrait faire passer tous les appels par relais (aucune IP exposée), avec « sonnerie seulement pour contacts » et horaires de silence.

### Gaps
- Horaires/ne pas déranger par app, granularité « qui peut m'appeler » (WhatsApp, Viber, LINE, Messenger, Snapchat) : non trouvés.

## 3. Verrouillage, chats cachés, profils secondaires

### Takeaway
Quatre approches : verrou d'app (PIN/biométrie), verrou par conversation (WhatsApp Chat Lock, Snapchat Mes Yeux Seulement, Viber chats cachés), dossier masqué à code secret, et en bêta chats cachés Telegram.

### Cited Findings
- WhatsApp Chat Lock : conversations individuelles/groupes dans un dossier « Chats verrouillés », ouvert par empreinte, visage ou code secret personnalisé — [Easytechguides (tiers)](https://www.easytechguides.com/whatsapp-privacy-settings/)
- Telegram : verrou par code (Confidentialité > Code de verrouillage), distinct du verrou du téléphone, n'enlève pas les chats cloud du serveur — [Kaspersky](https://www.kaspersky.co.in/blog/telegram-privacy-security/22413/) ; section « chats cachés » apparue en bêta (non publique au moment de la source) — [Zamin.uz (faible fiabilité)](https://zamin.uz/en/technology/227606-the-era-of-hidden-chats-on-telegram-correspondence-can-only-be-opened-with-a-special-password.html)
- Snapchat « Mes Yeux Seulement » : section de Souvenirs avec code propre, contenu irrécupérable si le code est perdu — [Tech2Geek](https://www.tech2geek.net/10-snapchat-privacy-settings-you-should-change-right-now-in-2026/) (tiers)
- Viber chats cachés : retirés de la liste, protégés par un PIN unique ; réinitialiser le PIN supprime les chats cachés ; communautés non cachables — [Viber Help](https://help.viber.com/hc/en-us/articles/9423180947869-Chat-knowledge-base)
- LINE : code de verrouillage de l'app (Confidentialité) ; « Chat caché » ancien — [JoinDeleteMe](https://joindeleteme.com/is-site-safe/is-line-app-safe/) (tiers, ancien)
- Messenger : PIN de restauration des chats chiffrés, réinitialisable depuis un appareil où il a été créé ; verrou d'app signalé seulement par un tiers (non confirmé) — [Meta Help](https://www.facebook.com/help/messenger-app/479091330683112)

### Inferences
- À offrir : verrou d'app, verrou par conversation avec code distinct, dossier caché ; avertissement clair de perte irréversible si le code est oublié.

### Gaps
- Faces ID / verrou iMessage (Apple n'a pas de verrou par conversation natif confirmé ici ; l'option « Masquer les alertes » non trouvée), second profil/compte (WhatsApp multi-compte, Telegram jusqu'à plusieurs comptes) non sourcés.

## 4. Présence, accusés, médias éphémères, suppression, édition, captures

### Takeaway
Les durées et défauts sont variables ; la tendance 2025–2026 : minuteur par défaut pour nouveaux chats (jusqu'à 90 jours), vue unique, blocage du transfert/export par chat.

### Cited Findings
- WhatsApp : Dernière connexion/En ligne, photo de profil, Infos réglables sur « Mes contacts » ou « Personne » ; masquer sa dernière connexion masque celle des autres — [CodingNowAI (tiers)](https://codingnowai.in/others/insight.php?slug=whatsapp-privacy-settings-you-must-change-right-now) ; [TechBloat (tiers)](https://www.techbloat.com/how-to-hide-your-online-status-and-protect-your-privacy-in-whatsapp.html)
- WhatsApp : messages éphémères 24 h / 7 j / 90 j ; minuteur par défaut pour nouveaux chats individuels — [GSMArena](https://m.gsmarena.com/whatsapp_disappearing_messages_default_new_chats-news-52168.php) ; une source tierce dit qu'il est désactivé par défaut au niveau chat
- WhatsApp « Vue unique » : photographiable par un autre appareil — [EFF SSD](https://ssd.eff.org/module/how-to-use-whatsapp) (tiers/ONG)
- WhatsApp Advanced Chat Privacy (avril 2025) : réglage par chat, désactivé par défaut ; bloque export du chat, téléchargement automatique des médias, et usage de Meta AI dans le chat ; ne bloque pas les captures d'écran ; en conversation 1-à-1 chacun peut le changer, en groupe réservé aux admins si « Modifier les infos du groupe » est restreint — [EFF](https://www.eff.org/id/deeplinks/2025/09/what-whatsapps-advanced-chat-privacy-really-does) ; [Blog WhatsApp](https://blog.whatsapp.com/introducing-advanced-chat-privacy)
- Messenger : messages éphémères 24 h, seulement dans les chats chiffrés de bout en bout — [Meta/PhoneArena](https://www.phonearena.com/news/Meta-Messenger-ramps-up-security-with-default-end-to-end-encryption-and-rolls-out-new-features_id153295)
- Viber : messages éphémères en 1-à-1 et groupes, défaut pour nouveaux 1-à-1, durées indicatives 10 s à 1 jour ; sources divergentes sur la notification de capture — [Viber Help](https://help.viber.com/hc/en-us/articles/9423180947869-Chat-knowledge-base) ; [Viber blog](https://www.viber.com/en/blog/2021-01-27/securitips-how-to-play-it-safe-on-viber-and-how-your-chats-are-kept-private/)
- Viber : masquer le statut en ligne et les accusés (« Vu ») — mêmes sources
- Telegram : minuteurs d'autodestruction (chats secrets, médias) — [Turrit (tiers)](https://iturrit.com/blog/telegram-secret-chat-hidden-conversations-2025-2026)
- iMessage : « Annuler l'envoi » avec note dans les deux transcriptions (limite 2 min selon source tierce) ; messages modifiés marqués « Modifié », historique visible ; « Supprimés récemment » 30 jours — [Apple Support](https://support.apple.com/guide/personal-safety/manage-safety-settings-in-messages-ipsdccb7919d/web) ; [A Digital Boom (tiers)](https://adigitalboom.com/guides/unsend-message)

### Inferences
- Minimum Shhgone : minuteur par défaut par compte ET par conversation, durées de 10 s à 90 j, vue unique, interdiction de transfert/export par conversation (comme Advanced Chat Privacy), accusés/frappe/présence désactivables, avec la réciprocité à expliquer (se cacher = ne plus voir les autres).
- Aucune app ne garantit le blocage de capture sur tous les appareils ; à présenter honnêtement.

### Gaps
- Limite exacte « supprimer pour tous » WhatsApp (≈ 2 j selon connaissance antérieure, non sourcé ici), fenêtre d'édition WhatsApp (≈ 15 min, non confirmée), Snapchat notification de capture, Discord/Line/Messenger : non trouvés.

## 5. Comptes, vérification, sauvegardes, appareils liés, nouveautés 2025-2026

### Takeaway
2026 : WhatsApp remplace le PIN à 6 chiffres par un mot de passe plus long, accepte plusieurs passkeys, ajoute Strict Account Settings ; Apple a Contact Key Verification et PQ3 ; Discord chiffre les appels de bout en bout.

### Cited Findings
- WhatsApp 2026 : PIN de vérification en deux étapes à 6 chiffres remplacé par un mot de passe plus long ; plusieurs passkeys ; contexte pour appelants inconnus — [TechRepublic](https://www.techrepublic.com/article/news-whatsapp-security-updates-2fa-passkeys-caller-context/) ; [Bitdefender](https://www.bitdefender.com/en-gb/blog/hotforsecurity/whatsapp-account-theft-defense)
- WhatsApp « Strict Account Settings » (Confidentialité) : verrouille un ensemble de protections pour situations à risque, disponible sur certains comptes seulement — [Cloudspress (tiers)](https://www.cloudspress.com/8-whatsapp-features-to-boost-your-security-and-privacy-in-2026/)
- WhatsApp : sauvegardes chiffrées par mot de passe, clé de 64 chiffres ou passkey (déploiement progressif fin 2025), non chiffrées par défaut — [TechPP, novembre 2026 (tiers)](https://techpp.com/2026/11/03/whatsapp-privacy-setup-guide/)
- iMessage : Contact Key Verification (iOS 17.2+, les deux parties) alerte si la clé d'un contact change ; PQ3 depuis iOS 17.4 (mars 2024) ; mode Isolement durcit Messages — [Apple Security Research](https://security.apple.com/blog/imessage-contact-key-verification/) ; [Apple PQ3](https://security.apple.com/blog/imessage-pq3/)
- Messenger : chiffrement de bout en bout par défaut pour chats personnels (déploiement décrit en cours par Meta) ; historique chiffré à restaurer sur un nouvel appareil par PIN — [Meta](https://about.fb.com/news/2023/12/default-end-to-end-encryption-on-messenger/) ; [Meta Help](https://www.facebook.com/help/messenger-app/1084673321594605)
- LINE : Letter Sealing (chiffrement de bout en bout), activé par défaut selon l'aide LINE — [LINE Engineering](https://engineering.linecorp.com/en/blog/new-generation-of-safe-messaging-letter-sealing/) ; [LINE Help](https://help.line.me/line/android/?contentId=20003774)
- Discord : vérification d'âge/« teen-by-default » : état et calendrier contradictoires selon les sources (mondial vs prévu fin 2026) — [TechRadar](https://www.techradar.com/computing/social-media/discord-just-made-your-voice-and-video-calls-more-private-and-secure-than-ever-but-age-verification-privacy-concerns-havent-been-dispelled)
- Telegram : seuls les chats secrets sont chiffrés de bout en bout, à créer à la main ; pas de chat secret de groupe confirmé — [Secria (tiers)](https://secria.me/blog/is-telegram-safe/) ; [Turrit (tiers)](https://iturrit.com/blog/telegram-secret-chat-hidden-conversations-2025-2026)
- Discord : texte et fichiers non chiffrés de bout en bout (appels seulement) — [Discord blog](https://discord.com/blog/every-voice-and-video-call-on-discord-is-now-end-to-end-encrypted)

### Inferences
- Shhgone doit au moins offrir : vérification des clés par code/QR avec alerte de changement, passkeys multiples, sauvegarde chiffrée par défaut (pas en option), liste des appareils liés avec révocation, et mode « compte à risque ».

### Gaps
- Aperçus de liens (où générés), étiquettes de transfert, flux de blocage/signalement, alertes de connexion, listes d'appareils liés par app : non trouvés dans les sources lisibles.
- Telegram « mot de passe cloud » (2FA), Snapchat 2FA/appareils : non sourcés.
- Pages officielles à relire une fois les hôtes autorisés : faq.whatsapp.com, telegram.org/faq, core.telegram.org/api/privacy, support.apple.com, discord.com/safety, help.line.me, help.viber.com, facebook.com/help/messenger-app.
