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
    await touche(t, 'Garder');
    expect(s.abonnement!.arrete, isFalse);
    await vers(t, find.text('Arrêter Premium'));
    await touche(t, 'Arrêter');
    expect((s.abonnement!.offre, s.abonnement!.arrete), (Offre.premium, true));
    expect(find.text('Arrêter Premium'), findsNothing);
    await t.dragFrom(const Offset(180, 200), const Offset(0, 1500));
    await pose(t);
    await touche(t, find.text('Reprendre Premium'));
    expect(s.abonnement!.arrete, isFalse);
  });

  testWidgets('monter est immédiat ; descendre attend la fin payée et s’annule sur l’une ou l’autre offre', (t) async {
    final s = await ouvre(t);
    await ecrans['monter']!(t);
    await touche(t, 'Continuer');
    expect((s.abonnement!.offre, s.abonnement!.suite), (Offre.premium, null));
    for (final annule in ['Premium', 'Confort']) {
      await touche(t, find.text('Confort'));
      expect(find.textContaining("Premium reste actif jusqu'au"), findsOne);
      await touche(t, 'Continuer');
      expect((s.abonnement!.offre, s.abonnement!.suite), (Offre.premium, Offre.confort));
      expect(find.textContaining('Fin le'), findsOne);
      expect(find.textContaining('Dès le'), findsOne);
      await touche(t, find.text(annule));
      expect(s.abonnement!.finit, isFalse);
      expect(find.text('Premium est gardé'), findsOne);
      await t.pump(const Duration(seconds: 6));
      await pose(t);
    }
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
