import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/ecrans/film.dart';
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

  testWidgets('sans Moments branchés, la barre ne se tire pas', (t) async {
    await ouvre(t, branchees: {...Fonction.values}..removeAll(const [Fonction.moments, Fonction.momentsPublics]));
    await t.drag(find.text('Contacts'), const Offset(0, -130));
    await pose(t);
    expect(find.bySemanticsLabel('Prendre la photo'), findsNothing);
  });

  testWidgets('un accès refusé se redonne au moment du geste, qui continue seul', (t) async {
    final s = await ouvre(t);
    s.accords[Acces.camera] = Accord.encore;
    await ecrans['appareil']!(t);
    expect(find.text('Appareil photo non autorisé'), findsOne);
    // Refusé encore : il ne reste que les réglages du téléphone.
    s.accords[Acces.camera] = Accord.reglages;
    await touche(t, find.text('Autoriser'));
    expect(s.demandesAcces, [Acces.camera, Acces.camera]);
    final demandes = <String>[];
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('shhgone/systeme'), (a) async {
      demandes.add(a.method);
      return null;
    });
    await touche(t, find.text('Ouvrir les réglages'));
    expect(demandes, ['reglages']);
    Future<void> revient() async {
      for (final x in const [
        AppLifecycleState.inactive,
        AppLifecycleState.hidden,
        AppLifecycleState.inactive,
        AppLifecycleState.resumed,
      ]) {
        t.binding.handleAppLifecycleStateChanged(x);
      }
      await pose(t);
    }

    await revient();
    expect(find.text('Ouvrir les réglages'), findsOne);
    expect(s.demandesAcces.length, 2, reason: 'au retour, rien ne se redemande');
    s.accords.clear();
    await revient();
    expect(find.text('Ouvrir les réglages'), findsNothing);
    expect(find.bySemanticsLabel('Prendre la photo'), findsOne);
  });

  testWidgets('la caméra se coupe hors de l’app et derrière la porte, et se rallume une fois la porte ouverte', (
    t,
  ) async {
    final s = await ouvre(t);
    await ecrans['appareil']!(t);
    final c = s.appareil!;
    expect(c.enVeille, false);
    t.binding
      ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
      ..handleAppLifecycleStateChanged(AppLifecycleState.hidden)
      ..handleAppLifecycleStateChanged(AppLifecycleState.paused);
    expect(c.enVeille, true);
    s.voile(true);
    t.binding
      ..handleAppLifecycleStateChanged(AppLifecycleState.hidden)
      ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
      ..handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pump();
    expect(c.enVeille, true, reason: "l'app est encore voilée");
    s.voile(false);
    await t.pump();
    expect(c.enVeille, false);
  });

  testWidgets('aucune caméra : dit, sans écran noir', (t) async {
    final s = await ouvre(t);
    s.sansCamera = true;
    await ecrans['appareil']!(t);
    expect(find.text('Aucune caméra ne répond'), findsOne);
    expect(find.bySemanticsLabel('Prendre la photo'), findsNothing);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('une caméra sans lampe ne montre pas son bouton', (t) async {
    final s = await ouvre(t);
    await ecrans['appareil']!(t);
    expect(find.bySemanticsLabel('Lampe').hitTestable(), findsOne);
    s.appareil!.lampe.value = false;
    await t.pump();
    expect(find.bySemanticsLabel('Lampe').hitTestable(), findsNothing);
  });

  testWidgets('une vidéo part d’elle-même, se touche pour s’arrêter, et reprend au début une fois finie', (t) async {
    await ouvre(t);
    await ecrans['filmlu']!(t);
    double part() => t.widget<FractionallySizedBox>(find.byType(FractionallySizedBox).last).widthFactor!;
    final avant = part();
    expect(avant, closeTo(12 / 42, .05));
    await touche(t, find.byType(LitFilm));
    final arret = part();
    await t.pump(const Duration(seconds: 5));
    expect(part(), arret);
    await touche(t, find.byType(LitFilm));
    await t.pump(const Duration(seconds: 42));
    expect(part(), 1);
    await touche(t, find.byType(LitFilm));
    await t.pump(const Duration(seconds: 2));
    expect(part(), lessThan(.2));
    t.binding
      ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
      ..handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    final quitte = part();
    await t.pump(const Duration(seconds: 5));
    expect(part(), quitte, reason: "l'app quittée l'arrête");
    t.binding
      ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
      ..handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await touche(t, 'Fermer');
  });

  testWidgets('filmée sans micro, une vidéo le dit', (t) async {
    await ouvre(t);
    await ecrans['muet']!(t);
    expect(find.text('0:42, sans son'), findsOne);
  });

  testWidgets('une vidéo regardée dans un Moment dure son temps', (t) async {
    await ouvre(t);
    await ecrans['momvideo']!(t);
    expect(find.bySemanticsLabel('Moment 1 sur 1'), findsOne);
    await t.pump(const Duration(seconds: 15));
    await pose(t);
    expect(find.bySemanticsLabel('Moment 1 sur 1'), findsNothing);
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
