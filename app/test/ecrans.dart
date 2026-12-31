import 'package:flutter_test/flutter_test.dart';

import 'outils.dart';

typedef Chemin = Future<void> Function(WidgetTester t);

Future<void> discussion(WidgetTester t, String nom) => touche(t, find.text(nom).hitTestable());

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
};
