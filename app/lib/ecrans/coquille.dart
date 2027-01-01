import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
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
    Onglet.discussions => EnListe(EcranDiscussions(choisit: _choisit && o == _ici, onFini: _finit)),
    Onglet.contacts => const EcranContacts(),
    Onglet.carte => const EcranCarte(),
    Onglet.reglages => const EcranReglages(),
  };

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
      color: _ici == Onglet.discussions ? Th.of(context).fondListe : Th.of(context).fond,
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
            Positioned(
              left: 12,
              right: 12,
              bottom: margeBas(context),
              child: s.sait(Fonction.moments)
                  ? _Hisse(
                      onHisse: () => nouveauMoment(context),
                      child: _Barre(l, ici: _ici, onVa: _va, onTient: _tient, poignee: true),
                    )
                  : _Barre(l, ici: _ici, onVa: _va, onTient: _tient),
            ),
        ],
      ),
    );
  }
}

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
    final manques = s.appels.where((a) => a.neuf && a.sens == SensAppel.manque && !s.cachee(a.avec)).length;
    final demandes = s.demandes.length;
    final autres = [
      for (final i in s.identites)
        if (i.personne.id != s.moi.id && i.nonLus > 0 && !i.horsLigne) i,
    ];
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 520),
        child: Verre(
          rayon: 34,
          fond: c.nuit ? null : c.carte.withValues(alpha: .8),
          ombre: const BoxShadow(color: Color(0x1F000000), blurRadius: 24, offset: Offset(0, 4)),
          child: SizedBox(
            height: hautOnglets,
            child: LayoutBuilder(
              builder: (_, b) {
                final large = (b.maxWidth - 16) / onglets.length, rang = onglets.indexOf(ici);
                return Stack(
                  children: [
                    if (poignee)
                      Positioned(
                        top: 5,
                        left: b.maxWidth / 2 - 19,
                        child: Container(
                          width: 38,
                          height: 4,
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
                          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(30)),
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
                                nom: switch (o) {
                                  Onglet.appels when manques > 0 => 'Appels, $manques manqué${manques > 1 ? 's' : ''}',
                                  Onglet.contacts when demandes > 0 =>
                                    'Contacts, $demandes demande${demandes > 1 ? 's' : ''}',
                                  Onglet.reglages when autres.isNotEmpty =>
                                    'Réglages, ${autres.fold(0, (n, i) => n + i.nonLus)} non lus sur les autres identités',
                                  _ => o.nom,
                                },
                                choisi: o == ici,
                                onTap: () => onVa(o),
                                onLongPress: onTient(o),
                                child: o == Onglet.reglages
                                    ? _Moi(
                                        s.identites.firstWhere((i) => i.personne.id == s.moi.id),
                                        autres,
                                        ici: o == ici,
                                      )
                                    : _Onglet(
                                        o,
                                        ici: o == ici,
                                        nombre: switch (o) {
                                          _ when o == ici => 0,
                                          Onglet.appels => manques,
                                          Onglet.contacts => demandes,
                                          _ => 0,
                                        },
                                      ),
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
            Ic(plein ? '${o.icone}!' : o.icone, taille: 26, couleur: encre),
            if (nombre > 0)
              Positioned(
                left: 19,
                top: -5,
                child: Nombre(
                  nombre,
                  fond: o == Onglet.appels ? c.manque : null,
                  encre: o == Onglet.appels ? const Color(0xFFFFFFFF) : null,
                  haut: 19,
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
          textScaler: MediaQuery.textScalerOf(context).clamp(maxScaleFactor: 1.15),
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
        Stack(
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
