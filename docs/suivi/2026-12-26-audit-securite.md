# Audit de sécurité du projet (26 décembre 2026)

Demande du propriétaire : chercher toutes les failles possibles dans l'ensemble du projet, bloquer ce qui peut l'être, et
laisser le moins de pouvoir possible à une app modifiée (DEC D42-178).

Cinq relectures à part, chacune avec des essais d'attaque : comptes et API ; boîtes, fichiers et appels ; moteur des apps ;
site ; déploiement et chaîne de fabrication. **Aucune faille critique trouvée** : ni lecture des données d'un autre, ni
message forgé, ni accès au serveur. Les défauts trouvés sont corrigés ci-dessous, chacun avec un test qui échoue sans la
correction. Un audit ne prouve jamais l'absence de faille ; §5 dit ce qui n'a pas été couvert.

## 1. Attaque par attaque

| Attaque | Ce qui la bloque | Résultat |
|---|---|---|
| Injection SQL | requêtes à paramètres partout, tables strictes, base sans accès réseau | rien trouvé (`server/internal/api/attaques_test.go`) |
| XSS | aucun HTML fabriqué depuis un contenu reçu, CSP stricte, Trusted Types, aucune ressource tierce | rien trouvé ; un lien trompeur corrigé (S1) |
| CSRF, vol ou modification de cookies | aucun cookie : la session part dans un en-tête, l'origine des WebSockets est vérifiée | sans objet |
| RFI, LFI, lecture de chemins | aucun chemin venu du client : identifiants à format fixe, fichiers tenus dans leur dossier | rien trouvé |
| Débordement, message malformé | Go et Rust (mémoire sûre), tailles vérifiées avant lecture, 9 robots d'essai chaque semaine | rien trouvé ; deux robots ajoutés (boîtes) |
| Clés d'API et secrets | hors du dépôt, fichiers de secrets du serveur, jamais dans une page ni un journal | rien trouvé |
| Mot de passe en clair | le serveur n'en reçoit aucun ; test bloquant « le serveur ne voit rien » | rien trouvé |
| Session volée ou fermée | empreinte seule en base ; revérifiée après la lecture du corps et dans l'écriture | corrigé (C1) |
| Accès au compte ou à la boîte d'un autre | chaque route part de la session ou d'un secret de la boîte, jamais d'un numéro donné par le client | rien trouvé |
| Saturation | limites par adresse et par boîte, mémoire bornée | corrigé (B1 à B4) |
| Serveur malveillant ou piraté | chiffrement de bout en bout, entrées signées, numéros de version | corrigé (M1 à M5) |
| Fichier piégé | aperçu isolé, tailles bornées, noms dangereux signalés | corrigé (S2, S3) |
| Fabrication ou mise à jour piégée | actions et dépendances épinglées, images signées, constructions comparées | corrigé (D1 à D3) |

## 2. Trouvé et corrigé

**Comptes et API**
- C1, moyenne : une requête commencée avec une session et finie après « Se déconnecter » passait encore. Session revérifiée une
  fois le corps lu ; ajout de passkey et nouvelle clé de récupération : revérifiée dans la transaction.
- C2, basse : une identité jamais rouverte gardait son pseudo et sa clé de recherche après la fin de sa clé de demandes. Effacés au
  bout de 31 jours.
- C4, moyenne : corrections de pseudo illimitées pendant les premières heures, chaque ancien pseudo réservé 30 jours ; un compte pouvait en
  bloquer des milliers. Corrections libres retirées, tout changement compte (D42-179).
- C3, basse : un pseudo avec un tiret passait par l'API alors que l'app le refuse. Refusé par le serveur.

**Boîtes, fichiers, appels**
- B1, moyenne : un client qui ne lit plus pouvait faire garder beaucoup de mémoire. 256 Ko en attente par connexion au plus.
- B2, basse : remplacer les lecteurs d'une boîte n'était pas compté. Même limite que la pose d'un point.
- B3, moyenne : un lecteur retiré restait abonné jusqu'à sa déconnexion. Sa connexion est fermée aussitôt.
- B4, basse : ouvrir un fichier prolongeait sa garde. Seul un morceau reçu la prolonge.

**Moteur des apps**
- M1, moyenne : le serveur pouvait remplacer l'identité d'un contact sous le même pseudo sans que rien ne le dise. L'envoi est refusé
  tant que la personne n'a pas été prévenue (`Erreur::IdentiteChangee`), et une demande reçue le signale (`ik_change`).
- M2, moyenne : un faux numéro de message rendait une conversation muette pour toujours. La fin de rattrapage (`0x85`) porte
  maintenant le dernier rang ; un numéro gardé au-delà est remis à zéro et la boîte relue. Vaut aussi après la restauration
  d'une sauvegarde du serveur. Fait dans le serveur, le site et le moteur.
- M3, moyenne : un message livré comme s'il était éphémère était perdu. Refusé avant que sa clé serve.
- M4, basse : une sonnerie retenue des heures sonnait encore. Plus après une heure (large, les horloges de deux téléphones diffèrent).
- M5, basse : la fin d'une identité jetable venait du serveur seul. Bornée à un jour près autour de la durée choisie.

