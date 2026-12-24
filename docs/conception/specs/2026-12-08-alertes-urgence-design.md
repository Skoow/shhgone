# Alertes qui disent quoi faire : e-mails d'urgence, commande d'urgence, pièges

Date : 8 décembre 2026. **Livré dans la version 1.0.4** (décision du propriétaire). Validé dans son principe par le propriétaire le même jour (« oui fais ça c'est très bien »).
Touche : `deploy/courriel.sh`, `deploy/alerte.sh`, `deploy/integrite.sh`, `deploy/ssh-connexion.sh`, nouveaux `deploy/urgence.sh` et `deploy/pieges.sh`, `deploy/installer-surveillance.sh`, `deploy/deverrouiller.sh`, `deploy/lire-env.sh`, nouveaux `deploy/audit.rules` et `deploy/audit-volume.rules`, `deploy/README.md`, `docs/juridique/registre-traitements.md`.
Vague finale (8 décembre, relectures « avant, pendant, après » une attaque, arbitrages A1 à A18) : touche aussi `deploy/commun.sh`, `deploy/deploy.sh`, `deploy/preprod.sh`, `deploy/secret.sh`, `deploy/admin-jeton.sh`, `deploy/entretien-action.sh`, `deploy/etat.sh` ; résumé au §14.

## 1. Pourquoi

Les e-mails d'alerte disent qu'il y a un problème, mais pas assez clairement ce qui se passe ni quoi faire.
Le propriétaire veut, pour chaque problème :

- la vraie raison, lisible d'un coup d'œil ;
- une explication courte ;
- une commande prête à copier-coller ;
- et, derrière cette commande, un script déjà écrit qui trouve d'où vient le problème et agit vite et bien.

Il veut aussi garder un coup d'avance sur un attaquant qui lirait le dépôt public.

## 2. Ce qui est décidé (propriétaire, 8 décembre)

1. **Modèle des e-mails de problème**, dans cet ordre :
   - bandeau « Problème urgent » (ou son niveau) ;
   - encadré avec la vraie raison, une phrase ;
   - explication, en dessous ;
   - encadré « À faire » avec la ou les commandes à copier-coller.

   Chaque e-mail qui signale un problème contient au moins une commande.
2. **Une commande d'urgence par cas** : `sudo <dépôt>/deploy/urgence.sh <cas>` (sur ton serveur : `/opt/shhdrop`). Elle diagnostique, agit quand c'est sans risque, puis dit la suite.
3. **Intégrité** :
   - une commande remet vite en place une version saine quand c'est possible ;
   - sinon, elle met le site à l'abri et analyse quels accès (mots de passe, clés) changer.
4. **Disque** : alerte URGENT à 90 % au plus (déjà le cas dans le code ; voir §10).
5. **Bilan du lundi** :
   - « Tout est OK » quand tout va bien ;
   - ce qui est à traiter est affiché dans les premières lignes.
6. **Code public, réglages secrets** :
   - les scripts restent dans le dépôt, donc vérifiés, signés et sauvegardés ;
   - ce qui donne l'avantage (pièges, phrase de reconnaissance) n'existe que sur le serveur, hors de GitHub.
7. **Pièges** : faux fichiers tentants. Un accès déclenche un URGENT tout de suite.
8. **Phrase de reconnaissance** dans chaque vraie alerte.
9. **Coupe-circuit** depuis le téléphone, par l'appli SSH :
   - `urgence.sh couper` met le site hors ligne ;
   - `urgence.sh remettre` le relance.

   Pas de bouton dans le tableau de bord : il ne s'ouvre que par un tunnel SSH, il n'éviterait donc pas SSH.
10. **Sonde externe GitHub** (`sonde.yml`) : laissée éteinte (décision du propriétaire).

    **Limite acceptée** : machine éteinte ou coupée du réseau, aucun e-mail « site hors ligne » ne part, puisque c'est elle qui l'envoie. Seule l'absence du bilan du lundi le révèle.

## 3. Buts, non-buts, anti-buts

- **Buts** :
  - lire un e-mail et savoir en dix secondes ce qui se passe et quoi taper ;
  - une seule commande à retenir, qui guide ensuite ;
  - réagir correctement à une compromission sans connaissance d'expert.
- **Non-buts** :
  - réparation automatique sans le propriétaire : rien ne s'applique seul depuis un e-mail ou un minuteur, sauf ce que `alerte.sh` faisait déjà ;
  - enquête judiciaire complète.
- **Anti-buts**, ce qui serait un échec même si ça marche :
  - une commande d'urgence qui efface des traces, redémarre la machine ou accepte des différences d'intégrité sans le dire ;
  - une adresse IP ou un secret écrit sur disque ou envoyé par e-mail ;
  - une commande dans un e-mail que le propriétaire ne pourrait pas distinguer d'un faux ;
  - une commande qui ne marche que sur le serveur de développement.

## 4. Approches envisagées

| Approche | Pour | Contre | Choix |
|---|---|---|---|
| A. Commandes détaillées dans chaque e-mail (plusieurs lignes de shell) | rien à installer | longues, faciles à imiter par un faux e-mail, aucune vérification avant d'agir | non |
| B. **Une commande courte par cas, qui lance un script du dépôt** (`urgence.sh <cas>`) | courte, toujours de la même forme, donc un faux se repère ; le script vérifie avant d'agir ; testable | un script de plus à maintenir | **oui** |
| C. Scripts d'urgence gardés hors de GitHub | l'attaquant ne les lit pas | non vérifiés par les verrous, perdus si la machine est réinitialisée, modifiables par un intrus ; la réaction (couper, changer les clés) n'est de toute façon pas un secret | non (propriétaire, 8 déc.) |

## 5. Modèle des e-mails (`courriel.sh`)

**Modèle unique depuis la version 1.0.5** (validé par le propriétaire le 8 décembre : « oui ce template d'email me paraît mieux ») : tous les e-mails (alertes, rétablissements, bilan du lundi, intégrité, pièges, connexion SSH, traces d'incident, actions du tableau de bord) ont les mêmes cinq rectangles empilés, dans la partie HTML comme dans la partie texte :

1. **Gravité et titre** : le mot de la gravité sur sa couleur (URGENT `#c4161c`, Signalement `#d9480f`, À prévoir `#e8a400` avec un texte foncé, Rappel `#1c64d6`, Rétabli et bilan sans problème `#1f8a4c`, Information `#4a5866`), puis le titre tiré de l'objet (sans « Shhgone » ni la gravité). Bilan du lundi : vert sans problème, ambre avec seulement des points à voir, rouge avec des points à traiter. Action du tableau de bord : selon ses verdicts (échec : Signalement).
2. **État du serveur** (`courriel_etat_serveur`, lu une fois à l'envoi, docker et df limités à 10 s, rien d'écrit) : site en ligne, en démarrage, hors ligne ou coupé volontairement ; appels (relais TURN) ; volume chiffré ouvert ou fermé ; disque des données. Le même résumé ouvre `etat.sh`. Remplaçable dans les bancs seulement (`SHH_COURRIEL_ETAT_SERVEUR`, refusée dans `.env`).
3. **Résumé** : la raison (`Raison : <phrase>` en première ligne du texte donné), puis le reste du premier paragraphe (l'explication) ; pour le bilan, les points à traiter (❌ puis ⚠️, bloc « À traiter en premier ») ou « Rien à signaler ».
4. **Ce que tu dois faire**, seulement s'il y a une action : les consignes et les commandes qui suivent `À faire :` (lignes `  $ <commande>`), jusqu'à la ligne vide ; dans le bilan, les commandes des points du haut, une par cas, sans doublon. Police à chasse fixe, sans lien.
5. **Détails** : tout le reste (« nom : valeur » en tableau, listes, notes, sections du bilan avec leurs points triés), avec « Serveur : <domaine> ».

La phrase de reconnaissance (si elle est posée) va **en haut**, dans le rectangle de la gravité, à droite (demande du propriétaire du 11 décembre ; du 8 au 11 décembre : tout en bas). Le titre n'est plus répété dans le corps (l'objet le donne) ; une connexion SSH n'a ni état du serveur ni résumé, et son heure n'est que dans les détails (même demande). La ligne « Une vraie alerte porte ta phrase… Sinon, ne colle rien. » n'est plus écrite dans les e-mails (même demande) ; la règle anti-faux reste dans le README (§4).

Le texte donné par les scripts garde ses conventions (`Raison :`, `À faire :`, verdicts ✅ ⚠️ ❌, `- …`, `Nom : valeur`) : `courriel.sh` en tire les cinq rectangles. HTML d'e-mail : tableaux et styles en ligne, aucune ressource externe, tout texte variable échappé.

Ce qui change aussi :

- **Phrase de reconnaissance** : `SHH_ALERTE_PHRASE`, dans `deploy/.env` seulement.
  - Si elle est posée, chaque e-mail la montre en haut : HTML, à droite de la gravité ; texte, « Phrase : <phrase> » sous la gravité (depuis le 11 décembre ; versions 1.0.5 et 1.0.6 : à la fin).
  - Elle est posée par `sudo deploy/urgence.sh phrase`, en saisie masquée, deux fois. `deploy/.env` est sous AIDE : la commande se termine, après « oui », par `integrite.sh refaire --attendu` (cette seule différence ; refus si une autre est apparue), liste affichée.
  - Elle n'est jamais dans le dépôt. Les bancs utilisent une phrase de test.
  - **Limite** : quelqu'un qui a lu un vrai e-mail (ta boîte, ou le serveur) la connaît. Elle protège des faux e-mails ordinaires, pas d'un attaquant déjà dans ta messagerie.
- **Objets clairs**, plus de nom technique. Exemples :
  - « Shhgone URGENT : le serveur a redémarré » ;
  - « …disque presque plein (91 %) » ;
  - « …sauvegarde en échec » ;
  - « …salon signalé (contenu grave) ».

  Table complète au §6.
- **Langue** : un seul registre, le tutoiement. Il est à confirmer par le propriétaire au moment de la relecture du plan ; par défaut, tutoiement, comme ses messages.

Règle anti-faux, écrite dans le README (plus dans les e-mails depuis la version 1.0.5) :

> Une vraie alerte ne te demande que des commandes de la forme `sudo <dossier du dépôt>/deploy/urgence.sh <mot>` (chemin réel du dépôt sur la machine, calculé par `alerte.sh`, jamais `/opt/shhdrop` en dur), sans lien ni pièce jointe, et porte ta phrase. Sinon, c'est un faux : ne colle rien.

Vague finale : les e-mails ne conseillent plus jamais `integrite.sh refaire` ni « `deploy.sh` la refait » (A1) ; ils renvoient à `urgence.sh integrite`, qui trie. Seule autre commande d'un e-mail : `sudo <dépôt>/deploy/alerte.sh --essai` (e-mail d'essai, dans le bilan quand un envoi a raté, A15), qui ne change rien sur le serveur.

