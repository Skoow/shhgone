import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';

Uint8List o(List<int> l) => Uint8List.fromList(l);

/// Un vrai disque qui se remplit quand l'essai le veut : une écriture n'y laisse alors que sa moitié.
final class Disque extends IOOverrides {
  var plein = false, assure = true, tronque = true;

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
  File renameSync(String newPath) => _f.renameSync(newPath);
  @override
  void deleteSync({bool recursive = false}) => _f.deleteSync();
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
    final coupe = _d.plein;
    _f.writeFromSync(l, 0, coupe ? l.length ~/ 2 : l.length);
    if (coupe) throw _non;
  }

  @override
  void flushSync() {
    if (!_d.assure) throw _non;
    _f.flushSync();
  }

  @override
  void truncateSync(int length) => _d.tronque ? _f.truncateSync(length) : throw _non;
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
}
