import 'dart:ui';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/oklch.dart';

/// La glace, seule matière de ce qui flotte au-dessus du contenu. Tout part des couleurs du thème.
enum Glace {
  /// Barres, boutons, petits mots.
  claire(flou: 14, jour: .58, nuit: .56),

  /// Les commandes posées sur une page ou un appel : presque tout passe, le bord accroche la lumière.
  vitre(flou: 14, jour: .46, nuit: .09),

  /// Ce qui se lit : pastilles de texte.
  menu(flou: 20, jour: .76, nuit: .60),

  /// Le menu d'un appui long. De jour, sous .55, « Effacer » ne se lit plus sur une photo sombre.
  appui(flou: 12, jour: .55, nuit: .38, vif: 2.1),

  /// Le bouton principal, de la couleur du thème.
  teintee(flou: 14, jour: .88, nuit: .88),

  /// Une feuille : plus grande, donc plus épaisse.
  feuille(flou: 30, jour: .80, nuit: .78),

  /// Sur une photo ou la caméra : un voile sombre, presque tout passe.
  photo(flou: 14, jour: .30, nuit: .30);

  const Glace({required this.flou, required this.jour, required this.nuit, this.vif = 1.9});
  final double flou, jour, nuit, vif;

  Color _teinte(Couleurs c) {
    const blanc = Color(0xFFFFFFFF);
    final n = c.nuit;
    return switch (this) {
      claire => melange(c.action, n ? melange(blanc, c.carte, .09) : c.carte, n ? .09 : .05),
      menu || appui => melange(c.action, n ? melange(blanc, c.carte, .10) : c.carte, n ? .08 : .04),
      teintee => c.action,
      vitre => n ? blanc : c.carte,
      feuille => melange(c.action, n ? melange(blanc, c.fond, .07) : c.fond, n ? .05 : .03),
      photo => const Color(0xFF000000),
    };
  }

  /// [pleine] : le téléphone demande plus de contraste.
  Color fond(Couleurs c, {bool pleine = false}) => pleine
      ? switch (this) {
          teintee => c.action,
          feuille => c.fond,
          photo => const Color(0xFF2A2A2E),
          _ => c.carte,
        }
      : _teinte(c).withValues(alpha: c.nuit ? nuit : jour);

  /// Le fond, flou et plus vif, éclairci le jour et assombri la nuit pour que les mots se détachent.
  ImageFilter filtre({required bool nuit}) => ImageFilter.compose(
    outer: _eclat(vif, this == photo ? 1 : (nuit ? .68 : 1.12)),
    inner: ImageFilter.blur(sigmaX: flou, sigmaY: flou),
  );
}

ColorFilter _eclat(double vif, double clair) {
  const r = .2126, v = .7152, b = .0722;
  double x(double part, bool meme) => (part * (1 - vif) + (meme ? vif : 0)) * clair;
  return ColorFilter.matrix([
    x(r, true), x(v, false), x(b, false), 0, 0, //
    x(r, false), x(v, true), x(b, false), 0, 0, //
    x(r, false), x(v, false), x(b, true), 0, 0, //
    0, 0, 0, 1, 0,
  ]);
}

/// Un morceau de glace. Posé sur une autre glace, il n'est plus qu'un creux : jamais deux l'une sur l'autre.
class Verre extends StatelessWidget {
  const Verre({super.key, required this.rayon, this.glace = Glace.claire, this.lisse = false, required this.child});
  final double rayon;
  final Glace glace;

  /// Rien ne passe dessous qu'un fond uni ou un dégradé : le flou n'y changerait rien, on ne le calcule pas.
  final bool lisse;
  final Widget child;

  /// Ce qui est construit ici sera posé sur de la glace.
  static bool dessous(BuildContext x) => x.getInheritedWidgetOfExactType<_Dessus>() != null;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), r = BorderRadius.circular(rayon);
    if (dessous(context)) {
      return DecoratedBox(
        decoration: BoxDecoration(color: glace == Glace.teintee ? c.action : c.creuxGlace, borderRadius: r),
        child: child,
      );
    }
    final pleine = MediaQuery.highContrastOf(context), photo = glace == Glace.photo;
    final corps = CustomPaint(
      foregroundPainter: _Reflet(r, nuit: c.nuit || photo, teinte: glace == Glace.teintee, vitre: glace == Glace.vitre),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: glace.fond(c, pleine: pleine),
          borderRadius: r,
        ),
        child: _Dessus(child: child),
      ),
    );
    return CustomPaint(
      painter: photo ? null : _Ombres(r, nuit: c.nuit, vitre: glace == Glace.vitre),
      child: ClipRRect(
        borderRadius: r,
        child: pleine || lisse
            ? corps
            : BackdropFilter.grouped(
                filter: glace.filtre(nuit: c.nuit),
                child: corps,
              ),
      ),
    );
  }
}

/// Dit à ce qui est dessous qu'il est déjà sur de la glace.
class _Dessus extends InheritedWidget {
  const _Dessus({required super.child});
  @override
  bool updateShouldNotify(_Dessus o) => false;
}

