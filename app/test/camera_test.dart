import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/source.dart';

import 'ecrans.dart';
import 'outils.dart';

void main() {
  setUpAll(polices);

  testWidgets("une vidéo s'arrête seule à sa limite, et Fermer reste là en filmant", (t) async {
    await ouvre(t);
    await ecrans['filme']!(t);
    expect(find.text('/ 5:00'), findsOne);
    expect(find.bySemanticsLabel('Fermer').hitTestable(), findsOne);
    expect(find.bySemanticsLabel('Arrêter'), findsOne);
    await t.pump(const Duration(minutes: 5));
    await pose(t);
    expect(find.bySemanticsLabel('Ouvrir la vidéo'), findsOne);
  });

  testWidgets('un second toucher arrête, et la vidéo part après relecture', (t) async {
    final s = await ouvre(t);
    await ecrans['filme']!(t);
    final n = s.messages('lina').length;
    await touche(t, 'Arrêter');
    expect(s.messages('lina'), hasLength(n), reason: 'rien ne part sans Envoyer');
    await touche(t, 'Envoyer');
    expect((s.messages('lina').last.contenu as Photo).film, isNotNull);
  });

  testWidgets("l'app quittée pendant que la caméra commence : rien ne se filme derrière un autre écran", (t) async {
    final s = await ouvre(t), prete = Completer<void>();
    s.cameraPrete = prete.future;
    await ecrans['filme']!(t);
    t.binding
      ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
      ..handleAppLifecycleStateChanged(AppLifecycleState.hidden)
      ..handleAppLifecycleStateChanged(AppLifecycleState.paused);
    prete.complete();
    await t.pump();
    await t.pump();
    t.binding
      ..handleAppLifecycleStateChanged(AppLifecycleState.hidden)
      ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
      ..handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await pose(t);
    expect(find.bySemanticsLabel('Arrêter'), findsNothing);
    expect(find.bySemanticsLabel('Ouvrir la vidéo'), findsOne);
  });

  testWidgets('le retardateur compte, puis prend ; un toucher pendant le compte annule', (t) async {
    await ouvre(t);
    await ecrans['momneuf']!(t);
    expect(find.text('Texte'), findsOne);
    expect(find.bySemanticsLabel(RegExp('photos du téléphone')), findsNothing);
    await touche(t, 'Retardateur : non');
    await touche(t, 'Prendre la photo');
    await touche(t, 'Arrêter');
    await t.pump(const Duration(seconds: 4));
    expect(find.text('Choisir qui le voit'), findsNothing);
    await touche(t, 'Prendre la photo');
    await t.pump(const Duration(seconds: 3));
    await pose(t);
    expect(find.text('Choisir qui le voit'), findsOne);
  });

  testWidgets('la barre tirée assez haut ouvre la caméra, pas avant', (t) async {
    await ouvre(t);
    final barre = find.text('Contacts');
    await t.drag(barre, const Offset(0, -50));
    await pose(t);
    expect(find.bySemanticsLabel('Prendre la photo'), findsNothing);
    await t.drag(barre, const Offset(0, -130));
    await pose(t);
    expect(find.bySemanticsLabel('Prendre la photo'), findsOne);
  });

  testWidgets('sans Moments branchés, la barre ne se tire pas ; sans permission, rien ne s’ouvre', (t) async {
    await ouvre(t, branchees: {...Fonction.values}..removeAll(const [Fonction.moments, Fonction.momentsPublics]));
    await t.drag(find.text('Contacts'), const Offset(0, -130));
    await pose(t);
    expect(find.bySemanticsLabel('Prendre la photo'), findsNothing);
    await t.pumpWidget(const SizedBox());

    final s = await ouvre(t);
    s.refuse = true;
    await ecrans['appareil']!(t);
    expect(find.text('Caméra non permise : réglages du téléphone'), findsOne);
    expect(find.bySemanticsLabel('Prendre la photo'), findsNothing);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('un Moment est privé au départ, et prend plusieurs catégories', (t) async {
    final s = await ouvre(t);
    await ecrans['momqui']!(t);
    await touche(t, 'Amis, 2');
    await touche(t, find.bySemanticsLabel(RegExp('^Travail, ')).last);
    await touche(t, find.text('Partager').last);
    final m = s.mesMoments.single;
    expect((m.public, m.instant), (false, true));
    expect(m.pour, ['Amis', 'Travail']);
  });
}
