# Essais en conditions réelles sur le serveur (préproduction)

À donner tel quel à la session Claude ouverte **sur le serveur**. But : mesurer ce que la CI de GitHub ne peut pas dire, c'est-à-dire ce que tient **cette machine-là**, avec son disque chiffré, son réseau et ses réglages. La CI prouve que le code est juste ; ces essais disent s'il est assez rapide et assez solide ici.

À faire **tant que le site est en préproduction** (fermé au public, aucune donnée réelle). Une fois le site ouvert, ne garder que la partie 1.

## Règles pour cette session

- **Aucun secret** : ne jamais lancer `deploy/lien-acces.sh`, `deploy/admin-jeton.sh`, `deploy/secret.sh <nom>` ; ne jamais afficher un fichier de `/etc/shhdrop`, de `<SHH_DATA_ROOT>/secrets`, ni `deploy/.env` en entier.
- **Aucune adresse IP** dans le compte rendu.
- **Ne rien changer** aux réglages, aux conteneurs ni aux bases. Les seules écritures permises sont le fichier d'essai de la partie 2, effacé aussitôt.
- Chaque mesure est rapportée avec la sortie de la commande, pas avec une impression.
- Un chiffre anormal se **signale** (gravité, constat, correction proposée) ; il ne se corrige pas ici.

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

Repères tirés des essais de charge locaux (30 novembre) : le serveur reste sous 100 Mo de mémoire pendant des envois de 500 Mo à 1 Gio, et sous 400 Mo avec 150 personnes en même temps ; sa limite est 1 Gio. Un pic au-dessus de 600 Mo, un redémarrage, ou un envoi qui ne reprend pas après la coupure sont des écarts à signaler.

## 4. Redémarrage (README §5, le propriétaire décide du moment)

Après un redémarrage de la machine et le déverrouillage du volume par le propriétaire : `sudo deploy/etat.sh`, puis vérifier avec lui qu'un partage créé avant le redémarrage s'ouvre encore, qu'un salon ouvert avant reprend, et qu'une session « Rester connecté » est toujours ouverte.

## 5. Ce que ces essais ne disent pas encore

- **Beaucoup de personnes en même temps sur cette machine** : il n'existe pas encore d'outil pour le simuler ici (l'essai de charge de la CI lance son propre serveur jetable, pas celui-ci). Un outil dédié est à écrire dans la conversation de développement.
- **Paiement et appels** : désactivés sur ce serveur pour l'instant.

## Compte rendu attendu

Un tableau court : mesure, valeur, repère, verdict (« conforme » ou « écart »), puis les écarts détaillés (gravité, constat, correction proposée) et ce qui n'a pas pu être mesuré. Le propriétaire le rapporte dans la conversation de développement.
