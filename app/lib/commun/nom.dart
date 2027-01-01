import 'package:flutter/widgets.dart';

import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';

/// Les teintes de Confort : pastille, nom et fond du nom.
const teintesConfort = [
  ('Violet', Color(0xFF6C4FE0)),
  ('Nuit', Color(0xFF2F3F78)),
  ('Turquoise', Color(0xFF0F8F8A)),
  ('Vert', Color(0xFF1E8A55)),
  ('Or', Color(0xFFE9AE3F)),
  ('Orange', Color(0xFFD9661F)),
  ('Rouge', Color(0xFFC62F45)),
  ('Framboise', Color(0xFFB83A80)),
  ('Lilas', Color(0xFFAB90EE)),
  ('Gris', Color(0xFF69707F)),
  ('Bleu', Color(0xFF2563D9)),
];

/// Un nom, avec ses couleurs et la pastille Confort s'il en a. Chaque lettre reste lisible sur son fond.
class Nom extends StatelessWidget {
  const Nom(this.p, {super.key, required this.style, this.pastille = 18});
  final Personne p;
  final TextStyle style;
  final double pastille;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), k = p.confort;
    final simple = Text(p.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: style);
    if (k == null) return simple;
    final lettres = p.nom.characters.toList(), fond = k.fond == null ? null : teintesConfort[k.fond!].$2;
    Color? teinte(int i) => switch (k.genre) {
      GenreNom.uni => k.nom.isEmpty ? null : teintesConfort[k.nom.first].$2,
      GenreNom.degrade => Color.lerp(
        teintesConfort[k.nom.first].$2,
        teintesConfort[k.nom.last].$2,
        lettres.length > 1 ? i / (lettres.length - 1) : 0,
      ),
      GenreNom.lettres => i < k.nom.length ? teintesConfort[k.nom[i]].$2 : null,
    };
    final socle = fond ?? Color(c.nuit ? 0xFF23242B : 0xFFECEEF3);
    final nom = Text.rich(
      TextSpan(
        children: [
          for (final (i, l) in lettres.indexed)
            TextSpan(
              text: l,
              style: TextStyle(color: teinte(i) == null ? null : lisible(teinte(i)!, socle)),
            ),
        ],
      ),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      semanticsLabel: p.nom,
      style: fond == null ? style : style.copyWith(color: encreSur(fond)),
    );
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Flexible(
          child: fond == null
              ? nom
              : Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7),
                  decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(8.5)),
                  child: nom,
                ),
        ),
        if (k.pastille case final x?)
          Padding(
            padding: const EdgeInsets.only(left: 9),
            child: PastilleConfort(teintesConfort[x].$2, taille: pastille),
          ),
      ],
    );
  }
}

/// Le petit S d'un abonné. Jamais bleu : rien ne doit ressembler à une vérification.
class PastilleConfort extends StatelessWidget {
  const PastilleConfort(this.couleur, {super.key, this.taille = 18});
  final Color couleur;
  final double taille;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Abonné à Confort',
    child: Container(
      width: taille,
      height: taille,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: Border.all(color: const Color(0x2EFFFFFF)),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [eclaire(couleur, .06), eclaire(couleur, -.05)],
        ),
      ),
      child: Logo(taille: taille * .667, trait: 15, couleur: encreSur(couleur, 3)),
    ),
  );
}
