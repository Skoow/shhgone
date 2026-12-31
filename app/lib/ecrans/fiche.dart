import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/nom.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/segments.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'appel.dart';
import 'conversation.dart';
import 'groupe.dart';
import 'themes.dart';

/// Durées d'effacement proposées, comptées depuis la lecture.
const durees = [
  ('Dès lu', Duration(seconds: 30)),
  ('1 h', Duration(hours: 1)),
  ('1 jour', Duration(days: 1)),
  ('7 jours', Duration(days: 7)),
];

/// La fiche d'une personne, ou la page d'un groupe. [ici] : depuis sa conversation, sans les boutons pour écrire.
void ouvreFiche(BuildContext context, Discussion d, {bool ici = true}) =>
    d.groupe ? va(context, (_) => EcranGroupe(d.id)) : feuille<void>(context, contenu: (_) => _Fiche(d.id, ici: ici));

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

/// Appeler, écrire, appeler en vidéo.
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

/// Le haut de l'historique des appels avec quelqu'un.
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
              Trio([
                ('phone!', 'Appeler', () => appelle(context, d.id)),
                ('chat-circle-dots!', 'Message', () => va(context, (_) => EcranConversation(d.id))),
                ('video-camera!', 'Vidéo', () => appelle(context, d.id, video: true)),
              ]),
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
                contenu: (_) => const Definitions([
                  (
                    'Après lecture',
                    "Le contour de l'heure montre le temps qui reste. À zéro, il disparaît sur les deux téléphones.",
                  ),
                  ('Pas ouvert', 'Effacé au bout de 7 jours.'),
                  ('Pâle, avec un sablier', "Son téléphone est éteint : il l'effacera dès son retour."),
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

/// Les notifications d'une seule discussion.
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
    info:
        'Seulement pour ${d.nom}. « Par défaut » suit le choix fait pour tout le monde dans Réglages, Notifications : '
        "aujourd'hui, « ${s.reglages.valeur(Choix.notification).toLowerCase()} ». Le mode strict passe avant.",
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
    final msg = s.messages(id), epingles = msg.where((m) => m.epingle != null).toList();
    final photos = [
      for (final m in msg)
        if (m.contenu case final Photo x when !x.vueUnique && x.image != null) x,
    ];
    final communs = s.discussions.where((g) => g.groupe && g.membres.any((m) => m.id == id)).toList();
    void puis(VoidCallback f) {
      Navigator.of(context).pop();
      f();
    }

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
                Nom(p, style: style(24, 600, c.encre, -.3).copyWith(height: 1.2)),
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
        if (!ici) ...[
          Trio([
            ('phone!', 'Appeler', () => puis(() => appelle(context, id))),
            ('chat-circle-dots!', 'Message', () => puis(() => va(context, (_) => EcranConversation(id)))),
            ('video-camera!', 'Vidéo', () => puis(() => appelle(context, id, video: true))),
          ]),
          const SizedBox(height: 18),
        ],
        ChoixDuree(d),
        const SizedBox(height: 8),
        Groupe(marge: 0, [
          Ligne('bell', 'Notifications', valeur: notifDe(d, s.reglages), onTap: () => choisisNotif(context, d)),
          Ligne(
            'map-pin',
            'Partager ma position',
            coche: s.partageVers(id),
            onTap: () => s.partage(id, !s.partageVers(id)),
          ),
          Ligne('palette', 'Thème', valeur: d.teinte?.nom ?? "Celui de l'app", onTap: () => choisisTheme(context, d)),
        ]),
        Groupe(marge: 0, [
          if (ici && epingles.isNotEmpty)
            Ligne(
              'push-pin',
              'Épinglés',
              nombre: '${epingles.length}',
              onTap: () => feuille<void>(
                context,
                titre: 'Épinglés',
                contenu: (f) => Lignes(gauche: 0, [
                  for (final m in epingles)
                    Ligne(null, enMots(m.contenu), valeur: m.epingle!.$1 == s.moi.id ? 'Par moi' : 'Par ${p.nom}'),
                ]),
              ),
            ),
          Ligne(
            'image',
            'Photos et fichiers',
            nombre: '${photos.length}',
            onTap: () => feuille<void>(context, titre: 'Photos et fichiers', contenu: (_) => _Photos(photos)),
          ),
          Ligne('users', 'Groupes en commun', nombre: '${communs.length}', onTap: () => _communs(context, p, communs)),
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
          if (ici) ('flag', 'Signaler', () => signale(context, p)),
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
            va(context, (_) => EcranConversation(g.id));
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
              Ligne('qr-code', 'On est ensemble', valeur: 'Scanner son code', onTap: () => aVenir(f)),
              Ligne(
                'phone',
                "On s'est parlé",
                valeur: p.aRevoir ? "Ailleurs qu'ici, et c'est bien son nouveau téléphone" : 'Voix ou visage reconnu',
                onTap: () {
                  s.verifie(p.id);
                  Navigator.of(f).pop();
                  dit(context, 'Identité vérifiée', icone: 'shield-check');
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
  s.bloque(p.id);
}

Future<void> signale(BuildContext context, Personne p) =>
    feuille(context, titre: 'Signaler ${p.nom}', contenu: (_) => _Signalement(p));

class _Signalement extends StatefulWidget {
  const _Signalement(this.p);
  final Personne p;

  @override
  State<_Signalement> createState() => _SignalementState();
}

class _SignalementState extends State<_Signalement> {
  static const _motifs = [
    'Harcèlement ou menaces',
    'Arnaque',
    "Se fait passer pour quelqu'un",
    'Contenu sexuel non voulu',
    'Danger pour un enfant',
    'Autre',
  ];
  final _texte = TextEditingController();
  int? _motif;
  var _aussi = true;

  @override
  void dispose() {
    _texte.dispose();
    super.dispose();
  }

  void _envoie() {
    final s = Donnees.lis(context), nav = Navigator.of(context);
    s.signale(widget.p.id, _motifs[_motif!], _texte.text.trim());
    dit(context, _aussi ? 'Signalé et bloqué' : 'Signalé', icone: 'flag');
    if (!_aussi) return nav.pop();
    nav.popUntil((r) => r.isFirst);
    s.bloque(widget.p.id);
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          "Nous recevons son nom de compte et l'explication. Aucun message n'est transmis.",
          style: style(15.5, 400, c.gris).copyWith(height: 1.45),
        ),
        const SizedBox(height: 6),
        for (final (i, m) in _motifs.indexed)
          Touche(
            choisi: i == _motif,
            onTap: () => setState(() => _motif = i),
            child: Container(
              constraints: const BoxConstraints(minHeight: 48),
              child: Row(
                children: [
                  Expanded(child: Text(m, style: style(16, 500, c.encre))),
                  Rad(i == _motif),
                ],
              ),
            ),
          ),
        const SizedBox(height: 8),
        Case(
          child: Champ(
            texte: _texte,
            indice: "Ce qui s'est passé",
            lignes: 4,
            max: 500,
            onChanged: (_) => setState(() {}),
          ),
        ),
        Touche(
          coche: _aussi,
          onTap: () => setState(() => _aussi = !_aussi),
          child: Container(
            constraints: const BoxConstraints(minHeight: 60),
            child: Row(
              children: [
                Expanded(child: Text('Bloquer aussi', style: style(16, 500, c.encre))),
                Interrupteur(_aussi),
              ],
            ),
          ),
        ),
        const SizedBox(height: 6),
        Gros('Signaler', onTap: _motif == null || _texte.text.trim().isEmpty ? null : _envoie),
      ],
    );
  }
}
