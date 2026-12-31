import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/champ.dart';
import 'package:shhgone/modele/reglages.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('les onglets changent la page, et les appels manqués sont vus en la quittant', (t) async {
    final s = await ouvre(t);
    expect(find.bySemanticsLabel('Appels, 1 manqué'), findsOne);
    await onglet(t, 'Appels');
    expect(find.text('Enregistrés').hitTestable(), findsOne);
    expect(s.appels.where((a) => a.neuf), hasLength(1));
    await onglet(t, 'Contacts');
    expect(find.text('@papa_g').hitTestable(), findsOne);
    expect(s.appels.where((a) => a.neuf), isEmpty);
    expect(find.bySemanticsLabel('Appels, 1 manqué'), findsNothing);
  });

  testWidgets('chercher, sans accent ni majuscule', (t) async {
    await ouvre(t);
    await t.enterText(find.byType(EditableText).first, 'noe');
    await pose(t);
    expect(find.text('Noé'), findsOne);
    expect(find.text('Max'), findsNothing);
    await touche(t, 'Effacer la recherche');
    expect(find.text('Max'), findsOne);
  });

  testWidgets('ouvrir une discussion, puis revenir au doigt', (t) async {
    await ouvre(t);
    await discussion(t, 'Max');
    expect(find.text('Discussions').hitTestable(), findsNothing);
    // Un petit geste ne suffit pas ; un grand ramène à la liste.
    await t.dragFrom(const Offset(5, 400), const Offset(60, 0));
    await pose(t);
    expect(find.text('Discussions').hitTestable(), findsNothing);
    await t.dragFrom(const Offset(5, 400), const Offset(260, 0));
    await pose(t);
    expect(find.text('Discussions').hitTestable(), findsWidgets);
  });

  testWidgets('une catégorie ne montre que ses discussions', (t) async {
    await ouvre(t);
    await touche(t, 'Toutes les catégories');
    await touche(t, find.text('💼 Travail').hitTestable().last);
    expect(find.text('Max'), findsOne);
    expect(find.text('Lina'), findsNothing);
  });

  testWidgets('répondre aux demandes', (t) async {
    final s = await ouvre(t);
    await touche(t, '3 demandes reçues');
    await touche(t, 'Refuser');
    await touche(t, 'Accepter');
    expect(s.demandes, hasLength(1));
  });

  testWidgets('le thème ne suit plus le téléphone une fois choisi', (t) async {
    final s = await ouvre(t, nuit: true);
    await onglet(t, 'Réglages');
    await touche(t, find.text('Thème automatique'));
    expect(s.reglages.jour, Jour.nuit);
    await touche(t, find.text('Thème nuit'));
    expect(s.reglages.jour, Jour.jour);
  });

  test('chercher ignore accents et majuscules', () => expect(nu('Noé ÉLÈVE œuf'), 'noe eleve oeuf'));
}
