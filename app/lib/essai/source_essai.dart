import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import '../commun/qr.dart';
import '../modele/camera.dart';
import '../modele/carte.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../modele/sursis.dart';
import '../theme/couleurs.dart';
import '../theme/theme_cree.dart';
import 'feuillet.dart';
import 'fond.dart';
import 'paysage.dart';
import 'plan.dart' as plan;

/// Une source en mémoire, avec des gens inventés : pour voir et essayer les écrans sans serveur.
/// Jamais lancée par `main.dart`.
class SourceEssai extends Source {
  SourceEssai({DateTime? heure, Set<Fonction>? branchees})
    : _fixe = heure,
      branchees = branchees ?? {...Fonction.values} {
    _seme();
  }

  @override
  final Set<Fonction> branchees;

  /// Ce qui demande le réseau ou l'autre téléphone échoue.
  var refuse = false;
  var _coupe = false;
  @override
  bool get horsReseau => _coupe;
  void coupeReseau(bool oui) {
    _coupe = oui;
    notifyListeners();
  }

  @override
  var clesPerdues = false;
  @override
  var sansCompte = false;
  @override
  var sessionFinie = false;
  @override
  Bannissement? banni;

  /// La réponse au changement de clé se perd.
  var perdue = false;

  DateTime? _fixe;
  void avance(Duration d) => _fixe = _fixe!.add(d);
  @override
  DateTime get maintenant => _fixe ?? DateTime.now();

  @override
  Personne get moi => _moi;
  var _moi = Personne(id: 'moi', nom: 'Hugo', compte: 'hugom', teinte: 212, depuis: DateTime(2024, 9));
  static final _gens = [
    Personne(id: 'awa', depuis: DateTime(2023, 2), nom: 'Awa', compte: 'awa', teinte: 340),
    Personne(
      id: 'lina',
      depuis: DateTime(2024, 3),
      nom: 'Lina',
      compte: 'lina',
      teinte: 8,
      verifiee: true,
      enLigne: true,
      favori: true,
    ),
    Personne(
      id: 'max',
      depuis: DateTime(2021, 12),
      nom: 'Max',
      compte: 'max34',
      teinte: 255,
      verifiee: true,
      favori: true,
      confort: Confort(genre: GenreNom.lettres, nom: [6, 3, 10]),
    ),
    Personne(id: 'noe', depuis: DateTime(2026, 2), nom: 'Noé', compte: 'noer', teinte: 165),
    Personne(id: 'papa', depuis: DateTime(2024, 11), nom: 'Papa', compte: 'papa_h', teinte: 140),
    Personne(
      id: 'sarah',
      depuis: DateTime(2025),
      nom: 'Sarah',
      compte: 'sarahb',
      teinte: 312,
      verifiee: true,
      favori: true,
      confort: Confort(pastille: 2, genre: GenreNom.degrade, nom: [2, 0]),
    ),
  ];
  static final _ecartes = [
    Personne(id: 'leo_v', depuis: DateTime(2025, 9), nom: 'Léo', compte: 'leo_v', teinte: 60),
    Personne(id: 'nadia', nom: 'Nadia', compte: 'nadia_k', teinte: 20),
  ];
  static const _ines = Personne(id: 'ines24', nom: 'Inès', compte: 'ines24', teinte: 195, jetable: true);
  static const _zoe = Personne(id: 'zoe_m', nom: 'Zoé', compte: 'zoe_m', teinte: 40);

  late final Map<String, Personne> _personnes = {
    for (final p in _gens) p.id: p,
    moi.id: moi,
    _zoe.id: _zoe,
    _ines.id: _ines,
    for (final p in _ecartes) p.id: p,
  };
  late final Map<String, Discussion> _discussions;
  late final Map<String, List<Message>> _fils;
  late List<Categorie> _categories;
  late List<Appel> _appels;
  late List<Demande> _demandes;
  var _reglages = const Reglages();
  var _suite = 0;

  static List<double> _onde(int n, double g) => [
    for (var i = 0; i < n; i++)
      .12 + .88 * (sin(i * 1.7 + g) * cos(i * .63 + g * 2)).abs() * (.5 + .5 * sin((i + .5) / n * pi)),
  ];

  void _seme() {
    final n = maintenant, j = DateTime(n.year, n.month, n.day);
    DateTime le(int jours, int h, int m) => j.subtract(Duration(days: jours)).add(Duration(hours: h, minutes: m));
    Personne p(String id) => _personnes[id]!;

    final karim = Personne(id: 'karim7', depuis: DateTime(2026, 11), nom: 'Karim', compte: 'karim7', teinte: 280);
    final rando = Discussion(id: 'rando', nom: 'Rando', apercu: const Apercu(''), heure: n, groupe: true);
    _demandes = [
      Demande(p('lina'), '', groupe: rando),
      const Demande(_ines, "On s'est vus à l'expo dimanche."),
      Demande(karim, 'Je suis le voisin du dessus.'),
    ];

    final liste = [
      Discussion(
        id: 'max',
        nom: 'Max',
        membres: [p('max')],
        epinglee: true,
        heure: le(0, 16, 20),
        apercu: const Apercu('Le dossier est parti', etat: EtatEnvoi.vu),
      ),
      Discussion(
        id: 'lina',
        nom: 'Lina',
        membres: [p('lina')],
        nonLus: 6,
        heure: le(0, 18, 6),
        apercu: const Apercu('Le code de la porte : 4817'),
      ),
      Discussion(
        id: 'papa',
        nom: 'Papa',
        membres: [p('papa')],
        nonLus: 1,
        systeme: true,
        heure: le(0, 18, 2),
        apercu: const Apercu('A vu ma position', icone: 'map-pin'),
      ),
      Discussion(
        id: 'famille',
        nom: 'Famille',
        groupe: true,
        membres: [moi, p('papa'), p('max'), p('sarah')],
        admins: {moi.id},
        entrees: const [
          Demande(Personne(id: 'marie_d', nom: 'Marie', compte: 'marie_d', teinte: 330), ''),
          Demande(
            Personne(id: 'marius', nom: 'Marius', compte: 'marius', teinte: 120),
            'Retiré du groupe le 2\u00A0déc.',
          ),
        ],
        nonLus: 2,
        heure: le(0, 17, 48),
        apercu: const Apercu('Papa : on mange à 20 h'),
      ),
      Discussion(
        id: 'lac',
        nom: 'Week-end au lac',
        groupe: true,
        membres: [moi, p('lina'), p('noe'), p('ines24')],
        admins: {'lina'},
        part: .55,
        heure: le(0, 17, 31),
        apercu: const Apercu('Noé : je prends la tente'),
      ),
      Discussion(
        id: 'awa',
        nom: 'Awa',
        membres: [p('awa')],
        nonLus: 1,
        heure: le(1, 21, 10),
        apercu: const Apercu('Photo à vue unique', icone: 'camera'),
      ),
      Discussion(
        id: 'club',
        nom: 'Club photo',
        groupe: true,
        canal: true,
        membres: [moi, p('sarah'), p('max')],
        admins: {'sarah'},
        nonLus: 1,
        heure: le(1, 19, 2),
        apercu: const Apercu('Sarah : sortie samedi à 9 h'),
      ),
      Discussion(
        id: Discussion.idNotes,
        nom: 'Notes pour moi',
        apercu: const Apercu('Code du garage'),
        heure: le(4, 9, 12),
      ),
      Discussion(
        id: 'noe',
        nom: 'Noé',
        membres: [p('noe')],
        heure: le(1, 12, 40),
        apercu: const Apercu('On se voit demain ?', etat: EtatEnvoi.recu),
      ),
      Discussion(
        id: 'sarah',
        nom: 'Sarah',
        membres: [p('sarah')],
        finDans: const Duration(days: 5),
        heure: le(4, 10, 0),
        apercu: const Apercu("Je t'envoie l'adresse", etat: EtatEnvoi.envoye),
      ),
    ];
    _discussions = {for (final d in liste) d.id: d};

    Message m(
      String de,
      int h,
      int min,
      Contenu c, {
      double? reste,
      Duration duree = const Duration(hours: 1),
      EtatEnvoi etat = EtatEnvoi.vu,
      Map<String, String> reactions = const {},
      (String, DateTime)? epingle,
    }) => Message(
      id: 'm${_suite++}',
      de: de,
      heure: le(0, h, min),
      contenu: c,
      etat: etat,
      lu: de == 'moi' && etat == EtatEnvoi.vu ? le(0, h, min + 1) : null,
      duree: duree,
      fin: reste == null ? null : n.add(duree * reste),
      reactions: {
        for (final e in reactions.entries) e.key: {e.value},
      },
      epingle: epingle,
    );
    _fils = {
      'lina': [
        m('lina', 18, 1, const Texte('Tu arrives vers quelle heure ce soir ?'), reste: .8),
        m(
          'moi',
          18,
          2,
          const Texte('Vers 20 h, je prends le dessert'),
          reste: .36,
          epingle: ('lina', n.add(const Duration(hours: 17))),
        ),
        m('moi', 18, 2, Photo(paysage), reste: .72, reactions: {'lina': '❤'}),
        m(
          'lina',
          18,
          5,
          Vocal(
            const Duration(seconds: 14),
            _onde(30, 1),
            texte: "On se retrouve devant la gare à 19 h, j'ai les billets.",
          ),
        ),
        m('lina', 18, 5, const Texte('Parfait, merci !'), reste: .93, reactions: {'moi': '😂'}),
        m('lina', 18, 5, const FicheContact(_zoe), reste: .92),
        m('lina', 18, 6, const Texte('Le code de la porte : 4817'), reste: .45),
      ],
      'max': [
        m('max', 16, 12, const Texte("Tu as pu l'envoyer ?"), reste: .1),
        m('max', 16, 14, const Document('Devis.pdf', 2400000, ref: 'devis', etat: EtatFichier.aTelecharger), reste: .3),
        m(
          'max',
          16,
          15,
          const Document('Contrat.pdf', 1100000, ref: 'contrat', etat: EtatFichier.aTelecharger, vueUnique: true),
        ),
        m('moi', 16, 20, const Texte('Le dossier est parti'), reste: .3, reactions: {'max': '👍'}),
      ],
      'famille': [
        m('moi', 17, 40, const Texte("Je m'occupe du dessert"), reste: .6),
        m(
          'max',
          17,
          44,
          const Texte("J'apporte le pain"),
          reste: .8,
          reactions: {'papa': '❤', 'moi': '❤', 'sarah': '🙏'},
        ),
        m(
          'max',
          17,
          45,
          Sondage(
            'Dimanche, on fait quoi ?',
            const [
              Reponse('Le lac', {'moi', 'papa'}),
              Reponse('Un ciné', {'max'}),
              Reponse('Rien du tout', {}),
            ],
            fin: DateTime(n.year, n.month, n.day + 1, 12),
            ouvert: n.subtract(const Duration(hours: 6)),
            inscrits: 4,
          ),
        ),
        m('papa', 17, 48, const Texte('On mange à 20 h'), reste: 1),
      ],
      'papa': [
        m('papa', 17, 40, const Texte('Tu rentres dîner ?'), reste: .7),
        m('moi', 17, 52, const Texte('Oui, je pars à 18 h'), reste: .8),
        m('papa', 18, 2, const Avis('map-pin', 'Papa a vu ma position')),
      ],
      'lac': [
        m('noe', 17, 19, const Avis('hourglass-medium', 'Groupe éphémère', 'effacé chez tous à la fin')),
        m('lina', 17, 20, const Texte('On part vendredi à 18 h ?'), duree: const Duration(days: 1), reste: .9),
        m('moi', 17, 24, const Texte('Parfait pour moi'), reste: .9, reactions: {'lina': '👍', 'noe': '👍'}),
        m('noe', 17, 31, const Texte('Je prends la tente'), reste: .95),
      ],
      'awa': [m('awa', 21, 10, const Photo(null, vueUnique: true))],
      'club': [m('sarah', 19, 2, const Texte('Sortie samedi à 9 h'))],
      Discussion.idNotes: [
        Message(
          id: 'm${_suite++}',
          de: 'moi',
          heure: le(4, 18, 20),
          contenu: const Texte('Week-end au lac\nTente\nLampe\nDuvets'),
          coches: const [true, false, false],
        ),
        Message(
          id: 'm${_suite++}',
          de: '',
          heure: le(1, 18, 40),
          contenu: const Texte('Ma nouvelle adresse : 12 rue du Lac'),
          garde: true,
        ),
        m('moi', 9, 12, const Texte('Code du garage')),
      ],
      'noe': [
        m('noe', 12, 31, RendezVous('Concert', le(0, 22, 0))),
        m('moi', 12, 40, const Texte('On se voit demain ?'), etat: EtatEnvoi.recu),
      ],
      'sarah': [
        m(
          'sarah',
          9,
          52,
          Vocal(
            const Duration(seconds: 18),
            _onde(30, 9),
            texte: 'Je suis arrivée, rappelle quand tu peux',
            repondeur: true,
          ),
        ),
        m('moi', 10, 0, const Texte("Je t'envoie l'adresse"), etat: EtatEnvoi.envoye),
        m('sarah', 10, 2, const ThemePropose(Teinte.foret)),
      ],
    };
    _categories = [
      const Categorie('Conversations', auto: TypeAuto.personnes),
      const Categorie('Groupes', auto: TypeAuto.groupes),
      const Categorie('Travail', icone: 6, couleur: 5, discussions: {'max', 'noe'}),
      const Categorie('Amis', icone: 5, couleur: 7, discussions: {'lina', 'awa', 'club'}),
    ];
    _appels = [
      Appel(
        id: 'a1',
        avec: 'lina',
        sens: SensAppel.entrant,
        heure: le(0, 17, 20),
        duree: const Duration(minutes: 12),
        enregistrement: Vocal(const Duration(minutes: 12), _onde(42, 6)),
      ),
      Appel(
        id: 'a2',
        avec: 'max',
        sens: SensAppel.sortant,
        heure: le(0, 14, 5),
        duree: const Duration(minutes: 3),
        video: true,
      ),
      Appel(id: 'a3', avec: 'awa', sens: SensAppel.manque, heure: le(1, 21, 12), neuf: true),
      Appel(
        id: 'a7',
        avec: 'lina',
        sens: SensAppel.sortant,
        heure: le(3, 20, 11),
        duree: const Duration(minutes: 26),
        enregistrement: Vocal(const Duration(minutes: 26), _onde(42, 3), nom: 'Problème de tuyau'),
      ),
      Appel(id: 'a8', avec: 'lina', sens: SensAppel.manque, heure: le(3, 12, 40)),
      Appel(id: 'a4', avec: 'sarah', sens: SensAppel.repondeur, heure: le(4, 19, 30)),
      Appel(
        id: 'a5',
        avec: 'famille',
        sens: SensAppel.entrant,
        heure: le(4, 11, 2),
        duree: const Duration(minutes: 41),
        video: true,
      ),
      Appel(id: 'a6', avec: 'noe', sens: SensAppel.entrant, heure: le(5, 16, 45), duree: const Duration(minutes: 8)),
    ];
  }

