import 'dart:typed_data';
import 'dart:ui';

enum FondTheme {
  uni('Uni'),
  degrade('Dégradé'),
  dessins('Dessins'),
  photo('Photo');

  const FondTheme(this.nom);
  final String nom;
}

/// Ce dont on choisit la couleur, à part de la teinte du thème.
enum Cible {
  envoyees('Envoyées'),
  recues('Reçues'),
  boutons('Boutons'),
  coches('Coches');

  const Cible(this.nom);
  final String nom;
}

/// Une couleur choisie : unie ou en dégradé. [force], de 0 à 1 : pâle, elle se fond dans la page.
class Nuance {
  const Nuance(this.debut, {this.fin, this.force = 1});
  final Color debut;
  final Color? fin;
  final double force;

  Nuance avec({Color? debut, Color? Function()? fin, double? force}) =>
      Nuance(debut ?? this.debut, fin: fin == null ? this.fin : fin(), force: force ?? this.force);
}

/// Un thème fait par la personne.
class ThemeCree {
  const ThemeCree({
    required this.id,
    required this.nom,
    required this.h,
    required this.c,
    this.fond = FondTheme.uni,
    this.degrade = 0,
    this.dessins = 'plage',
    this.soie = 1,
    this.photo,
    this.voile = .25,
    this.police = 'Onest',
    this.nuances = const {},
  });

  final String id, nom, dessins, police;
  final double h, c, voile;
  final FondTheme fond;

  /// Le rang du dégradé, et celui de la soie, montrée tant qu'il n'y a pas de [photo].
  final int degrade, soie;
  final Uint8List? photo;
  final Map<Cible, Nuance> nuances;

  ThemeCree avec({
    String? nom,
    double? h,
    double? c,
    FondTheme? fond,
    int? degrade,
    String? dessins,
    int? soie,
    Uint8List? Function()? photo,
    double? voile,
    String? police,
    Map<Cible, Nuance>? nuances,
  }) => ThemeCree(
    id: id,
    nom: nom ?? this.nom,
    h: h ?? this.h,
    c: c ?? this.c,
    fond: fond ?? this.fond,
    degrade: degrade ?? this.degrade,
    dessins: dessins ?? this.dessins,
    soie: soie ?? this.soie,
    photo: photo == null ? this.photo : photo(),
    voile: voile ?? this.voile,
    police: police ?? this.police,
    nuances: nuances ?? this.nuances,
  );
}