Phrase posée (A20) : un `deploy/.env` lisible par d'autres comptes n'est **jamais refusé** : `lire-env.sh` le signale seulement (`env_phrase_lisible`), car un refus ferait taire toutes les alertes. `deploy.sh` le remet en 0600 après son contrôle d'intégrité, puis refait la base ; le bilan du lundi avertit tant qu'il est lisible. `urgence.sh phrase` le remet aussi en 0600 (différence comprise dans la base refaite) ; c'est la commande que donne le bilan.

## 6. Table des cas

Chaque alerte de `alerte.sh` (et d'`integrite.sh`, `ssh-connexion.sh`) correspond à un cas de `urgence.sh`.

| Clé d'alerte | Objet | Raison (encadré) | Cas |
|---|---|---|---|
| serveur | URGENT : site hors ligne | Le serveur ne répond plus à son contrôle de santé (pas envoyé quand le volume est fermé, ni dans les 30 min qui suivent un démarrage ou l'ouverture du volume, ni pendant une installation ou un site coupé exprès, A17) | `hors-ligne` |
| volume | URGENT : site hors ligne (volume verrouillé) | Le volume chiffré n'est pas déverrouillé (après un redémarrage, l'URGENT `redemarre` la compte comme envoyée : rappel au plus un jour plus tard, A17) | `volume` |
| redemarre | URGENT : le serveur a redémarré | Démarrage à <heure> ; état du volume (ouvert ou fermé). Un seul URGENT par redémarrage, puis un seul « Rétabli » (A17) | `redemarre`, toujours (`volume` fait de même, sans la liste des connexions SSH) |
| integrite, integrite-differences | URGENT intégrité : N différence(s) | Le contrôle d'intégrité a trouvé un écart ; rappel un jour après chaque e-mail du contrôle de la nuit, jamais en double ; rien pour un contrôle lancé à la main (`--sans-courriel` : `courriel=non` dans l'état) ; état effacé au retour à `ok` | `integrite` |
| integrite-muette | URGENT : contrôle d'intégrité arrêté | Pas de contrôle depuis plus de 36 h, ou état du contrôle effacé (A16) | `integrite` |
| piege | URGENT : un piège a été ouvert | <piège> ouvert à <heure> | `integrite` |
| pieges-muets | URGENT : surveillance des pièges arrêtée | Le service des pièges ne tourne plus, ou la liste est vide ou effacée (A16) ; jamais pendant `pieges poser` (A18) | `integrite` |
| audit-muet | URGENT : enregistrement des commandes arrêté | `auditd` arrêté, règles non verrouillées alors que le volume est ouvert, verrouillées sans la surveillance des secrets du volume, fichier de nos règles effacé (A16), ou journal d'audit déjà tourné qui ne couvre plus que moins de 6 h | `integrite` |
| salon-signale-grave | URGENT : salon signalé (contenu grave) | Terrorisme ou abus sexuels sur mineurs, à traiter dans l'heure | `signalements` |
| salon-signale | Signalement : salon signalé | Un salon attend ta décision | `signalements` |
| signalements | URGENT : vague de signalements | 5 signalements ou plus dans l'heure | `signalements` |
| saturation | URGENT : site saturé ou attaqué | 10 000 requêtes refusées par la limite de débit, ou 1 000 faute de place, en un quart d'heure (ajout du 24 décembre 2026) | `hors-ligne` |
| conteneur | URGENT : un service redémarre en boucle | N conteneur(s) en mauvaise santé | `hors-ligne` |
| disque-*, disque-*-inodes | URGENT : disque presque plein (P %) | Disque <nom> à P % ; disque système plein : un seul URGENT par jour, état gardé en `/run` s'il ne s'écrit plus (A6) | `disque` |
| smart | URGENT : disque en panne annoncée | smartctl -H en échec | `materiel` |
| memoire | URGENT : mémoire presque pleine | P % disponible seulement | `materiel` |
| maj-securite, redemarrage (demandé par une mise à jour), horloge, unites, charge | (bilan seulement) | — | `systeme` (mises à jour, horloge, unités en échec, charge ; le redémarrage renvoie à README §5) |
| *-bientot, domaine-illisible | (bilan seulement) | — | le cas de la clé sans « -bientot » (`disque`, `certificat`, `domaine`) |
| certificat, certificat-inconnu | URGENT : certificat HTTPS | fin dans N jours / certificat inconnu émis | `certificat` |
| domaine, dns | URGENT : nom de domaine | expire dans N jours / ne pointe plus ici | `domaine` |
| hebergement | URGENT : location du serveur | fin dans N jours | `domaine` |
| sauvegarde | URGENT : sauvegarde en échec | Aucune sauvegarde réussie depuis plus de 26 h | `sauvegarde` |
| ssh (connexion) | Connexion SSH : … | (pas de problème) | ligne « Pas toi ? » → `ssh-inconnue` |
| ssh-non-envoye | URGENT : connexion SSH non signalée | N connexion(s) SSH n'ont pas été signalées à temps (e-mail raté ; `ssh-connexion.sh` les a notées dans `non-envoye`, sans adresse, et `alerte.sh` les envoie à son passage suivant) | `ssh-inconnue` |
| pieges-non-poses, phrase-absente, couper-volontaire, traces | (bilan seulement) | défense absente, site coupé volontairement, traces encore sur le serveur | `pieges`, `phrase`, `remettre`, `traces` |
| reglages | (bilan seulement) | échéance de la location non notée, CAA non lié au compte ACME, DKIM introuvable | `reglages` |
| restauration | (plus d'e-mail : rappel mensuel retiré le 8 décembre, décision du propriétaire, version 1.0.5) | — | `restauration`, à la main (renvoie à `restaurer.sh`, README §12.5) |
| retabli | Site de nouveau en ligne | — (un seul après un redémarrage, A17) | aucune |
| (échec d'envoi) | pas d'e-mail possible : fichier d'état `envoi-echec`, affiché par le bilan (❌), `etat.sh` (en rouge dans un terminal) et le bilan de fin de `deploy.sh` (A15) | Un e-mail n'a pas pu partir | `alerte.sh --essai` |

Un état d'alerte (« déjà envoyé ») n'est posé qu'après un envoi réussi, l'e-mail de connexion SSH compris : un envoi raté est retenté au passage suivant (A15) ; pour la connexion SSH, `ssh-connexion.sh` note la connexion dans `non-envoye` et `alerte.sh` la renvoie. L'échec d'écriture d'un état n'arrête pas les contrôles suivants (A6). Les contrôles de sécurité (intégrité, pièges, audit, SSH) passent avant les contrôles réseau, et `openssl s_client`, `deploy.sh health`, `getent`, `dig`, `curl` et `docker` ont une limite de temps (A14).

## 7. `deploy/urgence.sh <cas>`

### Règles communes

- **Lancement** : root seulement ; lit `deploy/.env` par `lire_env` comme `alerte.sh` (pas `commun.sh`, réservé aux installations).
- **Le script se vérifie lui-même, sans se bloquer** : la copie du dépôt est-elle exactement le commit installé (`.release.commit`, sans fichier suivi modifié) ? Si non, gros avertissement : « ce script a pu être modifié ; traite la machine comme compromise et suis le README §6 depuis ton poste », puis il continue en lecture seule (aucune action proposée). Raison : c'est justement en cas de compromission qu'il doit encore parler (décision du constructeur).
  - **Exception, `couper`** (A7) : toujours permis, même copie modifiée, avec un avertissement ; c'est une action de sûreté qui n'utilise que `docker` et `systemctl`.
  - **Mise à jour refusée** (A7) : une copie avancée sur un commit présent dans `origin`, à signature vérifiable, que `maj.sh` n'a pas installé (son fichier d'état le dit) est distinguée d'une modification locale : message clair qui le dit.
- **Cas inconnu** : refusé, avec la liste des cas.
- **Toujours dans cet ordre** :
  1. diagnostic en lecture seule ;
  2. résumé en français : ce qui est vu, la cause probable, ce que le script propose ;
  3. action seulement après « oui » tapé par le propriétaire (sans tenir compte de la casse ni des espaces autour : « Oui », « OUI », « oui » suivi d'une espace ; tout le reste vaut non, A9).
- **Jamais** :
  - de redémarrage de la machine ;
  - d'effacement de traces ;
  - d'`integrite.sh refaire` sans confirmation et sans afficher la liste acceptée ;
  - d'adresse IP écrite sur disque **hors d'un incident** : les cas ordinaires (hors ligne, disque, sauvegarde…) ne lisent ni `ss`, ni `last`, ni les journaux de sshd, et masquent toute IP dans leur rapport ;
  - de secret affiché.
- **Rapport** dans `/root/urgence/<date>-<cas>.txt` (0600) : ce qui a été vu et fait, sans secret. Il sert de trace pour le registre des violations.
- **Exception aux IP (D42-107)** : seulement les traces d'un incident, §8.
- **Sortie** : code 0 si réglé (`enquete` menée à son terme : 0), 1 si une action du propriétaire hors serveur reste à faire, 2 si compromission présumée ou refus par le verrou de compromission.
- **Verrou de compromission** (A3) : `volume`, `redemarre`, `remettre`, `hors-ligne` (avant de relancer des conteneurs arrêtés), les actions de `sauvegarde`, `certificat` et `systeme`, et `deverrouiller.sh` lui-même (avant `cryptsetup`), vérifient **avant d'agir** : compromission notée, piège ouvert (drapeaux `piege`, `piege-ouvertures`). L'un d'eux présent : refus clair, code 2, renvoi à `urgence.sh integrite`. `disque` ne nettoie rien tant qu'une compromission est notée.
  - Alerte `audit-muet` encore en cours (`auditd` toujours arrêté ; sinon elle est périmée) : **avertissement seulement**, « oui » pour continuer (`deverrouiller.sh` : Ctrl-C pour ne pas ouvrir ; le volume s'ouvre, le site reste coupé). Écart à A3 tel qu'écrit (« refus clair ») décidé par le contrôleur : un refus dur bloquerait le volume à tort après un redémarrage. Le drapeau est lu même si l'e-mail n'est pas parti : `alerte.sh` écrit `audit-muet-depuis` (et `pieges-muets-depuis`) dès le premier constat, avant l'envoi ; urgence.sh et deverrouiller.sh le lisent aussi dans le dossier de secours en mémoire (`/run/shhdrop-alerte`, disque plein, A6).
  - **Aucun drapeau `ssh-inconnue` n'est écrit** : une clé désignée par `urgence.sh ssh-inconnue` est notée comme compromission présumée (c).
  - **A3 tel qu'appliqué** : refus dur (code 2) pour une compromission notée ou un piège ouvert ; avertissement + « oui » pour `audit-muet` ; aucun drapeau `ssh-inconnue`. `pieges poser`, qui effacerait les drapeaux du piège, est refusé de même (code 2).
  - `--force` seulement pour `remettre`, `deverrouiller.sh` et `pieges poser`, avec un avertissement explicite. `couper` n'est jamais bloqué.
  - Limite : la sauvegarde de la nuit n'est pas coupée par une compromission ; le stockage garde 30 jours (README §12.4, 9 décembre 2026, D42-110), les copies d'avant l'intrusion sont à télécharger tout de suite.
- **Disque plein ou dossier d'état non inscriptible** (A6) : aucun arrêt silencieux ; la mise à l'abri continue, les traces vont en mémoire (`/run`) si le disque est plein, et le message le dit (à copier avant tout redémarrage).

### Cas

- **`hors-ligne`**
  - Diagnostic : état des conteneurs (`docker ps -a`), volume monté, disque, dernière mise en ligne (`entretien.json`), `deploy.sh health`, `deploy.sh diagnose`.
  - Version en service arrêtée mais saine (image = image vérifiée inscrite dans `.release`) : propose de la relancer (`dc <version> up -d shhdrop caddy`), puis vérifie la santé.
  - Image différente de celle inscrite : passe au cas `integrite`.
  - Sinon, dit quoi regarder.
  - Verrou de compromission vérifié avant de relancer des conteneurs arrêtés (A3).
- **`volume`**
  - Verrou de compromission vérifié avant le contrôle d'intégrité (A3) : rien n'est ouvert s'il est posé.
  - Montre l'heure du démarrage et rappelle de vérifier la raison (maintenance de l'hébergeur ?).
  - Lance le contrôle rapide d'intégrité (`integrite.sh verifier --sans-courriel`).
  - Propre : propose `deverrouiller.sh` (saisie masquée existante).
  - Différences : passe au cas `integrite` sans déverrouiller. Contrôle impossible : rien n'est conclu, le volume reste fermé.
- **`redemarre`** : comme `volume` ; en plus, liste les connexions SSH depuis le registre (sans IP).
- **`integrite`**, le cœur ; voir §8.
- **`couper`** et **`remettre`**
  - `couper` arrête Caddy : le site est hors ligne et les utilisateurs sont protégés d'un code modifié. Il gèle aussi les créations (`deploy.sh admin freeze`) et écrit un drapeau `couper-volontaire` lu par `alerte.sh` : le contrôle de santé passe par `docker exec` et ne voit pas l'arrêt de Caddy, mais les contrôles du certificat (`certificat`, `certificat-bientot`) le verraient ; le drapeau les fait taire, et le bilan dit « site coupé volontairement depuis <date> ».
  - **Vague finale (A5)** : `couper` arrête aussi le relais TURN (même image, ports publics) et le minuteur des actions du tableau de bord (`shhdrop-action.timer`, `disable --now` : il ne repart ni au redémarrage, ni par `installer-surveillance.sh` tant que `couper-volontaire` existe). `docker stop`, jamais `rm` : les conteneurs restent pour l'enquête. Il vérifie ensuite que rien n'écoute plus sur 80, 443 et 3478 (`ss`, simulé dans les bancs). Un arrêt raté ou un port encore ouvert : « COUPURE INCOMPLÈTE », code 1, drapeau `couper-volontaire` **non** posé (il ferait taire les alertes du certificat à tort).
  - `remettre` relance les mêmes (Caddy, TURN, minuteur des actions, `enable --now`). Il est soumis au verrou de compromission (A3) ; `--force` passe outre avec un avertissement explicite, sur une machine neuve ou une fausse alerte établie.
- **`disque`**
  - Montre la place par grand dossier : images Docker, journald, sauvegardes locales, données.
  - Propose sans risque : `docker image prune` (images sans nom ; celles de `.release` et `.release.prev` sont étiquetées pour être gardées). **Aucun nettoyage tant qu'une compromission est notée** (A8 : l'image et le conteneur suspects du tri (a), étiquetés `shhdrop-preuve`, sont des preuves). Pas de `journalctl --vacuum-time` : le journal est en mémoire.
  - Rappelle `SHH_STORAGE_MAX`.
  - Ne touche jamais aux données des utilisateurs.
- **`sauvegarde`**
  - `systemctl status` et les dernières lignes du journal de `shhdrop-sauvegarde`, filtrées : pas d'IP.
  - Propose de relancer la sauvegarde (verrou de compromission d'abord : une relance peut faire sortir de la rétention une copie d'avant l'intrusion), puis dit si elle a réussi.
- **`certificat`**
  - Vérifie que le DNS pointe ici, que le port 80 répond et la date du certificat servi.
  - Propose de redémarrer Caddy (verrou de compromission d'abord ; rien si le site est coupé volontairement).
  - Rappelle la procédure README « Hébergeur et certificat ».
- **`domaine`** : affiche les échéances et ce qu'il faut faire chez le registraire ou l'hébergeur. Rien n'est faisable sur le serveur.
- **`materiel`** : mémoire et état SMART ; dit de demander à l'hébergeur, et de sauvegarder d'abord.
- **`signalements`** : `deploy.sh admin signales`, puis la commande de destruction (`deploy.sh admin destroy -`) et les délais légaux (24 h, 1 h).
- **`systeme`** : paquets de sécurité en attente (propose `apt-get upgrade` non interactif, comme le bouton du tableau de bord, après le verrou de compromission), horloge (`timedatectl`, relance de la synchronisation), unités en échec (`systemctl --failed`), charge ; redémarrage demandé : renvoie à la procédure README §5 (jamais lancé par le script).
- **`restauration`** : rappelle la procédure de `restaurer.sh` (README §12.5), à faire sur une autre machine.
- **`ssh-inconnue`**
  - Liste les clés de `authorized_keys`, avec empreinte et nom, et les connexions de la semaine.
  - Demande le numéro de la clé qui n'est pas à toi (Entrée : aucune) : désignée, c'est une compromission présumée, traitée par le cas `integrite` (traces **avant** tout retrait) ; le retrait de la clé n'est proposé qu'ensuite, et seulement s'il y a plus d'une clé.
- **`phrase`** : pose ou remplace `SHH_ALERTE_PHRASE`, en saisie masquée, deux fois.
- **`reglages`** (14 décembre, demande du propriétaire : moins de manipulations à la main) : note `SHH_SERVEUR_ECHEANCE` et `SHH_ALERTE_DKIM_SELECTEURS` dans `deploy/.env` (formats vérifiés, Entrée : inchangé), puis `integrite.sh refaire --attendu` avec cette seule différence ; affiche l'enregistrement CAA `accounturi=` lu dans le compte ACME de Caddy. Aucun secret. Le bilan renvoie à ce cas pour l'échéance non notée, le CAA non lié et le DKIM introuvable.
- **`pieges`** : pose, liste ou vérifie les pièges ; voir §9.

## 8. Cas `integrite` : version saine ou mise à l'abri

1. `urgence.sh` lit d'abord `dernier-ok` (date du dernier contrôle propre, pour la fenêtre de l'enquête, A10), puis `integrite.sh verifier --sans-courriel` donne la liste des différences (code 0 propre, 1 différences, autre : contrôle impossible).
2. **Tri**, en lecture seule :
   - **(a) Image du site seulement.** L'image qui tourne n'est pas l'image signée inscrite, et AIDE comme `dpkg --verify` ne trouvent rien d'autre. Seulement pour nos conteneurs (`shhdrop-shhdrop`, `shhdrop-caddy`, `shhdrop-relais-turn`) sur une autre empreinte ou une autre de nos images signées ; tout autre conteneur inattendu (mineur, porte dérobée) est classé (c), sans remise rapide.
     - **Classée compromission présumée, comme (c).** Remplacer l'image d'un conteneur demande le socket Docker, donc root ; `deploy.sh` vérifie toujours la signature, une installation ratée du propriétaire ne produit pas ce cas ; AIDE ne protège pas d'un root.
     - **Différence avec (c)** : après la mise à l'abri (point 3), le script propose en plus de **remettre vite la version signée** (`deploy.sh --apres-tri <liste> <empreinte en service>` : provenance et verrous revérifiés ; son contrôle d'intégrité d'avant n'accepte que la liste affichée, et la base refaite à la fin que cette liste et ses propres changements ; A1, A8), pour raccourcir la panne du site pendant qu'une machine neuve se prépare. C'est la « commande qui remet vite l'ancienne version » demandée, avec l'avertissement que la machine reste suspecte.
   - **(b) Mises à jour Debian.**
     - Tous les fichiers changés appartiennent à des paquets mis à jour à l'heure dite (`/var/log/dpkg.log`).
     - `dpkg --verify` les déclare conformes aux paquets officiels.
     - Le script le dit et propose `integrite.sh refaire "mises à jour Debian du <date>"` (avec `--attendu` : refusé si la liste a changé), après « oui ».
   - **(c) Tout le reste** (sshd, cron, `authorized_keys`, `/etc`, un piège ouvert…) : **compromission présumée**.
     - Revenir à l'ancienne version ne suffit pas : un intrus root resterait sur la machine.
     - Le script le dit en clair.
   - **Aucun fichier changé, mais un signal en cours** (`audit-muet`, `pieges-muets`) (A4 ; une clé SSH désignée inconnue est une compromission présumée (c), pas un signal sans fichier changé) : jamais « Rien de changé » ni code 0. Message « Aucun fichier changé, mais <signal> », traces prises et enquête lancée **sans « oui » et sans couper** (elles ne changent rien au système ; volume fermé : un « oui » de plus), puis question « Couper le site maintenant ? (oui) » ; code 1. (Un piège ouvert reste classé (c).)
3. **Mise à l'abri, cas (a) et (c)**, après « oui » :
   1. `couper` ;
   2. **traces complètes, IP comprises** (décision du propriétaire, 8 décembre 2026, D42-107) dans `<SHH_DATA_ROOT>/urgence/<date>/` (volume chiffré, 0700 root) : processus et leurs lignes de commande, connexions réseau ouvertes (`ss -tupan`), services, crontabs, clés autorisées, fichiers changés et leurs dates, utilisateurs, `last`, journal de sshd en mémoire (journald), liste des modules du noyau ; **un manifeste unique `SHA256SUMS`** de tous les fichiers des traces (processus, réseau… et ceux de l'enquête) est écrit, et sa **seule** empreinte est affichée et envoyée aussitôt par e-mail (copie datée hors du serveur, sans IP ni secret ; A11) : preuve que les traces n'ont pas été changées. Plus de 15 empreintes à recopier ;
      - **seulement** dans ce cas (compromission présumée, (a) ou (c)), sur un signal en cours sans fichier changé (A4), ou par `enquete` lancée par le propriétaire ; jamais par un minuteur ;
      - les connexions ouvertes contiennent aussi les adresses des visiteurs présents à ce moment : données personnelles gardées pour la seule enquête ; le script dit au propriétaire de **copier les traces hors du serveur** (`ssh … sudo tar -C … -cf - . > traces.tar`), de **vérifier la copie** (`sha256sum -c SHA256SUMS`, puis l'empreinte de `SHA256SUMS` comparée à celle de l'e-mail), puis de les **effacer du serveur** (`urgence.sh traces effacer`), et de les détruire à la fin de l'enquête (au plus tard 6 mois ; si une plainte est déposée, à la fin de la procédure, 9 décembre 2026, D42-110 ; durée inscrite au registre des traitements). Destinataires possibles, seulement : police ou gendarmerie (plainte), avocat, CNIL (notification d'une violation, art. 33) ;
      - une ligne `TRACES` dans le bilan du lundi tant qu'elles restent sur le serveur ;
      - **volume chiffré fermé** (pas déverrouillé, ou démonté) : les traces ne peuvent pas aller dans `<SHH_DATA_ROOT>/urgence/`. Le script le dit et avertit que l'autre dossier est sur le **disque système, non chiffré**. Après un « oui » de plus, il les met dans `/root/urgence/traces-<date>/` (0700 root) ; sans ce « oui », aucune trace n'est prise et le reste de la mise à l'abri continue. Elles suivent les mêmes règles : copiées hors du serveur, effacées du serveur, détruites au plus tard 6 mois après. La ligne `TRACES` du bilan doit **aussi** détecter ce dossier (`/root/urgence/traces-*`), pas seulement `<SHH_DATA_ROOT>/urgence/` ;
   3. rien n'est effacé, pas de redémarrage.
   4. **Remise de la version signée, (a) seulement** (A8) : proposée après la mise à l'abri, donc **après** les traces ; le conteneur suspect est gardé (décrit dans les traces, copié en image `shhdrop-preuve:conteneur-<date>`, son image étiquetée `shhdrop-preuve:image-<date>`, jamais supprimés) et `urgence.sh disque` ne nettoie rien tant qu'une compromission est notée ; la base d'intégrité n'est pas refaite en aveugle : le contrôle d'avant de `deploy.sh --apres-tri` n'accepte que la liste triée, la base refaite à la fin que cette liste et les changements de `deploy.sh` (A1). Remise réussie : drapeau de coupure retiré ; en échec : le site reste coupé (code 2). Version de préproduction en service (`preprod:…`) : remise non proposée, et dit (`deploy.sh --apres-tri` ne remet qu'une version signée).
   5. **Disque plein** (A6) : les traces vont en mémoire (`/run`), le message le dit.
4. **Analyse des accès à changer**, toujours affichée en cas (c) et dans le rapport. C'est un tableau :

   | Accès | Pourquoi | Comment |
   |---|---|---|

   - Contenu : une ligne par accès, tirée de `secret.sh --liste`, plus les accès hors serveur : clé SSH, compte GitHub, registraire, compte OVH, mot de passe SMTP des alertes, accès aux sauvegardes, jeton du tableau de bord, secret TURN, clé du serveur du compte, et la **phrase de reconnaissance** (lue dans `deploy/.env` ; nouvelle phrase sur la machine neuve, `urgence.sh phrase` ; jusque-là toute alerte est suspecte, A12).
   - Les accès touchés dépendent du tri :
     - (c) : tous, et la clé du serveur du compte avec la note du README §6 (décision du propriétaire) ;
     - (a) : tous aussi (root présumé), en commençant par ceux montés dans le conteneur.
   - Rappel : suivre le plan d'incident du README §6, **dans son ordre** (A12) : 1) couper ; 2) traces et enquête ; 3) CNIL sous 72 h si des données personnelles ont pu être touchées ; 4) ancienne machine : réseau coupé, gardée éteinte pour l'enquête, jamais réutilisée ; 5) machine neuve, bases `comptes.db` et `paiements.db` reprises de la sauvegarde d'**avant** la date d'entrée (pas la plus récente), `secrets/` et `caddy/` jamais repris ; 6) changer **tous** les accès depuis un autre poste, phrase de reconnaissance comprise. Plus de « ne reprendre que les données chiffrées » (tout le volume est chiffré, `secrets/` et `caddy/` compris : consigne contradictoire).

