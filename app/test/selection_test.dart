import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

/// Ce qui part dans le presse-papiers.
List<String> copies(WidgetTester t) {
  final l = <String>[];
  t.binding.defaultBinaryMessenger
    ..setMockMethodCallHandler(const MethodChannel('shhgone/copie'), (a) async {
      l.add(a.arguments as String);
      return null;
    })
    ..setMockMethodCallHandler(SystemChannels.platform, (a) async {
      if (a.method == 'Clipboard.setData') l.add('ordinaire : ${(a.arguments as Map)['text']}');
      return null;
    });
  return l;
}

void main() {
  setUpAll(polices);
  const code = 'Le code de la porte\u202f: 4817';

  testWidgets('deux touchers choisissent un mot, et Copier ne prend que lui', (t) async {
    final l = copies(t);
    await ouvre(t);
    await discussion(t, 'Lina');
    await tape(t, mot(t, code, '4817'), 2);
    await touche(t, 'Copier la sélection');
    expect(l, ['4817']);
    expect(find.text('Copié'), findsOne);
    expect(find.bySemanticsLabel('Copier la sélection'), findsNothing);
  });

  testWidgets('trois touchers prennent tout, avec les vrais espaces ; toucher ailleurs annule', (t) async {
    final l = copies(t);
    await ouvre(t);
    await discussion(t, 'Lina');
    await tape(t, mot(t, code, 'porte'), 3);
    await touche(t, 'Copier la sélection');
    expect(l, ['Le code de la porte : 4817']);
    await tape(t, mot(t, code, 'porte'), 2);
    expect(find.bySemanticsLabel('Copier la sélection'), findsOne);
    await t.tapAt(const Offset(200, 20));
    await pose(t);
    expect(find.bySemanticsLabel('Copier la sélection'), findsNothing);
  });

  testWidgets('un bout se tire, et passe de l’autre côté', (t) async {
    final l = copies(t);
    await ouvre(t);
    await discussion(t, 'Lina');
    await tape(t, mot(t, code, 'porte'), 2);
    final fin = mot(t, code, 'porte') + Offset((mot(t, code, 'porte') - mot(t, code, 'p')).dx, 0);
    final g = await t.startGesture(fin);
    await g.moveTo(mot(t, code, '7') + const Offset(0, 14));
    await g.up();
    await pose(t);
    await touche(t, 'Copier la sélection');
    expect(l, ['porte : 4817']);

    await tape(t, mot(t, code, 'porte'), 2);
    final h = await t.startGesture(fin);
    await h.moveTo(mot(t, code, 'code') + const Offset(0, 14));
    await h.up();
    await pose(t);
    await touche(t, 'Copier la sélection');
    expect(l.last, endsWith('de la p'));
  });

  testWidgets('choisir des messages : revus en petit, puis supprimés', (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Lina');
    await menu(t, 'Parfait, merci\u202f!');
    await touche(t, find.text('Choisir'));
    expect(find.text('1 choisi'), findsOne);
    expect(find.byType(EditableText), findsNothing);
    final n = s.messages('lina').length;
    await touche(t, find.text(code, findRichText: true));
    expect(find.text('2 choisis'), findsOne);
    await touche(t, 'Supprimer');
    expect(find.text('Supprimer 2 messages\u202f?'), findsOne);
    await touche(t, find.text('Pour les deux'));
    expect(s.messages('lina'), hasLength(n - 2));
    expect(find.byType(EditableText), findsOne);
  });

  testWidgets('transférer vers quelqu’un d’autre, sans le nom privé d’un vocal', (t) async {
    final s = await ouvre(t);
    s.nomme('lina', s.messages('lina').firstWhere((m) => m.contenu is Vocal).id, 'Gare');
    await discussion(t, 'Lina');
    await menu(t, code);
    await touche(t, find.text('Choisir'));
    await touche(t, find.text('Gare'));
    await touche(t, 'Transférer');
    expect(find.text('@lina').hitTestable(), findsNothing);
    await touche(t, find.text('Noé').hitTestable());
    final l = s.messages('noe').skip(2).map((m) => m.contenu).toList();
    expect((l[0] as Vocal).nom, '');
    expect((l[1] as Texte).texte, 'Le code de la porte : 4817');
    expect(find.bySemanticsLabel(RegExp('^Noé.*voir la fiche')), findsOne);
  });

  testWidgets('une photo à vue unique se supprime, mais ne se transfère pas', (t) async {
    await ouvre(t);
    await discussion(t, 'Awa');
    await t.longPress(find.text('À voir une seule fois').last);
    await pose(t);
    await touche(t, find.text('Choisir'));
    await touche(t, 'Transférer');
    expect(find.text('Transférer à'), findsNothing);
  });
}
