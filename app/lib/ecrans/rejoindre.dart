import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'conversation.dart';

/// Le groupe au bout d'un lien : son nom, puis demander à y entrer.
Future<void> rejoinsGroupe(BuildContext context, String code) => feuille(context, contenu: (_) => _Rejoindre(code));

class _Rejoindre extends StatefulWidget {
  const _Rejoindre(this.code);
  final String code;

  @override
  State<_Rejoindre> createState() => _RejoindreState();
}

class _RejoindreState extends State<_Rejoindre> {
  var _id = '', _nom = '', _attend = true;
  Ajout? _refus;

  @override
  void initState() {
    super.initState();
    _ouvre();
  }

  Future<void> _ouvre() async {
    final r = await Donnees.lis(context).ouvreGroupe(widget.code);
    if (!mounted) return;
    setState(() {
      _id = r.id;
      _nom = r.nom;
      _refus = r.refus;
      _attend = false;
    });
  }

  Future<void> _demande() async {
    setState(() => _attend = true);
    final r = await Donnees.lis(context).demandeGroupe(widget.code);
    if (!mounted) return;
    setState(() {
      _refus = r == Ajout.partie ? null : r;
      _attend = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context);
    final membre = _id.isNotEmpty && s.discussion(_id) != null, partie = s.attentesGroupe.any((g) => g.id == _id);
    final refus = membre || partie ? null : _refus;
    final verifie = _attend && _nom.isNotEmpty && !partie;
    final (icone, etat) = switch (refus) {
      _ when membre => ('check', 'Déjà membre'),
      _ when partie => ('hourglass-medium', "En attente d'une réponse"),
      _ when verifie => ('shield-check', 'Vérification anti-robot…'),
      null => ('users-three', ''),
      Ajout.absent => ('x', 'Ce lien ne marche plus'),
      Ajout.pleine => ('users-three', "Plus de place pour l'instant"),
      Ajout.tropDeDemandes => ('hourglass-medium', "Trop de demandes pour l'instant, réessayez plus tard"),
      Ajout.horsLigne => ('wifi-slash', 'Pas de réseau'),
      _ => ('x', 'Demande non envoyée'),
    };
    final ton = refus == null || refus == Ajout.tropDeDemandes ? c.action : c.danger;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 8),
        Center(
          child: AnimatedContainer(
            duration: t2,
            curve: vite,
            width: 78,
            height: 78,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: melange(ton, c.fond, .14), borderRadius: BorderRadius.circular(28)),
            child: Ic(icone, taille: 34, couleur: ton),
          ),
        ),
        const SizedBox(height: 12),
        Text(
          _nom.isEmpty ? etat : _nom,
          textAlign: TextAlign.center,
          style: style(24, 600, c.encre, -.3).copyWith(height: 1.25),
        ),
        // Sa place est gardée : rien ne bouge quand la réponse arrive.
        Text(
          _nom.isEmpty ? '' : etat,
          textAlign: TextAlign.center,
          style: style(15, 400, c.gris).copyWith(height: 1.5),
        ),
        const SizedBox(height: 16),
        if (membre)
          Gros(
            'Ouvrir la discussion',
            onTap: () {
              final nav = Navigator.of(context)..pop();
              ouvreDiscussion(nav.context, _id);
            },
          )
        else if (refus == Ajout.horsLigne)
          Gros(
            'Réessayer',
            icone: 'arrow-clockwise',
            onTap: _attend
                ? null
                : () {
                    setState(() => _attend = true);
                    _nom.isEmpty ? _ouvre() : _demande();
                  },
          )
        else if (!const {Ajout.absent, Ajout.tropDeDemandes}.contains(refus) && !partie)
          Gros('Demander à entrer', icone: 'user-plus', onTap: _attend ? null : _demande),
      ],
    );
  }
}
