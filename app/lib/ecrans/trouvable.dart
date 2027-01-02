import 'dart:async';

import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/choix.dart';
import '../commun/donnees.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/temps.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import 'profil.dart';

typedef _Moyen = (Choix, String icone, String titre, int ouvert, String oui, String non);

/// Les réglages par lesquels on me trouve : la valeur qui ouvre, et ce que dit chaque état.
List<_Moyen> _reglables(Source s) => [
  (
    Choix.demandes,
    'user-focus',
    'Recherche par nom de compte',
    0,
    'Tout le monde peut me trouver avec @${s.moi.compte}',
    'Personne ne me trouve avec mon nom',
  ),
  if (s.sait(Fonction.groupes))
    (
      Choix.horsContacts,
      'users-three',
      'Messages des membres de mes groupes',
      0,
      "Un membre d'un même groupe peut m'écrire directement",
      "Il doit d'abord m'envoyer une demande",
    ),
  if (s.sait(Fonction.moments) && s.sait(Fonction.momentsPublics))
    (Choix.moments, 'globe-simple', 'Nouveaux Moments', 1, 'Tout le monde peut les voir', 'Mes contacts uniquement'),
];

int _ouverts(Source s) =>
    _reglables(s).where((m) => s.reglages.rang(m.$1) == m.$4).length + (s.lienFin == null ? 0 : 1);

String moyensDits(Source s) {
  final n = _ouverts(s);
  if (n > 0) return 'Par $n moyen${n > 1 ? 's' : ''}';
  return s.sait(Fonction.codeQr) ? 'Uniquement par mon QR code' : 'Uniquement par un lien que je donne';
}

/// Chaque moyen de me trouver se coupe ici, et nulle part ailleurs.
class EcranTrouvable extends StatefulWidget {
  const EcranTrouvable({super.key});
  @override
  State<EcranTrouvable> createState() => _Trouvable();
}

class _Trouvable extends State<EcranTrouvable> {
  @override
  void initState() {
    super.initState();
    unawaited(Donnees.lis(context).relitLien());
  }

  Future<void> _coupeLien() async {
    final coupe = await Donnees.lis(context).coupeLien();
    if (!coupe && mounted) dit(context, 'Pas de réseau', icone: 'x');
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), r = s.reglages, n = _ouverts(s), l = _reglables(s);
    final coupe = s.sait(Fonction.coupeLien), fin = s.lienFin;
    return PageTitre(
      titre: 'Suis-je trouvable ?',
      retour: true,
      onglets: false,
      enfants: [
        if (r.strict)
          Groupe([
            Ligne(
              'eye-slash',
              'Mode strict actif',
              valeur: 'Les options grisées sont verrouillées',
              onTap: () => Navigator.of(context).pop(),
            ),
          ]),
        EnTete(
          n > 0 ? 'magnifying-glass' : 'eye-slash',
          n > 0 ? 'Trouvable' : 'Introuvable',
          '',
          part: n / (l.length + (coupe ? 1 : 0)),
        ),
        Groupe([
          for (final (choix, icone, titre, ouvert, oui, non) in l)
            Ligne(
              icone,
              titre,
              valeur: r.rang(choix) == ouvert ? oui : non,
              coche: r.rang(choix) == ouvert,
              tenue: r.tenuChoix(choix),
              onTap: () => r.tenuChoix(choix)
                  ? tenueStricte(context)
                  : s.regle(r.choisit(choix, r.rang(choix) == ouvert ? 1 - ouvert : ouvert)),
            ),
          if (coupe)
            Ligne(
              'link',
              'Mon lien',
              valeur: fin == null
                  ? "Personne ne peut m'ajouter par un lien"
                  : "Une personne peut m'ajouter, encore ${rebours(fin.difference(s.maintenant))}",
              coche: fin != null,
              onTap: () => fin == null ? monLien(context) : _coupeLien(),
            )
          else
            Ligne('link', 'Mon lien', valeur: 'Pour une seule personne, 24 h', onTap: () => monLien(context)),
        ]),
        if (s.sait(Fonction.codeQr))
          Groupe([
            Ligne(
              'qr-code',
              'Mon QR code',
              valeur: 'Renouvelé chaque minute',
              onTap: () => va(context, (_) => const EcranProfil()),
            ),
          ]),
      ],
    );
  }
}
