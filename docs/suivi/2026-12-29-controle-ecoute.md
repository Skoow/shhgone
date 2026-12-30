# Contrôle contre l'écoute des appels et des messages (29 décembre 2026)

Demande du propriétaire : vérifier que personne ne peut écouter, voir ou entendre un appel ou un message, et que les corrections déjà
décidées sont bien dans le code. Deux relectures séparées du code (appels, messages), puis chaque défaut corrigé avec un essai qui échoue
sans la correction. Aucun essai contre le site en ligne, aucun vrai téléphone.

**Résultat** : si les clés des deux contacts sont les bonnes et que l'app n'est pas modifiée, aucun chemin trouvé pour que le serveur, le
relais ou le réseau lise un message, entende ou voie un appel. Six défauts corrigés :

| Gravité | Défaut | Correction |
|---|---|---|
| Moyenne | Salon : un appel audio pouvait devenir vidéo juste avant « Décrocher » ; la caméra s'ouvrait par surprise. La sonnerie pouvait ne jamais finir. | Une sonnerie en cours n'est ni remplacée ni prolongée (`appel.ts`). |
| Moyenne | Téléphone remplacé (volé) : il pouvait encore écrire et appeler au nom de la personne, jusqu'au prochain changement de clés. | Au retour d'un contact, les clés de l'époque quittée sont effacées (`conversation.rs`). |
| Moyenne | Le même, déjà dans un appel, y restait. | L'appel en cours est raccroché quand le contact rentre d'un autre appareil (`app.rs`). |
| Moyenne | Contact ajouté par QR code : il n'avait pas de nom vérifié, donc aucune alerte si un serveur menteur donnait ce nom à une autre clé. | Son entrée d'annuaire signée arrive par la conversation (`entree`), et le nomme. |
| Basse | Nom cherché avec un accent ou une espace : l'alerte de changement de clé ne sortait pas. | Le nom est comparé tel que l'annuaire l'écrit. |
| Basse | Une preuve « même téléphone » pas encore livrée repartait après un retour. | Jamais renvoyée, comme un message protégé. |

**Vérifié, tient** : empreinte DTLS chiffrée et signée dans la conversation, comparée avant tout son ; relais par défaut, autres adresses
jetées à l'envoi et à la réception ; relais fermé vers Internet et le réseau interne ; micro et caméra éteints en raccrochant ; membre exclu
ou bloqué coupé aussitôt ; offre rejouée ou d'un autre appel refusée ; expéditeur tiré de la signature MLS ; effacer un message retire aussi
les copies en attente ; aucun journal d'appel ni de contenu.

**Reste** (déjà écrit ailleurs) :
- Premier contact par le nom : un serveur menteur peut glisser sa clé ; seul le code de sécurité ou le QR le montre (D42-196).
- Une clé par téléphone dans la puce : bloquant avant la sortie (D42-190). D'ici là, un téléphone volé et ouvert peut revenir dans une conversation.
- Chiffrement de chaque trame d'appel (SFrame) et TLS jusqu'au relais : avec les apps (D42-209, D42-210). Un son enregistré aujourd'hui
  n'est pas protégé des futurs ordinateurs quantiques.
- Un serveur malveillant peut cacher un message ou une demande d'effacement ; il ne peut ni le lire ni en écrire un faux.
- Demande acceptée alors que son nom n'était pas vérifié : le contact reste sans nom, donc sans cette alerte.
- Une preuve « même téléphone » n'est pas datée par rapport au retour : il faudrait avoir copié l'état ouvert de l'app pour s'en servir.
- Site : une page modifiée par le serveur pourrait tout écouter ; c'est la limite de tout site, pas des apps.
- Pas couvert : l'intérieur d'OpenMLS, les vrais téléphones. Un audit extérieur reste nécessaire avant le lancement.

## Suite du 29 décembre : app, serveur et réseau face à un attaquant

Deux relectures d'attaquant (app et site ; serveur et réseau) et onze robots de données au hasard sur les lecteurs du serveur, sans échec.

