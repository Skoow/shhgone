import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/reglages.dart';

import 'ecrans.dart';
import 'outils.dart';

Future<void> cherche(WidgetTester t, String mot) async {
  await t.enterText(find.byType(EditableText), mot);
  await t.testTextInput.receiveAction(TextInputAction.search);
  await pose(t);
}

void main() {
  setUpAll(polices);

  testWidgets('cacher demande un code secret, posé une seule fois dans Verrouillage', (t) async {
    final s = await ouvre(t);
    await ecrans['coderequis']!(t);
    expect(s.discussions.map((d) => d.id), contains('papa'));
    await touche(t, 'Ouvrir le réglage');
    await vers(t, find.text('Code secret'));
    await t.enterText(find.byType(EditableText), '48');
    await pose(t);
    await touche(t, 'Enregistrer');
    expect(s.codeSecret, 0);
    await t.enterText(find.byType(EditableText), '48173');
    await pose(t);
    await touche(t, 'Enregistrer');
    expect(s.codeSecret, 0, reason: 'le cinquième chiffre en demande six');
    await t.enterText(find.byType(EditableText), '4817');
    await pose(t);
    await touche(t, 'Enregistrer');
    expect(s.codeSecret, 4);
  });

  testWidgets('cachée : ni liste, ni non-lus, ni choix ; un mauvais code ressemble à une recherche vide', (t) async {
    final s = await ouvre(t);
    await s.poseCodeSecret('4817');
    final n = s.discussions.fold(0, (n, d) => n + d.nonLus);
    await tiens(t, 'Papa');
    await touche(t, find.text('Cacher'));
    expect(find.text('Papa'), findsNothing);
    expect(s.discussions.fold(0, (n, d) => n + d.nonLus), lessThan(n));
    await cherche(t, '4818');
    expect(find.text('Aucun résultat'), findsOne);
    expect(find.text('Discussions cachées'), findsNothing);
    await cherche(t, '4817');
    expect(find.text('Discussions cachées'), findsOne);
    expect(find.text('Papa'), findsOne);
    await onglet(t, 'Contacts');
    await onglet(t, 'Discussions');
    expect(find.text('Discussions cachées'), findsNothing);
  });

  testWidgets('cachée : la personne quitte aussi Contacts et Appels', (t) async {
    final s = await ouvre(t);
    for (final a in s.appels) {
      if (!s.contacts.any((p) => p.id == a.avec)) continue;
      s.cacheDiscussion(a.avec, true);
    }
    final noms = [
      for (final p in s.contacts)
        if (s.cachee(p.id)) p,
    ];
    expect(noms, isNotEmpty);
    await pose(t);
    for (final o in ['Contacts', 'Appels']) {
      await onglet(t, o);
      for (final p in noms) {
        expect(find.text(p.nom), findsNothing, reason: '${p.nom}, $o');
      }
    }
    await touche(t, 'Nouvel appel');
    for (final p in noms) {
      expect(find.text(p.nom), findsNothing);
    }
    await touche(t, 'Fermer');

    // Chercher son nom de compte ne dit pas qu'elle est là.
    await onglet(t, 'Contacts');
    await t.enterText(find.byType(EditableText), noms.first.compte);
    await pose(t);
    expect(find.text('Ajouter @${noms.first.compte}'), findsOne);
  });

  testWidgets('cachée : la personne quitte la carte, et les catégories', (t) async {
    final s = await ouvre(t);
    final z = s.cercles.first, p = s.personne(z.membres.firstWhere((id) => s.position(id) != null))!;
    await onglet(t, 'Carte');
    expect(find.text(p.nom), findsWidgets);
    s.cacheDiscussion(p.id, true);
    await pose(t);
    expect(find.text(p.nom), findsNothing);
    expect(s.cercles.first.membres, contains(p.id));
    await onglet(t, 'Discussions');
    await ecrans['categorie']!(t);
    expect(find.text(p.nom), findsNothing);
  });

  testWidgets('verrouillée : rien ne se lit avant le bon code, redemandé à chaque entrée', (t) async {
    final s = await ouvre(t);
    s.regle(s.reglages.choisit(Choix.ouverture, 1));
    Future<void> code(String c) async {
      for (final n in c.split('')) {
        await touche(t, n);
      }
    }

    await tiens(t, 'Lina');
    await touche(t, find.text('Verrouiller'));
    await code('1234');
    expect(s.messages('lina'), isEmpty);
    expect(find.text('Verrouillée'), findsOne);
    await discussion(t, 'Lina');
    await code('9999');
    expect(find.text('Code faux'), findsOne);
    expect(s.messages('lina'), isEmpty);
    await code('1234');
    expect(s.messages('lina'), isNotEmpty);
    await touche(t, 'Retour');
    await pose(t);
    expect(s.messages('lina'), isEmpty);
    await discussion(t, 'Lina');
    await touche(t, find.text('Annuler'));
    expect(s.messages('lina'), isEmpty);
  });

  testWidgets('supprimer demande où, puis un accord', (t) async {
    final s = await ouvre(t);
    await tiens(t, 'Papa');
    await touche(t, find.text('Supprimer'));
    await touche(t, find.text('Pour moi'));
    expect(s.discussion('papa'), isNotNull);
    await touche(t, find.text('Supprimer').last);
    expect(s.discussion('papa'), isNull);
  });

  testWidgets('signaler : des photos, sauf quand il ne faut pas en recevoir', (t) async {
    final s = await ouvre(t);
    await ecrans['signalphotos']!(t);
    expect(find.bySemanticsLabel(RegExp('^Retirer la photo')), findsNWidgets(2));
    await touche(t, 'Retirer la photo 1');
    expect(find.bySemanticsLabel(RegExp('^Retirer la photo')), findsOne);
    await t.ensureVisible(find.text('Contenu sexuel non voulu'));
    await touche(t, find.text('Contenu sexuel non voulu'));
    expect(find.text('Ajouter des photos'), findsNothing);
    await touche(t, find.text('Autre'));
    expect(find.bySemanticsLabel(RegExp('^Retirer la photo')), findsNothing);
    expect(s.bloques.map((b) => b.$1.id), isNot(contains('lina')));
  });

  testWidgets('signalement envoyé : vers qui se tourner, et la limite du jour', (t) async {
    final s = await ouvre(t);
    await ecrans['signalenvoye']!(t);
    expect(find.text('Pour un enfant\u202f: le 119'), findsOne);
    await touche(t, "J'ai compris");
    // Le mot du blocage couvre l'en-tête le temps de se lire.
    await t.pump(const Duration(seconds: 3));
    await pose(t);
    s
      ..signaleAvec('a', '', '', const [])
      ..signaleAvec('b', '', '', const []);
    await discussion(t, 'Max');
    await touche(t, find.bySemanticsLabel(RegExp('^Max.*voir la fiche')));
    await t.ensureVisible(find.text('Signaler'));
    await touche(t, 'Signaler');
    expect(find.text('Limite de 3 signalements par jour atteinte.'), findsOne);
    await touche(t, 'Bloquer Max');
    expect(s.bloques.map((b) => b.$1.id), contains('max'));
  });
}
