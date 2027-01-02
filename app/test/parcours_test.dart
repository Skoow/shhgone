import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/composants.dart';
import 'package:shhgone/essai/source_essai.dart';

import 'ecrans.dart';
import 'outils.dart';

/// Chaque bouton des écrans principaux, appuyé deux fois de suite, puis retour : rien ne casse.
/// Une fois quand tout marche, une fois quand la source refuse.
const _principaux = [
  'discussions',
  'conversation',
  'menu',
  'suppr',
  'choisir',
  'gros',
  'notes',
  'listenote',
  'horscontacts',
  'fiche',
  'fichegroupe',
  'liengroupe',
  'lienplusieurs',
  'entrees',
  'moments',
  'moncompte',
  'nouveau',
  'ajouter',
  'demandes',
  'appels',
  'enregistres',
  'appel',
  'enregistredemande',
  'identites',
  'reglages',
  'bloques',
  'cachees',
];

String _nom(Element e) {
  final t = e.widget as Touche, l = <String>[?t.nom];
  void lis(Element x) {
    if (x.widget case RichText(:final text)) l.add(text.toPlainText());
    x.visitChildren(lis);
  }

  if (t.nom == null) lis(e);
  return l.join(' ');
}

void main() {
  setUpAll(polices);
  final boutons = find.byWidgetPredicate((w) => w is Touche && w.onTap != null).hitTestable();

  for (final refuse in [false, true]) {
    final vus = <String>{};
    for (final nom in _principaux) {
      testWidgets('$nom${refuse ? ', refusé' : ''}', (t) async {
        t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (_) async => null);
        final sources = <SourceEssai>[];
        Future<void> ici() async {
          final s = await ouvre(t);
          await ecrans[nom]!(t);
          s.refuse = refuse;
          sources.add(s);
        }

        await ici();
        for (var i = 0, n = boutons.evaluate().length; i < n; i++) {
          final l = boutons.evaluate().toList();
          if (i >= l.length) break;
          final qui = _nom(l[i]), ou = t.getCenter(find.byElementPredicate((e) => e == l[i]));
          if (!vus.add(qui)) continue;
          await t.tapAt(ou);
          await t.pump(const Duration(milliseconds: 40));
          await t.tapAt(ou);
          await pose(t);
          await t.binding.handlePopRoute();
          await pose(t);
          expect(t.takeException(), isNull, reason: '« $qui »');
          await ici();
        }
        // Une suppression refusée se retente : elle finit avec le réseau.
        for (final s in sources) {
          s.refuse = false;
        }
        await t.pumpWidget(const SizedBox());
        await t.pump(const Duration(minutes: 1));
      });
    }
  }
}
