import 'package:flutter/widgets.dart';

import '../modele/reglages.dart' show Idee;
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'composants.dart';
import 'tant_que.dart';

/// Une feuille qui monte du bas : on la ferme en la tirant, en touchant dehors ou par la croix, sauf si elle [retient].
Future<T?> feuille<T>(
  BuildContext context, {
  String? titre,
  List<Idee>? info,
  Widget? suite,
  bool retient = false,
  Presence? tant,
  required WidgetBuilder contenu,
}) {
  final th = context.dependOnInheritedWidgetOfExactType<Th>()!;
  return Navigator.of(context).push(
    _Feuille<T>(
      // Une feuille ouverte depuis une autre n'assombrit pas deux fois.
      context.findAncestorWidgetOfExactType<_Corps>() == null
          ? Color(th.c.nuit ? 0x8C000000 : 0x380B1A33)
          : const Color(0x00000000),
      (x) => Th(
        c: th.c,
        police: th.police,
        child: PopScope(
          canPop: !retient,
          child: TantQue(
            tant ?? (_) => true,
            child: _Corps(titre: titre, info: info, suite: suite, retient: retient, contenu: contenu),
          ),
        ),
      ),
    ),
  );
}

class _Feuille<T> extends PopupRoute<T> {
  _Feuille(this.voile, this.corps);
  final Color voile;
  final WidgetBuilder corps;

  @override
  Color get barrierColor => voile;
  @override
  bool get barrierDismissible => true;
  @override
  String get barrierLabel => 'Fermer';
  @override
  Duration get transitionDuration => t3;

  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) => Align(
    alignment: Alignment.bottomCenter,
    child: Semantics(scopesRoute: true, explicitChildNodes: true, child: corps(context)),
  );

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) => MediaQuery.disableAnimationsOf(context)
      ? FadeTransition(opacity: animation, child: child)
      : SlideTransition(
          position: CurvedAnimation(
            parent: animation,
            curve: vite,
            reverseCurve: vite.flipped,
          ).drive(Tween(begin: const Offset(0, 1), end: Offset.zero)),
          child: child,
        );
}

class _Corps extends StatefulWidget {
  const _Corps({this.titre, this.info, this.suite, this.retient = false, required this.contenu});
  final String? titre;
  final List<Idee>? info;
  final Widget? suite;
  final bool retient;
  final WidgetBuilder contenu;

  @override
  State<_Corps> createState() => _CorpsState();
}

class _CorpsState extends State<_Corps> with SingleTickerProviderStateMixin {
  late final _bas = AnimationController(vsync: this, upperBound: 2000, duration: t2);
  var _dit = false;

  @override
  void dispose() {
    _bas.dispose();
    super.dispose();
  }

