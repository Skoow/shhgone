import '../theme/couleurs.dart';
import '../theme/theme_cree.dart';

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

enum Cle {
  strict(
    'eye-slash',
    'Mode strict',
    false,
    info:
        'Protection maximale : compte introuvable, présence masquée, notifications sans nom. '
        'Les réglages concernés sont verrouillés, puis rétablis à la désactivation.',
  ),
  accord(
    'check',
    "Accord avant d'entrer",
    true,
    info: "Un groupe n'est jamais rejoint sans accord, même sur invitation d'un contact.",
  ),
  enLigne(
    'eye',
    'Statut en ligne',
    true,
    enStrict: false,
    info:
        "La présence, la saisie et la lecture sont réciproques : ce qui est masqué aux autres ne s'affiche plus pour "
        "soi. Une vérification d'identité affiche toujours la lecture.",
  ),
  saisie('pencil-simple', 'Indicateur de saisie', true, enStrict: false),
  vu('chat-circle-dots', 'Confirmations de lecture', true, enStrict: false),
  apercu(
    'link',
    'Aperçu des liens',
    true,
    enStrict: false,
    info: "Le titre et l'image d'un lien sont préparés sur le téléphone qui l'envoie, puis chiffrés.",
  ),
  ip(
    'shield-check',
    "Masquer l'adresse IP",
    true,
    enStrict: true,
    info:
        "Les appels passent par un relais au lieu d'une liaison directe. L'adresse IP reste masquée et le son reste "
        "chiffré : le relais n'a accès à rien.",
  ),
  demandesNotif(
    'user-plus',
    'Nouvelles demandes',
    true,
    info: 'Désactivé, seul le nombre de demandes augmente, en haut des discussions.',
  ),
  vibrations('vibrate', 'Vibrations', true),
  dessins('image', 'Dessins en fond', true),
  volume(
    'speaker-high',
    'Effacement par volume',
    false,
    info:
        'Cinq appuis rapides sur le bouton de volume bas ouvrent « Tout effacer », même téléphone verrouillé. '
        'Une confirmation est toujours demandée.',
  );

  const Cle(this.icone, this.titre, this.defaut, {this.enStrict, this.info});
  final String icone, titre;
  final bool defaut;
  final bool? enStrict;
  final String? info;
}

enum Choix {
  demandes(
    'user-plus',
    'Demandes de contact',
    ['Tout le monde', 'Personne'],
    0,
    'Personnes autorisées à trouver ce compte et à envoyer une demande, toujours soumise à acceptation. Personne : le '
        "compte est introuvable. L'ajout reste possible par QR code ou par lien.",
    enStrict: 1,
  ),
  groupes(
    'users-three',
    'Invitations aux groupes',
    ['Tout le monde', 'Contacts uniquement'],
    1,
    "Personnes autorisées à proposer d'entrer dans un groupe.",
    enStrict: 1,
  ),
  horsContacts(
    'chat-circle-dots',
    'Messages hors contacts',
    ['Autorisés', 'Contacts uniquement'],
    0,
    "Autorisés : un membre d'un groupe commun peut écrire en privé, sans appeler. Contacts uniquement : une demande de "
        'contact est nécessaire.',
    enStrict: 1,
  ),
  notification(
    'bell',
    'Contenu affiché',
    ['Nom et message', 'Nom uniquement', 'Aucun détail'],
    1,
    "Nom et message : le texte apparaît sur l'écran verrouillé, et le téléphone peut en garder une trace. Un message "
        'protégé ou à vue unique ne montre jamais son contenu. Aucun détail : « Nouveau message » seulement. Réglage '
        'général, modifiable pour chaque personne dans sa fiche.',
    enStrict: 2,
  ),
  son(
    'speaker-high',
    'Son des messages',
    ['Navette', 'Comète', 'Satellite', 'Aucun'],
    0,
    'Joué quand les deux personnes sont dans la discussion. Jamais en mode silencieux ni dans une discussion en sourdine.',
  ),
  horaires(
    'moon',
    'Ne pas déranger',
    ['Désactivé', 'Selon le téléphone', '22 h à 7 h', '23 h à 9 h', 'Personnalisé'],
    1,
    'Selon le téléphone : suit son mode « Ne pas déranger ». Pendant la plage choisie, aucun appel ni son ; tout reste '
        'disponible ensuite.',
  ),
  delai(
    'clock-countdown',
    'Verrouillage automatique',
    ['Immédiat', 'Après 15 min', 'Après 1 h', 'Après 6 h', 'Désactivé'],
    1,
    "Délai sans utiliser l'app, ouverte ou non, avant de redemander Face ID. « Immédiat » : dès que l'app est quittée. "
        "Jamais pendant un appel, un vocal ou une vidéo. En cas d'échec, le code du téléphone ouvre l'app.",
  ),
  ouverture(
    'lock-simple',
    "Méthode d'ouverture",
    ['Face ID', 'Code', 'Face ID et code'],
    0,
    'Méthode demandée pour ouvrir une discussion verrouillée.',
  );

  const Choix(this.icone, this.titre, this.valeurs, this.defaut, this.info, {this.enStrict});
  final String icone, titre, info;
  final List<String> valeurs;
  final int defaut;
  final int? enStrict;
}
