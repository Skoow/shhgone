import 'package:flutter/foundation.dart';

import 'modele.dart';
import 'reglages.dart';

/// Tout ce que les écrans lisent et demandent. Le moteur le fournit ; `essai/` le joue en mémoire.
/// Les écrans n'écrivent rien eux-mêmes : ils demandent, puis relisent quand la source prévient.
abstract class Source extends ChangeNotifier {
  /// L'heure du serveur, seule qui compte.
  DateTime get maintenant;

  Personne get moi;
  List<Identite> get identites;
  Reglages get reglages;
  void regle(Reglages r);

  List<Personne> get contacts;
  List<Demande> get demandes;
  void repondsDemande(Demande d, {required bool accepte});
  void favori(String id, bool oui);

  List<Discussion> get discussions;
  List<Categorie> get categories;
  void rangeCategories(List<Categorie> l);
  Discussion? discussion(String id);
  Personne? personne(String id);
  void marqueLue(String discussion);
  void epingleDiscussion(String discussion, bool oui);
  void changeDuree(String discussion, Duration d);

  List<Message> messages(String discussion);
  void ecris(String discussion, Contenu c);
  void efface(String discussion, String message);
  void reagis(String discussion, String message, String? emoji);
  void epingle(String discussion, String message, bool oui);
  void vote(String discussion, String message, int reponse);

  /// Quelqu'un partage sa position, dans un sens ou dans l'autre.
  bool get positionPartagee;

  List<Appel> get appels;
  void appelsVus();
}
