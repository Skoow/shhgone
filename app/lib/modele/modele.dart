import 'dart:typed_data';
import 'dart:ui' show Offset;

import '../theme/couleurs.dart';
import '../theme/theme_cree.dart';
import 'reglages.dart';

/// Une personne : moi, un contact, un membre hors contacts, quelqu'un qui demande.
class Personne {
  const Personne({
    required this.id,
    required this.nom,
    required this.compte,
    this.teinte,
    this.photo,
    this.verifiee = false,
    this.aRevoir = false,
    this.enLigne = false,
    this.favori = false,
    this.confort,
    this.jetable = false,
    this.depuis,
  });

  final String id, nom, compte;

  /// Teinte de l'image par défaut ; tirée de [id] sinon.
  final double? teinte;
  final Uint8List? photo;
  final bool verifiee, aRevoir, enLigne, favori, jetable;

  /// Ses couleurs, s'il est abonné à Confort.
  final Confort? confort;

  /// Création du compte ; rien si elle ne se sait pas, ou pour une identité jetable.
  final DateTime? depuis;

  Personne avec({String? nom, String? compte, bool? favori, bool? verifiee, Uint8List? photo, Confort? confort}) =>
      Personne(
        id: id,
        nom: nom ?? this.nom,
        compte: compte ?? this.compte,
        teinte: teinte,
        photo: photo ?? this.photo,
        verifiee: verifiee ?? this.verifiee,
        aRevoir: aRevoir,
        enLigne: enLigne,
        favori: favori ?? this.favori,
        confort: confort ?? this.confort,
        jetable: jetable,
        depuis: depuis,
      );
}

enum GenreNom { uni, degrade, lettres }

/// Un gros fichier attend sur le serveur, ce temps-là au plus depuis la fin de l'envoi.
const grosFichierGarde = Duration(hours: 6);

/// Ce que chaque offre permet vraiment, le serveur et le moteur le disent ; ceci n'est que l'affiche.
enum Offre {
  confort('Confort', '3,50 €', 7),
  premium('Premium', '5,50 €', 15);

  const Offre(this.nom, this.prix, this.joursMoment);
  final String nom, prix;
  final int joursMoment;
}

class Abonnement {
  const Abonnement(this.offre, this.fin, {this.arrete = false, this.suite});
  final Offre offre;

  /// Renouvelé ce jour-là ; [arrete] : il finit ce jour-là.
  final DateTime fin;
  final bool arrete;

  /// L'offre qui prend la suite ce jour-là.
  final Offre? suite;

  bool get finit => arrete || suite != null;
}

/// Les couleurs d'un abonné, en rangs des teintes de Confort.
class Confort {
  const Confort({this.pastille, this.genre = GenreNom.uni, this.nom = const [], this.fond});
  final int? pastille;
  final GenreNom genre;

  /// Une teinte, deux bouts de dégradé, ou une par lettre ; vide : la couleur ordinaire.
  final List<int> nom;
  final int? fond;
}

enum EtatEnvoi { attente, envoye, recu, vu, echec }

/// Ce qu'un message contient.
sealed class Contenu {
  const Contenu();
}

class Texte extends Contenu {
  const Texte(this.texte);
  final String texte;
}

class Photo extends Contenu {
  const Photo(
    this.image, {
    this.largeur = 232,
    this.hauteur = 164,
    this.vueUnique = false,
    this.mot = '',
    this.film,
    this.muet = false,
    this.video,
    this.ref = '',
    this.gardee = false,
  });

  static const filmMax = Duration(minutes: 5);

  /// La photo, ou la première image d'une vidéo de durée [film].
  final Uint8List? image;
  final Duration? film;

  /// Filmée sans le micro.
  final bool muet;

  /// La vidéo qui vient d'être filmée ; envoyée ou reçue, [ref] la retrouve.
  final Uint8List? video;
  final String ref;
  final double largeur, hauteur;
  final bool vueUnique;
  final String mot;

  /// Écrite sur ce téléphone, à ma demande seulement.
  final bool gardee;

  Photo avec({Uint8List? image, bool? vueUnique, String? mot, bool? gardee}) => Photo(
    image ?? this.image,
    largeur: largeur,
    hauteur: hauteur,
    film: film,
    muet: muet,
    video: video,
    ref: ref,
    vueUnique: vueUnique ?? this.vueUnique,
    mot: mot ?? this.mot,
    gardee: gardee ?? this.gardee,
  );
}

