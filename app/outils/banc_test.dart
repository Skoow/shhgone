import 'dart:io';
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import '../test/hote/banc.dart';

/// Ce que coûte une grosse base locale : 200 conversations et de plus en plus de messages, sur le vrai serveur
/// (`make banc-app`).
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final conversations = int.parse(Platform.environment['SHH_CONVERSATIONS'] ?? '200');

  test('grosse base locale', skip: telephoneBinaire == null ? 'make banc-app' : false, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final telA = await TelephoneEssai.allume(srv), telB = await TelephoneEssai.allume(srv);
    addTearDown(telA.eteins);
    addTearDown(telB.eteins);
    Future<SourceMoteur> ouvre(TelephoneEssai t) =>
        SourceMoteur.ouvre(site: srv.site, plateforme: t, bibliotheque: pont, essais: true);
    var a = await ouvre(telA);
    final b = await ouvre(telB);
    addTearDown(b.ferme);
    for (final (s, nom) in [(a, 'alice_z'), (b, 'bruno_z')]) {
      expect(await s.compteLibre(nom), isTrue);
      await s.creeCompte(nom);
      await s.clefGardee();
      await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom, 'compte');
    }
    await amis(a, b);
    final ib = b.moi.id, ia = a.moi.id;
    b.commence(ia);
    await b.ecris(ia, const Texte('premier'));
    await attend(() => a.messages(ib).isNotEmpty, 'premier');
    a.marqueLue(ib);
    final groupes = <String>[];
    for (var rates = 0; groupes.length < conversations - 1 && rates < 5;) {
      if (await a.creeGroupe('Groupe ${groupes.length}', {}) case final g?) {
        groupes.add(g);
      } else {
        rates++;
        await Future<void>.delayed(const Duration(seconds: 1));
      }
    }
    // ignore: avoid_print
    print('BANC : ${groupes.length + 1} conversations');
    await Future<void>.delayed(const Duration(seconds: 2));
    await a.ferme();

    String ms(Stopwatch s) => '${(s.elapsedMicroseconds / 1000).toStringAsFixed(1)} ms';
    int pese(Directory d) => d.listSync().whereType<File>().fold(0, (n, f) => n + f.lengthSync());
    int octets() => pese(telA.dossier);

    /// Sur une copie : effacer un message, puis l'ôter du disque.
    String efface() {
      final d = Directory.systemTemp.createTempSync('shh-banc-');
      for (final f in telA.dossier.listSync().whereType<File>()) {
        f.copySync('${d.path}/${f.uri.pathSegments.last}');
      }
      final avant = {for (final f in d.listSync()) f.path}, g = Gardes.ouvre(d);
      final nom = g.tout.keys.elementAt(g.tout.length ~/ 2);
      g
        ..ecris([(nom, null)])
        ..assure();
      final s = Stopwatch()..start();
      g.compacte();
      final dit = ms(s);
      final ecrits = d.listSync().whereType<File>().where((f) => !avant.contains(f.path));
      final kio = ecrits.fold(0, (n, f) => n + f.lengthSync()) >> 10;
      g.ferme();
      d.deleteSync(recursive: true);
      return 'effacé $dit, $kio Kio recopiés';
    }

    var semes = 0, chezLui = 0;
    for (final total in [0, 1000, 10000, 50000]) {
      // Dans la discussion regardée, le plus qu'elle garde d'un auteur, ou presque ; le reste partout.
      final l = total - semes,
          ici = min(l ~/ 4, 4900 - chezLui),
          ailleurs = groupes.isEmpty ? 0 : (l - ici) ~/ groupes.length;
      if (l > 0) await seme(telA, ib, {ib: ici, for (final g in groupes) g: ailleurs}, semes);
      semes = total;
      chezLui += ici;

      final ligne = ['$total messages', '${octets() >> 10} Kio'];
      final o = Stopwatch()..start();
      a = await ouvre(telA);
      ligne.add('porte ${ms(o)}');
      await a.entre();
      await attend(() => a.porte == Porte.ouverte && a.discussions.length > groupes.length, 'rouverte');
      ligne.add('ouverte ${ms(o)}');
      await attend(() => a.messages(ib).isNotEmpty, 'fil');
      ligne.add('discussion ${ms(o)}');
      await Future<void>.delayed(const Duration(seconds: 6));

      final recus = <int>[], envois = <int>[];
      final avant = octets();
      const tours = 10;
      for (var i = 0; i < tours; i++) {
        bool la(String t) => a.messages(ib).any((m) => m.contenu is Texte && (m.contenu as Texte).texte == t);
        final r = Stopwatch()..start();
        await b.ecris(ia, Texte('reçu $total $i'));
        await _jusque(() => la('reçu $total $i'));
        recus.add(r.elapsedMicroseconds);
        final e = Stopwatch()..start();
        await a.ecris(ib, Texte('envoyé $total $i'));
        await _jusque(() => la('envoyé $total $i'));
        a.marqueLue(ib);
        envois.add(e.elapsedMicroseconds);
        await Future<void>.delayed(const Duration(seconds: 2));
      }
      int median(List<int> l) => (l..sort())[l.length ~/ 2];
      ligne
        ..add('reçu ${median(recus) / 1000} ms')
        ..add('envoyé ${median(envois) / 1000} ms')
        ..add('${(octets() - avant) ~/ (tours * 2) >> 10} Kio écrits par message')
        ..add('mémoire ${ProcessInfo.currentRss >> 20} Mio');
      await a.ferme();
      // ignore: avoid_print
      print('BANC : ${[...ligne, efface()].join(' ; ')}');
    }
  }, timeout: const Timeout(Duration(minutes: 20)));
}

Future<void> _jusque(bool Function() f) async {
  final fin = DateTime.now().add(const Duration(seconds: 60));
  while (!f()) {
    if (DateTime.now().isAfter(fin)) fail('attente vaine');
    await Future<void>.delayed(const Duration(milliseconds: 1));
  }
}
