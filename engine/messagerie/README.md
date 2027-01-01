# shhdrop-messagerie : logique du client, commune aux apps

Décision du propriétaire du 24 décembre 2026 (`docs/conception/specs/2026-12-24-messagerie-decisions-design.md`, §2) :
les écrans de la messagerie sont construits dans les apps iOS et Android (Flutter, moteur Rust commun). Le moteur
(`engine/core`, `engine/salon`) ne portait que la cryptographie et les formats ; la logique du client vivait en
TypeScript dans le site. Ce crate la porte, tranche par tranche, à comportement égal. Le site ne s'en sert pas
(aucune liaison WebAssembly) et reste tel quel.

## La forme : des événements entrent, des actions sortent

Les apps appellent une seule machine, `App` (`src/app.rs`, « Sixième tranche, part 2 »), qui tient les autres ;
la forme est celle du transport, décrite ici.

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
| `Signaler` | à dire sans réponse attendue : `BoiteSuspendue`, `BoiteReprise` (suspension levée : à réabonner), `BoiteFermee` (conversation finie : tout effacer), `Fermeture(4003 ou 4007)`, `CleDifferente` (« Laissez-passer des boîtes »), `Conflit` |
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
ferme après 45 s de silence), fermer et donner `Fermee` si rien n'arrive
pendant 45 s, pings compris (le moteur ne les voit pas), ne pas envoyer d'`Origin` étrangère, donner `Fermee` avec le code reçu, et ne jamais
journaliser un événement ou une action (jetons de lecture et d'écriture dedans ; ces types n'ont pas de `Debug`
pour cette raison).

## Porté dans cette tranche : le transport

| Fichier | Contenu | Porté de |
|---|---|---|
| `src/protocole.rs` | octets des demandes `0x01` à `0x0C` et `0x0E`, lecture de `0x81` à `0x8A`, codes de refus (1 à 10) | `transport.ts` (codec) |
| `src/transport.rs` | la machine : abonnements par lots de 64 (1 024 par connexion), dépôts un à la fois par boîte et étalés (10 par seconde, rafale 30), acquittements, requêtes, reprise après coupure (1 s doublée jusqu'à 60 s, tirée entre moitié et tout ; ouverture bornée à 15 s), refus, 4003 et 4007, suspension après 3 échecs, arrêt | `web/src/messagerie/transport.ts` |
| `src/garde.rs` | ce que le transport lit de l'état gardé (jeton d'écriture, envois) ; `etat_envoi` ; le reste de l'état gardé : voir plus bas | `etat.ts` |
| `src/relais.rs` | réponse JSON du relais d'appel, vérifiée champ par champ | `web/src/appel/relais.ts` |

Tests : `tests/transport.rs` reprend sous le même nom les 44 scénarios de `transport.test.ts` (plus un : le compte
des échecs de suite, et cinq pour la boîte fermée) ; `tests/vecteurs.rs` rejoue `boites-fichiers-ws-v1.json` et `boites-ws-v1.json` (codec, puis les 5 scénarios
`vecteurs_boites_ws_v1` du site) et `transport-v1.json` ; `tests/banc` est le banc (fausses connexions, horloge
simulée, faux état gardé). Les deux tests du faux serveur de `transport.test.ts` ne sont pas repris : ils
éprouvent le faux serveur du site, pas le transport.

### Curseur au-delà du dernier rang

`0x85` porte le rang atteint. Un curseur gardé plus grand (faux rang d'un serveur malveillant, ou serveur restauré d'une
sauvegarde) rendrait la conversation muette : étape `Relire` (curseur écrit à 0), connexion renouvelée, rien
d'acquitté ; le serveur redonne tout ce qui ne l'est pas. Même chose sur le site (`relire`).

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
  « boîte inconnue » (`Etape::Refus`), que la couche des conversations traite comme une conversation terminée,
  sans mention (« Bloqué », troisième tranche), sauf si la base du serveur est neuve (« Base du serveur perdue »).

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
  suspendue ; les conversations rechargent la sienne et la réabonnent depuis son curseur gardé. Trois nouveaux échecs de suite la suspendent de nouveau.

## Deuxième tranche : état gardé et règles d'une demande

**État gardé** (`src/garde.rs`, porté de `web/src/messagerie/etat.ts`) : `Conv` (la `ConvGardee` du site), `Envoi`,
`Appareil`, `echeance`, `Envoi::echu`, `Conv::purger_clairs`, `Conv::sortir`, et la forme JSON du site
(`en_json`, `de_json` ; champs absents des enregistrements anciens lus comme sur le site). Logique pure : le
rangement chiffré, l'empreinte du compte (`c`) et l'écriture conditionnelle (un seul détenteur) restent à venir
avec la boîte d'envoi. Le verrou d'onglet (Web Locks) est propre au site.

