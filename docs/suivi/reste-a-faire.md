# Reste à faire (tenu à jour : on retire ce qui est fait)

Mis à jour le 10 décembre 2026.

## Version 1.0.6 (correctif d'installation)
L'installation de la 1.0.5 s'est arrêtée le 10 décembre : « ARRÊT : des fichiers ont changé ».
Rien de suspect : les 328 fichiers changés sont ceux de la mise à jour, mais le contrôle n'en listait
que 200 et ne pouvait donc pas accepter les 128 autres (corrigé : `integrite.sh verifier
--sans-courriel` liste tout). Le site tourne toujours en 1.0.4. **Ne pas lancer `urgence.sh
integrite`** pour ce cas : il prendrait la mise à jour pour une compromission.
L'étiquette `web-v1.0.5` reste en place, sans être installée.

Commandes, dans l'ordre (serveur : en root, `sudo -i`, dans sa propre fenêtre SSH) :
1. Fait le 10 décembre : copie du dépôt remise sur la 1.0.4, droits de tous les fichiers du dépôt remis
   à ceux de git (644 et 755 ; les 0600 venaient de la 1.0.1), base d'intégrité refaite avec la liste
   exacte (`61af-6886-16f6-7d29`), contrôle « rien de changé ».
2. PC (`C:\Users\Skoo-PC\shhgone`), quand la conversation donne le commit (CI verte) :
   `git fetch origin`, `git tag web-v1.0.6 <commit>`, `git push origin web-v1.0.6`.
3. Serveur : `cd /opt/shhdrop && git fetch origin && deploy/maj.sh 1.0.6 <commit>`.
4. Serveur, après l'installation :
   - `rm /root/attendu-1.0.4` (liste qui ne sert plus) ;
   - versions du système, à recopier dans la conversation (pas des secrets) :
     `. /etc/os-release; echo "$PRETTY_NAME"; uname -r; auditctl -v; mawk -W version 2>&1 | sed -n 1p; ssh -V`
   - facultatif : jeton GitHub du rapport du lundi, `deploy/README.md` « Jeton GitHub en lecture
     seule » étapes 1 à 5, puis `cd /opt/shhdrop && deploy/secret.sh alerte_github_jeton` (saisie masquée) ;
   - facultatif : `SHH_VOLUME_UUID` : `blkid -t TYPE=crypto_LUKS`, ligne `SHH_VOLUME_UUID=<id>` dans
     `/opt/shhdrop/deploy/.env`, puis `deploy/integrite.sh verifier --sans-courriel` ; si la liste ne
     montre que `changé : /opt/shhdrop/deploy/.env`, mettre cette ligne seule dans `/root/attendu-env` et
     `deploy/integrite.sh refaire --attendu /root/attendu-env "deploy/.env modifié"`, puis `rm /root/attendu-env` ;
   - e-mail d'essai : `/opt/shhdrop/deploy/alerte.sh --essai` ;
   - `reboot` au moment choisi (règles d'audit) ; l'e-mail « le serveur a redémarré » qui suit est normal.

## En cours (code)
- [ ] Messagerie des salons, phase 2 (demandes du propriétaire du 10 décembre, choix techniques délégués) :
  - tous les salons de la liste restent connectés, un WebSocket par salon (décision du
    propriétaire du 10 décembre : une connexion commune relierait les salons d'une personne aux
    yeux du serveur). Fait : 32 WebSocket par adresse (au lieu de 8), 64 par /48. Reste : le site
    garde tous les salons connectés, ceux en arrière-plan allégés ;
  - un appel qui sonne quel que soit le salon ouvert, et bandeau « Appel en cours » ;
  - non-lus en direct : pastille avec le nombre sur la ligne de chaque salon, dans la colonne de
    gauche (logo, nom du salon, membres) ; pas dans le titre de l'onglet ;
  - notifications pendant que le site est ouvert : « Nouveau message » par défaut ; réglage pour
    montrer le nom du salon, sa photo et l'auteur ; jamais le texte du message ;
  - « 1/3 lu », Rechercher, thème dans ⚙.
- [ ] Tout sur le port 443, une seule adresse IP (demande du propriétaire du 10 décembre) : appels
  ET HTTP/3 sur l'UDP 443, ports 3478 et 49160-49999 fermés de l'extérieur ; restent 22, 80, 443.
  Tri des paquets dans le noyau (nftables, déjà utilisé), pas de programme maison sur le chemin :
  le premier paquet d'un flux UDP 443 décide (deux premiers bits à 00 : STUN, vers le relais ;
  sinon QUIC, vers Caddy), puis tout le flux suit (conntrack) ; l'adresse d'origine est gardée.
  À prouver par des tests : HTTP/3 et appels ensemble, limites par adresse intactes, trafic entre
  deux relais dans le serveur, essais sur vrais appareils. Secours TCP 443 pour les appels
  (réseaux sans UDP) : module Caddy `caddy-l4`, seulement après revue de chaîne d'approvisionnement.
  Validé par le propriétaire le 10 décembre (nftables pour l'UDP, caddy-l4 pour le secours TCP).
  HTTP/3 partout où le navigateur le prend : pages, fichiers, envois et réceptions des partages
  (vérifier l'annonce Alt-Svc et le repli HTTP/2). Connexion des salons : WebSocket ne passe pas
  en HTTP/3 dans les navigateurs ; WebTransport seulement s'il marche dans TOUS les navigateurs
  (Safari compris), sinon WebSocket gardé (même règle que le post-quantique des appels).
- [ ] Relancer la matrice d'appels (Chromium, WebKit, Firefox) avec le wasm reconstruit.

## Prochain chantier (après validation du propriétaire)
- [ ] Couche post-quantique SFrame sur les appels : reportée à une prochaine version (décision du
  propriétaire, 9 décembre). Seulement si le choix marche dans TOUS les navigateurs (Brave, Firefox,
  Chrome, Safari, Edge ; PC, Mac, iPhone, Android) ; sinon, on ne la met pas. Conception à reprendre.
- [ ] Masquer quand on parle : retirer `ssrc-audio-level` et passer Opus en débit constant. Même
  condition : reporté, seulement si compatible avec tous les navigateurs.

## À décider par le propriétaire
- [ ] Bibliothèque de chiffrement SFrame : nouvelle exception à la règle « aucune crypto maison ».
- [ ] Barre du bas sur téléphone : ordre fixe (recommandé) ou alphabétique.
- [ ] « Nouveau partage » en bouton à part, hors du menu alphabétique (recommandé).
- [ ] Audit, points faibles :
  - drapeau `vocal` visible du serveur ;
  - le test bloquant des pièces doit passer par le vrai format.

## Code serveur restant
- [ ] Facultatif : journal des suppressions côté serveur.

## Tâches du propriétaire (serveur et essais)
- [ ] Sauvegardes : rétention de 30 jours chez le fournisseur de stockage.
- [ ] OxaPay : aucune clé de retrait, 2FA, liste blanche.
- [ ] Commandes du serveur pour la 1.0.6 : voir « Version 1.0.6 » en haut.
- [ ] Essais d'appels sur de vrais appareils : `docs/suivi/essais-appels.md`, entre iPhone, Android, Windows,
  Mac, Chrome, Safari, Firefox, Edge et Opera.
- [ ] QR : essai de lecture avec l'appareil photo d'un iPhone et d'un Android.
