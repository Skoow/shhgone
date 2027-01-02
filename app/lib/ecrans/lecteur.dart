import 'dart:async';

import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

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

/// Un appel enregistré, écouté sur sa ligne : lecture, onde, temps. Ouverte, elle montre les commandes.
class PisteEnregistrement extends StatefulWidget {
  const PisteEnregistrement(this.a, {super.key, this.de, required this.ouvert, required this.onOuvre});
  final Appel a;

  /// Avec qui, dans la liste de tous les appels ; rien dans l'historique d'une personne.
  final Discussion? de;
  final bool ouvert;
  final ValueChanged<bool> onOuvre;

  @override
  State<PisteEnregistrement> createState() => _PisteEnregistrementState();
}

class _PisteEnregistrementState extends State<PisteEnregistrement> {
  static const _vitesses = [1.0, 1.5, 2.0];
  static const _pas = Duration(milliseconds: 100);
  var _place = Duration.zero, _vitesse = 0;
  Timer? _temps;

  Vocal get _son => widget.a.enregistrement!;
  Duration get _total => _son.duree;

  @override
  void didUpdateWidget(PisteEnregistrement o) {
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
    });
    setState(() {});
  }

  void _supprime() {
    final s = Donnees.lis(context), id = widget.a.id, v = _son;
    s.effaceEnregistrement(id);
    dit(context, 'Enregistrement supprimé', icone: 'trash', annule: () => s.remetsEnregistrement(id, v));
  }

  void _nomme() {
    final s = Donnees.lis(context), id = widget.a.id;
    feuille<void>(
      context,
      titre: "Nommer l'enregistrement",
      contenu: (_) => _Nommer(_son.nom, (n) => s.nommeEnregistrement(id, n)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), w = widget, joue = _temps != null, d = w.de, nom = _son.nom;
    final n = Donnees.lis(context).maintenant, date = '${jour(w.a.heure, n)}, ${hm(w.a.heure)}';
    final petit = style(13, 500, c.gris);
    final lu = [?d?.nom, if (nom.isNotEmpty) nom else if (d == null) date].join(', ');
    final titre = Text.rich(
      TextSpan(
        text: d?.nom ?? (nom.isEmpty ? date : nom),
        children: [if (d != null && nom.isNotEmpty) TextSpan(text: '  –  $nom', style: style(16, 450, c.gris))],
      ),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: style(16, 600, c.encre).copyWith(height: 1.4),
    );
    Widget bouton(List<Widget> e, VoidCallback onTap, {required String nom}) => Flexible(
      child: Touche(
        nom: nom,
        onTap: onTap,
        child: Container(
          width: 66,
          height: 36,
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 4),
          decoration: BoxDecoration(color: c.encre.withValues(alpha: .07), borderRadius: BorderRadius.circular(19)),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Row(spacing: 4, children: e),
          ),
        ),
      ),
    );
    Text mot(String t, [Color? ton]) => Text(t, style: style(14, 650, ton ?? c.encre));
    return Column(
      children: [
        Row(
          children: [
            if (d != null) ...[AvatarDiscussion(d, moi: Donnees.lis(context).moi.id), const SizedBox(width: 12)],
            Expanded(
              child: Column(
                spacing: 5,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Touche(
                          nom: '$lu. ${nom.isEmpty ? 'Nommer' : 'Renommer'}',
                          retrait: 1,
                          onTap: _nomme,
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 2),
                            child: Row(
                              children: [
                                Flexible(child: titre),
                                Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 12),
                                  child: Ic('pencil-simple', taille: 17, couleur: c.gris),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      if (d != null || nom.isNotEmpty)
                        Text(d != null ? hm(w.a.heure) : date, style: style(13, 400, c.gris)),
                    ],
                  ),
                  Row(
                    children: [
                      Touche(
                        nom: joue ? 'Pause' : "Lire l'enregistrement",
                        onTap: _bascule,
                        retrait: .92,
                        child: AnimatedContainer(
                          duration: t2,
                          width: 32,
                          height: 32,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: joue ? c.action : c.action.withValues(alpha: .14),
                            shape: BoxShape.circle,
                          ),
                          child: Ic(joue ? 'pause!' : 'play!', taille: 16, couleur: joue ? c.sur : c.action),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Onde(
                          _son.onde,
                          haut: 26,
                          part: _place.inMilliseconds / _total.inMilliseconds,
                          onVa: (p) {
                            w.onOuvre(true);
                            _va(_total * p);
                          },
                        ),
                      ),
                      const SizedBox(width: 10),
                      MediaQuery.withClampedTextScaling(
                        maxScaleFactor: 1.5,
                        child: Row(
                          children: [
                            if (w.ouvert) ...[
                              Text(
                                chrono(_place),
                                style: style(
                                  13,
                                  650,
                                  c.action,
                                ).copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
                              ),
                              Text(' / ', style: petit),
                            ],
                            Text(chrono(_total), style: petit),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
        Deplie(
          ouvert: w.ouvert,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 7,
            children: [
              bouton(nom: 'Reculer de 15 secondes', [
                Ic('arrow-counter-clockwise', taille: 19, couleur: c.encre),
                mot('15'),
              ], () => _va(_place - const Duration(seconds: 15))),
              bouton(nom: 'Vitesse ${const ['1', '1,5', '2'][_vitesse]}', [
                mot('${const ['1', '1,5', '2'][_vitesse]}×'),
              ], () => setState(() => _vitesse = (_vitesse + 1) % _vitesses.length)),
              bouton(nom: 'Avancer de 15 secondes', [
                mot('15'),
                Ic('arrow-clockwise', taille: 19, couleur: c.encre),
              ], () => _va(_place + const Duration(seconds: 15))),
              bouton(nom: "Supprimer l'enregistrement", [Ic('trash', taille: 19, couleur: c.danger)], _supprime),
            ],
          ),
        ),
      ],
    );
  }
}

/// Un nom pour s'y retrouver, gardé à mesure qu'il s'écrit et visible de soi seul.
class _Nommer extends StatefulWidget {
  const _Nommer(this.nom, this.onNom);
  final String nom;
  final ValueChanged<String> onNom;

  @override
  State<_Nommer> createState() => _NommerState();
}

class _NommerState extends State<_Nommer> {
  late final _texte = TextEditingController(text: widget.nom);
  final _foyer = FocusNode();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _foyer.requestFocus());
  }

  @override
  void dispose() {
    _texte.dispose();
    _foyer.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Case(
        icone: 'pencil-simple',
        child: Champ(
          texte: _texte,
          foyer: _foyer,
          indice: 'Nom : problème de tuyau…',
          nom: 'Nom, visible par vous seul',
          max: 40,
          taille: 17,
          onChanged: (t) => widget.onNom(t.trim()),
          onValide: (_) => Navigator.of(context).pop(),
        ),
      ),
      const SizedBox(height: 18),
      Gros('Terminé', onTap: () => Navigator.of(context).pop()),
    ],
  );
}
