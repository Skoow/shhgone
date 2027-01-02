import 'package:flutter/services.dart';

import '../modele/source.dart' show Accord, Acces;

/// Photos, vocaux et documents, par le code natif (`Medias.kt`, `Medias.swift`). Un refus du système lève
/// une [PlatformException].
abstract interface class Medias {
  /// Une photo choisie dans le sélecteur du système, redessinée en JPEG de 2 048 points au plus : ni lieu,
  /// ni date, ni appareil. Rien : abandon.
  Future<Uint8List?> photo();

  /// Une image prise ou faite dans l'app, redessinée de la même façon, [cote] points au plus.
  Future<Uint8List> redessine(Uint8List o, {int cote = 2048});

  /// Un fichier choisi dans le sélecteur du système, laissé où il est : [lis] le rouvre par sa `ref`. Rien : abandon.
  Future<({String ref, String nom, int taille})?> document();

  /// [n] octets depuis [de] au plus, puis la taille et la date du fichier une fois lus.
  Future<({Uint8List octets, int taille, int date})> lis(String ref, int de, int n);

  /// Plus aucun fichier choisi ne se relit.
  Future<void> oublie();

  Future<Accord> accorde(Acces a, {required bool demande});

  /// Ouvre le micro ; faux : la personne ne l'a pas permis.
  Future<bool> enregistre();

  /// Force de la voix, de 0 à 1 ; rien : le système a repris le micro.
  Future<double?> niveau();

  /// Ferme le micro et rend le son en AAC (ADTS) : deux bouts à la suite font un seul son.
  Future<Uint8List> finis();

  Future<void> joue(Uint8List son, Duration de, double vitesse);
  Future<void> tais();

  /// Un fichier neuf dans Téléchargements, sans rien écraser ; rend le nom du dossier. [cle] le désigne ensuite ; déjà
  /// ouverte, ce qu'elle avait écrit s'efface.
  Future<String> ouvreFichier(String cle, String nom);
  Future<void> ajoute(String cle, Uint8List o);

  /// Pas gardé : effacé.
  Future<void> fermeFichier(String cle, {required bool garde});
}

class MediasNatifs implements Medias {
  const MediasNatifs();
  static const _canal = MethodChannel('shhgone/medias');

  @override
  Future<Uint8List?> photo() => _canal.invokeMethod('photo');
  @override
  Future<Uint8List> redessine(Uint8List o, {int cote = 2048}) async =>
      (await _canal.invokeMethod<Uint8List>('redessine', {'o': o, 'cote': cote}))!;
  @override
  Future<({String ref, String nom, int taille})?> document() async {
    final d = await _canal.invokeMapMethod<String, Object>('document');
    return d == null ? null : (ref: d['ref']! as String, nom: d['nom']! as String, taille: d['taille']! as int);
  }

  @override
  Future<({Uint8List octets, int taille, int date})> lis(String ref, int de, int n) async {
    final l = (await _canal.invokeMapMethod<String, Object>('lis', {'ref': ref, 'de': de, 'n': n}))!;
    return (octets: l['o']! as Uint8List, taille: l['taille']! as int, date: l['date']! as int);
  }

  @override
  Future<void> oublie() => _canal.invokeMethod('oublie');
  @override
  Future<Accord> accorde(Acces a, {required bool demande}) async =>
      Accord.values.byName((await _canal.invokeMethod<String>('accorde', {'quoi': a.name, 'demande': demande}))!);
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
  Future<String> ouvreFichier(String cle, String nom) async =>
      (await _canal.invokeMethod<String>('ouvre', {'cle': cle, 'nom': nom}))!;
  @override
  Future<void> ajoute(String cle, Uint8List o) => _canal.invokeMethod('ajoute', {'cle': cle, 'o': o});
  @override
  Future<void> fermeFichier(String cle, {required bool garde}) =>
      _canal.invokeMethod('ferme', {'cle': cle, 'garde': garde});
}
