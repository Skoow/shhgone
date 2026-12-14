# Causes transverses de l'échec des messageries « vie privée » et tactiques qui ont marché (état au 14 décembre 2026)

Note de méthode : recherche faite par moteur de recherche (résumés de pages) ; deux pages n'ont pas pu être ouvertes (chat-control.eu, en.wikipedia.org : hôtes bloqués par le réseau de la session). Les chiffres d'installation viennent de cabinets tiers (Apptopia, Sensor Tower), pas d'études validées par des pairs. Ce qui n'a pas de source est rangé dans « Lacunes ».

## Question 1 — Que disent les études (sécurité utilisable, enquêtes d'adoption) sur le choix et le changement de messagerie ?

### À retenir
Les gens choisissent une messagerie parce que leurs proches y sont, pas pour la sécurité ; les coûts psychologiques du changement et l'effet de réseau freinent l'adoption, et les utilisateurs comprennent mal ce que « chiffré de bout en bout » protège (certains croient le SMS plus sûr).

### Constats sourcés
- De Luca et al. (enquête auprès de 1 510 personnes + 31 entretiens) : la vie privée et la sécurité jouent un rôle mineur dans le choix d'une messagerie ; les coûts de changement psychologiques et émotionnels ont l'effet le plus fort ; l'influence des pairs (« où sont mes amis ») est le principal moteur du changement — [IEEE S&P 2017 / SOUPS 2016, De Luca et al.](https://www.ieee-security.org/TC/SP2017/papers/84.pdf) ; [SOUPS 2016](https://www.usenix.org/conference/soups2016/technical-sessions/presentation/deluca) ; [version Google Research](https://research.google.com/pubs/archive/45658.pdf)
- Les utilisateurs indifférents à la sécurité adoptent une messagerie chiffrée surtout parce que leurs interlocuteurs habituels l'utilisent ; l'effet de réseau freine nettement l'adoption des messageries axées sécurité ; éviter les frais de SMS internationaux est un motif d'adoption cité — [Akgul et al., UMD, « Secrecy, flagging and paranoia revisited »](https://www.cs.umd.edu/~akgul/papers/paranoia.pdf) ; [résumé HCIL « Is it paranoid to use encrypted messaging? »](https://medium.com/hcil-at-umd/is-it-paranoid-to-use-encrypted-messaging-c19615f9bb76) ; [UMD, papier E2EE](https://www.cs.umd.edu/~akgul/papers/e2ee.pdf)
- Effet « paranoïa » : utiliser une messagerie chiffrée peut être perçu comme suspect (« qu'as-tu à cacher ? »), ce qui freine l'adoption hors cercle militant — [UMD, page du papier](https://cs.umd.edu/content/secrecy-flagging-and-paranoia-revisited-user-attitudes-toward-encrypted-messaging-apps)
- Stransky et al. (SOUPS 2021, 5 études, 683 participants) : visualiser le chiffrement a un impact limité sur la perception ; beaucoup croient à tort le SMS ou le courriel plus sûrs que les messageries E2EE ; le mot « chiffré » ou « chiffrement militaire » augmente la sécurité perçue davantage que le terme exact « de bout en bout » — [SOUPS 2021, Stransky et al.](https://usenix.org/system/files/soups2021-stransky.pdf)
- Après l'arrivée du chiffrement de bout en bout dans WhatsApp, les modèles mentaux des utilisateurs ont peu changé ; défiance envers le rachat par Facebook ; une minorité utilise Threema, Signal ou Telegram — [EuroS&P 2019, « In Encryption we don't Trust »](https://net.cs.uni-bonn.de/fileadmin/ag/smith/publications/2019_EuroS_P_In_Encryption_we_don_t_Trust__The_Effect_of_End_To_End_Encryption_to_the_Masses_on_User_Perception.pdf)
- Ceux qui choisissent un courriel sécurisé (Proton, Tutanota) forment un public atypique, motivé, étudié à part — [SOUPS 2023, Usman et al.](https://usenix.org/system/files/soups2023-usman.pdf)
- Exemple de choc : après le changement de conditions de WhatsApp (4 janvier 2021), Signal passe à ≈ 810 000 installations/jour le 10 janvier (×18) et > 7,5 millions entre le 6 et le 10 janvier ; mais WhatsApp ne perd pas d'utilisateurs actifs, car beaucoup gardent WhatsApp pour joindre famille et amis (Apptopia) ; installations de WhatsApp −43 % sur un an de janvier à avril 2021, toujours en tête (172,3 M) — [CNBC](https://www.cnbc.com/amp/2021/01/12/signal-telegram-downloads-surge-after-update-to-whatsapp-data-policy.html) ; [The Next Web](https://thenextweb.com/news/whatsapp-telegram-signal-growth-analysis) ; [TechCrunch, Brian Acton](https://techcrunch.com/2021/01/12/signal-brian-acton-talks-about-exploding-growth-monetization-and-whatsapp-data-sharing-outrage/)

### Déductions
- Le « personne que je connais ne l'utilise » est la cause n° 1 et elle est documentée ; un argument sécurité seul ne fait pas changer, il faut un usage où l'outil sert même si l'autre ne l'a pas encore (lien ouvert dans le navigateur, sans compte ni installation : exactement le cas de Shhdrop).
- Les pics dus à un scandale chez un concurrent créent des installations, pas un réseau : c'est le multi-usage (on garde WhatsApp « en plus ») qui gagne.
- Le vocabulaire compte : « chiffré de bout en bout » parle moins que des formulations concrètes (« même nous ne pouvons pas lire »).

### Lacunes
- Pas trouvé d'étude académique de rétention à 6–12 mois des nouveaux utilisateurs de Signal après janvier 2021.
- Pas trouvé d'enquête 2025–2026 sur le choix de messagerie en France.

## Question 2 — Quelles tactiques de croissance ont marché (messageries vie privée ou messageries en général), preuves à l'appui ?

### À retenir
Les messageries qui ont percé ont résolu un problème concret et immédiat (SMS international cher pour WhatsApp, diffusion de masse par canaux pour Telegram), se sont propagées par l'invitation d'un proche et ont misé sur la fiabilité (notifications) plutôt que sur le marketing.

### Constats sourcés
- WhatsApp : né en 2009 comme appli de « statut » ; devenu une messagerie quand Apple a ouvert les notifications push ; principal moteur de croissance : alternative quasi gratuite au SMS/MMS, recommandée surtout aux proches à l'étranger, sans publicité — [Engadget](https://www.engadget.com/how-whatsapp-became-the-worlds-default-communication-app-144520113.html) ; [GrowthHackers](https://growthhackers.com/companies/whatsapp/) ; [Alexander Jarvis, « doing things that don't scale »](https://www.alexanderjarvis.com/whatsapp-doing-things-that-dont-scale) ; [Sequoia, « Four numbers »](https://sequoiacap.com/article/four-numbers-that-explain) (sources secondaires, chiffres déclarés par l'entreprise)
- Telegram : > 1 milliard d'utilisateurs actifs annoncés en mars 2025 (950 M en 2024) — [TechCrunch, mars 2025](https://techcrunch.com/2025/03/19/telegram-founder-pavel-durov-says-app-now-has-1b-users-calls-whatsapp-a-cheap-watered-down-imitation) ; partage de revenus avec les créateurs de canaux et offre professionnelle — [TechCrunch, déc. 2024](https://techcrunch.com/2024/12/23/pavel-durov-says-telegram-is-now-profitable)
- Signal : croissance par vagues liées à des événements extérieurs (changement de conditions WhatsApp, appel public d'Elon Musk à 41,5 M d'abonnés « Use Signal ») — [CNBC](https://www.cnbc.com/amp/2021/01/12/signal-telegram-downloads-surge-after-update-to-whatsapp-data-policy.html)
- La découverte par carnet d'adresses est la raison officielle de Signal pour garder le numéro de téléphone (« voir quels amis on peut joindre ») — [Signal, nom d'utilisateur](https://signal.org/blog/phone-number-privacy-usernames/) ; [Signal Support, approfondissement](https://support.signal.org/hc/en-us/articles/6829998083994-Phone-Number-Privacy-and-Usernames-Deeper-Dive)

### Déductions
- Tactiques transposables à un service sans compte : (1) chaque partage est une invitation (le destinataire voit le produit marcher sans rien installer) ; (2) un cas d'usage « douloureux » ailleurs (envoyer un mot de passe, une pièce d'identité, un fichier sensible) plutôt que « une messagerie de plus » ; (3) groupes : un salon rejoint par lien recrute plusieurs personnes à la fois.
- Remplacer la découverte par carnet d'adresses (impossible sans numéro) par le lien/QR d'invitation : c'est le modèle SimpleX/Session ; perte d'un levier viral connu, compensée par le lien partagé.

### Lacunes
- Pas de source trouvée (dans le budget de recherche) sur les mécaniques d'amis de BeReal/Snapchat, les lancements par campus (Facebook, Houseparty), ni sur la croissance des canaux Telegram chiffrée ; à rechercher séparément.
- Pas de post-mortem public trouvé pour Wire, Threema, Session ou Briar ; seuls des avis de forum (Session : protocole peu revu ; Briar : Android seulement, texte seulement ; Threema : payant) — [TechTarget](https://www.techtarget.com/whatis/feature/The-top-5-most-secure-encrypted-messaging-apps) ; [forum GrapheneOS](https://discuss.grapheneos.org/d/3228-signal-vs-threema-as-a-secure-messaging-app/25) — opinions, pas des audits.

## Question 3 — Fiabilité, multi-appareil, sauvegardes, abus : quelles attentes, quelles solutions ?

### À retenir
Les utilisateurs attendent des notifications instantanées et une sauvegarde de l'historique ; sur iOS, seul APNs (Apple) le permet, sur Android FCM (Google) est le plus fiable ; les alternatives (UnifiedPush, WebSocket) coûtent en batterie ou en fiabilité. Signal a fini par proposer des sauvegardes chiffrées (payantes au-delà d'un palier gratuit).

### Constats sourcés
- Sur iOS, Apple n'autorise aucune alternative à APNs ; une connexion persistante est coupée par iOS. Sur Android, FCM est intégré au système et n'est pas tué ; les fabricants tuent les applis en arrière-plan, ce qui nuit à UnifiedPush ; le repli WebSocket (Molly) consomme davantage de batterie (témoignages contradictoires, forums) — [forum GrapheneOS](https://discuss.grapheneos.org/d/29977-privacy-in-the-messenger?page=2) ; [F-Droid, UnifiedPush](https://f-droid.org/es/2022/12/18/unifiedpush.html) ; [Molly, issue 126](https://www.github.com/mollyim/mollyim-android/issues/126) ; [MollySocket](https://docs.rs/crate/mollysocket/1.5.1)
- Étude 2024 de 21 messageries « sécurisées » : elles laissent fuiter des données personnelles dans le contenu des notifications envoyées via FCM, sans le déclarer — [arXiv 2407.10589](https://arxiv.org/html/2407.10589v1)
- Signal Secure Backups (septembre 2025, Android puis iOS en novembre 2025) : gratuit jusqu'à 100 MiB de texte + 45 jours de médias ; payant 1,99 $/mois pour 100 Go ; chiffré de bout en bout par une clé de récupération de 64 caractères que Signal ne peut pas restaurer — [Signal, blog](https://signal.org/blog/introducing-secure-backups/) ; [TechCrunch](https://techcrunch.com/2025/09/08/signal-introduces-free-and-paid-backup-plans-for-your-chats) ; [AlternativeTo, iOS](https://alternativeto.net/news/2025/11/signal-launches-secure-backups-with-encrypted-message-and-media-history-on-ios)
- Abus sans numéro : Signal garde le numéro obligatoire pour l'inscription en partie pour limiter le spam ; les noms d'utilisateur (2024) permettent de ne pas montrer son numéro, conçus pour ne pas créer de grosses obligations de modération ; le numéro est masqué par défaut — [Signal, blog](https://signal.org/blog/phone-number-privacy-usernames/) ; [The Intercept](https://theintercept.com/2024/03/04/signal-app-username-phone-number-privacy/) ; [Malwarebytes](https://www.malwarebytes.com/it/blog/news/2024/02/signal-to-shield-user-phone-numbers-by-default)

### Déductions
- Pour un service sans compte : ne jamais mettre de contenu dans la charge des notifications (réveil vide, le client va chercher et déchiffre) ; c'est la parade à la fuite FCM.
- Spam sans numéro : la parade sans identité est que personne ne peut écrire à quelqu'un sans un lien/invitation (pas d'annuaire, pas de nom d'utilisateur cherchable) ; plus coûts côté serveur (preuve de travail, limitation de débit, jetons anonymes). Les jetons Privacy Pass déjà prévus par Shhdrop vont dans ce sens.
- Les sauvegardes chiffrées par clé de récupération sont devenues une attente ; la perte de clé = perte définitive doit être dite clairement.

### Lacunes
- Pas de source trouvée sur la gestion du spam par Session ou SimpleX.
- Mesures de batterie sérieuses (et non des témoignages) introuvables.

## Question 4 — Quels modèles économiques font durer une messagerie vie privée sans trahir la confiance ?

### À retenir
Dons (Signal), paiement unique (Threema), freemium sur des coûts réels (stockage), B2B/gouvernement (Element, Wire, Threema Work) et pub+abonnement (Telegram, non chiffré par défaut). Les dons seuls restent fragiles ; facturer un coût réel et visible (stockage) est accepté.

### Constats sourcés
- Signal : ≈ 14 M$/an d'infrastructure + 19 M$/an de personnel (2023), projection ≈ 50 M$/an en 2025 ; financé par dons, après un prêt initial de 50 M$ de Brian Acton ; vise les petits dons (dès 3 $, badge dès 5 $/mois) ; refuse publicité et exploitation des données — [Signal, « Privacy is priceless »](https://signal.org/blog/signal-is-expensive/) ; [TechCrunch](https://techcrunch.com/2023/11/17/signal-costs/amp) ; dépenses de programme ≈ 31 M$ exercice 2024 (Form 990, page difficile à lire) — [ProPublica](https://projects.propublica.org/nonprofits/organizations/824506840) ; [Philanthropy.org](https://philanthropy.org/990/report/824506840/signal-technology-foundation)
- Premier service payant de Signal : sauvegardes (coût de stockage invoqué) — [TechCrunch](https://techcrunch.com/2025/09/08/signal-introduces-free-and-paid-backup-plans-for-your-chats)
- Telegram rentable en 2024 : > 1 Md$ de revenus, > 500 M$ de trésorerie, grâce à la publicité et à Premium (abonnés ×3 à 12 M) — [TechCrunch](https://techcrunch.com/2024/12/23/pavel-durov-says-telegram-is-now-profitable)
- Threema : paiement unique pour les particuliers + abonnements entreprises, cité par des utilisateurs comme modèle « transparent » ; la critique principale est qu'il est payant — [forum GrapheneOS](https://discuss.grapheneos.org/d/3228-signal-vs-threema-as-a-secure-messaging-app/25) (opinion)
- Matrix/Element : Element ne pouvait plus financer seul la fondation Matrix, licenciements ; les utilisateurs commerciaux du code libre ne reversaient pas ; passage en AGPLv3 avec licences commerciales ; en 2025, la fondation devait trouver 100 000 $ fin mars sous peine de couper les ponts ; rapport de novembre 2026 : un prêt d'Element aide la trésorerie — [LWN](https://lwn.net/SubscriberLink/1009932/572571cd50cc094b/) ; [HN, appel de la fondation](https://news.ycombinator.com/item?id=39209607) ; [LibreNews](https://thelibre.news/matrix-and-freedesktop-are-calling-for-help/) ; [TechStackups 2026](https://techstackups.com/articles/matrix-element-2026/) (source secondaire)

### Déductions
- Modèle le plus sûr pour la confiance : payer pour un coût réel et compréhensible (stockage, durée, taille), sans identité, comme le prévoit déjà Shhdrop (paiement unique, empreinte du pass seule).
- Le B2B (gouvernements, entreprises) finance Element/Wire/Threema mais tire le produit vers les besoins des clients (administration, conformité) au détriment du grand public.
- Les jetons/crypto-actifs comme modèle (ex. Session/Oxen) sont mal vus pour la confiance ; pas de source trouvée dans ce budget.

### Lacunes
- Pas de source trouvée sur : vente de Threema (fonds Comitis, 2025), licenciements de Wire, modèle jeton de Session ; à vérifier séparément.

## Question 5 — Risques réglementaires et juridiques (UE, France) et règles des magasins d'applis

### À retenir
En France, fournir un moyen de cryptologie impose une déclaration à l'ANSSI (sanction pénale sinon) ; l'affaire Durov (août 2024) montre que refuser de répondre aux réquisitions est poursuivi pénalement ; le règlement européen CSAR (« Chat Control ») n'était toujours pas adopté début décembre 2026. Les magasins d'applis retirent des messageries sur demande d'États.

### Constats sourcés
- ANSSI : fourniture, importation et exportation d'un moyen de cryptologie soumises (sauf exception) à déclaration ; utilisation libre ; obligation du fournisseur ; formulaire avec catégorie « messagerie » ; attestation délivrée ; démarche en ligne — [cyber.gouv.fr, contrôle](https://cyber.gouv.fr/reglementation/reglementation-identite-confiance-numerique/controles-reglementaires-cryptographie/controle-moyen-de-cryptologie/) ; [démarches](https://cyber.gouv.fr/reglementation/reglementation-identite-confiance-numerique/controles-reglementaires-cryptographie/controle-moyen-de-cryptologie/controle-rglementaire-cryptographie-demarches/) ; [formulaires](https://cyber.gouv.fr/reglementation/reglementation-identite-confiance-numerique/controles-reglementaires-cryptographie/controle-moyen-de-cryptologie/controle-reglementaire-cryptographie-formulaires/) ; [téléprocédure](https://demarche.numerique.gouv.fr/commencer/declaration-relative-a-un-moyen-de-cryptologie) ; texte : [décret 2007-663](https://www.arcep.fr/fileadmin/reprise/textes/decrets/d2007-663.pdf) ; [LCEN](https://www.legifrance.gouv.fr/loda/id/JORFTEXT000000646995). La sanction (2 ans, 30 000 €, art. 35 LCEN pour défaut de déclaration ; l'article exact reste à vérifier sur Légifrance) n'a été vue que dans un résumé.
- Affaire Durov : arrêté au Bourget en août 2024 ; mis en examen notamment pour complicité (diffusion de pédocriminalité, trafic, fraude) et « refus de communiquer, sur demande des autorités, les informations nécessaires aux interceptions autorisées par la loi » ; caution 5 M€, contrôle judiciaire — [communiqué du parquet de Paris](https://www.tribunal-de-paris.justice.fr/sites/default/files/2024-08/2024-08-26%20-%20CP%20TELEGRAM%20.pdf) ; [NPR](https://www.npr.org/2024/08/28/nx-s1-5091295/telegram-ceo-pavel-durov-france-indicted) ; [Axios](https://www.axios.com/2024/08/28/telegram-ceo-pavel-durov-probe)
- Chat Control / CSAR : selon des suivis non officiels, le 7e trilogue du 8 décembre 2026 s'est terminé sans accord (présidence irlandaise, repris par ANSA, TT, MLex) ; les sources se contredisent sur les dates et sur le statut du règlement intérimaire (« Chat Control 1.0 ») — [closednetwork.io, suivi](https://closednetwork.io/eu-chat-control-the-fight-to-scan-every-private-message-live-tracker/) ; [CEA DigiLaw](https://ceadigilaw.org/en/blog/chat-control-returns-eu-csam-regulation-trilogue/) ; [State of Surveillance](https://stateofsurveillance.org/articles/government/eu-chat-control-surveillance-architecture-2026/) ; [TechTimes, 29 sept. 2026](https://www.techtimes.com/articles/328247/20260929/eu-council-pushes-chat-control-mass-scanning-plan-own-lawyers-warned-unlawful-round-six.htm) ; [Fight Chat Control](https://fightchatcontrol.eu/chat-control-overview). À confirmer par le Conseil de l'UE et l'Observatoire législatif du Parlement.
- Magasins d'applis : en avril 2024, Apple retire WhatsApp, Threads, puis Signal et Telegram de l'App Store chinois sur ordre de Pékin — [MacRumors](https://www.macrumors.com/2024/04/19/apple-pulls-whatsapp-telegram-signal-threads-china/) ; [NBC News](https://www.nbcnews.com/tech/tech-news/apple-pulls-whatsapp-threads-china-app-store-beijing-order-rcna148529)

### Déductions
- Un service web sans appli échappe au retrait d'App Store, mais pas au blocage DNS/FAI ; les futures applis natives (prévues) y seront exposées : garder le site comme voie de repli.
- Un fournisseur qui ne détient rien (pas de contenu, pas d'IP, pas d'identité) peut répondre aux réquisitions sans rien livrer d'utile ; le risque pénal de l'affaire Durov naît du refus de répondre, pas de l'impossibilité technique : il faut une procédure écrite de réponse aux réquisitions.
- Le CSAR, s'il impose une « atténuation des risques » ou une vérification d'âge, toucherait d'abord les services de communication interpersonnelle ; à suivre.

### Lacunes
- DSA : pas de source trouvée dans ce budget sur les obligations d'un petit hébergeur/service de messagerie (points de contact, signalements, rapports de transparence) ; à rechercher sur eur-lex et arcom.fr.
- Retrait d'Advanced Data Protection d'Apple au Royaume-Uni (2025) et état 2026 : non confirmé par les recherches.
- Le texte exact du mandat du Conseil (fin 2025) et sa position sur le chiffrement n'ont pas pu être lus (chat-control.eu et Wikipédia bloqués par le réseau de la session).
