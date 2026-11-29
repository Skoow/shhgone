# Essais « utilisateur réel » : partages, compte, offres (28 novembre 2026)

Hors salon (essai à part, plus tard). Fait sur un serveur local complet (compte, paiement en essai, administration), avec le site construit comme en production, dans Chromium : téléphone (Pixel 7) et ordinateur (1366 × 860). Passkeys virtuelles (pas de vrai téléphone ni de vrai Safari). Captures et journal : dossier de travail de la session (non versionné).

Personnages : Léa (expéditrice, avec compte), Tom (destinataire, ordinateur), Zoé (destinataire, téléphone, dernière ouverture), Max (arrive trop tard).

## Ce qui marche bien

- Inscription par passkey, clé de récupération, groupe retapé ; « Compte créé » clair.
- Envoi : feuille « Ajouter » claire, catégories, options (nom, durée, ouvertures, mot de passe généré, téléchargement), « Lien prêt » très lisible.
- Destinataire : mot de passe faux (4, 3, 2 essais restants, « dernier essai », puis « détruit ») ; lien coupé, modifié ou sans clé → « Lien incomplet », sans requête au serveur ; navigateur intégré (Instagram) détecté ; partage sans mot de passe : « Rien n'est ouvert avant que vous appuyiez sur Ouvrir » ; visionneuse (photo, note, audio, PDF).
- **La dernière personne qui ouvre peut détruire le partage** (Zoé) ; ensuite Max et Tom reçoivent « Ce lien n'existe pas ou n'est plus disponible », avec l'explication.
- Suppression par l'expéditrice : la page déjà ouverte du destinataire passe d'elle-même à « Ce partage a été supprimé ».
- Téléchargement interdit : chaque élément non affichable le dit ; avertissement dans les options (« 3 éléments ne pourront pas être ouverts sans téléchargement »).
- Compte : clé mal recopiée refusée ; nouvelle clé ; **rappel des 6 mois** (bandeau sur l'accueil, Mes partages, section Clé) ; nouvel appareil par la clé de récupération puis passkey ajoutée en un geste ; deux appareils visibles et déconnectables ; suppression du compte (deux confirmations, accès offert arrêté, appareil remis à zéro).
- Accès Pro offert (lien du tableau de bord) : rangé dans le compte, « Pro offert jusqu'au 27 novembre 2027 » sur la page Compte.
- Bandeau de maintenance et page « État du service ».

## Constats, du plus important au moins important

| # | Gravité | Où | Constat | Proposition |
|---|---|---|---|---|
| 1 | **Élevée** (dès l'ouverture des ventes) | Page d'envoi, cadre « Votre offre » (`ui/CurrentOffer.svelte`) | Affiche **« Gratuit · 2 Go · 24 h · 5 ouvertures » en dur**, même avec un pass Plus ou Pro (vu avec l'accès Pro offert). Reste d'avant l'ouverture des ventes. | Lire l'offre réelle (pass de l'appareil ou du compte) et ses limites. |
| 2 | **Élevée** | Page Offres, carte Gratuit (`ui/OffersCheckout.svelte`) | La carte Gratuit dit toujours « votre offre », même avec Pro actif. | Marquer la carte de l'offre réellement détenue. |
| 3 | **Élevée** (expérience payante) | Options d'envoi, « Formule de ce partage » | Une personne Pro doit choisir « Pro » **à chaque envoi** (défaut : Gratuit), et changer de formule **recommence l'envoi des fichiers déjà ajoutés**. Elle peut croire avoir envoyé en Pro alors que non (limites Gratuit). | Formule par défaut = la meilleure offre détenue (tant qu'il reste des partages inclus) ; choisir la formule avant d'ajouter les fichiers, ou ne pas recommencer l'envoi. |
| 4 | **Moyenne** | Mes partages, compteur « Ouvert 0 / 2 » | Après une ouverture, le compteur reste à 0 (et « En cours ») jusqu'à **5 minutes**, même en rechargeant : c'est voulu (spec §33.1, confidentialité), mais **rien ne dit que l'état date**. Léa croit que personne n'a ouvert. | Afficher « État vu à 17 h 02 » et un bouton « Actualiser » (geste de la personne, au plus toutes les 30 s par partage) ; garder la relecture automatique à 5 min. À trancher : c'est un compromis de confidentialité. |
| 5 | **Moyenne** | Inscription, « Je l'ai notée » | Bouton grisé **sans explication** tant qu'on n'a ni copié ni téléchargé la clé. Qui la recopie sur papier est bloqué, ou poussé à la mettre dans le presse-papiers (synchronisé, lu par d'autres applications), alors que l'écran conseille « hors ligne ». | Bouton toujours actif (le groupe retapé ensuite prouve déjà la notation), ou dire « Copiez, téléchargez ou recopiez-la, puis… » et ajouter « Je l'ai recopiée à la main ». |
| 6 | **Moyenne** | Inscription, limite | Après 4 comptes depuis la même connexion : « Trop de tentatives. Réessayez dans 8 h 12. » Ne dit ni ce qui est limité, ni que toute une box (famille, bureau) compte ensemble. | « Trop de comptes créés depuis cette connexion aujourd'hui… », comme le texte de la limite des partages. |
| 7 | **Moyenne** | Compte, Passkeys | Avec deux passkeys sur deux appareils (téléphone, ordinateur) : « **Toutes vos passkeys sont liées à un seul appareil** ». Faux à la lecture (chacune est liée à **son** appareil). | « Chacune de vos passkeys ne marche que sur son appareil. Gardez bien votre clé de récupération. » |
| 8 | **Moyenne** | Session sans « Rester connecté » (défaut) | Un simple rechargement ou une adresse tapée **déconnecte sans prévenir** (vu pendant l'essai : « Sans compte… » affiché alors que Léa venait de créer son compte). | Dire à la connexion ce que coûte l'absence de « Rester connecté » ; ou, après un rechargement, un bandeau « Vous avez été déconnecté : reconnectez-vous ». |
| 9 | Faible | Suppression du compte, première page | Avec un **accès offert** : « Votre abonnement Pro : son renouvellement est arrêté… » (il n'y a pas de renouvellement). La fenêtre suivante, elle, dit juste : « Votre accès offert Pro… s'arrête aujourd'hui ». | Même texte que la fenêtre selon le type (abonnement, paiement unique, accès offert). |
| 10 | Faible | Vocabulaire | « Supprimer ce partage » (expéditeur) / « Détruire ce partage » (destinataire) / « Détruit » / « effacé ». | Un seul verbe pour le même geste (proposition : « Supprimer »). |
| 11 | Faible | Destinataire, texte sous « Ouvrir » | « Ouvrir compte 1 ouverture sur les 2 restantes ; ensuite, revenir depuis ce navigateur n'en compte **en général** pas d'autre » : lecture difficile (« Ouvrir » sans guillemets) et « en général » inquiète. | « « Ouvrir » utilise 1 des 2 ouvertures restantes. Revenir ensuite depuis ce navigateur est gratuit (sauf navigation privée fermée). » |
| 12 | Faible | Options, « Une ouverture = un déverrouillage réussi » | Parle de déverrouillage alors que le mot de passe est désactivé par défaut. | « Une ouverture = une première visite réussie du lien. » |
| 13 | Faible | Texte | « le navigateur intégré **de Instagram** » | « d'Instagram » (élision selon le nom). |
| 14 | Faible | Compte, après une récupération | « créez-en une nouvelle **dans les paramètres** » : la page s'appelle « Compte ». | « …dans Compte, section Clé de récupération ». |
| 15 | Faible | Composeur, SVG | trap.svg rangé dans « Photos », « Image », mais marqué « Programme ou script » ; motif de non-nettoyage différent chez l'expéditeur (« format non pris en charge ») et le destinataire (« structure du fichier inattendue »). | « Image qui peut contenir du code » pour le SVG ; un seul motif. |
| 16 | Faible | « Lien prêt » | Le nom du partage apparaît sous le titre « Échéance ». | Le mettre sous « Lien prêt » (titre). |
| 17 | Faible | Nouvelle clé de récupération | Pendant la création : le bandeau « Cela fait 6 mois… » reste affiché, et la phrase « Elle remplace vos passkeys… » apparaît deux fois. | Masquer le bandeau et le doublon pendant la création. |
| 18 | Faible | Ordinateur ouvert par la clé | La passkey ajoutée ensuite n'est pas marquée « Cette passkey ». | À vérifier (session ouverte par la clé, puis passkey ajoutée). |
| 19 | Suggestion | Inscription, pseudo « Léa » | Refusé (accent) : il faut retaper. | Proposer « Lea » d'un geste. |
| 20 | Suggestion | Composeur | Icônes seules (balai « nettoyer », carte à cadenas) peu parlantes à l'œil (libellés présents pour les lecteurs d'écran). | Libellé visible ou info-bulle. |
| 21 | Suggestion | « Détails » d'une photo | N'affiche que l'empreinte SHA-256. | Dire aussi ce que le nettoyage retirerait (lieu, appareil, date), s'il y en a. |
| 22 | Suggestion | Après « Compte créé » → Continuer | Mène à l'accueil (page de présentation). | Revenir là d'où l'on venait (salon, envoi), sinon « Mes partages ». |
| 23 | Suggestion | Bandeau de maintenance | Dit l'heure et la durée, pas que les envois seront refusés 10 min avant. | Ajouter « Les nouveaux envois seront fermés à partir de 17 h 15. » |

## Seconde campagne (soir du 28 novembre) : fichiers, tailles, coupures, médias, échéance

Même serveur local complet, données en mémoire (tmpfs). Chaque fichier reçu est comparé à l'original, octet pour octet (SHA-256 ou CRC-32 pour les gros).

### Résultats

| Essai | Résultat |
|---|---|
| 15 types (PDF de 3 pages, TXT, CSV, JSON, binaire 1 Mo, WebM, MOV HEVC, OGG, PNG, JPG, ZIP, MP4, MP3, GIF, DOCX) envoyés ensemble, ordinateur, téléchargement par « Enregistrer sous » | 15/15 identiques. Visionneuse : PDF (pages, zoom), image, GIF, vidéo, son ; MOV HEVC : « Ce navigateur ne sait pas lire le format MOV… » (normal sous Chromium) |
| Même envoi, téléphone (sans « Enregistrer sous ») : 15 téléchargements un à un puis « Tout télécharger en .zip » | 15/15 identiques, et les 15 du .zip aussi |
| 300 Mo | Identique (envoi 10 s, téléchargement 7 s, en local) |
| 2 Gio − 1 Mio | Identique (envoi 35 s, téléchargement 46 s, en local) |
| 2 Gio + 1 octet | Refusé avant tout envoi : « Trop gros : 1 octet de trop (limite : 2 Go) » ; voir correction 1 |
| Serveur tué (SIGKILL) pendant l'envoi, relancé 5 s après | L'envoi reprend au premier segment manquant (82 envois pour 75 blocs), partage correct |
| Serveur tué pendant le téléchargement (à 67 Mo sur 300) | Reprise seule, fichier identique ; rien d'affiché d'alarmant ; rechargement : « Rouvrir », sans ouverture de plus |
| Vocal (micro simulé) : enregistrer, pause, reprendre, arrêter, valider | Correct ; chez le destinataire : « Écouter », jamais téléchargeable (voulu) ; voir correction 2 |
| Photo et vidéo par la caméra simulée | Photo 1920 px, vidéo 3,5 s : lues chez le destinataire |
| Échéance atteinte pendant un téléchargement | La page bascule d'elle-même, le fichier en cours finit ; « Mes partages » de l'expéditrice passe à « Terminé » d'elle-même ; voir correction 4 |

### Corrections faites

1. **Élément trop gros : « Échec de l'envoi · Réessayer »** alors qu'un nouvel essai échoue toujours. Maintenant : « Ne tient pas dans ce partage », sans « Réessayer » ; l'élément est relancé seul quand un retrait libère de la place (`transfer/draft.ts`, `flows/preupload.ts`).
2. **Vocal reçu : lecteur sans durée** (« 0:00 », barre immobile) : les vocaux enregistrés (WebM de MediaRecorder) n'écrivent pas leur durée. Le lecteur la retrouve à l'ouverture (`viewers/AudioViewer.svelte`). Le même défaut existe sans doute dans le lecteur du salon (`routes/salon/Piece.svelte`) : à voir pendant l'essai du salon.
3. **Quota d'octets du jour atteint pendant un envoi** (au 4ᵉ partage plein de la journée sur une même connexion) : la page disait « la connexion est restée coupée trop longtemps. Réessayez », ce qui est faux et pousse à réessayer en vain. Maintenant : « Limite du jour atteinte : trop de données envoyées aujourd'hui depuis cette connexion… Réessayez dans 4 h 10 » (`transfer/client.ts` `withBudget`, `routes/Sealing.svelte`).
4. **Partage expiré annoncé « supprimé »** si l'horloge de l'appareil retarde : un 410 du serveur à moins de 2 min de l'échéance locale est maintenant dit « Ce partage a expiré » (`flows/gone.svelte.ts`).
5. **Retour sur un partage sans mot de passe** : la phrase disait « appuyiez sur « Ouvrir » » sous un bouton « Rouvrir » ; corrigé.

### Suite (D42-37)

Corrigés aussi : constat n° 21 (« Détails » dit ce que le nettoyage retirerait), fichiers texte lisibles chez le destinataire, limite du jour annoncée avant l'envoi (vérifié : 128 Mo restants → bouton bloqué et message), mot de passe masqué et coche animée sur « Lien prêt ».

## Troisième campagne (nuit du 28 novembre) : salon en profondeur et site entier

### Salon : résultats

| Essai | Résultat |
|---|---|
| Compte créateur (téléphone), 3 invités (ordinateur et téléphone) | Entrées en moins d'une seconde |
| 5ᵉ personne (salon d'un compte récent : 4 places) | « Ce salon est complet. » |
| Texte et émojis, lien | Reçus partout ; lien cliquable, sans aperçu, sans référent |
| Texte de 2 500 caractères | « Ce texte est trop long pour un message (2 000 caractères au plus) » et « Envoyer en fichier .txt » : reçu en .txt |
| Vocal de 3 s (micro simulé) | Reçu ; voir correction 2 |
| Photo, vidéo, Word, PDF | Reçus ; photo affichée d'office, vidéo d'un geste (« Lire la vidéo ») |
| Album de 2 photos | Voir correction 1 |
| Serveur arrêté 20 s | Les membres voient « Connexion perdue. Reconnexion… » ; un message écrit pendant l'arrêt reste « Envoi en cours », puis est livré à la relance |
| Serveur tué (SIGKILL) puis relancé | Conversation reprise, messages livrés |
| Rechargement de la page d'un invité | « Lien incomplet… Rouvrez son lien d'invitation et redonnez le mot de passe : votre place est gardée » (voulu : rien n'est gardé dans l'adresse) |
| Mauvais mot de passe | « Essais restants : 9 » … « 1 », puis au 10ᵉ le salon est détruit pour tous (spécification Q-SAL3, risque accepté ; voir signalement) |
| Échéance atteinte pendant la conversation | Tous voient « Ce salon a expiré. Tout ce qu'il contenait a été effacé du serveur. » |
| Tests automatiques du salon et de l'appel (salon, salon2, salon4, moteur, appel) | Tous passent (après correction 1) |

### Salon : corrections faites

1. **Album coupé en deux** (défaut intermittent, vu par le test automatique sous charge) : quand la 2ᵉ photo d'un album arrivait comme premier message non lu, le séparateur « Nouveaux messages » se glissait au milieu et la photo sortait de la grille. L'album n'est plus jamais coupé ; le séparateur passe après lui (`routes/salon/fil.ts`).
2. **Vocal du salon sans durée** (même défaut que pour les partages) : durée retrouvée (`viewers/duree.ts`, commun aux deux lecteurs).
3. **« 1 places libres »** dans l'en-tête du salon : accordé (« 1 place libre »).

### Site entier

- 21 adresses × français et anglais × téléphone et ordinateur : aucune erreur de console, aucune requête en échec (hors pages inexistantes, 404 voulu), aucun débordement horizontal, chargement de 0,1 à 0,3 s en local, `lang` juste partout.
- Écrans d'application en anglais (langue du navigateur ; seuls l'accueil et les pages d'information ont une adresse `/en`, voulu) : tout en anglais.
- 31 liens internes : tous valides.

### Suite complète des tests navigateur

1 390 tests (Chromium et WebKit, ordinateur et téléphone, démo) : 1 156 réussis au premier passage ; les échecs venaient de tests restés sur l'ancien affichage (pied de page avec « État du service », nom du partage sous le titre, mot de passe masqué à l'arrivée, texte de suppression selon le type d'offre), mis à jour et repassés. Restent instables quand ils s'enchaînent sur un même serveur de test : `partages.spec.ts:166` et `:259` (la carte du compte montre parfois « date de fin inconnue sur cet appareil » ou « Gratuit » juste après l'inscription). Cause probable : l'aide de test `passPaye` simule un paiement mensuel (donc un abonnement) en l'inscrivant « sans renouvellement » côté serveur, et l'état gardé du pass est parfois relu absent ; `lirePasses` rend une liste vide sur toute erreur de lecture locale. Corrigé le 29 novembre : l'aide `passPaye` inscrit un paiement mensuel comme un abonnement (comme un vrai paiement), et `lirePasses` relit deux fois une base occupée avant de rendre une liste vide (test « lecture ratée un instant ») ; `partages.spec.ts` et `appel.spec.ts` passent 16 fois sur 16, enchaînés sur un même serveur.

### Signalement à trancher

- **Gravité moyenne — 10 mauvais mots de passe détruisent le salon pour tous** (Q-SAL3, risque accepté) : quelqu'un qui n'a que le lien (transféré par erreur, capture d'écran) peut effacer une conversation en cours. Proposition : au 10ᵉ échec, fermer seulement les entrées (invitation changée d'office, comme après une exclusion ; le créateur reçoit la nouvelle invitation) au lieu de tout détruire ; les membres présents continuent.

## Pas essayé (à faire à la main ou plus tard)

- Vrai paiement (Stripe, PayPal, NOWPayments) : bacs à sable injoignables d'ici ; offres payantes essayées par un accès offert.
- Micro et caméra réels (essayés ici avec ceux simulés de Chromium), .zip sur ordinateur avec la vraie fenêtre « Enregistrer sous ».
- Safari, iPhone réel, vraies passkeys (iCloud, Google), QR « Se connecter avec mon téléphone ».
- Le salon (essai à part).
