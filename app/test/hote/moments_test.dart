import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/services.dart' show MethodChannel, PlatformException;
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/widgets.dart' show decodeImageFromList;
import 'package:shhgone/hote/medias.dart';
import 'package:shhgone/hote/moteur.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/hote/traces.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/source.dart' show Fonction;

import 'banc.dart';

/// MP4 sans rien d'autre qu'une image et du son, faits de [corps].
Uint8List mp4(List<int> corps) => Uint8List.fromList([
  0, 0, 0, 8, ...ascii.encode('ftyp'), 0, 0, 0, 8, ...ascii.encode('moov'), //
  0, 0, 0, 0, ...ascii.encode('mdat'), ...corps,
]);

/// Clé publique des vecteurs communs, à la place de celle du propriétaire.
Uint8List _cleEssai() {
  final vecteurs = jsonDecode(File('../engine/vectors/texte-scelle-v1.json').readAsStringSync()) as Action;
  final hex = vecteurs['cle_publique']! as String;
  return Uint8List.fromList([for (var i = 0; i < hex.length; i += 2) int.parse(hex.substring(i, i + 2), radix: 16)]);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  Future<(Serveur, SourceMoteur, SourceMoteur)> deux([
    List<Medias> medias = const [MediasNatifs(), MediasNatifs()],
    Uint8List? cle,
  ]) async {
    final srv = await Serveur.lance(moments: true);
    addTearDown(srv.ferme);
    final l = <SourceMoteur>[];
    for (final (i, nom) in ['alice_z', 'bruno_z'].indexed) {
      final t = await TelephoneEssai.allume(srv);
      addTearDown(t.eteins);
      final s = await ouvreEssai(
        site: srv.site,
        plateforme: t,
        medias: medias[i],
        bibliotheque: pont,
        cleContestation: cle,
        essais: true,
      );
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

  test(
    'un film passe dans une conversation et en Moment',
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 3)),
    () async {
      final (_, a, b) = await deux([MediasEssai(), MediasEssai()]);
      final ia = a.moi.id, ib = b.moi.id, ouverts = <Uint8List>[];
      final premiere = jpeg(const [1]);
      TestWidgetsFlutterBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('shhgone/lecteur'),
        (x) async {
          if (x.method == 'apercu') return premiere;
          if (x.method != 'ouvre') return null;
          ouverts.add(x.arguments as Uint8List);
          return {'texture': 1, 'largeur': 1280, 'hauteur': 720, 'tours': 1, 'duree': 80};
        },
      );
      // La plus lourde, celle de la plus longue durée.
      for (final n in [5000, 30 << 20]) {
        final film = filmEssai(n), combien = b.messages(ia).length;
        expect(await a.envoiePhoto(ib, Photo(premiere, film: const Duration(seconds: 42), video: film)), isTrue);
        await attend(() => b.messages(ia).length > combien, 'message');
        Photo recu() => b.messages(ia).last.contenu as Photo;
        await attend(() => recu().image != null, 'première image');
        expect(recu().film, const Duration(seconds: 42));
        expect(recu().image, premiere);
        final l = (await b.ouvreVideo(recu()))!;
        expect(l.duree, const Duration(milliseconds: 80));
        expect(listEquals(ouverts.removeLast(), film), isTrue);
      }

      final film = filmEssai(9000);
      Future<Publication> publie(Uint8List o) => a.partageMoment(
        Photo(premiere, film: const Duration(seconds: 3), video: o),
        legende: '',
        instant: true,
        modifie: false,
        public: true,
      );
      expect(await publie(videoSituee.readAsBytesSync()), Publication.refusee, reason: 'elle porte un lieu');
      expect(await publie(film), Publication.faite);
      b.chercheMoments(ia);
      await attend(() => b.momentsPublics(ia).isNotEmpty, 'Moment');
      final m = b.momentsPublics(ia).single;
      expect((m.film, m.image), (Duration.zero, null), reason: 'une vidéo n’arrive que regardée');
      expect(ouverts, isEmpty);
      for (final (s, x) in [(b, m), (a, a.mesMoments.single)]) {
        expect(await s.ouvreMoment(ia, x), isNotNull);
        expect(listEquals(ouverts.removeLast(), film), isTrue);
      }
    },
  );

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
    final garde = await a.auMoteur('publier_moment', {'sorte': 'photo'}, photo), q = garde['m']! as String;
    expect(garde['attend'], isTrue);
    srv.avale = null;
    a.reseauRevenu();
    while (!(await liste(a, 'mes_moments')).any((x) => x['m'] == q)) {
      await Future<void>.delayed(const Duration(milliseconds: 100));
    }
    expect({for (final x in await liste(a, 'mes_moments')) x['m']}, {p, v, q});

    // Signalé, contesté, supprimé.
    await b.auMoteur('signaler_moment', {'m': p, 'motif': 5});
    await b.auMoteur('signaler_moment', {'m': v, 'motif': 7});
    await b.auMoteur('signaler_moment', {'m': q, 'motif': 8});
    await expectLater(b.auMoteur('signaler_moment', {'m': q, 'motif': 9}), refus('interne'));
    expect([
      for (final x in await liste(b, 'moments', {'ik': ia})) x['m'],
    ], isNot(contains(p)));
    await expectLater(b.auMoteur('ouvrir_moment', {'ik': ia, 'm': p}), refus('refuse'));
    Future<Action> mien() async => (await liste(a, 'mes_moments')).firstWhere((x) => x['m'] == p);
    expect(await mien(), containsPair('etat', 'masque'));
    final cle = _cleEssai();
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

  test('Moments publics, par les écrans', skip: sauf, timeout: const Timeout(Duration(minutes: 3)), () async {
    final ma = MediasEssai();
    final (srv, a, b) = await deux([ma, MediasEssai()], _cleEssai());
    final ia = a.moi.id, brute = photoSituee.readAsBytesSync();
    expect(a.branchees, containsAll(const [Fonction.momentsPublics, Fonction.contesteMoment]));
    expect(a.branchees, isNot(contains(Fonction.moments)));
    Future<Publication> partage(Uint8List o, {bool public = true}) =>
        a.partageMoment(Photo(o), legende: '', instant: false, modifie: false, public: public);

    // Une photo qui dit son lieu part sans lui ; privé, rien ne part.
    expect(await partage(brute, public: false), Publication.refusee);
    expect(await partage(brute), Publication.faite);
    await attend(() => a.mesMoments.length == 1, 'le mien');
    expect(a.mesMoments.single.image, photoSobre(brute));

    // La réponse du dernier envoi se perd : repris, il n'est publié qu'une fois.
    srv.avale = ('/api/moments/segments', 1);
    expect(await partage(brute), Publication.gardee);
    srv.avale = null;
    a.reseauRevenu();
    await Future<void>.delayed(const Duration(seconds: 2));
    await attend(() => a.mesMoments.length == 2, 'les miens');

    b.chercheMoments(ia);
    await attend(() => b.momentsPublics(ia).length == 2, 'reçus');
    final [p, q] = b.momentsPublics(ia);
    expect(p.image, photoSobre(brute));
    expect(p.fin.difference(p.heure), b.vieMoment);

    // Signalé, il quitte l'écran ; son auteur le voit masqué, et le conteste une fois.
    expect(await b.signaleMoment(ia, p.id, Moment.enfant), isTrue);
    expect(b.momentsPublics(ia).single.id, q.id);
    a.chercheMoments(ia);
    Moment mien() => a.mesMoments.firstWhere((m) => m.id == p.id);
    await attend(() => mien().etat == EtatMoment.masque, 'masqué');
    expect((mien().motif, mien().contestation), (Moment.enfant, Contestation.aucune));
    expect(mien().image, isNotNull);
    expect(await a.contesteMoment(p.id, 'Cette photo ne montre que mon chat.'), isTrue);
    expect(mien().contestation, Contestation.attend);
    expect(await a.contesteMoment(p.id, 'Encore.'), isFalse);

    // Un motif propre aux Moments : il quitte l'écran de qui signale, et attend d'autres signalements.
    expect(await b.signaleMoment(ia, q.id, 7), isTrue);
    expect(b.momentsPublics(ia), isEmpty);
    a.chercheMoments(ia);
    await attend(() => a.mesMoments.length == 2, 'relus');
    expect(a.mesMoments.firstWhere((m) => m.id == q.id).etat, EtatMoment.visible);

    expect(await a.effaceMoment(q.id), isTrue);
    expect(a.mesMoments.single.id, p.id);

    // Une autre identité n'en montre aucun.
    await a.auMoteur('creer_identite', {'nom': 'Ventes', 'jours': 0});
    await attend(() => a.moi.id != ia, 'identité');
    expect(a.mesMoments, isEmpty);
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

  test(
    'l’app retire le lieu et l’appareil avant d’envoyer',
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 3)),
    () async {
      final ma = MediasEssai(), mb = MediasEssai();
      final (_, a, b) = await deux([ma, mb]);
      final ia = a.moi.id, ib = b.moi.id;
      final brute = photoSituee.readAsBytesSync();
      // La première image d'une vidéo reçue : sans lecteur ici.
      TestWidgetsFlutterBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('shhgone/lecteur'),
        (_) async => throw PlatformException(code: 'refus'),
      );
      Iterable<Photo> photos() => b.messages(ia).map((m) => m.contenu).whereType<Photo>();

      // De la galerie, ou prise à l'instant.
      expect(await a.envoiePhoto(ib, Photo(brute)), isTrue);
      await attend(() => photos().lastOrNull?.image != null, 'photo');
      final recue = photos().single.image!, image = await decodeImageFromList(recue);
      expect((image.width, image.height), (1500, 3000));
      expect(contient(recue, ascii.encode('ESSAI')), isFalse);

      // Trop grande pour qu'on la montre, ou pas en JPEG : le système la redessine d'abord.
      ma.redessinee = jpeg(List.filled(20, 1));
      expect(await a.envoiePhoto(ib, Photo(File('test/hote/vignette.webp').readAsBytesSync())), isTrue);
      await attend(() => photos().length == 2, 'redessinée');
      // Illisible : rien ne part, et cela se sait.
      expect(await a.envoiePhoto(ib, Photo(Uint8List.sublistView(brute, 0, brute.length ~/ 2))), isFalse);

      expect(
        await a.envoieFichier(
          ib,
          videoSituee.absolute.path,
          nom: 'Film.mp4',
          mime: 'video/mp4',
          taille: videoSituee.lengthSync(),
          sorte: 'video',
        ),
        isTrue,
      );
      await attend(() => b.messages(ia).length == 3, 'vidéo');
      expect((b.messages(ia).last.contenu as Photo).film, isNotNull);
      b.telecharge(ia, b.messages(ia).last.id);
      await attend(() => mb.dossier.containsKey('Film.mp4'), 'écrite');
      final film = mb.dossier['Film.mp4']!;
      expect(film, hasLength(videoSituee.lengthSync()));
      expect(contient(videoSituee.readAsBytesSync(), ascii.encode('+48')), isTrue);
      expect(contient(film, ascii.encode('+48')), isFalse);

      // Choisies comme documents : sans le lieu si la personne le demande, sinon telles quelles.
      Future<void> document(File f, Document Function(Document) choix, String nom, Matcher recu) async {
        ma.choisi = f;
        final x = (await a.choisisDocument())!, n = b.messages(ia).length;
        await a.ecris(ib, choix(x));
        await attend(() => b.messages(ia).length > n && b.messages(ia).last.contenu is Document, nom);
        mb.dossier.clear();
        b.telecharge(ia, b.messages(ia).last.id);
        await attend(() => mb.dossier[nom] != null && mb.ouverts.isEmpty, '$nom écrit');
        expect(mb.dossier[nom], recu);
      }

      final brutVideo = videoSituee.readAsBytesSync();
      Document sans(Document x) {
        expect(x.situe, isNotNull);
        return x.avec(sansLieu: true);
      }

      await document(photoSituee, sans, 'essai.jpg', equals(photoSobre(brute)));
      await document(photoSituee, (x) => x, 'essai.jpg', equals(brute));
      await document(videoSituee, sans, 'video-lieu.mp4', equals(film));
      await document(videoSituee, (x) => x, 'video-lieu.mp4', equals(brutVideo));

      // Un gros film se lit à sa place pendant tout l'envoi, sans ce qui suit l'image et le son.
      final ajout = ByteData(53 << 20)
        ..setUint32(0, 53 << 20)
        ..setUint32(4, 0x75756964);
      final suite = ajout.buffer.asUint8List()..setAll(8, ascii.encode('appareil'));
      final gros = File('${Directory.systemTemp.createTempSync('shh-gros-').path}/Long.mp4')
        ..writeAsBytesSync([...brutVideo, ...suite]);
      addTearDown(() => gros.parent.deleteSync(recursive: true));
      await document(
        gros,
        sans,
        'Long.mp4',
        predicate<Uint8List>(
          (o) =>
              o.length == gros.lengthSync() &&
              listEquals(Uint8List.sublistView(o, 0, film.length), film) &&
              !contient(o, ascii.encode('appareil')),
        ),
      );

      // Photo du groupe.
      final g = (await a.creeGroupe('Lac', {ib}))!;
      ma.redessinee = photoSobre(brute);
      expect(await a.changePhotoGroupe(g, brute), isFalse, reason: 'trop lourde');
      ma.redessinee = jpeg(List.filled(20, 2));
      expect(await a.changePhotoGroupe(g, brute), isTrue);
    },
  );
}
