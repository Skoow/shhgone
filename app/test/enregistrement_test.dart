import 'package:flutter/services.dart';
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
    expect(find.text('Lina a accepté'), findsOneWidget);
    // L'annonce passe devant le bouton, puis s'en va.
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, "Arrêter l'enregistrement");
    expect(find.text('Appel enregistré'), findsNothing);
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, "Enregistrer l'appel");
    s.accepteParAutre();
    await pose(t);
    s.raccroche();
    await pose(t);
    expect(find.text('Enregistrement rangé dans Appels'), findsOneWidget);
  });

  testWidgets('rien ne s’enregistre avant l’accord de l’autre, et la demande s’annule', (t) async {
    final s = await ouvre(t);
    await ecrans['enregistreattend']!(t);
    expect(s.appel!.enregistre, Enregistre.attend);
    expect(find.text('Appel enregistré'), findsNothing);
    expect(find.text('Demande envoyée'), findsOneWidget);
    await touche(t, 'Annuler la demande');
    s.accepteParAutre();
    await pose(t);
    expect(s.appel!.enregistre, Enregistre.non);
  });

  testWidgets('une demande de l’autre s’accepte ou se refuse', (t) async {
    final s = await ouvre(t);
    await ecrans['enregistredemande']!(t);
    expect(find.text('Max le demande'), findsOneWidget);
    expect(find.text('Chiffré de bout en bout'), findsOneWidget);
    await touche(t, find.text('Refuser'));
    expect(s.appel!.enregistre, Enregistre.refuse);
  });

  testWidgets('la demande sonne une fois, attend le retour à l’appel, et part si l’autre renonce', (t) async {
    final s = await ouvre(t);
    var sons = 0;
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('shhgone/systeme'), (c) async {
      expect((c.arguments as Uint8List).length, 44 + 2 * 18522);
      sons++;
      return null;
    });
    await appel(t, 'max');
    await touche(t, 'Ajouter');
    s.demandeEnregistrement('max');
    await pose(t);
    expect((find.text('Max le demande').evaluate().length, sons), (0, 0));
    await t.binding.handlePopRoute();
    await pose(t);
    expect((find.text('Max le demande').evaluate().length, sons), (1, 1));
    // Réduit : ni oui ni non.
    await t.binding.handlePopRoute();
    await pose(t);
    expect(s.appel!.enregistre, Enregistre.demande);
    expect(find.text('Max le demande'), findsNothing);
    await touche(t, find.bySemanticsLabel(RegExp('^Revenir')));
    expect((find.text('Max le demande').evaluate().length, sons), (1, 2));
    s.annuleParAutre();
    await pose(t);
    expect(find.text('Max le demande'), findsNothing);
    s.demandeEnregistrement('max');
    await pose(t);
    s.raccroche();
    await pose(t);
    expect(find.text('Max le demande'), findsNothing);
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
    await touche(t, find.text('Arrêter'));
    expect(s.appel!.enregistre, Enregistre.refuse);
    expect(find.text("Refusé. Rien n'est gardé, d'aucun côté"), findsOneWidget);
  });
}
