# Écrire à un membre d'un groupe, et lien d'un groupe (D42-280)

**Codé : le moteur, le serveur, le pont et l'app. Les groupes restent fermés.** S'appuie sur `2026-12-31-boites-de-groupe-design.md` et sur la demande de contact existante.

## 1. Écrire à un membre hors contacts

**Ce que voit la personne** : une vraie discussion dès le premier message. En haut, le groupe commun, « Ajouter » et « Bloquer ». Répondre suffit à continuer ; personne ne devient contact tout seul ; pas d'appel.

**Comment** : rien de neuf pour le serveur.

1. L'app cherche le membre (`ChercherMembre`, codé) et envoie une demande ordinaire, avec son premier message.
2. Chez l'autre, l'app compare la clé d'identité de la demande à celles des membres de leurs groupes (`groupes_communs`, codé). Trouvée : elle montre une discussion, pas une demande.
3. **Répondre** accepte la demande avec une marque « hors contacts », gardée dans le coffre. La discussion chiffrée s'ouvre à ce moment.
4. **Ajouter** retire la marque, chez soi seulement : l'autre garde la sienne jusqu'à ce qu'il ajoute aussi. **Bloquer** est le blocage de toujours.

**Écart signalé, à confirmer par le propriétaire.** La première version disait « des deux côtés ». Ce serait contraire à « personne ne devient contact tout seul » : une app modifiée n'aurait qu'à ajouter quelqu'un pour pouvoir l'appeler.
Conséquence : l'appel ne sonne que chez qui a ajouté ; il faut donc que les deux s'ajoutent pour s'appeler dans les deux sens.

**Dans le moteur** : champ facultatif `hors` du contact dans le coffre privé, écrit seulement s'il est vrai (vecteurs `coffre-prive-v1.json`, `contact_hors`) ; le même dans l'état gardé d'une demande envoyée. Une version plus ancienne garde ce champ sans le comprendre.
Tant qu'il est là, tout message d'appel est jeté, dans les deux sens. Un contact déjà ajouté ne redevient jamais « hors contacts ».

**Jusqu'à la réponse, un seul message.** L'app de qui écrit le dit : « En attente d'une réponse ». C'est ce qui permet au serveur de tenir la limite : tant que personne n'a répondu, il n'existe aucune discussion où écrire, et
chaque message de plus coûterait une demande.

**Ce message reste**, app verrouillée ou relancée : chez qui l'a écrit, 30 jours au plus, la vie d'une demande ; une réponse donnée, il suit chez les deux la durée de la discussion, comptée depuis cette réponse. Il est gardé
sur l'appareil, scellé avec les réglages de l'app (`local.dart`), et part avec la discussion.

| App modifiée | Qui l'arrête |
|---|---|
| Se dire membre d'un groupe commun | l'app qui reçoit : elle lit la liste signée du groupe, pas ce que dit la demande. Sinon, c'est une demande ordinaire |
| Écrire à beaucoup d'inconnus | le serveur : un jeton anonyme par demande, 150 par jour et par compte (50 dans l'app) ; 200 demandes en attente par personne |
| Écrire dix fois à la même personne | le serveur pour le nombre, l'app qui reçoit pour le reste : une seule demande par identité est montrée |
| Appeler sans être contact | l'app qui reçoit ignore l'appel. Le serveur ne sait pas qui est contact de qui |
| Entrer dans un groupe pour en écrire à tous les membres | un administrateur accepte chaque arrivée ; puis les limites ci-dessus |

**Le serveur n'apprend rien** : il voit une demande comme les autres. **Limite** : il ne sait donc pas non plus qu'elle est non demandée ; sa borne vaut pour toutes les demandes d'un compte.

**Cas** : quitter le groupe ne ferme pas la discussion commencée. Qui ne se trouve pas par son nom ne reçoit rien. Le réglage « Membres de groupes » de D42-256 disparaît : « Qui peut me trouver » suffit.

## 2. Liens d'un groupe

Mêmes messages que le lien d'un canal (0x14, 0x17, 0x18, 0x1A, 0x1B), dans leurs tables à part (`lien_groupe.go`), ouverts même quand les canaux sont fermés :

- **Poser** : un administrateur seulement. « Pour une personne », 7 jours ; « Pour plusieurs », 7 ou 30 jours. Jamais sans fin. 20 liens en cours au plus par groupe (D42-304), les deux sortes ensemble ; en poser un ne touche pas aux autres. Chacun porte
  un secret ; le serveur n'en garde qu'une empreinte, l'heure de fin, s'il ne sert qu'une fois, et un bloc scellé avec le nom du groupe.
