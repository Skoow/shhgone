import 'dart:math';

import 'package:flutter/foundation.dart';

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../modele/reglages.dart' show Idee;
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'anneau.dart';
import 'barre.dart';
import 'composants.dart';
import 'feuille.dart';

/// Hauteur de la barre des onglets, sans la marge du système.
const hautOnglets = 62.0;

/// Les marges du haut et du bas, sous les encoches ; sur iPhone, la barre d'accueil laisse un peu de sa place.
double margeHaut(BuildContext x) => max(14, MediaQuery.paddingOf(x).top - 5);
double margeBas(BuildContext x) =>
    max(14, MediaQuery.paddingOf(x).bottom - (defaultTargetPlatform == TargetPlatform.iOS ? 10 : 0));

/// Un onglet : sa zone du haut, puis ce qui défile, fondu sous la barre du bas.
class PageOnglet extends StatelessWidget {
  const PageOnglet({
    super.key,
    required this.titre,
    required this.onCompte,
    required this.enfants,
    this.cherche,
    this.gestes = const [],
    this.filtres,
    this.sous,
    this.plus,
    this.endormi = false,
  });
  final String titre;
  final VoidCallback onCompte;
  final Cherche? cherche;
  final List<BoutonBarre> gestes;
  final List<Widget> enfants;

  /// Dans la zone du haut, sous le titre.
  final Widget? filtres;

  /// Sous la zone du haut, sans défiler.
  final Widget? sous;
  final Widget? plus;

  /// La zone du haut ne répond plus.
  final bool endormi;

  @override
  Widget build(BuildContext context) {
    final bas = margeBas(context) + hautOnglets;
    return FondPage(
      child: Stack(
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ZoneHaut(
                child: Endormi(
                  endormi,
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SizedBox(height: margeHaut(context)),
                      EnTeteOnglet(titre, onCompte: onCompte, cherche: cherche, gestes: gestes),
                      ?filtres,
                    ],
                  ),
                ),
              ),
              const HorsReseau(),
              ?sous,
              Expanded(
                child: Fondu(
                  child: ListView(
                    padding: EdgeInsets.only(top: 14, bottom: bas + 32),
                    children: enfants,
                  ),
                ),
              ),
            ],
          ),
          if (plus != null) Positioned(right: 21, bottom: bas + 12, child: plus!),
        ],
      ),
    );
  }
}

/// Ce qui reste à sa place, mais ne répond plus.
class Endormi extends StatelessWidget {
  const Endormi(this.oui, this.child, {super.key});
  final bool oui;
  final Widget child;

  @override
  Widget build(BuildContext context) => IgnorePointer(
    ignoring: oui,
    child: ExcludeSemantics(
      excluding: oui,
      child: AnimatedOpacity(duration: t2, opacity: oui ? .35 : 1, child: child),
    ),
  );
}

/// Une page à titre : l'en-tête, puis ce qui défile.
class PageTitre extends StatelessWidget {
  const PageTitre({
    super.key,
    required this.titre,
    required this.enfants,
    this.onRetour,
    this.droite,
    this.sous,
    this.fondu = true,
  });
  final String titre;

  /// Sans rien, « Retour » quitte la page.
  final VoidCallback? onRetour;
  final Widget? droite;

  /// Sous le titre, sans défiler.
  final Widget? sous;
  final List<Widget> enfants;

  /// Estompe le bas de ce qui défile ; pas sous un bouton fixe.
  final bool fondu;

  @override
  Widget build(BuildContext context) {
    final etroit = MediaQuery.sizeOf(context).width <= 350, c = Th.of(context);
    return FondPage(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: EdgeInsets.fromLTRB(14, margeHaut(context), etroit ? 16 : 26, 4),
            child: Row(
              children: [
                Padding(
                  padding: EdgeInsets.only(right: etroit ? 8 : 12),
                  child: Rond('caret-left', nom: 'Retour', onTap: onRetour ?? () => Navigator.of(context).pop()),
                ),
                Expanded(
                  child: Semantics(
                    header: true,
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Text(titre, style: style(27, 700, c.encre, -.54).copyWith(height: 1.2)),
                    ),
                  ),
                ),
                if (droite != null)
                  Padding(
                    padding: EdgeInsets.only(left: etroit ? 8 : 12),
                    child: droite,
                  ),
              ],
            ),
          ),
          ?sous,
          Expanded(
            child: Fondu(
              bas: fondu,
              child: ListView(
                padding: EdgeInsets.only(top: 8, bottom: margeBas(context) + 70),
                children: enfants,
              ),
            ),
          ),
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

/// Une carte de lignes, avec son titre ; sans ligne, rien.
class Groupe extends StatelessWidget {
  const Groupe(this.lignes, {super.key, this.titre, this.marge = 16, this.filet = 60});
  final String? titre;
  final List<Widget> lignes;
  final double marge, filet;

