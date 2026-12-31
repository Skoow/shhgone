import 'package:flutter/widgets.dart';

import 'trace.dart';
import 'traces.dart';

final _lus = <String, Path>{};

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
      ..drawPath(_lus[nom] ??= lisTrace(traces[nom]!), p);
  }

  @override
  bool shouldRepaint(_Pinceau o) => o.nom != nom || o.couleur != couleur;
}
