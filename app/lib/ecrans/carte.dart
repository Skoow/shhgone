import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/gens.dart';
import '../commun/page.dart';
import '../commun/plan.dart';
import '../commun/temps.dart';
import '../commun/tirer.dart';
import '../modele/carte.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'endroits.dart';
import 'fiche.dart';
import 'grande_carte.dart';
import 'trajet.dart';

const _rouge = Color(0xFFB3203A);

bool direct(Source s, Position p) => p.batterie == null && s.maintenant.difference(p.recue).inMinutes < 1;

/// « à l'instant », « il y a 2 min ».
String recue(Source s, Position p) => ilYa(p.recue, s.maintenant).replaceFirst('À', 'à');

String enumere(Iterable<String> l) => l.length < 2 ? l.join() : '${l.take(l.length - 1).join(', ')} et ${l.last}';

class EcranCarte extends StatefulWidget {
  const EcranCarte({super.key, this.enPage = false});

  /// Ouverte depuis Réglages, Famille, quand personne ne partage encore sa position.
  final bool enPage;

  @override
  State<EcranCarte> createState() => _EcranCarteState();
}

class _EcranCarteState extends State<EcranCarte> {
  String? _choisi;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), cercles = s.cercles;
    if (cercles.isEmpty) {
      return PageTitre(
        titre: widget.enPage ? 'Famille' : 'Carte',
        retour: widget.enPage,
        onglets: !widget.enPage,
        enfants: [
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 48, 32, 20),
            child: Text(
              'Un groupe réunit les proches qui se montrent leur position.',
              textAlign: TextAlign.center,
              style: style(16, 400, c.gris),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Gros('Nouveau groupe', onTap: () => _nouveau(context)),
          ),
        ],
      );
    }
    final z = cercles.where((x) => x.id == _choisi).firstOrNull ?? cercles.first;
    final voient = z.membres.any(s.partageVers);
    final surCarte = [
      for (final id in z.membres)
        if ((s.personne(id), s.position(id)) case (final p?, final o?)) (p, o),
    ];
    final surs = [
      for (final id in z.membres)
        if (s.urgence(id) != Urgence.non) s.personne(id)!.nom,
    ];
    return PageTitre(
      titre: 'Carte',
      enfants: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
          child: Row(
            spacing: 8,
            children: [
              for (final x in cercles)
                Filtre(x.nom, choisi: x == z, fond: c.carte, onTap: () => setState(() => _choisi = x.id)),
              if (cercles.length < Cercle.max)
                Touche(
                  nom: 'Nouveau groupe sur la carte',
                  onTap: () async {
                    final id = await _nouveau(context);
                    if (id != null && mounted) setState(() => _choisi = id);
                  },
                  child: SizedBox.square(
                    dimension: 44,
                    child: Center(
                      child: Container(
                        width: 38,
                        height: 34,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(17)),
                        child: Ic('plus', taille: 17, couleur: c.encre),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 2, 14, 18),
          child: Touche(
            nom: 'Agrandir la carte',
            retrait: .99,
            onTap: surCarte.isEmpty ? null : () => ouvreCarte(context, z.id),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(24),
              child: SizedBox(
                height: 264,
                child: IgnorePointer(
                  child: _MiniCarte([
                    for (final (p, o) in surCarte)
                      (o.ou, Pointeur(p, direct: direct(s, o), eteint: o.batterie != null)),
                    if ((voient || s.aide) && s.position(s.moi.id) != null)
                      (s.position(s.moi.id)!.ou, Pointeur(s.moi, direct: true)),
                  ], key: ValueKey(z.id)),
                ),
              ),
            ),
          ),
        ),
        if (s.aide) const _AideEnvoyee() else const _Glissiere(),
        if (surCarte.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 10, 32, 14),
            child: Text(
              "Chacun accepte avant d'apparaître ici.",
              textAlign: TextAlign.center,
              style: style(16, 400, c.gris),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(28, 4, 30, 8),
          child: Row(
            children: [
              Expanded(child: Text('Membres', style: style(14.5, 500, c.gris))),
              Text('Me voit', style: style(14.5, 500, c.gris)),
            ],
          ),
        ),
        Groupe(filet: 81, [
          for (final (p, o) in surCarte) _Proche(p, o, cercle: z.id),
          for (final id in z.membres)
            if ((s.personne(id), s.position(id)) case (final p?, null)) _Proche(p, null, cercle: z.id),
        ]),
        Groupe(titre: 'Pour ${z.nom}', [
          Ligne(
            'path',
            'Mon trajet, 72 h',
            valeur: voient ? 'Pour ceux qui voient ma position' : 'Partage de position requis',
            coche: z.trajet && voient,
            tenue: !voient,
            onTap: voient ? () => _change(s, z.avec(trajet: !z.trajet)) : null,
          ),
          Ligne(
            'bell',
            "Dire quand j'arrive",
            valeur: [
              for (final e in s.endroits)
                if (z.endroits.contains(e.id)) e.nom,
            ].join(', ').ifEmpty('Jamais'),
            onTap: () => ouvreEndroits(context, z.id),
          ),
          Ligne(
            'binoculars',
            "Recherche d'urgence",
            valeur: enumere(surs).ifEmpty('Personne'),
            onTap: () => _urgences(context, z.id),
          ),
          Ligne('users', 'Membres', nombre: '${z.membres.length}', onTap: () => _membres(context, z.id)),
        ]),
        Groupe([
          Ligne(
            'floppy-disk',
            'Trajets enregistrés',
            valeur: s.trajetsGardes.isEmpty ? 'Aucun' : '${s.trajetsGardes.length}',
            onTap: () => trajetsGardes(context),
          ),
        ]),
      ],
    );
  }
}

