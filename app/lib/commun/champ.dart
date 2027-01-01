import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'composants.dart';
import 'selection.dart';

/// Un champ de texte, sans décor : le même partout.
class Champ extends StatefulWidget {
  const Champ({
    super.key,
    required this.texte,
    required this.indice,
    this.foyer,
    this.taille = 16.5,
    this.lignes = 1,
    this.onChanged,
    this.onValide,
    this.max,
    this.nom,
    this.couleur,
    this.couleurIndice,
    this.envoie = false,
    this.graisse = 400,
    this.suggestions = true,
    this.clavier,
    this.filtres = const [],
    this.centre = false,
  });
  final TextEditingController texte;
  final String indice;
  final FocusNode? foyer;
  final double taille, graisse;
  final int lignes;
  final int? max;
  final ValueChanged<String>? onChanged, onValide;
  final String? nom;
  final Color? couleur, couleurIndice;

  /// La touche du clavier envoie.
  final bool envoie;

  final TextInputType? clavier;
  final List<TextInputFormatter> filtres;
  final bool centre;

  /// Coupé : le clavier n'apprend rien de ce qui est tapé (nom de compte, code).
  final bool suggestions;

  @override
  State<Champ> createState() => _ChampState();
}

class _ChampState extends State<Champ> implements TextSelectionGestureDetectorBuilderDelegate {
  late final _foyer = widget.foyer ?? FocusNode();
  late final _gestes = TextSelectionGestureDetectorBuilder(delegate: this);
  static final _poignees = Poignees();

  @override
  final editableTextKey = GlobalKey<EditableTextState>();
  @override
  bool get forcePressEnabled => false;
  @override
  bool get selectionEnabled => true;

  @override
  void dispose() {
    if (widget.foyer == null) _foyer.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context),
        w = widget,
        s = DefaultTextStyle.of(context).style
            .merge(style(w.taille, w.graisse, w.couleur ?? c.encre))
            .copyWith(height: 1.35);
    return Semantics(
      textField: true,
      label: w.nom ?? w.indice,
      child: _gestes.buildGestureDetector(
        behavior: HitTestBehavior.opaque,
        child: ValueListenableBuilder(
          valueListenable: w.texte,
          builder: (_, v, _) => Stack(
            alignment: w.centre ? Alignment.center : AlignmentDirectional.topStart,
            children: [
              if (v.text.isEmpty)
                w.indice.contains(' ')
                    ? ExcludeSemantics(
                        child: Text(
                          w.indice,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: s.copyWith(color: w.couleurIndice ?? c.gris),
                        ),
                      )
                    : Positioned.fill(
                        child: ExcludeSemantics(
                          child: Entier(
                            w.indice,
                            cale: w.centre ? Alignment.center : Alignment.centerLeft,
                            style: s.copyWith(color: w.couleurIndice ?? c.gris),
                          ),
                        ),
                      ),
              EditableText(
                key: editableTextKey,
                controller: w.texte,
                focusNode: _foyer,
                style: s,
                keyboardType: w.clavier,
                textInputAction: w.envoie ? TextInputAction.send : null,
                textAlign: w.centre ? TextAlign.center : TextAlign.start,
                cursorColor: w.couleur ?? c.action,
                backgroundCursorColor: c.gris,
                selectionColor: c.action.withValues(alpha: .25),
                keyboardAppearance: c.nuit ? Brightness.dark : Brightness.light,
                minLines: 1,
                maxLines: w.lignes,
                inputFormatters: [...w.filtres, if (w.max != null) LengthLimitingTextInputFormatter(w.max)],
                onChanged: w.onChanged,
                onSubmitted: w.onValide,
                rendererIgnoresPointer: true,
                selectionControls: _poignees,
                contextMenuBuilder: menuChamp,
                showSelectionHandles: v.text.isNotEmpty,
                autocorrect: w.suggestions,
                enableSuggestions: w.suggestions,
                enableIMEPersonalizedLearning: false,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Le fond d'un champ posé dans une feuille ou une page.
class Case extends StatelessWidget {
  const Case({super.key, required this.child, this.icone, this.fond});
  final Widget child;
  final String? icone;
  final Color? fond;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      constraints: const BoxConstraints(minHeight: 52),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
      decoration: BoxDecoration(color: fond ?? c.creux, borderRadius: BorderRadius.circular(26)),
      child: Row(
        children: [
          if (icone != null) ...[
            const SizedBox(width: 14),
            Ic(icone!, taille: 20, couleur: c.gris),
            const SizedBox(width: 10),
          ],
          Expanded(child: child),
        ],
      ),
    );
  }
}

/// La barre de recherche, en haut des discussions et des contacts.
class Recherche extends StatelessWidget {
  const Recherche({
    super.key,
    required this.texte,
    required this.indice,
    this.fond,
    this.fins = const [],
    this.marge = 16,
    this.onChanged,
    this.onValide,
  });
  final TextEditingController texte;
  final String indice;
  final Color? fond;

  /// À droite du champ.
  final List<Widget> fins;
  final double marge;
  final ValueChanged<String>? onChanged, onValide;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final champ = Container(
      constraints: const BoxConstraints(minHeight: 44),
      padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
      decoration: BoxDecoration(color: fond ?? c.creux, borderRadius: BorderRadius.circular(22)),
      child: Row(
        children: [
          Ic('magnifying-glass', taille: 20, couleur: c.gris),
          const SizedBox(width: 10),
          Expanded(
            child: Champ(texte: texte, indice: indice, onChanged: onChanged, onValide: onValide, suggestions: false),
          ),
          ValueListenableBuilder(
            valueListenable: texte,
            builder: (_, v, _) => v.text.isEmpty
                ? const SizedBox(width: 8)
                : Touche(
                    nom: 'Effacer la recherche',
                    onTap: () {
                      texte.clear();
                      onChanged?.call('');
                    },
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      child: Ic('x', taille: 17, couleur: c.gris),
                    ),
                  ),
          ),
        ],
      ),
    );
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: marge),
      child: fins.isEmpty
          ? champ
          : Row(
              spacing: 8,
              children: [
                Expanded(child: champ),
                ...fins,
              ],
            ),
    );
  }
}

/// Minuscules et sans accents, pour chercher.
String nu(String s) {
  const de = 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ',
      a = [
        'a',
        'a',
        'a',
        'a',
        'a',
        'a',
        'c',
        'e',
        'e',
        'e',
        'e',
        'i',
        'i',
        'i',
        'i',
        'n',
        'o',
        'o',
        'o',
        'o',
        'o',
        'u',
        'u',
        'u',
        'u',
        'y',
        'y',
        'oe',
        'ae',
      ];
  return s.toLowerCase().split('').map((x) => de.contains(x) ? a[de.indexOf(x)] : x).join();
}
