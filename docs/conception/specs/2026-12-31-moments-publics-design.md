# Moments publics : serveur (D42-280, D42-285, D42-292)

**Fermé par défaut.** Réécrit le 1er janvier 2027 : la version d'avant laissait le serveur lire les images (D42-275). Il ne les lit plus, et la
règle du projet reste sans exception. Un Moment privé n'est pas concerné : il reste un envoi chiffré de bout en bout.

## 1. Ce que le serveur garde

| Élément | Détail |
|---|---|
| Octets | chiffrés par l'app, au format des fichiers de la messagerie ; dossier `moments/` |
| Ligne | identité, numéro (16 octets tirés par l'app), photo ou vidéo, taille, jour, empreinte SHA-256 des octets, signature, fin (à l'heure) |
| Signalements | motif, et une empreinte à clé de qui signale, propre à ce Moment ; ni identité, ni jour |
| Contestation | texte scellé vers la clé du propriétaire, comme pour un blocage |

Ni légende, ni nom de fichier, ni lieu, ni clé, ni heure de publication. Rien n'entre dans une sauvegarde.

**Limite à dire.** Un Moment public peut être ouvert par tous, nous compris : sa clé se déduit de la clé d'identité de l'auteur et du numéro
(HKDF-SHA-256, `ikm` = `ik` ‖ `m`, sel vide, `info` « shhgone/v1/moment-cle » ; puis le format des fichiers), que toute personne qui a cherché son nom connaît. Le serveur n'en a pas besoin et ne la calcule pas ; rien ne l'empêcherait de le faire.

**Même base que l'annuaire** (`comptes.db`) et non une base à part : supprimer l'identité ou bannir le compte efface ses lignes dans la même écriture. Une
coupure entre deux bases ne peut donc pas laisser un Moment sans auteur. La place, elle, est à part (§7).

## 2. Publier

Sans session : l'identité se prouve par sa signature. Le serveur ne relie donc pas les deux profils fixes d'une personne.

1. `POST /api/moments` : l'énoncé du Moment, signé, et un **geste « publier »**, signé à part. Le serveur vérifie, réserve la place et rend un droit d'envoi.
   Le geste n'est jamais montré : l'énoncé signé est lu par tous, et seul il permettrait à un lecteur de remettre en ligne un Moment supprimé.
2. `PUT /api/moments/segments/{n}` : les octets, comme un fichier.
3. Au dernier, les octets doivent avoir l'empreinte signée, sinon tout est effacé. Le Moment devient visible seulement là.

Refusés avant d'écrire : identité inconnue, introuvable (être public et introuvable se contredit) ou **jetable** ; identité bloquée, dès le 1er blocage (relu aussi à la
fin) ; plus de 10 photos ou 10 vidéos ce jour ; photo de plus de 5 Mio, vidéo de plus de 50 Mio (3 min, D42-290) ; place pleine ou fichiers en pause ; pas assez de jetons d'espace (le serveur dit combien il en manque).

**Durée : celle de l'offre** (3, 7 ou 15 jours, D42-294, `server/internal/offres`), jamais lue dans la demande. Le serveur ne connaît encore l'abonnement de personne : 3 jours pour tous. Publier
se fait sans session : il faudra donc un droit anonyme qui dise l'offre sans dire le compte, sinon le deuxième profil serait relié au premier.

## 3. Regarder

- `POST /api/moments/list`, dans une fenêtre de recherche (jeton anonyme) : les Moments visibles d'une identité, leur énoncé signé et un droit de lecture de 6 h. Le serveur ne
  sait pas quel compte regarde. Il pourrait le rapprocher par l'heure et l'adresse, qui ne sont pas écrites.
- `GET /api/moments/segments/{n}` : deux fois la taille du Moment au plus par droit. Aucune adresse publique : un Moment ne sert pas à héberger une image ailleurs.
- L'app vérifie la signature et l'empreinte, puis **redessine** ce qu'elle reçoit : le serveur ne vérifie pas le format, et une app modifiée peut envoyer une image
  qui n'a pas été prise à l'instant.

## 4. Signaler

