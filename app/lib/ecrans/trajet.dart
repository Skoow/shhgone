import 'dart:async';
import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/plan.dart';
import '../commun/route.dart';
import '../commun/segments.dart';
import '../commun/temps.dart';
import '../modele/carte.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'chemin.dart';

const _bleu = Color(0xFF4AA3FF), _gris = Color(0xFF8A94A6), _blanc = Color(0xFFFFFFFF);
const _connue = Color(0xFF1E9E5A), _graves = [_bleu, Color(0xFFEE9A2E), Color(0xFFE4651C), Color(0xFFD8374A)];

/// « 6 min », « 8 h 24 ».
String _dure(Duration d) {
  final m = (d.inSeconds / 60).round();
  return m < 60 ? '$m min' : '${m ~/ 60} h ${(m % 60).toString().padLeft(2, '0')}';
}

void ouvreTrajet(BuildContext context, Trajet t, {bool garde = false}) => va<void>(context, (_) => _Vue(t, garde));

class _Vue extends StatefulWidget {
  const _Vue(this.t, this.garde);
  final Trajet t;
  final bool garde;

  @override
  State<_Vue> createState() => _VueState();
}

class _VueState extends State<_Vue> with TickerProviderStateMixin {
  static const _periodes = [Duration(hours: 1), Duration(hours: 6), Duration(hours: 24)];
  late final _s = Donnees.lis(context);
  late final _x = Chemin(widget.t, _s.fond);
  late final _p = _s.personne(widget.t.de)!;
  late final _c = Cadrage(_s.fond, Offset.zero, 1.51);
  late final Ticker _horloge = createTicker(_tic);
  late var _periode = widget.garde ? 3 : 2;
  late double _debut = _depart(_periode);
  late var _haltes = _x.haltes(_debut);
  late final _u = ValueNotifier(_x.fin.toDouble());

  /// Ce qui avance tout seul sur le trait : les chevrons et l'onde claire, dans le sens du chemin.
  final _phase = ValueNotifier(0.0);
  var _joue = false, _vitesse = 1, _garde = false, _titre = true, _calme = false, _avant = Duration.zero;
  var _suivi = 0.0;
  Timer? _attente, _part;

  double _depart(int i) => i > 2 ? 0 : _x.moment(widget.t.pas.last.heure.subtract(_periodes[i]));

  @override
  void initState() {
    super.initState();
    _c.regarde(_milieu);
    _part = Timer(const Duration(seconds: 3), () => setState(() => _titre = false));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final calme = MediaQuery.disableAnimationsOf(context);
    if (calme == _calme && _horloge.isActive) return;
    _calme = calme;
    if (calme) {
      _horloge.stop();
      _phase.value = 0;
    } else {
      _avant = Duration.zero;
      _horloge.start();
      _lance();
    }
  }

  @override
  void dispose() {
    _attente?.cancel();
    _part?.cancel();
    _horloge.dispose();
    _u.dispose();
    _phase.dispose();
    _c.dispose();
    super.dispose();
  }

  Offset get _milieu {
    final l = _x.points.skip(_debut.floor()),
        r = l.skip(1).fold(l.first & Size.zero, (r, o) => r.expandToInclude(o & Size.zero));
    return r.center.translate(0, 85);
  }

  void _vers(Offset o) => _c.va(o, this, anime: !_calme);

  /// Le chemin entier se montre un instant, puis la photo le parcourt.
  void _lance() {
    _attente?.cancel();
    if (!_calme) _attente = Timer(const Duration(milliseconds: 900), () => _lis(true));
  }

  void _lis(bool oui) {
    _attente?.cancel();
    if (oui && _u.value >= _x.fin - .001) _u.value = _debut;
    setState(() => _joue = oui);
  }

  void _pose(double u) {
    if (_joue) _lis(false);
    _attente?.cancel();
    _u.value = u.clamp(_debut, _x.fin.toDouble());
  }

  void _choisis(int i) {
    setState(() {
      _joue = false;
      _periode = i;
      _debut = _depart(i);
      _haltes = _x.haltes(_debut);
    });
    _u.value = _x.fin.toDouble();
    _vers(_milieu);
    _lance();
  }

  /// Une pause dure le temps de la lire, un déplacement suit sa longueur.
  double _temps(int i) => _x.p[i].allure == Allure.arret ? 3200 : max(90, (_x.longs[i + 1] - _x.longs[i]) * 48);

