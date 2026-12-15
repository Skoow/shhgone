# « C'est bien toi ? » : analyse complète (15 décembre 2026)

Statut : **analyse, à présenter au propriétaire**. Rien n'est décidé ni codé.
Sources : conception `docs/conception/specs/2026-12-14-messagerie-design.md` (§5 identité, §6 annuaire et contacts,
§9 bis options, §12 bis « Changement de clé d'un contact ») ; recherche `docs/recherche/Confidentialité et fonctions
phares.md` (fonction 2 et signalement « secret MLS qui change ») ; décisions de `docs/suivi/2026-12-14-liste-a-faire.md`
(appels de mes contacts seulement, alerte arnaque par règles sur le téléphone, « Tout effacer » depuis le site).

## En bref

- Le but : qu'un proche ne puisse pas être imité, par un appel, un SMS, WhatsApp ou un faux compte Shhgone.
- **Dans Shhgone, l'imitation d'un contact existant est déjà presque impossible.** Il n'y a pas de numéro à
  falsifier, et chaque message ou appel d'un contact est signé par la clé de son compte. Le vrai danger dans
  Shhgone, c'est le **faux compte** qui ressemble au vrai, et le **téléphone volé**.
- **Hors de Shhgone** (téléphone, SMS, WhatsApp), Shhgone ne voit rien et ne doit rien voir. Il sert alors de
  **canal de confiance** : on vérifie dans Shhgone ce qu'on entend ailleurs.
- Proposition : **un seul bouton « C'est bien toi ? »** sur la fiche de chaque contact, joignable depuis la
  conversation, l'appel et les alertes. Il fait trois choses d'un coup : proposer de **rappeler dans Shhgone**,
  **envoyer la question au vrai compte** du contact, et **demander ses mots** à la personne qui parle.
- **Aucun réglage, rien à l'inscription.** Tout marche pour chaque contact dès qu'il est accepté. Gratuit.
- Deux pièges trouvés, à corriger dès la conception : l'**attaque en relais** (deux imposteurs à la fois) et la
  **confusion avec le code de sécurité**, qui n'est pas secret (voir §4).

## Réponse à la question du propriétaire : « son code est le même que le nôtre ? »

Oui, et c'est exactement le but. Voici pourquoi.

Le jour où Hugo et sa mère deviennent contacts, leurs deux téléphones reçoivent **la même clé secrète**. Personne
d'autre ne l'a, pas même notre serveur. Cette clé fait afficher **les mêmes mots** sur les deux téléphones, par
exemple « tulipe · orage · violon ». Les mots changent toutes les deux minutes.

Comparez avec deux montres réglées ensemble : si l'autre lit l'heure de sa montre et qu'elle est la même que la
vôtre, c'est qu'il a la bonne montre. Un imposteur n'a pas la montre. Il ne peut que deviner, et il n'a qu'une
chance sur plusieurs milliards.

**Rien n'est envoyé.** Chaque téléphone calcule les mots seul, avec l'heure. C'est pour ça que ça marche aussi sans
réseau, et que le serveur n'apprend rien.

**La règle d'or : c'est lui qui lit, pas vous.** Si la mère lit ses mots en premier (« C'est bien tulipe orage
violon ? »), l'imposteur répond « oui » et il a gagné. L'écran doit donc cacher les mots de la mère tant que
l'autre ne les a pas dits (§5).

**La question est autre chose.** Le bouton « C'est bien toi ? » envoie aussi une question, mais **pas à la
personne qui appelle** : au **vrai compte Shhgone de Hugo**, celui de la conversation qui existe déjà. Si
l'appelant est un imposteur, le vrai Hugo reçoit « Ta mère vérifie que c'est toi qui lui parles » et répond
« Ce n'est pas moi ». La mère voit aussitôt l'alerte.

## 1. Les scénarios de menace

Probabilité en France en 2026 : **estimation**, pas une mesure. Les chiffres sourcés sont dans la recherche
« Confidentialité et fonctions phares » (Hiya : un tiers des personnes interrogées, dont en France, ont rencontré
une fraude par voix synthétique en 2024). L'arnaque « Coucou maman, j'ai changé de numéro » est largement signalée
en France depuis 2022 (à sourcer avant toute communication publique).

| # | Scénario | Comment ça marche | Ce que voit la victime | Probabilité |
|---|---|---|---|---|
| S1 | **Faux compte Shhgone**, même nom et même photo | L'escroc crée un compte « hugo.l » ou « Hugo L. », copie la photo de Hugo (prise sur Instagram) et envoie une demande de contact | Une demande de « Hugo » avec sa photo | **Moyenne à haute** dès que Shhgone aura des utilisateurs : c'est l'attaque la moins chère |
| S2 | **Nouvelle clé** pour un pseudo connu | Hugo a supprimé son compte, l'escroc reprend son pseudo 30 jours après ; ou un serveur malveillant donne une fausse clé lors du premier contact | Une demande ou une conversation avec le bon pseudo | **Faible** (pseudo bloqué 30 jours ; serveur malveillant = attaque rare) |
| S3 | **Téléphone volé ou piraté** du vrai proche | Le voleur ouvre Shhgone (téléphone déverrouillé, ou code du téléphone connu) et écrit « envoie-moi 300 € » | Un vrai message du vrai compte de Hugo | **Faible à moyenne** (vols à l'arraché fréquents en ville ; il faut le téléphone ouvert) |
| S4 | **Appel avec le vrai numéro affiché** | L'escroc falsifie le numéro de Hugo, voix clonée : « Maman, j'ai un accident » | Son téléphone affiche « Hugo », la voix est celle de Hugo | **Moyenne**. La France authentifie les numéros fixes depuis fin 2024 (mécanisme « MAN ») ; les mobiles et les appels de l'étranger restent un trou (à vérifier) |
| S5 | **Numéro inconnu, « nouveau téléphone »** (appel, SMS, WhatsApp) | « Coucou maman, j'ai cassé mon téléphone, c'est mon nouveau numéro, je dois payer une facture » | Un numéro inconnu, un ton familier, parfois une voix clonée en vocal | **Haute** : c'est l'arnaque la plus courante |
| S6 | **Deepfake voix ou vidéo en direct** | Voix clonée à partir de 3 secondes d'une vidéo publique ; visio WhatsApp avec un visage animé | Une voix ou un visage qui semblent vrais | **Moyenne et en hausse**. Dans Shhgone, seulement si le compte est volé (S3) : un appel Shhgone vient forcément du compte du contact |
| S7 | **Quelqu'un qui connaît la victime** (ex, proche) | Il connaît les souvenirs, les surnoms, parfois le mot de famille, parfois le code du téléphone | Des détails que « seul Hugo connaît » | **Faible** pour l'arnaque à l'argent, **réelle** dans les violences conjugales (surveillance, manipulation) |
| S8 | **Arnaque commencée ailleurs**, puis passée sur Shhgone | Rencontre, placement, faux recruteur : « Parlons sur Shhgone, c'est plus sûr », puis demande d'argent. Variante : le faux Hugo de WhatsApp dit « ajoute mon nouveau Shhgone » | Un nouveau contact poli, patient, qui inspire confiance | **Moyenne**. Les escrocs aiment les apps chiffrées : elles rassurent la victime |
| S9 | **Relais (trouvé ici)** | L'escroc appelle la mère en se faisant passer pour Hugo, **et** Hugo en se faisant passer pour la mère : « Hugo, lis-moi tes mots Shhgone. » Il répète les mots à la mère | Hugo lit ses mots ; la mère les entend | **Faible** (deux voix clonées, deux appels en même temps), mais c'est la seule attaque qui trompe les mots |
| S10 | **Faux support Shhgone (trouvé ici)** | « Ici le service Shhgone, lisez-moi vos mots pour vérifier votre compte » | Un appel ou un message « officiel » | **Moyenne** (même ruse que les faux supports Signal en mai 2026) |

## 2. Ce que Shhgone garantit déjà par construction

- **Pas de numéro.** On ne peut pas falsifier un numéro Shhgone : il n'y en a pas.
- **Un compte = une clé.** Chaque compte a une clé d'identité gardée dans son coffre. Chaque message et chaque
  appel d'une conversation est signé par une clé d'appareil certifiée par cette clé (§5 de la conception).
- **Le contact est attaché à la clé, pas au nom.** La liste des contacts, dans le coffre, retient la clé de Hugo.
  Un autre compte, même avec le même nom et la même photo, a une autre clé : c'est **un autre contact**, il arrive
  par une **demande**, jamais dans la conversation de Hugo.
- **Appels de mes contacts seulement (toujours).** Un inconnu ne peut pas appeler dans Shhgone.
- **Changer de téléphone ne change pas la clé.** Le vrai Hugo garde son compte avec sa passkey ou sa clé de
  récupération. Dans Shhgone, « j'ai perdu mon téléphone, voici mon nouveau compte » est donc **suspect par nature**.
- **QR en personne = « vérifié ».** Même un serveur malveillant ne peut pas glisser une fausse clé entre deux
  contacts vérifiés.
- **Pseudo vérifié par le serveur** (entrée d'annuaire signée) et **pseudo bloqué 30 jours** après libération.

**Donc impossible dans Shhgone** : écrire ou appeler dans la conversation de Hugo sans son téléphone ou son coffre ;
afficher un faux appelant ; S4 et S5 tels quels.
**Encore possible dans Shhgone** : S1 (faux compte qui ressemble), S2 (rare), S3 (compte volé), S8 (inconnu qui
inspire confiance), S10.

## 3. Les mécanismes, un par un

Légende : **Oui** = l'arnaque échoue ; **Partiel** = aide mais ne suffit pas ; **Non** = ne protège pas.

### (a) Avertissements automatiques au premier message

Règles simples sur le téléphone, sans IA, sans rien envoyer (décision « alerte arnaque » du 14 décembre).
Déclencheurs proposés :

1. **Nom ou photo qui ressemble à un contact** : le nom affiché ou le pseudo d'une demande ressemble à celui d'un
   contact (majuscules, accents, chiffres à la place de lettres, lettres d'autres alphabets qui se ressemblent :
   méthode Unicode « confusables »). Photo : on ne compare pas les images (lourd, peu fiable) ; on **ne montre pas
   la photo** d'une demande qui ressemble à un contact.
2. **Contact jamais vérifié** qui demande de l'argent, un code, une carte, un IBAN, un lien, ou dit « nouveau
   numéro », « nouveau compte », « perdu mon téléphone », « urgent ».
3. **Nouvelle clé** pour un contact connu (S2).
4. **Compte tout neuf** (moins de 30 jours) : seulement si l'entrée d'annuaire signée porte un mois de création
   (ajout à décider, voir §6).

| Scénario | Résultat | Pourquoi |
|---|---|---|
| S1 faux compte | **Oui**, si la victime lit l'alerte | La ressemblance se voit sur la demande, avant d'accepter |
| S2 nouvelle clé | **Partiel** | La décision actuelle est une ligne discrète (voir §4) |
| S3 téléphone volé | **Partiel** | La règle « argent » s'affiche aussi pour un contact vérifié, plus douce ; ne prouve rien |
| S4, S5, S6 hors Shhgone | **Non** | Shhgone ne voit pas les appels, SMS ni WhatsApp, et ne doit pas les voir |
| S7 proche | **Non** | Il écrit depuis son vrai compte |
| S8 commencé ailleurs | **Partiel** | La règle argent/lien s'affiche ; mais un inconnu reste un inconnu |
| S9, S10 | **Non** | Ils n'écrivent pas dans Shhgone |

### (b) Les mots partagés qui changent

Même clé secrète sur les deux téléphones, mots recalculés toutes les deux minutes, rien n'est envoyé.
Côté technique (pour la conception) : un secret par paire de contacts, dérivé **une seule fois** à l'acceptation du
contact (exporteur MLS de la conversation à deux, puis HKDF avec une étiquette propre), rangé dans la fiche du
contact du coffre. Il ne change donc pas avec les renouvellements de clés MLS (correction déjà signalée dans la
recherche), et il suit le changement de téléphone. Contact ajouté par QR : on mêle aussi le secret du QR, ce qui
rend les mots sûrs même face à un serveur malveillant. Mots : HMAC-SHA-256 (RustCrypto) sur le numéro de période,
trois mots tirés d'une liste de 2 048 mots, période courante et précédente acceptées. Vecteurs de test communs.

| Scénario | Résultat | Pourquoi |
|---|---|---|
| S1 faux compte | **Oui** | Le faux compte n'a pas la clé secrète de la vraie paire |
| S2 nouvelle clé | **Oui** | Nouvelle clé = nouveau contact = pas les anciens mots |
| S3 téléphone volé | **Non**, sauf verrou | Le voleur a les mots. D'où : Face ID ou empreinte exigés pour les afficher |
| S4 numéro falsifié | **Oui** | L'escroc a le numéro et la voix, pas les mots |
| S5 « nouveau téléphone » | **Oui**, si la victime pense à demander | « Dis-moi tes mots Shhgone » ; l'escroc invente une excuse |
| S6 deepfake | **Oui** | La voix ne donne pas les mots |
| S7 proche | **Oui**, sauf accès au téléphone | Il ne connaît pas les mots |
| S8 commencé ailleurs | **Non** | Il n'y a pas de « vrai » contact à comparer |
| S9 relais | **Non** | Le vrai Hugo lit ses mots au faux appelant |
| S10 faux support | **Sans objet** | Les mots ne servent qu'avec ce contact précis ; les lire au faux support n'ouvre rien, sauf en relais |

### (c) La question envoyée au vrai compte

« Ta mère vérifie que c'est toi qui lui parles. Est-ce toi qui l'appelles ou lui écris en ce moment ? »
Envoyée dans la **conversation existante** de Hugo, donc à son vrai compte. Un message chiffré comme un autre.

| Scénario | Résultat | Pourquoi |
|---|---|---|
| S1 faux compte | **Oui** | La question va au vrai Hugo, qui répond « Ce n'est pas moi » |
| S2 nouvelle clé | **Oui** | Idem, vers l'ancienne conversation |
| S3 téléphone volé | **Non** | Le voleur répond « C'est moi ». D'où : Face ID exigé pour répondre |
| S4, S5, S6 | **Oui**, si Hugo a du réseau | Réponse « Ce n'est pas moi » en quelques secondes. Pas de réponse : ne prouve rien |
| S7 proche | **Oui** | Le vrai Hugo dit non |
| S8 commencé ailleurs | **Non** | Pas de vrai compte à interroger |
| S9 relais | **Partiel** | Si la question demande « est-ce **toi** qui as appelé ? », Hugo, appelé par la fausse mère, répond non. Sinon il dit oui |
| S10 faux support | **Sans objet** | |

**Point fort** : un « **Non** » est une preuve très solide. Un « **Oui** » l'est moins (téléphone volé, relais).
L'écran doit refléter cette différence.

### (d) Le mot de famille

Un mot choisi ensemble, en personne, jamais écrit dans une app (conseil d'ESET et de Scientific American).

| Scénario | Résultat | Pourquoi |
|---|---|---|
| S1, S2, S4, S5, S6 | **Oui** | L'escroc ne le connaît pas |
| S3 téléphone volé | **Oui** | C'est le seul mécanisme qui résiste au voleur : le mot est dans la tête |
| S7 proche | **Non** | L'ex le connaît souvent |
| S8 | **Non** | |
| S9 relais | **Partiel** | Hugo le dira à la fausse mère s'il ne se méfie pas |

Limites : demande une **mise en place** (contraire à « zéro réglage »), s'oublie, ne change jamais, souvent trop
facile (« le nom du chien »). **Shhgone ne doit pas le stocker** (sinon il devient un mot de plus dans le téléphone
volé). Proposition : un simple conseil dans le « i », pas une fonction.

### (e) Meilleures idées trouvées

1. **« Rappeler dans Shhgone »** : la parade la plus simple et la plus forte. Raccrocher et rappeler Hugo par un appel
   Shhgone, qui arrive forcément sur son vrai compte. Marche contre S1, S2, S4, S5, S6, S7, S9. Échoue si Hugo ne
   répond pas (l'escroc dit toujours « je ne peux pas parler ») et contre S3.
2. **Toujours afficher le nom que j'ai enregistré**, jamais le nom choisi par l'autre, pour un contact accepté
   (comme le carnet du téléphone). Une demande montre le pseudo vérifié en grand et le nom choisi en petit.
3. **« Hugo a toujours son compte »** : quand une demande ressemble à un contact, l'écran le dit et propose
   « Demander à Hugo ». C'est la réponse directe à « j'ai perdu mon téléphone » : dans Shhgone, on ne perd pas son compte.
4. **Couper le voleur** : le vrai Hugo se reconnecte sur un nouveau téléphone (un seul appareil par compte) ou utilise
   « Tout effacer » depuis le site avec sa clé de récupération. Le téléphone volé perd l'accès. Le dire dans le « i »
   de S3.
5. **Écartées** : détecter une voix clonée (peu fiable, demande une IA ou un tiers) ; lire les appels et SMS du
   téléphone pour repérer les numéros (permissions intrusives, refusées par Apple, contraire au « serveur ne voit
   rien » dans l'esprit) ; « contacts en commun » à la Signal (il faudrait révéler une partie du carnet).

### Tableau d'ensemble

| | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 |
|---|---|---|---|---|---|---|---|---|---|
| (a) Avertissements | Oui | Partiel | Partiel | Non | Non | Non | Non | Partiel | Non |
| (b) Mots | Oui | Oui | Non* | Oui | Oui | Oui | Oui | Non | Non |
| (c) Question | Oui | Oui | Non* | Oui | Oui | Oui | Oui | Non | Partiel |
| (d) Mot de famille | Oui | Oui | Oui | Oui | Oui | Oui | Non | Non | Partiel |
| Rappeler dans Shhgone | Oui | Oui | Non | Oui | Oui | Oui | Oui | Non | Oui |

\* « Partiel » si Face ID ou empreinte est exigé pour afficher les mots et répondre.

**Aucun mécanisme ne protège contre S8** (un inconnu n'a pas de « vrai » à comparer) : seuls les avertissements
argent/lien aident. **Contre S3, seul le mot de famille tient** ; Face ID réduit le risque.

## 4. Trous et cas d'échec

| Gravité | Où | Problème | Correction proposée |
|---|---|---|---|
| **Haute** | Code de sécurité (§5 de la conception) | Le code de sécurité est **aussi le même des deux côtés**, mais il est **public** : il se calcule avec les deux clés publiques, que l'annuaire donne à qui cherche les pseudos. Un escroc peut donc le connaître. Si l'app ou l'utilisateur confond « code de sécurité » et « mots », la vérification ne vaut rien | Deux noms bien distincts : « code de sécurité » (se scanne en personne, ne se lit jamais au téléphone) et « mots » (se disent au téléphone). Jamais affichés sur le même écran |
| **Haute** | Mots, écran de celui qui vérifie | Si la mère voit ses mots et les lit, l'escroc dit « oui » | Mots cachés jusqu'à « Il me les a dits » ; puis on compare |
| **Moyenne-haute** | Mots et question, relais (S9) | Le vrai Hugo peut lire ses mots ou répondre « oui » à une fausse mère | Côté Hugo : mots montrés seulement avec la question reçue dans Shhgone, ou derrière l'avertissement « Ne les dis qu'à la personne que **tu** as appelée ». Question formulée « Est-ce **toi** qui l'appelles ? » |
| **Moyenne-haute** | Toute la fonction | **L'escroc évite la vérification** : « mon téléphone est cassé », « pas le temps », « tu ne me fais pas confiance ? » | Règle écrite partout, une seule phrase : « Pas de mots, pas d'argent. » Pas de réponse = **pas vérifié**, jamais « sans doute lui » |
| Moyenne | Téléphone volé ouvert (S3) | Le voleur voit les mots et répond « C'est moi » | Face ID ou empreinte exigés **au moment** d'afficher les mots et de répondre, même app déverrouillée ; sans biométrie, le code de l'app. Limite honnête : un téléphone piraté en profondeur (logiciel espion) échappe à tout |
| Moyenne | Vrai Hugo sans réseau | La question ne part pas ou n'est pas lue | Les mots marchent sans réseau. L'écran dit « Pas encore de réponse : ça ne prouve rien » |
| Moyenne | Vrai Hugo a vraiment perdu son téléphone | Il ne peut ni lire les mots ni répondre : la vérification échoue alors que c'est lui | C'est le bon résultat : on n'envoie pas d'argent, on attend qu'il se reconnecte (passkey ou clé de récupération) |
| Moyenne | Contrainte, violence | Hugo forcé de lire ses mots | Rien ne protège d'une menace physique. Pas de « mot de détresse » pour l'instant (complexe, risqué si découvert) ; à dire honnêtement |
| Moyenne | Changement de clé (§12 bis, choix validé) | Une **ligne discrète** est faible si le message suivant demande de l'argent | Garder la ligne discrète en général ; la passer en **alerte qui bloque l'envoi** si le contact était vérifié, ou si un message parle d'argent ou de lien (option déjà notée « conseillée » dans `options-futures.md`, n° 4) |
| Moyenne | Faux support (S10) | Les gens apprennent à « lire un code à quelqu'un » | Texte fixe déjà prévu « Shhgone ne vous écrit jamais » ; ajouter « Shhgone ne vous demande jamais vos mots ». Des **mots** plutôt que des chiffres, pour ne pas ressembler aux codes SMS des banques |
| Moyenne | Personnes âgées | Navigation trop longue, panique, mots qui changent pendant qu'on parle | Bouton en haut de l'onglet Contacts ; mots valables 2 minutes plus la période d'avant ; texte très court ; aucun choix à faire |
| Basse | Oubli | Personne ne pense à vérifier | Les avertissements (a) rappellent le bouton au bon moment. Hors de Shhgone, on ne peut pas rappeler : faire connaître la fonction (page d'accueil, premier contact) |
| Basse | Groupes | Les mots existent par paire de contacts, pas dans un groupe familial | Dans un groupe, le bouton passe par la fiche du membre s'il est aussi un contact ; sinon proposer de l'ajouter |
| Basse | Langues | Si Hugo a l'app en anglais et sa mère en français, les mots diffèrent | V1 : liste française pour tous ; plus tard, choix de la langue des mots par contact (point ouvert) |
| Basse | Horloge fausse | Un téléphone en retard affiche d'autres mots | Période d'avant acceptée ; si possible, heure du serveur lue dans l'en-tête `Date` (règle du projet), sinon l'horloge du téléphone |

**Confidentialité de la question** :
- **Le serveur** voit une trame de plus dans une boîte, de taille fixe, chiffrée, comme un message. Il ne sait pas
  que c'est une question. La notification est vide, comme toujours. Rien de nouveau dans le tableau du §11.
- **Hugo** apprend que sa mère vérifie un échange à son nom. C'est normal : c'est son identité qui est utilisée.
  Il ne connaît ni le numéro ni le contenu de l'appel.
- **Abus** : seul un contact accepté peut poser la question (les inconnus ne peuvent pas écrire). Pour éviter le
  harcèlement (« où es-tu ? » répété) : une question en attente à la fois, au plus une toutes les 10 minutes par
  contact, réponse « oui / non » seulement, **jamais de position**. Le bloquer reste possible.
- **Les mots** ne passent jamais par le réseau.
- **« Compte tout neuf »** (avertissement 4) : un mois de création dans l'entrée d'annuaire en dit un peu sur le
  compte à qui reçoit la demande. Faible, mais c'est un ajout : à décider.

## 5. Conception recommandée

### Principe

Un seul bouton, **« C'est bien toi ? »**, rangé à un seul endroit : la **fiche du contact**. On y arrive depuis :
- l'onglet **Contacts** : en haut, « Quelqu'un se fait passer pour un proche ? » → choisir le contact ;
- le menu de la **conversation** ;
- l'**appel Shhgone** (menu), surtout utile si on doute d'un téléphone volé ;
- les **avertissements** automatiques (bouton « Demander à Hugo »).

Pas d'écran « appel inconnu entrant » : dans Shhgone, un inconnu ne peut pas appeler, et Shhgone ne voit pas les
appels du téléphone.

### Ce que fait le bouton (côté mère)

Un seul écran, trois lignes, de la plus forte à la plus simple :

1. **« Rappeler Hugo dans Shhgone »** (bouton). Sous-texte dans le « i » : « Raccroche d'abord. Ce rappel arrive
   forcément sur le vrai téléphone de Hugo. »
2. **« Question envoyée à Hugo »** : partie toute seule au moment de l'appui. Puis :
   - « Hugo dit que c'est lui » (vert pâle, jamais « vérifié » à lui seul) ;
   - « **Hugo dit que ce n'est pas lui. Raccroche. N'envoie rien.** » (rouge) ;
   - « Pas encore de réponse. Ça ne prouve rien. »
3. **« Demande-lui ses 3 mots. Ne dis pas les tiens. »** Bouton « Il me les a dits » → les mots attendus s'affichent →
   « Ce sont les mêmes ? » Oui : « **C'est bien Hugo.** » Non : « **Ce n'est pas Hugo. Raccroche.** »

En bas, une seule phrase : **« Pas de mots, pas d'argent. »**

### Côté Hugo

Dans la conversation avec sa mère, une carte en haut :
« **Maman vérifie que c'est bien toi. Est-ce toi qui l'appelles ou lui écris en ce moment ?** »
- « **Ce n'est pas moi** » → sa mère voit l'alerte ; Hugo voit « Appeler Maman dans Shhgone » pour la prévenir.
- « **C'est moi** » → Face ID ou empreinte → ses 3 mots s'affichent : « Dis-lui ces mots. »
- Ligne fixe : « Si quelqu'un te dit d'appuyer sur « C'est moi », c'est une arnaque. »

Sur la fiche de chaque contact, Hugo peut aussi voir ses mots sans question reçue (cas sans réseau), derrière
Face ID et l'avertissement « Ne les dis qu'à Maman, et seulement si c'est toi qui l'appelles. »

### Avertissements automatiques (zéro réglage)

- Demande qui ressemble à un contact : « **Ce n'est pas ton contact Hugo.** C'est un autre compte au nom proche. »
  Boutons : « Demander à Hugo », Refuser, Bloquer. Photo masquée.
- Contact jamais vérifié qui parle d'argent, de code, de lien, de « nouveau numéro » : une ligne dans la
  conversation, une seule fois : « **Demande d'argent. Vérifie avec « C'est bien toi ? » avant de payer.** »
- Contact vérifié qui demande de l'argent : même ligne, plus discrète (« Un doute ? C'est bien toi ? »).
- Nouvelle clé d'un contact vérifié : alerte qui demande de revérifier avant d'envoyer (proposition, §4).

### Hors de Shhgone (téléphone, SMS, WhatsApp)

Rien d'automatique, par principe : Shhgone ne lit ni les appels ni les SMS. La protection vient d'un réflexe
qu'on enseigne une fois, au bon moment : quand on ajoute son premier contact, une carte « Si un proche t'appelle
d'un numéro inconnu ou te demande de l'argent : C'est bien toi ? » (une seule fois, fermable).

### Ce qui est gratuit

Tout. C'est de la sécurité (règle « l'abonnement vend du confort, jamais de la confidentialité »), et c'est la
meilleure porte d'entrée : la mère qui ne connaît pas Shhgone l'installe pour vérifier son fils.

### Règles du projet respectées

- Le serveur ne voit rien de nouveau (mots calculés sur le téléphone, question chiffrée par MLS, trame de taille fixe).
- Aucun tiers, aucune IA, aucune lecture des appels ou SMS du téléphone.
- Crypto reconnue : HKDF et HMAC de RustCrypto, exporteur d'OpenMLS ; même résultat sur le site et les apps,
  prouvé par des vecteurs communs.
- Rien à l'inscription ; une seule fonction à un seul endroit.

## 6. Ce qui reste ouvert (à trancher par le propriétaire)

1. Période des mots : **2 minutes** proposées (1 minute stresse ; 5 minutes laisse plus de temps à un relais).
2. Nombre de mots : **3** proposés (une chance sur 8 milliards de deviner) ; 2 suffiraient (une sur 4 millions),
   plus simple pour les personnes âgées.
3. La question part-elle **automatiquement** à l'appui (proposé : un geste de moins) ou après confirmation ?
4. Avertissement « **compte de moins de 30 jours** » : ajout du mois de création dans l'entrée d'annuaire signée
   (petite fuite) ; oui ou non ?
5. Changement de clé d'un contact vérifié : passer de la **ligne discrète** (choix validé) à une **alerte qui bloque
   l'envoi** (proposé) ?
6. Langue des mots quand les deux contacts n'ont pas la même langue.
7. Mot de famille : simple conseil dans le « i » (proposé) ou rien.
8. Les mots sur un contact **non vérifié** : ils marchent (le faux compte n'a pas la clé), mais un serveur
   malveillant au premier contact pourrait les connaître. Proposé : les montrer pour tous les contacts, avec le
   badge « vérifié » en plus pour les contacts scannés en personne. (La recherche disait « contacts vérifiés
   seulement » : écart signalé, ce serait trop restrictif pour un usage familial.)
9. Liste de mots français à établir (2 048 mots courts, faciles à prononcer, sans homophones ni mots choquants).
