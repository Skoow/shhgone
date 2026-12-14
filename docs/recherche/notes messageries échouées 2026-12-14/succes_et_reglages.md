# Messageries qui ont réussi : facteurs de percée et de rétention, réglages de confidentialité, qualités d'interface (copiables par Shhgone ?)

Contexte : Shhgone = messagerie E2EE MLS, sans numéro de téléphone (pseudo), éphémère par défaut, hébergée en France.
Notes de recherche au 14 décembre 2026. Limites de méthode : sites bloqués par le réseau de la session (research.contrary.com, techcrunch.com, alexanderjarvis.com) : seuls leurs extraits de recherche ont pu être lus. Beaucoup de sources sont secondaires (blogs, presse) ; signalé au cas par cas.

## Quels 10 à 15 facteurs expliquent l'essentiel des succès, classés par force des preuves ?

### Takeaway
Le facteur n° 1, de loin, est l'effet de réseau (on va là où sont ses proches) ; la vie privée ne fait choisir une app qu'à une minorité, mais elle déclenche des vagues de migration lors d'un choc (changement de règles de WhatsApp 2021, panne de 2021, contexte politique néerlandais 2025). Les percées s'expliquent ensuite par : un substitut gratuit à un service payant (SMS), une boucle virale native (stickers, enveloppes rouges, liens d'invitation, stories), la fiabilité, et une communauté-amorce très soudée (lycéens, joueurs, un pays).

### Cited Findings

**F1. Effet de réseau / pression des pairs (preuve la plus forte)**
- Étude CHI 2022 sur le changement de règles WhatsApp 2021 : en mai, 27 % avaient augmenté l'usage d'autres apps, seulement 16 % utilisaient moins WhatsApp ; freins : effets de réseau, difficulté à choisir une alternative, différences de fonctions, sentiment de perte de contrôle sur la répartition des contacts entre apps. Les alternatives choisies (Telegram, Signal) l'étaient surtout pour la vie privée — [CHI 2022 « Caught in the Network »](https://aminer.org/pub/627e30ca5aee126c0f9eb4c8/caught-in-the-network-the-impact-of-whatsapp-s-privacy-policy-update) ; [Aarhus University](https://cs.au.dk/news-events/news/show-news/artikel/are-we-really-free-to-choose-how-we-communicate-online)
- Étude Google/SOUPS 2016 (1 510 répondants + 31 entretiens) : vie privée et sécurité jouent un rôle mineur dans le choix d'une messagerie — [Google Research PDF](https://research.google.com/pubs/archive/45658.pdf)
- iMessage : stigmate de la « bulle verte » chez les ados américains (WSJ, janv. 2022, relayé) ; 87 % des ados US ont un iPhone (Piper Sandler 2021) ; un ex-cadre Apple : « iMessage amounts to serious lock-in » — [Loop Insight](https://www.loopinsight.com/2022/01/10/why-apples-imessage-is-winning-teens-dread-the-green-text-bubble/) ; [iPhone in Canada](https://www.iphoneincanada.ca/2022/01/08/apples-walled-garden-approach-to-imessage-is-why-87-of-u-s-teens-own-iphones-report/). Étude Bursztyn et al. (U. Chicago) : 66 % des utilisateurs d'iPhone préféreraient qu'on supprime la différence de couleur ; perte d'utilité « économiquement significative » — [Non-User Utility and Market Power](https://home.uchicago.edu/bursztyn/Non_User_Utility_and_Market_Power.pdf). Nuance : succès US très atypique au niveau mondial — [Daring Fireball](https://daringfireball.net/2022/01/seeing_green)

**F2. Remplacer gratuitement un service payant ou défaillant (SMS, appels)**
- KakaoTalk s'est positionné « messagerie gratuite » quand un SMS coûtait 30 KRW par segment, et a tenu cette gratuité — [Korea Times](https://www.koreatimes.co.kr/business/tech-science/20130114/nhns-line-rises-kakao-talk-stalls) ; [KoreaScience PDF](https://www.koreascience.kr/article/JAKO201634352407905.pdf)
- LINE est née du séisme de mars 2011 : réseaux SMS saturés, Wi-Fi/3G encore utilisables ; lancée en juin 2011 par NHN Japan — [Business Insider](https://www.businessinsider.in/how-japans-most-popular-messaging-app-emerged-from-the-2011-earthquake/articleshow/28713054.cms)
- WhatsApp : Koum inspiré notamment par la mauvaise connexion/le coût en Argentine (presse argentine) — [El Cronista](https://www.cronista.com/infotechnology/actualidad/se-inspiro-en-la-mala-conexion-en-argentina-y-creo-una-app-que-compraron-por-us-19000-m-la-increible-historia-de-whatsapp)

**F3. Chocs externes captés grâce à une inscription instantanée**
- Semaine du 5 au 12 janv. 2021 : Signal 17,8 M téléchargements (×61 vs 285 000), Telegram 15,7 M (×2) ; WhatsApp de 12,7 M à 10,6 M ; déclencheur : nouvelles conditions obligatoires au 8 février 2021 — [CNBC](https://www.cnbc.com/amp/2021/01/12/signal-telegram-downloads-surge-after-update-to-whatsapp-data-policy.html) ; [NBC News](https://www.nbcnews.com/tech/tech-news/whatsapp-growth-slumps-rivals-signal-telegram-rise-rcna223)
- Panne Facebook/WhatsApp de ~6 h (4 oct. 2021) : Telegram revendique 70 M de nouveaux utilisateurs en un jour, Signal « des millions » — [TechCrunch (extrait)](https://techcrunch.com/2021/10/05/telegram-says-it-added-70m-users-while-facebook-and-whatsapp-were-down/amp/) ; [Android Central](https://www.androidcentral.com/telegram-says-it-gained-70-million-new-users-after-six-hour-facebook-outage)
- Pays-Bas 2025 : téléchargements Signal 22 000 (déc. 2024) → 99 000 (janv. 2025) → 233 000 (févr. 2025), n° 1 des téléchargements ; enquête Newcom : 2,3 M d'utilisateurs Signal aux Pays-Bas vs 2,1 M Telegram, WhatsApp 13,8 M — [TechCrunch (extrait)](https://techcrunch.com/2025/03/02/signal-is-the-number-one-downloaded-app-in-the-netherlands-but-why) ; [NOS](https://nos.nl/l/2575477) ; [Bright.nl](https://www.bright.nl/nieuws/1311764/signal-groeit-explosief-ruim-2-miljoen-gebruikers-in-nederland.html). Aussi en tête des téléchargements en Finlande — [heise](https://heise.de/-11156168). Renouveau des messageries européennes sur fond de souveraineté — [Cybernews](https://cybernews.com/tech/european-messaging-apps/)
- Signal : 70 à 100 M d'utilisateurs actifs mensuels (avril 2025, Whittaker via NZZ, relayé) — [SQ Magazine](https://sqmagazine.co.uk/signal-statistics/) (secondaire)

**F4. Communauté-amorce dense, puis débordement**
- Snapchat : croissance d'abord par le bouche-à-oreille des lycéens du sud de la Californie ; 1 M → 100 M d'utilisateurs actifs quotidiens en ~3 ans — [Inc.](https://inc.com/christine-lagorio/real-origins-of-snapchat-growth.html)
- Discord : outil vocal interne d'un studio de jeu (Fates Forever) recyclé pour les joueurs ; « peut-être six utilisateurs » au début ; bouche-à-oreille ; ~150 M MAU et 19 M serveurs actifs/semaine en 2024 — [Wikipedia](https://www.wikipedia.org/wiki/Discord) ; [Spark Capital](https://www.sparkcapital.com/the-creators-story/from-one-video-game-to-a-community-of-millions-how-discord-evolves) ; [Inc. 30 under 30](https://inc.com/guadalupe-gonzalez/30-under-30-2018-discord.html)
- Telegram : popularité concentrée en Russie et ex-URSS, afflux après l'invasion de l'Ukraine (2022) — [Yahoo UK](https://uk.news.yahoo.com/telegram-probably-hit-one-billion-102800214.html)

**F5. Boucle virale native au produit (le message lui-même recrute)**
- WeChat : enveloppes rouges lancées le 17 janv. 2014 ; 5 M de participants et 20 M d'enveloppes les deux premiers jours (Xinhua) ; partenariat avec le Gala du Nouvel An (« secouer » le téléphone) en 2015 ; catalyseur du « super-app » et du paiement — [TNW](https://thenextweb.com/news/messaging-app-wechat-brings-chinese-new-year-traditions-into-the-mobile-era) ; [a16z « Money as message »](https://a16z.com/money-as-message/) ; [Medill PDF](https://spiegel.medill.northwestern.edu/wp-content/uploads/sites/2/2021/04/How-WeChat-redefined-rituals-in-a-digital-multiplatform-age-The-Medill-IMC-Spiegel-Research-Center.pdf) (chiffres divergents entre sources : 8 M d'utilisateurs / 40 M d'enveloppes selon Medill)
- LINE : stickers dès octobre 2011, « extraordinairement » populaires ; 17 M$ de ventes de stickers au T1 2013 ; ~2,4 milliards de stickers envoyés par jour (2016) ; personnages maison (Brown, Cony) — [Irish Times](https://www.irishtimes.com/business/technology/cute-icons-wicked-witches-how-line-reached-15bn-1.1707240) ; [TNW](https://thenextweb.com/asia/2013/07/12/stickers/) ; [phys.org 2016](https://phys.org/news/2016-04-mobile-chat-apps-line-kakao.pdf)
- Discord : serveurs = salons persistants + vocal, accessibles par lien d'invitation ; création en quelques minutes — [Wikipedia](https://www.wikipedia.org/wiki/Discord)

**F6. Onboarding quasi nul et découverte automatique des contacts (carnet d'adresses)**
- WhatsApp : identité = numéro, pas de mot de passe ni pseudo à créer ; premier coût majeur en 2009 = les SMS de vérification ; WhatsApp 2.0 en août 2009 ; 250 000 utilisateurs rapidement, 200 M en févr. 2013, 450 M+ au rachat (févr. 2014) — [Wikipedia (frise)](https://en.wikipedia.com/wiki/Template:WhatsApp_timeline) ; [GrowthHackers](https://growthhackers.com/companies/whatsapp/) ; [company-histories](https://company-histories.com/Whatsapp-Company-History.html)
- Pivot initial : un « statut » partagé ; avec les notifications push d'Apple (2009), les gens se servaient des changements de statut pour se « pinger » → la messagerie est née de l'usage observé (source secondaire) — [SlideShare « What made WhatsApp »](https://www.slideshare.net/slideshow/what-made-whatsapp-worth-19-billion/37469591) ; [Vator](https://vator.tv/2017-08-01-when-whatsapp-was-young-the-early-years/)

**F7. Fiabilité, vitesse, sobriété (WhatsApp) / légèreté de l'équipe**
- WhatsApp « anti-marketing » : pas de pub, pas de gadgets, produit qui marche — [GrowthHackers](https://growthhackers.com/companies/whatsapp/)
- Telegram : ~30 employés à plein temps pour 1 Md d'utilisateurs (mars 2025) ; tient la charge de +70 M en un jour avec ralentissements limités aux Amériques — [TechSpot](https://www.techspot.com/news/107220-telegram-reaches-one-billion-users-ceo-pavel-durov.html) ; [Android Central](https://www.androidcentral.com/telegram-says-it-gained-70-million-new-users-after-six-hour-facebook-outage)

**F8. Interface soignée, multi-appareils, synchro (Telegram)**
- 1 Md d'utilisateurs actifs mensuels (mars 2025), +50 M en un an ; un utilisateur ouvre Telegram 21 fois/jour en moyenne (affirmation de Durov) ; bénéfice 2024 : 547 M$ — [Yahoo/Telegram 1 Md](https://www.yahoo.com/news/telegram-hits-1-billion-active-011848089.html) ; [TechSpot](https://www.techspot.com/news/107220-telegram-reaches-one-billion-users-ceo-pavel-durov.html)
- Comparatifs : vrai multi-appareil, nuage synchronisé, brouillons synchronisés, dossiers de discussions, animations plus fluides et plus de personnalisation — [Make Tech Easier](https://maketecheasier.com/why-telegram-better-messaging-app-than-whatsapp) ; [Trusted Reviews](https://www.trustedreviews.com/versus/telegram-vs-whatsapp-4294342) ; [Digital Trends](https://digitaltrends.com/mobile/whatsapp-vs-telegram-which-is-better) ; [nextpit](https://nextpit.com/telegram-review-messenger). Contrepartie : discussions « cloud » non E2EE par défaut — [All About Cookies](https://allaboutcookies.org/telegram-vs-whatsapp)

**F9. Format éphémère et caméra d'abord (Snapchat)**
- L'app s'ouvre sur l'appareil photo ; « capturer et envoyer vite » est l'action centrale ; lancée en 2011 (Picaboo) — [Success.com](https://www.success.com/the-history-of-snapchat-how-disappearing-photos-changed-the-game) ; [Fortune](https://dc.fortune.com/2017/02/04/snapchat-abridged-history)
- 74 % des ados US utilisent Snapchat au moins une fois par mois (2024) — [Kinsta](https://kinsta.com/blog/snapchat-statistics/) (secondaire)
- Attrait de l'éphémère chez les ados : moins de pression, conversation « comme en vrai » — [SheKnows](https://www.sheknows.com/parenting/articles/3086263/snapchat-appeal-among-teens-ephemeral-messaging-communication/) ; [NZ Herald](https://nzherald.co.nz/lifestyle/snapchat-in-a-saturated-social-media-space-why-do-young-people-continue-to-use-it/Y57JLV5WHNCE7P4S44MUGRJ2R4)

**F10. Habitudes : stories, streaks, canaux**
- Stories (« My Story ») chez Snapchat en 2013, copiées par Instagram (2016) ; une source secondaire chiffre la baisse d'engagement de Snapchat de 15 à 40 % après — [Wikipedia Timeline](https://wikipedia.com/wiki/Timeline_of_Snapchat) ; [Product Habits](https://producthabits.com/?p=1146)
- Streaks (2015) : flamme + compteur après 3 jours consécutifs d'échanges ; étude belge associant streaks et usage problématique du smartphone chez les jeunes ados — [EBSCO](https://ebsco.com/research-starters/visual-arts/snapchat) (secondaire)
- WhatsApp : l'onglet Actus (Statuts + Chaînes) est utilisé par 1,5 Md de personnes par jour (juin 2025) — [Meta](https://about.fb.com/news/2025/06/helping-you-find-more-channels-businesses-on-whatsapp/)
- Telegram : canaux et contenu « non filtré » moteurs de la croissance en zone russophone — [Yahoo UK](https://uk.news.yahoo.com/telegram-probably-hit-one-billion-102800214.html)

**F11. Modèle économique qui ne dégrade pas l'expérience de base**
- WhatsApp : 1 $/an (gratuit 1re année), supprimé le 18 janv. 2016 ; passé payant/gratuit pour réguler la croissance en 2009 — [company-histories](https://company-histories.com/Whatsapp-Company-History.html) ; puis pubs limitées à l'onglet Actus, abonnements de chaînes, chaînes promues (juin 2025), discussions privées non utilisées pour le ciblage — [Meta](https://about.fb.com/news/2025/06/helping-you-find-more-channels-businesses-on-whatsapp/) ; [Search Engine Land](https://searchengineland.com/whatsapp-discovery-tools-ads-subscriptions-457079)
- LINE : gratuit pour bâtir la base, monétisation par stickers et jeux — [Business Insider](https://www.businessinsider.in/how-japans-most-popular-messaging-app-emerged-from-the-2011-earthquake/articleshow/28713054.cms)
- Telegram : rentable en 2024 (547 M$) — [TechSpot](https://www.techspot.com/news/107220-telegram-reaches-one-billion-users-ceo-pavel-durov.html)
- Signal : fondation à but non lucratif financée par dons (Brian Acton) — [TechCrunch (extrait)](https://www.techcrunch.com/2021/01/12/signal-brian-acton-talks-about-exploding-growth-monetization-and-whatsapp-data-sharing-outrage)

**F12. Connaissance culturelle locale**
- LINE dépasse KakaoTalk au Japon grâce à la meilleure compréhension culturelle de NHN/Naver et à un budget marketing supérieur — [Korea Times](https://www.koreatimes.co.kr/business/tech-science/20130114/nhns-line-rises-kakao-talk-stalls) ; [Hidden Japan](https://hiddenjapan.substack.com/p/line-em-up)

### Inferences
Classement proposé (force des preuves) et copiabilité pour Shhgone (sans numéro, pseudo, MLS, éphémère, France) :

| Rang | Facteur | Copiable ? | Comment (et risque) |
|---|---|---|---|
| 1 | Effet de réseau | Non directement | Viser des **groupes entiers** (une classe, une asso, une rédaction, une équipe) plutôt que des individus ; un lien de salon que l'on peut ouvrir **sans installer l'app** (site) réduit le coût d'essai pour les autres membres. |
| 2 | Chocs externes (fuites, changement de règles, panne, souveraineté) | Oui, en étant prêt | Inscription < 30 s, capacité serveur prévue pour des pics ×50, message « hébergé en France, aucun numéro » prêt. Les Pays-Bas 2025 montrent qu'un argument de souveraineté européenne porte. |
| 3 | Onboarding quasi nul | Oui | Pseudo + passkey, aucun e-mail ni numéro ; premier message envoyable en un geste via lien/QR. Mesurer le temps jusqu'au premier message. |
| 4 | Boucle virale native | Oui | Lien/QR d'invitation vers un salon (comme Discord) ; stickers propres à Shhgone (LINE) — attention : packs locaux, aucune ressource tierce. |
| 5 | Découverte des contacts | **Non** (pas de carnet d'adresses) | Remplacer par lien/QR de contact, pseudo + code (WhatsApp 2026 fait exactement « username + key »), et rencontre en personne. C'est le principal handicap structurel à assumer. |
| 6 | Fiabilité/vitesse | Oui | Indispensable ; un seul incident de perte de message tue la confiance plus qu'ailleurs, puisque l'éphémère empêche toute récupération. |
| 7 | Communauté-amorce | Oui | Choisir une niche où l'éphémère et l'absence de numéro sont un bénéfice évident (journalistes/sources, militants, soignants, ados/étudiants en France). |
| 8 | Interface soignée, multi-appareils | Partiellement | Animations, dossiers, thèmes : copiables. Synchro nuage à la Telegram : incompatible avec E2EE+éphémère ; MLS permet plusieurs appareils comme membres distincts. |
| 9 | Éphémère / caméra d'abord | Déjà au cœur | Snapchat prouve qu'éphémère = **moins de pression**, argument d'usage et pas seulement de sécurité. |
| 10 | Habitudes (stories, streaks, canaux) | Partiellement | Statuts éphémères oui ; streaks : à éviter (mécanique de dépendance documentée chez les jeunes, contraire à l'esprit « calme »). Canaux publics : hors périmètre E2EE de groupe à grande échelle. |
| 11 | Modèle économique | Oui | Paiement unique/pass sans identité (déjà prévu) ; jamais de pub ; packs de stickers ou thèmes payants sont un modèle LINE compatible. |
| 12 | Culture locale | Oui | Être « l'app française » : langue, ton, hébergement, RGPD. |

### Gaps
- Pas de données publiques fiables sur le temps jusqu'au premier message de chaque app.
- Pas de source primaire lue pour la citation exacte de Koum sur les statuts/push (seulement des résumés secondaires).
- Rien de vérifié sur la philosophie de design d'Allen Zhang (WeChat) ni sur l'effet des mini-programmes.
- Pas d'explication primaire lue des raisons du pic Signal aux Pays-Bas (article TechCrunch inaccessible depuis la session ; contexte politique/souveraineté seulement déduit des titres).
- Pas de chiffres sur KakaoTalk récents (part de marché en Corée ~ quasi-universelle selon la notoriété, non sourcé ici).

## Quels réglages de confidentialité/contrôle offrent WhatsApp, Telegram, Snapchat et Signal, et lesquels sont les plus utilisés/appréciés ?

### Takeaway
Les quatre convergent vers les mêmes contrôles : qui voit ma présence (vu à / en ligne), qui peut me trouver (numéro, pseudo), qui peut m'ajouter/m'appeler, et des messages éphémères ; les grands ajoutent verrouillage de l'app/des conversations et un « mode strict ». Aucun chiffre public d'usage par réglage n'a été trouvé : on ne connaît que les réglages recommandés par les guides et ceux mis en avant par les éditeurs.

### Cited Findings
**WhatsApp**
- Vu à / En ligne : Tout le monde, Mes contacts, Mes contacts sauf…, Personne ; réciprocité : si on cache sa présence, on ne voit pas celle des autres ; « Tout le monde » ne concerne que les gens déjà contactés ou enregistrés — [WhatsApp FAQ](https://whatsapp.com/faq/en/android/23225461) ; [WhatsApp Privacy](https://www.whatsapp.com/privacy)
- Cacher la présence ne masque pas les accusés de lecture (réglage séparé) — [Consumer Reports](https://www.consumerreports.org/electronics/privacy/how-to-use-whatsapp-privacy-settings-a5254545737/)
- Groupes : qui peut m'ajouter (pas d'option « Personne », contournement par « Mes contacts sauf… tous ») — [TechPP, nov. 2026](https://techpp.com/2026/11/03/whatsapp-privacy-setup-guide/)
- Appels : « Silence unknown callers » ; « Strict Account Settings » (depuis janv. 2026) en un geste : bloque pièces jointes d'inconnus, désactive aperçus de liens, coupe appels inconnus (Réglages > Confidentialité > Avancé) — [TechRepublic](https://www.techrepublic.com/article/news-whatsapp-strict-account-settings-lockdown-security-mode/)
- Verrouillage de l'app (Face ID/empreinte) et verrouillage par discussion (« Chat lock ») — [WhatsApp Privacy](https://www.whatsapp.com/privacy)
- Pseudos : réservation ouverte fin juin 2026, déploiement progressif ; 3 à 35 caractères ; la première conversation par pseudo ne révèle pas le numéro ; pas d'annuaire public ni de suggestion ; « clé de pseudo » facultative à connaître en plus du pseudo (format annoncé changé : 4 chiffres puis 6 caractères) — [ghacks](https://www.ghacks.net/2026/07/06/whatsapp-opens-username-reservations-ahead-of-later-2026-launch/) ; [MacRumors](https://www.macrumors.com/2026/07/17/whatsapp-rolling-out-new-username-feature/) ; [BleepingComputer](https://bleepingcomputer.com/news/security/whatsapp-rolls-out-usernames-to-help-users-hide-their-phone-number) ; [Khaleej Times](https://www.khaleejtimes.com/tech/whatsapp-rolls-out-key-username-updates-to-iphone-android-users)

**Telegram**
- Numéro de téléphone : qui le voit et qui peut me trouver par le numéro ; recommandation fréquente : « Personne » + pseudo public — [Online Tech Tips](https://www.online-tech-tips.com/hide-phone-number-last-seen-telegram-privacy-settings/) ; [Privacy International](https://privacyinternational.org/guide-step/3952/telegram-account-settings)
- Vu à & En ligne, avec réciprocité (sauf Premium) ; Messages transférés : qui peut remonter à mon compte ; Kaspersky recommande « Mes contacts » — [Kaspersky](https://www.kaspersky.com/blog/telegram-privacy-security/) ; [Kaspersky réglages stricts](https://privacy.kaspersky.com/articles/telegram-android-tight)
- Conversations « cloud » non E2EE par défaut, seules les « Secret Chats » le sont — [All About Cookies](https://allaboutcookies.org/telegram-vs-whatsapp)

**Signal**
- Pseudos (20 févr. 2024) : contacter sans partager son numéro ; « Qui peut me trouver par mon numéro » → Personne (défaut : Tout le monde) ; « Qui peut voir mon numéro » séparé ; réglages tout-ou-rien ; numéro toujours requis à l'inscription — [Signal blog](https://signal.org/blog/phone-number-privacy-usernames/) ; [Signal Support](https://support.signal.org/hc/en-us/articles/6829998083994-Phone-Number-Privacy-and-Usernames-Deeper-Dive) ; [Freedom of the Press](https://freedom.press/digisec/blog/enable-signal-usernames/)

**Snapchat**
- Snap Map désactivé par défaut ; quand activé : Mode fantôme, Amis, Seulement ces amis, Amis sauf… ; Mode fantôme réglable dans le temps — [Verizon parents guide](https://www.verizon.com/about/parenting/parents-guide-snapchat) ; [ConnectSafely](https://connectsafely.org/snap)
- Alerte de capture d'écran envoyée à l'expéditeur, mais pas si capture par une autre app/appareil ; Snapchat l'avoue dans sa fiche App Store — [Avast](https://www.avast.com/c-is-snapchat-safe-for-kids) ; [App Store](https://apps.apple.com/pk/app/id447188370?l=en-gb)

### Inferences
- Réglages « cœur » que toute messagerie sérieuse offre en 2026 et que Shhgone doit avoir (tous copiables sans numéro) : présence/vu à (avec réciprocité, choix simple Tous/Contacts/Personne), accusés de lecture séparés, qui peut m'écrire/m'ajouter à un groupe/m'appeler, demandes de message d'inconnus filtrées, verrouillage de l'app, minuteur d'effacement par défaut, alerte de capture.
- Shhgone a déjà l'avantage que WhatsApp (2026) et Signal (2024) cherchent à rattraper : **pas de numéro du tout**. Le modèle « pseudo + clé » de WhatsApp valide l'idée d'un identifiant à deux parties (pseudo + code) qui empêche l'énumération ; à reprendre.
- Le « mode strict » d'un geste (WhatsApp 2026) est une bonne idée de simplicité : un seul interrupteur plutôt que dix réglages.
- Alerte de capture : purement déclarative (contournable) — si Shhgone l'ajoute, l'étiqueter honnêtement (« prévient seulement si la capture est faite sur cet appareil »), conformément à la règle « jamais 100 % sécurisé ». Le web ne permet pas de détecter une capture : fonction réservée aux apps natives (à signaler).
- « Discussions cachées » / verrou par discussion : utile surtout quand un tiers accède au téléphone (couple, famille) ; compatible.

### Gaps
- Aucune statistique publique sur la part d'utilisateurs qui activent chaque réglage (vu à, mode fantôme, Personne, etc.). Seules preuves indirectes : guides de sécurité, mises en avant par les éditeurs.
- Fonctions « Hide read time » (Telegram Premium) et détails des « messages éphémères » par défaut de chaque app non vérifiés dans cette recherche.

## Quelles qualités d'interface sont citées de façon répétée comme raison de préférer une app ?

### Takeaway
Trois profils reviennent : la **simplicité fiable** (WhatsApp : ça marche, rien à configurer), le **soin et la fluidité** (Telegram : animations, dossiers, multi-appareils, personnalisation) et le **geste unique évident** (Snapchat : s'ouvre sur l'appareil photo). L'expression et le plaisir (stickers LINE, enveloppes WeChat) créent l'attachement émotionnel et la viralité.

### Cited Findings
- Telegram : « plus moderne, animations plus fluides, plus de personnalisation » ; dossiers de discussions ; brouillons synchronisés ; travail simultané sur plusieurs appareils — [Make Tech Easier](https://maketecheasier.com/why-telegram-better-messaging-app-than-whatsapp) ; [Digital Trends](https://digitaltrends.com/mobile/whatsapp-vs-telegram-which-is-better) ; [Trusted Reviews](https://www.trustedreviews.com/versus/telegram-vs-whatsapp-4294342). Nuance : un comparatif juge les deux apps proches (Material sur Android, natif sur iOS).
- Durov : WhatsApp serait « une imitation bon marché et édulcorée de Telegram » (positionnement, pas preuve) — [TechCrunch (extrait)](https://techcrunch.com/2025/03/19/telegram-founder-pavel-durov-says-app-now-has-1b-users-calls-whatsapp-a-cheap-watered-down-imitation)
- Snapchat : s'ouvre sur l'appareil photo, interface qui ne donne presque aucun indice → découverte entre pairs — [Success.com](https://www.success.com/the-history-of-snapchat-how-disappearing-photos-changed-the-game)
- LINE : personnages et stickers « mignons » au cœur de l'identité — [Irish Times](https://www.irishtimes.com/business/technology/cute-icons-wicked-witches-how-line-reached-15bn-1.1707240) ; critique : les messageries occidentales ont mal compris les stickers (expression émotionnelle, pas décoration) — [Medium, Ilwon Yoon](https://medium.com/@_ilwonyoon/how-messengers-got-chat-stickers-wrong-96e8e453a47f)
- Discord : permissions et salons créés en quelques minutes, structure (serveur > salons texte/vocal) — [Wikipedia](https://www.wikipedia.org/wiki/Discord)
- iMessage : intégration totale au système (aucune app à installer) → bulle bleue comme marqueur social — [Loop Insight](https://www.loopinsight.com/2022/01/10/why-apples-imessage-is-winning-teens-dread-the-green-text-bubble/)

### Inferences
- Pour Shhgone (règles d'interface du projet : calme, peu d'étapes, rien qui bouge) : prendre de Telegram la fluidité, les dossiers et la personnalisation légère (thèmes) ; de WhatsApp la sobriété ; de Snapchat le **geste principal en premier écran** (ouvrir = pouvoir écrire tout de suite) ; de LINE des stickers maison expressifs (hébergés localement).
- Ne pas copier : marqueur social discriminant (bulle verte), mécaniques compulsives (streaks), surcharge de « super-app » (WeChat).
- À signaler : « multi-appareils fluide à la Telegram » repose sur un stockage serveur des messages en clair côté Telegram ; un équivalent E2EE+éphémère n'aura jamais l'historique complet sur un nouvel appareil — à dire clairement aux utilisateurs plutôt qu'à masquer.

### Gaps
- Pas d'étude académique quantitative trouvée reliant une qualité d'interface précise (animations, thèmes) au choix d'une messagerie ; preuves = comparatifs de presse et avis.
- Avis Reddit/YouTube non collectés dans cette passe (limite d'appels).
