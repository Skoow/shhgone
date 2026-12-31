import 'package:flutter/widgets.dart';

import 'composants.dart';

/// Une page qui arrive de la droite et repart au doigt, de n'importe où près du bord gauche.
class PageGlisse<T> extends PageRoute<T> {
  PageGlisse(this.page);
  final WidgetBuilder page;

  /// L'avancée de la page, que le doigt conduit pendant un retour.
  AnimationController get avance => controller!;

  @override
  Color? get barrierColor => null;
  @override
  String? get barrierLabel => null;
  @override
  bool get maintainState => true;
  @override
  Duration get transitionDuration => t3;

  @override
  bool canTransitionTo(TransitionRoute<dynamic> nextRoute) => nextRoute is PageGlisse;

  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) =>
      Semantics(scopesRoute: true, explicitChildNodes: true, child: page(context));

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final calme = MediaQuery.disableAnimationsOf(context), doigt = navigator?.userGestureInProgress ?? false;
    if (calme) return FadeTransition(opacity: animation, child: child);
    Animation<Offset> glisse(Animation<double> x, Offset de, Offset a) =>
        (doigt ? x : CurvedAnimation(parent: x, curve: vite, reverseCurve: vite.flipped)).drive(
          Tween(begin: de, end: a),
        );
    return SlideTransition(
      position: glisse(secondaryAnimation, Offset.zero, const Offset(-.25, 0)),
      child: SlideTransition(
        position: glisse(animation, const Offset(1, 0), Offset.zero),
        child: _Retour(route: this, child: child),
      ),
    );
  }
}

class _Retour extends StatefulWidget {
  const _Retour({required this.route, required this.child});
  final PageGlisse<dynamic> route;
  final Widget child;

  @override
  State<_Retour> createState() => _RetourState();
}

class _RetourState extends State<_Retour> {
  var _tire = false;

  void _fin(double vitesse) {
    if (!_tire) return;
    _tire = false;
    final r = widget.route, c = r.avance, nav = r.navigator!;
    if (vitesse > 1 || (vitesse > -1 && c.value < .6)) {
      nav.pop();
    } else {
      c.animateTo(1, duration: t2, curve: vite);
    }
    void libere(AnimationStatus s) {
      if (s.isAnimating) return;
      c.removeStatusListener(libere);
      nav.didStopUserGesture();
    }

    c.isAnimating ? c.addStatusListener(libere) : nav.didStopUserGesture();
  }

  @override
  Widget build(BuildContext context) => Stack(
    children: [
      widget.child,
      Positioned(
        left: 0,
        top: 0,
        bottom: 0,
        width: 24,
        child: GestureDetector(
          behavior: HitTestBehavior.translucent,
          excludeFromSemantics: true,
          onHorizontalDragStart: (_) {
            final r = widget.route;
            if (r.isFirst || r.popDisposition == RoutePopDisposition.doNotPop || !r.animation!.isCompleted) return;
            _tire = true;
            r.navigator!.didStartUserGesture();
          },
          onHorizontalDragUpdate: (d) {
            if (_tire) widget.route.avance.value -= d.delta.dx / context.size!.width;
          },
          onHorizontalDragEnd: (d) => _fin(d.velocity.pixelsPerSecond.dx / context.size!.width),
          onHorizontalDragCancel: () => _fin(0),
        ),
      ),
    ],
  );
}

Future<T?> va<T>(BuildContext context, WidgetBuilder page) => Navigator.of(context).push(PageGlisse<T>(page));
