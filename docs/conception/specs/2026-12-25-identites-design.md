# Identités multiples : conception (25 décembre 2026)

Décisions du propriétaire : D42-139 à D42-146, D42-150, D42-156, D42-157 (`2026-12-24-messagerie-decisions-design.md`, « DEC »,
§6, §7, §9). Base : `2026-12-14-messagerie-design.md` (« MSG »), `2026-11-22-compte-passkey-design.md` (« compte »). **Codé : étapes 1
à 4 du §10, et le début de la 5 (26 décembre).** Les choix **proposés** qui touchent une décision écrite sont réunis au §13 : ils sont à valider avant l'étape qui en
dépend. Apps seulement : le site ne montre pas les identités ; il doit les garder (§3) et les effacer avec le compte (§6).

## 1. Ce que ça fait
Un compte tient 4 identités au plus : la **première** (celle du compte, jamais supprimée), une **deuxième fixe**, et **deux
jetables** (7 jours, prolongeables une fois : D42-303). Les trois dernières sont dites **ajoutées**. Chacune a son nom de compte, son nom affiché, sa
photo, ses contacts, ses discussions, ses non-lus. Même passkey, même clé de récupération.

Un **contact** ne trouve aucune clé, aucun identifiant ni aucune étiquette en commun (§2 ; ce qui trahit encore est au §11). Qui
obtient **la base ou une sauvegarde** du serveur n'y trouve aucun lien entre une identité ajoutée et le compte (§4). **Le serveur
en marche**, s'il est malveillant, peut rapprocher par l'adresse IP et l'heure : ce n'est **pas empêché** (§11).

## 2. Clés : rien de partagé entre identités
Une identité = un jeu complet de ce que le compte a aujourd'hui, tiré au hasard, jamais dérivé d'une autre identité ni d'un secret
commun :

- graine Ed25519 (`IK`), donc code de sécurité et coches propres ;
- **clé d'appareil** et certificat (credential MLS), secret du QR, `s_boite` et sa boîte de demandes ;
- trousseau des clés de demandes (rotation de 7 jours, MSG §6), entrée d'annuaire signée ;
- 20 KeyPackages (1 de dernier recours, 19 ordinaires), signés par la clé d'appareil de cette identité ;
- contacts, refusés, conversations (`S_conv`), niveau « me trouver » et code.

La clé d'appareil est le piège : la reprendre d'une identité à l'autre les relierait chez tout contact commun (elle est dans
chaque feuille MLS). Un test le vérifie octet par octet (§10).

Aucune cryptographie nouvelle, mêmes formats. Communs au compte, jamais visibles d'un contact : la session, `K_compte`, les
coffres, les quotas et la réserve de jetons anonymes, la liste des blocages (§5), les réglages de l'app.

## 3. Ce qui est gardé chez la personne
**Coffre privé** (`v: 1`, champ facultatif `identites`, absent s'il n'y en a pas, 3 entrées au plus). Les champs actuels de la
racine restent ceux de la première identité : **un compte existant n'est pas migré**, son coffre garde sa forme octet pour octet.
Chaque entrée :

- `id` (8 octets au hasard, local, jamais envoyé), `sorte` (`fixe`, `jetable`), `fin` (ms UTC, jetable seulement), `pseudo`,
  `nom`, `hors_ligne` ;
- puis les mêmes champs, de même nom et de même forme, que la racine : `identite`, `boite`, `qr`, `entree`, `niveau`, `code`,
  `demandes`, `appareil`, `contacts`, `refuses`, `conversations`, `bloque_par`.

Restent à la racine, pour tout le compte : `bloques`, `bloques_infos`, et la liste nouvelle `interdits` (§5).

**Danger, traité en premier** (étape 1) : un champ inconnu de la racine ne doit jamais être perdu quand le site ou le moteur
réécrit un coffre, sinon ouvrir le site effacerait des identités, sans retour. Le site garde `identites` et `interdits` tels
quels, sans les lire ; le moteur les lit strictement (`id` uniques, une fixe et deux jetables au plus) et garde aussi les champs
inconnus d'une entrée. `hors_ligne` n'est écrit que s'il est vrai ; `identites` et `interdits` viennent après `vu_masque`.

