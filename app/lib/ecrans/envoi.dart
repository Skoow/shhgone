import 'dart:ui';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/temps.dart';
import '../commun/textes.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'voix.dart';

/// Envoie tout de suite, ou à [quand] ; protégé si [question] est donnée, vide pour une personne vérifiée.
typedef Envoie = void Function(Contenu c, {DateTime? quand, String? question});

/// Ce qui attend derrière un bouton d'envoi : un [texte], ou un vocal en cours. [prends] vide la saisie.
class Attente {
  const Attente(this.d, {this.texte, required this.prends, required this.envoie});
  final Discussion d;
  final String? texte;
  final Contenu Function({Voix? voix}) prends;
  final Envoie envoie;
}

typedef _Choix = (String icone, String nom, String detail, VoidCallback fait);

List<_Choix> _choix(BuildContext context, Attente a) {
  final s = Donnees.lis(context), d = a.d, sure = !d.groupe && !d.notes && d.membres.first.verifiee;
  return [
    if (a.texte == null && s.sait(Fonction.voix))
      (
        'user-sound',
        'Changer ma voix',
        '',
        () async {
          final v = await voixDuVocal(context);
          if (v != null) a.envoie(a.prends(voix: v));
        },
      ),
    if (!d.notes && s.sait(Fonction.programme)) ('clock-countdown', 'Envoi programmé', '', () => _plusTard(context, a)),
    if (!d.groupe && !d.notes && s.sait(Fonction.protege))
      if (sure)
        ('lock-simple', 'Protégé', 'Seulement pour ${d.nom}, une seule fois', () => a.envoie(a.prends(), question: ''))
      else
        (
          'lock-simple',
          'Protégé par une question',
          "${d.nom} répond d'abord, puis il part",
          () => feuille<void>(
            context,
            titre: 'Votre question à ${d.nom}',
            contenu: (f) => _Question(a, onEnvoie: (q) => a.envoie(a.prends(), question: q)),
          ),
        ),
  ];
}

Future<void> _plusTard(BuildContext context, Attente a) {
  final n = Donnees.lis(context).maintenant;
  return feuille(
    context,
    titre: 'Envoyer plus tard',
    contenu: (f) {
      DateTime le(int jours, int h) => DateTime(n.year, n.month, n.day + jours, h);
      final heure = n.add(const Duration(hours: 1));
      return Column(
        children: [
          for (final (t, q) in [
            ('dans 1 heure', heure),
            for (final q in [if (n.hour < 20) le(0, 20), le(1, 9), DateTime(n.year + 1)]) (moment(q, n), q),
          ])
            Ligne(
              null,
              t[0].toUpperCase() + t.substring(1),
              marge: 0,
              onTap: () {
                Navigator.of(f).pop();
                a.envoie(a.prends(), quand: q);
              },
            ),
        ],
      );
    },
  );
}

/// La personne n'est pas vérifiée : elle répond d'abord à une question, que je juge.
class _Question extends StatefulWidget {
  const _Question(this.a, {required this.onEnvoie});
  final Attente a;
  final ValueChanged<String> onEnvoie;
  @override
  State<_Question> createState() => _QuestionState();
}

class _QuestionState extends State<_Question> {
  final _texte = TextEditingController();

