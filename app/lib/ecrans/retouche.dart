import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/page.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

typedef Retouchee = ({Uint8List image, bool modifie});

const _blanc = Color(0xFFFFFFFF), _noir = Color(0xFF0B0C0F), _verre = Color(0x1FFFFFFF);
const _encres = [
  (_blanc, 'Blanc'),
  (Color(0xFF15171C), 'Noir'),
  (Color(0xFFE5344E), 'Rouge'),
  (Color(0xFFF0A020), 'Orange'),
  (Color(0xFF1FA463), 'Vert'),
  (Color(0xFF2F7BF0), 'Bleu'),
];
const _polices = ['Onest', 'Nunito', 'Outfit', 'Atkinson'];
const _bandes = ['Sans bande', 'Bande pleine', 'Bande légère'];
const _fonds = [
  (Color(0xFF2B5BD7), Color(0xFF7B4BE0)),
  (Color(0xFF0E8F80), Color(0xFF2F7BF0)),
  (Color(0xFFE5344E), Color(0xFFF0A020)),
  (Color(0xFF15171C), Color(0xFF3B4252)),
  (Color(0xFFF4F1EA), Color(0xFFDDE6F5)),
  (Color(0xFFC2418B), Color(0xFF6C55DB)),
];

bool _clair(Color c) => c.r * .299 + c.g * .587 + c.b * .114 > .59;

/// Un geste posé sur l'image, en parts de sa largeur et de sa hauteur.
sealed class _Geste {}

class _Dessin extends _Geste {
  _Dessin(this.encre, Offset p) : points = [p];
  final Color encre;
  final List<Offset> points;
}

class _Flou extends _Geste {
  _Flou(Offset p) : points = [p];
  final List<Offset> points;
  var ferme = false;
}

class _Ecrit extends _Geste {
  _Ecrit(this.ou, this.encre, this.police, this.bande, this.taille);
  Offset ou;
  Color encre;
  int police, bande;
  double taille;
  var texte = '';

  /// La place prise à l'écran, connue une fois peint.
  Rect zone = Rect.zero;
}

enum _Outil {
  fond('palette', 'Fond'),
  rogner('crop', 'Rogner'),
  dessin('paint-brush', 'Dessiner'),
  texte('text-aa', 'Texte'),
  flou('drop', 'Flouter');

  const _Outil(this.icone, this.nom);
  final String icone, nom;
}

/// Retouche une photo, ou écrit sur un fond de couleur ([photo] absente). Tout se fait sur le téléphone, et ce qui est
/// posé remplace les pixels : l'image rendue est toujours recalculée, sans rien de ce que la photo portait (lieu, appareil).
class EcranRetouche extends StatefulWidget {
  const EcranRetouche(this.photo, {super.key});
  final Uint8List? photo;

  @override
  State<EcranRetouche> createState() => _EcranRetoucheState();
}

class _EcranRetoucheState extends State<EcranRetouche> {
  static const _cote = 1920;
  late final _ecrite = widget.photo == null;
  late final _outils = _ecrite
      ? const [_Outil.texte, _Outil.fond, _Outil.dessin]
      : const [_Outil.rogner, _Outil.dessin, _Outil.texte, _Outil.flou];
  late _Outil? _outil = _outils.first;
  late var _encre = _ecrite ? _encres[0].$1 : _encres[2].$1;
  late var _taille = _ecrite ? .11 : .075;
  var _police = 0, _bande = 0, _fond = 0;
  var _cadre = const Rect.fromLTWH(0, 0, 1, 1);
  final _gestes = <_Geste>[], _mot = TextEditingController(), _foyer = FocusNode();
  _Ecrit? _actif;
  ui.Image? _image, _grains;
  var _refus = false;

  @override
  void initState() {
    super.initState();
    _lit();
  }

  Future<void> _lit() async {
    if (_ecrite) return;
    Future<ui.Image> image(int max) async {
      final c = await ui.instantiateImageCodecWithSize(
        await ui.ImmutableBuffer.fromUint8List(widget.photo!),
        getTargetSize: (l, h) {
          final k = min(1.0, max / (max == _cote ? (l > h ? l : h) : l));
          return ui.TargetImageSize(width: (l * k).ceil(), height: (h * k).ceil());
        },
      );
      return (await c.getNextFrame()).image;
    }

    try {
      final grande = await image(_cote), petite = await image(26);
      if (!mounted) {
        grande.dispose();
        return petite.dispose();
      }
      setState(() {
        _image = grande;
        _grains = petite;
      });
    } on Exception {
      if (mounted) setState(() => _refus = true);
    }
  }