## 8 bis. Enquête : retracer tout le chemin de l'attaque (`urgence.sh enquete`)

Demande du propriétaire (8 décembre) : retrouver par où l'intrus est entré, ce qu'il a vu, téléchargé ou modifié, les commandes qu'il a tapées (SSH ou autre), et comment corriger. Bref, l'« arbre de l'attaque ».

### Ce qui se reconstruit après coup (sans rien préparer)

Le cas `enquete` est lancé automatiquement par `integrite` en (a) et (c), ou seul. Il ne fait que lire, puis écrit dans le dossier des traces (§8, IP comprises).

1. **Chronologie** : tous les fichiers du système (hors volume des données) créés, modifiés ou changés dans la fenêtre de l'incident, triés par heure :
   - la fenêtre va jusqu'à maintenant ; elle commence au **plus ancien** de : `dernier-ok` d'avant (lu **avant** le contrôle que lance `urgence.sh`, qui le récrirait à « maintenant »), **première** ouverture d'un piège depuis la pose (4e champ de `piege-ouvertures`, « <nombre> <n°…> <dernière> <première> »), première connexion SSH à clé inconnue du registre (35 jours), **début** de l'alerte `audit-muet` (`audit-muet-depuis`, jamais déplacé par les rappels) ; à défaut, 7 jours ; `--depuis` l'élargit (A10). Le journal d'audit est lu en entier : `audit.log` et tous les `audit.log.N` présents, du plus ancien au plus récent. Banc : « piège ouvert, rien modifié » donne la bonne porte et l'ouverture du piège dans la chronologie ;
   - on lit `mtime`, `ctime` et `btime` (la date de création, sur ext4) ;
   - le `ctime` ne se règle pas à la main, contrairement au `mtime`.

   Le volume des données en est exclu : l'entretien y remet les dates à zéro chaque minute.
