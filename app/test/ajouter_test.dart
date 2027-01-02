import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/ecrans/profil.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('ajouter quelqu\'un par son nom de compte, et dire ce que ça donne', (t) async {
    final s = await ouvre(t);
    Future<void> ajoute(String nom) async {
      if (find.byType(EditableText).evaluate().isEmpty) await ajouter(t);
      await t.enterText(find.byType(EditableText), nom);
      await pose(t);
      await touche(t, find.text('Ajouter @$nom'));
    }

    await ajoute('personne_ici');
    expect(find.text('Aucun compte à ce nom'), findsOne);
    await t.pump(const Duration(seconds: 10));
    s.refuse = true;
    await ajoute('ines24');
    expect(find.text('Pas de réseau'), findsOne);
    await t.pump(const Duration(seconds: 10));
    s.refuse = false;
    await ajoute('ines24');
    expect(find.text('Demande envoyée'), findsOne);
    await t.pump(const Duration(seconds: 10));

    // Un contact, ou un nom impossible : rien à ajouter.
    await ajouter(t);
    for (final x in [s.contacts.first.compte, 'a b']) {
      await t.enterText(find.byType(EditableText), x);
      await pose(t);
      expect(find.textContaining('Ajouter @'), findsNothing);
    }
  });

  testWidgets('sans réseau, ni lien ni QR code inventé', (t) async {
    final s = await ouvre(t)
      ..refuse = true;
    await ecrans['monlien']!(t);
    expect(find.text('Pas de réseau'), findsOne);
    expect(find.bySemanticsLabel('Copier le lien'), findsNothing);
    await t.tapAt(const Offset(180, 60));
    await pose(t);
    for (var i = 0; i < 3; i++) {
      await touche(t, 'Retour');
    }
    await ajouter(t);
    await touche(t, 'Mon QR code');
    expect(find.text('Pas de réseau'), findsOne);
    s.refuse = false;
    await t.pump(const Duration(seconds: 6));
    await pose(t);
    expect(find.text('Pas de réseau'), findsNothing);
    final premier = t.widget<Code>(find.byType(Code)).code;
    await t.pump(const Duration(seconds: 61));
    await pose(t);
    expect(t.widget<Code>(find.byType(Code)).code!.cases, isNot(premier!.cases));
  });
}
