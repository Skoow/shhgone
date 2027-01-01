import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/decompte.dart';
import 'package:shhgone/commun/temps.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  test('le temps qui reste, en mots', () {
    expect(rebours(const Duration(hours: 5, minutes: 42)), '5 h 42');
    expect(rebours(const Duration(minutes: 59)), '59 min');
    expect(rebours(const Duration(seconds: 45)), '45 s');
    expect(rebours(const Duration(seconds: -3)), '0 s');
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
    expect(find.text('1,8 Go, en attente'), findsOne);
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
}
