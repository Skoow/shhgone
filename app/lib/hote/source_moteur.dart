import 'dart:async';
import 'dart:io' show Directory, File, FileSystemException;
import 'dart:isolate';
import 'dart:math';
import 'dart:typed_data' show BytesBuilder;
import 'dart:ui' show ImageDescriptor, ImmutableBuffer;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter/widgets.dart' hide Action;

import '../commun/qr.dart';
import '../modele/camera.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart' show Accord, Acces, Bannissement, Fonction, Suite;
import '../modele/sursis.dart';
import '../theme/couleurs.dart';
import 'appels.dart';
import 'camera.dart';
import 'hote.dart';
import 'local.dart';
import 'lecteur.dart';
import 'medias.dart';
import 'moteur.dart' show Action, horloge;
import 'plateforme.dart';
import 'sans_moteur.dart';
import 'pieces.dart';
import 'traces.dart';

/// Vient d'un autre téléphone : une image illisible, ou si grande qu'elle épuiserait la mémoire une fois
/// dépliée, ne se montre pas. Seul son en-tête est lu. L'app n'envoie rien de plus grand.
Future<bool> montrable(Uint8List photo, {bool vignette = false}) async {
  final pixelsMax = vignette ? 1000000 : 5000000;
  final b = await ImmutableBuffer.fromUint8List(photo);
  try {
    final d = await ImageDescriptor.encoded(b);
    final ok = d.width * d.height <= pixelsMax;
    d.dispose();
    return ok;
  } on Exception {
    return false;
  } finally {
    b.dispose();
  }
}

typedef Lance = Future<Hote> Function({
  required Uri site,
  required Plateforme plateforme,
  required void Function(Action) vue,
  Future<void> Function(Action, Uint8List)? telecharge,
  Lecture? lis,
  String? bibliotheque,
});

/// Le vrai compte, par le vrai moteur. Chaque vue du moteur remplace la précédente ; un geste est une
/// demande, et l'écran ne change que quand le moteur l'a faite.
class SourceMoteur extends SansMoteur {
  SourceMoteur._(this._site, this._medias, this._essais, this._media, this._clePro);
  final Uri _site;
  final Medias _medias;

  /// Ce qui marche mais reste fermé au public : seuls les essais l'ouvrent.
  final bool _essais;

  /// Rien : pas d'appel sur ce téléphone, ni à l'écran ni au micro.
  final MediaAppel? _media;

  /// Clé publique du propriétaire, qui seul lit une contestation. Rien : on ne conteste pas encore.
  final Uint8List? _clePro;

  @override
  late final Set<Fonction> branchees = {
    Fonction.verification,
    Fonction.codeQr,
    Fonction.coupeLien,
    Fonction.cachees,
    Fonction.notes,
    Fonction.rangeNotes,
    Fonction.gardeEpingle,
    if (_essais) ...[
      Fonction.groupes,
      Fonction.lienGroupe,
      Fonction.horsContacts,
      Fonction.sondages,
      Fonction.photos,
      Fonction.camera,
      Fonction.videos,
      Fonction.vocaux,
      Fonction.documents,
      Fonction.identites,
      if (_media != null) Fonction.appels,
      Fonction.momentsPublics,
      if (_clePro != null) Fonction.contesteMoment,
    ],
  };

  /// Prête quand l'app sait quelle porte montrer.
  static Future<SourceMoteur> ouvre({
    required Uri site,
    required Plateforme plateforme,
    String? bibliotheque,
    Medias medias = const MediasNatifs(),
    MediaAppel? appels,
    Uint8List? cleContestation,
    bool essais = false,
    @visibleForTesting Lance? lance,
  }) async {
    final s = SourceMoteur._(site, medias, essais, essais ? appels : null, cleContestation);
    s._hote = await (lance ?? Hote.lance)(
      site: site,
      plateforme: plateforme,
      bibliotheque: bibliotheque,
      vue: s._recois,
      telecharge: s._recoisGros,
      lis: s._lisChoisi,
    );
    s._media?.entend = s._dit;
    await s._prete.future;
    s._vie = AppLifecycleListener(
      onHide: () {
        s.pauseVocal(true);
        s._voile(true);
        s._sursis.presse();
        s._garde();
        s._hote.dis('arriere');
      },
      onShow: () {
        s._voile(true);
        s._hote.dis('avant', {'retour': ++s._retours});
        s._sursis.presse();
      },
    );
    return s;
  }

  @override
  var horsReseau = false;
  @override
  bool get sansCompte => _compte['seul'] == true;
  @override
  bool get sessionFinie => _compte['session_finie'] == true;

  var _voilee = false, _retours = 0;
  @override
  bool get voilee => _voilee;
  void _voile(bool oui) {
    _voilee = oui;
    notifyListeners();
  }

  late final Hote _hote;
  late final AppLifecycleListener _vie;
  final _prete = Completer<void>();
  Timer? _aGarder;

  /// Ce que dit le moteur ; vide, porte fermée.
  Action _compte = const {};
  var _local = Local();
  var _communs = Communs(), _communsAGarder = false;

  /// L'identité montrée, '' pour la première : chaque demande la nomme, elle a pu changer depuis.
  var _soi = '';
  Action _identites = const {};
  var _gens = <String, Personne>{};
  var _demandes = <Demande, int>{};

  /// Membres de mes groupes qui ne sont pas des contacts.
  var _membres = <String, Personne>{};

  /// Invitations dans un groupe, et candidats à l'entrée d'un groupe : la discussion et le message à qui répondre.
  var _invitations = <Demande, (String, String)>{}, _candidats = <Demande, (String, String)>{};

  /// Arrivées par un lien : le groupe, et le numéro de la demande.
  var _arrivees = <Demande, (String, String)>{};

  /// Par membre d'un groupe commun qui m'écrit le premier : la demande à qui répondre.
  var _ecrivent = <String, int>{};

  /// Le premier message d'une discussion, des deux côtés : il voyage avec la demande, le moteur ne le garde pas.
  /// Verrouillée, l'app l'oublie.
  final _premiers = <String, Message>{};
  var _discussions = <Discussion>[];

  /// Par message, dans l'ordre : les derniers des discussions regardées.
  final _lignes = <String, Map<String, Action>>{};

  /// Discussions dont il y a des messages plus anciens.
  final _remontent = <String>{};
  final _messages = <String, List<Message>>{}, _demandees = <String>{};
  int? _ecart;

  /// Photos des groupes, par empreinte ; rien : en route.
  final _photosGroupes = <String, Uint8List?>{};

  /// Un groupe sans message se range à l'heure où il est apparu.
  final _apparus = <String, DateTime>{};

  /// Photos ouvertes, par message ; rien : en route.
  final _photos = <String, Uint8List?>{};

  Future<void> ferme() async {
    _garde();
    _sursis.vide();
    _finPremier?.cancel();
    _vie.dispose();
    await _hote.ferme();
  }

  // ------------------------------------------------------------ vues

  void _recois(Action a) {
    switch (a['a']) {
      case 'perdues':
        clesPerdues = true;
      case 'devant':
        if (a['retour'] == _retours) _voile(false);
        return;
      case 'jeter':
        unawaited(_jette(a['piece']! as String));
        return;
      case 'reseau':
        horsReseau = a['oui'] == false;
      case 'refuse':
        _dis(Suite.refusee);
      case 'confirmer_suppression':
        unawaited(_confirmeSuppression());
        return;
      case 'heure':
        _ecart = a['ecart']! as int;
      case 'media':
        _ordres = _ordres.then((_) => _media?.fais(a)).then((_) {}, onError: (_) {});
        return;
      case 'manques' when _media != null:
        for (final x in _liste(a['l'])) {
          _carnet.manque(x['ik']! as String, _date(x['heure']! as int), maintenant, video: x['video'] == true);
        }
        _noteAppels();
      case 'fil':
        final ik = a['ik']! as String;
        final l = a['tout'] == true ? _lignes[ik] = {} : _lignes[ik] ??= {};
        for (final x in _liste(a['lignes'])) {
          l[x['id']! as String] = x;
        }
        (a['otees']! as List).forEach(l.remove);
        a['reste'] == true ? _remontent.add(ik) : _remontent.remove(ik);
        _messages.remove(ik);
        _oublie();
        _ecrisDocuments(ik);
      case 'vue':
        _lisVue(a);
        if (!_prete.isCompleted) _prete.complete();
    }
    notifyListeners();
  }

  static List<Action> _liste(Object? l) => (l! as List).cast();

  void _lisVue(Action v) {
    final avant = porte;
    _porte = Porte.values.byName(v['porte']! as String);
    final nom = v['connu'] as String?;
    _connu = nom == null || nom.isEmpty ? null : Personne(id: 'moi', nom: nom, compte: nom);
    final b = v['banni'] as Action?;
    banni = b == null
        ? null
        : (motif: _motifs[(b['motif']! as int) - 1], fin: DateTime.tryParse(b['efface'] as String? ?? ''));
    _finBanni?.cancel();
    // Seulement le jour venu sous nos yeux : un serveur piraté qui daterait d'hier ne déconnecte personne.
    if (banni?.fin?.difference(maintenant) case final d? when _porte != Porte.bienvenue && !d.isNegative) {
      _finBanni = Timer(d, deconnecte);
    }
    if (_porte != Porte.ouverte) {
      _aGarder?.cancel();
      _aGarder = null;
      _communsAGarder = false;
      _communs = Communs();
      _soi = '';
      _identites = const {};
      _vide();
      // Verrouillé, un téléchargement continue ; déconnecté, il n'en reste rien.
      if (_porte == Porte.bienvenue) _enCours.toList().forEach(_jette);
      return;
    }
    clesPerdues = false;
    final autres = v['identites'] as Action? ?? const {}, ici = autres['ici'] as String? ?? '';
    final change = avant != Porte.ouverte || ici != _soi;
    if (avant != Porte.ouverte) _communs = Communs.lis(v['reglages'] as String? ?? '');
    if (avant == Porte.ouverte && change) {
      _garde();
      _sursis.presse();
      jetteVocal();
      _jetee = null;
      _vide();
    }
    _soi = ici;
    _identites = autres;
    if (change) {
      _local = Local.lis(v['local'] as String? ?? '');
      _sursis.reprends(_local.retraits);
      unawaited(relitLien());
    }
    _compte = v['compte']! as Action;
    _cachees = v['cachees']! as Action;
    _recues = _liste(v['demandes']);
    _range();
    if (change) _carnet.lignes = _local.appels;
    if (_media != null) _lisAppels(_liste(v['appels']));
  }

  /// Rien d'une identité ne reste derrière la porte, ni sous une autre.
  void _vide() {
    _sursis.vide();
    _compte = const {};
    _cachees = const {};
    _local = Local();
    _carnet = Carnet();
    _lienFin = null;
    _gens = {};
    _recues = [];
    _groupes = {};
    _remontent.clear();
    _demandes = {};
    _discussions = [];
    _lignes.clear();
    _regardees.clear();
    _photos.clear();
    _aEcrire.clear();
    _ecrits.clear();
    _photosGroupes.clear();
    _apparus.clear();
    _membres = {};
    _invitations = {};
    _candidats = {};
    _arrivees = {};
    _ecrivent = {};
    _premiers.clear();
    _finPremier?.cancel();
    _premiersLus.clear();
    _messages.clear();
    _demandees.clear();
    _moments.clear();
    _cherches.clear();
    _enPublication = null;
    _oublieMoments();
  }

  @override
  Bannissement? banni;
  Timer? _finBanni;