**Coffre de profil** : `identites` facultatif, `{ id, photo }`. La première photo garde 64 Kio ; les ajoutées, 32 Kio au plus
(l'app recomprime) : 4 photos en base64 font 218 455 octets, sous les 262 140 permis. Coffre privé (calcul) : environ 750
contacts en tout ; au-delà, l'erreur existante `TropGrand`.

**Sur l'appareil** : un enregistrement d'appareil et des enregistrements de conversations **par identité**, sous le nom `id` (rien
ne change pour la première). Les règles de déconnexion sont celles du compte (D42-161).

## 4. Serveur : ce qu'il peut relier
### 4.1 Le choix
Quatre identités sous une même ligne de compte seraient simples, et DEC §11 et §12 l'acceptaient. Mais la base, une sauvegarde
volée ou une saisie dirait alors que « vente-velo » et « Lina » sont la même personne. Ce lien servait à faire appliquer le
blocage par le serveur ; depuis D42-156, il ne sert plus à rien.

| Forme | Le disque du serveur dit | Le serveur en marche peut savoir | Coût |
|---|---|---|---|
| A. Sous le compte | le lien, le nombre, les fins | tout | le plus faible |
| **B. Détachée** (retenue, Q1) | qu'une identité ajoutée existe et sa fin ; **ni son compte, ni ses sœurs** | le lien par IP et heure, sans preuve | un jeton anonyme, 4 routes, une colonne de fin |

### 4.2 Créer : un jeton anonyme « identité »
Troisième sorte de jeton anonyme (`Identite = 3`, même bibliothèque, mêmes clés par jour que `recherche` et `demande`), **un par
compte et par jour de Paris**, compté en mémoire sous la clé HMAC du jour, comme les deux autres.

**Chaque app en prend un chaque jour, avec sa réserve habituelle, que la personne s'en serve ou non.** La demande est donc la même
pour tous : elle ne dit pas qui crée une identité, et n'est pas collée à la création. Un jeton d'un jour passé est jeté (règle
existante). Le serveur n'écrit nulle part qu'un compte en a pris.

- C'est ce jeton qui fait respecter « une création de jetable par jour » (D42-140). Supprimer avant la fin ne rend pas le jeton du
  jour, et ne bloque pas le lendemain.
- Il vaut pour toute identité ajoutée, fixe ou jetable (Q3).
- Le plafond « 2 fixes et 1 jetable » (D42-181) est tenu **par l'app**, à la création ; le coffre en accepte encore deux à la lecture. Une app modifiée va jusqu'à une création par jour. Le serveur ne
  peut pas compter ce qu'il ne relie pas ; créer des comptes en série est déjà plus rentable (MSG §6).

### 4.3 Routes, toutes sans session
La preuve de propriété est `s_boite`, déjà présenté à chaque relève de demandes ; le serveur n'en garde que la boîte. La boîte se
calcule de `s_boite` : elle n'est pas répétée dans l'adresse (simplifié en codant, 26 décembre).

| Route | Corps | Effet |
|---|---|---|
| `POST /api/identities` | `jeton` identité, `duree` (0 fixe, ou 7), `ecriture` (pseudo, `ik`, clé de demandes certifiée, `s_boite`, niveau, code) | crée ; rend l'entrée signée et la fin |
| `PUT /api/identities` | `ecriture`, `jeton` de demande si la clé de demandes ou son jour change | réécrit |
| `POST /api/identities/keypackages` | `s_boite`, KeyPackages | comme la route du compte |
| `POST /api/identities/delete` | `s_boite` | supprime cette identité, elle seule (§6) ; inconnue : même réponse |

- **Âge attesté** (D42-303) : les réponses qui rendent l'entrée signée, celle du compte comprise, portent `age`, 68 octets : mois de création de cette identité (u32, mois
  depuis janvier 1970) et signature Ed25519 de « shhgone/v1/age », de l'`ik` et du mois, par la clé de l'annuaire (`lire_age`, vecteurs `engine/vectors/age-v1.json`). Jamais pour une jetable. Clé d'identité
  neuve : le mois repart à maintenant. Le serveur n'apprend pas qui la lit : elle voyage scellée avec le profil. Lecture et signature : 0,06 ms.

  | App modifiée | Qui l'arrête |
  |---|---|
  | Se vieillir | l'app du contact : la signature ne vaut que pour ce mois et cette `ik` |
  | Montrer l'âge d'un autre | l'app du contact : l'`ik` n'est pas la bonne |
  | Cacher son âge, ou se rajeunir en créant une autre identité | personne : sans attestation, aucun âge n'est montré |

