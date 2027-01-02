import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/donnees.dart';
import '../modele/camera.dart';
import '../modele/modele.dart';
import '../theme/icones.dart';

const _blanc = Color(0xFFFFFFFF);

/// Une vidéo entière, qui part d'elle-même ; un toucher l'arrête ou la reprend, et l'app quittée l'arrête.
class LitFilm extends StatefulWidget {
  const LitFilm(this.p, {super.key});
  final Photo p;
  @override
  State<LitFilm> createState() => _LitFilmState();
}

class _LitFilmState extends State<LitFilm> {
  Lecteur? _l;
  var _joue = true;
  late final _vie = AppLifecycleListener(onHide: () => _l == null ? _joue = false : _regle(false));

  @override
  void initState() {
    super.initState();
    _vie;
    _ouvre();
  }

  Future<void> _ouvre() async {
    final l = await Donnees.lis(context).ouvreVideo(widget.p);
    if (!mounted) return l?.ferme();
    if (l == null) {
      setState(() => _joue = false);
      return dit(context, 'Cette vidéo ne se lit pas', icone: 'warning');
    }
    l.part.addListener(_fin);
    setState(() => _l = l);
    if (_joue) l.joue(true);
  }

  void _fin() {
    if (_l!.part.value == 1) setState(() => _joue = false);
  }

  void _regle(bool oui) {
    setState(() => _joue = oui);
    _l!.joue(oui);
  }

  @override
  void dispose() {
    _vie.dispose();
    _l?.ferme();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = _l, image = widget.p.image;
    final premiere = image == null
        ? const SizedBox()
        : Image.memory(image, fit: BoxFit.contain, width: double.infinity, excludeFromSemantics: true);
    return Semantics(
      label: 'Vidéo',
      hint: l == null ? null : (_joue ? 'Arrêter' : 'Lire'),
      button: true,
      onTap: l == null ? null : () => _regle(!_joue),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        excludeFromSemantics: true,
        onTap: l == null ? null : () => _regle(!_joue),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          spacing: 16,
          children: [
            Flexible(
              child: Stack(
                alignment: Alignment.center,
                children: [
                  if (l == null)
                    premiere
                  else ...[
                    SizedBox(width: double.infinity, child: l.vue),
                    // La vidéo met un instant à paraître.
                    Positioned.fill(
                      child: ValueListenableBuilder(
                        valueListenable: l.part,
                        builder: (_, v, e) => v > 0 ? const SizedBox() : e!,
                        child: premiere,
                      ),
                    ),
                  ],
                  if (!_joue && l != null)
                    Container(
                      width: 54,
                      height: 54,
                      alignment: Alignment.center,
                      decoration: const BoxDecoration(color: Color(0x8C0B1D2A), shape: BoxShape.circle),
                      child: const Ic('play!', taille: 24, couleur: _blanc),
                    ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 24),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(2),
                child: Container(
                  height: 4,
                  color: const Color(0x40FFFFFF),
                  alignment: Alignment.centerLeft,
                  child: l == null
                      ? null
                      : ValueListenableBuilder(
                          valueListenable: l.part,
                          builder: (_, v, _) => FractionallySizedBox(
                            widthFactor: v,
                            heightFactor: 1,
                            child: const ColoredBox(color: _blanc),
                          ),
                        ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
