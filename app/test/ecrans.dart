import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import 'outils.dart';

typedef Chemin = Future<void> Function(WidgetTester t);

Future<void> discussion(WidgetTester t, String nom) => touche(t, find.text(nom).hitTestable());

Future<void> menu(WidgetTester t, String texte) async {
  final f = find.descendant(of: find.byType(ListView), matching: find.text(texte, findRichText: true));
  for (var i = 0; i < 20 && f.hitTestable().evaluate().isEmpty; i++) {
    await t.dragFrom(const Offset(40, 300), const Offset(0, 80));
    await pose(t);
  }
  await t.longPress(f);
  await pose(t);
}

/// Chaque écran, et comment on y va depuis Discussions.
final ecrans = <String, Chemin>{
  'discussions': (_) async {},
  'categories': (t) => touche(t, 'Toutes les catégories'),
  'demandes': (t) => touche(t, '3 demandes reçues'),
  'appels': (t) => onglet(t, 'Appels'),
  'enregistres': (t) async {
    await onglet(t, 'Appels');
    await touche(t, find.text('Enregistrés'));
  },
  'contacts': (t) => onglet(t, 'Contacts'),
  'carte': (t) => onglet(t, 'Carte'),
  'reglages': (t) => onglet(t, 'Réglages'),
  'conversation': (t) => discussion(t, 'Lina'),
  'groupeconv': (t) => discussion(t, 'Famille'),
  'papaconv': (t) => discussion(t, 'Papa'),
  'lacconv': (t) => discussion(t, 'Week-end au lac'),
  'menu': (t) async {
    await discussion(t, 'Lina');
    await menu(t, "Vers 20 h, je prends le dessert");
  },
  'suppr': (t) async {
    await discussion(t, 'Lina');
    await menu(t, "Vers 20 h, je prends le dessert");
    await touche(t, find.text('Supprimer'));
  },
  'autres': (t) async {
    await discussion(t, 'Lina');
    await menu(t, "Vers 20 h, je prends le dessert");
    await touche(t, 'Réagir avec un autre émoji');
  },
  'cite': (t) async {
    await discussion(t, 'Lina');
    await menu(t, "Vers 20 h, je prends le dessert");
    await touche(t, find.text('Répondre'));
    await t.enterText(find.byType(EditableText), 'Bonjour,\nje suis là dans dix minutes');
    await pose(t);
  },
  'joindre': (t) async {
    await discussion(t, 'Famille');
    await touche(t, 'Joindre');
  },
  'sondage': (t) async {
    await discussion(t, 'Famille');
    await touche(t, 'Joindre');
    await touche(t, 'Sondage');
  },
};
