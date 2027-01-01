import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/composants.dart';
import 'package:shhgone/modele/reglages.dart';
import 'package:shhgone/theme/couleurs.dart';

import 'outils.dart';

void main() {
  for (final nuit in [false, true]) {
    Widget pose(Widget e, {bool contraste = false}) => MediaQuery(
      data: MediaQueryData(highContrast: contraste),
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: Th(
          c: const Reglages().couleurs(nuit: nuit),
          child: e,
        ),
      ),
    );

    testWidgets('jamais de glace sur de la glace, nuit : $nuit', (t) async {
      await t.pumpWidget(
        pose(
          const Verre(
            rayon: 30,
            glace: Glace.feuille,
            child: Verre(rayon: 10, child: SizedBox.square(dimension: 40)),
          ),
        ),
      );
      expect(find.byType(BackdropFilter), findsOne);
    });

    testWidgets('plus de contraste demandé : la glace devient pleine, nuit : $nuit', (t) async {
      for (final g in Glace.values) {
        await t.pumpWidget(
          pose(Verre(rayon: 10, glace: g, child: const SizedBox.square(dimension: 40)), contraste: true),
        );
        expect(find.byType(BackdropFilter), findsNothing);
        expect(g.fond(const Reglages().couleurs(nuit: nuit), pleine: true).a, 1);
      }
    });
  }

  testWidgets("la transparence réduite sur l'iPhone, au départ ou en cours de route : la glace devient pleine", (
    t,
  ) async {
    const canal = MethodChannel('shhgone/clarte');
    final m = t.binding.defaultBinaryMessenger;
    m.setMockMethodCallHandler(canal, (_) async => true);
    addTearDown(() => m.setMockMethodCallHandler(canal, null));
    await ouvre(t);
    expect(find.byType(BackdropFilter), findsNothing);
    await m.handlePlatformMessage(canal.name, canal.codec.encodeMethodCall(const MethodCall('opaque', false)), (_) {});
    await pose(t);
    expect(find.byType(BackdropFilter), findsWidgets);
  });
}
