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
      tout: () => setState(() {
        final toutes = l.length == liste.length;
        _choisies.clear();
        if (!toutes) _choisies.addAll(liste.map((d) => d.id));
      }),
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
      droite: choisit || s.demandes.isEmpty ? null : _PileDemandes(s.demandes),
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

/// Les demandes en attente : trois photos au plus, et leur nombre.
class _PileDemandes extends StatelessWidget {
  const _PileDemandes(this.demandes);
  final List<Demande> demandes;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), n = demandes.length, vues = demandes.take(3).toList();
    return Touche(
      nom: n > 1 ? '$n demandes reçues' : 'Une demande reçue',
      onTap: () => va(context, (_) => const EcranDemandes()),
      child: Verre(
        rayon: 24,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(8, 8, 14, 8),
          child: Row(
            children: [
              SizedBox(
                width: 32 + 21.0 * (vues.length - 1),
                height: 32,
                child: Stack(
                  children: [
                    for (final (i, d) in vues.indexed)
                      Positioned(left: 21.0 * i, child: Avatar(d.personne, taille: 32, rond: true, bouclier: false)),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Text('$n', style: style(16, 700, c.encre)),
            ],
          ),
        ),
      ),
    );
  }
}

/// Les catégories : grises au repos, la choisie prend sa couleur. Elles glissent ; un non lu hors de vue s'annonce au bord.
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
  final int Function(int) nonLus;
  final ValueChanged<int> onChoix;

  @override
  State<BarreCategories> createState() => _BarreCategoriesState();
}

class _BarreCategoriesState extends State<BarreCategories> {
  final _defile = ScrollController(), _cles = <int, GlobalKey>{};
  var _loin = (gauche: 0, droite: 0);

  @override
  void initState() {
    super.initState();
    _defile.addListener(_mesure);
  }

  @override
  void dispose() {
    _defile.dispose();
    super.dispose();
  }

  void _mesure() {
    if (!mounted || !_defile.hasClients) return;
    final cadre = _defile.position.context.storageContext.findRenderObject()! as RenderBox;
    var g = 0, d = 0;
    for (var i = 1; i <= widget.categories.length; i++) {
      final b = _cles[i]?.currentContext?.findRenderObject() as RenderBox?;
      if (i == widget.choisie || b == null || !b.hasSize) continue;
      final x = b.localToGlobal(Offset.zero, ancestor: cadre).dx;
      if (x < 0) g += widget.nonLus(i - 1);
      if (x + b.size.width > cadre.size.width) d += widget.nonLus(i - 1);
    }
    if (_loin != (gauche: g, droite: d)) setState(() => _loin = (gauche: g, droite: d));
  }

  void _montre(int i) {
    final x = _cles[i]?.currentContext;
    if (x != null) Scrollable.ensureVisible(x, alignment: .5, duration: t3, curve: vite);
  }

  void _choisis(int i) {
    widget.onChoix(i);
    WidgetsBinding.instance.addPostFrameCallback((_) => _montre(i));
  }

  Widget _bord(int n, {required bool droite}) {
    final c = Th.of(context), p = _defile.position;
    return Touche(
      nom: '$n non lu${n > 1 ? 's' : ''} plus loin',
      onTap: () => _defile.animateTo(droite ? p.maxScrollExtent : 0, duration: t3, curve: vite),
      child: Container(
        height: 32,
        margin: EdgeInsets.only(left: droite ? 0 : 2, right: droite ? 14 : 0),
        padding: const EdgeInsets.symmetric(horizontal: 7),
        decoration: BoxDecoration(color: c.action, borderRadius: BorderRadius.circular(16)),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 2,
          children: [
            if (!droite) Ic('caret-left', taille: 14, couleur: c.sur),
            Text('${n.clamp(0, 99)}', textScaler: TextScaler.noScaling, style: style(12.5, 700, c.sur)),
            if (droite) Ic('caret-right', taille: 14, couleur: c.sur),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), l = widget.categories, gauche = _loin.gauche, droite = _loin.droite;
    WidgetsBinding.instance.addPostFrameCallback((_) => _mesure());
    return Padding(
      padding: const EdgeInsets.only(left: 16, top: 2),
      child: Row(
        children: [
          Touche(
            nom: 'Toutes les catégories',
            onTap: () async {
              final i = await choisisCategorie(context, widget.choisie);
              if (i != null) _choisis(i);
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Container(
                width: 36,
                height: 36,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: c.creux, shape: BoxShape.circle),
                child: Ic('squares-four', taille: 21, couleur: c.gris),
              ),
            ),
          ),
          Expanded(
            child: Stack(
              alignment: Alignment.centerLeft,
              children: [
                ShaderMask(
                  blendMode: BlendMode.dstIn,
                  shaderCallback: (r) => LinearGradient(
                    colors: const [Color(0x00000000), Color(0xFF000000), Color(0xFF000000), Color(0x00000000)],
                    stops: [
                      gauche > 0 ? 36 / r.width : 0,
                      (gauche > 0 ? 52 : 6) / r.width,
                      1 - (droite > 0 ? 74 : 14) / r.width,
                      1 - (droite > 0 ? 54 : 0) / r.width,
                    ],
                  ).createShader(r),
                  child: SingleChildScrollView(
                    controller: _defile,
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.fromLTRB(6, 7, 14, 7),
                    child: Row(
                      spacing: 6,
                      children: [
                        for (var i = 0; i <= l.length; i++)
                          _Puce(
                            key: _cles[i] ??= GlobalKey(),
                            i == 0 ? null : l[i - 1],
                            choisie: i == widget.choisie,
                            nonLus: i == 0 ? 0 : widget.nonLus(i - 1),
                            onTap: () => _choisis(i),
                          ),
                      ],
                    ),
                  ),
                ),
                if (gauche > 0) Align(alignment: Alignment.centerLeft, child: _bord(gauche, droite: false)),
                if (droite > 0) Align(alignment: Alignment.centerRight, child: _bord(droite, droite: true)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Une catégorie de la barre ; sans elle, toutes.
class _Puce extends StatelessWidget {
  const _Puce(this.k, {super.key, required this.choisie, required this.nonLus, required this.onTap});
  final Categorie? k;
  final bool choisie;
  final int nonLus;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), nom = k?.nom ?? 'Tous';
    final t = k == null ? null : tonsCategorie(k!.teinte, nuit: c.nuit);
    final ton = t?.plein ?? c.action, sur = t?.sur ?? c.sur;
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
            height: choisie ? 42 : 36,
            constraints: const BoxConstraints(minWidth: 40),
            margin: EdgeInsets.symmetric(horizontal: choisie ? 5 : 0, vertical: choisie ? 0 : 3),
            padding: EdgeInsets.only(
              left: k == null ? (choisie ? 16 : 13) : (choisie ? 12 : 10),
              right: k == null ? (choisie ? 16 : 13) : (choisie ? 16 : 10),
            ),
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
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (k != null) Ic(k!.dessin, taille: choisie ? 23 : 20, couleur: choisie ? sur : c.gris),
                if (choisie && k != null) const SizedBox(width: 8),
                if (choisie || k == null)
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
