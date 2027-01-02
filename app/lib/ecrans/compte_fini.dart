import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/demande.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Compte banni ou disparu du serveur : seule page de l'app, rien d'autre ne s'ouvre ni ne se voit.
class EcranCompteFini extends StatelessWidget {
  const EcranCompteFini({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), b = s.banni;
    return FondPage(
      child: Padding(
        padding: EdgeInsets.fromLTRB(26, margeHaut(context), 26, margeBas(context) + 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: Center(
                child: SingleChildScrollView(
                  child: Column(
                    spacing: 12,
                    children: [
                      Duo('warning-circle', taille: 64, couleur: c.danger),
                      const SizedBox(height: 4),
                      Semantics(
                        header: true,
                        liveRegion: true,
                        child: Text(
                          b == null ? "Ce compte n'existe plus" : 'Compte banni',
                          textAlign: TextAlign.center,
                          style: style(25, 700, c.encre, -.4).copyWith(height: 1.2),
                        ),
                      ),
                      if (b != null)
                        Text(
                          'Motif\u202F: ${b.motif}',
                          textAlign: TextAlign.center,
                          style: style(16.5, 400, c.gris).copyWith(height: 1.4),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            // Banni, ce téléphone garde tout jusqu'au jour de l'effacement.
            if (b == null || !(b.fin?.isAfter(s.maintenant) ?? false)) Gros('Recréer un compte', onTap: s.deconnecte),
          ],
        ),
      ),
    );
  }
}

/// À la connexion : pourquoi elle est refusée.
Future<void> montreBanni(BuildContext context, Bannissement b) =>
    feuille<void>(context, titre: 'Compte banni', contenu: (_) => Definitions([('Motif', b.motif)]));
