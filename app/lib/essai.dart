import 'package:flutter/widgets.dart';

import 'app.dart';
import 'essai/source_essai.dart';
import 'modele/modele.dart';

/// L'app avec des gens inventés, en mémoire : pour voir et essayer les écrans.
void main() {
  final s = SourceEssai()
    ..arriveProtege('max', const Texte('Le code du portail : 2207'))
    ..arriveProtege('noe', const Texte('Rendez-vous au café'), question: "Où s'est-on rencontrés\u202F?");
  runApp(App(source: s));
}
