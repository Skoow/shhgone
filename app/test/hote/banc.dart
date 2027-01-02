import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/services.dart' show PlatformException;
import 'package:shhgone/hote/gardes.dart';
import 'package:shhgone/hote/appels.dart' show MediaAppel;
import 'package:shhgone/hote/hote.dart';
import 'package:shhgone/hote/medias.dart';
import 'package:shhgone/hote/mp4.dart';
import 'package:shhgone/hote/moteur.dart';
import 'package:shhgone/hote/pieces.dart';
import 'package:flutter_test/flutter_test.dart' show Matcher, fail, isA, throwsA;
import 'package:shhgone/hote/plateforme.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/source.dart' show Acces, Accord;

/// Où sont les programmes de l'essai (`make test-hotes`) ; rien : l'essai est sauté.
final String? serveurBinaire = Platform.environment['SHH_SERVEUR'];
final String? pont = Platform.environment['SHH_PONT'];
final String? telephoneBinaire = Platform.environment['SHH_TELEPHONE'];

/// Le vrai serveur, avec des données jetables, derrière un relais qui garde tout ce qui passe.
class Serveur {
  Serveur._(this._dossier, this._port, this._relais, this._sonde, this._moments);

  /// [moments] : Moments publics et signalements ouverts.
  static Future<Serveur> lance({bool moments = false}) async {
    final d = Directory.systemTemp.createTempSync('shh-hotes-');
    final alea = Random.secure();
    List<int> tire() => List.generate(32, (_) => alea.nextInt(256));
    final secrets = Directory('${d.path}/secrets')..createSync();
    Directory('${d.path}/donnees').createSync();
    File('${secrets.path}/cle').writeAsBytesSync(tire());
    File('${secrets.path}/turn')
        .writeAsStringSync([for (final x in tire()) x.toRadixString(16).padLeft(2, '0')].join());
    await Process.run('chmod', ['400', '${secrets.path}/cle', '${secrets.path}/turn']);
    final libre = await ServerSocket.bind('127.0.0.1', 0), port = libre.port;
    await libre.close();
    final s = Serveur._(d, port, await ServerSocket.bind('127.0.0.1', 0), BytesBuilder(), moments);
    s._relais.listen(s._relaie);
    await s.relance();
    return s;
  }

  final Directory _dossier;
  final int _port;
  final ServerSocket _relais;
  final BytesBuilder _sonde;
  final bool _moments;
  final _ouvertes = <Socket>{};
  final _dites = <Socket, BytesBuilder>{};

  /// Ce que les téléphones ont dit, connexion par connexion.
  List<String> get dites => [for (final o in _dites.values) latin1.decode(o.toBytes())];
  late Process _proc;

  Directory get donnees => Directory('${_dossier.path}/donnees');
  String get origine => 'http://localhost:$_port';
  Uri get site => Uri.parse('http://localhost:${_relais.port}');

  /// Tout ce qui est passé sur le réseau, dans les deux sens.
  List<int> get passe => _sonde.toBytes();

  Future<void> relance() async {
    final s = '${_dossier.path}/secrets';
    _proc = await Process.start(
      serveurBinaire!,
      ['serve'],
      includeParentEnvironment: false,
      environment: {
        'SHH_DATA_DIR': donnees.path,
        'SHH_LISTEN': '127.0.0.1:$_port',
        'SHH_ORIGIN': origine,
        'SHH_COMPTES': '1',
        'SHH_COMPTES_CLE_FILE': '$s/cle',
        'SHH_TURN_URLS': 'turn:127.0.0.1:9?transport=udp',
        'SHH_TURN_SECRET_FILE': '$s/turn',
        'SHH_FICHIERS': '1',
        'SHH_CANAUX': '1',
        if (_moments) ...{'SHH_SIGNALEMENTS': '1', 'SHH_MOMENTS_PUBLICS': '1'},
        'SHH_STORAGE_MAX': '268435456',
      },
    );
    final pret = Completer<void>(), dit = StringBuffer();
    for (final f in [_proc.stdout, _proc.stderr]) {
      f.transform(utf8.decoder).listen((x) {
        dit.write(x);
        if (!pret.isCompleted && dit.toString().contains('SHH_LISTENING ')) pret.complete();
      });
    }
    await pret.future.timeout(const Duration(seconds: 30), onTimeout: () => throw StateError('serveur muet : $dit'));
  }

