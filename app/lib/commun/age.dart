import 'dart:math';

import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'annonce.dart';
import 'composants.dart';
import 'donnees.dart';
import 'temps.dart';

const _couleurs = [
  Color(0xFF5B7FD6),
  Color(0xFF2F7DF0),
  Color(0xFF0E8F9C),
  Color(0xFF1E9E62),
  Color(0xFF8C5BFF),
  Color(0xFFE0559A),
  Color(0xFFE06A26),
];

int moisDepuis(DateTime d, DateTime n) => max(0, (n.year - d.year) * 12 + n.month - d.month - (n.day < d.day ? 1 : 0));

/// L'âge du compte : les années au centre, le logo la première ; un trait de plus tous les deux mois. Dans aucun écran
/// tant que sa place n'est pas choisie.
class Age extends StatelessWidget {
  const Age(this.depuis, {super.key});
  final DateTime depuis;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), m = moisDepuis(depuis, Donnees.of(context).maintenant);
    final ans = m ~/ 12, k = ans > 9 ? const Color(0xFFC88A00) : _couleurs[min(ans, 6)];
    final ton = c.nuit ? Color.lerp(k, const Color(0xFFFFFFFF), .3)! : k;
    final mot = 'Sur Shhgone depuis ${mois(depuis)} ${depuis.year}';
    return Touche(
      nom: mot,
      onTap: () => dit(context, mot, icone: 'info'),
      child: CustomPaint(
        painter: _Traits(m % 12 ~/ 2, ton),
        child: SizedBox.square(
          dimension: 44,
          child: Center(
            child: ans == 0
                ? Logo(taille: 15, trait: 16, couleur: ton)
                : Text(
                    '$ans',
                    textScaler: TextScaler.noScaling,
                    style: style(ans > 9 ? 13.5 : 15.5, 750, ton).copyWith(height: 1),
                  ),
          ),
        ),
      ),
    );
  }
}

class _Traits extends CustomPainter {
  const _Traits(this.pleins, this.couleur);
  final int pleins;
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    final r = Rect.fromCircle(center: t.center(Offset.zero), radius: 14);
    for (var i = 0; i < 6; i++) {
      z.drawArc(
        r,
        (i * 60 - 77) * pi / 180,
        33.6 * pi / 180,
        false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeWidth = 3.4
          ..color = i < pleins ? couleur : couleur.withValues(alpha: .2),
      );
    }
  }

  @override
  bool shouldRepaint(_Traits x) => x.pleins != pleins || x.couleur != couleur;
}
