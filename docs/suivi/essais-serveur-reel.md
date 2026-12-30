# Essais en conditions réelles sur le serveur (préproduction)

À donner tel quel à la session de vérification ouverte **sur le serveur**. But : mesurer ce que la CI de GitHub ne peut pas dire, c'est-à-dire ce que tient **cette machine-là**, avec son disque chiffré, son réseau et ses réglages. La CI prouve que le code est juste ; ces essais disent s'il est assez rapide et assez solide ici.

À faire **tant que le site est en préproduction** (fermé au public, aucune donnée réelle). Une fois le site ouvert, ne garder que la partie 1.

## Règles pour cette session

- **Aucun secret** : ne jamais lancer `deploy/lien-acces.sh`, `deploy/admin-jeton.sh`, `deploy/secret.sh <nom>` ; ne jamais afficher un fichier de `/etc/shhdrop`, de `<SHH_DATA_ROOT>/secrets`, ni `deploy/.env` en entier.
- **Aucune adresse IP** dans le compte rendu.
- **Ne rien changer** aux réglages, aux conteneurs ni aux bases. Les seules écritures permises sont l'image et le conteneur de test de la partie 0 (`deploy/essais.sh`, image `shhdrop-essais:<commit>`, compte rendu sous `/var/lib/shhdrop-essais`) et le fichier d'essai de la partie 2, effacé aussitôt.
- Chaque mesure est rapportée avec la sortie de la commande, pas avec une impression.
- Un chiffre anormal se **signale** (gravité, constat, correction proposée) ; il ne se corrige pas ici.

## 0. La série complète des tests, sur cette machine (30 à 90 minutes)

