import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('publics seulement : ni légende, ni vues, ni public à changer', (t) async {
    final s = await ouvre(t);
    await ecrans['mompublie']!(t);
    expect(s.mesMoments.single.public, isTrue);
    expect(find.text('Public'), findsOne);
    for (final x in ['Aucune vue', 'Privé', 'Contester']) {
      expect(find.text(x), findsNothing);
    }
    expect(find.bySemanticsLabel(RegExp('Changer')), findsNothing);
    await touche(t, find.text('Supprimer'));
    expect(s.mesMoments, isEmpty);
    expect(find.text('Moment supprimé partout'), findsOne);
  });

  testWidgets('refusé, un Moment reste là et se dit ; coupé, il se reprend', (t) async {
    final s = await ouvre(t);
    await ecrans['mompartage']!(t);
    s.refuse = true;
    await touche(t, 'Publier pour tout le monde');
    expect(find.text('Moment non publié, à refaire'), findsOne);
    expect(s.mesMoments, isEmpty);
    s
      ..refuse = false
      ..coupeReseau(true);
    await touche(t, 'Publier pour tout le monde');
    expect(find.text('Réseau coupé, Moment à reprendre'), findsOne);
    await touche(t, 'Reprendre');
    expect(s.mesMoments, isEmpty);
    s.coupeReseau(false);
    await touche(t, 'Reprendre');
    expect(s.mesMoments, hasLength(1));
    expect(find.text('Reprendre'), findsNothing);
  });

  testWidgets('signalé, le Moment d’un autre ne se montre plus ; trois par jour', (t) async {
    final s = await ouvre(t);
    await ecrans['momsignale']!(t);
    await touche(t, 'Autre');
    s.refuse = true;
    await touche(t, 'Signaler');
    expect(find.text('Moment non signalé, à refaire'), findsOne);
    s.refuse = false;
    await touche(t, 'Signaler');
    expect(s.momentsPublics('zoe_m'), hasLength(1));
    expect(find.text('Signalé, ce Moment ne vous sera plus montré'), findsOne);
    expect(find.text('Moments publics'), findsOne);
    s.signaleAvec('max', 'Arnaque', '', const []);
    s.signaleAvec('max', 'Arnaque', '', const []);
    await t.pump(const Duration(seconds: 4));
    await touche(t, 'Moment 1');
    await touche(t, 'Signaler ce Moment');
    expect(find.text('Limite de 3 signalements par jour atteinte.'), findsOne);
  });

  testWidgets('un danger pour un enfant rappelle qui appeler, puis la fiche n’a plus ce Moment', (t) async {
    final s = await ouvre(t);
    await ecrans['momenfant']!(t);
    expect(find.text('Police\u202F: 17'), findsOne);
    await touche(t, 'Terminé');
    expect(s.momentsPublics('zoe_m'), hasLength(1));
  });

  testWidgets('masqué, un Moment dit pourquoi et se conteste une fois', (t) async {
    final s = await ouvre(t);
    await ecrans['mommasque']!(t);
    expect(find.text('Masqué, encore 3 jours'), findsOne);
    expect(find.text('Danger pour un enfant'), findsOne);
    await touche(t, 'Contester');
    await t.enterText(find.byType(EditableText).last, 'Cette photo ne montre que mon chat.');
    await pose(t);
    s.refuse = true;
    await touche(t, 'Envoyer');
    expect(find.text('Contestation non envoyée, à refaire'), findsOne);
    s.refuse = false;
    await touche(t, 'Envoyer');
    expect(s.mesMoments.single.contestation, Contestation.attend);
    expect(find.text('Contestation envoyée'), findsWidgets);
    expect(find.text('Contester'), findsNothing);
  });
}
