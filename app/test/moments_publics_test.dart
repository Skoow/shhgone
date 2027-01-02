import 'dart:math';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/ecrans/signalement.dart' show LigneMotif;
import 'package:shhgone/modele/modele.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets('publics seulement : ni légende, ni vues, ni public à changer', (t) async {
    final s = await ouvre(t);
    await ecrans['mompublie']!(t);
    expect(s.mesMoments.single.public, isTrue);
    expect(find.text('Public'), findsOne);
    for (final x in ['Aucune vue', 'Privé', 'Contester']) {
      expect(find.text(x), findsNothing);
    }
    expect(find.bySemanticsLabel(RegExp('Changer')), findsNothing);
    await touche(t, find.text('Supprimer'));
    expect(s.mesMoments, isEmpty);
    expect(find.text('Moment supprimé partout'), findsOne);
  });

  testWidgets('refusé, un Moment reste là et se dit ; coupé, il se reprend', (t) async {
    final s = await ouvre(t);
    await ecrans['mompartage']!(t);
    s.refuse = true;
    await touche(t, 'Publier pour tout le monde');
    expect(find.text('Moment non publié, à refaire'), findsOne);
    expect(s.mesMoments, isEmpty);
    s
      ..refuse = false
      ..coupeReseau(true);
    await touche(t, 'Publier pour tout le monde');
    expect(find.text('Réseau coupé, Moment à reprendre'), findsOne);
    await touche(t, 'Reprendre');
    expect(s.mesMoments, isEmpty);
    s.coupeReseau(false);
    await touche(t, 'Reprendre');
    expect(s.mesMoments, hasLength(1));
    expect(find.text('Reprendre'), findsNothing);
  });

  testWidgets('signalé, le Moment d’un autre ne se montre plus ; trois par jour', (t) async {
    final s = await ouvre(t);
    await ecrans['momsignale']!(t);
    expect(t.widgetList<LigneMotif>(find.byType(LigneMotif)).map((l) => l.motif), const [
      'Contenu sexuel',
      'Violence ou menaces',
      'Haine ou harcèlement',
      'Danger pour un enfant',
      'Photo de moi sans mon accord',
      'Autre',
    ]);
    await touche(t, 'Autre');
    s.refuse = true;
    await touche(t, 'Signaler');
    expect(find.text('Moment non signalé, à refaire'), findsOne);
    s.refuse = false;
    await touche(t, 'Signaler');
    expect(s.momentsPublics('zoe_m'), hasLength(1));
    expect(find.text('Signalé, ce Moment ne vous sera plus montré'), findsOne);
    expect(find.text('Moments publics'), findsOne);
    s.signaleAvec('max', 'Arnaque', '', const []);
    s.signaleAvec('max', 'Arnaque', '', const []);
    await t.pump(const Duration(seconds: 4));
    await touche(t, 'Moment 1');
    await touche(t, 'Signaler ce Moment');
    expect(find.text('Limite de 3 signalements par jour atteinte.'), findsOne);
  });

  testWidgets('un danger pour un enfant rappelle qui appeler, puis la fiche n’a plus ce Moment', (t) async {
    final s = await ouvre(t);
    await ecrans['momenfant']!(t);
    expect(find.text('Police\u202F: 17'), findsOne);
    await touche(t, 'Terminé');
    expect(s.momentsPublics('zoe_m'), hasLength(1));
  });

  testWidgets('masqué, un Moment dit pourquoi et se conteste une fois', (t) async {
    final s = await ouvre(t);
    await ecrans['mommasque']!(t);
    expect(find.text('Masqué, encore 3 jours'), findsOne);
    expect(find.text('Danger pour un enfant'), findsOne);
    await touche(t, 'Contester');
    await t.enterText(find.byType(EditableText).last, 'Cette photo ne montre que mon chat.');
    await pose(t);
    s.refuse = true;
    await touche(t, 'Envoyer');
    expect(find.text('Contestation non envoyée, à refaire'), findsOne);
    s.refuse = false;
    await touche(t, 'Envoyer');
    expect(s.mesMoments.single.contestation, Contestation.attend);
    expect(find.text('Contestation envoyée'), findsWidgets);
    expect(find.text('Contester'), findsNothing);
  });

  for (final (texte, glisse) in [
    ('On se retrouve dimanche au lac', Offset.zero),
    ('Anticonstitutionnellement', const Offset(-300, 0)),
    (
      'Un texte aussi long que le permet un Moment écrit, qui revient souvent à la ligne, bord à.',
      const Offset(300, 0),
    ),
  ]) {
    testWidgets('« $texte » garde 20 points de marge, du plus large au plus étroit', (t) async {
      final s = await ouvre(t);
      await ecrans['momtexte']!(t);
      await touche(t, 'Sans bande');
      await t.enterText(find.byType(EditableText), texte);
      await pose(t);
      if (glisse != Offset.zero) await t.dragFrom(t.getCenter(find.bySemanticsLabel('Image')), glisse);
      await touche(t, 'OK');
      await calcule(t);
      await touche(t, find.text('Partager').last);
      await pose(t);
      final image = s.mesMoments.first.image!;
      final r = await t.runAsync(() async {
        final i = await decodeImageFromList(image), o = (await i.toByteData())!;
        var r = Rect.fromLTRB(i.width.toDouble(), i.height.toDouble(), 0, 0);
        for (var y = 0; y < i.height; y += 3) {
          for (var x = 0; x < i.width; x++) {
            if (o.getUint32(4 * (y * i.width + x)) == 0xffffffff) {
              r = Rect.fromLTRB(min(r.left, x + .0), min(r.top, y + .0), max(r.right, x + 1), max(r.bottom, y + .0));
            }
          }
        }
        return r;
      });
      for (final e in const [Size(320, 640), Size(360, 840), Size(390, 844), Size(430, 932)]) {
        // L'image, de 1 080 sur 1 920, remplit l'écran : ses bords sont rognés.
        final k = max(e.width / 1080, e.height / 1920), bord = (1080 * k - e.width) / 2;
        expect(r!.left * k - bord, greaterThanOrEqualTo(20), reason: '$texte $e');
        expect((1080 - r.right) * k - bord, greaterThanOrEqualTo(20), reason: '$texte $e');
      }
      // Une vignette carrée le montre entier.
      expect(r!.height, lessThan(1080));
    });
  }
}
