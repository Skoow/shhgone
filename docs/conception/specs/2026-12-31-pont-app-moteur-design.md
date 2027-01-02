# Pont entre l'app et le moteur

31 décembre 2026. L'app Flutter (`app/`) parle au vrai serveur par le moteur Rust (`engine/messagerie`), à travers une
liaison C étroite (`engine/pont`). Cette conception complète la spécification D42-20 (moteur commun en Rust, interface
Flutter) et les garde-fous du 30 décembre (§6, §7).

## 1. Qui fait quoi

| | Rust (`engine/pont`) | Dart (`app/lib/hote`) | Système (Kotlin, Swift) |
|---|---|---|---|
| Clés du compte et du contenu | tient, scelle, ouvre | jamais | garde deux clés dans le trousseau |
| Réseau | décide chaque requête | l'envoie, un essai, sans redirection ni cache | |
| État gardé | scelle, nomme, ordonne | range des octets opaques, d'un bloc | |
| Heure et réveils | demande | horloge monotone, minuteurs | horloge, identifiant du démarrage |
| Passkey, puce | prépare et lit | fait passer | cérémonie, signature |
| Écrans | rend des vues en lecture | affiche | |

Le moteur reste pur. Le pont tient ce que l'essai de référence (`engine/messagerie/tests/reel`) faisait à la main : la
machine `App`, l'inscription, l'entrée, les coffres scellés, la clé du contenu, les ordres du serveur (`Veille`).

**Moteur, réseau, stockage : hors du fil d'affichage**, dans un isolat à eux. Seuls le trousseau, la passkey et la puce
passent par le fil d'affichage, le système l'exige.

## 2. La frontière

Liaison `dart:ffi` écrite à la main, sans bibliothèque nouvelle. `flutter_rust_bridge` ferait la même chose avec un
générateur de code, une dizaine de crates et un paquet Dart : refusé, la surface utile tient en quatre fonctions.

| Fonction | |
|---|---|
| `shh_ouvrir() -> u64` | une tête neuve ; 0 : refusé |
| `shh_traiter(tete, octets, n) -> *u8` | un événement entre, les actions sortent ; nul : refusé |
| `shh_liberer(*u8)` | efface puis rend le tampon |
| `shh_fermer(tete)` | lâche tout, clés effacées |

- **Une tête est un numéro**, jamais un pointeur : fermé, faux ou réutilisé, il ne désigne rien et ne casse rien.
- **Un message** : `u32` longueur du JSON, le JSON, puis des morceaux d'octets (`u32` longueur, octets), que le JSON
  désigne par leur rang. Même forme dans les deux sens. 32 Mio au plus, 4096 morceaux au plus ; tout octet en trop, rang
  absent ou champ de mauvais type : message refusé, rien n'a changé.
- **Panique** : arrêtée à la frontière. La tête est lâchée et ne répond plus ; l'hôte en ouvre une neuve et relit ce qui
  est gardé. Le message de panique est jeté, il pourrait citer un contenu.
- **Tampons** : ceux de Rust sont effacés par `shh_liberer`, ceux que Dart donne le sont par Dart après l'appel. La
  mémoire gérée de Dart (texte affiché) ne s'efface pas à la demande : c'est la limite qui reste.
- **`unsafe`** : un seul fichier (`ffi.rs`), chaque bloc justifié ; interdit ailleurs.

## 3. Erreurs

Une demande de l'écran finit toujours, par un résultat ou par un mot court : `reseau`, `refuse`, `pris`, `absent`,
`deja`, `abandon`, `limite`, `dernier`, `code`, `stockage`, `interne`. Ni texte du serveur, ni contenu, ni identifiant : ces mots
peuvent s'afficher et se journaliser. Rien n'est journalisé pour autant.

## 4. Ce qui est gardé

- **Trousseau** (cet appareil seulement, dès le premier déverrouillage, hors sauvegarde) : `veille`, clé lisible compte
  fermé ; `contenu`, clé du contenu (D42-251), oubliée après 24 h sans réseau.
