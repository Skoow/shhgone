# Boîtes de groupe fermées aux membres retirés (D42-276)

Gravité élevée, condition pour ouvrir les groupes. Complète `engine/messagerie/README.md`, « Groupes », et le protocole de
`server/internal/boites/protocole.go`. Les discussions à deux ne changent pas.

## 1. Le problème, plus large que prévu

`S_conv` ne change jamais, et tous les droits sur la boîte en viennent :

- le jeton d'écriture : dépôt, trames volatiles, point, lecteurs ;
- **le jeton de lecture de chaque membre** : HMAC de sa clé publique de signature sous une clé tirée de `S_conv`. Un ancien membre
  connaît ces clés publiques : il calcule le jeton de n'importe quel membre, donc lit les trames chiffrées à sa place, les
  acquitte (elles sont effacées) et ferme la boîte.

Réserver le dépôt « aux lecteurs inscrits » ne suffit donc pas : il faut d'abord un jeton que les autres ne savent pas calculer.

## 2. Choix

**Un jeton par membre, connu de lui seul.** `jeton = HKDF-SHA-256(clé d'appareil ‖ S_conv, "shhgone/v1/groupe/membre")`. Le
groupe et le serveur n'en ont que l'empreinte (celle des lecteurs, déjà en place), portée par la feuille MLS du membre.

Pour une boîte de groupe, le serveur ne regarde plus que ce jeton :

| Droit | Membre inscrit | Administrateur |
|---|---|---|
| Lire, acquitter, déposer, poser et lire le point, fichiers | oui | oui |
| Changer la liste des membres, fermer la boîte | non | oui |

- **Liste** : l'administrateur qui invite, retire ou nomme envoie les empreintes et les rôles, avec l'époque du groupe. Une époque
  plus ancienne que la dernière reçue est refusée. La liste ne dépend que de l'état MLS : deux administrateurs à la même époque
  envoient la même.
- **Invité** : il reçoit avec `S_conv` un jeton d'accès, tiré du jeton de l'administrateur qui l'invite, dont l'empreinte est dans la liste.
  En acceptant, il l'échange contre l'empreinte du sien ; le jeton d'accès ne vaut plus rien.
- **Débit** : 60 dépôts par minute et par membre, plutôt que par boîte : un membre bruyant n'empêche plus les autres d'écrire.

### Écarté : renouveler le secret de la boîte à chaque retrait

Un secret neuf tiré de l'époque MLS exclut bien le retiré, mais :

- tout membre en place connaît le secret : chacun peut toujours fermer la boîte ou changer les lecteurs ;
- qui n'est pas en ligne au moment du retrait (nouveau téléphone, invitation en attente) n'a plus de clé valable, et ne peut pas
  lire le point qui la lui rendrait. Il faut lui renvoyer le secret par un autre membre, en ligne ;
- déplacer la boîte à chaque fois perd les curseurs et les trames en attente, et relie l'ancienne à la nouvelle.

Plus de code, plus de cas rares, moins de protection.

## 3. Ce que le serveur apprend de plus