/// Le bord accroche la lumière, en haut à gauche et en bas à droite.
class _Reflet extends CustomPainter {
  const _Reflet(this.rayon, {required this.nuit, required this.teinte, required this.vitre});
  final BorderRadius rayon;
  final bool nuit, teinte, vitre;

  @override
  void paint(Canvas z, Size t) {
    Color blanc(double a) => Color.fromRGBO(255, 255, 255, a);
    if (vitre) {
      z.drawRRect(
        rayon.toRRect(Offset.zero & t),
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 5
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 3)
          ..color = blanc(nuit ? .09 : .5),
      );
    }
    final (haut, cote, bas) = teinte ? (.6, .18, .36) : (nuit ? (.42, .13, .26) : (.94, .5, .77));
    z.drawRRect(
      rayon.toRRect(Offset.zero & t).deflate(.5),
      Paint()
        ..style = PaintingStyle.stroke
        ..shader = LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [blanc(haut), blanc(cote), blanc(cote), blanc(bas)],
          stops: const [0, .3, .7, 1],
        ).createShader(Offset.zero & t),
    );
  }

  @override
  bool shouldRepaint(_Reflet o) => o.rayon != rayon || o.nuit != nuit || o.teinte != teinte || o.vitre != vitre;
}

/// Des ombres dehors seulement : dessous, elles saliraient la glace.
class _Ombres extends CustomPainter {
  const _Ombres(this.rayon, {required this.nuit, required this.vitre});
  final BorderRadius rayon;
  final bool nuit, vitre;

  static const _jour = [
    BoxShadow(color: Color(0x120B1A33), spreadRadius: .5),
    BoxShadow(color: Color(0x0F0B1A33), blurRadius: 6, offset: Offset(0, 2)),
    BoxShadow(color: Color(0x260B1A33), blurRadius: 34, offset: Offset(0, 12)),
  ];
  static const _nuit = [
    BoxShadow(color: Color(0x66000000), blurRadius: 8, offset: Offset(0, 2)),
    BoxShadow(color: Color(0x99000000), blurRadius: 38, offset: Offset(0, 14)),
  ];

  // Plus près de la page.
  static const _jourVitre = [
    BoxShadow(color: Color(0x1F0B1A33), spreadRadius: .5),
    BoxShadow(color: Color(0x120B1A33), blurRadius: 2, offset: Offset(0, 1)),
    BoxShadow(color: Color(0x170B1A33), blurRadius: 16, offset: Offset(0, 5)),
  ];
  static const _nuitVitre = [BoxShadow(color: Color(0x77000000), blurRadius: 18, offset: Offset(0, 5))];

  @override
  void paint(Canvas z, Size t) {
    final r = rayon.toRRect(Offset.zero & t);
    z
      ..save()
      ..clipPath(Path.combine(PathOperation.difference, Path()..addRect(r.outerRect.inflate(60)), Path()..addRRect(r)));
    for (final o in vitre ? (nuit ? _nuitVitre : _jourVitre) : (nuit ? _nuit : _jour)) {
      z.drawRRect(r.shift(o.offset).inflate(o.spreadRadius), o.toPaint());
    }
    z.restore();
  }

  @override
  bool shouldRepaint(_Ombres o) => o.rayon != rayon || o.nuit != nuit || o.vitre != vitre;
}

/// Le fond d'une page : deux lueurs du thème, sans quoi la glace ne montrerait rien.
class FondPage extends StatelessWidget {
  const FondPage({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return ColoredBox(
      color: c.fond,
      child: MediaQuery.highContrastOf(context)
          ? child
          : Stack(
              fit: StackFit.passthrough,
              children: [
                Positioned.fill(
                  child: RepaintBoundary(child: CustomPaint(painter: Lueurs(c.lueurs))),
                ),
                child,
              ],
            ),
    );
  }
}

/// Des taches de lumière sur toute la surface : centre et rayons en parts de la largeur et de la hauteur.
typedef Lueur = ({Color ton, double x, double y, double large, double haut});

class Lueurs extends CustomPainter {
  const Lueurs(this.l, {this.fond});
  final List<Lueur> l;
  final Color? fond;

  @override
  void paint(Canvas z, Size t) {
    final tout = Offset.zero & t;
    if (fond case final f?) z.drawRect(tout, Paint()..color = f);
    for (final o in l) {
      z
        ..save()
        ..clipRect(tout)
        ..translate(o.x * t.width, o.y * t.height)
        ..scale(o.large * t.width, o.haut * t.height)
        ..drawCircle(
          Offset.zero,
          1,
          Paint()
            ..shader = RadialGradient(colors: [o.ton, o.ton.withValues(alpha: 0)])
                .createShader(Rect.fromCircle(center: Offset.zero, radius: 1)),
        )
        ..restore();
    }
  }

  @override
  bool shouldRepaint(Lueurs o) => !listEquals(o.l, l) || o.fond != fond;
}
