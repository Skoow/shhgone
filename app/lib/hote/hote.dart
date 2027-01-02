import 'dart:async';
import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'gardes.dart';
import 'journal.dart';
import 'moteur.dart';
import 'pieces.dart';
import 'plateforme.dart';
import 'reseau.dart';

/// Une demande refusée ; [mot] : la raison, en un mot du moteur (conception du pont §3).
class Refus implements Exception {
  const Refus(this.mot);
  final String mot;
  @override
  String toString() => mot;
}

/// Le moteur, son réseau et son stockage, dans un isolat à eux. Vu du fil d'affichage : des demandes, et
/// des vues qui arrivent quand elles changent.
class Hote {
  Hote._(this._plateforme, this._vue, this._telecharge, this._lis);

  /// [site] : `https://…` ; [bibliotheque] : chemin de celle du moteur, pour les essais.
  static Future<Hote> lance({
    required Uri site,
    required Plateforme plateforme,
    required void Function(Action) vue,
    Future<void> Function(Action, Uint8List)? telecharge,
    Lecture? lis,
    String? bibliotheque,
  }) async {
    final h = Hote._(plateforme, vue, telecharge, lis);
    final tel = await plateforme.telephone();
    h._arrivees.listen(h._recois);
    h._isolat = await Isolate.spawn(_Poste.entre, (
      versMoi: h._arrivees.sendPort,
      site: site,
      bibliotheque: bibliotheque,
      dossier: tel.dossier,
      demarrage: {
        'hote': site.host,
        'demarrage': tel.demarrage,
        'marque': tel.marque,
        'modele': tel.modele,
        'systeme': tel.systeme,
        'app': tel.app,
      },
    ), errorsAreFatal: false);
    await h._pret.future;
    return h;
  }

  final Plateforme _plateforme;
  final void Function(Action) _vue;

  /// Écrit un bout d'un gros fichier là où la personne le veut.
  final Future<void> Function(Action, Uint8List)? _telecharge;

  /// Lit un fichier choisi par la personne, que seul le système sait rouvrir.
  final Lecture? _lis;
  final _arrivees = ReceivePort();
  final _pret = Completer<void>();
  final _attendues = <int, Completer<Action>>{};
  late final Isolate _isolat;
  late final SendPort _vers;
  var _suite = 0;

  /// Lève [Refus].
  Future<Action> demande(String quoi, [Action champs = const {}, Uint8List? octets]) {
    final n = ++_suite;
    dis(quoi, {...champs, 'n': n}, octets);
    return (_attendues[n] = Completer()).future;
  }

  /// Sans réponse : premier plan, arrière-plan, réseau revenu.
  void dis(String quoi, [Action champs = const {}, Uint8List? octets]) =>
      _vers.send(({...champs, 'e': quoi, 'o': ?(octets == null ? null : 0)}, [?octets]));

  Future<void> ferme() async {
    final fini = ReceivePort();
    _isolat.addOnExitListener(fini.sendPort);
    _vers.send(null);
    await fini.first;
    _arrivees.close();
    _refuse('absent');
  }

  void _refuse(String mot) {
    final l = _attendues.values.toList();
    _attendues.clear();
    for (final c in l) {
      c.completeError(Refus(mot));
    }
  }

  void _recois(Object? m) {
    switch (m) {
      case SendPort():
        _vers = m;
        _pret.complete();
      case (final Action a, final Uint8List? o):
        switch (a['a']) {
          case 'fin':
            final c = _attendues.remove(a['n']);
            final e = a['erreur'] as String?;
            e == null ? c?.complete({...a['ok'] as Action, 'octets': ?o}) : c?.completeError(Refus(e));
          case 'tombee':
            _refuse('interne');
          case 'cles':
            _systeme(a, () async {
              Future<Uint8List?> lis(String nom) async {
                try {
                  return await _plateforme.lis(nom);
                } on Perdue {
                  return null;
                }
              }

              final l = [await _plateforme.puce(), await lis('veille'), await lis('contenu')];
              return l;
            });
          case 'trousseau':
            _systeme(a, () async {
              await _plateforme.garde(a['nom'] as String, o);
              return true;
            });
          case 'puce':
            _systeme(a, () => _plateforme.puce(a['cle']! as String));
          case 'signer':
            _systeme(a, () => _plateforme.signe(o!, a['cle'] as String?));
          case 'puce_oublier':
            unawaited(_plateforme.oubliePuce(a['cle']! as String).onError((_, _) {}));
          case 'passkey':
            final options = a['options'] as String;
            _systeme(
              a,
              () => a['genre'] == 'creer' ? _plateforme.creePasskey(options) : _plateforme.utilisePasskey(options),
            );
          case 'telecharger':
            _systeme(a, () async {
              await _telecharge!(a, o!);
              return true;
            });
          case 'source_lire' || 'original_lire':
            _lisChoisi(a);
          default:
            _vue(a);
        }
    }
  }

