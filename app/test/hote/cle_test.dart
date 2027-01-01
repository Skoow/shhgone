import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test('clé renouvelée, réponse perdue : la clé que le serveur a prise se montre toujours', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    Future<SourceMoteur> ouvre() async {
      final tel = await TelephoneEssai.allume(srv);
      addTearDown(tel.eteins);
      final s = await SourceMoteur.ouvre(site: srv.site, plateforme: tel, bibliotheque: pont);
      addTearDown(s.ferme);
      return s;
    }

    final a = await ouvre();
    expect(await a.compteLibre('alice_x'), isTrue);
    final ancienne = (await a.creeCompte('alice_x'))!;
    await a.clefGardee();
    await attend(() => a.porte == Porte.ouverte, 'compte ouvert');

    // Un seul essai perdu : la même requête repart, et la réponse vient.
    expect(await a.prouve(), isTrue);
    srv.avale = ('recovery/renew', 1);
    final une = await a.changeClef();
    expect(srv.avale!.$2, 0);
    expect(une?.confirmee, isTrue);

    // Le serveur ne répond plus jamais.
    srv.avale = ('recovery/renew', 1000);
    final deux = await a.changeClef();
    expect(deux?.confirmee, isFalse);
    expect(deux!.cle, isNot(une!.cle));
    srv.avale = null;

    final b = await ouvre();
    for (final (cle, r) in [(ancienne, Connexion.refusee), (une.cle, Connexion.refusee), (deux.cle, Connexion.code)]) {
      expect(await b.entreAvecClef(cle), r);
    }
  }, timeout: const Timeout(Duration(minutes: 2)));
}
