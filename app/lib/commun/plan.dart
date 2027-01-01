import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';

import '../modele/carte.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/oklch.dart';
import 'avatar.dart';
import 'composants.dart';

/// Où regarde une carte : son centre, et le nombre de points d'écran par unité du plan.
class Cadrage extends ChangeNotifier {
  Cadrage(this.fond, this.centre, this.echelle);
  final Fond fond;
  Offset centre;
  double echelle;
  Size ecran = Size.zero;
  AnimationController? _va;

  /// La carte couvre toujours tout l'écran.
  double get mini => max(ecran.width / fond.taille.width, ecran.height / fond.taille.height);

  void regarde(Offset c, [double? k]) {
    echelle = (k ?? echelle).clamp(mini, max(mini, 8.0));
    final m = ecran / (2 * echelle), t = fond.taille;
    double borne(double v, double b, double max) => b * 2 >= max ? max / 2 : v.clamp(b, max - b);
    centre = Offset(borne(c.dx, m.width, t.width), borne(c.dy, m.height, t.height));
    notifyListeners();
  }

  void va(Offset c, TickerProvider v, {bool anime = true}) {
    arrete();
    if (!anime) return regarde(c);
    final de = centre, a = _va = AnimationController(vsync: v, duration: t3);
    a.addListener(() => regarde(Offset.lerp(de, c, vite.transform(a.value))!));
    a.forward().whenCompleteOrCancel(() {
      if (_va == a) arrete();
    });
  }

  void arrete() {
    _va?.dispose();
    _va = null;
  }

  Offset surEcran(Offset p) => (p - centre) * echelle + ecran.center(Offset.zero);
  Offset surPlan(Offset e) => (e - ecran.center(Offset.zero)) / echelle + centre;

  @override
  void dispose() {
    arrete();
    super.dispose();
  }
}

final _images = <(Fond, bool), ui.Picture>{};

/// Dessine en unités du plan, sous le cadrage : le fond, puis ce qui est posé dessus.
class _Peintre extends CustomPainter {
  _Peintre(this.c, this.nuit, this.couche) : super(repaint: Listenable.merge([c, couche]));
  final Cadrage c;
  final bool nuit;

  /// Vide : le fond de la carte.
  final CustomPainter? couche;

  @override
  void paint(Canvas z, Size t) {
    final o = c.surEcran(Offset.zero);
    z
      ..clipRect(Offset.zero & t)
      ..translate(o.dx, o.dy)
      ..scale(c.echelle);
    if (couche != null) return couche!.paint(z, c.fond.taille);
    z.drawPicture(
      _images[(c.fond, nuit)] ??= () {
        final f = ui.PictureRecorder();
        c.fond.peins(Canvas(f), nuit: nuit);
        return f.endRecording();
      }(),
    );
  }

  @override
  bool shouldRepaint(_Peintre o) => o.nuit != nuit || o.couche != couche || o.c != c;
}

/// Un repère posé sur la carte : sa taille ne change pas avec elle. [pied] : sa pointe est en bas, sinon son centre.
typedef Repere = ({Offset ou, Size taille, bool pied, Widget child});

/// La carte. [libre] : elle se tire et se pince.
class Plan extends StatelessWidget {
  const Plan(this.cadrage, {super.key, this.reperes = const [], this.couche, this.libre = false, this.onTouche});
  final Cadrage cadrage;
  final List<Repere> reperes;
  final CustomPainter? couche;
  final bool libre;
  final ValueChanged<Offset>? onTouche;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, b) {
      final c = cadrage, avant = c.ecran;
      c.ecran = b.biggest;
      if (avant != b.biggest) {
        c.echelle = max(c.echelle, c.mini);
        final m = b.biggest / (2 * c.echelle), t = c.fond.taille;
        c.centre = Offset(
          m.width * 2 >= t.width ? t.width / 2 : c.centre.dx.clamp(m.width, t.width - m.width),
          m.height * 2 >= t.height ? t.height / 2 : c.centre.dy.clamp(m.height, t.height - m.height),
        );
      }
      final dessin = ExcludeSemantics(
        child: Stack(
          fit: StackFit.expand,
          children: [
            for (final d in [null, ?couche])
              RepaintBoundary(child: CustomPaint(painter: _Peintre(c, Th.of(context).nuit, d))),
          ],
        ),
      );
      return ClipRect(
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (libre) _Mains(c, onTouche: onTouche, child: dessin) else dessin,
            AnimatedBuilder(
              animation: c,
              builder: (_, _) => Stack(
                clipBehavior: Clip.none,
                children: [
                  for (final r in reperes)
                    () {
                      final p = c.surEcran(r.ou);
                      return Positioned(
                        left: p.dx - r.taille.width / 2,
                        top: p.dy - (r.pied ? r.taille.height : r.taille.height / 2),
                        width: r.taille.width,
                        height: r.taille.height,
                        child: r.child,
                      );
                    }(),
                ],
              ),
            ),
          ],
        ),
      );
    },
  );
}