  @override
  Widget build(BuildContext context) {
    if (lignes.isEmpty) return const SizedBox();
    final c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (titre != null) Titre(titre!, marge: EdgeInsets.fromLTRB(marge + 16, 13, marge + 16, 8)),
        Container(
          margin: EdgeInsets.fromLTRB(marge, titre == null ? 7 : 0, marge, 7),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
          clipBehavior: Clip.antiAlias,
          child: Lignes(lignes, gauche: filet),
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

/// Le haut d'une page de réglages : son état en un coup d'œil. Le contour dit le temps, comme partout.
class EnTete extends StatelessWidget {
  const EnTete(this.icone, this.titre, this.texte, {super.key, this.alerte = false, this.part = 1});
  final String icone, titre, texte;
  final bool alerte;
  final double part;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), ton = alerte ? c.danger : c.action;
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 4, 16, 11),
      padding: const EdgeInsets.fromLTRB(24, 22, 24, 20),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
      child: Column(
        children: [
          TweenAnimationBuilder(
            tween: Tween(end: part),
            duration: t3,
            curve: vite,
            builder: (_, v, e) => CustomPaint(painter: _Contour(v, ton, c.creux), child: e),
            child: SizedBox.square(
              dimension: 84,
              child: Center(child: Ic(icone, taille: 38, couleur: ton)),
            ),
          ),
          const SizedBox(height: 14),
          Text(titre, textAlign: TextAlign.center, style: style(19, 700, c.encre).copyWith(height: 1.4)),
          if (texte.isNotEmpty) ...[
            const SizedBox(height: 4),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 270),
              child: Text(texte, textAlign: TextAlign.center, style: style(14.5, 400, c.gris).copyWith(height: 1.4)),
            ),
          ],
        ],
      ),
    );
  }
}

class _Contour extends CustomPainter {
  _Contour(this.part, this.ton, this.creux);
  final double part;
  final Color ton, creux;

  @override
  void paint(Canvas z, Size t) {
    final m = tour(t, 2, 26).computeMetrics().first;
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4
      ..strokeCap = StrokeCap.round
      ..color = creux;
    z.drawPath(m.extractPath(0, m.length), p);
    if (part > 0) z.drawPath(m.extractPath(0, m.length * part), p..color = ton);
  }

  @override
  bool shouldRepaint(_Contour o) => o.part != part || o.ton != ton;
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
    'check-circle',
  },
  300: {
    'user-focus',
    'house',
    'magnifying-glass',
    'qr-code',
    'x-circle',
    'binoculars',
    'demande',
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
  75: {'bell', 'scales', 'calendar-dots', 'speaker-high', 'vibrate', 'moon', 'timer', 'hourglass-medium'},
  215: {
    'palette',
    'hard-drives',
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
  const Pastille(this.icone, {super.key, this.danger = false, this.neutre = false});
  final String icone;
  final bool danger, neutre;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final h = _tons.entries.where((e) => e.value.contains(icone)).firstOrNull?.key.toDouble();
    final (fond, encre) = danger
        ? (const Color(0xFFD93850), const Color(0xFFFFFFFF))
        : h == null || neutre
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
    this.serre = false,
    this.tete,
    this.droite,
    this.marge = 16,
  });
  final String? icone;
  final String titre;
  final String? valeur;
  final List<Idee>? info;

  final bool? coche;
  final String? nombre;
  final VoidCallback? onTap;
  final bool danger, tenue;

  /// Son titre sur une seule ligne, coupé s'il le faut.
  final bool serre;
  final Widget? tete, droite;

  /// À gauche et à droite ; aucune, à même une feuille.
  final double marge;

  @override
  State<Ligne> createState() => _LigneState();
}

class _LigneState extends State<Ligne> {
  /// Une seule explication à la fois ; elle se referme d'elle-même.
  static _LigneState? _ouverte;
  Timer? _fin;

  void _ferme() {
    _fin?.cancel();
    _fin = null;
    if (_ouverte == this) _ouverte = null;
    if (mounted) setState(() {});
  }

  void _explique() {
    if (_fin != null) return _ferme();
    _ouverte?._ferme();
    _ouverte = this;
    setState(() => _fin = Timer(const Duration(seconds: 10), _ferme));
  }

  @override
  void dispose() {
    _fin?.cancel();
    if (_ouverte == this) _ouverte = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), w = widget;
    // Écriture agrandie : la place va aux mots.
    final gros = MediaQuery.textScalerOf(context).scale(10) > 13;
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
              padding: EdgeInsets.symmetric(horizontal: gros ? w.marge * .6 : w.marge, vertical: 9),
              child: Row(
                children: [
                  if (w.tete ?? (w.icone == null ? null : Pastille(w.icone!, danger: w.danger, neutre: w.tenue))
                      case final t?)
                    Padding(
                      padding: EdgeInsets.only(right: gros ? 8 : 13),
                      child: t,
                    ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 1,
                      children: [
                        Row(
                          children: [
                            Flexible(
                              child: Text(
                                w.titre,
                                maxLines: w.serre ? (gros ? 2 : 1) : null,
                                overflow: w.serre ? TextOverflow.ellipsis : null,
                                style: style(16, 500, c.encre).copyWith(height: 1.28),
                              ),
                            ),
                            if (w.info != null) Info(onTap: _explique),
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
            ouvert: _fin != null,
            child: Padding(padding: const EdgeInsets.fromLTRB(12, 0, 12, 12), child: Idees(w.info!, teinte: true)),
          ),
      ],
    );
  }
}
