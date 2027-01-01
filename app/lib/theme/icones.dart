import 'dart:ui' show PointMode;

import 'package:flutter/widgets.dart';

import 'trace.dart';
import 'traces.dart';

final _lus = <String, Path>{};

Path _lis(String nom) =>
    lisTrace(traces[nom]!)..fillType = percees.contains(nom) ? PathFillType.evenOdd : PathFillType.nonZero;

/// Une icône de la maquette. Un nom fini par `!` est la forme pleine.
class Ic extends StatelessWidget {
  const Ic(this.nom, {super.key, this.taille = 24, this.couleur});
  final String nom;
  final double taille;
  final Color? couleur;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size.square(taille),
    painter: _Pinceau(nom, couleur ?? DefaultTextStyle.of(context).style.color!),
  );
}

/// Deux tons : la forme pleine, très claire, sous son trait.
class Duo extends StatelessWidget {
  const Duo(this.nom, {super.key, this.taille = 44, required this.couleur});
  final String nom;
  final double taille;
  final Color couleur;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size.square(taille),
    painter: traces.containsKey('$nom!') ? _Pinceau('$nom!', couleur.withValues(alpha: couleur.a * .2)) : null,
    foregroundPainter: _Pinceau(nom, couleur),
  );
}

class _Pinceau extends CustomPainter {
  _Pinceau(this.nom, this.couleur);
  final String nom;
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    z
      ..scale(t.width / 256)
      ..drawPath(_lus[nom] ??= _lis(nom), Paint()..color = couleur);
    for (final (large, d) in traits[nom] ?? const <(double, String)>[]) {
      z.drawPath(
        _lus[d] ??= lisTrace(d),
        Paint()
          ..color = couleur
          ..style = PaintingStyle.stroke
          ..strokeWidth = large
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
  }

  @override
  bool shouldRepaint(_Pinceau o) => o.nom != nom || o.couleur != couleur;
}

/// Un œil dont la pupille est un 1 : à voir ou à écouter une seule fois.
class Oeil1 extends StatelessWidget {
  const Oeil1({super.key, this.taille = 24, required this.couleur});
  final double taille;
  final Color couleur;

  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.square(taille), painter: _Oeil1(couleur));
}

final _oeil = lisTrace('M1.5 12C4 7.2 7.7 4.8 12 4.8S20 7.2 22.5 12C20 16.8 16.3 19.2 12 19.2S4 16.8 1.5 12Z');
final _un = lisTrace('M10.2 10L12.6 8.3V15.7');

class _Oeil1 extends CustomPainter {
  _Oeil1(this.couleur);
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    Paint trait(double l) => Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = l
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..color = couleur;
    z
      ..scale(t.width / 24)
      ..drawPath(_oeil, trait(1.9))
      ..drawPath(_un, trait(2.5));
  }

  @override
  bool shouldRepaint(_Oeil1 o) => o.couleur != couleur;
}

final _s = lisTrace('M77 22H37.5a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47');

class Logo extends StatelessWidget {
  const Logo({super.key, required this.taille, required this.couleur, this.trait = 13, this.point, this.rayon = 7.5});
  final double taille, trait, rayon;
  final Color couleur;
  final Color? point;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(taille), painter: _Logo(couleur, trait, point ?? couleur, rayon));
}

class _Logo extends CustomPainter {
  _Logo(this.couleur, this.trait, this.point, this.rayon);
  final Color couleur, point;
  final double trait, rayon;

  @override
  void paint(Canvas z, Size t) => z
    ..scale(t.width / 100)
    ..drawPath(
      _s,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = trait
        ..strokeCap = StrokeCap.round
        ..color = couleur,
    )
    ..drawCircle(const Offset(23.5, 78), rayon, Paint()..color = point);

  @override
  bool shouldRepaint(_Logo o) => o.couleur != couleur || o.point != point || o.trait != trait || o.rayon != rayon;
}

/// Le logo en points, de plus en plus fins vers le bas.
class LogoPoints extends CustomPainter {
  const LogoPoints(this.couleur);
  final Color couleur;

  static const _pas = 2.5, _haut = 15.5;

  /// Par ligne, les points de la trame que le trait du logo recouvre.
  static final List<(double, List<Offset>)> _lignes = () {
    final m = _s.computeMetrics().single;
    final trace = [for (var d = 0.0; d <= m.length; d += .5) m.getTangentForOffset(d)!.position];
    bool dedans(Offset p) =>
        (p - const Offset(23.5, 78)).distance <= 7.5 || trace.any((q) => (p - q).distanceSquared <= 49);
    return [
      for (var y = _haut; y <= 86; y += _pas)
        (
          y,
          [
            for (var x = 15.0; x <= 85; x += _pas)
              if (dedans(Offset(x, y))) Offset(x, y),
          ],
        ),
    ];
  }();

  @override
  void paint(Canvas z, Size t) {
    z
      ..scale(t.width / 80)
      ..translate(-10, -10);
    for (final (y, l) in _lignes) {
      z.drawPoints(
        PointMode.points,
        l,
        Paint()
          ..strokeCap = StrokeCap.round
          ..strokeWidth = 1.83 - (y - _haut) * .00875
          ..color = couleur.withValues(alpha: couleur.a * (.94 - (y - _haut) * .0075)),
      );
    }
  }

  @override
  bool shouldRepaint(LogoPoints o) => o.couleur != couleur;
}
