import 'package:flutter/widgets.dart';

import '../commun/decompte.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/tant_que.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'bulle.dart';

/// Un message que j'ai envoyé : lui-même, jusqu'où il est allé, puis ce qui lui reste.
Future<void> infosMessage(BuildContext context, Discussion d, Message m) => feuille(
  context,
  titre: 'Infos',
  tant: messageLa(d.id, m.id),
  contenu: (f) {
    final s = Donnees.of(f), c = Th.of(f);
    Text mot(String t, [Color? k]) => Text(t, style: style(15, 400, k ?? c.gris));
    final parti = m.prevu == null && m.etat != EtatEnvoi.attente && m.etat != EtatEnvoi.echec;
    // L'heure de réception ne se sait pas : seulement qu'il est arrivé, puisqu'il est lu.
    _Etape suite(String icone, String nom, bool fait, [DateTime? a]) => _Etape(
      icone,
      nom,
      fait: fait,
      droite: fait && a != null
          ? mot(quandHeure(a, s.maintenant))
          : fait
          ? Semantics(
              label: 'Oui',
              child: Ic('check', taille: 18, couleur: c.action),
            )
          : mot('Pas encore'),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        Align(
          alignment: Alignment.centerRight,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(22),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 190),
              child: SingleChildScrollView(
                physics: const NeverScrollableScrollPhysics(),
                child: Bulle(
                  m.avec(reactions: const {}, epingle: () => null),
                  d: d,
                  actif: false,
                ),
              ),
            ),
          ),
        ),
        _Cadre([
          _Etape(
            'paper-plane-right',
            m.prevu == null ? 'Envoyé' : 'Partira',
            fait: parti,
            droite: m.etat == EtatEnvoi.echec
                ? mot('Pas parti', c.danger)
                : mot(
                    m.prevu != null
                        ? moment(m.prevu!, s.maintenant)
                        : parti
                        ? hm(m.heure)
                        : 'Pas encore',
                  ),
          ),
          if (m.prevu == null) ...[
            suite('check', 'Reçu', m.etat == EtatEnvoi.recu || m.etat == EtatEnvoi.vu),
            suite('eye', 'Lu', m.etat == EtatEnvoi.vu, m.lu),
          ],
        ], liees: true),
        if (m.epingle != null || m.duree != null)
          _Cadre([
            if (m.epingle case (final par, final fin)?)
              _Etape(
                'push-pin',
                par == s.moi.id ? 'Épinglé' : 'Épinglé par ${s.personne(par)?.nom ?? ''}',
                droite: Reste(fin, Message.dureeEpingle, taille: 14),
              ),
            if (m.epingle case (final par, _)? when s.sait(Fonction.gardeEpingle) && m.contenu is Texte)
              _Etape('notebook', 'Ensuite, dans ${par == s.moi.id ? 'mes' : 'ses'} notes')
            else if (m.duree case final d?)
              _Etape(
                'timer',
                "S'efface",
                droite: m.fin == null ? mot('${rebours(d)} après lecture') : Reste(m.fin!, m.tenue!, taille: 14),
              ),
          ]),
      ],
    );
  },
);

class _Cadre extends StatelessWidget {
  const _Cadre(this.l, {this.liees = false});
  final List<_Etape> l;

  /// Des étapes qui se suivent : un trait joint leurs ronds, au lieu d'un filet.
  final bool liees;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
      child: liees
          ? Stack(
              children: [
                Positioned(
                  left: 15,
                  top: 25,
                  bottom: 25,
                  child: Container(width: 2, color: melange(c.action, c.carte, .2)),
                ),
                Column(children: l),
              ],
            )
          : Lignes(gauche: 0, l),
    );
  }
}

class _Etape extends StatelessWidget {
  const _Etape(this.icone, this.nom, {this.droite = const SizedBox(), this.fait});
  final String icone, nom;
  final Widget droite;

  /// Rien : pas une étape.
  final bool? fait;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), ton = fait ?? false ? c.action : c.gris;
    return MergeSemantics(
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 50),
        child: Row(
          children: [
            Container(
              width: 32,
              height: 32,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: fait == null ? null : melange(ton, c.carte, .12),
                shape: BoxShape.circle,
              ),
              child: Ic(icone, taille: 17, couleur: ton),
            ),
            const SizedBox(width: 13),
            Expanded(child: Text(nom, style: style(16, 550, c.encre))),
            const SizedBox(width: 10),
            droite,
          ],
        ),
      ),
    );
  }
}