  /// Motif d'un bannissement, de 1 à 10 (conception du compte §21.10.1).
  static const _motifs = [
    'Terrorisme',
    'Abus sexuels sur mineurs',
    'Contenu sexuel non consenti',
    'Violence ou menaces',
    'Haine ou discrimination',
    'Harcèlement',
    'Piratage ou logiciel malveillant',
    'Arnaque',
    'Données personnelles exposées',
    'Autre',
  ];

  /// Demandes reçues, telles que le moteur les dit.
  var _recues = <Action>[];

  /// Au mois près, signé par le serveur et vérifié par le moteur.
  static DateTime? _mois(Action x) => DateTime.tryParse('${x['depuis']}-01');

  void _range() {
    Personne gens(Action x, {bool aRevoir = false}) => Personne(
      id: x['ik']! as String,
      nom: x['pseudo'] as String? ?? '',
      compte: x['pseudo'] as String? ?? '',
      verifiee: x['reconnue'] == true,
      jetable: x['jetable'] == true,
      aRevoir: aRevoir || x['a_revoir'] == true,
      depuis: _mois(x),
      favori: _local.favoris.contains(x['ik']),
    );
    final fils = _liste(_compte['discussions']);
    final tous = {for (final g in _liste(_compte['groupes'])) g['ik']! as String: g};
    // Sans un mot, ou d'un contact, c'est une demande ordinaire.
    final connus = {for (final c in _liste(_compte['contacts'])) c['ik']};
    bool ecrit(Action d) =>
        _essais && (d['groupes']! as List).isNotEmpty && d['message'] != '' && !connus.contains(d['ik']);
    _ecrivent = {
      for (final d in _recues)
        if (ecrit(d)) d['ik']! as String: d['n']! as int,
    };
    _demandes = {
      for (final d in _recues)
        if (!ecrit(d)) Demande(gens(d, aRevoir: d['ik_change'] == true), d['message']! as String): d['n']! as int,
    };
    _gens = {
      for (final x in [...fils, ..._liste(_compte['bloques']), ..._liste(_compte['contacts'])])
        if (!tous.containsKey(x['ik'])) x['ik']! as String: gens(x),
    };
    for (final d in _demandes.keys) {
      _gens.putIfAbsent(d.personne.id, () => d.personne);
    }
    for (final d in _recues.where(ecrit)) {
      final ik = d['ik']! as String;
      _gens.putIfAbsent(ik, () => gens(d, aRevoir: d['ik_change'] == true));
      final mot = d['message']! as String, deja = _premiers[ik];
      if (deja?.de != ik || enMots(deja!.contenu) != mot) {
        _premiers[ik] = _premier(ik, mot, EtatEnvoi.vu);
        _premiersLus.remove(ik);
      }
    }
    _gens[moi.id] = moi;
    _rangePremiers();
    _messages.clear();
    _groupes = _essais ? tous : const {};
    _candidats = {};
    _arrivees = {};
    _membres = {
      for (final g in _groupes.values)
        for (final m in [..._liste(g['membres']), ..._liste(g['candidats'])])
          if (!_gens.containsKey(m['ik'])) m['ik']! as String: _membre(m),
    };
    _invitations = {
      if (_essais)
        for (final i in _liste(_compte['invitations']))
          if (_gens[i['ik']] case final p?) Demande(p, '', groupe: _enAttente(i)): (p.id, i['id']! as String),
    };
    final deja = {for (final f in fils) f['ik']};
    final ecrites = [
      for (final f in fils)
        if (_groupes[f['ik']] case final g?)
          _enGroupe(g, f)
        else if (!tous.containsKey(f['ik']))
          _enDiscussion(f['ik']! as String, f),
    ];
    final autres = [
      for (final g in _groupes.values)
        if (!deja.contains(g['ik'])) _enGroupe(g),
      ...ecrites.where((d) => !d.epinglee),
    ];
    _discussions = [...ecrites.where((d) => d.epinglee), ...autres];
    // Commencées, pas encore ouvertes : le moteur ne les a pas, elles se rangent à leur heure.
    deja.addAll([for (final b in _liste(_compte['bloques'])) b['ik']]);
    for (final ik in {..._ecrivent.keys, ..._premiers.keys}.difference(deja)) {
      final d = discussion(ik);
      if (d == null || d.debut == Debut.neuve && !_premiers.containsKey(ik)) continue;
      final i = _discussions.indexWhere((x) => !x.epinglee && x.heure.isBefore(d.heure));
      _discussions.insert(i < 0 ? _discussions.length : i, d);
    }
  }

  /// Une demande vit 30 jours ; son message aussi, tant que personne n'y a répondu.
  static const _vieDemande = Duration(days: 30);
  Timer? _finPremier;

  /// La discussion ouverte, le premier message suit sa durée, comme les autres ; elle supprimée, il part aussi.
  void _rangePremiers() {
    final t = maintenant.millisecondsSinceEpoch, l = _local.premiers;
    var change = false;
    for (final MapEntry(key: ik, value: p) in l.entries.toList()) {
      if (_ecrivent.containsKey(ik)) continue;
      final ouvre = !p.ouvert && _gens.containsKey(ik);
      final q = ouvre ? _ouvert(ik, p) : p, perime = q.fin <= t || q.ouvert && !_gens.containsKey(ik);
      change |= ouvre || perime;
      if (perime) {
        l.remove(ik);
        _premiers.remove(ik);
        continue;
      }
      l[ik] = q;
      _premiers[ik] = Message(
        id: Message.idPremier,
        de: q.moi ? moi.id : ik,
        heure: _date(q.heure),
        contenu: Texte(q.texte),
        etat: q.moi && !q.ouvert ? EtatEnvoi.envoye : EtatEnvoi.vu,
        fin: q.ouvert ? _date(q.fin) : null,
        duree: q.ouvert ? _durees[_minuteur(ik)] : null,
      );
    }
    if (change) _aGarder ??= Timer(const Duration(milliseconds: 400), _garde);
    _finPremier?.cancel();
    final fins = [for (final p in l.values) p.fin]..sort();
    _finPremier = fins.isEmpty ? null : Timer(Duration(milliseconds: fins.first - t), _note);
  }

  Premier _ouvert(String ik, Premier p) => (
    moi: p.moi,
    heure: p.heure,
    texte: p.texte,
    fin: maintenant.add(_durees[_minuteur(ik)]!).millisecondsSinceEpoch,
    ouvert: true,
  );

  Premier _aGarderDe(Message m) {
    final h = m.heure.millisecondsSinceEpoch;
    return (
      moi: m.de == moi.id,
      heure: h,
      texte: enMots(m.contenu),
      fin: h + _vieDemande.inMilliseconds,
      ouvert: false,
    );
  }

  var _groupes = <String, Action>{};

  /// Le nom d'un membre vient de lui seul : il ne passe ni pour un contact, ni pour moi.
  Personne _membre(Action m) {
    final nom = m['pseudo'] as String? ?? '';
    return Personne(id: m['ik']! as String, nom: '$nom (hors contacts)', compte: nom);
  }

  Discussion _enAttente(Action i) => Discussion(
    id: i['groupe']! as String,
    nom: i['nom']! as String,
    apercu: const Apercu(''),
    heure: maintenant,
    groupe: true,
  );

  Discussion _enGroupe(Action g, [Action f = const {}]) {
    final ik = g['ik']! as String, l = f['dernier'] as Action?, activite = f['activite'] as int? ?? 0;
    final presents = [
      for (final m in _liste(g['membres']))
        if (m['pseudo'] != null) m,
    ];
    final entrees = [
      for (final c in _liste(g['candidats']))
        (
          Demande(personne(c['ik']! as String)!, '${personne(c['par']! as String)?.nom ?? ''} propose'),
          c['id']! as String,
        ),
    ];
    _candidats.addAll({for (final (d, id) in entrees) d: (ik, id)});
    final arrivees = {for (final a in _liste(g['demandes'])) _arrivee(ik, a): (ik, a['qui']! as String)};
    _arrivees.addAll(arrivees);
    return Discussion(
      id: ik,
      nom: g['nom']! as String,
      groupe: true,
      membres: [for (final m in presents) personne(m['ik']! as String)!],
      admins: {
        for (final m in presents)
          if (m['admin'] == true) m['ik']! as String,
      },
      invites: {
        for (final m in _liste(g['membres']))
          if (m['pseudo'] == null) ?_gens[m['ik']],
        for (final id in g['proposes']! as List) ?_gens[id],
      },
      entrees: [for (final (d, _) in entrees) d, ...arrivees.keys],
      membresInvitent: g['membres_invitent'] == true,
      accord: g['accord'] == true,
      photo: _photoGroupe(ik, g['photo'] as String?),
      dureeProposee: _durees[g['minuteur']] ?? _durees[3]!,
      heure: activite == 0 ? _apparus[ik] ??= maintenant : _date(activite),
      nonLus: f['non_lus'] as int? ?? 0,
      epinglee: f['epinglee'] == true,
      apercu: l == null ? const Apercu('Aucun message', icone: 'users-three') : _apercu(ik, l),
      notif: _local.notifs[ik],
      teinte: _local.teintes[ik],
      duree: _durees[_minuteur(ik)]!,
      cachee: _estCachee(ik),
    );
  }

  Demande _arrivee(String groupe, Action a) {
    final ik = a['ik']! as String, compte = a['pseudo'] as String? ?? '';
    final nom = compte.isEmpty ? 'Compte non confirmé' : compte;
    return Demande(
      _gens[ik] ??
          Personne(
            id: ik,
            nom: nom,
            compte: compte,
            photo: _photoGroupe(groupe, a['photo'] as String?, a['qui']! as String),
          ),
      'Par le lien',
      parLien: a['par_lien'] as String?,
    );
  }

  /// [qui] : celle de qui demande à y entrer.
  Uint8List? _photoGroupe(String ik, String? empreinte, [String? qui]) {
    if (empreinte != null && !_photosGroupes.containsKey(empreinte)) {
      _photosGroupes[empreinte] = null;
      _ouvrePhoto('photo_de_groupe', {'ik': ik, 'qui': ?qui}, _photosGroupes, empreinte);
    }
    return _photosGroupes[empreinte];
  }

  Apercu _apercu(String ik, Action l) => _nonVu(l)
      ? Apercu(enMots(nonVus([l])))
      : Apercu(enMots(_contenu(ik, l)), etat: l['moi'] == true ? _etat(l) : null);

  Discussion _enDiscussion(String ik, [Action f = const {}]) {
    final p = personne(ik)!, l = f['dernier'] as Action?, premier = _premiers[ik], debut = _debut(ik);
    final quand = f['activite'] as int? ?? 0, arrive = premier != null && premier.de == ik;
    return Discussion(
      id: ik,
      nom: p.nom,
      membres: [p],
      heure: quand == 0 ? premier?.heure ?? _date(0) : _date(quand),
      nonLus: debut == Debut.recue && !_premiersLus.contains(ik) ? 1 : f['non_lus'] as int? ?? 0,
      epinglee: f['epinglee'] == true,
      apercu: l != null
          ? _apercu(ik, l)
          : premier != null
          ? Apercu(enMots(premier.contenu), etat: arrive ? null : premier.etat)
          : Apercu(debut == Debut.attente ? "En attente d'une réponse" : ''),
      notif: _local.notifs[ik],
      teinte: _local.teintes[ik],
      duree: _durees[_minuteur(ik)]!,
      cachee: _estCachee(ik),
      debut: debut,
    );
  }

  /// Un contact, même hors contacts, a déjà sa discussion ouverte.
  Debut? _debut(String ik) {
    if (_ecrivent.containsKey(ik)) return Debut.recue;
    if (_gens.containsKey(ik)) return null;
    return demandee(ik) || (_premiers[ik]?.etat ?? EtatEnvoi.echec) != EtatEnvoi.echec ? Debut.attente : Debut.neuve;
  }

