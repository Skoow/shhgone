import 'package:flutter/widgets.dart';

import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'fiche.dart';
import 'lecteur.dart';

/// Le téléphone ou la caméra, et la flèche qui entre ou sort.
String iconeAppel(Appel a) =>
    '${a.video ? 'video' : 'phone'}-${a.sens == SensAppel.sortant ? 'outgoing' : 'incoming'}!';

String motAppel(Appel a) =>
    'Appel${a.video ? ' vidéo' : ''} ${switch (a.sens) {
      SensAppel.sortant => 'sortant',
      SensAppel.manque => 'manqué',
      _ => 'entrant',
    }}';

/// Le sens d'un appel, puis un petit trait et sa durée.
class SensDuree extends StatelessWidget {
  const SensDuree(this.a, {super.key, required this.groupe});
  final Appel a;
  final bool groupe;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), manque = a.sens == SensAppel.manque;
    final sens = switch (a.sens) {
      SensAppel.manque => 'Manqué',
      SensAppel.repondeur => 'Répondeur',
      _ when groupe => 'Groupe',
      SensAppel.entrant => 'Entrant',
      SensAppel.sortant => 'Sortant',
    };
    return Text.rich(
      TextSpan(
        children: [
          TextSpan(text: sens, style: style(14.5, 560, manque ? c.danger : c.encre.withValues(alpha: .78))),
          if (a.duree > Duration.zero) ...[
            WidgetSpan(
              alignment: PlaceholderAlignment.middle,
              child: Container(
                width: 9,
                height: 1.5,
                margin: const EdgeInsets.symmetric(horizontal: 7),
                color: c.gris.withValues(alpha: .7),
              ),
            ),
            TextSpan(text: dureeAppel(a.duree), style: style(14.5, 450, c.gris)),
          ],
        ],
      ),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: const TextStyle(height: 1.4),
    );
  }
}

/// Tous les appels avec une personne ou un groupe : les enregistrés d'abord.
class EcranHistorique extends StatefulWidget {
  const EcranHistorique(this.id, {super.key});
  final String id;

  @override
  State<EcranHistorique> createState() => _EcranHistoriqueState();
}

class _EcranHistoriqueState extends State<EcranHistorique> {
  String? _lu;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), d = s.discussion(widget.id);
    if (d == null) return ColoredBox(color: c.fond);
    final l = s.appels.where((a) => a.avec == d.id).toList(), e = l.where((a) => a.enregistrement != null).toList();
    String accord(int n, String mot) => '$n $mot${n > 1 ? 's' : ''}';
    return PageTitre(
      titre: 'Appels',
      retour: true,
      onglets: false,
      enfants: [
        EntetePersonne(
          d,
          sous: '${accord(l.length, 'appel')}${e.isEmpty ? '' : ', ${accord(e.length, 'enregistré')}'}',
        ),
        if (e.isNotEmpty)
          Groupe(titre: 'Enregistrés', filet: 0, [
            for (final a in e)
              Padding(
                key: ValueKey(a.id),
                padding: const EdgeInsets.fromLTRB(16, 12, 14, 12),
                child: PisteEnregistrement(
                  a,
                  ouvert: _lu == a.id,
                  onOuvre: (o) => setState(() => _lu = o ? a.id : null),
                ),
              ),
          ]),
        Groupe(titre: 'Tous les appels', [
          for (final a in l)
            Semantics(
              label: motAppel(a),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 9, 16, 9),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 1,
                        children: [
                          Text(
                            '${jour(a.heure, s.maintenant)}, ${hm(a.heure)}',
                            style: style(16, 500, c.encre).copyWith(height: 1.28),
                          ),
                          SensDuree(a, groupe: d.groupe),
                        ],
                      ),
                    ),
                    SizedBox(
                      width: 34,
                      child: Center(
                        child: Ic(iconeAppel(a), taille: 21, couleur: a.sens == SensAppel.manque ? c.danger : c.gris),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ]),
      ],
    );
  }
}