`POST /api/moments/report`, contre un jeton anonyme « signalement » (3 par jour et par compte, communs avec les personnes) : numéro, motif, signature.

- **Masqué à 10 comptes différents** de 30 jours au moins, sans dossier. Un compte ne compte qu'une fois ; une identité ajoutée ne compte pas, faute de savoir à qui elle
  appartient.
- Six motifs : contenu sexuel (4), violence ou menaces (7), haine ou harcèlement (1), danger pour un enfant (5), photo de moi sans mon accord (8), autre (6). Les
  numéros 1 à 6 sont ceux des personnes ; 7 et 8 n'existent que pour un Moment. Un blocage décidé après l'un d'eux porte « Harcèlement ou menaces » ou « Autre ».
- **« Danger pour un enfant »** : masqué et dossier au premier signalement, quel que soit le compte.
- **« Photo de moi sans mon accord »** : dossier au premier signalement, **sans masquer** ; les suivants s'y comptent. Laissé en ligne, il ne se rouvre pas.
  L'auteur n'en voit rien.
- Même réponse si c'est déjà fait, ou si le Moment n'est plus là. L'auteur ne sait ni qui, ni combien.

```
visible --10 comptes, ou 1 « danger pour un enfant »--> masqué --Laisser en ligne--> visible, plus jamais masqué seul
                                                          └─────Retirer─────> retiré --contestation--> dossier
```

**Dossier** : « danger pour un enfant », ou contestation de l'auteur. Jamais dans un autre cas.

**La photo du dossier est celle que garde le serveur**, avec la signature de l'auteur, et non une copie jointe par l'app de qui signale. Une copie pourrait être truquée
pour accuser quelqu'un ; celle-ci est une preuve. *Écart à signaler* : elle n'est pas scellée une deuxième fois vers la clé du propriétaire. Ce serait sans
effet, puisqu'un Moment public peut être ouvert par tous.

## 5. L'auteur

Trois gestes signés, sans session : `POST /api/moments/mine` (état, motif d'un Moment masqué ou retiré, fin, nombre de vues), `/delete`, `/contest` (une fois, tant que le Moment est masqué ou
retiré).

## 6. Le propriétaire

Panneau, rubrique Modération, « Moments » : les 50 premiers dossiers et leur nombre en tout : danger pour un enfant, puis les Moments masqués ou contestés, puis ceux encore en ligne. « Laisser en ligne », « Retirer », « Retirer et bloquer » (l'auteur
passe au niveau suivant de l'échelle), « Télécharger » (énoncé, signature, contestation scellée et octets encore chiffrés). L'image n'est **jamais** montrée dans le panneau.
20 décisions par heure, avec les blocages.

## 7. Effacement et place

- À la fin, à la suppression, au bannissement : la ligne d'abord (plus rien n'est servi, les lectures en cours sont coupées), puis le fichier, au plus tard à la minute.
- Envoi jamais fini : 2 heures.
- **Vues** : des ouvertures, pas des personnes ; une par droit de lecture servi. Compté en mémoire, ajouté chaque minute au Moment, effacé avec lui ; ni qui, ni quand.
  Montré à l'auteur seul. Revoir le même Moment compte une fois de plus : l'app garde ce qu'elle a lu. Une app modifiée peut gonfler le nombre, dans la limite de ses recherches.
  Sur un Moment ouvert par une seule personne, l'auteur peut deviner qui.
- **Capture d'une contestation** : une, `capture: true` dans `/contest`, envoyée comme une photo de signalement, ses clés dans le texte scellé ; effacée avec la décision.
- **Dossier ouvert** : gardé jusqu'à la décision, même après la fin ou une suppression par l'auteur, sans être servi. Jamais masqué : 30 jours au plus. **Retiré** : gardé 30 jours, le temps de contester.
  Compte supprimé : tout part. *À valider avec l'avocat*, comme la transmission aux autorités.
- Un quart de `SHH_STORAGE_MAX` au plus, compté à part : des Moments n'empêchent jamais un message ou un fichier de partir par ce plafond.

## 8. Ce que peut faire une app modifiée, et la liste d'attaques (audit du 26 décembre, §6)