Les mêmes tests que la CI de GitHub (environ 2 600 : moteur Rust, serveur Go, site, bout en bout avec un vrai serveur et l'essai de charge, navigateurs Chromium et WebKit sur ordinateur et téléphone, banc du moteur), lancés **sur ce serveur** pour voir ce que ses processeurs, sa mémoire et son disque changent. Ils tournent dans un conteneur à part, **sans réseau, sans volume** (ni données, ni bases, ni secrets du site), avec une priorité processeur basse : le site en service n'est ni arrêté ni ralenti de façon sensible.

```sh
cd /opt/shhdrop
sudo git fetch origin
sudo deploy/essais.sh <commit complet de 40 chiffres> rapide    # 5 à 15 min : moteur, serveur, site
sudo deploy/essais.sh <commit complet de 40 chiffres> complet   # tout, navigateurs compris
```

- Le commit doit être signé par une clé autorisée (même contrôle que `preprod.sh`) ; le prendre dans `sudo deploy/etat.sh` (« en service ») pour tester la version installée.
- Première fois : la construction de l'image prend 15 à 30 minutes (outils, dépendances, navigateurs) ; ensuite le cache de Docker la rend presque immédiate tant que les verrous ne changent pas.
- Réglages : `SHH_ESSAIS_CPUS` (défaut : processeurs − 2) et `SHH_ESSAIS_MEM` (défaut : la moitié de la mémoire), par exemple `sudo SHH_ESSAIS_CPUS=8 SHH_ESSAIS_MEM=12g deploy/essais.sh … complet`.
- 40 Gio libres exigés pour Docker. Après coup : `sudo docker image prune -f` et `sudo docker builder prune -f` rendent la place.
- Compte rendu : `/var/lib/shhdrop-essais/<date>-<commit>.log` ; la fin donne chaque étape, sa durée et son résultat.

**À rapporter** : le tableau du résumé (étape, durée, réussi ou échec), les lignes de l'essai de charge (`server/cmd/shhdrop/charge_test.go` : messages par seconde, délais, mémoire du serveur) et du banc du moteur (Mio/s, Argon2id en ms), et pour chaque échec le nom du test et son message. Comparer les durées à celles de la CI (onglet Actions de GitHub) : l'écart dit ce que cette machine apporte. Un test qui échoue ici et passe en CI se signale avec son message complet ; il ne se corrige pas sur le serveur.

## 1. État de départ (2 minutes)

```sh
cd /opt/shhdrop
sudo deploy/etat.sh
nproc
free -h
uptime
df -h / /srv/shhdrop
docker stats --no-stream
docker inspect -f '{{.Name}} {{.State.Status}} {{.State.Health.Status}} redémarrages={{.RestartCount}}' shhdrop-shhdrop-1
docker inspect -f '{{.Name}} {{.State.Status}} redémarrages={{.RestartCount}}' shhdrop-caddy-1
```

À rapporter : version en service, mémoire et processeurs de la machine, mémoire et processeur pris par chaque conteneur **au repos**, nombre de redémarrages (attendu : 0 depuis l'installation).

## 2. Ce que la machine sait faire (5 minutes)

Chiffrement du disque : vitesse du chiffrement en mémoire, sans rien écrire.

```sh
sudo cryptsetup benchmark
```

Disque chiffré : écriture puis lecture de 2 Gio, sans passer par le cache. Le fichier est écrit **hors de `data/`** et effacé à la fin.

```sh
sudo dd if=/dev/zero of=/srv/shhdrop/essai-debit.tmp bs=1M count=2048 oflag=direct status=progress
sudo dd if=/srv/shhdrop/essai-debit.tmp of=/dev/null bs=1M iflag=direct status=progress
sudo rm -f /srv/shhdrop/essai-debit.tmp
ls /srv/shhdrop
```

À rapporter : débit d'écriture et de lecture en Mo/s, et la preuve que le fichier d'essai n'existe plus. Repère : un envoi de 2 Gio écrit 2 Gio sur ce disque ; à 200 Mo/s il faut 10 secondes de disque, le réseau de l'expéditeur sera presque toujours le facteur limitant.

## 3. Un vrai envoi, mesuré pendant qu'il a lieu (le propriétaire agit, la session mesure)

C'est l'essai le plus fidèle : un vrai navigateur, le vrai chiffrement, le vrai réseau, le vrai disque.

**La session lance la mesure**, une ligne toutes les 2 secondes, dans un fichier en mémoire :

```sh
( while :; do printf '%s ' "$(date +%T)"; docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' shhdrop-shhdrop-1 shhdrop-caddy-1 | tr '\n' ' '; echo; sleep 2; done ) > /dev/shm/essai-mesure.txt 2>/dev/null &
echo $! > /dev/shm/essai-mesure.pid; echo "mesure lancée"
```

**Le propriétaire fait alors, sur ses propres appareils** (avec le lien d'accès qu'il a ouvert lui-même), en notant l'heure et la durée de chaque geste :

1. envoi d'un fichier de **2 Go** depuis l'ordinateur ; ouverture du lien et téléchargement complet sur un autre appareil ;
2. le même envoi **depuis le téléphone**, en 4G ou 5G puis en Wi-Fi ;
3. **trois envois en même temps** (ordinateur, téléphone, tablette ou second navigateur), de 500 Mo à 1 Go chacun ;
4. pendant un envoi : couper le réseau 30 secondes puis le remettre (l'envoi doit reprendre seul) ;
5. un salon ouvert sur deux appareils : 20 messages, une photo, un vocal ;
6. création d'un compte par passkey, déconnexion, reconnexion.

**La session arrête la mesure et la résume** :

```sh
kill "$(cat /dev/shm/essai-mesure.pid)" 2>/dev/null; wc -l /dev/shm/essai-mesure.txt
cat /dev/shm/essai-mesure.txt
df -h /srv/shhdrop
docker inspect -f '{{.Name}} redémarrages={{.RestartCount}} santé={{.State.Health.Status}}' shhdrop-shhdrop-1
rm -f /dev/shm/essai-mesure.txt /dev/shm/essai-mesure.pid
```

À rapporter, pour chaque geste du propriétaire (d'après ses heures) : pic de mémoire et de processeur du serveur et de Caddy, durée de l'envoi et du téléchargement (donc le débit réel), place prise sur le disque puis rendue après la destruction du partage, aucun redémarrage.

Repères tirés des essais de charge locaux (30 novembre) : le serveur reste sous 100 Mo de mémoire pendant des envois de 500 Mo à 1 Gio, et sous 400 Mo avec 150 personnes en même temps ; sa limite est le quart de la mémoire de la machine (D42-51 : 1 Gio au moins, 4 Gio sur une machine de 16 Gio). Un pic au-dessus de 600 Mo, un redémarrage, ou un envoi qui ne reprend pas après la coupure sont des écarts à signaler.

## 4. Redémarrage (README §5, le propriétaire décide du moment)

Après un redémarrage de la machine et le déverrouillage du volume par le propriétaire : `sudo deploy/etat.sh`, puis vérifier avec lui qu'un partage créé avant le redémarrage s'ouvre encore, qu'un salon ouvert avant reprend, et qu'une session « Rester connecté » est toujours ouverte.

## 5. Ce que ces essais ne disent pas encore

- **Beaucoup de personnes en même temps sur le site en service** : la partie 0 mesure l'essai de charge sur un serveur jetable lancé dans le conteneur, avec les processeurs de cette machine, pas le site en service lui-même (jamais de charge sur lui depuis cette session).
- **Paiement et appels** : désactivés sur ce serveur pour l'instant.

## Compte rendu attendu

Un tableau court : mesure, valeur, repère, verdict (« conforme » ou « écart »), puis les écarts détaillés (gravité, constat, correction proposée) et ce qui n'a pas pu être mesuré. Le propriétaire le rapporte dans la conversation de développement.
