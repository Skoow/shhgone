import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:shhgone/hote/plateforme.dart';
import 'package:shhgone/main.dart' as app;

/// La vraie app sur un vrai système : le code natif répond, puis le premier écran se montre
/// (`outils/essai_telephone.sh`).
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    await _natif(const PlateformeNative());
    await app.main();
    await _attend('Créer un compte');
    _dit('premier écran');
  } catch (e, pile) {
    _dit('raté, $e\n$pile');
  }
}

// ignore: avoid_print
void _dit(String x) => print('ESSAI : $x');

Future<void> _natif(Plateforme p) async {
  final t = await p.telephone();
  _dit('${t.marque} ${t.modele}, ${t.systeme}, app ${t.app}, démarrage ${t.demarrage == null ? 'inconnu' : 'connu'}');

  final cle = Uint8List.fromList(List.generate(32, (i) => i));
  await p.garde('veille', cle);
  _verifie(_memes(await p.lis('veille'), cle), 'clé relue');
  await p.garde('veille', Uint8List(32));
  _verifie(_memes(await p.lis('veille'), Uint8List(32)), 'clé remplacée');
  await p.garde('veille', null);
  _verifie(await p.lis('veille') == null, 'clé effacée');
  _verifie(await _refuse(() => p.garde('autre', cle)), 'nom inconnu refusé');

  final k = await p.puce();
  _verifie(k.length == 65 && k.first == 4 && _memes(await p.puce(), k), 'puce');
  _verifie((await p.signe(cle))!.first == 0x30, 'signature');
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

Future<void> _attend(String texte) async {
  for (var i = 0; i < 300; i++) {
    var la = false;
    void visite(Element e) {
      la |= switch (e.widget) {
        RichText(:final text) => text.toPlainText() == texte,
        _ => false,
      };
      e.visitChildren(visite);
    }

    WidgetsBinding.instance.rootElement!.visitChildren(visite);
    if (la) return;
    await Future<void>.delayed(const Duration(milliseconds: 100));
  }
  throw StateError('« $texte » absent');
}
