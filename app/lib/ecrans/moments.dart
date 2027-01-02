import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/anneau.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/decompte.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/efface.dart';
import '../commun/emoji.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/segments.dart';
import '../commun/temps.dart';
import '../commun/tirer.dart';
import '../modele/camera.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../commun/categorie.dart';
import 'camera.dart';
import 'conversation.dart';
import 'demande_mot.dart';
import 'fiche.dart';
import 'moments_publics.dart';
import 'relecture.dart';
import 'retouche.dart';
import 'signalement.dart';

const _blanc = Color(0xFFFFFFFF);
final _sous = style(13.5, 400, const Color(0xD9FFFFFF)).copyWith(height: 1.25);
const _tous = 'Mes contacts';

/// Privés ou publics, il y en a dans cette version.
bool momentsOuverts(Source s) => s.sait(Fonction.moments) || s.sait(Fonction.momentsPublics);

class RangeeMoments extends StatefulWidget {
  const RangeeMoments({super.key});
  @override
  State<RangeeMoments> createState() => _RangeeMomentsState();
}

class _RangeeMomentsState extends State<RangeeMoments> {
  /// Les vignettes à l'écran : celles de la source, et celles qui finissent de s'effacer.
  var _vues = <_Vignette>[];
  final _partis = <String>{};

  /// L'identité dont les Moments ont été relus.
  String? _moi;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final s = Donnees.of(context);
    if (!s.sait(Fonction.momentsPublics) || _moi == s.moi.id) return;
    final moi = _moi = s.moi.id;
    WidgetsBinding.instance.addPostFrameCallback((_) => s.chercheMoments(moi));
  }

  void _relit(Source s, DateTime n) {
    Moment? dernier(List<Moment> l) => l.where((m) => m.fin.isAfter(n)).lastOrNull;
    final l = [
      if (dernier(s.mesMoments) case final m?) _Vignette('', m, onTap: () => _ouvre(context, (_) => const _Vue(null))),
      for (final (p, tous) in s.moments)
        if (!s.cachee(p.id))
          if (dernier(tous) case final m?)
            _Vignette(
              p.id,
              m,
              nom: p.nom,
              vu: s.momentsVus(p.id),
              onTap: () => _ouvre(context, (_) => _Vue(p, moments: tous)),
            ),
    ];
    final ici = {for (final v in l) v.de};
    _partis.removeAll(ici);
    for (final (i, v) in _vues.indexed) {
      if (ici.contains(v.de)) continue;
      _partis.add(v.de);
      l.insert(min(i, l.length), v);
    }
    _vues = l;
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Titre('Moments', marge: EdgeInsets.fromLTRB(24, 9, 24, 0)),
        SizedBox(
          height: 140,
          child: Seconde((n) {
            _relit(s, n);
            return ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 20),
              children: [
                Touche(
                  nom: 'Ajouter un Moment',
                  onTap: () => nouveauMoment(context),
                  child: Container(
                    width: 84,
                    height: 124,
                    margin: const EdgeInsets.fromLTRB(5, 5, 15, 11),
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
                for (final v in _vues)
                  _SenVa(
                    key: ValueKey(v.de),
                    parti: _partis.contains(v.de),
                    fini: () => setState(() {
                      _partis.remove(v.de);
                      _vues = [..._vues.where((x) => x.de != v.de)];
                    }),
                    child: v,
                  ),
              ],
            );
          }),
        ),
      ],
    );
  }
}

class _SenVa extends StatefulWidget {
  const _SenVa({super.key, required this.parti, required this.fini, required this.child});
  final bool parti;
  final VoidCallback fini;
  final Widget child;
  @override
  State<_SenVa> createState() => _SenVaState();
}

class _SenVaState extends State<_SenVa> with SingleTickerProviderStateMixin {
  late final _a = AnimationController(vsync: this, duration: Efface.duree);

  @override
  void didUpdateWidget(_SenVa avant) {
    super.didUpdateWidget(avant);
    if (widget.parti == avant.parti) return;
    _a.value = 0;
    if (!widget.parti) return;
    _a.animateTo(1, duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : null).whenComplete(widget.fini);
  }

  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => !widget.parti
      ? widget.child
      : ExcludeSemantics(
          child: AnimatedBuilder(
            animation: _a,
            child: widget.child,
            builder: (_, e) => Efface(_a.value, sens: -1, axe: Axis.horizontal, child: e!),
          ),
        );
}

