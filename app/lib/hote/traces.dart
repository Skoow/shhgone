import 'dart:convert';
import 'dart:isolate';
import 'dart:math';
import 'dart:typed_data';

import '../modele/modele.dart' show Situe;

/// Ôte d'une photo ou d'une vidéo ce qu'elle dit d'elle-même : lieu, appareil, date, aperçu. L'image et le son ne
/// changent pas, et gardent leur sens. Le moteur vérifie ensuite (`engine/messagerie/src/traces.rs`).

bool estJpeg(Uint8List o) => o.length > 3 && o[0] == 0xff && o[1] == 0xd8 && o[2] == 0xff;

/// Lève [FormatException] si [o] n'est pas un JPEG entier.
Uint8List photoSobre(Uint8List o) {
  if (!estJpeg(o)) throw const FormatException('jpeg');
  final parts = BytesBuilder(copy: false), d = ByteData.sublistView(o);
  var sens = 1, i = 2;
  int lis(int a) => a < o.length ? o[a] : throw const FormatException('jpeg');
  bool commence(int a, String s) => s.codeUnits.indexed.every((x) => lis(a + x.$1) == x.$2);
  while (true) {
    if (lis(i) != 0xff) throw const FormatException('jpeg');
    final m = lis(i + 1);
    if (m == 0xff) {
      i++;
      continue;
    }
    // Ce qui suit la fin, comme une seconde image, ne part pas.
    if (m == 0xd9) break;
    lis(i + 3);
    final n = d.getUint16(i + 2), corps = i + 4;
    var fin = i + 2 + n;
    if (n < 2 || fin > o.length) throw const FormatException('jpeg');
    final garde = switch (m) {
      0xda || 0xdb || 0xdd || >= 0xc0 && <= 0xcf => true,
      0xe0 => n == 16 && commence(corps, 'JFIF\u0000'),
      0xe2 => commence(corps, 'ICC_PROFILE\u0000'),
      // Sans elle, les couleurs d'une image d'Adobe seraient fausses.
      0xee => n == 14 && commence(corps, 'Adobe'),
      _ => false,
    };
    if (m == 0xe1 && n > 8 && commence(corps, 'Exif\u0000\u0000')) {
      sens = _sens(ByteData.sublistView(o, corps + 6, fin)) ?? sens;
    }
    if (m == 0xda) {
      while (lis(fin) != 0xff || lis(fin + 1) == 0 || (o[fin + 1] >= 0xd0 && o[fin + 1] <= 0xd7)) {
        fin++;
      }
    }
    if (garde) parts.add(Uint8List.sublistView(o, i, fin));
    i = fin;
  }
  return (BytesBuilder(copy: false)
        ..add(const [0xff, 0xd8])
        ..add(sens == 1 ? const [] : _exifSens(sens))
        ..add(parts.takeBytes())
        ..add(const [0xff, 0xd9]))
      .takeBytes();
}

/// Le sens de l'image, de 1 à 8 ; rien s'il ne se lit pas.
int? _sens(ByteData t) {
  try {
    final e = _ordre(t), c = _champ(t, e, t.getUint32(4, e), 0x112), s = c == null ? 0 : t.getUint16(c, e);
    return s >= 1 && s <= 8 ? s : null;
  } on RangeError {
    // Abîmé : l'image se montre telle quelle.
    return null;
  }
}

Endian _ordre(ByteData t) => t.getUint16(0) == 0x4949 ? Endian.little : Endian.big;

/// Où est la valeur de l'étiquette [quoi] dans cette [table].
int? _champ(ByteData t, Endian e, int table, int quoi) {
  for (var k = 0; k < t.getUint16(table, e); k++) {
    final a = table + 2 + 12 * k;
    if (t.getUint16(a, e) == quoi) return a + 8;
  }
  return null;
}

/// Exif réduit à une étiquette, le sens.
List<int> _exifSens(int s) => [
  0xff, 0xe1, 0, 34, ...'Exif\u0000\u0000MM\u0000*'.codeUnits, 0, 0, 0, 8, //
  0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, s, 0, 0, 0, 0, 0, 0,
];

const _permises = {
  'moov': {'mvhd', 'trak', 'iods'},
  'trak': {'tkhd', 'edts', 'mdia'},
  'mdia': {'mdhd', 'hdlr', 'minf'},
  'minf': {'vmhd', 'smhd', 'hdlr', 'dinf', 'stbl'},
  'stbl': {
    'stsd', 'stts', 'ctts', 'cslg', 'stss', 'sdtp', 'stsc', 'stsz', 'stz2', 'stco', 'co64', 'sgpd', 'sbgp', //
  },
};

