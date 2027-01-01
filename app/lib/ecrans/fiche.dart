import 'package:flutter/widgets.dart';

import '../commun/age.dart';
import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/decompte.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/nom.dart';
import '../commun/page.dart';
import '../commun/plan.dart' show distance;
import '../commun/route.dart';
import '../commun/segments.dart';
import '../commun/tant_que.dart';
import '../modele/carte.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'appel.dart';
import 'carte.dart' show montreMa, recue;
import 'conversation.dart';
import 'groupe.dart';
import 'lieu.dart' show EcranLieu, MiniCarte;
import 'signalement.dart';
import 'theme_deux.dart';
import 'themes.dart';

/// Durées d'effacement proposées, comptées depuis la lecture.
const durees = [
  ('Dès lu', Duration(seconds: 30)),
  ('1 h', Duration(hours: 1)),
  ('1 jour', Duration(days: 1)),
  ('7 jours', Duration(days: 7)),
];

/// La fiche d'une personne, ou la page d'un groupe. [ici] : depuis sa conversation, sans les boutons pour écrire.
/// Rend le message épinglé qu'on y a touché.
Future<String?> ouvreFiche(BuildContext context, Discussion d, {bool ici = true}) => d.groupe
    ? va<String>(context, (_) => EcranGroupe(d.id))
    : feuille<String>(
        context,
        tant: discussionLa(d.id),
        contenu: (_) => d.notes ? const _FicheNotes() : _Fiche(d.id, ici: ici),
      );

/// Ce qui est épinglé, ce qu'il devient et le temps qui reste ; un toucher ramène au message.
List<Ligne> lignesEpingles(BuildContext context, Discussion d) {
  final s = Donnees.of(context);
  return [
    for (final m in s.messages(d.id))
      if (m.epingle case (final par, final fin)?)
        Ligne(
          'push-pin',
          enMots(m.contenu),
          serre: true,
          valeur: s.sait(Fonction.gardeEpingle) && m.contenu is Texte
              ? 'Ensuite, dans ${par == s.moi.id ? 'mes' : 'ses'} notes'
              : 'Épinglé par ${par == s.moi.id ? 'moi' : s.personne(par)?.nom ?? ''}',
          droite: Reste(fin, Message.dureeEpingle),
          onTap: () => Navigator.of(context).pop(m.id),
        ),
  ];
}

Ligne _ligneTheme(BuildContext context, Discussion d) =>
    Ligne('palette', 'Thème', valeur: d.nomTheme, onTap: () => choisisTheme(context, d));

class _FicheNotes extends StatelessWidget {
  const _FicheNotes();

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), d = s.discussion(Discussion.idNotes)!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 4),
        Center(child: Cadre(d, taille: 78)),
        const SizedBox(height: 10),
        Text(d.nom, textAlign: TextAlign.center, style: style(24, 600, c.encre, -.3)),
        const SizedBox(height: 14),
        Groupe(marge: 0, [_ligneTheme(context, d)]),
        Trio(danger: true, fond: c.carte, [
          (
            'trash',
            'Nettoyer',
            () async {
              final nav = Navigator.of(context);
              final oui = await sur(
                context,
                'Nettoyer les notes\u202F?',
                'Toutes les notes sont supprimées.',
                'Nettoyer',
              );
              if (!oui) return;
              s.videDiscussion(d.id);
              nav.pop();
            },
          ),
        ]),
      ],
    );
  }
}

/// Le cadre entier autour d'une photo, bouclier dedans.
class Cadre extends StatelessWidget {
  const Cadre(this.d, {super.key, this.taille = 92});
  final Discussion d;
  final double taille;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(5),
    decoration: BoxDecoration(
      color: Th.of(context).carte,
      borderRadius: BorderRadius.circular(taille * .37),
      border: d.part != null ? null : Border.all(color: Th.of(context).action, width: 2),
    ),
    child: AvatarDiscussion(d, moi: Donnees.of(context).moi.id, taille: taille, bouclierDedans: true),
  );
}

/// Appeler, écrire, appeler en vidéo. [ferme] : la feuille d'où ça part se ferme d'abord.
List<(String, String, VoidCallback?)> joindre(BuildContext context, String id, {bool ferme = false}) {
  final s = Donnees.of(context), d = s.discussion(id);
  final appels = s.sait(Fonction.appels) && (d == null || !horsContacts(s, d));
  VoidCallback puis(void Function(BuildContext) f) => () {
    final nav = Navigator.of(context);
    if (ferme) nav.pop();
    f(ferme ? nav.context : context);
  };
  return [
    if (appels) ('phone!', 'Appeler', puis((x) => appelle(x, id))),
    ('chat-circle-dots!', 'Message', puis((x) => ouvreDiscussion(x, id))),
    if (appels) ('video-camera!', 'Vidéo', puis((x) => appelle(x, id, video: true))),
  ];
}

