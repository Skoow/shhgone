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
final Map<String, Chemin> ecrans = {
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
  'nouveau': (t) => touche(t, 'Nouvelle discussion'),
  'nvgroupe': (t) async {
    await touche(t, 'Nouvelle discussion');
    await touche(t, find.text('Groupe').hitTestable());
    await touche(t, 'Awa');
    await touche(t, 'Lina');
  },
  'catmod': (t) async {
    await touche(t, 'Toutes les catégories');
    await touche(t, 'Modifier');
  },
  'catmodif': (t) async {
    await touche(t, 'Toutes les catégories');
    await touche(t, 'Modifier');
    await touche(t, find.bySemanticsLabel(RegExp('^Modifier Travail')));
  },
  'catnv': (t) async {
    await touche(t, 'Toutes les catégories');
    await touche(t, 'Nouvelle');
  },
  'enrlit': (t) async {
    await onglet(t, 'Appels');
    await touche(t, find.text('Enregistrés'));
    await touche(t, find.bySemanticsLabel("Lire l'enregistrement").hitTestable());
    await touche(t, 'Pause');
  },
  'nomme': (t) async {
    await ecrans['enrlit']!(t);
    await touche(t, find.text('Nommer'));
  },
  'histo': (t) async {
    await onglet(t, 'Appels');
    await touche(t, find.text('Lina').hitTestable());
  },
  'fiche': (t) async {
    await discussion(t, 'Lina');
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
  },
  'fichegroupe': (t) async {
    await discussion(t, 'Famille');
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
  },
  'groupebas': (t) async {
    await ecrans['fichegroupe']!(t);
    await enBas(t);
  },
  'membre': (t) async {
    await ecrans['groupebas']!(t);
    await touche(t, find.text('Max').hitTestable());
  },
  'signaler': (t) async {
    await ecrans['fiche']!(t);
    await t.ensureVisible(find.text('Signaler'));
    await pose(t);
    await touche(t, 'Signaler');
  },
  'bloquer': (t) async {
    await ecrans['fiche']!(t);
    await t.ensureVisible(find.text('Bloquer'));
    await pose(t);
    await touche(t, 'Bloquer');
  },
  'themed': (t) async {
    await ecrans['fiche']!(t);
    await touche(t, find.text('Thème'));
  },
  'confid': (t) => reglage(t, 'Confidentialité'),
  'confidbas': (t) async {
    await reglage(t, 'Confidentialité');
    await enBas(t);
  },
  'strict': (t) async {
    await reglage(t, 'Confidentialité');
    await touche(t, find.text('Mode strict'));
  },
  'bloques': (t) async {
    await ecrans['confidbas']!(t);
    await touche(t, find.text('Personnes bloquées'));
  },
  'notifs': (t) => reglage(t, 'Notifications'),
  'plage': (t) async {
    await reglage(t, 'Notifications');
    await enBas(t);
    await touche(t, find.text('Ne pas déranger'));
    await touche(t, find.text('Personnalisé'));
  },
  'verrou': (t) => reglage(t, 'Verrouillage'),
  'delai': (t) async {
    await reglage(t, 'Verrouillage');
    await touche(t, find.text('Verrouillage automatique'));
  },
  'couleurs': (t) => reglage(t, 'Couleurs'),
  'donnees': (t) => reglage(t, 'Mes données'),
  'compte': (t) async {
    await reglage(t, 'Mes données');
    await touche(t, find.text('Nom de compte'));
  },
  'apropos': (t) => reglage(t, 'À propos'),
  'confort': (t) => reglage(t, 'Confort'),
};

Future<void> reglage(WidgetTester t, String nom) async {
  await onglet(t, 'Réglages');
  await t.dragUntilVisible(find.text(nom).hitTestable(), find.byType(ListView).last, const Offset(0, -120));
  await pose(t);
  await touche(t, find.text(nom).hitTestable());
}

Future<void> enBas(WidgetTester t) async {
  for (var i = 0; i < 4; i++) {
    await t.dragFrom(const Offset(180, 400), const Offset(0, -390));
    await pose(t);
  }
}
