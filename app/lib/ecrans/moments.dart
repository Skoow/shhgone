import 'dart:typed_data';

import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/segments.dart';
import '../commun/temps.dart';
import '../commun/tirer.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'conversation.dart';
import 'fiche.dart';
import 'retouche.dart';
import 'signalement.dart';

const _blanc = Color(0xFFFFFFFF);
const _ecrans = [3, 5, 10], _vies = [1, 3, 7];
const _tous = 'Mes contacts';

/// La rangée des Moments, en haut des contacts.
class RangeeMoments extends StatelessWidget {
  const RangeeMoments({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), miens = s.mesMoments;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Titre('Moments', marge: EdgeInsets.fromLTRB(24, 9, 24, 0)),
        SizedBox(
          height: 136,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 20),
            children: [
              Touche(
                nom: 'Ajouter un Moment',
                onTap: () => _ajoute(context),
                child: Container(
                  width: 84,
                  height: 124,
                  margin: const EdgeInsets.fromLTRB(4, 4, 14, 10),
                  decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(20)),
                  child: Stack(
                    children: [
                      Positioned(
                        left: 21,
                        top: 34,
                        child: Container(
                          width: 42,
                          height: 42,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: c.action, shape: BoxShape.circle),
                          child: Ic('plus', taille: 22, couleur: c.sur),
                        ),
                      ),
                      _Bas('Ajouter', c.encre),
                    ],
                  ),
                ),
              ),
              if (miens.isNotEmpty)
                _Vignette(miens.last, nom: 'Le mien', onTap: () => _ouvre(context, (_) => const _Vue(null))),
              for (final (p, l) in s.moments)
                _Vignette(
                  l.last,
                  de: p,
                  nom: p.nom,
                  vu: s.momentsVus(p.id),
                  onTap: () => _ouvre(context, (_) => _Vue(p, moments: l)),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Bas extends StatelessWidget {
  const _Bas(this.nom, this.couleur);
  final String nom;
  final Color couleur;

  @override
  Widget build(BuildContext context) => Positioned(
    left: 6,
    right: 6,
    bottom: 9,
    child: Text(
      nom,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      textAlign: TextAlign.center,
      style: style(13.5, 600, couleur),
    ),
  );
}

class _Vignette extends StatelessWidget {
  const _Vignette(this.m, {required this.nom, required this.onTap, this.de, this.vu = false});
  final Moment m;
  final String nom;
  final Personne? de;
  final bool vu;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      nom: de == null ? 'Mon Moment' : 'Moment de $nom${vu ? ', déjà vu' : ''}',
      onTap: onTap,
      child: Container(
        width: 92,
        margin: const EdgeInsets.fromLTRB(0, 0, 10, 6),
        padding: EdgeInsets.all(vu ? 4 : 2),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(24),
          border: vu ? null : Border.all(color: c.action, width: 2),
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(20),
          child: Stack(
            fit: StackFit.expand,
            children: [
              Image.memory(m.image, fit: BoxFit.cover, cacheHeight: 400),
              const DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment(0, -.1),
                    end: Alignment.bottomCenter,
                    colors: [Color(0x00000000), Color(0xAA000000)],
                  ),
                ),
              ),
              if (de != null) Positioned(left: 8, top: 8, child: Avatar(de!, taille: 32, rond: true, bouclier: false)),
              _Bas(nom, _blanc),
            ],
          ),
        ),
      ),
    );
  }
}

/// Une page plein écran qui apparaît sur place.
Future<T?> _ouvre<T>(BuildContext context, WidgetBuilder page) => Navigator.of(context).push(
  PageRouteBuilder<T>(
    transitionDuration: t2,
    reverseTransitionDuration: t2,
    pageBuilder: (x, _, _) => page(x),
    transitionsBuilder: (_, a, _, e) => FadeTransition(opacity: a, child: e),
  ),
);

// --- en partager un

