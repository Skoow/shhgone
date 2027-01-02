import 'dart:async';
import 'dart:math';

import 'package:flutter/rendering.dart' show OverflowBoxFit;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/abri.dart';
import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/compte_fini.dart';
import '../commun/composants.dart';
import '../commun/copie.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';

/// Montre une clé de récupération neuve, et vérifie qu'elle est gardée.
Future<void> montreClef(BuildContext context, String clef, {bool confirmee = true}) => feuille(
  context,
  titre: 'Clé de récupération',
  info: const [
    ('device-mobile', 'Téléphone perdu :', 'elle rouvre le compte'),
    ('warning', 'À garder en lieu sûr :', "nous ne l'avons pas"),
  ],
  retient: true,
  contenu: (_) => Abri(child: _Montre(clef.split('-'), confirmee: confirmee)),
);

/// La clé d'un compte déjà ouvert, après le visage.
Future<void> revoisClef(BuildContext context) async {
  final s = Donnees.lis(context);
  if (!await s.prouve()) return;
  final clef = await s.maClef();
  if (!context.mounted) return;
  if (clef == null) return dit(context, 'Clé illisible sur ce téléphone', icone: 'x');
  await feuille<void>(
    context,
    titre: 'Clé de récupération',
    contenu: (f) => Abri(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 18,
        children: [
          _Huit([for (final g in clef.split('-')) Text(g, style: _lettres(f))]),
          Gros('Copier', onTap: () => _copie(f, clef)),
        ],
      ),
    ),
  );
}

void _copie(BuildContext context, String clef) {
  copie(clef);
  dit(context, 'Clé copiée', icone: 'copy');
}

/// La clé, puis un de ses groupes à retaper : la preuve qu'elle est gardée.
class _Montre extends StatefulWidget {
  const _Montre(this.clef, {required this.confirmee});
  final List<String> clef;
  final bool confirmee;
  @override
  State<_Montre> createState() => _MontreState();
}

class _MontreState extends State<_Montre> with SingleTickerProviderStateMixin {
  final _tape = TextEditingController(), _foyer = FocusNode(), _demande = Random().nextInt(8);
  late final _tremble = AnimationController(vsync: this, duration: const Duration(milliseconds: 460));
  var _copiee = false, _verifie = false, _faux = false, _bon = false;

  static final _secousse = TweenSequence([
    for (final (a, b) in const [(0.0, -11.0), (-11.0, 10.0), (10.0, -8.0), (-8.0, 6.0), (6.0, -3.0), (-3.0, 0.0)])
      TweenSequenceItem(
        tween: Tween(begin: a, end: b),
        weight: 1,
      ),
  ]);

  @override
  void dispose() {
    _tremble.dispose();
    _foyer.dispose();
    _tape.dispose();
    super.dispose();
  }

  void _compare(String tape) {
    final t = tape.toUpperCase().replaceAll('O', '0').replaceAll(RegExp('[IL]'), '1');
    setState(() {
      _bon = t == widget.clef[_demande];
      _faux = t.length == 4 && !_bon;
    });
    if (_bon) return _foyer.unfocus();
    if (!_faux) return;
    HapticFeedback.heavyImpact();
    _tape.selection = TextSelection(baseOffset: 0, extentOffset: tape.length);
    if (!MediaQuery.disableAnimationsOf(context)) _tremble.forward(from: 0);
  }

