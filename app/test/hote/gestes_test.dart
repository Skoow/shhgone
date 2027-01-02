import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/widgets.dart' show EditableText, Navigator, NavigatorState, Offset;
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/app.dart';
import 'package:shhgone/hote/hote.dart';
import 'package:shhgone/hote/moteur.dart' show Action;
import 'package:shhgone/hote/plateforme.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart' show Connexion, Texte;
import 'package:shhgone/modele/source.dart';

import '../ecrans.dart';
import '../outils.dart';

/// Un moteur qui répond quand l'essai le veut.
class _Faux implements Hote {
  _Faux(this.vue);
  final void Function(Action) vue;
  final demandes = <(String, Action)>[], attendues = <String, Completer<Action>>{};

  /// Les demandes laissées sans réponse.
  final muettes = <String>{};
  var toutRefuse = false;

  @override
  Future<Action> demande(String quoi, [Action champs = const {}, Uint8List? octets]) {
    demandes.add((quoi, champs));
    if (muettes.contains(quoi)) return (attendues[quoi] = Completer()).future;
    if (toutRefuse) return Future.error(const Refus('reseau'));
    return Future.value({if (quoi.endsWith('moments')) 'l': const <Action>[]});
  }

  @override
  void dis(String quoi, [Action champs = const {}, Uint8List? octets]) {}
  @override
  Future<void> ferme() async {}
}

Action _vue({
  bool seul = false,
  String porte = 'ouverte',
  String paul = 'paul',
  String groupe = 'Voisins',
  String? ici,
}) {
  final gens = {'ik': 'p', 'pseudo': paul};
  return {
    'a': 'vue',
    'porte': porte,
    'connu': 'hugo',
    if (porte == 'ouverte') ...{
      'identites': {
        'ici': ici,
        'pseudo': 'hugo',
        'non_lus': 0,
        'ajoutees': [
          if (ici != null)
            {'id': ici, 'pseudo': 'k7x', 'nom': 'Vélo', 'fin': null, 'prolongee': 0, 'hors_ligne': false, 'non_lus': 0},
        ],
      },
      'compte': {
        'ik': 'moi',
        'pseudo': 'hugo',
        'seul': seul,
        'discussions': [gens],
        'contacts': [gens],
        'bloques': const <Action>[],
        'invitations': const <Action>[],
        'groupes': [
          {
            'ik': 'g',
            'nom': groupe,
            'membres': [
              {...gens, 'admin': true},
            ],
            'candidats': const <Action>[],
            'demandes': const <Action>[],
            'proposes': const <String>[],
            'liens': [
              {'lien': 'abc', 'fin': 24 * 365 * 400},
            ],
          },
        ],
      },
      'cachees': const <String, Object?>{},
      'demandes': [
        for (final (n, mot) in const [(1, 'Bonjour')])
          {'n': n, 'ik': 'q', 'pseudo': paul, 'message': mot, 'groupes': const <String>[]},
      ],
    },
  };
}

Future<(SourceMoteur, _Faux)> _ouvre(WidgetTester t, {bool seul = false}) async {
  late _Faux h;
  final ouverte = SourceMoteur.ouvre(
    site: Uri.parse('https://exemple.test'),
    plateforme: const PlateformeNative(),
    essais: true,
    lance: ({required site, required plateforme, required vue, telecharge, lis, bibliotheque}) async {
      h = _Faux(vue);
      // Une fois l'hôte rendu, comme le vrai.
      Timer.run(() => vue(_vue(seul: seul)));
      return h;
    },
  );
  await t.pump(const Duration(milliseconds: 1));
  final s = await ouverte;
  t.view
    ..physicalSize = moyen
    ..devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(App(source: s));
  await pose(t);
  addTearDown(s.ferme);
  return (s, h);
}

