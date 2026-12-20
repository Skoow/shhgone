# Foire aux questions Privixa

Vous avez une question avant de vous lancer ? Vous êtes utilisateur et quelque chose vous chiffonne ? Cette liste répond aux 35 questions qui reviennent le plus souvent.

Si votre question n'y est pas, écrivez à `support@privixa.app`.

Voir aussi : [Guide utilisateur complet](./USER_GUIDE.md) — [Privacy expliquée](./PRIVACY_EXPLAINED.md) — [Démarrage rapide](./QUICKSTART.md)

---

## Sommaire

- [Compte et identité](#compte-et-identité)
- [Vie privée et serveur](#vie-privée-et-serveur)
- [Sécurité quotidienne](#sécurité-quotidienne)
- [Récupération et appareils](#récupération-et-appareils)
- [Canaux et groupes](#canaux-et-groupes)
- [Appels et voice transformer](#appels-et-voice-transformer)
- [Wallet Bitcoin](#wallet-bitcoin)
- [Transparence et confiance](#transparence-et-confiance)

---

## Compte et identité

### 1. Faut-il un numéro de téléphone ou un email pour utiliser Privixa ?

Non. Aucun des deux. Vous choisissez un **pseudo** (par exemple `@alice_42`), c'est tout. Privixa génère vos clés cryptographiques sur votre appareil — rien n'est envoyé.

### 2. Privixa peut-il lire mes messages ?

Non. Les messages sont chiffrés **sur votre téléphone** avant d'être envoyés et déchiffrés **uniquement** sur celui du destinataire. Le serveur Privixa ne voit que du contenu chiffré qu'il est incapable de lire. C'est ce qu'on appelle le **chiffrement de bout en bout** (E2EE).

Même nous, l'équipe Privixa, nous ne pouvons pas lire vos messages. C'est garanti par les mathématiques de la cryptographie, pas par notre bonne volonté.

### 3. Le serveur connaît-il mes contacts ?

Non. Grâce à une technique appelée **Sealed Sender**, le serveur sait juste qu'« un message est envoyé vers Bob », **sans savoir** qu'Alice en est l'expéditrice. Le carnet de contacts reste sur votre appareil.

### 4. Comment supprimer mon compte définitivement ?

`Paramètres` → `Compte` → `Supprimer mon compte`. Confirmation par code d'accès.

Effets immédiats :

- Votre pseudo est libéré (réutilisable par quelqu'un d'autre après 30 jours).
- Vos clés sont effacées du serveur.
- Vos contacts voient votre profil comme « Compte supprimé ».

Comme Privixa ne stocke pas vos messages côté serveur, il n'y a rien d'autre à effacer.

### 5. Que se passe-t-il si je veux changer de pseudo ?

`Paramètres` → `Mon profil` → `Modifier le pseudo`. Possible une fois tous les 30 jours. Vos contacts sont notifiés automatiquement du changement (« @alice_42 est maintenant @alice »).

### 6. Puis-je avoir plusieurs comptes sur le même téléphone ?

Pas dans la V1. Une seule identité Privixa par installation. La V2 prévoit un système de profils multiples.

---

## Vie privée et serveur

### 7. Privixa peut-il être obligé de remettre mes données à un gouvernement ?

Légalement, oui — toute société peut recevoir une réquisition. **En pratique, nous n'avons rien à donner.** Pas de numéro, pas d'email, pas d'historique de messages en clair, pas de log de qui parle à qui (grâce au Sealed Sender). Si nous sommes subpoena, nous remettons ce que nous avons : des messages chiffrés que nous ne pouvons pas lire et qui ne sont attribués à personne.

C'est ce qu'on appelle *privacy by design* (par conception) plutôt que *privacy by policy* (par promesse).

### 8. Qu'est-ce que le warrant canary ?

Un **warrant canary** est une déclaration publique, signée cryptographiquement (Ed25519), publiée **chaque jour** sur `https://privixa.app/canary`, qui dit en substance : *« À ce jour, nous n'avons reçu aucune injonction secrète de la part d'un gouvernement, ni d'ordre de bâillon (gag order). »*

Si un jour la déclaration **disparaît** ou n'est plus mise à jour, cela signale aux utilisateurs avertis que quelque chose se passe — sans que nous ayons besoin de violer un éventuel ordre de bâillon (puisque nous ne disons rien, juste, nous arrêtons de dire que tout va bien). Votre app détecte automatiquement l'expiration du canary et vous prévient.

### 9. Quels logs Privixa garde-t-il sur ses serveurs ?

Strict minimum technique pour faire fonctionner le service :

- Horodatage et taille des paquets (pour facturer la bande passante / détecter les abus).
- Adresse IP de connexion (gardée moins de 7 jours, agrégée pour la sécurité du réseau).

**Pas gardé** : qui parle à qui, contenu des messages, métadonnées sensibles, géolocalisation, historique d'appel détaillé.

### 10. Privixa utilise-t-il Google ou Apple pour les notifications push ?

Oui, partiellement, et c'est une transparence importante. Pour qu'une notification arrive sur iPhone, elle doit passer par APNS (Apple). Sur Android, par FCM (Google).

Mais : la notification que nous envoyons à Apple/Google est **vide de contenu**. Elle dit juste « réveille l'app Privixa ». Le contenu chiffré est récupéré ensuite via la connexion directe au relais Privixa. Apple et Google **ne voient ni qui est l'expéditeur, ni le contenu, ni le destinataire** au niveau métadonnée message.

### 11. Privixa est-il open source ?

Oui. Code disponible sur `github.com/skoow/privixa`. Vous pouvez compiler vous-même, auditer, contribuer. Voir [CONTRIBUTING.md](../CONTRIBUTING.md).

### 12. Puis-je héberger mon propre serveur Privixa ?

Oui. Le code serveur (Go + PostgreSQL) est open source. Lancement en 5 minutes via Docker Compose. Voir [docs/SELF_HOSTED_RELAY.md](./SELF_HOSTED_RELAY.md). Votre relais sera validé automatiquement par notre primaire via 12 vérifications cryptographiques avant d'intégrer le réseau.

---

## Sécurité quotidienne

### 13. Comment activer Face ID / Touch ID ?

`Paramètres` → `Sécurité` → `Verrouillage de l'app` → activez `Face ID / Touch ID`. Sur Android : `Empreinte digitale` ou `Reconnaissance faciale` selon le constructeur.

Vous pouvez aussi choisir le délai d'inactivité avant verrouillage automatique (immédiat, 1 min, 5 min, 1 h, jamais).

### 14. Quelqu'un peut-il voir mes messages si on me vole mon téléphone ?

Si le voleur ne connaît ni votre code d'accès ni votre Face ID, **non**. L'app est verrouillée. Les données sont chiffrées au repos (SQLCipher AES-256, niveau bancaire).

Si vous craignez une contrainte physique, activez le **code de contrainte (duress)** : un second code d'accès qui ouvre une session **factice** vide. Voir [USER_GUIDE.md → Account lock duress](./USER_GUIDE.md#account-lock-duress).

### 15. Comment vérifier qu'un contact est vraiment qui il prétend être ?

Utilisez la **vérification par liste de mots PGP**. Ouvrez le profil du contact → `Vérifier l'identité` → vous voyez 6 mots simples (par exemple `bracket consensus klaxon mosquito newborn pacific`). Appelez votre contact (sur n'importe quel canal raisonnablement digne de confiance) et lisez les mots à voix haute. Si les 6 mots correspondent **dans le même ordre**, l'identité est vérifiée. Sinon, alerte.

Voir [USER_GUIDE.md → Vérifier un contact par mots PGP](./USER_GUIDE.md#vérifier-un-contact-par-mots-pgp).

### 16. Comment fonctionne la détection de capture d'écran ?

Quand un participant à une conversation prend une capture d'écran, tous les autres reçoivent une notification : `🚨 @alice a fait une capture d'écran`. C'est un signal de dissuasion, pas un blocage technique (impossible à 100 % au niveau OS sur la plupart des téléphones).

### 17. Quelqu'un m'envoie des demandes de contact non désirées. Que faire ?

Refusez ses demandes. Si la personne insiste, après **3 refus**, Privixa bloque automatiquement ses nouvelles demandes pour 30 jours. Vous pouvez aussi la bloquer manuellement (`Profil` → `Bloquer`), elle ne pourra plus vous écrire du tout — et ne saura pas qu'elle est bloquée.

### 18. Privixa protège-t-il contre la « revenge porn » ?

Partiellement, par une astuce d'**empreinte d'image** locale. Quand vous recevez une image intime, votre appareil calcule une empreinte. Si plus tard la **même image** est sur le point d'être transférée (par vous ou un autre utilisateur Privixa), un avertissement s'affiche : *« Cette image a déjà été partagée. Êtes-vous sûr ? »*

L'empreinte reste **locale et anonyme** — Privixa ne sait pas que c'est intime. Ce n'est pas une garantie absolue (l'expéditeur initial peut toujours fuiter par capture d'écran), mais c'est un garde-fou réel contre la re-diffusion.

---

## Récupération et appareils

### 19. Et si je perds mon téléphone ?

Vous avez **deux choses à avoir mises de côté** au préalable :

1. Votre **fichier `.privixa`** (exporté lors de la création de votre compte).
2. Votre **code à 12 caractères** (noté sur papier).

Sur votre nouveau téléphone : installez Privixa → `J'ai déjà un compte` → `Restaurer` → importez le `.privixa` → entrez le code. Votre identité, contacts et wallet sont restaurés.

**Si vous n'avez ni l'un ni l'autre** : malheureusement, votre compte est définitivement perdu. C'est le prix à payer pour qu'aucune entreprise (Privixa incluse) ne puisse récupérer votre compte à votre place — donc qu'aucune entreprise ne puisse non plus le récupérer pour un tiers (police, hacker, ex-conjoint manipulateur, etc.).

C'est pourquoi nous insistons **lourdement** sur l'export du fichier `.privixa` au moment de la création.

### 20. Mon fichier `.privixa` marche-t-il sur Android si je l'ai créé sur iPhone (et inversement) ?

Oui, parfaitement. Le format `.privixa v5` est **cross-platform**. Vous pouvez créer votre compte sur iPhone, le sauvegarder, puis le restaurer sur Android (et inversement). Idem entre deux iPhones, deux Android, etc.

### 21. Mes messages sont-ils sauvegardés dans le fichier `.privixa` ?

**Non**. Le fichier contient votre **identité** et votre **wallet**, pas l'historique des messages. Privixa ne stocke pas vos messages côté serveur (par design pour la vie privée), donc il n'y a rien à restaurer à ce niveau.

Pour conserver vos messages d'un appareil à l'autre, **liez les deux appareils via `LinkDevice`** (voir question suivante) — les nouveaux messages arrivent alors sur les deux.

### 22. Comment utiliser Privixa sur mon iPhone ET mon iPad ?

Sur l'iPhone : `Paramètres` → `Appareils` → `Lier un nouvel appareil` → un QR apparaît.
Sur l'iPad : installez Privixa → `J'ai déjà un compte` → `Lier à un compte existant` → scannez le QR.

Les deux appareils reçoivent les nouveaux messages. Vous pouvez révoquer un appareil à tout moment.

### 23. Combien d'appareils puis-je lier ?

Le store local supporte jusqu'à 50 appareils par compte. Pour limiter votre surface d'attaque, nous vous recommandons de ne pas dépasser 5 appareils actifs et de révoquer immédiatement tout appareil perdu ou volé.

---

## Canaux et groupes

### 24. Combien d'abonnés max sur un canal ?

**Illimité**. C'est une différence majeure avec Signal (qui n'a pas de canaux) ou WhatsApp (qui plafonnait longtemps les groupes). Tout en restant chiffré bout en bout.

### 25. Quelle différence entre canal **public** et **privé** ?

| Public | Privé |
|---|---|
| Apparaît dans la recherche | Invisible dans la recherche |
| Lien partageable librement | Accès uniquement sur invitation |
| Idéal pour un créateur, une newsletter, un média | Idéal pour une équipe, un cercle restreint |

Dans les deux cas : **contenu chiffré bout en bout**. Même un canal « public » n'est pas lisible par le serveur.

### 26. Qu'est-ce qu'un lien d'invitation à **usage unique** ?

C'est un lien qui devient **invalide après la première utilisation**. Pratique pour inviter une personne précise sans risquer que le lien soit re-partagé. Vous pouvez aussi créer un **lien multi-usage avec compteur** (par exemple « 10 utilisations max »).

### 27. Combien de personnes dans un appel de groupe ?

Entre **3 et 12 personnes**. L'architecture est en **mesh** (chacun est connecté en direct à chaque autre, pas via un serveur central qui pourrait être un point de capture). Au-delà de 12, la qualité se dégrade trop (chaque participant doit envoyer son flux à 11 autres en simultané).

Pour des audiences plus larges, utilisez plutôt un **canal**.

---

## Appels et voice transformer

### 28. Le voice transformer marche-t-il pendant un appel en temps réel ?

**Oui**. La latence ajoutée est d'environ **30-40 ms**, imperceptible. Vous pouvez aussi changer d'effet en cours d'appel ou le désactiver à la volée.

Le traitement DSP (Digital Signal Processing) est **100 % local sur votre appareil**. Ni Privixa, ni Apple, ni votre interlocuteur ne reçoivent votre voix originale.

### 29. Combien d'effets vocaux sont disponibles ?

**9 effets** : homme grave, femme aiguë, enfant, robot, anonyme, chuchotement, monstre, voix masculine, voix féminine.

### 30. Mes appels sont-ils enregistrés quelque part ?

**Non**. Privixa n'enregistre rien (techniquement impossible, le flux est chiffré bout en bout via DTLS-SRTP). Votre interlocuteur **peut** enregistrer de son côté avec un logiciel externe — comme avec n'importe quel appel téléphonique. Faites confiance à votre interlocuteur autant que vous lui faisiez confiance dans la vraie vie.

---

## Wallet Bitcoin

### 31. Le wallet Privixa est-il sûr ? Mes Bitcoins sont-ils en sécurité ?

Oui. Le wallet utilise **BitcoinDevKit** (audit Trail of Bits 2023) pour les transactions on-chain et **Breez SDK** pour Lightning (audit Trail of Bits 2023). Vos clés privées sont stockées dans le **Secure Enclave** de votre iPhone ou le **Keystore TEE** Android — **jamais sur les serveurs Privixa**.

Si Privixa disparaissait demain, vos Bitcoins resteraient à vous : il suffit de restaurer votre fichier `.privixa` dans n'importe quel wallet compatible BIP-39 / BIP-84.

### 32. Comment partager mon adresse Bitcoin sans révéler mon identité ?

Privixa génère une **nouvelle adresse à chaque fois** que vous appuyez sur `Recevoir` (bonne pratique de confidentialité Bitcoin). Vous pouvez partager le QR ou l'adresse `bc1q...` sans que cela révèle votre pseudo Privixa, votre nom, ou aucune autre information personnelle.

Si l'expéditeur est sur Privixa, vous pouvez aussi utiliser le **transfert intra-chat** : ouvrez la conversation, trombone → `Bitcoin` → montant → envoyer. Aucune adresse échangée publiquement.

### 33. Lightning, c'est quoi exactement ?

Lightning Network est un **deuxième réseau** construit au-dessus de Bitcoin pour rendre les paiements **instantanés** et **quasi-gratuits** (quelques centimes de frais maximum, généralement moins d'un cent). Idéal pour les petits montants. Pour les gros montants ou les transferts importants, restez sur du Bitcoin on-chain.

Avec Privixa, vous n'avez pas besoin de comprendre Lightning techniquement : appuyez sur `Envoyer`, collez une invoice Lightning (chaîne `lnbc...`) ou scannez un QR. Confirmation. C'est tout.

### 34. Quand le wallet Monero sera-t-il disponible ?

V1.1, Q3 2026. Monero est une crypto-monnaie qui offre une **confidentialité supplémentaire** (les montants et destinataires sont cryptographiquement cachés sur la blockchain elle-même, contrairement à Bitcoin où tout est public). L'intégration utilise MyMonero Core (héritage du wallet officiel).

---

## Transparence et confiance

### 35. Comment Privixa gagne-t-il de l'argent si l'app est gratuite ?

Modèle freemium opt-in (à venir) :

- L'app et toutes les fonctions de communication restent **gratuites à vie**.
- Pas de pub, pas de tracking, pas de vente de données (techniquement impossible — nous n'en avons pas).
- Revenus futurs prévus : abonnements *premium* (stockage media étendu, comptes professionnels, fonctionnalités avancées), licences enterprise pour relais privés d'organisations.

### 36. Quelle différence avec Signal ?

Signal est l'autre messagerie sérieuse en matière de privacy. Privixa fait **tout ce que Signal fait** (E2EE, Sealed Sender, appels chiffrés) et **plus** :

- Pas de numéro de téléphone requis (Signal exige toujours un numéro).
- Canaux broadcast E2EE illimités (Signal n'a pas de canaux).
- Voice transformer 9 effets en temps réel (inédit).
- Traduction inline 100 % on-device (inédit).
- Wallet Bitcoin natif **vraiment audité** (Signal MobileCoin a été un échec public).
- Warrant canary signé Ed25519 quotidien (vs historique seul chez Signal).
- Relais auto-hébergeables (Signal est centralisé).
- Code de contrainte (duress) avec faux compte.

Voir le tableau comparatif détaillé sur [privixa.app/#comparison](https://privixa.app/#comparison).

### 37. Privixa est-il audité ?

La couche **crypto** repose à 85 % sur des bibliothèques tier-1 déjà auditées par Trail of Bits, NCC Group, Cryspen, OSTIF (libsignal, BitcoinDevKit, Breez SDK, BouncyCastle, libsodium, SQLCipher, etc.). Un audit externe ciblé sur les ~15 % spécifiques à Privixa est planifié pré-launch grand public (Trail of Bits, ~25 k€). Cible 97 % d'ici la V2.0.

Détails : [docs/audit/](./audit/) sur le dépôt GitHub.

### 38. Pourquoi puis-je voir un Proof-of-Work au démarrage ?

Pour empêcher la création massive de faux comptes par des bots (puisque Privixa n'utilise pas de SMS comme barrière). Votre appareil résout un petit défi mathématique (environ 1 seconde de calcul CPU, totalement invisible — **pas de captcha à cliquer**). Coût négligeable pour un humain, prohibitif pour un spammeur qui essaierait des milliers d'inscriptions.

100 % local, aucun service tiers (Google reCAPTCHA, Cloudflare Turnstile, etc.) impliqué.

---

## Vous ne trouvez pas votre réponse ?

- Lisez le [guide utilisateur complet](./USER_GUIDE.md).
- Lisez [pourquoi Privixa est vraiment privé](./PRIVACY_EXPLAINED.md).
- Écrivez à `support@privixa.app` (chiffré si vous écrivez depuis Privixa).
- Pour un bug ou un problème de sécurité : `security@privixa.app` (PGP key sur la page de sécurité).
