# Campagne d'essais exploratoires du 5–6 décembre 2026 : décisions du propriétaire

14 zones essayées sur de vrais serveurs locaux, environ 310 constats (détail par zone dans `campagne-essais/`).
Méthode validée par le propriétaire : les bugs, textes faux et défauts d'affichage sont corrigés selon la proposition
(« recommandée » ou « A ») de chaque constat ; seuls les vrais choix lui ont été posés. Réponses ci-dessous.

## Décisions (6 décembre)

| # | Sujet | Constats | Décision |
|---|---|---|---|
| 1 | Signalements | ADMIN-1, ADMIN-2 | E-mail dès qu'un salon est signalé (URGENT pour mineurs et terrorisme). Catégories 1 et 2 : une seule voix supprime le partage. La fenêtre invite à écrire avec le lien pour une suppression immédiate. |
| 2 | Mentions légales de la vente | TEXTES-5 | Laisser comme aujourd'hui : le propriétaire s'en occupe avec son avocat, hors du code. Aucun test bloquant. |
| 3 | Limite du jour (1/10 du mois) | OFFRES-5 | L'annoncer sur la page Offres, dans les conditions de vente et dans « Mes capacités » ; message « Limite du jour atteinte : de nouveau à minuit (heure de Paris) ». |
| 4 | Recharger un salon | CONV-1, SALON-ACCES-3, ROBUSTESSE-17 | Lien du salon gardé dans la mémoire de l'onglet (sessionStorage), jamais dans l'adresse ; effacé à la sortie. |
| 5 | Historique au retour | CONV-2, SALON-ACCES-10, SM-7 | Relire l'historique : état de chiffrement du salon gardé sur l'appareil, chiffré, effacé à la fin du salon. |
| 6 | Places fantômes | SALON-ACCES-17 | La place n'est prise qu'au clic « Entrer ». |
| 7 | Mots de passe faux (salon) | SALON-ACCES-2 | Blocage progressif par salon : 1 min, 5 min, 30 min, puis 24 h au-delà de 10 essais. |
| 8 | Fenêtre gratuite d'appel | APPELS-1 | Les 2 minutes partent au premier décroché. |
| 9 | « Précédent » sur téléphone | MOBILE-2, 3, 4, APPELS-19 | Comme une application : ferme d'abord menu, feuille ou visionneuse ; dans un salon ou un appel, demande « Quitter le salon ? » ; confirmation avant de recharger ou fermer pendant un appel. |
| 10 | Suppression du compte | PG-10 | Case « Supprimer aussi mes N partages en cours », cochée par défaut. |
| 11 | Reverrouillage | TRANS-6 | Reverrouillage après **1 h** sans activité même onglet visible (sauf appel ou envoi en cours) + bouton « Verrouiller ». |
| 12 | Coffre plus ancien | COMPTE-1, COMPTE-2 | Bloquer et expliquer (rien n'est effacé) ; sortie par « Se déconnecter ». |
| 13 | Changement de pseudo du compte | COMPTE-5 | Corrections libres pendant 24 h après l'inscription, puis **3 changements sur 12 mois glissants**. |
| 14 | Pass payant | OFFRES-11 | Le pass est rattaché d'office au compte qui a passé la commande (un compte est exigé avant de payer) et ne peut jamais passer à un autre compte. Bannir le compte révoque ses pass et affiche leur nombre. |
| 15 | Inscription déjà connecté | COMPTE-6 | Proposer « Se déconnecter pour créer un autre compte ? ». |
| 16 | Langue | TEXTES-6, TRANS-10, ENVOI-8, OUV-13 | Lien « English / Français » visible partout + langue du navigateur suivie à la première visite ; le choix vaut pour toute la visite (simple mot fr/en gardé sur l'appareil). |
| 17 | Thème | TRANS-8 | Garder le seul mot clair/sombre dans le stockage du navigateur (sans compte comme avec), en plus du coffre. |
| 18 | Liste Partages sans compte | PG-1, TEXTES-21 | Liste propre à l'onglet, textes corrigés (« cet onglet »). |
| 19 | « Copier le lien et le mot de passe » | ENVOI-3 | Retiré : deux boutons séparés. |
| 20 | Copier le lien dans Partages | PG-7, ENVOI-7 | « Copier le lien » sur les partages en cours ; « Lien prêt » dit « retrouvez-le dans Partages tant que le partage vit ». |
| 21 | Lien secret dans l'adresse | PG-21 | Même règle que les salons : jamais dans l'adresse (« Vérifier le contenu », « Rouvrir »). |
| 22 | 5 mots de passe faux (partage) | OUV-1, OUV-2 | **Changement** : on ne supprime plus le partage après 5 essais faux ; la connexion qui se trompe 5 fois est bloquée pour ce partage. Filet : suppression au-delà de 50 essais faux au total ; l'expéditeur voit la cause dans Partages. |
| 23 | Album « 2 Go » | ENVOI-9 | 2 Go = 2 Go de fichiers quel que soit leur nombre (nouvel empaquetage, avec l'étape 2 du sans bourrage, nouveaux vecteurs). |
| 24 | Pseudo et photo dans un salon | CONV-6 | Modifiables ; ligne « X s'appelle maintenant Y ». |
| 25 | Mentions @pseudo | CONV-5 | Codées : mise en évidence, notification même en silencieux, suggestions à « @ ». |
| 26 | Visionneuse de photos du salon | SM-14 | Visionneuse plein écran (balayage, zoom, Enregistrer) ; « Ouvert » à l'ouverture seulement. |
| 27 | Accents dans le pseudo de salon | CONV-22 | Acceptés ; « Chloé » et « Chloe » sont le même nom dans un salon. |
| 28 | Places d'appel | APPELS-7, 8, 9 | Complet à 6 l'arrivant compris ; ne faire sonner que le nombre de places restantes ; pas de sonnerie pour un membre en attente gratuite. |
| 29 | Seul dans un appel | APPELS-22 | Raccrochage automatique après **1 minute** seul (annoncé avant). |
| 30 | Coût des appels Plus/Pro | APPELS-23 | **Changement de D42-103** : ouvrir les appels d'un salon ne décompte plus de jetons ; plafond de 5 salons avec appels par jour en Plus, 20 en Pro (minuit, heure de Paris). |
| 31 | Nom de l'offre gratuite | TEXTES-16 | « Gratuit » partout (Gratuit, Plus, Pro). |
| 32 | « Sans bourrage » | TEXTES-2 | Textes liés au réglage `CREATION_SANS_BOURRAGE`. |
| 33 | Promesses absolues | TEXTES-14 | Nuancer (« conçu pour résister », « nous ne pouvons pas »). |
| 34 | Compte perdu | TEXTES-10 | « Sans passkey ni clé de récupération, le compte et son offre sont perdus », sans transfert. |
| 35 | Suspension des ventes | ADMIN-7 | Écrite sur disque, survit au redémarrage. |
| 36 | Scripts d'exploitation | ADMIN-16 | Les trois : préparer la machine, déverrouiller (phrase en saisie masquée), bloc `~/.ssh/config` pour le tunnel. |
| 37 | Ligne de commande | ADMIN-12, 13, 14 | `help`, `signales`, `etat` ; lien en saisie masquée validé par Entrée ; README §4 réécrit. |
| 38 | Mois offert | OFFRES-2 | De date à date, comme un mois payé. |

## Risques signalés au propriétaire sur ses choix

- **Décision 5** (historique relu) : un appareil volé déverrouillé peut relire le salon tant qu'il vit ; l'état est chiffré par la clé non extractible de l'appareil et effacé à la fin du salon.
- **Décision 22** : sans le filet de 50 essais, une attaque répartie sur beaucoup de connexions pourrait deviner un mot de passe faible ; le filet a été accepté.
- **Décision 30** : le relais d'appel reste plafonné à environ 150 Mbit/s au total (`SHH_TURN_KBPS_TOTAL`) ; le plafond par jour évite qu'une poignée de comptes l'occupe.
- **Décision 2** : la vente ne doit pas ouvrir sans les mentions obligatoires (identité de l'éditeur, médiateur, TVA, mineurs, rétractation) ; laissé au propriétaire et à son avocat.

## Tout le reste

Chaque autre constat des fichiers de `campagne-essais/` est corrigé selon sa proposition recommandée (ou « A »).
Les constats écartés ou reportés sont listés ici au fur et à mesure, avec la raison.

### Conversation du salon

- **CONV-20, vecteurs communs** : `preparer_texte` (rognage des blancs à l'envoi) est dans le moteur et testé en Rust et en TypeScript, mais ses vecteurs ne sont pas encore dans `engine/vectors/salon-v3.json` (il faut régénérer avec `SHH_GEN_SALON=1`, donc lancer la suite du moteur). À faire avant les apps.
- **CONV-15, partiel** : le fil est un seul arrêt de tabulation (flèches, Début, Fin, touche Menu) ; les liens et les pièces jointes d'un message restent des arrêts de tabulation propres. Les sortir du parcours demanderait un mode « entrer dans le message » ; reporté.
- **CONV-22, affichage** : rien à changer à l'écran ; la règle (accents acceptés, « Chloé » = « Chloe ») est traitée dans la zone « accès ». Les mentions comparent déjà par `cleUnicite`.
- **CONV-23** : frontière compte (premier appui sur « Créer avec mon téléphone ») ; transmis à la zone « compte », non traité ici.
- **CONV-6 et décision 13** : avec un compte, le pseudo du salon est celui du compte et ne se change pas dans le salon (sinon la limite de 3 changements par an serait contournée) ; la photo, elle, se change. Sans compte : pseudo et photo modifiables.
- **MOBILE-8** : la proposition disait « saisie à 40 % » ; c'est la zone de texte qui est limitée à 30 % (160 px au plus), soit environ 40 % pour la saisie entière avec ses boutons.

### Envoi (empaquetage)

- **ENVOI-9 (décision n° 23), reste à trancher** : corrigé par l'empaquetage contigu (spec §41.14), mais « 2 Go » vaut 2 Go de fichiers **à 64 Kio près par fichier** (au plus 12,5 Mio pour 200 fichiers ; message « Le total dépasse 2 Go de peu »). Une limite exacte demanderait un paquet plus grand que le plus grand palier (jusqu'à 200 morceaux de plus), seulement sans bourrage, avec un nouveau plafond du serveur : écartée pour 0,6 % de gain, à décider par le propriétaire. Écart à la décision : l'empaquetage n'est **pas** lié à l'étape 2 du sans bourrage (le lecteur lit toute place depuis D41-19) ; il s'applique dès cette version.
### Zone partages-gestion (PG)

- **PG-18 (intertitres par jour)** : seule la recherche par nom (dès 10 partages) est faite. Des intertitres « Aujourd'hui / Hier » contrediraient le tri par échéance (PG-17) ; à trancher si la liste longue reste pénible.
- **PG-6 (page de suivi `#m…`)** : la cause s'affiche dans Partages dès que la surveillance la rend (`cause` : `wrong_password`, `recipient`, `report`, `owner`). La page de suivi ne la montre pas : son `GET` rend 404 sans corps. Il faudrait que le serveur rende la cause là aussi, puis un texte par cause, comme dans Partages.
- **PG-16 (délai)** : les lots de 40 sont suivis l'un après l'autre (2 surveillances en attente au plus par connexion côté serveur). Au-delà de 40 envois en cours, un changement peut mettre jusqu'à environ 25 s de plus par lot à s'afficher. Accepté (cas rare) ; à revoir si le serveur accepte un jour plus de 40 envois par surveillance.
- **PG-10 (limite)** : à la suppression du compte, un envoi fait depuis un autre appareil dans les 2 à 12 dernières minutes n'est pas encore dans le coffre (écriture différée) : il n'est pas détruit. L'écran ne le dit pas encore.
- **PG-15 (B, signal entre onglets)** : pas fait. Le correctif A (toujours appeler le serveur avec le lien de la carte affichée) suffit à ne plus annoncer une suppression qui n'a pas eu lieu.
- **PG-5 (B, garder le lien de suppression dans l'onglet)** : pas fait. A est appliqué : une ligne dit qu'il faut rouvrir le lien. Dans le navigateur intégré de certaines applications, l'adresse n'est pas nettoyée et cette ligne est alors un peu trop prudente.
- **« Lien prêt » « (dans 12 h) »** : c'est la durée choisie, pas un temps restant ; laissé à la zone envoi.
### Pièces jointes du salon (`salon-medias`)

- **SM-9, proposition 1 reportée** (album = une même sélection) : il faut un identifiant de lot dans le message `piece` (JSON strict du moteur Rust, vecteurs `salon-v3.json`, apps à venir). Changement de protocole laissé au propriétaire ; appliqué : proposition 2 (fenêtre d'une minute depuis la première photo, 4 cases et « +N »).
- **SM-15, vignette de vidéo reportée** (image JPEG jointe chiffrée au message `piece`) : même raison (protocole, moteur, vecteurs). Appliqué : « Lecture… n % » et durée affichée avant la lecture.
- **SM-3, proposition 2 non faite** (seau à part côté serveur pour la création des pièces) : la proposition 1 (attente de `Retry-After` sur place) suffit ; l'envoi garde au plus deux pièces en vol (une par voie, petites et grosses, SM-8), au lieu d'une seule, ce que le serveur admet par connexion.
- **SM-14, vidéos** : la visionneuse (décision n° 26) ne montre que les photos ; les vidéos restent lues dans la bulle.
- **Décision 9 et visionneuse** : « Précédent » qui ferme d'abord la visionneuse relève de la zone téléphone ; la visionneuse est un `<dialog>` marqué `data-visionneuse`, fermé par Échap, la croix ou un glissé vers le bas.

### Restes repérés à l'intégration des zones : corrigés

- **Pass d'un autre compte (n° 14)** : un pass refusé par le serveur (`pass_autre_compte`) était quand même copié dans le coffre privé du compte. Le site présente désormais chaque pass au serveur **avant** de le ranger : un pass refusé n'entre jamais dans le coffre (et en sort s'il y était), le message prévu s'affiche sur la page d'accès offert ; un pass pas encore vérifié (réseau) attend la veille suivante (`account/session.svelte.ts` `rangerPass`, `account/pass.ts` ; essais vitest dans `session.test.ts` et `pass.test.ts`).
- **Pseudo du compte (n° 13)** : la spécification principale (§ base `comptes.db`, règle (b) du pseudonyme, S67, D42-33), la conception du compte par passkey (schéma, table) et l'audit des limites du 5 décembre disaient encore « 123 jours » et « schéma 3 » : alignés sur le code (corrections libres jusqu'à la fin du jour UTC qui suit l'inscription, puis 3 changements sur 12 mois glissants ; schéma 10, `pseudo_jour2` et `pseudo_jour3`).
- **MOBILE-2 (salon)** : « Précédent » dans la conversation (appel compris) demande « Quitter le salon ? » (`routes/salon/Salon.svelte`, couche gardée de `app/precedent.ts`) ; « Annuler » ou un second « Précédent » restent, « Quitter le salon » libère la place. `app/precedent.ts` retire aussi l'entrée d'une couche fermée pendant qu'un retrait est en route ou sous une couche encore ouverte (sinon une entrée de trop restait après « Quitter »). Essais : `precedent.test.ts`, `ui-e2e/salon-precedent.spec.ts` (Chromium téléphone).
- **Lien confié `shh.ol` (n° 21)** : lu et effacé dès le début du point d'entrée de `/s` (avant la langue et la démo), gardé en mémoire de la page pour l'écran d'ouverture ; l'application et les pages d'information l'effacent à leur démarrage. Essais : `open-grant.test.ts`, `ui-e2e/partages-recus.spec.ts`.

## Confirmations du propriétaire (6 décembre, après les premières corrections)

- **Pseudo dans un salon avec un compte** : non modifiable dans le salon (c'est celui du compte, limité à 3 changements sur 12 mois) ; la photo, elle, se change. Sans compte : pseudo et photo modifiables. Validé.
- **ENVOI-9** : « 2 Go » vaut 2 Go de fichiers à 64 Ko près par fichier (au plus 0,6 %), empaquetage indépendant de l'étape 2 du sans bourrage. Validé.
- **QR code de « Lien prêt »** : le texte au-dessus du QR et le QR ne contiennent plus que le lien, jamais le mot de passe ; le lien et le mot de passe se donnent toujours séparément. Fait (`web/src/routes/Ready.svelte`, `ui-e2e/ready.spec.ts`, spec §5.1 et §32, UI §9.5). La lecture de l'ancienne forme `#<clé>.<mot de passe>` reste dans le moteur et le site pour les QR déjà montrés ; plus rien ne la produit.
- **Causes de suppression d'un partage (`fins_partages`)** : les 4 causes (mots de passe faux, destinataire, signalement, expéditeur) sont gardées jusqu'à l'échéance prévue du partage, puis effacées. Vérifié dans le code : empreinte du code de gestion (SHA-256 étiqueté de `V_gestion`), code de la cause et jour de fin, rien d'autre ; lisibles seulement avec le lien de gestion ; effacées par le balayage. Écrit dans la page Confidentialité (FR et EN : quoi, pourquoi, combien de temps) et la spec §7.5. Essai ajouté : `server/internal/share/fins_test.go`. Précision : le jour de fin était arrondi au minuit UTC qui suit l'échéance ; **remplacé par la réponse finale n° 3 ci-dessous** (heure exacte de l'échéance).
- **Ancienneté du compte (ADMIN-3)** : retirée du tableau de bord et du serveur. Colonne `comptes.compte_des` supprimée (`comptes.db` schéma 11, migration `retirerAnciennete`, WAL vidé) ; plus de remise à zéro au signalement, plus de « Rendre l'ancienneté », plus de « Récents », « Confirmés » ni de répartition par ancienneté, plus d'âge du compte créateur (tableau de bord, `/healthz/admin`, `shhdrop admin signales`), plus de `anciennete_depuis` dans l'export. **Gardé** : `cree_jour` (jour d'inscription), qui sert ailleurs : fenêtre de correction libre du pseudo (décision n° 13), « Membre depuis » montré à la personne sur sa page Compte, export de ses données, inscrits du jour et des 7 jours au tableau de bord. La modération garde le bannissement (et l'empreinte du pseudo exact des bannis).
- **APPELS-5** : le propriétaire veut que les boutons et les appels marchent. En production, c'est déjà le cas par défaut (`deploy/commun.sh` : `SHH_APPELS=1` par défaut, relais TURN de notre image tiré et configuré automatiquement, vérifié par `deploy/etat.sh`). Les boutons grisés avec explication ne restent que si le propriétaire coupe lui-même les appels (`SHH_APPELS=0`) ou sur un serveur d'essai sans relais. L'appel direct sans relais n'est pas ouvert à tous (il montrerait l'adresse IP de chacun aux autres ; réservé aux appels directs Plus et Pro choisis explicitement). Le texte du bouton grisé disait « Appels bientôt disponibles » (trompeur) : il dit maintenant « Les appels sont fermés sur ce service pour le moment. » (EN « Calls are closed on this service for now. »).
- **Appels, réponse finale** : « Toujours avec relais, plus simple, pas de choix ; activer les appels audio ET vidéo ; vérifier la qualité de l'audio, de la vidéo et le temps de latence de l'appel ». Fait, détail ci-dessous.
- **Réponse finale n° 1, « Précédent » avant la conversation** : demandé d'abord sur « Salon prêt » et sur la page d'explication, puis **modifié par le propriétaire le même jour : pas sur « Salon prêt »** (aucune question, comportement d'avant gardé). Fait : « Précédent » sur la **page d'explication des invités** demande « Quitter le salon ? » comme dans la conversation ; une seule couche gardée pour l'explication et la conversation (`routes/salon/Salon.svelte`, `dansSalon`), donc aucune entrée d'historique de plus en entrant ni au retour vers l'explication d'un pseudo refusé ; « Quitter le salon » sur l'explication, sans place prise, oublie la clé du lien et montre « Vous avez quitté le salon. » (`quitter`, `salon/salon.svelte.ts`). L'entrée gardée est ajoutée juste après un geste (« Continuer » du mot de passe pour l'invité, « Entrer dans le salon » pour le créateur), ce qui évite que Chrome la saute. Spec UI (« Précédent » comme une application) et salon v3 §7.1. Essai : `ui-e2e/salon-precedent.spec.ts` (nouvel essai de l'invité ; aucun essai sur « Salon prêt »).
- **Réponse finale n° 2, le créateur entre en un seul clic** : sur « Salon prêt », « Entrer dans le salon » mène droit à la conversation, avec le pseudo et la photo du compte, sans la page « Un salon qui s'efface » (`entrerCreateur`, `salon/salon.svelte.ts` ; `routes/salon/Pret.svelte`). Repli sur la page d'explication si le pseudo du compte manque (coffre du profil pas ouvert) ou si l'entrée échoue (erreur dite). Les invités gardent la page d'explication. Spec §39.4 point 6, salon v3 §7.1. Essais adaptés : `ui-e2e/salon.spec.ts` (contrôles des trois lignes de l'explication passés à l'invité), `salon2`, `salon4`, `salon-retour`, `salon-micro`, `salons-rejoints`, `salon-precedent`, `appel.spec.ts` (aucun dans `web/e2e`).
- **Réponse finale n° 3, causes de suppression à l'heure exacte** : `fins_partages.fin` garde maintenant l'échéance prévue du partage à la seconde (`expires_at`, déjà arrondie au quart d'heure à la création), et non plus le minuit UTC qui suit. Lecture refusée dès cette seconde, même avant le balayage (`CauseFin` : `fin > maintenant`) ; ligne effacée au premier balayage qui suit (`Sweep` → `PurgerFins`, toutes les **60 s** en service : granularité réelle d'une minute au plus). Partage encore en envoi (sans échéance) ou déjà échu : aucune ligne. `shares.db` passe au **schéma 9** (`store.migrerFins` : table reconstruite sans la contrainte « `fin % 86400 = 0` », lignes d'avant gardées avec leur minuit ; `deploy/README.md`, retour arrière). Vérifié : `shares.db` **survit** aux redémarrages (salons et envois repris, D42-31 et D42-32), la migration s'applique donc bien aux bases existantes. Page Confidentialité FR/EN : « Elles sont effacées à l'échéance prévue du partage, à l'heure où il devait expirer. » ; spec §7.5. Essais : `share/fins_test.go`, `share/service_test.go`, `store/store_test.go` (`TestMigrationFinsInstantExact`, `TestSchemaVersion`), `routes/pages/content.test.ts`.
- **Réponse finale n° 4, pseudo du compte** : règle gardée (corrections libres jusqu'à la fin du lendemain UTC de l'inscription, aucune heure gardée). Textes vérifiés : aucun ne disait « 24 h » ; FR et EN disaient « le jour de l'inscription et le lendemain », sans dire que les jours sont ceux de l'UTC. Corrigés en « Corrections libres jusqu'à la fin du lendemain de l'inscription (minuit UTC) » / « Free corrections until the end of the day after you sign up (midnight UTC) ». Essai : `ui/PseudoField.test.ts`.
- **Confidentialité du salon, vie maximale d'un message (24 h)** : « un message du salon n'est jamais gardé plus de 24 h, même s'il n'a pas été lu par tous les lecteurs attendus » ; l'échéance après lecture (règle du salon) reste, la plus proche des deux s'applique ; pièces jointes comprises. **Constat en appliquant** : la règle était déjà tenue. Un salon vit au plus 24 h depuis sa création ou son dernier renouvellement (durées 1, 6, 12, 24 h, fin au quart d'heure inférieur, aucune offre au-delà), tout s'efface à sa fin et un renouvellement efface la conversation : un message reçu à *t* disparaît au plus tard à *t* + 24 h, et un absent ne retrouve jamais de message de « plusieurs jours ». Fait : la règle est nommée et gardée (`VieMessageMax`, `DureeSalonMaxHeures` et garde de compilation dans `server/internal/salon/effacement.go` ; création et renouvellement passent par la même vérification des durées) ; tests `TestVieMessageMaxDurees` et `TestMessageJamaisGardePlusDeVieMessageMax` (message de fichier et message non lu par un absent : plus rien sur le disque 24 h après) ; textes FR et EN des pages Sécurité (« Dans un salon ») et Confidentialité (« Ce que nous gardons d'un salon ») ; spec salon v3 §5 et §5.3, spec principale S63. **Non codés, faute d'objet** : balayage à 24 h et ligne « 12 messages ont expiré avant votre retour » (elle ne s'afficherait jamais : le salon finit avant) ; leur conception est écrite dans salon v3 §5 pour le jour où une durée de salon dépasserait 24 h (la garde de compilation l'impose).
- **Décision du propriétaire du 6 décembre : code d'accès retiré, confirmation par passkey sur Salons.** Remplace D42-70, D42-79, D42-88, D42-91 (points 1 et 2) et D42-105 (pas de nouveau numéro). Plus de code à 6 ou 4 chiffres, de Face ID par passkey locale, d'écran de déverrouillage, de bouton « Verrouiller » ni de section « Code d'accès » dans Paramètres ; « Partages » et « Paramètres » ne demandent plus rien. Sur « Salons » seulement, à chaque nouvelle page ou onglet et après 1 h sans activité (`INACTIVITE_MS`) : carte « Confirmez que c'est vous », un geste, cérémonie WebAuthn avec les passkeys du compte (réauthentification existante, chargée avant le geste ; QR du téléphone sur ordinateur ; aucune passkey créée). Liste scellée par K_L, rendue par la sortie PRF (sel propre à la liste) ou, sans PRF, K_L neuve en mémoire et liste refaite depuis le coffre. Ancien code : réglage effacé, salons refaits depuis le coffre à la première confirmation. Fait : conception du compte §5.7, spécification principale (lignes D42 annotées), UI §29.1, salon v3 §18.3, page Confidentialité FR et EN.

### Appels : décision finale et mesures réelles (6 décembre)

- **Appels directs retirés** : plus d'option « Activer les appels directs » (menu ⋮), plus de politique ICE `all` ; tous les appels, gratuits comme Plus ou Pro, passent par le relais TURN (`iceTransportPolicy: "relay"`), et tout candidat qui n'est pas « relay » est jeté à l'envoi comme à la réception. Aucun participant ne voit l'adresse IP d'un autre. Aucun drapeau serveur n'existait pour cette option. Textes FR/EN, page Confidentialité et conception (`2026-11-20-appels-design.md`) corrigés.
- **Audio et vidéo** : boutons « Appel audio » et « Appel vidéo » du salon, « Rejoindre » / « Rejoindre en vidéo », caméra allumée ou éteinte pendant l'appel ; les appels restent ouverts par défaut au déploiement (`SHH_APPELS=1`, inchangé). Mesuré : passage audio → vidéo en 0,24 à 0,36 s (clic → première image chez l'autre), retour à l'audio vu.
- **Réglages changés** (justification dans `web/src/salon/appel.ts`) : (1) **Opus avec redondance (RED)** préféré quand les deux appareils le connaissent : à 3 % de pertes, le son masqué passe de 2,3–2,8 % à 0 %, pour 25 kbit/s de plus par flux ; (2) **vidéo à 800 kbit/s au plus par flux jusqu'à 3 autres participants**, puis 2,4 Mbit/s partagés (480 kbit/s à 6), au lieu de 500 kbit/s fixes : 500 kbit/s bridait une vraie caméra en 640 × 360 (Chromium irait seul à 1,7 Mbit/s) sans dépasser le plafond du relais (2,5 Mbit/s par allocation). Inchangés car corrects : 640 × 360, 24 images/s (30 au plus), annulation d'écho, réduction du bruit et gain automatique, FEC d'Opus (déjà active), DTX laissée éteinte (elle n'économise du débit que pendant les silences, sans rien gagner en qualité ni en délai), VP8, aucune option qui ajoute du délai.
- **Méthode** : relais `shhcheck turn` construit depuis `deploy/shhcheck`, `SHH_TURN_IP` = adresse hors boucle de la machine, secret 0600 hors du dépôt ; vrai serveur (salons, comptes, accès offerts Pro pour les trois) ; trois Chromium sans tête, faux micro et fausse caméra ; script Playwright hors dépôt ; `getStats()` toutes les 5 s pendant 60 s ; 2 puis 3 participants, audio puis vidéo. `tc netem` absent de la machine (installation refusée) : réseau dégradé simulé par un mandataire UDP devant le relais, **100 ms de délai et 3 % de pertes dans chaque sens** (RTT ≈ 200 ms). Avant = site avec 500 kbit/s et sans RED ; après = les deux changements. Tout arrêté et effacé ensuite (processus, données, secrets).

Médianes (paire de candidats **relay/relay sur chaque connexion, dans tous les essais** ; codecs Opus `useinbandfec=1` et VP8) :

| Essai | Mise en place (décroché → premier son / image) | RTT | Gigue audio | Son masqué | Tampon audio | Audio reçu | Vidéo reçue | Tampon vidéo |
|---|---|---|---|---|---|---|---|---|
| 2, audio | 0,49 s → 0,49 s | 1 ms | 0 ms | 0 % → 0 % | 30 → 38 ms | 24 → 50 kbit/s | – | – |
| 2, vidéo | 0,37 s → 0,35 s | 1 ms | 0 ms | 0 % → 0 % | 20 → 30 ms | 24 → 51 kbit/s | 640 × 360, 20 i/s, 192 kbit/s (cible 500 → 800) | 7 → 8 ms |
| 3, audio | 0,38–0,56 s → 0,38–0,63 s | 1 ms | 0 ms | 0 % → 0 % | 30 → 30 ms | 25 → 52 kbit/s | – | – |
| 3, vidéo | 0,40–0,50 s → 0,49–0,68 s | 2 ms | 1–2 ms | 0 % → 0 % | 32 → 32 ms | 24 → 52 kbit/s | 640 × 360, 20 i/s, 192 kbit/s | 7 → 7 ms |
| 2, audio, dégradé | 1,25 s → 1,05 s | 202 ms | 0–1 ms | **2,68 % → 0 %** | 20 → 40 ms | 24 → 48 kbit/s | – | – |
| 2, vidéo, dégradé (2 essais) | 1,1–1,3 s → 1,3–1,8 s | 202 ms | 1 ms | **2,3–2,5 % → 0 %** | 20–32 → 49–74 ms | 24 → 49 kbit/s | 640 × 360, 20 i/s, 270–310 kbit/s, 3–5 gels/min | 64–180 → 157–185 ms |
| 3, vidéo, dégradé (2 essais) | 1,1–1,8 s → 1,1–1,7 s | 202 ms | 2 ms | **2,6–2,8 % → 0 %** | 21–36 → 57 ms | 23 → 49 kbit/s | 640 × 360, 20 i/s, 260–350 kbit/s, 9–12 gels/min sur 6 flux | 64–153 → 183–187 ms |

- **Lecture** : sur réseau propre, le son arrive moins de 0,7 s après « Décrocher » et la latence ajoutée par le récepteur est de 20 à 40 ms. À 100 ms + 3 % de pertes, sans RED on entendait 2,3 à 2,8 % de son reconstitué (petites coupures) ; avec RED, aucun, au prix de 20 à 40 ms de tampon audio en plus (le son d'un appel vidéo attend de toute façon l'image, dont le tampon monte à 60–190 ms avec ou sans le changement, à cause des renvois de paquets à 200 ms de RTT). L'écart du tampon vidéo d'un essai à l'autre (64 à 185 ms) est du bruit de mesure, pas un effet du réglage.
- **Limites** : tout sur une seule machine (boucle locale, aucune limite de débit simulée, délai fixe sans gigue, pertes au hasard une par une) ; fausse caméra de Chromium (20 images/s, image simple : environ 200 kbit/s, ce qui ne met à l'épreuve ni 500 ni 800 kbit/s) ; faux micro (bip) ; Chromium seulement.
- **Reste à vérifier sur la vraie machine** : appel réel par Internet et en 4G (deux opérateurs), avec vraies caméras et micros, à 2 et à 6 ; Safari sur iPhone et Firefox (RED négocié ou repli sur Opus seul, à lire dans `chrome://webrtc-internals` ou `about:webrtc`) ; débit montant d'un téléphone en 4G à 6 en vidéo (5 flux) ; réseau qui bloque l'UDP (TURN sur TCP 3478) ; charge du relais sur la vraie machine.
- **Défaut trouvé en mesurant (zone accès au salon, non corrigé ici)** : juste après « Créer le salon », la créatrice ne voit pas « Salon prêt » (lien et mot de passe) mais l'écran d'invitation qui demande le mot de passe. Cause : `creer()` garde le lien pour l'onglet (`garderPourOnglet`, décision n° 4) avant `navigate("/room")`, et `Salon.svelte` (`onMount`) rouvre ce lien gardé par-dessus l'étape « pret ». Gravité élevée (la créatrice ne peut plus lire son lien d'invitation ; les essais de bout en bout qui attendent « Salon prêt » échoueront). Correction proposée : dans `onMount`, ne pas rouvrir le lien de l'onglet quand `vue.etape === "pret"` (ou ne le garder qu'à l'entrée dans le salon), avec un essai.
### Offres, pass et jetons : reports et écarts

- **OFFRES-1 (2)** non fait : un accès offert n'est pas renvoyé de `/pricing/return` vers `/pricing/gift` ; `/pricing/return` le dit lui-même (« Votre offre », « Accès offert actif jusqu'au … »), ce qui suffit.
- **OFFRES-4 (2)**, limite par connexion non ajoutée : seulement 40 demandes par pass et par minute (en mémoire) et 2 émissions à la fois sur tout le serveur ; la limite générale de l'API couvre la connexion.
- **OFFRES-6 (2)** non fait : le tableau de bord ne répète pas la mise en garde à côté du lien d'un accès offert ; seule la page d'accès offert la donne.
- **OFFRES-9 (2)** non fait : pas de phrase « Il vous reste N preuves sur cet appareil » après une révocation. L'état est relu avant d'émettre (plus d'une heure) et un pass révoqué n'émet plus ; les jetons déjà gardés restent dépensables jusqu'à la fin de leur clé (S9, voulu).
- **OFFRES-11 (2)** remplacé par la décision n° 14 : pas d'historique des pass « eus » par un compte ; un pass reste pour toujours au premier compte, donc le bannissement de ce compte le révoque toujours.
- **OFFRES-16** : le champ `offert` de l'état change un choix écrit (« rien ne dit offert dans l'API », conception du paiement §5.8) ; sans risque (le porteur connaît déjà P), conception mise à jour.
- **OFFRES-18** : vente fermée, les cartes restent sélectionnables pour voir le récapitulatif ; la case de renonciation est inactive et une phrase le dit en tête du panneau ; le bouton dit toujours « Bientôt ».
- **OFFRES-20 (1)** : la date des conditions n'est pas calculée ; un test relie les chiffres de `PAID` à la date (`CONDITIONS_MAJ`) et casse si l'un change sans l'autre. Date portée au 6 décembre (conditions de vente changées par les décisions n° 3, 14 et 34).

### Accès au salon (salon-acces.md, robustesse.md, CONV-1)

- **SALON-ACCES-1** : A reporté (garder « ancien lien → nouvelle invitation » dans la preuve de membre : changement du format de la preuve, à concevoir avec la décision n° 5). Faits : B (« L'invitation de ce salon a changé » quand une preuve existe) et C (texte de confirmation).
- **SALON-ACCES-5** : reporté (carnet des profils relayé par le membre qui fait entrer, signé par chaque siège : nouveau message du protocole, vecteurs communs à régénérer). Les membres en ligne renvoient déjà leur profil à chaque arrivée (B).
- **SALON-ACCES-6** : A reporté (reconnaître son propre onglet par `BroadcastChannel` : à faire avec la décision n° 5, même état gardé sur l'appareil). Fait : B (texte « Ouvert ailleurs », sans « fuite » ni « Détruire » en premier).
- **SALON-ACCES-8** : A écarté pour l'instant (arrondi au quart d'heure supérieur : renverse D42-63, change le serveur, les vecteurs et de nombreux tests ; décision à reprendre). Fait : C (« arrondi au quart d'heure »).
- **SALON-ACCES-10** : non traité ici (décision n° 5, autre lot).
- **SALON-ACCES-11** : B fait (un seul message à la fois) ; A (« Personne n'est en ligne pour l'instant ») reporté : la présence des autres n'est connue qu'une fois dans le groupe.
- **SALON-ACCES-14** : A fait sous cette forme : la carte d'un salon créé ouvert n'a plus « Gérer le salon » ni « Retirer de la liste » ; « Détruire le salon » ouvre la page du lien de gestion, où la destruction est confirmée (deux gestes ; une destruction directe depuis la liste demanderait de charger le module du salon dans « Salons »).
- **SALON-ACCES-21** : texte de « Salon prêt » fait ; message côté invité (« Le créateur n'a pas encore ouvert ce salon ») reporté : le serveur ne dit pas encore « jamais connecté » dans `meta`.
- **ROBUSTESSE-6** : 507 « plein » fait ; état dans `/api/status` et avertissement au démarrage reportés (hors de la zone du salon : serveur commun).
- **Unicité du pseudonyme (décision n° 6)** : la place étant prise au clic « Entrer », « Déjà pris dans ce salon » ne peut plus s'afficher pendant la saisie ; il s'affiche après le clic (le site attend 5 s au plus le profil de chaque présent avant d'annoncer le sien).
- **Noms réservés (SALON-ACCES-15)** : réservés dans le salon seulement (« Createur », « Creator », « System », « ParticipantN » en plus de la liste du compte) ; les ajouter aussi aux pseudos de compte (liste du serveur Go et du moteur) reste à décider.

### Envoi et ouverture d'un partage

- **PG-6, page de suivi** : fait avec la décision n° 22. `GET /api/manage/status` rend `{"error":"not_found","cause":…}` et la surveillance rend `absent` avec `cause`. Le serveur garde les quatre causes (`fins_partages`). La page de gestion affiche le texte de Partages qui correspond.
- **ENVOI-2, en partie** : le texte dit maintenant qu'un onglet fermé brutalement garde sa place 15 min au plus après sa dernière activité. Deux points restent à faire, avec l'envoi anticipé (ENVOI-10, 13) :
  - l'heure réelle de libération : le limiteur ne connaît pas `progress_at` ;
  - le refus montré dès l'ajout d'un fichier.
- **ENVOI-4 et ROBUSTESSE-2, pas faits** :
  - ne pas durcir l'anti-robot pour un brouillon recréé ;
  - accepter un défi d'un niveau en dessous ;
  - montrer la progression du calcul.

  Ces trois points touchent `captcha.go` (difficulté par connexion) et `transfer/draft.ts` (recréation d'un brouillon). Il faut les faire en même temps qu'ENVOI-10 et 13, car le même fichier vient d'être repris pour la décision n° 23. Le risque de régression sur l'anti-robot est trop grand sans lancer ses tests.
- **ENVOI-10 et ENVOI-13, pas faits** : l'envoi anticipé doit attendre une liste envoyable qui tient dans le reste du jour. Il faut changer `transfer/draft.ts` (création et agrandissement du brouillon). Mêmes raisons que ci-dessus. En attendant, une liste qui dépasse le reste du jour peut encore consommer le quota.
- **ENVOI-14, pas fait** : « Détails » devrait lister les familles d'informations trouvées par le nettoyeur. Il faut que le moteur de nettoyage rende ces familles, ce qui veut dire changer le moteur et ses vecteurs communs.
- **ENVOI-15, en partie** : « Nom non valide » est fait. L'annonce « Nom ajusté » (point de tête retiré, nom coupé) ne l'est pas.
- **ENVOI-16 et OUV-14, à analyser** : refus CSP de feuille de style sous WebKit. Il faut un Safari réel (Web Inspector) pour trouver l'élément en cause.
- **ENVOI-17, pas fait** : un PDF signé ou chiffré n'est pas encore marqué dès l'ajout. La lecture des premiers octets ne suffit pas (`/ByteRange` et `/Encrypt` sont en fin de fichier) : il faut une passe sur la fin du fichier.
- **OUV-6, OUV-7, OUV-8, OUV-19, pas faits** : ce sont des changements de mise en page et de téléchargement à vérifier dans un vrai navigateur :
  - OUV-6 : extension séparée du nom ;
  - OUV-7 : marque « à risque » ;
  - OUV-8 : nom non ASCII sous Chrome ;
  - OUV-19 : .zip en premier au-delà de 10 fichiers.
- **OUV-10 (B), pas fait** : seul le cas « marque « l » ajoutée » est corrigé (le champ apparaît). Un lien protégé dont on a retiré la marque n'est pas détectable sans que `meta` dise « protégé ». Cela ajoute un bit lisible par quiconque a `K_accès`, à décider.
- **OUV-11, en partie** : le texte est fait. Les boutons « Tout télécharger » et « .zip » ne sont pas encore désactivés quand un élément a épuisé sa relecture.
- **OUV-15, en partie** : « Signaler » est retiré de « Vérifier le contenu ». Le bouton « Supprimer ce partage » n'est pas ajouté à sa place : il faudrait transmettre `S_gestion` à l'écran de contenu, et la suppression reste possible depuis Partages.
- **OUV-20, pas fait** : l'étiquette des partages reçus relève de la page Partages (zone PG).
- **OUV-21 et OUV-22, en partie** : les textes sont faits. La confirmation avant « Oublier » n'est pas faite. L'étiquette d'un retour échu, gardée pour dire « a expiré le … », non plus.
- **OUV-23, à vérifier** : la clé des jetons est tirée à chaque démarrage (`server/cmd/shhdrop/main.go:511`). Un jeton de téléchargement ne survit donc pas au redémarrage, ce qui est conforme à la spec §7.7. La reprise observée pendant les essais passe sans doute par l'octroi ou par la reprise du client. Il faut lire ce chemin avant de corriger §7.7 et §13.
- **ROBUSTESSE-4, pas fait** : « part gratuite pleine » n'est pas annoncée avant l'envoi. Faire rendre 0 par `day-left` fausserait le cadran (« 4 Go utilisés »). Il vaut mieux un champ `gratuit_sature` dans `/api/status` ou `day-left`, avec un texte à part.
- **ROBUSTESSE-18, pas fait** : le décompte des attentes dues à la limite de 60 requêtes par minute n'est pas fait.
- **Décision n° 22, limite assumée** : le blocage par connexion reste en mémoire. Un redémarrage remet les compteurs à zéro, et une box partagée compte pour une seule connexion. Le filet des 50 essais, lui, est en base.
- **Historique du salon (décision n° 5), risque « appareil déverrouillé »** : pas de scellement supplémentaire, retour sans geste. Comportement voulu : au retour, le membre retrouve tous les messages encore en vie envoyés pendant son absence ; le fil s'ouvre sur le plus ancien non lu (séparateur « Nouveaux messages ») ; le compte à rebours d'effacement d'un message ne démarre pour lui qu'une fois ce message réellement affiché à l'écran. Sur un autre appareil ou un nouveau navigateur sans état gardé, les messages d'avant restent illisibles (chiffrement de bout en bout, confidentialité persistante de MLS).
### Appels (zone APPELS et MOBILE-19)

- **APPELS-1, proposition (1) en partie** : pas d'identifiants « de sonnerie » de courte durée ; l'appelant gratuit fait sonner sans identifiants (sonde qui n'ouvre rien) et prend les siens au premier décroché. Même effet pour le salon, sans identifiant inutile.
- **APPELS-3 (3) reporté** : temps gratuit restant dans le bandeau « Appel en cours » et « Rejoindre » inactif sous 10 s non faits (demanderait de diffuser l'échéance dans `appel_present`) ; le refus est expliqué (« se termine dans quelques secondes ») et ne demande plus ni micro ni caméra.
- **APPELS-5 : « B » (griser avec un message au toucher) au lieu de « A » (masquer)** : masquer contredirait la demande du propriétaire du 4 décembre (point 23 : boutons visibles, « bientôt ») ; boutons en `aria-disabled`, raison affichée au toucher (même correction que MOBILE-19). La ligne « Appels » des offres et du compte reste affichée sans relais. À trancher par le propriétaire.
- **APPELS-7 (2), APPELS-13 (2) reportés** : appel réel à 6 et test axe en thème clair dans les essais de bout en bout non ajoutés (suites non lancées dans cette passe).
- **APPELS-14 (2) écarté** : vignette flottante de sa propre image non faite ; la grille à deux colonnes suffit à voir tout le monde.
- **APPELS-17 (2) en partie** : pas de raccourci clavier pour décrocher ; annonce au lecteur d'écran et focus sur le micro après « Décrocher » faits.
- **APPELS-18 (2) reporté** : menu listant les sorties du son non fait ; le bouton n'apparaît qu'avec au moins deux sorties et passe à la suivante.
- **Drapeaux `muet`, `gratuit`, `attente` des messages d'appel** : vecteurs communs non régénérés (tests du moteur non lancés) ; à faire avant les apps. Module wasm à reconstruire (`npm run build:engine`).

### Administration, exploitation et textes des pages d'information : reports et écarts

- **ADMIN-11, en partie** : pluriels et dates corrigés. L'heure de fin arrondie proposée dans les messages n'est pas ajoutée : contraire à la règle « jamais l'heure ».
- **ADMIN-3, à revoir** : l'âge du compte est affiché et la remise à zéro expliquée. Mais l'ancienneté ne change plus ce que le compte peut faire (D42-94) : elle est presque inutile. Proposition : la retirer du tableau de bord et du schéma lors d'un prochain nettoyage.
- **TEXTES-1 (puce des appels) et TEXTES-11 (« un appel compte pour 100 Mo »), pas faits** : les appels ne coûtent plus de jetons (décision n° 30). Ces phrases relèvent de l'agent des appels.
- **TEXTES-4** : fait par la zone offres (OFFRES-20, `CONDITIONS_MAJ`, date du 6 décembre liée à `PAID`). Le test ne couvre pas `GO_PAR_JOUR`, `PARTAGE_MIN` ni `MAX_OPENS` ; à ajouter si ces valeurs sont citées dans les conditions.
- **TEXTES-5** : rien fait (décision n° 2).
- **TEXTES-6, en partie** : commentaire de `i18n.svelte.ts` corrigé, phrase de la page Confidentialité ajustée. Le lien visible « English / Français » relève de l'agent transverse (décision n° 16).
- **TEXTES-8, pas fait** : la phrase dépend de `SHH_SONDE_HOTE`. Le propriétaire doit vérifier qu'elle est posée sur la machine.
- **TEXTES-10** : fait par la zone offres (n° 34). Il reste la phrase « Une offre payée, elle, n'est jamais reconduite… », qui rassure sur un prélèvement qui n'existe pas : à retirer (zone offres).
- **TEXTES-12, en partie** : « Protéger « Salons » » est découpé en trois puces. La puce du coffre n'est pas découpée.
- **TEXTES-13, en partie** : « Formule » devient « Offre utilisée pour ce partage ». « Go du jour » n'est pas remplacé par « Volume du jour » : c'est un texte de la limite du jour, qui relève de la zone offres (D42-104), et il touche plus de dix tests.
- **TEXTES-15, en partie** : typographie appliquée à l'affichage des pages d'information. L'unification de `formatDuration` en anglais (« 12h » / « 12 h ») n'est pas faite : elle change environ 29 tests, qu'on ne peut pas lancer ici.
- **TEXTES-16, en partie** : « Vous l'avez créé », « Télécharger », « lien de gestion » faits. Le nom de l'offre gratuite relève de la zone offres. La vitrine du salon (« 2 places libres ») relève de la zone salon.
- **TEXTES-18, en partie** : `capa.partages` et `capa.go` en anglais ne sont pas changés (zone offres, même raison que TEXTES-13).
- **TEXTES-20, en partie** : la page s'appelle « Conditions d'utilisation et de vente », et le pied de page aussi. Le lien vers `/terms#vente` n'est pas posé : le `#` des adresses sert aux clés des liens, et le routeur ne fait pas défiler vers une ancre. Cela demande une vérification à part.
- **TEXTES-22** : fait par la zone envoi (« de nouveau à minuit (heure de Paris) »), sans l'heure locale.
- **`preparer-machine.sh`** : ne règle pas les modules PAM d'Ubuntu 26.04. Le propriétaire doit le vérifier à la main (`deploy/README.md` §1).
- **Tests de bout en bout** : les attentes Playwright ont été adaptées sans être lancées. Certaines espaces insécables peuvent demander `\s` dans les expressions.


### Décision 5 (historique au retour) : reports et restes

- **SALON-ACCES-5 et SALON-ACCES-10** : faits avec la décision 5 (carnet des profils signés relayé à l'arrivée ; état du groupe gardé chiffré sur l'appareil, §5.3) ; les mentions « reporté » et « non traité ici » plus haut datent d'avant ce lot.
- **Lecture au retour et appareil déverrouillé** (réponse du propriétaire ci-dessus) : faits. Pas de scellement ; le journal garde l'instant de lecture de chaque message ; le fil s'ouvre sur le plus ancien non lu, sous « Nouveaux messages » ; le compte à rebours ne part qu'à l'affichage réel (1 s, onglet visible ; message plus long que le fil compris ; bulles revues quand l'onglet redevient visible). Spec §5.3.
- **Vecteurs communs du carnet** (moyenne, exactitude site/apps) : le message `carnet` et l'énoncé signé du profil (`engine/salon/src/groupe.rs`, `enonce_profil`) ne sont pas encore dans `engine/vectors/salon-v3.json` ; il faut lancer la régénération des vecteurs (tests non lancés dans ce lot). Correction : ajouter un carnet encodé et une signature de profil connue aux vecteurs, puis les vérifier dans `engine/salon/tests/vecteurs.rs`.
- **Avatar non relayé par le carnet** (faible, confort) : un arrivant voit le pseudonyme et la couleur d'un membre hors ligne, pas sa photo (la pièce d'un avatar plus ancienne que son arrivée ne lui est plus servie). Reporté : il faudrait renvoyer la photo sous une pièce neuve à chaque arrivée.
- **Places à la reprise sans état gardé** (faible, SALON-ACCES-4 proposition A) : le serveur ne redonne pas `max_members` à l'accueil (`0x10` seulement si un réglage a eu lieu, `0x0D` ne le porte pas) ; en attendant, « places libres » est masqué quand le nombre est inconnu (proposition B). Correction : envoyer toujours `0x10` à l'accueil, ou porter `max_members` dans `0x0D` (zone de l'accès au salon).
- **CONV-3 (2) et (3)** (faible, texte) : phrase sur la page d'explication avant d'entrer et « (ne voit pas les messages précédents) » chez les autres : non faits, seule la ligne chez l'arrivant l'est.
- **SM-7 (2)** (faible) : avertissement avant de recharger : sans objet sur le même appareil (l'historique est relu) ; reste vrai pour un autre appareil, non fait.

### Compte, code d'accès, thème, langue et navigation sur téléphone : reports et écarts

- **Décision n° 16, adresse d'accueil** : la première visite prend la langue du navigateur, mais « / » n'est jamais redirigé d'office vers « /en » (les robots des moteurs de recherche verraient une redirection selon `Accept-Language`) ; seul le choix fait (« fr » ou « en ») est gardé sur l'appareil.
- **Décision n° 13, fenêtre de correction libre** : comme le serveur ne garde que des jours, jamais d'heure, la correction libre dure de 24 à 48 h selon l'heure de l'inscription (jusqu'à la fin du lendemain).
- **TRANS-16 (« Sécurité » dans le menu)** : non appliqué, contraire à la décision du propriétaire du 2 décembre.
- **TRANS-17, MOBILE-22** : laissés à la zone envoi (décision n° 19).
- **MOBILE-2 (salon)** : les couches d'historique sont prêtes (`app/precedent.ts`) ; « Quitter le salon ? » au « Précédent » dans le salon reste à brancher par la zone salon (→ branché, voir « Restes repérés à l'intégration des zones : corrigés »).
- **MOBILE-3** : le point « l'adresse passe à / » n'est pas traité.
- **MOBILE-4 (2)** : pas d'avertissement avant de quitter un contenu reçu dont des éléments n'ont pas été téléchargés (seul le point 1, « Précédent » ferme la visionneuse, est fait).
- **MOBILE-7 (1), version compacte** : le cadre de l'échéance passe sous l'en-tête (encoche comprise) et n'est plus collant sous 700 px de haut, mais il n'y a pas de version compacte d'une ligne.
- **MOBILE-9 (« Votre offre » sous la liste), MOBILE-12 (téléphone en paysage traité comme un téléphone), MOBILE-20 (temps restant de la preuve anti-robot)** : reportés. Ils changent la mise en page de la page d'envoi ou le déroulé de l'inscription, et la question posée au propriétaire est encore ouverte.
- **MOBILE-17 (cibles de 44 px) et MOBILE-18 (textes d'au moins 12 px)** : seuls les boutons des sections du compte passent à 44 px. Le reste touche tous les écrans (salon, listes, pied de page) et demande un test automatique ; à décider par le propriétaire.
- **MOBILE-21 (2), manifeste anglais** : non fait. Il faudrait un second manifeste servi sous `/en` ; le type `application/manifest+json` et l'orientation libre sont faits.
- **MOBILE-23 (Offres à 320 px)** : non fait. Le carrousel aimanté est un choix de mise en page (« Plus » visible au bord) ; empiler les cartes demanderait des cartes plus courtes.
- **COMPTE-3 (1), vider l'écriture différée à la fermeture de l'onglet** : non appliqué. L'heure d'écriture daterait le salon à la fermeture près (contre le choix de confidentialité §37.11 A-G2), et le chiffrement est asynchrone, donc un envoi `keepalive` lancé au `pagehide` n'est pas garanti. Faits : la relecture au retour sur l'onglet (déjà là, PG-9) et la phrase dans « Salons ».
- **COMPTE-8 (2) et (3)** : extraire la clé d'un texte collé et accepter « . » comme séparateur demandent de changer `CleRecup::lire` dans le moteur et les vecteurs `compte-v3.json` (exactitude site/apps).
- **COMPTE-10 (1) et (2)** : nom modifiable d'une connexion ouverte (question encore ouverte au propriétaire) et « dernière activité » grossière (le serveur devrait rendre une donnée de plus) : reportés. Fait : « Chrome · Windows » au lieu de « Chrome · ordinateur », pour les nouvelles connexions seulement.
- **COMPTE-11 (1) et (3)** : `staff` et `shhgone` ne sont pas passés en « contient » (« Staffan » serait refusé, et ces cas sont protégés par des essais) ; la règle « au début ou à la fin » couvre `admin`, `support`, `moderat`, `officiel` et `official`. Les formes accentuées mortes sont encore dans la liste du moteur (vecteurs communs).
- **COMPTE-14 (2), bouton « Continuer »** : non appliqué, contraire au choix du propriétaire du 4 décembre (écran de réussite qui repart seul ; signalé : WCAG 2.2.1).
- **COMPTE-22 (2)** : l'aide de `shhdrop admin` passe par `deploy/deploy.sh admin`, qui fournit l'environnement du service ; les lignes de variables ajoutées à l'usage n'ont pas été gardées (main a raccourci l'usage).
- **COMPTE-4** : hors de cette zone.

### Réponses finales du 6 décembre (QR, causes de fin, ancienneté, appels) : reports et restes

- **`salon.Signalement.Compte`** (faible, inutile) : depuis le retrait de l'ancienneté, l'API ne lit plus le compte créateur rendu au premier signalement ; le champ et sa lecture dans `QuitterSignaler` (une requête de plus) restent dans `server/internal/salon` et ses essais. Correction : le retirer avec ses essais (`salon/compte_test.go`) lors d'un passage dans la zone salon.
- **Lecture de l'ancien QR avec mot de passe** (faible, simplicité) : `readShare` et `splitPassword` (site) et `share_link_with_password` (moteur, vecteurs communs) lisent encore `#<clé>.<mot de passe>` pour les QR déjà montrés. Plus rien ne le produit : à retirer quand plus aucun de ces QR ne peut vivre (7 jours au plus après la mise en ligne), avec les vecteurs.
- **Essais non lancés** (consigne) : `server/internal/share/fins_test.go`, `compte/base_test.go` (`TestMigrationAncienneteRetiree`), `compte/bannir_test.go`, `compte/salons_test.go`, `adminui/comptes_test.go`, `cmd/shhdrop/admin_*_test.go`, `api/compte_test.go`, `api/healthz_admin_test.go`, `web/src/routes/pages/content.test.ts`, `web/src/i18n/i18n.test.ts`, `ui-e2e/ready.spec.ts` : compilés (`go build`, `go vet`, `tsc`, `svelte-check`), à lancer.

### Réponses finales n° 1 à 4 du 6 décembre (salon, causes de fin, pseudo) : reports et restes

- **Essais non lancés** (consigne) : `ui-e2e/salon-precedent.spec.ts`, `salon.spec.ts`, `salon2.spec.ts`, `salon4.spec.ts`, `salon-retour.spec.ts`, `salon-micro.spec.ts`, `salons-rejoints.spec.ts`, `appel.spec.ts`, `server/internal/share/fins_test.go`, `share/service_test.go`, `store/store_test.go`, `web/src/routes/pages/content.test.ts`, `web/src/ui/PseudoField.test.ts` : compilés (`go build`, `go vet`, `tsc`), à lancer.
- **Saut d'entrée de Chrome non prouvé par Playwright** (faible) : `page.goBack()` de Playwright va à une entrée précise de l'historique (CDP) et ne reproduit pas le saut d'une entrée ajoutée sans geste ; l'ajout juste après un geste se vérifie à la main sur un vrai Android (Chrome), bouton « Précédent » du système.
- **Message de « Quitter le salon ? » sur l'explication** (faible) : « Votre place sera libérée et vous ne lirez plus rien. » alors que l'invité n'a pas encore de place ; laissé tel quel (même fenêtre que la conversation). Correction possible : un texte propre à l'explication (« Quitter le salon ? Vous n'êtes pas encore entré. »).
- **Heure de l'échéance gardée** (faible, minimisation) : la ligne d'une cause garde l'échéance au quart d'heure (avant : le jour) ; avec la durée choisie, elle situe la création à 15 min près, comme la ligne du partage tant qu'il vivait ; écrit dans la spec §7.5.
- **`TestSchemaVersion` attendait 7 alors que le schéma était 8** (moyen, essai faux) : corrigé en passant (attend 9 ; la règle « une migration, une version » est suivie pour le schéma 9).

### Vie maximale d'un message du salon (24 h, 6 décembre) : reports et restes

- **Ligne « N messages ont expiré avant votre retour » et compteur par siège** (sans objet aujourd'hui) : non codés, un message ne pouvant pas survivre à son salon (24 h au plus). À faire seulement si une durée de salon dépasse un jour 24 h : conception dans salon v3 §5 (effacer à 24 h les seules trames de message, garder les trames de protocole MLS, un entier par siège dit à l'accueil puis remis à zéro). Aucun problème de confidentialité vu dans ce compteur : il ne dit au membre que ce qu'il aurait pu lire.
- **Pages d'explication et Offres** : inchangées. L'explication (`salon.intro.l2`) donne déjà l'heure exacte de fin du salon, toujours dans les 24 h ; les Offres ne parlent pas de la durée de vie des messages.
- **État gardé sur l'appareil** (faible, hors serveur) : le journal des messages gardé chiffré par le navigateur d'un membre (v3 §5.3) est effacé à la fin du salon quand la page est ouverte, sinon à la prochaine visite du site (`purge_apres`) ; un appareil jamais rouvert le garde, chiffré par une clé non extractible, au-delà de 24 h. Correction possible si voulue : rien de simple dans un navigateur (aucune tâche ne tourne sans page ouverte) ; à dire dans la page Confidentialité.
- **Essais non lancés** (consigne) : `server/internal/salon/effacement_test.go` (deux nouveaux essais). Aucun essai Playwright à adapter : rien ne change à l'écran (`ui-e2e/salon-retour.spec.ts` inchangé).
### Code d'accès retiré, confirmation par passkey sur Salons : restes et risques

- **Le coffre privé garde aussi les retours** (moyenne, sécurité ; `web/src/account/sync.ts`, conception du compte §5.7) : sous `K_compte`, gardée sur l'appareil tant que la session l'est (D42-65). La confirmation arrête quelqu'un qui utilise l'écran, pas quelqu'un qui copie les données du navigateur (comme l'ancien code, qui se cassait en 10⁶ essais). Dit sur la page Confidentialité. Correction possible, à décider : sceller les entrées de salons du coffre par une clé tirée d'une passkey (format commun avec les apps, vecteurs communs).
- **Salon rechargé avant la confirmation** (moyenne, usage ; `web/src/salon/salon.svelte.ts`) : un onglet de conversation rechargé ne lit plus le retour (scellé tant que la liste n'est pas ouverte dans cet onglet) et redemande le mot de passe du salon ; la preuve de membre rend la place. Correction proposée : proposer la même confirmation par passkey sur la page du salon quand un retour scellé existe.
- **Sans PRF, salon rejoint juste avant un rechargement** (faible, usage) : son retour n'est écrit au coffre qu'à l'écriture différée ; une K_L neuve après rechargement oublie le scellé local, et le salon peut perdre son retour d'un clic (le lien et le mot de passe le rouvrent). Correction possible : écrire le coffre tout de suite quand un salon est ajouté.
- **Session récente 5 min après la confirmation** (faible, sécurité ; route de réauthentification) : la confirmation de « Salons » ouvre aussi, 5 min, les actions sensibles du compte qui demandent une passkey récente. Même personne, même passkey : laissé ainsi (aucune route nouvelle). Correction possible : un drapeau de but dans l'étape de réauthentification côté serveur.
- **Ancienne passkey locale de Face ID** (faible, confidentialité) : elle reste dans le trousseau du téléphone, inutilisée ; le site ne peut pas la retirer. À dire dans l'aide si on en parle.
- **Ouvrir un salon depuis la liste** : supposé navigation dans l'application (K_L gardée en mémoire) ; non prouvé par un essai dédié.
- **Essais non lancés** (consigne) : `web/src/salon/confirmation.svelte.test.ts`, `web/src/storage/salons-cle.test.ts`, `web/src/engine/salons-cle.test.ts`, `web/src/account/session.test.ts`, `web/src/routes/Partages.test.ts`, `web/src/routes/compte/Compte.test.ts`, `web/src/source-rules.test.ts`, `web/src/ui/tokens.test.ts`, `web/src/routes/pages/content.test.ts`, `ui-e2e/salons-confirmation.spec.ts`, `salons-rejoints.spec.ts`, `partages.spec.ts`, `capacites.spec.ts`, `salon.spec.ts` : compilés (`tsc`, `svelte-check`), à lancer.
