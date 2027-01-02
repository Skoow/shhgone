import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/modele/source.dart';

import 'ecrans.dart';
import 'outils.dart';

/// Chaque fonction de l'hôte, où la trouver, et ce qui ne doit pas s'y voir tant qu'elle n'est pas branchée.
final _ou = <Fonction, (Chemin, Finder Function())>{
  Fonction.photos: (ecrans['joindre']!, () => find.bySemanticsLabel(RegExp(r'^Photo(, vidéo)?$'))),
  Fonction.motPhoto: (ecrans['envoiephoto']!, () => _nom("Mot sous l'image")),
  Fonction.telechargePhoto: (ecrans['photovue']!, () => find.text('Télécharger')),
  Fonction.instant: (ecrans['prise']!, () => find.text("Prise à l'instant")),
  Fonction.videos: (ecrans['appareil']!, () => _nom('Vidéo')),
  Fonction.galerieVideo: (ecrans['joindre']!, () => _nom('Photo, vidéo')),
  Fonction.camera: (ecrans['conversation']!, () => _nom('Appareil photo')),
  Fonction.vocaux: (ecrans['conversation']!, () => _nom('Message vocal')),
  Fonction.vueUnique: (ecrans['vocal']!, () => _nom('Une seule écoute')),
  Fonction.documents: (ecrans['joindre']!, () => _nom('Document')),
  Fonction.lieux: (ecrans['joindre']!, () => _nom('Position')),
  Fonction.rejoint: (ecrans['lieu']!, () => find.text('On se rejoint')),
  Fonction.coupeLien: (ecrans['trouvable']!, () => find.text("Personne ne peut m'ajouter par un lien")),
  Fonction.fiches: (ecrans['joindre']!, () => _nom('Contact')),
  Fonction.sondages: (ecrans['joindre']!, () => _nom('Sondage')),
  Fonction.rendezVous: (ecrans['joindre']!, () => _nom('Rendez-vous sûr')),
  Fonction.groupes: (ecrans['nouveau']!, () => _nom('Groupe')),
  Fonction.canaux: (ecrans['nouveau']!, () => _nom('Canal')),
  Fonction.rangeNotes: (ecrans['notes']!, () => _nom('Nouvelle liste à cocher')),
  Fonction.lienGroupe: (ecrans['fichegroupe']!, () => find.text('Lien')),
  Fonction.groupeEphemere: (ecrans['nvgroupe']!, () => find.text('Durée du groupe')),
  Fonction.comptesCaches: (ecrans['nvgroupe']!, () => find.text('Cacher les noms de compte')),
  Fonction.signalement: (ecrans['fiche']!, () => find.text('Signaler')),
  Fonction.verification: (ecrans['fiche']!, () => find.textContaining("C'est bien Lina")),
  Fonction.notes: (ecrans['discussions']!, () => _nom('Mes notes, pour moi seul')),
  Fonction.programme: (ecrans['envoi']!, () => _nom('Envoi programmé')),
  Fonction.protege: (ecrans['envoi']!, () => find.bySemanticsLabel(RegExp('^Protégé'))),
  Fonction.horsContacts: (_ines, () => find.text('Envoyer un message')),
  Fonction.enregistrement: (ecrans['appel']!, () => _nom("Enregistrer l'appel")),
  Fonction.gardeEpingle: (ecrans['infos']!, () => find.text('Ensuite, dans ses notes')),
  Fonction.archives: (ecrans['glisse']!, () => _nom('Archiver')),
  Fonction.nettoyage: (ecrans['glisse']!, () => _nom('Nettoyer')),
  Fonction.demandeMot: (_ajoute, () => find.text('Envoyer la demande')),
  Fonction.memeTheme: (ecrans['themed']!, () => find.text('Thème à deux')),
  Fonction.suppression: (ecrans['menudisc']!, () => find.text('Supprimer')),
  Fonction.verrou: (ecrans['menudisc']!, () => find.text('Verrouiller')),
  Fonction.cachees: (ecrans['menudisc']!, () => find.text('Cacher')),
  Fonction.appels: (ecrans['conversation']!, () => _nom('Appeler')),
  Fonction.repondeur: (ecrans['rate']!, () => _nom('Répondeur')),
  Fonction.moments: (ecrans['momqui']!, () => _nom('Privé')),
  Fonction.momentsPublics: (ecrans['momqui']!, () => _nom('Public')),
  Fonction.contesteMoment: (ecrans['mommasque']!, () => _nom('Contester')),
  Fonction.carte: (ecrans['discussions']!, () => _nom('Carte')),
  Fonction.nom: (_profil, () => _nom('Nom affiché')),
  Fonction.photoProfil: (_profil, () => _nom('Changer ma photo')),
  Fonction.codeQr: (_profil, () => _nom('Mon QR code')),
  Fonction.scanner: (_profil, () => find.text('Scanner un code')),
  Fonction.revoirClef: (ecrans['donnees']!, () => find.text('Afficher ma clé')),
  Fonction.changeCompte: (ecrans['donnees']!, () => find.text('Nom de compte')),
  Fonction.identites: (ecrans['reglages']!, () => find.text('Mes identités')),
  Fonction.confort: (ecrans['reglages']!, () => find.text('Avantages')),
  Fonction.voix: (ecrans['appel']!, () => _nom('Ma voix')),
  Fonction.themes: (ecrans['themed']!, () => find.text('Créer un thème')),
  Fonction.notifications: (ecrans['fiche']!, () => find.text('Notifications')),
  Fonction.presence: (ecrans['confid']!, () => find.text('Statut en ligne', skipOffstage: false)),
  Fonction.liens: (ecrans['confidbas']!, () => find.text('Aperçu des liens')),
  Fonction.volume: (_donneesBas, () => find.text('Effacement par volume')),
};

