import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/categorie.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'barre_choix.dart';
import 'categories.dart';
import 'conversation.dart';
import 'effacer.dart';
import 'ligne_discussion.dart';
import 'liste_discussions.dart';
import 'nouveau.dart';

class EcranDiscussions extends StatefulWidget {
  const EcranDiscussions({super.key, this.choisit = false, required this.onFini});

  /// Plusieurs discussions se choisissent, pour les archiver ou les supprimer ensemble.
  final bool choisit;
  final VoidCallback onFini;

  @override
  State<EcranDiscussions> createState() => _EcranDiscussionsState();
}

class _EcranDiscussionsState extends State<EcranDiscussions> {
  final _cherche = TextEditingController(), _ouverte = ValueNotifier<String?>(null);

  /// 0 : toutes ; sinon le rang de la catégorie, plus un.
  var _rang = 0;
  List<Categorie>? _avant;
  final _choisies = <String>{};

  @override
  void didUpdateWidget(EcranDiscussions o) {
    super.didUpdateWidget(o);
    if (widget.choisit != o.choisit) _choisies.clear();
  }

  void _archive(List<Discussion> l) {
    final s = Donnees.lis(context), n = l.length;
    void toutes(bool oui) {
      for (final d in l) {
        s.archive(d.id, oui);
      }
    }

    toutes(true);
    widget.onFini();
    dit(
      context,
      n > 1 ? '$n discussions archivées' : 'Discussion archivée',
      icone: 'archive',
      annule: () => toutes(false),
    );
  }

  Widget _barre(List<Discussion> liste) {
    final s = Donnees.lis(context),
        l = [
          for (final d in liste)
            if (_choisies.contains(d.id)) d,
        ];
    return BarreChoix(
      l.isEmpty ? 'Choisir' : '${l.length} choisie${l.length > 1 ? 's' : ''}',
      onFini: widget.onFini,
      gestes: [
        if (s.sait(Fonction.archives)) GesteChoix('archive', 'Archiver', l.isEmpty ? null : () => _archive(l)),
        if (s.sait(Fonction.suppression))
          GesteChoix(
            'trash',
            'Supprimer',
            danger: true,
            l.isEmpty
                ? null
                : () async {
                    if (await supprimeDiscussions(context, l)) widget.onFini();
                  },
          ),
      ],
    );
  }

  @override
  void dispose() {
    _cherche.dispose();
    _ouverte.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), cats = s.categories, mot = nu(_cherche.text.trim());
    if (_avant != null && !identical(_avant, cats)) _rang = suisCategorie(_avant!, cats, _rang);
    _avant = cats;
    final liste = [
      for (final d in s.discussions)
        if ((_rang == 0 || cats[_rang - 1].contient(d)) && (mot.isEmpty || nu(d.nom).contains(mot))) d,
    ];
    final cachees = s.cachees, archivees = s.archivees;
    final choisit = widget.choisit, neuves = s.discussion(Discussion.idNotes)?.nonLus ?? 0;
    final page = PageTitre(
      titre: 'Discussions',
      muet: true,
      sous: Endormi(
        choisit,
        Column(
          children: [
            Recherche(
              texte: _cherche,
              marge: 20,
              indice: 'Rechercher',
              fins: [
                if (s.sait(Fonction.notes))
                  Stack(
                    clipBehavior: Clip.none,
                    children: [
                      Rond(
                        'notebook',
                        nom:
                            'Mes notes, pour moi seul${neuves > 0 ? ', $neuves nouvelle${neuves > 1 ? 's' : ''}' : ''}',
                        onTap: () => ouvreDiscussion(context, Discussion.idNotes),
                        glace: Glace.vitre,
                        lisse: true,
                        couleur: c.gris,
                      ),
                      if (neuves > 0) Positioned(right: -2, top: -2, child: IgnorePointer(child: Nombre(neuves))),
                    ],
                  ),
              ],
              onChanged: (_) => setState(() {}),
              onValide: (t) async {
                await s.montreCachees(t.trim());
                if (mounted && s.cachees.isNotEmpty) setState(_cherche.clear);
              },
            ),
            BarreCategories(
              categories: cats,
              choisie: _rang,
              nonLus: (i) => s.discussions.where(cats[i].contient).fold(0, (n, d) => n + d.nonLus),
              onChoix: (i) => setState(() => _rang = i),
            ),
          ],
        ),
      ),
      plus: choisit ? null : Plus('plus', nom: 'Nouvelle discussion', onTap: () => nouvelleDiscussion(context)),
      enfants: [
        if (cachees.isNotEmpty && !choisit) _Cachees(cachees, _ouverte),
        if (!choisit && _rang == 0 && mot.isEmpty && archivees.isNotEmpty) LigneArchivees(archivees),
        if (liste.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 48, 32, 0),
            child: Text(
              mot.isNotEmpty
                  ? 'Aucun résultat'
                  : _rang > 0
                  ? 'Cette catégorie est vide'
                  : 'Aucune discussion',
              textAlign: TextAlign.center,
              style: style(16, 400, c.gris),
            ),
          ),
        if (choisit)
          for (final (i, d) in liste.indexed)
            LigneDiscussion(
              d,
              key: ValueKey(d.id),
              moi: s.moi.id,
              maintenant: s.maintenant,
              filet: i > 0 && liste[i - 1].nonLus == 0,
              coche: _choisies.contains(d.id),
              onTap: () => setState(() => _choisies.remove(d.id) || _choisies.add(d.id)),
            )
        else
          ...lignesDiscussions(liste, _ouverte),
      ],
    );
    return PopScope(
      canPop: !choisit,
      onPopInvokedWithResult: (sorti, _) => sorti ? null : widget.onFini(),
      child: Stack(
        children: [
          page,
          if (choisit) Positioned(left: 4, right: 4, bottom: margeBas(context), child: _barre(liste)),
        ],
      ),
    );
  }
}

