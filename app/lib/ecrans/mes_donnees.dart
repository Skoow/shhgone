import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/choix.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/temps.dart';
import '../modele/reglages.dart';
import '../theme/couleurs.dart';

class EcranDonnees extends StatelessWidget {
  const EcranDonnees({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context);
    Future<void> confirme(String titre, String texte, String oui, VoidCallback fait) async {
      final nav = Navigator.of(context);
      if (!await sur(context, titre, texte, oui) || !await s.prouve()) return;
      nav.popUntil((r) => r.isFirst);
      fait();
    }

    return PageTitre(
      titre: 'Mes données',
      retour: true,
      onglets: false,
      enfants: [
        const _Place(),
        Groupe(titre: 'Mon compte', [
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
              contenu: (_) => const _NomCompte(),
            ),
          ),
          Ligne('device-mobile', 'Changer de téléphone', onTap: () => aVenir(context)),
          Ligne('key', 'Changer ma clé de récupération', onTap: () => aVenir(context)),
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
              s.effaceTout,
            ),
          ),
          const LigneCle(Cle.volume),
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

class _NomCompte extends StatefulWidget {
  const _NomCompte();
  @override
  State<_NomCompte> createState() => _NomCompteState();
}

class _NomCompteState extends State<_NomCompte> {
  late final _s = Donnees.lis(context);
  late final _texte = TextEditingController(text: _s.moi.compte);
  var _refuse = false, _attend = false;

  @override
  void dispose() {
    _texte.dispose();
    super.dispose();
  }

  Future<void> _change() async {
    setState(() => _attend = true);
    final oui = await _s.changeCompte(_texte.text);
    if (!mounted) return;
    if (oui) return Navigator.of(context).pop();
    setState(() {
      _refuse = true;
      _attend = false;
    });
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      CaseCompte(_texte, refuse: _refuse, onChanged: () => setState(() => _refuse = false)),
      const SizedBox(height: 18),
      Gros(
        'Changer',
        onTap: _attend || _refuse || _texte.text == _s.moi.compte || !compteValable(_texte.text) ? null : _change,
      ),
    ],
  );
}

/// La forme d'un nom de compte ; le serveur reste seul juge.
bool compteValable(String t) => RegExp(r'^[a-zA-Z][a-zA-Z0-9_]{2,23}$').hasMatch(t);

/// Le champ d'un nom de compte, et ce qui ne va pas.
class CaseCompte extends StatelessWidget {
  const CaseCompte(this.texte, {super.key, required this.onChanged, this.refuse = false});
  final TextEditingController texte;
  final VoidCallback onChanged;
  final bool refuse;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), t = texte.text;
    final mot = refuse
        ? 'Ce nom est déjà pris'
        : t.isEmpty || compteValable(t)
        ? 'Lettres, chiffres et _'
        : t.length < 3
        ? '3 caractères au moins'
        : 'Une lettre au début';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Case(
          child: Row(
            children: [
              Text('@', style: style(19, 600, c.gris)),
              const SizedBox(width: 4),
              Expanded(
                child: Champ(
                  texte: texte,
                  indice: 'nom',
                  nom: 'Nom de compte',
                  taille: 19,
                  graisse: 600,
                  suggestions: false,
                  filtres: [
                    FilteringTextInputFormatter.allow(RegExp('[a-zA-Z0-9_]')),
                    LengthLimitingTextInputFormatter(24),
                  ],
                  onChanged: (_) => onChanged(),
                ),
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(18, 7, 18, 0),
          child: Semantics(liveRegion: true, child: Text(mot, style: style(14, 400, refuse ? c.danger : c.gris))),
        ),
      ],
    );
  }
}
