# Garde-fous : chaque action importante est vérifiée après coup

30 décembre 2026, demandé par le propriétaire (D42-217). État : conçu, à coder dans `engine/messagerie` ; la partie
téléphone (vrai micro, vraie caméra, écran) se code avec les apps.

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
| L'autre raccroche ou disparaît | l'appel se ferme des deux côtés | 20 s | raccroche seule, micro coupé |
| Couper son micro | plus aucun son ne part | tout de suite | raccroche si le téléphone refuse de couper |
| Envoyer | la bulle dit la vérité : en attente, déposé, remis, ou échec | toujours | reste « en attente » ; jamais « déposé » sans réponse du serveur |
| Renvoyer après une coupure | arrive une fois, dans l'ordre, jamais en double | 5 essais, puis signe rouge | garde le message et propose « Réessayer » |
| Recevoir | visible, ou perte dite | dès la connexion | « Un message n'a pas pu être lu » |
| Minuteur, protégé, vue unique | contenu effacé de l'écran, du téléphone et de la notification | à l'heure dite, sinon à l'ouverture de l'app | efface avant d'afficher quoi que ce soit |
| Supprimer pour nous deux | parti chez les deux | dès que l'autre est en ligne | reste « en cours », jamais « fait » avant l'accusé |
| Enregistrer un vocal, prendre une photo | micro et caméra éteints dès la fin ou en quittant l'écran | 1 s | coupe de force |
| Bloquer | plus rien ne passe : message, appel, demande | à la réponse du serveur | reste « en cours » et réessaie |
| Se déconnecter, tout effacer | plus aucune clé, aucun message, aucun son sur le téléphone | avant l'écran suivant | recommence au prochain démarrage, avant tout |
| Partager sa position | s'arrête à l'heure ou au bouton | 1 s, puis plus aucun envoi | coupe la position du téléphone |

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
