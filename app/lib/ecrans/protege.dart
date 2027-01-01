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
    EtatProtege.envoye => _ligne(
      context,
      x.essais == 0 ? _masque(context) : _rate(x.essais),
      nom: 'Message protégé, fermé',
    ),
    EtatProtege.ouvert => _ligne(
      context,
      x.contenu == null ? const SizedBox() : Abri(child: contenu(x.contenu!)),
      ouvert: true,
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
              Text('Message effacé', style: style(14.5, 400)),
            ],
          ),
        ),
      ],
    ),
  };

  /// Le cadenas à gauche, et ce qu'on peut dire à côté ; ouvert, rien ne change de place.
  Widget _ligne(BuildContext context, Widget dit, {String? nom, bool ouvert = false, bool encore = false}) => Semantics(
    label: nom,
    child: ConstrainedBox(
      constraints: BoxConstraints(minWidth: ouvert ? 0 : 186),
      child: Padding(
        padding: const EdgeInsets.only(top: 3, bottom: 2),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 12,
          children: [
            if (encore) const _Encore() else _Cadenas(ouvert: ouvert),
            Flexible(fit: ouvert ? FlexFit.loose : FlexFit.tight, child: dit),
          ],
        ),
      ),
    ),
  );

  Widget _phrase(String t) =>
      Text.rich(avecEmojis(fine(t), taille: 15.5), style: style(15.5, 600).copyWith(height: 1.3));

  /// Ce qui est écrit, en traits : la sorte se devine, rien d'autre.
  Widget _masque(BuildContext context) {
    final k = encreDe(context).withValues(alpha: .42), photo = x.forme == Forme.photo;
    Widget trait(double part, {double haut = 8}) => FractionallySizedBox(
      alignment: Alignment.centerLeft,
      widthFactor: part,
      child: Container(
        height: haut,
        decoration: BoxDecoration(color: k, borderRadius: BorderRadius.circular(photo ? 6 : 4)),
      ),
    );
    return SizedBox(
      height: 22,
      child: Row(
        spacing: 8,
        children: [
          Ic(switch (x.forme) {
            Forme.texte => 'chat-text',
            Forme.photo => 'image',
            _ => 'microphone',
          }, taille: 20),
          Expanded(
            child: x.forme == Forme.texte
                ? Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 5,
                    children: [trait(1), trait(.62)],
                  )
                : trait(1, haut: photo ? 22 : 8),
          ),
        ],
      ),
    );
  }

  Widget _rate(int n) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: 6,
    children: [_phrase('Visage non reconnu'), _Marques(n)],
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

  Widget _reponse(BuildContext context, String titre) => Container(
    margin: const EdgeInsets.only(top: 10),
    padding: const EdgeInsets.fromLTRB(16, 8, 16, 9),
    decoration: BoxDecoration(color: encreDe(context).withValues(alpha: .15), borderRadius: BorderRadius.circular(18)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(titre, style: style(13.5, 500, _doux(context)).copyWith(height: 1.3)),
        Text.rich(avecEmojis(fine(x.reponse), taille: 17), style: style(17, 650).copyWith(height: 1.3)),
      ],
    ),
  );

  Widget _bouton(BuildContext context, String t, VoidCallback f, {bool plein = true}) {
    final k = encreDe(context);
    return Touche(
      onTap: actif ? f : null,
      child: Container(
        constraints: const BoxConstraints(minHeight: 44),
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
        _ligne(context, _phrase(x.question)),
        if (x.reponse.isEmpty)
          _attend(context, 'En attente de sa réponse')
        else ...[
          _reponse(context, '$nom répond'),
          const SizedBox(height: 10),
          Row(
            spacing: 7,
            children: [
              Expanded(child: _bouton(context, 'Refuser', plein: false, () => juge(false))),
              Expanded(child: _bouton(context, 'Accepter', () => juge(true))),
            ],
          ),
        ],
      ],
    );
  }

  Widget _question(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      _ligne(context, _phrase(x.question)),
      if (x.reponse.isEmpty)
        _Reponds(fond, actif ? (r) => Donnees.lis(context).reponds(discussion, message, r) : null)
      else ...[
        _reponse(context, 'Votre réponse'),
        _attend(context, 'En attente de $nom'),
      ],
    ],
  );

  Widget _ferme(BuildContext context) {
    void ouvre() => Donnees.lis(context).ouvreProtege(discussion, message);
    if (x.essais > 0) {
      return Touche(
        nom: 'Visage non reconnu, ${_essais(Protege.max - x.essais)}. Réessayer',
        retrait: .985,
        onTap: actif ? ouvre : null,
        child: _ligne(context, _rate(x.essais), encore: true),
      );
    }
    return Touche(
      nom: 'Message protégé, toucher pour ouvrir',
      retrait: .985,
      onTap: actif ? ouvre : null,
      child: _ligne(
        context,
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 5,
          children: [
            _masque(context),
            Text('Toucher pour ouvrir', style: style(13, 500, _doux(context)).copyWith(height: 1.3)),
          ],
        ),
      ),
    );
  }
}

