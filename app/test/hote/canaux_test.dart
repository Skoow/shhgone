import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/hote.dart';

import 'banc.dart';

typedef Vue = Map<String, Object?>;

/// Un téléphone qui parle au pont sans les écrans, encore à faire : sa dernière vue, et ce qu'il lit des discussions.
class Poste {
  late final Hote hote;
  Vue vue = const {};
  final recu = StringBuffer();
  final fils = <String, Map<String, Vue>>{};

  static Future<Poste> ouvre(Serveur srv, TelephoneEssai tel, String nom) async {
    final p = Poste();
    p.hote = await Hote.lance(site: srv.site, plateforme: tel, bibliotheque: pont, vue: p._recois);
    await attend(() => p.vue['porte'] != null, 'démarré');
    expect((await p.hote.demande('libre', {'pseudo': nom}))['libre'], isTrue);
    await p.hote.demande('creer');
    await p.hote.demande('gardee');
    await attend(() => p.compte?['ik'] != null, 'compte ouvert');
    return p;
  }

  void _recois(Vue a) {
    if (a['a'] == 'vue') vue = a;
    if (a['a'] == 'fil') {
      final l = fils.putIfAbsent(a['ik']! as String, () => {});
      for (final x in a['otees']! as List) {
        l.remove(x);
      }
      for (final x in a['lignes']! as List) {
        l[(x as Map)['id'] as String] = x.cast();
      }
    }
    recu.write(jsonEncode(a, toEncodable: (x) => '$x'));
  }

  Vue? get compte => (vue['compte'] as Map?)?.cast();
  List<Vue> get canaux => [for (final c in compte?['canaux'] as List? ?? const []) (c as Map).cast()];
  Vue? canal(String ik) => canaux.where((c) => c['ik'] == ik).firstOrNull;
  Vue? groupe(String ik) =>
      [for (final g in compte?['groupes'] as List? ?? const []) (g as Map).cast<String, Object?>()]
          .where((g) => g['ik'] == ik)
          .firstOrNull;
  List<Vue> demandes(String ik) => [for (final d in canal(ik)?['demandes'] as List? ?? const []) (d as Map).cast()];
  Vue? ligne(String ik, String texte) => fils[ik]?.values.where((l) => l['texte'] == texte).firstOrNull;

  Future<Vue> fais(String quoi, [Vue champs = const {}, Uint8List? o]) => hote.demande(quoi, champs, o);

  Future<String> refuse(String quoi, Vue champs) async {
    try {
      await fais(quoi, champs);
    } on Refus catch (e) {
      return e.mot;
    }
    return 'rien';
  }

  var _rouverte = DateTime(0);

  /// Retour au premier plan, une fois par seconde au plus : l'app relit ses canaux.
  void rouvre() {
    final t = DateTime.now();
    if (t.difference(_rouverte).inSeconds < 1) return;
    _rouverte = t;
    hote
      ..dis('arriere')
      ..dis('avant', const {'retour': 0});
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test(
    "un canal par le pont, sur le vrai serveur : de la création à la fermeture, l'abonné sans un nom",
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 4)),
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final postes = <Poste>[];
      for (final nom in ['alice_c', 'bruno_c', 'chloe_c']) {
        final tel = await TelephoneEssai.allume(srv);
        addTearDown(tel.eteins);
        final p = await Poste.ouvre(srv, tel, nom);
        addTearDown(p.hote.ferme);
        postes.add(p);
      }
      final [a, b, c] = postes;
      Future<void> voit(bool Function() quoi, String nom, List<Poste> qui) => attend(() {
        if (quoi()) return true;
        for (final p in qui) {
          p.rouvre();
        }
        return false;
      }, nom);

      const nom = 'Club du col vert';
      final ik = (await a.fais('creer_canal', {'texte': nom, 'minuteur': 5}))['ik']! as String;
      await a.fais('lien_canal', {'ik': ik, 'oui': true});
      await attend(() => a.canal(ik)?['lien'] != null && a.canal(ik)?['en_cours'] == false, 'lien posé');
      final lien = a.canal(ik)!['lien']! as String;
      expect(lien.length, 22);

