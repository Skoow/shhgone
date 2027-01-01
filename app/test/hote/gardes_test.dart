import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';

Uint8List o(List<int> l) => Uint8List.fromList(l);

void main() {
  late Directory d;
  setUp(() => d = Directory.systemTemp.createTempSync('shh-gardes-'));
  tearDown(() => d.deleteSync(recursive: true));
  File f() => File('${d.path}/gardes');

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
    bool contient() => f().readAsBytesSync().join(',').contains(secret.join(','));
    g
      ..ecris([('a', o(secret))])
      ..ecris([('a', null)]);
    expect((g.mort, contient()), (true, true));
    g
      ..compacte()
      ..ecris([
        ('b', o([1])),
      ]);
    expect((g.mort, contient()), (false, false));
    g.ferme();
    final h = Gardes.ouvre(d);
    expect(h.tout.keys, ['b']);
    h.ferme();
  });

  test('ce qui est seulement remplacé ne fait pas recopier le fichier à chaque message', () {
    final g = Gardes.ouvre(d)
      ..ecris([for (var i = 0; i < 300; i++) ('n$i', Uint8List(10000))])
      ..assure();
    var ecrit = 0;
    for (; !g.mort; ecrit += 10000) {
      g.ecris([('n0', Uint8List(10000))]);
    }
    expect(ecrit, inInclusiveRange(3 << 20, 5 << 20));
    g.compacte();
    expect((g.mort, f().lengthSync() < 3100000), (false, true));
    g
      ..ecris([('n0', Uint8List(10000))])
      ..compacte();
    expect(f().lengthSync(), lessThan(3100000), reason: "quitter l'app n'y laisse pas d'ancien état");
    g.ferme();
  });
}
