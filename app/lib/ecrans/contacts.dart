import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/nom.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import 'conversation.dart';
import 'moments.dart';
import 'profil.dart';

class EcranContacts extends StatefulWidget {
  const EcranContacts({super.key});
  @override
  State<EcranContacts> createState() => _EcranContactsState();
}

class _EcranContactsState extends State<EcranContacts> {
  final _cherche = TextEditingController();

  @override
  void dispose() {
    _cherche.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), mot = nu(_cherche.text.trim());
    final l = [
      for (final p in s.contacts)
        if (mot.isEmpty || nu(p.nom).contains(mot) || p.compte.contains(mot)) p,
    ];
    final favoris = mot.isEmpty ? l.where((p) => p.favori).toList() : const <Personne>[];
    void ouvre(Personne p) => ouvreDiscussion(context, p.id);
    return PageTitre(
      titre: 'Contacts',
      droite: Row(
        spacing: 8,
        children: [
          Rond('link', nom: 'Mon lien', couleur: c.encre, onTap: () => monLien(context)),
          if (s.sait(Fonction.codeQr))
            Rond(
              'qr-code',
              nom: 'Mon QR code',
              couleur: c.encre,
              onTap: () => va<void>(context, (_) => const EcranProfil()),
            ),
        ],
      ),
      sous: Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Recherche(
          texte: _cherche,
          indice: 'Rechercher ou ajouter',
          fond: c.carte,
          onChanged: (_) => setState(() {}),
        ),
      ),
      enfants: [
        if (mot.isEmpty && s.sait(Fonction.moments)) const RangeeMoments(),
        if (favoris.isNotEmpty) ...[
          const Titre('Favoris', marge: EdgeInsets.fromLTRB(24, 10, 24, 6)),
          SizedBox(
            height: 96,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              children: [
                for (final p in favoris)
                  Touche(
                    onTap: () => ouvre(p),
                    child: SizedBox(
                      width: 73,
                      child: Column(
                        children: [
                          const SizedBox(height: 4),
                          Avatar(p, taille: 56, bouclier: false),
                          const SizedBox(height: 6),
                          Text(p.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: style(13.5, 500, c.encre)),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 6),
        ],
        if (l.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 40, 32, 0),
            child: Text('Aucun contact à ce nom.', textAlign: TextAlign.center, style: style(16, 400, c.gris)),
          )
        else
          Container(
            margin: const EdgeInsets.symmetric(horizontal: 16),
            decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(24)),
            child: Lignes(gauche: 82, [
              for (final p in l)
                Touche(
                  onTap: () => ouvre(p),
                  retrait: .985,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(14, 9, 14, 9),
                    child: Row(
                      children: [
                        Avatar(p),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            spacing: 1,
                            children: [
                              Nom(p, style: style(17, 600, c.encre).copyWith(height: 1.3)),
                              Text(
                                '@${p.compte}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: style(15.5, 400, c.gris).copyWith(height: 1.4),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
            ]),
          ),
      ],
    );
  }
}
