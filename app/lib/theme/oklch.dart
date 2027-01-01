import 'dart:math';
import 'dart:ui';

/// Couleur OKLCH (clarté 0 à 1, chroma, teinte en degrés) vers sRGB, comme dans la maquette.
Color oklch(double l, double c, double h, [double alpha = 1]) {
  final r = h * pi / 180, a = c * cos(r), b = c * sin(r);
  final x = pow(l + .3963377774 * a + .2158037573 * b, 3);
  final y = pow(l - .1055613458 * a - .0638541728 * b, 3);
  final z = pow(l - .0894841775 * a - 1.291485548 * b, 3);
  double canal(num v) => (v <= .0031308 ? 12.92 * v : 1.055 * pow(v, 1 / 2.4) - .055).clamp(0, 1).toDouble();
  return Color.from(
    alpha: alpha,
    red: canal(4.0767416621 * x - 3.3077115913 * y + .2309699292 * z),
    green: canal(-1.2684380046 * x + 2.6097574011 * y - .3413193965 * z),
    blue: canal(-.0041960863 * x - .7034186147 * y + 1.707614701 * z),
  );
}

/// `part` de [a] dans [b].
Color melange(Color a, Color b, double part) => Color.lerp(b, a, part)!;

/// Clarté, chroma et teinte d'une couleur sRGB.
(double, double, double) versOklch(Color x) {
  double lin(double v) => v <= .04045 ? v / 12.92 : pow((v + .055) / 1.055, 2.4).toDouble();
  double racine(double v) => pow(v, 1 / 3).toDouble();
  final r = lin(x.r), g = lin(x.g), b = lin(x.b);
  final l = racine(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  final m = racine(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  final s = racine(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  final a = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
  final e = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return (
    .2104542553 * l + .793617785 * m - .0040720468 * s,
    sqrt(a * a + e * e),
    (atan2(e, a) * 180 / pi + 360) % 360,
  );
}

/// La même couleur, plus claire ou plus sombre de [d].
Color eclaire(Color x, double d) {
  final (l, c, h) = versOklch(x);
  return oklch((l + d).clamp(0, 1), c, h);
}

double contraste(Color a, Color b) {
  final m = a.computeLuminance() + .05, n = b.computeLuminance() + .05;
  return max(m, n) / min(m, n);
}

/// La couleur la plus proche de [x] qui se lit sur [fond].
Color lisible(Color x, Color fond, [double mini = 4.5]) {
  final pas = fond.computeLuminance() < .179 ? .03 : -.03;
  for (var i = 0; i < 30 && contraste(x, fond) < mini; i++) {
    x = eclaire(x, pas);
  }
  return x;
}

Color encreSur(Color fond, [double mini = 4.5]) =>
    Color(contraste(fond, const Color(0xFFFFFFFF)) >= mini ? 0xFFFFFFFF : 0xFF231A05);
