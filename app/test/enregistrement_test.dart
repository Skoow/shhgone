import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('avant que l’appel commence, on ne peut pas enregistrer', (t) async {
    final s = await ouvre(t);
    await appel(t, 'awa');
    await touche(t, "Enregistrer l'appel");
    expect(find.text("Disponible une fois l'appel commencé"), findsOneWidget);
    expect(s.appel!.enregistre, Enregistre.non);
  });

  testWidgets('enregistrer se voit, s’arrête, et se range en raccrochant', (t) async {
    final s = await ouvre(t);
    await ecrans['enregistre']!(t);
    expect(find.text('Appel enregistré'), findsOneWidget);
    expect(find.text("Lina entend le son et le voit à l'écran"), findsOneWidget);
    // L'annonce passe devant le bouton, puis s'en va.
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, "Arrêter l'enregistrement");
    expect(find.text('Appel enregistré'), findsNothing);
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, "Enregistrer l'appel");
    s.raccroche();
    await pose(t);
    expect(find.text('Enregistrement rangé dans Appels'), findsOneWidget);
  });

  testWidgets('un refus vaut pour tout l’appel', (t) async {
    final s = await ouvre(t);
    await ecrans['enregistrerefuse']!(t);
    expect(find.text("Lina a refusé. Rien n'est gardé"), findsOneWidget);
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, 'Enregistrement refusé pour cet appel');
    expect(find.text('Refusé : aucun enregistrement pendant cet appel'), findsOneWidget);
    expect(s.appel!.enregistre, Enregistre.refuse);
  });

  testWidgets('enregistré par l’autre : on le voit et on refuse', (t) async {
    final s = await ouvre(t);
    await ecrans['enregistreautre']!(t);
    expect(find.text("Max enregistre l'appel"), findsOneWidget);
    await touche(t, find.text('Refuser'));
    expect(s.appel!.enregistre, Enregistre.refuse);
    expect(find.text("Refusé. Rien n'est gardé, d'aucun côté"), findsOneWidget);
  });
}
