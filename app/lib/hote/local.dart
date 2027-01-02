import 'dart:convert';
import 'dart:typed_data';

import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/sursis.dart';
import '../theme/couleurs.dart';
import 'appels.dart' show LigneAppel;

/// Le moteur ne garde pas un message parti ou reçu avec une demande. Heures en ms ; [fin] : effacement ; [ouvert] : une réponse l'a suivi.
typedef Premier = ({bool moi, int heure, String texte, int fin, bool ouvert});

T? _nom<T extends Enum>(List<T> l, Object? n) => l.where((x) => x.name == n).firstOrNull;

Map<String, T> _carte<T>(Object? m) => {
  if (m is Map)
    for (final MapEntry(:key, :value) in m.entries)
      if (key is String && value is T) key: value,
};

/// Illisible : vide.
Map<Object?, Object?> _objet(String json) {
  try {
    final v = jsonDecode(json);
    return v is Map ? v : const {};
  } on FormatException {
    return const {};
  }
}

/// Les réglages de l'app, les mêmes pour toutes les identités ; sur cet appareil seulement.
class Communs {
  Communs();

  Reglages reglages = const Reglages();

  /// Couleur choisie, par identité ajoutée ; '' : la première.
  final couleurs = <String, int>{};

  /// « Ne pas déranger », en ms ; rien : arrêté.
  int? silence;

  /// Ce qui ne se comprend pas reprend sa valeur par défaut.
  Communs.lis(String json) {
    final v = _objet(json);
    final r = _carte<Object>(v['reglages']), b = _carte<bool>(r['bascules']), c = _carte<int>(r['choix']);
    final calme = r['calme'];
    reglages = Reglages(
      teinte: _nom(Teinte.values, r['teinte']) ?? Teinte.minuit,
      jour: _nom(Jour.values, r['jour']) ?? Jour.auto,
      police: r['police'] is String ? r['police']! as String : 'Onest',
      bascules: {for (final k in Cle.values) k: ?b[k.name]},
      choix: {
        for (final k in Choix.values)
          if (c[k.name] case final i? when i >= 0 && i < k.valeurs.length) k: i,
      },
      calme: calme is List && calme.length == 2 && calme.every((x) => x is int)
          ? (calme[0] as int, calme[1] as int)
          : const Reglages().calme,
    );
    couleurs.addAll(_carte(v['couleurs']));
    if (v['silence'] case final int t) silence = t;
  }

  Uint8List enOctets() => utf8.encode(
    jsonEncode({
      'reglages': {
        'teinte': reglages.teinte.name,
        'jour': reglages.jour.name,
        'police': reglages.police,
        'bascules': {for (final e in reglages.bascules.entries) e.key.name: e.value},
        'choix': {for (final e in reglages.choix.entries) e.key.name: e.value},
        'calme': [reglages.calme.$1, reglages.calme.$2],
      },
      'couleurs': couleurs,
      'silence': ?silence,
    }),
  );
}

/// Ce que les écrans gardent d'une identité, sur cet appareil seulement ; le moteur le scelle avec le reste.
class Local {
  Local();

  List<Categorie> categories = const [
    Categorie('Conversations', auto: TypeAuto.personnes),
    Categorie('Groupes', auto: TypeAuto.groupes),
  ];
  final favoris = <String>{};
  final brouillons = <String, String>{};

  /// Numéro du minuteur du moteur, rang de la notification, teinte, par discussion.
  final minuteurs = <String, int>{}, notifs = <String, int>{};
  final teintes = <String, Teinte>{};

  /// Par membre hors contacts : le message qui a ouvert ou demande à ouvrir la discussion.
  final premiers = <String, Premier>{};
  List<LigneAppel> appels = const [];

  /// Supprimés à l'écran, pas encore pour de bon.
  final retraits = <Retrait>{};

  /// Illisible ou d'une version à venir : ce qui ne se comprend pas reprend sa valeur par défaut.
  Local.lis(String json) {
    final v = _objet(json);
    if (v['categories'] case final List l) {
      categories = [
        for (final x in l.whereType<Map<Object?, Object?>>())
          Categorie(
            '${x['nom']}',
            icone: x['icone'] is int ? x['icone']! as int : 0,
            couleur: x['couleur'] is int ? x['couleur']! as int : 0,
            auto: _nom(TypeAuto.values, x['auto']),
            discussions: {...?(x['ids'] as List?)?.whereType<String>()},
          ),
      ];
    }
    if (v['favoris'] case final List l) favoris.addAll(l.whereType());
    brouillons.addAll(_carte(v['brouillons']));
    minuteurs.addAll(_carte(v['minuteurs']));
    notifs.addAll(_carte(v['notifs']));
    for (final MapEntry(:key, :value) in _carte<List<Object?>>(v['premiers']).entries) {
      if (value case [final bool moi, final int heure, final String texte, final int fin, final bool ouvert]) {
        premiers[key] = (moi: moi, heure: heure, texte: texte, fin: fin, ouvert: ouvert);
      }
    }
    if (v['retraits'] case final List l) {
      for (final x in l) {
        if (x case [final String ou, final String quoi]) retraits.add((ou: ou, quoi: quoi));
      }
    }
    if (v['appels'] case final List l) {
      final sens = SensAppel.values.asNameMap();
      appels = [
        for (final x in l)
          if (x case [
            final String ik,
            final Object s,
            final int heure,
            final int duree,
            final bool video,
            final bool neuf,
          ])
            if (sens[s] case final sens?) (ik: ik, sens: sens, heure: heure, duree: duree, video: video, neuf: neuf),
      ];
    }
    for (final MapEntry(:key, :value) in _carte<String>(v['teintes']).entries) {
      if (_nom(Teinte.values, value) case final t?) teintes[key] = t;
    }
  }

  Uint8List enOctets() => utf8.encode(
    jsonEncode({
      'categories': [
        for (final c in categories)
          {
            'nom': c.nom,
            'icone': c.icone,
            'couleur': c.couleur,
            'auto': ?c.auto?.name,
            'ids': [...c.discussions],
          },
      ],
      'favoris': [...favoris],
      'brouillons': brouillons,
      'minuteurs': minuteurs,
      'notifs': notifs,
      'premiers': {
        for (final MapEntry(:key, value: p) in premiers.entries) key: [p.moi, p.heure, p.texte, p.fin, p.ouvert],
      },
      'retraits': [
        for (final r in retraits) [r.ou, r.quoi],
      ],
      'appels': [
        for (final a in appels) [a.ik, a.sens.name, a.heure, a.duree, a.video, a.neuf],
      ],
      'teintes': {for (final e in teintes.entries) e.key: e.value.name},
    }),
  );
}
