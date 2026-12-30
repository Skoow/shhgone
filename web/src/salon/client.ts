// Client du salon : WebSocket du serveur (« Protocole ») et moteur
// MLS (salon/engine.ts), sans aucune vue. Seul fichier du site qui ouvre un WebSocket
// (source-rules.test.ts). Il suit le contrat de l'appelant du moteur (engine/salon/src/groupe.rs)
// et les spec salon v3 §3.6.1 :
// - accueil : `0x0D` → `remplacerAnnonces` avant toute trame, KeyPackage publié hors du groupe ;
//   `0x02`/`0x0A` → `annoncer` ; `0x03` → `marquerParti` ; `0x09` → `marquerExclu` ; `0x01` →
//   `recevoirTrame` (siège attesté) ; l'arrivant y passe tout dès sa création ;
// - fin du rattrapage : pong du ping envoyé après l'accueil ; avant lui, personne
//   n'est ajouté ; ajouts et retraits faits par le plus petit siège en ligne du groupe ;
// - arrivant en attente : KeyPackage republié à chaque `0x07` en ligne, `0x02`, `0x0A` (15),
//   au plus toutes les 5 s ; `attente_pleine` ou retard (`epoque_perdue`) → reprise (6, C-2 5) ;
// - envoi : une seule trame `0x01` en vol, réglée par `0x0F` (rang), `0x0B` (mêmes octets après
//   le délai) ou `0x0C` (échec) ; refus du moteur (`commit_en_cours`, `retrait_en_attente`) :
//   le message attend, il ne part jamais par un autre chemin (23) ; volatils refusés : `ecrit`
//   abandonné, accusés regroupés avec les suivants ;
// - accusés `recu`/`vu` groupés, une trame au plus toutes les 2,5 s (19) ; `0x05` pour une trame
//   des règles 1 à 3 qui ne donne aucun message lisible (14), et pour un message vu ;
// - renouvellement MLS après 100 trames envoyées ou 1 h (12) ;
// - fermetures : 1001 (arrêt ou mise à jour du serveur : salon repris avec le même jeton, spec v3
//   §5.2), 1011, 4006, coupure → reconnexion avec `depuis` (1 s, 2 s… 30 s) ;
//   4004 → nouvelle entrée par `rejoindre` (16) ; 4005 → arrêt sans reconnexion (35) ; 4002 ou
//   `0x05` raison 5 → exclusion ; `0x05` raisons 1, 2, 7, 8 (modéré, D42-77) → fin du salon ;
// - groupe orphelin (17) : le créateur hors du groupe recrée le groupe à la fin
//   du rattrapage si aucun autre siège n'est en ligne, sinon 10 s plus tard sans Welcome.
// - retour sur le même appareil (décision du propriétaire du 6 décembre, campagne d'essais,
//   n° 5) : `restaurer` relit l'état MLS gardé (même identité, même époque) et se reconnecte avec
//   `depuis` = dernier rang vu ; le rattrapage relit les messages encore en vie. L'état relu ne
//   chiffre rien avant un Commit : `renouveler` à la fin du rattrapage. Échec (état illisible,
//   siège repris ailleurs, retard sur le groupe pendant le premier rattrapage) : reprise (nouvelle
//   identité), événement `restauration` faux ;
// Secrets : K_lien et S_gestion gardés en mémoire de la page seulement, mis à zéro à `fermer` ;
// K_accès_s, K_preuve_s et J_gestion mis à zéro après chaque requête. L'état exporté
// (`exporterEtat`) est SECRET : l'appelant le chiffre aussitôt (salon/preuve.ts) et l'efface.
import * as api from "./api";
import { DEPUIS_REPRISE, RAISONS_FIN, accueil, lire, lu, ping, PREND_UN_RANG, quitter, retirer as retirerTrame, trame as trameClient, type Enregistrement } from "./protocole";
import type { Annonce, ClesSalon, EnveloppeEnvoi, Evenement, Message, ProfilSigne, Regle, Salon, SalonEngine } from "./engine";

/** Ce que le client attend d'un WebSocket (celui du navigateur, ou un faux en test). */
export type WsLike = {
  binaryType: string;
  readonly readyState: number;
  send(b: Uint8Array<ArrayBuffer>): void;
  close(code?: number): void;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  onerror: ((e: unknown) => void) | null;
};

export type Horloge = {
  maintenant(): number;
  plus_tard(ms: number, f: () => void): () => void;
};

export type Deps = {
  net: api.Net;
  eng: SalonEngine;
  /** WebSocket vers `url` (navigateur : celui de la page, créé par salon.svelte.ts). */
  ouvrirWS(url: string): WsLike;
  horloge?: Horloge;
  /** Octets aléatoires (ping). */
  alea?(n: number): Uint8Array<ArrayBuffer>;
  /**
   * Preuve anti-robot (ALTCHA), calculée quand le serveur l'exige pour entrer (trop d'essais faux
   * sur ce salon : 403 antirobot). Absente : le refus est rendu tel quel.
   */
  preuveRobot?(): Promise<api.PreuveRobot>;
  /**
   * Profils signés connus (le nôtre compris) mis dans la description déposée (salon à entrée
   * libre, D42-113) : l'arrivant y lit les pseudonymes des membres absents. Le moteur écarte
   * ceux qui ne sont pas signés par la feuille actuelle de leur siège.
   */
  carnet?(): ProfilSigne[];
};

/** Arrivants ajoutés par un même Commit, au plus (moteur : AJOUTS_MAX, D42-50). */
const AJOUTS_MAX = 4;

/** Attente au plus avant de refaire seul une entrée refusée par une limite (au-delà : fin). */
const ATTENTE_ENTREE_MAX_S = 600;

/** Pourquoi le salon s'arrête pour cet appareil. */
export type Fin = "expire" | "detruit" | "exclu" | "remplace" | "interrompu" | "quitte" | "introuvable" | "modere" | "invitation_changee" | "entree_refusee" | "complet" | "deconnecte";

/** Événements du client, dans l'ordre où ils arrivent. */
export type EvClient =
  | { k: "liste"; createur: number; annonces: { siege: number; nonce: Uint8Array; derniereMin: number }[]; seq: number }
  | { k: "arrivee" | "reprise"; siege: number; seq: number }
  | { k: "depart"; siege: number; seq: number }
  | { k: "exclusion"; siege: number | undefined; seq: number; r: number }
  | { k: "presence"; siege: number; enLigne: boolean; derniereMin: number }
  | { k: "message"; seq: number; siege: number; recuMs: number; epoque: number; enveloppe: EnveloppeRecue }
  /** `parMoi` : à l'écho de notre propre Commit (celui qui a fait entrer relaie le carnet des profils, SALON-ACCES-5). */
  | { k: "membres"; ajoutes: number[]; retires: number[]; createurRevenu: boolean; membres: number[]; parMoi?: boolean }
  | { k: "efface"; cible: number }
  | { k: "reglages"; depart: number; secondes: number; places: number }
  /** 0x11 : messages effacés 24 h après leur arrivée sans que ce siège les ait lus. */
  | { k: "expires"; n: number }
  | { k: "groupe"; dansLeGroupe: boolean }
  | { k: "connexion"; etat: "connexion" | "ouvert" | "coupe" }
  /** Fin d'un rattrapage : `exporterEtat` peut rendre un état sûr (à garder sans attendre). */
  | { k: "rattrape" }
  | { k: "chiffre"; local: number; id: Uint8Array }
  /** `enveloppe` : le message accepté tel qu'il a été chiffré (journal gardé sur l'appareil). */
  | { k: "accepte"; local: number; id: Uint8Array; seq: number; enveloppe?: EnveloppeRecue }
  | { k: "echec"; local: number; code: string }
  /**
   * Envoi retenu depuis `depuisMs` (null : plus rien n'attend). `raison` (SALON-ACCES-11) :
   * « retrait » (un départ ou une exclusion reçus, retrait en cours), « cles » (un Commit attend
   * son écho), « groupe » (hors du groupe : en attente d'un membre en ligne).
   */
  | { k: "attente"; depuisMs: number | null; raison?: "retrait" | "cles" | "groupe" }
  /** Limite de trames du serveur (0x0B) : l'envoi en attente repart tout seul dans `secondes` + 1 s. */
  | { k: "ralenti"; secondes: number }
  | { k: "nouvelleEntree"; siege: number }
  /** Salon renouvelé (0x10) : tout ce qui est de rang ≤ `depart` est effacé, le groupe est recréé. */
  | { k: "renouvellement"; depart: number }
  /** Invitation changée : groupe refondé ; `kMaitre` (K_maître_s', SECRET : copie à effacer) pour la preuve de membre. */
  | { k: "rotation"; kMaitre: Uint8Array }
  /** Nom du salon (D42-69) ; `change` : renommé pendant que nous étions dans le groupe (pas le nom reçu à l'entrée). */
  | { k: "nom"; nom: string; change: boolean }
  /** Renommage voulu par ce créateur et abandonné après coup (rejoué après un Commit en cours). */
  | { k: "nomRefuse"; raison: "ancienne_version" | "abandon" }
  /**
   * Retour par l'état gardé (`restaurer`) : `ok` à la fin du premier rattrapage (même identité,
   * messages encore en vie relus) ; faux si l'état n'a pas pu servir (reprise : nouvelle identité,
   * les messages d'avant ne sont plus lisibles sur cet appareil).
   */
  | { k: "restauration"; ok: boolean }
  /** Entrée par la description (D42-113) : profils signés des membres, lus dans son carnet. */
  | { k: "carnet"; seq: number; profils: ProfilSigne[] }
  /** Description et clé de retour déposées (créateur : « Salon prêt » attend ce moment). */
  | { k: "pret" }
  | { k: "fin"; raison: Fin };

/** Enveloppe lue (types du moteur). */
export type EnveloppeRecue = Extract<Evenement, { type: "message" }>["enveloppe"];

const ATTENTE_KP_MS = 5_000;
/** Entrée libre (D42-113) : description attendue au plus 10 s avant une nouvelle lecture (§7.3). */
const ATTENTE_DESCRIPTION_MS = 10_000;
/** Premier nouvel essai d'une lecture ratée (réseau). */
const RELIRE_DESCRIPTION_MS = 2_500;
/** Nouvel essai d'une entrée perdue : délai tiré dans [0, 500] ms (§7.3). */
const COURSE_MAX_MS = 500;
/** Entrées perdues de suite avant d'arrêter (deux Commits par arrivant, 20 membres : 38 au pire). */
const ENTREES_PERDUES_MAX = 50;
/** Description périmée après le Commit d'un autre : redéposée par nous après 4 à 6 s s'il ne l'a pas fait. */
const DEPOT_SECOURS_MS = 4_000;
/** Trames gardées entre un 0x09 et l'adoption de la nouvelle invitation, au plus. */
const TAMPON_MAX = 2_000;
const ORPHELIN_MS = 10_000;
const ACCUSES_MS = 2_500;
/**
 * « En train d'écrire » (spec §39, S34) : envoyé au top suivant d'une grille fixe de 2,5 s
 * (origine : la création du client), jamais à la frappe même ; le serveur ne voit pas l'instant
 * exact où chaque personne commence à taper (audit du 5 décembre).
 */
export const ECRIT_MS = 2_500;
/** Délai jusqu'au top suivant de la grille, `ecoule` ms après son origine : dans ]0, ECRIT_MS]. */
export function attenteEcrit(ecoule: number): number {
  return ECRIT_MS - (((ecoule % ECRIT_MS) + ECRIT_MS) % ECRIT_MS);
}
/**
 * Retraits des modifications d'un message retiré pour tous (décision du propriétaire du
 * 6 décembre) : chaque `0x02` part seul, après un délai tiré au hasard dans
 * [RETRAIT_MIN_MS, RETRAIT_MAX_MS] (`crypto.getRandomValues`, jamais `Math.random`), pour que le
 * serveur ne voie plus partir ensemble, au même instant que celui du message, les retraits de
 * toutes ses modifications (il en déduisait leur nombre). 5 s au moins : au-delà de l'envoi
 * groupé d'un même geste et de la gigue du réseau ; 60 s au plus : la page reste en général
 * ouverte jusque-là (sinon, la modification s'efface sur le serveur selon sa règle, 24 h au plus).
 * Spécification du salon v3 §21 ; les apps feront de même.
 */
export const RETRAIT_MIN_MS = 5_000;
export const RETRAIT_MAX_MS = 60_000;
/** Essais d'un retrait différé qui ne part pas (WebSocket coupé) : chacun après un nouveau délai. */
const RETRAIT_ESSAIS = 5;
/** Délai d'un retrait différé, uniforme dans [RETRAIT_MIN_MS, RETRAIT_MAX_MS] (32 bits d'aléa). */
export function delaiRetrait(alea: (n: number) => Uint8Array): number {
  const b = alea(4);
  const u = ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
  return RETRAIT_MIN_MS + Math.floor((u * (RETRAIT_MAX_MS - RETRAIT_MIN_MS + 1)) / 2 ** 32);
}
const RENOUVELER_TRAMES = 100;
const RENOUVELER_MS = 3_600_000;
const RECONNEXION_MAX_MS = 30_000;
/** Sans réponse à une trame, ou sans rien recevoir avant la fin du rattrapage : WebSocket jugé mort, rouvert. */
export const ENVOI_MS = 15_000;
/** Trame de contrôle refusée faute de place sur le serveur : refaite après ce délai (secondes). */
const PLEIN_S = 10;
/** Durée pendant laquelle des messages d'avant notre entrée peuvent encore arriver. */
const ENTREE_RECENTE_MS = 10_000;

