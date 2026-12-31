import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'lecteur.dart';

class EcranAppels extends StatefulWidget {
  const EcranAppels({super.key});
  @override
  State<EcranAppels> createState() => _EcranAppelsState();
}

enum _Tri { tous, manques, enregistres }

class _EcranAppelsState extends State<EcranAppels> {
  var _tri = _Tri.tous;
  String? _lu;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), n = s.maintenant;
    final l = [
      for (final a in s.appels)
        if (switch (_tri) {
          _Tri.tous => true,
          _Tri.manques => a.sens == SensAppel.manque,
          _Tri.enregistres => a.enregistrement != null,
        })
          a,
    ];
    void trie(_Tri t) => setState(() => _tri = t);
    return PageTitre(
      titre: 'Appels',
      fond: c.fondListe,
      sous: Padding(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            spacing: 8,
            children: [
              Filtre('Tous', choisi: _tri == _Tri.tous, onTap: () => trie(_Tri.tous)),
              Filtre(
                'Manqués',
                choisi: _tri == _Tri.manques,
                nombre: s.appels.where((a) => a.neuf && a.sens == SensAppel.manque).length,
                fondNombre: const Color(0xFFCF2F4B),
                onTap: () => trie(_Tri.manques),
              ),
              Filtre('Enregistrés', choisi: _tri == _Tri.enregistres, onTap: () => trie(_Tri.enregistres)),
            ],
          ),
        ),
      ),
      plus: Plus('phone-plus', nom: 'Nouvel appel', onTap: () {}),
      enfants: [
        if (l.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 48, 32, 0),
            child: Text('Aucun appel.', textAlign: TextAlign.center, style: style(16, 400, c.gris)),
          ),
        for (final (i, a) in l.indexed) ...[
          if (i == 0 || jour(a.heure, n) != jour(l[i - 1].heure, n))
            Titre(jour(a.heure, n), marge: EdgeInsets.fromLTRB(24, i == 0 ? 10 : 7, 24, 8)),
          _tri == _Tri.enregistres
              ? LigneEnregistrement(
                  a,
                  d: s.discussion(a.avec)!,
                  ouvert: _lu == a.id,
                  onOuvre: (o) => setState(() => _lu = o ? a.id : null),
                )
              : _LigneAppel(a, d: s.discussion(a.avec)!),
        ],
      ],
    );
  }
}

class _LigneAppel extends StatelessWidget {
  const _LigneAppel(this.a, {required this.d});
  final Appel a;
  final Discussion d;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), manque = a.sens == SensAppel.manque, ton = manque ? c.danger : c.action;
    final sort = a.sens == SensAppel.sortant;
    final dit = switch (a.sens) {
      SensAppel.manque => 'Manqué',
      SensAppel.repondeur => 'Répondeur',
      _ => dureeAppel(a.duree),
    };
    return Container(
      margin: const EdgeInsets.fromLTRB(14, 0, 14, 7),
      padding: const EdgeInsets.fromLTRB(12, 9, 12, 9),
      decoration: BoxDecoration(color: melange(c.encre, c.fondListe, .05), borderRadius: BorderRadius.circular(20)),
      child: Row(
        children: [
          AvatarDiscussion(d, moi: Donnees.lis(context).moi.id),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 1.5,
              children: [
                Text(
                  d.nom,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: style(17, 600, manque ? c.danger : c.encre).copyWith(height: 1.3),
                ),
                Text(dit, style: style(14.5, manque ? 560 : 450, manque ? c.danger : c.gris).copyWith(height: 1.4)),
              ],
            ),
          ),
          Text(hm(a.heure), style: style(13.5, 400, c.gris)),
          const SizedBox(width: 12),
          Touche(
            nom:
                'Rappeler ${d.nom}, appel${a.video ? ' vidéo' : ''} ${sort
                    ? 'sortant'
                    : manque
                    ? 'manqué'
                    : 'entrant'}',
            onTap: () {},
            retrait: .92,
            child: Container(
              width: 42,
              height: 42,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: ton.withValues(alpha: .13), shape: BoxShape.circle),
              child: Ic('${a.video ? 'video' : 'phone'}-${sort ? 'outgoing' : 'incoming'}!', taille: 23, couleur: ton),
            ),
          ),
        ],
      ),
    );
  }
}
