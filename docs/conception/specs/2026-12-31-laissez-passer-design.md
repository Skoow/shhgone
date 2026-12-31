# Laissez-passer d'une heure (D42-228, D42-247)

Décidé par le propriétaire (D42-228) : ouvrir ou garder la connexion des boîtes exige un jeton anonyme, signé seulement pour une session
d'app ouverte. Téléphone déconnecté, remplacé ou banni : plus aucun accès au bout d'une heure au plus. Ici, comment.

## 1. En bref

- **Jeton** : Privacy Pass type 2 (RFC 9578, RSA aveugle RFC 9474), bibliothèques déjà en place, aucune dépendance de plus.
- **Clé** : une par **demi-heure**, acceptée **une heure** depuis son début. Une clé par heure obligerait tous les téléphones à
  renouveler à la même seconde, ou à déborder de l'heure promise. Avec deux clés qui se chevauchent : jamais plus d'une heure
  d'accès après une déconnexion (à 5 s près), et 20 minutes pour étaler les demandes.
- **Demande** : `POST /api/directory/passes` (session de l'app, attestée quand l'attestation est allumée), toujours **6 jetons** : 4 identités au
  plus, une vérification, un départ. Le nombre demandé ne dit donc pas combien d'identités a la personne.
- **Présentation** : premier message de la connexion (`0x0E`), puis un nouveau jeton sur la connexion ouverte avant la fin du précédent.
  Rien d'autre n'est lu avant ; 10 s pour le présenter. Refusé ou échu : fermeture 4008.

## 2. La clé

- Tirée d'avance par le ménage du serveur, gardée dans `comptes.db` (`annuaire_cles`, sorte 4, jamais sauvegardée), effacée après le lendemain.
  Un redémarrage n'invalide donc aucun jeton. Une clé volée permet de fabriquer des jetons jusqu'à sa fin, jamais de lire : il faut
  encore les secrets de la boîte.
- **Horloge** : celle du serveur seule. Il rend la durée qui reste, l'app compte avec son horloge monotone (D42-218).
- **La même clé pour tous** : sinon le serveur reconnaîtrait un compte à sa clé. La clé vient de la session ; chaque connexion des boîtes, sans
  session, reçoit d'abord les empreintes des clés (demi-heure passée, en cours, suivante ; `0x8A`). L'app compare **avant** de présenter son
  jeton : clé différente, elle ne présente rien, ferme et le signale. Pour marquer quelqu'un, le serveur devrait déjà savoir quelle
  connexion est la sienne.

## 3. Usage, reconnexions, plafond

- Un jeton sert **toute sa durée**, pour **une seule identité** et **une seule connexion à la fois** : une nouvelle connexion avec le même jeton
  ferme l'ancienne. Réseau instable : aucun jeton de plus, aucune signature. Le serveur relie ainsi les connexions d'une même
  identité, ce que ses boîtes lui disent déjà.
- Rien n'est écrit sur le disque du serveur ; l'empreinte du jeton est en mémoire tant que la connexion vit.
- Plafond : **24 lots par compte et par heure** (2 suffisent). Il borne le calcul, 0,4 s de processeur par compte et par heure.
- L'app garde ses jetons sur l'appareil avec sa réserve de jetons (chiffrée, effacée par « Se déconnecter »), chacun avec son identité. Réveillée
  par une notification, elle ouvre sa connexion sans rien demander si le jeton vaut encore.

## 4. Coût

Mesuré le 30 décembre 2026 (Xeon 2,3 GHz, un cœur) : signature 2,95 ms, lot de 6 en 17,7 ms, vérification 0,04 ms, clé neuve 55 ms.

| 20 000 téléphones | Calcul |
|---|---|
| Tous connectés en permanence, 6 jetons toutes les 30 min | 240 000 signatures/h, 708 s de processeur par heure : **3,3 % de 6 cœurs** |
| Pointe, demandes étalées sur 20 min | 100 signatures/s : 0,3 cœur |
| Tous de retour après plus d'une heure de panne | 354 s de calcul, 2 signatures à la fois : tous servis en 3 min |

Ça tient. Deux signatures à la fois au plus, dans une file à part (512 comptes, 15 s) : le reste du serveur garde ses cœurs.

## 5. Ce que le serveur apprend

- Par compte : qu'un téléphone connecté demande un lot toutes les demi-heures, donc qu'il est en ligne. Il le savait déjà par la session.
- **Heure** : au renouvellement, la demande part à un moment tiré sur 20 min, et chaque connexion présente son jeton à un autre moment, tiré sur
  8 min au plus. À la première ouverture depuis une heure, la demande et la connexion se suivent de près : retarder l'une retarderait les
  messages. Le serveur peut alors rapprocher un compte et une connexion **par l'heure et par l'adresse IP**, comme avant : l'app
  lit déjà son compte à l'ouverture. Le jeton n'ajoute aucune preuve, il n'enlève pas ce rapprochement.
- Rien de tout cela n'est gardé ni journalisé.

## 6. Quand ça va mal

- **Signature lente ou en panne** : l'app redemande de 5 s à 5 min d'intervalle ; elle a au moins 10 min devant elle. Au-delà, la connexion se ferme : les
  messages reçus attendent sur le serveur (7 jours), ceux à envoyer dans l'app. **Aucun n'est perdu**, ils sont en retard.
- **Appel en cours** : le son passe par WebRTC et le relais, sans jeton (identifiants du relais : 4 h). Le moteur ne tient plus l'autre pour
  disparu quand la connexion des boîtes se tait **et que le lien direct tient** ; avant, il raccrochait au bout de 40 s. Lien direct coupé aussi :
  raccroché après 16 s, comme avant.
- **Compte supprimé** : son téléphone doit encore effacer ses messages chez ses contacts (D42-236), sans session. Le serveur reconnaît le jeton de
  session d'un compte supprimé et lui signe **6 lots en tout**, jamais plus : 6 h d'accès au plus. Un téléphone seulement déconnecté,
  remplacé ou banni n'en a aucun.
- **Fichier déjà ouvert** : son jeton de transfert vaut 6 h, pour ce fichier seulement.

## 7. Qui empêche quoi (audit §6)

| Attaque | Réponse |
|---|---|
| App modifiée sans session, bannie ou non attestée | pas de signature ; connexion fermée au bout de 10 s, ou à la fin de l'heure |
| Réserve d'avance | impossible : seule la clé de la demi-heure en cours signe |
| Jeton donné à un complice | il ouvre une connexion, une heure ; il faut encore les secrets d'une boîte. Un compte ouvert peut le refaire : **non empêché** |
| App modifiée d'un compte supprimé, qui ne s'efface pas | 6 lots en tout, comptés dans la base : 6 h au plus |
| Jeton rejoué | il ferme la connexion d'avant ; aucune place de plus |
| Rafale de faux jetons | clé inconnue refusée sans calcul ; limites par adresse et par connexion, vérification en 0,04 ms |
| Serveur malveillant | peut refuser l'accès (il le pouvait déjà) ; peut marquer une clé, vu par §2 ; peut rapprocher par l'heure et l'adresse (§5) |

**Limites** : une app modifiée garde ce qu'elle a déjà reçu ; appel commencé et fichier ouvert continuent après la déconnexion (4 h et 6 h au plus).
