import 'dart:async';
import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/glissiere.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/reduis.dart';
import '../commun/segments.dart';
import '../commun/semis.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/dessins.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import '../theme/theme_cree.dart';
import 'themes.dart';

const _pretes = {
  'Noir': Color(0xFF1B1D26),
  'Gris': Color(0xFF69707F),
  'Rouge': Color(0xFFC62F45),
  'Orange': Color(0xFFD9661F),
  'Jaune': Color(0xFFF2C230),
  'Vert': Color(0xFF177A55),
  'Turquoise': Color(0xFF0C8C9B),
  'Bleu': Color(0xFF2563D9),
  'Violet': Color(0xFF6B3FD4),
  'Rose': Color(0xFFD63A8A),
};
const _polices = {
  'Onest': 'Shhgone',
  'Figtree': 'Nette',
  'Outfit': 'Moderne',
  'Nunito': 'Ronde',
  'Atkinson': 'Très lisible',
};
const _arc = [
  Color(0xFFFF0000),
  Color(0xFFFFFF00),
  Color(0xFF00FF00),
  Color(0xFF00FFFF),
  Color(0xFF0000FF),
  Color(0xFFFF00FF),
  Color(0xFFFF0000),
];
const _etapes = ['Fond', 'Couleur', 'Bulles', 'Police', 'Nom'];

/// Commence un thème aux couleurs de celui qui est mis, pour l'app ou pour une discussion.
Future<void> creeTheme(BuildContext context, {String? discussion}) {
  final s = Donnees.lis(context), c = Th.lis(context), n = s.themes.length;
  return va(
    context,
    (_) => EcranMonTheme(
      ThemeCree(
        id: 'm${DateTime.now().microsecondsSinceEpoch}',
        nom: n == 0 ? 'Mon thème' : 'Mon thème ${n + 1}',
        h: c.h,
        c: c.c,
      ),
      discussion: discussion,
    ),
  );
}

/// La couleur dominante d'une image donne la teinte du thème : tout s'y accorde sans rien régler.
Future<(double, double)> _teinteDe(Uint8List image) async {
  final codec = await ui.instantiateImageCodec(image, targetWidth: 16, targetHeight: 16);
  final petite = (await codec.getNextFrame()).image, d = (await petite.toByteData())!;
  petite.dispose();
  codec.dispose();
  var a = 0.0, b = 0.0, force = 0.0;
  for (var i = 0; i < d.lengthInBytes; i += 4) {
    final (_, c, h) = versOklch(Color.fromARGB(255, d.getUint8(i), d.getUint8(i + 1), d.getUint8(i + 2)));
    a += c * c * cos(h * pi / 180);
    b += c * c * sin(h * pi / 180);
    force += c;
  }
  return ((atan2(b, a) * 180 / pi + 360) % 360, (force / 256 * 1.2).clamp(.02, .17));
}

/// Créer un thème, une étape à la fois. L'aperçu et le bouton ne bougent pas ; le nom d'une étape n'apparaît qu'une fois
/// atteinte, et la toucher y ramène.
class EcranMonTheme extends StatefulWidget {
  const EcranMonTheme(this.depart, {super.key, this.discussion, this.modifie = false});
  final ThemeCree depart;
  final String? discussion;
  final bool modifie;
  @override
  State<EcranMonTheme> createState() => _EcranMonThemeState();
}

class _EcranMonThemeState extends State<EcranMonTheme> {
  late var _t = widget.depart;
  late final _nom = TextEditingController(text: _t.nom);
  late var _atteinte = widget.modifie ? _etapes.length - 1 : 0;
  var _etape = 0;

  var _cible = Cible.envoyees;

  /// Le bout du dégradé qu'on règle : le début, ou la fin.
  var _fin = false;

  /// La palette libre, ouverte ou non : teinte, saturation, éclat.
  var _libre = false;
  var _hsv = const HSVColor.fromAHSV(1, 265, .7, .85);

  @override
  void dispose() {
    _nom.dispose();
    super.dispose();
  }

  void _essaie(ThemeCree t) => setState(() => _t = t);

  void _vers(int i) => setState(() {
    _etape = i;
    _atteinte = max(_atteinte, i);
    _cible = Cible.envoyees;
    _ferme();
  });

