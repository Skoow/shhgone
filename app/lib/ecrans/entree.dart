import 'dart:async';
import 'dart:math';

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../commun/compte_fini.dart';
import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'clef.dart';
import 'guide.dart';
import 'nom_compte.dart';

const _phrases = [
  'Parler librement.',
  'Sans numéro, sans e-mail.',
  'Lu, puis effacé.',
  "Personne d'autre ne lit,\nmême pas nous.",
];

/// Les couleurs de la porte : les mêmes pour tous, avant même de connaître le thème de la personne.
class _Tons {
  const _Tons(this.nuit);
  final bool nuit;
  Color _j(int jour, int nuit_) => Color(nuit ? nuit_ : jour);
  Color get fond => _j(0xFFF6F8FC, 0xFF0B0F1C);
  Color get carte => _j(0xFFFFFFFF, 0xFF1B2236);
  Color get trait => _j(0x1714182B, 0x17FFFFFF);
  Color get lien => _j(0xFF1552C0, 0xFF9DBDFF);
  Color get bouton => _j(0xFF1552C0, 0xFF2E66D6);
  Color get encre => _j(0xFF14182B, 0xFFF2F5FC);
  Color get gris => _j(0xFF566078, 0xFFA3AEC6);
  List<Color> get points => nuit
      ? const [Color(0xFF3FC6E0), Color(0xFF5C92FF), Color(0xFFA08BFF)]
      : const [Color(0xFF0E8CA8), Color(0xFF1552C0), Color(0xFF5B45C9)];
}

enum _Temps { accueil, connexion, creer, valider, verrou }

/// Bienvenue, création, connexion, déverrouillage : un seul décor, des points derrière la personne, au-dessus du texte.
class EcranEntree extends StatefulWidget {
  const EcranEntree({super.key, required this.porte});
  final Porte porte;

  @override
  State<EcranEntree> createState() => _EcranEntreeState();
}

