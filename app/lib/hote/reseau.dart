import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

/// Réponse du serveur ; `date` : son en-tête, en ms depuis 1970.
typedef Recue = ({int statut, int? date, Uint8List corps});

/// Les boîtes et les fichiers ne se relient pas au compte : jamais sur une connexion de la session.
typedef _Lignes = ({HttpClient http, HttpClient boites, HttpClient fichiers});

/// Ce que le moteur demande au réseau, tel quel : un essai, sans redirection, sans cache ni cookie, sans
/// `Origin`, sans rien qui décrive le téléphone.
class Reseau {
  Reseau(this.site, this._app);

  static HttpClient _client() => HttpClient()
    ..userAgent = null
    ..autoUncompress = false
    ..idleTimeout = const Duration(seconds: 30)
    ..connectionTimeout = _patience
    ..findProxy = (_) => 'DIRECT';

  /// `https://…`, sans chemin.
  final Uri site;

  /// Par identité ajoutée, sous le nom que le moteur lui donne ; rien : le compte. Aucune connexion n'est partagée.
  final _lignes = <String?, _Lignes>{};
  _Lignes _de(String? aPart) => _lignes[aPart] ??= (http: _client(), boites: _client(), fichiers: _client());

  /// Le serveur refuse une app trop ancienne.
  final String _app;
  static const _version = 'X-Shh-App-Version';
  final _ws = <int, WebSocket>{};

  /// Un numéro peut servir de nouveau avant que l'ancienne connexion ait fini de se fermer.
  final _voulues = <int, Object>{};

  /// Le serveur répond, ou non depuis [_doute] : une reprise plus courte ne se dit pas.
  void Function(bool)? onEtat;
  var _joint = true;
  Timer? _coupure;
  static const _doute = Duration(seconds: 3);

  void _vu(bool oui) {
    if (oui) {
      _coupure?.cancel();
      _coupure = null;
      if (!_joint) onEtat?.call(_joint = true);
    } else if (_joint && _ws.isEmpty) {
      _coupure ??= Timer(_doute, () {
        _coupure = null;
        onEtat?.call(_joint = false);
      });
    }
  }

  static const _patience = Duration(seconds: 15);
  static const _corpsMax = 2 << 20, _trameMax = 1 << 20;

  /// Rien : pas de réponse, ou pas celle du serveur.
  Future<Recue?> demande(
    String methode,
    String chemin,
    Map<String, String> entetes,
    Uint8List? corps, {
    String? aPart,
  }) async {
    final r = await _essaie(_de(aPart).http, methode, chemin, entetes, corps, max: _corpsMax, patience: _patience * 2);
    _vu(r != null);
    return r;
  }

  /// Segment de fichier, sur des connexions qui ne portent rien du compte. Le serveur attend 5 min au plus.
  Future<Recue?> segment(
    String methode,
    String chemin,
    String jeton,
    Uint8List? corps, {
    required int max,
    String? aPart,
  }) => _essaie(
    _de(aPart).fichiers,
    methode,
    chemin,
    {'Authorization': 'Bearer $jeton', if (corps != null) 'Content-Type': 'application/octet-stream'},
    corps,
    max: max < 4096 ? 4096 : max,
    patience: const Duration(minutes: 5),
  );

  Future<Recue?> _essaie(
    HttpClient http,
    String methode,
    String chemin,
    Map<String, String> entetes,
    Uint8List? corps, {
    required int max,
    required Duration patience,
  }) async {
    HttpClientRequest? q;
    try {
      return await () async {
        q = await http.openUrl(methode, site.replace(path: chemin));
        final r = q!;
        r
          ..followRedirects = false
          ..headers.removeAll(HttpHeaders.acceptEncodingHeader);
        r.headers.set(_version, _app);
        entetes.forEach(r.headers.set);
        if (corps != null) {
          r
            ..contentLength = corps.length
            ..add(corps);
        }
        final rep = await r.close();
        final b = BytesBuilder(copy: false);
        await for (final x in rep) {
          b.add(x);
          if (b.length > max) throw const HttpException('');
        }
        return (statut: rep.statusCode, date: _date(rep.headers), corps: b.takeBytes());
      }().timeout(patience);
    } on Exception {
      q?.abort();
      return null;
    }
  }

  static int? _date(HttpHeaders h) {
    try {
      return h.date?.millisecondsSinceEpoch;
    } on HttpException {
      return null;
    }
  }

  /// Ouvre la connexion [c] ; [ferme] est appelé une fois, qu'elle se soit ouverte ou non.
  Future<void> ouvre(
    int c, {
    String? aPart,
    required void Function() ouverte,
    required void Function(Uint8List) recu,
    required void Function(int code) ferme,
  }) async {
    final elle = _voulues[c] = Object();
    bool voulue() => identical(_voulues[c], elle);
    void finie(int code) {
      if (!voulue()) return;
      _ws.remove(c);
      _voulues.remove(c);
      _vu(false);
      ferme(code);
    }

    final WebSocket w;
    try {
      w = await WebSocket.connect(
        site.replace(scheme: site.scheme == 'https' ? 'wss' : 'ws', path: '/api/boxes/ws').toString(),
        headers: {_version: _app},
        compression: CompressionOptions.compressionOff,
        customClient: _de(aPart).boites,
      ).timeout(_patience);
    } on Exception {
      return finie(1006);
    }
    if (!voulue()) return unawaited(w.close());
    // Deux pings sans réponse, et la connexion est tenue pour morte : 40 s au plus.
    w.pingInterval = const Duration(seconds: 20);
    _ws[c] = w;
    _vu(true);
    ouverte();
    w.listen(
      (m) {
        // Quittée : ses derniers messages ne sont plus pour personne.
        if (!voulue()) return;
        m is Uint8List && m.length <= _trameMax ? recu(m) : w.close(WebSocketStatus.unsupportedData);
      },
      onError: (_) {},
      onDone: () => finie(w.closeCode ?? 1006),
    );
  }

  void envoie(int c, Uint8List o) => _ws[c]?.add(o);

  /// À la demande du moteur : il n'en attend rien.
  void quitte(int c) {
    _voulues.remove(c);
    unawaited(_ws.remove(c)?.close(WebSocketStatus.normalClosure));
  }

  void ferme() {
    onEtat = null;
    _coupure?.cancel();
    _voulues.keys.toList().forEach(quitte);
    for (final l in _lignes.values) {
      l.http.close(force: true);
      l.boites.close(force: true);
      l.fichiers.close(force: true);
    }
  }
}