const horlogeParDefaut: Horloge = {
  maintenant: () => Date.now(),
  plus_tard: (ms, f) => {
    const t = setTimeout(f, ms);
    return () => clearTimeout(t);
  },
};
const aleaParDefaut = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const deHex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
const egal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Trame à envoyer ; `att` : le message d'origine (rechiffré après une reprise ou une nouvelle entrée). */
type EnVol = { octets: Uint8Array<ArrayBuffer>; local?: number; id?: Uint8Array; att?: EnAttente; volatile: boolean; envoye: boolean; relance?: () => void; garde?: () => void };
type EnAttente = { local: number; e: EnveloppeEnvoi; piece?: Uint8Array; depuis: number };

/** Résultat immédiat d'un renommage (créateur, D42-69). */
export type Renommage = "envoi" | "deja" | "ancienne_version" | "impossible";

export class ClientSalon {
  #siege: number;
  /** Siège de ce membre (il peut changer après une nouvelle entrée, 4004). */
  get siege(): number {
    return this.#siege;
  }
  /** Créateur : ce client détient S_gestion (dès l'entrée, ou repris par `reprendreLeRole`). */
  get createur(): boolean {
    return this.#sGestion !== undefined;
  }
  #deps: Required<Omit<Deps, "preuveRobot" | "carnet">> & Pick<Deps, "preuveRobot" | "carnet">;
  #cles: ClesSalon;
  #kLien: Uint8Array<ArrayBuffer>;
  #sGestion: Uint8Array<ArrayBuffer> | undefined;
  #jeton: string;
  #nonce: Uint8Array;
  #salon: Salon | undefined;
  #ws: WsLike | undefined;
  #ecouteurs = new Set<(e: EvClient) => void>();
  #presence = new Map<number, boolean>();
  #annonces = new Map<number, Uint8Array>();
  #kps = new Map<number, Uint8Array>();
  #dernierSeq = 0;
  #depart = 0;
  #rattrape = false;
  #ping: Uint8Array | undefined;
  #kpMs = -Infinity;
  /** Trames reçues avant notre entrée (rejouées par le moteur) : règle et heure de réception. */
  #regles = new Map<number, { regle: Regle; recuMs: number }>();
  #file: EnVol[] = [];
  #enVol: EnVol | undefined;
  #boite: EnAttente[] = [];
  #local = 0;
  #recus = new Set<string>();
  #vus = new Set<string>();
  #ouverts = new Set<string>();
  #telecharges = new Set<string>();
  #accusesTimer: (() => void) | undefined;
  #ecritTimer: (() => void) | undefined;
  /** Origine de la grille de « écrit ». */
  #origine: number;
  #envoyees = 0;
  /** Notre dernière entrée dans le groupe. */
  #entreeMs = -Infinity;
  #commitMs: number;
  #essais = 0;
  #reconnexion: (() => void) | undefined;
  /** Échéance de l'ouverture et du rattrapage, repoussée par tout ce qui arrive. */
  #silence: (() => void) | undefined;
  /** Lectures et retraits (0x05, 0x02) pas partis (WebSocket coupé) : envoyés à la fin du rattrapage. */
  #retenus: Uint8Array<ArrayBuffer>[] = [];
  /** Vrai pendant une nouvelle entrée (4004) : `#ws` est vide le temps de `rejoindre`, sans être à relancer. */
  #entreeEnCours = false;
  #orphelin: (() => void) | undefined;
  #perdues = new Set<number>();
  #fini = false;
  /** Plus grand numéro `r` d'exclusion ou de rotation vu (0x09). */
  #dernierR = 0;
  /** Dernière rotation dont nous tenons la clé (colis ouvert, ou G' adopté par le créateur). */
  #rAdopte = 0;
  /** Rattrapage attendu par `rotationAppliquee` (plusieurs à la fois possibles). */
  #surRattrapage: (() => void)[] = [];
  /** Nouvelle entrée différée par une limite du serveur : `reveiller` ne l'écourte pas. */
  #attenteEntree: (() => void) | undefined;
  /** Rotation de l'invitation préparée par le créateur, en attente de son envoi ou de son écho. */
  #rotation: { r: number; cles: ClesSalon; cle: Uint8Array; kLien: Uint8Array; envoyee: boolean; salon?: Salon } | undefined;
  /** Faux après une rotation reçue : l'ancien lien n'ouvre plus le salon (pas de nouvelle entrée par lui). */
  #lienValide = true;
  #attenteNotee: false | "retrait" | "cles" | "groupe" = false;
  #reglages: { depart: number; secondes: number; places: number } | undefined;
  /** Nom du salon demandé par le créateur (D42-69), en attente de son Commit ou de son écho. */
  #nomVoulu: string | undefined;
  /** Dernier nom lu dans le groupe (ou donné à la création) : repris quand le créateur fonde un groupe neuf. */
  #nomConnu: string | undefined;
  /** Dernier nom annoncé par un événement `nom`. */
  #nomVu: string | undefined;
  /** Retour par l'état gardé, jusqu'à la fin du premier rattrapage (ou son abandon). */
  #restaure = false;
  /** Sièges ajoutés par notre Commit en vol : une reprise sur un siège déjà membre ne change pas la liste des membres. */
  #ajoutsEnVol: number[] = [];
  /** Retraits différés en attente (`retirerTrames`) : annulés par `fermer`. */
  #retraits = new Set<() => void>();

  // --- Entrée libre (D42-113) ---
  /** graine_retour (32 octets, SECRET) : refait la clé privée de retour ; gardée par l'appelant. */
  #graine: Uint8Array<ArrayBuffer>;
  /** Description absente (404) : salon ouvert avant l'entrée libre, chemin v3 (KeyPackage). */
  #v3 = false;
  #lectureDescription = false;
  /** La dernière lecture de la description a échoué (réseau). */
  #lectureRatee = false;
  #attenteDescription: (() => void) | undefined;
  /** Plus grand R_d connu (0x12, dépôt, lecture) ; rang du Commit qui a ouvert notre époque. */
  #rDConnu = -1;
  #seqEpoque = 0;
  #depot: "non" | "en_cours" | "a_refaire" = "non";
  #depotSecours: (() => void) | undefined;
  #retourDepose = false;
  #descriptionDeposee = false;
  /** Notre profil signé republié depuis le dernier dépôt : redéposer même à R_d égal. */
  #carnetChange = false;
  #pretEmis = false;
  /** Trames reçues après un 0x09 (v4) et avant l'adoption de la nouvelle invitation. */
  #tampon: { seq: number; siege: number; recuMs: number; trame: Uint8Array }[] | undefined;
  #colisEnCours = false;
  /** Reprise : tout ce qui arrive avant de connaître notre arrivée (`#naitre`). */
  #accueil: Enregistrement[] | undefined;
  #entreesPerdues = 0;
  /** Description de l'entrée en cours, et de la dernière entrée perdue. */
  #rDEssayee = -1;
  #rDPerdue = -1;

  private constructor(deps: Deps, cles: ClesSalon, kLien: Uint8Array, sGestion: Uint8Array | undefined, e: api.Entree, graine?: Uint8Array) {
    this.#deps = { horloge: horlogeParDefaut, alea: aleaParDefaut, ...deps };
    this.#cles = cles;
    this.#kLien = kLien.slice();
    this.#sGestion = sGestion?.slice();
    this.#jeton = e.jeton;
    this.#siege = e.siege;
    this.#nonce = e.nonce;
    this.#commitMs = this.#deps.horloge.maintenant();
    this.#origine = this.#commitMs;
    // Rien de rang ≤ celui de notre entrée ne nous concerne (renouvellements d'avant compris).
    this.#depart = e.seq;
    this.#graine = graine ? graine.slice() : this.#deps.alea(32);
  }

  /**
   * Entre dans le salon : `rejoindre` (K_accès_s, K_preuve_s ; créateur : J_gestion), puis
   * l'état MLS (`creerGroupe` : création du salon, le créateur fonde le groupe), puis le
   * WebSocket. `cles` reste au client (libéré par `fermer`). Rend aussi l'entrée du serveur.
   */
  static async entrer(deps: Deps, o: { kLien: Uint8Array; cles: ClesSalon; sGestion?: Uint8Array; creerGroupe?: boolean; nom?: string; graineRetour?: Uint8Array }): Promise<{ client: ClientSalon; entree: api.Entree }> {
    const entree = await ClientSalon.rejoindre(deps, o);
    return { client: ClientSalon.ouvrir(deps, o, entree), entree };
  }

  /** `rejoindre` seul (le mot de passe est vérifié, une place est prise) ; `ouvrir` ensuite. */
  static async rejoindre(deps: Deps, o: { kLien: Uint8Array; cles: ClesSalon; sGestion?: Uint8Array }): Promise<api.Entree> {
    const entree = await ClientSalon.#rejoindre(deps, o.kLien, o.cles, o.sGestion);
    if ((o.sGestion !== undefined) !== (entree.siege === 0)) throw new Error("reponse_invalide");
    return entree;
  }

  /**
   * Mot de passe vérifié sans prendre de place (décision du propriétaire du 6 décembre, campagne
   * d'essais, n° 6) : mêmes refus que `rejoindre` (bad_password, limit, full, antirobot calculé
   * ici), aucune place prise. La place n'est prise qu'au clic « Entrer » (`rejoindre`).
   * `robot` : le serveur a déjà dit (meta) qu'une preuve anti-robot sera exigée : calculée d'emblée.
   */
  static async verifier(deps: Deps, o: { kLien: Uint8Array; cles: ClesSalon; sGestion?: Uint8Array; robot?: boolean }): Promise<void> {
    const acces = deps.eng.cleAcces(o.kLien);
    const kPreuve = o.cles.kPreuve();
    const j = o.sGestion ? deps.eng.jetonGestion(o.sGestion) : undefined;
    try {
      if (o.robot && deps.preuveRobot) return await api.verifier(deps.net, acces.k, kPreuve, j, await deps.preuveRobot());
      try {
        return await api.verifier(deps.net, acces.k, kPreuve, j);
      } catch (e) {
        if (!(e instanceof api.SalonError) || e.code !== "antirobot" || !deps.preuveRobot) throw e;
        return await api.verifier(deps.net, acces.k, kPreuve, j, await deps.preuveRobot());
      }
    } finally {
      acces.k.fill(0);
      acces.v.fill(0);
      kPreuve.fill(0);
      j?.fill(0);
    }
  }

  /**
   * Retour par la preuve de membre (D41-26) : même jeton, même siège, nouvelle identité. Aucun
   * `rejoindre` (aucun essai de mot de passe compté) : l'accueil demande une reprise (`0x0A`,
   * nouveau `nonce_arrivée`) ; l'état MLS naît au 0x0D qui suit. Jeton refusé (4004 : place
   * libérée, salon perdu par un arrêt brutal du serveur) : nouvelle entrée par `rejoindre`, comme
   * d'habitude ; après un redémarrage propre, le jeton reste valable (spec v3 §5.2).
   */
  static reprendre(deps: Deps, o: { kLien: Uint8Array; cles: ClesSalon; jeton: string; siege: number; sGestion?: Uint8Array; nom?: string; graineRetour?: Uint8Array }): ClientSalon {
    const e: api.Entree = { jeton: o.jeton, siege: o.siege, seq: 0, nonce: new Uint8Array(16), expiresInS: 0, maxMembers: 0, budgetLeft: 0, appels: false };
    const c = new ClientSalon(deps, o.cles, o.kLien, o.sGestion, e, o.graineRetour);
    // Nom du salon connu de l'appareil (liste de « Salons », D42-69 ; déjà nettoyé par l'appelant) :
    // le créateur qui revient sans état gardé et refonde le groupe, seul, le remet dans le groupe
    // neuf (sans lui, les arrivants suivants ne recevaient plus le nom : défaut du 6 décembre).
    // Ignoré pour un membre (seul le créateur fonde) ; un nom lu dans le groupe le remplace.
    if (o.sGestion) c.#nomConnu = o.nom;
    c.#repriseBase = true;
    c.#connecter(DEPUIS_REPRISE);
    return c;
  }
  /** Reprise : le 0x10 de l'accueil donne l'état courant (aucun renouvellement à appliquer). */
  #repriseBase = false;

