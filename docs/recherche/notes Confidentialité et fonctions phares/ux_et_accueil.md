# UX d'une messagerie fluide (partie A) et page d'accueil crédible pour une messagerie privée (partie B)

Limite de la recherche : la session n'a pu ouvrir que très peu de pages (signal.org, threema.com, simplex.chat, olvid.io, nngroup.com, m3.material.io, securemessagingapps.com et legifrance.gouv.fr, ce dernier en 403, étaient inaccessibles en lecture directe). Les constats viennent donc surtout de résultats de recherche (extraits résumés), pas de lectures complètes. Tout ce qui n'a pas de source est en « Lacunes ». Les recommandations pour Shhgone sont des inférences, signalées comme telles.

## A1. Ajout de contacts, demandes, noms d'utilisateur, QR et liens, premier message

### Takeaway
Signal sert de référence pour une messagerie sans numéro de téléphone visible : nom d'utilisateur, code QR et lien partageables, lien réinitialisable sans prévenir les contacts. Aucune étude d'usabilité 2024-2026 sur ces flux n'a été trouvée ; les modèles « accepter / refuser / bloquer instantané, annuler, balayage » restent à fonder sur des sources que la session n'a pas pu atteindre.

### Cited Findings
- Signal (février 2024) : le nom d'utilisateur permet de démarrer une conversation sans révéler son numéro ; le code QR ou le lien se trouve dans Profil > Code QR ou lien — [Blog Signal](https://signal.org/blog/phone-number-privacy-usernames/.) ; couvert par [TechCrunch](https://techcrunch.com/2024/02/20/signal-now-lets-you-keep-your-phone-number-private-with-the-launch-of-usernames/amp) et [9to5Mac](https://9to5mac.com/2024/02/21/signal-usernames/).
- Signal propose trois façons de partager : le nom d'utilisateur, le code QR, ou une URL unique ; l'URL ne contient pas le texte du nom d'utilisateur — [Support Signal](https://support.signal.org/hc/en-us/articles/6829998083994).
- Le code QR et le lien se réinitialisent sans changer le nom d'utilisateur, et les contacts ne sont pas prévenus — [Support Signal](https://support.signal.org/hc/en-us/articles/6712070553754).
- Réserve d'un guide tiers : quiconque obtient le lien peut potentiellement envoyer une demande de message, donc le lien convient comme invitation volontaire — [Positive Is Everything](https://www.positioniseverything.net/a-guide-to-creating-and-using-a-username-on-signal/) (source de faible autorité).
- Envoi optimiste : le message s'affiche tout de suite avec un état « en cours », passe à « envoyé » à la confirmation ; un échec reste visible avec une option de nouvelle tentative ou d'annulation — [XMTP, envoi optimiste](https://docs.xmtp.org/perf-ux/optimistic-sending) ; [Stream, opérations sur les messages](https://getstream.io/chat/docs/sdk/react/state/writing-messages/message-operations/).
- Une clé d'idempotence évite les doublons quand une nouvelle tentative a pu atteindre le serveur avant la coupure ; nouvelle tentative limitée aux erreurs 5xx dans la discussion citée — [Pleroma-FE, merge request 1228](https://git.pleroma.social/pleroma/pleroma-fe/-/merge_requests/1228) (discussion de projet, pas une norme).

### Inferences
- Pour Shhgone (sans numéro, avec nom d'utilisateur) : copier le trio nom / QR / lien de Signal, avec un lien révocable en un geste et sans notification aux contacts, est la base la moins risquée. Une demande d'ajout devrait s'afficher immédiatement des deux côtés (état local d'abord, serveur ensuite), et « refuser » ou « bloquer » devrait être annulable pendant quelques secondes plutôt que précédé d'une confirmation.
- Une file d'envoi locale avec clé d'idempotence par message est compatible avec le chiffrement de bout en bout (le serveur ne voit que du chiffré) et doit être pensée dans le moteur Rust commun pour les futures apps.

### Gaps
- Aucune source trouvée sur les suggestions de noms d'utilisateur pendant la frappe (risque d'énumération : à examiner avec la sécurité avant d'en proposer).
- Aucune source trouvée sur l'expérience du premier message (état vide, message d'accueil) ni sur le balayage et l'annulation dans la liste des demandes.
- Le dépôt de recherche d'Apple HIG, Material 3 et NN/g n'a pas pu être lu sur place (hôtes bloqués).

