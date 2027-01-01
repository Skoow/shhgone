import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/composants.dart';
import 'package:shhgone/ecrans/confidentialite.dart';
import 'package:shhgone/ecrans/conversation.dart';
import 'package:shhgone/ecrans/groupe.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  for (final (quoi, ouvre2, mot) in [
    ('son menu', (WidgetTester t) async {}, 'Copier'),
    ('ses infos', (WidgetTester t) => touche(t, find.text('Infos')), 'Infos'),
    ('sa suppression', (WidgetTester t) => touche(t, find.text('Supprimer')), 'Pour moi'),
  ]) {
    testWidgets('le minuteur finit : $quoi se ferme avec le message', (t) async {
      final s = await ouvre(t);
      await discussion(t, 'Lina');
      s.ecris('lina', const Texte('Bientôt fini'));
      await pose(t);
      await menu(t, 'Bientôt fini');
      await ouvre2(t);
      expect(find.text(mot), findsWidgets);
      s.efface('lina', s.messages('lina').last.id, partout: false);
      await pose(t);
      expect(find.text(mot), findsNothing);
      expect(find.byType(EcranConversation), findsOne);
      await t.pump(const Duration(seconds: 2));
      expect(t.takeException(), isNull);
    });
  }

  testWidgets('un groupe fini ne laisse pas une page vide', (t) async {
    final s = await ouvre(t);
    await ecrans['fichegroupe']!(t);
    s.quitte('famille');
    await pose(t);
    expect(find.byType(EcranGroupe), findsNothing);
    expect(find.byType(EcranConversation), findsNothing);
  });

  testWidgets('un fichier à renvoyer ne part qu’une fois, même touché deux fois', (t) async {
    final s = await ouvre(t);
    await ecrans['gros']!(t);
    final n = s.messages('max').length, bouton = t.getCenter(find.text('Renvoyer').last);
    await t.tapAt(bouton);
    await t.pump(const Duration(milliseconds: 60));
    await t.tapAt(bouton);
    await pose(t);
    expect(t.takeException(), isNull);
    expect(s.messages('max').length, n);
    expect(s.messages('max').last.contenu, isA<Document>());
  });

  testWidgets('sans rien à envoyer, le bouton est éteint', (t) async {
    await ouvre(t);
    Touche bouton(String nom) => t.widget(find.byWidgetPredicate((w) => w is Touche && w.nom == nom).last);
    await ecrans['horscontacts']!(t);
    expect(bouton('Envoyer').onTap, isNull);
    await t.enterText(find.byType(EditableText).last, 'Salut');
    await pose(t);
    expect(bouton('Envoyer').onTap, isNotNull);
  });

  testWidgets('la dernière ligne vide d’une liste ne se retire pas', (t) async {
    await ouvre(t);
    await ecrans['listenote']!(t);
    final l = find.bySemanticsLabel(RegExp('^Retirer la ligne')).evaluate().length;
    await t.enterText(find.byType(EditableText).last, 'Lampe');
    await pose(t);
    expect(find.bySemanticsLabel(RegExp('^Retirer la ligne')).evaluate().length, l + 1);
  });

  testWidgets('« Qui voit ma position » dit un contact caché seulement une fois le code donné', (t) async {
    final s = await ouvre(t);
    await ecrans['cachees']!(t);
    Navigator.of(contexte(t)).push(PageRouteBuilder<void>(pageBuilder: (_, _, _) => const EcranConfidentialite()));
    await pose(t);
    expect(find.text('Papa').hitTestable(), findsOne);
    s.recache();
    await pose(t);
    expect(find.text('Papa').hitTestable(), findsNothing);
  });

  testWidgets('une vibration quand l’autre décroche, une seule, même appel réduit', (t) async {
    final s = await ouvre(t);
    var coups = 0;
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (c) async {
      if (c.method == 'HapticFeedback.vibrate') coups++;
      return null;
    });
    s.appelle('noe');
    await pose(t);
    expect((s.appel!.etat, coups), (EtatDirect.sonne, 0));
    await t.binding.handlePopRoute();
    await pose(t);
    s.arrive('noe');
    await pose(t);
    s.coupeMicro(true);
    await pose(t);
    expect(coups, 1);
    s.raccroche();
    await pose(t);
    s.recois('noe');
    await pose(t);
    s.decroche();
    await pose(t);
    expect(coups, 1);
  });

  testWidgets('le message du répondeur ne part qu’une fois, même appuyé deux fois', (t) async {
    final s = await ouvre(t);
    await ecrans['repondeur']!(t);
    final n = s.messages('noe').length, ou = t.getCenter(find.text('Envoyer'));
    await t.tapAt(ou - const Offset(0, 40));
    await t.pump(const Duration(milliseconds: 40));
    await t.tapAt(ou - const Offset(0, 40));
    await pose(t);
    expect(s.messages('noe').length, n + 1);
  });
}
