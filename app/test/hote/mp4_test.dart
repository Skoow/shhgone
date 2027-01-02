import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/camera.dart';
import 'package:shhgone/hote/mp4.dart';
import 'package:shhgone/hote/traces.dart';

Uint8List _o(List<int> l) => Uint8List.fromList(l);

/// Réglages d'un H.264 de 640 sur 360, comme Android les donne.
final _reglage = _o([0, 0, 0, 1, 0x67, 0x42, 0xC0, 0x1E, 9, 9, 0, 0, 0, 1, 0x68, 0xCE, 0x3C, 0x80]);
Uint8List _image(int n) => _o([0, 0, 0, 1, n.isEven ? 0x65 : 0x41, ...List.filled(20, n + 2)]);

Mp4 _film({bool son = true, int droit = 0}) {
  final m = Mp4()..image(_reglage, largeur: 640, hauteur: 360, droit: droit);
  if (son) m.son(_o([0x12, 0x08]), 44100);
  for (var i = 0; i < 4; i++) {
    m.ajoute(_image(i), 1000000 + i * 40000, son: false, cle: i.isEven);
    if (son) m.ajoute(_o([7, i, 7]), 1100000 + i * 23000, son: true);
  }
  return m;
}

int _ou(Uint8List o, String s) => latin1.decode(o).indexOf(s);

void main() {
  test("les unités d'Android se séparent à leur départ, de trois ou quatre octets", () {
    final l = unites(_o([0, 0, 0, 1, 5, 0, 3, 0, 0, 1, 6, 7, 0, 0, 0, 1, 8]));
    expect(l, [
      [5, 0, 3],
      [6, 7],
      [8],
    ]);
  });

  test('un film a ses deux pistes, sa durée, et rien de ce que le moteur refuse', () async {
    final m = _film();
    expect((m.vide, m.muet, m.duree), (false, false, const Duration(milliseconds: 160)));
    final o = m.finis(), t = ByteData.sublistView(o);
    for (final x in ['mvhd', 'tkhd', 'mdhd']) {
      for (final i in RegExp(x).allMatches(latin1.decode(o))) {
        expect((t.getUint32(i.end + 4), t.getUint32(i.end + 8)), (0, 0), reason: 'date dans $x');
      }
    }
    Future<Uint8List> lis(int de, int n) async => Uint8List.sublistView(o, de, de + n);
    expect(await situe(lis, o.length), isNull);
    expect((await FilmSobre.de(lis, o.length)).passe(0, o), o, reason: 'rien à ôter');
    // Chaque morceau est où la table le dit : la première image, précédée de sa longueur.
    final d = ByteData.sublistView(o), table = _ou(o, 'stco');
    final premiere = d.getUint32(table + 12);
    expect(o.sublist(premiere, premiere + 25), [0, 0, 0, 21, 0x65, ...List.filled(20, 2)]);
    expect(latin1.decode(o).split('trak').length, 3);
  });

  test('sans micro, une seule piste ; sans image, rien', () {
    final m = _film(son: false);
    expect(m.muet, true);
    expect(latin1.decode(m.finis()).split('trak').length, 2);
    expect((Mp4()..son(_o([0x12, 0x08]), 44100)).vide, true);
  });

  test('rien ne précède la première image entière, et le temps ne recule jamais', () {
    final m = Mp4()
      ..image(_reglage, largeur: 640, hauteur: 360)
      ..son(_o([0x12, 0x08]), 44100)
      ..ajoute(_o([1]), 900, son: true)
      ..ajoute(_image(1), 1000, son: false)
      ..ajoute(_image(0), 2000, son: false, cle: true)
      ..ajoute(_o([1]), 1500, son: true)
      ..ajoute(_image(1), 1000, son: false);
    final o = m.finis();
    expect(latin1.decode(o).split('trak').length, 2);
    expect(ByteData.sublistView(o).getUint32(_ou(o, 'stsz') + 12), 2);
  });

  testWidgets('les morceaux du système font une vidéo, avec sa première image', (t) async {
    final m = t.binding.defaultBinaryMessenger, recus = <(String, Object?)>[];
    const camera = MethodChannel('shhgone/camera'), lecteur = MethodChannel('shhgone/lecteur');
    Future<void> dit(String quoi, Map<String, Object> x) =>
        m.handlePlatformMessage(camera.name, camera.codec.encodeMethodCall(MethodCall(quoi, x)), (_) {});
    m.setMockMethodCallHandler(camera, (a) async {
      recus.add((a.method, a.arguments));
      if (a.method != 'arrete') return null;
      // Les derniers morceaux arrivent avant la réponse.
      await dit('bout', {'son': false, 'o': _image(1), 't': 40000, 'cle': false});
      return null;
    });
    Uint8List? lue;
    m.setMockMethodCallHandler(lecteur, (a) async {
      lue = a.arguments as Uint8List;
      return _o([0xFF, 0xD8]);
    });

    final c = (await CameraNative.ouvre(const Duration(minutes: 3)))!;
    await dit('vue', {'texture': 3, 'largeur': 1280, 'hauteur': 720, 'tours': 1, 'miroir': true, 'lampe': true});
    await t.pumpWidget(Directionality(textDirection: TextDirection.ltr, child: c.vue));
    expect(t.widget<RotatedBox>(find.byType(RotatedBox)).quarterTurns, 1);
    expect(c.lampe.value, true);

    expect(await c.filme(), true);
    await dit('piste', {'son': false, 'reglage': _reglage, 'largeur': 1280, 'hauteur': 720, 'droit': 90});
    await dit('bout', {'son': false, 'o': _image(0), 't': 0, 'cle': true});
    final p = (await c.arrete())!;
    expect((p.muet, p.film), (true, const Duration(milliseconds: 80)));
    expect(p.image, [0xFF, 0xD8]);
    expect(p.video, lue);
    // Trois minutes tiennent dans ce que le pont prend d'un coup.
    final debit = recus.firstWhere((x) => x.$1 == 'filme').$2! as int;
    expect((debit + 70000) * 180 ~/ 8, lessThan(30 << 20));

    c.veille(true);
    await t.pump();
    expect(find.byType(Texture), findsNothing);
    c.ferme();
    expect(recus.map((x) => x.$1), ['ouvre', 'filme', 'arrete', 'dors', 'ferme']);
  });
}
