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

  testWidgets('une liste à cocher : neuve, cochée, modifiée', (t) async {
    final s = await ouvre(t);
    await ecrans['notes']!(t);
    await touche(t, 'Nouvelle liste à cocher');
    Future<void> ecrit(int i, String x) async {
      await t.enterText(find.byType(EditableText).hitTestable().at(i), x);
      await pose(t);
    }

    await ecrit(0, 'Courses');
    await ecrit(1, 'Pain');
    await ecrit(2, 'Sel');
    await touche(t, 'Ajouter');
    (String, List<(String, bool)>) liste() => s.messages(Discussion.idNotes).last.liste!;
    expect(liste().$2, [('Pain', false), ('Sel', false)]);
    await touche(t, 'Pain');
    expect(liste().$2, [('Pain', true), ('Sel', false)]);
    await menu(t, 'Courses');
    await touche(t, find.text('Modifier'));
    await touche(t, 'Retirer la ligne 2');
    await touche(t, 'Enregistrer');
    expect(liste().$1, 'Courses');
    expect(liste().$2, [('Pain', true)]);
  });

  testWidgets('une seule note reste en haut ; la recherche ne montre que les notes trouvées', (t) async {
    final s = await ouvre(t);
    await ecrans['notes']!(t);
    await menu(t, 'Code du garage');
    await touche(t, find.text('Garder en haut'));
    expect(find.text('En haut'), findsOne);
    s.gardeNote(s.messages(Discussion.idNotes).firstWhere((m) => !m.haut).id, true);
    await pose(t);
    expect(s.messages(Discussion.idNotes).where((m) => m.haut).length, 1);
    await touche(t, 'Rechercher dans mes notes');
    await t.enterText(find.byType(EditableText).hitTestable().first, 'GARAGE');
    await pose(t);
    expect(find.textContaining('Code du garage', findRichText: true), findsOne);
    expect(find.textContaining('Ma nouvelle adresse', findRichText: true), findsNothing);
    await t.enterText(find.byType(EditableText).hitTestable().first, 'zzz');
    await pose(t);
    expect(find.text('Aucune note trouvée'), findsOne);
    await touche(t, 'Fermer la recherche');
    expect(find.text('Aucune note trouvée'), findsNothing);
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
