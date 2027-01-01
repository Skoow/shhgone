# Appels à deux dans l'app

1er janvier 2027. Comment l'app se sert des appels du moteur (`engine/messagerie/src/appels.rs` ; conception `2026-11-20-appels-design.md`, D42-209, D42-210, D42-219).
Deux personnes ; les groupes viendront après.

## 1. Qui fait quoi

| | |
|---|---|
| Moteur | la signalisation, chiffrée dans la conversation ; qui sonne, occupé, sans réponse, raccroché ; les clés de trame ; le filtre des adresses ; le bail du micro |
| Pont (`engine/pont/src/appels.rs`) | les gestes de l'écran et ce que dit le média, en événements du moteur ; les ordres au média ; la vue de l'appel |
| App (`app/lib/hote/appels.dart`) | l'appel à l'écran, l'historique |
| Média (`MediaAppel`) | micro, caméra, son, WebRTC, chiffrement de chaque trame. **Pas encore écrit** : la bibliothèque reste à choisir (§5) |

Sans média, `Fonction.appels` est fermée : aucun bouton, aucune sonnerie, aucun micro. Les essais ont un faux média.

## 2. Étapes

1. **Fait.** Appeler, recevoir, accepter, refuser, raccrocher, manqué, occupé, instant où l'autre décroche, micro, caméra,
   haut-parleur, historique de 30 jours et sa suppression. Essai à trois téléphones face au vrai serveur
   (`app/test/hote/appels_test.dart`).
2. Demande d'enregistrement acceptée par l'autre (§4).
3. Le média, une fois la bibliothèque choisie, puis un appel entre deux vraies piles par le vrai relais.
4. Son et sonnerie du système, app fermée (notification vide, CallKit, service Android), caméra, appels de groupe.

## 3. Entre le pont et le média

Le pont donne des ordres `media`, faits un par un ; `quoi` :

| Ordre | |
|---|---|
| `ouvrir_micro { essai, video }` | réponse `media { essai, camera }` ; sans `camera` : micro refusé |
| `lacher { essai }` | rend le micro et la caméra |
| `permis { jusqu_a }` | bail du micro et de la caméra, heure de l'horloge du téléphone ; passé, le média coupe seul ; rien : il lâche tout |
| `son { son }` | `retour`, `sonnerie`, `occupe`, `fin` ; rien : silence |
| `paire { ik, paire, essai, urls, nom, passe, cle, direct, offre }` | connexion neuve ; `direct` faux : relais seulement |
| `distante { ik, paire, offre, sdp, cle }`, `candidat { … }`, `fermer` | pour cette connexion |
| `couper { micro, camera, son, force }` | ce que le téléphone fait de trop ; `force` : tout rendre au système |

Le média répond `media`, `decrit`, `candidat`, `lien { etat }` et `constat { micro, camera, son }` : ce que le système fait
vraiment, deux fois par seconde pendant un appel. `passe` et `cle` sont des octets à part, effacés côté Rust ; la mémoire de
Dart ne s'efface pas à la demande (même limite que le texte affiché, conception du pont §2).

**Verrou** : l'app ne se ferme pas à clé tant que le micro est permis ; elle se ferme à son prochain retour.

**Historique** : sur ce téléphone, scellé avec ses réglages, 30 jours, effacé quand on bloque la personne. Le serveur ne l'a pas.

## 4. Demande d'enregistrement (à faire)

Rien ne s'enregistre avant l'accord de l'autre, demandé et donné par des messages de l'appel, donc signés et chiffrés. Un refus
vaut pour tout l'appel. Chacun enregistre ce qu'il entend, sur son téléphone.

## 5. Ce que peut faire une app modifiée

| Attaque | Qui l'empêche |
|---|---|
| Appeler quelqu'un qui ne m'a pas ajouté | l'app de l'autre : elle jette l'appel sans rien montrer, et rien ne revient. Le serveur ne sait pas que c'est un appel |
| Ne pas passer par le relais pour voir mon adresse | mon app : relais seulement, et mes candidats directs ne partent jamais, sauf si les deux ont choisi la connexion directe |
| Se servir du relais sans appeler | le serveur : identifiants de 4 h, donnés à un compte dans une conversation |
| Me faire ouvrir le micro ou la caméra | mon app : jamais avant ma réponse ; la caméra, seulement si l'appel montré était en vidéo |
| Faire sonner sans arrêt | rien ne limite les rappels (D42-219) ; une sonnerie dure 30 s, « Bloquer » l'arrête |
| Affaiblir le chiffrement par une fausse offre | mon moteur : un son, une image, DTLS et une empreinte, sinon refusée |
| Enregistrer sans le dire | **personne** : rien n'empêche quelqu'un d'enregistrer ce qu'il entend. L'accord demandé protège entre apps non modifiées |

Le relais voit l'adresse de chacun, l'heure, la durée et le débit, constant pour le son ; le serveur, des trames courtes et
des identifiants de relais demandés : il devine donc un appel, jamais avec qui par son contenu.
