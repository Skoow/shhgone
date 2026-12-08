# Alertes qui disent quoi faire : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**But :** chaque e-mail de problème donne la raison, l'explication et une commande `urgence.sh <cas>`, qui diagnostique puis agit après « oui ». Le plan ajoute aussi les pièges, la phrase de reconnaissance et les traces d'incident.

**Architecture :**
- Le texte brut des e-mails reste la source : deux nouvelles formes de lignes (`Raison :` et `À faire :`) deviennent des encadrés HTML dans `courriel.sh`.
- `alerte.sh` associe chaque clé d'alerte à un objet clair, une raison et un cas.
- Un nouveau `urgence.sh` porte tous les cas. Comme `alerte.sh`, il remplace chaque commande système par une variable d'essai (`lire SHH_URGENCE_<X> …`) pour les bancs.
- Un nouveau `pieges.sh` pose et surveille les pièges (inotifywait).

**Pile :** Bash 5, ShellCheck 0.11.0, bancs `deploy/test-*.sh` lancés par `make lint-deploy`.

**Conception :** `docs/conception/specs/2026-12-08-alertes-urgence-design.md` (D42-107). À lire avant chaque tâche.

## Contraintes globales

- Tutoiement dans tous les textes d'e-mail et de `urgence.sh`.
- **Commande dans un e-mail** : seulement `sudo <dépôt>/deploy/urgence.sh <cas>`.
  - `<dépôt>` est le vrai dossier, calculé : `$(cd "$here/.." && pwd)`. Jamais `/opt/shhdrop` en dur.
  - Exceptions déjà connues : `deploy.sh`, `integrite.sh`.
- **Jamais** dans `urgence.sh` : `reboot`, `shutdown`, `rm` de traces, `integrite.sh refaire` sans « oui » et sans la liste affichée.
- Aucune action sans la réponse exacte `oui` sur l'entrée standard.
- **IP sur disque** : seulement dans les traces d'incident, cas (a) ou (c) (D42-107), dans `$SHH_DATA_ROOT/urgence/<AAAAMMJJ-HHMMSS>/`, en 0700.
  - Ailleurs, toute IPv4 ou IPv6 est remplacée par `[IP masquée]` avant l'écriture.
  - Aucun secret de `secret.sh --liste` n'est jamais écrit.
- **Liste des pièges** : `/etc/shhdrop/pieges` (0600). Jamais dans le dépôt, `deploy/.env`, un e-mail ou une sortie. On écrit « piège n°k ».
- **Disque** : URGENT à 90 % et « bientôt » à 75 % (inchangés). La projection vise 90 % au lieu de 95 %.
- **Commits** :
  - auteur et committer `Skoow <190851638+Skoow@users.noreply.github.com>`, signés `-S` ;
  - aucune mention d'outil ;
  - sur `main` ;
  - `make lint-deploy` vert avant chaque push.
- Chaque nouveau script et chaque nouveau banc sont ajoutés à `lint-deploy` dans le `Makefile`.

## Points de vigilance de la revue

1. **Copie du dépôt modifiée.**
   - Attendu : `urgence.sh` avertit, puis reste en lecture seule, sans jamais proposer d'action.
   - Test : tâche 3, `copie_modifiee`.