  late var _identites = [
    Identite(_moi, 'Perso', 0xFF2563D9),
    const Identite(
      Personne(id: 'h_martin', nom: 'Hugo Martin', compte: 'h_martin', teinte: 120),
      'Travail',
      0xFF0B8457,
      nonLus: 4,
    ),
    Identite(
      const Personne(id: 'velo_7k2', nom: 'Vélo à vendre', compte: 'velo_7k2', teinte: 240, jetable: true),
      'Jetable',
      0xFFDB4A12,
      nonLus: 1,
      vie: const Duration(days: 7),
      fin: maintenant.add(const Duration(days: 5, hours: 14)),
    ),
  ];
  var _active = 0;

  /// Ce que chaque identité voit ; rien : tout.
  final _dAilleurs = <String, Set<String>>{
    'h_martin': {'max', 'club'},
    'velo_7k2': {'noe'},
  };

  /// L'identité du moment garde l'identifiant « moi » : les discussions inventées sont les mêmes pour toutes.
  @override
  List<Identite> get identites => [
    for (final (i, x) in _identites.indexed) i == _active ? x.avec(personne: _moi, nonLus: 0) : x,
  ];

  int _rang(String compte) => identites.indexWhere((i) => i.personne.compte == compte);
  void _changeIdentite(String compte, Identite Function(Identite) f) {
    final n = _rang(compte);
    _identites = [for (final (i, x) in _identites.indexed) i == n ? f(x) : x];
    notifyListeners();
  }

  @override
  void choisisIdentite(String compte) => _direct != null ? suite?.call(Suite.enAppel) : _choisis(compte);

  bool _refuseDit() {
    if (refuse) suite?.call(Suite.ratee);
    return refuse;
  }

  void _choisis(String compte) {
    _identites[_active] = _identites[_active].avec(
      personne: Personne(
        id: _moi.compte,
        nom: _moi.nom,
        compte: _moi.compte,
        teinte: _moi.teinte,
        photo: _moi.photo,
        depuis: _moi.depuis,
        jetable: _moi.jetable,
      ),
      nonLus: 0,
    );
    _active = _rang(compte);
    final p = _identites[_active].personne;
    _personnes[moi.id] = _moi = Personne(
      id: 'moi',
      nom: p.nom,
      compte: p.compte,
      teinte: p.teinte,
      photo: p.photo,
      jetable: p.jetable,
      depuis: p.depuis,
    );
    notifyListeners();
  }

  @override
  bool peutCreer({required bool jetable}) =>
      _identites.where((i) => (i.fin != null) == jetable).length < (jetable ? 1 : 2);
  @override
  Future<bool> creeIdentite(String nom, {Duration? vie}) async {
    if (_refuseDit()) return false;
    final compte = '${vie == null ? '' : 'j-'}${_suite++}k7x';
    _identites = [
      ..._identites,
      Identite(
        Personne(id: compte, nom: nom, compte: compte, teinte: 60.0 * _identites.length, jetable: vie != null),
        vie == null ? 'Nouvelle' : 'Jetable',
        const [0xFF6C4FE0, 0xFF0B7A75, 0xFF2563D9][_suite % 3],
        vie: vie,
        fin: vie == null ? null : maintenant.add(vie),
      ),
    ];
    _dAilleurs[compte] = {};
    _choisis(compte);
    return true;
  }

  @override
  void prolongeIdentite(String compte) {
    if (!_refuseDit()) _changeIdentite(compte, (i) => i.prolongee < Identite.prolongations ? i.prolonge() : i);
  }

  @override
  void supprimeIdentite(String compte) {
    if (_refuseDit()) return;
    final ici = _rang(compte) == _active, n = _rang(compte);
    if (ici) _choisis(_identites.first.personne.compte);
    final garde = _identites[_active];
    _identites = [..._identites]..removeAt(n);
    _active = _identites.indexOf(garde);
    notifyListeners();
  }

  @override
  Future<bool> metsHorsLigne(String compte, bool oui) async {
    if (_refuseDit()) return false;
    _changeIdentite(compte, (i) => i.avec(horsLigne: oui));
    return true;
  }

  @override
  void silence(DateTime? jusqua) {
    _identites[0] = _identites[0].avec(silence: () => jusqua);
    notifyListeners();
  }

  @override
  void couleurIdentite(String compte, int couleur) => _changeIdentite(compte, (i) => i.avec(couleur: couleur));

  @override
  Reglages get reglages => _reglages;
  @override
  void regle(Reglages r) {
    _reglages = r;
    notifyListeners();
  }

  @override
  List<Personne> get contacts => [
    for (final g in _gens)
      if (!_bloques.containsKey(g.id)) _personnes[g.id]!,
    for (final id in _adoptes)
      if (!_bloques.containsKey(id)) _personnes[id]!,
  ];
  final _adoptes = <String>{};

  @override
  Future<bool> adopte(String id) async {
    if (refuse) return false;
    _adoptes.add(id);
    _change(id, (d) => d.avec(debut: () => null));
    return true;
  }

  @override
  List<Demande> get demandes => _demandes;
  @override
  void repondsDemande(Demande d, {required bool accepte}) {
    _demandes = [..._demandes]..remove(d);
    notifyListeners();
  }

  final _demandees = <String>{};
  @override
  Future<bool> demande(Personne p) async {
    if (refuse) return false;
    _demandees.add(p.id);
    if (_discussions.containsKey(p.id)) _change(p.id, (d) => d.avec(debut: () => Debut.attente));
    notifyListeners();
    return true;
  }

  @override
  Future<bool> ecrisDemande(Personne p, String mot) => demande(p);

  @override
  bool demandee(String id) => _demandees.contains(id);

  @override
  void favori(String id, bool oui) {
    _personnes[id] = _personnes[id]!.avec(favori: oui);
    notifyListeners();
  }

