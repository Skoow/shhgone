import 'package:flutter/widgets.dart';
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
    await touche(t, find.text('Reprendre'));
    expect(s.abonnement!.arrete, isFalse);
  });

  testWidgets('une fois abonné, seule mon offre se voit en haut, et descendre dit ce qui reste et ce qui part', (
    t,
  ) async {
    await ouvre(t);
    await ecrans['premium']!(t);
    expect(find.text('Premium'), findsOne);
    expect(find.text('Confort'), findsNothing);
    await vers(t, find.text('Passer à Confort'));
    expect(find.text('Un deuxième profil'), findsOne);
    double y(String x) => t.getCenter(find.text(x)).dy;
    final retire = t.getCenter(find.textContaining('Retiré le')).dy;
    expect(y('Gardé'), lessThan(y('Un deuxième profil')));
    expect(y('Traduire les messages'), lessThan(retire));
    for (final x in [
      'Modifier sa voix',
      'Une identité jetable',
      'Créer ses thèmes',
      'Moments : 7 jours au lieu de 15',
    ]) {
      expect(y(x), greaterThan(retire));
    }
  });

  testWidgets('monter ne montre que ce qui s’ajoute', (t) async {
    await ouvre(t);
    await ecrans['monter']!(t);
    expect(find.text('Modifier sa voix'), findsOne);
    expect(find.text('Moments visibles 15 jours'), findsOne);
    expect(find.text('Un deuxième profil'), findsNothing);
    expect(find.textContaining('Retiré'), findsNothing);
  });

  testWidgets('monter est immédiat ; descendre attend la fin payée, et « Garder » l’annule', (t) async {
    var s = await ouvre(t);
    await ecrans['monter']!(t);
    await touche(t, 'Continuer');
    expect((s.abonnement!.offre, s.abonnement!.suite), (Offre.premium, null));
    s = await ouvre(t);
    await ecrans['descendue']!(t);
    expect((s.abonnement!.offre, s.abonnement!.suite), (Offre.premium, Offre.confort));
    expect(find.text('Passer à Confort'), findsNothing);
    expect(find.textContaining('Confort commence le'), findsOne);
    await touche(t, find.text('Garder Premium'));
    expect(s.abonnement!.finit, isFalse);
    expect(find.text('Premium est gardé'), findsOne);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('le tableau descend en escalier, et se lit en entier', (t) async {
    await ouvre(t, taille: const Size(320, 640));
    await ecrans['comparer']!(t);
    expect(find.bySemanticsLabel(RegExp('^Nom de compte : Gratuit 1 par an, Confort 1 par mois')), findsOne);
    expect(find.bySemanticsLabel('Identité jetable : Gratuit non, Confort non, Premium oui'), findsOne);
    for (final e in find.textContaining(RegExp(r'^(Gratuit|Confort|1 / mois|15 j)$')).evaluate()) {
      final r = e.renderObject! as RenderBox;
      final vrai = MatrixUtils.transformRect(r.getTransformTo(null), Offset.zero & r.size);
      expect(vrai.width / r.size.width, greaterThan(.8), reason: '${e.widget}');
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
