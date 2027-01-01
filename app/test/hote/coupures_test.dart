import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';

const _non = FileSystemException('non');

/// Un fichier sous tous ses noms : ce qui en est assuré.
class _Noeud {
  var sur = Uint8List(0);
}

/// Un vrai dossier qui retient ce qu'une panne de courant laisserait : les octets et les noms assurés, chacun à part.
final class _Disque extends IOOverrides {
  /// Gestes avant la panne, et ce qu'elle est : l'app tuée, ou le disque plein pendant [duree] gestes.
  int? reste;
  var tue = true, duree = 0;

  final noms = <String, _Noeud>{}, nomsSurs = <String, _Noeud>{};
  final depuis = <void Function(Map<String, _Noeud>)>[];

  /// Vrai : ce geste se coupe au milieu.
  bool panne() {
    if (reste == null) return false;
    if (reste == 0) {
      if (tue) throw _non;
      return duree > 0 && duree-- > 0;
    }
    reste = reste! - 1;
    return reste == 0;
  }

  void nomme(void Function(Map<String, _Noeud>) f) {
    f(noms);
    depuis.add(f);
  }

  bool assureNoms(String _) {
    try {
      if (panne()) return false;
    } on FileSystemException {
      return false;
    }
    nomsSurs
      ..clear()
      ..addAll(noms);
    depuis.clear();
    return true;
  }

  /// Ce que le téléphone peut retrouver : seulement une partie des noms changés, avec ou sans les octets non assurés.
  Iterable<Map<String, Uint8List>> apres() sync* {
    for (var n = 0; n <= depuis.length; n++) {
      final l = Map.of(nomsSurs);
      depuis.take(n).forEach((f) => f(l));
      yield {for (final MapEntry(:key, :value) in l.entries) key: value.sur};
      yield {
        for (final MapEntry(:key, :value) in l.entries)
          key: noms[key] == value && File(key).existsSync() ? File(key).readAsBytesSync() : value.sur,
      };
    }
  }

  @override
  File createFile(String path) => _Fichier(super.createFile(path), this);
}

class _Fichier implements File {
  _Fichier(this._f, this._d);
  final File _f;
  final _Disque _d;

  @override
  RandomAccessFile openSync({FileMode mode = FileMode.read}) {
    final neuf = !_f.existsSync(), a = _f.openSync(mode: mode);
    if (path.endsWith('verrou')) return a;
    if (neuf) {
      final x = _Noeud();
      _d.nomme((l) => l[path] = x);
    }
    return _Acces(a, _d, _d.noms[path] ??= _Noeud());
  }

  @override
  bool existsSync() => _f.existsSync();
  @override
  Uint8List readAsBytesSync() => _f.readAsBytesSync();
  @override
  int lengthSync() => _f.lengthSync();
  @override
  String get path => _f.path;
  @override
  File renameSync(String newPath) {
    if (_d.panne()) throw _non;
    _d.nomme((l) {
      if (l.remove(path) case final x?) l[newPath] = x;
    });
    return _f.renameSync(newPath);
  }

  @override
  void deleteSync({bool recursive = false}) {
    // Effacer marche sur un disque plein.
    if (_d.panne() && _d.tue) throw _non;
    _f.deleteSync();
    _d.nomme((l) => l.remove(path));
  }

  @override
  Object? noSuchMethod(Invocation i) => throw UnimplementedError('${i.memberName}');
}

class _Acces implements RandomAccessFile {
  _Acces(this._f, this._d, this._n);
  final RandomAccessFile _f;
  final _Disque _d;
  final _Noeud _n;

  @override
  void writeFromSync(List<int> l, [int start = 0, int? end]) {
    final coupe = _d.panne();
    _f.writeFromSync(l, 0, coupe ? l.length ~/ 2 : l.length);
    if (coupe) throw _non;
  }

  @override
  void flushSync() {
    if (_d.panne()) throw _non;
    _n.sur = File(_f.path).readAsBytesSync();
  }

  @override
  void truncateSync(int length) => _d.panne() ? throw _non : _f.truncateSync(length);
  @override
  void setPositionSync(int position) => _f.setPositionSync(position);
  @override
  void closeSync() => _f.closeSync();
  @override
  Object? noSuchMethod(Invocation i) => throw UnimplementedError('${i.memberName}');
}

Uint8List? octets(int? x) => x == null ? null : (Uint8List(60)..[0] = x);

typedef Etat = Map<String, int>;

/// Une app qui écrit, remplace, efface et fait le ménage, et qui sait ce qui lui a été dit gardé.
class _App {
  _App(this.d, this.disque);
  final Directory d;
  final _Disque disque;
  Etat sure = {}, enCours = {};

  Gardes ouvre() => Gardes.ouvre(d, taille: 200, assureNoms: disque.assureNoms);

  /// Faux si l'app a été tuée.
  bool vit(void Function(Gardes) f) => IOOverrides.runWithIOOverrides(() {
    Gardes? g;
    try {
      g = ouvre();
      f(g);
      return !(disque.tue && disque.reste == 0);
    } on FileSystemException {
      return false;
    } finally {
      g?.ferme();
    }
  }, disque);

