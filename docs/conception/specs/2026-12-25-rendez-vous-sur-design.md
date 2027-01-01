# Rendez-vous sûr : conception (25 décembre 2026)

Décision du propriétaire : D42-158 (`2026-12-24-messagerie-decisions-design.md`, « DEC », §9 bis-2). Transport et
messages : `2026-12-14-messagerie-design.md`, « MSG », §7 à §11. Rien n'est codé. Les choix du §13 restent à
trancher ; bornes, textes et formats sont proposés.

**Changé le 1er janvier 2027 (D42-303)** : l'alerte part **2 minutes** après l'heure sans réponse, et non 10. Trois
sonneries : 5 min avant, à l'heure, 1 min après (elle était 5 min après, donc plus tard que l'alerte). La marge est courte :
les fausses alertes seront plus nombreuses qu'avec 10 min, « +30 min » reste en un geste sur la notification. L'alerte ouvre
l'enveloppe et montre la position en direct jusqu'à « Je vais bien » (D42-201, qui remplace la fin du §9) : elle vient du
téléphone ; éteint ou sans réseau, l'ami a la dernière position envoyée, et le dit.

## 1. Ce que ça fait

Sarah part à un rendez-vous. Dans sa discussion avec Inès (menu « + »), elle écrit où et avec qui, ajoute une photo si
elle veut, et choisit une heure de fin. Inès est prévenue tout de suite et répond qu'elle veille, sans voir les détails.
5 min avant l'heure, puis à l'heure, le téléphone de Sarah demande si tout va bien. Sans réponse 2 min après l'heure, ou
sur « Besoin d'aide », Inès est alertée et l'enveloppe s'ouvre pour elle.

Principes :

- **on lance un rendez-vous pour soi seulement** ; aucun message ne permet d'en demander un à quelqu'un ;
- l'alerte part **sans le téléphone de Sarah** : éteint, volé, cassé ou sans réseau, le résultat est le même ;
- le serveur connaît une heure, jamais un lieu, un nom ni une clé en clair ; il ne peut jamais ouvrir seul ;
- **apps seulement** (sonneries du système, app fermée) ; format et serveur communs à iOS et Android.

## 2. La clé de l'enveloppe

L'enveloppe est chiffrée par une clé tirée au hasard, `K_env`. Toute la question est : qui la donne à l'ami, et quand ?

| Forme | Qui a quoi | Téléphone de Sarah éteint | Ami avec une app modifiée | Serveur malveillant seul |
|---|---|---|---|---|
| **A. Capsule scellée** (recommandée) | l'ami a l'enveloppe et `K_ami` ; le serveur a la capsule (`K_env` chiffrée par `K_ami`) et l'heure | l'alerte part, l'enveloppe s'ouvre | ne peut pas ouvrir avant l'heure | n'ouvre rien ; peut retenir la capsule ou la donner trop tôt |
| **B. Rien au serveur** | l'ami a tout ; son app attend l'heure | l'enveloppe s'ouvre, si l'app de l'ami tourne | **ouvre tout de suite** | ne sait rien de particulier |
| **C. Sarah envoie la clé au moment voulu** | l'ami a l'enveloppe ; Sarah garde `K_env` | **rien ne s'ouvre** | ne peut pas ouvrir | peut retenir le message |

**Recommandation : A.** B ne tient pas la décision « les amis ne peuvent pas ouvrir tant que tout va bien ». C échoue
dans le cas qui compte le plus. A respecte la règle du projet **sans exception** : le serveur ne reçoit ni ne garde de
clé en clair, mais 72 octets chiffrés par une clé qu'il n'a pas. Il lui manque aussi l'enveloppe, qui n'existe que dans
un message MLS. Il faudrait l'ami **et** le serveur, ensemble, pour ouvrir avant l'heure (limite du §11).

Écartés aussi : clé remise en clair au serveur (note du 15 décembre, contraire à la règle) ; partage entre plusieurs amis
(« 2 sur 3 ») : bibliothèque de plus, inutilisable avec un seul ami, ouverture bloquée si l'un dort ; chiffrement « à
ouvrir après telle heure » par un service extérieur : tiers et bibliothèque de plus.

Primitives, toutes déjà dans le moteur : XChaCha20-Poly1305 (RustCrypto, comme les messages protégés), SHA-256, hasard du
système. Pour **chaque** ami, tout est tiré à neuf :

