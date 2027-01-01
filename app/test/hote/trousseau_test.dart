import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/plateforme.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import '../outils.dart';
import 'banc.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test('trousseau pas encore ouvert : on attend ; clés perdues : on propose de se reconnecter', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final tel = await TelephoneEssai.allume(srv);
    addTearDown(tel.eteins);
    Future<SourceMoteur> ouvre() => SourceMoteur.ouvre(site: srv.site, plateforme: tel, bibliotheque: pont);

    var a = await ouvre();
    expect(a.clesPerdues, isFalse);
    expect(await a.compteLibre('alice_x'), isTrue);
    await a.creeCompte('alice_x');
    await a.clefGardee();
    await attend(() => a.porte == Porte.ouverte && a.moi.compte == 'alice_x', 'compte ouvert');
    await a.ferme();

    tel.panne = PlatformException(code: 'refus');
    var prete = false;
    final attente = ouvre()..then((_) => prete = true);
    await Future<void>.delayed(const Duration(seconds: 3));
    expect(prete, isFalse, reason: 'rien ne se dit perdu tant que le téléphone peut encore répondre');
    tel.panne = null;
    a = await attente;
    expect((a.porte, a.clesPerdues), (Porte.verrouillee, false));
    await a.ferme();

    for (final perd in [() => tel.panne = const Perdue(), tel.trousseau.clear]) {
      perd();
      a = await ouvre();
      expect((a.porte, a.clesPerdues), (Porte.bienvenue, true));
      tel.panne = null;
      expect(await a.entre(), Connexion.ouverte);
      await attend(() => a.porte == Porte.ouverte && a.moi.compte == 'alice_x', 'reconnecté');
      expect(a.clesPerdues, isFalse);
      await a.ferme();
    }

    // Une vraie altération se dit, à chaque ouverture, et rien ne part du disque avant que la personne se reconnecte.
    final tranche = tel.dossier
        .listSync(recursive: true)
        .whereType<File>()
        .firstWhere((f) => f.path.contains('gardes-'));
    final abimee = tranche.readAsBytesSync()..[20] ^= 1;
    tranche.writeAsBytesSync(abimee);
    for (var i = 0; i < 2; i++) {
      a = await ouvre();
      expect((a.porte, a.clesPerdues), (Porte.bienvenue, true));
      await a.ferme();
      expect(tranche.readAsBytesSync(), abimee);
    }
    a = await ouvre();
    expect(await a.entre(), Connexion.ouverte);
    await attend(() => a.porte == Porte.ouverte && a.moi.compte == 'alice_x', 'reconnecté');
    await a.ferme();
    a = await ouvre();
    expect(a.clesPerdues, isFalse);
    await a.ferme();
  }, timeout: const Timeout(Duration(minutes: 2)));

  testWidgets("des messages perdus se disent, avec de quoi se reconnecter", (t) async {
    final s = await ouvre(t);
    s
      ..clesPerdues = true
      ..deconnecte();
    await pose(t);
    expect(find.textContaining('Les messages de ce téléphone ne se lisent plus'), findsOne);
    expect(find.text('Clé de récupération').hitTestable(), findsOne);
  });
}
