import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

/// Bloquer vaut tout de suite, même app ouverte sans réseau ; le serveur ferme la boîte à son retour.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test('bloquer sans réseau', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final telA = await TelephoneEssai.allume(srv), telB = await TelephoneEssai.allume(srv);
    addTearDown(telA.eteins);
    addTearDown(telB.eteins);
    Future<SourceMoteur> ouvre(TelephoneEssai t) =>
        SourceMoteur.ouvre(site: srv.site, plateforme: t, bibliotheque: pont);
    var a = await ouvre(telA);
    final b = await ouvre(telB);
    addTearDown(b.ferme);
    for (final (s, nom) in [(a, 'alice_b'), (b, 'bruno_b')]) {
      expect(await s.compteLibre(nom), isTrue);
      await s.creeCompte(nom);
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom, 'compte $nom');
    }
    await amis(a, b);
    final ia = a.moi.id, ib = b.moi.id;
    int lus(SourceMoteur s, String ik) => s.messages(ik).where((m) => m.contenu is Texte).length;
    await b.ecris(ia, const Texte('un'));
    await attend(() => lus(a, ib) == 1, 'chez A');

    Future<void> rouvre() async {
      a = await ouvre(telA);
      await attend(() => a.porte == Porte.verrouillee, 'relancée');
      expect(await a.entre(), Connexion.ouverte);
    }

    // L'ouverture sans réseau demande la passkey déjà lue une fois.
    await a.prouve();
    await a.ferme();
    await srv.tue();
    srv.coupe();
    await rouvre();
    await attend(() => a.discussions.any((d) => d.id == ib), 'ouverte sans réseau');
    expect(await a.bloque(ib), isTrue);
    for (final relance in [false, true]) {
      if (relance) {
        await a.ferme();
        await rouvre();
      }
      await attend(() => a.bloques.length == 1, 'bloqué');
      expect([a.contacts, a.discussions.where((d) => d.id == ib)], everyElement(isEmpty));
      expect(a.bloques.single.$1.nom, 'bruno_b');
    }

    await b.ecris(ia, const Texte('deux'));
    await srv.relance();
    await attend(() => b.messages(ia).isEmpty, 'boîte fermée, chez B aussi');
    expect([a.contacts, a.discussions.where((d) => d.id == ib)], everyElement(isEmpty));
    expect(a.bloques.single.$1.id, ib);
    await a.ferme();
  }, timeout: const Timeout(Duration(minutes: 4)));
}
