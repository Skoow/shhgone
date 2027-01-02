import 'dart:typed_data';

import 'package:flutter/widgets.dart';

import '../commun/abri.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/tant_que.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/trace.dart';
import 'film.dart';

const _blanc = Color(0xFFFFFFFF);

/// Ce qui s'ouvre en grand, sur fond sombre. [mot] : ce qu'il en reste une fois fermé.
/// [avant] : pas encore envoyé, on revient sur ses pas.
Future<void> voisDocument(
  BuildContext context,
  Future<List<Uint8List>> pages,
  String nom, {
  String? mot,
  bool avant = false,
  Presence? tant,
}) => vision(context, tant: tant, (_) {
  final l = _Pages(pages, nom, mot, avant);
  return mot == null ? l : Abri(child: l);
});

/// Une photo entière, ou une vidéo qui se lit. [onTelecharge] : elle ne va sur le téléphone que par lui.
Future<void> voisPhoto(
  BuildContext context,
  Photo p, {
  bool avant = false,
  VoidCallback? onTelecharge,
  Presence? tant,
}) => vision(
  context,
  tant: tant,
  (x) => ColoredBox(
    color: const Color(0xFF05100F),
    child: Stack(
      fit: StackFit.expand,
      children: [
        InteractiveViewer(
          maxScale: 4,
          child: p.film == null ? Image.memory(p.image!, fit: BoxFit.contain, semanticLabel: 'Photo') : LitFilm(p),
        ),
        _Sortie(avant: avant),
        if (onTelecharge != null)
          Positioned(
            left: 32,
            right: 32,
            bottom: 24 + MediaQuery.paddingOf(x).bottom,
            child: Center(
              child: Touche(
                onTap: () {
                  Navigator.of(x).pop();
                  onTelecharge();
                },
                child: Container(
                  height: 50,
                  padding: const EdgeInsets.only(left: 19, right: 24),
                  decoration: BoxDecoration(color: _blanc, borderRadius: BorderRadius.circular(25)),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    spacing: 9,
                    children: [
                      const Ic('download-simple', taille: 21, couleur: Color(0xFF15171C)),
                      Text('Télécharger', style: style(16, 600, const Color(0xFF15171C))),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    ),
  ),
);

class _Sortie extends StatelessWidget {
  const _Sortie({required this.avant});
  final bool avant;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Positioned(
      left: avant ? 14 : null,
      right: avant ? null : 14,
      top: margeHaut(context),
      child: Rond(
        avant ? 'caret-left' : 'x',
        nom: avant ? 'Précédent' : 'Fermer',
        glace: avant ? Glace.claire : Glace.photo,
        couleur: avant ? c.encre : _blanc,
        onTap: () => Navigator.of(context).pop(),
      ),
    );
  }
}

/// Un écran sombre par-dessus le reste, aux couleurs de la nuit.
Future<T?> vision<T>(BuildContext context, WidgetBuilder page, {Presence? tant}) {
  final c = Donnees.lis(context).reglages.couleurs(nuit: true);
  return Navigator.of(context).push(
    _Vision<T>(
      (x) => Th(
        c: c,
        child: TantQue(tant ?? (_) => true, child: page(x)),
      ),
    ),
  );
}

class _Vision<T> extends PageRoute<T> {
  _Vision(this.page);
  final WidgetBuilder page;

  @override
  bool get opaque => false;
  @override
  bool get maintainState => true;
  @override
  Color? get barrierColor => null;
  @override
  String? get barrierLabel => null;
  @override
  Duration get transitionDuration => t2;
  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) =>
      Semantics(scopesRoute: true, explicitChildNodes: true, child: page(context));
  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) => FadeTransition(opacity: animation, child: child);
}

class _Pages extends StatelessWidget {
  const _Pages(this.pages, this.nom, this.mot, this.avant);
  final Future<List<Uint8List>> pages;
  final String nom;
  final String? mot;
  final bool avant;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: const Color(0xFF05100F),
      child: Stack(
        fit: StackFit.expand,
        children: [
          FutureBuilder(
            future: pages,
            builder: (_, r) => !r.hasData
                ? const SizedBox()
                : r.data!.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 40),
                      child: Text(
                        'Ce type de document ne se lit pas ici.',
                        textAlign: TextAlign.center,
                        style: style(16, 500, _blanc),
                      ),
                    ),
                  )
                : LayoutBuilder(
                    builder: (_, b) => InteractiveViewer(
                      maxScale: 4,
                      child: SingleChildScrollView(
                        child: ConstrainedBox(
                          constraints: BoxConstraints(minHeight: b.maxHeight),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            spacing: 14,
                            children: [
                              const SizedBox(height: 70),
                              for (final (i, p) in r.data!.indexed)
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(10),
                                  child: Image.memory(p, width: b.maxWidth * .84, semanticLabel: '$nom, page ${i + 1}'),
                                ),
                              const SizedBox(height: 70),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
          ),
          _Sortie(avant: avant),
          if (mot != null)
            Positioned(
              left: 0,
              right: 0,
              bottom: margeBas(context) + 12,
              child: Center(
                child: Container(
                  constraints: const BoxConstraints(minHeight: 38),
                  padding: const EdgeInsets.fromLTRB(12, 8, 16, 8),
                  decoration: BoxDecoration(color: const Color(0xB8202A29), borderRadius: BorderRadius.circular(19)),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    spacing: 8,
                    children: [
                      const Ic('hourglass-medium!', taille: 17, couleur: Color(0xFFFFB066)),
                      Text(mot!, style: style(14.5, 600, _blanc)),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Un œil dont la pupille est un 1 : à voir une seule fois.
class UneVue extends StatelessWidget {
  const UneVue({super.key, required this.taille, required this.couleur});
  final double taille;
  final Color couleur;

  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.square(taille), painter: _Oeil(couleur));
}

class _Oeil extends CustomPainter {
  _Oeil(this.couleur);
  final Color couleur;
  static final _trace = lisTrace(
    'M1.5 12C4 7.2 7.7 4.8 12 4.8S20 7.2 22.5 12C20 16.8 16.3 19.2 12 19.2S4 16.8 1.5 12ZM10.2 10 12.6 8.3V15.7',
  );

  @override
  void paint(Canvas z, Size t) => z
    ..scale(t.width / 24)
    ..drawPath(
      _trace,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.1
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..color = couleur,
    );

  @override
  bool shouldRepaint(_Oeil o) => o.couleur != couleur;
}