class _Bas extends StatelessWidget {
  const _Bas(this.nom, this.couleur, {this.reste});
  final String nom;
  final String? reste;
  final Color couleur;

  @override
  Widget build(BuildContext context) => Positioned(
    left: 6,
    right: 6,
    bottom: 9,
    child: Column(
      children: [
        Text(nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: style(13.5, 600, couleur).copyWith(height: 1.2)),
        if (reste != null)
          Text(reste!, maxLines: 1, style: style(12, 550, couleur.withValues(alpha: .85)).copyWith(height: 1.2)),
      ],
    ),
  );
}

/// La photo, le temps qui lui reste, et le même contour que l'heure d'un message.
class _Vignette extends StatelessWidget {
  const _Vignette(this.de, this.m, {this.nom, required this.onTap, this.vu = false});

  /// Son compte ; vide pour le mien.
  final String de;
  final Moment m;
  final String? nom;
  final bool vu;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), reste = m.fin.difference(Donnees.lis(context).maintenant);
    final part = reste.inMilliseconds / m.fin.difference(m.heure).inMilliseconds;
    return Touche(
      nom: [
        nom == null ? 'Mon Moment' : 'Moment de $nom',
        if (vu) 'déjà vu',
        ?_cache(m),
        'encore ${rebours(reste)}',
      ].join(', '),
      onTap: onTap,
      child: Container(
        width: 94,
        margin: const EdgeInsets.only(right: 10, bottom: 6),
        child: CustomPaint(
          painter: ContourTemps(1, c.encre.withValues(alpha: .09), trait: 3, rayon: 23.5, change: false),
          foregroundPainter: ContourTemps(part, c.action, trait: 3, rayon: 23.5, opacite: vu ? .5 : 1),
          child: Padding(
            padding: const EdgeInsets.all(5),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ImageMoment(m, hauteur: 400),
                  const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment(0, -.1),
                        end: Alignment.bottomCenter,
                        colors: [Color(0x00000000), Color(0xAA000000)],
                      ),
                    ),
                  ),
                  _Bas(nom ?? 'Le mien', _blanc, reste: _cache(m) ?? rebours(reste)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Pourquoi il n'est plus montré ; rien : il l'est.
String? _cache(Moment m) => switch (m.etat) {
  EtatMoment.visible => null,
  EtatMoment.masque => 'Masqué',
  EtatMoment.retire => 'Retiré',
};

/// Masqué, un Moment ne se relit plus : son image n'est là que si elle l'était déjà. Une vidéo n'en a pas avant d'être vue.
class ImageMoment extends StatelessWidget {
  const ImageMoment(this.m, {super.key, this.hauteur});
  final Moment m;
  final int? hauteur;

  @override
  Widget build(BuildContext context) => m.image == null
      ? ColoredBox(
          color: const Color(0xFF26332F),
          child: Center(
            child: Ic(
              _cache(m) != null
                  ? 'eye-slash'
                  : m.film == null
                  ? 'image'
                  : 'play!',
              taille: 30,
              couleur: const Color(0x99FFFFFF),
            ),
          ),
        )
      : Image.memory(
          m.image!,
          fit: BoxFit.cover,
          gaplessPlayback: true,
          cacheHeight: hauteur,
          excludeFromSemantics: true,
        );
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

/// L'appareil photo, ou un texte ; puis qui le voit. Rien ne vient de la galerie.
Future<void> nouveauMoment(BuildContext context) async {
  final s = Donnees.lis(context);
  if (s.identites.any((i) => i.personne.id == s.moi.id && i.fin != null)) {
    return dit(context, 'Une identité jetable ne publie pas de Moments', icone: 'info');
  }
  if (s.momentsDuJour >= Moment.parJour) {
    return dit(context, '${Moment.parJour} Moments par jour au plus', icone: 'info');
  }
  Photo? prise;
  if (s.sait(Fonction.camera)) {
    final r = await ouvreCamera(context, max: Moment.filmMax, texte: true);
    if (r == null || !context.mounted) return;
    prise = r.photo;
  }
  if (prise == null) {
    final r = await _ouvre<Retouchee>(context, (_) => const EcranRetouche(null));
    if (!context.mounted) return;
    if (r != null) return _partage(context, Photo(r.image), instant: false, modifie: false);
    // Quitter le texte ramène à l'appareil photo.
    if (s.sait(Fonction.camera)) await nouveauMoment(context);
    return;
  }
  final p = prise;
  final r = await feuille<({Photo photo, bool modifie})>(context, contenu: (_) => _Prise(p));
  if (r != null && context.mounted) await _partage(context, r.photo, instant: true, modifie: r.modifie);
}

Future<void> _partage(BuildContext context, Photo p, {required bool instant, required bool modifie}) {
  final reste = Moment.parJour - Donnees.lis(context).momentsDuJour;
  return feuille<void>(
    context,
    titre: 'Partager',
    suite: reste > 3
        ? null
        : Builder(builder: (x) => Text("Encore $reste aujourd'hui", style: style(14, 500, Th.of(x).gris, .1))),
    contenu: (_) => _Partage(p, instant: instant, modifie: modifie),
  );
}

class _Prise extends StatefulWidget {
  const _Prise(this.p);
  final Photo p;
  @override
  State<_Prise> createState() => _PriseState();
}

class _PriseState extends State<_Prise> {
  late var _p = widget.p;
  var _modifie = false;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    spacing: 16,
    children: [
      PhotoAOuvrir(
        _p,
        instant: true,
        modifie: _modifie,
        onModifie: (r) => setState(() {
          _p = _p.avec(image: r.image);
          _modifie |= r.modifie;
        }),
      ),
      Gros('Choisir qui le voit', onTap: () => Navigator.of(context).pop((photo: _p, modifie: _modifie))),
    ],
  );
}

typedef _Public = ({List<String> pour, bool public});

/// Privé : tous mes contacts, ou des catégories que j'ai faites. Public : tout le monde.
class _Pour extends StatelessWidget {
  const _Pour(this.v, this.onChoix);
  final _Public v;
  final ValueChanged<_Public> onChoix;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), ids = {for (final p in s.visibles) p.id};
    Widget un(Categorie? k, int n) {
      final t = k == null ? null : tonsCategorie(k.teinte, nuit: c.nuit);
      final oui = k == null ? v.pour.isEmpty : v.pour.contains(k.nom);
      final ton = t?.plein ?? c.action, sur = t?.sur ?? c.sur, nu = k != null && !oui;
      return Touche(
        nom: '${k?.nom ?? 'Tous'}, $n',
        coche: oui,
        onTap: () => onChoix((
          public: false,
          pour: k == null
              ? const []
              : oui
              ? [...v.pour.where((x) => x != k.nom)]
              : [...v.pour, k.nom],
        )),
        child: AnimatedContainer(
          duration: t2,
          constraints: const BoxConstraints(minHeight: 44, minWidth: 44),
          padding: nu ? EdgeInsets.zero : const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
          decoration: BoxDecoration(color: oui ? ton : c.carte, borderRadius: BorderRadius.circular(22)),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 7,
            children: [
              if (k != null) Ic(k.dessin, taille: oui ? 22 : 20, couleur: oui ? sur : ton),
              if (!nu) ...[
                Flexible(
                  child: Text.rich(
                    avecEmojis(k?.nom ?? 'Tous', taille: 15.5),
                    style: style(15.5, 600, oui ? sur : c.encre),
                  ),
                ),
                Text('$n', style: style(14, 500, oui ? sur : c.gris)),
              ],
            ],
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        if (s.sait(Fonction.moments) && s.sait(Fonction.momentsPublics))
          Segments(
            const ['Privé', 'Public'],
            fond: c.creux,
            choisi: v.public ? 1 : 0,
            onChoix: (i) => onChoix((public: i == 1, pour: const [])),
          ),
        if (v.public)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text(
              "Visible par toute personne sur Shhgone. S'il est signalé, Shhgone le regarde.",
              style: style(14.5, 400, c.gris).copyWith(height: 1.4),
            ),
          )
        else
          Semantics(
            container: true,
            explicitChildNodes: true,
            label: 'Visible par',
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                un(null, ids.length),
                for (final k in s.categories)
                  if (k.auto == null) un(k, k.discussions.where(ids.contains).length),
              ],
            ),
          ),
      ],
    );
  }
}

