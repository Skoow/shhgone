import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/sursis.dart';

void main() {
  late List<String> partis;
  late bool reseau;
  late Sursis s;
  setUp(() {
    partis = [];
    reseau = true;
    s = Sursis((r) async {
      partis.add(r.quoi);
      return reseau;
    }, () {});
  });

  testWidgets('cinq secondes pour annuler, chacun pour soi', (t) async {
    s.pose('g', ['a', 'b']);
    expect((s.cache('g', 'a'), s.cache('h', 'a')), (true, false));
    await t.pump(const Duration(seconds: 4));
    s.annule('g', ['a']);
    await t.pump(const Duration(seconds: 2));
    expect(partis, ['b']);
    expect(s.enCours, isEmpty);
  });

  testWidgets('sans réseau : visible, puis refait jusqu’à ce que ça passe ; annuler ne la retire plus', (t) async {
    reseau = false;
    s.pose('g', ['a']);
    await t.pump(const Duration(seconds: 5));
    s.annule('g', ['a']);
    expect((s.tarde('g', 'a'), s.cache('g', 'a'), s.enCours.length), (true, false, 1));
    await t.pump(const Duration(seconds: 15));
    expect(partis, hasLength(2));
    reseau = true;
    await t.pump(const Duration(seconds: 15));
    expect((partis.length, s.enCours.length), (3, 0));
  });

  testWidgets('sans réponse : visible, jamais demandé deux fois, ôté à la réponse', (t) async {
    final reponse = Completer<bool>();
    var fois = 0;
    final s = Sursis((_) {
      fois++;
      return reponse.future;
    }, () {});
    s.pose('g', ['a']);
    await t.pump(const Duration(seconds: 6));
    expect(s.cache('g', 'a'), isTrue);
    await t.pump(const Duration(seconds: 5));
    expect(s.tarde('g', 'a'), isTrue);
    s.presse();
    await t.pump(const Duration(minutes: 1));
    reponse.complete(true);
    await t.pump();
    expect((fois, s.enCours.length), (1, 0));
  });

  testWidgets('ce qui restait part au retour, sans attendre', (t) async {
    s.reprends([(ou: 'g', quoi: 'a')]);
    await t.pump();
    expect(partis, ['a']);
    expect(s.enCours, isEmpty);
  });

  testWidgets("l'app passe derrière : parti aussitôt, une seule fois ; vidé, plus rien", (t) async {
    s
      ..pose('g', ['a'])
      ..presse()
      ..presse();
    await t.pump(const Duration(minutes: 1));
    expect(partis, ['a']);
    s
      ..pose('g', ['b'])
      ..vide();
    await t.pump(const Duration(minutes: 1));
    expect(partis, ['a']);
  });
}
