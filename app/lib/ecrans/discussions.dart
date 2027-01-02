import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/barre.dart';
import '../commun/categorie.dart';
import '../commun/champ.dart' show nu;
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/session_finie.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'ajouter.dart';
import 'barre_choix.dart';
import 'categories.dart';
import 'clef.dart';
import 'compte_fini.dart';
import 'conversation.dart';
import 'demandes.dart';
import 'effacer.dart';
import 'ligne_discussion.dart';
import 'liste_discussions.dart';
import 'mon_compte.dart';
import 'nouveau.dart';

class EcranDiscussions extends StatefulWidget {
  const EcranDiscussions({super.key, this.choisit = false, required this.onChoisit, required this.onFini});

  /// Plusieurs discussions se choisissent, pour les archiver ou les supprimer ensemble.
  final bool choisit;
  final VoidCallback onChoisit, onFini;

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
    final range = s.sait(Fonction.archives) || s.sait(Fonction.suppression);
    final page = PageOnglet(
      titre: 'Discussions',
      endormi: choisit,
      onCompte: () => monCompte(
        context,
        choisir: range && s.discussions.isNotEmpty ? ('Sélectionner des conversations', widget.onChoisit) : null,
      ),
      cherche: (
        texte: _cherche,
        onChanged: (_) => setState(() {}),
        onValide: (t) async {
          await s.montreCachees(t.trim());
          if (mounted && s.cachees.isNotEmpty) setState(_cherche.clear);
        },
      ),
      gestes: [
        BoutonBarre('user-circle-plus', nom: 'Ajouter un contact', onTap: () => ajouteContact(context)),
        if (s.sait(Fonction.notes))
          BoutonBarre(
            'notebook',
            nom: 'Mes notes, pour moi seul${neuves > 0 ? ', du nouveau' : ''}',
            point: neuves > 0,
            onTap: () => ouvreDiscussion(context, Discussion.idNotes),
          ),
      ],
      filtres: BarreCategories(
        categories: cats,
        choisie: _rang,
        nonLus: [for (final k in cats) s.discussions.where(k.contient).fold(0, (n, d) => n + d.nonLus)],
        onChoix: (i) => setState(() => _rang = i),
      ),
      sous: Endormi(choisit, SessionFinie(reconnecte: () => _reconnecte(context))),
      plus: choisit ? null : Plus('plus', nom: 'Nouvelle discussion', onTap: () => nouvelleDiscussion(context)),
      enfants: [
        if (!choisit && _rang == 0 && mot.isEmpty)
          LigneDemandes(onTap: () => mesDemandes(context), marge: const EdgeInsets.fromLTRB(16, 0, 16, 12)),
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
          for (final d in liste)
            LigneDiscussion(
              d,
              key: ValueKey(d.id),
              moi: s.moi.id,
              maintenant: s.maintenant,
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

Future<void> _reconnecte(BuildContext context) async {
  final s = Donnees.lis(context), r = await s.entre();
  if (!context.mounted) return;
  switch (r) {
    case Connexion.code:
      await tapeCode(context);
    case Connexion.horsLigne:
      dit(context, 'Pas de réseau', icone: 'x');
    case Connexion.refusee:
      if (s.banni case final b?) return montreBanni(context, b);
      dit(context, 'Session non rouverte, à refaire', icone: 'x-circle');
    case Connexion.ouverte:
  }
}

/// Les catégories : une icône à sa couleur, la choisie en est remplie et dit son nom. Toucher « Tous » déjà choisi
/// ouvre leur gestion.
class BarreCategories extends StatefulWidget {
  const BarreCategories({
    super.key,
    required this.categories,
    required this.choisie,
    required this.nonLus,
    required this.onChoix,
  });
  final List<Categorie> categories;
  final int choisie;

  /// Par catégorie.
  final List<int> nonLus;
  final ValueChanged<int> onChoix;

  @override
  State<BarreCategories> createState() => _BarreCategoriesState();
}

class _BarreCategoriesState extends State<BarreCategories> {
  final _puces = <int, GlobalKey>{};

  @override
  void initState() {
    super.initState();
    _montre();
  }

  @override
  void didUpdateWidget(BarreCategories avant) {
    super.didUpdateWidget(avant);
    if (avant.choisie != widget.choisie) _montre();
  }

  /// La choisie vient tout entière à l'écran ; encore une fois quand elle a fini de grandir.
  void _montre() => WidgetsBinding.instance.addPostFrameCallback((_) async {
    for (final bord in const [
      ScrollPositionAlignmentPolicy.keepVisibleAtEnd,
      ScrollPositionAlignmentPolicy.keepVisibleAtStart,
    ]) {
      final x = _puces[widget.choisie]?.currentContext;
      if (x == null || !x.mounted) return;
      final d = MediaQuery.disableAnimationsOf(x) ? const Duration(milliseconds: 1) : t2, p = Scrollable.of(x).position;
      // La dernière garde sa marge.
      await (widget.choisie == widget.categories.length
          ? p.animateTo(p.maxScrollExtent, duration: d, curve: vite)
          : Scrollable.ensureVisible(x, alignmentPolicy: bord, duration: d, curve: vite));
    }
  });

  @override
  Widget build(BuildContext context) {
    final l = widget.categories, choisie = widget.choisie, etroit = MediaQuery.sizeOf(context).width <= 350;
    return Align(
      alignment: Alignment.centerLeft,
      heightFactor: 1,
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 9, 16, 0),
        clipBehavior: Clip.none,
        child: Row(
          spacing: etroit ? 9 : 11,
          children: [
            for (var i = 0; i <= l.length; i++)
              KeyedSubtree(
                key: _puces[i] ??= GlobalKey(),
                child: _Puce(
                  i == 0 ? null : l[i - 1],
                  choisie: i == choisie,
                  nonLus: i == 0 ? 0 : widget.nonLus[i - 1],
                  onTap: () async {
                    if (i > 0 || choisie > 0) return widget.onChoix(i);
                    final k = await choisisCategorie(context);
                    if (k != null) widget.onChoix(k);
                  },
                  onPose: i == choisie ? _montre : null,
                  onTient: i == 0 ? null : () => regleCategorie(context, i - 1),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Une catégorie de la barre ; sans elle, toutes.
class _Puce extends StatelessWidget {
  const _Puce(
    this.k, {
    required this.choisie,
    required this.nonLus,
    required this.onTap,
    required this.onTient,
    required this.onPose,
  });
  final Categorie? k;
  final bool choisie;
  final int nonLus;
  final VoidCallback onTap;
  final VoidCallback? onTient, onPose;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), nom = k?.nom ?? 'Tous';
    final t = k == null ? null : tonsCategorie(k!.teinte, nuit: c.nuit);
    final ton = t?.plein ?? c.action, sur = t?.sur ?? c.sur, mot = choisie || k == null;
    return Touche(
      nom: k == null && choisie
          ? 'Tous. Toucher pour gérer les catégories'
          : '$nom${nonLus > 0 ? ', $nonLus non lu${nonLus > 1 ? 's' : ''}' : ''}',
      choisi: choisie,
      onTap: onTap,
      onLongPress: onTient,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            if (!choisie)
              const Positioned.fill(
                child: Verre(rayon: 18, glace: Glace.vitre, lisse: true, child: SizedBox.expand()),
              ),
            AnimatedContainer(
              duration: t2,
              curve: vite,
              onEnd: onPose,
              constraints: const BoxConstraints(minWidth: 40, minHeight: 36),
              padding: EdgeInsets.symmetric(horizontal: mot ? 14 : 8, vertical: 4),
              decoration: BoxDecoration(
                color: ton.withValues(alpha: choisie ? 1 : 0),
                borderRadius: BorderRadius.circular(18),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                mainAxisAlignment: MainAxisAlignment.center,
                spacing: 7,
                children: [
                  if (k != null) Ic(k!.dessin, taille: 20, couleur: choisie ? sur : ton),
                  if (mot) Text(nom, style: style(14.5, 600, choisie ? sur : c.encre).copyWith(height: 1.2)),
                ],
              ),
            ),
            if (nonLus > 0 && !choisie)
              Positioned(
                left: 29,
                top: -6,
                child: Nombre(nonLus, fond: ton, encre: sur, haut: 17, corps: 10.5),
              ),
          ],
        ),
      ),
    );
  }
}
