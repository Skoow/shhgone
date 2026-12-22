# Ce que font les concurrentes, et où nous en sommes (22 décembre 2026)

Lecture : **aucune page web n'a pu être ouverte** (réseau de la session) ; « lu » = lu dans un extrait de moteur de recherche citant la page. « Non vérifié » = connaissance générale, aucune source lue pour ce tableau.
S = `docs/suivi/2026-12-14-liste-a-faire.md` ; M = `docs/conception/specs/2026-12-14-messagerie-design.md` ; R1 = `docs/recherche/Grandes fonctions de messagerie.md` ; R2 = `docs/recherche/Idées de fonctions et assistant IA.md` ; R3 = `docs/recherche/Confidentialité et fonctions phares.md`.
« Codé (salon) » = dans le salon actuel ; la messagerie à deux et en groupe n'a encore aucun écran (S:26).
La colonne « utile » et ses raisons sont des déductions, pas des faits sourcés.

## 1. Absent chez nous (ni codé, ni décidé)

| Fonction | Qui l'a | Chez nous | Utile pour nous ? | Source |
|---|---|---|---|---|
| Flouter visages et zones d'une photo avant l'envoi | Signal (détection sur l'appareil, pinceau) | Absent | **Oui** : protège les tiers, calcul local. Dépend du détecteur de visages du système ; le pinceau seul suffit au début | https://signal.org/blog/blur-tools/ |
| Recadrer, dessiner, écrire sur une photo | Signal, WhatsApp, iMessage (app Dessin, iOS 27) | Absent | **Oui**, avec le flou : un seul petit éditeur | https://macrumors.com/2026/06/15/five-ios-27-features-you-may-have-missed/ (Dessin) ; WhatsApp non vérifié |
| Envoyer sans son | Telegram ; annoncé LINE Premium (Taïwan) | Absent (« ne pas déranger » règle le côté qui reçoit : S:242) | **Oui** : drapeau chiffré, son décidé par le téléphone qui reçoit ; à prouver avec les notifications vides d'iOS | https://telegram.org/blog/silent-messages-slow-mode ; https://www.lycorp.co.jp/en/story/20261113/converge_2026.html |
| Sondage : heure de fin, votes anonymes ou cachés jusqu'à la fin | WhatsApp (4 août 2026 : fin, noms cachés) ; Telegram (résultats cachés jusqu'à la fin) | Sondage décidé (S:165), sans ces options | **Oui**. Limite : dans MLS chaque vote est signé, donc « anonyme » serait seulement un affichage, à dire ou à ne pas offrir | https://blog.whatsapp.com/your-group-chats-upgraded-introducing-better-polls-all-and-more ; https://core.telegram.org/bots/api-changelog |
| Lien d'appel | Signal, WhatsApp | Absent | **Plus tard** : utile entre personnes qui ont l'app ; sur le web, contredit « vitrine » (S:158) | https://signal.org/blog/call-links/ |
| Salle d'attente d'un appel par lien | WhatsApp (juillet 2026) | Absent | Plus tard, seulement avec le lien d'appel | https://www.ghacks.net/2026/07/29/whatsapp-adds-web-calling-waiting-room-and-call-transfer-to-group-calls/ |
| Appel programmé avec rappel | WhatsApp (août 2025) | Absent (événements : plus tard, S:582) | Plus tard, dans « événements » | https://blog.whatsapp.com/calling-on-whatsapp-new-ways-to-plan-ahead-and-take-part |
| Lever la main, réactions pendant l'appel | Signal, WhatsApp | Absent | Plus tard : faible à 8 personnes | https://signal.org/blog/call-links/ |
| Message vidéo court (bulle ronde) | Telegram ; WhatsApp (note vidéo après appel manqué) | Vocal seul (S:582 ; maquette `app.js:67`) | Plus tard : le répondeur vidéo serait la première étape naturelle | https://www.telegram.org/blog/video-1000 ; https://blog.whatsapp.com/new-feature-roundup-missed-call-messages-new-status-stickers-and-more |
| Mentionner tout le monde (@tous), réservé aux admins au-delà d'une taille | WhatsApp (admins seulement au-delà de 32), Messenger | Mentions décidées et codées (salon) pour une personne (S:235) | **Oui** : petit ajout ; admins seulement | https://blog.whatsapp.com/your-group-chats-upgraded-introducing-better-polls-all-and-more |
| Un administrateur supprime le message d'un autre | Signal (août 2026) | Absent (M §8 : expéditeur et destinataire seulement) | **Oui** : modération d'un groupe de 200 ; règle à vérifier par chaque membre | https://releasebot.io/updates/signal/signal-ios |
| Groupe où seuls les admins écrivent | SimpleX (messages réservés), WhatsApp | Absent (évoqué en recherche, R1 §3) | **Oui** : école, club ; règle simple dans `politique.rs` ; remplace une partie des chaînes | https://www.apkmirror.com/apk/simplex-chat/simplex-chat-2/simplex-chat-6-3-3-release/ (SimpleX, ajout annoncé en version 5.8, page exacte à confirmer) ; WhatsApp non vérifié |
| Signaler en privé aux admins / parler aux admins | SimpleX | Absent (signalement à nous seulement, M §10) | Plus tard | https://www.apkmirror.com/?p=10235463 |
| Mode lent (un message toutes les X s) | Telegram | Absent (anti-spam 60/min, S:428) | Non : cas rare à 200 membres | https://telegram.org/blog/silent-messages-slow-mode |
| Nouveau groupe à partir d'un groupe existant | WhatsApp (août 2026) | Absent | Oui, petit : liste précochée | https://blog.whatsapp.com/your-group-chats-upgraded-introducing-better-polls-all-and-more |
| Garder un message éphémère avec l'accord de l'expéditeur | WhatsApp « Keep in Chat » (veto de l'expéditeur) | Absent (blocage de l'export décidé, S:303) | Non pour l'instant : affaiblit la promesse des 7 jours (M §8) | https://blog.whatsapp.com/keep-in-chat-your-new-sender-superpower |
| Liste de diffusion (un message envoyé séparément à plusieurs) | Threema, WhatsApp | Absent | Plus tard : simple boucle locale ; risque de spam | https://threema.com/en/faq/distribution-lists ; WhatsApp non vérifié |
| Transférer un message à un autre contact | Presque toutes | **Trou** : on a décidé de le *bloquer* par conversation (S:303-304), jamais de le *permettre* | À trancher ; si oui, le nouveau message prend le minuteur le plus court et jamais pour vue unique, protégé, vocal | non vérifié |
| Écrire en direct (« live messages ») | SimpleX | Absent (« écrit… » décidé) | Non : bruit, trafic | https://play.google.com/store/apps/details?id=chat.simplex.app |
| Marquer non lu / lire plus tard | Annoncé LINE Premium ; WhatsApp, Signal | Rappel sur un message décidé (S:237) | Oui pour « marquer non lu » (local) ; « lire sans accusé » : **non**, contredit M §9 bis (accusés toujours actifs) | https://www.lycorp.co.jp/en/story/20261113/converge_2026.html ; WhatsApp, Signal non vérifié |
| Corbeille de 30 jours | Google Messages (mars 2026) | Absent | Non : contraire à l'éphémère | https://9to5google.com/2026/03/20/google-messages-mentions-trash/ |
| Flou des images intimes reçues, avertissement avant envoi | Google Messages, Apple | Absent | Plus tard : utile (15 ans et plus), mais dépend de modèles du système ; « IA : aucune » (S:249) | https://support.google.com/messages/answer/15724426 |
| Invité sans compte (discussion par lien web) | WhatsApp (déploiement progressif), Wire | Retiré par décision (S:158, S:192) | Non aujourd'hui ; signaler que WhatsApp prend la place que nos salons par lien occupaient | https://faq.whatsapp.com/1130839532138259/ |
| Plusieurs comptes dans l'app | WhatsApp (2 sur iPhone, mars 2026) | Refusé (S:224) ; pseudo jetable à la place | Non | https://about.fb.com/news/2026/03/whatsapp-new-features-simplify-storage-switch-accounts/ |
| Transférer un appel d'un appareil à l'autre | WhatsApp (juillet 2026) | Absent (un seul appareil, M:57) | Non tant qu'un seul appareil | https://www.ghacks.net/2026/07/29/whatsapp-adds-web-calling-waiting-room-and-call-transfer-to-group-calls/ |
| Liste de tâches partagée | Telegram Premium (juillet 2025) | Plan de groupe jugé secondaire (S:306) | Plus tard, avec événements | https://telegram.org/blog/checklists-suggested-posts |
| Album partagé durable du groupe | Messenger, LINE | Écarté (R1, « espace partagé ») | Non : contraire à l'éphémère | https://www.messenger.com/features ; LINE non vérifié |
| Drive et édition à plusieurs | Wire | Absent | Non : entreprise, stockage | https://wire.com/en/blog/product-update-wire-drive |
| Enregistrer un appel | Annoncé LINE Premium | Absent | Non : confidentialité et consentement | https://www.watch.impress.co.jp/docs/news/2121944.html |
| Sous-titres et langue des signes en appel | FaceTime (iOS 27.2) | Recherché (R1 §4), non décidé | Plus tard : accessibilité, par le système seulement | https://9to5mac.com/2026/10/30/ios-27-2-adds-two-facetime-features-including-a-personal-favorite/ |
| Caméras avant et arrière ensemble | FaceTime (iPhone 17) | Absent | Non : matériel, gadget | https://macrumors.com/2026/06/15/five-ios-27-features-you-may-have-missed/ |
| Regarder ou écouter ensemble ; contrôle à distance de l'écran | FaceTime | Partage d'écran décidé (S:328) | Non : services tiers ; contrôle à distance = risque d'arnaque | https://support.apple.com/guide/iphone/watch-listen-or-play-together-using-shareplay-iph861568c10/ios |
| Confirmer avant d'appeler | Discord (mobile) | Absent | Oui pour un groupe seulement (évite de faire sonner tout le monde) | notes de version Discord 2026, page exacte non identifiée |
| Prendre plusieurs photos à la suite avant d'envoyer | Signal (octobre 2026) | Absent ; albums décidés (S:238) | Plus tard, petit | https://releasebot.io/updates/signal |
| Photo animée (Live Photo) | Telegram (mars 2026) | Absent | Non : format et métadonnées de plus | https://telegram.org/blog/ai-editor-mighty-polls-and-more/ko?setln=en |
| Photo instantanée aux proches, vue une fois | Instagram « Instants » (mai 2026) | Vue unique (S:136), statuts gardés (S:330) | Couvert en pratique | https://about.fb.com/news/2026/05/instants-share-in-the-moment/ |
| Alerte d'arrivée à un autre lieu que chez soi | Snapchat (février 2026) | « Je suis bien rentré » (S:255) | Oui : étendre à tout lieu choisi, calcul local | https://techcrunch.com/2026/02/09/snapchat-now-lets-you-inform-others-when-you-have-arrived-at-your-destination/ |
| Ping, « pousser » quelqu'un | Wire (Ping), WeChat (Tickle, non vérifié) | Absent | Non : bruit | https://support.wire.com/hc/en-us/articles/213216845-How-do-Timed-Messages-work- |
| Partage de dépenses et paiement | WeChat, Messenger | Paiement écarté (R1) | Non : identité, réglementation | https://ltl-school.com/whatsapp-vs-wechat/ |
| Chaînes publiques, communautés, fil d'actualité, bots, mini-apps | Telegram, WhatsApp, SimpleX (v6.5), Viber | Chaînes publiques : non (S:330) ; aucun bot (S:187) | Non | https://telegram.org/blog/communities-editor-invisible-messages ; https://www.apkmirror.com/apk/simplex-chat/simplex-chat-2/simplex-chat-6-5-release/ |
| IA (résumés, ton, images, ChatGPT intégré) | WhatsApp, Telegram, Snapchat, Viber | IA : aucune (S:249) | Non | https://www.viber.com/en/blog/2026-07-31/whats-new-on-viber-3/ ; https://qazinform.com/news/pavel-durovs-updated-telegram-newsfeed-dictator-and-automatic-translation-9a0ad0 |
| Séries, cadeaux, rencontres, eSIM | Snapchat, Telegram, Viber | Séries exclues (S:187) | Non | https://www.viber.com/en/blog/2026-07-31/whats-new-on-viber-3/ |
| Annulation sans trace | LINE Premium (Taïwan) | Supprimer pour les deux (S:460) ; trace éventuelle non décidée | À trancher : une ligne « message supprimé » ou rien | https://www.bnext.com.tw/article/84843/line-premium-5-functions |