extension on String {
  String ifEmpty(String x) => isEmpty ? x : this;
}

void _change(Source s, Cercle z) => s.rangeCercles([for (final x in s.cercles) x.id == z.id ? z : x]);

/// Se cadre seule sur les photos du groupe.
class _MiniCarte extends StatefulWidget {
  const _MiniCarte(this.gens, {super.key});
  final List<(Offset, Widget)> gens;

  @override
  State<_MiniCarte> createState() => _MiniCarteState();
}

class _MiniCarteState extends State<_MiniCarte> {
  Cadrage? _c;

  @override
  void dispose() {
    _c?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, b) {
      final f = Donnees.lis(context).fond, l = [for (final (o, _) in widget.gens) o], t = b.biggest;
      final c = _c ??= Cadrage(f, f.taille.center(Offset.zero), 1);
      if (l.isNotEmpty) {
        final r = l.skip(1).fold(l.first & Size.zero, (r, o) => r.expandToInclude(o & Size.zero));
        c
          ..centre = r.center.translate(0, -4)
          ..echelle = min(1.5, min((t.width - 80) / max(1, r.width), (t.height - 76) / max(1, r.height)))
          ..ecran = Size.zero;
      }
      return Plan(
        c,
        reperes: [for (final (o, w) in widget.gens) (ou: o, taille: Pointeur.boite, pied: false, child: w)],
      );
    },
  );
}

