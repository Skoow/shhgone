import 'package:flutter/widgets.dart';

/// Le tour d'un cadre arrondi : part du haut à gauche et suit une montre. [b] : la moitié du trait.
Path tour(Size t, double b, double r) {
  final a = Radius.circular(r), w = t.width - b, h = t.height - b;
  return Path()
    ..moveTo(b + r, b)
    ..lineTo(w - r, b)
    ..arcToPoint(Offset(w, b + r), radius: a)
    ..lineTo(w, h - r)
    ..arcToPoint(Offset(w - r, h), radius: a)
    ..lineTo(b + r, h)
    ..arcToPoint(Offset(b, h - r), radius: a)
    ..lineTo(b, b + r)
    ..arcToPoint(Offset(b + r, b), radius: a);
}

/// Le contour qui se vide avec le temps, et qui rougit : ce qui reste avant l'effacement.
class ContourTemps extends CustomPainter {
  ContourTemps(this.part, this.couleur, {this.trait = 1.2, this.rayon = 10.4, this.change = true, this.opacite = 1});

  /// La part qui reste, de 1 à 0.
  final double part, trait, rayon, opacite;
  final Color couleur;

  /// Vire au rose, à l'orange puis au rouge ; sinon garde sa couleur.
  final bool change;

  static const _etapes = [
    (.35, Color(0xFFFF9DBD)),
    (.55, Color(0xFFFFA033)),
    (.75, Color(0xFFFF6A13)),
    (.9, Color(0xFFFF3B30)),
  ];

  Color _teinte(double p) {
    var (avant, c) = (.12, couleur);
    if (p <= avant) return c;
    for (final (q, d) in _etapes) {
      if (p < q) return Color.lerp(c, d, (p - avant) / (q - avant))!;
      (avant, c) = (q, d);
    }
    return c;
  }

  @override
  void paint(Canvas z, Size t) {
    final p = 1 - part.clamp(0.0, 1.0), b = trait / 2, r = rayon.clamp(0.0, t.height / 2 - b);
    if (p >= 1) return;
    final c = tour(t, b, r);
    final m = c.computeMetrics().first;
    z.drawPath(
      m.extractPath(m.length * p, m.length),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeWidth = change && p > .75 ? trait * (1 + .5 * ((p - .75) / .15).clamp(0, 1)) : trait
        ..color = (change ? _teinte(p) : couleur).withValues(alpha: couleur.a * opacite),
    );
  }

  @override
  bool shouldRepaint(ContourTemps o) => o.part != part || o.couleur != couleur || o.opacite != opacite;
}
