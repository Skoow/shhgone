import 'package:flutter/widgets.dart';

/// Une image que le système dessine lui-même, caméra ou vidéo, remise droite.
class VueNative extends StatelessWidget {
  const VueNative(this.v, {super.key, required this.fit});

  /// Ce que dit `Camera.kt`, `Lecteur.kt` ou leurs pareils d'iOS.
  final Map<Object?, Object?> v;
  final BoxFit fit;

  @override
  Widget build(BuildContext context) => ClipRect(
    child: FittedBox(
      fit: fit,
      child: Transform.flip(
        flipX: v['miroir'] == true,
        child: RotatedBox(
          quarterTurns: v['tours']! as int,
          child: SizedBox(
            width: (v['largeur']! as int).toDouble(),
            height: (v['hauteur']! as int).toDouble(),
            child: Texture(textureId: v['texture']! as int),
          ),
        ),
      ),
    ),
  );
}
