import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/nom.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'appel.dart';
import 'conversation.dart';
import 'groupe.dart';

/// Un groupe, un canal, un favori, ou un contact à qui écrire ou qu'on appelle.
Future<void> nouvelleDiscussion(BuildContext context) =>
    feuille(context, titre: 'Nouvelle discussion', contenu: (_) => _Contacts(context, creer: true));

Future<void> nouvelAppel(BuildContext context) =>
    feuille(context, titre: 'Nouvel appel', contenu: (_) => _Contacts(context));

class _Contacts extends StatefulWidget {
  const _Contacts(this.dessous, {this.creer = false});

  /// La page sous la feuille, d'où part la suite.
  final BuildContext dessous;

  /// Groupe, canal et favoris au-dessus des contacts.
  final bool creer;

  @override
  State<_Contacts> createState() => _ContactsState();
}

class _ContactsState extends State<_Contacts> {
  final _cherche = TextEditingController();

  @override
  void dispose() {
    _cherche.dispose();
    super.dispose();
  }

  void _puis(void Function(BuildContext) f) {
    Navigator.of(context).pop();
    f(widget.dessous);
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), mot = nu(_cherche.text.trim());
    final l = [
      for (final p in s.visibles)
        if (nu(p.nom).contains(mot) || p.compte.contains(mot)) p,
    ];
    final favoris = l.where((p) => p.favori).toList();
    void ecris(Personne p) => _puis((x) => ouvreDiscussion(x, p.id));
    void cree(bool canal) => _puis((x) => va<void>(x, (_) => EcranNouveauGroupe(canal: canal)));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        Case(
          icone: 'magnifying-glass',
          fond: c.carte,
          child: Champ(texte: _cherche, indice: 'Rechercher', suggestions: false, onChanged: (_) => setState(() {})),
        ),
        if (widget.creer && mot.isEmpty) ...[
          if (s.sait(Fonction.groupes) || s.sait(Fonction.canaux))
            Ronds([
              if (s.sait(Fonction.groupes)) ('users-three', 'Groupe', () => cree(false)),
              if (s.sait(Fonction.canaux)) ('megaphone-simple', 'Canal', () => cree(true)),
            ]),
          if (favoris.isNotEmpty) _Favoris(favoris, onTap: ecris),
        ],
        if (l.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Text('Aucun contact', textAlign: TextAlign.center, style: style(16, 400, c.gris)),
          )
        else
          Groupe(marge: 0, filet: 76, [
            for (final p in l)
              LigneContact(
                p,
                gestes: [
                  ('chat-circle-dots', 'Écrire à ${p.nom}', () => ecris(p)),
                  if (s.sait(Fonction.appels)) ...[
                    ('phone', 'Appeler ${p.nom}', () => _puis((x) => appelle(x, p.id))),
                    ('video-camera', 'Appel vidéo avec ${p.nom}', () => _puis((x) => appelle(x, p.id, video: true))),
                  ],
                ],
              ),
          ]),
      ],
    );
  }
}

/// Quelqu'un, son nom de compte, et ce qu'on peut faire avec lui.
class LigneContact extends StatelessWidget {
  const LigneContact(this.p, {super.key, required this.gestes});
  final Personne p;
  final List<(String, String, VoidCallback)> gestes;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), etroit = MediaQuery.sizeOf(context).width <= 350;
    return Padding(
      padding: EdgeInsets.fromLTRB(14, 8, etroit ? 6 : 10, 8),
      child: Row(
        children: [
          Avatar(p, taille: etroit ? 38 : 46),
          SizedBox(width: etroit ? 9 : 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Nom(p, style: style(16.5, 600, c.encre).copyWith(height: 1.3)),
                Text(
                  '@${p.compte}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: style(14.5, 400, c.gris).copyWith(height: 1.35),
                ),
              ],
            ),
          ),
          for (final (icone, nom, onTap) in gestes)
            Touche(
              nom: nom,
              onTap: onTap,
              retrait: .92,
              child: SizedBox(
                width: etroit ? 38 : 44,
                height: 44,
                child: Center(
                  child: Container(
                    width: etroit ? 34 : 38,
                    height: etroit ? 34 : 38,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: c.creux, shape: BoxShape.circle),
                    child: Ic(icone, taille: 20, couleur: c.action),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Chacun sur sa carte, à sa couleur.
class _Favoris extends StatelessWidget {
  const _Favoris(this.l, {required this.onTap});
  final List<Personne> l;
  final ValueChanged<Personne> onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Titre('Favoris', marge: EdgeInsets.fromLTRB(4, 0, 4, 8)),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          clipBehavior: Clip.none,
          child: Row(
            spacing: 10,
            children: [
              for (final p in l)
                Touche(
                  nom: 'Écrire à ${p.nom}, favori',
                  onTap: () => onTap(p),
                  child: Container(
                    width: 96,
                    padding: const EdgeInsets.fromLTRB(6, 14, 6, 11),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(26),
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        stops: const [0, .78],
                        colors: [oklch(c.nuit ? .38 : .9, c.nuit ? .08 : .07, teinteDe(p)), c.carte],
                      ),
                    ),
                    child: Column(
                      spacing: 9,
                      children: [
                        Avatar(p, taille: 60, rond: true, bouclier: false),
                        Text(p.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: style(14, 600, c.encre)),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
