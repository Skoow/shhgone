import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import 'moments.dart';
import 'signalement.dart';

/// Les Moments publics en cours de [p], cherchés à l'ouverture de sa fiche ; rien tant qu'aucun n'est arrivé.
class MomentsPublics extends StatefulWidget {
  const MomentsPublics(this.p, {super.key});
  final Personne p;

  @override
  State<MomentsPublics> createState() => _MomentsPublicsState();
}

class _MomentsPublicsState extends State<MomentsPublics> {
  @override
  void initState() {
    super.initState();
    final s = Donnees.lis(context);
    if (!s.sait(Fonction.momentsPublics)) return;
    WidgetsBinding.instance.addPostFrameCallback((_) => s.chercheMoments(widget.p.id));
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), n = s.maintenant;
    if (!s.sait(Fonction.momentsPublics)) return const SizedBox();
    final l = [...s.momentsPublics(widget.p.id).where((m) => m.fin.isAfter(n))];
    if (l.isEmpty) return const SizedBox();
    Widget un(int i) => _Tuile(l[i], i + 1, onTap: () => regardePublics(context, widget.p, l, i));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Titre('Moments publics', marge: EdgeInsets.fromLTRB(0, 14, 0, 8)),
        SizedBox(
          height: MediaQuery.sizeOf(context).width <= 350
              ? 150
              : l.length == 1
              ? 220
              : 190,
          child: l.length < 3
              ? Row(spacing: 8, children: [for (var i = 0; i < l.length; i++) Expanded(child: un(i))])
              : LayoutBuilder(
                  builder: (_, b) => ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: l.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 8),
                    itemBuilder: (_, i) => SizedBox(width: b.maxWidth * .4, child: un(i)),
                  ),
                ),
        ),
        const SizedBox(height: 14),
      ],
    );
  }
}

class _Tuile extends StatelessWidget {
  const _Tuile(this.m, this.rang, {required this.onTap});
  final Moment m;
  final int rang;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Touche(
    nom: 'Moment $rang',
    onTap: onTap,
    child: ClipRRect(
      borderRadius: BorderRadius.circular(22),
      child: Stack(
        fit: StackFit.expand,
        children: [
          Image.memory(m.image!, fit: BoxFit.cover, cacheHeight: 660, excludeFromSemantics: true),
          Align(
            alignment: Alignment.bottomCenter,
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(13, 30, 13, 12),
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Color(0x00000000), Color(0xAA000000)],
                ),
              ),
              child: Text.rich(
                TextSpan(
                  children: [
                    if (m.legende.isNotEmpty) TextSpan(text: '${m.legende}\n', style: const TextStyle(fontSize: 15.5)),
                    TextSpan(text: ilYa(m.heure, Donnees.lis(context).maintenant)),
                  ],
                ),
                style: style(13, 600, const Color(0xFFFFFFFF)).copyWith(height: 1.3),
              ),
            ),
          ),
        ],
      ),
    ),
  );
}

/// Rend le motif une fois le Moment signalé. Déjà lisible par Shhgone, il est le seul à partir, avec ce motif.
Future<int?> signaleMoment(BuildContext context, Personne p, Moment m) async {
  if (Donnees.lis(context).peutSignaler) {
    return feuille<int>(context, titre: 'Signaler ce Moment', contenu: (_) => _Motifs(p, m));
  }
  await signalementsEnPause(context, p);
  return null;
}

class _Motifs extends StatefulWidget {
  const _Motifs(this.p, this.m);
  final Personne p;
  final Moment m;
  @override
  State<_Motifs> createState() => _MotifsState();
}

class _MotifsState extends State<_Motifs> {
  int? _motif;
  var _part = false;

  Future<void> _signale() async {
    final s = Donnees.lis(context), nav = Navigator.of(context), motif = _motif!;
    setState(() => _part = true);
    final fait = await s.signaleMoment(widget.p.id, widget.m.id, motif);
    if (!mounted) return;
    if (fait) return nav.pop(motif);
    setState(() => _part = false);
    if (s.peutSignaler) return dit(context, 'Moment non signalé, à refaire', icone: 'x-circle');
    nav.pop();
    await signalementsEnPause(nav.context, widget.p);
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      aide(context, "Shhgone reçoit ce Moment et le motif. ${widget.p.nom} ne sait pas qui l'a signalé."),
      const SizedBox(height: 6),
      for (final MapEntry(:key, :value) in Moment.motifs.entries)
        LigneMotif(value, choisi: key == _motif, onTap: () => setState(() => _motif = key)),
      const SizedBox(height: 14),
      Gros('Signaler', onTap: _motif == null || _part ? null : _signale),
    ],
  );
}

/// Après un signalement qui concerne un enfant.
Future<void> momentSignale(BuildContext context) => feuille(
  context,
  titre: 'Signalement envoyé',
  contenu: (f) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      aide(f, 'Examiné en priorité. Ce Moment ne vous sera plus montré.'),
      const Recours('En cas de danger immédiat', ['Police\u202F: 17', 'Enfance en danger\u202F: 119']),
      Gros('Terminé', onTap: () => Navigator.of(f).pop()),
    ],
  ),
);

Future<void> conteste(BuildContext context, Moment m) =>
    feuille(context, titre: 'Contester', contenu: (_) => _Contester(m));

class _Contester extends StatefulWidget {
  const _Contester(this.m);
  final Moment m;
  @override
  State<_Contester> createState() => _ContesterState();
}

class _ContesterState extends State<_Contester> {
  final _texte = TextEditingController();
  var _part = false;

  @override
  void dispose() {
    _texte.dispose();
    super.dispose();
  }

  Future<void> _envoie() async {
    final nav = Navigator.of(context);
    setState(() => _part = true);
    final fait = await Donnees.lis(context).contesteMoment(widget.m.id, _texte.text.trim());
    if (!mounted) return;
    setState(() => _part = false);
    dit(
      context,
      fait ? 'Contestation envoyée' : 'Contestation non envoyée, à refaire',
      icone: fait ? 'check' : 'x-circle',
    );
    if (fait) nav.pop();
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    spacing: 14,
    children: [
      aide(
        context,
        'Décrivez les faits. Une personne de notre équipe examinera la demande. Une seule contestation possible.',
      ),
      Case(
        child: Champ(
          texte: _texte,
          indice: 'Votre explication',
          lignes: 4,
          max: 1000,
          onChanged: (_) => setState(() {}),
        ),
      ),
      Gros('Envoyer', onTap: _part || _texte.text.trim().isEmpty ? null : _envoie),
    ],
  );
}