/// La photo ouvre la fiche ; le reste mène sur la carte.
class _Proche extends StatelessWidget {
  const _Proche(this.p, this.o, {required this.cercle});
  final Personne p;
  final Position? o;
  final String cercle;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), o = this.o, vu = s.partageVers(p.id);
    Widget marque(String icone, String t, Color k) => Padding(
      padding: const EdgeInsets.only(top: 2),
      child: Row(
        spacing: 4,
        children: [
          Ic(icone, taille: 15, couleur: k),
          Flexible(child: Text(t, style: style(13.5, 560, k).copyWith(height: 1.2))),
        ],
      ),
    );
    return Row(
      children: [
        Touche(
          nom: 'Fiche de ${p.nom}',
          onTap: () => ficheProche(context, p.id, cercle: cercle),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 13, 10),
            child: Avatar(p, taille: 52, bouclier: false),
          ),
        ),
        Expanded(
          child: Touche(
            retrait: .985,
            onTap: o == null
                ? () => ficheProche(context, p.id, cercle: cercle)
                : () => ouvreCarte(context, cercle, sur: p.id),
            child: Container(
              constraints: const BoxConstraints(minHeight: 72),
              alignment: Alignment.centerLeft,
              padding: const EdgeInsets.fromLTRB(0, 8, 8, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text.rich(
                    TextSpan(
                      text: p.nom,
                      children: [if (o != null) TextSpan(text: '  ${recue(s, o)}', style: style(13.5, 400, c.gris))],
                    ),
                    style: style(16, 500, c.encre).copyWith(height: 1.3),
                  ),
                  Text(o?.adresse ?? 'Position masquée', style: style(14.5, 450, c.gris).copyWith(height: 1.3)),
                  if (o?.batterie != null) marque('moon', 'Téléphone éteint', Color(c.nuit ? 0xFFFFC061 : 0xFF9A5B00)),
                  if (s.urgence(p.id) == Urgence.oui)
                    marque('shield-check!', "Recherche d'urgence activée", Color(c.nuit ? 0xFF35C98A : 0xFF178A5B)),
                ],
              ),
            ),
          ),
        ),
        Touche(
          coche: vu,
          nom: '${p.nom} voit ma position',
          onTap: () => s.partage(p.id, !vu),
          child: SizedBox(width: 68, height: 56, child: Center(child: Interrupteur(vu))),
        ),
      ],
    );
  }
}

/// Glisser jusqu'au bout : ni un appui par erreur, ni une question à lire en plein danger.
class _Glissiere extends StatefulWidget {
  const _Glissiere();

  @override
  State<_Glissiere> createState() => _GlissiereState();
}

class _GlissiereState extends State<_Glissiere> {
  var _part = 0.0, _tenu = false;

  void _appelle() {
    HapticFeedback.heavyImpact();
    Donnees.lis(context).appelleAide();
  }

