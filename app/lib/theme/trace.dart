import 'dart:ui';

/// Lit un tracé SVG (attribut `d`) : toutes les commandes, sauf T, qu'aucune de nos icônes n'emploie.
Path lisTrace(String d) {
  final p = Path(), l = _Lecteur(d);
  var x = 0.0, y = 0.0, dx = 0.0, dy = 0.0; // point courant, début du sous-tracé
  var cx = 0.0, cy = 0.0; // dernier point de contrôle, pour S
  var cmd = '';
  while (true) {
    final c = l.commande();
    if (c != null) {
      cmd = c;
    } else if (l.fini) {
      return p;
    } else if (cmd == 'M') {
      cmd = 'L';
    } else if (cmd == 'm') {
      cmd = 'l';
    }
    final rel = cmd == cmd.toLowerCase(), ox = rel ? x : 0.0, oy = rel ? y : 0.0;
    var courbe = false;
    switch (cmd.toUpperCase()) {
      case 'M':
        x = dx = ox + l.nombre();
        y = dy = oy + l.nombre();
        p.moveTo(x, y);
      case 'L':
        x = ox + l.nombre();
        y = oy + l.nombre();
        p.lineTo(x, y);
      case 'H':
        x = ox + l.nombre();
        p.lineTo(x, y);
      case 'V':
        y = oy + l.nombre();
        p.lineTo(x, y);
      case 'C' || 'S':
        final suite = cmd.toUpperCase() == 'S';
        final ax = suite ? 2 * x - cx : ox + l.nombre(), ay = suite ? 2 * y - cy : oy + l.nombre();
        cx = ox + l.nombre();
        cy = oy + l.nombre();
        x = ox + l.nombre();
        y = oy + l.nombre();
        p.cubicTo(ax, ay, cx, cy, x, y);
        courbe = true;
      case 'Q':
        final ax = ox + l.nombre(), ay = oy + l.nombre();
        x = ox + l.nombre();
        y = oy + l.nombre();
        p.quadraticBezierTo(ax, ay, x, y);
      case 'A':
        final rx = l.nombre(), ry = l.nombre(), rot = l.nombre(), grand = l.drapeau(), sens = l.drapeau();
        x = ox + l.nombre();
        y = oy + l.nombre();
        p.arcToPoint(Offset(x, y), radius: Radius.elliptical(rx, ry), rotation: rot, largeArc: grand, clockwise: sens);
      case 'Z':
        p.close();
        x = dx;
        y = dy;
      default:
        throw FormatException('commande SVG inconnue : $cmd', d);
    }
    if (!courbe) {
      cx = x;
      cy = y;
    }
  }
}

class _Lecteur {
  _Lecteur(this.s);
  final String s;
  int i = 0;
  static final _nombre = RegExp(r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?');

  void _passe() {
    while (i < s.length && ' ,\n\t'.contains(s[i])) {
      i++;
    }
  }

  bool get fini {
    _passe();
    return i >= s.length;
  }

  String? commande() {
    if (fini || !RegExp('[a-zA-Z]').hasMatch(s[i])) return null;
    return s[i++];
  }

  double nombre() {
    _passe();
    final m = _nombre.matchAsPrefix(s, i);
    if (m == null) throw FormatException('nombre attendu', s, i);
    i = m.end;
    return double.parse(m[0]!);
  }

  // Un drapeau d'arc est un seul chiffre, parfois collé au nombre suivant.
  bool drapeau() {
    _passe();
    return s[i++] == '1';
  }
}
