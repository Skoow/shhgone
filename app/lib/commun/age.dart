import 'dart:math';

import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import 'annonce.dart';
import 'composants.dart';
import 'donnees.dart';
import 'temps.dart';

const _couleurs = [
  Color(0xFF8A97B8),
  Color(0xFF2F7DF0),
  Color(0xFF0E9AA7),
  Color(0xFF1E9E62),
  Color(0xFF8C5BFF),
  Color(0xFFE0559A),
  Color(0xFFF0803C),
];

/// Les mois entiers depuis la création d'un compte.
int moisDepuis(DateTime d, DateTime n) => max(0, (n.year - d.year) * 12 + n.month - d.month - (n.day < d.day ? 1 : 0));

/// L'âge d'un compte : ses années au centre d'un hexagone, une facette de plus tous les deux mois.
class Age extends StatelessWidget {
  const Age(this.depuis, {super.key, this.fond});
  final DateTime depuis;

  /// Ce qu'il y a dessous, entre les facettes ; sans lui, le fond de la page.
  final Color? fond;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), m = moisDepuis(depuis, Donnees.of(context).maintenant);
    final ans = m ~/ 12, k = ans > 9 ? const Color(0xFFDFA100) : _couleurs[min(ans, 6)];
    final mot = 'Sur Shhgone depuis ${mois(depuis)} ${depuis.year}';
    return Touche(
      nom: mot,
      onTap: () => dit(context, mot, icone: 'info'),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(7, 7, 0, 7),
        child: CustomPaint(
          size: const Size.square(24),
          painter: _Hexagone(
            ans: ans,
            facettes: m % 12 ~/ 2 + 1,
            couleur: c.nuit ? Color.lerp(k, const Color(0xFFFFFFFF), .22)! : k,
            fond: fond ?? c.fond,
            police: DefaultTextStyle.of(context).style,
          ),
        ),
      ),
    );
  }
}

class _Hexagone extends CustomPainter {
  _Hexagone({
    required this.ans,
    required this.facettes,
    required this.couleur,
    required this.fond,
    required this.police,
  });
  final int ans, facettes;
  final Color couleur, fond;
  final TextStyle police;

  @override
  void paint(Canvas z, Size t) {
    const r = 26 / 24;
    final o = t.center(Offset.zero);
    Offset coin(int i) => o + Offset.fromDirection((i * 60 - 90) * pi / 180, 11 * r);
    for (var i = 0; i < 6; i++) {
      final p = Path()..addPolygon([o, coin(i), coin(i + 1)], true);
      z
        ..drawPath(p, Paint()..color = i < facettes ? couleur : couleur.withValues(alpha: .24))
        ..drawPath(
          p,
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = r
            ..color = fond,
        );
    }
    if (ans == 0) return;
    z.drawCircle(o, 6.6 * r, Paint()..color = fond);
    final n = TextPainter(
      text: TextSpan(
        text: '$ans',
        style: police.merge(style((ans > 9 ? 9 : 10.5) * r, 750, couleur)).copyWith(height: 1),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    n.paint(z, o - Offset(n.width / 2, n.height / 2));
  }

  @override
  bool shouldRepaint(_Hexagone x) => x.ans != ans || x.facettes != facettes || x.couleur != couleur || x.fond != fond;
}