| Attaque | Réponse du serveur, et son essai |
|---|---|
| Publier plus, plus gros, bloqué, introuvable, avec une jetable | refusé avant d'écrire (`TestPublierRefus`) ; blocage relu à la fin (`TestBloqueePendantEnvoi`) |
| Envoyer autre chose que ce qui est signé | effacé, jamais visible (`TestEmpreinteFausse`) |
| Republier un Moment supprimé avec l'énoncé lu | geste « publier » exigé (`TestRepublier`) |
| Publier, supprimer ou contester pour un autre | signature de l'identité, présente dans la condition de l'écriture (`TestGestesDUnAutre`) |
| Signaler dix fois ; signaler par ses deux profils | un par personne, l'identité ajoutée ne compte pas (`TestMasquer`) |
| Demander un Moment masqué, échu ou supprimé avec un droit gardé | état relu à chaque segment, lecture en cours coupée (`TestPlusServi`) |
| Noyer le panneau avec « photo de moi sans mon accord » | 3 jetons par jour et par compte, un dossier par Moment, rangé après tous les autres, effacé après 30 jours (`TestPhotoDeMoiNeNoiePas`) |
| Aspirer | 10 recherches par fenêtre, octets comptés par droit (`TestBudget`) |
| Remplir le disque | quota, place réservée, plafond à part, envois abandonnés effacés (`TestPlace`, `TestPurger`) |
| Chemin, SQL, motif inventé | numéro de taille fixe écrit en base64url, paramètres, liste fermée |
| Laisser une trace | « le serveur ne voit rien » : ni clé, ni signature du geste, ni jeton dans la base (`TestMomentsRienVu`) |

**Ce qui reste possible**

- *Moyenne* : **un seul compte, même neuf, masque trois Moments par jour** avec « danger pour un enfant », et ouvre autant de dossiers. C'est la règle voulue ; « Laisser en ligne » les
  rend, et ils ne se masquent plus seuls.
- *Faible* : une photo signalée « de moi sans mon accord » reste en ligne jusqu'à la décision. Beaucoup de faux dossiers de ce motif retardent les vrais, qui sont rangés
  avec eux ; passé 30 jours sans décision, un dossier de ce motif s'efface.
- *Moyenne* : dix comptes de 30 jours masquent un Moment le jour même. L'auteur conteste, le propriétaire tranche.
- *Moyenne* : 10 photos et 10 vidéos font 550 Mio par jour et par identité ; quelques centaines de comptes très actifs rempliraient la place des Moments. À revoir avant l'ouverture.
- Les Moments comptent dans l'espace de 5 Go, avec les fichiers, par des jetons anonymes (`2027-01-01-gros-fichiers-et-espace-design.md` §3).
- *Faible* : republier la même image sous un autre numéro. « Retirer et bloquer » y répond.
- *Faible* : le quota du jour repart à zéro au redémarrage du serveur, comme les autres.
- Ce qu'un téléphone a déjà reçu peut avoir été copié.

## 9. Fermé, et ce qui manque pour ouvrir

`SHH_MOMENTS_PUBLICS` absent ou `0` : dossier non créé, routes inconnues (404), panneau muet. `1` exige `SHH_SIGNALEMENTS=1` et `SHH_FICHIERS=1`.

Fait : un Moment signalé s'ouvre dans le panneau local, au geste « Montrer », une fois la signature de l'auteur vérifiée (D42-296). Moteur fait (§10), pont fait (§11).

