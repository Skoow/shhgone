import 'package:flutter/widgets.dart';

/// Une valeur qu'on règle en glissant le long d'une piste.
class Glissiere extends StatelessWidget {
  const Glissiere(
    this.v, {
    super.key,
    required this.nom,
    required this.onChange,
    this.min = 0,
    this.max = 1,
    required this.pas,
    this.dit,
    this.haut = 28,
    this.rond = 32,
    required this.piste,
  });
  final String nom;
  final double v, min, max, pas, haut, rond;
  final ValueChanged<double> onChange;

  /// La valeur lue à voix haute ; sans rien, en centièmes.
  final String Function(double)? dit;
  final BoxDecoration piste;

  @override
  Widget build(BuildContext context) {
    double borne(double x) => x.clamp(min, max);
    String lu(double x) => dit?.call(borne(x)) ?? '${(borne(x) * 100).round()}';
    void vers(double x) => onChange(borne(x));
    return Semantics(
      container: true,
      slider: true,
      label: nom,
      value: lu(v),
      increasedValue: lu(v + pas),
      decreasedValue: lu(v - pas),
      onIncrease: () => vers(v + pas),
      onDecrease: () => vers(v - pas),
      child: LayoutBuilder(
        builder: (_, b) {
          final l = b.maxWidth - rond;
          void ici(Offset o) => vers(min + (o.dx - rond / 2) / l * (max - min));
          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            excludeFromSemantics: true,
            onTapDown: (d) => ici(d.localPosition),
            onHorizontalDragUpdate: (d) => ici(d.localPosition),
            child: SizedBox(
              height: 44,
              child: Stack(
                alignment: Alignment.centerLeft,
                children: [
                  Container(
                    height: haut,
                    decoration: piste.copyWith(borderRadius: BorderRadius.circular(haut / 2)),
                  ),
                  Positioned(
                    left: l * (borne(v) - min) / (max - min),
                    child: DecoratedBox(
                      decoration: const BoxDecoration(color: Color(0xFFFFFFFF), shape: BoxShape.circle),
                      child: SizedBox.square(dimension: rond),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
