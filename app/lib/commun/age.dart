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

/// Une photo et l'âge du compte en bas à gauche, [debord] hors d'elle ; la photo reste centrée.
class AvecAge extends StatelessWidget {
  const AvecAge(this.depuis, {super.key, required this.fond, required this.debord, required this.child});

  /// Rien : pas d'âge à montrer.
  final DateTime? depuis;
  final Color fond;
  final double debord;
  final Widget child;

  @override
  Widget build(BuildContext context) => Stack(
    children: [
      Padding(padding: EdgeInsets.fromLTRB(debord + _doigt, 0, debord + _doigt, debord + _doigt), child: child),
      if (depuis case final x?) Positioned(left: 0, bottom: 0, child: _Age(x, fond)),
    ],
  );
}

/// Ce qui se touche autour du dessin.
const _doigt = 5.0;

/// Les années au centre, le logo la première ; un trait de plus tous les deux mois.
class _Age extends StatelessWidget {
  const _Age(this.depuis, this.fond);
  final DateTime depuis;
  final Color fond;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), m = moisDepuis(depuis, Donnees.of(context).maintenant);
    final ans = m ~/ 12, k = ans > 9 ? const Color(0xFFC88A00) : _couleurs[min(ans, 6)];
    final ton = c.nuit ? Color.lerp(k, const Color(0xFFFFFFFF), .3)! : k;
    final mot = 'Sur Shhgone depuis ${mois(depuis)} ${depuis.year}';
    return Touche(
      nom: mot,
      onTap: () => dit(context, mot, icone: 'info'),
      child: Padding(
        padding: const EdgeInsets.all(_doigt),
        child: Container(
          width: 36,
          height: 36,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: fond,
            shape: BoxShape.circle,
            border: Border.all(color: c.encre.withValues(alpha: .07), strokeAlign: BorderSide.strokeAlignOutside),
          ),
          child: CustomPaint(
            painter: _Traits(m % 12 ~/ 2, ton),
            child: SizedBox.square(
              dimension: 32,
              child: Center(
                child: ans == 0
                    ? Logo(taille: 13, trait: 16, couleur: ton)
                    : Text(
                        '$ans',
                        textScaler: TextScaler.noScaling,
                        style: style(ans > 9 ? 12 : 14, 750, ton).copyWith(height: 1),
                      ),
              ),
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
    final r = Rect.fromCircle(center: t.center(Offset.zero), radius: 12.5);
    for (var i = 0; i < 6; i++) {
      z.drawArc(
        r,
        (i * 60 - 77) * pi / 180,
        33.6 * pi / 180,
        false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeWidth = 3
          ..color = i < pleins ? couleur : couleur.withValues(alpha: .2),
      );
    }
  }

  @override
  bool shouldRepaint(_Traits x) => x.pleins != pleins || x.couleur != couleur;
}
