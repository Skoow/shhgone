import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/nom.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/segments.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'identites.dart';
import 'themes.dart';
import 'voix.dart';

const _blanc = Color(0xFFFFFFFF), _or = Color(0xFFF4D58A);

LinearGradient _fond(Offre o) => LinearGradient(
  begin: Alignment.topLeft,
  end: Alignment.bottomRight,
  colors: o == Offre.confort
      ? const [Color(0xFF3F2D9E), Color(0xFF6C55DB)]
      : const [Color(0xFF052F33), Color(0xFF0A6A68)],
);
Color _plein(Offre o) => Color(o == Offre.confort ? 0xFF4A37B4 : 0xFF086060);
Color _encreLogo(Offre o) => o == Offre.confort ? _blanc : _or;

class PastilleConfort extends StatelessWidget {
  const PastilleConfort({super.key});

  @override
  Widget build(BuildContext context) => Container(
    width: 20,
    height: 20,
    alignment: Alignment.center,
    decoration: const BoxDecoration(
      shape: BoxShape.circle,
      gradient: LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xFF8A74F2), Color(0xFF5137C4)],
      ),
    ),
    child: const Logo(taille: 12, trait: 15, couleur: _blanc),
  );
}

/// « 25 janvier ».
String _leJour(DateTime d) => '${d.day} ${mois(d)}';

Future<void> _demande(BuildContext context, Future<bool> Function() f, {String? fait}) async {
  final oui = await f();
  if (!context.mounted) return;
  if (!oui) {
    dit(context, "Pas confirmé par le magasin d'apps", icone: 'warning');
  } else if (fait != null) {
    dit(context, fait, icone: 'check-circle');
  }
}

/// Les offres, ou la mienne. Tout ce qui protège reste gratuit.
class EcranConfort extends StatelessWidget {
  const EcranConfort({super.key});

  @override
  Widget build(BuildContext context) {
    final a = Donnees.of(context).abonnement;
    return PageTitre(
      key: ValueKey(a == null),
      titre: 'Avantages',
      retour: true,
      onglets: false,
      enfants: a == null ? const [_Choix()] : [_Offres(a), const _Couleurs(), _Acces(a), _Gestion(a)],
    );
  }
}

// --- choisir

/// Une offre au milieu, l'autre au bord : le bouton et la colonne du tableau suivent celle qu'on voit.
class _Choix extends StatefulWidget {
  const _Choix();
  @override
  State<_Choix> createState() => _ChoixState();
}

class _ChoixState extends State<_Choix> {
  final _defile = ScrollController();
  var _offre = Offre.confort;

  @override
  void dispose() {
    _defile.dispose();
    super.dispose();
  }

  void _va(Offre o) =>
      _defile.animateTo(o == Offre.confort ? 0 : _defile.position.maxScrollExtent, duration: t3, curve: vite);

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), large = MediaQuery.sizeOf(context).width;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        NotificationListener<ScrollNotification>(
          onNotification: (n) {
            final m = n.metrics;
            final o = m.pixels > m.maxScrollExtent / 2 ? Offre.premium : Offre.confort;
            if (o != _offre) setState(() => _offre = o);
            // Lâchée entre deux, la plus proche se recentre.
            if (n is ScrollEndNotification && m.pixels > 0 && m.pixels < m.maxScrollExtent) {
              WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? _va(o) : null);
            }
            return true;
          },
          child: SingleChildScrollView(
            controller: _defile,
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 26),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 10,
                children: [
                  for (final o in Offre.values)
                    SizedBox(
                      width: large - 52,
                      child: _Carte(o, choisie: o == _offre, onTap: () => _va(o)),
                    ),
                ],
              ),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 14),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 7,
            children: [
              for (final o in Offre.values)
                AnimatedContainer(
                  duration: t3,
                  curve: vite,
                  width: o == _offre ? 20 : 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: c.encre.withValues(alpha: o == _offre ? .75 : .22),
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Touche(
            nom: 'Choisir ${_offre.nom}',
            onTap: () => _demande(context, () => Donnees.lis(context).prendsOffre(_offre)),
            child: AnimatedContainer(
              duration: t3,
              constraints: const BoxConstraints(minHeight: 54),
              alignment: Alignment.center,
              decoration: BoxDecoration(color: _plein(_offre), borderRadius: BorderRadius.circular(16)),
              child: Text('Choisir ${_offre.nom}', style: style(16.5, 600, _blanc)),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 8, 24, 20),
          child: Text(
            'Sans engagement. Ce qui protège reste gratuit.',
            textAlign: TextAlign.center,
            style: style(14, 400, c.gris),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: _Comparer(choisie: _offre),
        ),
      ],
    );
  }
}