  Future<void> _lisChoisi(Action a) async {
    final de = a['de']! as int, n = (a['fin']! as int) - de;
    ({Uint8List octets, int taille, int date})? l;
    try {
      l = await _lis?.call(a['chemin']! as String, de, n);
    } on Exception {
      l = null;
    }
    if (a['a'] == 'original_lire') {
      dis('original', {'n': a['n'], 'taille': ?l?.taille, 'date': ?l?.date}, l?.octets);
    } else {
      dis('octets', {'n': a['n']}, l?.octets.length == n ? l!.octets : null);
    }
  }

  /// Un échec du système ne dit que « non » : rien de ce qu'il raconte ne va plus loin.
  Future<void> _systeme(Action a, Future<Object?> Function() f) async {
    Object? r;
    try {
      r = await f();
    } on Exception {
      r = null;
    }
    _vers.send((a['a'], a['n'], r));
  }
}

/// Une trame du pont s'arrête à 32 Mio et 4 096 morceaux.
Iterable<List<MapEntry<String, Uint8List>>> _parLots(Iterable<MapEntry<String, Uint8List>> tout) sync* {
  var lot = <MapEntry<String, Uint8List>>[], taille = 0;
  for (final e in tout) {
    if (lot.length == 2000 || lot.isNotEmpty && taille + e.value.length > 8 << 20) {
      yield lot;
      (lot, taille) = ([], 0);
    }
    lot.add(e);
    taille += e.value.length;
  }
  if (lot.isNotEmpty) yield lot;
}

typedef Lecture = Future<({Uint8List octets, int taille, int date})> Function(String ref, int de, int n);
typedef _Depart = ({SendPort versMoi, Uri site, String? bibliotheque, String dossier, Action demarrage});

/// Dans l'isolat : fait les actions du moteur dans l'ordre, et lui rend ce qui arrive.
class _Poste {
  _Poste(this._d)
    : _moteur = Moteur(chemin: _d.bibliotheque),
      _gardes = Gardes.ouvre(Directory(_d.dossier)),
      _pieces = Pieces(_d.dossier),
      _reseau = Reseau(_d.site, _d.demarrage['app']! as String);

  static void entre(_Depart d) => sansJournal(() => _Poste(d)._commence());

  final _Depart _d;
  final Moteur _moteur;
  final Gardes _gardes;
  final Pieces _pieces;
  final Reseau _reseau;
  final _boite = ReceivePort();
  Timer? _reveil, _menage;
  var _pret = false, _chutes = 0;

  /// Le retour dans l'app auquel il reste à répondre.
  Object? _retour;

  /// Dates les plus récentes du serveur : redites à chaque événement, le moteur garde la bonne.
  int? _date;

  void _commence() {
    _reseau.onEtat = (oui) => _d.versMoi.send((<String, Object?>{'a': 'reseau', 'oui': oui}, null));
    _boite.listen(_recois);
    _d.versMoi.send(_boite.sendPort);
    _nettoie();
    _demandeCles();
  }

  void _demandeCles() {
    _pret = false;
    _d.versMoi.send((<String, Object?>{'a': 'cles', 'n': 0}, null));
  }

  void _recois(Object? m) {
    switch (m) {
      case null:
        _ferme();
      case (final Action e, final List<Uint8List> o):
        _donne(e, o);
        if (e['e'] == 'arriere') _compacte(tout: true);
        if (e['e'] case 'avant' || 'arriere') _retour = e['retour'];
        _devant();
      case ('cles', _, final List<Object?> l):
        _demarre(l[0]! as Uint8List, l[1] as Uint8List?, l[2] as Uint8List?);
      case ('cles', _, _):
        // Le trousseau ne répond pas encore (téléphone jamais déverrouillé) : plus tard.
        Timer(const Duration(seconds: 2), _demandeCles);
      case ('trousseau' || 'telecharger', final int n, final Object? ok):
        _donne({'e': 'range', 'n': n, 'ok': ok == true});
      case (_, final int n, final Object? o):
        _donne({'e': 'octets', 'n': n, 'o': ?(o == null ? null : 0)}, [?o as Uint8List?]);
    }
  }