  /// Épinglées, puis non lues, puis les autres ; dans chaque bloc, la plus récente d'abord.
  @override
  List<Discussion> get discussions {
    int bloc(Discussion d) => d.epinglee
        ? 0
        : d.nonLus > 0
        ? 1
        : 2;
    return [
      for (final d in _discussions.values)
        if (!d.cachee &&
            !d.notes &&
            d.debut != Debut.neuve &&
            !_archivees.contains(d.id) &&
            (_dAilleurs[_moi.compte]?.contains(d.id) ?? true))
          _ferme(d),
    ]..sort((a, b) => a.epinglee != b.epinglee ? bloc(a) - bloc(b) : b.heure.compareTo(a.heure));
  }

  final _archivees = <String>{};
  @override
  List<Discussion> get archivees => [
    for (final d in _discussions.values)
      if (_archivees.contains(d.id) && !d.cachee) _ferme(d),
  ];
  @override
  void archive(String discussion, bool oui) {
    oui ? _archivees.add(discussion) : _archivees.remove(discussion);
    notifyListeners();
  }

  /// Un message de l'autre, maintenant.
  void arriveMessage(String discussion, Contenu c) {
    final d = _discussions[discussion]!;
    _archivees.remove(discussion);
    _fils[discussion] = [
      ..._lus(discussion),
      Message(id: 'm${_suite++}', de: d.membres.last.id, heure: maintenant, contenu: c, duree: d.duree),
    ];
    _change(discussion, (d) => d.avec(heure: maintenant, apercu: Apercu(enMots(c)), nonLus: d.nonLus + 1));
  }

  final _duos = <String, ({Object theme, bool accepte, Object? mien})>{};
  @override
  ({Object theme, bool accepte, Object? mien})? themeDuo(String discussion) => _duos[discussion];
  @override
  Object? themeDeLAutre(String discussion) => discussion == 'lina' ? Teinte.petale : Teinte.foret;
  final _dejaDuo = <String, List<Object>>{
    'lina': [Teinte.petale, Teinte.ocean],
  };
  @override
  List<Object> themesDuo(String discussion) => _dejaDuo[discussion] ?? const [];

  Object? _mien(String d) => _discussions[d]?.theme ?? _discussions[d]?.teinte;
  void _habille(String d, Object? t) => t is ThemeCree ? metsTheme(d, t) : changeTeinte(d, t as Teinte?);

  @override
  void proposeTheme(String discussion, Object theme) {
    finisThemeDuo(discussion);
    _duos[discussion] = (theme: theme, accepte: false, mien: _mien(discussion));
    notifyListeners();
    if (_fixe == null) Timer(const Duration(seconds: 3), () => accepteTheme(discussion));
  }

  void accepteTheme(String discussion) {
    final p = _duos[discussion];
    if (p != null && !p.accepte) _aDeux(discussion, p.theme);
  }

  void _aDeux(String d, Object t) {
    final mien = _mien(d);
    _habille(d, t);
    _duos[d] = (theme: t, accepte: true, mien: mien);
    _dejaDuo[d] = [t, ...themesDuo(d).where((x) => x != t)];
    _pose(d, Avis('palette', 'Thème synchronisé', '« ${nomDuTheme(t)} »'));
  }

  @override
  void finisThemeDuo(String discussion) {
    final p = _duos.remove(discussion);
    if (p == null) return;
    if (!p.accepte) return notifyListeners();
    _habille(discussion, p.mien);
    _pose(discussion, const Avis('palette', 'Chacun son thème', 'Désynchronisé par vous'));
  }

  @override
  void repondsTheme(String discussion, String message, {required bool accepte}) {
    final t = _fils[discussion]!.firstWhere((m) => m.id == message).contenu as ThemePropose;
    efface(discussion, message, partout: false);
    if (accepte) _aDeux(discussion, t.theme);
  }

  Discussion _ferme(Discussion d) =>
      d.verrouillee ? d.avec(apercu: const Apercu('Verrouillée', icone: 'lock-simple')) : d;

  String? _ouverte, _codeDiscussions, _codeSecret;
  var _montre = false;
  @override
  bool get codeDiscussions => _codeDiscussions != null || reglages.rang(Choix.ouverture) == 0;
  @override
  Future<void> poseCodeDiscussions(String code) async => _codeDiscussions = code;
  @override
  void verrouilleDiscussion(String discussion) => _change(discussion, (d) => d.avec(verrouillee: true));
  Future<bool> _prouveDiscussion(DemandeCode demande) async {
    final m = reglages.rang(Choix.ouverture);
    return (m == 1 || await prouve()) && (m == 0 || await demande((c) async => c == _codeDiscussions));
  }

  @override
  Future<bool> retireVerrou(String discussion, DemandeCode demande) async {
    final oui = await _prouveDiscussion(demande);
    if (oui) _change(discussion, (d) => d.avec(verrouillee: false));
    return oui;
  }

  @override
  Future<bool> ouvreVerrou(String discussion, DemandeCode demande) async {
    final oui = await _prouveDiscussion(demande);
    if (oui) _ouverte = discussion;
    return oui;
  }

  @override
  void refermeVerrou(String discussion) => _ouverte = _ouverte == discussion ? null : _ouverte;

  @override
  int get codeSecret => _codeSecret?.length ?? 0;
  @override
  Future<bool> poseCodeSecret(String code) async {
    _codeSecret = code;
    notifyListeners();
    return true;
  }

  @override
  void cacheDiscussion(String discussion, bool oui) {
    _montre = false;
    _change(discussion, (d) => d.avec(cachee: oui));
  }

  @override
  List<Discussion> get cachees => [
    if (_montre)
      for (final d in _discussions.values)
        if (d.cachee) _ferme(d),
  ];
  @override
  Future<void> montreCachees(String saisi) async {
    if (_codeSecret == null || saisi != _codeSecret) return;
    _montre = true;
    notifyListeners();
  }

  @override
  void recache() {
    if (!_montre) return;
    _montre = false;
    notifyListeners();
  }

  @override
  void changePhoto(Uint8List image) {
    _personnes[moi.id] = _moi = _moi.avec(photo: image);
    notifyListeners();
  }

  @override
  void videDiscussion(String discussion) {
    _fils[discussion] = [];
    notifyListeners();
  }

  @override
  void nettoieIci(String discussion) => videDiscussion(discussion);

  @override
  void supprimeDiscussion(String discussion) {
    _discussions.remove(discussion);
    _fils.remove(discussion);
    notifyListeners();
  }

  var _signales = 0;
  @override
  bool get peutSignaler => _signales < 3;
  @override
  void signaleAvec(String id, String motif, String texte, List<Uint8List> photos) => _signales++;
  @override
  Future<List<Uint8List>> photos(int max) async => [paysage, paysage].take(max).toList();

  @override
  List<Categorie> get categories => _categories;
  @override
  void rangeCategories(List<Categorie> l) {
    _categories = [...l.take(Categorie.max)];
    notifyListeners();
  }

  @override
  Discussion? discussion(String id) => _discussions[id];

  @override
  bool commence(String membre) {
    if (_discussions.containsKey(membre)) return true;
    if (_bloques.containsKey(membre)) return false;
    if (!_discussions.values.any((d) => d.groupe && !d.canal && d.membres.any((m) => m.id == membre))) return false;
    final p = _personnes[membre]!;
    _discussions[membre] = Discussion(
      id: membre,
      nom: p.nom,
      membres: [p],
      heure: DateTime(0),
      apercu: const Apercu(''),
      debut: Debut.neuve,
    );
    return true;
  }

  /// Un membre d'un groupe commun, hors contacts, m'écrit le premier.
  void recoisPremier(String membre, String texte) {
    commence(membre);
    _fils[membre] = [Message(id: Message.idPremier, de: membre, heure: maintenant, contenu: Texte(texte))];
    _change(membre, (d) => d.avec(debut: () => Debut.recue, nonLus: 1, heure: maintenant, apercu: Apercu(texte)));
  }

  @override
  Personne? personne(String id) => _personnes[id];

  void _change(String id, Discussion Function(Discussion) f) {
    final d = _discussions[id];
    if (d == null) return;
    _discussions[id] = f(d);
    notifyListeners();
  }

  @override
  void marqueLue(String discussion) {
    if ((_discussions[discussion]?.nonLus ?? 0) > 0) _change(discussion, (d) => d.avec(nonLus: 0, systeme: false));
  }

  @override
  void epingleDiscussion(String discussion, bool oui) => _change(discussion, (d) => d.avec(epinglee: oui));
  @override
  void changeDuree(String discussion, Duration d) => _change(discussion, (x) => x.avec(duree: d));

  @override
  void changeNotif(String discussion, int? rang) => _change(discussion, (d) => d.avec(notif: () => rang));
  @override
  void changeTeinte(String discussion, Teinte? t) {
    _duos.remove(discussion);
    _change(discussion, (d) => d.avec(teinte: () => t, theme: () => null));
  }

  @override
  bool get peutCreerTheme => true;

  @override
  List<ThemeCree> themes = const [];

  @override
  void gardeTheme(ThemeCree t, {String? discussion}) {
    final neuf = !themes.any((x) => x.id == t.id);
    themes = [if (neuf) t, for (final x in themes) x.id == t.id ? t : x];
    if (!neuf) {
      for (final d in _discussions.values.where((d) => d.theme?.id == t.id).toList()) {
        _discussions[d.id] = d.avec(theme: () => t);
      }
    }
    discussion != null ? metsTheme(discussion, t) : regle(_reglages.avec(theme: t));
  }

  @override
  void metsTheme(String discussion, ThemeCree t) {
    _duos.remove(discussion);
    _change(discussion, (d) => d.avec(teinte: () => null, theme: () => t));
  }

  @override
  VoidCallback supprimeTheme(ThemeCree t) {
    final avant = themes;
    final portent = [
      for (final d in _discussions.values)
        if (d.theme?.id == t.id) d.id,
    ];
    themes = [
      for (final x in themes)
        if (x.id != t.id) x,
    ];
    for (final d in portent) {
      changeTeinte(d, null);
    }
    final mis = _reglages.theme?.id == t.id;
    mis ? regle(_reglages.avec(teinte: _reglages.teinte)) : notifyListeners();
    return () {
      themes = avant;
      for (final d in portent) {
        metsTheme(d, t);
      }
      mis ? regle(_reglages.avec(theme: t)) : notifyListeners();
    };
  }