  void _lache() {
    if (_part > .92) return _appelle();
    setState(() {
      _tenu = false;
      _part = 0;
    });
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), ton = c.nuit ? const Color(0xFFFF9AA8) : _rouge;
    return Semantics(
      container: true,
      button: true,
      label: "Appel à l'aide à la famille",
      hint: 'Glisser jusqu’au bout, ou maintenir',
      onLongPress: _appelle,
      excludeSemantics: true,
      child: LayoutBuilder(
        builder: (_, b) {
          final course = b.maxWidth - 28 - 60;
          return Container(
            height: 60,
            margin: const EdgeInsets.fromLTRB(14, 0, 14, 7),
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: Color.alphaBlend(ton.withValues(alpha: _part * .28), melange(ton, c.carte, .11)),
              borderRadius: BorderRadius.circular(30),
            ),
            child: Stack(
              children: [
                Positioned.fill(
                  left: 64,
                  right: 20,
                  child: Center(
                    child: Opacity(
                      opacity: max(0, 1 - _part * 1.6),
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text("Glisser pour appeler à l'aide", style: style(16.5, 600, ton)),
                      ),
                    ),
                  ),
                ),
                AnimatedPositioned(
                  duration: _tenu ? Duration.zero : const Duration(milliseconds: 350),
                  curve: vite,
                  left: 4 + course * _part,
                  top: 4,
                  child: GestureDetector(
                    excludeFromSemantics: true,
                    onHorizontalDragStart: (_) => setState(() => _tenu = true),
                    onHorizontalDragUpdate: (d) => setState(() => _part = (_part + d.delta.dx / course).clamp(0, 1)),
                    onHorizontalDragEnd: (_) => _lache(),
                    onHorizontalDragCancel: _lache,
                    child: Container(
                      width: 52,
                      height: 52,
                      alignment: Alignment.center,
                      decoration: const BoxDecoration(
                        color: Color(0xFFFFFFFF),
                        shape: BoxShape.circle,
                        boxShadow: [BoxShadow(color: Color(0x33000000), blurRadius: 8, offset: Offset(0, 2))],
                      ),
                      child: const Ic('lifebuoy', taille: 27, couleur: _rouge),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _AideEnvoyee extends StatelessWidget {
  const _AideEnvoyee();

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Groupe([
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 9, 12, 9),
        child: Row(
          spacing: 13,
          children: [
            Ic('lifebuoy', taille: 26, couleur: c.danger),
            Expanded(child: Text('Position envoyée à la famille', style: style(16, 500, c.encre))),
            Touche(
              onTap: Donnees.lis(context).finitAide,
              child: Container(
                constraints: const BoxConstraints(minHeight: 44),
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 11),
                decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(22)),
                child: Text('Je vais bien', style: style(16, 600, c.encre)),
              ),
            ),
          ],
        ),
      ),
    ]);
  }
}

/// La fiche d'un proche : l'appeler, lui écrire, où il est, son trajet.
Future<void> ficheProche(BuildContext context, String id, {required String cercle}) => feuille(
  context,
  contenu: (f) {
    final s = Donnees.of(f), c = Th.of(f), p = s.personne(id)!, o = s.position(id), nav = Navigator.of(f);
    final d = s.discussion(id), moi = s.position(s.moi.id);
    void puis(void Function(BuildContext) f) {
      nav.pop();
      f(context);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (d != null) Center(child: Cadre(d)),
        const SizedBox(height: 10),
        Text(p.nom, textAlign: TextAlign.center, style: style(24, 600, c.encre, -.3)),
        Text('@${p.compte}', textAlign: TextAlign.center, style: style(14.5, 400, c.gris)),
        const SizedBox(height: 14),
        Trio(joindre(f, id, ferme: true)),
        const SizedBox(height: 14),
        if (o != null)
          Touche(
            nom: 'Voir sur la carte : ${o.adresse}, ${recue(s, o)}',
            retrait: .985,
            onTap: () => puis((x) => ouvreCarte(x, cercle, sur: id)),
            child: Container(
              padding: const EdgeInsets.fromLTRB(10, 10, 14, 10),
              decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
              child: Row(
                spacing: 14,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(17),
                    child: SizedBox.square(dimension: 76, child: IgnorePointer(child: _Vignette(o.ou))),
                  ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(o.adresse, style: style(17, 600, c.encre).copyWith(height: 1.3)),
                        if (moi != null)
                          Text('À ${distance(s.fond, moi.ou, o.ou)} de vous', style: style(14.5, 400, c.gris)),
                        Text(recue(s, o), style: style(14.5, 400, c.gris)),
                      ],
                    ),
                  ),
                  Ic('caret-right', taille: 18, couleur: c.gris),
                ],
              ),
            ),
          ),
        const SizedBox(height: 7),
        Groupe(marge: 0, [
          if (s.trajet(id) != null)
            Ligne(
              'path',
              'Revoir son trajet',
              valeur: 'Les 72 dernières heures',
              onTap: () => puis((x) => ouvreTrajet(x, s.trajet(id)!)),
            ),
          Ligne('binoculars', "Recherche d'urgence", valeur: _etat(s.urgence(id)), onTap: () => _urgence(f, id)),
        ]),
      ],
    );
  },
);

class _Vignette extends StatefulWidget {
  const _Vignette(this.ou);
  final Offset ou;
  @override
  State<_Vignette> createState() => _VignetteState();
}

class _VignetteState extends State<_Vignette> {
  late final _c = Cadrage(Donnees.lis(context).fond, widget.ou, .77);
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Plan(
    _c,
    reperes: [
      (
        ou: widget.ou,
        taille: const Size.square(18),
        pied: false,
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: Th.of(context).action,
            shape: BoxShape.circle,
            border: Border.all(color: const Color(0xFFFFFFFF), width: 3),
            boxShadow: const [BoxShadow(color: Color(0x55000000), blurRadius: 5, offset: Offset(0, 1))],
          ),
        ),
      ),
    ],
  );
}

// --- recherche d'urgence

