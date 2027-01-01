import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';

import 'banc.dart';

List<String> dits(SourceMoteur s, String ik) => [for (final m in s.messages(ik)) enMots(m.contenu)];

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test(
    "par l'app, sur le vrai serveur : entrer par un lien, puis écrire à un membre sans l'ajouter",
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 4)),
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final tels = [for (var i = 0; i < 4; i++) await TelephoneEssai.allume(srv)];
      for (final t in tels) {
        addTearDown(t.eteins);
      }
      Future<SourceMoteur> ouvre(int i) =>
          SourceMoteur.ouvre(site: srv.site, plateforme: tels[i], bibliotheque: pont, essais: true);
      var [a, b, c, d] = [for (var i = 0; i < 4; i++) await ouvre(i)];
      addTearDown(() => [a, b, c, d].map((s) => s.ferme()).wait);
      for (final (s, nom) in [(a, 'alice_m'), (b, 'bruno_m'), (c, 'chloe_m'), (d, 'david_m')]) {
        expect(await s.compteLibre(nom), isTrue);
        await s.creeCompte(nom);
        await s.clefGardee();
      }
      // Le lien, chez l'administrateur seulement.
      const nom = 'Jardin partagé';
      final g = (await a.creeGroupe(nom, {}))!;
      await attend(() => a.discussion(g) != null, 'créé');
      expect(a.liensGroupe(g), isEmpty);
      final cree = (await a.creeLien(g, const Duration(days: 7), nom: 'Le voisinage'))!;
      await attend(() => a.liensGroupe(g).firstOrNull?.nom == 'Le voisinage', 'lien');
      final l = a.liensGroupe(g).single;
      expect((cree.lien, cree.nom, l.lien, l.nom), (l.lien, 'Le voisinage', l.lien, 'Le voisinage'));
      for (final f in srv.donnees.listSync(recursive: true).whereType<File>()) {
        expect(contient(f.readAsBytesSync(), utf8.encode('voisinage')), isFalse, reason: f.path);
      }
      final code = codeDeGroupe(l.lien)!;
      expect(l.fin.difference(a.maintenant).inHours, inInclusiveRange(166, 168));

      // Le nom se lit avant de demander ; un lien inconnu le dit.
      expect((await b.ouvreGroupe('A' * 22)).refus, Ajout.absent);
      expect(await b.ouvreGroupe(code), (id: g, nom: nom, refus: null));
      for (final s in [b, c, d]) {
        expect(await s.demandeGroupe(code), Ajout.partie);
        await attend(() => s.attentesGroupe.length == 1, 'en attente');
        expect(s.attentesGroupe.single, (id: g, nom: nom));
      }
      var tour = 0;
      Future<void> voit(bool Function() quoi, String nom) => attend(() {
        if (quoi()) return true;
        // Retour au premier plan : l'app relit ses groupes et ses demandes.
        if (++tour % 30 == 0) {
          for (final e in const [
            AppLifecycleState.inactive,
            AppLifecycleState.hidden,
            AppLifecycleState.inactive,
            AppLifecycleState.resumed,
          ]) {
            WidgetsBinding.instance.handleAppLifecycleStateChanged(e);
          }
        }
        return false;
      }, nom);
      await voit(() => a.discussion(g)!.entrees.length == 3, 'demandes');
      expect(
        {for (final e in a.discussion(g)!.entrees) (e.personne.nom, e.mot)},
        {
          for (final n in ['bruno_m', 'chloe_m', 'david_m']) (n, 'Par le lien'),
        },
      );
      expect([for (final e in a.discussion(g)!.entrees) e.parLien], everyElement('Le voisinage'));
      for (final e in a.discussion(g)!.entrees) {
        a.repondsEntree(g, e, accepte: e.personne.compte != 'david_m');
      }
      await voit(() => [b, c].every((s) => s.discussion(g)?.membres.length == 3), 'entrés');
      await voit(() => d.attentesGroupe.isEmpty, 'refusé');
      expect(d.discussion(g), isNull);
      expect(a.discussion(g)!.entrees, isEmpty);
      expect([a.contacts, b.contacts, b.attentesGroupe], everyElement(isEmpty));
      expect(b.liensGroupe(g), isEmpty);

      final [ia, ib, ic] = [a.moi.id, b.moi.id, c.moi.id];

      // Bruno écrit à Alice : un seul message, rien ne part de plus avant la réponse.
      const un = 'Tu viens samedi\u202F?', deux = 'Oui, avec les graines', trois = 'Parfait';
      expect((b.commence(ia), b.discussion(ia)!.debut), (true, Debut.neuve));
      expect(b.discussions.any((x) => x.id == ia), isFalse);
      await b.ecris(ia, const Texte(un));
      await b.ecris(ia, const Texte('Perdu'));
      expect(b.discussion(ia)!.debut, Debut.attente);
      expect(dits(b, ia), [un]);
      expect(b.discussions.any((x) => x.id == ia), isTrue);

      // Il reste après une app relancée, et attend toujours.
      await b.ferme();
      b = await ouvre(1);
      expect(await b.entre(), Connexion.ouverte);
      await attend(() => dits(b, ia).isNotEmpty, 'relancée');
      expect(dits(b, ia), [un]);
      expect(b.discussion(ia)!.debut, Debut.attente);
      expect(b.discussions.any((x) => x.id == ia), isTrue);

      // Chez Alice : une discussion, pas une demande.
      a.releve();
      await attend(() => a.discussion(ib)?.debut == Debut.recue, 'reçu');
      expect((a.demandes.length, a.discussion(ib)!.nonLus), (0, 1));
      expect(dits(a, ib), [un]);
      a.marqueLue(ib);
      expect(a.discussion(ib)!.nonLus, 0);
      await a.ecris(ib, const Texte(deux));
      await attend(() => dits(b, ia).contains(deux), 'réponse');
      expect(dits(b, ia), [un, deux]);
      await attend(() => dits(a, ib).length == 2, 'la mienne');
      await b.ecris(ia, const Texte(trois));
      await attend(() => dits(a, ib).contains(trois), 'suite');
      expect([a.discussion(ib)!.debut, b.discussion(ia)!.debut], [null, null]);

      // Ensuite il suit la durée de la discussion, des deux côtés, app relancée ou non.
      await [a, b].map((s) => s.ferme()).wait;
      a = await ouvre(0);
      b = await ouvre(1);
      for (final (s, ik) in [(a, ib), (b, ia)]) {
        expect(await s.entre(), Connexion.ouverte);
        await attend(() => dits(s, ik).length == 3, 'relancées');
        final m = s.messages(ik).first;
        expect((m.premier, enMots(m.contenu), m.fin!.isAfter(s.maintenant)), (true, un, true));
      }

      // Personne n'est devenu contact ; « Ajouter » n'agit que chez soi.
      expect([a.contacts, b.contacts], everyElement(isEmpty));
      expect(await a.adopte(ib), isTrue);
      await attend(() => a.contacts.length == 1, 'ajouté');
      expect(b.contacts, isEmpty);

      // Bloquer qui écrit : sa demande part avec lui.
      await c.ecris(ia, const Texte('Achète ceci'));
      a.releve();
      await attend(() => a.discussion(ic)?.debut == Debut.recue, 'deuxième');
      expect(await a.bloque(ic), isTrue);
      await attend(() => a.discussions.every((x) => x.id != ic) && a.bloques.length == 1, 'bloqué');
      // Ou qui n'a pas encore répondu.
      await c.ecris(ib, const Texte('Achète cela'));
      expect(c.discussions.any((x) => x.id == ib), isTrue);
      expect(await c.bloque(ib), isTrue);
      await attend(() => c.discussions.every((x) => x.id != ib), 'bloqué avant la réponse');

      // Les deux réglages arrivent chez les membres ; chaque lien se supprime seul, et ne mène plus nulle part.
      a.regleGroupe(g, membresInvitent: false, accord: false);
      await attend(() => !b.discussion(g)!.membresInvitent && !b.discussion(g)!.accord, 'réglages');
      final second = (await a.creeLien(g, const Duration(days: 30)))!;
      await attend(() => a.liensGroupe(g).length == 2, 'second lien');
      expect((a.liensGroupe(g).first.lien, a.liensGroupe(g).first.nom), (second.lien, ''));
      expect(a.liensGroupe(g).first.fin.difference(a.maintenant).inDays, 29);
      expect(await a.nommeLien(g, second.lien, 'Paul'), isTrue);
      await attend(() => a.liensGroupe(g).first.nom == 'Paul', 'renommé');
      expect(await a.nommeLien(g, second.lien, 'a' * 41), isFalse);
      expect(await a.creeLien(g, const Duration(days: 7), nom: 'a' * 41), isNull);
      Iterable<String> liens() => a.liensGroupe(g).map((x) => x.lien);
      a
        ..supprime(g, [second.lien])
        ..annuleSuppression(g, [second.lien]);
      expect(liens(), [second.lien, l.lien]);

      // L'app fermée avant la fin du délai : supprimé dès la porte rouverte, pour tout le monde.
      await a.ecris(Discussion.idNotes, const Texte('Pain'));
      await attend(() => a.messages(Discussion.idNotes).isNotEmpty, 'note');
      a
        ..supprime(g, [second.lien])
        ..supprime(Discussion.idNotes, [a.messages(Discussion.idNotes).single.id]);
      expect((liens().single, a.messages(Discussion.idNotes).length), (l.lien, 0));
      await a.ferme();
      a = await ouvre(0);
      expect(await a.entre(), Connexion.ouverte);
      await attend(() => a.liensGroupe(g).isNotEmpty, 'relancée');
      await Future<void>.delayed(const Duration(seconds: 2));
      expect((liens().single, a.messages(Discussion.idNotes).length), (l.lien, 0));
      expect((await d.ouvreGroupe(codeDeGroupe(second.lien)!)).refus, Ajout.absent);

      // Sans réseau : toujours là, marqué, puis supprimé quand il revient.
      await srv.tue();
      a.supprime(g, [l.lien]);
      expect(liens(), isEmpty);
      await attend(() => a.suppressionAttend(g, l.lien), 'sans réseau');
      expect(liens(), [l.lien]);
      await srv.relance();
      await attend(() => a.liensGroupe(g).isEmpty, 'supprimé');
      await Future<void>.delayed(const Duration(seconds: 2));
      expect((await d.ouvreGroupe(code)).refus, Ajout.absent);
    },
  );
}
