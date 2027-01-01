import 'dart:math';

import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'composants.dart';
import 'donnees.dart';

const _vert = Color(0xFF1FAF73), _rouge = Color(0xFFE5484D);

/// La barre de verre en tête des quatre pages : le logo, un trait fin, puis la recherche ou les filtres.
class BarreLogo extends StatelessWidget {
  const BarreLogo({super.key, required this.child});
  final Widget child;

  static const haut = 52.0;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), etroit = MediaQuery.sizeOf(context).width <= 350;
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
              _LogoReseau(large: etroit ? 37 : 45),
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

/// Son point : vert en ligne, rouge hors réseau. Quand le réseau revient, il se redessine une fois.
class _LogoReseau extends StatefulWidget {
  const _LogoReseau({required this.large});
  final double large;
  @override
  State<_LogoReseau> createState() => _LogoReseauState();
}

class _LogoReseauState extends State<_LogoReseau> with SingleTickerProviderStateMixin {
  late final _revient = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300), value: 1);
  static const _trait = Interval(0, .77, curve: vite), _point = Interval(.62, 1, curve: vite);
  var _coupe = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final coupe = Donnees.of(context).horsReseau;
    if (coupe) _revient.value = 1;
    if (_coupe && !coupe && TickerMode.valuesOf(context).enabled && !MediaQuery.disableAnimationsOf(context)) {
      _revient.forward(from: 0);
    }
    _coupe = coupe;
  }

  @override
  void dispose() {
    _revient.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    image: true,
    label: 'Shhgone, ${_coupe ? 'hors réseau' : 'en ligne'}',
    child: SizedBox(
      width: widget.large,
      height: 44,
      child: Center(
        child: AnimatedBuilder(
          animation: _revient,
          builder: (context, _) {
            final p = _point.transform(_revient.value);
            return Logo(
              taille: 27,
              trait: 14,
              rayon: 9.5 * (1 + .35 * sin(pi * p)),
              part: _trait.transform(_revient.value),
              couleur: Th.of(context).action,
              point: _coupe ? _rouge : Color.lerp(_rouge, _vert, p)!,
            );
          },
        ),
      ),
    ),
  );
}

/// Un bouton de la barre ; avec un nombre, une capsule teintée qui porte l'icône puis le nombre.
class BoutonBarre extends StatelessWidget {
  const BoutonBarre(
    this.icone, {
    super.key,
    required this.nom,
    required this.onTap,
    this.nombre = 0,
    this.couleur,
    this.gras = 0,
  });
  final String icone, nom;
  final VoidCallback onTap;
  final int nombre;
  final Color? couleur;
  final double gras;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), compte = nombre > 0;
    final i = Ic(icone, taille: 29, couleur: compte ? c.action : couleur ?? c.gris, gras: gras);
    return Touche(
      nom: nom,
      onTap: onTap,
      retrait: .92,
      child: SizedBox(
        width: compte ? null : (MediaQuery.sizeOf(context).width <= 350 ? 36 : 44),
        height: 44,
        child: !compte
            ? Center(child: i)
            : Container(
                margin: const EdgeInsets.all(2),
                padding: const EdgeInsets.only(left: 8, right: 9),
                decoration: BoxDecoration(
                  color: c.action.withValues(alpha: .13),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Row(mainAxisSize: MainAxisSize.min, spacing: 5, children: [i, Nombre(nombre)]),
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
