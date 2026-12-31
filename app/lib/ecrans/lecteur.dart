import 'dart:async';

import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';

/// Une onde où l'on se déplace au doigt.
class Onde extends StatelessWidget {
  const Onde(this.hauteurs, {super.key, required this.part, this.onVa, this.plein, this.vide, this.haut = 34});
  final List<double> hauteurs;
  final double part, haut;
  final ValueChanged<double>? onVa;
  final Color? plein, vide;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    void va(Offset o) => onVa?.call((o.dx / context.size!.width).clamp(0, 1));
    return Semantics(
      slider: true,
      label: 'Position',
      value: '${(part * 100).round()} %',
      increasedValue: onVa == null ? null : '${((part + .1).clamp(0, 1) * 100).round()} %',
      decreasedValue: onVa == null ? null : '${((part - .1).clamp(0, 1) * 100).round()} %',
      onIncrease: onVa == null ? null : () => onVa!((part + .1).clamp(0, 1)),
      onDecrease: onVa == null ? null : () => onVa!((part - .1).clamp(0, 1)),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        excludeFromSemantics: true,
        onTapDown: onVa == null ? null : (d) => va(d.localPosition),
        onHorizontalDragUpdate: onVa == null ? null : (d) => va(d.localPosition),
        child: CustomPaint(
          size: Size(double.infinity, haut),
          painter: _Onde(hauteurs, part, plein ?? c.action, vide ?? c.action.withValues(alpha: .3)),
        ),
      ),
    );
  }
}

class _Onde extends CustomPainter {
  _Onde(this.h, this.part, this.plein, this.vide);
  final List<double> h;
  final double part;
  final Color plein, vide;

  @override
  void paint(Canvas z, Size t) {
    final m = t.height / 2, pas = t.width / (h.length - 1);
    final p = Path()..moveTo(0, m);
    // Une forme continue, arrondie : le dessus, puis le dessous.
    for (final sens in [-1, 1]) {
      final ordre = sens < 0 ? [for (var i = 0; i < h.length; i++) i] : [for (var i = h.length - 1; i >= 0; i--) i];
      for (var k = 0; k < ordre.length; k++) {
        final i = ordre[k], y = m + sens * h[i] * m;
        if (k == 0) {
          p.lineTo(i * pas, y);
        } else {
          final j = ordre[k - 1], x = (i + j) / 2 * pas;
          p.cubicTo(x, m + sens * h[j] * m, x, y, i * pas, y);
        }
      }
    }
    p.close();
    z.drawPath(p, Paint()..color = vide);
    z
      ..save()
      ..clipRect(Rect.fromLTWH(0, 0, t.width * part, t.height))
      ..drawPath(p, Paint()..color = plein)
      ..restore();
    if (part > 0) z.drawRect(Rect.fromLTWH(t.width * part - 1, 0, 2, t.height), Paint()..color = plein);
  }

  @override
  bool shouldRepaint(_Onde o) => o.part != part || o.plein != plein || o.h != h;
}

/// Un appel enregistré, écouté sur sa ligne.
class LigneEnregistrement extends StatefulWidget {
  const LigneEnregistrement(this.a, {super.key, required this.d, required this.ouvert, required this.onOuvre});
  final Appel a;
  final Discussion d;
  final bool ouvert;
  final ValueChanged<bool> onOuvre;

  @override
  State<LigneEnregistrement> createState() => _LigneEnregistrementState();
}

class _LigneEnregistrementState extends State<LigneEnregistrement> {
  static const _vitesses = [1.0, 1.5, 2.0];
  static const _pas = Duration(milliseconds: 100);
  var _place = Duration.zero, _vitesse = 0;
  Timer? _temps;

  Duration get _total => widget.a.enregistrement!.duree;

  @override
  void didUpdateWidget(LigneEnregistrement o) {
    super.didUpdateWidget(o);
    if (o.ouvert && !widget.ouvert) _arrete();
  }

  @override
  void dispose() {
    _temps?.cancel();
    super.dispose();
  }

  void _arrete() {
    _temps?.cancel();
    _temps = null;
  }

  void _va(Duration d) => setState(() => _place = d < Duration.zero ? Duration.zero : (d > _total ? _total : d));

  void _bascule() {
    if (_temps != null) return setState(_arrete);
    widget.onOuvre(true);
    _temps = Timer.periodic(_pas, (_) {
      _va(_place + _pas * _vitesses[_vitesse]);
      if (_place < _total) return;
      _arrete();
      _place = Duration.zero;
      widget.onOuvre(false);
    });
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), w = widget, joue = _temps != null;
    Widget bouton(String nom, Widget e, VoidCallback onTap) => Touche(
      nom: nom,
      onTap: onTap,
      child: Container(
        height: 32,
        constraints: const BoxConstraints(minWidth: 46),
        padding: const EdgeInsets.symmetric(horizontal: 10),
        decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(16)),
        child: Center(widthFactor: 1, child: e),
      ),
    );
    Text mot(String t) => Text(t, style: style(13.5, 600, c.encre));
    return Container(
      margin: const EdgeInsets.fromLTRB(14, 0, 14, 7),
      padding: const EdgeInsets.fromLTRB(12, 9, 12, 9),
      decoration: BoxDecoration(color: melange(c.encre, c.fondListe, .05), borderRadius: BorderRadius.circular(20)),
      child: Column(
        children: [
          Row(
            children: [
              AvatarDiscussion(w.d, moi: Donnees.lis(context).moi.id),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            w.d.nom,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: style(17, 600, c.encre).copyWith(height: 1.3),
                          ),
                        ),
                        Text(hm(w.a.heure), style: style(13.5, 400, c.gris)),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Onde(
                      w.a.enregistrement!.onde,
                      haut: 24,
                      part: _place.inMilliseconds / _total.inMilliseconds,
                      onVa: (p) {
                        w.onOuvre(true);
                        _va(_total * p);
                      },
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Touche(
                nom: joue ? 'Pause' : 'Écouter',
                onTap: _bascule,
                retrait: .92,
                child: AnimatedContainer(
                  duration: t2,
                  width: 42,
                  height: 42,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: joue ? c.action : c.action.withValues(alpha: .13),
                    shape: BoxShape.circle,
                  ),
                  child: Ic(joue ? 'pause!' : 'play!', taille: 22, couleur: joue ? c.sur : c.action),
                ),
              ),
            ],
          ),
          Deplie(
            ouvert: w.ouvert,
            child: Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  SizedBox(width: 44, child: Text(chrono(_place), style: style(13.5, 600, c.action))),
                  bouton(
                    'Reculer de 15 secondes',
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      spacing: 3,
                      children: [
                        Ic('arrow-counter-clockwise', taille: 16, couleur: c.encre),
                        mot('15'),
                      ],
                    ),
                    () => _va(_place - const Duration(seconds: 15)),
                  ),
                  bouton(
                    'Vitesse',
                    mot('${const ['1', '1,5', '2'][_vitesse]}×'),
                    () => setState(() => _vitesse = (_vitesse + 1) % _vitesses.length),
                  ),
                  bouton(
                    'Avancer de 15 secondes',
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      spacing: 3,
                      children: [
                        mot('15'),
                        Ic('arrow-clockwise', taille: 16, couleur: c.encre),
                      ],
                    ),
                    () => _va(_place + const Duration(seconds: 15)),
                  ),
                  SizedBox(
                    width: 44,
                    child: Text(chrono(_total), textAlign: TextAlign.end, style: style(13.5, 400, c.gris)),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
