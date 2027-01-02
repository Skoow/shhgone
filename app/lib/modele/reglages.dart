import '../theme/couleurs.dart';
import '../theme/theme_cree.dart';

/// Un « i » ouvert : une idée par ligne, trois au plus. L'icône, le mot fort, la suite.
typedef Idee = (String icone, String fort, String suite);

enum Jour { auto, jour, nuit }

/// Les réglages de la personne, gardés dans son coffre chiffré.
class Reglages {
  const Reglages({
    this.teinte = Teinte.minuit,
    this.theme,
    this.jour = Jour.auto,
    this.police = 'Onest',
    this.bascules = const {},
    this.choix = const {},
    this.calme = const (1290, 405),
    this.voix,
  });

  final Teinte teinte;

  /// Un thème créé passe devant [teinte].
  final ThemeCree? theme;
  String get nomTheme => theme?.nom ?? teinte.nom;
  String get ecriture => theme?.police ?? police;
  Couleurs couleurs({required bool nuit}) =>
      theme == null ? Couleurs(teinte, nuit: nuit) : Couleurs.cree(theme!, nuit: nuit);
  final Jour jour;
  final String police;

  /// Seulement ce qui diffère du réglage par défaut.
  final Map<Cle, bool> bascules;
  final Map<Choix, int> choix;

  /// Début et fin de « Ne pas déranger » personnalisé, en minutes depuis minuit.
  final (int, int) calme;

  /// Ma voix changée, partout ; rien : la mienne.
  final Voix? voix;

  bool get strict => bascules[Cle.strict] ?? false;

  /// En mode strict, une valeur imposée passe devant ; le choix de la personne est gardé dessous.
  bool actif(Cle c) => (strict ? c.enStrict : null) ?? bascules[c] ?? c.defaut;
  int rang(Choix c) => (strict ? c.enStrict : null) ?? choix[c] ?? c.defaut;
  String valeur(Choix c) => c.valeurs[rang(c)];

  /// Verrouillé par le mode strict. Une protection qu'il allume reste libre.
  bool tenu(Cle c) => strict && c.enStrict == false;
  bool tenuChoix(Choix c) => strict && c.enStrict != null;

  Reglages avec({
    Teinte? teinte,
    ThemeCree? theme,
    Jour? jour,
    String? police,
    Map<Cle, bool>? bascules,
    Map<Choix, int>? choix,
    (int, int)? calme,
    Voix? Function()? voix,
  }) => Reglages(
    teinte: teinte ?? this.teinte,
    theme: theme ?? (teinte == null ? this.theme : null),
    jour: jour ?? this.jour,
    police: police ?? this.police,
    bascules: bascules ?? this.bascules,
    choix: choix ?? this.choix,
    calme: calme ?? this.calme,
    voix: voix == null ? this.voix : voix(),
  );

  Reglages bascule(Cle c) => avec(bascules: {...bascules, c: !actif(c)});
  Reglages choisit(Choix c, int i) => avec(choix: {...choix, c: i});
}

enum Voix {
  femme('Femme', utile: true),
  homme('Homme', utile: true),
  neutre('Neutre', utile: true),
  robot('Robot'),
  helium('Hélium'),
  geant('Géant'),
  ecureuil('Écureuil'),
  extraterrestre('Extraterrestre'),
  dragon('Dragon'),
  fantome('Fantôme'),
  grotte('Grotte'),
  vieuxTelephone('Vieux téléphone'),
  talkie('Talkie-walkie'),
  sousLeau("Sous l'eau"),
  disque('Disque rayé');

  const Voix(this.nom, {this.utile = false});
  final String nom;
  final bool utile;
}

