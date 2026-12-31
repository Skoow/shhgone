import 'dart:typed_data';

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
  });

  final String id, nom, compte;

  /// Teinte de l'image par défaut ; tirée de [id] sinon.
  final double? teinte;
  final Uint8List? photo;
  final bool verifiee, aRevoir, enLigne, favori, jetable;

  /// Ses couleurs, s'il est abonné à Confort.
  final Confort? confort;

  Personne avec({bool? favori, bool? verifiee}) => Personne(
    id: id,
    nom: nom,
    compte: compte,
    teinte: teinte,
    photo: photo,
    verifiee: verifiee ?? this.verifiee,
    aRevoir: aRevoir,
    enLigne: enLigne,
    favori: favori ?? this.favori,
    confort: confort,
    jetable: jetable,
  );
}

enum GenreNom { uni, degrade, lettres }

/// Les couleurs d'un abonné, en rangs des teintes de Confort.
class Confort {
  const Confort({this.pastille = 0, this.genre = GenreNom.uni, this.nom = const [], this.fond});
  final int pastille;
  final GenreNom genre;

  /// Une teinte, deux bouts de dégradé, ou une par lettre ; vide : la couleur ordinaire.
  final List<int> nom;
  final int? fond;
}

enum EtatEnvoi { attente, envoye, recu, vu }

/// Ce qu'un message contient.
sealed class Contenu {
  const Contenu();
}

class Texte extends Contenu {
  const Texte(this.texte);
  final String texte;
}

class Photo extends Contenu {
  const Photo(this.image, {this.largeur = 232, this.hauteur = 164, this.vueUnique = false});
  final Uint8List? image;
  final double largeur, hauteur;
  final bool vueUnique;
}

class Vocal extends Contenu {
  const Vocal(this.duree, this.onde);
  final Duration duree;

  /// Hauteurs de l'onde, de 0 à 1.
  final List<double> onde;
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
    this.plusieurs = false,
    this.cache = false,
    this.inscrits = 0,
  });
  final String question;
  final List<Reponse> reponses;
  final DateTime fin;

  /// Plusieurs réponses permises ; résultats cachés jusqu'à la fin.
  final bool plusieurs, cache;
  final int inscrits;

  int get votants => {for (final r in reponses) ...r.votants}.length;
}

/// Une phrase de l'app elle-même dans la conversation.
class Avis extends Contenu {
  const Avis(this.icone, this.texte);
  final String icone, texte;
}

class Message {
  const Message({
    required this.id,
    required this.de,
    required this.heure,
    required this.contenu,
    this.etat = EtatEnvoi.vu,
    this.fin,
    this.duree,
    this.reactions = const {},
    this.epingle = false,
    this.modifie = false,
  });

  final String id, de;
  final DateTime heure;
  final Contenu contenu;
  final EtatEnvoi etat;

  /// Heure d'effacement, connue une fois le message lu, et durée choisie à l'envoi.
  final DateTime? fin;
  final Duration? duree;

  /// Émoji par personne.
  final Map<String, String> reactions;
  final bool epingle, modifie;

  Message avec({
    Contenu? contenu,
    EtatEnvoi? etat,
    DateTime? fin,
    Map<String, String>? reactions,
    bool? epingle,
    bool? modifie,
  }) => Message(
    id: id,
    de: de,
    heure: heure,
    contenu: contenu ?? this.contenu,
    etat: etat ?? this.etat,
    fin: fin ?? this.fin,
    duree: duree,
    reactions: reactions ?? this.reactions,
    epingle: epingle ?? this.epingle,
    modifie: modifie ?? this.modifie,
  );
}

/// Ce que la liste montre d'une discussion : son dernier message, ou une nouvelle de l'app.
class Apercu {
  const Apercu(this.texte, {this.icone, this.etat});
  final String texte;
  final String? icone;
  final EtatEnvoi? etat;
}

class Discussion {
  const Discussion({
    required this.id,
    required this.nom,
    required this.apercu,
    required this.heure,
    this.membres = const [],
    this.groupe = false,
    this.nonLus = 0,
    this.epinglee = false,
    this.systeme = false,
    this.silence = false,
    this.part,
    this.finDans,
    this.duree = const Duration(days: 1),
  });

  final String id, nom;
  final Apercu apercu;
  final DateTime heure;

  /// À deux : l'autre seul. Groupe : tout le monde, moi compris.
  final List<Personne> membres;
  final bool groupe, epinglee, silence;
  final int nonLus;

  /// La dernière nouvelle vient de l'app, pas d'un message.
  final bool systeme;

  /// Groupe à durée : la part de vie qui reste, de 0 à 1.
  final double? part;

  /// Contact silencieux : temps avant qu'il soit effacé.
  final Duration? finDans;

  /// Durée d'effacement de mes messages.
  final Duration duree;

  Discussion avec({
    Apercu? apercu,
    DateTime? heure,
    int? nonLus,
    bool? epinglee,
    bool? silence,
    Duration? duree,
    bool? systeme,
  }) => Discussion(
    id: id,
    nom: nom,
    apercu: apercu ?? this.apercu,
    heure: heure ?? this.heure,
    membres: membres,
    groupe: groupe,
    nonLus: nonLus ?? this.nonLus,
    epinglee: epinglee ?? this.epinglee,
    systeme: systeme ?? this.systeme,
    silence: silence ?? this.silence,
    part: part,
    finDans: finDans,
    duree: duree ?? this.duree,
  );
}

/// Une catégorie de discussions. Les deux automatiques se remplissent seules.
class Categorie {
  const Categorie(this.nom, {this.auto, this.discussions = const {}});
  static const max = 8;
  final String nom;
  final TypeAuto? auto;
  final Set<String> discussions;

  bool contient(Discussion d) => switch (auto) {
    null => discussions.contains(d.id),
    TypeAuto.personnes => !d.groupe,
    TypeAuto.groupes => d.groupe,
  };
}

enum TypeAuto { personnes, groupes }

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
}

class Demande {
  const Demande(this.personne, this.mot, {this.groupe});
  final Personne personne;
  final String mot;

  /// Invitation dans un groupe, sinon demande de contact.
  final Discussion? groupe;
}

class Identite {
  const Identite(this.personne, this.etiquette, this.couleur, {this.nonLus = 0, this.fin});
  final Personne personne;
  final String etiquette;
  final int couleur, nonLus;
  final DateTime? fin;
}