  @override
  Future<String?> creeGroupe(String nom, Set<String> membres, {Duration? vie, bool cacheComptes = false}) async =>
      _cree(nom, membres, vie, canal: false);
  @override
  Future<String?> creeCanal(String nom, Set<String> membres, {Duration? vie, bool cacheComptes = true}) async =>
      _cree(nom, membres, vie, canal: true);

  String? _cree(String nom, Set<String> membres, Duration? vie, {required bool canal}) {
    if (refuse) return null;
    final id = 'g${_suite++}', n = maintenant;
    _fils[id] = [
      if (vie != null)
        Message(
          id: 'm${_suite++}',
          de: moi.id,
          heure: n,
          contenu: Avis('hourglass-medium', '${canal ? 'Canal' : 'Groupe'} éphémère', 'effacé chez tous à la fin'),
        ),
    ];
    _discussions[id] = Discussion(
      id: id,
      nom: nom,
      groupe: true,
      canal: canal,
      heure: n,
      apercu: canal
          ? const Apercu('Canal créé', icone: 'megaphone-simple')
          : const Apercu('Groupe créé', icone: 'users-three'),
      membres: [moi],
      admins: {moi.id},
      invites: {for (final m in membres) _personnes[m]!},
      part: vie == null ? null : 1,
      finDans: vie,
    );
    notifyListeners();
    return id;
  }

  @override
  void renommeGroupe(String groupe, String nom) => _change(groupe, (d) => d.avec(nom: nom));
  @override
  void proposeDuree(String groupe, Duration d) => _change(groupe, (x) => x.avec(dureeProposee: d));
  @override
  void invite(String groupe, Set<String> personnes) =>
      _change(groupe, (d) => d.avec(invites: {...d.invites, for (final p in personnes) _personnes[p]!}));
  @override
  void repondsEntree(String groupe, Demande e, {required bool accepte}) => _change(
    groupe,
    (d) => d.avec(entrees: [...d.entrees]..remove(e), membres: [...d.membres, if (accepte) e.personne]),
  );
  @override
  void administre(String groupe, String personne, bool oui) =>
      _change(groupe, (d) => d.avec(admins: oui ? {...d.admins, personne} : d.admins.difference({personne})));
  @override
  void retire(String groupe, String personne) => _change(
    groupe,
    (d) => d.avec(
      membres: [
        for (final m in d.membres)
          if (m.id != personne) m,
      ],
      admins: d.admins.difference({personne}),
    ),
  );
  @override
  void quitte(String groupe) {
    _discussions.remove(groupe);
    _fils.remove(groupe);
    notifyListeners();
  }

  @override
  void regleGroupe(String groupe, {bool? membresInvitent, bool? accord}) =>
      _change(groupe, (d) => d.avec(membresInvitent: membresInvitent, accord: accord));

  @override
  List<LienGroupe> liensGroupe(String groupe) => [
    for (final l in _liens[groupe] ?? const <LienGroupe>[])
      if (l.fin.isAfter(maintenant) && !_sursis.cache(groupe, l.lien)) l,
  ];
  final _liens = <String, List<LienGroupe>>{};
  void _poseLiens(String groupe, List<LienGroupe> l) {
    _liens[groupe] = l;
    notifyListeners();
  }

  @override
  Future<LienGroupe?> creeLien(String groupe, Duration duree, {bool unique = false, String nom = ''}) async {
    final l = liensGroupe(groupe);
    if (refuse || l.length >= liensMax) return null;
    final neuf = (
      lien: 'shhgone.com/g#${'n${_suite++}'.padRight(22, 'k7x4rs2hdq8w').substring(0, 22)}',
      fin: maintenant.add(duree),
      unique: unique,
      nom: nom,
    );
    _poseLiens(groupe, [neuf, ...?_liens[groupe]]);
    return neuf;
  }

  @override
  Future<bool> nommeLien(String groupe, String lien, String nom) async {
    if (refuse) return false;
    _poseLiens(groupe, [
      for (final l in _liens[groupe]!) l.lien == lien ? (lien: l.lien, fin: l.fin, unique: l.unique, nom: nom) : l,
    ]);
    return true;
  }

  late final _sursis = Sursis((r) async {
    if (refuse) return false;
    r.ou == Discussion.idNotes ? efface(r.ou, r.quoi, partout: false) : _oteLien(r.ou, r.quoi);
    return true;
  }, notifyListeners);
  void _oteLien(String groupe, String lien) => _poseLiens(groupe, [...?_liens[groupe]?.where((l) => l.lien != lien)]);

  @override
  void supprime(String ou, Iterable<String> quoi) => _sursis.pose(ou, quoi);
  @override
  void annuleSuppression(String ou, Iterable<String> quoi) => _sursis.annule(ou, quoi);
  @override
  bool suppressionAttend(String ou, String quoi) => _sursis.tarde(ou, quoi);

  /// Quelqu'un ouvre un lien et demande à entrer.
  void arriveParLien(String groupe, LienGroupe l, Personne p) {
    _change(
      groupe,
      (d) => d.avec(
        entrees: [
          ...d.entrees,
          Demande(p, '', parLien: l.nom),
        ],
      ),
    );
    if (l.unique) _oteLien(groupe, l.lien);
  }

  bool tropDeDemandes = false;

  /// Le seul lien d'un autre que cette source connaît.
  static const lienConnu = 'shhgone.com/g#v8n3qk7x4rs2hdq8wak9wt';
  @override
  Future<({String id, String nom, Ajout? refus})> ouvreGroupe(String code) async => refuse
      ? (id: '', nom: '', refus: Ajout.horsLigne)
      : lienConnu.endsWith(code)
      ? (id: 'voisins', nom: 'Voisins du 12', refus: null)
      : (id: '', nom: '', refus: Ajout.absent);
  @override
  Future<Ajout> demandeGroupe(String code) async {
    if (refuse) return Ajout.horsLigne;
    if (tropDeDemandes) return Ajout.tropDeDemandes;
    _attentesGroupe = [..._attentesGroupe, (id: 'voisins', nom: 'Voisins du 12')];
    notifyListeners();
    return Ajout.partie;
  }

  var _attentesGroupe = const <({String id, String nom})>[];
  @override
  List<({String id, String nom})> get attentesGroupe => _attentesGroupe;

  late final _bloques = <String, DateTime>{'leo_v': DateTime(2026, 12, 12), 'nadia': DateTime(2026, 11, 3)};
  @override
  List<(Personne, DateTime)> get bloques => [
    for (final MapEntry(:key, :value) in _bloques.entries) (_personnes[key]!, value),
  ];
  @override
  Future<bool> bloque(String id, {void Function()? tard}) async {
    if (refuse) return false;
    _bloques[id] = maintenant;
    _discussions.remove(id);
    _fils.remove(id);
    notifyListeners();
    return true;
  }

  @override
  void debloque(String id) {
    _bloques.remove(id);
    notifyListeners();
  }

  @override
  void signale(String id, String motif, String texte) {}

  @override
  Future<Ajout> ajoute(String texte) async {
    final p = _personnes.values.where((p) => p.compte.toLowerCase() == texte.toLowerCase()).firstOrNull;
    if (refuse) return Ajout.horsLigne;
    if (p == null) return Ajout.absent;
    if (demandee(p.id) || contacts.any((c) => c.id == p.id)) return Ajout.deja;
    demande(p);
    return Ajout.partie;
  }

  @override
  Future<bool> verifie(String id) async {
    if (!refuse) _marqueVerifiee(id, true);
    return !refuse;
  }

  void _marqueVerifiee(String id, bool oui) {
    final p = _personnes[id] = _personnes[id]!.avec(verifiee: oui);
    _discussions.updateAll(
      (_, d) => d.avec(
        membres: [
          for (final m in d.membres)
            if (m.id == id) p else m,
        ],
      ),
    );
    notifyListeners();
  }

  AppelDirect? _direct;
  final _sonneries = <Timer>[];
  @override
  AppelDirect? get appel => _direct;
  void _metAppel(AppelDirect? a) {
    _direct = a;
    notifyListeners();
  }

  void recois(String discussion, {bool video = false}) =>
      _metAppel(AppelDirect(avec: discussion, etat: EtatDirect.entrant, gens: _autres(discussion), video: video));

  List<Personne> _autres(String discussion) => [
    for (final p in _discussions[discussion]?.membres ?? [_personnes[discussion]!])
      if (p.id != moi.id) p,
  ];

  @override
  void appelle(String discussion, {bool video = false}) {
    final l = _autres(discussion), seul = l.length == 1;
    final repond = seul && {'lina', 'max', 'papa'}.contains(discussion);
    _metAppel(
      AppelDirect(
        avec: discussion,
        etat: repond ? EtatDirect.enCours : EtatDirect.sonne,
        gens: l,
        attendus: {
          if (!repond)
            for (final p in l) p.id,
        },
        injoignables: const {'sarah'},
        voix: _reglages.voix,
        debut: repond ? maintenant : null,
        video: video,
        camera: video,
      ),
    );
    if (repond || _fixe != null) return;
    if (seul) {
      _sonneries.add(Timer(const Duration(seconds: 9), sansReponse));
    } else {
      for (final (i, p) in l.where((p) => p.id != 'sarah').indexed) {
        _sonneries.add(Timer(Duration(milliseconds: 2800 * (i + 1)), () => arrive(p.id)));
      }
    }
  }

  void sansReponse() => _metAppel(_direct?.change(etat: EtatDirect.sansReponse));
  void arrive(String id) => _metAppel(
    _direct?.change(
      etat: EtatDirect.enCours,
      debut: _direct?.debut ?? maintenant,
      attendus: _direct?.attendus.difference({id}),
    ),
  );

  @override
  void decroche() => _metAppel(_direct?.change(etat: EtatDirect.enCours, debut: maintenant));
  @override
  void raccroche() {
    for (final t in _sonneries) {
      t.cancel();
    }
    _sonneries.clear();
    _metAppel(null);
  }

  @override
  void hautParleur(bool oui) => _metAppel(_direct?.change(hautParleur: oui));
  @override
  void coupeMicro(bool oui) => _metAppel(_direct?.change(coupe: oui));
  @override
  bool get peutChangerVoix => true;
  @override
  void voixAppel(Voix? v) => _metAppel(_direct?.change(voix: () => v));

