import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/barre.dart';
import 'package:shhgone/commun/composants.dart';

import 'ecrans.dart';
import 'outils.dart';

const _pages = ['discussions', 'contacts', 'appels', 'carte'];

void main() {
  setUpAll(polices);

  testWidgets('une seule barre, à la même place sur les quatre pages, sans verre dans le verre', (t) async {
    for (final taille in [etroit, moyen]) {
      final places = <Rect>{};
      for (final p in _pages) {
        await ouvre(t, taille: taille);
        await ecrans[p]!(t);
        final barre = find.byType(BarreLogo).hitTestable();
        expect(barre, findsOne, reason: p);
        final r = t.getRect(find.descendant(of: barre, matching: find.byType(Verre)));
        places.add(r);
        expect(r.height, BarreLogo.haut);
        for (final f in find.descendant(of: barre, matching: find.byType(Touche)).evaluate()) {
          final b = f.renderObject! as RenderBox, x = b.localToGlobal(Offset.zero) & b.size;
          expect(r.left <= x.left && x.right <= r.right || p == 'carte', isTrue, reason: '$p $taille ${f.widget}');
        }
      }
      expect(places, hasLength(1));
    }
  });

  testWidgets('le logo dit le réseau, et la ligne des discussions aussi', (t) async {
    final s = await ouvre(t);
    expect(find.bySemanticsLabel('Shhgone, en ligne'), findsOne);
    expect(find.text('Pas de réseau'), findsNothing);
    s.coupeReseau(true);
    await pose(t);
    expect(find.bySemanticsLabel('Shhgone, hors réseau'), findsOne);
    expect(find.text('Pas de réseau'), findsOne);
    s.coupeReseau(false);
    await pose(t);
    expect(find.text('Pas de réseau'), findsNothing);
  });

  testWidgets('le grand logo reste au centre quand la page défile', (t) async {
    await ouvre(t);
    final l = find.byType(FondLogo), avant = t.getCenter(l);
    await t.dragFrom(const Offset(195, 600), const Offset(0, -200));
    await pose(t);
    expect(t.getCenter(l), avant);
    expect(avant, Offset(moyen.width / 2, moyen.height / 2));
  });
}
