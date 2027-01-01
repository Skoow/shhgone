import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import 'groupe.dart';
import 'ligne_discussion.dart';
import 'menu_message.dart';
import 'pave.dart';
import 'verrouillage.dart';

/// Une discussion tenue dans la liste. Rien de tout cela ne se sait chez l'autre, sauf quitter un groupe.
Future<void> menuDiscussion(BuildContext context, Discussion d, GlobalKey ligne) {
  final s = Donnees.lis(context), b = ligne.currentContext!.findRenderObject()! as RenderBox;
  return menuMessage(
    context,
    place: b.localToGlobal(Offset.zero) & b.size,
    bulle: LigneDiscussion(d, moi: s.moi.id, maintenant: s.maintenant, onTap: () {}),
    entrees: [
      Entree(
        d.epinglee ? 'push-pin!' : 'push-pin',
        d.epinglee ? 'Désépingler' : 'Épingler en haut',
        () => s.epingleDiscussion(d.id, !d.epinglee),
      ),
      if (s.sait(Fonction.notifications))
        Entree(
          d.silence ? 'bell' : 'bell-slash',
          d.silence ? 'Remettre le son' : 'Mettre en silence',
          () => s.changeNotif(d.id, d.silence ? null : Discussion.muette),
        ),
      if (s.sait(Fonction.verrou))
        d.verrouillee
            ? Entree('lock-simple-open!', 'Retirer le verrou', () => s.retireVerrou(d.id, demandeCode(context, d.nom)))
            : Entree('lock-simple', 'Verrouiller', () => _verrouille(context, d.id)),
      // Toujours là, code ou pas : rien ne trahit des discussions cachées.
      if (s.sait(Fonction.cachees))
        d.cachee
            ? Entree('eye', 'Ne plus cacher', () => s.cacheDiscussion(d.id, false))
            : Entree('eye-slash', 'Cacher', () => _cache(context, d.id)),
      if (d.groupe)
        Entree('sign-out', d.canal ? 'Quitter le canal' : 'Quitter le groupe', () => quitteGroupe(context, d)),
      if (s.sait(Fonction.suppression))
        Entree('trash', 'Supprimer', danger: true, () => supprimeDiscussion(context, d)),
    ],
  );
}

void supprimeDiscussion(BuildContext context, Discussion d) {
  final s = Donnees.lis(context)..supprimeDiscussion(d.id);
  dit(context, 'Discussion supprimée', icone: 'trash', annule: () => s.remetsDiscussion(d.id));
}

Future<void> _verrouille(BuildContext context, String id) async {
  final s = Donnees.lis(context);
  if (!s.codeDiscussions) {
    final pose = await demandeCode(context, 'Code des discussions')((c) async {
      await s.poseCodeDiscussions(c);
      return true;
    });
    if (!pose) return;
  }
  s.verrouilleDiscussion(id);
}

void _cache(BuildContext context, String id) {
  final s = Donnees.lis(context);
  if (s.codeSecret > 0) {
    s.cacheDiscussion(id, true);
    return dit(context, "Cachée. Pour l'afficher\u202F: saisir le code dans Rechercher", icone: 'eye-slash');
  }
  feuille<void>(
    context,
    titre: 'Code secret requis',
    contenu: (f) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 18,
      children: [
        Text(
          "Il permet d'afficher les discussions cachées. À définir une seule fois, dans Verrouillage.",
          style: style(15.5, 400, Th.of(f).gris).copyWith(height: 1.45),
        ),
        Gros(
          'Ouvrir le réglage',
          onTap: () {
            Navigator.of(f).pop();
            va<void>(context, (_) => const EcranVerrouillage());
          },
        ),
      ],
    ),
  );
}
