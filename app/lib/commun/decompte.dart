import 'dart:async';

import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'anneau.dart';
import 'composants.dart';
import 'donnees.dart';
import 'temps.dart';

/// Ce qui finit, partout pareil : le geste, le temps qui reste, et le contour qui se vide.
/// Une seule place pour sa forme.
class Decompte extends StatefulWidget {
  const Decompte(
    this.texte, {
    super.key,
    required this.fin,
    required this.duree,
    required this.onTap,
    required this.fond,
    required this.encre,
    required this.contour,
    this.nom,
    this.icone,
    this.haut = 44,
  });
  final String texte;

  /// Dit au lecteur d'écran à la place du texte seul.
  final String? nom, icone;
  final DateTime fin;
  final Duration duree;
  final VoidCallback? onTap;
  final Color fond, encre, contour;
  final double haut;

  @override
  State<Decompte> createState() => _DecompteState();
}

class _DecompteState extends State<Decompte> {
  late final _tic = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));

  @override
  void initState() {
    super.initState();
    _tic;
  }

  @override
  void dispose() {
    _tic.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final Decompte(:texte, :fond, :encre, :icone, :haut) = widget;
    final reste = widget.fin.difference(Donnees.of(context).maintenant), dit = rebours(reste);
    final bouton = Padding(
      padding: const EdgeInsets.all(3),
      child: Touche(
        nom: '${widget.nom ?? texte}, encore $dit',
        onTap: widget.onTap,
        child: CustomPaint(
          foregroundPainter: _Autour(reste.inMilliseconds / widget.duree.inMilliseconds, widget.contour),
          child: Container(
            constraints: BoxConstraints(minHeight: haut),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            alignment: Alignment.center,
            decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(haut / 2)),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 7,
              children: [
                if (icone != null) Ic(icone, taille: 18, couleur: encre),
                Flexible(child: Text(texte, style: style(15, 600, encre))),
              ],
            ),
          ),
        ),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ExcludeSemantics(
          child: Padding(
            padding: const EdgeInsets.only(left: 3, bottom: 5),
            child: Text('Encore $dit', style: style(13.5, 500, widget.contour.withValues(alpha: .86))),
          ),
        ),
        bouton,
      ],
    );
  }
}

/// Le contour, détaché du bouton.
class _Autour extends ContourTemps {
  _Autour(super.part, super.couleur) : super(trait: 2, rayon: 40);

  @override
  void paint(Canvas z, Size t) {
    z
      ..save()
      ..translate(-3, -3);
    super.paint(z, Size(t.width + 6, t.height + 6));
    z.restore();
  }
}
