import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/moteur.dart' show Action;
import 'package:shhgone/hote/source_moteur.dart';
import 'package:shhgone/modele/modele.dart';
import 'package:shhgone/modele/reglages.dart';
import 'package:shhgone/modele/source.dart';

import 'banc.dart';

/// Fait sans réseau, app tuée, réseau revenu : chaque geste se retrouve chez le vrai serveur et chez les autres.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sauf = [serveurBinaire, pont, telephoneBinaire].contains(null) ? 'make test-hotes' : false;
  late Serveur srv;
  final tels = <SourceMoteur, TelephoneEssai>{};

  Future<SourceMoteur> ouvre(TelephoneEssai t) async {
    final s = await ouvreEssai(site: srv.site, plateforme: t, medias: MediasEssai(), bibliotheque: pont, essais: true);
    tels[s] = t;
    return s;
  }

  Future<SourceMoteur> cree(String nom) async {
    final t = await TelephoneEssai.allume(srv);
    addTearDown(t.eteins);
    final s = await ouvre(t);
    expect(await s.compteLibre(nom), isTrue);
    await s.creeCompte(nom);
    await s.clefGardee();
    await attend(() => s.porte == Porte.ouverte && s.moi.compte == nom && s.moi.id.length == 43, 'compte $nom');
    return s;
  }

  Future<SourceMoteur> relance(SourceMoteur s) async {
    await s.ferme();
    final n = await ouvre(tels[s]!);
    await attend(() => n.porte == Porte.verrouillee, 'relancée');
    expect(await n.entre(), Connexion.ouverte);
    return n;
  }

  Future<void> demande(SourceMoteur de, SourceMoteur vers) async {
    while (await de.ajoute(vers.moi.compte) == Ajout.absent) {
      await Future<void>.delayed(const Duration(milliseconds: 200));
    }
    vers.releve();
    await attend(() => vers.demandes.any((d) => d.personne.id == de.moi.id), 'demande');
  }

  /// Retour au premier plan, une fois par seconde au plus : l'app relit ses canaux.
  var vue = DateTime(0);
  void rouvre(SourceMoteur s) {
    if (DateTime.now().difference(vue).inSeconds < 1) return;
    vue = DateTime.now();
    s.rouvre();
  }

  List<String> textes(SourceMoteur s, String ik) => [
    for (final m in s.messages(ik))
      if (m.contenu case Texte(:final texte)) texte,
  ];

  test('rien de fait sans réseau ne se perd', skip: sauf, timeout: const Timeout(Duration(minutes: 8)), () async {
    srv = await Serveur.lance(moments: true);
    addTearDown(srv.ferme);
    var a = await cree('alice_h');
    final [b, c, d, e, f, g] = [
      for (final n in ['bruno_h', 'chloe_h', 'denis_h', 'emma_h', 'farid_h', 'gaelle_h']) await cree(n),
    ];
    for (final s in [b, c, d, e, f, g]) {
      addTearDown(s.ferme);
    }
    final ia = a.moi.id, ib = b.moi.id, ic = c.moi.id, id = d.moi.id, ie = e.moi.id, ig = g.moi.id;
    await amis(a, b);
    await amis(a, c);
    await amis(a, g);
    await a.auMoteur('bloquer', {'ik': ig});
    await attend(() => a.bloques.length == 1, 'bloquée');
    await a.ecris(ib, const Texte('avant'));
    await a.ecris(ib, const Texte('en trop'));
    await attend(() => textes(b, ia).length == 2, 'chez B');

    final photo = Photo(photoSituee.readAsBytesSync());
    Future<Publication> publie(SourceMoteur s) =>
        s.partageMoment(photo, legende: '', instant: false, modifie: false, public: true);
    expect(await publie(a), Publication.faite);
    expect(await publie(b), Publication.faite);
    final vieux = a.mesMoments.single.id;
    a.chercheMoments(ib);
    await attend(() => a.momentsPublics(ib).isNotEmpty, 'Moment de B');

    final groupe = (await a.creeGroupe('Groupe', {ib}))!;
    await attend(() => b.demandes.isNotEmpty, 'invitation');
    b.repondsDemande(b.demandes.single, accepte: true);
    await attend(() => [a, b].every((s) => s.discussion(groupe)?.membres.length == 2), 'groupe');
    final canal = (await a.auMoteur('creer_canal', {'texte': 'Canal', 'minuteur': 3}))['ik']! as String;
    Action fiche(SourceMoteur s) => s.canal(canal)!;
    await a.auMoteur('lien_canal', {'ik': canal, 'oui': true});
    await attend(() => fiche(a)['lien'] != null && fiche(a)['en_cours'] == false, 'lien');
    await b.auMoteur('entrer_canal', {'lien': fiche(a)['lien']});
    await attend(() {
      rouvre(a);
      return (fiche(a)['demandes']! as List).isNotEmpty;
    }, 'demande d’entrée');
    final entrant = ((fiche(a)['demandes']! as List).single as Action)['qui'];
    await demande(d, a);
    await demande(e, a);
    // L'ouverture sans réseau demande la passkey déjà lue une fois.
    await a.prouve();

    await srv.tue();
    srv.coupe();
    final dites = <Suite>[];
    a.suite = dites.add;
    Demande de(String ik) => a.demandes.firstWhere((x) => x.personne.id == ik);
    a.repondsDemande(de(id), accepte: true);
    a.repondsDemande(de(ie), accepte: false);
    await attend(() => a.demandes.isEmpty, 'tranchées ici tout de suite');
    await attend(() => dites.contains(Suite.gardee), 'dit gardé');
    expect(dites, isNot(contains(Suite.ratee)));
    await a.auMoteur('admettre_canal', {'ik': canal, 'qui': entrant, 'oui': true});
    expect(await a.signaleMoment(ib, a.momentsPublics(ib).single.id, Moment.enfant), isTrue);
    expect(await publie(a), Publication.gardee);
    expect(await a.effaceMoment(vieux), isTrue);

    a = await relance(a);
    await attend(() => a.discussions.any((x) => x.id == ib), 'ouverte sans réseau');
    await attend(() => textes(a, ib).length == 2, 'fil relu');
    a.renommeGroupe(groupe, 'Groupe renommé');
    expect(await a.bloque(ic), isTrue);
    a.debloque(ig);
    expect(await a.ajoute('farid_h'), Ajout.gardee);
    expect(await a.ajoute('personne_h'), Ajout.gardee);
    final r = a.reglages;
    a.regle(r.avec(choix: {...r.choix, Choix.delai: 2, Choix.demandes: 1}, bascules: {...r.bascules, Cle.vu: false}));
    String message(String texte) => a.messages(ib).firstWhere((m) => enMots(m.contenu) == texte).id;
    await a.ecris(ib, const Texte('sans réseau'));
    a.modifie(ib, message('avant'), 'modifié');
    a.reagis(ib, message('avant'), '👍');
    a.efface(ib, message('en trop'), partout: true);
    await Future<void>.delayed(const Duration(seconds: 4));
    void ici() {
      expect(a.bloques.map((x) => x.$1.id), contains(ic));
      expect((a.reglages.rang(Choix.delai), a.reglages.rang(Choix.demandes)), (2, 1));
      expect(a.reglages.actif(Cle.vu), isFalse);
    }

    ici();
    final disque = Uint8List.fromList([
      for (final f in tels[a]!.dossier.listSync(recursive: true))
        if (f is File) ...f.readAsBytesSync(),
    ]);
    for (final x in [
      'personne_h',
      'farid_h',
      'Groupe renommé',
      'sans réseau',
      'renommer_groupe',
      'signaler_moment',
      ic,
    ]) {
      for (final o in aiguilles(x)) {
        expect(contient(disque, o), isFalse, reason: '$x lisible : ${latin1.decode(o)}');
      }
    }
    a = await relance(a);
    addTearDown(() => a.ferme());
    await attend(() => a.discussions.any((x) => x.id == ib), 'relue');
    ici();
    a.suite = (dites..clear()).add;

    await srv.relance();
    a.reseauRevenu();
    await attend(() => d.contacts.any((p) => p.id == ia) && a.contacts.any((p) => p.id == id), 'D accepté', 90);
    await attend(() => textes(b, ia).toSet().containsAll({'modifié', 'sans réseau'}), 'messages');
    await attend(() => !textes(b, ia).contains('en trop'), 'effacé chez B');
    await attend(() => b.messages(ia).any((m) => m.reactions.isNotEmpty), 'réaction');
    await attend(() => b.discussion(groupe)?.nom == 'Groupe renommé', 'groupe renommé');
    await attend(() {
      rouvre(b);
      return fiche(b)['entre'] == true;
    }, 'entré au canal');
    f.releve();
    await attend(() => f.demandes.any((x) => x.personne.id == ia), 'demande chez F', 90);
    await attend(() => dites.contains(Suite.refusee), 'compte introuvable : dit');
    await attend(() => a.bloques.length == 1 && a.bloques.single.$1.id == ic, 'bloqués');
    await attend(() => c.messages(ia).isEmpty, 'boîte fermée chez C');
    // Devenue introuvable, elle ne montre plus ses Moments à personne : les siens se lisent chez elle.
    final miens = (await a.auMoteur('mes_moments'))['l']! as List;
    expect([for (final x in miens) (x as Action)['m']], [isNot(vieux)], reason: "un seul publié, l'ancien supprimé");
    b.chercheMoments(ib);
    await attend(() => b.mesMoments.singleOrNull?.etat == EtatMoment.masque, 'signalé');
    ici();
    expect(textes(b, ia).where((x) => x == 'sans réseau'), hasLength(1), reason: 'parti une fois');
    expect(f.demandes.where((x) => x.personne.id == ia), hasLength(1));
    expect(a.demandes, isEmpty);
    expect(e.contacts, isEmpty);

    // Le coffre les a : un autre démarrage les relit du serveur.
    a = await relance(a);
    await attend(() => a.contacts.any((p) => p.id == id), 'relancée en ligne');
    ici();
  });

  test('compte supprimé sans réseau', skip: sauf, timeout: const Timeout(Duration(minutes: 4)), () async {
    srv = await Serveur.lance();
    addTearDown(srv.ferme);
    var a = await cree('alice_i');
    final b = await cree('bruno_i');
    addTearDown(b.ferme);
    await amis(a, b);
    await a.ecris(b.moi.id, const Texte('un'));
    await attend(() => textes(b, a.moi.id).isNotEmpty, 'chez B');
    final ia = a.moi.id;
    await a.prouve();
    await srv.tue();
    srv.coupe();
    expect(await a.supprimeCompte(), isTrue);
    expect(a.porte, Porte.ouverte);
    a = await relance(a);
    addTearDown(() => a.ferme());

    // Passkey refusée : le compte reste.
    tels[a]!.refuse = true;
    await srv.relance();
    a.reseauRevenu();
    final gestes = tels[a]!.gestes;
    await attend(() => tels[a]!.gestes > gestes, 'passkey demandée');
    await Future<void>.delayed(const Duration(seconds: 1));
    expect(a.porte, Porte.ouverte);
    tels[a]!.refuse = false;

    await srv.tue();
    srv.coupe();
    expect(await a.supprimeCompte(), isTrue);
    await srv.relance();
    a.reseauRevenu();
    await attend(() => a.porte == Porte.bienvenue, 'supprimé', 90);
    await attend(() => textes(b, ia).isEmpty, 'effacé chez B');
  });
}
