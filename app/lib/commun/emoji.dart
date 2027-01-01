import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import '../theme/emojis.dart';
import '../theme/trace.dart';

/// Nos émojis, à plat : le signe, son nom et son dessin.
final tousEmojis = {for (final f in emojis.values) ...f};

final _images = <String, ui.Picture>{};
final _signes = RegExp('(${tousEmojis.keys.join('|')})\\uFE0F?(?![\\u{1F3FB}-\\u{1F3FF}\\u200D])', unicode: true);

/// Un émoji dessiné par nous, le même sur tous les téléphones ; celui du système s'il n'est pas encore dessiné.
class Emoji extends StatelessWidget {
  const Emoji(this.signe, {super.key, this.taille = 20});
  final String signe;
  final double taille;

  @override
  Widget build(BuildContext context) {
    final e = tousEmojis[signe];
    return Semantics(
      label: e?.$1 ?? signe,
      excludeSemantics: true,
      child: e == null
          ? Text(
              signe,
              textScaler: TextScaler.noScaling,
              style: TextStyle(fontSize: taille * .8, height: 1.25),
            )
          : CustomPaint(size: Size.square(taille), painter: _Peintre(signe)),
    );
  }
}

class _Peintre extends CustomPainter {
  _Peintre(this.signe);
  final String signe;

  @override
  void paint(Canvas z, Size t) => z
    ..scale(t.width / 108)
    ..translate(4, 4)
    ..drawPicture(_images[signe] ??= _dessine(tousEmojis[signe]!.$2));

  @override
  bool shouldRepaint(_Peintre o) => o.signe != signe;
}

/// Chaque forme : fond ; trait ; épaisseur ; opacité ; matrice ; tracé.
ui.Picture _dessine(String d) {
  final f = ui.PictureRecorder(), z = Canvas(f);
  for (final x in d.split('|')) {
    final [fond, trait, large, opacite, place, trace] = x.split(';');
    var p = lisTrace(trace);
    z.save();
    if (place.isNotEmpty) {
      final [a, b, c, d, e, g] = [for (final n in place.split(' ')) double.parse(n)];
      z.transform(
        (Matrix4.identity()
              ..setEntry(0, 0, a)
              ..setEntry(1, 0, b)
              ..setEntry(0, 1, c)
              ..setEntry(1, 1, d)
              ..setEntry(0, 3, e)
              ..setEntry(1, 3, g))
            .storage,
      );
    }
    Paint encre(String c) =>
        Paint()
          ..color = Color(int.parse(c, radix: 16) | 0xFF000000)
              .withValues(alpha: opacite.isEmpty ? 1 : double.parse(opacite));
    if (fond.isNotEmpty) z.drawPath(p, encre(fond));
    if (trait.isNotEmpty) {
      z.drawPath(
        p,
        encre(trait)
          ..style = PaintingStyle.stroke
          ..strokeWidth = double.parse(large)
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
    z.restore();
  }
  return f.endRecording();
}

/// Un texte où nos dessins remplacent les émojis du téléphone. [grand] : un message fait de un à trois émojis.
InlineSpan avecEmojis(String t, {required double taille, bool grand = false}) {
  final l = <InlineSpan>[];
  t.splitMapJoin(
    _signes,
    onMatch: (m) {
      l.add(
        WidgetSpan(
          alignment: PlaceholderAlignment.middle,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 1),
            child: Emoji(m[1]!, taille: grand ? 46 : taille * 1.32),
          ),
        ),
      );
      return '';
    },
    onNonMatch: (s) {
      if (s.isNotEmpty) l.add(TextSpan(text: s));
      return '';
    },
  );
  return TextSpan(children: l);
}

/// Un texte signe par signe : un émoji dessiné, ou un caractère tel qu'il se voit.
List<String> enSignes(String t) {
  final l = <String>[];
  t.splitMapJoin(
    _signes,
    onMatch: (m) {
      l.add(m[0]!);
      return '';
    },
    onNonMatch: (s) {
      l.addAll(s.characters);
      return '';
    },
  );
  return l;
}

/// Un signe rendu par [enSignes] : dessiné par nous, ou laissé au système.
bool estDessine(String signe) => _signes.hasMatch(signe);

/// Un à trois émojis, et rien d'autre.
bool queDesEmojis(String t) =>
    t.isNotEmpty && t.replaceAll(_signes, '').trim().isEmpty && _signes.allMatches(t).length <= 3;
