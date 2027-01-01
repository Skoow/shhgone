import 'package:flutter/services.dart';

/// Photos, vocaux et documents, par le code natif (`Medias.kt`, `Medias.swift`). Un refus du système lève
/// une [PlatformException].
abstract interface class Medias {
  /// Une photo choisie dans le sélecteur du système, redessinée en JPEG de 2 048 points au plus : ni lieu,
  /// ni date, ni appareil. Rien : abandon.
  Future<Uint8List?> photo();

  /// Ouvre le micro ; faux : la personne ne l'a pas permis.
  Future<bool> enregistre();

  /// Force de la voix, de 0 à 1 ; rien : le système a repris le micro.
  Future<double?> niveau();

  /// Ferme le micro et rend le son en AAC (ADTS) : deux bouts à la suite font un seul son.
  Future<Uint8List> finis();

  Future<void> joue(Uint8List son, Duration de, double vitesse);
  Future<void> tais();

  /// Un fichier neuf dans Téléchargements, sans rien écraser ; rend le nom du dossier. Un seul à la fois.
  Future<String> ouvreFichier(String nom);
  Future<void> ajoute(Uint8List o);

  /// Pas gardé : effacé.
  Future<void> fermeFichier({required bool garde});
}

class MediasNatifs implements Medias {
  const MediasNatifs();
  static const _canal = MethodChannel('shhgone/medias');

  @override
  Future<Uint8List?> photo() => _canal.invokeMethod('photo');
  @override
  Future<bool> enregistre() async => (await _canal.invokeMethod<bool>('enregistre'))!;
  @override
  Future<double?> niveau() => _canal.invokeMethod('niveau');
  @override
  Future<Uint8List> finis() async => (await _canal.invokeMethod<Uint8List>('finis'))!;
  @override
  Future<void> joue(Uint8List son, Duration de, double vitesse) =>
      _canal.invokeMethod('joue', {'son': son, 'de': de.inMilliseconds, 'vitesse': vitesse});
  @override
  Future<void> tais() => _canal.invokeMethod('tais');
  @override
  Future<String> ouvreFichier(String nom) async => (await _canal.invokeMethod<String>('ouvre', {'nom': nom}))!;
  @override
  Future<void> ajoute(Uint8List o) => _canal.invokeMethod('ajoute', {'o': o});
  @override
  Future<void> fermeFichier({required bool garde}) => _canal.invokeMethod('ferme', {'garde': garde});
}