- `rdv` (16 octets) : identifiant du message `rdv`, et de la veille au serveur ;
- `K_env`, `K_ami`, `gestion` : 32 octets chacun ; deux nonces de 24 octets ;
- enveloppe = XChaCha20-Poly1305(`K_env`, contenu de 2 048 octets), données liées `"shhgone/v1/rdv/enveloppe"` ‖ `rdv` ;
- capsule = nonce ‖ XChaCha20-Poly1305(`K_ami`, `K_env`), données liées `"shhgone/v1/rdv/capsule"` ‖ `rdv` : 72 octets ;
- `g` = SHA-256(`"shhgone/v1/rdv/gestion"` ‖ `gestion`), seule chose que le serveur garde de `gestion`.

`K_ami` et l'enveloppe partent dans le message `rdv` (MLS). La capsule n'y est **jamais**. `gestion` ne va qu'au serveur :
le jeton d'écriture de la boîte ne suffit pas, car l'ami l'a aussi et pourrait repousser ou annuler la veille.

## 3. Messages (moteur : `engine/salon/src/rdv.rs`, vecteurs `engine/vectors/rdv-v1.json`)

Même enveloppe JSON stricte que `messages_conv.rs` (`v`, `id`, `t`, `e`, `k`). Une version ancienne affiche `"x"` pour
`rdv` et ignore les autres.

| Sorte | Champs | De qui |
|---|---|---|
| `rdv` | `"x"` secours, `"fin"` (u32, secondes Unix), `"ka"` (`K_ami`), `"n"` (nonce), `"c"` (enveloppe), `"piece"` : `null` ou `{"id","palier","taille"}` | Sarah |
| `rdv_veille` | `"cible"`, `"ok"` (vrai : je veille ; faux : je ne peux pas) | l'ami |
| `rdv_plus` | `"cible"`, `"fin"` | Sarah |
| `rdv_aide` | `"cible"`, `"p"` : `null` ou un lot d'un seul point (`trajet.rs`, `ecrire_lot`) | Sarah |
| `rdv_fin` | `"cible"` | Sarah |

- **Contenu de l'enveloppe** : longueur (u16) ‖ JSON `{"x":<texte>,"photo":null|{"r":<graine>,"mime":<type>}}` ‖ zéros
  jusqu'à 2 048 octets. La taille fixe cache la longueur du texte à l'ami ; le tout tient dans `JSON_MAX` (2 752
  caractères en base64url). Un reste non nul est refusé.
- **Photo** : une pièce chiffrée ordinaire, dont la graine est dans l'enveloppe. L'app de l'ami télécharge la pièce,
  illisible, **dès l'arrivée du message**, sans « Télécharger ? » : elle sera là même si le serveur l'a effacée (24 h au
  plus, MSG §9). Elle est réduite avant l'envoi et ses données cachées (lieu, appareil) sont retirées. Dépend du transport
  de fichiers, pas encore codé : la première version peut sortir sans photo.
- `rdv_plus`, `rdv_aide` et `rdv_fin` ne sont acceptés que du **même membre MLS** que le `rdv` visé ; `rdv_veille`, que
  d'un autre membre. `cible` inconnue : ignoré.
- **Hors du minuteur de la discussion.** Le minuteur par défaut est de 1 h : l'enveloppe serait effacée avant l'heure de
  fin. L'état d'un rendez-vous vit dans son propre enregistrement chiffré, avec les durées du §6.

## 4. Serveur (`server/internal/boites/veilles.go`)

Une veille par ami, dans la boîte de sa discussion. Deux demandes et un envoi de plus sur le WebSocket des boîtes :

- **`0x0A` veiller** : id 16 ‖ ecriture 32 ‖ rdv 16 ‖ gestion 32 ‖ délai u32 (secondes) ‖ capsule 72. Inconnue : créée.
  Connue avec le même `g` et la même capsule : seule l'heure change (« +30 min »). Délai 0 : ouverte tout de suite
  (« Besoin d'aide »). Résultat `0x87` : heure d'ouverture u64 ‖ heure du serveur u64.
- **`0x0B` annuler** : id 16 ‖ ecriture 32 ‖ rdv 16 ‖ gestion 32. Veille effacée ; absente : même résultat.
- **`0x89` capsule** : boite 16 ‖ rdv 16 ‖ heure d'ouverture u64 ‖ capsule 72, à tous les abonnés de la boîte (Sarah
  comprise) quand elle s'ouvre, puis à chaque abonnement, **avant les trames** : chez un ami revenu tard, l'alerte passe
  ainsi avant un « Je vais bien » donné après elle. L'app ignore les répétitions.

