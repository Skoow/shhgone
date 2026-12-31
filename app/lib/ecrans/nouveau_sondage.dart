import 'package:flutter/widgets.dart';

import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/segments.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';

Future<void> nouveauSondage(BuildContext context, Discussion d) => feuille(
  context,
  titre: 'Nouveau sondage',
  info:
      "Le sondage reste affiché jusqu'à la fin du vote, même si les messages s'effacent avant. "
      "Il s'efface ensuite comme les autres.",
  contenu: (_) => _Sondage(d),
);

class _Sondage extends StatefulWidget {
  const _Sondage(this.d);
  final Discussion d;

  @override
  State<_Sondage> createState() => _SondageState();
}

class _SondageState extends State<_Sondage> {
  static const _max = 6;
  static const _durees = [
    ('1 h', Duration(hours: 1)),
    ('1 jour', Duration(days: 1)),
    ('3 jours', Duration(days: 3)),
    ('7 jours', Duration(days: 7)),
  ];
  final _question = TextEditingController(), _reponses = [TextEditingController(), TextEditingController()];
  var _plusieurs = false, _cache = false, _duree = 1;

  @override
  void dispose() {
    for (final t in [_question, ..._reponses]) {
      t.dispose();
    }
    super.dispose();
  }

  List<String> get _dites => [
    for (final r in _reponses)
      if (r.text.trim().isNotEmpty) r.text.trim(),
  ];

  // Une case vide attend toujours au bout.
  void _relit(String _) => setState(() {
    if (_reponses.last.text.trim().isNotEmpty && _reponses.length < _max) _reponses.add(TextEditingController());
  });

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), s = Donnees.lis(context), l = _dites;
    final pret = _question.text.trim().isNotEmpty && l.length > 1 && l.toSet().length == l.length;
    Widget case_(TextEditingController t, String indice, {int max = 60, bool gros = false}) => Container(
      constraints: BoxConstraints(minHeight: gros ? 58 : 50),
      alignment: Alignment.centerLeft,
      child: Champ(
        texte: t,
        indice: indice,
        max: max,
        taille: gros ? 20 : 16.5,
        graisse: gros ? 650 : 400,
        onChanged: _relit,
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              case_(_question, 'Poser une question', max: 120, gros: true),
              for (final (i, r) in _reponses.indexed) ...[
                ColoredBox(color: c.trait, child: const SizedBox(height: 1)),
                case_(r, 'Réponse ${i + 1}'),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),
        Groupe(marge: 0, [
          Ligne(
            'check',
            'Plusieurs réponses',
            coche: _plusieurs,
            onTap: () => setState(() => _plusieurs = !_plusieurs),
          ),
          Ligne(
            'eye-slash',
            'Résultats à la fin du vote',
            coche: _cache,
            onTap: () => setState(() => _cache = !_cache),
          ),
        ]),
        const Titre('Durée du vote', marge: EdgeInsets.fromLTRB(6, 16, 6, 8)),
        Segments([for (final (n, _) in _durees) n], choisi: _duree, onChoix: (i) => setState(() => _duree = i)),
        const SizedBox(height: 16),
        Gros(
          'Envoyer',
          onTap: !pret
              ? null
              : () {
                  s.ecris(
                    widget.d.id,
                    Sondage(
                      _question.text.trim(),
                      [for (final r in l) Reponse(r, const {})],
                      ouvert: s.maintenant,
                      fin: s.maintenant.add(_durees[_duree].$2),
                      plusieurs: _plusieurs,
                      cache: _cache,
                      inscrits: widget.d.membres.length,
                    ),
                  );
                  Navigator.of(context).pop();
                },
        ),
      ],
    );
  }
}