class Vocal extends Contenu {
  const Vocal(
    this.duree,
    this.onde, {
    this.ref = '',
    this.texte = '',
    this.nom = '',
    this.change = false,
    this.repondeur = false,
    this.ecouteUnique = false,
  });
  final Duration duree;

  /// Hauteurs de l'onde, de 0 à 1.
  final List<double> onde;

  /// Écrit sur l'appareil, s'il sait le faire ; nom donné par moi, visible par moi seul.
  final String texte, nom;

  /// Ce qui désigne le son pour la source ; les écrans n'en font rien.
  final String ref;

  /// La voix a été changée avant l'envoi ; laissé sur le répondeur ; effacé après une écoute.
  final bool change, repondeur, ecouteUnique;

  Vocal nomme(String n) => Vocal(
    duree,
    onde,
    ref: ref,
    texte: texte,
    nom: n,
    change: change,
    repondeur: repondeur,
    ecouteUnique: ecouteUnique,
  );
}

/// Le vocal qu'on enregistre, pas encore envoyé.
class Prise {
  const Prise(this.discussion, this.duree, this.onde, {this.enPause = false, this.ecouteUnique = false});
  final String discussion;
  final Duration duree;

  /// Hauteurs de la voix depuis le début, de 0 à 1.
  final List<double> onde;
  final bool enPause, ecouteUnique;

  Prise avec({Duration? duree, List<double>? onde, bool? enPause, bool? ecouteUnique}) => Prise(
    discussion,
    duree ?? this.duree,
    onde ?? this.onde,
    enPause: enPause ?? this.enPause,
    ecouteUnique: ecouteUnique ?? this.ecouteUnique,
  );
}

enum EtatProtege {
  /// Chez moi : parti, ou retenu tant que je n'ai pas jugé la réponse à ma question.
  envoye,
  retenu,

  /// Chez l'autre : une question d'abord, puis fermé, ouvert une fois, ou refusé et effacé.
  question,
  ferme,
  ouvert,
  refuse,
}

/// Ce qu'on devine d'un message fermé.
enum Forme { texte, photo, vocal }

/// Un message qui ne s'ouvre qu'une fois, par la bonne personne.
class Protege extends Contenu {
  const Protege(
    this.etat, {
    this.contenu,
    this.forme = Forme.texte,
    this.question = '',
    this.reponse = '',
    this.essais = 0,
  });
  final EtatProtege etat;

  /// Inconnu de l'écran tant que le message reçu n'est pas ouvert.
  final Contenu? contenu;
  final Forme forme;

  /// La question de l'expéditeur, et la réponse à juger.
  final String question, reponse;

  /// Visages non reconnus, sur [max].
  final int essais;
  static const max = 3;

  Protege avec({EtatProtege? etat, Contenu? contenu, String? question, String? reponse, int? essais}) => Protege(
    etat ?? this.etat,
    contenu: contenu ?? this.contenu,
    forme: forme,
    question: question ?? this.question,
    reponse: reponse ?? this.reponse,
    essais: essais ?? this.essais,
  );
}

class FicheContact extends Contenu {
  const FicheContact(this.personne);
  final Personne personne;
}

class Reponse {
  const Reponse(this.texte, this.votants);
  final String texte;
  final Set<String> votants;
}

class Sondage extends Contenu {
  const Sondage(
    this.question,
    this.reponses, {
    required this.fin,
    required this.ouvert,
    this.plusieurs = false,
    this.cache = false,
    this.inscrits = 0,
    this.total,
  });
  final String question;
  final List<Reponse> reponses;
  final DateTime ouvert, fin;

  /// Plusieurs réponses permises ; résultats cachés jusqu'à la fin.
  final bool plusieurs, cache;
  final int inscrits;

  /// Dit par la source quand elle ne sait pas, ou ne dit pas, qui a voté quoi.
  final int? total;
  int get votants => total ?? {for (final r in reponses) ...r.votants}.length;

  Sondage avec(List<Reponse> r) =>
      Sondage(question, r, fin: fin, ouvert: ouvert, plusieurs: plusieurs, cache: cache, inscrits: inscrits);
}

enum EtatFichier {
  aTelecharger,
  arrive,
  ici,
  rate,

  /// Le mien part.
  envoi,

  /// Le mien, que le serveur garde jusqu'à sa réception.
  attente,

  /// Le mien, que personne n'a téléchargé à temps : à renvoyer.
  perime,

  /// Le mien, qui n'est plus à sa place sur ce téléphone : à choisir de nouveau.
  introuvable,

