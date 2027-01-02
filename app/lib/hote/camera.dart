import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../modele/camera.dart';
import '../modele/modele.dart';
import 'lecteur.dart';
import 'mp4.dart';
import 'vue_native.dart';

/// L'appareil photo du système (`Camera.kt`, `Camera.swift`). La photo revient redessinée ; la vidéo, par morceaux.
class CameraNative implements Camera {
  CameraNative._(this._debit);
  static const _canal = MethodChannel('shhgone/camera');

  /// Une vidéo de la plus longue durée tient dans ce que le pont prend d'un coup (32 Mio), son et table compris.
  static const _octetsMax = 29 << 20;

  static Future<bool> permet() async => (await _canal.invokeMethod<bool>('permet'))!;

  /// Rien : aucune caméra ne répond. [max] : durée de la plus longue vidéo.
  static Future<CameraNative?> ouvre(Duration max) async {
    final c = CameraNative._(min(4000000, _octetsMax * 8 ~/ max.inSeconds - 70000));
    _canal.setMethodCallHandler(c._recois);
    try {
      await _canal.invokeMethod<void>('ouvre');
      return c;
    } on PlatformException {
      c.ferme();
      return null;
    }
  }

  final int _debit;
  final _vue = ValueNotifier<Map<Object?, Object?>?>(null);
  @override
  final ValueNotifier<bool> lampe = ValueNotifier(false);
  Mp4? _film;

  @override
  Widget get vue => ValueListenableBuilder(
    valueListenable: _vue,
    builder: (_, v, _) => v == null ? const SizedBox.expand() : SizedBox.expand(child: VueNative(v, fit: BoxFit.cover)),
  );

  Future<void> _recois(MethodCall a) async {
    final x = a.arguments as Map<Object?, Object?>, son = x['son'] == true;
    switch (a.method) {
      case 'vue':
        _vue.value = x;
        lampe.value = x['lampe']! as bool;
      case 'piste' when son:
        _film?.son(x['reglage']! as Uint8List, x['hz']! as int);
      case 'piste':
        _film?.image(
          x['reglage']! as Uint8List,
          largeur: x['largeur']! as int,
          hauteur: x['hauteur']! as int,
          droit: x['droit']! as int,
        );
      case 'bout':
        _film?.ajoute(x['o']! as Uint8List, x['t']! as int, son: son, cle: x['cle']! as bool);
    }
  }

  void _demande(String quoi, [Object? x]) => _canal.invokeMethod<void>(quoi, x).ignore();

  @override
  void retourne() => _demande('retourne');
  @override
  void eclaire(bool oui) => _demande('eclaire', oui);

  @override
  Future<Photo?> photo() async {
    try {
      return Photo(await _canal.invokeMethod<Uint8List>('photo'));
    } on PlatformException {
      return null;
    }
  }

  @override
  Future<bool> filme() async {
    _film = Mp4();
    try {
      await _canal.invokeMethod<void>('filme', _debit);
      return true;
    } on PlatformException {
      _film = null;
      return false;
    }
  }

  @override
  Future<Photo?> arrete() async {
    try {
      await _canal.invokeMethod<void>('arrete');
      final f = _film;
      _film = null;
      if (f == null || f.vide) return null;
      final muet = f.muet, duree = f.duree, video = f.finis();
      return Photo(await LecteurNatif.apercu(video), film: duree, muet: muet, video: video);
    } on PlatformException {
      return null;
    }
  }

  @override
  void veille(bool oui) {
    if (oui) _vue.value = null;
    _demande(oui ? 'dors' : 'reveille');
  }

  @override
  void ferme() {
    _canal.setMethodCallHandler(null);
    _demande('ferme');
    _vue.dispose();
    lampe.dispose();
  }
}
