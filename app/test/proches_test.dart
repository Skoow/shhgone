import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/age.dart';
import 'package:shhgone/commun/decompte.dart';
import 'package:shhgone/commun/feuille.dart';
import 'package:shhgone/commun/temps.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/source.dart';
import 'package:shhgone/modele/reglages.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  test('le temps qui reste, en mots', () {
    for (final (d, mot) in const [
      (Duration(seconds: -3), '0 s'),
      (Duration(seconds: 42), '42 s'),
      (Duration(seconds: 59, milliseconds: 600), '1 min'),
      (Duration(minutes: 12), '12 min'),
      (Duration(hours: 2), '2 h'),
      (Duration(hours: 2, seconds: 30), '2 h'),
      (Duration(hours: 1, minutes: 5), '1 h 05'),
      (Duration(hours: 5, minutes: 42), '5 h 42'),
      (Duration(hours: 24), '1 jour'),
      (Duration(hours: 36), '2 jours'),
      (Duration(days: 7), '7 jours'),
    ]) {
      expect(rebours(d), mot);
    }
    expect(ilYa(heure.subtract(const Duration(days: 2, hours: 3)), heure), 'il y a 2 jours');
  });

  test("l'âge d'un compte compte les mois entiers", () {
    expect(moisDepuis(DateTime(2024, 3), heure), 33);
    expect(moisDepuis(DateTime(2026, 12, 25), heure), 0);
    expect(moisDepuis(DateTime(2027), heure), 0);
  });

  testWidgets("l'hexagone dit la date ; une identité jetable n'en a pas", (t) async {
    await ouvre(t);
    await ecrans['fiche']!(t);
    await touche(t, 'Sur Shhgone depuis mars 2024');
    expect(find.text('Sur Shhgone depuis mars 2024'), findsOne);
    await ouvre(t);
    await ecrans['horscontacts']!(t);
    expect(find.bySemanticsLabel(RegExp('^Sur Shhgone')), findsNothing);
  });

  testWidgets('les demandes sont dans Contacts, et leur nombre suit sur l’onglet', (t) async {
    final s = await ouvre(t);
    expect(find.bySemanticsLabel(RegExp('^Demandes')), findsNothing);
    expect(find.bySemanticsLabel('Contacts, 3 demandes'), findsOne);
    await ecrans['demandes']!(t);
    expect(find.text('Des contacts'), findsOne);
    await touche(t, 'Accepter Karim');
    await touche(t, 'Refuser Inès');
    await touche(t, 'Refuser Rando');
    expect(s.demandes, isEmpty);
    expect(find.text('Aucune demande'), findsOne);
  });

  testWidgets("l'ordre des onglets", (t) async {
    await ouvre(t);
    double x(String n) => t.getCenter(find.bySemanticsLabel(RegExp('^$n')).hitTestable().last).dx;
    final l = [
      for (final n in ['Appels', 'Carte', 'Contacts', 'Discussions', 'Réglages']) x(n),
    ];
    expect(l, [...l]..sort());
  });

  testWidgets('un message reçu ne défait pas la sélection', (t) async {
    final s = await ouvre(t);
    await t.longPress(find.bySemanticsLabel('Discussions').hitTestable().last);
    await pose(t);
    await touche(t, find.text('Lina').hitTestable());
    expect(find.text('1 choisie'), findsOne);
    s.arriveMessage('noe', const Texte('Coucou'));
    await pose(t);
    expect(find.text('1 choisie'), findsOne);
    await touche(t, 'Terminer');
    await discussion(t, 'Lina');
    await menu(t, 'Vers 20 h, je prends le dessert');
    await touche(t, 'Choisir');
    s.arriveMessage('lina', const Texte('Coucou'));
    await pose(t);
    expect(find.text('1 choisi'), findsOne);
  });

  testWidgets("épinglé, un message tient jusqu'à la fin de l'épingle ; retirée, il reprend son décompte", (t) async {
    final s = await ouvre(t);
    Message? m() => s.messages('lina').where((m) => m.epingle != null).firstOrNull;
    final id = m()!.id, fin = m()!.epingle!.$2;
    expect((m()!.fin, m()!.tenue), (fin, Message.dureeEpingle));
    s.epingle('lina', id, false);
    final libre = s.messages('lina').firstWhere((m) => m.id == id);
    expect((libre.fin!.isBefore(fin), libre.tenue), (true, libre.duree));
  });

  testWidgets("le lien d'un groupe : sa durée, et le remplacer coupe l'ancien", (t) async {
    final s = await ouvre(t);
    await ecrans['liengroupe']!(t);
    expect(s.dureeLien('famille'), const Duration(days: 7));
    await touche(t, 'Toujours');
    expect(s.dureeLien('famille'), isNull);
    final avant = s.lienGroupe('famille');
    await touche(t, 'Remplacer le lien');
    expect(s.lienGroupe('famille'), isNot(avant));
    expect(find.text(s.lienGroupe('famille')), findsOne);
  });

  testWidgets('une explication se referme seule', (t) async {
    await ouvre(t);
    await ecrans['explication']!(t);
    expect(find.byType(Idees), findsOne);
    await t.pump(const Duration(seconds: 10));
    await pose(t);
    expect(find.byType(Idees), findsNothing);
  });

  testWidgets('un rendez-vous presse dans les cinq dernières minutes', (t) async {
    final s = await ouvre(t);
    s.ecris('papa', RendezVous('Gare', heure.add(const Duration(minutes: 4)), veilleur: 'papa'));
    await discussion(t, 'Papa');
    Text encore() => t.widget<Text>(find.text('Encore 4 min'));
    expect(encore().style!.color, const Color(0xFFFFC247));
  });

  testWidgets('les infos d’un message ne donnent pas une heure que le moteur ignore', (t) async {
    await ouvre(t);
    await ecrans['infos']!(t);
    expect(find.text('Épinglé par Lina'), findsOne);
    expect(find.text("S'efface"), findsOne);
    expect(find.text('18:02').hitTestable(), findsWidgets);
    expect(find.bySemanticsLabel(RegExp('^Reçu')), findsOne);
    expect(find.text('Pas encore'), findsNothing);
  });

  testWidgets('On se rejoint : rien avant l’accord, une heure au plus, puis le fil le dit', (t) async {
    final s = await ouvre(t);
    await ecrans['rejointrecu']!(t);
    Rejoint x() => s.messages('papa').last.contenu as Rejoint;
    expect(find.byType(Decompte), findsNothing);
    await touche(t, find.text('Accepter'));
    expect(x().etat, EtatRejoint.active);
    expect(x().quand, s.maintenant.add(const Duration(hours: 1)));
    expect(find.textContaining('de vous'), findsWidgets);
    await touche(t, find.bySemanticsLabel(RegExp('^Arrêter le partage')).last);
    expect(x().etat, EtatRejoint.terminee);
    expect(find.text('Partage terminé'), findsOne);
    expect(find.bySemanticsLabel('Ouvrir la carte').hitTestable(), findsNothing);
  });

  testWidgets('une demande de rencontre se reprend', (t) async {
    final s = await ouvre(t);
    await ecrans['rejoint']!(t);
    await touche(t, find.text('Annuler'));
    expect((s.messages('lina').last.contenu as Rejoint).etat, EtatRejoint.annulee);
    expect(find.text('Demande annulée'), findsOne);
  });

  testWidgets('trouvable : chaque moyen se coupe, le mode strict les tient', (t) async {
    final s = await ouvre(t);
    await ecrans['trouvable']!(t);
    expect(find.text('Trouvable'), findsOne);
    await touche(t, find.text('Recherche par nom de compte'));
    await touche(t, find.text('Messages des membres de mes groupes'));
    expect(s.reglages.rang(Choix.demandes), 1);
    expect(s.reglages.rang(Choix.horsContacts), 1);
    expect(find.text('Introuvable'), findsOne);
    await touche(t, find.text('Mon lien'));
    await t.tapAt(const Offset(180, 40));
    await pose(t);
    expect(find.text('Trouvable'), findsOne);
    await touche(t, find.text('Mon lien'));
    expect(s.lienFin, isNull);
    s.regle(s.reglages.bascule(Cle.strict));
    await pose(t);
    await touche(t, find.text('Nouveaux Moments'));
    expect(s.reglages.rang(Choix.moments), 0);
    expect(find.text('Verrouillé par le mode strict'), findsOne);
  });

  testWidgets('un gros fichier qui repart : envoi, attente, annulé', (t) async {
    final s = await ouvre(t);
    await ecrans['grosenvoi']!(t);
    Document x() => s.messages('max').last.contenu as Document;
    expect(x().etat, EtatFichier.envoi);
    s.envoiFini('max', s.messages('max').last.id);
    await pose(t);
    expect(x().fin, s.maintenant.add(grosFichierGarde));
    expect(find.text('Pas encore téléchargé'), findsOne);
    final n = s.messages('max').length;
    await touche(t, find.bySemanticsLabel(RegExp("^Annuler l'envoi de Chantier.mov")));
    expect(s.messages('max').length, n - 1);
  });

  testWidgets("l'original n'est plus là : on le choisit de nouveau", (t) async {
    final s = await ouvre(t);
    await ecrans['grosabsent']!(t);
    expect(find.text('Fichier introuvable'), findsOne);
    await touche(t, find.text('Choisir le fichier'));
    expect((s.messages('max').last.contenu as Document).etat, EtatFichier.envoi);
  });

  for (final (ecran, bouton) in [
    ('grosperime', 'Renvoyer Chantier.mov'),
    ('grosplein', 'Renvoyer Chantier.mov'),
    ('grosintrouvable', 'Choisir le fichier'),
  ]) {
    testWidgets('$ecran : il repart à la place du premier', (t) async {
      final s = await ouvre(t);
      await ecrans[ecran]!(t);
      final n = s.messages('max').length;
      await touche(t, bouton);
      expect(s.messages('max').length, n);
      expect((s.messages('max').last.contenu as Document).etat, EtatFichier.envoi);
    });
  }

  testWidgets('un fichier introuvable : aucun bouton si la source ne sait pas choisir un fichier', (t) async {
    await ouvre(t, branchees: {...Fonction.values}..remove(Fonction.documents));
    await ecrans['grosintrouvable']!(t);
    expect(find.text('Plus sur ce téléphone'), findsOne);
    expect(find.text('Choisir le fichier'), findsNothing);
  });
}
