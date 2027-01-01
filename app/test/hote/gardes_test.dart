import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';

Uint8List o(List<int> l) => Uint8List.fromList(l);

void main() {
  late Directory d;
  setUp(() => d = Directory.systemTemp.createTempSync('shh-gardes-'));
  tearDown(() => d.deleteSync(recursive: true));
  File f([int n = 1]) => File('${d.path}/gardes-$n');
  List<int> tranches() => [
    for (final f in d.listSync())
      if (f.uri.pathSegments.last.startsWith('gardes-')) int.parse(f.path.split('-').last),
  ]..sort();
  bool contient(List<int> x) => tranches().any((n) => f(n).readAsBytesSync().join(',').contains(x.join(',')));
  Map<String, Uint8List> relu() {
    final g = Gardes.ouvre(d), l = Map.of(g.tout);
    g.ferme();
    return l;
  }

  test('ce qui est écrit se relit, le dernier gagne', () {
    Gardes.ouvre(d)
      ..ecris([
        ('a', o([1, 2])),
        ('b', o([])),
      ])
      ..ecris([
        ('a', o([3])),
        ('c', o([4])),
      ])
      ..ecris([('c', null)])
      ..assure()
      ..ferme();
    final g = Gardes.ouvre(d);
    expect(g.tout, {
      'a': [3],
      'b': <int>[],
    });
    g
      ..ecris([
        ('a.z', o([9])),
        ('a', o([8])),
      ])
      ..ecris(
        [
          ('c.z', o([7])),
        ],
        vider: ['a'],
      );
    expect(g.ouvert, isTrue, reason: 'un enregistrement sans sa clé scellée');
    g.ferme();
    final h = Gardes.ouvre(d);
    expect(h.tout, {
      'b': <int>[],
      'c.z': [7],
    });
    h.ecris([
      ('c', o([8])),
    ]);
    expect(h.ouvert, isFalse);
    h.ferme();
  });

  test('un lot coupé est absent en entier, ceux d\'avant restent', () {
    Gardes.ouvre(d)
      ..ecris([
        ('a', o([1])),
      ])
      ..ferme();
    final avant = f().readAsBytesSync();
    Gardes.ouvre(d)
      ..ecris([
        ('a', o([2])),
        ('b', o([7, 7, 7])),
      ])
      ..ferme();
    final tout = f().readAsBytesSync();
    for (var n = avant.length; n < tout.length; n++) {
      f().writeAsBytesSync(tout.sublist(0, n));
      final g = Gardes.ouvre(d);
      expect(g.tout, {
        'a': [1],
      }, reason: 'coupé à $n');
      g.ferme();
    }
    for (var i = avant.length; i < tout.length; i++) {
      f().writeAsBytesSync(o(tout)..[i] ^= 1);
      final g = Gardes.ouvre(d);
      expect(g.tout, {
        'a': [1],
      }, reason: 'abîmé à $i');
      g.ferme();
    }
  });

  test('ce qui est effacé quitte le fichier', () {
    final secret = List.filled(40, 0xAB), g = Gardes.ouvre(d);
    g
      ..ecris([('a', o(secret))])
      ..ecris([('a', null)]);
    expect((g.mort, contient(secret)), (true, true));
    g
      ..compacte()
      ..ecris([
        ('b', o([1])),
      ]);
    expect((g.mort, contient(secret)), (false, false));
    g.ferme();
    final h = Gardes.ouvre(d);
    expect(h.tout.keys, ['b']);
    h.ferme();
  });

  /// 3 Mio en trois tranches, `n0` à `n199`.
  Gardes grand() {
    final g = Gardes.ouvre(d);
    for (var i = 0; i < 200; i++) {
      g
        ..ecris([('n$i', Uint8List(15000)..fillRange(0, 15000, i))])
        ..assure();
    }
    return g;
  }

  test('ce qui est seulement remplacé ne fait rien recopier à chaque message, et part en quittant', () {
    final g = grand(), ancien = List.filled(200, 0xEE);
    var ecrit = 0;
    for (; !g.mort; ecrit += 10000) {
      g
        ..ecris([('n0', o(ecrit == 0 ? List.filled(10000, 0xEE) : List.filled(10000, 201)))])
        ..assure();
    }
    expect(ecrit, inInclusiveRange(1 << 20, 3 << 20));
    g
      ..ecris([
        ('n1', o([5])),
      ])
      ..assure()
      ..compacte(tout: true);
    expect((g.mort, contient(ancien), contient(List.filled(200, 201))), (false, false, true));
    expect(tranches().fold(0, (s, n) => s + f(n).lengthSync()), lessThan(3100000));
    g.ferme();
    expect(
      [relu().length, relu()['n1']],
      [
        200,
        [5],
      ],
    );
  });

  test("effacer un enregistrement ne recopie que sa tranche, et emporte ses anciens états", () {
    final g = grand();
    g
      ..ecris([('n5', o(List.filled(50, 0xEE)))])
      ..ecris([
        ('n5', o([6])),
      ])
      ..ecris([('n5', null)])
      ..assure();
    final avant = tranches();
    expect(avant, [1, 2, 3]);
    g.compacte();
    expect(tranches().where(avant.contains), [2], reason: 'celle du milieu n’a pas bougé');
    expect((contient(List.filled(50, 0xEE)), contient(List.filled(200, 5))), (false, false));
    g.ferme();
    expect(relu().keys.toSet(), {
      for (var i = 0; i < 200; i++)
        if (i != 5) 'n$i',
    });
  });

  test('une tranche absente, échangée, ancienne ou abîmée est refusée, et rien ne s’ouvre à moitié', () {
    for (final (quoi, mal) in <(String, void Function())>[
      ('absente', () => f(1).deleteSync()),
      ('échangée', () => f(1).writeAsBytesSync(f(2).readAsBytesSync())),
      ('ancienne', () => f(1).writeAsBytesSync(f(1).readAsBytesSync().sublist(0, 9 + 4 * 15015))),
      ('dernière, ancienne', () => f(3).writeAsBytesSync(f(3).readAsBytesSync().sublist(0, 5))),
      ('abîmée', () => f(2).writeAsBytesSync(f(2).readAsBytesSync()..[5000] ^= 1)),
      ('liste absente', () => File('${d.path}/gardes').deleteSync()),
      (
        'liste abîmée',
        () => File('${d.path}/gardes').writeAsBytesSync(File('${d.path}/gardes').readAsBytesSync()..[12] ^= 1),
      ),
    ]) {
      if (d.listSync().isNotEmpty) d.listSync().forEach((f) => f.deleteSync());
      grand().ferme();
      expect(relu(), hasLength(200));
      expect(tranches().length, 3);
      mal();
      final avant = tranches();
      for (var i = 0; i < 2; i++) {
        final g = Gardes.ouvre(d);
        expect((g.refuse, g.tout.length), (true, 0), reason: quoi);
        g
          ..assure()
          ..compacte(tout: true)
          ..ferme();
        expect(tranches(), avant, reason: '$quoi : rien ne part sans être dit');
      }
      final g = Gardes.ouvre(d)
        ..ecris([
          ('z', o([1])),
        ])
        ..assure();
      expect(g.refuse, isFalse, reason: quoi);
      g.ferme();
      expect(relu(), {
        'z': [1],
      }, reason: quoi);
      expect(tranches(), hasLength(1), reason: quoi);
    }
  });

  test('deux tranches de même longueur, échangées, sont refusées', () {
    final g = Gardes.ouvre(d);
    for (final nom in ['a', 'b']) {
      g
        ..ecris([(nom, Uint8List(1 << 20))])
        ..assure();
    }
    g.ferme();
    expect(relu(), hasLength(2));
    f().renameSync('${d.path}/x');
    f(2).renameSync(f().path);
    File('${d.path}/x').renameSync(f(2).path);
    expect(relu(), isEmpty);
  });

  test('un journal d’avant, en un seul fichier, devient des tranches', () {
    List<int> u32(int n) => [n >> 24 & 255, n >> 16 & 255, n >> 8 & 255, n & 255];
    List<int> lot(List<int> l) => [...u32(l.length), ...u32(crc32(o(l))), ...l];
    final ancien = [
      0x53, 0x48, 0x48, 0x4A, 2, //
      ...lot([1, 97, ...u32(3), 7, 7, 1, 98, ...u32(2), 8]),
      ...lot([1, 98, ...u32(0)]),
      ...lot([1, 99, ...u32(1)]),
    ];
    File('${d.path}/gardes').writeAsBytesSync([...ancien, 0, 0, 0, 9, 1]);
    // Un premier essai coupé avant la liste.
    f().writeAsBytesSync([1, 2, 3]);
    for (var i = 0; i < 2; i++) {
      expect(relu(), {
        'a': [7, 7],
        'c': <int>[],
      });
    }
    expect((tranches().length, contient([98, 0, 0, 0, 2, 8])), (1, false));
  });
}