/// Lit [n] octets d'un fichier, depuis [de].
typedef Lit = Future<Uint8List> Function(int de, int n);

/// Ce que dit le fichier s'il porte un lieu ; rien pour un autre genre de fichier, ou s'il ne se lit pas.
Future<Situe?> situe(Lit lis, int taille) async {
  try {
    final tete = await lis(0, min(12, taille)), d = ByteData.sublistView(tete);
    final sorte = latin1.decode(tete.sublist(4, 8)), marque = latin1.decode(tete.sublist(8));
    final heif = sorte == 'ftyp' && const {'heic', 'heix', 'heim', 'heis', 'mif1', 'msf1', 'avif'}.contains(marque);
    final image =
        heif ||
        estJpeg(tete) ||
        const {0x89504e47, 0x4d4d002a, 0x49492a00}.contains(d.getUint32(0)) ||
        d.getUint32(0) == 0x52494646 && marque == 'WEBP';
    if (image) {
      final o = await lis(0, min(taille, 128 << 20));
      return await Isolate.run(() => _photoSituee(o)) ? Situe.photo : null;
    }
    if (!const {'ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'}.contains(sorte)) return null;
    await for (final b in _boites(lis, taille)) {
      if (b.nom == 'moov') return _filmSitue(await _table(lis, b)) ? Situe.film : null;
    }
  } on FormatException {
    // Pas un film.
  } on RangeError {
    // Trop court.
  }
  return null;
}

/// Un Exif, où qu'il soit dans le fichier, ou le texte qui le double.
bool _photoSituee(Uint8List o) {
  for (var i = 0; i + 8 <= o.length; i++) {
    final a = o[i];
    if ((a == 0x4d && o[i + 1] == a && o[i + 2] == 0 && o[i + 3] == 0x2a ||
            a == 0x49 && o[i + 1] == a && o[i + 2] == 0x2a && o[i + 3] == 0) &&
        _gps(ByteData.sublistView(o, i))) {
      return true;
    }
    if (a == 0x47 && _est(o, i, 'GPSLatitude')) return true;
  }
  return false;
}

/// Une latitude ou une longitude ; toutes deux nulles, l'appareil ne savait pas où il était.
bool _gps(ByteData t) {
  try {
    final e = _ordre(t), la = _champ(t, e, t.getUint32(4, e), 0x8825);
    if (la == null) return false;
    for (final quoi in const [2, 4]) {
      final c = _champ(t, e, t.getUint32(la, e), quoi);
      if (c == null) continue;
      for (var k = 0; k < 3; k++) {
        if (t.getUint32(t.getUint32(c, e) + 8 * k, e) != 0) return true;
      }
    }
  } on RangeError {
    // Pas un Exif.
  }
  return false;
}

bool _filmSitue(Uint8List o) {
  for (var i = 0; i < o.length; i++) {
    if (switch (o[i]) {
      0xa9 => _est(o, i, '\u00A9xyz'),
      0x6c => _est(o, i, 'loci') || _est(o, i, 'location.ISO6709'),
      0x67 => _est(o, i, 'gpmd'),
      0x63 => _est(o, i, 'camm'),
      _ => false,
    }) {
      return true;
    }
  }
  return false;
}

bool _est(Uint8List o, int i, String s) {
  if (i + s.length > o.length) return false;
  for (var k = 0; k < s.length; k++) {
    if (o[i + k] != s.codeUnitAt(k)) return false;
  }
  return true;
}

/// Une vidéo lue sans son lieu ni son appareil : ce qui ne sert ni à l'image ni au son y devient des zéros, de même
/// taille. Rien n'est copié, rien ne se déplace.
class FilmSobre {
  FilmSobre._(this._mis);

  /// Lève [FormatException] si sa table ne se lit pas.
  static Future<FilmSobre> de(Lit lis, int taille) async {
    final mis = <(int, int, Uint8List?)>[];
    var table = false;
    await for (final b in _boites(lis, taille)) {
      if (b.nom == 'moov') {
        final o = Uint8List.fromList(await _table(lis, b));
        for (final (de, n) in _nettoie(o)) {
          if (de + n > taille) throw const FormatException('mp4');
          mis.add((de, de + n, null));
        }
        mis.add((b.debut, b.fin, o));
        table = true;
      } else if (b.nom != 'ftyp' && b.nom != 'mdat') {
        mis
          ..add((b.debut + 4, b.debut + 8, ascii.encode('free')))
          ..add((b.corps, b.fin, null));
      }
    }
    if (!table) throw const FormatException('mp4');
    return FilmSobre._(mis);
  }

  final List<(int, int, Uint8List?)> _mis;