  void fais(Gardes g, Map<String, int?> l) {
    enCours = Map.of(sure);
    l.forEach((nom, x) => x == null ? enCours.remove(nom) : enCours[nom] = x);
    g.ecris([for (final MapEntry(:key, :value) in l.entries) (key, octets(value))]);
    if (g.assure()) {
      sure = enCours;
    } else if (disque.tue) {
      throw _non;
    }
    enCours = sure;
  }

  void menage(Gardes g, {bool tout = false}) {
    try {
      g.compacte(tout: tout);
    } on FileSystemException {
      if (disque.tue) rethrow;
    }
  }

  void matin(Gardes g) {
    for (var i = 1; i < 8; i++) {
      fais(g, {'n$i': i, 'tete': 10 + i});
    }
    fais(g, {'n2': null, 'n3': 30});
    menage(g);
  }

  void soir(Gardes g) {
    fais(g, {'n2': 20, 'tete': 40});
    fais(g, {'n2': null, 'n6': null, 'n8': 8});
    menage(g, tout: true);
    fais(g, {'n9': 9});
  }
}

void main() {
  late Directory racine;
  setUp(() => racine = Directory.systemTemp.createTempSync('shh-coupe-'));
  tearDown(() => racine.deleteSync(recursive: true));
  Directory dossier(String nom) {
    final d = Directory('${racine.path}/$nom');
    if (d.existsSync()) d.deleteSync(recursive: true);
    return d..createSync();
  }

  void entier(Directory d, _App app, String quand) {
    for (var i = 0; i < 2; i++) {
      final g = Gardes.ouvre(d, taille: 200), l = g.tout.map((nom, o) => MapEntry(nom, o[0])), refuse = g.refuse;
      g.ferme();
      expect(refuse, isFalse, reason: quand);
      expect(l, anyOf(app.sure, app.enCours), reason: quand);
    }
  }

  Directory copie(String nom, Map<String, Uint8List> l) {
    final d = dossier(nom);
    l.forEach((p, o) => File('${d.path}/${p.split('/').last}').writeAsBytesSync(o));
    return d;
  }

  Map<String, Uint8List> contenu(Directory d) => {
    for (final f in d.listSync().whereType<File>())
      if (!f.path.endsWith('verrou')) f.path: f.readAsBytesSync(),
  };

  test("tuée ou batterie vide, à n'importe quel geste et même en rouvrant : l'état d'avant ou le nouveau", () {
    for (var n = 1; ; n++) {
      // La première vie finit bien, la deuxième est coupée au geste n.
      final app = _App(dossier('a'), _Disque());
      expect(app.vit(app.matin), isTrue);
      app.disque.reste = n;
      final fini = app.vit(app.soir);
      if (fini) {
        expect(n, greaterThan(25));
        expect(app.sure, {'n1': 1, 'n3': 30, 'n4': 4, 'n5': 5, 'n7': 7, 'n8': 8, 'n9': 9, 'tete': 40});
        break;
      }
      entier(copie('b', contenu(app.d)), app, 'tuée au geste $n');
      for (final (i, l) in app.disque.apres().indexed) {
        entier(copie('b', l), app, 'batterie vide au geste $n, cas $i');
      }
      // Coupée de nouveau en rouvrant.
      final laisse = contenu(app.d);
      for (var m = 1; ; m++) {
        final b = _App(copie('c', laisse), _Disque()..reste = m)
          ..sure = app.sure
          ..enCours = app.enCours;
        final passe = b.vit((_) {});
        entier(b.d, b, 'tuée au geste $n, puis au geste $m en rouvrant');
        if (passe) break;
      }
    }
  });

  test('première ouverture coupée : un téléphone neuf, sans rien à dire', () {
    for (var n = 1; ; n++) {
      final app = _App(dossier('a'), _Disque()..reste = n), fini = app.vit((g) => app.fais(g, {'a': 1}));
      entier(copie('b', contenu(app.d)), app, 'geste $n');
      for (final l in app.disque.apres()) {
        entier(copie('b', l), app, 'batterie vide au geste $n');
      }
      if (fini) break;
    }
  });

  test("disque plein à n'importe quel geste, place revenue plus tard, puis batterie vide", () {
    for (final tard in [1, 6, 40]) {
      for (var n = 1; ; n++) {
        final app = _App(dossier('a'), _Disque());
        app.vit(app.matin);
        // Rouverte sans rien assurer de neuf : ce qu'elle relit n'est peut-être qu'en mémoire.
        app.vit((g) => g.ecris([('n1', octets(50))]));
        app
          ..sure = ({...app.sure, 'n1': 50})
          ..enCours = app.sure;
        final ici = app.disque
          ..tue = false
          ..duree = tard
          ..reste = n;
        var fini = false;
        app.vit((g) {
          for (final f in [app.soir, app.matin, app.soir]) {
            f(g);
          }
          fini = ici.reste! > 0;
          ici.reste = null;
          app.fais(g, {'fin': 99});
          expect(app.sure['fin'], 99);
          expect(g.tout.map((nom, o) => MapEntry(nom, o[0])), app.sure, reason: 'geste $n');
        });
        entier(copie('b', contenu(app.d)), app, 'plein au geste $n');
        for (final (i, l) in ici.apres().indexed) {
          entier(copie('b', l), app, 'plein au geste $n, batterie vide, cas $i');
        }
        if (fini) break;
      }
    }
  });
}
