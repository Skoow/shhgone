import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/source.dart';

import 'banc.dart';

Future<void> attend(bool Function() f, String quoi) async {
  final fin = DateTime.now().add(const Duration(seconds: 40));
  while (!f()) {
    if (DateTime.now().isAfter(fin)) fail('attente vaine : $quoi');
    await Future<void>.delayed(const Duration(milliseconds: 50));
  }
}

List<String> textes(SourceMoteur s, String g) => [
  for (final m in s.messages(g))
    if (m.contenu case Texte(:final texte)) texte,
];

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test(
    "un groupe de trois téléphones sur le vrai serveur, de la création au départ du dernier administrateur",
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 4)),
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final tels = [for (var i = 0; i < 3; i++) await TelephoneEssai.allume(srv)];
      for (final t in tels) {
        addTearDown(t.eteins);
      }
      Future<SourceMoteur> ouvre(int i, {bool groupes = true}) =>
          SourceMoteur.ouvre(site: srv.site, plateforme: tels[i], bibliotheque: pont, groupes: groupes);
      final [a, b, c] = [for (var i = 0; i < 3; i++) await ouvre(i)];
      for (final (s, nom) in [(a, 'alice_g'), (b, 'bruno_g'), (c, 'chloe_g')]) {
        expect(await s.compteLibre(nom), isTrue);
        await s.creeCompte(nom);
        await s.clefGardee();
      }
      Future<void> amis(SourceMoteur x, SourceMoteur y) async {
        // Un compte neuf entre dans l'annuaire un instant après sa création.
        while (await x.ajoute(y.moi.compte) == Ajout.absent) {
          await Future<void>.delayed(const Duration(milliseconds: 200));
        }
        y.releve();
        await attend(() => y.demandes.isNotEmpty, 'demande');
        y.repondsDemande(y.demandes.single, accepte: true);
        await attend(() => [x, y].every((s) => s.contacts.any((p) => p.id == (s == x ? y : x).moi.id)), 'contacts');
      }

      await amis(a, b);
      await amis(b, c);
      final [ia, ib, ic] = [a.moi.id, b.moi.id, c.moi.id];

      // Créer, inviter ; B entre en acceptant.
      const nom = 'Randonnée du col vert';
      final g = (await a.creeGroupe(nom, {ib}))!;
      await attend(() => a.discussion(g)?.invites.length == 1, 'invité');
      expect(
        [a.discussion(g)!.nom, a.discussion(g)!.admins],
        [
          nom,
          {ia},
        ],
      );
      await attend(() => b.demandes.isNotEmpty, 'invitation');
      expect((b.demandes.single.groupe!.nom, b.demandes.single.personne.id), (nom, ia));
      expect(b.discussion(g), isNull);
      b.repondsDemande(b.demandes.single, accepte: true);
      await attend(() => [a, b].every((s) => s.discussion(g)?.membres.length == 2), 'entré');
      expect(b.demandes, isEmpty);

      // Un membre propose son contact ; il dit oui, un administrateur l'admet.
      b.invite(g, {ic});
      await attend(() => c.demandes.isNotEmpty, 'proposition');
      c.repondsDemande(c.demandes.single, accepte: true);
      await attend(() => a.discussion(g)!.entrees.isNotEmpty, 'candidat');
      final e = a.discussion(g)!.entrees.single;
      expect((e.personne.id, e.personne.compte, e.mot), (ic, 'chloe_g', 'bruno_g propose'));
      expect(a.contacts.map((p) => p.id), [ib]);
      a.repondsEntree(g, e, accepte: true);
      await attend(() => [a, b, c].every((s) => s.discussion(g)?.membres.length == 3), 'trois');
      await attend(() => [a, b, c].every((s) => s.discussion(g)!.entrees.isEmpty), 'plus de candidat');
      expect(c.demandes, isEmpty);
      await attend(() => c.messages(ib).isEmpty && b.messages(ia).isEmpty && a.messages(g).isEmpty, 'lignes répondues');

      // Écrire, avec son auteur ; répondre, réagir, épingler.
      const un = 'Départ samedi à sept heures', deux = 'Je prends les cordes et le réchaud';
      await a.ecris(g, const Texte(un));
      await attend(() => [b, c].every((s) => textes(s, g).contains(un)), 'un');
      Message un_(SourceMoteur s) => s.messages(g).firstWhere((m) => enMots(m.contenu) == un);
      await c.ecris(g, const Texte(deux), repond: un_(c).id);
      await attend(() => [a, b].every((s) => textes(s, g).contains(deux)), 'deux');
      Message deux_(SourceMoteur s) => s.messages(g).firstWhere((m) => enMots(m.contenu) == deux);
      expect((deux_(a).de, deux_(a).repond, a.personne(ic)!.nom), (ic, (ia, un), 'chloe_g'));
      b.reagis(g, un_(b).id, '👍');
      c.reagis(g, un_(c).id, '👍');
      await attend(() => un_(a).reactions.length == 2, 'réactions');
      c.epingle(g, un_(c).id, true);
      await attend(() => un_(b).epingle?.$1 == ic, 'épinglé');
      expect(un_(b).reactions, {
        ib: {'👍'},
        ic: {'👍'},
      });
      // Vu par tous, et pas avant.
      b.marqueLue(g);
      await Future<void>.delayed(const Duration(seconds: 1));
      expect(un_(a).etat, EtatEnvoi.envoye);
      c.marqueLue(g);
      await attend(() => un_(a).etat == EtatEnvoi.vu, 'vu par tous');

      // Sondage : une voix chacun, changée puis retirée.
      const question = 'On dort au refuge ?';
      final n = a.maintenant;
      await a.ecris(
        g,
        Sondage(
          question,
          const [Reponse('Au refuge', {}), Reponse('Sous la tente', {})],
          ouvert: n,
          fin: n.add(const Duration(days: 1)),
        ),
      );
      Message? vote(SourceMoteur s) => s.messages(g).where((m) => m.contenu is Sondage).firstOrNull;
      List<Set<String>> voix(SourceMoteur s) => [for (final r in (vote(s)!.contenu as Sondage).reponses) r.votants];
      await attend(() => [b, c].every((s) => vote(s) != null), 'sondage');
      b.vote(g, vote(b)!.id, 0);
      c.vote(g, vote(c)!.id, 0);
      await attend(() => voix(a)[0].length == 2, 'voix');
      expect(voix(a), [
        {ib, ic},
        <String>{},
      ]);
      b.vote(g, vote(b)!.id, 1);
      await attend(() => voix(a)[1].length == 1, 'voix changée');
      c.vote(g, vote(c)!.id, 0);
      await attend(() => voix(a)[0].isEmpty, 'voix retirée');
      expect(voix(b), [
        <String>{},
        {ib},
      ]);
      expect((vote(b)!.contenu as Sondage).inscrits, 3);

      // Une photo écrite, et celle du groupe.
      final image = File('android/app/src/main/res/mipmap-hdpi/ic_launcher.png'), octets = image.readAsBytesSync();
      expect(
        await b.envoieFichier(
          g,
          image.path,
          nom: 'col-vu-du-refuge.png',
          mime: 'image/png',
          taille: octets.length,
          sorte: 'image',
        ),
        isTrue,
      );
      Photo? photo(SourceMoteur s) => s.messages(g).map((m) => m.contenu).whereType<Photo>().firstOrNull;
      await attend(() => [a, c].every((s) => photo(s)?.image != null), 'photo');
      expect(photo(c)!.image, octets);
      final vignette = File('test/hote/vignette.webp').readAsBytesSync();
      expect(await b.changePhotoGroupe(g, vignette), isFalse, reason: "B n'administre pas");
      expect(await a.changePhotoGroupe(g, vignette), isTrue);
      await attend(() => [a, b, c].every((s) => s.discussion(g)!.photo != null), 'photo du groupe');
      expect(c.discussion(g)!.photo, vignette);

      // Administrer : ce qu'un membre demande ne change rien.
      const neuf = 'Randonnée du col noir';
      b.renommeGroupe(g, 'Groupe volé');
      b.retire(g, ic);
      a
        ..renommeGroupe(g, neuf)
        ..proposeDuree(g, const Duration(days: 1));
      await attend(
        () => [b, c].every((s) => s.discussion(g)!.nom == neuf && s.discussion(g)!.dureeProposee.inDays == 1),
        'renommé',
      );
      expect((c.discussion(g)!.membres.length, c.discussion(g)!.duree.inDays), (3, 1));
      a.administre(g, ib, true);
      await attend(() => c.discussion(g)!.admins.containsAll([ia, ib]), 'nommé');
      b.administre(g, ib, false);
      await attend(() => c.discussion(g)!.admins.length == 1, 'plus administrateur');

      // Un membre hors contacts se demande par sa clé.
      expect([a.personne(ic)!.nom, a.contacts.length], ['chloe_g', 1]);
      a.demande(a.personne(ic)!);
      for (var i = 0; i < 50 && c.demandes.isEmpty; i++) {
        c.releve();
        await Future<void>.delayed(const Duration(milliseconds: 200));
      }
      expect((c.demandes.single.personne.id, c.demandes.single.groupe), (ia, null));

      // Retirée, C ne lit plus et n'écrit plus ; tout a quitté son téléphone.
      a.retire(g, ic);
      await attend(
        () => [a, b].every((s) => s.discussion(g)!.membres.length == 2) && c.discussion(g) == null,
        'retirée',
      );
      expect((deux_(a).de, a.personne(ic)!.nom, b.personne(ic)!.nom), (ic, 'Ancien membre', 'chloe_g'));
      const trois = 'Entre nous deux maintenant', intruse = 'Encore là malgré tout';
      await c.ecris(g, const Texte(intruse));
      await a.ecris(g, const Texte(trois));
      await attend(() => textes(b, g).contains(trois), 'trois');
      await Future<void>.delayed(const Duration(seconds: 2));
      expect([
        for (final s in [a, b, c]) ...textes(s, g),
      ], isNot(contains(intruse)));
      expect(textes(c, g), isEmpty);
      expect(c.demandes.map((d) => d.groupe), [null], reason: "l'ancienne invitation ne revient pas");

      c.repondsDemande(c.demandes.single, accepte: true);
      await attend(() => a.contacts.any((p) => p.id == ic), 'contact');
      expect(a.personne(ic)!.nom, 'chloe_g');

      // Le dernier administrateur part : le plus ancien membre présent le devient.
      a.quitte(g);
      await attend(() => a.discussion(g) == null, 'parti');
      expect(a.demandes, isEmpty);
      await attend(() => b.discussion(g)!.membres.length == 1 && b.discussion(g)!.admins.contains(ib), 'successeur');
      await b.ferme();

      // La vraie app : les groupes restent fermés.
      final ferme = await ouvre(1, groupes: false);
      expect(await ferme.entre(), Connexion.ouverte);
      await attend(() => ferme.contacts.length == 2, 'rouverte');
      expect([Fonction.groupes, Fonction.sondages].any(ferme.sait), isFalse);
      expect(ferme.discussions.where((d) => d.groupe), isEmpty);
      expect(ferme.discussion(g), isNull);
      await Future<void>.delayed(const Duration(seconds: 6));
      await Future.wait([a.ferme(), c.ferme(), ferme.ferme()]);

      // Ni le serveur, ni le réseau, ni le disque des téléphones ne montrent un mot.
      List<int> dossier(Directory d) => [
        for (final f in d.listSync(recursive: true).whereType<File>()) ...f.readAsBytesSync(),
      ];
      final lieux = {
        'réseau': srv.passe,
        'serveur': dossier(srv.donnees),
        for (final (i, t) in tels.indexed) 'téléphone $i': dossier(t.dossier),
      };
      expect(contient(srv.passe, '/api/'.codeUnits), isTrue, reason: 'témoin : le relais voit les requêtes');
      for (final MapEntry(:key, :value) in lieux.entries) {
        expect(value.length, greaterThan(1000), reason: key);
        for (final s in [nom, neuf, un, deux, trois, intruse, question, 'Sous la tente', 'col-vu-du-refuge.png']) {
          for (final x in aiguilles(s)) {
            expect(contient(value, x), isFalse, reason: '« $s » lisible : $key');
          }
        }
        for (final o in [octets.sublist(40, 100), vignette.sublist(20, 60)]) {
          expect(contient(value, o), isFalse, reason: 'image lisible : $key');
        }
        expect(contient(value, ascii.encode(g)), isFalse, reason: 'identifiant du groupe lisible : $key');
      }
    },
  );
}