Règles :

- Le délai est **relatif** : le serveur compte avec sa propre horloge.
- Refus : `gestion` ou capsule différente, délai de plus de 24 h 2 min, plus de 8 veilles non ouvertes par boîte (8) ;
  boîte inconnue (1) ; fermée (9) ; seau vide (4). Nouveau code **10, déjà ouverte** : une veille ouverte ne se repousse
  ni ne s'annule. Sinon, qui tient le téléphone de Sarah retirerait l'alerte avant qu'Inès ait du réseau.
- **Ouverture** : une boucle toutes les 15 s marque les veilles échues, envoie `0x89`, puis réveille les téléphones des
  autres lecteurs. Au démarrage, les veilles échues pendant l'arrêt s'ouvrent aussitôt.
- **Purge** : veille ouverte effacée avec les trames, 7 jours au plus. Boîte fermée ou purgée : ses veilles partent dans
  la même transaction, et la boîte fermée ne réveille personne.

`messagerie.db`, version 3 : table `veilles`(boite 16, clé étrangère en cascade ; rdv 16 ; g 32 ; ouverture, secondes
Unix ; capsule 72 ; ouverte 0 ou 1), clé (boite, rdv), index sur l'heure des non ouvertes ; mêmes contrôles de type et de
taille que les autres tables.

**À savoir** : c'est la première **heure** écrite dans `messagerie.db`, qui ne gardait que des jours. Elle est arrondie à
la minute la plus proche (sauf ouverture immédiate : avec 2 min de marge, arrondir au-dessus en prendrait la moitié). Le commentaire de `base.go` est à corriger.

**Réveil** : même chemin que « Sonner app fermée » (MSG §9), avec une priorité haute. La notification reste vide.

## 5. Déroulé et états

**Lancer.** 1. `0x0A` accepté, l'heure de fin est calculée avec l'heure rendue par le serveur ; 2. message `rdv` déposé.
Tant que les deux accusés ne sont pas là, l'écran dit « Pas encore lancé ». Sans réseau : refus clair, rien n'est mis en
attente. Un échec au 2 annule le 1. Plusieurs amis : la même chose dans chaque discussion ; ils ne se voient pas entre eux.

| Chez Sarah | Événement | Suite |
|---|---|---|
| `lancement` | deux accusés | `en_cours` ; trois sonneries locales posées (fin − 5 min, fin, fin + 1 min) |
| `en_cours` | « +30 min » | `0x0A` (nouveau délai), puis `rdv_plus` ; sonneries reposées |
| `en_cours` | « Je vais bien » | `0x0B`, puis `rdv_fin` ; `fini`, contenu effacé |
| `en_cours` | « Besoin d'aide » | `0x0A` délai 0, puis `rdv_aide` avec la position du moment ; `alerte` |
| `en_cours` | `0x89`, ou refus 10 | `alerte` : « Inès a été alertée à 23:10 » |
| `alerte` | « Je vais bien » | `rdv_fin` ; l'enveloppe déjà ouverte reste chez Inès (§6) |

