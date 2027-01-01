# L'app Shhgone (iPhone et Android)

Flutter, la même app sur les deux téléphones, sans aucune bibliothèque extérieure (ni `material` ni `cupertino`).
Elle reproduit la maquette `docs/conception/maquettes/lagon/`.

- `lib/modele/source.dart` : tout ce que les écrans lisent et demandent. Les
  écrans ne décident d'aucune règle de sécurité.
- `lib/essai/` : la même source jouée en mémoire, avec des gens inventés. Lancée par `lib/essai.dart` seulement ;
  `lib/main.dart`, la vraie app, parle au moteur.
- `lib/hote/` : la vraie source. `source_moteur.dart` traduit les vues du moteur pour les écrans ; `hote.dart` fait ses
  actions dans un isolat (`reseau.dart`, `gardes.dart`, `moteur.dart` pour la liaison C d'`engine/pont`) ;
  `plateforme.dart` : ce que fait le code natif ; `sans_moteur.dart` : ce qui n'est pas encore branché.
- `lib/theme/` : couleurs OKLCH et icônes tirées de la maquette (`python3 outils/icones.py`).
- `lib/commun/` : composants ; `lib/ecrans/` : un fichier par écran.

```sh
flutter pub get --enforce-lockfile
dart format lib test outils && flutter analyze && flutter test
flutter run -t lib/essai.dart                                              # sur un téléphone ou un émulateur
flutter test outils/captures_test.dart --dart-define=ou=/tmp/captures      # chaque écran en PNG, vraies polices
flutter build web --no-web-resources-cdn -t lib/essai.dart                 # page d'essai
```

Deux téléphones par le vrai serveur, sur Linux : `make test-hotes` à la racine.

Le moteur se construit avant l'app, puis elle démarre jusqu'au premier écran sur l'appareil donné :

```sh
outils/moteur.sh android        # ou ios, ou simulateur (sur un Mac)
outils/essai_android.sh <id>    # ou essai_iphone.sh ; `flutter devices`
```

GitHub fait les deux chaque nuit, sans signature (`.github/workflows/telephones.yml`). Ce que Gradle télécharge est épinglé par
empreinte dans `android/gradle/verification-metadata.xml`. Après un changement de version : lancer ce travail avec « empreintes »,
qui refuse ce qui a moins de 7 jours, et reprendre le fichier écrit dans son journal.

Passkeys : il faut aussi le domaine associé `webcredentials:shhgone.com` (iPhone) et l'empreinte de la clé de signature
(Android) dans `SHH_WEBAUTHN_ORIGINES_APPS`.

`web/` ne sert qu'à montrer les écrans : l'app ne sort que sur iPhone et Android.
