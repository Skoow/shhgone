// Appels audio et vidéo du salon (conception : docs/conception/specs/2026-11-20-appels-design.md).
//
// - Maillage : une connexion WebRTC par paire de participants (6 au plus), sans serveur de
//   média. Entre deux sièges, le plus petit numéro propose (offre), l'autre répond : jamais deux
//   offres croisées.
// - Relais TURN seulement (`iceTransportPolicy: "relay"`), sauf appel direct d'une conversation
//   (`DepsAppel.masquerIp`) : aucun participant ne voit l'adresse IP d'un autre (spec §39.3.1). Défense en profondeur : tout candidat qui n'est pas
//   « typ relay » est jeté, à l'envoi comme à la réception, dans le SDP comme en candidat seul.
//   Dans un salon, pour tout le monde et sans option : les « appels directs » Plus/Pro du 5 décembre sont
//   retirés (décision du propriétaire du 6 décembre, campagne d'essais : « toujours avec
//   relais, plus simple, pas de choix »).
// - Chiffrement de bout en bout par DTLS-SRTP (celui du navigateur, aucune crypto à nous) :
//   l'empreinte DTLS de chacun voyage dans l'offre et la réponse, qui sont des messages du
//   salon, chiffrés et signés par MLS. Le relais et le serveur ne voient que du chiffré, et un
//   intermédiaire ne peut pas substituer sa propre empreinte.
// - Signalisation : messages volatils `appel_present` (entrée, puis toutes les 15 s),
//   `appel_fin`, `appel_signal` (offre et réponse en morceaux, candidats). Rien n'est gardé.
// - Un seul appel par salon : si deux personnes en lancent un en même temps, le plus petit
//   identifiant l'emporte et l'autre s'y rallie.
//
// - Appel gratuit (D42-66) : identifiants du relais pour 2 min (le relais coupe à l'échéance,
//   quoi que fasse ce code) ; ici, des bips 3 s avant, puis on raccroche en le disant, et le
//   décompte de l'attente (30 min, dit par le serveur) est montré. Horloge monotone des
//   dépendances : changer l'heure de l'appareil ne change rien. Les 2 minutes partent au
//   premier décroché (décision du propriétaire du 6 décembre, campagne d'essais n° 8) :
//   l'appelant gratuit fait sonner SANS identifiants (le serveur a seulement dit qu'un appel
//   gratuit est possible) et ne les demande qu'à l'arrivée du premier participant ; celui qui
//   décroche les demande, et c'est sa demande qui ouvre la fenêtre du salon.
// - Droits demandés AVANT le micro et la caméra (APPELS-3) : un appel refusé ne demande rien.
// - Complet à 6, l'arrivant compris ; on ne fait sonner que les places restantes ; un membre en
//   attente des appels gratuits ne sonne pas : il refuse tout seul et l'appelant lit « ne peut
//   pas rejoindre pour le moment » (n° 28). Seul dans l'appel : raccroché au bout d'une minute,
//   décompte affiché dès le début (n° 29).
//
// Ce fichier ne touche ni au réseau ni au DOM : tout passe par `DepsAppel` (tests : appel.test.ts).
import type { Message } from "./engine";
import type { Relais } from "../appel/relais";

export type MessageAppel = Extract<Message, { k: "appel_present" | "appel_fin" | "appel_signal" | "appel_sonne" | "appel_refus" }>;

/** Une sonnerie dure au plus ce temps (sans réponse : elle s'arrête des deux côtés). D42-67. */
export const SONNERIE_MS = 30_000;
/** Sièges appelés par une même sonnerie, au plus (moteur : `SONNE_MAX`). */
const SONNE_MAX = 50;
/** « A refusé » et « Pas de réponse » restent affichés ce temps. */
const REPONSE_VUE_MS = 6_000;
/** Sonnerie reçue (on nous appelle) : qui appelle, appel vidéo ou non. */
export type Sonnerie = { de: number; video: boolean };
/**
 * État d'une personne qu'on appelle : ça sonne chez elle, elle a refusé, pas de réponse, ou elle
 * ne peut pas rejoindre pour le moment (attente des appels gratuits, n° 28).
 */
export type Appele = "sonne" | "refus" | "absent" | "attente";
/** Seul dans l'appel (personne d'autre) : raccroché au bout de ce temps (n° 29). */
export const SEUL_MS = 60_000;
/** Sans présence depuis ce temps, un participant est montré « connexion perdue » (APPELS-20). */
const PRESENCE_DOUTE_MS = 20_000;

/** Participants d'un appel, au plus (maillage : chacun envoie son flux à tous les autres). */
export const APPEL_MAX = 6;
/** Présence redite à cet intervalle ; un participant muet plus de `PRESENCE_PERDUE_MS` est retiré. */
export const PRESENCE_MS = 15_000;
export const PRESENCE_PERDUE_MS = 40_000;
/** Octets d'un morceau d'offre ou de réponse (le moteur en accepte 3 600 ; marge pour l'échappement JSON des fins de ligne). */
export const MORCEAU = 3_000;
const MORCEAUX_MAX = 8;
/**
 * Débit vidéo envoyé à chaque participant, au plus (bits par seconde) : 800 kbit/s (640 × 360,
 * 24 images/s : de quoi garder une image nette quand on bouge ; Chromium irait seul jusqu'à
 * 1,7 Mbit/s), partagé au-delà de trois autres participants pour que le total envoyé (maillage :
 * un flux par participant) reste sous 2,4 Mbit/s : 800, 800, 800, 600, 480 kbit/s pour 1 à 5
 * autres. Mesuré le 6 décembre (campagne d'essais). Chaque flux reste loin du plafond du relais
 * par allocation (SHH_TURN_KBPS, 2 500 kbit/s) ; l'estimateur de débit du navigateur descend
 * de lui-même sur un réseau plus faible.
 */
const DEBIT_VIDEO_MAX = 800_000;
const DEBIT_VIDEO_TOTAL = 2_400_000;
export function debitVideo(autres: number): number {
  return Math.min(DEBIT_VIDEO_MAX, Math.floor(DEBIT_VIDEO_TOTAL / Math.max(1, autres)));
}
/** File d'envoi : rafale puis cadence, sous la limite du serveur pour les trames volatiles (30 puis 2 par seconde). */
const RAFALE = 12;
const PAR_SECONDE = 1.5;
/** Un message qui ne part pas (moteur occupé) est réessayé, puis abandonné après ce délai. */
const ABANDON_MS = 20_000;
const REESSAIS_PAIRE = 3;

export type DepsAppel = {
  moi: number;
  /** Chiffre et envoie un message d'appel ; faux si le moteur refuse pour l'instant. */
  envoyer(m: MessageAppel): boolean;
  /**
   * Droit d'appel, demandé avant le micro (appel-offre.ts) : identifiants payants, ou appel
   * gratuit possible (identifiants demandés par `relaisGratuit` au premier décroché).
   */
  droit(): Promise<DroitAppel>;
  /** Identifiants gratuits : ouvre la fenêtre gratuite du salon si elle ne l'est pas. */
  relaisGratuit(): Promise<Relais>;
  /** Micro et/ou caméra (au moins l'un des deux) ; `face` : caméra de face (« user ») ou de dos (« environment »). */
  media(o: { audio: boolean; video: boolean; face: Face }): Promise<MediaStream>;
  pair(config: RTCConfiguration): RTCPeerConnection;
  /**
   * Codecs audio que l'appareil sait recevoir (RTCRtpReceiver.getCapabilities), pour préférer
   * Opus avec redondance (facultatif ; absent ou null : choix du navigateur).
   */
  codecsAudio?(): RTCRtpCodec[] | null;
  /**
   * Conversations (conception de la messagerie §9) : « Masquer mon adresse IP ». Faux : connexion
   * directe, le relais ne servant que si elle échoue. Vrai chez l'un des deux : les autres
   * l'apprennent (`masque` de la présence) et tous passent par le relais. Absent (salons) : relais
   * seulement, sans l'annoncer.
   */
  masquerIp?(): boolean;
  /** Flux vide (new MediaStream) : chaque piste distante reçue est rangée dans un flux neuf. */
  flux(): MediaStream;
  alea(): Uint8Array;
  maintenant(): number;
  plusTard(ms: number, f: () => void): () => void;
  /** L'état affiché a changé. */
  change(): void;
  /**
   * Détache les éléments <audio> et <video> qui jouent ces pistes (facultatif), avant qu'elles ne
   * s'arrêtent ou que leur connexion ne se ferme. WebKit sous Linux (GStreamer : GNOME Web, et le
   * WebKit des tests) bloque la page pour de bon quand une piste en cours de lecture se termine
   * (piles relevées dans la CI le 17 décembre 2026).
   */
  liberer?(pistes: MediaStreamTrack[]): void;
  /**
   * Signal sonore ou vocal (facultatif) : « arrivee » / « depart » d'un participant pendant que
   * nous sommes dans l'appel ; « fin » : bips de fin, 3 s avant la coupure d'un appel gratuit ;
   * « gratuit » : appel gratuit terminé (message dit à voix haute).
   */
  annonce?(a: "arrivee" | "depart" | "fin" | "gratuit"): void;
  /**
   * Son de sonnerie (facultatif, D42-67) : « entrant » quand on nous appelle, « sortant » (retour
   * d'appel) quand nous attendons seuls ceux que nous appelons, null : silence.
   */
  sonnerie?(mode: "entrant" | "sortant" | null): void;
};

