import 'package:flutter/widgets.dart';

import 'app.dart';
import 'hote/journal.dart';
import 'hote/plateforme.dart';
import 'hote/source_moteur.dart';

/// La vraie app : l'écran d'ouverture, le temps que le moteur dise quelle porte montrer.
Future<void> main() async {
  taisErreurs();
  runApp(const App());
  final site = Uri.parse('https://shhgone.com');
  runApp(
    App(
      source: await SourceMoteur.ouvre(site: site, plateforme: const PlateformeNative()),
    ),
  );
}
