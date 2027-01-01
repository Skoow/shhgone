import 'dart:async';

/// [ou] : le groupe d'un lien, ou mes notes ; [quoi] : le lien, ou la note.
typedef Retrait = ({String ou, String quoi});

class _Etat {
  /// Rien : la demande est en route.
  Timer? prochain;

  /// Sans réponse, la demande se montre.
  Timer? patience;
  var tarde = false;
}

/// Les suppressions annulables : cachées aussitôt, envoyées après [delai], recommencées tant que le réseau manque.
/// Le moteur peut aussi garder la demande, et ne répondre qu'une fois le réseau revenu.
class Sursis {
  Sursis(this._efface, this._change);
  static const delai = Duration(seconds: 5), encore = Duration(seconds: 15);

  /// Faux : pas de réseau.
  final Future<bool> Function(Retrait) _efface;
  final void Function() _change;
  final _l = <Retrait, _Etat>{};

  Iterable<Retrait> get enCours => _l.keys;
  bool contient(String ou, String quoi) => _l.containsKey((ou: ou, quoi: quoi));
  bool cache(String ou, String quoi) => _l[(ou: ou, quoi: quoi)]?.tarde == false;
  bool tarde(String ou, String quoi) => _l[(ou: ou, quoi: quoi)]?.tarde ?? false;

  void pose(String ou, Iterable<String> quoi) {
    for (final q in quoi) {
      final r = (ou: ou, quoi: q);
      if (_l.containsKey(r)) continue;
      final e = _l[r] = _Etat();
      e.prochain = Timer(delai, () => _tente(r, e));
    }
    _change();
  }

  /// Trop tard une fois la demande partie.
  void annule(String ou, Iterable<String> quoi) {
    for (final q in quoi) {
      final r = (ou: ou, quoi: q), e = _l[r];
      if (e == null || e.prochain == null || e.tarde) continue;
      e.prochain!.cancel();
      _l.remove(r);
    }
    _change();
  }

  /// Ce que l'app fermée n'a pas pu finir.
  void reprends(Iterable<Retrait> l) {
    for (final r in l) {
      unawaited(_tente(r, _l[r] = _Etat()));
    }
  }

  /// Sans attendre : l'app passe derrière, ou revient.
  void presse() {
    for (final MapEntry(key: r, value: e) in [..._l.entries]) {
      if (e.prochain != null) unawaited(_tente(r, e));
    }
  }

  void vide() {
    for (final e in _l.values) {
      e.prochain?.cancel();
      e.patience?.cancel();
    }
    _l.clear();
  }

  Future<void> _tente(Retrait r, _Etat e) async {
    e.prochain?.cancel();
    e.prochain = null;
    e.patience ??= Timer(delai, () {
      e.tarde = true;
      _change();
    });
    final fait = await _efface(r);
    if (_l[r] != e) return;
    e.patience!.cancel();
    if (fait) {
      _l.remove(r);
    } else {
      e
        ..tarde = true
        ..prochain = Timer(encore, () => _tente(r, e));
    }
    _change();
  }
}