| Chez Inès | Événement | Suite |
|---|---|---|
| `demande` | « Je veille » / « Je ne peux pas » | `veille` / `refuse` (enveloppe effacée ; à deux, l'app de Sarah envoie `0x0B` ; dans un groupe, la veille continue pour les autres) |
| `demande`, `veille` | `rdv_plus` | nouvelle heure affichée |
| `demande`, `veille` | `rdv_fin` | `fini` : enveloppe, `K_ami` et photo effacées |
| `demande`, `veille` | capsule valable | `alerte` : enveloppe ouverte, app au premier plan sur l'alerte |
| `demande`, `veille` | fin + 7 min, ni capsule ni `rdv_fin` | `sans_nouvelles` : « Pas de nouvelles de Sarah. Appelle-la. » |
| `sans_nouvelles` | capsule / `rdv_fin` | `alerte` / `fini` |
| `alerte` | `rdv_fin` | `alerte` reste, avec « Sarah a dit qu'elle va bien à 23:25 » |
| `fini`, `refuse` | capsule | ignorée |

- `sans_nouvelles` vient d'une **sonnerie locale** posée chez l'ami à la réception, reposée ou retirée à chaque message.
  Elle couvre un serveur en panne ou qui retient la capsule. Son texte est neutre (« Ouvre Shhgone »), car le téléphone
  n'a peut-être pas encore relevé un « Je vais bien ».
- Une capsule arrivée avant son `rdv` attend (8 par boîte, 7 jours). Une capsule qui ne s'ouvre pas : `sans_nouvelles`.
- « Je vais bien » et « +30 min » demandent **Face ID ou le code du téléphone**, même depuis l'écran verrouillé.
  « Besoin d'aide » ne demande rien.

## 6. Bornes

| Quoi | Valeur |
|---|---|
| Durée | 15 min à 12 h au départ ; 24 h au plus avec les prolongations |
| Amis | 5 discussions au plus ; un groupe compte pour une, et tous ses membres reçoivent l'enveloppe |
| Rendez-vous en cours | un seul à la fois par compte |
| Texte | un champ « Où, avec qui ? », 200 caractères et 800 octets au plus ; photo : une |
| Rappels | fin − 5 min, fin, fin + 1 min ; alerte à fin + 2 min (serveur) ; secours chez l'ami à fin + 7 min |
| Chez l'ami, tout va bien | effacé à `rdv_fin` ; à défaut, 24 h après l'heure de fin |
| Chez l'ami, après une alerte | gardé 72 h (comme le trajet), puis effacé ; « Je vais bien » et « Supprimer pour les deux » ne l'effacent pas |
| Chez Sarah | texte et photo gardés chiffrés jusqu'à la fin (pour ajouter un ami), jamais affichés sans Face ID |

Pourquoi garder après une alerte : qui tient le téléphone de Sarah pourrait sinon effacer la seule trace utile à la police.

## 7. Cas difficiles

- **Téléphone éteint, volé ou cassé.** L'alerte part du serveur. Un voleur ne peut ni annuler ni repousser sans Face ID ou
  le code du téléphone. L'app les demande aussi, pendant un rendez-vous, avant de bloquer un ami qui veille, de quitter
  sa discussion ou de supprimer le compte : ces gestes arrêtent la veille (l'ami lit « Sarah ne partage plus son rendez-vous »).
- **Sans réseau à l'heure dite.** Les sonneries locales marchent. « Je vais bien » attend le réseau et l'écran le dit :
  « Pas de réseau. Inès sera alertée à 23:10 si ça ne revient pas. » Si l'alerte est partie, `rdv_fin` suit au retour.
- **Horloge fausse.** Tout est compté en durées (serveur, sonneries), pas en heures. Plus de 2 min d'écart avec l'heure
  rendue par le serveur : l'app affiche l'heure juste et le dit.
- **Téléphone redémarré.** Android annule les alarmes à l'arrêt : l'app les repose au démarrage. iOS : à vérifier.
- **Fausse alerte** (téléphone en silencieux, batterie vide, métro). C'est le défaut attendu le plus fréquent. Trois
  sonneries, « +30 min » en un geste, 2 min de marge, puis des mots justes : « Sarah n'a pas répondu », jamais « Sarah est
  en danger ». L'ami est invité à appeler d'abord.
- **Ami qui ne confirme pas.** L'écran le montre (« Inès n'a pas encore répondu »). Après 10 min sans aucun « Je veille »,
  Sarah reçoit une seule notification et peut ajouter quelqu'un. L'alerte partira quand même vers lui.
- **Ami qui refuse, bloque ou part.** Sarah est prévenue : « Inès ne veille plus ». S'il ne reste personne : « Plus personne
  ne veille ».
- **Ami malveillant, ou plusieurs qui s'entendent** (à plusieurs, ils n'ont rien de plus). Il sait
  qu'il y a un rendez-vous et jusqu'à quand, pas où ni avec qui. Il ne peut ni ouvrir avant l'heure, ni avancer, repousser
  ou annuler la veille. Il peut ne rien faire, ou fermer la boîte (blocage), ce qui se voit.
  Après une alerte, il a tout : choisir quelqu'un de confiance.
- **Sous la contrainte.** Sarah peut être forcée d'appuyer sur « Je vais bien » avec son visage. Pas de code de détresse :
  refusé (DEC §10). L'ami voit l'heure de chaque geste et peut appeler, ou demander « C'est bien toi ? ».
- **« Se déconnecter » et « Tout effacer ».** La veille continue et la confirmation le dit (§13, question 3).

## 8. Notifications (vérifié le 25 décembre 2026 dans la documentation d'Apple et d'Android)

