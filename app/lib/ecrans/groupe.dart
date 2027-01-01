import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/gens.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/segments.dart';
import '../commun/systeme.dart';
import '../commun/tant_que.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'conversation.dart';
import 'demande_mot.dart';
import 'fiche.dart';
import 'signalement.dart';
import 'themes.dart';

/// Quitte après confirmation, et revient à la liste.
Future<void> quitteGroupe(BuildContext context, Discussion d) async {
  final s = Donnees.lis(context);
  final nav = Navigator.of(context), autres = d.membres.where((p) => p.id != s.moi.id).toList();
  final seul = d.admins.length == 1 && d.admins.contains(s.moi.id) && autres.isNotEmpty;
  final oui = await sur(
    context,
    'Quitter ${d.nom}\u202F?',
    "Plus aucun message n'est reçu. Les messages envoyés restent jusqu'à la fin de leur minuteur."
        '${seul ? ' ${autres.first.nom} devient administrateur.' : ''}',
    'Quitter',
  );
  if (!oui) return;
  nav.popUntil((r) => r.isFirst);
  s.quitte(d.id);
}

/// La page d'un groupe. Ce qu'un membre ordinaire ne peut pas faire n'y est pas ; le serveur le refuse aussi.
class EcranGroupe extends StatefulWidget {
  const EcranGroupe(this.id, {super.key});
  final String id;

  @override
  State<EcranGroupe> createState() => _EcranGroupeState();
}

class _EcranGroupeState extends State<EcranGroupe> {
  late final TextEditingController _nom;
  final _foyer = FocusNode();

  @override
  void initState() {
    super.initState();
    _nom = TextEditingController(text: Donnees.lis(context).discussion(widget.id)!.nom);
    _foyer.addListener(() {
      if (!_foyer.hasFocus) _renomme();
    });
  }

  @override
  void dispose() {
    _nom.dispose();
    _foyer.dispose();
    super.dispose();
  }

  void _renomme() {
    final s = Donnees.lis(context), n = _nom.text.trim(), d = s.discussion(widget.id);
    if (d == null) return;
    n.isEmpty ? _nom.text = d.nom : (n != d.nom ? s.renommeGroupe(d.id, n) : null);
  }

  @override
  Widget build(BuildContext context) => TantQue(discussionLa(widget.id), child: _page(context));

