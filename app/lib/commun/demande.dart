import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import 'composants.dart';
import 'feuille.dart';

/// Demande confirmation d'un geste qui ne se rattrape pas : revenir à gauche, le faire à droite.
Future<bool> sur(BuildContext context, String titre, String texte, String oui) async =>
    await feuille<bool>(
      context,
      titre: titre,
      contenu: (f) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(texte, style: style(15.5, 400, Th.of(f).gris).copyWith(height: 1.45)),
          const SizedBox(height: 18),
          Row(
            spacing: 10,
            children: [
              Expanded(
                child: Gros('Annuler', petit: true, genre: Genre.doux, onTap: () => Navigator.of(f).pop(false)),
              ),
              Expanded(
                child: Gros(oui, petit: true, genre: Genre.danger, onTap: () => Navigator.of(f).pop(true)),
              ),
            ],
          ),
        ],
      ),
    ) ??
    false;

/// Des explications : un mot, puis ce qu'il veut dire.
class Definitions extends StatelessWidget {
  const Definitions(this.l, {super.key});
  final List<(String, String)> l;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (mot, dit) in l) ...[
          Text(mot, style: style(16, 600, c.encre)),
          Padding(
            padding: const EdgeInsets.only(top: 2, bottom: 14),
            child: Text(dit, style: style(15.5, 400, c.gris).copyWith(height: 1.4)),
          ),
        ],
      ],
    );
  }
}

/// Une ligne qui se touche dans une feuille.
class Geste extends StatelessWidget {
  const Geste(this.texte, {super.key, required this.onTap, this.danger = false});
  final String texte;
  final VoidCallback? onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Opacity(
      opacity: onTap == null ? .45 : 1,
      child: Touche(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 54),
          alignment: Alignment.centerLeft,
          child: Text(texte, style: style(16, 500, danger ? c.danger : c.encre)),
        ),
      ),
    );
  }
}
