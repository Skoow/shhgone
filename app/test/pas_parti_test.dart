import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('un message pas parti se voit, et « Renvoyer » ne le double pas', (t) async {
    final s = await ouvre(t);
    await ecrans['pasparti']!(t);
    Iterable<Message> lui() => s.messages('lina').where((m) => enMots(m.contenu) == 'Je pars maintenant');
    expect(lui().single.etat, EtatEnvoi.echec);
    expect(find.bySemanticsLabel(RegExp('Pas parti')), findsWidgets);
    expect(find.text('Modifier'), findsNothing);

    s.refuse = false;
    await touche(t, find.text('Renvoyer'));
    expect(lui().single.etat, EtatEnvoi.envoye);
    await pose(t);
    expect(find.bySemanticsLabel(RegExp('Pas parti')), findsNothing);
  });
}
