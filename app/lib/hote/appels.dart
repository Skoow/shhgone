import '../modele/modele.dart';
import 'moteur.dart' show Action;

/// Le micro, la caméra et la connexion chiffrée d'un appel (conception `2027-01-01-appels-app-design.md` §3). Il fait
/// les ordres du moteur un par un, et coupe seul le son et l'image quand le bail donné par `permis` est passé.
abstract interface class MediaAppel {
  /// Ce que le média dit : au moteur, ou `voix`, la force du son reçu, de 0 à 1.
  set entend(void Function(Action) f);

  /// Ce qui suit un ordre en redit `ik`, `identite` et `paire` tels quels.
  Future<void> fais(Action ordre);
  Future<void> hautParleur(bool oui);
}

/// Une ligne de l'historique, sur ce téléphone seulement. Heures en ms.
typedef LigneAppel = ({String ik, SensAppel sens, int heure, int duree, bool video, bool neuf});

const _vieAppel = Duration(days: 30);

/// L'appel à l'écran et l'historique, tirés de ce que dit le moteur.
class Carnet {
  /// Du plus ancien au plus récent.
  List<LigneAppel> lignes = [];

  /// L'appel demandé l'a été en vidéo.
  var enVideo = false;

  /// L'appel suivi, tant que nous y sommes ou qu'il sonne ici.
  ({String ik, bool sortant, bool video, DateTime heure, DateTime? debut})? _suivi;

  /// Appelé sans réponse, jusqu'à ce que la personne ferme l'écran.
  ({String ik, bool video})? _sansReponse;
  Action? _vue;

  /// Vrai : l'historique a changé. [heure] : la date d'un instant de l'horloge du téléphone.
  bool lis(List<Action> vues, DateTime maintenant, DateTime Function(int) heure) {
    final v = vues.where((v) => v['sonnerie'] != null || _dedans(v)).firstOrNull;
    final s = _suivi;
    var ecrit = false;
    if (s != null && v?['ik'] != s.ik) {
      if (s.sortant && vues.any((v) => v['ik'] == s.ik && v['issue'] != null)) {
        _sansReponse = (ik: s.ik, video: s.video);
      }
      // Reçu et jamais relié : le moteur le dit manqué.
      if (s.sortant || s.debut != null) {
        _ajoute(s.ik, s.sortant ? .sortant : .entrant, s.heure, maintenant, video: s.video, depuis: s.debut);
        ecrit = true;
      }
      _suivi = null;
    }
    _vue = v;
    if (v == null) return ecrit;
    _sansReponse = null;
    final t = v['debut'] as int?, n = _suivi;
    final sortant = n?.sortant ?? v['sonnerie'] == null;
    _suivi = (
      ik: v['ik']! as String,
      sortant: sortant,
      video: n?.video ?? (sortant ? enVideo : v['sonnerie'] == true),
      heure: n?.heure ?? maintenant,
      debut: n?.debut ?? (t == null ? null : heure(t)),
    );
    return ecrit;
  }

  static bool _dedans(Action v) => v['etat'] == 'entree' || v['etat'] == 'dans';

  void manque(String ik, DateTime heure, DateTime maintenant, {required bool video}) =>
      _ajoute(ik, .manque, heure, maintenant, video: video);

  /// Refusé d'ici : ni pris ni manqué.
  void refuse(DateTime maintenant) {
    if (_suivi case final s?) _ajoute(s.ik, .entrant, s.heure, maintenant, video: s.video);
  }

  void _ajoute(
    String ik,
    SensAppel sens,
    DateTime heure,
    DateTime maintenant, {
    required bool video,
    DateTime? depuis,
  }) => lignes = [
    ...lignes.where((l) => !_perime(l, maintenant)),
    (
      ik: ik,
      sens: sens,
      heure: heure.millisecondsSinceEpoch,
      duree: depuis == null ? 0 : maintenant.difference(depuis).inMilliseconds,
      video: video,
      neuf: sens == SensAppel.manque,
    ),
  ];

  static bool _perime(LigneAppel l, DateTime maintenant) =>
      maintenant.millisecondsSinceEpoch - l.heure > _vieAppel.inMilliseconds;

  static String _id(LigneAppel l) => '${l.heure}.${l.ik}';

  List<Appel> historique(DateTime maintenant) => [
    for (final l in lignes.reversed)
      if (!_perime(l, maintenant))
        Appel(
          id: _id(l),
          avec: l.ik,
          sens: l.sens,
          heure: DateTime.fromMillisecondsSinceEpoch(l.heure),
          duree: Duration(milliseconds: l.duree),
          video: l.video,
          neuf: l.neuf,
        ),
  ];

  void vus() => lignes = [
    for (final l in lignes) (ik: l.ik, sens: l.sens, heure: l.heure, duree: l.duree, video: l.video, neuf: false),
  ];
  void efface(Set<String> ids) => lignes = [...lignes.where((l) => !ids.contains(_id(l)))];

  /// Ceux de [qui], et les échus. Vrai si quelque chose est parti.
  bool oublie(bool Function(String ik) qui, DateTime maintenant) {
    final avant = lignes.length;
    lignes = [...lignes.where((l) => !qui(l.ik) && !_perime(l, maintenant))];
    return lignes.length < avant;
  }

  /// Avec qui l'appel vit, et s'il attend ici une réponse.
  ({String ik, bool sonne, bool video})? get vif => switch ((_vue, _suivi)) {
    (final v?, final s?) => (ik: s.ik, sonne: !_dedans(v), video: s.video),
    _ => null,
  };

  /// La personne ferme un appel resté sans réponse. Faux : il n'y en avait pas.
  bool quitte() {
    final la = _sansReponse != null;
    _sansReponse = null;
    return la;
  }

  /// [moi] : mon identité.
  AppelDirect? ecran(Personne? Function(String) personne, {required String moi, required bool hautParleur}) {
    final s = _suivi, v = _vue, p = personne(_sansReponse?.ik ?? s?.ik ?? '');
    if (p == null) return null;
    if (_sansReponse case final r?) {
      return AppelDirect(avec: r.ik, etat: EtatDirect.sansReponse, gens: [p], video: r.video);
    }
    if (v == null || s == null) return null;
    final etat = !_dedans(v)
        ? EtatDirect.entrant
        : s.sortant && s.debut == null
        ? EtatDirect.sonne
        : EtatDirect.enCours;
    return AppelDirect(
      avec: s.ik,
      etat: etat,
      gens: [p],
      attendus: {if (etat == EtatDirect.sonne) s.ik},
      // Décroché, pas encore relié : le temps part de la sonnerie.
      debut: etat == EtatDirect.enCours ? s.debut ?? s.heure : null,
      video: s.video,
      hautParleur: hautParleur,
      coupe: v['micro'] != true,
      camera: v['camera'] == true,
      enregistre: switch (v['enregistre']) {
        'attend' => Enregistre.attend,
        'demande' => Enregistre.demande,
        'moi' => Enregistre.parMoi,
        'autre' => Enregistre.parAutre,
        'refus_moi' || 'refus_autre' => Enregistre.refuse,
        _ => Enregistre.non,
      },
      qui: v['enregistre'] == 'refus_moi' ? moi : s.ik,
    );
  }
}