2. **Persistance**, chaque point étant comparé à l'état sain quand il existe :
   - comptes et groupes nouveaux ou changés, `sudoers` ;
   - toutes les `authorized_keys` ;
   - crontabs et minuteurs systemd ;
   - unités systemd nouvelles ;
   - `/etc/ld.so.preload`, modules du noyau ;
   - profils de shell (`.bashrc`, `/etc/profile.d`) ;
   - configuration de `sshd` et de PAM ;
   - conteneurs et images Docker nouveaux ;
   - binaires SUID nouveaux.
3. **Processus et réseau vivants** :
   - processus avec leur ligne de commande, leur dossier, leur parent et leur heure de départ ;
   - exécutables effacés mais encore en marche, copiés dans les traces ;
   - ports en écoute et connexions ouvertes, avec leur programme (IP gardées).
4. **Téléchargements et outils déposés** :
   - fichiers nouveaux dans `/tmp`, `/var/tmp`, `/dev/shm`, `/root`, `/home`, `/opt` et `/usr/local` ;
   - chacun est copié dans les traces, avec son empreinte SHA-256 et son type.
5. **Commandes déjà visibles** :
   - historiques de shell de chaque compte (souvent effacés par un intrus : leur absence ou leur vidage est signalé) ;
   - journal en mémoire (journald, depuis le démarrage) ;
   - journal des mises en ligne et des actions du tableau de bord ;
   - évènements Docker ;
   - `dpkg.log` et `apt/history.log`.
