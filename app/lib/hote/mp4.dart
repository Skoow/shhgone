import 'dart:math';
import 'dart:typed_data';

/// Un MP4 fait en mémoire, avec les images H.264 et le son AAC que le système a comprimés : aucun fichier, et ni date, ni
/// lieu, ni appareil. Que les boîtes permises par le moteur (`engine/messagerie/src/traces.rs`).
class Mp4 {
  final _octets = BytesBuilder(copy: false);
  _Piste? _image, _son;

  bool get muet => _son == null;
  bool get vide => _image == null || _image!.tailles.isEmpty;

  /// [reglage] : `avcC`, ou les unités d'Android, chacune après son départ. [droit] : degrés dont tourner l'image.
  void image(Uint8List reglage, {required int largeur, required int hauteur, int droit = 0}) {
    final brut = reglage[0] == 0;
    _image ??= _Piste(1, 90000, brut ? _avcC(unites(reglage)) : reglage, brut, largeur, hauteur, droit);
  }

  /// [reglage] : `AudioSpecificConfig`. Chaque morceau porte 1 024 échantillons.
  void son(Uint8List reglage, int hz) => _son ??= _Piste(2, hz, reglage, false, 0, 0, 0);

  /// Un morceau de l'image ou du [son], à l'instant [t] en microsecondes. Rien ne précède la première image.
  void ajoute(Uint8List o, int t, {required bool son, bool cle = false}) {
    final p = son ? _son : _image;
    if (p == null || (son ? vide || t < _image!.temps.first : p.tailles.isEmpty && !cle)) return;
    final x = p.brut ? _longueurs(unites(o)) : o;
    if (p.tailles.isNotEmpty && !son && t <= p.temps.last) t = p.temps.last + 1;
    p.ou.add(_octets.length);
    p.tailles.add(x.length);
    p.temps.add(t);
    p.cles.add(cle);
    _octets.add(x);
  }

  Duration get duree {
    if (vide) return Duration.zero;
    final t = _image!.temps, n = t.length;
    return Duration(microseconds: t.last - t.first + (n > 1 ? (t.last - t.first) ~/ (n - 1) : 33333));
  }

  Uint8List finis() {
    final pistes = [_image!, if (_son case final s? when s.tailles.isNotEmpty) s], fin = duree.inMilliseconds;
    final tete = _boite('ftyp', [...'isom'.codeUnits, 0, 0, 2, 0, ...'isomiso2avc1mp41'.codeUnits]);
    final corps = _octets.takeBytes(), debut = tete.length + 8;
    return (BytesBuilder(copy: false)
          ..add(tete)
          ..add(_u32([corps.length + 8]))
          ..add('mdat'.codeUnits)
          ..add(corps)
          ..add(
            _boite('moov', [
              // Vitesse et volume normaux, image droite, deux pistes au plus.
              ..._pleine('mvhd', [
                ..._u32([0, 0, 1000, fin, 0x10000, 0x1000000, 0, 0, ..._tourne(0, 0, 0), 0, 0, 0, 0, 0, 0, 3]),
              ]),
              for (final p in pistes) ...p.boite(debut, fin, pistes.first.temps.first),
            ]),
          ))
        .takeBytes();
  }
}

class _Piste {
  _Piste(this.n, this.hz, this.reglage, this.brut, this.largeur, this.hauteur, this.droit);
  final int n, hz, largeur, hauteur, droit;
  final Uint8List reglage;
  final bool brut;
  final ou = <int>[], tailles = <int>[], temps = <int>[], cles = <bool>[];

  bool get _son => n == 2;

  Uint8List boite(int debut, int fin, int origine) {
    final instants = [for (final t in temps) (t - temps.first) * hz ~/ 1000000], k = tailles.length;
    final durees = _son
        ? List.filled(k, 1024)
        : [for (var i = 1; i < k; i++) instants[i] - instants[i - 1], k > 1 ? instants.last ~/ (k - 1) : hz ~/ 30];
    final total = durees.fold(0, (a, b) => a + b), ms = total * 1000 ~/ hz, attend = (temps.first - origine) ~/ 1000;
    return _boite('trak', [
      ..._pleine('tkhd', [
        ..._u32([0, 0, n, 0, min(fin, attend + ms), 0, 0, 0, _son ? 0x1000000 : 0]),
        ..._u32(_tourne(droit, largeur, hauteur)),
        ..._u32([largeur << 16, hauteur << 16]),
      ], 3),
      // Le son qui commence après la première image attend son tour.
      if (attend > 0)
        ..._boite('edts', [
          ..._pleine('elst', _u32([2, attend, 0xFFFFFFFF, 0x10000, ms, 0, 0x10000])),
        ]),
      ..._boite('mdia', [
        // Langue : non dite.
        ..._pleine('mdhd', [
          ..._u32([0, 0, hz, total]),
          0x55, 0xC4, 0, 0, //
        ]),
        ..._pleine('hdlr', [
          0, 0, 0, 0, ...(_son ? 'soun' : 'vide').codeUnits, ...List.filled(13, 0), //
        ]),
        ..._boite('minf', [
          ...(_son ? _pleine('smhd', [0, 0, 0, 0]) : _pleine('vmhd', List.filled(8, 0), 1)),
          ..._boite('dinf', [
            ..._pleine('dref', [
              ..._u32([1]),
              ..._pleine('url ', const [], 1),
            ]),
          ]),
          ..._boite('stbl', [
            ..._pleine('stsd', [
              ..._u32([1]),
              ...(_son ? _mp4a() : _avc1()),
            ]),
            ..._pleine('stts', _suites(durees)),
            if (!_son)
              ..._pleine('stss', [
                ..._u32([cles.where((c) => c).length]),
                for (final (i, c) in cles.indexed)
                  if (c) ..._u32([i + 1]),
              ]),
            // Un morceau par entrée : l'image et le son restent entremêlés comme ils sont arrivés.
            ..._pleine('stsc', _u32([1, 1, 1, 1])),
            ..._pleine('stsz', _u32([0, k, ...tailles])),
            ..._pleine('stco', _u32([k, for (final o in ou) o + debut])),
          ]),
        ]),
      ]),
    ]);
  }

