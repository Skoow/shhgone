import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/feuille.dart';
import '../commun/tant_que.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';

/// Qui a réagi : tout, ou un seul émoji. Un canal cache ses lecteurs, sauf à ses administrateurs.
void quiReagit(BuildContext context, Discussion d, Message m) {
  if (!d.ecrit(Donnees.lis(context).moi.id)) {
    return dit(context, 'Dans un canal, personne ne voit qui réagit', icone: 'eye-slash');
  }
  feuille<void>(context, titre: 'Réactions', tant: messageLa(d.id, m.id), contenu: (_) => _Qui(d.id, m.id));
}

class _Qui extends StatefulWidget {
  const _Qui(this.discussion, this.message);
  final String discussion, message;
  @override
  State<_Qui> createState() => _QuiState();
}

class _QuiState extends State<_Qui> {
  String? _seul;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context);
    final l = s.messages(widget.discussion).where((m) => m.id == widget.message).firstOrNull?.reactions ?? const {};
    final poses = [
      for (final MapEntry(key: id, value: l) in l.entries)
        for (final e in l) (id, e),
    ];
    final nb = <String, int>{};
    for (final (_, e) in poses) {
      nb[e] = (nb[e] ?? 0) + 1;
    }
    final seul = nb.containsKey(_seul) ? _seul : null;
    Widget filtre(String? e, int n) {
      final oui = e == seul, encre = oui ? c.sur : c.encre;
      return Touche(
        nom: e == null ? 'Toutes, $n' : '${tousEmojis[e]?.$1 ?? e}, $n',
        choisi: oui,
        onTap: () => setState(() => _seul = e),
        child: Container(
          height: 42,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          decoration: BoxDecoration(color: oui ? c.action : c.creux, borderRadius: BorderRadius.circular(21)),
          child: Row(
            spacing: 6,
            children: [
              if (e == null) Text('Toutes', style: style(16, 560, encre)) else Emoji(e, taille: 22),
              Text('$n', style: style(16, 700, encre)),
            ],
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            spacing: 8,
            children: [filtre(null, poses.length), for (final MapEntry(key: e, value: n) in nb.entries) filtre(e, n)],
          ),
        ),
        const SizedBox(height: 12),
        for (final (id, e) in poses)
          if (seul == null || e == seul)
            if (s.personne(id) case final p?)
              ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 60),
                child: Row(
                  spacing: 14,
                  children: [
                    Avatar(p, taille: 42, bouclier: false),
                    Expanded(child: Text(id == s.moi.id ? 'Vous' : p.nom, style: style(16, 560, c.encre))),
                    Emoji(e, taille: 26),
                  ],
                ),
              ),
      ],
    );
  }
}