  /// Le groupe demandé, à sa place parmi les huit.
  Widget _verification(BuildContext context) {
    final c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Saisir le groupe ${_demande + 1}.', style: style(15.5, 400, c.gris)),
        const SizedBox(height: 14),
        AnimatedBuilder(
          animation: _tremble,
          builder: (_, e) => Transform.translate(offset: Offset(_secousse.evaluate(_tremble), 0), child: e),
          child: _Huit(
            [
              for (var i = 0; i < 8; i++)
                i == _demande
                    ? SizedBox(
                        width: 70,
                        child: Champ(
                          texte: _tape,
                          foyer: _foyer,
                          indice: '',
                          nom: 'Groupe ${i + 1}',
                          taille: 17,
                          graisse: 600,
                          centre: true,
                          suggestions: false,
                          couleur: _faux ? c.danger : null,
                          filtres: [LengthLimitingTextInputFormatter(4)],
                          onChanged: _bon ? (_) => _tape.text = widget.clef[_demande] : _compare,
                        ),
                      )
                    : SizedBox(
                        height: 24,
                        child: Center(
                          child: Container(
                            width: 26,
                            height: 4,
                            decoration: BoxDecoration(
                              color: c.gris.withValues(alpha: .5),
                              borderRadius: BorderRadius.circular(2),
                            ),
                          ),
                        ),
                      ),
            ],
            vise: _demande,
            etat: _faux ? false : (_bon ? true : null),
          ),
        ),
        if (_faux)
          Semantics(
            liveRegion: true,
            container: true,
            label: 'Ce groupe ne correspond pas',
            child: const SizedBox(height: 0),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (_verifie)
        _verification(context)
      else ...[
        if (!widget.confirmee)
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: Text(
              "À confirmer\u202F: la réponse du serveur s'est perdue. Garder aussi l'ancienne clé, une seule des deux "
              'ouvre le compte.',
              style: style(15.5, 500, Th.of(context).danger).copyWith(height: 1.4),
            ),
          ),
        _Huit([for (final g in widget.clef) Text(g, style: _lettres(context))]),
      ],
      const SizedBox(height: 18),
      if (_verifie)
        Gros(
          _bon ? 'Suivant' : 'Précédent',
          petit: true,
          genre: _bon ? Genre.plein : Genre.doux,
          onTap: _bon
              ? () => Navigator.of(context).pop()
              : () => setState(() {
                  _verifie = _faux = false;
                  _tape.clear();
                }),
        )
      else
        _CopierPuis(
          _copiee,
          onCopie: () {
            _copie(context, widget.clef.join('-'));
            setState(() => _copiee = true);
          },
          onSuite: () {
            setState(() => _verifie = true);
            WidgetsBinding.instance.addPostFrameCallback((_) => _foyer.requestFocus());
          },
        ),
    ],
  );
}

/// « Copier » seul ; une fois fait, il se resserre et laisse la place à « Suivant ».
class _CopierPuis extends StatelessWidget {
  const _CopierPuis(this.fait, {required this.onCopie, required this.onSuite});
  final bool fait;
  final VoidCallback onCopie, onSuite;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (_, b) => TweenAnimationBuilder(
      tween: Tween(end: fait ? 1.0 : 0.0),
      duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : t3,
      curve: vite,
      builder: (_, v, _) {
        final suite = (b.maxWidth - 10) * 2 / 3;
        return Row(
          children: [
            Expanded(
              child: Gros('Copier', petit: true, genre: fait ? Genre.doux : Genre.plein, onTap: onCopie),
            ),
            SizedBox(width: 10 * v),
            ClipRect(
              child: SizedBox(
                width: suite * v,
                child: !fait
                    ? null
                    : OverflowBox(
                        fit: OverflowBoxFit.deferToChild,
                        alignment: Alignment.centerLeft,
                        minWidth: suite,
                        maxWidth: suite,
                        child: Gros('Suivant', petit: true, onTap: onSuite),
                      ),
              ),
            ),
          ],
        );
      },
    ),
  );
}

Future<void> changeClef(BuildContext context) async {
  final s = Donnees.lis(context);
  final oui = await sur(
    context,
    'Remplacer la clé de récupération\u202F?',
    "L'ancienne clé ne fonctionnera plus.",
    'Remplacer',
  );
  if (!oui || !await s.prouve()) return;
  final clef = await s.changeClef();
  if (!context.mounted) return;
  if (clef == null) return dit(context, "La clé n'a pas changé", icone: 'x');
  await montreClef(context, clef.cle, confirmee: clef.confirmee);
}

/// Demande la clé pour entrer, puis le code de l'ancien téléphone s'il y en a un.
Future<void> tapeClef(BuildContext context) async {
  final code = await feuille<bool>(
    context,
    titre: 'Clé de récupération',
    contenu: (_) => const Abri(child: _Saisie()),
  );
  if (code == true && context.mounted) await tapeCode(context);
}

Future<void> tapeCode(BuildContext context) => feuille<void>(
  context,
  titre: "Code de l'ancien téléphone",
  contenu: (_) => const Abri(child: _SaisieCode()),
);

TextStyle _lettres(BuildContext x) => style(17, 600, Th.of(x).encre, .85).copyWith(height: 1.4);

/// Les huit groupes d'une clé, numérotés.
class _Huit extends StatelessWidget {
  const _Huit(this.l, {this.vise, this.etat});
  final List<Widget> l;

