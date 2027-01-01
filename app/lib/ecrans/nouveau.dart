import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/oklch.dart';
import 'conversation.dart';
import 'groupe.dart';

/// Commencer : une discussion à deux, un groupe ou un canal. S'il n'y a que la première, on y va tout droit.
Future<void> nouvelleDiscussion(BuildContext context) {
  final s = Donnees.lis(context);
  return s.sait(Fonction.groupes) || s.sait(Fonction.canaux) ? _quoi(context) : _aDeux(context);
}

Future<void> _aDeux(BuildContext context) =>
    choisisContact(context, 'Nouvelle discussion', (p) => ouvreDiscussion(context, p.id));

Future<void> _quoi(BuildContext context) => feuille(
  context,
  titre: 'Nouveau',
  contenu: (f) {
    final c = Th.of(f), s = Donnees.of(f);
    Widget tuile(_Dessin dessin, String nom, String sous, VoidCallback onTap) => Expanded(
      child: Touche(
        onTap: () {
          Navigator.of(f).pop();
          onTap();
        },
        child: Container(
          padding: const EdgeInsets.fromLTRB(8, 20, 8, 30),
          decoration: BoxDecoration(color: melange(c.action, c.fond, .08), borderRadius: BorderRadius.circular(26)),
          child: Column(
            children: [
              CustomPaint(size: const Size(96, 72), painter: _Points(c.action, dessin)),
              const SizedBox(height: 12),
              Text(nom, style: style(16, 620, c.encre).copyWith(height: 1.4)),
              Text(sous, textAlign: TextAlign.center, style: style(13, 400, c.gris, .1).copyWith(height: 1.4)),
            ],
          ),
        ),
      ),
    );
    return IntrinsicHeight(
      child: Row(
        spacing: 10,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          tuile(_Dessin.bulles, 'Discussion', 'À deux', () => _aDeux(context)),
          if (s.sait(Fonction.groupes))
            tuile(_Dessin.gens, 'Groupe', 'Tous écrivent', () => va(context, (_) => const EcranNouveauGroupe())),
          if (s.sait(Fonction.canaux))
            tuile(
              _Dessin.ondes,
              'Canal',
              'Vous seul pouvez écrire',
              () => va(context, (_) => const EcranNouveauGroupe(canal: true)),
            ),
        ],
      ),
    );
  },
);

/// Un contact à choisir dans la liste.
Future<void> choisisContact(BuildContext context, String titre, ValueChanged<Personne> onChoix, {String? sauf}) =>
    feuille(
      context,
      titre: titre,
      contenu: (f) => Column(
        children: [
          for (final p in Donnees.of(f).contacts)
            if (p.id != sauf && !Donnees.of(f).cachee(p.id))
              Touche(
                onTap: () {
                  Navigator.of(f).pop();
                  onChoix(p);
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    children: [
                      Avatar(p),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(p.nom, style: style(17, 600, Th.of(f).encre).copyWith(height: 1.3)),
                            Text('@${p.compte}', style: style(15.5, 400, Th.of(f).gris).copyWith(height: 1.4)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );

enum _Dessin { bulles, gens, ondes }

/// Deux bulles, trois personnes ou une voix qui porte, en petits points comme nos photos.
class _Points extends CustomPainter {
  _Points(this.couleur, this.dessin);
  final Color couleur;
  final _Dessin dessin;

  static bool _boite(double x, double y, double a, double b, double l, double h, double r) {
    final u = max((x - a - l / 2).abs() - l / 2 + r, 0.0), v = max((y - b - h / 2).abs() - h / 2 + r, 0.0);
    return u * u + v * v <= r * r;
  }

  static bool _rond(double x, double y, double a, double b, double r) => (x - a) * (x - a) + (y - b) * (y - b) <= r * r;

  static bool _quelquun(double x, double y, double a, double b, double k, [double m = 0]) =>
      _rond(x, y, a, b, 9.5 * k + m) ||
      (y < b + 31 * k && _boite(x, y, a - 17 * k - m, b + 12.5 * k - m, 34 * k + 2 * m, 40 * k, 16 * k));

  double _force(double x, double y) {
    if (dessin == _Dessin.gens) {
      if (_quelquun(x, y, 48, 27, 1.12)) return 1;
      if (_quelquun(x, y, 48, 27, 1.12, 3.4)) return 0;
      return _quelquun(x, y, 21, 22, .92) || _quelquun(x, y, 75, 22, .92) ? .36 : 0;
    }
    if (_boite(x, y, 32, 29, 60, 34, 14) || (x > 78 && _boite(x, y, 74, 46, 18, 20, 3))) {
      return [47.0, 62.0, 77.0].any((a) => _rond(x, y, a, 46, 3.4)) ? 0 : 1;
    }
    if (_boite(x, y, 29, 26, 66, 42, 16)) return 0;
    return _boite(x, y, 3, 5, 56, 33, 14) || (x < 18 && _boite(x, y, 3, 22, 18, 20, 3)) ? .36 : 0;
  }

  @override
  void paint(Canvas z, Size t) {
    if (dessin == _Dessin.ondes) {
      // Rayon du cercle, nombre de points, taille, force.
      for (final (r, n, taille, f) in const [
        (0.0, 1, 2.6, 1.0),
        (5.6, 7, 2.3, 1.0),
        (11.2, 14, 1.9, 1.0),
        (19.0, 20, 1.6, .7),
        (26.0, 28, 1.4, .45),
        (33.0, 36, 1.2, .25),
      ]) {
        for (var j = 0; j < n; j++) {
          z.drawCircle(
            const Offset(48, 36) + Offset.fromDirection(j / n * 2 * pi, r),
            taille,
            Paint()..color = couleur.withValues(alpha: f),
          );
        }
      }
      return;
    }
    for (var y = 2.0; y < 72; y += 3.4) {
      for (var x = 2.0; x < 95; x += 3.4) {
        final f = _force(x, y);
        if (f > 0) z.drawCircle(Offset(x, y), 1.52 - y / 240, Paint()..color = couleur.withValues(alpha: f));
      }
    }
  }

  @override
  bool shouldRepaint(_Points o) => o.couleur != couleur;
}