class _Mains extends StatefulWidget {
  const _Mains(this.c, {required this.child, this.onTouche});
  final Cadrage c;
  final Widget child;
  final ValueChanged<Offset>? onTouche;

  @override
  State<_Mains> createState() => _MainsState();
}

class _MainsState extends State<_Mains> {
  late Offset _sous;
  late double _k;

  @override
  Widget build(BuildContext context) {
    final c = widget.c;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      excludeFromSemantics: true,
      dragStartBehavior: DragStartBehavior.down,
      onTapUp: widget.onTouche == null ? null : (d) => widget.onTouche!(c.surPlan(d.localPosition)),
      onScaleStart: (d) {
        c.arrete();
        _sous = c.surPlan(d.localFocalPoint);
        _k = c.echelle;
      },
      onScaleUpdate: (d) {
        final k = (_k * d.scale).clamp(c.mini, max(c.mini, 8.0)).toDouble();
        // Le point pris sous les doigts reste sous les doigts.
        c.regarde(_sous - (d.localFocalPoint - c.ecran.center(Offset.zero)) / k, k);
      },
      child: widget.child,
    );
  }
}

/// La photo de quelqu'un sur la carte ; une onde tant que sa position arrive.
class Pointeur extends StatefulWidget {
  const Pointeur(this.p, {super.key, this.direct = false, this.choisi = false, this.eteint = false});
  static const boite = Size(80, 80);
  final Personne p;
  final bool direct, choisi, eteint;

  @override
  State<Pointeur> createState() => _PointeurState();
}

class _PointeurState extends State<Pointeur> with SingleTickerProviderStateMixin {
  late final _onde = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _regle();
  }

  @override
  void didUpdateWidget(Pointeur o) {
    super.didUpdateWidget(o);
    _regle();
  }

  void _regle() {
    final oui = widget.direct && !MediaQuery.disableAnimationsOf(context);
    if (oui == _onde.isAnimating) return;
    oui ? _onde.repeat() : _onde.reset();
  }

  @override
  void dispose() {
    _onde.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final w = widget, c = Th.of(context), t = w.choisi ? 46.0 : 44.0;
    final photo = Avatar(w.p, taille: t, rond: true, bouclier: false);
    return Stack(
      alignment: Alignment.center,
      children: [
        if (w.direct)
          AnimatedBuilder(
            animation: _onde,
            builder: (_, _) => Container(
              width: t * (1 + .7 * (_onde.isAnimating ? _onde.value : .4)),
              height: t * (1 + .7 * (_onde.isAnimating ? _onde.value : .4)),
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: c.action.withValues(alpha: .55 * (1 - (_onde.isAnimating ? _onde.value : .6))),
              ),
            ),
          ),
        Container(
          padding: EdgeInsets.all(w.choisi ? 3 : 0),
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: const Color(0xFFFFFFFF),
            boxShadow: w.choisi ? [BoxShadow(color: c.action, spreadRadius: 3)] : null,
          ),
          child: w.eteint
              ? ColorFiltered(
                  colorFilter: const ColorFilter.mode(Color(0xFF9A9AA0), BlendMode.saturation),
                  child: photo,
                )
              : photo,
        ),
      ],
    );
  }
}

/// Un panneau posé sur une carte : opaque, bordé, il se détache du plan.
class Panneau extends StatelessWidget {
  const Panneau({super.key, required this.child, this.rayon = 26, this.marge = const EdgeInsets.all(16)});
  final Widget child;
  final double rayon;
  final EdgeInsets marge;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      padding: marge,
      decoration: BoxDecoration(
        color: c.carte,
        borderRadius: BorderRadius.circular(rayon),
        border: Border.all(color: melange(c.encre, c.carte, .11)),
        boxShadow: const [
          BoxShadow(color: Color(0x400B1A33), blurRadius: 34, offset: Offset(0, 10)),
          BoxShadow(color: Color(0x220B1A33), blurRadius: 6, offset: Offset(0, 2)),
        ],
      ),
      child: child,
    );
  }
}

/// « 340 m », « 2,4 km ».
String distance(Fond f, Offset a, Offset b) {
  return longueur(f.metres(a, b));
}

String longueur(double m) {
  return m < 1000 ? '${(m / 10).round() * 10} m' : '${(m / 1000).toStringAsFixed(1).replaceFirst('.', ',')} km';
}
