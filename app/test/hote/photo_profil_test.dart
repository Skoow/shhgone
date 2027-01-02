import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';

import 'banc.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test(
    'photo de profil : posée, vue par un contact, retirée',
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 2)),
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final tels = [for (var i = 0; i < 2; i++) await TelephoneEssai.allume(srv)];
      for (final t in tels) {
        addTearDown(t.eteins);
      }
      var [a, b] = [for (final t in tels) await ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont)];
      addTearDown(() => [a, b].map((s) => s.ferme()).wait);
      for (final (s, nom) in [(a, 'alice_p'), (b, 'bruno_p')]) {
        expect(await s.compteLibre(nom), isTrue);
        await s.creeCompte(nom);
        await s.clefGardee();
      }
      await amis(a, b);
      final ia = a.moi.id;
      final photo = jpeg([1, 2, 3, 4, 5]), petite = File('test/hote/vignette.webp').readAsBytesSync();
      Future<void> pose(List<int> p, List<int> v) =>
          a.auMoteur('photo_profil', {'taille': p.length}, Uint8List.fromList([...p, ...v]));

      Uint8List? chezB;
      bool vue(SourceMoteur s) {
        s
            .auMoteur('photo_de', {'ik': ia})
            .then((r) => chezB = r['octets'] as Uint8List?, onError: (_) => chezB = null)
            .ignore();
        return chezB != null;
      }

      // Un lieu ou un appareil dans l'une ou l'autre, une photo trop lourde : rien n'est posé.
      final situee = photoSituee.readAsBytesSync();
      await expectLater(pose(situee, petite), refus('traces'));
      await expectLater(pose(photo, situee), refus('traces'));
      await expectLater(pose(jpeg(List.filled(70000, 1)), petite), refus('plein'));
      await expectLater(a.auMoteur('photo_profil', {'taille': photo.length + 1}, photo), refus('interne'));
      await expectLater(a.auMoteur('photo_de'), refus('absent'));

      await pose(photo, petite);
      expect((await a.auMoteur('photo_de'))['octets'], photo);
      await attend(() => vue(b), 'photo chez son contact');
      expect(chezB, petite);

      await b.ferme();
      b = await ouvreEssai(site: srv.site, plateforme: tels[1], bibliotheque: pont);
      chezB = null;
      await b.entre();
      await attend(() => vue(b), 'photo relue');
      expect(chezB, petite);

      await a.auMoteur('photo_profil');
      await expectLater(a.auMoteur('photo_de'), refus('absent'));
      await attend(() => !vue(b), 'photo retirée chez son contact');
    },
  );
}