void main() {
  setUpAll(polices);

  testWidgets("un geste qui tarde dit qu'il attend, puis s'il est fait ou raté", (t) async {
    final (s, h) = await _ouvre(t);
    s.renommeGroupe('g', 'Immeuble');
    await t.pump(const Duration(seconds: 2));
    await pose(t);
    expect(find.text('En cours…'), findsNothing, reason: 'rien à dire quand tout va vite');
    expect(find.text('Fait'), findsNothing);

    h.muettes.add('renommer_groupe');
    s.renommeGroupe('g', 'Immeuble');
    await t.pump(const Duration(milliseconds: 1100));
    await pose(t);
    expect(find.text('En cours…'), findsOne);
    await t.pump(const Duration(seconds: 10));
    expect(find.text('En cours…'), findsOne, reason: "l'attente se voit jusqu'au bout");
    h.attendues['renommer_groupe']!.complete(const {});
    await pose(t);
    expect(find.text('Fait'), findsOne);
    await t.pump(const Duration(seconds: 4));
    await pose(t);

    s.renommeGroupe('g', 'Immeuble');
    await t.pump(const Duration(seconds: 61));
    await pose(t);
    expect(find.text('Non fait, à refaire'), findsOne, reason: 'moteur muet');
    await t.pump(const Duration(seconds: 4));
    await pose(t);
  });

  testWidgets('dit raté, puis fait par le moteur : cela se dit aussi', (t) async {
    final (s, h) = await _ouvre(t);
    h.muettes.add('quitter');
    s.quitte('g');
    await t.pump(const Duration(seconds: 61));
    await pose(t);
    expect(find.text('Non fait, à refaire'), findsOne);
    h.attendues['quitter']!.complete(const {});
    await pose(t);
    expect(find.text('Non fait, à refaire'), findsNothing);
    expect(find.text('Fait, avec du retard'), findsOne);
    await t.pump(const Duration(seconds: 4));
    await pose(t);
  });

  testWidgets('sans réseau, chaque geste sans écran à lui dit qu’il est raté', (t) async {
    final (s, h) = await _ouvre(t);
    final dits = <Suite>[];
    s.suite = dits.add;
    h.toutRefuse = true;
    final d = s.demandes.single;
    for (final (nom, f) in <(String, void Function())>[
      ('accepter', () => s.repondsDemande(d, accepte: true)),
      ('refuser', () => s.repondsDemande(d, accepte: false)),
      ('débloquer', () => s.debloque('p')),
      ('appeler', () => s.appelle('p')),
      ('inviter', () => s.invite('g', const {'p'})),
      ('renommer', () => s.renommeGroupe('g', 'Autre')),
      ('durée', () => s.proposeDuree('g', const Duration(days: 1))),
      ('administrer', () => s.administre('g', 'p', true)),
      ('retirer', () => s.retire('g', 'p')),
      ('quitter', () => s.quitte('g')),
      ('cacher', () => s.cacheDiscussion('p', true)),
      ('épingler', () => s.epingleDiscussion('p', true)),
      ('se déconnecter', s.deconnecte),
    ]) {
      dits.clear();
      f();
      await t.pump(const Duration(milliseconds: 10));
      expect(dits, [Suite.ratee], reason: nom);
    }
    expect(await s.bloque('p'), isFalse);
    expect(await s.demande(s.contacts.single), isFalse);
    expect(await s.compteLibre('marie'), isNull);
    expect(await s.creeCompte('marie'), isNull);
    expect(await s.entre(), Connexion.horsLigne);
  });

  testWidgets('un texte renvoyé avant la première réponse ne part pas deux fois', (t) async {
    final (s, h) = await _ouvre(t);
    await touche(t, find.textContaining('paul', findRichText: true).first);
    final champ = find.byType(EditableText).last;
    String tape() => t.widget<EditableText>(champ).controller.text;
    Iterable<Object> partis() => h.demandes.where((d) => d.$1 == 'ecrire');
    Future<void> envoie() async {
      await touche(t, 'Envoyer');
      expect(tape(), isEmpty);
    }

    h.muettes.add('ecrire');
    await t.enterText(champ, 'À ce soir');
    await pose(t);
    await envoie();
    await t.pump(const Duration(seconds: 61));
    await pose(t);
    expect(tape(), 'À ce soir', reason: 'rien ne se perd');
    await envoie();
    expect(partis(), hasLength(1), reason: 'le même texte attend la première réponse');
    await t.pump(const Duration(seconds: 61));
    await pose(t);
    expect(tape(), 'À ce soir');
    await envoie();
    h.attendues['ecrire']!.complete(const {});
    await pose(t);
    expect((partis().length, tape(), s.brouillon('p')), (1, '', ''));

    // Une fois répondu, le même texte est un nouveau message.
    h.muettes.clear();
    await t.enterText(champ, 'À ce soir');
    await pose(t);
    await envoie();
    expect(partis(), hasLength(2));

    // La première refusée : le texte revient, et repart vraiment.
    h.muettes.add('ecrire');
    await t.enterText(champ, 'Bien reçu');
    await pose(t);
    await envoie();
    await t.pump(const Duration(seconds: 61));
    await pose(t);
    await envoie();
    h.attendues['ecrire']!.completeError(const Refus('reseau'));
    await pose(t);
    expect((partis().length, tape()), (3, 'Bien reçu'));
    h.muettes.clear();
    await envoie();
    expect((partis().length, tape()), (4, ''));

    // Autre chose s'est écrit entre-temps : rien ne se perd, ni ne reste une fois parti.
    h.muettes.add('ecrire');
    await t.enterText(champ, 'Un');
    await pose(t);
    await envoie();
    await t.enterText(champ, 'Deux');
    await t.pump(const Duration(seconds: 61));
    await pose(t);
    expect(tape(), 'Un\nDeux');
    h.attendues['ecrire']!.complete(const {});
    await pose(t);
    expect(tape(), 'Deux');
  });

  testWidgets("« Bloquer » ne se dit fait qu'une fois fait, même si le moteur ne répond jamais", (t) async {
    final (_, h) = await _ouvre(t);
    Future<void> bloque() async {
      await onglet(t, 'Discussions');
      await touche(t, 'Nouvelle discussion');
      await touche(t, 'Écrire à paul');
      await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
      await vers(t, find.text('Bloquer'));
      await touche(t, find.text('Bloquer').last);
    }

    h.muettes.add('bloquer');
    await bloque();
    expect(h.demandes.where((d) => d.$1 == 'bloquer'), hasLength(1));
    expect(find.text('Blocage de paul…'), findsOne);
    expect(find.text('paul ne peut plus écrire'), findsNothing);
    await t.pump(const Duration(minutes: 1));
    await pose(t);
    expect(find.text('Blocage de paul non confirmé, à refaire'), findsOne);
    h.attendues['bloquer']!.complete(const {});
    await pose(t);
    expect(find.text('Blocage de paul non confirmé, à refaire'), findsNothing);
    expect(find.text('paul ne peut plus écrire'), findsOne);
    await t.pump(const Duration(seconds: 4));
    await pose(t);

    h.muettes.clear();
    await bloque();
    expect(find.text('paul ne peut plus écrire'), findsOne);
    await t.pump(const Duration(seconds: 4));
    await pose(t);
  });

  testWidgets('compte effacé du serveur : il se dit, et un autre se crée', (t) async {
    final (s, h) = await _ouvre(t, seul: true);
    expect(s.sansCompte, isTrue);
    await touche(t, find.text("Ce compte n'existe plus"));
    expect(h.demandes.where((d) => d.$1 == 'deconnecter'), isEmpty);
    await touche(t, find.text('Recréer un compte'));
    expect(h.demandes.where((d) => d.$1 == 'deconnecter'), hasLength(1));
    h.vue(_vue());
    await pose(t);
    expect(find.text("Ce compte n'existe plus"), findsNothing);
  });

  testWidgets('porte fermée, rien du compte ne reste en mémoire', (t) async {
    final (s, h) = await _ouvre(t);
    expect(s.liensGroupe('g'), hasLength(1));
    h.vue(_vue(porte: 'verrouillee'));
    await pose(t);
    expect(s.liensGroupe('g'), isEmpty);
    expect(s.discussions, isEmpty);
    expect(s.branchees, contains(Fonction.groupes));
  });

  testWidgets('noms très longs, écran étroit, texte agrandi : rien ne déborde', (t) async {
    final (_, h) = await _ouvre(t);
    t.view.physicalSize = etroit;
    t.platformDispatcher.textScaleFactorTestValue = 1.5;
    addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
    final paul = 'W' * 32, groupe = 'Voisins du quartier' * 4;
    h.vue(_vue(paul: paul, groupe: groupe));
    Future<void> sain(String ou) async {
      await pose(t);
      expect(t.takeException(), isNull, reason: ou);
    }

    Future<void> retour() async {
      t.state<NavigatorState>(find.byType(Navigator).first).pop();
      await sain('retour');
    }

    await sain('discussions');
    for (final nom in [paul, groupe]) {
      await onglet(t, 'Discussions');
      await t.longPress(find.textContaining(nom, findRichText: true).first);
      await sain('menu $nom');
      await retour();
      await touche(t, find.textContaining(nom, findRichText: true).first);
      await sain('conversation $nom');
      await touche(t, find.bySemanticsLabel(RegExp('voir la fiche|voir le groupe', caseSensitive: false)));
      await sain('fiche $nom');
      await t.dragFrom(const Offset(160, 420), const Offset(0, -400));
      await sain('bas de la fiche $nom');
      await retour();
      await retour();
    }
    await onglet(t, 'Discussions');
    await ajouter(t);
    await sain('ajouter');
    await touche(t, find.textContaining(RegExp(r'^\d+ demande')));
    await sain('demandes');
  });

  testWidgets("un geste commencé sous une identité n'aboutit jamais sous une autre", (t) async {
    final (s, h) = await _ouvre(t);
    h.muettes.addAll(['creer_groupe', 'ecrire']);
    unawaited(s.creeGroupe('Nous', {'p'}));
    unawaited(s.ecris('p', const Texte('Bonjour')));
    s.gardeBrouillon('p', '');
    await t.pump();
    h.vue(_vue(ici: 'x'));
    await t.pump();
    expect((s.moi.nom, s.moi.compte), ('Vélo', 'hugo'));
    h.attendues['creer_groupe']!.complete({'ik': 'g2'});
    h.attendues['ecrire']!.completeError(const Refus('reseau'));
    await t.pump(const Duration(seconds: 1));
    final sois = {
      for (final (quoi, c) in h.demandes)
        if (const {'inviter', 'ecrire', 'local'}.contains(quoi)) c['soi'],
    };
    expect(sois, {''});
    expect(s.brouillon('p'), '');
    s.gardeBrouillon('p', 'à elle');
    await t.pump(const Duration(seconds: 1));
    expect((h.demandes.last.$1, h.demandes.last.$2['soi']), ('local', 'x'));
  });
}