- création en **une transaction** : jeton vérifié, pseudo libre, entrée écrite, jeton marqué dépensé. Pseudo pris : rien n'est
  dépensé. Même `s_boite`, même `ik`, même pseudo déjà là (réponse perdue) : l'entrée signée est rendue, sans nouveau jeton ;
- `ik` et pseudo d'une identité ajoutée ne changent jamais (Q6) ;
- `s_boite` inconnu, identité échue ou première identité d'un compte : même réponse (404). Limite par adresse, celle des recherches
  (1 000 par heure) ; pour la création, celle de la vérification d'un pseudo d'invité (300 par heure) : « pris » dit qu'un pseudo existe ;
- **renouveler la clé de demandes coûte un jeton de demande** (une fois par semaine). Les jetons ne sont donnés qu'à un compte
  vivant : quand le compte est supprimé ou banni, ses identités ajoutées ne se renouvellent plus et sortent d'elles-mêmes de la
  recherche en 31 jours au plus (`sqlFiche`, déjà en place), sans que le serveur sache lesquelles ;
- recherche, suggestions, prise de KeyPackage, dépôt et relève : routes et réponses **inchangées**.

### 4.4 Schéma (`comptes.db` version 19 ; la 18 sert au bannissement, D42-167)
```sql
annuaire(
  id BLOB PRIMARY KEY,              -- 16 octets : h pour la première identité, au hasard pour une ajoutée
  h BLOB UNIQUE REFERENCES comptes(h) ON DELETE CASCADE CHECK(h IS NULL OR h = id),
  p_empreinte BLOB UNIQUE,          -- ces quatre-là : identité ajoutée seulement, NULL sinon
  p_exact BLOB, jetable INTEGER, fin_jour INTEGER,
  -- cle_recherche, ik, cle_demandes, cert_cle, boite, jour_cle, pseudo_affiche, canon : inchangées
  CHECK((h IS NULL) = (p_empreinte IS NOT NULL) AND (h IS NULL) = (p_exact IS NOT NULL)
    AND (h IS NULL) = (jetable IS NOT NULL) AND (h IS NULL) = (fin_jour IS NOT NULL))
) WITHOUT ROWID;                    -- pas de rowid : l'ordre des lignes ne dit pas l'ordre des créations
```

- `kp` et `kp_pris` désignent `annuaire(id)` ; `annuaire_cles.sorte` accepte 3 ; index partiel sur `fin_jour`.
- **Unicité des noms** : `pseudoPrisTx` regarde aussi `annuaire.p_empreinte` ; la même vérification sert à l'inscription, au
  changement de pseudo et à la création d'une identité.
- **Migration 18 → 19** : `annuaire`, `kp`, `kp_pris`, `demandes` et `annuaire_cles` recréées vides ; chaque appareil republie à
  son ouverture, comme aux versions 16 et 17. Comptes, passkeys, coffres et pseudos intacts. La version en ligne n'a pas
  d'annuaire : rien n'est perdu. Un binaire plus ancien refuse la base (`ErrBaseVersion`).

### 4.5 Connexions
**Une connexion des boîtes par identité en ligne**, au lieu d'une par appareil (écart avec MSG §7). Le serveur ne voit plus d'un
seul coup d'œil que les conversations de deux identités sont sur le même téléphone ; et « hors ligne » devient une connexion qu'on
n'ouvre pas. L'app donne à chaque identité ajoutée son propre client HTTP, sans connexion ni ticket TLS partagés avec la session
ou une autre identité (les tickets relieraient avec certitude, MSG §11). Coût : 4 connexions au plus, seulement quand l'app est
ouverte, prises sur les places existantes (10 000 en tout).

**Notifications, contrainte pour leur conception** : Apple donne un seul jeton par app et par appareil (documentation « Registering
your app with APNs », lue le 25 décembre). Écrit en face des boîtes de deux identités, il les relierait sur le disque. Tant que
ce n'est pas réglé, une identité ajoutée n'inscrit **aucune** boîte : tout lui arrive à l'ouverture de l'app.

