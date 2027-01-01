import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'categories.dart';
import 'conversation.dart';
import 'demandes.dart';
import 'ligne_discussion.dart';
import 'menu_discussion.dart';
import 'nouveau.dart';

class EcranDiscussions extends StatefulWidget {
  const EcranDiscussions({super.key});
  @override
  State<EcranDiscussions> createState() => _EcranDiscussionsState();
}

class _EcranDiscussionsState extends State<EcranDiscussions> {
  final _cherche = TextEditingController(), _cles = <String, GlobalKey>{};

  /// 0 : toutes ; sinon le rang de la catégorie, plus un.
  var _rang = 0;
  List<Categorie>? _avant;

  @override
  void dispose() {
    _cherche.dispose();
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
    final cachees = s.cachees;
    Widget ligne(Discussion d, {required bool filet}) => LigneDiscussion(
      d,
      key: _cles[d.id] ??= GlobalKey(),
      moi: s.moi.id,
      maintenant: s.maintenant,
      filet: filet,
      onTap: () {
        s.recache();
        ouvreDiscussion(context, d.id);
      },
      onMenu: () => menuDiscussion(context, d, _cles[d.id]!),
    );
    Iterable<Widget> lignes(List<Discussion> l) =>
        l.indexed.map((x) => ligne(x.$2, filet: x.$1 > 0 && l[x.$1 - 1].nonLus == 0));
    return PageTitre(
      titre: 'Discussions',
      droite: s.demandes.isEmpty ? null : _PileDemandes(s.demandes),
      sous: Column(
        children: [
          const SizedBox(height: 4),
          Recherche(
            texte: _cherche,
            indice: 'Rechercher',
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
      plus: Plus('plus', nom: 'Nouvelle discussion', onTap: () => nouvelleDiscussion(context)),
      enfants: [
        if (cachees.isNotEmpty) ...[const _Entete('Cachées'), ...lignes(cachees), const _Entete('Toutes')],
        if (liste.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 48, 32, 0),
            child: Text(
              mot.isEmpty ? 'Aucune discussion ici.' : 'Aucun résultat.',
              textAlign: TextAlign.center,
              style: style(16, 400, c.gris),
            ),
          ),
        ...lignes(liste),
      ],
    );
  }
}

class _Entete extends StatelessWidget {
  const _Entete(this.titre);
  final String titre;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(32, 16, 32, 8),
    child: Semantics(header: true, child: Text(titre, style: style(14, 500, Th.of(context).gris))),
  );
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
                      Positioned(
                        left: 21.0 * i,
                        child: d.groupe != null
                            ? AvatarGroupe(d.groupe!.membres, taille: 32, rond: true)
                            : Avatar(d.personne, taille: 32, rond: true, bouclier: false),
                      ),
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

/// Les catégories : elles glissent ; un non lu qui ne se voit pas s'annonce au bord droit.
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
  var _loin = 0;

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
    var n = 0;
    for (var i = 1; i <= widget.categories.length; i++) {
      final b = _cles[i]?.currentContext?.findRenderObject() as RenderBox?;
      if (i == widget.choisie || b == null || !b.hasSize) continue;
      if (b.localToGlobal(Offset(b.size.width, 0), ancestor: cadre).dx > cadre.size.width + 4) {
        n += widget.nonLus(i - 1);
      }
    }
    if (n != _loin) setState(() => _loin = n);
  }

  void _montre(int i) {
    final x = _cles[i]?.currentContext;
    if (x != null) Scrollable.ensureVisible(x, alignment: .5, duration: t3, curve: vite);
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), l = widget.categories;
    WidgetsBinding.instance.addPostFrameCallback((_) => _mesure());
    Widget carre(String icone, String nom, VoidCallback onTap) => Touche(
      nom: nom,
      onTap: onTap,
      child: Container(
        width: 34,
        height: 34,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(17)),
        child: Ic(icone, taille: 21, couleur: c.action),
      ),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
      child: Row(
        children: [
          carre('squares-four', 'Toutes les catégories', () async {
            final i = await choisisCategorie(context, widget.choisie);
            if (i == null) return;
            widget.onChoix(i);
            WidgetsBinding.instance.addPostFrameCallback((_) => _montre(i));
          }),
          Expanded(
            child: Stack(
              alignment: Alignment.centerRight,
              children: [
                ShaderMask(
                  blendMode: BlendMode.dstIn,
                  shaderCallback: (r) => LinearGradient(
                    colors: const [Color(0x00000000), Color(0xFF000000), Color(0xFF000000), Color(0x00000000)],
                    stops: [0, 14 / r.width, 1 - (_loin > 0 ? 62 : 14) / r.width, 1 - (_loin > 0 ? 44 : 0) / r.width],
                  ).createShader(r),
                  child: SingleChildScrollView(
                    controller: _defile,
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    child: Row(
                      children: [
                        for (var i = 0; i <= l.length; i++)
                          Padding(
                            padding: EdgeInsets.only(right: i < l.length ? 8 : 0),
                            child: Filtre(
                              key: _cles[i] ??= GlobalKey(),
                              i == 0 ? 'Toutes' : l[i - 1].nom,
                              choisi: i == widget.choisie,
                              nombre: i == 0 ? 0 : widget.nonLus(i - 1),
                              annonce: true,
                              onTap: () {
                                widget.onChoix(i);
                                _montre(i);
                              },
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                if (_loin > 0)
                  Touche(
                    nom: '$_loin non lus plus loin',
                    onTap: () => _defile.animateTo(_defile.position.maxScrollExtent, duration: t3, curve: vite),
                    child: Container(
                      height: 32,
                      margin: const EdgeInsets.only(right: 8),
                      padding: const EdgeInsets.only(left: 9, right: 6),
                      decoration: BoxDecoration(
                        color: c.action,
                        borderRadius: BorderRadius.circular(16),
                        boxShadow: [BoxShadow(color: c.fondListe, spreadRadius: 4)],
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text('${_loin.clamp(0, 99)}', style: style(12.5, 700, c.sur)),
                          const SizedBox(width: 2),
                          Ic('caret-right', taille: 14, couleur: c.sur),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
          carre('notebook', 'Mes notes, pour moi seul', () {
            const id = Discussion.idNotes;
            Donnees.lis(context).discussion(id) == null ? aVenir(context) : ouvreDiscussion(context, id);
          }),
        ],
      ),
    );
  }
}
