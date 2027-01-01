import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Les demandes reçues : celles que mes contacts proposent, puis celles des autres.
Future<void> mesDemandes(BuildContext context) => feuille(
  context,
  titre: 'Demandes',
  info: const [('shield-check', 'Ne donner', 'ni argent ni code')],
  contenu: (f) {
    final s = Donnees.of(f), c = Th.of(f), l = s.demandes, amis = {for (final p in s.contacts) p.id};
    final connus = [
      for (final d in l)
        if (amis.contains(d.personne.id)) d,
    ];
    final autres = [
      for (final d in l)
        if (!amis.contains(d.personne.id)) d,
    ];
    final envoyees = s.attentesGroupe;
    return l.isEmpty && envoyees.isEmpty
        ? Column(
            spacing: 8,
            children: [
              const SizedBox(height: 8),
              Duo('user-plus', taille: 54, couleur: c.action),
              Text('Aucune demande', style: style(18, 650, c.encre)),
              Text(
                'Les demandes de contact arrivent ici.',
                textAlign: TextAlign.center,
                style: style(15.5, 400, c.gris),
              ),
              const SizedBox(height: 8),
            ],
          )
        : Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final (t, l) in [('Des contacts', connus), ('Hors contacts', autres)])
                if (l.isNotEmpty) Groupe(titre: t, marge: 0, [for (final d in l) _Demande(d)]),
              if (envoyees.isNotEmpty)
                Groupe(titre: 'Envoyées', marge: 0, [
                  for (final g in envoyees) Ligne('users-three', g.nom, valeur: "En attente d'une réponse"),
                ]),
            ],
          );
  },
);

class _Demande extends StatelessWidget {
  const _Demande(this.d);
  final Demande d;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context), c = Th.of(context), g = d.groupe, p = d.personne;
    // Avant d'entrer, personne ne dit qui est dans le groupe.
    final dit = g != null ? 'Groupe proposé par ${p.nom}' : d.mot, nom = g?.nom ?? p.nom;
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 12, 10),
      child: Row(
        children: [
          Avatar(p, taille: 46),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 1,
              children: [
                Text(nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: style(16.5, 600, c.encre)),
                if (g == null)
                  Text(
                    '@${p.compte}',
                    // À l'écran, la pastille de l'avatar le dit.
                    semanticsLabel: p.jetable ? '@${p.compte}, identité jetable' : null,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: style(14, 400, c.gris),
                  ),
                if (dit.isNotEmpty)
                  Text(
                    dit,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: style(14.5, 400, g == null ? c.encre : c.gris).copyWith(height: 1.3),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Rond(
            'check',
            nom: 'Accepter $nom',
            fond: c.action,
            couleur: c.sur,
            verre: false,
            onTap: () => s.repondsDemande(d, accepte: true),
          ),
          const SizedBox(width: 8),
          Rond(
            'x',
            nom: 'Refuser $nom',
            fond: c.creux,
            couleur: c.encre,
            verre: false,
            onTap: () => s.repondsDemande(d, accepte: false),
          ),
        ],
      ),
    );
  }
}
