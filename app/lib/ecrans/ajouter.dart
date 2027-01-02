import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'conversation.dart';
import 'demandes.dart';
import 'nom_compte.dart';
import 'nouveau.dart';
import 'profil.dart';
import 'rejoindre.dart';

/// Par son nom de compte exact, un lien, ou un QR code.
Future<void> ajouteContact(BuildContext context) =>
    feuille(context, titre: 'Ajouter un contact', contenu: (_) => _Ajoute(context));

class _Ajoute extends StatefulWidget {
  const _Ajoute(this.dessous);

  /// La page sous la feuille, d'où part la suite.
  final BuildContext dessous;

  @override
  State<_Ajoute> createState() => _AjouteState();
}

class _AjouteState extends State<_Ajoute> {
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
    final lien = codeDeLien(texte) != null;
    final (mot, icone) = switch (r) {
      Ajout.partie => ('Demande envoyée', 'check'),
      Ajout.deja => ('Demande déjà envoyée ou reçue', 'info'),
      Ajout.absent => (lien ? 'Ce lien a déjà servi ou expiré' : 'Aucun compte à ce nom', 'x'),
      Ajout.pleine || Ajout.tropDeDemandes => ("Trop de demandes pour aujourd'hui", 'x'),
      Ajout.refusee => (lien ? 'Lien incorrect' : 'Demande refusée', 'x'),
      Ajout.gardee => ('Gardé, part au retour du réseau', 'clock'),
      Ajout.horsLigne => ('Pas de réseau', 'x'),
    };
    final partie = r == Ajout.partie || r == Ajout.gardee;
    if (partie) Navigator.of(context).pop();
    dit(partie ? widget.dessous : context, mot, icone: icone);
  }

  void _puis(void Function(BuildContext) f) {
    Navigator.of(context).pop();
    f(widget.dessous);
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), tape = _cherche.text.trim();
    final nom = tape.startsWith('@') ? tape.substring(1) : tape;
    final deja = s.visibles.where((p) => nu(p.compte) == nu(nom)).firstOrNull;
    final inconnu = compteValable(nom) && deja == null && nu(s.moi.compte) != nu(nom);
    final groupe = s.sait(Fonction.lienGroupe) ? codeDeGroupe(tape) : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        Case(
          icone: 'magnifying-glass',
          fond: c.carte,
          child: Champ(
            texte: _cherche,
            indice: 'Nom de compte exact',
            suggestions: false,
            onChanged: (_) => setState(() {}),
          ),
        ),
        if (groupe != null)
          Gros('Ouvrir ce groupe', icone: 'users-three', onTap: () => _puis((x) => rejoinsGroupe(x, groupe)))
        else if (deja != null)
          Groupe(marge: 0, [
            LigneContact(
              deja,
              gestes: [('chat-circle-dots', 'Écrire à ${deja.nom}', () => _puis((x) => ouvreDiscussion(x, deja.id)))],
            ),
          ])
        else if (codeDeLien(tape) != null || inconnu)
          Gros(
            inconnu ? 'Ajouter @$nom' : 'Ajouter par ce lien',
            icone: 'plus',
            onTap: _attend ? null : () => _ajoute(inconnu ? nom : tape),
          ),
        if (tape.isEmpty) ...[
          if (s.sait(Fonction.scanner) || s.sait(Fonction.codeQr))
            Ronds([
              if (s.sait(Fonction.scanner)) ('scan', 'Scanner', () => aVenir(context)),
              if (s.sait(Fonction.codeQr))
                ('qr-code', 'Mon QR code', () => _puis((x) => va<void>(x, (_) => const EcranProfil()))),
            ]),
          LigneDemandes(onTap: () => _puis(mesDemandes)),
        ],
      ],
    );
  }
}

/// Seulement quand quelqu'un attend une réponse, ou que j'en attends une.
class LigneDemandes extends StatelessWidget {
  const LigneDemandes({super.key, required this.onTap, this.marge = EdgeInsets.zero});
  final VoidCallback onTap;
  final EdgeInsets marge;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), l = s.demandes, n = l.length;
    if (n == 0 && s.attentesGroupe.isEmpty) return const SizedBox();
    return Padding(
      padding: marge,
      child: Touche(
        onTap: onTap,
        retrait: .985,
        child: Container(
          constraints: const BoxConstraints(minHeight: 50),
          padding: const EdgeInsets.fromLTRB(9, 6, 14, 6),
          decoration: BoxDecoration(color: melange(c.action, c.carte, .1), borderRadius: BorderRadius.circular(25)),
          child: Row(
            children: [
              for (final d in l.take(3))
                Align(
                  widthFactor: .76,
                  child: Avatar(d.personne, taille: 34, rond: true, bouclier: false, jeton: false),
                ),
              SizedBox(width: n == 0 ? 9 : 18),
              Expanded(
                child: Text(
                  n == 0 ? 'Demandes envoyées' : '$n demande${n > 1 ? 's' : ''}',
                  style: style(15, 600, c.encre),
                ),
              ),
              Ic('caret-right', taille: 16, couleur: c.gris),
            ],
          ),
        ),
      ),
    );
  }
}