  /// Le mien, sans place au serveur, ou derrière un autre gros fichier : plus tard.
  plein,
}

/// Fichier choisi sur le téléphone, qui dit où il a été pris.
enum Situe { photo, film }

class Document extends Contenu {
  const Document(
    this.nom,
    this.octets, {
    required this.ref,
    this.etat = EtatFichier.ici,
    this.part = 0,
    this.vueUnique = false,
    this.dossier = '',
    this.fin,
    this.situe,
    this.sansLieu = false,
  });
  final String nom;
  final int octets;

  /// Un gros fichier : le serveur le garde jusque-là, compté depuis l'envoi.
  final DateTime? fin;

  /// Ce qui désigne le fichier pour la source ; les écrans n'en font rien.
  final String ref;
  final EtatFichier etat;

  /// Rien : aucun lieu trouvé, ou un autre genre de fichier, où l'app ne cherche pas.
  final Situe? situe;
  final bool sansLieu;

  /// Part déjà reçue, de 0 à 1.
  final double part;
  final bool vueUnique;

  /// Où il est écrit sur le téléphone ; vide : nulle part, il s'ouvre dans l'app.
  final String dossier;

  Document avec({EtatFichier? etat, double? part, bool? vueUnique, DateTime? fin, bool? sansLieu}) => Document(
    nom,
    octets,
    ref: ref,
    etat: etat ?? this.etat,
    part: part ?? this.part,
    vueUnique: vueUnique ?? this.vueUnique,
    dossier: dossier,
    fin: fin ?? this.fin,
    situe: situe,
    sansLieu: sansLieu ?? this.sansLieu,
  );
}

enum EtatRejoint { demandee, active, refusee, annulee, terminee, rencontre }

/// Deux positions en direct jusqu'à la rencontre. Rien ne part avant l'accord de l'autre.
class Rejoint extends Contenu {
  const Rejoint({this.etat = EtatRejoint.demandee, this.quand});
  static const duree = Duration(hours: 1);
  final EtatRejoint etat;

  /// Active : sa fin, au plus tard. Finie : l'heure où elle l'est.
  final DateTime? quand;
}

/// Un point fixe ou, [direct], ma position tant que je la partage.
class Lieu extends Contenu {
  const Lieu(this.ou, {this.fin});
  final Offset ou;

  /// Suivie en direct jusque-là ; rien : un point fixe.
  final DateTime? fin;
  bool get direct => fin != null;
}

enum EtatVeille { demandee, active, refusee, finie }

/// Un rendez-vous sûr : sans réponse à [fin], qui veille est prévenu et voit où je suis.
class RendezVous extends Contenu {
  const RendezVous(this.lieu, this.fin, {this.etat = EtatVeille.demandee, this.veilleur, this.reponse});
  final String lieu;
  final DateTime fin;
  final EtatVeille etat;

  /// Qui veille ; rien tant que personne du groupe n'a accepté.
  final String? veilleur;

  /// L'heure de « Je vais bien ».
  final DateTime? reponse;

  RendezVous avec({DateTime? fin, EtatVeille? etat, String? veilleur, DateTime? reponse}) => RendezVous(
    lieu,
    fin ?? this.fin,
    etat: etat ?? this.etat,
    veilleur: veilleur ?? this.veilleur,
    reponse: reponse ?? this.reponse,
  );
}

/// Une phrase de l'app elle-même dans la conversation.
class Avis extends Contenu {
  const Avis(this.icone, this.texte, [this.detail = '', this.geste = '']) : fichier = false;

  /// Un gros fichier que j'ai envoyé, effacé du serveur sans avoir été téléchargé.
  const Avis.perdu(this.texte)
    : icone = 'hourglass-medium',
      detail = 'Supprimé, non téléchargé',
      geste = 'Renvoyer',
      fichier = true;
  final String icone, texte, detail;

  /// Nom du seul geste proposé ; vide : aucun.
  final String geste;
  final bool fichier;
}

/// Le thème de l'autre, proposé pour nous deux : une [Teinte] ou un [ThemeCree].
class ThemePropose extends Contenu {
  const ThemePropose(this.theme);
  final Object theme;
}

String nomDuTheme(Object t) => t is ThemeCree ? t.nom : (t as Teinte).nom;

