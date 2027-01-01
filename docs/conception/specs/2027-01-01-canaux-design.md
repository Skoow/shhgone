# Canaux : des administrateurs publient, les abonnés ne se voient pas

1er janvier 2027. Validée dans ses grandes lignes par le propriétaire (D42-289), revue le même jour avant le code. Remplace `2027-01-01-canal-design.md`.
Autres décisions : D42-202, D42-206, D42-256, D42-276, D42-280, D42-287. **Fermé (`SHH_CANAUX=0`) tant que tout n'est pas relu.**

## 1. Ce que chacun voit

- **Abonné** : les publications et le **nombre** de membres. Jamais qui ils sont, **ni qui administre** : deux publications portent la même clé si elles ont le même auteur, rien de plus.
- **Administrateur** : les demandes d'entrée, qu'il accepte ou non, les membres et leur profil, qui a réagi, qui a publié.
- **Serveur** : une boîte de canal, ses jetons anonymes, lesquels administrent et **combien**, les tailles et les heures. Ni nom, ni contenu, ni lien avec un compte. Qui publie : §5.

Le nombre affiché est écrit par l'administrateur dans l'avis du canal, chiffré et signé. Il ne vient pas du serveur, qui pourrait mentir.

## 2. Pourquoi pas un groupe MLS

Chaque membre d'un groupe MLS reçoit les clés, les noms et les allées et venues de tous les autres. Une app modifiée les lirait. Écartés aussi : une discussion à deux
par abonné (chaque publication part 1 000 fois) et la clé remise par ces discussions (1 024 boîtes au plus par connexion, un second administrateur ne joint pas les abonnés
du premier).

**Retenu** : une clé du canal, remise à chacun dans un colis scellé pour lui (HPKE) et signé. Mesuré le 1er janvier 2027, machine de développement : environ 1,3 Ko et
0,1 ms par colis, soit 1,3 Mo et 0,1 s pour 1 000 abonnés.

**Changé depuis la première version** : les administrateurs ne forment plus de groupe MLS entre eux. Ils reçoivent la clé par les mêmes colis. Ce groupe ne protégeait rien
de plus (un nouveau téléphone y revient aussi par un point gardé au serveur) et ajoutait un second mécanisme à tenir d'accord avec le premier.

## 3. Construction

Aucune bibliothèque de plus : HKDF et HMAC-SHA-256, AES-256-GCM, Ed25519, HPKE (X-Wing), celles des demandes de contact.

- **Secret du canal**, 32 octets, pour toujours : il désigne la boîte et scelle l'avis. Comme `S_conv` d'un groupe, il ne donne aucun droit.
- **Identifiant** : empreinte du secret et de la clé du fondateur. Chaque signature le porte : rien ne passe d'un canal à l'autre.
- **Membre** : un jeton (D42-276) et une clé de signature, tirés de sa clé d'appareil et du secret ; son identité certifie l'ensemble. Rien de commun à deux canaux.
- **Clé du canal** : 32 octets au hasard, numérotés. Elle chiffre les publications. Jamais écrite dans le coffre.
- **Clé d'auteur** : chaque administrateur a la sienne, propre au canal, que son identité certifie. Le certificat n'est lu que des administrateurs. Le serveur tient la liste de
  ces clés, sans dire de quel jeton ; chaque app ne montre que ce qu'une clé de cette liste a signé.
- **Publication** : texte signé par cette clé, puis chiffré. La signature couvre le canal, le numéro de clé, l'empreinte du texte et celle du bloc d'auteur.
- **Bloc d'auteur** : l'identité de l'auteur et son certificat, scellés (HPKE, X-Wing) vers une clé du serveur. Il voyage **dans** la publication chiffrée : le serveur ne le reçoit qu'avec
  un signalement, et l'abonné ne peut pas l'ouvrir. 1 232 octets par publication.
- **Avis** : nom, photo, durée, nombre de membres, clé de réponse, empreinte de la liste. Scellé sous le secret, numéroté, signé. Un avis plus ancien est refusé.
- **Suite des administrateurs** : chaque nomination et chaque retrait sont signés par un administrateur du moment, depuis le fondateur, et chaînés. Une app refuse une suite qui ne
  prolonge pas celle qu'elle connaît. 64 changements et 10 administrateurs au plus.
- **Secret des administrateurs** : ouvre la liste, les demandes et les réponses. Au coffre de chaque administrateur. Renouvelé quand l'un d'eux part ; l'ancien reste lisible des autres.
- **Liste** : une fiche scellée par membre, au serveur. Son empreinte est dans l'avis : avant de remettre une clé, l'app compare la liste entière. Un membre glissé par le
  serveur, même aidé d'un ancien administrateur, arrête tout.

### La clé fixe de l'abonné : supprimée

Première version : la clé qui ouvre les colis ne changeait jamais. Volée plus tard, elle rouvrait tout le trafic enregistré depuis l'entrée (limite élevée).

