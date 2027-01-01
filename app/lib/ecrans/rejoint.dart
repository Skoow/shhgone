import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/decompte.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/plan.dart';
import '../commun/route.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// « On se rejoint » dans le fil : la demande, les deux positions, puis comment c'est fini.
class CarteRejoint extends StatelessWidget {
  const CarteRejoint(
    this.x, {
    super.key,
    required this.discussion,
    required this.message,
    required this.fond,
    required this.actif,
  });
  final Rejoint x;
  final String discussion;
  final Message message;
  final Color fond;
  final bool actif;

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context),
        s = Donnees.of(context),
        moi = message.de == s.moi.id,
        vif = x.etat == EtatRejoint.active;
    final bref = style(14, 400, k).copyWith(height: 1.35);
    Widget bouton(String t, VoidCallback f, {bool plein = true}) => Touche(
      onTap: actif ? f : null,
      child: Container(
        constraints: const BoxConstraints(minHeight: 44),
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
        alignment: Alignment.center,
        decoration: BoxDecoration(color: plein ? k : k.withValues(alpha: .15), borderRadius: BorderRadius.circular(22)),
        child: Text(t, textAlign: TextAlign.center, style: style(15, 600, plein ? fond : k)),
      ),
    );
    if (!moi && x.etat == EtatRejoint.demandee) {
      return SizedBox(
        width: 250,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 8,
          children: [
            Row(
              spacing: 7,
              children: [
                Ic('handshake', taille: 20, couleur: k),
                Flexible(child: Text('On se rejoint', style: style(16.5, 700, k))),
              ],
            ),
            Text("Les deux positions en direct jusqu'à la rencontre, 1 h au plus", style: bref),
            Row(
              spacing: 7,
              children: [
                for (final oui in [false, true])
                  Expanded(
                    child: bouton(
                      oui ? 'Accepter' : 'Refuser',
                      () => s.repondsRejoint(discussion, message.id, accepte: oui),
                      plein: oui,
                    ),
                  ),
              ],
            ),
          ],
        ),
      );
    }
    final loin = _distance(context, discussion);
    final (titre, sous) = switch (x.etat) {
      EtatRejoint.demandee => ('On se rejoint', 'Demande envoyée'),
      EtatRejoint.active => ('On se rejoint', loin == null ? '' : 'à $loin de vous'),
      EtatRejoint.refusee => ('Demande refusée', 'à ${hm(x.quand!)}'),
      EtatRejoint.annulee => ('Demande annulée', 'à ${hm(x.quand!)}'),
      EtatRejoint.terminee => ('Partage terminé', 'à ${hm(x.quand!)}'),
      EtatRejoint.rencontre => ('Rencontre', 'à ${hm(x.quand!)}'),
    };
    return SizedBox(
      width: 246,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SizedBox(height: 4),
          // Finie, la carte ne montre plus personne.
          if (vif || x.etat == EtatRejoint.demandee)
            Touche(
              nom: 'Ouvrir la carte',
              retrait: .985,
              onTap: actif && vif ? () => va(context, (_) => _EcranRejoint(discussion, message.id)) : null,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(17),
                child: SizedBox(height: 150, child: _Deux(discussion, lui: vif)),
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(2, 8, 2, 2),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  spacing: 6,
                  children: [
                    if (vif)
                      Container(
                        width: 9,
                        height: 9,
                        decoration: const BoxDecoration(color: Color(0xFF35C98A), shape: BoxShape.circle),
                      ),
                    Flexible(child: Text(titre, style: style(16, 700, k).copyWith(height: 1.3))),
                  ],
                ),
                if (sous.isNotEmpty) Text(sous, style: bref),
              ],
            ),
          ),
          if (vif)
            Padding(
              padding: const EdgeInsets.only(top: 7),
              child: Decompte(
                'Arrêter',
                nom: 'Arrêter le partage',
                fin: x.quand!,
                duree: Rejoint.duree,
                onTap: actif ? () => s.arreteRejoint(discussion, message.id) : null,
                couleur: k,
              ),
            )
          else if (x.etat == EtatRejoint.demandee)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: bouton('Annuler', () => s.arreteRejoint(discussion, message.id)),
            ),
        ],
      ),
    );
  }
}