**Site**
- S1, moyenne : des caractères invisibles pouvaient montrer une autre adresse que celle du lien. Adresse montrée encodée, de gauche à droite.
- S2, basse : un PDF piégé pouvait bloquer l'onglet (image ou page géante). 50 millions de points au plus.
- S3, basse : 30 sortes de fichiers dangereux ajoutées à l'avertissement.
- S4, basse : « Se déconnecter » laissait la clé du partage ouvert dans l'onglet, et dans les autres onglets. Effacée.

**Déploiement**
- D1, moyenne : un programme du service aurait pu faire écrire ailleurs le script d'annonce, lancé en administrateur. Écrit avec les
  droits du service.
- D2, basse : même précaution dans `bases.sh`.
- D3, basse : la publication compare les images aux empreintes calculées par la construction.

## 3. Qui décide : le serveur ou l'app

| Décidé ou imposé par le serveur ou le chiffrement | Une app modifiée n'y peut rien |
|---|---|
| Comptes, sessions, passkeys, bannissement | session et preuve vérifiées à chaque demande |
| Pseudos, nombre d'identités par compte et par jour, durée des jetables | jetons anonymes et base du serveur |
| Nombre de recherches, de demandes, de conversations | un jeton anonyme chacun, donné par compte |
| Lire ou écrire dans une conversation | secret de la boîte et chiffrement |
| Conversation fermée par un blocage | le serveur refuse tout dépôt |
| Effacement des messages en attente sur le serveur, tailles, débits | horloge et base du serveur |
| Offre payante | pass vérifié par le serveur |

| Tenu par l'app seulement | Pourquoi le serveur ne peut pas |
|---|---|
| Copier, photographier, garder un message effacé, « message protégé », « capture faite » | le contenu est déjà déchiffré sur le téléphone de l'autre ; un autre appareil photo suffit |
| « Supprimer pour nous deux », minuteurs, une fois reçu | le serveur ne voit pas les messages |
| Coches « Vu », « photo enregistrée » | dit par l'app de l'autre, chiffré |
| Blocage entre identités du même compte | le serveur ne doit pas savoir qu'elles vont ensemble (D42-177) |
| Verrou d'ouverture | il protège le téléphone de son propriétaire, pas les autres |

Réponse à cette seconde partie : l'attestation (D42-155, App Attest et Play Integrity), qui refuse les jetons à une app non
reconnue. Codée côté serveur le 27 décembre, éteinte tant que les apps n'existent pas. Elle rend la triche bien plus difficile, sans l'exclure
(téléphone débridé).

## 4. Ce qui reste, dit honnêtement

- Un serveur malveillant peut toujours retenir ou supprimer des messages, fermer une conversation ou effacer une entrée ; il ne peut ni
  les lire ni en écrire. Seul le code de sécurité comparé prouve l'identité de l'autre.
- Fichiers (`SHH_FICHIERS=0`) : réserver de la place ne coûte rien. À n'ouvrir qu'avec le quota par jetons anonymes.
- Relais d'appel : 200 personnes au plus par conversation, 24 appels par adresse, 200 en tout ; une limite par conversation casserait les
  appels de groupe.
- Une ligne effacée de la base reste dans son journal d'écriture jusqu'au passage du jour.
- Lien d'accès offert du site : l'ouvrir remplace l'accès sans demander. Un bouton « Ajouter cet accès » suffirait
  (`reste-a-faire.md` §7).

## 5. Pas couvert

Vrais téléphones, vrai serveur (Docker, Caddy, pare-feu), `urgence.sh` en détail, l'intérieur d'OpenMLS, une partie des anciens fichiers des
salons. Aucun essai contre le site en ligne. Ni mesure fine du temps de réponse ou du trafic réseau, ni attaque physique d'un
téléphone, ni piégeage des personnes (faux e-mail, vol du compte GitHub ou de l'hébergeur), ni attaque massive depuis des
milliers de machines. Une partie des points du §1 a été attaquée par des essais, une autre seulement relue dans le code. Un audit par une équipe extérieure reste souhaitable avant le lancement.

## 6. À repasser pour chaque nouvelle fonction

1. App modifiée : que peut-elle faire de plus ? Qui l'en empêche ? Ce qui reste est écrit.
2. Serveur malveillant : que peut-il voir, changer, retarder, rejouer ?
3. Entrées : taille et format vérifiés avant tout usage ; requêtes SQL à paramètres ; aucun chemin venu du client.
4. Droits : session ou secret vérifié au moment d'écrire, pas seulement au début.
5. Répétition : que se passe-t-il à la dix-millième demande ? Mémoire, disque et jetons bornés.
6. Affichage : rien d'interprété, ni HTML, ni lien trompeur, ni caractère invisible.
7. Traces : rien de personnel dans un journal, une erreur, une sauvegarde ; aucun lien entre identités.
8. Fin : déconnexion, suppression et expiration effacent tout, partout.
9. Un test pour chaque réponse, et « le serveur ne voit rien ».
