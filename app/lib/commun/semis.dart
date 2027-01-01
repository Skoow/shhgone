import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/dessins.dart';
import '../theme/oklch.dart';
import '../theme/theme_cree.dart';
import '../theme/trace.dart';

const _large = 420.0, _haut = 630.0, _noir = Color(0xFF000000);

class _Pose {
  _Pose(this.x, this.y, this.r);
  final double x, y, r;
  var nom = '', dessin = '', angle = 0.0;

  double loin(double u, double v) {
    final dx = (x - u).abs(), dy = (y - v).abs(), a = min(dx, _large - dx), b = min(dy, _haut - dy);
    return sqrt(a * a + b * b);
  }
}

/// Les dessins serrés sans se toucher, sur un carreau qui se répète. Le même tirage que la maquette.
List<_Pose> _semis(String nom) {
  var g = 11;
  double alea() => (g = g * 16807 % 2147483647) / 2147483647;
  final poses = <_Pose>[], propres = univers[nom]!.split(' ');
  _Pose? place(double r, int essais) {
    for (var i = 0; i < essais; i++) {
      final x = alea() * _large, y = alea() * _haut;
      if (poses.every((o) => o.loin(x, y) > o.r + r)) {
        final p = _Pose(x, y, r);
        poses.add(p);
        return p;
      }
    }
    return null;
  }

  // Le dessin dont le jumeau le plus proche est le plus loin.
  String lointain(_Pose o) {
    var mieux = -1.0, nom = '';
    for (final n in propres) {
      final d = poses.where((p) => p.nom == n).fold(900.0, (m, p) => min(m, p.loin(o.x, o.y))) + alea() * 30;
      if (d > mieux) (mieux, nom) = (d, n);
    }
    return nom;
  }

  var k = 0;
  for (final (r, n) in const [(35.0, 14), (29.0, 24), (22.0, 40), (16.0, 60)]) {
    for (var i = 0; i < n; i++, k++) {
      final o = place(r, 500);
      if (o == null) break;
      o.nom = r == 16 && k % 4 == 0 ? 'signe' : lointain(o);
      o.dessin = o.nom == 'signe' ? signe : dessins[o.nom]!;
      o.angle = (alea() - .5) * .6;
    }
  }
  for (var i = 0; i < 200; i++) {
    final o = place(4.6, 60);
    if (o == null) break;
    o.angle = alea() * 3;
    o.dessin = const ['*O50 50 14', 'O50 50 24', 'M24 50h52M50 24v52'][i % 3];
  }
  return poses;
}

final _ronds = RegExp(r'O(\S+) (\S+) ([\d.]+)');

void _peins(Canvas z, String dessin, double trait, Color c) {
  for (final t in dessin.split('|')) {
    final k = '-=*+'.contains(t[0]) ? t[0] : '';
    final p = lisTrace(
      t.substring(k.length).replaceAllMapped(_ronds, (m) {
        final [x, y, r] = [for (var i = 1; i < 4; i++) double.parse(m[i]!)];
        return 'M${x - r} ${y}a$r $r 0 1 0 ${2 * r} 0a$r $r 0 1 0 ${-2 * r} 0';
      }),
    );
    z.drawPath(
      p,
      k == '=' || k == '*'
          ? (Paint()..color = k == '=' ? c.withValues(alpha: c.a * .3) : c)
          : (Paint()
              ..color = c
              ..style = PaintingStyle.stroke
              ..strokeCap = StrokeCap.round
              ..strokeJoin = StrokeJoin.round
              ..strokeWidth = k == '-'
                  ? trait * .58
                  : k == '+'
                  ? 13
                  : trait),
    );
  }
}

/// En noir ; la couleur est posée au moment de peindre.
final _carreaux = <String, ui.Picture>{};

ui.Picture _carreau(String nom) => _carreaux[nom] ??= () {
  final f = ui.PictureRecorder(), z = Canvas(f);
  for (final o in _semis(nom)) {
    final t = o.r * 1.72;
    for (final dx in const [-_large, 0.0, _large]) {
      for (final dy in const [-_haut, 0.0, _haut]) {
        final x = o.x + dx, y = o.y + dy;
        if (x < -t || y < -t || x > _large + t || y > _haut + t) continue;
        z
          ..save()
          ..clipRect(const Rect.fromLTWH(0, 0, _large, _haut))
          ..translate(x, y)
          ..rotate(o.angle)
          ..scale(t / 100)
          ..translate(-50, -50);
        _peins(z, o.dessin, (o.r < 5 ? 1.2 : (o.r < 20 ? 1.35 : 1.65)) * 100 / t, _noir);
        z.restore();
      }
    }
  }
  return f.endRecording();
}();

