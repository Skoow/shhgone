import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/choix.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/reglages.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'confidentialite.dart';

class EcranNotifications extends StatelessWidget {
  const EcranNotifications({super.key});

  @override
  Widget build(BuildContext context) => PageTitre(
    titre: 'Notifications',
    retour: true,
    onglets: false,
    enfants: [
      if (Donnees.of(context).reglages.strict)
        Groupe([
          Ligne(
            'eye-slash',
            'Mode strict actif',
            valeur: 'Les options grisées sont verrouillées',
            onTap: () => va(context, (_) => const EcranConfidentialite()),
          ),
        ]),
      const _Exemple(),
      const Groupe(titre: 'Affichage', [LigneChoix(Choix.notification), LigneCle(Cle.demandesNotif)]),
      const Groupe(titre: 'Sons et vibrations', [
        LigneChoix(Choix.son),
        LigneCle(Cle.vibrations),
        LigneChoix(Choix.horaires),
      ]),
    ],
  );
}

/// Une notification telle qu'elle s'affichera.
class _Exemple extends StatelessWidget {
  const _Exemple();

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), rang = s.reglages.rang(Choix.notification);
    final p = s.contacts.where((p) => p.favori).firstOrNull, nom = rang < 2 && p != null;
    return Semantics(
      label: 'Exemple de notification',
      child: Container(
        margin: const EdgeInsets.fromLTRB(14, 2, 14, 11),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: c.carte,
          borderRadius: BorderRadius.circular(22),
          boxShadow: const [BoxShadow(color: Color(0x1A000000), blurRadius: 22, offset: Offset(0, 6))],
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            nom
                ? Avatar(p, taille: 42, bouclier: false)
                : Container(
                    width: 42,
                    height: 42,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: c.action, borderRadius: BorderRadius.circular(15)),
                    child: Logo(taille: 26, couleur: c.sur),
                  ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(nom ? p.nom : 'Shhgone', style: style(16, 700, c.encre).copyWith(height: 1.4)),
                  Text(
                    rang == 0 ? 'Tu arrives vers quelle heure ce soir\u202F?' : 'Nouveau message',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: style(15, 400, c.gris, .1).copyWith(height: 1.4),
                  ),
                ],
              ),
            ),
            Text('18:01', style: style(13, 400, c.gris)),
          ],
        ),
      ),
    );
  }
}
