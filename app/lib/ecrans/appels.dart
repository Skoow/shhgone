import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'appel.dart';
import 'historique.dart';
import 'lecteur.dart';
import 'nouveau.dart';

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
    final appels = s.appels.where((a) => !s.cachee(a.avec));
    final l = [
      for (final a in appels)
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
      sous: Padding(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            spacing: 8,
            children: [
              Filtre('Tous', fond: c.carte, choisi: _tri == _Tri.tous, onTap: () => trie(_Tri.tous)),
              Filtre(
                'Manqués',
                fond: c.carte,
                choisi: _tri == _Tri.manques,
                nombre: appels.where((a) => a.neuf && a.sens == SensAppel.manque).length,
                fondNombre: const Color(0xFFCF2F4B),
                onTap: () => trie(_Tri.manques),
              ),
              Filtre(
                'Enregistrés',
                fond: c.carte,
                choisi: _tri == _Tri.enregistres,
                onTap: () => trie(_Tri.enregistres),
              ),
            ],
          ),
        ),
      ),
      plus: Plus(
        'phone-plus',
        nom: 'Nouvel appel',
        onTap: () => choisisContact(context, 'Nouvel appel', (p) => appelle(context, p.id)),
      ),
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
              ? _Fond(
                  child: PisteEnregistrement(
                    a,
                    key: ValueKey(a.id),
                    de: s.discussion(a.avec)!,
                    ouvert: _lu == a.id,
                    onOuvre: (o) => setState(() => _lu = o ? a.id : null),
                  ),
                )
              : _LigneAppel(a, d: s.discussion(a.avec)!),
        ],
      ],
    );
  }
}

/// La carte d'une ligne d'appel.
class _Fond extends StatelessWidget {
  const _Fond({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      margin: const EdgeInsets.fromLTRB(14, 0, 14, 7),
      padding: const EdgeInsets.fromLTRB(12, 9, 12, 9),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(20)),
      child: child,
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
    return Touche(
      retrait: .985,
      onTap: () => va(context, (_) => EcranHistorique(d.id)),
      child: _Fond(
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
                  SensDuree(a, groupe: d.groupe),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              spacing: 5,
              children: [
                Touche(
                  nom: '${motAppel(a)}. Rappeler ${d.nom}',
                  onTap: () => appelle(context, d.id, video: a.video),
                  retrait: .92,
                  child: Container(
                    width: 32,
                    height: 32,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: ton.withValues(alpha: .13), shape: BoxShape.circle),
                    child: Ic(iconeAppel(a), taille: 18, couleur: ton),
                  ),
                ),
                Text(hm(a.heure), style: style(12.5, 400, c.gris).copyWith(height: 1.2)),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
