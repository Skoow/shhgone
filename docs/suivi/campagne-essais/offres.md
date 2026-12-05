# Constats · zone `offres` (paiement, pass, jetons, accès offerts)

Serveur d'essai : `lancer.sh 20190` (SHH_PAIEMENT=1, SHH_PAIEMENT_ESSAI=1, sans clé OxaPay), site `http://localhost:20190`, tableau de bord `127.0.0.1:30190`. Scripts : `scripts-offres/`, captures : `captures/offres/`.

## Couvert
- Bandeau des offres de l'accueil (cartes) et page Offres : tableau à 5 lignes + prix, « Bientôt », mois/an, récapitulatif, case de renonciation, clavier, axe (aucune violation, clair/sombre, 390 et 1440 px), FR et EN.
- Cohérence promesses ↔ serveur : tailles, durées (2/3/7 j), Go par mois, limite du jour (un dixième), salons (limites du compte 10 pour Pro), coût des appels et renouvellements (10 jetons), conditions de vente et confidentialité du paiement.
- Accès offerts au tableau de bord (API et écran) : créer (mois, an, sans fin), noms (40 caractères, émojis, RTL, caractères de contrôle, doublons, HTML), renommer, révoquer (deux fois, inconnu).
- Pass au porteur : lien d'accès ouvert, rouvert, sur deux appareils, partagé entre deux personnes, révoqué en plein usage ; pass Plus et pass fini (inscrits dans la base d'essai comme `pass-helpers.ts`).
- Jetons anonymes : émission par lots, limite du jour, coût serveur quand elle est atteinte, dépense à l'envoi (paiement par tranches de 10 Mo observé), réserve de l'appareil après révocation, horloge de l'appareil décalée.
- Compte ↔ pass : rangement à l'inscription, second appareil, suppression du compte avec un accès offert, bannissement avec un pass (et contournement).
- Paiement fermé (second serveur sans `SHH_PAIEMENT`) et page « État du service ».
- Confidentialité : en-tête `X-Shh-Pass` seulement vers `/api/payment/status|tokens`, pass absent des adresses et du journal du serveur, stockage du navigateur.
- Note de vente : exécution de `lignes()` sur des cas limites (minuit à Paris, 31 janvier).

## Non couvert (et pourquoi)
- Achat réel, webhook, page « Paiement reçu » après achat, téléchargement de la note depuis l'écran : aucune clé OxaPay, `POST /api/payment/order` refusé (seuls les accès offerts existent) ; la note a été vérifiée par son code.
- Appels payants : pas de relais TURN ici (`/api/rooms/call` absente, 404) ; renouvellement de salon payant lu dans le code seulement.
- Partages payants de 10 Go / 20 Go : disque de la machine trop petit (6,9 Go libres) ; essais jusqu'à 400 Mo.
- Passage réel de minuit à Paris et fin d'un mois de pass : impossible d'avancer l'horloge du serveur ; simulé par l'horloge du navigateur et des pass inscrits avec des dates choisies.
- WebKit : non essayé dans cette zone (passkeys virtuelles CDP propres à Chromium).

---

### OFFRES-1 · La page « Votre paiement » annonce « Paiement reçu » pour un accès offert
- Type : texte
- Gravité : moyenne
- Où : `/pricing/return` (`web/src/ui/OffersReturn.svelte`), lien « Voir son état ou télécharger la note de vente » de `/pricing` (`offers.mine.link`)
- Constat : appareil sans compte, accès offert ouvert par son lien (`scripts-offres/g1.js`). `/pricing` affiche « Une offre est gardée sur cet appareil. Voir son état ou télécharger la note de vente » ; le lien mène à « Votre paiement / **Paiement reçu** / Pro est enregistré sur cet appareil jusqu'au 3 janvier 2027 ». Rien n'a été payé, et aucune note de vente n'existe pour un accès offert (le bouton est d'ailleurs masqué). Capture `captures/offres/g1-return-avec-offert.png`.
- Pourquoi c'est un problème : texte faux (il parle d'un paiement qui n'a pas eu lieu) ; le lien promet une note de vente qui n'existe pas ; pour un futur litige, la page « Paiement reçu » est une fausse preuve d'achat.
- Proposition : (1) pour une entrée `moyen: "offert"`, titre « Votre offre », état « Accès offert actif jusqu'au … », sans « paiement » ; lien de `/pricing` : « Voir son état » seulement quand aucun pass payé n'est gardé ; (2) envoyer un accès offert vers `/pricing/gift` (vue « ok » sans relire le fragment).
- Question au propriétaire : pour un accès offert, la page d'état doit-elle dire « Accès offert » au lieu de « Paiement reçu » (oui/non) ?

