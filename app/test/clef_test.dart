import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:shhgone/commun/emoji.dart';
import 'package:shhgone/ecrans/categories.dart';
import 'package:shhgone/ecrans/clef.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('la clé de récupération se copie comme un secret, jamais par le presse-papiers ordinaire', (t) async {
    final secrets = <Object?>[], ordinaires = <Object?>[], m = t.binding.defaultBinaryMessenger;
    m
      ..setMockMethodCallHandler(const MethodChannel('shhgone/copie'), (a) async {
        secrets.add(a.arguments);
        return null;
      })
      ..setMockMethodCallHandler(SystemChannels.platform, (a) async {
        if (a.method == 'Clipboard.setData') ordinaires.add(a.arguments);
        return null;
      });
    await ouvre(t);
    montreClef(contexte(t), 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH');
    await pose(t);
    await touche(t, 'Copier');
    expect(secrets, ['AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH']);
    expect(ordinaires, isEmpty);
  });

  testWidgets('copiée, il ne reste que Suivant ; puis un groupe se retape avant de finir', (t) async {
    const clef = 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-1000';
    await ouvre(t);
    var finie = false;
    montreClef(contexte(t), clef).then((_) => finie = true);
    await pose(t);
    expect(find.text('Fermer'), findsNothing);
    await t.binding.handlePopRoute();
    await t.tapAt(const Offset(20, 60));
    await pose(t);
    await touche(t, 'Copier');
    expect(find.text('Copier'), findsNothing);
    expect(find.text("Je l'ai gardée"), findsNothing);

    await touche(t, 'Suivant');
    expect(find.text('AAAA'), findsNothing);
    await touche(t, 'Précédent');
    expect(find.text('AAAA'), findsOne);
    await touche(t, 'Suivant');

    final n = int.parse(t.widget<Text>(find.textContaining(RegExp(r'^Retaper le groupe \d$'))).data!.substring(18));
    final champ = find.byType(EditableText).last;
    await t.enterText(champ, 'ZZZZ');
    await pose(t);
    await touche(t, 'Continuer');
    expect(find.text('Ce groupe ne correspond pas'), findsOne);
    expect(finie, isFalse);
    // Le O et le I ne sont pas dans une clé : lus 0 et 1, comme par le moteur.
    await t.enterText(champ, clef.split('-')[n - 1].toLowerCase().replaceAll('0', 'o').replaceAll('1', 'i'));
    await pose(t);
    await touche(t, 'Continuer');
    expect(finie, isTrue);
  });

  testWidgets("clé changée : la réponse perdue se dit, le refus aussi", (t) async {
    final s = await ouvre(t);
    Future<void> change() async {
      changeClef(contexte(t));
      await pose(t);
      await touche(t, 'Changer');
      await pose(t);
    }

    s.perdue = true;
    await change();
    expect(find.textContaining("Garder aussi l'ancienne clé"), findsOne);
    await gardeClef(t);
    s.perdue = false;
    await change();
    expect(find.textContaining("Garder aussi l'ancienne clé"), findsNothing);
    await gardeClef(t);
    s.refuse = true;
    await change();
    expect(find.text('K7QF'), findsNothing);
    expect(find.text("La clé n'a pas changé"), findsOne);
  });

  test('chaque signe proposé pour une catégorie est dessiné par nous', () {
    for (final e in signesCategorie) {
      expect(tousEmojis, contains(e));
    }
  });
}