String _qui(_Public v) => v.public
    ? 'Public'
    : v.pour.isEmpty
    ? _tous
    : v.pour.join(', ');

class _Partage extends StatefulWidget {
  const _Partage(this.p, {required this.instant, required this.modifie});
  final Photo p;
  final bool instant, modifie;

  @override
  State<_Partage> createState() => _PartageState();
}

class _PartageState extends State<_Partage> {
  final _legende = TextEditingController();
  late final Source _s = Donnees.lis(context);
  late _Public _pour = (
    pour: const [],
    public: _s.sait(Fonction.momentsPublics) && (!_s.sait(Fonction.moments) || _s.reglages.rang(Choix.moments) == 1),
  );

  /// Coupée, la publication se reprend ; changer qui le voit la recommence.
  var _part = false, _coupee = false;

  @override
  void dispose() {
    _legende.dispose();
    super.dispose();
  }

  Future<void> _partage() async {
    final nav = Navigator.of(context);
    setState(() => _part = true);
    final r = await (_coupee
        ? _s.reprendsMoment()
        : _s.partageMoment(
            widget.p,
            legende: _legende.text.trim(),
            instant: widget.instant,
            modifie: widget.modifie,
            pour: _pour.pour,
            public: _pour.public,
          ));
    if (!mounted) return;
    setState(() {
      _part = false;
      _coupee = r == Publication.coupee;
    });
    final (texte, icone) = switch (r) {
      Publication.faite => ('Partagé pour ${rebours(_s.vieMoment)}\u202F: ${_qui(_pour)}', 'check'),
      Publication.coupee => ('Réseau coupé, Moment à reprendre', 'wifi-slash'),
      Publication.limite => ('${Moment.parJour} Moments par jour au plus', 'info'),
      Publication.plein => ('Plus de place, Moment non publié', 'x-circle'),
      Publication.refusee => ('Moment non publié, à refaire', 'x-circle'),
    };
    dit(context, texte, icone: icone);
    if (r == Publication.faite) nav.pop();
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Row(
        spacing: 12,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(14),
            child: Image.memory(
              widget.p.image!,
              width: 52,
              height: 72,
              fit: BoxFit.cover,
              gaplessPlayback: true,
              semanticLabel: 'Aperçu',
            ),
          ),
          Expanded(
            child: widget.instant && _s.sait(Fonction.moments)
                ? Case(
                    child: Champ(texte: _legende, indice: 'Ajouter une légende', nom: 'Légende', max: 80, taille: 16),
                  )
                : Text(widget.instant ? 'Photo' : 'Moment écrit', style: style(16, 560, Th.of(context).encre)),
          ),
        ],
      ),
      const SizedBox(height: 18),
      if (_s.sait(Fonction.moments)) ...[
        Text('Visible par', style: style(15.5, 600, Th.of(context).encre)),
        const SizedBox(height: 10),
      ],
      _Pour(
        _pour,
        (v) => setState(() {
          _pour = v;
          _coupee = false;
        }),
      ),
      const SizedBox(height: 18),
      Gros(
        _part
            ? 'Publication…'
            : _coupee
            ? 'Reprendre'
            : _pour.public
            ? 'Publier pour tout le monde'
            : 'Partager',
        onTap: _part ? null : _partage,
      ),
    ],
  );
}

