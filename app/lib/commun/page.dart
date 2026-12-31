import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'composants.dart';
import 'feuille.dart';

/// Hauteur de la barre des onglets, sans la marge du système.
const hautOnglets = 64.0;

/// Les marges du haut et du bas, sous les encoches ; sur iPhone, la barre d'accueil laisse un peu de sa place.
double margeHaut(BuildContext x) => max(14, MediaQuery.paddingOf(x).top - 5);
double margeBas(BuildContext x) =>
    max(14, MediaQuery.paddingOf(x).bottom - (defaultTargetPlatform == TargetPlatform.iOS ? 10 : 0));

/// Une page à titre : l'en-tête, puis ce qui défile, fondu sous la barre du bas.
class PageTitre extends StatelessWidget {
  const PageTitre({
    super.key,
    required this.titre,
    required this.enfants,
    this.retour = false,
    this.droite,
    this.sous,
    this.fond,
    this.onglets = true,
    this.plus,
  });
  final String titre;
  final bool retour;
  final Widget? droite;

  /// Sous le titre, sans défiler : recherche, filtres.
  final Widget? sous;
  final List<Widget> enfants;
  final Color? fond;

  /// La barre des onglets est dessous.
  final bool onglets;
  final Widget? plus;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), bas = margeBas(context) + (onglets ? hautOnglets : 0);
    return ColoredBox(
      color: fond ?? c.fond,
      child: Stack(
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: EdgeInsets.fromLTRB(retour ? 14 : 26, margeHaut(context), 26, 4),
                child: Row(
                  children: [
                    if (retour)
                      Padding(
                        padding: const EdgeInsets.only(right: 12),
                        child: Rond('caret-left', nom: 'Retour', onTap: () => Navigator.of(context).pop()),
                      ),
                    Expanded(
                      child: Semantics(
                        header: true,
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: Alignment.centerLeft,
                          child: Text(titre, style: style(retour ? 31 : 34, 600, c.encre, -.75).copyWith(height: 1.1)),
                        ),
                      ),
                    ),
                    ?droite,
                  ],
                ),
              ),
              ?sous,
              Expanded(
                child: Fondu(
                  bas: onglets,
                  child: ListView(
                    padding: EdgeInsets.only(top: 8, bottom: bas + 32),
                    children: enfants,
                  ),
                ),
              ),
            ],
          ),
          if (plus != null) Positioned(right: 18, bottom: bas + 30, child: plus!),
        ],
      ),
    );
  }
}

/// Estompe le bas d'une liste, sous la barre des onglets.
class Fondu extends StatelessWidget {
  const Fondu({super.key, required this.child, this.bas = true});
  final Widget child;
  final bool bas;

  @override
  Widget build(BuildContext context) => !bas
      ? child
      : ShaderMask(
          blendMode: BlendMode.dstIn,
          shaderCallback: (r) => LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: const [Color(0xFF000000), Color(0xFF000000), Color(0x33000000), Color(0x00000000)],
            stops: [0, 1 - 110 / r.height, 1 - 50 / r.height, 1],
          ).createShader(r),
          child: child,
        );
}

/// Une carte de lignes, avec son titre.
class Groupe extends StatelessWidget {
  const Groupe(this.lignes, {super.key, this.titre, this.marge = 16});
  final String? titre;
  final List<Widget> lignes;
  final double marge;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (titre != null) Titre(titre!, marge: const EdgeInsets.fromLTRB(32, 13, 32, 8)),
        Container(
          margin: EdgeInsets.fromLTRB(marge, titre == null ? 7 : 0, marge, 7),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
          clipBehavior: Clip.antiAlias,
          child: Lignes(lignes, gauche: 60),
        ),
      ],
    );
  }
}

/// Des lignes l'une sous l'autre, un filet entre elles, qui ne prend pas de place.
class Lignes extends StatelessWidget {
  const Lignes(this.lignes, {super.key, required this.gauche});
  final List<Widget> lignes;
  final double gauche;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      for (final (i, l) in lignes.indexed)
        Stack(
          children: [
            l,
            if (i > 0)
              Positioned(
                left: gauche,
                right: 0,
                top: 0,
                height: 1,
                child: ColoredBox(color: Th.of(context).trait),
              ),
          ],
        ),
    ],
  );
}

