import 'dart:convert';

import '../modele/modele.dart';

/// Le QR code d'une invitation : octets, version 9, correction H, masque 0. Les invitations font toutes
/// 92 octets ; 98 au plus.
CodeQr enQr(String texte) {
  const n = 53, donnees = 100, blocs = 8, secours = 24;
  final t = utf8.encode(texte);
  if (t.length > donnees - 2) throw ArgumentError('trop long');

  // Mode (4 bits), longueur (8), texte, fin (4), puis le remplissage.
  final octets = _joins([
    4,
    t.length >> 4,
    t.length & 15,
    for (final o in t) ...[o >> 4, o & 15],
    0,
  ]);
  for (var i = octets.length; i < donnees; i++) {
    octets.add((i - t.length).isEven ? 0xEC : 0x11);
  }

  // Quatre blocs de 12 octets puis quatre de 13, entrelacés, leurs secours ensuite.
  final l = [for (var i = 0, de = 0; i < blocs; i++) octets.sublist(de, de += i < 4 ? 12 : 13)];
  final s = [for (final b in l) _secours(b, secours)];
  final suite = [
    for (var i = 0; i < 13; i++)
      for (final b in l)
        if (i < b.length) b[i],
    for (var i = 0; i < secours; i++)
      for (final b in s) b[i],
  ];

  final cases = List.filled(n * n, false), prises = List.filled(n * n, false);
  void pose(int x, int y, bool noir) {
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    cases[y * n + x] = noir;
    prises[y * n + x] = true;
  }

  int loin(int a, int b) => a.abs() > b.abs() ? a.abs() : b.abs();
  for (var i = 0; i < n; i++) {
    pose(i, 6, i.isEven);
    pose(6, i, i.isEven);
  }
  for (final (cx, cy) in [(3, 3), (n - 4, 3), (3, n - 4)]) {
    for (var y = -4; y <= 4; y++) {
      for (var x = -4; x <= 4; x++) {
        pose(cx + x, cy + y, loin(x, y) != 2 && loin(x, y) != 4);
      }
    }
  }
  for (final (cx, cy) in [(26, 6), (6, 26), (26, 26), (46, 26), (26, 46), (46, 46)]) {
    for (var y = -2; y <= 2; y++) {
      for (var x = -2; x <= 2; x++) {
        pose(cx + x, cy + y, loin(x, y) != 1);
      }
    }
  }
  // Correction H et masque 0, puis version 9, avec leurs propres codes de la norme.
  const forme = 0x1689, version = 0x09A99;
  for (var i = 0; i < 15; i++) {
    final b = forme >> i & 1 == 1;
    i < 6
        ? pose(8, i, b)
        : i < 8
        ? pose(8, i + 1, b)
        : pose(8, n - 15 + i, b);
    i < 8
        ? pose(n - 1 - i, 8, b)
        : i == 8
        ? pose(7, 8, b)
        : pose(14 - i, 8, b);
  }
  pose(8, n - 8, true);
  for (var i = 0; i < 18; i++) {
    final b = version >> i & 1 == 1;
    pose(n - 11 + i % 3, i ~/ 3, b);
    pose(i ~/ 3, n - 11 + i % 3, b);
  }

  // Deux colonnes à la fois, de droite à gauche, en montant puis en descendant.
  var k = 0;
  for (var d = n - 1, monte = true; d > 0; d -= 2, monte = !monte) {
    if (d == 6) d--;
    for (var i = 0; i < n; i++) {
      for (final x in [d, d - 1]) {
        final y = monte ? n - 1 - i : i;
        if (prises[y * n + x]) continue;
        final noir = k < suite.length * 8 && suite[k >> 3] >> (7 - (k & 7)) & 1 == 1;
        cases[y * n + x] = noir != (x + y).isEven;
        k++;
      }
    }
  }
  return CodeQr(n, cases);
}

List<int> _joins(List<int> l) => [for (var i = 0; i < l.length; i += 2) l[i] << 4 | l[i + 1]];

int _fois(int a, int b) {
  var r = 0;
  for (var i = 7; i >= 0; i--) {
    r = r << 1 ^ (r >> 7) * 0x11D;
    if (b >> i & 1 == 1) r ^= a;
  }
  return r;
}

/// Reed-Solomon de la norme (GF(256), 0x11D).
List<int> _secours(List<int> bloc, int n) {
  final diviseur = List.filled(n, 0)..last = 1;
  for (var i = 0, racine = 1; i < n; i++, racine = _fois(racine, 2)) {
    for (var j = 0; j < n; j++) {
      diviseur[j] = _fois(diviseur[j], racine) ^ (j + 1 < n ? diviseur[j + 1] : 0);
    }
  }
  final reste = List.filled(n, 0, growable: true);
  for (final o in bloc) {
    final f = o ^ reste.removeAt(0);
    reste.add(0);
    for (var j = 0; j < n; j++) {
      reste[j] ^= _fois(diviseur[j], f);
    }
  }
  return reste;
}