      expect(await b.refuse('ouvrir_canal', {'lien': 'pas un lien'}), 'absent');
      expect(await b.refuse('ouvrir_canal', {'lien': 'A' * 22}), 'absent');
      expect((await b.fais('ouvrir_canal', {'lien': lien}))['nom'], nom);
      for (final p in [b, c]) {
        await p.fais('entrer_canal', {'lien': lien});
        expect(p.canal(ik)!['entre'], isFalse);
      }
      await voit(() => a.demandes(ik).length == 2, 'demandes vues', [a]);
      final par = {for (final d in a.demandes(ik)) d['pseudo']: d['qui']};
      expect(par.keys, unorderedEquals(['bruno_c', 'chloe_c']));
      await a.fais('admettre_canal', {'ik': ik, 'qui': par['bruno_c'], 'oui': true});
      await a.fais('admettre_canal', {'ik': ik, 'qui': par['chloe_c'], 'oui': false});
      await voit(() => b.canal(ik)?['entre'] == true, 'entré', [b]);
      await attend(() => a.demandes(ik).isEmpty, 'demandes finies');

      // Publier, réagir, compter.
      await a.fais('regarder', {'ik': ik});
      await b.fais('regarder', {'ik': ik});
      await a.fais('ecrire', {'ik': ik, 'texte': 'Départ à huit heures', 'minuteur': 5});
      await voit(() => b.ligne(ik, 'Départ à huit heures') != null, 'publication lue', [b]);
      final l = b.ligne(ik, 'Départ à huit heures')!;
      expect((l['moi'], l['totaux'], l['fin'] != null), (false, null, true));
      await attend(() => a.ligne(ik, 'Départ à huit heures')!['etat'] == 'envoye', 'jamais « vu »');
      await b.fais('reagir', {'ik': ik, 'id': l['id'], 'texte': '👍'});
      await voit(() => '${a.ligne(ik, 'Départ à huit heures')!['totaux']}' == '[[👍, 1]]', 'réaction comptée', [a]);
      await a.fais('sonder', {
        'ik': ik, 'texte': 'Samedi ?', 'reponses': ['Oui', 'Non'], 'plusieurs': false, 'cache': false, //
        'duree': 3600000, 'minuteur': 5,
      });
      await voit(() => b.ligne(ik, 'Samedi ?') != null, 'sondage lu', [b]);
      await b.fais('voter', {
        'ik': ik,
        'id': b.ligne(ik, 'Samedi ?')!['id'],
        'choix': [0],
      });
      Object? voix(Poste p) => (p.ligne(ik, 'Samedi ?')!['sondage']! as Map)['voix'];
      // Les totaux partent une fois par minute au plus.
      await attend(
        () {
          a.rouvre();
          return '${voix(a)}' == '[1, 0]';
        },
        'vote compté',
        90,
      );
      await voit(() => '${voix(b)}' == '[1, 0]' && b.canal(ik)?['membres'] == 2, 'nombres chez l’abonné', [b]);

      // L'administrateur voit qui est là ; l'abonné, rien de plus qu'un nombre.
      await a.fais('membres_canal', {'ik': ik});
      await attend(() => a.canal(ik)!['liste'] != null, 'membres lus');
      final membres = {for (final m in a.canal(ik)!['liste']! as List) (m as Map)['pseudo']: m};
      expect(membres.keys, unorderedEquals(['alice_c', 'bruno_c']));
      expect((membres['alice_c']!['admin'], membres['alice_c']!['cle']), (true, l['auteur']));
      expect(membres['bruno_c']!['cle'], isNull);
      await a.fais('membres_canal');
      await attend(() => a.canal(ik)!['liste'] == null, 'membres rangés');
      await b.fais('membres_canal', {'ik': ik});
      final vu = b.canal(ik)!;
      expect((vu['membres'], vu['admin'], vu['liste'], vu['lien']), (2, false, null, null));
      expect(vu['demandes'], isEmpty);
      for (final x in ['alice_c', a.compte!['ik']! as String, 'chloe_c']) {
        expect(b.recu.toString().contains(x), isFalse, reason: "l'abonné a reçu $x");
      }

