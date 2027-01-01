import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'gardes.dart' show Gardes;
import 'moteur.dart' show assureDossier;

/// Photos, vocaux et fichiers : des segments déjà scellés par le moteur, un dossier par pièce, sous des
/// noms qui ne disent rien.
class Pieces {
  Pieces(String dossier) : _dossier = Directory('$dossier/pieces');
  final Directory _dossier;

  /// Octets `[de, fin)` d'un fichier choisi par la personne ; rien s'il est plus court ou illisible.
  static Uint8List? source(String chemin, int de, int fin) {
    try {
      final f = File(chemin).openSync();
      try {
        f.setPositionSync(de);
        final o = f.readSync(fin - de);
        return o.length == fin - de ? o : null;
      } finally {
        f.closeSync();
      }
    } on FileSystemException {
      return null;
    }
  }

  /// Octets `[de, fin)` d'un gros fichier laissé à sa place, puis sa taille et sa date une fois lus.
  static ({Uint8List octets, int taille, int date})? original(String chemin, int de, int fin) {
    try {
      final f = File(chemin), l = f.openSync();
      try {
        l.setPositionSync(de);
        final octets = l.readSync(fin - de);
        return (octets: octets, taille: l.lengthSync(), date: max(0, f.lastModifiedSync().millisecondsSinceEpoch));
      } finally {
        l.closeSync();
      }
    } on FileSystemException {
      return null;
    }
  }

  Uint8List? lis(String piece, int de) {
    try {
      return File('${_dossier.path}/$piece/$de').readAsBytesSync();
    } on FileSystemException {
      return null;
    }
  }

  /// Vrai une fois sur le disque.
  bool ecris(String piece, int de, Uint8List o) {
    final d = Directory('${_dossier.path}/$piece'), neuf = File('${d.path}/$de.neuf');
    try {
      d.createSync(recursive: true);
      neuf
        ..writeAsBytesSync(o, flush: true)
        ..renameSync('${d.path}/$de');
      return assureDossier(d.path) && assureDossier(_dossier.path);
    } on FileSystemException {
      return false;
    }
  }

  /// Efface toutes les autres de cette [etiquette].
  void garde(String etiquette, Set<String> pieces) {
    if (!_dossier.existsSync()) return;
    for (final d in _dossier.listSync()) {
      final nom = d.uri.pathSegments.lastWhere((s) => s.isNotEmpty);
      if (Gardes.etiquette(nom) == etiquette && !pieces.contains(nom)) d.deleteSync(recursive: true);
    }
  }
}
