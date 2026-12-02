# Point de reprise du travail (30 novembre 2026)

À lire en premier pour reprendre le travail là où il s'est arrêté. Les règles du projet restent dans `docs/regles-projet.md` ; la spécification dans `docs/conception/specs/`.

## 1. État de `main`

- Dernière version poussée : voir `git log` (tous les travaux du 28 au 30 novembre fusionnés).
- **Liste d'ouverture pas à pas** : `docs/suivi/avant-production.md` (30 novembre).
- Mise à jour de la préproduction (session sur le serveur) : `git fetch origin puis deploy/preprod.sh <commit complet>` ; le commit complet se lit par `git rev-parse <court>` après le `git fetch`.
- `shares.db` est au schéma 7 ; le retour arrière restaure désormais une copie des bases (§ 2.2).
- Prochain numéro de décision libre au registre : **D42-69**.
- **Compte et offres (2 décembre, D42-65, décisions du propriétaire)** : « Rester connecté » retiré (session toujours gardée sur l'appareil, chiffrée, jusqu'à « Se déconnecter ») ; « Effacer les données de cet appareil » retiré de la page Compte ; encadré du QR code court (titre, deux étapes, note Bluetooth) ; champ Pseudo : bulle sur la coche ou la croix, ligne rouge du motif précis ; page Offres : les trois colonnes mises en valeur ; **compte exigé pour acheter** : `/pricing` mène à `/pricing/buy` (application), qui demande la connexion, et la commande exige la session (`X-Shh-Session`), le pass étant rattaché au compte dès la commande. Reste : avis de l'avocat (T9 : lien compte ↔ offre achetée) ; essai réel du parcours d'achat avec OxaPay.
- **Appels gratuits (2 décembre, D42-66, version 1.0.2)** : 2 minutes par appel puis 30 minutes d'attente par salon, coupure faite par le relais à l'échéance des identifiants ; Plus ou Pro : sans limite pour ce siège (un jeton par siège et par salon) ; écran d'appel plein écran, sons, message vocal (voix locale seulement). Reste : essai sur un vrai iPhone et un vrai Android ; surveiller la charge du relais.
- **Retouches salon et appels (2 décembre, D42-68)** : décompte de la bulle en haut, en italique, bulle qui pâlit avant de s'effacer ; Décrocher à gauche ; boutons d'appel nommés et de même taille ; barre réduite revue ; textes de l'accueil (lien prêt, salon à deux ou plus).
- **Sonnerie et écran d'appel (2 décembre, D42-67)** : choix de qui appeler, carte d'appel entrant (décrocher vert, refuser rouge), sonnerie, ajouter un participant, écran d'appel centré (photos, halo de couleur, gros boutons), barre réduite avec les participants en petit ; accueil revu sur téléphone. Reste : essai sur de vrais téléphones (sonnerie, vibration, son bloqué avant un geste).
- **Salon, renouvellement (2 décembre, D42-64, décision du propriétaire)** : « Renouveler le salon » réservé à Plus et Pro, vérifié par le serveur sur un jeton anonyme (comme les appels ; 402 `offre_requise` sans jeton), aucun lien identité ↔ salon ; durée maximale d'un salon : 24 h pour toutes les offres (seuls les partages durent plus).
- **Salon, écrans (2 décembre, D42-63, décisions du propriétaire)** : échéance arrondie au quart d'heure inférieur (« 24 h 03 » venait de l'arrondi supérieur du serveur ; les partages le gardent, à trancher) ; « Jusqu'à N personnes » à la création et sur « Salon prêt » ; écran d'entrée réduit à trois lignes et « Comment ça marche » (page Sécurité, section « Dans un salon »), sans champ de pseudo pour un compte ; « Signaler ce salon » à part (participants seulement, signaler fait toujours quitter) ; menu d'un message compact avec « ⋮ », fermé par un appui ailleurs, Échap ou le défilement ; liens du texte blancs soulignés fin ; QR centrés.
- **Salon (2 décembre, D42-62, décision du propriétaire)** : seul le créateur peut détruire le salon ; la bascule « Les participants peuvent détruire le salon » est retirée ; le serveur refuse tout jeton de membre sur `POST /api/rooms/destroy`, même pour un salon créé avec l'ancienne option ; `members_can_destroy` reste accepté et ignoré (format compatible, toujours `false` en réponse, 0 en base).
- **Bannissement, suite (2 décembre, D42-61, décisions du propriétaire)** : la passkey d'un banni reçoit, après vérification de sa signature, « Ce compte a été banni définitivement… l'offre payante qui y était attachée est perdue, sans remboursement » (sans adresse de contestation) ; seul le pseudo exact du banni reste indisponible (plus ses sosies) ; l'offre payante d'un compte connecté est rattachée au compte sur le serveur (`comptes_pass`) et révoquée au bannissement comme à la suppression du compte ; Conditions et Confidentialité mises à jour. Reste : avis de l'avocat (perte sans remboursement, absence de recours, DSA art. 17 et 20) ; le rattachement dépend de l'appareil (un client modifié peut ne pas présenter son pass).
- **Bannissement (2 décembre, D42-60, décision du propriétaire)** : un seul bannissement, définitif (plus de durées ni de suspension ; « lever » seulement, à la main) ; au bannissement, salons du compte et compte effacés tout de suite ; il ne reste que l'empreinte du pseudo, celles des passkeys (SHA-256), la date et le motif, qui rendent ce pseudo et ces passkeys indisponibles. Reste : faire valider par l'avocat la conservation sans limite de durée (registre T7) et le recours sans identifiant (DSA art. 17, 20) ; outil pour retrouver un bannissement par pseudo à décider.
- **Compte (2 décembre, D42-59, décision du propriétaire)** : la passkey du compte est toujours créée sur un téléphone ; sur ordinateur, création, ajout et récupération passent par le QR du navigateur (`cross-platform`, `hints: ["hybrid"]`), plus de « Créer avec cet ordinateur » ; une passkey d'ordinateur déjà existante reste utilisable à la connexion. Reste : test manuel du vrai QR (Windows, macOS ; iPhone, Android).
- **Juridique (2 décembre, D42-56, décision du propriétaire)** : rétractation retirée des pages (paragraphe et formulaire type) ; la case d'achat vaut demande d'exécution immédiate et renonciation expresse au droit de rétractation (« Je demande que l'offre commence dès le paiement et je renonce expressément à mon droit de rétractation. »), rappelée dans la note de vente et la description OxaPay et mention « micro-entreprise » retirée (« entrepreneur individuel », « EI » et « TVA non applicable, art. 293 B du CGI » gardés). **Risque légal élevé signalé** : sans information préalable dans les conditions (L221-5), la renonciation peut être contestée, délai prolongé de 12 mois (L221-20) et rien dû pour la période écoulée (L221-25) ; à faire valider par l'avocat avant la vente.
- **Tableau de bord (2 décembre, D42-57)** : historique quotidien sur disque (`stats.db`, 400 jours, seulement avec `SHH_ADMIN_LISTEN`), accueil (aujourd'hui, hier, 7 jours, courbes 7/30/90 jours), chiffre d'affaires estimé, santé (temps de réponse, jours de disque), alertes, « Erreurs et problèmes » par catégories fixes, versions du binaire. Non fait : dernière sauvegarde (illisible depuis le conteneur), date de construction (image reproductible), mises à jour des dépendances (Dependabot et CI).
- **Juridique (1er décembre, revue juridique, D42-55)** : éditeur entrepreneur individuel identifié dans les mentions légales par des emplacements `[À COMPLÉTER : …]` (bandeau gardé), confidentialité complétée (RGPD art. 13), rétractation au prorata (L221-25) avec formulaire type, retirée le 2 décembre (D42-56). Emplacements restants et ce que le propriétaire doit fournir : `docs/juridique/avant-la-vente.md` ; `deploy.sh` refuse la vente réelle tant qu'il en reste.

## 2. Travaux du 28 novembre

Tous fusionnés dans `main` le 28 novembre (plus aucune copie de travail en attente).

### 2.1 Mes partages / Mes salons, pseudo, fenêtres (D42-33) — fusionné

Deux pages `/shares` et `/rooms`, dates « Se termine le … (heure) », étiquettes En cours / Terminé, « Effacer l'historique », pseudo avec règles interactives (`PseudoField.svelte`), fenêtres « Arrêter votre abonnement ? » et « Supprimer définitivement votre compte ? » (« Aucun remboursement possible. »), page Téléchargements retirée, renouvellement arrêté d'office (pass sans jeton émis depuis 365 jours ; compte banni à sa connexion). À décider : seuils de la règle des 12 mois (mensuel : 330 jours éviterait le 13e prélèvement ; annuel : course possible le jour même ; « sans jeton » n'est pas « sans usage »). Playwright `salon`, `appel`, `finition` adaptés le 28 novembre, relancés le 29 avec la suite navigateur complète (§ 2.3).

### 2.2 Maintenance, reprise restante, retour arrière (D42-32) — fusionné

`deploy/maintenance.sh annoncer|annuler|etat` (bandeau, créations refusées 10 min avant, procédure de redémarrage dans `deploy/README.md` §5), pièces de salon reprenables, passkey orpheline signalée (`signalUnknownCredential`), copie et restauration des bases au retour arrière (`deploy/bases.sh`). `shares.db` au schéma 7. Non fait, volontairement : lien session ↔ passkey (n'épargnerait aucun geste). Pas encore essayé sur le vrai serveur (Docker) : le premier `deploy/preprod.sh` le fera.

### 2.3 Référencement et rapidité — fusionné le 28 novembre

Fait : référencement complet (aperçus de lien Open Graph locaux, JSON-LD sans donnée personnelle, `X-Robots-Tag: noindex` côté serveur, redirection des barres obliques finales) ; premier affichage mobile de l'accueil 3,75 s → 2,10 s.

Suite du 28 novembre (après-midi) :
- **Titre de l'accueil** : « Shhgone · Partage chiffré de bout en bout, sans compte » ; anglais « Shhgone · End-to-end encrypted sharing, no account needed » (fait).
- **Décalage à l'arrivée de la police** (fait) : CLS de l'accueil 0,18 à 0,35 → ≤ 0,003 de 320 à 1440 px, en français et en anglais. Causes : largeurs maximales en `ch` (le « ch » dépend de la police affichée : 293 px dans la police de repli contre 374 px en Mona Sans), titre anglais trop large pour 320 à 405 px, `html lang` remis un instant à « fr » sur `/en` le temps du dictionnaire anglais, légende de l'animation « Comment ça marche » qui changeait de hauteur d'une étape à l'autre, libellé « Photo or video » au bord de la coupure à 412 px. Test permanent : `home.spec.ts`, « police tardive ».
- **Poids JS de l'accueil : non fait, volontairement.** Mesure : script principal de 620 Ko (192 Ko en gzip), dont environ 164 Ko de salon et 82 Ko de compte. Les sortir demande soit un `import()` dynamique, interdit par la spec §28.3 (l'empreinte SRI de `index.html` doit fixer tous les scripts ; `check-dist` le refuse), soit des pages HTML séparées pour le compte et le salon, qui déconnecteraient à chaque changement de page une personne sans « Rester connecté » (session gardée en mémoire seulement). Gain estimé (≈ 80 Ko gzip, pas de changement du premier affichage, qui vient du HTML écrit au build) trop faible pour l'un ou l'autre. À reprendre seulement si les cartes d'import avec `integrity` deviennent disponibles partout (Chrome 127, Safari et Firefox récents) : chargement à la demande sans perdre la SRI.
- **Tests navigateur revus** (fait) : textes périmés (`pages.spec`, `home.spec` K8, `audit-1111`, `no-preview`, `send` interruption et 429, `icons-demo`, `drop` filigrane), boutons d'inscription sur ordinateur (`salon4`), course après « Se déconnecter » (`compte.demo`). Cause réelle trouvée : `drop.spec`, `send.spec` et 8 autres specs ne se chargeaient plus depuis D42-32 (`src/index.ts` → `transfer/api.ts` → `maintenance/etat.svelte.ts`, runes Svelte hors du site) ; relais sans Svelte `maintenance/signal.ts`, et règle `source-rules.test.ts` « src/index.ts sans Svelte ».
- `close.spec.ts:76` (feuille « Partager le lien » sans mot de passe, D42-28) et `ready.spec.ts:159` (adresse lue avant la fin de la navigation) corrigés ; ils étaient cachés, leurs fichiers ne se chargeaient plus. Instables sous charge (réussissent seuls) : `salon4`, `partages.spec.ts:259`, `appel.spec.ts:193`, `salon.spec.ts` (album).
- **Search Console et Bing** : marche à suivre écrite, `deploy/README.md` §15.5.1 (à faire par le propriétaire, ses comptes).
- **État du service** (D42-34, fait) : page `/status`, lien dans le pied de page, cinq services lus de `/api/status`.
- **Compte perdu, rappel de la clé** (D42-35, fait) : question de l'accueil, ligne de Contact, « Vérifier ma clé » et rappel tous les 6 mois (vérification sur l'appareil, rien de la clé envoyé).
- **Essais « utilisateur réel » hors salon** (28 novembre) : compte rendu (document retiré le 2 décembre) ; les 23 constats corrigés (sauf n° 21, laissé tel quel), ouvertures en direct (D42-36). Seconde campagne le soir : 15 types de fichiers, 300 Mo et 2 Gio (identiques octet pour octet), refus au-delà de 2 Gio, serveur tué pendant l'envoi et le téléchargement (reprises correctes), vocal, photo et vidéo, échéance pendant la lecture ; 5 corrections (élément trop gros, durée des vocaux, quota du jour annoncé comme une coupure, expiré annoncé « supprimé », « Rouvrir ») puis (D42-37) texte brut lisible, limite du jour connue avant l'envoi, « Détails » du nettoyage (constat n° 21), mot de passe masqué et coche animée sur « Lien prêt ». Prochain essai : le salon (vérifier la durée des vocaux dans `routes/salon/Piece.svelte`).
- **29 novembre** : salon sans destruction par mots de passe faux (D42-38 : 3 essais par connexion puis 24 h ; preuve anti-robot exigée à partir de 5 essais faux au total ; créateur et membres qui reviennent non concernés), adresses des pages et de l'API en anglais (D42-39), tests du compte stabilisés. Suite navigateur complète : 1 167 réussis, 0 échec ; Go, vitest (2 056) et e2e au vert. Non vérifié ici : `deploy/test-preprod.sh` (Caddy absent de la machine de développement ; le `Caddyfile` ne change que le chemin des webhooks).
- **30 novembre** : audit de sécurité interne (D42-40, : aucune faille critique ni élevée, constats corrigés ou acceptés) et relecture générale du paiement, du salon, du compte et de la CI (D42-41) faits et fusionnés. CI : tests navigateur (Playwright, Chromium et WebKit) lancés chaque nuit à 03:37 UTC en plus du lancement à la main, sans s'annuler avec les envois ; test de sauvegarde et de restauration des bases (`make test-restauration`) ajouté à la CI. Test de charge (`web/e2e/charge.test.ts`, lancé à la main, jamais en CI) : 150 utilisateurs simultanés, 150 partages réussis sur 150, mémoire du serveur 353 Mo au plus (résultats dans le document d'audit). **Restent à trancher par le propriétaire** (document d'audit, constats 3, 10, 11 et 12) : signalements (qui a le lien et le mot de passe peut multiplier les ouvertures, donc les voix) ; identifiants du relais d'appel (TURN) valables 6 h, y compris pour un membre exclu ; retour en arrière d'un coffre non détecté d'une connexion à l'autre sans « Rester connecté » ; `K_lien` d'un partage sans mot de passe gardé en clair dans le `sessionStorage` de l'onglet.
- **1er décembre (D42-43)** : avis RUSTSEC-2026-0620 lu, exception confirmée ; une voix de signalement par connexion ; plus grands `gen` vus gardés sur l'appareil ; pas de reprise d'un envoi après fermeture de l'onglet (décidé) ; identifiants du relais TURN valables 4 h au lieu de 6 (pas de révocation immédiate) ; **périodes de date à date** (mois et an du calendrier : `ajouterMois`, `crediter` ; conditions de vente et note de vente mises à jour). Restent ouverts : salon gratuit gardé ou non (avis donné : le garder) ; `K_lien` en `sessionStorage` (accepté).
- **Paiement, état au 1er décembre (D42-54)** : prestataire **OxaPay** (redirection vers `https://pay.oxapay.com/…`), codé : `server/internal/paiement/oxapay.go` (facture, webhook HMAC-SHA-512, relecture du paiement avant tout crédit), route `POST /api/payment/webhook/oxapay`, relais de sortie `relais-oxapay`, clé `secrets/shh_oxapay_cle` (deploy/secret.sh). BTCPay Server abandonné. Tant que la clé n'est pas posée, aucun paiement possible (« Bientôt »). À faire par le propriétaire : compte marchand OxaPay, lecture de ses conditions et de sa juridiction, clé posée, essai en préproduction (README deploy §13.4 ; bac à sable et relecture des factures d'essai non vérifiés). Gardés : pass au porteur, offres et limites, jetons anonymes, accès offerts, révocation à la main, `paiements.db`, page Offres. `SHH_PAIEMENT=1` n'ouvre que cela (aucune vente). En attente du propriétaire : monnaies au lancement (Bitcoin seul conseillé). TVA : franchise en base, sans réglage (D42-53 ; seuil de l'art. 293 B à voir avec le comptable avant la vente). Restent à décider : `premiere_ouverture` et salons payants (non codés, non vendus), réserve de stockage séparée pour le payant.
- **Dépendances** : `curve25519-dalek` 5.1.0 (avis RUSTSEC-2026-0620) ; exception écrite pour la 4.1.3 (`engine/.cargo/audit.toml`, réexamen au plus tard le 11 décembre, texte de l'avis à relire par le propriétaire : rustsec.org injoignable depuis la machine de développement).
- **Barrière de préproduction** : non levée (voir § 4, « Par le propriétaire » ; demande du 28 novembre en attente des conditions du `deploy/README.md` §15.5).

Restes à décider :
- `/room` pourrait être écrite au build et indexée à l'ouverture ;
- spec UI §12.5 assouplie (balises `og:*` sur les pages publiques) : à confirmer.

Audit SEO initial (titres, descriptions, `hreflang`, `canonical`, `noindex` des écrans d'application, sitemap, `robots.txt`, Open Graph, JSON-LD sans donnée personnelle, préproduction non indexée) et mesures Lighthouse avant/après (mobile et ordinateur) avec améliorations (poids JS, chargement différé du moteur, images, police, compression, cache en production seulement ; préproduction gardée en `no-store`). Liste de ce que le propriétaire fera à l'ouverture (Search Console et Bing par enregistrement DNS TXT, sitemap).

### 2.4 À lancer ensuite : noms, images et rangement des partages et des salons (demande du 28 novembre)

Demande du propriétaire :
- Nommer un partage de fichiers ou un salon (facultatif) à la création, ou après coup dans « Mes partages » / « Mes salons » (petit crayon), par son créateur. Exemples : « Entre amis », « Projet privé », « Carrosserie ».
- Le nom se met à jour **pour tous ceux qui sont dans le salon ou le partage**, pour qu'un membre qui a plusieurs salons sache à quoi chacun correspond.
- Plus tard : une image (logo) par salon, l'ordre des salons modifiable (épingler en premier), une couleur par salon (contour de la carte) pour le repérer d'un coup d'œil.

Points de conception à trancher avant de coder (proposer au propriétaire) :
1. **Nom et image d'un salon** : le protocole salon v3 n'a pas de nom. Les faire passer **chiffrés de bout en bout** (message applicatif MLS du créateur, gardé dans l'état du groupe), jamais lisibles par le serveur ; mis à jour chez tous les membres ; image ré-encodée sur l'appareil et bornée en taille comme la photo de profil. Les apps (moteur Rust commun) doivent suivre le même format : vecteurs communs.
2. **Nom d'un partage** : il existe déjà (§29.3), chiffré dans le manifeste, posé à la création et vu par le destinataire. Le changer après coup **pour le destinataire** demande une nouveauté (étiquette chiffrée modifiable par le lien de gestion, que le serveur garde sans pouvoir la lire). Le renommer **seulement dans sa propre liste** est simple (coffre local / compte).
3. **Les membres n'ont pas de liste de leurs salons** : « Mes salons » ne liste que ceux qu'on a créés (D42-30, liste `rejoints` vidée). Pour qu'un membre voie ses salons avec leur nom, il faut une liste « salons rejoints » (appareil + coffre du compte), à décider (confidentialité : lien d'invitation gardé, jamais le mot de passe).
4. **Ordre, épingle, couleur** : préférences de chaque personne, gardées sur l'appareil et dans le coffre du compte ; rien sur le serveur.
5. Prochain numéro de décision libre : D42-61.

### 2.5 À lancer ensuite : listes du créateur, du destinataire et du membre (demande du 28 novembre)

Demande du propriétaire :
- **Créateur** (partages et salons) : tout voir dans son compte. Partage : combien de personnes l'ont ouvert, le supprimer en avance. Salon : combien de personnes sont entrées, et y **revenir** d'un clic.
- **Destinataire d'un partage** : une liste « reçus ». Aucune action, sauf : le **dernier** qui ouvre peut le supprimer une fois ses fichiers récupérés (existe déjà, D42-22) ; les autres peuvent le **retirer de leur liste** une fois fini.
- **Membre d'un salon** : il retrouve le salon dans « Mes salons » et **y revient d'un clic** pendant toute sa durée (ex. salon de 7 jours, parti après 1 h), sans qu'on lui renvoie le lien. Le mot de passe du salon reste exigé à la première entrée. **Avec un compte**, on se souvient de lui : pas de mot de passe à retaper. **Sans compte** : trouver un moyen sûr de ne pas le retaper.

Conception proposée (à valider avec le propriétaire avant de coder) :
1. **Comptage, pas identité** : le créateur voit le **nombre** d'ouvertures et de membres, jamais qui (le service est anonyme ; le serveur ne connaît pas les personnes). Ouvertures : déjà connues par le lien de gestion. Membres d'un salon : nombre de sièges occupés, lisible par le créateur.
2. **Retour au salon** : le serveur garde déjà la place de chaque membre et son jeton (persistance continue, D42-31) ; le site sait déjà reprendre une place avec son jeton. Il manque seulement de **garder ce jeton et le lien d'invitation** dans la liste du membre.
3. **Avec compte** : ce secret de retour est gardé dans le **coffre privé chiffré** du compte (comme « Mes partages », D42-30), sur tous ses appareils ; jamais le mot de passe en clair, rien de lisible par le serveur.
4. **Sans compte** : le garder sur l'appareil, chiffré par une **clé non extractible** du navigateur (comme la session « Rester connecté »), avec un choix explicite « Se souvenir de ce salon sur cet appareil ». Le serveur n'y gagne rien. Limite à dire honnêtement : quelqu'un qui utilise l'appareil déverrouillé peut rentrer dans le salon ; effacer les données du site l'oublie. C'est faisable et sûr dans ces limites.
5. **Listes « reçus » et « salons rejoints »** : elles avaient été retirées (D42-27, liste `rejoints` vidée en D42-30) ; les rétablir, simplifiées, avec ces seules actions. Confidentialité : lien gardé chiffré, jamais le mot de passe.
6. À combiner avec le § 2.4 (noms, images, ordre, couleurs). Prochain numéro de décision libre : D42-59.

## 3. Décisions déjà prises (rappel)

- Mot de passe des partages facultatif, désactivé par défaut (D42-28). Anti-robot ALTCHA partout, chemin de passkey retenu sur ordinateur (D42-29). « Mes partages » automatique, lien de gestion retiré de « Lien prêt » (D42-30). Rien perdu au redémarrage (D42-31).
- Comptes sur mesure retirés (26 novembre) ; accès offerts Pro nommés gardés.
- Supprimer le compte = arrêter le renouvellement, révoquer le pass, supprimer le compte, effacer l'appareil ; échec → rien supprimé.
- Un seul e-mail de bilan le lundi ; alerte SSH immédiate ; contrôle d'intégrité chaque nuit.
- Pas de second serveur de préproduction pour l'instant (plus tard, environ 5 à 7 € par mois).

## 4. À faire ou à décider plus tard

### Par le propriétaire

- Double authentification (passkey de préférence) sur GitHub, OVH et les boîtes mail ; verrouillage du domaine chez OVH.
- Sauvegarde hors du serveur (Scaleway) : le plus gros risque de perte aujourd'hui (panne disque).
- Copie hors ligne de `shh_comptes_cle`.
- Jeton GitHub en lecture seule pour l'e-mail du lundi (`deploy/README.md`, puis `sudo deploy/secret.sh alerte_github_jeton`).
- Garder les e-mails « Intégrité : base refaite » (copie hors du serveur).
- Plus tard : clé SSH sur clé physique (YubiKey) ; second serveur de préproduction.
- Avant les ventes : compte OxaPay, conditions lues, clé posée, essai dans son bac à sable en préproduction (D42-54), puis appels (ports TURN) ; accès au tableau de bord (`deploy/admin-jeton.sh`).
- Ouverture au public au moins 30 jours après l'achat du domaine ; étiquette `web-v1.0.0` (poussée par le propriétaire) ; paquet GHCR public ; retirer les branches de préproduction des workflows ; retirer l'accès `sudo` de développement.

### À faire valider par un juriste (`docs/juridique/avant-la-vente.md`)

- « Aucun remboursement possible » : juste pour un changement d'avis (renonciation à la rétractation, DP-10), mais n'exclut pas les garanties légales.
- Droit d'accès et de portabilité sans « Exporter mes données » (route `GET /api/account/export` sans client).
- Arrêt automatique du renouvellement (12 mois sans usage, compte banni) à écrire dans les conditions de vente.

### Points techniques ouverts

- Test Playwright instable : `ui-e2e/salon.spec.ts` (album de 2 photos), déjà avant le 26 novembre.
- `POST /api/account/username/available` (ancien `pseudo/libre`, D42-39 ; invités d'un salon) sans anti-robot, limité à 30 par heure.
- Étape « Vérification anti-robot » encore affichée dans la progression de l'envoi : ne la montrer qu'en cas d'attente.
- Suppression du compte et arrêt de l'abonnement : les requêtes du pass et du compte se suivent de près (corrélation possible en direct, rien n'est gardé ; écrit dans Confidentialité).
- Champ `langue` du coffre de profil (gardé pour l'instant) ; règle de contenu sur « ni e-mail ».
- En fin de projet : réécriture de l'historique et clé du propriétaire V4.

## 5. Façon de travailler

- Tout sur `main`, tests au vert avant chaque push ; commits `git commit --author="Skoow <190851638+Skoow@users.noreply.github.com>"`, sans ligne d'attribution ; fusion des travaux parallèles par `cherry-pick`, jamais de commit de fusion.
- Tests : `cd web && TMPDIR=/dev/shm npx vitest run src scripts --maxWorkers=2` ; `npx svelte-check --fail-on-warnings` ; `cd server && go test ./... && go vet ./... && gofmt -l .` ; e2e `cd web && npx vitest run e2e/<fichier> --testTimeout=120000 --hookTimeout=120000` (après `cd server && go build -o shhdrop ./cmd/shhdrop`) ; Playwright `PW_LOCAL_CHROMIUM=1 npx playwright test <spec> --trace off` ; `make lint-deploy` (ShellCheck 0.11.0) ; actionlint `go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.7`.
- Quelques tests mesurent une durée (`password.test.ts`, `media/hostile.test.ts`) : sous forte charge, les relancer seuls avant de conclure.
- Disque de la machine de développement serré : `TMPDIR=/dev/shm` pour les builds et tests ; nettoyer `go clean -cache` et les copies de travail terminées.
- Le propriétaire ne tape un secret que dans sa propre fenêtre SSH, en saisie masquée ; aucun secret dans une conversation.
