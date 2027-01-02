import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/systeme.dart';
import '../commun/temps.dart';
import '../modele/camera.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';

const _blanc = Color(0xFFFFFFFF), _rouge = Color(0xFFFF4560);

enum _Mode { photo, video, texte }

/// Le seul appareil photo de l'app. Rend la prise ; une prise vide : « Texte » ; rien : fermé.
/// [galerie] : ce qu'ouvre son bouton dans une discussion ; un Moment a un retardateur à la place.
Future<({Photo? photo})?> ouvreCamera(
  BuildContext context, {
  required Duration max,
  bool texte = false,
  VoidCallback? galerie,
}) async {
  final s = Donnees.lis(context);
  if (!await s.permetCamera()) {
    if (context.mounted) {
      dit(context, 'Caméra non permise', icone: 'camera', bouton: 'Réglages', annule: reglagesTelephone);
    }
    return null;
  }
  final camera = await s.ouvreCamera(max);
  if (!context.mounted) {
    camera?.ferme();
    return null;
  }
  if (camera == null) {
    dit(context, 'Aucune caméra ne répond', icone: 'warning');
    return null;
  }
  return Navigator.of(context).push(
    PageRouteBuilder<({Photo? photo})>(
      transitionDuration: t2,
      reverseTransitionDuration: t2,
      pageBuilder: (_, _, _) => _EcranCamera(camera, max, [
        _Mode.photo,
        if (s.sait(Fonction.videos)) _Mode.video,
        if (texte) _Mode.texte,
      ], galerie),
      transitionsBuilder: (_, a, _, e) => FadeTransition(opacity: a, child: e),
    ),
  );
}

class _EcranCamera extends StatefulWidget {
  const _EcranCamera(this.camera, this.max, this.modes, this.galerie);
  final Camera camera;
  final Duration max;
  final List<_Mode> modes;
  final VoidCallback? galerie;

  @override
  State<_EcranCamera> createState() => _EcranCameraState();
}

