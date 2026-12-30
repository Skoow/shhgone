# Garde-fous : chaque action importante est vérifiée après coup

30 décembre 2026, demandé par le propriétaire (D42-217). État : codé dans le moteur
(`engine/messagerie`, `src/contrats.rs`) ; la partie téléphone (vrai micro, vraie caméra, écran) se code avec les apps, §6.

## 1. L'idée

Une action n'est pas finie parce qu'on l'a demandée, mais parce qu'on a **constaté** son résultat. Chaque action importante a donc un contrat :
ce qui doit être vrai, dans quel délai, et ce que l'app fait seule si ce ne l'est pas. Le même contrat sert deux fois : dans les essais
(vérifié à chaque pas, sur des milliers de parties au hasard) et dans l'app, en vrai, chez la personne.

Trois étages, du plus sûr au plus fin :

1. **Fermé par défaut (le micro et la caméra).** Ils ne restent ouverts que par une permission courte, redonnée sans cesse par l'appel en cours.
   Plus de permission (appel fini, bug, blocage, moteur arrêté) : le téléphone les coupe seul. Oublier de les fermer ne suffit donc plus à les
   laisser ouverts.
2. **Un veilleur.** Il compare deux fois par seconde pendant un appel, puis à chaque changement d'état, ce que le moteur dit et ce que le téléphone fait vraiment. Écart : il
   prend toujours le côté sûr (couper, arrêter la sonnerie, garder le message), jamais l'inverse, puis le dit simplement à l'écran si la personne doit savoir.
3. **Le simulateur.** Deux à trois téléphones, un serveur et un réseau simulés, coupures, pannes et retards au hasard à graine fixe. Les contrats sont
   vérifiés à chaque pas ; un échec se rejoue à l'identique avec son numéro.

Règle d'écriture : une fonction importante nouvelle n'est pas finie sans son contrat, dans le tableau et dans le simulateur.

## 2. Les contrats

| Action | Ce qui doit être vrai | Délai | Sinon, l'app |
|---|---|---|---|
| Raccrocher, refuser, appel fini, coupé ou en erreur | micro et caméra éteints pour de vrai ; plus aucun son d'appel ; un seul son de fin | 1 s | les coupe de force, ferme l'audio du téléphone |
| Appeler | l'autre sonne, ou l'écran dit pourquoi non | 10 s | redit l'appel (toutes les 5 s) ; à 30 s raccroche seule |
| Sonner | s'arrête : décroché, refusé, appelant parti | 30 s, jamais prolongé | arrête la sonnerie, note un seul appel manqué |
| Décrocher | on s'entend, ou l'écran dit « Connexion… » | 10 s | ressonne tant que l'autre appelle ; sinon fin dite |
| L'autre raccroche ou disparaît | l'appel se ferme des deux côtés | tout de suite : sa fin est déposée au serveur, renvoyée jusqu'à l'accusé, redonnée à la reconnexion ; app de l'autre morte : 16 s après la coupure du lien direct, sans présence (23 s au pire dans les essais) | raccroche seule, micro coupé |
| Couper son micro | plus aucun son ne part | tout de suite | raccroche si le téléphone refuse de couper |
| Envoyer | la bulle dit la vérité : en attente, déposé, remis, ou échec | toujours | reste « en attente » ; jamais « déposé » sans réponse du serveur |
| Renvoyer après une coupure | arrive une fois, dans l'ordre, jamais en double | 5 essais, puis signe rouge | garde le message et propose « Réessayer » |
| Recevoir | visible, ou perte dite | dès la connexion | « Un message n'a pas pu être lu » |
| Minuteur, protégé | contenu effacé de l'écran, du téléphone et de la notification | à l'heure dite, sinon à l'ouverture de l'app | efface avant d'afficher quoi que ce soit |
| Supprimer pour nous deux | parti chez les deux | dès que l'autre est en ligne | reste « en cours », jamais « fait » avant l'accusé |
| Enregistrer un vocal, prendre une photo | micro et caméra éteints dès la fin ou en quittant l'écran | 1 s | coupe de force |
| Bloquer | plus rien ne passe : message, appel, demande | à la réponse du serveur | reste « en cours » et réessaie |
| Se déconnecter, tout effacer | plus aucune clé, aucun message, aucun son sur le téléphone | avant l'écran suivant | recommence au prochain démarrage, avant tout |
| Partager sa position | s'arrête à l'heure ou au bouton | 1 s, puis plus aucun envoi | coupe la position du téléphone |
| Vue unique (pas encore codée) | ouverte une fois, puis effacée des deux côtés | à la fermeture de l'écran | efface avant d'afficher quoi que ce soit |
| Groupes (pas encore codés) | un message : reçu par chacun ou perte dite ; un membre retiré ne lit plus rien ; un appel : mêmes contrats qu'à deux | comme à deux | comme à deux |

