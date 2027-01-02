import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../modele/camera.dart';
import 'vue_native.dart';

/// Une vidéo lue par le système depuis la mémoire (`Lecteur.kt`, `Lecteur.swift`), une seule à la fois.
class LecteurNatif implements Lecteur {
  LecteurNatif._(this._v);
  static const _canal = MethodChannel('shhgone/lecteur');

  /// La première image, en JPEG.
  static Future<Uint8List> apercu(Uint8List video) async => (await _canal.invokeMethod<Uint8List>('apercu', video))!;

  /// Rien : elle ne se lit pas.
  static Future<LecteurNatif?> ouvre(Uint8List video) async {
    try {
      return LecteurNatif._((await _canal.invokeMapMethod<Object?, Object?>('ouvre', video))!);
    } on PlatformException {
      _canal.invokeMethod<void>('ferme').ignore();
      return null;
    }
  }

  final Map<Object?, Object?> _v;
  Timer? _regarde;
  @override
  final ValueNotifier<double> part = ValueNotifier(0);
  @override
  Duration get duree => Duration(milliseconds: _v['duree']! as int);
  @override
  Widget get vue => VueNative(_v, fit: BoxFit.contain);

  @override
  void joue(bool oui) {
    _regarde?.cancel();
    _canal.invokeMethod<void>(oui ? 'joue' : 'pause').ignore();
    if (!oui) return;
    if (part.value == 1) part.value = 0;
    _regarde = Timer.periodic(const Duration(milliseconds: 100), (t) async {
      final ou = await _canal.invokeMethod<int>('ou');
      if (!t.isActive) return;
      if (ou == null || ou < 0) {
        t.cancel();
        part.value = 1;
      } else {
        part.value = (ou / duree.inMilliseconds).clamp(0, .999);
      }
    });
  }

  @override
  void ferme() {
    _regarde?.cancel();
    _canal.invokeMethod<void>('ferme').ignore();
    part.dispose();
  }
}
