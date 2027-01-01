import 'dart:ui';

import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/oklch.dart';

/// La glace, seule matière de ce qui flotte au-dessus du contenu. Tout part des couleurs du thème.
enum Glace {
  /// Barres, boutons, petits mots.
  claire(flou: 14, jour: .58, nuit: .56),

  /// Ce qui se lit : pastilles de texte.
  menu(flou: 20, jour: .76, nuit: .60),

  /// Le menu d'un appui long : ce qu'il couvre se devine.
  /// De jour, plus opaque que la maquette (.38) : « Effacer » se lit aussi sur une photo sombre.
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
  const Verre({super.key, required this.rayon, this.glace = Glace.claire, required this.child});
  final double rayon;
  final Glace glace;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), r = BorderRadius.circular(rayon);
    if (context.getInheritedWidgetOfExactType<_Dessus>() != null) {
      return DecoratedBox(
        decoration: BoxDecoration(color: glace == Glace.teintee ? c.action : c.creuxGlace, borderRadius: r),
        child: child,
      );
    }
    final pleine = MediaQuery.highContrastOf(context), photo = glace == Glace.photo;
    final corps = CustomPaint(
      foregroundPainter: _Reflet(r, nuit: c.nuit || photo, teinte: glace == Glace.teintee),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: glace.fond(c, pleine: pleine),
          borderRadius: r,
        ),
        child: _Dessus(child: child),
      ),
    );
    return CustomPaint(
      painter: photo ? null : _Ombres(r, nuit: c.nuit),
      child: ClipRRect(
        borderRadius: r,
        child: pleine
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
  const _Reflet(this.rayon, {required this.nuit, required this.teinte});
  final BorderRadius rayon;
  final bool nuit, teinte;

  @override
  void paint(Canvas z, Size t) {
    Color blanc(double a) => Color.fromRGBO(255, 255, 255, a);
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
  bool shouldRepaint(_Reflet o) => o.rayon != rayon || o.nuit != nuit || o.teinte != teinte;
}

/// Des ombres dehors seulement : dessous, elles saliraient la glace.
class _Ombres extends CustomPainter {
  const _Ombres(this.rayon, {required this.nuit});
  final BorderRadius rayon;
  final bool nuit;

  static const _jour = [
    BoxShadow(color: Color(0x120B1A33), spreadRadius: .5),
    BoxShadow(color: Color(0x0F0B1A33), blurRadius: 6, offset: Offset(0, 2)),
    BoxShadow(color: Color(0x260B1A33), blurRadius: 34, offset: Offset(0, 12)),
  ];
  static const _nuit = [
    BoxShadow(color: Color(0x66000000), blurRadius: 8, offset: Offset(0, 2)),
    BoxShadow(color: Color(0x99000000), blurRadius: 38, offset: Offset(0, 14)),
  ];

  @override
  void paint(Canvas z, Size t) {
    final r = rayon.toRRect(Offset.zero & t);
    z
      ..save()
      ..clipPath(Path.combine(PathOperation.difference, Path()..addRect(r.outerRect.inflate(60)), Path()..addRRect(r)));
    for (final o in nuit ? _nuit : _jour) {
      z.drawRRect(r.shift(o.offset).inflate(o.spreadRadius), o.toPaint());
    }
    z.restore();
  }

  @override
  bool shouldRepaint(_Ombres o) => o.rayon != rayon || o.nuit != nuit;
}
