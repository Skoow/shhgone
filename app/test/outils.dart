import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/app.dart';
import 'package:shhgone/essai/source_essai.dart';
import 'package:shhgone/modele/source.dart';

/// L'heure des essais : un jeudi soir, pour des captures toujours pareilles.
final heure = DateTime(2026, 12, 24, 18, 6);

const etroit = Size(320, 640), petit = Size(360, 640), moyen = Size(390, 844), maquette = Size(393, 852);

/// Les vraies polices : sans elles, un essai mesure des carrés.
Future<void> polices() async {
  for (final n in ['onest', 'nunito', 'figtree', 'outfit', 'atkinson']) {
    final f = File('polices/$n.ttf').readAsBytesSync();
    await (FontLoader(n[0].toUpperCase() + n.substring(1))..addFont(Future.value(ByteData.sublistView(f)))).load();
  }
}

final _cadre = GlobalKey();

Future<SourceEssai> ouvre(
  WidgetTester t, {
  Size taille = moyen,
  bool nuit = false,
  double texte = 1,
  double densite = 1,
  Set<Fonction>? branchees,
  SourceEssai? source,
}) async {
  final v = t.view, p = t.platformDispatcher;
  v
    ..physicalSize = taille * densite
    ..devicePixelRatio = densite;
  p
    ..platformBrightnessTestValue = nuit ? Brightness.dark : Brightness.light
    ..textScaleFactorTestValue = texte;
  addTearDown(() {
    v.reset();
    p.clearAllTestValues();
  });
  final s = source ?? SourceEssai(heure: heure, branchees: branchees);
  await t.pumpWidget(
    RepaintBoundary(
      key: _cadre,
      child: App(key: UniqueKey(), source: s),
    ),
  );
  await pose(t);
  return s;
}

/// Laisse finir les mouvements, sans attendre ceux qui ne finissent jamais (curseur, appel).
Future<void> pose(WidgetTester t) async {
  for (var i = 0; i < 12; i++) {
    await t.pump(const Duration(milliseconds: 60));
  }
}

Future<void> touche(WidgetTester t, Object quoi) async {
  final f = quoi is Finder ? quoi : (find.bySemanticsLabel(quoi as String).hitTestable());
  await t.tap(f.first);
  await pose(t);
}

/// Garde la clé montrée : retape le groupe demandé.
Future<void> gardeClef(WidgetTester t) async {
  final clef = t.widgetList<Text>(find.textContaining(RegExp(r'^[0-9A-Z]{4}$'))).map((x) => x.data!).toList();
  expect(clef, hasLength(8));
  await touche(t, find.text('Copier'));
  await touche(t, find.text('Suivant'));
  final n = int.parse(t.widget<Text>(find.textContaining(RegExp(r'^Saisir le groupe \d'))).data![17]);
  await t.enterText(find.byType(EditableText).last, clef[n - 1].toLowerCase());
  await pose(t);
  await touche(t, find.text('Suivant'));
}

Future<void> onglet(WidgetTester t, String nom) => touche(t, find.bySemanticsLabel(RegExp('^$nom')).hitTestable().last);

/// La loupe d'un onglet, puis un mot.
Future<void> cherche(WidgetTester t, String mot) async {
  if (find.byType(EditableText).evaluate().isEmpty) await touche(t, 'Rechercher');
  await t.enterText(find.byType(EditableText), mot);
  await t.testTextInput.receiveAction(TextInputAction.search);
  await pose(t);
}

/// Retour aux onglets, pages et feuilles fermées.
Future<void> accueil(WidgetTester t) async {
  t.state<NavigatorState>(find.byType(Navigator).first).popUntil((r) => r.isFirst);
  await pose(t);
}

Future<void> parametres(WidgetTester t) async {
  await touche(t, find.bySemanticsLabel(RegExp('^Mon compte')));
  await touche(t, find.text('Paramètres'));
}

/// Plusieurs lignes de la page, par le menu du compte.
Future<void> choisis(WidgetTester t) async {
  await touche(t, find.bySemanticsLabel(RegExp('^Mon compte')));
  await touche(t, find.textContaining('Sélectionner des'));
}

/// La feuille d'ajout, et ce qu'on y tape.
Future<void> ajouter(WidgetTester t, [String? texte]) async {
  await touche(t, 'Ajouter un contact');
  if (texte == null) return;
  await t.enterText(find.byType(EditableText).last, texte);
  await pose(t);
}

/// Le milieu d'un mot à l'écran.
Offset mot(WidgetTester t, String texte, String quoi) {
  final p = t.renderObject<RenderParagraph>(
    find.descendant(of: find.text(texte, findRichText: true).first, matching: find.byType(RichText), matchRoot: true),
  );
  final i = texte.indexOf(quoi);
  final b = p.getBoxesForSelection(TextSelection(baseOffset: i, extentOffset: i + quoi.length)).first.toRect();
  return p.localToGlobal(b.center);
}

Future<void> tape(WidgetTester t, Offset ou, int fois) async {
  for (var i = 0; i < fois; i++) {
    await t.tapAt(ou);
    await t.pump(const Duration(milliseconds: 80));
  }
  await pose(t);
}

Future<void> capture(WidgetTester t, String chemin) async {
  // Les photos se lisent hors du temps des essais.
  for (final e in find.byType(Image).evaluate()) {
    await t.runAsync(() => precacheImage((e.widget as Image).image, e));
  }
  await t.pump();
  await t.runAsync(() async {
    final b = _cadre.currentContext!.findRenderObject()! as RenderRepaintBoundary;
    final i = await b.toImage(pixelRatio: t.view.devicePixelRatio);
    final o = await i.toByteData(format: ui.ImageByteFormat.png);
    File(chemin)
      ..createSync(recursive: true)
      ..writeAsBytesSync(o!.buffer.asUint8List());
  });
}
