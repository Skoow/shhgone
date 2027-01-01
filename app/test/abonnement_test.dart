import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets("glisser change l'offre choisie, et c'est elle qui se prend", (t) async {
    final s = await ouvre(t);
    await ecrans['confort']!(t);
    expect(find.text('Choisir Confort'), findsOne);
    await t.drag(find.text("L'app à sa façon"), const Offset(-250, 0));
    await pose(t);
    await touche(t, 'Choisir Premium');
    expect(s.abonnement!.offre, Offre.premium);
    // Une fois prise, plus aucun prix.
    expect(find.textContaining('€'), findsNothing);
  });

  testWidgets('sans confirmation du magasin, rien ne change et on le dit', (t) async {
    final s = await ouvre(t);
    s.refuse = true;
    await ecrans['confort']!(t);
    await touche(t, 'Choisir Confort');
    expect(s.abonnement, isNull);
    expect(find.text("Pas confirmé par le magasin d'apps"), findsOne);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets("arrêter dit ce qui change et quand, garde l'offre jusque-là, et se reprend", (t) async {
    final s = await ouvre(t);
    await ecrans['arreter']!(t);
    expect(find.bySemanticsLabel('Espace en ligne : 20 Go, puis 3 Go'), findsOne);
    await touche(t, 'Garder');
    expect(s.abonnement!.arrete, isFalse);
    await vers(t, find.text('Arrêter Premium'));
    await touche(t, 'Arrêter');
    expect((s.abonnement!.offre, s.abonnement!.arrete), (Offre.premium, true));
    expect(find.text('Arrêter Premium'), findsNothing);
    await t.dragFrom(const Offset(180, 200), const Offset(0, 1500));
    await pose(t);
    await touche(t, find.text('Reprendre'));
    expect(s.abonnement!.arrete, isFalse);
  });

  testWidgets('Confort offert à un contact : un seul, et sans retour', (t) async {
    final s = await ouvre(t);
    await ecrans['offrir']!(t);
    await touche(t, 'Offrir');
    expect(s.abonnement!.offert, isNull);
    await touche(t, 'Lina');
    await touche(t, 'Offrir');
    expect(s.abonnement!.offert, 'lina');
    await t.pump(const Duration(seconds: 6));
    await vers(t, find.text('Confort offert'));
    expect(find.text('À Lina, tant que dure mon Premium.'), findsOne);
    expect(find.bySemanticsLabel('Offrir'), findsNothing);
  });

  testWidgets('les couleurs se voient sur mon nom', (t) async {
    final s = await ouvre(t);
    await ecrans['couleursnom']!(t);
    expect(s.moi.confort!.genre, GenreNom.lettres);
    expect(s.moi.confort!.nom, [6, 0, 0, 0]);
    await amene(t, 'Pastille');
    expect(find.bySemanticsLabel('Bleu'), findsNothing);
    await amene(t, 'Aucune');
    expect(s.moi.confort!.pastille, isNull);
  });
}
