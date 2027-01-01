import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/anneau.dart';
import 'package:shhgone/commun/barre.dart';
import 'package:shhgone/commun/composants.dart';
import 'package:shhgone/ecrans/ligne_discussion.dart';
import 'package:shhgone/theme/couleurs.dart';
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

  testWidgets("un Moment montre ce qui lui reste, du contour à l'écran ouvert", (t) async {
    final s = await ouvre(t);
    await onglet(t, 'Contacts');
    ContourTemps contour(String nom) => t
        .widgetList<CustomPaint>(find.descendant(of: find.bySemanticsLabel(nom), matching: find.byType(CustomPaint)))
        .map((w) => w.foregroundPainter)
        .whereType<ContourTemps>()
        .single;
    await t.pump(const Duration(milliseconds: 1200));
    final lina = contour('Moment de Lina, encore 2 jours'), sarah = contour('Moment de Sarah, encore 15 h');
    expect(lina.part, closeTo(.667, .01));
    expect(sarah.part, closeTo(.208, .01));
    final c = Th.lis(t.element(find.byType(BarreLogo).hitTestable()));
    expect((lina.couleur, sarah.couleur), (c.action, c.danger));
    expect(find.text('2\u00A0j'), findsOne);
    expect(find.text('15 h'), findsOne);
    await touche(t, 'Moment de Lina, encore 2 jours');
    expect(find.textContaining('il y a 1 jour, encore 2\u00A0j'), findsOne);
    t.state<NavigatorState>(find.byType(Navigator).first).pop();
    await pose(t);
    s.momentRegarde('lina', 'o1');
    s.momentRegarde('lina', 'o2');
    await pose(t);
    expect(contour('Moment de Lina, déjà vu, encore 2 jours').couleur, c.gris);
  });

  testWidgets("l'icône choisie en bas fait son geste une fois ; en mouvement réduit, rien", (t) async {
    for (final reduit in [false, true]) {
      if (reduit) {
        t.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
        addTearDown(t.platformDispatcher.clearAccessibilityFeaturesTestValue);
      }
      await ouvre(t);
      final icone = find.descendant(of: find.bySemanticsLabel('Carte'), matching: find.byType(Ic));
      double large() => MatrixUtils.transformRect(
        t.renderObject<RenderBox>(icone).getTransformTo(null),
        Offset.zero & const Size(26, 26),
      ).width;
      await t.tap(find.bySemanticsLabel('Carte'));
      await t.pump();
      await t.pump(const Duration(milliseconds: 60));
      expect(large(), reduit ? closeTo(26, .01) : lessThan(25));
      await t.pump(const Duration(milliseconds: 600));
      expect(large(), closeTo(26, .01));
    }
  });
}
