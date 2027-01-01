import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/hote.dart';
import 'package:shhgone/hote/moteur.dart';

import 'banc.dart';

class Bout {
  Bout(this.tel, this.srv);
  final TelephoneEssai tel;
  final Serveur srv;
  late Hote h;
  Action vue = {};
  final fils = <String, List<Action>>{};
  final regardees = <String>{};
  final _change = StreamController<void>.broadcast();

  Future<void> ouvre() async {
    vue = {};
    fils.clear();
    h = await Hote.lance(
      site: srv.site,
      plateforme: tel,
      bibliotheque: pont,
      vue: (a) {
        if (a['a'] == 'vue') {
          vue = a;
          if (a['porte'] != 'ouverte') regardees.clear();
          for (final d in a['porte'] == 'ouverte' ? liste('discussions') : const <Action>[]) {
            if (regardees.add(d['ik']! as String)) h.demande('regarder', {'ik': d['ik']}).ignore();
          }
        }
        if (a['a'] == 'fil') {
          final ik = a['ik']! as String, l = (a['lignes']! as List).cast<Action>();
          final f = {
            if (a['tout'] != true)
              for (final x in fils[ik] ?? const <Action>[]) x['id']: x,
            for (final x in l) x['id']: x,
          };
          (a['otees']! as List).forEach(f.remove);
          fils[ik] = [...f.values];
        }
        _change.add(null);
      },
    );
    await attend(() => vue.isNotEmpty);
  }

  Future<void> attend(bool Function() f, {int s = 30}) async {
    final fin = DateTime.now().add(Duration(seconds: s));
    while (!f()) {
      if (DateTime.now().isAfter(fin)) fail('attente vaine : $vue $fils');
      await _change.stream.first.timeout(const Duration(milliseconds: 200), onTimeout: () {});
    }
  }

  Future<String> inscris(String nom) async {
    expect(await h.demande('libre', {'pseudo': nom}), {'libre': true});
    final cle = (await h.demande('creer'))['cle']! as String;
    await h.demande('gardee');
    return cle;
  }

  Action get compte => vue['compte']! as Action;
  List<Action> liste(String k) => ((k == 'demandes' ? vue : compte)[k]! as List).cast();
  List<String> textes(String ik) => [for (final l in fils[ik] ?? <Action>[]) l['texte']! as String];
}

Matcher refus(String mot) => throwsA(isA<Refus>().having((r) => r.mot, 'mot', mot));

