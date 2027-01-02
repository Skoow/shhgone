import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/moteur.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

/// MP4 sans rien d'autre qu'une image et du son, faits de [corps].
Uint8List mp4(List<int> corps) => Uint8List.fromList([
  0, 0, 0, 8, ...ascii.encode('ftyp'), 0, 0, 0, 8, ...ascii.encode('moov'), //
  0, 0, 0, 0, ...ascii.encode('mdat'), ...corps,
]);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  Future<(Serveur, SourceMoteur, SourceMoteur)> deux() async {
    final srv = await Serveur.lance(moments: true);
    addTearDown(srv.ferme);
    final l = <SourceMoteur>[];
    for (final nom in ['alice_z', 'bruno_z']) {
      final t = await TelephoneEssai.allume(srv);
      addTearDown(t.eteins);
      final s = await ouvreEssai(site: srv.site, plateforme: t, bibliotheque: pont, essais: true);
      expect(await s.compteLibre(nom), isTrue);
      await s.creeCompte(nom);
      await s.clefGardee();
      l.add(s);
    }
    await amis(l[0], l[1]);
    return (srv, l[0], l[1]);
  }

  String temporaire(List<int> o) {
    final d = Directory.systemTemp.createTempSync('shh-film-');
    addTearDown(() => d.deleteSync(recursive: true));
    return (File('${d.path}/film')..writeAsBytesSync(o)).path;
  }

  test('Moments publics, d’un téléphone à l’autre', skip: sauf, timeout: const Timeout(Duration(minutes: 3)), () async {
    final (srv, a, b) = await deux();
    final ia = a.moi.id;
    Future<String> publie(Future<Action> r) async => (await r)['m']! as String;
    Future<List<Action>> liste(SourceMoteur s, String quoi, [Action champs = const {}]) async =>
        ((await s.auMoteur(quoi, champs))['l']! as List).cast();

    // Une photo prise ou un film fait ailleurs, avec son lieu : refusé avant que rien ne parte.
    await expectLater(a.auMoteur('publier_moment', {'sorte': 'photo'}, photoSituee.readAsBytesSync()), refus('traces'));
    final film = {'sorte': 'video', 'chemin': videoSituee.absolute.path, 'taille': videoSituee.lengthSync()};
    await expectLater(a.auMoteur('publier_moment', film), refus('traces'));
    expect(await liste(a, 'mes_moments'), isEmpty);
    await expectLater(a.auMoteur('reprendre_moment'), refus('absent'));

    const repere = 'contenu-repere-du-moment-';
    final photo = jpeg(utf8.encode(repere * 40000)), video = mp4(utf8.encode(repere * 200000));
    final p = await publie(a.auMoteur('publier_moment', {'sorte': 'photo'}, photo));
    final v = await publie(
      a.auMoteur('publier_moment', {'sorte': 'video', 'chemin': temporaire(video), 'taille': video.length}),
    );
    final vus = await liste(b, 'moments', {'ik': ia});
    expect({for (final x in vus) x['m']: x['sorte']}, {p: 'photo', v: 'video'});
    final jours = DateTime.fromMillisecondsSinceEpoch(vus.first['fin']! as int).difference(DateTime.now()).inHours / 24;
    expect(jours, inInclusiveRange(2.9, 3.1));
    for (final (m, o) in [(p, photo), (v, video)]) {
      expect((await b.auMoteur('ouvrir_moment', {'ik': ia, 'm': m}))['octets'], o);
    }
    await expectLater(b.auMoteur('ouvrir_moment', {'ik': b.moi.id, 'm': p}), refus('absent'));

    // La réponse du dernier envoi se perd : repris, il n'est publié qu'une fois.
    srv.avale = ('/api/moments/segments', 1);
    await expectLater(a.auMoteur('publier_moment', {'sorte': 'photo'}, photo), refus('reseau'));
    srv.avale = null;
    final q = await publie(a.auMoteur('reprendre_moment'));
    expect({for (final x in await liste(a, 'mes_moments')) x['m']}, {p, v, q});

    // Signalé, contesté, supprimé.
    await b.auMoteur('signaler_moment', {'m': p, 'motif': 5});
    expect([
      for (final x in await liste(b, 'moments', {'ik': ia})) x['m'],
    ], isNot(contains(p)));
    await expectLater(b.auMoteur('ouvrir_moment', {'ik': ia, 'm': p}), refus('refuse'));
    Future<Action> mien() async => (await liste(a, 'mes_moments')).firstWhere((x) => x['m'] == p);
    expect(await mien(), containsPair('etat', 'masque'));
    final vecteurs = jsonDecode(File('../engine/vectors/texte-scelle-v1.json').readAsStringSync()) as Action;
    final hex = vecteurs['cle_publique']! as String;
    final cle = Uint8List.fromList([
      for (var i = 0; i < hex.length; i += 2) int.parse(hex.substring(i, i + 2), radix: 16),
    ]);
    const texte = 'Cette photo ne montre que mon chat.';
    await a.auMoteur('contester_moment', {'m': p, 'texte': texte}, cle);
    expect(await mien(), containsPair('contestation', 'attend'));
    await expectLater(a.auMoteur('contester_moment', {'m': p, 'texte': texte}, cle), refus('refuse'));
    await expectLater(b.auMoteur('supprimer_moment', {'m': v}), refus('refuse'));
    await a.auMoteur('supprimer_moment', {'m': v});
    expect(
      {
        for (final x in await liste(b, 'moments', {'ik': ia})) x['m'],
      },
      {q},
    );

    // Une autre identité publie pour elle seule.
    await a.auMoteur('creer_identite', {'nom': 'Ventes', 'jours': 0});
    await attend(() => a.moi.id != ia, 'identité');
    final r = await publie(a.auMoteur('publier_moment', {'sorte': 'photo'}, photo));
    expect([for (final x in await liste(a, 'mes_moments')) x['m']], [r]);
    expect(
      {
        for (final x in await liste(a, 'mes_moments', {'soi': ''})) x['m'],
      },
      {p, q},
    );
    expect(
      [
        for (final x in await liste(b, 'moments', {'ik': a.moi.id})) x['m'],
      ],
      [r],
    );
    expect((await b.auMoteur('ouvrir_moment', {'ik': a.moi.id, 'm': r}))['octets'], photo);

    // Ni l'image ni le texte ne se lisent au serveur ou sur le réseau.
    for (final x in [...aiguilles(repere), ...aiguilles(texte)]) {
      expect(contient(srv.passe, x), isFalse);
      for (final f in srv.donnees.listSync(recursive: true).whereType<File>()) {
        expect(contient(f.readAsBytesSync(), x), isFalse, reason: f.path);
      }
    }
  });

  test(
    'une photo ou une vidéo ne part pas avec son lieu',
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 3)),
    () async {
      final (_, a, b) = await deux();
      final ib = b.moi.id;
      for (final (f, sorte, mime) in [(photoSituee, 'image', 'image/jpeg'), (videoSituee, 'video', 'video/mp4')]) {
        final champs = {'ik': ib, 'nom': 'x', 'mime': mime, 'sorte': sorte, 'minuteur': 3};
        final chemin = {...champs, 'chemin': f.absolute.path, 'taille': f.lengthSync()};
        await expectLater(a.auMoteur('joindre', chemin), refus('traces'));
        await expectLater(a.auMoteur('joindre', champs, f.readAsBytesSync()), refus('traces'));
        // Choisi comme fichier, il part tel quel.
        await a.auMoteur('joindre', {...chemin, 'sorte': 'fichier'});
      }
      await attend(() => b.messages(a.moi.id).length == 2, 'fichiers');
      expect(b.messages(a.moi.id).map((m) => m.contenu), everyElement(isA<Document>()));
      await expectLater(a.auMoteur('photo_groupe', {'ik': ib}, photoSituee.readAsBytesSync()), refus('traces'));
    },
  );
}
