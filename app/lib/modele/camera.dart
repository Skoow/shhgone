import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import 'modele.dart';

/// L'appareil photo, ouvert le temps d'un écran. Rien de ce qu'il prend ne va dans la galerie du téléphone.
abstract class Camera {
  /// Ce qu'il voit, plein cadre ; noir tant qu'il ne voit rien.
  Widget get vue;

  /// Cette caméra a une lampe.
  ValueListenable<bool> get lampe;
  void retourne();
  void eclaire(bool oui);

  /// Rien : la prise a échoué.
  Future<Photo?> photo();
  Future<bool> filme();
  Future<Photo?> arrete();

  /// Caméra et micro coupés, puis rallumés.
  void veille(bool oui);
  void ferme();
}

/// Une vidéo ouverte, arrêtée à sa première image.
abstract class Lecteur {
  Widget get vue;
  Duration get duree;

  /// Où elle en est, de 0 à 1 : finie.
  ValueListenable<double> get part;

  /// Finie, elle reprend au début.
  void joue(bool oui);
  void ferme();
}