  /// Par la commande du fondateur ; rend le numéro « B-… ».
  Future<String> bannit(String compte) async {
    final p = await Process.start(
      serveurBinaire!,
      ['admin', 'bannir', '-', '--motif', '6'],
      includeParentEnvironment: false,
      environment: {
        'SHH_DATA_DIR': donnees.path,
        'SHH_ORIGIN': origine,
        'SHH_COMPTES': '1',
        'SHH_COMPTES_CLE_FILE': '${_dossier.path}/secrets/cle',
      },
    );
    p.stdin.write(compte);
    await p.stdin.close();
    final dit = await p.stdout.transform(utf8.decoder).join();
    return RegExp(r'B-[0-9A-Z-]{15}').firstMatch(dit)![0]!;
  }

  /// Toutes les sessions sont échues ; les comptes restent.
  Future<void> finisSessions() async {
    await tue();
    for (final f in donnees.listSync(recursive: true).whereType<File>().where((f) => f.path.endsWith('.db'))) {
      final r = await Process.run('sqlite3', [f.path, 'DELETE FROM sessions; SELECT changes();']);
      if (r.exitCode == 0) _finies += int.parse('${r.stdout}'.trim());
    }
    if (_finies == 0) throw StateError('aucune session trouvée');
    await relance();
  }

  var _finies = 0;

  /// Arrêt brutal.
  Future<void> tue() async {
    _proc.kill(ProcessSignal.sigkill);
    await _proc.exitCode;
  }

  /// Requêtes dont le serveur fait ce qu'elles demandent, mais dont la réponse se perd : un mot de leur chemin, et
  /// combien.
  (String, int)? avale;

  /// Le réseau tombe : toutes les connexions sont coupées.
  void coupe() {
    for (final s in _ouvertes.toList()) {
      s.destroy();
    }
  }

  Future<void> _relaie(Socket a) async {
    _ouvertes.add(a);
    final Socket b;
    try {
      b = await Socket.connect('127.0.0.1', _port);
    } on SocketException {
      a.destroy();
      return;
    }
    _ouvertes.add(b);
    var perdue = false;
    void lie(Socket de, Socket vers) {
      void fin() {
        vers.destroy();
        _ouvertes.remove(de);
      }

      de.listen(
        (o) {
          _sonde.add(o);
          if (de == a) (_dites[a] ??= BytesBuilder()).add(o);
          if (avale case (final mot, final n) when n > 0) {
            if (de == a && contient(o, mot.codeUnits)) perdue = true;
            if (de == b && perdue) {
              avale = (mot, n - 1);
              a.destroy();
              return b.destroy();
            }
          }
          vers.add(o);
        },
        onError: (_) => fin(),
        onDone: fin,
      );
      unawaited(de.done.then((_) {}, onError: (_) {}));
    }

    lie(a, b);
    lie(b, a);
  }

  Future<void> ferme() async {
    await tue();
    coupe();
    await _relais.close();
    _dossier.deleteSync(recursive: true);
  }
}

/// Un faux téléphone : trousseau en mémoire, puce et passkeys tenues par `engine/pont/examples/telephone.rs`.
class TelephoneEssai implements Plateforme {
  TelephoneEssai._(this._proc, this._reponses);

  static Future<TelephoneEssai> allume(Serveur s) async {
    final p = await Process.start(telephoneBinaire!, [s.origine]);
    final l = StreamIterator(p.stdout.transform(utf8.decoder).transform(const LineSplitter()));
    return TelephoneEssai._(p, l);
  }

  final Process _proc;
  final StreamIterator<String> _reponses;
  final dossier = Directory.systemTemp.createTempSync('shh-tel-');
  final trousseau = <String, Uint8List>{};

