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

const _pages = ['discussions', 'moments', 'appels', 'carte'];

void main() {
  setUpAll(polices);

  testWidgets('le même en-tête, à la même place sur les quatre onglets', (t) async {
    for (final taille in [etroit, moyen]) {
      for (final texte in [1.0, 1.5]) {
        final places = <Rect>{};
        for (final p in _pages) {
          await ouvre(t, taille: taille, texte: texte);
          await ecrans[p]!(t);
          final tete = find.byType(EnTeteOnglet);
          places.add(t.getRect(tete));
          for (final f in find.descendant(of: tete, matching: find.byType(Touche)).evaluate()) {
            final b = _place(f);
            expect(b.left >= 15 && b.right <= taille.width - 15, isTrue, reason: '$p $taille ${f.widget}');
          }
        }
        expect(places, hasLength(1));
      }
    }
  });

  testWidgets('hors réseau, chaque onglet le dit', (t) async {
    final s = await ouvre(t);
    expect(find.text('Pas de réseau'), findsNothing);
    s.coupeReseau(true);
    await pose(t);
    for (final o in const ['Moments', 'Appels', 'Carte', 'Discussions']) {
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

  testWidgets('la loupe prend toute la ligne, et se referme vide', (t) async {
    await ouvre(t);
    expect(find.byType(EditableText), findsNothing);
    await touche(t, 'Rechercher');
    expect(find.bySemanticsLabel(RegExp('^Mon compte')).hitTestable(), findsNothing);
    expect(t.testTextInput.isVisible, isTrue);
    await cherche(t, 'noe');
    FocusManager.instance.primaryFocus!.unfocus();
    await pose(t);
    expect(find.text('noe'), findsOne, reason: 'le mot reste quand le clavier part');
    await touche(t, 'Fermer la recherche');
    expect(find.text('Max'), findsOne);
    expect(find.byType(EditableText), findsNothing);
    await touche(t, 'Rechercher');
    FocusManager.instance.primaryFocus!.unfocus();
    await pose(t);
    expect(find.byType(EditableText), findsNothing);
  });

  testWidgets('le menu du compte : les identités et leur nom de compte, choisir, les paramètres', (t) async {
    final s = await ouvre(t);
    await ecrans['moncompte']!(t);
    for (final i in s.identites) {
      expect(find.text('@${i.personne.compte}'), findsOne);
    }
    await touche(t, find.text('@h_martin'));
    expect(s.moi.compte, 'h_martin');
    await onglet(t, 'Carte');
    await ecrans['moncompte']!(t);
    expect(find.textContaining('Sélectionner'), findsNothing);
    await touche(t, find.text('Paramètres'));
    expect(find.text('Confidentialité'), findsOne);
  });

  testWidgets('écrire, appeler ou voir un contact, du « + » des deux onglets', (t) async {
    for (final (page, plus) in [('Discussions', 'Nouvelle discussion'), ('Appels', 'Nouvel appel')]) {
      await ouvre(t);
      await onglet(t, page);
      await touche(t, plus);
      expect(find.bySemanticsLabel('Groupe'), page == 'Appels' ? findsNothing : findsOne);
      for (final nom in ['Écrire à Noé', 'Appeler Noé', 'Appel vidéo avec Noé']) {
        expect(find.bySemanticsLabel(nom), findsOne, reason: page);
      }
      await t.enterText(find.byType(EditableText).last, 'MAX');
      await pose(t);
      expect(find.bySemanticsLabel('Écrire à Noé'), findsNothing);
      await touche(t, 'Écrire à Max');
      expect(find.bySemanticsLabel(RegExp('voir la fiche')), findsOne);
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
    await onglet(t, 'Moments');
    ContourTemps contour(String nom) => t
        .widgetList<CustomPaint>(find.descendant(of: find.bySemanticsLabel(nom), matching: find.byType(CustomPaint)))
        .map((w) => w.foregroundPainter)
        .whereType<ContourTemps>()
        .single;
    await t.pump(const Duration(milliseconds: 1200));
    final lina = contour('Moment de Lina, encore 2 jours'), sarah = contour('Moment de Sarah, encore 15 h');
    expect(lina.part, closeTo(.667, .01));
    expect(sarah.part, closeTo(.208, .01));
    final c = Th.lis(t.element(find.byType(EnTeteOnglet)));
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
    expect(find.bySemanticsLabel('Moment de Lina, déjà vu, encore 2 jours'), findsOne);
    expect(
      t.getCenter(find.text('Sarah')).dy,
      lessThan(t.getCenter(find.text('Lina')).dy + 1),
      reason: 'à voir d’abord',
    );
  });

  testWidgets("un Moment fini s'efface comme un message reçu, et les autres se rapprochent", (t) async {
    final s = await ouvre(t);
    await onglet(t, 'Moments');
    double rang(String nom) {
      final p = t.getTopLeft(find.text(nom).first);
      return p.dy * 1000 + p.dx;
    }

    final p = paysage;
    s.partageMoment(Photo(p), legende: '', instant: true, modifie: false);
    await pose(t);
    expect(rang('Le mien'), lessThan(rang('Sarah')));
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
    await onglet(t, 'Moments');
    final m = s.moments.first.$2;
    await touche(t, find.bySemanticsLabel(RegExp('^Moment de')).first);
    expect(find.bySemanticsLabel(RegExp('^Moment 1 sur')), findsOne);
    final reste = m.first.fin.difference(s.maintenant);
    s.avance(reste + const Duration(days: 30));
    await t.pump(reste);
    await pose(t);
    expect(find.bySemanticsLabel(RegExp(r'^Moment \d sur')), findsNothing);
  });

  testWidgets('un nombre ne cache jamais son icône', (t) async {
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
              expect(x.width > 4 && x.height > 4, isFalse, reason: '$p $taille $texte ${e.widget}');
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