- **iOS** : une notification locale est remise par le système même si l'app ne tourne pas. Le niveau « Time Sensitive »
  passe outre les modes de concentration, et la personne peut le couper. Passer outre le mode silencieux (« Critical »)
  demande une autorisation d'Apple. Une action de notification peut exiger un téléphone déverrouillé
  (`authenticationRequired`) : l'app redemande quand même Face ID.
- **Android** : `setAlarmClock` n'est jamais décalée par le système. Le droit d'alarme exacte (`SCHEDULE_EXACT_ALARM`) est
  refusé par défaut depuis Android 14 : l'app le demande au premier rendez-vous. `USE_EXACT_ALARM`, accordé d'office :
  à vérifier dans les règles de Google Play. `setAlarmClock` se règle à une heure : si l'horloge du téléphone
  change, l'app repose l'alarme.
- **Alerte chez l'ami** : poussée visible, jamais une poussée silencieuse, qu'Apple ne garantit pas.
- Notifications refusées par le téléphone : l'app le dit **avant** de lancer, avec un bouton vers les réglages. Texte sur
  l'écran verrouillé de Sarah : « Tout va bien ? », sans lieu, ni nom, ni « rendez-vous ».

## 9. Écrans (en « tu », sans pavé ; le reste dans le « i »)

- **Création** : « Rendez-vous sûr » ; champ « Où, avec qui ? » ; « Ajouter une photo » ; « Je finis dans » 1 h, 2 h, 3 h,
  5 h, autre ; « Prévenir » Inès, « + » ; bouton « Commencer ».
  « i » : « Inès sait que tu as un rendez-vous, pas où. Si tu ne réponds pas 2 min après l'heure, elle voit tout. Ça ne
  prévient pas les secours. »
