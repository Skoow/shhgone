import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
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

  testWidgets('« Renvoyer » un message pas parti ne renvoie que lui', (t) async {
    final s = await ouvre(t);
    await ecrans['pasparti']!(t);
    s.ecris('lina', const Texte('Autre chose'));
    await pose(t);
    s.refuse = false;
    await touche(t, find.text('Renvoyer'));
    EtatEnvoi? etat(String x) => s.messages('lina').singleWhere((m) => enMots(m.contenu) == x).etat;
    expect((etat('Je pars maintenant'), etat('Autre chose')), (EtatEnvoi.envoye, EtatEnvoi.echec));
  });

  testWidgets('les messages effacés sans avoir été vus tiennent en une ligne, et se renvoient', (t) async {
    final s = await ouvre(t);
    await ecrans['nonvus']!(t);
    expect(find.text('2 messages non vus ont été effacés'), findsOne);
    await touche(t, 'Renvoyer');
    await pose(t);
    expect(find.text('2 messages non vus ont été effacés'), findsNothing);
    expect(s.messages('lina').reversed.take(2).map((m) => enMots(m.contenu)), ['À 18 h ?', 'On se voit demain ?']);
  });

  test("un « Dès lu » jamais vu n'a pas de copie à renvoyer", () {
    Avis avis(List<String> l) => SourceMoteur.nonVus([
      for (final x in l) {'sorte': x},
    ]);
    final un = avis(['vide']), trois = avis(['texte', 'vide', 'fichier']);
    expect((un.texte, un.detail, un.geste), ('1 message non vu a été effacé', '', ''));
    expect(
      (trois.texte, trois.detail, trois.geste),
      ('3 messages non vus ont été effacés', '2 à renvoyer', 'Renvoyer'),
    );
  });
}