## 5. Blocage (D42-177, décidé par le propriétaire le 26 décembre ; remplace la première version)
Bruno bloque « Lina ». La même personne a aussi « vente-velo ».

| | Effet |
|---|---|
| Discussion avec Lina | finie des deux côtés, comme aujourd'hui (D42-143, D42-144) ; le serveur ferme la boîte |
| Nouvelle demande vers Bruno, de n'importe quelle identité de la personne, même créée plus tard | jamais envoyée |
| Discussion déjà acceptée avec « vente-velo » | **rien ne change** ; Bruno la bloque aussi s'il le veut |

**Pourquoi** : arrêter « vente-velo » au même moment dirait à Bruno que c'est la même personne. Une demande qui n'arrive pas ne se
voit pas. Écartée aussi : une étiquette de la personne dans chaque demande, qui relierait ses identités.

### 5.1 Chez la personne bloquée
1. La boîte fermée (`0x88`) finit la discussion de cette identité, et l'`IK` de Bruno entre dans `interdits`, commun à toutes les
   identités. `bloque_par`, qui affiche « Tu as été bloqué » dans la discussion, devient propre à chaque identité.
2. Aucune identité n'envoie de demande vers une `IK` interdite ; la recherche affiche « Tu as été bloqué ».
3. `interdits` survit à « quitter ». Une `IK` n'en sort que si l'on accepte une demande **venue d'elle** : après un déblocage, celui qui
   avait bloqué écrit le premier. 500 `IK` au plus, les plus anciennes oubliées.
4. Avant une demande vers une `IK` qu'une autre identité a déjà en discussion, cette discussion est mise à jour, même si l'identité est
   hors ligne ; sinon « Pas de réseau, réessaie ». Sans cela, mettre « Lina » hors ligne suffirait à ignorer le blocage.
   Codé le 27 décembre : une identité en ligne doit être à jour ; pour une identité hors ligne, le point de reprise de sa boîte est lu
   sur une connexion à son nom, 15 s au plus (« boîte fermée » : bloquée, coffre écrit ; ouverte, sans point ou disparue : la
   demande part).

### 5.2 Chez celui qui bloque
- Bloquer depuis une **demande** ferme aussi sa boîte (`0x09`, jeton de lecture tiré du `S_conv` du Welcome) : codé.
- Les demandes de l'`IK` bloquée sont jetées en silence pour **toutes** mes identités : comme une demande ignorée.
- Si Lina est aussi contact d'une autre de mes identités, seule la discussion choisie est fermée. La confirmation le dit.

### 5.3 Limites, dites honnêtement
- « vente-velo », si Bruno l'a déjà acceptée, peut encore écrire jusqu'à ce qu'il la bloque.
- Le serveur ne sait pas que ces identités vont ensemble (§4) : il ne peut pas refuser la demande à leur place. C'est l'app de la
  personne bloquée qui s'arrête. Une app modifiée n'obtient pas de jetons (D42-155) ; un autre compte passe, et reste à bloquer.
- La même personne en contact avec deux identités peut se reconnaître à sa façon d'écrire ou à ses horaires. L'app prévient avant
  d'accepter ou de demander une `IK` déjà contact d'une autre identité.
- Un autre téléphone de la personne a pu, juste avant, ouvrir une discussion que celui-ci ignore encore : elle n'est pas vérifiée.
- La vérification d'une identité hors ligne la connecte un instant, juste avant la demande d'une autre : un indice de plus, par
  l'heure et l'adresse, pour un serveur malveillant (§12, première limite).
- Groupes : D42-151 sera étendu à leur conception.

## 6. Fin d'une jetable, suppression
**Durée.** `fin` = heure du serveur à la création + 7 jours. « + 7 jours » une seule fois, 14 jours en tout (D42-303) : `POST /api/identities/extend`
{ `s_boite`, `fois` }, sans session, jamais de jeton. `fois` (1) est le rang voulu : une réponse perdue se redemande sans rien
ajouter, deux téléphones à la fois ne prolongent qu'une fois. Le serveur compte (`annuaire.prolongee`) : une app modifiée ne peut ni
sauter une étape, ni dépasser 14 jours ; elle peut prolonger dès le premier jour, sans gain. Le serveur ne sait pas si le compte paie
encore Premium. L'app ne s'écarte
jamais de plus d'un jour de la durée choisie, quoi que rende le serveur (audit du 26 décembre). Le serveur garde `fin_jour`, premier
minuit UTC qui suit ou égale `fin`. Pour une fixe ajoutée : 430 jours après le dernier renouvellement de sa clé (la durée des
boîtes, D42-148).

