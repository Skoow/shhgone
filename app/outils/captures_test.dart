import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';

import '../test/ecrans.dart';
import '../test/outils.dart';

/// Rend chaque écran en PNG avec les vraies polices, à regarder à côté de la maquette :
///   flutter test outils/captures_test.dart --dart-define=ou=/tmp/captures [--dart-define=quoi=reglages,appels] [--dart-define=large=320] [--dart-define=texte=150]
void main() {
  const ou = String.fromEnvironment('ou'), quoi = String.fromEnvironment('quoi');
  const large = int.fromEnvironment('large'), texte = int.fromEnvironment('texte', defaultValue: 100);
  setUpAll(polices);
  for (final MapEntry(key: nom, value: va) in ecrans.entries) {
    if (ou.isEmpty || (quoi.isNotEmpty && !quoi.split(',').contains(nom))) continue;
    testWidgets(nom, (t) async {
      debugDisableShadows = false;
      for (final nuit in [false, true]) {
        await ouvre(
          t,
          taille: large > 0 ? Size(large * 1.0, large <= 360 ? 640 : 844) : maquette,
          nuit: nuit,
          texte: texte / 100,
          densite: 2,
        );
        await va(t);
        await capture(t, '$ou/$nom${nuit ? '-nuit' : ''}.png');
      }
      debugDisableShadows = true;
    });
  }
}