## 3. Ce que le moteur doit fournir

- Un état unique **« micro et caméra permis »**, jamais déduit par l'écran de plusieurs autres états.
- Le **son à jouer** : aucun, `retour`, `sonnerie`, `occupé`, `fin`. Un seul à la fois.
- Une **permission courte** (3 s, redonnée chaque seconde pendant l'appel, à mesurer sur de vrais téléphones, app en arrière-plan comprise).
- La liste des **écarts** constatés, gardée sur le téléphone seulement : le nom du contrat et l'heure, jamais une personne ni un contenu. Rien n'est
  envoyé tout seul ; la personne peut le joindre à un message d'aide.

## 4. Limites, dites honnêtement

- Un garde-fou réduit les conséquences d'un bug, il ne prouve pas qu'il n'y en a plus.
- Il ne protège pas contre une app modifiée ni contre un téléphone piraté.
- Le simulateur ne connaît ni les vrais micros, ni iOS, ni Android : le voyant du micro du téléphone, un casque, un appel ordinaire qui arrive
  pendant un appel Shhgone se vérifient sur de vrais appareils (`docs/suivi/essais-appels.md`).
- Écarté : compter les écarts chez tous les utilisateurs. Utile, mais ce serait un suivi.

## 5. Avant chaque version

1. Simulateur long (milliers de parties) et tous les contrats verts. 2. La liste ci-dessus faite à la main sur un iPhone et un Android. 3. Version d'essai
à un petit groupe (TestFlight, test fermé de Google). 4. Sortie par paliers sur les deux magasins, arrêtée au premier défaut sérieux.

## 6. Ce qui est codé, ce qui reste aux apps

### Dans le moteur (30 décembre 2026)

| Contrat | Vérifié | Réaction |
|---|---|---|
| Raccrocher, couper le micro, couper la caméra, son joué | à chaque `Constat` du téléphone | `Couper` tout de suite ; `Couper` de force après 1 s et écart noté ; micro coupé par la personne et toujours ouvert 1 s plus tard : raccroche |
| Sonner et appeler 30 s au plus, entrer 60 s au plus, seul 60 s au plus | à chaque événement, même si le réveil du téléphone ne vient jamais | l'appel est oublié, l'appel manqué dit, écart noté |
| Cohérence des appels (son, permission et état disent la même chose, un seul appel à la fois) | à chaque événement | écart noté |
| Envoyer, minuteur, supprimer, bloquer | à chaque retour au premier plan | écart noté : l'état sûr est déjà celui que la machine refait |
| Se déconnecter (la machine ne garde rien) | dans les essais | |
| Renvoyer (une fois, dans l'ordre), recevoir (visible ou perte dite), supprimé des deux côtés | dans les essais seulement : il faut les deux téléphones (`tests/croises.rs`) | |

Preuve : chacun des douze contrats de `contrats.rs` a été vu rouge en abîmant le code qu'il surveille (micro pas lâché, bail gardé, sonnerie, attente ou
entrée trop longue, minuterie en retard, message revenu, blocage laissé à moitié, mémoire gardée après « Se déconnecter »…), puis le code remis.

La machine ne connaît pas la position partagée : son contrat se code avec elle. Le vocal et la photo sont entièrement dans l'app (ci-dessous).

### Le contrat exact du code Flutter

1. **Horloge.** Celle donnée à la machine (`Moment::t`) et celle qui compare `jusqu_a` sont la même, monotone, et avancent téléphone en veille :
   `mach_continuous_time` sur iOS, `SystemClock.elapsedRealtime` sur Android ; jamais `Stopwatch` de Dart ni `mach_absolute_time`, qui s'arrêtent en veille.
   **Heure du serveur** (D42-218) : `Moment::date_ms` est l'en-tête `Date` de la dernière réponse du serveur depuis le lancement (HTTP et ouverture du WebSocket,
   sans cache HTTP), donnée à chaque événement, dès celui que porte cette réponse. L'horloge murale du téléphone ne sert nulle part : l'écran lit les heures par
   `App::heure(t)`. `Ouverte { SansHeure }` : aucune réponse encore et téléphone redémarré, refaire `Ouvrir` après la première.
   **Sans réseau après une relance** : garder `HorsLigne { octets }` chiffré par le trousseau, à la place du précédent, le rendre par
   `Ouverture::hors_ligne`, l'effacer avec « Se déconnecter ». `Ouverture::demarrage` : `kern.bootsessionuuid` sur iOS (à confirmer sur un vrai
   iPhone), `Settings.Global.BOOT_COUNT` sur Android, sinon `None` ; jamais l'heure du démarrage, qui suit l'horloge murale. Dès `Ouvrir`, si
   `App::discussions()` rend les fils, les montrer, même si `Ouverte` finit en erreur ; noms par `App::nom_garde(ik)`. Le verrou suit la copie
   du réglage gardée sur l'appareil ; absente, demander Face ID, l'empreinte ou le code avant de montrer. Au retour du réseau, refaire `Ouvrir`, puis
   `OuvrirIdentite` avec les enregistrements relus. `GestePerdu { id, geste }` : dire « Modification (ou réaction) pas envoyée » sur le message.
