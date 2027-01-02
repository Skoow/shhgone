import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/anneau.dart';
import '../commun/composants.dart';
import '../commun/page.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Trois écrans après la création du compte : ce que l'app a de différent.
class EcranGuide extends StatefulWidget {
  const EcranGuide({super.key});
  @override
  State<EcranGuide> createState() => _EcranGuideState();
}

class _EcranGuideState extends State<EcranGuide> with SingleTickerProviderStateMixin {
  static const _dits = [
    ("Ça s'efface", "Une durée par message, puis il s'efface des deux côtés."),
    (
      "Le contour, c'est le temps",
      'Le contour se vide autour du message. Une fois vide, le message est supprimé des deux téléphones et de nos '
          'serveurs.',
    ),
    ('Et bien plus', 'Tout est chiffré sur le téléphone. Nos serveurs ne peuvent rien lire ni écouter.'),
  ];
  late final _temps = AnimationController(vsync: this, duration: const Duration(milliseconds: 11200));
  var _pas = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Sans mouvement, chaque scène s'arrête à un moment où elle se comprend.
    MediaQuery.disableAnimationsOf(context) ? _temps.value = .46 : _temps.repeat();
  }

  @override
  void dispose() {
    _temps.dispose();
    super.dispose();
  }

  void _suite() {
    if (_pas == 2) return Navigator.of(context).pop();
    setState(() => _pas++);
    if (_temps.isAnimating) _temps.repeat();
    _temps.value = _temps.isAnimating ? 0 : .46;
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final (titre, texte) = _dits[_pas];
    return PopScope(
      canPop: _pas == 0,
      onPopInvokedWithResult: (fait, _) => fait ? null : setState(() => _pas--),
      child: ColoredBox(
        color: c.fond,
        // Déjà grand : au-delà, le texte pousserait le bouton hors de l'écran.
        child: MediaQuery.withClampedTextScaling(
          maxScaleFactor: 1.5,
          child: Padding(
            padding: EdgeInsets.fromLTRB(26, margeHaut(context) + 4, 26, max(34, margeBas(context) + 14)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Align(
                  alignment: Alignment.centerRight,
                  child: Touche(
                    onTap: () => Navigator.of(context).pop(),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 11),
                      child: Text('Passer', style: style(16, 600, c.gris)),
                    ),
                  ),
                ),
                Expanded(
                  child: ExcludeSemantics(
                    child: Center(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: AnimatedBuilder(
                          animation: _temps,
                          builder: (_, _) {
                            final t = _temps.value * 11.2;
                            return switch (_pas) {
                              0 => _Fil(t),
                              1 => _Contour((t % 5.6) / 5),
                              _ => const _Reste(),
                            };
                          },
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Semantics(
                  header: true,
                  child: Text(
                    titre,
                    textAlign: TextAlign.center,
                    style: style(30, 700, c.encre, -.6).copyWith(height: 1.15),
                  ),
                ),
                const SizedBox(height: 10),
                Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 290, minHeight: 66),
                    child: Text(
                      texte,
                      textAlign: TextAlign.center,
                      style: style(16, 400, c.gris).copyWith(height: 1.4),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  spacing: 7,
                  children: [
                    for (var i = 0; i < 3; i++)
                      AnimatedContainer(
                        duration: t3,
                        curve: vite,
                        width: i == _pas ? 22 : 7,
                        height: 7,
                        decoration: BoxDecoration(
                          color: i == _pas ? c.action : c.trait,
                          borderRadius: BorderRadius.circular(4),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 40),
                Gros(_pas < 2 ? 'Continuer' : "C'est parti", onTap: _suite),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Une discussion en accéléré : chaque message arrive, son temps se vide, il s'efface.
class _Fil extends StatelessWidget {
  const _Fil(this.t);
  final double t;

  static const _l = [
    (true, 'On se voit à 20 h\u202F?'),
    (false, "Oui, j'apporte le dessert"),
    (true, 'Le code\u202F: 4817'),
    (false, 'Merci, à ce soir\u202F!'),
  ];

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return SizedBox(
      width: 340,
      height: 300,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.end,
        children: [
          for (final (i, (moi, texte)) in _l.indexed)
            if ((t - .4 - i * 1.3) case final a when a > 0 && a < 5.3)
              Opacity(
                opacity: min(a / .25, (5.3 - a) / .3).clamp(0, 1),
                child: Align(
                  alignment: moi ? Alignment.centerRight : Alignment.centerLeft,
                  heightFactor: a > 5 ? (5.3 - a) / .3 : 1,
                  child: Container(
                    margin: const EdgeInsets.symmetric(vertical: 4),
                    padding: const EdgeInsets.fromLTRB(14, 8, 8, 8),
                    decoration: BoxDecoration(
                      color: moi ? c.envoyee : c.recue,
                      borderRadius: BorderRadius.circular(21).copyWith(
                        bottomRight: moi ? const Radius.circular(6) : null,
                        bottomLeft: moi ? null : const Radius.circular(6),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      spacing: 3,
                      children: [
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: Text(texte, style: style(16.5, 450, const Color(0xFFFFFFFF))),
                        ),
                        CustomPaint(
                          painter: ContourTemps(1 - a / 5, const Color(0xFFFFFFFF)),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            child: Text('18:06', style: style(12.5, 500, const Color(0xE6FFFFFF))),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

class _Contour extends StatelessWidget {
  const _Contour(this.q);

  /// L'avancée : le contour se vide, puis le message s'efface.
  final double q;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), vu = min(q / .05, (.9 - q) / .09).clamp(0.0, 1.0);
    return Opacity(
      opacity: vu,
      child: Transform.scale(
        scale: .92 + .08 * vu,
        child: CustomPaint(
          painter: _Bord(1 - ((q - .06) / .74).clamp(0, 1), c.action, c.trait),
          child: Container(
            margin: const EdgeInsets.all(9),
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 18),
            decoration: BoxDecoration(color: c.envoyee, borderRadius: BorderRadius.circular(26)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              spacing: 4,
              children: [
                Text('Le code\u202F: 4817', style: style(22, 560, const Color(0xFFFFFFFF))),
                Text('18:06', style: style(14, 400, const Color(0xCCFFFFFF))),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Bord extends CustomPainter {
  _Bord(this.part, this.ton, this.creux);
  final double part;
  final Color ton, creux;

  @override
  void paint(Canvas z, Size t) {
    final m = tour(t, 2, 32).computeMetrics().first;
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 4.5
      ..color = creux;
    z.drawPath(m.extractPath(0, m.length), p);
    if (part > 0) z.drawPath(m.extractPath(m.length * (1 - part), m.length), p..color = ton);
  }

  @override
  bool shouldRepaint(_Bord o) => o.part != part || o.ton != ton;
}

class _Reste extends StatelessWidget {
  const _Reste();

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      spacing: 12,
      children: [
        for (final (icone, nom) in const [
          ('phone!', 'Appels chiffrés'),
          ('map-pin', 'Position partagée au choix'),
          ('eye', 'Photo à vue unique'),
        ])
          Container(
            padding: const EdgeInsets.fromLTRB(15, 14, 22, 14),
            decoration: BoxDecoration(
              color: c.carte,
              borderRadius: BorderRadius.circular(22),
              boxShadow: const [BoxShadow(color: Color(0x140F1C44), blurRadius: 24, offset: Offset(0, 8))],
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 13,
              children: [
                Container(
                  width: 36,
                  height: 36,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: c.envoyee, borderRadius: BorderRadius.circular(12)),
                  child: Ic(icone, taille: 20, couleur: const Color(0xFFFFFFFF)),
                ),
                Text(nom, style: style(17, 580, c.encre)),
              ],
            ),
          ),
      ],
    );
  }
}