/**
 * Droit d'appel : `relais` (payant) ou null (gratuit possible pendant `ttlS`, identifiants à
 * demander au premier décroché) ; `limiteJour` : plafond des salons avec appels du jour atteint
 * (secondes jusqu'à minuit à Paris ; n° 30), l'appel se fait alors en gratuit.
 */
export type DroitAppel = { relais: Relais | null; ttlS: number; limiteJour: number | null };

/**
 * Appel gratuit refusé : attendre `secondes` (serveur, appel-offre.ts) ; `finit` : un appel
 * gratuit en cours se termine dans quelques secondes (APPELS-3).
 */
export class AttenteAppel extends Error {
  constructor(
    readonly secondes: number,
    readonly finit = false,
  ) {
    super("appel_attente");
  }
}

/** Limite générale des requêtes de la connexion (429 « rate », 7 décembre) : réessayer dans `secondes`. */
export class TropDAppels extends Error {
  constructor(readonly secondes: number) {
    super("rate");
  }
}

/** Les bips de fin d'un appel gratuit commencent ce délai avant la coupure. */
export const BIPS_AVANT_MS = 3_000;

/**
 * `son` : flux neuf qui ne porte que la piste audio reçue (joué par un <audio> à lui) ; `image` :
 * flux neuf qui ne porte que la piste vidéo (montrée, sans son, par un <video>). Séparés exprès :
 * WebKit (Safari, et tous les navigateurs de l'iPhone) ne joue pas le son d'un élément dont le
 * flux porte aussi une piste vidéo sans image (caméra coupée en face) : l'élément reste à
 * readyState 0 et play() ne se termine jamais (banc du 9 décembre, conception des appels §5.1).
 */
export type Participant = { siege: number; video: boolean; muet: boolean; /** Son adresse IP est masquée : l'appel passe par le relais. */ masque: boolean; son: MediaStream | null; image: MediaStream | null; lien: "connexion" | "lie" | "coupe" };

/** Énergie audio cumulée (statistiques WebRTC totalAudioEnergy et totalSamplesDuration, en secondes). */
export type Energie = { e: number; d: number };
/**
 * « perdu » : le micro s'est arrêté en cours d'appel (débranché, autorisation retirée) ;
 * « gratuit » : l'appel gratuit a atteint sa durée (2 min) ; « attente » : appel gratuit refusé
 * pendant l'attente (`rappel` dit quand) ; « finit » : l'appel gratuit en cours se termine dans
 * quelques secondes (APPELS-3) ; « debit » : trop de requêtes depuis la connexion (`rappelLimite`) ;
 * « camera » : caméra refusée ou absente pendant l'appel, qui continue ; « place » : notre place
 * dans la discussion a changé, l'appel est coupé ; « fini » : l'appel s'est terminé
 * pendant qu'on y entrait ; « seul » : raccroché après une minute seul (n° 29).
 */
export type ErreurAppel = "micro" | "camera" | "place" | "fini" | "relais" | "complet" | "perdu" | "duree" | "gratuit" | "attente" | "finit" | "debit" | "seul";
/** Départ récent d'un participant, montré quelques secondes (APPELS-10) : `gratuit` si son appel gratuit est fini. */
export type Depart = { siege: number; gratuit: boolean };
/**
 * Durée d'un appel pour chacun : celle des identifiants du relais (4 h, D42-43, serveur :
 * turnTTL). Dix minutes avant, un message le dit (`finProche`) ; à l'échéance on raccroche
 * proprement avec l'erreur « duree » (« rappelez »), plutôt que d'attendre que le relais coupe.
 * Identifiants plus courts (appels du salon qui ferment avant) : ni message ni raccroché ici.
 */
export const APPEL_DUREE_S = 4 * 3600;
const AVANT_FIN_MS = 10 * 60_000;
export type Face = "user" | "environment";

type Paire = {
  pc: RTCPeerConnection;
  offre: boolean;
  /** Pistes reçues, chacune dans son propre flux neuf (voir Participant). */
  son: MediaStream | null;
  image: MediaStream | null;
  audio?: RTCRtpSender;
  video?: RTCRtpSender;
  /** Candidats reçus avant la description distante. */
  attente: RTCIceCandidateInit[];
  distante: boolean;
  lien: Participant["lien"];
  /** Création (horloge des dépendances) : une offre ne la remplace pas avant OFFRE_INTERVALLE_MS. */
  debut: number;
};

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const deHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const ASCII = /^[\x20-\x7e\r\n]+$/;

/**
 * En-têtes ajoutés aux paquets, hors du chiffrement SRTP : le tri des pistes et la mesure du débit,
 * jamais le volume de la voix (RFC 6464), que le relais lirait. Même liste que le moteur (appels.rs).
 */
const EXTENSIONS = [
  "urn:ietf:params:rtp-hdrext:sdes:mid",
  "http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time",
  "http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01",
];
const extensionPermise = (l: string) => !l.startsWith("a=extmap:") || EXTENSIONS.includes(l.split(" ")[1] ?? "");

/** SDP sans candidat autre que « relay » (aucune adresse d'un participant) sauf `direct`, fins de ligne CRLF. */
export function filtrerSdp(sdp: string, direct = false): string {
  return (
    sdp
      .split(/\r?\n/)
      .filter((l) => l !== "" && extensionPermise(l) && !(l.startsWith("a=candidate:") && !candidatPermis(l.slice(2), direct)))
      .map((l) => (l.startsWith("a=candidate:") ? "a=" + sansAdresseLiee(l.slice(2)) : l))
      .join("\r\n") + "\r\n"
  );
}

/**
 * Adresse liée d'un candidat relais (« raddr <adresse> rport <port> ») : celle que le relais a
 * vue, donc l'adresse IP publique de la personne. Chromium et Safari la vident déjà avec la
 * politique « relay », pas forcément Firefox : elle est remise à 0.0.0.0 / 0, à l'envoi comme à
 * la réception (spec §39.3.1 ; audit du 5 décembre). ICE n'en a pas besoin.
 */
export function sansAdresseLiee(c: string): string {
  return c.replace(/ raddr \S+ rport \d+/g, " raddr 0.0.0.0 rport 0");
}

/**
 * Vrai pour un candidat ICE du relais seulement : le type lu à sa place (8e champ :
 * « candidate:<fondation> <composante> <transport> <priorité> <adresse> <port> typ relay »),
 * jamais « typ relay » glissé ailleurs dans la ligne.
 */
export function candidatRelais(c: string): boolean {
  return /^candidate:\S+ \d+ \S+ \d+ \S+ \d+ typ relay( |$)/.test(c);
}

const candidatPermis = (c: string, direct: boolean) => (direct ? /^candidate:\S+ \d+ \S+ \d+ \S+ \d+ typ (host|srflx|prflx|relay)( |$)/.test(c) : candidatRelais(c));

