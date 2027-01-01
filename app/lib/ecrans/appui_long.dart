import 'dart:math';
import 'dart:ui';

import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/emoji.dart';
import '../commun/tant_que.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'emojis.dart';

class Entree {
  const Entree(this.icone, this.nom, this.fait, {this.danger = false});
  final String icone, nom;
  final VoidCallback fait;
  final bool danger;
}

/// Un appui long, partout le même : ce que l'on tient reste net et se soulève ; ses [gestes] tiennent dans une colonne
/// étroite en verre, ce qui efface en dernier. [onReagit] : les émojis rapides, au-dessus.
Future<void> appuiLong(
  BuildContext context, {
  required Rect place,
  bool droite = false,
  required Widget objet,
  required List<Entree> gestes,
  Set<String> miennes = const {},
  ValueChanged<String>? onReagit,
  VoidCallback? onAutres,
  Presence? tant,
}) {
  final th = context.getInheritedWidgetOfExactType<Th>()!;
  return Navigator.of(context).push(
    _Menu(
      (x) => Th(
        c: th.c,
        police: th.police,
        child: TantQue(
          tant ?? (_) => true,
          child: _Pose(
            place: place,
            droite: droite,
            objet: objet,
            emojis: onReagit == null ? null : _Emojis(miennes, onReagit, onAutres!),
            panneau: _Panneau(gestes),
          ),
        ),
      ),
    ),
  );
}

void _puis(BuildContext context, VoidCallback f) {
  Navigator.of(context).pop();
  f();
}

class _Menu extends PopupRoute<void> {
  _Menu(this.corps);
  final WidgetBuilder corps;

  @override
  Color? get barrierColor => null;
  @override
  bool get barrierDismissible => true;
  @override
  String get barrierLabel => 'Fermer';
  @override
  Duration get transitionDuration => t3;
  @override
  Duration get reverseTransitionDuration => t2;

  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) =>
      Semantics(scopesRoute: true, explicitChildNodes: true, child: corps(context));
}

class _Pose extends StatelessWidget {
  const _Pose({
    required this.place,
    required this.droite,
    required this.objet,
    required this.emojis,
    required this.panneau,
  });
  final Rect place;
  final bool droite;
  final Widget objet, panneau;
  final Widget? emojis;

  @override
  Widget build(BuildContext context) {
    final a = CurvedAnimation(parent: ModalRoute.of(context)!.animation!, curve: vite, reverseCurve: vite.flipped);
    final c = Th.of(context), calme = MediaQuery.disableAnimationsOf(context);
    Widget vient(Widget e, double y) => AnimatedBuilder(
      animation: a,
      builder: (_, e) => Opacity(
        opacity: a.value,
        child: Transform.scale(
          scale: calme ? 1 : .86 + .14 * a.value,
          alignment: Alignment(droite ? .6 : -.6, y),
          child: e,
        ),
      ),
      child: e,
    );
    return Stack(
      children: [
        Positioned.fill(
          child: IgnorePointer(
            child: AnimatedBuilder(
              animation: a,
              builder: (_, _) => BackdropFilter(
                filter: ImageFilter.blur(sigmaX: 3 * a.value, sigmaY: 3 * a.value),
                child: ColoredBox(
                  color: c.nuit
                      ? Color.fromRGBO(0, 0, 0, .42 * a.value)
                      : melange(c.fond, const Color(0xFF3B475C), .6).withValues(alpha: .36 * a.value),
                ),
              ),
            ),
          ),
        ),
        CustomMultiChildLayout(
          delegate: _Places(place, droite, MediaQuery.paddingOf(context), a, emojis: emojis != null),
          children: [
            LayoutId(
              id: _Id.objet,
              child: ExcludeSemantics(child: IgnorePointer(child: _Coupe(place.height, objet))),
            ),
            LayoutId(id: _Id.panneau, child: vient(panneau, -1)),
            if (emojis != null) LayoutId(id: _Id.emojis, child: vient(emojis!, 1)),
          ],
        ),
      ],
    );
  }
}

/// Ce que l'on tient, estompé en bas s'il est trop long pour tenir avec son menu.
class _Coupe extends StatelessWidget {
  const _Coupe(this.haut, this.child);
  final double haut;
  final Widget child;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (_, b) => b.maxHeight >= haut
        ? OverflowBox(alignment: Alignment.topCenter, maxHeight: haut, child: child)
        : ShaderMask(
            blendMode: BlendMode.dstIn,
            shaderCallback: const LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Color(0xFF000000), Color(0x00000000)],
              stops: [.8, 1],
            ).createShader,
            child: ClipRect(
              child: OverflowBox(alignment: Alignment.topCenter, maxHeight: haut, child: child),
            ),
          ),
  );
}

