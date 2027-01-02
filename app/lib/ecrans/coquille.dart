import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/barre_systeme.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'appels.dart';
import 'carte.dart';
import 'contacts.dart';
import 'discussions.dart';
import 'identites.dart';
import 'moments.dart';
import 'reglages.dart';

enum Onglet {
  appels('phone', 'Appels'),
  carte('map-trifold', 'Carte'),
  contacts('users', 'Contacts'),
  discussions('chat-circle-dots', 'Discussions'),
  reglages('gear-six', 'Réglages');

  const Onglet(this.icone, this.nom);
  final String icone, nom;
}

/// Les onglets et leur barre. La carte et les appels n'ont le leur que s'ils marchent.
class Coquille extends StatefulWidget {
  const Coquille({super.key});
  @override
  State<Coquille> createState() => _CoquilleState();
}

class _CoquilleState extends State<Coquille> with SingleTickerProviderStateMixin {
  var _ici = Onglet.discussions;
  var _sens = 1;

  /// On choisit plusieurs discussions ou appels : leur barre prend la place des onglets.
  var _choisit = false;
  final _ouverts = {Onglet.discussions};
  late final _arrive = AnimationController(vsync: this, duration: t3, value: 1);

  @override
  void dispose() {
    _arrive.dispose();
    super.dispose();
  }

  void _va(Onglet o) {
    if (o == _ici) return;
    setState(() {
      if (_ici == Onglet.appels) Donnees.lis(context).appelsVus();
      _sens = (o.index - _ici.index).sign;
      _ici = o;
      Donnees.lis(context).recache();
      _ouverts.add(o);
    });
    if (!MediaQuery.disableAnimationsOf(context)) _arrive.forward(from: 0);
  }

  /// Tenir un onglet : le geste rapide de sa page.
  VoidCallback? _tient(Onglet o) {
    final s = Donnees.of(context);
    void choisis() {
      _va(o);
      setState(() => _choisit = true);
    }

    return switch (o) {
      Onglet.reglages when s.sait(Fonction.identites) => () => mesIdentites(context),
      Onglet.discussions when s.discussions.isNotEmpty && (s.sait(Fonction.archives) || s.sait(Fonction.suppression)) =>
        choisis,
      Onglet.appels when s.appels.any((a) => !s.cachee(a.avec)) => choisis,
      _ => null,
    };
  }

  void _finit() => setState(() => _choisit = false);

  Widget _page(Onglet o) => switch (o) {
    Onglet.appels => EcranAppels(choisit: _choisit && o == _ici, onFini: _finit),
    Onglet.discussions => EcranDiscussions(choisit: _choisit && o == _ici, onFini: _finit),
    Onglet.contacts => const EcranContacts(),
    Onglet.carte => const EcranCarte(),
    Onglet.reglages => const EcranReglages(),
  };

  Widget _notre(Source s, List<Onglet> l) => Positioned(
    left: 12,
    right: 12,
    bottom: margeBas(context),
    child: momentsOuverts(s)
        ? _Hisse(
            onHisse: () => nouveauMoment(context),
            child: _Barre(l, ici: _ici, onVa: _va, onTient: _tient, poignee: true),
          )
        : _Barre(l, ici: _ici, onVa: _va, onTient: _tient),
  );

