import 'package:flutter/widgets.dart';

import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'composants.dart';

/// Les couleurs d'une catégorie : la sienne, son fond clair, et ce qui s'écrit sur elle.
({Color plein, Color clair, Color sur}) tonsCategorie(int code, {required bool nuit}) {
  final (_, h, force) = Categorie.couleurs[code - 1];
  return nuit
      ? (plein: oklch(.8, .12 * force, h), clair: oklch(.28, .055 * force, h), sur: const Color(0xFF101014))
      : (plein: oklch(.5, .155 * force, h), clair: oklch(.94, .04 * force, h), sur: const Color(0xFFFFFFFF));
}

/// Le carré d'une catégorie ; sans elle, celui de toutes.
class CarreCategorie extends StatelessWidget {
  const CarreCategorie(this.k, {super.key, this.taille = 40, this.pleine = false});
  final Categorie? k;
  final double taille;
  final bool pleine;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), t = k == null ? null : tonsCategorie(k!.teinte, nuit: c.nuit);
    return AnimatedContainer(
      duration: t2,
      width: taille,
      height: taille,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: t == null ? (pleine ? c.action : c.creux) : (pleine ? t.plein : t.clair),
        borderRadius: BorderRadius.circular(taille * .34),
      ),
      child: Ic(
        k?.dessin ?? 'squares-four',
        taille: taille * .53,
        couleur: t == null ? (pleine ? c.sur : c.action) : (pleine ? t.sur : t.plein),
      ),
    );
  }
}
