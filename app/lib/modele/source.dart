import 'package:flutter/foundation.dart';

import 'camera.dart';
import 'carte.dart';
import 'modele.dart';
import 'reglages.dart';
import 'sursis.dart' show Sursis;
import '../theme/couleurs.dart';
import '../theme/theme_cree.dart';

enum Piece { photo, galerie }

/// Montre de quoi taper un code et rend vrai dès que [bon] l'accepte.
typedef DemandeCode = Future<bool> Function(Future<bool> Function(String code) bon);

/// Ce que l'hôte peut ne pas savoir faire encore. Pas branché : aucun écran n'en montre le bouton.
enum Fonction {
  // dans une discussion
  photos,

  /// Un mot sous la photo.
  motPhoto,
  telechargePhoto,

  /// Dire à l'autre qu'une photo ou une vidéo est prise à l'instant.
  instant,

  /// Filmer et regarder.
  videos,

  /// Choisir une vidéo dans la galerie.
  galerieVideo,
  camera,
  vocaux,
  vueUnique,
  documents,
  lieux,
  rejoint,
  fiches,
  sondages,
  rendezVous,
  programme,
  protege,
  // groupes et personnes
  groupes,
  canaux,
  lienGroupe,
  coupeLien,
  groupeEphemere,
  comptesCaches,
  demandeMot,
  horsContacts,
  signalement,
  verification,
  scanner,
  // la liste des discussions
  notes,

  /// Garder une note en haut, listes à cocher.
  rangeNotes,

  /// Au bout de l'épingle, le message entre dans les notes de qui l'a posée.
  gardeEpingle,
  archives,
  nettoyage,
  suppression,
  verrou,
  cachees,
  // appels, Moments, carte
  appels,
  repondeur,
  enregistrement,

  /// Ceux de mes contacts, et les miens pour eux.
  moments,

  /// Ceux que tout le monde peut voir.
  momentsPublics,
  contesteMoment,
  carte,
  // le compte
  nom,
  photoProfil,
  codeQr,
  changeCompte,
  revoirClef,
  identites,
  // les réglages
  confort,
  voix,
  themes,
  memeTheme,
  notifications,
  presence,
  liens,
  volume,
}

/// [tardive] : fait après avoir été dit raté. [enAppel] : refusé tant qu'un appel est en cours.
enum Suite { attente, faite, ratee, tardive, enAppel }

/// [fin] : le jour où le compte est effacé, rien s'il l'est déjà.
typedef Bannissement = ({String motif, DateTime? fin});

/// Ce que le téléphone ne donne qu'avec l'accord de la personne.
enum Acces { camera, micro }

/// Refusé : le système peut le redemander, [encore], ou seuls ses [reglages] le redonnent.
enum Accord { oui, encore, reglages }

/// Tout ce que les écrans lisent et demandent. Le moteur le fournit ; `essai/` le joue en mémoire.
/// Les écrans n'écrivent rien eux-mêmes : ils demandent, puis relisent quand la source prévient.
abstract class Source extends ChangeNotifier {
  /// L'hôte y ajoute une fonction le jour où elle marche vraiment, jamais avant.
  Set<Fonction> get branchees => const {};
  bool sait(Fonction f) => branchees.contains(f);

  /// Le serveur ne répond plus.
  bool get horsReseau => false;

  /// Le serveur ne connaît plus ce compte : rien ne part ni n'arrive.
  bool get sansCompte => false;

  /// Le compte existe peut-être encore, mais ce téléphone doit se reconnecter.
  bool get sessionFinie => false;

  /// Rien : pas banni.
  Bannissement? get banni => null;

  /// Plus rien de ce compte ne se montre.
  bool get compteFini => porte != Porte.bienvenue && (banni != null || sansCompte);

  /// Appelé pour un geste sans écran à lui : s'il tarde, puis quand il est fait ou raté.
  void Function(Suite)? suite;

  /// L'heure du serveur, seule qui compte.
  DateTime get maintenant;

