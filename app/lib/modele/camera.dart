import 'package:flutter/widgets.dart';

import 'modele.dart';

/// L'appareil photo, ouvert le temps d'un écran. Rien de ce qu'il prend ne va dans la galerie du téléphone.
abstract class Camera {
  /// Ce qu'il voit, plein cadre.
  Widget get vue;
  void retourne();
  void eclaire(bool oui);

  /// Rien : la prise a échoué.
  Future<Photo?> photo();
  Future<bool> filme();
  Future<Photo?> arrete();
  void ferme();
}
