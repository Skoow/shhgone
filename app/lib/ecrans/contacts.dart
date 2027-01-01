import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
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
import 'demandes.dart';
import 'moments.dart';
import 'nom_compte.dart';
import 'profil.dart';
import 'rejoindre.dart';

class EcranContacts extends StatefulWidget {
  const EcranContacts({super.key});
  @override
  State<EcranContacts> createState() => _EcranContactsState();
}

class _EcranContactsState extends State<EcranContacts> {
  final _cherche = TextEditingController();
  var _attend = false;

  @override
  void dispose() {
    _cherche.dispose();
    super.dispose();
  }

  Future<void> _ajoute(String texte) async {
    setState(() => _attend = true);
    final r = await Donnees.lis(context).ajoute(texte);
    if (!mounted) return;
    setState(() => _attend = false);
    if (r == Ajout.partie) _cherche.clear();
    final lien = codeDeLien(texte) != null;
    final (mot, icone) = switch (r) {
      Ajout.partie => ('Demande envoyée', 'check'),
      Ajout.deja => ('Demande déjà envoyée ou reçue', 'info'),
      Ajout.absent => (lien ? 'Ce lien a déjà servi ou expiré' : 'Aucun compte à ce nom', 'x'),
      Ajout.pleine => ("Trop de demandes pour aujourd'hui", 'x'),
      Ajout.refusee => (lien ? 'Lien incorrect' : 'Demande refusée', 'x'),
      Ajout.horsLigne => ('Pas de réseau', 'x'),
    };
    dit(context, mot, icone: icone);
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), tape = _cherche.text.trim(), mot = nu(tape);
    final nom = tape.startsWith('@') ? tape.substring(1) : tape;
    final visibles = s.contacts.where((p) => !s.cachee(p.id));
    final inconnu = compteValable(nom) && [...visibles, s.moi].every((p) => nu(p.compte) != nu(nom));
    final l = [
      for (final p in visibles)
        if (mot.isEmpty || nu(p.nom).contains(mot) || p.compte.contains(mot)) p,
    ];
    final favoris = mot.isEmpty ? l.where((p) => p.favori).toList() : const <Personne>[];
    final demandes = s.demandes.length;
    void ouvre(Personne p) => ouvreDiscussion(context, p.id);
    return PageTitre(
      titre: 'Contacts',
      muet: true,
      sous: Recherche(
        texte: _cherche,
        indice: 'Rechercher',
        fond: c.carte,
        fins: [
          if (s.sait(Fonction.codeQr))
            Rond(
              'qr-code',
              nom: 'Mon QR code',
              fond: c.carte,
              couleur: c.encre,
              verre: false,
              onTap: () => va<void>(context, (_) => const EcranProfil()),
            ),
          Stack(
            clipBehavior: Clip.none,
            children: [
              Rond(
                'user-plus',
                nom: 'Demandes de contact${demandes > 0 ? ', $demandes' : ''}',
                fond: c.carte,
                couleur: c.action,
                verre: false,
                onTap: () => mesDemandes(context),
              ),
              if (demandes > 0)
                Positioned(
                  right: -4,
                  top: -4,
                  child: IgnorePointer(
                    child: ExcludeSemantics(
                      child: Container(
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(12),
                          boxShadow: [BoxShadow(color: c.fond, spreadRadius: 2)],
                        ),
                        child: Nombre(demandes, haut: 20, corps: 12),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
        onChanged: (_) => setState(() {}),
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
        if (codeDeGroupe(tape) case final code? when s.sait(Fonction.lienGroupe))
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
            child: Gros('Ouvrir ce groupe', icone: 'users-three', onTap: () => rejoinsGroupe(context, code)),
          )
        else if (codeDeLien(tape) != null || inconnu)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
            child: Gros(
              inconnu ? 'Ajouter @$nom' : 'Ajouter par ce lien',
              icone: 'user-plus',
              onTap: _attend ? null : () => _ajoute(inconnu ? nom : tape),
            ),
          ),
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