String _etat(Urgence u) => switch (u) {
  Urgence.non => 'Désactivée',
  Urgence.attente => 'En attente de son accord',
  Urgence.oui => 'Activée, dans les deux sens',
};

void _accorde(BuildContext context, Personne p) {
  final s = Donnees.lis(context), oui = s.urgence(p.id) == Urgence.non;
  s.accordeUrgence(p.id, oui);
  if (oui) dit(context, 'Demande envoyée à ${p.nom}', icone: 'bell');
}

Future<void> _urgence(BuildContext context, String id) => feuille(
  context,
  titre: "Recherche d'urgence",
  contenu: (f) {
    final s = Donnees.of(f), p = s.personne(id)!, u = s.urgence(id);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          "En cas de danger, ${p.nom} et moi pouvons suivre en direct la position de l'autre, pendant 1 h au plus. "
          'La personne suivie est informée à la fin.',
          style: style(15, 400, Th.of(f).gris).copyWith(height: 1.4),
        ),
        const SizedBox(height: 7),
        Groupe(marge: 0, [
          Ligne('binoculars', 'Avec ${p.nom}', valeur: _etat(u), coche: u != Urgence.non, onTap: () => _accorde(f, p)),
        ]),
        if (u == Urgence.oui)
          Padding(
            padding: const EdgeInsets.only(top: 7),
            child: Gros('Localiser ${p.nom}', onTap: () => aVenir(f)),
          ),
      ],
    );
  },
);

/// Ce qui se passe, en trois temps, puis à qui je l'accorde.
Future<void> _urgences(BuildContext context, String cercle) => feuille(
  context,
  titre: "Recherche d'urgence",
  contenu: (f) {
    final s = Donnees.of(f), c = Th.of(f), z = s.cercles.firstWhere((x) => x.id == cercle);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (icone, t) in const [
          ('bell', "Choisir une personne de confiance. L'accord vaut dans les deux sens, une fois accepté."),
          ('binoculars', "En cas de danger ou sans réponse, l'un ouvre la fiche de l'autre et touche Localiser."),
          ('map-pin', 'La position est suivie en direct, 1 h au plus. La personne suivie est informée à la fin.'),
        ])
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Row(
              spacing: 12,
              children: [
                Container(
                  width: 40,
                  height: 40,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: melange(c.action, c.fond, .13), shape: BoxShape.circle),
                  child: Ic(icone, taille: 21, couleur: c.action),
                ),
                Expanded(child: Text(t, style: style(16, 400, c.encre).copyWith(height: 1.35))),
              ],
            ),
          ),
        Groupe(marge: 0, filet: 75, [
          for (final id in z.membres)
            if (!z.attente.contains(id)) _LigneUrgence(s.personne(id)!),
        ]),
        Padding(
          padding: const EdgeInsets.fromLTRB(0, 7, 0, 14),
          child: Text(
            'Cet accord donne aussi accès à la position et au trajet de 72 h.',
            style: style(15, 400, c.gris).copyWith(height: 1.4),
          ),
        ),
        Gros('Terminé', onTap: () => Navigator.of(f).pop()),
      ],
    );
  },
);

class _LigneUrgence extends StatelessWidget {
  const _LigneUrgence(this.p);
  final Personne p;

  @override
  Widget build(BuildContext context) {
    final u = Donnees.of(context).urgence(p.id);
    return Ligne(
      null,
      p.nom,
      tete: Avatar(p, taille: 46, bouclier: false),
      valeur: _etat(u),
      coche: u != Urgence.non,
      onTap: () => _accorde(context, p),
    );
  }
}

// --- qui voit ma position, qui est dans un groupe