  /// Ce que le trousseau répond à la place des clés : pas encore déverrouillé, ou perdues.
  Exception? panne;
  var _file = Future<void>.value();

  /// La personne refuse la prochaine demande de passkey.
  var refuse = false;
  var gestes = 0;

  final _puces = <String?>{};

  /// Clés de puce qui vivent sur ce téléphone.
  int get puces => _puces.length;

  Future<Uint8List?> _demande(String q, [String? o, String? cle]) {
    if (q == 'puce' || q == 'signer') _puces.add(cle);
    if (q == 'oublier') _puces.remove(cle);
    final c = Completer<Uint8List?>();
    _file = _file.then((_) async {
      _proc.stdin.writeln(jsonEncode({'q': q, 'o': ?o, 'cle': ?cle}));
      await _proc.stdin.flush();
      await _reponses.moveNext();
      final r = base64Url.decode(base64Url.normalize(_reponses.current));
      c.complete(r.isEmpty ? null : r);
    });
    return c.future;
  }

  @override
  Future<Telephone> telephone() async => Telephone(
    dossier: dossier.path,
    demarrage: 'essai',
    marque: 'Essai',
    modele: 'Linux',
    systeme: 'Linux',
    app: '1.0.0',
  );
  @override
  Future<Uint8List?> lis(String nom) async => panne == null ? trousseau[nom] : throw panne!;
  @override
  Future<void> garde(String nom, Uint8List? cle) async {
    cle == null ? trousseau.remove(nom) : trousseau[nom] = cle;
  }

  @override
  Future<Uint8List> puce([String? cle]) async => (await _demande('puce', null, cle))!;
  @override
  Future<Uint8List?> signe(Uint8List enonce, [String? cle]) =>
      _demande('signer', base64Url.encode(enonce).replaceAll('=', ''), cle);
  @override
  Future<void> oubliePuce(String cle) => _demande('oublier', null, cle);
  @override
  Future<Uint8List?> creePasskey(String options) => _passkey('creer', options);
  @override
  Future<Uint8List?> utilisePasskey(String options) => _passkey('obtenir', options);

  Future<Uint8List?> _passkey(String q, String options) async {
    gestes++;
    return refuse ? null : _demande(q, options);
  }

  Future<void> eteins() async {
    _proc.kill();
    await _proc.exitCode;
    dossier.deleteSync(recursive: true);
  }
}

/// Vrai si [aiguille] est dans [foin].
bool contient(List<int> foin, List<int> aiguille) {
  for (var i = 0; i + aiguille.length <= foin.length; i++) {
    var j = 0;
    while (j < aiguille.length && foin[i + j] == aiguille[j]) {
      j++;
    }
    if (j == aiguille.length) return true;
  }
  return false;
}

/// Les mêmes mots, tels qu'on les lirait : en clair et en base64, aux trois décalages.
List<List<int>> aiguilles(String s) {
  final o = utf8.encode(s);
  return [
    o,
    for (var d = 0; d < 3; d++)
      for (final c in [base64, base64Url])
        ascii.encode(c.encode([...List.filled(d, 0), ...o, 0, 0]).substring(4, 4 + (o.length ~/ 3 - 1) * 4)),
  ];
}

/// Un film comme l'app les fait, de [n] octets au moins.
Uint8List filmEssai(int n) {
  Uint8List u(List<int> l) => Uint8List.fromList([0, 0, 0, 1, ...l]);
  return (Mp4()
        ..image(u([0x67, 0x42, 0xC0, 0x1E, 0, 0, 1, 0x68, 0xCE, 0x3C, 0x80]), largeur: 1280, hauteur: 720, droit: 90)
        ..son(Uint8List.fromList([0x12, 0x08]), 44100)
        ..ajoute(Uint8List(n + 6)..setAll(0, const [0, 0, 1, 0x65, 9]), 0, son: false, cle: true)
        ..ajoute(Uint8List.fromList(const [1, 2, 3]), 20000, son: true)
        ..ajoute(u([0x41, 9]), 40000, son: false))
      .finis();
}

