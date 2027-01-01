import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('écrire à une personne hors contacts depuis un Moment envoie une demande', (t) async {
    final s = await ouvre(t);
    await ecrans['momecrire']!(t);
    await t.enterText(find.byType(EditableText).last, 'On était au lac ' * 20);
    await pose(t);
    expect(find.text('200/200'), findsOne);
    await touche(t, 'Envoyer la demande');
    expect(s.demandee('ines24'), isTrue);
    expect(s.discussion('ines24'), isNull);
    expect(find.text('Écrire'), findsNothing);
  });
}