6. **Connexions SSH** : notre registre donne l'heure, le compte et l'empreinte de la clé de chaque connexion des 35 jours. Une connexion pendant la fenêtre, avec une clé inconnue ou à une heure où ce n'était pas toi, est une porte d'entrée probable.

### Ce qui demande un enregistrement préalable : les commandes et les fichiers lus

Après coup, Linux ne dit pas quelles commandes ont été lancées ni quels fichiers ont été lus. Il faut l'enregistrer **avant** l'attaque. Proposé :

- **`auditd`** (paquet Debian) enregistre :
  - chaque commande lancée sur la machine (`execve`, avec ses arguments, son compte et son heure) ;
  - chaque ouverture des fichiers sensibles : `deploy/.env`, secrets, clés SSH, `/etc/shadow`, `sudoers`, configuration SSH, pièges.
- **En mémoire seulement** :
  - le journal est écrit dans un `tmpfs` de taille bornée (journal de 256 Mo : 8 fichiers de 32 Mo, réglable, rotation ; tmpfs de 288 Mo, la marge d'un fichier, agrandi tout de suite à l'installation ; 64 Mo avant la vague finale, A13), **jamais sur le disque** ; couverture estimée le 8 décembre : de l'ordre de 9 jours sur une machine calme (`alerte.sh` fait 88 % du bruit à vide), moins avec beaucoup de robots SSH ou de commandes ;
  - la règle « aucune IP sur disque » reste donc tenue hors incident ;
  - les messages de connexion PAM, qui portent l'adresse IP, sont exclus du journal, ainsi que `CRYPTO_KEY_USER` et `CRYPTO_SESSION` de `sshd` (adresse IP, A20) ;
  - au moment d'un incident, `enquete` copie ce journal dans les traces.
