import 'dart:convert';
import 'dart:typed_data';

import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../theme/couleurs.dart';

/// Ce que les écrans gardent sur cet appareil seulement ; le moteur le scelle avec le reste.
class Local {
  Local();

  Reglages reglages = const Reglages();
  List<Categorie> categories = const [
    Categorie('Conversations', auto: TypeAuto.personnes),
    Categorie('Groupes', auto: TypeAuto.groupes),
  ];
  final favoris = <String>{};
  final brouillons = <String, String>{};

  /// Numéro du minuteur du moteur, rang de la notification, teinte, par discussion.
  final minuteurs = <String, int>{}, notifs = <String, int>{};
  final teintes = <String, Teinte>{};

  /// Quand j'ai écrit le premier à un membre d'un groupe qui n'a pas encore répondu, en ms. Jamais ce que j'ai écrit.
  final premiers = <String, int>{};

  /// Illisible ou d'une version à venir : ce qui ne se comprend pas reprend sa valeur par défaut.
  Local.lis(String json) {
    final Object? v;
    try {
      v = jsonDecode(json);
    } on FormatException {
      return;
    }
    if (v is! Map) return;
    Map<String, T> carte<T>(Object? m) => {
      if (m is Map)
        for (final MapEntry(:key, :value) in m.entries)
          if (key is String && value is T) key: value,
    };
    T? nom<T extends Enum>(List<T> l, Object? n) => l.where((x) => x.name == n).firstOrNull;
    final r = carte<Object>(v['reglages']), b = carte<bool>(r['bascules']), c = carte<int>(r['choix']);
    final calme = r['calme'];
    reglages = Reglages(
      teinte: nom(Teinte.values, r['teinte']) ?? Teinte.minuit,
      jour: nom(Jour.values, r['jour']) ?? Jour.auto,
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
    if (v['categories'] case final List l) {
      categories = [
        for (final x in l.whereType<Map<Object?, Object?>>())
          Categorie(
            '${x['nom']}',
            icone: x['icone'] is int ? x['icone']! as int : 0,
            couleur: x['couleur'] is int ? x['couleur']! as int : 0,
            auto: nom(TypeAuto.values, x['auto']),
            discussions: {...?(x['ids'] as List?)?.whereType<String>()},
          ),
      ];
    }
    if (v['favoris'] case final List l) favoris.addAll(l.whereType());
    brouillons.addAll(carte(v['brouillons']));
    minuteurs.addAll(carte(v['minuteurs']));
    notifs.addAll(carte(v['notifs']));
    premiers.addAll(carte(v['premiers']));
    for (final MapEntry(:key, :value) in carte<String>(v['teintes']).entries) {
      if (nom(Teinte.values, value) case final t?) teintes[key] = t;
    }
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
      'premiers': premiers,
      'teintes': {for (final e in teintes.entries) e.key: e.value.name},
    }),
  );
}