**Serveur** : la passe quotidienne efface les identités à `fin_jour` (cascade : KeyPackages, demandes) et, dans la même
transaction, met `p_empreinte` dans `pseudos_liberes` pour 30 jours pleins (D42-157, table existante). Recherche, clé et dépôt
refusent aussi une ligne échue, même si la passe a du retard. La file des effacés (`noter`)
reçoit aussi l'`id`, et `restaurer.sh` le rejoue : une sauvegarde ancienne ne ressuscite pas une identité supprimée.

**Suppression à la main** (précisé le 26 décembre) : tout de suite, KeyPackages et demandes effacés, clé de recherche et nom affiché
retirés, `fin_jour` mis à aujourd'hui (donc refusée partout) ; la ligne part à la passe quotidienne, avec toutes celles du jour.
Raison : supprimer un compte supprime ses identités à la même seconde ; leurs `id` notés à côté du `h`, à la même minute, auraient
écrit sur le disque et dans le stockage le lien que le §4 refuse d'écrire.

**Téléphone**, à `fin` (horloge de l'appareil, ou jour du serveur s'il est plus avancé), à la suppression, ou à l'ouverture
suivante si l'app était fermée :

1. l'identité disparaît de l'écran ; ses appels s'arrêtent ;
2. une note de **départ** est rangée sur l'appareil : `s_boite`, et pour chaque discussion un message `fin` déjà scellé avec son
   jeton d'écriture. Si le serveur répond, les conversations sont d'abord relues (10 s au plus, 30 décembre) : un message scellé sous des clés que
   le contact n'a plus serait illisible pour lui ;
3. conversations, clés et copies effacées de l'appareil, d'un seul bloc avec la note : après un arrêt de l'app, l'identité est
   entière ou partie, jamais à moitié ; puis entrée retirée des deux coffres ;
4. effacement demandé au serveur, messages `fin` déposés ; rejoués jusqu'à la réponse, puis la note est effacée. Hors ligne, les
   étapes 1 à 3 se font sur l'appareil, le coffre et le serveur au retour du réseau.

**Chez les contacts** : nouvelle sorte de message `fin`, sans champ. Leur app efface la discussion et affiche « Conversation
terminée » (texte existant). On n'utilise **pas** la boîte fermée : elle s'affiche « Tu as été bloqué », ce serait faux. Une
version qui ne connaît pas `fin` l'ignore. Sur leur téléphone, `fin` n'est noté comme lu qu'une fois la discussion effacée ;
s'ils bloquent au même moment, le blocage l'emporte.

**Marque « jetable »** (D42-170, 27 décembre) : bit haut de la longueur du pseudo dans l'entrée signée par le serveur, d'après sa base et non
la requête ; dite aussi par la fiche (recherche et QR) avant d'écrire. Gardée avec la demande, la conversation et le contact au coffre. La date
de fin n'est jamais dite. Limite : une app modifiée peut joindre une entrée vide ou fausse ; la demande s'affiche alors « non vérifié »,
sans pseudo ni marque.

**Supprimer une identité ne supprime jamais les autres, ni le compte** (décision du propriétaire, 26 décembre).
**Supprimer le compte** (app ou site ; site fait le 26 décembre) : les identités ajoutées d'abord, par leurs `s_boite` lus dans le coffre ouvert, puis le
compte. Un échec arrête tout et se rejoue. Puis chaque contact de chaque identité reçoit `adieu` (D42-236, 30 décembre 2026), sans champ :
il efface ce que la personne partie a écrit et garde le sien, alors que `fin` efface toute la discussion. « Tout effacer » agit sur toutes les identités et n'en supprime aucune.