- **Exception à « une heure au plus en mémoire »** (règle des journaux de la machine, README §1) : ce journal peut garder des adresses IP (arguments d'une commande tapée, message lié à une connexion qui n'est pas un message PAM exclu) **plus d'une heure**, jusqu'au redémarrage ou jusqu'à ce que la rotation l'écrase. Il n'est jamais sur le disque ; il n'est copié que dans les traces d'un incident (D42-107, §8), avec leur durée de 6 mois au plus. Inscrit au registre des traitements.
- **Règles verrouillées** (`-e 2`) : un intrus ne peut plus changer les règles sans redémarrer, et un redémarrage t'envoie déjà un URGENT.
  - **Qui verrouille** (constructeur, 8 décembre) : au démarrage, les règles sont chargées **sans verrou** et sans celles du volume chiffré (pas encore monté : une surveillance posée avant viserait le dossier vide sous le point de montage). `deverrouiller.sh` (étape « 2 bis »), juste après le montage, ajoute la surveillance des secrets du volume (`deploy/audit-volume.rules`) puis pose `-e 2`. Entre un redémarrage et le déverrouillage, les règles ne sont donc pas verrouillées : le site est hors ligne et l'URGENT `volume` est déjà parti.
  - Une fois verrouillées, de nouvelles règles (mise à jour, pièges reposés) attendent le **prochain redémarrage** : `installer-surveillance.sh` le dit et le bilan du lundi aussi ; ce n'est pas un échec.
  - `/etc/audit/audit.rules` (et `.prev`), réécrits en 0640 par `augenrules`, contiennent les chemins des pièges : remis en 0600 à chaque démarrage d'`auditd`.
  - Ces deux fichiers, **générés** à chaque démarrage, sont hors de la base AIDE ; `rules.d/*.rules` et `auditd.conf` y restent (A2). Sinon, un redémarrage qui charge de nouvelles règles donnait une fausse compromission (c).
- **`alerte.sh`** envoie l'URGENT `audit-muet` si `auditd` s'arrête, si ses règles ne sont pas verrouillées alors que le volume est ouvert, si elles l'ont été sans la surveillance des secrets du volume, si notre fichier de règles a été effacé (A16), ou si le journal déjà tourné ne couvre plus que moins de 6 h (vidé de force ?). Tant qu'elle dure et que `auditd` est arrêté, `urgence.sh` et `deverrouiller.sh` avertissent (§7) et `deverrouiller.sh` ne remet pas le site en ligne.
- **Coût** : un peu de processeur à chaque commande lancée. Les commandes de santé des conteneurs sont exclues, pour ne pas remplir la mémoire.
- **Bruit des robots SSH** (version 1.0.5, propriétaire, 8 décembre : « fais au mieux ») : chaque connexion entrante, même refusée, fait relancer `sshd` par lui-même avant l'authentification (`sshd -R` ; depuis OpenSSH 9.8 et 10, `sshd-session` puis `sshd-auth`, avec l'argument `-R`). Ces lancements, sans session (`auid` non posé), sont exclus (`deploy/audit.rules`, avant la règle des commandes ; un programme absent de la machine : règle retirée à l'installation). Tout ce qui est lancé ensuite (même par un `sshd` attaqué avant connexion) a un autre `exe` et reste enregistré, comme tout ce que fait une session ouverte. Les connexions refusées ne sont dans aucun e-mail (l'e-mail de connexion part à l'ouverture d'une session ; le bilan ne liste que les sessions). Limite : les lectures de fichiers de `/etc/ssh` par un `sshd` ancien (avant 9.8, qui relit sa configuration à chaque connexion) restent enregistrées (« sensible », par un service) : une surveillance (`-w`) ne se filtre pas par programme sans changer sa forme.
- **Bruit de nos propres minuteurs** (A13) : ils remplissaient le journal en quelques heures. `entretien-action.sh` sort sans lancer de commande quand son dossier de demandes est vide (builtins de bash) ; mesure avant et après avec le vrai `auditd` dans le rapport du lot. On **n'exclut pas** les commandes de service par `exe=/bin/bash` : une porte dérobée lancée par un service doit rester visible.
- **Limites, dites honnêtement** :
  - un redémarrage efface le journal ;
  - un intrus root et averti peut arrêter `auditd` (alerte), ou vider la mémoire avant qu'on la copie ;
  - les lectures des fichiers ordinaires ne sont pas suivies, seulement celles de la liste sensible.

### Le rapport d'enquête

`<traces>/enquete.txt` contient :

- **résumé** en tête (ajouté par le constructeur, 8 décembre), les trois questions du propriétaire, chacune avec sa certitude : depuis quand, environ (et la commande `enquete --depuis AAAA-MM-JJ` pour élargir quand la plus ancienne trace touche le bord de la fenêtre) ; combien de visites (traces séparées de plus de 30 min, ou nouvelle connexion SSH à clé inconnue) ; est-il encore là : oui, non ou impossible à dire (sessions ouvertes autres que celle du propriétaire, processus lancés pendant une visite et toujours vivants) ; sauf « non », la première commande proposée est `urgence.sh couper` ;
- **chronologie unique** : fichiers, connexions SSH, commandes d'`auditd`, démarrages et mises en ligne, triés par heure ;
- **porte d'entrée probable**, avec les éléments à l'appui. Les pistes sont classées : clé SSH, conteneur du site (évasion), compte de l'hébergeur (console de secours, avec redémarrage), mise en ligne (Release ou GitHub), inconnue ;
- **ce que l'intrus a vu, téléchargé, modifié ou lancé** ;
- **comment corriger** :
  - fermer la porte d'entrée trouvée ;
  - changer les accès (tableau §8) ;
  - réinstaller ;
  - points à vérifier sur la machine neuve.

Ce rapport est une **aide**, pas une preuve certaine. Chaque conclusion dit sur quoi elle repose et ce qui reste inconnu. « Non » (encore là) veut dire « rien trouvé » : un intrus habile peut effacer ses traces.