  Personne get moi;
  List<Identite> get identites;
  Reglages get reglages;
  void regle(Reglages r);

  List<Personne> get contacts;
  List<Demande> get demandes;
  void repondsDemande(Demande d, {required bool accepte});
  void favori(String id, bool oui);

  /// Demande un contact ; il apparaît une fois la demande acceptée.
  /// Faux : pas partie.
  Future<bool> demande(Personne p);
  bool demandee(String id);

  /// Garde dans mes contacts quelqu'un qui n'y était pas, d'une discussion déjà commencée ; chez moi seulement.
  Future<bool> adopte(String id) async => false;

  List<Discussion> get discussions;
  List<Categorie> get categories;
  void rangeCategories(List<Categorie> l);
  Discussion? discussion(String id);

  /// Prépare une discussion avec quelqu'un d'un groupe commun, même hors contacts ; faux si elle est refusée.
  bool commence(String membre) => discussion(membre) != null;
  Personne? personne(String id);

  /// Des messages plus anciens arrivent dans [messages]. Faux : il n'y en a plus.
  Future<bool> remonte(String discussion) async => false;
  void marqueLue(String discussion);
  void epingleDiscussion(String discussion, bool oui);
  void changeDuree(String discussion, Duration d);

  /// Rien : comme le reste de l'app.
  void changeNotif(String discussion, int? rang);
  void changeTeinte(String discussion, Teinte? t);

  List<Message> messages(String discussion);

  /// Ce qui est tapé et pas encore envoyé, sur cet appareil seulement.
  String brouillon(String discussion);
  void gardeBrouillon(String discussion, String texte);
  void ecris(String discussion, Contenu c, {String? repond});

  /// Faux : rien n'est parti.
  Future<bool> envoiePhoto(String discussion, Photo p) async {
    ecris(discussion, p);
    return true;
  }

  /// Choisie dans la galerie, elle se revoit avant de partir par [envoiePhoto]. Rien : abandonné.
  Future<Photo?> choisisPhoto() async => null;

  /// Faux : la personne n'a pas permis la caméra.
  /// Demande cet accès au système s'il le peut encore ; sans [demande], le lit seulement.
  Future<Accord> accorde(Acces a, {bool demande = true}) async => Accord.oui;

  /// Rien : aucune caméra ne répond. [max] : durée de la plus longue vidéo.
  Future<Camera?> ouvreCamera(Duration max) async => null;

  /// La vidéo de [p] ; rien : elle n'est plus là, ou ne se lit pas.
  Future<Lecteur?> ouvreVideo(Photo p) async => null;

  /// Celle d'un Moment de cette [personne], déjà listé.
  Future<Lecteur?> ouvreMoment(String personne, Moment m) async => null;

  /// Le micro n'est ouvert que de [prendsVocal] à la pause, à l'envoi ou à l'abandon.
  ValueListenable<Prise?> get prise => _sansPrise;
  static final _sansPrise = ValueNotifier<Prise?>(null);

  /// Faux : la personne n'a pas permis le micro.
  Future<bool> prendsVocal(String discussion) async => false;
  void pauseVocal(bool oui) {}
  void uneEcoute(bool oui) {}

  /// Abandonné, il peut encore revenir, en pause, tant qu'on n'en prend pas un autre.
  void jetteVocal() {}
  void remetsVocal() {}

  /// Ferme le micro et rend ce qui a été dit, avec [voix] ou, sinon, la voix des réglages.
  Vocal finisVocal({Voix? voix}) => const Vocal(Duration.zero, []);

  /// Fait entendre un vocal à partir de [de] ; faux : il n'est pas là. Un seul à la fois.
  Future<bool> joueVocal(Vocal v, Duration de, double vitesse) async => true;
  void arreteVocal() {}

  /// Reste sur ce téléphone et part à [quand] ; l'autre reçoit un message ordinaire.
  void programme(String discussion, Contenu c, DateTime quand, {String? repond}) {}

