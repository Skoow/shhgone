import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'annonce.dart';
import 'composants.dart';
import 'demande.dart';
import 'donnees.dart';
import 'feuille.dart';
import 'temps.dart';

const adresseContact = 'contact@shhgone.com';

void copieMot(BuildContext context, String mot, String fait) {
  Clipboard.setData(ClipboardData(text: mot));
  dit(context, fait, icone: 'copy');
}

/// Compte effacé du serveur ou banni : les discussions se lisent encore, rien ne part.
class CompteFini extends StatelessWidget {
  const CompteFini({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), b = s.banni;
    // Sans réseau, rien ne dit que le compte n'existe plus.
    if (s.horsReseau || !s.sansCompte && b == null) return const SizedBox();
    return Semantics(
      liveRegion: true,
      child: Touche(
        onTap: () => b == null ? _recree(context) : montreBanni(context, b),
        retrait: .985,
        child: Container(
          margin: const EdgeInsets.fromLTRB(18, 10, 18, 2),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(16)),
          child: Row(
            spacing: 9,
            children: [
              Ic('warning-circle', taille: 19, couleur: c.danger),
              Expanded(
                child: Text(
                  b == null ? "Ce compte n'existe plus" : 'Compte banni',
                  style: style(14.5, 600, c.encre).copyWith(height: 1.25),
                ),
              ),
              Ic('caret-right', taille: 17, couleur: c.gris),
            ],
          ),
        ),
      ),
    );
  }
}

Future<void> _recree(BuildContext context) async {
  final s = Donnees.lis(context);
  final oui = await feuille<bool>(
    context,
    titre: "Ce compte n'existe plus",
    contenu: (f) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          "Rien ne part ni n'arrive. Les discussions se lisent encore ici, mais plus une fois un autre compte créé.",
          style: style(15.5, 400, Th.of(f).gris).copyWith(height: 1.45),
        ),
        const SizedBox(height: 18),
        Gros('Recréer un compte', onTap: () => Navigator.of(f).pop(true)),
      ],
    ),
  );
  if (oui == true) s.deconnecte();
}

Future<void> montreBanni(BuildContext context, Bannissement b) => feuille<void>(
  context,
  titre: 'Compte banni',
  contenu: (f) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Definitions([
        ('Motif', b.motif),
        ('Effacement', b.fin == null ? 'Déjà fait' : 'Le ${leJour(b.fin!)}'),
        ('Contester', 'Écrire à $adresseContact avec le numéro ${b.numero}. Une personne répond.'),
      ]),
      const SizedBox(height: 4),
      Gros('Copier le numéro', onTap: () => copieMot(f, b.numero, 'Numéro copié')),
      const SizedBox(height: 10),
      Gros("Copier l'adresse", genre: Genre.doux, onTap: () => copieMot(f, adresseContact, 'Adresse copiée')),
    ],
  ),
);
