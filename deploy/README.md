# Déploiement de Shhgone

Caddy (TLS) devant le serveur Go, dans Docker. Références : spécification §8, §9.4, §10, §15, §22, §28.7, §30, §36.

| Fichier | Rôle |
|---|---|
| `Caddyfile` | TLS 1.3, échange de clés hybride, remplacement de `X-Shh-Client-IP`, aucun journal |
| `Dockerfile` | image du serveur : binaire Go statique + site, sur `scratch`, compte 65532 |
| `compose.yaml` | les deux conteneurs (plus les relais du paiement et des appels, §13 et §14), en lecture seule, sans capacité, sans journal |
| `maj.sh` | mise à jour en une commande : lit l'empreinte signée dans la Release, puis lance `deploy.sh` (§3.2) |
| `deploy.sh` | installe une version par empreinte, après vérification de sa provenance (§3), contrôle, revient en arrière ; commandes d'administration |
| `commun.sh` | partie commune de `deploy.sh` et `preprod.sh` : réglages, verrous, contrôles de la machine, démarrage, contrôle de santé, retour arrière |
| `bases.sh`, `test-bases.sh` | copie des bases avant chaque mise à jour et remise des bases migrées en cas de retour arrière (§3.4), chargé par `commun.sh` ; son banc d'essai, avec de vraies bases SQLite |
| `maintenance.sh`, `annonce.sh`, `test-maintenance.sh` | maintenance programmée (§5) : bandeau sur le site, puis créations refusées avant un redémarrage ; lecture de l'annonce (aussi par `etat.sh` et le bilan du lundi) ; son banc d'essai |
| `preprod.sh`, `maintenance.html`, `test-preprod.sh` | préproduction (§15) : version de développement construite sur le serveur, derrière la barrière du `Caddyfile` ; page servie au public ; banc d'essai de la barrière (lancé par `test-proxy.sh`) |
| `provenance.sh`, `test-provenance.sh` | vérification de l'image (signée, liée au manifeste par `image.json`) et de la provenance du site (manifeste signé par cosign, spec §28.7), chargée par `deploy.sh` ; son banc d'essai, sans réseau (§3) |
| `construire-image.sh` | build reproductible de l'image (`ghcr.io/skoow/shhgone`), lancé par `release.yml` sur deux machines et par qui veut refaire l'image (§3.2) |
| `verrous.sh`, `test-verrous.sh` | verrous de mise en ligne V1 à V3 (commits signés par une clé autorisée, aucune histoire réécrite, commit confirmé par le propriétaire), chargés par `deploy.sh` ; leur banc d'essai, avec un dépôt et des clés SSH temporaires (§3.5) |
| `shhcheck/` | petit programme Go : santé du conteneur, test TLS hybride, relais de sortie vers l'API d'OxaPay (§13.1), contrôle d'un hôte joignable en TLS (`joindre`, preuve qu'Internet n'est joignable du serveur qu'à travers ce relais, `test-sortie.sh`), relais TURN (§14) ; `salonws_test.go` et `compte_test.go` : essais de banc (tests seulement, hors du binaire) |
| `test-proxy.sh` | test du proxy : le Caddyfile devant le vrai serveur (salon activé), sur la boucle locale |
| `test-ws-navigateurs.sh` | WebSocket anonyme des boîtes dans de vrais navigateurs à travers le Caddyfile : connexion HTTP/1.1 à part, même quand la page est en HTTP/3 (lot du 16 décembre, tâche 7) |
| `journaux.sh`, `test-journaux.sh` | contrôles des journaux de la machine (aucune adresse IP sur le disque, une heure au plus en mémoire), bloquants dans `deploy.sh` ; leur banc d'essai, sur une machine factice (§1) |
| `test-sortie.sh` | test des sorties : configuration résolue de `compose.yaml` (aucun relais SMTP, le seul relais d'OxaPay), puis réseau réel avec Docker (§12.1, §13) |
| `systemd/shhdrop-journal.*`, `systemd/00-shhdrop-connexions.conf` | purge du journal de plus d'une heure, tous les quarts d'heure ; registres des connexions (`wtmp`, `btmp`, `lastlog`) vers `/dev/null` (§1) |
| `sauvegarder.sh`, `systemd/` | sauvegarde quotidienne chiffrée (age) de `comptes.db` et de `paiements.db`, et son minuteur (§12.4) |
| `restaurer.sh` | vérification mensuelle et restauration d'une sauvegarde (§12.5) |
| `test-restauration.sh` | sauvegarde, effacement, restauration et reconnexion d'un compte de test, puis de `paiements.db` avec un pass factice, en mémoire (§12.5) |
| `integrite.sh`, `test-integrite.sh`, `systemd/shhdrop-integrite.*` | empreinte du serveur sain vérifiée chaque nuit (dpkg, AIDE, bases, conteneurs, conformité), base refaite après chaque installation ; son banc d'essai, sur un faux système avec le vrai AIDE (§4, « Intégrité du serveur ») |
| `installer-surveillance.sh` | pose et tient à jour, à chaque `deploy.sh`/`preprod.sh` : AIDE, `jq`, `dig`, `inotify-tools`, minuteurs, service des pièges, alerte SSH (PAM), SFTP coupé, `auditd` en mémoire (§4) |
| `urgence.sh`, `test-urgence.sh` | commande d'urgence, une par cas d'alerte (`sudo /opt/shhdrop/deploy/urgence.sh <cas>`) : diagnostic, résumé, action seulement après « oui » ; mise à l'abri, traces d'incident, enquête ; son banc d'essai, commandes simulées (§4, « Commande d'urgence ») |
| `pieges.sh`, `test-pieges.sh`, `systemd/shhdrop-pieges.service` | pièges : faux fichiers tentants, posés et surveillés sur le serveur seulement (liste hors du dépôt) ; e-mail URGENT dès qu'un piège est ouvert ; son banc d'essai (§4, « Pièges ») |
| `audit.rules`, `audit-volume.rules`, `test-audit.sh` | règles d'`auditd` (commandes lancées, fichiers sensibles, journal en mémoire seulement) ; celles du volume chiffré et le verrou, posés par `deverrouiller.sh` ; leur banc d'essai (§4, « Enquête et enregistrement des commandes ») |
| `ssh-connexion.sh`, `test-ssh-connexion.sh` | e-mail à chaque connexion SSH (heure, compte, clé ; jamais d'adresse IP), sans jamais bloquer la connexion ; son banc d'essai (§4) |
| `courriel.sh` | envoi des e-mails de l'exploitant (raison, explication, commande à copier, phrase de reconnaissance), partagé par `alerte.sh`, `integrite.sh`, `pieges.sh` et `ssh-connexion.sh` |
| `analyse-acceptes.sh`, `analyse/`, `test-analyse.sh` | résultats de gosec et de Semgrep comparés aux exceptions motivées, ligne par ligne (§8) |
| `alerte.sh`, `test-alerte.sh`, `systemd/shhdrop-alerte.*` | alerte de la machine toutes les 15 min et bilan du lundi (§4) ; son banc d'essai |
| `dependances.sh`, `osv-exceptions.txt`, `outils-a-jour.sh`, `test-dependances.sh` | failles publiées des dépendances (OSV), exceptions motivées ; versions des outils épinglés ; leur banc d'essai (§4, §8) |
| `entretien.sh`, `entretien-action.sh`, `test-entretien-action.sh` | état d'entretien lu par le tableau de bord et ses boutons d'action (§4) ; leur banc d'essai |
| `preparer-machine.sh`, `deverrouiller.sh` | préparation d'une machine neuve (§1) ; ouverture du volume chiffré après un redémarrage (§5) |
| `relais-pare-feu.nft` | règles nftables qui isolent le relais d'appel (§14) |
| `caddy/` | module Go de Caddy, compilé dans l'image par le `Dockerfile` |
| `essais.sh`, `essais/` | série des tests dans un conteneur hors ligne, sur une machine de développement |
| `env.example` | modèle de `deploy/.env` |
| `etat.sh`, `secret.sh`, `lien-acces.sh`, `admin-jeton.sh` | commandes du quotidien (section « Commandes du quotidien ») : résumé sans secret, saisie masquée d'un secret, lien de la préproduction, jeton du tableau de bord |
| `fichiers-secrets.sh`, `lire-env.sh`, `test-outils.sh` | secrets en fichiers (tirage, écriture atomique, droits exacts, formats) ; lecture de `deploy/.env` sans l'exécuter ; leur banc d'essai et celui des commandes du quotidien (§8) |

Ce kit réduit les risques ; il ne rend pas le service invulnérable. Les limites sont listées en fin de page.

## 1. Avant d'installer

Chez l'hébergeur et le registraire :

- serveur **dédié** loué (spécification §15.1, §17.1 : en France, chez OVH), jamais un VPS (voir « Hébergeur et certificat » plus bas), trafic sortant inclus vérifié, aucun CDN ni proxy devant ;
- instantanés et sauvegardes de la machine **désactivés** chez l'hébergeur, aucun logiciel de surveillance de l'hébergeur ;
- **aucun outil qui ouvre `shares.db` pendant que le serveur tourne** (seule exception, pour `comptes.db` et non `shares.db` : la sauvegarde quotidienne du compte, §12.4, qui la lit une seconde environ ; la copie des bases avant une mise à jour, §3.4, se fait serveur arrêté) (sauvegarde à chaud, réplication de type Litestream, `sqlite3` pour « regarder ») : un lecteur d'un autre processus empêche le vidage du journal de la base (`shares.db-wal`), qui garde alors les lignes des partages et des salons déjà effacés. Le tableau de bord d'administration l'affiche (« Vidages de la base ratés ») ; le compte doit rester à 0 ;
- DNS : `A` et `AAAA` vers le serveur ; **DNSSEC** activé ; `CAA 0 issue "letsencrypt.org"`, puis, après le premier certificat, lié à **notre** compte ACME : `CAA 0 issue "letsencrypt.org; accounturi=<URI du compte>"` (l'URI est dans le fichier du compte, sous `<SHH_DATA_ROOT>/caddy/acme/acme-v02.api.letsencrypt.org-directory/users/`) et `CAA 0 issuewild ";"` (aucun certificat générique) ; double authentification et verrou de transfert (§15.4).
- **`www`** : `www.shhgone.com` redirige en 308 vers `https://shhgone.com`, chemin et requête gardés (`Caddyfile`, bloc `www.{$SHH_DOMAIN}` ; rien d'autre n'y est servi, aucun journal). Enregistrements à ajouter chez le registraire, aux mêmes adresses que le nom du site :

  | Nom | Type | Valeur |
  |---|---|---|
  | `www` | `A` | `<IPv4 du serveur>` |
  | `www` | `AAAA` | `<IPv6 du serveur>` |

  Pas de `CNAME` (un `CNAME` vers le nom du site marcherait aussi, mais des adresses directes ne dépendent que d'une seule zone signée). Conséquences : (1) Caddy demande **un second certificat**, pour `www.shhgone.com`, au même Let's Encrypt, avec **le même compte ACME** et le même profil de 6 jours (bloc `tls` commun) ; tant que l'enregistrement n'existe pas, cette demande échoue et Caddy la réessaie en silence (journaux coupés), sans gêner le site ; (2) **CAA** : un enregistrement CAA du nom vaut aussi pour `www` (la recherche remonte au nom parent tant que `www` n'a pas le sien) ; `issue "letsencrypt.org; accounturi=…"` laisse donc passer `www`, puisque c'est le même compte ; ne **pas** poser de CAA propre à `www`, ou alors identique ; `issuewild ";"` ne change rien (le certificat de `www` n'est pas générique) ; (3) DNSSEC couvre `www` dès qu'il est dans la zone signée ; (4) **surveillance** : `alerte.sh` lit aussi le certificat servi pour `www` et les certificats de `www` dans les journaux publics (crt.sh, deuxième requête, seul le nom public envoyé) : le certificat de `www` servi par Caddy est connu, tout autre certificat de `www` émis ces 3 derniers jours donne l'alerte URGENT `certificat-inconnu`. L'échéance du certificat de `www` n'est pas surveillée à part : s'il expire, seule la redirection tombe (le site reste servi), et le même renouvellement que celui du site est en cause, déjà surveillé.

### Hébergeur et certificat

Ce que l'hébergeur (ou qui prend la machine) peut faire, et ce qui l'en empêche ou le fait voir :

- **Le contenu reste hors de portée** : fichiers, messages, noms de fichiers, clés et mots de passe des utilisateurs sont chiffrés dans le navigateur ; le serveur ne les a jamais en clair, même en mémoire. Lire la mémoire ne donne que des métadonnées passagères (adresses des connexions en cours, tailles, heures).
- **Le volume chiffré se déverrouille par SSH seulement** (§5), jamais par la console KVM/IPMI de l'hébergeur, qui peut voir ce qu'on y tape. La phrase n'est écrite nulle part. Couper l'accès IPMI dans l'espace client quand il ne sert pas.
- **Dédié plutôt que VPS** : sur un VPS, l'hébergeur lit la mémoire de la machine (donc la clé du volume ouvert et la clé TLS) d'une simple commande ; sur un dédié, il lui faut une intervention physique. Chiffrement de la mémoire par le processeur (AMD SME/TSME, Intel TME) : à activer dans le BIOS si le modèle l'a (absent des processeurs anciens).
- **Certificats de 6 jours** (profil « shortlived » de Let's Encrypt, `Caddyfile`) : une clé volée ne sert que quelques jours. Caddy renouvelle seul vers 2 jours restants ; chaque renouvellement crée une **nouvelle clé**, sur la machine, qui ne voyage jamais (seule une preuve de contrôle du domaine passe par le réseau) : aucun risque de plus par renouvellement. Alerte URGENT sous 36 h restantes ; panne de Let's Encrypt de plusieurs jours : retirer le bloc `issuer acme` du `Caddyfile` et redéployer, retour aux certificats de 90 jours. Sonde externe adaptée (36 h pour un certificat de 6 jours, 14 jours sinon).
- **Redémarrage** : alerte URGENT `redemarre` dès que la machine a redémarré (lire le disque ou la mémoire à froid passe presque toujours par là) ; un seul e-mail, qui dit si le volume est ouvert ou fermé et donne toujours la même commande (`urgence.sh redemarre`) ; volume fermé, l'alerte `volume` est comptée comme déjà envoyée par cet e-mail (rappel au plus une fois par jour s'il reste fermé), et « site hors ligne » se tait dans les 30 min qui suivent le démarrage ou l'ouverture du volume. Redémarrage inattendu, sans maintenance annoncée par l'hébergeur : ne pas déverrouiller avant d'avoir compris (espace client, tickets, intervention), et en cas de doute suivre le plan d'incident (§6).
- **Le vrai risque est la clé du certificat TLS** : avec elle (ou avec le DNS), on peut se faire passer pour Shhgone et servir un site modifié qui volerait les clés. Défenses : DNSSEC, verrou de transfert, CAA lié à notre compte ACME (plus haut), et **surveillance des journaux publics de certificats** : `alerte.sh` envoie une alerte URGENT `certificat-inconnu` si un certificat émis ces 3 derniers jours pour le nom ou pour `www` n'est pas l'un de ceux que sert le site (crt.sh, une fois par jour ; seul le nom du domaine, public, est envoyé). Si l'alerte n'est pas un renouvellement de Caddy : révoquer le certificat, changer les clés, vérifier le DNS, prévenir les utilisateurs (§6).
- **Limite qui reste** (dite dans la page Sécurité) : le site est servi par le serveur à chaque visite ; un serveur pris peut servir un autre code. Les applications natives prévues (D42-20), signées et installées une fois, et le build reproductible (§28.1, empreintes publiées) la réduisent.

Sur la machine (Linux récent, Docker Engine 25 ou plus avec Compose 2.24 ou plus) :

> **Système du serveur de production** : **Ubuntu 26.04.1 LTS, noyau 7.0** (relevé à l'installation du 8 décembre 2026). Les scripts ont d'abord été écrits et essayés pour Debian 12 (`mawk` 1.3.4-20200120, `auditd` 3.0.9), puis pour Ubuntu (OpenSSH 10 et `loglevel SILENT`, `sshd-session` et `sshd-auth`, `wtmpdb` et `lastlog2`, `apport`) ; ils n'utilisent que ce que les deux ont : `awk` sans intervalles `{n}` (`mawk`, l'`awk` par défaut des deux), deux formes de `auditctl -l` essayées (`auditd` 3.0.9 et 3.1.2, `test-audit.sh`). **Relevé sur le serveur le 10 décembre 2026** (`. /etc/os-release; echo "$PRETTY_NAME"; uname -r; auditctl -v; mawk -W version 2>&1 | sed -n 1p; ssh -V`) : Ubuntu 26.04.1 LTS, noyau `7.0.0-48-generic`, `auditctl` 4.1.2, `mawk` 1.3.4 20260129, OpenSSH 10.2p1 (Ubuntu-2ubuntu3.8, OpenSSL 3.5.5). Si `auditctl -v` donne une version 4 (attendue sur Ubuntu 26.04), comparer `sudo auditctl -l` aux deux formes de `test-audit.sh` : une forme nouvelle ferait croire à des règles manquantes (alerte `audit-muet`).

> **Le plus simple** : `cd /opt/shhdrop && sudo deploy/preparer-machine.sh` pose les réglages de la liste ci-dessous que `deploy.sh` vérifie (sysctl, apport, Docker sans journal, syslog retiré, journald en mémoire, `sshd` silencieux, `ufw logging off`, registres des connexions, mémoire d'échange, NTP). Il liste ce qui manque, demande « o/N », ne touche pas à ce qui est déjà en place (relancer ne change rien), ne demande aucun secret, puis refait le contrôle des journaux de `deploy.sh` et dit ce qui reste à la main (pare-feu, paquets, modules PAM d'Ubuntu 26.04, volume chiffré). Après le changement de `sshd`, vérifier depuis une **deuxième** fenêtre que la connexion par clé marche encore (décision du propriétaire du 6 décembre, campagne d'essais, n° 36).

- **ressources adaptées à la machine** (D42-51) : à chaque installation ou relance, `commun.sh` (`ressources_machine`) donne au serveur un quart de la mémoire (1 Gio à 16 Gio ; `GOMEMLIMIT` = 90 %) et tous les processeurs sauf un, à Caddy 1/32 de la mémoire (256 Mio à 1 Gio) et la moitié des processeurs ; le serveur en tire ses places (§11). Une machine plus grosse donne plus de places à la relance suivante, sans rien changer aux fichiers. 2 processeurs et 4 Gio de mémoire au moins ;

- **disque** : `SHH_STORAGE_MAX` + 1 Gio libres au moins (201 Gio par défaut), sinon le serveur refuse de démarrer ;
- **dimensionnement des salons** : au pire, 2 Go de fichiers × `SHH_SALONS_MAX` (plus leurs conversations) ; le garde-fou `SHH_STORAGE_MAX` protège le disque (au-delà, plus de pièce ni de nouveau salon), et `SHH_SALONS_MAX=50` est conseillé pour un petit serveur. **`SHH_SALONS_MAX` est croisé avec la mémoire au démarrage** : non réglé (défaut 1 000, D42-90), il est ramené à ce que la mémoire porte ; réglé, le serveur refuse de démarrer, avec un message qui dit quoi changer, si les journaux des salons (256 Kio par salon au pire) dépasseraient 10 % de `GOMEMLIMIT` (par exemple 1 440 salons au plus avec 3 600 Mio) ou si la part de trames garantie à chaque salon tomberait sous 1 000 (§11). Les appels disque des conversations ne dépendent pas du nombre de salons ni de connexions : ils ont leurs propres bornes (§11) ;
- **volume chiffré** LUKS2 (AES-256-XTS, Argon2id) pour toutes les données, monté avec **`noatime`** ; la phrase de déverrouillage n'est jamais stockée sur le serveur (§22) ;
- **pas de mémoire d'échange** : `swapoff -a`, ligne retirée de `/etc/fstab` (`deploy.sh` refuse d'installer sinon) ;
- **Caddy non root** : dans `/etc/sysctl.d/60-shhdrop.conf`, `net.ipv4.ip_unprivileged_port_start=80`, puis `sysctl --system` (`deploy.sh` refuse d'installer sinon). Caddy tourne sous le compte 65532 sans aucune capacité et peut quand même écouter sur 80 et 443. Contrepartie : sur la machine elle-même, n'importe quel compte pourrait prendre 80 ou 443 pendant un redémarrage de Caddy ; la machine ne fait tourner que `sshd`, Docker, Caddy et le serveur (les conteneurs ont leur propre réseau), donc aucun compte ordinaire. Installation déjà faite : `chown -R 65532:65532 /srv/shhdrop/caddy` ;
- **vidages mémoire coupés** : `kernel.core_pattern=|/bin/false` dans `/etc/sysctl.d/`, en plus de la limite posée sur les conteneurs. **Ubuntu : apport réécrit cette valeur à chaque démarrage**, après `/etc/sysctl.d/` (constaté sur Ubuntu 26.04) : `systemctl mask apport.service apport-autoreport.path apport-autoreport.service apport-forward.socket`, `enabled=0` dans `/etc/default/apport`, puis `sysctl --system`. Vérifier après un redémarrage : `sysctl kernel.core_pattern` doit afficher `|/bin/false` (`deploy.sh` refuse sinon) ;
- **Docker sans journal sur le disque par défaut** : `/etc/docker/daemon.json` contient `{ "log-driver": "none" }`, puis `systemctl restart docker` (`compose.yaml` le coupe déjà pour nos conteneurs ; ceci couvre tout conteneur lancé à la main ; `deploy.sh` refuse sinon). `docker-buildx-plugin` sert à refaire l'image (`deploy/construire-image.sh`, §3.2) et à la préproduction (`preprod.sh` construit l'image, §15) : `deploy.sh` ne construit rien ; `docker-ce-rootless-extras` peut être retiré ;
- **journaux de la machine sans adresse IP sur le disque, et une heure au plus en mémoire**. `deploy.sh` **refuse d'installer** tant qu'un de ces réglages manque, et dit lequel et quoi faire (`journaux.sh`, banc d'essai `test-journaux.sh`) :
  - **pas de syslog** : sur Ubuntu, `rsyslog` est installé et actif par défaut ; il recopie le journal dans `/var/log/auth.log` (adresse de chaque connexion SSH, réussie ou non), `kern.log`, `ufw.log` et `syslog`, **sur le disque**, même avec journald en mémoire. `apt purge rsyslog` (ou `syslog-ng`), puis `rm -f /var/log/auth.log* /var/log/syslog* /var/log/kern.log* /var/log/ufw.log* /var/log/messages*`. Ce qui a déjà été écrit peut rester dans les blocs libérés du disque système (non chiffré) : faire ces réglages avant d'ouvrir SSH au public, ou réinstaller la machine si le doute compte ;
  - **journald en mémoire, une heure au plus** : fichier `/etc/systemd/journald.conf.d/60-shhdrop.conf` :

    ```ini
    [Journal]
    Storage=volatile
    MaxRetentionSec=1h
    MaxFileSec=15min
    ```

    puis `systemctl restart systemd-journald` et `rm -rf /var/log/journal/*` (journaux persistants d'avant ; `deploy.sh` refuse s'il en reste). `Storage=volatile` garde le journal dans `/run` (mémoire) jusqu'au redémarrage : sans les deux limites, les adresses écrites par `sshd` ou le noyau y restaient des semaines. journald n'efface que des fichiers entiers déjà fermés, et vérifie ces limites quand il écrit : `MaxFileSec` ferme le fichier en cours tous les quarts d'heure (1 mois par défaut), `MaxRetentionSec` efface ceux de plus d'une heure ; une entrée vit donc environ 1 h 15 au plus. Comme journald ne vérifie qu'en écrivant, le minuteur **`shhdrop-journal.timer`** fait en plus, tous les quarts d'heure, `journalctl --rotate --vacuum-time=1h` (1 h 15 au plus même sur une machine calme ; une passe par heure laisserait près de 2 h, un fichier fermé n'étant effacé que quand sa dernière entrée a plus d'une heure) : `cp deploy/systemd/shhdrop-journal.service deploy/systemd/shhdrop-journal.timer /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now shhdrop-journal.timer` (`deploy.sh` refuse tant qu'il n'est pas activé). Vérifier : `journalctl -o short-iso | head -n 1` (plus ancienne entrée) ;

    **Seule exception à « une heure au plus en mémoire »** (D42-107, §4, « Enquête et enregistrement des commandes ») : le journal d'`auditd` (commandes lancées, fichiers sensibles ouverts), posé par `deploy.sh`, vit dans un tmpfs à part, `/run/shhdrop-audit` (journal de 256 Mo, jamais sur le disque), jusqu'au redémarrage ou jusqu'à ce que la rotation l'écrase (estimation du 8 décembre : de l'ordre de 9 jours sur une machine calme ; moins avec beaucoup de connexions SSH de robots ou de commandes). Les messages de connexion de PAM et les messages de clé et de session de `sshd`, qui portent l'adresse IP, en sont exclus ; une adresse peut quand même s'y trouver, dans les arguments d'une commande tapée (par exemple `ssh` ou `curl` vers une adresse) ou dans un autre message lié à une connexion. Il n'est copié sur un disque que dans les traces d'un incident ;
  - **`sshd` silencieux** : fichier `/etc/ssh/sshd_config.d/10-shhdrop.conf` (préfixe 10 : `sshd` garde la **première** valeur lue, et Ubuntu pose parfois `PasswordAuthentication yes` dans `50-cloud-init.conf`) :

    ```
    LogLevel QUIET
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    X11Forwarding no
    ```

    SFTP et scp : coupés par `deploy.sh` (ligne `Subsystem sftp` mise en commentaire, §4, « Intégrité du serveur ») ; rien à faire ici.

    OpenSSH 10 (Ubuntu 26.04) affiche ce niveau `loglevel SILENT` dans `sshd -T` : c'est le même, `deploy.sh` accepte les deux noms. `X11Forwarding no` : inutile sur un serveur (Ubuntu le met à `yes`).

    puis `sshd -t && systemctl reload ssh`, et vérifier depuis **une deuxième session** que la connexion par clé marche encore avant de fermer la première. Ce réglage ne change que les journaux et interdit le mot de passe (déjà exigé plus bas ; avec lui, PAM écrirait l'adresse, `rhost=`, à chaque échec) : la connexion par clé de l'administrateur n'est pas touchée. `deploy.sh` lit la configuration effective (`sshd -T`). Contrepartie : plus aucune trace des connexions SSH, réussies ou non ; une intrusion par SSH ne se lirait plus dans les journaux (l'alerte `redemarre` et la sonde restent). Variante plus forte, à choisir par l'exploitant : SSH joignable seulement par un VPN (WireGuard sur la machine, port 22 fermé au public dans le pare-feu) ; les robots ne joignent plus `sshd`, `LogLevel QUIET` reste exigé ;
  - **pare-feu sans journal** : `ufw logging off` (sinon chaque paquet refusé, avec ses adresses, va dans le journal du noyau) ;
  - **suivi des connexions du pare-feu raccourci** : le noyau garde en mémoire, pour chaque connexion vue par le pare-feu, les adresses IP des deux bouts, jusqu'à **5 jours** par défaut pour une connexion TCP établie, même inactive. Dans `/etc/sysctl.d/` : `net.netfilter.nf_conntrack_tcp_timeout_established=1800` (30 min ; nos connexions longues envoient un signe de vie toutes les 25 à 45 s, WebSocket et relais, elles ne sont pas coupées). Le réglage ne s'applique que si le module `nf_conntrack` est déjà chargé quand `sysctl` passe au démarrage : le faire charger tôt, `echo nf_conntrack > /etc/modules-load.d/shhdrop-conntrack.conf` (sinon, chargé plus tard par le pare-feu ou Docker, il reprend ses 5 jours). Vérifier : `sysctl net.netfilter.nf_conntrack_tcp_timeout_established` (au-delà de 1800, `deploy.sh` refuse) ;
  - **registres des connexions vers `/dev/null`** : hors de tout journal et quel que soit `LogLevel`, l'adresse de chaque connexion réussie va dans un registre (`last`), et sur Ubuntu 24.04 celle de chaque tentative avec un nom de compte inconnu (les robots) dans `/var/log/btmp` (`lastb`), sur le disque. **Ubuntu 24.04** : `sshd` écrit lui-même `/var/log/wtmp`, `/var/log/btmp` et `/var/log/lastlog`. Les remplacer par des liens vers `/dev/null`, à chaque démarrage aussi :

    ```sh
    install -m 0644 deploy/systemd/00-shhdrop-connexions.conf /etc/tmpfiles.d/
    systemd-tmpfiles --create /etc/tmpfiles.d/00-shhdrop-connexions.conf   # remplace les fichiers par les liens
    rm -f /etc/logrotate.d/wtmp /etc/logrotate.d/btmp /var/log/wtmp.1 /var/log/btmp.1
    ```

    Le préfixe 00 l'emporte sur les lignes de `/usr/lib/tmpfiles.d/var.conf` qui recréent ces fichiers (essayé avec systemd 255, celui d'Ubuntu 24.04) ; sans les règles de logrotate, rien ne remet de fichier à la place des liens. `sshd` n'en souffre pas (il écrit dans `/dev/null`, ou saute le registre qui n'est pas un fichier) ; `last`, `lastb` et l'accueil « Last login » n'affichent plus rien. **Ubuntu 26.04** (si `wtmpdb` et `lastlog2` remplacent ces fichiers : bases `/var/lib/wtmpdb/wtmp.db` et `/var/lib/lastlog/lastlog2.db`, écrites par les modules PAM `pam_wtmpdb` et `pam_lastlog2`) : `pam-auth-update --disable wtmpdb lastlog2` (retire ces modules de `common-session`), `systemctl mask wtmpdb-update-boot.service`, puis `rm -f /var/lib/wtmpdb/wtmp.db /var/lib/lastlog/lastlog2.db`. Les deux versions : aucune ligne active `pam_lastlog.so`, `pam_lastlog2.so` ni `pam_wtmpdb.so` dans `/etc/pam.d/sshd`, `common-session` ni `common-session-noninteractive` (retirer ou commenter la ligne). Ces modules ne font qu'écrire le registre : la connexion n'en dépend pas, mais **vérifier depuis une deuxième session SSH** que l'on se connecte encore avant de fermer la première. `deploy.sh` refuse si l'un des trois fichiers de `/var/log` existe sans être un lien vers `/dev/null` (même vide : `sshd` y écrirait), si une des deux bases est un fichier non vide, si un de ces modules est actif, ou si une règle logrotate `wtmp` ou `btmp` reste ;
- **heure** synchronisée (NTP : `timedatectl set-ntp true`) ;
- **mises à jour de sécurité automatiques**, sans redémarrage automatique de la machine (`unattended-upgrades`, `Automatic-Reboot "false"`, §22) ;
- paquets `sqlite3` (exigé par `deploy.sh` et `preprod.sh` : copie des bases avant une mise à jour, §3.4) et, pour le compte (§12), `age` (version exacte, notée dans `deploy/.env`) et `curl` ;
- **SSH par clé seulement** (`PasswordAuthentication no`), **pare-feu** : 22, 80 et 443 en TCP, **443 en UDP** (HTTP/3, QUIC), et les ports du relais des appels (3478 en UDP et TCP, 49160 à 49999 en UDP : `deploy.sh` les ouvre lui-même avec ufw, §14), rien d'autre. Avec ufw : `ufw allow 22/tcp`, `ufw allow 80/tcp`, `ufw allow 443/tcp`, `ufw allow 443/udp`. Sans l'ouverture UDP, les navigateurs restent en HTTP/2 (rien ne casse). Tampons UDP conseillés par la bibliothèque QUIC de Caddy, dans `/etc/sysctl.d/` : `net.core.rmem_max=7500000` et `net.core.wmem_max=7500000` (sinon HTTP/3 marche, plus lentement).

## 2. Première installation

```sh
# Volume chiffré (exemple : /dev/sdb ; à adapter). La phrase est demandée au clavier.
cryptsetup luksFormat --type luks2 --cipher aes-xts-plain64 --key-size 512 --pbkdf argon2id /dev/sdb
cryptsetup open /dev/sdb shhdrop
mkfs.ext4 /dev/mapper/shhdrop
mkdir -p /srv/shhdrop
mount -o noatime,nodev,nosuid,noexec /dev/mapper/shhdrop /srv/shhdrop

# Dossiers attendus par compose.yaml (jamais créés par Docker). secrets/ : exigé même compte
# désactivé (vide), monté en lecture seule dans le serveur (§12.2).
install -d -o 65532 -g 65532 -m 0700 /srv/shhdrop/data
install -d -o 65532 -g 65532 -m 0700 /srv/shhdrop/caddy
install -d -o root -g 65532 -m 0750 /srv/shhdrop/secrets

# Copie du dépôt : /opt/shhdrop, à root, clone public en https sans identifiant.
git clone https://github.com/Skoow/shhgone.git /opt/shhdrop
chown -R root:root /opt/shhdrop && chmod 0755 /opt/shhdrop
cd /opt/shhdrop

# Réglages, cosign (§3.2), signataires autorisés (§3.5), puis installation d'une version
# (empreinte de l'image, numéro de sa Release signée et commit confirmé : procédure exacte au §3.2).
cp deploy/env.example deploy/.env && editor deploy/.env
deploy/deploy.sh sha256:<empreinte> <x.y.z> <commit>
```

La copie du dépôt est **`/opt/shhdrop`** : un clone public en https, **sans identifiant** (ni jeton, ni clé de déploiement, ni assistant d'identifiants) ; **le serveur ne détient jamais d'accès en écriture à GitHub**. Elle appartient à root et n'est modifiable que par lui (`chown -R root:root /opt/shhdrop`) : `deploy.sh` tourne en root depuis elle, et ses verrous lancent git sans `safe.directory`, donc refusent une copie d'un autre compte. Elle n'est mise à jour **que par `git fetch origin`**, jamais par `git pull` (§3.5) : `deploy.sh` l'avance lui-même au commit vérifié.

Ne pas inscrire le volume dans `/etc/fstab` ni `/etc/crypttab` avec une clé : il se déverrouille à la main (§5).

**Première installation, base d'intégrité** : aucune base n'existe encore, donc rien à contrôler avant ; `deploy.sh` le dit (« première base ») et pose la première base à la fin. Ensuite, dans l'ordre : phrase de reconnaissance, pièges, e-mail d'essai (§3.6, étapes 2 à 4).

**Machine installée sans `secrets/`** : le créer (dernière ligne ci-dessus) avant le prochain `deploy.sh`, qui refuse sinon.

**`deploy/.env` est lu, jamais exécuté** (`lire-env.sh`, par `deploy.sh`, `preprod.sh`, `alerte.sh` et `sauvegarder.sh`, tous en root). Il doit appartenir à root et n'être modifiable que par lui (`chown root:root deploy/.env && chmod 0600 deploy/.env` : 0600, car la phrase de reconnaissance y est), sinon tout est refusé. Chaque ligne est vide, un commentaire (`#…`) ou `SHH_…=valeur` (`export` devant est toléré) ; une valeur avec une espace se met entre guillemets simples. Refusés, avec le numéro de la ligne : toute autre variable (`PATH`, `COMPOSE_FILE`…), et dans une valeur sans guillemets simples `$`, `` ` ``, `\`, `;`, `&`, `|`, `<`, `>`, `(`, `)`. Ce qui était accepté avant garde la même valeur.

## 3. Mise à jour et retour arrière

### 3.1 Publier une version : étiquette, Release signée

Une version publique est une **étiquette `web-v<x.y.z>`** posée par le propriétaire sur un commit de `main` dont la CI est verte (`git tag web-v1.0.0 <commit> && git push origin web-v1.0.0`). Le workflow `.github/workflows/release.yml` (spec §28.2) :

1. relance toute la CI sur ce commit (tests, `repro` sur deux machines, `repro-docker` : le site de l'image = celui des builds de la CI) ; exige que le commit soit dans `main` et que le dernier passage des tests navigateur (`ui`, la nuit ou « Run workflow ») sur ce commit soit vert, filtré compris (dit) ;
2. reconstruit le site (`SHH_SITE_COMPTES=1`, comme l'image), vérifie qu'il est identique aux builds du job `repro`, et écrit `release.json` (version, commit, chemin, taille et SHA-256 de chaque fichier, `web/scripts/release-manifest.mjs`), `SHA256SUMS` et `dist.tar.gz` (archive déterministe) ;
3. construit **l'image du serveur** deux fois, sur deux machines (job `image`, `deploy/construire-image.sh`, §3.2), sans aucun droit d'écriture ;
4. dans un job à part, qui ne lance aucun code npm (`publier-image`, seul à avoir `packages: write`) : exige la même empreinte des deux builds, vérifie que le `/site` de l'image est `release.json` octet pour octet et que ses trois binaires (serveur, `shhcheck`, Caddy) sont là, la pousse telle quelle sur **`ghcr.io/skoow/shhgone`** (étiquette `web-v<x.y.z>`, empreinte inchangée), vérifie qu'elle se lit **sans identifiant** (paquet public, §3.2), puis la signe **sans clé** (`cosign sign`, même identité que le manifeste) et revérifie cette signature comme `deploy.sh` ;
5. dans un dernier job, sans code npm non plus (`signer`) : écrit `image.json` (version, commit, `ghcr.io/skoow/shhgone@sha256:…`, SHA-256 de `release.json` : ce fichier lie l'image au site), signe `release.json` et `image.json` **sans clé** (`cosign sign-blob`, jeton OIDC de GitHub Actions, certificat Fulcio, inscription dans le journal public Rekor), revérifie les trois signatures avec l'identité exacte qu'utilise `deploy.sh`, et publie la Release GitHub : `release.json`, `release.json.sigstore.json` (le bundle), `image.json`, `image.json.sigstore.json`, `SHA256SUMS`, `dist.tar.gz` ; ses notes donnent l'empreinte de l'image et la commande `deploy.sh`.

Aucun secret : les signatures viennent de l'identité du workflow (`id-token: write` dans ces deux jobs seulement), la publication de l'image du `GITHUB_TOKEN` (`packages: write` dans `publier-image` seulement). Ce que les signatures prouvent : « site **et** image (binaires du serveur et de `shhcheck` compris) construits par `release.yml` de `Skoow/shhgone`, depuis ce commit public ». Ce qu'elles ne prouvent pas : que ce code est sain. Un compte GitHub volé peut signer une version piégée : elle sera publique et inscrite dans Rekor (détectable, pas empêché ; c'est le rôle des verrous du §3.5).

Le manifeste n'est **pas** commité dans le dépôt avant l'étiquette : un commit ne peut pas contenir le manifeste de son propre build (spec §28.2). Le site d'une Release affiche son numéro (« Version 1.0.1 », `SHH_VERSION`, tiré de l'étiquette par `release.yml` et donné à tous ses builds : job `repro` de `ci.yml`, `repro-docker`, site du manifeste, image) ; un build sans numéro (CI ordinaire, préproduction, démo) affiche le début du commit (`SHH_BUILD_ID`). Le numéro entre dans les octets du site : un build de l'étiquette sans le même `SHH_VERSION` ne donne pas le site signé. Pour prouver « build local = build CI », reconstruire le site de ce commit (§3.3) et comparer à `release.json` de la Release.

### 3.2 L'image : construite, publiée et signée par GitHub, puis installée

L'image n'est jamais construite à la main : `release.yml` la construit (§3.1), la publie sur **`ghcr.io/skoow/shhgone`** (seul dépôt accepté par `deploy.sh` : `SHH_IMAGE_REPO` vaut cela par défaut, et toute autre valeur dans `deploy/.env` fait refuser l'installation) et la signe. Le serveur la télécharge **sans identifiant** : le paquet doit être public.

**Build reproductible de l'image** (`deploy/construire-image.sh`, le même script en CI et pour qui veut refaire l'image) : `SHH_BUILD_ID` = les 7 premiers chiffres du commit et `SHH_VERSION` = le numéro de l'étiquette (tous deux dans les octets du site : ce sont eux qui rendent le `/site` de l'image identique aux builds de la CI, donc au manifeste), `SOURCE_DATE_EPOCH` = date du commit, dates des fichiers réécrites (`rewrite-timestamp`), BuildKit **v0.35.2 épinglé par empreinte** (constructeur `docker-container` recréé à chaque fois), une seule plateforme (`linux/amd64`), aucune attestation (`--provenance=false --sbom=false` : elles portent l'heure du build), archive OCI poussée telle quelle par `crane` (empreinte inchangée). `release.yml` exige la même empreinte de deux builds sur deux machines. Essayé sur le commit `41748bc` : deux builds sans cache, dans deux dossiers différents, à des heures différentes, ont donné la même archive, octet pour octet. Pour refaire l'image soi-même et comparer à celle de la Release (Docker avec buildx, linux/amd64, arbre propre) :

```sh
git checkout web-v<x.y.z>
SHH_VERSION=<x.y.z> deploy/construire-image.sh /tmp/image   # écrit /tmp/image/image.tar et /tmp/image/empreinte
cat /tmp/image/empreinte                  # doit être l'empreinte des notes de la Release (et d'image.json)
```

**Visibilité du paquet (une fois, après la première publication).** Sur un compte personnel, GitHub crée tout nouveau paquet **privé**. `release.yml` le détecte : l'étape « Image lisible sans identifiant (paquet public) » du job `publier-image` échoue, **avant toute signature**, avec un message qui le dit. Le propriétaire, connecté à GitHub :

1. ouvrir `https://github.com/users/Skoow/packages/container/shhgone/settings` (ou : photo du profil en haut à droite, **Your profile**, onglet **Packages**, paquet **shhgone**, puis **Package settings** en bas de la colonne de droite) ;
2. dans **Danger Zone**, cliquer **Change visibility**, choisir **Public**, taper `shhgone` pour confirmer, puis **I understand the consequences, change package visibility** ;
3. sur la même page, **Manage Actions access** : `Skoow/shhgone` doit y être, avec le rôle **Write** (posé seul quand `release.yml` crée le paquet ; sinon **Add Repository**, `shhgone`, rôle **Write**) ;
4. revenir à l'exécution de `release.yml` (onglet **Actions**), **Re-run jobs**, puis **Re-run failed jobs** : l'image est repoussée (même empreinte), lue sans identifiant, signée, et la Release est publiée.

Vérifier ensuite, depuis n'importe quel poste sans être connecté : `docker pull ghcr.io/skoow/shhgone@sha256:<empreinte>` doit réussir. Un paquet public ne peut plus redevenir privé ; il ne contient que ce que le dépôt public permet déjà de reconstruire (aucun secret : l'image n'en a aucun).

**Première mise en ligne** (dans l'ordre ; le serveur est prêt : §1, §2, §3.5) :

1. `main` est vert (onglet **Actions**, workflow `ci`, dernier commit de `main`), et la conversation de développement a donné le **commit complet** à publier (40 chiffres hexadécimaux) : c'est le commit de `main` que l'on étiquette.
2. Poser l'étiquette depuis le poste du propriétaire : `git fetch origin && git tag web-v1.0.0 <commit> && git push origin web-v1.0.0`.
3. Attendre la fin de `release.yml` (onglet **Actions**, exécution « release » de `web-v1.0.0` ; CI entière, deux builds de l'image, environ une heure). Au premier passage, s'il échoue sur « Image lisible sans identifiant » : rendre le paquet public (ci-dessus), puis **Re-run failed jobs**.
4. Ouvrir la Release `web-v1.0.0` (`https://github.com/Skoow/shhgone/releases/tag/web-v1.0.0`) : ses notes donnent l'**empreinte** de l'image (`sha256:…`, 64 chiffres hexadécimaux) et le **commit**. Le commit doit être, chiffre pour chiffre, celui que donne la conversation de développement (verrou V3, §3.5 : c'est cette comparaison qui compte, pas la copie depuis GitHub) ; s'il diffère, ne rien installer.
5. Sur le serveur, en root, dans `/opt/shhdrop` (§2), avec `git fetch` seulement, **jamais `git pull`** (§3.5) :

```sh
cd /opt/shhdrop
git fetch origin
deploy/deploy.sh sha256:<empreinte> 1.0.0 <commit>
```

Pour les versions suivantes, la même suite, avec `web-v<x.y.z>` et `<x.y.z>`.

**Mise à jour en une commande** (`maj.sh`, 4 décembre 2026) : une fois l'étiquette poussée, inutile d'attendre la Release ni de recopier l'empreinte. Sur le serveur, en root :

```sh
cd /opt/shhdrop && git fetch origin && deploy/maj.sh <x.y.z> <commit>
```

`maj.sh` attend la Release `web-v<x.y.z>` (une minute entre deux essais, deux heures au plus), vérifie la signature d'`image.json` (release.yml sur cette étiquette exactement, cosign épinglé), exige qu'il désigne **ce commit**, en lit l'empreinte, puis lance `deploy.sh` avec elle (toutes ses vérifications habituelles). Le commit reste la seule chose à recopier : c'est le verrou V3 (§3.5), celui que la conversation de développement donne. Banc d'essai : `test-provenance.sh` (`empreinte_signee`).

**cosign sur le serveur** (une fois, puis à chaque montée de version ; version et empreinte épinglées, les mêmes que `deploy/provenance.sh`, qui refuse tout autre binaire) : cosign **v3.1.6** (publiée le 25 novembre 2026 ; empreinte relevée le 15 décembre 2026 dans `cosign_checksums.txt` de la Release et recalculée sur le binaire téléchargé). Changer de cosign change `/usr/local/bin/cosign`, suivi par le contrôle d'intégrité : sans précaution, le contrôle de la nuit envoie une alerte URGENT et `deploy.sh` s'arrête (« des fichiers ont changé »). Et `maj.sh` est celui du commit installé : il exige l'**ancienne** version de cosign. **Montée de version, dans cet ordre** (audit d'exploitation du 16 décembre, H1 ; ordre établi en lisant les scripts, pas encore rejoué sur le serveur) :

1. Installer le nouveau cosign (les trois commandes ci-dessous).
2. `sudo deploy/integrite.sh verifier --sans-courriel` : la liste ne doit contenir **que** `changé : /usr/local/bin/cosign`. Si oui, écrire cette ligne dans un fichier et `sudo deploy/integrite.sh refaire --attendu <fichier> "cosign v3.1.6"` (« Intégrité du serveur », modification faite à la main) ; relire la liste affichée. Autre chose dans la liste : ne rien refaire, `sudo /opt/shhdrop/deploy/urgence.sh integrite`. Ne pas passer par `urgence.sh integrite` pour le seul cosign : elle le classerait en compromission présumée (fichier du système hors paquet Debian).
3. Installer la nouvelle version par `deploy/deploy.sh sha256:<empreinte> <x.y.z> <commit>` (§3.2), pas par `maj.sh` (celui de la copie refuserait le nouveau cosign) ; les suivantes, de nouveau par `maj.sh`.

À faire plus tard (même audit) : que `deploy.sh` installe lui-même le cosign épinglé, après les verrous, et l'ajoute à ce qu'il accepte dans la base d'intégrité ; le propriétaire n'aurait plus rien à taper.

```sh
curl -fsSL -o /tmp/cosign https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-linux-amd64
echo "318a99ade4156a0c4113aa983b46c0a0830fa7896a096c63121ee47b610a94c6  /tmp/cosign" | sha256sum -c -
install -m 0755 -o root -g root /tmp/cosign /usr/local/bin/cosign && rm /tmp/cosign
```

**Hôtes que le serveur doit joindre pendant `deploy.sh`** (HTTPS, port 443, en sortie ; un pare-feu sortant doit les laisser passer, rien d'autre n'est demandé) :

| Hôte | Pour quoi |
|---|---|
| `github.com` | `git fetch` de la copie du dépôt ; téléchargement de `release.json`, `image.json` et de leurs bundles (Release) |
| `release-assets.githubusercontent.com`, `objects.githubusercontent.com` | fichiers de la Release (GitHub y redirige les téléchargements) |
| `ghcr.io` | l'image et sa signature (`cosign verify`, `docker pull`, sans identifiant) |
| `pkg-containers.githubusercontent.com` | couches de l'image (ghcr.io y redirige les téléchargements) |
| `tuf-repo-cdn.sigstore.dev` | racine de confiance de Sigstore (TUF), lue par cosign et gardée dans `/root/.sigstore` |
| `rekor.sigstore.dev` | journal de transparence, si cosign doit y lire une inscription que le bundle ou la signature n'emporte pas |
| `registry-1.docker.io`, `auth.docker.io`, `production.cloudflare.docker.com` | image épinglée du contrôle (Node du `Dockerfile`) ; Caddy est dans l'image du site depuis le 21 décembre 2026 |

**Hors de `deploy.sh`, la machine joint aussi** (HTTPS, port 443, en sortie ; scripts de la machine, jamais le conteneur) : les miroirs Debian et, pour le bouton « Vérifier la dernière version du site » (D42-72), `github.com`, `ghcr.io` et les services de cosign (Sigstore), comme `deploy.sh` ; `api.osv.dev` (base publique des failles connues, une fois par jour par `alerte.sh` pour la section « Entretien » du tableau de bord, D42-71 : seulement des noms et versions de paquets publics, sans jeton ; bloqué, la section dit « OSV injoignable », en orange) ; `github.com` (`git fetch` quotidien d'`alerte.sh` : retard de la copie) et `api.github.com` (bilan du lundi, si le jeton en lecture seule est posé). Le dépôt ne gère aucun pare-feu sortant (`ufw` n'ouvre que des ports entrants) : si tu en ajoutes un, laisses-y passer ces hôtes.

Ni Fulcio (`fulcio.sigstore.dev`) ni aucun accès en écriture : le serveur ne signe rien et ne publie rien. Après la mise en ligne, le site lui-même ne fait aucune connexion sortante, sauf celles des relais du paiement (§13).

Commandes courantes, sur le serveur (jamais `git pull` : voir §3.5) :

```sh
git fetch origin                                       # télécharge les commits, ne change aucun fichier
deploy/deploy.sh sha256:<empreinte> <x.y.z> <commit>   # verrous (§3.5), image et provenance, installe, contrôle, revient en arrière si le contrôle échoue
deploy/deploy.sh status                                # version, commit en service et précédents, commit installé, conteneurs
deploy/deploy.sh rollback                              # réinstalle la version précédente (image, provenance et verrous revérifiés)
```

`<commit>` : le commit complet (40 chiffres hexadécimaux) de l'étiquette `web-v<x.y.z>`, donné par la conversation de développement ; celui des notes de la Release doit lui être identique, mais c'est celui de la conversation qui compte (§3.5, V3). `<empreinte>` : celle des notes de la Release ; une empreinte fausse est refusée (elle doit être celle d'`image.json`, signé).

**Vérification de l'image et de la provenance** (spec §28.7 ; `deploy/provenance.sh`), sans option, variable ni commande pour la sauter (spec §28.8, C2) :

1. le binaire `cosign` a l'empreinte épinglée ;
2. **avant tout téléchargement de l'image** (`verifier_image`) : `release.json`, `image.json` et leurs bundles sont téléchargés depuis la Release `web-v<x.y.z>` (https seulement, 4 Mio au plus ; gardés dans `deploy/.provenance/<x.y.z>/` une fois vérifiés, mais revérifiés à chaque installation) ; `cosign verify-blob` de chacun avec l'émetteur `https://token.actions.githubusercontent.com` et l'identité **exacte** `https://github.com/Skoow/shhgone/.github/workflows/release.yml@refs/tags/web-v<x.y.z>` (jamais d'expression ouverte, jamais `--insecure-ignore-tlog`) ; `image.json` doit être, octet pour octet, celui que `deploy.sh` recalcule de la version, du commit de `release.json`, de **l'empreinte donnée en argument** et du SHA-256 de `release.json` (une autre empreinte est refusée, en nommant celle qui est signée) ; enfin `cosign verify ghcr.io/skoow/shhgone@<empreinte>` avec la même identité exacte et le même émetteur (signature de l'image dans le registre) ;
3. seulement alors `docker pull ghcr.io/skoow/shhgone@<empreinte>` (par empreinte : Docker vérifie le contenu) ;
4. avant tout démarrage, le dossier `/site` de l'image (copié sans la lancer) doit redonner `release.json` **octet pour octet** : mêmes fichiers, ni plus ni moins, mêmes tailles, mêmes empreintes, même version. Le manifeste est recalculé en shell (`manifeste_de`, identique à `release-manifest.mjs`, prouvé par le banc d'essai et par `release.yml`) : aucun analyseur JSON ne lit un fichier reçu.

Un refus arrête tout (`installation refusée`) : le site en service n'est pas touché. Une Release sans `image.json` ne peut pas être installée.

### 3.3 Vérifier soi-même un site en ligne

Depuis un autre poste, avec une copie du dépôt qui ne vient pas du site, et cosign :

```sh
v=<x.y.z>
curl -fsSLO https://github.com/Skoow/shhgone/releases/download/web-v$v/release.json
curl -fsSLO https://github.com/Skoow/shhgone/releases/download/web-v$v/release.json.sigstore.json
cosign verify-blob release.json --bundle release.json.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity "https://github.com/Skoow/shhgone/.github/workflows/release.yml@refs/tags/web-v$v"
node web/scripts/verify-site.mjs https://shhgone.com release.json
# L'image du serveur (empreinte : ligne « image » d'image.json, signé comme release.json) :
curl -fsSLO https://github.com/Skoow/shhgone/releases/download/web-v$v/image.json
curl -fsSLO https://github.com/Skoow/shhgone/releases/download/web-v$v/image.json.sigstore.json
cosign verify-blob image.json --bundle image.json.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity "https://github.com/Skoow/shhgone/.github/workflows/release.yml@refs/tags/web-v$v"
cosign verify "$(sed -n 's/^  "image": "\(.*\)",$/\1/p' image.json)" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity "https://github.com/Skoow/shhgone/.github/workflows/release.yml@refs/tags/web-v$v"
```

Pour prouver en plus « build local = build CI » : se placer sur l'étiquette (`git checkout web-v$v`), puis `cd web && npm ci --ignore-scripts && SHH_SITE_COMPTES=1 SHH_VERSION=$v SHH_BUILD_ID=$(git rev-parse --short=7 HEAD) SOURCE_DATE_EPOCH=$(git log -1 --format=%ct) npm run build`, et `node scripts/release-manifest.mjs dist --name shhdrop-web --version $v --commit $(git rev-parse HEAD) --out /tmp/rel && cmp /tmp/rel/release.json ../release.json`. La section « Vérifier cette version » de la page Sécurité du site (adresse directe `/verify`) dit la même chose, en clair.

### 3.4 Contrôles et limites

Contrôle fait par `deploy.sh` après le démarrage, sans option pour le sauter : conteneur en bonne santé (`/healthz` local) ; `https://<site>/api/captcha` répond 200 à travers Caddy ; page d'accueil avec HSTS ; poignée de main TLS 1.3 limitée à `X25519MLKEM768` (test bloquant de la §30) ; **le site servi à travers Caddy est celui du manifeste signé** (`web/scripts/verify-site.mjs` de la copie du dépôt, lancé dans l'image Node épinglée du `Dockerfile` : chaque fichier, ses variantes `.br`/`.gz` et le repli monopage ; spec §28.7). Un échec ramène la version précédente.

À savoir :

- **un redémarrage du serveur, propre ou brutal, ne perd plus les envois en cours ni les ouvertures** (D42-31, 28 novembre) : chaque segment acquitté est sur le disque, l'état de l'envoi et des ouvertures est dans `shares.db` (tables `shares_envoi` et `shares_ouvertures`) ; les pages ouvertes reprennent d'elles-mêmes l'envoi au premier segment manquant (jeton neuf par `S_gestion`) et la lecture (par l'octroi, sans consommer d'ouverture). Un envoi échu pendant l'arrêt, ou dont la page ne revient pas dans les 15 min, est effacé. Les salons ouverts sont repris aussi (salons persistants, §10), même après un arrêt brutal (dernière seconde au plus perdue), **pièces encore en envoi comprises** depuis D42-32 (la page reprend au premier segment non acquitté). Ne sont pas repris : limites de débit et défis anti-robot (remis à neuf), étapes d'inscription et d'ajout de passkey (à refaire ; la page fait oublier la passkey créée au gestionnaire, là où le navigateur le permet). `shares.db` passe au schéma 7 (D42-32) ; relancer `deploy.sh` avec la même empreinte ne redémarre rien ;
- **retour arrière sûr malgré une migration de schéma** (D42-32, `bases.sh`) : une image plus ancienne refuse une base de schéma plus récent (`shares.db`, `comptes.db`, `paiements.db`, `messagerie.db`). `messagerie.db` n'est jamais copiée ni sauvegardée (messages chiffrés de passage) : si une version change un jour son schéma, le retour arrière automatique n'est plus possible, à dire dans cette version. Avant chaque changement d'image, `deploy.sh` et `preprod.sh` **arrêtent proprement le serveur en service et copient ses bases** (API de sauvegarde de SQLite, sous le compte 65532, intégrité vérifiée, 0600, dans `<SHH_DATA_ROOT>/retour/` sur le volume chiffré ; refus si ce dossier est ailleurs ; l'ancienne copie est d'abord effacée par `shred`), puis démarrent la nouvelle image. Contrôle réussi : la copie est effacée (`shred`). Contrôle raté : le nouveau serveur est arrêté, **chaque base dont le schéma a changé est remise à la copie** avant de relancer l'ancienne image ; une base au même schéma est gardée telle quelle. **Ce qui est perdu dans une base remise** : tout ce qui y a été écrit entre la mise à jour et le retour arrière (quelques minutes au plus : la durée du contrôle) : partages créés ou envois commencés pendant ce temps (leurs fichiers sont effacés au démarrage), messages et pièces des salons de ces minutes ; et, pour `comptes.db` ou `paiements.db` si leur schéma avait changé, comptes créés et pass payés pendant ces minutes (un pass payé perdu se rétablit par l'accès offert, §13). Risque (faible, rare) : un salon actif pendant ces minutes peut redonner des numéros de message déjà vus par les membres connectés (la copie précède les rangs donnés par la nouvelle image) ; ils retrouvent la suite en rechargeant la page. Pour l'éviter : annoncer la mise à jour (§5) quand elle change un schéma. La copie arrête le site quelques secondes de plus qu'avant (le temps de copier les bases, serveur arrêté). Un `deploy.sh rollback` lancé plus tard (hors de ce retour automatique) vers une image d'un schéma plus ancien échoue au contrôle et revient de lui-même à la version en service : sans copie de ce moment-là, il n'y a rien à remettre ;
- le retour arrière ne concerne que l'image : `Caddyfile`, `compose.yaml` et `deploy.sh` restent ceux du commit installé (§3.5). Pour les ramener en arrière : un nouveau commit signé qui les rétablit, une nouvelle Release, puis `deploy.sh` (une copie modifiée à la main, `git checkout <commit> -- deploy/` par exemple, est refusée par les verrous) ;
- une version installée avant la vérification de provenance n'a pas de numéro (`deploy/.release.version` absent), et une version installée avant les verrous n'a pas de commit (`deploy/.release.commit` absent) : `rollback` vers elle est refusé, et le contrôle d'un retour arrière automatique vers une version sans numéro échoue (le site reste alors à vérifier à la main) ;
- `deploy/deploy.sh "$(cat deploy/.release)"` (après un redémarrage, §5) réinstalle l'image en service avec sa version et son commit déjà vérifiés (`deploy/.release.version`, `deploy/.release.commit`) : la provenance et les verrous sont revérifiés (§3.5), ce qui demande Sigstore et `ghcr.io` (et `github.com` si les manifestes ne sont pas déjà gardés dans `deploy/.provenance/`) ;
- si le serveur refuse de démarrer, son message n'est écrit nulle part (aucun journal). Pour le lire : `deploy/deploy.sh diagnose`.

### 3.5 Verrous de mise en ligne

Risque visé : un compte GitHub volé pousse un code piégé (dans le site, le serveur, ou `deploy.sh` lui-même), signe une Release avec `release.yml` (§3.1 : la signature cosign prouve « construit par ce workflow », pas « voulu par le propriétaire »), et le propriétaire l'installe par erreur. Trois verrous, **tous obligatoires**, sans option, variable ni commande pour les sauter (`deploy/verrous.sh` ; spec §28.7) :

| Verrou | Ce que `deploy.sh` exige | Contre quoi |
|---|---|---|
| **V1** signatures | le commit du manifeste signé (`release.json`, champ `commit`) est dans la copie du dépôt et passe `git verify-commit` avec `/etc/shhdrop/signataires-autorises` ; puis **chaque** commit entre le commit installé et le nouveau, fusions et leurs branches comprises, a une bonne signature d'un signataire autorisé (`%G?` = `G`) | un commit poussé par quelqu'un qui n'a pas la clé de signature : non signé, signé par une autre clé, ou fait sur le site de GitHub (signé par la clé GPG de GitHub, jamais acceptée : seules les signatures SSH du fichier comptent, gpg est désactivé pour cette vérification) |
| **V2** histoire | le commit installé (`/etc/shhdrop/commit-installe`) est un ancêtre du nouveau (`git merge-base --is-ancestor`) | une histoire réécrite (`push --force`) qui retirerait ou remplacerait des commits déjà vérifiés, ou ferait revenir à un ancien commit (et à ses failles corrigées depuis) |
| **V3** confirmation | le commit complet donné en argument (`deploy.sh sha256:<empreinte> <x.y.z> <commit>`) est celui du manifeste signé | une Release ou une étiquette posée sur un autre commit que celui que le propriétaire a voulu ; le commit vient de la conversation de développement, un autre canal que GitHub |

Avant d'installer, `deploy.sh` affiche le résumé des changements depuis le commit installé : `git log --oneline` (30 commits au plus, puis le nombre restant) et `git diff --stat` (30 fichiers au plus, puis la ligne de total), sans caractère de contrôle. Le lire : un changement dans `deploy/`, `server/` ou un fichier inattendu se voit ici.

**Fichiers du serveur**, hors de la copie du dépôt, à root :

```sh
install -d -o root -g root -m 0755 /etc/shhdrop
cat >/etc/shhdrop/signataires-autorises <<'EOF'
shhgone-dev namespaces="git" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKy87HxSEheG8vEPhSs9u2KZCtVErAQfpmprtUJCZ2w7
EOF
chown root:root /etc/shhdrop/signataires-autorises && chmod 0644 /etc/shhdrop/signataires-autorises
# Contrôle : l'empreinte doit être SHA256:32dP45eSMmVSt/G/CGvcxl/P+MO3Nwj9xeTh/GSA2wc
cut -d' ' -f3,4 /etc/shhdrop/signataires-autorises | ssh-keygen -lf -
```

- `signataires-autorises` : format `allowedSignersFile` de git (une ligne par clé : principal, `namespaces="git"`, clé publique SSH). `shhgone-dev` est la clé qui signe tous les commits de ce dépôt (empreinte `SHA256:32dP45eSMmVSt/G/CGvcxl/P+MO3Nwj9xeTh/GSA2wc`, clé publique tirée de la signature SSH d'un commit, `git cat-file -p HEAD`, et recalculée). `deploy.sh` refuse si le fichier manque, n'est pas un fichier ordinaire à root (lien refusé), a des droits plus larges que 0644, ne nomme aucune clé, ou si `/etc/shhdrop` est modifiable par le groupe ou les autres.
- **V4, plus tard** : la clé du propriétaire, sur son propre appareil, en deuxième ligne `proprietaire namespaces="git" ssh-ed25519 AAAA…`. Pas encore exigée : tant qu'elle n'y est pas, tout commit signé par `shhgone-dev` passe V1.
- `commit-installe` : écrit par `deploy.sh` seulement, après une installation réussie (contrôle de santé compris), jamais à la main. Un fichier présent mais mal réglé ou illisible est refusé, jamais pris pour une absence.
- Outils : `git` et `ssh-keygen` (paquet `openssh-client`). La copie du dépôt est **celle de `deploy.sh`** (pas de variable dans `deploy/.env`) : ce sont ses `Caddyfile`, `compose.yaml`, `deploy.sh` et `verify-site.mjs` que l'installation emploie, c'est donc elle qui doit être au commit vérifié.

**Procédure** :

1. `git fetch origin` dans la copie du dépôt, **jamais `git pull`**. `deploy.sh` ne fait aucun accès réseau pour les verrous (choix : la copie n'est mise à jour que par l'exploitant, et `git fetch` ne change aucun fichier ; `alerte.sh` en fait déjà un par jour, §4). Le serveur n'a aucun accès en écriture à GitHub (§2).
2. `deploy/deploy.sh sha256:<empreinte> <x.y.z> <commit>`. Le `deploy.sh` qui tourne est celui du commit installé (déjà vérifié) : il vérifie le nouveau commit (V1, V2), avance la copie (`git merge --ff-only <commit>`, sans réseau ; refusé si la copie n'est pas propre ou pas sur le commit installé), puis relance le `deploy.sh` de ce commit vérifié, qui refait toutes les vérifications, affiche le résumé, puis vérifie la provenance et V3 avant que rien ne démarre.
3. Après une installation réussie, `/etc/shhdrop/commit-installe` et `deploy/.release.commit` nomment le nouveau commit.

Pourquoi jamais `git pull` : il mettrait dans la copie le `deploy.sh` venu de GitHub **avant** toute vérification, et c'est lui qui tournerait. Un `deploy.sh` piégé ne vérifie rien. Si la copie n'est pas sur le commit installé, `deploy.sh` refuse et dit de revenir au commit installé (`git reset --hard $(cat /etc/shhdrop/commit-installe)`, les fichiers non suivis comme `deploy/.env` restent).

**Première installation sous verrous** (`/etc/shhdrop/commit-installe` absent) : seul V1 s'applique, au commit installé ; l'histoire qui le précède n'est pas vérifiée, et `deploy.sh` le dit (« PREMIÈRE installation sous verrous »). Un `deploy.sh` en place qui n'a pas encore les verrous ne vérifie rien : cette fois-là, vérifier à la main avant d'avancer la copie, puis installer :

```sh
git fetch origin
S=/etc/shhdrop/signataires-autorises
git -c gpg.ssh.program=ssh-keygen -c gpg.ssh.allowedSignersFile=$S -c gpg.program=false verify-commit <commit>   # « Good "git" signature for shhgone-dev »
git merge --ff-only <commit>
deploy/deploy.sh sha256:<empreinte> <x.y.z> <commit>
```

**Retour arrière et réinstallation** : `deploy.sh rollback` et `deploy.sh "$(cat deploy/.release)"` reprennent le commit noté avec l'image (`deploy/.release.prev.commit`, `deploy/.release.commit`). Les verrous y sont revérifiés autrement : le commit doit passer V1 et être le commit installé ou **l'un de ses ancêtres** (histoire déjà vérifiée), son manifeste doit le nommer (V3), et la copie doit être sur le commit installé (ou sur un descendant qui passe V1 et V2 : après une installation qui a échoué au contrôle, la copie reste sur le nouveau commit). Un retour arrière ne change **pas** `commit-installe` : il reste le plus récent commit installé, et la prochaine installation devra en descendre. Un code fautif se corrige donc par un nouveau commit signé (un `git revert`), jamais en réécrivant l'histoire. Une version installée avant les verrous n'a pas de commit noté : `rollback` vers elle est refusé.

**Limites, honnêtement** :

- La clé `shhgone-dev` est **partagée par l'environnement de développement** : elle signe tout commit fait dans une session de cet environnement qui a accès à ce dépôt. Qui contrôle **à la fois** le compte GitHub **et** une telle session peut signer un commit piégé, qui passera V1 et V2. Il reste V3 (le propriétaire doit confirmer ce commit, depuis la conversation de développement) et le résumé des changements. **V4** (la clé du propriétaire, seule exigée sur le commit installé) fermera ce cas.
- V3 ne vaut que si le propriétaire tire le commit de la conversation de développement et lit le résumé : un commit copié depuis GitHub ne prouve rien.
- Les verrous prouvent qui a signé, pas que le code est sain.
- Le premier `deploy.sh` sous verrous, et la copie du dépôt à ce moment-là, sont à vérifier à la main (ci-dessus) ; ensuite, chaque `deploy.sh` qui tourne est celui d'un commit vérifié, tant que personne ne fait `git pull` ni ne modifie la copie à la main.
- Qui est root sur le serveur peut tout changer (fichiers de `/etc/shhdrop`, copie du dépôt) : les verrous protègent contre GitHub, pas contre le serveur.
- Les verrous portent sur le commit du manifeste ; l'image est liée à ce manifeste par `image.json` et construite par `release.yml` depuis ce même commit (deux builds, même empreinte, §3.2) : ses binaires (serveur, `shhcheck`, Caddy) sont donc couverts aussi.
- git identifie les objets par SHA-1 (avec détection des collisions connues) : une signature couvre l'empreinte SHA-1 de l'arbre et des parents.

### 3.6 Installer la 1.0.4 sur un serveur déjà en service (alertes, urgence, pièges)

La 1.0.4 ajoute `urgence.sh`, `pieges.sh`, l'enregistrement des commandes (`auditd`, en mémoire) et un contrôle d'intégrité avant chaque installation (§4). Sur un serveur existant, **dans cet ordre, dans ta propre fenêtre SSH** (aucun secret n'est affiché ni collé nulle part) :

1. **`deploy.sh` de la 1.0.4, d'abord, avant tout redémarrage et avant `urgence.sh pieges poser`** : `sudo deploy/deploy.sh sha256:<empreinte> 1.0.4 <commit>` (procédure exacte du §3.2 : empreinte, Release, commit confirmé). Il avance la copie du dépôt (verrous, §3.5), puis son script (celui de la 1.0.4) contrôle l'intégrité (les fichiers suivis de la copie, avancés par les verrous, sont acceptés), pose la surveillance (`installer-surveillance.sh` : règles d'`auditd`, journal en mémoire agrandi tout de suite, minuteurs, `auditd.conf`) et refait la base à la fin avec ces seuls changements. Pourquoi avant tout redémarrage : `/etc/audit/audit.rules` et sa copie, régénérés à chaque démarrage, étaient dans l'ancienne base ; un redémarrage qui chargerait de nouvelles règles avant cette installation donnerait une fausse différence (compromission présumée). Pourquoi avant `pieges poser` : le premier passage d'`installer-surveillance.sh` change `auditd.conf` et l'unité de montage du journal ; fait par `pieges poser`, ces deux fichiers sortiraient en différence de sa nouvelle base, qui refuserait. Si `deploy.sh` s'arrête sur « ARRÊT : des fichiers ont changé », ne passe pas outre : `sudo /opt/shhdrop/deploy/urgence.sh integrite` trie.
2. **`sudo /opt/shhdrop/deploy/urgence.sh phrase`** : la phrase de reconnaissance (saisie masquée, deux fois), puis « oui » pour refaire la base avec cette seule différence (§4, « Phrase de reconnaissance »). Elle remet aussi `deploy/.env` en 0600 s'il était lisible par d'autres comptes (cette différence est comprise dans la base refaite).
3. **`sudo /opt/shhdrop/deploy/urgence.sh pieges poser`** (« oui ») : 3 à 5 pièges (§4, « Pièges »). Il contrôle l'intégrité d'abord : après les étapes 1 et 2, rien ne doit s'afficher en différence.
4. **`sudo /opt/shhdrop/deploy/alerte.sh --essai`** : un e-mail d'essai, avec ta phrase en haut, à droite de la gravité ; vérifie qu'il arrive (et regarde les indésirables).
5. **Puis seulement, le redémarrage** (annonce et procédure du §5) : il charge les nouvelles règles d'audit, et `deverrouiller.sh` les verrouille (étape « 2 bis »). Jusque-là, elles sont écrites mais pas chargées, ce que `deploy.sh` et le bilan du lundi disent (« nouvelles règles d'audit au prochain redémarrage ») : ce n'est pas un échec. L'e-mail « URGENT : le serveur a redémarré » qui suit est attendu : c'est toi.

## Commandes du quotidien

Sur le serveur, dans `/opt/shhdrop`. **Règle** : un secret ne s'affiche que dans **ta propre fenêtre SSH** (PowerShell, `ssh <compte>@…`), jamais dans une session partagée, et ne se colle dans aucune conversation. Les commandes qui affichent ou demandent un secret refusent de tourner sans terminal (session sans terminal, tuyau, fichier).

| Commande | Ce qu'elle fait | Secret affiché ? |
|---|---|---|
| `sudo deploy/etat.sh` | résumé : version, préproduction ou production, maintenance programmée, conteneurs, certificat HTTPS et son échéance, disque, volume chiffré, secrets présents ou absents, paiement et appels, tableau de bord, mises à jour du système | non (utilisable sans terminal) |
| `sudo deploy/maintenance.sh annoncer "AAAA-MM-JJ HH:MM" <min>` | annonce une maintenance (heure de Paris, durée en minutes) : bandeau sur le site, puis nouvelles créations refusées 10 min avant (§5) ; `annuler`, `etat` | non (utilisable sans terminal) |
| `sudo deploy/secret.sh --liste` | noms des secrets attendus : présent, absent ou mal réglé | non |
| `sudo deploy/secret.sh alerte_smtp_mdp` | saisie masquée, deux fois, d'un secret que toi seul possèdes ; forme vérifiée ; écrit avec ses droits exacts | non : tapé, jamais affiché |
| `sudo deploy/secret.sh --remplacer <nom>` | remplace un secret existant | non |
| `sudo deploy/lien-acces.sh` | lien de la préproduction `https://shhgone.com/acces/<jeton>` (§15.2), puis efface l'écran | **oui** : ta fenêtre seulement |
| `sudo deploy/admin-jeton.sh` | jeton du tableau de bord (§4) : généré par ton gestionnaire de mots de passe et collé deux fois en saisie masquée, empreinte et `SHH_ADMIN_LISTEN` mis dans `deploy/.env`, puis bloc `~/.ssh/config` du tunnel et réinstallation proposée | non : collé deux fois, sans écho |
| `sudo deploy/preparer-machine.sh` | pose les réglages système du §1 que `deploy.sh` exige (journaux, sysctl, sshd, Docker, registres, mémoire d'échange, NTP) : liste ce qui manque, demande « o/N », ne touche pas à ce qui est en place ; relancer ne change rien | non (aucun secret) |
| `sudo deploy/deverrouiller.sh` | après un redémarrage : ouvre le volume chiffré (cryptsetup demande la phrase, saisie masquée), le monte avec les bonnes options, verrouille l'enregistrement des commandes, remet la version en service (sauf site coupé volontairement, compromission notée, piège ouvert ou alerte `audit-muet` en cours : alors `urgence.sh remettre`, quand tu le décides), affiche `etat.sh` (§5). **Refuse avant d'ouvrir le volume** (code 2) si une compromission présumée est notée ou un piège ouvert : il renvoie à `urgence.sh integrite` (§4, « Verrou de compromission ») ; `--force` passe outre, sur une machine neuve seulement. Une alerte `audit-muet` encore en cours (`auditd` toujours arrêté) est seulement signalée : Ctrl-C pour ne pas ouvrir. Si `deploy.sh`, qu'il relance, s'arrête (différences d'intégrité, contrôle impossible), il s'arrête avec le même code et n'affiche pas `etat.sh` | non : la phrase est tapée, jamais affichée ni écrite |
| `sudo /opt/shhdrop/deploy/alerte.sh --essai` | envoie tout de suite un e-mail d'essai à `SHH_ALERTE_A` et dit si l'envoi a réussi (après la pose du mot de passe SMTP, ou quand le bilan, `etat.sh` ou `deploy.sh` signalent un envoi raté) | non (aucun secret affiché) |
| `sudo /opt/shhdrop/deploy/urgence.sh <cas>` | la commande qu'une alerte te demande de coller : diagnostic, résumé, action seulement après « oui » ; `sudo /opt/shhdrop/deploy/urgence.sh --cas` donne la liste des cas (§4, « Commande d'urgence ») | non ; `urgence.sh phrase` : saisie masquée, deux fois |

**Secrets de `secret.sh`** (que seul le propriétaire possède) :

| Nom | Quoi | Où, droits |
|---|---|---|
| `alerte_smtp_mdp` | mot de passe SMTP des alertes (§4, « Surveillance ») ; ni accent, ni `"`, ni `\` | `/etc/shhdrop`, root, 0600 |
| `alerte_github_jeton` | jeton GitHub « fine-grained » en lecture seule du bilan du lundi (`github_pat_…`, §4, « Jeton GitHub en lecture seule ») | `/etc/shhdrop`, root, 0600 |

Les secrets du serveur ne s'écrivent que volume chiffré ouvert (jamais sur le disque du dessous). Un secret existant n'est jamais remplacé sans `--remplacer`. La valeur n'apparaît ni à l'écran, ni dans l'historique du shell (ce n'est pas un argument), ni dans la liste des processus. Pris en compte : à la prochaine installation (la commande exacte est donnée), au prochain passage de l'alerte pour `alerte_smtp_mdp`.

**Tirés par la machine elle-même**, à chaque `deploy.sh` ou `preprod.sh`, s'ils manquent (une ligne « créé » ou « présent », jamais la valeur, jamais d'écrasement) : jeton de la préproduction (§15), clé du serveur du compte (§12.2 ; **en faire ensuite une copie hors ligne**), secret du relais des appels (§14).

## 4. Commandes d'administration (§15.3)

Elles s'exécutent dans le conteneur en marche, depuis la copie du dépôt, toujours avec `sudo` (`deploy.sh` lit `deploy/.env` et parle à Docker). Codes de sortie : 0 réussite, 1 échec, 2 erreur d'usage (avec une ligne « aide : shhdrop admin help »). Seul bloc de référence : les autres sections y renvoient (décision du propriétaire du 6 décembre, campagne d'essais, n° 37).

```sh
cd /opt/shhdrop
sudo deploy/deploy.sh admin help        # toutes les commandes, en une page
sudo deploy/deploy.sh admin etat        # gel, maintenance, ventes, alerte des signalements, salons signalés
sudo deploy/deploy.sh admin signales    # salons signalés : catégories, places, échéance, créateur (âge du compte)
sudo deploy/deploy.sh admin destroy -   # détruit un partage ou un salon : coller le lien, Entrée
sudo deploy/deploy.sh admin bannir -    # bannit pour toujours le créateur d'un salon : coller le lien d'invitation, Entrée
                                        #   option : --motif N (1 à 10, catégorie du motif)
sudo deploy/deploy.sh admin bannis liste          # bannissements en cours
sudo deploy/deploy.sh admin bannis lever B-…      # lève un bannissement (erreur)
sudo deploy/deploy.sh admin paiement revoquer <commande>   # révoque le pass d'une commande (32 caractères hexadécimaux, lus chez OxaPay)
sudo deploy/deploy.sh admin paiement revoquer-pass <empreinte>   # révoque un pass par son empreinte (64 caractères, liste « paiement offerts »)
sudo deploy/deploy.sh admin paiement offerts            # accès offerts : empreinte, état, dates, nom donné
sudo deploy/deploy.sh admin paiement ventes suspendre   # ou retablir, ou etat : gardé après un redémarrage
sudo deploy/deploy.sh admin freeze      # suspend les nouveaux envois et salons
sudo deploy/deploy.sh admin unfreeze    # les rétablit
sudo deploy/deploy.sh admin wipe --yes  # URGENCE : gèle, puis efface tous les partages ET tous les salons (pas la messagerie ni les comptes)
```

Réponses attendues (le dossier entre parenthèses est celui des données, dans le conteneur : `/data`) :

| Commande | Réussite | Autres réponses |
|---|---|---|
| `destroy -` | `1 partage détruit (/data)` ; `1 salon détruit (/data)` | `introuvable (/data ; 0 partage détruit)` ; `introuvable : déjà supprimé par Shhgone le JJ/MM/AAAA (marque gardée 30 jours) (…)` ; lien mal formé : code 2 |
| `bannir -` | `compte banni définitivement B-… (motif N) ; 1 salon fermé ; compte effacé (/data)` | `introuvable : aucun salon pour ce lien (…)` ; `aucun compte à bannir : salon créé sans compte ; « shhdrop admin destroy - » le détruit (…)` |
| `freeze` | `créations suspendues (/data ; 12 partages en place)` | |
| `unfreeze` | `créations rétablies (/data)` | |
| `wipe --yes` | `créations suspendues (…)`, `N partages effacés, fichiers compris (/data)`, `N salons effacés, pièces et conversations comprises (/data)`, `messagerie et comptes : non touchés (…)`, puis la coupure des lectures en cours | |
| `etat`, `signales` | quelques lignes lisibles, sans aucun identifiant | `serveur injoignable` : il est arrêté ou démarre (`sudo deploy/deploy.sh status`) |

**Le lien** ne se donne **jamais** en argument (il irait dans l'historique du shell et dans la liste des processus). Tapé dans un terminal, `destroy -` et `bannir -` le **demandent** : « Collez le lien, puis Entrée (rien ne s'affiche) » ; la saisie est masquée et la première ligne suffit (plus de Ctrl-D). Par un tuyau (`… | sudo deploy/deploy.sh admin destroy -`), il est lu tel quel. Colle seulement le lien, jusqu'à la fin de la clé, sans le mot de passe. Comme « Détruire » du tableau de bord, `destroy` pose la pierre tombale de modération (D42-77, D42-95) : pendant 30 jours, ce lien affiche « supprimé par Shhgone ».

**Salons signalés sans tableau de bord** : chaque signalement d'un salon envoie un e-mail (alerte `salon-signale`, URGENT pour terrorisme ou abus sexuels sur mineurs ; décision du propriétaire du 6 décembre, n° 1) ; `admin signales` en donne le détail. La ligne de commande ne voit aucune référence de salon : pour agir, il faut le lien d'invitation, que la personne qui signale est invitée à écrire à `contact@shhgone.com` ; sinon, le tableau de bord (Modération) agit sans le lien.

### Surveillance

- **Sonde externe** (`.github/workflows/sonde.yml`) : toutes les 15 min, GitHub vérifie que l'accueil répond en HTTPS et que le certificat a encore au moins 36 h (certificat de 6 jours ; 14 jours pour un certificat de 90) (Caddy n'écrit aucun journal : un renouvellement raté ne se verrait pas autrement). Un échec : e-mail de GitHub. **Laissée éteinte** (décision du propriétaire, 8 décembre 2026) ; pour l'allumer : variable du dépôt `SHH_SONDE_HOTE` (ex. `shhgone.com`). **Limite acceptée** : machine éteinte ou coupée du réseau, aucun e-mail « site hors ligne » ne part (c'est elle qui l'envoie) ; seule l'absence du bilan du lundi le révèle.
- **Code servi** (`.github/workflows/verifier-site.yml` ; spec §28.7) : toutes les heures, GitHub prend les trois dernières Releases `web-v<x.y.z>`, vérifie la signature de chaque manifeste (cosign épinglé, identité exacte de §3.2), puis lance `web/scripts/verify-site.mjs` contre `https://<hôte>` (variable du dépôt `SHH_SITE_HOTE`, sinon `shhgone.com`) : chaque fichier, ses variantes compressées et le repli monopage doivent être ceux de l'une d'elles (la plus récente, ou l'une des deux d'avant, pour le temps d'une mise en ligne ou d'un retour arrière). Un écart, une signature refusée ou une erreur réseau : échec, donc e-mail de GitHub (jamais « vert » sur une erreur). Toujours active, même sonde éteinte (décision du propriétaire, 8 décembre 2026) ; sans Release, échec. Limites : il ne voit que ce que le serveur lui sert (un serveur compromis peut piéger une seule victime, selon son adresse ou son navigateur) ; un retour à une des deux versions d'avant passe sans alerte (le journal dit laquelle est servie) ; les en-têtes ne sont pas contrôlés. Plus de tolérance de la préproduction depuis l'ouverture au public (le site doit être exactement une Release signée).
- **Alerte de la machine** (`deploy/alerte.sh`, minuteur `systemd/shhdrop-alerte.timer`, toutes les 15 min ; banc d'essai `deploy/test-alerte.sh`, en CI) : e-mail à `SHH_ALERTE_A` (dans `deploy/.env`, par exemple `contact@shhgone.com`) pour prévenir **avant** que le problème n'arrive. **Peu d'e-mails, seulement l'important** (décision du propriétaire, 8 décembre 2026) : une urgence part quand elle commence, puis au plus une fois par jour tant qu'elle dure (une panne qui va et vient compte pour la même : elle est finie après deux heures sans elle ; sauf un salon signalé pour un contenu grave, à traiter dans l'heure, et chaque nouveau redémarrage) ; quand le site revient en ligne ou que le volume est rouvert, un seul e-mail « de nouveau en ligne » ; ce qui se prévoit (« À prévoir ») n'envoie **aucun** e-mail : il est dans le bilan du lundi. Site arrêté (serveur muet ou volume verrouillé) : l'objet dit « site hors ligne » et le texte la commande à lancer. **Après un redémarrage, un seul URGENT** « le serveur a redémarré » : il dit si le volume est ouvert ou fermé et donne la commande `urgence.sh redemarre` ; volume fermé, l'alerte « volume verrouillé » est comptée comme déjà envoyée par cet e-mail (rappel au plus une fois par jour tant qu'il reste fermé), « site hors ligne » ne part pas dans les 30 min qui suivent le démarrage ou l'ouverture du volume, et un seul « Rétabli » part quand le volume est rouvert (ou, plus tard, quand le site revient après une urgence « site hors ligne »). **Ordre des contrôles** : ceux de sécurité (intégrité, pièges, enregistrement des commandes, SSH) passent avant les contrôles réseau, et chaque commande qui peut attendre (réseau, certificat, DNS, Docker, santé) a une limite de temps : une commande bloquée ne fait plus tuer le passage avant les contrôles de sécurité. **Disque système plein** (ou état impossible à écrire) : les contrôles suivants continuent, et un seul URGENT « disque » part par jour (état gardé en mémoire, `/run`, si le disque ne l'accepte plus). **Chaque e-mail de problème** suit le même modèle (conception `docs/conception/specs/2026-12-08-alertes-urgence-design.md` §5, §6) : objet clair (« Shhgone URGENT : le serveur a redémarré »), encadré « Raison » (une phrase), explication, puis encadré « À faire » avec une seule commande à copier, toujours de la forme `sudo /opt/shhdrop/deploy/urgence.sh <cas>` (chemin réel de la copie du dépôt sur la machine, calculé par `alerte.sh`) ; elle est expliquée plus bas, « Commande d'urgence ».
  - **URGENT** : machine redémarrée (accès possible : vérifier avant de déverrouiller) ; volume chiffré verrouillé ; certificat inconnu dans les journaux publics ; serveur muet ; 5 signalements dans l'heure ; conteneur malade ; disque (données ou système) ou inodes à 90 % ; mémoire disponible sous 10 % ; piège ouvert (e-mail envoyé tout de suite par le service des pièges, puis rappel une fois par jour) ; surveillance des pièges arrêtée ou liste des pièges effacée (`pieges-muets`) ; enregistrement des commandes arrêté, non verrouillé, verrouillé sans la surveillance des secrets du volume, fichier de règles effacé, ou journal d'audit déjà tourné qui ne couvre plus que moins de 6 h, vidé de force ? (`audit-muet`) ; connexion SSH non signalée à temps (e-mail raté, renvoyé par l'alerte) ; état du contrôle d'intégrité effacé ; certificat TLS à moins de 36 h (certificat de 6 jours ; 7 jours pour un certificat de 90) ; domaine ou location du serveur à moins de 7 jours de l'échéance ; nom de domaine qui ne pointe plus vers la machine ou ne se résout plus (détournement, expiration) ; Caddy qui ne répond plus en HTTPS ; règles nftables du relais d'appel absentes ; aucune sauvegarde réussie depuis 26 h ; disque qui annonce une panne (`smartctl`, paquet `smartmontools`).
  - **À prévoir** (bilan du lundi seulement, sans e-mail) : disque à 75 %, ou plein (90 %, le seuil de l'URGENT) dans moins de 14 jours au rythme du jour ; certificat de 90 jours à moins de 21 jours (le renouvellement échoue) ; domaine ou location à moins de 45 jours ; échéance du domaine illisible ; mises à jour de sécurité du système en attente ; redémarrage demandé ; horloge non synchronisée ; unité systemd en échec ; charge trop haute.
  - **Plus de rappel mensuel** « essaie une restauration » (retiré le 8 décembre 2026, décision du propriétaire : l'essai reste à faire, §12.5). **Répétition d'un URGENT non traité : une fois par jour**, jamais toutes les heures (même décision) ; seules exceptions, des évènements nouveaux : chaque nouveau redémarrage, chaque connexion SSH non signalée, chaque nouvelle ouverture d'un piège (un e-mail par 10 min au plus), et chaque nouveau salon signalé. Un salon signalé n'est jamais rappelé (décision du propriétaire du 14 décembre, même pour un contenu grave, terrorisme ou abus sexuels sur mineurs, qui part aussitôt en URGENT) : un e-mail quand un salon de plus est signalé, un « clos » quand il n'y en a plus. **Bilan du lundi**, un seul e-mail résumé, même sans problème (plus bas, « Bilan du lundi ») : **pas d'e-mail le lundi = alerte** (machine, minuteur ou fournisseur d'envoi).
  - **Intégrité** (URGENT) : différences constatées par le contrôle de la nuit (rappel quotidien, le premier un jour après chaque e-mail « URGENT intégrité » du contrôle, jamais en double ; la liste est dans cet e-mail) ; contrôle muet depuis 36 h (plus bas, « Intégrité du serveur »). Un contrôle lancé par `deploy.sh`, `urgence.sh` ou `pieges poser` (liste affichée à l'écran, aucun e-mail, `courriel=non` dans l'état) ne donne ni URGENT ni rappel : pas de fausse alerte pendant une installation ; le contrôle de la nuit envoie le sien. Revenu propre : le rappel s'arrête.
  - **Présentation des e-mails** (`deploy/courriel.sh`, modèle unique pour tous les e-mails : alertes, rétablissements, bilan du lundi, intégrité, pièges, connexion SSH, traces d'incident, actions du tableau de bord ; décision du propriétaire du 8 décembre 2026 ; banc d'essai `deploy/test-courriel.sh`) : chaque e-mail a deux versions du même contenu (MIME `multipart/alternative`, texte simple et HTML), en **cinq rectangles empilés**, toujours dans cet ordre : (1) la gravité, en couleur, avec à sa droite la phrase de reconnaissance si elle est posée, sans titre : l'objet le donne déjà (URGENT rouge `#c4161c`, Signalement orange `#d9480f`, À prévoir ambre `#e8a400`, Rappel bleu `#1c64d6`, Rétabli et bilan sans problème vert `#1f8a4c`, Information ardoise `#4a5866` ; le bilan du lundi est vert, ambre s'il y a seulement des points à voir, rouge s'il y a des points à traiter) ; (2) l'état du serveur, lu au moment de l'envoi (site en ligne ou hors ligne, appels, volume chiffré, disque ; le même résumé ouvre `etat.sh`), sauf pour une connexion SSH ; (3) un résumé court, sauf pour une connexion SSH (la raison, puis l'explication ; pour le bilan, les points à traiter, ❌ puis ⚠️) ; (4) « Ce que tu dois faire », **seulement s'il y a une action**, avec la ou les commandes (police à chasse fixe, sans lien ; dans le bilan, une commande par cas, sans doublon) ; (5) les détails (tableau « nom : valeur », listes, sections du bilan avec leurs points triés : à traiter, à voir, bons). Une information n'est dite qu'à un seul endroit (demande du propriétaire du 11 décembre 2026) : le titre et l'heure d'une connexion SSH ne sont que dans l'objet ou dans les détails ; la phrase de reconnaissance est **en haut**, dans le rectangle de la gravité (même demande ; avant : tout en bas). Dans le bilan, chaque information n'apparaît qu'une fois (D42-72) : les points à traiter sont dans le résumé, leur section dit « N à traiter, voir en haut » ; les bancs échouent si une même ligne apparaît deux fois dans un e-mail généré. Tableaux et styles en ligne, aucune image, aucun script, aucun lien, aucune police externe ; mode sombre et largeur de téléphone pris en charge. Tout texte inséré (chemins de fichiers, titres venus de GitHub, état du serveur…) est échappé : un nom de fichier piégé ne peut pas injecter de HTML. L'objet non ASCII est encodé (RFC 2047) ; la frontière MIME est tirée au hasard. Un lecteur en texte seul affiche la version texte, mêmes blocs dans le même ordre.
  - **Réglages des alertes acceptés dans `deploy/.env`** (liste blanche, `lire-env.sh`) : `SHH_ALERTE_A`, `SHH_ALERTE_FROM`, `SHH_ALERTE_SMTP_HOST`, `SHH_ALERTE_SMTP_USER`, `SHH_ALERTE_DKIM_SELECTEURS`, `SHH_ALERTE_GITHUB_DEPOT`, `SHH_ALERTE_PHRASE`. Toute autre `SHH_ALERTE_…`, et toutes les variables des bancs d'essai (`SHH_INTEGRITE_…`, `SHH_URGENCE_…`, `SHH_PIEGES_…`, `SHH_SURV_…` et les autres), sont **refusées** : elles remplacent une commande ou un fichier lu par les scripts lancés en root, et une ligne glissée dans `.env` ferait taire une surveillance. Un essai le vérifie pour chaque variable lue par les scripts. Si `deploy.sh` (ou l'alerte) refuse ton `.env` après une mise à jour, le message nomme la ligne et la variable, jamais sa valeur : retire cette ligne ; le contrôle d'intégrité signalera alors `deploy/.env` : suis la procédure d'une modification faite à la main (plus bas, « Intégrité du serveur »).
  - Réglages : `SHH_SERVEUR_ECHEANCE` (fin de la location, à remettre à jour après chaque renouvellement), `SHH_DOMAINE_ECHEANCE` seulement si RDAP ne répond pas. L'échéance du domaine se lit par RDAP (`rdap.org`, qui renvoie au registre : seul le nom du domaine, public, est envoyé).
  - Envoi depuis la machine (pas depuis le conteneur, qui n'a pas de sortie) par un fournisseur SMTP : `SHH_ALERTE_SMTP_HOST` (TLS implicite sur 465), avec un **identifiant réservé aux alertes** (par exemple `alertes@shhgone.com`, envoi seulement) dans `SHH_ALERTE_SMTP_USER`, et `SHH_ALERTE_FROM`. Le mot de passe va dans `/etc/shhdrop/alerte_smtp_mdp` (fichier root 0600 : `sudo deploy/secret.sh alerte_smtp_mdp`, saisie masquée), hors du volume chiffré pour que l'alerte parte même volume verrouillé après un redémarrage. **Un envoi raté est retenté au passage suivant** : l'alerte n'est notée comme envoyée qu'après un envoi réussi, l'e-mail de connexion SSH compris. Chaque échec d'envoi est aussi noté dans le dossier d'état de l'alerte (`/var/lib/shhdrop-alerte/envoi-echec`, effacé au premier envoi réussi) : le bilan du lundi (ligne ❌), `sudo deploy/etat.sh` (en rouge dans un terminal) et le bilan de fin de `deploy.sh` (« ALERTES : UN ENVOI A ÉCHOUÉ ») le disent, avec la commande d'essai `sudo /opt/shhdrop/deploy/alerte.sh --essai` (un e-mail d'essai, envoyé tout de suite ; code 0 envoyé, 1 raté, 2 `SHH_ALERTE_A` absente). Lance-la aussi après avoir posé ou changé le mot de passe SMTP. Si `SHH_ALERTE_A` ou le mot de passe SMTP manque, la fin de `deploy.sh` dit « ALERTES : NON RÉGLÉES » : aucun e-mail ne partira. Les anciens noms `SHH_SMTP_HOST` et `SHH_MAIL_FROM`, qui servaient aussi au compte par e-mail, sont refusés : les renommer. Ce mot de passe est sur le disque système, en clair : quelqu'un qui lirait ce disque pourrait envoyer des e-mails avec, rien d'autre, d'où un identifiant à part, que l'on change s'il fuit. Aucune donnée d'utilisateur ni adresse IP dans les e-mails ni dans l'état (`/var/lib/shhdrop-alerte` : des dates et un pourcentage par jour). Santé lisible à la main : `deploy/deploy.sh health`.
- Les **demandes des autorités** (Pharos, injonctions) arrivent à `contact@shhgone.com` : notification activée sur le téléphone. Chaque demande traitée va au registre des retraits (`docs/juridique/registre-retraits-modele.md`, tenu hors du serveur).

### Bilan du lundi (un seul e-mail)

Chaque lundi matin (heure UTC, au premier passage de l'alerte après minuit), le serveur envoie **un seul e-mail**, « Shhgone Bilan du lundi : Tout est OK » ou « … : N à traiter, M à voir ». **Les problèmes d'abord** : juste sous le bandeau, un bloc « À traiter en premier » liste chaque point ❌ puis ⚠️, chacun avec sa commande `sudo /opt/shhdrop/deploy/urgence.sh <cas>` ; un point monté là n'est pas répété dans sa section, qui dit seulement « N à traiter, voir en haut » (chaque information une seule fois, D42-72). Puis quatre sections, une ligne par point avec un verdict (✅ bon, ⚠️ à voir, ❌ à traiter) ; une section sans problème affiche « Tout est OK » :

1. **Intégrité du serveur** : empreinte (rien de changé depuis la base), fichiers des paquets Debian conformes, image en cours = image signée vérifiée par `deploy.sh`, enregistrement des commandes (`auditd` actif et verrouillé, ou « nouvelles règles au prochain redémarrage »), et l'empreinte de la base (à comparer, plus bas). **État des défenses** : pièges (combien, surveillance active ou non), phrase de reconnaissance posée ou non, règles d'audit verrouillées, base d'intégrité présente et date du dernier contrôle propre ; une ligne avertit aussi si `deploy/.env` est lisible par d'autres comptes alors qu'il contient la phrase (la ligne renvoie à `urgence.sh phrase`, qui le remet en 0600 et refait la base avec cette seule différence ; `deploy.sh` le fait aussi ; un `chmod` direct serait une différence à trier la nuit). « Tout est OK » seulement si ces défenses sont en place ; une défense absente (liste des pièges, fichier des règles d'audit ou état du contrôle d'intégrité effacés) est un point à traiter, jamais un silence. S'il en reste, une ligne **TRACES** par dossier de traces d'incident encore sur le serveur (date, âge ; ❌ au-delà de 6 mois) : copie-les hors du serveur, puis `sudo /opt/shhdrop/deploy/urgence.sh traces effacer`.
2. **Mises à jour à faire** : système (mises à jour en attente, dont de sécurité ; redémarrage nécessaire ?), retard sur GitHub, et côté GitHub le résultat du dernier passage de `securite.yml` job par job (failles Go, npm, Rust, Caddy, outils épinglés en retard, gosec, Semgrep, contrôle externe du site) et les propositions Dependabot ouvertes (dont une nouvelle version de Caddy, deploy/caddy).
3. **Santé**, avec les dates et états réels : certificat HTTPS (émetteur, date de fin, renouvellement automatique), nom de domaine (échéance, verrou de transfert lu par RDAP), hébergement (`SHH_SERVEUR_ECHEANCE`), DNSSEC, CAA, SPF, DKIM, DMARC (`dig`), site joignable et temps de réponse, version servie (image vérifiée, et contrôle horaire de GitHub `verifier-site.yml` : avec le jeton en lecture seule, le bilan lit les 3 derniers passages terminés : ✅ seulement si le dernier a réussi et date de moins de 3 h ; un échec seul ou un contrôle arrêté depuis plus de 3 h : ⚠️ ; 3 échecs de suite : ❌ ; sans jeton ni `jq`, « non vérifiable », jamais ✅ ; site coupé volontairement : non contrôlé), disque, mémoire, dernière sauvegarde réussie, maintenance programmée (annoncée, faite, ou ⚠️ dépassée sans redémarrage), dernier redémarrage, mises à jour en attente ; site coupé volontairement (`urgence.sh couper`) : « Mise à l'abri : site coupé volontairement depuis <date> » (certificat et réponse du site alors non contrôlés).
4. **Connexions SSH de la semaine** : nombre, heure, compte, clé (jamais d'adresse IP) ; vérifier que ce sont bien les tiennes.

Les alertes urgentes restent immédiates (toutes les 15 min, et l'alerte SSH à chaque connexion) ; le bilan ne les remplace pas. Rien n'y dépend d'un second serveur.

**Pas d'e-mail le lundi = alerte** : la machine, son minuteur ou son envoi ne marche plus, ou quelqu'un l'a coupé. Regarder le dernier passage de `verifier-site.yml` sur GitHub (le site répond-il ? `sonde.yml` est éteinte), puis se connecter et lancer `sudo deploy/etat.sh` ; en cas de doute : `sudo /opt/shhdrop/deploy/urgence.sh integrite` (« Que faire si une alerte d'intégrité arrive »).

DKIM : le bilan essaie les sélecteurs courants (`default`, `google`, `selector1`, `selector2`, `k1`, `mail`, `dkim`, `protonmail`, `s1`, `s2`) ; si celui de ton fournisseur d'e-mail est autre (OVH : `ovhmo<numéro>-selector1`, affiché quand on active DKIM dans l'espace client), le noter avec `sudo /opt/shhdrop/deploy/urgence.sh reglages`.

#### Jeton GitHub en lecture seule (partie GitHub du bilan)

Sans lui, la section dit « GitHub : non configuré » et rien n'échoue. Le jeton ne peut **que lire** ce dépôt (résultats des workflows, liste des propositions) : il ne peut ni pousser, ni fusionner, ni lire un autre dépôt. Il est rangé sur le serveur dans `/etc/shhdrop/alerte_github_jeton` (root 0600), jamais affiché.

1. Sur github.com, connecté au compte **Skoow** : photo de profil en haut à droite → **Settings** → tout en bas de la colonne de gauche, **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → bouton **Generate new token**.
2. **Token name** : `shhgone-bilan-lundi`. **Description** : « Bilan du lundi du serveur, lecture seule ». **Resource owner** : `Skoow`. **Expiration** : **Custom**, un an au plus (noter la date : à refaire avant, le bilan dira « jeton expiré » sinon).
3. **Repository access** : **Only select repositories** → choisir **Skoow/shhgone** (et lui seul).
4. **Permissions** → **Repository permissions** : **Actions** : **Read-only** ; **Pull requests** : **Read-only** ; **Metadata** : **Read-only** (ajouté d'office). Tout le reste sur **No access**. Rien dans **Account permissions**.
5. **Generate token**, puis **Copy** (le jeton commence par `github_pat_`). Ne le coller dans aucun message ni conversation.
6. Dans **ta propre fenêtre SSH** sur le serveur : `sudo deploy/secret.sh alerte_github_jeton`, coller le jeton (saisie masquée), Entrée, recommencer pour confirmer. Un jeton classique (`ghp_…`, qui ouvre tous les dépôts du compte) est refusé.
7. Remplacer un jeton expiré ou perdu : en créer un autre (étapes 1 à 5), puis `sudo deploy/secret.sh --remplacer alerte_github_jeton` ; supprimer l'ancien sur la page **Fine-grained tokens** (**Delete**).

### Intégrité du serveur

Décision du propriétaire du 28 novembre. **Tout s'installe et se met à jour par `deploy.sh` ou `preprod.sh`** (`installer-surveillance.sh`, à chaque installation) : rien à taper, aucun secret. Ce qui est posé :

- **AIDE** (paquet Debian, sans ses recommandations ; le contrôle quotidien propre au paquet, s'il est là, est masqué), `jq` et `dig` (bilan du lundi) ;
- les minuteurs `shhdrop-alerte.timer` (15 min), `shhdrop-journal.timer` (purge du journal) et **`shhdrop-integrite.timer`** (chaque nuit, 02:43 UTC), avec le chemin de la copie du dépôt ;
- l'**alerte à chaque connexion SSH** (ci-dessous) ;
- **SFTP et scp coupés** : la ligne `Subsystem sftp` de la configuration de `sshd` est mise en commentaire, après `sshd -t` (sinon elle est remise telle quelle), puis `sshd` est rechargé (les sessions ouvertes restent). La connexion SSH par clé, les commandes à distance et le tunnel du tableau de bord (`ssh -N -L`) marchent toujours ; aucun script ne se sert de SFTP ni de scp (vérifié le 28 novembre). Pour copier un fichier, passer par `ssh … cat`.

**Contrôle de la nuit** (`deploy/integrite.sh verifier`), comparé à l'« empreinte du serveur sain » :

1. **Fichiers des paquets Debian** : `dpkg --verify`, qui compare aux sommes des paquets officiels ; après une mise à jour automatique, le fichier remplacé est de nouveau conforme (pas de fausse alerte). Les fichiers de configuration sont laissés à AIDE. Un écart déjà là à la première base (par exemple des fichiers de documentation absents d'une image minimale) est accepté avec l'empreinte du fichier (`dpkg-empreintes`, dans l'état du contrôle) et dit à l'écran quand la base est refaite : un autre contenu ensuite est une différence.
2. **AIDE**, limité à ce que les paquets ne couvrent pas : dans `/etc`, ce qui commande l'accès et le démarrage (SSH, sudo, systemd, Docker, APT, cron, comptes, PAM, chargeur, `sysctl`, `/etc/shhdrop`, pare-feu…) ; `~/.ssh` (sans `known_hosts`) et fichiers de démarrage du shell de root et des comptes ; crontabs ; `/usr/local` ; `/opt` dont la copie du dépôt (scripts, `compose.yaml`, `Caddyfile`, `deploy/.env`, `.git/config` et `.git/hooks` ; pas les objets de git, que `alerte.sh` change chaque jour et que les verrous vérifient) ; binaires et unités système hors paquets (présence et droits ; leur contenu est celui de `dpkg --verify`) ; volume chiffré monté : ses dossiers (droits) et ses secrets (empreinte et droits, **jamais la valeur dans un rapport**). Exclusions motivées : tout ce qui change normalement (le reste de `/etc`, données, `caddy/`, journal de git, verrou d'installation). Un fichier changé ou ajouté dont le contenu est **exactement** celui d'un paquet officiel (mise à jour automatique), ou retiré par dpkg, est accepté : la base se met à jour seule, sans e-mail ; le bilan du lundi le dit. Un lien symbolique changé n'est accepté que s'il vient d'un paquet installé ou mis à jour depuis la base ; un choix de `/etc/alternatives`, que s'il mène au fichier d'un paquet connu de `update-alternatives`.
3. **Bases de données** : pas leur contenu (il change sans cesse) ; propriétaire et droits (65532, 0600), version du schéma (en-tête du fichier, lu sans ouvrir SQLite : aucun verrou) égale à celle du code installé, et aucun autre programme que le serveur (ou la sauvegarde de la nuit) qui les a ouvertes en écriture.
4. **Conteneurs** : chaque conteneur en marche (serveur, Caddy, relais) tourne sur l'image signée vérifiée par `deploy.sh` (`deploy/.release`), à l'empreinte près ; aucun autre conteneur ; le serveur en marche.
5. **Conformité** : SFTP coupé, alerte SSH en place, journaux sans adresse IP (mêmes contrôles que `deploy.sh`).

La configuration d'`auditd` (`/etc/audit/rules.d/*.rules`, `auditd.conf`) est dans la base ; `/etc/audit/audit.rules` et `audit.rules.prev`, que `augenrules` régénère à chaque démarrage, n'y sont pas (sinon de nouvelles règles chargées par un redémarrage donneraient une fausse différence) ; son journal en mémoire non plus (§4, « Enquête et enregistrement des commandes »). Les pièges (plus bas, « Pièges ») ne sont pas exclus d'AIDE, pour que sa configuration ne les révèle pas : dans toute sortie et tout e-mail, un piège devient « piège n°k », et leur liste « liste des pièges ». Une **capacité** (`setcap`) ajoutée à un programme, même par le script d'installation d'un paquet Debian, est une différence (AIDE regarde les capacités, `dpkg --verify` non) : côté sûr, à vérifier à l'heure dite dans `/var/log/dpkg.log`.

Toute différence → e-mail **« URGENT intégrité »** avec la liste (chemins et contrôles, jamais de contenu, jamais d'adresse IP), puis la commande `sudo /opt/shhdrop/deploy/urgence.sh integrite` (qui trie), chaque nuit tant qu'elle dure, plus un rappel URGENT par jour de `alerte.sh` ; rien de changé → silence (le bilan du lundi le dit). Contrôle muet depuis 36 h → URGENT `integrite-muette`. Les e-mails d'intégrité ne conseillent **jamais** de refaire la base, ni de lancer `deploy.sh` pour qu'il la refasse.

**Base jamais refaite en aveugle** (8 décembre 2026) : tout script qui refait la base après un changement légitime (`deploy.sh`, `preprod.sh`, `secret.sh`, `admin-jeton.sh`, `urgence.sh pieges poser`) lance **d'abord** le contrôle (`integrite.sh verifier --sans-courriel`). S'il trouve des différences, le script **s'arrête avant tout changement**, affiche la liste (chemins des pièges masqués) et la commande `sudo /opt/shhdrop/deploy/urgence.sh integrite` : lance-la, elle trie. Base propre : il fait son travail, puis refait la base, qui n'accepte donc que ses propres changements, et affiche **la liste de ce qu'elle accepte** (plus d'e-mail à chaque fois depuis le 8 décembre 2026, décision du propriétaire : trop d'e-mails ; le bilan du lundi liste chaque base refaite de la semaine, avec sa date et sa raison). Lis cette liste : un chemin que tu n'attendais pas (par exemple `/root/.ssh/authorized_keys` alors que tu n'as touché à aucune clé) est une alerte. Contrôle impossible (un autre contrôle en cours, erreur d'AIDE) : le script s'arrête avant tout changement (« ARRÊT : contrôle d'intégrité impossible »), rien n'est accepté, la base n'est pas refaite : relance dans quelques minutes.

Trois cas où le contrôle d'avant ne s'arrête pas : (1) **première installation** (aucune base jamais posée sur la machine) : rien à contrôler, `deploy.sh` dit « première base » et la pose à la fin ; (2) les **fichiers suivis de la copie du dépôt** changés depuis le commit installé (la copie avancée par les verrous, commits signés vérifiés, §3.5) sont acceptés, leurs droits aussi s'ils changent dans git ou s'ils sont exactement ceux du commit (0644 ou 0755, à root : un fichier écrit autrefois en 0600 puis réécrit par git n'arrête plus l'installation) ; (3) `deploy.sh --apres-tri <fichier> sha256:<empreinte>`, que seul `urgence.sh` lance (tri (a), plus bas), accepte les lignes « quoi : chemin » du fichier et aucune autre. À la fin, la base n'accepte que ces changements et ceux du script ; la liste s'affiche **en entier**, et le bilan de fin de `deploy.sh` en donne le nombre. Si l'installation est finie mais que la base **n'a pas pu être refaite** (« AVERTISSEMENT : base d'intégrité NON refaite »), `deploy.sh` garde la liste acceptée par son contrôle d'avant, plus ce qu'il écrit lui-même (`deploy/.release*`, `deploy/.provenance/`, commit installé, unité du pare-feu du relais), dans `/var/lib/shhdrop-integrite/attendu-installation` (root, 0600), l'affiche et donne la commande exacte `sudo /opt/shhdrop/deploy/integrite.sh refaire --attendu /var/lib/shhdrop-integrite/attendu-installation "<raison>"`, à lancer tout de suite, qui refuse toute autre différence ; s'il refuse lui aussi : `urgence.sh integrite`. Contrôle de la nuit sans AIDE : l'URGENT dit « il n'a jamais été installé sur cette machine (installation incomplète ?) » ou « il a été retiré » ; un dossier d'état effacé ne le fait pas taire non plus (`integrite-muette`, `alerte.sh`).

Après une modification **faite par toi, à la main**, de `deploy/.env` sans réinstaller (les installations s'arrêteraient sur cette différence), jamais en réponse à un e-mail (une différence que tu n'as pas faite passe par `urgence.sh integrite`) : `sudo deploy/integrite.sh verifier --sans-courriel` pour voir la liste ; si elle ne contient **que** ton changement, écris-la dans un fichier (une ligne par différence, telle qu'affichée, sans le « - » du début : par exemple `changé : /opt/shhdrop/deploy/.env`), puis `sudo deploy/integrite.sh refaire --attendu <fichier> "deploy/.env modifié"` : si autre chose a changé entre-temps, il refuse et ne change rien. Relis la liste affichée à la fin. Jamais `integrite.sh refaire` sans `--attendu`, ni sans avoir lu la liste.

**Comment comparer** : chaque bilan du lundi donne l'empreinte en service et la liste des bases refaites de la semaine (date, nouvelle empreinte, raison) ; chaque e-mail URGENT donne l'empreinte en service. Règle : **chaque base refaite du bilan doit correspondre à une installation, une mise à jour ou une commande que tu as lancée**, et l'empreinte en service doit être la dernière de la liste (ou, sans base refaite cette semaine, celle du bilan précédent). **Limite acceptée (8 décembre 2026)** : sans l'e-mail envoyé à chaque base refaite, il n'y a plus de copie hors du serveur de chaque changement ; un intrus devenu root pourrait refaire la base et effacer sa ligne du journal. Ce qui reste hors du serveur : l'e-mail envoyé à chaque connexion SSH (le chemin normal pour devenir root), les e-mails URGENT et l'empreinte de chaque bilan du lundi (une empreinte qui change d'un lundi à l'autre sans base refaite listée est une alerte). `sudo deploy/integrite.sh empreinte` affiche l'empreinte en service.

**Choix écarté** : verrouiller les fichiers de déploiement par `chattr +i` (contournable par root en une commande, et source de blocages pendant les mises à jour).

**Limites** : un attaquant devenu root peut tout réécrire sur la machine, base, scripts, e-mails compris ; ce contrôle voit un attaquant pressé ou maladroit, pas un attaquant qui prend son temps. C'est pourquoi le bilan du lundi (s'il cesse, c'est une alerte), les contrôles de GitHub (`verifier-site.yml`, contrôle externe du lundi et `sonde.yml` s'ils sont allumés par `SHH_SONDE_HOTE`) et la comparaison des empreintes dans la boîte de réception, hors du serveur, comptent autant. `dpkg --verify` compare à des sommes (MD5) gardées sur la machine elle-même ; les bibliothèques (`/usr/lib`) ne sont contrôlées que par lui (un fichier ajouté hors paquet n'y est pas vu).

### Alerte à chaque connexion SSH

À chaque ouverture de session SSH (connexion, commande à distance, tunnel), **un e-mail part aussitôt** : heure, compte, empreinte de la clé utilisée (et le nom de cette clé dans `authorized_keys`), **jamais l'adresse IP** (`PAM_RHOST`, `SSH_CONNECTION` ne sont jamais lus). Ligne `pam_exec` « optional » de `/etc/pam.d/sshd`, posée par `deploy.sh` ; le script rend la main tout de suite et envoie en arrière-plan : un e-mail raté ou lent **ne bloque jamais la connexion**, et un envoi raté est retenté : la connexion (heure, compte, empreinte de la clé, aucune adresse) est notée dans `/var/lib/shhdrop-ssh/non-envoye` (1000 lignes au plus), et `alerte.sh` l'envoie à son passage suivant (15 min au plus) dans un URGENT « connexion SSH non signalée », puis retire la ligne ; l'échec d'envoi est affiché plus haut, « Surveillance ». Il garde aussi la connexion (heure, compte, clé ; aucune adresse) 35 jours dans `/var/lib/shhdrop-ssh/connexions`, pour le bilan du lundi. `user_readenv=1` est retiré de `/etc/pam.d/sshd` (l'environnement d'un compte ne doit pas atteindre un programme lancé en root par PAM). Journal de `sshd` : `LogLevel QUIET`, journald en mémoire une heure au plus, aucun syslog, registres des connexions vers `/dev/null` (§1, vérifiés par `deploy.sh` et chaque nuit) : aucune adresse sur le disque. Une connexion que tu n'as pas faite : section suivante.

### Que faire si une alerte d'intégrité arrive

« URGENT intégrité », « un piège a été ouvert », surveillance des pièges ou enregistrement des commandes arrêtés, connexion SSH que tu n'as pas faite, contrôle muet, empreinte qui ne correspond pas, ou pas de bilan le lundi :

1. **Ne rien toucher sur le serveur, ne pas redémarrer** (un redémarrage efface la mémoire, seule trace de ce qui tourne, et le journal des commandes), **ne lancer aucune installation** (`deploy.sh sha256:…`, `preprod.sh`, `secret.sh`, `pieges poser` : elles s'arrêtent d'elles-mêmes devant une différence, mais n'ont rien à faire sur une machine suspecte). Couper le site reste **toujours** possible : `sudo /opt/shhdrop/deploy/urgence.sh couper`.
2. **Garder tous les e-mails** (alertes, bilans) : ne rien supprimer, les transférer à une deuxième adresse si possible.
3. **Vérifier que l'e-mail est vrai** : ta phrase de reconnaissance en haut, à droite de la gravité, et une commande de la forme `sudo /opt/shhdrop/deploy/urgence.sh <mot>` (règle anti-faux, section suivante). Sinon, ne colle rien.
4. Dans **ta propre fenêtre SSH** (ordinateur ou application SSH du téléphone), une seule commande :

   ```sh
   sudo /opt/shhdrop/deploy/urgence.sh integrite
   ```

   Elle relance le contrôle (sans e-mail de plus), tient compte d'un piège ouvert, trie les différences et te dit quoi faire (détail dans « Commande d'urgence », « Intégrité : trier, puis mettre à l'abri ») : mises à jour Debian seulement → elle propose de les accepter ; aucun fichier changé mais un signal en cours (enregistrement des commandes ou surveillance des pièges arrêtés) → elle prend les traces, lance l'enquête et te demande s'il faut couper le site ; une connexion SSH qui n'est pas de toi passe par `urgence.sh ssh-inconnue`, qui te demande le numéro de la clé inconnue et la traite comme une compromission présumée ; sinon → compromission présumée, elle propose de couper le site, de prendre les traces et de lancer l'enquête, puis affiche les accès à changer.
5. Une différence qui vient de toi, et seulement de toi (`deploy/.env` modifié à la main, clé SSH ajoutée…) : vérifie que la liste ne contient **que** cela, puis refais la base avec cette seule liste, comme plus haut (`integrite.sh refaire --attendu <fichier> "ce que tu as fait"`, « Intégrité du serveur »), et relis la liste affichée à la fin. Au moindre doute, ne refais pas la base.
6. Compromission présumée : **plan d'incident (§6)**, dans l'ordre ; réinstaller une machine neuve (§1, §2) plutôt que réparer celle-ci.

### Commande d'urgence (`urgence.sh`)

Décision du propriétaire du 8 décembre 2026 (conception `docs/conception/specs/2026-12-08-alertes-urgence-design.md`). **Une commande par cas d'alerte**, toujours de la même forme, à coller dans **ta propre fenêtre SSH** (depuis le téléphone : l'application SSH, avec ta clé) :

```sh
sudo /opt/shhdrop/deploy/urgence.sh <cas>
sudo /opt/shhdrop/deploy/urgence.sh --cas        # liste des cas, un par ligne
```

(`/opt/shhdrop` est la copie du dépôt sur ton serveur ; les e-mails donnent le chemin réel, calculé par `alerte.sh`.) Elle se lance en root seulement. Un cas inconnu, ou un argument en trop, est refusé avec la liste des cas : rien n'est lancé.

**Toujours dans cet ordre** : diagnostic en lecture seule, résumé en français (ce qui est vu, la cause probable, ce qui est proposé), puis action **seulement si tu réponds « oui »** (majuscules et espaces autour sans importance : « Oui », « OUI », ou l'espace ajoutée par le clavier du téléphone, comptent ; toute autre réponse, une ligne vide ou la fin de l'entrée : rien n'est fait). **Jamais** : de redémarrage de la machine, d'effacement de traces (sauf `traces effacer`, que tu demandes toi-même), de base d'intégrité refaite sans la liste affichée et sans « oui », de secret affiché.

**Le script se vérifie lui-même, sans se bloquer** : la copie du dépôt doit être exactement le commit installé (`deploy/.release.commit`), sans fichier suivi modifié. Sinon : gros avertissement, **lecture seule** (aucune autre action proposée, aucun autre script du dépôt lancé), code 2. Il a pu être modifié : traite la machine comme compromise et suis le plan d'incident (§6) depuis ton poste. **Exception : une mise à jour refusée** (la copie a été avancée sur un commit signé de GitHub que les verrous n'ont pas laissé installer) : le script le reconnaît et le dit clairement, ce n'est pas une modification locale. **`couper` reste toujours permis**, même copie modifiée, avec un avertissement : c'est une action de sûreté qui n'utilise que Docker et `systemctl`.

**Disque système plein** (ou dossier d'état impossible à écrire) : rien ne s'arrête en silence. La mise à l'abri continue ; si les traces ne tiennent plus sur le disque, elles sont prises en mémoire (`/run/shhdrop-traces-<date>`), le message le dit : copie-les hors du serveur **avant tout redémarrage**, qui les effacerait.

**Rapport de chaque passage** : `/root/urgence/<AAAAMMJJ-HHMMSS>-<cas>.txt` (root, 0600) : ce qui a été vu et fait, adresses IP remplacées par « [IP masquée] », secrets par « [secret retiré] », pièges par « piège n°k ». Il sert de trace pour le registre des violations. Codes de sortie : 0 réglé (`enquete` : enquête menée à son terme), 1 reste à faire (hors du serveur, ou refusé), 2 compromission présumée (ou copie du dépôt modifiée, ou action refusée par le verrou de compromission), 64 usage.

#### Verrou de compromission

Avant d'agir, ces commandes regardent s'il y a une **compromission présumée notée** (fichier `compromission`, voir « Intégrité : trier ») ou un **piège ouvert** : `urgence.sh volume`, `redemarre` et `remettre` (avant toute action), `hors-ligne` (avant de relancer des conteneurs arrêtés), `sauvegarde` (relance), `certificat` (redémarrage de Caddy) et `systeme` (mises à jour), et `deverrouiller.sh` (**avant d'ouvrir le volume**). Si oui : refus clair, code 2, renvoi à `sudo /opt/shhdrop/deploy/urgence.sh integrite`. `disque` ne nettoie rien tant qu'une compromission est notée (les images et conteneurs suspects sont des preuves). Une alerte `audit-muet` encore en cours (`auditd` toujours arrêté) n'est qu'un **avertissement** : « oui » pour continuer ; `deverrouiller.sh` : Ctrl-C pour ne pas ouvrir, sinon le volume s'ouvre et le site reste coupé ; si `auditd` tourne de nouveau, l'alerte est périmée. Il n'existe pas de drapeau « connexion SSH inconnue » : une clé que tu désignes à `urgence.sh ssh-inconnue` est notée comme compromission présumée. Un intrus ne retrouve donc ni le volume ouvert ni le site en ligne parce que tu as suivi l'e-mail du redémarrage. `urgence.sh pieges poser`, qui effacerait l'alerte des pièges, est refusé de même (code 2) tant qu'un piège est noté ouvert. `--force` n'existe que pour `remettre`, `deverrouiller.sh` et `pieges poser`, avec un avertissement explicite : seulement quand tu sais pourquoi (machine neuve, fausse alerte établie). En résumé : **refus dur** (code 2) pour une compromission notée ou un piège ouvert ; **avertissement + « oui »** pour `audit-muet` (un refus dur bloquerait le volume à tort après un redémarrage) ; drapeau `audit-muet` lu même si l'e-mail n'est pas parti (`alerte.sh` écrit `audit-muet-depuis` avant l'envoi), et aussi dans `/run/shhdrop-alerte` quand le disque est plein. `couper` n'est jamais bloqué. **Limite** : rien n'arrête la sauvegarde de la nuit pendant une compromission présumée, et le stockage n'en garde que 30 jours (§12.4) : d'où le « télécharge tout de suite » du §6, point 2.

#### Règle anti-faux

> Une vraie alerte porte ta phrase de reconnaissance (en haut de l'e-mail, à droite de la gravité) et ne te demande que des commandes de la forme `sudo /opt/shhdrop/deploy/urgence.sh <mot>`, sans lien ni pièce jointe. Sinon, c'est un faux : ne colle rien.

Cette règle n'est plus répétée dans les e-mails (retirée le 8 décembre 2026, demande du propriétaire) : elle est ici, à retenir. Seule autre commande donnée par nos e-mails : `sudo /opt/shhdrop/deploy/alerte.sh --essai` (bilan du lundi, quand un envoi a raté : elle envoie un e-mail d'essai et ne change rien). Un e-mail qui te demande `integrite.sh refaire` est un faux. Le code est public : un attaquant peut imiter la forme d'un e-mail, pas ta phrase (sauf s'il lit déjà ta boîte ou le serveur).

#### Phrase de reconnaissance

```sh
sudo /opt/shhdrop/deploy/urgence.sh phrase
```

Elle ouvre chaque vraie alerte (en haut, à droite de la gravité ; dans la version texte, « Phrase : … » sous la gravité). La commande vérifie d'abord l'intégrité (d'autres différences : rien n'est écrit, `urgence.sh integrite` d'abord), demande « oui », puis la phrase **en saisie masquée, deux fois** (6 à 100 caractères, sans apostrophe droite `'` ni caractère de contrôle). Elle l'écrit dans `deploy/.env` (`SHH_ALERTE_PHRASE`, jamais affichée), et le remet en 0600 s'il était lisible par d'autres comptes. **Un `.env` lisible par d'autres comptes avec la phrase dedans n'est jamais refusé** (les scripts ne le liraient plus et toutes les alertes se tairaient) : le bilan du lundi le signale et renvoie à `urgence.sh phrase` ; le prochain `deploy.sh` le remet aussi en 0600 après son contrôle d'intégrité (un `chmod` direct changerait ses droits aux yeux du contrôle de la nuit : une différence à trier). Puis elle propose de refaire la base d'intégrité avec cette seule différence (liste affichée ; refusé si une autre différence est apparue). Sans ce « oui » : le contrôle de la nuit signalera `deploy/.env` ; refais alors la base comme pour une modification faite à la main de `deploy/.env` (plus haut, « Intégrité du serveur »). Jamais dans le dépôt, jamais collée dans une conversation. **Limite** : quelqu'un qui a lu un vrai e-mail (ta boîte, ou le serveur) la connaît ; elle protège des faux e-mails ordinaires, pas d'un attaquant déjà dans ta messagerie. Après une compromission présumée, elle est à tenir pour **connue** (lue dans `deploy/.env`) : nouvelle phrase sur la machine neuve (§6) ; jusque-là, toute alerte qui te demande autre chose que de couper est suspecte.

#### Les cas

| Cas | Alertes qui y mènent | Ce que fait la commande |
|---|---|---|
| `hors-ligne` | site hors ligne, service qui redémarre en boucle | conteneurs, disque, dernière mise en ligne ; volume fermé → cas `volume` ; conteneur sur une autre image que l'image vérifiée → cas `integrite` ; conteneur absent → `sudo /opt/shhdrop/deploy/deploy.sh <version en service>` ; arrêtés sur la bonne image → verrou de compromission (refus, code 2), puis propose de les relancer tels quels (site coupé volontairement : le serveur seul, Caddy reste arrêté, `remettre`), puis vérifie la santé ; en marche sans répondre → `deploy.sh diagnose` |
| `volume`, `redemarre` | volume verrouillé, machine redémarrée | heure du démarrage (vérifie la raison : maintenance de l'hébergeur ?) ; `redemarre` : connexions SSH de la semaine (registre, sans adresse) ; verrou de compromission (refus, code 2) ; contrôle d'intégrité ; propre → propose `deverrouiller.sh` ; différences → cas `integrite`, **sans déverrouiller** ; contrôle impossible → rien n'est conclu, volume fermé |
| `integrite` | intégrité, contrôle muet, piège ouvert, surveillance des pièges arrêtée, enregistrement des commandes arrêté ; aussi à la fin de `ssh-inconnue` et de `hors-ligne` (image inattendue) | tri, puis mise à l'abri (plus bas) |
| `couper`, `remettre` | (ta décision) ; rappel « site coupé » du bilan | coupe-circuit (plus bas) ; `couper` toujours permis, `remettre` soumis au verrou de compromission |
| `disque` | disque presque plein (90 %), « bientôt » (75 %, ou plein dans moins de 14 jours) | place, inodes, grands dossiers, Docker ; propose de retirer les images Docker sans nom inutilisées (celles de la version en service et de la précédente sont gardées) ; **compromission présumée notée : aucun nettoyage** (les images et conteneurs suspects sont des preuves ; ceux du tri (a) sont en plus étiquetés `shhdrop-preuve`) ; rappelle `SHH_STORAGE_MAX` ; ne touche jamais aux données |
| `sauvegarde` | sauvegarde en échec | état et dernières lignes du journal de la sauvegarde ; propose de la relancer, sauf verrou de compromission (une relance peut faire sortir de la rétention une copie d'avant l'intrusion), et dit si elle a réussi |
| `certificat` | certificat HTTPS, certificat inconnu | le nom pointe-t-il ici, port 80, date de fin du certificat servi ; propose de redémarrer Caddy (verrou de compromission d'abord ; rien si le site est coupé volontairement) |
| `domaine` | nom de domaine, DNS, location du serveur | échéances notées et quoi faire chez le registraire ou l'hébergeur (rien n'est faisable sur le serveur) |
| `materiel` | panne de disque annoncée, mémoire presque pleine | mémoire disponible, état SMART ; sauvegarde d'abord, puis demande à l'hébergeur |
| `systeme` | (bilan) mises à jour, horloge, unités en échec, charge, redémarrage demandé | propose les mises à jour de sécurité (verrou de compromission d'abord : elles changent les fichiers du système, donc les preuves ; non interactif, comme le tableau de bord) et la relance de la synchronisation de l'horloge ; un redémarrage demandé renvoie au §5 (jamais lancé par le script) |
| `signalements` | salon signalé, vague de signalements | `deploy.sh admin signales`, la commande de destruction (`deploy.sh admin destroy -`) et les délais légaux |
| `ssh-inconnue` | ligne « Pas toi ? » de l'e-mail de connexion SSH, « connexion SSH non signalée à temps » | clés autorisées (numéro, empreinte, nom), connexions de la semaine ; te demande le numéro de la clé qui n'est pas à toi (Entrée : aucune) : désignée, c'est une compromission présumée, traitée par le cas `integrite` (traces d'abord) ; le retrait n'est proposé qu'ensuite, et seulement s'il y a plus d'une clé (jamais la dernière : tu ne pourrais plus te connecter) et que les traces, qui la gardent comme preuve, ont été prises |
| `restauration` | (à la main ; plus de rappel mensuel depuis le 8 décembre 2026) | rappelle l'essai de restauration sur une autre machine (§12.5) |
| `phrase` | — | phrase de reconnaissance (plus haut) |
| `reglages` | — | réglages du bilan sans éditer `deploy/.env` : fin de la location du serveur (`SHH_SERVEUR_ECHEANCE`) et sélecteurs DKIM (`SHH_ALERTE_DKIM_SELECTEURS`), après « oui », puis la base d'intégrité refaite avec cette seule différence ; donne aussi l'enregistrement CAA à poser chez le registraire, lu dans le compte ACME de Caddy (jamais sa clé ni son adresse de contact) |
| `pieges` | — | `pieges` (ou `pieges liste`), `pieges poser` (plus bas, « Pièges ») |
| `traces` | ligne TRACES du bilan | `traces`, `traces effacer` (plus bas) |
| `enquete` | — | `enquete`, `enquete --depuis AAAA-MM-JJ` (plus bas, « Enquête et enregistrement des commandes ») |

Les cas ordinaires (hors ligne, disque, sauvegarde…) ne lisent ni les connexions réseau (`ss`), ni `last`, ni le journal de `sshd`, et masquent toute adresse IP.

#### Intégrité : trier, puis mettre à l'abri

`sudo /opt/shhdrop/deploy/urgence.sh integrite` note d'abord la date du dernier contrôle propre (pour l'enquête), relance `integrite.sh verifier`, lit l'alerte des pièges et les autres signaux en cours, puis trie, en lecture seule :

- **(b) Mises à jour Debian** : tous les fichiers changés viennent de paquets mis à jour depuis la dernière base (`/var/log/dpkg.log`) et sont conformes aux paquets officiels (`dpkg --verify`). Elle propose `integrite.sh refaire "mises à jour Debian du <date>"`, après « oui », avec la liste affichée ; refusé si la liste a changé entre-temps.
- **(a) Image du site seulement** : l'image qui tourne n'est pas l'image signée inscrite (`deploy/.release`), rien d'autre n'a changé. Seulement pour **nos** conteneurs (`shhdrop-shhdrop`, `shhdrop-caddy`, `shhdrop-relais-turn`, `shhdrop-relais-oxapay`) sur une autre empreinte, ou sur une autre de nos images signées : tout autre conteneur (nom hors du projet, image étrangère : mineur, porte dérobée) est classé (c), sans remise rapide. **Compromission présumée** : remplacer l'image d'un conteneur demande root, et `deploy.sh` vérifie toujours la signature.
- **(c) Tout le reste** (sshd, cron, `authorized_keys`, `/etc`, un piège ouvert même sans autre différence, une différence qui touche un piège ou le dossier d'un piège…) : **compromission présumée**. Revenir à l'ancienne version ne suffit pas : un intrus root resterait sur la machine.
- **Aucun fichier changé, mais un signal en cours** (`audit-muet`, `pieges-muets`) : **jamais** « rien de changé ». Elle le dit (« aucun fichier changé, mais … »), prend les traces et lance l'enquête **sans « oui » et sans couper** (elles ne changent rien au système ; volume fermé : un « oui » de plus, plus bas), puis te demande « Couper le site maintenant ? » ; code 1. Un intrus peut arrêter une surveillance avant de toucher un fichier suivi. Une connexion SSH qui n'est pas de toi ne passe pas par là : voir `ssh-inconnue`, plus haut.
- Contrôle impossible (un autre contrôle en cours, erreur d'AIDE) : rien n'est conclu, relance-la dans quelques minutes (un piège ouvert reste traité comme (c)).
- Pose des pièges en cours (drapeau `pieges-pose` de moins de 15 min) : rien n'est conclu, ses changements ne sont pas encore dans la base ; relance dans 15 min. Personne ne pose de pièges ? Drapeau posé par un autre : traite la machine comme compromise.

**Mise à l'abri, (a) et (c)**, après « oui » : `couper` ; **traces d'incident, IP comprises** (plus bas) ; **enquête** (plus bas). Rien n'est effacé, pas de redémarrage. Puis, toujours, le tableau **« Accès à changer »** (accès, pourquoi, comment) : chaque secret de `secret.sh --liste` (en (a), ceux montés dans le conteneur en premier), la clé SSH, le compte GitHub, le registraire, le compte de l'hébergeur, le mot de passe SMTP des alertes, l'accès aux sauvegardes, le jeton du tableau de bord, la phrase du volume chiffré, la **phrase de reconnaissance** (lue dans `deploy/.env`) et la clé du serveur du compte (à tenir pour connue, §6). Suis ensuite le **plan d'incident (§6), dans l'ordre** : machine neuve, bases d'avant l'intrusion, CNIL sous 72 h si des données personnelles ont pu être lues.

En **(a)** seulement, elle propose en plus de **remettre vite la version signée** (`deploy.sh --apres-tri <liste> <version en service>` : provenance et verrous revérifiés ; au contrôle d'intégrité d'avant, il n'accepte que la liste affichée, et à la fin il refait la base avec cette liste et ses propres changements, rien d'autre), pour raccourcir la panne pendant que tu prépares une machine neuve. Elle n'est proposée qu'**après** les traces (traces impossibles : elle ne l'est pas, relance la commande) ; le conteneur suspect est **gardé** pour l'enquête : décrit dans les traces, copié en image (`shhdrop-preuve:conteneur-<date>`), son image étiquetée (`shhdrop-preuve:image-<date>`), jamais supprimés. Remise réussie : le drapeau de coupure est retiré ; remise en échec : le site reste coupé (code 2). Version de préproduction en service (`preprod:…`) : remise **non proposée** (dit ; `deploy.sh --apres-tri` ne remet qu'une version signée). **La machine reste suspecte** : le site repart, l'intrus peut-être aussi. Les créations restent gelées jusqu'à `sudo /opt/shhdrop/deploy/deploy.sh admin unfreeze`, quand tu le décides.

Une compromission présumée est **notée** (fichier `compromission` dans l'état de l'alerte et sur le volume, avec la date de la découverte, jamais réécrite : les 72 h de la CNIL partent d'elle) : le verrou de compromission (plus haut) bloque alors `remettre`, `hors-ligne`, `volume`, `redemarre` et `deverrouiller.sh`. Elle ne se lève pas : c'est la machine neuve (§6) qui repart sans elle.

**Cas particuliers** : une capacité (`setcap`) posée par le script d'installation d'un paquet Debian donne une différence (AIDE regarde les capacités, `dpkg --verify` non), classée (c) : vérifie à l'heure dite dans `/var/log/dpkg.log` avant d'accepter. Une modification légitime des droits d'un dossier qui contient un piège, faite hors d'une pose, est elle aussi classée (c) : à examiner.

#### Couper et remettre le site (coupe-circuit, aussi depuis le téléphone)

```sh
sudo /opt/shhdrop/deploy/urgence.sh couper
sudo /opt/shhdrop/deploy/urgence.sh remettre
```

- `couper` arrête **Caddy et le relais des appels (TURN)** (le site est hors ligne : personne ne reçoit un code peut-être modifié), ainsi que le minuteur des actions du tableau de bord (`shhdrop-action.timer`, arrêté **et désactivé** : il ne repart ni au redémarrage, ni par `installer-surveillance.sh` tant que le drapeau `couper-volontaire` est là), et gèle les créations (`deploy.sh admin freeze`). Les conteneurs sont **arrêtés, jamais supprimés** : ils restent pour l'enquête. Il vérifie ensuite que plus rien n'écoute sur les ports 80, 443 et 3478. Tout est arrêté : il pose le drapeau `couper-volontaire` ; les alertes du certificat se taisent (Caddy arrêté, elles le verraient), et le bilan du lundi dit « site coupé volontairement depuis <date> ». **Un arrêt a échoué** ou un port écoute encore : « COUPURE INCOMPLÈTE », code 1, drapeau **non** posé : relance `couper`, ou coupe le réseau de la machine depuis l'espace client de l'hébergeur. Le conteneur du serveur, lui, continue de tourner (sa mémoire reste pour l'enquête). `couper` marche **toujours**, même copie du dépôt modifiée (avertissement), `deploy/.env` absent ou refusé (créations alors non gelées, dit), ou compromission notée. Pas de bouton dans le tableau de bord : il ne s'ouvre que par un tunnel SSH.
- `remettre` relance ce que `couper` a arrêté (Caddy, relais TURN si les appels sont activés, minuteur des actions, réactivé ; sans rien recréer), rouvre les créations (`deploy.sh admin unfreeze`), retire le drapeau et vérifie que le serveur répond. **Refusé** par le verrou de compromission (plus haut) ; `sudo /opt/shhdrop/deploy/urgence.sh remettre --force` passe outre, avec un avertissement explicite, seulement sur une machine neuve ou une fausse alerte établie. Si la réouverture des créations échoue, le site est relancé mais le drapeau reste, et avec lui le silence des alertes du certificat, jusqu'à ce que tu relances `remettre` (le message le dit).
- Après un redémarrage, site coupé volontairement (sans compromission ni autre signal) : `deverrouiller.sh` ouvre le volume mais ne remet pas le site ; c'est `remettre` qui le fait, quand tu le décides. Avec une compromission notée ou un piège ouvert, `deverrouiller.sh` refuse avant d'ouvrir le volume (sauf `--force`) ; avec une alerte `audit-muet` en cours (`auditd` toujours arrêté), il avertit (Ctrl-C pour ne pas ouvrir) et le site reste coupé. Il n'existe pas de drapeau de connexion SSH inconnue (plus haut, « Verrou de compromission »).

#### Traces d'incident (D42-107)

Seule exception à « aucune adresse IP sur disque » (décision du propriétaire, 8 décembre 2026 ; registre des traitements) : **prises seulement** en compromission présumée ((a) ou (c), après « oui »), sur un signal en cours sans fichier changé (plus haut), ou par `urgence.sh enquete` que tu lances toi-même, **jamais par un minuteur**.

- **Où** : `<SHH_DATA_ROOT>/urgence/<AAAAMMJJ-HHMMSS>/` (volume chiffré, root 0700). Volume fermé : seulement après un « oui » de plus, dans `/root/urgence/traces-<AAAAMMJJ-HHMMSS>/` (root 0700), sur le **disque système, non chiffré** ; sans ce « oui », aucune trace n'est prise et la mise à l'abri continue. Disque plein : en mémoire (`/run/shhdrop-traces-<date>`), effacées par un redémarrage (plus haut) ; `urgence.sh traces` liste les trois endroits.
- **Quoi** : processus et leurs lignes de commande ; connexions réseau ouvertes (`ss -tupan`, **avec les adresses des visiteurs présents à ce moment** : données personnelles gardées pour la seule enquête) ; services et minuteurs ; crontabs ; clés autorisées ; fichiers changés et leurs dates ; comptes ; sessions (`who`, `last`) ; journal de `sshd` en mémoire ; modules du noyau ; conteneurs ; puis l'enquête (plus bas). Secrets retirés (« [secret retiré] »), pièges nommés « piège n°k ».
- **Preuve d'intégrité** : un manifeste unique, `SHA256SUMS`, dans le dossier des traces, donne l'empreinte SHA-256 de **tous** leurs fichiers (enquête comprise). Une seule empreinte, celle de `SHA256SUMS`, s'affiche et **part aussitôt par e-mail** : une copie datée hors du serveur, rien à recopier à la main. Chaque passage qui prend des traces (dossier daté) a son manifeste et son e-mail ; écriture ratée (disque plein) : « TRACES INCOMPLÈTES » en tête, code de sortie non nul, et l'empreinte ne prouve rien ; e-mail impossible : le script le dit, note alors l'empreinte toi-même, hors du serveur.
- **Ensuite**, dans cet ordre :
  1. copie-les hors du serveur, depuis ton poste : `ssh <toi>@<serveur> sudo tar -C <dossier des traces> -cf - . > traces.tar` ;
     Si `sudo` demande un mot de passe, cette forme échoue (aucun terminal) : sur le serveur, `sudo sh -c 'umask 077; tar -C <dossier des traces> -cf /dev/shm/traces.tar . && chown <toi> /dev/shm/traces.tar'` (en mémoire), puis depuis ton poste `ssh <toi>@<serveur> 'cat /dev/shm/traces.tar && rm /dev/shm/traces.tar' > traces.tar` ;
  2. vérifie la copie sur ton poste : `mkdir traces && tar -xf traces.tar -C traces && (cd traces && sha256sum -c SHA256SUMS)` (chaque ligne doit dire « OK »), puis `sha256sum traces/SHA256SUMS` doit donner l'empreinte de l'e-mail. Garde deux copies, dont une hors ligne (clé USB) : ton poste peut lui-même être la porte d'entrée ;
  3. efface-les du serveur : `sudo /opt/shhdrop/deploy/urgence.sh traces` (liste), puis `sudo /opt/shhdrop/deploy/urgence.sh traces effacer` (après « oui ») ;
  4. détruis tes copies à la fin de l'enquête, **au plus tard 6 mois** après ; **si tu portes plainte**, garde-les jusqu'à la fin de la procédure (registre des traitements, T13, D42-110). Tu ne les donnes qu'à la police ou à la gendarmerie (plainte), à ton avocat et à la CNIL (notification d'une violation).
- Tant qu'elles restent sur le serveur, le bilan du lundi a une ligne **TRACES** (❌ au-delà de 6 mois, plainte ou non : c'est ta copie hors du serveur qui se garde, pas celle du serveur).

### Pièges

Faux fichiers aux noms tentants, posés par `deploy/pieges.sh` dans des dossiers du système qu'un intrus visite (jamais dans la copie du dépôt) : **le moindre accès envoie tout de suite un e-mail URGENT** « un piège a été ouvert ». **Code public, réglages secrets** : le script est dans le dépôt ; quels pièges, et où, n'existe que sur le serveur, tiré au hasard à chaque pose. Le contenu est du faux réaliste, tiré au hasard : **aucun vrai secret**. Fichiers root 0600. Leur liste est dans `/etc/shhdrop/pieges` (root 0600), jamais dans le dépôt, ni dans `deploy/.env`, ni dans un e-mail : partout ailleurs, un piège s'appelle « piège n°k » (son rang dans la liste).

```sh
sudo /opt/shhdrop/deploy/urgence.sh pieges          # état : chaque piège (en place, absent, droits), surveillance, alerte
sudo /opt/shhdrop/deploy/urgence.sh pieges poser    # 3 à 5 nouveaux pièges, après « oui »
sudo cat /etc/shhdrop/pieges                         # où ils sont : dans ta propre fenêtre SSH seulement
```

- **Poser** : contrôle d'abord l'intégrité (des différences ou un contrôle impossible : rien n'est touché, `urgence.sh integrite` d'abord), retire les anciens pièges (surveillance arrêtée d'abord), en pose 3 à 5 nouveaux, **relance la surveillance**, écrit les règles d'audit des pièges (`installer-surveillance.sh`), puis refait la base d'intégrité avec ces seuls changements (« pièges posés » ; refus si autre chose a changé entre-temps ; liste affichée, chemins masqués). Pendant la pose, le drapeau `pieges-pose` est posé (15 min au plus) : `alerte.sh` ne conclut rien des pièges, pas de fausse alerte `pieges-muets`. Les chemins ne sont jamais affichés : pour les voir, lis la liste (`sudo cat`, ci-dessus), **jamais un piège lui-même**. `poser` vaut **acquittement** : une alerte en cours est archivée (sans chemin) puis effacée. **Un piège a été ouvert et ce n'était pas toi : NE les repose pas** (tu effacerais l'alerte) : `sudo /opt/shhdrop/deploy/urgence.sh integrite`. Tant qu'un piège est noté ouvert, `pieges poser` est **refusé** (code 2) ; `sudo /opt/shhdrop/deploy/urgence.sh pieges poser --force` (avertissement, puis « oui ») seulement sur une machine neuve, réinstallée (§6), ou quand l'enquête montre que l'ouverture vient de toi. Pose interrompue après le retrait des anciens pièges : relance `pieges poser` (l'alerte `pieges-muets` te le rappelle).
- **Surveillance** : service `shhdrop-pieges.service` (`inotifywait`, paquet Debian `inotify-tools`, posé par `deploy.sh` ; la liste lui est passée par fichier, elle n'apparaît pas dans `ps`). Ouverture, modification, changement de droits, déplacement ou effacement d'un piège : e-mail URGENT tout de suite, avec l'heure et le numéro du piège (pas le programme : inotify ne le dit pas) ; au plus **un e-mail par 10 minutes**, tous pièges confondus (quota d'envoi) : les ouvertures suivantes sont comptées (numéros, nombre depuis la pose) et dites dans l'e-mail d'après ; un e-mail raté est renvoyé par `alerte.sh`, qui rappelle ensuite une fois par jour jusqu'à la prochaine pose.
- **Faux positifs** : les ouvertures sont ignorées seulement pendant un contrôle d'intégrité (celui de la nuit, ou lancé par `urgence.sh` : AIDE lit aussi les pièges), tant qu'il tient son verrou (30 min au plus). **Toute autre ouverture alerte, même la tienne** (`grep -r`, `less`, une copie de sauvegarde, un outil de recherche) : c'est voulu. `ls` et `stat` n'ouvrent pas les fichiers.
- **Surveillance arrêtée** (service arrêté, liste vide ou effacée) : URGENT `pieges-muets`, cas `integrite`. Quand elle reprend, aucun e-mail « Rétabli » (voulu).

**Limites** (conception §9) :

- **Tout ou rien** : un seul piège absent, et toute la surveillance des pièges s'arrête (le service refuse de démarrer) : l'URGENT `pieges-muets` part. `urgence.sh pieges` dit lequel ; si ce n'est pas toi, cas `integrite`.
- Si la liste elle-même est effacée, `alerte.sh` envoie l'URGENT `pieges-muets` à son passage suivant (15 min au plus ; jamais le silence) ; `urgence.sh` ne peut plus masquer tous leurs chemins dans ses sorties.
- Fenêtre de quelques millisecondes juste après la fin du contrôle d'intégrité : un évènement causé par AIDE, lu à ce moment, peut donner une fausse alerte.
- L'enregistrement des commandes (`auditd`, plus bas) ne dit quel programme a ouvert un piège que quand les règles écrites par la pose sont chargées : tout de suite si l'audit n'est pas encore verrouillé, sinon après le prochain redémarrage suivi du déverrouillage du volume (règles verrouillées jusque-là). L'alerte des pièges, elle, marche tout de suite.
- Un intrus root et averti peut trouver la liste (le fichier, `/proc` du service) ou lire le disque brut sans ouvrir les fichiers. Les pièges attrapent les intrus pressés et les outils automatiques, pas un expert patient ; ils ne remplacent ni AIDE ni l'e-mail de connexion SSH.

### Enquête et enregistrement des commandes

#### `urgence.sh enquete` : retracer le chemin de l'attaque

```sh
sudo /opt/shhdrop/deploy/urgence.sh enquete
sudo /opt/shhdrop/deploy/urgence.sh enquete --depuis 2026-12-01   # fenêtre élargie (date UTC)
```

Lancée aussi par le cas `integrite`, en (a) et (c), juste après les traces. Elle **ne fait que lire** le système, puis, après « oui », écrit dans un dossier de traces d'incident (IP comprises, mêmes règles que plus haut ; volume fermé : disque système après un « oui » de plus). Son dossier de travail est en mémoire (`/run`), effacé à la fin. **Fenêtre** : elle commence au plus ancien de ces moments : le dernier contrôle d'intégrité propre **d'avant** l'alerte (lu avant que `urgence.sh` ne relance le contrôle), la **première** ouverture d'un piège depuis la pose (moins 1 h), la première connexion SSH à clé inconnue du registre (35 jours), le **début** de l'alerte `audit-muet` (moins 1 h ; noté par `alerte.sh` dès le premier constat, même si l'e-mail n'est pas parti, jamais déplacé par les rappels) ; sans aucun d'eux, 7 jours ; `--depuis` l'élargit. Le journal d'audit est lu en entier : `audit.log` et tous les fichiers tournés (`audit.log.1` à `.7`), du plus ancien au plus récent. Un piège ouvert sans aucun fichier changé ne referme donc pas la fenêtre sur « maintenant ». Le volume des données en est exclu.

`enquete.txt` contient, dans cet ordre :

1. **RÉSUMÉ**, les trois questions, chacune avec sa certitude : depuis quand, environ (avec la commande `--depuis` pour élargir si la plus ancienne trace touche le bord de la fenêtre) ; combien de visites ; **est-il encore là** : oui, non ou impossible à dire. **Si ce n'est pas « non » : `sudo /opt/shhdrop/deploy/urgence.sh couper` d'abord**, puis `sudo /opt/shhdrop/deploy/urgence.sh integrite`.
2. **CHRONOLOGIE** : fichiers notables (outils déposés, persistance, SUID, pièges, programmes du système changés hors mise à jour), connexions SSH du registre, commandes et ouvertures de fichiers sensibles enregistrées par `auditd`, démarrage, mises en ligne, paquets, évènements Docker, triés par heure.
3. **PORTE D'ENTRÉE PROBABLE**, avec les éléments à l'appui : clé SSH jamais vue avant, processus inattendu dans un conteneur (évasion), redémarrage dans la fenêtre (console de secours de l'hébergeur), mise en ligne, ou inconnue.
4. **CE QUE L'INTRUS A VU, PRIS, MODIFIÉ OU LANCÉ** : différences d'intégrité, fichiers sensibles et pièges ouverts, commandes des sessions, persistance, SUID, clés autorisées, minuteurs, conteneurs et images, outils déposés (copiés), exécutables effacés encore en marche, processus et connexions, historiques de shell.
5. **COMMENT CORRIGER** : fermer la porte trouvée, changer les accès, réinstaller, points à vérifier sur la machine neuve, CNIL.

À côté : `fichiers/` (copies des outils déposés, jamais un piège ni un fichier qui contient un secret ; 500 fichiers et 50 Mo par fichier au plus), `empreintes.txt` (SHA-256 et type de chaque copie et des journaux), `fichiers-modifies.txt` (tous les autres fichiers changés dans la fenêtre, hors chronologie), `audit/` (copie du journal d'`auditd`), `journal.txt` (journal en mémoire depuis le démarrage), et le manifeste `SHA256SUMS` de tout le dossier (son empreinte s'affiche et part par e-mail : « Traces d'incident », plus haut).

**Une aide, pas une preuve.** Chaque conclusion dit sur quoi elle repose. Ce sont des heuristiques : tes propres commandes (la session qui lance l'enquête) sont mises à part, « ta session », mais vérifie ; une autre session à toi compte comme suspecte. Un intrus habile peut effacer ses traces : « non » veut dire « rien trouvé », pas « rien ne s'est passé ».

#### `auditd` en mémoire : ce qui est enregistré

Après coup, Linux ne dit ni quelles commandes ont été lancées, ni quels fichiers ont été lus : il faut l'enregistrer **avant**. `deploy.sh` pose `auditd` (paquet Debian) et ses règles (`deploy/audit.rules`, `deploy/audit-volume.rules`), sans rien à taper :

- **Enregistré** : chaque commande lancée sur la machine (`execve` : **avec ses arguments**, le compte, la session, l'heure ; **ne tape jamais un secret en argument**, les commandes de ce kit le demandent en saisie masquée) ; chaque ouverture, écriture ou changement de droits des fichiers sensibles (`deploy/.env`, `/etc/shhdrop`, `/etc/shadow`, `sudoers`, configuration SSH, clés SSH de root et `authorized_keys` de chaque compte, secrets du volume chiffré) et des pièges.
- **Pas enregistré** : les messages de connexion de PAM et les messages de clé et de session de `sshd` (`CRYPTO_KEY_USER`, `CRYPTO_SESSION`), qui portent l'adresse IP ; les commandes `docker` et `runc` lancées par les services (contrôles de santé, sans session), pour ne pas remplir la mémoire ; le **bruit des robots SSH** (version 1.0.5, décision du propriétaire du 8 décembre 2026) : à chaque connexion entrante, refusée ou non, `sshd` se relance lui-même avant toute authentification (`sshd -R`, `sshd-session`, `sshd-auth`) ; ce seul lancement n'est plus enregistré (sans session ouverte seulement ; toute commande lancée ensuite l'est). Ces lancements faisaient tourner le journal en quelques heures (couverture réduite, faux URGENT `audit-muet`). Les connexions refusées n'apparaissent dans aucun e-mail : l'e-mail de connexion ne part qu'à l'ouverture d'une session, le bilan ne liste que les sessions ouvertes. Elles restent dans le journal de `sshd` (en mémoire), copié seulement dans les traces d'un incident. Un `docker exec` lancé par une personne connectée reste enregistré, et la commande qu'il lance **dans** le conteneur aussi. Les lectures des fichiers ordinaires ne sont pas suivies, seulement celles de la liste sensible.
- **Où** : un tmpfs, `/run/shhdrop-audit` (256 Mo ; 8 fichiers de 32 Mo, le plus ancien remplacé), **jamais sur le disque** ; la copie dans le journal système est coupée. Vidé à chaque redémarrage. Il ne couvre que les **derniers jours** d'activité (estimation du 8 décembre : de l'ordre de 9 jours sur une machine calme, moins avec beaucoup de robots SSH ou de commandes ; une boucle de commandes d'un intrus le vide en quelques secondes, d'où l'alerte « journal qui ne couvre que moins de 6 h ») : nos propres minuteurs lancent le moins de commandes possible quand ils n'ont rien à faire, mais les commandes lancées par un service restent enregistrées (une porte dérobée lancée par un service doit rester visible). Copié seulement dans les traces d'un incident (`urgence.sh enquete`). Un ancien journal sur le disque (`/var/log/audit`, d'avant cette version) est signalé par `deploy.sh`, à effacer.
- **Verrou** (`-e 2`) : au démarrage, les règles sont chargées **sans verrou** et sans celles du volume (pas encore monté) ; `deverrouiller.sh` (étape « 2 bis ») ajoute la surveillance des secrets du volume, puis verrouille. Entre un redémarrage et le déverrouillage, les règles ne sont donc pas verrouillées (le site est hors ligne, l'alerte `volume` part). Une fois verrouillées, un intrus ne peut plus les changer sans redémarrer (ce qui t'envoie un URGENT) ; toi non plus : **de nouvelles règles attendent le prochain redémarrage**, `deploy.sh` le dit (« nouvelles règles d'audit au prochain redémarrage ») et le bilan aussi. Ce n'est pas un échec.
- `/etc/audit/audit.rules` et sa copie `.prev` (ils contiennent les chemins des pièges) sont remis en 0600 à chaque démarrage d'`auditd`. Régénérés à chaque démarrage, ils sont hors de la base d'intégrité ; les fichiers d'origine (`/etc/audit/rules.d/`) y sont.
- **URGENT `audit-muet`** (cas `integrite`) : `auditd` arrêté ; règles non verrouillées alors que le volume est ouvert ; verrouillées sans la surveillance des secrets du volume (corrigé au prochain redémarrage) ; fichier de nos règles effacé ; journal déjà tourné qui ne couvre plus que moins de 6 h (vidé de force ?). Tant qu'elle dure et que `auditd` est arrêté, `urgence.sh volume`, `redemarre` et `remettre` avertissent et demandent « oui » ; `deverrouiller.sh` avertit (Ctrl-C pour ne pas ouvrir) et ne remet pas le site en ligne. Les refus (code 2) sont réservés à la compromission notée et au piège ouvert. Si tu n'as rien changé, traite la machine comme compromise : ne redémarre pas, n'efface rien.
- **Limites** : un redémarrage efface le journal ; un intrus root et averti peut arrêter `auditd` (alerte) ou vider la mémoire avant qu'on la copie ; un peu de processeur à chaque commande lancée.

### Détruire un lien depuis un téléphone (signalement, demande d'une autorité)

La destruction est **immédiate** : plus aucune ouverture, téléchargements en cours coupés, aucun délai de grâce (partage ou salon `#c…`). Délais légaux à tenir : **24 h** pour une demande de retrait de la police (LCEN art. 6-1 : contenus pédocriminels ou terroristes), **1 h** pour une injonction de retrait de contenu terroriste (règlement (UE) 2021/784, art. 3, si le service y est soumis). Les demandes arrivent à `contact@shhgone.com` : notification activée sur le téléphone.

1. Une application SSH sur le téléphone (par exemple Termius ou Blink), avec **la même clé SSH** que le poste (jamais de mot de passe, §1).
2. Se connecter à la machine, puis :
   ```sh
   cd /opt/shhdrop && sudo deploy/deploy.sh admin destroy -
   ```
3. À l'invite, coller le lien entier (avec ce qui suit le `#`, sans le mot de passe), puis Entrée ; rien ne s'affiche pendant la saisie. Réponses attendues : voir le tableau du §4 (`1 partage détruit (/data)`, `1 salon détruit…`, ou `introuvable`, avec le jour si Shhgone l'a déjà supprimé).
4. Répondre à l'expéditeur du signalement (accusé de réception, décision, recours ; DSA art. 16) ; pour une injonction, prévenir l'autorité de l'heure du retrait (règlement 2021/784, art. 3.6, modèle de son annexe II).

### Tableau de bord d'administration (désactivé par défaut)

Une page qui réunit tout ce qu'un administrateur peut voir et faire sans SSH, **en nombres seulement** (jamais un identifiant, une adresse IP, un pseudo, un pass, une commande, un montant réel ni un contenu). Les compteurs « depuis le démarrage » repartent de zéro à chaque redémarrage ; seuls des **totaux par jour** sont gardés sur disque (`stats.db`, ci-dessous, D42-57). Conception : `docs/conception/specs/2026-11-13-tableau-de-bord-admin-design.md` (§ « Tableau de bord finalisé », « Version finale » et « Historique quotidien, accueil, erreurs et versions »).

- **Alertes** : feux de la vue d'ensemble ; hors de la vue d'ensemble, une seule ligne en haut les résume (« À traiter : … · À surveiller : … », avec un lien vers chaque section ; D42-72 : le détail n'est dit qu'une fois, dans son feu et sa section). Ce qui allume un feu : disque bas (moins de 10 % libre, ou de plafond de stockage restant, ou plein dans moins de 14 jours au rythme des 7 derniers jours), salons signalés en attente, 5 signalements ou plus dans l'heure, créations gelées, ventes suspendues, historique indisponible ou écriture ratée, vidages de la base ratés, erreurs du jour.
- **Accueil** : aujourd'hui, hier, 7 jours et les 7 d'avant, avec l'évolution ; **chiffre d'affaires estimé** (avec le paiement) : pass vendus × prix public de l'offre, par jour, mois et sur l'historique gardé — estimé, car le serveur ne garde aucun montant (ni remboursement, ni rétractation, ni écart de cours) ; **santé** : envois abandonnés sur 7 jours (créés − terminés), refus de débit et au plafond de sortie, erreurs 5xx, temps de réponse de l'API sur la dernière heure (moyenne et 95e centile, en mémoire), jours avant que le disque ou le plafond soit plein ; **courbes** sur 7, 30 ou 90 jours (SVG dessiné par la page, sans bibliothèque).
- **Erreurs et problèmes** : catégories fixes, en nombres (depuis le démarrage, aujourd'hui, 7 jours, heure UTC de la dernière fois à l'heure près) : erreurs 5xx par groupe de routes (partages, salons, compte, paiement, autres), paniques récupérées, tours d'entretien ratés, vidages du WAL ratés, nettoyages et écritures de reprise ratés et WebSocket fermés en erreur (salon), webhooks refusés, anomalies et relectures refusées (paiement), refus pour limites. Jamais le texte d'une erreur, une route exacte, une adresse ni un identifiant.
- **Entretien** (D42-71, D42-72) : boutons d'action (sauvegarde, mises à jour du système, vérification de la dernière version du site, plus bas) ; dernière sauvegarde (date, réussite, âge : orange après 26 h, rouge après 50 h, comme l'alerte), dernière mise en ligne (`deploy.sh` ou `preprod.sh` : date, version, commit ; réussie, retour arrière voulu, échec avec retour automatique fait (orange) ou échec (rouge)), paquets Debian en attente (dont de sécurité), redémarrage demandé, nouveaux commits publiés sur GitHub, et **failles connues des dépendances de la version en service** (voir plus bas). Un feu « Entretien » dans la vue d'ensemble ; chaque état est dit avec un mot, jamais par la seule couleur.
- **Versions** : version de Go, identifiant de build (le même pour le serveur et le site servi), date du commit si le binaire la porte (pas l'image de production, construite sans, pour rester reproductible), modules Go embarqués avec leur version.
- **État** : santé, stockage, activité, appels audio et vidéo (relais configuré, appels proposés, salons aux appels ouverts, identifiants du relais donnés), charge et places, mémoire.
- **Signalements**, **Bannissements**, **Comptes** (nombre, inscrits aujourd'hui et ces 7 jours, passkeys, sessions, bannis ; plus d'ancienneté depuis le 6 décembre, campagne d'essais, ADMIN-3).
- **Paiement** (avec `SHH_PAIEMENT: "1"`) : pass Plus et Pro valables, accès offerts, commandes en attente, anomalies ; prestataire de la cryptomonnaie (OxaPay, D42-54 ; « non configuré » tant que sa clé n'est pas posée) ; jetons anonymes émis, dépensés, rendus.
- **Usage** : partages et salons créés, partages payants par offre, volume chiffré reçu et servi, plafond de sortie par partage (`SHH_SHARE_EGRESS_MAX`).
- **Actions** : geler et dégeler les créations ; **suspendre et rétablir les ventes** (jusqu'à « Rétablir », même après un redémarrage ; les paiements en cours sont crédités, les pass payés gardent leurs droits) ; détruire un lien signalé. `wipe` n'y est pas, volontairement : il reste en ligne de commande. Couper les appels : `sudo docker stop shhdrop-relais-turn-1` par SSH (il repart à la prochaine installation).

**Historique quotidien (`stats.db`, D42-57).** Seulement avec `SHH_ADMIN_LISTEN` : une base à part dans `SHH_DATA_DIR`, une ligne par jour UTC, que des entiers : partages créés, envois terminés, ouvertures, octets reçus et servis, destructions, salons créés, entrées, appels ouverts, inscriptions, partages payants par offre, pass vendus par offre et durée (jamais un montant), signalements, expéditeurs distincts du jour (un nombre, figé au dernier relevé de la journée), pics d'envois et de lectures, catégories d'erreurs, disque libre et octets occupés. Écrite au plus une fois par minute et à minuit UTC, jamais à chaque requête ; la journée en cours reprend ses totaux après un redémarrage ; **400 jours** gardés puis effacés ; dates du fichier effacées par l'entretien comme celles des autres bases. Elle ne contient rien qui relie une personne, un partage ou un salon, mais elle dit l'activité de chaque jour : avec très peu d'utilisateurs, un total d'un jour peut correspondre à une seule personne (registre des traitements, T12). Illisible ou d'une version plus récente (retour arrière) : l'historique reste fermé, la page le dit, le service démarre ; pour repartir de zéro, serveur arrêté, effacer `stats.db`, `stats.db-wal` et `stats.db-shm` (elle n'est pas sauvegardée, et `bases.sh` ne la copie pas). La dernière sauvegarde réussie est dans « Entretien » (ci-dessous).

**Section « Entretien » : un fichier écrit par la machine, lu par le serveur (D42-71).** Le conteneur ne lit ni ne lance rien sur la machine, n'a aucun secret ni accès réseau de plus. Les scripts de la machine écrivent `/var/lib/shhdrop-entretien/entretien.json` (`deploy/entretien.sh` : root, dossier 0755, fichier 0644 ; écriture atomique, fichier temporaire puis `mv`, sous verrou ; chaque script ne remplace que sa section) :

| Section | Écrite par | Quand |
|---|---|---|
| `sauvegarde` | `sauvegarder.sh` | à la fin de chaque passage, réussi ou non (heure de l'essai, réussite, dernière réussite) |
| `deploiement` | `deploy.sh`, `preprod.sh` (`mettre_en_service`, `commun.sh`) | après le contrôle de santé : réussite, retour arrière voulu, échec avec ou sans retour automatique |
| `systeme` | `alerte.sh` | toutes les 15 min (paquets en attente, dont de sécurité ; redémarrage ; retard sur GitHub) ; plus de 2 h sans relevé : « inconnu » |
| `dependances` | `alerte.sh` (`deploy/dependances.sh`) | une fois par jour, une fois par heure après un essai raté, et dès que la version en service change |
| `actions` | `entretien-action.sh` (D42-72) | au début et à la fin de chaque action demandée par un bouton, et à chaque demande refusée (état, dates, paquets mis à jour, version et empreinte vérifiées) |

Il ne contient que des dates (secondes Unix), des booléens, des nombres, le numéro de version, le commit, des noms et versions de paquets publics et des identifiants d'avis publics : jamais de secret, d'adresse IP, de nom de compte, de nom de fichier ni de contenu. Il est monté **en lecture seule** dans le conteneur (`/run/entretien`, `compose.yaml` ; `deploy.sh` crée le dossier) et lu seulement avec `SHH_ADMIN_LISTEN` (`SHH_ENTRETIEN_FILE`). Le serveur le valide strictement à chaque lecture (64 Kio au plus, champs connus seulement, types, formes et plages de dates) : absent, invalide ou trop vieux, tout est « inconnu » (gris), jamais vert. Ce qui n'est pas noté : une mise en ligne refusée avant tout changement (verrous, provenance, copie des bases impossible : l'ancienne version tourne toujours) ; une sauvegarde lancée pendant qu'une autre tourne.

**Boutons d'action de la section « Entretien » (D42-72).** Trois boutons, chacun avec un second appui dans les 5 secondes : **Lancer une sauvegarde maintenant** (`systemctl start shhdrop-sauvegarde.service`, la même unité que la nuit), **Installer les mises à jour du système** (`apt-get update`, puis `apt-get upgrade` non interactif : aucun paquet supprimé ni ajouté, fichiers de configuration modifiés gardés, **jamais de redémarrage** : s'il en faut un, il est dit dans la carte « Machine et serveur » et dans l'e-mail) et **Vérifier la dernière version du site**. Ce dernier ne fait **que la vérification** : la plus haute étiquette `web-v<x.y.z>` du dépôt, seulement si elle est plus récente que la version en service (jamais la même, jamais une plus ancienne), est vérifiée comme par `deploy.sh` (cosign épinglé, signatures de `release.yml` sur cette étiquette, image signée dans le registre et liée au manifeste : `verifier_image`, §3.2) ; l'e-mail donne alors la commande `deploy/deploy.sh sha256:<empreinte vérifiée> <x.y.z> <commit>`, **sans le commit** : l'installation reste par SSH, parce que le verrou V3 (§3.5) exige le commit donné par la conversation de développement, que seul le propriétaire apporte. Un bouton qui installerait lui-même prendrait le commit sur GitHub, et V3 ne prouverait plus rien. Les mises à jour des **dépendances** n'ont pas de bouton : elles passent par le code, les tests, la CI et une version signée (la carte des failles le dit).

Fonctionnement : sur un POST authentifié (`/api/entretien/action`, jeton du tableau de bord dans l'en-tête `Authorization`, qu'un autre site ne peut pas poser : c'est la protection contre les requêtes forgées ; nom de l'action dans le corps, rien d'autre), le serveur **dépose seulement** un fichier nommé d'après l'action (`sauvegarde`, `systeme` ou `site`) dans `<SHH_DATA_ROOT>/demandes` (sur le volume chiffré, root:65532 0770, créé par `deploy.sh`, monté en écriture dans `/run/demandes`, `SHH_ENTRETIEN_DEMANDES` ; séparé de l'état, en lecture seule). Sur la machine, `deploy/entretien-action.sh` (unités `shhdrop-action.service` et `shhdrop-action.timer`, posées et activées par `installer-surveillance.sh` à chaque `deploy.sh`, une minute après la fin du passage précédent, en root) ne regarde que le **nom** des fichiers, jamais leur contenu, efface tout le reste (autre nom, lien, dossier), accepte une même action au plus **une fois par 15 min** (sinon refus noté et un e-mail de refus au plus par 15 min), n'en lance qu'**une à la fois** (verrou), envoie un **e-mail au propriétaire à chaque action** avec le résultat (nombres, version, empreinte ; jamais la sortie brute d'apt ni de cosign, qui reste dans journald) et écrit l'état (`en_cours`, `reussie`, `echec`, `a_jour`, `pret`, dates) dans la section `actions`. Aucun paramètre ni aucun texte venu du conteneur n'atteint une commande. Banc : `deploy/test-entretien-action.sh` (`make lint-deploy`).

**Risque accepté (D42-72)** : un conteneur piraté, ou un jeton volé, peut déposer ces demandes, donc lancer une sauvegarde, des mises à jour Debian ou la vérification d'une Release signée, au plus quatre fois par heure chacune, chaque fois avec un e-mail au propriétaire. Il ne peut ni choisir une version, ni installer quoi que ce soit, ni passer un paramètre. Mises à jour Debian lancées à un moment choisi par l'attaquant : un paquet cassé publié par Debian serait installé plus tôt que par `unattended-upgrades` (même source, mêmes signatures Debian). Dossier des demandes sur le volume chiffré : le conteneur ne peut y remplir que le disque qu'il remplit déjà (`/data`).

**Failles connues des dépendances : base publique OSV, sans GitHub ni jeton.** Une fois par jour, `alerte.sh` lit dans le **commit en service** (`deploy/.release.commit`, `git show` : rien n'est construit ni exécuté) la liste exacte des dépendances, puis la soumet à `https://api.osv.dev/v1/querybatch` (avis de Go, RustSec, GitHub, npm…), et lit la gravité et les alias de chaque avis trouvé (`/v1/vulns/<avis>`, 40 au plus). Ne partent que des noms et versions de paquets publics. Ce qui est vérifié :

- **Go** : modules requis par `server/go.mod`, `deploy/shhcheck/go.mod` et `deploy/caddy/go.mod` (y compris ceux des seuls essais : le tableau dit « tous les paquets verrouillés »), et la bibliothèque standard de la version de `toolchain` (celle de l'image) ;
- **npm** : `web/package-lock.json` **sans** les dépendances de développement (paquets qui peuvent finir dans le site) ;
- **Rust** : toutes les crates de `engine/Cargo.lock` venues de crates.io (y compris essais et fonctions facultatives).

Réponse bornée (5 Mo ; 30 s pour la liste, 10 s par avis, 90 s en tout pour les avis) et validée ; réseau coupé, réponse illisible, trop grosse ou hors délai : « OSV injoignable », **orange, jamais rouge à tort**, et les failles du dernier contrôle réussi de la même version restent affichées (une faille connue reste rouge pendant une panne d'OSV). Une faille non acceptée est **rouge**. Les exceptions décidées (`deploy/osv-exceptions.txt`, la même liste que `engine/.cargo/audit.toml`, vérifiée par `test-dependances.sh` : les deux fichiers se mettent à jour ensemble) s'affichent « Acceptée jusqu'au … » en vert jusqu'à ce jour compris, puis en rouge. Le contrôle de GitHub (`securite.yml`, Dependabot) reste dans le bilan du lundi, avec son jeton facultatif ; le tableau de bord n'en dépend pas.

Elle est servie par un **écouteur à part**, jamais par Caddy, jamais sur le port public, et sur aucun port publié par Docker : l'adresse `172.30.53.2` est celle du conteneur sur le réseau interne (`internal: true`), que seule la machine elle-même peut joindre. On y arrive depuis son poste par un **tunnel SSH**. Sans `SHH_ADMIN_LISTEN`, elle n'existe pas.

**Prérequis dans `compose.yaml`** (service `shhdrop`, section `environment`) : les deux lignes ci-dessous doivent y être, sinon les réglages de `deploy/.env` ne parviennent pas au conteneur et rien ne se passe. Elles sont sans effet tant que `deploy/.env` ne pose pas `SHH_ADMIN_LISTEN` :

```yaml
      SHH_ADMIN_LISTEN: ${SHH_ADMIN_LISTEN:-}
      SHH_ADMIN_TOKEN_SHA256: ${SHH_ADMIN_TOKEN_SHA256:-}
```

#### Le plus simple : `admin-jeton.sh`, sur le serveur

Dans **ta propre fenêtre SSH** (jamais dans une session partagée) : `cd /opt/shhdrop && sudo deploy/admin-jeton.sh`. Génère d'abord le jeton dans ton gestionnaire de mots de passe (32 caractères au moins, lettres et chiffres ; site 127.0.0.1). Le script te le fait coller **deux fois, sans écho** (il n'est jamais affiché ; audit du 5 décembre 2026), écrit `SHH_ADMIN_LISTEN=172.30.53.2:9191` et l'**empreinte** dans `deploy/.env` (mêmes propriétaire et droits ; une ancienne ligne `SHH_ADMIN_TOKEN` en clair est retirée), donne la commande exacte du tunnel à lancer depuis PowerShell (étape 5 ci-dessous), et propose de réinstaller la version en service (étape 4). Le jeton n'est écrit nulle part sur le serveur. Changer de jeton : `sudo deploy/admin-jeton.sh --remplacer` (sans cette option, un jeton existant n'est jamais remplacé).

Différence avec la méthode ci-dessous : le jeton passe par la mémoire du serveur le temps du calcul de l'empreinte (il n'y est ni tiré, ni affiché, ni écrit). Root du serveur a déjà tout ce que le tableau de bord donne ; une session sans terminal ne peut pas lancer le script (terminal exigé). Effacer aussi le presse-papiers de Windows (Win+V) après l'avoir rangé.

#### Mise en route depuis un poste Windows (PowerShell), préproduction ou production

1. **Tirer le jeton, sur son poste** (méthode sans `admin-jeton.sh` : le jeton ne passe jamais par le serveur). Ouvrir PowerShell (pas en administrateur) et coller :

   ```powershell
   $b = New-Object byte[] 32
   [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
   $jeton = -join ($b | ForEach-Object { $_.ToString('x2') })
   $sha = [System.Security.Cryptography.SHA256]::Create()
   $empreinte = -join ($sha.ComputeHash([Text.Encoding]::ASCII.GetBytes($jeton)) | ForEach-Object { $_.ToString('x2') })
   "Jeton (à ranger, ne va jamais sur le serveur) : $jeton"
   "Empreinte (va dans deploy/.env)              : $empreinte"
   ```

   Le jeton fait 64 caractères (0-9, a-f), l'empreinte aussi : ne pas les confondre. Commandes équivalentes sous Linux ou macOS : `JETON=$(openssl rand -hex 32)` puis `printf '%s' "$JETON" | sha256sum | cut -c1-64` (`printf '%s'`, jamais `echo`, qui ajouterait un saut de ligne et changerait l'empreinte).

2. **Ranger le jeton dans Apple Mots de passe** (application « Mots de passe » d'iCloud pour Windows, ou sur l'iPhone) : nouvelle entrée, site `127.0.0.1`, identifiant `admin-preprod` ou `admin-prod`, mot de passe = le jeton. **Un jeton différent par serveur** (préproduction et production). Ne pas le laisser enregistrer par le navigateur. Puis effacer les variables : `Remove-Variable b, jeton, empreinte, sha`. Si on l'a copié avec Ctrl-C, l'historique du presse-papiers de Windows (Win+V) le garde : l'y effacer.

3. **Mettre l'empreinte sur le serveur.** Se connecter (`ssh <compte>@<IPv4 du serveur>`), puis ouvrir le fichier de réglages : `sudo nano /opt/shhdrop/deploy/.env`, et ajouter :

   ```sh
   SHH_ADMIN_LISTEN=172.30.53.2:9191
   SHH_ADMIN_TOKEN_SHA256=<l'empreinte, 64 caractères>
   ```

   Jamais le jeton lui-même : ni dans `deploy/.env`, ni dans `compose.yaml`, ni dans un message. Le serveur ne compare que des empreintes, dont on ne peut pas retrouver le jeton.

4. **Faire accepter ce changement** par le contrôle d'intégrité (§4, « Intégrité du serveur », « Après une modification faite par toi »), sinon l'installation s'arrête, puis **relancer** la version en service : `cd /opt/shhdrop && sudo deploy/deploy.sh status` (relever l'empreinte `sha256:…` en service), puis `sudo deploy/deploy.sh sha256:<cette empreinte>`. Contrôle : `sudo deploy/deploy.sh status` montre le serveur en bonne santé (une empreinte mal formée l'empêche de démarrer et l'installation revient en arrière ; lire la raison avec `sudo deploy/deploy.sh diagnose`). Le conteneur n'a aucun journal : la preuve que la page répond, c'est l'étape 6.

5. **Ouvrir le tunnel, depuis PowerShell sur son poste** (OpenSSH est fourni avec Windows 10 et 11) :

   ```powershell
   ssh -N -L 127.0.0.1:9191:172.30.53.2:9191 <compte>@<IPv4 du serveur>
   ```

   La fenêtre reste ouverte sans rien afficher : c'est normal, le tunnel vit tant qu'elle est ouverte (Ctrl-C le ferme). `-N` : aucune commande sur le serveur. Si le port 9191 est déjà pris sur le poste, prendre un autre port à gauche (`127.0.0.1:9292:172.30.53.2:9191`) et l'ouvrir à l'étape suivante.

6. **Ouvrir `http://127.0.0.1:9191`** dans le navigateur (exactement `127.0.0.1`, pas `localhost` : si `[::1]:9191` est pris sur le poste, un navigateur qui essaie `::1` d'abord enverrait le jeton à l'autre programme). Coller le jeton depuis Apple Mots de passe, « Ouvrir ». `http` est normal : le trafic passe chiffré dans le tunnel SSH.

7. **Fermer** : fermer l'onglet (le jeton est oublié), puis Ctrl-C dans la fenêtre du tunnel.

Le serveur ne répond qu'à la boucle locale et à la machine (`SHH_TRUSTED_PROXY`), et seulement sous les noms `localhost`, `127.0.0.1` ou `172.30.53.2` (en-tête `Host`, n'importe quel port) : un autre nom reçoit la même réponse qu'une route inconnue (protection contre le « DNS rebinding » et contre une ligne de Caddy qui relaierait le nom public vers ce port). Changer le jeton : `sudo deploy/admin-jeton.sh`. Le couper : retirer `SHH_ADMIN_LISTEN` de `deploy/.env`, puis étape 4.

**Variable refusée en production.** `SHH_ADMIN_TOKEN` (le jeton en clair) n'est accepté que pour le développement local (sans `SHH_BEHIND_PROXY`). Derrière le proxy déclaré, sa seule présence empêche le serveur de démarrer, tableau de bord activé ou non, avec un message qui donne la commande ci-dessus ; `shhdrop admin` refuse aussi (même configuration). Les deux variables ensemble : refusé. Une empreinte mal formée (pas 64 chiffres hexadécimaux en minuscules, ou celle d'un jeton vide) : refusé, sans afficher la valeur. Si l'écouteur d'administration ne s'ouvre pas (port pris), le site public démarre quand même. Contrepartie : le serveur ne peut plus vérifier la qualité du jeton (une empreinte ne dit rien de ce qu'elle résume) ; c'est la commande de tirage qui la garantit : n'en employer aucune autre.

Le jeton reste dans la mémoire de l'onglet, jamais dans le stockage du navigateur : il se redemande après un rechargement. La page l'oublie et revient à la saisie dès qu'une lecture de l'état est refusée (le serveur ne le reconnaît pas : redémarré avec une autre empreinte, ou autre programme sur le port) ou reste sans réponse trois fois de suite (tunnel coupé), et quand l'onglet est fermé : sinon elle le renverrait toutes les 5 s à quiconque répond ensuite sur ce port.

**Essais de jetons faux** : chaque jeton faux retarde de 250 ms toutes les réponses du tableau de bord, bonnes ou fausses (délai global, rien n'est gardé par adresse), jusqu'à 2 s au plus. Une suite d'essais sur une connexion est donc ralentie à 4 par seconde au plus ; des connexions simultanées en font plus (au plus une par connexion toutes les 2 s) : c'est un frein, pas un verrou, et le jeton de 256 bits reste la vraie protection. L'exploitant n'est jamais refusé : pendant une attaque, chaque lecture lui prend au plus 2 s.

**Accès offerts** (paiement activé, onglet Paiement) : « Offrir un accès » crée un accès Pro sans paiement (1 mois, 1 an ou « sans fin » = 10 ans ; conception du paiement §5.8) et affiche **une seule fois** le lien `https://<domaine>/pricing/gift#…` : le copier, le transmettre à la personne par un canal privé (il donne l'accès à qui le possède), puis « Transmis : effacer de la page » et vider le presse-papiers. Un nom ou pseudo peut être donné à chaque accès (à la création ou par « Nommer », 40 caractères au plus) : il est gardé en clair sur le serveur avec l'accès (paiements.db, donc aussi dans la sauvegarde), visible depuis tout navigateur ouvert avec le jeton, et effacé avec l'accès 31 jours après sa fin ; n'y mettre que ce qui suffit pour savoir à qui l'accès a été donné. Les noms gardés avant dans le navigateur sont repris une fois sur le serveur à l'ouverture de la liste, puis effacés du navigateur. « Révoquer » coupe l'accès tout de suite (les jetons déjà reçus valent au plus jusqu'au surlendemain). La personne qui se connecte à son compte sur la page du lien (ou après) y range l'accès et le retrouve sur ses autres appareils.

À savoir : tout compte local de la machine peut joindre le port ; le jeton est alors la seule barrière. La mémoire du serveur garde, le temps que le ramasse-miettes la récrive, la copie des en-têtes des dernières requêtes du tableau de bord, jeton compris, et le lien collé dans « Détruire » dans le tampon de lecture de la connexion (le serveur n'en garde lui-même aucune copie : il le traite en octets et efface les siens). Changer le jeton = en tirer un autre, changer l'empreinte dans `deploy/.env` et relancer.

## 5. Redémarrer la machine (maintenance programmée)

Le site reste hors service tant que le volume n'est pas déverrouillé (les conteneurs ne démarrent pas sans lui). Un redémarrage ne perd plus rien de ce que les visiteurs font (envois, lectures, salons, pièces de salon : §3.4, §10) ; l'annonce sert à ce qu'ils sachent pourquoi le site ne répond pas, et à ce qu'aucune nouvelle création ne commence juste avant.

**Procédure** (D42-32), sur le serveur, dans `/opt/shhdrop` :

```sh
# 1. Annoncer, au moins quelques heures avant (heure de Paris ; durée honnête, voir plus bas).
#    Bandeau sur tout le site dans les 5 minutes (heure locale de chaque visiteur) ;
#    10 min avant l'heure (réglable : 4e argument, de 1 à 120), le serveur refuse les NOUVELLES
#    créations (partage, salon, pièce de salon, inscription au compte, commande de paiement) et
#    le site désactive ces boutons ; ce qui est en cours continue. Sans secret : utilisable
#    sans terminal.
sudo deploy/maintenance.sh annoncer "2026-12-02 06:00" 30
sudo deploy/maintenance.sh etat          # où en est l'annonce (aussi dans etat.sh)
# 2. À l'heure : redémarrer.
sudo reboot
# 3. Se reconnecter en SSH (1 à 3 min ; un seul e-mail « URGENT : le serveur a redémarré » arrive,
#    volume fermé : c'est toi), puis, dans TA fenêtre SSH (jamais dans une session partagée), une seule commande :
#    elle ouvre le volume (cryptsetup demande la phrase de passe, saisie masquée ; le script ne la
#    lit ni ne l'écrit), le monte avec noatime,nodev,nosuid,noexec, remet la version en service
#    (provenance et verrous revérifiés, §3.4, §3.5 ; préproduction comprise) et affiche etat.sh.
cd /opt/shhdrop && sudo deploy/deverrouiller.sh
# 4. Vérifier dans ce qu'il affiche : « Maintenance programmée : faite », conteneurs en bonne
#    santé, certificat, « 2 bis. Enregistrement des commandes verrouillé ».
```

Redémarrage **inattendu** (e-mail « URGENT : le serveur a redémarré » sans maintenance de ta part) : ne déverrouille pas à l'aveugle, lance d'abord la commande de l'e-mail, `sudo /opt/shhdrop/deploy/urgence.sh redemarre` (`urgence.sh volume` fait de même, sans la liste des connexions SSH de la semaine) : contrôle d'intégrité, puis déverrouillage proposé seulement s'il est propre. L'e-mail « volume verrouillé » ne part pas en plus (rappel au plus une fois par jour s'il reste fermé), ni « site hors ligne » dans les 30 min qui suivent le démarrage. **Verrou de compromission** (§4) : compromission présumée notée ou piège ouvert → `deverrouiller.sh`, `urgence.sh volume` et `redemarre` refusent **avant d'ouvrir le volume** (code 2) et renvoient à `urgence.sh integrite` ; une alerte `audit-muet` encore en cours est seulement signalée. Site coupé volontairement, ou alerte `audit-muet` en cours : `deverrouiller.sh` ouvre le volume mais ne remet pas le site en service (`sudo /opt/shhdrop/deploy/urgence.sh remettre`, quand tu le décides).

`deverrouiller.sh` retrouve le volume par son **UUID** (un nom comme `/dev/sdb` peut changer d'un démarrage à l'autre) : `SHH_VOLUME_UUID` dans `deploy/.env` (donné par `sudo blkid -t TYPE=crypto_LUKS`), ou, sans ce réglage, le seul volume LUKS de la machine (il affiche alors l'UUID à recopier). Il refuse de tourner sans terminal. Volume déjà ouvert ou déjà monté : l'étape est sautée. **Copie du dépôt pas sur le commit installé** (par exemple avancée par un `maj.sh` arrêté en route) : le volume s'ouvre, mais le site n'est **pas** remis en service (relancer l'image installée avec la configuration d'une autre version la casse : le 8 décembre, image 1.0.2 relancée en boucle avec la copie de la 1.0.4) ; le script donne les deux suites : installer la version de la copie (`maj.sh <x.y.z> <commit>`), ou remettre la copie sur le commit installé (`git reset --hard <commit installé>`) puis relancer `deverrouiller.sh`. À la main, l'équivalent reste : `sudo cryptsetup open /dev/disk/by-uuid/<UUID> shhdrop`, `sudo mount -o noatime,nodev,nosuid,noexec /dev/mapper/shhdrop /srv/shhdrop`, `sudo deploy/deploy.sh "$(cat deploy/.release)"` (préproduction : `sudo deploy/preprod.sh "$(cat deploy/.release.commit)"`, §15), `sudo deploy/etat.sh`.

**Temps à annoncer, honnêtement** : arrêt et redémarrage de la machine, 1 à 3 min ; **déverrouillage du volume par le propriétaire, l'étape la plus longue** : il faut être devant son ordinateur, se reconnecter et taper la phrase de passe, compter 5 à 15 min selon ta disponibilité (rien ne se fait sans toi) ; réinstallation et contrôle de santé, 2 à 4 min (vérification de la provenance par le réseau, démarrage, contrôle à travers Caddy) ; reprise des salons au démarrage, quelques secondes. **Annoncer 30 min** laisse de la marge ; si l'heure est dépassée, rien ne casse : le bandeau disparaît et les créations rouvrent à la fin annoncée même sans redémarrage (jamais de site fermé sans fin), et l'annonce reste visible dans `etat.sh` et le bilan du lundi (« dépassée »).

**Après** : rien à faire. Le serveur, une fois redémarré, ne refuse plus rien, et efface l'annonce de lui-même quand la durée est passée (`sudo deploy/maintenance.sh annuler` l'efface tout de suite, ou annule une maintenance qui n'aura pas lieu). Une mise à jour (`deploy.sh` avec une nouvelle Release) peut se faire de la même façon : annoncer, puis lancer `deploy.sh` à l'heure (le redémarrage du conteneur compte comme le redémarrage annoncé) ; c'est conseillé quand la mise à jour change un schéma de base (§3.4).

Ce que l'annonce montre au public : la date, l'heure de début et la durée, rien d'autre (route `GET /api/status`, lue au chargement de chaque page puis toutes les 2 à 5 min ; aucune donnée d'utilisateur ; les apps liront la même). Le fichier de l'annonce (`<SHH_DATA_ROOT>/data/maintenance`, une ligne, compte 65532, 0600) est sur le volume chiffré : il survit au redémarrage du conteneur, et le serveur le relit au démarrage. Une annonce illisible est ignorée par le serveur (jamais de créations fermées par erreur) et signalée par `etat.sh`.

## 6. Plan d'incident (§15.5)

En cas de doute sur la sécurité du serveur ou du code, **dans cet ordre** (l'ordre compte : chaque étape garde ce dont la suivante a besoin).

1. **Couper.** Sur le serveur, une seule commande : `sudo /opt/shhdrop/deploy/urgence.sh integrite` (§4, « Commande d'urgence »). En compromission présumée, après « oui », elle coupe le site (Caddy et relais des appels) et gèle les créations. **Note l'heure de la découverte** : les 72 h de la CNIL partent de là (point 3). Si tu ne peux rien faire d'autre (téléphone, peu de temps) : `sudo /opt/shhdrop/deploy/urgence.sh couper`, toujours permis. `sudo /opt/shhdrop/deploy/deploy.sh admin wipe --yes` si nécessaire. Ne redémarre pas, n'efface rien.
2. **Traces et enquête.** La même commande prend les traces (IP comprises, D42-107) et lance l'enquête (`enquete.txt` : depuis quand, encore là ou non, porte d'entrée probable) ; elle affiche le tableau « Accès à changer ». Copie les traces sur ton poste et **vérifie la copie** avec `SHA256SUMS` et l'empreinte reçue par e-mail (§4, « Traces d'incident »), deux copies dont une hors ligne, puis `sudo /opt/shhdrop/deploy/urgence.sh traces effacer`. Si l'enquête dit qu'il est peut-être encore là et que le site n'est pas coupé : `couper` d'abord. **Télécharge aussi tout de suite** les sauvegardes chiffrées d'avant la date d'entrée (point 5) : le stockage ne les garde que 30 jours (§12.4).
3. **CNIL sous 72 h**, si des données personnelles ont pu être touchées (détail plus bas, « Violation de données personnelles ») : n'attends pas la machine neuve, une notification incomplète se complète ensuite.
4. **L'ancienne machine** : une fois les traces copiées, **coupe son réseau** depuis l'espace client de l'hébergeur (pare-feu réseau ou mise hors ligne), puis **garde-la éteinte** pour l'enquête (et une éventuelle plainte). **Ne la réutilise jamais**, même réinstallée par-dessus. Si l'intrus est encore là et que la copie des traces traîne, couper son réseau passe avant. À la fin de la location, demande à l'hébergeur l'effacement sécurisé de ses disques (des traces ont pu être écrites sur le disque système, non chiffré).
5. **Une machine neuve** (nouvelle machine, nouveau volume chiffré, §1 et §2), installée depuis zéro :
   - **bases `comptes.db` et `paiements.db`** : reprends la **sauvegarde d'AVANT la date d'entrée** donnée par l'enquête (« depuis quand » ; au moindre doute, une plus ancienne), **pas la plus récente** : un intrus root a pu écrire dans les bases (ajouter une passkey à un compte, lever un bannissement, ajouter des pass) et dans les sauvegardes faites ensuite. Jamais la base vivante de l'ancienne machine. Choisis la copie d'après sa date d'envoi chez le fournisseur de stockage, pas seulement d'après son nom. Ce choix fait perdre ce qui a changé depuis (§12.5) : écris-le au registre des violations et dans l'avis du point 7. Pour que les comptes supprimés depuis ne reviennent pas, copie aussi, tant que l'ancienne machine est encore allumée, la liste des comptes supprimés sur ton poste (`ssh <toi>@<ancienne> sudo cat /srv/shhdrop/comptes-supprimes/liste > comptes-supprimes.liste`), puis pose-la sur la nouvelle avant `restaurer.sh` (`sudo install -d -m 0700 /srv/shhdrop/comptes-supprimes && sudo install -m 0600 comptes-supprimes.liste /srv/shhdrop/comptes-supprimes/liste`) ; l'intrus a pu la modifier (§12.5, limites) ;
   - **`secrets/` jamais repris** de l'ancienne machine : les secrets sont tirés neufs (`deploy.sh`, `secret.sh`). Seule question à trancher : la **clé du serveur du compte** (§12.2), qui ne peut venir que de ta copie hors ligne. Compte activé, elle est à tenir pour connue de l'attaquant, avec `comptes.db` : il peut alors tester des pseudos un à un. Il ne peut ni ouvrir les coffres, ni se faire passer pour une passkey, ni utiliser une clé de récupération : `v_r` est l'empreinte d'un secret de 128 bits. Elle ne peut pas être changée sans perdre l'unicité des pseudos existants (conception §5.2) : la décision revient au propriétaire, avant de reprendre la base ;
   - **`caddy/` jamais repris** : nouvelles clés TLS, et révoque les anciens certificats ;
   - rien d'autre de l'ancienne machine (ni copie du dépôt, ni `deploy/.env` tel quel : recopie seulement les réglages que tu connais, en les relisant).
6. **Changer TOUS les accès**, depuis un autre poste que celui qui a pu servir de porte : chaque ligne du tableau « Accès à changer » (clés SSH, GitHub, registraire, compte de l'hébergeur, registre d'images, identifiant SMTP des alertes, accès au stockage des sauvegardes, jeton du tableau de bord, phrase du volume chiffré…), **phrase de reconnaissance comprise** : nouvelle phrase sur la machine neuve (`sudo /opt/shhdrop/deploy/urgence.sh phrase`) ; jusque-là, toute alerte est suspecte. Les comptes hors du serveur (GitHub, registraire, hébergeur, OxaPay, SMTP, stockage) : n'attends pas la machine neuve, change-les dès les traces copiées. **OxaPay** (§13) : la clé marchand est sur le serveur, donc à changer ; vérifie toi-même sur ton compte OxaPay qu'**aucune clé de retrait** (payout) n'existe (le serveur n'en a jamais : il ne peut que créer et relire des factures), que la **double authentification** est active et que les retraits ne vont qu'aux adresses d'une **liste blanche**, puis regarde l'historique des retraits.
7. **Publier un avis sur le site.** Pendant ce temps, la vérification horaire du code servi par GitHub (`verifier-site.yml`, §4, « Surveillance ») reste active : un échec dit que le site sert autre chose qu'une Release signée (site coupé : elle échoue aussi, c'est attendu).

**Violation de données personnelles (RGPD art. 33 et 34)** (point 3). Elle est probable dès qu'un tiers a pu lire `comptes.db` (pseudos sous forme d'empreinte, clés publiques des passkeys, `v_r`, coffres chiffrés), `paiements.db` (empreintes des pass, commandes, références des prestataires) ou une de leurs sauvegardes, ou dès que le serveur a été pris (il voit en direct les adresses IP, les pass `P` aux routes du paiement, et peut servir un code du site modifié qui lirait les clés des visiteurs). Les partages et les salons sont chiffrés sur l'appareil : leur seule lecture n'est pas, en soi, une violation à risque, sauf code du site modifié.

- **Notifier la CNIL dans les 72 heures** après en avoir eu connaissance (art. 33), par le téléservice de notification de la CNIL, même incomplet (on complète ensuite). Au-delà de 72 h, dire pourquoi. Pas de notification seulement si la violation n'engendre **aucun risque** pour les personnes (par exemple, seules des données chiffrées illisibles, clés non touchées) : la raison s'écrit au registre.
- **Informer les personnes concernées** quand le risque est **élevé** (art. 34), sans tarder, en termes simples : ce qui s'est passé, ce qui est touché, ce qu'il faut faire (par exemple, ne plus utiliser le site jusqu'à l'avis de fin d'incident, recréer un partage ou un salon, ranger de nouveau son pass). Nous n'avons **ni e-mail ni téléphone** de personne : l'information passe par un **avis sur le site** (page d'accueil, page Sécurité), gardé en ligne aussi longtemps que nécessaire, ce que l'art. 34.3 c permet quand une information individuelle est impossible. Inutile si les données touchées étaient illisibles pour un tiers (art. 34.3 a).
- **Tenir le registre des violations** (art. 33.5), hors du serveur, comme le registre des retraits : modèle `docs/juridique/registre-violations-modele.md`. Toute violation y entre, même sans notification.

## 7. Vérifications après chaque mise en ligne

Depuis un autre poste (`D=shhgone.com`) :

```sh
# 1. En-têtes du serveur Go, une seule fois chacun : 8 lignes attendues.
curl -sSI https://$D/ | grep -iE '^(content-security-policy|strict-transport-security|referrer-policy|x-content-type-options|permissions-policy|cross-origin-opener-policy|cross-origin-resource-policy|cache-control):' | sort | uniq -c

# 2. X-Shh-Client-IP ne se contrefait pas.
#    a) valeur invalide : 200 attendu (Caddy l'a remplacée ; transmise telle quelle, le serveur répondrait 500).
curl -sS -o /dev/null -w '%{http_code}\n' -H 'X-Shh-Client-IP: pas-une-adresse' https://$D/api/captcha
#    b) 1 300 requêtes (20 à la fois) avec 1 300 adresses annoncées : des 429 {"error":"rate"} doivent apparaître
#       (600 requêtes par minute et par adresse réelle, depuis le 7 décembre).
seq 1 1300 | xargs -P 20 -I{} curl -sS -o /dev/null -w '%{http_code}\n' -H "X-Shh-Client-IP: 2001:db8::{}" https://$D/api/shares/meta | sort | uniq -c

# 3. /healthz n'est pas exposé : 404 attendu.
curl -sS -o /dev/null -w '%{http_code}\n' https://$D/healthz

# 4. TLS : échange de clés hybride (OpenSSL 3.5 ou plus), TLS 1.2 refusé, HTTP redirigé (308).
openssl s_client -connect $D:443 -servername $D -groups X25519MLKEM768 </dev/null 2>/dev/null | grep -iE 'group|protocol'
curl -sS --tls-max 1.2 -o /dev/null https://$D/ ; echo "code de sortie $? (attendu : non nul)"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' http://$D/
# www : 308 vers le site, chemin et requête gardés (attendu : « 308 https://$D/a?b=1 »).
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' "https://www.$D/a?b=1"

# 5. DNS.
dig +short CAA $D ; dig +dnssec +short $D | head -n 2
dig +short A www.$D ; dig +short AAAA www.$D   # l'IPv4 et l'IPv6 du serveur
```

Sur le serveur, après avoir visité le site depuis une adresse connue (`MOI=<ton adresse IP>`) :

```sh
# 6. Aucun journal de conteneur, aucune adresse sur disque (rien ne doit s'afficher après « none none »).
docker inspect -f '{{.HostConfig.LogConfig.Type}}' shhdrop-shhdrop-1 shhdrop-caddy-1 | xargs
find /var/lib/docker/containers -name '*-json.log' -size +0
ls /var/log/journal 2>/dev/null
grep -rlaF "$MOI" /var/lib/docker /var/log /srv/shhdrop 2>/dev/null

# 7. Volume : noatime, pas de mémoire d'échange (rien ne doit s'afficher pour swapon).
findmnt -no OPTIONS -T /srv/shhdrop | tr ',' '\n' | grep -x noatime
swapon --show

# 8. Dates des fichiers chiffrés, après avoir créé puis ouvert un partage : accès et
#    modification au 1er janvier 1970.
stat -c '%x | %y | %n' /srv/shhdrop/data/blobs/*
ls -la --time-style=long-iso /srv/shhdrop/data
```

Si le test 4 ne peut pas être fait avec OpenSSL (version trop ancienne), le même contrôle par `shhcheck`, sur le serveur :

```sh
docker run --rm --network host --log-driver none -v /etc/ssl/certs/ca-certificates.crt:/ca.pem:ro -e SSL_CERT_FILE=/ca.pem \
  --entrypoint /shhcheck "ghcr.io/skoow/shhgone@$(cat deploy/.release)" tls 127.0.0.1:443 $D    # « TLS 1.3, X25519MLKEM768 »
```

## 8. Tester le kit

```sh
CADDY=/chemin/vers/caddy deploy/test-proxy.sh     # Caddy 2.10 ou plus, curl 7.83 ou plus, Go, python3, web/dist construit (≈ 2 min 30 : WebSocket gardé 75 s) ; lance aussi test-preprod.sh (barrière, §15)
CADDY=/chemin/vers/caddy deploy/test-preprod.sh   # barrière de préproduction seule (≈ 10 s)
CADDY=/chemin/vers/caddy deploy/test-ws-navigateurs.sh   # WebSocket anonymes dans Chromium et Firefox (Playwright de web/node_modules, node, python3, openssl ; ≈ 1 min) : jamais sur la connexion HTTP/2 ou HTTP/3 de la page ; à refaire à chaque nouvelle version de Caddy ou des navigateurs
make lint-deploy                                  # bash -n, ShellCheck, bancs de l'alerte, des journaux, de l'image et de la provenance (Node exigé), des verrous (git, ssh-keygen ; partie préproduction de preprod.sh en root seulement : sudo deploy/test-verrous.sh) et des outils (test-outils.sh : deploy/.env, secrets ; commandes du quotidien pour de vrai en root seulement, avec python3 : sudo deploy/test-outils.sh), go vet et tests de shhcheck
SHH_IMAGE=shhdrop:ci make test-sortie             # sorties : configuration, puis réseau réel (démon Docker ; code 3 sans démon)
sudo make test-restauration                       # sauvegarde et restauration d'un compte de test, en mémoire (≈ 45 s)
```

Le binaire Caddy à donner est celui de l'image (`/caddy`, compilé depuis `deploy/caddy` depuis le 21 décembre 2026) : `docker create` de l'image puis `docker cp …:/caddy` (ce que fait la CI), ou, sans démon Docker, le même programme compilé depuis `deploy/caddy` (`cd deploy/caddy && CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags='-s -w -buildid=' -o /chemin/vers/caddy .`, chaîne d'outils de son `go.mod`). L'essai long du WebSocket du salon (condition d'activation, §10) : `SALON_GARDE=660` (≈ 14 min en tout).

La CI fait les deux à chaque push : `deploy-lint` (ShellCheck 0.11.0 épinglé), et `repro-docker`, qui construit l'image complète puis lance `test-proxy.sh` avec ses binaires (Caddy compris) et son site.

`test-proxy.sh` est à relancer à chaque changement du `Caddyfile` ou de version de Caddy : c'est le seul test de la ligne dont dépendent les quotas et l'anti-robot.

### Vérification de sécurité hebdomadaire

`.github/workflows/securite.yml` tourne chaque lundi à 04:17 UTC et à la demande (onglet Actions, « Run workflow »). Jobs : `govulncheck ./...` (server/, deploy/shhcheck : relais TURN), failles de Caddy (`govulncheck ./...` dans deploy/caddy), outils épinglés à la main en retard (`deploy/outils-a-jour.sh`, dont gosec et Semgrep), fuzzing, `npm audit --omit=dev --audit-level=moderate` (web/, plus un audit complet informatif qui ne fait pas échouer), `cargo audit --deny warnings` (engine/, mêmes exceptions que la CI : `engine/.cargo/audit.toml`), et, décision du 28 novembre :

- **gosec** v2.30.0 sur `server/` et `deploy/shhcheck`, et **Semgrep OSS** 1.187.0 (règles publiques `semgrep/semgrep-rules` à un commit épinglé, dossiers `go`, `javascript`, `typescript`) sur Go, TypeScript et JavaScript, **sans compte ni envoi de code** (`--metrics=off`, règles lues depuis leur dépôt). Chaque résultat actuel a été relu le 28 novembre (aucun vrai problème) et figure, avec son motif, dans `deploy/analyse/gosec-acceptes.txt` ou `semgrep-acceptes.txt`, une ligne par résultat (règle, fichier, ligne de code : aucune règle coupée partout). **Un résultat nouveau fait échouer le job** (`deploy/analyse-acceptes.sh`) : le corriger avec un test, ou, faux positif, ajouter sa ligne sous le bon motif ;
- **contrôle externe du site** (`site`, si `SHH_SONDE_HOTE` est posée) : ports TCP ouverts attendus seulement (22, 80, 443, 3478 ; 80 et 443 exigés), relais des appels en UDP 3478 (STUN ; un balayage UDP ne prouverait rien), TLS 1.3 avec X25519MLKEM768 (`shhcheck`), TLS 1.2 refusé, HTTP redirigé en 308, les 8 en-têtes de sécurité une fois chacun (HSTS long, `nosniff`, CSP sans `unsafe-inline` ni `*`). En préproduction, les en-têtes du serveur sont derrière la barrière : non vérifiés, et c'est dit (aucun jeton dans la CI). La version servie = la version signée est déjà vérifiée toutes les heures par `verifier-site.yml`, et la réponse du site toutes les 15 min par `sonde.yml` : rien de refait. IPv4 seulement.

Aucun secret. Le résultat de chaque job est aussi repris dans le bilan du lundi du serveur (jeton GitHub en lecture seule, §4).

Un job rouge = une faille connue : GitHub envoie un e-mail d'échec au propriétaire (vérifier que les notifications Actions sont actives pour le dépôt). Pas d'issue automatique. Marche à suivre : lire le journal du job, mettre la dépendance à jour (tests), ou noter l'exception et sa date de réexamen (jamais d'ignore silencieux). Si GitHub n'a lancé aucune exécution pendant 60 jours sans activité sur le dépôt, il désactive les workflows planifiés : les réactiver dans l'onglet Actions.

## 9. Ce que ce kit ne fait pas

- **Démarches légales (§17)** : avis d'un juriste sur la conservation des données d'identification (LCEN, décret 2021-1362, en conflit avec « aucune adresse IP enregistrée »), point de contact DSA, déclaration ANSSI, mentions légales, CGU. Rien n'ouvre au public avant.
- **Provenance du code (§28.7)** : en place, `release.yml` signe le manifeste du site (cosign sans clé), `deploy.sh` refuse une image dont le site n'est pas celui d'un manifeste signé et vérifie le site servi à travers Caddy (§3), une surveillance horaire compare le site en ligne aux derniers manifestes signés (`.github/workflows/verifier-site.yml`, §4), les verrous de mise en ligne V1 à V3 s'appliquent (§3.5 : commits signés par une clé autorisée, aucune histoire réécrite, commit confirmé par le propriétaire), et l'image est construite par `release.yml` sur deux machines (même empreinte exigée, `deploy/construire-image.sh`), publiée sur `ghcr.io/skoow/shhgone`, signée sans clé, liée au manifeste par `image.json` signé ; `deploy.sh` vérifie tout cela avant de la télécharger (§3.2). **Reste** : (0) V4, la clé du propriétaire (la clé de développement est partagée par l'environnement de développement, §3.5) ; (1) la protection des étiquettes `web-v*` (règle du dépôt, création réservée au propriétaire) est à faire par le propriétaire ; (2) la vérification ne protège pas une victime ciblée par un serveur compromis (spec §28.8) ; (3) `verify-site.mjs` ne contrôle pas les en-têtes (CSP…) ; (4) la démo (GitHub Pages) n'est pas signée (Q-C3).
- **Déverrouillage (§22)** : `deploy/deverrouiller.sh` (§5 ; la phrase de passe ne se tape que dans ta fenêtre SSH). Redémarrage demandé par une mise à jour : dit dans le bilan du lundi seulement (« À prévoir », sans e-mail).
- **Dates et tailles des fichiers**. Les dates de contenu et d'accès sont au 1er janvier 1970 ; la date de changement d'inode (`ctime`) de tous les fichiers est ramenée, une fois par minute, à l'heure de ce passage. Restent lisibles par qui lit le disque déverrouillé : la **date de création** (`btime`, sur ext4) de chaque fichier de partage, de pièce et de conversation, qu'aucun appel système ne permet de changer, donc l'heure de création de chaque partage vivant et du premier message de chaque salon ; pendant une minute au plus, le `ctime` d'un fichier qui vient d'être écrit ; la taille d'une conversation, par paliers de 64 messages (plus le nombre exact) ; l'ordre de création (numéros d'inode). Le dossier de données lui-même, `frozen`, `kill/`, `kill.key`, `shares.db`, `shares.db-wal` et `shares.db-shm` ont leurs dates de contenu et d'accès remises à l'epoch à chaque passage du janitor (une fois par minute) et leur `ctime` ramené à l'heure de ce passage : l'heure du dernier gel, dégel, destruction par l'administrateur ou écriture en base ne se lit plus qu'à la minute près ; un gel et un dégel remettent aussi les dates aussitôt. Restent : la **date de création de `frozen`**, qui donne l'heure du gel en cours tant qu'il dure, et celle de `kill/`, créé au premier passage du serveur (heure du démarrage, sans rapport avec une destruction). Seuls le volume chiffré et l'absence d'instantanés les protègent.
- **Sauvegardes** : aucune pour les partages et les salons, et c'est voulu. La spécification les interdit pour les données (§9.2 : « aucune sauvegarde de ce dossier ») : des partages chiffrés qui vivent 24 h n'ont rien à restaurer, et une sauvegarde garderait ce qui doit disparaître. **Seules exceptions : `comptes.db` (compte activé) et `paiements.db` (paiement activé)**, chiffrées chaque jour (§12.4 ; conception du compte §21.13 ; conception du paiement §5.1 : perdre `paiements.db` rendrait inutilisables les pass payés). À sauvegarder ailleurs que sur le serveur : `deploy/.env` et la phrase du volume, plus, compte activé, la **clé du serveur** (§12.2), chacun à part. `deploy/.env` ne contient aucun secret qui ouvre quoi que ce soit : avec le tableau de bord, seulement l'**empreinte** du jeton (§4), qui ne permet pas de le retrouver ; le jeton lui-même se garde dans le gestionnaire de mots de passe de l'exploitant, jamais avec cette sauvegarde. Un `SHH_ADMIN_TOKEN` en clair n'y a pas sa place (le serveur refuse de démarrer avec lui, §4). Le dossier `caddy/` se recrée seul (nouveau certificat).
- **Durcissement de la machine** : les réglages du §1 (journald, pare-feu, SSH, mises à jour) sont posés par `preparer-machine.sh`, qui dit ce qui reste à faire à la main ; `deploy.sh` ne pose lui-même que la surveillance (§4, « Intégrité du serveur » : AIDE, minuteurs de l'alerte, de la purge du journal et de l'intégrité, service des pièges, `auditd` en mémoire, alerte SSH, SFTP coupé ; les pièges eux-mêmes se posent par `urgence.sh pieges poser`). `deploy.sh` en vérifie une partie et refuse d'installer sinon : `noatime`, la mémoire d'échange, Caddy non root, et les journaux (aucun syslog, journald en mémoire une heure au plus, `sshd` en `LogLevel QUIET` sans mot de passe, `ufw logging off`, suivi des connexions à 30 min ; `journaux.sh`), registres des connexions vers `/dev/null` et minuteur de purge du journal (§1). Ne sont pas vérifiés : le pare-feu lui-même, les mises à jour automatiques, l'heure.
- **Hébergeur** : il voit les adresses IP et peut lire la mémoire de la machine. Hors de portée (§18.3).
- **Promesse publique pendant un incident** (conception `2026-12-08-alertes-urgence-design.md` §10 bis, risque juridique moyen accepté par le propriétaire le 8 décembre 2026) : les textes publics du site disent toujours « aucune adresse IP enregistrée » ; pendant une compromission présumée, les traces d'incident (§4, « Commande d'urgence ») en gardent, 6 mois au plus (jusqu'à la fin de la procédure en cas de plainte, D42-110), et la phrase devient inexacte. Le registre des traitements le dit (non publié).
- **Caddy non root, par un réglage global de la machine** : Caddy tourne sous le compte 65532, sans aucune capacité, sous `no-new-privileges`, avec un système de fichiers en lecture seule ; il écoute sur 80 et 443 grâce à `net.ipv4.ip_unprivileged_port_start=80` (§1 ; essayé avec l'image officielle de Caddy, utilisée jusqu'au 21 décembre 2026 : sans ce réglage, refus « permission denied »). Le binaire `/caddy` de notre image n'a aucune capacité de fichier (celle du binaire officiel, `cap_net_bind_service=+p`, ne servait déjà pas : `no-new-privileges` fait ignorer les capacités de fichier). Contrepartie : le réglage vaut pour toute la machine (`network_mode: host` interdit de le poser pour le seul conteneur), et tout processus de la machine pourrait prendre 80 ou 443 pendant un redémarrage de Caddy.
- **Confiance accordée à `X-Shh-Client-IP`** : le serveur Go croit cet en-tête, qui donne l'adresse du client pour les limites, de la seule passerelle `172.30.53.1/32` (`SHH_TRUSTED_PROXY`, `compose.yaml`), c'est-à-dire de la machine où Caddy écoute. **Tout processus de la machine** peut donc joindre `172.30.53.2:8080` et annoncer l'adresse qu'il veut : il contourne toutes les limites par adresse (quotas, places, salons). C'est accepté : la machine ne doit faire tourner que `sshd`, Docker, Caddy et le serveur, et un accès à la machine donne déjà bien plus (mémoire, volume déverrouillé). Caddy, lui, remplace toujours l'en-tête par l'adresse du pair TCP (`header_up X-Shh-Client-IP {remote_host}`, contrôlé par `test-proxy.sh`) ; un pair qui n'est pas la passerelle reçoit 500 (échec fermé).
- **Envoi complet à travers Caddy** : `test-proxy.sh` prouve le relais (`/api/captcha`, corps d'un segment, en-têtes, octets), pas la création puis l'ouverture d'un partage par un navigateur. À faire à la main après la première installation (tests manuels de la §14).
- **WebSocket du salon** : `test-proxy.sh` le garde ouvert 75 s à travers Caddy, en HTTP/1.1. Le WebSocket par HTTP/2 (RFC 8441) est désactivé (`GODEBUG` de `compose.yaml`, contrôlé par `test-preprod.sh`) ; l'essai court ne dépasse pas les délais de Caddy : la première coupure possible est à **5 min** (`read_body 5m`). L'essai long se lance avec `SALON_GARDE=660`. Conditions bloquantes d'activation : §10.

## 10. Salon (activé)

Le salon (spécification §39 et `docs/conception/specs/2026-11-11-salon-v3-design.md`) est **activé et ouvert au public dès le premier déploiement** (le compte, ouvert en même temps, l'exige) : `compose.yaml` pose `SHH_SALONS: "1"`. **Risque assumé** : ouverture sans l'avis du juriste sur l'hébergement des conversations chiffrées (Q-SAL8, §39.7) et sans le passage manuel sur appareils réels. Le couper : `SHH_SALONS: "0"` (et `SHH_COMPTES: "0"`, qui l'exige). Avec `SHH_SALONS=0`, aucune route `/api/rooms/*` n'existe (même réponse 404 qu'une route inconnue).

Variables :

| Variable | Valeur | Rôle |
|---|---|---|
| `SHH_SALONS` | `0` (défaut) ou `1` | active les routes du salon et son WebSocket |
| `SHH_ORIGIN` | `https://${SHH_DOMAIN}` (posée par `compose.yaml`) | origine publique du site, comparée **exactement** à l'en-tête `Origin` du WebSocket et copiée dans la CSP (`connect-src … wss://hôte`). Obligatoire avec `SHH_SALONS=1`. Forme exigée : `https://hôte[:port]` en minuscules, sans chemin ni barre finale, port par défaut omis ; `http://` seulement pour `localhost` ou `127.0.0.0/8` ; IPv6 refusé, `http://[::1]` compris (la CSP ne l'accepte pas) |
| `SHH_SALONS_MAX` | 1 à 10 000, défaut 1 000 (D42-90), **ramené à ce que la mémoire porte** quand la variable n'est pas réglée (`config.SalonsPossibles` : 1 474 au plus avec la mémoire de `compose.yaml`) ; réglée, prise telle quelle et refusée au démarrage si la mémoire ne la porte pas | salons vivants au plus ; **50 proposé pour un usage personnel** (`deploy/.env`) ; au pire 2 Go de pièces par salon : avec 1 000 salons, c'est `SHH_STORAGE_MAX` qui borne le disque (plus de pièce ni de nouveau salon au-delà) |
| `SHH_SALONS_CLE_FILE` | `/run/secrets/shh_salons_cle` (posée par `compose.yaml`) | clé maîtresse des **salons persistants** (32 octets, compte 65532, 0400), tirée par `deploy.sh` à la première installation (`secrets_auto`, rien à taper) ; vide : aucun salon n'est repris après un redémarrage |

À savoir avant d'activer :

- **Conditions d'activation** (le salon est ouvert sans attendre la première, risque assumé ; les deux essais restent à passer et à refaire à chaque changement de Caddy) : (1) l'avis du juriste (Q-SAL8) ; (2) un **essai long** du WebSocket à travers Caddy, au-delà de la première coupure possible à 5 min (`read_body 5m`) : `SALON_GARDE=660 CADDY=… make test-proxy`, réussi avec le Caddy de l'image officielle 2.11.9 (à refaire avec `/caddy` de notre image) ; (3) un **essai dans WebKit et dans Chromium à travers Caddy en HTTP/2**, mise à niveau par la RFC 8441 comprise (parcours complet du salon). Spec v3 §3.6.1.

- **`SHH_ORIGIN` est vérifiée même salon coupé** : une valeur refusée empêche le serveur de démarrer **et** fait échouer `shhdrop admin` (`deploy.sh admin …`), qui lit la même configuration. Corriger `SHH_DOMAIN` (minuscules) d'abord.
- **Schéma de base 2 sans retour arrière** : le premier démarrage d'une version qui contient le salon ajoute les tables `salons` et `salon_pieces` (schéma 2), **même avec `SHH_SALONS=0`**. Une image plus ancienne refuse ensuite cette base : `deploy.sh rollback` vers une version d'avant le salon ne marche plus sans effacer la base (`admin wipe --yes`, partages perdus). Le schéma 2 n'a jamais été publié avant sa forme finale (colonne `rotation_r` comprise) : une base de développement créée par une version intermédiaire est à effacer, pas à reprendre.
- **Disque** : une conversation est écrite chiffrée sur le disque (`data/salons/`, seconde couche AES-256-GCM dont la clé ne vit qu'en mémoire tant que le serveur tourne), les pièces dans `data/salon-pieces/`. Une création de salon exige 2 Gio libres sous `SHH_STORAGE_MAX` (sinon 503) ; ce qui s'efface (24 h, lecture, retrait) est écrasé puis **rendu** (emplacement réutilisé, fichier réduit), si bien que le disque d'une conversation est borné par la cadence des trames (**1 trame par seconde et par siège** en régime établi, après une rafale de 60 ; plus de plafond de trames par salon depuis le 7 décembre, décision du propriétaire) et par `SHH_STORAGE_MAX`, plus au plus 2 Gio de **fichiers** par salon (budget du salon ; effacés à 24 h au plus ; au-delà, `409 budget`) ; les fichiers de tous les salons d'un compte tiennent en plus dans son **budget de fichiers** (Gratuit 2 Gio, Plus 6 Gio, Pro 10 Gio, d'après l'offre du moment ; au-delà, `409 budget_compte`, rien n'est effacé ; la place revient quand les fichiers s'effacent ; spécification du salon v3 §21). **Messages et vocaux sans limite** (décision du propriétaire du 6 décembre) : un vocal ne compte dans aucun budget et n'est pas cadencé ; seuls l'arrêtent sa durée (10 min au plus), la cadence de 1 trame par seconde et par siège et `SHH_STORAGE_MAX`. Les vocaux s'effacent à 24 h au plus, mais un membre qui en envoie sans arrêt peut remplir le disque jusqu'à `SHH_STORAGE_MAX` (une voix réelle, environ 3 000 o par seconde, fait ≈ 260 Mo par jour et par siège ; un robot peut aller bien plus vite) : **`SHH_STORAGE_MAX` est la seule protection du disque contre les vocaux** ; le régler sous la place réellement libre. Les fichiers d'un compte Pro tiennent dans 10 Gio ; les salons sans compte (`SHH_COMPTES=0`) n'ont pas de budget de compte (2 Gio de fichiers par salon) ; les conversations ne sont bornées que par la cadence et `SHH_STORAGE_MAX`.
- **À la fin d'un salon, la clé de la seconde couche est oubliée** (plus référencée par le serveur, tableau mis à zéro), **pas effacée de la mémoire** au sens strict : Go ne permet pas d'effacer la clé étendue gardée par AES ni d'éventuelles copies du ramasse-miettes. En marche, elle n'est jamais écrite sur disque ; seul un arrêt propre l'y range, enveloppée (salons persistants, ci-dessous).
- **Salons persistants (25 et 26 novembre) : un redémarrage du serveur, propre (mise à jour) ou brutal (panne, manque de mémoire, coupure de courant, `kill -9`), garde les salons ouverts.** En marche, chaque salon ouvert a une ligne dans `shares.db` (tables `salons_reprise` et `salons_reprise_blocs`) : la clé de sa conversation **enveloppée** par la clé maîtresse `shh_salons_cle` (AES-256-GCM), et son état (sièges, empreintes des jetons, annonces, index des messages, pièces prêtes) chiffré sous la clé de la conversation, par blocs. Elle est écrite avant la réponse à chaque entrée, départ, exclusion, retrait, renouvellement et ouverture des appels, et au plus une seconde après tout autre changement (messages, lectures, effacements), après un `fsync` du fichier de conversation. Au démarrage, avant l'écoute, les lignes sont relues, les salons repris puis leurs lignes récrites ; les lignes des salons échus ou détruits sont réécrites de zéros puis supprimées (et le WAL vidé). Les pages ouvertes se reconnectent d'elles-mêmes et continuent dans le même groupe, les absents rattrapent l'historique. Ne sont pas repris : présences (tous hors ligne jusqu'à leur retour), limites de débit (remises à neuf), places anti-abus par bloc d'adresses. Les pièces encore en envoi sont reprises depuis D42-32 : chaque segment acquitté est synchronisé sur le disque et noté dans `salon_pieces.segments_mask` avant l'accusé, la pièce est dans l'état rangé avant la réponse de sa création, et la page reprend l'envoi au premier segment non acquitté (jeton d'envoi neuf par `POST /api/rooms/attachments/resume`, jeton de membre). **Après un arrêt brutal**, en plus : les messages, lectures et effacements de la dernière seconde au plus (les pages qui les ont vus les gardent ; un membre qui a vu un changement de groupe perdu se remet à niveau seul) ; aucun numéro de message n'est redonné, aucun exclu ne revient, aucun message retiré ne revient. Coût disque : environ 10 à 20 Ko écrits (plus le WAL) par seconde et par salon actif, rien pour un salon calme. Un salon échu pendant l'arrêt est effacé au démarrage.
- **Ce que change la persistance pour qui lit le disque** : la clé enveloppée de chaque conversation ouverte est **en permanence** dans `shares.db`, et la clé maîtresse sur le même volume chiffré (LUKS) : qui a le volume ouvert (serveur en marche ou arrêté) a les deux, donc la seconde couche ôtée et l'état des salons ouverts : nombre de sièges, rangs, heures de réception à la milliseconde, siège de chaque message, règles d'effacement, empreintes des jetons ; jamais le contenu, qui reste chiffré de bout en bout par MLS (le serveur n'en a pas la clé). C'est ce que le serveur sait déjà en mémoire. La clé maîtresse n'est ni dans la base ni dans les sauvegardes : une copie de `shares.db` seule ne donne rien de plus. Perdre `shh_salons_cle` ne perd que les salons ouverts (repli : `rejoindre`, refondation du groupe par le créateur) : il n'y a rien à en garder hors ligne.
- **Destruction** (en marche, ou pendant l'arrêt par `shhdrop admin destroy`, `wipe`) : la ligne de reprise (enveloppe et blocs compris) est réécrite de zéros puis supprimée, et le fichier de conversation effacé ; rien n'est repris.
- **Retour arrière** : la mise à jour du 26 novembre passe `shares.db` au schéma 5 (comptes sur mesure retirés, table `salons_reprise_blocs`), celle du 28 novembre au schéma 6 (D42-31), puis au schéma 7 (D42-32 : têtes des salons avec les pièces en envoi), celle du 5 décembre au schéma 8 (D42-102 : salons de 20 places, CHECK de `salons.max_members` à 2..20, têtes de reprise de version 4), puis au schéma 9 (6 décembre : table `fins_partages` sans la contrainte du jour, causes de fin effacées à l'heure exacte de l'échéance) ; une image plus ancienne refuse alors de démarrer (`base créée par une version plus récente`). Le retour arrière automatique d'une installation ratée remet la copie des bases prise juste avant (§3.4) ; un `deploy.sh rollback` lancé plus tard vers une image d'avant n'est possible qu'en effaçant `shares.db` (partages et salons en cours perdus ; les comptes et paiements, dans leurs propres bases, ne sont pas touchés). Les lignes écrites à l'arrêt propre par l'image du 25 novembre (fichiers `<id>.r`) sont reprises une fois, à la mise à jour.
- **Le redémarrage ou la recréation du conteneur Caddy (après un changement du `Caddyfile` ; `caddy reload` n'est pas possible, l'API d'administration étant coupée, `admin off`) et toute mise à jour du serveur coupent les WebSocket ouverts.** Les pages du salon se reconnectent d'elles-mêmes (reconnexion automatique, avec rattrapage des messages manqués).
- **Caddy garde l'en-tête `Origin`** et laisse passer la mise à niveau WebSocket (§36 S2) : `test-proxy.sh` (section 7) le prouve, et une ligne `header_up -Origin` ferait échouer le test.
- **Signalements** : « Quitter et signaler » (`POST /api/rooms/report`) et « Détruire et signaler » comptent dans le même entier horaire que les partages (`reports_alert` de `shhcheck health`). `admin destroy -` accepte aussi un lien de salon `#c…`.
- **Paniques de l'entretien** : une panique dans la passe d'entretien du salon (chaque seconde) est récupérée sans aucune sortie (ni journal ni stderr : un message pourrait citer un identifiant), et l'entretien repart à la seconde suivante. Elles ne sont comptées que dans un entier en mémoire (`Manager.PaniquesTick`, sans identifiant), lu par les tests ; `shhdrop admin`, qui tourne hors du serveur, ne le voit pas, et `/api/health` ne l'expose pas. Symptôme à surveiller à la place : des salons échus qui ne disparaissent pas.
- **Adresses IP** : le serveur n'en garde aucune pour le salon ; seules les limites en mémoire en tiennent compte (empreintes HMAC à clé du jour ou du processus, jamais l'adresse ; §9.5).

## 11. Capacité du serveur

Aucune limite de capacité n'est fixée en dur : chaque valeur se règle dans `deploy/.env` ; laissée vide, elle est **calculée au démarrage** d'après `GOMEMLIMIT` (tiré lui-même de la mémoire de la machine par `commun.sh`, D42-51) et la limite de descripteurs (`ulimits.nofile`, 65 536 dans `compose.yaml`). Les limites anti-abus **par personne** (créations, octets par jour, places par connexion et par /48, requêtes par minute) ne changent pas et ne se règlent pas ici.

| Variable | Rôle | Valeur calculée | Exemple : `GOMEMLIMIT` de 3 600 Mio, 65 536 descripteurs |
|---|---|---|---|
| `SHH_UPLOADS_MAX` | envois de segments simultanés (partages et pièces) | 30 % de `GOMEMLIMIT` ÷ 4 Mio (corps gardé en mémoire), au moins 8 ; 64 sans `GOMEMLIMIT`. Une valeur réglée au-delà de ce budget empêche le serveur de démarrer (message `SHH_UPLOADS_MAX=… : … au plus …`) | 270 |
| `SHH_DOWNLOADS_MAX` | lectures de segments simultanées | 10 % de `GOMEMLIMIT` ÷ 256 Kio (tampon), au moins 16 ; 256 sans `GOMEMLIMIT`. Une valeur réglée au-delà de ce budget empêche le serveur de démarrer | 1 440 |
| `SHH_WATCH_MAX` | surveillances tenues (`/api/shares/watch`) ; « Mes partages » (`/api/manage/watch`) a en plus sa propre réserve, du quart de cette valeur | autant que de lectures | 1 440 (+ 360) |
| `SHH_WS_MAX` | WebSocket du salon ouverts | 10 % de `GOMEMLIMIT` ÷ 64 Kio (un lot de rattrapage tenu par un client qui ne lit plus, et la marge de la connexion), au moins 16, au plus 2 000 ; 2 000 sans `GOMEMLIMIT`. Une valeur réglée au-delà de ce budget empêche le serveur de démarrer (message `SHH_WS_MAX=… : … au plus …`) | 2 000 |
| `SHH_SALON_FRAMES_TOTAL` | trames non volatiles rangées au plus **en mémoire, tous salons confondus** ; au-delà, `0x0C` quel que soit le salon. Vrai garde-fou de la mémoire du salon | 10 % de `GOMEMLIMIT` ÷ 64 o la trame, au moins 1 000 ; 1 000 000 sans `GOMEMLIMIT` | ≈ 5 898 240 |
| `SHH_DISK_OPS_MAX` | appels système de fichiers simultanés (partages et pièces) ; au-delà, ils attendent leur tour. Les fichiers de conversation du salon ont deux bornes à part, chacune du quart de cette valeur : une pour les écritures, une pour les lectures | 64 (conversations : 16 + 16) | 64 (16 + 16) |

**Sortie par partage** : `SHH_SHARE_EGRESS_MAX`, en octets, **250 Gio par défaut** (268 435 456 000), au moins 32 Gio (un téléchargement complet du plus grand partage payant, 20 Go). Un partage, toutes ouvertures confondues, ne sert pas plus que ce plafond ; ensuite le serveur refuse ses segments (403 `egress_limit`) et toute nouvelle ouverture dont le téléchargement complet ne tiendrait plus (403 `egress_limit`, sans consommer d'ouverture ni d'essai ; seulement après le bon mot de passe). Le compteur est la somme des octets lus par les ouvertures du partage, rangée chaque seconde dans `shares_ouvertures.lus` (D42-31 ; aucune adresse) : un redémarrage ne le remet plus à zéro (au pire, la dernière seconde de lecture est oubliée, en faveur du lecteur), et les lecteurs reprennent leur ouverture sans en consommer une nouvelle. Un partage gratuit (2 Go) ou Plus (10 Go), à 10 ouvertures, ne l'atteint qu'en relisant beaucoup ; un Pro de 20 Go sert environ 12 téléchargements complets. Baisser la valeur réduit la facture de sortie au pire. Spec §38.6, §38.8.1.

**Part gratuite du stockage** (D42-104) : `SHH_GRATUIT_PART`, en pour cent de `SHH_STORAGE_MAX`, **50 par défaut**, de 10 à 90 (toute autre valeur empêche le démarrage). Ensemble, les partages gratuits n'occupent pas plus que cette part ; au-delà, une création ou un agrandissement gratuit est refusé (503 `gratuit_sature`, « Service gratuit très demandé, réessayez plus tard. ») et les partages payants restent servis par la place restante. Le serveur ne garde la formule d'aucun partage en clair : la place des partages gratuits est comptée **en mémoire seulement**, par id interne (jamais d'adresse), et oubliée à l'effacement du partage ou au plus tard 36 h 30 après sa création (fenêtre d'envoi, durée de 24 h, purge). Après un redémarrage, tout partage finalisé dont l'échéance tombe dans les 24 h (il pourrait être gratuit) est compté comme gratuit jusqu'à sa fin ; les envois repris le sont de nouveau. Les pièces jointes des salons, gratuits comme payants, n'entrent pas dans cette part (elles restent bornées par `SHH_STORAGE_MAX` et par les limites du salon). Par personne, le gratuit est aussi borné à 4 Gio par jour et par connexion (12 Gio par réseau /48), remis à zéro à minuit à Paris, en mémoire seulement.

**Débit par expéditeur** : `SHH_SEGMENTS_PER_MIN` (1 500 par défaut) est la seule limite par personne réglable ici : requêtes de segments de 4 Mio par minute et par connexion (10 fois plus par /48), soit environ 840 Mbit/s par expéditeur. La baisser protège la bande passante de la machine ; la monter ne sert qu'au-delà de 1 Gbit/s.

`SHH_DISK_OPS_MAX` borne les fils du système bloqués sur le disque : 1,5 fois sa valeur au pire (partages et pièces, plus les écritures et les lectures des conversations ; 96 fils par défaut), quel que soit le nombre de connexions (`SHH_WS_MAX` ne compte pas : les lectures du rattrapage attendent leur tour). **Contrôle au démarrage** : si ce total dépasse la moitié de `pids_limit` (lu dans `/sys/fs/cgroup/pids.max` ; 1 024 dans `compose.yaml`), le serveur refuse de démarrer (message `… plus de la moitié de pids_limit`) : baisser `SHH_DISK_OPS_MAX` ou relever `pids_limit`. Chaque autre catégorie a au plus `nofile / 8` places (une lecture ou un envoi tient 2 descripteurs) ; une valeur réglée au-delà empêche le serveur de démarrer (message `… dépasse la limite de descripteurs`), au lieu de le faire tomber sous la charge.

**Règle de sûreté** : ne monter `SHH_UPLOADS_MAX` qu'avec la mémoire. Chaque envoi garde 4 Mio, que le ramasse-miettes peut doubler : au-delà de `mem_limit`, le noyau tue le serveur (envois en cours perdus). La mémoire suit la machine (D42-51, §1) : `mem_limit` et `GOMEMLIMIT` (90 %) sont recalculés à chaque lancement, et les places avec eux ; une machine plus grosse suffit, rien n'est à régler à la main.

**Mémoire de la messagerie** : les messages en attente d'écriture vers les WebSocket des boîtes tiennent, toutes connexions confondues, dans 10 % de `GOMEMLIMIT` (64 Mio sans lui). Au-delà, une trame volatile est perdue et un abonné repasse au rattrapage ; chaque connexion garde 8 Kio. Rien n'est à régler. **Limite** : les 10 000 places de WebSocket des boîtes, elles, ne suivent pas la mémoire de la machine.

**Mémoire du salon** : l'index des trames en mémoire est borné **globalement** par `SHH_SALON_FRAMES_TOTAL` (calé sur `GOMEMLIMIT`), tous salons confondus (plus de plafond par salon depuis le 7 décembre : `SHH_SALON_FRAMES_MAX` est retiré, une valeur restée dans `deploy/.env` est ignorée). Monter `SHH_SALONS_MAX` ne peut donc plus faire tuer le serveur faute de mémoire : au pire, des salons reçoivent `0x0C` « plein » plus tôt. **Part de chaque salon** : la moitié de ce plafond est réservée à parts égales entre les `SHH_SALONS_MAX` salons possibles (2 949 trames par salon avec 3 600 Mio et 1 000 salons ; plus sur une machine plus grosse) ; un salon n'est jamais refusé sous sa part, quoi que fassent les autres ; l'autre moitié est un pot commun. **Limite connue du pot commun** (aggravée le 7 décembre, plafond par salon retiré, décision du propriétaire) : un salon n'a plus de plafond dans le pot ; **un seul bloc /48** (ou une adresse IPv4) au débit permis (4 800 trames par minute, soit 80 par seconde, sur 4 de ses 5 salons à 20 sièges) le vide en **environ 10 h** (≈ 2,9 millions de trames avec 3 600 Mio), les trames restant vivantes jusqu'à leur effacement (24 h au plus). Les autres salons retombent alors à leur part (2 949 trames depuis leur dernier renouvellement, **trames effacées comprises** : l'index ne rétrécit pas tant que le salon vit), qu'un salon de 10 membres au débit permis épuise dans sa première rafale ; ils reçoivent `0x0C` « plein » jusqu'à la fin ou au renouvellement des salons pleins. Aucune correction simple et sûre n'existe dans le code actuel : retirer de l'index les trames effacées changerait le rattrapage, et borner la part d'un bloc dans le pot demande un compte par bloc tenu sous les verrous de chaque salon. Limite assumée, à reporter dans la spécification (§18). Parades d'exploitation : `SHH_SALONS_MAX` plus bas (part plus grande) ou `GOMEMLIMIT` plus haut. Le journal des annonces de chaque salon (256 Kio au pire) est hors de ce plafond : c'est le contrôle de démarrage de `SHH_SALONS_MAX` qui le borne (§1). Comme pour les envois, c'est `GOMEMLIMIT` qui fait monter ce plafond avec la machine.

**Part équitable** : en plus de ses propres limites, une connexion ou un bloc /48 (une adresse en IPv4) prend au plus **1/8** de chaque plafond global, et le **dernier quart** des places (envois, lectures, surveillances, WebSocket, salons) ne va qu'à un bloc qui n'en tient aucune. Le **dernier huitième du stockage** ne va qu'à une adresse qui n'a rien créé ni envoyé aujourd'hui (UTC) ; un agrandissement et une pièce du salon n'y entrent jamais ; une adresse ne réserve pas plus de `SHH_STORAGE_MAX / 8` octets par jour. Un salon où personne n'est entré est effacé 15 min après sa création. Adresses IPv4 nécessaires pour tout prendre, avec `compose.yaml` : envois 23, lectures 107, stockage environ 43. Ces seuils restent atteignables par un attaquant qui dispose de beaucoup d'adresses : ce sont des limites assumées, à reporter dans la spécification (§18).

**Calcul des jetons payants (D42-97, D42-103)** : un jeton vaut 10 Mo envoyés ; chaque jeton émis coûte une signature RSA aveugle, mesurée à **2,7 ms** de calcul (0,05 ms pour vérifier un jeton dépensé). Une demande d'émission porte au plus 100 jetons (environ 0,3 s, signée avant toute transaction). Au pire, par pass et par mois : Plus 15 360 jetons (150 Go), environ 41 s de calcul ; Pro 30 720 jetons (300 Go), environ 1 min 50 s. Par jour, un pass reçoit au plus un dixième de son mois (Plus 1 536, Pro 3 072 jetons, soit 4 s et 8 s de calcul). Un partage Pro de 20 Go demande 2 048 jetons, environ 7 s de calcul réparties sur l'envoi. Rien à régler : ces bornes sont dans le code (`server/internal/paiement/jetons.go`). Si de nombreux pass Pro envoient en même temps, c'est le processeur qu'il faut surveiller, pas la mémoire.

## 12. Compte par passkey : clé du serveur, sauvegarde

Le compte est **activé** et fonctionne **sans e-mail** : une passkey et une clé de récupération (conception `docs/conception/specs/2026-11-22-compte-passkey-design.md`, qui remplace la partie e-mail de `2026-11-14-compte-email-design.md`). `compose.yaml` pose `SHH_COMPTES: "1"`, et le site de l'image est construit avec le compte (`deploy/Dockerfile`, `SHH_SITE_COMPTES=1`, `check-dist.mjs --comptes`).

**Ouvert au public dès le premier déploiement.** **Risque assumé** : ni l'avis du juriste sur la conservation des données de création de compte (LCEN et décret 2021-1362 ; conception §12), ni le passage manuel sur appareils réels (conception par passkey §14) n'ont été faits avant l'ouverture.

Avec `SHH_COMPTES: "0"` : aucune route `/api/account/*` et aucun fichier lu dans `secrets/` pour le compte.

### 12.1 Aucune sortie SMTP

Le serveur Go reste sur le réseau Docker `interne` (`internal: true`), **sans aucune route vers Internet**. Il n'envoie aucun e-mail : ni relais SMTP, ni profil Compose `comptes`, ni variable d'envoi. Sa seule sortie est celle du paiement par OxaPay, à travers son relais, clé posée (§13.1).

Garde-fous :
- le serveur refuse de démarrer si une ancienne variable `SHH_SMTP_*` ou `SHH_MAIL_FROM` est encore posée ;
- `deploy.sh` refuse ces variables dans `deploy/.env` ;
- `deploy.sh` refuse aussi un fichier `secrets/shh_smtp_mdp` resté en place : l'effacer avec `shred -u`, puis révoquer le mot de passe chez l'ancien fournisseur.

Tests :
- `make test-sortie` : configuration résolue (aucun relais SMTP, serveur sur `interne` seul, relais d'OxaPay seul sur « sortie ») ; avec un démon Docker, Internet injoignable depuis le serveur hors du relais (`shhcheck joindre`) ;
- `make lint-deploy` : tests du relais de sortie et de `shhcheck joindre`.

**Nom du site.** Le `rp.id` des passkeys découle de `SHH_ORIGIN`. Une passkey créée pour un nom ne marche jamais pour un autre, et changer de domaine perdrait toutes les passkeys. Avec `SHH_COMPTES=1`, `deploy.sh` refuse donc tout autre nom que `shhgone.com`. Pour les apps futures, le serveur lit `SHH_APPLE_APP_IDS`, `SHH_ANDROID_APP_PACKAGE` et `SHH_ANDROID_APP_SHA256` : les fichiers d'association ne sont servis que si ces variables sont posées. Elles ne sont pas encore dans `compose.yaml` ; les y ajouter quand une app existera (conception §6.5).

### 12.2 Secret : clé du serveur

Un fichier dans `/srv/shhdrop/secrets/`. Ce dossier est sur le volume chiffré, **hors** de `data/`, donc hors de la sauvegarde ; il est monté en lecture seule dans `/run/secrets` du serveur.

Le dépôt, `deploy/.env`, la configuration du conteneur (`docker inspect`) et l'environnement du processus n'en contiennent que le **chemin**.

**Tirée par `deploy.sh` (ou `preprod.sh`) elle-même** à la première installation, si elle manque : 32 octets de `/dev/urandom`, compte 65532, 0400, jamais affichée ; la ligne « compte : clé du serveur : créé » le dit. Elle n'est **jamais** tirée si `data/comptes.db` existe déjà : une base sans sa clé est une restauration incomplète, et une nouvelle clé perdrait l'unicité des pseudos sans rien dire ; l'installation est alors refusée, jusqu'à ce que la clé soit remise depuis sa copie hors ligne. Ensuite, `deploy.sh` refuse d'installer si le fichier manque ou n'a pas exactement ces droits. Le serveur refuse aussi de démarrer (clé de 32 octets, droits 0400 ou 0600).

Même chose à la main (inutile d'habitude) :

```sh
install -d -o root -g 65532 -m 0750 /srv/shhdrop/secrets   # déjà fait au §2
cd /srv/shhdrop/secrets
# Clé du serveur K_serveur : 32 octets tirés au hasard, une fois pour toutes.
(umask 077 && head -c 32 /dev/urandom > shh_comptes_cle)
chown 65532:65532 shh_comptes_cle && chmod 0400 shh_comptes_cle
```

**Elle ne sert qu'aux pseudos.** Le serveur en tire `K_pseudo`, qui sert à calculer l'empreinte `p_empreinte`, garante de l'unicité d'un pseudo sans le garder en clair. Elle n'ouvre aucun coffre, ne vérifie aucune passkey et ne retrouve aucun compte.

Si elle est perdue :
- les comptes restent utilisables (passkeys, clé de récupération, coffres) ;
- l'unicité des pseudos est perdue : un pseudo déjà pris ne se reconnaît plus, et deux personnes pourraient avoir le même.

Elle ne se change pas non plus (conception §5.2). Donc, dès sa création :

- **faire une copie hors ligne**, par exemple sur papier : `base64 < shh_comptes_cle` donne 44 caractères à recopier puis à relire ; effacer ensuite l'écran avec `clear`. Une clé USB chiffrée convient aussi. Pour la restaurer : `base64 -d > shh_comptes_cle`, puis les droits ci-dessus ;
- ranger cette copie **à part** de la clé privée age des sauvegardes (§12.4) : qui a les deux et une sauvegarde peut tester des pseudos un à un pour savoir s'ils ont un compte ;
- ne jamais la mettre dans le dépôt, dans `deploy/.env`, dans un gestionnaire de mots de passe synchronisé avec la machine, ni dans la sauvegarde.

### 12.3 Activer le compte

1. Créer le secret du §12.2 et en faire la copie hors ligne.
2. Dans `deploy/.env`, mettre `SHH_DOMAIN=shhgone.com` et ne laisser aucune variable `SHH_SMTP_*` ni `SHH_MAIL_FROM` (modèle dans `env.example`). On peut y régler aussi `SHH_COMPTES_JOUR`, le plafond d'inscriptions par jour pour tout le site (500 par défaut). Serveur déjà installé : faire accepter ce changement par le contrôle d'intégrité (§4, « Après une modification faite par toi ») avant l'étape 4.
3. Dans `compose.yaml`, poser `SHH_SALONS: "1"` et `SHH_COMPTES: "1"` (fichier relu et commité, comme pour le salon).
4. Lancer `deploy/deploy.sh sha256:<empreinte> <x.y.z> <commit>` (§3.2) : le secret est contrôlé.
5. Installer la sauvegarde du §12.4 **le même jour**, puis essayer une restauration (§12.5).

Désactiver : poser `SHH_COMPTES: "0"`, puis lancer `deploy.sh`. `comptes.db` reste intacte sur le volume.

### 12.4 Sauvegarde quotidienne chiffrée de `comptes.db` et de `paiements.db`

Ce qui est sauvegardé : **`comptes.db`** (comptes, sessions, bannis) et **`paiements.db`** (empreintes des pass, accès offerts, commandes en attente, références des paiements, jetons dépensés des deux derniers jours ; aucune identité, aucun montant, aucun pays ; les **clés privées d'émission des jetons sont retirées de la copie** avant le chiffrement, `VACUUM` compris), chacune dans son propre fichier ; une base absente (compte ou paiement désactivé) est sautée. Jamais `shares.db`, les fichiers des partages, les salons, les conversations, ni la clé du serveur. Comment (`sauvegarder.sh`, minuteur `systemd/shhdrop-sauvegarde.timer`, chaque jour vers 03:17 UTC) : copie cohérente par `sqlite3 .backup`, serveur en marche (sous le compte 65532, dans `/srv/shhdrop/sauvegarde/` : le clair ne quitte jamais le volume chiffré, refus sinon) ; `PRAGMA integrity_check` ; chiffrement par **age** (`age-encryption.org/v1`, X25519) vers la clé **publique** de l'exploitant ; clair effacé aussitôt ; envoi du seul chiffré, nommé `comptes-AAAA-MM-JJTHHMMSSZ.db.age` et `paiements-AAAA-MM-JJTHHMMSSZ.db.age`, sous le même `SHH_SAUVEGARDE_URL`. Aucune crypto maison, rien dans le serveur Go. La lecture de la base dure environ une seconde ; si une suppression de compte tombe pendant ce temps, son vidage du journal (`comptes.db-wal`) attend le suivant (au plus la passe quotidienne).

Mise en place, une fois :

1. **Outils** sur la machine : `apt install sqlite3 age curl` (ou `age` construit depuis ses sources ou paquet signé), puis `age --version` recopié dans `deploy/.env` (`SHH_AGE_VERSION`) : le script refuse une autre version.
2. **Clés age, sur le poste de l'exploitant** (jamais sur la machine) : `age-keygen -o sauvegarde.cle` (la ligne `Public key: age1…` est la clé publique), idéalement protégée par une phrase : `age-keygen | age -p > sauvegarde.cle.age` (age demandera la phrase à chaque restauration). Clé publique dans `deploy/.env` (`SHH_SAUVEGARDE_DESTINATAIRE`). Clé privée **hors ligne** (papier ou clé USB chiffrée), **à part** de la copie de la clé du serveur (§12.2) : les deux sont nécessaires à une restauration.
3. **Stockage objet** chez un **autre fournisseur** que l'hébergeur, **dans l'UE** (contrat de sous-traitance) : un seau dédié ; **gestion des versions activée** (ou verrouillage d'objet, « Object Lock », 30 jours) : l'accès en écriture seule ne peut ni lire ni effacer, mais sans versions il pourrait **écraser** une copie sous le même nom ; **règle de cycle de vie : effacer les objets (et leurs anciennes versions) après 30 jours** (rotation de 30 copies de chaque base, décision du propriétaire, D42-110 : assez pour remonter avant une intrusion découverte tard ; durée dite dans la page Confidentialité) ; un **compte d'accès en écriture seule** (droit `PutObject` sur ce seau seulement : ni lecture, ni liste, ni effacement), pour qu'un pirate de la machine ne puisse ni lire ni détruire les copies. Un **second accès, en lecture**, reste sur le poste de l'exploitant, pour les restaurations.
4. **Accès d'écriture** sur la machine, dans `/srv/shhdrop/sauvegarde-acces.curl` (root 0600, sur le volume chiffré, hors de `secrets/` que le serveur voit) : un fichier de configuration curl, pour que les identifiants n'apparaissent jamais dans la liste des processus :

   ```sh
   (umask 077 && cat > /srv/shhdrop/sauvegarde-acces.curl) <<'FIN'
   user = "<clé d'accès>:<secret>"
   aws-sigv4 = "aws:amz:<région>:s3"
   FIN
   ```

   et dans `deploy/.env` : `SHH_SAUVEGARDE_URL=https://<seau>.<point d'accès S3>/comptes/` (barre finale comprise). Ailleurs qu'à cet endroit : `SHH_SAUVEGARDE_ACCES=<chemin>` dans `deploy/.env`. Ce fichier (lu par `curl -K`, qui accepte toute option de curl) doit être un **fichier ordinaire** (pas un lien), **à root**, en 0600 ou 0400 : sinon la sauvegarde refuse de partir et le dit. En cas d'incident, ses identifiants sont dans le tableau « Accès à changer » (§6).
5. **Dossier temporaire et minuteur** :

   ```sh
   install -d -o 65532 -g 65532 -m 0700 /srv/shhdrop/sauvegarde
   cp deploy/systemd/shhdrop-sauvegarde.service deploy/systemd/shhdrop-sauvegarde.timer /etc/systemd/system/
   # Remplacer /opt/shhdrop par le chemin de la copie du dépôt, dans le .service.
   systemctl daemon-reload && systemctl enable --now shhdrop-sauvegarde.timer
   systemctl start shhdrop-sauvegarde.service && journalctl -u shhdrop-sauvegarde.service -n 5   # « sauvegarde envoyée : … »
   ```

   Le `deploy.sh` suivant pose et active de lui-même l'envoi des comptes supprimés (`shhdrop-supprimes.timer`, paragraphe « Comptes supprimés » plus bas) : rien d'autre à faire.

À savoir : le volume doit avoir deux fois la taille de `comptes.db` de libre (clair puis chiffré, un instant) ; au pire 10 000 comptes × deux coffres de 256 Kio ≈ 5 Go, soit jusqu'à 150 Go chez le fournisseur de stockage pour 30 copies. Une sauvegarde ratée se voit dans `systemctl status shhdrop-sauvegarde.service` et, après 26 h sans réussite, par l'alerte (§4, « Surveillance » : `sauvegarder.sh` écrit l'heure de sa dernière réussite dans `/var/lib/shhdrop-sauvegarde/ok`) ; vérifier aussi chaque semaine qu'un objet du jour est arrivé (accès en lecture). Machine redémarrée : rien n'est sauvegardé tant que le volume n'est pas déverrouillé (refus du script).

**Ce que voit le fournisseur de stockage** : la taille de chaque copie et l'heure d'envoi (conception S79), jamais le contenu ; pour les comptes supprimés, l'heure de chaque envoi (à la minute près) et la taille de l'objet chiffré, jamais les identifiants. **Effet sur le droit à l'effacement** : un compte supprimé est effacé du serveur tout de suite ; il reste, chiffré, dans les copies jusqu'à 30 jours (dit dans la page Confidentialité, conception §21.13), mais une restauration ne le fait jamais revenir (paragraphe suivant).

**Comptes supprimés** (D42-114, remplace la comparaison des copies de D42-110) : à chaque compte qu'il efface (suppression par la personne, bannissement, effacement après inactivité), le serveur écrit, dans la même transaction, un fichier vide nommé par l'identifiant `h` du compte (16 octets tirés au hasard, jamais réutilisés ; c'est aussi l'identifiant WebAuthn de ses passkeys, que les appareils et les gestionnaires de passkeys gardent avec le pseudo : il ne sort donc jamais en clair de la machine) dans `/srv/shhdrop/data/supprimes/` (compte 65532, 0700) : rien d'autre, ni pseudo ni adresse IP. Chaque minute, `sauvegarder.sh supprimes` (minuteur `shhdrop-supprimes.timer`, posé par `deploy.sh` dès que la sauvegarde est installée) envoie ces `h`, datés de l'envoi, en un objet `supprimes-AAAA-MM-JJTHHMMSSZ.txt.age` **chiffré par age vers la même clé publique que les copies**, **au même stockage, par le même accès en écriture seule**, sous le même `SHH_SAUVEGARDE_URL` : la même règle de cycle de vie les efface après 30 jours, comme les copies. Il les ajoute ensuite à `/srv/shhdrop/comptes-supprimes/liste` (root 0600, sur le volume chiffré, **hors de toute sauvegarde**) et les retire de la file. Un envoi raté laisse la file intacte : le passage suivant la reprend ; la sauvegarde quotidienne vide aussi la file et **échoue si l'envoi échoue** (alerte après 26 h). La sauvegarde quotidienne retire de la liste locale les lignes de plus de 31 jours. Rien à faire : `restaurer.sh installer` lit cette liste et efface de nouveau ces comptes de la copie restaurée (§12.5).

### 12.5 Restauration

**Essai mensuel**, sur le poste de l'exploitant (Linux : `age`, `sqlite3`, `/dev/shm`) : télécharger la copie la plus récente avec l'accès en lecture, puis

```sh
deploy/restaurer.sh verifier comptes-<date>.db.age sauvegarde.cle   # « intégrité : ok ; schéma … ; N comptes »
deploy/restaurer.sh verifier paiements-<date>.db.age sauvegarde.cle # « intégrité : ok ; base des paiements ; schéma … ; N pass »
```

(déchiffrée en mémoire, `/dev/shm`, puis effacée ; rien n'est installé). À chaque changement du schéma de `comptes.db`, et à chaque changement des scripts : `sudo make test-restauration` (compte de test créé par le vrai serveur avec une passkey logicielle, sauvegarde serveur en marche, effacement, restauration, reconnexion par la passkey réussie ; avec une autre clé du serveur, la connexion réussit aussi : la clé ne sert qu'aux pseudos ; puis `paiements.db` créée par le serveur avec le paiement en bac à sable, un pass factice sauvegardé sans son empreinte en clair ni clé de jetons, restauré).

**Restauration réelle** (base perdue ou abîmée, nouvelle machine) :

1. Machine prête (§1, §2), volume monté, **clé du serveur remise** depuis sa copie hors ligne dans `secrets/` (§12.2). Une image **au moins aussi récente** que celle qui a écrit la sauvegarde (une plus ancienne refuse la base : « créée par une version plus récente »).
2. Serveur **arrêté** : `docker stop shhdrop-shhdrop-1` (le script refuse si un processus a encore la base ouverte), ainsi que l'envoi des comptes supprimés : `systemctl stop shhdrop-supprimes.timer` (relancé à l'étape 4).
3. Copier la **plus récente** des sauvegardes (après une compromission : la dernière d'**avant** la date d'entrée, §6, point 5) sur la machine, et l'identité age le temps de la restauration (protégée par sa phrase, §12.4 : seule sa forme chiffrée passe sur la machine), puis :

   ```sh
   deploy/restaurer.sh installer [--remplacer] comptes-<date>.db.age sauvegarde.cle /srv/shhdrop/data
   shred -u sauvegarde.cle   # l'identité ne reste pas sur la machine (au mieux : ext4, SSD)
   deploy/deploy.sh "$(cat deploy/.release)"
   ```

   Pour `comptes.db`, la commande efface d'abord de la copie les comptes supprimés depuis et le dit : « comptes supprimés depuis la sauvegarde, effacés de nouveau : N » (passkeys, enveloppes, sessions, entrée d'annuaire et liens de pass partent avec). Elle prend la liste `comptes-supprimes/liste` (§12.4 ; mal formée ou pas en root 0600 : refus), les comptes encore dans la file du serveur (`data/supprimes`, pas encore envoyés ; la file reste, elle partira) et les objets `supprimes-*.txt.age` du stockage donnés à la suite de la commande, déchiffrés par la même identité (sa phrase n'est demandée qu'une fois). **Volume perdu, ou après une compromission** : télécharger, avec l'accès en lecture, tous les objets `supprimes-*.txt.age` à côté de la copie et les donner à la commande :

   ```sh
   deploy/restaurer.sh installer [--remplacer] comptes-<date>.db.age sauvegarde.cle /srv/shhdrop/data supprimes-*.txt.age
   ```

   **Ni liste ni objet : refus, rien n'est installé** (rien ne prouverait qu'aucun compte n'a été supprimé). La liste n'existe qu'à partir du premier compte supprimé envoyé : sur un volume neuf, elle manque toujours. Seulement si le stockage n'a vraiment aucun objet `supprimes-*` (aucun compte supprimé depuis 30 jours) : `--sans-liste` ; les comptes encore dans la file sont tout de même effacés, les autres supprimés depuis la copie reviennent (à écrire au registre des violations et à dire dans l'avis du site).

   La même commande restaure `paiements-<date>.db.age` (la base est reconnue à ses tables et installée sous `paiements.db`). Le clair est déchiffré dans le dossier de données lui-même (volume chiffré), vérifié (`integrity_check`, tables), installé (compte 65532, 0600). `--remplacer` garde l'ancienne base à côté (`comptes.db.avant-restauration`, avec son `-wal`) : l'effacer une fois un compte de contrôle reconnecté.
4. `systemctl start shhdrop-supprimes.timer`, puis se connecter avec un compte de contrôle (sa passkey).

Règles et effets :

- **de préférence la plus récente**. **Après une compromission** (§6, point 5), la plus récente a pu être falsifiée ; on reprend la dernière d'avant la date d'entrée (jusqu'à 30 jours en arrière). Les comptes supprimés depuis ne reviennent pas : la liste des comptes supprimés est sur le volume et au stockage (§12.4). Limites de la liste :
  - un compte supprimé **dans la minute** qui précède la perte du serveur (file pas encore envoyée, ou stockage injoignable depuis) n'est que dans la file du volume : volume perdu, il revient ; à écrire au registre des violations et à dire dans l'avis du site ;
  - **après une compromission**, l'intrus a pu modifier la liste locale : on donne aussi les objets du stockage (ci-dessus), où l'accès en écriture seule ne permet ni de lire, ni d'effacer, ni d'écraser (versions) ; il a pu en revanche y **ajouter** des objets `supprimes-*.txt.age` (chiffrés vers la clé publique, qu'il connaît : des comptes effacés à tort à la restauration) : ceux déposés après la date d'entrée sont à écarter, et c'est à noter au registre de l'incident ;
  - **les pass payés de ces comptes ne sont pas révoqués de nouveau** dans `paiements.db` (la révocation est faite par le serveur, pas par le script) : la commande en donne le nombre (« attention : N pass payé(s) ») ; ces pass redeviennent utilisables, détachés de tout compte. Aucun moyen de les révoquer de nouveau pour l'instant (il faut une commande du serveur, pas encore écrite) ;
- **toutes les sessions sont effacées** à la restauration : chacun se reconnecte (une session fermée depuis la sauvegarde, après un vol par exemple, ne revient pas) ; **la demande d'un nouvel appareil en attente aussi** (`demandes_appareil`, retirée aussi des copies), l'appareil la refait ;
- **ce qui a changé depuis la sauvegarde est perdu** (24 h au plus) :
  - **une passkey retirée depuis revient**, par exemple celle d'un appareil volé ;
  - **une clé de récupération renouvelée revient à l'ancienne** ;
  - une passkey ajoutée disparaît ;
  - un compte créé disparaît ;
  - un compte supprimé depuis ne revient pas (effacé de nouveau, voir plus haut) ;
  - un bannissement posé depuis disparaît.

  Aucun moyen de prévenir les personnes : le serveur n'a aucune adresse. L'avis sur le site (§6) leur demande de vérifier leurs passkeys et, au besoin, de retirer de nouveau une passkey et de renouveler leur clé de récupération. À noter dans le registre de l'incident ; un bannissement se repose depuis le tableau de bord ;
- partages et salons d'avant la perte sont perdus (éphémères, jamais sauvegardés), le lien compte ↔ salon aussi ;
- **paiements** : la copie n'a **aucune clé de jetons** ni **aucune clé de jetons d'appel** (`cles_jetons` et `cles_appel`, retirées à la sauvegarde, et encore à la restauration ; de nouvelles sont tirées à la première demande) : tout jeton émis avant ne passe plus (un jeton dépensé depuis la sauvegarde ne peut donc pas resservir) ; chacun en reprend sans rien faire, dans la limite du jour. Pour les appels, le serveur tire de nouvelles clés d'appel dès la première demande et refuse tout jeton d'appel d'avant ; l'appareil refuse ces nouvelles clés (S17) pour les jours dont il a déjà vu les clés (7 jours au plus) : appels fermés à ce pass pendant ce temps. **Un pass payé depuis la sauvegarde est inconnu de la copie** (24 h au plus) : sa commande aussi, et un webhook rejoué ensuite ne le recrée pas. La personne le signale au contact avec la date, le montant et le moyen de paiement ; l'exploitant retrouve le paiement chez le serveur de paiement et le rembourse : rien chez nous ne relie un pass à une personne. Une révocation posée à la main depuis la sauvegarde (`sudo deploy/deploy.sh admin paiement revoquer <commande>`, §4) disparaît : la reposer.
- **annuaire** : `comptes.db` revient sans clé de jetons de l'annuaire (`annuaire_cles`, retirées à la sauvegarde) : de nouvelles sont tirées à la première demande et signées par la clé de l'annuaire (dérivée de la clé du serveur, qui ne change pas). L'appareil accepte toute clé de jetons signée par cette clé et ne garde aucune clé déjà vue : recherche, suggestions et QR reprennent aussitôt. Un jeton émis avant la restauration est refusé (`jeton`) ; l'appareil jette sa réserve et en reprend, dans la limite du jour. Limite ouverte (décision du propriétaire à l'étape 2, `docs/suivi/2026-12-14-liste-a-faire.md` §3) : le signataire étant le serveur lui-même, ce rattrapage signé n'offre pas la garantie S17 contre un serveur qui donnerait une clé propre à un compte.
  - `GET /api/directory/token-keys` n'a pas de limite ; au premier appel après la restauration (aucune clé), il tire 16 clés RSA sous le verrou des clés : les dépenses de jetons (recherche, suggestions, QR, dépôt) attendent pendant ce temps, quelques secondes.
  - **KeyPackages** : ceux servis depuis la sauvegarde reviennent et peuvent être servis une seconde fois ; le second Welcome fait avec l'un d'eux ne s'ouvre pas chez le destinataire (KeyPackage déjà utilisé) : la demande n'est ni montrée ni effacée (purge à 30 jours) ; l'expéditeur la voit toujours « en attente » et peut l'envoyer de nouveau.
- **demandes de contact** : jamais sauvegardées (`demandes`, retirée de la copie, et encore à la restauration pour une copie plus ancienne) : les demandes pas encore relevées par l'appareil sont perdues ; l'expéditeur, qui voit sa demande toujours « en attente », peut l'envoyer de nouveau.

## 13. Paiement des offres Plus et Pro : OxaPay (relais de sortie, clé, essai)

Conception : `docs/conception/specs/2026-11-19-paiement-design.md` (§4.3, OxaPay). **Un seul moyen : paiement unique en cryptomonnaie par OxaPay** (décision du propriétaire, 1er décembre 2026, D42-54 ; BTCPay Server abandonné), par **redirection** vers la page de paiement d'OxaPay (`https://pay.oxapay.com/…`), jamais de script OxaPay dans nos pages. Un mois ou un an, de date à date, sans abonnement ni prélèvement (D42-44), sans TVA (D42-53), sans remboursement automatique : le propriétaire rembourse depuis son compte OxaPay et révoque le pass à la main (`sudo deploy/deploy.sh admin paiement revoquer <commande>`, §4). OxaPay ne reçoit ni e-mail ni nom : l'identifiant de commande, le prix en euros et la description de l'offre.

**Désactivé** : `compose.yaml` pose `SHH_PAIEMENT: "0"` (aucune route `/api/payment/*` sauf l'offre « fermée », aucun fichier lu). Activé (`"1"`) :

- **sans** le fichier `secrets/shh_oxapay_cle` : il **ne vend rien** (comme sous D42-52) : pass, jetons anonymes, **accès offerts** du tableau de bord (§4), révocation à la main ; aucun relais, aucune connexion sortante ; la page Offres montre Plus et Pro avec « Bientôt » (`GET /api/payment` : `"moyens":[]`, `"vente":"bientot"`). `deploy.sh` le dit : « paiement : aucun prestataire (clé OxaPay absente…) » ;
- **avec** ce fichier : le moyen `crypto` est proposé (`"moyens":["crypto"]`, `"vente":"ouverte"`), `deploy.sh` démarre le relais d'OxaPay (§13.1) et le webhook `POST /api/payment/webhook/oxapay` est servi.

**TVA** (D42-53, 1er décembre 2026) : aucun réglage. Le vendeur est en **franchise en base de TVA** (art. 293 B du CGI) : prix sans TVA, note de vente avec la mention « TVA non applicable, art. 293 B du CGI », sans numéro de TVA intracommunautaire. L'ancienne variable de régime de TVA fait refuser `deploy.sh`, `preprod.sh`, `etat.sh` et `secret.sh` comme le démarrage du serveur ; si `deploy/.env` en garde une ligne, l'effacer (le message dit laquelle). Au-delà du seuil de chiffre d'affaires de l'art. 293 B, la TVA serait due, cryptomonnaie comprise : à voir avec le comptable avant l'ouverture des ventes. Hors essai, `deploy.sh` refuse aussi tant que la note de vente (`web/src/paiement/note.ts`) ou les pages juridiques (`web/src/routes/pages/content.ts`) portent un emplacement « [À COMPLÉTER : …] » (ou « [à vérifier …] », « [à désigner …] ») hors des lignes de commentaire ; liste dans `docs/juridique/avant-la-vente.md`.

**Anciens prestataires** (Stripe et PayPal retirés par D42-44, NOWPayments par D42-52) : `deploy.sh`, `preprod.sh`, `etat.sh` et `secret.sh` refusent tant qu'il reste une de leurs variables dans `deploy/.env` (`SHH_STRIPE_…`, `SHH_PAYPAL_…`, `SHH_NOWPAYMENTS_…`, `SHH_HOTE_STRIPE`, `SHH_HOTE_PAYPAL`, `SHH_HOTE_NOWPAYMENTS`) ; `deploy.sh` et `preprod.sh` refusent tant qu'il reste un de leurs fichiers dans `secrets/`. À faire une fois, par le propriétaire, seulement pour ce qui existe :

```sh
sudo sed -i '/^SHH_STRIPE_/d;/^SHH_PAYPAL_/d;/^SHH_NOWPAYMENTS_/d;/^SHH_HOTE_/d' deploy/.env
sudo shred -u <SHH_DATA_ROOT>/secrets/shh_nowpayments_cle <SHH_DATA_ROOT>/secrets/shh_nowpayments_ipn
sudo shred -u <SHH_DATA_ROOT>/secrets/shh_stripe_cle <SHH_DATA_ROOT>/secrets/shh_stripe_webhook <SHH_DATA_ROOT>/secrets/shh_paypal_secret
```

Puis faire accepter ce changement par le contrôle d'intégrité (§4, « Après une modification faite par toi »).

puis révoquer ces clés chez chaque prestataire. Les anciens relais (`relais-stripe`, `relais-paypal`, `relais-nowpayments`) sont retirés par l'installation suivante (`--remove-orphans`).

### 13.1 Sortie : le relais d'OxaPay

Un relais pour la seule sortie, pour échouer fermé : le serveur reste sur `interne` (`internal: true`), **sans route vers Internet, même paiement activé**. Clé OxaPay posée, `deploy.sh` démarre son relais (même image, `/shhcheck relais`, 16 connexions à la fois, 60 s chacune au plus, compte 65532, lecture seule, sans capacité, aucun journal) :

| Relais (profil) | Adresse interne | Seule cible (production et bac à sable) |
| --- | --- | --- |
| `relais-oxapay` (`paiement-oxapay`) | 172.30.53.6:443 | `api.oxapay.com:443` |

Dans le conteneur du serveur, `extra_hosts` fait pointer `api.oxapay.com` vers son relais ; le serveur vérifie le certificat TLS pour ce nom (TLS de bout en bout : le relais ne voit que des octets chiffrés, leur taille et l'heure). Le client HTTP du paiement ouvre une connexion par appel et ne lit aucune variable de proxy. Le bac à sable d'OxaPay passe par la même API (champ `sandbox` de la facture) : un seul hôte. Le webhook d'OxaPay **entre** par Caddy, comme le reste du site : rien à ouvrir pour lui. Défense de plus, facultative : n'autoriser depuis 172.30.53.8/29 que TCP 443 et la résolution DNS par la machine. **Limite** : le relais joint toute adresse que le DNS donne pour `api.oxapay.com`.

Tests : `make test-sortie` (configuration résolue : relais, adresse, cible, profil, aucun port publié, serveur sur `interne` seul, plus rien de Stripe, PayPal ni NOWPayments ; avec un démon Docker : l'API jointe à travers son relais en TLS vérifié, injoignable relais arrêté), `make lint-deploy` (tests du relais, dont son plafond de connexions).

### 13.2 Clé et réglages chez OxaPay

Un seul secret, un **fichier** de `<SHH_DATA_ROOT>/secrets` (compte 65532, droits 0400, comme §12.2), jamais une variable : `shh_oxapay_cle`, la **clé marchand** (« Merchant API key ») d'OxaPay. Elle sert à deux choses : l'en-tête `merchant_api_key` des appels du serveur (création de la facture, relecture du paiement) et la clé HMAC-SHA-512 qui signe les webhooks (en-tête `HMAC`, d'après la documentation d'OxaPay et ses deux bibliothèques officielles ; voir la conception, §4.3, pour ce choix). Le propriétaire la tape lui-même, dans sa propre fenêtre SSH :

```sh
sudo deploy/secret.sh shh_oxapay_cle   # saisie masquée, deux fois ; forme et droits vérifiés
sudo deploy/secret.sh --liste          # présent ou absent, jamais la valeur
```

Clé mal réglée (lien, autre propriétaire, droits) : `deploy.sh` refuse d'installer ; clé illisible ou vide : le serveur refuse de démarrer (message sans valeur).

**Chez OxaPay** (compte marchand, à créer par le propriétaire ; les noms de menus changent : chercher le libellé le plus proche) :

1. Lire les conditions d'utilisation, la politique de confidentialité et le pays d'établissement d'OxaPay (non vérifiés : risque du registre D42-54) **avant** toute vente.
2. *Merchant service* (app.oxapay.com) : créer une clé marchand pour Shhgone, seulement pour ce site (une autre application sur la même clé recevrait les mêmes webhooks ; le serveur ignore les factures sans identifiant de commande à lui).
3. **Adresse de notification (callback / webhook)** : rien d'obligatoire, le serveur la donne à chaque facture : `https://shhgone.com/api/payment/webhook/oxapay`. Si le tableau de bord en demande une par défaut, mettre exactement celle-là.
4. Réglages de la clé : couverture des paiements insuffisants à 0 % (le serveur la demande à 0 sur chaque facture et ne crédite jamais un paiement insuffisant), frais à la charge du marchand (le prix payé est le prix affiché ; le serveur le demande aussi), pas de paiement mélangé. Adresses de versement : au choix du propriétaire (sans effet sur le serveur).
5. **Protéger les fonds** (à faire et à vérifier par le propriétaire lui-même, rien ne le fait à sa place) : **aucune clé de retrait** (« Payout API key ») sur le serveur, ni créée si elle ne sert pas (le serveur n'a besoin que de la clé marchand) ; **double authentification** sur le compte OxaPay ; retraits seulement vers une **liste blanche d'adresses**. Ainsi, un intrus qui prendrait la clé marchand sur le serveur ne pourrait ni retirer ni détourner les fonds. En cas d'incident : §6, point 6.
6. Ne jamais « accepter à la main » un paiement insuffisant dans le tableau de bord en pensant créditer le pass : le serveur le compte comme **anomalie** et ne crédite rien ; régler à la main (rembourser, ou offrir un accès, §4).

### 13.3 Sauvegarde et restauration

`paiements.db` (empreintes des pass, accès offerts et leurs noms, commandes, empreintes des identifiants de paiement d'OxaPay ; aucune identité, aucun montant, aucun pays ; jamais les clés privées des jetons) est sauvegardée **avec `comptes.db`**, chaque jour, dans son propre fichier chiffré (§12.4), et se restaure de la même façon (§12.5 : clés de jetons effacées ; un pass payé depuis la sauvegarde est à rembourser depuis le compte OxaPay). La sauvegarde doit être en place **le jour de l'activation** : perdre `paiements.db` rendrait inutilisables tous les pass.

### 13.4 Essai en préproduction (bac à sable d'OxaPay)

But : payer « pour de faux » sur `https://shhgone.com` (barrière de la préproduction en place) et voir le pass s'activer. Aucune adresse n'est à écrire nulle part : le serveur construit lui-même, depuis `SHH_ORIGIN`, l'adresse de retour `https://shhgone.com/pricing/return` et l'adresse de notification `https://shhgone.com/api/payment/webhook/oxapay`.

1. Clé posée (§13.2). **En préproduction** (`SHH_PREPROD=1`, §15), sans commit, dans `deploy/.env` (refusés sans la barrière ; `compose.yaml` garde les valeurs de production, `"0"`) :

   ```sh
   SHH_PREPROD_PAIEMENT=1
   SHH_PREPROD_PAIEMENT_ESSAI=1
   ```

   puis faire accepter ce changement par le contrôle d'intégrité (§4, « Après une modification faite par toi ») et `deploy/preprod.sh <commit>`. Avec `SHH_PAIEMENT_ESSAI=1`, chaque facture est créée avec `"sandbox": true` (bac à sable d'OxaPay : aucune monnaie réelle) et `paiements.db` est marquée « essai ». **Refusé sans `SHH_PREPROD=1`** : en essai, une facture du bac à sable « paie ».
2. **Webhook et barrière** : `POST /api/payment/webhook/oxapay` (chemin exact) passe la barrière de la préproduction (`Caddyfile`, prouvé par `test-preprod.sh`) : OxaPay n'a pas le témoin ; le serveur vérifie la signature puis **relit le paiement chez OxaPay** avant tout crédit. Tout autre chemin, `/pricing/return` compris, reste derrière la barrière (le témoin `SameSite=Lax` est envoyé au retour depuis la page de paiement).
3. **Contrôles** (sur le serveur, en root) : `curl -s -H "X-Shh-Preprod: $(cat /etc/shhdrop/preprod-jeton)" https://shhgone.com/api/payment` rend `"moyens":["crypto"]` et `"vente":"ouverte"` ; un webhook mal signé est refusé : `curl -s -o /dev/null -w '%{http_code}' -X POST https://shhgone.com/api/payment/webhook/oxapay -d '{}'` rend **400** (ni 503 ni 404) ; puis, sur la page Offres : payer dans le bac à sable, revenir sur « Paiement reçu », faire un envoi Plus ou Pro.
4. **Non vérifié** (pas d'accès à OxaPay depuis la machine de développement) : que le bac à sable envoie bien les webhooks et que la relecture (`GET /v1/payment/{track_id}`) rende les factures du bac à sable. Si ce n'est pas le cas, le pass d'essai reste « en attente » : le dire, ne pas contourner la relecture.

### 13.5 Passer de l'essai au réel

0. Mentions du vendeur de la note de vente (`web/src/paiement/note.ts`) remplies (`cd web && SHH_PAIEMENT=1 npx vitest run src/routes/pages` passe ; `deploy.sh` refuse la vente réelle sinon) et identité de l'éditeur ajoutée aux mentions légales (`web/src/routes/pages/content.ts`, sans emplacement depuis le 2 décembre 2026) ; liste « Avant la première vente réelle » de la conception (§13) faite ; conditions d'OxaPay lues (§13.2, point 1) ; pages légales relues.
1. **Écarter la base d'essai** : `mv <SHH_DATA_ROOT>/data/paiements.db* <dossier hors du volume>/`. Le serveur refuse de démarrer en réel sur une base créée en essai (et l'inverse).
2. `SHH_PAIEMENT: "${SHH_PAIEMENT_SERVI:-1}"` et `SHH_PAIEMENT_ESSAI: "${SHH_PAIEMENT_ESSAI_SERVI:-0}"` dans `compose.yaml` (commité), puis `deploy.sh`. La clé est la même (OxaPay distingue l'essai par le champ `sandbox`) ; pour en changer : `sudo deploy/secret.sh --remplacer shh_oxapay_cle`.
3. Sur les appareils d'essai : « Oublier cette commande » (ou effacer les données du site).
4. Premier achat réel de faible montant (Plus, un mois) : le pass doit s'activer. Remboursement : depuis le compte OxaPay, à la main, puis `sudo deploy/deploy.sh admin paiement revoquer <commande>` (§4) ; un webhook « remboursé » ne change rien.

## 14. Appels audio et vidéo du salon : relais TURN intégré

Conception : `docs/conception/specs/2026-11-20-appels-design.md`. Les appels sont **activés par défaut** et **rien n'est à installer**, ni sur la machine ni chez les utilisateurs : le relais fait partie de notre image (`/shhcheck turn`, `deploy/shhcheck/turn.go`, bibliothèque pion/turn épinglée), lancé par `compose.yaml` (service `relais-turn`, profil « appels »). **Appels gratuits de 2 minutes, puis 30 minutes d'attente ; sans limite pour un siège Plus ou Pro** (conception des appels §5.1, D42-66) : le serveur les propose dès que le relais est configuré, paiement ouvert ou non. Le relais coupe lui-même chaque allocation à l'échéance de ses identifiants. `SHH_APPELS=0` arrête les appels.

`deploy.sh` fait tout à chaque installation :

1. il tire le secret partagé du relais s'il n'existe pas (`<SHH_DATA_ROOT>/secrets/shh_turn_secret`, compte 65532, 0400) et ne l'affiche jamais ;
2. il pose `SHH_TURN_URLS` (`turn:<SHH_DOMAIN>:3478`, UDP et TCP : le nom du site, aucun DNS de plus) et `SHH_TURN_SECRET_FILE` pour le serveur ;
3. pare-feu ufw actif : il ouvre 3478 (UDP et TCP) et 49160 à 49999 (UDP) s'ils ne le sont pas, et le dit ; autre pare-feu : il rappelle ces ports ;
4. après le démarrage, il vérifie que le relais répond (requête STUN sur l'adresse de la machine, port 3478 : `SHH_TURN_IP` si elle est posée sur la machine, sinon celle de la route par défaut ; jamais 127.0.0.1, que le pare-feu du relais lui interdit), comme `etat.sh` ; sinon, un avertissement (le reste du site n'est pas touché).

Le relais utilise le réseau de la machine (adresse publique, plage de ports UDP), sous son propre compte 65533 (Caddy a 65532), en lecture seule, sans capacité ni journal. Des règles nftables (`deploy/relais-pare-feu.nft`, posées par l'unité `shhdrop-relais-pare-feu.service`, avant Docker à chaque démarrage) lui interdisent la boucle locale et les réseaux de Docker : même compromis, il ne peut pas parler au serveur comme Caddy et choisir l'adresse IP que le serveur voit. `deploy.sh` les pose, puis vérifie qu'elles sont là, et refuse d'installer sinon (paquet `nftables` requis). Il ne voit que des paquets chiffrés de bout en bout et les adresses IP des deux bouts, en mémoire ; il ne relaie vers aucune adresse privée, ni vers un autre port de la machine que sa propre plage.

Réglages facultatifs, dans `deploy/.env` :

- `SHH_TURN_IP` : adresse IPv4 publique, si la machine est derrière un routeur (l'adresse détectée serait privée : le relais refuse alors de démarrer et le dit). Rediriger alors 3478 et 49160 à 49999 vers la machine ;
- `SHH_TURN_ALLOCATIONS` (200), `SHH_TURN_KBPS` (2 500) et `SHH_TURN_KBPS_TOTAL` (150 000) : allocations simultanées, débit par allocation et débit total du relais. Chaque siège de salon a au plus 10 allocations (`SHH_TURN_PAR_NOM`) et chaque adresse au plus 24 (`SHH_TURN_PAR_IP`), quel que soit le nombre d'identifiants qu'il demande : une personne seule ne peut plus remplir le relais. Le débit total reste plafonné à environ 150 Mbit/s ;
- `SHH_APPELS=0` : coupe les appels (relais arrêté, aucune route ni bouton d'appel).

## 15. Préproduction : site fermé au public, version de développement

Le serveur de production tourne **avant l'ouverture** sur `https://shhgone.com`, mais **le public ne voit qu'une page « en cours de maintenance »**. Le propriétaire, lui, a le vrai site, pour essayer ce qui ne marche que sur le vrai domaine : passkeys (identifiant `shhgone.com`), accès offerts (§13), appels (le paiement par OxaPay, en bac à sable, §13.4). Et il installe une version de développement en quelques minutes, sans attendre une Release signée.

| Élément | Où |
|---|---|
| barrière | `Caddyfile`, snippets `barriere-0` (production : rien) et `barriere-1` (préproduction), choisis par `SHH_PREPROD` |
| page servie au public | `maintenance.html` (HTML et CSS en ligne, aucun script ni ressource externe), montée dans Caddy |
| jeton d'accès | `/etc/shhdrop/preprod-jeton` : 64 chiffres hexadécimaux, root 0600, **jamais dans git, dans `deploy/.env` ni dans un message** |
| version de développement | `preprod.sh <commit>` ; partie commune avec `deploy.sh` : `commun.sh` |
| essais | `test-preprod.sh` (barrière, lancé par `test-proxy.sh`), `test-verrous.sh` §14 (`preprod.sh`, jeton, réglages), `test-provenance.sh` §12 et §17 |

### 15.1 Ce que fait la barrière (`SHH_PREPROD=1`)

- **Public** : toute requête reçoit `maintenance.html`, statut **503**, `Retry-After: 3600`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`, le marqueur **`X-Shhdrop-Etat: maintenance`**, et les en-têtes de sécurité du site (HSTS, CSP sans aucun script, feuille de style autorisée par son empreinte, etc.). Rien n'est relayé au serveur Go.
- **Propriétaire** : il ouvre **une fois par appareil et par navigateur** le lien `https://shhgone.com/acces/<jeton>`. Caddy pose le témoin `__Host-shh_preprod=<jeton>` (`Secure`, `HttpOnly`, `SameSite=Lax`, 30 jours) et redirige vers `/`. `Lax` et non `Strict` : le retour depuis la page de paiement d'OxaPay est une navigation venue d'un autre site, où un témoin `Strict` ne serait pas envoyé. Un faux lien rend la page de maintenance, sans témoin. Le témoin est envoyé avec toute requête de même origine qui porte des témoins, même avec son propre `Authorization` (envoi de segments, `Bearer` ; appels, `PrivateToken`) et à l'ouverture du WebSocket du salon. (Une barrière `basic_auth` ne marcherait pas : le navigateur n'ajoute pas ses identifiants à une requête qui a déjà un `Authorization`.)
- **Passent sans témoin, et rien d'autre** :
  1. le **webhook d'OxaPay** (D42-54) : `POST /api/payment/webhook/oxapay`, chemin exact ; sa signature est vérifiée par le serveur, qui relit ensuite le paiement chez OxaPay (§13.4) ; tout autre chemin de webhook reste en maintenance ;
  2. le **défi ACME** de Let's Encrypt : traité par Caddy lui-même avant la barrière (port 80, ou TLS-ALPN sur 443), sans exemption à écrire ;
  3. **plus aucune exception sur `Sec-Fetch-Site`** (risque PP1 ci-dessous, corrigé) : cet en-tête s'écrit à la main, il n'ouvre donc rien, quel que soit `Sec-Fetch-Mode`. Le site envoie tous ses appels (API du partage, du compte, du salon et du paiement, WebAssembly, preuve anti-robot, WebSocket) en `credentials: "same-origin"` : le témoin les accompagne, aucune exception n'est nécessaire (`test-preprod.sh`, partie 6) ;
  4. les **contrôles automatiques** de `deploy.sh` et `preprod.sh` : en-tête `X-Shh-Preprod: <jeton>` (lu depuis un descripteur, jamais sur la ligne de commande ; `verify-site.mjs` le reçoit par l'environnement, `SHH_PREPROD_JETON`). `alerte.sh` ne passe pas par Caddy (certificat TLS et `deploy.sh health`, dans le conteneur) : rien à changer. La sonde externe et `verifier-site.yml` échouent tant que la barrière est là (§4) : les désactiver pendant une préproduction.
- **Aucun cache navigateur** : `Cache-Control: no-store` sur toutes les réponses, fichiers à empreinte de `/assets/` compris ; chaque version se voit au prochain chargement. Le site n'a pas de service worker (spec Q-C1) : rien d'autre ne peut garder une ancienne version. Sans `SHH_PREPROD`, les en-têtes de cache de production sont inchangés (prouvé par `test-preprod.sh`).
- Ni le jeton, ni le témoin n'atteignent le serveur Go (`Cookie` et `X-Shh-Preprod` retirés vers l'amont) ; aucun journal de Caddy (global `log … discard`, aucun journal d'accès : le jeton n'est écrit nulle part ; `test-preprod.sh` le cherche dans les sorties de Caddy). Le tableau de bord (§4) reste sur son écouteur interne `172.30.53.2:9191` : Caddy ne relaie que vers `:8080`, barrière ou pas.
- **Ce qui marche derrière la barrière** (même origine, `https://shhgone.com`) : passkeys WebAuthn (le témoin ne change ni l'origine ni l'identifiant), `fetch` du site (témoin), WebSocket du salon (témoin envoyé à l'ouverture ; **Safari non essayé** : à vérifier sur l'iPhone), appels (relais TURN, hors HTTP), retours de paiement. Prouvé avec un client HTTP (`test-preprod.sh`), **pas avec un vrai navigateur** : liste à faire à la main au §15.4.

**Échec fermé** : `SHH_PREPROD` hors de `0` et `1` est refusé (par `deploy.sh` et par Caddy) ; avec `SHH_PREPROD=1`, sans jeton bien réglé (absent, lien, autre propriétaire, droits plus larges que 0600, contenu hors format), `deploy.sh` et `preprod.sh` refusent de démarrer ; un jeton vide dans Caddy ne laisse rien passer ; après le démarrage, le contrôle de santé exige que `/` et `/api/captcha` rendent la page de maintenance à qui n'a pas le jeton, sinon retour arrière.

### 15.2 Commandes du propriétaire, dans l'ordre

Sur le serveur, en root, dans `/opt/shhdrop`, la machine prête (§1, §2, §3.5 ; paquet `docker-buildx-plugin` installé : `preprod.sh` construit l'image) :

```sh
# 1. Jeton : rien à faire. preprod.sh (ou deploy.sh) le tire SUR LE SERVEUR à la première
#    installation (/etc/shhdrop/preprod-jeton, root 0600, jamais affiché ni remplacé ;
#    « préproduction : jeton d'accès : créé »), après les verrous.

# 2. Réglages : ajouter la ligne SHH_PREPROD=1 à deploy/.env (et, pour l'essai du paiement,
#    §13.4 : SHH_PREPROD_PAIEMENT=1 et SHH_PREPROD_PAIEMENT_ESSAI=1).
#    Serveur déjà installé : faire ensuite accepter ce changement (§4, « Après une
#    modification faite par toi »), sinon preprod.sh s'arrête.
editor deploy/.env

# 3. Une version de développement : le commit complet (40 chiffres), donné par la conversation
#    de développement (V3), jamais copié depuis GitHub. git fetch seulement, jamais git pull.
git fetch origin
deploy/preprod.sh <commit>

# 4. Le lien d'accès, à ouvrir sur chaque appareil (ne le coller dans aucun message), dans
#    TA PROPRE fenêtre SSH (jamais dans une session partagée : le script refuse sans terminal) :
sudo deploy/lien-acces.sh
```

**Sur chaque appareil** : ouvrir ce lien une fois. PC : dans chaque navigateur utilisé. iPhone : dans Safari, **pas en navigation privée** (le témoin y est oublié à la fermeture). On arrive sur l'accueil du vrai site ; le témoin dure 30 jours (rouvrir le lien ensuite). Pour faire passer le lien à l'iPhone sans le confier à un service tiers : le taper, ou l'afficher dans une session SSH ouverte depuis l'iPhone (Termius, Blink : §4). **Le lien reste dans l'historique du navigateur**, synchronisé par iCloud ou Chrome si la synchronisation est active : après l'avoir ouvert, effacer cette entrée de l'historique.

**Changer le jeton** (lien diffusé par erreur, appareil perdu, ou par précaution) : `shred -u /etc/shhdrop/preprod-jeton` (un nouveau est tiré à l'installation qui suit), puis `deploy/preprod.sh "$(cat deploy/.release.commit)"` (ou `deploy/deploy.sh "$(cat deploy/.release)"` si une Release est en service) : Caddy est recréé avec le nouveau jeton, tous les témoins existants deviennent inutiles ; rouvrir le nouveau lien sur chaque appareil.

**Versions suivantes** : `git fetch origin && deploy/preprod.sh <nouveau commit>`. Réinstaller la même (après un redémarrage, §5) : `deploy/preprod.sh "$(cat deploy/.release.commit)"`. `deploy/deploy.sh status` dit « PRÉPRODUCTION ». Place disque : les images `shhdrop-preprod:<commit>` et le cache de construction s'accumulent ; de temps en temps, `docker image ls shhdrop-preprod`, `docker rmi` des anciennes (jamais celle en service ni la précédente), `docker builder prune`.

### 15.3 `preprod.sh` : ce qui est vérifié, et ce qui ne l'est pas

Vérifié, sans option pour le sauter : `SHH_PREPROD=1` (sinon refus) ; **verrous V1, V2 et V3** de `verrous.sh`, comme `deploy.sh` (commit complet en argument ; signé par une clé de `/etc/shhdrop/signataires-autorises`, et chaque commit depuis le commit installé aussi ; descendant du commit installé ; la copie est avancée par `git merge --ff-only`, puis le `preprod.sh` du commit vérifié est relancé) ; les contrôles de la machine (`preflight`, journaux compris) ; après le démarrage, le contrôle de santé de `deploy.sh` (barrière comprise ; `verify-site.mjs` contre un manifeste calculé du `/site` de l'image construite, `deploy/.preprod/<commit>/release.json`) ; retour à la version d'avant s'il échoue. L'image est construite par le Docker du serveur depuis les **fichiers suivis du commit vérifié seulement** (`git archive` de ce commit, extrait dans un dossier temporaire effacé à la fin : un fichier non suivi ou ignoré de la copie, que les verrous ne regardent pas, n'entre jamais dans l'image), avec le même `Dockerfile` et le même contexte qu'avant (`docker build`, mêmes arguments que `release.yml`, contexte limité par `.dockerignore` : ni `deploy/.env` ni secret), étiquetée `shhdrop-preprod:<commit>`. `/etc/shhdrop/commit-installe` avance comme avec `deploy.sh` : la Release d'ouverture devra être posée sur un commit **descendant** du dernier commit installé en préproduction (V2).

Hôtes de plus pendant `preprod.sh` (construction) : registres npm, crates.io, proxy Go et Docker Hub (images de base du `Dockerfile`).

**Pas vérifié (compromis assumé, sans utilisateurs ni données réelles)** : aucune signature Sigstore, aucun build de `release.yml`, aucune comparaison avec un build public (risque PP2).

`deploy.sh` (Release signée) reste utilisable pendant la préproduction, avec la barrière si `SHH_PREPROD=1`. Il n'installe jamais une image de préproduction : `deploy.sh preprod:…` et un `rollback` vers elle renvoient à `preprod.sh`.

### 15.4 À essayer à la main au premier passage

Sur le PC et sur l'iPhone, après le lien d'accès : l'accueil dans une fenêtre privée (sans le témoin) rend la page de maintenance ; création et ouverture d'un partage (envoi par segments) ; création d'un compte par passkey, connexion, déconnexion ; un salon ouvert sur deux appareils (WebSocket, **Safari surtout**) ; un appel ; un accès offert ouvert par son lien (§13) ; un paiement dans le bac à sable d'OxaPay si la clé est posée (§13.4). Tout échec : le noter et ne pas ouvrir.

### 15.5 Ouverture au public (jour J)

1. Avoir fait la liste du §9 (démarches légales) et, si le paiement s'ouvre, le §13.5 (base d'essai écartée, passage au réel d'OxaPay).
2. Poser la Release `web-v1.0.0` (§3.2) sur un commit de `main` **descendant du dernier commit installé en préproduction**.
3. Sur le serveur : retirer de `deploy/.env` les lignes `SHH_PREPROD`, `SHH_PREPROD_PAIEMENT` et `SHH_PREPROD_PAIEMENT_ESSAI` (sans la barrière, `deploy.sh` refuse ces deux dernières, et l'essai du paiement), puis faire accepter ce changement par le contrôle d'intégrité (§4, « Après une modification faite par toi »).
4. `git fetch origin && deploy/deploy.sh sha256:<empreinte> 1.0.0 <commit>` (§3.2) : Caddy est recréé sans barrière ; le contrôle de santé vérifie le site servi contre la Release signée.
5. Supprimer le jeton : `shred -u /etc/shhdrop/preprod-jeton`. Les témoins restés dans les navigateurs ne servent plus à rien ; les effacer des appareils (données du site) par propreté.
6. Après vérification de l'ouverture : `docker rmi $(docker image ls -q shhdrop-preprod)`, `rm -rf deploy/.preprod`, `docker builder prune`.
7. Depuis un autre réseau : `curl -sI https://shhgone.com/` rend 200, sans `X-Shhdrop-Etat`.

### 15.5.1 Référencement : Google Search Console et Bing (le propriétaire, par ses comptes)

Rien à installer sur le site : ni balise, ni fichier de vérification, ni script (aucune ressource tierce). La propriété du domaine se prouve par **un enregistrement DNS TXT chez OVH**, qui ne contient qu'un jeton sans donnée personnelle (il est public, comme tout le DNS).

**Avant** : utiliser de préférence un compte Google et un compte Microsoft **dédiés au site** (pas le compte personnel), protégés par passkey. Ces deux entreprises sauront quel compte gère `shhgone.com` (rien n'est publié, mais l'éditeur du site reste anonyme pour le public seulement s'il l'est aussi pour elles).

**Google Search Console**

1. https://search.google.com/search-console, « Ajouter une propriété », type **Domaine** (pas « Préfixe d'URL »), saisir `shhgone.com`.
2. Google affiche une valeur `google-site-verification=…` : la copier.
3. OVH, espace client : Noms de domaine, `shhgone.com`, onglet **Zone DNS**, « Ajouter une entrée », type **TXT**, sous-domaine **vide** (le domaine lui-même), TTL par défaut, valeur = celle de Google. Valider. Ne pas toucher aux autres entrées (A, AAAA, CAA, MX…).
4. Attendre quelques minutes (jusqu'à quelques heures), puis « Valider » dans Search Console. Vérifier soi-même : `dig +short TXT shhgone.com` affiche la valeur.
5. **Une fois la barrière levée** (§15.5) : Search Console, « Sitemaps », saisir `sitemap.xml` (adresse complète `https://shhgone.com/sitemap.xml`), « Envoyer ». Tant que la barrière est en place, le site répond 503 et `noindex` : Google ne peut ni lire le plan du site ni indexer quoi que ce soit (envoyer le plan avant ne sert à rien, il le relira plus tard).
6. Laisser l'enregistrement TXT en place : le retirer fait perdre la propriété.

**Bing Webmaster Tools** (sert aussi DuckDuckGo, Ecosia, Qwant en partie)

1. https://www.bing.com/webmasters, se connecter.
2. Le plus simple : « **Importer depuis Google Search Console** » (domaine et plan du site repris, aucune entrée DNS de plus). Il faut autoriser Bing à lire Search Console ; sinon :
3. « Ajouter un site » `https://shhgone.com/`, vérification **par DNS** : Bing donne un enregistrement **CNAME** (un nom au hasard qui pointe vers `verify.bing.com`). OVH, Zone DNS, « Ajouter une entrée », type CNAME, sous-domaine = le nom donné par Bing, cible = `verify.bing.com.` (avec le point final). Puis « Vérifier » dans Bing.
4. Une fois la barrière levée : « Sitemaps », `https://shhgone.com/sitemap.xml`, « Envoyer ».

**Contrôle après l'ouverture** : dans Search Console, « Inspection de l'URL » sur `https://shhgone.com/` et `https://shhgone.com/en` : « L'URL est sur Google » ou « peut être indexée ». Les pages d'envoi, de compte, de salon et `/s` doivent rester « Exclue par la balise noindex » (voulu).

### 15.6 Risques et limites (à relire avant l'ouverture)

| # | Gravité | Endroit | Problème | Correction |
|---|---|---|---|---|
| PP1 | Corrigé | `Caddyfile`, ancienne exception `Sec-Fetch-Site: same-origin` | L'en-tête s'écrit à la main : avec l'exception, un client qui n'était pas un navigateur (curl, script) joignait l'API et les fichiers du site sans le témoin | Exception retirée : le site envoie le témoin avec tous ses appels (`credentials: "same-origin"`), seul le jeton ouvre la préproduction ; `test-preprod.sh` (partie 6) prouve qu'une requête `Sec-Fetch-Site: same-origin` sans témoin reçoit la maintenance, quel que soit `Sec-Fetch-Mode` |
| PP2 | Élevée tant qu'elle dure | `preprod.sh` (spec §28.8, C8) | Image construite sur le serveur, sans signature ni build public : sa provenance n'est pas prouvée | Barrière exigée ; verrous V1 à V3 gardés ; ouverture seulement par `deploy.sh` et une Release signée (§15.5) |
| PP3 | Faible | `verifier-site.yml`, `sonde.yml` | Pendant une préproduction, ils échouent à chaque passage (la page de maintenance n'est plus acceptée depuis l'ouverture) | Les désactiver le temps de la préproduction, puis les remettre |
| PP4 | Faible | Caddy | Comparaison du jeton pas en temps constant | Jeton de 256 bits : une mesure de temps à travers le réseau ne le retrouve pas |
| PP5 | Faible | lien d'accès | Le jeton est dans l'adresse : historique du navigateur et sa synchronisation | Effacer l'entrée de l'historique ; changer le jeton au moindre doute (§15.2) |
| PP6 | Faible | `docker inspect` du conteneur Caddy | Le jeton est dans l'environnement du conteneur (lisible par root, comme le fichier) | Accepté : root a déjà tout ; jeton supprimé à l'ouverture |
| PP7 | Faible | `SHH_PREPROD_PAIEMENT*` | Réglage du paiement sans commit relu | Seulement avec la barrière, refusé sinon ; essai du paiement refusé sans barrière |
