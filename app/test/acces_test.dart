import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  // Mouvement réduit, lecteur d'écran et contraste fort ensemble.
  for (final MapEntry(key: nom, value: va) in ecrans.entries) {
    testWidgets("lecteur d'écran : $nom", (t) async {
      t.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(
        disableAnimations: true,
        accessibleNavigation: true,
        highContrast: true,
      );
      addTearDown(t.platformDispatcher.clearAccessibilityFeaturesTestValue);
      await ouvre(t);
      await va(t);
      expect(t.takeException(), isNull);
      final h = t.ensureSemantics();
      await expectLater(t, meetsGuideline(labeledTapTargetGuideline));
      h.dispose();
      // Un minuteur oublié ferait échouer l'essai ici.
      await t.pumpWidget(const SizedBox());
      await t.pump(const Duration(seconds: 1));
      expect(t.takeException(), isNull);
    });
  }

  for (final nom in [
    'moments',
    'nouveau',
    'ajouter',
    'moncompte',
    'lacconv',
    'enrlit',
    'grosintrouvable',
    'clesperdues',
    'guide2',
  ]) {
    testWidgets('texte deux fois plus grand, écran étroit : $nom', (t) async {
      await ouvre(t, taille: etroit, texte: 2);
      await ecrans[nom]!(t);
      expect(t.takeException(), isNull);
    });
  }

  testWidgets('sans réseau, le code du téléphone dit pourquoi il manque, puis revient', (t) async {
    final s = await ouvre(t);
    await reglage(t, 'Mes données');
    s.refuse = true;
    await touche(t, find.text('Changer de téléphone'));
    expect(find.text('Pas de réseau'), findsOne);
    expect(find.textContaining('Encore'), findsNothing);
    s.refuse = false;
    await t.pump(const Duration(seconds: 5));
    await pose(t);
    expect(find.textContaining('Encore'), findsOne);
  });
}
