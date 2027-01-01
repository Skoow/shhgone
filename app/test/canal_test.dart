import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('dans un canal, un membre lit sans écrire, appeler, répondre ni voir les autres membres', (t) async {
    await ouvre(t);
    await ecrans['canalconv']!(t);
    expect(find.text('Seuls les administrateurs écrivent'), findsOne);
    expect(find.byType(EditableText), findsNothing);
    expect(find.bySemanticsLabel('Appeler'), findsNothing);
    await t.longPress(find.textContaining('Sortie samedi', findRichText: true).first);
    await pose(t);
    expect(find.text('Copier'), findsOne);
    expect(find.text('Répondre'), findsNothing);
    await t.tapAt(const Offset(180, 20));
    await pose(t);
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
    await enBas(t);
    expect(find.text('Sarah'), findsOne);
    expect(find.text('Max'), findsNothing);
    expect(find.text('Quitter le canal'), findsOne);
  });

  testWidgets('celui qui crée un canal y écrit ; les noms de compte y sont cachés par défaut', (t) async {
    final s = await ouvre(t);
    await ecrans['nouveaucanal']!(t);
    await t.enterText(find.byType(EditableText), 'Annonces');
    await touche(t, find.text('Lina').hitTestable());
    await touche(t, 'Créer le canal');
    final d = s.discussions.firstWhere((d) => d.nom == 'Annonces');
    expect((d.canal, d.admins.contains(s.moi.id)), (true, true));
    expect(find.byType(EditableText), findsOne);
  });
}