- **Sous `veille`** : jeton de session, empreinte du compte, clé du contenu scellée par la clé du compte, enveloppes de la
  passkey (la rouvrir se fait sans réseau), heure gardée (`Ancre`), demande en cours (`Veille`).
- **Sous `contenu`** : clé du compte, enregistrement de l'appareil, conversations, discussions, jetons, copies des coffres,
  réglages de cet appareil.
- **Nom de chaque enregistrement** : 16 octets dérivés (HKDF) de sa clé et de son nom. Le disque ne dit ni qui, ni combien
  de messages par personne. Le vrai nom est scellé dans l'enregistrement et lié à lui (données authentifiées) : un
  enregistrement déplacé, rejoué sous un autre nom ou venu d'un autre compte ne s'ouvre pas. Il commence par une étiquette dérivée de la clé :
  ce qui est à un compte s'efface sans elle.
- **Fichiers** : un journal d'écritures, en tranches d'environ 1 Mio et leur liste (`2027-01-01-base-locale-design.md` §4). Une tranche absente, échangée, ancienne ou abîmée, et rien ne s'ouvre ; l'app le dit et n'efface rien avant la reconnexion. Un lot est entier ou absent (longueur et somme de contrôle) : une coupure ne laisse
  jamais un demi-état. Un seul processus à la fois (verrou). Ce qui est remplacé ou effacé quitte le disque en quittant
  l'app, et 5 s après un effacement.
