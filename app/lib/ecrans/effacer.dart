import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';

/// Ce qui va se passer, en un dessin et deux lignes.
class EnImage extends StatelessWidget {
  const EnImage(this.icone, {super.key, this.titre, required this.texte});
  final String icone, texte;
  final String? titre;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 22),
      decoration: BoxDecoration(color: melange(c.action, c.carte, .07), borderRadius: BorderRadius.circular(24)),
      child: Column(
        children: [
          Duo(icone, taille: 58, couleur: c.action),
          const SizedBox(height: 10),
          if (titre != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 2),
              child: Text(titre!, textAlign: TextAlign.center, style: style(18, 620, c.encre)),
            ),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 260),
            child: Text(texte, textAlign: TextAlign.center, style: style(16, 400, c.gris).copyWith(height: 1.4)),
          ),
        ],
      ),
    );
  }
}

/// Redit ce qui part, et d'où, avant un geste qui ne se rattrape pas.
Future<bool> confirmeEffacer(
  BuildContext context, {
  required String titre,
  required String icone,
  required String quoi,
  required String ou,
  required String oui,
}) async =>
    await feuille<bool>(
      context,
      titre: titre,
      contenu: (f) => Column(
        spacing: 20,
        children: [
          EnImage(icone, titre: quoi, texte: ou),
          Row(
            spacing: 10,
            children: [
              Expanded(
                child: Gros('Annuler', petit: true, genre: Genre.doux, onTap: () => Navigator.of(f).pop(false)),
              ),
              Expanded(
                child: Gros(oui, petit: true, genre: Genre.danger, onTap: () => Navigator.of(f).pop(true)),
              ),
            ],
          ),
        ],
      ),
    ) ??
    false;

/// Où effacer : chez soi, ou partout. Sans [partout], la ligne se voit mais ne se prend pas.
class OuEffacer extends StatelessWidget {
  const OuEffacer({
    super.key,
    required this.groupe,
    this.seul = false,
    required this.ici,
    required this.ailleurs,
    required this.onIci,
    required this.onPartout,
  });
  final bool groupe;

  /// Personne en face : rien à effacer ailleurs.
  final bool seul;
  final String ici, ailleurs;
  final VoidCallback onIci;
  final VoidCallback? onPartout;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    Widget ligne(String icone, String titre, String sous, VoidCallback? f) => Opacity(
      opacity: f == null ? .45 : 1,
      child: Touche(
        onTap: f,
        retrait: .985,
        child: Container(
          constraints: const BoxConstraints(minHeight: 68),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          child: Row(
            spacing: 14,
            children: [
              SizedBox(width: 34, child: Duo(icone, taille: 32, couleur: c.action)),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(titre, style: style(17, 600, c.encre).copyWith(height: 1.3)),
                    if (sous.isNotEmpty) Text(sous, style: style(14, 400, c.gris).copyWith(height: 1.3)),
                  ],
                ),
              ),
              Ic('caret-right', taille: 16, couleur: c.gris),
            ],
          ),
        ),
      ),
    );
    return Container(
      decoration: BoxDecoration(
        color: c.nuit || c.fond == c.fondListe ? c.creux : c.carte,
        borderRadius: BorderRadius.circular(24),
      ),
      clipBehavior: Clip.antiAlias,
      child: Lignes([
        ligne('user', 'Pour moi', ici, onIci),
        if (!seul) ligne('users', groupe ? 'Pour tous' : 'Pour les deux', ailleurs, onPartout),
      ], gauche: 64),
    );
  }
}

/// Nettoyer : tout le contenu part, la discussion reste, vide. Supprimer : pareil, et elle quitte aussi la liste.
Future<void> effaceDiscussion(BuildContext context, Discussion d, {required bool supprime}) async {
  final s = Donnees.lis(context);
  final partout = d.notes
      ? false
      : await feuille<bool>(
          context,
          titre: '${supprime ? 'Supprimer' : 'Nettoyer'} la discussion',
          contenu: (f) => OuEffacer(
            groupe: d.groupe,
            ici: d.groupe ? 'Le groupe garde la sienne' : '${d.nom} garde la sienne',
            ailleurs: d.groupe ? 'Messages envoyés, chez chacun' : "Tout s'efface aussi chez ${d.nom}",
            onIci: () => Navigator.of(f).pop(false),
            onPartout: () => Navigator.of(f).pop(true),
          ),
        );
  if (partout == null || !context.mounted) return;
  final oui = await confirmeEffacer(
    context,
    titre: supprime
        ? 'Supprimer la discussion\u202F?'
        : d.notes
        ? 'Nettoyer les notes\u202F?'
        : 'Tout effacer\u202F?',
    icone: supprime ? 'trash' : 'broom',
    quoi: d.nom,
    ou: d.notes
        ? 'Sur ce téléphone'
        : !partout
        ? 'Sur ce téléphone seulement'
        : d.groupe
        ? 'Ici, et les messages envoyés chez tous les membres'
        : 'Ici et chez ${d.nom}',
    oui: supprime ? 'Supprimer' : 'Effacer',
  );
  if (!oui) return;
  partout || d.notes ? s.videDiscussion(d.id) : s.nettoieIci(d.id);
  if (supprime) s.supprimeDiscussion(d.id);
}

/// Plusieurs d'un coup, sur ce téléphone seulement : pour ne pas vider par erreur celui de plusieurs personnes.
Future<bool> supprimeDiscussions(BuildContext context, List<Discussion> l) async {
  final s = Donnees.lis(context), n = l.length;
  final oui = await confirmeEffacer(
    context,
    titre: 'Supprimer ${n > 1 ? '$n discussions' : 'la discussion'}\u202F?',
    icone: 'trash',
    quoi: n > 2
        ? '${l[0].nom}, ${l[1].nom} et ${n - 2} autre${n > 3 ? 's' : ''}'
        : [for (final d in l) d.nom].join(' et '),
    ou: 'Sur ce téléphone seulement',
    oui: 'Supprimer',
  );
  if (!oui) return false;
  for (final d in l) {
    s.supprimeDiscussion(d.id);
  }
  if (context.mounted) dit(context, n > 1 ? '$n discussions supprimées' : 'Discussion supprimée', icone: 'trash');
  return true;
}

/// Plusieurs appels d'un coup ; leurs enregistrements partent avec eux, et se comptent.
Future<bool> supprimeAppels(BuildContext context, List<Appel> l) async {
  final s = Donnees.lis(context), n = l.length, e = l.where((a) => a.enregistrement != null).length;
  final nombre = '$n appel${n > 1 ? 's' : ''}';
  final oui = await confirmeEffacer(
    context,
    titre: 'Supprimer ${n > 1 ? nombre : 'cet appel'}\u202F?',
    icone: 'trash',
    quoi: '$nombre${e > 0 ? ', $e enregistré${e > 1 ? 's' : ''}' : ''}',
    ou: 'Sur ce téléphone seulement',
    oui: 'Supprimer',
  );
  if (oui) s.effaceAppels({for (final a in l) a.id});
  return oui;
}
