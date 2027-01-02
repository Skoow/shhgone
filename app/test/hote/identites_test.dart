import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/theme/couleurs.dart';

import 'banc.dart';
import 'media_essai.dart';

/// Plusieurs identités dans un compte (D42-303) : rien de l'une ne se voit dans l'autre, ni ici ni sur le réseau.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  /// Deux comptes ouverts, prêts à s'appeler.
  Future<({SourceMoteur a, SourceMoteur b, TelephoneEssai telA, List<MediaEssai> medias})> duo() async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final telA = await TelephoneEssai.allume(srv), telB = await TelephoneEssai.allume(srv);
    addTearDown(telA.eteins);
    addTearDown(telB.eteins);
    final medias = [MediaEssai('203.0.113.1'), MediaEssai('203.0.113.2')];
    final [a, b] = [
      for (final (i, t) in [telA, telB].indexed)
        await ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont, appels: medias[i], essais: true),
    ];
    addTearDown(a.ferme);
    addTearDown(b.ferme);
    for (final (s, nom) in [(a, 'alice_j'), (b, 'bruno_j')]) {
      expect(await s.compteLibre(nom), isTrue);
      await s.creeCompte(nom);
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom && s.moi.id != 'moi', 'compte $nom');
    }
    return (a: a, b: b, telA: telA, medias: medias);
  }

  test('créer, changer, hors ligne, relancer, supprimer', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final telA = await TelephoneEssai.allume(srv), telB = await TelephoneEssai.allume(srv);
    addTearDown(telA.eteins);
    addTearDown(telB.eteins);
    Future<SourceMoteur> ouvre(TelephoneEssai t) =>
        ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont, essais: true);
    Future<void> cree(SourceMoteur s, String nom) async {
      expect(await s.compteLibre(nom), isTrue);
      await s.creeCompte(nom);
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom && s.moi.id != 'moi', 'compte $nom');
    }

    var a = await ouvre(telA);
    final b = await ouvre(telB);
    addTearDown(b.ferme);
    await cree(a, 'alice_i');
    await cree(b, 'bruno_i');
    await amis(a, b);
    final ib = b.moi.id, ia = a.moi.id;
    List<String> lus(SourceMoteur s, String ik) => [
      for (final m in s.messages(ik))
        if (m.contenu case Texte(:final texte)) texte,
    ];
    await a.ecris(ib, const Texte('par alice'));
    await attend(() => lus(b, ia).contains('par alice'), 'chez B');
    a
      ..gardeBrouillon(ib, 'brouillon secret')
      ..favori(ib, true)
      ..regle(a.reglages.avec(teinte: Teinte.foret));
    expect((a.identites.length, a.peutCreer(jetable: true), a.peutCreer(jetable: false)), (1, true, true));

    a.creeIdentite('Vélo', vie: Identite.semaine);
    await attend(() => a.identites.length == 2 && a.moi.nom == 'Vélo' && a.moi.id != 'moi', 'identité créée');
    final velo = a.moi, compte = velo.compte;
    expect(velo.id, isNot(ia));
    expect((velo.jetable, a.contacts.length, a.discussions.length), (true, 0, 0));
    expect((a.peutCreer(jetable: true), a.peutCreer(jetable: false)), (false, true));
    expect((a.brouillon(ib), a.reglages.teinte), ('', Teinte.foret));
    final fin = a.identites[1].fin!.difference(a.maintenant).inHours;
    expect(fin, inInclusiveRange(6 * 24, 7 * 24));

    // Le même contact, sous les deux.
    await amis(a, b);
    await attend(() => a.contacts.single.id == ib, 'contact de la seconde');
    await attend(() => b.contacts.length == 2, 'deux contacts chez B');
    await a.ecris(ib, const Texte('par velo'));
    await attend(() => lus(b, velo.id).contains('par velo'), 'chez B, de la seconde');
    expect(lus(b, ia), ['par alice']);
    await attend(() => lus(a, ib).isNotEmpty, 'sa discussion');
    expect(lus(a, ib), ['par velo']);
    a.gardeBrouillon(ib, 'autre brouillon');

    a.choisisIdentite('alice_i');
    await attend(() => a.moi.id == ia, 'première montrée');
    await attend(() => lus(a, ib).isNotEmpty, 'son fil');
    expect(lus(a, ib), ['par alice']);
    expect((a.brouillon(ib), a.contacts.single.favori), ('brouillon secret', true));
    await b.ecris(velo.id, const Texte('pour velo'));
    await attend(() => a.identites[1].nonLus == 1, 'non lu de la seconde');
    expect(a.discussions.single.nonLus, 0);

    a.prolongeIdentite(compte);
    await attend(() => a.identites[1].prolongee == 1, 'prolongée');
    a.metsHorsLigne(compte, true);
    await attend(() => a.identites[1].horsLigne, 'hors ligne');
    await b.ecris(velo.id, const Texte('pendant'));
    a.choisisIdentite(compte);
    await attend(() => a.moi.id == velo.id || a.moi.compte == compte, 'seconde montrée');
    await attend(() => lus(a, ib).length == 2, 'se lit hors ligne');
    expect(lus(a, ib), ['par velo', 'pour velo']);
    await a.ferme();

    a = await ouvre(telA);
    addTearDown(() => a.ferme());
    await a.entre();
    await attend(() => a.identites.length == 2, 'relancée');
    expect((a.moi.compte, a.brouillon(ib), a.reglages.teinte), ('alice_i', 'brouillon secret', Teinte.foret));
    a.choisisIdentite(compte);
    await attend(() => lus(a, ib).length == 2, 'hors ligne, relancée');
    expect(a.brouillon(ib), 'autre brouillon');
    a.metsHorsLigne(compte, false);
    await attend(() => lus(a, ib).contains('pendant'), 'revenue en ligne');

    // Sur le réseau : rien de la seconde sur une connexion qui porte la session ou une clé de la première.
    final siennes = srv.dites.where((x) => x.contains(compte) || x.contains(velo.id));
    expect(siennes, isNotEmpty);
    for (final x in siennes) {
      for (final mot in ['x-shh-session', 'alice_i', ia]) {
        expect(x.toLowerCase(), isNot(contains(mot.toLowerCase())));
      }
    }

    final gardees = telA.puces;
    expect(gardees, 2);
    a.supprimeIdentite(compte);
    await attend(() => a.identites.length == 1 && a.moi.id == ia, 'supprimée');
    await attend(() => telA.puces == 1, 'clé de puce effacée');
    await attend(() => lus(a, ib).isNotEmpty, 'fil de la première');
    expect(lus(a, ib), ['par alice']);
    expect(a.brouillon(ib), 'brouillon secret');
    expect(a.peutCreer(jetable: true), isTrue);
    await a.ferme();
    final g = Gardes.ouvre(telA.dossier);
    expect(g.tout, isNotEmpty);
    g.ferme();
    a = await ouvre(telA);
    await a.entre();
    await attend(() => lus(a, ib).isNotEmpty, 'première relue');
    expect(a.identites.length, 1);
  }, timeout: const Timeout(Duration(minutes: 4)));

  test("appel d'une identité qui n'est pas montrée, puis compte supprimé", skip: sauf, () async {
    final (:a, :b, :telA, :medias) = await duo();
    final ib = b.moi.id, ia = a.moi.id;
    a.creeIdentite('Travail');
    await attend(() => a.moi.nom == 'Travail' && a.moi.id != 'moi', 'identité créée');
    final travail = a.moi;
    expect((travail.jetable, a.identites[1].fin), (false, null));
    await amis(a, b);
    await b.ecris(travail.id, const Texte('avant'));
    await a.ecris(ib, const Texte('de travail'));
    bool chezB(String x) => b.messages(travail.id).any((m) => m.contenu is Texte && (m.contenu as Texte).texte == x);
    await attend(() => chezB('de travail'), 'chez B');

    a.choisisIdentite('alice_j');
    await attend(() => a.moi.id == ia, 'première montrée');
    while (a.appel?.etat != EtatDirect.entrant) {
      if (b.appel == null) b.appelle(travail.id);
      await Future<void>.delayed(const Duration(milliseconds: 300));
      if (b.appel?.etat == EtatDirect.sansReponse) b.raccroche();
    }
    expect((a.moi.id, a.appel!.avec), (travail.id, ib));
    a.decroche();
    await attend(() => [a, b].every((s) => s.appel?.etat == EtatDirect.enCours), 'décroché');
    await attend(() => medias.every((m) => m.saCle != null), 'reliés');
    for (final m in medias) {
      expect(m.ordres('paire').single['direct'], isFalse, reason: 'par le relais seulement');
    }
    a.choisisIdentite('alice_j');
    await Future<void>.delayed(const Duration(milliseconds: 500));
    expect((a.moi.id, a.appel?.etat), (travail.id, EtatDirect.enCours), reason: "l'écran de l'appel reste");
    a.raccroche();
    await attend(() => a.appel == null, 'raccroché');
    a.choisisIdentite('alice_j');
    await attend(() => a.moi.id == ia, 'première de nouveau');

    expect(telA.puces, 2);
    await a.prouve();
    expect(await a.supprimeCompte(), isTrue);
    await attend(() => !chezB('de travail'), "message de l'identité effacé chez B");
    await attend(() => telA.trousseau.isEmpty && telA.puces == 1, 'rien ne reste ici');
  }, timeout: const Timeout(Duration(minutes: 4)));

  test("identité créée pendant un appel : l'écran de l'appel reste", skip: sauf, () async {
    final (:a, :b, telA: _, medias: _) = await duo();
    final ib = b.moi.id, ia = a.moi.id;
    await amis(a, b);
    a.appelle(ib);
    await attend(() => b.appel?.etat == EtatDirect.entrant, 'sonne');
    b.decroche();
    await attend(() => [a, b].every((s) => s.appel?.etat == EtatDirect.enCours), 'décroché');
    a.creeIdentite('Travail');
    await attend(() => a.identites.length == 2, 'créée');
    await Future<void>.delayed(const Duration(milliseconds: 500));
    expect((a.moi.id, a.appel?.etat), (ia, EtatDirect.enCours));
    a.raccroche();
    await attend(() => a.appel == null, 'raccroché');
    a.choisisIdentite(a.identites[1].personne.compte);
    await attend(() => a.moi.nom == 'Travail', 'montrée');
  }, timeout: const Timeout(Duration(minutes: 4)));

  test(
    'relancée sans réseau : contacts, bloqués et identités se lisent, et rien après « Se déconnecter »',
    skip: sauf,
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final tel = [for (var i = 0; i < 3; i++) await TelephoneEssai.allume(srv)];
      for (final t in tel) {
        addTearDown(t.eteins);
      }
      Future<SourceMoteur> ouvre(TelephoneEssai t) =>
          ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont, essais: true);
      var a = await ouvre(tel[0]);
      final b = await ouvre(tel[1]), c = await ouvre(tel[2]);
      addTearDown(b.ferme);
      addTearDown(c.ferme);
      for (final (s, nom) in [(a, 'alice_h'), (b, 'bruno_h'), (c, 'carla_h')]) {
        expect(await s.compteLibre(nom), isTrue);
        await s.creeCompte(nom);
        await s.clefGardee();
        await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom && s.moi.id != 'moi', 'compte $nom');
      }
      await amis(a, b);
      await amis(a, c);
      final ib = b.moi.id, ia = a.moi.id;
      expect(await a.bloque(c.moi.id), isTrue);
      await a.ecris(ib, const Texte('par alice'));
      await attend(() => b.messages(ia).any((m) => m.contenu is Texte), 'chez B');
      a.creeIdentite('Travail');
      await attend(() => a.moi.nom == 'Travail' && a.moi.id != 'moi', 'identité créée');
      await amis(a, b);
      final travail = a.moi;
      await a.ecris(ib, const Texte('de travail'));
      await attend(() => b.messages(travail.id).any((m) => m.contenu is Texte), 'chez B');
      a.choisisIdentite('alice_h');
      await attend(() => a.moi.id == ia, 'première montrée');

      // L'ouverture sans réseau demande la passkey déjà lue une fois.
      await a.prouve();
      await a.ferme();
      await srv.tue();
      srv.coupe();
      a = await ouvre(tel[0]);
      addTearDown(() => a.ferme());
      await attend(() => a.porte == Porte.verrouillee, 'relancée');
      expect([...a.contacts, ...a.bloques], isEmpty, reason: 'rien avant la passkey');
      expect(await a.entre(), Connexion.ouverte);
      await attend(() => a.discussions.isNotEmpty, 'ouverte sans réseau');
      expect([for (final p in a.contacts) (p.id, p.nom)], [(ib, 'bruno_h')]);
      expect([for (final (p, _) in a.bloques) p.nom], ['carla_h']);
      expect([for (final i in a.identites) i.personne.nom], ['alice_h', 'Travail']);
      a.choisisIdentite(travail.compte);
      await attend(() => a.messages(ib).any((m) => m.contenu is Texte), 'fil de la seconde');
      expect(a.contacts.single.id, ib);

      a.deconnecte();
      await attend(() => a.porte == Porte.bienvenue, 'déconnectée');
      expect((a.contacts.length, a.identites.length), (0, 1));
    },
    timeout: const Timeout(Duration(minutes: 4)),
  );
}
