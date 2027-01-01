import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/reglages.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'confort.dart';

/// Changer sa voix : pour tout, ou pour [pourAppel] seulement.
void maVoix(BuildContext context, {bool pourAppel = false}) {
  if (!Donnees.lis(context).peutChangerVoix) {
    va(context, (_) => const EcranConfort());
    return;
  }
  feuille<void>(
    context,
    titre: 'Ma voix',
    info:
        "La voix est modifiée sur le téléphone, avant le chiffrement. L'autre personne voit « Voix modifiée ». "
        "En appel, le changement ne vaut que pour l'appel en cours.",
    contenu: (_) => _Voix(pourAppel),
  );
}

class _Voix extends StatefulWidget {
  const _Voix(this.pourAppel);
  final bool pourAppel;
  @override
  State<_Voix> createState() => _VoixState();
}

class _VoixState extends State<_Voix> {
  /// La dernière choisie, reprise quand on rallume.
  static var _gardee = Voix.femme;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), r = s.reglages;
    final voix = widget.pourAppel ? s.appel?.voix : r.voix;
    void pose(Voix? v) {
      if (v != null) _gardee = v;
      widget.pourAppel ? s.voixAppel(v) : s.regle(r.avec(voix: () => v));
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Groupe(marge: 0, [
          Ligne(
            'user-sound',
            'Changer ma voix',
            valeur: widget.pourAppel ? 'Pour cet appel' : 'Appels, vocaux et vidéos',
            coche: voix != null,
            onTap: () => pose(voix == null ? _gardee : null),
          ),
        ]),
        AnimatedSize(
          duration: t3,
          curve: vite,
          alignment: Alignment.topCenter,
          child: voix == null
              ? const SizedBox(width: double.infinity)
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final (titre, utile) in const [('Utiles', true), ('Rigolotes', false)]) ...[
                      Titre(titre, marge: const EdgeInsets.fromLTRB(4, 10, 4, 8)),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final v in Voix.values.where((v) => v.utile == utile))
                            Touche(
                              choisi: v == voix,
                              onTap: () => pose(v),
                              child: Container(
                                constraints: const BoxConstraints(minHeight: 40),
                                padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 9),
                                decoration: BoxDecoration(
                                  color: v == voix ? c.action : c.creux,
                                  borderRadius: BorderRadius.circular(20),
                                ),
                                child: Text(
                                  v.nom,
                                  style: style(14.5, 600, v == voix ? c.sur : c.encre).copyWith(height: 1.4),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ],
                    const SizedBox(height: 10),
                    Touche(
                      onTap: () {
                        s.ecouteVoix(voix);
                        dit(context, 'Parlez pour écouter cette voix', icone: 'user-sound');
                      },
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 52),
                        child: Row(
                          children: [
                            Expanded(child: Text("M'écouter avant", style: style(16.5, 500, c.encre))),
                            Ic('play!', couleur: c.encre),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  }
}
