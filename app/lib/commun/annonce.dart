import 'dart:async';

import 'package:flutter/semantics.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'composants.dart';

OverlayEntry? _ici;

/// Un mot en haut de l'écran, qui repart seul. [annule] : un bouton pour revenir en arrière.
void dit(BuildContext context, String texte, {required String icone, VoidCallback? annule}) {
  final th = context.getInheritedWidgetOfExactType<Th>()!, m = MediaQuery.of(context);
  _ici?.remove();
  late final OverlayEntry e;
  void ote() {
    if (_ici != e) return;
    _ici = null;
    e.remove();
  }

  _ici = e = OverlayEntry(
    builder: (_) => Th(
      c: th.c,
      police: th.police,
      child: _Annonce(texte, icone: icone, annule: annule, haut: m.padding.top, fini: ote),
    ),
  );
  (Overlay.maybeOf(context, rootOverlay: true) ?? Navigator.of(context).overlay!).insert(e);
  SemanticsService.sendAnnouncement(View.of(context), texte, TextDirection.ltr);
}

class _Annonce extends StatefulWidget {
  const _Annonce(this.texte, {required this.icone, required this.annule, required this.haut, required this.fini});
  final String texte, icone;
  final double haut;
  final VoidCallback? annule;
  final VoidCallback fini;

  @override
  State<_Annonce> createState() => _AnnonceState();
}

class _AnnonceState extends State<_Annonce> with SingleTickerProviderStateMixin {
  late final _la = AnimationController(vsync: this, duration: t3)..forward();
  late final Timer _temps;

  @override
  void initState() {
    super.initState();
    _temps = Timer(Duration(seconds: widget.annule == null ? 3 : 5), _part);
  }

  @override
  void dispose() {
    if (_ici?.mounted == false) _ici = null;
    _temps.cancel();
    _la.dispose();
    super.dispose();
  }

  void _part() => _la.reverse().whenComplete(widget.fini);

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), a = widget.annule;
    return Positioned(
      top: widget.haut + 12,
      left: 16,
      right: 16,
      child: Center(
        child: SlideTransition(
          position: CurvedAnimation(
            parent: _la,
            curve: vite,
          ).drive(Tween(begin: const Offset(0, -1.4), end: Offset.zero)),
          child: FadeTransition(
            opacity: _la,
            child: Container(
              constraints: const BoxConstraints(minHeight: 50),
              padding: EdgeInsets.fromLTRB(16, 6, a == null ? 18 : 4, 6),
              decoration: BoxDecoration(
                color: c.carte,
                borderRadius: BorderRadius.circular(25),
                boxShadow: const [BoxShadow(color: Color(0x2E000000), blurRadius: 24, offset: Offset(0, 6))],
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Ic(widget.icone, taille: 20, couleur: c.action),
                  const SizedBox(width: 10),
                  Flexible(child: Text(widget.texte, style: style(15, 600, c.encre).copyWith(height: 1.2))),
                  if (a != null)
                    Touche(
                      onTap: () {
                        a();
                        _part();
                      },
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                        child: Text('Annuler', style: style(15, 700, c.action).copyWith(height: 1.2)),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Une commande dont l'écran n'est pas encore porté.
void aVenir(BuildContext context) => dit(context, 'Pas encore dans cette version', icone: 'info');