/** Offre acceptable : exactement une ligne m=audio et une m=video, rien d'autre. */
export function offreSaine(sdp: string): boolean {
  const m = sdp.split(/\r?\n/).filter((l) => l.startsWith("m="));
  return m.length === 2 && m.filter((l) => l.startsWith("m=audio ")).length === 1 && m.filter((l) => l.startsWith("m=video ")).length === 1;
}

/**
 * Codecs audio dans l'ordre voulu : Opus avec redondance (RED, RFC 2198) d'abord, puis tous les
 * autres dans l'ordre de l'appareil ; null si l'appareil ne connaît pas RED ou pas Opus (choix du
 * navigateur, inchangé). Chaque paquet porte aussi le précédent : un paquet perdu isolé est
 * rattrapé par le suivant (mesures du 6 décembre : à 3 % de pertes, 2,3 à 2,8 % du son était
 * reconstitué malgré la FEC d'Opus, 0 % avec RED), pour environ 25 kbit/s de plus par flux. Rien
 * de plus sur un réseau propre ; sous pertes, le tampon de réception prend 20 à 40 ms de plus.
 * L'autre bout qui ne connaît pas RED négocie Opus seul. Standard (libwebrtc, Firefox, Safari) :
 * utilisable tel quel par les apps.
 */
export function avecRedondance(codecs: RTCRtpCodec[]): RTCRtpCodec[] | null {
  const red = (c: RTCRtpCodec) => c.mimeType.toLowerCase() === "audio/red";
  if (!codecs.some(red) || !codecs.some((c) => c.mimeType.toLowerCase() === "audio/opus")) return null;
  return [...codecs.filter(red), ...codecs.filter((c) => !red(c))];
}

/** Une connexion établie n'est pas refaite sur une simple offre ; une en cours, au plus toutes les 10 s. */
const OFFRE_INTERVALLE_MS = 10_000;
/** Connexion toujours pas établie après ce délai : le plus petit siège la refait. */
const LIAISON_MS = 20_000;


export class Appel {
  readonly #d: DepsAppel;
  /** Identifiant (hex) de l'appel en cours dans le salon, connu de nous ; null : aucun. */
  #id: string | null = null;
  /** Sièges qui ont déjà fait basculer l'appel vers un identifiant plus petit. */
  #bascules = new Set<number>();
  #dans = false;
  #entree = false;
  /** Entrée en cours : changé par une annulation, relu après chaque attente de `rejoindre`. */
  #essai = 0;
  #presents = new Map<number, { vu: number; video: boolean; muet: boolean; masque: boolean; essais: number }>();
  /** Offres reçues avant nos identifiants (appelant gratuit, n° 8) : rejouées quand ils arrivent. */
  #offresTot = new Map<number, string>();
  /** Appelant gratuit sans identifiants : on les demande au premier participant. */
  #gratuitAttendu = false;
  #demandeGratuit = false;
  #seul: (() => void) | null = null;
  #paires = new Map<number, Paire>();
  #morceaux = new Map<string, { n: number; parts: string[] }>();
  /** Candidats d'un siège arrivés avant son offre (l'ordre d'arrivée n'est pas garanti). */
  #tot = new Map<number, RTCIceCandidateInit[]>();
  #local: MediaStream | null = null;
  #apercu: MediaStream | null = null;
  #relais: Relais | null = null;
  #file: { m: MessageAppel; depuis: number }[] = [];
  #jetons = RAFALE;
  #jetonsA = 0;
  #videur: (() => void) | null = null;
  #tic: (() => void) | null = null;
  #dernierePresence = 0;
  micro = true;
  camera = false;
  /** Caméra de face ou de dos (téléphone) ; l'image de face est montrée en miroir. */
  face: Face = "user";
  erreur: ErreurAppel | null = null;
  /** L'appel atteint bientôt sa durée maximale (4 h) : à dire à l'écran. */
  finProche = false;
  /** Conversation commencée : à deux au moins (la sonnerie ne compte pas) ; null sinon. */
  debut: number | null = null;
  /** Appel gratuit : coupure à cette heure (horloge des dépendances) ; null sinon. */
  finGratuite: number | null = null;
  /** Prochain appel gratuit possible à cette heure (horloge des dépendances) ; null : pas d'attente connue. */
  rappel: number | null = null;
  /** Trop de requêtes depuis la connexion : réessayer à cette heure (horloge des dépendances). */
  rappelLimite: number | null = null;
  /** Plafond du jour des salons avec appels atteint (n° 30) : jusqu'à cette heure ; null sinon. */
  limiteJour: number | null = null;
  /** Seul dans l'appel : raccroché à cette heure (n° 29) ; null sinon. */
  finSeul: number | null = null;
  /** Un pass Plus ou Pro est sur cet appareil (l'attente des appels gratuits ne s'applique pas). */
  offre = false;
  /** Appel reçu pendant l'attente des appels gratuits : refusé tout seul, sans sonnerie (n° 28). */
  manque: Sonnerie | null = null;
  /** Départs récents (APPELS-10), effacés après quelques secondes. */
  departs: Depart[] = [];
  #minuteurs: (() => void)[] = [];
  /** On nous appelle (D42-67) ; null sinon. */
  sonnerie: Sonnerie | null = null;
  #finSonnerie: (() => void) | null = null;
  /** Ceux qui nous appellent, dans l'ordre, et la fin de leurs 30 s. */
  #appelants = new Map<number, { video: boolean; fin: number }>();
  /** Ceux que nous appelons, et où en est chacun. */
  appeles = new Map<number, Appele>();
  #minuteursAppeles = new Map<number, () => void>();
  #son: "entrant" | "sortant" | null = null;

  constructor(d: DepsAppel) {
    this.#d = d;
    this.#jetonsA = d.maintenant();
  }

  /** « aucun » : pas d'appel ; « sonne » : un appel a lieu sans nous ; « entree » : on demande le micro et le relais ; « dans » : on y est. */
  get etat(): "aucun" | "sonne" | "entree" | "dans" {
    if (this.#entree) return "entree";
    if (this.#dans) return "dans";
    return this.#presents.size > 0 ? "sonne" : "aucun";
  }

  /** Connexion directe avec `siege` : ni lui ni nous ne masquons notre adresse IP. */
  #direct(siege: number): boolean {
    return this.#d.masquerIp?.() === false && this.#presents.get(siege)?.masque !== true;
  }

  /** Notre image (caméra seule), dans un flux neuf à chaque nouvelle piste ; null sans caméra. */
  get apercu(): MediaStream | null {
    return this.#apercu;
  }

  #voir(): void {
    const v = this.#local?.getVideoTracks()[0];
    this.#apercu = null;
    if (!v) return;
    this.#apercu = this.#d.flux();
    this.#apercu.addTrack(v);
  }