2. **Bail.** `Permis { jusqu_a: Some(t) }` remplace le bail d'avant.
   - **À l'échéance** (`t` passé sans bail neuf) : un minuteur natif, qui ne dépend ni du moteur ni du fil de l'écran, coupe le son et l'image : le micro reste
     tenu mais muet, la caméra éteinte. Le bail suivant les rend, dans l'état que la personne avait choisi. Un moteur en retard de quelques secondes donne un court
     silence, jamais un appel perdu.
   - **À l'ordre final** seulement, l'app lâche le micro et la caméra : `Lacher { essai }`, ou `Permis { jusqu_a: None }`. Moteur arrêté, en erreur ou en
     panique : pareil, tout de suite.
   - **Ouverture.** Aucun micro d'appel n'est demandé sans bail. Un micro qui finit de s'ouvrir après l'échéance reste muet et est rendu au moteur
     (`Media`), qui redonne un bail ou répond `Lacher` ; après un ordre final, il est lâché aussitôt.
   - Essais côté moteur : `bail_echu_puis_redonne_l_appel_continue`, `permission_du_micro_un_bail_court_redonne_tant_que_l_appel_vit` (`tests/appels.rs`).
   - Le seul calcul long du moteur est le code d'un message protégé (Argon2id, 64 Mio, 3 passes, réglages fixes, jamais lus dans le message) : 0,14 s mesurée
     sur la machine de développement. Le bail est redonné 2 s avant son échéance : il faudrait un téléphone quatorze fois plus lent pour un court silence. À
     mesurer sur un vrai téléphone d'entrée de gamme.
