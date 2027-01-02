import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:shhgone/ecrans/clef.dart';
import 'package:shhgone/commun/page.dart';
import 'package:shhgone/commun/donnees.dart';
import 'package:shhgone/ecrans/film.dart';
import 'package:shhgone/essai/source_essai.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';
import 'package:shhgone/modele/source.dart';

import 'outils.dart';

typedef Chemin = Future<void> Function(WidgetTester t);

Future<void> discussion(WidgetTester t, String nom) => vers(t, find.text(nom));

Future<void> menu(WidgetTester t, String texte) async {
  final f = find.descendant(of: find.byType(ListView), matching: find.text(texte, findRichText: true));
  for (var i = 0; i < 20 && f.hitTestable().evaluate().isEmpty; i++) {
    await t.dragFrom(const Offset(40, 300), const Offset(0, 80));
    await pose(t);
  }
  await t.longPress(f);
  await pose(t);
}

Future<void> tiens(WidgetTester t, String nom) async {
  await t.longPress(find.text(nom).hitTestable().first);
  await pose(t);
}

Future<void> glisse(WidgetTester t, String nom) async {
  await t.drag(find.text(nom).hitTestable().first, const Offset(-160, 0));
  await pose(t);
}

Future<void> _ecrit(WidgetTester t, String nom, String texte) async {
  await discussion(t, nom);
  await t.enterText(find.byType(EditableText).last, texte);
  await pose(t);
  await t.longPress(find.bySemanticsLabel('Envoyer'));
  await pose(t);
}

Future<void> _recoit(WidgetTester t, Contenu c, {String question = ''}) async {
  await discussion(t, 'Noé');
  source(t).arriveProtege('noe', c, question: question);
  await pose(t);
}

/// Pour une feuille ou une page courte ; une longue liste demande [vers].
Future<void> amene(WidgetTester t, String nom) async {
  await t.ensureVisible(find.bySemanticsLabel(nom).first);
  await pose(t);
  await touche(t, nom);
}

Future<void> vers(WidgetTester t, Finder f) async {
  for (var i = 0; i < 20 && f.hitTestable().evaluate().isEmpty; i++) {
    await t.dragFrom(const Offset(180, 380), const Offset(0, -80));
    await pose(t);
  }
  await touche(t, f.hitTestable());
}

