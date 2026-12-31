import 'package:flutter/widgets.dart';

import '../commun/page.dart';
import '../theme/couleurs.dart';

/// Les positions partagées. La carte elle-même vient plus tard.
class EcranCarte extends StatelessWidget {
  const EcranCarte({super.key});

  @override
  Widget build(BuildContext context) => PageTitre(
    titre: 'Carte',
    enfants: [
      Padding(
        padding: const EdgeInsets.fromLTRB(32, 48, 32, 0),
        child: Text(
          'La carte arrive bientôt.',
          textAlign: TextAlign.center,
          style: style(16, 400, Th.of(context).gris),
        ),
      ),
    ],
  );
}
