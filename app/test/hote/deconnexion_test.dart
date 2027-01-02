import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

/// Se déconnecter ne perd rien (D42-161) : le même compte retrouve tout sur ce téléphone, un autre n'en voit rien.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test('se déconnecter, puis retrouver ses messages', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final telA = await TelephoneEssai.allume(srv), telB = await TelephoneEssai.allume(srv);
    addTearDown(telA.eteins);
    addTearDown(telB.eteins);
    Future<SourceMoteur> ouvre(TelephoneEssai t) => ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont);
    var a = await ouvre(telA);
    final b = await ouvre(telB);
    addTearDown(b.ferme);
    Future<String> cree(SourceMoteur s, String nom) async {
      expect(await s.compteLibre(nom), isTrue);
      final cle = await s.creeCompte(nom);
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom, 'compte $nom');
      return cle!;
    }

    final cle = await cree(a, 'alice_d');
    await cree(b, 'bruno_d');
    await amis(a, b);
    final ia = a.moi.id, ib = b.moi.id;
    List<String> lus(SourceMoteur s, String ik) => [
      for (final m in s.messages(ik))
        if (m.contenu case Texte(:final texte)) texte,
    ];
    Future<void> sort(SourceMoteur s, TelephoneEssai t) async {
      s.deconnecte();
      await attend(() => s.porte == Porte.bienvenue && t.trousseau.isEmpty, 'déconnecté');
    }

    await a.ecris(ib, const Texte('avant un'));
    await attend(() => b.discussions.isNotEmpty && lus(b, ia).length == 1, 'chez B');
    await b.ecris(ia, const Texte('avant deux'));
    await attend(() => lus(a, ib).length == 2, 'chez A');
    await a.verifie(ib);
    await b.verifie(ia);
    await attend(() => b.contacts.single.verifiee, 'reconnue');
    a.gardeBrouillon(ib, 'pas fini');
    await a.ecris(Discussion.idNotes, const Texte('Code du garage'));
    await attend(() => lus(a, Discussion.idNotes).length == 1, 'note');

    /// Comptes dont ce téléphone garde quelque chose ; app fermée.
    Set<String> etiquettes() {
      final g = Gardes.ouvre(telA.dossier), l = {for (final nom in g.tout.keys) Gardes.etiquette(nom)};
      g.ferme();
      return l;
    }

    final cles = [for (final c in telA.trousseau.values) Uint8List.fromList(c)];

    /// App installée puis déconnectée : ni nom, ni texte, ni clé ne se lit.
    void illisible() {
      final tout = Uint8List.fromList([
        for (final f in telA.dossier.listSync(recursive: true))
          if (f is File) ...f.readAsBytesSync(),
      ]);
      final mots = ['alice_d', 'bruno_d', 'avant un', 'avant deux', 'pas fini', 'Code du garage', cle];
      for (final x in [for (final m in mots) ...aiguilles(m), ...cles]) {
        expect(contient(tout, x), isFalse, reason: 'lisible : ${utf8.decode(x, allowMalformed: true)}');
      }
    }

    expect(cles, isNotEmpty);
    illisible();
    await sort(a, telA);
    illisible();
    expect([a.discussions, a.contacts, a.messages(ib)], everyElement(isEmpty));
    expect(a.connu, isNull);
    expect(surDisque(telA.dossier).length, greaterThan(1000), reason: 'tout est encore là');
    await b.ecris(ia, const Texte('pendant'));

    // L'app relancée ne dit pas ses clés perdues, et rouvre tout par la passkey.
    await a.ferme();
    expect(etiquettes(), hasLength(1), reason: 'ni session, ni nom du compte');
    for (final x in aiguilles('alice_d')) {
      expect(contient(surDisque(telA.dossier), x), isFalse, reason: 'nom du compte lisible');
    }
    a = await ouvre(telA);
    expect((a.porte, a.clesPerdues, a.connu), (Porte.bienvenue, false, null));
    expect(await a.entre(), Connexion.ouverte);
    await attend(() => a.porte == Porte.ouverte && lus(a, ib).length == 3, 'retrouvé');
    expect(lus(a, ib), ['avant un', 'avant deux', 'pendant']);
    await attend(() => lus(a, Discussion.idNotes).length == 1, 'mes notes aussi');
    expect(a.brouillon(ib), 'pas fini');
    await a.ecris(ib, const Texte('après'));
    await attend(() => lus(b, ia).contains('après'), 'de nouveau chez B');
    expect(lus(b, ia), ['avant un', 'avant deux', 'pendant', 'après']);
    expect((b.contacts.single.verifiee, b.contacts.single.aRevoir), (true, false), reason: 'même téléphone');

    // Un autre compte sur ce téléphone ne voit rien du premier, et ne l'efface pas.
    await sort(a, telA);
    await cree(a, 'chloe_d');
    expect([a.discussions, a.contacts], everyElement(isEmpty));
    await sort(a, telA);
    expect(await a.entreAvecClef(cle), Connexion.ouverte);
    await attend(() => a.porte == Porte.ouverte && lus(a, ib).length == 4, 'par la clé');

    // « Tout effacer » prend aussi les brouillons.
    expect(a.brouillon(ib), 'pas fini');
    expect(await a.effaceTout(), isTrue);
    expect(a.brouillon(ib), isEmpty);
    await attend(
      () => lus(a, Discussion.idNotes).isEmpty && lus(a, ib).isEmpty && !lus(b, ia).contains('avant un'),
      'effacé des deux côtés',
    );

    // Supprimer le compte efface vraiment tout ce qui était à lui.
    await a.prouve();
    a.supprimeCompte();
    await attend(() => a.porte == Porte.bienvenue && telA.trousseau.isEmpty, 'supprimé');
    await a.ferme();
    expect(etiquettes(), hasLength(1), reason: 'il reste chloe_d, chiffrée');
  }, timeout: const Timeout(Duration(minutes: 3)));

  // Un serveur reparti de rien ne connaît plus le compte, comme après 13 mois ou un bannissement (D42-303).
  test('compte effacé du serveur : les notes et les messages gardés se rouvrent', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final tel = await TelephoneEssai.allume(srv);
    addTearDown(tel.eteins);
    Future<SourceMoteur> ouvre() => ouvreEssai(site: srv.site, plateforme: tel, bibliotheque: pont);
    var a = await ouvre();
    expect(await a.compteLibre('alice_f'), isTrue);
    await a.creeCompte('alice_f');
    await a.clefGardee();
    await attend(() => a.porte == Porte.ouverte && a.moi.compte == 'alice_f', 'compte');
    await a.ecris(Discussion.idNotes, const Texte('Code du garage'));
    String? note(SourceMoteur s) => switch (s.messages(Discussion.idNotes).lastOrNull?.contenu) {
      Texte(:final texte) => texte,
      _ => null,
    };
    await attend(() => note(a) != null, 'note');
    await a.prouve();

    await srv.tue();
    srv.donnees
      ..deleteSync(recursive: true)
      ..createSync();
    await srv.relance();
    // L'état du compte se lit toutes les quinze minutes, ou au retour dans l'app.
    for (final e in const <AppLifecycleState>[.inactive, .hidden, .inactive, .resumed]) {
      WidgetsBinding.instance.handleAppLifecycleStateChanged(e);
    }
    await attend(() => a.porte == Porte.verrouillee, 'la session ne vaut plus rien');
    expect(note(a), isNull);
    // La première preuve anti-robot, cherchée d'avance, venait de l'ancien serveur.
    await a.entre();
    expect(await a.entre(), Connexion.ouverte);
    await attend(() => a.porte == Porte.ouverte && note(a) == 'Code du garage', 'rouverte');
    await Future<void>.delayed(const Duration(seconds: 3));
    expect((a.porte, note(a)), (Porte.ouverte, 'Code du garage'), reason: 'elle reste ouverte');
    expect(a.sansCompte, isTrue, reason: 'le serveur a dit que ce compte n\'existe plus');

    // À chaque relance, un seul geste ; sans réseau aussi.
    for (final coupe in [false, true]) {
      await a.ferme();
      if (coupe) await srv.tue();
      a = await ouvre();
      await attend(() => a.porte == Porte.verrouillee, 'relancée');
      final gestes = tel.gestes;
      expect(await a.entre(), Connexion.ouverte);
      await attend(() => a.porte == Porte.ouverte && note(a) == 'Code du garage', 'rouverte');
      await Future<void>.delayed(const Duration(seconds: 3));
      expect((a.porte, tel.gestes - gestes), (Porte.ouverte, 1));
      expect((a.sansCompte, a.banni), (!coupe, null), reason: 'sans réseau, le serveur n\'a rien dit');
    }
    await a.ferme();
  }, timeout: const Timeout(Duration(minutes: 2)));

  test('session finie : tout se lit hors réseau, et se reconnecter ne perd rien', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final telA = await TelephoneEssai.allume(srv), telB = await TelephoneEssai.allume(srv);
    addTearDown(telA.eteins);
    addTearDown(telB.eteins);
    Future<SourceMoteur> ouvre(TelephoneEssai t) => ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont);
    var a = await ouvre(telA);
    final b = await ouvre(telB);
    addTearDown(() => a.ferme());
    addTearDown(b.ferme);
    for (final (s, nom) in [(a, 'alice_g'), (b, 'bruno_g')]) {
      expect(await s.compteLibre(nom), isTrue);
      await s.creeCompte(nom);
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom, 'compte $nom');
    }
    await amis(a, b);
    final ia = a.moi.id, ib = b.moi.id;
    List<String> lus(SourceMoteur s, String ik) => [
      for (final m in s.messages(ik))
        if (m.contenu case Texte(:final texte)) texte,
    ];
    await a.ecris(ib, const Texte('un'));
    await attend(() => b.discussions.isNotEmpty && lus(b, ia).length == 1, 'chez B');
    await b.ecris(ia, const Texte('deux'));
    await a.ecris(Discussion.idNotes, const Texte('Code du garage'));
    await attend(() => lus(a, ib).length == 2 && lus(a, Discussion.idNotes).length == 1, 'chez A');
    a.gardeBrouillon(ib, 'pas fini');
    Future<void> garde(String quand) => attend(
      () =>
          '${(lus(a, ib), lus(a, Discussion.idNotes), a.brouillon(ib), a.discussions.length)}' ==
          '([un, deux], [Code du garage], pas fini, 1)',
      quand,
    );
    await a.prouve();

    await srv.finisSessions();
    for (final e in const <AppLifecycleState>[.inactive, .hidden, .inactive, .resumed]) {
      WidgetsBinding.instance.handleAppLifecycleStateChanged(e);
    }
    await attend(() => a.porte == Porte.verrouillee, 'la session ne vaut plus rien');
    await srv.tue();
    for (final relance in [false, true]) {
      if (relance) {
        await a.ferme();
        a = await ouvre(telA);
      }
      expect(await a.entre(), Connexion.ouverte);
      await attend(() => a.porte == Porte.ouverte && lus(a, ib).length == 2, 'ouverte hors réseau');
      expect((a.sessionFinie, a.sansCompte), (true, false));
      await garde('hors réseau, relancée : $relance');
    }

    await srv.relance();
    for (final x in [a, b]) {
      // La première preuve anti-robot venait d'avant l'arrêt du serveur.
      for (var n = 0; n < 5 && await x.entre() != Connexion.ouverte; n++) {
        await Future<void>.delayed(const Duration(seconds: 1));
      }
    }
    await attend(() => a.porte == Porte.ouverte && !a.sessionFinie && lus(a, ib).length == 2, 'reconnectée');
    await garde('reconnectée');
    await attend(() => a.contacts.length == 1, 'ses contacts');

    // La conversation reprend dans les deux sens.
    await attend(() => b.porte == Porte.ouverte && !b.sessionFinie, 'B aussi');
    await a.ecris(ib, const Texte('trois'));
    await attend(() => lus(b, ia).contains('trois'), 'chez B, après');
    await b.ecris(ia, const Texte('quatre'));
    await attend(() => lus(a, ib).contains('quatre'), 'chez A, après');
    expect(lus(a, ib), ['un', 'deux', 'trois', 'quatre']);
  }, timeout: const Timeout(Duration(minutes: 3)));

  test('passé par un autre téléphone entre-temps', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final tels = [for (var i = 0; i < 3; i++) await TelephoneEssai.allume(srv)];
    for (final t in tels) {
      addTearDown(t.eteins);
    }
    Future<SourceMoteur> ouvre(TelephoneEssai t) => ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont);
    var [a, b, c] = [for (final t in tels) await ouvre(t)];
    addTearDown(b.ferme);
    String? cle;
    for (final (s, nom) in [(a, 'alice_e'), (b, 'bruno_e')]) {
      expect(await s.compteLibre(nom), isTrue);
      final k = await s.creeCompte(nom);
      cle ??= k;
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom, 'compte $nom');
    }
    await amis(a, b);
    final ia = a.moi.id, ib = b.moi.id;
    Set<String> lus(SourceMoteur s, String ik) => {
      for (final m in s.messages(ik))
        if (m.contenu case Texte(:final texte)) texte,
    };

    await a.ecris(ib, const Texte('un'));
    await attend(() => lus(b, ia).contains('un'), 'un');
    Future<String> code(SourceMoteur s) async {
      await s.prouve();
      return s.codeTelephone();
    }

    // Le compte passe sur le deuxième téléphone pendant que le premier, app fermée, perd ses clés.
    expect(await c.entreAvecClef(cle!), Connexion.code);
    final pourC = await code(a);
    await a.ferme();
    tels[0].trousseau.clear();
    expect(await c.entreAvecCode(pourC), Connexion.ouverte);
    await attend(() => c.contacts.isNotEmpty, 'sur le deuxième');

    // Le premier y revient : un code est demandé, et ce qu'il gardait, dépassé, s'efface.
    a = await ouvre(tels[0]);
    expect(await a.entre(), Connexion.code);
    expect(await a.entreAvecCode(await code(c)), Connexion.ouverte);
    await attend(() => a.porte == Porte.ouverte && a.contacts.isNotEmpty, 'remplace');
    expect(lus(a, ib), isNot(contains('un')));
    a.commence(ib);
    await a.ecris(ib, const Texte('deux'));
    await attend(() => lus(b, ia).contains('deux'), 'la conversation reprend');
    await c.ferme();
    await a.ferme();
  }, timeout: const Timeout(Duration(minutes: 3)));
}
