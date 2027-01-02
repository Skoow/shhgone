import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test('compte banni : le motif, ici et ailleurs', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    Future<SourceMoteur> ouvre() async {
      final tel = await TelephoneEssai.allume(srv);
      addTearDown(tel.eteins);
      final s = await ouvreEssai(site: srv.site, plateforme: tel, bibliotheque: pont);
      addTearDown(s.ferme);
      return s;
    }

    final a = await ouvre(), b = await ouvre();
    expect(await a.compteLibre('alice_z'), isTrue);
    final cle = (await a.creeCompte('alice_z'))!;
    await a.clefGardee();
    await attend(() => a.porte == Porte.ouverte, 'compte ouvert');
    expect(await a.prouve(), isTrue);
    expect(a.banni, isNull);
    await srv.bannit('alice_z');

    void verifie(SourceMoteur s) {
      final x = s.banni!;
      expect((x.motif, s.sansCompte), ('Harcèlement', false));
      expect(x.fin!.difference(DateTime.now()).inDays, inInclusiveRange(5, 7));
    }

    expect(await b.entreAvecClef(cle), Connexion.refusee);
    verifie(b);
    expect(b.compteFini, isFalse, reason: 'rien de ce compte ici');
    expect(b.porte, Porte.bienvenue);

    // Ce que ce téléphone garde s'ouvre encore.
    await attend(() => a.porte == Porte.verrouillee, 'session fermée');
    expect(await a.entre(), Connexion.ouverte);
    verifie(a);
    expect(a.compteFini, isTrue);

    // Un autre compte l'oublie.
    expect(await b.compteLibre('bruno_z'), isTrue);
    await b.creeCompte('bruno_z');
    await b.clefGardee();
    await attend(() => b.porte == Porte.ouverte, 'autre compte');
    expect(b.banni, isNull);
  }, timeout: const Timeout(Duration(minutes: 3)));
}