Widget _retirable(
  BuildContext context,
  Personne p, {
  String sous = '',
  required String nom,
  required VoidCallback retire,
  VoidCallback? onTap,
}) {
  final c = Th.of(context),
      a = (icone: 'trash', nom: nom, fond: c.danger, encre: c.nuit ? c.sur : const Color(0xFFFFFFFF), fait: retire);
  return Tirer(
    key: ValueKey(p.id),
    fond: c.carte,
    versGauche: a,
    child: Touche(
      onTap: onTap,
      retrait: 1,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 9, 16, 9),
        child: Row(
          spacing: 13,
          children: [
            Avatar(p, taille: 46, bouclier: false),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(p.nom, style: style(16, 500, c.encre)),
                  if (sous.isNotEmpty) Text(sous, style: style(14, 450, c.gris)),
                ],
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

Future<void> maPosition(BuildContext context) => feuille(
  context,
  titre: 'Ma position partagée',
  info:
      "Ces personnes voient la position en continu, jusqu'à leur retrait. Vers 5 % de batterie, un dernier point est "
      'envoyé automatiquement. Balayer une ligne vers la gauche pour retirer une personne.',
  contenu: (f) {
    final s = Donnees.of(f), l = s.contacts.where((p) => s.partageVers(p.id)).toList();
    return Groupe(marge: 0, [
      for (final p in l)
        _retirable(
          f,
          p,
          sous: [
            for (final z in s.cercles)
              if (z.membres.contains(p.id)) z.nom,
          ].join(', ').ifEmpty('Contact'),
          nom: 'Retirer',
          retire: () {
            s.partage(p.id, false);
            dit(f, '${p.nom} ne voit plus votre position', icone: 'map-pin', annule: () => s.partage(p.id, true));
          },
        ),
      Ligne('plus', l.isEmpty ? "Partager avec quelqu'un" : 'Ajouter', onTap: () => _partage(f)),
    ]);
  },
);

Future<void> _partage(BuildContext context) {
  final s = Donnees.lis(context), choisis = <String>{};
  final libres = [
    for (final p in s.contacts)
      if (!s.partageVers(p.id)) p,
  ];
  return feuille(
    context,
    titre: 'Qui verra ma position ?',
    contenu: (f) {
      void avec(Iterable<Personne> l) {
        for (final p in l) {
          s.partage(p.id, true);
        }
        dit(
          context,
          '${enumere(l.map((p) => p.nom))} ${l.length > 1 ? 'voient' : 'voit'} votre position',
          icone: 'map-pin',
        );
        Navigator.of(f).pop();
      }

      if (libres.isEmpty) {
        return Text('Tous les contacts la voient déjà.', style: style(15.5, 400, Th.of(f).gris));
      }
      return StatefulBuilder(
        builder: (_, refais) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final z in s.cercles)
              if (libres.where((p) => z.membres.contains(p.id)) case final l when l.isNotEmpty)
                Geste('Tout le groupe ${z.nom}', onTap: () => avec(l)),
            const SizedBox(height: 8),
            _gens(libres, choisis, refais),
            const SizedBox(height: 18),
            Gros(
              'Partager',
              onTap: choisis.isEmpty ? null : () => avec(libres.where((p) => choisis.contains(p.id)).toList()),
            ),
          ],
        ),
      );
    },
  );
}

Widget _gens(List<Personne> l, Set<String> choisis, StateSetter refais) => Gens(
  [for (final p in l) (id: p.id, nom: p.nom, image: Avatar(p, taille: Gens.image, bouclier: false))],
  choisis: choisis,
  onTouche: (id) => refais(() => choisis.remove(id) || choisis.add(id)),
);

/// Rend l'identifiant du groupe créé.
Future<String?> _nouveau(BuildContext context) {
  final s = Donnees.lis(context), choisis = <String>{}, nom = TextEditingController();
  return feuille<String>(
    context,
    titre: 'Nouveau groupe',
    info:
        'Un groupe ne voit que ce qui lui est partagé. Rien par défaut. ${Cercle.membresMax} personnes au plus par '
        'groupe, ${Cercle.max} groupes au plus. Chacun reçoit une demande et accepte ou non.',
    contenu: (f) => StatefulBuilder(
      builder: (_, refais) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Case(
            child: Champ(
              texte: nom,
              indice: 'Nom : amis, collègues…',
              nom: 'Nom du groupe',
              max: 20,
              taille: 17,
              onChanged: (_) => refais(() {}),
            ),
          ),
          const SizedBox(height: 16),
          _gens(s.contacts, choisis, refais),
          const SizedBox(height: 18),
          Gros(
            'Créer',
            onTap: nom.text.trim().isEmpty || choisis.isEmpty || choisis.length > Cercle.membresMax
                ? null
                : () {
                    final z = Cercle(
                      'c${s.maintenant.microsecondsSinceEpoch}',
                      nom.text.trim(),
                      [...choisis],
                      attente: {...choisis},
                    );
                    s.rangeCercles([...s.cercles, z]);
                    Navigator.of(f).pop(z.id);
                  },
          ),
        ],
      ),
    ),
  );
}

