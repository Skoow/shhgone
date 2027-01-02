import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

/// Supprimer son compte efface aussi ses messages chez ses contacts (D42-236), même réseau ou app coupés en route.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test('les messages partent de chez les contacts', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final tels = [for (var i = 0; i < 5; i++) await TelephoneEssai.allume(srv)];
    for (final t in tels) {
      addTearDown(t.eteins);
    }
    Future<SourceMoteur> ouvre(TelephoneEssai t) => ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont);
    Future<void> cree(SourceMoteur s, String nom) async {
      expect(await s.compteLibre(nom), isTrue);
      await s.creeCompte(nom);
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom, 'compte $nom');
    }

    final l = [for (final t in tels) await ouvre(t)];
    final b = l[0];
    addTearDown(b.ferme);
    for (final (i, nom) in ['bruno_s', 'alice_s', 'chloe_s', 'denis_s', 'emma_s'].indexed) {
      await cree(l[i], nom);
      if (i > 0) await amis(l[i], b);
    }
    final ib = b.moi.id, ids = [for (final s in l) s.moi.id];
    Set<String> lus(SourceMoteur s, String ik) => {
      for (final m in s.messages(ik))
        if (m.contenu case Texte(:final texte)) texte,
    };
    for (var i = 1; i < 5; i++) {
      await l[i].ecris(ib, const Texte('de lui'));
      await attend(() => lus(b, ids[i]).contains('de lui'), 'chez B, $i');
      await b.ecris(ids[i], const Texte('de B'));
      await attend(() => lus(l[i], ib).length == 2, 'chez $i');
    }
    Future<void> effaces(int i) =>
        attend(() => lus(b, ids[i]).length == 1 && lus(b, ids[i]).single == 'de B', 'effacé chez B, $i');
    Set<String> restes(int i) {
      final g = Gardes.ouvre(tels[i].dossier), l = {for (final nom in g.tout.keys) Gardes.etiquette(nom)};
      g.ferme();
      return l;
    }

    // Tout va bien ; un contact bloqué n'empêche rien.
    b.bloque(ids[4]);
    await attend(() => b.contacts.length == 3, 'bloqué');
    for (final i in [1, 4]) {
      await l[i].prouve();
      expect(await l[i].supprimeCompte(), isTrue);
      expect(l[i].porte, Porte.bienvenue);
      await attend(() => tels[i].trousseau.isEmpty, 'parti, $i');
      await l[i].ferme();
      expect(restes(i), isEmpty);
    }
    await effaces(1);

    // La réponse du serveur se perd : la demande se garde. L'app est tuée : il le redit, tout recommence.
    await l[2].prouve();
    srv.avale = ('account/delete', 1);
    expect(await l[2].supprimeCompte(), isTrue);
    expect(l[2].porte, Porte.ouverte);
    await l[2].ferme();
    srv.avale = null;
    l[2] = await ouvre(tels[2]);
    await effaces(2);
    await attend(() => l[2].porte == Porte.bienvenue && tels[2].trousseau.isEmpty, 'parti, 2');
    await l[2].ferme();

    // Aucune boîte ne répond, l'app est tuée : les derniers messages partent plus tard, sans gêner un autre compte.
    await l[3].prouve();
    srv.avale = ('passes', 1 << 30);
    expect(await l[3].supprimeCompte(), isTrue);
    expect(lus(b, ids[3]), {'de lui', 'de B'});
    await l[3].ferme();
    l[3] = await ouvre(tels[3]);
    expect((l[3].porte, l[3].connu), (Porte.bienvenue, null));
    srv.avale = null;
    await cree(l[3], 'fanny_s');
    await effaces(3);
    await attend(() => tels[3].trousseau.length == 2, 'nouveau compte gardé');
    await l[3].ferme();
    l[3] = await ouvre(tels[3]);
    await attend(() => l[3].connu?.compte == 'fanny_s', 'retrouvé');
    await l[3].ferme();
  }, timeout: const Timeout(Duration(minutes: 4)));
}