/// Un contenu en quelques mots, pour un aperçu ou une réponse.
String enMots(Contenu c) => switch (c) {
  Texte(:final texte) => texte,
  Photo(:final vueUnique, :final mot, :final film) =>
    vueUnique
        ? '${film == null ? 'Photo' : 'Vidéo'} à vue unique'
        : mot.isNotEmpty
        ? mot
        : film == null
        ? 'Photo'
        : 'Vidéo',
  Vocal(:final nom, :final repondeur, :final ecouteUnique) =>
    nom.isNotEmpty
        ? nom
        : repondeur
        ? 'Répondeur'
        : ecouteUnique
        ? 'Vocal à écoute unique'
        : 'Message vocal',
  Protege() => 'Message protégé',
  FicheContact(:final personne) => 'Contact : ${personne.nom}',
  Sondage(:final question) => question,
  Document(:final nom) => nom,
  Lieu(:final direct) => direct ? 'Position en direct' : 'Lieu',
  Rejoint() => 'On se rejoint',
  RendezVous() => 'Rendez-vous sûr',
  Avis(:final texte) => texte,
  ThemePropose(:final theme) => 'Thème « ${nomDuTheme(theme)} »',
};

class Message {
  const Message({
    required this.id,
    required this.de,
    required this.heure,
    required this.contenu,
    this.etat = EtatEnvoi.vu,
    this.lu,
    this.fin,
    this.duree,
    this.reactions = const {},
    this.epingle,
    this.modifie = false,
    this.repond,
    this.prevu,
    this.garde = false,
    this.haut = false,
    this.coches,
  });

  final String id, de;

  /// Parti ou arrivé avec une demande, avant que la discussion s'ouvre : il se lit, rien de plus.
  static const idPremier = 'premier', premierMax = 200;
  bool get premier => id == idPremier;
  final DateTime heure;
  final Contenu contenu;
  final EtatEnvoi etat;

  /// Quand l'autre, ou tout le groupe, l'a lu ; rien si ça ne se dit pas.
  final DateTime? lu;

  /// Heure d'effacement, connue une fois le message lu, et durée choisie à l'envoi.
  final DateTime? fin;
  final Duration? duree;

  /// Émojis par personne ; à deux, un seul.
  final Map<String, Set<String>> reactions;

  /// Qui l'a épinglé, et jusqu'à quand (24 h).
  final (String par, DateTime fin)? epingle;
  static const dureeEpingle = Duration(hours: 24);

  /// Ce que mesure le contour de l'heure : épinglé, un message tient jusqu'à la fin de son épingle.
  Duration? get tenue => epingle != null && fin == epingle!.$2 ? dureeEpingle : duree;
  final bool modifie;

  /// Le message auquel il répond : de qui, et ses premiers mots.
  final (String de, String texte)? repond;

  /// Il attend encore ici, et partira à cette heure.
  final DateTime? prevu;

  /// Une note née d'une épingle : à gauche, sans dire de qui elle vient.
  final bool garde;

  /// Une note gardée en haut, une seule à la fois.
  final bool haut;

  /// Une note en liste : son texte dit le titre, vide ou non, puis une ligne par case.
  final List<bool>? coches;
  static const lignesMax = 50;
  (String titre, List<(String, bool)>)? get liste {
    final c = coches, t = contenu;
    if (c == null || t is! Texte) return null;
    final [titre, ...lignes] = t.texte.split('\n');
    if (lignes.length != c.length) return null;
    return (titre, [for (final (i, l) in lignes.indexed) (l, c[i])]);
  }

  bool aDroite(String moi) => de == moi && !garde;

  Message avec({
    Contenu? contenu,
    EtatEnvoi? etat,
    DateTime? lu,
    DateTime? fin,
    Map<String, Set<String>>? reactions,
    (String, DateTime)? Function()? epingle,
    bool? modifie,
    bool? haut,
    List<bool>? coches,
  }) => Message(
    id: id,
    de: de,
    heure: heure,
    contenu: contenu ?? this.contenu,
    etat: etat ?? this.etat,
    lu: lu ?? this.lu,
    fin: fin ?? this.fin,
    duree: duree,
    reactions: reactions ?? this.reactions,
    epingle: epingle == null ? this.epingle : epingle(),
    modifie: modifie ?? this.modifie,
    repond: repond,
    prevu: prevu,
    garde: garde,
    haut: haut ?? this.haut,
    coches: coches ?? this.coches,
  );
}

/// Ce que la liste montre d'une discussion : son dernier message, ou une nouvelle de l'app.
class Apercu {
  const Apercu(this.texte, {this.icone, this.etat});
  final String texte;
  final String? icone;
  final EtatEnvoi? etat;
}

