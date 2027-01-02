import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/gardes.dart';
import 'package:shhgone/hote/hote.dart';
import 'package:shhgone/hote/plateforme.dart';

import 'banc.dart';

/// Un téléphone sans compte, au trousseau vide.
class Vierge implements Plateforme {
  Vierge(this.dossier);
  final String dossier;
  @override
  Future<Telephone> telephone() async =>
      Telephone(dossier: dossier, demarrage: null, marque: '', modele: '', systeme: '', app: '1.0.0');
  @override
  Future<Uint8List?> lis(String nom) async => null;
  @override
  Future<void> garde(String nom, Uint8List? cle) async {}
  @override
  Future<Uint8List> puce([String? cle]) async => Uint8List(65)..[0] = 4;
  @override
  Future<Uint8List?> signe(Uint8List enonce, [String? cle]) async => null;
  @override
  Future<void> oubliePuce(String cle) async {}
  @override
  Future<Uint8List?> creePasskey(String options) async => null;
  @override
  Future<Uint8List?> utilisePasskey(String options) async => null;
}

void main() {
  for (final (quoi, n, taille) in [
    ('5 000 enregistrements', 5000, 300),
    ('40 Mio', 40, 1 << 20),
    ('un seul de 20 Mio', 1, 20 << 20),
  ]) {
    test("$quoi gardés : l'app s'ouvre", skip: pont == null ? 'make test-hotes' : false, () async {
      final d = Directory.systemTemp.createTempSync('shh-demarrage-');
      addTearDown(() => d.deleteSync(recursive: true));
      Gardes.ouvre(d)
        ..ecris([for (var i = 0; i < n; i++) ('n$i', Uint8List(taille))])
        ..assure()
        ..ferme();
      final vue = Completer<String>();
      final h = await Hote.lance(
        site: Uri.parse('http://127.0.0.1:9'),
        plateforme: Vierge(d.path),
        bibliotheque: pont,
        vue: (a) => a['a'] == 'vue' && !vue.isCompleted ? vue.complete(a['porte']! as String) : null,
      );
      addTearDown(h.ferme);
      expect(await vue.future.timeout(const Duration(seconds: 20)), 'bienvenue');
    });
  }
}
