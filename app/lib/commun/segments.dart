import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import 'composants.dart';

/// Quelques choix côte à côte, un seul allumé.
class Segments extends StatelessWidget {
  const Segments(this.l, {super.key, required this.choisi, required this.onChoix, this.fond});
  final List<String> l;
  final int choisi;
  final Color? fond;
  final ValueChanged<int> onChoix;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      constraints: const BoxConstraints(minHeight: 48),
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: fond ?? c.carte, borderRadius: BorderRadius.circular(24)),
      child: Row(
        children: [
          for (final (i, t) in l.indexed)
            Expanded(
              child: Touche(
                choisi: i == choisi,
                nom: t,
                onTap: () => onChoix(i),
                child: AnimatedContainer(
                  duration: t2,
                  height: 42,
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  decoration: BoxDecoration(
                    color: i == choisi ? c.action : c.action.withValues(alpha: 0),
                    borderRadius: BorderRadius.circular(21),
                  ),
                  child: Center(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(t, style: style(15, 600, i == choisi ? c.sur : c.gris)),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