class _Carte extends StatelessWidget {
  const _Carte(this.o, {required this.choisie, required this.onTap});
  final Offre o;
  final bool choisie;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Touche(
    choisi: choisie,
    retrait: 1,
    onTap: onTap,
    child: AnimatedScale(
      scale: choisie ? 1 : .95,
      duration: t3,
      curve: vite,
      child: AnimatedOpacity(
        opacity: choisie ? 1 : .8,
        duration: t3,
        child: Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(gradient: _fond(o), borderRadius: BorderRadius.circular(28)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                spacing: 12,
                children: [
                  Logo(taille: 38, trait: 15, couleur: _encreLogo(o)),
                  Flexible(child: Text(o.nom, style: style(25, 680, _blanc, -.5))),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                o == Offre.confort ? "L'app à sa façon" : 'Tout Confort, et plus encore',
                style: style(15.5, 400, const Color(0xE0FFFFFF)),
              ),
              const SizedBox(height: 12),
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  spacing: 8,
                  children: [
                    Text(o.prix, style: style(42, 680, _blanc, -1.5).copyWith(height: 1)),
                    Text('par mois', style: style(16, 500, _blanc)),
                  ],
                ),
              ),
              Container(height: 1, margin: const EdgeInsets.symmetric(vertical: 14), color: const Color(0x38FFFFFF)),
              for (final (i, t) in _avantages(o))
                Padding(
                  padding: const EdgeInsets.only(bottom: 9),
                  child: Row(
                    spacing: 10,
                    children: [
                      Ic(i, taille: 20, couleur: _encreLogo(o)),
                      Flexible(child: Text(t, style: style(15.5, 500, _blanc))),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    ),
  );
}

List<(String, String)> _avantages(Offre o) => switch (o) {
  Offre.confort => const [
    ('palette', "Tous les thèmes de l'app"),
    ('user-circle-plus', 'Un deuxième profil'),
    ('translate', 'Traduire les messages'),
  ],
  Offre.premium => const [
    ('user-sound', 'Modifier sa voix'),
    ('timer', 'Une identité jetable'),
    ('palette', 'Créer ses thèmes'),
  ],
};

class _Comparer extends StatelessWidget {
  const _Comparer({this.choisie});
  final Offre? choisie;

  static final _lignes = [
    ('Profils', ['1', '2', '2']),
    ('Identité jetable', [_non, _non, _oui]),
    ('Moments', ['3 jours', '7 jours', '15 jours']),
    ('Nom de compte', ['3 / an', '1 / mois', '1 / mois']),
    ('Thèmes', ['3', 'Tous', 'Tous']),
    ('Créer ses thèmes', [_non, _non, _oui]),
    ('Nom en couleurs', [_non, _oui, _oui]),
    ('Traduction', [_non, _oui, _oui]),
    ('Envoi programmé', [_non, _oui, _oui]),
    ('Modifier sa voix', [_non, _non, _oui]),
  ];
  static const _non = 'non', _oui = 'oui', _noms = ['Gratuit', 'Confort', 'Premium'];

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    // Sur un petit écran, les noms gardent leurs mots entiers.
    final larges = MediaQuery.sizeOf(context).width < 350 ? const [46.0, 52.0, 58.0] : const [62.0, 66.0, 72.0];
    final ton = switch (choisie) {
      null => c.gris,
      Offre.confort => Color(c.nuit ? 0xFFC3B8FF : 0xFF4A37B4),
      Offre.premium => Color(c.nuit ? 0xFF7FDCD2 : 0xFF086060),
    };
    Widget rangee(int n, Widget titre, List<Widget Function(Color)> cases, String dit) => Semantics(
      container: true,
      label: dit,
      excludeSemantics: true,
      child: Container(
        decoration: n == 0
            ? null
            : BoxDecoration(
                border: Border(top: BorderSide(color: c.trait)),
              ),
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: titre),
                ),
              ),
              for (final (i, f) in cases.indexed)
                Container(
                  width: larges[i],
                  constraints: const BoxConstraints(minHeight: 46),
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  alignment: Alignment.center,
                  decoration: choisie != null && i == choisie!.index + 1
                      ? BoxDecoration(
                          color: ton.withValues(alpha: .1),
                          borderRadius: BorderRadius.vertical(
                            top: Radius.circular(n == 0 ? 14 : 0),
                            bottom: Radius.circular(n == _lignes.length ? 14 : 0),
                          ),
                        )
                      : null,
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: f(choisie != null && i == choisie!.index + 1 ? ton : c.gris),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 4, 4, 6),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
      child: Column(
        children: [
          rangee(0, const SizedBox(), [
            for (final n in _noms) (x) => Text(n, style: style(13.5, 600, x)),
          ], 'Gratuit, Confort, Premium'),
          for (final (i, (titre, l)) in _lignes.indexed)
            rangee(i + 1, Text(titre, style: style(14.5, 500, c.encre).copyWith(height: 1.25)), [
              for (final v in l)
                (x) => switch (v) {
                  _oui => Ic('check', taille: 19, couleur: x),
                  _non => Container(
                    width: 10,
                    height: 2,
                    decoration: BoxDecoration(color: x.withValues(alpha: .5), borderRadius: BorderRadius.circular(1)),
                  ),
                  _ => Text(v, style: style(13.5, 600, x)),
                },
            ], '$titre : ${[for (final (j, v) in l.indexed) '${_noms[j]} $v'].join(', ')}'),
        ],
      ),
    );
  }
}