  @override
  void dispose() {
    _mot.dispose();
    _foyer.dispose();
    _image?.dispose();
    _grains?.dispose();
    super.dispose();
  }

  Size get _entiere =>
      _image == null ? const Size(1080, 1920) : Size(_image!.width.toDouble(), _image!.height.toDouble());

  /// La partie montrée : entière pendant qu'on rogne.
  Rect get _vue => _outil == _Outil.rogner ? const Rect.fromLTWH(0, 0, 1, 1) : _cadre;

  void _peint(Canvas z, Rect vue, Size t) {
    final e = _entiere, k = t.width / (vue.width * e.width);
    Offset la(Offset p) => Offset((p.dx - vue.left) / vue.width * t.width, (p.dy - vue.top) / vue.height * t.height);
    void image(ui.Image i, FilterQuality q) => z.drawImageRect(
      i,
      Rect.fromLTRB(vue.left * i.width, vue.top * i.height, vue.right * i.width, vue.bottom * i.height),
      Offset.zero & t,
      Paint()..filterQuality = q,
    );
    Path trace(List<Offset> l) {
      final p = Path()..moveTo(la(l.first).dx, la(l.first).dy);
      for (final o in l.length == 1 ? l : l.skip(1)) {
        p.lineTo(la(o).dx, la(o).dy);
      }
      return p;
    }

    z
      ..save()
      ..clipRect(Offset.zero & t);
    if (_image != null) {
      image(_image!, FilterQuality.medium);
    } else {
      final (a, b) = _fonds[_fond];
      z.drawRect(Offset.zero & t, Paint()..shader = ui.Gradient.linear(Offset.zero, Offset(t.width, t.height), [a, b]));
    }
    final trait = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    for (final g in _gestes) {
      switch (g) {
        case _Dessin():
          z.drawPath(
            trace(g.points),
            trait
              ..color = g.encre
              ..strokeWidth = e.width * .012 * k,
          );
        case _Flou(ferme: true):
          z
            ..save()
            ..clipPath(trace(g.points)..close());
          image(_grains!, FilterQuality.none);
          z.restore();
        case _Flou():
          z.drawPath(
            trace(g.points),
            trait
              ..color = _blanc
              ..strokeWidth = e.width * .009 * k,
          );
        case _Ecrit():
          _ecris(z, g, la(g.ou), e.width * k, vue, t);
      }
    }
    z.restore();
  }

  void _ecris(Canvas z, _Ecrit g, Offset centre, double large, Rect vue, Size t) {
    if (g.texte.isEmpty) return;
    final q = large * g.taille, pleine = g.bande == 1;
    final p = TextPainter(
      text: TextSpan(
        text: g.texte,
        style: TextStyle(
          fontFamily: _polices[g.police],
          fontSize: q,
          height: 1.28,
          leadingDistribution: TextLeadingDistribution.even,
          fontVariations: const [FontVariation.weight(700)],
          color: pleine ? (_clair(g.encre) ? _encres[1].$1 : _blanc) : g.encre,
          shadows: g.bande > 0
              ? null
              : [Shadow(color: Color(_clair(g.encre) ? 0x88000000 : 0x99FFFFFF), blurRadius: q * .16)],
        ),
      ),
      textAlign: TextAlign.center,
      textDirection: TextDirection.ltr,
    )..layout(maxWidth: large * .84);
    final coin = centre - Offset(p.width / 2, p.height / 2);
    if (g.bande > 0) {
      final fond = Paint()..color = pleine ? g.encre : const Color(0x8C0B0C0F);
      // Une seule forme : deux bandes légères qui se touchent ne foncent pas.
      var forme = Path();
      for (final l in p.computeLineMetrics()) {
        final r = RRect.fromRectAndRadius(
          Rect.fromLTWH(l.left - q * .34, l.baseline - l.ascent - q * .05, l.width + q * .68, l.height + q * .1),
          Radius.circular(q * .3),
        );
        forme = Path.combine(PathOperation.union, forme, Path()..addRRect(r));
      }
      z.drawPath(forme.shift(coin), fond);
    }
    p.paint(z, coin);
    final boite = (coin & p.size).inflate(q * .3);
    g.zone = Rect.fromLTRB(
      vue.left + boite.left / t.width * vue.width,
      vue.top + boite.top / t.height * vue.height,
      vue.left + boite.right / t.width * vue.width,
      vue.top + boite.bottom / t.height * vue.height,
    );
    p.dispose();
  }

