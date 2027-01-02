# Appels à deux dans l'app

1er janvier 2027. Comment l'app se sert des appels du moteur (`engine/messagerie/src/appels.rs` ; conception `2026-11-20-appels-design.md`, D42-209, D42-210, D42-219).
Deux personnes ; les groupes viendront après.

## 1. Qui fait quoi

| | |
|---|---|
| Moteur | la signalisation, chiffrée dans la conversation ; qui sonne, occupé, sans réponse, raccroché ; les clés de trame ; le filtre des adresses ; le bail du micro |
| Pont (`engine/pont/src/appels.rs`) | les gestes de l'écran et ce que dit le média, en événements du moteur ; les ordres au média ; la vue de l'appel |
| App (`app/lib/hote/appels.dart`) | l'appel à l'écran, l'historique |
| Média (`MediaAppel`) | micro, caméra, son, WebRTC, chiffrement de chaque trame. **Pas encore écrit** : bibliothèque choisie, pas installée (`revues/2027-01-01-revue-webrtc.md`) |

Sans média, `Fonction.appels` est fermée : aucun bouton, aucune sonnerie, aucun micro. Les essais ont un faux média.

## 2. Étapes

1. **Fait.** Appeler, recevoir, accepter, refuser, raccrocher, manqué, occupé, instant où l'autre décroche, micro, caméra,
   haut-parleur, historique de 30 jours et sa suppression. Essai à trois téléphones face au vrai serveur
   (`app/test/hote/appels_test.dart`).
2. **Fait.** Demande d'enregistrement, accord et refus (§4) ; la copie elle-même vient avec le média.
3. Le média, une fois la bibliothèque choisie, puis un appel entre deux vraies piles par le vrai relais.
4. Son et sonnerie du système, app fermée (notification vide, CallKit, service Android), caméra, appels de groupe.

## 3. Entre le pont et le média

Le pont donne des ordres `media`, faits un par un ; `quoi` :

| Ordre | |
|---|---|
| `ouvrir_micro { essai, video }` | réponse `media { essai, camera }` ; sans `camera` : micro refusé |
| `lacher { essai }` | rend le micro et la caméra |
| `permis { jusqu_a }` | bail du micro et de la caméra, heure de l'horloge du téléphone ; passé, le média coupe seul ; rien : il lâche tout |
| `son { son }` | `retour`, `sonnerie`, `occupe`, `indisponible`, `fin` ; rien : silence |
| `paire { ik, paire, essai, urls, nom, passe, cle, direct, offre }` | connexion neuve ; `direct` faux : relais seulement |
| `distante { ik, paire, offre, sdp, cle }`, `candidat { … }`, `fermer` | pour cette connexion |
| `copier { essai, faire }` | `commencer`, `garder`, `jeter` (§4) |
| `couper { micro, camera, son, force }` | ce que le téléphone fait de trop ; `force` : tout rendre au système |

Le média répond `media`, `decrit`, `candidat`, `lien { etat }` et `constat { micro, camera, son }` : ce que le système fait
vraiment, deux fois par seconde pendant un appel. `passe` et `cle` sont des octets à part, effacés côté Rust ; la mémoire de
Dart ne s'efface pas à la demande (même limite que le texte affiché, conception du pont §2).

**Verrou** : l'app ne se ferme pas à clé tant que le micro est permis ; elle se ferme à son prochain retour.

**Historique** : sur ce téléphone, scellé avec ses réglages, 30 jours, effacé quand on bloque la personne. Le serveur ne l'a pas.

## 4. Demande d'enregistrement

Rien ne s'enregistre avant l'accord de l'autre (D42-303). La demande et la réponse voyagent dans la présence (`appel_present`),
donc chiffrées et signées : elle se redit, une trame perdue se rattrape.

- `demande` : un numéro, de 1 à 255, neuf à chaque demande ; `accord` : le numéro accepté ; `refus` : vaut pour tout l'appel,
  même après un accord, et la copie s'efface.
- Le moteur donne l'ordre `copier { essai, faire }` : `commencer`, `garder` ou `jeter`, à qui a demandé seulement.
- L'autre parti ou disparu : la copie s'arrête et se garde.

`Fonction.enregistrement` reste fermée tant que le média n'écrit rien.

## 5. Contact caché (décision du propriétaire, 2 janvier 2027)

Le pont dit au moteur qui est caché en ce moment (`Evenement::Taire`) : à l'ouverture, en cachant, au code tapé, au verrou.

- **Code tapé** : l'appel sonne comme les autres. **Sinon** : ni sonnerie, ni écran ; le manqué est noté, et ne se voit qu'une fois le code tapé.
- **L'appelant** : 30 s de retour d'appel, puis `indisponible`, comme pour un téléphone éteint ou une sonnerie sans réponse. Rien ne part
  d'ici, pas même « occupé » pendant un autre appel. Le serveur ne dit jamais à l'appelant si une trame volatile a été reçue.
- **Code tapé pendant la sonnerie** : elle se montre jusqu'à la même heure. Recaché pendant qu'elle sonne : elle se tait. Un appel commencé continue.
- **Ne pas déranger** : le moteur ne le connaît pas, l'appelant voit la même chose. « Occupé » et « refusé » arrivent tout de suite : ils
  disent que le téléphone est allumé, pour un contact visible seulement.
- **App fermée** : aucun appel n'arrive ni ne laisse de manqué, caché ou non, tant que les notifications n'existent pas. Elles ne devront rien
  montrer pour un contact caché, or un iPhone réveillé pour un appel (PushKit) doit afficher l'écran d'appel : l'app ne demandera donc
  aucun réveil d'appel pour la boîte d'un contact caché ou en sourdine (D42-324). À vérifier sur un vrai iPhone.

## 6. Ce que peut faire une app modifiée

| Attaque | Qui l'empêche |
|---|---|
| Appeler quelqu'un qui ne m'a pas ajouté | l'app de l'autre : elle jette l'appel sans rien montrer, et rien ne revient. Le serveur ne sait pas que c'est un appel |
| Ne pas passer par le relais pour voir mon adresse | mon app : relais seulement, et mes candidats directs ne partent jamais, sauf si les deux ont choisi la connexion directe |
| Se servir du relais sans appeler | le serveur : identifiants de 4 h, donnés à un compte dans une conversation |
| Me faire ouvrir le micro ou la caméra | mon app : jamais avant ma réponse ; la caméra, seulement si l'appel montré était en vidéo |
| Savoir si l'autre me cache | mon app modifiée ne reçoit rien de plus : silence, comme d'un téléphone éteint (`contact_cache_l_appelant_ne_voit_rien_de_plus`) |
| Faire sonner sans arrêt | rien ne limite les rappels (D42-219) ; une sonnerie dure 30 s, « Bloquer » l'arrête |
| Affaiblir le chiffrement par une fausse offre | mon moteur : un son, une image, DTLS et une empreinte, sinon refusée |
| Faire croire à mon accord, ou à une demande que je n'ai pas faite | mon app : un accord ne vaut que pour le numéro que j'ai donné, un refus reste jusqu'à la fin |
| Enregistrer sans le dire | **personne** : rien n'empêche quelqu'un d'enregistrer ce qu'il entend. L'accord demandé protège entre apps non modifiées |

Le relais voit l'adresse de chacun, l'heure, la durée et le débit, constant pour le son ; le serveur, des trames courtes et
des identifiants de relais demandés : il devine donc un appel, jamais avec qui par son contenu.
