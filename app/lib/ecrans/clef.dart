import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/abri.dart';
import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/copie.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Montre une clé de récupération neuve, la seule fois où elle se voit.
Future<void> montreClef(BuildContext context, String clef, {bool confirmee = true}) => feuille(
  context,
  titre: 'Clé de récupération',
  info:
      "Elle ouvre le compte en cas de perte du téléphone. Nous n'y avons pas accès\u202F: sans elle ni passkey, le compte "
      'est perdu.',
  retient: true,
  contenu: (_) => Abri(child: _Montre(clef.split('-'), confirmee: confirmee)),
);

enum _Pas { neuve, copiee, groupe }

/// La clé, puis un de ses groupes à retaper : la preuve qu'elle est gardée.
class _Montre extends StatefulWidget {
  const _Montre(this.clef, {required this.confirmee});
  final List<String> clef;
  final bool confirmee;
  @override
  State<_Montre> createState() => _MontreState();
}

class _MontreState extends State<_Montre> {
  final _tape = TextEditingController(), _demande = Random().nextInt(8);
  var _pas = _Pas.neuve, _faux = false;

  @override
  void dispose() {
    _tape.dispose();
    super.dispose();
  }

  void _va(_Pas p) => setState(() => _pas = p);

  void _finis() {
    final t = _tape.text.toUpperCase().replaceAll('O', '0').replaceAll(RegExp('[IL]'), '1');
    if (t == widget.clef[_demande]) return Navigator.of(context).pop();
    setState(() => _faux = true);
  }

  @override
  Widget build(BuildContext context) {
    final groupe = _pas == _Pas.groupe;
    Widget deux(Widget a, Widget b) => Row(
      spacing: 10,
      children: [
        Expanded(child: a),
        Expanded(child: b),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (groupe) ...[
          Text('Retaper le groupe ${_demande + 1}', style: style(15.5, 400, Th.of(context).gris)),
          const SizedBox(height: 10),
          Case(
            child: Champ(
              texte: _tape,
              indice: '4 caractères',
              nom: 'Groupe ${_demande + 1}',
              taille: 24,
              graisse: 620,
              centre: true,
              suggestions: false,
              filtres: [LengthLimitingTextInputFormatter(4)],
              onChanged: (_) => setState(() => _faux = false),
            ),
          ),
          _Erreur(_faux ? 'Ce groupe ne correspond pas' : null),
        ] else ...[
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
        switch (_pas) {
          _Pas.neuve => deux(
            Gros("Je l'ai gardée", petit: true, onTap: () => _va(_Pas.groupe)),
            Gros(
              'Copier',
              petit: true,
              genre: Genre.doux,
              onTap: () {
                copie(widget.clef.join('-'));
                dit(context, 'Clé copiée', icone: 'copy');
                _va(_Pas.copiee);
              },
            ),
          ),
          _Pas.copiee => Gros('Suivant', petit: true, onTap: () => _va(_Pas.groupe)),
          _Pas.groupe => deux(
            Gros('Précédent', petit: true, genre: Genre.doux, onTap: () => _va(_Pas.copiee)),
            Gros('Continuer', petit: true, onTap: _tape.text.length == 4 ? _finis : null),
          ),
        },
      ],
    );
  }
}

Future<void> changeClef(BuildContext context) async {
  final s = Donnees.lis(context);
  final oui = await sur(
    context,
    'Changer la clé de récupération\u202F?',
    "L'ancienne clé ne fonctionnera plus. La nouvelle s'affiche une seule fois, à noter dans un endroit sûr. Nous n'y "
        'avons pas accès.',
    'Changer',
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

/// Demande le code donné par l'ancien téléphone.
Future<void> tapeCode(BuildContext context) => feuille<void>(
  context,
  titre: "Code de l'ancien téléphone",
  contenu: (_) => const Abri(child: _SaisieCode()),
);

TextStyle _lettres(BuildContext x) => style(17, 600, Th.of(x).encre, .85).copyWith(height: 1.4);

/// Les huit groupes d'une clé, numérotés.
class _Huit extends StatelessWidget {
  const _Huit(this.l);
  final List<Widget> l;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    Widget un(int i) => Expanded(
      child: Container(
        padding: const EdgeInsets.fromLTRB(2, 6, 2, 9),
        decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(14)),
        child: Column(
          children: [
            Text('${i + 1}', style: style(11, 600, c.encre.withValues(alpha: .55)).copyWith(height: 1.2)),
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
  static const _vie = 120;
  late final Timer _tic;
  var _code = '', _reste = _vie;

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
    if (mounted) setState(() => _code = code);
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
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
          label: _code.split('').join(' '),
          excludeSemantics: true,
          child: SizedBox(
            height: 48,
            child: FittedBox(
              child: Row(
                children: [
                  for (final (i, n) in _code.characters.indexed)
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
            CustomPaint(size: const Size.square(18), painter: _Cadran(_reste / _vie, c.action, c.trait)),
            Text(
              'Encore ${chrono(Duration(seconds: _reste))}',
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
