import 'package:flutter/gestures.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/feuille.dart';
import '../commun/gens.dart';
import '../commun/tirer.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';

/// Le rang de la catégorie regardée, quand la liste change sous elle ; 0 si elle n'y est plus.
int suisCategorie(List<Categorie> avant, List<Categorie> l, int rang) {
  // Celle qui vient d'être créée n'était pas dans la liste d'avant.
  if (rang == 0 || rang > avant.length) return rang;
  final i = l.indexOf(avant[rang - 1]);
  if (i >= 0) return i + 1;
  // Modifiée sur place.
  return rang <= l.length && !avant.contains(l[rang - 1]) ? rang : 0;
}

/// Toutes les catégories, les huit comprises. Rend le rang choisi (0 : toutes), ou rien.
Future<int?> choisisCategorie(BuildContext context, int choisie) => feuille<int>(
  context,
  titre: 'Catégories',
  info: 'Maintenir une catégorie pour la déplacer. La glisser sur le côté pour la supprimer : les discussions restent.',
  suite: Builder(
    builder: (x) =>
        Text('${Donnees.of(x).categories.length} sur ${Categorie.max}', style: style(14, 500, Th.of(x).gris, .1)),
  ),
  contenu: (_) => _Liste(choisie),
);

class _Liste extends StatefulWidget {
  const _Liste(this.choisie);
  final int choisie;

  @override
  State<_Liste> createState() => _ListeState();
}

class _ListeState extends State<_Liste> {
  var _modifie = false;
  late var _choisie = widget.choisie;
  List<Categorie>? _avant;

  /// La rangée tenue : son rang, sa hauteur, et de combien le doigt l'a déplacée.
  int? _tenue;
  var _haut = 0.0, _dy = 0.0;

  Future<void> _ouvre([int? rang]) async {
    final nouvelle = await _regleCategorie(context, rang);
    if (nouvelle != null && mounted) Navigator.of(context).pop(nouvelle);
  }

  int _vise(int n) => (_tenue! + (_dy / _haut).round()).clamp(0, n - 1);

  void _bouge(int i, int z) {
    final s = Donnees.lis(context), l = [...s.categories];
    if (i == z || z < 0 || z >= l.length) return;
    l.insert(z, l.removeAt(i));
    s.rangeCategories(l);
  }

  void _prend(BuildContext rangee, int i) {
    HapticFeedback.mediumImpact();
    setState(() {
      _tenue = i;
      _haut = rangee.size!.height;
      _dy = 0;
    });
  }

  void _tire(double dy, int n) {
    if (_tenue == null) return;
    setState(() => _dy = dy.clamp(-_tenue! * _haut - 10, (n - 1 - _tenue!) * _haut + 10));
  }

  void _lache(int n) {
    final i = _tenue;
    if (i == null) return;
    final z = _vise(n);
    setState(() => _tenue = null);
    _bouge(i, z);
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), l = s.categories, n = l.length;
    if (_avant != null && !identical(_avant, l)) _choisie = suisCategorie(_avant!, l, _choisie);
    _avant = l;
    Widget rangee(int i) {
      final (:contacts, :groupes, :nonLus) = _dedans(s, i == 0 ? null : l[i - 1]);
      return _Rangee(
        i == 0 ? null : l[i - 1],
        contient: [
          if (contacts > 0) '$contacts contact${contacts > 1 ? 's' : ''}',
          if (groupes > 0) '$groupes groupe${groupes > 1 ? 's' : ''}',
        ].join(', '),
        nonLus: nonLus,
        choisie: i == _choisie,
        onTap: () => Navigator.of(context).pop(i),
      );
    }