  @override
  void parleAuRepondeur() => _metAppel(_direct?.change(repondeur: maintenant));
  @override
  void finitRepondeur({required bool envoie}) {
    final a = _direct;
    if (a?.repondeur == null) return;
    final duree = maintenant.difference(a!.repondeur!);
    raccroche();
    if (!envoie) return;
    final secondes = duree < const Duration(seconds: 1) ? const Duration(seconds: 1) : duree;
    ecris(a.avec, Vocal(secondes, _onde(30, 9), repondeur: true, change: a.voix != null));
  }

  @override
  void camera(bool oui) => _metAppel(_direct?.change(camera: oui));
  @override
  void ajouteAppel(String personne) => _metAppel(
    _direct?.change(gens: [..._direct!.gens, _personnes[personne]!], attendus: {..._direct!.attendus, personne}),
  );

  /// Rien n'est vraiment enregistré : seulement ce que l'écran en montre.
  @override
  void enregistreAppel(bool oui) {
    _metAppel(_direct?.change(enregistre: (oui ? .attend : .non, null)));
    if (oui && _fixe == null) Timer(const Duration(seconds: 2), accepteParAutre);
  }

  void accepteParAutre() {
    if (_direct?.enregistre == Enregistre.attend) _metAppel(_direct!.change(enregistre: (.parMoi, null)));
  }

  @override
  void accepteEnregistrement() => _metAppel(_direct?.change(enregistre: (.parAutre, _direct!.qui)));
  @override
  void refuseEnregistrement() => refuseParAutre(moi.id);
  void refuseParAutre(String personne) => _metAppel(_direct?.change(enregistre: (.refuse, personne)));
  void annuleParAutre() => _metAppel(_direct?.change(enregistre: (.non, null)));
  void demandeEnregistrement(String personne) => _metAppel(_direct?.change(enregistre: (.demande, personne)));

  /// Des syllabes rapides, des pauses entre les phrases ; à plusieurs, chacun son tour.
  @override
  double voix(String personne) {
    final t = DateTime.now().millisecondsSinceEpoch.toDouble();
    final l = [
      for (final p in _direct?.gens ?? const <Personne>[])
        if (!_direct!.attendus.contains(p.id)) p.id,
    ];
    if (l.length > 1 && l.indexOf(personne) != (t ~/ 2200) % (l.length + 1)) return 0;
    final p = sin(t / 900) + .5 * sin(t / 370);
    return ((p > -.55 ? .55 : .05) + .32 * sin(t / 83) + .22 * sin(t / 37 + 1)).clamp(.1, 1);
  }

  var _porte = Porte.ouverte;
  Personne? _connu;
  @override
  Porte get porte => _porte;
  var _voilee = false;
  @override
  bool get voilee => _voilee;
  void voile(bool oui) {
    _voilee = oui;
    notifyListeners();
  }

  @override
  Personne? get connu => _porte == Porte.ouverte ? _moi : _connu;

  void _va(Porte p) {
    _porte = p;
    notifyListeners();
  }

  void verrouille() {
    _connu = _moi;
    _ouverte = null;
    _montre = false;
    _va(Porte.verrouillee);
  }

  @override
  Future<bool?> compteLibre(String compte) async =>
      refuse ? null : !_personnes.values.any((p) => p.id != moi.id && p.compte.toLowerCase() == compte.toLowerCase());
  static const _clef = 'K7QF-3MWX-9RTB-H2VN-6PDZ-4CSE-R3PG-0EFT';
  @override
  Future<String?> creeCompte(String compte) async {
    if (await compteLibre(compte) != true) return null;
    _personnes[moi.id] = _moi = Personne(id: 'moi', nom: compte, compte: compte, teinte: 212);
    return _clef;
  }

  @override
  void clefGardee() => _va(Porte.ouverte);
  @override
  Future<Connexion> entre({bool autre = false}) async {
    if (refuse) return Connexion.horsLigne;
    if (banni != null) return Connexion.refusee;
    sessionFinie = false;
    _va(Porte.ouverte);
    return Connexion.ouverte;
  }

  @override
  Future<Connexion> entreAvecClef(String clef) async =>
      clef == _clef && banni == null ? Connexion.code : Connexion.refusee;
  @override
  Future<Connexion> entreAvecCode(String code) async => code == '79136865' ? entre() : Connexion.code;
  @override
  Future<String?> maClef() async => _clef;
  @override
  Future<({String cle, bool confirmee})?> changeClef() async => refuse ? null : (cle: _clef, confirmee: !perdue);
  @override
  Future<String> codeTelephone() async => refuse
      ? ''
      : _fixe != null
      ? '79136865'
      : '${10000000 + _hasard.nextInt(89999999)}';
  final _hasard = Random();
  @override
  void renomme(String nom) {
    _personnes[moi.id] = _moi = _moi.avec(nom: nom);
    notifyListeners();
  }

  @override
  Future<String?> monLien() async {
    if (refuse) return null;
    _lienFin = maintenant.add(const Duration(hours: 24));
    notifyListeners();
    return 'shhgone.com/i#d5bdtxjcv2fhgnw3k8r_-7';
  }

  DateTime? _lienFin;
  @override
  DateTime? get lienFin => _lienFin;
  @override
  Future<bool> coupeLien() async {
    if (refuse) return false;
    _lienFin = null;
    notifyListeners();
    return true;
  }

  /// Le premier vient de la maquette ; les suivants ne font que montrer le changement.
  @override
  Future<CodeQr?> monCode() async => refuse ? null : enQr('shg1:${'essai${_codes++}'.padRight(87, '-')}');
  var _codes = 0;

  @override
  Future<bool> prouve() async => true;

  Abonnement? _abonnement;
  @override
  Abonnement? get abonnement => _abonnement;
  @override
  Duration get vieMoment => Duration(days: _abonnement?.offre.joursMoment ?? 3);

  Future<bool> _abonne(Abonnement a) async {
    if (refuse) return false;
    _abonnement = a;
    if (_moi.confort == null) metsCouleurs(const Confort(pastille: 0));
    notifyListeners();
    return true;
  }

  Abonnement _avec({Offre? offre, bool arrete = false, Offre? suite}) => Abonnement(
    offre ?? _abonnement!.offre,
    _abonnement?.fin ?? maintenant.add(const Duration(days: 32)),
    arrete: arrete,
    suite: suite,
  );
  @override
  Future<bool> prendsOffre(Offre o) =>
      _abonne(o.index < (_abonnement?.offre.index ?? 0) ? _avec(suite: o) : _avec(offre: o));
  @override
  Future<bool> arreteOffre() => _abonne(_avec(arrete: true));
  @override
  Future<bool> reprendsOffre() => _abonne(_avec());
  @override
  void metsCouleurs(Confort c) {
    _personnes[moi.id] = _moi = _moi.avec(confort: c);
    notifyListeners();
  }

  @override
  Future<bool> changeCompte(String compte) async {
    if (await compteLibre(compte) != true) return false;
    _personnes[moi.id] = _moi = _moi.avec(compte: compte);
    notifyListeners();
    return true;
  }

  @override
  Future<bool> effaceTout() async {
    if (refuse) return false;
    _vide();
    notifyListeners();
    return true;
  }

  void _vide() {
    _discussions.clear();
    _fils.clear();
  }

  @override
  Future<bool> supprimeCompte() async {
    if (!refuse) deconnecte();
    return !refuse;
  }

  @override
  void deconnecte() {
    _vide();
    _connu = null;
    _va(Porte.bienvenue);
  }

  final _voient = {'papa'};
  @override
  bool partageVers(String id) => _voient.contains(id);
  @override
  Future<bool> partage(String id, bool oui) async {
    if (refuse) return false;
    oui ? _voient.add(id) : _voient.remove(id);
    notifyListeners();
    return true;
  }

  @override
  void suisMoi(String discussion, Duration pendant) =>
      ecris(discussion, Lieu(position(moi.id)!.ou, fin: maintenant.add(pendant)));
  @override
  void arreteSuivi(String discussion, String message) =>
      _message(discussion, message, (m) => m.avec(contenu: Lieu((m.contenu as Lieu).ou, fin: maintenant)));

  List<Message> _lus(String discussion) => [
    for (final m in _fils[discussion] ?? const <Message>[])
      if (_finDe(m)?.isAfter(maintenant) ?? true) m,
  ];

  /// Épinglé, un message part avec l'épingle ; retirée, il reprend son propre décompte.
  DateTime? _finDe(Message m) => m.epingle?.$2 ?? m.fin;

  @override
  List<Message> messages(String discussion) =>
      (_discussions[discussion]?.verrouillee ?? false) && _ouverte != discussion
      ? const []
      : [
          for (final m in _lus(discussion))
            if (!_sursis.contient(discussion, m.id)) m.avec(fin: _finDe(m)),
        ];

  final _brouillons = <String, String>{};
  @override
  String brouillon(String discussion) => _brouillons[discussion] ?? '';
  @override
  void gardeBrouillon(String discussion, String texte) => _brouillons[discussion] = texte;

  @override
  void ecris(String discussion, Contenu c, {String? repond}) {
    final d = _discussions[discussion]!;
    if (d.debut == Debut.neuve && c is Texte) {
      _fils[discussion] = [
        Message(
          id: Message.idPremier,
          de: moi.id,
          heure: maintenant,
          contenu: c,
          etat: refuse ? EtatEnvoi.echec : EtatEnvoi.envoye,
        ),
      ];
      return _change(
        discussion,
        (d) => d.avec(debut: refuse ? null : () => Debut.attente, heure: maintenant, apercu: Apercu(c.texte)),
      );
    }
    if (d.debut != null) _discussions[discussion] = d.avec(debut: () => null);
    final id = _pose(discussion, c, repond: repond);
    if (_fixe != null || d.notes || refuse) return;
    _vit(discussion, id, d);
    if (c is RendezVous) Timer(const Duration(seconds: 3), () => accepteVeille(discussion));
  }

  @override
  Future<bool> envoiePhoto(String discussion, Photo p) async => !refuse && await super.envoiePhoto(discussion, p);

  String _pose(String discussion, Contenu c, {String? repond, DateTime? prevu}) {
    final d = _discussions[discussion]!, n = maintenant, id = 'm${_suite++}', seul = d.notes;
    final etat = refuse
        ? EtatEnvoi.echec
        : seul
        ? EtatEnvoi.vu
        : EtatEnvoi.envoye;
    final a = _lus(discussion).where((m) => m.id == repond).firstOrNull;
    _fils[discussion] = [
      ..._lus(discussion),
      Message(
        id: id,
        de: moi.id,
        heure: n,
        contenu: c,
        etat: etat,
        duree: seul ? null : d.duree,
        repond: a == null ? null : (a.de, enMots(a.contenu)),
        prevu: prevu,
      ),
    ];
    _change(
      discussion,
      (d) => d.avec(
        heure: n,
        apercu: Apercu(enMots(c), etat: prevu == null ? etat : null),
      ),
    );
    return id;
  }

