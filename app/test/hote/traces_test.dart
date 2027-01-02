import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/traces.dart';
import 'package:shhgone/modele/modele.dart' show Situe;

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

  Lit dans(List<int> o) =>
      (de, n) async => Uint8List.fromList(o.sublist(de, de + n));
  Future<Uint8List> sobre(List<int> o) async => (await FilmSobre.de(dans(o), o.length)).passe(0, Uint8List.fromList(o));
  Future<Situe?> lieu(List<int> o) => situe(dans(o), o.length);

  test('un lieu se trouve dans une photo ou une vidéo, et nulle part ailleurs', () async {
    final photo = photoSituee.readAsBytesSync(), film = videoSituee.readAsBytesSync();
    expect(await lieu(photo), Situe.photo);
    expect(await lieu(photoSobre(photo)), isNull);
    expect(await lieu(film), Situe.film);
    expect(await lieu(await sobre(film)), isNull);
    expect(await lieu(File('test/hote/vignette.webp').readAsBytesSync()), isNull);

    // Le même Exif, tel qu'un iPhone le range dans un HEIC, puis dans un PDF.
    final exif = photo.sublist(0, 2000);
    expect(await lieu([...boite('ftyp', ascii.encode('heic')), ...boite('mdat', exif)]), Situe.photo);
    expect(await lieu([...ascii.encode('%PDF-1.7 et la suite'), ...photo]), isNull);
    expect(
      await lieu([
        ...jpeg([1, 2, 3]),
        ...ascii.encode('<x exif:GPSLatitude="48,51N"/>'),
      ]),
      Situe.photo,
    );
    for (final n in [0, 3, 11]) {
      expect(await lieu(photo.sublist(0, n)), isNull);
    }
  });

  test('un appareil qui ne savait pas où il était ne dit aucun lieu', () async {
    List<int> exif(int degres) => [
      ...'MM\u0000*'.codeUnits, ...mots([8]), 0, 1, 0x88, 0x25, 0, 4, ...mots([1, 26, 0]), //
      0, 1, 0, 2, 0, 5, ...mots([3, 44, 0]), ...mots([degres, 1, 0, 1, 0, 1]),
    ];
    for (final (degres, dit) in [(48, Situe.photo), (0, null)]) {
      final o = exif(degres);
      expect(await lieu([0xff, 0xd8, 0xff, 0xe1, 0, o.length + 8, ...ascii.encode('Exif'), 0, 0, ...o]), dit);
    }
  });

  test('vidéo : ni lieu ni appareil, et rien ne se déplace', () async {
    final avant = videoSituee.readAsBytesSync(), apres = await sobre(avant);
    expect(apres, hasLength(avant.length));
    final udta = avant.length - 98;
    expect(ascii.decode(avant.sublist(udta + 4, udta + 8)), 'udta');
    // Entre l'en-tête et l'image, une boîte vide a changé de nom.
    expect(apres.sublist(28, udta), avant.sublist(28, udta));
    expect(apres.sublist(udta + 8), everyElement(0));
  });

  test('vidéo : une piste de données part avec ce qu’elle décrit, et ce qui suit le film aussi', () async {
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
    final o = await sobre(film);
    // Lue par morceaux, elle est la même.
    final f = await FilmSobre.de(dans(film), film.length);
    expect([
      for (var i = 0; i < film.length; i += 7)
        ...f.passe(i, Uint8List.fromList(film.sublist(i, min(i + 7, film.length)))),
    ], o);
    expect(o, hasLength(film.length));
    expect(String.fromCharCodes(o.sublist(16, 37)), 'IMAGE${'\u0000' * 11}IMAGE');
    for (final x in ['meta', '+48', 'appareil', 'uuid']) {
      expect(contient(o, ascii.encode(x)), isFalse, reason: x);
    }
    expect(contient(o, ascii.encode('vide')), isTrue);
  });

  test('vidéo abîmée : refusée', () async {
    final o = videoSituee.readAsBytesSync();
    for (final n in [5, 30, o.length - 1]) {
      await expectLater(sobre(o.sublist(0, n)), throwsFormatException, reason: '$n');
    }
  });
}
