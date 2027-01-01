import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/painting.dart';

import '../modele/carte.dart';
import '../theme/oklch.dart';
import '../theme/trace.dart';
import 'plan.dart' as plan;

/// Une ville inventée, pour essayer la carte sans réseau.
class FondEssai extends Fond {
  @override
  Size get taille => const Size(390, 844);
  @override
  double metres(Offset a, Offset b, {bool rail = false}) => (a - b).distance * (rail ? 210 : 14);

  static String _nu(String t) {
    const a = 'àâäéèêëîïôöùûüç', b = 'aaaeeeeiioouuuc';
    return t
        .toLowerCase()
        .split('')
        .map((c) => a.contains(c) ? b[a.indexOf(c)] : c)
        .join()
        .replaceAll(RegExp("[-',\\s]+"), ' ')
        .trim();
  }

  static String _bas(String t) => t[0].toLowerCase() + t.substring(1);

  @override
  List<(String, Offset)> cherche(String saisi) {
    final m = RegExp(r'^(\d*)\s*(?:bis|ter)?\s*(.*)$').firstMatch(_nu(saisi))!, mots = m[2]!.split(' ');
    if (m[2]!.length < 2) return const [];
    return [
      for (final (nom, l) in plan.rues)
        if (mots.every((q) => _nu(nom).split(' ').any((z) => z.startsWith(q))))
          () {
            final n = int.tryParse(m[1]!), k = min(l.length - 1, (n ?? l.length) ~/ 2);
            final (x, y) = l[k];
            return ('${n ?? 2 * k + 1} ${_bas(nom)}', Offset(x, y));
          }(),
    ].take(4).toList();
  }

  @override
  String? adresse(Offset ou) {
    String? r;
    var pres = double.infinity;
    for (final (nom, l) in plan.rues) {
      for (final (i, (x, y)) in l.indexed) {
        final d = (Offset(x, y) - ou).distance;
        if (d < pres) {
          pres = d;
          r = '${2 * i + 1} ${_bas(nom)}';
        }
      }
    }
    return r;
  }

  static final _traces = {for (final e in plan.formes.entries) e.key: lisTrace(e.value)};

  @override
  void peins(Canvas z, {required bool nuit}) {
    Color jn(int j, int n) => Color(0xFF000000 | (nuit ? n : j));
    final sol = jn(0xEEF0F4, 0x1B2030), rue = jn(0xFFFFFF, 0x343C52), bord = jn(0xD9DDE6, 0x141826);
    void plein(String f, Color c) => z.drawPath(_traces[f]!, Paint()..color = c);
    void trait(String f, Color c, double l, [double o = 1]) => z.drawPath(
      _traces[f]!,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeWidth = l
        ..color = c.withValues(alpha: o),
    );
    z.drawRect(Offset.zero & taille, Paint()..color = sol);
    plein('eau', jn(0xBCDCF2, 0x173A55));
    plein('vert', jn(0xCFE8CF, 0x1D3A30));
    trait('fin', rue, 4);
    trait('petite', rue, 5, .8);
    final rail = _traces['rail']!.computeMetrics().first;
    for (var d = 0.0; d < rail.length; d += 8) {
      z.drawPath(
        rail.extractPath(d, d + 5),
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6
          ..color = const Color(0xFF8B93A3),
      );
    }
    plein('bat', melange(bord, sol, .62));
    trait('bat', bord, .6);
    trait('rue', rue, 11);
    trait('grande', jn(0xFFE2A6, 0x5B5236), 15);

    final encre = jn(0x5A6472, 0xC3CAD6), halo = jn(0xFFFFFF, 0x1A2130);
    (double, double, Color, bool) genre(String g) => switch (g) {
      'num' => (5.6, 500, encre, false),
      'rn' => (8, 600, encre, false),
      'lac' => (10.5, 600, jn(0x2C6E9E, 0x8CC4EA), true),
      'parc' => (8.5, 600, jn(0x2F7A45, 0x8FD3A2), false),
      _ => (9.5, 600, encre, false),
    };
    TextPainter mot(String t, String g, {bool dessous = false}) {
      final (taille, graisse, c, penche) = genre(g);
      return TextPainter(
        textDirection: TextDirection.ltr,
        text: TextSpan(
          text: t,
          style: TextStyle(
            fontFamily: 'Onest',
            fontSize: taille,
            fontVariations: [ui.FontVariation.weight(graisse)],
            fontStyle: penche ? FontStyle.italic : null,
            letterSpacing: taille * .02,
            color: dessous ? null : c,
            foreground: dessous
                ? (Paint()
                    ..style = PaintingStyle.stroke
                    ..strokeWidth = g == 'num' ? 1.2 : 2.4
                    ..strokeJoin = StrokeJoin.round
                    ..color = halo)
                : null,
          ),
        ),
      )..layout();
    }

    for (final (g, t, x, y) in plan.mots) {
      for (final d in [true, false]) {
        final p = mot(t, g, dessous: d);
        p.paint(z, Offset(x - p.width / 2, y - p.computeDistanceToActualBaseline(TextBaseline.alphabetic)));
      }
    }
    for (final (g, t, trace, part) in plan.noms) {
      final m = lisTrace(trace).computeMetrics().first;
      for (final d in [true, false]) {
        var x = m.length * part;
        for (final c in t.split('')) {
          final p = mot(c, g, dessous: d), o = m.getTangentForOffset(x + p.width / 2);
          x += p.width;
          if (o == null) break;
          z
            ..save()
            ..translate(o.position.dx, o.position.dy)
            ..rotate(-o.angle);
          p.paint(z, Offset(-p.width / 2, 3 - p.computeDistanceToActualBaseline(TextBaseline.alphabetic)));
          z.restore();
        }
      }
    }
    for (final (x, y, _, c) in plan.coins) {
      z
        ..drawCircle(Offset(x, y), 4.85, Paint()..color = const Color(0xFFFFFFFF))
        ..drawCircle(Offset(x, y), 3.55, Paint()..color = Color(c));
    }
  }
}