/// Le titre dit quoi, la ligne dit l'effet de l'état actuel.
enum Cle {
  strict(
    'eye-slash',
    'Mode strict',
    false,
    'Introuvable, présence et noms masqués',
    "Mes réglages s'appliquent",
    info: [
      ('magnifying-glass', 'Introuvable', 'par mon nom de compte'),
      ('eye-slash', 'Présence,', 'saisie et lecture masquées'),
      ('bell', 'Notifications', 'sans nom ni message'),
    ],
  ),
  accord(
    'check',
    "Accord avant d'entrer",
    true,
    "J'accepte avant d'entrer dans un groupe",
    "J'entre dès qu'on m'invite",
  ),
  enLigne(
    'eye',
    'Statut en ligne',
    true,
    'Mes contacts voient quand je suis là',
    'Caché, pour eux comme pour moi',
    enStrict: false,
  ),
  saisie(
    'pencil-simple',
    'Indicateur de saisie',
    true,
    "Mes contacts voient quand j'écris",
    'Caché, pour eux comme pour moi',
    enStrict: false,
  ),
  vu(
    'chat-circle-dots',
    'Confirmations de lecture',
    true,
    "Mes contacts voient que j'ai lu",
    'Cachées, pour eux comme pour moi',
    enStrict: false,
  ),
  apercu(
    'link',
    'Aperçu des liens',
    true,
    'Un lien envoyé montre son titre et son image',
    'Un lien envoyé montre son adresse seule',
    enStrict: false,
  ),
  ip(
    'shield-check',
    "Masquer l'adresse IP",
    true,
    'Personne ne la voit pendant un appel',
    "Visible par l'autre pendant un appel",
    enStrict: true,
  ),
  demandesNotif(
    'demande',
    'Nouvelles demandes',
    true,
    'Une notification à chaque demande',
    "Visibles dans l'app, sans notification",
  ),
  vibrations(
    'vibrate',
    'Vibrations',
    true,
    'Le téléphone vibre aux messages et appels',
    'Le téléphone ne vibre jamais',
  ),
  dessins('image', 'Dessins en fond', true, 'Derrière les messages', 'Fond uni'),
  volume(
    'speaker-high',
    'Effacement par volume',
    false,
    '5 appuis sur le volume bas effacent tout',
    "Les boutons de volume n'effacent rien",
  );

  const Cle(this.icone, this.titre, this.defaut, this.oui, this.non, {this.enStrict, this.info});
  final String icone, titre, oui, non;
  final bool defaut;
  final bool? enStrict;
  final List<Idee>? info;
}

enum Choix {
  demandes('demande', 'Demandes de contact', ['Tout le monde', 'Personne'], 0, enStrict: 1),
  groupes('users-three', 'Invitations aux groupes', ['Tout le monde', 'Contacts uniquement'], 1, enStrict: 1),
  horsContacts('chat-circle-dots', 'Messages hors contacts', ['Autorisés', 'Contacts uniquement'], 0, enStrict: 1),
  notification(
    'bell',
    'Contenu affiché',
    ['Nom et message', 'Nom uniquement', 'Aucun détail'],
    1,
    enStrict: 2,
    info: [
      ('eye', 'Nom et message :', "lisibles sur l'écran verrouillé"),
      ('lock-simple', 'Message protégé :', 'jamais montré'),
      ('user', 'Une personne', 'peut avoir son propre réglage, dans sa fiche'),
    ],
  ),
  son(
    'speaker-high',
    'Son des messages',
    ['Navette', 'Comète', 'Satellite', 'Aucun'],
    0,
    info: [
      ('chats-circle', 'Dans la discussion,', 'quand les deux personnes y sont'),
      ('bell-slash', 'Jamais', 'en mode silencieux ni en sourdine'),
    ],
  ),
  horaires(
    'moon',
    'Ne pas déranger',
    ['Désactivé', 'Selon le téléphone', '22 h à 7 h', '23 h à 9 h', 'Personnalisé'],
    1,
    info: [
      ('moon', 'Selon le téléphone :', 'suit son mode Ne pas déranger'),
      ('bell-slash', 'Ni appel ni son', 'pendant ce temps'),
      ('tray', 'Tout est là', "ensuite, rien n'est perdu"),
    ],
  ),
  lieu(
    'map-pin',
    'Lieu des documents',
    ['Envoyer tel quel', 'Envoyer sans le lieu'],
    0,
    info: [
      ('file', 'Photo ou vidéo', 'choisie comme document'),
      ('image', 'Prise ou jointe autrement :', 'toujours sans le lieu'),
    ],
  ),
  delai('clock-countdown', 'Verrouillage automatique', [
    'Immédiat',
    'Après 15 min',
    'Après 1 h',
    'Après 6 h',
    'Désactivé',
  ], 1),
  ouverture('lock-simple', "Méthode d'ouverture", ['Face ID', 'Code', 'Face ID et code'], 0),
  moments('globe-simple', 'Nouveaux Moments', ['Mes contacts', 'Public'], 0, enStrict: 0);

  const Choix(this.icone, this.titre, this.valeurs, this.defaut, {this.enStrict, this.info});
  final String icone, titre;
  final List<Idee>? info;
  final List<String> valeurs;
  final int defaut;
  final int? enStrict;
}
