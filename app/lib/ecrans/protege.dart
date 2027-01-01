import 'package:flutter/widgets.dart';

import '../commun/abri.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/textes.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Un message protégé dans sa bulle : fermé, sa question, ou ce qu'il contient.
class CarteProtege extends StatelessWidget {
  const CarteProtege(
    this.x, {
    super.key,
    required this.discussion,
    required this.message,
    required this.nom,
    required this.fond,
    required this.actif,
    required this.contenu,
  });
  final Protege x;
  final String discussion, message, nom;
  final Color fond;
  final bool actif;
  final Widget Function(Contenu) contenu;

  @override
  Widget build(BuildContext context) => switch (x.etat) {
    EtatProtege.envoye || EtatProtege.ouvert => Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 11,
      children: [
        const _Cadenas(34),
        Flexible(child: x.contenu == null ? const SizedBox() : Abri(child: contenu(x.contenu!))),
      ],
    ),
    EtatProtege.retenu => _retenu(context),
    EtatProtege.question => _question(context),
    EtatProtege.ferme => _ferme(context),
    EtatProtege.refuse => Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 10,
      children: [
        const Ic('x-circle', taille: 26),
        Flexible(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(x.essais >= Protege.max ? 'Visage non reconnu' : 'Réponse refusée', style: style(15.5, 700)),
              Text(
                x.essais >= Protege.max ? '${Protege.max} essais sur ${Protege.max}, message effacé' : 'Message effacé',
                style: style(14.5, 400),
              ),
            ],
          ),
        ),
      ],
    ),
  };

  /// Le cadenas, un petit titre, puis ce qu'il dit.
  Widget _tete(BuildContext context, String titre, {String? texte, Widget? dessus}) => ConstrainedBox(
    constraints: const BoxConstraints(minWidth: 236),
    child: Row(
      spacing: 12,
      children: [
        const _Cadenas(44),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 5,
            children: [
              ?dessus,
              Text(
                titre,
                style: style(
                  14,
                  texte == null ? 500 : 600,
                  texte == null ? null : _doux(context),
                ).copyWith(height: 1.3),
              ),
              if (texte != null)
                Text.rich(avecEmojis(fine(texte), taille: 15.5), style: style(15.5, 600).copyWith(height: 1.3)),
            ],
          ),
        ),
      ],
    ),
  );

  Color _doux(BuildContext context) => encreDe(context).withValues(alpha: .86);

  Widget _attend(BuildContext context, String t) => Center(
    child: Container(
      constraints: const BoxConstraints(minHeight: 28),
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.fromLTRB(9, 3, 13, 3),
      decoration: BoxDecoration(
        color: encreDe(context).withValues(alpha: .15),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 7,
        children: [
          const Ic('hourglass-medium', taille: 16),
          Flexible(child: Text(t, style: style(13.5, 600).copyWith(height: 1.3))),
        ],
      ),
    ),
  );

  Widget _reponse(BuildContext context, String titre) => Padding(
    padding: const EdgeInsets.only(top: 10),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(titre, style: style(14, 600, _doux(context)).copyWith(height: 1.3)),
        Text.rich(avecEmojis(fine(x.reponse), taille: 16), style: style(16, 600).copyWith(height: 1.35)),
      ],
    ),
  );

  Widget _bouton(BuildContext context, String t, VoidCallback f, {bool plein = true}) {
    final k = encreDe(context);
    return Touche(
      onTap: actif ? f : null,
      child: Container(
        constraints: const BoxConstraints(minHeight: 42),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        alignment: Alignment.center,
        decoration: BoxDecoration(color: plein ? k : k.withValues(alpha: .16), borderRadius: BorderRadius.circular(16)),
        child: Text(t, textAlign: TextAlign.center, style: style(15, 600, plein ? fond : k).copyWith(height: 1.3)),
      ),
    );
  }

  Widget _retenu(BuildContext context) {
    final s = Donnees.lis(context);
    void juge(bool oui) => s.jugeReponse(discussion, message, accepte: oui);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _tete(context, 'Votre question', texte: x.question),
        if (x.reponse.isEmpty)
          _attend(context, 'En attente de sa réponse')
        else ...[
          _reponse(context, '$nom répond'),
          const SizedBox(height: 10),
          Row(
            spacing: 7,
            children: [
              Expanded(child: _bouton(context, 'Accepter', () => juge(true))),
              Expanded(child: _bouton(context, 'Refuser', plein: false, () => juge(false))),
            ],
          ),
        ],
      ],
    );
  }

  Widget _question(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      _tete(context, 'Confirmer votre identité', texte: x.question),
      if (x.reponse.isEmpty)
        _Reponds(fond, actif ? (r) => Donnees.lis(context).reponds(discussion, message, r) : null)
      else ...[
        _reponse(context, 'Votre réponse'),
        _attend(context, 'En attente de $nom'),
      ],
    ],
  );

  Widget _ferme(BuildContext context) {
    final k = encreDe(context), n = x.essais;
    void ouvre() => Donnees.lis(context).ouvreProtege(discussion, message);
    Widget bloc({double haut = 8, double part = 1}) => FractionallySizedBox(
      alignment: Alignment.centerLeft,
      widthFactor: part,
      child: Container(
        height: haut,
        decoration: BoxDecoration(
          color: k.withValues(alpha: .34),
          borderRadius: BorderRadius.circular(haut > 8 ? 6 : 4),
        ),
      ),
    );
    final tete = _tete(
      context,
      n == 0 ? 'Toucher pour ouvrir' : 'Message protégé',
      dessus: SizedBox(
        height: 24,
        child: Row(
          spacing: 8,
          children: [
            Ic(const {Forme.texte: 'chat-text', Forme.photo: 'image', Forme.vocal: 'microphone'}[x.forme]!, taille: 20),
            Expanded(
              child: x.forme == Forme.texte
                  ? Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 5,
                      children: [bloc(), bloc(part: .62)],
                    )
                  : bloc(haut: 22),
            ),
          ],
        ),
      ),
    );
    if (n == 0) {
      return Touche(
        nom: 'Message protégé, toucher pour ouvrir',
        retrait: .985,
        onTap: actif ? ouvre : null,
        child: tete,
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        tete,
        const SizedBox(height: 12),
        const Center(child: Ic('user-focus', taille: 38)),
        const SizedBox(height: 4),
        Text('Visage non reconnu', textAlign: TextAlign.center, style: style(15, 600)),
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 6,
            children: [
              for (var i = 0; i < Protege.max; i++)
                Container(
                  width: 8,
                  height: 8,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: k.withValues(alpha: i < n ? 1 : .3),
                  ),
                ),
              Flexible(child: Text('$n essai${n > 1 ? 's' : ''} sur ${Protege.max}', style: style(13.5, 500))),
            ],
          ),
        ),
        Center(child: _bouton(context, 'Réessayer', ouvre)),
      ],
    );
  }
}

