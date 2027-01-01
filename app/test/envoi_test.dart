import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/temps.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  test('un moment à venir se dit simplement', () {
    final n = DateTime(2026, 12, 24, 18, 6);
    expect(moment(DateTime(2026, 12, 24, 20), n), 'ce soir à 20:00');
    expect(moment(DateTime(2026, 12, 24, 15), DateTime(2026, 12, 24, 14)), "aujourd'hui à 15:00");
    expect(moment(DateTime(2026, 12, 25, 9), n), 'demain à 9:00');
    expect(moment(DateTime(2027), n), 'le 31 décembre à minuit');
    expect(moment(DateTime(2027), DateTime(2026, 12, 31, 9)), 'ce soir à minuit');
  });

  testWidgets('toucher à côté ferme et garde le texte', (t) async {
    final s = await ouvre(t);
    await ecrans['envoi']!(t);
    await t.tapAt(const Offset(40, 300));
    await pose(t);
    expect(find.text('Envoi programmé'), findsNothing);
    expect(s.brouillon('lina'), 'Le code : 5520');
  });

  testWidgets('le doigt glisse jusqu’au choix et s’y lève', (t) async {
    final s = await ouvre(t);
    await ecrans['envoi']!(t);
    await t.tapAt(const Offset(40, 300));
    await pose(t);
    final g = await t.startGesture(t.getCenter(find.bySemanticsLabel('Envoyer')));
    await t.pump(const Duration(milliseconds: 600));
    await pose(t);
    await g.moveTo(t.getCenter(find.bySemanticsLabel(RegExp('^Protégé'))));
    await pose(t);
    await g.up();
    await pose(t);
    expect(enMots(s.messages('lina').last.contenu), 'Message protégé');
    expect(s.brouillon('lina'), '');
  });

  testWidgets('programmé : l’heure se voit, sans coche d’envoi', (t) async {
    final s = await ouvre(t);
    await ecrans['programme']!(t);
    expect(s.messages('lina').last.prevu, DateTime(2026, 12, 24, 20));
    expect(find.text('Partira ce soir à 20:00'), findsOneWidget);
  });

  testWidgets('personne non vérifiée : sans question, pas d’envoi ; acceptée, le message part', (t) async {
    final s = await ouvre(t);
    await ecrans['envoiquestion']!(t);
    await touche(t, 'Envoyer la question');
    expect(s.messages('awa').last.contenu, isA<Photo>());
    await t.tapAt(const Offset(40, 60));
    await pose(t);
    s.gardeBrouillon('awa', '');
    await ouvre(t);
    await ecrans['jugement']!(t);
    await touche(t, find.text('Accepter'));
    final x = source(t).messages('awa').last.contenu as Protege;
    expect((x.etat, (x.contenu as Texte).texte), (EtatProtege.envoye, 'Le code : 5520'));
  });

  testWidgets('réponse refusée : rien ne part, la personne n’est plus vérifiée', (t) async {
    final s = await ouvre(t);
    await ecrans['jugement']!(t);
    await touche(t, find.text('Refuser'));
    expect(s.messages('awa').where((m) => m.contenu is Protege), isEmpty);
    expect(find.text("Awa n'est pas confirmé"), findsOneWidget);
    expect(s.personne('awa')!.verifiee, isFalse);
  });

  testWidgets('reçu fermé : l’écran n’a pas le contenu ; ouvert, il s’efface', (t) async {
    final s = await ouvre(t);
    await ecrans['recuferme']!(t);
    expect((s.messages('noe').last.contenu as Protege).contenu, isNull);
    expect(find.textContaining('5520', findRichText: true), findsNothing);
    await touche(t, 'Message protégé, toucher pour ouvrir');
    expect(find.textContaining('5520', findRichText: true), findsWidgets);
    expect(s.messages('noe').last.duree, const Duration(seconds: 30));
  });

  testWidgets('trois visages refusés effacent le message', (t) async {
    await ouvre(t);
    await ecrans['recuvisage']!(t);
    expect(find.bySemanticsLabel(RegExp('2 essais sur 3')), findsOneWidget);
    await touche(t, find.bySemanticsLabel(RegExp(r'Réessayer$')));
    expect(find.bySemanticsLabel(RegExp('1 essai sur 3')), findsOneWidget);
    await touche(t, find.bySemanticsLabel(RegExp(r'Réessayer$')));
    expect(find.text('Message effacé'), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp(r'Réessayer$')), findsNothing);
  });

  testWidgets('envoyé, un message protégé ne se rouvre pas chez moi', (t) async {
    await ouvre(t);
    await ecrans['protege']!(t);
    expect(find.textContaining('5520', findRichText: true), findsNothing);
    expect(find.bySemanticsLabel(RegExp('^Message protégé, toucher')), findsNothing);
  });

  testWidgets('envoyer plus tard : un jour, une heure, et rien dans le passé', (t) async {
    final s = await ouvre(t);
    await ecrans['jourheure']!(t);
    await t.enterText(find.byType(EditableText).last, '8:30');
    await pose(t);
    await touche(t, find.text('Auj.'));
    expect(find.text('Heure passée'), findsOne);
    await touche(t, find.text('Demain'));
    await touche(t, find.text('Envoyer demain à 8:30'));
    final q = s.messages('lina').last.prevu!;
    expect((q.difference(heure).inHours, q.hour, q.minute), (14, 8, 30));
  });

  testWidgets('un protégé ne se copie pas et ne se transfère pas', (t) async {
    final s = await ouvre(t);
    await ecrans['recuouvert']!(t);
    expect(seTransfere(s.messages('noe').last.contenu), isFalse);
    expect(seTransfere(const Vocal(Duration.zero, [], ecouteUnique: true)), isFalse);
    await t.longPress(find.textContaining('5520', findRichText: true).first);
    await pose(t);
    expect(find.text('Copier'), findsNothing);
  });

  testWidgets('vocal : jeté puis repris, une seule écoute, envoyé', (t) async {
    final s = await ouvre(t);
    await ecrans['vocal']!(t);
    await touche(t, 'Supprimer');
    expect(s.prise.value, isNull);
    await touche(t, find.text('Annuler'));
    expect(s.prise.value!.enPause, isTrue);
    await touche(t, 'Une seule écoute');
    await touche(t, 'Envoyer');
    expect((s.messages('lina').last.contenu as Vocal).ecouteUnique, isTrue);
    expect(s.prise.value, isNull);
  });

  testWidgets('la voix d’un seul vocal ne change pas les réglages', (t) async {
    final s = await ouvre(t);
    await ecrans['vocalvoix']!(t);
    await touche(t, find.text('Robot'));
    expect((s.messages('lina').last.contenu as Vocal).change, isTrue);
    expect(s.reglages.voix, isNull);
  });

  testWidgets('quitter la discussion ferme le micro', (t) async {
    final s = await ouvre(t);
    await ecrans['vocal']!(t);
    expect(s.prise.value, isNotNull);
    Navigator.of(t.element(find.bySemanticsLabel('Pause'))).pop();
    await pose(t);
    expect(s.prise.value, isNull);
  });

  testWidgets('notes : rien à tenir derrière Envoyer', (t) async {
    await ouvre(t);
    await ecrans['notes']!(t);
    await t.enterText(find.byType(EditableText).last, 'Lait');
    await pose(t);
    await t.longPress(find.bySemanticsLabel('Envoyer'));
    await pose(t);
    expect(find.text('Envoi programmé'), findsNothing);
  });
}