  @override
  void renvoie(String discussion, [String? message]) {
    final effaces = _nonVus.remove(discussion);
    final l = [
      for (final m in _lus(discussion))
        if (m.id == (message ?? effaces?.$1)) m,
    ];
    if (l.isEmpty) return;
    _fils[discussion] = [..._lus(discussion).where((x) => x != l.single)];
    for (final c in message == null ? effaces!.$2 : [l.single.contenu]) {
      ecris(discussion, c);
    }
  }

  final _nonVus = <String, (String, List<Contenu>)>{};

  /// Sept jours sans être vus.
  void effaceNonVus(String discussion, List<Contenu> l) {
    final avis = Avis('eye-slash', '${l.length} messages non vus ont été effacés', '', 'Renvoyer');
    _nonVus[discussion] = (_pose(discussion, avis), l);
  }

  /// Ce que ferait l'autre téléphone : recevoir, lire, puis répondre.
  void _vit(String discussion, String id, Discussion d) {
    void dans(int ms, void Function() f) => Timer(Duration(milliseconds: ms), f);
    dans(900, () => _message(discussion, id, (m) => m.avec(etat: EtatEnvoi.recu)));
    dans(
      2300,
      () => _message(discussion, id, (m) => m.avec(etat: EtatEnvoi.vu, lu: maintenant, fin: maintenant.add(d.duree))),
    );
    if (discussion != 'lina') return;
    dans(6000, () {
      _fils[discussion] = [
        ..._lus(discussion),
        Message(
          id: 'm${_suite++}',
          de: 'lina',
          heure: maintenant,
          contenu: const Texte('À tout de suite !'),
          duree: d.duree,
          fin: maintenant.add(d.duree),
        ),
      ];
      _change(discussion, (d) => d.avec(heure: maintenant, apercu: const Apercu('À tout de suite !')));
    });
  }

  @override
  Future<Photo?> choisisPhoto() async => Photo(paysage);

  /// Le temps que met la caméra à commencer.
  Future<void>? cameraPrete;

  /// La caméra ne répond pas.
  var sansCamera = false, sansMicro = false;

  /// Ce que le système refuse, et ce qui lui a été demandé.
  final accords = <Acces, Accord>{};
  final demandesAcces = <Acces>[];
  @override
  Future<Accord> accorde(Acces a, {bool demande = true}) async {
    if (demande) demandesAcces.add(a);
    return accords[a] ?? Accord.oui;
  }

  /// Sans caméra : toujours le même paysage.
  @override
  Future<Camera?> ouvreCamera(Duration max) async =>
      sansCamera ? null : appareil = CameraEssai(cameraPrete, muet: sansMicro);
  CameraEssai? appareil;

  @override
  Future<Lecteur?> ouvreVideo(Photo p) async => refuse ? null : LecteurEssai(p.film!);
  @override
  Future<Lecteur?> ouvreMoment(String personne, Moment m) async => refuse ? null : LecteurEssai(m.film!);

  final _prise = ValueNotifier<Prise?>(null);
  Prise? _jetee;
  Timer? _micro;
  @override
  ValueListenable<Prise?> get prise => _prise;
  @override
  Future<bool> prendsVocal(String discussion) async {
    _jetee = null;
    final d = Prise(discussion, Duration.zero, const []);
    _prise.value = _fixe == null ? d : d.avec(duree: const Duration(seconds: 7), onde: _onde(30, 3));
    _ecoute();
    return true;
  }

  void _ecoute() {
    _micro?.cancel();
    if (_fixe != null) return;
    const pas = Duration(milliseconds: 80);
    _micro = Timer.periodic(pas, (_) {
      final p = _prise.value!;
      _prise.value = p.avec(duree: p.duree + pas, onde: [...p.onde, .1 + .8 * _hasard.nextDouble()]);
    });
  }

  @override
  void pauseVocal(bool oui) {
    _prise.value = _prise.value?.avec(enPause: oui);
    oui ? _micro?.cancel() : _ecoute();
  }

  @override
  void uneEcoute(bool oui) => _prise.value = _prise.value?.avec(ecouteUnique: oui);
  @override
  void jetteVocal() {
    _micro?.cancel();
    _jetee = _prise.value;
    _prise.value = null;
  }

  @override
  void remetsVocal() => _prise.value ??= _jetee?.avec(enPause: true);
  @override
  Vocal finisVocal({Voix? voix}) {
    final p = _prise.value!, o = p.onde;
    jetteVocal();
    _jetee = null;
    return Vocal(
      p.duree,
      o.isEmpty ? _onde(30, 3) : [for (var i = 0; i < 30; i++) o[i * o.length ~/ 30]],
      change: (voix ?? _reglages.voix) != null,
      ecouteUnique: p.ecouteUnique,
    );
  }

  @override
  void programme(String discussion, Contenu c, DateTime quand, {String? repond}) =>
      _pose(discussion, c, prevu: quand, repond: repond);

  @override
  void protege(String discussion, Contenu c, {String question = '', String? repond}) {
    final forme = _forme(c);
    if (question.isEmpty) {
      if (!_personnes[discussion]!.verifiee) return;
      return ecris(
        discussion,
        Protege(EtatProtege.envoye, contenu: c, forme: forme),
        repond: repond,
      );
    }
    final id = _pose(
      discussion,
      Protege(EtatProtege.retenu, contenu: c, forme: forme, question: question),
      repond: repond,
    );
    if (_fixe != null) return;
    Timer(const Duration(milliseconds: 2600), () => arriveReponse(discussion, id, "Au lac d'Annecy"));
  }

  static Forme _forme(Contenu c) => switch (c) {
    Photo() => Forme.photo,
    Vocal() => Forme.vocal,
    _ => Forme.texte,
  };

  void _protege(String discussion, String message, Protege Function(Protege) f) =>
      _message(discussion, message, (m) => m.avec(contenu: f(m.contenu as Protege)));

  /// L'autre a répondu à ma question.
  void arriveReponse(String discussion, String message, String reponse) =>
      _protege(discussion, message, (p) => p.avec(reponse: reponse));

  @override
  void jugeReponse(String discussion, String message, {required bool accepte}) {
    final p = _fils[discussion]!.firstWhere((m) => m.id == message).contenu as Protege;
    efface(discussion, message, partout: true);
    if (accepte) return ecris(discussion, Protege(EtatProtege.envoye, contenu: p.contenu, forme: p.forme));
    _marqueVerifiee(discussion, false);
    final nom = _personnes[discussion]!.nom;
    _pose(discussion, Avis('shield-warning', "$nom n'est pas confirmé", 'Réponse refusée. Message non envoyé.'));
  }

  /// Ce que contiennent les messages reçus fermés.
  final _scelles = <String, Contenu>{};

  void arriveProtege(String discussion, Contenu c, {String question = ''}) {
    _scelles['m$_suite'] = c;
    arriveMessage(
      discussion,
      Protege(question.isEmpty ? EtatProtege.ferme : EtatProtege.question, forme: _forme(c), question: question),
    );
  }

  @override
  void reponds(String discussion, String message, String reponse) {
    _protege(discussion, message, (p) => p.avec(reponse: reponse));
    if (_fixe != null) return;
    final juste = reponse.toLowerCase() != 'faux';
    Timer(const Duration(milliseconds: 2200), () => arriveJugement(discussion, message, accepte: juste));
  }

  void arriveJugement(String discussion, String message, {required bool accepte}) => _protege(
    discussion,
    message,
    (p) => accepte ? p.avec(etat: EtatProtege.ferme, question: '', reponse: '') : p.avec(etat: EtatProtege.refuse),
  );

  /// Le visage devant le téléphone est le bon.
  var visage = true;
  @override
  Future<void> ouvreProtege(String discussion, String message) async {
    if (!visage) {
      return _protege(discussion, message, (p) {
        final n = p.essais + 1;
        return p.avec(essais: n, etat: n < Protege.max ? null : EtatProtege.refuse);
      });
    }
    _message(discussion, message, (m) {
      final p = m.contenu as Protege;
      return Message(
        id: m.id,
        de: m.de,
        heure: m.heure,
        duree: const Duration(seconds: 30),
        fin: maintenant.add(const Duration(seconds: 30)),
        contenu: p.avec(etat: EtatProtege.ouvert, contenu: _scelles.remove(message)),
      );
    });
  }

  /// Ce que rend le sélecteur du système.
  var aChoisir = const Document('Programme.pdf', 820000, ref: 'programme');
  @override
  Future<Document?> choisisDocument() async => aChoisir;
  @override
  Future<List<Uint8List>> pages(Document d) async => [
    d.situe == Situe.photo ? paysage : await feuillet(d.nom.split('.').first),
  ];
  @override
  Future<List<Uint8List>> ouvreDocument(String discussion, String message) async {
    final d = _fils[discussion]!.firstWhere((m) => m.id == message).contenu as Document;
    if (d.vueUnique) efface(discussion, message, partout: true);
    return pages(d);
  }

  void _document(String discussion, String message, Document Function(Document) f) =>
      _message(discussion, message, (m) => m.avec(contenu: f(m.contenu as Document)));
  @override
  void telechargePhoto(String discussion, String message) =>
      _message(discussion, message, (m) => m.avec(contenu: (m.contenu as Photo).avec(gardee: true)));

  /// Le fichier d'origine n'est plus sur le téléphone.
  bool sansOriginal = false;
  @override
  Future<bool> renvoieFichier(String discussion, String message, {Document? choisi}) async {
    if (sansOriginal && choisi == null) return false;
    final c = messages(discussion).firstWhere((m) => m.id == message).contenu;
    final nom = c is Document ? c.nom : (c as Avis).texte;
    efface(discussion, message, partout: false);
    _envoieGros(discussion, choisi ?? Document(nom, 1800000000, ref: nom));
    return true;
  }

  void _envoieGros(String discussion, Document d) {
    ecris(discussion, d.avec(etat: EtatFichier.envoi, part: _fixe == null ? 0 : .35));
    final id = messages(discussion).last.id;
    if (_fixe != null) return;
    var p = 0.0;
    _arrivees[id] = Timer.periodic(const Duration(milliseconds: 50), (t) {
      if ((p += .0125) < 1) return _document(discussion, id, (d) => d.avec(part: p));
      t.cancel();
      envoiFini(discussion, id);
    });
  }