  /// Ouvert une seule fois. Sans [question], la source n'accepte que pour une personne vérifiée ; avec, [c] ne
  /// quitte ce téléphone qu'une fois la réponse acceptée par [jugeReponse].
  void protege(String discussion, Contenu c, {String question = '', String? repond}) {}
  void jugeReponse(String discussion, String message, {required bool accepte}) {}
  void reponds(String discussion, String message, String reponse) {}

  /// Demande le visage ou le code du téléphone. La source compte les essais et efface au dernier.
  Future<void> ouvreProtege(String discussion, String message) async {}

  /// Comme un nouveau message : [message], qui n'est pas parti ; sinon tous ceux effacés sans avoir été vus.
  void renvoie(String discussion, [String? message]);

  /// Refusé (faux) si le message a déjà été lu.
  bool modifie(String discussion, String message, String texte);
  void efface(String discussion, String message, {required bool partout});

  /// Liens d'un groupe, ou mes notes : partis des listes aussitôt, effacés après [Sursis.delai] si rien n'annule, même
  /// l'app tuée ou sans réseau entre-temps.
  void supprime(String ou, Iterable<String> quoi) {}
  void annuleSuppression(String ou, Iterable<String> quoi) {}

  /// Encore là : la suppression attend le réseau.
  bool suppressionAttend(String ou, String quoi) => false;
  void nomme(String discussion, String message, String nom);

  /// Redire la même réaction la retire.
  void reagis(String discussion, String message, String emoji);
  void epingle(String discussion, String message, bool oui);
  void gardeNote(String note, bool oui) {}

  /// Une note en liste, neuve sans [note] : son titre, vide ou non, et ses lignes.
  void poseListe(String titre, List<(String, bool)> lignes, {String? note}) {}
  void cocheNote(String note, int rang, bool oui) {}
  void vote(String discussion, String message, int reponse);

  // --- groupes : le serveur refuse ce qui demande d'être administrateur.

  /// Rend l'identifiant du groupe créé ; rien : pas créé. [vie] : il s'efface chez tous à la fin.
  Future<String?> creeGroupe(String nom, Set<String> membres, {Duration? vie, bool cacheComptes = false});
  void renommeGroupe(String groupe, String nom);
  void proposeDuree(String groupe, Duration d);
  void invite(String groupe, Set<String> personnes);
  void repondsEntree(String groupe, Demande d, {required bool accepte});
  void administre(String groupe, String personne, bool oui);
  void retire(String groupe, String personne);
  void quitte(String groupe);

  void regleGroupe(String groupe, {bool? membresInvitent, bool? accord}) {}

  /// Les liens d'entrée, le plus récent d'abord ; chacun ne donne qu'une demande à accepter. Vide si je ne suis pas
  /// administrateur.
  List<LienGroupe> liensGroupe(String groupe) => const [];
  int get liensMax => 20;

  /// Rien : refusé.
  Future<LienGroupe?> creeLien(String groupe, Duration duree, {bool unique = false, String nom = ''}) async => null;
  Future<bool> nommeLien(String groupe, String lien, String nom) async => false;

  /// Le groupe au bout d'un lien, avant de demander ; ou ce qui empêche de l'ouvrir.
  Future<({String id, String nom, Ajout? refus})> ouvreGroupe(String code) async =>
      (id: '', nom: '', refus: Ajout.absent);
  Future<Ajout> demandeGroupe(String code) async => Ajout.refusee;

  /// Les groupes à qui j'ai demandé d'entrer, sans réponse encore.
  List<({String id, String nom})> get attentesGroupe => const [];

  // --- personnes

  /// Bloquer efface la discussion des deux côtés et vaut pour toutes les identités de la personne.
  /// Faux : refusé, ou pas de réponse à temps. [tard] : bloqué quand même, après coup.
  Future<bool> bloque(String id, {void Function()? tard});
  void debloque(String id);
  List<(Personne, DateTime)> get bloques;
  void signale(String id, String motif, String texte);

  /// Demande de contact à qui porte ce nom de compte, ou a donné ce lien.
  Future<Ajout> ajoute(String texte);

