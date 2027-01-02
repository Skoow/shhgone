import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';
import 'package:shhgone/modele/source.dart';

import 'banc.dart';
import 'media_essai.dart';

void main() {
  final lien = TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  testWidgets(
    'deux téléphones s\'appellent, sur le vrai serveur',
    skip: pont == null,
    timeout: const Timeout(Duration(minutes: 4)),
    (w) async {
      await w.runAsync(() async {
        final srv = await Serveur.lance();
        addTearDown(srv.ferme);
        final tels = [for (var i = 0; i < 3; i++) await TelephoneEssai.allume(srv)];
        final medias = [for (var i = 0; i < 3; i++) MediaEssai('203.0.113.${i + 1}')];
        for (final t in tels) {
          addTearDown(t.eteins);
        }
        Future<SourceMoteur> ouvre(int i) =>
            ouvreEssai(site: srv.site, plateforme: tels[i], bibliotheque: pont, appels: medias[i], essais: true);
        final l = [for (var i = 0; i < 3; i++) await ouvre(i)];
        for (final (i, s) in l.indexed) {
          addTearDown(() => l[i] == s ? s.ferme() : null);
          final nom = const ['alice_a', 'bruno_a', 'chloe_a'][i];
          expect(await s.compteLibre(nom), isTrue);
          await s.creeCompte(nom);
          await s.clefGardee();
        }
        var a = l[0];
        final b = l[1], c = l[2], ma = medias[0], mb = medias[1];
        await amis(a, b);
        await amis(a, c);
        final ia = a.moi.id, ib = b.moi.id, ic = c.moi.id;
        EtatDirect? etat(SourceMoteur s) => s.appel?.etat;
        // Un contact neuf ne sonne qu'une fois la conversation en ligne des deux côtés.
        Future<void> appelle(SourceMoteur de, String qui, SourceMoteur vers, {bool video = false}) async {
          while (etat(vers) != EtatDirect.entrant) {
            if (de.appel == null) de.appelle(qui, video: video);
            await Future<void>.delayed(const Duration(milliseconds: 300));
            if (etat(de) == EtatDirect.sansReponse) de.raccroche();
          }
        }

        expect(a.branchees, contains(Fonction.appels));
        // Ce qui n'est pas un contact n'est pas appelé.
        a.appelle(b64('inconnu'));
        await Future<void>.delayed(const Duration(milliseconds: 300));
        expect(a.appel, isNull);

        // Appeler, recevoir, accepter.
        await appelle(a, ib, b);
        expect((a.appel!.avec, a.appel!.etat), (ib, EtatDirect.sonne));
        expect((b.appel!.avec, b.appel!.gens.single.id, b.appel!.video), (ia, ia, false));
        expect((ma.son, mb.son), ('retour', 'sonnerie'));
        expect(mb.micro, isFalse, reason: 'aucun micro avant la réponse');
        b.decroche();
        await attend(() => a.appel?.etat == EtatDirect.enCours && b.appel?.etat == EtatDirect.enCours, 'décroché');
        await attend(() => ma.saCle != null && mb.saCle != null, 'clés');
        expect([ma.saCle, mb.saCle], [mb.maCle, ma.maCle]);
        expect((ma.son, mb.son, ma.micro, mb.micro), (null, null, true, true));
        expect(a.appel!.debut, isNotNull);

        // Relais seulement ; aucune adresse de l'autre, nulle part.
        expect(ma.ordres('paire').single['direct'], isFalse);
        expect(ma.ordres('paire').single['urls'], ['turn:127.0.0.1:9?transport=udp']);
        await attend(() => ma.candidats.isNotEmpty && mb.candidats.isNotEmpty, 'candidats');
        expect('${mb.distantes}${mb.candidats}', isNot(contains(ma.adresse)));
        expect('${ma.distantes}${ma.candidats}', isNot(contains(mb.adresse)));
        expect(mb.candidats.single, contains('typ relay raddr 0.0.0.0 rport 0'));
        for (final x in [ma.maCle!, mb.maCle!]) {
          expect(
            contient(srv.passe, utf8.encode([for (final o in x) o.toRadixString(16).padLeft(2, '0')].join())),
            isFalse,
          );
        }

        // Micro, haut-parleur, bail.
        a.coupeMicro(true);
        await attend(() => a.appel!.coupe, 'micro coupé');
        a.coupeMicro(false);
        await attend(() => !a.appel!.coupe, 'micro rouvert');
        a.hautParleur(true);
        expect((ma.fort, a.appel!.hautParleur), (true, true));
        final bail = ma.bail!;
        await attend(() => ma.bail! > bail, 'bail redonné');

        // Enregistrer : rien avant l'accord ; un refus efface, et vaut pour tout l'appel.
        a.enregistreAppel(true);
        await attend(() => b.appel!.enregistre == Enregistre.demande, 'demandé');
        expect((a.appel!.enregistre, ma.ordres('copier').length), (Enregistre.attend, 0));
        b.accepteEnregistrement();
        await attend(() => a.appel!.enregistre == Enregistre.parMoi, 'accepté');
        expect((b.appel!.enregistre, b.appel!.qui), (Enregistre.parAutre, ia));
        b.refuseEnregistrement();
        await attend(() => a.appel!.enregistre == Enregistre.refuse, 'refusé ensuite');
        expect((a.appel!.qui, b.appel!.qui), (ib, ib));
        expect(ma.ordres('copier').map((x) => x['faire']), ['commencer', 'jeter']);
        expect(mb.ordres('copier'), isEmpty);

        // Occupé : Chloé lit la fin, Alice a un appel manqué.
        c.appelle(ia);
        await attend(() => etat(c) == EtatDirect.sansReponse, 'occupé');
        c.raccroche();
        expect(c.appel, isNull);
        await attend(() => a.appels.any((x) => x.avec == ic && x.sens == SensAppel.manque && x.neuf), 'manqué');

        // Raccrocher ferme tout des deux côtés.
        await Future<void>.delayed(const Duration(seconds: 1));
        a.raccroche();
        await attend(() => a.appel == null && b.appel == null, 'raccroché');
        await attend(() => !ma.micro && !mb.micro && ma.bail == null && mb.bail == null, 'micros lâchés');
        expect((a.appels.first.avec, a.appels.first.sens), (ib, SensAppel.sortant));
        expect((b.appels.single.avec, b.appels.single.sens, b.appels.single.neuf), (ia, SensAppel.entrant, false));
        for (final s in [a, b]) {
          expect(s.appels.first.duree, greaterThan(const Duration(seconds: 1)));
        }

        // Refuser.
        await appelle(a, ib, b, video: true);
        expect((a.appel!.video, b.appel!.video, mb.camera), (true, true, false));
        b.raccroche();
        await attend(() => etat(a) == EtatDirect.sansReponse && b.appel == null, 'refusé');
        a.raccroche();
        expect((b.appels.first.sens, b.appels.first.duree, b.appels.length), (SensAppel.entrant, Duration.zero, 2));

        // Annulé avant la réponse : manqué.
        await appelle(a, ib, b);
        a.raccroche();
        await attend(() => b.appel == null && b.appels.first.sens == SensAppel.manque, 'annulé');
        expect((a.appel, b.appels.first.neuf), (null, true));
        b.appelsVus();
        expect(b.appels.any((x) => x.neuf), isFalse);

        // Micro refusé : l'appel ne part pas.
        ma.permis = false;
        a.appelle(ib);
        await attend(() => ma.ordres('ouvrir_micro').length == 4, 'micro demandé');
        await attend(() => a.appel == null, 'rien sans micro');
        ma.permis = true;

        // L'historique survit à une relance, et s'efface d'ici seulement.
        final avant = a.appels.map((x) => x.id).toList(), chezB = b.appels.length;
        a.effaceAppels({avant.first});
        expect(a.appels.map((x) => x.id), avant.skip(1));
        await a.ferme();
        l[0] = a = await ouvre(0);
        await a.entre();
        await attend(() => a.porte == Porte.ouverte && a.appels.isNotEmpty, 'rouvert');
        expect(a.appels.map((x) => x.id), avant.skip(1));
        expect(b.appels.length, chezB);

        // Bloqué : plus d'appel, et son historique part.
        expect(await b.bloque(ia), isTrue);
        await attend(() => b.appels.isEmpty, 'historique du bloqué');
        a.appelle(ib);
        await Future<void>.delayed(const Duration(seconds: 2));
        expect(b.appel, isNull);
      });
    },
  );

  test(
    'contact caché : rien ici, et l’appelant le croit éteint',
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 5)),
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final tels = [for (var i = 0; i < 2; i++) await TelephoneEssai.allume(srv)];
      for (final t in tels) {
        addTearDown(t.eteins);
      }
      final ma = MediaEssai('203.0.113.1'), mb = MediaEssai('203.0.113.2');
      Future<SourceMoteur> ouvre(int i) =>
          ouvreEssai(site: srv.site, plateforme: tels[i], bibliotheque: pont, appels: [ma, mb][i], essais: true);
      final a = await ouvre(0);
      var b = await ouvre(1);
      addTearDown(a.ferme);
      for (final (s, nom) in [(a, 'alice_k'), (b, 'bruno_k')]) {
        expect(await s.compteLibre(nom), isTrue);
        await s.creeCompte(nom);
        await s.clefGardee();
      }
      await amis(a, b);
      final ia = a.moi.id, ib = b.moi.id;
      while (b.appel == null) {
        if (a.appel == null) a.appelle(ib);
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
      a.raccroche();
      await attend(() => b.appel == null && b.appels.length == 1, 'manqué, encore visible');
      expect(await b.poseCodeSecret('4817'), isTrue);
      b.cacheDiscussion(ia, true);
      await attend(() => b.cachee(ia), 'caché');
      expect(b.appels, isEmpty);

      /// Ce qu'Alice voit et entend, et au bout de combien de secondes.
      Future<(List<Object?>, int)> appelle() async {
        final vus = <Object?>[], debut = DateTime.now();
        ma.faits.clear();
        a.appelle(ib);
        await attend(() => a.appel != null, 'appelé');
        while (a.appel?.etat != EtatDirect.sansReponse) {
          expect(b.appel, isNull);
          if (vus.lastOrNull != a.appel?.etat) vus.add(a.appel?.etat);
          await Future<void>.delayed(const Duration(milliseconds: 100));
        }
        final t = DateTime.now().difference(debut).inSeconds;
        a.raccroche();
        return (
          [...vus, ...ma.faits.map((x) => (x['quoi'], x['son'])).where((x) => x.$1 == 'son' || x.$1 == 'lacher')],
          t,
        );
      }

      final son = mb.ordres('son').length;
      final (cache, t) = await appelle();
      expect(cache, contains(('lacher', null)));
      expect(cache, contains(('son', 'indisponible')));
      expect(mb.ordres('son').length, son);
      expect(b.appels, isEmpty);
      await b.montreCachees('4817');
      await attend(() => b.appels.length == 2, 'manqué, une fois le code tapé');
      expect(b.appels.map((x) => (x.avec, x.sens, x.neuf)), List.filled(2, (ia, SensAppel.manque, true)));

      // Code tapé pendant la sonnerie : elle se montre, et l'appel se fait.
      b.recache();
      await attend(() => b.appels.isEmpty, 'recaché');
      a.appelle(ib);
      await Future<void>.delayed(const Duration(seconds: 4));
      expect((a.appel?.etat, b.appel), (EtatDirect.sonne, null));
      await b.montreCachees('4817');
      await attend(() => b.appel?.etat == EtatDirect.entrant && mb.son == 'sonnerie', 'sonne');
      b.decroche();
      await attend(() => a.appel?.etat == EtatDirect.enCours, 'décroché');
      a.raccroche();
      await attend(() => a.appel == null && b.appel == null, 'raccroché');

      // Relancée, elle se tait encore ; fermée, Alice ne voit pas de différence.
      await b.ferme();
      b = await ouvre(1);
      await b.entre();
      await attend(() => b.porte == Porte.ouverte && b.codeSecret == 4, 'relancée');
      await Future<void>.delayed(const Duration(seconds: 3));
      expect((await appelle()).$1, cache);
      await b.ferme();
      final (eteint, t2) = await appelle();
      expect(eteint, cache);
      expect((t - t2).abs(), lessThanOrEqualTo(1));
    },
  );

  test("l'app ne se ferme pas à clé pendant un appel", skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final tels = [for (var i = 0; i < 2; i++) await TelephoneEssai.allume(srv)];
    final l = <SourceMoteur>[];
    for (final (i, t) in tels.indexed) {
      addTearDown(t.eteins);
      final s = await ouvreEssai(
        site: srv.site,
        plateforme: t,
        bibliotheque: pont,
        appels: MediaEssai('203.0.113.$i'),
        essais: true,
      );
      addTearDown(s.ferme);
      expect(await s.compteLibre('verrou_$i'), isTrue);
      await s.creeCompte('verrou_$i');
      await s.clefGardee();
      l.add(s);
    }
    final [a, b] = l;
    await amis(a, b);
    void part(AppLifecycleState x) => lien.handleAppLifecycleStateChanged(x);
    Future<void> sors() async {
      for (final x in const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]) {
        part(x);
      }
      await Future<void>.delayed(const Duration(milliseconds: 300));
      for (final x in const [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        part(x);
      }
      await attend(() => !a.voilee && !b.voilee, 'revenues');
    }

    a.regle(a.reglages.avec(choix: {...a.reglages.choix, Choix.delai: 0}));
    await attend(() => a.reglages.rang(Choix.delai) == 0, 'verrou immédiat');
    while (b.appel == null) {
      if (a.appel == null) a.appelle(b.moi.id);
      await Future<void>.delayed(const Duration(milliseconds: 300));
    }
    b.decroche();
    await attend(() => a.appel?.etat == EtatDirect.enCours, 'décroché');
    await sors();
    expect((a.porte, a.appel?.etat), (Porte.ouverte, EtatDirect.enCours));
    a.raccroche();
    await attend(() => a.appel == null, 'raccroché');
    await sors();
    expect(a.porte, Porte.verrouillee);
  });
}

String b64(String s) => base64Url.encode(List.filled(32, s.length)).replaceAll('=', '');
