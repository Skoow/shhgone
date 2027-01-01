import 'dart:convert';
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
  final semer = Platform.environment['SHH_SEMER'];
  final conversations = int.parse(Platform.environment['SHH_CONVERSATIONS'] ?? '200');

  test('grosse base locale', skip: semer == null ? 'make banc-app' : false, () async {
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

    final fichier = File('${telA.dossier.path}/gardes');
    var semes = 0, chezLui = 0;
    String ms(Stopwatch s) => '${(s.elapsedMicroseconds / 1000).toStringAsFixed(1)} ms';
    for (final total in [0, 1000, 10000, 50000]) {
      // Dans la discussion regardée, le plus qu'elle garde d'un auteur, ou presque ; le reste partout.
      final l = total - semes,
          ici = min(l ~/ 4, 4900 - chezLui),
          ailleurs = groupes.isEmpty ? 0 : (l - ici) ~/ groupes.length;
      if (l > 0) await _seme(semer!, telA, ib, {ib: ici, for (final g in groupes) g: ailleurs}, semes);
      semes = total;
      chezLui += ici;

      final ligne = ['$total messages', '${fichier.lengthSync() >> 10} Kio'];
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
      final avant = fichier.lengthSync();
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
        ..add('${(fichier.lengthSync() - avant) ~/ (tours * 2) >> 10} Kio écrits par message')
        ..add('mémoire ${ProcessInfo.currentRss >> 20} Mio');
      // ignore: avoid_print
      print('BANC : ${ligne.join(' ; ')}');
      await a.ferme();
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

Future<void> _seme(String semer, TelephoneEssai t, String ami, Map<String, int> fils, int deja) async {
  final g = Gardes.ouvre(t.dossier);
  String b64(List<int> o) => base64Url.encode(o).replaceAll('=', '');
  final p = await Process.start(semer, []);
  final q = {
    'cle': b64(t.trousseau['contenu']!),
    'ami': ami,
    'deja': deja,
    'fils': [
      for (final MapEntry(:key, :value) in fils.entries) [key, value],
    ],
  };
  p.stdin
    ..writeln(jsonEncode(q))
    ..writeAll([for (final MapEntry(:key, :value) in g.tout.entries) '$key ${b64(value)}'], '\n');
  p.stdin.close().ignore();
  p.stderr.transform(utf8.decoder).listen(stderr.write);
  final l = await p.stdout.transform(utf8.decoder).transform(const LineSplitter()).toList();
  if (await p.exitCode != 0) fail('semer');
  g.ecris([
    for (final x in l)
      if (x.split(' ') case [final nom, final o]) (nom, base64Url.decode(base64Url.normalize(o))),
  ]);
  if (!g.assure()) fail('disque');
  g.ferme();
}
