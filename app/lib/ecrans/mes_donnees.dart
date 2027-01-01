import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/choix.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/temps.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import 'clef.dart';
import 'nom_compte.dart';

class EcranDonnees extends StatelessWidget {
  const EcranDonnees({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context);
    Future<void> confirme(String titre, String texte, String oui, String rate, Future<bool> Function() fait) async {
      final nav = Navigator.of(context);
      if (!await sur(context, titre, texte, oui) || !await s.prouve()) return;
      nav.popUntil((r) => r.isFirst);
      if (!await fait() && nav.mounted) dit(nav.context, rate, icone: 'x-circle');
    }

    return PageTitre(
      titre: 'Mes données',
      retour: true,
      onglets: false,
      enfants: [
        if (s.sait(Fonction.espace)) const _Place(),
        Groupe(titre: 'Mon compte', [
          if (s.sait(Fonction.changeCompte))
            Ligne(
              'user-focus',
              'Nom de compte',
              valeur: '@${s.moi.compte}',
              onTap: () => feuille<void>(
                context,
                titre: 'Nom de compte',
                info:
                    "3 changements par an. L'ancien nom reste bloqué 30 jours, contre l'usurpation. Les majuscules sont "
                    'affichées mais ne comptent pas, et se modifient à tout moment.',
                contenu: (_) => const ChangeCompte(),
              ),
            ),
          Ligne('device-mobile', 'Changer de téléphone', onTap: () => changeTelephone(context)),
          if (s.sait(Fonction.revoirClef)) Ligne('key', 'Afficher ma clé', onTap: () => revoisClef(context)),
          Ligne('arrows-clockwise', 'Remplacer ma clé', onTap: () => changeClef(context)),
        ]),
        Groupe(titre: 'Urgence', [
          Ligne(
            'trash',
            'Tout effacer',
            danger: true,
            info:
                'Efface les messages envoyés chez les autres, les discussions de ce téléphone et les groupes. '
                'Conservés : le compte, les contacts et les trajets enregistrés.',
            onTap: () => confirme(
              'Tout effacer\u202F?',
              'Les messages envoyés sont effacés chez les autres, avec les discussions de ce téléphone et les groupes. '
                  'Le compte et les contacts restent.',
              'Tout effacer',
              'Pas tout effacé, à refaire',
              s.effaceTout,
            ),
          ),
          if (s.sait(Fonction.volume)) const LigneCle(Cle.volume),
        ]),
        Groupe(titre: 'Suppression', [
          Ligne(
            'trash',
            'Supprimer mon compte',
            danger: true,
            info:
                'Suppression définitive : nom, contacts, discussions et trajets. Un compte jamais ouvert pendant 14 '
                'mois est aussi supprimé.',
            onTap: () => confirme(
              'Supprimer mon compte\u202F?',
              'Supprimé tout de suite, sans retour possible : discussions, contacts et nom de compte.',
              'Supprimer',
              'Compte non supprimé, à refaire',
              s.supprimeCompte,
            ),
          ),
        ]),
      ],
    );
  }
}

/// La place prise en ligne : seulement ce qui attend chez Shhgone. Elle se libère seule.
class _Place extends StatefulWidget {
  const _Place();
  @override
  State<_Place> createState() => _PlaceState();
}

class _PlaceState extends State<_Place> {
  var _dit = false;

  @override
  Widget build(BuildContext context) {
    final e = Donnees.of(context).espace, c = Th.of(context);
    final parts = [
      ('Messages', e.messages, c.action),
      ('Fichiers', e.fichiers, const Color(0xFF12A594)),
      ('Moments', e.moments, const Color(0xFF8A6CF0)),
    ];
    return Container(
      margin: const EdgeInsets.fromLTRB(14, 2, 14, 11),
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 16),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: enGo(e.pris), style: style(22, 700, c.encre)),
                      TextSpan(text: ' sur ${e.total ~/ 1e9} Go', style: style(15, 400, c.gris)),
                    ],
                  ),
                ),
              ),
              Info(onTap: () => setState(() => _dit = !_dit)),
            ],
          ),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(5),
            child: Container(
              height: 10,
              color: c.encre.withValues(alpha: .1),
              child: Row(
                spacing: 2,
                children: [
                  for (final (_, n, k) in parts)
                    Expanded(
                      flex: n ~/ 1e6,
                      child: ColoredBox(color: k, child: const SizedBox.expand()),
                    ),
                  Expanded(flex: ((e.total - e.pris) ~/ 1e6).clamp(1, 1 << 30), child: const SizedBox()),
                ],
              ),
            ),
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 18,
            runSpacing: 4,
            children: [
              for (final (nom, _, k) in parts)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 6,
                  children: [
                    Container(
                      width: 9,
                      height: 9,
                      decoration: BoxDecoration(color: k, borderRadius: BorderRadius.circular(3)),
                    ),
                    Text(nom, style: style(13, 400, c.gris, .1)),
                  ],
                ),
            ],
          ),
          Deplie(
            ouvert: _dit,
            child: Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text(
                "Contenus chiffrés en attente sur nos serveurs. L'espace se libère à la réception d'un message ou d'un "
                "fichier, et à la fin d'un Moment. Un fichier peut occuper tout l'espace libre. 5 Go inclus, 10 Go "
                'avec Confort.',
                style: style(14.5, 400, c.gris).copyWith(height: 1.4),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