### OFFRES-2 · Un « mois » offert dure 30 jours, un mois payé va de date à date
- Type : illogique
- Gravité : faible
- Où : `server/internal/paiement/offerts.go` (`Offrir` : `fin := auj + jours*jourS`), carte « Accès offerts » du tableau de bord
- Constat : accès offert « mois » créé le 5 décembre 2026 : `fin` = 2027-01-04, la page dit « jusqu'au 3 janvier 2027 ». Un mois payé le même jour irait jusqu'au 4 janvier inclus (`ajouterMois`, fin 2027-01-05). « an » : 365 jours (un jour de moins quand l'année couvre un 29 février) ; « sans fin » : 3 650 jours, fin affichée 2036-12-02 au lieu du 5 décembre 2036. La remise à neuf mensuelle, elle, est de date à date (`ajouterMois(auj,1,…)`) : un « mois » offert créé le 1er février 2027 serait remis à neuf le 1er mars puis finirait le 3 mars, soit une seconde réserve pleine (jusqu'à 2 × 3 072 jetons, 60 Go) pour deux jours.
- Pourquoi c'est un problème : deux définitions du mot « mois » dans le même service (D42-43 dit « de date à date ») ; dates de fin surprenantes ; petite réserve en plus.
- Proposition : (1) `fin = ajouterMois(auj, moisDe(jours), quantieme(auj))` pour « mois » et « an », et `ajouterMois(auj, 120, …)` pour « sans fin » ; (2) à défaut, appeler les durées « 30 jours » et « 365 jours » sur le tableau de bord.
- Question au propriétaire : un accès offert « 1 mois » doit-il aller de date à date comme un mois payé (oui/non) ?

### OFFRES-3 · Le récapitulatif de paiement coche une fonction qui n'existe pas
- Type : bug | texte
- Gravité : moyenne
- Où : `web/src/ui/OffersCheckout.svelte` (liste `adds`, `{#if i === 3}<Timer…>{:else}<Check…>`), panneau « Paiement » de `/pricing`
- Constat : Plus ou Pro choisi : le récapitulatif montre trois lignes précédées d'une coche verte, dont « Bientôt (pas encore disponible) : le compte à rebours pourra démarrer à la première ouverture ». La liste a 3 éléments (indices 0 à 2) : la condition `i === 3` ne vaut jamais, l'icône minuteur prévue pour la ligne « bientôt » n'apparaît pas. Capture `captures/offres/recap-plus-an-1440.png`.
- Pourquoi c'est un problème : dans le récapitulatif d'achat (information précontractuelle), une fonction non codée est présentée avec la coche « inclus » ; la conception §11 et `offres.go` disent « jamais annoncés avant » d'être codés.
- Proposition : (1) retirer la ligne « Bientôt… » du récapitulatif d'achat (ce qu'on achète doit être ce qui marche) ; (2) à défaut, corriger l'indice (`i === 2`, ou mieux un champ `bientot: true` sur l'élément) et afficher le minuteur.
- Question au propriétaire : retirer du récapitulatif d'achat la ligne sur le compte à rebours à la première ouverture tant qu'elle n'est pas codée (oui/non) ?

