import 'package:flutter/widgets.dart';

import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/oklch.dart';
import 'bulle.dart';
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

/// La photo ou la vidéo se revoit, prend un mot si l'on veut, puis part.
Future<void> relisPhoto(BuildContext context, Discussion d, Photo p) =>
    feuille(context, contenu: (_) => _Relecture(d, p));

class _Relecture extends StatefulWidget {
  const _Relecture(this.d, this.p);
  final Discussion d;
  final Photo p;
  @override
  State<_Relecture> createState() => _RelectureState();
}

class _RelectureState extends State<_Relecture> {
  final _mot = TextEditingController();

  @override
  void dispose() {
    _mot.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context), p = widget.p;
    void part(bool une) {
      Navigator.of(context).pop();
      s.ecris(widget.d.id, une ? p.avec(vueUnique: true) : p.avec(mot: _mot.text.trim()));
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        AOuvrir(
          nom: p.film == null ? 'la photo' : 'la vidéo',
          onOuvre: () => voisPhoto(context, p, avant: true),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 300),
            child: Stack(
              children: [
                Image.memory(p.image!, fit: BoxFit.contain, gaplessPlayback: true, excludeFromSemantics: true),
                if (p.film case final d?) Positioned.fill(child: Film(d)),
              ],
            ),
          ),
        ),
        Case(
          child: Champ(texte: _mot, indice: 'Ajouter un mot', nom: "Mot sous l'image", max: 300),
        ),
        Envois(onUneFois: s.sait(Fonction.vueUnique) ? () => part(true) : null, onEnvoie: () => part(false)),
      ],
    );
  }
}
