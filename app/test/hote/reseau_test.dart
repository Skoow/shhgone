import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/reseau.dart';

void main() {
  late HttpServer s;
  late Reseau r;
  setUp(() async {
    s = await HttpServer.bind('127.0.0.1', 0);
    r = Reseau(Uri.parse('http://127.0.0.1:${s.port}'), '1.2.3');
  });
  tearDown(() async {
    r.ferme();
    await s.close(force: true);
  });

  test('une requête ne dit que ce que le moteur demande, et rien ne se suit ni ne déborde', () async {
    final vus = <HttpHeaders>[];
    s.listen((q) {
      vus.add(q.headers);
      final w = q.response;
      switch (q.uri.path) {
        case '/va':
          w
            ..statusCode = 302
            ..headers.set('Location', '/ailleurs');
        case '/gros':
          w.add(Uint8List((2 << 20) + 1));
        default:
          w
            ..headers.date = DateTime.utc(2027, 1, 1, 12)
            ..write('oui');
      }
      w.close();
    });
    final oui = (await r.demande('POST', '/ici', {'X-Shh-Session': 's'}, Uint8List(3)))!;
    expect((oui.statut, oui.date), (200, DateTime.utc(2027, 1, 1, 12).millisecondsSinceEpoch));
    expect(oui.corps, 'oui'.codeUnits);
    final noms = <String>{};
    vus.single.forEach((n, _) => noms.add(n));
    expect(noms, {'host', 'content-length', 'x-shh-session', 'x-shh-app-version'});
    expect((await r.demande('GET', '/va', {}, null))!.statut, 302);
    expect(vus, hasLength(2));
    expect(await r.demande('GET', '/gros', {}, null), isNull);
    await s.close(force: true);
    expect(await r.demande('GET', '/ici', {}, null), isNull);
  });

  test('le réseau perdu se dit au bout de trois secondes, et son retour aussitôt', () async {
    final dits = <bool>[], port = s.port;
    r.onEtat = dits.add;
    void sert(HttpServer x) => x.listen((q) => q.response.close());
    sert(s);
    expect(await r.demande('GET', '/', {}, null), isNotNull);
    await s.close(force: true);
    expect(await r.demande('GET', '/', {}, null), isNull);
    await Future<void>.delayed(const Duration(seconds: 1));
    expect(dits, isEmpty);
    await Future<void>.delayed(const Duration(milliseconds: 2300));
    expect(dits, [false]);
    s = await HttpServer.bind('127.0.0.1', port);
    sert(s);
    expect(await r.demande('GET', '/', {}, null), isNotNull);
    expect(dits, [false, true]);
  });

  test('une connexion perdue puis rouverte aussitôt ne dit rien ; quittée par le moteur non plus', () async {
    final dits = <bool>[];
    r.onEtat = dits.add;
    final recues = <WebSocket>[];
    s.listen(
      (q) async => recues.add(
        await WebSocketTransformer.upgrade(q)
          ..listen((_) {}),
      ),
    );
    Future<void> relie(int c, [void Function(int)? ferme]) {
      final ok = Completer<void>();
      r.ouvre(c, ouverte: ok.complete, recu: (_) {}, ferme: ferme ?? (_) {});
      return ok.future;
    }

    final perdue = Completer<void>();
    await relie(1, (_) => perdue.complete());
    await recues.single.close();
    await perdue.future;
    await relie(2);
    r.quitte(2);
    await Future<void>.delayed(const Duration(milliseconds: 3300));
    expect(dits, isEmpty);
  });

  test('un numéro repris pendant que l\'ancienne connexion se ferme ne coupe pas la nouvelle', () async {
    var n = 0;
    final partie = Completer<void>();
    s.listen((q) async {
      final i = ++n, w = await WebSocketTransformer.upgrade(q);
      w.listen((_) {});
      // Encore un message quand l'app quitte la première.
      await partie.future;
      w.add(Uint8List.fromList([i]));
    });
    final ouvertes = <int>[], recus = <int>[], fermees = <int>[];
    Future<void> ouvre(int i) =>
        r.ouvre(1, ouverte: () => ouvertes.add(i), recu: (o) => recus.addAll(o), ferme: (_) => fermees.add(i));
    await ouvre(1);
    r.quitte(1);
    partie.complete();
    await ouvre(2);
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(
      [n, ouvertes, recus, fermees],
      [
        2,
        [1, 2],
        [2],
        isEmpty,
      ],
    );
  });

  test('un segment voyage sans rien du compte, jusqu\'à la taille attendue', () async {
    final vus = <HttpHeaders>[], ports = <int>{};
    s.listen((q) async {
      vus.add(q.headers);
      ports.add(q.connectionInfo!.remotePort);
      await q.drain<void>();
      q.response.add(Uint8List(3 << 20));
      await q.response.close();
    });
    await r.demande('GET', '/compte', {'X-Shh-Session': 's'}, null);
    expect((await r.segment('GET', '/s', 'j', null, max: 3 << 20))!.corps, hasLength(3 << 20));
    expect(await r.segment('GET', '/s', 'j', null, max: (3 << 20) - 1), isNull);
    final noms = <String>{};
    vus[1].forEach((n, _) => noms.add(n));
    expect(noms, {'host', 'authorization', 'x-shh-app-version'});
    expect(vus[1].value('authorization'), 'Bearer j');
    expect(ports.length, greaterThan(1), reason: 'connexion à part');
  });

  test('un point de reprise passe (66 343 octets au plus), une trame démesurée ferme', () async {
    s.transform(WebSocketTransformer()).listen((w) {
      w
        ..add(Uint8List(66343))
        ..add(Uint8List((1 << 20) + 1));
    });
    final tailles = <int>[], fin = Completer<int>();
    await r.ouvre(1, ouverte: () {}, recu: (o) => tailles.add(o.length), ferme: fin.complete);
    await fin.future.timeout(const Duration(seconds: 10));
    expect(tailles, [66343]);
  });

  test('la connexion des boîtes ne reprend jamais une connexion de la session, ni l\'inverse', () async {
    final ports = <(String, int)>[];
    s.listen((q) async {
      ports.add((q.uri.path, q.connectionInfo!.remotePort));
      // Refusée une fois : une connexion rendue pourrait resservir.
      if (q.uri.path == '/api/boxes/ws' && ports.where((p) => p.$1 == q.uri.path).length > 1) {
        await WebSocketTransformer.upgrade(q);
      } else {
        await q.response.close();
      }
    });
    Future<void> boites(int c) async {
      final fini = Completer<void>();
      await r.ouvre(c, ouverte: fini.complete, recu: (_) {}, ferme: (_) => fini.isCompleted ? null : fini.complete());
      await fini.future;
    }

    Future<void> session() async => expect(await r.demande('GET', '/session', {}, null), isNotNull);
    await session();
    await boites(1);
    await session();
    await boites(2);
    await session();
    Set<int> de(String chemin) => {
      for (final (c, p) in ports)
        if (c == chemin) p,
    };
    expect(ports, hasLength(5));
    expect(de('/session').intersection(de('/api/boxes/ws')), isEmpty);
  });
}