- Secrets (identité, état MLS, clair des envois) : type `Secret`, effacé de la mémoire quand il est lâché. Limite :
  l'arbre JSON (`serde_json::Value`) qui les porte en base64url le temps du chiffrement ne l'est pas (sur le site
  non plus : une chaîne JavaScript ne s'efface pas) ; `conversations.rs` l'efface à chaque rangement et à chaque
  lecture.
- Lecture plus stricte que le site, sans effet sur ce que le site ou le moteur écrivent (`refus_moteur` dans les
  vecteurs) : tailles exactes (`ik_autre`, `ecriture`, `lecture` de 32 octets, `boite` de 16 ; `lecture` vide
  seulement dans l'enregistrement minimal d'un retour, sans état MLS, comme le site l'écrit), identifiants
  d'envoi et d'enveloppe en hex minuscule de 16 octets (le site accepte tout texte), empreintes en hex minuscule,
  entiers écrits en entiers (`7.0` refusé).
- Les clés JSON sortent dans l'ordre alphabétique (le site : dans l'ordre de ses champs) ; même contenu.

Tests : `tests/etat.rs` reprend la part pure de `etat.test.ts` (échéances, purge, « Dès lu », sortie, refus gardés,
champs absents) et écrit `engine/vectors/etat-messagerie-v1.json`, rejoué à partir du fichier seul. Rejoué une
fois sur `etat.ts` du site le 24 décembre 2026 (test provisoire, hors dépôt) : mêmes lectures, mêmes refus, mêmes
purges et sorties ; les cas `refus_moteur` y sont bien acceptés.

**Règles d'une demande** (`src/regles.rs`, porté de `web/src/contacts/regles.ts`) : `decider` pour une identité
(nouvelle, seconde, ignorée, déjà vue), sur les `IK` en octets ; mêmes cas que `regles.test.ts`.

## Troisième tranche, parts 1 à 4 : conversations

`src/conversations.rs` (`shhdrop_messagerie::conversations`), porté de `web/src/messagerie/conversations.ts`. Même
forme que le transport, qu'elle tient : `Conversations::traiter(&Cx { t, maintenant, alea }, Evenement) -> Vec<Action>`
(`t` : horloge monotone, `maintenant` : heure du serveur, tenue par `App`). Elle tient aussi l'état gardé et les `Conversation`
MLS du salon, dont l'aléa est celui d'OpenMLS : identifiants et trames ne sont pas reproductibles (décision du 24
décembre 2026), donc pas de vecteurs d'octets pour ce module.

- **Une opération à la fois par boîte**, dans l'ordre : état MLS changé, puis état rangé d'un bloc, puis seulement
  dépôt (« gardé avant envoyé »). Opération ratée : la conversation en mémoire est oubliée, relue de l'état rangé.
- **Rangement** : `Action::Ranger { ecriture, boite, octets, version }` ; l'app chiffre (trousseau du système) et
  n'écrit que si la version gardée est encore `version`, puis répond `Evenement::Range { ecriture, issue }` (`Ok`,
  `Echec`, `Conflit`). Les octets sont le JSON du site avec l'empreinte du compte `c`, dans un tampon effacé quand il
  est lâché ; l'arbre JSON est effacé (`effacer_json` du salon). `Conflit` : arrêt (`Statut::Conflit`, `autre_onglet`
  sur le site) ; trois échecs de suite : arrêt `Stockage`. Enregistrement d'un autre compte à l'ouverture :
  `Erreur::AutreCompte` (l'app efface tout et rouvre sans rien).
- **Étapes du transport** répondues ici : `Retirer` (envoi sorti, rangé), `Recevoir` (trame lue, message remis par
  `Action::Message` et sa réponse `Remis` **avant** que le curseur soit rangé ; trame illisible : curseur seul),
  `AJour` (messages d'une époque passée rechiffrés, dans l'ordre, de même quand un Commit de l'autre arrive
  en direct ; sans clair, un message part tel quel jusqu'à une époque de retard, au-delà `Expire` ; vieux Commits retirés),
  `Refus`.
- **Demandes de l'app** : `Rejoindre` (acceptation gardée avec le profil dû, abonnée, profil déposé, mise à jour),
  `Ecrire` (minuteurs 1, 3, 4, 5), `Fermer` ; `Conversations::remise(id, maintenant)`.
- **Entretien** : Commit de soi une heure après le précédent si des messages sont passés ; copies en clair effacées
  à chaque rangement et par un réveil sur la plus proche échéance (purge ratée : refaite après 1 s doublée
  jusqu'à 60 s).

- **Point de reprise** (part 2) : posé après chaque Commit fusionné (`PoserPoint` du transport) ; erreur passagère
  (réseau, limite, boîte pleine) : renvoyé après 1 s doublée jusqu'à 60 s ; autre refus : abandonné jusqu'au Commit
  suivant. Noté dans la conversation (`point_du`) jusqu'à la réponse du serveur : une app fermée avant le renvoie à
  l'ouverture suivante, une fois à jour (30 décembre 2026).
- **Retour par le point** (part 2) d'une conversation acceptée : sans état lisible à l'ouverture (ou seulement au
  coffre), après un `Trou`, une trame `entree_perdue` ou `epoque_perdue`, ou `autre_appareil` pendant le rattrapage.
  Point lu (`LirePoint`) jusqu'à en avoir un d'une époque assez haute (après un `Trou` : une de moins au plus que
  celle que nous connaissons, comme sur le site) et que le moteur accepte, lecteurs reposés
  (`Creer`), puis gardés d'un bloc : la conversation, notre commit externe, nos messages en attente ou retenus
  rechiffrés, notre profil s'il était dû ; puis abonnée et déposés dans cet ordre. Attente doublée de 1 s à 1 h ;
  un essai sans vraie réponse du serveur n'est pas compté. Premier échec compté gardé (`retour_depuis`,
  enregistrement minimal s'il n'y en avait pas) : 7 jours après (24 h jusqu'au 30 décembre 2026), ou après 3 « boîte inconnue » de suite, la
  conversation est gardée `perdue`, plus abonnée (`Erreur::Perdue`, `Remise::Perdue`) ; à chaque ouverture, si
  rien ne l'a remplacée, son point est lu une fois : boîte fermée, « Tu as été bloqué » ; disparue,
  « Conversation terminée ». Le retour tient la file de
  sa boîte : seuls passent l'effacement des copies en clair et le retrait d'un envoi accusé ; `Ecrire` pendant
  l'attente : `Erreur::RetourEnCours`, tout de suite.
- **Retour de l'autre** (part 2) : à son commit externe, nos messages de l'époque quittée (en attente ou récents)
  sont rechiffrés et renvoyés ; ceux dont le minuteur est fini : `Remise::Expire`.
- **Acceptation mal rangée** (30 décembre 2026) : la première écriture de la conversation, puis celle du profil qui
  l'annonce, sont retentées aussitôt ; trois échecs de suite, arrêt `Stockage`.
- **Autre appareil du compte** (part 2) : son commit externe reçu en direct arrête la messagerie
  (`Statut::AutreAppareil`, rien d'écrit) ; relu au rattrapage, la conversation est reprise ici.
- **Coffre privé** (part 3) : cette machine n'en tient qu'une copie de ses conversations, donnée à l'ouverture
  (`Ouverture::coffre` : `IK` de l'autre, `S_conv`, contact ou non, effacés quand ils sont lâchés) et à chaque
  changement (`Evenement::CoffreChange`) ; elle demande ses écritures par `Action::Coffre { ecriture, quoi }`
  (`Conversation`, `Retirer` si c'est encore ce `S_conv`, `Contact` : contact et `S_conv` d'une seule écriture),
  répondues par `CoffreEcrit { ecriture, resultat }`. Depuis la cinquième tranche, part 3, c'est la machine `Contacts`
  qui lui répond et qui fait ces écritures sur le vrai coffre : l'app ne les voit plus. `S_conv` absent, ou d'une
  autre boîte que l'enregistrement : pas de retour, seul le curseur avance.
- **Demande** (part 3) : `Evenement::Creer` (la `Conversation` du salon, `qr`, `pseudo`). Dans l'ordre : `S_conv`
  au coffre, conversation « pas encore acceptée » rangée, jeton `demande` demandé à l'app (`Action::Jeton`), boîte
  créée avec nos deux lecteurs, demande déposée par l'app (`Action::DeposerDemande`, réponse `DemandeDeposee` :
  `Ok`, `Reseau`, `Limite`, `Refus`), abonnée, point posé. Coupure ou limite : création (jeton neuf) et dépôt
  refaits après 1 s doublée jusqu'à 60 s, cinq essais chacun. Échec sans dépôt peut-être arrivé : `S_conv` retiré
  du coffre (l'état rangé reste, il n'est plus « en attente » ; il part à l'abandon). Dépôt peut-être arrivé
  (une coupure, une erreur 5xx) : tout reste. Tant que l'annuaire n'a pas confirmé, l'enregistrement est `pas_deposee` : app tuée ou cinq
  coupures, la demande est montrée `PasEnvoyee` et se refait (la nouvelle la remplace) ; arrivée quand même, son acceptation compte. App tuée
  entre la confirmation et le rangement : `PasEnvoyee` à tort, sans autre effet.
- **Avant l'acceptation** (part 3) : rien n'est déposé, `Ecrire` : `Erreur::NonAcceptee` ; pas de retour par le
  point (ni état illisible, ni trou) ; seule sa preuve signée de nous parler (`MessageConv::Parle`, `2026-12-31-blocages-design.md` §1 bis) vaut acceptation : contact (pseudo de la
  recherche, vérifié si QR scanné) et `S_conv` au coffre, puis état rangé. Notre profil ne part pas : la demande portait déjà notre entrée signée. Un autre message
  n'est ni remis ni pris pour une acceptation. Une demande remplacée par une nouvelle au même compte reste
  écoutée : acceptée, son `S_conv` reprend la place au coffre.
- **Abandon** (part 3) : demande jamais acceptée de 29 jours (`ABANDON_DEMANDE`, à l'entretien ; pas abonnée à
  l'ouverture), ou dont la boîte est inconnue du serveur ; montrée abandonnée, sauf si une autre conversation l'a
  remplacée : `S_conv` retiré du coffre s'il est le sien, enregistrement effacé (`Action::Effacer`, répondue par
  `Range`), boîte lâchée. `Conversations::sortante(ik)` (`EnAttente`, `PasEnvoyee`, `Abandonnee` depuis l'ouverture) et
  `avec(ik)` (demandée, ou en conversation). `en_conversation(ik)` : une conversation acceptée et pas perdue, ici
  ou au coffre ; un contact dont la conversation est terminée ou perdue n'en a plus, il peut être redemandé et
  redemander (son contact reste au coffre).
- **Deux demandes acceptées à la fois** (D42-252) : chacun a rejoint la conversation de l'autre. Celle de la plus petite
  boîte reste, la même des deux côtés ; tout s'y écrit dès qu'un téléphone voit les deux. L'autre est encore lue : celui qui
  sait que les deux sont acceptées y dépose `fin` (dernier message, jamais montré), l'autre répond de même, et chacun
  l'efface une fois tout lu et déposé, à l'entretien (une minute), ou au bout de 29 jours si l'autre ne répond pas.
  *Limites* : les messages de ces quelques secondes, partagés entre deux boîtes, peuvent s'afficher dans un autre ordre
  chez l'autre, et une modification y arriver avant son message (perdue). Téléphone vidé avant d'avoir vu
  la seconde acceptation : chacun peut rester sur une conversation différente ; bloquer, débloquer et redemander répare.
- **Messages d'appel** (part 4) : `Evenement::SignalerAppel { ik, message }` (un `Message::Appel*` du salon) pour
  un contact : chiffré comme un message, état rangé **avant** l'envoi (une clé de message ne sert qu'une fois),
  puis trame volatile (`Volatil` du transport), jamais gardée ; `Erreur::PasMaintenant` s'il ne peut pas partir
  (hors ligne, rattrapage, retour, pas acceptée) : l'app réessaie. Le dernier mot d'un appel (`AppelFin`, `AppelRefus`)
  est déposé comme un message (minuteur d'une heure), hors ligne aussi, et rendu de même par `Action::Appel` ; toute
  autre sorte d'appel reçue en dépôt est ignorée. Reçue (`Etape::Volatile`) d'un contact
  seulement : état rangé, puis `Action::Appel { ik, message }` si c'est un message d'appel ; tout autre contenu, ou
  un refus du moteur : rien (l'état rangé est relu). `Evenement::Relais { ik }` → `Action::Relais` (identifiants
  du relais, `credential` secret de courte durée).
- **Blocage** (part 4, conception du 24 décembre §7) : `Evenement::Bloquer { ik, nom }` (`nom` :
  nom affiché, pour `bloques_infos`). Dans l'ordre : boîte et jetons
  de lecture et d'écriture de chaque conversation gardée avec lui ajoutés à `blocages` (`Action::Blocages`, la liste entière, que l'app écrit dans l'enregistrement de
  l'appareil ; réponse `BlocagesRanges`), coffre écrit (`Coffre::Bloquer` : l'autre aux bloqués, contact retiré,
  `S_conv` retiré, donc plus de retour par le point ; écrit même si le `S_conv` n'y est plus), enregistrement
  effacé, boîte lâchée, `FermerBoite` au serveur. Répondu dès que c'est gardé et effacé, même hors ligne. La
  fermeture est redemandée après 1 s doublée jusqu'à 60 s sur une erreur passagère, et à chaque ouverture
  (`Ouverture::blocages`) ; le blocage quitte la liste quand la boîte est fermée ou n'existe plus **et** que
  l'enregistrement est effacé. Réponse « inconnue » : aussi celle d'un jeton de lecture qui n'est plus celui d'un
  lecteur ; le point est lu, et tant que la boîte existe, nous en redevenons le seul lecteur (`Creer`), puis elle
  est fermée. Un blocage gardé avant (sans `ecriture`) : « inconnue » vaut toujours fermée.
  `BloquerDemande` (réservé aux contacts) : la même chose pour la boîte d'une demande reçue, jamais rejointe.
- **Bloqué** (part 4) : `BoiteFermee` (à l'abonnement ou en direct) sur une boîte que nous n'avons pas bloquée :
  `Action::Coffre { quoi: Bloque { ik, s_conv } }` (mention « Tu as été bloqué » à garder, `S_conv` retiré), puis
  enregistrement effacé. Abonnement refusé d'une conversation acceptée : le point est lu une fois ; la boîte
  existe encore (nos lecteurs ont été remplacés par un autre appareil du compte) : rien n'est effacé,
  `Remise::RefuseBoite` comme avant.
- **Boîte disparue sans annonce** (décision du propriétaire, 25 décembre 2026 ; conception du 24 décembre §7) :
  le point répond « boîte inconnue » (purge après 430 à 437 jours, ou blocage si ancien que la boîte fermée a été
  purgée) : `Action::Coffre { quoi: Terminee { ik, s_conv } }` (`S_conv` retiré, **aucune mention**), puis
  enregistrement effacé, puis `Action::Terminee { ik }` : l'app affiche « Conversation terminée ». Rejoué comme
  la mention si le coffre ne s'écrit pas. « Tu as été bloqué » n'est écrit que sur l'annonce `0x88` ou le refus 9
  (`BoiteFermee`).
- **Base du serveur perdue** (disque mort ; `messagerie.db` n'est jamais sauvegardée) : le premier message de chaque
  connexion (`0x89`) donne l'identifiant de la base. Il est gardé avec chaque conversation dont la boîte a été vue
  vivante (`Conv::base`). Autre base que la gardée : « boîte inconnue » ne finit plus rien. Tout est relu depuis le
  rang 0 ; la boîte est recréée avec les mêmes jetons d'écriture et de lecture, contre un jeton `demande` de la
  réserve (`Action::Jeton`, tenu par les contacts ; l'app n'a rien à faire) ; puis le point de reprise et nos messages
  des deux dernières époques sont redéposés (l'autre écarte ceux qu'il a déjà). Les deux côtés recréent la même
  boîte : le second ne fait que remplacer les lecteurs par les mêmes. Pas de jeton, ou refus : nouvel essai, de 1 s
  à 1 h. Rien n'est dit à la personne. Limites :
  - un message pas encore reçu et plus vieux que deux changements de clés est perdu ; un blocage ou une identité
    supprimée, pas encore appris de l'autre, se perdent aussi : la conversation reste, muette ;
  - les jetons de la réserve se renouvellent peu à peu : avec beaucoup de contacts, la reprise s'étale ;
  - les deux ont changé de clés chacun de son côté juste avant la perte : muets jusqu'au changement de clés suivant
    (une heure environ), puis l'un revient par le point ;
  - téléphone sans état gardé (nouveau, ou revenu de « Se déconnecter ») au moment de la perte, ou demande acceptée
    avant que l'autre ait recréé la boîte : « Conversation terminée », à redemander ;
  - un serveur menteur qui change d'identifiant ne gagne que des relectures, des dépôts en double jamais affichés et
    des jetons dépensés ; il pouvait déjà, et peut encore, finir une conversation en répondant « boîte inconnue ».
- **Demande ratée** (décision du 25 décembre 2026) : l'enregistrement est d'abord rangé `perdue`, puis le `S_conv`
  retiré du coffre et l'enregistrement effacé ; si le coffre ne s'écrit pas, c'est rejoué à l'ouverture suivante.

Limites de cette part, écrites ici :

- une écriture du coffre ratée fait échouer l'opération (`Erreur::Coffre`) ; elle est refaite à l'ouverture
  suivante (mention « bloqué », coffre d'un blocage, retrait d'une demande ratée), sauf pour une demande ratée
  avant que son état soit rangé (un `S_conv` sans enregistrement peut rester au coffre, jamais montré « en
  attente ») ;
- « Conversation terminée » n'est dite qu'une fois, par `Action::Terminee`, et n'est gardée nulle part : une app
  fermée à ce moment-là, ou un autre appareil du compte dont la conversation est déjà effacée, ne l'affiche pas ;
  le contact reste au coffre privé, sans conversation ni mention (`Quitter` le refuse, faute de mention : voir
  les décisions à prendre) ; une personne bloquée absente si longtemps que la boîte fermée est purgée lit ce
  message neutre ;
- la liste `blocages` pas réécrite après la réponse du serveur : la fermeture est redemandée à l'ouverture
  suivante (le serveur répond « fermée ») ;
- une trame volatile reçue pendant un retour par le point attend la fin du retour dans la file de sa boîte (64 au plus par boîte, les suivantes jetées, comme pendant toute écriture) ;
- l'enregistrement illisible d'une demande reste sur le disque (comme sur le site) ;
- un `S_conv` du coffre dont la boîte n'est pas celle de l'enregistrement est traité comme absent (le site
  lancerait le retour sur l'autre boîte, dans la file de la première) ;
- un message déjà remis au serveur, effacé par l'âge avant d'être lu, est renvoyé au retour de l'autre s'il est de
  l'époque courante ou de la précédente (les récents gardent les deux ; le site : la courante seule ; décision du
  24 décembre 2026) ; plus ancien, il est perdu sans que l'expéditeur le sache ;
- un envoi rejeté par le transport reste gardé.

Tests : `tests/conversations.rs`, 133 scénarios entre des appareils (deux comptes, et un second appareil du même
compte) à travers un faux serveur de boîtes aux règles de celui du site (lecteurs, rattrapage, trou, point, dépôt
rejoué reconnu, requêtes retenues, boîte neuve contre un jeton, trame volatile relayée, relais, boîte fermée), qui fait échouer le test si un dépôt part sans
que son envoi soit sur le disque, si une boîte est créée sans son `S_conv` au coffre, ou si une demande est
déposée sans son état rangé. 67 des 72 tests de `conversations.test.ts` sont repris sous leur nom (quelques-uns
réunis), d'après leur titre et le comportement du site, pas ligne à ligne : 23 en part 1, 26 en part 2, 18 en
part 3 (l'annuaire et les contacts y sont joués par le test : jeton, dépôt de la demande, Welcome). Écarts : `I2 commit_manque_retour_par_le_point`
écrit sur le disque l'état que laisse la trame passée (le site fait mentir le moteur) ; les deux tests qui font
mentir le moteur ne sont pas repris (`refus_imprevu_du_moteur_n_avance_que_le_curseur`,
`point_refuse_par_le_moteur_au_renvoi`). Les 3 autres : deux tiennent aux contacts
(`identite_reecrite_sans_la_cle_du_kp_consomme`, `renouvellement_apres_dix_decisions`), un à la mémoire wasm
(`conversation_ajoutee_apres_fermer_liberee`, sans objet en Rust). En plus, part 3 : coffre raté à la demande et à
l'acceptation, création de la boîte bornée, demande croisée, coffre changé ailleurs, abandon d'une demande
remplacée. En plus :
conflit, autre compte, récents de deux époques, message effacé par l'âge renvoyé après un Commit, une époque de retard, Commit abandonné retiré de la boîte
d'envoi, point illisible, retenus d'un retour perdu. Sans scénario : la mise à jour rejugée à l'exécution (après un
retour, le Commit en attente la retient déjà ; ligne gardée comme sur le site).

Visibilité ouverte dans `shhdrop-salon`, sans changement de comportement : `message::effacer`, exportée
`effacer_json` (`Strict` n'a pas été nécessaire : l'état gardé se lit comme sur le site, `JSON.parse`).

## Quatrième tranche, part 1 : requêtes de l'annuaire

`src/annuaire.rs` (`shhdrop_messagerie::annuaire`), porté de `web/src/contacts/api.ts`. Rien ne part du moteur :
chaque fonction décrit une requête (`Requete` : méthode, route sous `/api/`, session ou non, corps JSON ou brut,
jeton pour l'en-tête `Authorization: PrivateToken token=…`), que l'app envoie telle quelle (un seul essai, sans
redirection ni cache) ; elle rend `Reponse { statut, date_ms, corps }`, lue ici par la fonction `lire_*` de la
route. Erreurs : `ReponseInvalide` (2xx mal formée), `Serveur { statut, code }` (`error` du serveur, sinon
`http_<statut>`) ; la coupure réseau reste à l'app.

- Les 12 routes : clé de l'annuaire, entrée (session), KeyPackages (session), clés de jetons, émission de jetons
  (session), fenêtre de recherche, recherche, suggestions, clé par boîte, dépôt (octets bruts, jeton dans
  l'en-tête), relevé, accusé. Session pour ces trois-là seulement.
- Lecture stricte comme sur le site : base64url sans bourrage, tailles exactes (`ik` 32, certificat 64, boîte et
  fenêtre 16, signature 64), fiche avec KeyPackage seulement là où il est attendu, relevé de 32 dépôts au plus
  dont le dernier vient après le curseur, jetons rendus en même nombre que demandés, jour du serveur lu de
  l'en-tête `Date` (donné par l'app en millisecondes) et obligatoire là où il sert.
- Le corps JSON peut porter `s_boite` : tampon effacé quand il est lâché, arbre JSON effacé ; `Requete` n'a pas
  de `Debug`.
- Écarts voulus avec le site : un entier écrit `5.0` ou `1e3` est refusé ; une date de clé de jetons hors
  calendrier (`2026-02-30`) aussi.

Tests : `tests/annuaire.rs`, 8 tests (corps exact de chaque requête, session, refus de chaque champ). Pas de
vecteurs communs avec le site pour l'instant : `web/` n'est pas touché par cette tranche.

## Quatrième tranche, part 2 : inscription à l'annuaire

`src/contacts.rs` (`shhdrop_messagerie::contacts`), porté de `web/src/contacts/contacts.ts` (`ouvrirContacts`,
`inscrireAnnuaire`). La machine `Contacts` **contient** celle des conversations : l'app ne parle plus qu'à elle
(`Evenement::Conversations`, `Action::Conversations`). Même forme : `Contacts::traiter(&Cx, Evenement) -> Vec<Action>`.
Depuis l'étape 4 des identités, `src/contacts/commun.rs` tient ce que les identités du compte partagent (coffre privé, réserve de
jetons, clé de l'annuaire, jour du serveur, numéros) ; `Identite` tient le reste.

**Identités ajoutées** (étape 5, commencée) : `CreerIdentite` et `OuvrirIdentite`, fin par `Action::Identite`. Leurs événements et
actions sont enveloppés dans `De { id, … }` ; les requêtes ainsi enveloppées partent sans session, par un client HTTP propre à
l'identité. Tests : fin de `tests/contacts.rs` (aucune valeur commune dans ce qui sort, contact commun à deux identités, réponse
perdue, jeton perdu, effacée ailleurs). `App` les relie aux discussions et
aux appels (27 décembre) : `Evenement::OuvrirIdentite` porte aussi les discussions gardées, `DiscussionsDe` les gestes d'une
identité ; un correspondant d'appel est `appels::Qui` (identité, `ik`). À `Depart`, l'app efface aussi les discussions.

**Demande et blocage** (D42-177, 27 décembre, `src/contacts/verification.rs`) : `bloque_par` est propre à chaque identité, `interdits`
commun. Avant une demande vers un compte qu'une autre identité a en discussion : en ligne, celle-ci doit être à jour ; hors ligne,
le point de sa boîte est lu sur une connexion à son nom (`De { id, Conversations(Connecter…) }`, même si l'identité est fermée),
15 s au plus. Sans réponse : `Erreur::Reseau`, rien ne part.

**Départ d'une identité** (27 décembre, `src/contacts/depart.rs`) : `SupprimerIdentite`, ou une jetable arrivée à sa fin. L'app reçoit
`Depart { octets }` : elle efface **d'un bloc** tout ce qu'elle garde de l'identité et range la note à la place (`None` : la note
part aussi), puis répond `DepartRange`. Ensuite : coffre, serveur (`POST identities/delete`), un message `fin` par discussion,
note effacée. Chaque pas est refait jusqu'à sa réponse ; à l'ouverture, l'app redonne les notes (`Ouverture::departs`). Les
messages `fin` partent par `transport::Evenement::Deposer`, sans abonnement. Tests : arrêt après chaque action, sans réseau,
dépôt refusé un moment.

**Deux sessions** (D42-225, D42-234, 30 décembre 2026 ; `src/compte.rs` : requêtes et lectures ; `src/session.rs` : ce que l'app en fait).
Le serveur décide, l'app obéit. Contrat de l'app :

1. **Requêtes** (`compte`) : envoyées telles quelles, comme celles de l'annuaire, sans `Origin` ni `Sec-Fetch-Site`. L'app donne au
   système les options de `Ceremonie`, et au moteur la réponse JSON entière : la sortie PRF en est retirée ici, elle ne part jamais.
   La puce du téléphone signe `a_signer(etape)`, ou `a_signer(defi_recup(altcha))` pour la clé de récupération (`Appareil::signe`).
2. **Entrer** : `connecter` ou `recuperer`, puis `lire_entree`. `Entree::Code` : autre téléphone ; la personne tape les 8 chiffres
   donnés par l'ancien ou le site (`entrer_par_code`), 403 `code` : à retaper, 404 : tout refaire. Sur l'ancien : `geste`, puis
   `code_telephone`. Avant d'entrer, si un ancien jeton est gardé, faire d'abord le point 4 avec lui.
3. **Entré par la clé** (`Ouvre::Cle`) : `creer_passkey` tout de suite (session récente), et `Changement::CleVerifiee`. App tuée avant :
   `Etat::passkey` faux, la proposer encore. `lire_geste` rend `None` (403 `sans_passkey`) : en créer une, puis refaire le geste, que
   la création ne remplace pas.
4. **État** : à l'ouverture, au premier plan et à **chaque** réveil, même en arrière-plan, envoyer `compte::etat` avec le jeton gardé
   et donner la réponse (`None` : pas de réseau) à `Veille::etat`, puis garder `Veille::en_octets`, chiffré. Toute autre réponse à
   une requête de session (coffres, annuaire) : `session::refusee`.

   | `Ordre` | L'app |
   |---|---|
   | `Verrouiller` | se verrouille aussitôt (visage, empreinte ou code du téléphone), puis montre `Veille::demande` |
   | `Reconnecter` | propose de se connecter ; n'efface rien ; **garde le jeton refusé** jusqu'à la session suivante et refait le point 4 avec lui |
   | `Fermer` | point 7 |
   | `Effacer` | point 6 |
   | `Supprimer` | « Compte supprimé », ci-dessous |

   Relancée avec une demande gardée et pas accordée : verrouillée d'abord. Un bannissement, une panne ou une réponse illisible
   ne changent rien.
5. **Répondre** : `geste`, puis `compte::repondre` avec **la demande affichée**, pas la dernière lue : geste, échéance et passkey visée
   repartent tels quels, une autre demande arrivée entre-temps donne 404. Puis point 4. Refusée et `Etat::cle_a_changer` : proposer
   une nouvelle clé (`renouveler_cle`).
6. **Effacer** : `app::Evenement::Fermer`, puis tout ce que « Se déconnecter » efface (« Sixième tranche, part 2 »), identités ajoutées
   d'abord : rien ne les nomme plus une fois la première partie. **Ni** `SupprimerIdentite` **ni** `supprimer_identite` : elles
   vivent dans le compte et reviennent sur l'autre téléphone. Ensuite seulement `compte::deconnecter` avec le jeton, puis oublier le
   jeton. App tuée au milieu : le jeton est encore là, le serveur redit l'ordre.
7. **Sans réseau** : `Veille::fin` est l'heure du serveur où un téléphone à déconnecter s'efface seul ; prévoir un réveil, et donner à
   `Veille::etat(None, heure)` celle de `App::heure` ou de `hors_ligne::reprendre`. Le jeton reste : au retour, le serveur dit
   `effacer`, ou la session vaut encore (demande annulée entre-temps) et le compte se rouvre, sans ses messages.
   **24 h sans joindre le serveur** (D42-251) : `Ordre::Fermer`, même sans demande. Tout ce qui est rangé l'est sous une **clé du
   contenu**, tirée sur l'appareil (`cles::tirer`) et gardée deux fois : au trousseau (cet appareil seulement, ni sauvegardée ni
   synchronisée), et scellée par la clé du compte (`cles::sceller_contenu`, vecteurs `contenu-v1.json`), à côté du contenu. **La clé
   du compte se range elle aussi sous la clé du contenu**, jamais au trousseau : sinon fermer ne fermerait rien. Fermer :
   `Evenement::Fermer`, puis oublier celle du trousseau et vider la mémoire. Restent lisibles : jeton de session, ancre, `Veille`.
   Réseau revenu : point 4 d'abord ; aucun ordre d'effacer, alors `geste` avec la passkey : `compte::rouvrir` rend la clé du
   compte, `cles::ouvrir_contenu` celle du contenu, à remettre au trousseau. Passkey sans PRF : `enveloppe_cle` et la clé de
   récupération (`cles::compte_par_recup`). Prévoir un réveil à cette heure ; relancée fermée, l'app le reste.
8. **Rappel des six mois**, dans l'app seule : `Profil::cle_a_verifier(heure)`. La clé retapée ouvre `enveloppe_cle` sur l'appareil, rien
   d'elle ne part ; puis `Changement::CleVerifiee(mois_de(heure))`, comme après l'inscription et une clé renouvelée.

Le téléphone (`Ouverture::telephone`, `coffres::Telephone::declare`) est écrit au coffre de profil par `App`, seule, à l'ouverture et au
premier plan : si une valeur change, sinon 15 min au moins après la dernière fois. L'app n'en reçoit aucun `Fait`. Texte gardé :
ASCII visible et espaces simples, moins que ce que le site admet ; un autre texte est laissé de côté.

Qui peut tricher, qui l'en empêche :

- **App modifiée** : elle peut ignorer le verrou et l'ordre d'effacer, garder ce qu'elle a déjà, déclarer un faux modèle ou une fausse
  minute (rien ne s'autorise dessus), taire le rappel. Le serveur l'empêche d'entrer sans code, de donner un code ou de répondre sans
  geste récent, de répondre à une autre demande, de garder sa session une fois remplacée. Les boîtes, anonymes, ne connaissent pas
  la session : elle y lit et y écrit encore jusqu'à la fin de son laissez-passer, une heure au plus (D42-228).
- **Serveur menteur** : il peut faire effacer le téléphone (`effacer`), faire effacer chez les contacts (`supprime`), taire une demande,
  en inventer une, laisser entrer un téléphone sans code. Il n'y gagne aucun contenu : ni clé du compte, ni sortie PRF, ni clé de
  récupération ne lui arrivent, et un téléphone entré sans la passkey ni la clé n'ouvre pas les coffres.
- **Clé du contenu** : une app modifiée peut la garder et ignorer les 24 h, rien ne l'en empêche (D42-251). Le serveur ne la reçoit
  jamais, même scellée ; il peut taire les enveloppes, et le compte reste fermé. Scellée pour un autre compte, changée d'un octet
  ou d'une autre version, elle ne s'ouvre pas.

Limites : un téléphone sans réseau **avant** la demande ne la voit pas ; éteint, il ne s'efface qu'en se rallumant, et iOS ne garantit
pas l'heure d'un réveil. Téléphone redémarré : l'heure n'est connue qu'au moins, l'effacement vient plus tard, jamais trop tôt ; la
fermeture compte donc 24 h téléphone allumé, sans jamais se fier à la date. Compte fermé : ni message ni appel reçu avant la passkey,
et les minuteurs passés s'appliquent à la réouverture. Serveur injoignable plus de 24 h : tous les comptes se ferment. Passkey sans PRF :
après chaque fermeture, la clé de récupération est à retaper.

Tests : `tests/compte.rs`, `tests/coffres.rs` (vecteurs `telephone-v1.json`), `tests/app.rs` ; contre le vrai serveur,
`tests/reel/sessions.rs`.

**Inscription** (31 décembre 2026, `src/inscription.rs` ; conception du compte par passkey §3.1, §5.2). La clé du compte et la clé de
récupération sont tirées dans le moteur. Partent seulement : enveloppes, `v_r`, coffres scellés, pseudo en minuscules, passkey sans
sa sortie PRF. Contrat de l'app :

1. `compte::inscrire` (preuve anti-robot), `Inscription::ouvrir`. `pseudo` à chaque essai : la requête dit s'il est libre et le
   réserve. `options` au système, sa réponse entière à `passkey`. `Prf::Demander` : un geste de plus, local, puis `geste`.
2. Montrer `cle()`, puis `verifier` : le groupe n° `groupe()`, ou la clé entière. Avant, `fin` refuse (`TropTot`).
3. `fin`, avec la signature de `etape()` par la puce, puis `lire_fin` :

   | `Fin` | L'app |
   |---|---|
   | `Cree` | garde la session, tire et scelle la clé du contenu, range la clé du compte dessous |
   | `Perdue` | renvoie `fin`, en espaçant : la même étape ne crée qu'un compte |
   | `Connecter` | entre par la passkey (`connecter`), puis `rejointe` ; 403 `identifiants` : le compte n'existe pas, recommencer |
   | `Refusee` | `pseudo_pris` : un autre pseudo, même passkey, même clé ; `busy`, `frozen` ou une limite : plus tard ; sinon recommencer |

4. Recommencer laisse une passkey sans compte : demander au système de l'oublier. App tuée avant la fin : pareil, rien n'est gardé.
   Tuée après, avant d'avoir lu la réponse : se connecter par la passkey, ou par la clé notée.

- **App modifiée** : elle peut sauter la vérification de la clé ou tirer de mauvaises clés, à ses seuls dépens. Le serveur vérifie
  la preuve anti-robot, l'étape, la passkey, la signature du téléphone, la forme et l'unicité du pseudo, les limites ; il ne peut
  pas voir qu'un coffre est mal scellé. Attestation : à joindre à `fin` avec les apps.
- **Serveur menteur** : il peut refuser, ou mentir sur la création. Il n'apprend aucune clé : l'entrée PRF est celle du moteur, pas
  la sienne, et une réponse pour un autre compte n'est pas crue.

Limites : le pseudo est écrit dans le gestionnaire de passkeys (Apple, Google) et y garde l'ancien s'il change après coup. Effacer
les clés de la mémoire se fait au mieux. Tests : `tests/inscription.rs`, `engine/core/tests/cles.rs`, `tests/reel/sessions.rs`.

**Laissez-passer des boîtes** (D42-228, D42-247, `src/passes.rs` ; conception `docs/conception/specs/2026-12-31-laissez-passer-design.md`) :
chaque connexion commence par un jeton anonyme d'une heure au plus, un par identité. L'app n'a rien à décider :

- `Connecter` n'est rendu qu'une fois le jeton là ; sans lui, une `Requete` avec session part (`directory/passes`, 6 jetons, toujours).
- `Ouverte` puis chaque `Recu` sont donnés comme avant. Le moteur garde pour lui les deux premiers messages (`0x89`, `0x8A`), compare la clé
  annoncée à celle de la session, présente le jeton (`0x0E`), puis seulement s'abonne. Clé différente : rien n'est présenté, la connexion
  est fermée, `Signaler(CleDifferente)`, un autre jeton est demandé.
- Renouvelé sur la connexion ouverte, à un moment tiré au hasard ; les réveils passent par `Reveiller`.
- Gardés avec la réserve de jetons (`Action::Jetons`, champ `passes`) : une app réveillée par une notification ouvre sa connexion sans rien
  demander. Signature en panne : redemandée de 5 s à 5 min d'intervalle ; les envois restent dans la boîte d'envoi.
- Une connexion à part n'a pas de laissez-passer : les demandes de fichiers (`0x0A` à `0x0C`) passent par
  la connexion de l'identité.
- Une app modifiée peut donner ses jetons ou garder sa connexion jusqu'à la fin de l'heure ; le serveur ne lui en signe plus dès que sa
  session est fermée.

**Compte supprimé** (D42-236, 30 décembre 2026, `src/suppression.rs`) : ce que la personne a écrit s'efface chez ses contacts, lu ou
non, puis tout ici. Contrat de l'app :

1. Suppression faite dans l'app : identités ajoutées d'abord (`annuaire::supprimer_identite`, `s_boite` lus dans le coffre), puis
   `POST account/delete`, puis le point 2. Suppression faite ailleurs : toute réponse où `suppression::annoncee(statut, corps)` est
   vrai mène au point 2. Elle ne l'est que pour 401 `supprime` : `effacer` (téléphone remplacé ou déconnecté), `session` et un
   bannissement n'effacent rien chez les autres.
2. `app::Evenement::Fermer`, sans effacer le disque ; puis `Suppression::nouvelle` avec l'enregistrement de l'appareil, les conversations et
   la note de départ de **chaque** identité gardée. `Cx::maintenant` : heure de la réponse du serveur.
3. `Requete { requete, quoi }` : l'envoyer avec le jeton de session, puis `Reponse { requete, reponse }` (laissez-passer : le serveur en
   signe encore 6 lots à ce téléphone ; `nouvelle` et `reprendre` reçoivent l'hôte du site, comme `Ouverture::hote`).
   `Conversations { soi, action }` : `Connecter`, `Fermer`, `Envoyer`, `Ranger`, `Effacer`, une connexion par identité, comme
   d'habitude. `Note { octets }` : la garder, chiffrée, à la place de **tout** ce que l'appareil garde, d'un bloc (le jeton de
   session reste) ; puis `NoteRangee`.
4. `Note { octets: None }` : c'est fini. Effacer la note, `signout` avec ce jeton, oublier le jeton.
5. App relancée : une note gardée mène à `Suppression::reprendre` (`maintenant` : 0 si l'heure du serveur n'est pas connue) ; sans
   note, le serveur redit `supprime` à la première requête et tout recommence.

La machine relit d'abord les conversations (10 s au plus), scelle un message `adieu` par conversation, puis les dépose jusqu'à la
réponse du serveur, 7 jours au plus : passé ce délai, ses messages sont tous partis à leur heure. Chez le contact, `adieu` retire
les lignes de l'autre, ses réactions, son épingle et sa réponse à une question ; les siennes restent jusqu'à leur heure ;
`Action::Terminee`, « Conversation terminée ». Rien n'est acquitté avant l'effacement : app tuée au milieu, l'ordre est relu.

Limites :

- **Un serveur qui ment** en répondant `supprime` fait effacer les messages de la personne chez ses contacts, et son téléphone (il
  pouvait déjà vider le téléphone avec `effacer`). Il ne peut ni forger l'ordre pour un contact (message MLS), ni faire
  effacer ce que les contacts ont écrit. L'empêcher demanderait une preuve signée par une clé du compte au moment du geste.
- Le serveur voit les connexions de toutes les identités s'ouvrir ensemble, comme à chaque ouverture de l'app, puis un dépôt par
  boîte juste après la suppression d'un compte. Un contact commun à deux identités les voit partir au même moment.
- Rien pour une conversation perdue, en retour par le point, ou une demande pas encore acceptée. Boîtes du serveur perdues au même
  moment : l'ordre se perd. Réseau coupé pendant la relecture : l'ordre peut être illisible pour un contact qui a changé deux
  fois de clés. Dans ces cas, et si l'app est désinstallée ou le téléphone éteint, les messages partent à leur heure.
- Un contact à l'app modifiée garde ce qu'il veut ; hors ligne, il efface à son retour.
- `adieu` dit au contact que c'est le compte qui est supprimé, `fin` qu'une identité l'est (D42-249 : chez lui, chaque message s'efface à
  son heure ; `Action::Terminee`, il ne peut plus écrire).

- L'app donne à l'ouverture le coffre privé à lire (`coffres::Coffre`, cinquième tranche, part 3 ; avant : une
  copie de ce que les contacts en lisent, redonnée à chaque changement), l'enregistrement de l'appareil
  déchiffré et le pseudo.
- Trois sortes d'actions attendent une réponse : `Requete` (une requête de `annuaire.rs` ; réponse `None` si le
  réseau manque), `Coffre` (coffre privé à lire, à sceller et écrire, numéro à retenir : cinquième tranche,
  part 3), `Appareil` (enregistrement de l'appareil entier, en JSON). La machine est le **seul auteur** de cet
  enregistrement : les `blocages` des conversations y passent (leur action `Blocages` ne sort plus), une
  écriture à la fois, dans l'ordre.
- `Inscrire { niveau, code }`, dans l'ordre du site : identité, boîte et secret du QR tirés s'ils manquent et
  écrits au coffre avant toute requête ; trousseau tourné au jour de l'appareil et gardé au coffre avant la
  publication (écriture conditionnelle : ratée si le trousseau du coffre a changé ailleurs) ; entrée écrite,
  vérifiée avec la clé de l'annuaire (même `ik`, même pseudo), gardée au coffre avec le trousseau marqué publié ;
  identité d'appareil de l'enregistrement si elle est de cette graine, sinon celle du coffre, sinon neuve
  (certificat au jour du serveur, au coffre d'abord) ; dans ces deux cas, gardée avec 20 KeyPackages neufs avant
  leur publication ; KeyPackages gardés publiés puis oubliés ; conversations ouvertes.
- Une étape ratée arrête l'inscription (`Reseau`, `Annuaire`, `Coffre`, `Rangement`, `Moteur`) ; la refaire
  reprend sur ce qui est gardé. `Fermer` pendant l'inscription : refus `Ferme`, les réponses qui arrivent
  ensuite ne font plus rien partir.
- Aléa : celui du système (`getrandom`, par les fonctions du moteur du salon), jamais donné par l'app. Graine,
  `s_boite`, secret du QR, trousseau et identité d'appareil restent dans des tampons effacés ; aucun type qui
  les porte n'a de `Debug`. `s_boite` ne part qu'avec l'entrée.

Tests : `tests/contacts.rs`, 17 scénarios face à un faux annuaire qui signe les entrées (dépendance de test
`ed25519-dalek`, déjà dans l'arbre). Repris de `contacts.test.ts` : « identité, boîte et QR écrits au coffre
avant toute requête… », « clé du jour de l'appareil ; neuve au 7e jour… » (sans la demande scellée pour
l'ancienne clé : part 4), `rechargement_garde_identite` (identité et KeyPackages ; le Welcome d'avant le
rechargement : part 4), « KeyPackages gardés avant leur publication… », « entrée d'annuaire d'un autre compte… »,
« fermer() pendant inscrireAnnuaire… », « niveau et code au coffre » (sans l'ancien onglet qui envoie : part 4).
En plus : trousseau changé ailleurs, entrée mal signée, panne du coffre à chaque étape, panne de
l'enregistrement de l'appareil, enregistrement perdu, identité d'une autre graine, fermeture à chaque étape,
deux inscriptions à la fois, blocages dans l'enregistrement de l'appareil.

## Quatrième tranche, part 3 : jetons, recherche, suggestions, QR

Dans la même machine `Contacts` (`chercher`, `suggerer`, `monQr`, `chercherQr`, `remplir`, `depenser`,
`dansFenetre` du site).

- `Chercher { pseudo }`, `ChercherQr { texte }` : fin par
  `Action::Trouve` (`None` : personne ; `Resultat` : la fiche, le pseudo cherché ou le secret du QR scanné, et
  pour un QR le KeyPackage pris au scan). Fiche d'un QR dont l'`ik` ou la boîte n'est pas celle du QR :
  `IkDifferente`.
- `Suggerer { debut }` : en minuscules et sans accents, rien ne part sous 3 caractères, au-delà de 24 ou
  hors de l'alphabet du serveur ; sinon `Action::Reveiller` à 300 ms, que l'app rend par `Evenement::Heure`
  (réveil à part de celui des conversations). Une frappe plus récente remplace celle qui attendait
  (`Suggestions` avec `None`).
- `AfficherQr` : jeton d'un secret neuf posé chez le serveur, le secret au coffre, puis `Action::Qr` : invitation
  « shg1: » (secrète), valable deux minutes, à redemander chaque minute. Un QR remplacé ou trop vieux : `Trouve` avec `None`.
- `CreerLien` : `Action::Lien`, 22 caractères (secrets) à mettre après « https://<site>/i# », 24 h et une seule personne ; rien au coffre.
  `ChercherLien { texte }` (ces 22 caractères seuls) : `Trouve`, avec `lien` à vrai (jamais « vérifié ») ; `None` : déjà ouvert ou échu ;
  `Moteur(InvitationInvalide)` : lien mal recopié, ou contenu qui n'est pas celui de son auteur. L'ouvrir l'use : l'app ne le fait qu'après
  un geste de la personne.
- Jetons (Privacy Pass, `shhdrop_core::jetons`, fonction `jetons` de `shhdrop-core`) : réserve par sorte (2 de
  recherche, 6 de demande), sous la clé du plus petit jour annoncé, signée par la clé de l'annuaire, émetteur
  épinglé à l'hôte du site (`Ouverture::hote`). **Gardée sur l'appareil** : `Action::Jetons { ecriture, octets }`
  (JSON `{ jour, recherche, demande, identite?, signalement?, passes }`, à chiffrer par l'app comme l'enregistrement de l'appareil, à effacer à
  « Se déconnecter »), réponse `Evenement::JetonsRanges`, relue par `Ouverture::jetons` (absente ou illisible :
  vide). **Remplie d'avance** : à la fin de l'inscription, de ce qui manque seulement (rien si elle est pleine),
  puis 1 min (plus jusqu'à 4 min 22 s tirées de `Cx::alea`) après une dépense, les deux sortes dans la même
  requête ; un remplissage d'avance raté ne se signale pas. Un jeton est retiré de la réserve gardée **avant**
  d'être présenté (écriture ratée : `Rangement`, jeton pas présenté). Réserve vide : repli, émission juste
  avant la dépense. Jeton refusé (`jeton`), ou jour du serveur passé : la réserve est jetée. Le jeton que les
  conversations demandent pour créer une boîte (`Action::Jeton`) vient de cette réserve et ne sort plus vers
  l'app ; refusé par le serveur des boîtes (`conversations::Erreur::Jeton`), la réserve de demande est jetée,
  que la création vienne de l'app ou d'un `Demander`.
- Fenêtre de recherche partagée par la frappe et la recherche ; perdue à la moindre erreur ; échue ou épuisée
  (`fenetre`) : rouverte une seule fois pour la requête en cours.
- `Signaler { ik, motif, texte }` : fin par `Action::Demandee`, comme `Demander`. `texte` : 16 384 octets déjà scellés. `JamaisParle` : rien
  signé par cette personne ; `SansJeton` : serveur fermé aux signalements, ou trois déjà partis aujourd'hui. À faire avant de bloquer, de refuser
  ou de quitter. Règles et limites : `docs/conception/specs/2026-12-31-blocages-design.md` §1 ter.
- `Signaler { …, puis: Some(Geste::Bloquer { nom } | Geste::Refuser) }` : d'un seul geste. Fin par celle du geste (`Tranchee`, ou `Reponse` des
  conversations), par `Demandee` si rien n'a commencé. Gardé sur l'appareil, envoyé quelques minutes plus tard, 7 jours au plus.
- `LireLimite`, `Contester { texte }` : son propre blocage après signalements ; fin par `Action::Demandee`, puis `Contacts::limite(id)`. Un à la fois.
- Une tâche à la fois, dans l'ordre (le site les mène de front) : des recherches simultanées ne font qu'un
  remplissage et qu'une fenêtre. `Fermer` : tout ce qui attend reçoit `Ferme`, jetons et fenêtre lâchés.
- Limites : conception du 14 décembre, §11 (quotas du serveur, repli au dernier moment, jetons de la veille
  jetés, réserve jetée réécrite à l'écriture suivante).

Tests : 29 scénarios de plus dans `tests/contacts.rs` ; le faux annuaire signe les demandes de
jetons avec la clé des vecteurs communs `privacypass.json` (dépendance de test `blind-rsa-signatures`, même
version épinglée) et vérifie chaque jeton dépensé avec la clé publique. Repris de `contacts.test.ts` : les 7
de « recherche », « émetteur des jetons autre que l'hôte du site… », « jeton refusé : la réserve est jetée… »,
« ik rendue par le serveur autre que celle du QR… » (la partie recherche). Propriétés des jetons : chacun se
vérifie avec la clé publique, aucun n'est présenté deux fois, aucune demande de jeton ne porte le nonce ni
l'authentificateur d'un jeton présenté.

## Quatrième tranche, part 4a : envoi d'une demande

`Evenement::Demander { demande, a, message }` (`a` : le `Resultat` d'une recherche ou d'un QR scanné), fin par
`Action::Demandee`. Repris de `envoyerDemande` de `web/src/contacts/contacts.ts` :

- refus avant tout envoi : `Ferme`, `IdentiteAbsente` (pas d'inscription dans cette ouverture), `MemeCompte`,
  `DejaDemande` (conversation ou demande existante, ou envoi en cours vers ce compte), `DejaRecue { n }` (sa demande,
  relevée, attend chez nous : l'app ouvre la demande `n`, à accepter d'un geste ; jamais acceptée à sa place), `EnCours` (une demande ou
  une inscription à la fois), clé de demandes refusée (`verifier_cle_demandes`, jugée **avant** de prendre un
  KeyPackage : sur le site elle ne l'est qu'au scellement, un KeyPackage et un jeton sont alors perdus) ;
- coffre privé relu d'abord (cinquième tranche, part 3 ; comme `entreeDuJour` du site) ;
- entrée du coffre réécrite si elle est illisible ou d'avant le jour de la fiche (mêmes étapes que
  l'inscription : clé de demandes tournée si besoin, `PUT directory/entry`, coffre ; ni identité ni
  KeyPackages), avec le niveau et le code du coffre ;
- KeyPackage : celui du QR, sinon pris par la boîte du compte (un jeton de demande) ; fiche absente : `Absent` ;
  autre `ik` : `IkDifferente` ;
- conversation créée, demande scellée (entrée du coffre, message, preuve du QR si QR), puis `Creer` donné aux
  conversations sous un numéro interne (à partir de 2^63 : l'app numérote ses propres demandes en dessous) :
  `S_conv` au coffre, boîte (un jeton), dépôt (un jeton, `annuaire::deposer`), repris tant que le réseau coupe
  ou que le serveur dit `limite`. `Action::DeposerDemande` et la `Reponse` de cette création ne sortent plus
  vers l'app ;
- jeton refusé à la création de la boîte : `conversations::Erreur::Jeton` (code nouveau, avant : `Refuse`), et
  la réserve de demande est jetée.

Une demande entière dépense 3 des 6 jetons de demande de la réserve ; une troisième dans les minutes qui
suivent passe par le repli (émission au dernier moment).

Tests : 14 scénarios de plus dans `tests/contacts.rs` (59 en tout), dont, de `contacts.test.ts` : « double
clic… », « clé trop vieille… », « KeyPackage d'un autre compte… », « entrée du coffre d'un jour passé, ou
illisible… », « niveau et code au coffre… » (côté envoi), « sans inscription dans cette page » (côté envoi et
QR). Le faux annuaire reçoit les dépôts ; le test les ouvre avec le trousseau du destinataire, vérifie l'entrée
jointe au jour du dépôt et rejoint le Welcome.

## Quatrième tranche, part 4b : demandes reçues

Module `src/contacts/demandes.rs` (même machine `Contacts`), porté de `releverDemandes`, `trancher`,
`accepter`, `refuser`, `bloquer` et `codeSecurite` de `web/src/contacts/contacts.ts`.

- **Coffre** : refusés, bloqués et contacts se lisent au coffre privé. Trois écritures de plus : `Contact`
  (contact au jour du serveur, `ik` retirée des refusés, conversation `{ ik, s_conv }`, secret du QR remplacé
  si la preuve du QR était valide), `Refus`, `Blocage`. Les écritures du coffre que les conversations demandent
  (`conversations::Coffre`) passent par ici.
- **Une seule poignée d'identité** : à l'ouverture des conversations, l'identité d'appareil leur est donnée ;
  les contacts la lisent par `Conversations::identite()`. C'est elle qui ouvre les Welcome (la clé du KeyPackage
  y est consommée) et qui est réexportée aux décisions.
- **Relève** : `Evenement::Relever { demande }`, fin par `Action::Relevees` (les demandes en attente d'une
  décision, `DemandeRecue { n, ik, sorte, pseudo, message, vignette, qr }`). Une à la fois (`EnCours`). Lots de 32, 8
  lectures au plus (`reponse_invalide` au-delà, ou si un lot plein recule), dépôts jetés acquittés par lot.
  Chaque dépôt : déjà en attente, sauté ; illisible, jeté ; jugé par `regles::decider` (bloqué, déjà vu ou déjà
  en conversation : jeté) ; Welcome refusé : laissé au serveur le jour du dépôt et le lendemain (un autre appareil du compte
  peut l'ouvrir), jeté ensuite ; une demande plus récente du même compte remplace celle d'avant, sauf pendant
  sa décision. `pseudo` : celui de l'entrée jointe, vérifiée au jour du dépôt, sinon absent (« non vérifié »).
- **Aucune demande ne s'accepte toute seule** (D42-252, 31 décembre 2026) : celle de quelqu'un que nous avons demandé, ou
  qui nous a refusés, se montre comme une autre. Acceptée, la nôtre restée sans réponse n'est plus montrée ; elle est écoutée
  jusqu'à ses 29 jours, au cas où l'autre l'accepte au même moment. En face, la sienne quitte la liste à la relève suivante ;
  touchée avant : `Accepter` rend `Ok` sans rien refaire, `Refuser` rend `DemandeInconnue`.
  *App modifiée* : elle ne peut accepter que pour elle-même ; personne n'est contact sans notre geste ou notre demande.
  *Limite assumée* : nous ne disons jamais un refus, mais qui a demandé, n'a pas eu de réponse, puis reçoit une demande de
  la même personne peut le deviner.
- **Photo du profil** (D42-253, 31 décembre 2026) : une vignette, réduite par l'app (128 points de côté, JPEG ou WebP qualité 90,
  moindre seulement au-delà de `VIGNETTE_MAX`, 7 500 octets), gardée au coffre de profil avec la photo (`Changement::Photo`,
  `PhotoAjoutee`). Elle part dans la partie chiffrée de nos demandes (`DemandeRecue::vignette`) ; 200 émojis longs peuvent ne pas
  lui laisser la place : la demande part sans elle. L'acceptation renvoie celle de qui accepte, et tout changement ou retrait
  va à chaque contact par sa conversation (message `vignette`, 3 trames au plus), une fois : la conversation garde
  l'empreinte de celle envoyée, oubliée quand l'autre revient par le point (peut-être un téléphone neuf). Reçue, elle est
  gardée avec la discussion : `Discussions::vignette`, à redessiner par l'app avant de la montrer.
  *App modifiée* : une image de plus de 7 500 octets, ou ni JPEG ni WebP par ses premiers octets, est ignorée ; dans une demande,
  la demande reste. Le moteur ne décode rien. *Chaque identité* n'envoie que la sienne : `App` les sépare par identité.
  *Limites* : le serveur voit un dépôt de trois trames à l'acceptation ou au changement, d'où il peut deviner qu'une photo part, pas laquelle.
  Une vignette restée sans être lue 30 jours est perdue jusqu'au changement ou au retour suivant.
- **Décisions** : `Evenement::Accepter`, `Refuser`, `Bloquer { demande, n }`, fin par `Action::Tranchee`, l'une
  après l'autre. Coffre écrit d'abord ; puis enregistrement de l'appareil (empreinte dans `vues`, une décision
  de plus ; identité gardée réécrite sans la clé du KeyPackage de la demande tranchée (Welcome rejoué sur une
  copie) si d'autres demandes attendent, sinon réexportée sans les clés de tous les KeyPackages consommés) ;
  puis, pour une acceptation, `Rejoindre` donné aux conversations, pour un blocage, `BloquerDemande` (la boîte de
  la demande est fermée : celui qui a demandé lit « Tu as été bloqué ») ; puis accusé de relève. Une
  écriture ratée : la demande reste en attente, rien n'est acquitté (`Coffre`, `Rangement`). Demande inconnue
  ou déjà en cours de décision : `DemandeInconnue`.
- **Renouvellement** : à la dixième décision (sans autre demande en attente), 20 KeyPackages neufs sont gardés
  avec l'identité avant d'être publiés ; l'identité ne garde que les clés du lot neuf et du dernier lot publié.
  Publication perdue : la décision aboutit, les KeyPackages gardés partent à l'ouverture suivante.
- `Contacts::code_securite(ik)` : 60 chiffres, le même des deux côtés ; `MemeCompte` avec sa propre `ik`.

Le jour du serveur retenu est le dernier lu, comme sur le site. Écarts avec le site : les
décisions passent une par une pour tout le compte (le site n'en bloque qu'une par demande) ; un accusé de
relève perdu après une décision gardée ne rend pas d'erreur (le dépôt est jeté à la relève suivante). Écarts et limites écrits dans la conception du 14 décembre, §6.

Tests : 26 scénarios de plus dans `tests/contacts.rs` (86 en tout ; 111 depuis la cinquième tranche, part 3), avec deux apps ou plus reliées par un faux
serveur des boîtes (abonnement, dépôt, accusé, création, point). Repris de `contacts.test.ts` : « acceptée… »,
« refusée puis redemandée… », « dépôt copié par le serveur… », « deux demandes du même compte… »,
`demandes_croisees` (un seul accepte, ou les deux à la fois), « demande du même
compte pendant une décision… », « âge de l'entrée jugé au jour du dépôt… », « Welcome refusé… »,
`welcome_refuse_acquitte_apres_la_veille`, `releve_tous_les_lots`, `releve_bornee`, « coffre plein… »,
`rechargement_garde_identite` (Welcome d'avant le rechargement, demande montrée de nouveau), « empreinte gardée
à la décision… », QR « scanné… » ; de `conversations.test.ts` : `identite_reecrite_sans_la_cle_du_kp_consomme`,
`renouvellement_apres_dix_decisions`. `DemandeRecue` s'affiche (`Debug`) sans message, pseudo ni `ik`.

## Cinquième tranche, part 1 : forme et contenu des coffres

Module `src/coffres.rs`, porté de `web/src/account/vaults.ts` (`sceller`, `ouvrir`, `profilEnJson`,
`profilDeJson`, `priveEnJson`, `priveDeJson`). **Rien n'est chiffré ici** : la clé et AES-256-GCM
restent à l'app, comme pour l'état gardé, sauf les deux coffres neufs de l'inscription.

- **Écrire un coffre**, ce que l'app fait, dans l'ordre : `Prive::en_json()` ou `Profil::en_json()` ;
  `clair(json)` (longueur sur 4 octets, JSON, zéros jusqu'au plus petit palier de 4, 16, 64 ou 256 Kio) ;
  12 octets d'aléa du système (nonce) ; AES-256-GCM du clair avec la clé du coffre
  (`shhdrop_core::compte::cle_prive` ou `cle_profil`), étiquette de 16 octets, données authentifiées de
  `donnees_authentifiees(sorte, h, version)` (en-tête, `h` du compte, numéro de version sur 8 octets) ;
  `sceller(sorte, version, nonce, chiffré suivi de l'étiquette)`. Le coffre s'écrit avec le numéro connu plus
  un.
- **Lire un coffre** : `decouper(sorte, blob, version annoncée par le serveur)` rend le nonce et le chiffré ;
  déchiffrement avec les mêmes données authentifiées (étiquette fausse : coffre illisible) ;
  `json_du_clair` ; `Prive::de_json` ou `Profil::de_json`.
- **Contenu** : lecture stricte et écriture octet pour octet comme le site (ordre des champs, champs de la
  messagerie écrits seulement s'ils existent, listes vides non écrites, `proposer_profil` toujours vrai, thème
  et verrou écrits s'ils sont choisis). Les entrées de `pass`, un
  contact qui porte un champ inconnu et les champs inconnus de la racine du coffre privé (version plus récente,
  réécrits en dernier, comme sur le site) sont gardés tels qu'ils ont été lus ; au-delà de la taille du coffre,
  l'écriture est refusée, rien n'est perdu. Les secrets sont lus sans copie
  intermédiaire et écrits dans un tampon réservé d'avance, effacé quand il est lâché.
- **Écarts avec le site**, tous dans le sens strict : un secret en hex écrit avec des échappements JSON est
  refusé (le site l'accepte, mais ne l'écrit jamais ainsi) ; un JSON précédé d'une marque d'ordre d'octets est
  refusé ; une entrée de liste est réécrite telle quelle, sans être remise en forme.

- **Catégories des discussions** (D42-268, D42-280 ; `src/coffres/categories.rs`) : champ facultatif `categories`, à la
  racine après `scannes` et dans chaque identité ajoutée, qui a les siennes. Une entrée : `id` (8 octets au hasard), `nom`,
  `icone`, `couleur` (codes des listes fermées de l'app, écrits s'ils ne sont pas 0), `membres` (`ik` d'une personne ou
  d'un groupe), puis les champs d'une version future. `id` 1 et 2 : « Conversations » et « Groupes », automatiques, sans
  membre ni nom obligatoire. Champ absent : jamais touchées, ces deux-là ; `[]` : toutes supprimées. À la lecture, un nom plus
  long, un code inconnu ou plus de huit catégories ne rendent pas le coffre illisible ; un geste d'ici ne les écrit jamais.

Tests : `tests/coffres.rs`, 22 scénarios, dont les vecteurs communs du contenu, `engine/vectors/coffre-prive-v1.json`
(écrits ici, rejoués par le site), avec les champs `bloque_par` (comptes qui nous ont bloqués, après
`demandes`) et `bloques_infos` (page « Personnes bloquées », en dernier : `ik`, `pseudo`, `nom`, `depuis`,
ces quatre champs exactement, `ik` unique, écrit seulement s'il n'est pas vide). Les 5 coffres de `engine/vectors/compte-v3.json` (ceux que lit
`web/src/account/vaults.test.ts`) sont scellés avec l'AES-256-GCM de RustCrypto (dépendance de test
seulement) et comparés octet pour octet, puis rouverts ; le contenu reprend les scénarios de
`vaults.test.ts` (« forme des coffres », « contenu du coffre de profil », « contenu du coffre privé »,
« identité, contacts et demandes », conversations, coffre plein).

## Cinquième tranche, part 2 : lecture et écriture d'un coffre

Module `src/coffres/ecriture.rs` : `Coffre<T>` (`T` : `Prive` ou `Profil`), porté de `creerCoffre`
(`vaults.ts`). Machine pure, une opération à la fois (une lecture qui croise une écriture d'ici passerait pour
un retour en arrière).

- **Ouverture** : `Coffre::ouvrir(vu, copie)` (`vu` : plus grand numéro de version retenu sur l'appareil ;
  `copie` : le coffre gardé avec lui, déchiffré par l'app, `None` s'il manque ; rien n'est lu avant le
  premier `Relire`) ou `Coffre::creer(valeur)` (compte neuf, numéro 0).
- **Événements** : `Ecrire { demande, modification }` (une fonction du contenu, rejouée après un conflit ;
  elle rend faux si elle ne s'applique pas à ce contenu : rien n'est écrit, `Refusee`), `Relire { demande }`,
  les réponses de l'app `Lu`, `Ecrit`, `Retenu`, et `Fermer`.
- **Actions** : `Lire { requete }` (l'app lit le coffre du serveur et le déchiffre avec le numéro annoncé ;
  réponse `Lu::Coffre { version, json }`, `json` absent s'il ne se déchiffre pas) ; `Sceller { requete,
  si_version, version, json }` (l'app scelle au numéro `version` et l'écrit si le serveur en est à
  `si_version` ; réponse `Ecrit::Ok(numéro rendu)`, `Conflit(numéro du serveur)` ou `Echec`) ; un échec, à la lecture comme
  à l'écriture, dit pourquoi : `HorsLigne` (à réessayer), `Session` (expirée : se reconnecter), `Autre` ;
  `Retenir { rangement, version }` (l'app garde sur l'appareil, d'un bloc, ce numéro et le coffre scellé
  qu'elle vient de lire ou d'écrire, tel quel ; les deux effacés par « Se déconnecter ») ;
  `Fait { demande, resultat }`.
- **Règles** : écriture au plus grand numéro vu plus un ; un autre numéro rendu : `ReponseInvalide` ; conflit :
  relecture, modification rejouée sur le coffre du serveur, 3 envois au plus (`Conflit`) ; numéro lu, ou
  annoncé par un conflit, plus petit que le plus grand vu (`comptes.db` restaurée, ou serveur qui ment) : la
  vieille copie n'est jamais lue, le contenu d'ici est remis au serveur au-dessus du plus grand numéro vu, dans
  les mêmes 3 envois ; rien à remettre (ni valeur, ni copie lisible) : `Recule` ; un numéro plus
  grand est retenu sur l'appareil **avant** que la valeur serve, et seulement une fois le coffre déchiffré et
  son contenu accepté (un numéro inventé par le serveur ne bloque jamais l'appareil) ; rangement raté :
  `Rangement`, la valeur d'avant reste ; toute autre erreur passe telle quelle, sans nouvel essai ; contenu
  refusé ou trop grand : rien n'est envoyé.

Limites : ce qui avait changé depuis un autre téléphone, jamais vu par celui-ci, n'est pas dans sa copie ; un
serveur malveillant peut faire réécrire le même contenu à chaque relecture ; il n'en apprend rien de plus.

Tests : `tests/coffre_ecriture.rs`, 12 scénarios, repris de « écritures : fusion sur 409, gen plus petit
refusé » de `vaults.test.ts` (deux appareils en même temps, profil fusionné, numéro plus petit refusé, lecture
croisée par des écritures, conflit à chaque essai, numéro retenu, erreur sans nouvel essai et ses trois
sortes), plus le compte neuf, l'écriture avant la première lecture, la fermeture et la modification refusée.

## Cinquième tranche, part 3 : le coffre privé dans la machine des contacts

`Contacts` contient le coffre privé (`coffres::Coffre<Prive>`) : l'app ne voit plus que des octets à
déchiffrer ou à chiffrer.

- **Ouverture** : `Ouverture::coffre` est `Coffre::ouvrir(plus grand numéro retenu, coffre gardé avec lui)`, ou
  `Coffre::creer(Prive::default())` pour un compte neuf. Rien n'est lu avant la première inscription :
  `Inscrire` lit le coffre s'il ne l'a pas encore été. `Contacts::prive()` rend le coffre tel qu'il a été lu ou
  écrit en dernier (contacts, bloqués, mentions `bloque_par`) ; rien avant la première lecture ni après
  `Fermer`.
- **Vers l'app** : `Action::Coffre(coffres::Action)` (`Lire`, `Sceller`, `Retenir` ; jamais `Fait`),
  répondues par `Evenement::CoffreLu`, `CoffreEcrit`, `CoffreRetenu`. `CoffreChange` (des contacts) n'existe
  plus : le coffre est relu sans que l'app y pense, au retour au premier plan (`PremierPlan` des
  conversations), avant chaque relève (qui échoue, sans lire la boîte de demandes, si le coffre ne se lit
  pas) et avant chaque demande envoyée ; l'app peut aussi le demander (`Evenement::RelireCoffre { demande }`,
  fin par `Action::CoffreRelu`).
- **Événements internes** : `CoffreEcrit`, `CoffreChange`, `Jeton`, `BlocagesRanges`, `Creer`, `Rejoindre`
  et `DemandeDeposee` des conversations sont donnés par `Contacts` ; envoyés par l'app
  (`Evenement::Conversations`), ils sont refusés : rien ne se passe. Une conversation ne se fait que par
  `Demander` ou par une demande acceptée.
- **Écritures** : celles de l'inscription, des décisions et des conversations sont des modifications
  rejouées sur le coffre du serveur après un conflit (3 envois au plus). Le trousseau neuf ne s'applique que
  si celui du coffre est encore celui qu'on a tourné, sinon `Coffre(Refusee)` : l'inscription refaite reprend
  sur le trousseau de l'autre appareil. `Erreur::Coffre` porte la raison (`ErreurEcriture` : `Echec(HorsLigne)`,
  `Echec(Session)`, `Echec(Autre)`, `Conflit`, `Recule`, `Refusee`, `Forme`…) ; machine fermée : `Ferme`.
- **Les conversations suivent** : après chaque lecture ou écriture qui change le numéro du coffre, ici ou
  ailleurs, elles reçoivent ses conversations (`CoffreChange`, donné par `Contacts`, plus par l'app). Leurs
  écritures (`conversations::Coffre`) se font ici et leur réponse `CoffreEcrit` vient d'ici.
- **Contact** : une conversation du coffre est « acceptée » si son `ik` est dans les contacts du coffre. Le
  contact écrit à l'acceptation vue chez celui qui a demandé porte le jour du serveur, comme l'autre.
- **Avant une demande** : le coffre est relu (niveau, code, entrée et contacts d'un autre appareil) ; contact
  accepté ailleurs entre-temps : `DejaDemande`, rien n'est dépensé.
- **Blocage** : bloquer une demande ajoute l'`ik` aux bloqués du coffre ; bloquer un contact
  (`conversations::Evenement::Bloquer { demande, ik, nom }`) l'ajoute aussi, retire le contact et le `S_conv`.
  Les deux retirent aussi l'ancien contact et la mention `bloque_par` de cet `ik`, et écrivent son entrée de
  `bloques_infos` si elle n'y est pas : nom de compte (celui du contact, ou de la demande), nom affiché (`nom`
  donné par l'app ; vide pour une demande), jour du serveur. Être bloqué (boîte
  fermée) : `ik` ajoutée à `bloque_par` (« Tu as été bloqué »), `S_conv` retiré, le contact reste sous la
  mention. Bloqués, refusés et contacts des règles d'une demande viennent du coffre.
- **Blocage, suite** (D42-144, D42-146) : `Evenement::Debloquer { demande, ik }` retire `ik` des bloqués et
  de `bloques_infos` (ni le contact ni les messages ne reviennent ; sa demande suivante est montrée comme une
  première) ;
  `Evenement::Quitter { demande, ik }`, pour la discussion d'un compte qui nous a bloqués, retire sa mention
  de `bloque_par` et le contact ; fin par `Action::CoffreModifie`. Une demande vers ce
  compte est refusée au nom de toutes les identités (`Erreur::BloquePar`, liste `interdits` du coffre, 500 au plus),
  même la discussion quittée, jusqu'à ce qu'on accepte une demande venue de lui ;
  vers un compte qu'on a bloqué, de même (`Erreur::Bloque`, « débloque d'abord »). La demande reçue d'un
  compte qui nous a bloqués est montrée comme une première (`Nouvelle`) ; acceptée, la mention s'en va et
  l'ancien contact est remplacé (décisions du propriétaire, 25 décembre 2026).
- **Catégories** (D42-268) : `Evenement::Categories { demande, geste }` ; gestes `Poser` (création avec
  `Categorie::nouvelle`, « Annuler » une suppression, remettre une automatique), `Modifier` (nom, icône, couleur,
  discussions ajoutées et retirées), `Supprimer`, `Deplacer`. Chacun ne dit que ce qu'il change et se rejoue après un conflit : deux
  appareils gardent tous les deux leurs changements. `Coffre(Refusee)`, rien n'est envoyé : neuvième catégorie, nom vide
  ou de plus de 20 lettres, code hors liste, catégorie supprimée ailleurs. `Prive::categories(identité)` les relit. Chaque
  écriture du coffre en retire qui n'a plus de discussion : bloqué, discussion quittée, groupe quitté ou terminé. La lecture fait de même, pour
  un coffre écrit par une version d'avant.
- **Pass** et mois de la clé vérifiée : gardés tels quels à chaque réécriture, sans événement pour les modifier.
- **Retour en arrière** : un numéro plus petit que le plus grand vu (relecture, conflit, ouverture suivante)
  n'est jamais lu ; le coffre d'ici est remis (part 2). Sans copie gardée : `Coffre(Recule)`.

Limites, écrites ici et dans la conception du 14 décembre, §6 :

- le coffre s'écrit au serveur : hors ligne, une inscription, une décision et l'acceptation vue échouent
  (`Echec(HorsLigne)`) et sont à refaire, sans file d'attente (décision du propriétaire, 25 décembre 2026) ;
  la mention « bloqué » et le coffre d'un blocage, eux, sont rejoués au retour du réseau (`ReseauRevenu`), au
  retour au premier plan et à l'ouverture suivante, tant que la conversation est encore sur l'appareil ;
- rien ne dit à l'appareil que le coffre a changé ailleurs : il le voit au retour au premier plan, à une
  relève, à une demande envoyée ou à sa prochaine écriture (conflit) ; une demande déjà montrée, tranchée
  entre-temps sur un autre appareil, reste montrée jusqu'à l'ouverture suivante ;
- débloquer un compte déjà débloqué ailleurs, ou quitter une discussion sans mention, rend `Coffre(Refusee)` ;
- `bloques_infos` (page « Personnes bloquées », D42-146) : pas d'entrée pour un compte bloqué depuis le site
  (qui n'écrit que `bloques`) ; nom affiché vide pour une demande bloquée, ou si l'app s'est arrêtée entre le
  blocage et l'écriture du coffre ; nom et nom de compte sont ceux du jour du blocage ;
- un champ inconnu d'une entrée de `conversations` ou de `bloques_infos` (version future) fait refuser le coffre,
  comme sur le site.

Tests : 28 scénarios de plus dans `tests/contacts.rs` (118 en tout), sur un faux serveur qui garde un coffre par
compte, partagé par ses appareils (numéro et JSON en clair : le chiffrement est le travail de l'app) : compte
neuf, première lecture, hors ligne et session expirée, conflit pendant une décision (coffre relu, décision
rejouée), conflit à chaque essai, relecture (bloqués, contacts et conversations d'un autre appareil), contact
accepté ailleurs, blocage d'un contact et mention gardée, mention malgré un conflit, numéro en retour arrière,
listes hors messagerie, refusés sans doublon, `S_conv` d'un autre appareil gardé, deux appareils inscrits en
même temps, trousseau changé ailleurs, événements internes refusés, blocage et mention hors ligne rejoués
(app rouverte, retour du réseau), coffre relu au premier plan, relève sans coffre lisible, demande vers un
compte qui nous a bloqués, quitter (et déjà quittée ailleurs), débloquer (contact, demande), machine fermée,
`bloques_infos` (écrites, retirées, déjà écrites ailleurs), demande de qui nous a bloqués (acceptée, bloquée),
demande vers un compte bloqué, création venue de l'app refusée. Les 86 scénarios d'avant passent sur le même faux serveur : « coffre changé
ailleurs » y est une vraie écriture d'un autre appareil. Le faux serveur des boîtes ferme une boîte (`0x09`,
`0x88`).

## Cinquième tranche, part 4 : le coffre de profil tenu par une machine

`src/profil.rs` : `CoffreProfil` tient `coffres::Coffre<Profil>` et nomme les écritures que le site fait dans
`web/src/account/session.svelte.ts` (`ecrireProfil`, `ecrireTheme`, `ecrireReglageVerrou`), parce qu'une app
ne peut pas passer de fonction au moteur.

- **Événements** : `Relire { demande }`, `Changer { demande, quoi }` (`Changement::Photo`, `Langue`, `Theme`,
  `Verrou`, `PhotoAjoutee`, `CleVerifiee` ; `Telephone` : la machine de tête seule), les réponses de l'app `Lu`, `Ecrit`, `Retenu`, et `Fermer`. **Actions** : celles de
  `coffres::Coffre` (`Lire`, `Sceller`, `Retenir`, `Fait`).
- Chaque changement ne touche qu'à son champ et se rejoue sur le coffre du serveur après un conflit : deux
  appareils qui changent deux réglages en même temps les gardent tous les deux ; le pseudo, le pass (champ
  d'avant) et les autres réglages restent tels quels. Photo de plus de 64 Kio : `Forme(PhotoTropGrande)`,
  rien n'est envoyé.
- `CoffreProfil::valeur()` : le profil lu ou écrit en dernier (rien avant la première lecture ni après
  `Fermer`).

Hors de cette part : le changement de pseudo, pas pour maintenant (décision du propriétaire, 25 décembre
2026 ; le serveur le valide d'abord, puis le coffre et l'entrée d'annuaire le portent ; la requête du compte
n'est pas portée) ; `Contacts` reçoit le pseudo à son ouverture (`Ouverture::pseudo`) : c'est la machine de
tête qui le prend dans le coffre de profil (« Sixième tranche, part 2 ») ; la copie du réglage du verrou gardée sur l'appareil (lue avant le coffre) reste à l'app
(confirmé le 25 décembre 2026).

Tests : `tests/profil.rs`, 6 scénarios (chaque champ seul, deux appareils en même temps, photo trop grande,
avant la lecture, hors ligne, session expirée, retour en arrière, compte neuf, fermeture).

## Sixième tranche, part 1 : appels à deux

`src/appels.rs` : `Appels`, la signalisation et les décisions d'un appel à deux, portées de
`web/src/messagerie/appels.ts` et de ce qui, dans `web/src/salon/appel.ts`, ne touche pas au média. Le média
(micro, caméra, WebRTC, DTLS-SRTP) reste à l'app : le moteur ne chiffre rien ici et ne voit aucun son.

`qui` : le contact (`ik`) et celle de nos identités qui lui parle.

| Événement | Sens |
|---|---|
| `Appeler { demande, qui, video, direct }` | lance l'appel (fait sonner) ou rejoint celui du contact ; `Action::Appele` (`Erreur::EnCours` : un autre appel est en cours ou sonne) |
| `Decrocher { qui, video, direct }`, `Refuser { qui }`, `Raccrocher { qui }` | réponses à la sonnerie, fin de l'appel (ou de l'entrée en cours) |
| `Micro { qui, actif }`, `Camera { qui, active }` | dans l'appel seulement ; l'autre le lit aussitôt |
| `Recu { qui, message }` | message d'appel du contact (`conversations::Action::Appel`) |
| `Relais { essai, relais }`, `Media { essai, camera }` | réponses à `Action::Relais` et `Action::Media` (`None` : pas de relais, micro refusé) |
| `Signale { n, ok }` | fin de `Action::Signaler` (`conversations::Action::Reponse` ; faux : pas parti) |
| `Decrit`, `Candidat`, `Lien { qui, paire, … }` | ce que WebRTC rend pour la connexion `paire` : description, candidat, état |
| `Oublier { qui }` | contact bloqué ou retiré : tout s'arrête, plus rien n'est montré |
| `Heure`, `Fermer` | réveil ; « Se déconnecter » |

| Action | Ce que l'app fait |
|---|---|
| `Relais { essai, qui }` | demande les identifiants (`conversations::Evenement::Relais`) |
| `Media { essai, qui, video }` | ouvre le micro (et la caméra) ; garde le flux sous `essai` |
| `Lacher { essai }` | arrête ce micro et cette caméra |
| `Signaler { n, qui, message }` | `conversations::Evenement::SignalerAppel` ; un seul en route par contact |
| `Paire { qui, paire, quoi }` | `Ouvrir { essai, relais, direct, offre }` (connexion neuve ; `direct` faux : relais seulement), `Distante { sorte, sdp }`, `Candidat`, `Fermer`, dans l'ordre |
| `Son(Option<Son>)` | son à jouer à la place du précédent : `Retour` et `Sonnerie` en boucle, `Occupe` et `Fin` une fois ; `None` : silence |
| `Permis { jusqu_a }` | micro et caméra permis jusqu'à cette heure, à la place du bail d'avant : sans bail neuf, l'app coupe seule le son et l'image, sans lâcher le micro, et les rend au bail suivant ; `None` : elle lâche tout de suite, et lâche ce qui s'ouvrirait encore |
| `Manque { qui, video }` | appel manqué : à l'app de le noter et de notifier |
| `Change { qui }` | relire `Appels::de(qui, t)` (`Vue` : état, sonnerie, l'autre, issue, erreur, début, fins) |
| `Reveiller { a }` | un seul réveil, redemandé quand l'échéance change |

- **Places** : 0 pour la plus petite clé d'identité, la même des deux côtés ; la place 0 propose, l'autre
  répond. Une offre de la place 1, un signal pour une autre place ou d'un autre appel : ignorés.
- **Un seul appel à la fois** : un autre contact qui appelle pendant ce temps reçoit `appel_refus` (`attente`),
  qu'il lit « occupé » (`Issue::Occupe`), et nous avons `Manque`. L'appel lancé s'arrête dès qu'il est refusé,
  occupé ou sans réponse (30 s, `Issue::Absent`) ; la sonnerie reçue s'arrête 30 s après son premier message, même si l'appelant a
  disparu.
- **Trames perdues** (30 décembre 2026) : présence et sonnerie sont redites toutes les 5 s tant que ça sonne, la présence
  aussi tant que le lien direct manque. Un
  appel déjà sonné ici ne ressonne pas et sa sonnerie n'est pas prolongée. Un appel fini pour nous (raccroché,
  refusé, occupé, sonnerie finie) est oublié aussitôt ; à chaque présence que l'autre y dit encore, notre réponse est
  redite. Un seul appel manqué. Sonnerie vieille de plus d'une minute (retenue par le
  serveur) : elle ne sonne pas, l'appel manqué est dit (`Tardif`). Raccroché, refusé, occupé : déposé, donc jamais perdu. `banc_a_coupures` (250 graines) : l'autre ferme en
  0,35 s au plus une fois le réseau là (14,9 s avant).
- **Autre disparu** : lien direct coupé (ou jamais établi) et plus de présence depuis 16 s (`ABSENT_MS`) : raccroché
  (`Fin::Seul`), 23 s au pire après la mort de son app (105 s avant). Coupure de 10 s : l'appel reste.
- **Décroché pendant une coupure** (30 décembre 2026) : sans relais, ça ressonne aussitôt avec `Fin::Relais`, jusqu'à la
  même heure (30 s après le premier signal) ; l'appelant parti entre-temps : appel manqué.
- **Micro et caméra permis** (30 décembre 2026) : un seul état, `Appels::permis()` (`App::permis()`), vrai dans l'appel et
  pendant l'ouverture du micro pour y entrer, faux partout ailleurs. Dit par `Action::Permis` comme un bail de 3 s
  (`BAIL_MS`) redonné chaque seconde (`BAIL_REDIT_MS`) : machine arrêtée ou figée, micro coupé. L'entrée est abandonnée après une minute (`ENTREE_MS`), ou dès que l'appelant raccroche.
- **Sons** (décision du propriétaire, 30 décembre 2026) : `Fin` quand un appel décroché se termine, des deux côtés et
  coupure comprise, et chez l'appelant resté sans réponse, ou refusé ; `Occupe` ; rien pour qui refuse ni pour qui raccroche avant
  la réponse. Rien de plus ne part sur le réseau.
- **Un appel remplace l'ancien** (30 décembre 2026) : tant que nous ne sommes pas avec lui (dehors, ou plus de
  présence depuis 20 s), le dernier appel annoncé par l'autre est le bon ; un appel raccroché ici ne revient jamais.
- **Appels croisés** : le plus petit identifiant l'emporte ; chacun ne change qu'une fois, et jamais une fois la
  connexion établie. Personne ne sonne.
- **Rappeler** (D42-219) : sans limite, tout de suite après un appel raccroché, refusé ou sans réponse. Contre un contact
  qui sonne sans arrêt : « Bloquer ».
- **Présence** : redite toutes les 15 s, et répondue si la nôtre date de 10 s ; tant que l'app dit le lien direct tenu, l'autre muet reste (D42-247) : elle doit donc
  passer chaque `disconnected`, `failed` et `closed` de WebRTC (`Evenement::Lien`) ; sinon montré `Lien::Coupe`
  à 20 s, retiré à 40 s ; seul dans l'appel une minute : raccroché (`Fin::Seul`). L'autre qui raccroche met fin à l'appel.
- **Connexion** : trois reprises rapides (2 s) après un échec, puis au rythme des présences ; jamais établie
  après 20 s : refaite ; offres en rafale : une connexion établie n'est pas refaite, une en cours au plus toutes
  les 10 s. Offre et réponse en morceaux de 3 000 octets (8 au plus, dans l'ordre), candidats arrivés trop tôt
  gardés (64 au plus). Description jugée attendue avant d'être lue, puis filtrée en un temps qui suit sa taille.
- **Adresse IP** : `direct` (réglage « Connexion directe » de l'app, éteint au départ, donné à chaque appel) doit être vrai chez
  les deux ; sinon, et toujours pour une identité ajoutée : relais seulement, aucun
  candidat direct envoyé ni accepté, lignes `a=candidate` directes retirées des descriptions dans les deux sens ;
  l'adresse liée d'un candidat du relais (notre adresse publique) est toujours remise à zéro. Une offre reçue
  doit avoir exactement une section audio et une vidéo.
- **File d'envoi** : 12 messages d'un coup puis 1,5 par seconde, sous la limite du serveur ; un message qui ne
  part pas (`PasMaintenant`) est réessayé 400 ms plus tard, abandonné après 20 s ; la présence passe devant, la
  fin d'un appel part avant tout ce qui suit ; un message périmé (présence remplacée, signal d'une connexion
  fermée, tout après avoir raccroché) n'est jamais renvoyé.
- **4 heures** (durée des identifiants du relais) : `Vue::fin_proche` dix minutes avant, raccroché 5 s avant
  (`Fin::Duree`) ; rappeler marche.
- **Blocage, contact retiré** (D42-143) : `Oublier { ik }` raccroche (la fin part si la conversation le permet
  encore), ferme la connexion, lâche le micro et ne garde rien : ni issue, ni sonnerie, ni appel manqué. Aucun
  appel d'un compte bloqué ne sonne : `conversations` ne rend `Action::Appel` que pour un contact, et plus
  aucun dès que le blocage est demandé, avant même que l'enregistrement de l'appareil soit écrit.
- Rien n'est gardé sur l'appareil, sauf un dernier mot pas encore déposé (boîte d'envoi, une heure au plus) : une app rouverte ne sait rien d'un appel d'avant.

Limites, dites honnêtement :

- L'historique d'appels (lignes par jour, appels manqués) n'est pas ici : `Manque` et `Change` le donnent à
  l'app, qui le garde 30 jours (`hors_ligne::APPELS_MS`), en supprime une ligne seule quand la personne la balaie (D42-237) et
  l'efface au blocage (D42-143).
- Sur `Oublier` ou `Fermer`, la fin n'a pas toujours le temps de partir : l'autre raccroche alors 16 s après la
  coupure du lien direct.
- L'identifiant d'un appel vient du générateur du système (`shhdrop_salon::nouvel_id`), pas d'un paramètre : les
  scénarios croisés forgent les identifiants.
- Pas portés, parce que la conception de la messagerie n'en veut pas à deux : appel gratuit de 2 minutes,
  attente, pass, sièges d'un salon, annonces d'arrivée et de départ (`appel_fin.gratuit` est lu comme une fin).
- Un appel décroché dont le micro est refusé, ou fini avant que l'autre ait répondu, compte comme manqué.
- App de l'autre tuée en appel, puis relancée : s'il rappelle alors que l'ancienne connexion se croit encore
  établie (quelques secondes), l'appel attend la règle des appels croisés.

Tests : `tests/appels.rs`, 94 scénarios à plusieurs appareils (fausses conversations, faux relais, faux micro,
faux WebRTC, horloge simulée) : les 8 de `appels.test.ts` (les deux qui tiennent aux conversations, « contact
retiré » et « page rechargée », sont déjà dans `tests/conversations.rs` : `appel_par_trame_volatile`,
`appel_pas_maintenant`), ce qui vaut à deux dans `salon/appel.test.ts`, le contact malveillant (offre piégée,
morceaux dans le désordre, signaux forgés, candidats directs), `Oublier`, `Fermer`, le réveil ; 4 tests des
filtres dans le module.

**Appel à plusieurs : pas fait.** Ce que cette forme devra permettre (D42-138, D42-151) : un appel par
conversation et non par contact (clé : la boîte du groupe) ; `autre` et `paire` deviennent des tables par
place, les places données par le groupe et non par l'ordre de deux clés ; `pour` de `appel_sonne` et
d'`appel_signal` porte déjà la place ; celui qui a lancé l'appel peut partir sans y mettre fin (ici, la fin de
l'autre raccroche) ; deux membres qui se sont bloqués ne sont jamais ensemble dans l'appel (D42-151) : la
décision se prend ici, à l'entrée. Les événements et les actions gardent leurs noms ; `ik` devient
(conversation, place).

## Sixième tranche, part 2 : la machine de tête

`src/app.rs` : `App`, le compte ouvert sur un appareil. Elle réunit `CoffreProfil`, `Contacts` (coffre privé,
annuaire, conversations), `Appels` et `Discussions` (« Septième tranche ») derrière un seul `traiter` et un seul réveil ; c'est elle que les apps
appellent. Les événements et les actions des organes gardent leur forme, enveloppés : `Evenement::Contacts`,
`Profil`, `Appels`, `Discussions` ; de même pour `Action`. Les demandes de l'app sont numérotées sous 2^62
(au-dessus : numéros de la machine).

- **Heure** (D42-218, règle et limites : conception de la messagerie §8) : `App::traiter(&Moment { t, date_ms, alea }, …)`. Seule
  l'heure du serveur compte ; `App::heure(t)` la rend à l'écran. Quand elle avance, ce qui est dû est fait avant l'événement.
  Aucune date encore : `Erreur::SansHeure`, rien n'est ouvert, sauf si l'heure gardée vaut encore.
- **Saut d'heure** : une réponse en avance de plus de 5 min sur l'heure connue attend d'être confirmée par une autre, une minute plus tard au moins.
- **Sans réseau après une relance** (30 décembre 2026, `src/hors_ligne.rs`, garde-fous §7) : `Action::Ancre` garde l'écart entre l'heure du serveur et le compteur,
  le compteur et le démarrage ; `Action::HorsLigne`, les pseudos des contacts et le réglage « Vu ». Même démarrage et compteur qui n'a pas reculé : à `Ouvrir`, les
  discussions s'ouvrent aussitôt sans conversations (`Discussions::ouvrir` sans `moi`), tout ce qui va aux conversations attend `Discussions::reprendre` ; les copies
  en clair échues des conversations sont effacées de leur enregistrement (`conversations::purger_garde`). Les identités ajoutées de
  même par `OuvrirIdentite`, qui répond `IdentiteAbsente` : à refaire une fois le compte ouvert. Sinon (téléphone redémarré), l'heure n'est connue qu'au moins : les
  mêmes fils et copies s'effacent, rien ne se montre (`App::discussions()` ne rend rien, `Ouverte { SansHeure }`).
- **Ménage app fermée** : `hors_ligne::reprendre`, `fil`, `copies` ; fonctions sans état, par lots, pour une alarme, une tâche de fond ou une extension de notification,
  à côté de l'app s'il le faut. `Ranger` donne pour cela la `fin` de chaque enregistrement et la `piece` de chaque ligne.
- **Ouverture** (`Ouvrir { demande }`, fin par `Ouverte`), dans l'ordre : coffre de profil lu ; contacts
  ouverts avec le pseudo du profil (l'app ne le donne plus) ; coffre privé lu ; inscription à l'annuaire au
  niveau et au code gardés au coffre privé, « trouvable » si le compte n'en a pas encore (le défaut de la
  conception) ; conversations, appels et discussions ouverts. Un coffre déjà connu (`Coffre::creer`) n'est pas lu.
  Une étape ratée arrête l'ouverture (`Erreur::Profil`, `Erreur::Contacts`) ; `Ouvrir` de nouveau reprend là
  où elle s'est arrêtée. `Ouvrir` pendant une ouverture ou après : `EnCours`.
- **Un seul réveil** : `Action::Reveiller { a }` porte la plus proche échéance des organes, redite
  seulement quand elle change ; à `Heure`, chacun reçoit l'heure (une heure trop tôt ne fait rien). Les
  `Reveiller` des organes ne sortent jamais.
- **Appels branchés dans la machine** : `Signaler` et `Relais` des appels vont aux conversations, leurs
  réponses et les messages d'appel reçus reviennent aux appels, sans passer par l'app. L'app ne donne aux
  appels que les gestes (`Appeler`, `Decrocher`, `Refuser`, `Raccrocher`, `Micro`, `Camera`) et ce que rendent
  le micro et WebRTC (`Media`, `Decrit`, `Candidat`, `Lien`) ; `Recu`, `Signale`, `Relais`, `Oublier`, `Heure`
  et `Fermer` venus de l'app sont ignorés : un message d'appel ne peut venir que d'une conversation.
- **Discussions branchées dans la machine** : `Ecrire`, `Oublier`, `Remis` des conversations et `Recu`, `Donne`,
  `Heure`, `Oublier` des discussions, venus de l'app, sont ignorés ; une discussion dont la conversation n'existe
  plus est effacée.
- **Blocage** (D42-143) : sur `Bloquer`, l'appel avec ce contact est oublié avant tout le reste (connexion
  fermée, micro lâché dans les actions du même `traiter`) ; après chaque événement, un appel dont la
  conversation n'existe plus (bloqué par l'autre, boîte disparue, contact retiré sur un autre appareil) est
  oublié de même.
- **Vie de l'app** : `PremierPlan` (coffre privé relu), `ArrierePlan`, `ReseauRevenu` vont aux conversations ;
  venus de l'app pour un organe seul, comme `Heure` et `Fermer`, ils sont ignorés.
- **« Se déconnecter »** (`Fermer`) : l'ouverture en cours finit par `Erreur::Ferme`, les appels raccrochent
  (fin tentée une fois, micro lâché), les conversations se ferment (connexion fermée, demandes en attente
  finies par `Ferme`), les deux coffres sont lâchés. La machine ne garde alors plus rien : ni profil, ni coffre
  privé, ni identité, ni clés de conversation, ni jetons, ni appel ; tout événement suivant est ignoré
  (`Ouvrir` : `Ferme`). **Ce qui reste à l'app, à effacer par elle** : l'enregistrement de l'appareil, les
  enregistrements des conversations, la réserve de jetons, les écarts (`Ecarts`), `HorsLigne`, `Ancre`, les deux numéros de coffre retenus, la copie du
  réglage du verrou, son historique d'appels et ses messages affichés, la demande (`Veille`), la session ; la clé
  d'appareil, dans la puce, reste. Le moteur n'a pas de disque : il ne peut pas vérifier cet
  effacement.
- **Garde-fous** (30 décembre 2026, `src/contrats.rs`, conception `docs/conception/specs/2026-12-30-garde-fous.md`) :
  ce qui doit être vrai après chaque action, écrit une fois, vérifié par le simulateur à chaque pas et par la machine
  chez la personne. L'app dit ce que le téléphone fait (`Constat`) ; un écart est coupé (`Couper`), de force après une
  seconde, noté (`Ecarts` : contrat et heure, 50 au plus, sur l'appareil seulement) ; un micro que la personne a coupé
  et qui reste ouvert fait raccrocher. La machine n'ouvre jamais rien.
- Vues : `profil()`, `contacts()` (coffre privé, conversations, QR, code de sécurité), `appel(ik, t)`.

Limites, dites honnêtement :

- L'inscription est refaite à chaque ouverture (comme le site à chaque chargement) : une ouverture hors ligne
  échoue, et les conversations ne s'ouvrent pas sans elle ; seuls les fils gardés se lisent (ci-dessus).
- « Se déconnecter » efface aussi ce qui attendait d'être envoyé : message, suppression pour les deux, adieu d'une
  identité supprimée hors ligne. À l'app de le dire avant.
- Une identité supprimée ou finie prévient ses contacts par un message scellé après avoir relu ses conversations
  (`Conversations::en_retard`), si le serveur répond, 10 s au plus. Hors ligne, il est scellé tout de suite : l'autre,
  revenu entre-temps sur un téléphone vide ou deux changements de clés plus loin (il a écrit pendant deux heures), ne
  peut pas le lire et garde la conversation ouverte. App tuée pendant la relève : l'identité est encore entière, la
  suppression est à redemander (une jetable finie repart seule).
- Le coffre de profil n'est pas relu au premier plan : l'app envoie `Profil(Relire)` quand elle le veut.
- Quand les conversations s'arrêtent (enregistrement écrit par un autre exemplaire de l'app, session
  expirée), un appel en cours n'est pas raccroché par le moteur : ses messages ne partent plus, l'autre nous
  retire 16 s après la coupure du lien direct.
- En arrière-plan pendant un appel, la machine ne garde pas la connexion au serveur ouverte : c'est au système
  (CallKit, service d'appel) et à l'app de décider, pas tranché dans la conception.

Tests : `tests/app.rs`, 11 scénarios sur des téléphones entiers (faux serveur partagé avec `tests/contacts.rs` :
`tests/serveur/mod.rs`, qui relaie maintenant les trames volatiles et donne les identifiants du relais ; faux
micro, faux WebRTC, horloge simulée). Le premier suit deux comptes neufs de l'inscription au blocage :
ouverture dans l'ordre, recherche par jetons, demande gardée avant d'être déposée, acceptation, même code de
sécurité, messages dans les deux sens sans rien de lisible chez le serveur, appel décroché puis raccroché,
appel manqué, blocage pendant un appel, puis plus rien du bloqué (message, appel, demande). Les autres :
reprise d'une ouverture ratée, niveau gardé au coffre, réveil unique, vie de l'app, événements réservés à la
machine, appel du bloqué pendant le blocage, conversation terminée pendant un appel, « Se déconnecter »,
compte jamais écrit, réveil périmé.

### Serveur fermé (`src/maintenance.rs`, D42-267)

L'app donne à `Maintenance` chaque réponse du serveur (`recue`) et chaque connexion des boîtes refusée ou coupée (`coupee`) ;
elle envoie `lire()` quand la machine le demande, et rend la réponse à `etat`, même absente. `Fermee` porte le texte et
l'heure à montrer, `Rouverte` demande l'événement `ReseauRevenu` de la machine de tête : connexions et fichiers repartent
aussitôt. Aucun message n'y passe : chaque machine garde les siens, comme après une coupure. Tests :
`tests/maintenance.rs`, et `maintenance_face_au_serveur` contre le vrai serveur.

## Septième tranche : le contenu des discussions à deux

`src/discussions.rs` (événements, actions, règles : son en-tête les dit toutes) et `src/fil.rs` (un fil et son
rangement). Rien de cela n'existe sur le site, dont la messagerie n'a pas d'écran. `App` la branche : les messages
vont des conversations aux discussions sans passer par l'app, qui ne voit que des lignes et des gestes
(`App::discussions`, `Evenement::Discussions`, `Action::Discussions`).

- **Fil** : dans l'ordre d'arrivée sur ce téléphone, l'heure dite par l'autre ne le change pas ; état d'envoi, lu,
  minuteurs, « pas vu en 7 jours » et « Renvoyer » (24 h, D42-117).
- **Gestes** : répondre, réagir, modifier, supprimer (pour moi, pour les deux), épingler, message protégé, question.
- **Lignes système** (D42-163) : « photo enregistrée » (`Acte::Enregistree`, message `piece_telechargee`, D42-166) et
  « capture faite » (`Evenement::Capture`, message `capture`, D42-169 ; `q` = `filme` : écran filmé, D42-211), chez l'autre seulement, 7 jours. Son
  « Nettoyer pour nous deux » ne les efface pas. Ni non-lues, ni accusées.
- **« Nettoyer pour nous deux » reçu** (30 décembre 2026) : mes messages qu'il n'avait pas vus ont pu lui arriver après
  son geste ; je les retire aussi chez lui (les miens seulement).
- **Coches « Vu » coupées** (D42-168) : `contacts::Evenement::MasquerVu`, rangé au coffre privé (`vu_masque`). La lecture
  part alors en `vu_discret` : le minuteur démarre chez l'autre sans que « Vu » se montre. L'écran lit
  `Discussions::vu_montre`, jamais `Ligne::vu`, ni un compte à rebours sur mon message (il dirait la lecture).
- **Clé de récupération** (D42-176) : refusée dans tout texte envoyé et dans le mot d'une demande (`Refus::CleRecup`).
- **Liste** : `liste` (épinglées, non lues, récentes, D42-126), `premier_non_lu` (D42-128), `chercher`,
  « Nettoyer la discussion ». Le filtre « Non lues » se lit dans `Resume::non_lus` ; « Groupes » attend les groupes.
- **Rangement** : un enregistrement par message et un de tête par discussion, écrits d'un bloc et dans l'ordre. Rien
  n'est envoyé, répondu ni accusé avant d'être rangé.

`conversations::Evenement::Oublier`, ajouté pour cette tranche : un message supprimé ou modifié restait en clair dans
la boîte d'envoi (copies gardées pour un renvoi) jusqu'à la fin de son minuteur, et repartait vers l'autre à son
retour. Ses copies sont retirées, ou remplacées par le nouveau texte.

Correction du moteur seulement : au retour de l'autre par le point, ses messages lui étaient renvoyés dans le désordre
(les envois en attente avant les récents). Le site a le même ordre (`web/src/messagerie/conversations.ts`), pas corrigé.

L'app doit : donner `Quitter` en
sortant d'une discussion, `Evenement::ArrierePlan` quand elle n'est plus à l'écran (efface les messages protégés ouverts,
D42-165 ; pas pour la fenêtre de Face ID) ; effacer du téléphone une pièce que plus aucune ligne ne nomme ; ne pas faire `Ouvrir` avec
un code sur le fil de l'écran (Argon2id, 64 Mio).

Limites :

- un message supprimé « pour moi » avant d'être reçu arrive quand même s'il est déjà déposé au serveur ;
- une modification croisée avec la lecture : l'expéditeur voit le nouveau texte, l'autre garde l'ancien ;
- une modification ou une réaction attend le réseau tant que son message existe (30 décembre 2026 ; une heure avant) ; perdue pour de
  bon (dépôt refusé, conversation perdue), le message redevient comme avant et `Action::GestePerdu` le dit ; les autres gestes de la
  personne aussi (`Autre`), sans être défaits, si les conversations les refusent ; pris puis refusés au dépôt, non. L'ancien texte est gardé
  jusqu'au dépôt, avec le message ;
- la coche verte (`Action::Suspect`) : le coffre privé ne connaît que vérifié ou non, et aucun événement des contacts
  ne la retire ; à faire avec « C'est bien toi ? » (§8) ;
- coches coupées : la fin d'un minuteur, ou « Modifier » devenu impossible, laisse deviner que le message a été lu ;
- « photo enregistrée » et « capture faite » sont dites par l'app de l'autre : une app modifiée peut se taire. Avant
  Android 14, aucune capture n'est signalée ;
- un message rechiffré puis supprimé : son dernier dépôt chiffré est vidé du serveur ; un dépôt d'avant, fait avec les
  anciennes clés et que personne ne peut plus lire, y reste 7 jours au plus ;
- l'autre revient sur un téléphone vide : un « Dès lu », ou un message de plus d'une heure (deux changements de clés),
  qu'il n'avait pas reçu n'a plus de copie à lui renvoyer ; il reste « déposé » ici, puis « pas vu » après 7 jours ;
- pas faits : minuteur par défaut de la discussion (pas de format), vue unique, « Envoyer plus tard », groupes.

Tests : `tests/discussions.rs`, 34 scénarios entre deux téléphones avec leur disque, qui échouent si un envoi part
avant d'être gardé ; `tests/app.rs`, `discussion_de_bout_en_bout`, à travers les vraies conversations et le faux
serveur.

### Photos, vocaux et fichiers

`shhdrop-core::fichier` scelle et ouvre un segment (4 Mio) à la fois, au format des partages ; `src/fichiers.rs` mène un transfert ;
`src/discussions.rs` en tient trois à la fois, les petits d'abord. L'app lit et écrit son disque et fait les requêtes HTTP
(`Action::Fichier`) ; le moteur ne tient jamais le fichier entier.

- **Envoyer** (`Neuf::Fichier`) : l'app garde une copie du fichier avant de le donner, et n'y touche plus. Créé au serveur,
  segments scellés un à un, puis, quand le serveur dit le fichier prêt, le message qui porte la clé. Réseau coupé ou app
  tuée : le serveur dit quels segments il a, le reste seul repart. L'empreinte d'un segment est gardée avant son premier envoi :
  deux contenus ne sont jamais scellés avec la même clé et le même nonce, un fichier changé entre-temps fait échouer l'envoi. « Renvoyer » reprend le même.
  Ni réaction ni épingle sur mon fichier avant que son message parte : elles arriveraient avant lui (`Refus::Interdit`).
- **Recevoir** (`Acte::Telecharger`, `Acte::Arreter`) : rien ne se télécharge sans ce geste. Chaque segment est vérifié avant
  d'être écrit ; le dernier écrit, le serveur est prévenu (`0x0C`) et efface.
  Une pièce n'est « vue » qu'une fois entière sur le téléphone (`Vus` l'ignore avant) : son minuteur ne coupe pas le téléchargement ;
  disparue ou illisible, elle ne l'est jamais : « pas vue » chez son auteur après 7 jours, il peut la renvoyer.
- **Effacer** : avec son message (geste, minuteur, discussion effacée), le fichier de son auteur s'efface aussi du serveur ;
  « Supprimer pour moi » l'y laisse. L'app efface la copie locale quand plus aucune ligne rangée ne la nomme (`Rangement::piece`).

Ce que peut faire :

- **une app modifiée qui envoie** : annoncer un nom, un type ou une taille faux (le moteur de l'autre refuse un manifeste qui n'est
  pas celui du message, et ne lit pas plus que le segment attendu) ; réserver de la place pour rien : le serveur la borne par boîte et
  par auteur et efface un envoi arrêté depuis 1 h ; rien ne la borne encore par compte, d'où les fichiers fermés en production ;
- **une app modifiée qui reçoit** : garder le fichier, ce que personne ne peut empêcher ; dire « fini » sans l'avoir pris. Elle ne
  lit ni n'efface celui d'une autre boîte : le serveur vérifie boîte, lecteur et jeton à chaque demande ;
- **un serveur modifié** : retarder, perdre ou garder le chiffré ; dire prêt ce qui ne l'est pas ou rendre autre chose : trois
  segments faux de suite, et la pièce est dite illisible, rien n'en est écrit. Il voit la taille (au palier), l'heure et l'adresse IP
  de chaque segment, comme pour tout le reste ; le jeton d'un segment ne nomme ni la boîte ni le compte.

Limites :

- environ 500 Mo par fichier (`PALIER_MAX`) ; au-delà, `Refus::TropGros` ;
- photo ou vocal protégé (`Neuf::Protege`) : pas encore envoyé par ce chemin ;
- 7 jours au serveur, documents compris (D42-299) ; 6 h pour un gros fichier : l'autre ne l'a pas téléchargé d'ici là, « disparue » ; à l'auteur de le renvoyer ;
- boîte changée pendant un envoi : le nouvel envoi peut être refusé tant que l'ancien fichier n'a pas expiré ;
- « Se déconnecter » n'efface pas du serveur ce qui y attend : 7 jours au plus.

## Huitième tranche : groupes à administrateurs

`src/conversations/groupes.rs`, dans la même machine que les discussions à deux : même boîte, même état gardé (champ
`groupe`, absent à deux), même boîte d'envoi, même retour par le point. `ik` est alors l'identifiant du groupe, tiré de
`S_conv` (`id_groupe`), que personne ne peut choisir. Les règles du groupe (qui est admis, qui administre, nom, minuteur)
sont dans l'état MLS signé, vérifiées par chaque membre avant de fusionner un Commit (`engine/salon/src/groupe_conv.rs`).

- **Créer** (`CreerGroupe`) : comme une demande, sans dépôt à l'annuaire ; boîte contre un jeton `demande`.
- **Inviter** (`Gerer`, geste `Inviter`) : le compte est ajouté à la liste des admis, puis reçoit `S_conv` et le nom dans
  notre discussion à deux (message `groupe`), qui doit exister, avec un jeton d'accès à la boîte. Tant qu'il n'a pas accepté, il
  n'a aucune clé du groupe. Il ne lira jamais ce qui précède son entrée. Redemandé pour un invité : l'invitation repart.
- **Proposer un contact** (D42-265) : le même `Inviter`, d'un membre qui n'administre pas. Le contact reçoit une ligne
  `Invite::Proposee` ; `Acte::Accepter` répond oui, rien d'autre ne répond non. Le groupe reçoit alors une ligne `Invite::Candidat`,
  que n'importe quel administrateur admet (`Gerer`, geste `Admettre { ik, acces, par }` : `ik` et `acces` de la ligne, `par` son auteur).
  L'invitation part du membre et le contact entre sans rien retoucher. `proposes(ik)` : ce qui attend encore.
- **Accepter** (`EntrerGroupe`, `S_conv` et `acces` du message) : jeton d'accès échangé contre le sien, point lu, Commit d'entrée ;
  `Rentre` quand c'est fait, `Terminee` si
  l'invitation a été retirée (trois lectures du point qui ne nous admettent pas). Refuser : ne rien faire.
- **Écrire, recevoir** : `Ecrire { ik }` ; `Message` porte l'`auteur`, prouvé par MLS. Changement de membres, de rôle, de nom ou de
  minuteur : `Action::Groupe { ik }`, à relire par `fiche(ik)`.
- **Gérer** : `Retirer`, `Nommer`, `Renommer`, `Photo` (7,5 Ko au plus, à redessiner avant de la montrer), `Minuteur`, plusieurs gestes en un seul Commit. Deux Commits au même moment : le
  premier au serveur passe, l'autre est refait. Les gestes sont gardés jusqu'à être faits ; interdits (rôle perdu entre-temps),
  ils sont oubliés.
- **Quitter** (`QuitterGroupe`) : MLS ne permet pas de se retirer soi-même. Le membre dépose `depart`, puis tout s'efface chez
  lui ; l'app du premier administrateur en ligne le retire et change les clés. Dernier administrateur : le plus ancien membre
  présent est nommé d'abord. Seul présent : la boîte est fermée. Compte ou identité supprimés : la même chose, scellée
  d'avance (`src/adieux.rs`) : nomination, liste, puis `depart`.
- **Point** : morceaux « SHP2 » posés à la suite par l'auteur du Commit seulement (ceux de deux auteurs ne se recollent pas) ;
  relus depuis le premier si le point change en route.
- **Droits sur la boîte** (D42-276, `docs/conception/specs/2026-12-31-boites-de-groupe-design.md`) : `S_conv` n'en donne aucun. Chaque
  membre a un jeton connu de lui seul, tiré de sa clé d'appareil ; le groupe et le serveur n'en ont que l'empreinte. L'auteur d'un Commit
  qui invite, retire ou nomme envoie au serveur la liste des empreintes et des rôles, avec l'époque ; refaite après une coupure, et
  avant de quitter le groupe.
- **Renouvellement de clé** : une fois par jour et par membre (une fois par heure à deux).

Ce que peut faire une app modifiée, et qui l'en empêche :

| Geste | Arrêté par |
|---|---|
| Entrer sans être invité, ou après avoir été retiré | Chaque membre : Commit d'un compte non admis refusé |
| Inviter, retirer, renommer, changer la photo, nommer sans être administrateur | Chaque membre : Commit refusé, sans effet |
| Écrire au nom d'un autre | Signature MLS |
| Faire entrer quelqu'un sans son accord | Personne n'a les clés d'un autre ; l'app n'entre que sur `EntrerGroupe` |
| Lire après son retrait | Clés changées par le retrait ; le serveur ne lui remet plus rien |
| Déposer, poser un point, changer la liste ou fermer la boîte après son retrait, ou après avoir refusé | Serveur : il n'est plus sur la liste |
| Changer la liste ou fermer la boîte sans être administrateur | Serveur |
| Lire ou acquitter à la place d'un autre | Serveur : le jeton d'un membre ne se calcule pas |
| Garder une invitation faite par un administrateur retiré | Chaque membre : Commit refusé ; elle part avec lui |
| Débuts de messages, époques inventées | Sans effet : passés, le groupe continue |
| Partir en gardant ce qu'il a reçu | Rien : comme dans toute messagerie |

**Limites :**

- **Faible.** App d'un membre tuée dans la seconde où il transmet l'accord ou l'invitation de son contact : il refait `Inviter`. Proposition
  effacée (7 jours) avant qu'un administrateur réponde : le contact touche l'invitation lui-même.
- **Moyenne.** Point inventé par un membre en place : qui revient par le point croit l'état signé par un membre de cet état. Le point du
  prochain Commit d'un administrateur le remplace (D42-279) ; un ancien membre ne peut plus en poser.
- **Moyenne.** Un administrateur en place peut fermer la boîte, ou bloquer la liste par une époque énorme : il pouvait déjà vider le
  groupe.
- **Moyenne.** Base du serveur perdue : la boîte revient par un administrateur ; un membre retiré qui la recrée avant lui la prend, et le
  groupe est à refaire.
- **Faible.** Entre le Commit d'un retrait et la liste, une requête s'écoule ; app de l'administrateur tuée là, la liste part à son
  retour.
- **Moyenne.** Un départ attend un administrateur en ligne pour changer les clés ; d'ici là, l'app partie a tout effacé, une app
  modifiée lit encore.
- **Faible.** Compte du dernier administrateur supprimé : sa nomination est perdue si un autre Commit passe entre la relecture et le
  dépôt (moins d'une seconde en ligne ; plus si le réseau manque à ce moment). Un administrateur qui n'ouvre plus jamais l'app le
  reste. Dans les deux cas, personne n'administre plus : chacun peut écrire et partir, refaire un groupe règle le reste.
- **Moyenne.** L'auteur d'un Commit coupé avant d'avoir posé le point : qui revient ou entre attend le Commit suivant.
- **Faible.** Nom affiché d'un membre déclaré par lui, à comparer à celui des contacts ; les invités comptent dans les 200 ; un
  seul appareil par compte ; pas d'appel. Les canaux sont à part (`canaux.rs`, `docs/conception/specs/2027-01-01-canaux-design.md`).

Essais : `tests/conversations/groupes.rs`, 33 scénarios à travers le faux serveur (trois appareils, et jusqu'à ce que le point
passe en morceaux), dont l'app tuée avant chacun de ses rangements à la création, à l'entrée, au retrait et au départ ; `tests/vrai_serveur.rs`, le
même groupe face au vrai serveur, où l'app du membre retiré tente chaque demande.

**Lien du groupe** (`src/conversations/liens.rs`, D42-280) : `Evenement::Lien` pose, remplace, prolonge ou coupe le lien, l'ouvre, demande à
entrer et répond. Le lien et ses réponses à faire sont dans l'état gardé du groupe (`lien_du`, `reponses`) ; une demande faite a son propre
enregistrement (`demande_groupe`), effacé à l'entrée ou au refus. Limites et formats : `docs/conception/specs/2027-01-01-membres-et-lien-de-groupe-design.md` §2.
Essais : `tests/conversations/liens.rs` (faux serveur) et `tests/reel/groupe.rs` (vrai serveur, apps modifiées comprises).

**Écrire à un membre hors contacts** (D42-256) : `Evenement::ChercherMembre { groupe, ik }` des contacts, puis `Demander` comme après
une recherche, avec `Resultat::hors` pour ne pas l'ajouter. Chez lui, `Conversations::groupes_communs(&ik)` donne les groupes à nommer sur la demande (et sur une fiche) ;
`Evenement::Repondre` l'accepte sans l'ajouter. `Contact::hors` : aucun appel, dans aucun sens, jusqu'à `Evenement::Ajouter`, qui ne vaut que pour soi.

### Contenu d'un groupe

`src/discussions/groupes.rs` : les fils des discussions à deux, avec l'`auteur` de chaque message (`Recu.auteur`) et les
membres présents (`Evenement::Membres`, dit par la machine de tête à chaque `Action::Groupe` et à l'ouverture).

- **Permis** : texte, réponse, modification tant que personne n'a vu, réactions, suppression, captures dites, sondage, fichiers
  (gardés par le serveur jusqu'au dernier membre servi, 7 jours au plus ; « A enregistré la photo » ne se montre
  qu'à l'auteur de celle-ci). Messages protégés, questions : `Interdit` ici, ignorés s'ils arrivent.
- **Épingle** (D42-152) : 24 h, une par membre. Les autres voient la dernière posée (`epingle_autre`), que seul son auteur retire.
- **Réactions** (D42-206) : une à soi, plus celles que d'autres ont déjà posées ; 20 sortes par message.
- **Effacement** (D42-207) : le minuteur part quand tous les membres présents à l'arrivée du message l'ont vu, 7 jours au plus.
  Un accusé donne le dernier message vu de chaque auteur et vaut pour ce qui précède : un accusé par lecture, pas par
  message. Un membre parti ne compte plus. « Vu » coupé : compté, jamais nommé (`vu_par`).
- **Bloqué dans le même groupe** (D42-151) : ses messages, réactions et votes ne se montrent pas ; ce qu'il a vu compte.
- **Invitation** : `Corps::Invitation` dans la discussion à deux ; l'app donne le `s_conv` et l'`acces` d'une `Invite::Recue` à `EntrerGroupe`.
- **Sondage** (D42-273) : 2 à 6 réponses (60 caractères, question 120), une ou plusieurs, 7 jours au plus. Jamais effacé avant la fin ;
  ensuite, le minuteur part quand tous, l'auteur compris, ont vu le résultat, 7 jours après la fin au plus. Un vote écrit avant
  la fin et livré après compte.
- Pas de preuve du téléphone dans un groupe : elle reste entre deux contacts.

| Geste d'une app modifiée | Arrêté par |
|---|---|
| Modifier ou supprimer le message d'un autre | Chaque app : l'auteur, prouvé par MLS, doit être celui de la ligne |
| Reprendre le numéro d'un message pour le remplacer | Chaque app : numéro déjà connu, ignoré |
| Voter deux fois, ou pour une réponse absente | Chaque app : une voix par membre, choix vérifiés |
| Faire garder un message plus longtemps | Chaque app : 7 jours au plus, fin de sondage bornée |
| Voir les résultats cachés avant la fin | Rien : les votes arrivent chiffrés à chaque membre, seule l'app les cache |
| Antidater son vote | Rien : l'heure est la sienne ; le serveur ne voit pas les votes |
| Télécharger le fichier d'un groupe dont on n'est pas membre | Serveur : seuls les membres au moment où il est prêt |
| Dire « vu » sans avoir lu, ou ne jamais le dire | Rien ; au pire, 7 jours |

Essais : `tests/fil_groupe.rs` (17, trois téléphones) et `tests/app.rs` (deux téléphones entiers, de l'invitation au départ ;
bloqué dans le même groupe).

## Ce qui reste, dans l'ordre proposé

1. **Boîte d'envoi et conversations** (`web/src/messagerie/conversations.ts`, 958 lignes ; 72 tests dans
   `conversations.test.ts`) : faite, parts 1 à 4 (voir « Troisième tranche »).
2. **Contacts** (`web/src/contacts/contacts.ts`, 704 lignes ; 27 tests dans `contacts.test.ts`) : faits, parts
   1 à 4b (voir « Quatrième tranche »).
3. **Coffres** (`web/src/account/vaults.ts`, 453 lignes) : faits, parts 1 à 4 (« Cinquième tranche »).
   Restent le changement de pseudo et les listes hors messagerie du coffre privé.
4. **Appels** (`web/src/messagerie/appels.ts`, 121 lignes, et `web/src/salon/appel.ts`) : à deux, faits
   (« Sixième tranche, part 1 ») ; le média reste à l'app. Reste l'appel à plusieurs.

5. **Blocage, suite** : débloquer et quitter sont faits (« Cinquième tranche, part 3 ») ; reste le blocage
   de toutes les identités (D42-156).

6. **Machine de tête** : faite (« Sixième tranche, part 2 »). Le pont vers Flutter (D42-20) est `engine/pont`, pour les discussions à deux.

Chaque tranche suit la même forme : un module, ses événements et ses actions, les scénarios du test TypeScript
repris sous le même nom, un fichier de vecteurs « événements → actions » (fait pour le transport seulement).

## Commandes

```sh
cd engine
cargo test -p shhdrop-messagerie --locked
SHH_GEN_CLIENT_TRANSPORT=1 cargo test -p shhdrop-messagerie --test transport   # réécrit les vecteurs
SHH_GEN_ETAT_MESSAGERIE=1 cargo test -p shhdrop-messagerie --test etat         # réécrit etat-messagerie-v1.json
cargo test -p shhdrop-messagerie --test conversations                            # deux appareils, faux serveur
cargo test -p shhdrop-messagerie --test annuaire                                 # requêtes de l'annuaire
cargo test -p shhdrop-messagerie --test contacts                                 # inscription, jetons, recherche, demandes, coffre
cargo test -p shhdrop-messagerie --test coffre_ecriture                          # lecture et écriture d'un coffre
cargo test -p shhdrop-messagerie --test compte                                   # requêtes du compte, vie de la session
cargo test -p shhdrop-messagerie --test inscription                              # compte créé dans l'app
cargo test -p shhdrop-messagerie --test profil                                   # coffre de profil
cargo test -p shhdrop-messagerie --test appels                                   # appels à deux
cargo test -p shhdrop-messagerie --test discussions                              # contenu des discussions
cargo test -p shhdrop-messagerie --test fil_groupe                               # contenu d'un groupe
cargo test -p shhdrop-messagerie --test app                                      # machine de tête, téléphones entiers
cargo test --release -p shhdrop-messagerie --test menage -- --nocapture             # ménage app fermée : mémoire, temps ; aucune horloge
cargo test -p shhdrop-messagerie --test croises                                  # fonctions croisées, pannes à chaque pas
cargo test --release -p shhdrop-messagerie --test croises compte_supprime         # suppression du compte (TOUT=1 : toutes les pannes)
BANC=250 cargo test --release -p shhdrop-messagerie --test croises banc -- --nocapture  # appels et coupures
GRAINES=0..300 MODE=0 REDUIRE=1 cargo test --release -p shhdrop-messagerie --test croises hasard -- --nocapture  # long ; MODE 0 à 7
GRAINES=0..150 cargo test --release -p shhdrop-messagerie --test croises contact_malveillant   # contact à l'app modifiée
make -C .. test-moteur-serveur                                                    # vrai serveur Go, ≈ 30 s (demande Go et python3)
```

`tests/vrai_serveur.rs` : des téléphones (`App` entière) face aux vrais binaires du serveur (HTTP, WebSocket) et du relais des
appels (UDP), sur des données jetables. Trois essais :

- `moteur_et_serveur` : inscription, jetons, annuaire, demande, messages, réaction, modification, suppression pour les deux,
  fichier (app tuée au milieu de l'envoi, puis de la réception) et ses refus, deuxième identité, deux appels par le relais (média faux ; adresse masquée si un seul la refuse), coupures,
  app tuée, serveur tué deux fois en pleine rafale, déconnexion et retour, identité supprimée, base des boîtes perdue,
  minuteur, blocage, compte supprimé. Puis « le
  serveur ne voit rien » : disque, bases, requêtes, trames, sorties et mémoire sans texte, nom, clé, son ni adresse ; ni ligne,
  requête, connexion ni suite de 16 octets commune à deux identités ; colonnes, dates et tailles exactes ; un coffre laissé en
  clair exprès est trouvé.
- `demandes_suggestions_qr_et_suite` : suggestions, code de sécurité, refus puis seconde demande, blocage (app modifiée
  comprise), introuvable et son QR, KeyPackage d'une suite plus faible refusé, routes sans session.
- `nouveau_telephone_demande_du_site_et_passkey_recreee` : code faux puis bon, ancien téléphone qui reçoit `effacer`, demande du site
  refusée puis acceptée, compte entré par la clé et sans passkey ; inscription reprise (pseudo pris, requête puis réponse perdue).

Limites : la passkey et la puce sont simulées (`tests/reel/`) ; pas de TLS ni de Caddy ; pas de vraie pile WebRTC ; ni Apple ni Google.

## « C'est bien toi ? »

`src/preuve.rs` (DEC D42-197) : la personne telle que je l'ai reconnue (compte, clé de son téléphone, clé de son visage, P-256
dans la puce), une demande à usage unique, et le jugement de la réponse : confirmée, autre téléphone, visage changé, sans
preuve. `src/discussions.rs` porte la demande et la réponse (`DemanderPreuve`, `Prouver`) : une ligne du fil avec ses coches, une sans
réponse à la fois, remplaçable après 5 min tant qu'elle n'est pas vue (30 décembre 2026 : effacée chez l'autre, elle bloquait 7 jours) ; un refus n'envoie rien ; vue, 30 s pour répondre, deux demandes de suite sans réponse font tomber la coche ; autre téléphone ou visage changé : la coche tombe. Les clés
reconnues vivent avec le contact dans le coffre privé (`Contact::bouclier`), posées par `Reconnaitre` ; la machine y écrit elle-même la perte
(`App::bouclier` la montre tout de suite). Le téléphone se prouve seul
(DEC D42-199) : `conversations` dit `Revenu` ou `Rentre`, `discussions` demande `Signer` à la puce et envoie la signature avant le prochain message ; sans réponse en 10 s, le message part et la signature suit.
Les délais de 60 s donnés à l'autre ne courent que boîtes à jour (`Evenement::Boite`, donné par la machine) et repartent quand elles le redeviennent.
La signature porte la clé publique du téléphone (`Discussions::telephone`) : c'est elle qu'une personne reconnaît.
**Une clé par identité** : `Discussions(Signer)` demande celle du téléphone (`puce`), `DiscussionsDe { id, Signer }` celle de l'identité `id`, à créer
dans la puce au premier besoin sous un nom tiré de `id`, et à effacer avec elle (`contacts::Action::Depart`) ou par « Se déconnecter ». La réponse revient par
`DiscussionsDe { id, .. }`. Même clé pour deux identités : `App` laisse partir le message sans preuve, et refuse `Prouver` (`Interdit`).
Reste côté apps : la clé du visage, donc « C'est bien toi ? » et sa réponse. Tests : `tests/preuve.rs` (12 cas), `tests/discussions.rs`.
