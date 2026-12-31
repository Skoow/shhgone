import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Les demandes reçues : accepter à gauche, refuser à droite.
class EcranDemandes extends StatelessWidget {
  const EcranDemandes({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), l = s.demandes;
    return PageTitre(
      titre: 'Demandes',
      retour: true,
      onglets: false,
      enfants: [
        if (l.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 48, 32, 0),
            child: Text('Aucune demande en attente.', textAlign: TextAlign.center, style: style(16, 400, c.gris)),
          ),
        for (final d in l) Groupe([_Demande(d)], key: ValueKey(d.groupe?.id ?? d.personne.id)),
      ],
    );
  }
}

class _Demande extends StatelessWidget {
  const _Demande(this.d);
  final Demande d;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context), c = Th.of(context), g = d.groupe, p = d.personne;
    final dit = g != null ? '${p.nom} propose ce groupe' : d.mot;
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              g != null ? AvatarGroupe(g.membres) : Avatar(p),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(g?.nom ?? p.nom, style: style(17, 600, c.encre)),
                    Text(
                      g != null
                          ? '${g.membres.length} membres'
                          : '@${p.compte}${p.jetable ? ', identité jetable' : ''}',
                      style: style(14.5, 400, c.gris).copyWith(height: 1.4),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (dit.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(dit, style: style(15.5, 400, c.encre).copyWith(height: 1.4)),
            ),
          Padding(
            padding: const EdgeInsets.only(top: 10, bottom: 14),
            child: Row(
              children: [
                Ic('shield-check', taille: 17, couleur: c.gris),
                const SizedBox(width: 6),
                Expanded(child: Text('Ne donner ni argent ni code', style: style(14, 400, c.gris))),
              ],
            ),
          ),
          Row(
            children: [
              Expanded(child: Gros('Accepter', onTap: () => s.repondsDemande(d, accepte: true))),
              const SizedBox(width: 10),
              Expanded(
                child: Gros('Refuser', genre: Genre.doux, onTap: () => s.repondsDemande(d, accepte: false)),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