  Widget _page(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), d = s.discussion(widget.id);
    if (d == null) return ColoredBox(color: c.fond);
    final admin = d.admins.contains(s.moi.id);
    Ligne regle(String icone, String nom, String effet, bool oui, VoidCallback f) =>
        Ligne(icone, nom, valeur: effet, coche: oui, tenue: !admin, onTap: admin ? f : null);
    return PageTitre(
      titre: d.canal ? 'Canal' : 'Groupe',
      retour: true,
      onglets: false,
      enfants: [
        Container(
          margin: const EdgeInsets.fromLTRB(16, 12, 16, 14),
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 22),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(34)),
          child: Column(
            children: [
              AvatarDiscussion(d, moi: s.moi.id, taille: 84),
              const SizedBox(height: 10),
              if (admin)
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const SizedBox(width: 44),
                    Flexible(
                      child: IntrinsicWidth(
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(minHeight: 44, minWidth: 60),
                          child: Center(
                            child: Champ(
                              texte: _nom,
                              foyer: _foyer,
                              indice: 'Nom du groupe',
                              nom: 'Nom du groupe',
                              taille: 24,
                              graisse: 600,
                              max: 40,
                              centre: true,
                              onValide: (_) => _foyer.unfocus(),
                            ),
                          ),
                        ),
                      ),
                    ),
                    Touche(
                      nom: 'Renommer',
                      onTap: _foyer.requestFocus,
                      child: SizedBox.square(
                        dimension: 44,
                        child: Center(child: Ic('pencil-simple', taille: 18, couleur: c.gris)),
                      ),
                    ),
                  ],
                )
              else
                Text(d.nom, textAlign: TextAlign.center, style: style(24, 600, c.encre)),
              Text(
                '${d.membres.length} membre${d.membres.length > 1 ? 's' : ''}'
                '${d.finDans == null ? '' : ', encore ${rebours(d.finDans!)}'}',
                style: style(15, 400, c.gris),
              ),
              const SizedBox(height: 18),
              Trio([
                ('plus', 'Inviter', admin || d.membresInvitent ? () => _invite(context, d) : null),
                if (admin && s.sait(Fonction.lienGroupe)) ('link', 'Lien', () => _lien(context, d)),
                ('sign-out', 'Quitter', () => quitteGroupe(context, d)),
              ]),
            ],
          ),
        ),
        if (admin && d.entrees.isNotEmpty)
          Groupe([
            Ligne(
              'demande',
              "Demandes d'entrée",
              droite: Row(
                spacing: 10,
                children: [
                  Nombre(d.entrees.length, haut: 22, corps: 13),
                  Ic('caret-right', taille: 17, couleur: c.gris),
                ],
              ),
              onTap: () => va<void>(context, (_) => EcranEntrees(d.id)),
            ),
          ]),
        const SizedBox(height: 7),
        Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: ChoixDuree(d, enPage: true)),
        const SizedBox(height: 7),
        Groupe([
          if (s.sait(Fonction.notifications))
            Ligne('bell', 'Notifications', valeur: notifDe(d, s.reglages), onTap: () => choisisNotif(context, d)),
          Ligne('palette', 'Thème', valeur: d.nomTheme, onTap: () => choisisTheme(context, d)),
        ]),
        if (lignesEpingles(context, d) case final l when l.isNotEmpty) Groupe(l),
        Groupe(titre: admin ? 'Pour tout le ${d.canal ? 'canal' : 'groupe'}' : 'Choisi par les administrateurs', [
          Ligne(
            'timer',
            'Durée proposée aux membres',
            valeur: durees.where((x) => x.$2 == d.dureeProposee).firstOrNull?.$1 ?? rebours(d.dureeProposee),
            tenue: !admin,
            onTap: !admin
                ? null
                : () => feuille<void>(
                    context,
                    titre: 'Durée proposée aux membres',
                    contenu: (_) => ListeChoix(
                      valeurs: [for (final (n, _) in durees) n],
                      choisi: durees.indexWhere((x) => x.$2 == d.dureeProposee),
                      onChoix: (i) => s.proposeDuree(d.id, durees[i].$2),
                    ),
                  ),
          ),
          regle(
            'demande',
            'Invitations par les membres',
            d.membresInvitent ? 'Chaque membre peut inviter' : 'Les administrateurs seulement',
            d.membresInvitent,
            () => s.regleGroupe(d.id, membresInvitent: !d.membresInvitent),
          ),
          regle(
            'check',
            'Accepter chaque arrivée',
            d.accord ? 'Un administrateur accepte chaque invité' : 'Un invité entre aussitôt',
            d.accord,
            () => s.regleGroupe(d.id, accord: !d.accord),
          ),
        ]),
        Groupe(titre: 'Membres', filet: 76, [
          for (final p in d.membres)
            // Dans un canal, un membre ne voit que les administrateurs ; la source ne lui donne pas les autres noms.
            if (!d.canal || admin || p.id == s.moi.id || d.admins.contains(p.id))
              _Membre(
                p,
                nom: p.id == s.moi.id ? 'Vous' : p.nom,
                sous: d.admins.contains(p.id) ? 'Administrateur' : null,
                onTap: p.id == s.moi.id ? null : () => _membre(context, d.id, p),
              ),
          for (final p in d.invites) _Membre(p, nom: p.nom, sous: 'Invitation envoyée'),
        ]),
      ],
    );
  }
}

/// Qui demande à entrer, par le lien ou parce qu'un membre l'a proposé.
class EcranEntrees extends StatelessWidget {
  const EcranEntrees(this.id, {super.key});
  final String id;