### OFFRES-4 · Émission de jetons : 100 signatures RSA calculées avant de vérifier la limite du jour (déni de service par n'importe quel porteur de pass)
- Type : limite à ajouter | performance
- Gravité : élevée
- Où : `server/internal/paiement/jetons.go` (`Emettre` : « Signé avant de décompter »), `server/internal/api/handlers_paiement.go` (`emettre`, sans limite propre)
- Constat : `scripts-offres/j1.js`. Accès offert neuf ; 30 lots de 100 demandes (valeurs aléatoires < N, il suffit du dernier octet de `token_key_id`, public) : 3 000 jetons émis. Ensuite la limite du jour (3 072) est atteinte, et chaque nouveau lot de 100 répond `409 aucun_jeton` **après 450 à 640 ms** de calcul (10 essais : 632, 563, 578… ms) ; 16 lots en parallèle : 8,2 s, les 4 cœurs occupés. Aucune limite de débit atteinte (66 requêtes). Seuls un pass inconnu, révoqué ou échu sont refusés avant de signer.
- Pourquoi c'est un problème : n'importe quel détenteur d'un pass valable (un accès offert qui a fuité, un pass partagé, un acheteur malveillant) peut occuper tout le processeur du serveur indéfiniment, sans rien dépenser (la réserve n'est pas décomptée) ; la vérification de la limite est faite après le travail coûteux. Les partages, les salons et le compte partagent ce même processeur.
- Proposition : (1) vérifier réserve du mois et limite du jour (lecture seule, comme `EtatDe`) **avant** de signer, puis décompter en transaction après signature (refus en cas de course) ; (2) ajouter une limite propre à `POST /api/payment/tokens` par pass (ex. 40 lots par minute) et par connexion ; (3) places de calcul bornées (sémaphore de 2 émissions à la fois).
- Question au propriétaire : faut-il refuser une demande de jetons avant tout calcul quand la limite du jour ou du mois est atteinte (oui/non) ?

### OFFRES-5 · Limite du jour (un dixième du mois) jamais annoncée, et message faux quand elle est atteinte
- Type : texte | à repenser
- Gravité : élevée
- Où : page Offres, Conditions de vente (`content.ts` id `vente`), message d'envoi (« Votre offre n'a plus assez de Go… »), `EmisParJour`
- Constat : `scripts-offres/j2.js`. Pass Pro dont 3 072 jetons ont été émis aujourd'hui (270 Go restent ce mois-ci). Envoi Pro de 2,9 Mo : la ligne des options dit « Ce partage utilisera 0,01 Go sur vos 270 Go restants », puis l'envoi s'arrête : « Votre offre n'a plus assez de Go pour ce partage pour le moment (Go du mois utilisés, ou offre arrêtée). Réessayez plus tard… ». Capture `captures/offres/j2-limite-du-jour.png`. La limite de 15 Go (Plus) / 30 Go (Pro) par jour n'apparaît ni sur la page Offres, ni dans les Conditions de vente, ni dans « Mes capacités ». L'état (`/api/payment/status`) ne donne pas le reste du jour : le site ne peut pas le dire.
- Pourquoi c'est un problème : limite essentielle du service vendu (« 300 Go par mois » = au plus 30 Go par jour, un seul partage de 20 Go par jour) absente de l'information précontractuelle (risque légal : garantie de conformité citée dans les CGV) ; message qui accuse « Go du mois utilisés ou offre arrêtée », deux causes fausses, sans dire quand réessayer (minuit à Paris).
- Proposition : (1) écrire la limite dans les Conditions de vente et sous le comparatif (« au plus 15 Go / 30 Go par jour ») ; (2) ajouter `jetons_jour_restants` à l'état et un message « Limite du jour atteinte : de nouveau à minuit (heure de Paris) » ; (3) à défaut, réponse `409 {"error":"limite_jour"}` distincte de `aucun_jeton`.
- Question au propriétaire : annoncer la limite de 15 Go / 30 Go par jour sur la page Offres et dans les conditions de vente (oui/non) ?

### OFFRES-6 · « Le lien ne sert plus : inutile de le garder » : faux, le lien d'accès offert reste un secret valable
- Type : texte | confidentialité
- Gravité : moyenne
- Où : `/pricing/gift` (`offers.gift.ok.body`)
- Constat : `scripts-offres/g1.js`. Après ouverture du lien d'accès offert, la page dit « Il est enregistré sur cet appareil. Le lien ne sert plus : inutile de le garder. » ; rouvert sur le même appareil puis sur un autre contexte, le même lien range de nouveau l'accès « jusqu'au 3 janvier 2027 » (il porte le pass P lui-même, valable jusqu'à révocation).
- Pourquoi c'est un problème : la personne croit le lien mort et peut le laisser traîner (messagerie, capture, historique de discussion) ; quiconque le retrouve obtient l'accès Pro, et partage la limite du jour (OFFRES-5) ou la réserve du mois.
- Proposition : (1) texte : « Ce lien donne l'accès à quiconque l'ouvre : effacez-le du message où vous l'avez reçu, ne le transmettez pas. » ; (2) en plus, pour l'exploitant : afficher le lien une fois avec la même mise en garde.
- Question au propriétaire : remplacer « Le lien ne sert plus » par une mise en garde « ce lien vaut l'accès, effacez-le » (oui/non) ?