  /**
   * Retour sur le même appareil (décision du propriétaire du 6 décembre, campagne d'essais,
   * n° 5) : état MLS gardé (`etat`, déjà déchiffré ; l'appelant le met à zéro ensuite), même
   * jeton, même siège, même identité. Reconnexion avec `depuis` = `dernierSeq` : le serveur
   * rend les trames encore en vie de rang plus grand. État illisible : `etat_illisible` (levé ici,
   * l'appelant passe par `reprendre`). Jeton refusé (4004) : nouvelle entrée, comme d'habitude.
   */
  static restaurer(
    deps: Deps,
    o: { kLien: Uint8Array; cles: ClesSalon; jeton: string; siege: number; sGestion?: Uint8Array; etat: Uint8Array; dernierSeq: number; depart: number; dernierR: number; nonce: Uint8Array; graineRetour?: Uint8Array },
  ): ClientSalon {
    const salon = deps.eng.Salon.importer(o.etat, o.cles);
    const e: api.Entree = { jeton: o.jeton, siege: o.siege, seq: o.depart, nonce: o.nonce.slice(), expiresInS: 0, maxMembers: 0, budgetLeft: 0, appels: false };
    const c = new ClientSalon(deps, o.cles, o.kLien, o.sGestion, e, o.graineRetour);
    c.#salon = salon;
    c.#dernierSeq = o.dernierSeq;
    c.#dernierR = o.dernierR;
    c.#restaure = true;
    // Membres relus : notre premier Commit (renouvellement) ne les compte pas comme arrivés.
    c.#membresVus = salon.membres();
    c.#verifierNom();
    c.#connecter(BigInt(o.dernierSeq));
    return c;
  }