  /// Les octets [o] du fichier, lus depuis [de].
  Uint8List passe(int de, Uint8List o) {
    final r = Uint8List.fromList(o);
    for (final (debut, fin, par) in _mis) {
      final a = max(debut, de), b = min(fin, de + r.length);
      if (a >= b) continue;
      par == null ? r.fillRange(a - de, b - de, 0) : r.setRange(a - de, b - de, par, a - debut);
    }
    return r;
  }
}

typedef _Boite = ({String nom, int debut, int corps, int fin});

Stream<_Boite> _boites(Lit lis, int taille) async* {
  for (var i = 0; i < taille;) {
    final b = _boite(await lis(i, min(16, taille - i)), i, taille);
    yield b;
    i = b.fin;
  }
}

Future<Uint8List> _table(Lit lis, _Boite b) async {
  final n = b.fin - b.debut;
  if (n > 64 << 20) throw const FormatException('mp4');
  final o = await lis(b.debut, n);
  return o.length == n ? o : throw const FormatException('mp4');
}

/// La boîte placée en [i], qui commence par [o], dans un tout qui s'arrête à [fin].
_Boite _boite(Uint8List o, int i, int fin) {
  if (o.length < 8) throw const FormatException('mp4');
  final t = ByteData.sublistView(o);
  var corps = i + 8, n = t.getUint32(0);
  if (n == 1) {
    if (o.length < 16) throw const FormatException('mp4');
    n = t.getUint64(8);
    corps = i + 16;
  }
  if (n == 0) n = fin - i;
  if (n < corps - i || n > fin - i) throw const FormatException('mp4');
  return (nom: latin1.decode(Uint8List.sublistView(o, 4, 8)), debut: i, corps: corps, fin: i + n);
}

/// Vide dans [o], une boîte `moov` entière, tout ce qui n'est pas permis ; rend les endroits du fichier, et leur taille, où
/// une piste de données gardait les siennes.
List<(int, int)> _nettoie(Uint8List o) {
  final ailleurs = <(int, int)>[];
  Iterable<_Boite> dans(_Boite b) sync* {
    for (var i = b.corps; i < b.fin;) {
      final x = _boite(Uint8List.sublistView(o, i, b.fin), i, b.fin);
      yield x;
      i = x.fin;
    }
  }

  _Boite? sous(_Boite b, List<String> chemin) {
    _Boite? x = b;
    for (final nom in chemin) {
      x = x == null ? null : dans(x).where((y) => y.nom == nom).firstOrNull;
    }
    return x;
  }

  String sorte(_Boite piste) {
    final h = sous(piste, const ['mdia', 'hdlr']);
    return h == null || h.fin < h.corps + 12 ? '' : String.fromCharCodes(o, h.corps + 8, h.corps + 12);
  }

  void visite(_Boite b) {
    for (final x in dans(b).toList()) {
      final donnees = x.nom == 'trak' && !const {'vide', 'soun'}.contains(sorte(x));
      if (donnees) {
        if (sous(x, const ['mdia', 'minf', 'stbl']) case final t?) {
          ailleurs.addAll(_morceaux(o, {for (final y in dans(t)) y.nom: y}));
        }
      }
      if (donnees || !_permises[b.nom]!.contains(x.nom)) {
        o
          ..setAll(x.debut + 4, 'free'.codeUnits)
          ..fillRange(x.corps, x.fin, 0);
      } else if (_permises.containsKey(x.nom)) {
        visite(x);
      }
    }
  }

  visite(_boite(o, 0, o.length));
  return ailleurs;
}

/// Où une piste range ses données, d'après ses tables [t] dans [o].
List<(int, int)> _morceaux(Uint8List o, Map<String, _Boite> t) {
  ByteData? table(String nom) => t[nom] == null ? null : ByteData.sublistView(o, t[nom]!.corps, t[nom]!.fin);
  final tailles = table('stsz'), groupes = table('stsc'), loin = table('co64'), ou = loin ?? table('stco');
  if (tailles == null || groupes == null || ou == null) return const [];
  final l = <(int, int)>[], une = tailles.getUint32(4);
  var n = 0, g = 0;
  for (var k = 0; k < ou.getUint32(4); k++) {
    while (g + 1 < groupes.getUint32(4) && groupes.getUint32(8 + 12 * (g + 1)) <= k + 1) {
      g++;
    }
    var taille = 0;
    for (var j = groupes.getUint32(12 + 12 * g); j > 0; j--) {
      taille += une == 0 ? tailles.getUint32(12 + 4 * n++) : une;
    }
    l.add((loin == null ? ou.getUint32(8 + 4 * k) : ou.getUint64(8 + 8 * k), taille));
  }
  return l;
}