  @override
  Widget build(BuildContext context) => TantQue(discussionLa(id), child: _page(context));

  Widget _page(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), d = s.discussion(id), l = d?.entrees ?? const [];
    return PageTitre(
      titre: 'Demandes',
      retour: true,
      onglets: false,
      enfants: [
        if (d != null && l.isNotEmpty) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 6, 32, 0),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 44),
              child: Row(
                children: [
                  Expanded(child: Text(d.nom, style: style(14, 500, c.gris, .11))),
                  if (l.length > 1)
                    Touche(
                      onTap: () {
                        for (final e in l) {
                          s.repondsEntree(id, e, accepte: true);
                        }
                      },
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        child: Text('Tout accepter', style: style(14, 600, c.action)),
                      ),
                    ),
                ],
              ),
            ),
          ),
          Groupe([for (final e in l) _Entree(id, e)]),
        ] else if (d != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 90, 32, 0),
            child: Column(
              spacing: 8,
              children: [
                Duo('demande', taille: 54, couleur: c.action),
                Text('Aucune demande', style: style(18, 650, c.encre)),
                Text(
                  'Les personnes qui ouvrent le lien arrivent ici.',
                  textAlign: TextAlign.center,
                  style: style(15.5, 400, c.gris),
                ),
                const SizedBox(height: 8),
                if (s.sait(Fonction.lienGroupe)) Gros('Partager le lien', onTap: () => _lien(context, d)),
              ],
            ),
          ),
      ],
    );
  }
}

/// Une demande d'entrée : accepter à gauche, refuser à droite.
class _Entree extends StatelessWidget {
  const _Entree(this.groupe, this.e);
  final String groupe;
  final Demande e;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context), c = Th.of(context), p = e.personne;
    final mot = e.parLien == null ? e.mot : 'Par « ${e.parLien} »';
    Widget rond(String icone, String nom, bool oui) => Touche(
      nom: '$nom ${p.nom}',
      onTap: () => s.repondsEntree(groupe, e, accepte: oui),
      retrait: .92,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Container(
          width: 40,
          height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: oui ? c.action : c.creux, shape: BoxShape.circle),
          child: Ic(icone, taille: 19, couleur: oui ? c.sur : c.encre),
        ),
      ),
    );
    return Container(
      constraints: const BoxConstraints(minHeight: 72),
      padding: const EdgeInsets.fromLTRB(16, 10, 12, 10),
      child: Reponses(
        avatar: Avatar(p, taille: 46),
        texte: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text.rich(
              TextSpan(
                children: [
                  TextSpan(text: p.nom, style: style(16, 600, c.encre)),
                  if (p.compte.isNotEmpty) TextSpan(text: '  @${p.compte}', style: style(13.5, 400, c.gris)),
                ],
              ),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
            if (mot.isNotEmpty) Text(mot, maxLines: 3, overflow: TextOverflow.ellipsis, style: style(15, 400, c.gris)),
          ],
        ),
        choix: [rond('check', 'Accepter', true), rond('x', 'Refuser', false)],
      ),
    );
  }
}

class _Membre extends StatelessWidget {
  const _Membre(this.p, {required this.nom, this.sous, this.onTap});
  final Personne p;
  final String nom;
  final String? sous;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      onTap: onTap,
      retrait: .985,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 9, 16, 9),
        child: Row(
          spacing: 13,
          children: [
            Avatar(p, taille: 46),
            Expanded(child: Text(nom, style: style(16, 500, c.encre))),
            if (sous != null)
              Flexible(
                child: Entier(sous!, cale: Alignment.centerRight, style: style(15, 400, c.gris)),
              ),
            if (onTap != null) Ic('caret-right', taille: 17, couleur: c.gris),
          ],
        ),
      ),
    );
  }
}

