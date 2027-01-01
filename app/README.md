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

La bibliothèque du moteur se construit avant l'app (commandes pas encore essayées, faute de SDK Android et de Mac) :

```sh
cd engine
cargo build --release --locked -p shhdrop-pont --target aarch64-linux-android   # .so dans app/android/app/src/main/jniLibs/arm64-v8a/
cargo build --release --locked -p shhdrop-pont --target aarch64-apple-ios       # .a liée à Runner par -force_load
```

Passkeys : il faut aussi le domaine associé `webcredentials:shhgone.com` (iPhone) et l'empreinte de la clé de signature
(Android) dans `SHH_WEBAUTHN_ORIGINES_APPS`.

`web/` ne sert qu'à montrer les écrans : l'app ne sort que sur iPhone et Android.
