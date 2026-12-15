# Options de confidentialité et de sécurité des messageries spécialistes (état fin 2026)

Limite de la recherche : seule la recherche web (extraits) a fonctionné. Tous les `WebFetch` ont échoué (hôtes hors liste réseau de la session : signal.org, simplex.chat, getsession.org, eprint.iacr.org, helpnetsecurity.com, privacyguides.org). Rien n'a donc été lu en pleine page ; chaque fait ci-dessous vient d'un extrait de recherche. Beaucoup de réglages fins (défauts, granularité) restent à confirmer, voir les sections « Lacunes ». Pour relancer : autoriser ces hôtes dans les paramètres réseau de la session.

## 1. Découverte de contacts sans numéro, demandes de message, blocage

### Takeaway
Signal garde un numéro obligatoire à l'inscription mais propose pseudo + découvrabilité réglable ; SimpleX n'a aucun identifiant (liens à usage unique, profil incognito par connexion) ; Delta Chat n'enregistre ni numéro ni donnée privée sur ses relais « chatmail ». Wire et Threema : pas de confirmation 2026 dans les extraits.

### Cited Findings
- Signal : « Qui peut me trouver par mon numéro » (Réglages > Confidentialité > Numéro de téléphone) vaut « Tout le monde » par défaut ; à « Personne », il faut connaître le pseudo exact. — [Signal support](https://support.signal.org/hc/en-us/articles/6829998083994-Phone-Number-Privacy-and-Usernames-Deeper-Dive)
- Signal : « Qui voit mon numéro » est tout-ou-rien, on ne peut pas montrer le numéro à certains et le cacher à d'autres. Le blocage prime sur tous ces réglages. — [Signal support](https://support.signal.org/hc/en-us/articles/6829998083994-Phone-Number-Privacy-and-Usernames-Deeper-Dive)
- Signal : un contact joint par pseudo voit le nom et la photo de profil dans la demande de message, pas le pseudo. Un numéro reste nécessaire pour s'inscrire. — [Signal support](https://support.signal.org/hc/en-us/articles/6829998083994-Phone-Number-Privacy-and-Usernames-Deeper-Dive)
- Signal : le numéro n'apparaît pas en groupe, en 1-1 ni en appel sauf s'il est déjà enregistré chez l'autre. — [Signal blog](https://signal.org/blog/phone-number-privacy-usernames/.)
- SimpleX : mode incognito, nom et image cachés aux nouveaux contacts ; un profil aléatoire neuf est généré pour chaque connexion ou groupe rejoint par lien. — [SimpleX docs (chat-profiles)](https://github.com/simplex-chat/simplex-chat/blob/stable/docs/guide/chat-profiles.md)
- SimpleX se décrit comme « le premier réseau de messagerie sans identifiant utilisateur d'aucune sorte ». — [dépôt SimpleX](https://git.simplex.chat/simplex-chat/simplex-chat)
- SimpleX 7.0 (juillet 2026) : « SimpleX Public Names » (BÊTA) pour canaux et entreprises, noms que seul le titulaire contrôle. — [blog SimpleX](https://simplex.chat/blog/20260722-simplex-public-names.html) ; [APKMirror 7.0](https://www.apkmirror.com/apk/simplex-chat/simplex-chat-2/simplex-chat-7-0-release/)
- Delta Chat : l'inscription principale se fait sur un relais chatmail ; aucun numéro ni donnée privée enregistrés (post du 31 mars 2026). — [Delta Chat via HN reader](https://hn.jakechampion.name/reader/https://delta.chat/en/2026-03-31-zero)
- Delta Chat (rapport secondaire, novembre 2026) : profil identifié par sa clé de chiffrement plutôt que l'adresse e-mail. — [AlternativeTo](https://alternativeto.net/news/2026/11/delta-chat-drops-unencrypted-email-adds-decentralized-onboarding-across-community-relays/)
- Briar : contacts ajoutés en proximité, transports Bluetooth, Wi-Fi, Tor, mémoire amovible ; Briar Mailbox garde les messages chiffrés quand l'appareil est hors ligne. — [briarproject.org](https://briarproject.org/)
- Wire : E2EI = certificat x509 de l'IdP lié à chaque client MLS ; « ID Shield » vérifie identités et appareils automatiquement (usage entreprise). — [Wire sécurité](https://wire.com/en/security) ; [doc Wire Android](https://www.mintlify.com/wireapp/wire-android/advanced/e2ei)

### Inferences
- Pour ne jamais offrir moins : réglage « qui peut me trouver » avec un niveau « personne » par défaut, demande de message affichant un profil local sans identifiant stable, et profil distinct par conversation (équivalent incognito SimpleX). Shhgone ayant déjà des boîtes anonymes par conversation, c'est probablement une avance sur Signal/Threema.
- Le blocage doit primer sur tout réglage de découverte (comme Signal).

### Gaps
- Threema (ID, liaison de numéro/e-mail optionnelle, découverte par carnet d'adresses), Olvid (invitation, déduplication de contacts), Session (ID Session, demandes de message), Matrix : aucun extrait exploitable.
- Messages d'invitation à usage unique de SimpleX (lien unique vs adresse réutilisable, acceptation automatique) : non confirmés dans cette session.

## 2. Groupes (qui peut m'ajouter, invitation, admin, taille)

### Takeaway
Peu de données sourcées. Seules des évolutions SimpleX (canaux, relais, modération) et des descriptions chiffrées Delta Chat sont confirmées.

### Cited Findings
- SimpleX 6.5/7.0 : canaux publics avec plusieurs relais ; ajout/retrait de relais de canal ; modération améliorée (retrait de membres avec leurs messages) ; option de page web de canal. — [APKMirror 6.5](https://www.apkmirror.com/apk/simplex-chat/simplex-chat-2/simplex-chat-6-5-release/) ; [APKMirror 7.0](https://www.apkmirror.com/apk/simplex-chat/simplex-chat-2/simplex-chat-7-0-release/) ; [vue d'ensemble canaux](https://simplex.chat/docs/protocol/channels-overview.html)
- Delta Chat : groupes et canaux de diffusion ont des descriptions chiffrées de bout en bout (2.43.0, février 2026). — [Changelog iOS Delta Chat](https://deltachat.github.io/deltachat-ios/CHANGELOG)
- Signal : les demandes de message de groupe sont à valider (« qui peut m'ajouter ») : non confirmé par un extrait de 2026.

### Inferences
- Réglage « qui peut m'ajouter à un groupe » (tous / contacts / personne, avec invitation à accepter) est la base attendue.

### Gaps
- Limites de taille de groupe et contrôles d'administration par appli : non trouvés.

## 3. Appels

### Takeaway
Rien de sourcé sur « appels relayés » ou « silence des inconnus » dans cette session.

### Cited Findings
- Delta Chat : appels audio/vidéo natifs en développement (encore derrière un réglage de débogage en mars 2026). — [Delta Chat via HN reader](https://hn.jakechampion.name/reader/https://delta.chat/en/2026-03-31-zero)
- Proton Meet : chiffrement MLS (vidéo, audio, chat, partage d'écran), invités sans compte, 50 participants, 1 h en gratuit (sources en désaccord sur la disponibilité). — [Android Authority](https://www.androidauthority.com/proton-workspace-and-meet-launched-3653420) ; [TechRadar](https://techradar.com/pro/privacy-shouldnt-be-an-optional-extra-it-should-be-the-default-for-every-conversation-proton-unveils-security-first-alternative-to-microsoft-365-and-google-workspace)

### Inferences
- Le réglage Signal « toujours relayer les appels » (masquage d'IP) existe d'après mes connaissances antérieures, non reconfirmé en 2026 : à vérifier avant de s'en servir comme exigence.

### Gaps
- Qui peut appeler, relais, silence des inconnus pour Signal, Threema, Olvid, SimpleX, Wire : non sourcé.

## 4. Verrouillage, mode panique, capture d'écran, clavier

### Takeaway
Signal vient de lier le blocage de capture d'écran à la protection contre les assistants IA (nov. 2026) ; SimpleX offre profils cachés, code d'accès et code d'autodestruction ; Threema a ajouté la prévention de capture sur iOS et protège la clé maître par le Keystore Android.

### Cited Findings
- Signal : verrouillage d'écran (code, mot de passe ou biométrie du téléphone, distinct du PIN Signal, délai réglable, verrouillage manuel depuis les notifications sur Android) ; absent de Signal Desktop. — [Signal support](https://support.signal.org/hc/articles/360007059572)
- Signal : « Sécurité d'écran » masque l'aperçu dans le sélecteur d'applications (écran bleu). — [Signal support](https://support.signal.org/hc/en-us/articles/360043469312-Screen-Security)
- Signal (nov. 2026, presse, pas de source primaire trouvée) : blocage des captures d'écran par défaut sur iOS pour empêcher l'IA du système (réglage « Bloquer Siri IA », pause de 10 min possible) ; sur Android, détection non fiable selon le fabricant ; impossible de façon fiable sur macOS. — [9to5Mac](https://9to5mac.com/2026/11/20/signal-now-blocks-screenshots-on-iphone-to-stop-siri-from-reading-your-chats/) ; [Digital Trends](https://digitaltrends.com/phones/signal-adds-screenshot-protections-to-stop-ai-agents-reading-chats) ; [Neoteo](https://www.neoteo.com/en/signals-ai-screenshot-blocking-differs-by-platform)
- Signal (mai 2025) : sous Windows, blocage des captures pour contrer Windows Recall. — [TechCrunch](https://techcrunch.com/2025/05/22/signals-new-windows-update-prevents-the-system-from-capturing-screenshots-of-chats)
- SimpleX : profils cachés (invisibles, sans notification tant que la phrase de passe n'est pas saisie) ; critique tierce : non chiffrés séparément et actifs en arrière-plan, d'où risque de corrélation temporelle. — [blog SimpleX v4.6](https://www.github.com/simplex-chat/simplex-chat/blob/stable/blog/20230328-simplex-chat-v4-6-hidden-profiles.md) ; [HackLiberty](https://opsec.hackliberty.org/opsec/simplexdeniablechats)
- SimpleX : codes d'accès et d'autodestruction (fiche Google Play, sans détail). — [Google Play](https://play.google.com/store/apps/details?id=chat.simplex.app)
- SimpleX 7.0.4 (3 oct. 2026) : sur Android, la puce sécurisée du téléphone protège la phrase de passe de la base (nouvelles installations). — [Forgejo releases](https://git.simplex.chat/simplex-chat/simplex-chat/releases)
- Threema : Android 6.0.4, clé maître protégée en plus par l'Android Keystore ; Threema Work : prévention des captures sur iOS (1er semestre 2026). — [changelog Threema](https://threema.com/en/changelog/threema-604-for-android) ; [feuille de route Work 2026](https://threema.com/en/blog/roadmap-for-threema-work-2026)

### Inferences
- Shhgone devrait offrir : verrou applicatif, masquage dans le sélecteur d'applications, blocage de capture (FLAG_SECURE / équivalent), code de contrainte ou d'effacement, clé de base protégée par le matériel. Le blocage de capture « par défaut » est une tendance Signal 2026.

### Gaps
- Clavier incognito, bouton panique, effacement à distance : non sourcés ici. Wickr, Session, Olvid : non trouvé.

## 5. Accusés, saisie, messages éphémères, suppression, édition, vue unique

### Takeaway
Seul le réglage par contact des accusés et de la saisie (Threema Work Android) est confirmé.

### Cited Findings
- Threema Work Android : réglages d'accusé de lecture et d'indicateur de saisie propres à chaque contact. — [changelog Threema Work](https://threema.com/en/changelog/threema-work-541k-for-android)
- Threema iOS 66 : refonte des icônes d'accord/désaccord en préparation des réactions emoji. — [changelog Threema iOS 66](https://threema.com/en/changelog/threema-66-for-ios)
- Briar : le client bureau n'a pas les messages éphémères ; ils existent sur Android. — [F-Droid](https://f-droid.org/en/packages/org.briarproject.briar.android/)

### Gaps
- Défauts d'éphémères, suppression pour tous, édition, vue unique : non sourcés pour toutes les applis.

## 6. Vérification de clés, appareils liés, sauvegardes, PIN, passkeys

### Takeaway
Signal : sauvegardes sécurisées (2025) puis sauvegardes locales chiffrées iOS/bureau avec restauration multiplateforme (sept. 2026). Element impose depuis avril 2026 des appareils vérifiés. Session prépare un appariement d'appareils vérifié.

### Cited Findings
- Signal : sauvegardes chiffrées de bout en bout optionnelles lancées en sept. 2025 ; sauvegardes locales sur iOS et bureau avec restauration inter-plateformes (30 sept. 2026) ; une clé de récupération déchiffre toutes les sauvegardes. — [Help Net Security](https://www.helpnetsecurity.com/2026/09/30/signal-encrypted-backups-ios-8-30/) (titre et extraits seulement)
- Element : depuis avril 2026, seuls les appareils vérifiés peuvent envoyer ou recevoir des messages chiffrés. — [blog Element](https://element.io/blog/tag/security) (extrait de recherche, sans lecture de la page)
- Wire : MLS + identité E2EI via certificat. — [Wire MLS](https://wire.com/en/messaging-layer-security)
- Threema Work : future sauvegarde standardisée multiplateforme annoncée. — [feuille de route Work 2026](https://threema.com/en/blog/roadmap-for-threema-work-2026)
- Delta Chat : profil par clé ; chiffrement obligatoire à venir (novembre 2026). — [AlternativeTo](https://alternativeto.net/news/2026/11/delta-chat-drops-unencrypted-email-adds-decentralized-onboarding-across-community-relays/)

### Gaps
- Numéros de sécurité / alertes de changement de clé, verrou d'inscription, multi-appareil par appli : non sourcés.

## 7. Post-quantique, protection des métadonnées, serveurs

### Takeaway
Signal a le triple ratchet SPQR (ML-KEM-768) depuis oct. 2025 ; Session prépare son protocole v2 (X-Wing) ; SimpleX et Threema (Ibex) n'ont pas de confirmation post-quantique ici ; MLS post-quantique encore en spécification (déc. 2026). Shhgone en MLS 0x004E est donc au niveau de Signal et devant Matrix, Wire et Olvid sur ce point (selon ces sources).

### Cited Findings
- Signal : SPQR (Sparse Post-Quantum Ratchet) à côté du Double Ratchet (triple ratchet), KEM ML-KEM-768 ; bascule future des sessions non-SPQR en archive. — [Signal blog SPQR](https://signal.org/blog/spqr/) ; [Schneier](https://www.schneier.com/blog/archives/2025/10/signals-post-quantum-cryptographic-implementation.html)
- Session protocole v2 : PFS par rotation de clés compte/appareil, hybride ML-KEM-768 + X25519 (X-Wing), spécification publiée, pas de date, v1 gardé au moins 6 mois avec indication de chiffrement plus faible (statut au 3 déc. 2025, non mis à jour). — [Session v2](https://getsession.org/session-protocol-v2) ; [Privacy Guides](https://www.privacyguides.org/news/2025/12/03/session-messenger-adds-pfs-pqe-and-other-improvements/)
- Threema Ibex (déc. 2022) : PFS entre clients quand le multi-appareil est désactivé ; preuve formelle en 2023. — [Threema Ibex](https://threema.com/en/blog/ibex) ; [Preuve](https://threema.com/en/blog/security-proof-ibex) ; [Livre blanc](https://threema.com/press-files/2_documentation/cryptography_whitepaper.pdf)
- Matrix/Element : vodozemac (classique) ; spécification MLS post-quantique encore en cours (11 déc. 2026), clés trop grosses pour de grands groupes. — [Privacy Guides](https://www.privacyguides.org/news/2026/12/11/post-quantum-specification-for-mls-encryption-in-the-works/)
- Olvid : prépublication ePrint 2026/1622 (MPI-SP et CISPA, soumise à ACM CCS 2026) : jugé non sûr selon des modèles modernes comme eCK, fuite de timing possible, revendications d'anonymat discutées ; pas de post-quantique mentionné. — [ePrint 2026/1622](https://eprint.iacr.org/2026/1622) (extrait de recherche ; à lire en entier avant de citer)
- SimpleX : audit Trail of Bits publié le 21 nov. 2026 ; la moitié des failles graves corrigées en 7.0.0 (juillet), le reste en 7.1. — [blog SimpleX](https://simplex.chat/blog/20261121-simplex-chat-security-audit-trail-of-bits-security-process.html)
- SimpleX : routage privé des messages pour masquer l'IP (optionnel, depuis la 5.8). — [APKMirror 5.8.1](https://www.apkmirror.com/?p=6532332)
- Delta Chat : Autocrypt v2 avec post-quantique depuis mai 2026, PFS prévue. — [AlternativeTo](https://alternativeto.net/news/2026/11/delta-chat-drops-unencrypted-email-adds-decentralized-onboarding-across-community-relays/)
- Proton Mail : chiffrement post-quantique lancé en mai 2026 (courrier, pas messagerie instantanée). — [Clubic](https://www.clubic.com/actualite-642988-proton-mail-introduit-le-chiffrement-post-quantique-pour-tous.html)

### Inferences
- Avance possible de Shhgone : MLS hybride X-Wing en production, boîtes anonymes par conversation, serveur aveugle ; à confronter à l'audit Olvid (anonymat, timing) pour éviter les mêmes critiques.
- Risque à surveiller : la spécification MLS post-quantique évolue ; 0x004E est une suite OpenMLS/hpke-rs, à revoir à chaque version.

### Gaps
- Scellement d'expéditeur (sealed sender) Signal en 2026, SimpleX PQ (double ratchet hybride, connaissance antérieure non reconfirmée) : non sourcés.

## 8. Applis disparues, hors périmètre ou sans messagerie

### Takeaway
Wickr Me est mort ; Proton n'a pas d'appli de messagerie instantanée confirmée (Meet seulement) ; Briar est en maintenance.

### Cited Findings
- Wickr Me (grand public) : inscriptions closes fin 2022, arrêt le 31 déc. 2023 ; AWS Wickr (entreprise) continue. — [Computerworld](https://www.computerworld.com/article/1615107/amazon-shuts-wickr-me-encrypted-messaging-service-enterprise-service-remains.html) ; [notes de version AWS](https://docs.aws.amazon.com/wickr/latest/userguide/release-notes.html) ; DÉPRÉCIÉ.
- Proton : Meet (MLS), Workspace, Lumo ; pas de messagerie instantanée confirmée. — [Proton feuille de route](https://proton.me/blog/2026-spring-summer-roadmaps)
- Briar : version 1.5.19 (13 juil. 2026) selon le site officiel ; un autre site montre 1.5.24 (30 oct. 2026), conflit non résolu ; un résumé tiers parle de mode maintenance (9 juil. 2026). — [briarproject.org](https://briarproject.org/) ; [APKMirror](https://www.apkmirror.com/apk/briar-project/briar/briar-1-5-15-release/)

### Gaps
- Nouveautés Threema 2026 hors changelogs (ex. « ID Shield » est une fonction Wire, pas Threema ; à ne pas confondre).
