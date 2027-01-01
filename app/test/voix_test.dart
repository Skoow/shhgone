import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('la voix choisie marque les vocaux, et la dernière revient quand on rallume', (t) async {
    final s = await ouvre(t);
    await ecrans['voix']!(t);
    expect(s.reglages.voix, Voix.femme);
    await touche(t, 'Robot');
    await touche(t, find.text('Changer ma voix'));
    expect(s.reglages.voix, isNull);
    await touche(t, find.text('Changer ma voix'));
    expect(s.reglages.voix, Voix.robot);
    await t.tapAt(const Offset(180, 20));
    await pose(t);
    expect(find.text('Changée : Robot'), findsOne);
    await onglet(t, 'Discussions');
    await ecrans['sarahconv']!(t);
    expect(find.text('Voix modifiée'), findsOne);
  });

  testWidgets("pendant un appel, la voix ne change que pour lui", (t) async {
    final s = await ouvre(t);
    await ecrans['voixappel']!(t);
    expect(s.appel!.voix, isNotNull);
    expect(s.reglages.voix, isNull);
  });

  testWidgets('sans réponse : le répondeur enregistre, envoie ou jette', (t) async {
    final s = await ouvre(t);
    final avant = s.messages('noe').length;
    await ecrans['repondeur']!(t);
    expect(find.text('Répondeur 0:00'), findsOne);
    await touche(t, 'Annuler');
    expect((s.appel, s.messages('noe').length), (null, avant));
    await ecrans['repondeur']!(t);
    await touche(t, 'Envoyer');
    expect((s.messages('noe').last.contenu as Vocal).repondeur, isTrue);
  });
}
