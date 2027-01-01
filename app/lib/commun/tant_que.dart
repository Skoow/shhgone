import 'package:flutter/widgets.dart';

import '../modele/source.dart';
import 'donnees.dart';

typedef Presence = bool Function(Source s);

/// Retire sa page dès que ce qu'elle montre n'existe plus : un message arrivé au bout de son minuteur, un groupe fini.
class TantQue extends StatefulWidget {
  const TantQue(this.la, {super.key, required this.child});
  final Presence la;
  final Widget child;

  @override
  State<TantQue> createState() => _TantQueState();
}

class _TantQueState extends State<TantQue> {
  /// Un groupe tout juste créé peut n'arriver qu'un instant après sa page.
  var _vu = false, _parti = false;

  @override
  Widget build(BuildContext context) {
    final la = widget.la(Donnees.of(context));
    _vu = _vu || la;
    if (_vu && !la && !_parti) {
      _parti = true;
      final page = ModalRoute.of(context)!, nav = Navigator.of(context);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!page.isActive) return;
        page.isCurrent ? nav.pop() : nav.removeRoute(page);
      });
    }
    return widget.child;
  }
}

Presence messageLa(String discussion, String message) =>
    (s) => s.messages(discussion).any((m) => m.id == message);

Presence discussionLa(String id) =>
    (s) => s.discussion(id) != null;
