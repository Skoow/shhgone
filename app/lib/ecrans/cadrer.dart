import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import 'vision.dart';

const _blanc = Color(0xFFFFFFFF);

/// Choisit une photo, la cadre, et n'en garde que le carré montré.
Future<void> changeMaPhoto(BuildContext context) async {
  final s = Donnees.lis(context), brute = await s.image(Piece.galerie);
  if (brute == null || !context.mounted) return;
  final image = await decodeImageFromList(brute);
  if (!context.mounted) return image.dispose();
  final cadree = await vision<Uint8List>(context, (_) => _Cadrer(image));
  if (cadree != null) s.changePhoto(cadree);
}

/// La photo se glisse et s'agrandit sous un cadre de la forme des photos, sans jamais laisser de vide.
class _Cadrer extends StatefulWidget {
  const _Cadrer(this.image);
  final ui.Image image;
  @override
  State<_Cadrer> createState() => _CadrerState();
}

class _CadrerState extends State<_Cadrer> {
  static const _max = 4.0, _sortie = 512.0;

  /// L'agrandissement, et le centre de la photo par rapport à celui du cadre, compté en côtés du cadre.
  var _zoom = 1.0, _avant = 1.0;
  var _ou = Offset.zero;

  @override
  void dispose() {
    widget.image.dispose();
    super.dispose();
  }

  Size get _taille {
    final i = widget.image, petit = min(i.width, i.height);
    return Size(i.width / petit, i.height / petit) * _zoom;
  }

  void _pose(double zoom, Offset ou) => setState(() {
    final z = zoom.clamp(1.0, _max), o = ou * (z / _zoom);
    _zoom = z;
    final x = (_taille.width - 1) / 2, y = (_taille.height - 1) / 2;
    _ou = Offset(o.dx.clamp(-x, x), o.dy.clamp(-y, y));
  });

  void _peins(Canvas z, double cote, Offset centre) => z.drawImageRect(
    widget.image,
    Offset.zero & Size(widget.image.width.toDouble(), widget.image.height.toDouble()),
    Rect.fromCenter(center: centre + _ou * cote, width: _taille.width * cote, height: _taille.height * cote),
    Paint()..filterQuality = FilterQuality.high,
  );

  Future<void> _garde() async {
    final nav = Navigator.of(context), f = ui.PictureRecorder();
    _peins(Canvas(f), _sortie, const Offset(_sortie / 2, _sortie / 2));
    final i = await f.endRecording().toImage(_sortie.toInt(), _sortie.toInt());
    final o = await i.toByteData(format: ui.ImageByteFormat.png);
    i.dispose();
    if (nav.mounted) nav.pop(o!.buffer.asUint8List());
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return ColoredBox(
      color: const Color(0xFF05100F),
      child: Stack(
        children: [
          Column(
            children: [
              Expanded(
                child: LayoutBuilder(
                  builder: (_, b) {
                    final cote = min(300.0, min(b.maxWidth - 48, b.maxHeight - margeHaut(context) - 60));
                    return Semantics(
                      label: 'Cadrer la photo',
                      value: '${(_zoom * 100).round()} %',
                      increasedValue: '${(min(_zoom + .5, _max) * 100).round()} %',
                      decreasedValue: '${(max(_zoom - .5, 1) * 100).round()} %',
                      onIncrease: () => _pose(_zoom + .5, _ou),
                      onDecrease: () => _pose(_zoom - .5, _ou),
                      child: GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onDoubleTap: () => _pose(_zoom > 1.9 ? 1 : 2, _ou),
                        onScaleStart: (_) => _avant = _zoom,
                        onScaleUpdate: (d) => _pose(_avant * d.scale, _ou + d.focalPointDelta / cote),
                        child: ClipRect(
                          child: CustomPaint(size: b.biggest, painter: _Cadre(_peins, cote, (_zoom, _ou))),
                        ),
                      ),
                    );
                  },
                ),
              ),
              Padding(
                padding: EdgeInsets.fromLTRB(26, 18, 26, margeBas(context) + 40),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: 22,
                  children: [
                    Text(
                      'Écarter deux doigts pour agrandir',
                      textAlign: TextAlign.center,
                      style: style(14.5, 400, const Color(0xCCFFFFFF)),
                    ),
                    Gros('Utiliser cette photo', onTap: _garde),
                  ],
                ),
              ),
            ],
          ),
          Positioned(
            right: 14,
            top: margeHaut(context),
            child: Rond('x', nom: 'Fermer', fond: c.carte, couleur: c.encre, onTap: () => Navigator.of(context).pop()),
          ),
        ],
      ),
    );
  }
}

class _Cadre extends CustomPainter {
  _Cadre(this.peins, this.cote, this.pose);
  final void Function(Canvas, double, Offset) peins;
  final double cote;
  final (double, Offset) pose;

  @override
  void paint(Canvas z, Size t) {
    final centre = t.center(Offset.zero);
    final trou = RRect.fromRectAndRadius(
      Rect.fromCenter(center: centre, width: cote, height: cote),
      Radius.circular(cote * .36),
    );
    peins(z, cote, centre);
    z
      ..drawPath(
        Path()
          ..fillType = PathFillType.evenOdd
          ..addRect(Offset.zero & t)
          ..addRRect(trou),
        Paint()..color = const Color(0x8C05100F),
      )
      ..drawRRect(
        trou,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2
          ..color = _blanc,
      );
  }

  @override
  bool shouldRepaint(_Cadre o) => o.pose != pose || o.cote != cote;
}