enum _Id { objet, panneau, emojis }

/// Ce que l'on tient ne quitte sa place que si le menu manque d'en avoir une.
class _Places extends MultiChildLayoutDelegate {
  _Places(this.r, this.droite, this.bords, this.a, {required this.emojis}) : super(relayout: a);
  final Rect r;
  final bool droite, emojis;
  final EdgeInsets bords;
  final Animation<double> a;

  @override
  void performLayout(Size t) {
    final haut = bords.top + 12, bas = t.height - bords.bottom - 12;
    final e = emojis ? layoutChild(_Id.emojis, BoxConstraints.loose(t)) : Size.zero;
    final he = emojis ? e.height + 8 : 0.0;
    final bord = t.width <= 350 ? 8.0 : 12.0;
    final p = layoutChild(
      _Id.panneau,
      BoxConstraints(maxWidth: t.width - 2 * bord, maxHeight: max(120, bas - haut - he - 10 - min(r.height, 56))),
    );
    final h = min(r.height, max(0.0, bas - haut - he - p.height - 10));
    final y = max(haut + he, min(r.top, bas - p.height - 10 - h));
    layoutChild(_Id.objet, BoxConstraints.tight(Size(r.width, h)));
    positionChild(_Id.objet, Offset(r.left, r.top + (y - r.top) * a.value));
    double x(Size q) => droite ? t.width - bord - q.width : max(bord, r.left);
    positionChild(_Id.panneau, Offset(x(p).clamp(bord, t.width - bord - p.width), y + h + 10));
    if (emojis) positionChild(_Id.emojis, Offset(x(e).clamp(0, max(0, t.width - 12 - e.width)), y - he));
  }

  @override
  bool shouldRelayout(_Places o) => o.r != r || o.bords != bords || o.emojis != emojis;
}

class _Emojis extends StatelessWidget {
  const _Emojis(this.miennes, this.onReagit, this.onAutres);
  final Set<String> miennes;
  final ValueChanged<String> onReagit;
  final VoidCallback onAutres;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), large = MediaQuery.sizeOf(context).width <= 350 ? 40.0 : 44.0;
    Widget un(String nom, VoidCallback f, Widget child, {bool? choisi, Color? fond}) => Touche(
      nom: nom,
      choisi: choisi,
      retrait: .85,
      onTap: () => _puis(context, f),
      child: SizedBox(
        width: large,
        height: 44,
        child: Center(
          child: Container(
            width: fond == null ? large : 36,
            height: fond == null ? 44 : 36,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: fond, shape: BoxShape.circle),
            child: child,
          ),
        ),
      ),
    );
    return Verre(
      rayon: 28,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final e in rapides)
              un(
                'Réagir : ${tousEmojis[e]!.$1}',
                () => onReagit(e),
                Emoji(e, taille: 30),
                choisi: miennes.contains(e),
                fond: miennes.contains(e) ? melange(c.action, c.carte, .18) : null,
              ),
            un('Réagir avec un autre émoji', onAutres, Ic('plus', taille: 18, couleur: c.action), fond: c.creuxGlace),
          ],
        ),
      ),
    );
  }
}

class _Panneau extends StatelessWidget {
  const _Panneau(this.gestes);
  final List<Entree> gestes;

  static const _haut = 38.0, _corps = 15.0, _dessin = 16.0, _rond = 28.0, _rayon = 23.0;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    Widget geste(Entree x) {
      final ton = x.danger ? melange(c.danger, c.encre, .6) : c.encre;
      return Touche(
        nom: x.nom,
        onTap: () => _puis(context, x.fait),
        child: Container(
          constraints: const BoxConstraints(minHeight: _haut),
          padding: const EdgeInsets.only(left: 5, right: 16),
          child: Row(
            spacing: 10,
            children: [
              Container(
                width: _rond,
                height: _rond,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: x.danger ? c.danger.withValues(alpha: .14) : c.creuxGlace,
                  shape: BoxShape.circle,
                ),
                child: Ic(x.icone, taille: _dessin, couleur: ton),
              ),
              Flexible(child: Text(x.nom, style: style(_corps, 530, ton))),
            ],
          ),
        ),
      );
    }

    return Verre(
      rayon: _rayon,
      glace: Glace.appui,
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(5),
        child: IntrinsicWidth(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final (i, x) in gestes.indexed) ...[
                if (x.danger && i > 0)
                  Container(
                    height: 1,
                    margin: const EdgeInsets.symmetric(horizontal: 11, vertical: 4),
                    color: c.creuxGlace,
                  ),
                geste(x),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
