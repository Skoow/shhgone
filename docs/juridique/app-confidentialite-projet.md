# Confidentialité de l'app Shhgone

> **Projet, à relire par un juriste, non publié.** Rédigé le 25 décembre 2026. Il concerne l'app de messagerie (iPhone et
> Android), pas le site actuel. L'app n'existe pas encore : ce texte suit sa conception. Chaque promesse est à revérifier
> dans l'app finie avant publication.
>
> `[À COMPLÉTER]` : information que l'éditeur doit fournir. `[À CONFIRMER : …]` : point pas encore décidé ou pas encore
> prouvé dans l'app. Aucun des deux ne doit rester dans le texte publié.

Date de mise à jour : [À COMPLÉTER]

## L'essentiel

- Ni numéro de téléphone, ni adresse e-mail, ni nom à donner.
- Tes messages, fichiers et appels sont chiffrés entre les téléphones : nous ne pouvons pas les lire ni les écouter.
- Notre serveur voit quand même certaines choses pour fonctionner : nous les listons ici.
- Pas de publicité, pas de traceur, pas de vente de données.
- Aucune protection n'est parfaite : nos limites sont écrites plus bas.

## 1. Qui est responsable

Éditeur et responsable du traitement : [À COMPLÉTER : nom et prénom, suivis de « EI », adresse].
Nous écrire : contact@shhgone.com. Nous n'avons pas de délégué à la protection des données.

## 2. Ce que notre serveur garde

| Quoi | Pourquoi | Combien de temps |
|---|---|---|
| **Ton compte** : un numéro tiré au hasard, les clés publiques de tes passkeys, un code tiré de la clé de ton téléphone, un code tiré de ta clé de récupération (elle-même, nous ne l'avons pas), le jour de création, le mois de dernière connexion, tes sessions (une de l'app, une du site), un geste important demandé depuis le site, le temps qu'il se fasse | ouvrir ton compte, et seulement à toi | jusqu'à la suppression du compte, ou 13 à 14 mois après ta dernière connexion |
| **Ton profil, tes contacts, tes blocages et tes réglages** : chiffrés par ton téléphone, illisibles pour nous | te les rendre sur un nouveau téléphone | comme le compte |
| **Ton nom de compte** : lisible si on peut te trouver par lui (réglage de départ) ; sinon, sous forme de code | te trouver, éviter deux noms identiques | comme le compte |
| **Des clés publiques, avec leur jour** | permettre de t'écrire en chiffré | comme le compte, ou jusqu'à leur remplacement |
| **Les identités de ton compte** : combien, et leur date de fin | les gérer ensemble | jusqu'à la fin de chacune `[À CONFIRMER : conception à faire]` |
| **Une demande de contact** : chiffrée, avec son jour d'arrivée | la remettre à la bonne personne | jusqu'à la réponse, 30 jours au plus |
| **Un message en attente** : chiffré, avec son jour d'arrivée | le remettre | jusqu'à ce que tous l'aient reçu, 7 jours au plus |
| **Un fichier en attente** : chiffré | le remettre | jusqu'à la réception, 24 heures au plus `[À CONFIRMER : pas encore codé]` |
| **La boîte de chaque conversation** : un numéro sans nom ni compte, un code par membre, des jours d'activité, si elle est fermée, un point de reprise chiffré | faire passer les messages | 430 à 437 jours après sa dernière activité ; 30 jours si elle n'a jamais servi |
| **L'adresse de notification** de ton téléphone | te prévenir | tant que tu acceptes les notifications `[À CONFIRMER : durée et effacement]` |
| **Un ancien nom de compte** : un code, pas le nom | que personne ne le reprenne aussitôt | 30 jours |
| **Un bannissement** : le jour, le motif, un code tiré du nom, des clés publiques et des codes de passkeys | empêcher le retour d'un compte nuisible | tant qu'il n'est pas levé `[À CONFIRMER : juriste]` |
| **Un signalement** : les messages que la personne choisit, **lisibles**, le compte signalé et le motif | traiter l'abus | `[À CONFIRMER : durée à fixer]` |
| **Un code pour chaque recherche ou demande déjà faite**, sans ton compte | empêcher qu'une autorisation serve deux fois | 2 jours |
| **Un message que tu nous écris** : ton e-mail et son contenu | te répondre | le temps de ta demande, sauf obligation légale |
| **Des totaux par jour**, sans nom ni compte | suivre la santé du service | 400 jours |