Future<void> _ajoute(BuildContext context) async {
  final s = Donnees.lis(context);
  if (s.momentsDuJour >= Moment.parJour) {
    return dit(context, '${Moment.parJour} Moments par jour au plus', icone: 'info');
  }
  final choix = await feuille<int>(
    context,
    titre: 'Nouveau Moment',
    contenu: (f) => Trio(fond: Th.of(f).carte, [
      for (final (i, (icone, nom)) in const [('camera', 'Photo'), ('image', 'Galerie'), ('text-aa', 'Texte')].indexed)
        (icone, nom, () => Navigator.of(f).pop(i)),
    ]),
  );
  if (choix == null || !context.mounted) return;
  Uint8List? photo;
  if (choix < 2) {
    photo = await s.image(choix == 0 ? Piece.photo : Piece.galerie);
    if (photo == null || !context.mounted) return;
  }
  final r = await _ouvre<Retouchee>(context, (_) => EcranRetouche(photo));
  if (r == null || !context.mounted) return;
  await feuille<void>(
    context,
    titre: 'Partager',
    suite: Builder(
      builder: (x) =>
          Text("${s.momentsDuJour + 1} sur ${Moment.parJour} aujourd'hui", style: style(14, 500, Th.of(x).gris, .1)),
    ),
    contenu: (_) => _Partage(r, instant: choix == 0),
  );
}

class _Etiquette extends StatelessWidget {
  const _Etiquette(this.t);
  final String t;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Text(t, style: style(15.5, 600, Th.of(context).encre)),
  );
}

/// Tous mes contacts, ou une catégorie que j'ai faite.
class _Pour extends StatelessWidget {
  const _Pour(this.choisie, this.onChoix);
  final String? choisie;
  final ValueChanged<String?> onChoix;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), ids = {for (final p in s.contacts) p.id};
    Widget un(String? cle, Widget nom, String dit, int n) {
      final oui = cle == choisie, encre = oui ? c.action : c.encre;
      return Touche(
        nom: '$dit, $n',
        choisi: oui,
        onTap: () => onChoix(cle),
        child: AnimatedContainer(
          duration: t2,
          constraints: const BoxConstraints(minHeight: 44),
          padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 6),
          decoration: BoxDecoration(
            color: oui ? melange(c.action, c.carte, .14) : c.carte,
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: oui ? c.action : c.carte, width: 1.8),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 7,
            children: [
              if (cle == null) Ic('users', taille: 19, couleur: encre),
              Flexible(
                child: DefaultTextStyle.merge(style: style(15.5, 560, encre), child: nom),
              ),
              Text('$n', style: style(14, 500, oui ? c.action : c.gris)),
            ],
          ),
        ),
      );
    }

    return Semantics(
      container: true,
      explicitChildNodes: true,
      label: 'Visible par',
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          un(null, const Text('Tous mes contacts'), 'Tous mes contacts', ids.length),
          for (final k in s.categories)
            if (k.auto == null)
              un(
                k.nom,
                Text.rich(avecEmojis(k.nom, taille: 15.5)),
                k.parts.$2,
                k.discussions.where(ids.contains).length,
              ),
        ],
      ),
    );
  }
}

class _Partage extends StatefulWidget {
  const _Partage(this.r, {required this.instant});
  final Retouchee r;
  final bool instant;

  @override
  State<_Partage> createState() => _PartageState();
}

class _PartageState extends State<_Partage> {
  final _legende = TextEditingController();
  String? _pour;
  var _ecran = 1, _vie = 1;

  @override
  void dispose() {
    _legende.dispose();
    super.dispose();
  }

