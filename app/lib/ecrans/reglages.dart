import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/nom.dart';
import '../commun/page.dart';
import '../modele/reglages.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

class EcranReglages extends StatelessWidget {
  const EcranReglages({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), r = s.reglages, moi = s.moi;
    return PageTitre(
      titre: 'Réglages',
      enfants: [
        Groupe([
          Touche(
            onTap: () {},
            retrait: .985,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 9, 16, 9),
              child: Row(
                children: [
                  Avatar(moi, taille: 52, bouclier: false),
                  const SizedBox(width: 13),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Nom(moi, style: style(16, 700, c.encre)),
                        const SizedBox(height: 1),
                        Text('@${moi.compte}', style: style(14, 450, c.gris, .11)),
                      ],
                    ),
                  ),
                  Ic('qr-code', couleur: c.encre),
                  const SizedBox(width: 13),
                  Ic('caret-right', taille: 17, couleur: c.gris),
                ],
              ),
            ),
          ),
          Ligne('users', 'Mes identités', nombre: '${s.identites.length}', onTap: () {}),
        ]),
        if (moi.confort == null)
          Groupe([Ligne(null, 'Confort', tete: const _S(), valeur: '3,50 € / mois', onTap: () {})]),
        Groupe(titre: 'Protection', [
          Ligne('shield-check', 'Confidentialité', valeur: r.strict ? 'Strict' : null, onTap: () {}),
          Ligne('bell', 'Notifications', onTap: () {}),
          Ligne('user-focus', 'Verrouillage', valeur: r.valeur(Choix.delai), onTap: () {}),
          if (!s.positionPartagee) Ligne('lifebuoy', 'Famille', onTap: () {}),
          Ligne('user-sound', 'Ma voix', valeur: 'Non modifiée', onTap: () {}),
        ]),
        Groupe(titre: 'Apparence', [
          Ligne(
            'sun',
            'Thème automatique',
            coche: r.jour == Jour.auto,
            onTap: () => s.regle(r.avec(jour: r.jour != Jour.auto ? Jour.auto : (c.nuit ? Jour.nuit : Jour.jour))),
          ),
          if (r.jour != Jour.auto)
            Ligne(
              'moon',
              'Thème nuit',
              coche: c.nuit,
              onTap: () => s.regle(r.avec(jour: c.nuit ? Jour.jour : Jour.nuit)),
            ),
          Ligne('palette', 'Couleurs', valeur: r.teinte.nom, onTap: () {}),
        ]),
        Groupe(titre: 'Compte', [
          Ligne('user-circle-plus', 'Mes données', valeur: 'Compte, téléphone, espace', onTap: () {}),
          Ligne('info', 'À propos', onTap: () {}),
          Ligne('sign-out', 'Se déconnecter', onTap: () {}),
        ]),
        const SizedBox(height: 21),
        Center(child: Logo(taille: 46, couleur: c.encre)),
        const SizedBox(height: 6),
        Text('Shhgone 1.0', textAlign: TextAlign.center, style: style(13, 400, c.gris)),
      ],
    );
  }
}

/// Le S de Confort, en pastille de ligne.
class _S extends StatelessWidget {
  const _S();

  @override
  Widget build(BuildContext context) => Container(
    width: 31,
    height: 31,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(9),
      gradient: const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xFF8B6CF5), Color(0xFF5B3FD0)],
      ),
    ),
    child: const Logo(taille: 18, trait: 15, couleur: Color(0xFFFFFFFF)),
  );
}