### OFFRES-7 · Durées payantes en heures (« 168 h ») dans l'envoi, en jours (« 7 jours ») sur la page Offres
- Type : texte
- Gravité : faible
- Où : options du composeur (`/send`, groupe « Durée »), carte « Votre offre : Pro · 20 Go · 168 h · 10 ouvertures »
- Constat : `scripts-offres/g2.js`, capture `captures/offres/g2-options-pro.png` : durées « 1 h, 6 h, 12 h, 24 h, 48 h, 72 h, 168 h » et « Votre offre : Pro 20 Go · 168 h » ; page Offres, Compte et Conditions : « 2, 3 ou 7 jours », « 7 jours ».
- Pourquoi c'est un problème : l'acheteur cherche « 7 jours » qu'on lui a vendu et doit convertir 168 h ; incohérence entre pages.
- Proposition : (1) au-delà de 24 h, afficher en jours (« 2 j », « 3 j », « 7 j ») dans les options et la carte ; (2) garder les heures en sous-texte pour lecteur d'écran si utile.
- Question au propriétaire : afficher les durées payantes en jours dans les options d'envoi (oui/non) ?

### OFFRES-8 · Cadran « Go ce mois-ci » : le nombre déborde du cercle, et « Remis à neuf le … » donne la date où l'offre s'arrête
- Type : bug | texte
- Gravité : moyenne
- Où : carte « Votre offre » du composeur (`ui/CapacityGauge.svelte`, `capa.date`) et section « Mes capacités » de `/account` ; `EtatDe` (`Recharge = min(recharge, fin)`)
- Constat : (a) capture `captures/offres/g2-jauge-zoom.png` : « 299,99 » sort des deux côtés du cercle à 1440 px. (b) Accès offert « mois » (fin 2027-01-04, dernier jour le 3 janvier) : le cadran dit « Remis à neuf le 4 janv. » alors que l'offre s'arrête ce jour-là, rien n'est remis à neuf ; l'état serveur renvoie `"recharge":"2027-01-04"` = `fin`. Même chose pour tout pass payé d'un mois (la remise à neuf tombe sur la fin). (c) Accès « an » : la même carte dit « Il vous reste 300 Go ce mois-ci (jusqu'au 4 janvier 2027) » et, sous le cadran, « Remis à neuf le 5 janv. » (capture `captures/offres/g3-compte-pro.png`) : deux dates pour la même chose.
- Pourquoi c'est un problème : promesse fausse d'une nouvelle réserve le jour où l'offre se termine ; lisibilité du chiffre principal.
- Proposition : (1) quand `recharge == fin`, dire « Offre jusqu'au {dernier jour} » au lieu de « Remis à neuf » ; (2) une seule formulation (« jusqu'au 4 janvier inclus ») partout ; (3) arrondir l'affichage du cadran à l'entier (« 300 ») ou réduire la police au-delà de 3 caractères.
- Question au propriétaire : quand la fin du mois tombe sur la fin de l'offre, afficher « Offre jusqu'au … » au lieu de « Remis à neuf le … » (oui/non) ?