    return Column(
      children: [
        _Case(choisie: _choisie == 0, child: rangee(0)),
        for (var i = 0; i < n; i++)
          Builder(
            key: ObjectKey(l[i]),
            builder: (x) {
              final tenue = _tenue == i;
              final place = _tenue == null || tenue
                  ? 0
                  : i > _tenue! && i <= _vise(n)
                  ? -1
                  : i < _tenue! && i >= _vise(n)
                  ? 1
                  : 0;
              final supprime = (
                icone: 'trash',
                nom: 'Supprimer',
                fond: c.danger,
                encre: c.nuit ? c.sur : const Color(0xFFFFFFFF),
                fait: () => _supprimeCategorie(context, i),
              );
              return RawGestureDetector(
                excludeFromSemantics: true,
                gestures: {
                  LongPressGestureRecognizer: GestureRecognizerFactoryWithHandlers<LongPressGestureRecognizer>(
                    () => LongPressGestureRecognizer(duration: const Duration(milliseconds: 380)),
                    (r) => r
                      ..onLongPressStart = ((_) => _prend(x, i))
                      ..onLongPressMoveUpdate = ((d) => _tire(d.localOffsetFromOrigin.dy, n))
                      ..onLongPressEnd = ((_) => _lache(n))
                      ..onLongPressCancel = () {},
                  ),
                },
                child: AnimatedContainer(
                  duration: tenue || _tenue == null ? Duration.zero : t2,
                  curve: vite,
                  transform: Matrix4.translationValues(0, tenue ? _dy : place * _haut, 0),
                  child: _Case(
                    choisie: _choisie == i + 1,
                    tenue: tenue,
                    enveloppe: (fond, e) =>
                        Tirer(fond: fond, rayon: 18, versDroite: supprime, versGauche: supprime, child: e),
                    child: Row(
                      children: [
                        Expanded(child: rangee(i + 1)),
                        if (_modifie) ...[
                          Touche(
                            nom: 'Modifier ${l[i].parts.$2}',
                            onTap: () => _ouvre(i),
                            child: SizedBox.square(
                              dimension: 44,
                              child: Center(child: Ic('pencil-simple', taille: 20, couleur: c.action)),
                            ),
                          ),
                          _Poignee(
                            'Déplacer ${l[i].parts.$2}',
                            onPrend: () => _prend(x, i),
                            onTire: (d) => _tire(_dy + d, n),
                            onLache: () => _lache(n),
                            monte: i > 0 ? () => _bouge(i, i - 1) : null,
                            descend: i + 1 < n ? () => _bouge(i, i + 1) : null,
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        const SizedBox(height: 12),
        Row(
          spacing: 10,
          children: [
            Expanded(child: Gros('Nouvelle', petit: true, onTap: n < Categorie.max ? _ouvre : null)),
            Expanded(
              child: Gros(
                _modifie ? 'Terminé' : 'Modifier',
                petit: true,
                genre: Genre.doux,
                onTap: () => setState(() => _modifie = !_modifie),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

({int contacts, int groupes, int nonLus}) _dedans(Source s, Categorie? k) {
  final l = s.discussions.where((d) => k == null || k.contient(d)), g = l.where((d) => d.groupe).length;
  return (contacts: l.length - g, groupes: g, nonLus: l.fold(0, (n, d) => n + d.nonLus));
}

/// Le fond d'une rangée : celui de la feuille, teinté si on la regarde, soulevé si on la tient.
class _Case extends StatelessWidget {
  const _Case({required this.choisie, this.tenue = false, this.enveloppe, required this.child});
  final bool choisie, tenue;
  final Widget Function(Color fond, Widget child)? enveloppe;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), fond = tenue ? c.carte : (choisie ? melange(c.action, c.fond, .11) : c.fond);
    final r = BorderRadius.circular(18);
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: r,
          color: fond,
          boxShadow: tenue ? const [BoxShadow(color: Color(0x380B1A33), blurRadius: 26, offset: Offset(0, 8))] : null,
        ),
        child: enveloppe?.call(fond, child) ?? child,
      ),
    );
  }
}

/// Trois traits à prendre pour déplacer ; les lecteurs d'écran ont Monter et Descendre.
class _Poignee extends StatelessWidget {
  const _Poignee(
    this.nom, {
    required this.onPrend,
    required this.onTire,
    required this.onLache,
    required this.monte,
    required this.descend,
  });
  final String nom;
  final VoidCallback onPrend, onLache;
  final ValueChanged<double> onTire;
  final VoidCallback? monte, descend;

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    label: nom,
    customSemanticsActions: {
      const CustomSemanticsAction(label: 'Monter'): ?monte,
      const CustomSemanticsAction(label: 'Descendre'): ?descend,
    },
    child: GestureDetector(
      behavior: HitTestBehavior.opaque,
      excludeFromSemantics: true,
      dragStartBehavior: DragStartBehavior.down,
      onVerticalDragStart: (_) => onPrend(),
      onVerticalDragUpdate: (d) => onTire(d.delta.dy),
      onVerticalDragEnd: (_) => onLache(),
      onVerticalDragCancel: onLache,
      child: SizedBox(
        width: 44,
        height: 48,
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            spacing: 2.4,
            children: [for (var i = 0; i < 3; i++) Container(width: 20, height: 2.4, color: Th.of(context).gris)],
          ),
        ),
      ),
    ),
  );
}

/// L'image, le nom, combien de contacts et de groupes, et les non lus.
class _Rangee extends StatelessWidget {
  const _Rangee(this.k, {required this.contient, required this.nonLus, required this.choisie, required this.onTap});
  final Categorie? k;
  final String contient;
  final int nonLus;
  final bool choisie;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), bas = MediaQuery.sizeOf(context).height <= 740;
    final (signe, nom) = k?.parts ?? (null, 'Toutes');
    final cote = bas ? 36.0 : 40.0, dit = contient.isEmpty ? 'Vide' : contient;
    return Touche(
      choisi: choisie,
      nom: '$nom, $dit${nonLus > 0 ? ', $nonLus non lus' : ''}',
      onTap: onTap,
      retrait: .985,
      child: Container(
        constraints: BoxConstraints(minHeight: bas ? 46 : 54),
        padding: EdgeInsets.fromLTRB(8, bas ? 2 : 5, 12, bas ? 2 : 5),
        child: Row(
          spacing: 12,
          children: [
            Container(
              width: cote,
              height: cote,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: choisie ? c.action : c.creux,
                borderRadius: BorderRadius.circular(bas ? 12 : 14),
              ),
              child: signe != null
                  ? Emoji(signe, taille: 22)
                  : k != null && k!.auto == null
                  ? Text(nom.characters.first.toUpperCase(), style: style(17, 650, choisie ? c.sur : c.action))
                  : Ic(
                      switch (k?.auto) {
                        null => 'squares-four',
                        TypeAuto.groupes => 'users',
                        TypeAuto.personnes => 'chat-circle-dots',
                      },
                      taille: 21,
                      couleur: choisie ? c.sur : c.action,
                    ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    nom,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: style(16.5, 600, c.encre).copyWith(height: 1.25),
                  ),
                  Text(
                    dit,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: style(13.5, 450, c.gris, .1).copyWith(height: 1.25),
                  ),
                ],
              ),
            ),
            if (nonLus > 0) Nombre(nonLus),
          ],
        ),
      ),
    );
  }
}

void _supprimeCategorie(BuildContext context, int rang) {
  final s = Donnees.lis(context), avant = s.categories;
  s.rangeCategories([...avant]..removeAt(rang));
  dit(
    context,
    '« ${avant[rang].nom} » supprimée, discussions conservées',
    icone: 'trash',
    annule: () => s.rangeCategories(avant),
  );
}

/// Crée ou change une catégorie. Rend le rang de celle qui vient d'être créée.
Future<int?> _regleCategorie(BuildContext context, int? rang) => feuille<int>(
  context,
  titre: rang == null ? 'Nouvelle catégorie' : 'Modifier la catégorie',
  info: 'Une catégorie classe les discussions, de façon privée : personne ne sait dans laquelle il se trouve.',
  contenu: (_) => _Reglage(rang),
);

/// Les signes proposés au début d'un nom : tous dessinés par nous.
const signesCategorie = ['🎉', '💼', '🏠', '❤', '⚽', '✈', '🎓'];

class _Reglage extends StatefulWidget {
  const _Reglage(this.rang);
  final int? rang;

  @override
  State<_Reglage> createState() => _ReglageState();
}

class _ReglageState extends State<_Reglage> {
  late final Source _s = Donnees.lis(context);
  late final Categorie? _de = widget.rang == null ? null : _s.categories[widget.rang!];
  late final _nom = TextEditingController(text: _de?.nom);
  late final _dedans = {...?_de?.discussions};

  @override
  void dispose() {
    _nom.dispose();
    super.dispose();
  }

  void _signe(String e) => setState(() {
    final (deja, nom) = Categorie(_nom.text).parts;
    _nom.text = (deja?.replaceAll('\uFE0F', '') == e) ? nom : '$e $nom';
    _nom.selection = TextSelection.collapsed(offset: _nom.text.length);
  });

  void _pose(Categorie k) {
    final l = [..._s.categories], i = widget.rang;
    i == null ? l.add(k) : l[i] = k;
    _s.rangeCategories(l);
    Navigator.of(context).pop(i == null ? l.length : null);
  }

  void _supprime() {
    _supprimeCategorie(context, widget.rang!);
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), auto = _de?.auto, moi = _s.moi.id;
    final manque = [
      if (_de == null)
        for (final a in TypeAuto.values)
          if (!_s.categories.any((k) => k.auto == a)) a,
    ];
    final pret = Categorie(_nom.text.trim()).parts.$2.isNotEmpty && (auto != null || _dedans.isNotEmpty);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final a in manque)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Gros(
              'Remettre « ${a.nom} »',
              petit: true,
              genre: Genre.doux,
              onTap: () => _pose(Categorie(a.nom, auto: a)),
            ),
          ),
        Case(
          child: Champ(
            texte: _nom,
            indice: 'Nom : amis, sport, voisins…',
            nom: 'Nom de la catégorie',
            max: 20,
            taille: 17,
            onChanged: (_) => setState(() {}),
          ),
        ),
        const SizedBox(height: 8),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            for (final e in signesCategorie)
              Touche(
                nom: tousEmojis[e]?.$1 ?? e,
                onTap: () => _signe(e),
                retrait: .88,
                child: Container(
                  width: 44,
                  height: 44,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: c.creux, shape: BoxShape.circle),
                  child: Emoji(e, taille: 24),
                ),
              ),
          ],
        ),
        const SizedBox(height: 12),
        if (auto != null)
          Text(
            auto == TypeAuto.groupes
                ? 'Tous les groupes y sont classés automatiquement.'
                : 'Toutes les discussions à deux y sont classées automatiquement.',
            style: style(15, 400, c.gris),
          )
        else
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Gens(
              [
                for (final d in _s.discussions)
                  (id: d.id, nom: d.nom, image: AvatarDiscussion(d, moi: moi, taille: Gens.image, bouclier: false)),
              ],
              choisis: _dedans,
              onTouche: (id) => setState(() => _dedans.remove(id) || _dedans.add(id)),
            ),
          ),
        const SizedBox(height: 18),
        Gros(
          _de == null ? 'Créer' : 'Enregistrer',
          onTap: pret ? () => _pose(Categorie(_nom.text.trim(), auto: auto, discussions: _dedans)) : null,
        ),
        if (_de != null)
          Touche(
            onTap: _supprime,
            child: Container(
              constraints: const BoxConstraints(minHeight: 54),
              margin: const EdgeInsets.only(top: 8),
              alignment: Alignment.centerLeft,
              child: Text('Supprimer la catégorie', style: style(16, 500, c.danger)),
            ),
          ),
      ],
    );
  }
}
