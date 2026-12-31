import 'dart:math';

import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'composants.dart';

typedef Acte = ({String icone, String nom, Color fond, Color encre, VoidCallback fait});

/// Une ligne qu'on tire sur le côté : le fond dit ce qui va se passer, l'action part au lâcher.
/// Un côté sans action résiste. Les lecteurs d'écran reçoivent les mêmes actions, par leur nom.
class Tirer extends StatefulWidget {
  const Tirer({
    super.key,
    required this.fond,
    required this.child,
    this.versDroite,
    this.versGauche,
    this.rayon = 0,
    this.montre = false,
  });
  final Color fond;
  final Widget child;
  final Acte? versDroite, versGauche;
  final double rayon;

  /// Montre une fois ses gestes, à l'arrivée.
  final bool montre;

  @override
  State<Tirer> createState() => _TirerState();
}

class _TirerState extends State<Tirer> with TickerProviderStateMixin {
  static const _seuil = 72.0;
  late final _dx = AnimationController.unbounded(vsync: this);
  var _tire = 0.0;

  @override
  void initState() {
    super.initState();
    if (widget.montre) WidgetsBinding.instance.addPostFrameCallback((_) => _montre());
  }

  @override
  void dispose() {
    _dx.dispose();
    super.dispose();
  }

  Future<void> _montre() async {
    if (MediaQuery.disableAnimationsOf(context)) return;
    const d = Duration(milliseconds: 380);
    try {
      await _dx.animateTo(0, duration: const Duration(milliseconds: 600)).orCancel;
      for (final (a, x) in [(widget.versDroite, 64.0), (widget.versGauche, -64.0)]) {
        if (a == null || !mounted) continue;
        await _dx.animateTo(x, duration: d, curve: Curves.easeInOut).orCancel;
        await _dx.animateTo(0, duration: d, curve: Curves.easeInOut).orCancel;
      }
    } on TickerCanceled {
      // Le doigt a pris la main.
    }
  }

  double _resiste(double d, double max) => max * (1 - 1 / (1 + d / max));

  void _bouge(DragUpdateDetails d) {
    final avant = _dx.value.abs() > _seuil;
    _tire += d.delta.dx;
    final a = _tire > 0 ? widget.versDroite : widget.versGauche, l = _tire.abs();
    _dx.value = _tire.sign * (a == null ? _resiste(l, 24) : min(120, l) + _resiste(max(0, l - 120), 40));
    if (!avant && _dx.value.abs() > _seuil) HapticFeedback.selectionClick();
  }

  void _lache([_]) {
    final x = _dx.value, a = x > 0 ? widget.versDroite : widget.versGauche;
    _dx.animateTo(0, duration: t3, curve: vite);
    if (x.abs() > _seuil) a?.fait();
  }

  Widget _dessous(Acte a, bool droite) => Row(
    mainAxisAlignment: droite ? MainAxisAlignment.start : MainAxisAlignment.end,
    spacing: 8,
    children: [
      if (droite) Ic(a.icone, taille: 21, couleur: a.encre),
      Text(a.nom, style: style(15, 650, a.encre)),
      if (!droite) Ic(a.icone, taille: 21, couleur: a.encre),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final w = widget, r = BorderRadius.circular(w.rayon);
    return Semantics(
      container: true,
      customSemanticsActions: {
        for (final a in [?w.versDroite, ?w.versGauche]) CustomSemanticsAction(label: a.nom): a.fait,
      },
      child: GestureDetector(
        excludeFromSemantics: true,
        onHorizontalDragStart: (_) {
          _dx.stop();
          _tire = _dx.value;
        },
        onHorizontalDragUpdate: _bouge,
        onHorizontalDragEnd: _lache,
        onHorizontalDragCancel: _lache,
        child: ClipRRect(
          borderRadius: r,
          child: AnimatedBuilder(
            animation: _dx,
            builder: (context, ligne) {
              final x = _dx.value, a = x > 0 ? w.versDroite : w.versGauche;
              return Stack(
                children: [
                  if (x != 0 && a != null)
                    Positioned.fill(
                      child: ExcludeSemantics(
                        child: AnimatedContainer(
                          duration: t2,
                          padding: const EdgeInsets.symmetric(horizontal: 20),
                          color: x.abs() > _seuil ? a.fond : Th.of(context).gris,
                          child: _dessous(
                            x.abs() > _seuil
                                ? a
                                : (
                                    icone: a.icone,
                                    nom: a.nom,
                                    fond: a.fond,
                                    encre: const Color(0xFFFFFFFF),
                                    fait: a.fait,
                                  ),
                            x > 0,
                          ),
                        ),
                      ),
                    ),
                  Transform.translate(offset: Offset(x, 0), child: ligne),
                ],
              );
            },
            child: DecoratedBox(
              decoration: BoxDecoration(color: w.fond, borderRadius: r),
              child: w.child,
            ),
          ),
        ),
      ),
    );
  }
}
