import 'dart:ui';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/champ.dart';
import '../commun/choix.dart';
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
            titre: 'Question à ${d.nom}',
            info: const [
              ('chat-text', "La réponse arrive d'abord,", 'le message attend'),
              ('check', 'Acceptée,', 'le message part'),
            ],
            contenu: (f) => _Question(a, onEnvoie: (q) => a.envoie(a.prends(), question: q)),
          ),
        ),
  ];
}

Future<void> _plusTard(BuildContext context, Attente a) {
  final n = Donnees.lis(context).maintenant;
  void part(DateTime q) => a.envoie(a.prends(), quand: q);
  return feuille(
    context,
    titre: 'Envoyer plus tard',
    contenu: (f) {
      final c = Th.of(f);
      Widget tuile(String icone, String jour, DateTime q) => Expanded(
        child: Touche(
          nom: '$jour à ${hm(q)}',
          onTap: () {
            Navigator.of(f).pop();
            part(q);
          },
          child: Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Ic(icone, taille: 28, couleur: c.action),
                const SizedBox(height: 12),
                Text(jour, style: style(15, 400, c.gris).copyWith(height: 1.35)),
                FittedBox(child: Text('${q.hour}:00', style: style(27, 640, c.encre, -.5).copyWith(height: 1.1))),
              ],
            ),
          ),
        ),
      );
      return Column(
        spacing: 10,
        children: [
          Row(
            spacing: 10,
            children: [
              if (n.hour < 20) tuile('sun-horizon', 'Ce soir', DateTime(n.year, n.month, n.day, 20)),
              tuile('sun', 'Demain', DateTime(n.year, n.month, n.day + 1, 9)),
            ],
          ),
          Container(
            decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
            clipBehavior: Clip.antiAlias,
            child: Ligne(
              'calendar-dots',
              'Personnaliser',
              onTap: () {
                Navigator.of(f).pop();
                feuille<void>(
                  context,
                  titre: 'Jour et heure',
                  contenu: (_) => _JourHeure(n, onEnvoie: part),
                );
              },
            ),
          ),
        ],
      );
    },
  );
}

/// Un jour parmi les trente à venir, et l'heure ; le bouton redit les deux.
class _JourHeure extends StatefulWidget {
  const _JourHeure(this.maintenant, {required this.onEnvoie});
  final DateTime maintenant;
  final ValueChanged<DateTime> onEnvoie;
  @override
  State<_JourHeure> createState() => _JourHeureState();
}

class _JourHeureState extends State<_JourHeure> {
  final _heure = TextEditingController(text: '09:00');
  var _jour = 1;

  @override
  void dispose() {
    _heure.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), n = widget.maintenant, h = lisHeure(_heure.text);
    DateTime le(int j, [int minutes = 0]) => DateTime(n.year, n.month, n.day + j, minutes ~/ 60, minutes % 60);
    final q = h == null ? null : le(_jour, h), passee = q != null && !q.isAfter(n);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          clipBehavior: Clip.none,
          child: Row(
            spacing: 8,
            children: [
              for (var j = 0; j < 30; j++)
                Touche(
                  nom: '${jourSemaine(le(j))} ${le(j).day} ${mois(le(j))}',
                  choisi: j == _jour,
                  onTap: () => setState(() => _jour = j),
                  child: _Jour(
                    haut: const ['Auj.', 'Demain'].elementAtOrNull(j) ?? jourCourt(le(j)).toLowerCase(),
                    le: le(j),
                    choisi: j == _jour,
                  ),
                ),
            ],
          ),
        ),
        Container(
          margin: const EdgeInsets.only(top: 12, bottom: 14),
          padding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(22)),
          child: Row(
            children: [
              Expanded(child: Text('Heure', style: style(17, 400, c.encre))),
              Container(
                width: 104,
                constraints: const BoxConstraints(minHeight: 46),
                padding: const EdgeInsets.symmetric(horizontal: 14),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: c.action.withValues(alpha: .1),
                  borderRadius: BorderRadius.circular(15),
                ),
                child: Champ(
                  texte: _heure,
                  indice: '00:00',
                  nom: 'Heure',
                  clavier: TextInputType.datetime,
                  max: 5,
                  taille: 22,
                  graisse: 640,
                  onChanged: (_) => setState(() {}),
                ),
              ),
            ],
          ),
        ),
        Gros(
          passee
              ? 'Heure passée'
              : q == null
              ? 'Envoyer'
              : 'Envoyer ${moment(q, n)}',
          onTap: q == null || passee
              ? null
              : () {
                  Navigator.of(context).pop();
                  widget.onEnvoie(q);
                },
        ),
      ],
    );
  }
}