  // --- le doigt sur l'image

  int? _doigt;
  int? _coin;
  late Offset _depart, _ecart;
  late Rect _avant;
  _Geste? _trace;

  void _pose(PointerDownEvent e, Offset p) {
    if (_doigt != null || _outil == null || _outil == _Outil.fond) return;
    _doigt = e.pointer;
    _depart = p;
    _avant = _cadre;
    _trace = null;
    switch (_outil!) {
      case _Outil.dessin:
        _gestes.add(_trace = _Dessin(_encre, p));
      case _Outil.flou:
        _gestes.add(_trace = _Flou(p));
      case _Outil.texte:
        final dessous = _gestes.whereType<_Ecrit>().where((g) => g.zone.contains(p)).lastOrNull;
        if (dessous != null && dessous != _actif) _prends(dessous);
        final a = _trace = _actif;
        if (a is _Ecrit) {
          if (dessous == null) a.ou = p;
          _ecart = a.ou - p;
        }
        // Le clavier cacherait l'image.
        _foyer.unfocus();
      case _Outil.rogner:
      case _Outil.fond:
    }
    setState(() {});
  }

  void _bouge(Offset p) {
    final r = _avant, d = p - _depart;
    setState(() {
      switch (_trace) {
        case _Dessin(:final points):
          points.add(p);
        case final _Flou f:
          if (f.ferme) return;
          f.points.add(p);
          if (_large(f.points) > .08 && _loin(p, _depart) < .035) f.ferme = true;
        case final _Ecrit t:
          t.ou = p + _ecart;
        case null when _outil == _Outil.rogner:
          final i = _coin;
          if (i == null) {
            _cadre = Offset((r.left + d.dx).clamp(0, 1 - r.width), (r.top + d.dy).clamp(0, 1 - r.height)) & r.size;
          } else {
            _cadre = Rect.fromLTRB(
              i.isEven ? min(p.dx, r.right - .15) : r.left,
              i < 2 ? min(p.dy, r.bottom - .15) : r.top,
              i.isOdd ? max(p.dx, r.left + .15) : r.right,
              i > 1 ? max(p.dy, r.top + .15) : r.bottom,
            );
          }
        case null:
      }
    });
  }

  void _leve() {
    _doigt = _coin = null;
    final f = _trace;
    if (f is _Flou) setState(() => _large(f.points) > .04 ? f.ferme = true : _gestes.remove(f));
  }

  double _loin(Offset a, Offset b) => Offset(a.dx - b.dx, (a.dy - b.dy) * _entiere.height / _entiere.width).distance;

  /// Le petit côté du tracé, pour ne pas prendre un toucher pour un rond.
  double _large(List<Offset> l) {
    final x = l.map((p) => p.dx), y = l.map((p) => p.dy);
    return min(x.reduce(max) - x.reduce(min), (y.reduce(max) - y.reduce(min)) * _entiere.height / _entiere.width);
  }

  void _prends(_Ecrit g) {
    _actif = g;
    _encre = g.encre;
    _police = g.police;
    _bande = g.bande;
    _taille = g.taille;
    _mot.text = g.texte;
  }

  // --- les réglages

  void _tape(String t) => setState(() {
    var g = _actif;
    if (g == null) {
      g = _Ecrit(
        Offset(_cadre.center.dx, _cadre.top + _cadre.height * (_ecrite ? .42 : .5)),
        _encre,
        _police,
        _bande,
        _taille,
      );
      _actif = g;
      _gestes.add(g);
    }
    g.texte = t;
    if (t.isEmpty) {
      _gestes.remove(g);
      _actif = null;
    }
  });