Si tu ne choisis pas « par mon nom de compte », on ne peut te trouver qu'avec un code que tu donnes, ou pas du tout par la
recherche.

## 3. Ce que notre serveur voit passer

Il ne le garde pas sur disque, mais il le voit au moment où cela arrive :

- **Ton adresse IP**, comme tout service en ligne. Nous ne l'enregistrons pas. Exception : une attaque contre le serveur
  (partie 6). Contre les abus, un code tiré de l'adresse reste en mémoire, deux jours au plus.
- **Le nom que tu cherches**, lettre après lettre. La recherche part sans ton compte, mais l'heure et l'adresse IP peuvent
  permettre de faire le lien.
- **Le moment, le nombre et l'ordre des envois** dans une boîte, mais pas leur vraie taille ni la durée d'effacement choisie.
- **Qu'un appel a lieu**, quand et combien de temps. Jamais le son ni l'image.
- **L'adresse de notification de ton téléphone avec les boîtes qu'il écoute**, pour savoir quand te prévenir. Elle peut donc
  montrer que ces conversations ont un membre commun. `[À CONFIRMER : conception à faire]`
- **La version de l'app.**

**Pouvons-nous savoir qui parle à qui ?** Le serveur ne garde aucune liste reliant les comptes aux conversations. Mais un
téléphone reçoit toutes ses conversations par la même connexion. Quelqu'un qui contrôlerait notre serveur pourrait donc
rapprocher un compte et des conversations, par l'heure et l'adresse IP. Il ne pourrait toujours pas lire les messages.

## 4. Ce que nous n'avons pas

- Le contenu de tes messages, fichiers et appels, sauf un message signalé.
- Le nom de tes contacts et la liste de tes blocages.
- Ta clé de récupération, ton visage, ton empreinte ou le code de ton téléphone. Le téléphone nous dit seulement que c'est
  bon.
- Ta position. Si tu la partages, elle part chiffrée vers les personnes que tu choisis. `[À CONFIRMER : pas encore codé]`
- Ton carnet d'adresses : l'app ne le lit pas.

La traduction, la lecture d'un vocal et le changement de voix se font sur ton téléphone. `[À CONFIRMER : pas encore codé]`

## 5. Ce qui reste sur ton téléphone