## 7. Hors ligne et « Ne pas déranger »
- **Hors ligne** (identités ajoutées, D42-141) : `hors_ligne` au coffre. L'app n'ouvre pas la connexion de cette identité, ne
  relève pas ses demandes, retire ses notifications. Le renouvellement hebdomadaire continue, sinon l'identité mourrait. Les
  messages attendent au serveur **7 jours au plus**, puis sont perdus ; la discussion revient par le point de reprise. L'écran le
  dit au moment du réglage. L'expéditeur voit un message non lu, rien d'autre.
- Codé dans le moteur le 27 décembre : `HorsLigne` ferme l'identité, ici comme sur un autre appareil ; ouverte hors ligne, elle
  renouvelle sa clé puis se referme, sans connexion. Sert aussi à l'abonnement arrêté (D42-181).
- **Ne pas déranger** (première identité) : une heure de fin dans l'enregistrement de l'appareil (« jusqu'à l'arrêt » : sans fin).
  Rien au serveur. Les messages arrivent ; l'app ne fait ni bruit ni notification, sauf appel à l'aide, Famille et sécurité du
  compte.
- App fermée, sur iPhone : c'est l'extension de l'app qui décide de ne rien montrer. Il faut l'autorisation
  `com.apple.developer.usernotifications.filtering`, **à demander à Apple** (documentation lue le 25 décembre) ; refusée, tout ne
  pourrait pas être tu. Appel entrant par PushKit : peut-être toujours affiché, à vérifier.

## 8. Moteur (`engine/messagerie`)
Avant l'étape 4, `Contacts` tenait d'un bloc le coffre privé, la réserve de jetons et une identité.

- **`Contacts`** (une seule, dans `App`) tient ce que les identités partagent (`contacts/commun.rs`) : coffre privé, listes de
  blocage comprises, réserve de jetons, clé de l'annuaire, jour du serveur, numéros des requêtes et écritures ; et les identités.
  Prévu d'abord dans `App` même : là où il est, ni recopie du coffre ni actions de plus entre deux machines (étape 4).
- **`Identite`** (dans `contacts.rs`) : annuaire, recherches, demandes et `Conversations`, **un jeu par identité**, comme
  `Transport` ; ses `Ecriture` nomment l'identité. Une écriture vers une identité disparue est refusée.
- **`Appels`** : un seul pour l'app (jamais de double appel) ; un correspondant se désigne par (identité, `IK`).
- Chaque événement et action d'une identité ajoutée porte son `id` (`De`) ; coffre, jetons et réveil n'en portent pas. Ses
  requêtes partent par un client HTTP à elle, sans connexion ni ticket TLS partagés avec les autres.
- **Création** : au coffre d'abord, puis au serveur. Réponse perdue : l'identité reste au coffre et la création reprend à
  l'ouverture suivante. Refus du serveur (pseudo pris…) : elle quitte le coffre. **Limite** : si l'app s'arrête après une requête
  perdue, le jeton du jour est perdu avec elle ; la création attend le lendemain.
- **Jeton « identité »** : pris avec la réserve du jour, qu'il serve ou non. Pris par un autre appareil du compte : la réserve
  est redemandée sans lui.
- **`App`** (27 décembre) : des discussions par identité, lâchées quand elle se ferme ; un seul appel à la fois pour toutes ; adresse IP
  masquée d'office pour une identité ajoutée, quoi que demande l'écran ; à la fin d'un départ, sa photo quitte le coffre de profil.

## 9. Ce que le serveur voit (remplace la ligne « Identités » de DEC §11 ; un test par ligne)
| Donnée | Le serveur voit | Il ne voit pas |
|---|---|---|
| Identité ajoutée, sur le disque | une entrée d'annuaire ordinaire, « ajoutée », fixe ou jetable, son jour de fin | son compte, ses sœurs, leur nombre, son jour de création exact |
| Jeton « identité » | un par jour et par app ouverte, le même geste pour tous | s'il a servi, à quoi |
| Création, réécriture, relève | en mémoire : l'adresse IP et l'heure, donc un rapprochement possible avec la session et les autres identités | une preuve du lien |
| Hors ligne, « Ne pas déranger » | qu'une connexion ne s'ouvre pas ; rien | pourquoi |
| Blocage | une boîte fermée, comme aujourd'hui | que d'autres identités ne peuvent plus demander |
| Fin d'une identité | une entrée effacée, des trames ordinaires déposées dans des boîtes | que ces trames disent « fin » |

