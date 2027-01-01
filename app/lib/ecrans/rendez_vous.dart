import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/decompte.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/segments.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'lieu.dart';

const _bon = Color(0xFF5FE0A6), _rouge = Color(0xFFD42C47);

/// L'alerte attend encore après l'heure dite, le temps que la personne confirme.
const sursis = Duration(minutes: 2);

Future<void> nouveauRendezVous(BuildContext context, Discussion d) => feuille(
  context,
  titre: 'Rendez-vous sûr',
  info: const [
    ('clock', "À l'heure choisie,", "l'app demande si tout va bien"),
    ('bell', 'Trois rappels,', "5 minutes avant, à l'heure, puis 1 minute après"),
    ('map-pin', 'Sans réponse,', 'ma position part 2 minutes après'),
    ('user', 'Moi seul', "peux l'arrêter"),
  ],
  contenu: (_) => _Nouveau(d),
);

class _Nouveau extends StatefulWidget {
  const _Nouveau(this.d);
  final Discussion d;
  @override
  State<_Nouveau> createState() => _NouveauState();
}

class _NouveauState extends State<_Nouveau> {
  static const _heures = [1, 2, 3, 5];
  final _lieu = TextEditingController();
  var _rang = 1;

  @override
  void dispose() {
    _lieu.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), s = Donnees.lis(context), d = widget.d, lieu = _lieu.text.trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 14,
            children: [
              Row(
                spacing: 12,
                children: [
                  AvatarDiscussion(d, moi: s.moi.id, taille: 44, bouclier: false),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${d.groupe ? 'Le groupe' : d.nom} veille', style: style(17, 620, c.encre)),
                        Text(
                          'Reçoit ma position sans réponse de ma part',
                          style: style(14, 400, c.gris).copyWith(height: 1.3),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              Container(height: 1, color: c.trait),
              Column(
                children: [
                  Text('Réponse avant', style: style(14, 400, c.gris)),
                  Text(
                    hm(Donnees.of(context).maintenant.add(Duration(hours: _heures[_rang]))),
                    style: style(
                      52,
                      640,
                      c.encre,
                      -1.8,
                    ).copyWith(height: 1.05, fontFeatures: const [FontFeature.tabularFigures()]),
                  ),
                ],
              ),
              Segments([for (final h in _heures) '$h h'], choisi: _rang, onChoix: (i) => setState(() => _rang = i)),
              Case(
                icone: 'map-pin',
                fond: melange(c.encre, c.carte, .06),
                child: Champ(texte: _lieu, indice: 'Où, avec qui\u202F?', max: 120, onChanged: (_) => setState(() {})),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        Gros(
          'Commencer',
          onTap: lieu.length < 3
              ? null
              : () {
                  Navigator.of(context).pop();
                  s.ecris(
                    d.id,
                    RendezVous(
                      lieu,
                      s.maintenant.add(Duration(hours: _heures[_rang])),
                      veilleur: d.groupe ? null : d.id,
                    ),
                  );
                },
        ),
      ],
    );
  }
}

/// Le rendez-vous dans le fil : jusqu'à quand, qui veille, et ce qui part sans réponse.
class CarteRendezVous extends StatelessWidget {
  const CarteRendezVous(
    this.x, {
    super.key,
    required this.discussion,
    required this.message,
    required this.fond,
    required this.actif,
  });
  final RendezVous x;
  final String discussion;
  final Message message;
  final Color fond;
  final bool actif;

  Widget _bouton(String t, VoidCallback f, {required Color fond, required Color encre}) => Expanded(
    child: Touche(
      onTap: actif ? f : null,
      child: Container(
        constraints: const BoxConstraints(minHeight: 44),
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
        alignment: Alignment.center,
        decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(22)),
        child: Text(t, textAlign: TextAlign.center, style: style(15, 600, encre)),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    final s = Donnees.of(context), moi = message.de == s.moi.id;
    return SizedBox(
      width: 250,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            spacing: 7,
            children: [
              Ic('shield-check', taille: 20, couleur: k),
              Flexible(child: Text('Rendez-vous sûr', style: style(16.5, 700, k))),
            ],
          ),
          ...moi ? _mien(context, k) : _recu(context, k),
        ],
      ),
    );
  }