/// Avec un membre d'un groupe commun, avant que la discussion s'ouvre : rien d'écrit encore, mon premier message sans
/// réponse, ou le sien, à qui répondre. D'ici là, un seul message chacun, en texte.
enum Debut { neuve, attente, recue }

class Discussion {
  const Discussion({
    required this.id,
    required this.nom,
    required this.apercu,
    required this.heure,
    this.membres = const [],
    this.groupe = false,
    this.canal = false,
    this.nonLus = 0,
    this.epinglee = false,
    this.verrouillee = false,
    this.cachee = false,
    this.systeme = false,
    this.notif,
    this.teinte,
    this.theme,
    this.admins = const {},
    this.invites = const {},
    this.entrees = const [],
    this.membresInvitent = true,
    this.accord = true,
    this.debut,
    this.photo,
    this.dureeProposee = const Duration(hours: 1),
    this.part,
    this.finDans,
    this.duree = const Duration(hours: 1),
  });

  final String id, nom;

  /// « Notes pour moi » : une discussion sans personne en face, à part de la liste.
  static const idNotes = 'notes';
  bool get notes => id == idNotes;
  final Apercu apercu;
  final DateTime heure;

  /// À deux : l'autre seul. Groupe : tout le monde, moi compris.
  final List<Personne> membres;
  final bool groupe, epinglee;

  /// Un groupe où seuls les administrateurs écrivent, choisi à la création. Ses membres ne se voient pas.
  final bool canal;
  bool ecrit(String moi) => !canal || admins.contains(moi);

  /// Verrouillée : s'ouvre avec le visage ou un code. Cachée : ne se voit qu'après le code secret. Sur cet appareil.
  final bool verrouillee, cachee;
  final int nonLus;

  /// La dernière nouvelle vient de l'app, pas d'un message.
  final bool systeme;

  /// Groupe à durée : la part de vie qui reste, de 0 à 1.
  final double? part;

  /// Contact silencieux : temps avant qu'il soit effacé.
  final Duration? finDans;

  /// Durée d'effacement de mes messages, comptée depuis la lecture.
  final Duration duree;

  /// Rang de `Choix.notification`, ou [muette] ; rien : comme pour tout le monde.
  final int? notif;
  static const muette = 3;
  bool get silence => notif == muette;

  /// Son propre thème ; rien : celui de l'app.
  final Teinte? teinte;
  final ThemeCree? theme;
  String get nomTheme => theme?.nom ?? teinte?.nom ?? "Celui de l'app";

  /// Groupe : ses administrateurs, les invités qui n'ont pas répondu, ceux qui demandent à entrer.
  final Set<String> admins;
  final List<Demande> entrees;
  final Set<Personne> invites;

  /// Groupe : chaque membre peut inviter ; un administrateur accepte chaque invité. Par le lien, il accepte toujours.
  final bool membresInvitent, accord;
  final Debut? debut;
  final Uint8List? photo;
  final Duration dureeProposee;

  Discussion avec({
    Apercu? apercu,
    DateTime? heure,
    int? nonLus,
    bool? epinglee,
    bool? verrouillee,
    bool? cachee,
    int? Function()? notif,
    Teinte? Function()? teinte,
    ThemeCree? Function()? theme,
    Duration? duree,
    bool? systeme,
    String? nom,
    List<Personne>? membres,
    Set<String>? admins,
    Set<Personne>? invites,
    List<Demande>? entrees,
    bool? membresInvitent,
    bool? accord,
    Debut? Function()? debut,
    Duration? dureeProposee,
  }) => Discussion(
    id: id,
    nom: nom ?? this.nom,
    apercu: apercu ?? this.apercu,
    heure: heure ?? this.heure,
    membres: membres ?? this.membres,
    groupe: groupe,
    canal: canal,
    nonLus: nonLus ?? this.nonLus,
    epinglee: epinglee ?? this.epinglee,
    verrouillee: verrouillee ?? this.verrouillee,
    cachee: cachee ?? this.cachee,
    systeme: systeme ?? this.systeme,
    notif: notif == null ? this.notif : notif(),
    teinte: teinte == null ? this.teinte : teinte(),
    theme: theme == null ? this.theme : theme(),
    admins: admins ?? this.admins,
    invites: invites ?? this.invites,
    entrees: entrees ?? this.entrees,
    membresInvitent: membresInvitent ?? this.membresInvitent,
    accord: accord ?? this.accord,
    debut: debut == null ? this.debut : debut(),
    photo: photo,
    dureeProposee: dureeProposee ?? this.dureeProposee,
    part: part,
    finDans: finDans,
    duree: duree ?? this.duree,
  );
}

