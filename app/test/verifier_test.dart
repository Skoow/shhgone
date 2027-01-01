import 'package:flutter_test/flutter_test.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('« Identité vérifiée » ne se dit que si la source a vraiment vérifié', (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Papa');
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
    Future<void> reconnais() async {
      await touche(t, find.textContaining("C'est bien "));
      await touche(t, find.text("On s'est parlé"));
    }

    s.refuse = true;
    await reconnais();
    expect(find.text('Identité vérifiée'), findsNothing);
    expect(find.textContaining('Pas vérifiée'), findsOneWidget);
    await t.pump(const Duration(seconds: 10));
    await pose(t);

    s.refuse = false;
    await reconnais();
    expect(find.text('Identité vérifiée'), findsOneWidget);
    await t.pump(const Duration(seconds: 10));
  });
}
