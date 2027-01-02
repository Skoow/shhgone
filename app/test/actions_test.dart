import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/glissiere.dart';
import 'package:shhgone/commun/page.dart';
import 'package:shhgone/commun/plan.dart';
import 'package:shhgone/commun/selection.dart';
import 'package:shhgone/essai/paysage.dart';
import 'package:shhgone/essai/source_essai.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';

import 'ecrans.dart';
import 'outils.dart';

class _Lente extends SourceEssai {
  _Lente() : super(heure: heure);
  var envois = 0;

  @override
  Future<bool> ecrisDemande(Personne p, String mot) async {
    envois++;
    await Future<void>.delayed(const Duration(seconds: 2));
    return super.ecrisDemande(p, mot);
  }
}

void main() {
  setUpAll(polices);

  testWidgets("Annuler un arrêt de partage : accepté, le partage reprend ; refusé, l'écran le dit", (t) async {
    final s = await ouvre(t);
    await ecrans['confid']!(t);
    final arret = find.bySemanticsLabel(RegExp('^Ne plus partager ma position avec'));
    final nom = t.getSemantics(arret.last).label.split(' avec ').last;
    final id = s.contacts.firstWhere((p) => p.nom == nom).id;
    expect(s.partageVers(id), isTrue);
    await vers(t, arret.last);
    expect(s.partageVers(id), isFalse);
    await touche(t, 'Annuler');
    expect(s.partageVers(id), isTrue);
    await t.pump(const Duration(seconds: 6));
    await pose(t);
    await vers(t, arret.last);
    expect(s.partageVers(id), isFalse);
    s.refuse = true;
    await touche(t, 'Annuler');
    expect(s.partageVers(id), isFalse);
    expect(find.text('Position non partagée, à refaire'), findsOne);
    s.refuse = false;
  });

  testWidgets('une demande touchée deux fois ne part qu’une fois', (t) async {
    final s = _Lente();
    await ouvre(t, source: s);
    await ecrans['momecrire']!(t);
    final b = find.text('Envoyer la demande');
    await t.tap(b);
    await t.pump();
    await t.tap(b, warnIfMissed: false);
    await t.pump(const Duration(seconds: 3));
    await pose(t);
    expect(s.envois, 1);
  });

  testWidgets('se déconnecter demande avant, et ferme tout', (t) async {
    final s = await ouvre(t);
    await reglage(t, 'Se déconnecter');
    await touche(t, find.text('Annuler').last);
    expect(s.porte, Porte.ouverte);
    await accueil(t);
    await reglage(t, 'Se déconnecter');
    await touche(t, find.text('Se déconnecter').last);
    expect(s.porte, isNot(Porte.ouverte));
    expect(find.text('Paramètres').hitTestable(), findsNothing);
    expect(find.text('Se connecter'), findsOne);
  });

  testWidgets('un compte banni le lit dès la connexion', (t) async {
    final s = await ouvre(t);
    await ecrans['bienvenue']!(t);
    s.banni = (motif: 'Arnaque', fin: s.maintenant.add(const Duration(days: 30)));
    await touche(t, 'Se connecter');
    await touche(t, find.textContaining('Face ID').hitTestable());
    expect(s.porte, isNot(Porte.ouverte));
    expect(find.textContaining('Arnaque', findRichText: true), findsOne);
  });

  testWidgets('un compte banni le lit aussi par la clé de récupération', (t) async {
    final s = await ouvre(t);
    await ecrans['avecle']!(t);
    s.banni = (motif: 'Arnaque', fin: null);
    await t.enterText(find.byType(EditableText).first, 'aaaa-bbbb-cccc-dddd-eeee-ffff-gggg-hhhh');
    await pose(t);
    await touche(t, find.text('Continuer').hitTestable());
    expect(find.textContaining('Arnaque', findRichText: true), findsOne);
  });

  testWidgets('compte fini : une page seule, tout le reste fermé, puis un autre compte', (t) async {
    for (final banni in [false, true]) {
      final s = await ouvre(t);
      await discussion(t, 'Lina');
      await touche(t, 'Appareil photo');
      final camera = s.appareil!;
      if (banni) {
        s.banni = (motif: 'Arnaque', fin: s.maintenant.add(const Duration(days: 6)));
      } else {
        s.sansCompte = true;
      }
      s.coupeReseau(true);
      await pose(t);
      expect(find.text(banni ? 'Compte banni' : "Ce compte n'existe plus"), findsOne);
      expect(camera.fermee, true);
      // Ni derrière, ni pour le lecteur d'écran.
      for (final x in ['Lina', 'Vers 20 h', 'Discussions', 'Paramètres', 'Contester', '@shhgone.com']) {
        expect(find.textContaining(x, findRichText: true, skipOffstage: false), findsNothing, reason: x);
      }
      s.arriveMessage('lina', const Texte('Encore là'));
      await pose(t);
      expect(find.textContaining('Encore là', findRichText: true, skipOffstage: false), findsNothing);
      expect(find.text('Recréer un compte'), banni ? findsNothing : findsOne);
      if (banni) s.avance(const Duration(days: 7));
      s.coupeReseau(false);
      await pose(t);
      await touche(t, find.text('Recréer un compte'));
      expect(s.porte, Porte.bienvenue);
      expect(find.text('Se connecter'), findsOne);
    }
  });

  testWidgets('une session finie le dit une fois le réseau là, et se rouvre', (t) async {
    final s = await ouvre(t);
    const ligne = 'Session finie : se reconnecter';
    s.sessionFinie = true;
    s.coupeReseau(true);
    await pose(t);
    expect(find.text(ligne), findsNothing);
    s.coupeReseau(false);
    await pose(t);
    s.refuse = true;
    await touche(t, find.text(ligne));
    expect(find.text('Pas de réseau'), findsOne);
    s.refuse = false;
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, find.text(ligne));
    expect(find.text(ligne), findsNothing);
  });

  testWidgets('une création refusée se dit et se refait', (t) async {
    final s = await ouvre(t);
    await ecrans['valider']!(t);
    s.refuse = true;
    await touche(t, 'Créer mon compte');
    expect(find.text('Compte non créé, à refaire'), findsOne);
    s.refuse = false;
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, 'Créer mon compte');
    expect(find.text('Compte non créé, à refaire'), findsNothing);
    expect(find.text('Créer mon compte').hitTestable(), findsNothing);
  });

  testWidgets('dessiner et écrire sur une photo : se défait, se déplace, et l’image rendue est neuve', (t) async {
    final s = await ouvre(t);
    await ecrans['momretouche']!(t);
    final image = find.bySemanticsLabel('Image'), defait = find.bySemanticsLabel('Défaire');
    final centre = t.getCenter(image);
    await touche(t, 'Dessiner');
    await t.dragFrom(centre, const Offset(60, 30));
    await pose(t);
    await touche(t, defait);
    await t.dragFrom(centre, const Offset(40, 50));
    await pose(t);
    await touche(t, 'Texte');
    await t.enterText(find.byType(EditableText), 'Le lac');
    await pose(t);
    await touche(t, 'Police 3');
    await t.drag(find.bySemanticsLabel('Taille du texte'), const Offset(60, 0));
    await t.tapAt(centre + const Offset(0, 60));
    await pose(t);
    await t.dragFrom(centre + const Offset(0, 60), const Offset(0, -90));
    await pose(t);
    await touche(t, 'OK');
    await calcule(t);
    expect(find.text('Modifiée'), findsOne);
    await touche(t, 'Choisir qui le voit');
    await touche(t, find.text('Partager').last);
    expect(s.mesMoments.single.image, isNot(paysage));
  });

  testWidgets('un texte effacé lettre à lettre ne laisse rien à défaire', (t) async {
    await ouvre(t);
    await ecrans['momretouche']!(t);
    await touche(t, 'Texte');
    await t.enterText(find.byType(EditableText), 'Le');
    await pose(t);
    await t.enterText(find.byType(EditableText), '');
    await pose(t);
    await touche(t, 'Texte');
    await touche(t, 'OK');
    await calcule(t);
    expect(find.text('Modifiée'), findsNothing);
  });

  testWidgets('un trajet se parcourt, s’enregistre, s’envoie, se supprime et revient', (t) async {
    final s = await ouvre(t), avant = s.trajetsGardes.length;
    await ecrans['trajet']!(t);
    String heure() => t.getSemantics(find.bySemanticsLabel('Moment du trajet')).value;
    final fin = heure();
    final curseur = t.getRect(find.bySemanticsLabel('Moment du trajet'));
    await t.tapAt(curseur.centerLeft + const Offset(14, 0));
    await pose(t);
    final debut = heure();
    expect(debut, isNot(fin));
    await t.dragFrom(curseur.centerLeft + const Offset(14, 0), Offset(curseur.width / 2, 0));
    await pose(t);
    expect(heure(), isNot(debut));
    await t.tapAt(t.getCenter(find.byType(Plan)));
    await touche(t, 'Vitesse de lecture, 1×');
    expect(find.bySemanticsLabel('Vitesse de lecture, 2×'), findsOne);
    await touche(t, find.text('Enregistrer'));
    await touche(t, find.text('Annuler').last);
    expect(s.trajetsGardes.length, avant);
    await touche(t, find.text('Enregistrer'));
    await touche(t, find.text('Enregistrer').last);
    expect(s.trajetsGardes.length, avant + 1);
    await touche(t, 'Fermer');
    await vers(t, find.text('Trajets enregistrés'));
    await touche(t, find.bySemanticsLabel(RegExp('^Envoyer le trajet de')).first);
    expect(find.text('À lire (PDF)'), findsOne);
    t.state<NavigatorState>(find.byType(Navigator).first).pop();
    await pose(t);
    final n = s.trajetsGardes.length;
    await touche(t, find.bySemanticsLabel(RegExp('^Supprimer le trajet de')).first);
    expect(s.trajetsGardes.length, n - 1);
    await touche(t, 'Annuler');
    expect(s.trajetsGardes.length, n);
  });

  testWidgets('un groupe de la carte se crée, se renomme, perd un membre, le retrouve, et disparaît', (t) async {
    final s = await ouvre(t), n = s.cercles.length;
    await onglet(t, 'Carte');
    await touche(t, 'Nouveau groupe sur la carte');
    await t.enterText(find.byType(EditableText).last, 'Randonnée');
    await pose(t);
    await touche(t, find.text('Max').hitTestable().last);
    await touche(t, find.text('Lina').hitTestable().last);
    await touche(t, 'Créer');
    expect((s.cercles.length, s.cercles.last.nom), (n + 1, 'Randonnée'));
    expect(s.cercles.last.membres, unorderedEquals(['max', 'lina']));
    Future<void> membres() => vers(t, find.widgetWithText(Ligne, 'Membres'));
    await membres();
    await t.drag(find.text('Max').hitTestable().last, const Offset(-150, 0));
    await pose(t);
    expect(s.cercles.last.membres, ['lina']);
    await touche(t, 'Annuler');
    expect(s.cercles.last.membres, containsAll(['max', 'lina']));
    await touche(t, find.text('Ajouter').last);
    await touche(t, find.text('Noé').hitTestable().last);
    expect(s.cercles.last.membres, hasLength(3));
    await t.enterText(find.byType(EditableText).last, 'Col noir');
    await pose(t);
    await vers(t, find.text('Enregistrer').last);
    expect(s.cercles.last.nom, 'Col noir');
    await membres();
    await vers(t, find.text('Supprimer ce groupe'));
    expect(s.cercles, hasLength(n));
    await touche(t, 'Annuler');
    expect(s.cercles, hasLength(n + 1));
  });

  testWidgets('le menu d’un membre nomme administrateur, puis retire du groupe', (t) async {
    final s = await ouvre(t);
    await ecrans['membre']!(t);
    final g = s.discussions.firstWhere((d) => d.nom == 'Famille').id, chef = s.discussion(g)!.admins.contains('max');
    const nomme = 'Nommer administrateur', ote = "Retirer le rôle d'administrateur";
    await touche(t, find.text(chef ? ote : nomme));
    expect(s.discussion(g)!.admins.contains('max'), !chef);
    await touche(t, find.text('Max').hitTestable());
    expect(find.text(chef ? nomme : ote), findsOne);
    await touche(t, find.text('Supprimer du groupe'));
    expect(s.discussion(g)!.membres.any((m) => m.id == 'max'), isFalse);
  });

  testWidgets('les notifications d’une discussion se règlent à part', (t) async {
    final s = await ouvre(t);
    await ecrans['fiche']!(t);
    final l = Choix.notification.valeurs;
    await vers(t, find.widgetWithText(Ligne, 'Notifications'));
    await touche(t, find.text(l.last).last);
    expect(s.discussion('lina')!.notif, l.length - 1);
    if (find.text('Par défaut').evaluate().isEmpty) await touche(t, find.widgetWithText(Ligne, 'Notifications'));
    await touche(t, find.text('Par défaut').last);
    expect(s.discussion('lina')!.notif, isNull);
  });

  testWidgets('changer de nom : sans réseau, le nom n’est pas dit pris', (t) async {
    final s = await ouvre(t);
    await ecrans['compte']!(t);
    await t.enterText(find.byType(EditableText), 'hugo_neuf');
    await pose(t);
    s.refuse = true;
    await touche(t, 'Changer');
    expect(find.text('Pas de réseau'), findsOne);
    s.refuse = false;
    await t.pump(const Duration(seconds: 4));
    await pose(t);
    await touche(t, 'Changer');
    expect(s.moi.compte, 'hugo_neuf');
  });

  testWidgets('les teintes : couleur, puis force', (t) async {
    await ouvre(t);
    await ecrans['theme2']!(t);
    final g = find.byType(Glissiere);
    await t.ensureVisible(g.first);
    await pose(t);
    final avant = t.widget<Glissiere>(g.first).v;
    await t.tapAt(t.getRect(g.first).centerRight - const Offset(20, 0));
    await pose(t);
    expect(t.widget<Glissiere>(g.first).v, isNot(avant));
    final force = t.widget<Glissiere>(g.at(1)).v;
    await t.ensureVisible(g.at(1));
    await pose(t);
    await t.tapAt(t.getRect(g.at(1)).centerLeft + const Offset(14, 0));
    await pose(t);
    expect(t.widget<Glissiere>(g.at(1)).v, lessThan(force));
  });

  testWidgets('À propos : chaque ligne ouvre son texte', (t) async {
    await ouvre(t);
    await ecrans['apropos']!(t);
    for (final (ligne, dit) in const [
      ('Conditions', 'Ce qui est interdit'),
      ('Données visibles par le serveur', 'Adresse IP'),
      ('Open source', "Tout le monde peut lire et vérifier le code de l'app."),
      ('Licences', 'Écritures'),
    ]) {
      await touche(t, find.widgetWithText(Ligne, ligne));
      expect(find.text(dit), findsOne, reason: ligne);
      t.state<NavigatorState>(find.byType(Navigator).first).pop();
      await pose(t);
    }
  });

  testWidgets('dans un champ, tenir ouvre Tout, Copier, Couper, Coller', (t) async {
    await ouvre(t);
    await discussion(t, 'Lina');
    final champ = find.byType(EditableText).last;
    await t.enterText(champ, 'Bonjour Lina');
    await pose(t);
    await t.longPressAt(t.getTopLeft(champ) + const Offset(20, 10));
    await pose(t);
    expect(t.state<EditableTextState>(champ).widget.selectionControls, isA<Poignees>());
    await touche(t, 'Tout');
    final v = t.state<EditableTextState>(champ).textEditingValue;
    expect(v.selection.textInside(v.text), 'Bonjour Lina');
    await touche(t, 'Couper');
    expect(t.state<EditableTextState>(champ).textEditingValue.text, isEmpty);
  });
}
