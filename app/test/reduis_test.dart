import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/reduis.dart';

Future<Uint8List> _image(int l, int h) async {
  final e = ui.PictureRecorder();
  ui.Canvas(e).drawColor(const ui.Color(0xFF2266AA), ui.BlendMode.src);
  final i = await e.endRecording().toImage(l, h);
  return (await i.toByteData(format: ui.ImageByteFormat.png))!.buffer.asUint8List();
}

Future<(int, int)> _taille(Uint8List o) async {
  final i = (await (await ui.instantiateImageCodec(o)).getNextFrame()).image;
  return (i.width, i.height);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('la plus longue dimension est ramenée, les proportions gardées', () async {
    expect(await _taille((await reduis(await _image(3000, 2000)))!), (1600, 1067));
    expect(await _taille((await reduis(await _image(300, 200)))!), (300, 200));
  });

  test('ce que la photo dit d’elle-même disparaît', () async {
    // Des octets en plus derrière l'image, comme tout ce qui n'est pas ses points.
    final o = await _image(20, 20), secret = 'LieuSecret'.codeUnits;
    final avec = Uint8List.fromList([...o, ...secret]);
    expect(String.fromCharCodes((await reduis(avec))!), isNot(contains('LieuSecret')));
  });

  test('un fichier qui n’est pas une image ne passe pas', () async {
    expect(await reduis(Uint8List.fromList([1, 2, 3])), isNull);
  });
}