void main() {
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;

  test(
    'deux téléphones conversent par le vrai serveur',
    skip: sauf,
    timeout: const Timeout(Duration(minutes: 3)),
    () async {
      final srv = await Serveur.lance();
      addTearDown(srv.ferme);
      final a = Bout(await TelephoneEssai.allume(srv), srv), b = Bout(await TelephoneEssai.allume(srv), srv);
      addTearDown(a.tel.eteins);
      addTearDown(b.tel.eteins);
      await Future.wait([a.ouvre(), b.ouvre()]);
      expect(a.vue['porte'], 'bienvenue');
      await b.inscris('bruno_x');
      final cle = await a.inscris('alice_x');
      await Future.wait([a.attend(() => a.vue['porte'] == 'ouverte'), b.attend(() => b.vue['porte'] == 'ouverte')]);
      await a.attend(() => a.compte['pseudo'] == 'alice_x' && a.compte['statut'] == 'ouverte');

      // Un nom que personne n'a.
      await expectLater(a.h.demande('ajouter', {'pseudo': 'personne_x'}), refus('absent'));

      // Demande, puis accord.
      const bonjour = "Bonjour Bruno, c'est Alice du marché";
      // Un compte neuf entre dans l'annuaire un instant après sa création.
      for (var essais = 50; ; essais--) {
        try {
          await a.h.demande('ajouter', {'pseudo': 'bruno_x', 'message': bonjour});
          break;
        } on Refus catch (e) {
          if (e.mot != 'absent' || essais == 0) rethrow;
          await Future<void>.delayed(const Duration(milliseconds: 200));
        }
      }
      await b.h.demande('relever');
      await b.attend(() => b.liste('demandes').isNotEmpty);
      final d = b.liste('demandes').single;
      expect((d['pseudo'], d['message']), ('alice_x', bonjour));
      expect(a.compte['attendues'], [b.compte['ik']]);
      await b.h.demande('accepter', {'depot': d['n']});
      final ikA = a.compte['ik']! as String, ikB = b.compte['ik']! as String;
      await a.attend(() => a.liste('contacts').any((c) => c['ik'] == ikB && c['ouverte'] == true));
      await b.attend(() => b.liste('contacts').any((c) => c['ik'] == ikA && c['ouverte'] == true));
      expect(a.liste('contacts').single['pseudo'], 'bruno_x');
      await b.attend(() => b.liste('demandes').isEmpty);

      // Écrire, recevoir, vu.
      const un = 'Rendez-vous devant la fontaine à midi', deux = "Entendu, à tout à l'heure alors";
      await a.h.demande('ecrire', {'ik': ikB, 'texte': un, 'minuteur': 3});
      await b.attend(() => b.textes(ikA).contains(un));
      await a.attend(() => a.fils[ikB]!.single['etat'] == 'envoye');
      final m = b.fils[ikA]!.single;
      expect((m['moi'], m['non_lu']), (false, true));
      expect(b.liste('discussions').single['non_lus'], 1);
      await b.h.demande('lus', {
        'ik': ikA,
        'ids': [m['id']],
      });
      await a.attend(() => a.fils[ikB]!.single['etat'] == 'vu' && a.fils[ikB]!.single['fin'] != null);

      // Répondre, réagir, modifier, effacer chez les deux.
      await b.h.demande('ecrire', {'ik': ikA, 'texte': deux, 'minuteur': 3, 'id': m['id']});
      await a.attend(() => a.textes(ikB).contains(deux));
      final r = a.fils[ikB]!.last;
      expect(r['cite'], [true, un, null]);
      await a.h.demande('reagir', {'ik': ikB, 'id': r['id'], 'texte': '👍'});
      await b.attend(() => b.fils[ikA]!.last['sa'] == '👍');
      const corrige = 'Entendu, mais plutôt à treize heures';
      await b.h.demande('modifier', {'ik': ikA, 'id': r['id'], 'texte': corrige});
      await a.attend(() => a.textes(ikB).contains(corrige) && a.fils[ikB]!.last['modifie'] == true);
      await b.h.demande('effacer', {'ik': ikA, 'id': r['id'], 'oui': true});
      await a.attend(() => !a.textes(ikB).contains(corrige));
      expect(a.textes(ikB), [un]);

      // « Dès lu » : parti 30 s après la lecture, des deux côtés.
      const bref = 'Le code de la porte est 4817';
      await a.h.demande('ecrire', {'ik': ikB, 'texte': bref, 'minuteur': 1});
      await b.attend(() => b.textes(ikA).contains(bref));
      await b.h.demande('lus', {
        'ik': ikA,
        'ids': [b.fils[ikA]!.last['id']],
      });
      final lu = DateTime.now();
      await a.attend(() => a.fils[ikB]!.last['etat'] == 'vu');

      // App fermée pendant que l'autre écrit, puis rouverte par la passkey.
      await a.h.ferme();
      const trois = 'Écrit pendant que le téléphone est fermé';
      await b.h.demande('ecrire', {'ik': ikA, 'texte': trois, 'minuteur': 3});
      await a.ouvre();
      expect((a.vue['porte'], a.vue['connu'], a.vue['compte']), ('verrouillee', 'alice_x', null));
      expect(a.fils, isEmpty);
      a.tel.refuse = true;
      await expectLater(a.h.demande('entrer'), refus('abandon'));
      a.tel.refuse = false;
      await a.h.demande('entrer');
      await a.attend(() => a.textes(ikB).contains(trois) && a.textes(ikB).contains(un));

      // Le réseau tombe, le serveur aussi ; ce qui est écrit part à son retour, une fois.
      await srv.tue();
      srv.coupe();
      // Rouverte sans réseau, clé du contenu oubliée comme après 24 h : la passkey suffit, et tout se lit.
      await a.h.ferme();
      expect(a.tel.trousseau.remove('contenu'), isNotNull);
      await a.ouvre();
      await a.h.demande('entrer');
      await a.attend(() => a.textes(ikB).contains(trois));
      const quatre = 'Écrit sans réseau';
      await a.h.demande('ecrire', {'ik': ikB, 'texte': quatre, 'minuteur': 3});
      await a.attend(() => a.fils[ikB]!.last['etat'] == 'attente');
      await srv.relance();
      a.h.dis('reseau');
      b.h.dis('reseau');
      await b.attend(() => b.textes(ikA).contains(quatre));
      await a.attend(() => a.fils[ikB]!.last['etat'] == 'envoye');
      expect(b.textes(ikA).where((x) => x == quatre), hasLength(1));

      // Une photo de plusieurs segments ; l'original de la personne n'est qu'un fichier choisi.
      const repere = 'contenu-repere-de-la-photo-', nomPhoto = 'plage-de-juillet.jpg';
      final photo = utf8.encode(repere * 200000),
          choisie = File('${a.tel.dossier.parent.path}/shh-choisie-$pid')..writeAsBytesSync(photo);
      addTearDown(choisie.deleteSync);
      final envoi = {'ik': ikB, 'chemin': choisie.path, 'nom': nomPhoto, 'mime': 'image/jpeg', 'sorte': 'image'};
      // Le fichier n'est pas celui annoncé : rien ne part, rien ne reste.
      await expectLater(
        a.h.demande('joindre', {...envoi, 'taille': photo.length + 1, 'minuteur': 3}),
        refus('stockage'),
      );
      int restes(Bout x) {
        final d = Directory('${x.tel.dossier.path}/pieces');
        return d.existsSync() ? d.listSync().length : 0;
      }

      expect(restes(a), 0);
      await a.h.demande('joindre', {...envoi, 'taille': photo.length, 'minuteur': 3});
      Action piece(Bout x, String ik) => (x.fils[ik]!.last['piece'] as Action?) ?? const {};
      await b.attend(() => piece(b, ikA)['etat'] == 'propose');
      final idPhoto = b.fils[ikA]!.last['id'];
      expect((piece(b, ikA)['sorte'], piece(b, ikA)['taille']), ('image', photo.length));
      await expectLater(b.h.demande('piece', {'ik': ikA, 'id': idPhoto}), refus('absent'));
      await b.h.demande('telecharger', {'ik': ikA, 'id': idPhoto, 'oui': true});
      await b.attend(() => piece(b, ikA)['etat'] == 'ici');
      expect((await b.h.demande('piece', {'ik': ikA, 'id': idPhoto}))['octets'], photo);
      expect((restes(a), restes(b)), (1, 1));

      await a.attend(() => !a.textes(ikB).contains(bref), s: 40);
      expect(DateTime.now().difference(lu).inSeconds, greaterThanOrEqualTo(28));
      await b.attend(() => !b.textes(ikA).contains(bref), s: 10);

      // Ni le serveur, ni le réseau, ni le disque des téléphones ne montrent un mot.
      await Future<void>.delayed(const Duration(seconds: 6));
      List<int> dossier(Directory d) => [
        for (final f in d.listSync(recursive: true).whereType<File>()) ...f.readAsBytesSync(),
      ];
      final lieux = {
        'réseau': srv.passe,
        'serveur': dossier(srv.donnees),
        'téléphone A': dossier(a.tel.dossier),
        'téléphone B': dossier(b.tel.dossier),
      };
      for (final MapEntry(:key, :value) in lieux.entries) {
        expect(value.length, greaterThan(1000), reason: key);
      }
      expect(contient(srv.passe, '/api/account/'.codeUnits), isTrue, reason: 'témoin : le relais voit les requêtes');
      final temoin = [
        0,
        ...base64Url.encode([7, ...utf8.encode(un)]).codeUnits,
      ];
      expect(aiguilles(un).any((x) => contient(temoin, x)), isTrue, reason: 'témoin : la fouille trouve en base64');
      for (final MapEntry(:key, :value) in lieux.entries) {
        for (final s in [bonjour, un, deux, corrige, bref, trois, quatre, repere, nomPhoto]) {
          for (final x in aiguilles(s)) {
            expect(contient(value, x), isFalse, reason: '« $s » lisible : $key');
          }
        }
        for (final t in [a.tel, b.tel]) {
          for (final k in t.trousseau.values) {
            expect(contient(value, k), isFalse, reason: 'clé du trousseau : $key');
          }
        }
      }

      // Effacée pour les deux, elle quitte les deux téléphones.
      await a.h.demande('effacer', {'ik': ikB, 'id': idPhoto, 'oui': true});
      await a.attend(() => restes(a) == 0);
      await b.attend(() => restes(b) == 0);

      bool bouclier(String e) => b.liste('contacts').single[e] == true;
      await b.h.demande('reconnaitre', {'ik': ikA});
      await b.attend(() => bouclier('reconnue'));

      // Nouveau téléphone, sans la passkey : la clé de récupération, puis le code de l'ancien.
      final c = Bout(await TelephoneEssai.allume(srv), srv);
      addTearDown(c.tel.eteins);
      await c.ouvre();
      await expectLater(c.h.demande('cle', {'cle': 'AAAA-${cle.substring(5)}'}), refus('refuse'));
      await expectLater(c.h.demande('cle', {'cle': cle}), refus('code'));
      await expectLater(c.h.demande('code', {'code': '00000000'}), refus('refuse'));
      expect(c.vue['porte'], 'bienvenue');
      await a.h.demande('prouver');
      final code = (await a.h.demande('code_telephone'))['code']! as String;
      await c.h.demande('code', {'code': code});
      await c.attend(() => c.vue['porte'] == 'ouverte' && c.compte['pseudo'] == 'alice_x');
      await c.attend(() => c.liste('contacts').any((x) => x['pseudo'] == 'bruno_x'));
      await c.attend(() => c.tel.gestes > 0);

      // Chez l'autre, le bouclier tombe dès le premier message du nouveau téléphone ; reconnu de nouveau, il revient.
      await c.attend(() => c.liste('contacts').single['ouverte'] == true);
      await c.h.demande('ecrire', {'ik': ikB, 'texte': 'Nouveau téléphone', 'minuteur': 3});
      await b.attend(() => b.textes(ikA).contains('Nouveau téléphone'));
      await b.attend(() => bouclier('a_revoir'));
      expect(bouclier('reconnue'), isFalse);
      await b.h.demande('reconnaitre', {'ik': ikA});
      await b.attend(() => bouclier('reconnue') && !bouclier('a_revoir'));

      // L'ancien téléphone reçoit l'ordre d'effacer ; « Se déconnecter » garde le contenu, sans aucune clé (D42-161).
      await a.attend(() => a.vue['porte'] == 'bienvenue', s: 60);
      await c.h.demande('deconnecter');
      for (final x in [a, c]) {
        expect((x.vue['porte'], x.vue['connu']), ('bienvenue', null));
        await x.attend(() => x.tel.trousseau.isEmpty);
        await x.h.ferme();
        expect(surDisque(x.tel.dossier).length, x == a ? 9 : greaterThan(1000));
      }
      await b.h.ferme();
    },
  );
}