Future<void> _membre(BuildContext context, String groupe, Personne p) {
  final s = Donnees.lis(context);
  return feuille(
    context,
    contenu: (f) {
      final d = Donnees.of(f).discussion(groupe);
      if (d == null) return const SizedBox();
      final c = Th.of(f), nav = Navigator.of(f);
      final contact = s.contacts.any((x) => x.id == p.id), chef = d.admins.contains(p.id);
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(child: Avatar(p, taille: 78)),
          const SizedBox(height: 10),
          Text(p.nom, textAlign: TextAlign.center, style: style(24, 600, c.encre, -.3)),
          Text('@${p.compte}', textAlign: TextAlign.center, style: style(14.5, 400, c.gris)),
          const SizedBox(height: 10),
          if (contact || s.sait(Fonction.horsContacts))
            Geste(
              'Envoyer un message',
              onTap: () {
                if (!s.commence(p.id)) return;
                nav.popUntil((r) => r.isFirst);
                ouvreDiscussion(context, p.id);
              },
            ),
          if (!contact)
            Geste(
              s.demandee(p.id) ? 'Demande envoyée' : 'Ajouter à mes contacts',
              onTap: s.demandee(p.id)
                  ? null
                  : () {
                      nav.pop();
                      demandeA(context, p);
                    },
            ),
          if (d.admins.contains(s.moi.id)) ...[
            Geste(
              chef ? "Retirer le rôle d'administrateur" : 'Nommer administrateur',
              onTap: () {
                nav.pop();
                s.administre(groupe, p.id, !chef);
              },
            ),
            Geste(
              'Supprimer du groupe',
              danger: true,
              onTap: () {
                nav.pop();
                s.retire(groupe, p.id);
              },
            ),
          ],
          if (s.sait(Fonction.signalement))
            Geste(
              'Signaler',
              danger: true,
              onTap: () {
                nav.pop();
                signale(context, p);
              },
            ),
        ],
      );
    },
  );
}

Future<void> _invite(BuildContext context, Discussion d) {
  final s = Donnees.lis(context), choisis = <String>{};
  final l = [
    for (final p in s.visibles)
      if (![...d.membres, ...d.invites].any((m) => m.id == p.id)) p,
  ];
  return feuille(
    context,
    titre: 'Inviter',
    contenu: (f) => l.isEmpty
        ? Text('Tous les contacts sont déjà membres.', style: style(15.5, 400, Th.of(f).gris))
        : StatefulBuilder(
            builder: (_, refais) => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Gens(
                  [for (final p in l) (id: p.id, nom: p.nom, image: Avatar(p, taille: Gens.image, bouclier: false))],
                  choisis: choisis,
                  onTouche: (id) => refais(() => choisis.remove(id) || choisis.add(id)),
                ),
                const SizedBox(height: 18),
                Gros(
                  'Inviter',
                  onTap: choisis.isEmpty
                      ? null
                      : () {
                          s.invite(d.id, choisis);
                          Navigator.of(f).pop();
                        },
                ),
              ],
            ),
          ),
  );
}

Future<void> _lien(BuildContext context, Discussion d) => feuille(
  context,
  titre: 'Lien du ${d.canal ? 'canal' : 'groupe'}',
  info: const [
    ('demande', 'Chaque entrée', 'est acceptée par un administrateur'),
    ('shield-check', 'Anti-robot', 'avant chaque demande'),
    ('users', '100 demandes au plus', 'attendent à la fois'),
    ('pencil-simple', "Le nom d'un lien", "n'est visible que par vous"),
  ],
  contenu: (_) => _Lien(d, context),
);

/// Ôtés de l'écran, le temps de pouvoir annuler, même la feuille fermée puis rouverte.
final _otes = ValueNotifier(<String, Timer>{});
void _remet(String lien) => _otes.value = {..._otes.value}..remove(lien);

List<LienGroupe> _gardes(Source s, String groupe) => [
  for (final l in s.liensGroupe(groupe))
    if (!_otes.value.containsKey(l.lien)) l,
];

