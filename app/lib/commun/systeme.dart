import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/services.dart';

const _canal = MethodChannel('shhgone/systeme');

/// Ouvre le partage du téléphone. Faux : pas de partage ici, le texte est copié.
Future<bool> partage(String texte) async {
  try {
    await _canal.invokeMethod<void>('partage', texte);
    return true;
  } on MissingPluginException {
    await Clipboard.setData(ClipboardData(text: texte));
    return false;
  }
}

/// Les réglages de l'app dans le téléphone : les permissions s'y redonnent.
void reglagesTelephone() => _canal.invokeMethod<void>('reglages').ignore();

/// Trois notes et une vibration : une demande vient de s'afficher. Ne coupe ni le micro ni l'appel.
Future<void> sonneDemande() async {
  HapticFeedback.mediumImpact();
  try {
    await _canal.invokeMethod<void>('signal', _notes);
  } on MissingPluginException {
    // Sans son sur la page web d'essai.
  }
}

/// Sol, si puis mi, qui s'éteignent : un WAV de 16 bits à 22 050 Hz, son en-tête de 44 octets puis le son.
final _notes = () {
  const hz = 22050, n = hz * 102 ~/ 100;
  double note(double t, double f, double force, double duree) =>
      t < 0 || t > duree ? 0 : sin(2 * pi * f * t) * force * min(1, t / .01) * pow(1 - t / duree, 2);
  final o = ByteData(44 + 2 * n);
  for (final (i, x) in [0x52494646, 0, 0x57415645, 0x666D7420].indexed) {
    o.setUint32(4 * i, x);
  }
  o
    ..setUint32(4, 36 + 2 * n, Endian.little)
    ..setUint32(16, 16, Endian.little)
    ..setUint16(20, 1, Endian.little)
    ..setUint16(22, 1, Endian.little)
    ..setUint32(24, hz, Endian.little)
    ..setUint32(28, 2 * hz, Endian.little)
    ..setUint16(32, 2, Endian.little)
    ..setUint16(34, 16, Endian.little)
    ..setUint32(36, 0x64617461)
    ..setUint32(40, 2 * n, Endian.little);
  for (var i = 0; i < n; i++) {
    final t = i / hz, v = note(t, 784, .22, .34) + note(t - .15, 988, .22, .34) + note(t - .3, 1319, .22, .7);
    o.setInt16(44 + 2 * i, (v * 32767).round(), Endian.little);
  }
  return o.buffer.asUint8List();
}();
