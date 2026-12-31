import 'package:flutter/foundation.dart';

import 'modele.dart';
import 'reglages.dart';

enum Piece { photo, galerie, vocal }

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

  /// Demande un contact ; il apparaît une fois la demande acceptée.
  void demande(Personne p);
  bool demandee(String id);

  List<Discussion> get discussions;
  List<Categorie> get categories;
  void rangeCategories(List<Categorie> l);
  Discussion? discussion(String id);
  Personne? personne(String id);
  void marqueLue(String discussion);
  void epingleDiscussion(String discussion, bool oui);
  void changeDuree(String discussion, Duration d);

  List<Message> messages(String discussion);

  /// Ce qui est tapé et pas encore envoyé, sur cet appareil seulement.
  String brouillon(String discussion);
  void gardeBrouillon(String discussion, String texte);
  void ecris(String discussion, Contenu c, {String? repond});

  /// Ouvre l'appareil photo, la galerie ou le micro du téléphone ; ce qui est choisi part dans la discussion.
  void joins(String discussion, Piece p);

  /// Refusé (faux) si le message a déjà été lu.
  bool modifie(String discussion, String message, String texte);
  void efface(String discussion, String message, {required bool partout});
  void nomme(String discussion, String message, String nom);
  void reagis(String discussion, String message, String? emoji);
  void epingle(String discussion, String message, bool oui);
  void vote(String discussion, String message, int reponse);

  /// Quelqu'un partage sa position, dans un sens ou dans l'autre.
  bool get positionPartagee;

  List<Appel> get appels;
  void appelsVus();
}
