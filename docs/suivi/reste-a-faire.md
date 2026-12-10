# Reste à faire (tenu à jour : on retire ce qui est fait)

Mis à jour le 10 décembre 2026.

## Version 1.0.5
- [ ] Étiquette `web-v1.0.5` à poser par le propriétaire sur `248d5473b49cc04d91d01e40d10fa79acdcb356e`
  (CI verte, tests navigateur compris), puis installation sur le serveur.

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
- [ ] `auditctl -v` sur le serveur.
- [ ] OxaPay : aucune clé de retrait, 2FA, liste blanche.
- [ ] Jeton GitHub du rapport hebdomadaire (`alerte_github_jeton`), à saisir masqué dans sa propre fenêtre SSH.
- [ ] `rm /root/attendu-1.0.4`.
- [ ] Ajouter `SHH_VOLUME_UUID` au `.env`.
- [ ] Essais d'appels sur de vrais appareils : `docs/suivi/essais-appels.md`, entre iPhone, Android, Windows,
  Mac, Chrome, Safari, Firefox, Edge et Opera.
- [ ] QR : essai de lecture avec l'appareil photo d'un iPhone et d'un Android.
