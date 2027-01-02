import 'package:flutter/services.dart';

class Telephone {
  const Telephone({
    required this.dossier,
    required this.demarrage,
    required this.marque,
    required this.modele,
    required this.systeme,
    required this.app,
  });

  /// Dossier de l'app, hors sauvegarde ; identifiant du démarrage en cours, s'il est connu.
  final String dossier, marque, modele, systeme, app;
  final String? demarrage;
}

/// Une clé du trousseau qui ne se relira plus jamais, et pas seulement tant que le téléphone est verrouillé.
class Perdue implements Exception {
  const Perdue();
}

/// Ce que seul le système sait faire : trousseau, passkey, puce.
abstract interface class Plateforme {
  Future<Telephone> telephone();

  /// Clé du trousseau : cet appareil seulement, dès le premier déverrouillage, jamais sauvegardée. Rien : aucune.
  /// Lève [Perdue], ou autre chose si le trousseau ne répond pas encore.
  Future<Uint8List?> lis(String nom);

  /// Rien : effacée. Lève si le trousseau refuse.
  Future<void> garde(String nom, Uint8List? cle);

  /// Clé P-256 de la puce, créée au premier besoin : publique, non compressée (65 octets).
  /// Chaque identité ajoutée a la sienne, sous le nom [cle].
  Future<Uint8List> puce([String? cle]);

  /// Signature ECDSA SHA-256 (DER) par cette clé, sans rien demander à la personne.
  Future<Uint8List?> signe(Uint8List enonce, [String? cle]);

  /// Efface la clé d'une identité ajoutée.
  Future<void> oubliePuce(String cle);

  /// Cérémonies WebAuthn : options et réponse en JSON, sortie PRF comprise. Rien : abandon.
  Future<Uint8List?> creePasskey(String options);
  Future<Uint8List?> utilisePasskey(String options);
}

/// Le vrai téléphone, par le code natif (`MainActivity.kt`, `Trousseau.swift`).
class PlateformeNative implements Plateforme {
  const PlateformeNative();
  static const _canal = MethodChannel('shhgone/plateforme');

  @override
  Future<Telephone> telephone() async {
    final m = (await _canal.invokeMapMethod<String, String>('telephone'))!;
    return Telephone(
      dossier: m['dossier']!,
      demarrage: m['demarrage'],
      marque: m['marque'] ?? '',
      modele: m['modele'] ?? '',
      systeme: m['systeme'] ?? '',
      app: m['app'] ?? '',
    );
  }

  @override
  Future<Uint8List?> lis(String nom) async {
    try {
      return await _canal.invokeMethod('lis', {'nom': nom});
    } on PlatformException catch (e) {
      throw e.code == 'perdu' ? const Perdue() : e;
    }
  }

  @override
  Future<void> garde(String nom, Uint8List? cle) => _canal.invokeMethod('garde', {'nom': nom, 'cle': cle});
  @override
  Future<Uint8List> puce([String? cle]) async => (await _canal.invokeMethod<Uint8List>('puce', {'nom': cle}))!;
  @override
  Future<Uint8List?> signe(Uint8List enonce, [String? cle]) =>
      _canal.invokeMethod('signe', {'nom': cle, 'enonce': enonce});
  @override
  Future<void> oubliePuce(String cle) => _canal.invokeMethod('oubliePuce', {'nom': cle});
  @override
  Future<Uint8List?> creePasskey(String options) => _canal.invokeMethod('creePasskey', {'options': options});
  @override
  Future<Uint8List?> utilisePasskey(String options) => _canal.invokeMethod('utilisePasskey', {'options': options});
}
