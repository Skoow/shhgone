import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/feuille.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';

/// En bas pendant un choix multiple : arrêter, ce qui est choisi, et les gestes.
class BarreChoix extends StatelessWidget {
  const BarreChoix(this.texte, {super.key, required this.onFini, this.tout, required this.gestes});
  final String texte;
  final VoidCallback onFini;
  final VoidCallback? tout;
  final List<GesteChoix> gestes;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), ton = melange(c.action, c.carte, .11);
    return Container(
      height: 60,
      margin: const EdgeInsets.symmetric(horizontal: 10),
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(
        color: c.carte,
        borderRadius: BorderRadius.circular(30),
        boxShadow: const [BoxShadow(color: Color(0x260B1A33), blurRadius: 24, offset: Offset(0, 6))],
      ),
      child: Row(
        spacing: 6,
        children: [
          Rond('x', nom: 'Terminer', onTap: onFini, couleur: c.encre, verre: false),
          Expanded(
            child: Semantics(
              liveRegion: true,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(texte, style: style(16, 600, c.encre)),
              ),
            ),
          ),
          if (tout != null)
            Touche(
              onTap: tout,
              child: Container(
                height: 46,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                alignment: Alignment.center,
                decoration: BoxDecoration(color: ton, borderRadius: BorderRadius.circular(23)),
                child: Text(
                  'Tout',
                  textScaler: MediaQuery.textScalerOf(context).clamp(maxScaleFactor: 1.3),
                  style: style(15, 600, c.action),
                ),
              ),
            ),
          for (final g in gestes)
            Opacity(
              opacity: g.fait == null ? .35 : 1,
              child: Rond(
                g.icone,
                nom: g.nom,
                onTap: g.fait,
                taille: 46,
                fond: g.danger ? melange(c.danger, c.carte, .13) : ton,
                couleur: g.danger ? c.danger : c.action,
                verre: false,
              ),
            ),
        ],
      ),
    );
  }
}

/// Un geste sur ce qui est choisi ; sans [fait], impossible avec ce choix.
class GesteChoix {
  const GesteChoix(this.icone, this.nom, this.fait, {this.danger = false});
  final String icone, nom;
  final VoidCallback? fait;
  final bool danger;
}

/// Un message à cocher : le rond à gauche, toute la ligne se touche.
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
  Widget build(BuildContext context) => Touche(
    nom: 'Choisir ce message\u202F: $nom',
    coche: coche,
    retrait: 1,
    onTap: onTap,
    child: Stack(
      clipBehavior: Clip.none,
      children: [
        Positioned(
          left: -12,
          right: -12,
          top: -2,
          bottom: -2,
          child: AnimatedContainer(
            duration: t2,
            color: Th.of(context).action.withValues(alpha: coche ? .1 : 0),
          ),
        ),
        Row(
          children: [
            Rad(coche),
            const SizedBox(width: 12),
            Expanded(
              child: Align(
                alignment: moi ? Alignment.centerRight : Alignment.centerLeft,
                child: IgnorePointer(child: child),
              ),
            ),
          ],
        ),
      ],
    ),
  );
}

/// Ce qui va partir, en petit ; au-delà de trois, la carte s'ouvre sur place et défile.
class EnPetit extends StatefulWidget {
  const EnPetit(this.l, {super.key});
  final List<(Contenu, bool)> l;

  @override
  State<EnPetit> createState() => _EnPetitState();
}

class _EnPetitState extends State<EnPetit> {
  var _tout = false;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), n = widget.l.length - 3, l = _tout ? widget.l : widget.l.take(3);
    return Container(
      width: double.infinity,
      constraints: BoxConstraints(maxHeight: min(MediaQuery.sizeOf(context).height * .42, 380)),
      decoration: BoxDecoration(color: melange(c.encre, c.fond, .05), borderRadius: BorderRadius.circular(24)),
      clipBehavior: Clip.antiAlias,
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 6,
          children: [
            for (final (x, moi) in l)
              FractionallySizedBox(
                widthFactor: .82,
                alignment: moi ? Alignment.centerRight : Alignment.centerLeft,
                child: Align(alignment: moi ? Alignment.centerRight : Alignment.centerLeft, child: _Petite(x, moi)),
              ),
            if (n > 0 && !_tout)
              Touche(
                onTap: () => setState(() => _tout = true),
                child: Container(
                  constraints: const BoxConstraints(minHeight: 40),
                  alignment: Alignment.center,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    spacing: 6,
                    children: [
                      Text('et $n autre${n > 1 ? 's' : ''}', style: style(15, 600, c.action)),
                      Ic('caret-down', taille: 15, couleur: c.action),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Petite extends StatelessWidget {
  const _Petite(this.x, this.moi);
  final Contenu x;
  final bool moi;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), x = this.x;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
      decoration: BoxDecoration(
        color: moi ? c.envoyee : c.recue,
        borderRadius: BorderRadius.circular(17).copyWith(
          bottomRight: moi ? const Radius.circular(5) : null,
          bottomLeft: moi ? null : const Radius.circular(5),
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 8,
        children: [
          if (x case Photo(:final image?, vueUnique: false))
            ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: Image.memory(image, width: 34, height: 34, fit: BoxFit.cover),
            ),
          Flexible(
            child: Text(
              enMots(x),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style(15, 400, moi ? c.surEnvoyee : c.surRecue).copyWith(height: 1.3),
            ),
          ),
        ],
      ),
    );
  }
}