3. **Constat.** `Evenement::Constat { micro, camera, son }` : ce que le système dit, jamais ce que l'app croit avoir demandé. `Ferme` : l'app ne tient plus le
   micro ; `Muet` : tenu, aucun son ne part ; `Ouvert` sinon. Mesuré une fois toutes les actions reçues finies. Envoyé deux fois par seconde tant qu'un appel est
   connu, qu'un micro ou une caméra est pris ou qu'un son d'appel est joué, et à chacun de ces changements ; aussi avant l'ouverture du compte et après
   « Se déconnecter ». Un vocal ou une photo en cours n'est pas un micro d'appel : il n'est pas dit ici, et l'app applique elle-même son contrat (coupé dès
   la fin ou en quittant l'écran, de force après 1 s).
4. **`Couper { micro, camera, son, force }`.** À refaire sans danger autant de fois qu'il arrive. `force` : rendre l'appareil au système (piste arrêtée, capture
   libérée, session audio désactivée), même si l'app pense l'avoir déjà fait. `Lacher` et `Son(None)` se répètent sans danger aussi.
5. **`Ecarts { octets }`.** Rangés chiffrés sur l'appareil, à la place des précédents, rendus à l'ouverture (`Ouverture::ecarts`), effacés par « Se déconnecter »
   avec le reste. Jamais envoyés ; la personne peut les joindre à un message d'aide (`App::ecarts()`).
6. **Raccrocher.** `Paire::Fermer` ferme la connexion WebRTC aussitôt (`close()`), sans attendre que la fin soit accusée : c'est le deuxième chemin,
   l'autre voit le lien tomber sans passer par le serveur (à mesurer sur de vrais téléphones). Chaque changement d'état de la connexion est rendu par `Lien`, tout de suite : `disconnected` → `Coupe`, `failed` → `Echec`,
   `closed` → `Ferme` ; c'est ce qui fait raccrocher quand l'app de l'autre est morte. L'app ne raccroche jamais d'elle-même sur ces états.
7. **`Manque`.** Une ligne d'appel manqué de plus.
8. **Identités.** `OuvrirIdentite` seulement après `Ouverte { Ok }` ; avant, la machine le refuse. Toute demande en attente finit par une réponse, même si
   l'identité est supprimée ou mise hors ligne entre-temps.

### Défauts trouvés en écrivant les contrats, corrigés

- Message rechiffré : dit « déposé » alors qu'il attendait encore, et son dépôt restait au serveur après « supprimer pour nous deux ».
- Blocage écrit au coffre dont la réponse s'était perdue : la conversation restait utilisable jusqu'au premier plan suivant.
- Acceptation dont l'écriture sur l'appareil rate une fois : contact sans conversation, l'autre jamais prévenu avant de relancer l'app.
- Identité ouverte avant le compte : ses messages n'avaient pas de discussion où arriver.
- Identité supprimée ou mise hors ligne : ce qu'on venait de lui demander n'avait jamais de réponse.
- Ligne « pas vu » dont le jour de plus était déjà passé : encore là jusqu'au réveil suivant.
- Puce du téléphone qui ne répond jamais à une demande de signature : plus aucun message de la discussion ne partait. Le message part après 10 s, la
  signature suit dès qu'elle vient.
- Message gardé dont l'état d'envoi est perdu ou illisible sur l'appareil : « en attente » pour toujours. Il est dit « échec », avec « Renvoyer ».
- « Se déconnecter » pendant un appel ou une reconnaissance : des identifiants de contacts restaient en mémoire, et le contrat ne le voyait pas.
- Horloge du téléphone en avance de plus d'une heure : l'appel ne sonnait pas, sans rien dire. Elle ne compte plus (D42-218) ; une sonnerie retenue plus d'une
  minute par le serveur ne sonne pas, mais l'appel manqué est dit.
- Identité supprimée ou finie alors que le contact avait changé deux fois de clés : son « Conversation terminée » était illisible. Le moteur relit d'abord les
  conversations si le serveur répond (10 s au plus).
