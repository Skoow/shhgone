import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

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
    final e = t.getUint16(0) == 0x4949 ? Endian.little : Endian.big, table = t.getUint32(4, e);
    for (var k = 0; k < t.getUint16(table, e); k++) {
      final a = table + 2 + 12 * k;
      if (t.getUint16(a, e) != 0x112) continue;
      final s = t.getUint16(a + 8, e);
      return s >= 1 && s <= 8 ? s : null;
    }
  } on RangeError {
    // Abîmé : l'image se montre telle quelle.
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

/// Remplace dans la vidéo [f], une copie à nous, ce qui ne sert ni à l'image ni au son par des zéros de même taille :
/// rien ne se déplace. Lève [FormatException] si sa table ne se lit pas.
void videoSobre(File f) {
  final r = f.openSync(mode: FileMode.append);
  try {
    final taille = r.lengthSync();
    var i = 0, table = false;
    while (i < taille) {
      final b = _boite((a, n) => _lis(r, a, n), i, taille);
      if (b.nom == 'moov') {
        if (b.fin - i > 64 << 20) throw const FormatException('mp4');
        final o = _lis(r, i, b.fin - i);
        for (final (de, n) in _nettoie(o)) {
          if (de + n > taille) throw const FormatException('mp4');
          _vide(r, de, n);
        }
        r
          ..setPositionSync(i)
          ..writeFromSync(o);
        table = true;
      } else if (b.nom != 'ftyp' && b.nom != 'mdat') {
        r
          ..setPositionSync(i + 4)
          ..writeFromSync('free'.codeUnits);
        _vide(r, b.corps, b.fin - b.corps);
      }
      i = b.fin;
    }
    if (!table) throw const FormatException('mp4');
  } on RangeError {
    throw const FormatException('mp4');
  } finally {
    r.closeSync();
  }
}

typedef _Boite = ({String nom, int debut, int corps, int fin});

_Boite _boite(Uint8List Function(int, int) lis, int i, int fin) {
  if (i + 8 > fin) throw const FormatException('mp4');
  final t = ByteData.sublistView(lis(i, 8));
  var corps = i + 8, n = t.getUint32(0);
  if (n == 1) {
    if (i + 16 > fin) throw const FormatException('mp4');
    n = ByteData.sublistView(lis(i + 8, 8)).getUint64(0);
    corps = i + 16;
  }
  if (n == 0) n = fin - i;
  if (n < corps - i || n > fin - i) throw const FormatException('mp4');
  return (nom: String.fromCharCodes(lis(i + 4, 4)), debut: i, corps: corps, fin: i + n);
}

Uint8List _lis(RandomAccessFile r, int de, int n) {
  r.setPositionSync(de);
  return r.readSync(n);
}

void _vide(RandomAccessFile r, int de, int n) {
  r.setPositionSync(de);
  final zeros = Uint8List(min(n, 1 << 16));
  for (; n > 0; n -= zeros.length) {
    r.writeFromSync(zeros, 0, min(n, zeros.length));
  }
}

/// Vide dans [o], une boîte `moov` entière, tout ce qui n'est pas permis ; rend les endroits du fichier, et leur taille, où
/// une piste de données gardait les siennes.
List<(int, int)> _nettoie(Uint8List o) {
  final ailleurs = <(int, int)>[];
  Uint8List lis(int a, int n) => Uint8List.sublistView(o, a, a + n);
  Iterable<_Boite> dans(_Boite b) sync* {
    for (var i = b.corps; i < b.fin;) {
      final x = _boite(lis, i, b.fin);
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

  visite(_boite(lis, 0, o.length));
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