- **Supprimé tout seul** : pour une personne, dès que sa première demande est gardée ; pour plusieurs, à sa date. Au serveur, c'est immédiat ; à l'écran, un lien fini ne se montre plus, et un lien servi part quand un administrateur lit la demande.
- **Nommer** : le nom donné à un lien reste dans les données chiffrées de qui l'a créé. Ni le serveur ni les autres administrateurs ne l'ont : eux voient le lien sans nom, et peuvent le supprimer. 40 caractères au plus, contrôlés par le moteur ; gardé sept jours après la fin du lien, pour que la demande arrivée par lui dise encore « Par « Paul » ». Une app modifiée peut se donner des noms plus longs, à elle seule.
- **Pour une personne** : le lien meurt dès que la première demande est gardée, pas à l'accord, sinon plusieurs personnes pourraient demander avant la réponse. Refusée, la demande ne le ranime pas : l'administrateur en fait un neuf. Regarder le lien,
  ou une demande qui n'arrive pas, ne l'use pas. Deux demandes ensemble : la seconde ne trouve plus le lien dans sa transaction ; son jeton est perdu. Le serveur garde l'empreinte du lien mort jusqu'à sa fin : reposé (nom du groupe changé), il reste mort.
- **Ouvrir** : la page ou l'app montre le nom du groupe. La personne envoie sa demande, scellée vers les administrateurs, contre un jeton anonyme et la preuve anti-robot de l'inscription (`GET /api/captcha`, une fois, liée à la connexion, sans session donc sans compte). 100 en attente au plus, 7 jours ; la 101e est refusée (`RefusDemandes`, 11) sans prendre ni preuve ni jeton : « Trop de demandes pour l'instant, réessayez plus tard ».
- **Accepter** : toujours par un administrateur. L'arrivée est une invitation ordinaire ; personne ne devient contact. Le serveur n'accepte la réponse de l'administrateur qu'une fois la personne dans la liste ; la réponse prend la place de la demande, 7 jours, et s'efface quand la personne entre.
- **Supprimer** : ce lien cesse tout de suite, les autres restent ; les demandes déjà reçues aussi. Qui l'a déjà ouvert garde le nom du groupe, rien d'autre.

| App modifiée | Qui l'arrête |
|---|---|
| Entrer par le lien sans accord | le serveur : le lien ne donne aucun droit sur la boîte ; seule la liste d'un administrateur en donne un |
| Poser ou supprimer un lien, lire ou refuser les demandes sans être administrateur | le serveur, même réponse que pour un groupe inconnu |
| Un lien de 60 jours, sans fin, ou de 30 jours pour une personne | le serveur : 30 jours au plus, 7 pour une personne |
| Un 21e lien | le serveur : 20 en cours au plus ; l'app le dit avant |
| Servir deux fois un lien pour une personne, même au même instant | le serveur, dans la transaction qui garde la demande |
| Ranimer un lien mort en le reposant | le serveur ; un administrateur peut toujours en faire un neuf |
| Demander sans preuve, ou avec la même | le serveur : preuve vérifiée avant le jeton, et consommée |
| Remplir les 100 places | un jeton anonyme et une preuve par demande, par adresse une limite ; **limite** : 100 jetons, de quelques comptes, bloquent les arrivées. Supprimer le lien arrête les suivantes, l'administrateur refuse les autres |
| Prendre le lien d'un autre groupe ou d'un canal | le serveur : une empreinte déjà prise est refusée |
| Un administrateur retiré qui connaît le lien | il peut seulement demander. Le lien ne change pas à chaque départ, sinon un lien imprimé ne servirait plus |
| Demander au nom d'un autre | l'app de l'administrateur : la demande est signée par l'identité du demandeur |

**Ce que le serveur apprend** : combien de liens a un groupe, la fin de chacun, s'il est pour une personne, et combien de demandes attendent. Ni le nom du groupe, ni celui d'un lien, ni qui demande. Il ne garde pas
par quel lien une demande est venue : l'administrateur l'apprend par la clé qui l'ouvre, propre à chaque lien.
Un lien inconnu, fini ou supprimé reçoit `RefusRequete` tant que les canaux sont fermés, `RefusBoite` ensuite : l'app dit « Ce lien ne marche plus » dans les deux cas.

**Temps** (machine partagée) : poser 1,0 ms, ouvrir 0,01 ms, demander 1,2 ms avec 99 en attente, lire cinq demandes 0,6 ms, lire sa réponse moins de 0,01 ms. Changer la liste d'un groupe : inchangé (1,5 à 1,9 ms à 200 membres).

**Le secret du groupe n'est pas dans le lien.** Sinon, qui tient à la fois le lien et le serveur lirait la liste des membres dans le point de reprise. Le lien montre le nom ; le secret vient avec la réponse.

**Formats** (`engine/salon/src/lien_groupe.rs`, mêmes fonctions que le canal, aucune nouvelle primitive ; vecteurs `engine/vectors/lien-groupe-v1.json`) :