/// Deux ou trois gestes côte à côte.
class Trio extends StatelessWidget {
  const Trio(this.l, {super.key, this.danger = false, this.fond});
  final List<(String, String, VoidCallback?)> l;
  final bool danger;
  final Color? fond;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), ton = danger ? c.danger : c.action;
    return Row(
      spacing: 8,
      children: [
        for (final (icone, texte, onTap) in l)
          Expanded(
            child: Opacity(
              opacity: onTap == null ? .45 : 1,
              child: Touche(
                nom: texte,
                onTap: onTap,
                child: Container(
                  constraints: const BoxConstraints(minHeight: 71),
                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 12),
                  decoration: BoxDecoration(color: fond ?? c.creux, borderRadius: BorderRadius.circular(20)),
                  child: Column(
                    spacing: 6,
                    children: [
                      Ic(icone, taille: 22, couleur: ton),
                      Text(
                        texte,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: style(13.5, 500, ton).copyWith(height: 1.4),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class EntetePersonne extends StatelessWidget {
  const EntetePersonne(this.d, {super.key, required this.sous});
  final Discussion d;
  final String sous;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Stack(
      alignment: Alignment.topCenter,
      children: [
        Container(
          margin: const EdgeInsets.fromLTRB(16, 18, 16, 8),
          padding: const EdgeInsets.fromLTRB(16, 100, 16, 16),
          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
          child: Column(
            children: [
              Text(d.nom, textAlign: TextAlign.center, style: style(24, 700, c.encre)),
              const SizedBox(height: 2),
              Text(sous, textAlign: TextAlign.center, style: style(14.5, 400, c.gris, .1)),
              const SizedBox(height: 16),
              Trio(joindre(context, d.id)),
            ],
          ),
        ),
        Positioned(top: 2, child: Cadre(d)),
      ],
    );
  }
}

/// Le temps avant que mes messages s'effacent, une fois lus.
class ChoixDuree extends StatelessWidget {
  const ChoixDuree(this.d, {super.key, this.enPage = false});
  final Discussion d;
  final bool enPage;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            if (enPage) const SizedBox(width: 16),
            Flexible(
              child: Text(
                'Effacer mes messages',
                style: enPage ? style(14, 500, c.gris, .11) : style(16, 600, c.encre).copyWith(height: 1.4),
              ),
            ),
            Info(
              onTap: () => feuille<void>(
                context,
                titre: 'Effacer mes messages',
                contenu: (_) => const Idees([
                  ('eye', 'Après lecture,', "le contour de l'heure montre le temps qui reste"),
                  ('clock', 'Jamais ouvert :', 'effacé au bout de 7 jours'),
                  ('hourglass-medium', 'Sablier :', "l'autre téléphone est éteint, il effacera à son retour"),
                ]),
              ),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Segments(
          [for (final (n, _) in durees) n],
          choisi: durees.indexWhere((x) => x.$2 == d.duree),
          onChoix: (i) => s.changeDuree(d.id, durees[i].$2),
        ),
      ],
    );
  }
}

/// Ce contact me montre où il est : ici et dans la discussion, jamais dans la Carte.
class _EnDirect extends StatelessWidget {
  const _EnDirect(this.o, this.p);
  final Position o;
  final Personne p;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), moi = s.position(s.moi.id);
    final vert = Color(c.nuit ? 0xFF4FD08C : 0xFF178A46);
    return Padding(
      padding: const EdgeInsets.only(top: 11, bottom: 16),
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Container(
            padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(
              border: Border.all(color: c.action.withValues(alpha: .34)),
              borderRadius: BorderRadius.circular(27),
            ),
            child: Touche(
              nom: 'Position en temps réel, agrandir la carte',
              retrait: .985,
              onTap: () => va(context, (_) => EcranLieu(o.ou, qui: p, direct: true, mot: 'En temps réel')),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(20),
                child: SizedBox(
                  height: 140,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      MiniCarte(o.ou, qui: p, direct: true),
                      Positioned(
                        right: 8,
                        bottom: 8,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                          decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(11)),
                          child: Text.rich(
                            TextSpan(
                              children: [
                                if (moi != null)
                                  TextSpan(
                                    text: 'à ${distance(s.fond, moi.ou, o.ou)}  ',
                                    style: style(12.5, 600, c.encre),
                                  ),
                                TextSpan(text: recue(s, o)),
                              ],
                            ),
                            style: style(12, 400, c.gris).copyWith(height: 1.35),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            left: 22,
            top: -11,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
              color: c.fond,
              child: Row(
                spacing: 7,
                children: [
                  Container(
                    width: 7,
                    height: 7,
                    decoration: BoxDecoration(color: vert, shape: BoxShape.circle),
                  ),
                  Text('En temps réel', style: style(13, 600, c.gris).copyWith(height: 1.35)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

String notifDe(Discussion d, Reglages r) => d.silence
    ? 'Aucune'
    : r.strict || d.notif == null
    ? 'Par défaut'
    : Choix.notification.valeurs[d.notif!];

Future<void> choisisNotif(BuildContext context, Discussion d) {
  final s = Donnees.lis(context), l = Choix.notification.valeurs;
  return feuille(
    context,
    titre: 'Notifications',
    contenu: (_) => ListeChoix(
      valeurs: ['Par défaut', ...l, 'Aucune notification'],
      choisi: (d.notif ?? -1) + 1,
      onChoix: (i) => s.changeNotif(d.id, i == 0 ? null : i - 1),
    ),
  );
}

class _Fiche extends StatelessWidget {
  const _Fiche(this.id, {required this.ici});
  final String id;
  final bool ici;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), d = s.discussion(id);
    if (d == null) return const SizedBox();
    final p = s.personne(id) ?? d.membres.first;
    final msg = s.messages(id), hors = horsContacts(s, d);
    final photos = [
      for (final m in msg)
        if (m.contenu case final Photo x when !x.vueUnique && x.image != null) x,
    ];
    final communs = s.discussions.where((g) => g.groupe && g.membres.any((m) => m.id == id)).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Stack(
          children: [
            Column(
              children: [
                const SizedBox(height: 4),
                Center(child: Cadre(d, taille: 78)),
                const SizedBox(height: 10),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    if (p.depuis != null) const SizedBox(width: 31),
                    Flexible(child: Nom(p, style: style(24, 600, c.encre, -.3).copyWith(height: 1.2))),
                    if (p.depuis case final x?) Age(x),
                  ],
                ),
                const SizedBox(height: 2),
                Text('@${p.compte}${p.jetable ? ', identité jetable' : ''}', style: style(14.5, 400, c.gris, .1)),
                SizedBox(height: ici ? 24 : 12),
              ],
            ),
            Positioned(
              right: 0,
              top: 0,
              child: Touche(
                coche: p.favori,
                nom: 'Favori',
                onTap: () => s.favori(id, !p.favori),
                child: Container(
                  width: 44,
                  height: 44,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: c.creux, shape: BoxShape.circle),
                  child: Ic(
                    p.favori ? 'star!' : 'star',
                    taille: 21,
                    couleur: p.favori ? const Color(0xFFF2B01E) : c.gris,
                  ),
                ),
              ),
            ),
          ],
        ),
        if (!ici || hors) ...[
          Trio([
            if (!ici) ...joindre(context, id, ferme: true),
            if (hors && d.debut != Debut.attente)
              (
                'user-plus',
                'Ajouter',
                () {
                  final nav = Navigator.of(context)..pop();
                  ajouteHors(nav.context, d);
                },
              ),
          ]),
          const SizedBox(height: 18),
        ],
        if (s.sait(Fonction.carte))
          if (s.position(id) case final o?) _EnDirect(o, p),
        ChoixDuree(d),
        const SizedBox(height: 8),
        if (ici)
          if (lignesEpingles(context, d) case final l when l.isNotEmpty) Groupe(marge: 0, l),
        Groupe(marge: 0, [
          if (s.sait(Fonction.notifications))
            Ligne('bell', 'Notifications', valeur: notifDe(d, s.reglages), onTap: () => choisisNotif(context, d)),
          if (s.sait(Fonction.carte))
            Ligne(
              'map-pin',
              'Partager ma position',
              valeur: s.partageVers(id) ? '${p.nom} voit où je suis' : '${p.nom} ne voit pas où je suis',
              coche: s.partageVers(id),
              onTap: () => montreMa(context, p, !s.partageVers(id)),
            ),
          _ligneTheme(context, d),
          ?ligneThemeDeux(context, d),
        ]),
        Groupe(marge: 0, [
          if (s.sait(Fonction.photos))
            Ligne(
              'image',
              'Photos et fichiers',
              nombre: '${photos.length}',
              onTap: () => feuille<void>(context, titre: 'Photos et fichiers', contenu: (_) => _Photos(photos)),
            ),
          if (s.sait(Fonction.groupes))
            Ligne(
              'users',
              'Groupes en commun',
              nombre: '${communs.length}',
              onTap: () => _communs(context, p, communs),
            ),
          if (s.sait(Fonction.verification) && d.debut == null)
            Ligne(
              'shield-check',
              "C'est bien ${p.nom}\u202F?",
              valeur: p.aRevoir
                  ? 'À refaire'
                  : p.verifiee
                  ? 'Oui, vérifié'
                  : 'Pas encore sûr',
              onTap: () => verifie(context, p),
            ),
        ]),
        const SizedBox(height: 3),
        Trio(danger: true, fond: c.carte, [
          ('prohibit', 'Bloquer', () => bloque(context, p)),
          if (ici && s.sait(Fonction.signalement)) ('flag', 'Signaler', () => signale(context, p)),
        ]),
      ],
    );
  }
}

class _Photos extends StatelessWidget {
  const _Photos(this.l);
  final List<Photo> l;

  @override
  Widget build(BuildContext context) => l.isEmpty
      ? Text('Rien pour le moment.', style: style(15.5, 400, Th.of(context).gris))
      : GridView.count(
          crossAxisCount: 3,
          mainAxisSpacing: 8,
          crossAxisSpacing: 8,
          shrinkWrap: true,
          padding: EdgeInsets.zero,
          physics: const NeverScrollableScrollPhysics(),
          children: [
            for (final p in l)
              ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: Image.memory(p.image!, fit: BoxFit.cover, semanticLabel: 'Photo'),
              ),
          ],
        );
}

Future<void> _communs(BuildContext context, Personne p, List<Discussion> l) => feuille(
  context,
  titre: 'Groupes en commun',
  contenu: (f) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      for (final g in l)
        Touche(
          onTap: () {
            Navigator.of(f).popUntil((r) => r.isFirst);
            ouvreDiscussion(context, g.id);
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 7),
            child: Row(
              children: [
                AvatarDiscussion(g, moi: Donnees.lis(context).moi.id, taille: 48),
                const SizedBox(width: 13),
                Expanded(child: Text(g.nom, style: style(16.5, 600, Th.of(f).encre))),
              ],
            ),
          ),
        ),
      const SizedBox(height: 12),
      Gros(
        'Créer un groupe avec ${p.nom}',
        onTap: () {
          Navigator.of(f).popUntil((r) => r.isFirst);
          va(context, (_) => EcranNouveauGroupe(avec: p.id));
        },
      ),
    ],
  ),
);

/// Vérifier que c'est bien la personne : une fois, puis le bouclier reste sur sa photo.
Future<void> verifie(BuildContext context, Personne p) {
  final s = Donnees.lis(context);
  return feuille(
    context,
    titre: p.verifiee ? 'Identité vérifiée' : "C'est bien ${p.nom}\u202F?",
    contenu: (f) {
      final c = Th.of(f);
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            p.verifiee
                ? "Le téléphone n'a pas changé. En cas de doute, ou de demande d'argent ou de code, une vérification "
                      'est conseillée.'
                : '${p.aRevoir ? 'Nouveau téléphone. Identité à confirmer : ${p.nom}.' : 'À faire une seule fois.'} '
                      'Un bouclier bleu sera ensuite sur sa photo.',
            style: style(15.5, 400, c.gris).copyWith(height: 1.45),
          ),
          if (!p.verifiee) ...[
            const SizedBox(height: 12),
            Groupe(marge: 0, [
              if (s.sait(Fonction.scanner))
                Ligne('qr-code', 'On est ensemble', valeur: 'Scanner son code', onTap: () => aVenir(f)),
              Ligne(
                'phone',
                "On s'est parlé",
                valeur: p.aRevoir ? "Ailleurs qu'ici, et c'est bien son nouveau téléphone" : 'Voix ou visage reconnu',
                onTap: () async {
                  final oui = await s.verifie(p.id);
                  if (!f.mounted || !context.mounted) return;
                  Navigator.of(f).pop();
                  oui
                      ? dit(context, 'Identité vérifiée', icone: 'shield-check')
                      : dit(context, 'Pas vérifiée : ${p.nom} doit d\'abord vous écrire', icone: 'info');
                },
              ),
            ]),
          ],
        ],
      );
    },
  );
}

Future<void> bloque(BuildContext context, Personne p) async {
  final s = Donnees.lis(context), nav = Navigator.of(context);
  final oui = await sur(
    context,
    'Bloquer ${p.nom}\u202F?',
    "Les messages sont effacés des deux côtés. Cette personne ne peut plus écrire, avec aucune de ses identités, et "
        "voit qu'elle est bloquée.",
    'Bloquer',
  );
  if (!oui) return;
  nav.popUntil((r) => r.isFirst);
  if (nav.mounted) await bloqueDit(nav.context, s, p);
}

/// Bloque, et prévient si le serveur ne l'a pas fait.
Future<void> bloqueDit(BuildContext context, Source s, Personne p) async {
  if (!await s.bloque(p.id) && context.mounted) dit(context, '${p.nom} : blocage raté, à refaire', icone: 'x-circle');
}
