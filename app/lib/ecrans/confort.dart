import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/temps.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

const _degrade = LinearGradient(
  begin: Alignment.topLeft,
  end: Alignment.bottomRight,
  colors: [Color(0xFF3F2D9E), Color(0xFF6C55DB)],
);

/// Le petit S de Confort.
class PastilleConfort extends StatelessWidget {
  const PastilleConfort({super.key});

  @override
  Widget build(BuildContext context) => Container(
    width: 20,
    height: 20,
    alignment: Alignment.center,
    decoration: const BoxDecoration(
      shape: BoxShape.circle,
      gradient: LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xFF8A74F2), Color(0xFF5137C4)],
      ),
    ),
    child: const Logo(taille: 12, trait: 15, couleur: Color(0xFFFFFFFF)),
  );
}

/// L'offre, une seule, au mois. Tout ce qui protège reste gratuit.
class EcranConfort extends StatelessWidget {
  const EcranConfort({super.key});

  static const _contient = [
    ('user-circle-plus', 'Un deuxième profil'),
    ('timer', 'Une identité jetable par jour'),
    ('pencil-simple', 'Changement de nom de compte chaque mois'),
    ('user-sound', 'Modifier sa voix'),
    ('palette', 'Tous les thèmes, et les siens'),
    ('clock-countdown', 'Envoi programmé'),
    ('translate', 'Traduction des messages'),
    (null, 'Nom et pastille en couleurs'),
  ];

  @override
  Widget build(BuildContext context) {
    const blanc = Color(0xFFFFFFFF);
    final c = Th.of(context), pris = Donnees.of(context).espace.pris / 1e9;
    Widget espace(String nom, int go, {bool plein = false}) {
      final ton = plein ? c.action : c.encre;
      return Row(
        children: [
          SizedBox(width: 66, child: Text(nom, maxLines: 1, style: style(15, plein ? 650 : 400, ton))),
          const SizedBox(width: 4),
          Expanded(
            child: Align(
              alignment: Alignment.centerLeft,
              child: FractionallySizedBox(
                widthFactor: go / 10,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(5),
                  child: SizedBox(
                    height: 10,
                    child: ColoredBox(
                      color: plein ? c.action.withValues(alpha: .2) : c.encre.withValues(alpha: .1),
                      child: FractionallySizedBox(
                        alignment: Alignment.centerLeft,
                        widthFactor: (pris / go).clamp(0, 1),
                        child: ColoredBox(color: c.action),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
          SizedBox(
            width: 56,
            child: Text('$go Go', maxLines: 1, textAlign: TextAlign.end, style: style(15.5, 650, ton)),
          ),
        ],
      );
    }

    return PageTitre(
      titre: 'Confort',
      retour: true,
      onglets: false,
      enfants: [
        Container(
          margin: const EdgeInsets.fromLTRB(16, 16, 16, 14),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 18),
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(26), gradient: _degrade),
          foregroundDecoration: BoxDecoration(
            borderRadius: BorderRadius.circular(26),
            gradient: const RadialGradient(
              center: Alignment(.76, -1),
              radius: .9,
              colors: [Color(0x3DFFFFFF), Color(0x00FFFFFF)],
            ),
          ),
          child: Column(
            children: [
              const Logo(taille: 46, couleur: blanc),
              const SizedBox(height: 10),
              FittedBox(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  spacing: 8,
                  children: [
                    Text('3,50 €', style: style(44, 680, blanc, -1.5)),
                    Text('/ mois', style: style(17, 500, blanc)),
                  ],
                ),
              ),
              Container(height: 1, margin: const EdgeInsets.symmetric(vertical: 12), color: const Color(0x40FFFFFF)),
              Text('Sans engagement', style: style(15.5, 400, blanc)),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Gros('Prendre Confort', onTap: () => aVenir(context)),
        ),
        Container(
          margin: const EdgeInsets.fromLTRB(14, 14, 14, 11),
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 9,
            children: [
              Text("Deux fois plus d'espace", style: style(17, 700, c.encre)),
              espace('Gratuit', 5),
              espace('Confort', 10, plein: true),
              Text('${enGo(pris * 1e9)} utilisés actuellement', style: style(13, 400, c.gris)),
            ],
          ),
        ),
        Groupe([for (final (i, t) in _contient) Ligne(i, t, tete: i == null ? const LogoConfort() : null)]),
        Padding(
          padding: const EdgeInsets.fromLTRB(32, 10, 32, 0),
          child: Text(
            'Parler, appeler et se protéger reste gratuit.',
            textAlign: TextAlign.center,
            style: style(14.5, 400, c.gris),
          ),
        ),
      ],
    );
  }
}

/// Le S de Confort, en pastille de ligne.
class LogoConfort extends StatelessWidget {
  const LogoConfort({super.key});

  @override
  Widget build(BuildContext context) => Container(
    width: 31,
    height: 31,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(9),
      gradient: const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xFF8B6CF5), Color(0xFF5B3FD0)],
      ),
    ),
    child: const Logo(taille: 18, trait: 15, couleur: Color(0xFFFFFFFF)),
  );
}
