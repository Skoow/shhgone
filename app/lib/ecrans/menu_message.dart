import 'dart:ui';

import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/emoji.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'emojis.dart';

/// Une entrée du menu.
class Entree {
  const Entree(this.icone, this.nom, this.fait, {this.danger = false});
  final String icone, nom;
  final VoidCallback fait;
  final bool danger;
}

/// Le menu d'un message ou d'une discussion : ce qu'on tient reste net à sa place, tout le reste s'éloigne.
/// [onReagit] : les émojis rapides, au-dessus.
Future<void> menuMessage(
  BuildContext context, {
  required Rect place,
  bool moi = false,
  required Widget bulle,
  required List<Entree> entrees,
  Set<String> miennes = const {},
  ValueChanged<String>? onReagit,
  VoidCallback? onAutres,
}) {
  final th = context.getInheritedWidgetOfExactType<Th>()!;
  return Navigator.of(context).push(
    _Menu(
      (x) => Th(
        c: th.c,
        police: th.police,
        child: _Pose(
          place: place,
          moi: moi,
          bulle: bulle,
          panneau: _Panneau(entrees, miennes: miennes, onReagit: onReagit, onAutres: onAutres),
        ),
      ),
    ),
  );
}

class _Menu extends PopupRoute<void> {
  _Menu(this.corps);
  final WidgetBuilder corps;

  @override
  Color? get barrierColor => null;
  @override
  bool get barrierDismissible => true;
  @override
  String get barrierLabel => 'Fermer';
  @override
  Duration get transitionDuration => t2;

  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) =>
      Semantics(scopesRoute: true, explicitChildNodes: true, child: corps(context));
}

class _Pose extends StatelessWidget {
  const _Pose({required this.place, required this.moi, required this.bulle, required this.panneau});
  final Rect place;
  final bool moi;
  final Widget bulle, panneau;

  @override
  Widget build(BuildContext context) {
    final a = CurvedAnimation(parent: ModalRoute.of(context)!.animation!, curve: vite), c = Th.of(context);
    final calme = MediaQuery.disableAnimationsOf(context);
    return AnimatedBuilder(
      animation: a,
      builder: (_, _) => Stack(
        children: [
          Positioned.fill(
            child: IgnorePointer(
              child: BackdropFilter(
                filter: ImageFilter.blur(sigmaX: 7 * a.value, sigmaY: 7 * a.value),
                child: ColoredBox(color: c.voile.withValues(alpha: .14 * a.value)),
              ),
            ),
          ),
          Positioned.fromRect(
            rect: place,
            child: ExcludeSemantics(child: IgnorePointer(child: bulle)),
          ),
          CustomSingleChildLayout(
            delegate: _Place(place, moi, MediaQuery.paddingOf(context)),
            child: Opacity(
              opacity: a.value,
              child: Transform.scale(
                scale: calme ? 1 : .92 + .08 * a.value,
                alignment: Alignment(moi ? 1 : -1, -1),
                child: panneau,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Sous le message s'il y a la place, sinon au-dessus, sinon en bas.
class _Place extends SingleChildLayoutDelegate {
  _Place(this.r, this.moi, this.bords);
  final Rect r;
  final bool moi;
  final EdgeInsets bords;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints k) =>
      BoxConstraints(maxWidth: 286, maxHeight: k.maxHeight - bords.vertical - 24);

  @override
  Offset getPositionForChild(Size t, Size m) {
    final bas = t.height - bords.bottom - 12, dessous = r.bottom + 8, dessus = r.top - m.height - 8;
    return Offset(
      moi ? t.width - 14 - m.width : 14,
      dessous + m.height < bas
          ? dessous
          : dessus > bords.top + 12
          ? dessus
          : bas - m.height,
    );
  }

  @override
  bool shouldRelayout(_Place o) => o.r != r;
}

class _Panneau extends StatelessWidget {
  const _Panneau(this.l, {required this.miennes, required this.onReagit, required this.onAutres});
  final List<Entree> l;
  final Set<String> miennes;
  final ValueChanged<String>? onReagit;
  final VoidCallback? onAutres;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    void puis(VoidCallback f) {
      Navigator.of(context).pop();
      f();
    }

    return ClipRRect(
      borderRadius: BorderRadius.circular(24),
      child: Container(
        width: 286,
        padding: const EdgeInsets.all(7),
        decoration: BoxDecoration(
          color: c.nuit ? const Color(0xE60B0B0D) : c.fond.withValues(alpha: .9),
          borderRadius: BorderRadius.circular(24),
          border: Border.all(color: c.trait, width: 1.5),
        ),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (onReagit case final reagit?) ...[
                SizedBox(
                  height: 52,
                  child: Row(
                    children: [
                      for (final e in rapides)
                        Expanded(
                          child: Touche(
                            nom: 'Réagir : ${tousEmojis[e]!.$1}',
                            choisi: miennes.contains(e),
                            retrait: .85,
                            onTap: () => puis(() => reagit(e)),
                            child: Container(
                              height: 44,
                              alignment: Alignment.center,
                              decoration: miennes.contains(e)
                                  ? BoxDecoration(color: c.action.withValues(alpha: .18), shape: BoxShape.circle)
                                  : null,
                              child: Emoji(e, taille: 27),
                            ),
                          ),
                        ),
                      Touche(
                        nom: 'Réagir avec un autre émoji',
                        onTap: () => puis(onAutres!),
                        child: SizedBox(
                          width: 43,
                          height: 44,
                          child: Center(
                            child: Container(
                              width: 33,
                              height: 33,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(color: c.nuit ? c.creux : c.carte, shape: BoxShape.circle),
                              child: Ic('plus', taille: 19, couleur: c.encre),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Container(height: 1, margin: const EdgeInsets.only(bottom: 4), color: c.trait),
              ],
              for (final x in l) ...[
                if (x.danger) Container(height: 1, margin: const EdgeInsets.only(top: 4), color: c.trait),
                Touche(
                  onTap: () => puis(x.fait),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                    child: Row(
                      children: [
                        Ic(x.icone, taille: 21, couleur: x.danger ? c.danger : c.encre),
                        const SizedBox(width: 12),
                        Expanded(child: Text(x.nom, style: style(16, 500, x.danger ? c.danger : c.encre))),
                      ],
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
