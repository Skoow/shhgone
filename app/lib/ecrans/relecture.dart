import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'bulle.dart';
import 'retouche.dart';
import 'vision.dart';

/// Ce qui va partir, entier et centré ; un toucher l'ouvre en grand sans rien consommer, et ramène ici.
class AOuvrir extends StatelessWidget {
  const AOuvrir({super.key, required this.nom, required this.onOuvre, this.hauteur, this.coin, required this.child});
  final String nom;
  final VoidCallback onOuvre;
  final double? hauteur;

  /// Un bouton posé en bas à droite.
  final Widget? coin;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      spacing: 9,
      children: [
        Stack(
          children: [
            Touche(
              nom: 'Ouvrir $nom',
              retrait: .985,
              onTap: onOuvre,
              child: Container(
                width: double.infinity,
                height: hauteur,
                constraints: const BoxConstraints(minHeight: 170),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: melange(c.encre, c.carte, .07),
                  borderRadius: BorderRadius.circular(24),
                ),
                clipBehavior: Clip.antiAlias,
                child: child,
              ),
            ),
            if (coin != null) Positioned(right: 10, bottom: 10, child: coin!),
          ],
        ),
        ExcludeSemantics(child: Text('Toucher pour ouvrir', style: style(14, 400, c.gris))),
      ],
    );
  }
}

/// Les deux envois : à voir une seule fois, ou simplement.
class Envois extends StatelessWidget {
  const Envois({super.key, required this.onUneFois, required this.onEnvoie});

  /// Rien : la source ne sait pas le faire.
  final VoidCallback? onUneFois;
  final VoidCallback onEnvoie;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Row(
      spacing: 9,
      children: [
        if (onUneFois != null)
          Expanded(
            child: Touche(
              nom: 'Envoyer, à voir une seule fois',
              onTap: onUneFois,
              child: Container(
                constraints: const BoxConstraints(minHeight: 54),
                padding: const EdgeInsets.symmetric(horizontal: 8),
                decoration: BoxDecoration(
                  color: c.creux,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: c.trait, width: 1.5),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  spacing: 8,
                  children: [
                    UneVue(taille: 23, couleur: c.action),
                    Flexible(
                      child: Text('Une seule vue', textAlign: TextAlign.center, style: style(15.5, 600, c.action)),
                    ),
                  ],
                ),
              ),
            ),
          ),
        Expanded(child: Gros('Envoyer', onTap: onEnvoie)),
      ],
    );
  }
}

/// La photo ou la vidéo qui va partir ; prise à l'instant, elle le dit et se retouche.
class PhotoAOuvrir extends StatelessWidget {
  const PhotoAOuvrir(this.p, {super.key, this.instant = false, this.modifie = false, this.onModifie});
  final Photo p;
  final bool instant, modifie;
  final ValueChanged<Retouchee>? onModifie;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), vert = Color(c.nuit ? 0xFF4FD08C : 0xFF17804F);
    return Column(
      children: [
        AOuvrir(
          nom: p.film == null ? 'la photo' : 'la vidéo',
          onOuvre: () => voisPhoto(context, p, avant: true),
          coin: onModifie == null || p.film != null
              ? null
              : Touche(
                  onTap: () async {
                    final r = await Navigator.of(context).push(
                      PageRouteBuilder<Retouchee>(
                        transitionDuration: t2,
                        reverseTransitionDuration: t2,
                        pageBuilder: (_, _, _) => EcranRetouche(p.image),
                        transitionsBuilder: (_, a, _, e) => FadeTransition(opacity: a, child: e),
                      ),
                    );
                    if (r != null) onModifie!(r);
                  },
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 44),
                    padding: const EdgeInsets.only(left: 16, right: 20),
                    decoration: BoxDecoration(color: const Color(0xB3000000), borderRadius: BorderRadius.circular(22)),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      spacing: 8,
                      children: [
                        const Ic('pencil-simple', taille: 19, couleur: Color(0xFFFFFFFF)),
                        Text('Modifier', style: style(15.5, 600, const Color(0xFFFFFFFF))),
                      ],
                    ),
                  ),
                ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 300),
            child: Stack(
              children: [
                Image.memory(p.image!, fit: BoxFit.contain, gaplessPlayback: true, excludeFromSemantics: true),
                if (p.film case final d?) Positioned.fill(child: Film(d, muet: p.muet)),
              ],
            ),
          ),
        ),
        if (instant && Donnees.lis(context).sait(Fonction.instant))
          Container(
            margin: const EdgeInsets.only(top: 12),
            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 6),
            decoration: BoxDecoration(color: melange(vert, c.fond, .14), borderRadius: BorderRadius.circular(16)),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Row(
                spacing: 7,
                children: [
                  Ic('camera', taille: 17, couleur: vert),
                  Text("Prise à l'instant", style: style(14.5, 600, vert)),
                  if (modifie) ...[
                    Container(width: 1, height: 20, color: vert.withValues(alpha: .3)),
                    Ic('pencil-simple', taille: 15, couleur: c.encre),
                    Text('Modifiée', style: style(14.5, 600, c.encre)),
                  ],
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// La photo ou la vidéo se revoit, prend un mot si l'on veut, puis part.
Future<void> relisPhoto(BuildContext context, Discussion d, Photo p, {bool instant = false}) =>
    feuille(context, contenu: (_) => _Relecture(d, p, instant));

class _Relecture extends StatefulWidget {
  const _Relecture(this.d, this.p, this.instant);
  final Discussion d;
  final Photo p;
  final bool instant;
  @override
  State<_Relecture> createState() => _RelectureState();
}

class _RelectureState extends State<_Relecture> {
  final _mot = TextEditingController();
  late var _p = widget.p;
  var _modifie = false, _part = false;

  @override
  void dispose() {
    _mot.dispose();
    super.dispose();
  }

  Future<void> _envoie(bool une) async {
    final s = Donnees.lis(context), nav = Navigator.of(context), page = ModalRoute.of(context);
    setState(() => _part = true);
    final fait = await s.envoiePhoto(widget.d.id, une ? _p.avec(vueUnique: true) : _p.avec(mot: _mot.text.trim()));
    if (!mounted) return;
    if (fait) {
      nav
        ..popUntil((r) => r == page)
        ..pop();
      return;
    }
    setState(() => _part = false);
    dit(context, '${_p.film == null ? 'Photo' : 'Vidéo'} non envoyée, à refaire', icone: 'x-circle');
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        PhotoAOuvrir(
          _p,
          instant: widget.instant,
          modifie: _modifie,
          onModifie: widget.instant
              ? (r) => setState(() {
                  _p = _p.avec(image: r.image);
                  _modifie |= r.modifie;
                })
              : null,
        ),
        if (s.sait(Fonction.motPhoto))
          Case(
            child: Champ(texte: _mot, indice: 'Ajouter un mot', nom: "Mot sous l'image", max: 300),
          ),
        IgnorePointer(
          ignoring: _part,
          child: Envois(
            onUneFois: s.sait(Fonction.vueUnique) ? () => _envoie(true) : null,
            onEnvoie: () => _envoie(false),
          ),
        ),
      ],
    );
  }
}
