import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'verre.dart';

export 'verre.dart';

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
    this.glace = Glace.claire,
    this.lisse = false,
  });
  final String icone, nom;
  final VoidCallback? onTap;
  final double taille;
  final Color? couleur;

  /// Sans [verre] : sa couleur, pleine.
  final Color? fond;
  final bool verre, lisse;
  final Glace glace;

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
      child: Opacity(
        opacity: onTap == null ? .45 : 1,
        child: verre
            ? Verre(rayon: taille / 2, glace: glace, lisse: lisse, child: i)
            : DecoratedBox(
                decoration: BoxDecoration(color: fond, shape: BoxShape.circle),
                child: i,
              ),
      ),
    );
  }
}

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
      child: Verre(
        rayon: 29,
        glace: Glace.teintee,
        child: SizedBox.square(
          dimension: 58,
          child: Center(child: Ic(icone, taille: 27, couleur: c.sur)),
        ),
      ),
    );
  }
}

enum Genre { plein, doux, danger }

class Gros extends StatelessWidget {
  const Gros(
    this.texte, {
    super.key,
    required this.onTap,
    this.genre = Genre.plein,
    this.icone,
    this.petit = false,
    this.haut,
  });
  final String texte;
  final VoidCallback? onTap;
  final Genre genre;

  /// À deux sur une ligne.
  final bool petit;
  final double? haut;
  final String? icone;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final (fond, encre) = switch (genre) {
      Genre.plein => (c.action, c.sur),
      Genre.doux => (c.doux, c.encre),
      Genre.danger => (melange(c.danger, c.fond, .16), c.danger),
    };
    return Opacity(
      opacity: onTap == null ? .4 : 1,
      child: Touche(
        nom: texte,
        onTap: onTap,
        child: Container(
          constraints: BoxConstraints(minHeight: haut ?? (petit ? 50 : 54)),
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
                child: texte.contains(' ')
                    ? Text(texte, textAlign: TextAlign.center, style: style(petit ? 15 : 16.5, 600, encre))
                    : Entier(texte, style: style(petit ? 15 : 16.5, 600, encre)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Un mot seul ne se coupe pas en deux : s'il manque de place, il rapetisse.
class Entier extends StatelessWidget {
  const Entier(this.texte, {super.key, required this.style, this.cale = Alignment.center});
  final String texte;
  final TextStyle style;
  final Alignment cale;

  @override
  Widget build(BuildContext context) => FittedBox(
    fit: BoxFit.scaleDown,
    alignment: cale,
    child: Text(texte, style: style),
  );
}

/// Quelqu'un, et les deux réponses à lui faire : à côté, ou dessous quand l'écriture est grande.
class Reponses extends StatelessWidget {
  const Reponses({super.key, required this.avatar, required this.texte, required this.choix});
  final Widget avatar, texte;
  final List<Widget> choix;

  @override
  Widget build(BuildContext context) {
    final dessous = MediaQuery.textScalerOf(context).scale(160) > MediaQuery.sizeOf(context).width * .6;
    return Row(
      children: [
        avatar,
        const SizedBox(width: 12),
        Expanded(
          child: dessous
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 8,
                  children: [
                    texte,
                    Row(spacing: 8, children: choix),
                  ],
                )
              : texte,
        ),
        if (!dessous) ...[const SizedBox(width: 14), Row(spacing: 8, children: choix)],
      ],
    );
  }
}

/// Des gestes côte à côte : une icône sur sa pastille, le mot dessous.
class Ronds extends StatelessWidget {
  const Ronds(this.l, {super.key, this.fond});
  final List<(String, String, VoidCallback?)> l;
  final Color? fond;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Row(
      spacing: 8,
      children: [
        for (final (icone, texte, onTap) in l)
          Expanded(
            child: Opacity(
              opacity: onTap == null ? .45 : 1,
              child: Touche(
                nom: texte,
                onTap: onTap,
                child: Column(
                  spacing: 6,
                  children: [
                    Container(
                      width: 72,
                      height: 48,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: fond ?? c.carte, borderRadius: BorderRadius.circular(24)),
                      child: Ic(icone, couleur: c.encre),
                    ),
                    Text(
                      texte,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: style(13, 550, c.encre).copyWith(height: 1.35),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// Un compteur ne dépasse jamais deux chiffres.
class Nombre extends StatelessWidget {
  const Nombre(this.n, {super.key, this.fond, this.encre, this.haut = 18, this.large, this.corps = 11});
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

/// Un filtre sous l'en-tête : choisi, sa couleur pleine ; sinon le mot sur sa glace.
class Filtre extends StatelessWidget {
  const Filtre(
    this.texte, {
    super.key,
    required this.choisi,
    required this.onTap,
    this.nombre = 0,
    this.fondNombre,
    this.icone,
  });

  /// Avec une [icone], il ne se dit qu'au lecteur d'écran.
  final String texte;
  final String? icone;
  final bool choisi;
  final VoidCallback onTap;
  final int nombre;
  final Color? fondNombre;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), etroit = MediaQuery.sizeOf(context).width <= 350, encre = choisi ? c.sur : c.encre;
    final corps = Container(
      constraints: const BoxConstraints(minHeight: 36, minWidth: 48),
      padding: EdgeInsets.symmetric(horizontal: etroit ? 11 : 15, vertical: 4),
      decoration: choisi ? BoxDecoration(color: c.action, borderRadius: BorderRadius.circular(18)) : null,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        spacing: 6,
        children: [
          if (icone case final i?)
            Ic(i, taille: 18, couleur: encre)
          else
            Text(texte, style: style(etroit ? 13.5 : 14.5, 600, encre)),
          if (nombre > 0 && !choisi)
            Nombre(nombre, fond: fondNombre, encre: fondNombre == null ? null : const Color(0xFFFFFFFF), haut: 17),
        ],
      ),
    );
    return Touche(
      nom: icone == null ? null : texte,
      onTap: onTap,
      choisi: choisi,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: choisi ? corps : Verre(rayon: 18, glace: Glace.vitre, lisse: true, child: corps),
      ),
    );
  }
}

/// Une ligne sur sa carte, qui laisse voir le fond ; sans flou, trop lent pour une longue liste. [choisie] : pendant un choix multiple ; [tenue] : soulevée par un appui long.
class CarteLigne extends StatelessWidget {
  const CarteLigne({super.key, required this.child, this.choisie = false, this.tenue = false});
  final Widget child;
  final bool choisie, tenue;

  static const marge = EdgeInsets.fromLTRB(16, 0, 16, 6);

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), rayon = BorderRadius.circular(22);
    final ton = choisie ? melange(c.action, c.carte, .08) : c.carte;
    final pleine = tenue || MediaQuery.highContrastOf(context);
    return Container(
      margin: marge,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: pleine ? ton : ton.withValues(alpha: c.nuit ? .76 : .58),
        borderRadius: rayon,
        boxShadow: tenue
            ? const [
                BoxShadow(color: Color(0x1F0B1A33), blurRadius: 2, offset: Offset(0, 1)),
                BoxShadow(color: Color(0x330B1A33), blurRadius: 36, offset: Offset(0, 14)),
              ]
            : null,
      ),
      foregroundDecoration: choisie
          ? BoxDecoration(
              border: Border.all(color: c.action, width: 2),
              borderRadius: rayon,
            )
          : null,
      child: child,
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

class Info extends StatelessWidget {
  const Info({super.key, required this.onTap});
  static const large = 37.0;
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
        Flexible(
          child: Semantics(header: true, child: Text(texte, style: style(14, 500, Th.of(context).gris, .11))),
        ),
        ?suite,
      ],
    ),
  );
}
