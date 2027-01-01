import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/essai/source_essai.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('écrire à un membre hors contacts : un seul message, puis on attend, sans appel', (t) async {
    final s = await ouvre(t);
    await ecrans['horscontacts']!(t);
    expect(s.discussions.any((d) => d.id == 'ines24'), isFalse);
    expect(find.bySemanticsLabel('Joindre'), findsNothing);
    expect(find.bySemanticsLabel('Message vocal'), findsNothing);
    s.refuse = true;
    await t.enterText(find.byType(EditableText).last, 'mot ' * 80);
    await pose(t);
    await touche(t, 'Envoyer');
    // Pas parti : il se voit, et se renvoie.
    expect(enMots(s.messages('ines24').single.contenu).length, lessThanOrEqualTo(200));
    expect(s.messages('ines24').single.etat, EtatEnvoi.echec);
    expect(find.byType(EditableText), findsOne);
    s.refuse = false;
    await t.longPress(find.textContaining('mot mot', findRichText: true).first);
    await pose(t);
    expect(find.text('Supprimer'), findsNothing);
    await touche(t, find.text('Renvoyer'));
    expect(s.messages('ines24').single.etat, EtatEnvoi.envoye);
    expect(s.discussions.any((d) => d.id == 'ines24'), isTrue);
    expect(find.text("En attente d'une réponse"), findsOne);
    expect(find.byType(EditableText), findsNothing);
    expect(find.bySemanticsLabel('Appeler'), findsNothing);
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
    expect(find.text('Appeler'), findsNothing);
    expect(find.textContaining("C'est bien"), findsNothing);
  });

  testWidgets('un membre écrit le premier : une discussion, pas une demande ; répondre ne l’ajoute pas', (t) async {
    final s = await ouvre(t);
    final avant = s.demandes.length;
    await ecrans['horsrecue']!(t);
    expect(s.demandes.length, avant);
    expect(find.text('Groupe Week-end au lac'), findsOne);
    await t.longPress(find.textContaining('ta voiture', findRichText: true).first);
    await pose(t);
    expect(find.text('Copier'), findsOne);
    expect(find.text('Répondre'), findsNothing);
    await t.tapAt(const Offset(180, 20));
    await pose(t);
    await t.enterText(find.byType(EditableText).last, 'Oui, deux places');
    await pose(t);
    await touche(t, 'Envoyer');
    expect(s.discussion('ines24')!.debut, isNull);
    expect(s.contacts.any((p) => p.id == 'ines24'), isFalse);
    expect(find.bySemanticsLabel('Appeler'), findsNothing);
    s.refuse = true;
    await touche(t, 'Ajouter');
    expect(find.text('Contact non ajouté'), findsOne);
    s.refuse = false;
    await touche(t, 'Ajouter');
    expect(s.contacts.any((p) => p.id == 'ines24'), isTrue);
    expect(find.text('Hors contacts'), findsNothing);
    expect(find.bySemanticsLabel('Appeler'), findsOne);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets("le lien d'un groupe : son nom, la demande, puis l'attente", (t) async {
    final s = await ouvre(t);
    await ecrans['rejoindre']!(t);
    expect(find.text('Voisins du 12'), findsOne);
    s.refuse = true;
    await touche(t, 'Demander à entrer');
    expect(find.text('Pas de réseau'), findsOne);
    s.refuse = false;
    await touche(t, 'Réessayer');
    expect(find.text("En attente d'une réponse"), findsOne);
    expect(find.text('Demander à entrer'), findsNothing);
    await t.tapAt(const Offset(180, 20));
    await pose(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Demandes de contact')));
    expect(find.text('Voisins du 12'), findsOne);
  });

  testWidgets('cent demandes attendent déjà : la demande se dit trop tôt, sans bouton mort', (t) async {
    (await ouvre(t)).tropDeDemandes = true;
    await ecrans['rejoindre']!(t);
    await touche(t, 'Demander à entrer');
    expect(find.text("Trop de demandes pour l'instant, réessayez plus tard"), findsOne);
    expect(find.text('Demander à entrer'), findsNothing);
  });

  testWidgets('un lien qui ne mène plus nulle part se dit, sans bouton mort', (t) async {
    await ouvre(t);
    await onglet(t, 'Contacts');
    await t.enterText(find.byType(EditableText).first, 'shhgone.com/g#${'A' * 22}');
    await pose(t);
    await touche(t, 'Ouvrir ce groupe');
    expect(find.text('Ce lien ne marche plus'), findsOne);
    expect(find.text('Demander à entrer'), findsNothing);
    expect(codeDeLien('shhgone.com/g#${'A' * 22}'), isNull);
    expect(codeDeGroupe(SourceEssai.lienConnu)?.length, 22);
  });

  testWidgets("demandes d'entrée : accepter, refuser, puis la page vide propose le lien", (t) async {
    final s = await ouvre(t);
    await ecrans['entrees']!(t);
    await touche(t, 'Accepter Marie');
    expect(s.discussion('famille')!.membres.any((p) => p.id == 'marie_d'), isTrue);
    expect(find.text('Tout accepter'), findsNothing);
    await touche(t, 'Refuser Marius');
    expect(find.text('Aucune demande'), findsOne);
    await touche(t, 'Partager le lien');
    expect(find.text('Lien du groupe'), findsOne);
  });

  testWidgets('les deux réglages : à un administrateur seulement, et ils tiennent les membres', (t) async {
    final s = await ouvre(t);
    await ecrans['fichegroupe']!(t);
    await vers(t, find.text('Invitations par les membres'));
    expect(s.discussion('famille')!.membresInvitent, isFalse);
    await vers(t, find.text('Accepter chaque arrivée'));
    expect(s.discussion('famille')!.accord, isFalse);
    expect(find.text('Un invité entre aussitôt'), findsOne);
    s.administre('famille', 'moi', false);
    await pose(t);
    expect(find.text('Choisi par les administrateurs'), findsOne);
    await touche(t, find.text('Accepter chaque arrivée'));
    expect(s.discussion('famille')!.accord, isFalse);
    expect(find.text('Lien'), findsNothing);
    await t.drag(find.byType(Scrollable).last, const Offset(0, 2000));
    await pose(t);
    await touche(t, 'Inviter');
    expect(find.text('Lina'), findsNothing);
  });
}
