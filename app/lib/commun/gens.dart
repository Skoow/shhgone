import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'composants.dart';

/// Une grille de personnes ou de discussions à cocher.
class Gens extends StatelessWidget {
  const Gens(this.l, {super.key, required this.choisis, required this.onTouche});
  final List<({String id, String nom, Widget image})> l;
  final Set<String> choisis;
  final ValueChanged<String> onTouche;

  /// Côté de l'image, que l'appelant dessine.
  static const image = 62.0;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (_, b) => Wrap(
      spacing: 6,
      runSpacing: 12,
      children: [
        for (final e in l)
          SizedBox(width: (b.maxWidth - 18) / 4, child: _Un(e, choisis.contains(e.id), () => onTouche(e.id))),
      ],
    ),
  );
}

class _Un extends StatelessWidget {
  const _Un(this.e, this.oui, this.onTap);
  final ({String id, String nom, Widget image}) e;
  final bool oui;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      coche: oui,
      nom: e.nom,
      onTap: onTap,
      child: Column(
        children: [
          SizedBox.square(
            dimension: Gens.image,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                AnimatedScale(scale: oui ? .9 : 1, duration: t2, curve: vite, child: e.image),
                Positioned(
                  right: -7,
                  bottom: -7,
                  child: AnimatedScale(
                    scale: oui ? 1 : 0,
                    duration: t2,
                    curve: vite,
                    child: Container(
                      width: 32,
                      height: 32,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: c.action,
                        shape: BoxShape.circle,
                        border: Border.all(color: c.fond, width: 3),
                      ),
                      child: Ic('check', taille: 15, couleur: c.sur),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 20),
            child: Text(
              e.nom,
              maxLines: 2,
              textAlign: TextAlign.center,
              overflow: TextOverflow.ellipsis,
              style: style(14, 500, c.encre).copyWith(height: 1.35),
            ),
          ),
        ],
      ),
    );
  }
}
