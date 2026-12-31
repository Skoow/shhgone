import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/choix.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/temps.dart';
import '../modele/reglages.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

class EcranConfidentialite extends StatelessWidget {
  const EcranConfidentialite({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), n = s.bloques.length;
    final voient = [
      for (final p in s.contacts)
        if (s.partageVers(p.id)) p.nom,
    ];
    return PageTitre(
      titre: 'Confidentialité',
      retour: true,
      onglets: false,
      enfants: [
        const _VueDeMoi(),
        const Groupe([LigneCle(Cle.strict)]),
        const Groupe(titre: 'Compte', [LigneChoix(Choix.demandes)]),
        const Groupe(titre: 'Groupes', [
          LigneChoix(Choix.groupes),
          LigneChoix(Choix.horsContacts),
          LigneCle(Cle.accord),
        ]),
        const Groupe(titre: 'Présence', [LigneCle(Cle.enLigne), LigneCle(Cle.saisie), LigneCle(Cle.vu)]),
        const Groupe(titre: 'Moments', [LigneChoix(Choix.moments)]),
        Groupe(titre: 'Position', [
          Ligne(
            'map-pin',
            'Ma position partagée',
            valeur: voient.isEmpty ? 'Non partagée' : 'Partagée avec ${voient.join(', ')}',
            onTap: () => va(context, (_) => const _MaPosition()),
          ),
        ]),
        const Groupe(titre: 'Liens et appels', [LigneCle(Cle.apercu), LigneCle(Cle.ip)]),
        Groupe(titre: 'Blocage', [
          Ligne(
            'prohibit',
            'Personnes bloquées',
            nombre: n == 0 ? null : '$n',
            onTap: () => va(context, (_) => const EcranBloques()),
          ),
        ]),
      ],
    );
  }
}

/// Ce que les autres voient de moi, à jour à chaque réglage.
class _VueDeMoi extends StatelessWidget {
  const _VueDeMoi();

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), r = s.reglages, moi = s.moi;
    final introuvable = r.rang(Choix.demandes) == 1, enLigne = r.actif(Cle.enLigne);
    final presence = [if (enLigne) 'En ligne', if (r.actif(Cle.saisie)) 'écrit…', if (r.actif(Cle.vu)) 'Vu'].join(', ');
    Widget vu(String qui, Widget image, String nom, String sous) => Expanded(
      child: Container(
        padding: const EdgeInsets.fromLTRB(8, 12, 8, 13),
        decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
        child: Column(
          children: [
            Text(qui, textAlign: TextAlign.center, style: style(13, 400, c.gris, .1)),
            const SizedBox(height: 11),
            SizedBox(width: 62, height: 62, child: Center(child: image)),
            const SizedBox(height: 7),
            Text(
              nom,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style(16, 700, c.encre).copyWith(height: 1.4),
            ),
            Text(
              sous,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style(13, 400, c.gris).copyWith(height: 1.4),
            ),
          ],
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 2, 16, 9),
      child: Row(
        spacing: 10,
        children: [
          introuvable
              ? vu(
                  'Un inconnu voit',
                  Container(
                    width: 58,
                    height: 58,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(21)),
                    child: Ic('eye-slash', taille: 26, couleur: c.gris),
                  ),
                  'Introuvable',
                  'Aucun résultat',
                )
              : vu('Un inconnu voit', Avatar(moi, taille: 58, bouclier: false), moi.nom, '@${moi.compte}'),
          vu(
            'Un contact voit',
            Stack(
              clipBehavior: Clip.none,
              children: [
                Avatar(moi, taille: 58, bouclier: false),
                if (enLigne)
                  Positioned(
                    right: -3,
                    bottom: -3,
                    child: Container(
                      width: 18,
                      height: 18,
                      decoration: BoxDecoration(
                        color: const Color(0xFF1E9E5A),
                        shape: BoxShape.circle,
                        border: Border.all(color: c.carte, width: 3),
                      ),
                    ),
                  ),
              ],
            ),
            moi.nom,
            presence.isEmpty ? 'Aucune présence' : presence,
          ),
        ],
      ),
    );
  }
}

/// Qui voit ma position en direct ; chacun se retire d'un geste.
class _MaPosition extends StatelessWidget {
  const _MaPosition();

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), l = s.contacts.where((p) => s.partageVers(p.id)).toList(), c = Th.of(context);
    return PageTitre(
      titre: 'Ma position',
      retour: true,
      onglets: false,
      enfants: [
        if (l.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 30, 32, 12),
            child: Text('Personne ne la voit.', textAlign: TextAlign.center, style: style(16, 400, c.gris)),
          )
        else
          Groupe(filet: 0, [
            for (final p in l)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 9, 12, 9),
                child: Row(
                  children: [
                    Avatar(p),
                    const SizedBox(width: 13),
                    Expanded(child: Text(p.nom, style: style(17, 600, c.encre))),
                    _Petit('Retirer', nom: 'Retirer ${p.nom}', onTap: () => s.partage(p.id, false)),
                  ],
                ),
              ),
          ]),
        Padding(
          padding: const EdgeInsets.fromLTRB(32, 6, 32, 0),
          child: Text(
            "Un contact la voit en direct, jusqu'à son retrait. Elle se partage depuis sa fiche.",
            style: style(14.5, 400, c.gris).copyWith(height: 1.4),
          ),
        ),
      ],
    );
  }
}

class _Petit extends StatelessWidget {
  const _Petit(this.texte, {required this.nom, required this.onTap});
  final String texte, nom;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      nom: nom,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Container(
          constraints: const BoxConstraints(minHeight: 38),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(16)),
          child: Text(texte, style: style(14.5, 600, c.encre)),
        ),
      ),
    );
  }
}

class EcranBloques extends StatelessWidget {
  const EcranBloques({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), l = s.bloques, n = l.length;
    return PageTitre(
      titre: 'Bloqués',
      retour: true,
      onglets: false,
      enfants: [
        if (n == 0)
          const EnTete('shield-check', 'Aucune personne bloquée', 'Une personne se bloque depuis sa fiche.')
        else ...[
          EnTete(
            'prohibit',
            '$n personne${n > 1 ? 's bloquées' : ' bloquée'}',
            'Aucun message, aucun appel, compte introuvable, avec toutes leurs identités.',
            alerte: true,
          ),
          Groupe(filet: 0, [
            for (final (p, d) in l)
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 9, 14, 9),
                child: Row(
                  children: [
                    Opacity(opacity: .6, child: Avatar(p, bouclier: false)),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(p.nom, style: style(17, 600, c.encre)),
                          Text('@${p.compte}', style: style(14.5, 400, c.gris)),
                          Text('Depuis le ${d.day} ${mois(d)}', style: style(14.5, 400, c.gris)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    _Petit('Débloquer', nom: 'Débloquer ${p.nom}', onTap: () => s.debloque(p.id)),
                  ],
                ),
              ),
          ]),
        ],
      ],
    );
  }
}
