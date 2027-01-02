import 'package:flutter/rendering.dart';

import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/champ.dart';
import 'package:shhgone/commun/plan.dart';
import 'package:shhgone/commun/route.dart';
import 'package:shhgone/ecrans/historique.dart';
import 'package:shhgone/essai/paysage.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('les onglets changent la page, et les appels manqués sont vus en la quittant', (t) async {
    final s = await ouvre(t);
    expect(find.bySemanticsLabel('Appels, 1 manqué'), findsOne);
    await onglet(t, 'Appels');
    expect(find.text('Enregistrés').hitTestable(), findsOne);
    expect(s.appels.where((a) => a.neuf), hasLength(1));
    await onglet(t, 'Contacts');
    expect(find.text('@papa_h').hitTestable(), findsOne);
    expect(s.appels.where((a) => a.neuf), isEmpty);
    expect(find.bySemanticsLabel('Appels, 1 manqué'), findsNothing);
  });

  testWidgets('chercher, sans accent ni majuscule', (t) async {
    await ouvre(t);
    await t.enterText(find.byType(EditableText).first, 'noe');
    await pose(t);
    expect(find.text('Noé'), findsOne);
    expect(find.text('Max'), findsNothing);
    await touche(t, 'Effacer la recherche');
    expect(find.text('Max'), findsOne);
  });

  testWidgets('ouvrir une discussion, puis revenir au doigt', (t) async {
    await ouvre(t);
    await discussion(t, 'Max');
    expect(find.text('Discussions').hitTestable(), findsNothing);
    // Un petit geste ne suffit pas ; un grand ramène à la liste.
    await t.dragFrom(const Offset(5, 400), const Offset(60, 0));
    await pose(t);
    expect(find.text('Discussions').hitTestable(), findsNothing);
    await t.dragFrom(const Offset(5, 400), const Offset(260, 0));
    await pose(t);
    expect(find.text('Discussions').hitTestable(), findsWidgets);
  });

  testWidgets('écrire, répondre en tirant, puis effacer', (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Lina');
    expect(s.discussion('lina')!.nonLus, 0);
    expect(find.bySemanticsLabel('Envoyer'), findsNothing);
    await t.enterText(find.byType(EditableText), '  Bien reçu 👍 ');
    await pose(t);
    await touche(t, 'Envoyer');
    expect((s.messages('lina').last.contenu as Texte).texte, 'Bien reçu 👍');

    final merci = find.text('Parfait, merci\u202f!', findRichText: true);
    await t.drag(merci, const Offset(120, 0));
    await pose(t);
    expect(find.bySemanticsLabel('Annuler la réponse'), findsOne);
    await t.enterText(find.byType(EditableText), 'Avec plaisir');
    await pose(t);
    await touche(t, 'Envoyer');
    expect(s.messages('lina').last.repond, ('lina', 'Parfait, merci !'));

    await menu(t, 'Avec plaisir');
    await touche(t, find.text('Supprimer'));
    await touche(t, find.text('Pour les deux'));
    await pose(t);
    await pose(t);
    expect(find.text('Avec plaisir', findRichText: true), findsNothing);
  });

  testWidgets("un message pas encore lu se modifie, un message lu non", (t) async {
    await ouvre(t);
    await discussion(t, 'Max');
    await menu(t, 'Le dossier est parti');
    expect(find.text('Modifier'), findsNothing);
    final s = await ouvre(t);
    await t.dragFrom(const Offset(200, 500), const Offset(0, -400));
    await pose(t);
    await discussion(t, 'Sarah');
    await menu(t, "Je t'envoie l'adresse");
    await touche(t, find.text('Modifier'));
    await t.enterText(find.byType(EditableText), "Voici l'adresse");
    await pose(t);
    await touche(t, 'Envoyer');
    expect(s.messages('sarah').where((m) => m.modifie), hasLength(1));
    expect(find.text('modifié'), findsOne);
  });

  testWidgets('réagir et épingler', (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Lina');
    await menu(t, 'Le code de la porte\u202f: 4817');
    await touche(t, 'Réagir : merci');
    expect(s.messages('lina').last.reactions, {
      'moi': {'🙏'},
    });
    await menu(t, 'Le code de la porte\u202f: 4817');
    await touche(t, find.text('Épingler'));
    expect(s.messages('lina').last.epingle?.$1, 'moi');
  });

  testWidgets('à deux, une réaction chacun ; dans un groupe, celles des autres se reprennent en plus', (t) async {
    final s = await ouvre(t);
    Set<String> miennes(String d) => s.messages(d).last.reactions['moi'] ?? {};
    s.ecris('max', const Texte('un'));
    final x = s.messages('max').last.id;
    s
      ..reagis('max', x, '👍')
      ..reagis('max', x, '🙏');
    expect(miennes('max'), {'🙏'});
    s.reagis('max', x, '🙏');
    expect(miennes('max'), isEmpty);
  });

  testWidgets("dans un groupe, seul l'auteur supprime pour tous", (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Famille');
    s.ecris('famille', const Texte('Le mien'));
    await pose(t);
    await menu(t, 'Le mien');
    await touche(t, find.text('Supprimer'));
    expect(find.text('Supprimé chez tous les membres'), findsOne);
    await t.tapAt(const Offset(200, 60));
    await pose(t);
    final autre = s.messages('famille').lastWhere((m) => m.de != 'moi' && m.contenu is Texte);
    await menu(t, enMots(autre.contenu));
    await touche(t, find.text('Supprimer'));
    expect(find.text('Seulement pour vos propres messages'), findsOne);
    await touche(t, find.text('Pour tous'));
    expect(s.messages('famille').map((m) => m.id), contains(autre.id));
    await touche(t, find.text('Pour moi'));
    expect(s.messages('famille').map((m) => m.id), isNot(contains(autre.id)));
  });

  testWidgets('un groupe pas créé est dit, et rien de la saisie ne se perd', (t) async {
    final s = await ouvre(t);
    await ecrans['nvgroupe']!(t);
    await t.enterText(find.byType(EditableText).last, 'Voyage');
    await pose(t);
    s.refuse = true;
    await touche(t, find.text('Créer le groupe'));
    expect(find.text('Groupe non créé'), findsOne);
    expect(find.text('Voyage'), findsOne);
    expect(s.discussions.where((d) => d.nom == 'Voyage'), isEmpty);
    s.refuse = false;
    await touche(t, find.text('Créer le groupe'));
    expect(s.discussions.where((d) => d.nom == 'Voyage'), hasLength(1));
  });

  testWidgets("retiré du groupe pendant qu'on regarde la fiche d'un membre, son thème ou son historique", (t) async {
    for (final ou in ['membre', 'Thème', 'histo']) {
      final s = await ouvre(t);
      if (ou == 'histo') {
        unawaited(
          t
              .state<NavigatorState>(find.byType(Navigator).first)
              .push(PageGlisse<void>((_) => const EcranHistorique('famille'))),
        );
        await pose(t);
      } else {
        await ecrans[ou == 'membre' ? 'membre' : 'fichegroupe']!(t);
        if (ou == 'Thème') await touche(t, find.text('Thème').hitTestable());
      }
      s.quitte('famille');
      await pose(t);
      expect(t.takeException(), isNull, reason: ou);
    }
  });

  testWidgets('voter, puis changer de vote', (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Famille');
    Set<String> votes(int i) =>
        (s.messages('famille').firstWhere((m) => m.contenu is Sondage).contenu as Sondage).reponses[i].votants;
    await touche(t, 'Un ciné, 1 vote');
    expect(votes(0), {'papa'});
    expect(votes(1), {'max', 'moi'});
  });

  testWidgets('créer un sondage', (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Famille');
    await touche(t, 'Joindre');
    await touche(t, 'Sondage');
    for (final (i, x) in ['On part quand ?', 'Samedi', 'Dimanche'].indexed) {
      await t.enterText(find.byType(EditableText).at(i + 1), x);
      await pose(t);
    }
    await t.ensureVisible(find.text('Envoyer'));
    await touche(t, find.text('Envoyer'));
    expect((s.messages('famille').last.contenu as Sondage).reponses, hasLength(2));
  });

  testWidgets('une catégorie ne montre que ses discussions', (t) async {
    await ouvre(t);
    await touche(t, 'Tous. Toucher pour gérer les catégories');
    await touche(t, find.bySemanticsLabel(RegExp('^Travail,')));
    expect(find.text('Max'), findsOne);
    expect(find.text('Lina'), findsNothing);
  });

  testWidgets('répondre aux demandes', (t) async {
    final s = await ouvre(t);
    await ecrans['demandes']!(t);
    await touche(t, 'Refuser Karim');
    await touche(t, 'Accepter Inès');
    expect(s.demandes, hasLength(1));
  });

  testWidgets('le thème ne suit plus le téléphone une fois choisi', (t) async {
    final s = await ouvre(t, nuit: true);
    await onglet(t, 'Réglages');
    await touche(t, find.text('Thème automatique'));
    expect(s.reglages.jour, Jour.nuit);
    await touche(t, find.text('Thème nuit'));
    expect(s.reglages.jour, Jour.jour);
  });

  test('chercher ignore accents et majuscules', () => expect(nu('Noé ÉLÈVE œuf'), 'noe eleve oeuf'));

  testWidgets('créer, modifier puis supprimer une catégorie', (t) async {
    final s = await ouvre(t);
    await ecrans['catnv']!(t);
    await t.enterText(find.byType(EditableText).last, 'Voisins');
    await pose(t);
    await touche(t, 'Awa');
    await touche(t, find.text('Créer'));
    expect(s.categories.last.nom, 'Voisins');
    expect(s.categories.last.discussions, {'awa'});
    // La liste s'ouvre sur la catégorie créée.
    expect(find.text('Lina'), findsNothing);
    await touche(t, 'Tous');
    await touche(t, 'Tous. Toucher pour gérer les catégories');
    await touche(t, 'Modifier');
    await touche(t, find.bySemanticsLabel(RegExp('^Modifier Voisins')));
    await touche(t, find.text('Supprimer').last);
    expect(s.categories, hasLength(4));
  });

  testWidgets('nommer puis supprimer un enregistrement', (t) async {
    final s = await ouvre(t);
    await ecrans['nomme']!(t);
    await t.enterText(find.byType(EditableText).last, 'Devis');
    await touche(t, find.text('Terminé'));
    expect(find.textContaining('Devis'), findsOne);
    await touche(t, "Supprimer l'enregistrement");
    expect(s.appels.first.enregistrement, isNull);
    await touche(t, find.text('Annuler'));
    expect(s.appels.first.enregistrement!.nom, 'Devis');
  });

  testWidgets('le mode strict tient ses réglages, puis les rend', (t) async {
    final s = await ouvre(t);
    s.regle(s.reglages.bascule(Cle.saisie));
    await ecrans['strict']!(t);
    expect(find.text('Uniquement par mon QR code'), findsOne);
    expect([s.reglages.actif(Cle.enLigne), s.reglages.rang(Choix.demandes)], [false, 1]);
    await touche(t, find.text('Invitations aux groupes'));
    expect(find.text('Verrouillé par le mode strict'), findsOne);
    await touche(t, find.text('Mode strict'));
    expect(
      [s.reglages.actif(Cle.enLigne), s.reglages.actif(Cle.saisie), s.reglages.rang(Choix.demandes)],
      [true, false, 0],
    );
  });

  testWidgets('une plage personnelle de « Ne pas déranger »', (t) async {
    final s = await ouvre(t);
    await ecrans['plage']!(t);
    await t.enterText(find.byType(EditableText).first, '25:00');
    await pose(t);
    await touche(t, find.text('Enregistrer'));
    expect(s.reglages.rang(Choix.horaires), 1);
    await t.enterText(find.byType(EditableText).first, '23:15');
    await pose(t);
    await touche(t, find.text('Enregistrer'));
    expect(s.reglages.calme, (23 * 60 + 15, 6 * 60 + 45));
  });

  testWidgets('un nom de compte pris est refusé', (t) async {
    final s = await ouvre(t);
    await ecrans['compte']!(t);
    await t.enterText(find.byType(EditableText), 'Lina');
    await pose(t);
    await touche(t, find.text('Changer'));
    expect(find.text('Déjà pris'), findsOne);
    await t.enterText(find.byType(EditableText), 'hugo_m');
    await pose(t);
    await touche(t, find.text('Changer'));
    expect(s.moi.compte, 'hugo_m');
  });

  testWidgets('bloquer efface la discussion et ferme sa conversation', (t) async {
    final s = await ouvre(t);
    await ecrans['bloquer']!(t);
    await touche(t, find.text('Bloquer').last);
    expect(s.discussion('lina'), isNull);
    expect(s.contacts.any((p) => p.id == 'lina'), false);
    expect(find.text('Discussions'), findsWidgets);
  });

  testWidgets('créer un groupe : les personnes sont invitées, pas ajoutées', (t) async {
    final s = await ouvre(t);
    await ecrans['nvgroupe']!(t);
    await t.enterText(find.byType(EditableText).last, 'Voyage');
    await pose(t);
    await touche(t, find.text('Créer le groupe'));
    final g = s.discussions.firstWhere((d) => d.nom == 'Voyage');
    expect(g.membres, [s.moi]);
    expect(g.invites.map((p) => p.id), {'awa', 'lina'});
  });

  testWidgets('appeler, couper le micro, réduire, revenir par la barre, raccrocher', (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Lina');
    await touche(t, 'Appeler');
    expect(s.appel!.etat, EtatDirect.enCours);
    expect(s.appel!.camera, false);
    await touche(t, 'Couper le micro');
    expect(s.appel!.coupe, true);
    await touche(t, "Réduire l'appel");
    expect(find.text('Raccrocher').hitTestable(), findsNothing);
    await touche(t, 'Retour');
    expect(find.text('Discussions').hitTestable(), findsWidgets);
    await touche(t, "Revenir à l'appel, Lina");
    await touche(t, find.text('Raccrocher'));
    expect(s.appel, isNull);
    expect(find.text('Discussions').hitTestable(), findsWidgets);
  });

  testWidgets('un appel reçu arrive par-dessus tout ; le refuser rend la page', (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Max');
    s.recois('lina');
    await pose(t);
    // Accepter à gauche, refuser à droite.
    final oui = t.getCenter(find.text('Accepter')), non = t.getCenter(find.text('Refuser'));
    expect(oui.dx, lessThan(non.dx));
    await touche(t, find.text('Refuser'));
    expect(s.appel, isNull);
    expect(find.text('Le dossier est parti', findRichText: true), findsOne);
  });

  testWidgets("l'appel finit pendant qu'une feuille est ouverte", (t) async {
    final s = await ouvre(t);
    await ecrans['ajout']!(t);
    s.raccroche();
    await pose(t);
    expect(find.text("Ajouter à l'appel"), findsNothing);
    expect(find.text('Discussions').hitTestable(), findsWidgets);
  });

  testWidgets("sans réseau, créer un compte ne dit pas que le nom est pris", (t) async {
    final s = await ouvre(t);
    await ecrans['creer']!(t);
    s.refuse = true;
    await touche(t, 'Suivant');
    expect(find.text('Déjà pris'), findsNothing);
    expect(find.text('Pas de réseau'), findsOne);
    s.refuse = false;
    await touche(t, 'Suivant');
    expect(find.text('@hugom2'), findsOne);
  });

  testWidgets('créer un compte : nom pris refusé, accord obligatoire, clé montrée puis guide', (t) async {
    final s = await ouvre(t);
    await ecrans['bienvenue']!(t);
    await touche(t, 'Créer un compte');
    await t.enterText(find.byType(EditableText), 'lina');
    await pose(t);
    await touche(t, 'Suivant');
    expect(find.text('Déjà pris'), findsOne);
    await t.enterText(find.byType(EditableText), 'nouveau');
    await pose(t);
    await touche(t, 'Suivant');
    await touche(t, 'Créer mon compte');
    expect(find.text('Clé de récupération'), findsNothing);
    await touche(t, "J'ai au moins 15 ans et j'accepte les conditions");
    await touche(t, 'Créer mon compte');
    expect(find.text('K7QF'), findsOne);
    await gardeClef(t);
    expect(s.porte, Porte.bienvenue);
    await touche(t, find.text('Passer'));
    expect(s.porte, Porte.ouverte);
    expect(s.moi.compte, 'nouveau');
  });

  testWidgets('se déconnecter vide tout ; la clé collée entière rouvre', (t) async {
    final s = await ouvre(t);
    await ecrans['avecle']!(t);
    expect(s.discussions, isEmpty);
    await t.enterText(find.byType(EditableText).first, 'aaaa-bbbb-cccc-dddd-eeee-ffff-gggg-hhhh');
    await pose(t);
    await touche(t, find.text('Continuer'));
    expect(find.text("Cette clé n'ouvre aucun compte"), findsOne);
    await t.enterText(find.byType(EditableText).first, 'k7qf-3mwx-9rtb-h2vn-6pdz-4cse-r3pg-0eft');
    await pose(t);
    await touche(t, find.text('Continuer'));
    // Le compte est sur un autre téléphone : son code, et rien d'autre.
    await t.enterText(find.byType(EditableText), '00000000');
    await pose(t);
    await touche(t, find.text('Continuer'));
    expect(find.text('Code faux ou périmé'), findsOne);
    expect(s.porte, Porte.bienvenue);
    await t.enterText(find.byType(EditableText), '79136865');
    await pose(t);
    await touche(t, find.text('Continuer'));
    expect(s.porte, Porte.ouverte);
  });

  testWidgets("fermée à clé, l'app ne laisse rien voir", (t) async {
    final s = await ouvre(t);
    await discussion(t, 'Lina');
    s.verrouille();
    await t.pump();
    await t.pump(const Duration(milliseconds: 400));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('Lina'), findsNothing);
    await touche(t, 'Déverrouiller avec Face ID');
    expect(find.text('Lina'), findsWidgets);
  });

  testWidgets('changer son nom affiché', (t) async {
    final s = await ouvre(t);
    await ecrans['profil']!(t);
    await t.enterText(find.byType(EditableText).last, 'Hugo M.');
    await touche(t, 'Retour');
    expect(s.moi.nom, 'Hugo M.');
  });

  testWidgets('un Moment écrit part à une catégorie, puis se change et se supprime', (t) async {
    final s = await ouvre(t);
    await ecrans['momecrit']!(t);
    await touche(t, 'OK');
    await calcule(t);
    await touche(t, 'Amis, 2');
    await touche(t, find.text('Partager').last);
    final m = s.mesMoments.single;
    expect(m.pour, ['Amis']);
    expect((m.public, m.instant, m.ecran.inSeconds), (false, false, 5));
    expect(m.image!.length, greaterThan(1000));
    await touche(t, 'Mon Moment, encore 3 jours');
    await touche(t, 'Visible par Amis. Changer');
    await touche(t, 'Public');
    expect(s.mesMoments.single.public, isTrue);
    await touche(t, 'Privé');
    expect(s.mesMoments.single.public, isFalse);
    expect(s.mesMoments.single.pour, isEmpty);
    await touche(t, 'Terminé');
    await touche(t, find.text('Supprimer'));
    expect(s.mesMoments, isEmpty);
    expect(find.text('Contacts').hitTestable(), findsWidgets);
  });

  testWidgets('vu par : tirer vers la gauche écrit, vers la droite ajoute', (t) async {
    final s = await ouvre(t);
    await ecrans['mommien']!(t);
    s.vuPar(const Personne(id: 'ines24', nom: 'Inès', compte: 'ines24'));
    await pose(t);
    await touche(t, 'Vu par 3');
    // La ligne montre ses deux gestes, une fois.
    await t.pump(const Duration(seconds: 3));
    await pose(t);
    // Un contact ne s'ajoute pas : la ligne résiste.
    await t.drag(find.text('Awa'), const Offset(150, 0));
    await pose(t);
    expect(find.text('Vu par 3'), findsWidgets);
    await t.drag(find.text('Inès'), const Offset(150, 0));
    await pose(t);
    expect(s.demandee('ines24'), isTrue);
    await t.drag(find.text('Awa'), const Offset(-150, 0));
    await pose(t);
    expect(find.text('Vu par 3'), findsNothing);
    expect(find.text('Message'), findsOneWidget);
  });

  testWidgets('un Moment passe au suivant, se ferme, et sa réponse part dans la discussion', (t) async {
    final s = await ouvre(t);
    await ecrans['momlina']!(t);
    expect(find.text('Enfin arrivés'), findsOneWidget);
    await t.pump(const Duration(seconds: 5));
    await pose(t);
    expect(find.text('Enfin arrivés'), findsNothing);
    await t.pump(const Duration(seconds: 5));
    await pose(t);
    expect(s.momentsVus('lina'), isTrue);
    await touche(t, 'Moment de Lina, déjà vu, encore 2 jours');
    await t.enterText(find.byType(EditableText), 'Bien arrivés ?');
    // Le temps s'arrête pendant qu'on écrit.
    await t.pump(const Duration(seconds: 12));
    await t.testTextInput.receiveAction(TextInputAction.send);
    await pose(t);
    expect(s.messages('lina').last.repond, ('lina', 'Moment : Enfin arrivés'));
    expect(find.textContaining('Bien arrivés', findRichText: true), findsWidgets);
  });

  testWidgets("flouter ne prend pas un simple toucher pour un rond, et l'image rendue est neuve", (t) async {
    final s = await ouvre(t);
    await ecrans['momretouche']!(t);
    await touche(t, 'Flouter');
    final centre = t.getCenter(find.bySemanticsLabel('Image'));
    await t.tapAt(centre);
    await pose(t);
    await touche(t, 'Défaire');
    final d = await t.startGesture(centre);
    for (final o in const [Offset(60, 0), Offset(0, 60), Offset(-60, 0), Offset(0, -55)]) {
      await d.moveBy(o);
    }
    await d.up();
    await touche(t, 'OK');
    await calcule(t);
    expect(find.text('Modifiée'), findsOne);
    await touche(t, 'Choisir qui le voit');
    await touche(t, find.text('Partager').last);
    expect(s.mesMoments.single.modifie, isTrue);
    expect(s.mesMoments.single.image, isNot(paysage));
  });

  testWidgets("l'appel à l'aide demande un geste entier", (t) async {
    final s = await ouvre(t);
    await onglet(t, 'Carte');
    final depart = t.getTopLeft(find.bySemanticsLabel("Appel à l'aide à la famille")) + const Offset(44, 30);
    await t.dragFrom(depart, const Offset(180, 0));
    await pose(t);
    expect(s.aide, isFalse);
    await t.dragFrom(depart, const Offset(330, 0));
    await pose(t);
    expect(s.aide, isTrue);
    await touche(t, find.text('Je vais bien'));
    expect(s.aide, isFalse);
  });

  testWidgets('un endroit se cherche, et son repère se tire', (t) async {
    final s = await ouvre(t);
    await ecrans['lieunv']!(t);
    await touche(t, find.text('École'));
    await touche(t, 'Ajouter');
    expect(s.endroits, hasLength(2), reason: "pas d'adresse, pas d'endroit");
    await t.enterText(find.byType(EditableText).last, '14 rue li');
    await pose(t);
    await touche(t, find.text('14 rue des Lilas'));
    final plan = t.getCenter(find.byType(Plan).last);
    // Quelques pas : la même adresse, le repère à la bonne porte.
    await t.dragFrom(plan - const Offset(0, 20), const Offset(8, 0));
    await pose(t);
    expect(find.text('14 rue des Lilas'), findsOneWidget);
    await t.dragFrom(plan - const Offset(0, 20), const Offset(110, 0));
    await pose(t);
    expect(find.text('14 rue des Lilas'), findsNothing);
    await touche(t, 'Ajouter');
    expect(s.endroits.last.nom, 'École');
    expect(s.cercles.first.endroits, contains(s.endroits.last.id));
  });

  testWidgets('ne plus partager ma position avec quelqu’un, et cela se rattrape', (t) async {
    final s = await ouvre(t);
    await ecrans['confid']!(t);
    await touche(t, 'Ne plus partager ma position avec Papa');
    expect(s.partageVers('papa'), isFalse);
    expect(find.text('Personne'), findsOne);
    await touche(t, find.text('Annuler'));
    expect(s.partageVers('papa'), isTrue);
  });

  testWidgets('un trajet se rejoue seul, se parcourt au doigt et se garde', (t) async {
    final s = await ouvre(t);
    await ecrans['trajet']!(t);
    expect(find.text('Arrivée à 17:34'), findsOneWidget);
    await t.pump(const Duration(milliseconds: 600));
    await pose(t);
    expect(find.text('Arrivée à 17:34'), findsNothing);
    await touche(t, 'Mettre en pause');
    await touche(t, 'Étapes');
    await touche(t, find.text('Gare du Nord'));
    expect(find.text('08:26'), findsOneWidget);
    await touche(t, find.text('72 h'));
    await touche(t, 'Enregistrer');
    await touche(t, 'Enregistrer');
    expect(s.trajetsGardes, hasLength(2));
  });

  testWidgets('une catégorie tenue se déplace, tirée elle se supprime, et la vue la suit', (t) async {
    final s = await ouvre(t);
    await ecrans['categories']!(t);
    List<String> noms() => [for (final k in s.categories) k.nom];
    final d = await t.startGesture(t.getCenter(find.text('Amis').last));
    await t.pump(const Duration(milliseconds: 420));
    await d.moveBy(const Offset(0, -60));
    await t.pump();
    await d.moveBy(const Offset(0, -56));
    await pose(t);
    await d.up();
    await pose(t);
    expect(noms(), ['Conversations', 'Amis', 'Groupes', 'Travail']);
    await t.drag(find.text('Groupes').last, const Offset(200, 0));
    await pose(t);
    expect(noms(), ['Conversations', 'Amis', 'Travail']);
    await touche(t, find.text('Annuler'));
    await touche(t, 'Modifier');
    await t.drag(find.bySemanticsLabel('Déplacer Conversations'), const Offset(0, 62));
    await pose(t);
    expect(noms(), ['Amis', 'Conversations', 'Groupes', 'Travail']);
    await touche(t, 'Fermer');
    await touche(t, find.bySemanticsLabel(RegExp('^Amis,')));
    expect(find.text('Papa').hitTestable(), findsNothing);
    await t.longPress(find.bySemanticsLabel(RegExp('^Amis,')));
    await pose(t);
    await touche(t, find.text('Supprimer'));
    expect(find.text('Papa').hitTestable(), findsOne);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets("ranger une discussion depuis son appui long, puis choisir l'icône et la couleur", (t) async {
    final s = await ouvre(t);
    await ecrans['ranger']!(t);
    await touche(t, 'Travail');
    await touche(t, 'Amis');
    expect(s.categories.skip(2).map((k) => k.contient(s.discussion('lina')!)), [true, false]);
    await touche(t, find.text('Nouvelle catégorie'));
    await t.enterText(find.byType(EditableText).last, 'Sorties');
    await touche(t, 'Bébé');
    await touche(t, 'Vert');
    await touche(t, find.text('Créer'));
    final k = s.categories.last;
    expect((k.dessin, k.teinte, k.discussions.single), ('baby', 6, 'lina'));
  });

  testWidgets('les discussions cachées se referment, les archivées reviennent', (t) async {
    final s = await ouvre(t);
    await ecrans['cachees']!(t);
    await touche(t, find.text('Masquer'));
    expect(s.cachees, isEmpty);
    await ecrans['archivespage']!(t);
    final n = s.archivees.length;
    await touche(t, find.bySemanticsLabel(RegExp('^Remettre Max')));
    expect(s.archivees, hasLength(n - 1));
  });

  testWidgets("tenue pendant qu'elle arrive, une bulle garde sa largeur et ses lignes", (t) async {
    const texte = 'Je passe prendre le pain en rentrant, puis on part tous ensemble vers le lac avant la nuit';
    final s = await ouvre(t, taille: petit);
    await ecrans['conversation']!(t);
    s.ecris('lina', const Texte(texte));
    await t.pump();
    await t.pump(const Duration(milliseconds: 50));
    final f = find.text(texte, findRichText: true);
    RenderParagraph mots(Finder x) =>
        t.renderObject<RenderParagraph>(find.descendant(of: x, matching: find.byType(RichText), matchRoot: true).first);
    Set<double> lignes(RenderParagraph p) => {
      for (final b in p.getBoxesForSelection(const TextSelection(baseOffset: 0, extentOffset: texte.length))) b.top,
    };
    final ici = t.getTopLeft(f), g = await t.startGesture(t.getCenter(f));
    final large = mots(f).size, avant = lignes(mots(f));
    expect(avant.length, greaterThan(1));
    for (var i = 0; i < 70 && f.evaluate().length < 2; i++) {
      await t.pump(const Duration(milliseconds: 16));
      expect(mots(f.first).size, large);
    }
    await g.up();
    await pose(t);
    expect(f, findsNWidgets(2));
    expect(ici, isNot(t.getTopLeft(f.first)), reason: "l'appui a bien commencé pendant l'arrivée");
    expect(mots(f.last).size, large);
    expect(lignes(mots(f.last)), avant);
  });
}