1. Pour chaque lien, une graine (32 octets), sa fin et sa sorte sont dans l'état signé du groupe, 20 au plus : tous les administrateurs ont les mêmes. Elle donne la clé HPKE des demandes, en suite hybride. L'état garde aussi les 20 dernières graines finies : les demandes reçues par un lien servi ou supprimé se lisent encore ; au-delà, non, et elles sont refusées d'office.
2. Secret du lien, 16 octets (22 caractères), dans l'adresse : SHA-256 de l'étiquette, de l'identifiant du groupe, de l'empreinte de la clé des demandes et d'un tirage. Il engage cette clé : le serveur ne peut pas mettre la sienne.
3. Accueil : identifiant, nom, clé des demandes et tirage, scellés avec une clé tirée du secret du lien. Qui ouvre refait le secret.
4. Demande, 12 288 octets, scellée vers la clé des demandes : certificat et signature de l'identité, entrée d'annuaire signée, photo, et un secret de réponse de 32 octets tiré au hasard. L'empreinte déposée est celle d'un jeton d'accès
   propre à ce groupe. La signature couvre le groupe, la clé des demandes et cette empreinte : recopiée ailleurs ou sous une autre ligne, la demande ne s'ouvre pas.
5. Accepter : `Admettre` avec cette empreinte, nouvelle liste au serveur, puis réponse de 512 octets : secret et nom du groupe, scellés avec le secret de réponse. Gardée à faire jusqu'à ce que le serveur l'ait prise, et envoyée une fois la liste et le point de reprise posés.
6. Le demandeur vérifie que l'identifiant du groupe est bien l'empreinte du secret reçu, puis entre comme tout invité.

**Dans l'app** (`engine/messagerie/src/conversations/liens.rs`) : un administrateur relit les demandes quand l'app revient devant, puis toutes les dix minutes ; une demande illisible ou d'un membre déjà là est refusée d'office. Lire la demande d'un lien pour une personne retire ce lien de l'état du groupe (`CouperLien`). Après un changement, l'app envoie au serveur la liste des liens gardés, qui supprime les autres, puis l'accueil de chacun : rejoué ou coupé au milieu, le résultat est le même. Un lien fini quitte l'état du groupe au lien suivant. Qui demande garde son secret de réponse sur le téléphone, avant que la demande parte, et relit de même sa réponse. Refusée ou échue, la demande disparaît de sa liste, sans message.

**Limites** :

- La graine du lien est lisible par tous les membres, car l'état du groupe l'est. Un membre qui tiendrait aussi le serveur pourrait lire les demandes (qui demande, son nom, sa photo). Par l'app, même modifiée, il ne les reçoit pas. Une correction existe, pas simple : une clé de demandes par administrateur, soit 1,2 Ko chacune dans l'état et l'accueil, à changer à chaque départ d'administrateur, ce qui romprait les liens imprimés. **Proposée, non retenue sans avis du propriétaire.**
- Qui reçoit un lien pour une personne peut le donner : c'est alors l'autre qui demande, et l'administrateur voit qui. Une app modifiée peut l'user avec une demande illisible : le lien paraît encore vivant à l'administrateur jusqu'à sa fin ; il en fait un autre.
- La preuve anti-robot est liée à l'adresse qui l'a demandée : si le téléphone change de réseau entre les deux, ou parle au serveur par deux adresses à la fois, elle est refusée et l'app propose de réessayer.
- Un membre à l'app modifiée peut lire le lien et le donner. Chaque arrivée reste acceptée par un administrateur.
- Le nom montré par le lien n'est pas signé : qui tient le lien et le serveur peut en montrer un autre. La demande va quand même au vrai groupe.
- Téléphone perdu entre l'accord et l'entrée : la place reste prise jusqu'à ce qu'un administrateur la retire.

## 3. Deux réglages d'administrateur

« Les membres peuvent inviter » et « Accepter chaque arrivée », écrits dans l'état MLS du groupe, comme son nom : signés par un administrateur, vérifiés par chaque membre, grisés pour les autres.

| Réglage | Tenu par |
|---|---|
| Seul un administrateur les change | chaque membre : un changement venu d'un autre est refusé |
| Les membres peuvent inviter : non | l'app de l'administrateur ignore la proposition. Le serveur n'accepte une nouvelle liste que d'un administrateur, donc personne n'entre sans lui |
| Accepter chaque arrivée : non | l'app d'un administrateur accepte seule les propositions des membres, une fois que la personne proposée a dit oui. Ne vaut jamais pour un lien |

Le serveur ne connaît pas ces réglages. Il tient l'essentiel : **personne n'entre sans un administrateur**, app modifiée ou non.

**Limites** : sans administrateur en ligne, une arrivée attend. Une proposition reçue avant que « Accepter chaque arrivée » soit éteint attend encore une personne ; groupe plein, elle reste à accepter à la main. Un administrateur qui a une app modifiée peut faire entrer qui il veut : c'est déjà son droit.

## 4. Ordre de construction

1. Moteur : marque « hors contacts », réponse, appel ignoré. **Fait** (1er janvier 2027), vecteurs et essai face au vrai serveur compris.
2. Moteur : les deux réglages. **Fait** (1er janvier 2027).
3. Serveur : lien et demandes pour une boîte de groupe ; banc de temps. **Fait** (1er janvier 2027).
4. Moteur : poser, ouvrir, accepter, couper. **Fait** (1er janvier 2027), essai face au vrai serveur compris.
5. Pont et app : **fait** (1er janvier 2027).