  Widget _systeme(Source s, List<Onglet> l) => Positioned(
    left: 0,
    right: 0,
    bottom: 0,
    height: 49 + MediaQuery.paddingOf(context).bottom,
    child: BarreSysteme(
      [
        for (final o in l)
          (
            nom: o.nom,
            dit: _annonce(s, o).$2,
            icone: o.icone,
            plein: o == Onglet.carte ? o.icone : '${o.icone}!',
            nombre: o == _ici ? 0 : _annonce(s, o).$1,
            alerte: o == Onglet.appels,
          ),
      ],
      ici: l.indexOf(_ici),
      onVa: (n) => _va(l[n]),
      onTient: (n) => _tient(l[n])?.call(),
      onHisse: momentsOuverts(s) ? () => nouveauMoment(context) : null,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context);
    final l = [
      for (final o in Onglet.values)
        if (switch (o) {
          Onglet.appels => s.sait(Fonction.appels),
          Onglet.carte => s.sait(Fonction.carte),
          _ => true,
        })
          o,
    ];
    if (!l.contains(_ici)) _ici = Onglet.discussions;
    final avance = CurvedAnimation(parent: _arrive, curve: vite);
    return ColoredBox(
      color: Th.of(context).fond,
      child: Stack(
        children: [
          for (final o in Onglet.values)
            if (_ouverts.contains(o))
              Positioned.fill(
                key: ValueKey(o),
                child: Offstage(
                  offstage: o != _ici,
                  child: TickerMode(
                    enabled: o == _ici,
                    child: FadeTransition(
                      opacity: avance,
                      child: AnimatedBuilder(
                        animation: avance,
                        builder: (_, e) =>
                            Transform.translate(offset: Offset(14.0 * _sens * (1 - avance.value), 0), child: e),
                        child: _page(o),
                      ),
                    ),
                  ),
                ),
              ),
          if (!_choisit)
            ValueListenableBuilder(
              valueListenable: BarreSysteme.la,
              builder: (_, systeme, _) => systeme ? _systeme(s, l) : _notre(s, l),
            ),
        ],
      ),
    );
  }
}

/// Ce qu'un onglet annonce : un nombre, et de quoi.
(int, String) _annonce(Source s, Onglet o) {
  switch (o) {
    case Onglet.appels:
      final n = s.appels.where((a) => a.neuf && a.sens == SensAppel.manque && !s.cachee(a.avec)).length;
      return (n, n > 0 ? 'Appels, $n manqué${n > 1 ? 's' : ''}' : o.nom);
    case Onglet.contacts:
      final n = s.demandes.length;
      return (n, n > 0 ? 'Contacts, $n demande${n > 1 ? 's' : ''}' : o.nom);
    case Onglet.reglages:
      final n = _autres(s).fold(0, (n, i) => n + i.nonLus);
      return (n, n > 0 ? 'Réglages, $n non lus sur les autres identités' : o.nom);
    case _:
      return (0, o.nom);
  }
}

List<Identite> _autres(Source s) => [
  for (final i in s.identites)
    if (i.personne.id != s.moi.id && i.nonLus > 0 && !i.horsLigne) i,
];

/// La barre tirée vers le haut par sa poignée, depuis n'importe quel onglet, ouvre l'appareil photo d'un Moment.
class _Hisse extends StatefulWidget {
  const _Hisse({required this.onHisse, required this.child});
  final VoidCallback onHisse;
  final Widget child;
  @override
  State<_Hisse> createState() => _HisseState();
}

class _HisseState extends State<_Hisse> with SingleTickerProviderStateMixin {
  static const _assez = 70.0;
  late final _y = AnimationController.unbounded(vsync: this);
  var _tenue = false;

  @override
  void dispose() {
    _y.dispose();
    super.dispose();
  }

  void _lache(bool oui) {
    final pret = oui && _y.value >= _assez;
    setState(() => _tenue = false);
    _y.animateTo(0, duration: t3, curve: vite);
    if (pret) widget.onHisse();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return GestureDetector(
      excludeFromSemantics: true,
      onVerticalDragStart: (_) => setState(() => _tenue = true),
      onVerticalDragUpdate: (d) => _y.value = max(0, _y.value - d.delta.dy),
      onVerticalDragEnd: (_) => _lache(true),
      onVerticalDragCancel: () => _lache(false),
      child: AnimatedBuilder(
        animation: _y,
        builder: (_, e) {
          final d = _y.value, p = min(1.0, d / _assez), pret = p == 1;
          return Transform.translate(
            offset: Offset(0, -90 * d / (90 + d)),
            child: Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.topCenter,
              children: [
                if (_tenue)
                  Positioned(
                    top: -66,
                    child: Opacity(
                      opacity: p,
                      child: Transform.scale(
                        scale: .6 + .4 * p,
                        child: AnimatedContainer(
                          duration: t2,
                          width: 56,
                          height: 56,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: pret ? c.action : c.carte,
                            shape: BoxShape.circle,
                            boxShadow: const [
                              BoxShadow(color: Color(0x33000000), blurRadius: 24, offset: Offset(0, 6)),
                            ],
                          ),
                          child: Ic('camera', taille: 26, couleur: pret ? c.sur : c.gris),
                        ),
                      ),
                    ),
                  ),
                e!,
              ],
            ),
          );
        },
        child: widget.child,
      ),
    );
  }
}