  /// L'app est revenue, et le moteur a dit si la porte s'est refermée : elle peut se montrer.
  void _devant() {
    if (_retour == null || !_pret) return;
    _d.versMoi.send((<String, Object?>{'a': 'devant', 'retour': _retour}, null));
    _retour = null;
  }

  void _demarre(Uint8List puce, Uint8List? veille, Uint8List? contenu) {
    final cles = [puce, ?veille, ?contenu];
    _pret = true;
    // Sans la clé du contenu, la passkey rouvre le compte ; sans celle-ci, ou sans ce qui est gardé, il est à reconnecter.
    if (_gardes.refuse || veille == null && _gardes.ouvert) _d.versMoi.send((<String, Object?>{'a': 'perdues'}, null));
    // Sans tout ce qui est gardé, il repartirait d'un état ancien.
    for (final (e, o) in _relus) {
      if (_moteur.traite(e, o) == null) return _tombe();
    }
    _donne({
      ..._d.demarrage,
      'e': 'demarrer',
      'puce': 0,
      'veille': ?(veille == null ? null : 1),
      'contenu': ?(contenu == null ? null : cles.length - 1),
    }, cles);
    veille?.fillRange(0, veille.length, 0);
    contenu?.fillRange(0, contenu.length, 0);
    _devant();
  }

  /// Tout ce qui est gardé, en événements du moteur.
  Iterable<(Action, List<Uint8List>)> get _relus => [
    for (final l in _parLots(_gardes.tout.entries))
      (
        {
          'e': 'gardes',
          'l': [
            for (final (i, e) in l.indexed) [e.key, i],
          ],
        },
        [for (final e in l) e.value],
      ),
  ];

  void _donne(Action e, [List<Uint8List> o = const []]) {
    if (!_pret) {
      if (e['n'] case final int n when e['e'] != 'range' && e['e'] != 'octets' && e['e'] != 'http') {
        _rate(n);
      }
      return;
    }
    final r = _moteur.traite({...e, 't': horloge(), 'date': ?_date}, o);
    if (r != null) return _fais(r);
    if (e['n'] case final int n) _rate(n);
    // Un message refusé ne change rien ; une tête perdue ne répond plus à personne.
    if (_moteur.traite({'e': 'heure', 't': horloge()}) case final r?) {
      return _fais(r);
    }
    _tombe();
  }

  void _tombe() {
    _pret = false;
    // Les demandes que la tête perdue avait reçues.
    _d.versMoi.send((const <String, Object?>{'a': 'tombee'}, null));
    Timer(Duration(seconds: ++_chutes), _relance);
  }

  void _rate(int n) => _d.versMoi.send((<String, Object?>{'a': 'fin', 'n': n, 'erreur': 'interne'}, null));

  /// Tête neuve, avec ce qui est gardé.
  void _relance() {
    _reveil?.cancel();
    _moteur.renait();
    _demandeCles();
  }