// --- en regarder un

/// Les Moments publics [l] d'une personne, à partir du [debut]-ième.
Future<void> regardePublics(BuildContext context, Personne p, List<Moment> l, int debut) =>
    _ouvre(context, (_) => _Vue(p, moments: l, debut: debut, public: true));

class _Vue extends StatefulWidget {
  const _Vue(this.de, {this.moments = const [], this.debut = 0, this.public = false});

  /// Rien : les miens, relus à chaque changement.
  final Personne? de;
  final List<Moment> moments;
  final int debut;
  final bool public;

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
  late var _i = widget.de == null ? _s.mesMoments.length - 1 : widget.debut;
  DateTime? _pose;
  Moment? _vu;
  Timer? _fini;

  /// La vidéo de celui qu'on regarde ; [_attend] : elle arrive, le temps ne passe pas.
  Lecteur? _film;
  var _attend = false;
  late final _vie = AppLifecycleListener(onHide: _tiens, onShow: _marche);

  List<Moment> get _l => widget.de == null ? _s.mesMoments : widget.moments;

  @override
  void initState() {
    super.initState();
    _vie;
    _foyer.addListener(() => _foyer.hasFocus ? _tiens() : _marche());
    WidgetsBinding.instance.addPostFrameCallback((_) => _montre());
  }

  @override
  void dispose() {
    _fini?.cancel();
    _vie.dispose();
    _film?.ferme();
    _temps.dispose();
    _champ.dispose();
    _foyer.dispose();
    super.dispose();
  }

