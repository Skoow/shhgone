import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:ui' show ImageByteFormat, PictureRecorder;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:shhgone/hote/camera.dart';
import 'package:shhgone/hote/lecteur.dart';
import 'package:shhgone/hote/medias.dart';
import 'package:shhgone/hote/plateforme.dart';
import 'package:shhgone/hote/traces.dart';
import 'package:shhgone/main.dart' as app;
import 'package:shhgone/modele/source.dart';

import 'film_essai.dart';

/// La vraie app sur un vrai système : le code natif répond, puis le premier écran se montre
/// (`outils/essai_android.sh`, `outils/essai_iphone.sh`).
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    await _premier(const PlateformeNative());
    await _natif(const PlateformeNative());
    await _photo(const MediasNatifs());
    await _vocal(const MediasNatifs());
    await _document(const MediasNatifs());
    await _lecteur(filmEssai, 1000);
    await _camera();
    if (Platform.isAndroid) await _passkey(const PlateformeNative());
    if (Platform.isAndroid) await _tuee(const MediasNatifs());
    await _disque(const PlateformeNative());
    await app.main();
    await _attend('Créer un compte');
    _dit('premier écran');
  } catch (e, pile) {
    _dit('raté, $e\n$pile');
  }
}

/// Lu aussi hors de l'app, sur le simulateur.
late final File _journal;
void _dit(String x) {
  // ignore: avoid_print
  print('ESSAI : $x');
  _journal.writeAsStringSync('ESSAI : $x\n', mode: FileMode.append);
}

/// L'app vient d'être installée, ou l'a déjà été : rien de la fois d'avant ne reste dans le trousseau.
Future<void> _premier(Plateforme p) async {
  var t = await p.telephone();
  _journal = File('${Directory(t.dossier).parent.path}/essai')..writeAsStringSync('');
  _verifie(await p.lis('contenu') == null, 'trousseau vide');
  _dit('puce ${base64Url.encode(await p.puce())}');
  if (!Platform.isIOS) return;
  await p.garde('contenu', Uint8List(32));
  final k = await p.puce();
  Directory(t.dossier).deleteSync(recursive: true);
  t = await p.telephone();
  _verifie(await p.lis('contenu') == null && !_memes(await p.puce(), k), 'trousseau vidé avec le dossier');
}

/// Ce qui ne doit se lire dans aucun fichier : un morceau de chaque clé, photo, vocal et film de l'essai.
final _secrets = <String, Uint8List>{};
void _secret(String nom, Uint8List o) =>
    _secrets[nom] = Uint8List.sublistView(o, o.length ~/ 2, min(o.length, o.length ~/ 2 + 24));

Future<void> _disque(Plateforme p) async {
  final support = Directory((await p.telephone()).dossier).parent,
      app = Platform.isIOS ? support.parent.parent : support.parent,
      l = app.listSync(recursive: true, followLinks: false).whereType<File>().toList();
  for (final f in l) {
    // Le code de l'app de mise au point porte lui-même le film d'essai.
    if (f.path.endsWith('kernel_blob.bin') || f.path.endsWith('.dill')) continue;
    final Uint8List o;
    try {
      o = f.readAsBytesSync();
    } on FileSystemException {
      _dit('illisible ${f.path.substring(app.path.length)}');
      continue;
    }
    _dit('fichier ${f.path.substring(app.path.length)}, ${o.length} octets');
    final texte = latin1.decode(o);
    for (final MapEntry(key: nom, :value) in _secrets.entries) {
      if (texte.contains(latin1.decode(value))) throw StateError('$nom lisible dans ${f.path}');
    }
  }
  _dit('disque : ${l.length} fichiers, rien de ${_secrets.keys.join(', ')}');
}

Future<void> _natif(Plateforme p) async {
  final t = await p.telephone();
  _dit('${t.marque} ${t.modele}, ${t.systeme}, app ${t.app}, démarrage ${t.demarrage == null ? 'inconnu' : 'connu'}');

  final cle = Uint8List.fromList(List.generate(32, (i) => i * 37 + 11));
  _secret('clé', cle);
  await p.garde('veille', cle);
  _verifie(_memes(await p.lis('veille'), cle), 'clé relue');
  await p.garde('veille', Uint8List(32));
  _verifie(_memes(await p.lis('veille'), Uint8List(32)), 'clé remplacée');
  await p.garde('veille', null);
  _verifie(await p.lis('veille') == null, 'clé effacée');
  // Sur Android, la clé chiffrée est un fichier : abîmé, elle est perdue, pas seulement indisponible.
  final fichier = File('${Directory(t.dossier).parent.path}/cle-contenu');
  if (Platform.isAndroid) {
    await p.garde('contenu', cle);
    fichier.writeAsBytesSync(fichier.readAsBytesSync()..last ^= 1);
    try {
      await p.lis('contenu');
      throw StateError('clé abîmée relue');
    } on Perdue {
      _dit('clé abîmée perdue');
    }
    await p.garde('contenu', null);
  }
  _verifie(await _refuse(() => p.garde('autre', cle)), 'nom inconnu refusé');

  final k = await p.puce();
  _verifie(k.length == 65 && k.first == 4 && _memes(await p.puce(), k), 'puce');
  _verifie((await p.signe(cle))!.first == 0x30, 'signature');
}