  /// Le seul groupe à remplir, cerné ; [etat] : juste, faux, ou pas encore dit.
  final int? vise;
  final bool? etat;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), vert = Color(c.nuit ? 0xFF35C98A : 0xFF178A5B);
    final ton = switch (etat) {
      true => vert,
      false => c.danger,
      null => c.action,
    };
    Widget un(int i) => Expanded(
      child: AnimatedContainer(
        duration: t2,
        padding: const EdgeInsets.fromLTRB(2, 6, 2, 9),
        foregroundDecoration: i != vise
            ? null
            : BoxDecoration(
                border: Border.all(color: ton, width: 2),
                borderRadius: BorderRadius.circular(14),
              ),
        decoration: BoxDecoration(
          color: i == vise && etat == false ? melange(c.danger, c.creux, .1) : c.creux,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          children: [
            SizedBox(
              height: MediaQuery.textScalerOf(context).scale(13.2),
              child: i == vise && etat != null
                  ? Ic(etat! ? 'check' : 'x', taille: 13, couleur: ton)
                  : Text('${i + 1}', style: style(11, 600, c.encre.withValues(alpha: .55)).copyWith(height: 1.2)),
            ),
            FittedBox(fit: BoxFit.scaleDown, child: l[i]),
          ],
        ),
      ),
    );
    return Column(
      spacing: 8,
      children: [
        for (final r in [0, 4]) Row(spacing: 8, children: [for (var i = r; i < r + 4; i++) un(i)]),
      ],
    );
  }
}

class _Saisie extends StatefulWidget {
  const _Saisie();
  @override
  State<_Saisie> createState() => _SaisieState();
}

class _SaisieState extends State<_Saisie> {
  final _l = List.generate(8, (_) => TextEditingController()), _foyers = List.generate(8, (_) => FocusNode());
  String? _erreur;

  @override
  void dispose() {
    for (final x in [..._l, ..._foyers]) {
      x.dispose();
    }
    super.dispose();
  }

  /// Ce qui dépasse d'une case coule dans les suivantes : la clé entière se colle d'un coup.
  void _tape(int n, String v) {
    final t = v.replaceAll(RegExp('[^a-zA-Z0-9]'), '').toUpperCase();
    for (var k = 0; n + k < 8 && (k == 0 || k * 4 < t.length); k++) {
      final p = t.substring(k * 4, (k * 4 + 4).clamp(0, t.length));
      _l[n + k].value = TextEditingValue(
        text: p,
        selection: TextSelection.collapsed(offset: p.length),
      );
    }
    if (t.length >= 4) _foyers[(n + t.length ~/ 4).clamp(0, 7)].requestFocus();
    setState(() => _erreur = null);
  }

  Future<void> _entre() async {
    final nav = Navigator.of(context), r = await Donnees.lis(context).entreAvecClef(_l.map((x) => x.text).join('-'));
    if (!mounted) return;
    if (r == Connexion.ouverte || r == Connexion.code) return nav.pop(r == Connexion.code);
    if (Donnees.lis(context).banni case final b? when r == Connexion.refusee) {
      nav.pop();
      return montreBanni(nav.context, b);
    }
    setState(() => _erreur = r == Connexion.horsLigne ? 'Pas de réseau' : "Cette clé n'ouvre aucun compte");
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Huit([
          for (var i = 0; i < 8; i++)
            SizedBox(
              width: 70,
              child: Champ(
                texte: _l[i],
                foyer: _foyers[i],
                indice: '',
                nom: 'Groupe ${i + 1}',
                taille: 17,
                graisse: 600,
                centre: true,
                suggestions: false,
                onChanged: (v) => _tape(i, v),
              ),
            ),
        ]),
        _Erreur(_erreur),
        const SizedBox(height: 18),
        Gros('Continuer', onTap: _l.every((x) => x.text.length == 4) ? _entre : null),
      ],
    );
  }
}

class _Erreur extends StatelessWidget {
  const _Erreur(this.texte);
  final String? texte;

  @override
  Widget build(BuildContext context) => Deplie(
    ouvert: texte != null,
    child: Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Semantics(liveRegion: true, child: Text(texte ?? '', style: style(14.5, 500, Th.of(context).danger))),
    ),
  );
}

class _SaisieCode extends StatefulWidget {
  const _SaisieCode();
  @override
  State<_SaisieCode> createState() => _SaisieCodeState();
}

