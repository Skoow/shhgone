import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test(
    'discussion cachée : le code la montre ; après cinq faux, même le bon ne fait rien, app relancée',
    skip: sauf,
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final tels = [await TelephoneEssai.allume(srv), await TelephoneEssai.allume(srv)];
      for (final t in tels) {
        addTearDown(t.eteins);
      }
      Future<SourceMoteur> ouvre(int i) => SourceMoteur.ouvre(site: srv.site, plateforme: tels[i], bibliotheque: pont);
      var a = await ouvre(0);
      final b = await ouvre(1);
      addTearDown(b.ferme);
      for (final (s, nom) in [(a, 'alice_c'), (b, 'bruno_c')]) {
        expect(await s.compteLibre(nom), isTrue);
        await s.creeCompte(nom);
        await s.clefGardee();
        await attend(() => s.porte == Porte.ouverte, nom);
      }
      await amis(a, b);
      final ia = a.moi.id, ib = b.moi.id;
      await b.ecris(ia, const Texte('surprise'));
      await attend(() => a.discussions.any((d) => d.id == ib && d.nonLus == 1), 'reçu');

      // Sans code, rien ne se cache : il n'y aurait plus moyen de la revoir.
      a.cacheDiscussion(ib, true);
      await Future<void>.delayed(const Duration(milliseconds: 300));
      expect((a.codeSecret, a.cachee(ib)), (0, false));
      for (final faux in ['123', '12345', '1234567', 'bateau']) {
        expect(await a.poseCodeSecret(faux), isFalse, reason: faux);
      }
      expect(await a.poseCodeSecret('4817'), isTrue);
      a.cacheDiscussion(ib, true);
      await attend(() => a.cachee(ib), 'cachée');
      bool vue() => a.cachees.map((d) => d.id).contains(ib);
      expect([a.discussions, vue()], [isEmpty, false]);

      Future<void> relance() async {
        await a.ferme();
        a = await ouvre(0);
        if (a.porte != Porte.ouverte) await a.entre();
        await attend(() => a.porte == Porte.ouverte && a.codeSecret == 4, 'relancée');
        // Le serveur a redonné l'heure.
        await Future<void>.delayed(const Duration(seconds: 2));
      }

      await a.montreCachees('4818');
      expect(vue(), isFalse);
      await a.montreCachees('4817');
      expect(vue(), isTrue);
      a.recache();
      await attend(() => !vue(), 'recachée');
      await relance();
      expect([a.discussions, vue()], [isEmpty, false]);
      await a.montreCachees('4817');
      expect(vue(), isTrue);

      await relance();
      for (var i = 0; i < 5; i++) {
        if (i == 3) await relance();
        await a.montreCachees('000$i');
      }
      await a.montreCachees('4817');
      expect(vue(), isFalse, reason: 'en pause');
      await relance();
      await a.montreCachees('4817');
      expect(vue(), isFalse, reason: 'la pause survit à l’app');
      // Une recherche ordinaire, elle, répond toujours pareil.
      expect(await a.poseCodeSecret('481736'), isTrue);
      await attend(() => a.codeSecret == 6, 'six cases');
      await a.ferme();
    },
    timeout: const Timeout(Duration(minutes: 2)),
  );
}
