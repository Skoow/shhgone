import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/theme/couleurs.dart';
import 'package:shhgone/theme/oklch.dart';
import 'package:shhgone/theme/theme_cree.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  test('aucune couleur ne rend une bulle, un bouton ou une coche illisible', () {
    for (var h = 0.0; h < 360; h += 30) {
      for (final (s, v) in const [(.0, .0), (.0, 1.0), (.5, .5), (1.0, 1.0), (.3, .9)]) {
        for (final force in const [.08, .5, 1.0]) {
          final debut = HSVColor.fromAHSV(1, h, s, v).toColor();
          final n = Nuance(debut, fin: HSVColor.fromAHSV(1, (h + 180) % 360, 1, .6).toColor(), force: force);
          final t = ThemeCree(id: 'x', nom: '', h: h, c: .15, nuances: {for (final q in Cible.values) q: n});
          for (final nuit in const [false, true]) {
            final c = Couleurs.cree(t, nuit: nuit);
            for (var i = 0.0; i <= 1; i += .25) {
              expect(contraste(c.surEnvoyee, melange(c.envoyeeFin!, c.envoyee, i)), greaterThan(4.49));
            }
            expect(contraste(c.surRecue, c.recue), greaterThan(4.49));
            expect(contraste(c.sur, c.action), greaterThan(4.49));
            expect(contraste(c.action, c.fondConversation), greaterThan(3));
            expect(contraste(c.vuBulle, melange(const Color(0xFF000000), c.envoyee, .25)), greaterThan(2.99));
          }
        }
      }
    }
  });

  testWidgets("un thème créé s'applique, se modifie, se supprime et revient", (t) async {
    final s = await ouvre(t);
    await ecrans['themepropre']!(t);
    final th = s.reglages.theme!;
    expect((th.nom, th.fond, th.degrade, th.police), ('Mon thème', FondTheme.degrade, 2, 'Nunito'));
    expect(th.nuances[Cible.envoyees]!.fin, isNotNull);
    await touche(t, 'Modifier « Mon thème »');
    await touche(t, 'Nom');
    await t.enterText(find.byType(EditableText), 'Plage');
    await pose(t);
    await touche(t, 'Enregistrer');
    expect((s.themes.single.nom, s.reglages.theme!.nom), ('Plage', 'Plage'));
    await touche(t, 'Supprimer « Plage »');
    expect((s.themes.length, s.reglages.theme), (0, null));
    await touche(t, 'Annuler');
    expect((s.themes.length, s.reglages.theme!.nom), (1, 'Plage'));
  });

  testWidgets("la couleur d'une photo donne celle du thème", (t) async {
    await ouvre(t);
    await ecrans['theme1b']!(t);
    await touche(t, find.bySemanticsLabel('Soie 3'));
    await calcule(t);
    final c = Couleurs.cree((t.widget<Th>(find.byType(Th).last)).c.theme!, nuit: false);
    expect(c.h, closeTo(185, 6));
  });

  testWidgets('un thème pour une seule discussion laisse les autres', (t) async {
    final s = await ouvre(t);
    await ecrans['themed']!(t);
    await touche(t, 'Créer un thème');
    await touche(t, find.bySemanticsLabel('Au hasard'));
    for (var i = 0; i < 4; i++) {
      await touche(t, 'Continuer');
    }
    await touche(t, 'Enregistrer');
    expect((s.discussion('lina')!.theme?.nom, s.reglages.theme), ('Mon thème', null));
  });
}