void _liensCrees(BuildContext page, Discussion d) =>
    feuille<void>(page, titre: 'Liens créés', contenu: (_) => _LiensCrees(d, page));

/// Créer un lien ; ceux qui servent encore ont leur feuille.
class _Lien extends StatefulWidget {
  const _Lien(this.d, this.page);
  final Discussion d;

  /// Ce qui est sous la feuille, pour en ouvrir une autre à sa place.
  final BuildContext page;
  @override
  State<_Lien> createState() => _LienState();
}

class _LienState extends State<_Lien> {
  static const _durees = [Duration(days: 7), Duration(days: 30)];
  var _rang = 0, _unique = true, _attend = false;

  void _voit() {
    Navigator.of(context).pop();
    _liensCrees(widget.page, widget.d);
  }

  Future<void> _cree() async {
    setState(() => _attend = true);
    final s = Donnees.lis(context);
    final rangs = [for (final l in s.liensGroupe(widget.d.id)) int.tryParse(l.nom.replaceFirst('Lien ', '')) ?? 0];
    final lien = await s.creeLien(
      widget.d.id,
      _durees[_unique ? 0 : _rang],
      unique: _unique,
      nom: 'Lien ${rangs.fold(0, max) + 1}',
    );
    if (!mounted) return;
    if (lien != null) return _voit();
    setState(() => _attend = false);
    dit(context, 'Lien non créé, à refaire', icone: 'x-circle');
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), n = s.liensMax;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Segments(
          const ['Une personne', 'Plusieurs'],
          choisi: _unique ? 0 : 1,
          onChoix: (i) => setState(() => _unique = i == 0),
        ),
        const SizedBox(height: 10),
        // Sa place reste la même d'un choix à l'autre.
        IndexedStack(
          index: _unique ? 0 : 1,
          sizing: StackFit.passthrough,
          children: [
            Container(
              constraints: const BoxConstraints(minHeight: 48),
              padding: const EdgeInsets.symmetric(horizontal: 16),
              alignment: Alignment.center,
              decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(24)),
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Row(
                  spacing: 10,
                  children: [
                    Text('Une seule utilisation', style: style(15.5, 550, c.encre)),
                    Container(width: 1.5, height: 16, color: c.encre.withValues(alpha: .3)),
                    Text('7 jours', style: style(15.5, 550, c.encre)),
                  ],
                ),
              ),
            ),
            Segments(const ['7 jours', '1 mois'], choisi: _rang, onChoix: (i) => setState(() => _rang = i)),
          ],
        ),
        const SizedBox(height: 12),
        s.liensGroupe(widget.d.id).length < n
            ? Gros('Créer le lien', onTap: _attend ? null : _cree)
            : Gros('$n lien${n > 1 ? 's' : ''} au plus', onTap: null),
        ValueListenableBuilder(
          valueListenable: _otes,
          builder: (_, _, _) => switch (_gardes(s, widget.d.id).length) {
            0 => const SizedBox.shrink(),
            final combien => Padding(
              padding: const EdgeInsets.only(top: 5),
              child: Groupe(marge: 0, [Ligne('link', 'Liens créés', nombre: '$combien', onTap: _voit)]),
            ),
          },
        ),
      ],
    );
  }
}

/// Les liens qui servent encore, rangés par sorte ; après le dernier, on revient à la création.
class _LiensCrees extends StatelessWidget {
  const _LiensCrees(this.d, this.page);
  final Discussion d;
  final BuildContext page;

  void _nouveau(BuildContext context) {
    final sous = page;
    Navigator.of(context).pop();
    _lien(sous, d);
  }

