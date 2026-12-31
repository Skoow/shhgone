# Moments publics : dépôt lisible, signalement, décision (D42-275)

**Conception du serveur. Rien n'est codé ; le mode Public reste fermé (§10) tant que le §11 n'est pas tranché.** Un Moment privé n'est pas
concerné : il reste un envoi chiffré de bout en bout, que le serveur ne distingue pas d'un autre.

## 1. L'exception à écrire

La règle « le serveur ne reçoit aucun contenu, aucune exception » devient fausse. Texte proposé pour `docs/regles-projet.md`, à ajouter
seulement si le propriétaire l'accepte :

> Seule exception (D42-275) : un Moment que son auteur rend **public**. Le serveur garde l'image, le nom et la photo affichés avec elle, et les lit
> pour traiter les signalements. Dépôt à part (`moments.db`, dossier `moments/`), jamais sauvegardé, effacé à l'échéance. Aucun
> autre contenu n'y entre : le test « le serveur ne voit rien » le prouve.

Deux autres phrases changent : le panneau n'est plus « en nombres seulement » (il montre l'image signalée et le nom de compte), et le
registre des traitements reçoit une ligne, avec une mise à jour de l'analyse d'impact.

## 2. Un dépôt séparé

| | Envois chiffrés | Moments publics |
|---|---|---|
| Base et dossier | `messagerie.db`, `fichiers/` | `moments.db`, `moments/`, ouverts seulement si le mode est ouvert |
| Auteur | empreinte de lecteur, aucun compte | le compte (il signe un contenu public) |
| Place | plafonds actuels | plafond à part : des Moments ne peuvent pas empêcher un message de partir |
| Sauvegarde | aucune | aucune |

- **Séparation dans le code** : un paquet `moments`, sans accès aux boîtes. Dans le moteur, « public » est un type à part, créé par le seul choix de la
  personne : une erreur d'écran ne peut pas y envoyer un Moment privé.
- **Public vers contacts** : le serveur efface la copie publique, puis l'app renvoie le Moment chiffré. **Contacts vers public** : nouvel envoi,
  jamais la clé de l'envoi privé.

## 3. Publier

`POST /api/moments`, avec la session du compte, attestée quand l'attestation est allumée ; puis les morceaux ; puis la fin.

1. Le serveur vérifie avant d'écrire : mode ouvert, session, compte ni banni ni bloqué, quota du jour (10 photos et 10 vidéos, D42-273), durée de
   1, 3 ou 7 jours, taille annoncée, place libre. La place est réservée.
2. À la fin : taille exacte, empreinte SHA-256, signature par la clé d'identité (numéro, type, empreinte, échéance). Le serveur ne peut
   donc pas attribuer un faux Moment à quelqu'un sans que ses contacts le voient.
3. **Nom de compte** : pris dans l'annuaire par le serveur, jamais dans la demande. Un compte introuvable ne peut pas publier : être public
   et introuvable se contredit. **Nom affiché et photo** viennent de l'app, comme le reste : ils peuvent mentir, et se signalent.
4. **Format** : un seul par type. Photo : JPEG de 2 048 points au plus, sans métadonnées (ni lieu, ni appareil), ouvert en entier par la bibliothèque
   standard de Go, sûre en mémoire ; refusé s'il ne s'ouvre pas. Les textes sont déjà fondus dans l'image : le serveur ne reçoit ni légende,
   ni lien.
   Vidéo : aucune bibliothèque sûre ne la vérifie en Go. *Moyenne* : une vidéo piégée viserait le lecteur du téléphone de tous ceux qui la
   regardent. D'où la question 2.

## 4. Regarder

- **Sans session** : un jeton anonyme « recherche » ouvre une fenêtre, comme la recherche par nom de compte. Le serveur ne sait pas quel compte
  regarde quel Moment ; il pourrait le rapprocher par l'heure et l'adresse IP, qui ne sont pas écrites.
- La fenêtre donne la liste des Moments visibles d'une personne et le droit de les lire. **Aucune adresse publique** : sans fenêtre, 404. Un
  Moment ne se partage donc pas par un lien et ne sert pas à héberger une image pour un autre site.
- **« Vu par »** : la personne qui regarde scelle son passage vers la clé de l'auteur. Le serveur garde des paquets de taille fixe, les 500 derniers
  au plus par Moment, sans savoir de qui. Une app modifiée peut ne rien envoyer, ou un faux nom : l'aide de l'écran
  le dit.
- Lecture par morceaux, avec le même budget d'octets par fenêtre que les fichiers. Réponse `nosniff`, `no-store`, type fixé par le serveur.

## 5. Signaler

`POST /api/moments/{n}/report`, avec la session : numéro et motif (les six de la maquette), rien d'autre. Le motif
« Autre » n'explique donc rien : seule l'image permet de décider.

- **Un par compte et par Moment** : le serveur garde, avec le Moment, `HMAC(clé du serveur, compte, numéro)` et le motif, sous une clé unique de la
  base. Deuxième envoi : même réponse, rien ne change. L'empreinte part avec le Moment.
