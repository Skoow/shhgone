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

  /// Rien : le fichier est à recopier avant d'y ajouter quoi que ce soit.
  RandomAccessFile? _f;

  /// Où finit le fichier, et ce qui en est assuré.
  var _fin = 0, _sure = 0;

  /// Un lot refusé depuis le dernier [assure] ; le nom du fichier assuré, et pas seulement ses octets.
  var _rate = false, _nomme = true;
  final _l = <String, Uint8List>{};
  var _mort = false, _reste = false;

  /// Octets de [_l].
  var _vif = 0;

  static const _tete = [0x53, 0x48, 0x48, 0x4A, 2];
  static const _nom = 'gardes', _neuf = 'gardes.neuf';

  /// Lève [FileSystemException] si un autre processus le tient.
  static Gardes ouvre(Directory dossier) {
    dossier.createSync(recursive: true);
    final verrou = File('${dossier.path}/verrou').openSync(mode: FileMode.write)..lockSync();
    final g = Gardes._(dossier, verrou);
    final f = File('${dossier.path}/$_nom');
    if (f.existsSync()) g._sure = g._relis(f.readAsBytesSync());
    try {
      // Sans la fin d'un lot coupé ; ce qui est effacé s'en va à la prochaine [compacte].
      if (g._sure > 0) {
        g._f = f.openSync(mode: FileMode.append);
        g._coupe();
      } else {
        g._recopie();
      }
    } on FileSystemException {
      // Disque plein : rien ne s'ajoute encore.
    }
    return g;
  }

  Map<String, Uint8List> get tout => Map.unmodifiable(_l);

  /// Début d'un nom : ce qui est à la même clé.
  static String etiquette(String nom) => nom.split('.').first;

  /// Vrai si un compte est ouvert ici : lui seul a des enregistrements sans sa clé scellée à côté.
  bool get ouvert => _l.keys.any((nom) => !_l.containsKey(etiquette(nom)));

  /// Vrai si des octets effacés sont encore dans le fichier, ou s'il est surtout fait d'octets remplacés : le recopier
  /// à chaque message coûterait toute la base.
  bool get mort => _mort || _fin > 2 * _vif + (1 << 20);

  /// Rend la longueur de ce qui est entier.
  int _relis(Uint8List o) {
    if (o.length < _tete.length || Iterable.generate(_tete.length).any((i) => o[i] != _tete[i])) {
      return 0;
    }
    final vue = ByteData.sublistView(o);
    var i = _tete.length;
    while (o.length - i >= 8) {
      final n = vue.getUint32(i), somme = vue.getUint32(i + 4);
      if (n > o.length - i - 8) break;
      final lot = Uint8List.sublistView(o, i + 8, i + 8 + n);
      if (crc32(lot) != somme || !_applique(lot)) break;
      i += 8 + n;
    }
    return i;
  }

  bool _applique(Uint8List lot) {
    final vue = ByteData.sublistView(lot), l = <Ecriture>[];
    try {
      for (var i = 0; i < lot.length;) {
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
    _pose(l);
    return true;
  }

  void _pose(List<Ecriture> l) {
    for (final (nom, o) in l) {
      final avant = o == null ? _l.remove(nom) : _l[nom];
      _mort |= o == null && avant != null;
      _reste |= avant != null;
      if (o != null) _l[nom] = o;
      _vif += (o?.length ?? 0) - (avant?.length ?? 0);
    }
  }

  static Uint8List _lot(Iterable<Ecriture> l) {
    final b = BytesBuilder(copy: false);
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

  /// Écrit un lot à la suite, après avoir effacé tout ce qui porte une des étiquettes [vider] ; gardé seulement quand
  /// [assure] l'a dit.
  void ecris(List<Ecriture> ecrits, {List<String> vider = const []}) {
    if (_rate) return;
    try {
      if (_f == null) _recopie();
      final l = [
        if (vider.isNotEmpty)
          for (final nom in _l.keys)
            if (vider.contains(etiquette(nom))) (nom, null),
        ...ecrits,
      ];
      final lot = _lot(l), tete = [..._u32(lot.length), ..._u32(crc32(lot))];
      _f!
        ..writeFromSync(tete)
        ..writeFromSync(lot);
      _fin += tete.length + lot.length;
      _pose(l);
    } on FileSystemException {
      _rate = true;
    }
  }

  /// Vrai : tout ce qui est écrit depuis la dernière fois est gardé. Faux : rien ne l'est, comme si rien n'avait été
  /// écrit.
  bool assure() {
    try {
      if (!_rate) {
        _f?.flushSync();
        if (!_nomme) _nomme = assureDossier(_dossier.path);
        if (_nomme) {
          _sure = _fin;
          return true;
        }
      }
    } on FileSystemException {
      // Comme une écriture refusée.
    }
    _reviens();
    _rate = false;
    return false;
  }

  /// À ce qui est assuré.
  void _reviens() {
    final o = File('${_dossier.path}/$_nom');
    _l.clear();
    _vif = 0;
    if (o.existsSync()) _relis(Uint8List.sublistView(o.readAsBytesSync(), 0, _sure));
    _mort = true;
    _coupe();
  }

  /// Ôte ce qui suit le dernier lot assuré. Impossible : plus rien ne s'y ajoute avant une recopie.
  void _coupe() {
    try {
      _f
        ?..truncateSync(_sure)
        ..setPositionSync(_sure);
      _fin = _sure;
    } on FileSystemException {
      _f?.closeSync();
      _f = null;
    }
  }

  /// Réécrit le fichier sans ce qui a été effacé ou remplacé. Lève [FileSystemException], et l'ancien sert encore.
  void compacte() {
    if (_mort || _reste) _recopie();
  }

  void _recopie() {
    final neuf = File('${_dossier.path}/$_neuf'), lot = _lot(_l.entries.map((e) => (e.key, e.value)));
    final tete = [..._tete, ..._u32(lot.length), ..._u32(crc32(lot))], f = neuf.openSync(mode: FileMode.write);
    try {
      f
        ..writeFromSync(tete)
        ..writeFromSync(lot)
        ..flushSync();
      neuf.renameSync('${_dossier.path}/$_nom');
    } on FileSystemException {
      f.closeSync();
      rethrow;
    }
    _f?.closeSync();
    _f = f;
    _fin = _sure = tete.length + lot.length;
    _mort = _reste = false;
    _nomme = assureDossier(_dossier.path);
  }

  void ferme() {
    _f?.closeSync();
    _verrou.closeSync();
  }
}

final _table = Uint32List.fromList([
  for (var n = 0; n < 256; n++) Iterable.generate(8).fold(n, (c, _) => c.isOdd ? 0xEDB88320 ^ (c >> 1) : c >> 1),
]);

/// CRC-32 : écarte un lot coupé. Ce sont les sceaux du moteur qui écartent un lot falsifié.
int crc32(Uint8List o) {
  final t = _table;
  var c = 0xFFFFFFFF;
  for (var i = 0; i < o.length; i++) {
    c = t[(c ^ o[i]) & 0xFF] ^ (c >> 8);
  }
  return c ^ 0xFFFFFFFF;
}
