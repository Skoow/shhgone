import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/choix.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import 'carte.dart' show montreMa;
import 'trouvable.dart';

class EcranConfidentialite extends StatelessWidget {
  const EcranConfidentialite({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), n = s.bloques.length;
    return PageTitre(
      titre: 'Confidentialité',
      retour: true,
      onglets: false,
      enfants: [
        Groupe([
          Ligne(
            'magnifying-glass',
            'Suis-je trouvable ?',
            valeur: moyensDits(s),
            onTap: () => va(context, (_) => const EcranTrouvable()),
          ),
        ]),
        const Groupe([LigneCle(Cle.strict)]),
        if (s.sait(Fonction.carte)) const _QuiMeVoit(),
        if (s.sait(Fonction.groupes)) const Groupe(titre: 'Groupes', [LigneChoix(Choix.groupes), LigneCle(Cle.accord)]),
        Groupe(titre: 'Présence', [
          if (s.sait(Fonction.presence)) ...const [LigneCle(Cle.enLigne), LigneCle(Cle.saisie)],
          const LigneCle(Cle.vu),
        ]),
        if (s.sait(Fonction.documents)) const Groupe(titre: 'Documents', [LigneChoix(Choix.lieu)]),
        Groupe(titre: 'Liens et appels', [
          if (s.sait(Fonction.liens)) const LigneCle(Cle.apercu),
          if (s.sait(Fonction.appels)) const LigneCle(Cle.ip),
        ]),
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

Future<void> _arrete(BuildContext context, Personne p) async {
  if (!await montreMa(context, p, false) || !context.mounted) return;
  dit(context, '${p.nom} ne voit plus ma position', icone: 'map-pin', annule: () => montreMa(context, p, true));
}

/// Chaque partage de ma position, permanent ou pour un temps, s'arrête ici.
class _QuiMeVoit extends StatelessWidget {
  const _QuiMeVoit();

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), n = s.maintenant;
    (DateTime, VoidCallback)? court(Discussion d, Message m) => switch (m.contenu) {
      Lieu(:final fin?) when m.de == s.moi.id && fin.isAfter(n) => (fin, () => s.arreteSuivi(d.id, m.id)),
      Rejoint(etat: EtatRejoint.active, :final quand?) => (quand, () => s.arreteRejoint(d.id, m.id)),
      _ => null,
    };
    final l = <(Discussion, String, VoidCallback)>[
      for (final d in [...s.discussions, ...s.cachees])
        for (final m in s.messages(d.id))
          if (court(d, m) case (final fin, final arrete)?) (d, 'Encore ${rebours(fin.difference(n))}', arrete),
      for (final p in s.contacts)
        if (s.partageVers(p.id) && (!s.cachee(p.id) || s.cachees.isNotEmpty))
          if (s.discussion(p.id) case final d?) (d, "Jusqu'à l'arrêt", () => _arrete(context, p)),
    ];
    return Groupe(titre: 'Qui voit ma position', filet: 75, [
      if (l.isEmpty) const Ligne('map-pin', 'Personne'),
      for (final (d, sous, arrete) in l)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 9, 14, 9),
          child: Row(
            children: [
              AvatarDiscussion(d, moi: s.moi.id, taille: 46),
              const SizedBox(width: 13),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(d.nom, style: style(16, 500, c.encre).copyWith(height: 1.3)),
                    Text(sous, style: style(14.5, 450, c.gris).copyWith(height: 1.3)),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              _Petit('Arrêter', nom: 'Ne plus partager ma position avec ${d.nom}', danger: true, onTap: arrete),
            ],
          ),
        ),
    ]);
  }
}

class _Petit extends StatelessWidget {
  const _Petit(this.texte, {required this.nom, required this.onTap, this.danger = false});
  final bool danger;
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
          child: Text(texte, style: style(14.5, 600, danger ? c.danger : c.encre)),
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