  void envoiFini(String discussion, String id) =>
      _document(discussion, id, (d) => d.avec(etat: EtatFichier.attente, fin: maintenant.add(grosFichierGarde)));

  @override
  void arreteEnvoi(String discussion, String message) {
    _arrivees.remove(message)?.cancel();
    efface(discussion, message, partout: true);
  }

  void _rejoint(String discussion, String message, Rejoint r) =>
      _message(discussion, message, (m) => m.avec(contenu: r));
  @override
  void rejoins(String discussion) {
    ecris(discussion, const Rejoint());
    if (_fixe != null) return;
    final id = messages(discussion).last.id;
    Timer(const Duration(milliseconds: 2600), () => repondsRejoint(discussion, id, accepte: true));
  }

  @override
  void repondsRejoint(String discussion, String message, {required bool accepte}) => _rejoint(
    discussion,
    message,
    accepte
        ? Rejoint(etat: EtatRejoint.active, quand: maintenant.add(Rejoint.duree))
        : Rejoint(etat: EtatRejoint.refusee, quand: maintenant),
  );
  @override
  void arreteRejoint(String discussion, String message) {
    final r = messages(discussion).firstWhere((m) => m.id == message).contenu as Rejoint;
    final etat = r.etat == EtatRejoint.demandee ? EtatRejoint.annulee : EtatRejoint.terminee;
    _rejoint(discussion, message, Rejoint(etat: etat, quand: maintenant));
  }

  final _arrivees = <String, Timer>{};
  @override
  void telecharge(String discussion, String message) {
    _document(discussion, message, (d) => d.avec(etat: EtatFichier.arrive, part: _fixe == null ? 0 : .35));
    if (_fixe != null) return;
    var p = 0.0;
    _arrivees[message] = Timer.periodic(const Duration(milliseconds: 50), (t) {
      if ((p += .025) < 1) return _document(discussion, message, (d) => d.avec(part: p));
      t.cancel();
      termine(discussion, message);
    });
  }

  void termine(String discussion, String message) =>
      _document(discussion, message, (d) => d.avec(etat: EtatFichier.ici, part: 1));

  @override
  void arreteTelechargement(String discussion, String message) {
    _arrivees.remove(message)?.cancel();
    _document(discussion, message, (d) => d.avec(etat: EtatFichier.aTelecharger, part: 0));
  }

  void _veille(String discussion, String message, RendezVous Function(RendezVous) f) =>
      _message(discussion, message, (m) => m.avec(contenu: f(m.contenu as RendezVous)));
  @override
  void prolonge(String discussion, String message, Duration d) =>
      _veille(discussion, message, (r) => r.avec(fin: r.fin.add(d)));
  @override
  void jeVaisBien(String discussion, String message) =>
      _veille(discussion, message, (r) => r.avec(etat: EtatVeille.finie, reponse: maintenant));
  @override
  void repondsVeille(String discussion, String message, {required bool accepte}) =>
      _veille(discussion, message, (r) => r.avec(etat: accepte ? EtatVeille.active : EtatVeille.refusee));

  void accepteVeille(String discussion) {
    final m = _fils[discussion]!.lastWhere((m) => m.contenu is RendezVous && m.de == moi.id);
    final qui = _discussions[discussion]!.membres.firstWhere((p) => p.id != moi.id).id;
    _veille(discussion, m.id, (r) => r.avec(etat: EtatVeille.active, veilleur: qui));
  }

  @override
  bool modifie(String discussion, String message, String texte) {
    final m = _lus(discussion).where((m) => m.id == message).firstOrNull;
    if (m == null || m.etat == EtatEnvoi.vu) return false;
    _message(discussion, message, (m) => m.avec(contenu: Texte(texte), modifie: true));
    return true;
  }

  @override
  void gardeNote(String note, bool oui) {
    for (final m in _lus(Discussion.idNotes)) {
      if (m.haut != (oui && m.id == note)) _message(Discussion.idNotes, m.id, (m) => m.avec(haut: !m.haut));
    }
  }

  @override
  void poseListe(String titre, List<(String, bool)> lignes, {String? note}) {
    final c = Texte([titre, for (final (t, _) in lignes) t].join('\n')), coches = [for (final (_, oui) in lignes) oui];
    if (note == null) ecris(Discussion.idNotes, c);
    _message(Discussion.idNotes, note ?? _fils[Discussion.idNotes]!.last.id, (m) => m.avec(contenu: c, coches: coches));
  }

  @override
  void cocheNote(String note, int rang, bool oui) => _message(
    Discussion.idNotes,
    note,
    (m) => m.avec(coches: [for (final (i, x) in m.coches!.indexed) i == rang ? oui : x]),
  );

  @override
  void nomme(String discussion, String message, String nom) =>
      _message(discussion, message, (m) => m.avec(contenu: (m.contenu as Vocal).nomme(nom)));

  void _message(String discussion, String id, Message Function(Message) f) {
    _fils[discussion] = [for (final m in _lus(discussion)) m.id == id ? f(m) : m];
    notifyListeners();
  }

  @override
  void efface(String discussion, String message, {required bool partout}) {
    _fils[discussion] = [..._lus(discussion).where((m) => m.id != message)];
    notifyListeners();
  }

  @override
  void reagis(String discussion, String message, String emoji) => _message(discussion, message, (m) {
    final l = {...m.reactions}, miennes = l.remove(moi.id) ?? const {};
    if (miennes.contains(emoji)) {
      final reste = miennes.difference({emoji});
      return m.avec(reactions: {...l, moi.id: ?(reste.isEmpty ? null : reste)});
    }
    // Dans un groupe : une à soi, et autant de celles déjà posées par d'autres (D42-206).
    final posees = {
      if (_discussions[discussion]!.groupe)
        for (final x in l.values) ...x,
    };
    return m.avec(
      reactions: {
        ...l,
        moi.id: {...miennes.where((e) => posees.contains(e) || posees.contains(emoji)), emoji},
      },
    );
  });

  @override
  void epingle(String discussion, String message, bool oui) {
    // Une nouvelle épingle remplace la mienne.
    final avant = [
      if (oui)
        for (final m in _fils[discussion]!)
          if (m.epingle?.$1 == moi.id && m.id != message) m.id,
    ];
    for (final id in avant) {
      _message(discussion, id, (m) => m.avec(epingle: () => null));
    }
    _message(
      discussion,
      message,
      (m) => m.avec(epingle: () => oui ? (moi.id, maintenant.add(Message.dureeEpingle)) : null),
    );
  }

  /// Ce qui se passe au bout des 24 h : il quitte la discussion, et entre dans mes notes si l'épingle est à moi.
  void finEpingle(String discussion, String message) {
    final m = _fils[discussion]!.firstWhere((m) => m.id == message);
    if (m.epingle!.$1 == moi.id && m.contenu is Texte) {
      _fils[Discussion.idNotes] = [
        ..._fils[Discussion.idNotes]!,
        Message(id: 'm${_suite++}', de: '', heure: m.heure, contenu: m.contenu, garde: true),
      ]..sort((a, b) => a.heure.compareTo(b.heure));
      _change(Discussion.idNotes, (d) => d.avec(nonLus: d.nonLus + 1));
    }
    efface(discussion, message, partout: true);
  }

  @override
  void vote(String discussion, String message, int reponse) => _message(discussion, message, (m) {
    final s = m.contenu as Sondage;
    return m.avec(
      contenu: s.avec([
        for (final (i, r) in s.reponses.indexed)
          Reponse(
            r.texte,
            i == reponse
                ? (r.votants.contains(moi.id) ? r.votants.difference({moi.id}) : {...r.votants, moi.id})
                : s.plusieurs
                ? r.votants
                : r.votants.difference({moi.id}),
          ),
      ]),
    );
  });

  @override
  List<Appel> get appels => _appels;
  @override
  void appelsVus() {
    if (!_appels.any((a) => a.neuf)) return;
    _appels = [for (final a in _appels) a.change(neuf: false)];
    notifyListeners();
  }

  @override
  void effaceAppels(Set<String> ids) {
    _appels = [..._appels.where((a) => !ids.contains(a.id))];
    notifyListeners();
  }

  void _surAppel(String id, Appel Function(Appel) f) {
    _appels = [for (final a in _appels) a.id == id ? f(a) : a];
    notifyListeners();
  }

  @override
  void nommeEnregistrement(String appel, String nom) =>
      _surAppel(appel, (a) => a.change(enregistrement: () => a.enregistrement!.nomme(nom)));
  @override
  void effaceEnregistrement(String appel) => _surAppel(appel, (a) => a.change(enregistrement: () => null));
  @override
  void remetsEnregistrement(String appel, Vocal v) => _surAppel(appel, (a) => a.change(enregistrement: () => v));

  late final Map<String, List<Moment>> _moments = {
    'lina': [
      Moment(
        id: 'o1',
        image: paysage,
        legende: 'Enfin arrivés',
        heure: maintenant.subtract(const Duration(days: 1, hours: 2)),
        fin: maintenant.add(const Duration(hours: 46)),
      ),
      Moment(
        id: 'o2',
        image: paysage,
        heure: maintenant.subtract(const Duration(days: 1)),
        fin: maintenant.add(const Duration(days: 2)),
      ),
    ],
    'sarah': [
      Moment(
        id: 'o3',
        image: paysage,
        legende: 'Le jardin',
        heure: maintenant.subtract(const Duration(days: 2, hours: 9)),
        fin: maintenant.add(const Duration(hours: 15)),
        instant: false,
      ),
    ],
  };
  var _miens = <Moment>[];
  final _regardes = <String>{};

  @override
  List<(Personne, List<Moment>)> get moments => [
    for (final MapEntry(:key, :value) in _moments.entries)
      if (contacts.any((p) => p.id == key)) (_personnes[key]!, value),
  ];
  @override
  List<Moment> get mesMoments => _miens;
  @override
  int get momentsDuJour => _miens.length;
  @override
  bool momentsVus(String personne) => _moments[personne]!.every((m) => _regardes.contains(m.id));
  @override
  void momentRegarde(String personne, String moment) {
    if (_regardes.add(moment)) notifyListeners();
  }

  @override
  Future<Uint8List?> image(Piece p) async => paysage;