// --- la mienne : plus aucun prix, ce qu'elle permet, et comment en changer

/// Les deux offres côte à côte, la mienne pleine.
class _Offres extends StatelessWidget {
  const _Offres(this.a);
  final Abonnement a;

  void _touche(BuildContext context, Offre o) {
    if (o != a.offre && o != a.suite) {
      _change(context, a, o);
    } else if (a.suite != null) {
      _demande(context, Donnees.lis(context).reprendsOffre, fait: '${a.offre.nom} est gardé');
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), fin = _leJour(a.fin);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 10,
          children: [
            for (final o in Offre.values)
              Expanded(
                child: Touche(
                  choisi: o == a.offre,
                  onTap: () => _touche(context, o),
                  child: Container(
                    padding: const EdgeInsets.fromLTRB(16, 15, 13, 14),
                    decoration: BoxDecoration(
                      color: o == a.offre ? null : c.carte,
                      gradient: o == a.offre ? _fond(o) : null,
                      borderRadius: BorderRadius.circular(26),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Logo(
                              taille: 30,
                              trait: 15,
                              couleur: o == a.offre
                                  ? _encreLogo(o)
                                  : Color(o == Offre.confort ? 0xFF6C55DB : 0xFF0E8F88),
                            ),
                            if (o == a.offre)
                              Container(
                                width: 26,
                                height: 26,
                                alignment: Alignment.center,
                                decoration: const BoxDecoration(color: Color(0x2EFFFFFF), shape: BoxShape.circle),
                                child: const Ic('check', taille: 16, couleur: _blanc),
                              ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        for (final (t, x) in [
                          (o.nom, style(19, 660, o == a.offre ? _blanc : c.encre, -.2)),
                          (
                            switch (o) {
                              _ when o == a.suite => 'Dès le $fin',
                              _ when o != a.offre => 'Voir',
                              _ => a.finit ? 'Fin le $fin' : 'Mon offre',
                            },
                            style(14, 400, o == a.offre ? const Color(0xE0FFFFFF) : c.gris),
                          ),
                        ])
                          FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(t, style: x),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// La pastille, la couleur du nom et son fond, vus tout de suite sur mon nom.
class _Couleurs extends StatefulWidget {
  const _Couleurs();
  @override
  State<_Couleurs> createState() => _CouleursState();
}

class _CouleursState extends State<_Couleurs> {
  var _quoi = 0, _bout = 0;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), k = s.moi.confort ?? const Confort();
    final lettres = s.moi.nom.characters.toList();
    void mets({int? pastille, GenreNom? genre, List<int>? nom, int? fond}) => s.metsCouleurs(
      Confort(
        pastille: _quoi == 0 ? pastille : k.pastille,
        genre: genre ?? k.genre,
        nom: nom ?? k.nom,
        fond: _quoi == 2 ? fond : k.fond,
      ),
    );
    final bout = k.genre == GenreNom.uni ? 0 : _bout;
    final choisie = switch (_quoi) {
      0 => k.pastille,
      1 => k.nom.elementAtOrNull(bout),
      _ => k.fond,
    };
    void colore(int? i) => switch (_quoi) {
      0 => mets(pastille: i),
      2 => mets(fond: i),
      _ when i == null => mets(genre: GenreNom.uni, nom: const []),
      _ when k.nom.isEmpty => mets(nom: [i]),
      _ => mets(nom: [...k.nom]..[bout] = i),
    };
    void genre(int g) {
      final un = k.nom.firstOrNull ?? 0;
      setState(() => _bout = 0);
      mets(
        genre: GenreNom.values[g],
        nom: switch (GenreNom.values[g]) {
          GenreNom.uni => [un],
          GenreNom.degrade => [un, un == 2 ? 0 : 2],
          GenreNom.lettres => [for (final _ in lettres) un],
        },
      );
    }

    return Container(
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 14),
      padding: const EdgeInsets.fromLTRB(12, 20, 12, 14),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 14,
        children: [
          Center(child: Nom(s.moi, style: style(25, 650, c.encre), pastille: 24)),
          Segments(
            const ['Pastille', 'Nom', 'Fond'],
            fond: c.creux,
            choisi: _quoi,
            onChoix: (i) => setState(() {
              _quoi = i;
              _bout = 0;
            }),
          ),
          LayoutBuilder(
            builder: (_, b) => Wrap(
              runSpacing: 8,
              children: [
                // La onzième teinte est un bleu : jamais en pastille, elle ressemblerait à une vérification.
                for (var i = -1; i < (_quoi == 0 ? 10 : teintesConfort.length); i++)
                  SizedBox(
                    width: b.maxWidth / 6 - .01,
                    child: Center(
                      child: _Teinte(
                        i < 0 ? null : teintesConfort[i],
                        choisie: choisie == (i < 0 ? null : i),
                        onTap: () => colore(i < 0 ? null : i),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (_quoi == 1) ...[
            Segments(
              const ['Une couleur', 'Dégradé', 'Par lettre'],
              fond: c.creux,
              choisi: k.genre.index,
              onChoix: genre,
            ),
            if (k.genre != GenreNom.uni && k.nom.isNotEmpty)
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  spacing: 8,
                  children: [
                    for (final (i, t) in (k.genre == GenreNom.degrade ? const ['Début', 'Fin'] : lettres).indexed)
                      if (i < k.nom.length)
                        Touche(
                          choisi: i == bout,
                          nom: k.genre == GenreNom.degrade ? t : 'Lettre ${i + 1}, $t',
                          onTap: () => setState(() => _bout = i),
                          child: Container(
                            constraints: const BoxConstraints(minHeight: 44),
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            decoration: BoxDecoration(
                              color: c.creux,
                              borderRadius: BorderRadius.circular(22),
                              border: Border.all(color: i == bout ? c.action : c.creux, width: 2),
                            ),
                            child: Row(
                              spacing: 8,
                              children: [
                                SizedBox.square(
                                  dimension: 16,
                                  child: DecoratedBox(
                                    decoration: BoxDecoration(
                                      color: teintesConfort[k.nom[i]].$2,
                                      shape: BoxShape.circle,
                                    ),
                                  ),
                                ),
                                Text(t, style: style(15, 600, c.encre)),
                              ],
                            ),
                          ),
                        ),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _Teinte extends StatelessWidget {
  const _Teinte(this.t, {required this.choisie, required this.onTap});
  final (String, Color)? t;
  final bool choisie;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      nom: t?.$1 ?? 'Aucune',
      choisi: choisie,
      onTap: onTap,
      child: Container(
        width: 44,
        height: 44,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          border: choisie ? Border.all(color: c.encre, width: 2) : null,
        ),
        child: AnimatedScale(
          scale: choisie ? .88 : 1,
          duration: t2,
          child: Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: t?.$2,
              shape: BoxShape.circle,
              border: Border.all(color: const Color(0x1F000000)),
              gradient: t != null
                  ? null
                  : LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [c.gris.withValues(alpha: 0), c.gris, c.gris, c.gris.withValues(alpha: 0)],
                      stops: const [.47, .47, .53, .53],
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Chaque avantage mène à sa fonction ; sans lien, une courte phrase dit où il se trouve.
class _Acces extends StatelessWidget {
  const _Acces(this.a);
  final Abonnement a;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), premium = a.offre == Offre.premium;
    return Groupe([
      if (s.sait(Fonction.identites))
        Ligne(
          'users',
          'Mes identités',
          valeur: premium ? 'Deux profils, une jetable' : 'Deux profils',
          onTap: () => mesIdentites(context),
        ),
      if (premium && s.sait(Fonction.voix))
        Ligne('user-sound', 'Ma voix', valeur: 'Appels, vocaux et vidéos', onTap: () => maVoix(context)),
      Ligne(
        'palette',
        'Thèmes et couleurs',
        valeur: premium ? 'Tous, et les siens' : 'Tous',
        onTap: () => va(context, (_) => const EcranThemes()),
      ),
      if (s.sait(Fonction.programme))
        const Ligne('clock-countdown', 'Envoi programmé', valeur: "Appui long sur le bouton d'envoi"),
    ]);
  }
}

class _Gestion extends StatelessWidget {
  const _Gestion(this.a);
  final Abonnement a;

  @override
  Widget build(BuildContext context) {
    final o = a.offre;
    return Groupe([
      if (a.arrete)
        Ligne(
          'arrows-clockwise',
          'Reprendre ${o.nom}',
          onTap: () => _demande(context, Donnees.lis(context).reprendsOffre),
        ),
      Ligne(
        'scales',
        'Comparer les offres',
        onTap: () => feuille<void>(context, titre: 'Comparer les offres', contenu: (_) => const _Comparer()),
      ),
      if (a.arrete)
        Ligne('calendar-dots', 'Après le ${_leJour(a.fin)}', onTap: () => _apresFin(context, a))
      else
        Ligne(
          'x-circle',
          'Arrêter ${o.nom}',
          valeur: a.finit ? null : 'Renouvelé le ${_leJour(a.fin)}',
          onTap: () => _arrete(context, a),
        ),
    ]);
  }
}

Future<void> _change(BuildContext context, Abonnement a, Offre o) {
  final baisse = o.index < a.offre.index;
  return feuille<void>(
    context,
    titre: 'Passer à ${o.nom}',
    contenu: (f) {
      final c = Th.of(f);
      Widget sort(String icone, String nom, Color ton) => Semantics(
        label: nom,
        child: Ic(icone, taille: 20, couleur: ton),
      );
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 14,
        children: [
          Groupe(marge: 0, [
            for (final (i, t) in _avantages(o))
              Ligne(i, t, droite: baisse ? sort('check', 'Gardé', const Color(0xFF1F9D57)) : null),
            if (baisse)
              for (final (i, t) in _avantages(a.offre)) Ligne(i, t, tenue: true, droite: sort('x', 'Perdu', c.gris))
            else
              Ligne('hourglass-medium', 'Moments visibles ${o.joursMoment} jours'),
          ]),
          if (baisse)
            Text(
              "${a.offre.nom} reste actif jusqu'au ${_leJour(a.fin)}.",
              style: style(15, 400, c.gris).copyWith(height: 1.4),
            ),
          Gros(
            'Continuer',
            onTap: () {
              Navigator.of(f).pop();
              _demande(context, () => Donnees.lis(context).prendsOffre(o));
            },
          ),
        ],
      );
    },
  );
}

/// Après la fin : ce qui reste, ce qui redevient gratuit, ce qui attend. Rien ne s'arrête avant la date payée.
class _Apres extends StatelessWidget {
  const _Apres(this.a);
  final Abonnement a;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), o = a.offre, premium = o == Offre.premium;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        Row(
          spacing: 12,
          children: [
            Container(
              width: 44,
              height: 44,
              alignment: Alignment.center,
              decoration: BoxDecoration(gradient: _fond(o), borderRadius: BorderRadius.circular(15)),
              child: Logo(taille: 26, trait: 15, couleur: _encreLogo(o)),
            ),
            Flexible(
              child: Semantics(
                header: true,
                child: Text('Après le ${_leJour(a.fin)}', style: style(21, 650, c.encre, -.4)),
              ),
            ),
          ],
        ),
        Column(
          spacing: 8,
          children: [
            Container(
              height: 10,
              alignment: Alignment.centerRight,
              decoration: BoxDecoration(gradient: _fond(o), borderRadius: BorderRadius.circular(5)),
              child: Container(
                width: 10,
                height: 10,
                decoration: BoxDecoration(
                  color: _blanc,
                  shape: BoxShape.circle,
                  border: Border.all(color: c.encre, width: 3, strokeAlign: BorderSide.strokeAlignOutside),
                ),
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Flexible(child: Text('${o.nom} jusque-là', style: style(14, 400, c.gris))),
                Flexible(child: Text('Gratuit ensuite', style: style(14, 400, c.gris))),
              ],
            ),
          ],
        ),
        Groupe(marge: 0, [
          const Ligne('check-circle', "Rien n'est effacé", valeur: 'Messages, contacts et réglages restent'),
          const Ligne('users', 'Deuxième profil', valeur: 'Lire et répondre. Ni contact ni Moment nouveaux'),
          if (premium) const Ligne('timer', 'Identité jetable', valeur: "Va jusqu'à sa fin, sans prolongation"),
          Ligne(
            'palette',
            premium ? 'Couleurs, thèmes et voix' : 'Couleurs et thèmes',
            valeur: premium ? 'Ceux du gratuit. Mon thème est gardé pour un retour' : 'Ceux du gratuit',
          ),
        ]),
      ],
    );
  }
}

Future<void> _apresFin(BuildContext context, Abonnement a) => feuille<void>(context, contenu: (_) => _Apres(a));

Future<void> _arrete(BuildContext context, Abonnement a) => feuille<void>(
  context,
  contenu: (f) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    spacing: 14,
    children: [
      _Apres(a),
      Text(
        "Le magasin d'apps demande ensuite de confirmer.",
        style: style(15, 400, Th.of(f).gris).copyWith(height: 1.4),
      ),
      Row(
        spacing: 9,
        children: [
          Expanded(
            child: Gros('Garder', genre: Genre.doux, petit: true, onTap: () => Navigator.of(f).pop()),
          ),
          Expanded(
            child: Gros(
              'Arrêter',
              genre: Genre.danger,
              petit: true,
              onTap: () {
                Navigator.of(f).pop();
                _demande(context, Donnees.lis(context).arreteOffre);
              },
            ),
          ),
        ],
      ),
    ],
  ),
);

class LogoConfort extends StatelessWidget {
  const LogoConfort({super.key});

  @override
  Widget build(BuildContext context) => Container(
    width: 31,
    height: 31,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(9),
      gradient: const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xFF8B6CF5), Color(0xFF5B3FD0)],
      ),
    ),
    child: const Logo(taille: 18, trait: 15, couleur: Color(0xFFFFFFFF)),
  );
}
