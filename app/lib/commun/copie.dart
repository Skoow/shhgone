import 'package:flutter/services.dart';

const _canal = MethodChannel('shhgone/copie');

/// Copie un secret : caché à l'écran par Android, jamais partagé avec un autre appareil Apple, effacé par le code
/// natif après une minute si c'est encore lui.
Future<void> copieSecret(String t) async {
  try {
    await _canal.invokeMethod<void>('secret', t);
  } on MissingPluginException {
    // La page web d'essai, où la clé est fausse.
    await Clipboard.setData(ClipboardData(text: t));
  }
}
