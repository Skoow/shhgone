import 'dart:async';

import 'package:flutter/widgets.dart';

import '../commun/age.dart';
import '../commun/anneau.dart';
import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'cadrer.dart';
import 'groupe.dart';

/// Un lien pour devenir contact, à une seule personne.
Future<void> monLien(BuildContext context) {
  final lien = Donnees.lis(context).monLien();
  return feuille<void>(
    context,
    titre: 'Mon lien',
    contenu: (f) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Pour une seule personne, pendant 24 h.', style: style(15.5, 400, Th.of(f).gris)),
        const SizedBox(height: 14),
        FutureBuilder(
          future: lien,
          builder: (f, r) => r.connectionState == ConnectionState.done && r.data == null
              ? Text('Pas de réseau', style: style(16, 500, Th.of(f).danger))
              : CaseLien(r.data),
        ),
      ],
    ),
  );
}

/// Ma photo, mon nom et mon QR code, qui change chaque minute.
class EcranProfil extends StatefulWidget {
  const EcranProfil({super.key});
  @override
  State<EcranProfil> createState() => _EcranProfilState();
}

class _EcranProfilState extends State<EcranProfil> {
  static const _vie = 60;
  late final _s = Donnees.lis(context);
  late final _nom = TextEditingController(text: _s.moi.nom);
  late final _foyer = FocusNode()..addListener(_garde);
  late final _qr = _s.sait(Fonction.codeQr), _photo = _s.sait(Fonction.photoProfil);
  CodeQr? _code;
  Timer? _tic;
  var _reste = _vie, _rate = false, _recues = 0;

  @override
  void initState() {
    super.initState();
    if (!_qr) return;
    _tic = Timer.periodic(
      const Duration(seconds: 1),
      (_) => setState(() {
        if (--_reste <= 0) _neuf();
      }),
    );
  }