  final _premiersLus = <String>{};
  Message _premier(String de, String texte, EtatEnvoi etat) =>
      Message(id: Message.idPremier, de: de, heure: maintenant, contenu: Texte(texte), etat: etat);

  static DateTime _date(int ms) => DateTime.fromMillisecondsSinceEpoch(ms);

  static EtatEnvoi _etat(Action l) => switch (l['etat']) {
    'vu' || 'recu' => EtatEnvoi.vu,
    'envoye' => EtatEnvoi.envoye,
    'echec' => EtatEnvoi.echec,
    _ => EtatEnvoi.attente,
  };

  /// Une photo effacée quitte aussi la mémoire.
  void _oublie() {
    if (_photos.isEmpty) return;
    final la = {for (final l in _lignes.values) ...l.keys};
    _photos.removeWhere((id, _) => !la.contains(id));
  }

  /// Téléchargés sans rien demander : photo, vocal, et vidéo que l'app sait filmer. Plus lourds, ils attendent comme un
  /// document.
  static bool _seule(Action? p) => switch (p?['sorte']) {
    'image' || 'vocal' => (p!['taille']! as int) <= _entierMax,
    'video' => (p!['taille']! as int) <= _petitMax,
    _ => false,
  };

  /// La photo d'un message à l'écran. Comme un vocal, elle est demandée au serveur si elle n'est pas encore là.
  Uint8List? _photo(String ik, Action l) {
    final p = l['piece'] as Action?, id = l['id']! as String;
    if (!_seule(p)) return null;
    if (p!['etat'] == 'propose') {
      _fais('telecharger', {'ik': ik, 'id': id, 'oui': true});
    } else if (p['sorte'] != 'vocal' && p['etat'] == 'ici' && !_photos.containsKey(id)) {
      _photos[id] = null;
      unawaited(
        p['sorte'] == 'video' ? _ouvreApercu('$ik/$id') : _ouvrePhoto('piece', {'ik': ik, 'id': id}, _photos, id),
      );
    }
    return _photos[id];
  }

  Future<void> _ouvrePhoto(String quoi, Action champs, Map<String, Uint8List?> ou, String id) async {
    try {
      final o = (await _envoie(quoi, champs))['octets']! as Uint8List;
      if (!await montrable(o, vignette: ou == _photosGroupes) || !ou.containsKey(id)) return;
      ou[id] = o;
      _range();
      notifyListeners();
    } on Refus {
      // Elle n'est plus ici : la bulle reste vide.
    }
  }

  Future<void> _ouvreApercu(String ref) async {
    final o = await _piece(ref), id = ref.split('/').last;
    if (o == null) return;
    try {
      final i = await LecteurNatif.apercu(o);
      if (!_photos.containsKey(id)) return;
      _photos[id] = i;
      _range();
      notifyListeners();
    } on PlatformException {
      // Illisible : la bulle reste vide.
    }
  }

  Contenu _contenu(String ik, Action l, [Uint8List? photo]) {
    final texte = l['texte']! as String, seule = _seule(l['piece'] as Action?);
    return switch (l['sorte']) {
      'texte' => Texte(texte),
      'fichier' when seule && (l['piece']! as Action)['sorte'] == 'image' => Photo(photo),
      'fichier' when seule && (l['piece']! as Action)['sorte'] == 'video' => Photo(
        photo,
        film: _duree(l),
        ref: '$ik/${l['id']}',
      ),
      'fichier' when seule => _vocal(ik, l),
      'fichier' when _essais => _document(l),
      'fichier' => Avis('image', 'Fichier', texte),
      'invitation' when l['auteur'] != null => Avis('demande', 'Entrée proposée', texte),
      'invitation' => Avis('users-three', 'Invitation dans un groupe', texte),
      'sondage' => _sondage(texte, l['sondage']! as Action),
      'protege' => const Avis('lock-simple', 'Message protégé'),
      'question' || 'preuve' => const Avis('shield-check', "Vérification d'identité"),
      'capture' => const Avis('camera', "Capture d'écran"),
      'retour' => const Avis('info', 'De retour, peut-être depuis un autre téléphone'),
      'manque' => const Avis('info', 'Des messages se sont peut-être perdus'),
      _ => const Avis('info', "Message d'une version plus récente"),
    };
  }

  static Duration _duree(Action l) => Duration(milliseconds: (l['piece']! as Action)['duree'] as int? ?? 0);

  /// L'onde ne voyage pas dans le message : toutes ses barres ont la même hauteur.
  Vocal _vocal(String ik, Action l) => Vocal(_duree(l), List.filled(_barres, .4), ref: '$ik/${l['id']}');

  Document _document(Action l) {
    final p = l['piece']! as Action, gros = p['gros'] as String?;
    final dossier = gros == null
        ? _ecrits[l['id']]
        : _gros[gros] ?? (l['moi'] == true ? 'Sur ce téléphone' : 'Enregistré');
    return Document(
      l['texte']! as String,
      p['taille']! as int,
      ref: l['id']! as String,
      dossier: dossier ?? '',
      part: dossier == '' ? 1 : (p['faits']! as int) / (p['sur']! as int),
      etat: switch (p['etat']) {
        'arrive' => EtatFichier.arrive,
        'envoi' => EtatFichier.envoi,
        'attente' => EtatFichier.attente,
        'propose' => EtatFichier.aTelecharger,
        'ici' => switch (dossier) {
          null => EtatFichier.aTelecharger,
          '' => EtatFichier.arrive,
          _ => EtatFichier.ici,
        },
        'perimee' => EtatFichier.perime,
        'introuvable' => EtatFichier.introuvable,
        'plein' => EtatFichier.plein,
        _ => EtatFichier.rate,
      },
      fin: p['fin'] == null ? null : _date(p['fin']! as int),
    );
  }

  Sondage _sondage(String question, Action s) {
    final choix = <String, List<Object?>>{for (final [String ik, List<Object?> c] in s['choix']! as List) ik: c};
    return Sondage(
      question,
      [
        for (final (i, r) in (s['reponses']! as List).indexed)
          Reponse(r as String, {
            for (final MapEntry(key: ik, value: c) in choix.entries)
              if (c.contains(i)) ik,
          }),
      ],
      ouvert: _date(s['ouvert']! as int),
      fin: _date(s['fin']! as int),
      plusieurs: s['plusieurs'] == true,
      cache: s['cache'] == true,
      inscrits: choix.length,
      total: s['votants']! as int,
    );
  }

  Message _message(String ik, Action l) {
    // Une note née d'une épingle ne dit ni de qui elle vient, ni à qui elle répondait.
    final garde = l['garde'] == true,
        qui = garde ? '' : (l['moi'] == true ? moi.id : l['auteur'] as String? ?? ik),
        cite = garde ? null : l['cite'] as List?,
        fin = l['fin'] as int?,
        lu = l['lu'] as int?;
    final [bool mien, bool sien] = l['epingles']! as List;
    if (!garde && personne(qui) == null) {
      _membres[qui] = Personne(id: qui, nom: 'Ancien membre', compte: '');
    }
    final heure = _date(l['heure']! as int), reactions = <String, Set<String>>{};
    for (final (String? id, String? e) in [
      (moi.id, l['ma'] as String?),
      (ik, l['sa'] as String?),
      for (final [String id, String e] in l['reactions']! as List) (id, e),
    ]) {
      if (id != null && e != null) (reactions[id] ??= {}).add(e);
    }
    return Message(
      id: l['id']! as String,
      de: qui,
      heure: heure,
      contenu: _contenu(ik, l, _photo(ik, l)),
      etat: _etat(l),
      lu: lu == null ? null : _date(lu),
      fin: fin == null ? null : _date(fin),
      duree: _durees[l['minuteur']],
      reactions: reactions,
      epingle: mien || sien ? (mien ? moi.id : l['epingle_de'] as String? ?? ik, _date(l['epingle']! as int)) : null,
      modifie: l['modifie'] == true,
      garde: garde,
      haut: l['haut'] == true,
      coches: (l['coches'] as List?)?.cast<bool>(),
      repond: cite == null ? null : (cite[0] == true ? moi.id : cite[2] as String? ?? ik, cite[1] as String),
    );
  }

  static const _patience = Duration(minutes: 1);

  /// Attendent un geste de la personne, ou durent autant que le fichier ou l'historique.
  static const _sansDelai = {
    'prouver', 'supprimer', 'joindre', 'nettoyer', 'publier_moment', 'ouvrir_moment', //
  };

  /// À l'identité montrée, sauf si [champs] en nomme une : un geste commencé sous l'une ne finit pas sous une autre.
  Future<Action> _envoie(String quoi, [Action champs = const {}, Uint8List? octets]) =>
      _hote.demande(quoi, {'soi': _soi, ...champs}, octets);

  /// Lève [Refus], aussi quand le moteur ne répond pas. [tard] : fait quand même, après ce délai.
  Future<Action> _demande(String quoi, [Action champs = const {}, Uint8List? octets, VoidCallback? tard]) {
    final r = _envoie(quoi, champs, octets);
    return _sansDelai.contains(quoi) ? r : _patiente(r, tard);
  }

  Future<Action> _patiente(Future<Action> r, VoidCallback? tard) => r.timeout(
    _patience,
    onTimeout: () {
      if (tard != null) r.then((_) => tard(), onError: (_) {});
      throw const Refus('reseau');
    },
  );

  /// Textes rendus à la personne avant que le moteur ait répondu.
  final _sansReponse = <(String, Object?, String), Future<Action>>{};

  /// Renvoyé tel quel avant la première réponse, un texte est le même message : il attend cette réponse, et ne part qu'une
  /// fois. Un vrai doublon, envoyé sans qu'il ait été rendu, part bien deux fois.
  Future<bool> _uneFois(String quoi, Action champs, String texte, VoidCallback tard) async {
    final cle = (_soi, champs['ik'], texte), r = _sansReponse[cle] ?? _envoie(quoi, champs);
    try {
      await _patiente(r, tard);
      return true;
    } on Refus {
      _sansReponse[cle] = r;
      r.whenComplete(() => _sansReponse.remove(cle)).ignore();
      return false;
    }
  }

  /// Ne lève rien ; qui appelle dit l'échec.
  Future<bool> _fais(String quoi, [Action champs = const {}, Uint8List? octets, VoidCallback? tard]) async {
    try {
      _ditGarde(await _demande(quoi, champs, octets, tard));
      return true;
    } on Refus {
      return false;
    }
  }

  Suite? _dite;
  void _dis(Suite x) => suite?.call(_dite = x);

  /// Après ce que l'écran dit de son geste : « supprimé partout » n'est vrai qu'une fois le serveur d'accord.
  void _ditGarde(Action r) {
    if (r['attend'] != true) return;
    _dite = Suite.gardee;
    Timer.run(() => _dis(Suite.gardee));
  }

  /// Un geste dont l'écran dit l'échec : ce qui tarde se dit en haut, jusqu'à la réponse.
  Future<bool> _attends(String quoi, [Action champs = const {}, Uint8List? octets]) =>
      _montre(_fais(quoi, champs, octets, () => suite?.call(Suite.tardive)));

  Future<bool> _montre(Future<bool> geste) async {
    var tarde = false;
    final t = Timer(const Duration(seconds: 1), () {
      tarde = true;
      _dis(Suite.attente);
    });
    final fait = await geste;
    t.cancel();
    if (tarde && fait && _dite == Suite.attente) _dis(Suite.faite);
    return fait;
  }

