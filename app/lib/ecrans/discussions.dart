import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/categorie.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'barre_choix.dart';
import 'carte.dart' show enumere;
import 'categories.dart';
import 'conversation.dart';
import 'demandes.dart';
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
    final choisit = widget.choisit;
    final page = PageTitre(
      titre: 'Discussions',
      sous: _Endormi(
        choisit,
        Column(
          children: [
            const SizedBox(height: 4),
            Recherche(
              texte: _cherche,
              indice: 'Rechercher',
              fin: s.sait(Fonction.notes)
                  ? Rond(
                      'notebook',
                      nom: 'Mes notes, pour moi seul',
                      onTap: () => ouvreDiscussion(context, Discussion.idNotes),
                      fond: c.creux,
                      couleur: c.gris,
                      verre: false,
                    )
                  : null,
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
        if (!choisit && _rang == 0 && mot.isEmpty && s.demandes.isNotEmpty) _RangeeDemandes(s.demandes),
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

/// La recherche et les catégories restent à leur place, mais ne répondent plus.
class _Endormi extends StatelessWidget {
  const _Endormi(this.oui, this.child);
  final bool oui;
  final Widget child;

  @override
  Widget build(BuildContext context) => IgnorePointer(
    ignoring: oui,
    child: ExcludeSemantics(
      excluding: oui,
      child: AnimatedOpacity(duration: t2, opacity: oui ? .35 : 1, child: child),
    ),
  );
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

/// Les demandes en attente, en tête de liste : les visages et les noms.
class _RangeeDemandes extends StatelessWidget {
  const _RangeeDemandes(this.demandes);
  final List<Demande> demandes;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), n = demandes.length, vues = demandes.take(2).toList();
    final noms = [for (final d in demandes) d.groupe?.nom ?? d.personne.nom];
    final qui = enumere(n > 2 ? [...noms.take(2), '${n - 2} autre${n > 3 ? 's' : ''}'] : noms);
    final fond = melange(c.action, c.carte, .11), titre = '$n demande${n > 1 ? 's' : ''}';
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
      child: Touche(
        nom: '$titre, $qui',
        retrait: .985,
        onTap: () => va(context, (_) => const EcranDemandes()),
        child: Container(
          constraints: const BoxConstraints(minHeight: 58),
          padding: const EdgeInsets.fromLTRB(10, 8, 14, 8),
          decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(22)),
          child: Row(
            spacing: 12,
            children: [
              SizedBox(
                width: 42 + 26.0 * (vues.length - 1),
                height: 42,
                child: Stack(
                  children: [
                    for (final (i, d) in vues.indexed)
                      Positioned(
                        left: 26.0 * i,
                        child: Container(
                          padding: const EdgeInsets.all(2),
                          decoration: BoxDecoration(color: c.carte, shape: BoxShape.circle),
                          child: Avatar(d.personne, taille: 38, rond: true, bouclier: false),
                        ),
                      ),
                  ],
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(titre, style: style(16, 640, c.action).copyWith(height: 1.3)),
                    Text(
                      qui,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: style(14.5, 400, c.gris).copyWith(height: 1.3),
                    ),
                  ],
                ),
              ),
              Ic('caret-right', taille: 18, couleur: c.action),
            ],
          ),
        ),
      ),
    );
  }
}

/// Les catégories : grises au repos, la choisie prend sa couleur. Toutes se voient : si la place manque, le nom de la
/// choisie s'efface.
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
    final c = Th.of(context), l = categories;
    return Padding(
      padding: const EdgeInsets.only(left: 16, top: 2, right: 14),
      child: LayoutBuilder(
        builder: (context, b) {
          double large(String t) => (TextPainter(
            text: TextSpan(
              text: t,
              style: DefaultTextStyle.of(context).style.merge(style(choisie > 0 ? 16 : 14.5, 600)),
            ),
            textDirection: TextDirection.ltr,
            textScaler: MediaQuery.textScalerOf(context),
          )..layout()).width;
          final petit = b.maxWidth < 320;
          final pris = 36 + 6 + 12 + large('Tous') + 32 + l.length * (40 + 6) + 10;
          final serre = pris + (choisie == 0 ? 0 : large(l[choisie - 1].nom) + 19) > b.maxWidth;
          Widget puce(int i) => _Puce(
            i == 0 ? null : l[i - 1],
            choisie: i == choisie,
            serre: serre,
            petit: petit,
            nonLus: i == 0 ? 0 : nonLus(i - 1),
            onTap: () => onChoix(i),
          );
          return Row(
            children: [
              Touche(
                nom: 'Toutes les catégories',
                onTap: () async {
                  final i = await choisisCategorie(context, choisie);
                  if (i != null) onChoix(i);
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Container(
                    width: serre && petit ? 30 : 36,
                    height: 36,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: c.creux, shape: BoxShape.circle),
                    child: Ic('squares-four', taille: serre && petit ? 18 : 21, couleur: c.gris),
                  ),
                ),
              ),
              const SizedBox(width: 6),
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
  });
  final Categorie? k;
  final bool choisie, serre, petit;
  final int nonLus;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), nom = k?.nom ?? 'Tous';
    final t = k == null ? null : tonsCategorie(k!.teinte, nuit: c.nuit);
    final ton = t?.plein ?? c.action, sur = t?.sur ?? c.sur, seule = serre && k != null;
    final haut = serre && petit ? (k == null ? 34.0 : 30.0) : (choisie ? 42.0 : 36.0);
    return Touche(
      nom: '$nom${nonLus > 0 ? ', $nonLus non lu${nonLus > 1 ? 's' : ''}' : ''}',
      choisi: choisie,
      onTap: onTap,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          AnimatedContainer(
            duration: t2,
            curve: vite,
            height: haut,
            constraints: BoxConstraints(minWidth: seule ? 0 : 40),
            margin: EdgeInsets.symmetric(horizontal: choisie ? (serre ? 3 : 5) : 0, vertical: (42 - haut) / 2),
            padding: switch (k) {
              _ when seule => EdgeInsets.zero,
              null => EdgeInsets.symmetric(horizontal: serre ? (petit ? 9 : 11) : (choisie ? 16 : 13)),
              _ => EdgeInsets.only(left: choisie ? 12 : 10, right: choisie ? 16 : 10),
            },
            decoration: BoxDecoration(
              color: choisie ? ton : c.creux,
              borderRadius: BorderRadius.circular(21),
              boxShadow: choisie
                  ? [
                      BoxShadow(color: melange(ton, c.fond, .62), spreadRadius: 4.5),
                      BoxShadow(color: c.fond, spreadRadius: 2.5),
                    ]
                  : null,
            ),
            child: Row(
              mainAxisSize: seule ? MainAxisSize.max : MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (k != null)
                  Ic(k!.dessin, taille: serre && petit ? 18 : (choisie ? 23 : 20), couleur: choisie ? sur : c.gris),
                if (choisie && k != null && !serre) const SizedBox(width: 8),
                if (k == null || choisie && !serre)
                  Text(nom, style: style(choisie ? 16 : 14.5, 600, choisie ? sur : c.gris).copyWith(height: 1.2)),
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