Reste : écrans ; « Vu par » (paquets scellés vers l'auteur, 500 au plus : ni route au serveur, ni format) ; durées des
offres (§2 : 3 jours pour tous tant qu'un droit anonyme ne dit pas l'offre) ; clé publique du propriétaire dans l'app, sans laquelle rien ne se conteste ; filtre exigé par Apple et Google pour un contenu public, sans réponse ici puisque personne ne lit les images ; conservation et autorités avec l'avocat ;
registre des traitements et analyse d'impact.

## 10. Le moteur

`engine/messagerie/src/contacts/moments.rs` : publier, regarder, signaler, et les gestes de l'auteur, pour chaque identité. Signatures et fichier dans
`engine/salon/src/moment.rs`.

- **Publier** : l'auteur signe l'empreinte du fichier entier, qui est donc lu deux fois. La clé des morceaux et le bourrage se déduisent de la graine : un segment
  rescellé rend les mêmes octets, et rien n'est gardé entre les deux lectures. Un fichier changé entre-temps est refusé par le serveur.
- **Place** : les Moments d'une identité sont, pour les jetons d'espace, une conversation avec elle-même.
- **Coupure** : la publication attend d'être reprise. Si seule la réponse du dernier segment manquait, la liste de l'auteur le dit. L'app arrêtée, c'est à refaire, et cela compte
  dans les 10 du jour.
- **Regarder** : un Moment mal signé, ou encore servi plus de 17 jours après sa signature, n'est pas montré. L'empreinte se vérifie à la fin : l'app garde le fichier caché
  jusque-là.

| Un serveur menteur | Ce qui l'arrête (essai `moments_publics`) |
|---|---|
| montre un Moment sous un autre nom, ou en change la date | signature de l'auteur |
| ressort un Moment fini | 17 jours au plus ; **avant, rien** |
| change un seul octet du fichier | empreinte signée |
| cache un Moment, ou dit l'auteur absent | **rien** : l'auteur le voit, le lecteur non |

### Ni lieu, ni appareil

L'app redessine la photo ou la vidéo ; le moteur refuse celle qui dit encore d'où elle vient (`Erreur::Traces`, `engine/salon/src/traces.rs`), avant que
rien ne parte. C'est une **liste fermée** : toute partie du fichier qui ne sert pas à l'afficher le fait refuser.

- **Photo** (JPEG ; WebP aussi pour une photo de profil) : profil de couleurs, sens, dimensions et résolution passent. Lieu, marque, modèle, date, logiciel, aperçu, légende, XMP,
  commentaire, seconde image ou octets après la fin : refusés.
- **Vidéo** (MP4) : une piste d'image et une de son. Informations (`udta`, `meta`, `uuid`) et pistes de données, qui portent le lieu image par image, refusées.
  Android en écrit toujours (la version du système) : l'app les remplace par une boîte `free` de même taille, à zéro, sans rien déplacer.
- **Même règle** pour une photo ou une vidéo de conversation, une photo de groupe ou de canal, une photo de profil.
- **Limites** : la date de montage d'une vidéo, que le système écrit toujours, reste ; l'image et le son ne sont pas décodés (un lieu affiché dans l'image, ou caché dans le flux par un
  encodeur, passe). Une app remplacée publie ce qu'elle veut : la règle protège d'une erreur, pas d'elle-même.
- **Un fichier choisi comme document part tel quel**, lieu compris s'il en porte un.

## 11. Le pont

`engine/pont/src/tete/moments.rs`, essais `app/test/hote/moments_test.dart` contre le vrai serveur. Aucun écran : rien n'est ouvert au public.

| Demande | Ce qu'elle donne | Ce qu'elle rend |
|---|---|---|
| `publier_moment` | `sorte` (`photo`, `video`) ; octets, ou `chemin` et `taille` | `m` |
| `reprendre_moment` | rien ; après « reseau » seulement | `m` |
| `moments` | `ik` | `l` : `m`, `sorte`, `fin` (ms) |
| `ouvrir_moment` | `ik`, `m`, listé depuis l'ouverture de l'app ; trois à la fois | octets, une fois vérifiés |
| `mes_moments` | rien | `l` : `m`, `etat` (`visible`, `masque`, `retire`), `motif` (1 à 8), `contestation` (`aucune`, `attend`, `repondue`), `fin` |
| `supprimer_moment` | `m` | rien |
| `signaler_moment` | `m`, `motif` | rien |
| `contester_moment` | `m`, `texte` ; octets : clé publique du propriétaire | rien |

Refus propres : « traces », « plein » (plus de place), « limite » (ceux du jour, ou signalements du jour), « deja » (un autre se publie), « occupe ». Ce qui se publie et ce qui se
regarde reste en mémoire (50 Mio au plus chacun) : rien à effacer du disque, et l'écran ne reçoit rien avant la fin de la vérification.