  /// Un geste sans écran à lui : son échec se dit aussi en haut.
  Future<bool> _agis(String quoi, [Action champs = const {}, Uint8List? octets]) async {
    final fait = await _attends(quoi, champs, octets);
    if (!fait) suite?.call(Suite.ratee);
    return fait;
  }

  // ------------------------------------------------------------ cet appareil

  void _note() {
    if (_porte != Porte.ouverte) return;
    _aGarder ??= Timer(const Duration(milliseconds: 400), _garde);
    _range();
    notifyListeners();
  }

  void _garde() {
    if (_aGarder == null) return;
    _aGarder!.cancel();
    _aGarder = null;
    void garde(String quoi, Uint8List o) => unawaited(_envoie(quoi, const {}, o).then((_) {}, onError: (_) {}));
    garde('local', _local.enOctets());
    if (_communsAGarder) garde('reglages', _communs.enOctets());
    _communsAGarder = false;
  }

  void _noteCommuns() {
    _communsAGarder = true;
    _note();
  }

  late final Sursis _sursis = Sursis(_retire, () {
    _local.retraits
      ..clear()
      ..addAll(_sursis.enCours);
    _note();
    _garde();
  });

  /// Refusé autrement que par le réseau : plus rien à recommencer.
  Future<bool> _retire(Retrait r) async {
    final note = r.ou == Discussion.idNotes, lien = note ? null : codeDeGroupe(r.quoi);
    try {
      await (note
          ? _demande('effacer', {'ik': r.ou, 'id': r.quoi, 'oui': false})
          : _demande('couper_groupe', {'ik': r.ou, 'lien': lien}));
      if (lien != null) await _lienParti(r.ou, lien);
      return true;
    } on Refus catch (e) {
      return !const {'reseau', 'limite', 'interne'}.contains(e.mot);
    }
  }

  /// Sans réseau, le moteur dit oui et garde la demande : le lien mène encore au groupe tant qu'il est dans sa vue.
  Future<void> _lienParti(String groupe, String lien) {
    final c = Completer<void>();
    void voit() {
      final l = _liste(_groupes[groupe]?['liens'] ?? const []);
      if (_porte == Porte.ouverte && l.any((x) => x['lien'] == lien)) return;
      removeListener(voit);
      c.complete();
    }

    addListener(voit);
    voit();
    return c.future;
  }

  @override
  void supprime(String ou, Iterable<String> quoi) => _sursis.pose(ou, quoi);
  @override
  void annuleSuppression(String ou, Iterable<String> quoi) => _sursis.annule(ou, quoi);
  @override
  bool suppressionAttend(String ou, String quoi) => _sursis.tarde(ou, quoi);

  static const _delais = [0, 900000, 3600000, 21600000];

  /// Le verrou, les accusés de lecture et la recherche suivent la personne : le moteur les tient.
  @override
  Reglages get reglages {
    final r = _communs.reglages, v = _compte['verrou'] as List?;
    if (v == null) return r;
    final rang = v[0] == true ? _delais.indexOf(v[1] as int) : _delais.length;
    return r.avec(
      choix: {
        ...r.choix,
        Choix.delai: rang < 0 ? Choix.delai.defaut : rang,
        if (!r.strict) Choix.demandes: _compte['introuvable'] == true ? 1 : 0,
      },
      bascules: {...r.bascules, if (!r.strict) Cle.vu: _compte['vu_masque'] != true},
    );
  }

  @override
  void regle(Reglages r) {
    final avant = reglages, delai = r.rang(Choix.delai);
    _communs.reglages = r;
    if (delai != avant.rang(Choix.delai)) {
      final actif = delai < _delais.length;
      _agis('verrou', {'oui': actif, 'delai': actif ? _delais[delai] : _delais[1]});
    }
    if (r.actif(Cle.vu) != avant.actif(Cle.vu)) _agis('masquer_vu', {'oui': !r.actif(Cle.vu)});
    if (r.rang(Choix.demandes) != avant.rang(Choix.demandes)) {
      _agis('introuvable', {'oui': r.rang(Choix.demandes) == 1});
    }
    _noteCommuns();
  }

  @override
  void favori(String id, bool oui) {
    oui ? _local.favoris.add(id) : _local.favoris.remove(id);
    _note();
  }

  @override
  List<Categorie> get categories => _local.categories;
  @override
  void rangeCategories(List<Categorie> l) {
    _local.categories = l;
    _note();
  }

  /// Durées des minuteurs du moteur ; un numéro inconnu vaut 7 jours, le plus long.
  static const _durees = {1: Duration(seconds: 30), 3: Duration(hours: 1), 4: Duration(days: 1), 5: Duration(days: 7)};
  int _minuteur(String ik) =>
      [_local.minuteurs[ik], _groupes[ik]?['minuteur'] as int?].where(_durees.containsKey).firstOrNull ?? 3;

  @override
  void changeDuree(String discussion, Duration d) {
    _local.minuteurs[discussion] = _durees.entries.firstWhere((e) => e.value == d).key;
    _note();
  }

  @override
  void changeNotif(String discussion, int? rang) {
    rang == null ? _local.notifs.remove(discussion) : _local.notifs[discussion] = rang;
    _note();
  }

  @override
  void changeTeinte(String discussion, Teinte? t) {
    t == null ? _local.teintes.remove(discussion) : _local.teintes[discussion] = t;
    _note();
  }

  @override
  String brouillon(String discussion) => _local.brouillons[discussion] ?? '';
  @override
  void gardeBrouillon(String discussion, String texte) {
    texte.isEmpty ? _local.brouillons.remove(discussion) : _local.brouillons[discussion] = texte;
    _note();
  }

  // ------------------------------------------------------------ personnes

  @override
  DateTime get maintenant => _ecart == null ? DateTime.now() : _date(horloge() + _ecart!);
  @override
  Personne get moi {
    final nom = _compte['pseudo'] as String? ?? _connu?.compte ?? '', x = _ajoutee((x) => x['id'] == _soi);
    return Personne(
      id: _compte['ik'] as String? ?? 'moi',
      nom: x?['nom'] as String? ?? nom,
      compte: nom,
      depuis: _mois(_compte),
      jetable: x?['fin'] != null,
    );
  }

  @override
  List<Identite> get identites {
    final silence = _communs.silence;
    return [
      Identite(
        _soi == '' ? moi : _autre(_identites),
        'Principale',
        _couleur(''),
        nonLus: _soi == '' ? 0 : _identites['non_lus']! as int,
        silence: silence == null || silence <= maintenant.millisecondsSinceEpoch
            ? null
            : silence >= Identite.toujours.millisecondsSinceEpoch
            ? Identite.toujours
            : _date(silence),
      ),
      for (final x in _ajoutees)
        Identite(
          x['id'] == _soi ? moi : _autre(x),
          x['fin'] == null ? 'Ajoutée' : 'Jetable',
          _couleur(x['id']! as String),
          nonLus: x['id'] == _soi ? 0 : x['non_lus']! as int,
          fin: x['fin'] == null ? null : _date(x['fin']! as int),
          vie: x['fin'] == null ? null : Identite.semaine * ((x['prolongee']! as int) + 1),
          prolongee: x['prolongee']! as int,
          horsLigne: x['hors_ligne'] == true,
        ),
    ];
  }

  List<Action> get _ajoutees => _liste(_identites['ajoutees'] ?? const []);
  Action? _ajoutee(bool Function(Action) f) => _ajoutees.where(f).firstOrNull;
  static Personne _autre(Action x) {
    final compte = x['pseudo'] as String? ?? '';
    return Personne(id: '@$compte', nom: x['nom'] as String? ?? compte, compte: compte, jetable: x['fin'] != null);
  }

  /// Sans choix : bleu, puis une par sorte.
  int _couleur(String id) =>
      _communs.couleurs[id] ??
      (id == ''
          ? 0xFF2563D9
          : _ajoutee((x) => x['id'] == id)?['fin'] == null
          ? 0xFF0B8457
          : 0xFFDB4A12);

  /// '' : la première.
  String _identite(String compte) => _ajoutee((x) => x['pseudo'] == compte)?['id'] as String? ?? '';
  Future<bool> _sur(String compte, String quoi, [Action champs = const {}]) async {
    final id = _identite(compte);
    return id != '' && await _agis(quoi, {...champs, 'identite': id});
  }

  @override
  Future<void> choisisIdentite(String compte) async {
    final id = _identite(compte);
    if (id == _soi) return;
    try {
      await _demande('choisir_identite', {'identite': id == '' ? null : id});
    } on Refus catch (r) {
      suite?.call(r.mot == 'occupe' ? Suite.enAppel : Suite.ratee);
    }
  }

  @override
  bool peutCreer({required bool jetable}) =>
      sait(Fonction.identites) && _ajoutee((x) => (x['fin'] != null) == jetable) == null;
  @override
  Future<bool> creeIdentite(String nom, {Duration? vie}) =>
      _agis('creer_identite', {'nom': nom, 'jours': vie == null ? 0 : Identite.semaine.inDays});
  @override
  void prolongeIdentite(String compte) => _sur(compte, 'prolonger_identite');
  @override
  void supprimeIdentite(String compte) => _sur(compte, 'supprimer_identite');
  @override
  Future<bool> metsHorsLigne(String compte, bool oui) => _sur(compte, 'hors_ligne', {'oui': oui});
  @override
  void silence(DateTime? jusqua) {
    _communs.silence = jusqua?.millisecondsSinceEpoch;
    _noteCommuns();
  }

  @override
  void couleurIdentite(String compte, int couleur) {
    _communs.couleurs[_identite(compte)] = couleur;
    _noteCommuns();
  }

  @override
  List<Personne> get contacts => [
    for (final c in _liste(_compte['contacts'] ?? const []))
      if (c['hors'] != true) _gens[c['ik']]!,
  ];
  @override
  Personne? personne(String id) => _gens[id] ?? _membres[id];
  @override
  List<Demande> get demandes => [..._demandes.keys, ..._invitations.keys];

  @override
  void repondsDemande(Demande d, {required bool accepte}) => d.groupe == null
      ? _agis(accepte ? 'accepter' : 'refuser', {'depot': ?_demandes[d]})
      : _repondsLigne(_invitations[d], accepte ? 'accepter_invitation' : null);

  /// Refuser ne se dit à personne : la ligne s'efface d'ici.
  void _repondsLigne((String, String)? ligne, String? oui) {
    if (ligne == null) return;
    final (ik, id) = ligne;
    oui == null ? efface(ik, id, partout: false) : _agis(oui, {'ik': ik, 'id': id});
  }

  @override
  Future<bool> demande(Personne p) async {
    _demandees.add(p.id);
    notifyListeners();
    // Un membre a dit son nom lui-même : c'est sa clé qu'on cherche, pas ce nom.
    final commun = _gens.containsKey(p.id) ? null : _commun(p.id);
    final partie = commun == null
        ? _fais('ajouter', {'pseudo': p.compte})
        : _fais('ajouter_membre', {'groupe': commun, 'ik': p.id});
    if (await partie) return true;
    _demandees.remove(p.id);
    notifyListeners();
    return false;
  }

  /// Un groupe où cette personne est entrée comme moi.
  String? _commun(String ik) => [
    for (final g in _groupes.values)
      if (_liste(g['membres']).any((m) => m['ik'] == ik && m['pseudo'] != null)) g['ik']! as String,
  ].firstOrNull;

  /// « Ajouter » ne change que ce téléphone : pour s'appeler, chacun doit avoir ajouté l'autre.
  @override
  Future<bool> adopte(String id) => switch (_ecrivent[id]) {
    final n? => _attends('accepter', {'depot': n}),
    _ => _attends('ajouter_contact', {'ik': id}),
  };

