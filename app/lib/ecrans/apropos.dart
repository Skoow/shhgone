import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/demande.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../theme/couleurs.dart';

class EcranAPropos extends StatelessWidget {
  const EcranAPropos({super.key});

  @override
  Widget build(BuildContext context) {
    void dis(String titre, List<(String, String)> l) =>
        feuille<void>(context, titre: titre, contenu: (_) => Definitions(l));
    return PageTitre(
      titre: 'À propos',
      retour: true,
      onglets: false,
      enfants: [
        const SizedBox(height: 11),
        const Groupe([Ligne('device-mobile', 'Version', nombre: '1.0')]),
        Groupe([
          Ligne(
            'info',
            'Conditions',
            onTap: () => dis('Conditions', const [
              ('Âge', '15 ans au moins.'),
              (
                'Ce qui est interdit',
                "Menacer, harceler, se faire passer pour quelqu'un, partager du contenu illégal.",
              ),
              (
                'Ce que nous voyons',
                'Jamais les messages, appels ou fichiers.',
              ),
            ]),
          ),
          Ligne(
            'eye-slash',
            'Données visibles par le serveur',
            onTap: () => dis('Ce que nous voyons', const [
              (
                'Jamais',
                'Le contenu des messages, appels et fichiers, ni vos contacts, ni votre position.',
              ),
              (
                'Compte',
                "Le nom de compte s'il permet de vous trouver, et si un abonnement est actif.",
              ),
              (
                'Envois et appels',
                'Leur heure, leur durée, leur taille approchée et leur nombre. Ni qui écrit, ni à qui.',
              ),
              (
                'Groupes',
                'Leur nombre de membres et les numéros anonymes qui les administrent. Ni nom, ni liste.',
              ),
              (
                'Adresse IP',
                "En mémoire pendant la connexion. Sur disque uniquement en cas d'attaque présumée, puis détruite.",
              ),
              (
                'Copies de sécurité',
                'Le compte, chiffré, 30 jours. Jamais les messages.',
              ),
            ]),
          ),
          Ligne(
            'export',
            'Open source',
            onTap: () => feuille<void>(
              context,
              titre: 'Open source',
              contenu: (f) => Text(
                "Tout le monde peut lire et vérifier le code de l'app.",
                style: style(15.5, 400, Th.of(f).gris).copyWith(height: 1.45),
              ),
            ),
          ),
          Ligne(
            'file',
            'Licences',
            onTap: () => dis('Licences', const [
              (
                'Écritures',
                'Onest, Figtree, Outfit, Nunito, Atkinson Hyperlegible : OFL 1.1',
              ),
              ('Icônes', 'Phosphor : MIT'),
              (
                'Chiffrement',
                'OpenMLS : MIT. RustCrypto : MIT ou Apache 2.0. hpke-rs : MPL 2.0. blind-rsa-signatures : MIT',
              ),
            ]),
          ),
          Ligne(
            'chat-text',
            'Nous écrire',
            valeur: 'contact@shhgone.com',
            onTap: () {
              Clipboard.setData(
                const ClipboardData(text: 'contact@shhgone.com'),
              );
              dit(context, 'Adresse copiée', icone: 'copy');
            },
          ),
        ]),
      ],
    );
  }
}
