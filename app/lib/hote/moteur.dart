import 'dart:convert';
import 'dart:ffi';
import 'dart:io';
import 'dart:typed_data';

typedef Action = Map<String, Object?>;

/// Une réponse du moteur : ses actions, dans l'ordre, et les octets qu'elles désignent par leur rang.
typedef Actions = (List<Action>, List<Uint8List>);

final _systeme = DynamicLibrary.process();
final _reserve = _systeme.lookupFunction<Pointer<Uint8> Function(Size), Pointer<Uint8> Function(int)>('malloc');
final _rend = _systeme.lookupFunction<Void Function(Pointer<Uint8>), void Function(Pointer<Uint8>)>('free');

/// La liaison C du moteur (`engine/pont`). À n'appeler que depuis l'isolat de l'hôte.
class Moteur {
  /// [chemin] : la bibliothèque, pour les essais ; dans l'app, elle vient avec elle.
  Moteur({String? chemin}) : this._(_ouvre(chemin));
  Moteur._(DynamicLibrary l)
    : _ouvrir = l.lookupFunction<Uint64 Function(), int Function()>('shh_ouvrir'),
      _traiter = l
          .lookupFunction<
            Pointer<Uint8> Function(Uint64, Pointer<Uint8>, Size),
            Pointer<Uint8> Function(int, Pointer<Uint8>, int)
          >('shh_traiter'),
      _liberer = l.lookupFunction<Void Function(Pointer<Uint8>), void Function(Pointer<Uint8>)>('shh_liberer'),
      _fermer = l.lookupFunction<Void Function(Uint64), void Function(int)>('shh_fermer') {
    _tete = _ouvrir();
  }

  static DynamicLibrary _ouvre(String? chemin) => switch (Abi.current()) {
    _ when chemin != null => DynamicLibrary.open(chemin),
    Abi.iosArm64 || Abi.iosX64 => DynamicLibrary.process(),
    _ => DynamicLibrary.open('libshhdrop_pont.so'),
  };

  final int Function() _ouvrir;
  final Pointer<Uint8> Function(int, Pointer<Uint8>, int) _traiter;
  final void Function(Pointer<Uint8>) _liberer;
  final void Function(int) _fermer;
  var _tete = 0;

  /// Rien : événement refusé, ou tête perdue.
  Actions? traite(Action e, [List<Uint8List> morceaux = const []]) {
    final json = utf8.encode(jsonEncode(e));
    final n = [json, ...morceaux].fold(0, (s, b) => s + 4 + b.length);
    final p = _reserve(n);
    if (p == nullptr) return null;
    final o = p.asTypedList(n), vue = ByteData.sublistView(o);
    Pointer<Uint8> r;
    try {
      var i = 0;
      for (final b in [json, ...morceaux]) {
        vue.setUint32(i, b.length, Endian.little);
        o.setAll(i + 4, b);
        i += 4 + b.length;
      }
      r = _traiter(_tete, p, n);
    } finally {
      o.fillRange(0, n, 0);
      _rend(p);
    }
    if (r == nullptr) return null;
    try {
      return _lis(r.asTypedList(4 + _taille(r.asTypedList(4), 0)).sublist(4));
    } finally {
      _liberer(r);
    }
  }

  static int _taille(Uint8List o, int i) => ByteData.sublistView(o).getUint32(i, Endian.little);

  static Actions _lis(Uint8List o) {
    final blocs = <Uint8List>[];
    for (var i = 0; i < o.length; i += 4 + blocs.last.length) {
      blocs.add(Uint8List.sublistView(o, i + 4, i + 4 + _taille(o, i)));
    }
    final l = jsonDecode(utf8.decode(blocs.first)) as List;
    return (l.cast<Action>(), blocs.sublist(1));
  }

  void ferme() {
    _fermer(_tete);
    _tete = 0;
  }

  /// Une tête neuve à la place de celle-ci.
  void renait() {
    ferme();
    _tete = _ouvrir();
  }
}

final class _Instant extends Struct {
  @Long()
  external int s;
  @Long()
  external int ns;
}

final _heure = _systeme.lookupFunction<Int Function(Int, Pointer<_Instant>), int Function(int, Pointer<_Instant>)>(
  'clock_gettime',
);

/// Millisecondes depuis le démarrage du téléphone, veille comprise : `CLOCK_BOOTTIME` (celle
/// d'`elapsedRealtime`) ; sur iOS, `CLOCK_MONOTONIC_RAW` (celle de `mach_continuous_time`).
int horloge() {
  final p = _reserve(sizeOf<_Instant>()).cast<_Instant>();
  try {
    final ios = Abi.current() == Abi.iosArm64 || Abi.current() == Abi.iosX64;
    if (_heure(ios ? 4 : 7, p) != 0) throw StateError('horloge');
    return p.ref.s * 1000 + p.ref.ns ~/ 1000000;
  } finally {
    _rend(p.cast());
  }
}

final _ouvreC = _systeme.lookupFunction<Int Function(Pointer<Uint8>, Int), int Function(Pointer<Uint8>, int)>('open');
final _assureC = _systeme.lookupFunction<Int Function(Int), int Function(int)>('fsync');
final _reglageC = _systeme.lookupFunction<Int Function(Int, Int), int Function(int, int)>('fcntl');
final _fermeC = _systeme.lookupFunction<Int Function(Int), int Function(int)>('close');

/// Assure les noms d'un dossier, que `dart:io` ne sait pas assurer : un fichier renommé l'est alors aussi
/// après une coupure. Sur iPhone, `fsync` laisse le disque écrire dans le désordre ; `F_FULLFSYNC` (51) non, pour tout ce
/// qui précède. Faux : refusé.
bool assureDossier(String chemin) {
  final o = utf8.encode(chemin), p = _reserve(o.length + 1);
  try {
    p.asTypedList(o.length + 1)
      ..setAll(0, o)
      ..[o.length] = 0;
    final f = _ouvreC(p, 0);
    if (f < 0) return false;
    final ok = Platform.isIOS && _reglageC(f, 51) == 0 || _assureC(f) == 0;
    _fermeC(f);
    return ok;
  } finally {
    _rend(p);
  }
}