  /// Une personne dit l'avoir reconnue. Faux : rien n'est retenu (pas de réseau, ou aucun message
  /// venu de son téléphone d'aujourd'hui).
  Future<bool> verifie(String id);

  // --- appel : le micro ne s'ouvre qu'une fois l'appel lancé ou décroché.
  AppelDirect? get appel;
  void appelle(String discussion, {bool video = false});
  void decroche();

  /// Refuse, annule ou quitte, selon le moment.
  void raccroche();
  void hautParleur(bool oui);
  void coupeMicro(bool oui);
  void camera(bool oui);
  void ajouteAppel(String personne);

  /// Demande d'abord l'accord de chacun ; ensuite, chacun l'entend et le voit. Un seul refus arrête tout, efface tout, et vaut pour tout l'appel.
  void enregistreAppel(bool oui) {}
  void accepteEnregistrement() {}
  void refuseEnregistrement() {}

  /// La force de la voix de quelqu'un en ce moment, de 0 à 1 ; lue à chaque image.
  double voix(String personne);

  // --- entrer dans l'app
  /// L'app vient d'être quittée ou de revenir : rien ne se montre avant de savoir s'il faut la verrouiller.
  bool get voilee => false;
  Porte get porte;

  /// Le compte que ce téléphone connaît déjà, jusqu'à « Se déconnecter ».
  Personne? get connu;

  /// Le téléphone a perdu les clés de ce qu'il gardait : il faut se reconnecter.
  bool get clesPerdues => false;

  /// Faux si le nom est pris ou réservé ; rien : le serveur n'a pas répondu.
  Future<bool?> compteLibre(String compte);

  /// Crée la passkey puis le compte ; rend la clé de récupération, montrée une seule fois. Rien : refusé ou abandonné.
  Future<String?> creeCompte(String compte);

  /// Fin de la création : l'app s'ouvre.
  void clefGardee();

  /// Avec la passkey ; [autre] laisse le téléphone proposer un autre compte.
  Future<Connexion> entre({bool autre = false});
  Future<Connexion> entreAvecClef(String clef);

  /// Après [Connexion.code], le code donné par l'ancien téléphone. De nouveau [Connexion.code] : faux, à
  /// retaper ; [Connexion.refusee] : la connexion est à refaire.
  Future<Connexion> entreAvecCode(String code);

  // --- compte
  /// Remplace la clé de récupération et rend la nouvelle ; l'ancienne ne vaut plus rien. Pas [confirmee] : la réponse
  /// du serveur s'est perdue, une seule des deux ouvre le compte. Rien : refusé, l'ancienne sert toujours.
  Future<({String cle, bool confirmee})?> changeClef();

  /// Celle du compte ouvert, après [prouve].
  Future<String?> maClef() async => null;

  /// Un code à taper sur le nouveau téléphone, valable deux minutes.
  Future<String> codeTelephone();
  void renomme(String nom);

  /// Un lien neuf, à usage unique, valable 24 h ; un QR code neuf, d'une minute. Rien : pas de réseau.
  Future<String?> monLien();

  /// Jusqu'à quand mon dernier lien peut servir ; rien : aucun. [coupeLien] l'annule.
  DateTime? get lienFin => null;

  /// Demande au serveur ce qu'il vaut encore : il a pu servir. Faux : pas de réseau.
  Future<bool> relitLien() async => true;
  Future<bool> coupeLien() async => true;
  Future<CodeQr?> monCode();

  /// Demande la passkey (visage, empreinte ou code du téléphone) avant une page ou un geste sensible.
  Future<bool> prouve();

  /// Faux si le serveur refuse le nom : pris, réservé, ou trop de changements.
  Future<bool> changeCompte(String compte);

  /// Faux : pas fait, ou pas en entier.
  Future<bool> effaceTout();
  Future<bool> supprimeCompte();
  void deconnecte();