/// Photos, micro et Téléchargements, sans le système.
class MediasEssai implements Medias {
  Uint8List? image;
  var permis = true, plein = false;
  Uint8List? joue_;
  var _tours = 0;

  /// Écriture tenue jusque-là.
  Completer<void>? attente;

  final ouverts = <String, (String, BytesBuilder)>{};

  /// Ce que Téléchargements contient.
  final dossier = <String, Uint8List>{};

  /// Pendant que la personne choisit.
  Future<void> Function()? pendant;

  @override
  Future<Uint8List?> photo() async {
    await pendant?.call();
    return image;
  }

  /// L'image rendue par le système ; rien : celle qu'on lui donne.
  Uint8List? redessinee;
  @override
  Future<Uint8List> redessine(Uint8List o, {int cote = 2048}) async => redessinee ?? o;

  /// Le fichier que la personne choisit, où un chemin ne mène pas : `choisi:` puis son chemin ; `perdu` : l'accès est retiré.
  File? choisi;
  var perdu = false, lectures = 0;
  @override
  Future<({String ref, String nom, int taille})?> document() async {
    await pendant?.call();
    final f = choisi;
    return f == null ? null : (ref: 'choisi:${f.path}', nom: f.uri.pathSegments.last, taille: f.lengthSync());
  }

  @override
  Future<({Uint8List octets, int taille, int date})> lis(String ref, int de, int n) async {
    lectures++;
    final l = perdu ? null : Pieces.original(ref.substring(7), de, de + n);
    return l ?? (throw PlatformException(code: 'refus'));
  }

  @override
  Future<void> oublie() async => perdu = true;

  var micro = false;
  @override
  Future<Accord> accorde(Acces a, {required bool demande}) async => permis ? Accord.oui : Accord.reglages;
  @override
  Future<bool> enregistre() async => micro = permis;
  @override
  Future<double?> niveau() async => micro ? .5 : null;
  @override
  Future<Uint8List> finis() async {
    micro = false;
    return Uint8List.fromList(List.filled(3000, ++_tours));
  }

  @override
  Future<void> joue(Uint8List son, Duration de, double vitesse) async => joue_ = son;
  @override
  Future<void> tais() async => joue_ = null;

  @override
  Future<String> ouvreFichier(String cle, String nom) async {
    ouverts[cle] = (nom, BytesBuilder());
    return 'Téléchargements';
  }

  @override
  Future<void> ajoute(String cle, Uint8List o) async {
    await attente?.future;
    if (plein || !ouverts.containsKey(cle)) throw PlatformException(code: 'refus');
    ouverts[cle]!.$2.add(o);
  }

  @override
  Future<void> fermeFichier(String cle, {required bool garde}) async {
    final x = ouverts.remove(cle);
    if (garde) dossier[x!.$1] = x.$2.takeBytes();
  }
}

Future<void> attend(bool Function() f, String quoi, [int secondes = 40]) async {
  final fin = DateTime.now().add(Duration(seconds: secondes));
  while (!f()) {
    if (DateTime.now().isAfter(fin)) fail('attente vaine : $quoi');
    await Future<void>.delayed(const Duration(milliseconds: 50));
  }
}

final _hotes = Expando<Hote>(), _vues = Expando<List<Action>>();

/// L'app sur ce moteur ; l'essai peut aussi lui parler sans elle.
Future<SourceMoteur> ouvreEssai({
  required Uri site,
  required Plateforme plateforme,
  String? bibliotheque,
  Medias medias = const MediasNatifs(),
  MediaAppel? appels,
  Uint8List? cleContestation,
  bool essais = false,
}) async {
  late final Hote h;
  final vues = <Action>[];
  final s = await SourceMoteur.ouvre(
    site: site,
    plateforme: plateforme,
    bibliotheque: bibliotheque,
    medias: medias,
    appels: appels,
    cleContestation: cleContestation,
    essais: essais,
    lance: ({required site, required plateforme, required vue, telecharge, lis, bibliotheque}) async =>
        h = await Hote.lance(
          site: site,
          plateforme: plateforme,
          vue: (a) {
            if (a['a'] == 'vue') {
              vues
                ..clear()
                ..add(a);
            }
            vue(a);
          },
          telecharge: telecharge,
          lis: lis,
          bibliotheque: bibliotheque,
        ),
  );
  _hotes[s] = h;
  _vues[s] = vues;
  return s;
}