Fichiers à côté de `enquete.txt` : `fichiers/` (copies des outils déposés et des exécutables effacés encore en marche ; jamais un piège ni un fichier qui contient un secret), `empreintes.txt`, `SHA256SUMS` (manifeste de tout le dossier, §8, A11), `fichiers-modifies.txt` (tous les autres fichiers changés dans la fenêtre, hors chronologie), `audit/` (journal d'`auditd`), `journal.txt` (journald depuis le démarrage). Dossier de travail en mémoire (`/run`), effacé à la fin.

## 9. Pièges (`deploy/pieges.sh`, cas `urgence.sh pieges`)

- **Pose**
  - `urgence.sh pieges poser` crée 3 à 5 faux fichiers aux noms tentants, tirés au hasard d'une liste, dans des dossiers que visite un intrus : `/root`, `/root/.ssh`, `/etc`, `/opt`, `/var/backups`.
  - Exemples de noms : `id_ed25519_ancien`, `env.bak`, `sauvegarde-cles.tar`, `.aws/credentials`.
  - **Jamais dans le dépôt** (`/opt/shhdrop` : copie sale, `deploy.sh` refuserait d'installer).
  - **Intégrité** : poser les pièges crée des différences AIDE ; la pose se termine donc par `integrite.sh refaire "pièges posés"`, chemins affichés à l'écran seulement (le journal des bases ne garde que la raison).
  - **Vague finale** : la pose commence par `integrite.sh verifier --sans-courriel` ; des différences → arrêt avant tout changement, liste masquée et renvoi à `urgence.sh integrite` (A1). Le service des pièges est relancé **avant** `integrite.sh refaire`, les règles d'audit des pièges (`installer-surveillance.sh`) sont écrites avant la nouvelle base (`refaire --attendu`), et le drapeau `pieges-pose` est posé pendant la pose (15 min au plus) : `alerte.sh` ne conclut rien des pièges, pas d'URGENT `pieges-muets` pendant une pose, et `urgence.sh integrite` dit « pose en cours » (A18).
  - Le contenu est du faux réaliste, tiré au hasard. Aucun vrai secret.
  - Fichiers en 0600 root.
  - `poser` **n'affiche jamais les chemins** (ni à l'écran, ni dans la sortie d'`integrite.sh refaire`, masquée) : pour les voir, `sudo cat /etc/shhdrop/pieges`, dans la propre fenêtre SSH du propriétaire. `poser` vaut acquittement : une alerte en cours est archivée sans chemin (`piege.ancien`), puis effacée. Pour cette raison, `urgence.sh pieges poser` est refusé (code 2) tant que `piege` ou `piege-ouvertures` existe, sauf `pieges poser --force` (machine neuve, ou ouverture établie comme venant du propriétaire).
- **Liste** : dans `/etc/shhdrop/pieges` (0600 root), **pas dans `deploy/.env`**, que tous les scripts lisent. Elle n'est jamais dans le dépôt ni dans un e-mail ; l'e-mail dit seulement « piège n°2 ouvert ». `integrite.sh` remplace lui aussi, dans son e-mail et son texte, le chemin d'un piège (ou de la liste) par « piège n°k » (aujourd'hui il enverrait le chemin d'un piège modifié).
- **Surveillance**
  - Service `shhdrop-pieges.service` : `inotifywait -m -e open,modify,attrib,move_self,delete_self --fromfile /etc/shhdrop/pieges` (`move_self`, et non `move` : un piège est un fichier surveillé lui-même, `move` ne vaut que pour un dossier).
  - **Tout ou rien** : un seul piège absent, le service refuse de démarrer (relancé par systemd, il échoue encore) et l'URGENT `pieges-muets` part. Quand la surveillance reprend, aucun e-mail « Rétabli » (voulu). Au plus un e-mail par 10 minutes, tous pièges confondus (quota d'envoi) ; les ouvertures suivantes sont comptées (`piege-ouvertures`) et dites dans l'e-mail d'après ; un e-mail raté est renvoyé par `alerte.sh`.
  - `--fromfile`, pour que la liste ne paraisse pas dans `ps`.
  - Il dépend du paquet Debian `inotify-tools`, signé par Debian, installé par `installer-surveillance.sh`.
  - À un évènement : URGENT « un piège a été ouvert » **envoyé tout de suite**, sans attendre les 15 min, avec l'heure et le numéro du piège (inotify ne donne pas le programme : il n'est pas annoncé). Puis drapeau pour `alerte.sh`.
- **Faux positifs**
  - Le contrôle d'intégrité de la nuit lit tous les fichiers, y compris les pièges et `/etc/shhdrop/pieges`. Pendant qu'il tient son verrou, les ouvertures sont ignorées : `integrite.sh` pose un drapeau que le service lit.
  - AIDE n'a donc pas besoin d'exclure les pièges, et sa configuration ne les révèle pas.
  - Toute autre ouverture, même par le propriétaire (`grep -r`), alerte. C'est voulu.
- **Service arrêté** (ou liste vide ou effacée) : `alerte.sh` envoie l'URGENT `pieges-muets`. Avant la vague finale, une liste effacée faisait taire l'alerte jusqu'au contrôle de la nuit (A16).
- **Fenêtre de faux positif** : un évènement causé par AIDE, lu juste après la fin du contrôle (quelques millisecondes), peut donner une fausse alerte. Accepté.
- **Limites, dites dans le README** :
  - un intrus root et averti peut trouver la liste (fichier, `/proc` du service) ou lire le disque brut sans ouvrir les fichiers ;
  - les pièges attrapent les intrus pressés et les outils automatiques, pas un expert patient ;
  - ils ne remplacent pas AIDE ni l'e-mail SSH.

## 10. Seuils et bilan (`alerte.sh`)

