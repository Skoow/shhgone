import 'package:flutter/widgets.dart';

import '../commun/barre.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'reglages.dart';

/// Le menu de ma photo : mes identités, choisir plusieurs lignes de la page, les paramètres.
Future<void> monCompte(BuildContext context, {(String, VoidCallback)? choisir}) {
  final th = context.dependOnInheritedWidgetOfExactType<Th>()!;
  return Navigator.of(context).push(_Menu((f) => Th(c: th.c, police: th.police, child: _Contenu(context, choisir))));
}

class _Menu extends PopupRoute<void> {
  _Menu(this.corps);
  final WidgetBuilder corps;

  @override
  Color? get barrierColor => null;
  @override
  bool get barrierDismissible => true;
  @override
  String get barrierLabel => 'Fermer';
  @override
  Duration get transitionDuration => t2;

  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) =>
      Semantics(scopesRoute: true, explicitChildNodes: true, child: corps(context));

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) => FadeTransition(
    opacity: animation,
    child: MediaQuery.disableAnimationsOf(context)
        ? child
        : ScaleTransition(
            scale: CurvedAnimation(parent: animation, curve: vite).drive(Tween(begin: .9, end: 1)),
            alignment: Alignment.topLeft,
            child: child,
          ),
  );
}

class _Contenu extends StatelessWidget {
  const _Contenu(this.dessous, this.choisir);

  /// La page sous le menu.
  final BuildContext dessous;
  final (String, VoidCallback)? choisir;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), m = MediaQuery.of(context);
    final haut = margeHaut(context) + 52;
    void puis(VoidCallback f) {
      Navigator.of(context).pop();
      f();
    }

    Widget ligne(Widget tete, String nom, VoidCallback onTap, {String? sous, bool? choisi, String? dit}) => Touche(
      nom: dit,
      choisi: choisi,
      onTap: () => puis(onTap),
      retrait: .985,
      child: Container(
        constraints: BoxConstraints(minHeight: sous == null ? 50 : 58),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        child: Row(
          children: [
            SizedBox(width: 42, child: Center(child: tete)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(nom, style: style(16.5, 500, c.encre).copyWith(height: 1.28)),
                  if (sous != null)
                    Text(
                      sous,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: style(13.5, 450, c.gris).copyWith(height: 1.35),
                    ),
                ],
              ),
            ),
            if (choisi ?? false)
              Padding(
                padding: const EdgeInsets.only(left: 10, right: 4),
                child: Ic('check', taille: 19, couleur: c.action),
              ),
          ],
        ),
      ),
    );
    Widget identite(Identite i) {
      final ici = i.personne.id == s.moi.id, n = ici || i.horsLigne ? 0 : i.nonLus;
      return ligne(
        PhotoIdentite(i, taille: 36, nombre: n, fond: Color(i.couleur)),
        i.personne.nom,
        () => s.choisisIdentite(i.personne.compte),
        sous: '@${i.personne.compte}',
        choisi: ici,
        dit: '${i.personne.nom}, @${i.personne.compte}${n > 0 ? ', $n non lu${n > 1 ? 's' : ''}' : ''}',
      );
    }

    return Align(
      alignment: Alignment.topLeft,
      child: Padding(
        padding: EdgeInsets.fromLTRB(16, haut, 16, 16),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: 342, maxHeight: m.size.height - haut - 16),
          child: Verre(
            rayon: 26,
            glace: Glace.menu,
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  for (final i in s.identites) identite(i),
                  Container(height: 1, margin: const EdgeInsets.fromLTRB(16, 5, 16, 5), color: c.trait),
                  if (choisir case (final nom, final f)?) ligne(Ic('check-circle', couleur: c.encre), nom, f),
                  ligne(
                    Ic('gear-six', couleur: c.encre),
                    'Paramètres',
                    () => va<void>(dessous, (_) => const EcranReglages()),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