const _tons = {
  160: {
    'sun',
    'shield-check',
    'eye-slash',
    'eye',
    'key',
    'lock-simple',
    'check',
    'fingerprint',
    'chat-circle-dots',
    'pencil-simple',
    'clock-countdown',
  },
  300: {
    'user-focus',
    'binoculars',
    'user-plus',
    'users-three',
    'users',
    'user-sound',
    'sign-out',
    'megaphone-simple',
    'prohibit',
    'user-circle-plus',
    'star',
    'translate',
    'info',
    'export',
    'file',
  },
  75: {'bell', 'speaker-high', 'vibrate', 'moon', 'timer', 'hourglass-medium'},
  215: {
    'palette',
    'globe-simple',
    'map-pin',
    'path',
    'floppy-disk',
    'link',
    'phone-incoming',
    'phone-x',
    'device-mobile',
    'lifebuoy',
    'wifi-slash',
    'broadcast',
    'monitor',
    'trash',
  },
  190: {'push-pin', 'image'},
  230: {'chat-text'},
};

/// L'icône d'un réglage sur sa pastille, d'une couleur par famille.
class Pastille extends StatelessWidget {
  const Pastille(this.icone, {super.key, this.danger = false});
  final String icone;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final h = _tons.entries.where((e) => e.value.contains(icone)).firstOrNull?.key.toDouble();
    final (fond, encre) = danger
        ? (const Color(0xFFD93850), const Color(0xFFFFFFFF))
        : h == null
        ? (c.creux, c.encre)
        : c.nuit
        ? (oklch(.33, .055, h), oklch(.91, .07, h))
        : (oklch(.93, .05, h), oklch(.36, .1, h));
    return Container(
      width: 31,
      height: 31,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(9)),
      child: Ic(icone, taille: 19, couleur: encre),
    );
  }
}

/// Une ligne de réglage : titre, valeur dessous, et à droite un chevron, un nombre ou un interrupteur.
class Ligne extends StatefulWidget {
  const Ligne(
    this.icone,
    this.titre, {
    super.key,
    this.valeur,
    this.info,
    this.coche,
    this.nombre,
    this.onTap,
    this.danger = false,
    this.tenue = false,
    this.tete,
    this.droite,
  });
  final String? icone;
  final String titre;
  final String? valeur, info;

  /// Interrupteur, s'il y en a un.
  final bool? coche;
  final String? nombre;
  final VoidCallback? onTap;
  final bool danger, tenue;
  final Widget? tete, droite;

  @override
  State<Ligne> createState() => _LigneState();
}

class _LigneState extends State<Ligne> {
  var _dit = false;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), w = widget;
    return Column(
      children: [
        Opacity(
          opacity: w.tenue ? .45 : 1,
          child: Touche(
            onTap: w.onTap,
            coche: w.coche,
            retrait: .985,
            child: Container(
              constraints: const BoxConstraints(minHeight: 52),
              padding: const EdgeInsets.fromLTRB(16, 9, 16, 9),
              child: Row(
                children: [
                  if (w.tete ?? (w.icone == null ? null : Pastille(w.icone!, danger: w.danger)) case final t?)
                    Padding(padding: const EdgeInsets.only(right: 13), child: t),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 1,
                      children: [
                        Row(
                          children: [
                            Flexible(child: Text(w.titre, style: style(16, 500, c.encre).copyWith(height: 1.28))),
                            if (w.info != null) Info(onTap: () => setState(() => _dit = !_dit)),
                          ],
                        ),
                        if (w.valeur?.isNotEmpty ?? false)
                          Text(w.valeur!, style: style(14.5, 450, c.gris, .11).copyWith(height: 1.28)),
                      ],
                    ),
                  ),
                  if (w.nombre != null)
                    Padding(
                      padding: const EdgeInsets.only(left: 8),
                      child: Text(w.nombre!, style: style(15, 400, c.gris)),
                    ),
                  if (w.droite != null)
                    Padding(padding: const EdgeInsets.only(left: 10), child: w.droite)
                  else if (w.coche != null)
                    Padding(padding: const EdgeInsets.only(left: 10), child: Interrupteur(w.coche!))
                  else if (w.onTap != null)
                    Padding(
                      padding: const EdgeInsets.only(left: 10),
                      child: Ic('caret-right', taille: 17, couleur: c.gris),
                    ),
                ],
              ),
            ),
          ),
        ),
        if (w.info != null)
          Deplie(
            ouvert: _dit,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(60, 0, 16, 14),
              child: Text(w.info!, style: style(14.5, 400, c.gris).copyWith(height: 1.4)),
            ),
          ),
      ],
    );
  }
}
