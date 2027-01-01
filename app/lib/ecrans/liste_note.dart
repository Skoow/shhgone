import 'package:flutter/widgets.dart';

import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Une liste à cocher, neuve ou déjà dans mes notes.
Future<void> listeNote(BuildContext context, [Message? note]) =>
    feuille(context, titre: note == null ? 'Nouvelle liste' : 'Modifier la liste', contenu: (_) => _Edition(note));

class _Edition extends StatefulWidget {
  const _Edition(this.note);
  final Message? note;
  @override
  State<_Edition> createState() => _EditionState();
}

class _EditionState extends State<_Edition> {
  late final (String, List<(String, bool)>) _avant = widget.note?.liste ?? ('', const []);
  late final _titre = TextEditingController(text: _avant.$1);
  late final _lignes = [
    for (final (t, oui) in _avant.$2) (TextEditingController(text: t), oui),
    (TextEditingController(), false),
    if (widget.note == null) (TextEditingController(), false),
  ];

  @override
  void dispose() {
    _titre.dispose();
    for (final (t, _) in _lignes) {
      t.dispose();
    }
    super.dispose();
  }

  // Une ligne vide attend toujours au bout.
  void _relit([String _ = '']) => setState(() {
    if (_lignes.length < Message.lignesMax && (_lignes.isEmpty || _lignes.last.$1.text.trim().isNotEmpty)) {
      _lignes.add((TextEditingController(), false));
    }
  });

  void _ote(int i) {
    final t = _lignes.removeAt(i).$1;
    WidgetsBinding.instance.addPostFrameCallback((_) => t.dispose());
    _relit();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final l = [
      for (final (t, oui) in _lignes)
        if (t.text.trim().isNotEmpty) (t.text.trim(), oui),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.only(left: 16, top: 6, bottom: 6),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                constraints: const BoxConstraints(minHeight: 58),
                padding: const EdgeInsets.only(right: 16),
                alignment: Alignment.centerLeft,
                child: Champ(texte: _titre, indice: 'Titre', max: 60, taille: 20, graisse: 650),
              ),
              for (final (i, (t, oui)) in _lignes.indexed)
                DecoratedBox(
                  key: ObjectKey(t),
                  decoration: BoxDecoration(
                    border: Border(top: BorderSide(color: c.trait)),
                  ),
                  child: Row(
                    spacing: 11,
                    children: [
                      Coche(oui, trait: c.encre.withValues(alpha: .3), plein: c.action, sur: c.sur),
                      Expanded(
                        child: Container(
                          constraints: const BoxConstraints(minHeight: 50),
                          alignment: Alignment.centerLeft,
                          child: Champ(texte: t, indice: 'Ligne ${i + 1}', max: 80, onChanged: _relit),
                        ),
                      ),
                      // La dernière, vide, revient toujours.
                      if (i < _lignes.length - 1 || t.text.isNotEmpty)
                        Touche(
                          nom: 'Retirer la ligne ${i + 1}',
                          onTap: () => _ote(i),
                          child: SizedBox.square(
                            dimension: 44,
                            child: Center(child: Ic('x', taille: 16, couleur: c.gris)),
                          ),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Gros(
          widget.note == null ? 'Ajouter' : 'Enregistrer',
          onTap: l.isEmpty
              ? null
              : () {
                  Donnees.lis(context).poseListe(_titre.text.trim(), l, note: widget.note?.id);
                  Navigator.of(context).pop();
                },
        ),
      ],
    );
  }
}

/// La liste dans sa bulle ; un toucher coche ou décoche.
class ListeACocher extends StatelessWidget {
  const ListeACocher(this.note, {super.key, required this.fond, required this.encre, required this.actif});
  final Message note;
  final Color fond, encre;
  final bool actif;

  @override
  Widget build(BuildContext context) {
    final (titre, lignes) = note.liste!;
    return ConstrainedBox(
      constraints: BoxConstraints(minWidth: (MediaQuery.sizeOf(context).width * .56).clamp(0, 212)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (titre.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(titre, style: style(17, 650, encre)),
            ),
          for (final (i, (t, oui)) in lignes.indexed)
            Touche(
              nom: t,
              coche: oui,
              retrait: .98,
              onTap: actif ? () => Donnees.lis(context).cocheNote(note.id, i, !oui) : null,
              child: Container(
                constraints: const BoxConstraints(minHeight: 40),
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 11,
                  children: [
                    Coche(oui, trait: encre.withValues(alpha: .7), plein: encre, sur: fond),
                    Flexible(
                      child: Opacity(
                        opacity: oui ? .72 : 1,
                        child: Text(
                          t,
                          style: style(16, 400, encre).copyWith(
                            height: 1.25,
                            decoration: oui ? TextDecoration.lineThrough : null,
                            decorationColor: encre,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class Coche extends StatelessWidget {
  const Coche(this.oui, {super.key, required this.trait, required this.plein, required this.sur});
  final bool oui;
  final Color trait, plein, sur;

  @override
  Widget build(BuildContext context) => AnimatedContainer(
    duration: t2,
    width: 22,
    height: 22,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: oui ? plein : plein.withValues(alpha: 0),
      border: Border.all(color: oui ? plein : trait, width: 1.8),
      shape: BoxShape.circle,
    ),
    child: oui ? Ic('check', taille: 13, couleur: sur) : null,
  );
}