  @override
  Future<Ajout> ajoute(String texte) async {
    final lien = codeDeLien(texte);
    try {
      final r = await (lien == null
          ? _demande('ajouter', {'pseudo': texte})
          : _demande('ajouter_lien', {'texte': lien}));
      return r['attend'] == true ? Ajout.gardee : Ajout.partie;
    } on Refus catch (e) {
      return _refus(e);
    }
  }

  static Ajout _refus(Refus e) => switch (e.mot) {
    'absent' => Ajout.absent,
    'deja' => Ajout.deja,
    'limite' => Ajout.pleine,
    'trop_demandes' => Ajout.tropDeDemandes,
    'reseau' => Ajout.horsLigne,
    _ => Ajout.refusee,
  };

  @override
  bool demandee(String id) => _demandees.contains(id) || ((_compte['attendues'] as List?)?.contains(id) ?? false);
  @override
  Future<bool> bloque(String id, {VoidCallback? tard}) => switch (_ecrivent[id]) {
    final n? => _fais('bloquer_demande', {'depot': n}, null, tard),
    _ => _fais('bloquer', {'ik': id}, null, tard),
  };
  @override
  Future<bool> verifie(String id) => _fais('reconnaitre', {'ik': id});
  @override
  void debloque(String id) => _agis('debloquer', {'ik': id});
  @override
  List<(Personne, DateTime)> get bloques => [
    for (final b in _liste(_compte['bloques'] ?? const []))
      (_gens[b['ik']]!, _date((b['jour'] as int? ?? 0) * Duration.millisecondsPerDay)),
  ];

  // ------------------------------------------------------------ appels

  var _carnet = Carnet();
  var _hautParleur = false, _voix = .0;

  /// Un ordre après l'autre.
  var _ordres = Future<void>.value();

  void _dit(Action a) {
    a['quoi'] == 'voix' ? _voix = a['force']! as double : _hote.dis('media', a);
  }

  void _lisAppels(List<Action> vues) {
    final bloques = {for (final b in _liste(_compte['bloques'])) b['ik']};
    final change = _carnet.lis(vues, maintenant, (t) => _date(t + (_ecart ?? 0)));
    if (_carnet.oublie(bloques.contains, maintenant) || change) _noteAppels();
    if (_carnet.vif != null) return;
    _hautParleur = false;
    _voix = 0;
  }

  void _noteAppels() {
    _local.appels = _carnet.lignes;
    _aGarder ??= Timer(const Duration(milliseconds: 400), _garde);
    notifyListeners();
  }

  @override
  AppelDirect? get appel => _carnet.ecran(personne, moi: moi.id, hautParleur: _hautParleur);

  Action _avec(String ik, bool video) => {'ik': ik, 'video': video, 'direct': !reglages.actif(Cle.ip)};
  @override
  void appelle(String discussion, {bool video = false}) {
    _carnet.enVideo = video;
    _agis('appeler', _avec(discussion, video));
  }

  @override
  void decroche() {
    if (_carnet.vif case final v? when v.sonne) _agis('decrocher', _avec(v.ik, v.video));
  }

  @override
  void raccroche() {
    if (_carnet.quitte()) return notifyListeners();
    final v = _carnet.vif;
    if (v == null) return;
    _fais(v.sonne ? 'refuser' : 'raccrocher', {'ik': v.ik});
    if (!v.sonne) return;
    _carnet.refuse(maintenant);
    _noteAppels();
  }

  @override
  void hautParleur(bool oui) {
    if (_carnet.vif == null) return;
    _hautParleur = oui;
    unawaited(_media!.hautParleur(oui).then((_) {}, onError: (_) {}));
    notifyListeners();
  }

  @override
  void coupeMicro(bool oui) {
    if (_carnet.vif case final v?) _agis('micro', {'ik': v.ik, 'oui': !oui});
  }

  @override
  void camera(bool oui) {
    if (_carnet.vif case final v?) _agis('camera', {'ik': v.ik, 'oui': oui});
  }

  @override
  void enregistreAppel(bool oui) {
    if (_carnet.vif case final v?) _agis('enregistrer', {'ik': v.ik, 'oui': oui});
  }

  void _accorde(bool oui) {
    if (_carnet.vif case final v?) _agis('accorder', {'ik': v.ik, 'oui': oui});
  }

  @override
  void accepteEnregistrement() => _accorde(true);
  @override
  void refuseEnregistrement() => _accorde(false);
  @override
  double voix(String personne) => _voix;
  @override
  List<Appel> get appels {
    final l = _carnet.historique(maintenant);
    return _cachees['montrees'] == true ? l : [...l.where((a) => !_estCachee(a.avec))];
  }

  @override
  void appelsVus() {
    if (_carnet.lignes.every((l) => !l.neuf)) return;
    _carnet.vus();
    _noteAppels();
  }

  @override
  void effaceAppels(Set<String> ids) {
    _carnet.efface(ids);
    _noteAppels();
  }

  // ------------------------------------------------------------ groupes

  @override
  Future<String?> creeGroupe(String nom, Set<String> membres, {Duration? vie, bool cacheComptes = false}) async {
    try {
      final soi = _soi, ik = (await _demande('creer_groupe', {'texte': nom}))['ik']! as String;
      await _agis('inviter', {
        'soi': soi,
        'ik': ik,
        'ids': [...membres],
      });
      return ik;
    } on Refus {
      return null;
    }
  }

  @override
  void invite(String groupe, Set<String> personnes) => _agis('inviter', {
    'ik': groupe,
    'ids': [...personnes],
  });
  @override
  void repondsEntree(String groupe, Demande d, {required bool accepte}) => switch (_arrivees[d]) {
    (final ik, final qui) => _agis('repondre_groupe', {'ik': ik, 'qui': qui, 'oui': accepte}),
    _ => _repondsLigne(_candidats[d], accepte ? 'admettre' : null),
  };
  @override
  void regleGroupe(String groupe, {bool? membresInvitent, bool? accord}) {
    if (membresInvitent != null) _agis('membres_invitent', {'ik': groupe, 'oui': membresInvitent});
    if (accord != null) _agis('accord_groupe', {'ik': groupe, 'oui': accord});
  }

  @override
  List<LienGroupe> liensGroupe(String groupe) {
    final n = maintenant;
    return [
      for (final l in _liste(_groupes[groupe]?['liens'] ?? const []).reversed)
        if ((_date((l['fin']! as int) * Duration.millisecondsPerHour), '${_site.authority}/g#${l['lien']}')
            case (final fin, final lien) when fin.isAfter(n) && !_sursis.cache(groupe, lien))
          (lien: lien, nom: l['nom'] as String? ?? '', fin: fin, unique: l['unique'] == true),
    ];
  }

  @override
  Future<LienGroupe?> creeLien(String groupe, Duration duree, {bool unique = false, String nom = ''}) async {
    try {
      final r = await _demande('lien_groupe', {'ik': groupe, 'jours': duree.inDays, 'unique': unique, 'texte': nom});
      return (lien: '${_site.authority}/g#${r['lien']}', nom: nom, fin: maintenant.add(duree), unique: unique);
    } on Refus {
      return null;
    }
  }

  @override
  Future<bool> nommeLien(String groupe, String lien, String nom) =>
      _agis('nommer_lien', {'ik': groupe, 'lien': codeDeGroupe(lien), 'texte': nom});

  @override
  Future<({String id, String nom, Ajout? refus})> ouvreGroupe(String code) async {
    try {
      final r = await _demande('ouvrir_groupe', {'lien': code});
      return (id: r['ik']! as String, nom: r['nom']! as String, refus: null);
    } on Refus catch (e) {
      return (id: '', nom: '', refus: _refus(e));
    }
  }

  @override
  Future<Ajout> demandeGroupe(String code) async {
    try {
      await _demande('demander_groupe', {'lien': code});
      return Ajout.partie;
    } on Refus catch (e) {
      return _refus(e);
    }
  }

  @override
  List<({String id, String nom})> get attentesGroupe => [
    for (final e in _liste(_compte['entrees'] ?? const [])) (id: e['ik']! as String, nom: e['nom']! as String),
  ];
  @override
  void renommeGroupe(String groupe, String nom) => _agis('renommer_groupe', {'ik': groupe, 'texte': nom});
  @override
  void proposeDuree(String groupe, Duration d) =>
      _agis('minuteur_groupe', {'ik': groupe, 'minuteur': _durees.entries.firstWhere((e) => e.value == d).key});
  @override
  void administre(String groupe, String personne, bool oui) =>
      _agis('nommer', {'ik': groupe, 'qui': personne, 'oui': oui});
  @override
  void retire(String groupe, String personne) => _agis('retirer', {'ik': groupe, 'qui': personne});
  @override
  void quitte(String groupe) => _agis('quitter', {'ik': groupe});

  @override
  void vote(String discussion, String message, int reponse) {
    final s = _ligne(discussion, message)?['sondage'] as Action?;
    if (s == null) return;
    final miens = {
      for (final [ik, List<Object?> c] in s['choix']! as List)
        if (ik == moi.id) ...c,
    };
    final retire = miens.remove(reponse);
    if (s['plusieurs'] != true) miens.clear();
    if (!retire) miens.add(reponse);
    _agis('voter', {
      'ik': discussion,
      'id': message,
      'choix': [...miens],
    });
  }

  // ------------------------------------------------------------ discussions

  @override
  List<Discussion> get discussions => [
    for (final d in _discussions)
      if (!d.cachee) d,
  ];

  /// Le moteur tient le code et compte les essais ; l'écran n'en sait que ceci.
  Action _cachees = const {};
  bool _estCachee(String ik) => (_cachees['qui'] as List? ?? const []).contains(ik);

  @override
  int get codeSecret => _cachees['code'] as int? ?? 0;
  @override
  Future<bool> poseCodeSecret(String code) => _attends('code_cachees', {'code': code});
  @override
  void cacheDiscussion(String discussion, bool oui) => _agis('cacher', {'ik': discussion, 'oui': oui});
  @override
  List<Discussion> get cachees => [
    if (_cachees['montrees'] == true)
      for (final d in _discussions)
        if (d.cachee) d,
  ];
  @override
  Future<void> montreCachees(String saisi) => _fais('montrer_cachees', {'code': saisi});
  @override
  void recache() {
    if (_cachees['montrees'] == true) _fais('recacher');
  }

  /// Un contact sans message a déjà sa discussion, vide ; un membre d'un groupe commun, de quoi la commencer.
  @override
  Discussion? discussion(String id) =>
      (id == Discussion.idNotes ? _notes : null) ??
      _discussions.where((d) => d.id == id).firstOrNull ??
      (id != moi.id && (_gens.containsKey(id) || _commun(id) != null) ? _enDiscussion(id) : null);

  /// Hors de la liste ; rien n'en part.
  Discussion get _notes => Discussion(
    id: Discussion.idNotes,
    nom: 'Notes pour moi',
    apercu: const Apercu(''),
    heure: maintenant,
    nonLus: _compte['notes'] as int? ?? 0,
  );

  @override
  List<Message> messages(String discussion) {
    final premier = _premiers[discussion];
    if (_gens.containsKey(discussion) || _groupes.containsKey(discussion) || discussion == Discussion.idNotes) {
      if (!_ecrivent.containsKey(discussion) && _regardees.add(discussion)) unawaited(_regarde(discussion));
    }
    final lignes = _lignes[discussion]?.values ?? const <Action>[];
    return _messages[discussion] ??= [
      ?premier,
      ..._fil(discussion, lignes.where((l) => !_sursis.contient(discussion, l['id']! as String))),
    ];
  }

  final _regardees = <String>{};
  Future<void> _regarde(String discussion) async {
    if (!await _fais('regarder', {'ik': discussion})) _regardees.remove(discussion);
  }

