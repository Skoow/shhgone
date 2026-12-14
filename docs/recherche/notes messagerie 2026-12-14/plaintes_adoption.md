# Messageries privées : plaintes des utilisateurs, souhaits et freins à l'adoption (Signal en particulier)

> Méthode et limites : recherche faite le 14 décembre 2026, uniquement par moteur de recherche. La lecture des pages complètes a été bloquée par le réseau de la session (arcep.fr, medium.com, discuss.privacyguides.net injoignables), si bien que plusieurs constats viennent des extraits renvoyés par la recherche et non du texte intégral. Reddit n'a pas pu être consulté directement. Les sources datées d'avant 2023 sont signalées **[ancien]**.

## 1. Pourquoi les amis n'utilisent pas Signal (effet de réseau, numéro, UX, fonctions, fiabilité, sauvegardes, notifications, côté ludique)

### Takeaway
Le premier frein est l'effet de réseau : les contacts sont déjà sur WhatsApp ou iMessage, et changer d'app est une décision collective. Viennent ensuite des frictions concrètes : obligation de jongler entre deux apps, migration et sauvegardes longtemps pénibles, numéro de téléphone toujours obligatoire, notifications en retard, médias compressés, peu de personnalisation. Signal reste petit par rapport à WhatsApp (environ 70 à 100 millions d'utilisateurs actifs par mois, contre plusieurs milliards).

### Cited Findings
**Chiffres d'usage**
- Signal aurait 70 à 100 millions d'utilisateurs actifs mensuels (avril 2025, propos de Meredith Whittaker à la NZZ, rapportés par des sites secondaires ; Signal ne publie pas de chiffres vérifiés) — [SQ Magazine](https://sqmagazine.co.uk/signal-statistics/) ; [Backlinko](https://backlinko.com/signal-stats) ; Wikiwand indique environ 70 millions en janvier 2025 — [Wikiwand](https://www.wikiwand.com/en/Signal_(software))
- Fin 2020, Signal comptait environ 20 millions d'utilisateurs actifs mensuels (App Annie) **[ancien]** — [TechCrunch](https://techcrunch.com/2021/01/12/signal-brian-acton-talks-about-exploding-growth-monetization-and-whatsapp-data-sharing-outrage/)
- États-Unis : 32 % des adultes utilisent WhatsApp (enquête Pew de février à juin 2025) — [Pew 2025](https://www.pewresearch.org/internet/2025/11/20/americans-social-media-use-2025/). Pew ne mesure pas Signal. Le chiffre « 14 % des adultes américains utilisent Signal (Pew 2023) » circule sur une page universitaire, mais je ne l'ai pas retrouvé chez Pew : **à ne pas reprendre** — [umb.edu](https://tdev.umb.edu/snippet/signal)

**Effet de réseau**
- « La plupart de mes contacts sont sur WhatsApp et ne se connaissent pas entre eux, ils ne peuvent même pas former un groupe sur Signal » ; difficile de convaincre quelqu'un de changer, puisqu'il retombe sur le même problème — [Android Authority, « Why I prefer Signal but use WhatsApp »](https://www.androidauthority.com/why-i-prefer-signal-but-use-whatsapp-3574081)
- Le même auteur : Signal a de bonnes fonctions, parfois meilleures, mais « WhatsApp a le nombre » — [Android Authority](https://www.androidauthority.com/why-i-prefer-signal-but-use-whatsapp-3574081)
- Même après être passés à Signal, des proches continuent à s'écrire entre eux sur WhatsApp — [Privacy Guides, « I hate that people don't just use Signal »](https://discuss.privacyguides.net/t/i-hate-that-people-dont-just-use-signal/39836)
- Indifférence : « la plupart des gens se moquent de la vie privée », ils gardent ce qui marche — [Privacy Guides](https://discuss.privacyguides.net/t/i-hate-that-people-dont-just-use-signal/39836) ; [Lemmy](https://next.lemm.ee/post/1857212)
- Aux États-Unis, iMessage est l'app par défaut sur iPhone ; « encore un compte », c'est beaucoup demander à des gens sans gestionnaire de mots de passe — [Hacker News](https://news.ycombinator.com/item?id=50181963)

**Jongler entre deux apps, SMS retirés**
- Une proche a abandonné parce qu'elle « n'arrivait pas à passer sans cesse de Messages à Signal » ; d'autres relient le départ de leur famille au rappel insistant du code PIN et au retrait des SMS sur Android (2023) — [Hacker News](https://news.ycombinator.com/item?id=50181963) ; [Lemmy](https://next.lemm.ee/post/1857212)

**Sauvegardes et changement de téléphone**
- « Au changement d'appareil, il faut faire une sauvegarde à la main… alors ma femme et moi sommes repassés sur Telegram » — retour rapporté dans les résultats autour de [Hacker News](https://news.ycombinator.com/item?id=50181963) et [GrapheneOS](https://discuss.grapheneos.org/d/15100-what-is-the-best-messenger-today?page=2)
- Signal a lancé les « Secure Backups » sur Android en septembre 2025, puis sur iOS en novembre 2025 (version 7.86, en bêta) : textes gratuits et 45 derniers jours de médias ; 1,99 $ par mois pour aller plus loin. La sauvegarde doit avoir été activée avant la perte du téléphone — [Signal blog](https://signal.org/blog/introducing-secure-backups/) ; [MacRumors](https://www.macrumors.com/2025/11/25/signal-secure-backups-for-iphone/) ; [ghacks](https://www.ghacks.net/2025/11/25/signal-launches-secure-backups-on-ios/)
- La presse parle d'une fonction « parmi les plus demandées » — [PhoneArena](https://www.phonearena.com/news/this-private-chat-app-is-extending-one-of-its-most-requested-features-to-ios_id176038)
- Sauvegardes locales chiffrées sur iOS et ordinateur avec restauration entre systèmes annoncées en septembre 2026 (v8.30) ; la page d'aide de Signal indique encore que le transfert direct ne marche qu'entre appareils du même système. **Les sources se contredisent** — [Help Net Security](https://www.helpnetsecurity.com/2026/09/30/signal-encrypted-backups-ios-8-30/) ; [Signal support](https://support.signal.org/hc/en-us/articles/10074659364122-Backups-and-Device-Transfers-on-Signal)

**Numéro de téléphone**
- Le numéro reste obligatoire pour s'inscrire, malgré les noms d'utilisateur lancés en février 2024. Signal invoque la découverte des contacts et la lutte contre le spam — [TechCrunch](https://techcrunch.com/2024/02/20/signal-now-lets-you-keep-your-phone-number-private-with-the-launch-of-usernames/) ; [Signal support](https://support.signal.org/hc/en-us/articles/6712070553754)
- The Intercept : c'est « la critique la plus persistante », et la direction admet que les noms d'utilisateur ne sont qu'une solution partielle (le numéro peut toujours être réclamé par la justice ; des militants ont dû donner leur numéro à des inconnus dans des groupes) — [The Intercept, 2024](https://theintercept.com/2024/03/04/signal-app-username-phone-number-privacy/)

**Notifications**
- Notifications Signal en retard (parfois plus d'une heure) ou jamais reçues, surtout sur Android sans services Google (GrapheneOS) — [GrapheneOS](https://discuss.grapheneos.org/d/25079-signal-notifications-sometimes-delayed-or-dont-arrive) ; [Privacy Guides](https://discuss.privacyguides.net/t/signal-push-notifications-come-in-late/30820)
- Sur iOS, de nombreuses plaintes de retards (10 à 40 min) touchent toutes les apps, pas seulement Signal — [Apple Community](https://discussions.apple.com/thread/256191385)

**Médias, personnalisation, fonctions**
- Signal compresse fortement les photos et supprime leurs métadonnées ; impossible de ranger automatiquement les médias reçus dans la galerie (gênant pour les archives photo de famille) — [GrapheneOS](https://discuss.grapheneos.org/d/15100-what-is-the-best-messenger-today?page=2)
- Peu de personnalisation (longtemps seulement thème clair ou sombre, puis fonds d'écran par discussion) — [Android Authority](https://www.androidauthority.com/signal-whatsapp-feature-update-1195294) **[ancien, 2021]**
- Fonctions de WhatsApp absentes en 2021 : sauvegarde dans le cloud, messages favoris, partage de position en direct pour une durée donnée — [Gadgets To Use](https://gadgetstouse.com/blog/2021/01/13/whatsapp-features-missing-in-signal-messenger) ; [Beebom](https://beebom.com/features-missing-from-signal-app) **[ancien]**
- Avis App Store : demandes de sondages rapides et de bots dans les groupes ; avis G2 : pas d'outils pro (étiquettes, envoi programmé) — [App Store](https://apps.apple.com/za/app/id874139669) ; [G2](https://www.g2.com/products/open-whisper-systems-signal/reviews)
- Analyse UX : l'expérience est moins bonne que celle de WhatsApp, et le passage depuis WhatsApp comporte des étapes inutiles — [UX Collective](https://uxdesign.cc/a-week-on-the-signal-app-528efdc33b4) **[ancien]**
- « On a parfois l'impression que Signal déteste ses utilisateurs » (fil HN) — [Hacker News](https://news.ycombinator.com/item?id=50316709)

### Inferences
- Les sauvegardes et la migration, plainte n° 1 historique, ne sont réglées que depuis fin 2025 et 2026. Une app nouvelle doit offrir dès le départ un changement de téléphone sans perte et sans manipulation.
- Le côté pratique compte plus que les arguments de sécurité : une seule app, des notifications fiables, des photos de bonne qualité, des groupes simples.
- L'effet de réseau étant collectif, ce qui aide le plus est ce qui fait venir un groupe entier en une fois (lien de groupe ouvert sans installation ni compte, invitation par lien plutôt que par numéro).

### Gaps
- Aucune enquête quantitative récente sur les raisons de ne pas utiliser Signal : les sources sont des témoignages de forums.
- Reddit (r/signal, r/privacy, r/whatsapp) n'a pas pu être lu directement.
- Pas de chiffre Pew vérifié pour Signal.

## 2. Fonctions les plus demandées et plaintes récurrentes, app par app

### Takeaway
Signal : sauvegardes et migration (en partie réglées en 2025-2026), inscription sans numéro, personnalisation, sondages et confort des groupes, notifications sans Google. Telegram : chiffrement de bout en bout absent par défaut, arnaques et spam. Threema et SimpleX : liste de contacts vide au départ et app payante (Threema), ajout de contacts par lien ou QR uniquement (SimpleX).

### Cited Findings
- **Signal**, noms d'utilisateur : la fonction est arrivée en 2024 après des années de demandes ; ils sont modifiables, et le numéro peut être caché — [AlternativeTo](https://alternativeto.net/news/2024/2/signal-introduces-usernames-removing-the-need-for-phone-number-sharing-for-connections) ; [Signal blog](https://signal.org/blog/phone-number-privacy-usernames/)
- **Signal**, demandes visibles : sauvegardes (« one of its most requested features »), sondages, bots de groupe, statut et indicateurs de présence (absents par choix, pour réduire les métadonnées ; source peu fiable) — [PhoneArena](https://www.phonearena.com/news/this-private-chat-app-is-extending-one-of-its-most-requested-features-to-ios_id176038) ; [App Store](https://apps.apple.com/za/app/id874139669) ; [Archyde](https://www.archyde.com/how-to-improve-app-status-features-user-feedback-suggestions/)
- **Telegram** : discussions chiffrées seulement entre le client et le serveur par défaut. Le chiffrement de bout en bout passe par les « discussions secrètes », à activer à la main, en tête-à-tête seulement et jamais en groupe — [IEEE Spectrum](https://spectrum.ieee.org/telegram-security) ; [Kaspersky, 2024](https://www.kaspersky.co.za/blog/telegram-privacy-security-backup-aug2024/33689/)
- **Telegram** : les risques concrets viennent surtout des arnaques (crypto, hameçonnage, faux bots, vol de compte) ; après l'arrestation de Pavel Durov (Paris, août 2024), Telegram permet de signaler des discussions privées et accepte de transmettre des données aux autorités dans certains cas — [SlashGear](https://www.slashgear.com/1659348/is-telegram-still-safe-are-messages-private) ; [Moonlock](https://moonlock.com/telegram-privacy-ceo-arrest)
- Aucune donnée fiable sur un exode d'utilisateurs de Telegram après l'arrestation — résultats de recherche ; [Decrypt](https://decrypt.co/247147/telegram-privacy-encryption-security-signal)
- **Threema** : identifiant aléatoire, numéro facultatif ; jugé « fluide et fiable », mais payant, et un utilisateur se retrouve avec zéro contact après l'installation — [GrapheneOS](https://discuss.grapheneos.org/d/3228-signal-vs-threema-as-a-secure-messaging-app/16) ; [comparatif](https://www.itechguides.com/compare/simplex-chat-vs-threema/)
- **SimpleX** : aucun identifiant, pas même aléatoire ; on se connecte par lien à usage unique ou par QR code ; « marche très bien, pas de numéro, mais c'est une niche » — [App Store SimpleX](https://apps.apple.com/us/app/simplex-chat/id1605771084) ; [GrapheneOS](https://discuss.grapheneos.org/d/8356-better-than-signal/63)
- **WhatsApp** : (voir la section 3) méfiance envers Meta et le partage de données, et ajout de publicités et d'IA ; Signal se distingue en refusant pub et IA — [Mezha](https://mezha.ua/en/news/signal-wont-add-ai-and-ads-like-whatsapp-302743/amp/)
- Tableau comparatif détaillé des messageries (identifiants, chiffrement, métadonnées) — [eylenburg im_comparison](https://eylenburg.github.io/im_comparison.htm)

### Inferences
- Il y a une tension : sans numéro, pas de découverte des contacts et la liste est vide au départ (Threema, SimpleX) ; avec numéro, la vie privée est critiquée (Signal). Un lien d'invitation partageable, qui ouvre la conversation tout de suite, peut remplacer en partie la découverte des contacts.
- Telegram attire par le confort (cloud, multi-appareil, grands groupes) malgré l'absence de chiffrement par défaut : le confort pèse plus lourd que la sécurité pour le grand public.

### Gaps
- La catégorie des demandes du forum community.signalusers.org n'a pas pu être consultée (pas de classement des votes).
- Pas de plaintes Reddit directes pour r/Threema ni r/SimpleXChat.

## 3. Migrations de masse passées (WhatsApp, janvier 2021) et retours en arrière

### Takeaway
En janvier 2021, la nouvelle politique de WhatsApp a provoqué des millions d'inscriptions sur Signal et Telegram. Mais l'étude CHI 2022 montre que la plupart de ceux qui voulaient partir ne l'ont pas fait : ils étaient « pris dans le réseau ».

### Cited Findings
- Signal a gagné 7,5 millions d'utilisateurs et Telegram 25 millions pendant les trois premières semaines de janvier 2021 (chiffres de la commission des affaires intérieures du Parlement britannique) **[ancien]** — [BGR](https://bgr.com/tech/whatsapp-privacy-policy-changes-vs-signal-telegram/) ; [The Guardian via PressReader](https://www.pressreader.com/usa/the-guardian-usa/20210125/281621012999025)
- WhatsApp a reporté l'échéance au 15 mai 2021, précisé que les changements ne concernaient que les échanges avec les entreprises, puis laissé l'app utilisable sans accepter — [Al Jazeera](https://www.aljazeera.com/news/2021/1/13/5-things-you-need-to-know-about-outcry-over-whatsapp-privacy) **[ancien]**
- Étude « Caught in the Network » (Griggio, Nouwens, Klokmose, CHI 2022), 1 525 utilisateurs de WhatsApp (Espagne, Mexique, Afrique du Sud, Royaume-Uni), en février puis mai 2021 : 26 % voulaient quitter WhatsApp ; parmi ceux qui voulaient déplacer au moins une partie de leurs échanges, **74 % n'y sont pas arrivés** ; en mai, 27 % utilisaient plus d'autres apps, mais seulement 16 % utilisaient moins WhatsApp — [ACM DL](https://dl.acm.org/doi/fullHtml/10.1145/3491102.3502032) ; [version auteur](https://carlagriggio.com/files/Caught_in_the_Network_authorversion.pdf) **[2022, référence]**
- Causes : quitter une app n'est pas une décision individuelle (effet de réseau) ; différences de fonctions ; perte de contrôle sur la répartition des contacts entre apps ; « installer une app est facile, la quitter ne l'est pas ». Environ 0,5 % des participants ont désinstallé WhatsApp (chiffre du billet de blog, rapport à l'échantillon pas clair) — [Billet de Carla Griggio](https://medium.com/@carlagriggio/the-great-messaging-app-migration-that-didnt-really-happen-56af637bc5d8)
- Témoignages de familles revenues sur WhatsApp ou passées sur Telegram après Signal (changement de téléphone pénible, va-et-vient entre apps, rappels du code PIN) — [Hacker News](https://news.ycombinator.com/item?id=50181963) ; [GrapheneOS](https://discuss.grapheneos.org/d/15100-what-is-the-best-messenger-today?page=2) ; [brandur.org « The great Signal migration »](https://brandur.org/fragments/signal-migration)

### Inferences
- Les vagues d'inscriptions provoquées par un scandale donnent des installations, pas de l'usage : sans les contacts, l'app reste inutilisée. Une nouvelle messagerie gagne à se faire adopter en complément (pour un usage précis : un partage sensible, un groupe ponctuel) avant de prétendre remplacer WhatsApp.

### Gaps
- Aucune mesure fiable de la rétention de Signal ou de Telegram après 2021.

## 4. Ce qui rend une messagerie « sympa » (jeunes, familles, groupes) et les frictions à l'arrivée

### Takeaway
Chez les jeunes, Snapchat retient par des mécaniques sociales et ludiques (streaks, récompenses, signes visibles d'amitié), au prix d'une pression réelle. À l'arrivée, ce qui gêne, ce sont les demandes d'autorisation hors contexte (contacts, réseau local), la saisie du numéro, le code PIN et une liste de contacts vide.

### Cited Findings
- Snapchat est utilisé par 60 % des adolescents américains, devant Instagram (59 %) (Pew 2023) — [SheKnows](https://www.sheknows.com/parenting/articles/3086263/snapchat-appeal-among-teens-ephemeral-messaging-communication/)
- Les streaks servent de mesure d'amitié et de popularité, de prétexte facile pour écrire (« pas besoin de trouver un sujet »), avec des récompenses de type jeu vidéo (emoji « 100 ») ; perdre un streak est vécu comme grave, et certains confient leur compte à un ami pour le garder — [McAfee](https://www.mcafee.com/blogs/family-safety/snapstreaks-why-kids-keep-them-going-and-what-parents-need-to-know/) ; [Mic](https://mic.com/articles/173998/17-teens-take-us-inside-the-world-of-snapchat-streaks-where-friendships-live-or-die) **[ancien, 2017]** ; [AOL](https://www.aol.com/articles/snapchat-streaks-ruining-kids-social-120000391.html)
- Stress lié aux streaks chez les jeunes filles — [HuffPost](https://www.huffpost.com/entry/how-grown-ups-can-help-girls-stressed-out-by-snapstreaks_b_5910a343e4b046ea176aedb3) **[ancien]** ; [Psychology Today](https://psychologytoday.com/blog/lets-talk-tween/201703/caution-your-tween-may-be-stressing-over-snap-streaks) **[ancien]**
- Le caractère éphémère est au cœur de l'attrait de Snapchat — [SheKnows](https://www.sheknows.com/parenting/articles/3086263/snapchat-appeal-among-teens-ephemeral-messaging-communication/)
- Familles : la qualité des photos et la galerie partagée comptent (plainte sur la compression de Signal) — [GrapheneOS](https://discuss.grapheneos.org/d/15100-what-is-the-best-messenger-today?page=2)
- Arrivée sur Signal : deux demandes d'accès sensibles hors contexte (contacts, réseau local, cette dernière juste après la création du compte, sans explication) ; recommandation : retirer de l'arrivée tout ce qui ne mène pas à la première conversation — [Built for Mars](https://builtformars.com/case-studies/creating-a-signal-account)
- Le carnet d'adresses est envoyé pour être comparé puis effacé aussitôt ; l'accès peut être refusé ; l'accès au réseau local sert au transfert depuis l'ancien téléphone — [EFF SSD](https://ssd.eff.org/module/how-to-use-signal)
- Invitation des contacts par SMS ou e-mail depuis les réglages, avec un parcours différent selon le système — [Signal support](https://support.signal.org/hc/articles/360007060592)

### Inferences
- Pour une app axée sur la vie privée, les streaks et compteurs publics vont contre la sobriété voulue (pression sociale, métadonnées). Des éléments ludiques sans compteur (réactions, autocollants, messages éphémères soignés, fonds d'écran) donnent du plaisir sans pression.
- Ce qui fonctionne le mieux pour arriver : un lien que l'on ouvre directement, sans compte, puis une première conversation en moins d'une minute.

### Gaps
- Pas d'étude récente (2023-2026) sur Bitmoji, les autocollants ou la personnalisation comme moteurs d'adoption.
- Pas de données propres aux familles ou aux grands groupes.

## 5. France et Europe : chiffres d'usage, Olvid, Tchap

### Takeaway
En France, WhatsApp domine (environ 87 % des utilisateurs de messagerie selon l'édition 2026 du Baromètre du numérique) ; Signal et Telegram tournent autour de 15 à 21 %, mais les sites qui reprennent le Baromètre ne donnent pas les mêmes chiffres. L'État a imposé Olvid aux ministres (fin 2023) puis Tchap à tous les agents (septembre 2025).

### Cited Findings
- Baromètre du numérique, édition 2026 (CRÉDOC pour l'Arcep, enquête du 5 au 21 juin 2025, 4 145 personnes) : environ 64 % des Français utilisent une messagerie instantanée chaque jour ; WhatsApp, Messenger et Instagram sont utilisés par au moins 50 % des utilisateurs de messageries ; WhatsApp atteint 87 % — [Arcep](https://www.arcep.fr/cartes-et-donnees/nos-publications-chiffrees/barometre-du-numerique/le-barometre-du-numerique-edition-2026.html) ; [Blog du Modérateur](https://www.blogdumoderateur.com/messagerie-instantanee-canal-encore-sous-exploite-marques-france/) (PDF de l'Arcep non lu, site bloqué)
- Selon des reprises du Baromètre : Snapchat 39 %, Telegram 18 %, Signal 15 % (édition 2026) — [Osmova](https://osmova.com/messageries-france/) ; contredit par un autre site : Snapchat 47 %, Telegram et Signal 21 % chacun — [france-statistiques.fr](https://france-statistiques.fr/messagerie-instantanee-france-2025/). Autre reprise : Telegram 36 % d'usage et 5 % chaque jour, Signal 21 % et 4 % chaque jour ; 24 % trouvent le fait d'avoir plusieurs messageries contraignant, et jusqu'à 37 % chez les utilisateurs quotidiens de Signal — [eco-conscient.com](https://www.eco-conscient.com/art-90357-messageries-instantanees-en-france-une-pratique-numerique-arrivee-a-maturite.html). **Chiffres secondaires, à vérifier dans le PDF de l'Arcep.**
- 11-14 ans : Snapchat est la plateforme la plus utilisée (52 %, Médiamétrie 2025, selon une reprise) — [statistiques.com](https://www.statistiques.com/internet/adolescents-et-internet)
- INSEE : en 2025, 92,8 % des 16-24 ans utilisent internet pour communiquer par messagerie — [INSEE](https://www.insee.fr/fr/statistiques/2411023)
- Circulaire de la Première ministre du 22 novembre 2023 : ministres et cabinets doivent remplacer WhatsApp, Telegram et Signal par Olvid avant le 8 décembre 2023 (Olvid a une certification de premier niveau de l'ANSSI) — [Public Sénat](https://www.publicsenat.fr/actualites/societe/elisabeth-borne-demande-aux-ministres-de-supprimer-whatsapp-signal-et-telegram-de-leurs-telephones-et-dutiliser-olvid) ; [Siècle Digital](https://siecledigital.fr/2023/11/30/pour-converser-les-ministeres-devront-utiliser-lapplication-de-messagerie-instantanee-olvid/) ; [Euronews](https://www.euronews.com/next/2023/11/30/frances-government-ministers-to-ditch-using-whatsapp-for-french-app-olvid-over-security-fe)
- Circulaire du 25 juillet 2025 : Tchap devient la messagerie unique des agents publics à partir du 1er septembre 2025 ; le PDG d'Olvid dit que cela ne change rien à sa feuille de route — [circulaire (CFDT)](https://www.cfdt-ufetam.org/wp-content/uploads/2025/08/circ_pm_25-07-25_com_electroniques_messagerie_sphere_publique.pdf) ; [Journal du Geek](https://www.journaldugeek.com/2025/08/04/exit-whatsapp-et-telegram-voici-la-nouvelle-messagerie-imposee-par-letat/) ; [Next](https://next.ink/194164/la-messagerie-tchap-consacree-par-le-premier-ministre-pour-la-fonction-publique/)
- Tchap : environ 300 000 à plus de 430 000 agents selon les sources (dates imprécises) — [Presse-citron](https://www.presse-citron.net/les-ministres-abandonnent-whatsapp-les-2-apps-francaises-quils-vont-utiliser/) ; [Acteurs publics](https://acteurspublics.fr/articles/les-agents-desormais-sommes-de-se-tourner-vers-la-messagerie-detat-tchap/)
- Des ministres étrangers utilisent tous WhatsApp ou Telegram, ce qui complique l'usage d'Olvid seul — [Next](https://next.ink/121701/olvid-gouvernemental-les-ministres-etrangers-utilisent-tous-whatsapp-ou-telegram/)

### Inferences
- En France, une app privée s'ajoute à WhatsApp sans le remplacer ; la lassitude de multiplier les messageries (24 %, à vérifier) plaide pour un usage ciblé et sans compte.
- L'adoption d'Olvid et de Tchap s'est faite par obligation (circulaires), pas par effet de réseau : ce n'est pas un modèle pour le grand public.

### Gaps
- Aucun chiffre public d'utilisateurs d'Olvid (ni grand public, ni au gouvernement).
- Pas de chiffres DataReportal ou Statista vérifiés pour l'Europe ; ventilation par âge (15-24 ans) du Baromètre non lue.
