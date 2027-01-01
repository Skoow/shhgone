# shhdrop-messagerie : la logique de l'app

Tout ce que l'app iOS ou Android décide, sans ses écrans, son réseau ni son disque : annuaire, demandes, discussions,
groupes, canaux, appels, coffres, sessions. La cryptographie et les formats sont dans `engine/core` et `engine/salon` ;
la liaison avec Flutter est `engine/pont`. Le site ne s'en sert pas.

Conception : [messagerie](../../docs/conception/specs/2026-12-14-messagerie-design.md),
[décisions](../../docs/conception/specs/2026-12-24-messagerie-decisions-design.md) (elles priment). Ce fichier dit ce que l'app
doit faire, ce qu'une app modifiée peut faire, et les limites. Le détail de chaque module est dans son en-tête.

- [Des événements entrent, des actions sortent](#des-événements-entrent-des-actions-sortent)
- [Les modules](#les-modules)
- [Machine de tête](#machine-de-tête)
- [Transport](#transport) et [laissez-passer](#laissez-passer-des-boîtes)
- [Coffres](#coffres)
- [Annuaire et contacts](#annuaire-et-contacts)
- [Conversations](#conversations), [blocage](#blocage) et [base du serveur perdue](#base-du-serveur-perdue)
- [Identités ajoutées](#identités-ajoutées)
- [Inscription](#inscription), [deux sessions](#deux-sessions) et [compte supprimé](#compte-supprimé)
- [Discussions](#discussions), [fichiers](#photos-vocaux-et-fichiers) et [preuve de la personne](#preuve-de-la-personne)
- [Groupes](#groupes)
- [Appels à deux](#appels-à-deux)
- [Tests](#tests)

## Des événements entrent, des actions sortent

Chaque machine est pure : ni réseau, ni horloge, ni disque. L'app l'appelle avec `traiter(contexte, événement)`, et fait les
actions rendues, dans l'ordre. Le contexte porte l'horloge monotone en millisecondes et un tirage neuf du système. Les clés et les
identifiants sont tirés par le moteur.

- **Gardé avant envoyé.** Ce qui part est d'abord rangé : l'app répond « rangé », et l'envoi sort ensuite.
- **Une étape à la fois par boîte.** Tant que l'app n'a pas répondu, rien d'autre n'arrive pour cette boîte ; les autres avancent.
- **Réponse périmée, ignorée.** Connexions, requêtes et rangements sont numérotés.
- **Réveil sans danger.** Une heure donnée trop tôt ne fait rien, une heure en retard fait tout ce qui est dû.
- **Secrets.** Ils sont dans des tampons effacés quand ils sont lâchés, et les types qui les portent n'ont pas de `Debug`.
  L'app ne journalise jamais un événement ni une action.

L'app appelle `App` (`src/app.rs`), qui tient les autres machines. Hors d'elle : `compte`, `inscription`, `session`, `suppression`,
`hors_ligne` et `maintenance`.

## Les modules

| Fichier (`src/`) | Rôle |
|---|---|
| `app.rs`, `contrats.rs` | machine de tête ; garde-fous vérifiés chez la personne |
| `transport.rs`, `protocole.rs`, `relais.rs`, `passes.rs` | connexion des boîtes, octets échangés, identifiants du relais d'appel, laissez-passer |
| `conversations.rs`, `garde.rs`, `adieux.rs` | conversations MLS, état gardé, derniers messages |
| `conversations/groupes.rs`, `conversations/liens.rs`, `canaux.rs` | groupes, liens de groupe, canaux |
| `annuaire.rs`, `contacts.rs`, `contacts/`, `regles.rs` | requêtes de l'annuaire, contacts, demandes, identités |
| `coffres.rs`, `coffres/`, `profil.rs` | coffre privé et coffre de profil |
| `discussions.rs`, `discussions/groupes.rs`, `fil.rs`, `preuve.rs` | contenu des fils, minuteurs, « C'est bien toi ? » |
| `fichiers.rs`, `espace.rs` | photos, vocaux, fichiers ; jetons d'espace en ligne |
| `appels.rs` | signalisation des appels à deux |
| `compte.rs`, `inscription.rs`, `session.rs`, `suppression.rs` | compte : entrer, créer, obéir au serveur, supprimer |
| `hors_ligne.rs`, `maintenance.rs` | heure et effacement sans réseau ; serveur fermé |

## Machine de tête

`Ouvrir` lit le coffre de profil, ouvre les contacts et le coffre privé, refait l'inscription à l'annuaire, puis ouvre conversations,
appels et discussions. Une étape ratée arrête l'ouverture ; `Ouvrir` de nouveau reprend. Les messages et les signaux d'appel vont
d'une machine à l'autre sans passer par l'app : ce qu'elle enverrait à leur place est ignoré.

- **Heure** (D42-218) : seule celle du serveur compte, `App::heure` la rend à l'écran. Une avance de plus de 5 min attend d'être
  confirmée par une autre réponse.
- **Sans réseau** : même démarrage du téléphone, les fils gardés se lisent dès `Ouvrir` et ce qui est écrit attend. Téléphone
  redémarré : rien ne se montre (`SansHeure`), mais l'effacement continue (`hors_ligne`).
- **Ménage app fermée** : `hors_ligne::reprendre`, `fil` et `copies`, par une alarme, une tâche de fond ou une extension de
  notification. Pour cela l'app range la `fin` de chaque enregistrement, hors du contenu.
- **Garde-fous** ([conception](../../docs/conception/specs/2026-12-30-garde-fous.md)) : l'app dit ce que le téléphone fait
  (`Constat`) ; un écart est coupé (`Couper`), puis noté sur l'appareil (`Ecarts`), jamais envoyé.
- **Serveur fermé** (D42-267) : l'app donne à `Maintenance` chaque réponse (`recue`) et chaque connexion refusée ou coupée
  (`coupee`), et envoie `lire()` quand elle le demande. `Rouverte` vaut `ReseauRevenu` pour `App`.

**« Se déconnecter »** (`Fermer`) : la machine raccroche, ferme les connexions et ne garde plus rien. L'app efface alors elle-même
l'enregistrement de l'appareil, les conversations, les discussions et leurs fichiers, la réserve de jetons, `Ecarts`, `HorsLigne`, `Ancre`,
les coffres gardés avec leur numéro, le réglage du verrou, l'historique des appels, `Veille` et la session. La clé d'appareil reste
dans la puce. Le moteur ne peut pas vérifier cet effacement.

Limites :

- une ouverture sans réseau échoue, puisque l'inscription est refaite à chaque fois ; seuls les fils gardés se lisent ;
- « Se déconnecter » efface aussi ce qui attendait de partir (message, suppression pour les deux) : l'app le dit avant ;
- conversations arrêtées (session expirée, autre exemplaire de l'app) : l'appel en cours n'est pas raccroché, l'autre nous retire
  16 s après la coupure du lien direct.

## Transport

Une connexion WebSocket par identité, sans session, vers `/api/boxes/ws`. Rythme, reprises et plafonds : en-tête de `transport.rs`.
L'app doit, sans que le moteur puisse le vérifier :

- ouvrir la connexion en binaire, sans paramètre, sous-protocole ni `Origin` ;
- répondre aux pings (le serveur ferme après 45 s de silence), et donner `Fermee` si rien n'arrive pendant 45 s, pings compris ;
- donner à `Fermee` le code reçu.

Une boîte fermée par l'autre (`0x88`, ou refus 9) est lâchée pour de bon et signalée une fois (`BoiteFermee`). Une boîte purgée par le
serveur répond « boîte inconnue » : la conversation est alors terminée, sans mention de blocage.

Limite : au-delà de 1 024 boîtes vivantes, les suivantes sont signalées `TropDeBoites`.

### Laissez-passer des boîtes

[Conception](../../docs/conception/specs/2026-12-31-laissez-passer-design.md) (D42-228, D42-247). Chaque connexion commence par un jeton
anonyme, d'une heure au plus et propre à l'identité. Le moteur le demande, le présente et le renouvelle ; l'app n'a rien à décider.
`Connecter` ne sort qu'une fois le jeton là.

- Le moteur compare la clé annoncée à celle de la session avant de présenter quoi que ce soit. Différente : connexion fermée,
  `Signaler(CleDifferente)`.
- Les jetons sont gardés avec la réserve (`Action::Jetons`) : une app réveillée par une notification se connecte sans rien demander.
- Une app modifiée peut donner ses jetons, ou garder sa connexion, jusqu'à la fin de l'heure. Session fermée : le serveur ne
  lui en signe plus.

## Coffres

Le coffre privé (contacts, conversations, identités, listes) et le coffre de profil (pseudo, photo, réglages) sont chiffrés sur
l'appareil et gardés par le serveur. Le moteur fait le contenu et la fusion ; l'app chiffre et déchiffre, dans l'ordre écrit en
tête de `coffres.rs`.

- **Lire** : l'app lit le coffre et le déchiffre avec le numéro annoncé. **Sceller** : elle l'écrit si le serveur en est encore à
  `si_version`. **Retenir** : elle garde d'un bloc ce numéro et le coffre scellé.
- Chaque écriture est une modification rejouée sur le coffre du serveur après un conflit, trois envois au plus : deux appareils
  gardent tous les deux leurs changements.
- Un numéro plus petit que le plus grand vu n'est jamais lu ; le contenu d'ici est remis au-dessus. Sans copie gardée : `Recule`.
- Les champs inconnus de la racine, d'un contact ou d'une catégorie sont gardés tels quels.

Limites :

- hors ligne, une inscription, une décision et une acceptation échouent (`Echec(HorsLigne)`) et sont à refaire ; la mention
  « bloqué » et le coffre d'un blocage sont rejoués au retour du réseau ;
- rien ne dit à l'appareil que le coffre a changé ailleurs : il le voit au premier plan, à une relève, à une demande ou à sa
  prochaine écriture ;
- un champ inconnu d'une entrée de `conversations` ou de `bloques_infos` fait refuser le coffre ;
- un serveur malveillant peut faire réécrire le même contenu à chaque relecture, sans rien en apprendre.

## Annuaire et contacts

Le moteur décrit chaque requête (`Requete`) ; l'app l'envoie telle quelle, un seul essai, sans redirection ni cache, et rend le
statut, la date et le corps. Seules l'entrée, les KeyPackages, les jetons et les laissez-passer partent avec la session.

- **Inscrire** : ordre des étapes en tête de `contacts.rs` ; refaite après un échec, elle reprend sur ce qui est gardé.
- **Jetons anonymes** : une réserve (2 de recherche, 6 de demande, 1 d'identité, 3 de signalement), remplie d'avance. Un jeton est
  retiré de la réserve gardée avant d'être présenté. Une demande en dépense jusqu'à trois.
- **Chercher** : par pseudo, par QR (`AfficherQr`, valable deux minutes, à redemander chaque minute) ou par lien (`CreerLien`, 24 h,
  une personne). Ouvrir un lien l'use : l'app ne le fait qu'après un geste.
- **Demander** : la demande est gardée avant d'être déposée. Sans confirmation de l'annuaire, elle se montre `PasEnvoyee` et se
  refait ; sans réponse pendant 29 jours, elle est abandonnée.
- **Demandes reçues** : relevées par lots, jugées par `regles.rs`, tranchées une à la fois. Aucune ne s'accepte sans un geste
  (D42-252).
- **Photo du profil** (D42-253) : l'app donne une vignette (128 points, JPEG ou WebP, 7 500 octets au plus) et redessine celles
  qu'elle reçoit avant de les montrer. Le moteur ne décode rien.
- **Signaler** : avant de bloquer, de refuser ou de quitter ; règles dans la
  [conception des blocages](../../docs/conception/specs/2026-12-31-blocages-design.md) §1 ter.
- **Catégories** (D42-268) : huit au plus ; chaque geste ne dit que ce qu'il change.

Limites :

- personne n'apprend un refus, mais qui a demandé sans réponse, puis reçoit une demande de la même personne, peut le deviner ;
- le serveur voit trois trames partir à l'acceptation ou au changement de photo : il peut deviner qu'une image passe, pas laquelle ;
- une vignette que l'autre ne lit pas pendant 30 jours est perdue jusqu'au changement suivant ;
- une demande tranchée sur un autre appareil reste montrée ici jusqu'à l'ouverture suivante ;
- `bloques_infos` garde le nom et le nom de compte du jour du blocage.

## Conversations

`src/conversations.rs` tient le transport, l'état MLS et la boîte d'envoi. L'app chiffre et range (`Ranger`) seulement si la
version gardée est encore celle annoncée, sinon elle répond `Conflit` : un autre exemplaire de l'app écrit, celui-ci s'arrête.

- **Point de reprise** : posé au serveur après chaque changement de clés. Une conversation dont l'état est illisible, ou qui a manqué un
  changement de clés, revient par ce point avec le `S_conv` du coffre. Après 7 jours d'échecs, elle est gardée `perdue`.
- **Au retour de l'autre**, nos messages des deux dernières époques sont rechiffrés et renvoyés.
- **Clés changées** une heure après le changement précédent si des messages sont passés ; une fois par jour dans un groupe.
- **Deux demandes acceptées à la fois** (D42-252) : la conversation de la plus petite boîte reste, la même des deux côtés.

Limites :

- deux demandes acceptées à la fois : les messages de ces quelques secondes peuvent s'afficher dans un autre ordre chez l'autre, et
  une modification s'y perdre. Téléphone vidé à ce moment : chacun peut rester sur une conversation différente ; bloquer,
  débloquer et redemander répare ;
- un message remis au serveur, puis illisible pour l'autre depuis plus de deux changements de clés, est perdu sans que l'expéditeur
  le sache ;
- « Conversation terminée » n'est dite qu'une fois et n'est gardée nulle part : une app fermée à ce moment ne l'affiche pas.

### Blocage

Dans l'ordre : la liste `blocages` de l'appareil, le coffre (contact et `S_conv` retirés), l'enregistrement effacé, la boîte
fermée au serveur. Le geste est fini dès que les trois premiers le sont, même hors ligne ; la fermeture est redemandée jusqu'à sa
réponse. Un appel en cours avec ce contact s'arrête avant tout le reste (D42-143).

- L'autre lit « Tu as été bloqué » à sa reconnexion, seulement sur l'annonce de fermeture. `Quitter` retire cette mention et le
  contact.
- `Debloquer` ne rend ni le contact ni les messages.
- Une demande vers un compte bloqué, ou qui nous a bloqués, est refusée au nom de toutes les identités (D42-177).
- Personne bloquée absente jusqu'à la purge de la boîte (430 jours au moins) : elle lit « Conversation terminée ».

### Base du serveur perdue

`messagerie.db` n'est jamais sauvegardée. Chaque connexion annonce l'identifiant de la base ; différent de celui gardé, « boîte
inconnue » ne termine plus rien : la boîte est recréée avec les mêmes jetons, le point et les messages récents sont redéposés.

Limites :

- un message pas encore reçu et plus vieux que deux changements de clés est perdu, comme un blocage ou une identité supprimée que
  l'autre n'a pas encore appris ;
- chaque boîte recréée coûte un jeton de demande : avec beaucoup de contacts, la reprise s'étale ;
- clés changées des deux côtés juste avant la perte : muets une heure environ ;
- téléphone sans état gardé à ce moment : « Conversation terminée », à redemander ;
- un serveur menteur n'y gagne que des relectures, des dépôts en double et des jetons dépensés.

## Identités ajoutées

[Conception](../../docs/conception/specs/2026-12-25-identites-design.md). Chacune a son annuaire, ses conversations et ses discussions ; le
coffre et la réserve de jetons sont communs. Leurs événements et leurs actions sont enveloppés dans `De { id, … }` ou
`DiscussionsDe { id, … }`. Leurs requêtes partent sans session, par un client HTTP et une connexion propres à l'identité.

**Départ** (`SupprimerIdentite`, ou jetable arrivée à sa fin) : à `Depart { octets }`, l'app efface d'un bloc tout ce qu'elle garde de
l'identité et range la note à la place (`None` : la note part aussi). Le coffre, le serveur et les contacts suivent, chaque pas refait
jusqu'à sa réponse ; l'app redonne les notes à l'ouverture (`Ouverture::departs`).

Limite : départ sans réseau, l'adieu est scellé tout de suite ; un contact dont les clés ont changé deux fois depuis ne peut pas le
lire et garde la conversation ouverte.

## Inscription

`src/inscription.rs` ; [conception](../../docs/conception/specs/2026-11-22-compte-passkey-design.md) §3.1, §5.2. La clé du compte et la clé de
récupération sont tirées dans le moteur et ne partent jamais, ni la sortie PRF.

1. `compte::inscrire` (preuve anti-robot), puis `Inscription::ouvrir`. `pseudo` à chaque essai : la requête dit s'il est libre et le
   réserve. `options` au système, sa réponse entière à `passkey`. `Prf::Demander` : un geste de plus, puis `geste`.
2. Montrer `cle()`, puis `verifier` : le groupe n° `groupe()`, ou la clé entière. Avant, `fin` refuse (`TropTot`).
3. `fin`, avec la signature de `etape()` par la puce, puis `lire_fin` :

   | `Fin` | L'app |
   |---|---|
   | `Cree` | garde la session, tire et scelle la clé du contenu, range la clé du compte dessous |
   | `Perdue` | renvoie `fin`, en espaçant : la même étape ne crée qu'un compte |
   | `Connecter` | entre par la passkey (`connecter`), puis `rejointe` ; 403 `identifiants` : le compte n'existe pas, recommencer |
   | `Refusee` | `pseudo_pris` : un autre pseudo, même passkey, même clé ; `busy`, `frozen` ou une limite : plus tard ; sinon recommencer |

4. Recommencer laisse une passkey sans compte : demander au système de l'oublier. App tuée avant la fin : rien n'est gardé. Tuée après,
   avant la réponse : se connecter par la passkey ou par la clé notée.

Une app modifiée peut sauter la vérification de la clé ou tirer de mauvaises clés, à ses seuls dépens ; le serveur vérifie la preuve
anti-robot, la passkey, la signature, le pseudo et les limites. Un serveur menteur peut refuser ou mentir sur la création ; il
n'apprend aucune clé.

Limite : le gestionnaire de passkeys garde le pseudo de la création, même s'il change ensuite.

## Deux sessions

`src/compte.rs` (requêtes), `src/session.rs` (ordres) ; D42-225, D42-234. Le serveur décide, l'app obéit.

1. **Requêtes** : envoyées telles quelles, sans `Origin` ni `Sec-Fetch-Site`. L'app donne au système les options de `Ceremonie`, et au
   moteur la réponse JSON entière : la sortie PRF en est retirée ici. La puce signe `a_signer(etape)`, ou
   `a_signer(defi_recup(altcha))` pour la clé de récupération (`Appareil::signe`).
2. **Entrer** : `connecter` ou `recuperer`, puis `lire_entree`. `Entree::Code` : un autre téléphone est déjà entré ; la personne tape les
   8 chiffres donnés par l'ancien ou par le site (`entrer_par_code`) ; 403 `code` : à retaper, 404 : tout refaire. Sur l'ancien :
   `geste`, puis `code_telephone`. Un ancien jeton est gardé : faire d'abord le point 4 avec lui.
3. **Entré par la clé** (`Ouvre::Cle`) : `creer_passkey` tout de suite, puis `Changement::CleVerifiee`. App tuée avant :
   `Etat::passkey` est faux, la proposer encore. `lire_geste` rend `None` (403 `sans_passkey`) : créer une passkey, puis
   refaire le geste.
4. **État** : à l'ouverture, au premier plan et à chaque réveil, même en arrière-plan, envoyer `compte::etat` et donner la réponse (`None` :
   pas de réseau) à `Veille::etat`, puis garder `Veille::en_octets`, chiffré. Toute autre réponse à une requête de session passe
   par `session::refusee`.

   | `Ordre` | L'app |
   |---|---|
   | `Verrouiller` | se verrouille aussitôt, puis montre `Veille::demande` |
   | `Reconnecter` | propose de se connecter ; n'efface rien ; garde le jeton refusé jusqu'à la session suivante et refait le point 4 avec lui |
   | `Fermer` | point 7 |
   | `Effacer` | point 6 |
   | `Supprimer` | [compte supprimé](#compte-supprimé) |

   Relancée avec une demande sans réponse : verrouillée d'abord. Un bannissement, une panne ou une réponse illisible ne changent rien.
5. **Répondre** : `geste`, puis `compte::repondre` avec la demande affichée, pas la dernière lue ; puis le point 4. Refusée et
   `Etat::cle_a_changer` : proposer une nouvelle clé (`renouveler_cle`).
6. **Effacer** : `app::Evenement::Fermer`, puis tout ce que [« Se déconnecter »](#machine-de-tête) efface, identités ajoutées d'abord.
   Ni `SupprimerIdentite` ni `supprimer_identite` : elles vivent dans le compte. Ensuite seulement `compte::deconnecter`, puis oublier le
   jeton. App tuée au milieu : le jeton est encore là, le serveur redit l'ordre.
7. **Sans réseau** : `Veille::fin` est l'heure du serveur où un téléphone à déconnecter s'efface seul. Prévoir un réveil, et donner à
   `Veille::etat(None, heure)` celle de `App::heure` ou de `hors_ligne::reprendre`.
   **24 h sans joindre le serveur** (D42-251) : `Ordre::Fermer`. Ce qui est rangé l'est sous une clé du contenu (`cles::tirer`), gardée au
   trousseau de cet appareil et scellée par la clé du compte (`cles::sceller_contenu`). La clé du compte se range sous la clé du
   contenu, jamais au trousseau : sinon fermer ne fermerait rien. Fermer : `Evenement::Fermer`, oublier la clé du trousseau, vider la
   mémoire ; restent lisibles le jeton de session, l'ancre et `Veille`. Réseau revenu, point 4, puis `geste` avec la passkey :
   `compte::rouvrir` rend la clé du compte, `cles::ouvrir_contenu` celle du contenu. Passkey sans PRF : `enveloppe_cle` et la clé de
   récupération (`cles::compte_par_recup`).
8. **Rappel des six mois**, dans l'app seule : `Profil::cle_a_verifier(heure)`. La clé retapée ouvre `enveloppe_cle` sur l'appareil ; puis
   `Changement::CleVerifiee(mois_de(heure))`.

Le téléphone (`Ouverture::telephone`) est écrit au coffre de profil par `App` seule, quand une valeur change, sinon toutes les 15 min
au plus.

Ce que peut faire :

- **une app modifiée** : ignorer le verrou, l'effacement ou les 24 h, garder ce qu'elle a déjà, déclarer un faux modèle, taire le rappel. Le
  serveur l'empêche d'entrer sans code, de répondre sans geste récent ou à une autre demande, et de garder une session remplacée ;
  elle lit encore ses boîtes jusqu'à la fin de son laissez-passer, une heure au plus ;
- **un serveur menteur** : faire effacer le téléphone, taire ou inventer une demande, laisser entrer un téléphone sans code. Il
  n'obtient ni clé ni contenu, et un téléphone entré sans passkey ni clé n'ouvre pas les coffres.

Limites :

- un téléphone sans réseau avant la demande ne la voit pas ; éteint, il ne s'efface qu'en se rallumant, et iOS ne garantit pas l'heure
  d'un réveil ;
- téléphone redémarré : l'heure n'est connue qu'au moins, l'effacement vient plus tard, jamais trop tôt ;
- compte fermé : ni message ni appel reçu avant la passkey ; serveur injoignable plus de 24 h : tous les comptes se ferment ;
- passkey sans PRF : la clé de récupération est à retaper après chaque fermeture.

## Compte supprimé

`src/suppression.rs` (D42-236) : ce que la personne a écrit s'efface chez ses contacts, lu ou non, puis tout s'efface ici.

1. Suppression faite dans l'app : identités ajoutées d'abord (`annuaire::supprimer_identite`), puis `POST account/delete`, puis le point 2.
   Faite ailleurs : `suppression::annoncee(statut, corps)` mène au point 2. Elle n'est vraie que pour 401 `supprime` : un téléphone
   remplacé ou un bannissement n'efface rien chez les autres.
2. `app::Evenement::Fermer`, sans effacer le disque ; puis `Suppression::nouvelle` avec l'enregistrement de l'appareil, les conversations et la
   note de départ de chaque identité gardée.
3. `Requete` : l'envoyer avec le jeton de session. `Conversations { soi, action }` : comme d'habitude, une connexion par identité.
   `Note { octets }` : la garder, chiffrée, à la place de tout ce que l'appareil garde, d'un bloc, sauf le jeton ; puis `NoteRangee`.
4. `Note { octets: None }` : c'est fini. Effacer la note, `signout` avec ce jeton, oublier le jeton.
5. App relancée avec une note : `Suppression::reprendre`. Sans note, le serveur redit `supprime` et tout recommence.

Chez le contact, le message `adieu` retire les lignes de la personne, ses réactions, son épingle et sa réponse à une question ; les
siennes restent jusqu'à leur heure.

Limites :

- un serveur qui répond `supprime` à tort fait effacer les messages de la personne chez ses contacts ; il ne peut ni forger l'ordre pour
  un contact, ni faire effacer ce que les contacts ont écrit ;
- le serveur voit les connexions de toutes les identités s'ouvrir ensemble, comme à chaque ouverture de l'app ;
- conversation perdue ou en retour par le point, demande pas acceptée, base du serveur perdue au même moment, app désinstallée : les
  messages partent à leur heure ;
- un contact à l'app modifiée garde ce qu'il veut.

## Discussions

`src/discussions.rs` : ses règles, et ce que l'autre a le droit de faire, sont dans son en-tête. Un enregistrement par message et un de
tête par discussion, écrits d'un bloc ; rien n'est envoyé ni accusé avant d'être rangé.

L'app doit :

- donner `Quitter` en sortant d'une discussion, et `ArrierePlan` quand elle n'est plus à l'écran : les messages protégés ouverts
  s'effacent (D42-165) ; pas pour la fenêtre du visage ou de l'empreinte ;
- lire `Discussions::vu_montre`, jamais `Ligne::vu`, ni montrer un compte à rebours sur son propre message si les coches « Vu » sont
  coupées (D42-168) ;
- effacer du téléphone une pièce que plus aucune ligne rangée ne nomme ;
- ne pas ouvrir un message à code sur le fil de l'écran (Argon2id, 64 Mio).

Une clé de récupération est refusée dans tout texte envoyé et dans le mot d'une demande (D42-176).

Limites :

- supprimé « pour moi » avant d'être reçu, un message déjà déposé arrive quand même ;
- modification croisée avec la lecture : l'expéditeur voit le nouveau texte, l'autre garde l'ancien ;
- coches « Vu » coupées : la fin d'un minuteur, ou « Modifier » devenu impossible, laisse deviner la lecture ;
- « photo enregistrée » et « capture faite » sont dites par l'app de l'autre : une app modifiée peut se taire, et Android ne signale
  les captures qu'à partir de la version 14 ;
- message rechiffré puis supprimé : un dépôt fait avec les anciennes clés, que personne ne peut plus lire, reste 7 jours au plus au
  serveur ;
- l'autre revient sur un téléphone vide : un message de plus d'une heure (deux changements de clés) qu'il n'avait pas reçu n'a plus
  de copie à lui renvoyer ; il passe « pas vu » après 7 jours.

### Photos, vocaux et fichiers

`src/fichiers.rs` ; gros fichiers et espace : [conception](../../docs/conception/specs/2027-01-01-gros-fichiers-et-espace-design.md). L'app lit et
écrit son disque et fait les requêtes HTTP (`Action::Fichier`) ; le moteur ne tient jamais plus d'un segment de 4 Mio.

- **Envoyer** : jusqu'à 52,4 Mo (`PETIT_MAX`), l'app garde une copie chiffrée avant de donner le fichier et n'y touche plus
  (`Neuf::Fichier`) ; au-delà, il reste à sa place (`Neuf::Gros`). Le message part quand le serveur dit le fichier prêt.
- **Recevoir** (`Acte::Telecharger`) : rien ne se télécharge sans ce geste. Chaque segment est vérifié avant d'être écrit ; une pièce n'est
  « vue » qu'une fois entière.
- **Effacer** : avec son message, le fichier de son auteur s'efface aussi du serveur ; « Supprimer pour moi » l'y laisse.

Ce que peut faire :

- **une app modifiée** : annoncer un nom ou une taille faux (le manifeste est comparé au message), réserver de la place pour rien (bornée
  par boîte et par les jetons d'espace), garder ce qu'elle a reçu. Le serveur vérifie boîte, lecteur et jeton à chaque
  demande ;
- **un serveur modifié** : retarder, perdre ou garder le chiffré. Trois segments faux de suite : la pièce est illisible, rien n'est
  écrit. Il voit le palier de taille, l'heure et l'adresse IP de chaque segment.

Limites :

- au serveur, 7 jours au plus, et 6 h pour un gros fichier : passé ce délai, son auteur le renvoie ;
- une photo ou un vocal protégé ne passe pas par ce chemin ;
- « Se déconnecter » n'efface pas du serveur ce qui y attend.

### Preuve de la personne

`src/preuve.rs` (« C'est bien toi ? », D42-197). Deux clés P-256 dans la puce : celle du téléphone, et celle du visage ou de l'empreinte. Les clés reconnues
vivent avec le contact dans le coffre privé (`Reconnaitre`). Une réponse dit : confirmée, autre téléphone, visage changé ou sans
preuve ; un téléphone ou un visage changé fait tomber la coche.

- Une demande sans réponse à la fois, remplaçable après 5 min tant qu'elle n'est pas vue ; 30 s pour répondre une fois vue.
- Après un retour par le point, le téléphone se prouve seul (D42-199) : à `Signer`, la puce signe avant le prochain message.
- **Une clé par identité** : `DiscussionsDe { id, Signer }` demande celle de l'identité `id`, à créer au premier besoin et à effacer avec elle.
  La même clé pour deux identités les relierait : le message part alors sans preuve, et `Prouver` est refusé.

## Groupes

`src/conversations/groupes.rs` : même boîte, même état gardé et même retour par le point qu'à deux ; `ik` est l'identifiant du groupe,
tiré de `S_conv`. Membres, rôles, nom et minuteur sont dans l'état MLS signé, vérifiés par chaque membre avant de fusionner un
changement (`engine/salon/src/groupe_conv.rs`). Les canaux sont à part : `src/canaux.rs`,
[conception](../../docs/conception/specs/2027-01-01-canaux-design.md).

- **Inviter** (`Gerer`, geste `Inviter`) : le compte est admis, puis reçoit `S_conv` et un jeton d'accès dans la discussion à deux. Il
  entre par `EntrerGroupe` et ne lit jamais ce qui précède.
- **Proposer un contact** (D42-265) : le même geste, d'un membre qui n'administre pas ; un administrateur l'admet (`Admettre`).
- **Lien du groupe** (`src/conversations/liens.rs`) : posé pour 7 ou 30 jours, pour une personne ou plusieurs ; qui l'ouvre
  demande à entrer, un administrateur répond ([conception](../../docs/conception/specs/2027-01-01-membres-et-lien-de-groupe-design.md) §2).
- **Quitter** : MLS ne permet pas de se retirer soi-même. Le membre dépose `depart` et efface tout ; l'app du premier administrateur en
  ligne change les clés. Dernier administrateur : le plus ancien membre présent est nommé d'abord.
- **Droits sur la boîte** ([conception](../../docs/conception/specs/2026-12-31-boites-de-groupe-design.md), D42-276) : chaque membre a un jeton
  connu de lui seul ; le serveur n'en a que l'empreinte et le rôle.
- **Membre hors contacts** (D42-256) : `ChercherMembre`, puis `Demander` ; il répond par `Repondre`, sans ajouter personne. Aucun appel
  tant que `Ajouter` n'est pas fait.

**Contenu** (`src/discussions/groupes.rs`) : texte, réponses, réactions, épingle (24 h, D42-152), fichiers, sondages (2 à 6 réponses,
7 jours au plus, D42-273). Le minuteur part quand tous les membres présents à l'arrivée du message l'ont vu, 7 jours au plus
(D42-207). Les messages d'un membre bloqué ne se montrent pas (D42-151). Ni message protégé, ni question, ni appel.

| Geste d'une app modifiée | Arrêté par |
|---|---|
| Entrer sans être invité, ou après avoir été retiré | chaque membre : changement refusé |
| Inviter, retirer, renommer ou nommer sans être administrateur | chaque membre : changement refusé |
| Écrire au nom d'un autre ; modifier ou supprimer son message | signature MLS, comparée à l'auteur de la ligne |
| Faire entrer quelqu'un sans son accord | personne n'a les clés d'un autre ; l'app n'entre que sur `EntrerGroupe` |
| Lire après son retrait | clés changées ; le serveur ne lui remet plus rien |
| Déposer, poser un point, changer la liste ou fermer la boîte sans en avoir le droit | serveur |
| Lire ou acquitter à la place d'un autre | serveur : le jeton d'un membre ne se calcule pas |
| Télécharger le fichier d'un groupe dont on n'est pas membre | serveur |
| Voter deux fois, ou pour une réponse absente | chaque app : une voix par membre |
| Faire garder un message plus longtemps | chaque app : 7 jours au plus |
| Voir les résultats cachés d'un sondage, antidater son vote | rien : les votes sont chez chaque membre, le serveur ne les voit pas |
| Dire « vu » sans avoir lu, ou ne jamais le dire | rien ; 7 jours au pire |
| Garder ce qu'elle a reçu | rien |

Limites :

- un départ attend un administrateur en ligne pour changer les clés ; d'ici là, une app modifiée lit encore ;
- un administrateur en place peut fermer la boîte, ou bloquer la liste par une époque énorme ;
- un membre en place peut poser un point inventé : qui revient par lui le croit, jusqu'au prochain changement d'un administrateur (D42-279) ;
- base du serveur perdue : la boîte revient par un administrateur ; un membre retiré qui la recrée avant lui la prend, et le groupe est à
  refaire ;
- changement coupé avant que son auteur ait posé le point : qui revient ou entre attend le changement suivant ;
- compte du dernier administrateur supprimé hors ligne : sa nomination peut se perdre, personne n'administre plus ; chacun peut
  écrire et partir ;
- un membre choisit le nom qu'il affiche ; les invités comptent dans les 200 places ; un seul appareil par compte.

## Appels à deux

`src/appels.rs` : la signalisation et les décisions ; règles et délais dans son en-tête. Le micro, la caméra et WebRTC sont à l'app. Un
appel est désigné par le contact et l'identité qui lui parle (`Qui`).

| Action | Ce que l'app fait |
|---|---|
| `Media { essai, qui, video }`, `Lacher { essai }` | ouvre le micro et la caméra sous ce numéro ; les arrête |
| `Paire { qui, paire, quoi }` | mène la connexion WebRTC : `Ouvrir`, `Distante`, `Candidat`, `Fermer`, dans l'ordre |
| `Son` | joue ce son à la place du précédent : `Retour` et `Sonnerie` en boucle, `Occupe` et `Fin` une fois ; `None` : silence |
| `Permis { jusqu_a }` | micro et caméra permis jusque-là ; sans bail neuf, coupe seule le son et l'image ; `None` : lâche tout |
| `Manque { qui, video }` | note l'appel manqué et notifie |
| `Change { qui }` | relit `App::appel` |

L'app rend ce que dit WebRTC (`Decrit`, `Candidat`, `Lien`), et chaque `disconnected`, `failed` ou `closed`. Elle garde l'historique
des appels 30 jours (`hors_ligne::APPELS_MS`).

- **Adresse IP** : relais seulement, sauf si les deux ont choisi la connexion directe ; toujours pour une identité ajoutée.
- **Quatre heures au plus**, la durée des identifiants du relais. Rappeler marche.
- **Rappeler** n'a pas de limite (D42-219) : contre un contact qui sonne sans arrêt, « Bloquer ».

Limites :

- un contact hors ligne ne sonne pas ;
- contact bloqué ou app fermée pendant l'appel : la fin n'a pas toujours le temps de partir, l'autre raccroche 16 s après la coupure ;
- un appel décroché dont le micro est refusé compte comme manqué ;
- en arrière-plan, garder la connexion au serveur revient au système (CallKit, service d'appel) et à l'app.

## Tests

```sh
cd engine
cargo test -p shhdrop-messagerie --locked                        # tout, sauf le vrai serveur
cargo test -p shhdrop-messagerie --test app                      # un fichier de tests/
make -C .. test-moteur-serveur                                   # vrai serveur et vrai relais (demande Go et `python3`)
```

| Fichier (`tests/`) | Ce qu'il éprouve |
|---|---|
| `transport`, `vecteurs`, `etat`, `annuaire` | octets, état gardé et requêtes, avec les vecteurs d'`engine/vectors` |
| `conversations`, `contacts`, `coffres`, `coffre_ecriture`, `profil` | plusieurs appareils face à un faux serveur, pannes comprises |
| `discussions`, `fil_groupe`, `preuve`, `appels` | contenu et appels, entre téléphones simulés |
| `compte`, `inscription`, `maintenance` | compte, session, serveur fermé |
| `app` | téléphones entiers, de l'inscription au blocage |
| `croises` | fonctions mêlées, arrêt à chaque pas, suites tirées au hasard |
| `menage` | mémoire et temps du ménage app fermée |
| `vrai_serveur` | le moteur face aux vrais binaires, puis « le serveur ne voit rien » : disque, bases, requêtes, mémoire |

Les passages longs :

```sh
GRAINES=0..300 MODE=0 REDUIRE=1 cargo test --release -p shhdrop-messagerie --test croises hasard -- --nocapture   # MODE : 0 à 7
GRAINES=0..150 cargo test --release -p shhdrop-messagerie --test croises contact_malveillant
TOUT=1 cargo test --release -p shhdrop-messagerie --test croises compte_supprime
BANC=250 cargo test --release -p shhdrop-messagerie --test croises banc -- --nocapture
cargo test --release -p shhdrop-messagerie --test menage -- --nocapture
```

Trois fichiers de vecteurs sont écrits par ces tests, après un changement de format voulu :

```sh
SHH_GEN_CLIENT_TRANSPORT=1 cargo test -p shhdrop-messagerie --test transport
SHH_GEN_ETAT_MESSAGERIE=1 cargo test -p shhdrop-messagerie --test etat
SHH_GEN_COFFRE_PRIVE=1 cargo test -p shhdrop-messagerie --test coffres
```

Limites de `vrai_serveur` : passkey et puce simulées, ni TLS ni Caddy, pas de vraie pile WebRTC, ni Apple ni Google.
