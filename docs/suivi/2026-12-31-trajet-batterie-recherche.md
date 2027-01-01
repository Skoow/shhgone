# Trajet, batterie, mode recherche — compte rendu

31 décembre 2026. Demande du propriétaire : rendre le suivi de trajet le plus optimal, sobre en batterie et sûr
possible ; regarder ce que font les vraies apps ; dire ce qui est possible et ce qui ne l'est pas. Ce fichier est un
compte rendu, pas une décision : rien n'est codé tant que le propriétaire n'a pas tranché. Les points chiffrés viennent
du web (liens en bas) ; ils sont à revérifier sur de vrais téléphones.

## 1. Le point le plus important d'abord : la loi et les magasins

Un suivi **« contre son gré »** (à l'insu de la personne) est **interdit** et nous ne pouvons pas le construire :

- **Loi française, article 226-1 du Code pénal** : capter « la localisation en temps réel ou en différé d'une personne
  sans le consentement de celle-ci » est puni d'**un an de prison et 45 000 €**, et de **deux ans et 60 000 €** si
  l'auteur est conjoint, concubin, partenaire de PACS **ou ex**. La tentative est punie pareil (226-5). Pour la
  localisation, il n'y a **aucune présomption de consentement** : il faut un accord réel.
- **Google Play** interdit les « stalkerware ». Seules les apps de **surveillance familiale**, sans tromperie, avec
  **notification visible** du suivi, sont tolérées. Une app qui cache le suivi est retirée.
- **Apple** : même esprit (règles App Store, consentement et transparence).

Conséquence pour nous : la position se partage **toujours avec le consentement** de la personne suivie, elle **sait
en permanence** qu'elle partage (c'est elle qui l'a activé), et elle peut **arrêter quand elle veut**. C'est de la
**famille qui se partage sa position**, jamais de l'espionnage. Le « mode recherche sans notification pendant la
recherche » (point 4) n'est acceptable que parce que la personne l'a **autorisé à l'avance** et qu'elle est **prévenue
après** ; même ainsi, c'est à faire **valider par un juriste** avant d'écrire une ligne.

À corriger dans le vocabulaire : on ne dit plus « suivre quelqu'un contre son gré », on dit « retrouver un proche qui
partage sa position et qui est peut-être en danger ».

## 2. Ce que font les vraies apps (Life360, Find My)

- **Life360** annonce environ **10 % de batterie en moins sur 24 h**, surtout **en voiture** (il allume le GPS précis
  pour l'historique de conduite). Au repos, il **ne garde pas le GPS allumé** : un algorithme décide quand réveiller le
  téléphone. Il combine **géorepérage** (geofence), **position fusionnée** (réseau + Wi-Fi + GPS) et **reconnaissance
  d'activité** (immobile, à pied, en voiture) pour n'allumer le GPS précis que quand c'est utile. Il est passé à
  l'**API Transition** de Google (début/fin de trajet) parce qu'elle est plus juste et moins gourmande que l'activité
  brute.
- **Find My (Apple)** : la position d'un iPhone est très sobre parce qu'elle s'appuie surtout sur **réseau/Wi-Fi** et
  ne monte en précision que sur demande ; les AirTags passent par le **réseau trouvé** d'autres iPhone (pas notre cas).
- **Leçon** : la batterie ne se dépense pas sur « envoyer une position », elle se dépense sur **le GPS précis allumé en
  continu** et sur **les réveils radio fréquents**. Donc : GPS précis seulement quand quelqu'un regarde ou en danger ;
  sinon, position grossière réseau/Wi-Fi ; et on **groupe** les envois.

## 3. Notre dessin sobre (proposition, à valider)

Trois niveaux, du plus sobre au plus gourmand. L'idée du propriétaire est la bonne : séparer **la position en direct**
(juste un point) du **trajet** (gardé en local) et du **mode recherche** (rapide, rare).

### a) Position en direct — sobre, par défaut
- **Juste un point.** Tant que **personne ne regarde**, le téléphone n'allume pas le GPS précis : il suit les
  **changements importants** (iOS `significant-change`, ~500 m, presque gratuit car fondé sur les antennes) et la
  **reconnaissance d'activité** pour savoir s'il bouge.
- **Quand un proche ouvre la carte**, et seulement là, la position passe en **précis** le temps qu'il regarde, puis
  revient au mode sobre. Coût proche de zéro quand personne ne regarde.
- iOS : `desiredAccuracy` au plus bas qui suffit, `distanceFilter` large, `pausesLocationUpdatesAutomatically`,
  `allowsBackgroundLocationUpdates`. Android : `FusedLocationProvider`, `PRIORITY_BALANCED_POWER` au repos, service de
  premier plan de type `location` **obligatoire** avec sa **notification visible** (règle Android 14), qui sert aussi la
  transparence voulue par la loi.

### b) Revoir le trajet — gardé en local, c'est l'idée du propriétaire
- Le téléphone **suivi** enregistre son chemin **en local**, chiffré, au fil de l'eau, en profitant des positions déjà
  prises pour (a) — **pas de GPS en plus**. Il garde **72 h** glissantes.
- Il ne **téléverse pas** un flux continu : il **groupe** les points chiffrés et les envoie par paquets (toutes les
  15 min environ en mouvement, rien à l'arrêt, tout de suite si un proche regarde ; DEC D42-262), ce qui réduit les réveils radio — **moins de batterie**, le but demandé par le propriétaire.
- Le proche qui veut « revoir le trajet » **récupère** ces points chiffrés depuis le serveur (qui ne les lit pas) et
  les rejoue **sur son propre téléphone**. Les données notées par le téléphone suivi (heure, batterie, réseau,
  précision, boussole) voyagent avec les points.

### c) Mode recherche — rapide, borné, rare
- Position **toutes les 2 s**, heure **à la seconde**, GPS **précis** : gourmand, donc **1 h au plus**, **arrêt seul**,
  et **ralenti sous 15 %** de batterie de la personne suivie (pour ne pas l'achever).
- **Pas de notification pendant** la recherche (sinon elle perd son sens en cas de danger), mais **consentement donné à
  l'avance** (réglage « Me localiser en urgence ») et **personne prévenue après**. **À valider par un juriste.**
- Pas d'activation à distance « magique » : la personne a coché, dans son app, qui peut la chercher. Rien ne s'active
  sans ce réglage préalable.

## 4. Les derniers mètres (20–30 m) — oui, possible, avec des limites

Pour s'approcher tout près de la personne :

- **Téléphones récents (puce UWB)** : `Nearby Interaction` (Apple) et le module `Ranging` d'Android donnent
  **direction + distance au pas près**. **Limites** : seulement **app ouverte au premier plan** (arrière-plan = permission
  spéciale), seulement sur **iPhone 11+ / Apple Watch** et Android équipés, et l'**interopérabilité iPhone ↔ Android**
  n'existe que depuis **Android 16** avec une mise en œuvre sur mesure — donc **pas garantie** partout.
- **Sinon, Bluetooth** : la **force du signal** dit « tu te rapproches / tu t'éloignes », pas la direction. Murs et
  poches faussent la distance : **approximatif**.
- **Dessin fait** dans la maquette : écran « Tout près » avec distance, « tourne à droite/gauche / tout droit », et un
  repli Bluetooth « plus chaud / plus froid ». Honnête sur l'imprécision.

## 5. Précision affichée — fait

À chaque point, le téléphone suivi donne un **rayon en mètres** (le cercle autour de la photo = « elle est quelque part
dedans »). Affiché partout : panneau (« à 6 m près »), étapes, recherche. Plus large dedans (bâtiment) et en train. C'est
la **vraie** précision rendue par le système, pas une invention.

## 6. Batterie affichée — précision honnête

- **iPhone** : depuis iOS 17, `batteryLevel` est **arrondi à 5 %** (100 → 95 → 90…) ; Apple dit que c'est voulu et
  qu'**on ne peut pas** obtenir plus fin. Donc sur iPhone, « 59 % » peut vouloir dire « entre 57 et 62 % ».
- **Android** : 1 % possible.
- Dessin : on affiche la valeur rendue par le téléphone de la personne, avec son nom à côté (« 59 % Papa »). On
  pourrait ajouter un petit « i » disant « à 5 % près sur iPhone ». À faire quand on branchera les vraies données.

## 7. Ce qui n'est PAS possible (limites honnêtes)

- **iPhone, app fermée de force** : on ne peut pas garantir de la réveiller. Les **changements importants** peuvent la
  relancer, mais pas un flux continu. Donc si la personne **ferme l'app de force**, le suivi s'arrête jusqu'à sa
  réouverture (c'est aussi ce que la loi veut : elle garde la main).
- **Android, app arrêtée de force** : le service de premier plan est tué, rien ne le relance tant qu'elle ne rouvre pas.
- **Batterie iPhone** : 5 % de résolution, pas mieux.
- **UWB entre marques** : pas garanti (voir point 4).
- **Boussole** : dit où est **tourné le téléphone**, pas le regard ; en poche ou posé, elle ne dit rien.
- Aucune de ces limites ne doit être cachée : elles sont écrites dans les écrans « i ».

## 8. Failles et défauts — recherche en cours

- **Appels, état différent des deux côtés** (déjà au suivi) : si l'app est **tuée juste après avoir décroché**, un côté
  se croit en appel, l'autre non. Reproduit (`croises.rs`, `hasard`, mode 5, graines 1051, 2015, 2021 ; modes 1-2,
  graines 2028, 2122, 2130). **Cause pas encore trouvée, pas corrigé.** À faire.
- **QR d'une minute** (codé aujourd'hui) : relecture de sécurité ciblée faite (secret jamais au serveur, comparaison en
  temps constant, bornes mémoire, rotation correcte). **Aucune faille grave** : un ancien QR photographié n'ouvre pas
  une demande sur un compte introuvable (l'invariant tient).
  - **Défaut moyen trouvé et corrigé** : le badge « vérifié » était accordé pour tout QR encore dans la fenêtre de dix
    affichés, sans borne de temps. Sur un **compte trouvable**, une photo d'un QR vieux de plus de deux minutes pouvait
    donc obtenir un faux « vérifié » (jusqu'à dix rotations). Corrigé : les QR affichés gardés pour la preuve sont
    maintenant **bornés à deux minutes** (comme la validité serveur). Au-delà, la demande arrive mais sans « vérifié ».
    Test ajouté (`contacts.rs`, `badge_verifie_seulement_si_scan_recent`), qui échouait avant.
  - **Limite mineure assumée** : si deux appareils d'un même compte affichent un QR en même temps et le scannent tous
    deux, l'un des deux dépôts peut arriver sans badge « vérifié » (il arrive quand même). Rare ; pas de complexité
    ajoutée pour ce cas, limite écrite ici honnêtement.
- Suite complète verte aujourd'hui (moteur 1254, serveur, site, e2e ; CI du push verte, job navigateur à lancer la nuit).

## 9. Dans le fichier GitHub : écrit, pas encore fait ni discuté ensemble

Choisi dans `docs/suivi/reste-a-faire.md`, à décider ensemble :

- **Changement de téléphone, limite de fond (D42-228)** : au retour, le nouveau téléphone remplace les lecteurs par son
  jeton, mais tous les jetons viennent de `S_conv`, que l'**ancien** téléphone connaît : une app modifiée pourrait les
  recalculer. Les laissez-passer d'une heure ferment l'accès ; aller plus loin demande une boîte neuve. **À trancher.**
- **Bloquant avant la sortie (D42-190)** : une clé par téléphone dans la puce sécurisée (jamais dans le coffre), nom en
  vert lié aux deux clés, message protégé scellé pour la clé du visage, essais sur vrais téléphones.
- **Deux pré-défauts des groupes** : `Recollage4` (quatre débuts bidon peuvent chasser le message d'un autre) et
  l'invitation d'un groupe de 200 (~557 Ko) qui dépasse `MAX_MLS`. À régler **avant** d'ouvrir les groupes.
- **Démo GitHub Pages à dépublier** (réglages du dépôt) : elle montre encore l'**ancien service**.
- **Juridique** : décret 2021-1362 (promesse sur l'adresse IP), textes de l'app `[À CONFIRMER]`, registre/AIPD à refaire
  pour l'app, droit d'accès (`GET /api/account/export`) à garder ou non.
- **5 exceptions d'audit Rust** à revoir **avant le 15 janvier 2027**.
- **Décisions en attente** : dire publiquement que le serveur peut deviner des membres communs entre groupes ? Limite de
  taille de fichier plus basse dans les grands groupes ? « Hors ligne » après 7 jours ? Phrase trop forte de la page 1.

## Sources (web, à revérifier)

- [Article 226-1 — localisation sans consentement (cabinet d'avocats)](https://kohenavocats.fr/2026/09/26/airtag-traceur-gps-ex-geolocalisation-clandestine-plainte-cnil-reparation-2026/)
- [AirTag : peines 1 an / 2 ans conjoint](https://www.jechange.fr/telecom/mobile/news/airtag-inconnu-sac-voiture-1-an-prison-2-ans-conjoint)
- [Google Play — stalkerware](https://support.google.com/googleplay/android-developer/answer/10065487)
- [Life360 et la batterie](https://support.life360.com/hc/en-us/articles/23053716563223-Life360-and-Battery-Usage)
- [Life360 — l'app draine-t-elle la batterie](https://www.life360.com/blog/does-life360-drain-phone-battery)
- [Apple — iOS 17 batteryLevel arrondi (forum développeurs)](https://developer.apple.com/forums/thread/732903)
- [Apple — Nearby Interaction, trouver des appareils avec précision](https://developer.apple.com/documentation/nearbyinteraction/finding-devices-with-precision)
- [Android — Ranging (UWB, interop iOS)](https://developer.android.com/develop/connectivity/ranging)
- [Apple — accéder à la position efficacement](https://developer.apple.com/documentation/xcode/accessing-the-device-s-location-efficiently)
- [Android 14 — service de premier plan de type location](https://developer.android.com/about/versions/14/changes/fgs-types-required)
