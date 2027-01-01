import 'dart:typed_data';
import 'dart:ui';

/// Une page inventée, pour montrer la lecture d'un document.
Future<Uint8List> feuillet(String titre) async {
  const large = 600.0, haut = 828.0;
  final f = PictureRecorder(), z = Canvas(f)..drawColor(const Color(0xFFFFFFFF), BlendMode.src);
  final p = ParagraphBuilder(ParagraphStyle(fontSize: 46, fontFamily: 'Onest', fontWeight: FontWeight.w600))
    ..pushStyle(TextStyle(color: const Color(0xFF16181D)))
    ..addText(titre);
  z.drawParagraph(p.build()..layout(const ParagraphConstraints(width: large - 100)), const Offset(50, 56));
  var y = 160.0;
  for (final w in const [.88, .96, .72, 0.0, .94, .9, .6, 0.0, .97, .82, .91, .4]) {
    z.drawRRect(
      RRect.fromLTRBR(50, y, 50 + (large - 100) * w, y + 13, const Radius.circular(7)),
      Paint()..color = const Color(0xFFD9DEE0),
    );
    y += 38;
  }
  final i = await f.endRecording().toImage(large.round(), haut.round());
  return (await i.toByteData(format: ImageByteFormat.png))!.buffer.asUint8List();
}