/// `outils/essai.jpg`, choisie dans le sélecteur du système : couchée, avec lieu et appareil.
Future<void> _photo(Medias m) async {
  final o = (await m.photo())!, texte = String.fromCharCodes(o);
  _secret('photo choisie', o);
  _verifie(o[0] == 0xff && o[1] == 0xd8, 'photo choisie, ${o.length} octets');
  _verifie(!texte.contains('ESSAI') && !texte.contains('2027'), 'ni appareil ni date');
  // Ce que le moteur juge avant l'envoi (`engine/messagerie/src/traces.rs`).
  final tables = texte.indexOf('\xff\xdb');
  _dit('en-tête ${[for (final x in o.take(tables)) x.toRadixString(16).padLeft(2, '0')].join()}');
  final image = await decodeImageFromList(o);
  _verifie(image.width == 1024 && image.height == 2048, 'redressée et réduite');
  final p = (await image.toByteData(format: ImageByteFormat.rawRgba))!;
  int rouge(int y) => p.getUint8((y * image.width + 500) * 4);
  _verifie(rouge(200) > 150 && rouge(1800) < 80, 'dans le bon sens');

  // Une image faite dans l'app.
  final f = PictureRecorder();
  Canvas(f).drawPaint(Paint()..color = const Color(0xFFCC2200));
  final png = (await (await f.endRecording().toImage(3000, 1500)).toByteData(format: ImageByteFormat.png))!;
  final r = await m.redessine(png.buffer.asUint8List()), faite = await decodeImageFromList(r);
  _verifie(r[0] == 0xff && r[1] == 0xd8 && faite.width == 2048 && faite.height == 1024, 'image de l’app, en JPEG');
}

Future<void> _vocal(Medias m) async {
  final l = <int>[];
  for (var i = 0; i < 2; i++) {
    _verifie(await m.enregistre(), 'micro ouvert');
    await Future<void>.delayed(const Duration(milliseconds: 1500));
    final x = await m.niveau();
    _verifie(x != null && x >= 0 && x <= 1, 'niveau $x');
    final o = await m.finis();
    // Un silence tient en peu : une trame toutes les 43 ms, d'une dizaine d'octets.
    _verifie(o.length > 200 && o[0] == 0xff && o[1] & 0xf6 == 0xf0, 'vocal, ${o.length} octets');
    _secret('vocal', o);
    l.addAll(o);
  }
  _verifie(await m.niveau() == null && (await m.finis()).isEmpty, 'micro fermé');
  await m.joue(Uint8List.fromList(l), const Duration(seconds: 1), 1.5);
  await Future<void>.delayed(const Duration(seconds: 1));
  await m.tais();
  _verifie(await _refuse(() => m.joue(Uint8List(2000), Duration.zero, 1)), 'écouté ; un faux son refusé');
}

Future<void> _document(Medias m) async {
  final o = Uint8List.fromList(List.generate(1 << 20, (i) => i * 7));
  for (final garde in [true, true, false]) {
    final ou = await m.ouvreFichier('a', 'Essai.pdf');
    await m.ajoute('a', o);
    // Un autre pendant ce temps, puis abandonné.
    await m.ouvreFichier('b', 'Autre.pdf');
    await m.ajoute('b', o);
    await m.ajoute('a', o);
    await m.fermeFichier('b', garde: false);
    await m.fermeFichier('a', garde: garde);
    _dit('document ${garde ? 'gardé' : 'jeté'}, $ou');
  }
}

/// [dure] : en millisecondes.
Future<void> _lecteur(Uint8List film, int dure) async {
  final a = await LecteurNatif.apercu(film), image = await decodeImageFromList(a);
  _verifie(a[0] == 0xff && a[1] == 0xd8, 'première image, ${image.width} x ${image.height}');
  _verifie(image.height > image.width, 'première image debout, comme le film');
  final l = (await LecteurNatif.ouvre(film))!;
  _verifie((l.duree.inMilliseconds - dure).abs() < 400, 'film ouvert, ${l.duree.inMilliseconds} ms');
  _secret('film', film);
  runApp(Directionality(textDirection: TextDirection.ltr, child: l.vue));
  l.joue(true);
  await _jusqua(() => l.part.value > 0, 'il avance');
  l.joue(false);
  await Future<void>.delayed(const Duration(milliseconds: 300));
  final arret = l.part.value;
  await Future<void>.delayed(const Duration(milliseconds: 500));
  _verifie(arret < 1 && l.part.value == arret, 'arrêté à $arret');
  l.joue(true);
  await _jusqua(() => l.part.value == 1, 'film fini');
  l.ferme();
  _verifie(await LecteurNatif.ouvre(Uint8List(5000)) == null, 'un faux film refusé');
}