  @override
  Future<Publication> partageMoment(
    Photo p, {
    required String legende,
    required bool instant,
    required bool modifie,
    List<String> pour = const [],
    bool public = false,
  }) async {
    if (refuse) return Publication.refusee;
    if (_coupe) {
      _aReprendre = () =>
          partageMoment(p, legende: legende, instant: instant, modifie: modifie, pour: pour, public: public);
      return Publication.coupee;
    }
    final n = maintenant,
        vu = {
          for (final k in _categories)
            if (pour.contains(k.nom)) ...k.discussions,
        };
    _miens = [
      ..._miens,
      Moment(
        id: 'n${_suite++}',
        image: p.image!,
        film: p.film,
        legende: legende,
        heure: n,
        fin: n.add(vieMoment),
        instant: instant,
        modifie: modifie,
        pour: pour,
        public: public,
        vus: [
          for (final (id, min) in const [('lina', 5), ('awa', 60)])
            if (pour.isEmpty || vu.contains(id)) (_personnes[id]!, n.subtract(Duration(minutes: min))),
        ],
      ),
    ];
    notifyListeners();
    return Publication.faite;
  }

  Future<Publication> Function()? _aReprendre;
  @override
  Future<Publication> reprendsMoment() => _aReprendre!();

  late final _publics = {
    _zoe.id: [
      for (final h in const [3, 1])
        Moment(
          id: 'p$h',
          image: paysage,
          instant: false,
          heure: maintenant.subtract(Duration(hours: h)),
          fin: maintenant.add(vieMoment - Duration(hours: h)),
          public: true,
        ),
    ],
  };
  @override
  List<Moment> momentsPublics(String personne) => _publics[personne] ?? const [];

  @override
  Future<bool> signaleMoment(String personne, String moment, int motif) async {
    if (refuse) return false;
    _signales++;
    _publics[personne] = [..._publics[personne]!.where((m) => m.id != moment)];
    notifyListeners();
    return true;
  }

  /// Mon dernier Moment public a été signalé.
  void masque(int motif, {Contestation contestation = Contestation.aucune}) {
    final m = _miens.removeLast();
    _miens = [
      ..._miens,
      Moment(
        id: m.id,
        image: m.image,
        heure: m.heure,
        fin: m.fin,
        instant: m.instant,
        public: true,
        etat: EtatMoment.masque,
        motif: motif,
        contestation: contestation,
      ),
    ];
    notifyListeners();
  }

  @override
  Future<bool> contesteMoment(String moment, String texte) async {
    if (refuse) return false;
    masque(_miens.last.motif!, contestation: Contestation.attend);
    return true;
  }

  /// Quelqu'un que je n'ai plus dans mes contacts a vu mon dernier Moment.
  void vuPar(Personne p) {
    final m = _miens.removeLast();
    _personnes[p.id] = p;
    _miens = [
      ..._miens,
      Moment(id: m.id, image: m.image, heure: m.heure, fin: m.fin, vus: [...m.vus, (p, maintenant)]),
    ];
    notifyListeners();
  }

  @override
  void montreMoment(String moment, List<String> pour, {bool public = false}) {
    _miens = [for (final m in _miens) m.id == moment ? m.montreA(pour, public: public) : m];
    notifyListeners();
  }

  @override
  Future<bool> effaceMoment(String moment) async {
    if (refuse) return false;
    _miens = [..._miens.where((m) => m.id != moment)];
    notifyListeners();
    return true;
  }

  @override
  void repondsMoment(String personne, Moment m, String texte) {
    ecris(personne, Texte(texte));
    _fils[personne] = [
      for (final x in _fils[personne]!)
        x == _fils[personne]!.last ? _cite(x, personne, m.legende.isEmpty ? 'Son Moment' : 'Moment : ${m.legende}') : x,
    ];
    notifyListeners();
  }

  Message _cite(Message m, String de, String texte) => Message(
    id: m.id,
    de: m.de,
    heure: m.heure,
    contenu: m.contenu,
    etat: m.etat,
    duree: m.duree,
    repond: (de, texte),
  );

  // --- carte
  @override
  final fond = FondEssai();

  static Offset _place(String id) => Offset(plan.places[id]!.$1, plan.places[id]!.$2);
  static const _adresses = {
    'papa': ('27 avenue de la Gare', 2),
    'sarah': ('14 rue du Pont', 0),
    'awa': ('3 rue Voltaire', 74),
    'lina': ('9 rue des Lilas', 0),
    'moi': ("39 rue Jeanne-d'Arc", 0),
  };

  @override
  Position? position(String personne) {
    final a = _adresses[personne];
    return a == null
        ? null
        : Position(
            _place(personne),
            a.$1,
            maintenant.subtract(Duration(minutes: a.$2)),
            batterie: personne == 'awa' ? 4 : null,
          );
  }

  var _cercles = const [
    Cercle('famille', 'Famille', ['papa', 'sarah', 'max'], endroits: {'e0'}),
    Cercle('amis', 'Amis', ['lina', 'awa']),
  ];
  @override
  List<Cercle> get cercles => _cercles;
  @override
  void rangeCercles(List<Cercle> l) {
    _cercles = [...l.take(Cercle.max)];
    notifyListeners();
  }

  var _endroits = const [Endroit('e0', 'Maison', '12 rue des Lilas', Offset(249, 289)), Endroit('e1', 'Travail')];
  @override
  List<Endroit> get endroits => _endroits;
  @override
  void poseEndroit(Endroit e) {
    final i = _endroits.indexWhere((x) => x.id == e.id);
    _endroits = i < 0 ? [..._endroits, e] : ([..._endroits]..[i] = e);
    notifyListeners();
  }

  @override
  void retireEndroit(String id) {
    _endroits = [..._endroits.where((e) => e.id != id)];
    _cercles = [
      for (final c in _cercles) c.avec(endroits: c.endroits.difference({id})),
    ];
    notifyListeners();
  }

  final _urgences = <String, Urgence>{'papa': Urgence.oui};
  @override
  Urgence urgence(String personne) => _urgences[personne] ?? Urgence.non;
  @override
  Future<bool> accordeUrgence(String personne, bool oui) async {
    if (refuse) return false;
    _urgences[personne] = oui ? Urgence.attente : Urgence.non;
    notifyListeners();
    if (oui && _fixe == null) {
      Timer(const Duration(seconds: 3), () {
        if (urgence(personne) != Urgence.attente) return;
        _urgences[personne] = Urgence.oui;
        notifyListeners();
      });
    }
    return true;
  }

  @override
  bool aide = false;
  @override
  void appelleAide() {
    aide = true;
    notifyListeners();
  }

  @override
  void finitAide() {
    aide = false;
    notifyListeners();
  }

  late final DateTime _lundi = () {
    final n = maintenant;
    return DateTime(n.year, n.month, n.day - 3);
  }();
  Trajet _chemin(String k, [int ilYA = 0]) {
    DateTime a(num m) => _lundi.add(Duration(seconds: (m * 60).round() - ilYA * 86400));
    return Trajet(
      k,
      [
        for (final (x, y, m, al, adresse, connu) in plan.pas[k]!)
          Pas(
            Offset(x, y),
            a(m),
            al,
            adresse: adresse,
            connu: connu.isEmpty ? null : connu,
            tour: adresse == 'Parc des Tilleuls' ? [for (final (x, y) in plan.tours) Offset(x, y)] : const [],
          ),
      ],
      batterie: [for (final (m, n) in plan.batteries[k]!) (a(m), n)],
      coupures: k == 'papa' ? [for (final (d, f) in plan.coupures) (a(d), a(f))] : const [],
      reseaux: [
        for (final (m, r) in plan.reseaux[k]!) (a(m), r, r == 'Wi-Fi' ? 4 : const {'3G': 1, '4G': 2, '5G': 3}[r]),
      ],
    );
  }

  late final _trajets = {for (final k in plan.pas.keys) k: _chemin(k)};
  @override
  Trajet? trajet(String personne) => _trajets[personne];

  late var _gardes = [TrajetGarde('t0', _chemin('sarah', 9))];
  @override
  List<TrajetGarde> get trajetsGardes => _gardes;
  @override
  void gardeTrajet(Trajet t) {
    _gardes = [TrajetGarde('t${_suite++}', t), ..._gardes];
    notifyListeners();
  }

  @override
  void jetteTrajet(String id) {
    _gardes = [..._gardes.where((g) => g.id != id)];
    notifyListeners();
  }
}

class CameraEssai implements Camera {
  CameraEssai(this.prete, {this.muet = false});
  final bool muet;
  var enVeille = false, fermee = false;
  final Future<void>? prete;
  final _face = ValueNotifier(false);
  Timer? _temps;
  @override
  Widget get vue => ValueListenableBuilder(
    valueListenable: _face,
    builder: (_, f, e) => Transform.flip(flipX: f, child: e),
    child: Image.memory(paysage, fit: BoxFit.cover, gaplessPlayback: true, excludeFromSemantics: true),
  );
  @override
  void retourne() => _face.value = !_face.value;
  @override
  void eclaire(bool oui) {}
  @override
  Future<Photo?> photo() async => Photo(paysage);
  @override
  Future<bool> filme() async {
    await prete;
    _temps = Timer.periodic(const Duration(seconds: 1), (_) {});
    return true;
  }

  @override
  Future<Photo?> arrete() async => Photo(
    paysage,
    film: Duration(seconds: max(1, _temps!.tick)),
    muet: muet,
  );
  @override
  final ValueNotifier<bool> lampe = ValueNotifier(true);
  @override
  void veille(bool oui) => enVeille = oui;
  @override
  void ferme() {
    _temps?.cancel();
    _face.dispose();
    lampe.dispose();
    fermee = true;
  }
}

/// Le paysage, le temps de la vidéo.
class LecteurEssai implements Lecteur {
  LecteurEssai(this.duree);
  @override
  final Duration duree;
  @override
  final ValueNotifier<double> part = ValueNotifier(0);
  Timer? _temps;
  @override
  Widget get vue => Image.memory(paysage, fit: BoxFit.contain, gaplessPlayback: true, excludeFromSemantics: true);
  @override
  void joue(bool oui) {
    _temps?.cancel();
    if (!oui) return;
    if (part.value == 1) part.value = 0;
    _temps = Timer.periodic(const Duration(milliseconds: 100), (t) {
      part.value = min(1, part.value + 100 / duree.inMilliseconds);
      if (part.value == 1) t.cancel();
    });
  }

  @override
  void ferme() {
    _temps?.cancel();
    part.dispose();
  }
}