- **Gardé** : la boîte est celle d'un groupe et l'époque de sa dernière liste (le point donnait déjà l'époque) ; parmi ses
  empreintes, **lesquelles administrent**. Un rôle d'administrateur anonyme devient donc visible. Depuis D42-279, un bit de plus : le
  point gardé vient, ou non, d'un administrateur, sans dire lequel ; le serveur le voyait déjà à la pose.
- **Vu au passage, jamais gardé** : l'empreinte qui dépose. Il le déduisait déjà : la même connexion est abonnée avec elle.
- **Ni compte ni nom.** Une empreinte ne sert qu'à une boîte : deux groupes d'un même membre ne se relient pas par elle.
- Une invitation en attente est inscrite comme un membre : rien ne l'en distingue. Contrepartie : tant qu'elle attend, les
  messages restent chiffrés au serveur jusqu'aux 7 jours, comme pour un membre au téléphone éteint.

## 4. Ce que peut faire une app modifiée

| Geste | Arrêté par |
|---|---|
| Retiré, ou invité écarté : déposer, poser ou lire le point, changer la liste, fermer | Serveur : « boîte inconnue » |
| Retiré : lire ou acquitter à la place d'un membre | Serveur : le jeton du membre ne se calcule plus |
| Membre : changer la liste, fermer la boîte | Serveur : pas administrateur |
| Membre : saturer la boîte | Serveur : 60 dépôts par minute, changer de jeton n'y change rien ; puis retrait |
| Membre : trames volatiles, recopiées à 200 connexions sans être comptées | Serveur : refusées dans un groupe, où aucune app n'en envoie (1er janvier 2027) |
| Membre : dire cent fois qu'il part, pour remplir l'état des administrateurs | Leur app : un seul retrait gardé (1er janvier 2027) |
| Administrateur retiré : se servir des invitations qu'il a faites | Retirées avec lui ; un Commit qui en garde une est refusé par chaque membre |
| Administrateur : attribuer son invitation à un autre, pour qu'elle lui survive | Chaque membre : Commit refusé |
| Membre qui a proposé quelqu'un, puis retiré : se servir du jeton qu'il lui a donné | L'invitation porte aussi son nom : elle part avec lui |
| Membre : dire qu'un contact est d'accord alors qu'il ne l'est pas | Rien à gagner : le contact entre lui-même ou n'entre pas |
| Contact : se dire d'accord sans qu'on lui ait rien proposé | L'app du membre l'ignore ; sans administrateur, rien ne s'ouvre |
| Rejouer une ancienne liste | Serveur : époque dépassée |
| Membre, puis retiré : laisser un faux point d'une époque énorme | Serveur : le point d'un administrateur remplace celui d'un membre, quelle que soit son époque ; celui du retrait suit la liste (D42-279) |
| Membre : gêner le point d'un administrateur en cours d'envoi | Serveur : morceaux d'un membre et d'un administrateur tenus à part |
| Administrateur : laisser un faux point, puis perdre son rôle ou partir | Serveur : sa liste change, son point ne vaut plus que celui d'un membre |
| Rôle ou retrait annoncé au serveur, pas au groupe | Sans effet sur le groupe : MLS seul décide des membres et des clés |

**Ce qui reste possible :**

- un administrateur en place peut fermer la boîte ou bloquer sa liste (époque énorme) : il pouvait déjà détruire le groupe ;
- un membre en place peut encore poser un faux point (D42-279) : qui entre ou revient attend, ou, si le point est bien imité, croit l'état
  inventé, jusqu'à se croire retiré. Cela dure jusqu'au prochain Commit d'un administrateur : un geste, ou sa clé, renouvelée une fois par
  jour quand il a écrit. Qui est déjà dans le groupe ne relit le point que s'il reçoit des trames qu'il ne sait pas lire : un faux point seul
  ne l'atteint pas, un faux point bien imité et de telles trames peuvent le faire revenir dans l'état inventé ou, si elles se disent d'une époque à venir,
  se croire retiré ;
  un administrateur remplace ce point au Commit suivant. Le serveur ne peut pas juger un point scellé ; refuser ceux des membres
  bloquerait les retours tant qu'aucun administrateur n'est en ligne ;
- un administrateur en place peut faire de même contre les autres administrateurs, jusqu'à ce qu'ils lui retirent son rôle ;
- un sondage compte un vote d'après l'heure que dit le votant, pour ne pas perdre celui d'un téléphone éteint à la fin : une app modifiée
  peut donc voter après la fin, chez tous, tant que le sondage est affiché ;
- un invité qui n'a pas répondu a les droits d'un membre jusqu'à ce qu'on retire
  l'invitation ;
- entre le Commit de retrait et la liste, une requête s'écoule ; si l'app de l'administrateur est tuée là, la liste part à son
  retour ;
- base du serveur perdue ou boîte échue : un retiré peut recréer la boîte avant un administrateur. Le groupe est alors à refaire.

## 5. Cas

- **Nouveau téléphone** : la clé d'appareil revient du coffre, donc le même jeton. Le membre est toujours inscrit : il lit le point et
  revient. Une invitation pas encore acceptée est à renvoyer.
- **Changement d'administrateur** : la liste qui suit le Commit change les rôles ; l'ancien administrateur l'envoie lui-même, avec le
  droit qu'il a encore.
- **Nommé, il agit avant que la liste qui le nomme n'arrive** : sa liste est refusée, puis redite chaque minute tant qu'il administre.
- **Dernier administrateur qui part** : il attend que le serveur connaisse son remplaçant.
- **Deux retraits en même temps** : la boîte ordonne les Commits, le second est refait à l'époque suivante. Sa liste contient les deux
  retraits ; si l'autre arrive après, son époque est dépassée.
- **Entrée pendant un retrait** : une liste partie avant l'entrée porte encore l'invitation du nouveau membre. Le serveur retient le
  jeton d'accès que chacun a échangé contre sa place : il lui garde cette place, avec le rôle que dit la liste. Une liste sans ce jeton
  l'écarte et l'oublie.
- **Copie à part** : un téléphone entre par un point dépassé, quand l'auteur du dernier Commit s'éteint avant de poser le sien. Les
  trames de son époque lui sont illisibles, comme les siennes aux autres. Chacun relit alors le point : égal à sa copie, il reste ;
  différent, il rentre par lui, redit ses derniers messages, et la discussion dit « Des messages se sont peut-être perdus ».
- **Gestes combinés** : un seul Commit ne peut pas inviter puis nommer la même personne, ni la retirer puis la réinviter ; l'app en fait deux.
- **Départ dit pendant que le seul administrateur est dans une copie à part, ou n'a plus son ancien téléphone** : il ne le lit pas, et le
  membre parti reste dans sa liste jusqu'à ce qu'il le retire. Un autre membre ne peut pas le redire : il pourrait mentir.
- **Base du serveur perdue** : un administrateur recrée la boîte avec la liste ; les autres attendent.

- **Dernier administrateur dont le compte est supprimé** : la nomination de son remplaçant, la liste et le départ sont scellés
  d'avance et déposés dans cet ordre, même si l'app est fermée entre-temps.
- **Membre qui propose un contact (D42-265)** : il lui propose le groupe dans leur discussion, sans rien qui l'ouvre. Le contact accepte ;
  le membre le présente alors au groupe, avec l'empreinte du jeton d'accès qu'il lui donnera. Un administrateur l'admet : l'invitation
  est au nom des deux, administrateur et membre, et tombe si l'un part. Le membre envoie `S_conv` et le jeton, le contact entre seul. Ni
  le secret ni le jeton ne passent par le groupe ; l'administrateur n'a pas besoin de connaître le contact. Le serveur ne voit que des
  messages ordinaires, puis une liste.

### À décider par le propriétaire

- **Lien du groupe (D42-265, 24 h, une personne)**. Ce qui existe suffit : le lien personnel de qui invite, la demande reçue, puis l'invitation au
  groupe (un membre propose, un administrateur admet). Il manque l'enchaînement automatique. Proposé : la demande prouve le lien dont elle
  vient, l'app de qui l'a donné se souvient du groupe, et l'accepter envoie aussitôt l'invitation. La personne devient alors un contact de qui
  a donné le lien. Une entrée sans devenir contact demanderait une demande d'un genre nouveau.
- **Message protégé dans un groupe**. Proposé : chaque membre l'ouvre pour lui, une fois, avec son visage ou son empreinte ; l'auteur voit qui
  l'a ouvert ; un échec n'est dit qu'à l'auteur, et seule la coche « vérifié » que l'auteur donnait à ce membre tombe. La question reste réservée
  aux discussions à deux.

## 6. Protocole

- `0x0F` au nom d'un membre : `jeton 32 ‖ message` `0x02`, `0x04`, `0x06`, `0x07`, `0x0D`, `0x10` ou `0x11`. Sans lui, une boîte de groupe
  répond « inconnue » ; avec lui, une boîte à deux aussi.
- `0x10` liste d'un groupe : `id ‖ ecriture 32 ‖ époque u64 ‖ n u8 ‖ n × (empreinte 32 ‖ administrateur u8) ‖ longueur u16 ‖ jeton
  « demande »`. Boîte absente : créée contre le jeton. Présente : par un de ses administrateurs. Au moins un administrateur.
- `0x11` prendre sa place : `id ‖ ecriture 32 ‖ empreinte 32`, au nom du jeton d'accès. L'invité lit la boîte
  depuis ce que l'administrateur avait lu en l'inscrivant, pas depuis son arrivée : deux personnes entrées presque ensemble verraient sinon chacune un groupe sans l'autre.
  Les messages d'avant son entrée lui restent illisibles. Réponses de `0x10` et `0x11` : la boîte, comme `0x05`.
- `0x05` et `0x09` sur une boîte de groupe : le premier refusé, le second à un administrateur.
