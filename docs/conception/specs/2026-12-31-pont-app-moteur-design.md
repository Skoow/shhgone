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
`deja`, `abandon`, `limite`, `code`, `stockage`, `interne`. Ni texte du serveur, ni contenu, ni identifiant : ces mots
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
  enregistrement déplacé, rejoué sous un autre nom ou venu d'un autre compte ne s'ouvre pas.
- **Fichier** : un journal d'écritures. Un lot est entier ou absent (longueur et somme de contrôle) : une coupure ne laisse
  jamais un demi-état. Un seul processus à la fois (verrou). Ce qui est remplacé ou effacé quitte le fichier à la
  compaction : à l'ouverture, en quittant l'app, et 5 s après le dernier effacement.
- **Pièces jointes** : à part du journal, un dossier par pièce et un fichier scellé par segment de 4 Mio, liés à la pièce et à
  leur place. Le fichier choisi est d'abord scellé en entier ici, puis envoyé d'ici : le changer ou l'effacer ensuite ne casse
  rien. Les segments voyagent sur des connexions à part, sans session. Une pièce que plus aucun message ne nomme quitte le disque
  avec lui, et à l'ouverture si l'app a été tuée entre-temps.
- **Gardé avant envoyé** : les actions sont faites dans l'ordre ; ce qui suit un rangement attend la réponse du moteur, que
  le moteur n'a qu'une fois le lot synchronisé sur le disque. Un rangement raté est dit, jamais supposé réussi.
- **« Se déconnecter »** : fichier effacé, trousseau vidé, puis le serveur. La clé de la puce reste (D42-119).

## 5. App modifiée

| Ce qu'elle peut tenter | Qui l'en empêche |
|---|---|
| Sauter le verrou, lire les messages gardés | personne : elle est sur ce téléphone, déverrouillé, avec le trousseau. Le verrou protège de la personne qui a le téléphone en main, pas d'une app remplacée |
| Garder un message effacé, taire une capture | personne chez elle ; écrit dans la conception de la messagerie |
| Écrire à qui ne l'a pas acceptée, inonder | le serveur : jetons, boîte à deux, limites |
| Agir sans session, garder une session retirée | le serveur, à chaque requête |
| Envoyer des octets faux au pont | le pont : tout est relu ; au pire elle se ment à elle-même |

## 6. Liste d'attaques (audit du 26 décembre, §6)

1. **App modifiée** : §5.
2. **Serveur malveillant** : rien de neuf ne lui est envoyé. Réponses bornées (2 Mio, la taille attendue pour un segment, 1 Mio par trame : un point de reprise en fait déjà 64 Kio passés), sans redirection ;
   la trame est refusée une fois reçue : `dart:io` ne sait pas la borner avant (un faux serveur peut épuiser la mémoire de l'app, rien de plus) ;
   lues par le moteur seulement. Une heure fausse est l'affaire du moteur (D42-218).
3. **Entrées** : §2. Aucun nom de fichier ne vient d'un message : un seul fichier, à un nom fixe.
4. **Droits** : session vérifiée par le serveur à chaque requête ; passkey redemandée pour la clé de récupération et le code
   d'un téléphone.
5. **Répétition** : une cérémonie à la fois, journal compacté, réessais espacés.
6. **Affichage** : texte brut ; le moteur a déjà retiré les caractères invisibles et de contrôle.
7. **Traces** : §3 ; `print` interdit dans `lib` par la CI ; aucun type du pont n'a de `Debug`.
8. **Fin** : §4, « Se déconnecter » ; ordre « effacer » du serveur, de même.
9. **Essais** : un par réponse ; la conversation de bout en bout tourne contre le vrai serveur, puis ses fichiers et ceux du
   téléphone sont fouillés.

## 7. Limites

- Pas encore branchés (`app/lib/hote/sans_moteur.dart`, liste exacte) : groupes, choix d'une pièce jointe, sondages, messages protégés,
  appels, Moments, carte, identités ajoutées, signalement, changement de nom.
- Pièces jointes : envoi, réception et effacement marchent jusqu'au vrai serveur, et une photo reçue se montre. Aucun bouton ne
  les propose : il manque le code natif (choisir une photo, prendre un son, écrire dans Téléchargements), et le serveur de
  production les refuse (`SHH_FICHIERS=0`). Avant de brancher le choix d'une photo, elle doit être redessinée sur le téléphone :
  telle quelle, elle porte le lieu et l'appareil. Une pièce de plus de 32 Mio ne s'ouvre pas dans l'app.
- Vérification d'identité : « On s'est parlé » retient la clé du téléphone d'où l'autre a écrit en dernier ; rien écrit, rien à
  retenir, et l'écran le dit. La clé du visage, le scan en personne et « C'est bien toi ? » ne sont pas branchés. Une voix reconnue
  prouve la personne, pas la clé (D42-196).
- QR code : dessiné par l'app (`commun/qr.dart`, une centaine de lignes, sans bibliothèque) : une seule version (9), correction H, masque 0, parce que toutes
  les invitations ont la même longueur ; comparé case pour case à un autre encodeur. Ajouter quelqu'un, c'est une demande au moteur : le serveur dit si le nom
  ou le lien existe, compte les recherches (jetons) et use le lien ; une app modifiée n'y gagne rien.
- Message pas parti : refusé par le serveur (ou avant lui), il porte un point d'exclamation et se renvoie. Tant qu'il peut encore partir
  seul (réseau, boîte pleine, conversation à reprendre), c'est l'horloge, sans renvoi : il arriverait deux fois.
- Ordre « Supprimer » du serveur (suppression demandée ailleurs) : traité comme un effacement du téléphone.
- Réglages : le verrou, les accusés de lecture et la recherche suivent la personne (coffres) ; les autres restent sur
  l'appareil, le coffre n'a pas de place pour eux.
- La personne ne retape plus un groupe de sa clé de récupération à l'inscription : l'écran n'a que « Je l'ai gardée », le
  pont répond à sa place à la vérification du moteur.

- Une copie de l'ancien fichier remise à la place du nouveau n'est pas vue par le pont : MLS et les numéros des coffres le
  rattrapent en partie. Il faut déjà tenir le téléphone déverrouillé.
- Le ménage app fermée (D42-227) demande une tâche de fond d'iOS et d'Android : à faire avec elles. D'ici là, ce qui est échu
  part à l'ouverture, avant de se montrer.
- Passkey sur Android : interface du système (Android 14 et plus). En dessous, il faudrait la bibliothèque
  `androidx.credentials` et les services de Google : question au propriétaire.
