# Constats — zone « textes » (relecture de tous les textes visibles, FR puis EN)

Serveur d'essai : port 20220 (lanceur commun, réglages par défaut). Scripts : `$ESSAI/scripts-textes/` (dump.js, flux.js, offres.js, lang.js, liens.js, typo.py). Textes rendus extraits : `$ESSAI/scripts-textes/out/` (une page par fichier, FR et EN). Captures : `$ESSAI/captures/textes/`.

## Couvert
- Pages d'information rendues, FR et EN (/ et /en, /security, /privacy, /terms (dont conditions de vente), /legal, /report, /verify, /contact, /status, /pricing), texte complet extrait de la page servie, sections repliées ouvertes.
- Écrans de l'application rendus : accueil (FAQ comprise), envoi (composeur, options, cadran « Go du jour »), « Lien prêt », écran d'ouverture et de contenu (1ʳᵉ et dernière ouverture), Partages, Salons, Compte (connexion, inscription, clé de récupération), « Créer un salon » (vitrine), Offres (mois et an, récapitulatif Plus), 404 — en FR et en EN.
- Lecture intégrale de `web/src/i18n/fr.ts` (1 892 clés) et de `web/src/routes/pages/content.ts` (y compris les ajouts « avec compte ») ; `en.ts` : comparaison des clés (aucune manquante, aucune non traduite) et relecture des textes principaux.
- Vérification des chiffres contre le code serveur : jetons (offres.go), seuil de signalement (report.go), essais du salon (essais.go), limite de salons (handlers_salon.go), état du service (maintenance.go, paiement.go), schéma des partages (store.go), bourrage (pure.ts, spec sans-bourrage), langue (static.go, Caddyfile), surveillance horaire (verifier-site.yml).
- Contrôle automatique de la typographie (espaces avant « ; : ! ? », guillemets) sur fr.ts et content.ts.

