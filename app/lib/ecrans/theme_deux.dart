import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/theme_cree.dart';
import 'themes.dart';

/// Une photo à moi ne part pas chez l'autre avec le thème.
bool _sePropose(Object t) => t is! ThemeCree || t.photo == null;

/// Mon thème, celui de l'autre ou un déjà partagé : lequel lui proposer. [neuf] : celui que je viens de créer.
Future<void> proposeThemeADeux(BuildContext context, Discussion d, {ThemeCree? neuf}) => feuille(
  context,
  titre: 'Thème à deux',
  contenu: (_) => _Choix(d, neuf: neuf),
);

class _Choix extends StatefulWidget {
  const _Choix(this.d, {this.neuf});
  final Discussion d;
  final ThemeCree? neuf;
  @override
  State<_Choix> createState() => _ChoixState();
}

class _ChoixState extends State<_Choix> {
  late final Source _s = Donnees.lis(context);
  late final Object _mien = () {
    final d = _s.discussion(widget.d.id)!, duo = _s.themeDuo(d.id), r = _s.reglages;
    return widget.neuf ??
        (duo != null && duo.accepte ? duo.mien : d.theme ?? d.teinte) ??
        r.theme ??
        r.teinte as Object;
  }();
  late final _sien = _s.themeDeLAutre(widget.d.id);
  late var _choisi = _sePropose(_mien) ? _mien : _sien;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), d = widget.d, t = _choisi;
    Widget grand(Object t, String de, Personne qui) => Expanded(
      child: Opacity(
        opacity: _sePropose(t) ? 1 : .4,
        child: Touche(
          nom: '${nomDuTheme(t)}, ${de.toLowerCase()}',
          choisi: t == _choisi,
          onTap: _sePropose(t) ? () => setState(() => _choisi = t) : null,
          child: Column(
            children: [
              Stack(
                clipBehavior: Clip.none,
                alignment: Alignment.bottomCenter,
                children: [
                  AspectRatio(
                    aspectRatio: 3 / 4.3,
                    child: Vignette(t, choisie: t == _choisi),
                  ),
                  Positioned(
                    bottom: -14,
                    child: Container(
                      decoration: BoxDecoration(
                        color: c.fond,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: c.fond, width: 3),
                      ),
                      child: Avatar(qui, taille: 42, bouclier: false),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 22),
              Text(nomDuTheme(t), maxLines: 1, overflow: TextOverflow.ellipsis, style: style(16, 620, c.encre)),
              FittedBox(child: Text(de, style: style(14, 400, c.gris))),
            ],
          ),
        ),
      ),
    );
    final deja = [
      for (final x in _s.themesDuo(d.id))
        if (x != _mien && x != _sien) x,
    ];
    final carte = BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(40, 3, 40, 18),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 18,
            children: [
              grand(_mien, widget.neuf == null ? 'Le vôtre' : 'Le nouveau', _s.moi),
              if (_sien case final x?) grand(x, 'Celui de ${d.nom}', d.membres.first),
            ],
          ),
        ),
        if (deja.isNotEmpty) ...[
          Padding(
            padding: const EdgeInsets.only(left: 2, bottom: 8),
            child: Text('Déjà partagés', style: style(15, 600, c.encre)),
          ),
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            decoration: carte,
            clipBehavior: Clip.antiAlias,
            child: Lignes(gauche: 60, [
              for (final x in deja)
                Touche(
                  choisi: x == t,
                  retrait: .985,
                  onTap: () => setState(() => _choisi = x),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(12, 7, 14, 7),
                    child: Row(
                      spacing: 14,
                      children: [
                        SizedBox(width: 34, height: 46, child: Vignette(x, rayon: 10)),
                        Expanded(child: Text(nomDuTheme(x), style: style(16, 620, c.encre))),
                        Rad(x == t),
                      ],
                    ),
                  ),
                ),
            ]),
          ),
        ],
        if (_s.sait(Fonction.themes))
          Container(
            margin: const EdgeInsets.only(bottom: 14),
            decoration: carte,
            clipBehavior: Clip.antiAlias,
            child: Ligne(
              'palette',
              'Créer un thème',
              onTap: () {
                Navigator.of(context).pop();
                creeOuOffre(
                  this.context,
                  discussion: d.id,
                  puis: (c, t) => proposeThemeADeux(c, d, neuf: t),
                );
              },
            ),
          ),
        Gros(
          'Proposer à ${d.nom}',
          onTap: t == null
              ? null
              : () {
                  _s.proposeTheme(d.id, t);
                  final nav = Navigator.of(context);
                  dit(context, '« ${nomDuTheme(t)} » proposé à ${d.nom}', icone: 'palette');
                  nav.pop();
                },
        ),
      ],
    );
  }
}

/// Dans le fil : le thème proposé par l'autre. On l'essaie d'abord, pour soi seul, puis on l'accepte ou non.
class CarteTheme extends StatelessWidget {
  const CarteTheme(
    this.t, {
    super.key,
    required this.nom,
    required this.essaie,
    required this.onEssai,
    required this.onRepond,
  });
  final Object t;
  final String nom;
  final bool essaie;
  final VoidCallback onEssai;
  final ValueChanged<bool> onRepond;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    Widget bouton(String t, VoidCallback f, {bool plein = false}) => Expanded(
      child: Touche(
        onTap: f,
        child: Container(
          constraints: const BoxConstraints(minHeight: 44),
          alignment: Alignment.center,
          decoration: BoxDecoration(color: plein ? c.action : c.carte, borderRadius: BorderRadius.circular(16)),
          child: Text(t, style: style(15.5, 600, plein ? c.sur : c.action)),
        ),
      ),
    );
    return Container(
      width: 290,
      margin: const EdgeInsets.symmetric(vertical: 14),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
      child: Column(
        spacing: 12,
        children: [
          Row(
            spacing: 14,
            children: [
              SizedBox(width: 52, height: 74, child: Vignette(t, rayon: 13)),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${essaie ? 'Aperçu de' : 'Thème'} « ${nomDuTheme(t)} »',
                      style: style(16.5, 620, c.encre).copyWith(height: 1.35),
                    ),
                    Text(
                      essaie ? 'Visible par vous seul' : 'Proposé par $nom',
                      style: style(14, 400, c.gris).copyWith(height: 1.35),
                    ),
                  ],
                ),
              ),
            ],
          ),
          Row(
            spacing: 8,
            children: [
              bouton('Refuser', () => onRepond(false)),
              bouton(essaie ? 'Accepter' : 'Essayer', plein: true, essaie ? () => onRepond(true) : onEssai),
            ],
          ),
        ],
      ),
    );
  }
}

/// Dans la fiche : allumé, le thème vaut chez les deux ; l'éteindre rend à chacun le sien.
Ligne? ligneThemeDeux(BuildContext context, Discussion d) {
  final s = Donnees.lis(context), p = s.themeDuo(d.id);
  if (d.groupe || d.notes || !s.sait(Fonction.memeTheme) || (p == null && s.themesDuo(d.id).isEmpty)) return null;
  return Ligne(
    'users',
    'Thème synchronisé',
    valeur: p == null
        ? 'Chacun le sien'
        : p.accepte
        ? '« ${nomDuTheme(p.theme)} »'
        : 'En attente de ${d.nom}',
    coche: p?.accepte ?? false,
    onTap: () => p == null ? proposeThemeADeux(context, d) : s.finisThemeDuo(d.id),
  );
}
