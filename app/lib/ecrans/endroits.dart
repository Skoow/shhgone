import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/plan.dart';
import '../modele/carte.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import '../theme/trace.dart';

/// Où le groupe apprend que j'arrive.
Future<void> ouvreEndroits(BuildContext context, String cercle) => feuille(
  context,
  titre: "Dire quand j'arrive",
  info:
      "Le groupe est informé de l'arrivée aux endroits activés uniquement. L'arrivée est comptée à 50 m de l'adresse, "
      "après 2 min sur place. Si le GPS est imprécis, le cercle s'élargit seul, jusqu'à 100 m. Nombre d'endroits "
      'illimité. Les adresses restent chiffrées sur le téléphone.',
  contenu: (f) {
    final s = Donnees.of(f), c = Th.of(f), z = s.cercles.firstWhere((x) => x.id == cercle);
    void met(String id, bool oui) => s.rangeCercles([
      for (final x in s.cercles)
        x.id == cercle ? x.avec(endroits: oui ? {...x.endroits, id} : x.endroits.difference({id})) : x,
    ]);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Groupe(marge: 0, filet: 54, [
          for (final e in s.endroits)
            Row(
              children: [
                Expanded(
                  child: Touche(
                    onTap: () => _regle(f, e, (id) => met(id, true)),
                    retrait: .985,
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 64),
                      padding: const EdgeInsets.fromLTRB(16, 9, 8, 9),
                      child: Row(
                        spacing: 14,
                        children: [
                          Ic('map-pin', taille: 24, couleur: c.action),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(e.nom, style: style(16, 500, c.encre)),
                                Text(
                                  e.adresse.isEmpty ? "Ajouter l'adresse" : e.adresse,
                                  style: style(14.5, 450, c.gris),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                Touche(
                  nom: "Prévenir à l'arrivée : ${e.nom}",
                  coche: z.endroits.contains(e.id),
                  onTap: () =>
                      e.ou == null ? _regle(f, e, (id) => met(id, true)) : met(e.id, !z.endroits.contains(e.id)),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(8, 12, 16, 12),
                    child: Interrupteur(z.endroits.contains(e.id)),
                  ),
                ),
              ],
            ),
          Touche(
            retrait: .985,
            onTap: () => _regle(f, null, (id) => met(id, true)),
            child: Container(
              constraints: const BoxConstraints(minHeight: 52),
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(
                spacing: 14,
                children: [
                  Ic('plus', taille: 24, couleur: c.encre),
                  Expanded(child: Text('Ajouter un endroit', style: style(16, 500, c.encre))),
                ],
              ),
            ),
          ),
        ]),
        const SizedBox(height: 11),
        Gros('Terminé', onTap: () => Navigator.of(f).pop()),
      ],
    );
  },
);

/// [neuf] reçoit l'endroit qui vient d'avoir une adresse : il s'allume tout de suite.
Future<void> _regle(BuildContext context, Endroit? e, ValueChanged<String> neuf) =>
    feuille(context, titre: e == null ? 'Nouvel endroit' : "Modifier l'endroit", contenu: (_) => _Reglage(e, neuf));

class _Reglage extends StatefulWidget {
  const _Reglage(this.e, this.neuf);
  final Endroit? e;
  final ValueChanged<String> neuf;

  @override
  State<_Reglage> createState() => _ReglageState();
}

class _ReglageState extends State<_Reglage> with TickerProviderStateMixin {
  static const _noms = [('house', 'Maison'), ('briefcase', 'Travail'), ('notebook', 'École'), ('heart', 'Chez mamie')];
  static const _loin = 60.0;

  late final _s = Donnees.lis(context);
  late final _nom = TextEditingController(text: widget.e?.nom);
  late final _adresse = TextEditingController(text: widget.e?.adresse);
  final _foyer = FocusNode();
  late Offset? _ou = widget.e?.ou;

  /// L'adresse écrite pour ce repère, et l'endroit d'où elle vient.
  late var _dite = widget.e?.adresse ?? '';
  late Offset? _base = _ou;
  late final _c = Cadrage(_s.fond, _ou ?? _s.position(_s.moi.id)?.ou ?? _s.fond.taille.center(Offset.zero), 3.4);
  var _trouvees = const <(String, Offset)>[];
  var _tire = false;

  @override
  void dispose() {
    _nom.dispose();
    _adresse.dispose();
    _foyer.dispose();
    _c.dispose();
    super.dispose();
  }

  void _cherche(String t) => setState(() {
    _trouvees = _s.fond.cherche(t);
    if (_trouvees.isEmpty && t.trim().length > 3) _ou = null;
  });

  void _vers(Offset o) => _c.va(o, this, anime: !MediaQuery.disableAnimationsOf(context));

  void _choisis((String, Offset) a) {
    _foyer.unfocus();
    setState(() {
      _adresse.text = _dite = a.$1;
      _ou = _base = a.$2;
      _trouvees = const [];
    });
    _vers(a.$2);
  }

  /// Un petit déplacement garde l'adresse écrite (une entrée, un portail) ; au-delà, elle suit le repère.
  void _pose(Offset o) {
    final t = _s.fond.taille, p = Offset(o.dx.clamp(6, t.width - 6), o.dy.clamp(40, t.height - 44));
    setState(() {
      _ou = p;
      _trouvees = const [];
      if (_base != null && _s.fond.metres(_base!, p) <= _loin) return;
      _base = p;
      // Hors des adresses connues, celle qui est tapée reste.
      _dite = _s.fond.adresse(p) ?? _adresse.text.trim();
      _adresse.text = _dite;
    });
  }

  bool get _pret => _nom.text.trim().isNotEmpty && _ou != null && _dite.isNotEmpty && _adresse.text.trim() == _dite;

  void _fini() {
    final e = Endroit(widget.e?.id ?? 'e${_s.maintenant.microsecondsSinceEpoch}', _nom.text.trim(), _dite, _ou);
    _s.poseEndroit(e);
    if (widget.e?.ou == null) widget.neuf(e.id);
    Navigator.of(context).pop();
  }

  Widget _ligne(String icone, String titre, Widget champ, {bool filet = false}) {
    final c = Th.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 9, 16, 9),
      foregroundDecoration: filet
          ? BoxDecoration(
              border: Border(bottom: BorderSide(color: melange(c.encre, c.carte, .1))),
            )
          : null,
      child: Row(
        spacing: 14,
        children: [
          Ic(icone, taille: 24, couleur: c.action),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ExcludeSemantics(child: Text(titre, style: style(13.5, 400, c.gris))),
                champ,
              ],
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), moi = _s.position(_s.moi.id), ou = _ou;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(22)),
          clipBehavior: Clip.antiAlias,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _ligne(
                'pencil-simple',
                'Nom',
                filet: true,
                Champ(
                  texte: _nom,
                  indice: 'Maison',
                  nom: 'Nom',
                  max: 30,
                  taille: 17,
                  graisse: 500,
                  onChanged: (_) => setState(() {}),
                ),
              ),
              _ligne(
                'map-pin',
                'Adresse',
                filet: _trouvees.isNotEmpty,
                Champ(
                  texte: _adresse,
                  foyer: _foyer,
                  indice: 'Numéro et rue',
                  nom: 'Adresse',
                  max: 120,
                  taille: 17,
                  graisse: 500,
                  // Le clavier n'apprend pas où j'habite.
                  suggestions: false,
                  onChanged: _cherche,
                ),
              ),
              for (final a in _trouvees)
                Touche(
                  onTap: () => _choisis(a),
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 48),
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                    child: Row(
                      spacing: 14,
                      children: [
                        SizedBox(width: 24, child: Ic('map-pin', taille: 20, couleur: c.gris)),
                        Expanded(child: Text(a.$1, style: style(16, 560, c.encre))),
                        if (moi != null) Text(distance(_s.fond, moi.ou, a.$2), style: style(14, 400, c.gris)),
                      ],
                    ),
                  ),
                ),
              if (_trouvees.isEmpty && ou == null && _adresse.text.trim().length > 3)
                Padding(
                  padding: const EdgeInsets.fromLTRB(54, 4, 16, 14),
                  child: Text(
                    'Aucune adresse trouvée. Touchez la carte pour la placer.',
                    style: style(14.5, 400, c.gris),
                  ),
                ),
            ],
          ),
        ),
        if (widget.e == null)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                spacing: 8,
                children: [
                  for (final (icone, n) in _noms)
                    Touche(
                      onTap: () => setState(() => _nom.text = n),
                      child: Container(
                        constraints: const BoxConstraints(minHeight: 44),
                        padding: const EdgeInsets.fromLTRB(11, 8, 14, 8),
                        decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(22)),
                        child: Row(
                          spacing: 7,
                          children: [
                            Ic(icone, taille: 18, couleur: c.action),
                            Text(n, style: style(15, 560, c.encre)),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        const SizedBox(height: 14),
        // Le plan prend le doigt avant la feuille, qui sinon descendrait avec lui.
        RawGestureDetector(
          gestures: {
            EagerGestureRecognizer: GestureRecognizerFactoryWithHandlers<EagerGestureRecognizer>(
              EagerGestureRecognizer.new,
              (_) {},
            ),
          },
          excludeFromSemantics: true,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(24),
            child: SizedBox(height: MediaQuery.sizeOf(context).height <= 740 ? 180 : 230, child: _plan(c, ou)),
          ),
        ),
        const SizedBox(height: 18),
        Row(
          spacing: 10,
          children: [
            Expanded(child: Gros(widget.e?.ou == null ? 'Ajouter' : 'Enregistrer', onTap: _pret ? _fini : null)),
            if (widget.e != null)
              Expanded(
                child: Gros(
                  'Supprimer',
                  genre: Genre.danger,
                  onTap: () {
                    final e = widget.e!, avant = _s.cercles;
                    _s.retireEndroit(e.id);
                    dit(
                      context,
                      '${e.nom} supprimé',
                      icone: 'trash',
                      annule: () {
                        _s.poseEndroit(e);
                        _s.rangeCercles(avant);
                      },
                    );
                    Navigator.of(context).pop();
                  },
                ),
              ),
          ],
        ),
      ],
    );
  }

  Offset? _pris, _depart;
  var _chemin = 0.0;

  Widget _plan(Couleurs c, Offset? ou) => Listener(
    behavior: HitTestBehavior.opaque,
    onPointerDown: (e) {
      FocusManager.instance.primaryFocus?.unfocus();
      _c.arrete();
      _chemin = 0;
      final p = ou == null ? null : _c.surEcran(ou);
      // Le repère se prend large : sa goutte est au-dessus de sa pointe.
      _tire = p != null && Rect.fromLTRB(p.dx - 26, p.dy - 56, p.dx + 26, p.dy + 8).contains(e.localPosition);
      _pris = e.localPosition;
      _depart = _tire ? ou : _c.centre;
      if (_tire) setState(() {});
    },
    onPointerMove: (e) {
      if (_pris == null) return;
      final d = e.localPosition - _pris!;
      _chemin = d.distance > _chemin ? d.distance : _chemin;
      _tire ? _pose(_depart! + d / _c.echelle) : _c.regarde(_depart! - d / _c.echelle);
    },
    onPointerCancel: (_) => setState(() {
      _pris = null;
      _tire = false;
    }),
    onPointerUp: (e) {
      if (!_tire && _chemin < 6 && _ou == null) _pose(_c.surPlan(e.localPosition));
      if ((_tire || _chemin < 6) && _ou != null) _vers(_ou!);
      setState(() {
        _pris = null;
        _tire = false;
      });
    },
    child: Stack(
      fit: StackFit.expand,
      children: [
        Plan(
          _c,
          reperes: [
            if (ou != null) ...[
              (
                ou: ou,
                taille: Size.square(100 / _s.fond.metres(Offset.zero, const Offset(1, 0)) * _c.echelle),
                pied: false,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: c.action.withValues(alpha: .2),
                    shape: BoxShape.circle,
                    border: Border.all(color: c.action, width: 1.5),
                  ),
                ),
              ),
              (ou: ou, taille: const Size(36, 47), pied: true, child: _Goutte(leve: _tire)),
            ],
          ],
        ),
        Positioned(
          left: 10,
          right: 10,
          bottom: 10,
          child: Center(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
              decoration: BoxDecoration(
                color: c.carte,
                borderRadius: BorderRadius.circular(16),
                boxShadow: const [BoxShadow(color: Color(0x22000000), blurRadius: 8, offset: Offset(0, 2))],
              ),
              child: Text(
                ou == null ? 'Choisissez une adresse ou touchez la carte' : 'Déplacez le repère pour ajuster',
                textAlign: TextAlign.center,
                style: style(13.5, 600, c.encre),
              ),
            ),
          ),
        ),
      ],
    ),
  );
}

final _forme = lisTrace('M16 1C7.7 1 1 7.7 1 16c0 11 15 25 15 25s15-14 15-25C31 7.7 24.3 1 16 1z');

/// La goutte se lève un peu quand on la prend.
class _Goutte extends StatelessWidget {
  const _Goutte({required this.leve});
  final bool leve;

  @override
  Widget build(BuildContext context) => AnimatedSlide(
    offset: Offset(0, leve ? -.12 : 0),
    duration: t2,
    curve: vite,
    child: CustomPaint(painter: _Dessin(Th.of(context).action)),
  );
}

class _Dessin extends CustomPainter {
  _Dessin(this.ton);
  final Color ton;

  @override
  void paint(Canvas z, Size t) => z
    ..scale(t.width / 32)
    ..drawShadow(_forme, const Color(0xFF0B1A33), 2, true)
    ..drawPath(_forme, Paint()..color = ton)
    ..drawPath(
      _forme,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.6
        ..color = const Color(0xFFFFFFFF),
    )
    ..drawCircle(const Offset(16, 15.5), 5.5, Paint()..color = const Color(0xFFFFFFFF));

  @override
  bool shouldRepaint(_Dessin o) => o.ton != ton;
}