## Non couvert (et pourquoi)
- Écrans qui demandent un compte connecté ou un salon vivant à plusieurs (conversation, appels, gestion du salon, Paramètres, code d'accès, paiement réel) : relus seulement dans fr.ts/en.ts, pas rendus (couverts par les zones compte, salon-*, appels, offres).
- Notifications système et annonces pour lecteurs d'écran : relues dans le dictionnaire seulement.
- Doublons évités : déjà remontés par d'autres zones et non répétés ici : « Go du jour » faux (ENVOI-1, COMPTE-4, ROBUSTESSE-8), « Paiement des offres · Fonctionne » (ROBUSTESSE-13), coche sur la fonction « Bientôt » du récapitulatif (OFFRES-3), « seule la création de salon demande un compte » (COMPTE-16), 2 000 caractères (CONV-4), limite cachée de 5 salons par jour (ROBUSTESSE-15), adresses anglaises de l'envoi (ENVOI-8, OUV-13), conseil de navigation privée du salon (SALON-ACCES-19), « Le lien ne sera plus jamais affiché » (ENVOI-7).

---

### TEXTES-1 · Confidentialité : « Une preuve vaut 1 Go … palier (1, 2, 5, 10 ou 20 Go) » est faux depuis le 4 décembre, et contredit la phrase juste au-dessus
- Type : texte (confidentialité)
- Gravité : élevée
- Où : /privacy et /en/privacy, « Offres payantes : le paiement », 6ᵉ puce (content.ts:463 FR, :954 EN) ; aussi 7ᵉ puce (appels, « utilise une preuve anonyme »)
- Constat : la page dit « Une preuve vaut 1 Go : un partage en utilise autant que de Go dans sa taille arrondie au palier (1, 2, 5, 10 ou 20 Go), que notre serveur connaît déjà ; il voit donc que ces preuves vont ensemble, rien de plus. » Or le serveur compte 1 jeton = 10 Mio réellement envoyés (server/internal/paiement/offres.go:46 et :52, D42-97), et un appel sans limite en dépense 10 (`JetonsAcces = 10`, offres.go:89). La 3ᵉ puce de la même section dit déjà « une preuve par tranche de 10 Mo », et les conditions de vente « à 10 Mo près ». La page se contredit à trois puces d'écart. La puce « appels » dit « votre appareil utilise une preuve anonyme » (au singulier) alors qu'il en dépense 10.
- Pourquoi c'est un problème : c'est la page qui décrit ce que le serveur apprend (RGPD art. 13). Avec des jetons de 10 Mo, le nombre de jetons dépensés révèle la taille du partage à 10 Mo près, pas « au palier » : l'affirmation « rien de plus » minimise ce que le serveur voit.
- Proposition (texte exact) :
  - FR : « Chaque partage payant utilise des preuves anonymes, signées « en aveugle » (Privacy Pass) : quand votre appareil demande des preuves, notre serveur voit le pass et combien il en prend ; quand un partage en utilise, il voit des preuves valables pour Plus ou Pro, sans pouvoir savoir de quel pass elles viennent. Une preuve vaut 10 Mo : un partage en utilise une par tranche de 10 Mo envoyée. Notre serveur voit donc que ces preuves vont ensemble, et la taille du partage à 10 Mo près, qu'il connaît déjà par l'envoi ; rien de plus. »
  - Appels, FR : « … votre appareil utilise 10 preuves anonymes (100 Mo de votre offre) au premier appel dans un salon … »
  - EN : « Each paid share uses anonymous proofs, signed “blind” (Privacy Pass) … A proof is worth 10 MB: a share uses one per 10 MB sent. Our server therefore sees that these proofs go together, and the share's size to within 10 MB, which it already knows from the upload; nothing more. » ; calls: « … your device uses 10 anonymous proofs (100 MB of your plan) at the first call in a room … »
- Question au propriétaire : remplace-t-on la puce par le texte « une preuve vaut 10 Mo » ci-dessus (oui/non) ?

### TEXTES-2 · Taille des partages : la page Sécurité annonce « sans bourrage » alors que le site bourre encore ; l'écran d'envoi dit l'inverse
- Type : texte (confidentialité, contradiction)
- Gravité : élevée
- Où : /security, détails techniques, puce « Taille » (content.ts:392 FR, :890 EN) ; écran « Envoi en cours » `seal.padding` (fr.ts:331, Sealing.svelte:397) ; accueil `demo.s4.d` et `home.sees.keep.2` (« sa taille arrondie », « leur taille approximative ») ; /privacy « sa taille arrondie »
- Constat : `CREATION_SANS_BOURRAGE = false` (web/src/engine/pure.ts:209) : la création garde les paliers (temps 1 de docs/conception/specs/2026-12-05-sans-bourrage.md §4). Pourtant la page Sécurité dit déjà : « Le partage est gardé à sa taille chiffrée, sans bourrage : le serveur la connaît aussi à 64 Kio près ». Pendant l'envoi, l'écran dit au même moment : « Des données neutres sont ajoutées pour ne pas révéler la taille exacte de vos fichiers. » Les deux textes sont publiés ensemble : l'un des deux est faux aujourd'hui, l'autre le sera au temps 2.
- Pourquoi c'est un problème : promesse de confidentialité contradictoire sur un point vérifiable par tous (taille du fichier sur le serveur). Au temps 2, `seal.padding` deviendra faux, et « taille arrondie » (accueil, Confidentialité) trompeur : la taille sera connue à 64 Kio près.
- Proposition :
  1. (recommandée) Lier les textes au drapeau : tant que `CREATION_SANS_BOURRAGE` est faux, Sécurité dit « Le partage est gardé à une taille arrondie (palier) : le serveur ne connaît sa taille qu'à ce palier près au repos, mais il l'a vue à 64 Kio près pendant l'envoi. » ; au temps 2, retirer `seal.padding` (ou le remplacer par « Le serveur voit la taille chiffrée de vos fichiers, à 64 Kio près, jamais leur nom ni leur contenu. ») et remplacer « sa taille arrondie » par « sa taille, à 64 Kio près ».
  2. Passer au temps 2 avant la prochaine mise en ligne et corriger les trois textes en même temps.
- Question au propriétaire : A) textes conditionnés au drapeau maintenant, ou B) tout corriger le jour du temps 2 (en retirant d'ici là la phrase « sans bourrage ») ?

### TEXTES-3 · « S'efface … après 2 ouvertures » : faux, le partage reste lisible jusqu'à l'échéance
- Type : texte (faux par rapport au comportement)
- Gravité : moyenne
- Où : options du composeur `options.summary` (« S'efface dans 12 h ou après 2 ouvertures, au premier des deux. ») ; « Lien prêt » `ready.selfdestruct` (« S'efface tout seul : après 2 ouvertures, ou à cette heure ») ; EN « Erased in 12h or after 2 opens, whichever comes first », « Erases itself: after 2 opens… »
- Constat : reproduit (flux.js, partage sans mot de passe, 2 ouvertures) : après la 2ᵉ ouverture, l'écran du destinataire dit « Personne d'autre ne pourra ouvrir ce partage. Vous pouvez y revenir depuis ce navigateur jusqu'à son échéance, puis il sera effacé du serveur. » (out/flux-fr-FR-4-r2-content.txt). Les pages Sécurité, Confidentialité et l'accueil (« La vie d'un lien ») disent la même chose. Seuls le composeur et « Lien prêt » promettent l'effacement à la dernière ouverture.
- Pourquoi c'est un problème : l'expéditeur croit son contenu effacé du serveur dès la dernière ouverture ; il reste jusqu'à l'échéance (jusqu'à 24 h, 7 jours en Pro).
- Proposition (texte exact) :
  - `options.summary` FR : « {opens} au plus, pendant {ttl}. Effacé du serveur au bout de {ttl}, ou plus tôt si vous le supprimez. » ; EN : « {opens} at most, for {ttl}. Erased from the server after {ttl}, or sooner if you delete it. »
  - `ready.selfdestruct` FR : « Plus personne d'autre ne peut l'ouvrir après {opens}. Effacé du serveur à cette heure ({ttl} après l'envoi, arrondie au quart d'heure supérieur), ou plus tôt si vous le supprimez. » ; EN : « Nobody else can open it after {opens}. Erased from the server at that time ({ttl} after sending, rounded up to the next quarter hour), or sooner if you delete it. »
- Question au propriétaire : remplace-t-on les deux phrases par les versions ci-dessus (oui/non) ?

### TEXTES-4 · Conditions d'utilisation et de vente datées du 3 décembre alors que prix et limites ont changé le 5
- Type : texte (juridique)
- Gravité : élevée
- Où : /terms, chapeau : « Mise à jour le 3 décembre 2026. » (content.ts:572), EN « Updated on 3 December 2026. » (:1059)
- Constat : la même page affiche les prix et limites du 5 décembre (Plus 10 €/100 €, Pro 25 €/250 €, 150/300 Go, 4 Go par jour, minimum de 10 Mo, D42-103 et D42-104). La date est écrite à la main, sans lien avec la version.
- Pourquoi c'est un problème : la clause « Modifications » renvoie à cette date (« La date de mise à jour est indiquée en haut de cette page ») ; en cas de litige, une date fausse brouille la version opposable (prix et volume).
- Proposition : mettre « Mise à jour le 5 décembre 2026. » / « Updated on 5 December 2026. » ; ajouter un test (content.test.ts) qui échoue si `PAID`, `GO_PAR_JOUR`, `PARTAGE_MIN` ou `MAX_OPENS` changent sans changer la date (empreinte des constantes gardée à côté de la date).
- Question au propriétaire : ajoute-t-on ce test de cohérence date/constantes (oui/non) ?

### TEXTES-5 · Mentions légales et conditions de vente : informations obligatoires absentes (identité de l'éditeur, médiateur, TVA, mineurs, rétractation)
- Type : texte (juridique)
- Gravité : élevée
- Où : /legal « Éditeur » (content.ts:686-688) ; /terms « Offres payantes : conditions de vente » (content.ts:593-607)
- Constat (lecture, pas d'avocat) :
  1. « Shhgone est édité par un entrepreneur individuel (EI). » et « Directeur de la publication : l'éditeur. » : ni nom, ni adresse, ni téléphone, ni numéro d'immatriculation (SIREN/RNE). La LCEN (art. 1-1, I) les exige d'une personne qui vend ; le Code de la consommation (L221-5, R111-1) exige l'identité et l'adresse du vendeur avant tout contrat. Choix validé le 2 décembre (aucun emplacement à compléter) : signalé ici, pas corrigé.
  2. Aucun médiateur de la consommation (Code de la consommation L612-1, L616-1 : coordonnées du médiateur obligatoires sur le site et dans les conditions de vente dès qu'on vend à des consommateurs).
  3. Franchise de TVA (comment de content.ts:15, CGI art. 293 B) jamais dite près des prix : « TVA non applicable, article 293 B du CGI » manque (obligatoire sur la facture ; recommandé près du prix).
  4. Compte dès 15 ans (« Il faut avoir au moins 15 ans »), achat avec compte : rien sur l'achat par un mineur (accord des parents).
  5. Rétractation : la case renvoie à L221-28 (exceptions) ; pour un service qui commence pendant le délai, le régime de base est L221-25 (demande expresse, puis paiement au prorata en cas de rétractation). « une période commencée n'est pas remboursée » peut être contestée.
- Pourquoi c'est un problème : la vente ne peut pas ouvrir avec ces manques (sanctions administratives, contrat attaquable). docs/juridique/avant-la-vente.md en liste peut-être une partie : à rapprocher.
- Proposition :
  1. (recommandée) Avant d'ouvrir la vente (clé OxaPay), ajouter dans « Éditeur » : nom et prénom suivis de « EI », adresse (ou domiciliation), téléphone, numéro SIREN ; dans les conditions de vente : « Médiation : en cas de litige non résolu avec nous, vous pouvez saisir gratuitement le médiateur de la consommation [nom, adresse, site]. » ; près des prix : « TVA non applicable, article 293 B du CGI. » ; « Un mineur doit avoir l'accord de ses parents pour acheter une offre. » ; faire relire L221-28 contre L221-25 par l'avocat.
  2. Garder l'anonymat de l'éditeur tant que rien n'est vendu, et bloquer l'ouverture de la vente sur ces points (test bloquant).
- Question au propriétaire : bloque-t-on l'ouverture de la vente tant que ces cinq points ne sont pas réglés (oui/non) ?

### TEXTES-6 · Un navigateur anglais arrive sur l'accueil et les pages d'information en français, sans aucun moyen de changer ; la page Confidentialité affirme l'inverse
- Type : texte + illogique
- Gravité : élevée
- Où : « / », « /security », « /pricing »… ; /privacy « Sur votre appareil » : « La langue affichée suit celle de votre navigateur : rien n'est gardé pour cela. » ; commentaire faux dans web/src/i18n/i18n.svelte.ts:53-55 (« le serveur y a déjà envoyé un navigateur anglophone vers « /en », static.go »)
- Constat : reproduit (lang.js), navigateur en-US : « / » → `lang=fr`, « Un lien chiffré, puis ça s'efface. » ; « /security » → français ; « /send », « /shares », « /account/sign-up » → anglais. Navigateur de-DE : tout en français (la spec langues prévoit le repli en anglais). Le serveur ne redirige pas (static.go:293 : « Aucun renvoi selon la langue », Caddy retire Accept-Language) et aucune page n'offre de lien « English » (seulement des balises hreflang). En naviguant, la langue change d'un clic à l'autre (accueil FR → Envoyer EN → Sécurité FR).
- Pourquoi c'est un problème : un visiteur anglophone tombe sur un site français sans issue visible ; la phrase de la page Confidentialité est fausse pour ces pages. (ENVOI-8 et OUV-13 traitent l'absence d'adresse anglaise de l'envoi et de « /s » ; ici : l'entrée du site et le texte.)
- Proposition :
  1. (recommandée) Ajouter dans l'en-tête et le pied de page un lien visible « English » / « Français » vers la même page dans l'autre langue (lien simple, rien de gardé) ; corriger le texte : « La langue des pages d'information est celle de leur adresse (« /en » pour l'anglais) ; les autres écrans suivent la langue de votre navigateur. Rien n'est gardé pour cela. » (EN : « The language of the information pages is set by their address (“/en” for English); the other screens follow your browser's language. Nothing is stored for it. ») ; corriger le commentaire de i18n.svelte.ts.
  2. Petit script en tête de « / » qui renvoie un navigateur non francophone vers « /en » (sans rien garder).
- Question au propriétaire : A) lien « English / Français » visible, B) renvoi automatique côté navigateur, ou C) les deux ?

