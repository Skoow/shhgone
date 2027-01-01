import 'package:flutter/widgets.dart';

import 'composants.dart';

/// Ce qui s'efface : balayé du côté opposé vers le sien (520 ms), puis replié (300 ms) pour que le reste se rapproche.
class Efface extends StatelessWidget {
  const Efface(this.avance, {super.key, required this.sens, this.axe = Axis.vertical, required this.child});

  static const duree = Duration(milliseconds: 820);

  /// De 0 à 1.
  final double avance;

  /// 1 : vers la droite ; -1 : vers la gauche.
  final double sens;

  /// Celui de la liste, où la place se referme.
  final Axis axe;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    const balaye = .634;
    final p = (avance / balaye).clamp(0.0, 1.0), reste = vite.transform(((1 - avance) / (1 - balaye)).clamp(0.0, 1.0));
    final haut = axe == Axis.vertical;
    return ClipRect(
      child: Align(
        alignment: haut ? Alignment.topCenter : Alignment.centerLeft,
        heightFactor: haut ? reste : null,
        widthFactor: haut ? null : reste,
        child: Transform.translate(
          offset: Offset(34 * sens * p, 0),
          child: ShaderMask(
            blendMode: BlendMode.dstIn,
            shaderCallback: (r) => LinearGradient(
              begin: Alignment(-sens, 0),
              end: Alignment(sens, 0),
              colors: const [Color(0x00000000), Color(0xFF000000)],
              stops: [(p * 1.4 - .4).clamp(0, 1), (p * 1.4 + .001).clamp(0, 1)],
            ).createShader(r),
            child: IgnorePointer(child: child),
          ),
        ),
      ),
    );
  }
}
