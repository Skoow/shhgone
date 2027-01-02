import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/app.dart';
import 'package:shhgone/hote/gardes.dart' show crc32;
import 'package:shhgone/hote/local.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';
import 'package:shhgone/theme/couleurs.dart';

import '../outils.dart';
import 'banc.dart';

void main() {
  setUpAll(polices);

  test("ce que l'appareil garde se relit, et le reste ne casse rien", () {
    final c = Communs()
      ..silence = 5
      ..reglages = const Reglages(
        teinte: Teinte.foret,
        bascules: {Cle.vibrations: false},
        choix: {Choix.son: 2},
        calme: (1, 2),
      );
    c.couleurs['i'] = 7;
    final l = Local()
      ..categories = [
        const Categorie('Jeux', icone: 22, couleur: 3, discussions: {'a'}),
      ];
    l.favoris.add('a');
    l.minuteurs['a'] = 1;
    l.premiers['b'] = (moi: true, heure: 2, texte: 'Salut', fin: 3, ouvert: false);
    l.brouillons['a'] = 'à finir';
    l.teintes['a'] = Teinte.ocean;
    l.retraits.add((ou: 'g', quoi: 'lien'));
    final r = Local.lis(utf8.decode(l.enOctets()));
    expect(r.enOctets(), l.enOctets());
    expect(r.retraits, l.retraits);
    expect((r.categories.single.dessin, r.categories.single.teinte), ('game-controller', 3));
    final d = Communs.lis(utf8.decode(c.enOctets()));
    expect(d.enOctets(), c.enOctets());
    expect((d.reglages.teinte, d.reglages.actif(Cle.vibrations), d.reglages.rang(Choix.son)), (Teinte.foret, false, 2));
    for (final x in ['', '[', '3', '{"reglages":7,"categories":{"a":1},"favoris":3,"brouillons":[1]}']) {
      expect(Local.lis(x).enOctets(), Local().enOctets(), reason: x);
      expect(Communs.lis(x).enOctets(), Communs().enOctets(), reason: x);
    }
    expect(Communs.lis('{"reglages":{"teinte":"inconnue","choix":{"son":99}}}').reglages.rang(Choix.son), 0);
  });

  testWidgets('une photo illisible ou démesurée ne se montre pas', (t) async {
    final bonne = File('android/app/src/main/res/mipmap-hdpi/ic_launcher.png').readAsBytesSync();
    // Même fichier, mais son en-tête annonce tant de points de côté.
    Uint8List de(int cote) {
      final o = Uint8List.fromList(bonne), v = ByteData.sublistView(o);
      v
        ..setUint32(16, cote)
        ..setUint32(20, cote)
        ..setUint32(29, crc32(Uint8List.sublistView(o, 12, 29)));
      return o;
    }

    await t.runAsync(() async {
      expect(await montrable(bonne), isTrue);
      for (final (cote, photo, vignette) in [(512, true, true), (1100, true, false), (2048, true, false)]) {
        expect((await montrable(de(cote)), await montrable(de(cote), vignette: true)), (photo, vignette));
      }
      expect((await montrable(de(2400)), await montrable(de(65535))), (false, false));
      expect(await montrable(Uint8List.fromList(utf8.encode('pas une image'))), isFalse);
    });
  });

  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null);

  testWidgets('les vrais écrans, sur le vrai moteur et le vrai serveur', skip: sauf, (t) async {
    t.view
      ..physicalSize = moyen
      ..devicePixelRatio = 1;
    addTearDown(t.view.reset);
    Future<T> vrai<T>(Future<T> Function() f) async => (await t.runAsync(f)) as T;

    /// Laisse le réseau et les écrans avancer jusque-là.
    Future<void> attend(bool Function() f, String quoi) async {
      for (var i = 0; i < 300 && !f(); i++) {
        await vrai(() => Future<void>.delayed(const Duration(milliseconds: 100)));
        await t.pump(const Duration(milliseconds: 100));
      }
      expect(f(), isTrue, reason: quoi);
      await pose(t);
    }

    final srv = await vrai(Serveur.lance);
    final telA = await vrai(() => TelephoneEssai.allume(srv)), telB = await vrai(() => TelephoneEssai.allume(srv));
    Future<SourceMoteur> ouvre(TelephoneEssai x) =>
        vrai(() => ouvreEssai(site: srv.site, plateforme: x, bibliotheque: pont, essais: true));
    var a = await ouvre(telA);
    final b = await ouvre(telB);

    // B s'inscrit sans écran.
    await vrai(() async {
      expect(await b.compteLibre('bruno_y'), isTrue);
      expect(await b.creeCompte('bruno_y'), matches(r'^[0-9A-Z]{4}(-[0-9A-Z]{4}){7}$'));
      await b.clefGardee();
    });
    expect(b.porte, Porte.ouverte);

    // A, par les écrans : bienvenue, nom, conditions, clé, guide.
    await t.pumpWidget(App(key: UniqueKey(), source: a));
    await pose(t);
    await touche(t, find.text('Créer un compte'));
    await t.enterText(find.byType(EditableText), 'alice_y');
    await pose(t);
    await touche(t, find.text('Suivant'));
    await attend(() => find.text('Créer mon compte').evaluate().isNotEmpty, 'nom accepté');
    await touche(t, find.bySemanticsLabel("J'ai au moins 15 ans et j'accepte les conditions"));
    await touche(t, find.text('Créer mon compte'));
    await attend(() => telA.gestes > 0 && find.textContaining('récupération').evaluate().isNotEmpty, 'clé montrée');
    await gardeClef(t);
    await touche(t, find.text('Passer'));
    await attend(() => a.porte == Porte.ouverte, 'compte ouvert');
    expect(find.text('Discussions').hitTestable(), findsWidgets);

    // A demande B, qui accepte.
    Future<void> ajoute(String texte, String bouton, String dit) async {
      if (find.byType(EditableText).evaluate().isEmpty) await ajouter(t);
      await t.enterText(find.byType(EditableText), texte);
      await pose(t);
      await touche(t, find.text(bouton));
      await attend(() => find.text(dit).evaluate().isNotEmpty, dit);
    }

    await ajoute('personne_y', 'Ajouter @personne_y', 'Aucun compte à ce nom');
    await ajoute('bruno_y', 'Ajouter @bruno_y', 'Demande envoyée');
    await attend(() => a.demandee(b.moi.id), 'demande partie');
    b.releve();
    await attend(() => b.demandes.isNotEmpty, 'demande reçue');
    expect(b.demandes.single.personne.compte, 'alice_y');
    b.repondsDemande(b.demandes.single, accepte: true);
    await attend(() => a.contacts.isNotEmpty && b.contacts.isNotEmpty, 'contacts');
    final idA = a.moi.id, idB = b.moi.id;
    expect((a.contacts.single.compte, b.contacts.single.compte), ('bruno_y', 'alice_y'));

    expect(await vrai(() => a.verifie(idB)), isFalse, reason: 'rien écrit');

    // Lien et QR code neufs à chaque fois ; un lien ne s'ouvre qu'une fois.
    final liens = [for (var i = 0; i < 2; i++) await vrai(b.monLien)];
    expect(liens.toSet(), hasLength(2));
    expect(liens.first, startsWith('${srv.site.authority}/i#'));
    expect(codeDeLien('Voici : https://${liens.first} à bientôt'), hasLength(22));
    expect(codeDeLien('https://${liens.first}x'), isNull, reason: 'mal recopié');
    // Coupé, il n'ouvre plus rien.
    expect(b.lienFin, isNotNull);
    expect(await vrai(a.relitLien), isTrue);
    expect((a.lienFin, await vrai(b.coupeLien), b.lienFin), (null, true, null));
    final coupe = liens.last!;
    liens.setAll(0, [for (var i = 0; i < 2; i++) await vrai(b.monLien)]);
    final codes = [for (var i = 0; i < 2; i++) await vrai(b.monCode)];
    expect(codes.first!.cote, 53);
    expect(codes.first!.cases, isNot(codes.last!.cases));
    final telC = await vrai(() => TelephoneEssai.allume(srv)), c = await ouvre(telC);
    await vrai(() async {
      await c.compteLibre('chloe_y');
      await c.creeCompte('chloe_y');
      await c.clefGardee();
      expect(await c.ajoute('https://$coupe'), Ajout.absent);
      expect(await c.ajoute('https://${liens.first}'), Ajout.partie);
      await b.relitLien();
      expect(b.lienFin, isNotNull, reason: "l'autre attend encore");
      expect(await c.ajoute('https://${liens.first}'), Ajout.absent);
      expect(await c.ajoute('https://${liens.last}'), Ajout.deja);
      await c.ferme();
      await telC.eteins();
    });

    // A écrit par l'écran ; B répond ; A le lit en regardant.
    await touche(t, 'Nouvelle discussion');
    await touche(t, find.bySemanticsLabel(RegExp('^Écrire à ')));
    await attend(() => a.contacts.single.id == idB && find.byType(EditableText).evaluate().isNotEmpty, 'conversation');
    await t.enterText(find.byType(EditableText), 'Salut Bruno');
    await pose(t);
    await touche(t, 'Envoyer');
    String texte(Message m) => (m.contenu as Texte).texte;
    await attend(() => b.messages(idA).isNotEmpty, 'message reçu');
    expect((texte(b.messages(idA).single), b.discussions.single.nonLus), ('Salut Bruno', 1));
    b.marqueLue(idA);
    await attend(() => a.messages(idB).single.etat == EtatEnvoi.vu, 'vu');
    final lu = a.messages(idB).single.lu!;
    expect(lu.isBefore(a.messages(idB).single.heure) || lu.isAfter(a.maintenant), isFalse);
    await vrai(() => b.ecris(idA, const Texte('Salut Alice'), repond: b.messages(idA).single.id));
    await attend(() => find.text('Salut Alice', findRichText: true).evaluate().isNotEmpty, "réponse à l'écran");
    await attend(() => b.messages(idA).last.etat == EtatEnvoi.vu, 'lu en regardant');
    expect(a.messages(idB).last.repond, (idA, 'Salut Bruno'));

    // Reconnu : seulement son téléphone d'aujourd'hui, et seulement s'il a déjà écrit.
    expect(a.contacts.single.verifiee, isFalse);
    expect(await vrai(() => a.verifie(idB)), isTrue);
    await attend(() => a.contacts.single.verifiee && a.discussion(idB)!.membres.single.verifiee, 'bouclier');
    expect(b.contacts.single.verifiee, isFalse);

    // L'âge signé par le serveur, le même pour soi et chez l'autre.
    final mois = DateTime.utc(DateTime.now().toUtc().year, DateTime.now().toUtc().month);
    expect([
      for (final d in [a.moi.depuis, b.contacts.single.depuis, a.contacts.single.depuis]) (d!.year, d.month),
    ], List.filled(3, (mois.year, mois.month)));

    // Effacé chez les deux, à l'écran aussi.
    b.efface(idA, b.messages(idA).last.id, partout: true);
    await attend(() => a.messages(idB).length == 1, 'effacé');
    await attend(() => find.text('Salut Alice', findRichText: true).evaluate().isEmpty, "effacé de l'écran");

    // Une photo : prise chez l'autre dès que la discussion la montre.
    final petite = File('test/hote/vignette.webp');
    final octets = petite.readAsBytesSync();
    expect(
      await vrai(
        () => b.envoieFichier(
          idA,
          petite.absolute.path,
          nom: 'a.webp',
          mime: 'image/webp',
          taille: octets.length,
          sorte: 'image',
        ),
      ),
      isTrue,
    );
    Photo? photo() => a.messages(idB).map((m) => m.contenu).whereType<Photo>().firstOrNull;
    await attend(() => photo()?.image != null, 'photo reçue');
    expect(photo()!.image, octets);
    b.efface(idA, b.messages(idA).last.id, partout: true);
    await attend(() => photo() == null, 'photo effacée');

    // Trop lourde, elle ne se télécharge pas seule : à la personne de le demander.
    final lourde = File('${telB.dossier.path}/lourde')..writeAsBytesSync(jpeg(Uint8List(32 << 20)));
    expect(
      await vrai(
        () => b.envoieFichier(
          idA,
          lourde.path,
          nom: 'b.png',
          mime: 'image/png',
          taille: lourde.lengthSync(),
          sorte: 'image',
        ),
      ),
      isTrue,
    );
    await attend(() => a.messages(idB).last.contenu is Document, 'lourde annoncée');
    await vrai(() => Future<void>.delayed(const Duration(seconds: 2)));
    await t.pump();
    final doc = a.messages(idB).last.contenu as Document;
    expect((doc.etat, doc.part), (EtatFichier.aTelecharger, 0));
    b.efface(idA, b.messages(idA).last.id, partout: true);
    await attend(() => a.messages(idB).length == 1, 'lourde effacée');

    // Au retour dans l'app, rien ne se revoit avant que le moteur ait dit si le verrou est à demander.
    Finder mots() => find.text('Salut Bruno', findRichText: true).hitTestable();
    Future<void> sors() async {
      for (final e in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]) {
        t.binding.handleAppLifecycleStateChanged(e);
      }
      for (final e in [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        t.binding.handleAppLifecycleStateChanged(e);
      }
      await t.pump();
      expect(mots(), findsNothing);
    }

    expect(mots(), findsOne);
    await sors();
    await attend(() => mots().evaluate().isNotEmpty, 'de retour');

    // Réglages : le verrou et les accusés suivent la personne, le reste est gardé ici.
    a
      ..regle(a.reglages.choisit(Choix.delai, 2).bascule(Cle.vu).avec(teinte: Teinte.ocean))
      ..gardeBrouillon(idB, 'à finir');
    await attend(() => a.reglages.rang(Choix.delai) == 2 && !a.reglages.actif(Cle.vu), 'réglages');
    await vrai(() => Future<void>.delayed(const Duration(milliseconds: 600)));
    await t.pump(const Duration(seconds: 1));

    // L'app se ferme ; rouverte, la porte s'ouvre par la passkey, et tout est là.
    await t.pumpWidget(const SizedBox());
    await vrai(a.ferme);
    a = await ouvre(telA);
    expect((a.porte, a.connu!.compte), (Porte.verrouillee, 'alice_y'));
    expect([...a.contacts, ...a.messages(idB), ...a.discussions], isEmpty);
    await t.pumpWidget(App(key: UniqueKey(), source: a));
    await pose(t);
    await touche(t, find.bySemanticsLabel('Déverrouiller avec Face ID'));
    await attend(() => a.porte == Porte.ouverte && find.text('Salut Bruno').evaluate().isNotEmpty, 'rouverte');
    expect((a.brouillon(idB), a.contacts.single.verifiee), ('à finir', true));
    expect((a.reglages.teinte, a.reglages.rang(Choix.delai), a.reglages.actif(Cle.vu)), (Teinte.ocean, 2, false));

    // Supprimer le compte : le nom n'est plus à personne, le téléphone est vide.
    await vrai(a.prouve);
    a.supprimeCompte();
    await attend(() => a.porte == Porte.bienvenue && a.connu == null, 'supprimé');
    await attend(() => telA.trousseau.isEmpty, 'trousseau vidé');

    await t.pumpWidget(const SizedBox());
    await vrai(() => Future.wait([a.ferme(), b.ferme()]));
    await vrai(() => Future.wait([telA.eteins(), telB.eteins()]));
    await vrai(srv.ferme);
  });
}