## 10. Ordre de construction (chaque étape au vert avant la suivante)
1. **Coffres** (fait le 26 décembre) : `identites` et `interdits` lus et réécrits sans perte par le site et le moteur. Tests : vecteurs
   `coffre-prive-v1` complétés, coffre de profil compris ; un coffre sans identité est identique octet pour octet ; le site ouvre, modifie et
   réécrit un coffre à 3 identités sans rien perdre.
2. **Serveur, base** (fait le 26 décembre) : schéma 19, unicité des noms, purge, sauvegarde. Tests : migration depuis 11 et 18 ; pseudo refusé dans les
   trois sens (compte, identité, libéré) ; identité échue refusée puis effacée ; pseudo rendu après 30 jours, pas avant ; restauration qui
   réefface.
3. **Serveur, routes** (fait le 26 décembre) : jeton de sorte 3, les 4 routes, bancs de temps. Tests : fin à 1, 7, 30 et 430 jours ; un jeton par jour ; jeton rejoué ; pseudo pris
   sans dépense ; réponse perdue rejouée ; mauvais `s_boite` ; renouvellement sans jeton refusé ; **session envoyée sur
   ces routes : jamais lue**.
4. **Moteur, sans changement visible** (fait le 26 décembre) : coffre et réserve séparés de ce qui est propre à une identité (§8). Tous les
   tests existants passent, sans une ligne changée.
5. **Moteur, identités** (créer et ouvrir : faits le 26 décembre ; hors ligne, fin, suppression, départ rejoué et message `fin` : faits le 27 ; marque « jetable », liaison avec les discussions et les appels dans `App`, photo du coffre de profil : faites le 27) : créer, ouvrir, fin, supprimer, départ rejoué, hors ligne, message `fin` et son vecteur. Tests : aucune
   valeur de 16 octets ou plus commune à deux identités dans tout ce qui sort (entrées, demandes, feuilles
   MLS, boîtes), clés publiques du serveur à part ;
   arrêt de l'app entre chaque étape de la fin ; horloge reculée et avancée ; deux identités avec le même contact ; coffre changé
   ailleurs.
6. **Blocage** (§5, fait le 27 décembre) : `interdits`, `bloque_par` par identité, demande bloquée qui ferme sa boîte, vérification avant une demande.
   Tests : bloquée d'une identité, aucune autre n'envoie de demande, avant et après « quitter » ; une discussion déjà acceptée avec une
   autre identité continue, sans rien de changé dans ce qui sort ; identité hors ligne ; déblocage puis demande en retour.
7. **« Le serveur ne voit rien »** (bloquant ; fait le 27 décembre, `web/e2e/identites-sees-nothing.test.ts`) : vrai serveur, un compte et 3 identités ; dossier de données, journaux et mémoire
   fouillés comme `web/e2e/compte-sees-nothing.test.ts` : ni nom affiché, ni graine, ni `S_conv`. Sur le disque, `h` et l'`id`, la
   boîte ou l'`ik` d'une ajoutée ne sont **jamais dans la même ligne** ni reliés par une valeur commune ; aucune table ne compte
   les identités d'un compte. Témoin : la première identité, elle, est retrouvée à côté de `h`.
8. **Écrans** (D42-142) : maquettes `lagon`, captures sur iPhone et Android, puis « Ne pas déranger ».

