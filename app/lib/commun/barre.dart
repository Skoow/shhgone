import 'package:flutter/widgets.dart';

import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'avatar.dart';
import 'champ.dart';
import 'composants.dart';
import 'donnees.dart';

/// Les autres identités où des messages attendent.
List<Identite> nonLusAilleurs(Source s) => [
  for (final i in s.identites)
    if (i.personne.id != s.moi.id && i.nonLus > 0 && !i.horsLigne) i,
];

/// Le fond de la zone du haut, qui la détache de ce qui défile.
class ZoneHaut extends StatelessWidget {
  const ZoneHaut({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), pleine = MediaQuery.highContrastOf(context);
    final (de, a) = c.zone;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: pleine ? c.carte : null,
        gradient: pleine
            ? null
            : LinearGradient(begin: const Alignment(-.5, -1), end: const Alignment(.5, 1), colors: [de, a]),
        borderRadius: const BorderRadius.vertical(bottom: Radius.circular(28)),
        boxShadow: c.nuit
            ? null
            : [
                BoxShadow(
                  color: c.action.withValues(alpha: .25),
                  blurRadius: 22,
                  spreadRadius: -12,
                  offset: const Offset(0, 6),
                ),
              ],
      ),
      child: Padding(padding: const EdgeInsets.only(bottom: 12), child: child),
    );
  }
}

/// La recherche d'un onglet.
typedef Cherche = ({TextEditingController texte, ValueChanged<String> onChanged, ValueChanged<String>? onValide});

/// Le compte à gauche, le titre, et les gestes dans une capsule. La loupe s'ouvre sur toute la ligne.
class EnTeteOnglet extends StatefulWidget {
  const EnTeteOnglet(this.titre, {super.key, required this.onCompte, this.cherche, this.gestes = const []});
  final String titre;
  final VoidCallback onCompte;
  final Cherche? cherche;
  final List<BoutonBarre> gestes;

  @override
  State<EnTeteOnglet> createState() => _EnTeteOngletState();
}

class _EnTeteOngletState extends State<EnTeteOnglet> {
  static const _haut = 46.0;
  final _foyer = FocusNode();
  var _ouverte = false;

  @override
  void initState() {
    super.initState();
    _foyer.addListener(_quitte);
    widget.cherche?.texte.addListener(_quitte);
  }

  @override
  void dispose() {
    widget.cherche?.texte.removeListener(_quitte);
    _foyer.dispose();
    super.dispose();
  }

  /// Vide et sans clavier, la recherche se referme.
  void _quitte() {
    final oui = _foyer.hasFocus || (widget.cherche?.texte.text.isNotEmpty ?? false);
    if (oui != _ouverte) setState(() => _ouverte = oui);
  }