/// Les discussions cachées, une fois le code donné : un bloc à part, qu'on referme d'un toucher.
class _Cachees extends StatelessWidget {
  const _Cachees(this.l, this.ouverte);
  final List<Discussion> l;
  final ValueNotifier<String?> ouverte;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      margin: const EdgeInsets.fromLTRB(8, 0, 8, 14),
      decoration: BoxDecoration(
        color: melange(c.action, c.fond, .07),
        borderRadius: BorderRadius.circular(26),
        border: Border.all(color: melange(c.action, c.fond, .16), width: 1.5),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 8, 8, 2),
            child: Row(
              children: [
                Duo('eye-slash', taille: 26, couleur: c.action),
                const SizedBox(width: 10),
                Expanded(
                  child: Semantics(header: true, child: Text('Discussions cachées', style: style(16, 620, c.encre))),
                ),
                Touche(
                  onTap: Donnees.lis(context).recache,
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 44),
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    alignment: Alignment.center,
                    child: Text('Masquer', style: style(15, 600, c.action)),
                  ),
                ),
              ],
            ),
          ),
          ...lignesDiscussions(l, ouverte),
          const SizedBox(height: 4),
        ],
      ),
    );
  }
}

/// Les catégories : un logo en couleur, la choisie en est remplie. Toutes se voient : si la place manque, le nom de la
/// choisie s'efface. Toucher « Tous » déjà choisi ouvre leur gestion.
class BarreCategories extends StatelessWidget {
  const BarreCategories({
    super.key,
    required this.categories,
    required this.choisie,
    required this.nonLus,
    required this.onChoix,
  });
  final List<Categorie> categories;
  final int choisie;
  final int Function(int) nonLus;
  final ValueChanged<int> onChoix;