  // --- Moments : le serveur compte ceux du jour et les efface à leur fin.
  /// Ceux de mes contacts, encore visibles, du plus ancien au plus récent pour chacun.
  List<(Personne, List<Moment>)> get moments;
  List<Moment> get mesMoments;
  int get momentsDuJour;
  bool momentsVus(String personne);
  void momentRegarde(String personne, String moment);

  /// Une photo prise ou choisie, sans l'envoyer. Rien : abandonné.
  Future<Uint8List?> image(Piece p);
  Future<Publication> partageMoment(
    Photo p, {
    required String legende,
    required bool instant,
    required bool modifie,
    List<String> pour = const [],
    bool public = false,
  });

  /// Après [Publication.coupee] seulement, sans rien renvoyer de ce qui est déjà arrivé.
  Future<Publication> reprendsMoment() async => Publication.refusee;

  /// Relit les Moments publics de cette personne, ou les miens ; [momentsPublics] ou [mesMoments] suit.
  void chercheMoments(String personne) {}

  /// Ceux que n'importe qui peut voir, dont l'image est arrivée, du plus ancien au plus récent.
  List<Moment> momentsPublics(String personne) => const [];

  /// [motif] : clé de [Moment.motifs]. Faux : pas signalé, et [peutSignaler] dit s'il en reste aujourd'hui.
  Future<bool> signaleMoment(String personne, String moment, int motif) async => false;

  /// Une seule fois par Moment.
  Future<bool> contesteMoment(String moment, String texte) async => false;
  void montreMoment(String moment, List<String> pour, {bool public = false});

  /// Combien de temps un Moment reste visible : le serveur le dit, selon l'offre.
  Duration get vieMoment => const Duration(days: 3);

  /// Faux : pas effacé chez les autres.
  Future<bool> effaceMoment(String moment);
  void repondsMoment(String personne, Moment m, String texte);

  /// Un contact voit ma position en direct.
  bool partageVers(String id);

  /// Faux : rien n'a changé.
  Future<bool> partage(String id, bool oui);

  /// Ma position suivie dans cette discussion, pour un temps, sans lien avec [partage] : elle s'arrête d'elle-même.
  void suisMoi(String discussion, Duration pendant) {}
  void arreteSuivi(String discussion, String message) {}

  // --- carte : une position n'arrive que si la personne la partage.
  Fond get fond;
  Position? position(String personne);
  List<Cercle> get cercles;

  /// Un membre nouveau reçoit une demande, et n'entre que s'il l'accepte.
  void rangeCercles(List<Cercle> l);

  List<Endroit> get endroits;
  void poseEndroit(Endroit e);
  void retireEndroit(String id);

  /// Chercher quelqu'un en cas de danger : rien ne vaut avant l'accord de l'autre.
  Urgence urgence(String personne);
  Future<bool> accordeUrgence(String personne, bool oui);

  /// L'appel à l'aide envoie ma position au premier groupe, jusqu'à la fin.
  bool get aide;
  void appelleAide();
  void finitAide();
  Trajet? trajet(String personne);
  List<TrajetGarde> get trajetsGardes;

  /// La personne en est informée.
  void gardeTrajet(Trajet t);
  void jetteTrajet(String id);

  /// Du plus récent au plus ancien.
  List<Appel> get appels;
  void appelsVus();

  /// Sur ce téléphone seulement, enregistrements compris.
  void effaceAppels(Set<String> ids) {}

  /// Un nom vide rend l'enregistrement sans nom.
  void nommeEnregistrement(String appel, String nom);
  void effaceEnregistrement(String appel);
  void remetsEnregistrement(String appel, Vocal v);

  // --- documents, lieux et rendez-vous

  /// Laisse choisir un document du téléphone, sans l'envoyer. Rien : abandonné.
  Future<Document?> choisisDocument() async => null;

  /// Les pages d'un document choisi, dessinées par le téléphone ; vide : il ne sait pas le lire.
  Future<List<Uint8List>> pages(Document d) async => const [];

