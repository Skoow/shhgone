import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// À la place de la saisie pendant qu'on choisit des messages : annuler, leur nombre, transférer, supprimer.
class BarreChoix extends StatelessWidget {
  const BarreChoix(this.n, {super.key, required this.onAnnule, this.onTransfere, this.onSupprime});
  final int n;
  final VoidCallback onAnnule;

  /// Rien : impossible avec ce choix.
  final VoidCallback? onTransfere, onSupprime;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    Widget bouton(String icone, String nom, VoidCallback? f) => Expanded(
      child: Opacity(
        opacity: f == null ? .35 : 1,
        child: Touche(
          nom: nom,
          onTap: f,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 52),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              spacing: 3,
              children: [
                Ic(icone, taille: 23, couleur: c.action),
                Text(nom, style: style(12.5, 600, c.encre)),
              ],
            ),
          ),
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Verre(
        rayon: 32,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
          child: Row(
            children: [
              Touche(
                nom: 'Annuler',
                onTap: onAnnule,
                child: SizedBox(
                  width: 44,
                  height: 52,
                  child: Center(child: Ic('x', taille: 23, couleur: c.action)),
                ),
              ),
              Semantics(
                liveRegion: true,
                label: '$n message${n > 1 ? 's choisis' : ' choisi'}',
                excludeSemantics: true,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minWidth: 24),
                  child: Text(n == 0 ? '' : '$n', textAlign: TextAlign.center, style: style(16.5, 700, c.encre)),
                ),
              ),
              bouton('share-fat', 'Transférer', onTransfere),
              bouton('trash', 'Supprimer', onSupprime),
            ],
          ),
        ),
      ),
    );
  }
}

/// Un message à cocher : le rond est du côté libre de la bulle, toute la ligne se touche.
class LigneACocher extends StatelessWidget {
  const LigneACocher({
    super.key,
    required this.nom,
    required this.coche,
    required this.moi,
    required this.onTap,
    required this.child,
  });
  final String nom;
  final bool coche, moi;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final rond = Container(
      width: 28,
      height: 28,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: coche ? c.action : c.carte,
        shape: BoxShape.circle,
        border: coche ? null : Border.all(color: c.gris, width: 2),
      ),
      child: coche ? Ic('check', taille: 16, couleur: c.sur) : null,
    );
    return Touche(
      nom: 'Choisir ce message\u202F: $nom',
      coche: coche,
      retrait: 1,
      onTap: onTap,
      child: Row(
        mainAxisAlignment: moi ? MainAxisAlignment.end : MainAxisAlignment.start,
        spacing: 10,
        children: [
          if (moi) rond,
          Flexible(child: IgnorePointer(child: child)),
          if (!moi) rond,
        ],
      ),
    );
  }
}
