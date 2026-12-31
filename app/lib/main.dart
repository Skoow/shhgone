import 'package:flutter/widgets.dart';

import 'app.dart';

/// La vraie app. Le pont vers le moteur donnera sa source ; sans elle, seul l'écran d'ouverture s'affiche.
void main() => runApp(const App());
