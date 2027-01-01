import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'envoi.dart';
import 'lecteur.dart';

/// À la place de la saisie pendant un vocal : jeter, la voix et sa durée, une seule écoute, pause, envoyer.
class VocalEnCours extends StatelessWidget {
  const VocalEnCours(this.p, {super.key, required this.d, required this.envoie});
  final Prise p;
  final Discussion d;
  final Envoie envoie;

  static const _barres = 34;

  /// En cours : les derniers instants. En pause : tout ce qui a été dit.
  List<double> get _onde {
    final o = p.onde;
    if (p.enPause && o.isNotEmpty) return [for (var i = 0; i < _barres; i++) o[i * o.length ~/ _barres]];
    return [for (var i = o.length; i < _barres; i++) .06, ...o.skip(o.length - _barres < 0 ? 0 : o.length - _barres)];
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context), c = Th.of(context);
    Widget rond(String i, String nom, VoidCallback f, {double t = 41, Color? sur, Color? encre}) =>
        Rond(i, nom: nom, onTap: f, taille: t, verre: sur == null, fond: sur, couleur: encre ?? c.encre);
    final pilule = p.enPause ? c.encre : c.action, encre = p.enPause ? c.carte : c.sur;
    return Padding(
      padding: const EdgeInsets.fromLTRB(6, 11, 6, 0),
      child: Row(
        spacing: 5,
        children: [
          rond('trash', 'Supprimer', encre: c.danger, () {
            final long = p.duree >= const Duration(seconds: 3);
            s.jetteVocal();
            if (long) dit(context, 'Vocal supprimé', icone: 'trash', annule: s.remetsVocal);
          }),
          Expanded(
            child: Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.topCenter,
              children: [
                Verre(
                  rayon: 25,
                  child: AnimatedContainer(
                    duration: t2,
                    height: 50,
                    padding: EdgeInsets.only(left: 14, right: s.sait(Fonction.vueUnique) ? 7 : 14),
                    decoration: BoxDecoration(
                      color: p.enPause ? c.creuxGlace : c.creuxGlace.withValues(alpha: 0),
                      borderRadius: BorderRadius.circular(25),
                    ),
                    child: Row(
                      spacing: 7,
                      children: [
                        Expanded(
                          child: ExcludeSemantics(child: Onde(_onde, part: 0, haut: 32, vide: c.action)),
                        ),
                        if (s.sait(Fonction.vueUnique))
                          Touche(
                            nom: 'Une seule écoute',
                            coche: p.ecouteUnique,
                            onTap: () => s.uneEcoute(!p.ecouteUnique),
                            child: SizedBox(
                              width: 40,
                              height: 50,
                              child: Center(
                                child: AnimatedContainer(
                                  duration: t2,
                                  width: 36,
                                  height: 36,
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: p.ecouteUnique ? c.action : null,
                                    border: p.ecouteUnique
                                        ? null
                                        : Border.all(color: c.encre.withValues(alpha: .3), width: 1.6),
                                  ),
                                  child: Oeil1(taille: 23, couleur: p.ecouteUnique ? c.sur : c.encre),
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                Positioned(
                  top: -11,
                  child: Semantics(
                    label: '${p.enPause ? 'Vocal en pause' : 'Vocal en cours'}, ${chrono(p.duree)}',
                    excludeSemantics: true,
                    child: Container(
                      height: 22,
                      padding: const EdgeInsets.fromLTRB(8, 0, 9, 0),
                      decoration: BoxDecoration(
                        color: pilule,
                        borderRadius: BorderRadius.circular(11),
                        boxShadow: [BoxShadow(color: c.fondConversation, spreadRadius: 3)],
                      ),
                      child: Row(
                        spacing: 5,
                        children: [
                          AnimatedOpacity(
                            duration: const Duration(milliseconds: 400),
                            opacity: p.enPause || p.duree.inSeconds.isOdd ? 1 : .25,
                            child: Container(
                              width: 7,
                              height: 7,
                              decoration: BoxDecoration(color: encre, shape: BoxShape.circle),
                            ),
                          ),
                          Text(
                            chrono(p.duree),
                            textScaler: TextScaler.noScaling,
                            style: style(
                              12.5,
                              680,
                              encre,
                            ).copyWith(height: 1, fontFeatures: const [FontFeature.tabularFigures()]),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          rond(p.enPause ? 'microphone!' : 'pause!', p.enPause ? 'Reprendre' : 'Pause', () => s.pauseVocal(!p.enPause)),
          AppuiEnvoi(
            attente: Attente(d, prends: s.finisVocal, envoie: envoie),
            child: rond(
              'paper-plane-right!',
              'Envoyer',
              () => envoie(s.finisVocal()),
              t: 46,
              sur: c.action,
              encre: c.sur,
            ),
          ),
        ],
      ),
    );
  }
}