  List<Widget> _mien(BuildContext context, Color k) {
    final s = Donnees.of(context), d = s.discussion(discussion);
    final v = x.veilleur == null ? null : s.personne(x.veilleur!), fini = x.etat == EtatVeille.finie;
    final grand = style(36, 640, k, -1).copyWith(height: 1.1, fontFeatures: const [FontFeature.tabularFigures()]);
    return [
      const SizedBox(height: 12),
      Text(fini ? 'Réponse envoyée à' : 'Réponse avant', style: style(14, 400, k.withValues(alpha: .8))),
      Row(
        children: [
          Expanded(child: Text(hm(x.reponse ?? x.fin), style: grand)),
          if (!fini)
            Touche(
              nom: '30 minutes de plus',
              onTap: actif ? () => s.prolonge(discussion, message.id, const Duration(minutes: 30)) : null,
              child: SizedBox(
                height: 44,
                child: Center(
                  child: Container(
                    height: 36,
                    alignment: Alignment.center,
                    padding: const EdgeInsets.symmetric(horizontal: 13),
                    decoration: BoxDecoration(color: k.withValues(alpha: .14), borderRadius: BorderRadius.circular(18)),
                    child: Text('+ 30 min', style: style(14.5, 600, k)),
                  ),
                ),
              ),
            ),
        ],
      ),
      const SizedBox(height: 12),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
        decoration: BoxDecoration(color: k.withValues(alpha: .13), borderRadius: BorderRadius.circular(16)),
        child: Row(
          spacing: 10,
          children: [
            if (v != null)
              Avatar(v, taille: 36, bouclier: false)
            else if (d != null)
              AvatarDiscussion(d, moi: s.moi.id, taille: 36, bouclier: false),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(v?.nom ?? d?.nom ?? '', style: style(16, 620, k).copyWith(height: 1.25)),
                  Text(switch (x.etat) {
                    EtatVeille.demandee => 'Demande envoyée',
                    EtatVeille.active => 'Position visible, recherche possible',
                    EtatVeille.refusee => 'Veille refusée',
                    EtatVeille.finie => 'Prévenu : tout va bien',
                  }, style: style(13.5, 450, k.withValues(alpha: .85)).copyWith(height: 1.25)),
                ],
              ),
            ),
            if (x.etat == EtatVeille.active) const Ic('check-circle!', couleur: _bon),
          ],
        ),
      ),
      if (!fini) ...[
        Touche(
          onTap: actif ? () => _sansReponse(context) : null,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(11, 13, 11, 13),
            child: Row(
              children: [
                Expanded(child: Text('Si je ne réponds pas\u202F?', style: style(14.5, 520, k.withValues(alpha: .9)))),
                Ic('caret-right', taille: 14, couleur: k.withValues(alpha: .85)),
              ],
            ),
          ),
        ),
        Decompte(
          'Je vais bien',
          fin: x.fin,
          duree: x.fin.difference(message.heure),
          onTap: actif ? () => s.jeVaisBien(discussion, message.id) : null,
          couleur: k,
        ),
      ],
    ];
  }

  List<Widget> _recu(BuildContext context, Color k) {
    final s = Donnees.of(context), h = hm(x.fin);
    return [
      const SizedBox(height: 3),
      Text(switch (x.etat) {
        EtatVeille.demandee => "${s.personne(message.de)?.nom ?? ''} demande une veille jusqu'à $h",
        EtatVeille.active => "Veille active jusqu'à $h",
        EtatVeille.refusee => 'Veille refusée',
        EtatVeille.finie => 'Tout va bien',
      }, style: style(15, 400, k.withValues(alpha: .9)).copyWith(height: 1.35)),
      if (x.etat == EtatVeille.demandee)
        Padding(
          padding: const EdgeInsets.only(top: 9, bottom: 3),
          child: Row(
            spacing: 7,
            children: [
              _bouton(
                'Je ne peux pas',
                () => s.repondsVeille(discussion, message.id, accepte: false),
                fond: k.withValues(alpha: .15),
                encre: k,
              ),
              _bouton('Je veille', () => s.repondsVeille(discussion, message.id, accepte: true), fond: k, encre: fond),
            ],
          ),
        ),
    ];
  }

  Future<void> _sansReponse(BuildContext context) {
    final s = Donnees.lis(context), ici = s.position(s.moi.id);
    final qui = x.veilleur == null ? 'la personne qui veille' : s.personne(x.veilleur!)?.nom ?? '';
    return feuille(
      context,
      titre: 'Sans réponse',
      contenu: (f) {
        final c = Th.of(f);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Confirmation demandée à ${hm(x.fin)} si tout va bien. Sans réponse, $qui reçoit cette alerte à '
              '${hm(x.fin.add(sursis))}\u202F:',
              style: style(15.5, 400, c.gris).copyWith(height: 1.45),
            ),
            const SizedBox(height: 14),
            Container(
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(22)),
              foregroundDecoration: BoxDecoration(
                borderRadius: BorderRadius.circular(22),
                border: Border.all(color: melange(_rouge, c.creux, .5), width: 1.5),
              ),
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    spacing: 8,
                    children: [
                      Ic('shield-warning', taille: 22, couleur: c.danger),
                      Expanded(child: Text("${s.moi.nom} n'a pas répondu", style: style(17, 700, c.encre))),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(x.lieu, style: style(16, 400, c.encre)),
                  const SizedBox(height: 12),
                  if (ici != null)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(16),
                      child: SizedBox(height: 150, child: MiniCarte(ici.ou, qui: s.moi, direct: true)),
                    ),
                  const SizedBox(height: 10),
                  Text("Position partagée jusqu'à «\u00A0Je vais bien\u00A0»", style: style(14, 400, c.gris)),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}