  /** Arrête des pistes locales, après les avoir retirées des éléments qui les jouent. */
  #arreter(pistes: MediaStreamTrack[]): void {
    this.#d.liberer?.(pistes);
    for (const t of pistes) {
      t.onended = null;
      t.stop();
    }
  }

  /**
   * Énergie audio cumulée, pour « qui parle » (parole.ts), lue dans les statistiques WebRTC,
   * jamais par Web Audio : sur iPhone, brancher Web Audio sur un flux d'appel peut changer la
   * sortie du son. `siege` : le son reçu de ce participant (inbound-rtp) ; null : notre micro
   * tel qu'il part (media-source, sur une de nos connexions ; aucune : null). Rien n'est envoyé.
   */
  async energie(siege: number | null): Promise<Energie | null> {
    const p = siege === null ? [...this.#paires.values()].find((x) => x.lien === "lie" && x.audio) : this.#paires.get(siege);
    if (!p) return null;
    const type = siege === null ? "media-source" : "inbound-rtp";
    try {
      let r: Energie | null = null;
      (await p.pc.getStats()).forEach((s: { type?: string; kind?: string; totalAudioEnergy?: number; totalSamplesDuration?: number }) => {
        if (s.type === type && s.kind === "audio" && typeof s.totalAudioEnergy === "number" && typeof s.totalSamplesDuration === "number") r = { e: s.totalAudioEnergy, d: s.totalSamplesDuration };
      });
      return r;
    } catch {
      return null;
    }
  }
  /**
   * Temps, en secondes entières, à l'instant (pour l'écran, relu chaque seconde) : `duree` dans
   * l'appel, `reste` de l'appel gratuit, `attente` avant le prochain appel gratuit (0 : aucune),
   * `seul` avant le raccroché automatique (null : pas seul), `limite` avant de pouvoir redemander.
   */
  temps(): { duree: number | null; reste: number | null; attente: number; seul: number | null; limite: number } {
    const t = this.#d.maintenant();
    const s = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
    return {
      duree: this.debut === null ? null : Math.max(0, Math.floor((t - this.debut) / 1000)),
      reste: this.finGratuite === null ? null : s(this.finGratuite - t),
      attente: this.rappel === null ? 0 : s(this.rappel - t),
      seul: this.finSeul === null ? null : s(this.finSeul - t),
      limite: this.rappelLimite === null ? 0 : s(this.rappelLimite - t),
    };
  }
  /** Places encore libres dans l'appel (6 au plus, nous compris ; n° 28). */
  get places(): number {
    return Math.max(0, APPEL_MAX - 1 - this.#presents.size);
  }
  /** Les autres participants, par numéro de siège. Sans présence depuis 20 s : « coupe » (APPELS-20). */
  get participants(): Participant[] {
    const t = this.#d.maintenant();
    return [...this.#presents.entries()]
      .sort(([a], [b]) => a - b)
      .map(([siege, p]) => {
        const x = this.#paires.get(siege);
        const lien = t - p.vu > PRESENCE_DOUTE_MS ? "coupe" : (x?.lien ?? "connexion");
        return { siege, video: p.video, muet: p.muet, masque: p.masque, son: x?.son ?? null, image: x?.image ?? null, lien };
      });
  }

  // --- Actions ------------------------------------------------------------------------------------

  /**
   * Lance un appel ou rejoint celui en cours. `video` : caméra allumée dès l'entrée. `pour` :
   * sièges à faire sonner une fois dans l'appel (D42-67).
   */
  async rejoindre(video: boolean, pour: number[] = []): Promise<void> {
    if (this.#dans || this.#entree) return;
    this.erreur = null;
    this.manque = null;
    this.#arreterSonnerie();
    // Complet à 6, l'arrivant compris (n° 28) : 5 autres déjà là.
    if (this.#presents.size >= APPEL_MAX) {
      this.erreur = "complet";
      this.#d.change();
      return;
    }
    const enCours = this.#presents.size > 0;
    this.#entree = true;
    const essai = ++this.#essai;
    this.#d.change();
    // Droit d'abord (APPELS-3) : un refus ne demande ni micro ni caméra.
    let droit: DroitAppel;
    try {
      droit = await this.#d.droit();
    } catch (e) {
      if (essai !== this.#essai) return;
      this.#entree = false;
      this.#refus(e);
      this.#d.change();
      return;
    }
    if (essai !== this.#essai) return;
    this.limiteJour = droit.limiteJour === null ? null : this.#d.maintenant() + droit.limiteJour * 1000;
    let flux: MediaStream;
    try {
      flux = await this.#d.media({ audio: true, video, face: this.face });
    } catch {
      if (essai !== this.#essai) return;
      this.#entree = false;
      this.erreur = "micro";
      this.#d.change();
      return;
    }
    if (essai !== this.#essai) return this.#arreter(flux.getTracks());
    let relais = droit.relais;
    // Gratuit : qui rejoint un appel en cours (ou décroche) ouvre la fenêtre maintenant ; qui
    // lance l'appel fait sonner sans identifiants (n° 8).
    if (relais === null && this.#presents.size > 0) {
      try {
        relais = await this.#d.relaisGratuit();
      } catch (e) {
        this.#arreter(flux.getTracks());
        if (essai !== this.#essai) return;
        this.#entree = false;
        this.#refus(e);
        this.#d.change();
        return;
      }
    }
    if (essai !== this.#essai) return this.#arreter(flux.getTracks());
    // Micro perdu pendant ces attentes : rien ne le surveillait encore.
    if (flux.getAudioTracks().some((t) => t.readyState === "ended")) {
      this.#arreter(flux.getTracks());
      this.#entree = false;
      this.erreur = "perdu";
      this.#d.change();
      return;
    }
    // Pendant ces attentes, l'appel rejoint a pu finir ou se remplir.
    if ((enCours && this.#presents.size === 0) || this.#presents.size >= APPEL_MAX) {
      this.#arreter(flux.getTracks());
      this.#entree = false;
      this.erreur = this.#presents.size > 0 ? "complet" : "fini";
      this.#d.change();
      return;
    }
    const t0 = this.#d.maintenant();
    this.#relais = relais;
    this.#gratuitAttendu = relais === null;
    this.#local = flux;
    this.micro = true;
    this.camera = flux.getVideoTracks().length > 0;
    this.#voir();
    for (const t of flux.getTracks()) this.#surveiller(t);
    this.#entree = false;
    this.#dans = true;
    this.debut = this.#presents.size > 0 ? t0 : null;
    if (relais) this.#armer(relais, t0);
    if (this.#id === null) this.#adopter(hex(this.#d.alea()));
    this.#annoncer(true);
    for (const s of this.#presents.keys()) if (this.#d.moi < s) void this.#offrir(s);
    this.#veiller();
    this.#majSeul();
    this.sonner(pour);
    this.#d.change();
  }

  /** Refus du droit d'appel : attente des appels gratuits, fin proche, trop de requêtes, relais. */
  #refus(e: unknown): void {
    if (e instanceof AttenteAppel) {
      this.erreur = e.finit ? "finit" : "attente";
      this.rappel = this.#d.maintenant() + e.secondes * 1000;
    } else if (e instanceof TropDAppels) {
      this.erreur = "debit";
      this.rappelLimite = this.#d.maintenant() + e.secondes * 1000;
    } else this.erreur = "relais";
  }

  /**
   * Appelant gratuit : le premier participant est là (il a ouvert la fenêtre en décrochant) ;
   * nos identifiants maintenant, puis les connexions et les offres reçues entre-temps.
   */
  async #relaisAuDecroche(): Promise<void> {
    if (!this.#gratuitAttendu || this.#demandeGratuit || !this.#dans) return;
    this.#demandeGratuit = true;
    let r: Relais;
    try {
      r = await this.#d.relaisGratuit();
    } catch (e) {
      if (!this.#dans) return;
      this.quitter();
      this.#refus(e);
      this.#d.change();
      return;
    } finally {
      this.#demandeGratuit = false;
    }
    if (!this.#dans || !this.#gratuitAttendu) return;
    this.#gratuitAttendu = false;
    this.#relais = r;
    this.#armer(r, this.#d.maintenant());
    for (const s of this.#presents.keys()) if (this.#d.moi < s && !this.#paires.has(s)) void this.#offrir(s);
    for (const [s, sdp] of [...this.#offresTot]) {
      this.#offresTot.delete(s);
      if (this.#presents.has(s)) void this.#repondre(s, sdp);
    }
    this.#annoncer(true);
    this.#d.change();
  }

  /** Minuteurs d'un appel : fin gratuite (bips, puis raccroché) ou fin des 4 h. */
  #armer(relais: Relais, t0: number): void {
    if (relais.gratuit) {
      // Appel gratuit : le relais coupe à l'échéance des identifiants ; ici on prévient (bips),
      // puis on raccroche en le disant, et l'attente avant le prochain appel gratuit commence.
      const ms = relais.ttlS * 1000;
      this.finGratuite = t0 + ms;
      this.rappel = t0 + relais.attenteS * 1000;
      this.#minuteurs.push(
        this.#d.plusTard(Math.max(0, ms - BIPS_AVANT_MS), () => this.#d.annonce?.("fin")),
        this.#d.plusTard(ms, () => {
          this.quitter(true);
          this.erreur = "gratuit";
          this.#d.annonce?.("gratuit");
          this.#d.change();
        }),
      );
    } else if (relais.ttlS >= APPEL_DUREE_S - 60) {
      const ms = relais.ttlS * 1000;
      this.#minuteurs.push(
        this.#d.plusTard(ms - AVANT_FIN_MS, () => {
          this.finProche = true;
          this.#d.change();
        }),
        this.#d.plusTard(ms - 5000, () => {
          this.quitter();
          this.erreur = "duree";
          this.#d.change();
        }),
      );
    }
  }

  /** Quelqu'un que nous appelons sonne encore. */
  #sonnent(): boolean {
    return [...this.appeles.values()].includes("sonne");
  }

  /** Seul dans l'appel : décompte d'une minute, puis raccroché (n° 29) ; arrêté dès qu'un autre est là ou sonne. */
  #majSeul(): void {
    const seul = this.#dans && this.#presents.size === 0 && !this.#sonnent();
    if (!seul) {
      this.#seul?.();
      this.#seul = null;
      this.finSeul = null;
      return;
    }
    if (this.#seul) return;
    this.finSeul = this.#d.maintenant() + SEUL_MS;
    this.#seul = this.#d.plusTard(SEUL_MS, () => {
      this.#seul = null;
      this.finSeul = null;
      if (!this.#dans || this.#presents.size > 0) return;
      this.quitter();
      this.erreur = "seul";
      this.#d.change();
    });
  }

  /**
   * Fait sonner ces sièges (dans l'appel seulement) : une sonnerie chiffrée comme tout message,
   * que les autres membres ignorent. Sans réponse en 30 s : « ne répond pas ».
   */
  sonner(pour: number[]): void {
    if (!this.#dans || this.#id === null) return;
    // Pas plus de personnes que de places restantes (n° 28), sans compter qui sonne déjà.
    const sonnent = [...this.appeles.values()].filter((e) => e === "sonne").length;
    const l = [...new Set(pour)]
      .filter((s) => Number.isInteger(s) && s >= 0 && s <= 254 && s !== this.#d.moi && !this.#presents.has(s))
      .sort((a, b) => a - b)
      .slice(0, Math.min(SONNE_MAX, Math.max(0, this.places - sonnent)));
    if (l.length === 0) return;
    // États d'abord : un refus immédiat (attente des appels gratuits, n° 28) les trouve.
    for (const s of l) {
      this.#appele(s, "sonne");
      this.#minuteursAppeles.set(
        s,
        this.#d.plusTard(SONNERIE_MS, () => this.#appele(s, "absent")),
      );
    }
    this.#mettre({ k: "appel_sonne", appel: deHex(this.#id), video: this.camera, pour: l });
    this.#majSon();
    this.#d.change();
  }

  /** Décroche : rejoint l'appel qui sonne, en vidéo si c'est un appel vidéo. */
  async decrocher(): Promise<void> {
    const s = this.sonnerie;
    if (!s) return;
    await this.rejoindre(s.video);
  }

  /** Refuse l'appel qui sonne : la personne qui appelle le voit. */
  refuser(): void {
    if (!this.sonnerie) return;
    this.#arreterSonnerie();
    if (this.#id !== null) this.#mettre({ k: "appel_refus", appel: deHex(this.#id) });
    this.#d.change();
  }

  /** Efface l'avis d'un appel reçu pendant l'attente (n° 28). */
  oublierManque(): void {
    this.manque = null;
    this.#d.change();
  }

  /**
   * Change l'état d'un appelé ; « refus » et « absent » s'effacent après quelques secondes. Plus
   * personne ne sonne et personne n'est venu : raccroché tout de suite (30 décembre 2026).
   */
  #appele(s: number, e: Appele | null): void {
    this.#minuteursAppeles.get(s)?.();
    this.#minuteursAppeles.delete(s);
    if (e === null) this.appeles.delete(s);
    else {
      this.appeles.set(s, e);
      if (e !== "sonne") this.#minuteursAppeles.set(s, this.#d.plusTard(REPONSE_VUE_MS, () => this.#appele(s, null)));
    }
    this.#majSeul();
    if (e !== null && this.#dans && this.debut === null && this.#presents.size === 0 && !this.#sonnent()) return this.quitter();
    this.#majSon();
    this.#d.change();
  }

  #arreterSonnerie(): void {
    this.#appelants.clear();
    this.#majSonnerie();
  }

  /**
   * Sonnerie affichée : celle en cours tant que son appelant est là et que ses 30 s durent, sinon
   * le plus ancien des autres appelants présents, jusqu'à la fin des siennes. Un appel audio ne devient
   * jamais vidéo au moment où l'on décroche : le suivant n'est en vidéo que si le précédent l'était.
   */
  #majSonnerie(): void {
    const t = this.#d.maintenant();
    for (const [s, x] of this.#appelants) if (x.fin <= t) this.#appelants.delete(s);
    const avant = this.sonnerie;
    if (avant && this.#appelants.has(avant.de)) return;
    this.#finSonnerie?.();
    const suivant = [...this.#appelants].find(([s]) => this.#presents.has(s));
    this.sonnerie = suivant ? { de: suivant[0], video: suivant[1].video && avant?.video !== false } : null;
    this.#finSonnerie = suivant
      ? this.#d.plusTard(suivant[1].fin - t, () => {
          this.#majSonnerie();
          this.#d.change();
        })
      : null;
    this.#majSon();
  }

  /** Mode silencieux changé pendant une sonnerie. */
  resonner(): void {
    this.#d.sonnerie?.(this.#son);
  }

  /** Son voulu : sonnerie entrante, retour d'appel (seuls, des appelés qui sonnent), ou rien. */
  #majSon(): void {
    const attend = this.#dans && this.#presents.size === 0 && this.#sonnent();
    const mode = this.sonnerie && !this.#dans && !this.#entree ? "entrant" : attend ? "sortant" : null;
    if (mode === this.#son) return;
    this.#son = mode;
    this.#d.sonnerie?.(mode);
  }

  /** Raccroche : les autres continuent sans nous ; « a refusé » et « ne répond pas » restent quelques secondes. `gratuit` : fin de notre appel gratuit (les autres le lisent). */
  quitter(gratuit = false): void {
    if (this.#entree) {
      // Entrée en cours (droit, micro, relais) : annulée ; un micro obtenu ensuite est arrêté.
      this.#essai++;
      this.#entree = false;
      this.#d.change();
    }
    if (!this.#dans) return;
    for (const annuler of this.#minuteurs.splice(0)) annuler();
    this.finProche = false;
    this.debut = null;
    this.finGratuite = null;
    this.#gratuitAttendu = false;
    this.#offresTot.clear();
    this.#tot.clear();
    this.#file = [];
    if (this.#id) {
      const fin: MessageAppel = { k: "appel_fin", appel: deHex(this.#id), ...(gratuit ? { gratuit: true } : {}) };
      if (!this.#d.envoyer(fin)) this.#mettre(fin);
    }
    this.#dans = false;
    this.#majSeul();
    if (this.erreur === "camera") this.erreur = null;
    for (const [s, e] of [...this.appeles]) if (e === "sonne") this.#appele(s, null);
    for (const s of [...this.#paires.keys()]) this.#fermer(s);
    this.#lacher();
    this.#majSon();
    if (this.#presents.size === 0) {
      this.#id = null;
      this.#bascules.clear();
    }
    this.#d.change();
  }

  /** Fin du salon ou départ de la page : tout est fermé, rien n'est gardé. */
  fermer(): void {
    this.quitter();
    for (const s of [...this.appeles.keys()]) this.#appele(s, null);
    this.#arreterSonnerie();
    this.#presents.clear();
    this.#id = null;
    this.#bascules.clear();
    this.#tic?.();
    this.#tic = null;
    this.#videur?.();
    this.#videur = null;
  }

  basculerMicro(): void {
    if (!this.#local) return;
    this.micro = !this.micro;
    for (const t of this.#local.getAudioTracks()) t.enabled = this.micro;
    // Les autres le voient aussitôt (APPELS-4).
    this.#annoncer(true);
    this.#d.change();
  }

  /** Allume ou éteint la caméra (éteinte : la piste est arrêtée, le voyant de l'appareil s'éteint). */
  async basculerCamera(): Promise<void> {
    const local = this.#local;
    if (!local || !this.#dans) return;
    if (this.erreur === "camera") this.erreur = null;
    if (this.camera) {
      const v = local.getVideoTracks();
      this.#arreter(v);
      for (const t of v) local.removeTrack(t);
      this.#voir();
      this.camera = false;
      for (const p of this.#paires.values()) void p.video?.replaceTrack(null).catch(() => {});
    } else {
      let piste: MediaStreamTrack | undefined;
      try {
        piste = (await this.#d.media({ audio: false, video: true, face: this.face })).getVideoTracks()[0];
      } catch {
        piste = undefined;
      }
      if (!piste) {
        if (this.#local !== local || !this.#dans || this.camera) return;
        this.erreur = "camera";
        this.#d.change();
        return;
      }
      // Appel quitté, ou caméra déjà allumée par un second geste.
      if (this.#local !== local || !this.#dans || this.camera) {
        piste.stop();
        return;
      }
      local.addTrack(piste);
      this.#surveiller(piste);
      this.#voir();
      this.camera = true;
      for (const p of this.#paires.values()) void p.video?.replaceTrack(piste).catch(() => {});
    }
    this.#annoncer(true);
    this.#d.change();
  }

  /**
   * Caméra de face ↔ de dos (téléphone). La nouvelle image est obtenue avant d'arrêter l'ancienne :
   * si l'autre caméra est refusée ou absente, rien ne change.
   */
  async retournerCamera(): Promise<void> {
    const local = this.#local;
    if (!local || !this.#dans || !this.camera) return;
    const face: Face = this.face === "user" ? "environment" : "user";
    let piste: MediaStreamTrack | undefined;
    try {
      piste = (await this.#d.media({ audio: false, video: true, face })).getVideoTracks()[0];
    } catch {
      piste = undefined;
    }
    if (!piste) return;
    if (this.#local !== local || !this.#dans || !this.camera) {
      piste.stop();
      return;
    }
    const v = local.getVideoTracks();
    this.#arreter(v);
    for (const t of v) local.removeTrack(t);
    local.addTrack(piste);
    this.#surveiller(piste);
    this.#voir();
    this.face = face;
    for (const p of this.#paires.values()) void p.video?.replaceTrack(piste).catch(() => {});
    this.#d.change();
  }

  /**
   * Une piste locale qui s'arrête d'elle-même (micro débranché, caméra prise par une autre app,
   * autorisation retirée) : sans micro, on quitte l'appel en le disant ; sans caméra, on continue
   * en audio et les autres le savent.
   */
  #surveiller(t: MediaStreamTrack): void {
    t.onended = () => {
      const local = this.#local;
      if (!local || !this.#dans || !local.getTracks().includes(t)) return;
      if (t.kind === "audio") {
        this.erreur = "perdu";
        this.quitter();
        return;
      }
      local.removeTrack(t);
      this.#voir();
      this.camera = local.getVideoTracks().length > 0;
      if (!this.camera) for (const p of this.#paires.values()) void p.video?.replaceTrack(null).catch(() => {});
      this.#annoncer(true);
      this.#d.change();
    };
  }

  // --- Événements du salon --------------------------------------------------------------------------

  /**
   * Un siège a quitté le salon ou en a été exclu : sa connexion est fermée aussitôt. `gratuit` :
   * il est parti parce que son appel gratuit était fini (APPELS-10).
   */
  parti(siege: number, gratuit = false): void {
    if (this.manque?.de === siege) this.manque = null;
    this.#offresTot.delete(siege);
    const etait = this.#presents.delete(siege);
    this.#appelants.delete(siege);
    this.#majSonnerie();
    if (!etait && !this.#paires.has(siege)) return;
    if (etait && this.#dans) {
      this.#d.annonce?.("depart");
      this.#noterDepart(siege, gratuit);
    }
    this.#fermer(siege);
    this.#majSeul();
    this.#finSiVide();
    this.#d.change();
  }

  /** Départ montré quelques secondes dans l'écran d'appel (APPELS-10). */
  #noterDepart(siege: number, gratuit: boolean): void {
    const d: Depart = { siege, gratuit };
    this.departs = [...this.departs.filter((x) => x.siege !== siege), d];
    this.#d.plusTard(REPONSE_VUE_MS, () => {
      this.departs = this.departs.filter((x) => x !== d);
      this.#d.change();
    });
  }

  /** Message d'appel déchiffré, venu du siège `siege` (authentifié par MLS). */
  recu(siege: number, m: MessageAppel): void {
    if (siege === this.#d.moi) return;
    const id = hex(m.appel);
    if (m.k === "appel_present") return this.#present(siege, id, m.video, m.muet === true, m.masque === true);
    if (m.k === "appel_sonne") return this.#sonne(siege, id, m.video, m.pour);
    if (id !== this.#id) return;
    if (m.k === "appel_fin") {
      this.parti(siege, m.gratuit === true);
      // Le dernier autre a raccroché : rien à attendre (la minute de `#majSeul` vaut pour une coupure).
      if (this.debut !== null && this.#presents.size === 0 && !m.gratuit && !this.#sonnent()) this.quitter();
      return;
    }
    if (m.k === "appel_refus") {
      if (this.#dans && this.appeles.get(siege) === "sonne") this.#appele(siege, m.attente === true ? "attente" : "refus");
      return;
    }
    if (!this.#dans || m.pour !== this.#d.moi || !this.#presents.has(siege)) return;
    if (m.sorte === "glace") return this.#glace(siege, m.x);
    const cle = `${siege}:${m.sorte}`;
    if (m.i === 0) this.#morceaux.set(cle, { n: m.n, parts: [] });
    const a = this.#morceaux.get(cle);
    if (!a || a.n !== m.n || a.parts.length !== m.i || m.n > MORCEAUX_MAX) {
      this.#morceaux.delete(cle);
      return;
    }
    a.parts.push(m.x);
    if (a.parts.length < a.n) return;
    this.#morceaux.delete(cle);
    const sdp = filtrerSdp(a.parts.join(""), this.#direct(siege));
    if (m.sorte === "offre") {
      // Offres en rafale : une connexion établie ou trop récente n'est pas
      // refaite ; sinon chaque offre remplaçait la précédente et saturait notre file d'envoi.
      const p = this.#paires.get(siege);
      if (p && (p.lien === "lie" || this.#d.maintenant() - p.debut < OFFRE_INTERVALLE_MS)) return;
      if (!offreSaine(sdp)) return;
      // Appelant gratuit encore sans identifiants : l'offre attend qu'ils arrivent (n° 8).
      if (!this.#relais) {
        if (siege < this.#d.moi) this.#offresTot.set(siege, sdp);
        return;
      }
      void this.#repondre(siege, sdp);
    }
    else void this.#reponse(siege, sdp);
  }

  /**
   * Sonnerie reçue : seulement si elle nous vise, pour l'appel connu, et hors de l'appel. En
   * attente des appels gratuits (sans pass sur l'appareil) : ni sonnerie ni vibration, refus
   * envoyé tout seul (l'appelant lit « ne peut pas rejoindre pour le moment ») et une ligne
   * discrète (n° 28). Une sonnerie répétée ne prolonge ni ne change la première ; un autre appelant
   * attend son tour (`#majSonnerie`).
   */
  #sonne(siege: number, id: string, video: boolean, pour: number[]): void {
    if (!pour.includes(this.#d.moi) || this.#dans || this.#entree || this.#appelants.has(siege)) return;
    const attente = !this.offre && this.temps().attente > 0;
    const appelant = { video, fin: this.#d.maintenant() + SONNERIE_MS };
    if (this.#id === null) this.#adopter(id);
    if (id !== this.#id) {
      // Deux appels lancés en même temps : gardé jusqu'à ce que les deux n'en fassent qu'un (`#present`).
      if (!attente) this.#appelants.set(siege, appelant);
      return;
    }
    // Présence perdue (trame volatile) : la sonnerie la vaut ; relais seulement tant qu'elle n'a rien dit d'autre.
    if (!this.#presents.has(siege)) this.#present(siege, id, video, false, true);
    if (attente) {
      this.#mettre({ k: "appel_refus", appel: deHex(id), attente: true });
      this.manque = { de: siege, video };
      this.#veiller();
      this.#d.change();
      return;
    }
    this.#appelants.set(siege, appelant);
    this.#majSonnerie();
    this.#veiller();
    this.#d.change();
  }

  #present(siege: number, id: string, video: boolean, muet: boolean, masque: boolean): void {
    if (this.#id === null) this.#adopter(id);
    else if (id !== this.#id && !this.#dans && !this.#entree && this.#presents.size === 1 && this.#presents.has(siege)) {
      // Le seul présent en annonce un autre (page rechargée sans avoir raccroché) : l'ancien est fini.
      this.#appelants.delete(siege);
      this.#majSonnerie();
      this.#bascules.clear();
      this.#adopter(id);
    } else if (id !== this.#id) {
      // Deux appels lancés en même temps : le plus petit identifiant l'emporte. Seulement tant
      // qu'aucune connexion n'est établie, et une fois par siège (des
      // identifiants toujours plus petits démontaient sinon toutes les connexions de tous, en
      // boucle) ; ensuite, l'appel concurrent est ignoré.
      const lie = [...this.#paires.values()].some((p) => p.lien === "lie");
      if (id > this.#id || this.#bascules.has(siege) || lie) return;
      this.#bascules.add(siege);
      for (const s of [...this.#paires.keys()]) this.#fermer(s);
      this.#presents.clear();
      this.#adopter(id);
      if (this.#dans) this.#annoncer(true);
    }
    const avant = this.#presents.get(siege);
    this.#presents.set(siege, { vu: this.#d.maintenant(), video, muet, masque, essais: avant?.essais ?? 0 });
    if (this.appeles.has(siege)) this.#appele(siege, null);
    this.#majSonnerie();
    if (this.#dans) {
      this.debut ??= this.#d.maintenant();
      // Un nouveau venu ne sait pas encore qui est là : on se redit aussitôt.
      if (!avant) {
        this.#annoncer(false);
        this.#d.annonce?.("arrivee");
        this.departs = this.departs.filter((x) => x.siege !== siege);
      }
      this.#majSeul();
      // Appelant gratuit : quelqu'un a décroché, nos identifiants maintenant (n° 8).
      if (this.#gratuitAttendu) void this.#relaisAuDecroche();
      const p = this.#paires.get(siege);
      // Jamais établie : l'offre ou la réponse s'est perdue (signaux non gardés par le serveur).
      if (p?.lien === "connexion" && this.#d.moi < siege && this.#d.maintenant() - p.debut > LIAISON_MS) this.#fermer(siege);
      if (!this.#paires.has(siege) && this.#d.moi < siege && this.#paires.size < APPEL_MAX - 1) void this.#offrir(siege);
    }
    this.#veiller();
    this.#d.change();
  }

  // --- Connexions -------------------------------------------------------------------------------

  #paire(siege: number, offre: boolean): Paire | null {
    const r = this.#relais;
    if (!r) return null;
    this.#fermer(siege);
    const pc = this.#d.pair({
      iceServers: [{ urls: r.urls, username: r.username, credential: r.credential }],
      iceTransportPolicy: this.#direct(siege) ? "all" : "relay",
      bundlePolicy: "max-bundle",
      rtcpMuxPolicy: "require",
    });
    const p: Paire = { pc, offre, son: null, image: null, attente: [], distante: false, lien: "connexion", debut: this.#d.maintenant() };
    this.#paires.set(siege, p);
    const id = this.#id;
    pc.onicecandidate = (e) => {
      const c = e.candidate;
      if (!c || !c.candidate || !candidatPermis(c.candidate, this.#direct(siege)) || this.#paires.get(siege) !== p || !id) return;
      const x = JSON.stringify({ c: sansAdresseLiee(c.candidate), m: c.sdpMid ?? null, l: c.sdpMLineIndex ?? null });
      if (ASCII.test(x)) this.#mettre({ k: "appel_signal", appel: deHex(id), pour: siege, sorte: "glace", i: 0, n: 1, x });
    };
    pc.ontrack = (e) => {
      // Une piste par sorte au plus : une offre piégée ne fait pas empiler des pistes.
      // Chaque piste dans un flux neuf, rempli avant d'être donné à un élément : jamais de piste
      // ajoutée après coup à un flux déjà posé (WebKit peut l'ignorer), jamais son et image
      // dans le même flux (voir Participant).
      const k = e.track.kind;
      if (this.#paires.get(siege) !== p || (k !== "audio" && k !== "video") || (k === "audio" ? p.son : p.image)) return;
      const f = this.#d.flux();
      f.addTrack(e.track);
      if (k === "audio") p.son = f;
      else p.image = f;
      this.#d.change();
    };
    pc.onconnectionstatechange = () => {
      if (this.#paires.get(siege) !== p) return;
      const s = pc.connectionState;
      if (s === "connected") {
        p.lien = "lie";
        const pr = this.#presents.get(siege);
        if (pr) pr.essais = 0;
        this.#borner();
      } else if (s === "failed" || s === "closed") {
        this.#fermer(siege);
        const pr = this.#presents.get(siege);
        // Le plus petit siège reprend la main : trois reprises rapides, puis une à chaque présence redite (15 s).
        if (s === "failed" && pr && this.#dans && this.#d.moi < siege && pr.essais < REESSAIS_PAIRE) {
          pr.essais++;
          this.#d.plusTard(2_000, () => {
            if (this.#dans && this.#presents.has(siege) && !this.#paires.has(siege)) void this.#offrir(siege);
          });
        }
      } else if (s === "disconnected") p.lien = "coupe";
      this.#d.change();
    };
    return p;
  }

  /** Son : Opus avec redondance (RED) en premier quand l'appareil la connaît (avecRedondance). */
  #redondance(t: RTCRtpTransceiver): void {
    const c = this.#d.codecsAudio?.();
    const l = c ? avecRedondance(c) : null;
    if (!l) return;
    try {
      t.setCodecPreferences(l);
    } catch {
      // Navigateur qui refuse la préférence : Opus seul, comme avant.
    }
  }

  /**
   * Débit vidéo borné sur chaque connexion établie, selon leur nombre (debitVideo) : refait
   * quand une connexion s'établit ou se ferme.
   */
  #borner(): void {
    const liees = [...this.#paires.values()].filter((p) => p.lien === "lie");
    const max = debitVideo(liees.length);
    for (const p of liees) {
      const s = p.video;
      if (!s) continue;
      try {
        const q = s.getParameters();
        if (!q.encodings || q.encodings.length === 0) q.encodings = [{}];
        if (q.encodings[0]!.maxBitrate === max) continue;
        q.encodings[0]!.maxBitrate = max;
        void s.setParameters(q).catch(() => {});
      } catch {
        // Navigateur sans réglage du débit : la résolution demandée (640 × 360) le borne déjà.
      }
    }
  }

  async #offrir(siege: number): Promise<void> {
    const p = this.#paire(siege, true);
    if (!p) return;
    try {
      const a = this.#local?.getAudioTracks()[0] ?? "audio";
      const v = this.#local?.getVideoTracks()[0] ?? "video";
      const ta = p.pc.addTransceiver(a, { direction: "sendrecv" });
      this.#redondance(ta);
      p.audio = ta.sender;
      p.video = p.pc.addTransceiver(v, { direction: "sendrecv" }).sender;
      await p.pc.setLocalDescription(await p.pc.createOffer());
      if (this.#paires.get(siege) !== p) return;
      this.#decrire(siege, "offre", p.pc.localDescription?.sdp ?? "");
    } catch {
      if (this.#paires.get(siege) === p) this.#fermer(siege);
    }
  }

  async #repondre(siege: number, sdp: string): Promise<void> {
    // Seul le plus petit siège propose : une offre venue d'un siège plus grand est ignorée.
    if (siege > this.#d.moi) return;
    const tot = this.#tot.get(siege) ?? [];
    const p = this.#paire(siege, false);
    if (!p) return;
    p.attente = tot;
    try {
      await p.pc.setRemoteDescription({ type: "offer", sdp });
      if (this.#paires.get(siege) !== p) return;
      p.distante = true;
      for (const t of p.pc.getTransceivers()) {
        const sorte = t.receiver.track.kind;
        t.direction = "sendrecv";
        if (sorte === "audio" && !p.audio) {
          this.#redondance(t);
          p.audio = t.sender;
          await t.sender.replaceTrack(this.#local?.getAudioTracks()[0] ?? null);
        } else if (sorte === "video" && !p.video) {
          p.video = t.sender;
          await t.sender.replaceTrack(this.#local?.getVideoTracks()[0] ?? null);
        }
      }
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      if (this.#paires.get(siege) !== p) return;
      this.#decrire(siege, "reponse", p.pc.localDescription?.sdp ?? "");
      await this.#vider(p);
    } catch {
      if (this.#paires.get(siege) === p) this.#fermer(siege);
    }
  }

  async #reponse(siege: number, sdp: string): Promise<void> {
    const p = this.#paires.get(siege);
    if (!p || !p.offre || p.distante) return;
    try {
      p.distante = true;
      await p.pc.setRemoteDescription({ type: "answer", sdp });
      await this.#vider(p);
    } catch {
      if (this.#paires.get(siege) === p) this.#fermer(siege);
    }
  }

  #glace(siege: number, x: string): void {
    const p = this.#paires.get(siege);
    let o: unknown;
    try {
      o = JSON.parse(x);
    } catch {
      return;
    }
    if (!o || typeof o !== "object") return;
    const { c, m, l } = o as { c?: unknown; m?: unknown; l?: unknown };
    if (typeof c !== "string" || !candidatPermis(c, this.#direct(siege))) return;
    if (m !== null && typeof m !== "string") return;
    if (l !== null && !(Number.isInteger(l) && (l as number) >= 0 && (l as number) < 16)) return;
    const cand: RTCIceCandidateInit = { candidate: sansAdresseLiee(c), sdpMid: m as string | null, sdpMLineIndex: l as number | null };
    if (!p) {
      const t = this.#tot.get(siege) ?? [];
      if (t.length < 64) t.push(cand);
      this.#tot.set(siege, t);
      return;
    }
    if (!p.distante || p.pc.remoteDescription === null) {
      if (p.attente.length < 64) p.attente.push(cand);
      return;
    }
    void p.pc.addIceCandidate(cand).catch(() => {});
  }

  async #vider(p: Paire): Promise<void> {
    const a = p.attente;
    p.attente = [];
    for (const c of a) await p.pc.addIceCandidate(c).catch(() => {});
  }

  #decrire(siege: number, sorte: "offre" | "reponse", brut: string): void {
    const id = this.#id;
    const sdp = filtrerSdp(brut, this.#direct(siege));
    if (!id || !ASCII.test(sdp)) return this.#fermer(siege);
    const n = Math.ceil(sdp.length / MORCEAU);
    if (n > MORCEAUX_MAX) return this.#fermer(siege);
    for (let i = 0; i < n; i++) this.#mettre({ k: "appel_signal", appel: deHex(id), pour: siege, sorte, i, n, x: sdp.slice(i * MORCEAU, (i + 1) * MORCEAU) });
  }

  #adopter(id: string): void {
    this.#id = id;
  }

  #fermer(siege: number): void {
    this.#tot.delete(siege);
    // Ce qui restait à envoyer à ce siège ne sert plus (une offre ou une réponse remplacée).
    this.#file = this.#file.filter((f) => !(f.m.k === "appel_signal" && f.m.pour === siege));
    const p = this.#paires.get(siege);
    if (!p) return;
    this.#paires.delete(siege);
    this.#morceaux.delete(`${siege}:offre`);
    this.#morceaux.delete(`${siege}:reponse`);
    p.pc.onicecandidate = p.pc.ontrack = p.pc.onconnectionstatechange = null;
    this.#d.liberer?.(p.pc.getTransceivers().map((t) => t.receiver.track));
    try {
      p.pc.close();
    } catch {
      // déjà fermée
    }
    for (const f of [p.son, p.image]) for (const t of f?.getTracks() ?? []) t.stop();
    // Un participant de moins : les autres flux peuvent reprendre du débit.
    if (p.lien === "lie") this.#borner();
  }

  #lacher(): void {
    this.#arreter(this.#local?.getTracks() ?? []);
    this.#local = null;
    this.#apercu = null;
    this.#relais = null;
    this.micro = true;
    this.camera = false;
    this.face = "user";
  }

  #finSiVide(): void {
    if (this.#presents.size === 0 && !this.#dans) {
      if (this.sonnerie) {
        this.#appelants.delete(this.sonnerie.de);
        this.#majSonnerie();
        this.#d.change();
      }
      this.#id = null;
      this.#bascules.clear();
      this.#tic?.();
      this.#tic = null;
    }
  }

  // --- Présence et file d'envoi ---------------------------------------------------------------------

  #annoncer(force: boolean): void {
    if (!this.#dans || !this.#id) return;
    const t = this.#d.maintenant();
    if (!force && t - this.#dernierePresence < 1_000) return;
    this.#dernierePresence = t;
    // Une présence en file suffit : la plus récente remplace l'ancienne, en tête de file (elle
    // dit que nous sommes là : jamais retardée derrière la signalisation), après la fin de
    // l'appel précédent si elle attend encore.
    const reste = this.#file.filter((f) => f.m.k !== "appel_present");
    const fins = reste.filter((f) => f.m.k === "appel_fin");
    const m: MessageAppel = { k: "appel_present", appel: deHex(this.#id), video: this.camera, ...(this.micro ? {} : { muet: true }), ...(this.#d.masquerIp?.() ? { masque: true } : {}) };
    this.#file = [...fins, { m, depuis: t }, ...reste.filter((f) => f.m.k !== "appel_fin")];
    this.#pousser();
  }

  /** Toutes les 5 s tant qu'un appel est connu : présence redite, participants muets retirés. */
  #veiller(): void {
    if (this.#tic || this.#id === null) return;
    const tour = () => {
      this.#tic = null;
      const t = this.#d.maintenant();
      let change = false;
      for (const [s, p] of [...this.#presents]) {
        if (t - p.vu > PRESENCE_PERDUE_MS) {
          this.#presents.delete(s);
          this.#fermer(s);
          if (this.#dans) {
            this.#d.annonce?.("depart");
            this.#noterDepart(s, false);
          }
          change = true;
        } else if (t - p.vu > PRESENCE_DOUTE_MS) change = true; // montré « connexion perdue »
      }
      if (change) this.#majSeul();
      if (this.#dans && t - this.#dernierePresence >= PRESENCE_MS) this.#annoncer(true);
      this.#finSiVide();
      if (change) this.#d.change();
      if (this.#id !== null) this.#tic = this.#d.plusTard(5_000, tour);
    };
    this.#tic = this.#d.plusTard(5_000, tour);
  }

  #mettre(m: MessageAppel): void {
    this.#file.push({ m, depuis: this.#d.maintenant() });
    this.#pousser();
  }

  #pousser(): void {
    if (this.#videur) return;
    const t = this.#d.maintenant();
    this.#jetons = Math.min(RAFALE, this.#jetons + ((t - this.#jetonsA) / 1000) * PAR_SECONDE);
    this.#jetonsA = t;
    while (this.#file.length > 0) {
      const f = this.#file[0]!;
      if (t - f.depuis > ABANDON_MS) {
        this.#file.shift();
        continue;
      }
      if (this.#jetons < 1 || !this.#d.envoyer(f.m)) {
        // Cadence atteinte ou moteur occupé (Commit en cours) : on réessaie un peu plus tard, dans l'ordre.
        this.#videur = this.#d.plusTard(400, () => {
          this.#videur = null;
          this.#pousser();
        });
        return;
      }
      this.#jetons--;
      this.#file.shift();
    }
  }
}