  /// Celles d'un document reçu ou envoyé. À vue unique, l'ouvrir le retire de la discussion.
  Future<List<Uint8List>> ouvreDocument(String discussion, String message) async => const [];
  void telecharge(String discussion, String message) {}
  void telechargePhoto(String discussion, String message) {}

  /// Renvoie le gros fichier d'un [Avis.perdu] depuis ce téléphone. Faux : le fichier n'y est plus, il faut le choisir de nouveau.
  Future<bool> renvoieFichier(String discussion, String message, {Document? choisi}) async => false;
  void arreteEnvoi(String discussion, String message) {}
  void arreteTelechargement(String discussion, String message) {}

  /// « On se rejoint » : la demande, la réponse, et l'arrêt par l'un des deux.
  void rejoins(String discussion) {}
  void repondsRejoint(String discussion, String message, {required bool accepte}) {}
  void arreteRejoint(String discussion, String message) {}

  /// Rendez-vous sûr : l'alerte part sans l'app de la personne, même téléphone éteint.
  void prolonge(String discussion, String message, Duration d) {}
  void jeVaisBien(String discussion, String message) {}

  /// Veiller donne la position de la personne et le droit de la chercher, jusqu'à la fin.
  void repondsVeille(String discussion, String message, {required bool accepte}) {}

  // Discussions verrouillées ou cachées, sur cet appareil seulement. Verrouillée et fermée, [messages] ne rend rien et
  // l'aperçu ne dit que « Verrouillée ». Cachée, elle n'est plus dans [discussions] ni dans les non-lus.
  /// Faux : il faut d'abord choisir le code des discussions.
  bool get codeDiscussions => true;
  Future<void> poseCodeDiscussions(String code) async {}
  void verrouilleDiscussion(String discussion) {}
  Future<bool> retireVerrou(String discussion, DemandeCode demande) async => false;

  /// Demande ce que « Méthode d'ouverture » prévoit ; ouverte jusqu'à [refermeVerrou].
  Future<bool> ouvreVerrou(String discussion, DemandeCode demande) async => false;
  void refermeVerrou(String discussion) {}

  /// Chiffres du code des discussions cachées ; 0 : aucun code.
  int get codeSecret => 0;

  /// 4 ou 6 chiffres ; faux : pas enregistré.
  Future<bool> poseCodeSecret(String code) async => false;
  void cacheDiscussion(String discussion, bool oui) {}

  /// Une personne cachée ne se voit pas non plus dans Contacts et Appels.
  bool cachee(String id) => discussion(id)?.cachee ?? false;

  /// Vides tant que [montreCachees] n'a pas reçu le bon code.
  List<Discussion> get cachees => const [];

  /// Les contacts qu'un écran peut montrer : sans ceux dont la discussion est cachée.
  List<Personne> get visibles => [
    for (final p in contacts)
      if (!cachee(p.id)) p,
  ];

  /// Ne dit jamais si le code était bon, ni qu'une pause court après cinq codes faux.
  Future<void> montreCachees(String saisi) async {}
  void recache() {}

  /// Efface la discussion et ses messages, sur ce téléphone seulement.
  void supprimeDiscussion(String discussion) {}

  /// Une image de 512 sur 512, déjà cadrée et sans donnée cachée.
  void changePhoto(Uint8List image) {}

  /// Rien : l'offre gratuite. Le serveur le sait par le magasin d'apps.
  Abonnement? get abonnement => null;

  /// Le magasin d'apps demande de confirmer. Faux : pas confirmé.
  /// Une offre plus haute remplace la mienne aussitôt ; une plus basse, à la fin déjà payée.
  Future<bool> prendsOffre(Offre o) async => false;
  Future<bool> arreteOffre() async => false;

  /// Annule l'arrêt, ou le changement prévu.
  Future<bool> reprendsOffre() async => false;

  /// Mes couleurs, montrées à mes contacts tant que je suis abonné.
  void metsCouleurs(Confort c) {}

  /// Vient avec Premium ; c'est la source qui le dit, jamais l'écran.
  bool get peutCreerTheme => abonnement?.offre == Offre.premium;

