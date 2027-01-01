import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/plan.dart';
import '../commun/route.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'carte.dart';
import 'trajet.dart';

void ouvreCarte(BuildContext context, String cercle, {String? sur}) =>
    va<void>(context, (_) => _GrandeCarte(cercle, sur));

/// Les photos choisissent la personne, la carte y va, et ce qu'on peut faire est dessous.
class _GrandeCarte extends StatefulWidget {
  const _GrandeCarte(this.cercle, this.sur);
  final String cercle;
  final String? sur;

  @override
  State<_GrandeCarte> createState() => _GrandeCarteState();
}

class _GrandeCarteState extends State<_GrandeCarte> with TickerProviderStateMixin {
  /// Le panneau cache le bas : la personne se place au-dessus.
  static const _bas = Offset(0, 100);
  late final _s = Donnees.lis(context);
  late var _choisi = widget.sur ?? _ici().first;
  late final _c = Cadrage(_s.fond, _s.position(_choisi)!.ou + _bas, 1.51);

  List<String> _ici() => [
    for (final id in _s.cercles.where((z) => z.id == widget.cercle).firstOrNull?.membres ?? const <String>[])
      if (_s.position(id) != null && (id == widget.sur || !_s.cachee(id))) id,
  ];

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  void _choisis(String id) {
    setState(() => _choisi = id);
    _c.va(_s.position(id)!.ou + _bas, this, anime: !MediaQuery.disableAnimationsOf(context));
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), l = _ici();
    if (!l.contains(_choisi) && l.isNotEmpty) _choisi = l.first;
    final o = s.position(_choisi), moi = s.position(s.moi.id);
    Widget bouton(String icone, String t, bool plein, VoidCallback f) => Touche(
      onTap: f,
      child: Container(
        constraints: const BoxConstraints(minHeight: 44),
        padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 10),
        decoration: BoxDecoration(color: plein ? c.action : c.creux, borderRadius: BorderRadius.circular(22)),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 7,
          children: [
            Ic(icone, taille: 18, couleur: plein ? c.sur : c.encre),
            Flexible(child: Text(t, style: style(15, 600, plein ? c.sur : c.encre))),
          ],
        ),
      ),
    );
    return Stack(
      fit: StackFit.expand,
      children: [
        Plan(
          _c,
          libre: true,
          reperes: [
            for (final id in [...l.where((x) => x != _choisi), if (l.contains(_choisi)) _choisi])
              (
                ou: s.position(id)!.ou,
                taille: Pointeur.boite,
                pied: false,
                child: Touche(
                  nom: '${s.personne(id)!.nom}, ${s.position(id)!.adresse}',
                  onTap: () => _choisis(id),
                  child: Pointeur(
                    s.personne(id)!,
                    direct: direct(s, s.position(id)!),
                    choisi: id == _choisi,
                    eteint: s.position(id)!.batterie != null,
                  ),
                ),
              ),
            if (moi != null && (s.aide || l.any(s.partageVers)))
              (ou: moi.ou, taille: Pointeur.boite, pied: false, child: Pointeur(s.moi, direct: true)),
          ],
        ),
        Positioned(
          right: 16,
          top: margeHaut(context),
          child: Rond('x', nom: 'Fermer', couleur: c.encre, onTap: () => Navigator.of(context).pop()),
        ),
        Positioned(
          left: 16,
          right: 16,
          bottom: margeBas(context),
          child: Panneau(
            marge: const EdgeInsets.fromLTRB(14, 10, 14, 14),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    spacing: 4,
                    children: [
                      for (final id in l)
                        Touche(
                          choisi: id == _choisi,
                          onTap: () => _choisis(id),
                          child: Container(
                            width: 72,
                            padding: const EdgeInsets.fromLTRB(4, 8, 4, 6),
                            decoration: BoxDecoration(
                              color: id == _choisi ? melange(c.action, c.carte, .14) : null,
                              borderRadius: BorderRadius.circular(18),
                            ),
                            child: Column(
                              spacing: 4,
                              children: [
                                ExcludeSemantics(child: Avatar(s.personne(id)!, taille: 42, bouclier: false)),
                                Text(
                                  s.personne(id)!.nom,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: style(13.5, 600, id == _choisi ? c.action : c.encre),
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                if (o != null) ...[
                  Touche(
                    retrait: .985,
                    nom: 'Fiche de ${s.personne(_choisi)!.nom} : ${o.adresse}',
                    onTap: () => ficheProche(context, _choisi, cercle: widget.cercle),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(8, 14, 8, 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(o.adresse, style: style(17, 700, c.encre).copyWith(height: 1.3)),
                          Text(
                            [if (moi != null) 'À ${distance(s.fond, moi.ou, o.ou)} de vous', recue(s, o)].join(' · '),
                            style: style(14, 400, c.gris).copyWith(height: 1.4),
                          ),
                          if (o.batterie != null)
                            Row(
                              spacing: 5,
                              children: [
                                Ic('moon', taille: 14, couleur: Color(c.nuit ? 0xFFFFC061 : 0xFF9A5B00)),
                                Flexible(
                                  child: Text(
                                    'Dernier point avant extinction, batterie à ${o.batterie} %',
                                    style: style(13.5, 560, Color(c.nuit ? 0xFFFFC061 : 0xFF9A5B00)),
                                  ),
                                ),
                              ],
                            ),
                        ],
                      ),
                    ),
                  ),
                  Wrap(
                    alignment: WrapAlignment.end,
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      if (s.trajet(_choisi) case final t?)
                        bouton('path', 'Trajet', false, () => ouvreTrajet(context, t)),
                      bouton('navigation-arrow', 'Y aller', true, () => aVenir(context)),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}