### TEXTES-7 · « Aucune date de création n'est gardée » : l'heure de création se déduit de ce qui est gardé
- Type : texte (confidentialité)
- Gravité : moyenne
- Où : /security « Ce que voit notre serveur », 4ᵉ puce (content.ts:324, EN :825)
- Constat : la table `shares` garde `ttl_hours` et `expires_at` (server/internal/store/store.go:40-41). Heure de création = `expires_at − ttl_hours`, au quart d'heure près. Même chose pour les salons (durée choisie parmi 1, 6, 12, 24 h).
- Pourquoi c'est un problème : la phrase laisse croire que l'heure d'envoi n'est pas connue au repos ; un saisisseur du disque la retrouve à 15 min près.
- Proposition (texte exact) : FR « Aucune date de création n'est écrite. Mais l'échéance (arrondie au quart d'heure) et la durée choisie sont gardées : l'heure de l'envoi s'en déduit, au quart d'heure près. » ; EN « No creation date is written. But the expiry (rounded to the quarter hour) and the chosen duration are kept: the time of sending can be worked out from them, to the quarter hour. »
- Question au propriétaire : corrige-t-on la phrase ainsi (oui), ou préfère-t-on ne plus garder `ttl_hours` en base (non, changement de code) ?

### TEXTES-8 · « Toutes les heures, un contrôle automatique … nous alerte » : vrai seulement si une variable du dépôt est posée
- Type : texte (promesse)
- Gravité : moyenne
- Où : /security#verifier (= /verify), « Comment c'est prouvé », 4ᵉ puce (content.ts:153, EN :235)
- Constat : .github/workflows/verifier-site.yml ne tourne que si `vars.SHH_SONDE_HOTE` est posée (« Inactive tant que la variable du dépôt SHH_SONDE_HOTE … n'est pas posée »). La page l'annonce sans condition. Je ne peux pas vérifier d'ici si la variable est posée.
- Pourquoi c'est un problème : garantie de sécurité affichée publiquement ; si la variable manque, elle est fausse.
- Proposition : vérifier `gh api repos/Skoow/shhgone/actions/variables/SHH_SONDE_HOTE` et le dernier passage du workflow avant chaque mise en ligne (ajouter au test bloquant de mise en ligne) ; sinon retirer la phrase. Préciser aussi : « … nous alerte par e-mail au moindre écart » n'est vrai que pour un écart vu de GitHub (déjà nuancé plus bas, à garder).
- Question au propriétaire : la variable SHH_SONDE_HOTE est-elle posée sur le dépôt public (oui/non) ?

### TEXTES-9 · Entrée d'un salon : « un message, 5 min après sa lecture par tous » même si le salon a choisi 1 min ou 1 h
- Type : texte (faux selon le réglage)
- Gravité : moyenne
- Où : écran d'entrée du salon, `salon.intro.l2` (fr.ts:1499, routes/salon/Explication.svelte:99)
- Constat : la valeur « 5 min » est écrite en dur ; le salon peut choisir « 1 min après lecture », « 5 min » ou « 1 h » (`salon.regle.*`, message système « {nom} a réglé l'effacement des messages »). La page Sécurité, elle, dit bien « (le salon peut choisir une autre règle) ».
- Pourquoi c'est un problème : un invité lit « 5 min » puis voit ses messages rester 1 h (ou partir en 1 min).
- Proposition (texte exact) : FR « Tout s'efface à {heure} au plus tard (dans {duree}) ; un message, peu après sa lecture par tous (5 min par défaut, le salon peut changer ce délai). » ; EN « Everything is erased at {heure} at the latest (in {duree}); a message, shortly after everyone has read it (5 min by default; the room can change this). »
- Question au propriétaire : remplace-t-on la phrase par cette version (oui/non) ?

### TEXTES-10 · FAQ « J'ai perdu l'accès à mon compte… » : la phrase sur l'offre payée ne répond pas et laisse croire qu'elle continue
- Type : texte (faux par omission)
- Gravité : moyenne
- Où : accueil, FAQ, `home.faq.compte.a` (fr.ts:120 ; EN idem)
- Constat : « Une offre payée, elle, n'est jamais reconduite : c'est un paiement unique, rien n'est prélevé ensuite et elle s'arrête seule à sa date de fin. » L'offre est rattachée au compte (D42-65, CGV) : sans le compte, elle n'est plus utilisable, et nous ne pouvons pas la transférer. La phrase rassure sur un prélèvement (qui n'existe jamais) au lieu de dire ce qui est perdu.
- Proposition (texte exact) : FR « Sans passkey ni clé de récupération, personne ne peut rouvrir le compte, pas même nous : nous ne gardons aucun moyen de vous joindre ni aucune copie lisible de vos données. Une offre payée rattachée à ce compte n'est plus utilisable et ne peut pas être transférée ; rien n'est prélevé ensuite. Ne nous envoyez jamais votre clé ni un mot de passe. » ; EN « … A paid plan tied to that account can no longer be used and cannot be transferred; nothing is charged afterwards. Never send us your key or a password. »
- Question au propriétaire : confirme-t-on qu'une offre d'un compte perdu est perdue sans transfert possible (oui/non) ?

### TEXTES-11 · Récapitulatif de l'offre : « remis à neuf au début de chaque mois » contredit « de date à date »
- Type : texte (contradiction)
- Gravité : moyenne
- Où : /pricing, récapitulatif, `offers.summary.reserve` (fr.ts:1036, EN « renewed at the start of each month ») ; cadran du compte `capa.date` « Remis à neuf le {date} »
- Constat : rendu (offres.js) : « 150 Go inclus par mois, de date à date, remis à neuf au début de chaque mois ». Les conditions de vente disent « par mois (de date à date) ». « Au début de chaque mois » se lit « le 1ᵉʳ du mois ». « Remis à neuf » se dit d'un objet, pas d'un volume.
- Proposition (texte exact) : FR « {n} Go inclus par mois, rechargés chaque mois à la date d'achat (par exemple le 5) : les Go non utilisés ne se reportent pas. Un partage compte ce qui est réellement envoyé, à 10 Mo près ; un appel sans limite dans un salon compte pour 100 Mo. » ; `capa.date` FR « Rechargé le {date} » ; EN « {n} GB included per month, topped up each month on your purchase date (for example the 5th): unused GB do not carry over… » ; `capa.date` EN « Tops up on {date} ».
- Question au propriétaire : adopte-t-on « rechargés chaque mois à la date d'achat » (oui/non) ?

### TEXTES-12 · Pavés illisibles dans Sécurité et Confidentialité
- Type : texte (clarté, longueur)
- Gravité : moyenne
- Où : /security « Ce que Shhgone ne peut pas faire », puce « Protéger « Salons » » (≈ 1 000 caractères, content.ts:344) et puce « Tout effacer dans les fichiers » (≈ 900) ; /privacy « Si vous créez un compte », puce du « second coffre » (≈ 1 500 caractères, content.ts:1280) ; /privacy « Sur votre appareil », puce « Partages » (≈ 1 000, :445) ; /privacy « Ce que nous ne gardons pas », 1ʳᵉ puce (une phrase de 4 propositions) ; message `err.limit.day` (5 informations en une phrase)
- Constat : une seule puce mélange code d'accès, biométrie, attaque par copie du stockage, durée d'essai, déconnexion et retrait d'un salon ; la puce du coffre mélange contenu, retour d'un clic, partages reçus, mots de passe, déconnexion, migration et délai d'écriture (« Son écriture est retardée… » : « son » renvoie à « ce second coffre », dix lignes plus haut).
- Pourquoi c'est un problème : la personne non technicienne ne lit pas ; les vraies limites (« quiconque utilise votre appareil connecté peut ouvrir ces liens ») sont noyées.
- Proposition : découper chaque pavé en sous-titre + 3 à 5 puces courtes. Exemple pour « Protéger « Salons » » :
  « Protéger « Salons » si quelqu'un utilise votre appareil déverrouillé :
  – les salons où vous êtes entré s'y rouvrent d'un clic, sans mot de passe, tant qu'ils durent ;
  – le code d'accès (Paramètres) cache Paramètres, Salons et Partages contre un regard rapide ; il ne résiste pas à quelqu'un qui copie les données du navigateur (quelques heures à quelques jours pour essayer tous les codes) ;
  – pour une vraie protection, verrouillez l'appareil (code, Face ID, empreinte) ;
  – code oublié : déconnectez-vous puis reconnectez-vous avec votre passkey, le code est effacé. »
  Pour la puce du coffre : une puce « Ce que garde le coffre », une « Ce qu'il ne garde jamais (mots de passe) », une « Qui peut le lire (personne chez nous ; quiconque utilise votre appareil connecté) », une « Quand il s'écrit (2 à 12 min plus tard, pour ne pas dater vos partages) ».
- Question au propriétaire : accepte-t-on de découper ces quatre puces en sous-listes (oui/non) ?

### TEXTES-13 · Jargon resté visible
- Type : texte (clarté)
- Gravité : faible
- Où et propositions :
  - « palier » : /privacy « taille arrondie au palier » (disparaît avec TEXTES-1), « date de création, palier, appareils » (droits, COMPTE_FR) → « offre » ; `salon.new.err.palier` (clé seulement, texte correct).
  - « coffre », « second coffre » (/privacy, FAQ `home.faq.liste.compte`) → « vos listes chiffrées » ou définir une fois : « votre coffre (vos données chiffrées, que nous ne pouvons pas lire) ».
  - « code à sens unique » (12 fois dans /privacy) → définir à la 1ʳᵉ occurrence : « un code à sens unique (une empreinte dont on ne peut pas retrouver l'original) », puis « une empreinte ».
  - « pass » (Confidentialité, Offres) → définir : « le pass (un numéro tiré au hasard par votre appareil, qui prouve votre achat) ».
  - « Formule de ce partage » (`options.formule.label`) → « Offre utilisée pour ce partage » (le site dit « offre » partout ailleurs).
  - « Go du jour » (`capa.partages`) → « Volume du jour » ; EN « GB today » → « Today's volume ».
  - « vérificateurs qui ne permettent pas de déchiffrer » (/privacy 1ʳᵉ puce) → « des codes de contrôle qui ne permettent pas de déchiffrer ».
  - « S_gestion », « octroi », « K_lien », « segment » : absents des textes visibles (seulement dans les clés et commentaires) ; « segments » subsiste dans le nom de clé `compose.block.segments`, texte traité par ENVOI-9.
- Question au propriétaire : remplace-t-on « Formule » par « Offre » et « Go du jour » par « Volume du jour » (oui/non) ?

### TEXTES-14 · Promesses absolues à nuancer
- Type : texte (juridique, promesse risquée)
- Gravité : moyenne
- Où et propositions :
  - /security détails techniques, puce « Salon » : « un enregistrement fait aujourd'hui ne pourra pas être déchiffré par un futur ordinateur quantique » → « l'échange de clés est conçu pour résister à un futur ordinateur quantique qui aurait enregistré la conversation aujourd'hui ». EN : « the key exchange is designed to resist a future quantum computer that recorded the conversation today ».
  - même puce, appels : « hybride post-quantique quand les deux navigateurs le proposent (Chrome et Edge récents, par exemple) » : affirmation sur des navigateurs tiers, à vérifier à chaque version ou à retirer l'exemple.
  - /privacy « Transferts » : « Nous ne transférons aucune donnée hors de l'Union européenne » puis « Seule exception possible, le paiement » : formuler « Nous ne transférons aucune donnée hors de l'Union européenne, sauf pour le paiement : … ».
  - /security « Votre adresse IP … Elle n'est écrite nulle part » : vrai pour notre serveur (Caddy `output discard`), pas pour l'hébergeur ni le réseau → « Notre serveur ne l'écrit nulle part. »
  - « Le serveur n'a jamais votre contenu en clair » (`error.server.body2`) : garder, c'est la base du service ; mais « jamais » partout ailleurs est déjà bien borné.
- Question au propriétaire : adopte-t-on « conçu pour résister » à la place de « ne pourra pas être déchiffré » (oui/non) ?

### TEXTES-15 · Typographie : pages d'information sans espaces insécables (sauf Contact) ; formats anglais incohérents
- Type : texte (forme, regroupé)
- Gravité : faible
- Où : content.ts (230 lignes concernées) ; écrans EN
- Constat :
  - FR : sur Sécurité, Confidentialité, Conditions, Mentions, Signaler, Vérifier, les deux-points, points-virgules et points d'interrogation sont précédés d'une espace normale (vérifié dans le texte rendu : « avant de partir : nous ne pouvons… »), et les guillemets « » d'espaces normales (« « Signaler ce partage » », « « Ouvrir » utilise… » dans fr.ts:613, 629, 789, 854, 1317, 1854, 1884 aussi). Le signe peut passer seul en début de ligne sur téléphone. La page Contact, elle, utilise  . Le test i18n.test.ts ne contrôle que fr.ts, pas content.ts.
  - Unités : « 24 h » avec espace normale dans content.ts (`${v.h} h`, « 24 h au plus en gratuit », vérifié dans le texte rendu) ; fr.ts, lui, met bien l'insécable entre nombre et unité.
  - EN : la même durée s'écrit « 24h » (options, offres, `formatDuration`), « 24 h » (pages d'information : « 24 h at most on the free plan »), « 12 h 02 min » (compte à rebours), « (in 12 h) » (« Link ready ») : quatre formes sur un même parcours.
- Proposition : étendre le test typographique de i18n.test.ts à content.ts (espace fine insécable avant ; : ! ?, insécable dans « », entre nombre et unité) et corriger par remplacement automatique ; en anglais, un seul format « 24 h » (avec insécable) partout, y compris `formatDuration` et `formatCountdown`.
- Question au propriétaire : étend-on le test typographique aux pages d'information (oui/non) ?

### TEXTES-16 · Mêmes choses nommées différemment
- Type : texte (cohérence, regroupé)
- Gravité : faible
- Où et propositions :
  - Offre gratuite : « Essentiel » (carte du compte, « Votre offre : Essentiel », Offres), « Gratuit » (prix), « en gratuit » (pages), « Essentiel aujourd'hui » (accueil). → un seul nom : « Gratuit » partout (« Votre offre : Gratuite »), ou « Essentiel » partout avec « (gratuit) » à côté.
  - Créateur du salon : « créateur » (Sécurité, salon, signalement), mais « Vous êtes l'admin » (`rooms.admin`) → « Vous l'avez créé ».
  - Lien de gestion : « Lien de gestion », « lien de suppression » (« Copier le lien de suppression »), « Suivi et suppression », « Suivi du partage » (PG-5 en parle côté page) → garder « lien de gestion » et dire « (il permet de suivre et de supprimer le partage) ».
  - « Signaler un abus » : chapeau « vous pouvez le signaler en deux gestes » alors que la marche en compte trois (Signaler ce partage → catégorie → Signaler) → « en quelques gestes ».
  - Vitrine du salon : exemple à 4 personnes et « 2 places libres », alors que tout salon a 20 places (D42-102) → « 16 places libres ».
  - « dl.fail.activation » : « Appuyez à nouveau sur Enregistrer » alors que le bouton du partage s'appelle « Télécharger » → « Appuyez à nouveau sur Télécharger » (EN « Press Download again »).
- Question au propriétaire : l'offre gratuite s'appelle-t-elle A) « Gratuit » ou B) « Essentiel » ?

### TEXTES-17 · Page Sécurité : redites et petites corrections de forme (regroupées)
- Type : texte (forme)
- Gravité : faible
- Où : /security
- Constat et propositions :
  - « Ce que voit notre serveur » dit deux fois la taille : 1ʳᵉ puce « Des données chiffrées, et leur taille à 64 Kio près » et 3ᵉ puce « La taille d'un partage (à 64 Kio près) » → 3ᵉ puce : « L'heure des envois et des ouvertures, et quels morceaux chiffrés sont lus. »
  - « Kio » (pages) contre « Ko/Mo/Go » (écrans, base 1024) : choisir « Ko » partout pour le grand public, « Kio » seulement dans les détails techniques.
  - Chapeau : « voici ce qui est vrai aujourd'hui » : bien ; mais le sommaire liste 10 sections dont « Ce que le compte ne protège pas » entre deux sections sur les partages : la placer après « Dans un salon ».
  - « Fermé à clé sur votre appareil » : le titre parle d'un verrou, le texte de chiffrement → « Chiffré sur votre appareil ».
- Question au propriétaire : unifie-t-on « Kio » en « Ko » hors détails techniques (oui/non) ?

### TEXTES-18 · Anglais peu naturel
- Type : texte (EN, regroupé)
- Gravité : faible
- Où et propositions (actuel → proposé) :
  - `capa.heure` « Again at 11:00 PM » → « Resets at 11:00 PM ».
  - `capa.partages` « GB today » → « Today's volume » ; `capa.go` « GB this month » → « This month's volume ».
  - `home.offers.lede` « Free stays complete and private. Plus and Pro will add space, with the same encryption. » → « The free plan is complete and private. Plus and Pro add space and time, with the same encryption. » (FR : « Plus et Pro ajoutent de la place et de la durée » : les prix sont affichés, le futur ne convient plus.)
  - `ready.selfdestruct` « Erases itself » → voir TEXTES-3.
  - `hero.lede2.salon` « Opening it takes the link » → « You need the link to open it ».
  - `home.priv.account.p.comptes` « No account to share or join. To create a room, an account with neither email nor password, using a passkey. » (phrase sans verbe) → « No account needed to share or join. Creating a room takes an account with no email or password: just a passkey. » (FR de même : « Aucun compte pour partager ou rejoindre. Créer un salon demande un compte, sans e-mail ni mot de passe : une passkey suffit. »)
  - `offers.card.yearEq` « just €8.33 a month, save €20 » : bien ; FR « soit 8,33 € par mois, 20 € d'économie » : bien.
  - « Essential » (offre gratuite) : voir TEXTES-16.
- Question au propriétaire : valide-t-on ces reformulations anglaises en bloc (oui/non) ?

### TEXTES-19 · Retour de paiement : « enregistré sur cet appareil » alors que l'offre est rattachée au compte
- Type : texte (faux depuis D42-65)
- Gravité : faible
- Où : `offers.ret.paid.body` « {tier} est enregistré sur cet appareil jusqu'au {date}. » ; `offers.mine` « Une offre est gardée sur cet appareil. »
- Constat : depuis le 2 décembre (D42-65), une offre s'achète avec un compte et suit le compte (page Offres : « vous la retrouvez sur les appareils où vous êtes connecté »). Le retour de paiement parle encore de l'appareil.
- Proposition (texte exact) : FR « {tier} est ajouté à votre compte jusqu'au {date} : vous le retrouvez sur les appareils où vous êtes connecté. » ; `offers.mine` « Votre compte a une offre. » ; EN « {tier} is added to your account until {date}: you'll find it on the devices where you are signed in. »
- Question au propriétaire : remplace-t-on « sur cet appareil » par « à votre compte » dans ces deux textes (oui/non) ?

### TEXTES-20 · « Conditions de vente » introuvables comme telles
- Type : texte (juridique, accessibilité de l'information)
- Gravité : moyenne
- Où : page Offres, lien « Conditions de vente » → `/terms` (haut de la page « Conditions d'utilisation ») ; pied de page : pas de lien « Conditions de vente »
- Constat : relevé (liens.js) : « Terms of sale -> /en/terms », sans ancre vers la section `vente`. Le titre de la page reste « Conditions d'utilisation » ; il faut faire défiler pour trouver « Offres payantes : conditions de vente ».
- Pourquoi c'est un problème : les conditions de vente doivent être accessibles facilement avant la commande ; le lien promet une page qui n'existe pas sous ce nom.
- Proposition : lien vers `/terms#vente` (la section a déjà l'id `vente`) ; ajouter « Conditions de vente » dans le pied de page (colonne « Légal ») ; titre de la page : « Conditions d'utilisation et de vente » (EN « Terms of use and sale »).
- Question au propriétaire : renomme-t-on la page « Conditions d'utilisation et de vente » (oui/non) ?

### TEXTES-21 · « La liste s'efface quand vous fermez le navigateur » : c'est l'onglet
- Type : texte (faux)
- Gravité : moyenne
- Où : /privacy « Sur votre appareil », puce Partages (« elle s'efface quand vous fermez le navigateur ») ; FAQ `home.faq.liste.a` (« ne vit que dans le navigateur ouvert : elle s'efface quand vous le fermez ») ; Partages `shares.session` ; « Lien prêt » `ready.deletion.keep`
- Constat : la même puce de Confidentialité dit d'abord « cette liste ne vit que dans le stockage de l'onglet », puis « s'efface quand vous fermez le navigateur ». PG-1 a montré qu'un nouvel onglet la voit vide : elle dépend de l'onglet. (Comportement : PG-1 ; ici, la correction des quatre textes.)
- Proposition (texte exact) : FR « Sans compte, cette liste ne vit que dans cet onglet : elle s'efface quand vous le fermez, et un autre onglet ne la voit pas. » ; `shares.session` « Cette liste s'efface quand vous fermez cet onglet. » ; EN « Without an account, this list only lives in this tab: it is erased when you close it, and another tab does not see it. »
- Question au propriétaire : garde-t-on la liste propre à l'onglet et corrige-t-on les textes (oui), ou change-t-on le comportement pour qu'elle vaille pour tout le navigateur (non) ?

### TEXTES-22 · « Réessayez demain » : la limite revient à minuit à Paris, pas « demain »
- Type : texte
- Gravité : faible
- Où : `compose.block.quota` (« Limite du jour atteinte depuis cette connexion : retirez des éléments, ou réessayez demain. ») ; `salon.new.err.limite` (« … aujourd'hui. Réessayez plus tard. »)
- Constat : le reste du site dit « remis à zéro à minuit, heure de Paris » et le cadran donne l'heure locale (« De nouveau à 23 h 00 » pour un appareil à l'heure de Londres). « Demain » est faux pour qui est hors du fuseau de Paris, et imprécis pour tous.
- Proposition (texte exact) : `compose.block.quota` FR « Limite du jour atteinte depuis cette connexion : retirez des éléments, ou réessayez après {heure} (minuit à Paris). Les appareils d'une même box ou d'un même réseau comptent ensemble. » (même `heureMinuitParis` que le cadran) ; EN « … or try again after {heure} (midnight in Paris). »
- Question au propriétaire : affiche-t-on l'heure exacte du retour dans ce message (oui/non) ?

### TEXTES-23 · Confidentialité : « Ce que nous ne gardons pas » cite deux fois « aucune mesure d'audience » et met les compteurs anti-abus dans une phrase de 70 mots
- Type : texte (forme)
- Gravité : faible
- Où : /privacy, « Ce que nous ne gardons pas », puces 1 à 3 (content.ts:431-433)
- Constat : « aucune mesure d'audience » apparaît en puce 2 et en puce 3, et déjà dans le chapeau. La puce 1 enchaîne quatre « : ».
- Proposition (texte exact) : puce 1 « Votre adresse IP n'est pas enregistrée. Le serveur la voit le temps de traiter chaque demande, comme tout site web, mais ne l'écrit nulle part. Pour les limites anti-abus (dont le volume gratuit du jour), il n'en garde qu'une empreinte, en mémoire seulement, sous une clé tirée au hasard et effacée chaque jour : ensuite, plus rien ne relie cette empreinte à votre adresse. » ; puce 3 : retirer « aucune mesure d'audience » → « Aucun journal des partages. Le serveur tient seulement, en mémoire, … ».
- Question au propriétaire : valide-t-on cette réécriture (oui/non) ?
