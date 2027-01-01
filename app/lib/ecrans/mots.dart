import 'dart:async';
import 'dart:math';

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/emoji.dart';
import '../commun/textes.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Le texte d'un message. Deux touchers choisissent un mot, dont on tire les deux bouts ; trois, tout le message.
/// Un seul bouton, Copier ; toucher ailleurs annule.
class MotsAChoisir extends StatefulWidget {
  const MotsAChoisir(this.texte, {super.key, required this.fond, required this.grand});
  final String texte;

  /// La couleur de la bulle, et si le texte n'est fait que de quelques émojis.
  final Color fond;
  final bool grand;

  @override
  State<MotsAChoisir> createState() => _MotsAChoisirState();
}

class _MotsAChoisirState extends State<MotsAChoisir> {
  static final _mot = RegExp(r'[^\s.,;:!?…«»()"]');
  final _para = GlobalKey(), _lien = LayerLink(), _dessus = OverlayPortalController(), _groupe = Object();

  /// Le texte signe par signe ; un émoji dessiné compte pour un, comme à l'écran.
  late List<String> _signes;

  /// Le début de chaque signe dans le paragraphe, et la fin du dernier.
  late List<int> _places;
  (int, int)? _choix;
  Offset _tape = Offset.zero;
  var _tapes = 0;
  Timer? _suite;

  @override
  void initState() {
    super.initState();
    _lis();
  }

  @override
  void didUpdateWidget(MotsAChoisir o) {
    super.didUpdateWidget(o);
    if (o.texte == widget.texte) return;
    _choix = null;
    _lis();
  }

  @override
  void dispose() {
    _suite?.cancel();
    super.dispose();
  }

  void _lis() {
    _signes = enSignes(widget.texte);
    var n = 0;
    _places = [for (final s in _signes) (n += estDessine(s) ? 1 : s.length) - (estDessine(s) ? 1 : s.length), n];
  }

  RenderParagraph get _p => _para.currentContext!.findRenderObject()! as RenderParagraph;

  List<TextBox> _boites(int a, int z) =>
      _p.getBoxesForSelection(TextSelection(baseOffset: _places[a], extentOffset: _places[z]));

  /// Le signe sous le doigt.
  int _signe(Offset o) {
    final k = _p.getPositionForOffset(o).offset, i = max(0, _places.lastIndexWhere((x) => x <= k));
    if (i >= _signes.length) return _signes.length - 1;
    // Entre deux signes, le paragraphe rend la place d'après : le doigt est peut-être sur celui d'avant.
    final b = _boites(i, i + 1);
    return i > 0 && (b.isEmpty || o.dx < b.first.left || o.dy < b.first.top) ? i - 1 : i;
  }

  void _touche(TapUpDetails d) {
    final l = d.localPosition;
    _tapes = _tapes > 0 && (l - _tape).distance < 26 ? _tapes + 1 : 1;
    _tape = l;
    _suite?.cancel();
    _suite = Timer(const Duration(milliseconds: 380), () => _tapes = 0);
    if (_tapes == 1) return _choisit(null);
    if (_tapes > 2) return _choisit((0, _signes.length));
    final i = _signe(l);
    bool mot(int k) => _mot.hasMatch(_signes[k]);
    if (!mot(i)) return;
    var (a, z) = (i, i + 1);
    while (a > 0 && mot(a - 1)) {
      a--;
    }
    while (z < _signes.length && mot(z)) {
      z++;
    }
    _choisit((a, z));
  }

  /// Jamais d'espace au bord : un mot de passe se copie exact.
  void _choisit((int, int)? x) {
    if (x != null) {
      var (a, z) = x;
      while (a < z && _signes[a].trim().isEmpty) {
        a++;
      }
      while (z > a && _signes[z - 1].trim().isEmpty) {
        z--;
      }
      if (a == z) return;
      x = (a, z);
    }
    if (x == _choix) return;
    setState(() => _choix = x);
    x == null ? _dessus.hide() : _dessus.show();
  }

  void _tire(Offset global, int fixe) {
    final n = _signe(_p.globalToLocal(global - const Offset(0, 14)));
    _choisit((min(n, fixe), max(n, fixe) + 1));
  }

  void _copie() {
    final (a, z) = _choix!;
    Clipboard.setData(ClipboardData(text: _signes.sublist(a, z).join()));
    _choisit(null);
    dit(context, 'Copié', icone: 'copy');
  }