- Tes conversations, chiffrées, jusqu'à la fin de la durée choisie. « Notes pour moi » : `[À CONFIRMER : durée]`.
- Si tu te déconnectes, tes conversations restent, chiffrées, jusqu'à ton retour. Ta photo, ton nom et ton nom de compte
  restent visibles à l'ouverture de l'app. Pour les enlever, supprime ton compte ou l'app. `[À CONFIRMER : conception à
  valider]`
- App fermée, un message arrivé à sa fin est effacé à la prochaine ouverture, avant de s'afficher.
- Tes conversations ne vont pas dans les sauvegardes du téléphone. `[À CONFIRMER : pas encore codé]`

L'app demande l'accès au micro, à l'appareil photo, aux notifications ou à la position quand tu t'en sers. Tu peux refuser et
changer d'avis dans les réglages du téléphone.

## 6. Sauvegardes et incidents

**Sauvegardes.** Chaque jour, nous copions les comptes, chiffrés, chez un autre hébergeur, pour les rétablir après une panne.
Une copie est effacée au bout de **30 jours**. Elle contient aussi les noms de compte trouvables. Tes messages, tes fichiers
et tes demandes de contact n'y sont **jamais**.

Si tu supprimes ton compte, il quitte notre serveur tout de suite. Il peut rester dans ces copies 30 jours au plus. Pour
qu'il ne revienne pas si nous en utilisons une, nous gardons son numéro, sans ton nom, 31 jours au plus.

**Attaque contre le serveur.** Si nous pensons que quelqu'un y est entré, nous pouvons garder des traces techniques pour
comprendre. Elles peuvent contenir les **adresses IP** des personnes connectées à ce moment, jamais tes messages lisibles.
Elles sont effacées après l'enquête, **6 mois au plus**, ou à la fin de la procédure si nous portons plainte. Seuls la
police ou la gendarmerie, notre avocat et la CNIL peuvent les recevoir.

Si une fuite de données crée un risque élevé pour toi, nous te prévenons, comme la loi l'exige.
`[À CONFIRMER : moyen, sans e-mail]`

## 7. Pourquoi nous avons le droit de le faire

- **Le contrat avec toi** (RGPD, art. 6.1.b) : compte, contacts, messages, fichiers, appels, notifications.
- **Notre intérêt légitime** (art. 6.1.f) : protéger le service contre les abus et les attaques, bannir, sauvegarder, te
  répondre, compter des totaux.
- **La loi** (art. 6.1.c) : traiter les signalements, répondre aux demandes légales, tenir la comptabilité d'une vente.

Sans les données du compte, l'app ne peut pas marcher. Aucune décision te concernant n'est prise par un robot seul.
`[À CONFIRMER : juriste, limites automatiques contre les abus]`

## 8. Qui d'autre reçoit quelque chose

- **Tes contacts** : ce que tu leur envoies, ton nom affiché et ta photo, quand tu écris, quand tu es en ligne (deux réglages que tu peux
  couper) et quand tu as lu un message (toujours). En appel direct,
  chacun peut voir **l'adresse IP de l'autre**. « Masquer mon adresse IP » l'évite : l'appel passe alors par notre serveur.
- **Les autres utilisateurs** : ton nom de compte, s'il est trouvable, dès les 3 premières lettres tapées.
- **Apple ou Google** :
  - pour te prévenir, la notification passe par eux. Elle est vide : ils savent que quelque chose arrive et quand, ou que
    c'est un appel, pas de qui ni quoi ;
  - ils savent que tu as téléchargé l'app, et vérifient qu'elle n'a pas été modifiée `[À CONFIRMER : pas encore conçu]` ;
  - eux ou ton gestionnaire de mots de passe gardent ta passkey, avec ton nom de compte ;
  - pour chercher une adresse ou un trajet, ton téléphone peut leur demander un lieu ;
  - ils décident eux-mêmes de ce qu'ils font de ces données : lis leurs règles.
- **OVH SAS**, en France : notre serveur et notre messagerie e-mail.
- **L'hébergeur des sauvegardes** : [À COMPLÉTER : nom et pays]. Il ne peut pas les lire.
- **Les autorités** : sur demande légale seulement. Nous pouvons donner ce qui est dans le tableau de la partie 2, jamais le
  contenu d'une discussion, que nous n'avons pas. Nous pouvons aussi les prévenir d'une menace grave.

**Hors de l'Union européenne.** Notre serveur est en France. Apple et Google peuvent traiter des données ailleurs, dont aux
États-Unis. `[À CONFIRMER : juriste, garanties]`

> **À ajouter seulement si une offre payante est ouverte** : Apple, Google ou le prestataire de paiement
> [À COMPLÉTER : nom et pays] savent qui achète. Ce que nous gardons de l'achat, et pendant combien de temps :
> `[À CONFIRMER : conception à faire]`.

## 9. Les limites à connaître

- La personne à qui tu écris peut copier, photographier ou montrer ce que tu lui envoies.
- Un téléphone éteint n'efface rien tant qu'il n'est pas rallumé et reconnecté.
- Qui connaît le code de ton téléphone peut ouvrir l'app et lire tes messages.
- Un téléphone piraté ou un clavier malveillant voit ce que tu écris.
- Un ancien téléphone volé ou perdu peut rester un risque pour tes conversations. `[À CONFIRMER : à corriger dans l'app avant
  la sortie, sinon à expliquer ici]`

## 10. Tes droits

Tu peux demander à voir tes données, les corriger, les effacer, limiter leur usage ou en recevoir une copie. Tu peux
t'opposer à ce que nous faisons au titre de notre intérêt légitime, et dire ce que deviennent tes données après ta mort.

- Dans l'app : corrige ton profil ou supprime ton compte.
- Pour le reste : contact@shhgone.com. Nous répondons sous un mois. Sans e-mail ni numéro dans ton compte, nous devrons
  vérifier que c'est bien le tien. `[À CONFIRMER : comment]` N'envoie jamais ta clé de récupération.
- Tu peux te plaindre à la CNIL : cnil.fr, 3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07, ou à l'autorité de ton pays.

## 11. Âge

L'app est réservée aux personnes de 15 ans ou plus. Si tu penses qu'un enfant plus jeune a un compte, écris-nous.

## 12. Changements

Si nous changeons quelque chose d'important, nous te prévenons dans l'app avant. `[À CONFIRMER : délai et écran]`

---

# Points à trancher avec le juriste

Cette partie n'est pas publiée. **Lu** : texte lu le 25 décembre 2026 sur EUR-Lex ou sur le site d'Apple. **À vérifier** :
Légifrance et l'aide de Google n'étaient pas accessibles ; l'information vient de sources secondaires ou de documents du
projet. Âge, conditions, signalement, vente : voir aussi `app-conditions-projet.md`.

1. **Adresse IP et décret 2021-1362 (gravité élevée).** Les hébergeurs peuvent devoir garder un an des données de connexion
   et de création de compte. L'article 8 les limiterait à ce qui est **collecté** (à vérifier ; Conseil d'État, n° 459724,
   cité par la spécification §17.1). Une adresse vue le temps d'une demande, puis changée en code gardé en mémoire deux jours
   au plus, est-elle collectée ? L'injonction annuelle aurait été renouvelée par le décret 2026-920 du 30 septembre 2026 : vise-t-elle
   les hébergeurs ? Si la réponse nous oblige, la partie 3 est fausse et doit changer.
2. **Phrase sur l'attaque du serveur (partie 6).** Le 8 décembre 2026, le propriétaire a choisi de ne pas la mettre sur le
   **site** (D42-107, risque accepté). Elle est proposée ici parce que « nous n'enregistrons pas ton adresse IP » serait
   inexact sans elle, et que le RGPD (art. 13, lu) demande d'annoncer les finalités, les durées et les destinataires. À
   valider par le propriétaire ; le site devrait alors dire la même chose.
3. **Mineurs (gravité élevée).** 15 ans, une case. RGPD art. 8 (lu) ; loi Informatique et Libertés art. 45 (à vérifier).
   Information adaptée aux 15 à 17 ans, réglages de départ (nom trouvable par tous : est-ce acceptable pour un mineur ?).
4. **Signalements alors que rien n'est lisible (DSA art. 16 à 18, lus).** Durée des messages signalés, accès, information de
   la personne signalée, contenus d'abus sexuels d'enfants. Aucune durée n'est décidée et le registre (T5) ne prévoit pas
   ces messages lisibles.
5. **LCEN.** Identité de l'éditeur (art. 1-1, à vérifier) ; réponse aux demandes des autorités quand nous n'avons presque
   rien ; format et trace de ces demandes.
6. **Apple et Google : sous-traitants ou responsables ?** Notifications, contrôle de l'app, achats. Transferts hors de
   l'Union. Le registre dit aujourd'hui « aucun transfert » : à revoir avec l'app.
7. **Lecture et écriture sur le téléphone** (loi Informatique et Libertés, art. 82, à vérifier) : tout est-il strictement
   nécessaire au service, y compris le contrôle de l'app par Apple ou Google ?
8. **Messagerie et secret des communications** (directive 2002/58, directive 2018/1972) : quelles règles en plus du RGPD
   pour les données de passage ? La dérogation européenne pour la détection volontaire (règlement 2021/1232) aurait expiré
   le 3 avril 2026 (à vérifier) : nous n'analysons rien, mais un texte futur pourrait l'imposer.
9. **Bannissement sans date de fin** : conservation à justifier (RGPD art. 5.1.e) ou à borner.
10. **Suppression et sauvegardes** : la suppression immédiate suivie de 30 jours de copies chiffrées convient-elle ? L'effet
    sur les données que le décret 2021-1362 ferait garder est à examiner avec le point 1.
11. **Droits sans identité.** Comment prouver qu'un compte est le sien, et comment prévenir d'une fuite (RGPD art. 34) sans
    e-mail ? Proposition : un message officiel dans l'app. Aucun bouton d'export n'existe : portabilité à prévoir ?
12. **Position et trajets** : même chiffrés, un usage entre proches ou avec un mineur demande-t-il une analyse à part ?
13. **AIPD** : à refaire pour l'app avant la sortie (mineurs, position, signalements lisibles, notifications, identités
    multiples).
14. **Déclaration ANSSI** (LCEN art. 30 et 31, décret 2007-663, à vérifier) : ne change pas ce texte, mais doit être faite
    avant de fournir l'app.
15. **Étiquettes des magasins.** « Confidentialité » d'Apple et « Sécurité des données » de Google doivent dire la même chose
    que ce texte. Apple 5.1.1 (lu) : la page doit dire les données, leurs usages, les tiers, les durées et comment effacer.
    Google : à vérifier.
16. **Rétractation, si offre payante** : voir le point 12 des conditions ; ici, durée des preuves d'achat et de la
    comptabilité, et lien éventuel entre un achat et un compte.
