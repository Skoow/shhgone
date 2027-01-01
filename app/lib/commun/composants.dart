import 'dart:ui';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';

const vite = Cubic(.22, 1, .36, 1);
const t2 = Duration(milliseconds: 200), t3 = Duration(milliseconds: 300);

/// Tout ce qui se touche : léger retrait sous le doigt, rôle et nom pour les lecteurs d'écran.
class Touche extends StatefulWidget {
  const Touche({
    super.key,
    required this.child,
    this.onTap,
    this.onLongPress,
    this.nom,
    this.choisi,
    this.coche,
    this.retrait = .97,
  });
  final Widget child;
  final VoidCallback? onTap, onLongPress;
  final String? nom;

  /// Onglet ou choix : allumé ou non. Interrupteur : coché ou non.
  final bool? choisi, coche;
  final double retrait;

  @override
  State<Touche> createState() => _ToucheState();
}

class _ToucheState extends State<Touche> {
  var _bas = false;

  void _met(bool v) {
    if (mounted && (widget.onTap ?? widget.onLongPress) != null) setState(() => _bas = v);
  }

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    button: widget.coche == null,
    label: widget.nom,
    excludeSemantics: widget.nom != null,
    selected: widget.choisi,
    toggled: widget.coche,
    onTap: widget.onTap,
    onLongPress: widget.onLongPress,
    child: GestureDetector(
      behavior: HitTestBehavior.opaque,
      excludeFromSemantics: true,
      onTap: widget.onTap,
      onLongPress: widget.onLongPress == null
          ? null
          : () {
              HapticFeedback.mediumImpact();
              _met(false);
              widget.onLongPress!();
            },
      onTapDown: (_) => _met(true),
      onTapUp: (_) => _met(false),
      onTapCancel: () => _met(false),
      child: AnimatedScale(
        scale: _bas ? widget.retrait : 1,
        duration: const Duration(milliseconds: 120),
        curve: vite,
        child: widget.child,
      ),
    ),
  );
}

/// Le verre des barres et des boutons qui flottent.
class Verre extends StatelessWidget {
  const Verre({super.key, required this.rayon, required this.child, this.fond, this.ombre = _ombre});
  final double rayon;
  final Widget child;
  final Color? fond;
  final BoxShadow ombre;

  static const _ombre = BoxShadow(color: Color(0x1A000000), blurRadius: 12, offset: Offset(0, 1));

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), r = BorderRadius.circular(rayon);
    return CustomPaint(
      painter: c.nuit ? null : _Ombre(r, ombre),
      child: ClipRRect(
        borderRadius: r,
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: fond ?? c.verre,
              borderRadius: r,
              border: Border.all(color: Color(c.nuit ? 0x24FFFFFF : 0x0F000000), width: .5),
            ),
            child: child,
          ),
        ),
      ),
    );
  }
}

/// Une ombre dehors seulement : dessous, elle salirait le verre.
class _Ombre extends CustomPainter {
  _Ombre(this.rayon, this.ombre);
  final BorderRadius rayon;
  final BoxShadow ombre;

  @override
  void paint(Canvas z, Size t) {
    final r = rayon.toRRect(Offset.zero & t);
    z
      ..save()
      ..clipPath(Path.combine(PathOperation.difference, Path()..addRect(r.outerRect.inflate(60)), Path()..addRRect(r)))
      ..drawRRect(r.shift(ombre.offset), ombre.toPaint())
      ..restore();
  }

  @override
  bool shouldRepaint(_Ombre o) => o.rayon != rayon || o.ombre != ombre;
}

class Rond extends StatelessWidget {
  const Rond(
    this.icone, {
    super.key,
    required this.nom,
    required this.onTap,
    this.taille = 44,
    this.fond,
    this.couleur,
    this.verre = true,
  });
  final String icone, nom;
  final VoidCallback? onTap;
  final double taille;
  final Color? fond, couleur;
  final bool verre;

  @override
  Widget build(BuildContext context) {
    final i = SizedBox.square(
      dimension: taille,
      child: Center(child: Ic(icone, couleur: couleur)),
    );
    return Touche(
      nom: nom,
      onTap: onTap,
      retrait: .92,
      child: verre
          ? Verre(rayon: taille / 2, fond: fond, child: i)
          : DecoratedBox(
              decoration: BoxDecoration(color: fond, shape: BoxShape.circle),
              child: i,
            ),
    );
  }
}

/// Le bouton rond et plein d'une page : écrire, appeler.
class Plus extends StatelessWidget {
  const Plus(this.icone, {super.key, required this.nom, required this.onTap});
  final String icone, nom;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      nom: nom,
      onTap: onTap,
      retrait: .92,
      child: Container(
        width: 58,
        height: 58,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: c.action,
          shape: BoxShape.circle,
          boxShadow: const [BoxShadow(color: Color(0x2E000000), blurRadius: 18, offset: Offset(0, 6))],
        ),
        child: Ic(icone, taille: 27, couleur: c.sur),
      ),
    );
  }
}

enum Genre { plein, doux, danger }

/// Un bouton sur toute la largeur.
class Gros extends StatelessWidget {
  const Gros(this.texte, {super.key, required this.onTap, this.genre = Genre.plein, this.icone, this.petit = false});
  final String texte;
  final VoidCallback? onTap;
  final Genre genre;

