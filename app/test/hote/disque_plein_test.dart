import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';

Uint8List o(List<int> l) => Uint8List.fromList(l);
Uint8List gros(int x) => Uint8List(400000)..[0] = x;

/// Un vrai disque qui se remplit quand l'essai le veut : une écriture n'y laisse alors que sa moitié.
final class Disque extends IOOverrides {
  var plein = false, assure = true, tronque = true;

  /// Gestes avant que l'app soit tuée, et ce que chaque fichier a d'assuré.
  int? reste;
  final sur = <String, int>{};

  /// Vrai : au milieu de celui-ci ; les suivants n'ont pas lieu.
  bool tuee() {
    if (reste == null) return false;
    if (reste == 0) throw const FileSystemException('tuée');
    reste = reste! - 1;
    return reste == 0;
  }

  @override
  File createFile(String path) => _Fichier(super.createFile(path), this);
}

class _Fichier implements File {
  _Fichier(this._f, this._d);
  final File _f;
  final Disque _d;

  @override
  RandomAccessFile openSync({FileMode mode = FileMode.read}) => _Acces(_f.openSync(mode: mode), _d);
  @override
  bool existsSync() => _f.existsSync();
  @override
  Uint8List readAsBytesSync() => _f.readAsBytesSync();
  @override
  int lengthSync() => _f.lengthSync();
  @override
  String get path => _f.path;
  @override
  File renameSync(String newPath) => _d.tuee() ? throw _Acces._non : _f.renameSync(newPath);
  @override
  void deleteSync({bool recursive = false}) => _d.tuee() ? throw _Acces._non : _f.deleteSync();
  @override
  Object? noSuchMethod(Invocation i) => throw UnimplementedError('${i.memberName}');
}

class _Acces implements RandomAccessFile {
  _Acces(this._f, this._d);
  final RandomAccessFile _f;
  final Disque _d;
  static const _non = FileSystemException('plein');

  @override
  void writeFromSync(List<int> l, [int start = 0, int? end]) {
    final coupe = _d.plein || _d.tuee();
    _f.writeFromSync(l, 0, coupe ? l.length ~/ 2 : l.length);
    if (coupe) throw _non;
  }

  @override
  void flushSync() {
    if (!_d.assure || _d.tuee()) throw _non;
    _f.flushSync();
    _d.sur[_f.path] = _f.lengthSync();
  }

  @override
  void truncateSync(int length) => _d.tronque && !_d.tuee() ? _f.truncateSync(length) : throw _non;
  @override
  void setPositionSync(int position) => _f.setPositionSync(position);
  @override
  void closeSync() => _f.closeSync();
  @override
  void lockSync([FileLock mode = FileLock.exclusive, int start = 0, int end = -1]) => _f.lockSync(mode, start, end);
  @override
  Object? noSuchMethod(Invocation i) => throw UnimplementedError('${i.memberName}');
}

