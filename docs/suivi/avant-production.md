# Avant la production : liste pas à pas (30 novembre 2026)

Ce qui reste entre l'état du dépôt et une ouverture au public. Chaque ligne dit **qui** agit. Les renvois « README » visent `deploy/README.md`. Aucun secret ne passe par une conversation : le propriétaire les tape dans sa propre fenêtre SSH (`sudo deploy/secret.sh`).

Ordre conseillé : **ouvrir d'abord sans paiement** (partages, salons, comptes ; étapes 1 à 5), puis le paiement et les appels (étape 6).

## 1. Comptes et accès (propriétaire, une fois)

- [ ] Double authentification (passkey de préférence) sur GitHub, OVH et les boîtes mail ; domaine verrouillé chez OVH.
- [ ] Notifications de `contact@shhgone.com` activées sur le téléphone (signalements : délais légaux de 24 h et 1 h, README §4 « Détruire un lien depuis un téléphone »).
- [ ] Application SSH sur le téléphone avec la clé du poste, et un essai de `deploy/deploy.sh admin destroy -` sur un partage d'essai.
- [ ] Variable du dépôt `SHH_SONDE_HOTE` = `shhgone.com` (GitHub : Settings → Secrets and variables → Actions → Variables). **Sans elle, la sonde qui vérifie le site toutes les 15 min ne tourne pas** (elle est « ignorée » aujourd'hui) et aucune panne en semaine ne prévient personne. Une fois posée : un échec envoie l'e-mail d'échec de workflow de GitHub ; vérifier que ces e-mails ne sont pas filtrés.
- [ ] Jeton GitHub en lecture seule pour l'e-mail du lundi (README §4, puis `sudo deploy/secret.sh alerte_github_jeton`).

## 2. Sauvegarde hors du serveur (propriétaire ; bloquant)

- [ ] Choisir l'hébergeur de la sauvegarde (Scaleway prévu), le configurer (README §12.4), puis écrire son nom et son pays dans `docs/juridique/registre-traitements.md` (T8, ligne des sous-traitants : « [à désigner] »).
- [ ] Une restauration d'essai sur le serveur (README §12.5). La restauration est testée chaque nuit en CI, mais jamais encore sur la vraie machine.
- [ ] Copie hors ligne de `shh_comptes_cle`.
- La page Confidentialité annonce déjà cette sauvegarde quotidienne : elle doit être vraie le jour de l'ouverture.

## 3. Essai en préproduction sur le vrai serveur (le propriétaire tape, la vérification suit)

Rien n'a été rejoué sur le serveur depuis le renommage des adresses en anglais (D42-39) ni depuis le schéma 7 de `comptes.db` (D42-42 : migration en place, automatique, copie des bases faite avant par `deploy.sh`).

- [ ] `git fetch origin && deploy/preprod.sh <commit>` avec le commit donné par la conversation de développement (README §15.2).
- [ ] `sudo deploy/lien-acces.sh`, ouvrir le lien sur chaque appareil.
- [ ] Contrôles de la notice : README §7 (après chaque mise en ligne) et §15.4.
- [ ] Essais en conditions réelles, mesurés sur le serveur : `docs/suivi/essais-serveur-reel.md` (débit du disque chiffré, vrais envois de 2 Go mesurés pendant qu'ils ont lieu, coupure réseau, redémarrage).
- [ ] Session de vérification du serveur : lui donner `docs/suivi/verification-serveur.md` (contrôles en lecture seule, aucun secret, compte rendu à rapporter ici).
- [ ] Sur **un iPhone (Safari) et un Android (Chrome)**, en vrai :
  - envoyer une photo, une vidéo filmée, un vocal, un fichier de plus de 1 Gio ; ouvrir le lien sur l'autre appareil ;
  - créer un compte par passkey, se déconnecter, se reconnecter ; ajouter une deuxième passkey ; la retirer ; essayer la clé de récupération ;
  - créer un salon, y entrer depuis l'autre appareil, messages, photo, vocal ; 3 mots de passe faux depuis un troisième réseau (blocage de 24 h de cette connexion seulement) ;
  - couper le réseau pendant un envoi, le remettre (reprise) ; fermer puis rouvrir l'onglet d'un salon (retour sans mot de passe).
- [ ] Redémarrer la machine (README §5) : partages, salons et sessions retrouvés.
- [ ] Première installation qui suit le lot de corrections du 16 décembre (tâche 14, décision 34 : description d'un
  salon absente → 204 au lieu de 404) : une page de salon ouverte avant l'installation (ancien script en cache) prend
  ce 204 pour une erreur et ne peut plus créer la description du salon jusqu'au rechargement de la page. Rien de
  perdu ; recharger la page suffit. À vérifier sur un salon ouvert pendant l'installation en préproduction.

## 4. Textes légaux (propriétaire, juriste)

- [ ] Mentions légales complètes (aujourd'hui « En cours de rédaction ») : nom, statut, adresse, SIREN, directeur de la publication, hébergeur.
- [ ] Relecture par un juriste des Conditions, de la Confidentialité et de la page Signaler ; avis sur la conservation des données de connexion et sur les salons (`docs/juridique/`).
- [ ] Déclaration de cryptologie à l'ANSSI (fourniture d'un moyen de cryptologie) : à faire ou à écarter avec le juriste.
- [ ] `docs/juridique/avant-la-vente.md` : seulement avant le paiement.

## 5. Ouverture sans paiement (propriétaire)

- [ ] Au moins 30 jours après l'achat du domaine.
- [ ] README §15.5, dans l'ordre : Release `web-v1.0.0`, retrait de la barrière, installation, suppression du jeton.
- [ ] Depuis un autre réseau : `curl -sI https://shhgone.com/` rend 200, sans `X-Shhdrop-Etat`.
- [ ] Search Console et Bing (README §15.5.1).
- [ ] Retirer l'accès `sudo` de développement ; retirer les branches de préproduction des workflows.

## 6. Paiement et appels (après l'ouverture)

- [ ] Franchise en base de TVA confirmée avec le comptable (D42-53 : aucun réglage ; seuil de l'art. 293 B du CGI à surveiller), CGV relues, médiateur de la consommation, mentions du vendeur dans `web/src/paiement/note.ts` (tant qu'elles portent « [À COMPLÉTER] », `deploy.sh` refuse un paiement réel).
- [ ] **D42-44, D42-54 (1er décembre)** : paiement unique en cryptomonnaie seulement, par **OxaPay** (redirection ; BTCPay Server abandonné). Reste à faire avant toute vente : compte marchand OxaPay ; lire ses conditions d'utilisation, sa politique de confidentialité et son pays d'établissement (non vérifiés, risque D42-54) ; poser la clé (`sudo deploy/secret.sh shh_oxapay_cle`) ; régler la clé chez OxaPay (couverture des paiements insuffisants à 0 %, README deploy §13.2).
- [ ] TVA (D42-53) : franchise en base, sans réglage ; au-delà du seuil de l'art. 293 B du CGI, la TVA serait due (crypto comprise) : voir `docs/juridique/avant-la-vente.md`. Effacer de `deploy/.env` l'ancienne ligne du régime de TVA, s'il en reste une (refusée par `deploy.sh` et par le serveur, qui disent laquelle).
- [ ] En préproduction, dans le bac à sable d'OxaPay (README deploy §13.4) : achat, retour « Paiement reçu », envoi Plus ou Pro, paiement partiel ou en retard, remboursement fait à la main (révocation par `cd /opt/shhdrop && sudo deploy/deploy.sh admin paiement revoquer <commande>`, README deploy §4).
- [ ] Appels : ports du relais ouverts (README §14), puis un appel audio et vidéo **entre deux réseaux différents** (4G et Wi-Fi), sur téléphone.
- [ ] Passage au réel : README §13 (base d'essai écartée) ; retirer l'étiquette « bientôt » de `web/src/ui/OffersStrip.svelte`.

## Ce qui a été vérifié sans le serveur réel

- Tests Go, site (unitaires, bout en bout avec le vrai binaire), navigateur (Chromium et WebKit en CI), restauration de sauvegarde, reproductibilité de l'image : au vert en CI.
- Charge locale (`web/e2e/charge.test.ts`) : 150 personnes simultanées (2 Mio chacune), 6 envois simultanés de 500 Mio et 4 de 1 Gio, relus en entier : aucun refus, mémoire du serveur sous 400 Mo (sous 100 Mo pour les gros fichiers).
  - 3 décembre (machine partagée, charge 13 à 40) : partages 146 puis 148 réussis sur 150, pic 213 puis 333 Mio, aucune réponse d'erreur du serveur. Les échecs sont du banc, pas du serveur : 150 Argon2id bloquent la boucle de Node plus de 60 s, le serveur ferme les connexions inactives (IdleTimeout), Node réutilise une connexion fermée, et un POST (finalize, unlock) n'est pas rejoué.
  - Salons (nouveau, `SHH_CHARGE_SALONS`) : 100 salons de 4 membres, 20 messages chacun envoyés en même temps. 100 salons pleins sur 100 (entrées 2 par 2, en 224 s). 8 000 messages et 24 000 lectures sur 24 000 en 18 s, sans écart. Latence médiane 1 ms, 95e centile 67 ms, maximum 158 ms. Mémoire 54 Mio avec les salons pleins, pic 67 Mio. CPU du serveur 11 s.
- Non vérifiable d'ici : vrais téléphones, vraie caméra, vraies passkeys du système, appels à travers un vrai réseau, prestataires de paiement, débit du serveur réel.