/// Une catégorie de discussions. Les deux automatiques se remplissent seules.
class Categorie {
  const Categorie(this.nom, {this.icone = 0, this.couleur = 0, this.auto, this.discussions = const {}});
  static const max = 6, nomMax = 20;

  /// Listes fermées : le code est le rang plus un, gardé dans le coffre. On ajoute à la fin, on ne change ni ne retire rien.
  static const icones = [
    ('house', 'Maison'),
    ('users-three', 'Famille'),
    ('heart', 'Cœur'),
    ('baby', 'Bébé'),
    ('confetti', 'Fête'),
    ('briefcase', 'Travail'),
    ('graduation-cap', 'Études'),
    ('book-open', 'Livre'),
    ('buildings', 'Ville'),
    ('laptop', 'Ordinateur'),
    ('soccer-ball', 'Football'),
    ('barbell', 'Musculation'),
    ('bicycle', 'Vélo'),
    ('mountains', 'Montagne'),
    ('tent', 'Camping'),
    ('airplane', 'Avion'),
    ('suitcase-rolling', 'Valise'),
    ('train', 'Train'),
    ('car', 'Voiture'),
    ('music-notes', 'Musique'),
    ('guitar', 'Guitare'),
    ('game-controller', 'Jeux'),
    ('film-slate', 'Cinéma'),
    ('camera', 'Photo'),
    ('paint-brush', 'Dessin'),
    ('first-aid-kit', 'Santé'),
    ('hand-heart', 'Entraide'),
    ('handshake', 'Accord'),
    ('paw-print', 'Animaux'),
    ('plant', 'Plante'),
    ('flower', 'Fleur'),
    ('cooking-pot', 'Cuisine'),
    ('fork-knife', 'Restaurant'),
    ('coffee', 'Café'),
    ('wine', 'Vin'),
    ('gift', 'Cadeau'),
    ('shopping-bag', 'Courses'),
    ('coins', 'Argent'),
    ('scales', 'Justice'),
    ('wrench', 'Bricolage'),
    ('lightbulb', 'Idée'),
    ('sun', 'Soleil'),
    ('star', 'Étoile'),
    ('chat-circle-dots', 'Conversation'),
    ('users', 'Groupe'),
  ];

  /// Nom, teinte et force.
  static const couleurs = [
    ('Bleu', 258.0, 1.0),
    ('Violet', 300.0, 1.0),
    ('Rose', 350.0, 1.0),
    ('Orange', 52.0, 1.0),
    ('Ambre', 84.0, 1.0),
    ('Vert', 150.0, 1.0),
    ('Turquoise', 195.0, 1.0),
    ('Gris', 260.0, 0.0),
  ];

  final String nom;

  /// 0, ou un code d'une version à venir : rien de choisi.
  final int icone, couleur;
  final TypeAuto? auto;
  final Set<String> discussions;

  String get dessin => icone > 0 && icone <= icones.length ? icones[icone - 1].$1 : auto?.icone ?? 'tag';
  int get teinte => couleur > 0 && couleur <= couleurs.length ? couleur : auto?.couleur ?? couleurs.length;

  Categorie avec({required Set<String> discussions}) =>
      Categorie(nom, icone: icone, couleur: couleur, auto: auto, discussions: discussions);

  bool contient(Discussion d) => switch (auto) {
    null => discussions.contains(d.id),
    TypeAuto.personnes => !d.groupe,
    TypeAuto.groupes => d.groupe,
  };
}

enum TypeAuto {
  personnes('Conversations', 'chat-circle-dots', 1),
  groupes('Groupes', 'users', 2);

  const TypeAuto(this.nom, this.icone, this.couleur);
  final String nom, icone;
  final int couleur;
}

enum SensAppel { entrant, sortant, manque, repondeur }

class Appel {
  const Appel({
    required this.id,
    required this.avec,
    required this.sens,
    required this.heure,
    this.duree = Duration.zero,
    this.video = false,
    this.neuf = false,
    this.enregistrement,
  });

  final String id;

  /// La discussion où l'appel a eu lieu.
  final String avec;
  final SensAppel sens;
  final DateTime heure;
  final Duration duree;
  final bool video, neuf;
  final Vocal? enregistrement;

