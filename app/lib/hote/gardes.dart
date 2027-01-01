import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'moteur.dart' show assureDossier;

/// Une écriture : un nom et ses octets scellés ; rien : effacé.
typedef Ecriture = (String, Uint8List?);

/// Un fichier du journal. Un numéro ne sert qu'une fois, et on n'y écrit qu'à la fin : plus court que prévu, il est ancien.
class _Tranche {
  _Tranche(this.n);
  final int n;

  /// Ce qui en est lu, et ce qu'il y reste d'utile.
  var fin = 0, vif = 0;

  /// Des octets effacés y sont encore ; des octets remplacés.
  var efface = false, reste = false;
}

/// Ce que l'appareil garde : des octets déjà scellés par le moteur, sous des noms qui ne disent rien.
///
/// Un journal en tranches, et leur liste. Chaque lot est écrit à la fin de la dernière, avec sa longueur et sa somme de
/// contrôle : coupé en plein milieu, il est absent en entier. Ce qui est remplacé ou effacé y reste jusqu'à [compacte].
/// La liste change d'un bloc : une tranche absente, échangée ou ancienne la fait refuser, et rien ne s'ouvre.
class Gardes {
  Gardes._(this._dossier, this._verrou);

  final Directory _dossier;
  final RandomAccessFile _verrou;

  /// La dernière tranche ; rien : il en faut une neuve avant d'écrire.
  RandomAccessFile? _f;

  /// Ce qui est assuré de la dernière tranche.
  var _sure = 0;

  /// Un lot refusé depuis le dernier [assure] ; les noms des fichiers assurés, et pas seulement leurs octets.
  var _rate = false, _nomme = true;
  final _l = <String, Uint8List>{};
  var _tranches = <_Tranche>[];
  var _prochain = 1;

  /// Où est chaque enregistrement, et où sont ses anciens états.
  final _ou = <String, _Tranche>{}, _vieux = <String, Set<_Tranche>>{};

  /// À ôter dès que la liste qui s'en passe est assurée.
  final _aOter = <File>[];

  static const taille = 1 << 20;
  static const _signe = [0x53, 0x48, 0x48, 0x4A], _ancien = 2, _liste = 3, _tranche = 4;
  static const _nom = 'gardes', _neuf = 'gardes.neuf';

  File _chemin(String nom) => File('${_dossier.path}/$nom');
  File _fichier(int n) => _chemin('$_nom-$n');