  void _partage() {
    final vie = Duration(days: _vies[_vie]), nom = _pour == null ? _tous : Categorie(_pour!).parts.$2;
    Donnees.lis(context).partageMoment(
      widget.r.image,
      legende: _legende.text.trim(),
      ecran: Duration(seconds: _ecrans[_ecran]),
      vie: vie,
      instant: widget.instant,
      modifie: widget.r.modifie,
      pour: _pour,
    );
    dit(context, 'Partagé pour ${dureeEnMots(vie)} : $nom', icone: 'check');
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      const _Etiquette('Visible par'),
      _Pour(_pour, (p) => setState(() => _pour = p)),
      const SizedBox(height: 18),
      const _Etiquette("Temps à l'écran"),
      Segments(
        [for (final n in _ecrans) '$n s'],
        fond: Th.of(context).creux,
        choisi: _ecran,
        onChoix: (i) => setState(() => _ecran = i),
      ),
      const SizedBox(height: 16),
      const _Etiquette('Effacé partout après'),
      Segments(
        [for (final n in _vies) dureeEnMots(Duration(days: n))],
        fond: Th.of(context).creux,
        choisi: _vie,
        onChoix: (i) => setState(() => _vie = i),
      ),
      const SizedBox(height: 14),
      Case(
        child: Champ(texte: _legende, indice: 'Ajouter une légende', nom: 'Légende', max: 80, taille: 16),
      ),
      const SizedBox(height: 18),
      Gros('Partager', onTap: _partage),
    ],
  );
}

// --- en regarder un

class _Vue extends StatefulWidget {
  const _Vue(this.de, {this.moments = const []});

  /// Rien : les miens, relus à chaque changement.
  final Personne? de;
  final List<Moment> moments;

  @override
  State<_Vue> createState() => _VueState();
}

class _VueState extends State<_Vue> with SingleTickerProviderStateMixin {
  // Le temps à l'écran n'est pas une animation : il reste le même quand les mouvements sont réduits.
  late final _temps = AnimationController(vsync: this, animationBehavior: AnimationBehavior.preserve)
    ..addStatusListener((e) {
      if (e == AnimationStatus.completed) _va(_i + 1);
    });
  final _champ = TextEditingController(), _foyer = FocusNode();
  late final Source _s = Donnees.lis(context);
  late var _i = widget.de == null ? _s.mesMoments.length - 1 : 0;
  DateTime? _pose;
  Moment? _vu;

  List<Moment> get _l => widget.de == null ? _s.mesMoments : widget.moments;

  @override
  void initState() {
    super.initState();
    _foyer.addListener(() => _foyer.hasFocus ? _temps.stop() : _marche());
    WidgetsBinding.instance.addPostFrameCallback((_) => _montre());
  }

  @override
  void dispose() {
    _temps.dispose();
    _champ.dispose();
    _foyer.dispose();
    super.dispose();
  }

  /// Un lecteur d'écran avance à son rythme.
  void _marche() {
    if (mounted && !MediaQuery.accessibleNavigationOf(context)) _temps.forward();
  }

  void _montre() {
    final m = _l[_i], p = widget.de;
    if (p != null) _s.momentRegarde(p.id, m.id);
    _temps
      ..duration = m.ecran
      ..value = 0;
    _marche();
  }

  void _va(int i) {
    if (i >= _l.length) return Navigator.of(context).pop();
    setState(() => _i = i < 0 ? 0 : i);
    _montre();
  }

  Future<void> _arrete(Future<void> Function() f) async {
    _temps.stop();
    await f();
    _marche();
  }

  void _leve(TapUpDetails d) {
    final long = DateTime.now().difference(_pose!) > const Duration(milliseconds: 260);
    if (_foyer.hasFocus) return _foyer.unfocus();
    long ? _marche() : _va(_i + (d.localPosition.dx < context.size!.width / 3 ? -1 : 1));
  }

  void _repond(String t) {
    if (t.trim().isEmpty) return;
    final p = widget.de!, nav = Navigator.of(context);
    _s.repondsMoment(p.id, _l[_i], t.trim());
    nav.pop();
    ouvreDiscussion(nav.context, p.id);
  }