  InlineSpan _span() {
    InlineSpan de(int a, int z) => avecEmojis(fine(_signes.sublist(a, z).join()), taille: 16.5, grand: widget.grand);
    final x = _choix;
    if (x == null) return avecEmojis(fine(widget.texte), taille: 16.5, grand: widget.grand);
    return TextSpan(
      children: [
        de(0, x.$1),
        TextSpan(
          style: TextStyle(color: widget.fond),
          children: [de(x.$1, x.$2)],
        ),
        de(x.$2, _signes.length),
      ],
    );
  }

  /// Les deux bouts, et le bouton qui pend au second, du côté où il y a la place.
  Widget _bouts(BuildContext context) => LayoutBuilder(
    builder: (context, ecran) {
      final x = _choix;
      if (x == null) return const SizedBox();
      final b = _boites(x.$1, x.$2);
      if (b.isEmpty) return const SizedBox();
      final de = b.first,
          a = b.last,
          place = _p.localToGlobal(Offset(a.right, 0)).dx,
          serre = ecran.maxWidth - place < 92;
      Widget bout(double gauche, TextBox l, int fixe, {required bool debut}) => Positioned(
        left: gauche - 18,
        top: l.top - 18,
        width: 36,
        height: l.bottom - l.top + 36,
        child: _Bout(fond: widget.fond, debut: debut, onTire: (o) => _tire(o, fixe)),
      );
      return TapRegion(
        groupId: _groupe,
        child: CompositedTransformFollower(
          link: _lien,
          showWhenUnlinked: false,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              bout(de.left, de, x.$2 - 1, debut: true),
              bout(a.right, a, x.$1, debut: false),
              Positioned(
                left: serre ? a.right - 90 : a.right,
                top: a.bottom - 1,
                width: 90,
                child: Align(
                  alignment: serre ? Alignment.topRight : Alignment.topLeft,
                  child: Touche(
                    nom: 'Copier la sélection',
                    onTap: _copie,
                    child: Padding(
                      padding: const EdgeInsets.only(bottom: 20),
                      child: Container(
                        height: 23,
                        padding: const EdgeInsets.only(left: 7, right: 9),
                        decoration: BoxDecoration(
                          color: encreDe(context),
                          borderRadius: BorderRadius.only(
                            topLeft: Radius.circular(serre ? 12 : 0),
                            topRight: Radius.circular(serre ? 0 : 12),
                            bottomLeft: const Radius.circular(12),
                            bottomRight: const Radius.circular(12),
                          ),
                          boxShadow: const [BoxShadow(color: Color(0x2E000000), blurRadius: 9, offset: Offset(0, 3))],
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          spacing: 4,
                          children: [
                            Ic('copy', taille: 13, couleur: widget.fond),
                            Text('Copier', textScaler: TextScaler.noScaling, style: style(12.5, 680, widget.fond)),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    },
  );

  @override
  Widget build(BuildContext context) => TapRegion(
    groupId: _groupe,
    onTapOutside: _choix == null ? null : (_) => _choisit(null),
    child: OverlayPortal(
      controller: _dessus,
      overlayChildBuilder: _bouts,
      child: CompositedTransformTarget(
        link: _lien,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          excludeFromSemantics: true,
          onTapUp: _touche,
          child: CustomPaint(
            painter: _choix == null ? null : _Fond(() => _boites(_choix!.$1, _choix!.$2), _choix!, encreDe(context)),
            child: Text.rich(key: _para, _span()),
          ),
        ),
      ),
    ),
  );
}

class _Fond extends CustomPainter {
  _Fond(this.boites, this.choix, this.couleur);
  final List<TextBox> Function() boites;
  final (int, int) choix;
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    for (final b in boites()) {
      z.drawRect(b.toRect(), Paint()..color = couleur);
    }
  }

  @override
  bool shouldRepaint(_Fond o) => o.choix != choix;
}

class _Bout extends StatelessWidget {
  const _Bout({required this.fond, required this.debut, required this.onTire});
  final Color fond;
  final bool debut;
  final ValueChanged<Offset> onTire;

  @override
  Widget build(BuildContext context) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    excludeFromSemantics: true,
    onPanUpdate: (d) => onTire(d.globalPosition),
    child: Stack(
      clipBehavior: Clip.none,
      children: [
        Positioned(
          left: debut ? 15.5 : 18,
          top: 18,
          bottom: 18,
          width: 2.5,
          child: ColoredBox(color: encreDe(context)),
        ),
        if (debut)
          Positioned(
            left: 8.25,
            top: 4,
            child: Container(
              width: 17,
              height: 17,
              decoration: BoxDecoration(
                color: encreDe(context),
                shape: BoxShape.circle,
                border: Border.all(color: fond, width: 2.5),
              ),
            ),
          ),
      ],
    ),
  );
}
