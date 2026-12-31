import '../modele/modele.dart';

/// Le QR code de la maquette, pour les essais : un 1 devant, puis ses cases, en hexadécimal.
final codeEssai = CodeQr(37, [
  for (final c in BigInt.parse(
    '3fc12c0c7f82d5c52a0dd7b062176ea8f934bb759b54d5d82e17caa0ff555555fc0058eee004f843edbe512a1b5b689be848'
    'f5673bf30a57d7c37536bdd856f7f2f3539bed7500534cb516ccded5e2cc82015b4913e62288715c460d748ff16534ad128f'
    'fd74a3b2cacdd743425d5541fe5c78402400d29f0e1ca295f5cc789b6b95fdda093f2009d6d48cff505685760b56a2e31742'
    '2fe3f2ba2eaa00edd5fc3ac4e08c818391fc81bb1a9',
    radix: 16,
  ).toRadixString(2).substring(1).split(''))
    c == '1',
]);