  void _supprime(Moment m) {
    dit(context, 'Moment supprimé partout', icone: 'trash');
    Navigator.of(context).pop();
    _s.effaceMoment(m.id);
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), l = _l;
    // Effacé pendant que la page se ferme : elle garde sa dernière image.
    final m = _vu = l.elementAtOrNull(_i) ?? _vu ?? l.last, p = widget.de ?? s.moi, mien = widget.de == null;
    final haut = margeHaut(context), cote = MediaQuery.viewInsetsOf(context).bottom, bas = margeBas(context);
    return ColoredBox(
      color: const Color(0xFF000000),
      child: Stack(
        fit: StackFit.expand,
        children: [
          Semantics(
            label: 'Moment ${_i + 1} sur ${l.length}${m.legende.isEmpty ? '' : ', ${m.legende}'}',
            hint: 'Suivant',
            onTap: () => _va(_i + 1),
            child: GestureDetector(
              excludeFromSemantics: true,
              onTapDown: (_) {
                _pose = DateTime.now();
                _temps.stop();
              },
              onTapUp: _leve,
              onTapCancel: _marche,
              child: Image.memory(m.image, fit: BoxFit.cover, gaplessPlayback: true),
            ),
          ),
          const IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Color(0xAA000000), Color(0x00000000), Color(0x00000000), Color(0xBB000000)],
                  stops: [0, .22, .68, 1],
                ),
              ),
            ),
          ),
          Positioned(
            left: 16,
            right: 16,
            top: haut,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ExcludeSemantics(
                  child: Row(
                    spacing: 4,
                    children: [
                      for (var i = 0; i < l.length; i++)
                        Expanded(
                          child: AnimatedBuilder(
                            animation: _temps,
                            builder: (_, _) => Container(
                              height: 3,
                              alignment: Alignment.centerLeft,
                              decoration: BoxDecoration(
                                color: const Color(0x55FFFFFF),
                                borderRadius: BorderRadius.circular(2),
                              ),
                              child: FractionallySizedBox(
                                widthFactor: i < _i
                                    ? 1
                                    : i > _i
                                    ? 0
                                    : _temps.value,
                                child: DecoratedBox(
                                  decoration: BoxDecoration(color: _blanc, borderRadius: BorderRadius.circular(2)),
                                  child: const SizedBox(height: 3),
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Avatar(p, taille: 42, rond: true, bouclier: false),
                    const SizedBox(width: 11),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            mien ? 'Mon Moment' : p.nom,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: style(16.5, 600, _blanc).copyWith(height: 1.25),
                          ),
                          Text.rich(
                            TextSpan(
                              children: [
                                TextSpan(text: ilYa(m.heure, s.maintenant)),
                                if (!mien && m.instant) ...[
                                  const WidgetSpan(
                                    alignment: PlaceholderAlignment.middle,
                                    child: Padding(
                                      padding: EdgeInsets.only(left: 9, right: 5),
                                      child: Ic('camera', taille: 15, couleur: Color(0xD9FFFFFF)),
                                    ),
                                  ),
                                  TextSpan(text: "Prise à l'instant${m.modifie ? ', modifiée' : ''}"),
                                ],
                              ],
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: style(13.5, 400, const Color(0xD9FFFFFF)).copyWith(height: 1.25),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Rond(
                      'x',
                      nom: 'Fermer',
                      fond: const Color(0x59000000),
                      couleur: _blanc,
                      onTap: () => Navigator.of(context).pop(),
                    ),
                  ],
                ),
                if (mien)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Wrap(
                      spacing: 8,
                      children: [
                        _Puce(
                          m.pour == null ? 'users' : null,
                          m.pour ?? _tous,
                          nom: 'Visible par ${m.pour ?? _tous}. Changer',
                          onTap: () => _arrete(
                            () => feuille(
                              context,
                              titre: 'Visible par',
                              contenu: (f) => Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                spacing: 18,
                                children: [
                                  _Pour(
                                    Donnees.of(f).mesMoments.where((x) => x.id == m.id).firstOrNull?.pour,
                                    (k) => s.montreMoment(m.id, k),
                                  ),
                                  Gros('Terminé', onTap: () => Navigator.of(f).pop()),
                                ],
                              ),
                            ),
                          ),
                        ),
                        _Puce('hourglass-medium', _encore(m.fin.difference(s.maintenant))),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          if (m.legende.isNotEmpty)
            Positioned(
              left: 16,
              right: 16,
              bottom: bas + 78,
              child: IgnorePointer(
                child: Text(
                  m.legende,
                  textAlign: TextAlign.center,
                  style: style(21, 650, _blanc).copyWith(
                    shadows: const [Shadow(color: Color(0xAA000000), blurRadius: 8, offset: Offset(0, 1))],
                  ),
                ),
              ),
            ),
          Positioned(
            left: 16,
            right: 16,
            bottom: cote > 0 ? cote + 10 : bas,
            child: mien
                ? Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    spacing: 10,
                    children: [
                      Flexible(flex: 5, child: _VuPar(m.vus, onTap: () => _arrete(() => _vus(context, m)))),
                      Flexible(
                        flex: 4,
                        child: _BoutonBas(
                          const Color(0xFFC62A45),
                          onTap: () => _supprime(m),
                          children: [
                            const Ic('trash', taille: 20, couleur: _blanc),
                            Flexible(
                              child: FittedBox(
                                fit: BoxFit.scaleDown,
                                child: Text('Supprimer', style: style(15.5, 600, _blanc)),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  )
                : Container(
                    constraints: const BoxConstraints(minHeight: 50),
                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
                    alignment: Alignment.centerLeft,
                    decoration: BoxDecoration(
                      color: const Color(0x77000000),
                      borderRadius: BorderRadius.circular(25),
                      border: Border.all(color: const Color(0x55FFFFFF)),
                    ),
                    child: Champ(
                      texte: _champ,
                      foyer: _foyer,
                      indice: 'Répondre à ${p.nom}',
                      taille: 16,
                      couleur: _blanc,
                      couleurIndice: const Color(0xCCFFFFFF),
                      envoie: true,
                      onValide: _repond,
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

String _encore(Duration d) => 'Encore ${reste(d).replaceFirst(' j', ' jours')}';

class _Puce extends StatelessWidget {
  const _Puce(this.icone, this.texte, {this.nom, this.onTap});
  final String? icone;
  final String texte;
  final String? nom;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Container(
        constraints: const BoxConstraints(minHeight: 34),
        padding: const EdgeInsets.symmetric(horizontal: 13),
        decoration: BoxDecoration(
          color: const Color(0x66000000),
          borderRadius: BorderRadius.circular(17),
          border: onTap == null ? null : Border.all(color: const Color(0x44FFFFFF)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 7,
          children: [
            if (icone != null) Ic(icone!, taille: 17, couleur: _blanc),
            Text.rich(avecEmojis(texte, taille: 14), style: style(14, 560, _blanc)),
            if (onTap != null)
              const RotatedBox(quarterTurns: 1, child: Ic('caret-right', taille: 13, couleur: Color(0xCCFFFFFF))),
          ],
        ),
      ),
    );
    return onTap == null ? p : Touche(nom: nom, onTap: onTap, child: p);
  }
}

class _BoutonBas extends StatelessWidget {
  const _BoutonBas(this.fond, {required this.children, this.onTap, this.nom});
  final Color fond;
  final List<Widget> children;
  final VoidCallback? onTap;
  final String? nom;

  @override
  Widget build(BuildContext context) => Touche(
    nom: nom,
    onTap: onTap,
    child: Container(
      constraints: const BoxConstraints(minHeight: 52),
      padding: const EdgeInsets.symmetric(horizontal: 14),
      decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(26)),
      child: Row(mainAxisSize: MainAxisSize.min, spacing: 8, children: children),
    ),
  );
}

/// Trois visages et le nombre de vues ; rien à ouvrir tant que personne n'a vu.
class _VuPar extends StatelessWidget {
  const _VuPar(this.vus, {required this.onTap});
  final List<(Personne, DateTime)> vus;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final n = vus.length, trois = vus.take(3).toList();
    return _BoutonBas(
      const Color(0x77000000),
      nom: n == 0 ? 'Aucune vue' : 'Vu par $n',
      onTap: n == 0 ? null : onTap,
      children: n == 0
          ? [
              const Ic('eye', taille: 20, couleur: _blanc),
              Flexible(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text('Aucune vue', style: style(15.5, 600, _blanc)),
                ),
              ),
            ]
          : [
              SizedBox(
                width: 32 + 24.0 * (trois.length - 1),
                height: 32,
                child: Stack(
                  children: [
                    for (final (i, (p, _)) in trois.indexed)
                      Positioned(left: 24.0 * i, child: Avatar(p, taille: 32, rond: true, bouclier: false)),
                  ],
                ),
              ),
              Flexible(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text('Vu par $n', style: style(15.5, 600, _blanc)),
                ),
              ),
              const Ic('caret-right', taille: 15, couleur: Color(0xBFFFFFFF)),
            ],
    );
  }
}

/// Les gestes ne se montrent qu'une fois.
var _gestesMontres = false;

/// Qui a vu : toucher ouvre la fiche, tirer vers la gauche écrit, vers la droite ajoute une personne hors
/// contacts. À elle, écrire passe par une demande.
Future<void> _vus(BuildContext context, Moment m) {
  final montre = !_gestesMontres;
  _gestesMontres = true;
  return feuille(
    context,
    titre: 'Vu par ${m.vus.length}',
    contenu: (f) {
      final s = Donnees.of(f), c = Th.of(f), nav = Navigator.of(f), ids = {for (final p in s.contacts) p.id};
      void ajoute(Personne p) {
        if (s.demandee(p.id)) return;
        s.demande(p);
        dit(f, 'Demande envoyée à ${p.nom}', icone: 'user-plus');
      }

      Widget ligne(Personne p, DateTime quand, bool premiere) {
        final contact = ids.contains(p.id);
        return Tirer(
          key: ValueKey(p.id),
          fond: c.carte,
          montre: montre && premiere,
          versDroite: contact
              ? null
              : (
                  icone: 'user-plus',
                  nom: 'Ajouter',
                  fond: const Color(0xFF17804F),
                  encre: _blanc,
                  fait: () => ajoute(p),
                ),
          versGauche: !contact && s.demandee(p.id)
              ? null
              : (
                  icone: 'chat-circle-dots!',
                  nom: 'Écrire',
                  fond: c.action,
                  encre: c.sur,
                  fait: () {
                    if (!contact) {
                      _ecrisDemande(f, p);
                      return;
                    }
                    nav.popUntil((r) => r.isFirst);
                    ouvreDiscussion(nav.context, p.id);
                  },
                ),
          child: Touche(
            nom: 'Profil de ${p.nom}, ${ilYa(quand, s.maintenant)}',
            retrait: 1,
            onTap: () =>
                contact ? ouvreFiche(f, s.discussion(p.id)!, ici: false) : _horsContacts(f, p, () => ajoute(p)),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 8, 10, 8),
              child: Row(
                children: [
                  Avatar(p, taille: 46),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(p.nom, style: style(16.5, 600, c.encre).copyWith(height: 1.3)),
                        Text(
                          s.demandee(p.id) ? 'Demande envoyée' : ilYa(quand, s.maintenant),
                          style: style(13.5, 400, c.gris).copyWith(height: 1.3),
                        ),
                      ],
                    ),
                  ),
                  Ic('caret-right', taille: 17, couleur: c.gris),
                ],
              ),
            ),
          ),
        );
      }

      final contacts = [
            for (final v in m.vus)
              if (ids.contains(v.$1.id)) v,
          ],
          autres = [
            for (final v in m.vus)
              if (!ids.contains(v.$1.id)) v,
          ];
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (titre, l) in [('Contacts', contacts), ('Hors contacts', autres)])
            if (l.isNotEmpty) ...[
              Padding(
                padding: const EdgeInsets.fromLTRB(0, 4, 0, 8),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(titre, style: style(14, 500, c.gris, .11)),
                    Text('${l.length}', style: style(14, 500, c.gris)),
                  ],
                ),
              ),
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: [for (final (p, t) in l) ligne(p, t, p == (autres.firstOrNull ?? contacts.first).$1)],
                ),
              ),
            ],
        ],
      );
    },
  );
}