## 11. Revue de sécurité (attaques essayées sur le papier)
| Attaque | Résultat |
|---|---|
| Voler la base ou une sauvegarde | pas de lien écrit. Deux sauvegardes de suite montrent quels coffres ont changé le jour où une identité apparaît : un soupçon parmi les comptes actifs, plus fort s'ils sont peu nombreux |
| Serveur malveillant en marche | même adresse IP, mêmes heures : lien **probable**, quasi certain pour une maison seule derrière son adresse. Non empêché |
| Serveur qui donne à un compte sa propre clé de jetons | lien **certain** à la création. Connu (clés non épinglées, MSG §11) ; l'épinglage, reporté en décembre, prend ici de la valeur : à faire dans les apps avant l'étape 8 |
| Contact commun à deux identités | pas de clé commune ; mais présence, nouveau téléphone, « Tout effacer », même photo, même façon d'écrire se voient des deux côtés. D'où l'avertissement du §5.3 et la présence coupée par défaut (Q4) |
| Contact qui appelle une identité ajoutée | en direct il verrait la même adresse IP : « Masquer mon adresse IP » toujours activé pour elle (Q4) |
| Bruno bloque pour tester | n'apprend rien : les autres discussions ne changent pas (§5) |
| Harceleur, une jetable neuve par jour | l'app officielle refuse la demande (`interdits`). App modifiée ou autre compte : passe, comme aujourd'hui avec un autre compte ; reste à bloquer chaque fois |
| Serveur qui annonce une fausse fermeture | l'`IK` devient interdite à tort pour toutes les identités : gêne, rien de lu. Réparée si l'autre écrit |
| Voler `s_boite` | permet de vider ou d'effacer l'entrée, pas de lire une demande ni une discussion. Même portée qu'aujourd'hui pour la relève |
| Vieux coffre rendu par le serveur | numéro plus petit refusé (règle existante) ; une jetable échue n'est jamais rouverte, sa `fin` est relue d'abord |

## 12. Limites, dites honnêtement
- **Le serveur en marche peut deviner** quelles identités vont ensemble, par l'adresse IP et l'heure. Un VPN différent par
  identité n'est pas proposé. Ce qui est garanti : ce n'est pas écrit.
- **Modération** : bannir une identité ajoutée n'atteint pas le compte, et bannir le compte ne fait pas disparaître tout de suite
  ses identités (31 jours au plus dans la recherche ; leurs discussions en cours continuent, comme celles d'un compte banni
  aujourd'hui, puisque les boîtes sont anonymes). L'app officielle les efface quand elle apprend « banni ».
- **Blocage** : §5.3.
- **Fin** : un téléphone éteint n'efface qu'à son retour ; le serveur peut garder une jetable jusqu'à 24 h après sa fin ; un
  contact absent plus de 7 jours n'apprend pas la fin et garde une discussion muette. De même pour une demande pas encore
  acceptée. « Se déconnecter » avant le retour du réseau efface la note : les contacts ne sont pas prévenus, et l'identité reste au
  serveur jusqu'à sa fin si elle avait déjà quitté le coffre.
- **Appel en cours** : « occupé » est répondu à toutes les identités ; qui appelle deux d'entre elles au même moment peut deviner le lien.
- **Photo** : si son retrait du coffre de profil rate, elle y reste, chiffrée.
- **Horloge** : un téléphone dont l'heure est avancée par erreur finit une jetable trop tôt, sans retour.
- **Export et suppression** : le serveur ne connaît pas les identités ajoutées ; l'app les joint à l'export. Compte supprimé sans
  ouvrir le coffre : elles restent jusqu'à leur fin, introuvables sous 31 jours.
- **App authentique** (D42-155) : l'attestation ne doit jamais accompagner une route du §4.3, sinon elle relierait tout.

## 13. À valider par le propriétaire

**Tranché le 26 décembre 2026, partout selon la recommandation** (`2026-12-24-messagerie-decisions-design.md` §13).
1. **Serveur qui ne sait pas** quelles identités vont ensemble, au prix d'un bannissement qui n'atteint que l'identité signalée.
   Recommandé : oui. Sinon : forme A du §4.1.
2. **Blocage appliqué par l'app de la personne bloquée** (change D42-156), qui reste bloquée même après avoir quitté la
   discussion ; après un déblocage, celui qui avait bloqué écrit le premier. Recommandé : oui. **Précisé par D42-177** (§5).
3. **Une création par jour, fixe ou jetable** (D42-140 ne parle que des jetables). Recommandé : oui.
4. **Identités ajoutées : adresse IP toujours masquée en appel, « En ligne » coupé par défaut.** Recommandé : oui.
5. **À la fin, le contact voit « Conversation terminée »**, sans savoir avant que l'identité était jetable. Recommandé : oui.
   **Changé par D42-170** (26 décembre) : la personne en face voit une petite marque « jetable » ; voir §6.
6. **Le nom de compte d'une identité ajoutée ne se change pas** : on en crée une autre. Recommandé : oui.
