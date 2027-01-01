import 'dart:async';

import 'package:flutter/foundation.dart';

/// Le journal du téléphone est lisible par d'autres que la personne, et une erreur peut citer un message : dans la
/// version publiée, rien ne s'y écrit.
void taisErreurs({bool publiee = kReleaseMode}) {
  if (!publiee) return;
  FlutterError.onError = (_) {};
  PlatformDispatcher.instance.onError = (_, _) => true;
}

/// De même dans un autre isolat.
void sansJournal(void Function() f, {bool publiee = kReleaseMode}) => publiee ? runZonedGuarded(f, (_, _) {}) : f();