## 2. Déjà codé ou décidé (à ne pas reproposer)

| Fonction | Qui l'a | Chez nous | Source |
|---|---|---|---|
| Réponses, réactions, modification, retrait | Toutes | Codé (salon, `engine/salon/src/message.rs:184`) ; socle S:184 | — |
| Mentions @, vitesse de lecture des vocaux | Toutes | Codé (salon, `web/src/salon/mentions.ts`, `web/src/ui/VoiceClip.svelte`) ; S:235 | — |
| Appels audio et vidéo | Toutes | Codé (salon, `web/src/salon/appel.ts:60`, 6 au plus) ; messagerie : 8 (S:326, M §9) | — |
| Répondeur après appel manqué | WhatsApp (décembre 2025) | Décidé S:582 ; dessin à part dans la maquette `app.js:67` | https://blog.whatsapp.com/new-feature-roundup-missed-call-messages-new-status-stickers-and-more |
| Épingler un message | Signal (janvier 2026, 3 par discussion), autres | Décidé S:196 | https://signal.org/blog/pinned-messages/ |
| Étiquettes de membre | WhatsApp, Telegram, Signal (mars 2026) | Décidé, plus tard (S:582) | https://signal.org/blog/group-member-labels/ |
| Bienvenue, historique aux nouveaux, événements | Telegram, WhatsApp | Décidé, plus tard (S:582) | https://telegram.org/blog |
| Alerte arnaque sur l'appareil | WhatsApp (bêta élargie, décembre 2026), Google Messages | Décidé, par règles (S:250) | https://www.androidheadlines.com/2026/12/whatsapp-scam-alert-on-device-feature.html |
| Minuteur qui part à la lecture | WhatsApp (bêta, mai 2026) | Décidé (M §8, « après lecture ») : **nous avons de l'avance** | https://macrumors.com/2026/05/20/read-triggered-disappearing-messages-whatsapp/ |
| Position en direct | Google Messages, WeChat, autres | Décidé, sans carte (S:324, S:329) | https://9to5google.com/2026/02/28/new-google-messages-features |
| Transfert d'iPhone à Android | WhatsApp annonce l'iPhone vers Android (mars 2026) : l'argument de R2 (« les deux leaders échouent ») est à revoir pour WhatsApp | Transfert par QR décidé (S:170) | https://about.fb.com/news/2026/03/whatsapp-new-features-simplify-storage-switch-accounts/ |
| Messages programmés | Telegram, iMessage, Instagram ; WhatsApp en développement (février 2026) | Décidé, abonnement (S:221) | https://www.techrepublic.com/article/news-whatsapp-scheduled-messages-feature-ios-beta/ |
| Dossiers, épingles de discussions | Telegram, Viber, Discord | Décidé (S:222) | https://www.phonearena.com/news/viber-update-customizable-chat-folders_id155841 |
| Code de détresse | Aucune grande app trouvée ; demandé chez Telegram ; petite app VEIL (déclaration de l'éditeur) | Décidé (S:495) : **à mettre en avant** | https://bugs.telegram.org/c/2775/104 ; https://www.indiehackers.com/product/veil-4 |
| Ne pas déranger, alerte d'inconnu, IP masquée, verrou | WhatsApp, Telegram, autres | Décidé (S:242, S:284, S:301 à 305) | voir R3 |
| Montre | Telegram (Apple Watch et Android, juin 2026) | Décidé (S:240) | https://telegram.org/blog |
| Salon vocal | Discord, WhatsApp | « Intéressant, à voir » (S:334) | voir R1 |
| « Pseudo + code » | WhatsApp (clé de pseudo) | Décidé (M §9 bis) | voir R2 |

## 3. Ce qui distingue chacune (synthèse ; les lignes sans source sont non vérifiées ici)

- WhatsApp : tout le monde y est ; en 2026, invités sans compte, web, salles d'attente (sources au §1).
- Telegram : confort, communautés, bots ; discussions ordinaires non chiffrées de bout en bout (R1, R3).
- Signal : confiance ; appels à 75 annoncés (https://www.thestar.com.my/tech/tech-news/2026/04/18/signal-has-two-nifty-new-group-chat-features-one-not-yet-on-whatsapp, mais une fiche APKMirror dit 50).
- iMessage / FaceTime : intégration au téléphone, dessin, sous-titres.
- Messenger : encore chiffré ; **Instagram a retiré le chiffrement de bout en bout des messages le 8 mai 2026** (https://www.euronews.com/next/2026/05/08/instagram-is-dropping-end-to-end-encrypted-chats-this-is-what-is-changing).
- Snapchat : photo éphémère, carte, alertes d'arrivée.
- Threema : sans numéro, listes de diffusion, réglages par contact ; post-quantique annoncé avec IBM, sortie non trouvée (https://threema.com/en/blog/quantum-secure-future).
- Session : décentralisée ; protocole v2 encore en développement (https://getsession.org/blog).
- SimpleX : aucun identifiant, profil incognito, messages en direct.
- Wire : entreprise, MLS, drive, invités par lien.
- Viber : dossiers, rencontres, eSIM, ChatGPT.
- Discord : vocal ouvert ; groupes privés limités à 10 (https://techjournal.org/discord-pinned-dms-desktop).
- Google Messages : filtre anti-arnaque, corbeille ; RCS chiffré avec iPhone en cours (https://www.slashgear.com/2220867/biggest-google-messages-changes-new-features-2026/).
- WeChat / LINE : services autour du message ; LINE rend payants l'édition et l'envoi programmé.

## 4. Pistes nouvelles (une recherche web par piste ; « rien trouvé » ne prouve pas que cela n'existe pas)

| Piste | Déjà fait ailleurs ? | Coût (estimation) | Risque de confidentialité |
|---|---|---|---|
| Accusé d'effacement : « Effacé chez Lina à 18:07 », et une alerte si un « Supprimer pour les deux » n'a pas abouti | Rien trouvé ; un brevet d'e-mail le décrit (https://patents.google.com/patent/US7356564) ; WhatsApp dit ne pas prévenir d'un échec (https://faq.whatsapp.com/1370476507114859/) ; Signal parle de « meilleur effort » (https://support.signal.org/hc/articles/360050426432) | Faible : un message comme `Vu` | Dit quand le téléphone était allumé ; une app modifiée peut mentir ; ne prouve rien contre une capture |
| Envoi sensible : l'app repère un IBAN, une carte, un code que j'écris et propose « Message protégé » | Rien trouvé pour cela ; Google Messages avertit seulement pour les images intimes | Faible : mêmes règles que l'alerte arnaque | Presque nul : tout reste local, rien n'est noté |
| Groupe à durée de vie : créé jusqu'à une date, puis effacé chez tous | WhatsApp l'a testé en 2023 (https://www.macrumors.com/2023/03/08/whatsapp-expiring-groups-feature-test), sortie non trouvée, et le groupe n'était pas effacé tout seul | Faible à moyen : date dans l'extension du groupe | Faible : date chiffrée ; un téléphone éteint efface à son retour |
| Motif d'appel chiffré : « Urgent », « Rien de grave », quelques mots, à l'écran de sonnerie | **Oui**, hors messagerie : téléphone de Google (https://9to5google.com/2025/11/20/google-phone-urgent-calls/) ; rien trouvé dans une messagerie chiffrée | Faible : champ dans `AppelSonne` | Visible sur l'écran verrouillé : masqué par défaut |
| Réponses scellées : chacun répond, tout s'ouvre quand tous ont répondu | **En partie** : Telegram cache les résultats jusqu'à la fin ; ouverture « quand tous ont répondu » : rien trouvé | Moyen : empreinte engagée puis ouverte ; cas des absents (date limite) | Faible ; dit qui n'a pas répondu |
| « Ce que Lina voit de moi » : un écran par contact (nom, photo, présence, IP en appel, position) | Rien trouvé ; demandé chez Telegram (https://bugs.telegram.org/c/10548/41) | Faible : lecture des réglages | Aucun nouveau |
| « Dispo pour parler » pendant 15 min à 2 h, vu par les contacts choisis | **Oui** : petites apps (Callable, Kovii, Open Hours : https://apps.apple.com/us/app/callable/id6757115544), essai de Facebook en 2020 ; rien trouvé dans une grande messagerie chiffrée | Faible à moyen | Donne une présence ; durée courte, jamais par défaut ; N messages envoyés ensemble visibles du serveur |
| Coffre à plusieurs clés : un message ne s'ouvre que si 2 personnes sur 3 l'acceptent | Rien trouvé en messagerie grand public ; technique connue (partage de Shamir) | Élevé ; à ne faire qu'avec la récupération par des proches (S:311), même brique | Moyen : clés perdues, pression sur un gardien ; contredit la vie de 7 jours |

## 5. Contradictions trouvées dans nos documents

1. **Haute.** « Ordinateur : site seulement » (S:327) contre « se connecter sur le site ferme la session du téléphone », qui efface alors ses conversations (S:511) et « un compte = un téléphone à la fois » (M:57), et contre « aucune discussion sur le site » (S:158, S:192). Utiliser l'ordinateur effacerait le téléphone.
2. **Haute.** Message « à ouvrir plus tard » (S:256) contre « un message ne vit jamais plus de 7 jours » et purge du serveur à 7 jours (S:446 ; M §8) : impossible au-delà de 7 jours.
3. **Moyenne.** « Réactions multiples » au lancement (S:582) contre « une réaction par personne » (S:597), même jour.
4. **Moyenne.** Accusés « réglables contact par contact » (S:304) contre « toujours activés, sans réglage » (M §9 bis, 19 décembre, plus récent). La ligne S:304 n'est pas marquée remplacée.
5. **Moyenne.** M §9 dit « Site : notifications du navigateur » ; S:570 et suivantes (20 décembre) disent aucune. M §9 à corriger.
6. **Moyenne.** Appels : 8 dans M §9 en « maillage direct », contre 6 dans le code (`appel.ts:60`) et relais dès qu'un participant n'est pas un contact (décision du 15 décembre, S:326).
7. **Moyenne.** Événements, sondages et épinglés suivent le minuteur (S:196) : un événement dans trois semaines disparaîtrait. À ranger dans l'état du groupe, pas dans un message.
8. **Faible.** Délai du verrou : 16 et 17 décembre diffèrent (déjà noté en S:620 et suivantes).
