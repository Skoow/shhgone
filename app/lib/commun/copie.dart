import 'package:flutter/services.dart';

const _canal = MethodChannel('shhgone/copie');

/// Copie un message ou la clé : caché à l'écran par Android, jamais partagé avec un autre appareil Apple. L'app ne
/// l'efface pas : la personne peut le coller quand elle veut (D42-280).
Future<void> copie(String t) async {
  try {
    await _canal.invokeMethod<void>('secret', t);
  } on MissingPluginException {
    // La page web d'essai, où la clé est fausse.
    await Clipboard.setData(ClipboardData(text: t));
  }
}
