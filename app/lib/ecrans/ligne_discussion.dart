import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/coches.dart';
import '../commun/composants.dart';
import '../commun/feuille.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';

/// Une discussion dans la liste. Non lue : un contour ; nouvelle de l'app : le même, en jaune.
class LigneDiscussion extends StatelessWidget {
  const LigneDiscussion(
    this.d, {
    super.key,
    required this.moi,
    required this.maintenant,
    required this.onTap,
    this.onMenu,
    this.filet = false,
    this.tenue = false,
    this.coche,
  });
  final Discussion d;
  final String moi;
  final DateTime maintenant;
  final VoidCallback onTap;
  final VoidCallback? onMenu;

  /// Un filet au-dessus, entre deux lignes ordinaires.
  final bool filet;

  /// Soulevée par un appui long.
  final bool tenue;

  /// Pendant un choix multiple : choisie ou non.
  final bool? coche;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), neuf = d.nonLus > 0, ton = d.systeme ? c.systeme : c.action;
    final a = d.apercu, encre = neuf ? c.encre : c.gris;
    final ligne = Row(
      children: [
        if (coche case final oui?) Padding(padding: const EdgeInsets.only(right: 12), child: Rad(oui)),
        AvatarDiscussion(d, moi: moi),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Row(
                children: [
                  Flexible(
                    child: Text(
                      d.nom,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: style(17, 600, c.encre).copyWith(height: 1.3),
                    ),
                  ),
                  if (d.epinglee)
                    Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: Ic('push-pin!', taille: 17, couleur: c.epingle),
                    ),
                  if (d.silence)
                    Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: Ic('bell-slash', taille: 16, couleur: c.gris),
                    ),
                ],
              ),
              const SizedBox(height: 1),
              Row(
                children: [
                  if (a.icone != null)
                    Padding(
                      padding: const EdgeInsets.only(right: 5),
                      child: Ic(a.icone!, taille: 17, couleur: d.systeme ? melange(ton, c.encre, .7) : encre),
                    ),
                  Flexible(
                    child: Text(
                      a.texte,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: style(15.5, neuf ? 500 : 400, encre).copyWith(height: 1.4),
                    ),
                  ),
                  if (a.etat != null) Padding(padding: const EdgeInsets.only(left: 7), child: Coches(a.etat!)),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(width: 10),
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            SizedBox(
              height: 24,
              child: neuf
                  ? Center(
                      widthFactor: 1,
                      child: Nombre(d.nonLus, fond: ton, encre: d.systeme ? c.surSysteme : null, haut: 21, corps: 12.5),
                    )
                  : d.finDans != null
                  ? Row(
                      children: [
                        Ic('hourglass-medium', taille: 14, couleur: c.gris),
                        const SizedBox(width: 2),
                        Text(reste(d.finDans!), style: style(13.5, 600, c.gris)),
                      ],
                    )
                  : null,
            ),
            const SizedBox(height: 4),
            Text(quand(d.heure, maintenant), style: style(13.5, 400, c.gris).copyWith(height: 1.4)),
          ],
        ),
      ],
    );
    return Touche(
      onTap: onTap,
      onLongPress: onMenu,
      retrait: .985,
      coche: coche,
      child: tenue
          ? Container(
              margin: const EdgeInsets.symmetric(horizontal: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: c.carte,
                borderRadius: BorderRadius.circular(26),
                boxShadow: const [
                  BoxShadow(color: Color(0x1F0B1A33), blurRadius: 2, offset: Offset(0, 1)),
                  BoxShadow(color: Color(0x330B1A33), blurRadius: 36, offset: Offset(0, 14)),
                ],
              ),
              child: ligne,
            )
          : coche != null
          ? Container(
              margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: coche! ? melange(c.action, c.fondListe, .08) : null,
                borderRadius: BorderRadius.circular(22),
                border: coche!
                    ? Border.all(color: c.action, width: 2, strokeAlign: BorderSide.strokeAlignCenter)
                    : null,
              ),
              child: ligne,
            )
          : neuf
          ? Container(
              margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 1.5),
              padding: const EdgeInsets.symmetric(horizontal: 10.5, vertical: 6.5),
              decoration: BoxDecoration(
                color: melange(ton, c.fondListe, d.systeme ? .14 : .04),
                borderRadius: BorderRadius.circular(22),
                border: Border.all(color: d.systeme ? ton : ton.withValues(alpha: .5), width: 1.5),
              ),
              child: ligne,
            )
          : Stack(
              children: [
                if (filet) Positioned(left: 90, right: 0, top: 0, height: 1, child: ColoredBox(color: c.trait)),
                Padding(padding: const EdgeInsets.fromLTRB(20, 9, 20, 9), child: ligne),
              ],
            ),
    );
  }
}
