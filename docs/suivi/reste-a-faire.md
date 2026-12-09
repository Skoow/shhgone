# Reste à faire (tenu à jour : on retire ce qui est fait)

Mis à jour le 9 décembre 2026.

## Bloquant avant toute mise en ligne
- [ ] Test « le serveur ne voit rien » : la table `salons_reprise_entree` (lot 3) doit être déclarée et
  contrôlée. Correction en cours.
- [ ] Suite complète au vert sur un même commit, qui deviendra la version : vitest, check, build, build:demo,
  Playwright, `go test -race`, lint-deploy.

## En cours (code)
- [ ] Messagerie des salons, phase 2 :
  - salons connectés ensemble (20 au plus) ;
  - appel qui sonne partout, et bandeau « Appel en cours » ;
  - non-lus en direct et titre de l'onglet ;
  - notifications génériques ;
  - « 1/3 lu », Rechercher, thème dans ⚙ ;
  - corriger le filtre « Créés par moi » sur deux lignes et la carte « Invitez ».
- [ ] QR « à scanner seulement » : retirer le partage en image.
- [ ] Relais TURN en TLS sur le port 443, puis la tâche du propriétaire (DNS et certificat).
- [ ] Relancer la matrice d'appels (Chromium, WebKit, Firefox) avec le wasm reconstruit.

## Prochain chantier (après validation du propriétaire)
- [ ] Couche post-quantique SFrame sur les appels, avec refus si le navigateur ne la prend pas en charge :
  conception et revue de bibliothèque en cours, puis implémentation.
- [ ] Masquer quand on parle : retirer `ssrc-audio-level` et passer Opus en débit constant.

## À décider par le propriétaire
- [ ] Bibliothèque de chiffrement SFrame : nouvelle exception à la règle « aucune crypto maison ».
- [ ] Notifications quand le site est fermé (Web Push, service tiers) : recommandation, non.
- [ ] Barre du bas sur téléphone : ordre fixe (recommandé) ou alphabétique.
- [ ] « Nouveau partage » en bouton à part, hors du menu alphabétique (recommandé).
- [ ] Audit, points faibles :
  - drapeau `vocal` visible du serveur ;
  - le test bloquant des pièces doit passer par le vrai format.

## Code serveur restant
- [ ] Commande d'administration : révoquer un pass par son empreinte Q.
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
