import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/semis.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'bulle.dart';
import 'confort.dart';

/// Le thème d'une seule discussion.
Future<void> choisisTheme(BuildContext context, Discussion d) => feuille(
  context,
  titre: 'Thème de cette discussion',
  contenu: (f) {
    final s = Donnees.of(f), ici = s.discussion(d.id)!;
    return _Vignettes(
      marge: 0,
      propre: s.reglages.teinte,
      choisie: ici.teinte,
      onChoix: (t) => s.changeTeinte(d.id, t),
    );
  },
);

/// Les thèmes en vignettes : ceux de Confort mènent à l'offre tant qu'elle n'est pas prise.
class _Vignettes extends StatelessWidget {
  const _Vignettes({required this.choisie, required this.onChoix, this.propre, this.marge = 14});
  final Teinte? choisie, propre;
  final ValueChanged<Teinte?> onChoix;
  final double marge;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), confort = Donnees.of(context).moi.confort != null;
    Widget une(Teinte? t) {
      final ferme = t != null && !t.libre && !confort, oui = t == choisie, d = Couleurs(t ?? propre!, nuit: c.nuit);
      Widget trait(double gauche, double large, double haut, Color k) => Positioned(
        left: gauche,
        top: haut,
        width: large,
        height: 13.5,
        child: DecoratedBox(
          decoration: BoxDecoration(color: k, borderRadius: BorderRadius.circular(10)),
        ),
      );
      return Touche(
        choisi: oui,
        nom: "${t?.nom ?? "Celui de l'app"}${ferme ? ', avec Confort' : ''}",
        onTap: () => ferme ? va(context, (_) => const EcranConfort()) : onChoix(t),
        child: SizedBox(
          width: t == null ? 86 : 74,
          child: Column(
            spacing: 8,
            children: [
              Container(
                height: 104,
                foregroundDecoration: oui
                    ? BoxDecoration(
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(color: c.action, width: 2.5),
                      )
                    : null,
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(color: d.fondConversation, borderRadius: BorderRadius.circular(22)),
                child: Stack(
                  children: [
                    Positioned.fill(
                      child: Th(c: d, child: const Semis()),
                    ),
                    trait(7, 40, 16, d.recue),
                    trait(22, 45, 37, d.envoyee),
                    trait(7, 29, 58, d.recue),
                    if (oui)
                      Positioned(
                        right: 6,
                        bottom: 8,
                        child: Container(
                          width: 28,
                          height: 28,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: c.action, shape: BoxShape.circle),
                          child: Ic('check', taille: 16, couleur: c.sur),
                        ),
                      ),
                    if (ferme) const Positioned(right: 6, top: 6, child: PastilleConfort()),
                  ],
                ),
              ),
              Text(
                t?.nom ?? "Celui de l'app",
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: style(13, 600, c.encre),
              ),
            ],
          ),
        ),
      );
    }

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: EdgeInsets.fromLTRB(marge, 4, marge, 10),
      child: Row(spacing: 12, children: [if (propre != null) une(null), for (final t in Teinte.values) une(t)]),
    );
  }
}

/// Réglages, Couleurs : un aperçu, les douze thèmes et les dessins du fond.
class EcranThemes extends StatelessWidget {
  const EcranThemes({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), r = s.reglages, c = Th.of(context);
    final lina = Discussion(id: 'exemple', nom: '', apercu: const Apercu(''), heure: s.maintenant);
    Message dit(String de, String t, int m) =>
        Message(id: '', de: de, heure: DateTime(2026, 1, 1, 18, m), contenu: Texte(t));
    return PageTitre(
      titre: 'Thème',
      retour: true,
      onglets: false,
      enfants: [
        ExcludeSemantics(
          child: Container(
            margin: const EdgeInsets.fromLTRB(14, 2, 14, 10),
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: c.fondConversation,
              borderRadius: BorderRadius.circular(26),
              border: c.nuit ? Border.all(color: c.trait) : null,
            ),
            child: Stack(
              children: [
                if (r.actif(Cle.dessins)) const Positioned.fill(child: Semis()),
                Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Bulle(dit('', 'Tu arrives quand\u202F?', 1), d: lina, actif: false),
                      ),
                      const SizedBox(height: 6),
                      Align(
                        alignment: Alignment.centerRight,
                        child: Bulle(dit(s.moi.id, 'Dans dix minutes', 2), d: lina, actif: false),
                      ),
                      const SizedBox(height: 18),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        child: Row(
                          spacing: 8,
                          children: [
                            Expanded(
                              child: Container(
                                constraints: const BoxConstraints(minHeight: 48),
                                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
                                alignment: Alignment.centerLeft,
                                decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
                                child: Text('Message', style: style(16, 400, c.gris)),
                              ),
                            ),
                            Container(
                              width: 50,
                              height: 50,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(color: c.action, shape: BoxShape.circle),
                              child: Ic('microphone!', couleur: c.sur),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        _Vignettes(
          choisie: r.teinte,
          onChoix: (t) => s.regle(r.avec(teinte: t)),
        ),
        Groupe(marge: 14, [
          Ligne('image', Cle.dessins.titre, coche: r.actif(Cle.dessins), onTap: () => s.regle(r.bascule(Cle.dessins))),
        ]),
      ],
    );
  }
}