- **3 par jour et par compte**, comptés en mémoire sous une empreinte du jour, comme les jetons ; un redémarrage les remet à zéro.
- **Limite honnête** : la session est nécessaire pour n'en compter qu'un. Le serveur apprend, sur le moment, que ce compte a vu ce Moment. Il ne
  l'écrit que sous forme d'empreinte ; qui aurait la base **et** la clé du serveur pourrait retrouver le compte en les essayant tous. Des
  jetons anonymes l'éviteraient, mais un seul compte pourrait alors mettre ses trois jetons sur le même Moment et le masquer seul.
- L'auteur ne sait jamais qui a signalé, ni combien. Le Moment disparaît tout de suite chez la personne qui signale (fait par son app).

## 6. États et décisions

```
visible ──seuil──> masqué ──Garder──> visible (gardé)
   │                  ├──Retirer──> retiré ──contestation acceptée──> visible, ou effacé si l'échéance est passée
   └──Retirer─────────┘
tout état ──échéance, suppression par l'auteur, compte supprimé ou banni──> effacé
```

- **Masqué en attente** : la lecture répond comme pour un Moment absent. L'auteur, lui, lit « Masqué, en cours d'examen ».
- **Garder** : remet visible. Les signalements suivants du même Moment remontent dans le panneau, mais ne le masquent plus seuls : sinon un groupe
  effacerait la décision.
- **Retirer** : plus jamais servi. L'auteur reçoit le motif (liste fermée) et le moyen de contester.
- **Retirer et bloquer** : Retirer, plus un échelon de l'échelle des blocages (D42-208 : 24 h, 3 jours, 7 jours). *Moyenne* : **cette échelle est
  conçue, pas codée**. Ce que le serveur peut tenir tout de suite : plus aucune publication, et plus de jetons « demande » jusqu'à la fin du blocage ;
  ceux déjà donnés valent encore jusqu'au lendemain soir, et l'ajout par QR code ou lien reste à fermer. « Bannir » garde sa commande à part.
- **Écriture en une transaction**, avec l'état attendu : deux onglets, ou un Moment échu entre-temps, ne donnent jamais deux décisions.
- **Contester** : une fois par décision, 2 000 caractères, chiffrés vers la clé du propriétaire comme pour un blocage (D42-208). Le serveur garde le
  paquet, pas le texte. La réponse est un état : rendu ou confirmé.
- **L'auteur est prévenu** par `GET /api/moments/mine` (session), lu à l'ouverture de l'app : états, motif, fin du blocage.

## 7. Dans le panneau

Rubrique Modération, une page « Moments signalés », comme la maquette (`unMoment`) : l'image, les motifs et leur nombre, partagé le, s'efface le,
visible ou masqué, déjà retirés ; en bas « Retirer et bloquer », « Retirer », « Garder ». Un point « À faire » à l'accueil.

- L'image arrive par une route du panneau, avec le jeton, puis est redessinée avant d'être montrée. Il faut ajouter `img-src blob:` à la CSP du
  panneau ; ni `innerHTML`, ni ouverture de fichier.
- **Floutée** à l'ouverture, un appui la montre. Motif « danger pour un enfant » : jamais montrée seule, la marche à suivre d'abord (question 4).
- Deux appuis pour retirer. Chaque décision laisse une ligne sans contenu (jour, motif, décision) dans l'historique.
- E-mail au propriétaire quand un Moment est masqué : un nombre et un motif, ni nom ni image.

## 8. Effacement