class _EcranCameraState extends State<_EcranCamera> with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  // Le temps filmé n'est pas une animation : il reste le même quand les mouvements sont réduits.
  late final _film = AnimationController(
    vsync: this,
    duration: widget.max,
    animationBehavior: AnimationBehavior.preserve,
  )..addStatusListener((e) => e == AnimationStatus.completed ? _arrete() : null);
  var _mode = _Mode.photo, _lampe = false, _eclair = false, _occupe = false, _derriere = false, _veille = false;
  var _retard = 0, _reste = 0;
  Timer? _compte;

  bool get _filme => _film.isAnimating;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _compte?.cancel();
    _film.dispose();
    widget.camera.ferme();
    super.dispose();
  }

  /// La caméra ne voit rien derrière un autre écran, ni tant que l'app est verrouillée.
  @override
  void didChangeAppLifecycleState(AppLifecycleState e) {
    _derriere = e == AppLifecycleState.paused;
    if (_derriere) {
      _annule();
      if (_filme) _arrete();
    }
    _regle();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _regle();
  }

  void _regle() {
    final s = Donnees.of(context), veille = _derriere || s.voilee || s.porte != Porte.ouverte;
    if (veille == _veille) return;
    widget.camera.veille(_veille = veille);
  }

  void _annule() {
    _compte?.cancel();
    setState(() => _reste = 0);
  }

  void _touche() {
    if (_occupe) return;
    if (_filme) {
      if (_film.lastElapsedDuration! >= const Duration(seconds: 1)) _arrete();
      return;
    }
    if (_reste > 0) return _annule();
    if (_retard == 0) {
      _prend();
      return;
    }
    setState(() => _reste = _retard);
    _compte = Timer.periodic(const Duration(seconds: 1), (t) {
      setState(() => _reste--);
      if (_reste > 0) return;
      t.cancel();
      _prend();
    });
  }

  Future<void> _prend() async {
    setState(() => _occupe = true);
    if (_mode == _Mode.video) {
      final oui = await widget.camera.filme();
      if (!mounted) return;
      if (oui) _film.forward(from: 0);
      setState(() => _occupe = false);
      if (oui && _derriere) return _arrete();
      return oui ? null : _rate();
    }
    setState(() => _eclair = true);
    _rends(await widget.camera.photo());
  }

  Future<void> _arrete() async {
    if (_occupe) return;
    setState(() => _occupe = true);
    _film.stop();
    _rends(await widget.camera.arrete());
  }

  void _rends(Photo? p) {
    if (!mounted) return;
    if (p != null) return Navigator.of(context).pop((photo: p));
    setState(() => _occupe = _eclair = false);
    _rate();
  }

  void _rate() => dit(context, 'Prise ratée, à refaire', icone: 'warning');

  void _va(int i) {
    if (i < 0 || i >= widget.modes.length || _filme || _reste > 0 || _occupe) return;
    if (widget.modes[i] == _Mode.texte) return Navigator.of(context).pop((photo: null));
    setState(() => _mode = widget.modes[i]);
  }

  @override
  Widget build(BuildContext context) {
    final video = _mode == _Mode.video, actif = _filme || _reste > 0, rang = widget.modes.indexOf(_mode);
    Widget rond(String icone, String nom, VoidCallback f, {bool fort = false}) => Rond(
      icone,
      nom: nom,
      taille: 52,
      verre: !fort,
      fond: fort ? const Color(0xFFFFD04A) : null,
      glace: Glace.photo,
      couleur: fort ? const Color(0xFF15171C) : _blanc,
      onTap: f,
    );
    Widget cache(bool oui, Widget e) => IgnorePointer(
      ignoring: oui,
      child: ExcludeSemantics(
        excluding: oui,
        child: AnimatedOpacity(opacity: oui ? 0 : 1, duration: t2, child: e),
      ),
    );
    return ColoredBox(
      color: const Color(0xFF000000),
      child: Stack(
        fit: StackFit.expand,
        children: [
          GestureDetector(
            excludeFromSemantics: true,
            onHorizontalDragEnd: (d) {
              if (d.primaryVelocity!.abs() > 200) _va(rang - d.primaryVelocity!.sign.toInt());
            },
            child: widget.camera.vue,
          ),
          const Align(
            alignment: Alignment.bottomCenter,
            child: IgnorePointer(
              child: SizedBox(
                height: 270,
                width: double.infinity,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Color(0x00000000), Color(0xAA000000)],
                    ),
                  ),
                ),
              ),
            ),
          ),
          IgnorePointer(
            child: AnimatedOpacity(
              opacity: _eclair ? .85 : 0,
              duration: t2,
              child: const ColoredBox(color: _blanc),
            ),
          ),
          if (_reste > 0)
            Align(
              alignment: const Alignment(0, -.35),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  '$_reste',
                  textScaler: TextScaler.noScaling,
                  style: style(132, 700, _blanc).copyWith(height: 1),
                ),
              ),
            ),
          Positioned(
            left: 16,
            right: 16,
            top: margeHaut(context),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                rond('x', 'Fermer', () => Navigator.of(context).pop()),
                ValueListenableBuilder(
                  valueListenable: widget.camera.lampe,
                  builder: (_, oui, _) => cache(
                    !oui,
                    rond(_lampe ? 'flashlight!' : 'flashlight', 'Lampe${_lampe ? ', allumée' : ''}', () {
                      setState(() => _lampe = !_lampe);
                      widget.camera.eclaire(_lampe);
                    }, fort: _lampe),
                  ),
                ),
              ],
            ),
          ),
          Positioned(
            left: 26,
            right: 26,
            bottom: max(18, margeBas(context)),
            child: Column(
              spacing: 14,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    cache(
                      actif,
                      widget.galerie == null
                          ? _Retard(_retard, rond: rond, onChoix: (n) => setState(() => _retard = n))
                          : rond('image', 'Toutes les photos du téléphone', () {
                              Navigator.of(context).pop();
                              widget.galerie!();
                            }),
                    ),
                    Touche(
                      nom: actif
                          ? 'Arrêter'
                          : video
                          ? 'Filmer'
                          : 'Prendre la photo',
                      onTap: _touche,
                      retrait: .95,
                      child: AnimatedBuilder(
                        animation: _film,
                        builder: (_, e) => CustomPaint(painter: _Anneau(_filme ? _film.value : null), child: e),
                        child: SizedBox.square(
                          dimension: 82,
                          child: Center(
                            child: AnimatedContainer(
                              duration: t2,
                              curve: vite,
                              width: actif ? 30 : 64,
                              height: actif ? 30 : 64,
                              decoration: BoxDecoration(
                                color: video ? _rouge : _blanc,
                                borderRadius: BorderRadius.circular(actif ? 9 : 32),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    cache(_filme, rond('camera-rotate', 'Retourner la caméra', widget.camera.retourne)),
                  ],
                ),
                SizedBox(
                  height: 44,
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      if (widget.modes.length > 1) cache(actif, _Modes(widget.modes, rang, _va)),
                      if (_filme) _Temps(_film, widget.max),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Non, 3 ou 10 secondes : de quoi être soi-même sur la photo.
class _Retard extends StatelessWidget {
  const _Retard(this.n, {required this.rond, required this.onChoix});
  final int n;
  final Widget Function(String, String, VoidCallback) rond;
  final ValueChanged<int> onChoix;

  @override
  Widget build(BuildContext context) => Stack(
    clipBehavior: Clip.none,
    children: [
      rond(
        'timer',
        'Retardateur : ${n == 0 ? 'non' : '$n secondes'}',
        () => onChoix(switch (n) {
          0 => 3,
          3 => 10,
          _ => 0,
        }),
      ),
      if (n > 0)
        Positioned(
          right: -3,
          top: -3,
          child: IgnorePointer(
            child: ExcludeSemantics(
              child: Container(
                height: 22,
                constraints: const BoxConstraints(minWidth: 22),
                padding: const EdgeInsets.symmetric(horizontal: 5),
                decoration: BoxDecoration(color: _blanc, borderRadius: BorderRadius.circular(11)),
                child: Center(
                  widthFactor: 1,
                  child: Text('$n', textScaler: TextScaler.noScaling, style: style(13, 700, const Color(0xFF0B0C0F))),
                ),
              ),
            ),
          ),
        ),
    ],
  );
}

class _Modes extends StatelessWidget {
  const _Modes(this.l, this.rang, this.onVa);
  final List<_Mode> l;
  final int rang;
  final ValueChanged<int> onVa;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 84.0 * l.length,
    child: Stack(
      children: [
        AnimatedPositioned(
          duration: t3,
          curve: vite,
          left: 84.0 * rang,
          top: 4,
          width: 84,
          height: 36,
          child: DecoratedBox(
            decoration: BoxDecoration(color: const Color(0x33FFFFFF), borderRadius: BorderRadius.circular(18)),
          ),
        ),
        Row(
          children: [
            for (final (i, m) in l.indexed)
              Expanded(
                child: Touche(
                  choisi: i == rang,
                  onTap: () => onVa(i),
                  child: Center(
                    child: Text(
                      const ['Photo', 'Vidéo', 'Texte'][m.index],
                      textScaler: MediaQuery.textScalerOf(context).clamp(maxScaleFactor: 1.2),
                      style: style(15.5, 600, i == rang ? _blanc : const Color(0xD0FFFFFF)),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    ),
  );
}

/// « 0:12 / 3:00 », à la place des modes.
class _Temps extends StatelessWidget {
  const _Temps(this.film, this.max);
  final AnimationController film;
  final Duration max;

  @override
  Widget build(BuildContext context) => Container(
    height: 34,
    padding: const EdgeInsets.symmetric(horizontal: 15),
    decoration: BoxDecoration(color: const Color(0x99000000), borderRadius: BorderRadius.circular(17)),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 8,
      children: [
        const SizedBox.square(
          dimension: 10,
          child: DecoratedBox(
            decoration: BoxDecoration(color: _rouge, shape: BoxShape.circle),
          ),
        ),
        AnimatedBuilder(
          animation: film,
          builder: (_, _) => Text(
            chrono(max * film.value),
            textScaler: TextScaler.noScaling,
            style: style(17, 600, _blanc).copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
          ),
        ),
        Text('/ ${chrono(max)}', textScaler: TextScaler.noScaling, style: style(15, 500, const Color(0xBFFFFFFF))),
      ],
    ),
  );
}

/// Blanc au repos ; en filmant, il se remplit jusqu'à la limite.
class _Anneau extends CustomPainter {
  const _Anneau(this.part);
  final double? part;

  @override
  void paint(Canvas canvas, Size size) {
    final r = Rect.fromCircle(center: size.center(Offset.zero), radius: 39);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4;
    canvas.drawOval(r, p..color = part == null ? _blanc : const Color(0x4DFFFFFF));
    if (part case final v?) canvas.drawArc(r, -pi / 2, 2 * pi * v, false, p..color = _rouge);
  }

  @override
  bool shouldRepaint(_Anneau a) => a.part != part;
}