/// Chaque écran, et comment on y va depuis Discussions.
final Map<String, Chemin> ecrans = {
  'pasparti': (t) async {
    source(t).refuse = true;
    await discussion(t, 'Lina');
    await t.enterText(find.byType(EditableText), 'Je pars maintenant');
    await pose(t);
    await touche(t, 'Envoyer');
    await menu(t, 'Je pars maintenant');
  },
  'nonvus': (t) async {
    await discussion(t, 'Lina');
    source(t).effaceNonVus('lina', const [Texte('On se voit demain ?'), Texte('À 18 h ?')]);
    await pose(t);
  },
  'discussions': (_) async {},
  'catchoisie': (t) async {
    final s = source(t);
    await touche(t, find.bySemanticsLabel(RegExp('^${s.categories.last.nom}')));
  },
  'categories': (t) => touche(t, 'Tous. Toucher pour gérer les catégories'),
  'demandes': (t) async {
    await onglet(t, 'Contacts');
    await touche(t, 'Demandes de contact, 3');
  },
  'infos': (t) async {
    await ecrans['menu']!(t);
    await touche(t, 'Infos');
  },
  'epingles': (t) async {
    await ecrans['conversation']!(t);
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
    await t.ensureVisible(find.text('Ensuite, dans ses notes'));
    await pose(t);
  },
  'appels': (t) => onglet(t, 'Appels'),
  'appelschoix': (t) async {
    await ecrans['appels']!(t);
    await t.longPress(find.bySemanticsLabel(RegExp('^Appels')).hitTestable().last);
    await pose(t);
  },
  'menunote': (t) async {
    await ecrans['notes']!(t);
    await touche(t, find.textContaining('rue du Lac', findRichText: true));
  },
  'appelssupprime': (t) async {
    await ecrans['appelschoix']!(t);
    for (final nom in ['Lina', 'Max']) {
      await t.tapAt(t.getCenter(find.text(nom).first));
      await pose(t);
    }
    await touche(t, 'Supprimer');
  },
  'enregistres': (t) async {
    await onglet(t, 'Appels');
    await touche(t, find.text('Enregistrés'));
  },
  'horsreseau': (t) async {
    source(t).coupeReseau(true);
    await pose(t);
  },
  'comptefini': (t) async {
    source(t)
      ..sansCompte = true
      ..coupeReseau(false);
    await pose(t);
  },
  for (final o in const ['Contacts', 'Appels', 'Carte'])
    'sansreseau${o.toLowerCase()}': (t) async {
      source(t).coupeReseau(true);
      await onglet(t, o);
    },
  'sessionfinie': (t) async {
    source(t)
      ..sessionFinie = true
      ..coupeReseau(false);
    await pose(t);
  },
  'banni': (t) async {
    source(t)
      ..banni = (motif: 'Arnaque', fin: DateTime(2027, 1, 3))
      ..coupeReseau(false);
    await pose(t);
  },
  'contacts': (t) => onglet(t, 'Contacts'),
  'carte': (t) => onglet(t, 'Carte'),
  'cartegr': (t) async {
    await onglet(t, 'Carte');
    await touche(t, 'Agrandir la carte');
  },
  'proche': (t) async {
    await onglet(t, 'Carte');
    await vers(t, find.bySemanticsLabel('Fiche de Papa'));
  },
  'urgences': (t) async {
    await onglet(t, 'Carte');
    await vers(t, find.text("Recherche d'urgence"));
  },
  'urgence': (t) async {
    await ecrans['proche']!(t);
    await touche(t, find.text("Recherche d'urgence").last);
  },
  'membres': (t) async {
    await onglet(t, 'Carte');
    await vers(t, find.widgetWithText(Ligne, 'Membres'));
  },
  'groupecarte': (t) async {
    await onglet(t, 'Carte');
    await touche(t, 'Nouveau groupe sur la carte');
  },
  'lieux': (t) async {
    await onglet(t, 'Carte');
    await vers(t, find.text("Dire quand j'arrive"));
  },
  'lieumod': (t) async {
    await ecrans['lieux']!(t);
    await touche(t, find.text('Maison').last);
  },
  'lieunv': (t) async {
    await ecrans['lieux']!(t);
    await touche(t, find.text('Ajouter un endroit'));
  },
  'lieucherche': (t) async {
    await ecrans['lieunv']!(t);
    await t.enterText(find.byType(EditableText).last, '14 rue');
    await pose(t);
  },
  'trajet': (t) async {
    await ecrans['proche']!(t);
    await t.ensureVisible(find.text('Revoir son trajet'));
    await touche(t, find.text('Revoir son trajet'));
  },
  'etapes': (t) async {
    await ecrans['trajet']!(t);
    await touche(t, 'Étapes');
  },
  'trajetsgardes': (t) async {
    await onglet(t, 'Carte');
    await vers(t, find.text('Trajets enregistrés'));
  },
  'reglages': (t) => onglet(t, 'Réglages'),
  'conversation': (t) => discussion(t, 'Lina'),
  'groupeconv': (t) => discussion(t, 'Famille'),
  'papaconv': (t) => discussion(t, 'Papa'),
  'lacconv': (t) => discussion(t, 'Week-end au lac'),
  'menu': (t) async {
    await discussion(t, 'Lina');
    await menu(t, "Vers 20 h, je prends le dessert");
  },
  'suppr': (t) async {
    await discussion(t, 'Lina');
    await menu(t, "Vers 20 h, je prends le dessert");
    await touche(t, find.text('Supprimer'));
  },
  'autres': (t) async {
    await discussion(t, 'Lina');
    await menu(t, "Vers 20 h, je prends le dessert");
    await touche(t, 'Réagir avec un autre émoji');
  },
  'cite': (t) async {
    await discussion(t, 'Lina');
    await menu(t, "Vers 20 h, je prends le dessert");
    await touche(t, find.text('Répondre'));
    await t.enterText(find.byType(EditableText), 'Bonjour,\nje suis là dans dix minutes');
    await pose(t);
  },
  'mots': (t) async {
    await discussion(t, 'Lina');
    await tape(t, mot(t, 'Le code de la porte\u202f: 4817', '4817'), 2);
  },
  'tri': (t) async {
    await discussion(t, 'Lina');
    await menu(t, 'Parfait, merci\u202f!');
    await touche(t, find.text('Choisir'));
  },
  'joindre': (t) async {
    await discussion(t, 'Famille');
    await touche(t, 'Joindre');
  },
  'envoiedoc': (t) async {
    await discussion(t, 'Max');
    await touche(t, 'Joindre');
    await touche(t, 'Document');
  },
  'envoielieu': (t) async {
    source(t).aChoisir = const Document('IMG_2041.jpg', 3200000, ref: 'photo', situe: Situe.photo);
    await ecrans['envoiedoc']!(t);
  },
  'document': (t) async {
    await ecrans['envoiedoc']!(t);
    await touche(t, 'Ouvrir Programme.pdf');
    await calcule(t);
  },
  'docsconv': (t) async {
    await ecrans['envoiedoc']!(t);
    await touche(t, 'Envoyer');
    final s = source(t);
    s.telecharge('max', s.messages('max').firstWhere((m) => m.contenu is Document).id);
    await pose(t);
  },
  'lieu': (t) async {
    await discussion(t, 'Lina');
    await touche(t, 'Joindre');
    await touche(t, 'Position');
  },
  'lieuenvoye': (t) async {
    await ecrans['lieu']!(t);
    await touche(t, find.text('Partager en direct'));
    await touche(t, 'Joindre');
    await touche(t, 'Position');
    await touche(t, find.text('Ma position').last);
  },
  'lieugrand': (t) async {
    final s = source(t);
    await discussion(t, 'Papa');
    s.suisMoi('papa', const Duration(hours: 1));
    await pose(t);
    await touche(t, find.bySemanticsLabel('Ouvrir la carte').hitTestable().last);
  },
  'rejoint': (t) async {
    await ecrans['lieu']!(t);
    await touche(t, find.text('On se rejoint'));
  },
  'rejointrecu': (t) async {
    final s = source(t);
    await discussion(t, 'Papa');
    s.arriveMessage('papa', const Rejoint());
    await pose(t);
  },
  'rejointvif': (t) async {
    await ecrans['rejointrecu']!(t);
    await touche(t, find.text('Accepter'));
  },
  'rejointgrand': (t) async {
    await ecrans['rejointvif']!(t);
    await touche(t, find.bySemanticsLabel('Ouvrir la carte').hitTestable().last);
  },
  'rejointfini': (t) async {
    await ecrans['rejointvif']!(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Arrêter le partage')).last);
  },
  'explication': (t) async {
    await ecrans['confid']!(t);
    await touche(t, find.bySemanticsLabel('En savoir plus').first);
  },
  'rdv': (t) async {
    await discussion(t, 'Lina');
    await touche(t, 'Joindre');
    await touche(t, 'Rendez-vous sûr');
    await t.enterText(find.byType(EditableText).last, 'Café du Port, avec Sam');
    await pose(t);
  },
  'rdvactif': (t) async {
    await ecrans['rdv']!(t);
    await touche(t, 'Commencer');
    source(t).accepteVeille('lina');
    await pose(t);
  },
  'rdvsans': (t) async {
    await ecrans['rdvactif']!(t);
    await touche(t, find.text('Si je ne réponds pas\u202f?'));
  },
  'rdvfini': (t) async {
    await ecrans['rdvactif']!(t);
    await touche(t, find.text('Je vais bien'));
  },
  'noeconv': (t) => discussion(t, 'Noé'),
  'sondage': (t) async {
    await discussion(t, 'Famille');
    await touche(t, 'Joindre');
    await touche(t, 'Sondage');
  },
  'categorie': (t) async {
    await t.ensureVisible(find.bySemanticsLabel('Travail'));
    await pose(t);
    await touche(t, 'Travail');
  },
  'choisir': (t) async {
    await t.longPress(find.bySemanticsLabel('Discussions').last);
    await pose(t);
    await touche(t, find.text('Lina'));
    await touche(t, find.text('Papa'));
  },
  'supplusieurs': (t) async {
    await ecrans['choisir']!(t);
    await touche(t, 'Supprimer');
  },
  'nettconf': (t) async {
    await ecrans['nettoyer']!(t);
    await touche(t, find.text('Pour les deux'));
  },
  'menugroupe': (t) => tiens(t, 'Famille'),
  'ranger': (t) async {
    await tiens(t, 'Lina');
    await touche(t, 'Catégorie');
  },
  'nouveau': (t) => touche(t, 'Nouvelle discussion'),
  'nvgroupe': (t) async {
    await touche(t, 'Nouvelle discussion');
    await touche(t, find.text('Groupe').hitTestable());
    await touche(t, 'Awa');
    await touche(t, 'Lina');
  },
  'catmod': (t) async {
    await touche(t, 'Tous. Toucher pour gérer les catégories');
    await touche(t, 'Modifier');
  },
  'catmodif': (t) async {
    await touche(t, 'Tous. Toucher pour gérer les catégories');
    await touche(t, 'Modifier');
    await touche(t, find.bySemanticsLabel(RegExp('^Modifier Travail')));
  },
  'catnv': (t) async {
    await touche(t, 'Tous. Toucher pour gérer les catégories');
    await touche(t, 'Nouvelle');
  },
  'enrlit': (t) async {
    await onglet(t, 'Appels');
    await t.ensureVisible(find.text('Enregistrés'));
    await pose(t);
    await touche(t, find.text('Enregistrés'));
    final lire = find.bySemanticsLabel("Lire l'enregistrement");
    await t.ensureVisible(lire.first);
    await pose(t);
    await touche(t, lire.hitTestable());
    await touche(t, 'Pause');
  },
  'nomme': (t) async {
    await ecrans['enrlit']!(t);
    await touche(t, find.bySemanticsLabel(RegExp(r'\. Nommer$')));
  },
  'histo': (t) async {
    await onglet(t, 'Appels');
    await touche(t, find.text('Lina').hitTestable());
  },
  'fiche': (t) async {
    await discussion(t, 'Lina');
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
  },
  'fichegroupe': (t) async {
    await discussion(t, 'Famille');
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
  },
  'liengroupe': (t) async {
    await ecrans['fichegroupe']!(t);
    await vers(t, find.text('Lien'));
  },
  'lienunique': (t) async {
    await ecrans['liengroupe']!(t);
    await touche(t, 'Créer le lien');
  },
  'lienencore': (t) async {
    await ecrans['lienunique']!(t);
    await touche(t, 'Nouveau lien');
  },
  'lienplusieurs': (t) async {
    await ecrans['liengroupe']!(t);
    await touche(t, 'Plusieurs');
    await touche(t, '1 mois');
    await touche(t, 'Créer le lien');
    await touche(t, 'Nouveau lien');
    await touche(t, 'Créer le lien');
    await source(t).nommeLien('famille', source(t).liensGroupe('famille').first.lien, 'Voisins du rez-de-chaussée');
    await pose(t);
  },
  'listenote': (t) async {
    await ecrans['notes']!(t);
    await menu(t, 'Week-end au lac');
    await touche(t, find.text('Modifier'));
  },
  'noteshaut': (t) async {
    await ecrans['notes']!(t);
    source(t).gardeNote(source(t).messages(Discussion.idNotes).last.id, true);
    await pose(t);
  },
  'cherchenote': (t) async {
    await ecrans['notes']!(t);
    await touche(t, 'Rechercher dans mes notes');
    await t.enterText(find.byType(EditableText).hitTestable().first, 'lac');
    await pose(t);
  },
  'entrees': (t) async {
    await ecrans['fichegroupe']!(t);
    await touche(t, find.text("Demandes d'entrée"));
  },
  'rejoindre': (t) async {
    await onglet(t, 'Contacts');
    await t.enterText(find.byType(EditableText).first, 'https://${SourceEssai.lienConnu}');
    await pose(t);
    await touche(t, 'Ouvrir ce groupe');
  },
  'horsrecue': (t) async {
    source(t).recoisPremier('ines24', 'Salut, tu prends ta voiture samedi\u202F?');
    await pose(t);
    await discussion(t, 'Inès');
  },
  'horsattente': (t) async {
    await ecrans['horscontacts']!(t);
    await t.enterText(find.byType(EditableText).last, 'Salut, tu prends ta voiture samedi ?');
    await pose(t);
    await touche(t, 'Envoyer');
  },
  'groupebas': (t) async {
    await ecrans['fichegroupe']!(t);
    await enBas(t);
  },
  'membre': (t) async {
    await ecrans['groupebas']!(t);
    await touche(t, find.text('Max').hitTestable());
  },
  'signaler': (t) async {
    await ecrans['fiche']!(t);
    await t.ensureVisible(find.text('Signaler'));
    await pose(t);
    await touche(t, 'Signaler');
  },
  'signalphotos': (t) async {
    await ecrans['signaler']!(t);
    await touche(t, find.text('Arnaque'));
    await vers(t, find.text('Ajouter des photos'));
  },
  'signalenvoye': (t) async {
    await ecrans['signaler']!(t);
    await touche(t, find.text('Danger pour un enfant').hitTestable());
    await t.ensureVisible(find.byType(EditableText).last);
    await t.enterText(find.byType(EditableText).last, 'Il écrit à des enfants.');
    await pose(t);
    await t.ensureVisible(find.bySemanticsLabel('Signaler').last);
    await pose(t);
    await touche(t, find.bySemanticsLabel('Signaler').last);
  },
  'identites': (t) async {
    await t.longPress(find.bySemanticsLabel(RegExp('^Réglages')).last);
    await pose(t);
  },
  'idouverte': (t) async {
    await ecrans['identites']!(t);
    await t.drag(find.text('Hugo Martin').hitTestable(), const Offset(-120, 0));
    await pose(t);
  },
  'idcouleur': (t) async {
    await ecrans['identites']!(t);
    source(t)
      ..silence(Identite.toujours)
      ..metsHorsLigne('velo_7k2', true);
    await pose(t);
    await touche(t, '4 non lus. Changer la couleur de Hugo Martin');
  },
  'idneuve': (t) async {
    source(t).supprimeIdentite('velo_7k2');
    await pose(t);
    await ecrans['identites']!(t);
    await touche(t, 'Nouvelle jetable');
  },
  'idechue': (t) async {
    source(t)
      ..supprimeIdentite('velo_7k2')
      ..creeIdentite('Vente de la maison de campagne 2', vie: Identite.semaine)
      ..avance(const Duration(days: 8));
    await pose(t);
    await ecrans['identites']!(t);
  },
  'idappel': (t) async {
    await ecrans['reduitd']!(t);
    await ecrans['identites']!(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Hugo Martin')).hitTestable());
  },
  'notes': (t) => touche(t, 'Mes notes, pour moi seul'),
  'notesfiche': (t) async {
    await ecrans['notes']!(t);
    await touche(t, 'Notes pour moi, voir la fiche');
  },
  'theme1': (t) async {
    await reglage(t, 'Couleurs');
    await touche(t, 'Créer un thème');
    await touche(t, 'Dessins');
  },
  'theme1b': (t) async {
    await reglage(t, 'Couleurs');
    await touche(t, 'Créer un thème');
    await touche(t, 'Photo');
    await calcule(t);
  },
  'theme2': (t) async {
    await ecrans['theme1']!(t);
    await touche(t, 'Dégradé');
    await touche(t, find.bySemanticsLabel('Aurore'));
    await touche(t, 'Continuer');
  },
  'theme3': (t) async {
    await ecrans['theme2']!(t);
    await touche(t, 'Continuer');
    await touche(t, find.bySemanticsLabel('Jaune'));
    await vers(t, find.text('Dégradé'));
    await touche(t, 'Dégradé');
  },
  'theme3b': (t) async {
    await ecrans['theme2']!(t);
    await touche(t, 'Continuer');
    await touche(t, find.bySemanticsLabel('Choisir une autre couleur'));
  },
  'theme4': (t) async {
    await ecrans['theme3']!(t);
    await touche(t, 'Continuer');
    await touche(t, 'Ronde');
  },
  'theme5': (t) async {
    await ecrans['theme4']!(t);
    await touche(t, 'Continuer');
  },
  'themepropre': (t) async {
    await ecrans['theme5']!(t);
    await touche(t, 'Enregistrer');
  },
  'themeconv': (t) async {
    await ecrans['themepropre']!(t);
    await touche(t, 'Retour');
    await onglet(t, 'Discussions');
    await ecrans['noeconv']!(t);
  },
  'voix': (t) async {
    await reglage(t, 'Ma voix');
    await touche(t, find.text('Changer ma voix'));
  },
  'voixappel': (t) async {
    await appel(t, 'lina');
    await touche(t, 'Ma voix');
    await touche(t, find.text('Changer ma voix'));
  },
  'repondeur': (t) async {
    await ecrans['rate']!(t);
    await touche(t, 'Répondeur');
  },
  'sarahconv': (t) async {
    source(t).regle(source(t).reglages.avec(voix: () => Voix.robot));
    await discussion(t, 'Sarah');
    await touche(t, 'Message vocal');
    await touche(t, 'Envoyer');
  },
  'nouveaucanal': (t) async {
    await touche(t, 'Nouvelle discussion');
    await touche(t, find.text('Canal'));
  },
  'canalconv': (t) => discussion(t, 'Club photo'),
  'canalfiche': (t) async {
    await ecrans['canalconv']!(t);
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
    await enBas(t);
  },
  'momprofil': (t) async {
    await ecrans['mommien']!(t);
    source(t).vuPar(const Personne(id: 'ines24', nom: 'Inès', compte: 'ines24', teinte: 195, jetable: true));
    await pose(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Vu par')));
    await touche(t, find.bySemanticsLabel(RegExp('^Profil de Inès')));
  },
  'momecrire': (t) async {
    await ecrans['momprofil']!(t);
    await touche(t, 'Écrire');
  },
  'cadrer': (t) async {
    await ecrans['profil']!(t);
    await touche(t, 'Changer ma photo');
    await calcule(t);
  },
  'glisse': (t) => glisse(t, 'Max'),
  'archivees': (t) async {
    await ecrans['glisse']!(t);
    await touche(t, 'Archiver');
  },
  'archivespage': (t) async {
    source(t)
      ..archive('noe', true)
      ..archive('max', true);
    await pose(t);
    await touche(t, 'Archivées, 2');
  },
  'archivesvide': (t) async {
    source(t).archive('noe', true);
    await pose(t);
    await touche(t, 'Archivées, 1');
    await glisse(t, 'Noé');
    await touche(t, 'Désarchiver');
  },
  'nettoyer': (t) async {
    await ecrans['glisse']!(t);
    await touche(t, 'Nettoyer');
  },
  'reactions': (t) async {
    await discussion(t, 'Famille');
    final f = find.bySemanticsLabel(RegExp(r', 2$')).hitTestable();
    for (var i = 0; i < 20 && f.evaluate().isEmpty; i++) {
      await t.dragFrom(const Offset(40, 300), const Offset(0, 80));
      await pose(t);
    }
    await t.longPress(f.first);
    await pose(t);
  },
  'horscontacts': (t) async {
    await discussion(t, 'Week-end au lac');
    await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
    await enBas(t);
    await touche(t, find.text('Inès').hitTestable());
    await touche(t, find.text('Envoyer un message'));
  },
  'famille': (t) async {
    source(t).rangeCercles(const []);
    await onglet(t, 'Carte');
  },
  'envoi': (t) => _ecrit(t, 'Lina', 'Le code : 5520'),
  'envoiquestion': (t) async {
    await _ecrit(t, 'Awa', 'Le code : 5520');
    await touche(t, find.bySemanticsLabel(RegExp('^Protégé')));
  },
  'plustard': (t) async {
    await ecrans['envoi']!(t);
    await touche(t, 'Envoi programmé');
  },
  'programme': (t) async {
    await ecrans['plustard']!(t);
    await touche(t, find.bySemanticsLabel('Ce soir à 20:00'));
  },
  'jourheure': (t) async {
    await ecrans['plustard']!(t);
    await touche(t, find.text('Personnaliser'));
  },
  'maquestion': (t) async {
    await ecrans['envoiquestion']!(t);
    await touche(t, find.text('Poser ma propre question'));
  },
  'envoiephoto': (t) async {
    await discussion(t, 'Max');
    await touche(t, 'Joindre');
    await touche(t, find.bySemanticsLabel(RegExp('^Photo')));
  },
  'duo': (t) async {
    await ecrans['themed']!(t);
    await touche(t, find.text('Thème à deux'));
  },
  'duofait': (t) async {
    await ecrans['duo']!(t);
    await touche(t, find.text('Proposer à Lina'));
    source(t).accepteTheme('lina');
    await pose(t);
  },
  'duoessai': (t) async {
    await ecrans['sarahconv']!(t);
    await touche(t, find.text('Essayer'));
  },
  'photovue': (t) async {
    final s = source(t);
    s.arriveMessage('noe', s.messages('lina').map((m) => m.contenu).whereType<Photo>().first);
    await discussion(t, 'Noé');
    await touche(t, find.bySemanticsLabel('Ouvrir la photo').last);
  },
  'grosenvoi': (t) async {
    await ecrans['gros']!(t);
    await touche(t, find.text('Renvoyer').last);
  },
  'grosperime': (t) => grosRate(t, EtatFichier.perime),
  'grosplein': (t) => grosRate(t, EtatFichier.plein),
  'grosintrouvable': (t) => grosRate(t, EtatFichier.introuvable),
  'grosattente': (t) async {
    await ecrans['grosenvoi']!(t);
    final s = source(t);
    s.envoiFini('max', s.messages('max').last.id);
    await pose(t);
  },
  'grosabsent': (t) async {
    source(t).sansOriginal = true;
    await ecrans['grosenvoi']!(t);
  },
  'gros': (t) async {
    final s = source(t);
    await discussion(t, 'Max');
    final fin = s.maintenant.add(const Duration(hours: 5, minutes: 42));
    s
      ..arriveMessage('max', Document('Visite.mov', 1800000000, ref: 'v', etat: EtatFichier.aTelecharger, fin: fin))
      ..arriveMessage('max', const Avis.perdu('Chantier.mov'));
    await pose(t);
  },
  'menuphoto': (t) async {
    final s = source(t);
    s.arriveMessage('noe', s.messages('lina').map((m) => m.contenu).whereType<Photo>().first);
    await discussion(t, 'Noé');
    await t.longPress(find.bySemanticsLabel('Ouvrir la photo').last);
    await pose(t);
  },
  'photogardee': (t) async {
    await ecrans['photovue']!(t);
    await touche(t, find.text('Télécharger'));
  },
  'protege': (t) async {
    await ecrans['envoi']!(t);
    await touche(t, find.bySemanticsLabel(RegExp('^Protégé')));
  },
  'retenu': (t) async {
    await ecrans['envoiquestion']!(t);
    await touche(t, find.text("Où s'est-on rencontrés\u202F?"));
    await touche(t, 'Envoyer la question');
  },
  'jugement': (t) async {
    await ecrans['retenu']!(t);
    source(t).arriveReponse('awa', source(t).messages('awa').last.id, "Au lac d'Annecy");
    await pose(t);
  },
  'recuferme': (t) => _recoit(t, const Texte('Le code : 5520')),
  'recuouvert': (t) async {
    await ecrans['recuferme']!(t);
    await touche(t, 'Message protégé, toucher pour ouvrir');
  },
  'recuvisage': (t) async {
    source(t).visage = false;
    await ecrans['recuouvert']!(t);
  },
  'recuquestion': (t) => _recoit(t, const Texte('Le code : 5520'), question: "Où s'est-on rencontrés ?"),
  'recurepondu': (t) async {
    await ecrans['recuquestion']!(t);
    await t.enterText(find.byType(EditableText).first, 'Au lac');
    await touche(t, 'Envoyer la réponse');
  },
  'recurefuse': (t) async {
    await ecrans['recurepondu']!(t);
    source(t).arriveJugement('noe', source(t).messages('noe').last.id, accepte: false);
    await pose(t);
  },
  'vocal': (t) async {
    await discussion(t, 'Lina');
    await touche(t, 'Message vocal');
  },
  'vocalpause': (t) async {
    await ecrans['vocal']!(t);
    await touche(t, 'Une seule écoute');
    await touche(t, 'Pause');
  },
  'vocalenvoi': (t) async {
    await ecrans['vocal']!(t);
    await t.longPress(find.bySemanticsLabel('Envoyer'));
    await pose(t);
  },
  'vocalvoix': (t) async {
    await ecrans['vocalenvoi']!(t);
    await touche(t, 'Changer ma voix');
  },
  'vocalunique': (t) async {
    await ecrans['vocalpause']!(t);
    await touche(t, 'Envoyer');
  },
  'menudisc': (t) => tiens(t, 'Lina'),
  'coderequis': (t) async {
    await tiens(t, 'Papa');
    await touche(t, find.text('Cacher'));
  },
  'cachees': (t) async {
    final s = source(t);
    await s.poseCodeSecret('4817');
    s.cacheDiscussion('papa', true);
    s.verrouilleDiscussion('max');
    await pose(t);
    await t.enterText(find.byType(EditableText), '4817');
    await t.testTextInput.receiveAction(TextInputAction.search);
    await pose(t);
  },
  'verrou': (t) => reglage(t, 'Verrouillage'),
  'codesecret': (t) async {
    await ecrans['verrou']!(t);
    await vers(t, find.text('Code secret'));
    await t.enterText(find.byType(EditableText), '48');
    await pose(t);
  },
  'pave': (t) async {
    final s = source(t);
    s.regle(s.reglages.choisit(Choix.ouverture, 1));
    await tiens(t, 'Papa');
    await touche(t, find.text('Verrouiller'));
    await touche(t, '1');
    await touche(t, '2');
  },
  'bloquer': (t) async {
    await ecrans['fiche']!(t);
    await t.ensureVisible(find.text('Bloquer'));
    await pose(t);
    await touche(t, 'Bloquer');
  },
  'themed': (t) async {
    await ecrans['fiche']!(t);
    await vers(t, find.text('Thème'));
  },
  'confid': (t) => reglage(t, 'Confidentialité'),
  'trouvable': (t) async {
    await reglage(t, 'Confidentialité');
    await touche(t, find.text('Suis-je trouvable\u202f?'));
  },
  'confidbas': (t) async {
    await reglage(t, 'Confidentialité');
    await enBas(t);
  },
  'strict': (t) async {
    await reglage(t, 'Confidentialité');
    await touche(t, find.text('Mode strict'));
  },
  'bloques': (t) async {
    await ecrans['confidbas']!(t);
    await touche(t, find.text('Personnes bloquées'));
  },
  'notifs': (t) => reglage(t, 'Notifications'),
  'plage': (t) async {
    await reglage(t, 'Notifications');
    await enBas(t);
    await touche(t, find.text('Ne pas déranger'));
    await touche(t, find.text('Personnalisé'));
  },
  'delai': (t) async {
    await reglage(t, 'Verrouillage');
    await touche(t, find.text('Verrouillage automatique'));
  },
  'couleurs': (t) => reglage(t, 'Couleurs'),
  'donnees': (t) => reglage(t, 'Mes données'),
  'compte': (t) async {
    await reglage(t, 'Mes données');
    await touche(t, find.text('Nom de compte'));
  },
  'apropos': (t) => reglage(t, 'À propos'),
  'confort': (t) => reglage(t, 'Avantages'),
  'offres': (t) async {
    await ecrans['confort']!(t);
    await enBas(t);
  },
  'abonne': (t) async {
    await source(t).prendsOffre(Offre.confort);
    await ecrans['confort']!(t);
  },
  'premium': (t) async {
    await source(t).prendsOffre(Offre.premium);
    await ecrans['confort']!(t);
  },
  'couleursnom': (t) async {
    await ecrans['premium']!(t);
    await amene(t, 'Nom');
    await amene(t, 'Par lettre');
    await amene(t, 'Rouge');
  },
  'monter': (t) async {
    await ecrans['abonne']!(t);
    await vers(t, find.text('Passer à Premium'));
  },
  'descendre': (t) async {
    await ecrans['premium']!(t);
    await vers(t, find.text('Passer à Confort'));
  },
  'descendue': (t) async {
    await ecrans['descendre']!(t);
    await t.ensureVisible(find.text('Passer à Confort').last);
    await pose(t);
    await touche(t, find.text('Passer à Confort').last);
  },
  'comparer': (t) async {
    await ecrans['premium']!(t);
    await vers(t, find.text('Comparer les offres'));
  },
  'arreter': (t) async {
    await ecrans['premium']!(t);
    await vers(t, find.text('Arrêter Premium'));
  },
  'arretee': (t) async {
    await ecrans['arreter']!(t);
    await amene(t, 'Arrêter');
    await t.dragFrom(const Offset(180, 200), const Offset(0, 1500));
    await pose(t);
  },
  'cle': (t) async {
    await reglage(t, 'Mes données');
    await touche(t, find.text('Remplacer ma clé'));
    await touche(t, find.text('Remplacer'));
  },
  'maclef': (t) async {
    await reglage(t, 'Mes données');
    await touche(t, find.text('Afficher ma clé'));
  },
  'clesuite': (t) async {
    await ecrans['cle']!(t);
    await touche(t, find.text('Copier'));
  },
  'cleverif': (t) async {
    await ecrans['clesuite']!(t);
    await touche(t, find.text('Suivant'));
  },
  'clefausse': (t) async {
    await ecrans['cleverif']!(t);
    await t.enterText(find.byType(EditableText).last, 'ZZZZ');
    await pose(t);
  },
  'tel': (t) async {
    await reglage(t, 'Mes données');
    await touche(t, find.text('Changer de téléphone'));
  },
  'profil': (t) async {
    await onglet(t, 'Contacts');
    await touche(t, 'Mon QR code');
  },
  'ajoutnom': (t) async {
    await onglet(t, 'Contacts');
    await t.enterText(find.byType(EditableText), 'personne_ici');
    await pose(t);
  },
  'monlien': (t) async {
    await ecrans['trouvable']!(t);
    await touche(t, find.text('Mon lien'));
  },
  'momlina': (t) async {
    await onglet(t, 'Contacts');
    await touche(t, 'Moment de Lina, encore 2 jours');
  },
  'momfini': (t) async {
    await onglet(t, 'Contacts');
    source(t).avance(const Duration(hours: 16));
    await t.pump(const Duration(seconds: 1));
    await t.pump(const Duration(milliseconds: 260));
  },
  'momneuf': (t) async {
    await onglet(t, 'Contacts');
    await touche(t, 'Ajouter un Moment');
  },
  'momtexte': (t) async {
    await ecrans['momneuf']!(t);
    await touche(t, 'Texte');
  },
  'momecrit': (t) async {
    await ecrans['momtexte']!(t);
    await t.enterText(find.byType(EditableText), 'On se retrouve dimanche au lac');
    await pose(t);
    await touche(t, 'Sans bande');
  },
  'momphoto': (t) async {
    await ecrans['momneuf']!(t);
    await touche(t, 'Prendre la photo');
  },
  'mommodifiee': (t) async {
    await ecrans['momretouche']!(t);
    await touche(t, 'Flouter');
    await t.dragFrom(t.getCenter(find.bySemanticsLabel('Image')), const Offset(80, 40));
    await touche(t, 'OK');
    await calcule(t);
  },
  'momretouche': (t) async {
    await ecrans['momphoto']!(t);
    await touche(t, 'Modifier');
    await calcule(t);
  },
  'momqui': (t) async {
    await ecrans['momphoto']!(t);
    await touche(t, 'Choisir qui le voit');
  },
  'mompublic': (t) async {
    await ecrans['momqui']!(t);
    await touche(t, 'Public');
  },
  // Ceux du vrai moteur : publics seulement, sans légende ni « Vu par ».
  'mompartage': (t) async {
    source(t).branchees.removeAll(const [Fonction.moments, Fonction.camera]);
    await ecrans['momecrit']!(t);
    await touche(t, 'OK');
    await calcule(t);
  },
  'momcoupe': (t) async {
    source(t).coupeReseau(true);
    await ecrans['mompartage']!(t);
    await touche(t, 'Publier pour tout le monde');
  },
  'mompublie': (t) async {
    await ecrans['mompartage']!(t);
    await touche(t, 'Publier pour tout le monde');
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, 'Mon Moment, encore 3 jours');
  },
  'mommasque': (t) async {
    await ecrans['mompartage']!(t);
    await touche(t, 'Publier pour tout le monde');
    source(t).masque(Moment.enfant);
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, 'Mon Moment, Masqué, encore 3 jours');
  },
  'momconteste': (t) async {
    await ecrans['mommasque']!(t);
    await touche(t, 'Contester');
  },
  'mompublics': (t) async {
    await ecrans['momqui']!(t);
    await t.ensureVisible(find.text('Partager').last);
    await touche(t, find.text('Partager').last);
    source(t).vuPar(const Personne(id: 'zoe_m', nom: 'Zoé', compte: 'zoe_m', teinte: 40));
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, 'Mon Moment, encore 3 jours');
    await touche(t, find.bySemanticsLabel(RegExp(r'^Vu par \d')));
    await touche(t, find.bySemanticsLabel(RegExp('^Profil de Zoé')));
  },
  'momregarde': (t) async {
    await ecrans['mompublics']!(t);
    await touche(t, 'Moment 1');
  },
  'momsignale': (t) async {
    await ecrans['momregarde']!(t);
    await touche(t, 'Signaler ce Moment');
  },
  'momenfant': (t) async {
    await ecrans['momsignale']!(t);
    await vers(t, find.bySemanticsLabel('Danger pour un enfant'));
    await vers(t, find.bySemanticsLabel('Signaler'));
  },
  'autorise': (t) async {
    source(t).accords[Acces.camera] = Accord.encore;
    await ecrans['appareil']!(t);
  },
  'autorisereglages': (t) async {
    source(t).accords[Acces.micro] = Accord.reglages;
    await discussion(t, 'Max');
    await touche(t, 'Message vocal');
  },
  'appareil': (t) async {
    await discussion(t, 'Lina');
    await touche(t, 'Appareil photo');
  },
  'filme': (t) async {
    await ecrans['appareil']!(t);
    await touche(t, 'Vidéo');
    await touche(t, 'Filmer');
    await t.pump(const Duration(seconds: 42));
  },
  'filmlu': (t) async {
    await ecrans['filme']!(t);
    await touche(t, 'Arrêter');
    await touche(t, 'Envoyer');
    await touche(t, find.bySemanticsLabel('Ouvrir la vidéo').last);
    await t.pump(const Duration(seconds: 12));
  },
  'filmarrete': (t) async {
    await ecrans['filmlu']!(t);
    await touche(t, find.byType(LitFilm));
  },
  'muet': (t) async {
    source(t).sansMicro = true;
    await ecrans['filme']!(t);
    await touche(t, 'Arrêter');
  },
  'camerarefusee': (t) async {
    source(t).refuse = true;
    await ecrans['appareil']!(t);
  },
  'momvideo': (t) async {
    await ecrans['momneuf']!(t);
    await touche(t, 'Vidéo');
    await touche(t, 'Filmer');
    await t.pump(const Duration(seconds: 20));
    await touche(t, 'Arrêter');
    await touche(t, 'Choisir qui le voit');
    await t.ensureVisible(find.text('Partager').last);
    await touche(t, find.text('Partager').last);
    await touche(t, 'Mon Moment, encore 3 jours');
    await t.pump(const Duration(seconds: 8));
  },
  'prise': (t) async {
    await ecrans['appareil']!(t);
    await touche(t, 'Prendre la photo');
  },
  'mommien': (t) async {
    await ecrans['momqui']!(t);
    await t.ensureVisible(find.text('Partager').last);
    await touche(t, find.text('Partager').last);
    await touche(t, 'Mon Moment, encore 3 jours');
  },
  'momvus': (t) async {
    await ecrans['mommien']!(t);
    await touche(t, 'Vu par 2');
  },
  'entrant': (t) async {
    source(t).recois('lina');
    await pose(t);
  },
  'appel': (t) => appel(t, 'lina'),
  'camera': (t) async {
    await appel(t, 'lina');
    await touche(t, 'Caméra');
  },
  'appelgr': (t) => appel(t, 'famille'),
  'enregistreattend': (t) async {
    await appel(t, 'lina');
    await touche(t, "Enregistrer l'appel");
  },
  'enregistre': (t) async {
    await ecrans['enregistreattend']!(t);
    source(t).accepteParAutre();
    await pose(t);
  },
  'enregistrerefuse': (t) async {
    await ecrans['enregistre']!(t);
    source(t).refuseParAutre('lina');
    await pose(t);
  },
  'enregistredemande': (t) async {
    await appel(t, 'max');
    source(t).demandeEnregistrement('max');
    await pose(t);
  },
  'enregistreautre': (t) async {
    await ecrans['enregistredemande']!(t);
    await touche(t, 'Accepter');
  },
  'rate': (t) async {
    await appel(t, 'noe');
    source(t).sansReponse();
    await pose(t);
  },
  'ajout': (t) async {
    await appel(t, 'lina');
    await touche(t, 'Ajouter');
  },
  'reduitd': (t) async {
    await appel(t, 'lina');
    await touche(t, "Réduire l'appel");
  },
  'bienvenue': (t) async {
    source(t).deconnecte();
    await pose(t);
  },
  'creer': (t) async {
    await ecrans['bienvenue']!(t);
    await touche(t, 'Créer un compte');
    await t.enterText(find.byType(EditableText), 'hugom2');
    await pose(t);
  },
  'valider': (t) async {
    await ecrans['creer']!(t);
    await touche(t, 'Suivant');
    await touche(t, "J'ai au moins 15 ans et j'accepte les conditions");
  },
  'guide': (t) async {
    await ecrans['valider']!(t);
    await touche(t, 'Créer mon compte');
    await gardeClef(t);
  },
  'clemontree': (t) async {
    await ecrans['valider']!(t);
    await touche(t, 'Créer mon compte');
  },
  'clesperdues': (t) async {
    source(t)
      ..clesPerdues = true
      ..deconnecte();
    await pose(t);
  },
  'cleperdue': (t) async {
    source(t).perdue = true;
    changeClef(contexte(t));
    await pose(t);
    await amene(t, 'Remplacer');
  },
  'clecopiee': (t) async {
    await ecrans['clemontree']!(t);
    await touche(t, 'Copier');
  },
  'clegroupe': (t) async {
    await ecrans['clecopiee']!(t);
    await touche(t, 'Suivant');
  },
  'guide2': (t) async {
    await ecrans['guide']!(t);
    await touche(t, 'Continuer');
  },
  'guide3': (t) async {
    await ecrans['guide2']!(t);
    await touche(t, 'Continuer');
  },
  'connexion': (t) async {
    await ecrans['bienvenue']!(t);
    await touche(t, 'Se connecter');
  },
  'avecle': (t) async {
    await ecrans['connexion']!(t);
    await touche(t, 'Clé de récupération');
  },
  'codeancien': (t) async {
    await ecrans['avecle']!(t);
    await t.enterText(find.byType(EditableText).first, 'k7qf-3mwx-9rtb-h2vn-6pdz-4cse-r3pg-0eft');
    await pose(t);
    await touche(t, find.text('Continuer'));
  },
  'verrouillee': (t) async {
    source(t).verrouille();
    await pose(t);
  },
};

BuildContext contexte(WidgetTester t) => t.element(find.text('Discussions').first);

SourceEssai source(WidgetTester t) => t.widget<Donnees>(find.byType(Donnees)).notifier! as SourceEssai;

Future<void> grosRate(WidgetTester t, EtatFichier etat) async {
  await discussion(t, 'Max');
  source(t).ecris('max', Document('Chantier.mov', 1800000000, ref: 'c', etat: etat));
  await pose(t);
}

Future<void> calcule(WidgetTester t) async {
  for (var i = 0; i < 12; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40)));
    await t.pump();
  }
  await pose(t);
}

Future<void> appel(WidgetTester t, String id) async {
  source(t).appelle(id);
  await pose(t);
}

Future<void> reglage(WidgetTester t, String nom) async {
  await onglet(t, 'Réglages');
  await t.dragUntilVisible(find.text(nom).hitTestable(), find.byType(ListView).last, const Offset(0, -120));
  await pose(t);
  await touche(t, find.text(nom).hitTestable());
}

Future<void> enBas(WidgetTester t) async {
  for (var i = 0; i < 4; i++) {
    await t.dragFrom(const Offset(180, 400), const Offset(0, -390));
    await pose(t);
  }
}
