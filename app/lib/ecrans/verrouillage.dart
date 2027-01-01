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
import '../commun/segments.dart';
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
              valeur: s.codeSecret > 0 ? '${s.codeSecret} chiffres' : 'Non défini',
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
  final _code = TextEditingController();
  final _foyer = FocusNode()..requestFocus();
  late var _long = Donnees.lis(context).codeSecret == 6 ? 6 : 4;

  @override
  void dispose() {
    _code.dispose();
    _foyer.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), code = _code.text;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 18,
      children: [
        Segments(
          const ['4 chiffres', '6 chiffres'],
          choisi: _long == 4 ? 0 : 1,
          fond: c.creux,
          onChoix: (i) => setState(() {
            _long = i == 0 ? 4 : 6;
            _code.clear();
          }),
        ),
        Stack(
          alignment: Alignment.center,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              spacing: 8,
              children: [
                for (var i = 0; i < _long; i++)
                  Container(
                    width: 42,
                    height: 52,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: c.creux,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: i == code.length ? c.action : c.creux, width: 1.5),
                    ),
                    child: i < code.length
                        ? Container(
                            width: 12,
                            height: 12,
                            decoration: BoxDecoration(color: c.encre, shape: BoxShape.circle),
                          )
                        : null,
                  ),
              ],
            ),
            Positioned.fill(
              child: Opacity(
                opacity: 0,
                alwaysIncludeSemantics: true,
                child: Champ(
                  texte: _code,
                  foyer: _foyer,
                  indice: '',
                  nom: 'Nouveau code, $_long chiffres',
                  clavier: TextInputType.number,
                  filtres: [FilteringTextInputFormatter.digitsOnly],
                  max: _long,
                  suggestions: false,
                  centre: true,
                  onChanged: (_) => setState(() {}),
                ),
              ),
            ),
          ],
        ),
        Gros(
          'Enregistrer',
          onTap: code.length < _long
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
