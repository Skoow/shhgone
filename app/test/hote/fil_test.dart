import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

/// Une longue discussion arrive par pages : la dernière, puis celles d'avant en remontant.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test('une longue discussion se lit par pages', skip: sauf, () async {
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
    for (final (s, nom) in [(a, 'alice_f'), (b, 'bruno_f')]) {
      expect(await s.compteLibre(nom), isTrue);
      await s.creeCompte(nom);
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom, 'compte');
    }
    await amis(a, b);
    final ia = a.moi.id, ib = b.moi.id;
    List<String> lus() => [for (final m in a.messages(ib)) m.id];
    b.commence(ia);
    await b.ecris(ia, const Texte('premier'));
    await attend(() => lus().isNotEmpty, 'reçu');
    a.marqueLue(ib);
    await attend(() => a.discussions.single.nonLus == 0, 'lu');
    await a.ferme();
    await seme(telA, ib, {ib: 450}, 0);

    a = await ouvre(telA);
    await a.entre();
    await attend(() => lus().isNotEmpty, 'fil');
    final premiers = lus();
    expect(premiers, hasLength(200));
    await b.ecris(ia, const Texte('dernier'));
    await attend(() => lus().length > 200, 'un de plus');
    expect(lus().take(200), premiers);
    for (final combien in [401, 452]) {
      final avant = lus();
      expect(await a.remonte(ib), isTrue);
      await attend(() => lus().length > avant.length, 'les plus anciens');
      expect(lus(), hasLength(combien));
      expect(lus().sublist(combien - avant.length), avant, reason: 'rien ne se perd ni ne change de place');
    }
    expect(lus().toSet(), hasLength(452));
    expect(await a.remonte(ib), isFalse, reason: 'plus rien avant');
    await a.ferme();
  });
}