  void _supprime(BuildContext context, LienGroupe l) {
    final s = Donnees.lis(context), sous = page;
    _otes.value = {
      ..._otes.value,
      l.lien: Timer(const Duration(seconds: 5), () async {
        final oui = await s.supprimeLien(d.id, l.lien);
        _remet(l.lien);
        if (!oui && sous.mounted) dit(sous, 'Lien non supprimé, à refaire', icone: 'x-circle');
      }),
    };
    dit(
      context,
      'Lien supprimé',
      icone: 'trash',
      annule: () {
        _otes.value[l.lien]?.cancel();
        _remet(l.lien);
      },
    );
    if (_gardes(s, d.id).isEmpty) _nouveau(context);
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), haut = MediaQuery.sizeOf(context).height * .52;
    return ValueListenableBuilder(
      valueListenable: _otes,
      builder: (_, _, _) {
        final l = _gardes(s, d.id);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ConstrainedBox(
              constraints: BoxConstraints(maxHeight: min(haut, 430)),
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final (t, unique) in const [('Une personne', true), ('Plusieurs', false)])
                      if (l.where((x) => x.unique == unique).toList() case final m when m.isNotEmpty)
                        Groupe(titre: t, marge: 0, filet: 16, [
                          for (final x in m)
                            _UnLien(x, key: ValueKey(x.lien), groupe: d.id, onSupprime: () => _supprime(context, x)),
                        ]),
                    if (l.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 24),
                        child: Text(
                          'Aucun lien',
                          textAlign: TextAlign.center,
                          style: style(16, 400, Th.of(context).gris),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            Gros('Nouveau lien', icone: 'plus', genre: Genre.doux, onTap: () => _nouveau(context)),
          ],
        );
      },
    );
  }
}

class _UnLien extends StatefulWidget {
  const _UnLien(this.l, {super.key, required this.groupe, required this.onSupprime});
  final LienGroupe l;
  final String groupe;
  final VoidCallback onSupprime;

  @override
  State<_UnLien> createState() => _UnLienState();
}

class _UnLienState extends State<_UnLien> {
  late final _nom = TextEditingController(text: widget.l.nom);
  late final _foyer = FocusNode()..addListener(_garde);
  late Source _s;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _s = Donnees.lis(context);
  }

  @override
  void didUpdateWidget(_UnLien o) {
    super.didUpdateWidget(o);
    if (!_foyer.hasFocus && o.l.nom != widget.l.nom) _nom.text = widget.l.nom;
  }

  /// Le nom se garde en quittant le champ, ou la feuille.
  Future<void> _garde() async {
    final n = _nom.text.trim();
    if (_foyer.hasFocus || n == widget.l.nom) return;
    final oui = await _s.nommeLien(widget.groupe, widget.l.lien, n);
    if (oui || !mounted) return;
    _nom.text = widget.l.nom;
    dit(context, 'Nom non gardé, à refaire', icone: 'x-circle');
  }

  @override
  void dispose() {
    final n = _nom.text.trim();
    if (_foyer.hasFocus && n != widget.l.nom) {
      scheduleMicrotask(() => _s.nommeLien(widget.groupe, widget.l.lien, n));
    }
    _foyer
      ..removeListener(_garde)
      ..dispose();
    _nom.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), l = widget.l, url = 'https://${l.lien}';
    Widget bouton(String icone, String nom, VoidCallback onTap, {Color? couleur}) => Touche(
      nom: nom,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 4),
        child: Container(
          width: 38,
          height: 38,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: c.creuxGlace, shape: BoxShape.circle),
          child: Ic(icone, taille: 19, couleur: couleur ?? c.action),
        ),
      ),
    );
    void copie() {
      Clipboard.setData(ClipboardData(text: url));
      dit(context, 'Lien copié', icone: 'copy');
    }

    return Container(
      constraints: const BoxConstraints(minHeight: 64),
      padding: const EdgeInsets.fromLTRB(16, 6, 6, 6),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  spacing: 6,
                  children: [
                    Flexible(
                      child: IntrinsicWidth(
                        child: Champ(
                          texte: _nom,
                          foyer: _foyer,
                          indice: 'Lien sans nom',
                          nom: 'Nom du lien',
                          couleurIndice: c.encre,
                          taille: 16,
                          graisse: 600,
                          max: 40,
                        ),
                      ),
                    ),
                    Touche(
                      onTap: _foyer.requestFocus,
                      nom: 'Nommer le lien',
                      child: Ic('pencil-simple', taille: 14, couleur: c.gris),
                    ),
                  ],
                ),
                Entier(
                  'Encore ${rebours(l.fin.difference(Donnees.of(context).maintenant))}',
                  cale: Alignment.centerLeft,
                  style: style(13.5, 400, c.gris),
                ),
              ],
            ),
          ),
          bouton('copy', 'Copier le lien', copie),
          bouton('export', 'Partager le lien', () async {
            final oui = await partage(url);
            if (!oui && context.mounted) dit(context, 'Lien copié', icone: 'copy');
          }),
          bouton('trash', 'Supprimer le lien', widget.onSupprime, couleur: c.danger),
        ],
      ),
    );
  }
}

