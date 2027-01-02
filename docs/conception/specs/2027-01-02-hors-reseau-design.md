# Hors réseau : rien de fait ne se perd

Décision : D42-311. Tout ce qui est fait sans réseau est gardé chiffré sur l'appareil, part au retour du réseau, même
après la fermeture de l'app, et l'app dit qu'un geste attend.

## 1. Les gestes

| Geste | Où il attend | Ce que l'écran montre déjà |
|---|---|---|
| Message, photo, vocal, fichier, sondage, vote, réaction, modification, suppression, épingle, lecture, nettoyage | File des discussions, dans le moteur | Le message et son horloge ; l'effet des autres gestes |
| Demande par nom, lien ou QR ; demande à un membre d'un groupe | File des gestes | « Gardé » |
| Accepter, refuser, bloquer une demande reçue | File des gestes | La demande quitte la liste |
| Bloquer, débloquer | File des gestes | Discussion cachée, page « Personnes bloquées » à jour |
| Ajouter aux contacts, vérifier quelqu'un | File des gestes | « Gardé » |
| Groupe et canal : inviter, retirer, nommer, nom, photo, minuteur, droits, accord, quitter, fermer, admettre, lien du canal, nom d'un lien, demande d'entrée, invitation acceptée | File des gestes, puis le moteur dès qu'il tient la conversation ouverte | « Gardé » |
| Couper un lien de groupe | Suppressions en sursis de l'app (chiffrées avec ses réglages) | « Supprimé au retour du réseau » |
| Moment public : publier, supprimer, signaler, contester | File des gestes | « Gardé » ; un Moment signalé n'est plus montré |
| Verrou, accusés de lecture, recherche par nom | File des gestes | Le réglage choisi vaut tout de suite |
| Identité : en ligne ou non, prolonger, supprimer | File des gestes | « Gardé » |
| Supprimer le compte | File des gestes | Rien n'est effacé ; au retour du réseau, la passkey est redemandée |

Ne se gardent pas, parce que la personne attend la réponse du serveur pour continuer : créer un compte, un groupe, un
canal, une identité ou un lien ; chercher ou ouvrir un lien ; demander à entrer dans un groupe ou un canal ; appeler ;
le code pour un autre téléphone. L'app dit qu'il n'y a pas de réseau.

« Se déconnecter » efface tout ce qui attend.

## 2. Le mécanisme

Une file par identité, `engine/pont/src/attente.rs`, sous la clé du contenu du compte ; un enregistrement par geste, dont
le nom est lui aussi chiffré sur le disque.

1. Le geste est écrit sur le disque, puis tenté. Le serveur répond : il quitte le disque.
2. Pas de réponse en 3 s, ou réseau coupé : l'écran apprend `attend`, l'app dit « Gardé, part au retour du réseau ».
3. La relève des demandes (toutes les minutes, à l'ouverture et au retour du réseau) réussit : les gestes repartent, un à la
   fois.
4. Refusé par le serveur : il quitte le disque et l'app dit « Fait sans réseau, puis refusé ». Déjà fait ou sans objet : rien
   n'est dit.

**Ordre.** Deux gestes de même cible (personne, groupe, demande, Moment) partent dans l'ordre où ils ont été faits. Des cibles
différentes ne s'attendent pas : un geste que le serveur ne sait pas traiter ne bloque que sa cible.

**Le dernier vaut seul.** Un geste de même sujet remplace celui qui attend (deux noms de groupe, bloquer puis débloquer). Le
contraire part toujours, même si le premier n'a jamais reçu de réponse : le serveur a pu le prendre.

**Jamais deux fois.**

| Geste refait alors que le serveur l'avait pris | Ce qui l'arrête |
|---|---|
| Demande de contact | La conversation est au coffre avant le dépôt : « déjà demandé » |
| Accepter, refuser | La demande n'attend plus |
| Blocage, réglages, contact, vérification | Ils posent un état |
| Publier un Moment | Son identifiant est tiré avant le premier essai ; le serveur reconnaît la même signature |
| Signaler un Moment | Le serveur compte un signalement par compte et par Moment |
| Contester, supprimer un Moment | Le serveur répond « déjà contesté » ou « introuvable » |
| Gestes de groupe | Une fois pris, le moteur les garde avec la conversation et la file les oublie |

**Bornes.** 100 gestes et 48 Mio par identité, au-delà l'écran dit que le geste n'est pas fait ; 30 jours, puis
« refusé ».

## 3. Ce que peut faire une app modifiée

La file n'ajoute ni route ni droit : un geste gardé part par la même requête, avec les mêmes preuves, que s'il était fait en
ligne.

| Essai | Qui l'empêche |
|---|---|
| Garder puis envoyer des milliers de gestes | Les limites du serveur, jetons compris, comptées à l'arrivée |
| Changer la date d'un geste | Elle ne sert qu'à l'oublier après 30 jours ; le serveur juge à l'heure où il reçoit |
| Faire un geste qui n'est plus permis (exclu du groupe, compte limité) | Le serveur et les autres membres le jugent à l'arrivée |
| Supprimer le compte par une demande gardée | Le serveur exige une passkey récente, jamais gardée |
| Modifier ou déplacer un enregistrement du disque | AES-256-GCM, lié au nom de l'enregistrement ; illisible, il est ignoré |
| Lire la file sur un téléphone volé | Clé dans le trousseau du système ; restent visibles le nombre et la taille des enregistrements |

Liste d'attaques (`docs/suivi/2026-12-26-audit-securite.md` §6) : aucune entrée nouvelle au serveur, aucun chemin ni requête
construit avec le texte d'un geste ; à la relecture du disque, la forme et la taille sont vérifiées comme à l'entrée du pont.

## 4. Limites

- iPhone et Android ne réveillent pas à coup sûr une app fermée au retour du réseau : les gestes partent alors à sa
  prochaine ouverture.
- Un blocage fait sans réseau vaut sur ce téléphone ; l'autre peut encore déposer des messages au serveur jusqu'au retour du
  réseau. Ils ne sont pas montrés.
- Un Moment dont l'envoi est coupé, l'app fermée, puis repris un autre jour est refusé : sa signature porte le jour du
  premier essai. L'app le dit, il est à publier de nouveau. De même s'il dépasse le nombre permis par jour.
- Un Moment gardé n'est plus parmi « mes Moments » après une relance, avant d'être publié.
- Une identité jetable prolongée peut l'être deux fois si la réponse du coffre se perd au mauvais moment : 7 jours de trop.
- Les gestes qui attendent ne sont pas listés : l'app dit qu'un geste est gardé quand il est fait, et qu'il est refusé quand il
  l'est.
- Gardés sur ce téléphone seulement : perdu ou déconnecté avant le retour du réseau, ils le sont aussi.
- Signaler une personne ou un message n'est pas encore relié au moteur par le pont ; ce geste ira dans la même file.

## 5. Essais

- `engine/pont/src/attente.rs` et `engine/pont/src/tete/essais.rs` : ordre, remplacement, bornes, relecture, arrêt, déconnexion.
- `app/test/hote/hors_reseau_test.dart` : vrai serveur et vrai moteur, app fermée deux fois entre les gestes et le retour du
  réseau ; chaque geste se retrouve une fois chez les autres ; rien de lisible sur le disque.