String? _distance(BuildContext context, String lui) {
  final s = Donnees.of(context), a = s.position(s.moi.id), b = s.position(lui);
  return a == null || b == null ? null : distance(s.fond, a.ou, b.ou);
}

/// Nous deux sur la carte, cadrés pour tenir ensemble. Sans [lui], sa position n'est pas encore à montrer.
class _Deux extends StatefulWidget {
  const _Deux(this.id, {this.libre = false, this.lui = true});
  final String id;
  final bool libre, lui;
  @override
  State<_Deux> createState() => _DeuxState();
}

class _DeuxState extends State<_Deux> {
  Cadrage? _c;

  @override
  void dispose() {
    _c?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, b) {
      final s = Donnees.of(context), a = s.position(s.moi.id)?.ou;
      final l = widget.lui ? s.position(widget.id)?.ou : null, p = s.personne(widget.id);
      final milieu = a == null ? l : (l == null ? a : (a + l) / 2);
      if (milieu == null) return const SizedBox();
      final e = a == null || l == null ? Offset.zero : a - l;
      final echelle = min((b.maxWidth - 84) / max(1, e.dx.abs()), (b.maxHeight - 84) / max(1, e.dy.abs()));
      final c = _c ??= Cadrage(s.fond, milieu, echelle.clamp(.45, 1.51));
      return Plan(
        c,
        libre: widget.libre,
        reperes: [
          if (l != null && p != null) (ou: l, taille: Pointeur.boite, pied: false, child: Pointeur(p, direct: true)),
          if (a != null) (ou: a, taille: Pointeur.boite, pied: false, child: Pointeur(s.moi, direct: widget.lui)),
        ],
      );
    },
  );
}

class _EcranRejoint extends StatelessWidget {
  const _EcranRejoint(this.discussion, this.message);
  final String discussion, message;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), s = Donnees.of(context), p = s.personne(discussion);
    final x = s.messages(discussion).where((m) => m.id == message).firstOrNull?.contenu;
    final vif = x is Rejoint && x.etat == EtatRejoint.active, loin = vif ? _distance(context, discussion) : null;
    final ensemble = x is Rejoint && x.etat == EtatRejoint.rencontre;
    return Stack(
      fit: StackFit.expand,
      children: [
        _Deux(discussion, libre: true, lui: vif),
        Positioned(
          right: 16,
          top: margeHaut(context),
          child: Rond('x', nom: 'Fermer', fond: c.carte, couleur: c.encre, onTap: () => Navigator.of(context).pop()),
        ),
        Positioned(
          left: 16,
          right: 16,
          bottom: margeBas(context),
          child: Panneau(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 12,
              children: [
                Row(
                  spacing: 12,
                  children: [
                    if (p != null) Avatar(p, taille: 46, bouclier: false),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            ensemble ? 'Ensemble' : '${p?.nom ?? ''}${loin == null ? '' : ' à $loin'}',
                            style: style(18, 680, c.encre).copyWith(height: 1.3),
                          ),
                          Text(
                            vif ? 'On se rejoint' : 'Partage arrêté',
                            style: style(14.5, 400, c.gris).copyWith(height: 1.3),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                if (vif)
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    spacing: 8,
                    children: [
                      Decompte(
                        'Arrêter',
                        nom: 'Arrêter le partage',
                        fin: x.quand!,
                        duree: Rejoint.duree,
                        onTap: () {
                          s.arreteRejoint(discussion, message);
                          Navigator.of(context).pop();
                        },
                        couleur: c.action,
                      ),
                      Padding(
                        padding: const EdgeInsets.only(left: 4),
                        child: Encore(x.quand!, couleur: c.gris, taille: 14),
                      ),
                    ],
                  )
                else
                  Gros('Fermer', onTap: () => Navigator.of(context).pop()),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
