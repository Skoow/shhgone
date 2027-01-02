import 'package:flutter/semantics.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/ecrans/liste_discussions.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/theme/couleurs.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('archiver sort de la liste, Annuler remet, un message ramène', (t) async {
    final s = await ouvre(t);
    await ecrans['archivees']!(t);
    expect(find.text('Max').hitTestable(), findsNothing);
    expect(find.text('Discussion archivée'), findsOneWidget);
    await touche(t, find.text('Annuler'));
    expect(s.archivees, isEmpty);
    expect(find.text('Max'), findsOneWidget);

    await glisse(t, 'Max');
    await touche(t, 'Archiver');
    s.arriveMessage('max', const Texte('Tu es là ?'));
    await pose(t);
    expect(s.archivees, isEmpty);
    expect(find.text('Tu es là ?'), findsOneWidget);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('désarchiver la dernière : la page le dit et ramène à la liste', (t) async {
    await ouvre(t);
    await ecrans['archivesvide']!(t);
    expect(find.text('Rien ici'), findsOneWidget);
    await touche(t, find.text('Mes discussions'));
    expect(find.byType(EcranArchivees), findsNothing);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('une seule ligne ouverte ; la toucher la referme sans ouvrir la discussion', (t) async {
    await ouvre(t);
    await glisse(t, 'Max');
    await glisse(t, 'Papa');
    expect(find.bySemanticsLabel('Archiver').hitTestable(), findsOneWidget);
    await t.tapAt(Offset(30, t.getCenter(find.bySemanticsLabel('Archiver').hitTestable()).dy));
    await pose(t);
    expect(find.bySemanticsLabel('Archiver').hitTestable(), findsNothing);
    expect(find.bySemanticsLabel('Message vocal'), findsNothing);
  });

  testWidgets('sans glisser : les mêmes gestes pour un lecteur d’écran', (t) async {
    final h = t.ensureSemantics(), s = await ouvre(t);
    final n = t.getSemantics(find.ancestor(of: find.text('Max'), matching: find.byType(LigneGlissee)));
    t.binding.performSemanticsAction(
      SemanticsActionEvent(
        type: SemanticsAction.customAction,
        nodeId: n.id,
        viewId: t.view.viewId,
        arguments: CustomSemanticsAction.getIdentifier(const CustomSemanticsAction(label: 'Archiver')),
      ),
    );
    await pose(t);
    expect(s.archivees.single.id, 'max');
    await t.pump(const Duration(seconds: 6));
    h.dispose();
  });

  testWidgets('nettoyer : où, puis un accord ; rien ne part avant', (t) async {
    final s = await ouvre(t);
    await ecrans['nettoyer']!(t);
    await touche(t, find.text('Pour les deux'));
    expect(find.text('Ici et chez Max'), findsOne);
    await touche(t, find.text('Annuler'));
    expect(s.messages('max'), isNotEmpty);
    await glisse(t, 'Max');
    await touche(t, 'Nettoyer');
    await touche(t, find.text('Pour moi'));
    await touche(t, find.text('Nettoyer').last);
    expect(s.messages('max'), isEmpty);
    expect(s.discussion('max'), isNotNull);
  });

  testWidgets('qui a réagi : tout, puis un seul émoji', (t) async {
    await ouvre(t);
    await ecrans['reactions']!(t);
    expect(find.text('Vous'), findsOneWidget);
    await touche(t, find.bySemanticsLabel(RegExp(r', 1$')).hitTestable().last);
    expect(find.text('Vous'), findsNothing);
    expect(find.text('Sarah'), findsOneWidget);
  });

  testWidgets('canal : un membre ne voit pas qui a réagi', (t) async {
    final s = await ouvre(t);
    s.reagis('club', s.messages('club').single.id, '👍');
    await discussion(t, 'Club photo');
    await t.longPress(find.bySemanticsLabel(RegExp(r', 1$')).hitTestable().first);
    await pose(t);
    expect(find.text('Dans un canal, personne ne voit qui réagit'), findsOneWidget);
    expect(find.text('Réactions'), findsNothing);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('hors contacts : le groupe commun, ajouter avec un mot, puis la barre attend', (t) async {
    await ouvre(t);
    await ecrans['horscontacts']!(t);
    expect(find.text('Groupe Week-end au lac'), findsOneWidget);
    expect(find.bySemanticsLabel('Appeler'), findsNothing);
    await touche(t, 'Ajouter');
    await touche(t, find.text('Envoyer la demande'));
    expect(find.text('Ajouter').hitTestable(), findsNothing);
    expect(find.text("En attente d'une réponse"), findsOne);
    expect(find.byType(EditableText), findsNothing);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('un contact n’a pas la barre', (t) async {
    await ouvre(t);
    await discussion(t, 'Lina');
    expect(find.text('Hors contacts'), findsNothing);
  });

  testWidgets('thème à deux : proposé, accepté par l’autre, puis chacun le sien', (t) async {
    final s = await ouvre(t);
    await ecrans['duo']!(t);
    await touche(t, find.text('Océan'));
    await touche(t, find.text('Proposer à Lina'));
    expect(s.themeDuo('lina')!.accepte, isFalse);
    expect(s.discussion('lina')!.teinte, isNull);
    s.accepteTheme('lina');
    await pose(t);
    expect(s.discussion('lina')!.teinte, Teinte.ocean);
    await touche(t, find.text('« Océan »').last);
    expect((s.themeDuo('lina'), s.discussion('lina')!.teinte), (null, null));
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('un thème reçu s’essaie pour soi seul, puis s’accepte', (t) async {
    final s = await ouvre(t);
    await ecrans['duoessai']!(t);
    expect(find.text('Visible par vous seul'), findsOne);
    expect(s.discussion('sarah')!.teinte, isNull);
    await touche(t, find.text('Accepter'));
    expect(s.discussion('sarah')!.teinte, Teinte.foret);
    expect(find.text('Thème synchronisé'), findsOne);
  });

  testWidgets('tenir l’onglet Discussions : en choisir plusieurs, les archiver, les supprimer ici', (t) async {
    final s = await ouvre(t);
    await ecrans['choisir']!(t);
    expect(find.text('2 choisies'), findsOne);
    await touche(t, 'Archiver');
    expect(s.archivees.map((d) => d.id), unorderedEquals(['lina', 'papa']));
    expect(find.bySemanticsLabel('Discussions'), findsWidgets);
    await touche(t, find.text('Annuler'));
    expect(s.archivees, isEmpty);

    await t.longPress(find.bySemanticsLabel('Discussions').last);
    await pose(t);
    await touche(t, find.text('Max'));
    await touche(t, 'Supprimer');
    expect(find.text('Sur ce téléphone seulement'), findsOne);
    await touche(t, find.text('Supprimer').last);
    expect(s.discussion('max'), isNull);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('un thème créé depuis « à deux » revient se proposer', (t) async {
    final s = await ouvre(t);
    await ecrans['duo']!(t);
    await touche(t, find.text('Créer un thème').last);
    for (var i = 0; i < 4; i++) {
      await touche(t, find.text('Continuer'));
    }
    await touche(t, find.text('Enregistrer'));
    expect(find.text('Le nouveau'), findsOne);
    await touche(t, find.text('Proposer à Lina'));
    expect(s.themeDuo('lina')!.theme, s.themes.single);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('la catégorie choisie garde son nom et se voit entière', (t) async {
    for (final taille in [etroit, petit, moyen]) {
      for (final texte in [1.0, 1.5]) {
        final s = await ouvre(t, taille: taille, texte: texte);
        for (final k in s.categories) {
          final puce = find.bySemanticsLabel(RegExp('^${k.nom}'));
          await t.ensureVisible(puce.first);
          await pose(t);
          await touche(t, puce);
          await pose(t);
          final r = t.getRect(find.text(k.nom).hitTestable().first);
          expect(r.left, greaterThan(0), reason: '${k.nom} $taille');
          expect(r.right, lessThan(taille.width), reason: '${k.nom} $taille');
        }
      }
    }
  });

  testWidgets('six catégories tiennent sur un petit écran, sans couleur en double', (t) async {
    final s = await ouvre(t, taille: etroit);
    s.rangeCategories([
      ...s.categories,
      for (final (i, n) in ['Un nom assez long', 'Voisins'].indexed) Categorie(n, couleur: 4 + 2 * i, icone: 20 + i),
    ]);
    await pose(t);
    expect(s.categories, hasLength(6));
    await t.ensureVisible(find.bySemanticsLabel(RegExp('^Un nom assez long')));
    await pose(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Un nom assez long')));
    await pose(t);
    expect(find.text('Un nom assez long').hitTestable(), findsOne);
    await t.ensureVisible(find.bySemanticsLabel('Tous'));
    await pose(t);
    await touche(t, 'Tous');
    await touche(t, 'Tous. Toucher pour gérer les catégories');
    await touche(t, find.text('Modifier'));
    await touche(t, 'Modifier Voisins');
    expect(find.bySemanticsLabel(RegExp(r'^(Bleu|Violet|Rose|Orange|Ambre|Vert|Turquoise|Gris)$')), findsNWidgets(3));
  });
}