  @override
  Future<bool> remonte(String discussion) async =>
      _remontent.contains(discussion) && await _fais('regarder', {'ik': discussion});

  static bool _nonVu(Action l) => l['etat'] == 'non_vu';

  /// Mes messages effacés sans avoir été vus tiennent en une ligne (D42-117), à la place du dernier.
  List<Message> _fil(String ik, Iterable<Action> lignes) {
    final non = lignes.where(_nonVu).toList();
    return [
      for (final l in lignes)
        if (!_nonVu(l))
          _message(ik, l)
        else if (l == non.last)
          Message(id: l['id']! as String, de: moi.id, heure: _date(l['heure']! as int), contenu: nonVus(non)),
    ];
  }

  /// D'un « Dès lu », aucune copie n'est gardée : rien à renvoyer.
  static Avis nonVus(List<Action> l) {
    final n = l.length, gardes = l.where((x) => x['sorte'] != 'vide').length;
    return Avis(
      'eye-slash',
      n == 1 ? '1 message non vu a été effacé' : '$n messages non vus ont été effacés',
      gardes == 0 || gardes == n ? '' : '$gardes à renvoyer',
      gardes == 0 ? '' : 'Renvoyer',
    );
  }

  @override
  void marqueLue(String discussion) {
    if (_ecrivent.containsKey(discussion) && _premiersLus.add(discussion)) {
      _range();
      notifyListeners();
    }
    final ids = [
      for (final l in _lignes[discussion]?.values ?? const <Action>[])
        if (l['non_lu'] == true) l['id'],
    ];
    if (ids.isNotEmpty) _fais('lus', {'ik': discussion, 'ids': ids});
  }

  @override
  void epingleDiscussion(String discussion, bool oui) => _agis('epingler_fil', {'ik': discussion, 'oui': oui});

  /// Le texte refusé, avant ce qui s'écrit depuis.
  void _rends(String discussion, String texte) {
    final depuis = brouillon(discussion);
    gardeBrouillon(discussion, depuis.isEmpty ? texte : '$texte\n$depuis');
  }

  /// Parti quand même : le texte rendu s'enlève, sauf s'il a changé.
  void _reprends(String discussion, String texte) {
    final b = brouillon(discussion);
    if (b == texte) gardeBrouillon(discussion, '');
    if (b.startsWith('$texte\n')) gardeBrouillon(discussion, b.substring(texte.length + 1));
  }

  /// Refusé, le texte revient dans la zone de saisie : rien ne se perd sans se voir.
  @override
  Future<void> ecris(String discussion, Contenu c, {String? repond}) async {
    if (c is Sondage) {
      await _agis('sonder', {
        'ik': discussion,
        'texte': c.question,
        'reponses': [for (final r in c.reponses) r.texte],
        'plusieurs': c.plusieurs,
        'cache': c.cache,
        'duree': c.fin.difference(c.ouvert).inMilliseconds,
        'minuteur': _minuteur(discussion),
      });
    }
    if (c is Photo && !await envoiePhoto(discussion, c)) suite?.call(Suite.ratee);
    if (c is Vocal) await _ecrisVocal(discussion, c);
    if (c is Document && !c.vueUnique && !await _ecrisFichier(discussion, c)) suite?.call(Suite.ratee);
    if (c is! Texte) return;
    final soi = _soi;
    final debut = this.discussion(discussion)?.debut;
    if (debut != null && !await _commence(discussion, debut, c.texte)) return;
    final m = {'soi': soi, 'ik': discussion, 'texte': c.texte, 'minuteur': _minuteur(discussion), 'id': ?repond};
    void parti() => _soi == soi ? _reprends(discussion, c.texte) : null;
    if (await _montre(_uneFois('ecrire', m, c.texte, parti))) return;
    if (_soi == soi) _rends(discussion, c.texte);
    suite?.call(Suite.ratee);
  }

  /// Répondre ouvre la discussion, et la réponse part aussitôt. Écrire d'abord envoie une demande : rien d'autre ne part
  /// avant la réponse. Ni l'un ni l'autre ne met quelqu'un dans les contacts.
  Future<bool> _commence(String ik, Debut debut, String texte) async {
    if (debut == Debut.attente) return false;
    final soi = _soi;
    bool ici() => _porte == Porte.ouverte && _soi == soi;
    if (debut == Debut.recue) {
      final recu = _premiers[ik];
      if (await _fais('repondre_demande', {'depot': _ecrivent[ik]})) {
        if (recu != null && ici()) {
          _local.premiers[ik] = _aGarderDe(recu);
          _note();
        }
        return true;
      }
      if (ici()) _rends(ik, texte);
      return false;
    }
    void pose(EtatEnvoi e) {
      if (!ici()) return;
      _premiers[ik] = _premier(moi.id, texte, e);
      _note();
    }

    _local.premiers.remove(ik);
    pose(EtatEnvoi.attente);
    void partie() {
      if (!ici()) return;
      _local.premiers
        ..removeWhere((x, p) => !p.ouvert && !demandee(x))
        ..[ik] = _aGarderDe(_premiers[ik] ?? _premier(moi.id, texte, EtatEnvoi.envoye));
      pose(EtatEnvoi.envoye);
    }

    final m = {
      'groupe': _commun(ik),
      'ik': ik,
      'message': texte.trim().replaceAll(RegExp(r'[\x00-\x1F]+'), ' '),
      'hors': true,
    };
    await _uneFois('ajouter_membre', m, texte, partie) ? partie() : pose(EtatEnvoi.echec);
    return false;
  }

  @override
  Future<bool> envoiePhoto(String discussion, Photo p) async {
    if (p.film case final d?) {
      final v = p.video ?? await _piece(p.ref);
      return v != null && await _montre(_joint(discussion, v, 'video.mp4', 'video/mp4', 'video', duree: d));
    }
    final o = await _sobre(p.image!);
    return o != null && await _montre(_joint(discussion, o, 'photo.jpg', 'image/jpeg', 'image'));
  }

