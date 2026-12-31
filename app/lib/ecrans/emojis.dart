import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/emoji.dart';
import '../theme/couleurs.dart';
import '../theme/emojis.dart';

/// Les réactions de devant.
const rapides = ['❤', '👍', '😂', '😮', '😢', '🙏'];

/// Tous nos émojis, par famille.
class GrilleEmojis extends StatelessWidget {
  const GrilleEmojis({super.key, required this.onChoix, this.marge = EdgeInsets.zero});
  final ValueChanged<String> onChoix;
  final EdgeInsets marge;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return CustomScrollView(
      slivers: [
        SliverPadding(padding: EdgeInsets.only(top: marge.top)),
        for (final MapEntry(key: famille, value: l) in emojis.entries) ...[
          SliverPadding(
            padding: EdgeInsets.fromLTRB(marge.left + 6, 8, marge.right, 6),
            sliver: SliverToBoxAdapter(child: Text(famille, style: style(14, 600, c.gris))),
          ),
          SliverPadding(
            padding: EdgeInsets.symmetric(horizontal: marge.left),
            sliver: SliverGrid.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 52, mainAxisExtent: 46),
              itemCount: l.length,
              itemBuilder: (_, i) {
                final e = l.keys.elementAt(i);
                return Touche(
                  nom: l[e]!.$1,
                  onTap: () => onChoix(e),
                  child: Center(child: Emoji(e, taille: 33)),
                );
              },
            ),
          ),
        ],
        SliverPadding(padding: EdgeInsets.only(top: marge.bottom)),
      ],
    );
  }
}
