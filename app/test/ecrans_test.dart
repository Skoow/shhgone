import 'package:flutter_test/flutter_test.dart';

import 'ecrans.dart';
import 'outils.dart';

/// Chaque écran s'affiche sans débordement ni erreur : jour et nuit, deux tailles, texte ordinaire et agrandi.
void main() {
  setUpAll(polices);
  for (final MapEntry(key: nom, value: va) in ecrans.entries) {
    testWidgets(nom, (t) async {
      for (final taille in [moyen, etroit]) {
        for (final (nuit, texte) in [(false, 1.0), (true, 1.0), (false, 1.5)]) {
          await ouvre(t, taille: taille, nuit: nuit, texte: texte);
          await va(t);
          expect(t.takeException(), isNull, reason: '$nom, $taille, nuit $nuit, texte $texte');
        }
      }
    });
  }
}
