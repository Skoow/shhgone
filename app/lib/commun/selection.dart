import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import 'composants.dart';

/// Couper, copier, coller, tout prendre. Sur iPhone, le menu du système, qui colle sans demander.
Widget menuChamp(BuildContext context, EditableTextState e) {
  if (defaultTargetPlatform == TargetPlatform.iOS && SystemContextMenu.isSupportedByField(e)) {
    return SystemContextMenu.editableText(editableTextState: e);
  }
  final c = Th.of(context), a = e.contextMenuAnchors, l = [for (final b in e.contextMenuButtonItems) (_nom(b.type), b)];
  final haut = MediaQuery.paddingOf(context).top + 8;
  return Padding(
    padding: EdgeInsets.fromLTRB(8, haut, 8, 8),
    child: CustomSingleChildLayout(
      delegate: TextSelectionToolbarLayoutDelegate(
        anchorAbove: a.primaryAnchor - Offset(8, haut + 8),
        anchorBelow: (a.secondaryAnchor ?? a.primaryAnchor) - Offset(8, haut - 8),
      ),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: c.carte,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: c.trait),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final (nom, b) in l)
              if (nom != null)
                Touche(
                  onTap: b.onPressed,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 12),
                    child: Text(nom, style: style(15, 500, c.encre).copyWith(height: 1.3)),
                  ),
                ),
          ],
        ),
      ),
    ),
  );
}

String? _nom(ContextMenuButtonType t) => switch (t) {
  ContextMenuButtonType.cut => 'Couper',
  ContextMenuButtonType.copy => 'Copier',
  ContextMenuButtonType.paste => 'Coller',
  ContextMenuButtonType.selectAll => 'Tout',
  // Ni recherche, ni partage, ni traduction du système : le texte ne quitte pas l'app sans être copié.
  _ => null,
};

/// Les deux bouts d'une sélection.
class Poignees extends TextSelectionControls with TextSelectionHandleControls {
  static const _rond = 14.0;

  @override
  Size getHandleSize(double textLineHeight) => Size(_rond, textLineHeight + _rond);

  @override
  Offset getHandleAnchor(TextSelectionHandleType type, double textLineHeight) =>
      Offset(_rond / 2, type == TextSelectionHandleType.left ? textLineHeight + _rond : textLineHeight);

  @override
  Widget buildHandle(
    BuildContext context,
    TextSelectionHandleType type,
    double textLineHeight, [
    VoidCallback? onTap,
  ]) => CustomPaint(size: getHandleSize(textLineHeight), painter: _Bout(type, Th.of(context).action, textLineHeight));
}

class _Bout extends CustomPainter {
  _Bout(this.type, this.couleur, this.ligne);
  final TextSelectionHandleType type;
  final Color couleur;
  final double ligne;

  @override
  void paint(Canvas z, Size t) {
    const r = Poignees._rond / 2;
    final p = Paint()..color = couleur;
    if (type == TextSelectionHandleType.collapsed) {
      z.drawCircle(Offset(r, ligne + r), r, p);
      return;
    }
    final haut = type == TextSelectionHandleType.left;
    z
      ..drawRect(Rect.fromLTWH(r - 1, haut ? r : 0, 2, ligne + r), p)
      ..drawCircle(Offset(r, haut ? r : ligne + r), 5, p);
  }

  @override
  bool shouldRepaint(_Bout o) => o.type != type || o.couleur != couleur || o.ligne != ligne;
}
