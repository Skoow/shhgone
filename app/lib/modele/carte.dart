import 'dart:ui';

/// Le plan d'une région. Les écrans ne connaissent que ses unités : la carte réelle viendra derrière lui.
abstract class Fond {
  Size get taille;

  /// Mètres d'un point à l'autre.
  double metres(Offset a, Offset b, {bool rail = false});
  void peins(Canvas z, {required bool nuit});

  /// Les adresses qui correspondent à ce qui est tapé, et celle d'un point. Cherchées sur l'appareil : rien ne part.
  List<(String, Offset)> cherche(String saisi);
  String? adresse(Offset ou);
}

class Position {
  const Position(this.ou, this.adresse, this.recue, {this.batterie});
  final Offset ou;
  final String adresse;
  final DateTime recue;

  /// Le téléphone s'est éteint ici, à ce niveau de batterie.
  final int? batterie;
}

/// Un groupe sur la carte : il ne voit que ce que je lui montre.
class Cercle {
  const Cercle(
    this.id,
    this.nom,
    this.membres, {
    this.attente = const {},
    this.trajet = false,
    this.endroits = const {},
  });
  static const max = 5, membresMax = 20;
  final String id, nom;
  final List<String> membres;

  /// Ceux qui n'ont pas encore accepté d'entrer.
  final Set<String> attente;

  /// Il voit mon trajet de 72 h ; les endroits où il apprend mon arrivée.
  final bool trajet;
  final Set<String> endroits;

  Cercle avec({String? nom, List<String>? membres, bool? trajet, Set<String>? endroits}) => Cercle(
    id,
    nom ?? this.nom,
    membres ?? this.membres,
    attente: attente,
    trajet: trajet ?? this.trajet,
    endroits: endroits ?? this.endroits,
  );
}

class Endroit {
  const Endroit(this.id, this.nom, [this.adresse = '', this.ou]);
  final String id, nom, adresse;
  final Offset? ou;
}

/// L'accord de recherche d'urgence avec quelqu'un, qui vaut dans les deux sens.
enum Urgence { non, attente, oui }

enum Allure {
  arret('map-pin', 'Sur place'),
  marche('person-simple-walk', 'À pied'),
  course('person-simple-run', 'En courant'),
  velo('bicycle', 'À vélo'),
  voiture('car', 'En voiture'),
  train('train', 'En train');

  const Allure(this.icone, this.nom);
  final String icone, nom;
}

/// Un point d'un trajet, et comment la personne va jusqu'au suivant.
class Pas {
  const Pas(this.ou, this.heure, this.allure, {this.adresse = '', this.connu, this.tour = const []});
  final Offset ou;
  final DateTime heure;
  final Allure allure;

  /// À l'arrêt : l'adresse, le nom que la personne lui a donné, et le bout de chemin si elle a tourné sur place.
  final String adresse;
  final String? connu;
  final List<Offset> tour;
}

/// Le chemin de quelqu'un sur 72 h au plus, gardé chiffré sur les téléphones.
class Trajet {
  const Trajet(this.de, this.pas, {this.batterie = const [], this.coupures = const [], this.reseaux = const []});
  final String de;
  final List<Pas> pas;
  final List<(DateTime, int)> batterie;
  final List<(DateTime, DateTime)> coupures;

  /// Le type de réseau capté, et ses barres sur 4 si le téléphone les donne.
  final List<(DateTime, String, int?)> reseaux;
}

class TrajetGarde {
  const TrajetGarde(this.id, this.trajet);
  static const max = 20;
  final String id;
  final Trajet trajet;
}
