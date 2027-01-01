import 'dart:math';

import 'package:flutter/widgets.dart';

import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import '../theme/trace.dart';

/// Le bouclier « identité vérifiée », dans un carré de 24.
final traceBouclier = lisTrace('M12 1.6 20.6 4.8v6.4c0 5.5-3.6 9.3-8.6 11.2-5-1.9-8.6-5.7-8.6-11.2V4.8z');

/// La photo de quelqu'un, ou son image par défaut ; son bouclier s'il est vérifié.
class Avatar extends StatelessWidget {
  const Avatar(
    this.p, {
    super.key,
    this.taille = 54,
    this.rond = false,
    this.bouclier = true,
    this.dedans = false,
    this.jeton = true,
  });
  final Personne p;
  final double taille;
  final bool rond, bouclier, jeton;

  /// Le bouclier reste dans le coin de la photo, sans dépasser.
  final bool dedans;

  @override
  Widget build(BuildContext context) {
    final marque = bouclier && (p.verifiee || p.aRevoir);
    final grand = rond && taille >= 100;
    final tb = switch (taille) {
      _ when grand => taille * .226,
      >= 100 => taille * .3,
      >= 60 => dedans ? 28.0 : 26.0,
      _ => 21.0,
    };
    final coin = grand
        ? Offset(taille * .73, taille * .73)
        : dedans
        ? Offset(taille - 1 - tb, taille - 1 - tb)
        : Offset(taille + 5 - tb, taille + 4 - tb);
    final image = p.photo != null
        ? Image.memory(
            p.photo!,
            width: taille,
            height: taille,
            fit: BoxFit.cover,
            cacheWidth: (taille * MediaQuery.devicePixelRatioOf(context)).ceil(),
          )
        : CustomPaint(
            size: Size.square(taille),
            painter: _Trame(p.id, p.teinte),
            child: SizedBox.square(
              dimension: taille,
              child: Center(
                child: Text(
                  p.nom.isEmpty ? '' : p.nom.characters.first.toUpperCase(),
                  textScaler: TextScaler.noScaling,
                  style: style(taille * .42, 600, const Color(0xFFFFFFFF)),
                ),
              ),
            ),
          );
    return Semantics(
      label: p.aRevoir
          ? '${p.nom}, identité à revérifier'
          : p.verifiee
          ? '${p.nom}, identité vérifiée'
          : p.nom,
      excludeSemantics: true,
      child: SizedBox.square(
        dimension: taille,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            ClipPath(clipper: _Decoupe(rond ? .5 : .36, marque ? coin & Size.square(tb) : null), child: image),
            if (jeton && p.jetable) Positioned(right: -3, top: -3, child: _Jeton(taille: max(16, taille * .3))),
            if (marque)
              Positioned(
                left: coin.dx,
                top: coin.dy,
                child: CustomPaint(
                  size: Size.square(tb),
                  painter: _Bouclier(perdu: p.aRevoir),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Jeton extends StatelessWidget {
  const _Jeton({required this.taille});
  final double taille;

  @override
  Widget build(BuildContext context) => Container(
    width: taille,
    height: taille,
    alignment: Alignment.center,
    decoration: const BoxDecoration(color: Color(0xFFDB4A12), shape: BoxShape.circle),
    child: Ic('clock-countdown', taille: taille * .68, couleur: const Color(0xFFFFFFFF)),
  );
}

/// Arrondit l'image et laisse un jour net autour du bouclier.
class _Decoupe extends CustomClipper<Path> {
  _Decoupe(this.arrondi, this.marque);
  final double arrondi;
  final Rect? marque;

  @override
  Path getClip(Size t) {
    final fond = Path()..addRRect(RRect.fromRectAndRadius(Offset.zero & t, Radius.circular(t.width * arrondi)));
    final m = marque;
    if (m == null) return fond;
    final k = m.width / 24 * 1.24,
        trou = traceBouclier.transform(
          (Matrix4.diagonal3Values(k, k, 1)..setTranslationRaw(m.center.dx - 12 * k, m.center.dy - 12 * k, 0)).storage,
        );
    return Path.combine(PathOperation.difference, fond, trou);
  }

  @override
  bool shouldReclip(_Decoupe o) => o.arrondi != arrondi || o.marque != marque;
}

class _Bouclier extends CustomPainter {
  _Bouclier({required this.perdu});
  final bool perdu;

  @override
  void paint(Canvas z, Size t) {
    final trait = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.6
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..color = const Color(0xFFFFFFFF);
    z
      ..scale(t.width / 24)
      ..drawPath(traceBouclier, Paint()..color = Color(perdu ? 0xFFCF2F4B : 0xFF1557C0))
      ..drawPath(lisTrace(perdu ? 'M12 7v5.4M12 16.2v.1' : 'm8 11.9 2.9 2.9 5.2-5.6'), trait);
  }

  @override
  bool shouldRepaint(_Bouclier o) => o.perdu != perdu;
}

/// Un nombre entre 0 et 1, toujours le même pour ce compte.
double _hasard(String id, int n) {
  var graine = 7;
  for (final u in id.codeUnits) {
    graine = (graine * 31 + u) & 0xFFFFFFFF;
  }
  final x = sin(graine * .0001 + n * 91.7) * 43758.5;
  return x - x.floorToDouble();
}

/// La teinte de son image.
double teinteDe(Personne p) => p.teinte ?? _hasard(p.id, 1) * 360;

/// L'image de quelqu'un sans photo : un aplat et des points, tirés de son compte.
class _Trame extends CustomPainter {
  _Trame(this.id, this.teinte);
  final String id;
  final double? teinte;

  @override
  void paint(Canvas z, Size t) {
    double g(int n) => _hasard(id, n);
    final h = teinte ?? g(1) * 360, a = g(2) * 6.28, creux = .35 + g(3) * .5, phase = g(4) * 6;
    const n = 11, pas = 200 / n;
    z
      ..scale(t.width / 200)
      ..drawRect(const Rect.fromLTWH(0, 0, 200, 200), Paint()..color = oklch(.47, .12, h));
    final points = Path();
    for (var j = 0; j < n; j++) {
      for (var i = 0; i < n; i++) {
        final x = (i + .5) * pas, y = (j + .5) * pas;
        final d = ((x - 100) * cos(a) + (y - 100) * sin(a)) / 140;
        final r = pas * .47 * (.5 + d * .75 + .16 * sin(d * 7 * creux + phase)).clamp(0, 1);
        if (r > 1) points.addOval(Rect.fromCircle(center: Offset(x, y), radius: r));
      }
    }
    z.drawPath(points, Paint()..color = oklch(.57, .13, h + 12));
  }

  @override
  bool shouldRepaint(_Trame o) => o.id != id || o.teinte != teinte;
}

/// Un groupe : deux de ses membres, et le trait du temps qui reste s'il a une fin.
class AvatarGroupe extends StatelessWidget {
  const AvatarGroupe(this.membres, {super.key, this.taille = 54, this.part, this.rond = false});
  final List<Personne> membres;
  final double taille;
  final double? part;
  final bool rond;

  @override
  Widget build(BuildContext context) {
    final serre = part != null, dedans = serre ? taille * .76 : taille, t = dedans * 37 / 54;
    final duo = SizedBox.square(
      dimension: dedans,
      child: Stack(
        children: [
          for (final (i, p) in membres.take(2).indexed)
            Positioned(
              left: i == 0 ? 0 : null,
              top: i == 0 ? 0 : null,
              right: i == 0 ? null : 0,
              bottom: i == 0 ? null : 0,
              child: Avatar(p, taille: t, bouclier: false, rond: rond),
            ),
        ],
      ),
    );
    return SizedBox.square(
      dimension: taille,
      child: serre
          ? CustomPaint(
              painter: _Anneau(part!, Th.of(context)),
              child: Center(child: duo),
            )
          : duo,
    );
  }
}

class _Anneau extends CustomPainter {
  _Anneau(this.part, this.c);
  final double part;
  final Couleurs c;

  @override
  void paint(Canvas z, Size t) {
    // Le trait part du haut à gauche et suit une montre, juste autour de l'image.
    final w = t.width + 1.4, q = w * .36;
    final r = Path()
      ..moveTo(q, 0)
      ..lineTo(w - q, 0)
      ..arcToPoint(Offset(w, q), radius: Radius.circular(q))
      ..lineTo(w, w - q)
      ..arcToPoint(Offset(w - q, w), radius: Radius.circular(q))
      ..lineTo(q, w)
      ..arcToPoint(Offset(0, w - q), radius: Radius.circular(q))
      ..lineTo(0, q)
      ..arcToPoint(Offset(q, 0), radius: Radius.circular(q));
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.6
      ..strokeCap = StrokeCap.round
      ..color = c.creux;
    z
      ..translate(-.7, -.7)
      ..drawPath(r, p);
    final m = r.computeMetrics().first;
    z.drawPath(m.extractPath(0, m.length * part.clamp(0, 1)), p..color = part < .15 ? c.manque : c.action);
  }

  @override
  bool shouldRepaint(_Anneau o) => o.part != part || o.c.action != c.action;
}

class AvatarDiscussion extends StatelessWidget {
  const AvatarDiscussion(
    this.d, {
    super.key,
    required this.moi,
    this.taille = 54,
    this.rond = false,
    this.bouclier = true,
    this.bouclierDedans = false,
  });
  final Discussion d;
  final String moi;
  final double taille;
  final bool rond, bouclier, bouclierDedans;

  @override
  Widget build(BuildContext context) => d.notes
      ? Container(
          width: taille,
          height: taille,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: Th.of(context).carte,
            borderRadius: BorderRadius.circular(taille * (rond ? .5 : .36)),
          ),
          child: Ic('notebook', taille: max(22, taille * .3), couleur: Th.of(context).action),
        )
      : d.photo != null
      ? Avatar(
          Personne(id: d.id, nom: d.nom, compte: '', photo: d.photo),
          taille: taille,
          rond: rond,
          bouclier: false,
        )
      : d.groupe
      ? AvatarGroupe(
          [...d.membres.where((p) => p.id != moi), ...d.membres.where((p) => p.id == moi)],
          taille: taille,
          part: d.part,
          rond: rond,
        )
      : Avatar(d.membres.first, taille: taille, rond: rond, bouclier: bouclier, dedans: bouclierDedans);
}