  @override
  void dispose() {
    _texte.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), texte = widget.a.texte, q = _texte.text.trim();
    void envoie() {
      Navigator.of(context).pop();
      widget.onEnvoie(q);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Le message reste sur ce téléphone. Il est envoyé seulement si la réponse est validée.',
          style: style(15.5, 400, c.gris).copyWith(height: 1.4),
        ),
        const SizedBox(height: 14),
        Row(
          spacing: 14,
          children: [
            Expanded(child: Text('Votre message', style: style(14.5, 400, c.gris))),
            Flexible(
              flex: 2,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                decoration: BoxDecoration(
                  color: c.envoyee,
                  borderRadius: BorderRadius.circular(18).copyWith(bottomRight: const Radius.circular(5)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 7,
                  children: [
                    if (texte == null) Ic('microphone', taille: 18, couleur: c.surEnvoyee),
                    Flexible(
                      child: Text.rich(
                        avecEmojis(fine(texte ?? 'Vocal'), taille: 15.5),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: style(15.5, 400, c.surEnvoyee),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        Padding(
          padding: const EdgeInsets.only(top: 18, bottom: 8),
          child: Text('Votre question', style: style(15, 600, c.encre)),
        ),
        Case(
          child: Champ(
            texte: _texte,
            indice: "Où s'est-on rencontrés\u202F?",
            nom: 'Votre question',
            max: 80,
            onChanged: (_) => setState(() {}),
            onValide: q.isEmpty ? null : (_) => envoie(),
          ),
        ),
        const SizedBox(height: 18),
        Gros('Envoyer la question', onTap: q.isEmpty ? null : envoie),
      ],
    );
  }
}

/// Tenir un bouton d'envoi ouvre les autres façons d'envoyer. Le doigt peut glisser jusqu'à l'une et s'y lever.
class AppuiEnvoi extends StatefulWidget {
  const AppuiEnvoi({super.key, required this.attente, required this.child});
  final Attente attente;
  final Widget child;
  @override
  State<AppuiEnvoi> createState() => _AppuiEnvoiState();
}

class _AppuiEnvoiState extends State<AppuiEnvoi> {
  GlobalKey<_EventailState>? _ouvert;

  // Pas une route : en ouvrir une retire le doigt de l'écran, et il ne pourrait plus glisser.
  void _ouvre() {
    final b = context.findRenderObject()! as RenderBox, th = context.getInheritedWidgetOfExactType<Th>()!;
    final place = b.localToGlobal(Offset.zero) & b.size, l = _choix(context, widget.attente);
    HapticFeedback.mediumImpact();
    final cle = _ouvert = GlobalKey();
    late final OverlayEntry e;
    final retour = LocalHistoryEntry(onRemove: () => e.remove());
    e = OverlayEntry(
      builder: (_) => Th(
        c: th.c,
        police: th.police,
        child: _Eventail(l, place, key: cle, ferme: retour.remove),
      ),
    );
    ModalRoute.of(context)!.addLocalHistoryEntry(retour);
    Overlay.of(context).insert(e);
  }

  @override
  Widget build(BuildContext context) => _choix(context, widget.attente).isEmpty
      ? widget.child
      : MergeSemantics(
          child: Semantics(
            onLongPress: _ouvre,
            onLongPressHint: "Autres façons d'envoyer",
            child: GestureDetector(
              excludeFromSemantics: true,
              onLongPressStart: (_) => _ouvre(),
              onLongPressMoveUpdate: (x) => _ouvert?.currentState?.vise(x.globalPosition),
              onLongPressEnd: (_) => _ouvert?.currentState?.leve(),
              child: widget.child,
            ),
          ),
        );
}

class _Eventail extends StatefulWidget {
  const _Eventail(this.l, this.place, {super.key, required this.ferme});
  final List<_Choix> l;
  final Rect place;
  final VoidCallback ferme;
  @override
  State<_Eventail> createState() => _EventailState();
}

class _EventailState extends State<_Eventail> with SingleTickerProviderStateMixin {
  late final _la = AnimationController(vsync: this, duration: t3)..forward();
  late final _cles = [for (final _ in widget.l) GlobalKey()];
  int? _vise;

  @override
  void dispose() {
    _la.dispose();
    super.dispose();
  }

  void vise(Offset o) {
    final i = _cles.indexWhere((k) {
      final b = k.currentContext?.findRenderObject() as RenderBox?;
      return b != null && (b.localToGlobal(Offset.zero) & b.size).contains(o);
    });
    if ((i < 0 ? null : i) == _vise) return;
    if (i >= 0) HapticFeedback.selectionClick();
    setState(() => _vise = i < 0 ? null : i);
  }

  void leve() {
    if (_vise case final i?) _prend(widget.l[i].$4);
  }

  void _prend(VoidCallback f) {
    widget.ferme();
    f();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), a = _la, t = MediaQuery.sizeOf(context), n = widget.l.length;
    final calme = MediaQuery.disableAnimationsOf(context);
    return AnimatedBuilder(
      animation: a,
      builder: (_, _) => BlockSemantics(
        child: Stack(
          children: [
            Positioned.fill(
              child: Semantics(
                button: true,
                label: 'Fermer',
                child: GestureDetector(
                  onTap: widget.ferme,
                  child: BackdropFilter(
                    filter: ImageFilter.blur(sigmaX: 12 * a.value, sigmaY: 12 * a.value),
                    child: ColoredBox(color: c.voile.withValues(alpha: .14 * a.value)),
                  ),
                ),
              ),
            ),
            Positioned(
              left: 12,
              right: t.width - widget.place.right,
              bottom: t.height - widget.place.top + 10,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.end,
                spacing: 10,
                children: [
                  for (final (i, x) in widget.l.indexed)
                    () {
                      // Du plus près du doigt au plus loin.
                      final p = vite.transform(Interval((n - 1 - i) * .12, 1).transform(a.value));
                      return Opacity(
                        opacity: p,
                        child: Transform.translate(
                          offset: Offset(0, calme ? 0 : 26 * (1 - p)),
                          child: _bouton(c, i, x),
                        ),
                      );
                    }(),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _bouton(Couleurs c, int i, _Choix x) {
    final (icone, nom, detail, fait) = x;
    return Touche(
      key: _cles[i],
      nom: detail.isEmpty ? nom : '$nom. $detail',
      onTap: () => _prend(fait),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 10,
        children: [
          Flexible(
            child: Container(
              padding: const EdgeInsets.fromLTRB(15, 8, 15, 9),
              decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(19)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(nom, style: style(16, 600, c.encre).copyWith(height: 1.25)),
                  if (detail.isNotEmpty) Text(detail, style: style(13.5, 400, c.gris).copyWith(height: 1.25)),
                ],
              ),
            ),
          ),
          AnimatedScale(
            scale: _vise == i ? 1.14 : 1,
            duration: t2,
            curve: vite,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Container(
                  width: 50,
                  height: 50,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: c.action, shape: BoxShape.circle),
                  child: Ic('paper-plane-right!', taille: 23, couleur: c.sur),
                ),
                Positioned(
                  right: -3,
                  top: -3,
                  child: Container(
                    width: 23,
                    height: 23,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: c.carte, shape: BoxShape.circle),
                    child: Ic(icone, taille: 15, couleur: c.action),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