Finder _nom(String n) => find.bySemanticsLabel(n);

Future<void> _profil(WidgetTester t) async {
  await parametres(t);
  await touche(t, find.text('@hugom'));
}

Future<void> _ines(WidgetTester t) async {
  await discussion(t, 'Week-end au lac');
  await touche(t, find.bySemanticsLabel(RegExp('voir la fiche')));
  await enBas(t);
  await touche(t, find.text('Inès').hitTestable());
}

Future<void> _ajoute(WidgetTester t) async {
  await ecrans['horscontacts']!(t);
  await touche(t, 'Ajouter');
}

Future<void> _donneesBas(WidgetTester t) async {
  await ecrans['donnees']!(t);
  await enBas(t);
}

void main() {
  setUpAll(polices);

  test('chaque fonction a son essai', () => expect(_ou.keys.toSet(), {...Fonction.values}));

  for (final MapEntry(key: f, value: (chemin, quoi)) in _ou.entries) {
    testWidgets('${f.name} : montrée branchée, absente sinon', (t) async {
      await ouvre(t);
      await chemin(t);
      expect(quoi(), findsAtLeastNWidgets(1));
      await t.pumpWidget(const SizedBox());

      await ouvre(t, branchees: {...Fonction.values}..remove(f));
      await chemin(t);
      expect(quoi(), findsNothing);
    });
  }

  for (final ecran in [
    'discussions',
    'menudisc',
    'conversation',
    'groupeconv',
    'menu',
    'fiche',
    'fichegroupe',
    'themed',
    'moncompte',
    'ajouter',
    'nouveau', 'reglages', 'trouvable', 'confid', 'confidbas', 'verrou', 'couleurs', 'donnees', 'apropos', //
  ]) {
    testWidgets("$ecran : rien de branché, l'écran tient", (t) async {
      await ouvre(t, taille: petit, texte: 1.5, branchees: const {});
      await ecrans[ecran]!(t);
      expect(t.takeException(), isNull);
      expect(find.text('Pas encore dans cette version'), findsNothing);
    });
  }
}
