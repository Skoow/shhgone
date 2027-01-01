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
}