  /// Sans lieu ni appareil, et au plus de la taille qu'un autre téléphone montre ; rien si elle ne se lit pas.
  Future<Uint8List?> _sobre(Uint8List o, {bool vignette = false}) async {
    try {
      if (vignette) return await _vignette(o);
      return estJpeg(o) && await montrable(o) ? photoSobre(o) : await _medias.redessine(o);
    } on FormatException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  /// La plus grande qui tient dans ce que le moteur permet pour un groupe.
  Future<Uint8List> _vignette(Uint8List o) async {
    var cote = 256, v = await _medias.redessine(o, cote: cote);
    while (v.length > 7500 && cote > 64) {
      v = await _medias.redessine(o, cote: cote = cote * 3 ~/ 4);
    }
    return v;
  }

  Future<bool> changePhotoGroupe(String groupe, Uint8List photo) async {
    final o = await _sobre(photo, vignette: true);
    return o != null && await _agis('photo_groupe', {'ik': groupe}, o);
  }

  /// Le fichier [chemin] que la personne a choisi : copié ici, scellé, puis envoyé ; gros, lu à sa place pendant l'envoi. [sorte] : `image`,
  /// `video`, `vocal` ou `fichier`.
  Future<bool> envoieFichier(
    String discussion,
    String chemin, {
    required String nom,
    required String mime,
    required int taille,
    required String sorte,
    Duration? duree,
  }) async {
    final sobre = sorte == 'video' && !chemin.startsWith(_sobreA) ? '$_sobreA$chemin' : chemin;
    try {
      if (sobre.startsWith(_sobreA)) await _film(sobre, taille);
    } on FormatException {
      return false;
    } on PlatformException {
      return false;
    }
    return _fais('joindre', {
      'ik': discussion,
      'chemin': sobre,
      'nom': nom,
      'mime': mime,
      'taille': taille,
      'sorte': sorte,
      'duree': ?duree?.inMilliseconds,
      'minuteur': _minuteur(discussion),
    });
  }

  /// Devant le chemin d'une vidéo : elle se lit sans lieu ni appareil, même reprise après un redémarrage.
  static const _sobreA = 'sobre:';
  final _films = <String, ({int taille, int date, FilmSobre film})>{};

  Future<({Uint8List octets, int taille, int date})> _lisChoisi(String ref, int de, int n) async {
    if (!ref.startsWith(_sobreA)) return _lisBrut(ref, de, n);
    final l = await _lisBrut(ref.substring(_sobreA.length), de, n);
    if (n == 0) return l;
    final vu = _films[ref];
    final film = vu != null && vu.taille == l.taille && vu.date == l.date ? vu.film : await _film(ref, l.taille);
    return (octets: film.passe(de, l.octets), taille: l.taille, date: l.date);
  }

  Future<({Uint8List octets, int taille, int date})> _lisBrut(String ref, int de, int n) async => ref.startsWith('/')
      ? Pieces.original(ref, de, de + n) ?? (throw PlatformException(code: 'refus'))
      : await _medias.lis(ref, de, n);

  Future<FilmSobre> _film(String ref, int taille) async {
    final brut = ref.substring(_sobreA.length), date = (await _lisBrut(brut, 0, 0)).date;
    final film = await FilmSobre.de((de, n) async => (await _lisBrut(brut, de, n)).octets, taille);
    _films[ref] = (taille: taille, date: date, film: film);
    return film;
  }

  @override
  Future<List<Uint8List>> pages(Document d) async {
    if (d.situe != Situe.photo) return const [];
    try {
      return [await _medias.redessine((await _medias.lis(d.ref, 0, d.octets)).octets)];
    } on PlatformException {
      return const [];
    }
  }

  Future<bool> _ecrisFichier(String discussion, Document d) async {
    Future<bool> part(String chemin, String nom, int taille) =>
        envoieFichier(discussion, chemin, nom: nom, mime: 'application/octet-stream', taille: taille, sorte: 'fichier');
    if (!d.sansLieu) return part(d.ref, d.nom, d.octets);
    if (d.situe == Situe.film) return part('$_sobreA${d.ref}', d.nom, d.octets);
    final dossier = await Directory.systemTemp.createTemp('photo');
    try {
      final (o, nom) = await _sansLieu(d);
      // Plus gros, le moteur le lirait encore une fois cette copie effacée.
      if (o.length > _petitMax) return false;
      final f = await File('${dossier.path}/photo').writeAsBytes(o);
      return await part(f.path, nom, o.length);
    } on PlatformException {
      return false;
    } on FileSystemException {
      return false;
    } finally {
      await dossier.delete(recursive: true);
    }
  }

  /// `PETIT_MAX` du moteur : au-delà, un fichier se lit à sa place.
  static const _petitMax = 799 * 65536;

  /// Un JPEG garde ses points ; un autre format est redessiné en JPEG.
  Future<(Uint8List, String)> _sansLieu(Document d) async {
    final o = (await _medias.lis(d.ref, 0, d.octets)).octets;
    try {
      return (await Isolate.run(() => photoSobre(o)), d.nom);
    } on FormatException {
      final point = d.nom.lastIndexOf('.');
      return (await _medias.redessine(o, cote: 4096), '${point < 1 ? d.nom : d.nom.substring(0, point)}.jpg');
    }
  }

  /// Comme pour la photo, la porte a pu se fermer pendant le choix.
  @override
  Future<Document?> choisisDocument() async {
    final compte = moi.compte;
    try {
      final d = await _medias.document();
      if (d == null) return null;
      await _ouverte();
      final lieu = await situe((de, n) async => (await _medias.lis(d.ref, de, n)).octets, d.taille);
      return moi.compte == compte ? Document(d.nom, d.taille, ref: d.ref, situe: lieu) : null;
    } on PlatformException {
      return null;
    }
  }

  Future<bool> _joint(
    String discussion,
    Uint8List o,
    String nom,
    String mime,
    String sorte, {
    Duration? duree,
    String? soi,
  }) => _fais('joindre', {
    'soi': ?soi,
    'ik': discussion,
    'nom': nom,
    'mime': mime,
    'sorte': sorte,
    'duree': ?duree?.inMilliseconds,
    'minuteur': _minuteur(discussion),
  }, o);

  /// Le sélecteur du système a pu faire verrouiller l'app : la photo attend que la porte se rouvre.
  @override
  Future<Photo?> choisisPhoto() async {
    final compte = moi.compte;
    try {
      final o = await _medias.photo();
      if (o == null) return null;
      await _ouverte();
      return moi.compte == compte ? Photo(o) : null;
    } on PlatformException {
      return null;
    }
  }

  @override
  Future<Accord> accorde(Acces a, {bool demande = true}) => _medias.accorde(a, demande: demande);

  @override
  Future<Camera?> ouvreCamera(Duration max) {
    arreteVocal();
    return CameraNative.ouvre(max);
  }

  @override
  Future<Lecteur?> ouvreVideo(Photo p) async => _lecteur(p.video ?? await _piece(p.ref));

  Future<Lecteur?> _lecteur(Uint8List? o) async {
    arreteVocal();
    return o == null ? null : LecteurNatif.ouvre(o);
  }

  Future<void> _ouverte() {
    final c = Completer<void>();
    void vois() {
      if (_porte != Porte.ouverte) return;
      removeListener(vois);
      c.complete();
    }

    addListener(vois);
    vois();
    return c.future;
  }

  /// `PIECE_MAX` du moteur : au-delà, une pièce se lit bout par bout.
  static const _entierMax = 32 << 20;

  /// Le son ou la vidéo d'un message : « discussion/message ».
  Future<Uint8List?> _piece(String ref) async {
    final [ik, id] = ref.split('/');
    final taille = (_lignes[ik]?[id]?['piece'] as Action?)?['taille'] as int? ?? 0;
    try {
      if (taille <= _entierMax) return (await _envoie('piece', {'ik': ik, 'id': id}))['octets']! as Uint8List;
      final o = BytesBuilder(copy: false);
      for (var n = 0; o.length < taille; n++) {
        o.add((await _envoie('piece', {'ik': ik, 'id': id, 'segment': n}))['octets']! as Uint8List);
      }
      return o.takeBytes();
    } on Refus {
      return null;
    }
  }

  // ------------------------------------------------------------ Moments publics

  /// Par personne, les miens compris ; en mémoire seulement, jusqu'à leur fin.
  final _moments = <String, List<Moment>>{};
  final _cherches = <String, DateTime>{};
  Timer? _finMoments;

  void _oublieMoments() {
    final n = maintenant;
    for (final l in _moments.values) {
      l.removeWhere((m) => !m.fin.isAfter(n));
    }
    final fins = [for (final l in _moments.values) ...l.map((m) => m.fin.difference(n))]..sort();
    _finMoments?.cancel();
    _finMoments = fins.isEmpty ? null : Timer(fins.first + const Duration(seconds: 1), _oublieMoments);
  }

  @override
  List<Moment> get mesMoments => momentsPublics(moi.id);
  @override
  List<Moment> momentsPublics(String personne) => _moments[personne] ?? const [];

  /// Lister ceux d'un autre coûte un jeton, compté : sa fiche rouverte peu après ne redemande rien.
  @override
  void chercheMoments(String personne) {
    final n = maintenant, avant = _cherches[personne];
    if (personne != moi.id && avant != null && n.difference(avant) < const Duration(minutes: 10)) return;
    _cherches[personne] = n;
    unawaited(_relisMoments(personne));
  }

  Future<void> _relisMoments(String ik) async {
    final soi = _soi, mien = ik == moi.id;
    bool ici() => _porte == Porte.ouverte && _soi == soi;
    void pose(List<Moment> l) {
      _moments[ik] = l..sort((a, b) => a.fin.compareTo(b.fin));
      _oublieMoments();
      notifyListeners();
    }

    try {
      final l = _liste((await _demande(mien ? 'mes_moments' : 'moments', {'soi': soi, if (!mien) 'ik': ik}))['l']);
      if (!ici()) return;
      final images = {for (final m in momentsPublics(ik)) m.id: m.image};
      final tous = [for (final x in l) _moment(x, images[x['m']])];
      pose([...tous.where((m) => mien || m.image != null || m.film != null)]);
      // Une vidéo, plus lourde, n'arrive que regardée.
      final sans = [...tous.where((m) => m.image == null && m.film == null && m.etat == EtatMoment.visible)];
      if (sans.isNotEmpty && mien) await _demande('moments', {'soi': soi, 'ik': ik});
      for (final m in sans) {
        final r = await _demande('ouvrir_moment', {'soi': soi, 'ik': ik, 'm': m.id}), o = r['octets']! as Uint8List;
        if (!await montrable(o)) continue;
        if (!ici()) return;
        pose([...momentsPublics(ik).where((x) => x.id != m.id), m.avec(o)]);
      }
    } on Refus {
      // Ceux qui manquent se cherchent à la prochaine ouverture.
      _cherches.remove(ik);
    }
  }

  @override
  Future<Lecteur?> ouvreMoment(String personne, Moment m) async {
    final qui = {'soi': _soi, 'ik': personne};
    try {
      // Les miens n'ont pas encore leur droit de lecture.
      if (personne == moi.id) await _demande('moments', qui);
      return await _lecteur((await _demande('ouvrir_moment', {...qui, 'm': m.id}))['octets']! as Uint8List);
    } on Refus {
      return null;
    }
  }

  Moment _moment(Action x, Uint8List? image) => Moment(
    id: x['m']! as String,
    image: image,
    film: x['sorte'] == 'video' ? Duration.zero : null,
    heure: _date(x['fin']! as int).subtract(vieMoment),
    fin: _date(x['fin']! as int),
    instant: false,
    public: true,
    etat: EtatMoment.values.byName(x['etat'] as String? ?? 'visible'),
    motif: x['motif'] as int?,
    contestation: Contestation.values.byName(x['contestation'] as String? ?? 'aucune'),
  );

  /// Ce qui se publie, à l'écran : la photo, ou la première image de la vidéo ; gardée tant qu'elle peut se reprendre.
  ({String sorte, Uint8List? image})? _enPublication;

  @override
  Future<Publication> partageMoment(
    Photo p, {
    required String legende,
    required bool instant,
    required bool modifie,
    List<String> pour = const [],
    bool public = false,
  }) async {
    if (!public) return Publication.refusee;
    final soi = _soi, video = p.film != null, o = video ? p.video : await _sobre(p.image!);
    _enPublication = (sorte: video ? 'video' : 'photo', image: video ? p.image : o);
    return o == null ? Publication.refusee : _publie('publier_moment', {'soi': soi, 'sorte': _enPublication!.sorte}, o);
  }

  Future<Publication> _publie(String quoi, Action champs, [Uint8List? o]) async {
    try {
      final r = await _demande(quoi, champs, o), m = r['m']! as String;
      if (_soi == champs['soi'] && _porte == Porte.ouverte) {
        final fin = maintenant.add(vieMoment).millisecondsSinceEpoch;
        (_moments[moi.id] ??= []).add(
          _moment({'m': m, 'fin': fin, 'sorte': _enPublication?.sorte}, _enPublication?.image),
        );
        notifyListeners();
        unawaited(_relisMoments(moi.id));
      }
      _enPublication = null;
      return r['attend'] == true ? Publication.gardee : Publication.faite;
    } on Refus catch (r) {
      return switch (r.mot) {
        'limite' => Publication.limite,
        'plein' => Publication.plein,
        _ => Publication.refusee,
      };
    }
  }

  @override
  Future<bool> effaceMoment(String moment) async {
    final ik = moi.id;
    if (!await _attends('supprimer_moment', {'m': moment})) return false;
    _oteMoment(ik, moment);
    return true;
  }

  void _oteMoment(String ik, String moment) {
    _moments[ik]?.removeWhere((m) => m.id == moment);
    notifyListeners();
  }

  /// Le jour où le serveur n'a plus pris de signalement.
  DateTime? _sansSignalement;
  DateTime get _jour {
    final n = maintenant.toUtc();
    return DateTime.utc(n.year, n.month, n.day);
  }

  @override
  bool get peutSignaler => _sansSignalement != _jour;

  @override
  Future<bool> signaleMoment(String personne, String moment, int motif) async {
    try {
      _ditGarde(await _demande('signaler_moment', {'m': moment, 'motif': motif}));
      _oteMoment(personne, moment);
      return true;
    } on Refus catch (r) {
      if (r.mot == 'limite') _sansSignalement = _jour;
      return false;
    }
  }

  @override
  Future<bool> contesteMoment(String moment, String texte) async {
    final ik = moi.id;
    if (!await _attends('contester_moment', {'m': moment, 'texte': texte}, _clePro)) return false;
    final relus = _relisMoments(ik);
    if (!horsReseau) await relus;
    return true;
  }

  // ------------------------------------------------------------ vocaux

  static const _barres = 30;
  static const _pas = Duration(milliseconds: 80);
  final _prise = ValueNotifier<Prise?>(null);
  Prise? _jetee;

  /// Ce qui a été dit, un bout par ouverture du micro : celui qu'on enregistre, puis ceux qui partent.
  var _bouts = <Uint8List>[];
  final _neufs = <String, List<Uint8List>>{};
  var _rang = 0;

  /// Le micro s'ouvre et se ferme dans l'ordre des gestes.
  var _micro = Future<void>.value();
  final _chrono = Stopwatch();
  Timer? _ecoute;

  @override
  ValueListenable<Prise?> get prise => _prise;

  @override
  Future<bool> prendsVocal(String discussion) {
    arreteVocal();
    _jetee = null;
    _bouts = [];
    _prise.value = Prise(discussion, Duration.zero, const []);
    return _ouvreMicro();
  }

  bool get _enregistre => _prise.value?.enPause == false;

  Future<bool> _ouvreMicro() {
    final ouvert = _micro.then((_) async {
      if (!_enregistre) return true;
      try {
        if (!await _medias.enregistre()) {
          _prise.value = null;
          return false;
        }
      } on PlatformException {
        _prise.value = null;
        return false;
      }
      if (!_enregistre) return true;
      _chrono
        ..reset()
        ..start();
      _ecoute?.cancel();
      _ecoute = Timer.periodic(_pas, (_) => _mesure());
      return true;
    });
    _micro = ouvert;
    return ouvert;
  }

  Future<void> _mesure() async {
    final x = await _medias.niveau(), p = _prise.value;
    if (p == null || p.enPause) return;
    if (x == null) return pauseVocal(true);
    _prise.value = p.avec(duree: p.duree + _chrono.elapsed, onde: [...p.onde, max(.06, sqrt(x))]);
    _chrono.reset();
  }

  @override
  void pauseVocal(bool oui) {
    final p = _prise.value;
    if (p == null || p.enPause == oui) return;
    _prise.value = p.avec(enPause: oui);
    if (!oui) return unawaited(_ouvreMicro());
    _ecoute?.cancel();
    final bouts = _bouts;
    _micro = _micro.then((_) async {
      try {
        bouts.add(await _medias.finis());
      } on PlatformException {
        // Ce bout est perdu ; les autres restent.
      }
    });
  }

  @override
  void jetteVocal() {
    pauseVocal(true);
    _jetee = _prise.value;
    _prise.value = null;
  }

  @override
  void remetsVocal() => _prise.value ??= _jetee;

  @override
  Vocal finisVocal({Voix? voix}) {
    final p = _prise.value!, o = p.onde, ref = 'neuf/${_rang++}';
    jetteVocal();
    _jetee = null;
    _neufs[ref] = _bouts;
    return Vocal(p.duree, [for (var i = 0; i < _barres && o.isNotEmpty; i++) o[i * o.length ~/ _barres]], ref: ref);
  }

  /// Refusé, un vocal neuf revient dans la barre de saisie, en pause.
  Future<void> _ecrisVocal(String discussion, Vocal v) async {
    final neuf = _neufs.remove(v.ref), soi = _soi;
    await _micro;
    final o = neuf == null ? await _piece(v.ref) : Uint8List.fromList([for (final x in neuf) ...x]);
    if (o == null || o.isEmpty) return;
    if (await _joint(discussion, o, 'vocal.aac', 'audio/aac', 'vocal', duree: v.duree, soi: soi)) return;
    if (neuf == null || _prise.value != null || _soi != soi) return;
    _bouts = neuf;
    _prise.value = Prise(discussion, v.duree, v.onde, enPause: true);
  }

  @override
  Future<bool> joueVocal(Vocal v, Duration de, double vitesse) async {
    try {
      final o = await _piece(v.ref);
      if (o != null) await _medias.joue(o, de, vitesse);
      return o != null;
    } on PlatformException {
      return false;
    }
  }

  @override
  void arreteVocal() => _medias.tais();

  // ------------------------------------------------------------ documents

  /// À écrire dans Téléchargements dès qu'ils sont là ; puis le dossier où ils sont, vide tant qu'ils s'écrivent.
  final _aEcrire = <String>{};
  final _ecrits = <String, String>{};

  /// Dossier de chaque gros fichier reçu depuis que l'app est ouverte, par pièce.
  final _gros = <String, String>{};

  /// Gros fichiers en cours d'écriture.
  final _enCours = <String>{};
  var _fichiers = Future<void>.value();

  @override
  void telecharge(String discussion, String message) {
    _aEcrire.add(message);
    _fais('telecharger', {'ik': discussion, 'id': message, 'oui': true});
    _ecrisDocuments(discussion);
  }

  @override
  void arreteTelechargement(String discussion, String message) {
    if (_aEcrire.remove(message)) _fais('telecharger', {'ik': discussion, 'id': message, 'oui': false});
  }

  void _ecrisDocuments(String ik) {
    if (_aEcrire.isEmpty) return;
    for (final l in _lignes[ik]?.values ?? const <Action>[]) {
      final p = l['piece'] as Action?;
      if (p?['etat'] != 'ici' || !_aEcrire.remove(l['id']) || p!['gros'] != null) continue;
      _ecrits[l['id']! as String] = '';
      _fichiers = _fichiers.then((_) => _ecrisDocument(ik, l));
    }
    _messages.remove(ik);
    notifyListeners();
  }

  /// Un bout d'un gros fichier, écrit à sa place définitive ; montré une fois entier. Raté, rien n'en reste.
  Future<void> _recoisGros(Action a, Uint8List o) async {
    final piece = a['piece']! as String;
    try {
      if (a['de'] == 0) {
        _enCours.add(piece);
        _gros[piece] = await _medias.ouvreFichier(piece, a['nom']! as String);
      }
      await _medias.ajoute(piece, o);
      if (!_enCours.contains(piece)) throw const Refus('absent');
      if (a['fin'] != true) return;
      await _medias.fermeFichier(piece, garde: true);
      _enCours.remove(piece);
    } on Exception {
      await _jette(piece);
      rethrow;
    }
  }

  Future<void> _jette(String piece) async {
    _enCours.remove(piece);
    _gros.remove(piece);
    try {
      await _medias.fermeFichier(piece, garde: false);
    } on PlatformException {
      // Déjà parti.
    }
  }

  Future<void> _ecrisDocument(String ik, Action l) async {
    final id = l['id']! as String, taille = (l['piece']! as Action)['taille']! as int;
    String? dossier;
    try {
      final ou = await _medias.ouvreFichier(id, l['texte']! as String);
      var entier = false;
      try {
        for (var fait = 0, n = 0; fait < taille; n++) {
          final o = (await _envoie('piece', {'ik': ik, 'id': id, 'segment': n}))['octets']! as Uint8List;
          await _medias.ajoute(id, o);
          fait += o.length;
        }
        entier = true;
      } finally {
        await _medias.fermeFichier(id, garde: entier);
      }
      dossier = ou;
    } on Refus {
      // Effacé entre-temps, ou porte fermée.
    } on PlatformException {
      // Plus de place, ou dossier refusé.
    }
    if (!_ecrits.containsKey(id)) return;
    dossier == null ? _ecrits.remove(id) : _ecrits[id] = dossier;
    _messages.remove(ik);
    notifyListeners();
  }

  @override
  void renvoie(String discussion, [String? message]) => message == Message.idPremier
      ? ecris(discussion, _premiers[discussion]!.contenu)
      : _fais('renvoyer', {'ik': discussion, 'id': ?message});

  @override
  Future<bool> renvoieFichier(String discussion, String message, {Document? choisi}) async {
    if (choisi != null) {
      // Un envoi neuf ; l'ancien ne part qu'une fois celui-ci écrit.
      final parti = await _ecrisFichier(discussion, choisi);
      if (parti) arreteEnvoi(discussion, message);
      return parti;
    }
    try {
      await _demande('renvoyer_gros', {'ik': discussion, 'id': message});
      return true;
    } on Refus catch (e) {
      return e.mot != 'introuvable';
    }
  }

  @override
  void arreteEnvoi(String discussion, String message) => efface(discussion, message, partout: true);

  Action? _ligne(String discussion, String message) => _lignes[discussion]?[message];

  @override
  bool modifie(String discussion, String message, String texte) {
    final l = _ligne(discussion, message);
    if (l == null || l['etat'] == 'vu' || l['etat'] == 'echec') return false;
    _agis('modifier', {'ik': discussion, 'id': message, 'texte': texte});
    return true;
  }

  @override
  void efface(String discussion, String message, {required bool partout}) {
    final l = _ligne(discussion, message);
    final ids = l != null && _nonVu(l)
        ? [for (final x in _lignes[discussion]!.values.where(_nonVu)) x['id']]
        : [message];
    for (final id in ids) {
      _agis('effacer', {'ik': discussion, 'id': id, 'oui': partout});
    }
  }

  @override
  void reagis(String discussion, String message, String emoji) =>
      _agis('reagir', {'ik': discussion, 'id': message, 'texte': emoji});

  @override
  void epingle(String discussion, String message, bool oui) =>
      _agis('epingler', {'ik': discussion, 'id': message, 'oui': oui});

  @override
  void gardeNote(String note, bool oui) => _agis('garder_en_haut', {'ik': Discussion.idNotes, 'id': note, 'oui': oui});

  @override
  void poseListe(String titre, List<(String, bool)> lignes, {String? note}) => _agis('lister', {
    'id': ?note,
    'texte': [titre, for (final (l, _) in lignes) l].join('\n'),
    'coches': [for (final (_, c) in lignes) c],
  });

  @override
  void cocheNote(String note, int rang, bool oui) =>
      _agis('cocher', {'ik': Discussion.idNotes, 'id': note, 'rang': rang, 'oui': oui});

  // ------------------------------------------------------------ porte et compte

  var _porte = Porte.bienvenue;
  Personne? _connu;
  @override
  var clesPerdues = false;
  @override
  Porte get porte => _porte;
  @override
  Personne? get connu => _connu;

  @override
  Future<bool?> compteLibre(String compte) async {
    try {
      return (await _demande('libre', {'pseudo': compte}))['libre']! as bool;
    } on Refus {
      return null;
    }
  }

  @override
  Future<String?> creeCompte(String compte) async {
    try {
      return (await _hote.demande('creer'))['cle']! as String;
    } on Refus {
      return null;
    }
  }

  /// La clé est déjà montrée : sans réseau, la création se refait jusqu'à ce qu'elle aboutisse.
  @override
  Future<void> clefGardee() async {
    for (;;) {
      try {
        await _hote.demande('gardee');
        return;
      } on Refus catch (e) {
        if (e.mot != 'reseau' && e.mot != 'limite') return;
        await Future<void>.delayed(const Duration(seconds: 5));
      }
    }
  }

  @override
  Future<Connexion> entre({bool autre = false}) => _entre('entrer', {'autre': autre});
  @override
  Future<Connexion> entreAvecClef(String clef) => _entre('cle', {'cle': clef});
  @override
  Future<Connexion> entreAvecCode(String code) => _entre('code', {'code': code});

  Future<Connexion> _entre(String quoi, Action champs) async {
    try {
      await _hote.demande(quoi, champs);
      return Connexion.ouverte;
    } on Refus catch (e) {
      return switch (e.mot) {
        'code' => Connexion.code,
        // Le serveur a refusé le code, pas la connexion.
        'refuse' when quoi == 'code' => Connexion.code,
        'reseau' => Connexion.horsLigne,
        _ => Connexion.refusee,
      };
    }
  }

  @override
  Future<({String cle, bool confirmee})?> changeClef() async {
    try {
      final r = await _hote.demande('nouvelle_cle');
      return (cle: r['cle']! as String, confirmee: r['confirmee']! as bool);
    } on Refus {
      return null;
    }
  }

  @override
  Future<String> codeTelephone() async {
    try {
      return (await _demande('code_telephone'))['code']! as String;
    } on Refus {
      return '';
    }
  }

  Future<String?> _texte(String quoi) async {
    try {
      return (await _demande(quoi))['texte']! as String;
    } on Refus {
      return null;
    }
  }

  @override
  Future<String?> monLien() async {
    final l = await _texte('lien');
    if (l == null) return null;
    _lienFin = maintenant.add(const Duration(hours: 24));
    notifyListeners();
    return '${_site.authority}/i#$l';
  }

  DateTime? _lienFin;
  @override
  DateTime? get lienFin => _lienFin?.isAfter(maintenant) == true ? _lienFin : null;
  @override
  Future<bool> relitLien() => _etatLien(false);
  @override
  Future<bool> coupeLien() => _etatLien(true);

  Future<bool> _etatLien(bool couper) async {
    try {
      final fin = (await _demande('etat_lien', {'couper': couper}))['fin'] as int?;
      _lienFin = fin == null ? null : _date(fin);
      notifyListeners();
      return true;
    } on Refus {
      return false;
    }
  }

  @override
  Future<CodeQr?> monCode() async {
    final t = await _texte('qr');
    return t == null ? null : enQr(t);
  }

  @override
  Future<bool> prouve() => _fais('prouver');
  @override
  Future<bool> effaceTout() async {
    _local.brouillons.clear();
    _local.premiers.clear();
    _premiers.clear();
    _note();
    final faits = await [
      for (final d in [_notes, ..._discussions]) _fais('nettoyer', {'ik': d.id, 'oui': true}),
    ].wait;
    return !faits.contains(false);
  }

  @override
  Future<bool> supprimeCompte() async {
    final fait = await _fais('supprimer');
    if (fait && _porte != Porte.ouverte) _medias.oublie().ignore();
    return fait;
  }

  var _confirme = false;

  /// Demandée sans réseau : il est revenu, et le serveur veut une passkey récente. La refuser garde le compte.
  Future<void> _confirmeSuppression() async {
    if (_confirme) return;
    _confirme = true;
    try {
      await _demande('prouver');
      await supprimeCompte();
    } on Refus catch (e) {
      if (e.mot == 'abandon') await _fais('garder_compte');
    } finally {
      _confirme = false;
    }
  }

  @override
  void deconnecte() {
    _garde();
    _films.clear();
    _medias.oublie().ignore();
    _agis('deconnecter');
  }
}