  /// Les thèmes créés par la personne, gardés dans son coffre.
  List<ThemeCree> get themes => const [];

  /// Garde un thème, nouveau ou modifié, et le met : à une discussion, ou à toute l'app.
  void gardeTheme(ThemeCree t, {String? discussion}) {}
  void metsTheme(String discussion, ThemeCree t) {}

  /// Le thème quitte aussi l'app et les discussions qui le portaient. Rend de quoi revenir en arrière.
  VoidCallback supprimeTheme(ThemeCree t) => () {};

  /// Vient avec Premium. La voix est changée ici, avant le chiffrement ; l'autre personne le voit toujours.
  bool get peutChangerVoix => abonnement?.offre == Offre.premium;

  /// Ma voix pour l'appel en cours seulement.
  void voixAppel(Voix? v) {}

  /// Me fait entendre ce que je dis, avec cette voix.
  void ecouteVoix(Voix v) {}

  /// Après un appel sans réponse : enregistre un vocal, puis l'envoie ou le jette. L'appel se ferme.
  void parleAuRepondeur() {}
  void finitRepondeur({required bool envoie}) {}

  /// Une demande de contact avec un mot, pour une personne hors contacts. Faux : rien n'est parti.
  Future<bool> ecrisDemande(Personne p, String mot) async => false;

  /// Comme [creeGroupe], où je suis seul à écrire.
  Future<String?> creeCanal(String nom, Set<String> membres, {Duration? vie, bool cacheComptes = true}) async => null;

  /// Efface tous les messages, chez les deux si c'est permis ; la discussion reste. Groupe : mes messages, chez tous.
  void videDiscussion(String discussion) {}

  /// Comme [videDiscussion], sur ce téléphone seulement.
  void nettoieIci(String discussion) {}

  /// Archivée, elle n'est plus dans [discussions] ; un nouveau message l'y ramène.
  List<Discussion> get archivees => const [];
  void archive(String discussion, bool oui) {}

  /// Le thème à deux, une [Teinte] ou un [ThemeCree] : proposé, il attend ; accepté, il vaut chez les deux, et chacun
  /// retrouve le sien quand il finit. [mien] : celui que j'avais avant.
  ({Object theme, bool accepte, Object? mien})? themeDuo(String discussion) => null;

  /// Le thème que l'autre a mis, et ceux déjà eus à deux.
  Object? themeDeLAutre(String discussion) => null;
  List<Object> themesDuo(String discussion) => const [];
  void proposeTheme(String discussion, Object theme) {}
  void finisThemeDuo(String discussion) {}
  void repondsTheme(String discussion, String message, {required bool accepte}) {}

  // Mes identités, désignées par leur nom de compte ; la première de [identites] est celle du compte. Le serveur ne
  // sait pas qu'elles vont ensemble.
  void choisisIdentite(String compte) {}

  /// Faux : le nombre permis est atteint.
  bool peutCreer({required bool jetable}) => false;

  /// [vie] : jetable, s'efface à la fin. La nouvelle identité devient celle qu'on utilise.
  /// Faux : refusé, et déjà dit.
  Future<bool> creeIdentite(String nom, {Duration? vie}) async => false;

  /// Sept jours de plus, [Identite.prolongations] fois au plus : le serveur compte.
  void prolongeIdentite(String compte) {}
  void supprimeIdentite(String compte) {}
  Future<bool> metsHorsLigne(String compte, bool oui) async => false;

  /// « Ne pas déranger », sur la première. Rien : arrêter.
  void silence(DateTime? jusqua) {}
  void couleurIdentite(String compte, int couleur) {}

  // Signalement. Le serveur n'en prend que trois par jour.
  bool get peutSignaler => true;

  /// Des photos choisies dans le téléphone, redessinées : aucune donnée cachée n'y reste.
  Future<List<Uint8List>> photos(int max) async => const [];
  void signaleAvec(String id, String motif, String texte, List<Uint8List> photos) => signale(id, motif, texte);
}
