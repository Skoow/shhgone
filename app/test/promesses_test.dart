import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/composants.dart';
import 'package:shhgone/ecrans/demande_mot.dart';
import 'package:shhgone/ecrans/mes_donnees.dart';

import 'ecrans.dart';
import 'outils.dart';

/// Ce qui n'a pas eu lieu ne se dit pas fait.
void main() {
  setUpAll(polices);

  testWidgets('une demande ne se dit envoyée qu\'une fois partie', (t) async {
    final s = await ouvre(t), p = s.contacts.first;
    for (final (refuse, mot) in [(true, 'Demande non envoyée'), (false, 'Demande envoyée à ${p.nom}')]) {
      s.refuse = refuse;
      demandeA(contexte(t), p);
      await t.pump(const Duration(milliseconds: 400));
      expect(find.text(mot), findsOne);
      await pose(t);
    }
  });

  testWidgets('un blocage raté se dit, et la personne reste', (t) async {
    final s = await ouvre(t);
    await ecrans['bloquer']!(t);
    s.refuse = true;
    await touche(t, find.text('Bloquer').last);
    expect(find.textContaining("n'est pas bloqué, à refaire"), findsOne);
    expect(s.discussion('lina'), isNotNull);
  });

  for (final (ecran, bouton, mot) in [
    ('explication', 'Ne plus partager ma position avec Papa', 'Position encore visible, à refaire'),
    ('urgences', 'Sarah', 'Demande non envoyée'),
    ('mommien', 'Supprimer', 'Moment non supprimé, à refaire'),
  ]) {
    testWidgets('« $mot » quand le serveur ne répond pas', (t) async {
      final s = await ouvre(t);
      await ecrans[ecran]!(t);
      s.refuse = true;
      final b = find.byWidgetPredicate((w) => w is Touche && w.nom == bouton);
      await touche(t, b.evaluate().isNotEmpty ? b.last : find.text(bouton).last);
      expect(find.text(mot), findsOne);
    });
  }

  for (final (ligne, oui, mot) in [
    ('Tout effacer', 'Tout effacer', 'Pas tout effacé, à refaire'),
    ('Supprimer mon compte', 'Supprimer', 'Compte non supprimé, à refaire'),
  ]) {
    testWidgets('« $ligne » raté se dit', (t) async {
      final s = await ouvre(t);
      Navigator.of(contexte(t)).push(PageRouteBuilder<void>(pageBuilder: (_, _, _) => const EcranDonnees()));
      await pose(t);
      s.refuse = true;
      await t.scrollUntilVisible(find.text(ligne), 200, scrollable: find.byType(Scrollable).last);
      await touche(t, find.text(ligne));
      await touche(t, find.text(oui).last);
      expect(find.text(mot), findsOne);
      expect(s.discussions, isNotEmpty);
    });
  }
}
