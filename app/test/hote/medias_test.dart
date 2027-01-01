import 'dart:async';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' show AppLifecycleState;

import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';
import 'package:shhgone/modele/source.dart';

import 'banc.dart';

void main() {
  final binding = TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test(
    'photo, vocal et document, du téléphone de l’un à celui de l’autre',
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 3)),
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final tels = [for (var i = 0; i < 2; i++) await TelephoneEssai.allume(srv)];
      for (final t in tels) {
        addTearDown(t.eteins);
      }
      final ma = MediasEssai(), mb = MediasEssai();
      Future<SourceMoteur> ouvre(int i, MediasEssai m) =>
          SourceMoteur.ouvre(site: srv.site, plateforme: tels[i], medias: m, bibliotheque: pont, essais: true);
      final a = await ouvre(0, ma), b = await ouvre(1, mb);
      for (final (s, nom) in [(a, 'alice_m'), (b, 'bruno_m')]) {
        expect(await s.compteLibre(nom), isTrue);
        await s.creeCompte(nom);
        await s.clefGardee();
      }
      await amis(a, b);
      final ia = a.moi.id, ib = b.moi.id;
      T? dernier<T extends Contenu>(SourceMoteur s, String d) =>
          s.messages(d).map((m) => m.contenu).whereType<T>().lastOrNull;

      // Abandon : rien ne part. Choisie pendant que l'app s'est verrouillée : elle attend la porte.
      await a.joins(ib, Piece.galerie);
      a.regle(a.reglages.choisit(Choix.delai, 0));
      await attend(() => a.reglages.rang(Choix.delai) == 0, 'verrou immédiat');
      final image = File('android/app/src/main/res/mipmap-hdpi/ic_launcher.png').readAsBytesSync();
      ma
        ..image = image
        ..pendant = () async {
          for (final e in const <AppLifecycleState>[.inactive, .hidden, .inactive, .resumed]) {
            binding.handleAppLifecycleStateChanged(e);
          }
          await attend(() => a.porte == Porte.verrouillee, 'verrouillée');
        };
      final part = a.joins(ib, Piece.galerie);
      await attend(() => a.porte == Porte.verrouillee, 'verrouillée');
      await a.entre();
      await part;
      await attend(() => dernier<Photo>(b, ia)?.image != null, 'photo');
      expect(dernier<Photo>(b, ia)!.image, image);
      expect(b.messages(ia), hasLength(1));

      // Mes notes, pour moi seul : ce que j'écris ou dis, jamais une photo.
      await a.ecris(Discussion.idNotes, const Texte('Pain'));
      await a.ecris(Discussion.idNotes, Photo(image));
      await a.ecris(Discussion.idNotes, const Texte('Code du garage'));
      await attend(() => a.messages(Discussion.idNotes).length == 2, 'mes notes');
      final notes = a.messages(Discussion.idNotes);
      expect([
        for (final m in notes) (m.de, m.fin, m.duree, m.etat),
      ], List.filled(2, (a.moi.id, null, null, EtatEnvoi.vu)));
      expect(a.discussions.any((d) => d.notes), isFalse);
      a.efface(Discussion.idNotes, notes.last.id, partout: false);
      await attend(() => a.messages(Discussion.idNotes).length == 1, 'note effacée');

      // Une liste, cochée, reprise d'un coup, gardée en haut ; une note simple en devient une.
      a.poseListe('Courses', const [('Pain', false), ('Lait', false)]);
      await attend(() => a.messages(Discussion.idNotes).length == 2, 'liste');
      Message liste() => a.messages(Discussion.idNotes).last;
      a
        ..gardeNote(liste().id, true)
        ..cocheNote(liste().id, 1, true);
      await attend(() => liste().haut && liste().liste!.$2.last.$2, 'en haut, une case cochée');
      expect((liste().liste!.$1, liste().garde), ('Courses', false));
      a.poseListe('', const [('Lait', true), ('Œufs', false)], note: liste().id);
      await attend(() => liste().liste!.$1.isEmpty, 'liste reprise');
      expect((liste().haut, '${liste().liste!.$2}'), (true, '[(Lait, true), (Œufs, false)]'));
      expect(a.messages(Discussion.idNotes).first.coches, isNull);

      // Micro refusé : rien ne s'ouvre, et cela se sait.
      ma.permis = false;
      expect((await a.prendsVocal(ib), a.prise.value), (false, null));
      ma.permis = true;

      // Deux bouts autour d'une pause, le micro fermé entre les deux, font un seul vocal.
      expect(await a.prendsVocal(ib), isTrue);
      await attend(() => a.prise.value!.onde.length > 2, 'voix');
      a.pauseVocal(true);
      await attend(() => !ma.micro, 'micro fermé');
      final duree = a.prise.value!.duree;
      a.pauseVocal(false);
      await attend(() => a.prise.value!.duree > duree, 'reprise');
      final v = a.finisVocal();
      expect((v.onde.length, a.prise.value), (30, null));
      await a.ecris(ib, v);
      expect(ma.micro, isFalse);
      await attend(() => dernier<Vocal>(b, ia) != null, 'vocal');
      final recu = dernier<Vocal>(b, ia)!;
      expect(recu.duree.inMilliseconds, v.duree.inMilliseconds);
      await attend(() => mb.joue_ != null || (b.joueVocal(recu, Duration.zero, 1), false).$2, 'écouté');
      final [x, y] = [mb.joue_!.sublist(0, 3000).toSet(), mb.joue_!.sublist(3000).toSet()];
      expect((mb.joue_!.length, x.length, y.length, y.single - x.single), (6000, 1, 1, 1));

      // Jeté puis remis ; l'app quittée ferme le micro.
      await a.prendsVocal(ib);
      a
        ..jetteVocal()
        ..remetsVocal();
      expect(a.prise.value!.enPause, isTrue);
      a.jetteVocal();

      // Un document de plus d'un segment : refusé par le disque, il se redemande ; puis il est entier.
      final gros = Uint8List.fromList(List.generate(5 << 20, (i) => i * 31 + i ~/ 4096));
      final f = File('${tels[1].dossier.path}/${Random().nextInt(1 << 30)}')..writeAsBytesSync(gros);
      expect(
        await b.envoieFichier(
          ia,
          f.path,
          nom: 'Plan.pdf',
          mime: 'application/pdf',
          taille: gros.length,
          sorte: 'fichier',
        ),
        isTrue,
      );
      await attend(() => dernier<Document>(a, ib) != null, 'document');
      Document doc() => dernier<Document>(a, ib)!;
      expect((doc().nom, doc().octets, doc().etat), ('Plan.pdf', gros.length, EtatFichier.aTelecharger));
      final id = a.messages(ib).last.id;
      ma.plein = true;
      a.telecharge(ib, id);
      await attend(() => doc().etat == EtatFichier.arrive, 'arrive');
      await attend(() => doc().etat == EtatFichier.aTelecharger, 'plus de place');
      expect(ma.dossier, isEmpty);
      ma.plein = false;
      a.telecharge(ib, id);
      await attend(() => doc().etat == EtatFichier.ici, 'écrit');
      expect(doc().dossier, 'Téléchargements');
      expect(ma.dossier['Plan.pdf'], gros);

      // Un gros fichier : lu où il est, écrit au fil du téléchargement ; rien n'en est gardé par l'app.
      final tres = Uint8List(53 << 20);
      for (var i = 0; i < tres.length; i += 97) {
        tres[i] = i >> 7;
      }
      f.writeAsBytesSync(tres);
      int poids(TelephoneEssai t) {
        final d = Directory('${t.dossier.path}/pieces');
        final l = d.existsSync() ? d.listSync(recursive: true).whereType<File>() : const <File>[];
        return l.fold(0, (n, f) => n + f.lengthSync());
      }

      final avant = [poids(tels[0]), poids(tels[1])];
      Future<bool> envoie() =>
          b.envoieFichier(ia, f.path, nom: 'Film.mkv', mime: 'video/x-matroska', taille: tres.length, sorte: 'fichier');
      expect(await envoie(), isTrue);
      await attend(() => doc().nom == 'Film.mkv', 'gros fichier');
      expect(doc().etat, EtatFichier.aTelecharger);
      expect(doc().fin!.difference(DateTime.now()).inMinutes, inInclusiveRange(355, 360));
      final gid = a.messages(ib).last.id;
      ma.plein = true;
      a.telecharge(ib, gid);
      await attend(() => doc().etat == EtatFichier.arrive, 'arrive');
      await attend(() => doc().etat == EtatFichier.aTelecharger, 'plus de place');
      expect((ma.dossier.length, ma.ouverts.length), (1, 0));
      ma.plein = false;
      a.telecharge(ib, gid);
      await attend(() => doc().etat == EtatFichier.ici, 'entier');
      expect(doc().dossier, 'Téléchargements');
      expect(listEquals(ma.dossier['Film.mkv'], tres), isTrue);
      expect([poids(tels[0]), poids(tels[1])], avant);

      // Choisis dans le sélecteur du système, un petit puis un gros : lus par lui, le gros sans copie.
      expect(await b.choisisDocument(), isNull, reason: 'abandon');
      for (final (nom, o) in [('Liste.txt', gros.sublist(0, 900)), ('Choisi.mkv', tres)]) {
        mb.choisi = File('${tels[1].dossier.path}/$nom')..writeAsBytesSync(o);
        final x = (await b.choisisDocument())!;
        expect((x.nom, x.octets), (nom, o.length));
        await b.ecris(ia, x);
        await attend(() => doc().nom == nom, nom);
        a.telecharge(ib, a.messages(ib).last.id);
        await attend(() => doc().etat == EtatFichier.ici, '$nom entier');
        expect(listEquals(ma.dossier[nom], o), isTrue);
      }

      // Déconnecté au milieu : le début ne reste pas.
      final avantLui = a.messages(ib).last.id;
      expect(await envoie(), isTrue);
      await attend(() => a.messages(ib).last.id != avantLui, 'un autre');
      ma.attente = Completer();
      a.telecharge(ib, a.messages(ib).last.id);
      await attend(() => ma.ouverts.isNotEmpty, 'commencé');
      a.deconnecte();
      await attend(() => a.porte == Porte.bienvenue, 'déconnecté');
      ma.attente!.complete();
      await attend(() => ma.ouverts.isEmpty, 'effacé');
      expect((ma.dossier.length, ma.perdu), (4, true));

      // Pas encore à renvoyer : rien ne part ; sans l'original, l'app le dit.
      final dernierId = b.messages(ia).lastWhere((m) => m.contenu is Document).id;
      expect(await b.renvoieFichier(ia, dernierId), isTrue);
      f.deleteSync();
      expect(await b.renvoieFichier(ia, dernierId), isFalse);
      mb.perdu = true;
      final autre = Document('Choisi.mkv', tres.length, ref: 'choisi:${mb.choisi!.path}');
      expect(await b.renvoieFichier(ia, dernierId, choisi: autre), isFalse, reason: 'accès retiré');
      expect(b.messages(ia).any((m) => m.id == dernierId), isTrue);
      mb.perdu = false;
      expect(await b.renvoieFichier(ia, dernierId, choisi: autre), isTrue);
      await attend(() => b.messages(ia).every((m) => m.id != dernierId), 'remplacé');
      await attend(() => dernier<Document>(b, ia)!.etat == EtatFichier.attente, 'reparti');
      b.arreteEnvoi(ia, b.messages(ia).last.id);
      await attend(() => dernier<Document>(b, ia)?.etat != EtatFichier.attente, 'envoi annulé');
      expect(await envoie(), isFalse, reason: "l'original n'est plus là");

      for (final s in [a, b]) {
        await s.ferme();
      }
    },
  );

  test('fermé au public', skip: sauf, () async {
    final srv = await Serveur.lance();
    addTearDown(srv.ferme);
    final tel = await TelephoneEssai.allume(srv);
    addTearDown(tel.eteins);
    final s = await SourceMoteur.ouvre(site: srv.site, plateforme: tel, medias: MediasEssai(), bibliotheque: pont);
    expect([Fonction.photos, Fonction.vocaux, Fonction.documents].any(s.sait), isFalse);
    await s.ferme();
  });
}
