# shhdrop-messagerie : logique du client, commune aux apps

Décision du propriétaire du 24 décembre 2026 (`docs/conception/specs/2026-12-24-messagerie-decisions-design.md`, §2) :
les écrans de la messagerie sont construits dans les apps iOS et Android (Flutter, moteur Rust commun). Le moteur
(`engine/core`, `engine/salon`) ne portait que la cryptographie et les formats ; la logique du client vivait en
TypeScript dans le site. Ce crate la porte, tranche par tranche, à comportement égal. Le site ne s'en sert pas
(aucune liaison WebAssembly) et reste tel quel.

## La forme : des événements entrent, des actions sortent

Une machine à états pure : ni réseau, ni horloge, ni stockage, ni aléa. L'app tient le WebSocket, les minuteurs,
la base et l'écran ; elle appelle

```rust
transport.traiter(&Contexte { garde, t, alea }, evenement) -> Vec<Action>
```

et fait les actions rendues, dans l'ordre. Les tests rejouent une suite d'événements et comparent les actions :
ils sont déterministes, et les mêmes suites servent de vecteurs communs (`engine/vectors/client-transport-v1.json`).

| Entre (`Contexte`, `Evenement`) | |
|---|---|
| `t` | horloge monotone, en ms, à chaque appel |
| `alea` | un tirage neuf du générateur du système (u16), à chaque appel ; ne sert qu'au délai de reconnexion |
| `garde` | l'état gardé, en lecture seule : par boîte, jeton d'écriture et boîte d'envoi |
| `Abonner`, `Envoyer`, `Oublier`, `Volatil` | ce que l'app demande pour une boîte |
| `Creer`, `PoserPoint`, `LirePoint`, `Relais`, `FermerBoite` | requêtes ; leur identifiant (16 octets tirés au hasard) est fourni par l'app |
| `Ouverte`, `Recu`, `Fermee` | vie de la connexion, avec son numéro |
| `Heure` | l'heure demandée par `Reveiller` est atteinte |
| `ReseauRevenu`, `ArrierePlan`, `PremierPlan` | réseau et premier plan |
| `Fait` | fin d'une étape, avec son issue (`Ok`, `Echec`, `Reseau`, `Conflit`) |
| `Fermer` | arrêt |

| Sort (`Action`) | |
|---|---|
| `Connecter`, `Fermer`, `Envoyer` | ouvrir le WebSocket binaire de `/api/boxes/ws` (ni paramètre ni sous-protocole, `Origin` absente), le fermer (code 1000), envoyer ces octets |
| `Reveiller { a }` | envoyer `Heure` à `a` ; remplace le réveil d'avant (un seul minuteur côté app) |
| `Etape` | à faire pour une boîte, puis répondre `Fait` : `Retirer` (ranger : envoi sorti de la boîte d'envoi), `Recevoir` (trame à déchiffrer, état et curseur à écrire), `Volatile`, `AJour`, et les signaux qui doivent être pris en compte avant la suite (`Trou`, `Refus`, `TropDeBoites`, `EnvoiRefuse`) |
| `Signaler` | à dire sans réponse attendue : `BoiteSuspendue`, `BoiteReprise` (suspension levée : à réabonner), `BoiteFermee` (conversation finie : tout effacer), `Fermeture(4003 ou 4007)`, `Conflit` |
| `Reponse`, `EnvoiRejete`, `VolatilPerdu` | issue d'une requête, d'un `Envoyer`, d'un `Volatil` |

Règles que la forme impose :

- **Gardé avant envoyé.** La machine n'écrit jamais l'état gardé : elle demande (`Retirer`) et relit `garde` à
  l'appel suivant. Un envoi ne part que s'il est dans `garde`.
- **Une étape à la fois par boîte.** Tant que `Fait` n'est pas revenu, rien d'autre n'arrive pour cette boîte
  (les messages reçus attendent en file) ; les autres boîtes avancent. Un `Fait` pour une étape inconnue est ignoré.
- **Événements d'une autre connexion ignorés.** Chaque `Connecter` porte un numéro ; `Ouverte`, `Recu` et `Fermee`
  le rappellent.
- **`Heure` en retard ou en avance : sans danger.** Les minuteurs échus sonnent dans l'ordre ; rien d'échu, rien ne
  se passe et le réveil est redemandé.
- **Lectures directes permises** (`Transport::pret`, `Garde::etat_envoi`) : elles ne changent rien.

Ce que l'app doit faire elle-même, que rien ici ne peut vérifier : répondre aux pings du WebSocket (le serveur
ferme après 45 s de silence), ne pas envoyer d'`Origin` étrangère, donner `Fermee` avec le code reçu, et ne jamais
journaliser un événement ou une action (jetons de lecture et d'écriture dedans ; ces types n'ont pas de `Debug`
pour cette raison).

