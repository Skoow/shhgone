import 'dart:async';

import 'package:flutter/semantics.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'composants.dart';

OverlayEntry? _ici;

/// Un mot en haut de l'écran, qui repart seul. [annule] : un bouton pour revenir en arrière ; [bouton] : son autre nom.
/// [reste] : jusqu'au mot suivant, pour un geste en attente.
void dit(
  BuildContext context,
  String texte, {
  required String icone,
  VoidCallback? annule,
  String bouton = 'Annuler',
  bool reste = false,
}) {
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
      child: _Annonce(
        texte,
        icone: icone,
        annule: annule,
        bouton: bouton,
        reste: reste,
        haut: m.padding.top,
        fini: ote,
      ),
    ),
  );
  (Overlay.maybeOf(context, rootOverlay: true) ?? Navigator.of(context).overlay!).insert(e);
  SemanticsService.sendAnnouncement(View.of(context), texte, TextDirection.ltr);
}

class _Annonce extends StatefulWidget {
  const _Annonce(
    this.texte, {
    required this.icone,
    required this.annule,
    required this.bouton,
    required this.reste,
    required this.haut,
    required this.fini,
  });
  final String texte, icone, bouton;
  final double haut;
  final bool reste;
  final VoidCallback? annule;
  final VoidCallback fini;

  @override
  State<_Annonce> createState() => _AnnonceState();
}

class _AnnonceState extends State<_Annonce> with SingleTickerProviderStateMixin {
  late final _la = AnimationController(vsync: this, duration: t3)..forward();
  Timer? _temps;

  @override
  void initState() {
    super.initState();
    if (!widget.reste) _temps = Timer(Duration(seconds: widget.annule == null ? 3 : 5), _part);
  }

  @override
  void dispose() {
    if (_ici?.mounted == false) _ici = null;
    _temps?.cancel();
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
            child: Verre(
              rayon: 25,
              glace: Glace.menu,
              child: Container(
                constraints: const BoxConstraints(minHeight: 50),
                padding: EdgeInsets.fromLTRB(16, 6, a == null ? 18 : 4, 6),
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
                          child: Text(widget.bouton, style: style(15, 700, c.action).copyWith(height: 1.2)),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Pour une commande sans écran.
void aVenir(BuildContext context) => dit(context, 'Pas encore dans cette version', icone: 'info');
