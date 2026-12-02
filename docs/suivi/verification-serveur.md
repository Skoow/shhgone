# Vérification sur le serveur après une mise à jour (session de vérification du serveur)

À donner tel quel à la session de vérification ouverte **sur le serveur**, après `deploy/preprod.sh <commit>` ou `deploy/deploy.sh …` lancé par le propriétaire. But : dire, preuves à l'appui, si la version installée tourne comme prévu. Les renvois « README » visent `deploy/README.md`.

## Règles pour cette session

- **Lire, ne rien changer** : aucune modification de fichier, de réglage, de conteneur ni de base. Un écart se **signale** (gravité, endroit, constat, correction proposée), il ne se corrige pas ici.
- **Aucun secret** : ne jamais lancer `deploy/lien-acces.sh`, `deploy/admin-jeton.sh` ni `deploy/secret.sh <nom>` (ils refusent sans terminal), ne jamais afficher un fichier de `/etc/shhdrop` ni de `<SHH_DATA_ROOT>/secrets`, ni `deploy/.env` en entier. `sudo deploy/secret.sh --liste` est permis (noms seulement).
- **Pas de suite de tests de développement ici** : les tests Go, du site, de bout en bout et navigateur ont tourné dans la CI sur ce commit exact ; ils lancent leur propre serveur jetable et n'ont rien à faire sur la machine de production. **Aucun test de charge** sur ce serveur.
- **Aucune adresse IP** dans le compte rendu.
- Rien n'est « bon » sans la sortie de la commande qui le prouve.

## 1. La bonne version est installée

```sh
cd /opt/shhdrop
sudo deploy/etat.sh
cat deploy/.release.commit
git log -1 --format='%H %s' "$(cat deploy/.release.commit)"
```

Attendu : le commit est celui donné par la conversation de développement (40 chiffres, le même) ; `etat.sh` dit préproduction ou production comme voulu, conteneurs en marche, certificat valide, volume chiffré ouvert, disque avec de la marge, secrets attendus présents.

## 2. Contrôles de la notice

- README §7, points 3, 6, 7 et 8 (sur le serveur) : `/healthz` non exposé, aucun journal de conteneur, rien dans `/var/log/journal`, `noatime`, pas de mémoire d'échange, dates des fichiers chiffrés au 1er janvier 1970. Le point 6 demande l'adresse du propriétaire : c'est lui qui lance cette ligne-là, pas cette session.
- README §7, contrôle TLS par `shhcheck` (dernier bloc) : « TLS 1.3, X25519MLKEM768 ».
- README §7, points 1, 2, 4 et 5 (en-têtes, quotas, TLS, DNS) : ils se font **depuis un autre poste**. En préproduction, le site répond la page de maintenance sans le témoin d'accès : le dire, ne pas chercher à contourner la barrière.
- README « Intégrité du serveur » : le dernier contrôle de la nuit est sans différence.

## 3. Ce que cette version change, à regarder de près

Depuis la dernière version installée sur le serveur :

1. **Adresses en anglais (D42-39)** : routes `/send`, `/room`, `/account`, `/pricing`, API `/api/rooms/…`, `/api/payment/…`. Les anciennes adresses françaises ne doivent plus répondre comme des pages du site.
2. **Base des comptes au schéma 7 (D42-42)** : migration automatique au démarrage, copie des bases faite avant par le script d'installation (`bases.sh`). Attendu : le serveur a démarré sans erreur de schéma, et la copie d'avant migration existe (README §3.4, D42-32).
3. **Paiement** : fermé tant que les mentions du vendeur portent « À COMPLÉTER » ; `etat.sh` doit le dire fermé (ou en essai si `SHH_PREPROD_PAIEMENT_ESSAI=1`).
4. **Sauvegarde** : README §12.4, la sauvegarde de la nuit existe et date de moins de 24 h (si elle est configurée ; sinon le signaler comme point bloquant de `docs/suivi/avant-production.md` §2).

## 4. Ce que cette session ne peut pas vérifier

À laisser au propriétaire, sur de vrais appareils, avec le lien d'accès qu'il ouvre lui-même (`docs/suivi/avant-production.md` §3, README §15.4) : envoi et ouverture d'un partage, compte par passkey, salon sur deux appareils, coupure réseau pendant un envoi, redémarrage de la machine, paiement d'essai, appel entre deux réseaux.

## 5. Compte rendu attendu

Une liste courte : pour chaque contrôle, « conforme » avec la ligne de sortie qui le prouve, ou « écart » avec gravité, endroit, constat et correction proposée ; puis ce qui n'a pas pu être vérifié et pourquoi. Le propriétaire rapporte ce compte rendu dans la conversation de développement.