## A2. Messages vocaux, états d'envoi, mouvement, performance perçue, hors ligne, accessibilité

### Takeaway
Le consensus documenté : maintenir pour enregistrer, glisser vers le haut pour verrouiller, vers la gauche pour annuler, forme d'onde, vitesse 1x / 1,5x / 2x, écoute avant envoi. Côté mouvement, Apple demande des animations brèves, utiles, avec une alternative à « Réduire les animations » ; Material 3 définit des durées et courbes en jetons (valeurs exactes non vérifiées).

### Cited Findings
- Enregistrement : maintenir le micro affiche la durée et un indice d'annulation ; glisser à gauche annule, glisser vers le haut verrouille pour relâcher le doigt et voir une forme d'onde avec supprimer / arrêter / envoyer ; une pression d'au moins 500 ms démarre l'enregistrement — [Stream, enregistrements vocaux](https://getstream.io/chat/docs/sdk/react-native/features/rich-content/voice-recordings-and-audio-playback/).
- Une bibliothèque Compose expose des seuils de glissement (verrouillage, annulation) et une durée minimale pour distinguer toucher et maintien — [bibliothèque voice-message](https://klibs.io/project/NadeemIqbal/voice-message).
- WhatsApp a remplacé la barre de progression par une forme d'onde, propose 1,5x et 2x, permet d'écouter un brouillon avant envoi et mémorise la position de lecture — [Meta, nouveautés vocales WhatsApp](https://about.fb.com/news/2022/03/new-voice-message-features-on-whatsapp/) ; [blog WhatsApp](https://blog.whatsapp.com/making-voice-messages-better?lang=vi) ; [Tech Advisor](https://www.techadvisor.com/article/743848/new-whatsapp-feature-allows-you-to-play-voice-messages-faster.html) (le cycle 1x > 1,5x > 2x par appui vient de cet article).
- Google Messages a ajouté un panneau d'enregistrement persistant tout en gardant le maintien-pour-enregistrer comme raccourci — [9to5Google](https://9to5google.com/2023/10/27/google-voice-messages-redesign/).
- Apple HIG, mouvement (reformulé par l'outil de lecture, non cité mot pour mot) : mouvement utile, bref, avec alternative en « Réduire les animations » — [Apple HIG, Motion](https://developer.apple.com/design/human-interface-guidelines/motion).
- Material 3 : jetons de durée de 50 ms (Short1) à 1000 ms (ExtraLong4) ; courbes « emphasized » pour les éléments qui bougent à l'écran, « emphasized decelerate » pour ceux qui entrent ; ressorts « spatial » (position, taille) et « effects » (opacité, couleur) en variantes rapide / par défaut / lente — décrits par des paquets tiers, pas par la page officielle ([Flutter, MaterialSpringMotion](https://pub.dev/documentation/flutter_floating_bottom_bar/latest/flutter_floating_bottom_bar/MaterialSpringMotion-class.html), [motion template Flutter](https://flutter.googlesource.com/mirrors/flutter/+/HEAD/dev/tools/gen_defaults/lib/motion_template.dart)) ; l'une des sources note que les valeurs de ressort ne sont pas standardisées d'une implémentation à l'autre.
- Accessibilité : WCAG 2.2 AA demande des cibles d'au moins 24 x 24 px CSS ; les nouveaux messages doivent être annoncés par une région vivante (role="log", aria-live="polite") ; la prise en charge des transcriptions est classée « partielle » dans la VPAT de Google Chat web — [guide Qualibooth](https://www.qualibooth.com/resources/chatbot-accessibility/) ; [VPAT Google Chat web](https://services.google.com/fh/files/misc/chat_web_vpat.pdf) (secondaires ; la norme W3C n'a pas été lue).

### Inferences
- Pour le site Shhgone : en dessous de 100 ms le retour doit sembler immédiat (état « envoi » posé localement sans attendre le réseau) ; durées d'interface de l'ordre de 150 à 300 ms, courbes de décélération à l'entrée, accélération à la sortie, et zéro mouvement obligatoire si « Réduire les animations » est actif. Les chiffres 150 à 300 ms sont une pratique courante cohérente avec les jetons M3 ci-dessus, pas une valeur citée d'une source lue.
- Les messages vocaux de Shhgone devraient suivre le modèle maintien + verrouillage + onde + 1x/1,5x/2x + écoute du brouillon, et la transcription, si elle existe, doit se faire sur l'appareil (aucun envoi audio à un service tiers, règle du projet).
- Cohérent avec la règle du projet « éléments qui ne bougent pas quand on ouvre un détail » : réserver la place des états d'envoi et des formes d'onde pour éviter les décalages de mise en page.

### Gaps
- Aucune source lue sur : haptique (retours tactiles) dans les messageries, geste « glisser pour répondre », réactions, « lever le téléphone pour écouter », reprise de lecture hors WhatsApp, squelettes / états vides, techniques de performance perçue, comportement hors ligne persistant (file d'envoi au redémarrage). Les recherches n'ont rien donné de fiable.
- Nielsen Norman Group (limites 0,1 s / 1 s / 10 s) : page non lisible, rien à citer.
- Valeurs officielles des jetons de ressort Material 3 non vérifiées.
- Aucune comparaison documentée trouvée Telegram / WhatsApp / iMessage / Signal / Snapchat (forces et faiblesses UX) ; ne pas s'appuyer sur la mémoire du modèle.
- Onboarding minimal : aucune source exploitable trouvée.

## B1. Comment les messageries privées présentent confiance et vie privée

### Takeaway
Les concurrents s'appuient sur des preuves vérifiables : audits indépendants publiés (Threema, SimpleX, Session), certification d'État (Olvid, ANSSI), juridiction, rapport de transparence, code ouvert. Beaucoup de comparaisons sont écrites par l'éditeur lui-même, donc contestables ; les audits récents manquent pour certains.

### Cited Findings
- Threema : audits Cure53 (2020 ; application de bureau 2024, demandé en novembre 2023) et audit de l'Université de Münster (2019), rapports publics — [FAQ audit de code Threema](https://threema.com/en/faq/code-audit) ; [blog audit 2020](https://threema.com/en/blog/audit-2020-en).
- Threema affiche « Juridiction : Suisse » dans sa page de comparaison, un rapport de transparence existe, et la page explique que le CLOUD Act américain concerne les fournisseurs américains (cadrage de Threema sur ses concurrents, pas une évaluation indépendante) — [Comparaison Threema](https://threema.com/en/messenger-comparison) ; [Rapport de transparence Threema](https://threema.ch/transparencyreport). La page indique des données « au 1er janvier 2021 », donc datée.
- Olvid : rapport ANSSI-CSPN-2021/12 pour « Olvid 0.9.2 pour Android » ; la cible de sécurité ne couvre que la plateforme Android — [ANSSI CSPN 2021/12](https://www.ssi.gouv.fr/sites/default/files/2021/05/anssi-cspn-2021_12fr.pdf) ; [cible de sécurité](https://cyber.gouv.fr/sites/default/files/2021/05/anssi-cible-cspn-2021_12fr.pdf). Une CSPN ultérieure est mentionnée, mais le rapport iOS n'a pas été trouvé ; la revendication « première et seule messagerie certifiée » est de l'éditeur — [Wikiwand Olvid](https://www.wikiwand.com/en/articles/Olvid_(software)). Olvid est passé en open source — [Next](https://next.ink/lebrief/49312/la-messagerie-securisee-olvid-passe-en-open-source). Sans numéro de téléphone ni compte — [Next](https://next.ink/article/72654/messagerie-securisee-olvid-nous-parle-code-son-serveur-et-lance-ses-applications-pour-ordinateurs).
- SimpleX : se présente comme le premier réseau sans identifiant d'utilisateur, même aléatoire ; évaluations Trail of Bits en 2022 et 2024 (protocoles) citées par sa fiche App Store — [App Store SimpleX](https://apps.apple.com/app/simplex-chat/id1605771084). Aucune comparaison indépendante trouvée.
- Session : audit Quarkslab (mai 2021, Android, iOS, bureau) ; les failles importantes ont été corrigées pendant l'audit — [Quarkslab](https://blog.quarkslab.com/audit-of-session-secure-messaging-application.html). Une prépublication de 2026 rapporte sept vulnérabilités dans Session et la chaîne Oxen, et des problèmes graves dans la v1 des groupes — [IACR ePrint 2026/773](https://eprint.iacr.org/2026/773) (à lire avant de citer). Fondation sans but lucratif — [aide Session](https://sessionapp.zendesk.com/hc/en-us/articles/4416528501401-Can-I-Trust-Session).
- Un site de comparaison indépendant, securemessagingapps.com, précise que son auteur n'a pas de lien avec les éditeurs, que la liste n'est pas exhaustive (pas d'examen complet de chaque appli faute de code source), que l'évaluation dépend d'un modèle de menace et que les critères sont publiés — [securemessagingapps.com](https://www.securemessagingapps.com/?p=2) (via résultat de recherche ; page non lue).
- Autres comparatifs : [eylenburg.github.io/im_comparison](https://eylenburg.github.io/im_comparison.htm), [Proton, alternatives à WhatsApp](https://proton.me/blog/nl/whatsapp-alternatives), [SoftMaker 2026](https://www.softmaker.com/en/blog/friday-chat/blog-messenger-comparison-privacy-2026) (non lus).

### Inferences
- Les preuves qui pèsent : audit indépendant publié avec date et périmètre, code ouvert et builds reproductibles (déjà dans les règles du projet), juridiction (France / UE, à dire sans fanfaronner), rapport de transparence, page « ce que nous ne pouvons pas voir » précise (liste de ce que le serveur reçoit et ne reçoit pas, alignée sur le test « le serveur ne voit rien »).
- Ne jamais afficher un audit ou une certification comme acquis si aucun n'existe : tant qu'il n'y a pas d'audit externe, dire « audit prévu » est plus crédible qu'un silence, et la règle « ne jamais écrire 100 % sécurisé » reste valable.
- Attention à une page de preuves qui vieillit (Threema affiche des données de 2021) : dater chaque affirmation.

### Gaps
- Pages d'accueil de Signal, Proton, Telegram, Threema, SimpleX, Session, Olvid non lues (hôtes bloqués) : titres, structure et formulations ne sont pas documentés ici.
- Statut actuel de la CSPN d'Olvid (renouvellement) non confirmé ; rapport iOS non trouvé.
- Pas de rapport de transparence Signal / Proton examiné.

## B2. Publicité comparative en France et dans l'UE, risques juridiques

### Takeaway
Un tableau comparatif nommant des concurrents est de la publicité comparative (art. L122-1 et suivants du Code de la consommation) : licite seulement si objectif, vérifiable, loyal ; la charge de la preuve pèse sur l'annonceur. Le texte officiel n'a pas pu être lu (Légifrance en 403) : faire valider par un juriste avant publication.

### Cited Findings
- Est comparative toute publicité qui identifie, explicitement ou implicitement, un concurrent ou ses biens ou services ; comparaison portant sur des caractéristiques essentielles, pertinentes, vérifiables et représentatives ; ne doit pas induire en erreur — [CMS Francis Lefebvre](https://cms.law/fr/fra/a-la-une/le-renvoi-a-l-etude-d-une-association-de-consommateurs-ne-garantit-pas-la-liceite-d-une-publicite-comparative) ; [Légifrance, Code de la consommation](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044563107) (article visé, non lu).
- Les biens ou services comparés doivent répondre aux mêmes besoins ou avoir le même objectif — [guide luxembourgeois](https://services.cdm.lu/juridique/cahier/22/fiche/3.pdf) (droit voisin, harmonisé par la directive UE).
- L122-5 : l'annonceur doit prouver rapidement l'exactitude des faits allégués ; L122-2 interdit le dénigrement, la confusion et l'exploitation indue de la notoriété d'une marque — [CMS, comparer n'est pas tromper](https://cms.law/en/fra/legal-updates/publicite-comparative-comparer-n-est-pas-tromper) (résumé de cabinet).
- S'appuyer sur l'étude d'une association de consommateurs ne garantit pas la licéité — [CMS](https://cms.law/fr/fra/a-la-une/le-renvoi-a-l-etude-d-une-association-de-consommateurs-ne-garantit-pas-la-liceite-d-une-publicite-comparative).
- Commentaire de juin 2026 : les superlatifs fondés sur un classement relèvent de L122-1 ; arrêt de la Cour de cassation du 4 juin 2025 (n° 23-22.511) sur le champ de la notion — [Kohen Avocats](https://kohenavocats.fr/2026/06/04/publicite-comparative-droit-marques-concurrence-deloyale-chambre-commerciale-2023-2026/) (non lu en entier).
- Les commentateurs divergent sur le nombre de conditions (trois, quatre, ou plus) ; vérifier la liste exacte sur Légifrance.

### Inferences
- Pour Shhgone, deux options à plus faible risque : (1) un tableau qui décrit uniquement Shhgone, sous forme de « ce que le serveur voit / ne voit pas », vérifiable par le code ; (2) si concurrents nommés, critères objectifs et binaires (numéro requis oui / non, code ouvert oui / non, juridiction), source et date de consultation pour chaque cellule, version datée, révision périodique, aucune formule vague (« le plus sûr »), aucun logo ni marque détournés. Cela découle des conditions citées plus haut ; ce n'est pas un avis juridique.
- Éviter d'affirmer des défauts de concurrents sans preuve citée (risque de dénigrement), et corriger vite une cellule contestée.

### Gaps
- Texte exact des articles L122-1 à L122-5 non lu. Jurisprudence récente non analysée. Aucun avis d'avocat ni position de la DGCCRF trouvés.

## B3. Ce qui convertit les non-initiés

### Takeaway
La recherche n'a pas trouvé de preuve fiable propre aux messageries privées : seulement du contenu générique de marketing de pages d'atterrissage, dont les chiffres de conversion ne sont pas sourcés.

### Cited Findings
- Exemple Mullvad : tête de page centrée sur la mission plutôt que sur les fonctions, adaptée à un public déjà sensibilisé (VPN) — [Crazy Egg, pages à forte conversion](https://www.crazyegg.com/blog/high-converting-landing-page/) (blog commercial).
- Un résumé en langage simple de la vie privée près de l'action est lu davantage que la politique complète — [Abmatic](https://abmatic.ai/blog/impact-of-clear-and-concise-privacy-policies-on-landing-page-conversion) (source B2B, directionnelle).
- Signaux de confiance près du formulaire (« jamais partagé ») répondent à la peur du spam — [PageLens](https://pagelens.vercel.app/blog/trust-signals-for-landing-pages) (blog).
- Les hausses chiffrées des témoignages (ex. 34 %) viennent de blogs d'éditeurs sans étude identifiée : à ne pas citer.

### Inferences
- Cadrer en bénéfice vécu (contrôle, tranquillité, aucune création de compte avec numéro) plutôt qu'en vocabulaire cryptographique ; une phrase d'accroche, une démonstration de moins de 30 secondes, puis les preuves en second niveau (audit, code, juridiction). Cohérent avec la règle du projet « une information n'est dite qu'à un seul endroit ».
- Pas d'analytics ni de ressources tierces sur la page (règle du projet) : la mesure de conversion devra être faite sans traceur ou rester qualitative.

### Gaps
- Aucune étude sur ce qui motive des utilisateurs non initiés à quitter WhatsApp ; aucune donnée de preuve sociale spécifique aux messageries ; aucun démontage marketing des sites de Signal, Telegram, Proton lu. À compléter avec accès réseau à ces sites et à des études (Pew, Mozilla, CNIL) qui n'ont pas pu être cherchées dans le budget d'appels.