- **Disque** : **déjà** URGENT à 90 % (données, système et inodes ; code actuel, `alerte.sh`) et « bientôt » à 75 % ; on garde ces deux seuils (l'aperçu du 8 décembre disait 95 % par erreur). Seul changement : la projection « plein dans N jours » vise 90 % au lieu de 95 %. Cohérent avec le feu du tableau de bord : moins de 10 % libre.
- **Bilan du lundi**
  - **Titre** : « Tout est OK » au lieu de « Tout va bien ». Une section sans problème affiche « Tout est OK » à droite de son titre (avant : « ✓ tout bon »).
  - **Les problèmes en premier** : un bloc « À traiter en premier » juste sous le bandeau liste chaque point rouge puis orange, chacun avec sa commande `urgence.sh`.
  - **Signalé : conflit avec D42-72**, la règle « chaque information une seule fois », que les bancs vérifient.
    - Correction proposée : un point placé dans ce bloc n'est plus répété dans sa section.
    - La section dit seulement « 1 à traiter, voir en haut ».
    - Le banc anti-doublon reste valable ; « Tout est OK » rejoint « ✓ tout bon » dans ses exceptions.
  - **État des défenses** (A16), dans la section intégrité : pièges (nombre, surveillance active), phrase posée ou non, règles d'audit verrouillées, base d'intégrité présente et date du dernier contrôle propre. « Tout est OK » seulement si ces défenses sont en place ; une défense effacée (liste des pièges, fichier de règles, état d'intégrité) est une alerte, jamais un silence.
  - **`verifier-site`** (A16) : si l'API GitHub est lisible (jeton du bilan), le bilan lit les 3 derniers passages terminés : ✅ seulement si le dernier a réussi et date de moins de 3 h ; un échec seul, ou un contrôle arrêté depuis plus de 3 h : ⚠️ ; 3 échecs de suite : ❌ ; sans jeton ni `jq`, « non vérifiable », jamais ✅.
  - **Envoi raté** (A15) : le fichier `envoi-echec` est affiché en rouge par le bilan, `deploy/etat.sh` et la fin de `deploy.sh`, avec `sudo <dépôt>/deploy/alerte.sh --essai` (code 0 envoyé, 1 raté, 2 `SHH_ALERTE_A` absente). `deploy.sh` dit aussi « ALERTES : NON RÉGLÉES » à la fin si `SHH_ALERTE_A` ou le mot de passe SMTP manque.

## 10 bis. Promesse publique et registre (D42-107)

- **Textes publics du site inchangés** (décision du propriétaire, 8 décembre : « ils n'ont pas tout à savoir »). La phrase « aucune adresse IP enregistrée » reste telle quelle.
- **Risque signalé, accepté par le propriétaire** (gravité moyenne, juridique) :
  - pendant un incident, cette phrase devient inexacte ;
  - le RGPD (art. 12 et 13) demande d'informer des traitements, même en termes généraux ;
  - une promesse fausse peut aussi être vue comme une pratique trompeuse.
- **Correction proposée, non retenue pour l'instant** : une phrase générale qui ne dit rien de la défense. Par exemple : « en cas d'attaque contre le serveur, des données techniques peuvent être gardées pour l'enquête, 6 mois au plus ».
- **Registre des traitements** (`docs/juridique/registre-traitements.md`, obligation de l'art. 30, non publié sur le site) : nouvelle ligne « traces d'incident de sécurité ». Base : intérêt légitime (sécurité). Durée : 6 mois au plus ; en cas de plainte, jusqu'à la fin de la procédure (9 décembre 2026, D42-110). Accès : propriétaire seul ; destinataires : police ou gendarmerie (plainte), avocat, CNIL.
- `docs/regles-projet.md` : la règle « Aucune adresse IP enregistrée sur disque » reçoit cette seule exception.

## 11. Ce qui ne change pas

- Cadence des e-mails décidée le 8 décembre : URGENT au début, puis 1 par jour au plus ; « À prévoir » seulement dans le bilan.
  - Exception : l'e-mail des pièges part tout de suite.
- Aucune ressource externe dans les e-mails.
- Texte échappé.
- Pas de lien cliquable : les commandes se copient.

## 12. Tests (bloquants, `make lint-deploy`)

- **`test-courriel.sh`** :
  - encadrés « raison » et « À faire » rendus ;
  - commandes échappées ;
  - phrase présente quand elle est posée, absente sinon ;
  - aucun doublon.
- **`test-alerte.sh`** :
  - chaque clé d'alerte a un objet clair, une raison et une commande `urgence.sh` d'un cas qui existe ;
  - seuil 90 % et projection vers 90 % ;
  - bloc « À traiter en premier » ;
  - « Tout est OK » ;
  - `couper-volontaire` fait taire les alertes du certificat et apparaît dans le bilan ;
  - le chemin des commandes est le vrai dossier du dépôt (banc lancé hors de `/opt/shhdrop`).
- **`test-urgence.sh`** (nouveau), avec des commandes simulées (docker, systemctl, integrite.sh) comme les autres bancs :
  - chaque cas, à blanc ;
  - aucune action sans « oui » ;
  - tri (a), (b), (c) de l'intégrité ; (a) propose la remise de la version signée après la mise à l'abri ;
  - copie du dépôt modifiée : avertissement et lecture seule ;
  - `remettre` refusé après une compromission présumée ;
  - hors incident, le rapport ne contient ni IP ni secret ; en incident, les traces gardent les IP mais jamais un secret de `secret.sh` (test avec une IP et un secret piégés dans l'environnement simulé) ; traces seulement en (a) et (c) ;
  - `traces effacer` efface et le bilan cesse d'afficher `TRACES` ;
  - jamais de `reboot`.
- **Vague finale** (bancs des lots) : verrou de compromission sur `volume`, `redemarre`, `hors-ligne`, `remettre`, `deverrouiller.sh` (avant `cryptsetup`) ; `couper` qui arrête Caddy, TURN et le minuteur des actions, « COUPURE INCOMPLÈTE » sans drapeau ; `couper` permis copie modifiée ; signal sans différence (A4) ; fenêtre de l'enquête sur « piège ouvert, rien modifié » (A10) ; `SHA256SUMS` (A11) ; « oui » sans casse (A9) ; installations arrêtées devant une base sale (A1) ; un seul URGENT au redémarrage (A17) ; envoi raté non noté comme envoyé (A15) ; disque plein (A6).
- **`test-pieges.sh`** (nouveau) :
  - pose dans un dossier temporaire ;
  - ouverture qui envoie un URGENT ;
  - ouverture pendant le verrou d'intégrité ignorée ;
  - liste absente de la sortie et des e-mails, y compris celui d'`integrite.sh` ;
  - service muet détecté.
- **ShellCheck** sur les nouveaux scripts.

## 13. Laissé au constructeur

- Les mots exacts des raisons et des explications. Ils doivent tenir en une phrase et une ou deux lignes, au tutoiement.
- La liste des noms de pièges et le format du faux contenu.
- La façon de simuler `inotifywait` dans le banc.
- L'ordre de livraison, en commits verts successifs :
  1. modèle d'e-mail et objets ;
  2. seuils et bilan ;
  3. `urgence.sh` ;
  4. pièges ;
  5. README.

## 14. Vague finale (8 décembre) : arbitrages A1 à A18

Relectures indépendantes « avant, pendant et après une attaque », puis arbitrages du contrôleur. Ils s'imposent au code et sont décrits aux sections indiquées ; le README (§3.6, §4, §5, §6, §12.5) les reprend pour le propriétaire. Ordre d'installation de la 1.0.4 sur un serveur existant : README §3.6.

| # | Ce qui change | Où ici |
|---|---|---|
| A1 | Base d'intégrité jamais refaite en aveugle : `deploy.sh` (par `commun.sh`), `preprod.sh`, `secret.sh`, `admin-jeton.sh`, `pieges poser` contrôlent d'abord et s'arrêtent sur des différences (liste masquée, `urgence.sh integrite`) ; les e-mails ne conseillent plus `refaire` ; première installation : première base sans contrôle ; `deploy.sh --apres-tri` pour le tri (a) ; base non refaite à la fin d'une installation : liste acceptée par le contrôle d'avant gardée dans `/var/lib/shhdrop-integrite/attendu-installation` (0600) avec la commande `integrite.sh refaire --attendu <ce fichier> "<raison>"`, `urgence.sh integrite` seulement si elle refuse | §5, §8, §9 |
| A2 | `/etc/audit/audit.rules` et `.prev` (générés) hors de la base AIDE | §8 bis |
| A3 | Verrou de compromission sur `volume`, `redemarre`, `hors-ligne`, `remettre`, les actions de `sauvegarde`, `certificat`, `systeme` (et aucun nettoyage de `disque`), `deverrouiller.sh`, et `pieges poser` : refus dur (code 2) pour une compromission notée ou un piège ouvert, avertissement + « oui » pour `audit-muet` (drapeau lu même si l'e-mail a échoué), aucun drapeau `ssh-inconnue` ; `--force` pour `remettre`, `deverrouiller.sh` et `pieges poser` seulement | §7 |
| A4 | Signal en cours sans fichier changé : traces, enquête, question « couper ? », code 1 | §8 |
| A5 | `couper` arrête Caddy, TURN et le minuteur des actions, vérifie les ports, « COUPURE INCOMPLÈTE » | §7 |
| A6 | Disque plein : rien ne s'arrête en silence (urgence et alerte) | §6, §7, §8 |
| A7 | Mise à jour refusée distinguée d'une modification locale ; `couper` toujours permis | §7 |
| A8 | Tri (a) : traces avant, conteneur suspect gardé (copié en image), remise par `deploy.sh --apres-tri` ; `disque` ne nettoie rien après une compromission | §7, §8 |
| A9 | « oui » sans casse ni espaces autour | §7 |
| A10 | Fenêtre de l'enquête : le plus ancien des signaux, `dernier-ok` lu avant le contrôle | §8, §8 bis |
| A11 | Manifeste unique `SHA256SUMS`, une empreinte affichée et envoyée par e-mail ; `sha256sum -c` après la copie | §8, §8 bis |
| A12 | Plan d'incident ordonné (README §6) ; phrase de reconnaissance dans les accès à changer | §8 |
| A13 | Journal d'audit en tmpfs de 256 Mo (8 × 32 Mo) ; minuteurs moins bavards ; couverture estimée ≈ 9 jours à vide | §8 bis |
| A14 | Limites de temps ; contrôles de sécurité avant les contrôles réseau | §6 |
| A15 | État posé seulement après un envoi réussi (SSH compris) ; `envoi-echec` affiché ; `alerte.sh --essai` ; `non-envoye` des connexions SSH | §5, §6, §10 |
| A16 | Bilan : état des défenses ; défense effacée = alerte ; `verifier-site` daté | §6, §9, §10 |
| A17 | Un seul URGENT au redémarrage (commande `redemarre`), `volume` comptée comme envoyée, `serveur` tu 30 min, un seul « Rétabli » | §6 |
| A18 | `pieges poser` : service relancé et règles d'audit écrites avant `refaire --attendu`, drapeau `pieges-pose` pendant la pose | §9 |
| A20 | `deploy/.env` lisible avec la phrase : jamais refusé, remis en 0600 par `deploy.sh`, signalé au bilan ; `CRYPTO_KEY_USER` et `CRYPTO_SESSION` exclus du journal d'audit | §5, §8 bis |

**Relecture finale de la 1.0.4** (correctifs du 8 décembre) : enquête sur tous les journaux d'audit tournés (I1) ; plus de faux URGENT intégrité pendant une installation ni de doublon après un incident (I2) ; `urgence.sh phrase` attend le format réel d'`integrite.sh` (`changé-droits` si `.env` était lisible, I3) ; conteneur étranger en (c) (I4) ; débuts d'alerte gardés pour la fenêtre (I5) ; drapeau du signal écrit même si l'e-mail échoue (I6) ; minuteur des actions désactivé par `couper` (M1) ; plus de `refaire` en aveugle conseillé (M2) ; `pieges poser` verrouillé (M3) ; pas de remise rapide en préproduction (M4) ; ligne SSH illisible dite puis retirée (M6). §6, §7, §8, §8 bis, §9.

**Décidé** (A19, 9 décembre 2026, D42-110) : traces gardées 6 mois au plus, ou, si une plainte est déposée, jusqu'à la fin de la procédure (§8, §10 bis) ; destinataires : police ou gendarmerie, avocat, CNIL. Sur le serveur, la règle ne change pas : copiées puis effacées, ligne ❌ au bilan au-delà de 6 mois (une plainte ne justifie pas de les laisser sur le serveur).