2. **Réponse autre que `oui`** (`o`, `OUI `, vide, fin de l'entrée).
   - Attendu : aucune action.
   - Test : tâche 3, `refus_sans_oui`.
3. **Nom de fichier ou titre piégé dans une commande ou une raison** (`<script>`, `$(…)`).
   - Attendu : échappé en HTML. Les lignes `$ ` du texte ne s'exécutent jamais.
   - Test : tâche 1, `injection`.
4. **Piège ouvert pendant le contrôle d'intégrité de la nuit.**
   - Attendu : aucune alerte. Juste après la fin du contrôle : alerte.
   - Test : tâche 4, `pendant_integrite`.
5. **`remettre` après une compromission présumée.**
   - Attendu : refus. Seul `--force` passe.
   - Test : tâche 3, `remettre_refuse`.

---

### Task 1 : modèle d'e-mail (raison, À faire, phrase)

**Fichiers :**
- Modifier : `deploy/courriel.sh` (`_courriel_html` à partir de la ligne 250 ; `_courriel_construire`, partie texte)
- Test : `deploy/test-courriel.sh`

**Interfaces :**
- Produit :
  - format du texte d'un e-mail de problème :
    ```
    Raison : <une phrase>
    <explication, une ou plusieurs lignes>

    À faire :
      $ <commande 1>
      $ <commande 2>
    ```
  - `SHH_ALERTE_PHRASE` : variable lue dans l'environnement.
- Rendu attendu :
  - avec la phrase, le texte et le HTML commencent par `Phrase : <phrase>` ;
  - la ligne `Raison :` devient un encadré `class="raison"`, sous le bandeau ;
  - le bloc `À faire :` devient un encadré `class="afaire"` : une `<code>` par commande, sans le `$ `, en police à chasse fixe ;
  - sous l'encadré, la ligne fixe : « Une vraie alerte porte ta phrase et ne demande que urgence.sh, deploy.sh ou integrite.sh. Sinon, ne colle rien. »

- [ ] **Étape 1 : écrire les essais qui échouent** dans `test-courriel.sh`, avec son assistant existant (`SHH_COURRIEL_ENVOI="cat >…"`) :
  - `raison_afaire` : avec le texte ci-dessus, le HTML contient une fois `class="raison"`, une fois `class="afaire"`, `<code>sudo /x/deploy/urgence.sh disque</code>`, et pas de `$ ` devant ;
  - `phrase` :
    - avec `SHH_ALERTE_PHRASE=essai-phrase`, la partie texte commence par `Phrase : essai-phrase` et le HTML la contient ;
    - sans la variable, aucune des deux ne contient `Phrase :` ;
  - `injection` : la commande `$ echo <script>$(id)</script>` donne `&lt;script&gt;` dans le HTML, et aucun `<script` ;
  - le test anti-doublon existant reste vert.
- [ ] **Étape 2 : vérifier l'échec.**
  - Lancer : `deploy/test-courriel.sh`
  - Attendu : des lignes `ÉCHEC : raison_afaire…`, code 1.
- [ ] **Étape 3 : implémenter.**
  - Dans `_courriel_html`, ajouter deux types de ligne à la boucle d'analyse :
    - `A`, la raison : `^Raison : (.+)$`, en première ligne seulement ;
    - `C`, une commande : `^  \$ (.+)$`, après une ligne `À faire :`.
  - Les rendre comme ci-dessus.
  - Dans `courriel_envoyer`, mettre la phrase en tête du texte avant de construire le message.
- [ ] **Étape 4 : vérifier la réussite.**
  - Lancer : `deploy/test-courriel.sh && shellcheck deploy/courriel.sh`
  - Attendu : `test-courriel : ok`, ShellCheck sans sortie.
- [ ] **Étape 5 : committer.** `git commit -S -m "courriel : encadrés raison et À faire, phrase de reconnaissance"`

### Task 2 : `alerte.sh` (objets clairs, commandes, seuils, bilan)

**Fichiers :**
- Modifier : `deploy/alerte.sh` (fonction `envoyer`, lignes 130 à 170 ; appels `envoyer` ; disque, lignes 232 à 256 ; construction du bilan)
- Modifier : `deploy/integrite.sh` (texte de l'URGENT, ligne 480 ; même modèle)
- Modifier : `deploy/courriel.sh` (« ✓ tout bon » devient « Tout est OK », ligne 407 ; titre du bilan vert)
- Test : `deploy/test-alerte.sh`, `deploy/test-integrite.sh`, `deploy/test-courriel.sh`

**Interfaces :**
- Consomme : le format de la tâche 1.
- Produit :
  - `cas_de <cle>` : affiche le cas de `urgence.sh` de cette clé, selon la table §6 de la conception, ou rien (`retabli`) ;
  - `envoyer <cle> <periode> <raison> [<objet>] [<explication>]` : construit le texte au format de la tâche 1, avec `À faire :` et `  $ sudo $depot/deploy/urgence.sh $(cas_de cle)` ;
  - `depot=$(cd "$here/.." && pwd)` ;
  - drapeau `$etat/couper-volontaire` (contenu : secondes Unix), écrit par la tâche 3 et lu ici.
- Objets exacts : colonne « Objet » de la table §6 de la conception, préfixe `Shhgone `.

- [ ] **Étape 1 : écrire les essais qui échouent** dans `test-alerte.sh` :
  - `objets_clairs` : pour chaque clé déclenchée par les scénarios existants, aucun objet `Subject:` ne contient un tiret entre deux lettres minuscules (le motif `[a-z]-[a-z]`), sauf le nom du domaine ;
  - `commande_par_cle` : tout e-mail URGENT, Signalement ou Rappel contient `urgence.sh <cas>`, et `<cas>` est dans la liste de `urgence.sh --cas` ;
  - `chemin_reel` : banc lancé depuis `$work/copie/deploy` : la commande contient `$work/copie/deploy/urgence.sh`, et jamais `/opt/shhdrop` ;
  - `projection_90` : 80 % hier, 84 % aujourd'hui : « plein dans environ 1 jour(s) », calcul vers 90 % ;
  - `couper` : avec `couper-volontaire` et un certificat illisible, aucun e-mail `certificat` ; le bilan contient « site coupé volontairement » ;
  - `bilan_ok` : bilan vert, l'objet et le titre contiennent « Tout est OK » ;
  - `bilan_premier` : bilan avec 2 rouges et 5 orange :
    - les 7 points apparaissent sous « À traiter en premier », avant la première section ;
    - chacun n'apparaît qu'une fois dans l'e-mail ;
    - chaque section touchée dit « N à traiter, voir en haut » ;
  - dans `test-integrite.sh`, `integrite_modele` : l'e-mail contient `Raison : ` et `urgence.sh integrite`.
- [ ] **Étape 2 : vérifier l'échec.**
  - Lancer : `deploy/test-alerte.sh; deploy/test-integrite.sh`
  - Attendu : des lignes `ÉCHEC`.
- [ ] **Étape 3 : implémenter.**
  - `cas_de` est un `case` sur les clés, avec les motifs `disque-*` et `*-bientot`.
  - Les points du bloc du haut sont retirés de leur section.
  - Ajouter « Tout est OK » à la liste d'exceptions de l'anti-doublon (`test-alerte.sh`, ligne 362).
- [ ] **Étape 4 : vérifier la réussite.**
  - Lancer : `make lint-deploy`
  - Attendu : tous les bancs `ok`, code 0.
- [ ] **Étape 5 : committer.** `git commit -S -m "alerte : objets clairs, commande urgence.sh, bilan « À traiter en premier »"`

### Task 3 : `deploy/urgence.sh`

**Fichiers :**
- Créer : `deploy/urgence.sh`
- Créer : `deploy/test-urgence.sh`
- Modifier : `Makefile` (`lint-deploy`)

**Interfaces :**
- Consomme : `lire-env.sh` (`lire_env`), `courriel.sh` (non), `integrite.sh verifier`, `deploy.sh health|diagnose|rollback|admin freeze|admin signales`, `secret.sh --liste`.
- Produit :
  - **Commande** : `urgence.sh <cas> [args]`.
    - `--cas` affiche la liste, un cas par ligne.
    - Les cas : `hors-ligne volume redemarre integrite couper remettre disque sauvegarde certificat domaine materiel systeme signalements ssh-inconnue restauration phrase pieges traces`.
  - **Codes de sortie** :
    - 0 : réglé ;
    - 1 : action hors serveur à faire ;
    - 2 : compromission présumée ;
    - 64 : usage.
  - **Fichiers** :
    - drapeau `$etat_alerte/couper-volontaire` ;
    - `$SHH_DATA_ROOT/urgence/compromission`, qui contient la date et bloque `remettre` ;
    - rapports `/root/urgence/<date>-<cas>.txt` (0600, IP masquées) ;
    - traces `$SHH_DATA_ROOT/urgence/<date>/` (0700, IP gardées).
  - **Variables d'essai** : `SHH_URGENCE_RACINE` remplace `/root/urgence`, et `SHH_URGENCE_<CMD>` remplace chaque commande système (docker, systemctl, ss, last, journalctl, df, du, integrite, deploy, git, apt, smartctl, timedatectl), sur le modèle de `lire` dans `alerte.sh`.
  - **Fonctions internes** :
    - `confirmer <question>` : rend 0 seulement si la ligne lue vaut exactement `oui` ;
    - `masquer_ip` : filtre stdin → stdout ;
    - `copie_verifiee` : rend 0 si `git rev-parse HEAD` égale `.release.commit` et que `git status --porcelain --untracked-files=no` est vide ;
    - `trier_integrite` : affiche `a`, `b` ou `c`.

- [ ] **Étape 1 : écrire les essais qui échouent** dans `test-urgence.sh`.
  - **Mise en place** : dépôt git temporaire avec un `.release.commit`, `.env` d'essai, commandes simulées notant leurs appels dans `$work/appels`.
  - **Essais génériques** :
    - `cas_inconnu` : code 64, et la liste sur stderr ;
    - `refus_sans_oui` : pour chaque cas qui agit, entrées `o`, `OUI `, vide et `/dev/null` : aucun appel d'action noté (`up -d`, `prune`, `freeze`, `stop caddy`, `refaire`) ;
    - `jamais_reboot` : `grep -E '\b(reboot|shutdown|poweroff|init 6)\b' deploy/urgence.sh` ne trouve rien ;
    - `copie_modifiee` : fichier suivi modifié, `hors-ligne` avec l'entrée `oui` :
      - la sortie contient « ce script a pu être modifié » ;
      - aucune action ;
      - code 2.
  - **Essais par cas** :
    - `hors_ligne_relance` : conteneurs arrêtés et image égale à `.release` ; avec `oui`, `up -d shhdrop caddy` est appelé, puis `health` ;
    - `hors_ligne_image_autre` : l'image diffère, le script passe au cas `integrite` ;
    - `tri_b` : différences toutes dans des paquets de `dpkg.log` à l'heure dite et `dpkg --verify` vide :
      - sortie `b` ;
      - avec `oui`, `integrite.sh refaire "mises à jour Debian du …"`.
    - `tri_a` : seule l'image diffère :
      - code 2 ;
      - `couper` fait ;
      - traces écrites ;
      - puis la remise de la version signée est proposée.
    - `tri_c` : `/usr/sbin/sshd` changé :
      - code 2 ;
      - traces écrites ;
      - aucune remise proposée ;
      - le tableau des accès liste chaque nom de `secret.sh --liste` simulé, plus `clé SSH`, `GitHub`, `registraire`, `OVH`.
  - **Traces et rapports** :
    - `traces_ip` : `ss` simulé renvoie `203.0.113.7`, puis secret simulé `SECRET-ESSAI` dans un fichier de `secret.sh` :
      - les traces contiennent `203.0.113.7` ;
      - le rapport `/root/urgence/…` contient `[IP masquée]` et pas `203.0.113.7` ;
      - ni les traces ni le rapport ne contiennent `SECRET-ESSAI` ;
      - les empreintes SHA-256 sont affichées.
    - `pas_de_traces_ordinaires` : `disque` avec `oui` :
      - pas de dossier `urgence/<date>` ;
      - `ss` et `last` jamais appelés.
  - **`couper` et `remettre`** :
    - `couper_remettre` :
      - `couper`, puis `oui` : `stop caddy`, `admin freeze` et le drapeau écrit ;
      - `remettre`, puis `oui` : `up -d caddy`, `admin unfreeze` et le drapeau effacé.
    - `remettre_refuse` : avec le fichier `compromission`, `remettre` sort en code 2 ; `remettre --force`, puis `oui`, passe.
  - **Autres cas** :
    - `disque_prune` : `docker image prune` est appelé avec un filtre qui garde les images de `.release` et `.release.prev` ;
    - `phrase` : deux saisies identiques écrivent `SHH_ALERTE_PHRASE=` dans `.env`, puis `integrite.sh refaire "phrase de reconnaissance"` ; si les deux saisies diffèrent, rien n'est écrit ;
    - `traces_effacer` : `traces effacer`, puis `oui`, efface `urgence/<date>/`.
- [ ] **Étape 2 : vérifier l'échec.**
  - Lancer : `deploy/test-urgence.sh`
  - Attendu : échec, le script n'existe pas encore.
- [ ] **Étape 3 : implémenter `deploy/urgence.sh`.**
  - Chaque cas suit la conception §7 et §8 : diagnostic, résumé, `confirmer`, action, rapport.
  - Les rapports passent par `masquer_ip`. Les traces n'y passent pas.
  - Les secrets sont retirés en relisant les valeurs des fichiers de `fiche_secret`, puis remplacés par `[secret retiré]`. La valeur n'est jamais passée en argument.
  - **Accès à changer en (a) et (c)** : un tableau de trois colonnes (accès, pourquoi, comment), tiré de `secret.sh --liste`, plus les accès hors serveur de la conception §8.4.
- [ ] **Étape 4 : vérifier la réussite.**
  - Lancer : `deploy/test-urgence.sh && shellcheck deploy/urgence.sh deploy/test-urgence.sh`
  - Attendu : `test-urgence : ok`.
- [ ] **Étape 5 : brancher, puis committer.**
  - Ajouter `deploy/test-urgence.sh` à `lint-deploy`.
  - Lancer `make lint-deploy` : tout doit être vert.
  - `git commit -S -m "urgence.sh : une commande par cas, mise à l'abri et traces d'incident"`

### Task 4 : pièges

**Fichiers :**
- Créer : `deploy/pieges.sh` (`poser`, `liste`, `surveiller`), `deploy/test-pieges.sh`
- Modifier : `deploy/installer-surveillance.sh` (paquet `inotify-tools`, unité `shhdrop-pieges.service`, `Restart=always`)
- Modifier : `deploy/integrite.sh` (drapeau `integrite-en-cours` pendant le verrou ; chemins des pièges remplacés par « piège n°k » dans le texte)
- Modifier : `deploy/alerte.sh` (clé `pieges-muets` si l'unité n'est pas active alors que la liste existe ; clé `piege` lue depuis le drapeau)
- Modifier : `deploy/urgence.sh` (cas `pieges` → `pieges.sh`)

**Interfaces :**
- Consomme : `courriel_envoyer` ; le format de la tâche 1 ; `cas_de piege` = `integrite`.
- Produit :
  - **Liste des pièges** : `SHH_PIEGES_LISTE`, par défaut `/etc/shhdrop/pieges`.
  - **Surveillance** : `pieges.sh surveiller` lit `inotifywait -m -q -e open,modify,attrib,move_self,delete_self --format '%w' --fromfile "$liste"`. `SHH_PIEGES_INOTIFY` remplace `inotifywait` dans les bancs.
  - **Drapeaux** :
    - `$integ_etat_dir/integrite-en-cours` : posé et ôté par `integrite.sh` ;
    - `$etat_alerte/piege` : contient l'heure et le numéro du piège.

- [ ] **Étape 1 : écrire les essais qui échouent** dans `test-pieges.sh`, sous une racine temporaire (`SHH_PIEGES_RACINE`) :
  - `poser` :
    - entre 3 et 5 fichiers créés, en 0600 ;
    - aucun sous le dossier du dépôt ;
    - la liste est en 0600 ;
    - la sortie ne contient aucun chemin de piège ;
    - `integrite.sh refaire "pièges posés"` est appelé.
  - `ouverture` :
    - `inotifywait` simulé émet le chemin du piège 2 ;
    - un e-mail URGENT est envoyé tout de suite, d'objet « Shhgone URGENT : un piège a été ouvert » ;
    - il contient « piège n°2 » et `urgence.sh integrite`, mais aucun chemin.
  - `pendant_integrite` :
    - avec `integrite-en-cours`, aucun e-mail ;
    - après le retrait du drapeau, un nouvel évènement envoie bien l'e-mail.
  - `muet` : dans `test-alerte.sh`, avec la liste présente et l'unité inactive simulée, l'URGENT `pieges-muets` part.
  - `integrite_masque` : dans `test-integrite.sh`, si un piège est modifié, l'e-mail dit « piège n°1 » et aucun chemin de piège.
- [ ] **Étape 2 : vérifier l'échec.**
  - Lancer : `deploy/test-pieges.sh`
  - Attendu : échec.
- [ ] **Étape 3 : implémenter.**
  - Contenu factice des pièges : par exemple une clé OpenSSH créée par `ssh-keygen -q -N '' -t ed25519` dans un dossier temporaire et jamais utilisée, ou des lignes `CLE=` tirées de `/dev/urandom`.
  - Noms tirés d'une liste fixe dans le script.
- [ ] **Étape 4 : vérifier la réussite.**
  - Lancer : `make lint-deploy`
  - Attendu : tout vert.
- [ ] **Étape 5 : committer.** `git commit -S -m "pièges : faux fichiers surveillés, alerte immédiate"`

### Task 5 : enquête (`urgence.sh enquete`) et `auditd` en mémoire

Conception §8 bis : à lire en entier.

**Fichiers :**
- Modifier : `deploy/urgence.sh`, nouveau cas `enquete`, appelé aussi par `integrite` en (a) et en (c) après la prise des traces.
- Créer : `deploy/audit.rules`, les règles d'`auditd`.
- Modifier : `deploy/installer-surveillance.sh`, pour poser :
  - le paquet `auditd` ;
  - `/etc/audit/auditd.conf`, avec `log_file` dans un tmpfs `/run/shhdrop-audit` (64 Mo, `max_log_file_action = ROTATE`, 4 fichiers de 8 Mo) ;
  - le montage tmpfs, par une unité systemd `run-shhdrop\x2daudit.mount` ou `RuntimeDirectory` ;
  - les règles.
- Modifier : `deploy/alerte.sh`, nouvelle clé URGENT `audit-muet` (`auditd` inactif, ou règles non verrouillées), cas `integrite`.
- Modifier : `deploy/integrite.sh`. Les règles d'audit et `auditd.conf` font partie de la base. Le journal en tmpfs (`/run`) en est exclu, ce qui est déjà vrai pour `/run`.
- Test : `deploy/test-urgence.sh`, `deploy/test-alerte.sh`, nouveau `deploy/test-audit.sh`.

**Interfaces :**
- Consomme : traces et `masquer_ip` de la tâche 3, liste des pièges de la tâche 4 (`SHH_PIEGES_LISTE`).
- Produit :
  - `<traces>/enquete.txt`, avec quatre sections dans cet ordre :
    1. `CHRONOLOGIE` ;
    2. `PORTE D'ENTRÉE PROBABLE` ;
    3. `CE QUE L'INTRUS A VU, PRIS, MODIFIÉ OU LANCÉ` ;
    4. `COMMENT CORRIGER`.
  - `<traces>/fichiers/`, les copies, et `<traces>/empreintes.txt`.
- Règles `audit.rules`, exactes :
  - `-D`, puis `-b 8192` et `-f 1` ;
  - exclusion des messages de connexion qui portent l'IP : `-a never,exclude -F msgtype=USER_LOGIN`, de même pour `USER_AUTH`, `USER_ACCT`, `CRED_ACQ`, `CRED_DISP`, `CRED_REFR`, `USER_START`, `USER_END`, `USER_ERR` et `LOGIN` ;
  - `-a always,exit -F arch=b64 -S execve -F key=commande` et son équivalent `b32` ;
  - exclusion du bruit des contrôles de santé : `-a never,exit -F arch=b64 -S execve -F exe=/usr/bin/docker` placé avant, et de même pour `containerd-shim` ;
  - `-w <fichier> -p rwa -k sensible` pour `deploy/.env`, le dossier des secrets, `/etc/shadow`, `/etc/sudoers`, `/etc/sudoers.d`, `/etc/ssh`, `/root/.ssh` et chaque `authorized_keys`.

    Les pièges sont ajoutés **à l'installation** depuis la liste, pas depuis le dépôt. Les règles posées sur la machine (`/etc/audit/rules.d/shhdrop.rules`) restent en 0600.
  - `-e 2`, en dernier.

- [ ] **Étape 1 : écrire les essais qui échouent.**
  - `test-audit.sh` :
    - `regles` : `audit.rules` finit par `-e 2` ;
    - chaque type de message de la liste est exclu ;
    - aucun chemin de piège n'est dans le dépôt ;
    - `installer-surveillance.sh`, à blanc (commandes simulées), écrit `log_file = /run/shhdrop-audit/audit.log` et aucun chemin sous `/var/log/audit`.
  - `test-alerte.sh`, `audit_muet` : `auditctl -s` simulé renvoie `enabled 1` (donc pas 2), ce qui déclenche l'URGENT `audit-muet`.
  - `test-urgence.sh` :
    - `enquete_chronologie` : dans une racine simulée, trois fichiers aux dates connues, un journal d'audit simulé avec une commande `curl http://203.0.113.9/x` et une connexion SSH du registre. `enquete.txt` les liste dans l'ordre des heures, et l'IP y est gardée (fichier de traces) ;
    - `enquete_persistance` : une `authorized_keys` ajoutée et une unité systemd nouvelle apparaissent sous la section 3 ;
    - `enquete_porte` : une connexion SSH avec une clé absente de la liste de clés connues, dans la fenêtre, donne « clé SSH » comme porte probable, avec l'élément à l'appui ; sans aucun élément, « inconnue » ;
    - `enquete_copies` : un exécutable nouveau dans `/tmp` simulé est copié sous `fichiers/` et son SHA-256 est dans `empreintes.txt` ;
    - `enquete_lecture_seule` : aucun fichier hors du dossier des traces n'est modifié (comparaison de `find -newer` avant et après).
- [ ] **Étape 2 : vérifier l'échec.**
  - Lancer : `deploy/test-audit.sh; deploy/test-urgence.sh`
  - Attendu : des lignes `ÉCHEC`.
- [ ] **Étape 3 : implémenter.**
  - Toutes les commandes système passent par les variables d'essai, comme à la tâche 3 : `find`, `stat`, `ausearch`, `getent`, `systemctl`, `docker`, `ss`, `ps`.
  - Fenêtre par défaut : depuis le dernier contrôle d'intégrité « ok » (`integrite-etat`), sinon 7 jours. L'option `--depuis AAAA-MM-JJ` permet de la changer.
  - Le volume des données est exclu de la chronologie.
  - **Règles verrouillées (`-e 2`)** : une fois chargées, elles ne changent plus sans redémarrage.
    - `installer-surveillance.sh`, lancé à chaque `deploy.sh`, compare les règles chargées (`auditctl -l`) aux règles voulues.
    - Identiques : il ne fait rien.
    - Différentes et verrouillées : il écrit `/etc/audit/rules.d/shhdrop.rules`, puis affiche « nouvelles règles d'audit au prochain redémarrage ». Ce n'est pas un échec. Le bilan le dit.
    - Pas encore verrouillées : il les charge (`augenrules --load`).
    - Essai `regles_verrouillees` dans `test-audit.sh`.
- [ ] **Étape 4 : vérifier la réussite.**
  - Lancer : `make lint-deploy`
  - Attendu : tout vert.
- [ ] **Étape 5 : committer.** `git commit -S -m "urgence.sh enquete et auditd en mémoire : chemin de l'attaque"`

### Task 6 : vérification du code servi toujours active

Décision du propriétaire, 8 décembre : la sonde reste éteinte, mais la vérification du code servi doit tourner.

**Fichiers :**
- Modifier : `.github/workflows/verifier-site.yml`
  - Retirer la condition `if: ${{ vars.SHH_SONDE_HOTE != '' }}`.
  - Hôte : `${{ vars.SHH_SITE_HOTE || 'shhgone.com' }}`.
  - Mettre à jour le commentaire d'en-tête.
- `sonde.yml` est inchangé.
- Modifier : `deploy/README.md`, au passage qui dit que les deux dépendent de `SHH_SONDE_HOTE`.

- [ ] **Étape 1 : modifier.**
  - Lancer : `grep -n "SHH_SONDE_HOTE" .github/workflows/verifier-site.yml`
  - Attendu : aucune ligne.
- [ ] **Étape 2 : vérifier la syntaxe.**
  - Lancer : `python3 -c "import yaml,sys;yaml.safe_load(open('.github/workflows/verifier-site.yml'))"`
  - Attendu : aucune sortie.
- [ ] **Étape 3 : committer.** `git commit -S -m "verifier-site : toujours actif (code servi vérifié toutes les heures)"`

### Task 7 : registre et README

Les textes publics du site restent inchangés, par décision du propriétaire (conception §10 bis).

**Fichiers :**
- Modifier : `docs/juridique/registre-traitements.md`, nouvelle ligne de la conception §10 bis.
- Modifier : `deploy/README.md` :
  - nouvelle section « Commande d'urgence » : cas, règle anti-faux, phrase, pièges et leurs limites, traces d'incident et leur effacement ;
  - « Que faire si une alerte d'intégrité arrive » et §6 renvoient à `urgence.sh integrite` ;
  - nouvelle section sur l'enquête (`urgence.sh enquete`) et sur `auditd` en mémoire : ce qui est enregistré, les limites, le redémarrage nécessaire pour changer les règles ;
  - la vérification du code servi est toujours active (tâche 6) ; rappel OxaPay : aucune clé de retrait sur le serveur, double authentification, liste blanche des adresses de retrait ;
  - seuils du disque corrigés.

- [ ] **Étape 1 : écrire le README et la ligne du registre.**
  - Lancer : `grep -c "urgence.sh" deploy/README.md`
  - Attendu : au moins 10.
- [ ] **Étape 2 : vérifier.**
  - Lancer : `make lint-deploy`
  - Attendu : tout vert.
- [ ] **Étape 3 : committer et pousser.**
  - `git commit -S -m "Commande d'urgence : README et registre des traitements (D42-107)"`
  - `git push origin main`
  - Attendre la CI verte : `gh api repos/Skoow/shhgone/commits/<sha>/check-runs`.
  - Donner au propriétaire le commit à étiqueter `web-v1.0.4`.