- **Bulle de Sarah** : « Jusqu'à 23:00 », « Inès veille » ; « Je vais bien », « +30 min », « Besoin d'aide » (à tenir 1,5 s,
  comme « Appel à l'aide »).
- **Bulle d'Inès** : « Sarah te demande de veiller jusqu'à 23:00 » ; « Je veille », « Je ne peux pas ». Ensuite : « Tu
  veilles jusqu'à 23:00 ». À la fin : « Sarah va bien, 22:48 ».
- **Alerte** : « Sarah n'a pas répondu » ou « Sarah demande de l'aide » ; le texte, la photo, la position s'il y en a une ;
  « Appeler Sarah », « Y aller » (seulement avec une position), « Appeler les secours » (112 dans l'Union européenne ;
  ailleurs, pas de numéro inventé : bouton absent tant que la liste des pays n'est pas vérifiée).

**Écart avec la maquette** (`docs/conception/maquettes/lagon/phares.js`) : elle promet « le lieu et ta position » sans
réponse. Un téléphone éteint ne donne pas sa position ; la suivre toute la soirée coûterait batterie et vie privée. Elle
part donc seulement avec « Besoin d'aide ». Maquette à corriger : ce texte, et le bouton « Besoin d'aide » à ajouter.

## 10. Ce que le serveur voit (à reporter dans MSG §11, un test par ligne)

| Il voit | Il ne voit pas |
|---|---|
| qu'une boîte a une veille, son heure d'ouverture (à la minute, sur disque jusqu'à sa fin), 72 octets scellés | le lieu, la personne, la photo, `K_env`, `K_ami` |
| chaque « +30 min », l'annulation, l'ouverture, et si elle a été demandée tout de suite (en direct, non gardés, sauf l'heure à jour et l'état ouvert, 7 jours au plus) | pourquoi : oubli, batterie vide ou danger |
| quelle connexion pose la veille, donc lequel des lecteurs part ; des veilles posées ensemble dans plusieurs boîtes : qu'elles vont ensemble ; l'adresse IP, en mémoire seulement | quels comptes (mêmes limites que MSG §11 : heure et IP) |
| une pièce chiffrée déposée au même moment, s'il y a une photo | que c'est la photo de l'enveloppe |

Apple ou Google : qu'une notification urgente arrive chez l'ami, et quand ; jamais de qui ni pourquoi.
Fait sensible, à dire dans la politique de confidentialité : « quelqu'un, dans cette conversation, n'a pas répondu à 23:10 ».

## 11. Limites écrites honnêtement

- **L'ami et le serveur ensemble** peuvent ouvrir l'enveloppe avant l'heure. Aucun des deux ne le peut seul.
- **Un serveur malveillant ou en panne** peut ne pas donner la capsule : l'ami n'a alors que « Pas de nouvelles », sans le
  lieu, et seulement si son téléphone est allumé. Une base perdue perd les veilles : `messagerie.db` n'est jamais sauvegardée.
- **L'alerte dépend du téléphone de l'ami** : éteint, sans réseau, en silencieux ou app arrêtée de force, il ne sonne pas.
  D'où le conseil de choisir deux personnes.
- **« Je vais bien » dit seulement** que quelqu'un a déverrouillé ce téléphone et appuyé : sous la contrainte, ou par
  quelqu'un qui connaît le code, il arrête tout.
- **Après une alerte**, une capture ou une app modifiée chez l'ami garde tout.
- **La personne rencontrée** n'a pas donné son accord pour son nom ou sa photo ; ils ne sont lus qu'en cas d'alerte.
- **Pression d'un proche** : l'app ne permet pas de demander un rendez-vous ; de vive voix, elle ne peut pas l'empêcher.
- Ne jamais écrire « tu es en sécurité » ni promettre une intervention.

## 12. Tests

**Moteur** (`rdv.rs`) : vecteurs (contenu, enveloppe, capsule, `g`, cinq sortes) ; un octet changé partout, chaque fois
refusé ; capsule d'un autre `rdv`, contenu trop long, reste non nul, champ en trop refusés ; `rdv_sans_la_capsule` : aucun
message ne contient la capsule, `K_env` ni `gestion` ; `rdv_plus`, `rdv_aide`, `rdv_fin` d'un autre membre ignorés ; tables
du §5 ligne par ligne, messages en double, en désordre, capsule en premier ; l'enveloppe survit à « Dès lu » et à 1 h.

**Serveur** (`veilles_test.go`, `connexion_test.go`, vecteurs `boites-ws-v1.json`) : chaque demande rejouée deux fois ;
`gestion` fausse avec le bon jeton d'écriture ; veille ouverte ni repoussée ni annulée (code 10) ; délai limite, 9e veille ;
`0x89` aux seuls lecteurs abonnés, avant les trames ; ouverture à l'heure (horloge injectée), jamais avant, et après un
redémarrage ; annulation et ouverture en même temps (`-race`) : l'une ou l'autre ; boîte fermée ou purgée sans veille ;
migration 2 vers 3 ; banc de temps de `0x0A` et de la boucle avec 100 000 veilles.

**Bloquant, « le serveur ne voit rien »** (`rdv_serveur_ne_voit_rien`) : un rendez-vous complet, avec alerte, texte et
photo reconnaissables. On relit tout ce que le serveur a reçu, sa base, son journal et ses fichiers. Il ne doit y avoir ni
texte, ni photo, ni `K_env`, ni `K_ami`, en brut, base64url ou hexadécimal, ni `gestion` sur le disque. Avec tout ce que
le serveur garde, ouvrir la capsule échoue.

**Apps**, sur vrais téléphones, app fermée : sonneries à l'heure ; mode silencieux et concentration ; redémarrage ; avion
puis retour ; horloge avancée de 3 h ; Face ID exigé ; captures de chaque écran, téléphone verrouillé compris.

## 13. À trancher par le propriétaire

**Tranché le 26 décembre 2026, partout selon la recommandation** (`2026-12-24-messagerie-decisions-design.md` §13).

1. **Capsule scellée au serveur (forme A)** : d'accord ? Recommandé : oui.
2. **Position** seulement avec « Besoin d'aide », pas sans réponse ? Recommandé : oui (§9).
3. **« Tout effacer » pendant un rendez-vous** : la veille et l'enveloppe chez l'ami restent jusqu'à la fin ? Recommandé :
   oui, sinon un geste sous la contrainte supprime l'alerte. C'est une exception à la définition du 25 décembre.
4. **Enveloppe gardée 72 h chez l'ami après une alerte**, même après « Je vais bien » ? Recommandé : oui.
5. **Une troisième sonnerie** après l'heure, pour réduire les fausses alertes ? Recommandé : oui ; 1 min après depuis D42-303.
6. **Groupe** : le garder, comme dans la maquette ? Recommandé : oui, en écrivant « Tout le groupe verra les détails ».

## 14. Ordre de construction

1. Moteur `rdv.rs`, vecteurs, tests. 2. Serveur : base version 3, trois messages, boucle, banc. 3. `engine/messagerie` :
branchement, états, échéances (`Action::Reveiller`) ; il ignore aujourd'hui `0x89`, type inconnu. 4. Apps : sonneries,
écrans, essais. 5. Photo, avec le transport de fichiers.