extension SansEcran on SourceMoteur {
  /// Sans attendre le prochain passage.
  void releve() => auMoteur('relever').ignore();

  /// Un canal, que l'app ne montre pas encore.
  Action? canal(String ik) => [
    for (final c in (_vues[this]!.single['compte'] as Action?)?['canaux'] as List? ?? const [])
      if ((c as Action)['ik'] == ik) c,
  ].firstOrNull;
  void reseauRevenu() => _hotes[this]!.dis('reseau');
  void rouvre() => _hotes[this]!
    ..dis('arriere')
    ..dis('avant', const {'retour': 0});

  Future<Action> auMoteur(String quoi, [Action champs = const {}, Uint8List? o]) =>
      _hotes[this]!.demande(quoi, champs, o);
}

Matcher refus(String mot) => throwsA(isA<Refus>().having((r) => r.mot, 'mot', mot));

/// JPEG sans rien d'autre qu'une image, faite de [corps] (sans octet 255).
Uint8List jpeg(List<int> corps) =>
    (BytesBuilder(copy: false)
          ..add([0xff, 0xd8, 0xff, 0xda, 0, 2])
          ..add(corps)
          ..add([0xff, 0xd9]))
        .takeBytes();

/// Photo et vidéo qui disent un lieu et un appareil.
final photoSituee = File('outils/essai.jpg'), videoSituee = File('../engine/messagerie/tests/video-lieu.mp4');

/// Deux contacts.
Future<void> amis(SourceMoteur x, SourceMoteur y) async {
  // Un compte neuf entre dans l'annuaire un instant après sa création.
  while (await x.ajoute(y.moi.compte) == Ajout.absent) {
    await Future<void>.delayed(const Duration(milliseconds: 200));
  }
  y.releve();
  await attend(() => y.demandes.isNotEmpty, 'demande');
  y.repondsDemande(y.demandes.single, accepte: true);
  await attend(() => [x, y].every((s) => s.contacts.any((p) => p.id == (s == x ? y : x).moi.id)), 'contacts');
}

/// App fermée : copies du premier message de la discussion [ami] dans chacun des [fils], [deja] étant déjà semées.
Future<void> seme(TelephoneEssai t, String ami, Map<String, int> fils, int deja) async {
  final g = Gardes.ouvre(t.dossier);
  String b64(List<int> o) => base64Url.encode(o).replaceAll('=', '');
  final p = await Process.start('${File(telephoneBinaire!).parent.path}/semer', []);
  final q = {
    'cle': b64(t.trousseau['contenu']!),
    'ami': ami,
    'deja': deja,
    'fils': [
      for (final MapEntry(:key, :value) in fils.entries) [key, value],
    ],
  };
  p.stdin
    ..writeln(jsonEncode(q))
    ..writeAll([for (final MapEntry(:key, :value) in g.tout.entries) '$key ${b64(value)}'], '\n');
  p.stdin.close().ignore();
  p.stderr.transform(utf8.decoder).listen(stderr.write);
  final l = await p.stdout.transform(utf8.decoder).transform(const LineSplitter()).toList();
  if (await p.exitCode != 0) fail('semer');
  g.ecris([
    for (final x in l)
      if (x.split(' ') case [final nom, final o]) (nom, base64Url.decode(base64Url.normalize(o))),
  ]);
  if (!g.assure()) fail('disque');
  g.ferme();
}

/// Toutes les tranches du journal de ce téléphone, à la suite.
Uint8List surDisque(Directory dossier) => Uint8List.fromList([
  for (final f in dossier.listSync())
    if (f is File && f.uri.pathSegments.last.startsWith('gardes-')) ...f.readAsBytesSync(),
]);