  /// Lève [FileSystemException] si un autre processus le tient.
  static Gardes ouvre(Directory dossier) {
    dossier.createSync(recursive: true);
    final verrou = File('${dossier.path}/verrou').openSync(mode: FileMode.write)..lockSync();
    final g = Gardes._(dossier, verrou).._charge();
    final connues = {for (final t in g._tranches) g._fichier(t.n).path};
    // Ce que la liste ne nomme pas : un passage coupé avant ou après elle.
    g._aOter.addAll([
      for (final f in dossier.listSync())
        if (f.uri.pathSegments.last.startsWith('$_nom-') && !connues.contains(f.path)) File(f.path),
    ]);
    g
      .._nomme = false
      .._ote()
      .._aOter.clear();
    try {
      if (g._tranches.isEmpty) {
        g._remplace(const {});
      } else {
        g._f = g._fichier(g._tranches.last.n).openSync(mode: FileMode.append);
        g._coupe();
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

  /// Vrai si des octets effacés sont encore sur le disque, ou si une tranche finie est surtout faite de restes.
  bool get mort => _tranches.any(_morte);
  bool _morte(_Tranche t) => t.efface || t != _tranches.last && 2 * t.vif < t.fin;

  /// Ce que dit le disque ; de la dernière tranche, seulement [sure] octets s'ils sont donnés.
  void _charge([int? sure]) {
    _oublie();
    if (!_chemin(_nom).existsSync()) return;
    final o = _chemin(_nom).readAsBytesSync();
    if (_est(o, _ancien)) {
      _relis(o, _signe.length + 1, null);
      return;
    }
    if (!_lisListe(o, sure)) _oublie();
  }

  void _oublie() {
    _l.clear();
    _ou.clear();
    _vieux.clear();
    _tranches = [];
  }

  static bool _est(Uint8List o, int sorte) =>
      o.length > _signe.length &&
      Iterable<int>.generate(_signe.length).every((i) => o[i] == _signe[i]) &&
      o[_signe.length] == sorte;

  bool _lisListe(Uint8List o, int? sure) {
    const debut = 9;
    if (!_est(o, _liste) || o.length < debut + 12 || (o.length - debut - 4) % 8 != 0) return false;
    final vue = ByteData.sublistView(o);
    if (crc32(Uint8List.sublistView(o, debut)) != vue.getUint32(5)) return false;
    _prochain = vue.getUint32(debut);
    for (var i = debut + 4; i < o.length; i += 8) {
      final t = _Tranche(vue.getUint32(i)), fin = vue.getUint32(i + 4), derniere = i + 8 == o.length;
      final f = _fichier(t.n);
      if (!f.existsSync()) return false;
      final lu = f.readAsBytesSync();
      if (!_est(lu, _tranche) || lu.length < fin || ByteData.sublistView(lu).getUint32(5) != t.n) return false;
      _tranches.add(t);
      t.fin = _relis(Uint8List.sublistView(lu, 0, derniere ? sure ?? lu.length : fin), debut, t);
      if (derniere ? t.fin < fin : t.fin != fin) return false;
    }
    _sure = _tranches.last.fin;
    return true;
  }

  /// Rend la longueur de ce qui est entier.
  int _relis(Uint8List o, int i, _Tranche? t) {
    final vue = ByteData.sublistView(o);
    while (o.length - i >= 8) {
      final n = vue.getUint32(i), somme = vue.getUint32(i + 4);
      if (n > o.length - i - 8) break;
      final lot = Uint8List.sublistView(o, i + 8, i + 8 + n);
      if (crc32(lot) != somme || !_applique(lot, t)) break;
      i += 8 + n;
    }
    return i;
  }

  bool _applique(Uint8List lot, _Tranche? t) {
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
    _pose(l, t);
    return true;
  }

  /// [t] : la tranche où c'est écrit ; rien pour l'ancien format, réécrit aussitôt.
  void _pose(List<Ecriture> l, _Tranche? t) {
    for (final (nom, o) in l) {
      final avant = _l.remove(nom), chez = _ou.remove(nom);
      if (chez != null) {
        chez
          ..vif -= avant!.length
          ..reste = true;
        (_vieux[nom] ??= {}).add(chez);
      }
      if (o == null) {
        for (final v in _vieux.remove(nom) ?? const <_Tranche>{}) {
          v.efface = true;
        }
        continue;
      }
      _l[nom] = o;
      if (t == null) continue;
      _ou[nom] = t;
      t.vif += o.length;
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
    final lot = b.takeBytes();
    return (BytesBuilder(copy: false)
          ..add(_u32(lot.length))
          ..add(_u32(crc32(lot)))
          ..add(lot))
        .takeBytes();
  }

  static Uint8List _u32(int n) => Uint8List(4)..buffer.asByteData().setUint32(0, n);

  /// Écrit un lot à la suite, après avoir effacé tout ce qui porte une des étiquettes [vider] ; gardé seulement quand
  /// [assure] l'a dit.
  void ecris(List<Ecriture> ecrits, {List<String> vider = const []}) {
    if (_rate) return;
    try {
      if (_f == null) _remplace(const {});
      final l = [
        if (vider.isNotEmpty)
          for (final nom in _l.keys)
            if (vider.contains(etiquette(nom))) (nom, null),
        ...ecrits,
      ];
      final lot = _lot(l), t = _tranches.last;
      _f!.writeFromSync(lot);
      t.fin += lot.length;
      _pose(l, t);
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
        _ote();
        if (_nomme) {
          if (_f != null) _sure = _tranches.last.fin;
          _suivante();
          return true;
        }
      }
    } on FileSystemException {
      // Comme une écriture refusée.
    }
    _charge(_sure);
    _coupe();
    _rate = false;
    return false;
  }

  /// La dernière tranche pleine, une neuve.
  void _suivante() {
    if (_sure < taille || _f == null) return;
    try {
      _remplace(const {});
    } on FileSystemException {
      // Disque plein : celle-ci sert encore.
    }
  }

  /// Ôte ce qui suit le dernier lot assuré. Impossible : plus rien ne s'y ajoute, et la tranche suivante s'ouvrira sans
  /// ce qui dépasse.
  void _coupe() {
    try {
      _f
        ?..truncateSync(_sure)
        ..setPositionSync(_sure);
    } on FileSystemException {
      _f?.closeSync();
      _f = null;
    }
  }

  /// Ôte du disque ce qui a été effacé et les tranches surtout faites de restes ; [tout] : aussi le moindre ancien état.
  /// Lève [FileSystemException], et rien n'a changé.
  void compacte({bool tout = false}) {
    final l = {
      for (final t in _tranches)
        if (_morte(t) || tout && t.reste) t,
    };
    // La dernière aussi : sinon chaque passage laisserait une petite tranche.
    if (l.isNotEmpty) _remplace(l..add(_tranches.last));
  }

  /// Écrit ce que [sans] a d'utile dans des tranches neuves, puis change la liste d'un bloc. Un enregistrement utile peut
  /// toujours passer à la fin : rien après lui ne parle de lui.
  void _remplace(Set<_Tranche> sans) {
    final neuves = <_Tranche>[], ou = <String, _Tranche>{};
    RandomAccessFile? f;
    try {
      for (final l in _parTranche(_l.keys.where((nom) => _ou[nom] == null || sans.contains(_ou[nom])))) {
        f?.closeSync();
        f = null;
        final t = _Tranche(_prochain++), lot = l.isEmpty ? Uint8List(0) : _lot(l);
        neuves.add(t);
        f = _fichier(t.n).openSync(mode: FileMode.write)
          ..writeFromSync([..._signe, _tranche, ..._u32(t.n)])
          ..writeFromSync(lot)
          ..flushSync();
        t.fin = 9 + lot.length;
        for (final (nom, o) in l) {
          ou[nom] = t;
          t.vif += o!.length;
        }
      }
      if (!assureDossier(_dossier.path)) throw const FileSystemException();
      _ecrisListe([..._tranches.where((t) => !sans.contains(t)), ...neuves]);
    } on FileSystemException {
      f?.closeSync();
      for (final t in neuves) {
        _efface(_fichier(t.n));
      }
      rethrow;
    }
    _f?.closeSync();
    _f = f;
    _tranches = [..._tranches.where((t) => !sans.contains(t)), ...neuves];
    _sure = neuves.last.fin;
    _ou.addAll(ou);
    _vieux.removeWhere((_, v) => (v..removeAll(sans)).isEmpty);
    _aOter.addAll([for (final t in sans) _fichier(t.n)]);
    _nomme = false;
    _ote();
  }

  Iterable<List<Ecriture>> _parTranche(Iterable<String> noms) sync* {
    var l = <Ecriture>[], n = 0;
    for (final nom in noms) {
      final o = _l[nom]!;
      if (l.isNotEmpty && n + o.length > taille) {
        yield l;
        (l, n) = ([], 0);
      }
      l.add((nom, o));
      n += o.length;
    }
    yield l;
  }

  void _ecrisListe(List<_Tranche> l) {
    final o = [
      ..._u32(_prochain),
      for (final t in l) ...[..._u32(t.n), ..._u32(t == _tranches.lastOrNull ? _sure : t.fin)],
    ];
    final f = _chemin(_neuf).openSync(mode: FileMode.write);
    try {
      f
        ..writeFromSync([..._signe, _liste, ..._u32(crc32(Uint8List.fromList(o))), ...o])
        ..flushSync();
    } finally {
      f.closeSync();
    }
    _chemin(_neuf).renameSync(_chemin(_nom).path);
  }

  void _ote() {
    if (!_nomme) _nomme = assureDossier(_dossier.path);
    if (!_nomme) return;
    _aOter
      ..forEach(_efface)
      ..clear();
  }

  static void _efface(File f) {
    try {
      f.deleteSync();
    } on FileSystemException {
      // À la prochaine ouverture.
    }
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
