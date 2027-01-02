import 'dart:typed_data';
import 'dart:ui' show ImageByteFormat, PictureRecorder;

import 'package:flutter/widgets.dart';

import 'trace.dart';
import 'traces.dart';

final _lus = <String, Path>{};

Path _lis(String nom) =>
    lisTrace(traces[nom]!)..fillType = percees.contains(nom) ? PathFillType.evenOdd : PathFillType.nonZero;

/// Une icône de la maquette. Un nom fini par `!` est la forme pleine.
class Ic extends StatelessWidget {
  const Ic(this.nom, {super.key, this.taille = 24, this.couleur, this.gras = 0});
  final String nom;
  final double taille;
  final Color? couleur;

  /// Ajouté à l'épaisseur du trait, pour une icône de 256.
  final double gras;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size.square(taille),
    painter: _Pinceau(nom, couleur ?? DefaultTextStyle.of(context).style.color!, gras),
  );
}

/// Deux tons : la forme pleine, très claire, sous son trait.
class Duo extends StatelessWidget {
  const Duo(this.nom, {super.key, this.taille = 44, required this.couleur});
  final String nom;
  final double taille;
  final Color couleur;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size.square(taille),
    painter: traces.containsKey('$nom!') ? _Pinceau('$nom!', couleur.withValues(alpha: couleur.a * .2)) : null,
    foregroundPainter: _Pinceau(nom, couleur),
  );
}

class _Pinceau extends CustomPainter {
  _Pinceau(this.nom, this.couleur, [this.gras = 0]);
  final String nom;
  final double gras;
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    final trace = _lus[nom] ??= _lis(nom);
    z
      ..scale(t.width / 256)
      ..drawPath(trace, Paint()..color = couleur);
    for (final (large, p) in [
      if (gras > 0) (gras, trace),
      for (final (l, d) in traits[nom] ?? const <(double, String)>[]) (l + gras, _lus[d] ??= lisTrace(d)),
    ]) {
      z.drawPath(
        p,
        Paint()
          ..color = couleur
          ..style = PaintingStyle.stroke
          ..strokeWidth = large
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
  }

  @override
  bool shouldRepaint(_Pinceau o) => o.nom != nom || o.couleur != couleur || o.gras != gras;
}

/// Une icône en PNG, noire sur rien, 26 points à trois pixels le point : le système la teinte.
Future<Uint8List> imageIc(String nom) async {
  const cote = 78.0;
  final f = PictureRecorder();
  _Pinceau(nom, const Color(0xFF000000)).paint(Canvas(f), const Size.square(cote));
  final i = await f.endRecording().toImage(cote.toInt(), cote.toInt());
  return (await i.toByteData(format: ImageByteFormat.png))!.buffer.asUint8List();
}

/// Un œil dont la pupille est un 1 : à voir ou à écouter une seule fois.
class Oeil1 extends StatelessWidget {
  const Oeil1({super.key, this.taille = 24, required this.couleur});
  final double taille;
  final Color couleur;

  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.square(taille), painter: _Oeil1(couleur));
}

final _oeil = lisTrace('M1.5 12C4 7.2 7.7 4.8 12 4.8S20 7.2 22.5 12C20 16.8 16.3 19.2 12 19.2S4 16.8 1.5 12Z');
final _un = lisTrace('M10.2 10L12.6 8.3V15.7');

class _Oeil1 extends CustomPainter {
  _Oeil1(this.couleur);
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    Paint trait(double l) => Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = l
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..color = couleur;
    z
      ..scale(t.width / 24)
      ..drawPath(_oeil, trait(1.9))
      ..drawPath(_un, trait(2.5));
  }

  @override
  bool shouldRepaint(_Oeil1 o) => o.couleur != couleur;
}

final _s = lisTrace('M77 22H37.5a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47');

class Logo extends StatelessWidget {
  const Logo({
    super.key,
    required this.taille,
    required this.couleur,
    this.trait = 13,
    this.point,
    this.rayon = 7.5,
    this.part = 1,
  });
  final double taille, trait, rayon;

  /// Ce qui en est dessiné, depuis le début du trait.
  final double part;
  final Color couleur;
  final Color? point;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(taille), painter: _Logo(couleur, trait, point ?? couleur, rayon, part));
}

class _Logo extends CustomPainter {
  _Logo(this.couleur, this.trait, this.point, this.rayon, this.part);
  final Color couleur, point;
  final double trait, rayon, part;

  @override
  void paint(Canvas z, Size t) => z
    ..scale(t.width / 100)
    ..drawPath(
      part == 1 ? _s : _debut,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = trait
        ..strokeCap = StrokeCap.round
        ..color = couleur,
    )
    ..drawCircle(const Offset(23.5, 78), rayon, Paint()..color = point);

  Path get _debut {
    final m = _s.computeMetrics().single;
    return m.extractPath(0, m.length * part);
  }

  @override
  bool shouldRepaint(_Logo o) =>
      o.part != part || o.couleur != couleur || o.point != point || o.trait != trait || o.rayon != rayon;
}
