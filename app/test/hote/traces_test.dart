import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/traces.dart';

import 'banc.dart';

List<int> boite(String nom, List<int> corps) => [
  ...(ByteData(4)..setUint32(0, 8 + corps.length)).buffer.asUint8List(),
  ...ascii.encode(nom),
  ...corps,
];
List<int> mots(List<int> l) => [for (final x in l) ...(ByteData(4)..setUint32(0, x)).buffer.asUint8List()];

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<ui.Image> lue(Uint8List o) async => (await (await ui.instantiateImageCodec(o)).getNextFrame()).image;
  Future<Uint8List> points(ui.Image i) async => (await i.toByteData())!.buffer.asUint8List();

  test('photo : ni lieu, ni appareil, ni date ; mêmes points, même sens', () async {
    final avant = photoSituee.readAsBytesSync(), apres = photoSobre(avant);
    for (final x in ['ESSAI', '2027']) {
      expect(contient(avant, ascii.encode(x)), isTrue);
      expect(contient(apres, ascii.encode(x)), isFalse, reason: x);
    }
    final a = await lue(avant), b = await lue(apres);
    expect((b.width, b.height), (1500, 3000));
    expect(await points(b), await points(a));
    expect(photoSobre(apres), apres);
  });

  test('photo : rien après la fin, et un fichier abîmé est refusé', () {
    final o = jpeg([1, 2, 3]);
    expect(photoSobre(Uint8List.fromList([...o, ...ascii.encode('une autre image')])), o);
    final entiere = photoSituee.readAsBytesSync();
    for (final n in [0, 3, 30, 400, entiere.length ~/ 2, entiere.length - 1]) {
      expect(() => photoSobre(Uint8List.sublistView(entiere, 0, n)), throwsFormatException, reason: '$n');
    }
    expect(() => photoSobre(File('test/hote/vignette.webp').readAsBytesSync()), throwsFormatException);
  });

  File copie(List<int> o) {
    final d = Directory.systemTemp.createTempSync('shh-traces-');
    addTearDown(() => d.deleteSync(recursive: true));
    return File('${d.path}/v')..writeAsBytesSync(o);
  }

  test('vidéo : ni lieu ni appareil, et rien ne se déplace', () {
    final avant = videoSituee.readAsBytesSync(), f = copie(avant);
    videoSobre(f);
    final apres = f.readAsBytesSync();
    expect(apres, hasLength(avant.length));
    final udta = avant.length - 98;
    expect(ascii.decode(avant.sublist(udta + 4, udta + 8)), 'udta');
    // Entre l'en-tête et l'image, une boîte vide a changé de nom.
    expect(apres.sublist(28, udta), avant.sublist(28, udta));
    expect(apres.sublist(udta + 8), everyElement(0));
  });

  test('vidéo : une piste de données part avec ce qu’elle décrit, et ce qui suit le film aussi', () {
    List<int> piste(String sorte, List<int> stbl) => boite(
      'trak',
      boite('mdia', [
        ...boite('hdlr', [
          ...mots([0, 0]),
          ...ascii.encode(sorte),
        ]),
        ...boite('minf', boite('stbl', stbl)),
      ]),
    );
    final debut = boite('ftyp', []);
    final film = [
      ...debut,
      ...boite('mdat', ascii.encode('IMAGElieu-AlieuBIMAGE')),
      ...boite('moov', [
        ...piste('vide', boite('stco', mots([0, 1, 16]))),
        ...piste('meta', [
          ...boite('stsc', mots([0, 2, 1, 1, 1, 2, 1, 1])),
          ...boite('stsz', mots([0, 0, 2, 6, 5])),
          ...boite('stco', mots([0, 2, 21, 27])),
        ]),
        ...boite('meta', ascii.encode('+48.8+002.3')),
      ]),
      ...boite('uuid', ascii.encode('appareil')),
    ];
    final f = copie(film);
    videoSobre(f);
    final o = f.readAsBytesSync();
    expect(o, hasLength(film.length));
    expect(String.fromCharCodes(o.sublist(16, 37)), 'IMAGE${'\u0000' * 11}IMAGE');
    for (final x in ['meta', '+48', 'appareil', 'uuid']) {
      expect(contient(o, ascii.encode(x)), isFalse, reason: x);
    }
    expect(contient(o, ascii.encode('vide')), isTrue);
  });

  test('vidéo abîmée : refusée', () {
    final o = videoSituee.readAsBytesSync();
    for (final n in [5, 30, o.length - 1]) {
      expect(() => videoSobre(copie(o.sublist(0, n))), throwsFormatException, reason: '$n');
    }
  });
}
