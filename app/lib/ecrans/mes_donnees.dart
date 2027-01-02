import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/choix.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import 'clef.dart';
import 'nom_compte.dart';

class EcranDonnees extends StatelessWidget {
  const EcranDonnees({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context);

    /// [garde] : sans réseau, le geste attend son retour et redemande alors la passkey.
    Future<void> confirme(
      String titre,
      String texte,
      String oui,
      String rate,
      Future<bool> Function() fait, {
      bool garde = false,
    }) async {
      final nav = Navigator.of(context);
      if (!await sur(context, titre, texte, oui) || !(garde && s.horsReseau) && !await s.prouve()) return;
      nav.popUntil((r) => r.isFirst);
      if (!await fait() && nav.mounted) dit(nav.context, rate, icone: 'x-circle');
    }

    return PageTitre(
      titre: 'Mes données',
      enfants: [
        Groupe(titre: 'Mon compte', [
          if (s.sait(Fonction.changeCompte))
            Ligne(
              'user-focus',
              'Nom de compte',
              valeur: '@${s.moi.compte}',
              onTap: () => feuille<void>(context, titre: 'Nom de compte', contenu: (_) => const ChangeCompte()),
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
            onTap: () => confirme(
              'Supprimer mon compte\u202F?',
              'Supprimé tout de suite, sans retour possible : discussions, contacts et nom de compte.',
              'Supprimer',
              'Compte non supprimé, à refaire',
              s.supprimeCompte,
              garde: true,
            ),
          ),
        ]),
      ],
    );
  }
}