- **Discussions cachées** (D42-285) : lesquelles, sel et empreinte Argon2id et longueur du code (4 ou 6 chiffres ; la longueur ne se lit qu'app déverrouillée ; il sert peut-être ailleurs), codes faux de suite et fin
  de la pause. Un essai est rangé comme faux **avant** d'être jugé : tuer l'app ne le rend pas. Au 5e faux, 1 min de pause, puis 2, 4… 60 min au plus, à l'heure du
  serveur ; sans elle, aucun code ne s'essaie. Pendant la pause même le bon code ne montre rien, et la réponse du moteur est toujours la même.
- **Pièces jointes** : à part du journal, un dossier par pièce et un fichier scellé par segment de 4 Mio, liés à la pièce et à
  leur place. Une photo ou un vocal passe de la mémoire de l'app au moteur, sans copie en clair sur le disque (§9). Le fichier choisi est d'abord scellé en entier ici, puis envoyé d'ici : le changer ou l'effacer ensuite ne casse
  rien. Les segments voyagent sur des connexions à part, sans session. Une pièce que plus aucun message ne nomme quitte le disque
  avec lui, et à l'ouverture si l'app a été tuée entre-temps.
- **Gardé avant envoyé** : les actions sont faites dans l'ordre ; ce qui suit un rangement attend la réponse du moteur, que
  le moteur n'a qu'une fois le lot synchronisé sur le disque. Un rangement raté est dit, jamais supposé réussi.
- **« Se déconnecter »** : session, nom et jetons effacés, trousseau vidé, puis le serveur ; le contenu reste, scellé, jusqu'au retour du
  même compte (D42-161, `2027-01-01-deconnexion-design.md`). La clé de la puce reste (D42-119).

## 5. App modifiée

| Ce qu'elle peut tenter | Qui l'en empêche |
|---|---|
| Sauter le verrou, lire les messages gardés | personne : elle est sur ce téléphone, déverrouillé, avec le trousseau. Le verrou protège de la personne qui a le téléphone en main, pas d'une app remplacée |
| Essayer tous les codes des discussions cachées | l'app d'origine : le moteur compte et fait attendre (environ 24 essais par jour au plus). Une app remplacée lit tout : le code cache à qui a le téléphone en main, il ne chiffre rien de plus |
| Garder un message effacé, taire une capture | personne chez elle ; écrit dans la conception de la messagerie |
| Écrire à qui ne l'a pas acceptée, inonder | le serveur : jetons, boîte à deux, limites |
| Agir sans session, garder une session retirée | le serveur, à chaque requête |
| Entrer dans un groupe sans y être admise, y rester après son retrait | le serveur : la boîte du groupe ne s'ouvre qu'avec `acces`, et se ferme au membre retiré (D42-276) ; la clé du groupe change à chaque retrait |
| Administrer sans en avoir le droit | le serveur pour la liste des membres et la fermeture (D42-276) ; pour le nom, la photo, la durée et les rôles, le moteur de chaque autre membre, qui refuse le geste |
| Envoyer une photo ou une vidéo avec son lieu, un faux son, un faux document | le moteur la refuse (`traces.rs`) ; une app remplacée, elle, passe : la règle protège qui envoie, pas qui reçoit. Un document part tel quel. Chez l'autre, seuls les décodeurs du système lisent la photo (`montrable`) et le son ; un document s'écrit sans être ouvert |
| Ouvrir le micro sans geste | le téléphone : permission demandée par le système, et son témoin à l'écran |
| Ouvrir les groupes, les photos ou les vocaux avant leur sortie | personne : la bascule est dans l'app. Elle n'y gagne qu'un écran ; le serveur et les autres la traitent comme toute app |
| Administrer un canal, y lire sans y être admise, apprendre qui l'administre | le serveur pour les droits ; le moteur de chaque abonné, qui refuse une publication ou un avis sans clé d'administrateur ; pour les noms, rien à trouver : elle ne les reçoit pas (`2027-01-01-canaux-design.md` §4) |
| Se donner le nom d'un autre membre | personne : chacun dit son nom. L'écran ajoute « (hors contacts) » à tout membre qui n'est pas un contact ; la demande de contact cherche la clé, pas le nom |
| Envoyer des octets faux au pont | le pont : tout est relu ; au pire elle se ment à elle-même |

## 6. Liste d'attaques (audit du 26 décembre, §6)

1. **App modifiée** : §5.
2. **Serveur malveillant** : rien de neuf ne lui est envoyé. Réponses bornées (2 Mio, la taille attendue pour un segment, 1 Mio par trame : un point de reprise en fait déjà 64 Kio passés), sans redirection ;
   la trame est refusée une fois reçue : `dart:io` ne sait pas la borner avant (un faux serveur peut épuiser la mémoire de l'app, rien de plus) ;
   lues par le moteur seulement. Une heure fausse est l'affaire du moteur (D42-218).
3. **Entrées** : §2. Les fichiers de l'app ont des noms fixes ou dérivés. Seul un document écrit dans Téléchargements garde le nom du
   message, que le moteur refuse s'il n'est pas déjà nettoyé (`nettoyer_nom` : ni `/`, ni `\`, ni inversion de sens) ; il n'écrase rien. Sa sorte
   (`mime`), dite par l'autre, n'est pas donnée au système.
4. **Droits** : session vérifiée par le serveur à chaque requête ; passkey redemandée pour la clé de récupération et le code
   d'un téléphone.
5. **Répétition** : une cérémonie à la fois, journal compacté, réessais espacés.
6. **Affichage** : texte brut ; le moteur a déjà retiré les caractères invisibles et de contrôle.
7. **Traces** : §3 ; `print` interdit dans `lib` par la CI ; aucun type du pont n'a de `Debug`.
8. **Fin** : §4, « Se déconnecter » ; compte supprimé ou ordre « effacer » du serveur : tout ce qui est au compte s'efface, pièces comprises.
9. **Essais** : un par réponse ; la conversation de bout en bout tourne contre le vrai serveur, puis ses fichiers et ceux du
   téléphone sont fouillés.

## 7. Groupes (1er janvier 2027)

Une seule bascule, `SourceMoteur.ouvre(essais: true)`, fermée dans la vraie app, ouverte dans les essais. Fermée : ni groupe, ni
invitation, ni sondage à l'écran. Ce que l'app suit du moteur :

1. Une ligne `Corps::Invitation { nom, quoi }` est l'une de trois choses. `nom` est celui du groupe, ou du candidat pour `Candidat`.
   - `Recue { s_conv, acces }` : « Accepter » envoie `EntrerGroupe` avec les **deux** valeurs ; sans `acces`, le serveur refuse. Puis la
     ligne s'efface.
   - `Proposee { groupe }` : « Accepter » est `Acte::Accepter` ; l'entrée se fait seule quand un administrateur admet.
   - `Candidat { ik, acces }` : un administrateur envoie `Gerer { Admettre { ik, acces, par } }`, `par` est l'auteur de la ligne.
   - Refuser, c'est effacer la ligne ici ; personne n'en est averti.
2. Un membre qui n'administre pas envoie le même `Inviter` : il devient une proposition (`Conversations::proposes`).
3. `s_conv` et `acces` restent côté Rust : l'écran répond par l'identifiant de la ligne. Ils ne vont dans aucune vue ni aucune erreur.
4. Écrire, répondre, réagir, joindre : les demandes de la discussion à deux, avec l'identifiant du groupe ; chaque ligne porte son
   `auteur`. « Vu » veut dire par tous les présents, et ne se montre pas si l'un d'eux coupe ses accusés. Seul l'auteur supprime pour tous.
5. Épingle : la mienne (`epingle`) et la dernière d'un autre membre (`epingle_autre`, `epingle_de`) ; sa fin dans la ligne (`epingle`, ms). Texte seulement.
6. Photo du groupe : administrateurs seulement, JPEG ou WebP de 7 500 octets au plus, décodée par `montrable` avant d'être montrée.
7. Membre hors contacts : `ChercherMembre` par sa clé, puis demande ordinaire ; introuvable ou autre clé : rien ne part, et sa fiche
   propose de nouveau de l'ajouter.
8. Vote caché : avant la fin, le moteur ne rend que le nombre de votants et ma voix.
9. Dernier administrateur parti : le moteur désigne son successeur, le même pour tous.

Lien d'un groupe (1er janvier 2027, `2027-01-01-membres-et-lien-de-groupe-design.md`) : dans l'app, groupes encore fermés au public.

1. `compte.groupes[]` : `membres_invitent` et `accord` ; aux administrateurs, `lien` (22 caractères, à mettre après `shhgone.com/g#`), `fin_lien`
   (heures depuis 1970, 0 : sans fin ; passée, le lien ne marche plus) et `demandes` (`qui`, `ik`, `pseudo` vide si l'annuaire ne l'a pas
   signé depuis 30 jours, `photo`). Photo d'une demande : `photo_de_groupe { ik, qui }`.
2. `compte.entrees[]` (`ik`, `nom`) : nos demandes qui attendent. Une entrée qui disparaît sans que le groupe arrive a été refusée ou a fini.
3. Demandes : `lien_groupe { ik, jours: 0|1|7|30, neuf }` (`neuf` : nouvelle adresse), `couper_groupe { ik }`, `repondre_groupe { ik, qui, oui }`,
   `ouvrir_groupe { lien }` (rend `ik`, `nom`, avant de demander), `demander_groupe { lien }`, `membres_invitent { ik, oui }`, `accord_groupe { ik, oui }`.
   Erreurs : `absent` (ce lien ne marche plus), `limite` (groupe ou file pleins), `deja` (déjà membre), `reseau`. Le nouveau lien se lit dans la vue.

Membre hors contacts (même conception, §1) : dans l'app, groupes encore fermés au public.

1. Écrire : `ajouter_membre { groupe, ik, message, hors: true }`. Sans `hors`, c'est un ajout ordinaire.
2. Reçue : `demandes[].groupes`, les groupes communs. Vide, c'est une demande ordinaire ; sinon, elle se montre en discussion.
3. Répondre : `repondre_demande { depot }`, puis écrire une fois la discussion ouverte. « Ajouter » avant de répondre : `accepter`.
4. `compte.contacts[]` : `hors` et, s'il est vrai, `groupes`. Ni appel ni place parmi les contacts tant qu'il l'est. « Ajouter » : `ajouter_contact { ik }`.

Canaux (1er janvier 2027, `2027-01-01-canaux-design.md`) : le pont les connaît, aucun écran ne s'en sert encore.

1. `compte.canaux` : nom, photo (empreinte), durée, nombre de membres, `entre`, `suspendu`, `alerte`. Aux administrateurs seulement : `lien`,
   `demandes`, et `liste` pour le seul canal demandé par `membres_canal` (sans `ik` : l'écran est quitté).
2. Demandes : `creer_canal`, `lien_canal`, `ouvrir_canal` (le nom, avant de demander), `entrer_canal`, `admettre_canal`, `membres_canal`,
   `fermer_canal`. `retirer`, `nommer`, `renommer_groupe`, `minuteur_groupe`, `photo_groupe`, `quitter` et tout ce qui écrit dans une
   discussion servent aussi aux canaux ; `qui` y est le numéro du membre dans le canal, jamais son compte.
3. Ligne : `auteur` est la clé d'un administrateur, propre au canal. Seul un administrateur la relie à un nom, par `cle` dans `liste`.
   `totaux` et `sondage.voix` : des nombres. Jamais « vu ».
4. `dernier` : le dernier administrateur nomme quelqu'un avant de partir, ou ferme le canal.
5. Aucun texte ne promet que le serveur ne peut jamais savoir qui publie : ce serait faux (conception des canaux §5).

`depuis`, chez le compte et chaque contact : mois de création de l'identité, « 2027-01 », attesté par le serveur ; absent : inconnu ou jetable.

Mes notes (D42-303) : `garder_en_haut {ik, id, oui}`, `lister {id?, texte, coches}` (sans `id`, une note neuve ; `texte` : un titre, vide ou non, puis une
ligne par case), `cocher {ik, id, rang, oui}` (`ik` : celui des notes). Chaque ligne dit `garde` (née d'une épingle), `haut` et `coches`.

## 7 bis. Identités ajoutées (D42-303)

La conception est dans `2026-12-25-identites-design.md` ; ici, ce que fait le pont. Fermées au public (`Fonction.identites`, essais seulement).

- La tête garde pour chaque identité, à part : discussions regardées, discussions cachées, blocages en attente, brouillons, favoris, catégories,
  notes et fiches des groupes. Seuls les réglages de l'app (`reglages`) sont communs. Sur le disque, les noms commencent par `i/<identité>/`,
  sous la même étiquette : le nombre d'enregistrements se voit, pas à qui ils sont.
- Chaque demande de l'écran porte `soi`, l'identité sous laquelle elle a commencé : une réponse tardive ne range ni n'envoie rien sous une autre.
- Réseau : chaque identité ajoutée a ses propres clients HTTP (`a_part`), jamais la session du compte. Elle a aussi sa clé de puce, effacée
  avec elle, à la déconnexion et à la suppression du compte.
- Le nom de compte est tiré au hasard par le pont (10 signes). L'écran ne demande que le nom affiché.
- Hors ligne, ses messages gardés se lisent ; rien n'arrive, et ce qui s'écrit attend.
- Un appel sonne quelle que soit l'identité montrée : l'écran passe à celle qui est appelée, et y reste tant que l'appel dure. Le média redit
  `identite` avec `ik` et `paire`.

| Ce que peut tenter une app modifiée | Qui l'en empêche |
|---|---|
| Relier deux identités par une requête | l'app d'origine seulement : rien dans une requête d'identité ajoutée ne nomme le compte. Une app remplacée peut le dire, elle trahit alors la personne qui l'utilise |
| Créer plus d'identités que permis, les prolonger sans fin | le serveur : jeton à la création, une prolongation (D42-299). Il ne sait pas combien un même compte en a, le coffre si |
| Lire ou écrire au nom d'une identité qui n'est pas la sienne | le serveur et les boîtes : la clé manque |

Limites : le serveur peut rapprocher deux identités par l'adresse IP et l'heure de connexion ; que Dart ne reprenne pas un ticket TLS d'un
client à l'autre n'est pas vérifié ; qui tient le téléphone déverrouillé voit qu'elles sont au même compte.

## 8. Limites

- Pas encore branchés (`app/lib/hote/sans_moteur.dart`, liste exacte) : messages protégés,
  appels, Moments, carte, signalement (celui d'une publication de canal compris), changement de nom, écrans des canaux ;
  dans les groupes, lien d'invitation, groupe à durée, noms de compte cachés.
- Groupes : le nom d'un membre parti n'est plus connu après son départ, ses messages restants sont signés « Ancien membre », sauf contact.
  Choisir une photo de groupe attend le code natif : le pont la pose, aucun bouton ne la propose.
- Pièces jointes : photo, vocal et document reçu marchent jusqu'au vrai serveur (§9), derrière la bascule des essais : le serveur de
  production les refuse encore (`SHH_FICHIERS=0`). Manquent l'appareil photo, la vidéo, le choix d'un document à envoyer, la vue
  unique. Une photo ou un son de plus de 32 Mio ne s'ouvre pas dans l'app ; un document n'a pas cette limite.
- Vérification d'identité : « On s'est parlé » retient la clé du téléphone d'où l'autre a écrit en dernier ; rien écrit, rien à
  retenir, et l'écran le dit. La clé du visage, le scan en personne et « C'est bien toi ? » ne sont pas branchés. Une voix reconnue
  prouve la personne, pas la clé (D42-196).
- QR code : dessiné par l'app (`commun/qr.dart`, une centaine de lignes, sans bibliothèque) : une seule version (9), correction H, masque 0, parce que toutes
  les invitations ont la même longueur ; comparé case pour case à un autre encodeur. Ajouter quelqu'un, c'est une demande au moteur : le serveur dit si le nom
  ou le lien existe, compte les recherches (jetons) et use le lien ; une app modifiée n'y gagne rien.
- Message pas parti : refusé par le serveur (ou avant lui), il porte un point d'exclamation et se renvoie. Tant qu'il peut encore partir
  seul (réseau, boîte pleine, conversation à reprendre), c'est l'horloge, sans renvoi : il arriverait deux fois.
- Compte supprimé, ici ou ailleurs (D42-236) : plus rien à l'écran tout de suite ; ses derniers messages sont scellés (10 s au plus), tout ce
  que le téléphone gardait est effacé d'un bloc, puis ils partent, 7 jours au plus, aussi après un arrêt de l'app et pendant qu'un autre
  compte s'ouvre. Le nouveau compte garde alors la même clé `veille`, seule à lire l'enregistrement `depart`. Une app modifiée peut ne rien
  effacer chez les autres : elle ne fait que garder ce que la personne a écrit, jamais effacer ce qu'un autre a écrit. Limites : un contact qui nous a
  bloqués ou que nous avons bloqué garde les messages jusqu'à leur heure ; clé du contenu oubliée (24 h sans réseau, D42-251), rien ne part.
- App ouverte sans réseau : une demande qui a besoin du serveur est refusée « reseau », jamais laissée sans réponse. Bloquer vaut tout de
  suite : gardé sur l'appareil (`a_bloquer`), caché à l'écran, puis envoyé au serveur avant toute autre demande à l'ouverture suivante des
  conversations. Limite : tant que le réseau n'est pas revenu, la boîte reste ouverte sur le serveur, et un autre téléphone n'en sait rien.
- Compte banni (D42-286) : la connexion par passkey ou par clé répond « banni » et la vue porte `banni` (`numero`, `motif` de 1 à 10, `efface`,
  `pseudo` si le coffre s'ouvre). Sur le téléphone qui gardait le compte, ce qu'il garde s'ouvre quand même. Rien n'en est écrit sur le
  disque.
- `compte.seul` : le serveur a dit que le compte n'existe plus ; `compte.session_finie` : il faut se reconnecter. Une passkey retirée d'un
  compte qui existe encore donne la même réponse qu'un compte effacé : le serveur ne les distingue pas, exprès.
- Réglages : le verrou, les accusés de lecture et la recherche suivent la personne (coffres) ; les autres restent sur
  l'appareil, le coffre n'a pas de place pour eux.
- Clé de récupération : copiée ou notée, un groupe tiré au hasard se retape avant d'entrer (D42-280).
- Une copie de tout l'ancien dossier remise à la place du nouveau n'est pas vue par le pont : MLS et les numéros des coffres le
  rattrapent en partie. Il faut déjà tenir le téléphone déverrouillé.
- Le ménage app fermée (D42-227) demande une tâche de fond d'iOS et d'Android : à faire avec elles. D'ici là, ce qui est échu
  part à l'ouverture, avant de se montrer.
- Passkey sur Android : gestionnaire du système depuis Android 14 ; avant, celui de Google par `androidx.credentials` (revue
  `../revues/2027-01-01-revue-androidx-credentials.md`). Sans les services de Google, ou avec d'anciens, pas de passkey, ou une passkey qui
  n'ouvre pas les données : la clé de récupération les ouvre.

## 9. Photos, vocaux, documents (1er janvier 2027)

Code natif sans bibliothèque (`Medias.kt`, `Medias.swift`, interface `lib/hote/medias.dart`).

- **Photo** : le sélecteur du système ne donne que celle qui est choisie ; aucune permission, aucun accès à la photothèque. Elle est
  redessinée en JPEG de 2 048 points au plus, qualité 85 : ni lieu, ni date, ni appareil. Sur Android, le sélecteur est une autre app :
  avec un verrou « Immédiat », la photo attend que la porte se rouvre, et ne part que du même compte.
- **Photo de profil** : `photo_profil { taille }`, la photo (64 Kio au plus, 32 Kio pour une identité ajoutée) puis la même en petit (7 500 octets
  au plus) dans les mêmes octets ; sans octets, elle est retirée. Le moteur vérifie les deux (`traces`, `plein`). `compte.photo` et
  `contacts[].photo` sont des empreintes : l'écran demande `photo_de { ik }` (sans `ik` : la sienne) quand elles changent.
- **Vocal** : AAC mono, 24 kHz, 32 kbit/s, en trames ADTS (aucun en-tête, donc ni date ni version du système). Une pause ferme vraiment le
  micro ; chaque reprise est un bout de plus, et deux bouts à la suite font un seul son. Quitter l'app met en pause. Sur Android, le son
  n'a jamais de nom sur le disque ; sur iPhone, un fichier temporaire protégé, effacé à la pause. Il s'écoute depuis la mémoire.
- **Gros fichier** (plus de 52,4 Mo) : jamais copié ici, lu et écrit à sa place (`2027-01-01-gros-fichiers-et-espace-design.md` §5).
- **Document** (D42-257) : écrit segment par segment (4 Mio), visible une fois entier, effacé sinon. Android : Téléchargements ; avant
  Android 10, la permission est demandée. iPhone : le système demande une fois un dossier, l'app garde l'autorisation ; refus : dossier
  Shhgone de l'app Fichiers. Un iPhone ne laisse pas proposer Téléchargements d'avance : la personne doit y aller elle-même.
- **Limites** : l'onde d'un vocal n'est pas dans le message, ses barres sont égales chez les deux (proposé : l'ajouter au format, 30
  valeurs). L'app relancée ne sait plus qu'un document a été écrit et repropose « Télécharger » tant que son message est là. iPhone tué
  pendant un vocal : le fichier temporaire reste, illisible téléphone verrouillé, jusqu'au vocal suivant.