class _EcranEntreeState extends State<EcranEntree> with SingleTickerProviderStateMixin {
  late var _ici = widget.porte == Porte.verrouillee
      ? _Temps.verrou
      : Donnees.lis(context).clesPerdues
      ? _Temps.connexion
      : _Temps.accueil;
  late final Ticker _tic = createTicker((d) => _temps.value = d.inMicroseconds / 1e6);
  final _temps = ValueNotifier(1.4), _nom = TextEditingController();
  var _frappe = -10.0;
  var _refuse = false, _accord = false, _attend = false, _reconnu = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final calme = MediaQuery.disableAnimationsOf(context);
    if (calme == _tic.isActive) calme ? _tic.stop() : _tic.start();
  }

  @override
  void dispose() {
    _tic.dispose();
    _temps.dispose();
    _nom.dispose();
    super.dispose();
  }

  void _va(_Temps t) => setState(() {
    _ici = t;
    _attend = false;
  });

  void _retour() => _va(_ici == _Temps.valider ? _Temps.creer : _Temps.accueil);

  Future<void> _suivant() async {
    setState(() => _attend = true);
    final libre = await Donnees.lis(context).compteLibre(_nom.text);
    if (!mounted) return;
    if (libre == true) return _va(_Temps.valider);
    setState(() {
      _refuse = libre == false;
      _attend = false;
    });
    if (libre == null) dit(context, 'Pas de réseau', icone: 'x');
  }

  Future<void> _cree() async {
    setState(() => _attend = true);
    final s = Donnees.lis(context), clef = await s.creeCompte(_nom.text);
    if (!mounted) return;
    if (clef == null) {
      dit(context, 'Compte non créé, à refaire', icone: 'x-circle');
      return _va(_Temps.valider);
    }
    await montreClef(context, clef);
    if (mounted) await va<void>(context, (_) => const EcranGuide());
    s.clefGardee();
  }

  Future<void> _entre({bool autre = false}) async {
    setState(() => _attend = true);
    final r = await Donnees.lis(context).entre(autre: autre);
    if (!mounted) return;
    setState(() {
      _attend = false;
      _reconnu = r == Connexion.ouverte;
    });
    if (r == Connexion.refusee) {
      if (Donnees.lis(context).banni case final b?) return montreBanni(context, b);
    }
    if (r == Connexion.code) return tapeCode(context);
    if (r == Connexion.horsLigne) dit(context, 'Pas de réseau', icone: 'x');
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), t = _Tons(Th.of(context).nuit), m = MediaQuery.of(context);
    final serre = m.size.height - m.viewInsets.bottom < 690, connu = s.connu;
    final creation = _ici == _Temps.creer || _ici == _Temps.valider, tape = _nom.text;
    final bon = compteValable(tape) && !_refuse;
    return PopScope(
      canPop: _ici == _Temps.accueil || _ici == _Temps.verrou,
      onPopInvokedWithResult: (fait, _) => fait ? null : _retour(),
      child: ColoredBox(
        color: t.fond,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: EdgeInsets.fromLTRB(14, max(12, m.padding.top + 4), 14, 0),
              child: SizedBox(
                height: 44,
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      spacing: 8,
                      children: [
                        Container(
                          width: 30,
                          height: 30,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: t.bouton, shape: BoxShape.circle),
                          child: const Logo(taille: 17.4, couleur: Color(0xFFFFFFFF), trait: 15),
                        ),
                        Text(
                          'Shhgone',
                          textScaler: TextScaler.noScaling,
                          style: style(21, 680, t.encre, -.735).copyWith(height: 1),
                        ),
                      ],
                    ),
                    if (_ici != _Temps.accueil && _ici != _Temps.verrou)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Touche(
                          nom: 'Retour',
                          onTap: _retour,
                          child: Container(
                            width: 44,
                            height: 44,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: t.carte,
                              shape: BoxShape.circle,
                              border: Border.all(color: t.trait),
                            ),
                            child: Ic('caret-left', taille: 20, couleur: t.encre),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            Expanded(
              child: ExcludeSemantics(
                child: _Decor(
                  temps: _temps,
                  tons: t,
                  porte: _ici != _Temps.accueil,
                  frappe: () => _frappe,
                  tour: creation
                      ? (_ici == _Temps.valider ? (_accord ? 1 : .5) : (bon ? .5 : 0))
                      : _reconnu
                      ? 1
                      : null,
                  photo: creation
                      ? tape.isEmpty
                            ? _Inconnu(t)
                            : Avatar(Personne(id: 'moi', nom: tape, compte: tape, teinte: 212), taille: 132, rond: true)
                      : connu == null
                      ? ColoredBox(
                          color: t.carte,
                          child: Center(child: Ic('user-focus', taille: 50, couleur: t.lien)),
                        )
                      : Avatar(connu, taille: 132, rond: true, bouclier: false),
                ),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(
                24,
                14,
                24,
                (serre ? 16 : max(34, m.padding.bottom + 14)) + m.viewInsets.bottom,
              ),
              child: AnimatedSize(
                duration: t3,
                curve: vite,
                alignment: Alignment.topCenter,
                // Déjà grand : au-delà, le texte pousserait les boutons hors de l'écran.
                child: MediaQuery.withClampedTextScaling(
                  key: ValueKey(_ici),
                  maxScaleFactor: 1.5,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: _panneau(t, serre, connu, bon),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _panneau(_Tons t, bool serre, Personne? connu, bool bon) {
    Widget titre(String x, [String? sous]) => Column(
      children: [
        Semantics(
          header: true,
          child: Text(
            x,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            textAlign: TextAlign.center,
            style: style(serre ? 27 : 32, 660, t.encre, serre ? -.95 : -1.12).copyWith(height: 1.12),
          ),
        ),
        if (sous != null)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(sous, textAlign: TextAlign.center, style: style(17, 400, t.gris)),
          ),
      ],
    );
    final grand = SizedBox(height: serre ? 14 : 26), petit = SizedBox(height: serre ? 8 : 10);
    return switch (_ici) {
      _Temps.accueil => [
        _Phrases(_temps, t),
        SizedBox(height: serre ? 14 : 22),
        _Bouton('Créer un compte', t, onTap: () => _va(_Temps.creer)),
        petit,
        _Bouton('Se connecter', t, vide: true, onTap: () => _va(_Temps.connexion)),
      ],
      _Temps.connexion => [
        if (Donnees.of(context).clesPerdues)
          titre(
            'Reconnexion',
            'Les messages de ce téléphone ne se lisent plus. Le compte et les contacts reviennent, pas eux.',
          )
        else
          connu == null ? titre('Bon retour') : titre(connu.nom, '@${connu.compte}'),
        grand,
        _Bouton('Continuer avec Face ID', t, icone: 'user-focus', onTap: _attend ? null : _entre),
        petit,
        _Bouton('Clé de récupération', t, icone: 'key', vide: true, onTap: () => tapeClef(context)),
        if (connu != null)
          Touche(
            onTap: () => _entre(autre: true),
            child: Container(
              constraints: const BoxConstraints(minHeight: 48),
              alignment: Alignment.center,
              child: Text('Autre compte', style: style(15.5, 560, t.gris)),
            ),
          ),
      ],
      _Temps.creer => [
        titre('Nom de compte'),
        SizedBox(height: serre ? 14 : 22),
        Th(
          c: Couleurs(Teinte.minuit, nuit: t.nuit),
          police: context.getInheritedWidgetOfExactType<Th>()!.police,
          child: CaseCompte(
            _nom,
            fond: t.carte,
            refuse: _refuse,
            onChanged: () => setState(() {
              _refuse = false;
              _frappe = _temps.value;
            }),
          ),
        ),
        petit,
        _Bouton('Suivant', t, onTap: bon && !_attend ? _suivant : null),
      ],
      _Temps.valider => [
        titre('@${_nom.text}', 'Face ID remplace le mot de passe'),
        SizedBox(height: serre ? 6 : 14),
        Row(
          children: [
            Touche(
              nom: "J'ai au moins 15 ans et j'accepte les conditions",
              coche: _accord,
              onTap: () => setState(() => _accord = !_accord),
              child: SizedBox.square(dimension: 44, child: Center(child: _Coche(_accord, t))),
            ),
            Expanded(
              child: Touche(
                nom: 'Lire les conditions',
                onTap: _conditions,
                child: Text.rich(
                  TextSpan(
                    text: "J'ai au moins 15 ans et j'accepte les ",
                    children: [
                      TextSpan(
                        text: 'conditions',
                        style: style(14.4, 620, t.lien).copyWith(decoration: TextDecoration.underline),
                      ),
                    ],
                  ),
                  style: style(14.4, 400, t.encre, -.26).copyWith(height: 1.35),
                ),
              ),
            ),
          ],
        ),
        SizedBox(height: serre ? 6 : 10),
        _Bouton('Créer mon compte', t, icone: 'user-focus', onTap: _accord && !_attend ? _cree : null),
      ],
      _Temps.verrou => [
        titre(connu?.nom ?? 'Bon retour', connu == null ? null : '@${connu.compte}'),
        SizedBox(height: serre ? 34 : 92),
        Center(
          child: Touche(
            nom: 'Déverrouiller avec Face ID',
            onTap: _attend ? null : _entre,
            child: Container(
              width: 68,
              height: 68,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: t.carte,
                shape: BoxShape.circle,
                border: Border.all(color: t.trait),
              ),
              child: Ic('user-focus', taille: 28, couleur: t.lien),
            ),
          ),
        ),
        SizedBox(height: serre ? 8 : 18),
      ],
    };
  }

  void _conditions() => feuille<void>(
    context,
    titre: 'Conditions',
    contenu: (_) => const Definitions([
      ('Âge', '15 ans au moins.'),
      ('Ce qui est interdit', "Menacer, harceler, se faire passer pour quelqu'un, partager du contenu illégal."),
      ('Ce que nous voyons', 'Jamais les messages, appels ou fichiers.'),
    ]),
  );
}

class _Coche extends StatelessWidget {
  const _Coche(this.oui, this.t);
  final bool oui;
  final _Tons t;

  @override
  Widget build(BuildContext context) => AnimatedContainer(
    duration: t2,
    width: 26,
    height: 26,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: oui ? t.bouton : t.carte,
      border: oui ? null : Border.all(color: t.encre.withValues(alpha: .4), width: 2),
    ),
    child: oui ? const Ic('check', taille: 16, couleur: Color(0xFFFFFFFF)) : null,
  );
}

class _Bouton extends StatelessWidget {
  const _Bouton(this.texte, this.t, {required this.onTap, this.icone, this.vide = false});
  final String texte;
  final String? icone;
  final _Tons t;
  final bool vide;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final encre = vide ? t.encre : const Color(0xFFFFFFFF);
    return Opacity(
      opacity: onTap == null ? .35 : 1,
      child: Touche(
        nom: texte,
        onTap: onTap,
        retrait: .98,
        child: Container(
          constraints: const BoxConstraints(minHeight: 56),
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
          decoration: BoxDecoration(
            color: vide ? t.carte : t.bouton,
            borderRadius: BorderRadius.circular(28),
            border: vide ? Border.all(color: t.trait) : null,
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 9,
            children: [
              if (icone != null) Ic(icone!, taille: 21, couleur: encre),
              Flexible(
                child: Text(texte, textAlign: TextAlign.center, style: style(17, 600, encre)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Une phrase toutes les quatre secondes, au rythme de la vague qui traverse le S.
class _Phrases extends StatelessWidget {
  const _Phrases(this.temps, this.t);
  final ValueNotifier<double> temps;
  final _Tons t;

  @override
  Widget build(BuildContext context) {
    final taille = min(29.0, MediaQuery.sizeOf(context).width * .073);
    return Semantics(
      header: true,
      label: _phrases.first,
      excludeSemantics: true,
      child: SizedBox(
        height: MediaQuery.textScalerOf(context).scale(taille) * 1.12 * 2,
        child: AnimatedBuilder(
          animation: temps,
          builder: (_, _) => Stack(
            alignment: Alignment.bottomCenter,
            children: [
              for (final (i, p) in _phrases.indexed)
                if (_vu(i) case final o when o > 0)
                  Opacity(
                    opacity: o,
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(
                        p,
                        textAlign: TextAlign.center,
                        style: style(taille, 660, t.encre, taille * -.035).copyWith(height: 1.12),
                      ),
                    ),
                  ),
            ],
          ),
        ),
      ),
    );
  }

  double _vu(int i) {
    final s = temps.value;
    if (i == 0 && s < 3.5) return 1;
    final q = (s - i * _duree) % (_duree * 4);
    return min(q / .48, (_duree - q) / .48).clamp(0, 1);
  }
}

/// La silhouette d'une personne qui n'a pas encore de nom.
class _Inconnu extends StatelessWidget {
  const _Inconnu(this.t);
  final _Tons t;

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: t.carte,
    child: CustomPaint(painter: _Silhouette(Color(t.nuit ? 0xFF5C6B8C : 0xFFA9B7D2))),
  );
}

class _Silhouette extends CustomPainter {
  _Silhouette(this.ton);
  final Color ton;

  @override
  void paint(Canvas z, Size t) => z
    ..scale(t.width / 100)
    ..drawCircle(const Offset(50, 39), 16, Paint()..color = ton)
    ..drawArc(const Rect.fromLTRB(19, 57, 81, 115), pi, pi, true, Paint()..color = ton);

  @override
  bool shouldRepaint(_Silhouette o) => o.ton != ton;
}

const _duree = 4.0;

/// Le S en points à la bienvenue ; à la porte, la photo et ses ondes.
class _Decor extends StatefulWidget {
  const _Decor({
    required this.temps,
    required this.tons,
    required this.porte,
    required this.frappe,
    required this.tour,
    required this.photo,
  });
  final ValueNotifier<double> temps;
  final _Tons tons;
  final bool porte;

  /// Quand la dernière lettre a été tapée : une onde part de la photo.
  final double Function() frappe;

  /// La part du trait autour de la photo ; rien : pas de trait.
  final double? tour;
  final Widget photo;

  @override
  State<_Decor> createState() => _DecorState();
}

class _DecorState extends State<_Decor> {
  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (_, b) {
      final h = b.maxHeight, r = min(66.0, (h - 26) / 2), y = h * .53, w = widget;
      return TweenAnimationBuilder(
        tween: Tween(end: w.porte ? 1.0 : 0.0),
        duration: const Duration(milliseconds: 500),
        curve: vite,
        builder: (_, p, _) => Stack(
          clipBehavior: Clip.hardEdge,
          children: [
            if (h > 60)
              Positioned.fill(
                child: RepaintBoundary(
                  child: CustomPaint(painter: _Points(w.temps, w.tons, p, y, max(24, r), w.frappe)),
                ),
              ),
            if (p > 0 && r >= 24)
              Positioned(
                left: b.maxWidth / 2 - r * 1.3,
                top: y - r * 1.3,
                width: r * 2.6,
                height: r * 2.6,
                child: Opacity(
                  opacity: p,
                  child: TweenAnimationBuilder(
                    tween: Tween(end: w.tour ?? 0.0),
                    duration: const Duration(milliseconds: 600),
                    curve: Curves.easeInOut,
                    builder: (_, n, photo) => CustomPaint(
                      foregroundPainter: w.tour == null ? null : _Tour(n, w.tons.lien, w.tons.carte),
                      child: photo,
                    ),
                    child: Center(
                      child: Container(
                        width: r * 2,
                        height: r * 2,
                        foregroundDecoration: BoxDecoration(
                          shape: BoxShape.circle,
                          border: Border.all(color: w.tons.carte, width: 5, strokeAlign: BorderSide.strokeAlignOutside),
                        ),
                        decoration: const BoxDecoration(
                          shape: BoxShape.circle,
                          boxShadow: [
                            BoxShadow(
                              color: Color(0x8C14182B),
                              blurRadius: 44,
                              spreadRadius: -18,
                              offset: Offset(0, 24),
                            ),
                          ],
                        ),
                        child: AnimatedSwitcher(
                          duration: t3,
                          child: SizedBox.square(
                            key: ValueKey(w.photo.runtimeType),
                            dimension: r * 2,
                            child: ClipOval(
                              child: FittedBox(child: SizedBox.square(dimension: 132, child: w.photo)),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
    },
  );
}

/// Le trait qui fait le tour de la photo : la moitié au nom libre, le reste à l'accord.
class _Tour extends CustomPainter {
  _Tour(this.part, this.ton, this.creux);
  final double part;
  final Color ton, creux;

  @override
  void paint(Canvas z, Size t) {
    final k = t.width / 171.6, r = Rect.fromCircle(center: t.center(Offset.zero), radius: 74.9 * k);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 4.4 * k
      ..color = creux;
    z.drawOval(r, p);
    if (part > 0) z.drawArc(r, -pi / 2, 2 * pi * part, false, p..color = ton);
  }

  @override
  bool shouldRepaint(_Tour o) => o.part != part || o.ton != ton;
}

class _Points extends CustomPainter {
  _Points(this.temps, this.tons, this.p, this.y, this.r, this.frappe) : super(repaint: temps);
  final ValueNotifier<double> temps;
  final _Tons tons;

  /// 0 à la bienvenue, 1 à la porte ; centre et rayon de la photo.
  final double p, y, r;
  final double Function() frappe;

  static const _pas = 9.0;

  /// Le tracé du S en segments courts, dans un carré de 100.
  static final _trace = [
    for (var x = 77.0; x > 37.5; x -= 3) Offset(x, 22),
    for (var a = -90.0; a >= -270; a -= 12) Offset(37.5 + 14 * cos(a * pi / 180), 36 + 14 * sin(a * pi / 180)),
    for (var x = 40.0; x < 62.5; x += 3) Offset(x, 50),
    for (var a = -90.0; a <= 90; a += 12) Offset(62.5 + 14 * cos(a * pi / 180), 64 + 14 * sin(a * pi / 180)),
    for (var x = 60.0; x >= 47; x -= 3) Offset(x, 78),
    const Offset(23.5, 78),
  ];
  static final _dans = <int, bool>{};
  static bool _signe(double u, double w) {
    if (u < 0 || u >= 1 || w < 0 || w >= 1) return false;
    final x = (u * 200).floor(), v = (w * 200).floor();
    return _dans[v * 200 + x] ??= _trace.any((o) => (o - Offset(x / 2, v / 2)).distance < 7.7);
  }

  static double _doux(double a, double b, double x) {
    final v = ((x - a) / (b - a)).clamp(0.0, 1.0);
    return v * v * (3 - 2 * v);
  }

  @override
  void paint(Canvas z, Size s) {
    final l = s.width, h = s.height, t = temps.value, cote = min(l * .74, h * .84), front = t % _duree / 1.3 * 2.1 - .5;
    final onde = t - frappe();
    final encre = Paint()
      ..shader = LinearGradient(
        begin: const Alignment(-.76, -1),
        end: const Alignment(.76, 1),
        colors: tons.points,
        stops: const [0, .45, 1],
      ).createShader(Offset.zero & s);
    var j = 0;
    for (var a = _pas / 2; a < h; a += _pas, j++) {
      final bord = sin(pi * a / h);
      var i = 0;
      for (var x = l % _pas / 2; x < l; x += _pas, i++) {
        final u = (x - l / 2) / cote + .5, w = (a - h / 2) / cote + .5;
        var f = 0.0, v = 0.0;
        if (p < 1) {
          final hasard = (sin(i * 12.9898 + j * 78.233) * 43758.5453).abs() % 1;
          final m = front - (u * .62 + w * .38), creux = exp(-m * m * 55);
          if (_signe(u, w)) {
            f =
                (t < _duree ? _doux(-.12, .12, m - hasard * .12) : 1 - .7 * creux) *
                (.9 + .1 * sin(t * 1.6 - u * 4 - w * 3)) *
                (1 - p);
          }
          v = creux * .5 * (1 - p) * bord;
        }
        final d = sqrt((x - l / 2) * (x - l / 2) + (a - y) * (a - y)), hors = d > r * 1.16 ? 1.0 : 1 - p;
        var e = p * (.5 + .5 * sin(d * .062 - t * 1.4)) * exp(-max(0, d - r) / 105);
        if (onde > 0 && onde < 1.1) {
          final o = d - r - onde * 400;
          e += .55 * (1 - onde / 1.1) * exp(-o * o / 420);
        }
        final force = min(1.0, f + v * .5 + min(1.2, e) * bord * .75) * hors;
        final voile = min(1.0, .1 * bord * hors + force * .92);
        if (voile < .02) continue;
        encre.color = Color.fromRGBO(0, 0, 0, voile);
        z.drawCircle(Offset(x, a), .9 + force * 3.1, encre);
      }
    }
  }

  @override
  bool shouldRepaint(_Points o) => o.p != p || o.y != y || o.tons.nuit != tons.nuit;
}
