import 'dart:typed_data';
import 'dart:ui';

import '../modele/carte.dart';
import '../modele/modele.dart';
import '../modele/source.dart';

/// Ce que le moteur ne sait pas faire : rien à montrer, et les gestes n'ont aucun effet.
abstract class SansMoteur extends Source {
  // --- pièces
  @override
  void nomme(String discussion, String message, String nom) {}

  // --- personnes et compte
  @override
  void signale(String id, String motif, String texte) {}
  @override
  void renomme(String nom) {}
  @override
  Future<bool> changeCompte(String compte) async => false;

  // --- appels : aucun micro n'est jamais ouvert.
  @override
  AppelDirect? get appel => null;
  @override
  void appelle(String discussion, {bool video = false}) {}
  @override
  void decroche() {}
  @override
  void raccroche() {}
  @override
  void hautParleur(bool oui) {}
  @override
  void coupeMicro(bool oui) {}
  @override
  void camera(bool oui) {}
  @override
  void ajouteAppel(String personne) {}
  @override
  double voix(String personne) => 0;
  @override
  List<Appel> get appels => const [];
  @override
  void appelsVus() {}
  @override
  void nommeEnregistrement(String appel, String nom) {}
  @override
  void effaceEnregistrement(String appel) {}
  @override
  void remetsEnregistrement(String appel, Vocal v) {}

  // --- Moments
  @override
  List<(Personne, List<Moment>)> get moments => const [];
  @override
  List<Moment> get mesMoments => const [];
  @override
  int get momentsDuJour => 0;
  @override
  bool momentsVus(String personne) => true;
  @override
  void momentRegarde(String personne, String moment) {}
  @override
  Future<Uint8List?> image(Piece p) async => null;
  @override
  Future<Publication> partageMoment(
    Photo p, {
    required String legende,
    required bool instant,
    required bool modifie,
    List<String> pour = const [],
    bool public = false,
  }) async => Publication.refusee;
  @override
  void montreMoment(String moment, List<String> pour, {bool public = false}) {}
  @override
  Future<bool> effaceMoment(String moment) async => false;
  @override
  void repondsMoment(String personne, Moment m, String texte) {}

  // --- carte : aucune position n'est jamais lue ni envoyée.
  @override
  bool partageVers(String id) => false;
  @override
  Future<bool> partage(String id, bool oui) async => false;
  @override
  Fond get fond => const _SansFond();
  @override
  Position? position(String personne) => null;
  @override
  List<Cercle> get cercles => const [];
  @override
  void rangeCercles(List<Cercle> l) {}
  @override
  List<Endroit> get endroits => const [];
  @override
  void poseEndroit(Endroit e) {}
  @override
  void retireEndroit(String id) {}
  @override
  Urgence urgence(String personne) => Urgence.non;
  @override
  Future<bool> accordeUrgence(String personne, bool oui) async => false;
  @override
  bool get aide => false;
  @override
  void appelleAide() {}
  @override
  void finitAide() {}
  @override
  Trajet? trajet(String personne) => null;
  @override
  List<TrajetGarde> get trajetsGardes => const [];
  @override
  void gardeTrajet(Trajet t) {}
  @override
  void jetteTrajet(String id) {}
}

class _SansFond implements Fond {
  const _SansFond();
  @override
  Size get taille => const Size(390, 844);
  @override
  double metres(Offset a, Offset b, {bool rail = false}) => (a - b).distance;
  @override
  void peins(Canvas z, {required bool nuit}) {}
  @override
  List<(String, Offset)> cherche(String saisi) => const [];
  @override
  String? adresse(Offset ou) => null;
}