  /**
   * État à garder sur l'appareil, avec ce qu'il faut pour se reconnecter (`restaurer`) ; null
   * s'il n'y en a pas de sûr maintenant (hors du groupe, Commit en vol, rattrapage ou rotation pas finis).
   * `etat` est SECRET : à chiffrer aussitôt, puis à mettre à zéro.
   */
  exporterEtat(): { etat: Uint8Array; dernierSeq: number; depart: number; dernierR: number; nonce: Uint8Array; jeton: string; siege: number } | null {
    const s = this.#salon;
    if (this.#fini || !s || !this.#rattrape || this.#tampon || !this.dansLeGroupe()) return null;
    let etat: Uint8Array;
    try {
      etat = s.exporter();
    } catch {
      return null; // commit_en_cours, non_membre : à la prochaine occasion
    }
    return { etat, dernierSeq: this.#dernierSeq, depart: this.#depart, dernierR: this.#dernierR, nonce: this.#nonce.slice(), jeton: this.#jeton, siege: this.siege };
  }

  /** État MLS et WebSocket d'une entrée déjà faite (`rejoindre`). */
  static ouvrir(deps: Deps, o: { kLien: Uint8Array; cles: ClesSalon; sGestion?: Uint8Array; creerGroupe?: boolean; nom?: string; graineRetour?: Uint8Array }, entree: api.Entree): ClientSalon {
    const c = new ClientSalon(deps, o.cles, o.kLien, o.sGestion, entree, o.graineRetour);
    // Nom donné à la création (D42-69) : dans le groupe dès sa fondation.
    const nom = o.creerGroupe === true ? o.nom : undefined;
    c.#nomConnu = nom;
    c.#salon = deps.eng.Salon.creer(entree.siege, entree.nonce, o.cles, o.creerGroupe === true, o.sGestion, nom);
    c.#verifierNom();
    c.#connecter(BigInt(entree.seq));
    return c;
  }

  static async #rejoindre(deps: Deps, kLien: Uint8Array, cles: ClesSalon, sGestion: Uint8Array | undefined): Promise<api.Entree> {
    const acces = deps.eng.cleAcces(kLien);
    const kPreuve = cles.kPreuve();
    const j = sGestion ? deps.eng.jetonGestion(sGestion) : undefined;
    try {
      try {
        return await api.rejoindre(deps.net, acces.k, kPreuve, j);
      } catch (e) {
        // Trop d'essais faux sur ce salon (d'autres connexions) : la preuve anti-robot est
        // calculée ici, sans geste, puis la même entrée repart une fois.
        if (!(e instanceof api.SalonError) || e.code !== "antirobot" || !deps.preuveRobot) throw e;
        return await api.rejoindre(deps.net, acces.k, kPreuve, j, await deps.preuveRobot());
      }
    } finally {
      acces.k.fill(0);
      acces.v.fill(0);
      kPreuve.fill(0);
      j?.fill(0);
    }
  }

  /** graine_retour (SECRET, copie à effacer) : à garder avec le retour (coffre, état gardé). */
  graineRetour(): Uint8Array<ArrayBuffer> {
    return this.#graine.slice();
  }

  /** Abonnement aux événements ; rend le désabonnement. */
  ecouter(f: (e: EvClient) => void): () => void {
    this.#ecouteurs.add(f);
    return () => this.#ecouteurs.delete(f);
  }

  /** Membres du groupe au dernier événement `membres` émis (différence à l'écho de notre Commit). */
  #membresVus: number[] = [];

  #emettre(e: EvClient): void {
    if (e.k === "membres") this.#membresVus = e.membres;
    for (const f of [...this.#ecouteurs]) f(e);
  }

  /** Sièges du groupe MLS (vide hors du groupe). */
  membres(): number[] {
    return this.#salon?.membres() ?? [];
  }
  dansLeGroupe(): boolean {
    return this.#salon?.epoque() !== undefined;
  }
  /** Code du salon (5 groupes de 5 chiffres), le même chez tous les membres, ou null. */
  codeSalon(): string | null {
    try {
      return this.#salon?.codeSalon() ?? null;
    } catch {
      return null;
    }
  }
  /** `nonce_arrivée` courant d'un siège (exclusion : le serveur refuse un siège réattribué). */
  nonceDe(siege: number): Uint8Array | undefined {
    return this.#annonces.get(siege)?.slice();
  }
  enLigne(siege: number): boolean {
    return this.#presence.get(siege) === true;
  }
  get reglages() {
    return this.#reglages;
  }

  // --- WebSocket -------------------------------------------------------------------------------

  #connecter(depuis: bigint): void {
    if (this.#fini) return;
    this.#finSilence();
    // Jamais deux connexions : une ancienne encore là est fermée (son onclose est ignoré).
    const ancien = this.#ws;
    this.#ws = undefined;
    try {
      ancien?.close(1000);
    } catch {
      // déjà fermé
    }
    this.#rattrape = false;
    this.#accueil = undefined;
    this.#presence.clear();
    this.#emettre({ k: "connexion", etat: "connexion" });
    const url = this.#deps.net.origin.replace(/^http/, "ws") + "/api/rooms/ws";
    let ws: WsLike;
    try {
      ws = this.#deps.ouvrirWS(url);
    } catch {
      this.#planifierReconnexion();
      return;
    }
    ws.binaryType = "arraybuffer";
    this.#ws = ws;
    this.#armerSilence();
    ws.onopen = () => {
      if (this.#ws !== ws) return;
      ws.send(accueil(this.#jeton, depuis));
    };
    ws.onmessage = (ev) => {
      if (this.#ws !== ws || !(ev.data instanceof ArrayBuffer)) return;
      if (this.#silence) this.#armerSilence();
      const r = lire(new Uint8Array(ev.data));
      if (r) this.#recevoir(r);
    };
    ws.onclose = (ev) => {
      if (this.#ws !== ws) return;
      this.#ws = undefined;
      this.#ferme(ev.code);
    };
    ws.onerror = () => undefined;
  }

  #armerSilence(): void {
    this.#finSilence();
    this.#silence = this.#deps.horloge.plus_tard(ENVOI_MS, () => this.#couper());
  }
  #finSilence(): void {
    this.#silence?.();
    this.#silence = undefined;
  }

  /** Connexion jugée morte : fermée ici, sans attendre que le navigateur le voie. */
  #couper(): void {
    const ws = this.#ws;
    this.#ws = undefined;
    try {
      ws?.close(1000);
    } catch {
      // déjà fermé
    }
    this.#ferme(1001);
  }

  #envoyerOuRetenir(b: Uint8Array<ArrayBuffer>): void {
    if (!this.#envoyerWS(b)) this.#retenus.push(b);
  }

  #envoyerWS(b: Uint8Array<ArrayBuffer>): boolean {
    const ws = this.#ws;
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(b);
      return true;
    } catch {
      return false;
    }
  }

  #ferme(code: number): void {
    this.#finSilence();
    this.#arreterVol();
    this.#orphelin?.();
    this.#orphelin = undefined;
    if (this.#fini) return;
    this.#emettre({ k: "connexion", etat: "coupe" });
    if (code === 4005) return this.#terminer("remplace");
    if (code === 4002) return this.#terminer("exclu");
    if (code === 4004) return void this.#nouvelleEntree();
    if (code === 4001 || code === 4003) this.#essais = Math.max(this.#essais, 3);
    this.#planifierReconnexion();
  }

  #planifierReconnexion(): void {
    if (this.#fini || this.#reconnexion) return;
    const b = this.#deps.alea(2);
    // Entre la moitié et le tout : après un arrêt du serveur, les clients ne reviennent pas ensemble.
    const ms = Math.min(RECONNEXION_MAX_MS, 1000 * 2 ** this.#essais) * (1 - ((b[0]! << 8) | b[1]!) / 131072);
    this.#essais++;
    this.#reconnexion = this.#deps.horloge.plus_tard(ms, () => {
      this.#reconnexion = undefined;
      this.#connecter(this.#salon ? BigInt(this.#dernierSeq) : DEPUIS_REPRISE);
    });
  }

  /**
   * Reconnexion tout de suite (retour de l'onglet au premier plan, réseau revenu) ; `renouveler` :
   * même si une connexion est ouverte, elle peut être morte sans que le navigateur le sache.
   */
  reveiller(renouveler = false): void {
    if (this.#fini || this.#entreeEnCours || this.#attenteEntree || (this.#ws && !renouveler)) return;
    if (this.#ws) this.#couper();
    this.#reconnexion?.();
    this.#reconnexion = undefined;
    this.#essais = 0;
    this.#connecter(this.#salon ? BigInt(this.#dernierSeq) : DEPUIS_REPRISE);
  }

  /** Jeton refusé (4004 : place libérée, salon perdu par un arrêt brutal du serveur) : nouvelle entrée par `rejoindre`. */
  async #nouvelleEntree(): Promise<void> {
    // Après une rotation reçue, l'ancien lien n'ouvre plus le salon : seule la nouvelle invitation.
    if (!this.#lienValide) return this.#terminer("introuvable");
    // Une seule entrée à la fois : une deuxième prendrait une deuxième place.
    if (this.#entreeEnCours) return;
    this.#entreeEnCours = true;
    try {
      const e = await ClientSalon.#rejoindre(this.#deps, this.#kLien, this.#cles, this.#sGestion);
      if (this.#fini) return;
      this.#jeton = e.jeton;
      this.#nonce = e.nonce;
      this.#siege = e.siege;
      this.#salon?.free();
      this.#annonces.clear();
      this.#kps.clear();
      this.#regles.clear();
      this.#dernierSeq = 0;
      this.#depart = e.seq;
      this.#retenus = [];
      this.#nouvelleIdentite();
      this.#reprendreLaFile();
      // Salon perdu (arrêt brutal du serveur ; un redémarrage propre le garde, spec v3 §5.2) :
      // plus rien du groupe n'existe, le créateur le refonde.
      this.#salon = this.#deps.eng.Salon.creer(e.siege, e.nonce, this.#cles, false, this.#sGestion);
      this.#emettre({ k: "nouvelleEntree", siege: e.siege });
      this.#emettre({ k: "groupe", dansLeGroupe: false });
      this.#connecter(BigInt(e.seq));
    } catch (x) {
      const code = x instanceof api.SalonError ? x.code : "";
      if (code === "moderated") this.#terminer("modere"); // D42-77 : supprimé par l'administration
      else if (code === "not_found" || code === "bad_password") this.#terminer("introuvable");
      else if (code === "full") this.#terminer("complet");
      else if (code === "limit" || code === "rate" || code === "antirobot") {
        // Connexion bloquée (essais faux, débit) ou preuve anti-robot refusée : ne pas reboucler
        // (chaque tour prendrait sur le quota d'entrées de la connexion, partagé avec ses voisins).
        // Attente courte annoncée : une seule nouvelle entrée après elle ; sinon l'écran reprend la main.
        const s = x instanceof api.SalonError ? x.retryS : undefined;
        if ((code === "limit" || code === "rate") && s !== undefined && s <= ATTENTE_ENTREE_MAX_S && !this.#attenteEntree) {
          this.#attenteEntree = this.#deps.horloge.plus_tard(s * 1000, () => {
            this.#attenteEntree = undefined;
            void this.#nouvelleEntree();
          });
        } else this.#terminer("interrompu");
      } else this.#planifierReconnexion();
    } finally {
      this.#entreeEnCours = false;
    }
  }

  // --- Réception -------------------------------------------------------------------------------

  #recevoir(r: Enregistrement): void {
    if (this.#accueil && r.type !== 0x05 && r.type !== 0x08) return void this.#accueil.push(r);
    if (PREND_UN_RANG.has(r.type)) {
      if (r.seq <= this.#dernierSeq) return; // rang déjà vu (le moteur l'ignore aussi)
      this.#dernierSeq = r.seq;
    }
    switch (r.type) {
      case 0x0d:
        return this.#liste(r);
      case 0x01:
        // Après un 0x09 (v4) : trames du nouveau groupe, sous des clés pas encore connues.
        if (this.#tampon) {
          if (this.#tampon.length >= TAMPON_MAX) return this.#terminer("invitation_changee");
          this.#tampon.push({ seq: r.seq, siege: r.siege, recuMs: r.recuMs, trame: r.trame });
          return;
        }
        return this.#trame(r.seq, r.siege, r.recuMs, r.trame);
      case 0x02:
      case 0x0a:
        this.#annonces.set(r.siege, r.nonce);
        this.#salon?.annoncer(r.siege, r.nonce);
        this.#emettre({ k: r.type === 0x02 ? "arrivee" : "reprise", siege: r.siege, seq: r.seq });
        this.#republierKp();
        return;
      case 0x03:
        this.#annonces.delete(r.siege);
        this.#kps.delete(r.siege);
        this.#salon?.marquerParti(r.siege);
        this.#emettre({ k: "depart", siege: r.siege, seq: r.seq });
        this.#retirerPartis();
        return;
      case 0x09:
        if (r.siege !== undefined) {
          this.#annonces.delete(r.siege);
          this.#kps.delete(r.siege);
        }
        this.#salon?.marquerExclu(r.siege, r.r);
        this.#dernierR = Math.max(this.#dernierR, r.r);
        this.#emettre({ k: "exclusion", siege: r.siege, seq: r.seq, r: r.r });
        if (this.#rotation?.salon && this.#rotation.r === r.r) return this.#adopterV4();
        // Hors du groupe avec un colis déjà ouvert : nous rentrions dans le précédent.
        if ((this.#v4() || (this.#rAdopte > 0 && !this.dansLeGroupe())) && !this.createur && r.siege !== this.siege) {
          // Entrée libre (§7.6) : la nouvelle clé arrive par notre colis, jamais par le groupe.
          this.#tampon ??= [];
          void this.#recupererColis();
          return;
        }
        this.#retirerPartis();
        this.#essayerRotation();
        return;
      case 0x07:
        this.#presence.set(r.siege, r.enLigne);
        this.#emettre({ k: "presence", siege: r.siege, enLigne: r.enLigne, derniereMin: r.derniereMin });
        if (r.enLigne && r.siege !== this.siege) this.#republierKp();
        this.#ajouterEnAttente();
        if (!r.enLigne) this.#retirerPartis();
        return;
      case 0x08:
        if (this.#ping && egal(r.ping, this.#ping)) {
          this.#ping = undefined;
          this.#finSilence();
          if (this.#accueil) this.#naitre(this.#accueil);
          else this.#finRattrapage();
        }
        return;
      case 0x05:
        if (r.raison === RAISONS_FIN.exclu) return this.#terminer("exclu");
        if (r.raison === RAISONS_FIN.remplace) return this.#terminer("remplace");
        if (r.raison === RAISONS_FIN.expire) return this.#terminer("expire");
        if (r.raison === RAISONS_FIN.detruit) return this.#terminer("detruit");
        if (r.raison === RAISONS_FIN.interrompu) return this.#terminer("interrompu");
        if (r.raison === RAISONS_FIN.modere) return this.#terminer("modere"); // D42-77
        return; // RAISONS_FIN.lent : trop lent, la fermeture 4006 suit (reconnexion)
      case 0x0b:
        return this.#limite(r.secondes);
      case 0x0c:
        // Commit, entrée ou clés : le moteur attend l'écho, la trame est refaite jusqu'à passer.
        if (this.#enVol && this.#enVol.local === undefined && !this.#enVol.volatile) return this.#limite(PLEIN_S);
        return this.#reponse(null, "plein");
      case 0x0f:
        return this.#reponse(r.seq, null);
      case 0x0e:
        this.#emettre({ k: "efface", cible: r.cible });
        return;
      case 0x11:
        if (r.n > 0) this.#emettre({ k: "expires", n: r.n });
        return;
      case 0x12:
        this.#rDConnu = Math.max(this.#rDConnu, r.rD);
        if (this.#v3 && !this.dansLeGroupe()) this.#v3 = false; // déposée depuis : entrée libre
        if (this.#rattrape && !this.dansLeGroupe() && !this.#tampon) this.#entrerLibre();
        return;
      case 0x10: {
        this.#reglages = { depart: r.depart, secondes: r.secondes, places: r.places };
        // Renouvellement (spec 2026-11-13, 22) : seulement s'il est postérieur à notre
        // entrée (un 0x10 d'accueil peut redire un renouvellement d'avant notre jeton).
        const nouveau = r.depart > this.#depart && !this.#repriseBase;
        if (this.#repriseBase) this.#depart = Math.max(this.#depart, r.depart);
        if (nouveau) this.#depart = r.depart;
        this.#emettre({ k: "reglages", depart: r.depart, secondes: r.secondes, places: r.places });
        if (nouveau && this.#v4()) {
          // Entrée libre (§7.9, Q3) : le groupe n'est plus refondé ; la description reste celle
          // du groupe, redéposée pour que R_d ne soit pas sous le départ.
          this.#emettre({ k: "renouvellement", depart: r.depart });
          this.#seqEpoque = Math.max(this.#seqEpoque, r.depart);
          if (this.createur) void this.#deposerDescription();
          else this.#planifierDepotSecours();
          return;
        }
        if (nouveau) this.#recreerLeGroupe(r.depart);
        return;
      }
    }
  }

  #liste(r: Extract<Enregistrement, { type: 0x0d }>): void {
    if (!this.#salon) {
      this.#accueil = [r];
      return this.#pinger();
    }
    this.#annonces.clear();
    for (const a of r.annonces) this.#annonces.set(a.siege, a.nonce);
    const moi = r.annonces.find((a) => a.siege === this.siege);
    if (this.#restaure && (!moi || !egal(moi.nonce, this.#nonce))) {
      // Siège repris ailleurs (autre onglet, autre appareil) pendant l'absence : l'identité
      // gardée n'est plus celle du siège ; reprise.
      return this.#abandonnerRestauration();
    }
    this.#salon.remplacerAnnonces(r.createur, r.annonces.map((a): Annonce => ({ siege: a.siege, nonce: a.nonce })));
    this.#essais = 0;
    this.#emettre({ k: "connexion", etat: "ouvert" });
    this.#emettre({ k: "liste", createur: r.createur, annonces: r.annonces, seq: r.seq });
    if (!this.dansLeGroupe() && this.#v3) this.#publierKp(true);
    this.#pinger();
  }

  /** Fin du rattrapage : pong de ce ping. */
  #pinger(): void {
    this.#ping = this.#deps.alea(8);
    this.#envoyerWS(ping(this.#ping));
    this.#armerSilence();
  }

  /**
   * Reprise : le `0x0D` est au rang de la description, où notre siège porte encore son ancienne
   * arrivée, ou n'est pas encore pris ; la nouvelle vient ensuite, dans notre `0x0A`. L'identité
   * naît donc au pong, sous la dernière annoncée, puis tout l'accueil est rejoué dans l'ordre : le
   * moteur voit chaque trame depuis la description (il doit savoir si un Commit nous a précédés).
   */
  #naitre(recus: Enregistrement[]): void {
    this.#accueil = undefined;
    let nonce: Uint8Array | undefined;
    for (const r of recus) {
      if (r.type === 0x0d) nonce = r.annonces.find((a) => a.siege === this.siege)?.nonce;
      else if ((r.type === 0x02 || r.type === 0x0a) && r.siege === this.siege) nonce = r.nonce;
    }
    if (!nonce) return this.#terminer("interrompu");
    this.#nonce = nonce;
    this.#salon = this.#deps.eng.Salon.creer(this.siege, nonce, this.#cles, false, this.#sGestion);
    this.#kpMs = -Infinity;
    this.#dernierSeq = recus[0]!.seq;
    for (const r of recus) this.#recevoir(r);
  }

  #finRattrapage(): void {
    this.#rattrape = true;
    this.#repriseBase = false;
    if (this.#restaure) {
      this.#restaure = false;
      this.#emettre({ k: "restauration", ok: true });
    }
    for (const b of this.#retenus.splice(0)) this.#envoyerOuRetenir(b);
    // Trame en vol perdue avec l'ancien WebSocket : renvoyée telle quelle (un doublon est sans effet).
    this.#pousser();
    this.#ajouterEnAttente();
    this.#retirerPartis();
    this.#vider();
    if (!this.dansLeGroupe() && !this.#v3) this.#entrerLibre();
    else if (this.#v3) this.#planifierOrphelin();
    if (this.#v4()) {
      void this.#verifierDescription();
      void this.#deposerRetour();
    }
    // L'état peut être gardé à partir d'ici (`exporterEtat`) : l'appelant l'écrit sans attendre.
    if (!this.#fini) this.#emettre({ k: "rattrape" });
    for (const f of this.#surRattrapage.splice(0)) f();
  }

  /** L'état gardé ne peut pas servir : reprise (nouvelle identité), et l'écran le dit. */
  #abandonnerRestauration(): void {
    this.#restaure = false;
    this.#emettre({ k: "restauration", ok: false });
    this.#reprendre();
  }

  /**
   * État relu : aucune clé de son époque ne resservira (le moteur refuse d'y chiffrer) ; un
   * Commit de renouvellement part dès que possible (un Commit d'un autre membre suffit aussi).
   */
  #renouvelerRestaure(): void {
    const s = this.#salon;
    if (!s || !this.#rattrape || !this.dansLeGroupe() || !s.renouvellementRequis()) return;
    let c: Uint8Array[];
    try {
      c = s.renouveler(this.#cles);
    } catch (e) {
      if ((e as Error).message === "retrait_en_attente") this.#retirerPartis();
      return; // commit_en_cours : un Commit est déjà en vol
    }
    this.#envoyees = 0;
    this.#commitMs = this.#deps.horloge.maintenant();
    this.#mettreControle(c);
  }

  #trame(seq: number, siege: number, recuMs: number, trame: Uint8Array): void {
    if (!this.#salon) return;
    let regle: Regle = 0;
    try {
      regle = this.#deps.eng.lireEnTete(trame).regle;
    } catch {
      regle = 0;
    }
    const avant = this.dansLeGroupe();
    if (!avant) this.#regles.set(seq, { regle, recuMs });
    let ev: Evenement;
    try {
      ev = this.#salon.recevoirTrame(this.#cles, trame, seq, siege);
    } catch (e) {
      this.#erreurTrame(seq, siege, (e as Error).message, regle);
      return;
    }
    if (!avant && ev.type === "ignore") return; // gardée par le moteur, rejouée à l'entrée
    this.#evenement(seq, siege, recuMs, ev, regle);
    this.#verifierNom();
  }

  #erreurTrame(seq: number, siege: number, code: string, regle: Regle): void {
    if (regle !== 0 && siege !== this.siege) this.#envoyerOuRetenir(lu(seq));
    if (code === "salon_casse") return this.#terminer("interrompu");
    if (code === "attente_pleine") return this.#reprendre();
    // Entrée libre : un autre Commit de l'époque est passé avant le nôtre (§7.3).
    if (code === "entree_perdue") return this.#reessayerEntree();
    // État gardé en retard sur le groupe (un Commit, peut-être le nôtre, parti après la
    // sauvegarde) : reprise tout de suite, sans attendre un deuxième expéditeur.
    if (this.#restaure && (code === "epoque_perdue" || (code === "mls_invalide" && siege !== this.siege))) return this.#abandonnerRestauration();
    // Message parti juste avant notre entrée : illisible pour nous, sans que nous soyons en retard.
    if (code === "epoque_perdue" && this.#deps.horloge.maintenant() - this.#entreeMs < ENTREE_RECENTE_MS) return;
    if ((code === "epoque_perdue" || code === "mls_invalide") && this.dansLeGroupe()) {
      // Retard sur le groupe, ou groupe refondé sans nous : seulement si cela
      // touche au moins deux expéditeurs (un message très ancien, ou une trame abîmée, d'un seul
      // siège ne prouve rien), ou le seul autre membre.
      this.#perdues.add(siege);
      if (this.#perdues.size >= 2 || this.membres().filter((s) => s !== this.siege).length <= 1) this.#reprendre();
    }
  }

  #evenement(seq: number, siege: number, recuMs: number, ev: Evenement, regle: Regle): void {
    if (ev.type !== "ignore") this.#perdues.clear();
    switch (ev.type) {
      case "message": {
        // Rotation de l'invitation : C-5 (le secret n'est jamais gardé ici).
        if (ev.enveloppe.message.k === "rotation") {
          // Le moteur ne l'a rendue que du créateur, à l'époque courante, pour le `r` du dernier
          // 0x09, sans siège exclu dans l'arbre ((f)) : nouvelles clés, groupe refondé.
          const cle = ev.enveloppe.message.cle;
          try {
            this.#adopter(this.#deps.eng.clesDepuisMaitre(cle), cle, null);
          } finally {
            cle.fill(0);
          }
          return;
        }
        this.#emettre({ k: "message", seq, siege: ev.deSiege, recuMs, epoque: ev.epoque, enveloppe: ev.enveloppe });
        return;
      }
      case "keyPackage":
        this.#kps.set(siege, ev.octets);
        this.#ajouterEnAttente();
        return;
      case "commitAccepte":
        this.#seqEpoque = Math.max(this.#seqEpoque, seq);
        // Entrée libre : celui qui fait le Commit redépose la description de la nouvelle époque.
        if (this.#v4()) void this.#deposerDescription();
        this.#commitMs = this.#deps.horloge.maintenant();
        if (ev.welcome) this.#mettreControle(ev.welcome);
        {
          // Notre Commit fusionné : arrivées et départs tirés de la différence des membres.
          // Une reprise sur un siège déjà membre ne change pas la liste : les sièges de notre
          // Commit d'ajout comptent aussi (SALON-ACCES-5 : profil renvoyé au siège repris).
          const apres = this.membres();
          const avant = this.#membresVus;
          const ajoutes = apres.filter((s) => !avant.includes(s) || this.#ajoutsEnVol.includes(s));
          this.#ajoutsEnVol = [];
          this.#emettre({ k: "membres", ajoutes, retires: avant.filter((s) => !apres.includes(s)), createurRevenu: ev.createurRevenu, membres: apres, parMoi: true });
        }
        this.#ajouterEnAttente();
        this.#retirerPartis();
        this.#vider();
        return;
      case "commitPerdu":
        this.#seqEpoque = Math.max(this.#seqEpoque, seq);
        this.#planifierDepotSecours();
        this.#ajoutsEnVol = [];
        this.#emettre({ k: "membres", ajoutes: ev.ajoutes, retires: ev.retires, createurRevenu: ev.createurRevenu, membres: this.membres() });
        for (const s of ev.ajoutes) this.#kps.delete(s);
        this.#ajouterEnAttente();
        this.#retirerPartis();
        this.#vider();
        return;
      case "membres":
        this.#seqEpoque = Math.max(this.#seqEpoque, seq);
        this.#planifierDepotSecours();
        for (const s of ev.ajoutes) this.#kps.delete(s);
        this.#emettre({ k: "membres", ajoutes: ev.ajoutes, retires: ev.retires, createurRevenu: ev.createurRevenu, membres: this.membres() });
        this.#ajouterEnAttente();
        this.#vider();
        return;
      case "entree": {
        this.#entreesPerdues = 0;
        this.#entreeMs = this.#deps.horloge.maintenant();
        this.#orphelin?.();
        this.#orphelin = undefined;
        this.#attenteDescription?.();
        this.#attenteDescription = undefined;
        this.#seqEpoque = Math.max(this.#seqEpoque, seq);
        this.#emettre({ k: "groupe", dansLeGroupe: true });
        // Notre entrée : les membres déjà là ne sont pas des « arrivées » (aucune ligne « a rejoint »).
        this.#emettre({ k: "membres", ajoutes: [], retires: [], createurRevenu: false, membres: this.membres() });
        for (const r of ev.rejoues) {
          const rg = this.#regles.get(r.seq) ?? { regle: 0 as Regle, recuMs: 0 };
          if ("erreur" in r) this.#erreurTrame(r.seq, -1, r.erreur, rg.regle);
          else this.#evenement(r.seq, -1, rg.recuMs, r.evenement, rg.regle);
        }
        this.#regles.clear();
        if (this.#v4()) {
          // Entrée par la description : profils de son carnet, puis description de la nouvelle
          // époque et clé de retour signée par notre feuille.
          const profils = this.#salon?.profilsEntree() ?? [];
          if (profils.length) this.#emettre({ k: "carnet", seq, profils });
          void this.#deposerDescription();
          void this.#deposerRetour();
        }
        this.#ajouterEnAttente();
        this.#retirerPartis(true);
        this.#vider();
        return;
      }
      case "rotationAcceptee": {
        // Créateur : les membres ont accepté sa rotation ; il refonde à son tour ((f)).
        const rot = this.#rotation;
        if (!rot || rot.r !== ev.n) return;
        this.#rotation = undefined;
        this.#adopter(rot.cles, rot.cle, rot.kLien);
        rot.cle.fill(0);
        return;
      }
      case "rotationARenvoyer":
        // Un Commit, un départ ou une reprise est passé entre l'envoi et l'écho : la même clé,
        // le même numéro, une fois les sièges à retirer retirés ((e)).
        if (this.#rotation?.r === ev.n) {
          this.#rotation.envoyee = false;
          this.#retirerPartis();
          this.#essayerRotation();
        }
        return;
      case "ignore":
        // Trame des règles 1 à 3 sans message lisible pour nous (Commit, écho, rejeu) : lue.
        if (regle !== 0 && siege !== this.siege) this.#envoyerOuRetenir(lu(seq));
        return;
    }
  }

  // --- Groupe ---------------------------------------------------------------------------------

  #publierKp(forcer = false): void {
    const s = this.#salon;
    if (!s || this.dansLeGroupe()) return;
    const t = this.#deps.horloge.maintenant();
    if (!forcer && t - this.#kpMs < ATTENTE_KP_MS) return;
    this.#kpMs = t;
    try {
      this.#mettre(s.keyPackage(this.#cles), { volatile: false });
    } catch {
      // Identité de l'arrivant refusée (moteur) : rien à republier.
    }
  }

  #republierKp(): void {
    if (this.#rattrape && !this.dansLeGroupe()) this.#publierKp();
  }

  /** Plus petit siège en ligne du groupe, hors de `sauf`. */
  #premierEnLigne(sauf: number[] = []): number | undefined {
    const m = this.membres().filter((s) => !sauf.includes(s) && this.#presence.get(s) === true);
    return m.length ? Math.min(...m) : undefined;
  }

  #ajouterSiMoi(arrivant: number): void {
    const s = this.#salon;
    const kp = this.#kps.get(arrivant);
    if (!s || !kp || !this.#rattrape || !this.membres().includes(this.siege)) return;
    if (this.#premierEnLigne([arrivant]) !== this.siege) return;
    let commit: Uint8Array[];
    try {
      commit = s.ajouter(this.#cles, kp);
    } catch (e) {
      const m = (e as Error).message;
      if (m === "deja_membre" || m === "commit_refuse") this.#kps.delete(arrivant);
      return;
    }
    this.#ajoutsEnVol = [arrivant];
    this.#mettreControle(commit);
  }

  #ajouterEnAttente(): void {
    // Reprise : la nouvelle feuille d'un siège déjà membre est à ajouter aussi ; le moteur tranche.
    // Plusieurs arrivants en attente (D42-50) : un seul Commit et un seul Welcome pour 4 au plus
    // (ajouterPlusieurs) ; refusé (un KeyPackage périmé, un siège déjà membre…) : un par un,
    // comme avant, pour que le moteur dise lequel.
    const s = this.#salon;
    // Groupe v4 : on n'y entre que par la description (aucun Welcome, D42-113).
    if (this.#v4()) return;
    if (s && this.#rattrape && this.membres().includes(this.siege)) {
      const lot = [...this.#kps.keys()].filter((a) => this.#premierEnLigne([a]) === this.siege).slice(0, AJOUTS_MAX);
      if (lot.length > 1) {
        let commit: Uint8Array[] | undefined;
        try {
          commit = s.ajouterPlusieurs(
            this.#cles,
            lot.map((a) => this.#kps.get(a)!),
          );
        } catch (e) {
          if ((e as Error).message === "commit_en_cours") return; // rejoué à son écho
        }
        if (commit) {
          this.#ajoutsEnVol = lot;
          return this.#mettreControle(commit);
        }
      }
    }
    for (const a of [...this.#kps.keys()]) this.#ajouterSiMoi(a);
  }

  /**
   * Un seul membre retire les feuilles parties. `arrivant` (salon à entrée libre §7.2) : c'est lui,
   * sans compter sur un autre, qui peut être en veille. Notre siège y figure quand notre ancienne
   * feuille est encore là : `renouveler` la retire aussi, `retirer` la refuserait.
   */
  #retirerPartis(arrivant = false): void {
    const s = this.#salon;
    if (!s || !this.#rattrape || !this.dansLeGroupe()) return;
    const partis = s.aRetirer();
    if (partis.length === 0 || (!arrivant && (this.#premierEnLigne(partis) ?? this.siege) !== this.siege)) return;
    let commit: Uint8Array[];
    try {
      commit = s.renouveler(this.#cles);
    } catch {
      return; // commit_en_cours : rejoué à son écho
    }
    this.#mettreControle(commit);
  }

  #planifierOrphelin(): void {
    this.#orphelin?.();
    this.#orphelin = undefined;
    if (!this.createur || this.dansLeGroupe()) return;
    const autres = [...this.#presence].some(([s, en]) => en && s !== this.siege);
    if (!autres) return this.#refonder();
    this.#orphelin = this.#deps.horloge.plus_tard(ORPHELIN_MS, () => {
      this.#orphelin = undefined;
      if (!this.dansLeGroupe() && this.#ws) this.#refonder();
    });
  }

  /** Groupe orphelin : le créateur fonde un groupe neuf sous sa clé de rôle. */
  #refonder(): void {
    if (!this.#sGestion || this.dansLeGroupe()) return;
    this.#salon?.free();
    this.#salon = this.#deps.eng.Salon.creer(this.siege, this.#nonce, this.#cles, true, this.#sGestion, this.#nomConnu);
    this.#verifierNom();
    this.#salon.remplacerAnnonces(
      0,
      [...this.#annonces].map(([siege, nonce]) => ({ siege, nonce })),
    );
    this.#emettre({ k: "groupe", dansLeGroupe: true });
    this.#emettre({ k: "membres", ajoutes: [this.siege], retires: [], createurRevenu: false, membres: this.membres() });
    this.#ajouterEnAttente();
  }

  /**
   * Renouvellement du salon (22, v3 §14.7) : le serveur a effacé Commits, Welcomes et
   * KeyPackages ; l'état MLS est jeté et un `Salon` neuf repart (même siège, même nonce, liste des
   * membres gardée). Le créateur fonde le nouveau groupe (sa clé de rôle, donc son code, ne change
   * pas) ; les autres publient un KeyPackage (nouvelle identité : nouveau code). Nos messages pas
   * encore acceptés repartent sous le nouveau groupe.
   */
  #recreerLeGroupe(depart: number): void {
    this.#salon?.free();
    this.#kps.clear();
    this.#regles.clear();
    this.#perdues.clear();
    this.#arreterVol();
    this.#reprendreLaFile();
    this.#emettre({ k: "renouvellement", depart });
    const fonder = this.createur && this.#sGestion !== undefined;
    this.#salon = this.#deps.eng.Salon.creer(this.siege, this.#nonce, this.#cles, fonder, this.#sGestion, fonder ? this.#nomConnu : undefined);
    this.#verifierNom();
    this.#salon.remplacerAnnonces(
      0,
      [...this.#annonces].map(([siege, nonce]) => ({ siege, nonce })),
    );
    this.#emettre({ k: "groupe", dansLeGroupe: this.dansLeGroupe() });
    this.#emettre({ k: "membres", ajoutes: [], retires: [], createurRevenu: false, membres: this.membres() });
    if (!this.dansLeGroupe()) this.#publierKp(true);
    else this.#ajouterEnAttente();
    this.#vider();
  }

  // --- Exclusion et rotation de l'invitation (spec §39.13) ---------------------

  /** Plus grand `r` vu : le prochain `POST exclure` prend un numéro plus grand. */
  get dernierR(): number {
    return this.#dernierR;
  }

  /**
   * Créateur, juste AVANT `POST exclure` : la nouvelle invitation (clés tirées de K_lien' et
   * K_mdp', K_maître_s' = `cle`, K_lien'). La clé part dans un message `rotation` seulement après
   * le 0x09 de ce numéro et le retrait de l'exclu (moteur : époque courante, aucun siège à
   * retirer), jamais le lien ni le mot de passe. `annuler` si la requête échoue.
   */
  preparerRotation(r: number, cles: ClesSalon, cle: Uint8Array, kLien: Uint8Array): void {
    this.annulerRotation();
    this.#rotation = { r, cles, cle: cle.slice(), kLien: kLien.slice(), envoyee: false };
  }
  /**
   * Réponse de `POST exclure` perdue : une connexion neuve dit si le serveur l'a appliquée (son
   * 0x09 est alors dans le rattrapage).
   */
  async rotationAppliquee(r: number): Promise<boolean> {
    if (!this.#fini && this.#dernierR < r) {
      await new Promise<void>((f) => {
        this.#surRattrapage.push(f);
        this.reveiller(true);
      });
    }
    return this.#dernierR >= r;
  }
  annulerRotation(): void {
    const rot = this.#rotation;
    if (!rot) return;
    this.#rotation = undefined;
    rot.cle.fill(0);
    rot.kLien.fill(0);
    rot.salon?.free();
    rot.cles.free();
  }

  #essayerRotation(): void {
    const rot = this.#rotation;
    const s = this.#salon;
    if (!rot || rot.envoyee || !s || !this.dansLeGroupe() || !this.#rattrape || this.#dernierR < rot.r) return;
    if (s.aRetirer().length > 0) return this.#retirerPartis();
    let t: Uint8Array;
    try {
      t = s.envoyer(this.#cles, { heureMs: this.#deps.horloge.maintenant(), regle: 0, message: { k: "rotation", n: rot.r, cle: rot.cle } }).trame;
    } catch {
      return; // commit_en_cours, retrait_en_attente, rotation_refusee : à l'événement suivant
    }
    rot.envoyee = true;
    this.#mettre(t, { volatile: false });
  }

  /**
   * Nouvelles clés du salon (rotation reçue, ou écho accepté chez le créateur) : groupe refondé
   * sous elles (même identité, mêmes codes), trames suivantes sous la nouvelle K_trame. Nos
   * messages pas encore acceptés repartent sous le nouveau groupe. `kLien` : celui de la
   * nouvelle invitation (créateur) ; null chez un membre, qui ne la connaît pas.
   */
  #adopter(cles: ClesSalon, kMaitre: Uint8Array, kLien: Uint8Array | null): void {
    const s = this.#salon;
    if (!s) return cles.free();
    this.#arreterVol();
    this.#reprendreLaFile();
    this.#kps.clear();
    this.#regles.clear();
    this.#salon = s.refonder(cles);
    this.#verifierNom();
    this.#cles.free();
    this.#cles = cles;
    if (kLien) {
      this.#kLien.fill(0);
      this.#kLien = kLien.slice();
      this.#lienValide = true;
    } else this.#lienValide = false;
    this.#emettre({ k: "rotation", kMaitre: kMaitre.slice() });
    this.#emettre({ k: "groupe", dansLeGroupe: this.dansLeGroupe() });
    this.#emettre({ k: "membres", ajoutes: [], retires: [], createurRevenu: false, membres: this.membres() });
    if (!this.dansLeGroupe()) this.#publierKp(true);
    else this.#ajouterEnAttente();
    this.#pousser();
  }

  // --- Entrée libre (conception 2026-12-08-salon-entree-libre-design.md, D42-113) --------------

  get v4(): boolean {
    return this.#v4();
  }

  /** Groupe v4 (entrée par la description) ? Faux hors du groupe. */
  #v4(): boolean {
    try {
      return this.#salon?.estV4() === true;
    } catch {
      return false;
    }
  }

  /** Nouvelle identité (reprise, nouvelle entrée) : clé de retour à republier, description à relire. */
  #nouvelleIdentite(): void {
    this.#retourDepose = false;
    this.#v3 = false;
    this.#rDPerdue = -1;
    this.#seqEpoque = 0;
    this.#tampon = undefined;
    this.#attenteDescription?.();
    this.#attenteDescription = undefined;
  }

  /**
   * Arrivant (ou membre revenu sans état) : lit la description et entre par external commit
   * (§7.2), sans qu'aucun membre soit en ligne. Description absente : salon ouvert avant
   * l'entrée libre (v3), KeyPackage publié comme avant ; un 0x12 relance l'entrée libre.
   */
  #entrerLibre(): void {
    const s = this.#salon;
    if (this.#fini || !s || this.dansLeGroupe() || this.#lectureDescription || this.#tampon) return;
    try {
      if (s.entreeEnCours()) return;
    } catch {
      return;
    }
    this.#attenteDescription?.();
    this.#attenteDescription = undefined;
    this.#lectureDescription = true;
    const jeton = this.#jeton;
    void api
      .decrireLire(this.#deps.net, jeton)
      .then((d) => {
        this.#lectureDescription = this.#lectureRatee = false;
        // Reprise ou nouvelle entrée pendant la lecture : la sienne a été sautée.
        if (this.#salon !== s) return this.#rattrape ? this.#entrerLibre() : undefined;
        if (d === null) {
          if (this.#fini) return;
          // Salon v3 (ou créateur pas encore revenu déposer) : chemin d'avant, et 0x12 attendu.
          this.#v3 = true;
          if (this.createur) return this.#planifierOrphelin();
          return this.#publierKp(true);
        }
        if (this.#fini || jeton !== this.#jeton || this.dansLeGroupe() || this.#tampon) return;
        this.#rDConnu = Math.max(this.#rDConnu, d.rD);
        // Un Commit a suivi cette description : la même entrée serait encore perdue.
        if (d.rD === this.#rDPerdue) return this.#attendreDescription();
        this.#rDEssayee = d.rD;
        let t: Uint8Array[];
        try {
          t = s.entrerParDescription(this.#cles, d.rD, d.blob);
        } catch (e) {
          const m = (e as Error).message;
          if (m === "attente_pleine") return this.#reprendre();
          // Rotation vue au rattrapage sans colis ouvert (revenu sans état gardé) : la
          // description est sous une clé que nous n'avons pas ; attendre ne servirait à rien.
          if (m === "description_invalide" && !this.createur && this.#dernierR > this.#rAdopte) return this.#terminer("invitation_changee");
          // description_invalide (périmée, abîmée) : la suivante (0x12) ou une relecture dans 10 s.
          if (m !== "deja_membre" && m !== "commit_en_cours") this.#attendreDescription();
          return;
        }
        this.#mettreControle(t);
      })
      .catch((e: unknown) => {
        this.#lectureDescription = false;
        if (this.#salon !== s) return this.#rattrape ? this.#entrerLibre() : undefined;
        if (this.#fini) return;
        if (e instanceof api.SalonError && (e.status === 403 || e.status === 404)) return; // exclu ou siège perdu : le WebSocket le dira
        this.#attendreDescription(this.#lectureRatee ? ATTENTE_DESCRIPTION_MS : RELIRE_DESCRIPTION_MS);
        this.#lectureRatee = true;
      });
  }

  /** Relecture de la description au prochain 0x12, ou dans 10 s au plus. */
  #attendreDescription(ms = ATTENTE_DESCRIPTION_MS): void {
    if (this.#fini || this.#attenteDescription) return;
    this.#attenteDescription = this.#deps.horloge.plus_tard(ms, () => {
      this.#attenteDescription = undefined;
      if (this.#rattrape) this.#entrerLibre();
    });
  }

  /** Entrée perdue (§7.3) : nouvel essai après 0 à 500 ms tirés au hasard (jamais `Math.random`). */
  #reessayerEntree(): void {
    if (this.#fini || this.#attenteDescription) return;
    this.#rDPerdue = this.#rDEssayee;
    if (++this.#entreesPerdues > ENTREES_PERDUES_MAX) return this.#terminer("entree_refusee");
    const b = this.#deps.alea(2);
    const ms = (((b[0]! << 8) | b[1]!) * (COURSE_MAX_MS + 1)) >>> 16;
    this.#attenteDescription = this.#deps.horloge.plus_tard(ms, () => {
      this.#attenteDescription = undefined;
      if (this.#rattrape) this.#entrerLibre();
    });
  }

  /** Fin du rattrapage, dans le groupe : description absente ou plus ancienne que notre époque → redéposée (§7.3, §7.8). */
  async #verifierDescription(): Promise<void> {
    if (!this.dansLeGroupe() || this.#fini) return;
    try {
      const d = await api.decrireLire(this.#deps.net, this.#jeton);
      if (d) this.#rDConnu = Math.max(this.#rDConnu, d.rD);
    } catch {
      return;
    }
    if (this.#rDConnu < this.#seqEpoque || this.#rDConnu < 0) await this.#deposerDescription();
    else this.#marquerDescription();
  }

  /** Après le Commit d'un autre : s'il n'a pas redéposé la description dans 4 à 6 s, nous le faisons. */
  #planifierDepotSecours(): void {
    if (this.#fini || this.#depotSecours || !this.#v4()) return;
    const b = this.#deps.alea(1);
    this.#depotSecours = this.#deps.horloge.plus_tard(DEPOT_SECOURS_MS + Math.floor((b[0]! * 2000) / 256), () => {
      this.#depotSecours = undefined;
      if (this.#carnetChange || this.#rDConnu < this.#seqEpoque) void this.#deposerDescription();
    });
  }

  /** Dépose la description de notre époque (rang R_d lié à son chiffrement). */
  async #deposerDescription(carnetChange = false): Promise<void> {
    if (carnetChange) this.#carnetChange = true;
    if (this.#depot !== "non") {
      this.#depot = "a_refaire";
      return;
    }
    const s = this.#salon;
    if (this.#fini || !s || !this.dansLeGroupe() || !this.#v4()) return;
    let d: { rD: number; blob: Uint8Array };
    try {
      d = s.description(this.#cles, this.#deps.carnet?.() ?? []);
    } catch {
      return; // commit_en_cours (redéposée à son écho), rotation_refusee, non_membre
    }
    const change = this.#carnetChange;
    const force = change && d.rD === this.#rDConnu;
    this.#carnetChange = false;
    if (d.rD <= this.#rDConnu && this.#descriptionDeposee && !force) return;
    this.#depot = "en_cours";
    try {
      await api.decrireDeposer(this.#deps.net, this.#jeton, d.rD, d.blob);
      this.#rDConnu = Math.max(this.#rDConnu, d.rD);
      this.#marquerDescription();
    } catch (e) {
      // 409 stale : une description plus récente est déjà là (un autre l'a déposée).
      if (e instanceof api.SalonError && e.code === "stale") this.#marquerDescription();
      else {
        // Réseau, cadence : sans elle, plus personne n'entre.
        this.#carnetChange ||= change;
        this.#planifierDepotSecours();
      }
    } finally {
      const refaire = (this.#depot as string) === "a_refaire";
      this.#depot = "non";
      if (refaire && !this.#fini) void this.#deposerDescription();
    }
  }

  #marquerDescription(): void {
    this.#descriptionDeposee = true;
    this.#signalerPret();
  }

  /** Clé de retour signée par notre feuille (une par identité) : le créateur y scelle nos colis. */
  async #deposerRetour(): Promise<void> {
    const s = this.#salon;
    if (this.#retourDepose || this.#fini || !s || !this.dansLeGroupe() || !this.#v4()) return;
    let corps: Uint8Array;
    try {
      corps = s.cleRetourSignee(this.#graine);
    } catch {
      return;
    }
    this.#retourDepose = true;
    try {
      await api.cleRetourDeposer(this.#deps.net, this.#jeton, corps);
      this.#signalerPret();
    } catch {
      this.#retourDepose = false; // republiée à la fin du prochain rattrapage
    }
  }

  #signalerPret(): void {
    if (this.#pretEmis || !this.#descriptionDeposee || !this.#retourDepose) return;
    this.#pretEmis = true;
    this.#emettre({ k: "pret" });
  }

  /** Description et clé de retour déposées au moins une fois (ou salon v3 : tout de suite). */
  get pret(): boolean {
    return this.#pretEmis || this.#v3;
  }

  /**
   * Membre, au 0x09 d'un groupe v4 (§7.6) : notre colis ouvert avec la clé de retour, puis
   * entrée dans le nouveau groupe par sa description, même identité. Aucun colis (pas de clé de
   * retour publiée à temps) : l'invitation a changé, à redemander au créateur.
   */
  async #recupererColis(): Promise<void> {
    if (this.#colisEnCours) return;
    this.#colisEnCours = true;
    try {
      const r = this.#dernierR;
      const colis = await api.colisLire(this.#deps.net, this.#jeton);
      const s = this.#salon;
      if (this.#fini || !s || !this.#tampon) return;
      let o: { n: number; kMaitre: Uint8Array };
      try {
        o = s.ouvrirColis(this.#graine, colis);
      } catch {
        return this.#terminer("invitation_changee");
      }
      // Seul le colis de la dernière rotation annoncée sert (plusieurs pendant une absence).
      if (o.n !== this.#dernierR) {
        o.kMaitre.fill(0);
        if (r === this.#dernierR) return this.#terminer("invitation_changee");
        this.#colisEnCours = false; // annoncée pendant la lecture : son colis est là maintenant
        return void this.#recupererColis();
      }
      const cles = this.#deps.eng.clesDepuisMaitre(o.kMaitre);
      let neuf: Salon;
      try {
        neuf = s.rejoindreRotation(cles, o.n);
      } catch {
        cles.free();
        o.kMaitre.fill(0);
        return this.#terminer("invitation_changee");
      }
      this.#salon = neuf;
      this.#rAdopte = Math.max(this.#rAdopte, o.n);
      this.#arreterVol();
      this.#reprendreLaFile();
      this.#kps.clear();
      this.#regles.clear();
      this.#cles.free();
      this.#cles = cles;
      this.#lienValide = false;
      this.#retourDepose = false;
      this.#seqEpoque = 0;
      this.#emettre({ k: "rotation", kMaitre: o.kMaitre.slice() });
      o.kMaitre.fill(0);
      this.#emettre({ k: "groupe", dansLeGroupe: false });
      const t = this.#tampon;
      this.#tampon = undefined;
      for (const x of t) this.#trame(x.seq, x.siege, x.recuMs, x.trame);
      if (this.#rattrape) this.#entrerLibre();
    } catch (e) {
      if (e instanceof api.SalonError && e.code === "no_parcel") return this.#terminer("invitation_changee");
      if (e instanceof api.SalonError && (e.status === 403 || e.status === 404)) return; // exclu, siège perdu : le WebSocket le dira
      // Réseau : nouvel essai au prochain rattrapage (le 0x09 n'est pas rejoué) : dans 10 s.
      this.#deps.horloge.plus_tard(ATTENTE_DESCRIPTION_MS, () => {
        if (this.#tampon && !this.#fini) void this.#recupererColis();
      });
    } finally {
      this.#colisEnCours = false;
    }
  }

  /**
   * Créateur, AVANT `POST exclure` d'un groupe v4 (§7.6) : nouveau groupe G' sous la nouvelle
   * invitation (`cles`, `cle` = K_maître_s', `kLien`), sa description, et un colis pour chaque
   * siège restant dont la clé de retour est signée par sa feuille dans notre arbre. Rend aussi
   * les sièges restants sans colis (à qui donner le nouveau lien). `annulerRotation` si la
   * requête échoue ; G' est adopté au 0x09 de ce numéro.
   */
  preparerRotationV4(
    r: number,
    cles: ClesSalon,
    cle: Uint8Array,
    kLien: Uint8Array,
    exclu: number | undefined,
    retours: readonly { siege: number; nonce: Uint8Array; cle: Uint8Array }[],
  ): { rD: number; description: Uint8Array; colis: api.ColisDepot[]; sansColis: number[] } {
    const s = this.#salon;
    if (!s || !this.#v4() || !this.createur) throw new Error("commit_refuse");
    this.annulerRotation();
    const neuf = s.preparerRotation(cles, r);
    try {
      const d = neuf.description(cles, this.#deps.carnet?.() ?? []);
      const colis: api.ColisDepot[] = [];
      for (const x of retours) {
        if (x.siege === this.siege || x.siege === exclu) continue;
        try {
          colis.push({ siege: x.siege, nonce: x.nonce, colis: s.colis(exclu, x.siege, x.nonce, x.cle, r, cle) });
        } catch {
          // clé de retour d'une feuille qui n'est plus la sienne : ce siège recevra le lien
        }
      }
      const servis = new Set(colis.map((c) => c.siege));
      const sansColis = s.membres().filter((m) => m !== this.siege && m !== exclu && !servis.has(m));
      this.#rotation = { r, cles, cle: cle.slice(), kLien: kLien.slice(), envoyee: true, salon: neuf };
      return { rD: d.rD, description: d.blob, colis, sansColis };
    } catch (e) {
      neuf.free();
      throw e;
    }
  }

  /** Créateur : 0x09 de sa rotation v4, G' adopté (même identité, nouvelles clés, nouveau lien). */
  #adopterV4(): void {
    const rot = this.#rotation;
    if (!rot?.salon) return;
    this.#rotation = undefined;
    this.#rAdopte = Math.max(this.#rAdopte, rot.r);
    this.#arreterVol();
    this.#reprendreLaFile();
    this.#kps.clear();
    this.#regles.clear();
    this.#salon?.free();
    this.#salon = rot.salon;
    this.#verifierNom();
    this.#cles.free();
    this.#cles = rot.cles;
    this.#kLien.fill(0);
    this.#kLien = rot.kLien.slice();
    rot.kLien.fill(0);
    this.#lienValide = true;
    this.#retourDepose = false;
    this.#emettre({ k: "rotation", kMaitre: rot.cle.slice() });
    rot.cle.fill(0);
    this.#emettre({ k: "groupe", dansLeGroupe: this.dansLeGroupe() });
    this.#emettre({ k: "membres", ajoutes: [], retires: [], createurRevenu: false, membres: this.membres() });
    void this.#deposerRetour();
    this.#pousser();
  }

  /** Reprise (nouvelle identité au même siège, aucun rattrapage) : retard, attente pleine. */
  #reprendre(): void {
    if (this.#fini) return;
    this.#restaure = false;
    this.#ajoutsEnVol = [];
    this.#perdues.clear();
    this.#salon?.free();
    this.#salon = undefined;
    this.#kps.clear();
    this.#regles.clear();
    this.#nouvelleIdentite();
    const ws = this.#ws;
    this.#ws = undefined;
    this.#arreterVol();
    this.#reprendreLaFile();
    this.#emettre({ k: "groupe", dansLeGroupe: false });
    try {
      ws?.close(1000);
    } catch {
      // déjà fermé
    }
    this.#connecter(DEPUIS_REPRISE);
  }

  /**
   * Nouvelle identité (reprise, nouvelle entrée) : les trames de l'ancienne ne servent plus
   * (Commits, KeyPackages, volatils jetés) ; nos messages pas encore acceptés repartent dans la
   * boîte, en tête, pour être chiffrés de nouveau (même identifiant : un doublon est ignoré).
   */
  #reprendreLaFile(): void {
    const remis = this.#file.filter((f) => f.att !== undefined).map((f) => ({ ...f.att!, e: { ...f.att!.e, id: f.id } }));
    this.#file = [];
    this.#boite.unshift(...remis);
  }

  // --- Envoi ----------------------------------------------------------------------------------

  /**
   * Message à envoyer : rendu dans la boîte, chiffré dès que le moteur le permet.
   * Rend son numéro local ; la suite arrive en événements `chiffre`, `accepte`, `echec`.
   */
  envoyer(message: Message, regle: Regle, piece?: Uint8Array, avant?: (local: number) => void): number {
    const local = ++this.#local;
    // « Écrit » encore en attente de son top : abandonné, sinon il partirait APRÈS le message et
    // « … écrit » resterait affiché chez les autres alors que nous n'écrivons plus (CONV-10).
    if (message.k === "texte" || message.k === "reponse" || message.k === "modif" || message.k === "piece") this.annulerEcrit();
    this.#boite.push({ local, e: { heureMs: this.#deps.horloge.maintenant(), regle, message }, piece, depuis: this.#deps.horloge.maintenant() });
    // L'appelant affiche le message (numéro local) avant les événements `chiffre` et `accepte`.
    avant?.(local);
    this.#vider();
    return local;
  }

  /** « En train d'écrire » : volatile, abandonné si le moteur refuse pour l'instant. */
  ecrit(): void {
    if (this.#ecritTimer) return;
    this.#ecritTimer = this.#deps.horloge.plus_tard(attenteEcrit(this.#deps.horloge.maintenant() - this.#origine), () => {
      this.#ecritTimer = undefined;
      if (this.dansLeGroupe() && this.#rattrape) this.#volatil({ k: "ecrit" });
    });
  }

  #activiteMs = -Infinity;
  /** « Enregistre un vocal… », « envoie un fichier… » : volatile, une trame toutes les 3 s au plus
   *  (l'appelant le redit tant que l'action dure ; chez les autres, elle s'efface après 6 s). */
  activite(a: "vocal" | "fichier"): void {
    const t = this.#deps.horloge.maintenant();
    if (t - this.#activiteMs < 3_000 || !this.dansLeGroupe() || !this.#rattrape) return;
    this.#activiteMs = t;
    this.#volatil({ k: "activite", a });
  }

  /** « Écrit » prévu et pas encore parti : abandonné (message envoyé). */
  annulerEcrit(): void {
    this.#ecritTimer?.();
    this.#ecritTimer = undefined;
  }

  /** Message d'un appel (présence, fin, signalisation, sonnerie, refus) : volatile ; faux si le moteur refuse pour l'instant. */
  appel(m: Extract<Message, { k: "appel_present" | "appel_fin" | "appel_signal" | "appel_sonne" | "appel_refus" }>): boolean {
    if (!this.dansLeGroupe() || !this.#rattrape) return false;
    return this.#volatil(m);
  }

  /** Accusés `recu`/`vu`/`piece_ouverte`/`piece_telechargee` (identifiants de 16 octets), groupés par périodes de 2,5 s. */
  accuser(sorte: "recu" | "vu" | "piece_ouverte" | "piece_telechargee", ids: Uint8Array[]): void {
    const s = sorte === "recu" ? this.#recus : sorte === "vu" ? this.#vus : sorte === "piece_ouverte" ? this.#ouverts : this.#telecharges;
    for (const id of ids) s.add(hex(id));
    if (sorte === "vu") for (const id of ids) this.#recus.delete(hex(id));
    if (!this.#accusesTimer) this.#accusesTimer = this.#deps.horloge.plus_tard(ACCUSES_MS, () => this.#accuserMaintenant());
  }

  #accuserMaintenant(): void {
    this.#accusesTimer = undefined;
    if (!this.dansLeGroupe() || !this.#rattrape) {
      if (this.#accusesEnAttente() > 0) this.#accusesTimer = this.#deps.horloge.plus_tard(ACCUSES_MS, () => this.#accuserMaintenant());
      return;
    }
    for (const [sorte, set] of [
      ["vu", this.#vus],
      ["recu", this.#recus],
      ["piece_ouverte", this.#ouverts],
      ["piece_telechargee", this.#telecharges],
    ] as const) {
      if (set.size === 0) continue;
      // 3 900 octets de JSON au plus (JSON_MAX) : 100 identifiants par trame tiennent largement.
      const ids = [...set].slice(0, 100);
      if (this.#volatil({ k: sorte, ids: ids.map(deHex) })) for (const i of ids) set.delete(i);
    }
    if (this.#accusesEnAttente() > 0) this.#accusesTimer = this.#deps.horloge.plus_tard(ACCUSES_MS, () => this.#accuserMaintenant());
  }
  #accusesEnAttente(): number {
    return this.#recus.size + this.#vus.size + this.#ouverts.size + this.#telecharges.size;
  }

  /** Volatile chiffré maintenant ou abandonné : rend vrai s'il part. */
  #volatil(m: Message): boolean {
    const s = this.#salon;
    if (!s) return false;
    try {
      const { trame } = s.envoyer(this.#cles, { heureMs: this.#deps.horloge.maintenant(), regle: 0, message: m });
      this.#mettre(trame, { volatile: true });
      return true;
    } catch {
      return false;
    }
  }

  /** Lecture d'une trame des règles 1 à 3 (message affiché, page visible, 1 s). */
  lu(seq: number): void {
    this.#envoyerOuRetenir(lu(seq));
  }

  /** Retire pour tous un de nos messages : message chiffré `retrait`, puis `0x02` de sa trame. */
  retirerPourTous(seq: number, id: Uint8Array, regle: Regle): void {
    this.envoyer({ k: "retrait", cible: id }, regle);
    this.#envoyerOuRetenir(retirerTrame(seq));
  }

  /**
   * `0x02` pour d'autres trames de ce siège (modifications d'un message retiré, journal.ts
   * `apresRetrait`) : le serveur les écrase s'il les garde encore, et n'apprend que « retirées
   * par leur auteur » ; une trame déjà effacée est ignorée. Chacun part seul, après son propre
   * délai tiré au hasard (`delaiRetrait`), jamais avec celui du message (`retirerPourTous`, tout
   * de suite) ; WebSocket coupé à l'heure dite : nouveau délai, RETRAIT_ESSAIS fois au plus.
   * Rien ne part après `fermer` (la trame s'efface alors sur le serveur selon sa règle).
   */
  retirerTrames(seqs: readonly number[]): void {
    for (const seq of seqs) this.#retirerPlusTard(seq, RETRAIT_ESSAIS);
  }

  #retirerPlusTard(seq: number, essais: number): void {
    if (this.#fini || essais <= 0) return;
    const annuler = this.#deps.horloge.plus_tard(delaiRetrait(this.#deps.alea), () => {
      this.#retraits.delete(annuler);
      if (this.#fini) return;
      if (!this.#envoyerWS(retirerTrame(seq))) this.#retirerPlusTard(seq, essais - 1);
    });
    this.#retraits.add(annuler);
  }

  // --- Nom du salon (D42-69) -------------------------------------------------------------------

  /** Nom du salon (contexte du groupe MLS), ou undefined. */
  get nom(): string | undefined {
    return this.#nomVu;
  }

  /**
   * Créateur : nomme ou renomme le salon (nom déjà nettoyé par `nettoyerNomSalon`). Le Commit part
   * dès que le moteur le permet, et repart s'il perd la course ; le nouveau nom arrive chez tous
   * (et ici) par l'événement `nom`, à l'écho du Commit.
   */
  renommer(nom: string): Renommage {
    if (!this.createur) return "impossible";
    this.#nomVoulu = nom;
    return this.#essayerNom(false) ?? "envoi";
  }

  /**
   * Un essai : « envoi » (Commit parti, ou rejoué après l'écho d'un Commit en cours), « deja »
   * (même nom), « ancienne_version » (une feuille du groupe ne connaît pas le nom : refusé par le
   * moteur AVANT l'envoi), « impossible » (autre refus) ; undefined : pas encore prêt, rejoué.
   * Rejoué plus tard (`differe`) et refusé : événement `nomRefuse`, jamais un succès.
   */
  #essayerNom(differe = true): Renommage | undefined {
    const nom = this.#nomVoulu;
    const s = this.#salon;
    if (nom === undefined || !s || !this.dansLeGroupe() || !this.#rattrape) return undefined;
    let t: Uint8Array[];
    try {
      t = s.renommer(this.#cles, nom);
    } catch (e) {
      const code = (e as Error).message;
      if (code === "retrait_en_attente") this.#retirerPartis();
      // commit_en_cours, retrait_en_attente : rejoué après l'écho ; sinon abandonné.
      if (code === "commit_en_cours" || code === "retrait_en_attente") return "envoi";
      this.#nomVoulu = undefined;
      const r: Renommage = code === "nom_ancienne_version" ? "ancienne_version" : "impossible";
      if (differe) this.#emettre({ k: "nomRefuse", raison: r === "ancienne_version" ? r : "abandon" });
      return r;
    }
    if (t.length === 0) {
      this.#nomVoulu = undefined;
      return "deja";
    }
    this.#mettreControle(t);
    return "envoi";
  }

  /** Nom lu dans le groupe : annoncé s'il a changé. */
  #verifierNom(): void {
    // Dans le groupe dès la vérification précédente : un nom nouveau est un renommage (ligne
    // « … a renommé le salon », CONV-13) ; sinon c'est le nom reçu à l'entrée (Welcome, création).
    const avant = this.#dansLeGroupeAuNom;
    this.#dansLeGroupeAuNom = this.dansLeGroupe();
    let n: string | undefined;
    try {
      n = this.#salon?.nom();
    } catch {
      return;
    }
    if (n === undefined || n === this.#nomVu) return;
    this.#nomVu = n;
    this.#nomConnu = n;
    if (n === this.#nomVoulu) this.#nomVoulu = undefined;
    this.#emettre({ k: "nom", nom: n, change: avant && this.#dansLeGroupeAuNom });
  }
  #dansLeGroupeAuNom = false;

  /** Chiffre ce que la boîte peut : dans l'ordre, et s'arrête au premier refus du moteur. */
  #vider(): void {
    this.#renouvelerRestaure();
    this.#essayerRotation();
    this.#essayerNom();
    const s = this.#salon;
    while (s && this.#boite.length > 0 && this.dansLeGroupe() && this.#rattrape) {
      const m = this.#boite[0]!;
      let r: { trame: Uint8Array; id: Uint8Array };
      try {
        r = s.envoyer(this.#cles, m.e);
      } catch (e) {
        const code = (e as Error).message;
        if (code === "salon_casse") return this.#terminer("interrompu");
        if (code === "commit_en_cours" || code === "retrait_en_attente") {
          if (code === "retrait_en_attente") this.#retirerPartis();
          this.#noterAttente(m.depuis, code === "retrait_en_attente" ? "retrait" : "cles");
          return;
        }
        this.#boite.shift();
        this.#emettre({ k: "echec", local: m.local, code });
        continue;
      }
      this.#boite.shift();
      this.#emettre({ k: "chiffre", local: m.local, id: r.id });
      this.#mettre(r.trame, { volatile: false, local: m.local, id: r.id, piece: m.piece, att: m });
    }
    if (this.#boite.length === 0 && this.#attenteNotee) {
      this.#attenteNotee = false;
      this.#emettre({ k: "attente", depuisMs: null });
    }
    if (this.#boite.length > 0 && !this.dansLeGroupe()) this.#noterAttente(this.#boite[0]!.depuis, "groupe");
  }

  #noterAttente(depuis: number, raison: "retrait" | "cles" | "groupe"): void {
    // Raison dite telle qu'elle est (SALON-ACCES-11) : redite si elle change.
    if (this.#attenteNotee === raison) return;
    this.#attenteNotee = raison;
    this.#emettre({ k: "attente", depuisMs: depuis, raison });
  }

  /**
   * Signature de notre profil pour un message `carnet` (SALON-ACCES-5), ou null hors du groupe :
   * liée au salon, à notre siège et à notre arrivée.
   */
  signerProfil(pseudo: string, couleur: number): Uint8Array | null {
    const s = this.#salon;
    if (!s || !this.dansLeGroupe()) return null;
    try {
      return s.signerProfil(pseudo, couleur);
    } catch {
      return null;
    }
  }

  #mettre(t: Uint8Array, o: { volatile: boolean; local?: number; id?: Uint8Array; piece?: Uint8Array; att?: EnAttente }): void {
    this.#file.push({ octets: trameClient(t, o.piece), local: o.local, id: o.id, att: o.att, volatile: o.volatile, envoye: false });
    // Volatiles compris : ils avancent le même compteur MLS (spec v3 §3.6.1, renouvellement).
    this.#envoyees++;
    this.#pousser();
    this.#renouvelerSiBesoin();
  }

  /**
   * Trames d'un Commit ou d'un Welcome (plusieurs morceaux avec la suite post-quantique, D42-48) :
   * mises à la suite dans la file, qui en envoie une à la fois dans l'ordre (mêmes octets après
   * un `0x0B`) ; le moteur des autres membres les recolle par siège.
   */
  #mettreControle(ts: Uint8Array[]): void {
    for (const t of ts) this.#file.push({ octets: trameClient(t), volatile: false, envoye: false });
    this.#envoyees++;
    this.#pousser();
    this.#renouvelerSiBesoin();
  }

  #renouvelerSiBesoin(): void {
    const s = this.#salon;
    if (!s || !this.dansLeGroupe() || !this.#rattrape) return;
    const t = this.#deps.horloge.maintenant();
    if (this.#envoyees < RENOUVELER_TRAMES && t - this.#commitMs < RENOUVELER_MS) return;
    let c: Uint8Array[];
    try {
      c = s.renouveler(this.#cles);
    } catch {
      return;
    }
    this.#envoyees = 0;
    this.#commitMs = t;
    for (const t of c) this.#file.push({ octets: trameClient(t), volatile: false, envoye: false });
    this.#pousser();
  }

  /** Envoie la trame suivante si aucune n'est en vol. */
  #pousser(): void {
    if (this.#enVol || !this.#rattrape || !this.#ws) return;
    const f = this.#file.shift();
    if (!f) return;
    this.#enVol = f;
    f.envoye = true;
    if (!this.#envoyerWS(f.octets)) {
      this.#file.unshift(f);
      this.#enVol = undefined;
      return;
    }
    this.#garder(f);
  }

  /** Sans réponse à temps, la connexion est rouverte (la trame repart après). */
  #garder(f: EnVol): void {
    f.garde = this.#deps.horloge.plus_tard(ENVOI_MS, () => {
      if (this.#enVol === f) this.#couper();
    });
  }

  #arreterVol(): void {
    const f = this.#enVol;
    if (!f) return;
    f.relance?.();
    f.garde?.();
    this.#enVol = undefined;
    // Non volatile : renvoyée après la reconnexion (mêmes octets) ; volatile : abandonnée.
    if (!f.volatile) this.#file.unshift(f);
  }

  #reponse(seq: number | null, erreur: string | null): void {
    const f = this.#enVol;
    if (!f) return;
    f.garde?.();
    f.relance?.();
    this.#enVol = undefined;
    if (f.local !== undefined) {
      if (seq !== null) this.#emettre({ k: "accepte", local: f.local, id: f.id!, seq, enveloppe: f.att ? { ...f.att.e, id: f.id! } : undefined });
      else this.#emettre({ k: "echec", local: f.local, code: erreur ?? "plein" });
      // Notre profil signé accepté (entrée, pseudonyme changé) : la description le porte aux
      // arrivants à venir, redéposée même à R_d égal (le serveur remplace dans la même époque) ;
      // sinon le pseudonyme donné après l'entrée ne serait vu d'aucun arrivant tant que personne
      // d'autre n'est en ligne.
      if (seq !== null && f.att?.e.message.k === "carnet" && this.#v4()) void this.#deposerDescription(true);
    }
    this.#pousser();
  }

  #limite(secondes: number): void {
    const f = this.#enVol;
    if (!f) return;
    f.garde?.();
    f.relance?.();
    // Mêmes octets après le délai (relecture) ; le 0x0B ne désigne pas la
    // trame refusée : c'est la seule en vol. Le serveur arrondit déjà au-dessus (au moins 1 s,
    // secondesAuDessus) : son délai suffit, plus 150 ms de marge (avant : une seconde entière de
    // plus, soit la moitié du débit permis une fois la rafale prise, revue du 1er décembre).
    this.#emettre({ k: "ralenti", secondes });
    f.relance = this.#deps.horloge.plus_tard(secondes * 1000 + 150, () => {
      f.relance = undefined;
      if (this.#enVol !== f) return;
      this.#envoyerWS(f.octets);
      this.#garder(f);
    });
  }

  /**
   * Exigence C-3 32 : créateur revenu sans `S_gestion`, qui colle son lien de gestion dans la
   * conversation. `rejoindre` avec J_gestion (siège 0, sans compter dans les arrivées ; un
   * S_gestion d'un autre salon : 400, rien ne change ici) ; puis l'ancienne place est rendue
   * (`0x03` sur l'ancienne connexion) et le client repart au siège 0, état MLS neuf sous la clé de
   * rôle : le rôle est rendu dès le Commit qui l'ajoute (ou il refonde un groupe orphelin). Seul
   * J_gestion part au serveur ; S_gestion reste en mémoire du client comme à l'entrée.
   * Exige une connexion ouverte (sinon l'ancienne place ne pourrait pas être rendue).
   */
  async reprendreLeRole(sGestion: Uint8Array): Promise<void> {
    if (this.#fini || this.#sGestion !== undefined || !this.#lienValide) throw new Error("etat_invalide");
    if (sGestion.length !== 32) throw new Error("argument_invalide");
    if (this.#ws?.readyState !== 1) throw new Error("hors_ligne");
    const e = await ClientSalon.#rejoindre(this.#deps, this.#kLien, this.#cles, sGestion);
    if (this.#fini) return;
    if (e.siege !== 0) throw new Error("reponse_invalide");
    // Ancienne place rendue : départ annoncé, ancienne connexion fermée (son onclose est ignoré).
    this.#envoyerWS(quitter());
    const ws = this.#ws;
    this.#ws = undefined;
    try {
      ws?.close(1000);
    } catch {
      // déjà fermé
    }
    this.#reconnexion?.();
    this.#reconnexion = undefined;
    this.#orphelin?.();
    this.#orphelin = undefined;
    this.#arreterVol();
    this.#sGestion = sGestion.slice() as Uint8Array<ArrayBuffer>;
    this.#jeton = e.jeton;
    this.#nonce = e.nonce;
    this.#siege = e.siege;
    this.#salon?.free();
    this.#annonces.clear();
    this.#kps.clear();
    this.#regles.clear();
    this.#dernierSeq = 0;
    this.#depart = e.seq;
    this.#retenus = [];
    this.#reprendreLaFile();
    this.#salon = this.#deps.eng.Salon.creer(e.siege, e.nonce, this.#cles, false, this.#sGestion);
    this.#emettre({ k: "nouvelleEntree", siege: e.siege });
    this.#emettre({ k: "groupe", dansLeGroupe: false });
    this.#connecter(BigInt(e.seq));
  }

  // --- Départ, fin ----------------------------------------------------------------------------

  /**
   * « Quitter » : `0x03`, puis fermeture locale (le serveur ferme en 1000). Connexion coupée : faux,
   * rien ne change (la place ne serait pas libérée).
   */
  quitter(): boolean {
    if (!this.#envoyerWS(quitter())) return false;
    this.#terminer("quitte");
    return true;
  }

  /** Arrêt demandé par l'écran (« Quitter et signaler » fait par la route HTTP) : secrets effacés. */
  arreter(raison: Fin): void {
    this.#terminer(raison);
  }

  #terminer(raison: Fin): void {
    if (this.#fini) return;
    this.#fini = true;
    this.#emettre({ k: "fin", raison });
    this.fermer();
  }

  get fini(): boolean {
    return this.#fini;
  }

  /** Jeton de membre (signalement, destruction par un membre) : en mémoire seulement. */
  get jeton(): string {
    return this.#jeton;
  }

  /** J_gestion (créateur) pour une route de gestion ; à mettre à zéro après usage. */
  jetonGestion(): Uint8Array | null {
    return this.#sGestion ? this.#deps.eng.jetonGestion(this.#sGestion) : null;
  }

  /** Ferme tout et efface les secrets gardés (K_lien, S_gestion, clés, état MLS). */
  fermer(): void {
    this.#fini = true;
    for (const f of this.#surRattrapage.splice(0)) f();
    this.#attenteEntree?.();
    this.#reconnexion?.();
    this.#finSilence();
    this.#orphelin?.();
    this.#accusesTimer?.();
    this.#ecritTimer?.();
    this.#ecritTimer = undefined;
    for (const annuler of this.#retraits) annuler();
    this.#retraits.clear();
    this.annulerRotation();
    this.#arreterVol();
    const ws = this.#ws;
    this.#ws = undefined;
    try {
      ws?.close(1000);
    } catch {
      // déjà fermé
    }
    this.#salon?.free();
    this.#salon = undefined;
    this.#cles.free();
    this.#kLien.fill(0);
    this.#sGestion?.fill(0);
    this.#graine.fill(0);
    this.#attenteDescription?.();
    this.#depotSecours?.();
    this.#tampon = undefined;
    this.#file = [];
    this.#boite = [];
    this.#kps.clear();
  }
}
