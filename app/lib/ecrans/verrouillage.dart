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
  titre: 'Code secret',
  contenu: (_) => const Abri(child: _CodeSecret()),
);

class _CodeSecret extends StatefulWidget {
  const _CodeSecret();
  @override
  State<_CodeSecret> createState() => _CodeSecretState();
}

class _CodeSecretState extends State<_CodeSecret> {
  final _code = TextEditingController(), _foyer = FocusNode();
  late var _cases = Donnees.lis(context).codeSecret == 6 ? 6 : 4;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _foyer.requestFocus());
  }

  @override
  void dispose() {
    _foyer.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _enregistre() async {
    final nav = Navigator.of(context), fait = await Donnees.lis(context).poseCodeSecret(_code.text);
    if (!mounted) return;
    if (fait) nav.pop();
    fait
        ? dit(nav.context, 'Code enregistré', icone: 'check')
        : dit(nav.context, 'Code non enregistré, à refaire', icone: 'warning');
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), n = _code.text.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Pour revoir les discussions cachées, taper ce code dans Rechercher.',
          style: style(15.5, 400, c.gris).copyWith(height: 1.45),
        ),
        const SizedBox(height: 18),
        Stack(
          children: [
            ExcludeSemantics(
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                spacing: 10,
                children: [
                  for (var i = 0; i < _cases; i++)
                    Flexible(
                      child: Container(
                        height: 56,
                        constraints: const BoxConstraints(maxWidth: 56),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: c.nuit ? c.creux : c.carte,
                          borderRadius: BorderRadius.circular(16),
                          border: i == n ? Border.all(color: c.action, width: 2) : null,
                        ),
                        child: AnimatedContainer(
                          duration: t2,
                          width: i < n ? 12 : 0,
                          height: i < n ? 12 : 0,
                          decoration: BoxDecoration(color: c.encre, shape: BoxShape.circle),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            // Le champ reçoit les chiffres sans jamais les écrire.
            Positioned.fill(
              child: Opacity(
                opacity: 0,
                alwaysIncludeSemantics: true,
                child: Champ(
                  texte: _code,
                  foyer: _foyer,
                  indice: '',
                  nom: 'Nouveau code, $_cases chiffres',
                  clavier: TextInputType.number,
                  filtres: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(_cases)],
                  suggestions: false,
                  onChanged: (_) => setState(() {}),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Center(
          child: Touche(
            onTap: () => setState(() {
              _cases = _cases == 4 ? 6 : 4;
              if (n > _cases) _code.text = _code.text.substring(0, _cases);
            }),
            child: Container(
              constraints: const BoxConstraints(minHeight: 44),
              padding: const EdgeInsets.symmetric(horizontal: 16),
              alignment: Alignment.center,
              child: Text('Utiliser ${_cases == 4 ? 6 : 4} chiffres', style: style(15, 600, c.action)),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Gros('Enregistrer', onTap: n == _cases ? _enregistre : null),
      ],
    );
  }
}