  @override
  Widget build(BuildContext context) {
    final l = categories;
    return Padding(
      padding: const EdgeInsets.only(left: 20, top: 2, right: 14),
      child: LayoutBuilder(
        builder: (context, b) {
          double large(String t) => (TextPainter(
            text: TextSpan(text: t, style: DefaultTextStyle.of(context).style.merge(style(choisie > 0 ? 16 : 15, 600))),
            textDirection: TextDirection.ltr,
            textScaler: MediaQuery.textScalerOf(context),
          )..layout()).width;
          final petit = b.maxWidth < 320;
          final pris = large('Tous') + 39 + l.length * (40 + 6) + 10;
          final serre = pris + (choisie == 0 ? 0 : large(l[choisie - 1].nom) + 19) > b.maxWidth;
          Widget puce(int i) => _Puce(
            i == 0 ? null : l[i - 1],
            choisie: i == choisie,
            serre: serre,
            petit: petit,
            nonLus: i == 0 ? 0 : nonLus(i - 1),
            onTap: () async {
              if (i > 0 || choisie > 0) return onChoix(i);
              final k = await choisisCategorie(context);
              if (k != null) onChoix(k);
            },
            onTient: i == 0 ? null : () => regleCategorie(context, i - 1),
          );
          return Row(
            children: [
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 7),
                  child: Row(
                    spacing: serre ? (petit ? 4 : 5) : 6,
                    children: [
                      puce(0),
                      for (var i = 1; i <= l.length; i++)
                        if (serre)
                          Flexible(
                            flex: i == choisie ? 6 : 5,
                            child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 48), child: puce(i)),
                          )
                        else
                          puce(i),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Une catégorie de la barre ; sans elle, toutes.
class _Puce extends StatelessWidget {
  const _Puce(
    this.k, {
    required this.choisie,
    required this.serre,
    required this.petit,
    required this.nonLus,
    required this.onTap,
    required this.onTient,
  });
  final Categorie? k;
  final bool choisie, serre, petit;
  final int nonLus;
  final VoidCallback onTap;
  final VoidCallback? onTient;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), nom = k?.nom ?? 'Tous';
    final t = k == null ? null : tonsCategorie(k!.teinte, nuit: c.nuit);
    final ton = t?.plein ?? c.action, sur = t?.sur ?? c.sur, seule = serre && k != null;
    final tous = k == null, haut = tous ? 36.0 : (serre && petit ? 30.0 : (choisie ? 42.0 : 36.0));
    return Touche(
      nom: k == null && choisie
          ? 'Tous. Toucher pour gérer les catégories'
          : '$nom${nonLus > 0 ? ', $nonLus non lu${nonLus > 1 ? 's' : ''}' : ''}',
      choisi: choisie,
      onTap: onTap,
      onLongPress: onTient,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          if (!choisie)
            Positioned.fill(
              child: Padding(
                padding: EdgeInsets.symmetric(vertical: (42 - haut) / 2),
                child: const Verre(rayon: 21, glace: Glace.vitre, lisse: true, child: SizedBox.expand()),
              ),
            ),
          AnimatedContainer(
            duration: t2,
            curve: vite,
            height: haut,
            constraints: BoxConstraints(minWidth: seule ? 0 : 40),
            margin: EdgeInsets.symmetric(horizontal: choisie && !tous ? (serre ? 3 : 5) : 0, vertical: (42 - haut) / 2),
            padding: switch (k) {
              _ when seule => EdgeInsets.zero,
              null => const EdgeInsets.only(left: 13, right: 9),
              _ => EdgeInsets.only(left: choisie ? 12 : 10, right: choisie ? 16 : 10),
            },
            decoration: BoxDecoration(
              color: !choisie ? ton.withValues(alpha: 0) : (tous ? melange(ton, c.fondListe, .13) : ton),
              borderRadius: BorderRadius.circular(21),
              boxShadow: choisie
                  ? [
                      BoxShadow(color: melange(ton, c.fondListe, tous ? .55 : .62), spreadRadius: tous ? 3.5 : 4.5),
                      BoxShadow(color: c.fondListe, spreadRadius: tous ? 2 : 2.5),
                    ]
                  : null,
            ),
            child: Row(
              mainAxisSize: seule ? MainAxisSize.max : MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (k != null)
                  Ic(k!.dessin, taille: serre && petit ? 18 : (choisie ? 23 : 20), couleur: choisie ? sur : ton),
                if (choisie && k != null && !serre) const SizedBox(width: 8),
                if (tous || choisie && !serre)
                  Text(
                    nom,
                    style: style(tous ? 15 : 16, 600, tous ? (choisie ? ton : c.gris) : sur).copyWith(height: 1.2),
                  ),
                if (tous)
                  Padding(
                    padding: const EdgeInsets.only(left: 3),
                    child: Ic('caret-down', taille: 14, couleur: choisie ? ton : c.gris),
                  ),
              ],
            ),
          ),
          if (nonLus > 0 && !choisie)
            Positioned(
              right: -6,
              top: -4,
              child: DecoratedBox(
                decoration: BoxDecoration(color: c.fond, borderRadius: BorderRadius.circular(11)),
                child: Padding(
                  padding: const EdgeInsets.all(2),
                  child: Nombre(nonLus, fond: ton, encre: sur),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