      // Nom, droits, départ, fin.
      await a.fais('renommer_groupe', {'ik': ik, 'texte': 'Club du lac'});
      await voit(() => b.canal(ik)?['nom'] == 'Club du lac', 'renommé', [b]);
      expect(await b.refuse('renommer_groupe', {'ik': ik, 'texte': 'Volé'}), 'refuse');
      expect(await a.refuse('quitter', {'ik': ik}), 'dernier');
      await a.fais('fermer_canal', {'ik': ik});
      expect(a.canal(ik), isNull);
      await voit(() => b.canal(ik) == null, 'fermé chez tous', [b]);

      for (final f in srv.donnees.listSync(recursive: true).whereType<File>()) {
        for (final x in [nom, 'Départ à huit heures', lien]) {
          expect(contient(f.readAsBytesSync(), utf8.encode(x)), isFalse, reason: '$x lisible : ${f.path}');
        }
      }
    },
  );

  test(
    'un groupe par son lien, sur le vrai serveur : posé, demandé, accepté, refusé, remplacé, coupé',
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 3)),
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final postes = <Poste>[];
      for (final nom in ['alice_l', 'bruno_l', 'chloe_l']) {
        final tel = await TelephoneEssai.allume(srv);
        addTearDown(tel.eteins);
        final p = await Poste.ouvre(srv, tel, nom);
        addTearDown(p.hote.ferme);
        postes.add(p);
      }
      final [a, b, c] = postes;
      Future<void> voit(bool Function() quoi, String nom, List<Poste> qui) => attend(() {
        if (quoi()) return true;
        for (final p in qui) {
          p.rouvre();
        }
        return false;
      }, nom);

      const nom = 'Randonnée du lundi';
      final ik = (await a.fais('creer_groupe', {'texte': nom}))['ik']! as String;
      await a.fais('lien_groupe', {'ik': ik, 'jours': 7, 'unique': false});
      List<Vue> liens(Poste p) => [for (final l in p.groupe(ik)?['liens'] as List? ?? const []) (l as Map).cast()];
      await attend(() => liens(a).isNotEmpty, 'lien posé');
      final lien = liens(a).single['lien']! as String;
      final heure = DateTime.now().millisecondsSinceEpoch ~/ 3600000;
      expect(lien.length, 22);
      expect(liens(a).single['fin'], anyOf(heure + 168, heure + 167));
      Map<String, Object> nomme(String l, String texte) => {'ik': ik, 'lien': l, 'texte': texte};
      await a.fais('nommer_lien', nomme(lien, '  Le  club '));
      await attend(() => liens(a).single['nom'] == 'Le club', 'nommé');
      expect(await a.refuse('nommer_lien', nomme(lien, 'a' * 41)), 'refuse');
      expect(await a.refuse('nommer_lien', nomme('A' * 22, 'Personne')), 'absent');

      expect(await b.refuse('ouvrir_groupe', {'lien': 'pas un lien'}), 'absent');
      expect(await b.refuse('ouvrir_groupe', {'lien': 'A' * 22}), 'absent');
      expect((await b.fais('ouvrir_groupe', {'lien': lien}))['nom'], nom);
      for (final p in [b, c]) {
        await p.fais('demander_groupe', {'lien': lien});
        expect(((p.compte!['entrees']! as List).single as Map)['nom'], nom);
      }
      List<Vue> demandes() => [for (final d in a.groupe(ik)!['demandes']! as List) (d as Map).cast()];
      await voit(() => demandes().length == 2, 'demandes vues', [a]);
      final par = {for (final d in demandes()) d['pseudo']: d['qui']};
      expect(par.keys, unorderedEquals(['bruno_l', 'chloe_l']));
      expect([for (final d in demandes()) d['par_lien']], ['Le club', 'Le club']);
      await a.fais('repondre_groupe', {'ik': ik, 'qui': par['bruno_l'], 'oui': true});
      await a.fais('repondre_groupe', {'ik': ik, 'qui': par['chloe_l'], 'oui': false});
      await voit(() => b.groupe(ik) != null, 'entré', [b]);
      await voit(() => (c.compte!['entrees']! as List).isEmpty, 'refusée', [c]);
      expect(demandes(), isEmpty);
      expect(c.groupe(ik), isNull);
      expect(await b.refuse('demander_groupe', {'lien': lien}), 'deja');

      // Bruno écrit à Alice sans l'ajouter ; elle répond sans l'ajouter, puis l'ajoute.
      final ikDeB = b.compte!['ik']! as String;
      await b.fais('ajouter_membre', {
        'groupe': ik,
        'ik': a.compte!['ik'],
        'message': 'Tu prends ta corde ?',
        'hors': true,
      });
      await a.fais('relever');
      final recue = (a.vue['demandes']! as List).single as Map;
      expect((recue['ik'], '${recue['groupes']}'), (ikDeB, '[$ik]'));
      await a.fais('repondre_demande', {'depot': recue['n']});
      Map<dynamic, dynamic>? ami(Poste p) => (p.compte!['contacts']! as List).firstOrNull as Map?;
      await voit(() => ami(a)?['ouverte'] == true && ami(b)?['ouverte'] == true, 'discussion ouverte', [a, b]);
      for (final p in [a, b]) {
        expect((ami(p)!['hors'], '${ami(p)!['groupes']}'), (true, '[$ik]'));
      }
      await a.fais('ajouter_contact', {'ik': ikDeB});
      await attend(() => ami(a)!['hors'] == false, 'ajouté');
      expect((ami(a)!['groupes'], ami(b)!['hors']), (null, true));

      // Un membre ne voit ni le lien ni les demandes, et ne change rien.
      final chezB = b.groupe(ik)!;
      expect(chezB['liens'], isEmpty);
      expect(chezB['demandes'], isEmpty);
      await b.refuse('lien_groupe', {'ik': ik, 'jours': 7, 'unique': false});
      await b.refuse('accord_groupe', {'ik': ik, 'oui': false});

      await a.fais('membres_invitent', {'ik': ik, 'oui': false});
      await a.fais('accord_groupe', {'ik': ik, 'oui': false});
      await attend(
        () =>
            '${[
              for (final x in ['membres_invitent', 'accord']) b.groupe(ik)![x],
            ]}' ==
            '[false, false]',
        'réglages reçus',
      );
      final neuf = (await a.fais('lien_groupe', {'ik': ik, 'jours': 7, 'unique': true}))['lien']! as String;
      await attend(() => liens(a).length == 2, 'autre lien');
      expect((liens(a).last['lien'], liens(a).last['unique'], liens(a).last['nom']), (neuf, true, null));
      // Un autre administrateur voit les liens sans leur nom, et peut en supprimer un.
      await a.fais('nommer', {'ik': ik, 'qui': ikDeB, 'oui': true});
      await attend(() => liens(b).length == 2, 'chez un autre administrateur');
      expect([for (final l in liens(b)) l['nom']], [null, null]);
      await b.fais('couper_groupe', {'ik': ik, 'lien': lien});
      await attend(() => [a, b].every((p) => liens(p).length == 1), 'lien supprimé');
      expect(liens(a).single['lien'], neuf);
      Future<String> ouvre(String l) async {
        await Future<void>.delayed(const Duration(milliseconds: 500));
        return c.refuse('ouvrir_groupe', {'lien': l});
      }

      while (await ouvre(neuf) != 'rien') {}
      expect(await ouvre(lien), 'absent');
      await a.fais('couper_groupe', {'ik': ik, 'lien': neuf});
      await attend(() => liens(a).isEmpty, 'lien coupé');
      while (await ouvre(neuf) != 'absent') {}
    },
  );
}