  /// À deux sur une ligne.
  final bool petit;
  final String? icone;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final (fond, encre) = switch (genre) {
      Genre.plein => (c.action, c.sur),
      Genre.doux => (c.creux, c.encre),
      Genre.danger => (melange(c.danger, c.fond, .16), c.danger),
    };
    return Opacity(
      opacity: onTap == null ? .4 : 1,
      child: Touche(
        nom: texte,
        onTap: onTap,
        child: Container(
          constraints: BoxConstraints(minHeight: petit ? 50 : 54),
          padding: EdgeInsets.symmetric(horizontal: petit ? 10 : 18, vertical: 10),
          decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(16)),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              if (icone != null)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: Ic(icone!, taille: 20, couleur: encre),
                ),
              Flexible(
                child: Text(texte, textAlign: TextAlign.center, style: style(petit ? 15 : 16.5, 600, encre)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Un compteur ne dépasse jamais deux chiffres.
class Nombre extends StatelessWidget {
  const Nombre(this.n, {super.key, this.fond, this.encre, this.haut = 18, this.large, this.corps = 11.5});
  final int n;
  final Color? fond, encre;
  final double haut, corps;
  final double? large;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      height: haut,
      constraints: BoxConstraints(minWidth: large ?? haut),
      padding: const EdgeInsets.symmetric(horizontal: 4),
      decoration: BoxDecoration(color: fond ?? c.action, borderRadius: BorderRadius.circular(haut / 2)),
      child: Center(
        widthFactor: 1,
        child: Text(
          '${n.clamp(0, 99)}',
          textScaler: TextScaler.noScaling,
          style: style(corps, 700, encre ?? c.sur).copyWith(height: 1),
        ),
      ),
    );
  }
}

/// Une pastille de filtre, en haut d'une liste.
class Filtre extends StatelessWidget {
  const Filtre(
    this.texte, {
    super.key,
    required this.choisi,
    required this.onTap,
    this.nombre = 0,
    this.fondNombre,
    this.annonce = false,
    this.haut = 34,
    this.fond,
  });
  final String texte;
  final bool choisi, annonce;
  final VoidCallback onTap;
  final int nombre;
  final Color? fondNombre, fond;
  final double haut;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), neuf = annonce && nombre > 0 && !choisi;
    return Touche(
      onTap: onTap,
      choisi: choisi,
      child: AnimatedContainer(
        duration: t2,
        height: haut,
        padding: EdgeInsets.only(left: 13, right: nombre > 0 && !choisi ? 10 : 13),
        decoration: BoxDecoration(
          color: choisi
              ? c.action
              : neuf
              ? c.action.withValues(alpha: .12)
              : fond ?? c.creux,
          borderRadius: BorderRadius.circular(haut / 2),
          border: neuf ? Border.all(color: c.action.withValues(alpha: .5)) : null,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              texte,
              style: style(
                14.5,
                600,
                choisi
                    ? c.sur
                    : neuf
                    ? c.action
                    : c.encre,
              ),
            ),
            if (nombre > 0 && !choisi) ...[
              const SizedBox(width: 7),
              Nombre(nombre, fond: fondNombre, encre: fondNombre == null ? null : const Color(0xFFFFFFFF)),
            ],
          ],
        ),
      ),
    );
  }
}

class Interrupteur extends StatelessWidget {
  const Interrupteur(this.oui, {super.key});
  final bool oui;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return AnimatedContainer(
      duration: t2,
      width: 50,
      height: 30,
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: oui ? c.action : c.encre.withValues(alpha: .2),
        borderRadius: BorderRadius.circular(15),
      ),
      child: AnimatedAlign(
        duration: t3,
        curve: vite,
        alignment: oui ? Alignment.centerRight : Alignment.centerLeft,
        child: Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(color: oui && c.nuit ? c.sur : const Color(0xFFFFFFFF), shape: BoxShape.circle),
        ),
      ),
    );
  }
}

/// Le petit « i » des explications, partout le même.
class Info extends StatelessWidget {
  const Info({super.key, required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      nom: 'En savoir plus',
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
        child: Container(
          width: 19,
          height: 19,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(color: c.gris, width: 1.4),
          ),
          child: Text('i', textScaler: TextScaler.noScaling, style: style(11.5, 600, c.gris).copyWith(height: 1.1)),
        ),
      ),
    );
  }
}

/// L'heure d'une ligne : petite, grise, en bas à droite, la même partout.
class Heure extends StatelessWidget {
  const Heure(this.texte, {super.key});
  final String texte;

  @override
  Widget build(BuildContext context) => Text(texte, style: style(12.5, 400, Th.of(context).gris).copyWith(height: 1.3));
}

/// Un titre de section : petit, léger, gris.
class Titre extends StatelessWidget {
  const Titre(this.texte, {super.key, this.marge = const EdgeInsets.fromLTRB(32, 20, 32, 8), this.suite});
  final String texte;
  final EdgeInsets marge;
  final Widget? suite;

  @override
  Widget build(BuildContext context) => Padding(
    padding: marge,
    child: Row(
      children: [
        Semantics(header: true, child: Text(texte, style: style(14, 500, Th.of(context).gris, .11))),
        ?suite,
      ],
    ),
  );
}
