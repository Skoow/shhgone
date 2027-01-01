# Panneau sur l'ordinateur du propriétaire (D42-289, D42-291)

Le panneau s'ouvre dans le navigateur, servi par un programme de l'ordinateur et non par le serveur. Il montre aussi ce qui est scellé : textes et photos des
signalements, Moments publics signalés. Jamais par le site, jamais par l'app.

## 1. Le chemin

```
navigateur ──http──> shhlire (127.0.0.1:9191) ──ssh -W──> écouteur d'administration du serveur
  pages, cookie        pages embarquées, clé de lecture      données et gestes ; jamais une page
```

- **`shhlire`** (`server/cmd/shhlire`, Windows, Mac, Linux ; bibliothèque standard de Go) : ouvert sans argument, il lance le tunnel et ouvre la page. Il remplace
  `shhlire fichier.json`, retiré. `shhlire cle` ne change pas.
- **Tunnel** : le `ssh` du système, avec le bloc `shhgone-admin` déjà en place et `-W`. Aucun port local ne mène au serveur : il n'y a que celui du programme. Deux connexions au plus.
- **Le serveur ne sert plus aucune page.** Une page servie par lui pourrait demander la clé de lecture et la garder.

## 2. Se connecter

1. Sur le serveur, par SSH : `sudo deploy/admin-lien.sh` (7, 15 ou 30 jours ; 7 sans choix). Il affiche `http://127.0.0.1:9191/#…`, valable **10 minutes, une seule fois**.
2. La page lit le jeton dans le fragment, le retire aussitôt de l'adresse, et l'échange contre une session. Un fragment n'est jamais envoyé ni journalisé par HTTP.
3. Ensuite, rouvrir `shhlire` suffit jusqu'à la fin de la session.

- Jeton et session : 32 octets au hasard. Le serveur n'en garde que l'empreinte SHA-256 et la fin, dans deux fichiers du dossier de données. Un nouveau lien efface le précédent.
- Cookie : `HttpOnly`, `SameSite=Strict`, sans domaine, durée de la session.
- `sudo deploy/admin-lien.sh --couper` : toutes les sessions et le lien en attente, tout de suite ; le fichier est relu à chaque demande. « Se déconnecter » dans la page coupe la sienne. Cinq sessions au plus : la plus ancienne part.
- Le jeton d'administration (`SHH_ADMIN_TOKEN_SHA256`, `admin-jeton.sh`) disparaît : deux façons d'entrer valent moins qu'une.
- **Pas de filtre par adresse IP** (D42-291).
- **Gestes graves** : leur confirmation actuelle, inchangée.

## 3. Lire

- La clé de lecture est demandée **à chaque dossier ouvert**, dans un champ masqué, vidé dès que les textes s'ouvrent. Le programme garde en mémoire les seules photos de ce
  dossier, 5 minutes, et efface la clé de lecture. Rien n'est écrit sur le disque.
- **Photos** : décodées puis redessinées par le programme (JPEG, 25 millions de pixels au plus) ; le navigateur ne reçoit jamais les octets d'un inconnu. Chargées seulement au geste « Montrer ».
- **Vidéo d'un Moment** : le programme vérifie la signature de l'auteur, mais ne sait pas la redessiner. C'est le navigateur qui la décode : tenir le sien à jour.
- Aucun bouton pour enregistrer : garder l'image d'un danger pour un enfant est un délit, même pour la signaler. La page rappelle la marche à suivre (PHAROS). *À valider avec l'avocat.*

## 4. Qui peut quoi

| Qui | Ce qu'il peut | Ce qui l'arrête, et son essai |
|---|---|---|
| **Serveur compromis** | mentir sur les nombres, cacher ou déplacer un dossier, sceller de faux textes (la clé est publique) | ne fournit que des données : chemins en liste fermée, type imposé, taille bornée, en-têtes et cookies jetés sauf la session (`TestServeurHostile`). La page n'écrit que du texte |
| **Serveur compromis** | prendre la clé de lecture | elle ne quitte jamais le programme (`TestCleJamaisEnvoyee`) |
| **Autre page web** | viser `127.0.0.1:9191` | `Host` exact contre le rebond DNS, `Origin` exact, `Sec-Fetch-Site: same-origin`, `SameSite=Strict`, aucun CORS (`TestAutrePage`) |
| **Autre page web** | encadrer la page, y glisser du code | CSP stricte sans rien en ligne, `frame-ancestors 'none'`, Trusted Types |
| **Autre programme de l'ordinateur**, même compte | lire les fichiers du navigateur, donc le cookie ; lire la mémoire ou le clavier, donc la clé | **pas arrêté** : aucun programme ne se défend de son propre compte |
| **Autre programme de l'ordinateur**, autre compte | joindre le port | sans cookie, rien ; le jeton n'est l'argument d'aucune commande |
| **Autre serveur local** (`127.0.0.1`, autre port) | recevoir le cookie si le propriétaire l'ouvre : un cookie ne distingue pas les ports | sans le tunnel, le cookie ne sert à rien. Accepté |
| **Autre programme de l'ordinateur**, lancé avant `shhlire` sur le port 9191 | recevoir un lien ouvert dans le navigateur, imiter la page et demander la clé | il faut déjà tourner sur l'ordinateur ; sans la clé SSH, le lien ne lui sert à rien. `shhlire` ne démarre pas et le dit. **Accepté** |
| **Navigateur** | proposer d'enregistrer la clé de lecture | `autocomplete="off"`, que certains navigateurs ignorent : refuser |
| **App modifiée** | envoyer un texte ou une photo faits pour tromper ou planter le lecteur | mêmes bornes que ci-dessous ; un texte d'une autre clé ou déplacé est dit tel |
| **Cookie volé** | agir comme le propriétaire jusqu'à 30 jours, tunnel ouvert | pas de clé de lecture ; `--couper` |
| **Lien volé** | entrer une fois, sous 10 minutes, tunnel compris | le lien du propriétaire est alors refusé : la page lui dit de tout couper |
| **Un signalement piégé** | image géante, texte qui imite la page | bornes lues avant de décoder (`TestPhotoPiegee`) ; texte encadré, sans sens d'écriture forcé |

**Ce qui change par rapport à aujourd'hui** : une session de 30 jours est moins stricte qu'un jeton collé à chaque fois. C'est le choix du propriétaire ; il tient parce que rien
n'est joignable sans sa clé SSH.

## 5. Installer

- Un fichier par système (`deploy/construire-programmes.sh`), construit sur deux machines, même empreinte exigée, puis `PROGRAMMES` (leurs SHA-256) signé par `release.yml`. Windows et Mac montrent un avertissement la première fois : pas de certificat d'éditeur (payant).
- Raccourci sur le bureau : le programme lui-même.