class _Jour extends StatelessWidget {
  const _Jour({required this.haut, required this.le, required this.choisi});
  final String haut;
  final DateTime le;
  final bool choisi;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), petit = style(13, 400, choisi ? c.sur : c.gris).copyWith(height: 1.3);
    return AnimatedContainer(
      duration: t2,
      width: 64,
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: BoxDecoration(color: choisi ? c.action : c.carte, borderRadius: BorderRadius.circular(20)),
      child: Column(
        children: [
          FittedBox(child: Text(haut, style: petit)),
          Text('${le.day}', style: style(22, 640, choisi ? c.sur : c.encre).copyWith(height: 1.25)),
          FittedBox(child: Text(moisCourt(le), style: petit)),
        ],
      ),
    );
  }
}

const _questions = [
  "Où s'est-on rencontrés\u202F?",
  'Qui nous a présentés\u202F?',
  "Où s'est-on vus la dernière fois\u202F?",
];

/// La personne n'est pas vérifiée : elle répond d'abord à une question, que je juge.
class _Question extends StatefulWidget {
  const _Question(this.a, {required this.onEnvoie});
  final Attente a;
  final ValueChanged<String> onEnvoie;
  @override
  State<_Question> createState() => _QuestionState();
}

class _QuestionState extends State<_Question> {
  final _texte = TextEditingController(), _foyer = FocusNode();
  int? _choisie;
  var _perso = false;

  @override
  void dispose() {
    _texte.dispose();
    _foyer.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), texte = widget.a.texte;
    final q = _perso
        ? _texte.text.trim()
        : _choisie == null
        ? ''
        : _questions[_choisie!];
    void envoie() {
      Navigator.of(context).pop();
      widget.onEnvoie(q);
    }

    Widget ligne(Widget child) => Container(
      constraints: const BoxConstraints(minHeight: 52),
      padding: const EdgeInsets.fromLTRB(18, 6, 14, 6),
      child: child,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Center(
          child: Container(
            padding: const EdgeInsets.fromLTRB(12, 8, 15, 8),
            decoration: BoxDecoration(
              color: c.envoyee,
              borderRadius: BorderRadius.circular(19).copyWith(bottomRight: const Radius.circular(6)),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 7,
              children: [
                Ic('lock-simple!', taille: 18, couleur: c.surEnvoyee),
                if (texte == null) Ic('microphone', taille: 18, couleur: c.surEnvoyee),
                Flexible(
                  child: Text.rich(
                    avecEmojis(fine(texte ?? 'Vocal'), taille: 16),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: style(16, 400, c.surEnvoyee).copyWith(height: 1.3),
                  ),
                ),
              ],
            ),
          ),
        ),
        Container(
          margin: const EdgeInsets.symmetric(vertical: 14),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
          clipBehavior: Clip.antiAlias,
          child: Lignes(gauche: 18, [
            for (final (i, t) in _questions.indexed)
              Touche(
                choisi: !_perso && i == _choisie,
                retrait: .985,
                onTap: () => setState(() {
                  _choisie = i;
                  _perso = false;
                }),
                child: ligne(
                  Row(
                    spacing: 12,
                    children: [
                      Expanded(child: Text(t, style: style(16.5, 500, c.encre))),
                      Rad(!_perso && i == _choisie),
                    ],
                  ),
                ),
              ),
            if (_perso)
              ligne(
                Row(
                  spacing: 12,
                  children: [
                    Ic('pencil-simple', taille: 21, couleur: c.action),
                    Expanded(
                      child: Champ(
                        texte: _texte,
                        foyer: _foyer,
                        indice: 'Votre question',
                        nom: 'Votre question',
                        max: 80,
                        onChanged: (_) => setState(() {}),
                        onValide: q.isEmpty ? null : (_) => envoie(),
                      ),
                    ),
                  ],
                ),
              )
            else
              Touche(
                retrait: .985,
                onTap: () {
                  setState(() => _perso = true);
                  _foyer.requestFocus();
                },
                child: ligne(
                  Row(
                    spacing: 12,
                    children: [
                      Ic('pencil-simple', taille: 21, couleur: c.action),
                      Expanded(child: Text('Poser ma propre question', style: style(16.5, 600, c.action))),
                    ],
                  ),
                ),
              ),
          ]),
        ),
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