  /// Un lecteur d'écran avance à son rythme.
  void _marche() {
    if (!mounted || _attend) return;
    // Fini pendant qu'on y répondait.
    if (_vu case final m? when !m.fin.isAfter(_s.maintenant)) return _va(_i + 1);
    _film?.joue(true);
    if (!MediaQuery.accessibleNavigationOf(context)) _temps.forward();
  }

  void _tiens() {
    _temps.stop();
    _film?.joue(false);
  }

  Future<void> _ouvreFilm(Moment m) async {
    final l = await _s.ouvreMoment(widget.de?.id ?? _s.moi.id, m);
    if (!mounted || _vu?.id != m.id || !_attend) return l?.ferme();
    setState(() {
      _attend = false;
      _film = l;
    });
    if (l != null && l.duree > Duration.zero) _temps.duration = l.duree;
    if (_foyer.hasFocus || ModalRoute.isCurrentOf(context) != true) return;
    if (l == null) dit(context, 'Cette vidéo ne se lit pas', icone: 'warning');
    _marche();
  }

  void _montre() {
    final m = _l[_i], p = widget.de;
    if (p != null) _s.momentRegarde(p.id, m.id);
    _fini?.cancel();
    _fini = Timer(m.fin.difference(_s.maintenant), () {
      // Une réponse ou une feuille en cours se finit d'abord.
      if (!_foyer.hasFocus && ModalRoute.isCurrentOf(context) == true) _va(_i + 1);
    });
    _temps
      ..duration = m.ecran
      ..value = 0;
    _film?.ferme();
    setState(() {
      _vu = m;
      _film = null;
      _attend = m.film != null && m.etat == EtatMoment.visible && _s.sait(Fonction.videos);
    });
    _attend ? _ouvreFilm(m) : _marche();
  }

  void _va(int i) {
    final l = _l, n = _s.maintenant;
    i = max(i, 0);
    while (i < l.length && !l[i].fin.isAfter(n)) {
      i++;
    }
    if (i >= l.length) return Navigator.of(context).pop();
    setState(() => _i = i);
    _montre();
  }

