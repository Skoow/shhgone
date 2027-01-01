import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/ecrans/document.dart';
import 'package:shhgone/hote/journal.dart';
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('abri : fermé aux captures et aux claviers tiers le temps de la clé ou du code, pas au-delà', (t) async {
    final l = <bool>[];
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('shhgone/abri'), (a) async {
      l.add(a.arguments as bool);
      return null;
    });
    await ouvre(t);
    await ecrans['clemontree']!(t);
    await pose(t);
    expect(l, [true]);
    await t.pumpWidget(const SizedBox());
    await pose(t);
    expect(l, [true, false]);
  });

  test('une erreur de la version publiée ne laisse rien au journal', () {
    final avant = FlutterError.onError, avant2 = PlatformDispatcher.instance.onError, dit = <String?>[];
    final imprime = debugPrint;
    debugPrint = (x, {wrapWidth}) => dit.add(x);
    addTearDown(() {
      FlutterError.onError = avant;
      PlatformDispatcher.instance.onError = avant2;
      debugPrint = imprime;
    });
    taisErreurs(publiee: true);
    FlutterError.reportError(const FlutterErrorDetails(exception: 'message secret'));
    expect(dit, isEmpty);
    expect(PlatformDispatcher.instance.onError!('secret', StackTrace.empty), isTrue);
    expect(() => sansJournal(() => throw StateError('secret'), publiee: true), returnsNormally);
  });

  testWidgets('un fichier qui peut lancer un programme ne se télécharge pas sans un avertissement', (t) async {
    final s = await ouvre(t);
    for (final nom in ['Jeu.APK', 'page.html']) {
      telecharge(contexte(t), 'max', nom, nom);
      await pose(t);
      expect(find.textContaining('peut lancer un programme'), findsOne);
      await touche(t, 'Annuler');
    }
    final devis = s.messages('max').firstWhere((m) => m.contenu is Document);
    telecharge(contexte(t), 'max', devis.id, 'Devis.pdf');
    await pose(t);
    expect(find.textContaining('peut lancer un programme'), findsNothing);
    expect((s.messages('max').firstWhere((m) => m.id == devis.id).contenu as Document).etat, EtatFichier.arrive);
  });

  testWidgets("l'app quittée, un vocal se tait", (t) async {
    await ouvre(t);
    await discussion(t, 'Lina');
    await touche(t, 'Écouter');
    await t.pump(const Duration(milliseconds: 200));
    expect(find.bySemanticsLabel('Pause'), findsOne);
    for (final e in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]) {
      t.binding.handleAppLifecycleStateChanged(e);
    }
    for (final e in [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
      t.binding.handleAppLifecycleStateChanged(e);
    }
    await pose(t);
    expect(find.bySemanticsLabel('Pause'), findsNothing);
  });
}
