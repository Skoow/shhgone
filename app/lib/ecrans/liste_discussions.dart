import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'conversation.dart';
import 'effacer.dart';
import 'groupe.dart';
import 'identites.dart';
import 'ligne_discussion.dart';
import 'menu_discussion.dart';

/// Des discussions l'une sous l'autre. Glisser vers la gauche : nettoyer, archiver, supprimer. Tenir : le menu.
List<Widget> lignesDiscussions(List<Discussion> l, ValueNotifier<String?> ouverte) => [
  for (final (i, d) in l.indexed) LigneGlissee(d, ouverte, key: ValueKey(d.id), filet: i > 0 && l[i - 1].nonLus == 0),
];

class LigneGlissee extends StatefulWidget {
  const LigneGlissee(this.d, this.ouverte, {super.key, required this.filet});
  final Discussion d;

  /// Celle dont les boutons se voient, une seule à la fois.
  final ValueNotifier<String?> ouverte;
  final bool filet;

  @override
  State<LigneGlissee> createState() => _LigneGlisseeState();
}

class _LigneGlisseeState extends State<LigneGlissee> {
  final _ligne = GlobalKey();

  List<ActeDevoile> _actes(Source s, Discussion d) {
    const gris = Color(0xFF5D6675);
    final archivee = s.archivees.any((x) => x.id == d.id);
    void archive(bool oui) => s.archive(d.id, oui);
    return [
      if (s.sait(Fonction.nettoyage)) ('broom', 'Nettoyer', gris, () => effaceDiscussion(context, d, supprime: false)),
      if (d.cachee && s.sait(Fonction.cachees))
        ('eye', 'Ne plus cacher', gris, () => s.cacheDiscussion(d.id, false))
      else if (s.sait(Fonction.archives))
        (
          archivee ? 'arrow-u-up-left' : 'archive',
          archivee ? 'Désarchiver' : 'Archiver',
          gris,
          () {
            archive(!archivee);
            dit(
              context,
              archivee ? 'De retour dans la liste' : 'Discussion archivée',
              icone: archivee ? 'arrow-u-up-left' : 'archive',
              annule: () => archive(archivee),
            );
          },
        ),
      // Un groupe se quitte, il ne se supprime pas.
      if (d.groupe)
        ('sign-out', 'Quitter', const Color(0xFFD42C47), () => quitteGroupe(context, d))
      else if (s.sait(Fonction.suppression))
        ('trash', 'Supprimer', const Color(0xFFD42C47), () => effaceDiscussion(context, d, supprime: true)),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), d = widget.d, ouverte = widget.ouverte;
    return ValueListenableBuilder(
      valueListenable: ouverte,
      builder: (_, o, _) => Devoile(
        ouvert: o == d.id,
        onOuvre: (oui) => ouverte.value = oui ? d.id : null,
        appuiLong: false,
        marge: 8,
        actes: _actes(s, d),
        child: LigneDiscussion(
          d,
          key: _ligne,
          moi: s.moi.id,
          maintenant: s.maintenant,
          filet: widget.filet,
          onTap: () {
            if (ouverte.value != null) return ouverte.value = null;
            s.recache();
            ouvreDiscussion(context, d.id);
          },
          onMenu: () => menuDiscussion(context, d, _ligne),
        ),
      ),
    );
  }
}

