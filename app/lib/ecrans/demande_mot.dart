import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';

/// Écrire à une personne hors contacts : une demande, avec un mot.
/// Si l'hôte ne sait pas encore joindre de mot, la demande part seule.
Future<void> ecrisDemande(BuildContext context, Personne p) async {
  final s = Donnees.lis(context);
  if (s.sait(Fonction.demandeMot)) return feuille(context, contenu: (_) => _Demande(p));
  return demandeA(context, p);
}

Future<void> demandeA(BuildContext context, Personne p) async {
  final partie = await Donnees.lis(context).demande(p);
  if (!context.mounted) return;
  partie
      ? dit(context, 'Demande envoyée à ${p.nom}', icone: 'demande')
      : dit(context, 'Demande non envoyée', icone: 'x-circle');
}

class _Demande extends StatefulWidget {
  const _Demande(this.p);
  final Personne p;
  @override
  State<_Demande> createState() => _DemandeState();
}

class _DemandeState extends State<_Demande> {
  static const _max = 200;
  final _mot = TextEditingController();
  var _attend = false;

  @override
  void dispose() {
    _mot.dispose();
    super.dispose();
  }

  Future<void> _envoie() async {
    setState(() => _attend = true);
    final nav = Navigator.of(context), p = widget.p;
    final parti = await Donnees.lis(context).ecrisDemande(p, _mot.text.trim());
    if (!mounted) return;
    setState(() => _attend = false);
    if (!parti) return dit(context, 'Demande non envoyée', icone: 'x-circle');
    dit(context, 'Demande envoyée à ${p.nom}', icone: 'demande');
    nav.pop();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), p = widget.p;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          spacing: 14,
          children: [
            Avatar(p, taille: 66),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(p.nom, style: style(23, 600, c.encre, -.3).copyWith(height: 1.25)),
                  Text('@${p.compte}', style: style(14.5, 400, c.gris)),
                ],
              ),
            ),
            // La place de la croix de la feuille.
            const SizedBox(width: 34),
          ],
        ),
        const SizedBox(height: 16),
        Text('Votre message pour ${p.nom}', style: style(15.5, 600, c.encre)),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 14, 8),
          decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(22)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 68),
                child: Align(
                  alignment: Alignment.topLeft,
                  heightFactor: 1,
                  child: Champ(
                    texte: _mot,
                    indice: 'Présentez-vous',
                    nom: 'Votre message pour ${p.nom}',
                    lignes: 5,
                    max: _max,
                    onChanged: (_) => setState(() {}),
                  ),
                ),
              ),
              Text('${_mot.text.characters.length}/$_max', style: style(13, 400, c.gris)),
            ],
          ),
        ),
        const SizedBox(height: 18),
        Gros('Envoyer la demande', onTap: _attend ? null : _envoie),
      ],
    );
  }
}