Maintenant, l'app de l'abonné tire **une paire neuve au hasard à chaque colis reçu**, dépose la clé publique au serveur, signée, et efface l'ancienne. L'administrateur s'en sert à la
remise suivante. Ni échange de plus, ni administrateur en ligne. Comme la clé du canal change au plus tard tous les 7 jours où l'on publie, et s'efface 7 jours après sa
remplaçante, un téléphone volé n'ouvre qu'environ **deux semaines** de trafic enregistré.

Contrepartie : un nouveau téléphone n'a plus la clé. Il en dépose une, et lit dès qu'un administrateur ouvre l'app. Ni la clé du canal ni cette paire ne vont au coffre : un ancien
coffre enregistré les rendrait.

### Vie du canal

- **Entrée.** Lien ou QR permanent, même forme que D42-282, qui reste bon quand les administrateurs changent. L'arrivant voit le nom du canal et envoie sa fiche, son nom certifié par
  l'annuaire et sa photo, scellés vers les administrateurs, contre un jeton anonyme. Un administrateur accepte ou non. 200 demandes en attente, 7 jours.
  Rien d'antérieur à l'entrée n'est donné par le serveur.
- **Retrait.** Accès coupé tout de suite, clé changée avant la publication suivante : dix retraits font un changement.
- **Départ.** Jeton effacé tout de suite. La fiche scellée attend au serveur : l'app d'un administrateur la retire de la liste, puis change la clé avant de publier.
  Sans elle, la liste ne correspondrait plus à son empreinte.
- **Administrateur parti ou retiré** : clé du canal et secret des administrateurs changés par un autre administrateur, lien remplacé.
- **Deux administrateurs à la fois** : chaque changement porte le numéro d'avis suivant ; le serveur n'en accepte qu'un, l'autre est refait.
- **Dernier administrateur** : il nomme quelqu'un ou ferme le canal. Sur un nouveau téléphone, seul, il fait une clé neuve avec le secret de son coffre.
- **Réactions et votes** : un seul bloc par abonné, signé et scellé vers les administrateurs, remplacé à chaque changement. Personne ne réagit donc deux fois. L'app d'un administrateur
  publie les totaux, une fois par minute au plus.
- **Fichiers** : 50 Mo au plus, envoyés une fois, effacés à leur heure.
- **Effacement** : compté depuis la publication, 7 jours au plus. Aucun accusé de lecture, même pour les administrateurs.
- **Clé d'auteur à la fin** : elle finit avec le rôle, et le serveur l'efface **8 jours après** : la vie d'une publication, le temps de la signaler. Canal fermé : toutes, tout de suite.
- **Signalement** : l'empreinte de la publication, sa signature et le bloc d'auteur. Le serveur vérifie la signature, jamais le texte, puis ouvre le bloc et trouve l'auteur.
  Un administrateur ne peut pas nier ce qu'il a publié.
- **Auteur introuvable** (bloc faux, compte effacé) : le canal ne publie plus, et passe en tête de la file du propriétaire avec cette mention. Il décide : laisser publier, ou fermer. Rien ne se ferme tout seul.
  Une publication jugée ne suspend pas deux fois. 20 signalements à lire au plus par canal ; leurs photos ne sont pas gardées.
- **Qui signale** : tout lecteur peut le faire, sans avoir parlé à l'auteur ; le seuil de dix personnes (D42-285) reste le même.

## 4. Attaques (`docs/suivi/2026-12-26-audit-securite.md` §6)

