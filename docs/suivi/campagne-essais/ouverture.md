# Constats — zone « ouverture » (destinataire d'un partage)

Serveurs d'essai : `http://localhost:20110` (principal, journal `serveur-20110.log`) et `http://localhost:20112` (neuf, pour le redémarrage, après la limite du jour atteinte sur 20110).
Scripts : `scripts-ouverture/` ; captures : `captures/ouverture/`.

## Couvert
- Ouverture sans mot de passe (« Ouvrir », jamais au chargement : seul `meta` part au chargement) et avec mot de passe (champ vide, Entrée, œil).
- Mots de passe faux : 1 à 5 essais, compteur partagé entre deux destinataires, course de 7 personnes simultanées (5 essais évalués, destruction), messages de chaque écran.
- Plusieurs destinataires en même temps (3 personnes, 2 ouvertures), ouvertures épuisées, nouvelle personne après épuisement.
- Dernière ouverture, « Supprimer ce partage » par le dernier, fermeture des autres lecteurs (≈ 3 s, signal `watch`), deuxième onglet du même navigateur (BroadcastChannel), « Rouvrir » après rechargement (état `draining` compris), retour arrière / avant, rechargement pendant la lecture d'une vidéo, onglet fermé puis lien rouvert.
- Partage expiré (partage de 1 h attendu jusqu'à l'échéance) : depuis le navigateur qui l'avait ouvert et depuis un nouveau ; échéance locale simulée (horloge avancée) sur l'écran verrouillé et sur le contenu.
- Supprimé par l'expéditeur pendant la lecture et pendant un téléchargement de 150 Mo (grâce : le fichier finit).
- Liens abîmés : sans `#`, `#` vide, tronqués, 1 caractère changé, ponctuation et texte en fin, `?utm`, `%23`, majuscules, `/S`, `/#clé`, `/en/s`, marque `l` ajoutée/retirée, lien de gestion collé.
- Aperçus : JPEG, PNG, faux JPEG, SVG (jamais affiché), WebM, MOV (HEVC), OGG, PDF (cadre isolé, `sandbox="allow-scripts"`), texte avec HTML/RTL/émojis, fichiers inconnus, .exe, .html, nom avec U+202E, nom arabe très long, nom caché `.x`.
- Téléchargements : un élément, avertissement « à risque », « Tout télécharger » (17 et 199 fichiers), .zip (doublons, `CON`, test d'intégrité Python), 150 Mo, coupure réseau 10 s pendant le téléchargement (reprise, SHA-256 identique), budget de relecture (4ᵉ lecture refusée, contournée par « Rouvrir »), redémarrage du serveur pendant un téléchargement.
- Nom du partage (HTML et émoji affichés en texte brut, bien), liste « Reçus » avec compte (passkey virtuelle), « Vérifier le contenu » du créateur (avec et sans mot de passe, aucune ouverture comptée), « Oublier ce partage sur cet appareil », navigateur intégré (Instagram).
- Téléphone 390 px (Chromium tactile, thème sombre ; WebKit profil iPhone 13), ordinateur 1440 px, anglais (navigateur en-US), clavier seul (ordre du focus).
- Confidentialité : 54 requêtes d'une ouverture complète fouillées (URL, en-têtes, corps) : ni clé du lien, ni mot de passe, ni nom, titre ou contenu ; journal du serveur vide (2 lignes de démarrage) ; stockage : `sessionStorage["shh.og"]` (clé du lien + octroi, prévu par §41.4), IndexedDB `shhdrop-returns` chiffrée, jamais le mot de passe ; titre de l'onglet sans nom.

## Non couvert
- Plafond de sortie du partage (`egress_limit`) : `SHH_SHARE_EGRESS_MAX` refuse toute valeur < 32 Gio (« au moins 34359738368 »), il faudrait servir 32 Gio par le navigateur (machine partagée) ; seulement lu dans le code (`Invalid.svelte` état `egress`, `downloads.svelte.ts:91` : arrêt définitif, partiel supprimé). Suggestion : permettre une valeur basse en mode essai pour pouvoir le tester.
- Limite des 20 retours (`reopen_limit`) : couverte par `ui-e2e/reopen.spec.ts`, non refaite (attente d'une minute entre lots).
- Fichiers > 150 Mo (jusqu'à 2 Gio) et « Enregistrer sous » / sélecteur de dossier de Chrome (non pilotable en headless) ; seul le chemin « blob » a été testé.
- Signalement avec plusieurs voix jusqu'à la suppression (zone voisine).
- Firefox (non installé).

---

### OUV-1 · Le 5ᵉ essai faux fait par un autre destinataire : celui qui tape ensuite le BON mot de passe lit « Mot de passe incorrect. Le partage a été supprimé. »
- Type : bug (message faux)
- Gravité : élevée
- Où : `web/src/flows/receive.svelte.ts` (unlock, branche `NotFoundError` : `end(s.attemptsLeft === 1 ? "destroyed_by_password" : …)`) ; `server/internal/api/api.go` `fail()` (5ᵉ essai → 404 `not_found` uniforme)
- Constat : partage protégé, 3 ouvertures. Deux destinataires A et B (contextes séparés) sur le même lien. A : 2 faux (« 3 essais restants »), B : 1 faux (« 2 essais restants »), A : 1 faux (« dernier essai : au prochain échec, le partage sera supprimé »), B : 1 faux (5ᵉ, destruction). A tape alors **le bon mot de passe** : écran « Mot de passe incorrect. Le partage a été supprimé. Il a été effacé du serveur. » (`scripts-ouverture/t2.js`, capture `07-A-apres-destruction.png`). Le client déduit « détruit par MON mot de passe » de son compteur local périmé (`attemptsLeft === 1`), pas de la réponse du serveur.
- Pourquoi c'est un problème : la personne qui avait le bon mot de passe est accusée de s'être trompée ; elle va redemander un mot de passe « correct » à l'expéditeur, qui ne comprendra pas. Message faux = règle d'exactitude.
- Proposition : (1) recommandé : ne dire « Mot de passe incorrect » que si la réponse le prouve ; quand `attemptsLeft === 1` et réponse 404, dire « Ce partage a été supprimé après 5 essais ratés (les vôtres ou ceux d'une autre personne qui a le lien). » ; (2) rendre au 5ᵉ essai faux un code distinct (`410 {"error":"destroyed_by_password"}`) au seul auteur de l'essai, et garder 404 uniforme pour tout le reste.
- Question au propriétaire : remplace-t-on le texte par une phrase neutre « supprimé après 5 essais ratés » (A) ou ajoute-t-on un code serveur dédié au 5ᵉ essai (B) ?

### OUV-2 · L'auteur du 5ᵉ essai faux voit « Ce lien n'existe pas » au lieu de « le partage a été supprimé »
- Type : bug (message faux)
- Gravité : moyenne
- Où : même branche de `receive.svelte.ts` ; le compteur affiché par B ne tient pas compte des essais des autres
- Constat : même scénario que OUV-1 : B, qui croyait avoir « 2 essais restants », fait le 5ᵉ essai faux qui détruit le partage ; il voit « Ce lien n'existe pas ou n'est plus disponible. Vous l'avez déjà ouvert ? … » (texte du lien invalide), alors que c'est son essai qui vient de le détruire. Le compteur de chaque onglet n'est rafraîchi qu'à son propre essai (A affichait encore « 3 essais restants » quand il n'en restait que 2).
  Course confirmée (`t25.js`) : 7 personnes appuient en même temps (6 faux, 1 juste) : le serveur n'évalue que 5 essais et détruit le partage (conforme §7.5) ; 2 personnes (dont celle qui avait le BON mot de passe) lisent « Ce lien n'existe pas », les 4 autres restent sur « 2/3/4 essais restants » ou « dernier essai » devant un partage qui n'existe plus (aucun signal « gone » avant le déverrouillage).
- Pourquoi c'est un problème : la personne ne sait pas qu'elle a détruit le partage ni qu'il faut redemander un envoi ; le texte « Vous l'avez déjà ouvert ? » est hors sujet.
- Proposition : (1) dire au moins « Ce partage n'est plus disponible (il a peut-être été supprimé après 5 essais ratés) » quand un essai de mot de passe reçoit 404 ; (2) avec le code dédié de OUV-1 (B), écran « supprimé par mot de passe » exact.
- Question au propriétaire : un essai de mot de passe qui reçoit « introuvable » doit-il évoquer les 5 essais ratés (oui/non) ?

### OUV-3 · Toutes les ouvertures prises entre l'affichage et le clic : « Ce lien n'existe pas », alors que l'écran venait d'afficher « utilise 1 des 2 ouvertures restantes »
- Type : illogique / texte
- Gravité : moyenne
- Où : `web/src/flows/receive.svelte.ts` (unlock → `NotFoundError` → `end("invalid")`) ; `web/src/routes/Invalid.svelte`
- Constat : partage sans mot de passe, 2 ouvertures ; trois personnes (A, B, C) chargent la page (« « Ouvrir » utilise 1 des 2 ouvertures restantes »), puis appuient en même temps sur « Ouvrir ». Le serveur est juste (2 ouvertures émises, état `draining`, `t3.js`), mais A lit « Ce lien n'existe pas ou n'est plus disponible. Vous l'avez déjà ouvert ? … » (`10-simul-A.png`). Même texte pour D qui arrive ensuite (`11-epuise-D.png`).
- Pourquoi c'est un problème : la personne vient de voir le partage exister ; « n'existe pas » la fait douter du lien, et la phrase « Vous l'avez déjà ouvert ? » ne correspond pas à son cas. Quelqu'un qui a le lien (donc K_accès, et qui a déjà eu la réponse de `meta`) n'apprend rien de nouveau si on lui dit « plus d'ouverture disponible ».
- Proposition : (1) quand `unlock` reçoit 404 juste après un `meta` réussi (sans octroi ni mot de passe faux), écran « Toutes les ouvertures de ce partage viennent d'être utilisées. Demandez à l'expéditeur un nouvel envoi. » ; (2) garder le message unique mais ajouter en tête de l'aide « Toutes les ouvertures ont peut-être déjà été utilisées ».
- Question au propriétaire : autorise-t-on un message distinct « ouvertures épuisées » quand `meta` venait de répondre (A), ou garde-t-on le message unique avec une aide enrichie (B) ?

### OUV-4 · Dernière ouverture : la même information dite deux fois sur l'écran de contenu
- Type : texte
- Gravité : faible
- Où : `web/src/routes/Content.svelte`, clés `content.lastOpen.top` et `content.lastOpen` (`web/src/i18n/fr.ts:654-655`)
- Constat : à la dernière ouverture, l'encadré du haut dit « Dernière ouverture : personne d'autre ne pourra l'ouvrir. Vous pouvez y revenir depuis ce navigateur jusqu'à l'échéance. » et le paragraphe du bas répète « Personne d'autre ne pourra ouvrir ce partage. Vous pouvez y revenir depuis ce navigateur jusqu'à son échéance, puis il sera effacé du serveur… » (`12-derniere-ouverture.png`, `14-confirm-suppr.png`).
- Pourquoi c'est un problème : répétition, page plus longue, surtout sur téléphone.
- Proposition : (1) garder l'encadré du haut et réduire le bas à « Vous pouvez aussi le supprimer maintenant. » + bouton ; (2) supprimer l'encadré du haut.
- Question au propriétaire : garde-t-on seulement l'encadré du haut (A) ou seulement le paragraphe du bas (B) ?

### OUV-5 · « Voir » proposé pour un faux fichier image, qui finit sur « dimensions trop grandes ou illisibles »
- Type : illogique / texte
- Gravité : faible
- Où : liste du contenu (`Content.svelte`, `viewKind`) ; visionneuse d'image
- Constat : un fichier texte nommé `faux-image.jpg` (type `image/jpeg`) est rangé dans « Photos » avec un bouton « Voir » ; la visionneuse dit « Cette image ne peut pas être affichée ici : ses dimensions sont trop grandes ou illisibles » (`t6.js`, `21-voir-4.png`). Spec §12 : « un fichier déclaré image qui n'en est pas une n'est pas affiché » — c'est le cas, mais le bouton et le texte trompent (« dimensions trop grandes » est faux ici).
- Pourquoi c'est un problème : promesse d'aperçu non tenue ; explication fausse.
- Proposition : (1) vérifier la signature (octets magiques) quand le premier segment est déjà en mémoire et, sinon, dire « Ce fichier ne ressemble pas à une image : téléchargez-le pour l'ouvrir » ; (2) au minimum, texte neutre « Cette image ne peut pas être affichée ici ».
- Question au propriétaire : remplace-t-on le texte par une phrase neutre sans « dimensions » (oui/non) ?

### OUV-6 · Nom de fichier en écriture de droite à gauche : l'extension s'affiche à l'opposé, détachée du nom
- Type : texte / confidentialité (lisibilité du type de fichier)
- Gravité : faible
- Où : ligne de la liste et en-tête de la visionneuse (`ReceivedRow.svelte`, `ViewerPanel.svelte`)
- Constat : fichier « نص عربي طويل جدا 📄 très long nom de fichier ….txt » : la ligne affiche « fichi.txt …m de fichier très long nom de 📄 نص عربي » ; la visionneuse « fichi.txt … long nom de … نص عربي » (`20-galerie.png`, `21-voir-12.png`). Les autres lignes séparent nom et extension (« foret-brume | .jpg »), pas celle-ci.
- Pourquoi c'est un problème : l'extension, seule information de sécurité visible avant téléchargement, se retrouve au milieu ou au début selon la direction ; un nom fabriqué peut rendre la lecture du vrai type difficile (safeName retire bien les caractères de contrôle, mais pas l'effet du sens d'écriture naturel).
- Proposition : (1) toujours afficher l'extension dans un élément séparé `dir="ltr"` à droite (comme les autres lignes), le nom dans un `bdi` tronqué ; (2) afficher l'icône de format dérivée de l'extension réelle (déjà faite) et le libellé « .txt » à part.
- Question au propriétaire : impose-t-on l'affichage séparé de l'extension pour tous les noms (oui/non) ?

### OUV-7 · Bouclier orange « Non nettoyé » sur 2 fichiers, rien sur les autres jamais nettoyés ; et aucune marque pour les fichiers à risque
- Type : illogique
- Gravité : faible
- Où : `web/src/ui/ReceivedRow.svelte` (`.cslot` / `CleanMark`, état `echec`)
- Constat : l'expéditeur n'a PAS demandé de nettoyage. Chez le destinataire, `trap.svg` et `faux-image.jpg` portent un bouclier orange « Non nettoyé : ce fichier n'a pas pu être nettoyé (format non pris en charge…) » ; `foret-brume.jpg`, `installer.exe`, etc., jamais nettoyés non plus, n'ont aucune marque (`t7.js`, `20-galerie.png`). Le seul repère visuel d'alerte dans la liste vise donc deux fichiers inoffensifs « par hasard », tandis que `installer.exe`/`trap.html` (à risque, avertis seulement au clic « Télécharger », `22-dl-installer.png`) n'ont rien.
- Pourquoi c'est un problème : le destinataire lit le bouclier orange comme « danger » ; il croit les autres fichiers nettoyés ou sûrs.
- Proposition : (1) n'afficher « Non nettoyé » qu'aux fichiers dont le nettoyage a été demandé, et marquer les fichiers `isRiskyFile` dans la liste (icône triangle + « peut exécuter du code ») ; (2) un résumé unique en tête : « 2 fichiers nettoyés sur 17 ».
- Question au propriétaire : ajoute-t-on une marque « à risque » dans la liste pour les fichiers exécutables (oui/non) ?

### OUV-8 · Chromium (cet environnement) enregistre « download » au lieu du nom pour tout nom non ASCII (é, arabe…)
- Type : bug (à confirmer sur un Chrome de bureau)
- Gravité : moyenne si confirmé
- Où : `web/src/viewers/save.ts:131` `clickDownload` (lien `blob:` + attribut `download`), chemin sans « Enregistrer sous » (téléphones, Firefox, Safari… et Chrome quand le sélecteur est absent)
- Constat : « Tout télécharger » et « Télécharger » sans sélecteur : `donnéesfdp.exe` → `download`, `cache-caché` → `download`, nom arabe → `download` ; les noms ASCII sont gardés (`t6b.js`). Reproduit hors du site avec une page vide : `a.download = "café.txt"` → `download` dans Chromium headless et Chromium complet de la machine, `café.txt` correct dans WebKit (`tdl.js`). Le .zip garde bien les noms (entrées UTF-8).
- Pourquoi c'est un problème : si cela se produit chez des utilisateurs, un fichier « Relevé de compte.pdf » arrive nommé « download » sans extension : impossible à ouvrir d'un double clic. Peut être propre à l'environnement (locale absente) : à vérifier.
- Proposition : (1) vérifier sur Chrome Windows/macOS/Android réels ; si confirmé, passer par un `File` nommé (`new File([blob], name)`) ou garder le sélecteur ; (2) ajouter un test e2e sur un nom accentué.
- Question au propriétaire : faut-il ajouter un test de téléchargement d'un nom accentué sur Chrome réel avant mise en ligne (oui/non) ?

### OUV-9 · Lien collé avec un point, une parenthèse ou un mot en fin : « Lien incomplet … Il manque une partie du lien »
- Type : limite à assouplir / texte
- Gravité : moyenne
- Où : lecture du lien (`web/src/app/link.ts` `readShare`) ; écran `Invalid.svelte` (« incomplete »)
- Constat : le lien exact suivi de `.` , `)` , `x` ou `%20merci` (cas courant : lien en fin de phrase dans une messagerie, « voici le lien : https://…#l…. ») donne « Lien incomplet. Rouvrez-le depuis le message d'origine. Il manque une partie du lien : il a peut-être été coupé… » (`t8.js`, `30-lien-07.png` à `30-lien-10.png`). Il ne manque rien : il y a un caractère de trop. Le lien d'origine, rouvert depuis le message, aura le même point.
- Pourquoi c'est un problème : cas fréquent ; le destinataire ne peut pas réparer seul et le message l'oriente mal. Le base64url (A–Z a–z 0–9 - _) ne contient jamais `.` `)` `]` `>` `,` `;` `!` `?` `"` `'` ni espace.
- Proposition : (1) recommandé : retirer en fin de fragment les caractères hors base64url (ponctuation, espace encodé, puis texte après un espace) quand ce qui précède a exactement la bonne longueur ; (2) sinon, texte distinct « Ce lien semble avoir des caractères en trop à la fin (point, parenthèse…) : retirez-les » quand le fragment est plus long que prévu.
- Question au propriétaire : accepte-t-on de retirer automatiquement la ponctuation finale du lien (oui/non) ?

### OUV-10 · Marque « l » (sans mot de passe) non protégée : un lien modifié fait brûler les 5 essais sans champ de mot de passe
- Type : bug / à repenser
- Gravité : moyenne
- Où : `web/src/flows/receive.svelte.ts` (`noPassword = isNoPasswordLink(secret)`, lu sur la forme du lien) ; écran « Ouvrir »
- Constat : (a) lien d'un partage PROTÉGÉ auquel on ajoute `l` devant la clé (`/s#l<clé>`) : écran « Ce partage n'a pas de mot de passe : le lien suffit », bouton « Ouvrir » ; un appui → « Mot de passe incorrect · 4 essais restants », toujours sans champ de saisie (`t8.js`, `30-lien-17.png`). Cinq appuis détruisent le partage. (b) Lien SANS mot de passe dont on retire le `l` : l'écran demande un mot de passe qui n'existe pas ; chaque essai compte (« 4 essais restants », `30-lien-18.png`) et 5 essais le détruisent.
- Pourquoi c'est un problème : un lien recopié à la main ou abîmé par un outil (majuscule automatique, « l » pris pour un « I ») conduit le destinataire à détruire le partage sans comprendre ; « Mot de passe incorrect » sur un écran sans champ est incompréhensible. Ce n'est pas une faille (quiconque a le lien peut déjà faire 5 essais), mais un piège d'usage.
- Proposition : (1) écran « Ouvrir » : sur `bad_password`, afficher le champ « Ce partage demande un mot de passe (le lien a peut-être été modifié) » au lieu de « Mot de passe incorrect » ; (2) que `meta` rende un booléen `protege` (le serveur le connaît-il ? sinon, l'enveloppe le dit) pour choisir l'écran sur une donnée fiable plutôt que sur la forme du lien ; (3) côté écran avec mot de passe pour un lien de 43 caractères commençant par `l` ou `L`… : aucun indice possible sans (2).
- Question au propriétaire : sur « Ouvrir » sans mot de passe refusé, bascule-t-on vers l'écran avec champ (A) ou ajoute-t-on à `meta` l'information « protégé » (B) ?

### OUV-11 · Plafond de relecture d'un gros fichier : message « ne peut plus relire » faux (un « Rouvrir » le relit), et boutons qui restent actifs
- Type : texte / illogique
- Gravité : moyenne
- Où : `Content.svelte` / `ReceivedRow.svelte` (budget `createReadMeter`, erreur `budget`) ; texte « Un gros fichier ne se retélécharge que quelques fois »
- Constat : fichier de 150 Mo, une ouverture : 3 téléchargements réussis, le 4ᵉ → « Cette ouverture ne peut plus relire ce fichier. » (cadenas rouge), mais « Tout télécharger », « Tout télécharger en .zip » et l'estimation « env. 5 s » restent affichés (`t14.js`, `53-budget-4-crop.png`) ; « .zip » → « Archive interrompue : le fichier incomplet a été supprimé. » sans la raison (`t15.js`, `54-zip-apres-budget.png`). Ensuite, recharger la page puis « Rouvrir » (aucune ouverture comptée) → le téléchargement repasse (150 Mo reçus, `t15.js`).
- Pourquoi c'est un problème : le message dit « plus jamais » alors qu'un rechargement suffit ; les boutons promettent ce qui sera refusé ; « quelques fois » ne donne aucun chiffre.
- Proposition : (1) texte « Vous avez déjà téléchargé ce fichier plusieurs fois avec cette ouverture. Rechargez la page et choisissez « Rouvrir » pour le télécharger à nouveau (20 retours au plus). » ; désactiver « Tout télécharger » / .zip quand un élément est à bout, avec la même raison ; (2) si le contournement par « Rouvrir » n'est pas voulu, le fermer côté serveur (budget par ouverture et non par jeton) et dire « 3 fois au plus ».
- Question au propriétaire : le rechargement doit-il redonner du budget de lecture (A, et on le dit) ou non (B, on corrige le serveur) ?

### OUV-12 · Réseau coupé pendant un téléchargement : aucune indication, débit et « encore 4 s » figés
- Type : performance (retour visuel)
- Gravité : faible
- Où : barre de téléchargement (`DownloadBar.svelte`) et ligne de l'élément
- Constat : fichier de 150 Mo, coupure réseau 10 s (`context.setOffline`) à 60 % : la barre reste « 96 Mo / 150 Mo · 18 Mo/s · encore 4 s », la ligne « 64 % · 18 Mo/s · encore 4 s » (`51-dl-hors-ligne.png`). À la remise en ligne la reprise est automatique et le fichier est intact (SHA-256 identique, `t13.js`) — bon point.
- Pourquoi c'est un problème : la personne croit le téléchargement en cours et peut fermer la page ou relancer ; aucune trace de « connexion perdue ».
- Proposition : (1) après ~3 s sans octet ou sur l'événement `offline`, afficher « Connexion perdue · reprise automatique dès le retour du réseau » et masquer débit/temps restant ; (2) au minimum, ne plus afficher de débit au-delà de 3 s sans données.
- Question au propriétaire : ajoute-t-on l'état « Connexion perdue, reprise automatique » sur la ligne et la barre (oui/non) ?

### OUV-13 · Le site anglais n'a pas d'adresse de partage : `/en/s#…` et `/en/send` donnent « Cette page n'existe pas » (en français)
- Type : bug / texte
- Gravité : faible
- Où : routes (`/en/s`, `/en/send`)
- Constat : `http://localhost:20110/en/s#<clé valide>` → « Cette page n'existe pas. … Rien n'a été demandé au serveur » en français ; idem `/en/send` (`t8.js` `30-lien-16.png`, `t9.js`). Le lien produit par le site est toujours `/s#…`, donc pas de casse en usage normal, mais une personne qui corrige l'adresse à la main ou un outil qui préfixe la langue perd le partage, et la page 404 anglaise est en français.
- Pourquoi c'est un problème : erreur silencieuse sur un lien valide ; incohérence de langue.
- Proposition : (1) servir `/en/s` comme `/s` (mêmes clés, interface en anglais) ; (2) au minimum, rediriger `/en/s` → `/s` en gardant le fragment (le fragment survit à une redirection côté client).
- Question au propriétaire : `/en/s` doit-il ouvrir le partage en anglais (oui/non) ?

### OUV-14 · WebKit (iPhone) : la visionneuse PDF déclenche des refus CSP de feuille de style dans la console
- Type : bug (à analyser)
- Gravité : faible
- Où : `/pdf-frame.html` (CSP `pdfFrameCSP`, `server/internal/api/static_paths.go:34`), cadre `sandbox="allow-scripts"`
- Constat : WebKit avec profil « iPhone 13 », « Voir » sur un PDF : 2 fois « Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive » (`t12.js`) ; aucun refus sur WebKit en 390 px sans profil mobile ni sur Chromium. Le rendu reste correct (`43-wk-iphone-pdf.png`).
- Pourquoi c'est un problème : un style attendu n'est pas appliqué sur iPhone (probablement un style injecté par pdf.js : couche de texte, sélection, impression) ; bruit qui masque de vraies erreurs.
- Proposition : (1) identifier la feuille refusée (Web Inspector sur un iPhone réel) et la déplacer dans `pdf-frame.css` ; (2) si c'est pdf.js qui l'injecte, désactiver l'option correspondante.
- Question au propriétaire : faut-il traiter ce point avant mise en ligne (oui/non) ?

### OUV-15 · « Vérifier le contenu » (créateur) : « Signaler ce partage » proposé, puis « Connexion impossible » (faux)
- Type : bug (message faux)
- Gravité : moyenne
- Où : `web/src/flows/endoflife.ts:57` (toute erreur autre que `NotFoundError` → `"network"`) ; `Content.svelte` (bouton et lien du pied « Signaler ce partage » montrés aussi en ouverture du créateur, ouverture n° 0 sans octroi)
- Constat : l'expéditeur ouvre son partage depuis « Partages » → « Vérifier le contenu » (aucune ouverture comptée : `opens_used` reste 0, bien). L'écran de contenu propose « Signaler ce partage » ; Autre → Continuer → Signaler → « Connexion impossible : le partage n'a pas été supprimé. » (`t19.js`, `75-createur-apres-signaler.png`). Le réseau va bien : le serveur refuse le signalement sans octroi (spec §7.6 : `grant` obligatoire). Toute erreur 4xx inattendue est ainsi présentée comme une panne réseau.
- Pourquoi c'est un problème : message faux ; le créateur réessaie en vain. Plus largement, `destroyFromContent` masque toutes les causes (400, 409 `still_open`, 409 `grant_invalid`) sous « Connexion impossible ».
- Proposition : (1) en ouverture du créateur, ne pas afficher « Signaler » (ni dans la page ni dans le pied) et afficher à la place « Supprimer ce partage » (le créateur a `S_gestion`, la suppression immédiate lui est permise) ; (2) dans `endoflife.ts`, distinguer `HttpError` 4xx de l'échec réseau (« Action refusée par le serveur »).
- Question au propriétaire : en « Vérifier le contenu », remplace-t-on « Signaler » par « Supprimer ce partage » (oui/non) ?

### OUV-16 · « Vérifier le contenu » : écrans et textes du destinataire montrés à l'expéditeur
- Type : texte / illogique
- Gravité : faible
- Où : `web/src/routes/Open.svelte` (titre `open.title`, `open.intro`), `Content.svelte` (`content.opensLeft.*`, texte des retours, « Oublier ce partage sur cet appareil »)
- Constat : l'expéditeur voit « Un partage chiffré vous attend · Quelqu'un vous a envoyé un partage chiffré. Shhgone ne vérifie pas l'identité de l'expéditeur. » puis, une fois ouvert, « Ce lien peut encore être ouvert 1 fois. Vous pouvez revenir sur ce partage depuis ce navigateur … sans compter d'ouverture », « Le retour n'est plus possible après … 20 retours », « Oublier ce partage sur cet appareil » (`t18.js`, `71-verifier-ecran.png`, `72-verifier-contenu.png`). Seule la ligne « Vous avez envoyé ce partage : l'ouvrir pour vérifier son contenu ne compte pas d'ouverture » est propre au créateur. Pour un partage protégé, il doit retaper le mot de passe que « Lien prêt » disait « ne plus jamais afficher » ; un mot de passe faux compte un essai (« 4 essais restants », `t19.js`) : le créateur peut détruire son propre partage en essayant de s'en souvenir.
- Pourquoi c'est un problème : textes faux pour cette personne ; risque de destruction par l'expéditeur lui-même.
- Proposition : (1) titre « Vérifier votre partage », intro « Vous l'avez envoyé depuis ce navigateur. Rien n'est compté. », retirer textes de retour et « Oublier » ; pour un partage protégé : « Le mot de passe vous a été montré une seule fois ; 5 essais ratés suppriment le partage pour tout le monde » ; (2) garder les écrans mais ajouter une bannière « Mode expéditeur ».
- Question au propriétaire : adapte-t-on les textes de l'ouverture du créateur (A) ou se contente-t-on d'une bannière (B) ?

### OUV-17 · Partage supprimé pendant un téléchargement : la phrase reste au présent une fois le fichier fini
- Type : texte
- Gravité : faible
- Où : écran « partage disparu » (`web/src/ui/GoneScreen.svelte`)
- Constat : 150 Mo en cours, l'expéditeur supprime : en moins de 5 s l'écran passe à « Ce partage a été supprimé. Le fichier en cours (gros.bin) est autorisé à se terminer ; vous ne pouvez plus rien ouvrir d'autre. » — le fichier arrive entier (bon point, `t16.js`). Une fois fini, la ligne dit « gros.bin · Terminé » mais la phrase reste « est autorisé à se terminer » (`56-detruit-apres-dl.png`).
- Pourquoi c'est un problème : petite incohérence ; la personne ne sait pas si elle peut fermer la page.
- Proposition : (1) une fois tout fini : « Le fichier en cours a bien été enregistré. Vous pouvez fermer cette page. » ; (2) garder la phrase et ajouter cette dernière ligne.
- Question au propriétaire : ajoute-t-on « Vous pouvez fermer cette page » à la fin du téléchargement (oui/non) ?

### OUV-18 · Partage protégé : le texte dit « « Ouvrir » utilise 1 des N ouvertures » alors que le bouton s'appelle « Déverrouiller » (FR et EN)
- Type : texte
- Gravité : faible
- Où : `web/src/i18n/fr.ts:613` `open.oneOpen.other` (et `en.ts:610` « “Open” uses 1 of the {n} opens left » sous le bouton « Unlock ») ; `Open.svelte` (`#open-cost`)
- Constat : écran avec mot de passe : bouton « Déverrouiller », juste dessous « « Ouvrir » utilise 1 des 4 ouvertures restantes… » (`93-mobile-sombre-faux.png`, `03-mdp-ecran.png`, `91-ouvrir-en.png`).
- Pourquoi c'est un problème : la phrase nomme un bouton qui n'existe pas sur cet écran.
- Proposition : (1) deux clés : « « Déverrouiller » utilise 1 des {n} ouvertures restantes » pour un partage protégé, « « Ouvrir » … » sans mot de passe ; (2) phrase neutre « Cette ouverture compte pour 1 des {n} restantes ».
- Question au propriétaire : phrase propre à chaque bouton (A) ou phrase neutre (B) ?

### OUV-19 · « Tout télécharger » sur 199 petits fichiers : environ 1 fichier par seconde, « environ 4 min » pour 398 Ko
- Type : performance / à repenser
- Gravité : moyenne
- Où : `Content.svelte` (`batch` → `blobDownloads` en série, sans sélecteur de dossier : Firefox, Safari, téléphones) ; estimation du bandeau
- Constat : 199 fichiers de 2 Ko : la page annonce « 199 éléments · 398 Ko · environ 4 min à télécharger (estimation) » ; « Tout télécharger » (sans `showDirectoryPicker`) livre 38 fichiers en 40 s (`t23.js`, `97-200-tout.png`), soit plus de 3 minutes pour 400 Ko, et 199 fichiers épars dans « Téléchargements ». L'archive .zip, elle, arrive en quelques secondes, valide (`python3 -m zipfile -t` OK ; doublons « même-nom (2).txt », nom réservé « CON_.txt » bien traités). L'ouverture de ce partage prend ~7,6 s.
- Pourquoi c'est un problème : le bouton principal (vert) est le plus lent et le plus encombrant dès qu'il y a beaucoup d'éléments ; le .zip, bien meilleur, est le bouton secondaire.
- Proposition : (1) au-delà de ~10 éléments sans sélecteur de dossier, faire du .zip le bouton principal et dire sous « Tout télécharger » « un fichier par seconde environ » ; (2) estimation séparée « réseau » et « enregistrement un par un ».
- Question au propriétaire : le .zip devient-il le bouton principal au-delà de 10 éléments (oui/non) ?

### OUV-20 · « Reçus » : un partage supprimé reste « En cours » jusqu'à ce qu'on essaie de le rouvrir
- Type : illogique
- Gravité : faible
- Où : `Partages`, onglet « Reçus » (`web/src/storage/partages.svelte.ts`, `recu.fini` seulement au retour)
- Constat : compte connecté, deux partages reçus et ouverts. L'expéditeur supprime le premier. Après rechargement, « Reçus » l'affiche toujours « En cours · Se termine le 5 déc. à 21 h 45 · État au 5 déc. à 9 h 38 : encore 2 nouvelles ouvertures possibles » ; ce n'est qu'après « Rouvrir » → « Impossible de revenir sur ce partage » qu'il passe en « Terminés » (`t20.js`, `80-recus.png`, `81-recus-apres-suppr.png`, `82-recus-rouvrir-supprime.png`). Choix assumé (« aucune requête de plus »), mais l'étiquette « En cours » affirme un état que la page ne connaît pas.
- Pourquoi c'est un problème : la personne croit pouvoir y revenir ; « En cours » est une affirmation, « État au … » une nuance peu visible.
- Proposition : (1) remplacer l'étiquette « En cours » par « Ouvert le … » (fait connu) et garder la date d'échéance ; (2) vérifier l'état par `meta` avec l'octroi au moment d'afficher la liste (une requête par carte visible, sans consommer).
- Question au propriétaire : remplace-t-on l'étiquette « En cours » des reçus par la date d'ouverture (A) ou vérifie-t-on l'état au serveur (B) ?

### OUV-21 · « Oublier ce partage sur cet appareil » : action immédiate, sans avertir qu'y revenir coûtera une ouverture ; la page continue d'affirmer le contraire
- Type : texte / illogique
- Gravité : faible
- Où : `Content.svelte` (`forgetHere`, lien « Oublier ce partage sur cet appareil »)
- Constat : partage à 2 ouvertures, ouvert par A. Un appui sur « Oublier… » agit sans confirmation ; la page affiche « Oublié sur cet appareil. Ce qui est affiché disparaît quand vous quittez la page. » mais garde juste au-dessus « Vous pouvez revenir sur ce partage depuis ce navigateur jusqu'à son échéance sans compter d'ouverture. » (`t24.js`, `98-oublier.png`). Rechargement → « Lien incomplet » ; rouvrir le lien → « Dernière ouverture possible » : la seconde ouverture sera prise.
- Pourquoi c'est un problème : texte contradictoire ; un appui distrait coûte une ouverture (la dernière, souvent) aux autres destinataires prévus.
- Proposition : (1) confirmation en ligne « Revenir ensuite comptera une nouvelle ouverture (il en reste N). Oublier ? » et, après l'oubli, retirer la phrase « Vous pouvez revenir… » ; (2) au minimum, retirer la phrase contradictoire.
- Question au propriétaire : ajoute-t-on une confirmation à « Oublier ce partage sur cet appareil » (oui/non) ?

### OUV-22 · Partage expiré rouvert depuis le navigateur qui l'avait ouvert : « Vous l'avez déjà ouvert ? On ne peut y revenir que depuis le même navigateur… jusqu'à son échéance »
- Type : texte
- Gravité : faible
- Où : `web/src/storage/returns.ts:98` (retour échu effacé avant la lecture de `meta`) → `receive.svelte.ts` `end("invalid")` → `Invalid.svelte` (`invalid.hint`)
- Constat : partage de 1 h ouvert à 9 h 59 dans un profil Chromium persistant ; rouvert à 10 h 00 passées (après l'échéance, `t-exp-setup.js` puis `t28.js`) depuis le MÊME navigateur : « Ce lien n'existe pas ou n'est plus disponible. Vous l'avez déjà ouvert ? On ne peut y revenir que depuis le même navigateur (…), jusqu'à son échéance. Depuis un autre appareil, il faut une ouverture restante. » (`110-expire-retour.png`). Le navigateur savait que ce partage avait été ouvert ici et quand il expirait (entrée de retour avec `expiresAt`), mais l'efface avant de répondre ; l'écran dédié « Impossible de revenir sur ce partage … supprimé ou a expiré » (qui existe, vu dans `82-recus-rouvrir-supprime.png`) n'est pas utilisé.
- Pourquoi c'est un problème : la personne est bien « dans le même navigateur » ; l'aide la pousse à chercher un autre navigateur au lieu de comprendre que le délai est passé.
- Proposition : (1) garder l'étiquette d'un retour échu encore quelques jours (sans l'octroi) pour afficher « Ce partage a expiré le … à … » ; (2) au minimum, mettre « …jusqu'à son échéance, qui est peut-être passée » dans l'aide.
- Question au propriétaire : affiche-t-on « Ce partage a expiré » quand ce navigateur l'avait ouvert (oui/non) ?

### OUV-23 · Spécification contradictoire sur le redémarrage du serveur pendant un téléchargement
- Type : texte (spécification)
- Gravité : faible
- Où : `docs/conception/specs/2026-11-03-shhdrop-design.md` §7.7 (« un redémarrage invalide les envois et téléchargements en cours (le navigateur l'indique) ») et §13 (« Serveur redémarré pendant un transfert : « Le transfert a été interrompu, réessayez » »)
- Constat : serveur d'essai (port 20112) arrêté puis relancé pendant le téléchargement d'un fichier de 150 Mo à 53 % : le téléchargement reprend seul et se termine (150 Mo reçus, `t26.js`, `100-redemarrage-pendant-dl.png`) ; aucune ouverture de plus n'est comptée ; recharger puis « Rouvrir » marche aussi. Le comportement réel est meilleur que la spécification, qui n'a pas été mise à jour (D42-31 ne parle que des octrois).
- Pourquoi c'est un problème : les apps natives (moteur commun) et les testeurs se fient à §7.7/§13 et coderaient un message d'interruption inutile.
- Proposition : (1) réécrire §7.7 et la ligne de §13 : « un redémarrage n'interrompt pas un téléchargement : reprise automatique (jeton …) » en précisant pourquoi le jeton survit ; (2) si le jeton n'est pas censé survivre, c'est un écart de sécurité à vérifier côté serveur.
- Question au propriétaire : confirme-t-on que les jetons de téléchargement survivent au redémarrage (oui → on corrige la spec / non → on corrige le serveur) ?
