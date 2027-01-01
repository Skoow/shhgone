import 'dart:ui' as ui;

import 'package:flutter_test/flutter_test.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('la photo cadrée est un carré plein de 512, et rien ne change si on ferme', (t) async {
    final s = await ouvre(t);
    await ecrans['cadrer']!(t);
    await touche(t, 'Fermer');
    expect(s.moi.photo, isNull);

    await touche(t, 'Changer ma photo');
    await calcule(t);
    final milieu = t.getCenter(find.bySemanticsLabel('Cadrer la photo'));
    await t.tapAt(milieu);
    await t.pump(const Duration(milliseconds: 80));
    await t.tapAt(milieu);
    await pose(t);
    // Tirée bien trop loin, elle s'arrête au bord.
    await t.dragFrom(milieu, const Offset(150, 3000));
    await pose(t);
    await touche(t, 'Utiliser cette photo');
    await calcule(t);
    expect(find.text('Utiliser cette photo'), findsNothing);
    await t.runAsync(() async {
      final i = (await (await ui.instantiateImageCodec(s.moi.photo!)).getNextFrame()).image;
      expect((i.width, i.height), (512, 512));
      final o = (await i.toByteData())!;
      for (final p in [0, 511, 511 * 512, 512 * 512 - 1]) {
        expect(o.getUint8(p * 4 + 3), greaterThan(250));
      }
    });
  });
}