class _SaisieCodeState extends State<_SaisieCode> {
  final _code = TextEditingController();
  String? _erreur;
  var _attend = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _entre() async {
    setState(() => _attend = true);
    final nav = Navigator.of(context), r = await Donnees.lis(context).entreAvecCode(_code.text);
    if (!mounted) return;
    if (r == Connexion.ouverte) return nav.pop();
    setState(() {
      _attend = false;
      _erreur = switch (r) {
        Connexion.horsLigne => 'Pas de réseau',
        Connexion.code => 'Code faux ou périmé',
        _ => 'Trop tard : la connexion est à refaire',
      };
    });
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          "Sur l'ancien téléphone\u202F: Réglages, Mes données, Changer de téléphone.",
          style: style(15.5, 400, c.gris).copyWith(height: 1.45),
        ),
        const SizedBox(height: 14),
        Case(
          child: Champ(
            texte: _code,
            indice: '8 chiffres',
            nom: "Code de l'ancien téléphone",
            taille: 24,
            graisse: 620,
            centre: true,
            suggestions: false,
            clavier: TextInputType.number,
            filtres: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(8)],
            onChanged: (_) => setState(() => _erreur = null),
          ),
        ),
        _Erreur(_erreur),
        const SizedBox(height: 18),
        Gros('Continuer', onTap: _code.text.length == 8 && !_attend ? _entre : null),
      ],
    );
  }
}

Future<void> changeTelephone(BuildContext context) => feuille(context, contenu: (_) => const Abri(child: _Telephone()));

/// Le code à taper sur le nouveau téléphone ; un autre prend sa place toutes les deux minutes.
class _Telephone extends StatefulWidget {
  const _Telephone();
  @override
  State<_Telephone> createState() => _TelephoneState();
}

class _TelephoneState extends State<_Telephone> {
  /// En secondes : la vie d'un code, et l'attente avant d'en redemander un quand le réseau manque.
  static const _vie = 120, _encore = 5;
  late final Timer _tic;
  var _reste = _vie;

  /// Rien : en route ; vide : pas de réseau.
  String? _code;

  @override
  void initState() {
    super.initState();
    _neuf();
    _tic = Timer.periodic(const Duration(seconds: 1), (_) {
      if (--_reste <= 0) _neuf();
      setState(() {});
    });
  }

  @override
  void dispose() {
    _tic.cancel();
    super.dispose();
  }

  Future<void> _neuf() async {
    _reste = _vie;
    final code = await Donnees.lis(context).codeTelephone();
    if (!mounted) return;
    setState(() {
      _code = code;
      if (code.isEmpty) _reste = _encore;
    });
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), rate = _code == '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 4),
        Center(
          child: Container(
            width: 76,
            height: 76,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(27)),
            child: Ic('device-mobile', taille: 38, couleur: c.action),
          ),
        ),
        const SizedBox(height: 16),
        Semantics(
          header: true,
          child: Text('Changer de téléphone', textAlign: TextAlign.center, style: style(23, 600, c.encre, -.3)),
        ),
        const SizedBox(height: 14),
        Text(
          'Sur le nouveau téléphone\u202F: installer Shhgone, se connecter avec la passkey, puis saisir ce code. Ce '
          'téléphone sera déconnecté et vidé.',
          textAlign: TextAlign.center,
          style: style(15.5, 400, c.gris).copyWith(height: 1.45),
        ),
        const SizedBox(height: 18),
        Semantics(
          label: _code?.split('').join(' '),
          excludeSemantics: true,
          child: SizedBox(
            height: 48,
            child: FittedBox(
              child: Row(
                children: [
                  for (final (i, n) in (_code ?? '').characters.indexed)
                    Container(
                      width: 34,
                      height: 48,
                      margin: EdgeInsets.only(
                        left: i == 0
                            ? 0
                            : i == 4
                            ? 17
                            : 5,
                      ),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(12)),
                      child: Text(n, textScaler: TextScaler.noScaling, style: style(24, 620, c.encre)),
                    ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 14),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          spacing: 9,
          children: [
            if (rate)
              Ic('wifi-slash', taille: 18, couleur: c.gris)
            else
              CustomPaint(size: const Size.square(18), painter: _Cadran(_reste / _vie, c.action, c.trait)),
            Text(
              rate ? 'Pas de réseau' : 'Encore ${chrono(Duration(seconds: _reste))}',
              style: style(15, 400, c.gris).copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
            ),
          ],
        ),
        const SizedBox(height: 18),
        Gros('Annuler', genre: Genre.doux, onTap: () => Navigator.of(context).pop()),
      ],
    );
  }
}

class _Cadran extends CustomPainter {
  _Cadran(this.part, this.ton, this.creux);
  final double part;
  final Color ton, creux;

  @override
  void paint(Canvas z, Size t) {
    final r = (Offset.zero & t).deflate(1.6);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 3.2
      ..color = creux;
    z
      ..drawOval(r, p)
      ..drawArc(r, -1.5708, 6.2832 * part, false, p..color = ton);
  }

  @override
  bool shouldRepaint(_Cadran o) => o.part != part || o.ton != ton;
}