void main() {
  late Directory d;
  late Disque disque;
  setUp(() {
    d = Directory.systemTemp.createTempSync('shh-plein-');
    disque = Disque();
  });
  tearDown(() => d.deleteSync(recursive: true));

  Map<String, Uint8List> relu() {
    final g = Gardes.ouvre(d), l = Map.of(g.tout);
    g.ferme();
    return l;
  }

  void sur(void Function(Gardes) f) => IOOverrides.runWithIOOverrides(() {
    final g = Gardes.ouvre(d);
    f(g);
    g.ferme();
  }, disque);

  bool garde(Gardes g, String nom, int x) {
    g.ecris([
      (nom, o([x])),
    ]);
    return g.assure();
  }

  for (final tronque in [true, false]) {
    test('une écriture ratée ne perd ni ce qui précède ni ce qui suit (troncature : $tronque)', () {
      sur((g) {
        expect(garde(g, 'a', 1), isTrue);
        disque
          ..plein = true
          ..tronque = tronque;
        expect(garde(g, 'a', 2), isFalse);
        expect(g.tout['a'], [1], reason: 'le moteur sait que rien n’a changé');
        expect(garde(g, 'b', 2), isFalse);
        disque.plein = false;
        expect(garde(g, 'c', 3), isTrue);
      });
      expect(relu(), {
        'a': [1],
        'c': [3],
      });
    });
  }

  test('un lot refusé par le disque emporte ceux qui partaient avec lui', () {
    sur((g) {
      g.ecris([
        ('a', o([1])),
      ]);
      disque.plein = true;
      g.ecris([
        ('b', o([2])),
      ]);
      disque.plein = false;
      g.ecris([
        ('c', o([3])),
      ]);
      expect(g.assure(), isFalse);
      expect(g.tout, isEmpty);
      expect(garde(g, 'd', 4), isTrue);
    });
    expect(relu(), {
      'd': [4],
    });
  });

  test("écrit mais pas assuré : ce n'est pas gardé", () {
    sur((g) {
      expect(garde(g, 'a', 1), isTrue);
      disque.assure = false;
      expect(garde(g, 'a', 2), isFalse);
      disque.assure = true;
      expect(garde(g, 'b', 3), isTrue);
    });
    expect(relu(), {
      'a': [1],
      'b': [3],
    });
  });

  test("un ménage raté laisse l'ancien fichier, qui sert encore", () {
    sur((g) {
      garde(g, 'a', 2);
      garde(g, 'c', 1);
      g.ecris([('c', null)]);
      expect(g.assure(), isTrue);
      disque.plein = true;
      expect(g.compacte, throwsA(isA<FileSystemException>()));
      disque.plein = false;
      expect(g.mort, isTrue);
      expect(garde(g, 'b', 3), isTrue);
    });
    expect(relu(), {
      'a': [2],
      'b': [3],
    });
  });

  test("l'app s'ouvre disque plein, même après un lot coupé", () {
    sur((g) => garde(g, 'a', 1));
    File('${d.path}/gardes-1').writeAsBytesSync([0, 0, 0, 9, 1], mode: FileMode.append);
    disque.plein = true;
    sur((g) {
      expect(g.tout['a'], [1]);
      disque.plein = false;
      expect(garde(g, 'b', 2), isTrue);
    });
    expect(relu(), {
      'a': [1],
      'b': [2],
    });
  });

  test('un téléphone neuf au disque plein garde dès que la place revient', () {
    disque.plein = true;
    sur((g) {
      expect(garde(g, 'a', 1), isFalse);
      disque.plein = false;
      expect(garde(g, 'a', 2), isTrue);
    });
    expect(relu(), {
      'a': [2],
    });
  });

  for (final eteint in [false, true]) {
    test("tuée à n'importe quel geste, l'app retrouve un état entier (téléphone éteint : $eteint)", () {
      // Ce que le moteur croit gardé, puis ce qu'il essayait de garder.
      var sure = <String, int>{}, enCours = <String, int>{};
      void scene(Gardes g) {
        void fais(Map<String, int?> l) {
          enCours = Map.of(sure);
          l.forEach((nom, x) => x == null ? enCours.remove(nom) : enCours[nom] = x);
          g.ecris([for (final MapEntry(:key, :value) in l.entries) (key, value == null ? null : gros(value))]);
          if (!g.assure()) throw _Acces._non;
          sure = enCours;
        }

        for (var i = 1; i < 8; i++) {
          fais({'n$i': i, 'tete': 10 + i});
        }
        fais({'n2': null, 'n3': 30});
        g.compacte();
        fais({'n2': 20});
        fais({'n2': null, 'n6': null});
        g.compacte(tout: true);
      }

      for (var n = 1; ; n++) {
        for (final f in d.listSync()) {
          f.deleteSync();
        }
        sure = {};
        disque = Disque()..reste = n;
        var fini = false;
        IOOverrides.runWithIOOverrides(() {
          final g = Gardes.ouvre(d);
          try {
            scene(g);
            fini = disque.reste! > 0;
          } on FileSystemException {
            // Tuée.
          }
          g.ferme();
        }, disque);
        if (eteint) {
          for (final f in d.listSync()) {
            final long = disque.sur[f.path];
            if (long != null && f is File && f.lengthSync() > long) {
              f.openSync(mode: FileMode.append)
                ..truncateSync(long)
                ..closeSync();
            }
          }
        }
        for (var i = 0; i < 2; i++) {
          final l = relu().map((nom, o) => MapEntry(nom, o[0]));
          expect(l, anyOf(sure, enCours), reason: 'geste $n');
        }
        expect(d.listSync().where((f) => f.path.contains('gardes-')).length, lessThan(6), reason: 'geste $n');
        if (fini) break;
      }
      expect(sure, {'n1': 1, 'n3': 30, 'n4': 4, 'n5': 5, 'n7': 7, 'tete': 17});
    });
  }
}