  Appel change({bool? neuf, Vocal? Function()? enregistrement}) => Appel(
    id: id,
    avec: avec,
    sens: sens,
    heure: heure,
    duree: duree,
    video: video,
    neuf: neuf ?? this.neuf,
    enregistrement: enregistrement == null ? this.enregistrement : enregistrement(),
  );
}

enum EtatDirect { entrant, sonne, enCours, sansReponse }

/// Rien ne s'enregistre avant l'accord de tous : [attend] le leur, [demande] le mien. [refuse] vaut pour tout l'appel.
enum Enregistre { non, attend, demande, parMoi, parAutre, refuse }

/// L'appel en cours, un seul à la fois.
class AppelDirect {
  const AppelDirect({
    required this.avec,
    required this.etat,
    required this.gens,
    this.attendus = const {},
    this.injoignables = const {},
    this.debut,
    this.video = false,
    this.hautParleur = false,
    this.coupe = false,
    this.camera = false,
    this.voix,
    this.repondeur,
    this.enregistre = Enregistre.non,
    this.qui,
  });

  /// La discussion d'où part l'appel.
  final String avec;
  final EtatDirect etat;

  /// Les autres, sans moi ; ceux qui n'ont pas décroché ; ceux dont le téléphone ne sonne pas.
  final List<Personne> gens;
  final Set<String> attendus, injoignables;
  final DateTime? debut;

  /// Demandé en vidéo ; ma caméra, elle, ne s'allume que par moi.
  final bool video, hautParleur, coupe, camera;

  /// Ma voix pour cet appel. Depuis quand je parle au répondeur, sans réponse.
  final Voix? voix;
  final DateTime? repondeur;

  final Enregistre enregistre;

  /// Qui demande à enregistrer, qui enregistre, ou qui a refusé que j'enregistre.
  final String? qui;

  AppelDirect change({
    EtatDirect? etat,
    List<Personne>? gens,
    Set<String>? attendus,
    DateTime? debut,
    bool? hautParleur,
    bool? coupe,
    bool? camera,
    Voix? Function()? voix,
    DateTime? repondeur,
    (Enregistre, String?)? enregistre,
  }) => AppelDirect(
    avec: avec,
    etat: etat ?? this.etat,
    gens: gens ?? this.gens,
    attendus: attendus ?? this.attendus,
    injoignables: injoignables,
    debut: debut ?? this.debut,
    video: video,
    hautParleur: hautParleur ?? this.hautParleur,
    coupe: coupe ?? this.coupe,
    camera: camera ?? this.camera,
    voix: voix == null ? this.voix : voix(),
    repondeur: repondeur ?? this.repondeur,
    enregistre: enregistre?.$1 ?? this.enregistre,
    qui: enregistre == null ? qui : enregistre.$2,
  );
}

/// [masque] : signalé, plus montré à personne ; [retire] : par décision, pour de bon.
enum EtatMoment { visible, masque, retire }

enum Contestation { aucune, attend, repondue }

/// Ce que donne une publication ; [coupee] : le réseau a manqué, elle se reprend où elle en était.
enum Publication { faite, coupee, limite, plein, refusee }

/// Une photo à l'écran quelques secondes, effacée partout à sa fin. Privée : tous mes contacts, ou une catégorie.
class Moment {
  const Moment({
    required this.id,
    required this.image,
    required this.heure,
    required this.fin,
    this.legende = '',
    this.film,
    this.instant = true,
    this.modifie = false,
    this.pour = const [],
    this.public = false,
    this.vus = const [],
    this.etat = EtatMoment.visible,
    this.motif,
    this.contestation = Contestation.aucune,
  });
  static const parJour = 10, filmMax = Duration(minutes: 3);

  /// Pourquoi un Moment public se signale ; les numéros sont ceux du serveur.
  static const motifs = {
    4: 'Contenu sexuel',
    7: 'Violence ou menaces',
    1: 'Haine ou harcèlement',
    enfant: 'Danger pour un enfant',
    8: 'Photo de moi sans mon accord',
    6: 'Autre',
  };
  static const enfant = 5;

  final String id, legende;

  /// La photo, ou la première image d'une vidéo. Rien : plus lisible, même pour moi, ou vidéo pas encore ouverte.
  final Uint8List? image;

  /// Durée d'une vidéo ; nulle tant qu'elle n'est pas ouverte.
  final Duration? film;
  final DateTime heure, fin;
  Duration get ecran => film ?? const Duration(seconds: 5);

