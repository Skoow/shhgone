import 'dart:typed_data';

import 'package:shhgone/hote/appels.dart';
import 'package:shhgone/hote/moteur.dart' show Action;

/// Le micro et la connexion d'un faux téléphone : il dit ce que WebRTC dirait, sans son. Deux d'entre eux sont reliés
/// quand chacun a la description et la clé de l'autre.
class MediaEssai implements MediaAppel {
  MediaEssai(this.adresse);

  /// Celle de ce téléphone : elle ne doit jamais quitter le moteur.
  final String adresse;
  late void Function(Action) _dis;
  @override
  set entend(void Function(Action) f) => _dis = f;

  var permis = true;
  final faits = <Action>[];

  /// Ordres reçus, par leur nom.
  Iterable<Action> ordres(String quoi) => faits.where((a) => a['quoi'] == quoi);

  var micro = false, camera = false, fort = false;
  String? son;
  Uint8List? maCle, saCle;
  final distantes = <String>[], candidats = <String>[];

  /// Sans bail neuf à cette heure, le son se coupe (heure de l'horloge du téléphone).
  int? bail;

  void _constate() => _dis({'quoi': 'constat', 'micro': micro ? 'ouvert' : 'ferme', 'camera': camera, 'son': ?son});

  String _sdp(String role) =>
      'v=0\r\na=setup:$role\r\na=fingerprint:sha-256 ${List.filled(32, 'AB').join(':')}\r\n'
      'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\n'
      'a=candidate:1 1 udp 2122260223 $adresse 50000 typ host\r\n'
      'm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=rtpmap:96 VP8/90000\r\n';

  void _decrit(Action a, {required bool offre}) {
    final ou = {'ik': a['ik'], 'identite': a['identite'], 'paire': a['paire']};
    _dis({'quoi': 'decrit', ...ou, 'offre': offre, 'sdp': _sdp(offre ? 'actpass' : 'active')});
    for (final c in [
      'candidate:1 1 udp 2122260223 $adresse 50000 typ host',
      'candidate:2 1 udp 41885439 192.0.2.7 50001 typ relay raddr $adresse rport 50002',
    ]) {
      _dis({'quoi': 'candidat', ...ou, 'candidat': c, 'mid': '0', 'ligne': 0});
    }
  }

  @override
  Future<void> fais(Action a) async {
    faits.add(a);
    switch (a['quoi']) {
      case 'ouvrir_micro':
        micro = permis;
        camera = permis && a['video'] == true;
        _dis({'quoi': 'media', 'essai': a['essai'], 'camera': ?(permis ? camera : null)});
        _constate();
      case 'lacher':
        micro = camera = false;
        _constate();
      case 'permis':
        bail = a['jusqu_a'] as int?;
      case 'son':
        son = a['son'] as String?;
        _constate();
      case 'couper':
        if (a['micro'] == true) micro = false;
        if (a['camera'] == true) camera = false;
        if (a['son'] == true) son = null;
        _constate();
      case 'paire':
        maCle = a['cle']! as Uint8List;
        if (a['offre'] == true) _decrit(a, offre: true);
      case 'distante':
        saCle = a['cle']! as Uint8List;
        distantes.add(a['sdp']! as String);
        if (a['offre'] == true) _decrit(a, offre: false);
        _dis({'quoi': 'lien', 'ik': a['ik'], 'identite': a['identite'], 'paire': a['paire'], 'etat': 'lie'});
      case 'candidat':
        candidats.add(a['candidat']! as String);
    }
  }

  @override
  Future<void> hautParleur(bool oui) async => fort = oui;
}
