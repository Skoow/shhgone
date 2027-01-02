import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'composants.dart';
import 'donnees.dart';

/// Session finie : les discussions se lisent encore, rien ne part.
class SessionFinie extends StatelessWidget {
  const SessionFinie({super.key, required this.reconnecte});
  final VoidCallback reconnecte;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context);
    // Sans réseau, cela ne se sait ni ne se répare.
    if (s.horsReseau || !s.sessionFinie) return const SizedBox();
    return Semantics(
      liveRegion: true,
      child: Touche(
        onTap: reconnecte,
        retrait: .985,
        child: Container(
          margin: const EdgeInsets.fromLTRB(18, 10, 18, 2),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(16)),
          child: Row(
            spacing: 9,
            children: [
              Ic('warning-circle', taille: 19, couleur: c.danger),
              Expanded(
                child: Text('Session finie : se reconnecter', style: style(14.5, 600, c.encre).copyWith(height: 1.25)),
              ),
              Ic('caret-right', taille: 17, couleur: c.gris),
            ],
          ),
        ),
      ),
    );
  }
}
