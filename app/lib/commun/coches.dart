import 'package:flutter/widgets.dart';

import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/trace.dart';

/// Envoyé : une coche. Reçu : deux. Vu : deux, vertes. Pas encore parti : une horloge. Pas parti : un point d'exclamation.
class Coches extends StatelessWidget {
  const Coches(this.etat, {super.key, this.couleur, this.vu, this.taille = 1});
  final EtatEnvoi etat;
  final Color? couleur, vu;
  final double taille;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final couleur = switch (etat) {
      EtatEnvoi.vu => vu ?? c.vu,
      EtatEnvoi.echec => this.couleur == null ? c.danger : const Color(0xFFFFA3B0),
      _ => this.couleur ?? c.gris,
    };
    return Semantics(
      label: const ['Pas encore envoyé', 'Envoyé', 'Reçu', 'Vu', 'Pas parti'][etat.index],
      child: CustomPaint(size: Size(etat == EtatEnvoi.envoye ? 11 : 20, 12) * taille, painter: _Trait(etat, couleur)),
    );
  }
}

class _Trait extends CustomPainter {
  _Trait(this.etat, this.couleur);
  final EtatEnvoi etat;
  final Color couleur;

  static Path _coche(double x) => lisTrace('M$x 6.6l2.9 3.2 5.5-7.4');

  @override
  void paint(Canvas z, Size t) {
    z.scale(t.height / 12);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = etat == EtatEnvoi.vu ? 2.2 : 1.9
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..color = couleur;
    switch (etat) {
      case EtatEnvoi.attente:
        z
          ..drawCircle(const Offset(9.5, 6), 5, p)
          ..drawPath(lisTrace('M9.5 3v3.2l2 1.2'), p);
      case EtatEnvoi.echec:
        z
          ..drawCircle(const Offset(9.5, 6), 5, p)
          ..drawPath(lisTrace('M9.5 3.2v3.4M9.5 8.8v.1'), p);
      case EtatEnvoi.envoye:
        z.drawPath(_coche(1.2), p);
      case EtatEnvoi.recu || EtatEnvoi.vu:
        z
          ..drawPath(_coche(1.2), p)
          ..drawPath(_coche(10.2), p);
    }
  }

  @override
  bool shouldRepaint(_Trait o) => o.etat != etat || o.couleur != couleur;
}
