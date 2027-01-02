import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/anneau.dart';
import 'package:shhgone/commun/barre.dart';
import 'package:shhgone/commun/composants.dart';
import 'package:shhgone/commun/efface.dart';
import 'package:shhgone/ecrans/ligne_discussion.dart';
import 'package:shhgone/essai/paysage.dart';
import 'package:shhgone/modele/modele.dart';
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
    for (final o in const ['Contacts', 'Appels', 'Carte', 'Discussions']) {
      await onglet(t, o);
      expect(find.text('Pas de réseau').hitTestable(), findsOne, reason: o);
    }
    s.rangeCercles(const []);
    await onglet(t, 'Carte');
    expect(find.text('Pas de réseau').hitTestable(), findsOne);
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
    expect((lina.couleur, lina.opacite, sarah.couleur), (c.action, 1, c.action));
    expect(find.text('2 jours'), findsOne);
    expect(find.text('15 h'), findsOne);
    await touche(t, 'Moment de Lina, encore 2 jours');
    expect(find.textContaining('il y a 1 jour, encore 2 jours'), findsOne);
    t.state<NavigatorState>(find.byType(Navigator).first).pop();
    await pose(t);
    s.momentRegarde('lina', 'o1');
    s.momentRegarde('lina', 'o2');
    await pose(t);
    expect(contour('Moment de Lina, déjà vu, encore 2 jours').opacite, .5);
  });

  testWidgets("un Moment fini s'efface comme un message reçu, et les autres se rapprochent", (t) async {
    final s = await ouvre(t);
    await onglet(t, 'Contacts');
    double gauche() => t.getTopLeft(find.text('Le mien')).dx;
    final p = paysage;
    s.partageMoment(Photo(p), legende: '', instant: true, modifie: false);
    await pose(t);
    final lina = t.getTopLeft(find.text('Sarah').first).dx;
    expect(gauche(), lessThan(lina));
    s.avance(const Duration(hours: 49));
    await t.pump(const Duration(seconds: 1));
    await t.pump(const Duration(milliseconds: 200));
    expect(find.byType(Efface), findsNWidgets(2));
    expect(t.widget<Efface>(find.byType(Efface).first).sens, -1);
    expect(find.bySemanticsLabel(RegExp('^Moment de')), findsNothing);
    await pose(t);
    expect(find.byType(Efface), findsNothing);
    expect(find.text('Le mien'), findsOne);
    s.avance(s.vieMoment);
    await t.pump(const Duration(seconds: 1));
    await pose(t);
    await pose(t);
    expect(find.text('Le mien'), findsNothing);
  });

  testWidgets("un Moment qui finit pendant qu'on le regarde laisse la place au suivant, ou ferme la page", (t) async {
    final s = await ouvre(t);
    await onglet(t, 'Contacts');
    final m = s.moments.first.$2;
    await touche(t, find.bySemanticsLabel(RegExp('^Moment de')).first);
    expect(find.bySemanticsLabel(RegExp('^Moment 1 sur')), findsOne);
    final reste = m.first.fin.difference(s.maintenant);
    s.avance(reste + const Duration(days: 30));
    await t.pump(reste);
    await pose(t);
    expect(find.bySemanticsLabel(RegExp(r'^Moment \d sur')), findsNothing);
  });

  testWidgets('aucun nombre ne se pose sur une icône', (t) async {
    for (final taille in [etroit, moyen]) {
      for (final texte in [1.0, 1.5]) {
        for (final p in _pages) {
          await ouvre(t, taille: taille, texte: texte);
          await ecrans[p]!(t);
          final ronds = find.byType(Nombre).hitTestable();
          final icones = [for (final e in find.byType(Ic).hitTestable().evaluate()) _place(e)];
          for (final e in ronds.evaluate()) {
            for (final i in icones) {
              final x = _place(e).deflate(.6).intersect(i);
              expect(x.width > 0 && x.height > 0, isFalse, reason: '$p $taille $texte ${e.widget}');
            }
          }
        }
      }
    }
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

Rect _place(Element e) {
  final b = e.renderObject! as RenderBox;
  return b.localToGlobal(Offset.zero) & b.size;
}
