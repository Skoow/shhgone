import 'dart:typed_data';
import 'dart:ui';

import '../modele/carte.dart';
import '../modele/modele.dart';
import '../modele/source.dart';

/// Ce que le pont ne branche pas encore : rien à montrer, et les gestes ne font rien. Chaque fonction
/// branchée quitte ce fichier pour [SourceMoteur] ; il disparaît avec la dernière.
abstract class SansMoteur extends Source {
  // --- groupes
  @override
  String creeGroupe(String nom, Set<String> membres, {Duration? vie, bool cacheComptes = false}) => '';
  @override
  void renommeGroupe(String groupe, String nom) {}
  @override
  void proposeDuree(String groupe, Duration d) {}
  @override
  void invite(String groupe, Set<String> personnes) {}
  @override
  void repondsEntree(String groupe, Demande d, {required bool accepte}) {}
  @override
  void administre(String groupe, String personne, bool oui) {}
  @override
  void retire(String groupe, String personne) {}
  @override
  void quitte(String groupe) {}
  @override
  String lienGroupe(String groupe) => '';

  // --- pièces, sondages
  @override
  void joins(String discussion, Piece p) {}
  @override
  void nomme(String discussion, String message, String nom) {}
  @override
  void vote(String discussion, String message, int reponse) {}

  // --- personnes et compte
  @override
  void signale(String id, String motif, String texte) {}
  @override
  void verifie(String id) {}
  @override
  void renomme(String nom) {}
  @override
  Future<bool> changeCompte(String compte) async => false;
  @override
  CodeQr monCode() => const CodeQr(1, [false]);
  @override
  Espace get espace => const Espace(messages: 0, fichiers: 0, moments: 0, total: 5000000000);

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
  void partageMoment(
    Uint8List image, {
    required String legende,
    required Duration ecran,
    required Duration vie,
    required bool instant,
    required bool modifie,
    String? pour,
  }) {}
  @override
  void montreMoment(String moment, String? categorie) {}
  @override
  void effaceMoment(String moment) {}
  @override
  void repondsMoment(String personne, Moment m, String texte) {}

  // --- carte : aucune position n'est jamais lue ni envoyée.
  @override
  bool partageVers(String id) => false;
  @override
  void partage(String id, bool oui) {}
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
  void accordeUrgence(String personne, bool oui) {}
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
  @override
  bool get positionPartagee => false;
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