String _essais(int reste) => '$reste essai${reste > 1 ? 's' : ''} sur ${Protege.max}';

/// Les trois essais : une croix pour chaque échec, un point plein pour ce qui reste.
class _Marques extends StatelessWidget {
  const _Marques(this.rates);
  final int rates;

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context), reste = Protege.max - rates;
    return Semantics(
      container: true,
      label: _essais(reste),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 6,
        children: [
          for (var i = 0; i < Protege.max; i++)
            Container(
              width: 16,
              height: 16,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: i < rates ? null : k,
                border: i < rates ? Border.all(color: k.withValues(alpha: .6), width: 1.8) : null,
              ),
              child: i < rates ? const Ic('x', taille: 9) : null,
            ),
        ],
      ),
    );
  }
}

/// Le visage n'a pas été reconnu : la flèche remplace le cadenas, on touche pour réessayer.
class _Encore extends StatelessWidget {
  const _Encore();

  @override
  Widget build(BuildContext context) => Container(
    width: 40,
    height: 40,
    alignment: Alignment.center,
    decoration: const BoxDecoration(color: Color(0xFFFFFFFF), shape: BoxShape.circle),
    child: TweenAnimationBuilder(
      tween: Tween(begin: -1.0, end: 0.0),
      duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 420),
      curve: vite,
      builder: (_, v, e) => Transform.rotate(angle: v * 3, child: e),
      child: const Ic('arrow-clockwise', taille: 23, couleur: Color(0xFF1B2A44)),
    ),
  );
}

/// Dans son rond ; l'anse se lève et bascule quand le message s'ouvre, et le rond passe au blanc.
class _Cadenas extends StatelessWidget {
  const _Cadenas({required this.ouvert});
  final bool ouvert;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder(
    tween: Tween(end: ouvert ? 1.0 : 0.0),
    duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 420),
    curve: vite,
    builder: (_, v, _) {
      final k = encreDe(context);
      return Container(
        width: 40,
        height: 40,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: Color.lerp(k.withValues(alpha: .17), const Color(0xFFFFFFFF), v),
          shape: BoxShape.circle,
        ),
        child: CustomPaint(
          size: const Size.square(23),
          painter: _DessinCadenas(v, Color.lerp(k, const Color(0xFF1B2A44), v)!),
        ),
      );
    },
  );
}

class _DessinCadenas extends CustomPainter {
  _DessinCadenas(this.leve, this.couleur);
  final double leve;
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    z
      ..scale(t.width / 24)
      ..translate(-2.6 * leve, leve);
    final p = Paint()..color = couleur;
    z
      ..drawRRect(RRect.fromRectAndRadius(const Rect.fromLTWH(5, 11, 14, 9.5), const Radius.circular(2.8)), p)
      ..translate(16, -2.5 * leve)
      ..scale(1 - 2 * leve, 1)
      ..translate(-16, 0)
      ..drawPath(
        Path()
          ..moveTo(8, 12)
          ..lineTo(8, 7.5)
          ..arcToPoint(const Offset(16, 7.5), radius: const Radius.circular(4))
          ..lineTo(16, 12),
        p
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2
          ..strokeCap = StrokeCap.round,
      );
  }

  @override
  bool shouldRepaint(_DessinCadenas o) => o.leve != leve || o.couleur != couleur;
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
              indice: 'Votre réponse',
              couleur: k,
              couleurIndice: k.withValues(alpha: .86),
              suggestions: false,
              max: 80,
              envoie: true,
              onValide: (_) => _envoie(),
            ),
          ),
          ValueListenableBuilder(
            valueListenable: _texte,
            builder: (_, v, _) => Rond(
              'arrow-right',
              nom: 'Envoyer la réponse',
              onTap: v.text.trim().isEmpty ? null : _envoie,
              taille: 36,
              verre: false,
              fond: k,
              couleur: widget.fond,
            ),
          ),
        ],
      ),
    );
  }
}