class _Cadenas extends StatelessWidget {
  const _Cadenas(this.taille);
  final double taille;

  @override
  Widget build(BuildContext context) => Container(
    width: taille,
    height: taille,
    alignment: Alignment.center,
    decoration: BoxDecoration(color: encreDe(context).withValues(alpha: .15), shape: BoxShape.circle),
    child: Ic('lock-simple', taille: taille > 40 ? 22 : 18),
  );
}

class _Reponds extends StatefulWidget {
  const _Reponds(this.fond, this.onEnvoie);
  final Color fond;
  final ValueChanged<String>? onEnvoie;
  @override
  State<_Reponds> createState() => _RepondsState();
}

class _RepondsState extends State<_Reponds> {
  final _texte = TextEditingController();

  @override
  void dispose() {
    _texte.dispose();
    super.dispose();
  }

  void _envoie() {
    final r = _texte.text.trim();
    if (r.isNotEmpty) widget.onEnvoie?.call(r);
  }

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    return Container(
      constraints: const BoxConstraints(minHeight: 46),
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.only(left: 18, right: 5),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(23),
        border: Border.all(color: k, width: 1.5),
      ),
      child: Row(
        spacing: 8,
        children: [
          Expanded(
            child: Champ(
              texte: _texte,
              indice: 'Saisir la réponse',
              couleur: k,
              couleurIndice: k.withValues(alpha: .86),
              suggestions: false,
              max: 80,
              envoie: true,
              onValide: (_) => _envoie(),
            ),
          ),
          Rond(
            'arrow-right',
            nom: 'Envoyer la réponse',
            onTap: _envoie,
            taille: 36,
            verre: false,
            fond: k,
            couleur: widget.fond,
          ),
        ],
      ),
    );
  }
}
