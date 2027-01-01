import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('les notes ne sont que pour moi : ni appel, ni rendez-vous, ni minuteur, hors de la liste', (t) async {
    final s = await ouvre(t);
    expect(s.discussions.where((d) => d.notes), isEmpty);
    await ecrans['notes']!(t);
    expect(find.bySemanticsLabel('Appeler'), findsNothing);
    await touche(t, 'Joindre');
    expect(find.text('Document'), findsOne);
    expect(find.text('Rendez-vous sûr'), findsNothing);
    await touche(t, 'Fermer');
    await t.enterText(find.byType(EditableText), 'Lait');
    await pose(t);
    await touche(t, 'Envoyer');
    final m = s.messages(Discussion.idNotes).last;
    expect((m.contenu as Texte).texte, 'Lait');
    expect((m.duree, m.etat), (null, EtatEnvoi.vu));
    await menu(t, 'Lait');
    await touche(t, find.text('Supprimer'));
    expect(find.text('Note supprimée'), findsOne);
    await t.pump(const Duration(seconds: 6));
    await pose(t);
    expect(s.messages(Discussion.idNotes).any((x) => x.id == m.id), isFalse);
  });

  testWidgets('tout effacer demande confirmation', (t) async {
    final s = await ouvre(t);
    await ecrans['notesfiche']!(t);
    await touche(t, 'Tout effacer');
    await touche(t, 'Annuler');
    expect(s.messages(Discussion.idNotes), isNotEmpty);
    await touche(t, 'Tout effacer');
    await touche(t, find.text('Tout effacer').hitTestable().last);
    expect(s.messages(Discussion.idNotes), isEmpty);
  });
}