  void _fais(Actions r) {
    final (actions, octets) = r;
    Uint8List? de(Action a) => a['o'] == null ? null : octets[a['o']! as int];
    // Les lots de suite partent au disque d'un coup ; rien d'autre ne se fait avant qu'ils y soient.
    final lots = <int>[];
    void assure() {
      if (lots.isEmpty) return;
      final gardes = _gardes.assure();
      for (final n in lots) {
        scheduleMicrotask(() => _donne({'e': 'range', 'n': n, 'ok': gardes}));
      }
      lots.clear();
      _nettoie();
    }

    for (final a in actions) {
      if (a['a'] == 'ranger') {
        final vider = (a['vider']! as List).cast<String>();
        _gardes.ecris([
          for (final x in (a['l']! as List).cast<List>()) (x[0] as String, x[1] == null ? null : octets[x[1] as int]),
        ], vider: vider);
        for (final e in vider) {
          _balaie(e, const {});
        }
        lots.add(a['n']! as int);
        continue;
      }
      assure();
      switch (a['a']) {
        case 'http':
          _demande(a, de(a));
        case 'segment':
          _segment(a, de(a));
        case 'source_lire' || 'original_lire' when !(a['chemin']! as String).startsWith('/'):
          _d.versMoi.send((a, null));
        case 'source_lire':
          _rends(a, Pieces.source(a['chemin']! as String, a['de']! as int, a['fin']! as int));
        case 'original_lire':
          final l = Pieces.original(a['chemin']! as String, a['de']! as int, a['fin']! as int);
          final r = l == null ? const <String, Object?>{} : {'o': 0, 'taille': l.taille, 'date': l.date};
          scheduleMicrotask(() => _donne({'e': 'original', 'n': a['n'], ...r}, [?l?.octets]));
        case 'piece_lire':
          _rends(a, _pieces.lis(a['dossier']! as String, a['de']! as int));
        case 'piece_ecrire':
          final ok = _pieces.ecris(a['dossier']! as String, a['de']! as int, de(a)!);
          scheduleMicrotask(() => _donne({'e': 'range', 'n': a['n'], 'ok': ok}));
        case 'pieces_garder':
          _balaie(a['pour']! as String, (a['l']! as List).cast<String>().toSet());
        case 'ws_ouvrir':
          final c = a['c']! as int;
          _reseau.ouvre(
            c,
            aPart: a['a_part'] as String?,
            ouverte: () => _donne({'e': 'ws_ouvert', 'c': c}),
            recu: (o) => _donne({'e': 'ws', 'c': c, 'o': 0}, [o]),
            ferme: (code) => _donne({'e': 'ws_ferme', 'c': c, 'code': code}),
          );
        case 'ws_envoyer':
          _reseau.envoie(a['c']! as int, de(a)!);
        case 'ws_fermer':
          _reseau.quitte(a['c']! as int);
        case 'reveil':
          _reveil?.cancel();
          final t = a['t'] as int?;
          _reveil = t == null ? null : Timer(Duration(milliseconds: t - horloge()), () => _donne({'e': 'heure'}));
        case 'media':
          _d.versMoi.send((
            {
              ...a,
              for (final k in const ['passe', 'cle'])
                if (a[k] case final int rang) k: octets[rang],
            },
            null,
          ));
        case 'relire':
          for (final (e, o) in _relus) {
            scheduleMicrotask(() => _donne(e, o));
          }
        case 'relancer':
          _relance();
        default:
          _d.versMoi.send((a, de(a)));
      }
    }
    assure();
  }

  Future<void> _demande(Action a, Uint8List? corps) async {
    final r = await _reseau.demande(
      a['methode']! as String,
      a['chemin']! as String,
      (a['entetes']! as Map).cast(),
      corps,
      aPart: a['a_part'] as String?,
    );
    if (r?.date case final d? when d > (_date ?? 0)) _date = d;
    _donne({'e': 'http', 'n': a['n'], 'statut': ?r?.statut, 'o': ?(r == null ? null : 0)}, [?r?.corps]);
  }

  Future<void> _segment(Action a, Uint8List? corps) async {
    final r = await _reseau.segment(
      a['methode']! as String,
      a['chemin']! as String,
      a['jeton']! as String,
      corps,
      max: a['max']! as int,
      aPart: a['a_part'] as String?,
    );
    _donne({'e': 'http', 'n': a['n'], 'statut': ?r?.statut, 'o': ?(r == null ? null : 0)}, [?r?.corps]);
  }

  void _rends(Action a, Uint8List? o) =>
      scheduleMicrotask(() => _donne({'e': 'octets', 'n': a['n'], 'o': ?(o == null ? null : 0)}, [?o]));

  void _balaie(String etiquette, Set<String> pieces) {
    try {
      _pieces.garde(etiquette, pieces);
    } on FileSystemException {
      // Au prochain passage.
    }
  }

  void _nettoie() {
    if (_gardes.mort) _menage ??= Timer(const Duration(seconds: 5), _compacte);
  }

  void _compacte({bool tout = false}) {
    _menage?.cancel();
    _menage = null;
    try {
      _gardes.compacte(tout: tout);
    } on FileSystemException {
      // Disque plein : au prochain effacement.
    }
  }

  void _ferme() {
    _reveil?.cancel();
    _menage?.cancel();
    _pret = false;
    _moteur.ferme();
    _reseau.ferme();
    _compacte(tout: true);
    _gardes.ferme();
    _boite.close();
    Isolate.exit();
  }
}