  void _ferme() {
    _libre = false;
    _fin = false;
  }

  void _retour() => _etape == 0 ? Navigator.of(context).pop() : _vers(_etape - 1);

  void _suite() {
    if (_etape < _etapes.length - 1) return _vers(_etape + 1);
    Donnees.lis(context).gardeTheme(_t.avec(nom: _nom.text.trim()), discussion: widget.discussion);
    Navigator.of(context).pop();
  }

  void _hasard() {
    final r = Random(), noms = auChoix.keys.toList();
    _essaie(
      _t.avec(
        fond: r.nextBool() ? FondTheme.degrade : FondTheme.dessins,
        h: r.nextInt(360).toDouble(),
        c: (4 + r.nextInt(15)) / 100,
        dessins: noms[r.nextInt(noms.length)],
        degrade: r.nextInt(Degrade.noms.length),
      ),
    );
  }

  /// Met une image en fond, et sa couleur au thème.
  Future<void> _image(ThemeCree t) async {
    _essaie(t);
    final octets = t.photo ?? (await rootBundle.load('soies/${t.soie}.webp')).buffer.asUint8List();
    final (h, c) = await _teinteDe(octets);
    if (mounted) _essaie(_t.avec(h: h, c: c));
  }

  Future<void> _maPhoto() async {
    final brute = await Donnees.lis(context).image(Piece.galerie);
    if (brute == null) return;
    final photo = await reduis(brute);
    if (!mounted) return;
    if (photo == null) return dit(context, 'Cette image ne peut pas être ouverte', icone: 'image');
    await _image(_t.avec(photo: () => photo));
  }

  Nuance? get _nuance => _t.nuances[_cible];
  void _pose(Nuance? n) => _essaie(
    _t.avec(
      nuances: {
        for (final e in _t.nuances.entries)
          if (e.key != _cible) e.key: e.value,
        _cible: ?n,
      },
    ),
  );

  void _choisit(Color c) => _pose(switch (_nuance) {
    null => Nuance(c),
    final n when _fin => n.avec(fin: () => c),
    final n => n.avec(debut: c),
  });

  Color? get _choisie => _fin ? _nuance?.fin : _nuance?.debut;

