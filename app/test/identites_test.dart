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
    await accueil(t);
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
    await accueil(t);
    expect(find.text('Aucune discussion'), findsOne);
  });

  testWidgets('une jetable se prolonge de sept jours, une seule fois', (t) async {
    final s = await ouvre(t);
    await ecrans['identites']!(t);
    expect(find.text('Encore 6 jours'), findsOne);
    await touche(t, 'Prolonger de 7 jours');
    expect(find.text('Encore 13 jours, puis supprimée'), findsOne);
    expect(find.bySemanticsLabel('Prolonger de 7 jours'), findsNothing);
    s.prolongeIdentite('velo_7k2');
    expect(id(s, 'Vélo à vendre').vie, const Duration(days: 14));
  });

  testWidgets('deux identités ne portent jamais la même couleur', (t) async {
    final s = await ouvre(t);
    await ecrans['identites']!(t);
    await touche(t, '4 non lus. Changer la couleur de Hugo Martin');
    await touche(t, 'Bleu');
    expect((id(s, 'Hugo').couleur, id(s, 'Hugo Martin').couleur), (0xFF0B8457, 0xFF2563D9));
  });

  testWidgets("pendant un appel, changer d'identité dit pourquoi c'est refusé", (t) async {
    final s = await ouvre(t);
    await ecrans['reduitd']!(t);
    await ecrans['identites']!(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Hugo Martin')).hitTestable());
    expect((s.moi.compte, s.appel != null), ('hugom', true));
    expect(find.text("Impossible pendant l'appel"), findsOne);
  });

  testWidgets('hors réseau, rien ne se dit fait, et le nom tapé reste', (t) async {
    final s = await ouvre(t);
    await ecrans['idouverte']!(t);
    s.refuse = true;
    await touche(t, 'Hors ligne');
    expect(id(s, 'Hugo Martin').horsLigne, isFalse);
    expect(find.text('Messages conservés 7 jours, puis supprimés'), findsNothing);
    expect(find.text('Non fait, à refaire'), findsOne);
    await touche(t, 'Prolonger de 7 jours');
    expect(id(s, 'Vélo à vendre').prolongee, 0);

    s
      ..refuse = false
      ..supprimeIdentite('velo_7k2')
      ..refuse = true;
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, 'Nouvelle jetable');
    await t.enterText(find.byType(EditableText).last, 'Soirée');
    await pose(t);
    await touche(t, 'Créer');
    expect((s.identites.length, find.text('Soirée').evaluate().length), (2, 1));
    expect(find.text('Non fait, à refaire'), findsOne);
    s.refuse = false;
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, 'Créer');
    expect((s.moi.nom, find.text('Créer').evaluate().length), ('Soirée', 0));
  });

  testWidgets('annuler ne supprime ni ne crée rien', (t) async {
    final s = await ouvre(t);
    await ecrans['idouverte']!(t);
    await touche(t, find.text('Supprimer').hitTestable());
    await touche(t, find.text('Annuler').hitTestable());
    expect(s.identites, hasLength(3));
    s.supprimeIdentite('velo_7k2');
    await pose(t);
    await touche(t, 'Nouvelle jetable');
    await t.enterText(find.byType(EditableText).last, 'Soirée');
    await t.tapAt(const Offset(180, 20));
    await pose(t);
    expect((s.identites.length, find.text('Créer').evaluate().length), (2, 0));
  });

  testWidgets('échue, une jetable ne se prolonge plus', (t) async {
    final s = await ouvre(t);
    s.avance(const Duration(days: 8));
    await ecrans['identites']!(t);
    expect(find.text('Terminée, bientôt supprimée'), findsOne);
    expect(find.bySemanticsLabel('Prolonger de 7 jours'), findsNothing);
  });

  for (final nuit in [false, true]) {
    testWidgets('noms longs, 320 et texte à 1,5, ${nuit ? 'nuit' : 'jour'}', (t) async {
      final s = await ouvre(t, taille: const Size(320, 640), nuit: nuit, texte: 1.5);
      s
        ..supprimeIdentite('velo_7k2')
        ..creeIdentite('Vente de la maison de campagne 2', vie: Identite.semaine);
      await pose(t);
      await ecrans['identites']!(t);
      expect(find.textContaining('Vente de la maison'), findsWidgets);
      expect(t.takeException(), isNull);
    });
  }
}