- **À l'échéance**, à la minute, image, ligne, signalements et « Vu par » : la ligne d'abord (plus rien n'est servi), puis le fichier ; un fichier sans
  ligne est effacé au passage suivant, comme pour les envois.
- **Compte supprimé ou banni** : ses Moments ne sont plus servis aussitôt, effacés dans la même minute. Les deux bases étant séparées, le ménage
  vérifie aussi que chaque Moment a encore son compte.
- **Moment signalé dont l'échéance arrive, et Moment retiré** : règle non décidée (question 3). Sans réponse, le serveur ne s'ouvre pas.
- Aucune copie dans les sauvegardes, ni dans un journal. Le contenu déjà vu peut avoir été copié : aucun serveur ne peut l'empêcher.

## 9. Attaques (audit du 26 décembre, §6)

| Point | Attaque | Réponse du serveur, et son essai |
|---|---|---|
| 1. App modifiée | Publier plus, plus gros, plus longtemps | quota, taille et durée vérifiés avant d'écrire |
| | Publier étant banni ou bloqué | état relu dans la transaction finale, pas seulement au début |
| | Se faire passer pour quelqu'un | nom de compte pris dans l'annuaire. **Reste** : nom affiché et photo copiés, à signaler |
| | Signaler dix fois, ou sans avoir regardé | une clé unique, 3 par jour. **Reste** : rien ne prouve qu'elle a regardé |
| | Plusieurs comptes pour masquer quelqu'un | comptes de 30 jours seulement (question 5) ; « gardé » ne se remasque pas. **Reste** : trois comptes anciens masquent jusqu'à la décision |
| | Fausse alerte « danger pour un enfant » | masque au premier, jusqu'à 3 Moments par jour et par compte ; la décision les rend |
| | Continuer à montrer un Moment retiré | impossible par le serveur. **Reste** : ce que l'app a déjà téléchargé |
| 2. Serveur malveillant | Changer une image, en inventer une | signature de l'auteur, vérifiée par l'app. **Reste** : la clé vient de l'annuaire pour un inconnu |
| | Savoir qui regarde | jeton anonyme. **Reste** : heure et adresse IP. Il peut aussi cacher ou retarder un Moment |
| 3. Entrées | Image piégée ou géante | dimensions lues avant l'ouverture, 2 048 points au plus, une ouverture à la fois par cœur |
| | Chemin, SQL, motif inventé | numéro de 16 octets tiré par le serveur, paramètres, motif d'une liste fermée |
| 4. Droits | Supprimer ou contester pour un autre | le compte de la session est dans la condition de l'écriture |
| | Décider sans être le propriétaire | routes du panneau seulement, absentes de l'écouteur public |
| 5. Répétition | Dix mille envois, envois jamais finis | quota, place réservée, envoi arrêté une heure effacé, plafond du dossier |
| | Aspirer tous les Moments | jetons « recherche » du jour, budget d'octets par fenêtre ; aucune liste générale |
| | Inonder « Vu par » | 500 paquets de taille fixe, les plus anciens sortent |
| 6. Affichage | HTML, lien, caractère invisible | aucun texte libre reçu, sauf le nom affiché : mêmes règles que les profils |
| 7. Traces | Relier un signalement à une personne | empreinte à clé, effacée avec le Moment ; ni compte ni numéro dans un journal, un e-mail ou une sauvegarde |
| 8. Fin | Survivre à une suppression, un bannissement, un redémarrage | essai de chaque fin, y compris coupure entre la ligne et le fichier |
| 9. Essais | Un Moment privé arrivé dans le dépôt lisible | « le serveur ne voit rien » : un Moment privé part, le dépôt public reste vide |

## 10. Fermé par défaut

`SHH_MOMENTS_PUBLICS` absent ou `0` : ni base, ni dossier, routes inconnues (404), panneau muet, choix « Public » absent de l'app. Pour ouvrir, le serveur
**exigera aussi** les seuils et les durées du §11 : aucune valeur par défaut dans le code. Un interrupteur du panneau suspend les nouvelles
publications sans cacher les autres.

## 11. À trancher

Rien de ceci n'est codé ni supposé.

1. **Qui peut publier ?** *Moyenne.* Le serveur ne sait pas à quel compte appartient une identité ajoutée : bloquer celle-ci ne bloquerait pas la
   personne, et une session relierait les deux. **Recommandé** : le compte principal seulement. La maquette montre aussi des Moments publics
   sur une identité jetable : à corriger dans ce cas.
2. **Photos seules pour commencer ?** **Recommandé** : la vidéo ajoute le risque du §3 et la bande passante (30 Mo vus par 10 000 personnes : 300 Go).
3. **Conservation**, avec l'avocat : image d'un Moment retiré, le temps de contester ; Moment signalé dont l'échéance arrive avant la décision ;
   compte supprimé pendant l'examen.
4. **Autorités**, avec l'avocat : quand transmettre, à qui, quoi garder et comment, en particulier pour un danger pour un enfant ; ce que le
   propriétaire a le droit de voir, de garder ou de copier. À écrire avant l'ouverture dans une marche à suivre.
5. **Seuils** : 3 comptes différents, 1 pour « danger pour un enfant » (proposés, D42-275) ? Compter seulement les comptes de 30 jours, comme D42-208 ?
   Un Moment sous le seuil est-il montré dans le panneau dès le premier signalement ? **Recommandé** : oui aux trois.
6. **Contestation et délais**, avec l'avocat : délai pour contester, délai de réponse, et signalement par une personne sans compte (par e-mail ?),
   que le règlement européen sur les services numériques peut exiger de tout hébergeur.
7. **Plafonds** : taille d'une photo, place par compte, place du dossier. Ces octets ne peuvent pas entrer dans les 5 Go de l'espace en
   ligne, qui restent anonymes. **Recommandé** : un plafond à part.
8. **Astreinte** : masquer est automatique, décider ne l'est pas. Combien de temps un Moment peut-il rester masqué sans réponse ?

Règles d'Apple et de Google pour les contenus publics (filtrer, signaler, bloquer un auteur, contact publié) : à relire au moment de l'envoi
aux magasins. « Filtrer » n'a pas de réponse ici : aucun service extérieur ne verra les images.

## 12. Étapes, une fois tranché

1. Échelle des blocages (D42-208), dont « Retirer et bloquer » dépend. 2. Dépôt, publication, effacement, avec le test « le serveur ne voit rien »
étendu. 3. Lecture et « Vu par ». 4. Signalement et masquage. 5. Panneau et contestation. 6. Moteur, vecteurs communs, app. 7. Registre, analyse d'impact,
conditions, marche à suivre, puis ouverture. Chaque route a son essai rouge d'abord et son banc de temps. Aucune dépendance de plus.
