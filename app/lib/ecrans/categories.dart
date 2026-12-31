import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';

/// Toutes les catégories en tuiles. Rend le rang choisi (0 : toutes), ou rien.
Future<int?> choisisCategorie(BuildContext context, int choisie) => feuille<int>(
  context,
  titre: 'Catégories',
  suite: Builder(
    builder: (x) =>
        Text('${Donnees.of(x).categories.length} sur ${Categorie.max}', style: style(15, 400, Th.of(x).gris)),
  ),
  contenu: (x) {
    final s = Donnees.of(x), l = s.categories;
    return LayoutBuilder(
      builder: (_, b) => Wrap(
        spacing: 10,
        runSpacing: 10,
        children: [
          for (var i = 0; i <= l.length; i++)
            SizedBox(
              width: (b.maxWidth - 10) / 2,
              child: _Tuile(
                i == 0 ? 'Toutes' : l[i - 1].nom,
                discussions: s.discussions.where((d) => i == 0 || l[i - 1].contient(d)).toList(),
                choisie: i == choisie,
                compte: i > 0,
                onTap: () => Navigator.of(x).pop(i),
              ),
            ),
        ],
      ),
    );
  },
);

class _Tuile extends StatelessWidget {
  const _Tuile(this.nom, {required this.discussions, required this.choisie, required this.compte, required this.onTap});
  final String nom;
  final List<Discussion> discussions;
  final bool choisie, compte;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), encre = choisie ? c.sur : c.encre, n = discussions.length;
    final nonLus = compte ? discussions.fold(0, (n, d) => n + d.nonLus) : 0;
    return Touche(
      choisi: choisie,
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 80),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: choisie ? c.action : c.creux, borderRadius: BorderRadius.circular(20)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: style(15.5, 600, encre)),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: Text(
                    n > 1 ? '$n discussions' : '$n discussion',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: style(14, 400, choisie ? c.sur.withValues(alpha: .8) : c.gris),
                  ),
                ),
                if (nonLus > 0 && !choisie) Nombre(nonLus),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
