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
