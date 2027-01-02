import 'dart:typed_data';

import 'package:flutter/widgets.dart';

import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import 'fiche.dart';

/// Signaler une personne : un motif et une explication, avec des photos sauf pour les motifs où nous ne devons pas en
/// recevoir.
Future<void> signale(BuildContext context, Personne p) {
  final s = Donnees.lis(context);
  return s.peutSignaler
      ? feuille(context, titre: 'Signaler ${p.nom}', contenu: (_) => _Signalement(p))
      : signalementsEnPause(context, p);
}

Future<void> signalementsEnPause(BuildContext context, Personne p) => feuille(
  context,
  titre: 'Signalements en pause',
  contenu: (f) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    spacing: 18,
    children: [
      aide(f, 'Limite de 3 signalements par jour atteinte.'),
      Gros(
        'Bloquer ${p.nom}',
        genre: Genre.danger,
        onTap: () {
          final s = Donnees.lis(f), nav = Navigator.of(f)..popUntil((r) => r.isFirst);
          bloqueDit(nav.context, s, p);
        },
      ),
    ],
  ),
);

Widget aide(BuildContext context, String t) =>
    Text(t, style: style(15.5, 400, Th.of(context).gris).copyWith(height: 1.45));

class _Signalement extends StatefulWidget {
  const _Signalement(this.p);
  final Personne p;

  @override
  State<_Signalement> createState() => _SignalementState();
}

class _SignalementState extends State<_Signalement> {
  static const _motifs = [
    'Harcèlement ou menaces',
    'Arnaque',
    "Se fait passer pour quelqu'un",
    'Contenu sexuel non voulu',
    'Danger pour un enfant',
    'Autre',
  ];
  final _texte = TextEditingController();
  int? _motif;
  var _aussi = true;

  @override
  void dispose() {
    _texte.dispose();
    super.dispose();
  }

  /// Jamais d'image pour ces motifs : nous ne devons pas en recevoir.
  static const _sansPhoto = {3, _enfant};
  static const _enfant = 4, _max = 5;
  var _photos = <Uint8List>[];

  Future<void> _ajoute() async {
    final l = await Donnees.lis(context).photos(_max - _photos.length);
    if (mounted && !_sansPhoto.contains(_motif)) setState(() => _photos = [..._photos, ...l].take(_max).toList());
  }

  void _envoie() {
    final s = Donnees.lis(context), nav = Navigator.of(context);
    s.signaleAvec(widget.p.id, _motifs[_motif!], _texte.text.trim(), _photos);
    if (_aussi) {
      nav.popUntil((r) => r.isFirst);
      bloqueDit(nav.context, s, widget.p);
    } else {
      nav.pop();
    }
    _envoye(nav.context, enfant: _motif == _enfant);
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          "Nous recevons son nom de compte, votre explication et vos photos. Aucun autre message n'est transmis.",
          style: style(15.5, 400, c.gris).copyWith(height: 1.45),
        ),
        const SizedBox(height: 6),
        for (final (i, m) in _motifs.indexed)
          LigneMotif(
            m,
            choisi: i == _motif,
            onTap: () => setState(() {
              _motif = i;
              if (_sansPhoto.contains(i)) _photos = [];
            }),
          ),
        const SizedBox(height: 8),
        Case(
          child: Champ(
            texte: _texte,
            indice: "Expliquer ce qui s'est passé",
            lignes: 4,
            max: 500,
            onChanged: (_) => setState(() {}),
          ),
        ),
        if (!_sansPhoto.contains(_motif))
          _LignePhotos(
            _photos,
            onAjoute: _photos.length < _max ? _ajoute : null,
            onOte: (i) => setState(() => _photos = [..._photos]..removeAt(i)),
          ),
        Touche(
          coche: _aussi,
          onTap: () => setState(() => _aussi = !_aussi),
          child: Container(
            constraints: const BoxConstraints(minHeight: 60),
            child: Row(
              children: [
                Expanded(child: Text('Bloquer aussi', style: style(16, 500, c.encre))),
                Interrupteur(_aussi),
              ],
            ),
          ),
        ),
        const SizedBox(height: 6),
        Gros('Signaler', onTap: _motif == null || _texte.text.trim().length < 10 ? null : _envoie),
      ],
    );
  }
}

class LigneMotif extends StatelessWidget {
  const LigneMotif(this.motif, {super.key, required this.choisi, required this.onTap});
  final String motif;
  final bool choisi;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Touche(
    choisi: choisi,
    onTap: onTap,
    child: Container(
      constraints: const BoxConstraints(minHeight: 48),
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        spacing: 12,
        children: [
          Expanded(child: Text(motif, style: style(16, 500, Th.of(context).encre))),
          Rad(choisi),
        ],
      ),
    ),
  );
}

/// Ce qui est grave, et qui appeler.
class Recours extends StatelessWidget {
  const Recours(this.texte, this.numeros, {super.key});
  final String texte;
  final List<String> numeros;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 16),
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(color: melange(c.danger, c.carte, .1), borderRadius: BorderRadius.circular(20)),
      child: Row(
        spacing: 14,
        children: [
          Ic('warning-circle', taille: 22, couleur: c.danger),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 6,
              children: [
                Text(texte, style: style(15, 400, c.encre).copyWith(height: 1.4)),
                for (final n in numeros) Text(n, style: style(15, 700, c.danger).copyWith(height: 1.4)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

Future<void> _envoye(BuildContext context, {required bool enfant}) => feuille(
  context,
  titre: 'Signalement envoyé',
  contenu: (f) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      aide(f, "Demande reçue. Une personne de notre équipe l'examinera."),
      Recours(
        "Si c'est grave, une plainte peut aussi être déposée, à la police ou à la gendarmerie. Notre blocage ne "
        'remplace pas une plainte.',
        ['En danger\u202F: appeler le 17', if (enfant) 'Pour un enfant\u202F: le 119'],
      ),
      Gros("J'ai compris", onTap: () => Navigator.of(f).pop()),
    ],
  ),
);

class _LignePhotos extends StatelessWidget {
  const _LignePhotos(this.l, {required this.onAjoute, required this.onOte});
  final List<Uint8List> l;
  final VoidCallback? onAjoute;
  final ValueChanged<int> onOte;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final (i, p) in l.indexed)
            Touche(
              nom: 'Retirer la photo ${i + 1}',
              onTap: () => onOte(i),
              child: Container(
                width: 44,
                height: 44,
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(borderRadius: BorderRadius.circular(12)),
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Image.memory(p, fit: BoxFit.cover, excludeFromSemantics: true),
                    Align(
                      alignment: Alignment.topRight,
                      child: Container(
                        margin: const EdgeInsets.all(2),
                        padding: const EdgeInsets.all(3),
                        decoration: const BoxDecoration(color: Color(0xAA000000), shape: BoxShape.circle),
                        child: const Ic('x', taille: 10, couleur: Color(0xFFFFFFFF)),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          if (onAjoute != null)
            Touche(
              onTap: onAjoute,
              child: Container(
                constraints: const BoxConstraints(minHeight: 44),
                padding: const EdgeInsets.fromLTRB(12, 10, 15, 10),
                decoration: BoxDecoration(color: c.creux, borderRadius: BorderRadius.circular(22)),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 8,
                  children: [
                    Ic('plus', taille: 19, couleur: c.encre),
                    Flexible(child: Text('Ajouter des photos', style: style(14.5, 600, c.encre))),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
