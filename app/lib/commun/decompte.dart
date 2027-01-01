import 'dart:async';

import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'anneau.dart';
import 'composants.dart';
import 'donnees.dart';
import 'temps.dart';

/// Se redessine chaque seconde, avec l'heure du serveur.
class Seconde extends StatefulWidget {
  const Seconde(this.dessin, {super.key});
  final Widget Function(DateTime n) dessin;

  @override
  State<Seconde> createState() => _SecondeState();
}

class _SecondeState extends State<Seconde> {
  late final Timer _tic;

  @override
  void initState() {
    super.initState();
    _tic = Timer.periodic(const Duration(seconds: 1), (_) {
      // Derrière un autre onglet, rien à redessiner.
      if (TickerMode.valuesOf(context).enabled) setState(() {});
    });
  }

  @override
  void dispose() {
    _tic.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.dessin(Donnees.of(context).maintenant);
}

double _part(DateTime fin, DateTime n, Duration duree) => fin.difference(n).inMilliseconds / duree.inMilliseconds;

/// Chiffres de même largeur quand les secondes défilent ; ailleurs, « 17 h » s'écarterait.
List<FontFeature> _chiffres(Duration reste) => [if (reste.inHours < 1) const FontFeature.tabularFigures()];

/// « Encore 5 h 42 » : ce qui reste, en bas à gauche d'une bulle, en face de l'heure.
class Encore extends StatelessWidget {
  const Encore(
    this.fin, {
    super.key,
    required this.couleur,
    this.mot = 'Encore',
    this.taille = 12.5,
    this.graisse = 500,
  });
  final DateTime fin;
  final Color couleur;
  final String mot;
  final double taille, graisse;

  @override
  Widget build(BuildContext context) => Seconde(
    (n) => Text(
      '$mot ${rebours(fin.difference(n))}',
      maxLines: 1,
      style: style(taille, graisse, couleur).copyWith(height: 1.5, fontFeatures: _chiffres(fin.difference(n))),
    ),
  );
}

/// Dans une liste : ce qui reste, dans le contour de l'heure.
class Reste extends StatelessWidget {
  const Reste(this.fin, this.duree, {super.key, this.taille = 12.5});
  final DateTime fin;
  final Duration duree;
  final double taille;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Seconde(
      (n) => CustomPaint(
        foregroundPainter: ContourTemps(_part(fin, n, duree), c.gris),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 1),
          child: Text(
            rebours(fin.difference(n)),
            maxLines: 1,
            style: style(taille, 500, c.gris, .1).copyWith(height: 1.5, fontFeatures: _chiffres(fin.difference(n))),
          ),
        ),
      ),
    );
  }
}

/// Le bouton de ce qui finit : son mot seul au centre, et le contour de l'heure qui se vide. Le temps s'écrit à côté,
/// par [Encore].
class Decompte extends StatelessWidget {
  const Decompte(
    this.texte, {
    super.key,
    required this.fin,
    required this.duree,
    required this.onTap,
    required this.couleur,
    this.nom,
    this.icone,
  });
  final String texte;

  /// Dit au lecteur d'écran à la place du texte seul.
  final String? nom, icone;
  final DateTime fin;
  final Duration duree;
  final VoidCallback? onTap;
  final Color couleur;

  @override
  Widget build(BuildContext context) => Touche(
    nom: nom ?? texte,
    onTap: onTap,
    child: Seconde(
      (n) => CustomPaint(
        foregroundPainter: ContourTemps(_part(fin, n, duree), couleur, trait: 1.6, rayon: 21),
        child: Container(
          constraints: const BoxConstraints(minHeight: 44),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
          alignment: Alignment.center,
          decoration: BoxDecoration(color: couleur.withValues(alpha: .15), borderRadius: BorderRadius.circular(22)),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 7,
            children: [
              if (icone != null) Ic(icone!, taille: 18, couleur: couleur),
              Flexible(
                child: Text(texte, textAlign: TextAlign.center, style: style(15, 600, couleur)),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}
