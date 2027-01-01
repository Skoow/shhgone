import 'package:flutter/widgets.dart';

import '../commun/anneau.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/temps.dart';
import '../commun/textes.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Le sondage dans le fil : la part des votes remplit chaque réponse, la mienne est cochée.
class CarteSondage extends StatelessWidget {
  const CarteSondage(this.s, {super.key, required this.fond, required this.onVote});
  final Sondage s;
  final Color fond;
  final ValueChanged<int>? onVote;

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    final src = Donnees.of(context), moi = src.moi.id, n = src.maintenant, fini = !s.fin.isAfter(n);
    final cache = s.cache && !fini, total = s.votants;
    final plus = s.reponses.fold(1, (m, r) => r.votants.length > m ? r.votants.length : m);
    return ConstrainedBox(
      constraints: BoxConstraints(maxWidth: (MediaQuery.sizeOf(context).width * .68).clamp(200, 268)),
      child: SizedBox(
        width: 268,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: 4),
            Text(fine(s.question), style: style(17, 700).copyWith(height: 1.3)),
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              spacing: 10,
              children: [
                Text(
                  s.plusieurs ? 'Plusieurs réponses' : 'Une seule réponse',
                  style: style(13.5, 400, k.withValues(alpha: 0.80), .1).copyWith(height: 1.5),
                ),
                Text(
                  '$total votant${total > 1 ? 's' : ''} sur ${s.inscrits}',
                  style: style(13.5, 600, k.withValues(alpha: 0.90)).copyWith(height: 1.5),
                ),
              ],
            ),
            const SizedBox(height: 12),
            for (final (i, r) in s.reponses.indexed)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: _Reponse(
                  r,
                  fond: fond,
                  mienne: r.votants.contains(moi),
                  part: cache || total == 0 ? 0 : r.votants.length / total,
                  nombre: cache ? 0 : r.votants.length,
                  plusieurs: s.plusieurs,
                  gagne: fini && r.votants.length == plus,
                  onTap: fini || onVote == null ? null : () => onVote!(i),
                ),
              ),
            const SizedBox(height: 3),
            Align(
              alignment: Alignment.centerLeft,
              child: CustomPaint(
                foregroundPainter: fini
                    ? null
                    : ContourTemps(
                        s.fin.difference(n).inSeconds / s.fin.difference(s.ouvert).inSeconds,
                        k,
                        trait: 1.8,
                        rayon: 13,
                        change: false,
                      ),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 5),
                  decoration: BoxDecoration(color: k.withValues(alpha: 0.13), borderRadius: BorderRadius.circular(14)),
                  child: Text(
                    fini ? 'Terminé' : '${s.cache ? 'Résultats' : 'Fin'} ${finLe(s.fin, n)}',
                    style: style(13, 600, k, .1).copyWith(height: 1.35),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Reponse extends StatelessWidget {
  const _Reponse(
    this.r, {
    required this.fond,
    required this.mienne,
    required this.part,
    required this.nombre,
    required this.plusieurs,
    required this.gagne,
    required this.onTap,
  });
  final Reponse r;
  final Color fond;
  final bool mienne, plusieurs, gagne;
  final double part;
  final int nombre;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    return Touche(
      onTap: onTap,
      coche: mienne,
      nom: '${r.texte}${nombre > 0 ? ', $nombre ${nombre > 1 ? 'votes' : 'vote'}' : ''}',
      child: ClipRRect(
        borderRadius: BorderRadius.circular(15),
        child: Container(
          color: k.withValues(alpha: 0.11),
          foregroundDecoration: mienne
              ? BoxDecoration(
                  borderRadius: BorderRadius.circular(15),
                  border: Border.all(color: k, width: 1.5),
                )
              : null,
          child: Stack(
            children: [
              Positioned.fill(
                child: AnimatedFractionallySizedBox(
                  duration: t3,
                  curve: vite,
                  alignment: Alignment.centerLeft,
                  widthFactor: part,
                  child: ColoredBox(color: k.withValues(alpha: 0.19)),
                ),
              ),
              Container(
                constraints: const BoxConstraints(minHeight: 46),
                padding: const EdgeInsets.fromLTRB(12, 7, 14, 7),
                child: Row(
                  children: [
                    AnimatedContainer(
                      duration: t2,
                      width: 22,
                      height: 22,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: mienne ? k : const Color(0x00FFFFFF),
                        borderRadius: BorderRadius.circular(plusieurs ? 7 : 11),
                        border: Border.all(color: mienne ? k : k.withValues(alpha: 0.55), width: 1.4),
                      ),
                      child: mienne ? Ic('check', taille: 15, couleur: fond) : null,
                    ),
                    const SizedBox(width: 11),
                    Expanded(
                      child: Text(r.texte, style: style(16, mienne || gagne ? 600 : 400).copyWith(height: 1.25)),
                    ),
                    const SizedBox(width: 11),
                    Text(nombre > 0 ? '$nombre' : '', style: style(15, 600).copyWith(height: 1.35)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