Future<void> _membres(BuildContext context, String cercle) {
  final s = Donnees.lis(context), depart = s.cercles.firstWhere((z) => z.id == cercle);
  final nom = TextEditingController(text: depart.nom);
  return feuille(
    context,
    titre: depart.nom,
    contenu: (f) {
      final z = Donnees.of(f).cercles.where((z) => z.id == cercle).firstOrNull, c = Th.of(f);
      if (z == null) return const SizedBox();
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Case(
            child: Champ(texte: nom, indice: 'Nom', nom: 'Nom du groupe', max: 20, taille: 17),
          ),
          const SizedBox(height: 7),
          Groupe(marge: 0, filet: 75, [
            for (final id in z.membres)
              _retirable(
                f,
                s.personne(id)!,
                sous: z.attente.contains(id)
                    ? 'Pas encore accepté'
                    : s.position(id) == null
                    ? 'Position non partagée'
                    : '',
                nom: 'Retirer',
                retire: () {
                  _change(s, z.avec(membres: [...z.membres.where((m) => m != id)]));
                  dit(
                    f,
                    "${s.personne(id)!.nom} n'est plus dans ${z.nom}",
                    icone: 'users',
                    annule: () => _change(s, z),
                  );
                },
              ),
            if (z.membres.length < Cercle.membresMax) Ligne('user-plus', 'Ajouter', onTap: () => _ajoute(f, z)),
          ]),
          const SizedBox(height: 11),
          Gros(
            'Enregistrer',
            onTap: () {
              if (nom.text.trim().isNotEmpty) _change(s, z.avec(nom: nom.text.trim()));
              Navigator.of(f).pop();
            },
          ),
          if (z != s.cercles.first)
            Touche(
              onTap: () {
                final avant = s.cercles;
                Navigator.of(f).pop();
                s.rangeCercles([...avant.where((x) => x.id != cercle)]);
                dit(
                  context,
                  "${z.nom} n'a plus accès à la position",
                  icone: 'trash',
                  annule: () => s.rangeCercles(avant),
                );
              },
              child: Container(
                constraints: const BoxConstraints(minHeight: 54),
                alignment: Alignment.centerLeft,
                child: Text('Supprimer ce groupe', style: style(16, 500, c.danger)),
              ),
            ),
        ],
      );
    },
  );
}

Future<void> _ajoute(BuildContext context, Cercle z) {
  final s = Donnees.lis(context);
  final l = [
    for (final p in s.contacts)
      if (!z.membres.contains(p.id)) p,
  ];
  return feuille(
    context,
    titre: 'Ajouter à ${z.nom}',
    contenu: (f) => l.isEmpty
        ? Text('Tous les contacts y sont déjà.', style: style(15.5, 400, Th.of(f).gris))
        : Groupe(marge: 0, filet: 75, [
            for (final p in l)
              Ligne(
                null,
                p.nom,
                tete: Avatar(p, taille: 46, bouclier: false),
                onTap: () {
                  s.rangeCercles([
                    for (final x in s.cercles)
                      x.id == z.id
                          ? Cercle(
                              x.id,
                              x.nom,
                              [...x.membres, p.id],
                              attente: {...x.attente, p.id},
                              trajet: x.trajet,
                              endroits: x.endroits,
                            )
                          : x,
                  ]);
                  Navigator.of(f).pop();
                },
              ),
          ]),
  );
}