class _Barre extends StatelessWidget {
  const _Barre(this.onglets, {required this.ici, required this.onVa, required this.onTient, this.poignee = false});
  final List<Onglet> onglets;
  final bool poignee;
  final Onglet ici;
  final ValueChanged<Onglet> onVa;
  final VoidCallback? Function(Onglet) onTient;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context);
    final autres = _autres(s);
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 520),
        child: Verre(
          rayon: 34,
          child: SizedBox(
            height: hautOnglets,
            child: LayoutBuilder(
              builder: (_, b) {
                final large = (b.maxWidth - 16) / onglets.length, rang = onglets.indexOf(ici);
                return Stack(
                  children: [
                    if (poignee)
                      Positioned(
                        top: 3,
                        left: b.maxWidth / 2 - 19,
                        child: Container(
                          width: 38,
                          height: 3.5,
                          decoration: BoxDecoration(
                            color: c.encre.withValues(alpha: .26),
                            borderRadius: BorderRadius.circular(2),
                          ),
                        ),
                      ),
                    AnimatedPositioned(
                      duration: t3,
                      curve: vite,
                      left: 4 + large * rang,
                      top: 4,
                      width: large + 8,
                      height: hautOnglets - 8,
                      child: AnimatedOpacity(
                        duration: t2,
                        opacity: ici == Onglet.reglages ? 0 : 1,
                        child: DecoratedBox(
                          decoration: BoxDecoration(color: c.creuxGlace, borderRadius: BorderRadius.circular(30)),
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          for (final o in onglets)
                            Expanded(
                              child: Touche(
                                nom: _annonce(s, o).$2,
                                choisi: o == ici,
                                onTap: () => onVa(o),
                                onLongPress: onTient(o),
                                child: o == Onglet.reglages
                                    ? _Moi(
                                        s.identites.firstWhere((i) => i.personne.id == s.moi.id),
                                        autres,
                                        ici: o == ici,
                                      )
                                    : _Onglet(o, ici: o == ici, nombre: o == ici ? 0 : _annonce(s, o).$1),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

/// L'icône qu'on vient de choisir fait son geste, une fois.
class _Geste extends StatefulWidget {
  const _Geste(this.o, {required this.ici, required this.child});
  final Onglet o;
  final bool ici;
  final Widget child;
  @override
  State<_Geste> createState() => _GesteState();
}

class _GesteState extends State<_Geste> with SingleTickerProviderStateMixin {
  late final _t = AnimationController(vsync: this, duration: const Duration(milliseconds: 500), value: 1);

  @override
  void didUpdateWidget(_Geste avant) {
    super.didUpdateWidget(avant);
    if (widget.ici && !avant.ici && !MediaQuery.disableAnimationsOf(context)) _t.forward(from: 0);
  }

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  /// La valeur à cet instant, entre des étapes (instant, valeur).
  double _entre(List<(double, double)> l) {
    final i = l.indexWhere((e) => e.$1 > _t.value);
    if (i < 1) return l.last.$2;
    final (a, va) = l[i - 1];
    final (b, vb) = l[i];
    return va + (vb - va) * Curves.easeOut.transform((_t.value - a) / (b - a));
  }

  Widget _pose(BuildContext _, Widget? e) => switch (widget.o) {
    Onglet.appels => Transform.rotate(
      angle: pi / 180 * _entre(const [(0, 0), (.15, -16), (.35, 14), (.55, -9), (.75, 5), (1, 0)]),
      child: e,
    ),
    Onglet.carte => Transform.scale(scaleX: _entre(const [(0, .25), (.6, 1.14), (1, 1)]), child: e),
    Onglet.discussions => Transform.scale(
      scale: _entre(const [(0, .4), (.55, 1.18), (.8, .96), (1, 1)]),
      alignment: const Alignment(-.5, .8),
      child: e,
    ),
    _ => Transform.translate(
      offset: Offset(0, _entre(const [(0, 0), (.35, -5), (.7, 1), (1, 0)])),
      child: Transform.scale(scale: _entre(const [(0, 1), (.35, 1.12), (.7, .97), (1, 1)]), child: e),
    ),
  };

  @override
  Widget build(BuildContext context) => AnimatedBuilder(animation: _t, builder: _pose, child: widget.child);
}

class _Onglet extends StatelessWidget {
  const _Onglet(this.o, {required this.ici, required this.nombre});
  final Onglet o;
  final bool ici;
  final int nombre;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), encre = ici ? c.action : c.encre;
    final plein = ici && o != Onglet.carte;
    return Column(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Stack(
          clipBehavior: Clip.none,
          children: [
            _Geste(
              o,
              ici: ici,
              child: Ic(plein ? '${o.icone}!' : o.icone, taille: 26, couleur: encre),
            ),
            if (nombre > 0)
              Positioned(
                left: 26,
                top: -1,
                child: Nombre(
                  nombre,
                  fond: o == Onglet.appels ? c.manque : null,
                  encre: o == Onglet.appels ? const Color(0xFFFFFFFF) : null,
                  haut: 17,
                  corps: 10.5,
                ),
              ),
          ],
        ),
        const SizedBox(height: 2),
        // Un libellé ne grandit que jusqu'où la barre le permet.
        Text(
          o.nom,
          maxLines: 1,
          softWrap: false,
          overflow: TextOverflow.visible,
          textScaler: MediaQuery.textScalerOf(context)
              .clamp(maxScaleFactor: MediaQuery.sizeOf(context).width <= 350 ? 1 : 1.15),
          style: style(10.5, 600, encre).copyWith(height: 1.4),
        ),
      ],
    );
  }
}

/// Ma photo, cerclée de la couleur de l'identité, et les non lus des autres identités.
class _Moi extends StatelessWidget {
  const _Moi(this.moi, this.autres, {required this.ici});
  final Identite moi;
  final List<Identite> autres;
  final bool ici;

  @override
  Widget build(BuildContext context) => FittedBox(
    fit: BoxFit.scaleDown,
    alignment: const Alignment(0, -.35),
    child: Row(
      spacing: 5,
      children: [
        _Geste(
          Onglet.reglages,
          ici: ici,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              Positioned.fill(
                left: -5,
                top: -5,
                right: -5,
                bottom: -5,
                child: AnimatedScale(
                  scale: ici ? 1 : 0,
                  duration: t3,
                  curve: vite,
                  child: DecoratedBox(
                    decoration: BoxDecoration(shape: BoxShape.circle, color: Th.of(context).creux),
                  ),
                ),
              ),
              Container(
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(color: Color(moi.couleur), width: 2.5),
                ),
                child: Avatar(moi.personne, taille: 35, rond: true, bouclier: false),
              ),
            ],
          ),
        ),
        if (autres.isNotEmpty)
          Column(
            spacing: 2,
            children: [
              for (final i in autres.take(2))
                Nombre(
                  i.nonLus,
                  fond: Color(i.couleur),
                  encre: const Color(0xFFFFFFFF),
                  haut: 17,
                  large: 22,
                  corps: 11,
                ),
            ],
          ),
      ],
    ),
  );
}
