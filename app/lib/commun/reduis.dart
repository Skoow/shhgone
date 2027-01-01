import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

/// Une photo ramenée à [cote] au plus long. Redessinée, elle perd aussi ce qu'elle disait d'elle-même : lieu, date,
/// appareil. Rien si le fichier n'est pas une image.
Future<Uint8List?> reduis(Uint8List brute, {int cote = 1600}) async {
  try {
    final codec = await ui.instantiateImageCodecWithSize(
      await ui.ImmutableBuffer.fromUint8List(brute),
      getTargetSize: (l, h) {
        final k = min(1, cote / max(l, h));
        return ui.TargetImageSize(width: max(1, (l * k).round()), height: max(1, (h * k).round()));
      },
    );
    final i = (await codec.getNextFrame()).image;
    final o = await i.toByteData(format: ui.ImageByteFormat.png);
    i.dispose();
    codec.dispose();
    return o!.buffer.asUint8List();
  } on Exception {
    return null;
  }
}
