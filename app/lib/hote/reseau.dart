import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

/// Réponse du serveur ; `date` : son en-tête, en ms depuis 1970.
typedef Recue = ({int statut, int? date, Uint8List corps});

/// Ce que le moteur demande au réseau, tel quel : un essai, sans redirection, sans cache ni cookie, sans
/// `Origin`, sans rien qui décrive le téléphone.
class Reseau {
  Reseau(this.site, this._app)
    : _http = HttpClient()
        ..userAgent = null
        ..autoUncompress = false
        ..idleTimeout = const Duration(seconds: 30)
        ..connectionTimeout = _patience
        ..findProxy = ((_) => 'DIRECT');

  /// `https://…`, sans chemin.
  final Uri site;
  final HttpClient _http;

  /// Le serveur refuse une app trop ancienne.
  final String _app;
  static const _version = 'X-Shh-App-Version';
  final _ws = <int, WebSocket>{};
  final _voulues = <int>{};

  static const _patience = Duration(seconds: 15);
  static const _corpsMax = 2 << 20, _trameMax = 64 << 10;

  /// Rien : pas de réponse, ou pas celle du serveur.
  Future<Recue?> demande(String methode, String chemin, Map<String, String> entetes, Uint8List? corps) async {
    HttpClientRequest? q;
    try {
      return await () async {
        q = await _http.openUrl(methode, site.replace(path: chemin));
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
          if (b.length > _corpsMax) throw const HttpException('');
        }
        return (statut: rep.statusCode, date: _date(rep.headers), corps: b.takeBytes());
      }().timeout(_patience * 2);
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
    required void Function() ouverte,
    required void Function(Uint8List) recu,
    required void Function(int code) ferme,
  }) async {
    _voulues.add(c);
    void finie(int code) {
      _ws.remove(c);
      if (_voulues.remove(c)) ferme(code);
    }

    final WebSocket w;
    try {
      w = await WebSocket.connect(
        site.replace(scheme: site.scheme == 'https' ? 'wss' : 'ws', path: '/api/boxes/ws').toString(),
        headers: {_version: _app},
        compression: CompressionOptions.compressionOff,
        customClient: _http,
      ).timeout(_patience);
    } on Exception {
      return finie(1006);
    }
    if (!_voulues.contains(c)) return unawaited(w.close());
    // Deux pings sans réponse, et la connexion est tenue pour morte : 40 s au plus.
    w.pingInterval = const Duration(seconds: 20);
    _ws[c] = w;
    ouverte();
    w.listen(
      (m) => m is Uint8List && m.length <= _trameMax ? recu(m) : w.close(WebSocketStatus.unsupportedData),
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
    _voulues.toList().forEach(quitte);
    _http.close(force: true);
  }
}