  static List<int> _suites(List<int> l) {
    final s = <int>[];
    for (final d in l) {
      if (s.isNotEmpty && s.last == d) {
        s[s.length - 2]++;
      } else {
        s.addAll([1, d]);
      }
    }
    return _u32([s.length ~/ 2, ...s]);
  }

  Uint8List _avc1() => _boite('avc1', [
    0, 0, 0, 0, 0, 0, 0, 1, ...List.filled(16, 0), ..._u16([largeur, hauteur]), //
    ..._u32([0x480000, 0x480000, 0]), 0, 1, ...List.filled(32, 0), 0, 24, 255, 255, ..._boite('avcC', reglage),
  ]);

  Uint8List _mp4a() => _boite('mp4a', [
    0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, ..._u16([reglage[1] >> 3 & 15, 16, 0, 0]), ..._u32([hz << 16]), //
    ..._pleine('esds', [
      3, 23 + reglage.length, 0, 0, 0, 4, 15 + reglage.length, 0x40, 0x15, ...List.filled(11, 0), //
      5, reglage.length, ...reglage, 6, 1, 2,
    ]),
  ]);
}

/// Les unités d'un flux H.264 où chacune suit un départ : 0, 0, 1.
List<Uint8List> unites(Uint8List o) {
  final l = <Uint8List>[];
  var debut = -1;
  for (var i = 0; i + 2 < o.length; i++) {
    if (o[i + 2] > 1) {
      i += 2;
    } else if (o[i] == 0 && o[i + 1] == 0 && o[i + 2] == 1) {
      if (debut >= 0) l.add(Uint8List.sublistView(o, debut, i > debut && o[i - 1] == 0 ? i - 1 : i));
      debut = i + 3;
      i += 2;
    }
  }
  if (debut >= 0) l.add(Uint8List.sublistView(o, debut));
  return l;
}

Uint8List _longueurs(List<Uint8List> l) {
  final b = BytesBuilder(copy: false);
  for (final u in l) {
    b
      ..add(_u32([u.length]))
      ..add(u);
  }
  return b.takeBytes();
}

Uint8List _avcC(List<Uint8List> l) {
  final s = l.firstWhere((u) => u[0] & 31 == 7), p = l.firstWhere((u) => u[0] & 31 == 8);
  return Uint8List.fromList([
    1, s[1], s[2], s[3], 0xFF, 0xE1, ..._u16([s.length]), ...s, 1, ..._u16([p.length]), ...p, //
    // Le profil High dit en plus ses couleurs : 4:2:0 sur 8 bits.
    if (s[1] >= 100) ...[0xFD, 0xF8, 0xF8, 0],
  ]);
}

/// Tourne de [droit] degrés une image de cette taille, et la ramène dans son cadre.
List<int> _tourne(int droit, int l, int h) {
  const un = 0x10000;
  final (a, b, c, d, x, y) = switch (droit) {
    90 => (0, un, -un, 0, h, 0),
    180 => (-un, 0, 0, -un, l, h),
    270 => (0, -un, un, 0, 0, l),
    _ => (un, 0, 0, un, 0, 0),
  };
  return [a, b, 0, c, d, 0, x << 16, y << 16, 0x40000000];
}

Uint8List _pleine(String nom, List<int> o, [int drapeaux = 0]) => _boite(nom, [
  ..._u32([drapeaux]),
  ...o,
]);

Uint8List _boite(String nom, List<int> o) => Uint8List.fromList([
  ..._u32([o.length + 8]),
  ...nom.codeUnits,
  ...o,
]);

Uint8List _u32(List<int> l) {
  final d = ByteData(4 * l.length);
  for (final (i, x) in l.indexed) {
    d.setUint32(4 * i, x);
  }
  return d.buffer.asUint8List();
}

List<int> _u16(List<int> l) => [
  for (final x in l) ...[x >> 8, x & 255],
];