/// Un lien : le copier, ou l'envoyer par une autre app.
class CaseLien extends StatelessWidget {
  const CaseLien(this.lien, {super.key});

  /// Rien : il arrive.
  final String? lien;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final boite = Container(
      padding: const EdgeInsets.only(left: 16, right: 2),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(18)),
      child: Row(
        children: [
          Expanded(
            child: Text(lien ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: style(15.5, 550, c.encre)),
          ),
          Touche(
            nom: 'Copier le lien',
            onTap: lien == null
                ? null
                : () {
                    Clipboard.setData(ClipboardData(text: 'https://$lien'));
                    dit(context, 'Lien copié', icone: 'copy');
                  },
            child: Padding(
              padding: const EdgeInsets.fromLTRB(8, 7, 5, 7),
              child: Container(
                width: 40,
                height: 40,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: melange(c.encre, c.carte, .09),
                  borderRadius: BorderRadius.circular(13),
                ),
                child: Ic('copy', taille: 22, couleur: c.action),
              ),
            ),
          ),
        ],
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        boite,
        Gros(
          'Partager',
          icone: 'export',
          onTap: lien == null
              ? null
              : () async {
                  final oui = await partage('https://$lien');
                  if (!oui && context.mounted) dit(context, 'Lien copié', icone: 'copy');
                },
        ),
      ],
    );
  }
}

/// Un nouveau groupe : son image se compose avec les personnes choisies.
class EcranNouveauGroupe extends StatefulWidget {
  const EcranNouveauGroupe({super.key, this.avec, this.canal = false});
  final String? avec;
  final bool canal;

  @override
  State<EcranNouveauGroupe> createState() => _EcranNouveauGroupeState();
}

class _EcranNouveauGroupeState extends State<EcranNouveauGroupe> {
  static const _vies = [('Toujours', null), ('1 jour', 1), ('3 jours', 3), ('7 jours', 7), ('30 jours', 30)];
  final _nom = TextEditingController();
  late final _qui = {?widget.avec};
  late final _quoi = widget.canal ? 'canal' : 'groupe';
  late var _cache = widget.canal;
  var _vie = 0, _attend = false;

  @override
  void dispose() {
    _nom.dispose();
    super.dispose();
  }