### OFFRES-9 · Après révocation, l'appareil continue d'annoncer l'offre (« 299,98 Go restants », « votre offre ») et dépense ses jetons en réserve
- Type : illogique
- Gravité : moyenne
- Où : composeur, `/pricing` (« votre offre »), état gardé pour la journée (`e:`), réserve de jetons de l'appareil (`j:`)
- Constat : `scripts-offres/g6.js`. Accès offert, un partage Pro (l'appareil garde ensuite 29 jetons). L'exploitant révoque l'accès. Le même appareil envoie ensuite deux partages Pro (5 Mo et 60 Mo) sans aucun message, la ligne disant « sur vos 299,98 Go restants » ; `/pricing` affiche toujours « votre offre » sur Pro. Seule la page `/pricing/return` relit l'état et dit « Offre arrêtée ». Conception §7 (S9) : les jetons déjà émis restent valables jusqu'au surlendemain ; c'est voulu, mais l'écran affiche une réserve de 300 Go qui n'existe plus.
- Pourquoi c'est un problème : l'écran ment sur l'état de l'offre pendant au plus une journée ; une personne qui supprime son compte sur un autre appareil voit encore Pro ici.
- Proposition : (1) relire l'état (`/status`) avant chaque partage payant quand l'état gardé date de plus d'une heure, ou au premier refus d'émission ; (2) afficher « Il vous reste N preuves sur cet appareil » quand l'état relu est « revoquee » ; (3) au minimum, garder l'état moins longtemps qu'une journée.
- Question au propriétaire : relire l'état du pass avant un partage payant si l'état gardé a plus d'une heure (oui/non) ?

### OFFRES-10 · « Offre arrêtée : paiement remboursé, ou compte supprimé » pour un accès offert arrêté par l'exploitant
- Type : texte
- Gravité : faible
- Où : `/pricing/return` (`offers.ret.revoked.body`)
- Constat : `scripts-offres/g6.js` : accès offert révoqué depuis le tableau de bord, la page « Votre paiement » dit « Offre arrêtée · Cette offre a été arrêtée : paiement remboursé, ou compte supprimé. » ; la page `/pricing/gift` dit, elle, « Cet accès offert a été arrêté par Shhgone. » Il n'y a eu ni paiement, ni compte. Un bannissement (autre cause) n'est pas cité non plus.
- Pourquoi c'est un problème : raisons fausses ; confusion pour la personne, et pour un acheteur banni.
- Proposition : (1) texte neutre et complet : « Cette offre a été arrêtée (remboursement, compte supprimé ou banni, ou décision de Shhgone). » ; (2) pour `moyen: "offert"`, reprendre le texte de la page d'accès offert.
- Question au propriétaire : adopter un texte unique et neutre pour une offre arrêtée (oui/non) ?

### OFFRES-11 · Contourner la révocation au bannissement : il suffit de ranger le pass dans un autre compte
- Type : limite à ajouter | à repenser
- Gravité : moyenne
- Où : `server/internal/compte/pass.go` (`lier` : `ON CONFLICT(q) DO UPDATE SET h=excluded.h`, « le dernier compte connecté qui le présente le garde »), `shhdrop admin bannir`
- Constat : `scripts-offres/b1.js`. Cas 1 : compte X avec accès offert, un salon ; `shhdrop admin bannir -` avec le lien du salon → « compte banni… 1 salon fermé ; compte effacé », état du pass `revoquee` : conforme. Cas 2 : même départ, puis un compte Y (autre appareil) ouvre le même lien d'accès (« Ajouté à votre compte ») ; X est banni → le pass reste `payee`, 30 720 jetons, droits Pro. Le rattachement a simplement glissé de X à Y. Même chose avec la suppression de son compte. La sortie de `bannir` ne dit pas non plus combien de pass ont été révoqués (l'exploitant ne sait pas si l'offre a été arrêtée).
- Pourquoi c'est un problème : la règle écrite (« l'offre est perdue au bannissement ») se contourne en une ouverture de lien ; un pass peut aussi être « volé » au compte de l'acheteur par quiconque connaît P (il perd alors les limites de salons Pro de son compte jusqu'à sa prochaine connexion). Inversement, quiconque connaît P peut révoquer l'offre d'un autre en supprimant son propre compte (ou par `POST /api/payment/revoke`).
- Proposition : (1) premier compte gagnant : refuser de déplacer un pass déjà rattaché à un autre compte (409, message « ce pass appartient à un autre compte ») ; (2) au bannissement, révoquer aussi les pass que le compte a **eus** (garder l'historique des Q rattachés, effacé avec le compte) ; (3) faire dire à `bannir` « N pass révoqués ».
- Question au propriétaire : un pass déjà rattaché à un compte doit-il refuser d'être rattaché à un autre compte (A), ou garder la règle « le dernier compte gagne » (B) ?

### OFFRES-12 · Note de vente : période fausse (« du 28 février au 28 février ») et dates en UTC
- Type : bug
- Gravité : élevée
- Où : `web/src/paiement/note.ts` (`lignes` : début = fin − 1 mois au quantième de `cree` lu en UTC ; `jour()` en `timeZone: "UTC"` sur des instants)
- Constat : lecture de code et exécution de `lignes()` (`scripts-offres/note-test.mjs`, achat impossible ici sans OxaPay) : (a) commande passée le 31 janvier 2027 à 23 h 30 (Paris), paiement confirmé le 1er février à 0 h 20, fin serveur 2027-03-01 → note : « Période : du 28 février 2027 au 28 février 2027 inclus » pour un mois payé. (b) Commande le 5 décembre 2026 à 0 h 30 (Paris) → « Date de la commande : 4 décembre 2026 », « Date de la note : 4 décembre », « Période : du 4 décembre 2026 au 4 janvier 2027 », alors que le serveur fait commencer le pass le 5 (jour de Paris). La référence `SG-20261204-…` porte aussi la date UTC.
- Pourquoi c'est un problème : document remis au client pour une vente (obligation dès 25 €, conception §9.3) avec une période fausse ; une crypto confirmée après minuit, fréquente (jusqu'à une heure), suffit.
- Proposition : (1) que l'état du pass rende `debut` (déjà en base, `debut_jour`) et que la note l'affiche tel quel ; (2) toutes les dates de la note au jour de Paris (`dateParis`), comme le serveur ; (3) test de vecteurs pour les cas 31 janvier et minuit à Paris.
- Question au propriétaire : faire rendre la date de début par le serveur et l'imprimer telle quelle sur la note de vente (oui/non) ?

