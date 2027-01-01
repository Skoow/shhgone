import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'conversation.dart';
import 'groupe.dart';

/// Commencer : une discussion à deux, un groupe ou un canal. S'il n'y a que la première, on y va tout droit.
Future<void> nouvelleDiscussion(BuildContext context) {
  final s = Donnees.lis(context);
  return s.sait(Fonction.groupes) || s.sait(Fonction.canaux) ? _quoi(context) : _aDeux(context);
}

Future<void> _aDeux(BuildContext context) =>
    choisisContact(context, 'Nouvelle discussion', (p) => ouvreDiscussion(context, p.id));

Future<void> _quoi(BuildContext context) => feuille(
  context,
  titre: 'Nouveau',
  contenu: (f) {
    final c = Th.of(f), s = Donnees.of(f);
    Widget tuile(String icone, String nom, String sous, VoidCallback onTap) => Expanded(
      child: Touche(
        onTap: () {
          Navigator.of(f).pop();
          onTap();
        },
        child: Container(
          padding: const EdgeInsets.fromLTRB(4, 14, 4, 13),
          decoration: BoxDecoration(color: melange(c.action, c.carte, .07), borderRadius: BorderRadius.circular(24)),
          child: Column(
            children: [
              Duo(icone, taille: 46, couleur: c.action),
              const SizedBox(height: 7),
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(nom, style: style(16, 620, c.encre).copyWith(height: 1.4)),
              ),
              Text(sous, textAlign: TextAlign.center, style: style(13, 400, c.gris, .1).copyWith(height: 1.4)),
            ],
          ),
        ),
      ),
    );
    return IntrinsicHeight(
      child: Row(
        spacing: 10,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          tuile('chats-circle', 'Discussion', 'À deux', () => _aDeux(context)),
          if (s.sait(Fonction.groupes))
            tuile('users-three', 'Groupe', 'Tous écrivent', () => va(context, (_) => const EcranNouveauGroupe())),
          if (s.sait(Fonction.canaux))
            tuile(
              'megaphone-simple',
              'Canal',
              'Vous publiez',
              () => va(context, (_) => const EcranNouveauGroupe(canal: true)),
            ),
        ],
      ),
    );
  },
);

/// Un contact à choisir dans la liste.
Future<void> choisisContact(BuildContext context, String titre, ValueChanged<Personne> onChoix, {String? sauf}) =>
    feuille(
      context,
      titre: titre,
      contenu: (f) => Column(
        children: [
          for (final p in Donnees.of(f).contacts)
            if (p.id != sauf && !Donnees.of(f).cachee(p.id))
              Touche(
                onTap: () {
                  Navigator.of(f).pop();
                  onChoix(p);
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    children: [
                      Avatar(p),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(p.nom, style: style(17, 600, Th.of(f).encre).copyWith(height: 1.3)),
                            Text('@${p.compte}', style: style(15.5, 400, Th.of(f).gris).copyWith(height: 1.4)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
