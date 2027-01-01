import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/essai/source_essai.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);
  Identite id(SourceEssai s, String nom) => s.identites.firstWhere((i) => i.personne.nom == nom);

  testWidgets("changer d'identité change le compte et les discussions", (t) async {
    final s = await ouvre(t);
    await ecrans['identites']!(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Hugo Martin')).hitTestable());
    expect(s.moi.compte, 'h_martin');
    expect(s.discussions.map((d) => d.id).toSet(), {'max', 'club'});
    await ecrans['identites']!(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Hugo, ')).hitTestable());
    expect((s.moi.compte, s.discussion('lina') != null), ('hugom', true));
    expect(s.discussions.length, greaterThan(2));
  });

  testWidgets('glisser découvre les actions ; la première ne se supprime ni ne se coupe', (t) async {
    final s = await ouvre(t);
    await ecrans['idouverte']!(t);
    await touche(t, 'Hors ligne');
    expect(id(s, 'Hugo Martin').horsLigne, isTrue);
    expect(find.text('Messages conservés 7 jours, puis supprimés'), findsOne);
    await t.longPress(find.text('Hugo').hitTestable());
    await pose(t);
    expect(find.text('Supprimer').hitTestable(), findsNothing);
    await touche(t, 'Ne pas déranger');
    await touche(t, find.text('8 h'));
    expect(id(s, 'Hugo').silence, heure.add(const Duration(hours: 8)));
    expect(find.text("Silence jusqu'à 02:06"), findsOne);
  });

  testWidgets('supprimer demande confirmation, puis libère une place', (t) async {
    final s = await ouvre(t);
    await ecrans['identites']!(t);
    expect(find.text('Nouvelle jetable'), findsNothing);
    await t.drag(find.text('Vélo à vendre').hitTestable(), const Offset(-120, 0));
    await pose(t);
    await touche(t, find.text('Supprimer').hitTestable());
    expect(s.identites, hasLength(3));
    await touche(t, find.text('Supprimer').hitTestable().last);
    expect(s.identites, hasLength(2));
    await touche(t, 'Nouvelle jetable');
    await t.enterText(find.byType(EditableText).last, 'Soirée');
    await pose(t);
    await touche(t, 'Créer');
    expect((s.moi.nom, s.moi.jetable, id(s, 'Soirée').vie), ('Soirée', true, const Duration(days: 7)));
    expect(find.text('Aucune discussion'), findsOne);
  });

  testWidgets('une jetable se prolonge de sept jours, trois fois au plus', (t) async {
    final s = await ouvre(t);
    await ecrans['identites']!(t);
    expect(find.text('Encore 6 jours'), findsOne);
    for (var i = 1; i <= 3; i++) {
      await touche(t, 'Prolonger de 7 jours');
      expect(id(s, 'Vélo à vendre').prolongee, i);
    }
    expect(find.text('Encore 27 jours, puis supprimée'), findsOne);
    expect(find.bySemanticsLabel('Prolonger de 7 jours'), findsNothing);
    s.prolongeIdentite('velo_7k2');
    expect(id(s, 'Vélo à vendre').vie, const Duration(days: 28));
  });

  testWidgets('deux identités ne portent jamais la même couleur', (t) async {
    final s = await ouvre(t);
    await ecrans['identites']!(t);
    await touche(t, '4 non lus. Changer la couleur de Hugo Martin');
    await touche(t, 'Bleu');
    expect((id(s, 'Hugo').couleur, id(s, 'Hugo Martin').couleur), (0xFF0B8457, 0xFF2563D9));
  });
}