### OFFRES-13 · Horloge de l'appareil décalée : aucun partage payant possible, et message faux
- Type : bug
- Gravité : moyenne
- Où : `web/src/paiement/jetons.ts` (`obtenirLot` : clé choisie par `jour(maintenant)` de l'appareil) ; serveur `Emettre` (clé du jour du serveur)
- Constat : `scripts-offres/h1.js`, horloge du navigateur avancée ou reculée d'un jour (`page.clock`) : accès offert rangé normalement, puis envoi Pro de 1,9 Mo : « Votre offre n'a plus assez de Go pour ce partage pour le moment (Go du mois utilisés, ou offre arrêtée)… » ; seule `GET /tokens/keys` part, deux fois, aucune émission. Captures `captures/offres/h1-horloge-plus1j.png`, `h1-horloge-moins1j.png`. Un écart de quelques minutes autour de minuit (heure de Paris) produit le même refus pendant ces minutes.
- Pourquoi c'est un problème : horloges fausses courantes (téléphones réglés à la main, machines virtuelles) ; l'offre payée devient inutilisable avec un message qui accuse l'offre.
- Proposition : (1) prendre le jour du serveur (le premier jour de la liste des clés, ou l'en-tête `Date`) au lieu de l'horloge de l'appareil ; (2) à défaut, message « L'heure de cet appareil semble fausse ».
- Question au propriétaire : le site doit-il se fier au jour donné par le serveur pour choisir la clé des jetons (oui/non) ?

### OFFRES-14 · Paiement désactivé : le lien d'accès offert dit « Le serveur ne répond pas »
- Type : texte
- Gravité : faible
- Où : `/pricing/gift` (`offers.gift.network`), serveur sans `SHH_PAIEMENT` (route `/api/payment/status` absente, 404)
- Constat : `scripts-offres/f1.js` sur un second serveur (port 20191, `SHH_PAIEMENT=0`) : « Vérification impossible · Le serveur ne répond pas. Réessayez, ou rouvrez le lien plus tard. » Le serveur répond, en 404 ; `/status` dit « Paiement des offres : Pas encore ouvert ». Capture `captures/offres/f1-gift-paiement-ferme.png`.
- Pourquoi c'est un problème : la personne réessaie en vain ; elle ne sait pas que les offres sont fermées.
- Proposition : (1) distinguer 404 (« Les offres sont fermées pour le moment ; votre lien resservira quand elles rouvriront ») d'une panne réseau ; (2) lire `GET /api/status` (`paiement: "ferme"`).
- Question au propriétaire : afficher « offres fermées pour le moment » quand le paiement est désactivé (oui/non) ?

### OFFRES-15 · « État du service » : « Paiement des offres : Fonctionne » alors que rien ne peut être acheté
- Type : texte | illogique
- Gravité : faible
- Où : `/status`, `GET /api/status` (`services.paiement: "ok"`)
- Constat : serveur avec `SHH_PAIEMENT=1` sans clé OxaPay (`vente: "bientot"`) : `/status` affiche « Paiement des offres · Fonctionne » ; la page Offres affiche « Bientôt » et le bouton est inactif. Sans `SHH_PAIEMENT` : « Pas encore ouvert ».
- Pourquoi c'est un problème : deux pages contradictoires ; une personne qui vérifie l'état pour savoir si elle peut acheter est induite en erreur.
- Proposition : (1) `paiement: "ferme"` (« Pas encore ouvert ») tant que `vente` vaut `bientot` ; (2) ou trois états : « Pas encore ouvert », « Accès offerts seulement », « Fonctionne ».
- Question au propriétaire : l'état du paiement doit-il dire « Pas encore ouvert » tant qu'aucun moyen de paiement n'est configuré (oui/non) ?

### OFFRES-16 · La page d'accès offert dit « Accès Pro offert » quel que soit le pass, et range tout pass comme « offert »
- Type : bug | texte
- Gravité : faible
- Où : `web/src/ui/OffersGift.svelte` (`offers.gift.ok` écrit « Pro » en dur ; `garder(… moyen: "offert", jours: 365)`)
- Constat : `scripts-offres/x1.js` : un pass **Plus** (payé, inscrit comme un achat, ou offert) ouvert par `/pricing/gift#P` → « Accès Pro offert, jusqu'au … » ; l'envoi propose ensuite « Plus ». Un pass payé transmis ainsi (seul moyen de le porter sur un autre appareil sans compte) est rangé `moyen: "offert"`, `jours: 365` : plus de note de vente sur cet appareil, et la page de retour le traite comme un cadeau.
- Pourquoi c'est un problème : texte faux ; un client qui déplace son pass payé perd sa note de vente sur le nouvel appareil.
- Proposition : (1) afficher l'offre lue dans l'état (`{tier}`) ; (2) ranger `moyen: "offert"` seulement si le serveur le dit (champ `offert` dans l'état, sans risque : le porteur connaît déjà P) ; sinon « crypto » sans date de commande.
- Question au propriétaire : la page d'accès offert doit-elle afficher l'offre réelle du pass (Plus ou Pro) au lieu de « Pro » (oui/non) ?

### OFFRES-17 · Pass partagé entre plusieurs appareils : chacun voit ses propres « Go restants », faux pour les autres
- Type : illogique
- Gravité : faible
- Où : ligne « Ce partage utilisera … sur vos N Go restants », cadran « Go ce mois-ci » (estimation locale, `capa` « Go restants estimés sur cet appareil »)
- Constat : `scripts-offres/g7.js` : même accès offert sur A et B. A envoie 400 Mo Pro : A affiche « 299,61 Go restants », B affiche toujours « 299,98 Go restants » ; le serveur dit `jetons_restants: 30621` (≈ 299,0 Go à émettre, sans compter les jetons gardés par A). Même pour A, l'estimation (299,61) ne correspond pas au serveur. L'état n'est relu qu'une fois par jour.
- Pourquoi c'est un problème : le pass au porteur est fait pour être partagé (famille, équipe) ; chacun peut être refusé alors que son écran annonce des centaines de Go.
- Proposition : (1) relire l'état avant un partage payant plus gros que la réserve locale ; (2) dire « estimé sur cet appareil, l'offre peut servir ailleurs » à côté du chiffre, pas seulement dans « Mes capacités ».
- Question au propriétaire : relire les Go restants chez le serveur avant chaque partage payant de plus de 1 Go (oui/non) ?

### OFFRES-18 · Vente fermée : on peut tout choisir et cocher la renonciation à la rétractation, seul le dernier bouton dit « Bientôt »
- Type : à repenser
- Gravité : faible
- Où : `/pricing` (`OffersCheckout.svelte`, `ferme`)
- Constat : `scripts-offres/choix.js`, `zoom.js` : avec `vente: "bientot"`, « Choisir Plus » est un bouton plein de couleur, la sélection marche (« ✓ Plus choisi »), le récapitulatif affiche « Total 100 € », la case « … je renonce expressément à mon droit de rétractation » se coche ; seul le bouton final, gris, dit « Bientôt ». Captures `captures/offres/cartes-an-1440.png`, `recap-plus-an-1440.png`.
- Pourquoi c'est un problème : la personne fait tout le parcours (dont une renonciation à un droit) pour finir sur un bouton mort ; « Bientôt » n'est visible qu'en petit sur les cartes.
- Proposition : (1) vente fermée : boutons des cartes « Bientôt » (secondaires), case désactivée, une phrase en tête du panneau « Les offres ne sont pas encore en vente » ; (2) à défaut, masquer le panneau de paiement tant que la vente est fermée.
- Question au propriétaire : tant que la vente est fermée, désactiver le choix et la case du panneau de paiement (oui/non) ?

### OFFRES-19 · Exploitant : aucune commande hors tableau de bord pour révoquer un accès offert ou un pass par son empreinte
- Type : limite à ajouter
- Gravité : faible
- Où : `server/cmd/shhdrop/paiement.go` (`shhdrop admin paiement revoquer <commande>` seulement)
- Constat : `shhdrop admin` ne connaît que `paiement revoquer <commande>` (32 hexadécimaux d'une commande) ; un accès offert n'a pas de commande, il ne se révoque (et ne se crée, ne se nomme) que depuis le tableau de bord (port d'administration). Un pass signalé comme fuité (lien d'accès publié) ne peut pas être révoqué par son empreinte (identifiant de 64 hexadécimaux affiché dans la liste) si le tableau de bord est arrêté ou injoignable.
- Pourquoi c'est un problème : l'outil d'urgence (lien fuité : 30 Go par jour à quiconque) dépend du seul tableau de bord.
- Proposition : (1) `shhdrop admin paiement revoquer-pass <empreinte hex>` (réutilise `RevoquerEmpreinteBase`) ; (2) `shhdrop admin paiement offerts` (liste) ; la création reste au tableau de bord (le lien ne doit pas sortir dans un terminal partagé).
- Question au propriétaire : ajouter une commande `shhdrop admin` qui révoque un pass par son empreinte (oui/non) ?

### OFFRES-20 · Textes et aides de test en retard sur les décisions du 4-5 décembre
- Type : texte
- Gravité : faible
- Où : `web/src/routes/pages/content.ts:572` ; `web/ui-e2e/pass-helpers.ts` ; `web/ui-e2e/capacites.spec.ts:104` ; tableau de bord (carte « Accès offerts »)
- Constat : (a) Conditions d'utilisation et de vente : « Mise à jour le 3 décembre 2026 » alors que les prix (D42-103) et le comparatif (D42-104) ont changé le 5 décembre (les chiffres sont lus dans `PAID`, mais la date ne bouge pas) ; (b) `pass-helpers.ts` : commentaires « 10240 jetons de 100 Mo », « 1 024 = 100 Go » (aujourd'hui 30 720 jetons de 10 Mo) et jour UTC (`Math.floor(Date.now()/1000/JOUR)`) au lieu du jour de Paris : entre 23 h et minuit (heure de Paris) l'aide inscrit un pass commencé la veille ; (c) `capacites.spec.ts` attend « Places par salon : 10 » pour Pro, l'écran réel affiche « 20 » (capture `captures/offres/g3-compte-pro.png`) ; (d) tableau de bord : « 300 Go à envoyer par période de 30 jours » alors que la réserve se remet à neuf de date à date.
- Pourquoi c'est un problème : date de version des conditions fausse (preuve de ce qui a été accepté) ; tests qui échoueront ou passeront pour de mauvaises raisons.
- Proposition : (1) dater les conditions au 5 décembre, et le faire à chaque changement de `PAID` (test qui compare) ; (2) mettre à jour l'aide (jour de Paris, 30 720) et `capacites.spec.ts` ; (3) « par mois, de date à date » au tableau de bord.
- Question au propriétaire : mettre la date des conditions à jour automatiquement quand les prix ou limites changent (oui/non) ?
