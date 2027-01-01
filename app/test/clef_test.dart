import 'package:flutter/services.dart';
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

  test('chaque signe proposé pour une catégorie est dessiné par nous', () {
    for (final e in signesCategorie) {
      expect(tousEmojis, contains(e));
    }
  });
}
