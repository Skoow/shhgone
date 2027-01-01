import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/barre.dart';
import 'package:shhgone/commun/composants.dart';
import 'package:shhgone/ecrans/ligne_discussion.dart';
import 'package:shhgone/theme/icones.dart';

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

  testWidgets('quand le réseau revient, le logo se redessine une fois ; en mouvement réduit, rien', (t) async {
    Logo logo() => t.widget(find.descendant(of: find.byType(BarreLogo), matching: find.byType(Logo)));
    const vert = Color(0xFF1FAF73), rouge = Color(0xFFE5484D);
    for (final reduit in [false, true]) {
      if (reduit) {
        t.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
        addTearDown(t.platformDispatcher.clearAccessibilityFeaturesTestValue);
      }
      final s = await ouvre(t);
      expect((logo().part, logo().point), (1, vert));
      s.coupeReseau(true);
      await pose(t);
      expect((logo().part, logo().point), (1, rouge));
      s.coupeReseau(false);
      await t.pump();
      await t.pump(const Duration(milliseconds: 100));
      expect(logo().part, reduit ? 1 : inExclusiveRange(0, 1));
      expect(logo().point, reduit ? vert : rouge);
      await t.pump(const Duration(milliseconds: 1300));
      expect((logo().part, logo().point), (1, vert));
    }
  });

  testWidgets('non lue ou lue, une discussion prend la même place', (t) async {
    await ouvre(t);
    final l = find.byType(LigneDiscussion);
    final lignes = {for (final e in l.evaluate()) (e.widget as LigneDiscussion).d.nonLus > 0: e.size};
    expect(lignes.keys, unorderedEquals([true, false]));
    expect(lignes[true], lignes[false]);
    double poids(Finder f) => t.widget<Text>(f).style!.fontVariations!.first.value;
    expect(poids(find.text('Lina').first), greaterThan(poids(find.text('Noé').first)));
  });
}