  void _tic(Duration d) {
    final ms = min(64.0, (d - _avant).inMicroseconds / 1000);
    _avant = d;
    if (!_joue) {
      _phase.value = d.inMilliseconds / 1000;
      return;
    }
    var u = _u.value, r = ms * _vitesse;
    while (r > 0 && u < _x.fin) {
      final i = _x.troncon(u + 1e-9), reste = (i + 1 - u) * _temps(i);
      if (r < reste) {
        u += r / _temps(i);
        break;
      }
      r -= reste;
      u = i + 1.0;
    }
    _u.value = u;
    if (u >= _x.fin) {
      _lis(false);
      _vers(_milieu);
    } else if ((_suivi += ms) > 700) {
      _suivi = 0;
      _vers(_x.lieu(u).translate(0, 85));
    }
  }

  void _touche(Offset o) {
    for (final h in _haltes) {
      if ((h.ou - o).distance < 16 || Rect.fromCenter(center: h.bulle, width: h.demi * 2, height: 24).contains(o)) {
        return _pose(h.i.toDouble());
      }
    }
  }

  Future<void> _enregistre() async {
    if (_s.trajetsGardes.length >= TrajetGarde.max) {
      return dit(context, '${TrajetGarde.max} trajets au plus : en supprimer un', icone: 'path');
    }
    final oui = await feuille<bool>(
      context,
      titre: 'Enregistrer ce trajet ?',
      contenu: (f) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            "Conservé chiffré sur ce téléphone après les 72 h, visible par vous seul. L'enregistrement est signalé à "
            '${_p.nom}. Le trajet peut être remis à la police.',
            style: style(15.5, 400, Th.of(f).gris).copyWith(height: 1.45),
          ),
          const SizedBox(height: 18),
          Row(
            spacing: 10,
            children: [
              Expanded(child: Gros('Enregistrer', onTap: () => Navigator.of(f).pop(true))),
              Expanded(
                child: Gros('Annuler', genre: Genre.doux, onTap: () => Navigator.of(f).pop()),
              ),
            ],
          ),
        ],
      ),
    );
    if (oui != true || !mounted) return;
    _s.gardeTrajet(widget.t);
    setState(() => _garde = true);
    dit(context, 'Trajet enregistré dans Carte', icone: 'floppy-disk');
  }

  Future<void> _voitEtapes() async {
    _lis(false);
    final i = await _etapes(context, _x, _debut, _p);
    if (i == null || !mounted) return;
    _pose(i.toDouble());
    _vers(_x.points[i].translate(0, 85));
  }

  _Trace? _couche;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), bas = margeBas(context);
    final police = DefaultTextStyle.of(context).style;
    if (_couche?.nuit != c.nuit || _couche?.police != police) _couche = _Trace(this, police, nuit: c.nuit);
    return Stack(
      fit: StackFit.expand,
      children: [
        ValueListenableBuilder(
          valueListenable: _u,
          builder: (_, u, _) => Plan(
            _c,
            libre: true,
            couche: _couche,
            onTouche: _touche,
            reperes: [
              (
                ou: _x.lieu(u),
                taille: const Size(64, 54),
                pied: true,
                child: IgnorePointer(child: _Epingle(_p, _x, u)),
              ),
            ],
          ),
        ),
        Positioned(
          top: margeHaut(context),
          left: 16,
          right: 16,
          child: Row(
            children: [
              const SizedBox(width: 52),
              Expanded(
                child: Center(
                  child: IgnorePointer(
                    ignoring: !_titre,
                    child: AnimatedSlide(
                      offset: Offset(0, _titre ? 0 : -2.2),
                      duration: _calme ? Duration.zero : t2,
                      child: Panneau(
                        rayon: 25,
                        marge: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                        child: Text.rich(
                          TextSpan(
                            text: widget.garde ? 'Trajet enregistré  ' : 'Trajet de ${_p.nom}  ',
                            children: [
                              TextSpan(
                                text: widget.garde ? dates(_x.p.first.heure, _x.p.last.heure) : '${_p.nom} le sait',
                                style: style(13.5, 400, c.gris),
                              ),
                            ],
                          ),
                          textAlign: TextAlign.center,
                          style: style(15, 600, c.encre),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Rond('x', nom: 'Fermer', fond: c.carte, couleur: c.encre, onTap: () => Navigator.of(context).pop()),
            ],
          ),
        ),
        Positioned(
          left: 12,
          right: 12,
          bottom: bas,
          child: Panneau(
            marge: const EdgeInsets.fromLTRB(16, 14, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ValueListenableBuilder(
                  valueListenable: _u,
                  builder: (_, u, _) => _Instant(_x, u, garde: widget.garde, onInfo: () => _info(context, _p)),
                ),
                const SizedBox(height: 12),
                Segments(
                  ['1 h', '6 h', '24 h', widget.garde ? 'Tout' : '72 h'],
                  choisi: _periode,
                  fond: c.creux,
                  onChoix: _choisis,
                ),
                const SizedBox(height: 8),
                Row(
                  spacing: 10,
                  children: [
                    if (!_calme)
                      Rond(
                        _joue ? 'pause!' : 'play!',
                        nom: _joue ? 'Mettre en pause' : 'Rejouer le trajet',
                        verre: false,
                        fond: c.creux,
                        couleur: c.encre,
                        onTap: () => _lis(!_joue),
                      ),
                    Expanded(
                      child: ValueListenableBuilder(
                        valueListenable: _u,
                        builder: (_, u, _) => _Curseur(
                          (u - _debut) / (_x.fin - _debut),
                          dit: '${jourCourt(_x.heure(u))} ${hm(_x.heure(u))}',
                          onVa: (q) => _pose(_debut + q * (_x.fin - _debut)),
                        ),
                      ),
                    ),
                    if (!_calme)
                      Touche(
                        nom: 'Vitesse de lecture, $_vitesse×',
                        onTap: () => setState(() => _vitesse = const {1: 2, 2: 4, 4: 1}[_vitesse]!),
                        child: Container(
                          width: 48,
                          height: 44,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(16)),
                          child: Text('$_vitesse×', textScaler: TextScaler.noScaling, style: style(15, 600, c.encre)),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  spacing: 10,
                  children: [
                    Expanded(
                      flex: 3,
                      child: widget.garde
                          ? Gros('Envoyer', icone: 'export', petit: true, onTap: () => _envoie(context))
                          : Gros(
                              _garde ? 'Enregistré' : 'Enregistrer',
                              icone: _garde ? 'check' : 'floppy-disk',
                              petit: true,
                              onTap: _garde ? null : _enregistre,
                            ),
                    ),
                    Expanded(
                      flex: 2,
                      child: Gros('Étapes', icone: 'flag', genre: Genre.doux, petit: true, onTap: _voitEtapes),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// La photo au bout de sa pointe : l'endroit exact est sous la pointe.
class _Epingle extends StatelessWidget {
  const _Epingle(this.p, this.x, this.u);
  final Personne p;
  final Chemin x;
  final double u;

  @override
  Widget build(BuildContext context) {
    final i = x.troncon(u), a = x.p[i].allure, teinte = p.teinte;
    return Stack(
      clipBehavior: Clip.none,
      alignment: Alignment.topCenter,
      children: [
        Positioned(
          bottom: 0,
          child: CustomPaint(
            size: const Size(16, 13),
            painter: _Pointe(teinte == null ? Th.of(context).action : oklch(.6, .15, teinte)),
          ),
        ),
        Positioned(
          bottom: 8,
          child: Container(
            padding: const EdgeInsets.all(2.5),
            decoration: const BoxDecoration(
              color: _blanc,
              shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: Color(0x44000000), blurRadius: 8, offset: Offset(0, 3))],
            ),
            child: Avatar(p, taille: 32, rond: true, bouclier: false),
          ),
        ),
        if (a != Allure.arret)
          Positioned(
            bottom: 3,
            left: 40,
            child: Container(
              width: 21,
              height: 21,
              alignment: Alignment.center,
              decoration: const BoxDecoration(
                color: _blanc,
                shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: Color(0x55000000), blurRadius: 3, offset: Offset(0, 1))],
              ),
              child: Transform.flip(
                flipX: x.p[i + 1].ou.dx < x.p[i].ou.dx,
                child: Ic(a.icone, taille: 14, couleur: const Color(0xFF1552C0)),
              ),
            ),
          ),
      ],
    );
  }
}

class _Pointe extends CustomPainter {
  _Pointe(this.ton);
  final Color ton;
  @override
  void paint(Canvas z, Size t) => z.drawPath(
    Path()
      ..lineTo(t.width, 0)
      ..lineTo(t.width / 2, t.height)
      ..close(),
    Paint()..color = ton,
  );
  @override
  bool shouldRepaint(_Pointe o) => o.ton != ton;
}

/// Le chemin de la période, son sens, les pauses. En lecture, il s'efface derrière la photo.
class _Trace extends CustomPainter {
  _Trace(this.v, this.police, {required this.nuit}) : super(repaint: Listenable.merge([v._u, v._phase]));
  final _VueState v;
  final TextStyle police;
  final bool nuit;

  static Paint _trait(Color c, double l) => Paint()
    ..style = PaintingStyle.stroke
    ..strokeCap = StrokeCap.round
    ..strokeJoin = StrokeJoin.round
    ..strokeWidth = l
    ..color = c;

  @override
  void paint(Canvas z, Size t) {
    final x = v._x, u = v._u.value, joue = v._joue, a = x.long(v._debut), b = x.long(u), m = x.trace;
    z.drawPath(m.extractPath(joue ? b : a, m.length), _trait(_bleu.withValues(alpha: .3), 3.8));
    if (!joue) z.drawPath(m.extractPath(a, b), _trait(_bleu, 3.8));
    // Sans réseau : le même trait, en gris. Le téléphone a gardé le chemin et l'a envoyé au retour du réseau.
    for (final (d, f) in x.t.coupures) {
      final (e, g) = (x.moment(d), x.moment(f));
      if (g <= v._debut || joue && g < u) continue;
      z.drawPath(m.extractPath(x.long(max(e, v._debut)), x.long(g)), _trait(_gris, 3.8));
    }
    if (!joue) {
      final onde = _trait(_blanc.withValues(alpha: .75), 2), chevron = _trait(_blanc.withValues(alpha: .95), .95);
      if (!v._calme) {
        for (var s = a + (v._phase.value * 79 % 150) - 150; s < b; s += 150) {
          if (s + 22 > a) z.drawPath(m.extractPath(max(a, s), min(b, s + 22)), onde);
        }
      }
      for (var s = a + 9 + v._phase.value * 11.8 % 13; s < b - 8; s += 13) {
        final q = m.getTangentForOffset(s)!;
        z
          ..save()
          ..translate(q.position.dx, q.position.dy)
          ..rotate(-q.angle)
          ..drawPath(
            Path()
              ..moveTo(-.66, -1.2)
              ..lineTo(.66, 0)
              ..lineTo(-.66, 1.2),
            chevron,
          )
          ..restore();
      }
    }
    final carte = Color(nuit ? 0xFF1B1B1E : 0xFFFFFFFF), encre = Color(nuit ? 0xFFF5F5F7 : 0xFF111216);
    z
      ..drawCircle(x.lieu(v._debut), 5, Paint()..color = carte)
      ..drawCircle(x.lieu(v._debut), 5, _trait(_bleu, 2.5));
    final l = [
      for (final h in v._haltes)
        if (!joue || h.i + 1 >= u) h,
    ];
    for (final h in l) {
      final ton = h.connue ? _connue : _graves[h.gravite];
      if (h.tour.isEmpty) {
        z.drawCircle(h.ou, 11, Paint()..color = ton.withValues(alpha: .2));
      } else {
        final p = Path()..addPolygon(h.tour, false);
        z
          ..drawPath(p, _trait(ton.withValues(alpha: .2), 17))
          ..drawPath(p, _trait(ton, 5));
      }
      z
        ..drawCircle(h.ou, 4.6, Paint()..color = ton)
        ..drawCircle(h.ou, 4.6, _trait(_blanc, 2.2));
    }
    for (final h in l) {
      final w = h.demi, c = h.cote;
      final p = Path()..addRRect(RRect.fromRectAndRadius(Rect.fromLTRB(-w, -8.5, w, 8.5), const Radius.circular(8.5)));
      final q = c.dy != 0
          ? [Offset(-4.5, -c.dy * 7.5), Offset(0, -c.dy * 13), Offset(4.5, -c.dy * 7.5)]
          : [Offset(-c.dx * (w - 2), -4.5), Offset(-c.dx * (w + 4), 0), Offset(-c.dx * (w - 2), 4.5)];
      final forme = Path.combine(ui.PathOperation.union, p, Path()..addPolygon(q, true));
      final mot = TextPainter(
        textDirection: TextDirection.ltr,
        text: TextSpan(text: h.mot, style: police.merge(style(8.6, 650, encre))),
      )..layout();
      z
        ..save()
        ..translate(h.bulle.dx, h.bulle.dy)
        ..drawPath(
          forme.shift(const Offset(0, 1.2)),
          Paint()
            ..color = const Color(0x440B1A33)
            ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 1.4),
        )
        ..drawPath(forme, Paint()..color = carte);
      mot.paint(z, Offset(-mot.width / 2, -mot.height / 2));
      z.restore();
    }
  }

  @override
  bool shouldRepaint(_Trace o) => true;
}

/// Ce qui se passe à ce moment : l'heure, la rue, puis le déplacement.
class _Instant extends StatelessWidget {
  const _Instant(this.x, this.u, {required this.garde, required this.onInfo});
  final Chemin x;
  final double u;
  final bool garde;
  final VoidCallback onInfo;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), i = x.troncon(u), a = x.p[i], h = x.heure(u);
    final arret = a.allure == Allure.arret, bout = u >= x.fin, arrive = bout && x.arrive;
    final ou = arret
        ? a.connu ?? x.adresse(i)
        : a.allure == Allure.train
        ? 'En train'
        : x.fond.adresse(Offset.lerp(a.ou, x.p[i + 1].ou, u - i)!) ?? '';
    final suite = arrive
        ? jourCourt(h)
        : arret
        ? '${jourCourt(h)} · immobile depuis ${_dure(h.difference(a.heure))}'
        : '${jourCourt(h)} · ${a.allure.nom} · ${x.vitesse(i)} km/h';
    return Stack(
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.only(right: 96),
              child: Text(
                arrive
                    ? 'Arrivée à ${hm(a.heure)}'
                    : bout && !garde
                    ? 'Maintenant'
                    : hm(h),
                style: style(
                  17,
                  700,
                  arrive ? c.enLigne : c.encre,
                ).copyWith(height: 1.3, fontFeatures: arrive ? null : _chiffres),
              ),
            ),
            Text(
              ou,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style(16, 560, arret && a.connu != null ? c.enLigne : c.encre).copyWith(height: 1.4),
            ),
            Text(
              suite,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style(14, 400, c.gris).copyWith(height: 1.4),
            ),
          ],
        ),
        Positioned(
          right: -4,
          top: -10,
          child: Touche(
            nom: 'Réseau et batterie : en savoir plus',
            onTap: onInfo,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(8, 10, 0, 10),
              child: Container(
                constraints: const BoxConstraints(minWidth: 82, minHeight: 25),
                padding: const EdgeInsets.fromLTRB(7, 0, 9, 0),
                decoration: BoxDecoration(
                  border: Border.all(color: melange(c.encre, c.carte, .24)),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: _Telephone(x, h),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// L'heure qui défile ne tremble pas.
const _chiffres = [ui.FontFeature.tabularFigures()];

/// Le réseau capté et la batterie du téléphone suivi, à cette heure.
class _Telephone extends StatelessWidget {
  const _Telephone(this.x, this.h);
  final Chemin x;
  final DateTime h;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), r = x.reseau(h), b = x.batterie(h);
    final sans = x.sansReseau(h), rouge = Color(c.nuit ? 0xFFFF7F92 : 0xFFCF2F3C);
    final orange = Color(c.nuit ? 0xFFFFB65C : 0xFFB96A00);
    final ton = switch (r?.$2) {
      null => c.gris,
      1 => rouge,
      2 => orange,
      _ => c.vu,
    };
    return Semantics(
      container: true,
      excludeSemantics: true,
      label: [
        if (sans) 'Sans réseau' else if (r != null) '${r.$1}, ${r.$2 == null ? 'force inconnue' : '${r.$2} sur 4'}',
        if (b != null) 'batterie ${b.$1} %${b.$2 ? ', en charge' : ''}',
      ].join(', '),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        spacing: 7,
        children: [
          if (sans)
            Ic('wifi-slash', taille: 16, couleur: rouge)
          else if (r != null)
            Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 4,
              children: [
                CustomPaint(size: const Size(18, 13), painter: _Force(ton, r.$1 == 'Wi-Fi', r.$2 ?? 0)),
                if (r.$1 != 'Wi-Fi') Text(r.$1, textScaler: TextScaler.noScaling, style: style(12.5, 600, ton)),
              ],
            ),
          if (b != null)
            CustomPaint(size: const Size(29, 15), painter: _Pile(b.$1, b.$2, DefaultTextStyle.of(context).style)),
        ],
      ),
    );
  }
}

class _Force extends CustomPainter {
  _Force(this.ton, this.wifi, this.barres);
  final Color ton;
  final bool wifi;
  final int barres;

  @override
  void paint(Canvas z, Size t) {
    z.scale(t.width / 22);
    Color a(int i) => i < barres ? ton : ton.withValues(alpha: .28);
    if (wifi) {
      z.drawCircle(const Offset(11, 13.4), 1.9, Paint()..color = a(0));
      for (final (i, r) in const [4.2, 7.7, 11.2].indexed) {
        z.drawArc(
          Rect.fromCircle(center: const Offset(11, 14), radius: r),
          -pi * .74,
          pi * .48,
          false,
          _Trace._trait(a(i + 1), 2.1),
        );
      }
      return;
    }
    for (final (i, h) in const [5.0, 8.3, 11.6, 15.0].indexed) {
      z.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTWH(1 + i * 5.3, 15.5 - h, 3.9, h), const Radius.circular(1.2)),
        Paint()..color = a(i),
      );
    }
  }

  @override
  bool shouldRepaint(_Force o) => o.ton != ton || o.wifi != wifi || o.barres != barres;
}

/// Une pile, son niveau et son nombre : verte, orange dès 50 %, rouge dès 20 %.
class _Pile extends CustomPainter {
  _Pile(this.n, this.charge, this.police);
  final TextStyle police;
  final int n;
  final bool charge;

  @override
  void paint(Canvas z, Size t) {
    final (bord, plein) = charge || n > 50
        ? (const Color(0xFF2C9B5C), const Color(0xFF9BE3B6))
        : n > 20
        ? (const Color(0xFFD9820F), const Color(0xFFF6CF96))
        : (const Color(0xFFCF2F3C), const Color(0xFFF2B6BB));
    final r = RRect.fromRectAndRadius(Rect.fromLTWH(.7, .7, t.width - 3.4, t.height - 1.4), const Radius.circular(4.2));
    z
      ..drawRRect(r, Paint()..color = _blanc)
      ..save()
      ..clipRRect(r)
      ..drawRect(Rect.fromLTWH(0, 0, .7 + r.width * n / 100, t.height), Paint()..color = plein)
      ..restore()
      ..drawRRect(r, _Trace._trait(bord, 1.4))
      ..drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTWH(t.width - 2, t.height / 2 - 2.5, 2, 5), const Radius.circular(1)),
        Paint()..color = bord,
      );
    final mot = TextPainter(
      textDirection: TextDirection.ltr,
      text: TextSpan(text: '$n', style: police.merge(style(10.5, 700, const Color(0xFF111216)))),
    )..layout();
    mot.paint(z, r.center - Offset(mot.width / 2, mot.height / 2));
  }

  @override
  bool shouldRepaint(_Pile o) => o.n != n || o.charge != charge;
}

class _Curseur extends StatelessWidget {
  const _Curseur(this.part, {required this.dit, required this.onVa});
  final double part;
  final String dit;
  final ValueChanged<double> onVa;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    void bouge(double d) => onVa((part + d).clamp(0, 1));
    return Semantics(
      container: true,
      slider: true,
      label: 'Moment du trajet',
      value: dit,
      increasedValue: 'plus tard',
      decreasedValue: 'plus tôt',
      onIncrease: () => bouge(.05),
      onDecrease: () => bouge(-.05),
      child: LayoutBuilder(
        builder: (_, b) {
          final course = b.maxWidth - 26;
          void va(Offset o) => onVa(((o.dx - 13) / course).clamp(0, 1));
          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            excludeFromSemantics: true,
            onTapDown: (d) => va(d.localPosition),
            onHorizontalDragUpdate: (d) => va(d.localPosition),
            child: SizedBox(
              height: 44,
              child: Stack(
                alignment: Alignment.centerLeft,
                children: [
                  Container(
                    height: 6,
                    decoration: BoxDecoration(
                      color: melange(c.encre, c.carte, .16),
                      borderRadius: BorderRadius.circular(3),
                    ),
                  ),
                  Positioned(
                    left: course * part,
                    child: Container(
                      width: 26,
                      height: 26,
                      decoration: BoxDecoration(
                        color: melange(_bleu, c.carte, .3),
                        shape: BoxShape.circle,
                        border: Border.all(color: _bleu, width: 1.5),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Un fil : les lieux en gras avec leur durée, les déplacements entre eux en petit. Rend l'étape touchée.
Future<int?> _etapes(BuildContext context, Chemin x, double debut, Personne p) {
  final l = <int>[];
  for (var i = debut.floor(); i < x.fin; i++) {
    if (l.isEmpty || x.p[i].allure == Allure.arret || x.p[i].allure != x.p[l.last].allure) l.add(i);
  }
  return feuille<int>(
    context,
    titre: 'Étapes',
    info:
        'Position à quelques mètres près. Batterie et réseau lus par le téléphone de ${p.nom}. Toucher une étape pour '
        'la voir sur la carte. En vert : une adresse que ${p.nom} a enregistrée.',
    contenu: (f) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (k, i) in l.indexed) ...[
          if (k == 0 || x.p[i].heure.day != x.p[l[k - 1]].heure.day)
            Padding(
              padding: EdgeInsets.only(top: k == 0 ? 0 : 14, bottom: 4),
              child: Semantics(
                header: true,
                child: Text(jourSemaine(x.p[i].heure), style: style(14, 600, Th.of(f).gris)),
              ),
            ),
          _Etape(
            x,
            i,
            haut: k > 0 && x.p[i].heure.day == x.p[l[k - 1]].heure.day,
            bas: k + 1 < l.length && x.p[i].heure.day == x.p[l[k + 1]].heure.day,
            onTap: () => Navigator.of(f).pop(i),
          ),
        ],
      ],
    ),
  );
}

class _Etape extends StatelessWidget {
  const _Etape(this.x, this.i, {required this.haut, required this.bas, required this.onTap});
  final Chemin x;
  final int i;

  /// Le fil continue au-dessus, au-dessous.
  final bool haut, bas;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), q = x.p[i], arret = q.allure == Allure.arret;
    final (_, z, metres) = x.deplacement(i);
    final d = arret ? x.duree(i) : x.p[z].heure.difference(q.heure);
    final ton = q.connu != null ? _connue : _graves[arret ? x.gravite(i, d) : 0];
    final coupe = arret
        ? null
        : x.t.coupures.where((k) => !k.$1.isBefore(q.heure) && k.$1.isBefore(x.p[z].heure)).firstOrNull;
    final petit = style(13, 400, c.gris).copyWith(height: 1.35);
    final grave = q.connu == null && x.gravite(i, d) > 0;
    return Touche(
      onTap: onTap,
      retrait: .985,
      child: CustomPaint(
        painter: _Fil(melange(_bleu, c.fond, .32), haut, bas),
        child: Container(
          constraints: BoxConstraints(minHeight: arret ? 52 : 44),
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(
            children: [
              SizedBox(
                width: 46,
                child: FittedBox(
                  alignment: Alignment.centerLeft,
                  fit: BoxFit.scaleDown,
                  child: Text(hm(q.heure), style: style(14, arret ? 600 : 400, arret ? c.encre : c.gris)),
                ),
              ),
              const SizedBox(width: 6),
              SizedBox(
                width: 26,
                child: Center(
                  child: arret
                      ? Container(
                          width: 21,
                          height: 21,
                          decoration: BoxDecoration(
                            color: q.connu != null ? melange(_connue, c.carte, .3) : ton,
                            shape: BoxShape.circle,
                            border: Border.all(color: c.carte, width: 3),
                          ),
                        )
                      : Container(
                          width: 24,
                          height: 24,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: melange(_bleu, c.carte, .18), shape: BoxShape.circle),
                          child: Ic(q.allure.icone, taille: 14, couleur: c.action),
                        ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (arret) ...[
                      Text(q.connu ?? x.adresse(i), style: style(15.5, 600, q.connu != null ? c.enLigne : c.encre)),
                      Text(
                        q.connu != null && q.connu != q.adresse ? '${q.adresse} · ${_dure(d)}' : _dure(d),
                        style: grave ? petit.copyWith(color: melange(ton, c.encre, .72)) : petit,
                      ),
                    ] else
                      Text('${q.allure.nom} · ${_dure(d)} · ${longueur(metres)}', style: petit),
                    if (coupe != null)
                      Row(
                        spacing: 5,
                        children: [
                          Ic('wifi-slash', taille: 15, couleur: c.gris),
                          Flexible(
                            child: Text('Sans réseau pendant ${_dure(coupe.$2.difference(coupe.$1))}', style: petit),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (arret)
                _Telephone(x, q.heure)
              else
                Text.rich(
                  TextSpan(
                    text: '${x.vitesse(i)}',
                    children: [TextSpan(text: ' km/h', style: style(11, 500, c.gris))],
                  ),
                  style: style(14, 600, c.gris),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Fil extends CustomPainter {
  _Fil(this.ton, this.haut, this.bas);
  final Color ton;
  final bool haut, bas;

  @override
  void paint(Canvas z, Size t) => z.drawRect(
    Rect.fromLTRB(63.5, haut ? 0 : t.height / 2, 66.5, bas ? t.height : t.height / 2),
    Paint()..color = ton,
  );

  @override
  bool shouldRepaint(_Fil o) => o.ton != ton || o.haut != haut || o.bas != bas;
}

Widget _notice(BuildContext context, List<(String, String)> l) => Column(
  crossAxisAlignment: CrossAxisAlignment.start,
  children: [
    for (final (t, d) in l) ...[
      Text(t, style: style(15.5, 600, Th.of(context).encre)),
      Padding(
        padding: const EdgeInsets.only(top: 2, bottom: 12),
        child: Text(d, style: style(15, 400, Th.of(context).gris).copyWith(height: 1.42)),
      ),
    ],
  ],
);

void _info(BuildContext context, Personne p) => feuille<void>(
  context,
  titre: 'Trajet, 72 h',
  contenu: (f) => _notice(f, [
    (
      'En haut à droite',
      "Le réseau et la batterie du téléphone de ${p.nom}, à l'heure affichée. Vert : bon signal. Orange : moyen. "
          'Rouge : faible. Gris : force inconnue.',
    ),
    (
      'Pauses',
      'À pied ou à vélo : orange clair dès 2 min, orange dès 10, rouge dès 30. En véhicule : 5, 15 et 45 min, pour ne '
          'pas compter les feux rouges.',
    ),
    (
      'En vert',
      'Les adresses enregistrées par ${p.nom} : maison, travail… Y rester longtemps est normal, jamais signalé en rouge.',
    ),
    ('En gris', 'Sans réseau : le téléphone a gardé le chemin, puis l’a envoyé.'),
    (
      'Rues et numéros',
      'Lus sur ce téléphone, à quelques maisons près. À pied, en voiture, en train : déduit de la vitesse, donc '
          'approximatif.',
    ),
    (
      'Conservation',
      "Chiffré, sur les téléphones. Le serveur ne peut pas le lire. Effacé après 72 h, sauf enregistrement.",
    ),
  ]),
);

void _envoie(BuildContext context) => feuille<void>(
  context,
  titre: 'Envoyer ce trajet',
  contenu: (f) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      _notice(f, const [
        ('À lire (PDF)', 'Carte, étapes, heures, batterie et réseau : pour la police.'),
        ('À ouvrir (GPX)', 'Le même trajet pour une app de cartes.'),
      ]),
      Text(
        'Une fois envoyés, ces deux fichiers ne sont plus chiffrés.',
        style: style(15, 400, Th.of(f).gris).copyWith(height: 1.4),
      ),
      const SizedBox(height: 14),
      Gros('Envoyer', icone: 'export', onTap: () => aVenir(f)),
    ],
  ),
);

Future<void> trajetsGardes(BuildContext context) => feuille(
  context,
  titre: 'Trajets enregistrés',
  info: "Conservés chiffrés sur ce téléphone, jusqu'à suppression manuelle.",
  contenu: (f) {
    final s = Donnees.of(f), c = Th.of(f), l = s.trajetsGardes;
    if (l.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 24),
        child: Text('Aucun trajet enregistré', textAlign: TextAlign.center, style: style(16, 400, c.gris)),
      );
    }
    return Groupe(marge: 0, filet: 75, [
      for (final g in l)
        () {
          final p = s.personne(g.trajet.de)!;
          final quand = dates(g.trajet.pas.first.heure, g.trajet.pas.last.heure);
          return Row(
            children: [
              Expanded(
                child: Touche(
                  retrait: .985,
                  onTap: () {
                    Navigator.of(f).pop();
                    ouvreTrajet(context, g.trajet, garde: true);
                  },
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 9, 4, 9),
                    child: Row(
                      spacing: 13,
                      children: [
                        Avatar(p, taille: 46, bouclier: false),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(p.nom, style: style(16, 500, c.encre)),
                              Text(quand, style: style(14, 450, c.gris)),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              for (final (icone, nom, ton, fait) in [
                ('export', 'Envoyer le trajet de ${p.nom}', c.encre, () => _envoie(f)),
                (
                  'trash',
                  'Supprimer le trajet de ${p.nom}',
                  c.danger,
                  () {
                    s.jetteTrajet(g.id);
                    dit(f, 'Trajet supprimé', icone: 'trash', annule: () => s.gardeTrajet(g.trajet));
                  },
                ),
              ])
                Rond(icone, nom: nom, verre: false, couleur: ton, onTap: fait),
              const SizedBox(width: 6),
            ],
          );
        }(),
    ]);
  },
);