/// Quelqu'un que je n'ai pas dans mes contacts.
Future<void> _horsContacts(BuildContext context, Personne p, VoidCallback ajoute) => feuille(
  context,
  contenu: (f) {
    final c = Th.of(f), deja = Donnees.of(f).demandee(p.id);
    Widget bouton(String icone, String nom, VoidCallback fait) => Expanded(
      child: Touche(
        nom: nom,
        onTap: fait,
        child: Container(
          constraints: const BoxConstraints(minHeight: 70),
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(22)),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 5,
            children: [
              Ic(icone, taille: 23, couleur: c.action),
              Text(nom, style: style(14, 600, c.action)),
            ],
          ),
        ),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Center(child: Avatar(p, taille: 78)),
        const SizedBox(height: 10),
        Text(p.nom, textAlign: TextAlign.center, style: style(24, 600, c.encre, -.3)),
        Text('@${p.compte}', textAlign: TextAlign.center, style: style(14.5, 400, c.gris)),
        const SizedBox(height: 10),
        if (deja)
          const Geste('Demande envoyée', onTap: null)
        else
          Row(
            spacing: 8,
            children: [
              bouton('user-plus', 'Ajouter', ajoute),
              bouton('chat-circle-dots!', 'Écrire', () => _ecrisDemande(f, p)),
            ],
          ),
        const SizedBox(height: 6),
        if (Donnees.of(f).sait(Fonction.signalement))
          Geste(
            'Signaler',
            danger: true,
            onTap: () {
              Navigator.of(f).pop();
              signale(context, p);
            },
          ),
      ],
    );
  },
);

