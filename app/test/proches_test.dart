import 'package:flutter/widgets.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/age.dart';
import 'package:shhgone/commun/avatar.dart';
import 'package:shhgone/commun/decompte.dart';
import 'package:shhgone/commun/feuille.dart';
import 'package:shhgone/theme/icones.dart';
import 'package:shhgone/commun/temps.dart';
import 'package:shhgone/commun/composants.dart';
import 'package:shhgone/ecrans/fiche.dart';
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

  testWidgets("la fin de l'épingle : dans les notes de qui l'a posée, sans dire de qui il vient", (t) async {
    final s = await ouvre(t);
    List<Message> notes() => s.messages(Discussion.idNotes);
    final l = s.messages('lina'), sienne = l.firstWhere((m) => m.epingle != null), n = notes().length;
    s.finEpingle('lina', sienne.id);
    expect(notes().length, n);
    final m = l.firstWhere((m) => m.de == 'lina' && m.contenu is Texte && m.epingle == null);
    // Une seule épingle par personne : la dernière.
    s.epingle('lina', l.firstWhere((x) => x.de == 'moi' && x.epingle == null).id, true);
    s
      ..epingle('lina', m.id, true)
      ..finEpingle('lina', m.id);
    expect(s.messages('lina').any((x) => x.id == m.id || x.id == sienne.id), isFalse);
    final note = notes().lastWhere((x) => x.garde);
    expect((note.de, note.repond, note.aDroite(s.moi.id)), ('', null, false));
    expect((note.heure, note.fin, note.reactions.isEmpty, note.epingle), (m.heure, null, true, null));
    await s.bloque('lina');
    await pose(t);
    await touche(t, 'Mes notes, pour moi seul, 1 nouvelle');
    expect(find.textContaining('Lina', findRichText: true).hitTestable(), findsNothing);
  });

  testWidgets('une note : un toucher ouvre son menu, sans réaction ni épingle ; elle part sans question', (t) async {
    final s = await ouvre(t);
    await ecrans['menunote']!(t);
    expect(find.text('Copier'), findsOne);
    expect(find.text('Épingler'), findsNothing);
    expect(find.bySemanticsLabel(RegExp('^Réagir')), findsNothing);
    final n = s.messages(Discussion.idNotes).length;
    expect(find.text('Répondre'), findsNothing);
    await touche(t, find.text('Supprimer'));
    expect(find.text('Note supprimée'), findsOne);
    await t.pump(const Duration(seconds: 6));
    await pose(t);
    expect(s.messages(Discussion.idNotes).length, n - 1);
  });

  testWidgets('les notes : du texte et ma voix, rien d’autre', (t) async {
    await ouvre(t);
    await ecrans['notes']!(t);
    expect(find.bySemanticsLabel('Message vocal'), findsOne);
    expect(find.bySemanticsLabel('Joindre'), findsNothing);
    expect(find.bySemanticsLabel('Appareil photo'), findsNothing);
  });

  testWidgets('glisser une note la supprime, et cinq secondes pour annuler', (t) async {
    final s = await ouvre(t);
    await ecrans['notes']!(t);
    final note = find.textContaining('rue du Lac', findRichText: true), n = s.messages(Discussion.idNotes).length;
    await t.drag(note, const Offset(-160, 0));
    await pose(t);
    expect(find.text('Annuler'), findsNothing);
    // Annuler pendant qu'elle s'en va, puis une fois partie.
    for (final attente in const [Duration.zero, Duration(seconds: 1)]) {
      await t.drag(note, const Offset(160, 0));
      await t.pump();
      await t.pump(const Duration(milliseconds: 400));
      await t.pump(attente);
      await t.pump();
      expect(note.evaluate().length, attente == Duration.zero ? 1 : 0);
      await touche(t, find.text('Annuler'));
      await t.pump(const Duration(seconds: 6));
      await pose(t);
      expect((note.evaluate().length, s.messages(Discussion.idNotes).length), (1, n));
    }
    await t.drag(note, const Offset(160, 0));
    await t.pump(const Duration(seconds: 6));
    await pose(t);
    expect(s.messages(Discussion.idNotes).length, n - 1);
  });

  testWidgets("l'épingle se retrouve dans la fiche, et ramène au message", (t) async {
    await ouvre(t);
    await discussion(t, 'Lina');
    expect(find.bySemanticsLabel(RegExp('^Message épinglé')), findsNothing);
    await touche(t, find.bySemanticsLabel(RegExp('^Lina.*voir la fiche')));
    expect(find.text('Ensuite, dans ses notes'), findsOne);
    await touche(t, find.text('Ensuite, dans ses notes'));
    expect(find.text('Ensuite, dans ses notes'), findsNothing);
    expect(find.textContaining('je prends le dessert', findRichText: true).hitTestable(), findsOne);
  });

  testWidgets('tenir Appels : plusieurs se suppriment, et toucher une ligne ne rappelle personne', (t) async {
    final s = await ouvre(t);
    await ecrans['appelschoix']!(t);
    final l = s.appels.where((a) => !s.cachee(a.avec)).toList(), n = s.appels.length;
    final avec = l.indexWhere((a) => a.enregistrement != null);
    expect(avec, isNonNegative);
    for (var i = 0; i <= avec; i++) {
      final ligne = find.byWidgetPredicate((w) => w is Touche && w.coche != null).at(i);
      await t.ensureVisible(ligne);
      await pose(t);
      await t.tapAt(t.getTopRight(ligne) + const Offset(-42, 26));
      await pose(t);
    }
    expect(find.text('${avec + 1} choisi${avec > 0 ? 's' : ''}'), findsOne);
    await touche(t, 'Supprimer');
    expect(find.text('Sur ce téléphone, avec 1 enregistrement'), findsOne);
    await touche(t, find.text('Supprimer'));
    expect(s.appels.length, n - avec - 1);
    expect(find.text('Choisir'), findsNothing);
  });

  testWidgets("les liens d'un groupe : créés, nommés, partagés, et supprimés sauf si l'on annule", (t) async {
    final s = await ouvre(t), partages = <Object?>[];
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('shhgone/systeme'), (c) async {
      partages.add(c.arguments);
      return null;
    });
    await ecrans['liengroupe']!(t);
    expect(find.text('Une seule utilisation'), findsOne);
    await touche(t, 'Plusieurs');
    await touche(t, '1 mois');
    expect(s.liensGroupe('famille'), isEmpty);
    s.refuse = true;
    await touche(t, 'Créer le lien');
    expect(find.text('Lien non créé, à refaire'), findsOne);
    s.refuse = false;
    await touche(t, 'Créer le lien');
    final l = s.liensGroupe('famille').single;
    expect((l.unique, l.fin), (false, s.maintenant.add(const Duration(days: 30))));
    expect(find.text('Encore 30 jours'), findsOne);
    expect(find.textContaining(l.lien), findsNothing);
    await touche(t, 'Partager le lien');
    expect(partages, ['https://${l.lien}']);

    // Le nom se garde en quittant le champ.
    await touche(t, 'Nommer le lien, Lien 1');
    await t.enterText(find.byType(EditableText).last, '  Voisins ');
    FocusManager.instance.primaryFocus!.unfocus();
    await pose(t);
    expect(s.liensGroupe('famille').single.nom, 'Voisins');

    // Plus aucun lien : on revient à la création, d'où l'annulation se voit aussi.
    await touche(t, 'Supprimer le lien');
    expect(find.text('Créer le lien'), findsOne);
    expect(find.text('Liens créés'), findsNothing);
    await touche(t, find.text('Annuler'));
    await touche(t, find.text('Liens créés'));
    expect(find.text('Encore 30 jours'), findsOne);
    await t.pump(const Duration(seconds: 6));
    expect(s.liensGroupe('famille'), hasLength(1));
    s.refuse = true;
    await touche(t, 'Supprimer le lien');
    await t.pump(const Duration(seconds: 6));
    await pose(t);
    await touche(t, find.text('Liens créés'));
    expect(find.text('Supprimé au retour du réseau'), findsOne);
    expect(find.bySemanticsLabel('Partager le lien'), findsNothing);
    s.refuse = false;
    await t.pump(const Duration(seconds: 16));
    expect(s.liensGroupe('famille'), isEmpty);
  });

  testWidgets('un nom de lien trop long finit par des points, loin des boutons', (t) async {
    for (final taille in [etroit, moyen]) {
      final s = await ouvre(t, taille: taille);
      await s.creeLien('famille', const Duration(days: 7), nom: 'Les voisins du rez-de-chaussée et du 1er');
      await ecrans['liengroupe']!(t);
      await touche(t, find.text('Liens créés'));
      final nom = find.textContaining('rez-de-chauss');
      expect(
        t.renderObject<RenderParagraph>(find.descendant(of: nom, matching: find.byType(RichText))).didExceedMaxLines,
        isTrue,
      );
      final crayon = find.descendant(of: find.bySemanticsLabel(RegExp('^Nommer le lien')), matching: find.byType(Ic));
      final rond = find.descendant(of: find.bySemanticsLabel('Copier le lien'), matching: find.byType(Ic));
      expect(t.getRect(rond).left - t.getRect(crayon).right, greaterThanOrEqualTo(18));
    }
  });

  testWidgets('deux sortes de liens, dans leur feuille ; un lien pour une personne part une fois servi', (t) async {
    final s = await ouvre(t);
    await ecrans['lienunique']!(t);
    await touche(t, 'Nouveau lien');
    await touche(t, 'Plusieurs');
    await touche(t, 'Créer le lien');
    expect(find.text('Encore 7 jours'), findsExactly(2));
    final l = s.liensGroupe('famille').singleWhere((l) => l.unique);
    s.arriveParLien('famille', l, const Personne(id: 'zoe', nom: 'Zoé', compte: 'zoe_m', teinte: 20));
    await pose(t);
    expect(s.liensGroupe('famille').single.unique, isFalse);
    expect(s.discussion('famille')!.entrees.last.parLien, 'Lien 1');
  });

  testWidgets('vingt liens au plus', (t) async {
    final s = await ouvre(t);
    await ecrans['liengroupe']!(t);
    for (var i = 0; i < s.liensMax; i++) {
      await s.creeLien('famille', const Duration(days: 7));
    }
    await pose(t);
    expect(find.text('20 liens au plus'), findsOne);
    expect(find.text('Créer le lien'), findsNothing);
  });

  testWidgets('une explication se referme seule', (t) async {
    await ouvre(t);
    await ecrans['explication']!(t);
    expect(find.byType(Idees), findsOne);
    await t.pump(const Duration(seconds: 10));
    await pose(t);
    expect(find.byType(Idees), findsNothing);
  });

  testWidgets('seuls les messages écrits s’épinglent', (t) async {
    final s = await ouvre(t);
    s.ecris('papa', const Document('devis.pdf', 1000, ref: 'devis'));
    await discussion(t, 'Papa');
    await t.longPress(find.text('devis.pdf'));
    await pose(t);
    expect(find.text('Répondre'), findsOne);
    expect(find.text('Épingler'), findsNothing);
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
    expect(find.text('Ensuite, dans ses notes'), findsOne);
    expect(find.text("S'efface"), findsNothing);
    expect(find.text('18:02').hitTestable(), findsWidgets);
    expect(find.text('18:03').hitTestable(), findsOne, reason: 'lu');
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

  testWidgets('la poignée de la barre ne touche aucune pastille', (t) async {
    for (final taille in [etroit, moyen]) {
      final s = await ouvre(t, taille: taille);
      await touche(t, 'Discussions');
      expect(s.demandes, isNotEmpty);
      final poignee = t.getRect(find.byWidgetPredicate((w) => w is Container && w.constraints?.maxWidth == 38));
      final bas = find.byWidgetPredicate((w) => w is Nombre && w.haut == 19);
      expect(bas, findsWidgets);
      for (final n in bas.evaluate()) {
        final r = t.getRect(find.byWidget(n.widget));
        expect(r.top - poignee.bottom, greaterThanOrEqualTo(3), reason: '$poignee $r');
      }
    }
  });

  testWidgets("l'âge est sur la photo ; photo, nom et nom de compte restent centrés", (t) async {
    for (final taille in [etroit, moyen]) {
      await ouvre(t, taille: taille);
      for (final ecran in ['fiche', 'profil']) {
        await ecrans[ecran]!(t);
        final photo = t.getRect(find.byWidgetPredicate((w) => w is Cadre || w is Avatar && w.taille == 108).last);
        final age = t.getRect(find.bySemanticsLabel(RegExp('^Sur Shhgone')));
        final compte = t.getRect(find.textContaining('@').hitTestable().first);
        expect(photo.center.dx, closeTo(taille.width / 2, .6));
        expect(compte.center.dx, closeTo(taille.width / 2, .6), reason: ecran);
        expect(age.overlaps(photo), isTrue);
        expect(age.center.dx, lessThan(photo.center.dx));
        expect(age.overlaps(compte), isFalse);
        await ouvre(t, taille: taille);
      }
    }
  });

  testWidgets('« Arrêter » est centré, sur le même verre que le reste', (t) async {
    for (final nuit in [false, true]) {
      await ouvre(t, nuit: nuit);
      await ecrans['enregistreautre']!(t);
      final texte = find.text('Arrêter'), fond = find.ancestor(of: texte, matching: find.byType(Verre)).first;
      expect((t.getCenter(texte) - t.getCenter(fond)).distance, lessThan(1));
      expect(t.getSize(fond).height, 44);
      await t.pumpWidget(const SizedBox());
      await t.pump(const Duration(minutes: 1));
    }
  });
}