  void _lache(DragEndDetails d) {
    if (!widget.retient && (_bas.value > 110 || d.velocity.pixelsPerSecond.dy > 700)) {
      Navigator.of(context).pop();
    } else {
      _bas.animateTo(0, curve: vite);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), m = MediaQuery.of(context);
    return AnimatedBuilder(
      animation: _bas,
      builder: (_, e) => Transform.translate(offset: Offset(0, _bas.value), child: e),
      child: GestureDetector(
        onVerticalDragUpdate: (d) => _bas.value = (_bas.value + d.delta.dy).clamp(0, 2000),
        onVerticalDragEnd: _lache,
        child: Container(
          margin: EdgeInsets.fromLTRB(8, m.padding.top + 8, 8, 8 + m.viewInsets.bottom),
          constraints: const BoxConstraints(maxWidth: 520),
          child: Verre(
            rayon: 34,
            glace: Glace.feuille,
            child: Stack(
              children: [
                SingleChildScrollView(
                  padding: EdgeInsets.fromLTRB(18, 12, 18, 24 + (m.padding.bottom - 20).clamp(0, 20)),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Center(
                        child: Container(
                          width: 40,
                          height: 4,
                          margin: const EdgeInsets.only(bottom: 16),
                          decoration: BoxDecoration(
                            color: widget.retient ? null : c.trait,
                            borderRadius: BorderRadius.circular(3),
                          ),
                        ),
                      ),
                      if (widget.titre != null)
                        Padding(
                          padding: const EdgeInsets.only(right: 44, bottom: 14),
                          child: Row(
                            children: [
                              Flexible(
                                child: Semantics(
                                  header: true,
                                  child: widget.titre!.contains(' ')
                                      ? Text(widget.titre!, style: style(23, 600, c.encre, -.3))
                                      : Entier(
                                          widget.titre!,
                                          cale: Alignment.centerLeft,
                                          style: style(23, 600, c.encre, -.3),
                                        ),
                                ),
                              ),
                              if (widget.suite != null)
                                Padding(padding: const EdgeInsets.only(left: 10), child: widget.suite),
                              if (widget.info != null) Info(onTap: () => setState(() => _dit = !_dit)),
                            ],
                          ),
                        ),
                      Deplie(
                        ouvert: _dit,
                        child: Padding(
                          padding: const EdgeInsets.only(bottom: 14),
                          child: Idees(widget.info ?? const []),
                        ),
                      ),
                      if (MediaQuery.highContrastOf(context))
                        widget.contenu(context)
                      else
                        Th(
                          c: c.surGlace,
                          police: Th.policeDe(context),
                          child: Builder(builder: widget.contenu),
                        ),
                    ],
                  ),
                ),
                if (widget.titre != null && !widget.retient)
                  Positioned(
                    right: 16,
                    top: 20,
                    child: Touche(
                      nom: 'Fermer',
                      onTap: () => Navigator.of(context).pop(),
                      child: Container(
                        width: 34,
                        height: 34,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: c.creuxGlace, shape: BoxShape.circle),
                        child: Ic('x', taille: 17, couleur: c.encre),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Ce que dit un « i » : une idée par ligne.
class Idees extends StatelessWidget {
  const Idees(this.l, {super.key, this.teinte = false});
  final List<Idee> l;

  /// Dépliée sous une ligne de réglage : son propre fond l'en détache.
  final bool teinte;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      padding: teinte
          ? const EdgeInsets.symmetric(horizontal: 14, vertical: 12)
          : const EdgeInsets.symmetric(horizontal: 15, vertical: 14),
      decoration: BoxDecoration(
        color: teinte ? melange(c.action, c.carte, .09) : c.creux,
        borderRadius: BorderRadius.circular(teinte ? 16 : 20),
      ),
      child: Column(
        spacing: teinte ? 8 : 10,
        children: [
          for (final (icone, fort, suite) in l)
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 11,
              children: [
                Ic(icone, taille: 20, couleur: c.action),
                Expanded(
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(text: fort, style: style(15, 620, c.encre)),
                        TextSpan(text: ' $suite', style: style(15, 400, c.gris)),
                      ],
                    ),
                    style: const TextStyle(height: 1.35),
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

/// Ouvre ou ferme sur place, sans saut.
class Deplie extends StatelessWidget {
  const Deplie({super.key, required this.ouvert, required this.child});
  final bool ouvert;
  final Widget child;

  @override
  Widget build(BuildContext context) => AnimatedSize(
    duration: t2,
    curve: vite,
    alignment: Alignment.topCenter,
    child: ouvert ? child : const SizedBox(width: double.infinity),
  );
}

/// Une liste de choix : un seul est coché, le toucher le prend et ferme la feuille.
class ListeChoix extends StatelessWidget {
  const ListeChoix({super.key, required this.valeurs, required this.choisi, required this.onChoix});
  final List<String> valeurs;
  final int choisi;
  final ValueChanged<int> onChoix;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      children: [
        for (final (i, v) in valeurs.indexed)
          Touche(
            choisi: i == choisi,
            onTap: () {
              onChoix(i);
              Navigator.of(context).pop();
            },
            child: Container(
              constraints: const BoxConstraints(minHeight: 52),
              decoration: BoxDecoration(
                border: i == 0 ? null : Border(top: BorderSide(color: c.trait)),
              ),
              child: Row(
                children: [
                  Expanded(child: Text(v, style: style(16, 500, c.encre))),
                  Rad(i == choisi),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class Rad extends StatelessWidget {
  const Rad(this.oui, {super.key});
  final bool oui;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return AnimatedContainer(
      duration: t2,
      width: 26,
      height: 26,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: oui ? c.action : null,
        border: oui ? null : Border.all(color: c.gris.withValues(alpha: .6), width: 2),
      ),
      child: oui ? Ic('check', taille: 16, couleur: c.sur) : null,
    );
  }
}
