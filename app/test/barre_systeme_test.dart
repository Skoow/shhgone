import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/barre_systeme.dart';
import 'package:shhgone/ecrans/moments.dart';

import 'outils.dart';

typedef _Dit = Map<Object?, Object?>;

void main() {
  setUpAll(polices);

  testWidgets('sur iOS 26, les onglets sont dans la barre du système, avec leurs nombres et leurs gestes', (t) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    final m = t.binding.defaultBinaryMessenger, dits = <_Dit>[];
    var vue = 0;
    m
      ..setMockMethodCallHandler(const MethodChannel('shhgone/systeme'), (a) async => a.method == 'verre')
      ..setMockMethodCallHandler(SystemChannels.platform_views, (a) async {
        if (a.method == 'create') {
          vue = (a.arguments as _Dit)['id']! as int;
          m.setMockMethodCallHandler(MethodChannel('shhgone/barre/$vue'), (b) async {
            dits.add(b.arguments as _Dit);
            return null;
          });
        }
        return null;
      });
    addTearDown(() => BarreSysteme.la.value = false);
    final s = await ouvre(t);
    // Chaque icône se dessine hors du temps des essais.
    for (var i = 0; i < 40 && dits.isEmpty; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await t.pump();
    }
    expect(find.byType(UiKitView), findsOne);
    expect(find.bySemanticsLabel('Discussions').hitTestable(), findsNothing, reason: 'la nôtre n’est plus là');
    List<Object?> onglets(String k) => [for (final o in dits.last['onglets']! as List) (o as _Dit)[k]];
    expect(onglets('nom'), ['Appels', 'Carte', 'Contacts', 'Discussions', 'Réglages']);
    expect(onglets('dit').first, 'Appels, 1 manqué');
    expect(onglets('nombre').first, '1');
    expect(dits.last['ici'], 3);

    Future<void> geste(String quoi, [int? n]) async {
      final c = MethodChannel('shhgone/barre/$vue');
      await m.handlePlatformMessage(c.name, c.codec.encodeMethodCall(MethodCall(quoi, n)), (_) {});
      await pose(t);
    }

    await geste('va', 0);
    expect(find.text('Enregistrés').hitTestable(), findsOne);
    expect(dits.last['ici'], 0);
    await geste('tient', 3);
    expect(find.byType(UiKitView), findsNothing, reason: 'le choix multiple prend la place');
    await touche(t, 'Terminer');
    await geste('hisse');
    expect(momentsOuverts(s), true);
    expect(find.bySemanticsLabel('Prendre la photo'), findsOne);
    debugDefaultTargetPlatformOverride = null;
  });
}
