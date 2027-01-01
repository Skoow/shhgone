import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'moteur.dart' show assureDossier;

/// Une écriture : un nom et ses octets scellés ; rien : effacé.
typedef Ecriture = (String, Uint8List?);

/// Ce que l'appareil garde : des octets déjà scellés par le moteur, sous des noms qui ne disent rien.
///
/// Un journal : chaque lot est écrit à la fin, avec sa longueur et sa somme de contrôle. Coupé en
/// plein milieu, il est ignoré à la relecture : un lot est entier ou absent. Ce qui est remplacé ou
/// effacé y reste jusqu'à [compacte].
class Gardes {
  Gardes._(this._dossier, this._verrou);

  final Directory _dossier;
  final RandomAccessFile _verrou;
  late RandomAccessFile _f;
  final _l = <String, Uint8List>{};
  var _mort = false;

  static const _tete = [0x53, 0x48, 0x48, 0x4A, 1];
  static const _nom = 'gardes', _neuf = 'gardes.neuf';

  /// Lève [FileSystemException] si un autre processus le tient.
  static Gardes ouvre(Directory dossier) {
    dossier.createSync(recursive: true);
    final verrou = File('${dossier.path}/verrou').openSync(mode: FileMode.write)..lockSync();
    final g = Gardes._(dossier, verrou);
    final f = File('${dossier.path}/$_nom');
    if (f.existsSync()) g._relis(f.readAsBytesSync());
    g._recopie();
    return g;
  }

  Map<String, Uint8List> get tout => Map.unmodifiable(_l);

  /// Vrai si des octets remplacés ou effacés sont encore dans le fichier.
  bool get mort => _mort;

  void _relis(Uint8List o) {
    if (o.length < _tete.length || Iterable.generate(_tete.length).any((i) => o[i] != _tete[i])) {
      return;
    }
    final vue = ByteData.sublistView(o);
    var i = _tete.length;
    while (o.length - i >= 8) {
      final n = vue.getUint32(i), somme = vue.getUint32(i + 4);
      if (n > o.length - i - 8) return;
      final lot = Uint8List.sublistView(o, i + 8, i + 8 + n);
      if (crc32(lot) != somme || !_applique(lot)) return;
      i += 8 + n;
    }
  }

  bool _applique(Uint8List lot) {
    final vue = ByteData.sublistView(lot), l = <Ecriture>[];
    try {
      for (var i = 1; i < lot.length;) {
        final n = lot[i], nom = ascii.decode(Uint8List.sublistView(lot, i + 1, i + 1 + n));
        i += 1 + n;
        final t = vue.getUint32(i);
        i += 4;
        if (t == 0) {
          l.add((nom, null));
          continue;
        }
        l.add((nom, lot.sublist(i, i + t - 1)));
        i += t - 1;
      }
    } on Object {
      return false;
    }
    _pose(l, vide: lot[0] == 1);
    return true;
  }

  void _pose(List<Ecriture> l, {required bool vide}) {
    if (vide && _l.isNotEmpty) {
      _l.clear();
      _mort = true;
    }
    for (final (nom, o) in l) {
      final avant = o == null ? _l.remove(nom) : _l[nom];
      _mort |= avant != null;
      if (o != null) _l[nom] = o;
    }
  }

  static Uint8List _lot(Iterable<Ecriture> l, {required bool vide}) {
    final b = BytesBuilder(copy: false)..addByte(vide ? 1 : 0);
    for (final (nom, o) in l) {
      b
        ..addByte(nom.length)
        ..add(ascii.encode(nom))
        ..add(_u32(o == null ? 0 : o.length + 1))
        ..add(o ?? const []);
    }
    return b.takeBytes();
  }

  static Uint8List _u32(int n) => Uint8List(4)..buffer.asByteData().setUint32(0, n);

  /// Écrit un lot à la suite, sans l'assurer : [assure] avant de dire qu'il est gardé.
  void ecris(List<Ecriture> l, {bool vide = false}) {
    final lot = _lot(l, vide: vide);
    _f.writeFromSync([..._u32(lot.length), ..._u32(crc32(lot)), ...lot]);
    _pose(l, vide: vide);
  }

  void assure() => _f.flushSync();

  /// Réécrit le fichier sans ce qui a été effacé.
  void compacte() {
    if (!_mort) return;
    _f.closeSync();
    _recopie();
  }

  void _recopie() {
    final neuf = File('${_dossier.path}/$_neuf'), lot = _lot(_l.entries.map((e) => (e.key, e.value)), vide: false);
    neuf.openSync(mode: FileMode.write)
      ..writeFromSync([..._tete, ..._u32(lot.length), ..._u32(crc32(lot))])
      ..writeFromSync(lot)
      ..flushSync()
      ..closeSync();
    neuf.renameSync('${_dossier.path}/$_nom');
    if (!assureDossier(_dossier.path)) throw FileSystemException('dossier', _dossier.path);
    _f = File('${_dossier.path}/$_nom').openSync(mode: FileMode.append);
    _mort = false;
  }

  void ferme() {
    _f.closeSync();
    _verrou.closeSync();
  }
}

final _table = Uint32List.fromList([
  for (var n = 0; n < 256; n++) Iterable.generate(8).fold(n, (c, _) => c.isOdd ? 0xEDB88320 ^ (c >> 1) : c >> 1),
]);

/// CRC-32 : écarte un lot coupé. Ce sont les sceaux du moteur qui écartent un lot falsifié.
int crc32(Uint8List o) => o.fold(0xFFFFFFFF, (c, x) => _table[(c ^ x) & 0xFF] ^ (c >> 8)) ^ 0xFFFFFFFF;
