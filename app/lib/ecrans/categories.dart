import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/feuille.dart';
import '../commun/gens.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Toutes les catégories, les huit comprises. Rend le rang choisi (0 : toutes), ou rien.
Future<int?> choisisCategorie(BuildContext context, int choisie) => feuille<int>(
  context,
  titre: 'Catégories',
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

  Future<void> _ouvre([int? rang]) async {
    final nouvelle = await _regleCategorie(context, rang);
    if (nouvelle != null && mounted) Navigator.of(context).pop(nouvelle);
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), l = s.categories;
    return Column(
      children: [
        for (var i = 0; i <= l.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: _Rangee(
              i == 0 ? null : l[i - 1],
              dedans: [
                for (final d in s.discussions)
                  if (i == 0 || l[i - 1].contient(d)) d,
              ],
              choisie: i == widget.choisie,
              modifie: _modifie,
              onTap: () => _modifie && i > 0 ? _ouvre(i - 1) : Navigator.of(context).pop(i),
            ),
          ),
        const SizedBox(height: 12),
        Row(
          spacing: 10,
          children: [
            Expanded(child: Gros('Nouvelle', petit: true, onTap: l.length < Categorie.max ? _ouvre : null)),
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

/// L'image, le nom, qui s'y trouve et les non lus.
class _Rangee extends StatelessWidget {
  const _Rangee(this.k, {required this.dedans, required this.choisie, required this.modifie, required this.onTap});
  final Categorie? k;
  final List<Discussion> dedans;
  final bool choisie, modifie;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), n = dedans.length, bas = MediaQuery.sizeOf(context).height <= 740;
    final (signe, nom) = k?.parts ?? (null, 'Toutes');
    final cote = bas ? 36.0 : 40.0, moi = Donnees.lis(context).moi.id;
    final nonLus = k == null ? 0 : dedans.fold(0, (n, d) => n + d.nonLus);
    final vus = dedans.take(3).toList();
    return Touche(
      choisi: choisie,
      nom:
          '${modifie && k != null ? 'Modifier ' : ''}$nom, $n discussion${n > 1 ? 's' : ''}'
          '${nonLus > 0 ? ', $nonLus non lus' : ''}',
      onTap: onTap,
      retrait: .985,
      child: Container(
        constraints: BoxConstraints(minHeight: bas ? 46 : 54),
        padding: EdgeInsets.fromLTRB(4, bas ? 2 : 5, 8, bas ? 2 : 5),
        decoration: BoxDecoration(
          color: choisie ? c.action.withValues(alpha: .11) : null,
          borderRadius: BorderRadius.circular(18),
        ),
        child: Row(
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
            const SizedBox(width: 12),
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
                    n > 1 ? '$n discussions' : '$n discussion',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: style(13.5, 450, c.gris, .1).copyWith(height: 1.25),
                  ),
                ],
              ),
            ),
            if (modifie && k != null)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: Ic('pencil-simple', taille: 20, couleur: c.action),
              )
            else if (!modifie) ...[
              if (vus.isNotEmpty)
                SizedBox(
                  width: 26 + 20.0 * (vus.length - 1),
                  height: 26,
                  child: Stack(
                    clipBehavior: Clip.none,
                    children: [
                      for (final (i, d) in vus.indexed)
                        Positioned(
                          left: 20.0 * i - 2,
                          top: -2,
                          child: Container(
                            padding: const EdgeInsets.all(2),
                            decoration: BoxDecoration(color: c.fond, shape: BoxShape.circle),
                            child: d.groupe
                                ? AvatarGroupe(
                                    [
                                      for (final p in d.membres)
                                        if (p.id != moi) p,
                                    ],
                                    taille: 26,
                                    rond: true,
                                  )
                                : Avatar(d.membres.first, taille: 26, rond: true, bouclier: false),
                          ),
                        ),
                    ],
                  ),
                ),
              if (nonLus > 0) ...[const SizedBox(width: 12), Nombre(nonLus)],
            ],
          ],
        ),
      ),
    );
  }
}

/// Crée ou change une catégorie. Rend le rang de celle qui vient d'être créée.
Future<int?> _regleCategorie(BuildContext context, int? rang) => feuille<int>(
  context,
  titre: rang == null ? 'Nouvelle catégorie' : 'Modifier la catégorie',
  info: 'Une catégorie classe les discussions, de façon privée : personne ne sait dans laquelle il se trouve.',
  contenu: (_) => _Reglage(rang),
);

class _Reglage extends StatefulWidget {
  const _Reglage(this.rang);
  final int? rang;

  @override
  State<_Reglage> createState() => _ReglageState();
}

class _ReglageState extends State<_Reglage> {
  static const _signes = ['🎉', '💼', '🏠', '❤', '⚽', '✈', '🎓'];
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
    final avant = _s.categories, k = _de!;
    _s.rangeCategories([...avant]..removeAt(widget.rang!));
    dit(
      context,
      '« ${k.nom} » supprimée, discussions conservées',
      icone: 'trash',
      annule: () => _s.rangeCategories(avant),
    );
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
            for (final e in _signes)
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