## Porté dans cette tranche : le transport

| Fichier | Contenu | Porté de |
|---|---|---|
| `src/protocole.rs` | octets des demandes `0x01` à `0x09`, lecture de `0x81` à `0x88`, codes de refus (1 à 9) | `transport.ts` (codec) |
| `src/transport.rs` | la machine : abonnements par lots de 64 (1 024 par connexion), dépôts un à la fois par boîte et étalés (10 par seconde, rafale 30), acquittements, requêtes, reprise après coupure (1 s doublée jusqu'à 60 s, tirée entre moitié et tout ; ouverture bornée à 15 s), refus, 4003 et 4007, suspension après 3 échecs, arrêt | `web/src/messagerie/transport.ts` |
| `src/garde.rs` | ce que le transport lit de l'état gardé (jeton d'écriture, envois) ; `etat_envoi` ; le reste de l'état gardé : voir plus bas | `etat.ts` |
| `src/relais.rs` | réponse JSON du relais d'appel, vérifiée champ par champ | `web/src/appel/relais.ts` |

Tests : `tests/transport.rs` reprend sous le même nom les 44 scénarios de `transport.test.ts` (plus un : le compte
des échecs de suite, et cinq pour la boîte fermée) ; `tests/vecteurs.rs` rejoue `boites-ws-v1.json` (codec, puis les 5 scénarios
`vecteurs_boites_ws_v1` du site) et `transport-v1.json` ; `tests/banc` est le banc (fausses connexions, horloge
simulée, faux état gardé). Les deux tests du faux serveur de `transport.test.ts` ne sont pas repris : ils
éprouvent le faux serveur du site, pas le transport.

### Boîte fermée (pas sur le site)

Conception du 24 décembre §7 (D42-143, D42-150) : en bloquant, l'app demande au serveur de fermer la boîte, et
l'autre téléphone l'apprend à sa reconnexion, même des mois plus tard. Le site n'envoie ni ne lit ces messages ;
ils n'existent que dans ce crate.

- `Evenement::FermerBoite { id, boite, lecture }` envoie `0x09` (boîte abonnée ou non) ; réponse
  `Resultat::BoiteFermee`.
