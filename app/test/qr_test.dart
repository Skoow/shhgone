import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/qr.dart';

/// Le même texte par un autre encodeur (python-qrcode, version 9, correction H, masque 0), une rangée par nombre.
const _reference = [
  0x1fd406f79ffc7f,
  0x1046c5fe336e41,
  0x174f85570fb25d,
  0x175f4839220d5d,
  0x1747c9bf73fc5d,
  0x1044dc91f21441,
  0x1fd5555555557f,
  0x000008b1ea9700,
  0x05d5163f4bf989,
  0x089bdbb4b50005,
  0x09556ad78a94ef,
  0x1b309844114ff0,
  0x07674a2fdf903d,
  0x0cac67bbcc0ab8,
  0x174030521d5b8f,
  0x0f31d898f79710,
  0x00c7e5b6695b9a,
  0x141009a224b0a5,
  0x197a93d14c879b,
  0x1d30c882224ac2,
  0x0d767e2f6e3636,
  0x0481f2fd974a08,
  0x1552fd6d8a6817,
  0x081bbc9948ffd8,
  0x01f4d1bfb333f9,
  0x1118319150b31d,
  0x13584b359e8351,
  0x051c94719b7713,
  0x09fe9b5f1b9ff0,
  0x1aaf4d95070b28,
  0x0a72df71a8465b,
  0x0b39c81a19f9e0,
  0x11741ffe4d3c32,
  0x09b93af49ab2c7,
  0x03458915098cfb,
  0x1d1bdf97907be3,
  0x0ff2ae041b9404,
  0x162691a3000b0f,
  0x1864e34da94a51,
  0x1283dc2e4df9f8,
  0x11fc0226893c68,
  0x1e3111e8c2b207,
  0x1bc1f823cd8cfb,
  0x0c1362f500a863,
  0x026355ffcbe5f4,
  0x00194d5150391f,
  0x1fc822b5e9e951,
  0x10529c51b1db18,
  0x1753731f79fdf8,
  0x17463311a68178,
  0x175f2eca251d9f,
  0x104b19f15cbe02,
  0x1fca7a2b49dd4f,
];

void main() {
  test('case pour case, le QR code de la norme', () {
    final q = enQr('shg1:${('AZaz09-_' * 11).substring(0, 87)}');
    expect(q.cote, 53);
    for (final (y, r) in _reference.indexed) {
      for (var x = 0; x < 53; x++) {
        expect(q.cases[y * 53 + x], r >> (52 - x) & 1 == 1, reason: '$x, $y');
      }
    }
  });
}
