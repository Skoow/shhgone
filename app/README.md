# L'app Shhgone (iPhone et Android)

Flutter, la même app sur les deux téléphones, sans aucune bibliothèque extérieure (ni `material` ni `cupertino`).
Elle reproduit la maquette `docs/conception/maquettes/lagon/`.

- `lib/modele/source.dart` : tout ce que les écrans lisent et demandent. Le pont vers le moteur Rust l'implémentera ; les
  écrans ne décident d'aucune règle de sécurité.
- `lib/essai/` : la même source jouée en mémoire, avec des gens inventés. Lancée par `lib/essai.dart` seulement ;
  `lib/main.dart`, la vraie app, ne s'ouvre pas encore au-delà du logo.
- `lib/theme/` : couleurs OKLCH et icônes tirées de la maquette (`python3 outils/icones.py`).
- `lib/commun/` : composants ; `lib/ecrans/` : un fichier par écran.

```sh
flutter pub get --enforce-lockfile
dart format lib test outils && flutter analyze && flutter test
flutter run -t lib/essai.dart                                              # sur un téléphone ou un émulateur
flutter test outils/captures_test.dart --dart-define=ou=/tmp/captures      # chaque écran en PNG, vraies polices
flutter build web --no-web-resources-cdn -t lib/essai.dart                 # page d'essai
```

`web/` ne sert qu'à montrer les écrans : l'app ne sort que sur iPhone et Android.