/// En haut des discussions, s'il y en a d'archivées.
class LigneArchivees extends StatelessWidget {
  const LigneArchivees(this.l, {super.key});
  final List<Discussion> l;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), moi = Donnees.of(context).moi.id, vues = l.take(3).toList();
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: Touche(
        nom: 'Archivées, ${l.length}',
        retrait: .985,
        onTap: () => va<void>(context, (_) => const EcranArchivees()),
        child: Container(
          constraints: const BoxConstraints(minHeight: 46),
          padding: const EdgeInsets.only(left: 14, right: 12),
          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(16)),
          child: Row(
            children: [
              Ic('archive', taille: 21, couleur: c.action),
              const SizedBox(width: 10),
              Expanded(child: Text('Archivées', style: style(15.5, 600, c.encre))),
              SizedBox(
                width: 30 + 19.0 * (vues.length - 1),
                height: 30,
                child: Stack(
                  children: [
                    for (final (i, d) in vues.indexed)
                      Positioned(
                        left: 19.0 * i,
                        child: Container(
                          padding: const EdgeInsets.all(2),
                          decoration: BoxDecoration(color: c.creux, shape: BoxShape.circle),
                          child: ClipOval(child: AvatarDiscussion(d, moi: moi, taille: 26, bouclier: false)),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Text('${l.length}', style: style(14, 400, c.gris)),
              const SizedBox(width: 10),
              Ic('caret-right', taille: 15, couleur: c.gris),
            ],
          ),
        ),
      ),
    );
  }
}

class EcranArchivees extends StatefulWidget {
  const EcranArchivees({super.key});
  @override
  State<EcranArchivees> createState() => _EcranArchiveesState();
}

class _EcranArchiveesState extends State<EcranArchivees> {
  final _ouverte = ValueNotifier<String?>(null);

  @override
  void dispose() {
    _ouverte.dispose();
    super.dispose();
  }

  void _remets(Discussion d) {
    final s = Donnees.lis(context)..archive(d.id, false);
    dit(context, 'De retour dans la liste', icone: 'arrow-u-up-left', annule: () => s.archive(d.id, true));
  }

  @override
  Widget build(BuildContext context) {
    final l = Donnees.of(context).archivees, c = Th.of(context);
    return PageTitre(
      titre: 'Archivées',
      retour: true,
      onglets: false,
      enfants: l.isNotEmpty
          ? [
              _Rangees(l.length),
              Container(
                margin: const EdgeInsets.symmetric(horizontal: 16),
                decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
                clipBehavior: Clip.antiAlias,
                child: Lignes([
                  for (final d in l)
                    Row(
                      children: [
                        Expanded(child: LigneGlissee(d, _ouverte, filet: false)),
                        Padding(
                          padding: const EdgeInsets.only(right: 12),
                          child: Rond(
                            'arrow-u-up-left',
                            nom: 'Remettre ${d.nom} dans Discussions',
                            onTap: () => _remets(d),
                            fond: c.creux,
                            couleur: c.action,
                            verre: false,
                          ),
                        ),
                      ],
                    ),
                ], gauche: 90),
              ),
            ]
          : [
              Padding(
                padding: const EdgeInsets.fromLTRB(40, 90, 40, 0),
                child: Column(
                  children: [
                    Text('Rien ici', style: style(21, 600, c.encre)),
                    const SizedBox(height: 8),
                    Text(
                      "Glisser une discussion vers la gauche pour l'archiver. Elle revient au prochain message.",
                      textAlign: TextAlign.center,
                      style: style(16, 400, c.gris).copyWith(height: 1.45),
                    ),
                    const SizedBox(height: 22),
                    Gros('Mes discussions', onTap: () => Navigator.of(context).pop()),
                  ],
                ),
              ),
            ],
    );
  }
}

class _Rangees extends StatelessWidget {
  const _Rangees(this.n);
  final int n;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), s = n > 1 ? 's' : '';
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      padding: const EdgeInsets.fromLTRB(24, 22, 24, 20),
      decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(26)),
      child: Column(
        children: [
          Duo('archive', taille: 46, couleur: c.action),
          const SizedBox(height: 10),
          Text('$n discussion$s rangée$s', textAlign: TextAlign.center, style: style(19, 650, c.encre)),
          const SizedBox(height: 4),
          Text(
            'Un message reçu ${n > 1 ? 'les' : 'la'} fait revenir.',
            textAlign: TextAlign.center,
            style: style(15, 400, c.gris).copyWith(height: 1.4),
          ),
        ],
      ),
    );
  }
}