  /// Prise à l'instant dans l'app ; retouchée ensuite.
  final bool instant, modifie;

  /// Les miens : visibles par tout le monde, sinon par ces catégories ou, sans aucune, tous mes contacts.
  final bool public;
  final List<String> pour;
  final List<(Personne, DateTime)> vus;

  /// Les miens publics ; [motif] : pourquoi il n'est plus visible.
  final EtatMoment etat;
  final int? motif;
  final Contestation contestation;

  /// L'image arrivée.
  Moment avec(Uint8List image) => Moment(
    id: id,
    image: image,
    heure: heure,
    fin: fin,
    film: film,
    instant: instant,
    public: public,
    etat: etat,
    motif: motif,
    contestation: contestation,
  );

  Moment montreA(List<String> pour, {bool public = false}) => Moment(
    id: id,
    image: image,
    heure: heure,
    fin: fin,
    legende: legende,
    film: film,
    instant: instant,
    modifie: modifie,
    pour: pour,
    public: public,
    vus: vus,
  );
}

/// Ce qu'on voit en ouvrant l'app : la bienvenue, la porte à déverrouiller, ou les discussions.
enum Porte { bienvenue, verrouillee, ouverte }

/// Ce que donne une connexion ; [code] : le compte est sur un autre téléphone, qui doit donner un code.
enum Connexion { ouverte, code, refusee, horsLigne }

/// Ce que devient une demande à quelqu'un trouvé par son nom ou son lien.
enum Ajout { partie, deja, absent, refusee, pleine, tropDeDemandes, horsLigne }

/// Un lien d'entrée d'un groupe ; [unique] : pour une personne, il meurt une fois utilisé. [nom] : pour moi seul, vide
/// si un autre administrateur l'a créé.
typedef LienGroupe = ({String lien, DateTime fin, bool unique, String nom});

final _lien = RegExp(r'/i#([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])');

/// Les 22 caractères d'un lien de contact, où qu'il soit dans [texte].
String? codeDeLien(String texte) => _lien.firstMatch(texte)?[1];

final _lienGroupe = RegExp(r'/g#([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])');
String? codeDeGroupe(String texte) => _lienGroupe.firstMatch(texte)?[1];

/// Un QR code prêt à dessiner : `cote` × `cote` cases, ligne par ligne.
/// Le logo couvre son milieu : le code doit porter la correction d'erreurs la plus forte (H).
class CodeQr {
  const CodeQr(this.cote, this.cases);
  final int cote;
  final List<bool> cases;
}

class Demande {
  const Demande(this.personne, this.mot, {this.groupe, this.parLien});
  final Personne personne;
  final String mot;

  /// Le nom du lien par lequel elle arrive, s'il en a un.
  final String? parLien;

  /// Invitation dans un groupe, sinon demande de contact.
  final Discussion? groupe;
}

class Identite {
  const Identite(
    this.personne,
    this.etiquette,
    this.couleur, {
    this.nonLus = 0,
    this.fin,
    this.vie,
    this.prolongee = 0,
    this.horsLigne = false,
    this.silence,
  });
  final Personne personne;
  final String etiquette;
  final int couleur, nonLus;

  /// Jetable : quand elle s'efface, et combien de temps elle vit en tout.
  final DateTime? fin;
  final Duration? vie;

  /// Une seule fois, de sept jours.
  final int prolongee;
  static const semaine = Duration(days: 7), prolongations = 1;

  /// Hors ligne : rien n'arrive. Jamais la première, qui a « Ne pas déranger ».
  final bool horsLigne;

  /// « Ne pas déranger » : jusqu'à quand, ou [toujours].
  final DateTime? silence;
  static final toujours = DateTime(9999);

  Identite prolonge() => Identite(
    personne,
    etiquette,
    couleur,
    nonLus: nonLus,
    fin: fin!.add(semaine),
    vie: vie! + semaine,
    prolongee: prolongee + 1,
    horsLigne: horsLigne,
    silence: silence,
  );

  Identite avec({Personne? personne, int? couleur, int? nonLus, bool? horsLigne, DateTime? Function()? silence}) =>
      Identite(
        personne ?? this.personne,
        etiquette,
        couleur ?? this.couleur,
        nonLus: nonLus ?? this.nonLus,
        fin: fin,
        vie: vie,
        prolongee: prolongee,
        horsLigne: horsLigne ?? this.horsLigne,
        silence: silence == null ? this.silence : silence(),
      );
}