  void _ouvre() {
    setState(() => _ouverte = true);
    WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? _foyer.requestFocus() : null);
  }

  void _ferme() {
    final k = widget.cherche!;
    k.texte.clear();
    k.onChanged('');
    _foyer.unfocus();
    setState(() => _ouverte = false);
  }

  Widget _champ(Cherche k) => Row(
    children: [
      const SizedBox(width: 12),
      Ic('magnifying-glass', taille: 22, couleur: Th.of(context).encre),
      const SizedBox(width: 9),
      Expanded(
        child: Champ(
          texte: k.texte,
          foyer: _foyer,
          indice: 'Rechercher',
          onChanged: k.onChanged,
          onValide: k.onValide,
          suggestions: false,
        ),
      ),
      BoutonBarre('x', nom: 'Fermer la recherche', onTap: _ferme),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), w = widget, k = w.cherche;
    final n = w.gestes.length + (k == null ? 0 : 1);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: LayoutBuilder(
        builder: (context, b) {
          final petit = n * BoutonBarre.large(context) + 6;
          return TweenAnimationBuilder(
            tween: Tween(end: _ouverte ? 1.0 : 0.0),
            duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : t3,
            curve: vite,
            builder: (context, p, _) => SizedBox(
              height: _haut,
              child: Stack(
                children: [
                  if (p < 1)
                    Positioned.fill(
                      right: n == 0 ? 0 : petit + 11,
                      child: Opacity(
                        opacity: 1 - p,
                        child: Row(
                          spacing: 11,
                          children: [
                            _Compte(onTap: w.onCompte),
                            Expanded(
                              child: Semantics(
                                header: true,
                                child: FittedBox(
                                  fit: BoxFit.scaleDown,
                                  alignment: Alignment.centerLeft,
                                  child: Text(w.titre, style: style(27, 700, c.encre, -.54).copyWith(height: 1.2)),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  if (n > 0)
                    Positioned(
                      key: const ValueKey('gestes'),
                      right: 0,
                      top: 0,
                      bottom: 0,
                      width: petit + (b.maxWidth - petit) * p,
                      child: Verre(
                        rayon: _haut / 2,
                        glace: Glace.vitre,
                        lisse: true,
                        child: _ouverte && k != null
                            ? _champ(k)
                            : Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  if (k != null) BoutonBarre('magnifying-glass', nom: 'Rechercher', onTap: _ouvre),
                                  ...w.gestes,
                                ],
                              ),
                      ),
                    ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Ma photo, cerclée de la couleur de l'identité, et les non lus des autres.
class _Compte extends StatelessWidget {
  const _Compte({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), n = nonLusAilleurs(s).fold(0, (n, i) => n + i.nonLus);
    return Touche(
      nom: 'Mon compte${n > 0 ? ', $n non lu${n > 1 ? 's' : ''} sur les autres identités' : ''}',
      onTap: onTap,
      retrait: .92,
      child: SizedBox(
        height: 46,
        child: Center(
          child: PhotoIdentite(s.identites.firstWhere((i) => i.personne.id == s.moi.id), taille: 38, nombre: n),
        ),
      ),
    );
  }
}

/// La photo d'une identité dans l'anneau de sa couleur ; son nombre sur le coin.
class PhotoIdentite extends StatelessWidget {
  const PhotoIdentite(this.i, {super.key, required this.taille, this.nombre = 0, this.fond});
  final Identite i;
  final double taille;
  final int nombre;
  final Color? fond;

  @override
  Widget build(BuildContext context) => Stack(
    clipBehavior: Clip.none,
    children: [
      Container(
        padding: const EdgeInsets.all(1),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          border: Border.all(color: Color(i.couleur), width: 2),
        ),
        child: Avatar(i.personne, taille: taille, rond: true, bouclier: false, jeton: false),
      ),
      if (nombre > 0)
        Positioned(
          right: -6,
          top: -4,
          child: Nombre(nombre, fond: fond, encre: fond == null ? null : const Color(0xFFFFFFFF)),
        ),
    ],
  );
}

/// Un geste de la capsule ; [point] : du nouveau, sans le compter.
class BoutonBarre extends StatelessWidget {
  const BoutonBarre(this.icone, {super.key, required this.nom, required this.onTap, this.point = false});
  final String icone, nom;
  final VoidCallback onTap;
  final bool point;

  static double large(BuildContext x) => MediaQuery.sizeOf(x).width <= 350 ? 38 : 44;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), l = large(context);
    return Touche(
      nom: nom,
      onTap: onTap,
      retrait: .92,
      child: SizedBox(
        width: l,
        height: 46,
        child: Stack(
          alignment: Alignment.center,
          children: [
            Ic(icone, taille: icone == 'x' ? 19 : 24, couleur: c.encre),
            if (point) Positioned(right: l / 2 - 15, top: 8, child: const Point()),
          ],
        ),
      ),
    );
  }
}

class Point extends StatelessWidget {
  const Point({super.key});

  @override
  Widget build(BuildContext context) => Container(
    width: 9,
    height: 9,
    decoration: BoxDecoration(color: Th.of(context).action, shape: BoxShape.circle),
  );
}

/// Des filtres sous l'en-tête ; trop larges, ils défilent.
class FiltresBarre extends StatelessWidget {
  const FiltresBarre(this.l, {super.key});
  final List<Widget> l;

  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.centerLeft,
    heightFactor: 1,
    child: SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      clipBehavior: Clip.none,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      child: Row(spacing: MediaQuery.sizeOf(context).width <= 350 ? 6 : 8, children: l),
    ),
  );
}

class HorsReseau extends StatelessWidget {
  const HorsReseau({super.key});

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return !Donnees.of(context).horsReseau
        ? const SizedBox()
        : Semantics(
            liveRegion: true,
            child: Container(
              margin: const EdgeInsets.fromLTRB(18, 10, 18, 2),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(16)),
              child: Row(
                spacing: 9,
                children: [
                  Ic('wifi-slash', taille: 19, couleur: c.gris),
                  Flexible(child: Text('Pas de réseau', style: style(14.5, 400, c.gris).copyWith(height: 1.25))),
                ],
              ),
            ),
          );
  }
}