  void _regle(void Function() f) => setState(() {
    f();
    _actif
      ?..encre = _encre
      ..police = _police
      ..bande = _bande
      ..taille = _taille;
  });

  void _defait() => setState(() {
    if (_gestes.removeLast() == _actif) {
      _actif = null;
      _mot.clear();
    }
  });

  void _choisis(_Outil o) => setState(() {
    _foyer.unfocus();
    _actif = null;
    _mot.clear();
    _outil = _outil == o ? null : o;
  });

  bool get _change => _gestes.isNotEmpty || _cadre != const Rect.fromLTWH(0, 0, 1, 1);

  Future<void> _fini() async {
    final nav = Navigator.of(context), e = _entiere;
    final t = Size((e.width * _cadre.width).roundToDouble(), (e.height * _cadre.height).roundToDouble());
    final film = ui.PictureRecorder();
    _peint(Canvas(film), _cadre, t);
    final p = film.endRecording(), i = await p.toImage(t.width.toInt(), t.height.toInt());
    final o = await i.toByteData(format: ui.ImageByteFormat.png);
    p.dispose();
    i.dispose();
    if (mounted && o != null) nav.pop((image: o.buffer.asUint8List(), modifie: !_ecrite && _change));
  }

  // --- l'écran

  Widget _rond(int i, bool oui, String nom, Decoration fond, VoidCallback onTap) => Touche(
    nom: nom,
    choisi: oui,
    onTap: onTap,
    retrait: .9,
    child: Container(
      width: 44,
      height: 44,
      padding: const EdgeInsets.all(4.5),
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: Border.all(color: oui ? _blanc : const Color(0x00FFFFFF), width: 2.5),
      ),
      child: DecoratedBox(decoration: fond),
    ),
  );

  Widget _palette() => FittedBox(
    fit: BoxFit.scaleDown,
    child: Row(
      spacing: 8,
      children: [
        for (final (i, (c, nom)) in _encres.indexed)
          _rond(
            i,
            c == _encre,
            nom,
            BoxDecoration(
              color: c,
              shape: BoxShape.circle,
              border: i == 1 ? Border.all(color: const Color(0x66FFFFFF), width: 1.5) : null,
            ),
            () => _regle(() => _encre = c),
          ),
      ],
    ),
  );

  Widget _texte() => Column(
    mainAxisSize: MainAxisSize.min,
    spacing: 12,
    children: [
      Row(
        spacing: 8,
        children: [
          Expanded(
            child: Container(
              constraints: const BoxConstraints(minHeight: 46),
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
              alignment: Alignment.centerLeft,
              decoration: BoxDecoration(color: _verre, borderRadius: BorderRadius.circular(23)),
              child: Champ(
                texte: _mot,
                foyer: _foyer,
                indice: _ecrite ? 'Écrire' : "Écrire sur l'image",
                nom: 'Texte',
                max: 90,
                taille: 16,
                couleur: _blanc,
                couleurIndice: const Color(0x99FFFFFF),
                onChanged: _tape,
              ),
            ),
          ),
          Touche(
            nom: _bandes[_bande],
            onTap: () => _regle(() => _bande = (_bande + 1) % 3),
            child: Container(
              width: 46,
              height: 46,
              alignment: Alignment.center,
              decoration: const BoxDecoration(color: _verre, shape: BoxShape.circle),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                decoration: BoxDecoration(
                  color: [null, _blanc, const Color(0x59FFFFFF)][_bande],
                  borderRadius: BorderRadius.circular(7),
                ),
                child: _lettre('A', 17, _bande == 1 ? _noir : _blanc),
              ),
            ),
          ),
        ],
      ),
      Row(
        children: [
          for (final (i, p) in _polices.indexed)
            Touche(
              nom: 'Police ${i + 1}',
              choisi: i == _police,
              onTap: () => _regle(() => _police = i),
              child: Container(
                width: 44,
                height: 44,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: i == _police ? _blanc : null, shape: BoxShape.circle),
                child: _lettre('Aa', 17, i == _police ? _noir : _blanc, p),
              ),
            ),
          const SizedBox(width: 8),
          _lettre('A', 13, _blanc),
          const SizedBox(width: 8),
          Expanded(child: _Taille(_taille, (t) => _regle(() => _taille = t))),
          const SizedBox(width: 8),
          _lettre('A', 21, _blanc),
        ],
      ),
      _palette(),
    ],
  );

  Widget _lettre(String t, double taille, Color c, [String? police]) => Text(
    t,
    textScaler: TextScaler.noScaling,
    style: style(taille, 700, c).copyWith(fontFamily: police, height: 1),
  );

  Widget _aide(String t) => Text(t, textAlign: TextAlign.center, style: style(15, 400, const Color(0xC4FFFFFF)));

  @override
  Widget build(BuildContext context) {
    final e = _entiere, vue = _vue, pret = _ecrite ? _gestes.isNotEmpty : _image != null;
    return ColoredBox(
      color: _noir,
      child: Padding(
        padding: EdgeInsets.only(
          top: margeHaut(context),
          bottom: max(MediaQuery.viewInsetsOf(context).bottom, max(16, MediaQuery.paddingOf(context).bottom)),
        ),
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Row(
                children: [
                  Expanded(
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: Touche(
                        onTap: () => Navigator.of(context).pop(),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          child: Text('Annuler', maxLines: 1, style: style(16, 600, _blanc)),
                        ),
                      ),
                    ),
                  ),
                  Opacity(
                    opacity: _gestes.isEmpty ? .3 : 1,
                    child: Touche(
                      nom: 'Défaire',
                      onTap: _gestes.isEmpty ? null : _defait,
                      child: const SizedBox.square(
                        dimension: 44,
                        child: Center(child: Ic('arrow-u-up-left', taille: 24, couleur: _blanc)),
                      ),
                    ),
                  ),
                  Expanded(
                    child: Align(
                      alignment: Alignment.centerRight,
                      child: Opacity(
                        opacity: pret ? 1 : .4,
                        child: Touche(
                          nom: 'OK',
                          onTap: pret ? _fini : null,
                          child: Container(
                            constraints: const BoxConstraints(minHeight: 44),
                            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
                            decoration: BoxDecoration(
                              color: const Color(0xFF1857C2),
                              borderRadius: BorderRadius.circular(22),
                            ),
                            child: Text('OK', style: style(16, 600, _blanc)),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14),
                child: _refus
                    ? Center(child: _aide('Cette image ne se lit pas.'))
                    : !_ecrite && _image == null
                    ? null
                    : LayoutBuilder(
                        builder: (_, b) {
                          final r = e.width * vue.width / (e.height * vue.height);
                          final l = min(b.maxWidth, b.maxHeight * r), t = Size(l, l / r);
                          Offset la(Offset o) => Offset(
                            vue.left + (o.dx / t.width).clamp(0.0, 1.0) * vue.width,
                            vue.top + (o.dy / t.height).clamp(0.0, 1.0) * vue.height,
                          );
                          return Center(
                            child: Listener(
                              behavior: HitTestBehavior.opaque,
                              onPointerDown: (v) {
                                if (_outil == _Outil.rogner) {
                                  final coins = [
                                    _cadre.topLeft,
                                    _cadre.topRight,
                                    _cadre.bottomLeft,
                                    _cadre.bottomRight,
                                  ];
                                  final i = coins.indexWhere(
                                    (o) => (Offset(o.dx * t.width, o.dy * t.height) - v.localPosition).distance < 28,
                                  );
                                  _coin = i < 0 ? null : i;
                                }
                                _pose(v, la(v.localPosition));
                              },
                              onPointerMove: (v) => v.pointer == _doigt ? _bouge(la(v.localPosition)) : null,
                              onPointerUp: (v) => v.pointer == _doigt ? _leve() : null,
                              onPointerCancel: (v) => v.pointer == _doigt ? _leve() : null,
                              child: Semantics(
                                label: 'Image',
                                child: CustomPaint(
                                  foregroundPainter: _outil == _Outil.rogner ? _Rogne(_cadre) : null,
                                  child: ClipRRect(
                                    borderRadius: BorderRadius.circular(10),
                                    child: CustomPaint(size: t, painter: _Toile(this, vue)),
                                  ),
                                ),
                              ),
                            ),
                          );
                        },
                      ),
              ),
            ),
            Container(
              constraints: const BoxConstraints(minHeight: 132),
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
              alignment: Alignment.center,
              child: switch (_outil) {
                _Outil.texte => _texte(),
                _Outil.dessin => _palette(),
                _Outil.fond => FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Row(
                    spacing: 8,
                    children: [
                      for (final (i, (a, b)) in _fonds.indexed)
                        _rond(
                          i,
                          i == _fond,
                          'Fond ${i + 1}',
                          BoxDecoration(
                            shape: BoxShape.circle,
                            gradient: LinearGradient(
                              begin: Alignment.topLeft,
                              end: Alignment.bottomRight,
                              colors: [a, b],
                            ),
                          ),
                          () => setState(() => _fond = i),
                        ),
                    ],
                  ),
                ),
                _Outil.flou => _aide('Entourer avec le doigt : le flou remplace cette partie de la photo.'),
                _Outil.rogner => _aide('Tirer un coin pour rogner.'),
                null => null,
              },
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 0),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  for (final o in _outils)
                    Flexible(
                      child: Touche(
                        nom: o.nom,
                        choisi: o == _outil,
                        onTap: () => _choisis(o),
                        child: Column(
                          spacing: 6,
                          children: [
                            Container(
                              width: 50,
                              height: 50,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(color: o == _outil ? _blanc : _verre, shape: BoxShape.circle),
                              child: Ic(o.icone, taille: 24, couleur: o == _outil ? _noir : _blanc),
                            ),
                            FittedBox(child: Text(o.nom, style: style(13, 600, _blanc))),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Toile extends CustomPainter {
  _Toile(this.e, this.vue);
  final _EcranRetoucheState e;
  final Rect vue;

  @override
  void paint(Canvas canvas, Size size) => e._peint(canvas, vue, size);

  // Les gestes changent sur place : chaque reconstruction repeint.
  @override
  bool shouldRepaint(_Toile o) => true;
}

class _Rogne extends CustomPainter {
  _Rogne(this.cadre);
  final Rect cadre;

  @override
  void paint(Canvas z, Size t) {
    final r = Rect.fromLTRB(cadre.left * t.width, cadre.top * t.height, cadre.right * t.width, cadre.bottom * t.height);
    z
      ..drawPath(
        Path.combine(PathOperation.difference, Path()..addRect(Offset.zero & t), Path()..addRect(r)),
        Paint()..color = const Color(0x990B0C0F),
      )
      ..drawRect(
        r,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2
          ..color = _blanc,
      );
    for (final o in [r.topLeft, r.topRight, r.bottomLeft, r.bottomRight]) {
      z.drawCircle(o, 8, Paint()..color = _blanc);
    }
  }

  @override
  bool shouldRepaint(_Rogne o) => o.cadre != cadre;
}

/// La taille du texte, de 4 à 18 % de la largeur.
class _Taille extends StatelessWidget {
  const _Taille(this.v, this.onChange);
  static const _min = .04, _max = .18;
  final double v;
  final ValueChanged<double> onChange;

  @override
  Widget build(BuildContext context) {
    String dit(double x) => '${(x.clamp(_min, _max) * 100).round()}';
    void vers(double x) => onChange(x.clamp(_min, _max));
    return Semantics(
      container: true,
      slider: true,
      label: 'Taille du texte',
      value: dit(v),
      increasedValue: dit(v + .01),
      decreasedValue: dit(v - .01),
      onIncrease: () => vers(v + .01),
      onDecrease: () => vers(v - .01),
      child: LayoutBuilder(
        builder: (_, b) {
          final l = b.maxWidth - 26;
          void ici(Offset o) => vers(_min + (o.dx - 13) / l * (_max - _min));
          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            excludeFromSemantics: true,
            onTapDown: (d) => ici(d.localPosition),
            onHorizontalDragUpdate: (d) => ici(d.localPosition),
            child: SizedBox(
              height: 44,
              child: Stack(
                alignment: Alignment.centerLeft,
                children: [
                  Container(
                    height: 6,
                    decoration: BoxDecoration(color: const Color(0x4DFFFFFF), borderRadius: BorderRadius.circular(3)),
                  ),
                  Positioned(
                    left: l * (v - _min) / (_max - _min),
                    child: const DecoratedBox(
                      decoration: BoxDecoration(color: _blanc, shape: BoxShape.circle),
                      child: SizedBox.square(dimension: 26),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