| Gravité | Défaut | Correction |
|---|---|---|
| Élevée | Coupure seulement, rien de lisible : 4 à 7 adresses gardant des connexions ouvertes remplissaient la mémoire de Caddy avant les places du serveur ; beaucoup de vrais utilisateurs auraient suffi. | Mémoire de Caddy réglée sur le nombre de téléphones acceptés, 20 000 au plus (`ressources_machine`, `capacity.go`), essai dans `test-outils.sh`. |
| Moyenne | L'autre pouvait effacer « C'est bien toi ? » de la discussion. | La question reste chez qui l'a posée. |
| Moyenne | Une vieille entrée d'annuaire signée pouvait redonner un ancien nom. | Refusée à partir de 30 jours. |
| Basse | Copies de renvoi gardées après l'ouverture d'un message protégé, ou après l'oubli de la question. | Oubliées en même temps. |
| Basse | Compte banni : le même téléphone, marqué plusieurs fois, donnait autant de levées pour d'autres téléphones. | Un téléphone déjà marqué n'est plus compté. |

**Reste** : la mémoire de Caddy est calculée d'après une mesure (100 Ko par téléphone), à refaire sur le vrai serveur ; une attaque venue de
milliers d'adresses relève de la protection de l'hébergeur. Pas relus en entier : reprise et persistance des salons, partages détachés,
sauvegarde.

## Campagne complète du 30 décembre 2026

Après le retrait de l'ancien service, relecture neuve de ce qui reste, puis essais. Chaque défaut corrigé a son essai.

**Lu en entier** : `engine/messagerie/src` ; `server/` hors essais ; `web/src` et les textes ; scripts de `deploy/`. **Lu en partie** :
`engine/core`, `engine/salon` (code de groupe non relu), styles et dessins de la maquette, README de `deploy/`.

**Essayé**
- Moteur : simulateur à graines, 14 000 passages sans échec (fichiers, horloge qui saute, réponses doublées, tardives ou abîmées), banc à coupures.
- Vrai moteur face au vrai serveur (`make test-moteur-serveur`) : contacts, messages, fichier, signaux d'appel, blocage, identités, déconnexion,
  serveur tué en pleine rafale ; « le serveur ne voit rien » avec contre-épreuve.
- Contact à l'app modifiée, avec les bonnes clés : 250 graines, aucun défaut.
- Serveur : 25 arrêts brutaux pendant des écritures, disque plein, requêtes jumelles, 8 fuzz de 60 s, `-race`.
- Site : Chromium et WebKit, téléphone et ordinateur (suite `ui` entière verte sur `12349e0`). Maquette : parcours au hasard sans erreur.
- Installation depuis la 1.0.7 : coupée à chaque étape, retour arrière, effacement sous le compte 65532 (CI).

**Défauts graves trouvés ce jour, corrigés** : micro resté ouvert si on se déconnecte pendant son ouverture ; bail du micro écrasé, micro coupé
au bout de 3 s en plein appel ; plus aucun message envoyé si la puce ne répond pas à une demande de signature ; contact accepté sans
conversation si une écriture rate ; retour automatique à la 1.0.7 impossible (Caddy absent de son image). Le détail est dans les commits.

**Pas vérifiable ici** : vrais téléphones, micros, casques et notifications ; réglages du serveur en ligne ; TLS et Caddy avec le moteur ; Firefox.
Aucune relecture ne prouve l'absence de défaut : la dernière passe en a encore trouvé, dont un grave.

## Essais répétés, 30 décembre 2026 (après D42-218 à D42-222)

- **Moteur** : 1 480 parties de simulateur, contact malveillant 130 graines, 555 appels au banc à coupures, vrai serveur 53 puis 30 passages.
- **Serveur** : 500 inscriptions, 2 000 connexions, 2 000 récupérations, 6 000 écritures concurrentes de coffre, 40 890 requêtes hostiles sans
  erreur 5xx, 140 arrêts brutaux (15 600 écritures confirmées, toutes retrouvées), 9 fuzz de 3 minutes.
- **Site** : 650 contrôles de mise en page et d'accessibilité, actions répétées 10 à 40 fois.

**Corrigés** : session fermée ou bannie qui écrivait encore une dernière fois (coffre, nom, passkeys, annuaire, jetons) ; session ouverte avec une passkey
retirée entre la preuve et l'ouverture ; fin d'appel perdue attendue trop longtemps ; IPv4 partagée limitée à 256 Mio au lieu de 768 ; export en
erreur pendant une suppression ; fenêtre de confirmation muette après un échec ; double appui sur « Créer une nouvelle clé ».
