import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/dessins.dart';
import '../theme/trace.dart';

const _large = 420.0, _haut = 630.0;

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
List<_Pose> _semis(Teinte t) {
  var g = 11;
  double alea() => (g = g * 16807 % 2147483647) / 2147483647;
  final poses = <_Pose>[], propres = univers[t.name]!.split(' ');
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

final _carreaux = <(Teinte, bool), ui.Picture>{};

ui.Picture _carreau(Couleurs c) => _carreaux[(c.teinte, c.nuit)] ??= () {
  final f = ui.PictureRecorder(), z = Canvas(f);
  for (final o in _semis(c.teinte)) {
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
        _peins(z, o.dessin, (o.r < 5 ? 1.2 : (o.r < 20 ? 1.35 : 1.65)) * 100 / t, c.dessin);
        z.restore();
      }
    }
  }
  return f.endRecording();
}();

/// Le fond d'une conversation : les dessins du thème.
class Semis extends StatelessWidget {
  const Semis({super.key});

  @override
  Widget build(BuildContext context) => RepaintBoundary(
    child: CustomPaint(size: Size.infinite, painter: _Fond(Th.of(context)), isComplex: true),
  );
}

class _Fond extends CustomPainter {
  _Fond(this.c);
  final Couleurs c;

  @override
  void paint(Canvas z, Size t) {
    z
      ..clipRect(Offset.zero & t)
      ..drawColor(c.fondConversation, BlendMode.src);
    for (var y = 0.0; y < t.height; y += _haut) {
      for (var x = 0.0; x < t.width; x += _large) {
        z
          ..save()
          ..translate(x, y)
          ..drawPicture(_carreau(c))
          ..restore();
      }
    }
  }

  @override
  bool shouldRepaint(_Fond o) => o.c.teinte != c.teinte || o.c.nuit != c.nuit;
}
