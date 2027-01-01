import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/decompte.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/plan.dart';
import '../commun/route.dart';
import '../commun/segments.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

const _durees = [Duration(minutes: 15), Duration(hours: 1), Duration(hours: 8)];

/// Deux envois différents, dits avant et après : ma position suivie pour un temps, ou un point qui ne bouge plus.
Future<void> envoieLieu(BuildContext context, Discussion d) =>
    feuille(context, titre: 'Position', contenu: (_) => _Envoi(d));

class _Envoi extends StatefulWidget {
  const _Envoi(this.d);
  final Discussion d;
  @override
  State<_Envoi> createState() => _EnvoiState();
}

class _EnvoiState extends State<_Envoi> {
  var _duree = 1;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), s = Donnees.lis(context), d = widget.d, ici = s.position(s.moi.id);
    if (ici == null) return Text('Position du téléphone indisponible.', style: style(15.5, 400, c.gris));
    void puis(VoidCallback f) {
      Navigator.of(context).pop();
      f();
    }

    Widget mots(String icone, String t, String sous) => Row(
      spacing: 13,
      children: [
        Ic(icone, taille: 25, couleur: c.action),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(t, style: style(17, 600, c.encre).copyWith(height: 1.3)),
              Text(sous, style: style(14, 400, c.gris).copyWith(height: 1.3)),
            ],
          ),
        ),
      ],
    );
    final carte = BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(24),
          child: SizedBox(height: 150, child: MiniCarte(ici.ou, qui: s.moi, direct: true)),
        ),
        const SizedBox(height: 12),
        if (!d.notes)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(14),
            decoration: carte,
            child: Column(
              spacing: 12,
              children: [
                mots('navigation-arrow!', 'Position en direct', 'Suivie pendant la durée choisie'),
                Segments(
                  [for (final x in _durees) dureeEnMots(x)],
                  choisi: _duree,
                  onChoix: (i) => setState(() => _duree = i),
                ),
                Gros('Partager en direct', onTap: () => puis(() => s.suisMoi(d.id, _durees[_duree]))),
              ],
            ),
          ),
        if (!d.notes && !d.groupe && s.sait(Fonction.rejoint))
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Touche(
              retrait: .985,
              onTap: () => puis(() => s.rejoins(d.id)),
              child: Container(
                constraints: const BoxConstraints(minHeight: 66),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                decoration: carte,
                child: Row(
                  children: [
                    Expanded(child: mots('handshake', 'On se rejoint', "En direct jusqu'à la rencontre")),
                    Ic('paper-plane-right', couleur: c.action),
                  ],
                ),
              ),
            ),
          ),
        Touche(
          retrait: .985,
          onTap: () => puis(() => s.ecris(d.id, Lieu(ici.ou))),
          child: Container(
            constraints: const BoxConstraints(minHeight: 66),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: carte,
            child: Row(
              children: [
                Expanded(child: mots('map-pin!', 'Ma position', 'Un point fixe, sans mise à jour')),
                Ic('paper-plane-right', couleur: c.action),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Un bout de carte qui ne se tire pas, centré sur un point.
class MiniCarte extends StatefulWidget {
  const MiniCarte(this.ou, {super.key, required this.qui, this.direct = false, this.libre = false});
  final Offset ou;
  final Personne qui;
  final bool direct, libre;

  @override
  State<MiniCarte> createState() => _MiniCarteState();
}

class _MiniCarteState extends State<MiniCarte> {
  late final _c = Cadrage(Donnees.lis(context).fond, widget.ou, widget.libre ? 1.51 : 1.2);

  @override
  void didUpdateWidget(MiniCarte o) {
    super.didUpdateWidget(o);
    if (o.ou != widget.ou && !widget.libre) _c.centre = widget.ou;
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Plan(
    _c,
    libre: widget.libre,
    reperes: [(ou: widget.ou, taille: Pointeur.boite, pied: false, child: Pointeur(widget.qui, direct: widget.direct))],
  );
}

/// Un lieu dans le fil. Envoyé, il ne bouge pas ; partagé, il suit la personne et s'arrête d'ici.
class CarteLieu extends StatelessWidget {
  const CarteLieu(
    this.x, {
    super.key,
    required this.discussion,
    required this.message,
    required this.fond,
    required this.actif,
  });
  final Lieu x;
  final String discussion;
  final Message message;
  final Color fond;
  final bool actif;

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    final s = Donnees.of(context), de = message.de, moi = de == s.moi.id, qui = s.personne(de);
    final n = s.maintenant, vif = x.fin?.isAfter(n) ?? false;
    final ou = vif ? s.position(de)?.ou ?? x.ou : x.ou;
    final (titre, sous) = switch (x.fin) {
      _ when vif => ('Position en direct', moi ? '${s.discussion(discussion)?.nom ?? ''} me voit' : null),
      null => (moi ? 'Ma position' : 'Position', '${moi ? 'Envoyée' : 'Reçue'} à ${hm(message.heure)}'),
      final f => ('Partage terminé', 'à ${hm(f)}'),
    };
    return SizedBox(
      width: 246,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SizedBox(height: 4),
          Touche(
            nom: 'Ouvrir la carte',
            retrait: .985,
            onTap: !actif || qui == null
                ? null
                : () => va(
                    context,
                    (_) => EcranLieu(
                      ou,
                      qui: qui,
                      direct: vif,
                      mot: vif
                          ? (moi ? '${s.discussion(discussion)?.nom ?? ''} voit votre position' : 'Position en direct')
                          : x.direct
                          ? 'Partage terminé'
                          : 'Un point fixe, sans mise à jour',
                    ),
                  ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(17),
              child: SizedBox(
                height: 150,
                child: qui == null ? null : MiniCarte(ou, qui: qui, direct: vif),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(2, 8, 2, 2),
            child: Row(
              spacing: 10,
              children: [
                Expanded(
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
                      if (sous != null) Text(sous, style: style(14, 400, k).copyWith(height: 1.3)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (vif)
            Padding(
              padding: const EdgeInsets.only(top: 7),
              child: moi
                  ? Decompte(
                      'Arrêter',
                      nom: 'Arrêter le partage',
                      fin: x.fin!,
                      duree: x.fin!.difference(message.heure),
                      onTap: actif ? () => s.arreteSuivi(discussion, message.id) : null,
                      fond: k,
                      encre: fond,
                      contour: k,
                    )
                  : Padding(
                      padding: const EdgeInsets.only(left: 2, bottom: 2),
                      child: Text('Encore ${rebours(x.fin!.difference(n))}', style: style(14, 400, k)),
                    ),
            ),
        ],
      ),
    );
  }
}

/// Un point sur toute la carte.
class EcranLieu extends StatelessWidget {
  const EcranLieu(this.ou, {super.key, required this.qui, required this.mot, this.direct = false});
  final Offset ou;
  final Personne qui;
  final String mot;
  final bool direct;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Stack(
      fit: StackFit.expand,
      children: [
        MiniCarte(ou, qui: qui, direct: direct, libre: true),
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
            child: Text(mot, textAlign: TextAlign.center, style: style(15.5, 600, c.encre)),
          ),
        ),
      ],
    );
  }
}