  Future<void> _arrete(Future<void> Function() f) async {
    _tiens();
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

  Future<void> _signale(Moment m) async {
    final nav = Navigator.of(context), page = ModalRoute.of(context);
    int? motif;
    await _arrete(() async => motif = await signaleMoment(context, widget.de!, m));
    if (motif == null || !mounted) return;
    if (page?.isCurrent == true) nav.pop();
    motif == Moment.enfant
        ? await momentSignale(nav.context)
        : dit(nav.context, 'Signalé, ce Moment ne vous sera plus montré', icone: 'flag');
  }

  Future<void> _supprime(Moment m) async {
    final nav = Navigator.of(context), page = ModalRoute.of(context);
    final fait = await _s.effaceMoment(m.id);
    if (!mounted) return;
    dit(
      context,
      fait ? 'Moment supprimé partout' : 'Moment non supprimé, à refaire',
      icone: fait ? 'trash' : 'x-circle',
    );
    if (fait && page != null && page.isCurrent) nav.pop();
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
                _tiens();
              },
              onTapUp: _leve,
              onTapCancel: _marche,
              child: _film == null || _vu?.id != m.id
                  ? ImageMoment(m)
                  : ColoredBox(color: const Color(0xFF000000), child: _film!.vue),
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
                          Seconde(
                            (n) => Text(
                              '${_cache(m) ?? ilYa(m.heure, n)}'
                              '${mien && _cache(m) == null ? '' : ', encore ${rebours(m.fin.difference(n))}'}',
                              style: _sous,
                            ),
                          ),
                          if (!mien && m.instant)
                            Row(
                              spacing: 5,
                              children: [
                                Ic('camera', taille: 15, couleur: _sous.color),
                                Flexible(
                                  child: Text(
                                    "Prise à l'instant${m.modifie ? ', modifiée' : ''}",
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: _sous,
                                  ),
                                ),
                              ],
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    if (widget.public) ...[
                      Rond(
                        'flag',
                        nom: 'Signaler ce Moment',
                        glace: Glace.photo,
                        couleur: _blanc,
                        onTap: () => _signale(m),
                      ),
                      const SizedBox(width: 8),
                    ],
                    Rond(
                      'x',
                      nom: 'Fermer',
                      glace: Glace.photo,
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
                        if (Moment.motifs[m.motif] case final e?) _Puce('flag', e),
                        if (m.contestation == Contestation.attend) const _Puce('clock', 'Contestation envoyée'),
                        if (m.contestation == Contestation.repondue) const _Puce('scales', 'Contestation examinée'),
                        if (m.etat == EtatMoment.visible)
                          _Puce(
                            m.public ? 'globe-simple' : 'users',
                            _qui((pour: m.pour, public: m.public)),
                            nom: 'Visible par ${_qui((pour: m.pour, public: m.public))}. Changer',
                            onTap: !s.sait(Fonction.moments)
                                ? null
                                : () => _arrete(
                                    () => feuille(
                                      context,
                                      titre: 'Visible par',
                                      contenu: (f) {
                                        final x = Donnees.of(f).mesMoments.where((x) => x.id == m.id).firstOrNull ?? m;
                                        return Column(
                                          crossAxisAlignment: CrossAxisAlignment.stretch,
                                          spacing: 18,
                                          children: [
                                            _Pour((
                                              pour: x.pour,
                                              public: x.public,
                                            ), (v) => s.montreMoment(m.id, v.pour, public: v.public)),
                                            Gros('Terminé', onTap: () => Navigator.of(f).pop()),
                                          ],
                                        );
                                      },
                                    ),
                                  ),
                          ),
                        if (_cache(m) == null) _Puce('hourglass-medium', _encore(m.fin.difference(s.maintenant))),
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
                      if (s.sait(Fonction.contesteMoment) &&
                          m.etat != EtatMoment.visible &&
                          m.contestation == Contestation.aucune)
                        Flexible(
                          flex: 5,
                          child: _BoutonBas(
                            const Color(0x77000000),
                            onTap: () => _arrete(() => conteste(context, m)),
                            children: [
                              const Ic('scales', taille: 20, couleur: _blanc),
                              Flexible(child: Entier('Contester', style: style(15.5, 600, _blanc))),
                            ],
                          ),
                        )
                      else if (s.sait(Fonction.moments))
                        Flexible(flex: 5, child: _VuPar(m.vus, onTap: () => _arrete(() => _vus(context, m))))
                      else
                        const SizedBox(),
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
                : !s.contacts.any((x) => x.id == p.id)
                ? Align(
                    alignment: Alignment.centerLeft,
                    child: _BoutonBas(
                      const Color(0x77000000),
                      onTap: s.demandee(p.id) ? null : () => _arrete(() async => demandeA(context, p)),
                      children: [
                        Ic(s.demandee(p.id) ? 'check' : 'plus', taille: 20, couleur: _blanc),
                        Text(s.demandee(p.id) ? 'Demandé' : 'Ajouter', style: style(15.5, 600, _blanc)),
                      ],
                    ),
                  )
                : !s.sait(Fonction.moments)
                ? const SizedBox()
                : Verre(
                    rayon: 25,
                    glace: Glace.photo,
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 50),
                      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
                      alignment: Alignment.centerLeft,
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
          ),
        ],
      ),
    );
  }
}

String _encore(Duration d) => 'Encore ${rebours(d)}';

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
            Flexible(
              child: Text.rich(
                avecEmojis(texte, taille: 14),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: style(14, 560, _blanc),
              ),
            ),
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
        if (!s.demandee(p.id)) demandeA(f, p);
      }

      Widget ligne(Personne p, DateTime quand, bool premiere) {
        final contact = ids.contains(p.id);
        return Tirer(
          key: ValueKey(p.id),
          fond: c.carte,
          montre: montre && premiere,
          versDroite: contact
              ? null
              : (icone: 'plus', nom: 'Ajouter', fond: const Color(0xFF17804F), encre: _blanc, fait: () => ajoute(p)),
          versGauche: !contact && s.demandee(p.id)
              ? null
              : (
                  icone: 'chat-circle-dots!',
                  nom: 'Écrire',
                  fond: c.action,
                  encre: c.sur,
                  fait: () {
                    if (!contact) {
                      ecrisDemande(f, p);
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
              bouton('plus', 'Ajouter', ajoute),
              bouton('chat-circle-dots!', 'Écrire', () => ecrisDemande(f, p)),
            ],
          ),
        MomentsPublics(p),
        const SizedBox(height: 10),
        if (Donnees.of(f).sait(Fonction.signalement))
          Trio(danger: true, [
            (
              'flag',
              'Signaler',
              () {
                Navigator.of(f).pop();
                signale(context, p);
              },
            ),
          ]),
      ],
    );
  },
);
