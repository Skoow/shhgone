import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/abri.dart';
import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/choix.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';

class EcranVerrouillage extends StatelessWidget {
  const EcranVerrouillage({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context),
        r = s.reglages,
        i = r.rang(Choix.delai),
        jamais = i == Choix.delai.valeurs.length - 1;
    return PageTitre(
      titre: 'Verrouillage',
      retour: true,
      onglets: false,
      enfants: [
        EnTete(
          'lock-simple!',
          jamais
              ? 'Verrouillage désactivé'
              : i == 0
              ? 'Verrouillée dès la sortie'
              : 'Verrouillée ${r.valeur(Choix.delai).toLowerCase()}',
          jamais
              ? 'Toute personne qui tient le téléphone peut lire les discussions.'
              : "Face ID, empreinte ou code du téléphone à l'ouverture.",
          alerte: jamais,
          part: const [0.0, .25, .5, .8, 1.0][i],
        ),
        const Groupe(titre: 'Application', [LigneChoix(Choix.delai, info: true)]),
        if (s.sait(Fonction.verrou)) const Groupe(titre: 'Discussions verrouillées', [LigneChoix(Choix.ouverture)]),
        if (s.sait(Fonction.cachees))
          Groupe(titre: 'Discussions cachées', [
            Ligne(
              'eye-slash',
              'Code secret',
              info:
                  'Pour les afficher : saisir ce code dans Rechercher, en haut de Discussions, puis valider avec la '
                  'touche Rechercher du clavier. Après 5 codes faux de suite, il ne répond plus pendant une minute, puis '
                  'de plus en plus longtemps, 1 h au plus.',
              valeur: s.codeSecret ? 'Défini' : 'Non défini',
              onTap: () async {
                if (await s.prouve() && context.mounted) await _codeSecret(context);
              },
            ),
          ]),
      ],
    );
  }
}

Future<void> _codeSecret(BuildContext context) => feuille(
  context,
  titre: 'Mon code secret',
  contenu: (_) => const Abri(child: _CodeSecret()),
);

class _CodeSecret extends StatefulWidget {
  const _CodeSecret();
  @override
  State<_CodeSecret> createState() => _CodeSecretState();
}

class _CodeSecretState extends State<_CodeSecret> {
  static const _min = 4, _max = 6;
  final _code = TextEditingController();

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final code = _code.text, manque = _min - code.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 18,
      children: [
        Case(
          child: Row(
            children: [
              Expanded(
                child: Champ(
                  texte: _code,
                  indice: '4 à 6 chiffres',
                  nom: 'Nouveau code',
                  clavier: TextInputType.number,
                  filtres: [FilteringTextInputFormatter.digitsOnly],
                  max: _max,
                  suggestions: false,
                  onChanged: (_) => setState(() {}),
                ),
              ),
              if (code.isNotEmpty && manque > 0) Text('encore $manque', style: style(14, 500, Th.of(context).gris)),
            ],
          ),
        ),
        Gros(
          'Enregistrer',
          onTap: manque > 0
              ? null
              : () async {
                  final nav = Navigator.of(context), fait = await Donnees.lis(context).poseCodeSecret(code);
                  if (!mounted) return;
                  if (fait) nav.pop();
                  fait
                      ? dit(nav.context, 'Code enregistré', icone: 'check')
                      : dit(nav.context, 'Code non enregistré, à refaire', icone: 'warning');
                },
        ),
      ],
    );
  }
}
