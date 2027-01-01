import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/nom.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/temps.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'apropos.dart';
import 'carte.dart';
import 'confidentialite.dart';
import 'confort.dart';
import 'identites.dart';
import 'mes_donnees.dart';
import 'notifications.dart';
import 'profil.dart';
import 'themes.dart';
import 'verrouillage.dart';
import 'voix.dart';

class EcranReglages extends StatelessWidget {
  const EcranReglages({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), r = s.reglages, moi = s.moi, e = s.espace;
    void vers(Widget p) => va<void>(context, (_) => p);
    return PageTitre(
      titre: 'Réglages',
      muet: true,
      enfants: [
        Groupe([
          Touche(
            onTap: () => vers(const EcranProfil()),
            retrait: .985,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 9, 16, 9),
              child: Row(
                children: [
                  Avatar(moi, taille: 52, bouclier: false),
                  const SizedBox(width: 13),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Nom(moi, style: style(16, 700, c.encre)),
                        const SizedBox(height: 1),
                        Text('@${moi.compte}', style: style(14, 450, c.gris, .11)),
                      ],
                    ),
                  ),
                  if (s.sait(Fonction.codeQr)) ...[Ic('qr-code', couleur: c.encre), const SizedBox(width: 13)],
                  Ic('caret-right', taille: 17, couleur: c.gris),
                ],
              ),
            ),
          ),
          if (s.sait(Fonction.identites))
            Ligne('users', 'Mes identités', nombre: '${s.identites.length}', onTap: () => mesIdentites(context)),
        ]),
        if (s.sait(Fonction.confort))
          Groupe([
            Ligne(
              null,
              'Abonnement',
              tete: const LogoConfort(),
              nombre: s.abonnement?.offre.nom,
              onTap: () => vers(const EcranConfort()),
            ),
          ]),
        Groupe(titre: 'Protection', [
          Ligne(
            'shield-check',
            'Confidentialité',
            valeur: r.strict ? 'Strict' : null,
            onTap: () => vers(const EcranConfidentialite()),
          ),
          if (s.sait(Fonction.notifications))
            Ligne('bell', 'Notifications', onTap: () => vers(const EcranNotifications())),
          Ligne(
            'user-focus',
            'Verrouillage',
            valeur: r.valeur(Choix.delai),
            onTap: () => vers(const EcranVerrouillage()),
          ),
          if (!s.positionPartagee && s.sait(Fonction.carte))
            Ligne('lifebuoy', 'Famille', onTap: () => vers(const EcranCarte(enPage: true))),
          if (s.sait(Fonction.voix))
            Ligne(
              'user-sound',
              'Ma voix',
              valeur: r.voix == null ? 'Non modifiée' : 'Changée : ${r.voix!.nom}',
              onTap: () => maVoix(context),
            ),
        ]),
        Groupe(titre: 'Apparence', [
          Ligne(
            'sun',
            'Thème automatique',
            valeur: r.jour == Jour.auto ? 'Suit le téléphone' : 'Choisi à la main',
            coche: r.jour == Jour.auto,
            onTap: () => s.regle(r.avec(jour: r.jour != Jour.auto ? Jour.auto : (c.nuit ? Jour.nuit : Jour.jour))),
          ),
          if (r.jour != Jour.auto)
            Ligne(
              'moon',
              'Thème nuit',
              valeur: c.nuit ? 'Fonds sombres' : 'Fonds clairs',
              coche: c.nuit,
              onTap: () => s.regle(r.avec(jour: c.nuit ? Jour.jour : Jour.nuit)),
            ),
          Ligne('palette', 'Couleurs', valeur: r.nomTheme, onTap: () => vers(const EcranThemes())),
        ]),
        Groupe(titre: 'Compte', [
          Ligne(
            'user-circle-plus',
            'Mes données',
            valeur: s.sait(Fonction.espace) ? '${enGo(e.pris)} utilisés sur ${e.total ~/ 1e9}' : null,
            onTap: () async {
              if (await s.prouve() && context.mounted) vers(const EcranDonnees());
            },
          ),
          Ligne('info', 'À propos', onTap: () => vers(const EcranAPropos())),
          Ligne(
            'sign-out',
            'Se déconnecter',
            onTap: () async {
              final oui = await sur(
                context,
                'Se déconnecter\u202F?',
                'Les discussions restent sur ce téléphone, chiffrées. Elles reviennent en se reconnectant, par Face ID '
                    'ou la clé de récupération.',
                'Se déconnecter',
              );
              if (oui) s.deconnecte();
            },
          ),
        ]),
        const SizedBox(height: 21),
        Center(child: Logo(taille: 46, couleur: c.encre)),
        const SizedBox(height: 6),
        Text('Shhgone 1.0', textAlign: TextAlign.center, style: style(13, 400, c.gris)),
      ],
    );
  }
}