/// Écrire à une personne hors contacts : une demande, avec un mot.
Future<void> _ecrisDemande(BuildContext context, Personne p) => feuille(context, contenu: (_) => _Demande(p));

class _Demande extends StatefulWidget {
  const _Demande(this.p);
  final Personne p;
  @override
  State<_Demande> createState() => _DemandeState();
}

class _DemandeState extends State<_Demande> {
  static const _max = 200;
  final _mot = TextEditingController();

  @override
  void dispose() {
    _mot.dispose();
    super.dispose();
  }

  Future<void> _envoie() async {
    final nav = Navigator.of(context), p = widget.p;
    final parti = await Donnees.lis(context).ecrisDemande(p, _mot.text.trim());
    if (!mounted) return;
    if (!parti) return dit(context, 'Demande non envoyée', icone: 'x-circle');
    dit(context, 'Demande envoyée à ${p.nom}', icone: 'user-plus');
    nav.pop();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), p = widget.p;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          spacing: 14,
          children: [
            Avatar(p, taille: 66),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(p.nom, style: style(23, 600, c.encre, -.3).copyWith(height: 1.25)),
                  Text('@${p.compte}', style: style(14.5, 400, c.gris)),
                ],
              ),
            ),
            // La place de la croix de la feuille.
            const SizedBox(width: 34),
          ],
        ),
        const SizedBox(height: 16),
        Text('Votre message pour ${p.nom}', style: style(15.5, 600, c.encre)),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 14, 8),
          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(22)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 68),
                child: Align(
                  alignment: Alignment.topLeft,
                  heightFactor: 1,
                  child: Champ(
                    texte: _mot,
                    indice: 'Présentez-vous',
                    nom: 'Votre message pour ${p.nom}',
                    lignes: 5,
                    max: _max,
                    onChanged: (_) => setState(() {}),
                  ),
                ),
              ),
              Text('${_mot.text.characters.length}/$_max', style: style(13, 400, c.gris)),
            ],
          ),
        ),
        const SizedBox(height: 18),
        Gros('Envoyer la demande', onTap: _envoie),
      ],
    );
  }
}
