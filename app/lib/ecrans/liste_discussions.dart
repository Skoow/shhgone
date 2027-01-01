import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'conversation.dart';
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
      if (s.sait(Fonction.nettoyage)) ('broom', 'Nettoyer', gris, () => nettoie(context, d)),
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
      if (s.sait(Fonction.suppression))
        ('trash', 'Supprimer', const Color(0xFFD42C47), () => supprimeDiscussion(context, d)),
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

/// Chez moi seulement, ou des deux côtés.
Future<void> nettoie(BuildContext context, Discussion d) {
  final s = Donnees.lis(context);
  return feuille(
    context,
    titre: 'Nettoyer la discussion',
    contenu: (f) => Column(
      children: [
        Ligne(
          null,
          'Pour moi',
          marge: 0,
          nombre: 'Sur ce téléphone',
          onTap: () {
            Navigator.of(f).pop();
            s.nettoieIci(d.id);
          },
        ),
        Ligne(
          null,
          d.groupe ? 'Mes messages, chez tous' : 'Pour nous deux',
          marge: 0,
          nombre: d.groupe ? null : 'Chez ${d.nom} aussi',
          onTap: () async {
            Navigator.of(f).pop();
            final oui = await sur(
              context,
              'Tout effacer\u202F?',
              d.groupe
                  ? 'Messages envoyés, chez tous les membres, et discussion complète sur ce téléphone.'
                  : 'Discussion complète, sur ce téléphone et chez ${d.nom}.',
              'Tout effacer',
            );
            if (oui) s.videDiscussion(d.id);
          },
        ),
      ],
    ),
  );
}

/// En haut des discussions, s'il y en a d'archivées.
class LigneArchivees extends StatelessWidget {
  const LigneArchivees(this.nombre, {super.key});
  final int nombre;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      nom: 'Archivées, $nombre',
      retrait: .985,
      onTap: () => va<void>(context, (_) => const EcranArchivees()),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 9, 20, 9),
        child: Row(
          children: [
            Container(
              width: 54,
              height: 54,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(20)),
              child: Ic('archive', taille: 24, couleur: c.action),
            ),
            const SizedBox(width: 14),
            Expanded(child: Text('Archivées', style: style(17, 600, c.encre))),
            Text('$nombre', style: style(13.5, 400, c.gris)),
          ],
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

  @override
  Widget build(BuildContext context) {
    final l = Donnees.of(context).archivees, c = Th.of(context);
    return PageTitre(
      titre: 'Archivées',
      retour: true,
      onglets: false,
      enfants: l.isNotEmpty
          ? lignesDiscussions(l, _ouverte)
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