  Future<void> _cree() async {
    final s = Donnees.lis(context), nav = Navigator.of(context), j = _vies[_vie].$2;
    final cree = widget.canal ? s.creeCanal : s.creeGroupe;
    setState(() => _attend = true);
    final id = await cree(
      _nom.text.trim(),
      _qui,
      vie: j == null ? null : Duration(days: j),
      cacheComptes: _cache,
    );
    if (!mounted) return;
    if (id == null) {
      setState(() => _attend = false);
      return dit(context, '${widget.canal ? 'Canal' : 'Groupe'} non créé', icone: 'x-circle');
    }
    nav.pushReplacement(PageGlisse<void>((_) => EcranConversation(id)));
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context),
        c = Th.of(context),
        pret = _nom.text.trim().isNotEmpty && _qui.isNotEmpty && !_attend;
    return Stack(
      children: [
        PageTitre(
          titre: 'Nouveau $_quoi',
          retour: true,
          fondu: false,
          onglets: false,
          enfants: [
            Center(
              child: _Image([
                for (final q in _qui) s.personne(q)!,
              ], vide: widget.canal ? 'megaphone-simple' : 'users-three'),
            ),
            const SizedBox(height: 8),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 46),
                child: Center(
                  child: Champ(
                    texte: _nom,
                    indice: 'Nom du $_quoi',
                    taille: 24,
                    graisse: 620,
                    max: 40,
                    centre: true,
                    onChanged: (_) => setState(() {}),
                  ),
                ),
              ),
            ),
            const Titre('Qui\u202F?', marge: EdgeInsets.fromLTRB(32, 20, 32, 8)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Gens(
                [
                  for (final p in s.visibles)
                    (id: p.id, nom: p.nom, image: Avatar(p, taille: Gens.image, bouclier: false)),
                ],
                choisis: _qui,
                onTouche: (id) => setState(() => _qui.remove(id) || _qui.add(id)),
              ),
            ),
            const SizedBox(height: 13),
            if (s.sait(Fonction.groupeEphemere) || s.sait(Fonction.comptesCaches))
              Groupe([
                if (s.sait(Fonction.groupeEphemere))
                  Ligne(
                    'hourglass-medium',
                    'Durée du $_quoi',
                    valeur: _vies[_vie].$1,
                    onTap: () => feuille<void>(
                      context,
                      titre: 'Durée du $_quoi',
                      info: const [
                        ('lock-simple', 'Choisie maintenant,', 'elle ne change plus'),
                        ('hourglass-medium', 'À la fin,', "tout s'efface chez tout le monde"),
                      ],
                      contenu: (_) => ListeChoix(
                        valeurs: [for (final (n, _) in _vies) n],
                        choisi: _vie,
                        onChoix: (i) => setState(() => _vie = i),
                      ),
                    ),
                  ),
                if (s.sait(Fonction.comptesCaches))
                  Ligne(
                    'eye-slash',
                    'Cacher les noms de compte',
                    valeur: _cache ? 'Visibles par les administrateurs seulement' : 'Visibles par tous les membres',
                    coche: _cache,
                    onTap: () => setState(() => _cache = !_cache),
                  ),
              ]),
            const SizedBox(height: 80),
          ],
        ),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: Container(
            padding: EdgeInsets.fromLTRB(16, 14, 16, margeBas(context) + 8),
            color: c.fond,
            child: Gros('Créer le $_quoi', onTap: pret ? _cree : null),
          ),
        ),
      ],
    );
  }
}

class _Image extends StatelessWidget {
  const _Image(this.l, {required this.vide});
  final List<Personne> l;
  final String vide;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final (cote, places) = switch (l.length) {
      0 || 1 => (88.0, const [(22.0, 8.0)]),
      2 => (66.0, const [(4.0, 4.0), (62.0, 34.0)]),
      _ => (58.0, const [(4.0, 4.0), (70.0, 4.0), (37.0, 46.0)]),
    };
    return SizedBox(
      width: 132,
      height: 104,
      child: l.isEmpty
          ? Center(
              child: Container(
                width: 88,
                height: 88,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(32)),
                child: Ic(vide, taille: 38, couleur: c.action),
              ),
            )
          : Stack(
              children: [
                for (final (i, (x, y)) in places.indexed)
                  Positioned(
                    left: x - 3,
                    top: y - 3,
                    child: Container(
                      padding: const EdgeInsets.all(3),
                      decoration: BoxDecoration(color: c.fond, borderRadius: BorderRadius.circular(cote * .36 + 3)),
                      child: Avatar(l[i], taille: cote, bouclier: false),
                    ),
                  ),
              ],
            ),
    );
  }
}
