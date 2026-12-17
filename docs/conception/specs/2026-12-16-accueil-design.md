# Nouvel accueil Shhgone : conception (16 décembre 2026)

Statut : **branchée sur le site le 16 décembre 2026** (lot de corrections, tâche 18 : `web/accueil.html`,
`web/src/accueil/`), avec les décisions du propriétaire du 16 décembre, qui l'emportent sur cette proposition : aucune
comparaison ni concurrent affiché (même sans nom : la bande comparative du §4.7 n'est pas reprise), pas d'avocat, aucun
e-mail demandé, audit indépendant non annoncé. Seul ce que le code fait aujourd'hui est dit ; les apps sont
« bientôt ». L'envoi de fichiers par lien est passé de « / » à « /send ».
Maquette : `docs/conception/maquettes/accueil/index.html` (HTML, CSS et JS à part, aucune ressource extérieure,
aucune requête réseau), captures dans le même dossier.
Demande : liste à faire du 14 décembre, §3.10 (« nouvel accueil ») et consignes du 15 décembre (« nouvelle page
d'accueil tournée vers la messagerie, qui met en avant la confidentialité face aux autres apps, crédible :
comparaison objective et vérifiable »).

## 1. Objectifs

1. Dire en cinq secondes ce qu'est Shhgone : **une messagerie chiffrée, sans numéro, où les messages
   s'effacent**, avec le partage de fichiers en plus.
2. Montrer, plutôt qu'affirmer, que le serveur ne voit rien : la page porte un fragment de l'app qu'on peut
   basculer en « ce que reçoit le serveur ».
3. Comparer à « les messageries courantes » **sans nommer personne**, sur des faits binaires, datés et sourcés
   (publicité comparative, C. consom. L122-1 et suivants ; recherche « Confidentialité et fonctions phares »).
4. Donner les moyens de vérifier (code, builds reproductibles, signatures, test bloquant), et dire ce qui
   n'existe pas encore (audit indépendant : « bientôt »).
5. Une seule action réelle tant que les apps ne sont pas sorties : voir la vue du serveur ; une action secondaire
   réelle aujourd'hui : envoyer un fichier par lien.

Non-objectifs : inscription sur le site (décision du 14 décembre : le site est une vitrine, on discute dans
l'app), liste d'attente par e-mail (collecterait une donnée personnelle : voir §9, question 3), téléchargement
direct d'une app.

## 2. Public

- **Grand public méfiant** : veut parler à ses proches sans donner son numéro, a entendu « chiffré » partout et
  ne sait plus qui croire. Il lit le titre, la phrase, regarde l'app, joue avec « Le serveur », lit le tableau.
- **Le public déjà averti** (journalistes, développeurs, associations) : va droit à « Comparer » et
  « Vérifier », lit la commande `cosign`, ouvre le dépôt.
- **Le proche invité** (arrive par une invitation ou un lien de fichier) : la page doit lui dire en une ligne
  que l'app arrive et qu'elle est gratuite.

## 3. Direction

Idée : **sur cette page, l'app elle-même devient l'image** : un écran de conversation réel, à taille réelle,
qui reste fixe à droite pendant que la colonne de gauche défile, et qui change d'état avec la section lue
(conversation, demande de contact, minuteur, vue du serveur, pièces jointes). Le logo dit déjà la promesse
(« Shh » tracé, « gone » qui se défait en points) : un message « dès lu » se défait de la même façon.

Composition « scène fixe » (tirée par l'outil de direction `design-taste-frontend`, direction *split stage*,
graine 331066019, palette et typographie gardées de la marque) : sur ordinateur, deux moitiés, colonne de
lecture à gauche, scène collante à droite ; puis trois bandes pleine largeur (Comparer, Vérifier, fin) pour
casser la monotonie de la moitié fixe. Sur téléphone, une composition à part (§6).

Marque gardée : jetons de `web/src/ui/tokens.css` (« Nuit chiffrée » et « Jour »), Mona Sans à largeur 104 à
112 % pour les titres, menthe `#5FE3B5` sur fond `#0B0D12`, logo SVG d'origine. Retiré par rapport à l'accueil
actuel : aurores, dégradés, ombres au repos, verre, terminal factice, « 01 / 02 ». Une seule couleur d'accent,
sur l'action, le logo, la colonne « Shhgone » du tableau et la bande finale.

## 4. Structure et textes exacts

Une information n'est dite qu'à un seul endroit ; toute précision passe par le bouton « i » (une bulle, même
composant partout, comme `web/src/ui/Tip.svelte`).

### 4.1 Barre

Logo · « Comparer » · « Vérifier » · « Envoyer un fichier » (masqué sur téléphone ; il revient en §4.6).

### 4.2 Premier écran (scène : conversation)

- Titre (h1) : **Parlez. Puis ça s'efface.**
- Phrase : « Shhgone est une messagerie chiffrée de bout en bout, sans numéro de téléphone. Chaque message
  disparaît à l'heure choisie, et notre serveur ne peut pas le lire. »
- Bouton : **Voir ce que reçoit le serveur** (bascule la scène ; sur téléphone, y fait défiler).
- Ligne : « Sur iPhone et Android » + étiquette **bientôt** + « i » : « Gratuit. Le site sert à recevoir un
  fichier ou une invitation ; on discute dans l'app. Aucun téléchargement direct ici : seulement l'App Store
  et Google Play. »
- Scène : sélecteur **Vous / Le serveur**. Conversation d'exemple avec Léa (minuteur 1 h) : « Tu as le plan de
  l'appart ? » (reste 52 min) ; `plan-appart.pdf` 3,2 Mo ; « Le code de la porte : 4821 » (dès lu) ;
  « Parfait, j'arrive vers 19 h. » ; un vocal de 0:12. Vue du serveur : « Boîte b1c9…e04a / membres :
  inconnus », chaque message devient « trame chiffrée · 4 140 octets / 16 déc. », le fichier « pièce chiffrée ·
  taille arrondie », la barre de saisie « rien de lisible ici ».

### 4.3 « Un pseudo, pas un numéro. » (scène : demande de contact)

- « Pour créer un compte : un pseudo et une passkey. Ni numéro, ni e-mail, ni mot de passe. »
- Liste : « **Par pseudo**, si vous le voulez bien. / **Par QR code**, en face à face. / **Par lien**, que vous
  donnez vous-même. »
- « Un inconnu ne peut envoyer qu'une demande : rien d'autre avant votre accord. » + « i » : « La demande porte
  un mot de 200 caractères au plus, sans lien ni image. Me trouver : par mon pseudo (par défaut), par pseudo et
  code à 4 chiffres, ou introuvable. Une personne bloquée n'est pas prévenue et ne peut plus rien demander. »
- Scène : feuille « Demande de contact », `mathis_r` : « Salut, c'est Mathis, du club d'escalade. On cale la
  sortie de samedi ? », Accepter / Refuser / Bloquer.

### 4.4 « Chaque message a une fin. » (scène : minuteur, interactive)

- « Dès lu, 5 minutes, 1 heure, 1 jour, 7 jours ou 30 jours. Il n'existe pas de réglage « jamais ». À la fin, le
  message s'efface au même moment de chaque téléphone et du serveur. » + « i » : « Seule exception : vos
  « Notes pour moi », gardées jusqu'à ce que vous les supprimiez. Une photo de l'écran prise avec un autre
  appareil reste possible. »
- Chiffre : **1 h** « par défaut, gratuit pour tous les minuteurs. »
- Scène : feuille « Durée de vie de mes messages », six choix ; le choix met à jour « Minuteur … » dans
  l'en-tête.

### 4.5 « Ce que notre serveur voit. » (scène : vue du serveur, automatiquement)

- « Vos messages sont chiffrés sur votre téléphone avec MLS, en suite post-quantique hybride (X25519 +
  ML-KEM-768), à deux comme en groupe. Le serveur ne relaie que des blocs illisibles de taille fixe. »
- Tableau « Il voit / Il ne voit pas » : Une boîte par conversation / Qui en fait partie · Des blocs de
  4 140 octets, et leur jour / Le contenu, la vraie taille, le minuteur · Le pseudo cherché / Qui le cherche ·
  Votre adresse IP, en mémoire / Le compte derrière la connexion.
- « Ses limites sont écrites aussi. » + « i » : « Un téléphone relève toutes ses conversations par une même
  connexion : un serveur malveillant pourrait voir qu'elles ont un membre commun, sans savoir lequel. Adresse
  IP : jamais écrite sur disque, sauf traces d'une attaque présumée, gardées pour l'enquête 6 mois au plus. »

### 4.6 « Fichiers et appels aussi. » (scène : feuille « Joindre »)

- « Photos, vidéos et documents jusqu'à 5 Go, vocaux, appels audio et vidéo : chiffrés de la même façon, et
  gratuits. »
- « Pour quelqu'un qui n'a pas Shhgone, un lien de téléchargement chiffré qui s'autodétruit. » + « i » :
  « Disponible dès aujourd'hui sur ce site, sans compte. À la sortie des apps, le lien se crée depuis l'app ; la
  page de réception reste ici. »
- Lien : **Envoyer un fichier maintenant**.
- Scène : Photo ou vidéo · Fichier (jusqu'à 5 Go) · Vocal (jusqu'à 10 min) · Lien pour quelqu'un sans Shhgone.

### 4.7 « Comparer, faits à l'appui. » (pleine largeur)

« Des faits que chacun peut vérifier, au 16 décembre 2026. » + « i » : « « Messageries courantes » : les
applications de messagerie les plus utilisées en France. Chaque ligne, ses sources et leur date sont sur la
page Sécurité ; une ligne contestée est corrigée vite. »

| | Shhgone | Messageries courantes |
|---|---|---|
| Numéro de téléphone | Jamais demandé | Le plus souvent exigé |
| Message d'un inconnu | Une demande, puis votre accord | Souvent reçu directement |
| Ajout à un groupe | Vos contacts, ou sur demande | Souvent ouvert à tous par défaut |
| Messages éphémères | Toujours, 1 h par défaut | Le plus souvent en option |
| Qui parle à qui | Inconnu du serveur | Souvent connu du serveur |
| Copie de l'historique dans un cloud | Aucune | Parfois sans chiffrement de bout en bout par défaut |
| Publicité, mesure d'audience | Aucune | Parfois |
| Chiffrement post-quantique en groupe | Oui | Rare |
| Code ouvert, builds reproductibles | Oui | Variable |

Sur téléphone, chaque ligne devient un petit bloc : le critère, puis deux cases côte à côte.

### 4.8 « Ne nous croyez pas sur parole. » (pleine largeur)

« Tout ce qui précède se vérifie dans le code, et le code est public. » Puis :
- **Code ouvert** : Moteur, serveur et site, sous licence AGPL-3.0. *Voir le code*
- **Builds reproductibles** : Chaque version est construite sur deux machines ; les octets doivent être
  identiques, sinon rien n'est publié.
- **Versions signées** : Signature publique, inscrite dans un journal ouvert. Le site en ligne est comparé chaque
  heure à la version signée.
- **« Le serveur ne voit rien »** : Un test fouille la mémoire, la base et le disque du serveur ; s'il trouve un
  contenu, une clé ou un nom en clair, rien n'est mis en ligne.
- **Hébergé en France** : Serveur en France, aucun traceur, aucune ressource d'un autre site sur ces pages.
- **Audit indépendant** : Prévu avant la sortie, publié avec sa date et son périmètre. *bientôt*
- Bloc de code « Vérifier la signature d'une version » : la commande `cosign verify-blob` de
  `.github/workflows/release.yml` (l. 17-19), identité exacte du workflow.

### 4.9 Fin (bande menthe)

- Titre : **Gardez votre numéro.**
- « Shhgone arrive sur iPhone et Android. Tout ce qui protège reste gratuit. » + « i » : « Un abonnement
  facultatif vendra du confort (thèmes, messages programmés, pseudo jetable…), jamais de confidentialité :
  minuteurs, fichiers de 5 Go, groupes et appels restent gratuits. »
- Fragment de l'app : « Choisissez un pseudo », champ modifiable (`lea.m`), « On vous trouvera sous @lea.m.
  Rien n'est envoyé depuis cette page. », bouton désactivé « Créer avec une passkey · bientôt ».

### 4.10 Pied

Une ligne : « Shhgone, messagerie chiffrée » · Sécurité · Confidentialité · Code source · Contact · « 2026 ·
Mentions légales ».

## 5. Mouvement

Jetons : ceux de transitions.dev, identiques à la courbe de la marque (`--ease-view`) :
`cubic-bezier(0.22, 1, 0.36, 1)` ; 150 ms (retour d'un geste, bulle « i »), 250 ms (sélecteur, bascule
serveur), 400 ms (feuilles), 500 ms (entrées) ; flou 3 px ; décalage 40 ms entre éléments. Seuls `opacity`,
`transform`, `filter` et la largeur du sélecteur (recette « tabs sliding ») sont animés.

| Ce qui bouge | Quand | Comment | Mouvement réduit |
|---|---|---|---|
| **Bascule Vous / Le serveur** (moment signature) | clic, flèches du clavier, ou arrivée sur §4.5 | chaque bulle passe d'une couche à l'autre en fondu croisé flou (250 ms), en vague de 40 ms du haut vers le bas ; la pastille glisse | changement instantané |
| Feuilles de la scène | changement de section (ordinateur) | montée de 24 px, fondu et flou levé, 400 ms ; la conversation s'atténue à 35 % | instantané |
| « Dès lu » | 4,2 s après que le message est visible, une fois | le texte se brouille, 22 points menthe partent vers la droite en rapetissant (comme « gone » du logo), puis la place se referme | le message disparaît sans animation |
| Minuteur de l'en-tête | choix d'une durée | texte remplacé sur place, flou croisé (recette « text swap soft ») | instantané |
| Entrées | arrivée de chaque section, une fois | titre, puis texte, puis le reste : montée de 16 px et fondu, 500 ms, 70 ms d'écart | tout est visible d'emblée |
| Boutons, liens, choix | survol, appui | couleur 150 ms ; appui : échelle 0,97 | couleur seule |

Aucune boucle, aucune parallaxe, aucune bibliothèque : GSAP et React Bits écartés (le besoin tient en CSS et
quelques lignes de JS ; règle « Rapidité »). Sans JavaScript : tout le contenu est visible, la scène reste sur la
conversation, les bulles « i » s'ouvrent quand même (attribut `popover` natif, centrées).

## 6. Mises en page

**Ordinateur (≥ 900 px)** : grille 50/50 avec 12 px d'écart et de marge ; colonne de lecture (34 rem au plus,
texte à 46 caractères) ; scène collante haute de l'écran moins 24 px, fond un ton au-dessus de la page, app de
380 × 700 px au plus. Chaque section de la colonne fait un écran, ce qui cale l'état de la scène sur la lecture.
Puis bandes pleine largeur : tableau sur trois colonnes, preuves en 5/7, bande finale menthe avec le titre en bas
à gauche et le fragment d'inscription à droite.

**Téléphone (< 900 px)** : pas de moitié fixe. Ordre : titre, phrase, bouton, puis la vraie scène (interactive,
560 px de haut), puis chaque section suivie de **sa** scène (copie figée, `inert`, cachée aux lecteurs d'écran)
dans l'état qui la concerne. Le tableau devient des blocs ; la commande défile dans son cadre ; aucune barre de
défilement horizontale (mesuré : 390/390 px sur iPhone 13). Tablette (768 px) : même composition que le
téléphone, plus aérée.

**Clair et sombre** : suit le réglage de l'appareil (`prefers-color-scheme`), jetons « Nuit chiffrée » et
« Jour » repris tels quels ; seule addition : un vert plus soutenu pour les points du logo en clair (la menthe
pâle disparaît sur `#F5F6F8`). À l'intégration, le choix explicite du thème (`html[data-theme]`) s'applique
comme ailleurs.

**Accessibilité** : un seul `h1`, un titre par section, sélecteur en `radiogroup` (flèches gauche/droite),
seule la couche affichée de la scène est lue (`aria-hidden` sur l'autre), bulles « i » liées à leur bouton
(`aria-expanded`, `aria-controls`), contrastes des jetons de la marque (déjà testés par `tokens.test.ts`), focus
visible menthe, lien d'évitement.

## 7. Budget de performance

Mesuré sur la maquette (octets, puis gzip -9) :

| Fichier | Brut | gzip |
|---|---|---|
| index.html (logo SVG inclus) | 21,8 Ko | 6,4 Ko |
| accueil.css | 24,2 Ko | 6,4 Ko |
| accueil.js | 7,8 Ko | 2,8 Ko |
| Mona Sans (woff2, déjà servie par le site) | 98 Ko | — |
| JetBrains Mono (woff2, déjà servie) | 40 Ko | — |

Budget proposé pour l'intégration : **moins de 20 Ko compressés** de HTML, CSS et JS propres à l'accueil, aucune
image matricielle, aucun module wasm, aucune route serveur nouvelle (donc aucun banc Go à ajouter). JetBrains
Mono ne sert qu'à la vue du serveur et à la commande : à charger seulement quand la scène bascule ou quand la
section Vérifier approche, si la mesure montre un gain. Mesurer FCP, LCP et CLS sur téléphone en 4G lente avant
et après, comme pour l'accueil actuel (commentaire de `web/index.html`).

## 8. Chaque affirmation et sa source

Statut : **F** = vrai et vérifiable dans le dépôt aujourd'hui ; **D** = décidé par le propriétaire, pas encore
livré (apps à venir : couvert par « bientôt » sur la ligne des stores) ; **R** = fait sur les concurrents, tiré
d'une recherche (à revalider par un juriste avant publication).

| Affirmation | Statut | Source |
|---|---|---|
| Messagerie chiffrée de bout en bout, sans numéro | D | conception messagerie §1, §2 (anti-objectifs) |
| Pseudo + passkey ; ni e-mail ni mot de passe | F (compte) / D (app) | règles du projet (compte passkey) ; liste à faire §5 « Connexion » |
| Par pseudo, QR code ou lien | D | conception §2, §6 |
| Un inconnu n'envoie qu'une demande (200 caractères, sans lien ni image) | D | conception §2, §6 ; liste §5 « Demande de contact » |
| Me trouver : 3 niveaux ; blocage silencieux | D | conception §9 bis, §10 |
| Minuteurs dès lu / 5 min / 1 h / 1 j / 7 j / 30 j, 1 h par défaut, pas de « jamais », gratuits | D | conception §8 (30 jours ajouté le 15 décembre) |
| Effacement au même moment des téléphones et du serveur | D | conception §8, décision du 16 décembre |
| « Notes pour moi », seule exception | D | liste §5 « Notes pour moi » |
| MLS, suite hybride X25519 + ML-KEM-768, à deux et en groupe | F (moteur, test anti-rétrogradation) | règles du projet ; `engine/salon/tests/compte_mls.rs` ; liste §4 |
| Blocs de taille fixe, 4 140 octets | F (format actuel) | conception §7 ; **à revoir avec `SHC4`** (§9, question 5) |
| Tableau voit / ne voit pas ; limite de la connexion unique | D (formulation validée le 15 décembre) | conception §11 |
| IP en mémoire, jamais sur disque sauf incident présumé, 6 mois au plus | F | règles du projet (D42-107, D42-110) |
| Fichiers 5 Go, vocal 10 min, appels audio et vidéo gratuits | D | liste §5 « Vocal », « Fichiers » ; conception §9, §12 |
| Lien chiffré pour quelqu'un sans Shhgone, disponible aujourd'hui | F (site) / D (dans l'app) | README ; liste §5 « Envoyer par lien » |
| Site vitrine, stores seulement, pas de téléchargement direct | D | liste §5 « Site web » |
| Code ouvert AGPL-3.0 | F | `LICENSE` ; README |
| Builds reproductibles sur deux machines, sinon rien n'est publié | F | `.github/workflows/ci.yml` (job `repro`, `repro-compare`) ; `release.yml` |
| Versions signées, journal ouvert ; site comparé chaque heure | F | `release.yml` (cosign sans clé, Rekor) ; `verifier-site.yml` |
| Test bloquant « le serveur ne voit rien » | F | règles du projet ; README |
| Hébergé en France ; aucun traceur ni ressource tierce | F | `docs/juridique/registre-traitements.md` (OVH SAS, serveur en France) ; règles ; `web/src/no-analytics.test.ts` |
| Audit indépendant : prévu (« bientôt ») | D (à confirmer) | spécification Shhdrop §3 (« audit externe (obligatoire avant ouverture large) ») |
| L'abonnement vend du confort, jamais de confidentialité | D | conception §8, §12 ; liste §5 « Contenu final de l'abonnement » |
| Messageries courantes : numéro le plus souvent exigé | R | « Messagerie privée concurrents et attentes » (§ « Les dix concurrents ») |
| Messages d'inconnus souvent reçus directement ; groupes ouverts par défaut | R | « Confidentialité et fonctions phares » (introduction et tableau) |
| Éphémère le plus souvent en option | R | même recherche, tableau (une messagerie l'active par défaut en tête-à-tête : d'où « le plus souvent ») |
| Qui parle à qui souvent connu du serveur | R (faible) | « Messageries qui ont échoué » (métadonnées des serveurs) ; conception §4 (approche A) |
| Copie dans un cloud parfois non chiffrée par défaut | R (source tierce) | `notes Confidentialité et fonctions phares/options_grand_public.md` |
| Publicité, mesure d'audience : parfois | R | « Messagerie privée concurrents… » (tableau) ; « Messageries qui ont échoué » |
| Post-quantique en groupe : rare | R | « Messagerie privée concurrents… » (introduction) |
| Code ouvert, builds reproductibles : variable | R | `notes …/ux_et_accueil.md` |

Rien sur la page ne dit « 100 % », « le plus sûr », ni ne nomme une marque concurrente.

## 9. Signalements et questions au propriétaire

1. **Juridique (élevée), §4.7** : même sans nom, « messageries courantes » peut être lu comme une comparaison
   implicite ; plusieurs cases reposent sur des sources tierces (Légifrance non lu). Correction : avis de
   l'avocat avant publication ; une page « Méthode » datée sur /security, avec une source par case ; retirer la
   ligne « Qui parle à qui » si elle n'est pas sourcée solidement.
2. **Exactitude (moyenne), §4.2** : l'app n'existe pas encore. La page est écrite pour le jour de la sortie ; d'ici
   là, la ligne « bientôt » porte tout. Faut-il la publier avant les apps (elle remplacerait l'accueil de
   partage) ou le jour de la sortie ?
3. **Manque (moyenne)** : aucun moyen d'être prévenu de la sortie. Une liste d'attente par e-mail contredirait la
   promesse ; proposition : rien, ou un flux RSS / une page « Nouvelles » sans donnée personnelle. À trancher.
4. **Question** : garder « Envoyer un fichier » dans la barre et en §4.6 tant que le site crée des liens (décision
   du 14 décembre : ça passera dans l'app) ?
5. **Exactitude (moyenne), §4.2 et §4.5** : « 4 140 octets » est la taille de la trame actuelle ; si `SHC4`
   change la taille, le texte et la maquette doivent suivre (à relier au même vecteur de test).
6. **Question** : « Audit indépendant, prévu avant la sortie » : est-ce décidé ? Sinon écrire « prévu » seul.
7. **Question** : « Hébergé en France » sans centre de données (décision du 2 décembre) : suffisant, ou ajouter
   « sauvegardes dans l'Union européenne » dans le « i » une fois le fournisseur choisi ?
8. **Risque (faible)** : le fragment « Choisissez un pseudo » pourrait faire croire qu'on réserve un pseudo. Il dit
   « Rien n'est envoyé depuis cette page » et le bouton est désactivé ; le retirer si le doute persiste.
9. **Inutile (faible)** : la vue « Le serveur » garde l'alignement gauche/droite des bulles. C'est honnête (le
   serveur sait quelle connexion dépose chaque trame, conception §11), mais à dire dans le « i » si quelqu'un le
   relève.
10. **Automatisable** : la date « au 16 décembre 2026 » et la commande cosign peuvent être écrites au build
    (étiquette de version réelle à la place de `<version>`).
11. **Intégration** : à faire après validation, dans `web/src/routes/Home.svelte` et `web/src/routes/home/`
    (autres sessions en cours dessus), avec les textes dans `i18n/fr.ts`, puis anglais et espagnol (décision
    « Langues »), le composant « i » existant (`Tip.svelte`) et des tests de bout en bout (bascule, feuilles,
    mouvement réduit, sans JS).

## 10. Contrôles faits sur la maquette

- Captures (Playwright, Chromium, `deviceScaleFactor` 2) : iPhone 13 clair et sombre (premier écran et page
  entière) ; 1440 × 900 clair et sombre, premier écran puis un écran par section (la scène collante ne se voit
  pas sur une capture « page entière »). 20 fichiers PNG.
- Interactions vérifiées par script : bouton → vue du serveur ; bulle « i » ouverte et placée ; « dès lu »
  effacé ; minuteur « 1 jour » repris dans l'en-tête ; écho du pseudo ; mouvement réduit : titre visible d'emblée ;
  sans JS : titre visible ; aucune erreur de console.
- Inspecteur `design-taste-frontend` : 0 FAIL au lint du code. Au rendu, restent défendus : police à chasse fixe
  dans la vue du serveur (ce sont des octets bruts, c'est le propos) ; « peu d'images » (les seules images
  honnêtes d'un logiciel sont son interface ; aucune photo d'ambiance, aucune ressource tierce) ; couches
  cachées de la scène (états alternatifs, pas du texte du premier écran). Détecteur `impeccable` : Mona Sans
  signalée comme « police répandue » (c'est la police de la marque, gardée) ; le triangle « lecture » du vocal
  pris pour une bordure latérale (faux positif).