  @override
  Widget build(BuildContext context) {
    final c = Couleurs.cree(_t, nuit: Th.of(context).nuit), m = MediaQuery.of(context);
    final libre = m.size.height - m.viewInsets.bottom, fixe = m.textScaler.scale(1) * 520 < libre;
    const marge = EdgeInsets.symmetric(horizontal: 14);
    return PopScope(
      canPop: _etape == 0,
      onPopInvokedWithResult: (parti, _) => parti ? null : _retour(),
      child: Th(
        c: c,
        police: _t.police,
        child: DefaultTextStyle.merge(
          style: TextStyle(fontFamily: _t.police, color: c.encre),
          child: ColoredBox(
            color: c.fond,
            child: Column(
              children: [
                Expanded(
                  child: PageTitre(
                    titre: widget.modifie ? 'Modifier' : 'Nouveau thème',
                    retour: true,
                    onRetour: _retour,
                    onglets: false,
                    droite: Rond('dice-five', nom: 'Au hasard', onTap: _hasard),
                    sous: fixe ? Column(children: [const ApercuTheme(), _barre(c)]) : null,
                    enfants: [
                      if (!fixe) ...[const ApercuTheme(), _barre(c)],
                      Padding(
                        padding: marge,
                        child: AnimatedSwitcher(
                          duration: t3,
                          switchOutCurve: const Threshold(1),
                          layoutBuilder: (ici, _) => ici ?? const SizedBox(),
                          child: KeyedSubtree(
                            key: ValueKey(_etape),
                            child: switch (_etape) {
                              0 => _fond(c),
                              1 => _couleur(c),
                              2 => _bulles(c),
                              3 => _police(c),
                              _ => Case(
                                child: Champ(
                                  texte: _nom,
                                  indice: 'Nom du thème',
                                  max: 24,
                                  onChanged: (_) => setState(() {}),
                                ),
                              ),
                            },
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Padding(
                  padding: EdgeInsets.fromLTRB(14, 0, 14, max(margeBas(context), m.viewInsets.bottom + 8)),
                  child: Gros(
                    _etape == _etapes.length - 1 ? 'Enregistrer' : 'Continuer',
                    onTap: _nom.text.trim().isEmpty && _etape == _etapes.length - 1 ? null : _suite,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _barre(Couleurs c) => Padding(
    padding: const EdgeInsets.fromLTRB(14, 2, 14, 12),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 6,
      children: [
        for (final (i, n) in _etapes.indexed)
          Expanded(
            child: Touche(
              nom: n,
              choisi: i == _etape,
              onTap: i > _atteinte ? null : () => _vers(i),
              child: Container(
                constraints: const BoxConstraints(minHeight: 44),
                child: Column(
                  spacing: 8,
                  children: [
                    AnimatedContainer(
                      duration: t2,
                      height: 4,
                      decoration: BoxDecoration(
                        color: i > _atteinte ? c.trait : c.action,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                    if (i <= _atteinte)
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(n, style: style(13.5, i == _etape ? 700 : 500, i == _etape ? c.encre : c.gris)),
                      ),
                  ],
                ),
              ),
            ),
          ),
      ],
    ),
  );

  Widget _fond(Couleurs c) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    spacing: 18,
    children: [
      Segments(
        [for (final f in FondTheme.values) f.nom],
        fond: c.creux,
        choisi: _t.fond.index,
        onChoix: (i) {
          final t = _t.avec(fond: FondTheme.values[i]);
          t.fond == FondTheme.photo ? unawaited(_image(t)) : _essaie(t);
        },
      ),
      ...switch (_t.fond) {
        FondTheme.uni => const [],
        FondTheme.degrade => [
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              for (final (i, n) in Degrade.noms.indexed)
                _Motif(
                  nom: n,
                  choisi: _t.degrade == i,
                  onTap: () => _essaie(_t.avec(degrade: i)),
                  child: Degrade(i),
                ),
            ],
          ),
        ],
        FondTheme.dessins => [
          _Grille([
            for (final MapEntry(key: k, value: n) in auChoix.entries)
              _Tuile(
                n,
                choisi: _t.dessins == k,
                onTap: () => _essaie(_t.avec(dessins: k)),
                child: Embleme(k),
              ),
          ]),
        ],
        FondTheme.photo => [
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              _Motif(
                nom: 'Choisir ma photo',
                choisi: _t.photo != null,
                onTap: _maPhoto,
                child: _t.photo == null
                    ? ColoredBox(
                        color: c.creux,
                        child: Center(child: Ic('image', couleur: c.gris)),
                      )
                    : Image(image: imageFond(_t), fit: BoxFit.cover, excludeFromSemantics: true),
              ),
              for (var i = 1; i < 6; i++)
                _Motif(
                  nom: 'Soie $i',
                  choisi: _t.photo == null && _t.soie == i,
                  onTap: () => _image(_t.avec(soie: i, photo: () => null)),
                  child: Image(
                    image: ResizeImage(AssetImage('soies/$i.webp'), width: 300),
                    fit: BoxFit.cover,
                    excludeFromSemantics: true,
                  ),
                ),
            ],
          ),
          _Entre(
            'Nette',
            'Voilée',
            Glissiere(
              _t.voile,
              nom: 'Voile sur la photo',
              max: .8,
              pas: .05,
              piste: BoxDecoration(gradient: LinearGradient(colors: [c.gris.withValues(alpha: 0), c.gris])),
              onChange: (v) => _essaie(_t.avec(voile: v)),
            ),
          ),
        ],
      },
    ],
  );

  Widget _couleur(Couleurs c) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Text('Couleur', style: style(14.5, 500, c.gris)),
      Glissiere(
        _t.h,
        nom: 'Couleur',
        max: 359,
        pas: 10,
        dit: (v) => '${v.round()}°',
        piste: BoxDecoration(
          gradient: LinearGradient(colors: [for (var h = 0; h <= 360; h += 30) oklch(.65, .17, h.toDouble())]),
        ),
        onChange: (h) => _essaie(_t.avec(h: h)),
      ),
      const SizedBox(height: 10),
      Text('Force', style: style(14.5, 500, c.gris)),
      Glissiere(
        _t.c,
        nom: 'Force',
        min: .01,
        max: .19,
        pas: .01,
        piste: BoxDecoration(gradient: LinearGradient(colors: [oklch(.62, .01, _t.h), oklch(.62, .19, _t.h)])),
        onChange: (v) => _essaie(_t.avec(c: v)),
      ),
    ],
  );

  Widget _bulles(Couleurs c) {
    final n = _nuance, ici = _choisie;
    Widget rond(String nom, bool choisi, VoidCallback f, Gradient? g, [Color? k]) => Touche(
      nom: nom,
      choisi: choisi,
      onTap: f,
      child: Center(
        child: Container(
          width: 48,
          height: 48,
          padding: EdgeInsets.all(choisi ? 6 : 4),
          foregroundDecoration: choisi
              ? BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(color: c.encre, width: 2),
                )
              : null,
          child: DecoratedBox(
            decoration: BoxDecoration(shape: BoxShape.circle, gradient: g, color: k),
          ),
        ),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 18,
      children: [
        Segments(
          [for (final q in Cible.values) q.nom],
          fond: c.creux,
          choisi: _cible.index,
          onChoix: (i) => setState(() {
            _cible = Cible.values[i];
            _ferme();
          }),
        ),
        _Grille(colonnes: 6, [
          rond(
            _cible == Cible.coches ? 'Automatique' : 'Celle du thème',
            ici == null,
            () {
              _ferme();
              _pose(null);
            },
            LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [c.trait, c.trait, c.gris, c.gris],
              stops: const [0, .5, .5, 1],
            ),
          ),
          for (final MapEntry(key: nom, value: k) in _pretes.entries)
            rond(
              nom,
              ici == k,
              () {
                _libre = false;
                _choisit(k);
              },
              null,
              k,
            ),
          rond('Choisir une autre couleur', ici != null && !_pretes.containsValue(ici), () {
            _libre = true;
            _choisit(_hsv.toColor());
          }, const SweepGradient(colors: _arc)),
        ]),
        if (_libre) ...[
          _Carre(_hsv, _regle),
          Glissiere(
            _hsv.hue,
            nom: 'Teinte',
            max: 359,
            pas: 10,
            dit: (v) => '${v.round()}°',
            piste: const BoxDecoration(gradient: LinearGradient(colors: _arc)),
            onChange: (h) => _regle(_hsv.withHue(h)),
          ),
        ],
        if (n != null && _cible != Cible.coches) ...[
          // Les boutons de l'app sont unis.
          if (_cible != Cible.boutons)
            Segments(
              const ['Unie', 'Dégradé'],
              fond: c.creux,
              choisi: n.fin == null ? 0 : 1,
              onChoix: (i) {
                _ferme();
                final (l, k, h) = versOklch(n.debut);
                _pose(n.avec(fin: () => i == 0 ? null : n.fin ?? oklch(min(.8, l + .08), max(k, .06), h + 45)));
              },
            ),
          if (n.fin case final fin?)
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                gradient: LinearGradient(colors: [n.debut, fin]),
                borderRadius: BorderRadius.circular(28),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  for (final (t, k, oui) in [('Début', n.debut, !_fin), ('Fin', fin, _fin)])
                    Touche(
                      choisi: oui,
                      onTap: () => setState(() {
                        _ferme();
                        _fin = t == 'Fin';
                      }),
                      child: Container(
                        height: 40,
                        padding: const EdgeInsets.fromLTRB(9, 0, 15, 0),
                        decoration: BoxDecoration(
                          color: c.carte,
                          borderRadius: BorderRadius.circular(20),
                          border: oui ? Border.all(color: c.encre, width: 2) : null,
                        ),
                        child: Row(
                          spacing: 8,
                          children: [
                            DecoratedBox(
                              decoration: BoxDecoration(color: k, shape: BoxShape.circle),
                              child: const SizedBox.square(dimension: 22),
                            ),
                            Text(t, style: style(14.5, 600, c.encre)),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
          _Entre(
            'Pâle',
            'Forte',
            Glissiere(
              n.force,
              nom: 'Intensité',
              min: .08,
              pas: .05,
              piste: BoxDecoration(
                gradient: LinearGradient(
                  colors: [n.debut.withValues(alpha: 0), melange(n.fin ?? n.debut, n.debut, .5)],
                ),
              ),
              onChange: (v) => _pose(n.avec(force: v)),
            ),
          ),
        ],
      ],
    );
  }

  void _regle(HSVColor x) {
    _hsv = x;
    _choisit(x.toColor());
  }

  Widget _police(Couleurs c) => _Grille([
    for (final MapEntry(key: p, value: n) in _polices.entries)
      _Tuile(
        n,
        choisi: _t.police == p,
        police: p,
        onTap: () => _essaie(_t.avec(police: p)),
        child: Text('Aa', style: style(27, 600, c.encre).copyWith(height: 1.3)),
      ),
  ]);
}

/// Un fond à choisir, montré tel qu'il sera.
class _Motif extends StatelessWidget {
  const _Motif({required this.nom, required this.choisi, required this.onTap, required this.child});
  final String nom;
  final bool choisi;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) => Touche(
    nom: nom,
    choisi: choisi,
    onTap: onTap,
    child: Container(
      width: 72,
      height: 96,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(20)),
      foregroundDecoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        border: choisi ? Border.all(color: Th.of(context).action, width: 2.5) : null,
      ),
      child: child,
    ),
  );
}

class _Tuile extends StatelessWidget {
  const _Tuile(this.nom, {required this.choisi, required this.onTap, required this.child, this.police});
  final String nom;
  final String? police;
  final bool choisi;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      nom: nom,
      choisi: choisi,
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.fromLTRB(6, 12, 6, 10),
        decoration: BoxDecoration(
          color: c.carte,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: choisi ? c.action : c.carte, width: 2.5),
        ),
        child: DefaultTextStyle.merge(
          style: TextStyle(fontFamily: police),
          child: Column(
            spacing: 6,
            children: [
              child,
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(nom, style: style(14, choisi ? 600 : 500, choisi ? c.encre : c.gris)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Grille extends StatelessWidget {
  const _Grille(this.l, {this.colonnes = 3});
  final List<Widget> l;
  final int colonnes;

  @override
  Widget build(BuildContext context) => Column(
    spacing: 10,
    children: [
      for (var i = 0; i < l.length; i += colonnes)
        Row(
          spacing: colonnes > 3 ? 0 : 10,
          children: [for (var k = i; k < i + colonnes; k++) Expanded(child: k < l.length ? l[k] : const SizedBox())],
        ),
    ],
  );
}

class _Entre extends StatelessWidget {
  const _Entre(this.debut, this.fin, this.milieu);
  final String debut, fin;
  final Widget milieu;

  @override
  Widget build(BuildContext context) {
    final t = style(14, 500, Th.of(context).gris);
    return Row(
      spacing: 12,
      children: [
        Text(debut, style: t),
        Expanded(child: milieu),
        Text(fin, style: t),
      ],
    );
  }
}

/// Toutes les nuances d'une teinte : plus vive vers la droite, plus sombre vers le bas.
class _Carre extends StatelessWidget {
  const _Carre(this.x, this.onChange);
  final HSVColor x;
  final ValueChanged<HSVColor> onChange;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (_, b) {
      const haut = 170.0;
      void ici(Offset o) =>
          onChange(x.withSaturation((o.dx / b.maxWidth).clamp(0, 1)).withValue(1 - (o.dy / haut).clamp(0, 1)));
      return Semantics(
        label: 'Nuance',
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapDown: (d) => ici(d.localPosition),
          onPanStart: (d) => ici(d.localPosition),
          onPanUpdate: (d) => ici(d.localPosition),
          child: SizedBox(
            height: haut,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Positioned.fill(
                  child: Container(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(22),
                      gradient: LinearGradient(
                        colors: [const Color(0xFFFFFFFF), HSVColor.fromAHSV(1, x.hue, 1, 1).toColor()],
                      ),
                    ),
                    foregroundDecoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(22),
                      gradient: const LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [Color(0x00000000), Color(0xFF000000)],
                      ),
                    ),
                  ),
                ),
                Positioned(
                  left: x.saturation * b.maxWidth - 14,
                  top: (1 - x.value) * haut - 14,
                  child: Container(
                    width: 28,
                    height: 28,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(color: const Color(0xFFFFFFFF), width: 3),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}
