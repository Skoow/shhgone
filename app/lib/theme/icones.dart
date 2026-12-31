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

class _Pinceau extends CustomPainter {
  _Pinceau(this.nom, this.couleur);
  final String nom;
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    final p = Paint()..color = couleur;
    if (auTrait.contains(nom)) {
      p
        ..style = PaintingStyle.stroke
        ..strokeWidth = 14
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round;
    }
    z
      ..scale(t.width / 256)
      ..drawPath(_lus[nom] ??= _lis(nom), p);
  }

  @override
  bool shouldRepaint(_Pinceau o) => o.nom != nom || o.couleur != couleur;
}

final _s = lisTrace('M77 22H37.5a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47');

/// Le logo : un S et son point.
class Logo extends StatelessWidget {
  const Logo({super.key, required this.taille, required this.couleur, this.trait = 13, this.point});
  final double taille, trait;
  final Color couleur;
  final Color? point;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(taille), painter: _Logo(couleur, trait, point ?? couleur));
}

class _Logo extends CustomPainter {
  _Logo(this.couleur, this.trait, this.point);
  final Color couleur, point;
  final double trait;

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
    ..drawCircle(const Offset(23.5, 78), 7.5, Paint()..color = point);

  @override
  bool shouldRepaint(_Logo o) => o.couleur != couleur;
}
