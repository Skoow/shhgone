import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Le S et le nom, au centre.
class EcranOuverture extends StatelessWidget {
  const EcranOuverture({super.key});

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return ColoredBox(
      color: c.fondListe,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Logo(taille: 92, couleur: c.encre),
            const SizedBox(height: 14),
            Text('Shhgone', style: style(30, 600, c.encre, -.6)),
          ],
        ),
      ),
    );
  }
}
