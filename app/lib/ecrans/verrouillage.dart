import 'package:flutter/widgets.dart';

import '../commun/choix.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../modele/reglages.dart';

class EcranVerrouillage extends StatelessWidget {
  const EcranVerrouillage({super.key});

  @override
  Widget build(BuildContext context) {
    final r = Donnees.of(context).reglages, i = r.rang(Choix.delai), jamais = i == Choix.delai.valeurs.length - 1;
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
        const Groupe(titre: 'Discussions verrouillées', [LigneChoix(Choix.ouverture)]),
      ],
    );
  }
}
