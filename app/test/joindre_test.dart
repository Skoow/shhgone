import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('un document se voit avant de partir, et garde son choix de vue unique', (t) async {
    final s = await ouvre(t);
    await ecrans['envoiedoc']!(t);
    expect(s.messages('max').last.contenu, isNot(isA<Document>()));
    await touche(t, 'Envoyer, à voir une seule fois');
    final d = s.messages('max').last.contenu as Document;
    expect((d.nom, d.vueUnique), ('Programme.pdf', true));
  });

  testWidgets('une photo choisie comme document part avec ou sans son lieu, selon le réglage', (t) async {
    final s = await ouvre(t);
    await ecrans['envoielieu']!(t);
    await touche(t, 'Envoyer');
    expect((s.messages('max').last.contenu as Document).sansLieu, isFalse);
    s.regle(s.reglages.choisit(Choix.lieu, 1));
    for (final x in ['Envoyer', 'Envoyer, à voir une seule fois']) {
      await touche(t, 'Joindre');
      await touche(t, 'Document');
      await touche(t, x);
      final d = s.messages('max').last.contenu as Document;
      expect((d.sansLieu, d.vueUnique), (true, x != 'Envoyer'));
    }
  });

  testWidgets("un téléchargement s'arrête, puis va au bout", (t) async {
    final s = await ouvre(t);
    Document devis() => s.messages('max').map((m) => m.contenu).whereType<Document>().first;
    await discussion(t, 'Max');
    await touche(t, 'Télécharger Devis.pdf');
    expect(devis().etat, EtatFichier.arrive);
    await touche(t, 'Annuler');
    expect(devis().etat, EtatFichier.aTelecharger);
    await touche(t, 'Télécharger Devis.pdf');
    s.termine('max', s.messages('max').firstWhere((m) => m.contenu == devis()).id);
    await pose(t);
    expect(devis().etat, EtatFichier.ici);
    expect(find.bySemanticsLabel('Ouvrir Devis.pdf'), findsOne);
  });

  testWidgets("à vue unique, le document s'ouvre de lui-même puis disparaît", (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Max');
    await touche(t, 'Ouvrir Contrat.pdf');
    s.termine(
      'max',
      s.messages('max').firstWhere((m) => m.contenu is Document && (m.contenu as Document).vueUnique).id,
    );
    await pose(t);
    expect(find.text('Effacé en fermant'), findsOne);
    expect(s.messages('max').where((m) => m.contenu is Document), hasLength(1));
  });

  testWidgets('partager sa position se dit dans le fil, et s’arrête de là', (t) async {
    final s = await ouvre(t);
    await ecrans['lieu']!(t);
    await touche(t, find.text('8 h'));
    await touche(t, find.text('Partager en direct'));
    expect((s.messages('lina').last.contenu as Lieu).fin, heure.add(const Duration(hours: 8)));
    expect(s.partageVers('lina'), isFalse);
    await touche(t, find.bySemanticsLabel('Arrêter le partage'));
    expect((s.messages('lina').last.contenu as Lieu).fin, heure);
    expect(find.text('Partage terminé'), findsOne);
  });

  testWidgets('une photo se revoit avant de partir, avec un mot ou à voir une fois', (t) async {
    final s = await ouvre(t);
    final n = s.messages('max').length;
    await ecrans['envoiephoto']!(t);
    await touche(t, 'Ouvrir la photo');
    await touche(t, 'Précédent');
    expect(s.messages('max'), hasLength(n));
    await t.enterText(find.byType(EditableText).last, 'Vue du lac');
    await touche(t, 'Envoyer');
    expect((s.messages('max').last.contenu as Photo).mot, 'Vue du lac');
    await touche(t, 'Joindre');
    await touche(t, find.bySemanticsLabel(RegExp('^Photo')).last);
    await touche(t, 'Envoyer, à voir une seule fois');
    expect((s.messages('max').last.contenu as Photo).vueUnique, isTrue);
  });

  testWidgets('une photo refusée se dit, et reste là avec son mot', (t) async {
    final s = await ouvre(t);
    final n = s.messages('max').length;
    await ecrans['envoiephoto']!(t);
    await t.enterText(find.byType(EditableText).last, 'Vue du lac');
    s.refuse = true;
    await touche(t, 'Envoyer');
    expect(find.text('Photo non envoyée, à refaire'), findsOne);
    expect(find.text('Vue du lac'), findsOne);
    s.refuse = false;
    await touche(t, 'Envoyer');
    expect(s.messages('max'), hasLength(n + 1));
    expect(find.text('Toucher pour ouvrir'), findsNothing);
  });

  testWidgets('rendez-vous sûr : demandé, accepté, prolongé, fini', (t) async {
    final s = await ouvre(t);
    RendezVous r() => s.messages('lina').last.contenu as RendezVous;
    await ecrans['rdv']!(t);
    await touche(t, 'Commencer');
    expect((r().lieu, r().fin), ('Café du Port, avec Sam', heure.add(const Duration(hours: 2))));
    expect(find.text('Demande envoyée'), findsOne);
    s.accepteVeille('lina');
    await pose(t);
    expect(find.text('Position visible, recherche possible'), findsOne);
    await touche(t, find.text('+ 30 min'));
    expect(find.text('20:36'), findsOne);
    await touche(t, find.text('Je vais bien'));
    expect(r().etat, EtatVeille.finie);
    expect(find.text('+ 30 min'), findsNothing);
  });

  testWidgets('sans dire où, rien ne commence ; accepter est à droite', (t) async {
    await ouvre(t);
    await ecrans['rdv']!(t);
    await t.enterText(find.byType(EditableText).last, ' a ');
    await pose(t);
    await touche(t, 'Commencer');
    expect(find.text('Commencer'), findsOne);

    await ouvre(t);
    await discussion(t, 'Noé');
    expect(t.getCenter(find.text('Je veille')).dx, greaterThan(t.getCenter(find.text('Je ne peux pas')).dx));
    await touche(t, find.text('Je veille'));
    expect(find.text("Veille active jusqu'à 22:00"), findsOne);
  });
}
