import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'donnees.dart';
import 'verre.dart';

const _enLigne = Color(0xFF1FAF73), _coupe = Color(0xFFE5484D);

/// La barre de verre en tête des quatre pages : le logo, un trait fin, puis la recherche ou les filtres.
class BarreLogo extends StatelessWidget {
  const BarreLogo({super.key, required this.child});
  final Widget child;

  static const haut = 52.0;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), coupe = Donnees.of(context).horsReseau;
    final etroit = MediaQuery.sizeOf(context).width <= 350;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Verre(
        rayon: haut / 2,
        glace: Glace.vitre,
        lisse: true,
        child: Container(
          constraints: const BoxConstraints(minHeight: haut),
          padding: const EdgeInsets.all(4),
          child: Row(
            children: [
              Semantics(
                container: true,
                image: true,
                label: 'Shhgone, ${coupe ? 'hors réseau' : 'en ligne'}',
                child: SizedBox(
                  width: etroit ? 37 : 45,
                  height: 44,
                  child: Center(
                    child: Logo(taille: 27, trait: 14, rayon: 9.5, couleur: c.action, point: coupe ? _coupe : _enLigne),
                  ),
                ),
              ),
              Container(
                width: 1,
                height: 24,
                margin: EdgeInsets.only(right: etroit ? 3 : 5),
                color: c.encre.withValues(alpha: .15),
              ),
              Expanded(child: child),
            ],
          ),
        ),
      ),
    );
  }
}

/// Des filtres dans la barre ; trop larges, ils défilent.
class FiltresBarre extends StatelessWidget {
  const FiltresBarre(this.l, {super.key});
  final List<Widget> l;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(22),
    child: SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(children: l),
    ),
  );
}

class HorsReseau extends StatelessWidget {
  const HorsReseau({super.key});

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return !Donnees.of(context).horsReseau
        ? const SizedBox()
        : Semantics(
            liveRegion: true,
            child: Container(
              margin: const EdgeInsets.fromLTRB(18, 10, 18, 2),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(16)),
              child: Row(
                spacing: 9,
                children: [
                  Ic('wifi-slash', taille: 19, couleur: c.gris),
                  Flexible(child: Text('Pas de réseau', style: style(14.5, 400, c.gris).copyWith(height: 1.25))),
                ],
              ),
            ),
          );
  }
}

/// Le grand logo en points, derrière la page ; il ne défile pas.
class FondLogo extends StatelessWidget {
  const FondLogo({super.key});

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), large = MediaQuery.sizeOf(context).width * .82;
    return Center(
      child: RepaintBoundary(
        child: CustomPaint(
          size: Size.square(large > 340 ? 340 : large),
          painter: LogoPoints(c.action.withValues(alpha: c.nuit ? .2 : .13)),
        ),
      ),
    );
  }
}