| Attaque | Arrêtée par |
|---|---|
| Abonné, même avec une app modifiée : voir qui sont les autres, ou qui administre | Rien ne lui parvient des uns ; des autres, une clé propre au canal et un bloc qu'il ne sait pas ouvrir |
| Serveur : ouvrir un bloc d'auteur sans signalement | Le bloc est sous la clé du canal, qu'il n'a pas |
| Lecteur : signaler une publication inventée, changée, ou accuser quelqu'un d'autre | Signature de la clé d'auteur sur tout ; certificat de l'identité dans le bloc |
| Administrateur : reprendre la clé d'un autre canal pour le faire suspendre | Une clé n'est inscrite que dans un canal |
| Abonné : publier, lire la liste, les demandes ou les réponses | Serveur (rôle du jeton), puis chaque app (signature d'un administrateur) |
| Abonné : réagir deux fois, ou pour un autre | Un bloc par jeton ; signature de la fiche |
| Abonné retiré : lire la suite | Serveur, puis clé neuve |
| Arrivant : se faire passer pour quelqu'un | Certificat de l'identité, nom signé par l'annuaire |
| Serveur : donner sa propre clé à la place de celle d'un abonné | Clé signée par le membre |
| Serveur : ajouter un membre, en remettre un retiré | Empreinte de la liste, dans l'avis signé |
| Serveur : rejouer un avis, un colis, une réponse | Numéros croissants, colis lié à son numéro et à sa clé |
| Ancien administrateur : publier, nommer, distribuer une clé | Serveur, puis suite des administrateurs |
| Deux textes différents sous un même chiffré | Chaque texte est signé : il engage son auteur |
| Entrées mal formées, dix-millième demande | Tailles vérifiées avant toute clé ; 1 000 membres, 200 demandes, 20 versions, 60 dépôts et 60 réponses par minute et par membre, octets comptés dans le budget |
| Compte bloqué (D42-287) | Créer et entrer demandent un jeton « demande », refusé dès le 1er blocage |
| Traces | Ni nom, ni compte, ni IP ; fermer efface fiches, colis, réponses et clés d'auteur ; quitter aussi, sauf la fiche scellée (jusqu'à l'avis suivant) et la clé d'auteur (8 jours). Le jeton d'un canal fermé reste, pour que chacun l'apprenne, jusqu'à la purge |

## 5. Limites

- **Élevée. Aucun regard extérieur** (D42-289). Chaque pièce est reconnue, mais l'assemblage est le nôtre. Notre propre relecture ne vaut pas celle d'un expert indépendant.
- **Moyenne. Environ deux semaines** de trafic enregistré s'ouvrent avec un téléphone volé et déverrouillé ; davantage si l'abonné n'a pas ouvert l'app depuis plus longtemps. Un groupe MLS fait mieux.
- **Moyenne. Serveur complice d'un administrateur retiré** : un abonné qui n'a pas encore reçu l'avis du retrait, un arrivant ou un téléphone neuf peuvent être trompés. Qui a reçu l'avis ne l'est plus.
- **Moyenne. Un administrateur modifié** peut recopier la liste, annoncer un faux nombre ou de faux totaux, ou vider le canal.
- **Moyenne. Qui publie.** Ce que le serveur **garde** ne le dit pas : ni la publication, ni la clé, ni les journaux (essais). Mais **en direct**, un serveur malveillant voit le jeton qui
  dépose, et peut noter que deux publications viennent du même administrateur anonyme. Il peut aussi rapprocher un jeton d'une clé au moment d'une nomination ou d'un départ. Un
  signalement lui nomme l'auteur : s'il a tout noté, il peut alors rattacher à cette personne ses autres dépôts dans ce canal. Aucun texte de l'app ne promet le contraire.
- **Moyenne. Bloc faux.** L'app officielle n'en fait pas, et personne ne peut le voir avant un signalement : le vérifier demanderait d'assembler nous-mêmes des pièces de chiffrement, refusé. Un
  administrateur malveillant peut donc faire **suspendre son propre canal sans être désigné**, ou, avec l'accord d'un complice, faire désigner ce complice. Il ne peut nommer personne contre son gré.
- **Faible.** Le serveur apprend **combien** d'administrateurs a un canal. Il le savait déjà par leurs droits ; la liste des clés d'auteur le redit, et compte ceux partis depuis moins de 8 jours.
- **Faible.** Administrateur dont le compte a été supprimé : sa publication signalée suspend le canal. Fermer un canal suspendu efface aussi les textes de ses signalements.
- **Moyenne. Nom, photo et nombre de membres** : lisibles d'un ancien abonné que le serveur aiderait. Les publications, non.
- **Moyenne. Le serveur peut taire une publication** sans que cela se voie.
- **Faible.** Demandes, totaux et clé d'un nouveau téléphone attendent qu'un administrateur ouvre l'app. Un abonné peut recopier ce qu'il lit. Un signalement apprend au serveur que l'auteur visé administre un
  canal. Un abonné retiré peut redemander avec une autre identité.
- **Faible, écart à D42-280** : un compte bloqué ne crée ni ne rejoint de canal dès le 1er blocage, au lieu du 3e. Un jeton propre aux canaux le corrigerait.
- **Légal, à confirmer par l'avocat** : l'entrée acceptée par une personne semble garder le canal hors de la « diffusion au public » (considérant 14 du règlement 2022/2065).

## 6. Étapes

1. **Formats** (`engine/salon/src/canal.rs`) et vecteurs communs (`engine/vectors/canal-v1.json`).
2. **Serveur** (`server/internal/boites/canaux.go`, `suspension.go`, `server/internal/annuaire/canaux.go`) : droits, bornes, purge, banc de chaque route (canal de 1 000 membres, machine de développement : 0,01 à
   2 ms), fermé par `SHH_CANAUX`. Un membre n'entre que s'il a une demande en attente : même un administrateur modifié ne fait pas entrer un compte bloqué.
3. **Logique du client** (`engine/messagerie/src/canaux.rs`) : création, entrée, retrait, renouvellement, reprise après coupure.
4. **Pont vers l'app**, puis essais face au vrai serveur avec une app modifiée et 1 000 abonnés.