Future<void> _camera() async {
  const m = MediasNatifs();
  _verifie(await m.accorde(Acces.camera, demande: false) == Accord.encore, 'caméra pas encore permise');
  _verifie(await m.accorde(Acces.camera, demande: true) == Accord.oui, 'caméra permise');
  _verifie(await m.accorde(Acces.camera, demande: false) == Accord.oui, 'elle le reste');
  final c = await CameraNative.ouvre(const Duration(minutes: 3));
  if (c == null) return _dit('aucune caméra');
  Widget vue() => Directionality(textDirection: TextDirection.ltr, child: c.vue);
  runApp(vue());
  Future<void> rallumee(String quoi) => _jusqua(() => _montre<Texture>(), quoi);
  await rallumee('visée');
  await Future<void>.delayed(const Duration(seconds: 1));
  for (final ou in ['dos', 'devant']) {
    final o = (await c.photo())!.image!, i = await decodeImageFromList(o);
    _verifie(
      _memes(photoSobre(o), o),
      'photo de $ou, ${i.width} x ${i.height} : ni lieu, ni appareil, ni date, ni réglages',
    );
    _secret('photo prise', o);
    final v = _taille();
    _verifie(i.height > i.width == v.height > v.width, 'photo tournée comme la visée, $v');
    c.retourne();
    await Future<void>.delayed(const Duration(seconds: 3));
  }
  _verifie(await c.filme(), 'ça tourne');
  await Future<void>.delayed(const Duration(seconds: 4));
  final f = (await c.arrete())!;
  _secret('film pris', f.video!);
  _dit('film de ${f.film!.inMilliseconds} ms, ${f.video!.length} octets, ${f.muet ? 'sans son' : 'avec son'}');
  _verifie((f.film!.inMilliseconds - 4000).abs() < 1500, 'durée du film');
  Future<Uint8List> lis(int de, int n) async => Uint8List.sublistView(f.video!, de, de + n);
  final sobre = await FilmSobre.de(lis, f.video!.length);
  _verifie(_memes(sobre.passe(0, f.video!), f.video!), 'film : ni lieu, ni appareil, ni date');
  // Éteinte pendant la veille, puis rallumée.
  c.veille(true);
  await Future<void>.delayed(const Duration(seconds: 1));
  _verifie(await c.photo() == null && !_montre<Texture>(), 'caméra coupée');
  c.veille(false);
  await rallumee('caméra rallumée');
  _verifie((await c.photo()) != null, 'photo après la veille');
  runApp(const SizedBox());
  await Future<void>.delayed(const Duration(milliseconds: 200));
  c.ferme();
  await _lecteur(f.video!, f.film!.inMilliseconds);
}

/// Aucune passkey ici : le gestionnaire répond, sans erreur, et la personne peut renoncer.
Future<void> _passkey(Plateforme p) async {
  const options =
      '{"challenge":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","rpId":"example.com","userVerification":"required"}';
  try {
    _verifie(await p.utilisePasskey(options).timeout(const Duration(seconds: 20)) == null, 'aucune passkey');
  } on TimeoutException {
    _dit('passkey : fenêtre du système ouverte');
  }
}

/// `essai_android.sh` tue l'app : ce document jamais fini doit partir au démarrage suivant.
Future<void> _tuee(Medias m) async {
  await m.ouvreFichier('a', 'Jamais.pdf');
  await m.ajoute('a', Uint8List(1000));
}

void _verifie(bool oui, String quoi) => oui ? _dit(quoi) : throw StateError(quoi);

bool _memes(Uint8List? a, Uint8List b) => a != null && a.length == b.length && a.indexed.every((x) => b[x.$1] == x.$2);

Future<bool> _refuse(Future<void> Function() f) async {
  try {
    await f();
    return false;
  } on PlatformException {
    return true;
  }
}

/// La scène visée, une fois remise droite.
Size _taille() {
  late Size s;
  _montre<RotatedBox>((r) {
    final b = r.child! as SizedBox;
    s = r.quarterTurns.isOdd ? Size(b.height!, b.width!) : Size(b.width!, b.height!);
    return true;
  });
  return s;
}

bool _montre<T extends Widget>([bool Function(T)? oui]) {
  var la = false;
  void visite(Element e) {
    final w = e.widget;
    la |= w is T && (oui == null || oui(w));
    e.visitChildren(visite);
  }

  WidgetsBinding.instance.rootElement!.visitChildren(visite);
  return la;
}

Future<void> _attend(String texte) =>
    _jusqua(() => _montre<RichText>((t) => t.text.toPlainText() == texte), '« $texte »');

Future<void> _jusqua(bool Function() oui, String quoi) async {
  for (var i = 0; i < 300; i++) {
    if (oui()) return _dit(quoi);
    await Future<void>.delayed(const Duration(milliseconds: 100));
  }
  throw StateError('$quoi : rien en 30 s');
}