- Une boîte est **finie** dès que l'un de ces faits arrive : `0x88` (à la place de `0x85` à l'abonnement, ou en
  direct), refus 9 d'un dépôt, refus 9 d'une requête (`PoserPoint`, `LirePoint`, `Creer` sans jeton : la boîte est
  celle du jeton d'écriture), ou notre propre `FermerBoite` réussi.
- Finie : `Signaler(BoiteFermee(boite))` une seule fois, y compris chez celui qui a fermé ; l'app efface alors la
  conversation. La boîte est lâchée (file jetée), jamais réabonnée, `Abonner` est ignoré, `Envoyer` rend
  `BoiteFermee`, et ce que le serveur envoie encore pour elle (trame déjà en route, accusé, `0x85`) est ignoré.
  L'envoi en vol n'est ni retiré ni signalé refusé : tout part avec la conversation.
- Limites : le refus 9 d'une trame volatile porte un identifiant nul et n'est pas relié à une boîte (l'annonce
  `0x88` l'a déjà dit à tout abonné) ; la liste des boîtes finies ne vit que le temps du transport (à un
  nouveau lancement, si l'app se réabonnait, le serveur redirait `0x88`) ; une boîte purgée par le serveur répond
  « boîte inconnue » (`Etape::Refus`), que la couche des conversations devra traiter comme une conversation finie
  (conception §12).

Écarts voulus avec le site, tous sans effet sur les octets échangés avec un serveur honnête :

- `Creer` avec plus de 255 lecteurs ou un jeton de plus de 65 535 octets : refusé sur place (`Refus(Requete)`) ;
  le site écrivait un compte faux (modulo 256).
- Refus `0x83` d'une requête avec un code hors de la table (0 ou > 8) : `ReponseInvalide` ; le site rend une erreur
  au message vide pour 0.
- Connexion ouverte à l'instant 0 de l'horloge : comptée comme les autres ; le site ne la tient jamais pour stable
  (sans effet hors test).
- `Fermer` est toujours une fermeture normale ; le site ferme sans code une connexion pas ouverte en 15 s.
- `autre_onglet` s'appelle `Conflit` (pas d'onglets dans une app ; même sens : l'état gardé appartient à un autre).

Corrections faites dans le moteur seulement (décision du 24 décembre 2026 ; le site garde l'ancien comportement) :

- **Jamais deux abonnements de la même boîte sur une connexion** (le serveur fermerait en 4003) : une boîte oubliée,
  suspendue ou lâchée puis réabonnée sur la même connexion fait renouveler la connexion (fermée, rouverte aussitôt,
  toutes les boîtes vivantes réabonnées depuis leur curseur ; les requêtes déjà parties sont rendues `Reseau`).
- **Plafond de 1 024 abonnements par connexion** : le serveur compte chaque abonnement de la connexion, boîtes
  lâchées comprises. Plafond atteint avec 1 024 boîtes vivantes au plus : connexion renouvelée. Avec plus de 1 024
  boîtes vivantes, les suivantes restent signalées `TropDeBoites` (limite écrite dans la conception du 14 décembre,
  §5).
- **Suspension levée au retour au premier plan** : `PremierPlan` rend `Signaler(BoiteReprise)` pour chaque boîte
  suspendue ; l'app la réabonne depuis son curseur gardé. Trois nouveaux échecs de suite la suspendent de nouveau.

## Deuxième tranche : état gardé et règles d'une demande

**État gardé** (`src/garde.rs`, porté de `web/src/messagerie/etat.ts`) : `Conv` (la `ConvGardee` du site), `Envoi`,
`Appareil`, `echeance`, `Envoi::echu`, `Conv::purger_clairs`, `Conv::sortir`, et la forme JSON du site
(`en_json`, `de_json` ; champs absents des enregistrements anciens lus comme sur le site). Logique pure : le
rangement chiffré, l'empreinte du compte (`c`) et l'écriture conditionnelle (un seul détenteur) restent à venir
avec la boîte d'envoi. Le verrou d'onglet (Web Locks) est propre au site.

- Secrets (identité, état MLS, clair des envois) : type `Secret`, effacé de la mémoire quand il est lâché. Limite :
  l'arbre JSON (`serde_json::Value`) qui les porte en base64url le temps du chiffrement ne l'est pas (sur le site
  non plus : une chaîne JavaScript ne s'efface pas) ; à traiter avec le rangement chiffré.
- Lecture plus stricte que le site, sans effet sur ce que le site ou le moteur écrivent (`refus_moteur` dans les
  vecteurs) : tailles exactes (`ik_autre`, `ecriture`, `lecture` de 32 octets, `boite` de 16), identifiants
  d'envoi et d'enveloppe en hex minuscule de 16 octets (le site accepte tout texte), empreintes en hex minuscule,
  entiers écrits en entiers (`7.0` refusé).
- Les clés JSON sortent dans l'ordre alphabétique (le site : dans l'ordre de ses champs) ; même contenu.

Tests : `tests/etat.rs` reprend la part pure de `etat.test.ts` (échéances, purge, « Dès lu », sortie, refus gardés,
champs absents) et écrit `engine/vectors/etat-messagerie-v1.json`, rejoué à partir du fichier seul. Rejoué une
fois sur `etat.ts` du site le 24 décembre 2026 (test provisoire, hors dépôt) : mêmes lectures, mêmes refus, mêmes
purges et sorties ; les cas `refus_moteur` y sont bien acceptés.

**Règles d'une demande** (`src/regles.rs`, porté de `web/src/contacts/regles.ts`) : `decider` pour une identité
(nouvelle, seconde, ignorée, déjà vue), sur les `IK` en octets ; mêmes cas que `regles.test.ts`.

## Ce qui reste, dans l'ordre proposé

1. **Rangement de l'état gardé** : actions « ranger cette conversation » (chiffrée, version lue), entrées « rangé »
   ou « conflit », empreinte du compte, effacement des copies JSON des secrets. Avec la tranche suivante.
2. **Boîte d'envoi et conversations** (`web/src/messagerie/conversations.ts`, 958 lignes ; 72 tests dans
   `conversations.test.ts`, 1 631 lignes) : pas commencé. Trop gros pour une seule tranche ; découpe proposée, chaque
   part avec ses scénarios repris du test du site :
   1. file d'opérations par boîte (une à la fois, « gardé avant envoyé »), réponses aux étapes du transport
      (`Retirer`, `Recevoir`, `Volatile`, `AJour`, `Trou`, `Refus`), envoi d'un message, profil dû, Commit de soi
      toutes les heures, purge des clairs à l'échéance, `remise` ;
   2. retour par le point de reprise (borné à 24 h ou 3 « boîte inconnue », `perdue`), rechiffrement (`retenus`,
      `recents`), retour de l'autre, autre appareil du compte ;
   3. demande en cours : création, abandon après 29 jours ou boîte inconnue, demande remplacée ; actions vers le
      coffre privé (`S_conv`, contact), en attendant le port des coffres ;
   4. trames volatiles des appels, puis blocage d'une identité (blocage en attente gardé et rejoué, effets de
      `BoiteFermee`, boîte inconnue après purge = conversation finie).

   À décider avant de coder :
   - **aléa de MLS** : `engine/salon/src/conversation.rs` tire son aléa dans OpenMLS. La machine des conversations
     ne peut donc pas être « sans aléa caché » comme le transport, et ses vecteurs ne peuvent pas donner les
     octets des trames. Proposition : la machine tient les `Conversation` du salon ; ses scénarios font parler deux
     appareils à travers un faux serveur (comme `conversations.test.ts`) et les vecteurs ne portent que ce qui ne
     dépend pas de l'aléa (ordre des actions, état gardé hors `mls` et trames) ;
   - **rangement chiffré** : sur le site, la clé AES-256-GCM est non extractible et tenue par le navigateur.
     Proposition pour les apps : le chiffrement reste à l'app (trousseau du système) ; le moteur rend l'action
     « ranger » avec les octets JSON dans un tampon effacé après usage, la version lue et l'empreinte du compte, et
     reçoit « rangé » ou « conflit ». Sinon : chiffrer dans le moteur avec une clé donnée par l'app (nouvel usage de
     crypto, accord du propriétaire requis) ;
   - **copies JSON des secrets** : écrire le JSON de l'état à la main dans un tampon effaçable (comme
     `messages_conv.rs`), et lire avec la lecture stricte du salon qui efface son arbre (`Strict`, `effacer`,
     aujourd'hui privés à `shhdrop-salon` : visibilité `pub` à ouvrir, ou les recopier ici).
3. **Contacts** (`web/src/contacts/contacts.ts`, 682 lignes) : inscription à l'annuaire, fenêtre de recherche,
   QR, envoi et relève des demandes, décisions, KeyPackages. Événements nouveaux : réponses HTTP de l'annuaire.
4. **Coffres** (`web/src/account/vaults.ts`, 453 lignes) : coffre privé et coffre de profil (forme
   `compte-v3.json`), écriture conditionnelle (`if_gen`), fusion après un 409, refus du retour en arrière.
5. **Appels** (`web/src/messagerie/appels.ts`, 121 lignes, et `web/src/salon/appel.ts`) : places, un seul appel
   à la fois, occupé, manqué ; le média reste à l'app.

6. **Blocage d'une identité** (conception du 24 décembre §7, « Blocage, mise en œuvre ») : avec la part 4 de la
   boîte d'envoi. « Tu as été bloqué » vient de `BoiteFermee` seul ; mention gardée par une action vers l'app tant
   que le coffre privé n'est pas porté ; blocage hors ligne gardé dans l'état et rejoué. Le « nettoyage pour nous
   deux » n'a pas encore de format.

Chaque tranche suit la même forme : un module, ses événements et ses actions, les scénarios du test TypeScript
repris sous le même nom, un fichier de vecteurs « événements → actions ». Quand plusieurs modules existeront,
une machine de tête les réunira derrière un seul `traiter` (c'est elle que les apps appelleront) ; le transport
garde sa forme et devient l'un de ses organes.

## Commandes

```sh
cd engine
cargo test -p shhdrop-messagerie --locked
SHH_GEN_CLIENT_TRANSPORT=1 cargo test -p shhdrop-messagerie --test transport   # réécrit les vecteurs
SHH_GEN_ETAT_MESSAGERIE=1 cargo test -p shhdrop-messagerie --test etat         # réécrit etat-messagerie-v1.json
```