  /// Une demande reçue a pu venir du code : il ne sert qu'une fois.
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final n = Donnees.of(context).demandes.length;
    if (_qr && (_code == null || n > _recues)) _neuf();
    _recues = n;
  }

  /// Sans réseau, réessaie toutes les cinq secondes.
  Future<void> _neuf() async {
    _reste = _vie;
    final code = await _s.monCode();
    if (!mounted) return;
    setState(() {
      _rate = code == null;
      if (_rate) _reste = 5;
      _code = code;
    });
  }

  @override
  void dispose() {
    _tic?.cancel();
    _nom.dispose();
    _foyer.dispose();
    super.dispose();
  }

  /// Le nom s'enregistre en quittant le champ ou la page ; vide, l'ancien revient.
  void _garde() {
    final n = _nom.text.trim();
    if (_foyer.hasFocus || n == _s.moi.nom) return;
    n.isEmpty ? _nom.text = _s.moi.nom : _s.renomme(n);
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), moi = Donnees.of(context).moi;
    return PopScope(
      onPopInvokedWithResult: (_, _) => _foyer.unfocus(),
      child: PageTitre(
        titre: 'Mon profil',
        retour: true,
        onglets: false,
        enfants: [
          const SizedBox(height: 28),
          Stack(
            alignment: Alignment.topCenter,
            children: [
              Container(
                margin: const EdgeInsets.fromLTRB(16, 44, 16, 0),
                padding: const EdgeInsets.fromLTRB(16, 78, 16, 24),
                decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(34)),
                child: Column(
                  children: [
                    if (!_s.sait(Fonction.nom))
                      Text(moi.nom, textAlign: TextAlign.center, style: style(25, 600, c.encre))
                    else
                      IntrinsicWidth(
                        child: Container(
                          constraints: const BoxConstraints(minHeight: 44, minWidth: 80),
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            border: Border(bottom: BorderSide(color: c.trait, width: 1.5)),
                          ),
                          child: Champ(
                            texte: _nom,
                            foyer: _foyer,
                            indice: 'Nom',
                            nom: 'Nom affiché',
                            taille: 25,
                            graisse: 600,
                            centre: true,
                            max: 40,
                          ),
                        ),
                      ),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const SizedBox(width: Info.large),
                        Flexible(
                          child: Text(
                            '@${moi.compte}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: style(16, 400, c.gris),
                          ),
                        ),
                        Info(
                          onTap: () => feuille<void>(
                            context,
                            titre: 'Deux noms',
                            contenu: (_) => const Idees([
                              ('user', 'Nom affiché :', 'ce que voient mes contacts'),
                              ('magnifying-glass', 'Nom de compte :', 'unique, il sert à me trouver'),
                            ]),
                          ),
                        ),
                      ],
                    ),
                    if (_qr) ...[
                      const SizedBox(height: 14),
                      CustomPaint(
                        painter: _Bord(_reste / _vie, c.action, c.creux),
                        child: Padding(
                          padding: const EdgeInsets.all(9),
                          child: AnimatedSwitcher(
                            duration: t3,
                            child: Code(_code, key: ObjectKey(_code), rate: _rate),
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Container(
                        constraints: const BoxConstraints(minHeight: 36),
                        padding: const EdgeInsets.fromLTRB(13, 4, 6, 4),
                        decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(18)),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          spacing: 8,
                          children: [
                            Ic('arrows-clockwise', taille: 17, couleur: c.action),
                            Flexible(child: Text('Nouveau QR code', style: style(14, 560, c.encre))),
                            Nombre(_reste, haut: 26, corps: 13),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              AvecAge(
                moi.depuis,
                fond: c.carte,
                debord: 7,
                child: Touche(
                  nom: _photo ? 'Changer ma photo' : 'Ma photo',
                  onTap: _photo ? () => changeMaPhoto(context) : null,
                  child: SizedBox.square(
                    dimension: 108,
                    child: Stack(
                      clipBehavior: Clip.none,
                      children: [
                        Avatar(moi, taille: 108, bouclier: false),
                        if (_photo)
                          Positioned(
                            right: -7,
                            bottom: -7,
                            child: Container(
                              width: 40,
                              height: 40,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: c.action,
                                shape: BoxShape.circle,
                                border: Border.all(color: c.carte, width: 3),
                              ),
                              child: Ic('camera', taille: 18, couleur: c.sur),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
          if (_s.sait(Fonction.scanner))
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
              child: Gros('Scanner un code', icone: 'scan', onTap: () => aVenir(context)),
            ),
        ],
      ),
    );
  }
}

/// Ce qui reste avant le prochain code.
class _Bord extends CustomPainter {
  _Bord(this.part, this.ton, this.creux);
  final double part;
  final Color ton, creux;

  @override
  void paint(Canvas z, Size t) {
    final m = tour(t, 1.5, 29).computeMetrics().first;
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 3
      ..color = creux;
    z
      ..drawPath(m.extractPath(0, m.length), p)
      ..drawPath(m.extractPath(0, m.length * part), p..color = ton);
  }

  @override
  bool shouldRepaint(_Bord o) => o.part != part || o.ton != ton;
}

/// Un QR code en points, le logo au milieu, toujours noir sur blanc pour se lire partout.
class Code extends StatelessWidget {
  const Code(this.code, {super.key, this.rate = false});

  /// Rien : il arrive, ou [rate], pas de réseau.
  final CodeQr? code;
  final bool rate;

  @override
  Widget build(BuildContext context) => Semantics(
    image: true,
    label: rate ? 'Mon QR code : pas de réseau' : 'Mon QR code',
    child: Container(
      width: 216,
      height: 216,
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(color: const Color(0xFFFFFFFF), borderRadius: BorderRadius.circular(22)),
      child: CustomPaint(
        painter: code == null ? null : _Cases(code!),
        child: Center(
          child: rate
              ? Text('Pas de réseau', style: style(16, 500, const Color(0xFF0F1C44)))
              : const Logo(taille: 57, couleur: Color(0xFF0F1C44), point: Color(0xFF4A6BEA), trait: 15),
        ),
      ),
    ),
  );
}

class _Cases extends CustomPainter {
  _Cases(this.q);
  final CodeQr q;

  @override
  void paint(Canvas z, Size t) {
    final n = q.cote, p = Paint()..color = const Color(0xFF16181D), points = Path();
    bool oeil(int x, int y) => (x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8);
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        final o = Offset(x + .5, y + .5);
        if (q.cases[y * n + x] && !oeil(x, y) && (o - Offset(n / 2, n / 2)).distance > n * .165) {
          points.addOval(Rect.fromCircle(center: o, radius: .46));
        }
      }
    }
    z
      ..scale(t.width / n)
      ..drawPath(points, p);
    for (final o in [Offset.zero, Offset(n - 7, 0), Offset(0, n - 7)]) {
      z
        ..drawRRect(
          RRect.fromRectAndRadius((o & const Size.square(7)).deflate(.5), const Radius.circular(1.5)),
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1
            ..color = p.color,
        )
        ..drawRRect(RRect.fromRectAndRadius((o & const Size.square(7)).deflate(2), const Radius.circular(.9)), p);
    }
  }

  @override
  bool shouldRepaint(_Cases o) => o.q != q;
}
