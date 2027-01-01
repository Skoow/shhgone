import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' show ImageDescriptor, ImmutableBuffer;

import 'package:flutter/widgets.dart' hide Action;

import '../commun/qr.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart' show Fonction;
import '../theme/couleurs.dart';
import 'hote.dart';
import 'local.dart';
import 'moteur.dart' show Action, horloge;
import 'plateforme.dart';
import 'sans_moteur.dart';

/// Vient d'un autre téléphone : une image illisible, ou si grande qu'elle épuiserait la mémoire une fois
/// dépliée, ne se montre pas. Seul son en-tête est lu.
Future<bool> montrable(Uint8List photo) async {
  const pixelsMax = 100000000;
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

/// Le vrai compte, par le vrai moteur. Chaque vue du moteur remplace la précédente ; un geste est une
/// demande, et l'écran ne change que quand le moteur l'a faite.
class SourceMoteur extends SansMoteur {
  SourceMoteur._(this._site, this._avecGroupes);
  final Uri _site;

  /// Groupes et sondages marchent, mais restent fermés au public : seuls les essais les ouvrent.
  final bool _avecGroupes;

  @override
  late final Set<Fonction> branchees = {
    Fonction.verification,
    Fonction.codeQr,
    if (_avecGroupes) ...[Fonction.groupes, Fonction.sondages],
  };

  /// Prête quand l'app sait quelle porte montrer.
  static Future<SourceMoteur> ouvre({
    required Uri site,
    required Plateforme plateforme,
    String? bibliotheque,
    bool groupes = false,
  }) async {
    final s = SourceMoteur._(site, groupes);
    s._hote = await Hote.lance(site: site, plateforme: plateforme, bibliotheque: bibliotheque, vue: s._recois);
    await s._prete.future;
    s._vie = AppLifecycleListener(onHide: () => s._hote.dis('arriere'), onShow: () => s._hote.dis('avant'));
    return s;
  }

  late final Hote _hote;
  late final AppLifecycleListener _vie;
  final _prete = Completer<void>();
  Timer? _aGarder;

  /// Ce que dit le moteur ; vide, porte fermée.
  Action _compte = const {};
  var _local = Local();
  var _gens = <String, Personne>{};
  var _demandes = <Demande, int>{};

  /// Membres de mes groupes qui ne sont pas des contacts.
  var _membres = <String, Personne>{};

  /// Invitations dans un groupe, et candidats à l'entrée d'un groupe : la discussion et le message à qui répondre.
  var _invitations = <Demande, (String, String)>{}, _candidats = <Demande, (String, String)>{};
  var _discussions = <Discussion>[];
  final _lignes = <String, List<Action>>{};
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
    _vie.dispose();
    await _hote.ferme();
  }

  // ------------------------------------------------------------ vues

  void _recois(Action a) {
    switch (a['a']) {
      case 'heure':
        _ecart = a['ecart']! as int;
      case 'fil':
        final ik = a['ik']! as String;
        _lignes[ik] = _liste(a['lignes']);
        _messages.remove(ik);
        _oublie();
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
    if (_porte != Porte.ouverte) {
      // Rien du compte ne reste derrière la porte.
      _aGarder?.cancel();
      _aGarder = null;
      _compte = const {};
      _local = Local();
      _gens = {};
      _demandes = {};
      _discussions = [];
      _lignes.clear();
      _photos.clear();
      _photosGroupes.clear();
      _apparus.clear();
      _membres = {};
      _invitations = {};
      _candidats = {};
      _messages.clear();
      _demandees.clear();
      return;
    }
    if (avant != Porte.ouverte) _local = Local.lis(v['local'] as String? ?? '');
    _compte = v['compte']! as Action;
    _recues = _liste(v['demandes']);
    _range();
  }

  /// Demandes reçues, telles que le moteur les dit.
  var _recues = <Action>[];

  void _range() {
    Personne gens(Action x, {bool aRevoir = false}) => Personne(
      id: x['ik']! as String,
      nom: x['pseudo'] as String? ?? '',
      compte: x['pseudo'] as String? ?? '',
      verifiee: x['reconnue'] == true,
      jetable: x['jetable'] == true,
      aRevoir: aRevoir || x['a_revoir'] == true,
      favori: _local.favoris.contains(x['ik']),
    );
    final fils = _liste(_compte['discussions']);
    final tous = {for (final g in _liste(_compte['groupes'])) g['ik']! as String: g};
    _demandes = {
      for (final d in _recues)
        Demande(gens(d, aRevoir: d['ik_change'] == true), d['message']! as String): d['n']! as int,
    };
    _gens = {
      for (final x in [...fils, ..._liste(_compte['bloques']), ..._liste(_compte['contacts'])])
        if (!tous.containsKey(x['ik'])) x['ik']! as String: gens(x),
    };
    for (final d in _demandes.keys) {
      _gens.putIfAbsent(d.personne.id, () => d.personne);
    }
    _gens[moi.id] = moi;
    _messages.clear();
    _groupes = _avecGroupes ? tous : const {};
    _candidats = {};
    _membres = {
      for (final g in _groupes.values)
        for (final m in [..._liste(g['membres']), ..._liste(g['candidats'])])
          if (!_gens.containsKey(m['ik'])) m['ik']! as String: _membre(m),
    };
    _invitations = {
      if (_avecGroupes)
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
    _discussions = [
      ...ecrites.where((d) => d.epinglee),
      for (final g in _groupes.values)
        if (!deja.contains(g['ik'])) _enGroupe(g),
      ...ecrites.where((d) => !d.epinglee),
    ];
  }

  var _groupes = <String, Action>{};

  /// Le nom d'un membre vient de lui seul : celui d'un contact, ou le mien, ne passe pas pour lui.
  Personne _membre(Action m) {
    final nom = m['pseudo'] as String? ?? '';
    final pris = _gens.values.any((p) => p.compte.toLowerCase() == nom.toLowerCase());
    return Personne(id: m['ik']! as String, nom: pris ? '$nom (hors contacts)' : nom, compte: nom);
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
      entrees: [for (final (d, _) in entrees) d],
      photo: _photoGroupe(ik, g['photo'] as String?),
      dureeProposee: _durees[g['minuteur']] ?? _durees[3]!,
      heure: activite == 0 ? _apparus[ik] ??= maintenant : _date(activite),
      nonLus: f['non_lus'] as int? ?? 0,
      epinglee: f['epinglee'] == true,
      apercu: l == null ? const Apercu('Aucun message', icone: 'users-three') : _apercu(l),
      notif: _local.notifs[ik],
      teinte: _local.teintes[ik],
      duree: _durees[_minuteur(ik)]!,
    );
  }

  Uint8List? _photoGroupe(String ik, String? empreinte) {
    if (empreinte != null && !_photosGroupes.containsKey(empreinte)) {
      _photosGroupes[empreinte] = null;
      _ouvrePhoto('photo_de_groupe', {'ik': ik}, _photosGroupes, empreinte);
    }
    return _photosGroupes[empreinte];
  }

  Apercu _apercu(Action l) =>
      _nonVu(l) ? Apercu(enMots(nonVus([l]))) : Apercu(enMots(_contenu(l)), etat: l['moi'] == true ? _etat(l) : null);

  Discussion _enDiscussion(String ik, [Action f = const {}]) {
    final p = _gens[ik]!, l = f['dernier'] as Action?;
    return Discussion(
      id: ik,
      nom: p.nom,
      membres: [p],
      heure: _date(f['activite'] as int? ?? 0),
      nonLus: f['non_lus'] as int? ?? 0,
      epinglee: f['epinglee'] == true,
      apercu: l == null ? const Apercu('') : _apercu(l),
      notif: _local.notifs[ik],
      teinte: _local.teintes[ik],
      duree: _durees[_minuteur(ik)]!,
    );
  }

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
    final la = {
      for (final l in _lignes.values)
        for (final x in l) x['id'],
    };
    _photos.removeWhere((id, _) => !la.contains(id));
  }

  /// La photo d'un message à l'écran : demandée au serveur si elle n'est pas encore là.
  Uint8List? _photo(String ik, Action l) {
    final p = l['piece'] as Action?, id = l['id']! as String;
    if (p?['sorte'] != 'image') return null;
    if (p!['etat'] == 'propose') {
      _fais('telecharger', {'ik': ik, 'id': id, 'oui': true});
    } else if (p['etat'] == 'ici' && !_photos.containsKey(id)) {
      _photos[id] = null;
      _ouvrePhoto('piece', {'ik': ik, 'id': id}, _photos, id);
    }
    return _photos[id];
  }

  Future<void> _ouvrePhoto(String quoi, Action champs, Map<String, Uint8List?> ou, String id) async {
    try {
      final o = (await _hote.demande(quoi, champs))['octets']! as Uint8List;
      if (!await montrable(o) || !ou.containsKey(id)) return;
      ou[id] = o;
      _range();
      notifyListeners();
    } on Refus {
      // Elle n'est plus ici : la bulle reste vide.
    }
  }

  Contenu _contenu(Action l, [Uint8List? photo]) {
    final texte = l['texte']! as String;
    return switch (l['sorte']) {
      'texte' => Texte(texte),
      'fichier' when (l['piece'] as Action?)?['sorte'] == 'image' => Photo(photo),
      'fichier' => Avis('image', 'Fichier', texte),
      'invitation' when l['auteur'] != null => Avis('user-plus', 'Entrée proposée', texte),
      'invitation' => Avis('users-three', 'Invitation dans un groupe', texte),
      'sondage' => _sondage(texte, l['sondage']! as Action),
      'protege' => const Avis('lock-simple', 'Message protégé'),
      'question' || 'preuve' => const Avis('shield-check', "Vérification d'identité"),
      'capture' => const Avis('camera', "Capture d'écran"),
      _ => const Avis('info', "Message d'une version plus récente"),
    };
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
    final qui = l['moi'] == true ? moi.id : l['auteur'] as String? ?? ik,
        cite = l['cite'] as List?,
        fin = l['fin'] as int?;
    final [bool mien, bool sien] = l['epingles']! as List;
    if (personne(qui) == null) _membres[qui] = Personne(id: qui, nom: 'Ancien membre', compte: '');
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
      contenu: _contenu(l, _photo(ik, l)),
      etat: _etat(l),
      fin: fin == null ? null : _date(fin),
      duree: _durees[l['minuteur']],
      reactions: reactions,
      epingle: mien || sien
          ? (mien ? moi.id : l['epingle_de'] as String? ?? ik, heure.add(const Duration(days: 1)))
          : null,
      modifie: l['modifie'] == true,
      repond: cite == null ? null : (cite[0] == true ? moi.id : cite[2] as String? ?? ik, cite[1] as String),
    );
  }

  /// Une demande dont l'échec ne se dit pas à l'écran.
  Future<bool> _fais(String quoi, [Action champs = const {}, Uint8List? octets]) async {
    try {
      await _hote.demande(quoi, champs, octets);
      return true;
    } on Refus {
      return false;
    }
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
    unawaited(_hote.demande('local', const {}, _local.enOctets()).then((_) {}, onError: (_) {}));
  }

  static const _delais = [0, 900000, 3600000, 21600000];

  /// Le verrou, les accusés de lecture et la recherche suivent la personne : le moteur les tient.
  @override
  Reglages get reglages {
    final r = _local.reglages, v = _compte['verrou'] as List?;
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
    _local.reglages = r;
    if (delai != avant.rang(Choix.delai)) {
      final actif = delai < _delais.length;
      _fais('verrou', {'oui': actif, 'delai': actif ? _delais[delai] : _delais[1]});
    }
    if (r.actif(Cle.vu) != avant.actif(Cle.vu)) _fais('masquer_vu', {'oui': !r.actif(Cle.vu)});
    if (r.rang(Choix.demandes) != avant.rang(Choix.demandes)) {
      _fais('introuvable', {'oui': r.rang(Choix.demandes) == 1});
    }
    _note();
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
    final nom = _compte['pseudo'] as String? ?? _connu?.compte ?? '';
    return Personne(id: _compte['ik'] as String? ?? 'moi', nom: nom, compte: nom);
  }

  @override
  List<Identite> get identites => [Identite(moi, 'Principale', 0)];
  @override
  List<Personne> get contacts => [for (final c in _liste(_compte['contacts'] ?? const [])) _gens[c['ik']]!];
  @override
  Personne? personne(String id) => _gens[id] ?? _membres[id];
  @override
  List<Demande> get demandes => [..._demandes.keys, ..._invitations.keys];

  /// Cherche les demandes arrivées ; se fait aussi seul, chaque minute.
  void releve() => _fais('relever');
  @override
  void repondsDemande(Demande d, {required bool accepte}) => d.groupe == null
      ? _fais(accepte ? 'accepter' : 'refuser', {'depot': ?_demandes[d]})
      : _repondsLigne(_invitations[d], accepte ? 'accepter_invitation' : null);

  /// Refuser ne se dit à personne : la ligne s'efface d'ici.
  void _repondsLigne((String, String)? ligne, String? oui) {
    if (ligne == null) return;
    final (ik, id) = ligne;
    oui == null ? efface(ik, id, partout: false) : _fais(oui, {'ik': ik, 'id': id});
  }

  @override
  Future<void> demande(Personne p) async {
    _demandees.add(p.id);
    notifyListeners();
    // Un membre a dit son nom lui-même : c'est sa clé qu'on cherche, pas ce nom.
    final commun = _membres.containsKey(p.id)
        ? _discussions.where((d) => d.groupe && d.membres.any((m) => m.id == p.id)).firstOrNull
        : null;
    final partie = commun == null
        ? _fais('ajouter', {'pseudo': p.compte})
        : _fais('ajouter_membre', {'groupe': commun.id, 'ik': p.id});
    if (await partie) return;
    _demandees.remove(p.id);
    notifyListeners();
  }

  @override
  Future<Ajout> ajoute(String texte) async {
    final lien = texte.indexOf('shl1:');
    try {
      await (lien < 0
          ? _hote.demande('ajouter', {'pseudo': texte})
          : _hote.demande('ajouter_lien', {'texte': texte.substring(lien)}));
      return Ajout.partie;
    } on Refus catch (e) {
      return switch (e.mot) {
        'absent' => Ajout.absent,
        'deja' => Ajout.deja,
        'reseau' => Ajout.horsLigne,
        _ => Ajout.refusee,
      };
    }
  }

  @override
  bool demandee(String id) => _demandees.contains(id) || ((_compte['attendues'] as List?)?.contains(id) ?? false);
  @override
  void bloque(String id) => _fais('bloquer', {'ik': id});
  @override
  Future<bool> verifie(String id) => _fais('reconnaitre', {'ik': id});
  @override
  void debloque(String id) => _fais('debloquer', {'ik': id});
  @override
  List<(Personne, DateTime)> get bloques => [
    for (final b in _liste(_compte['bloques'] ?? const []))
      (_gens[b['ik']]!, _date((b['jour'] as int? ?? 0) * Duration.millisecondsPerDay)),
  ];

  // ------------------------------------------------------------ groupes

  @override
  Future<String?> creeGroupe(String nom, Set<String> membres, {Duration? vie, bool cacheComptes = false}) async {
    try {
      final ik = (await _hote.demande('creer_groupe', {'texte': nom}))['ik']! as String;
      await _fais('inviter', {
        'ik': ik,
        'ids': [...membres],
      });
      return ik;
    } on Refus {
      return null;
    }
  }

  @override
  void invite(String groupe, Set<String> personnes) => _fais('inviter', {
    'ik': groupe,
    'ids': [...personnes],
  });
  @override
  void repondsEntree(String groupe, Demande d, {required bool accepte}) =>
      _repondsLigne(_candidats[d], accepte ? 'admettre' : null);
  @override
  void renommeGroupe(String groupe, String nom) => _fais('renommer_groupe', {'ik': groupe, 'texte': nom});
  @override
  void proposeDuree(String groupe, Duration d) =>
      _fais('minuteur_groupe', {'ik': groupe, 'minuteur': _durees.entries.firstWhere((e) => e.value == d).key});
  @override
  void administre(String groupe, String personne, bool oui) =>
      _fais('nommer', {'ik': groupe, 'qui': personne, 'oui': oui});
  @override
  void retire(String groupe, String personne) => _fais('retirer', {'ik': groupe, 'qui': personne});
  @override
  void quitte(String groupe) => _fais('quitter', {'ik': groupe});

  /// JPEG ou WebP de 7 500 octets au plus ; rien : retirée.
  Future<bool> changePhotoGroupe(String groupe, Uint8List? photo) => _fais('photo_groupe', {'ik': groupe}, photo);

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
    _fais('voter', {
      'ik': discussion,
      'id': message,
      'choix': [...miens],
    });
  }

  // ------------------------------------------------------------ discussions

  @override
  List<Discussion> get discussions => _discussions;

  /// Un contact sans message a déjà sa discussion, vide.
  @override
  Discussion? discussion(String id) =>
      _discussions.where((d) => d.id == id).firstOrNull ??
      (_gens.containsKey(id) && id != moi.id ? _enDiscussion(id) : null);

  @override
  List<Message> messages(String discussion) =>
      _messages[discussion] ??= _fil(discussion, _lignes[discussion] ?? const []);

  static bool _nonVu(Action l) => l['etat'] == 'non_vu';

  /// Mes messages effacés sans avoir été vus tiennent en une ligne (D42-117), à la place du dernier.
  List<Message> _fil(String ik, List<Action> lignes) {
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
    final ids = [
      for (final l in _lignes[discussion] ?? const <Action>[])
        if (l['non_lu'] == true) l['id'],
    ];
    if (ids.isNotEmpty) _fais('lus', {'ik': discussion, 'ids': ids});
  }

  @override
  void epingleDiscussion(String discussion, bool oui) => _fais('epingler_fil', {'ik': discussion, 'oui': oui});

  /// Refusé, le texte revient dans la zone de saisie : rien ne se perd sans se voir.
  @override
  Future<void> ecris(String discussion, Contenu c, {String? repond}) async {
    if (c is Sondage) {
      await _fais('sonder', {
        'ik': discussion,
        'texte': c.question,
        'reponses': [for (final r in c.reponses) r.texte],
        'plusieurs': c.plusieurs,
        'cache': c.cache,
        'duree': c.fin.difference(c.ouvert).inMilliseconds,
        'minuteur': _minuteur(discussion),
      });
    }
    if (c is! Texte) return;
    final m = {'ik': discussion, 'texte': c.texte, 'minuteur': _minuteur(discussion), 'id': ?repond};
    if (!await _fais('ecrire', m) && brouillon(discussion).isEmpty) gardeBrouillon(discussion, c.texte);
  }

  /// Le fichier [chemin] que la personne a choisi : copié ici, scellé, puis envoyé. [sorte] : `image`,
  /// `video`, `vocal` ou `fichier`.
  Future<bool> envoieFichier(
    String discussion,
    String chemin, {
    required String nom,
    required String mime,
    required int taille,
    required String sorte,
    Duration? duree,
  }) => _fais('joindre', {
    'ik': discussion,
    'chemin': chemin,
    'nom': nom,
    'mime': mime,
    'taille': taille,
    'sorte': sorte,
    'duree': ?duree?.inMilliseconds,
    'minuteur': _minuteur(discussion),
  });

  @override
  void renvoie(String discussion, [String? message]) => _fais('renvoyer', {'ik': discussion, 'id': ?message});

  Action? _ligne(String discussion, String message) =>
      _lignes[discussion]?.where((l) => l['id'] == message).firstOrNull;

  @override
  bool modifie(String discussion, String message, String texte) {
    final l = _ligne(discussion, message);
    if (l == null || l['etat'] == 'vu' || l['etat'] == 'echec') return false;
    _fais('modifier', {'ik': discussion, 'id': message, 'texte': texte});
    return true;
  }

  @override
  void efface(String discussion, String message, {required bool partout}) {
    final l = _ligne(discussion, message);
    final ids = l != null && _nonVu(l) ? [for (final x in _lignes[discussion]!.where(_nonVu)) x['id']] : [message];
    for (final id in ids) {
      _fais('effacer', {'ik': discussion, 'id': id, 'oui': partout});
    }
  }

  @override
  void reagis(String discussion, String message, String emoji) =>
      _fais('reagir', {'ik': discussion, 'id': message, 'texte': emoji});

  @override
  void epingle(String discussion, String message, bool oui) =>
      _fais('epingler', {'ik': discussion, 'id': message, 'oui': oui});

  // ------------------------------------------------------------ porte et compte

  var _porte = Porte.bienvenue;
  Personne? _connu;
  @override
  Porte get porte => _porte;
  @override
  Personne? get connu => _connu;

  @override
  Future<bool?> compteLibre(String compte) async {
    try {
      return (await _hote.demande('libre', {'pseudo': compte}))['libre']! as bool;
    } on Refus {
      return null;
    }
  }

  Future<String?> _cle(String quoi) async {
    try {
      return (await _hote.demande(quoi))['cle']! as String;
    } on Refus {
      return null;
    }
  }

  @override
  Future<String?> creeCompte(String compte) => _cle('creer');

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
  Future<String?> changeClef() => _cle('nouvelle_cle');
  @override
  Future<String> codeTelephone() async {
    try {
      return (await _hote.demande('code_telephone'))['code']! as String;
    } on Refus {
      return '';
    }
  }

  Future<String?> _texte(String quoi) async {
    try {
      return (await _hote.demande(quoi))['texte']! as String;
    } on Refus {
      return null;
    }
  }

  @override
  Future<String?> monLien() async {
    final l = await _texte('lien');
    return l == null ? null : '${_site.authority}/i#$l';
  }

  @override
  Future<CodeQr?> monCode() async {
    final t = await _texte('qr');
    return t == null ? null : enQr(t);
  }

  @override
  Future<bool> prouve() => _fais('prouver');
  @override
  void effaceTout() {
    for (final d in _discussions) {
      _fais('nettoyer', {'ik': d.id, 'oui': true});
    }
  }

  @override
  void supprimeCompte() => _fais('supprimer');
  @override
  void deconnecte() => _fais('deconnecter');
}