/// Le fond d'une conversation : les dessins du thème, ou ce qu'un thème créé a choisi.
class Semis extends StatelessWidget {
  const Semis({super.key});

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), t = c.theme;
    return RepaintBoundary(
      child: switch (t?.fond) {
        null || FondTheme.dessins => CustomPaint(
          size: Size.infinite,
          painter: _Fond(t?.dessins ?? c.teinte!.name, c),
          isComplex: true,
        ),
        FondTheme.uni => ColoredBox(color: c.fondConversation, child: const SizedBox.expand()),
        FondTheme.degrade => Degrade(t!.degrade),
        FondTheme.photo => Stack(
          fit: StackFit.expand,
          children: [
            Image(image: imageFond(t!), fit: BoxFit.cover, gaplessPlayback: true, excludeFromSemantics: true),
            // La nuit, le voile ne part jamais tout à fait : les dates posées dessus doivent se lire.
            ColoredBox(
              color: c.nuit
                  ? const Color(0xFF08090C).withValues(alpha: .2 + t.voile * .75)
                  : const Color(0xFFF2F3F8).withValues(alpha: t.voile),
            ),
          ],
        ),
      },
    );
  }
}

ImageProvider imageFond(ThemeCree t) =>
    ResizeImage(t.photo == null ? AssetImage('soies/${t.soie}.webp') : MemoryImage(t.photo!), width: 1080);

/// Un dégradé accordé à la teinte du thème.
class Degrade extends StatelessWidget {
  const Degrade(this.rang, {super.key});
  final int rang;
  static const noms = ['Doux', 'Diagonale', 'Aurore', 'Soir'];

  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.infinite, painter: _Degrade(rang, Th.of(context)));
}

class _Degrade extends CustomPainter {
  _Degrade(this.rang, this.c);
  final int rang;
  final Couleurs c;

  Color _ton(double decale, {bool clair = false}) =>
      c.nuit ? oklch(clair ? .25 : .13, c.c * .5, c.h + decale) : oklch(clair ? .95 : .85, c.c * .6, c.h + decale);

  @override
  void paint(Canvas z, Size t) {
    final r = Offset.zero & t;
    void ligne(Offset a, Offset b, List<Color> l, [List<double>? ou]) =>
        z.drawRect(r, Paint()..shader = ui.Gradient.linear(a, b, l, ou));
    void lueur(Offset ou, Color k) => z.drawRect(
      r,
      Paint()
        ..shader = ui.Gradient.radial(
          Offset.zero,
          1,
          [k, k.withValues(alpha: 0)],
          null,
          TileMode.clamp,
          (Matrix4.translationValues(ou.dx, ou.dy, 0)..scaleByDouble(t.width * 1.2, t.height * .7, 1, 1)).storage,
        ),
    );
    switch (rang) {
      case 0:
        ligne(r.topCenter, r.bottomCenter, [_ton(0, clair: true), _ton(0)]);
      case 1:
        // 155° en CSS.
        const a = 155 * pi / 180;
        final d = Offset(sin(a), -cos(a)) * ((t.width * sin(a)).abs() + (t.height * cos(a)).abs()) / 2;
        ligne(r.center - d, r.center + d, [_ton(-25, clair: true), _ton(50)]);
      case 2:
        z.drawRect(r, Paint()..color = _ton(0, clair: true));
        lueur(r.bottomRight, _ton(-60));
        lueur(r.topLeft, _ton(60));
      default:
        ligne(r.topCenter, r.bottomCenter, [_ton(0), _ton(-70, clair: true), _ton(-110)], const [0, .55, 1]);
    }
  }

  @override
  bool shouldRepaint(_Degrade o) => o.rang != rang || !o.c.pareil(c);
}

/// Le premier dessin d'un univers, seul.
class Embleme extends StatelessWidget {
  const Embleme(this.univers, {super.key});
  final String univers;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: const Size.square(44), painter: _Embleme(univers, Th.of(context).action));
}

class _Embleme extends CustomPainter {
  _Embleme(this.nom, this.couleur);
  final String nom;
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    z.scale(t.width / 110);
    z.translate(5, 5);
    _peins(z, dessins[univers[nom]!.split(' ').first]!, 3.8, couleur);
  }

  @override
  bool shouldRepaint(_Embleme o) => o.nom != nom || o.couleur != couleur;
}

class _Fond extends CustomPainter {
  _Fond(this.nom, this.c);
  final String nom;
  final Couleurs c;

  @override
  void paint(Canvas z, Size t) {
    z
      ..clipRect(Offset.zero & t)
      ..drawColor(c.fondConversation, BlendMode.src)
      ..saveLayer(null, Paint()..colorFilter = ColorFilter.mode(c.dessin, BlendMode.srcIn));
    for (var y = 0.0; y < t.height; y += _haut) {
      for (var x = 0.0; x < t.width; x += _large) {
        z
          ..save()
          ..translate(x, y)
          ..drawPicture(_carreau(nom))
          ..restore();
      }
    }
    z.restore();
  }

  @override
  bool shouldRepaint(_Fond o) => o.nom != nom || !o.c.pareil(c);
}
