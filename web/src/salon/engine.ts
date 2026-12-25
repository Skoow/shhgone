// Module WebAssembly du salon (engine/salon-wasm, crate shhdrop-salon-wasm), à part du moteur des
// partages (src/engine/) : chargé une seule fois, au premier besoin du salon ; aucune page de
// partage ne l'appelle. Les octets viennent ./source, remplacé au build (greffon shh-salon,
// vite.config.ts) : production, assets/salon-EMPREINTE.wasm lu avec son empreinte SHA-384
// (source.verified.ts) ; démo, pas de salon (source.demo.ts). Tout échec de lecture est
// Error("reseau") et ne laisse aucun module : l'appel suivant recommence.
//
// Contrat (engine/salon-wasm/src/lib.rs) :
// - octets en Uint8Array ; erreurs levées avec un message snake_case : celui du moteur
//   (`trame_corrompue`, `message_invalide`, `epoque_perdue`…), `argument_invalide` pour un
//   argument hors de son domaine ou de mauvais type (vérifié ici avant d'entrer dans le module),
//   `poignee_liberee` pour une poignée déjà libérée, `appel_concurrent` pour un appel sur une
//   poignée en cours d'usage, `salon_casse` après une panique (ci-dessous) ;
// - nonces et aléa tirés dans le module (crypto.getRandomValues) : `sceller` ne prend pas de nonce,
//   `Salon.envoyer` tire l'identifiant du message s'il manque ;
// - le groupe ne parle qu'en trames : `Salon.envoyer`, `keyPackage`, `ajouter`, `retirer`,
//   `renouveler` rendent des trames de 4 140 octets dont l'en-tête est tiré du contenu ; un
//   Commit ou un Welcome en fait plusieurs (morceaux, suite post-quantique, D42-48), à envoyer
//   dans l'ordre, à la suite ; `recevoirTrame` les recolle (`ignore` tant qu'il en manque) ;
//   `recevoirTrame` les ouvre et refuse tout écart (`message_invalide`) ; l'arrivant y passe
//   toutes les trames dès sa création, son Welcome le fait entrer (`entree`, trames rejouées) ;
// - exclusion et départ (spec salon v3 §15) : le moteur impose l'ordre.
//   `Salon.envoyer` lève `commit_en_cours` tant qu'un Commit de ce membre attend son écho, et
//   `retrait_en_attente` tant qu'un siège parti (0x03) ou exclu (0x09) est encore dans l'arbre
//   (`aRetirer()` les donne ; tout membre les retire par `retirer`, puis renvoie) : l'appelant
//   garde le message et le renvoie après l'écho, il ne le perd pas et ne contourne pas le refus.
//   Un événement `message` porte `epoque` (époque à laquelle il a été chiffré). Rotation de
//   l'invitation : le créateur envoie `{ k: "rotation", n, cle: cleMaitre(…) }` après le retrait
//   (`rotation_refusee` s'il n'est pas le créateur) ; les membres ne la reçoivent qu'à l'époque
//   courante (`rotation_refusee` sinon : la clé ne sert pas, le créateur la renvoie), puis
//   passent à `clesDepuisMaitre(cle)` et refondent le groupe (`Salon.refonder`). Jamais le lien,
//   `K_lien` ni le mot de passe dans un message ;
// - relecture (spec salon v3 §15.1, « Relecture ») : le 0x03 va à `marquerParti`,
//   le 0x09 à `marquerExclu(siège ou undefined, r)` ; la marque suit l'arrivée (siège, nonce),
//   une nouvelle annonce sur le siège ne l'efface pas ; `n` d'une rotation doit être le `r` du
//   dernier 0x09 ; à l'écho de sa rotation, le créateur reçoit `rotationAcceptee` (il refonde)
//   ou `rotationARenvoyer` (il ne refonde pas, règle `aRetirer()` et la renvoie) ; le rôle de
//   créateur tient au siège et à la clé d'identité (revenu après un rechargement, le créateur
//   ne peut plus retirer un membre présent ni envoyer la rotation : `commit_refuse`,
//   `rotation_refusee`) ; tant qu'un siège est à retirer, tout Commit le retire (`renouveler`
//   et `ajouter` aussi) ; `exporterSframe` suit les refus d'`envoyer` ;
// - (même section) : une seule rotation en vol (une seconde avant l'écho de la
//   première : `rotation_refusee`) ; pendant une reprise de siège (0x0A), l'ancienne feuille
//   est dans `aRetirer()` jusqu'au Commit qui la remplace (même jugement que par la liste
//   complète du 0x0D) ;
// - (spec salon v3 §15.2) : le rôle de créateur tient à
//   `S_gestion`. Le créateur passe `sGestion` à `Salon.creer` à la création comme à chaque retour
//   (même clé de rôle, même code de vérification ; rôle rendu dès le Commit qui l'ajoute) ;
//   `createurRevenu` sur `membres`, `commitPerdu` et `commitAccepte` : à afficher à tous. Au
//   serveur, `X-Shh-Manage` = `jetonGestion(sGestion)`, jamais `S_gestion` ;
// - poignées `ClesSalon` et `Salon` à libérer par `free()` (efface les clés et l'état MLS) ;
// - secrets rendus (à mettre à zéro par `fill(0)` après usage) : `cleAcces().k`,
//   `ClesSalon.kPreuve()` (montrées au serveur), `Salon.exporterSframe()` (gardée pour les apps), les
//   graines `r` des pièces dans les enveloppes lues, `cleMaitre()` et le champ `cle` d'un message
//   `rotation` lu (`K_maître_s`) ;
// - nom du salon (D42-69) : dans le contexte du groupe MLS, changé par le seul créateur
//   (`Salon.renommer`, un Commit), lu par `Salon.nom()` à chaque époque, donné à l'arrivant par
//   son Welcome ; nettoyé par `nettoyerNomSalon` ;
// - textes : passer par `nettoyerTexte`, `verifierPseudo`, `cleUnicite` et `nettoyerNom` du
//   moteur (jamais une règle refaite en TypeScript) ; l'encodeur refuse un texte non nettoyé ;
// - groupe MLS : contrat de l'appelant sur les annonces du serveur et l'ordre `seq`
//   (engine/salon/src/groupe.rs, en tête).
//
// Panique (un bogue : aucune entrée ne doit en provoquer ; comme le moteur des
// partages) : sur wasm32, elle arrête l'instance (`WebAssembly.RuntimeError`) sans exécuter aucun
// `Drop` : les clés, l'état MLS et les clés privées resteraient dans la mémoire du module, et les
// autres poignées continueraient sur une instance à moitié modifiée. Ici : le module est marqué
// cassé, sa mémoire est mise à zéro aussitôt, et tout appel suivant (ce moteur, ses poignées)
// lève `salon_casse`. Tous les appels sont synchrones : aucune opération n'est en attente. Un
// nouvel appel de `loadSalonEngine()` rend un moteur neuf (instance neuve du même module,
// `__wbg_reset_state`) : le salon doit être rejoint de nouveau (nouvelle identité).
import init, * as wasm from "./pkg/shhdrop_salon_wasm.js";
import type { Annonce, EnTete, Enveloppe, EnveloppeEnvoi, Evenement, Message, ProfilSigne, Regle } from "./pkg/shhdrop_salon_wasm.js";
import { salonWasmBytes } from "./source";

export type { Annonce, EnTete, Enveloppe, EnveloppeEnvoi, Evenement, Message, ProfilSigne, Regle } from "./pkg/shhdrop_salon_wasm.js";

/** Instant en millisecondes : entier sûr positif (Date.now()) ou bigint de 0 à 2^64 − 1. */
export type Instant = number | bigint;

export type EtatEffacement = { etat: "visible" } | { etat: "rebours"; finMs: number } | { etat: "efface" };

/**
 * Règle 0 : jusqu'à la fin du salon ou à son renouvellement (0x10, appliqué à tout l'historique).
 * Règles 1, 2, 3 : effacé par le serveur 30 s, 5 min ou 1 h après la dernière lecture des
 * lecteurs attendus ; seul son 0x0E fait foi (jamais `efface` avant lui).
 */
export type EntreeEffacement = {
  regle: Regle;
  /** Horloge de cet appareil, comme `vuParMoiMs`. */
  maintenantMs: Instant;
  /** Instant où cet appareil l'a vu (affiché, page visible, 1 s ; l'envoi pour l'expéditeur), ou null : compte à rebours local seulement. */
  vuParMoiMs: Instant | null;
  /** 0x0E reçu pour cette trame. */
  effaceParServeur: boolean;
};

// --- Erreurs, panique ---------------------------------------------------------------------------

const err = (m: string) => new Error(m);
const CASSE = "salon_casse";

/** Génération de l'instance : +1 à chaque instance neuve (après une panique). */
let gen = 0;
let broken = false;
let module: WebAssembly.Module | undefined;

/** Mémoire de l'instance en cours (initSync rend l'instance déjà faite, sans en créer). */
function memory(): WebAssembly.Memory {
  return wasm.initSync({ module: module! }).memory;
}

/**
 * Gestionnaire de panique du module (appelé dans le module, juste avant l'arrêt) : marque le
 * module cassé, sans toucher à sa mémoire tant que le code Rust de la panique tourne encore.
 */
function panique(): void {
  broken = true;
}

/** Instance arrêtée : module cassé, mémoire mise à zéro (clés, état MLS, clés privées). */
function casser(): void {
  broken = true;
  try {
    new Uint8Array(memory().buffer).fill(0);
  } catch {
    // Pas d'instance : rien à effacer.
  }
}

/** Erreurs de la colle de wasm-bindgen (mauvais usage d'une poignée) → codes snake_case. */
function traduire(x: unknown): unknown {
  if (x instanceof WebAssembly.RuntimeError) {
    casser();
    return err(CASSE);
  }
  if (!(x instanceof Error)) return x;
  const m = x.message;
  if (m === "null pointer passed to rust") return err("poignee_liberee");
  if (m.startsWith("recursive use of an object") || m.startsWith("attempted to take ownership of Rust value while it was borrowed")) return err("appel_concurrent");
  if (m.startsWith("Invalid stale object")) return err(CASSE);
  return x;
}

/** Appel dans le module, refusé s'il est cassé ou si `g` est une génération passée. */
function appel<T>(g: number, f: () => T): T {
  if (broken || g !== gen) throw err(CASSE);
  try {
    return f();
  } catch (x) {
    throw traduire(x);
  }
}

// --- Contrôle des arguments ---------------------------------------------------------------------

function octets(x: unknown): Uint8Array {
  if (!(x instanceof Uint8Array)) throw err("argument_invalide");
  return x;
}

function texte(x: unknown): string {
  if (typeof x !== "string") throw err("argument_invalide");
  return x;
}

function nombre(x: unknown): number {
  if (typeof x !== "number") throw err("argument_invalide");
  return x;
}

function booleen(x: unknown): boolean {
  if (typeof x !== "boolean") throw err("argument_invalide");
  return x;
}

function objet<T>(x: T): T {
  if (typeof x !== "object" || x === null) throw err("argument_invalide");
  return x;
}

const U64_MAX = (1n << 64n) - 1n;

function instant(x: unknown): bigint {
  if (typeof x === "bigint" && x >= 0n && x <= U64_MAX) return x;
  if (typeof x === "number" && Number.isSafeInteger(x) && x >= 0) return BigInt(x);
  throw err("argument_invalide");
}

// --- Poignées -----------------------------------------------------------------------------------

/**
 * Poignée du module : libérée une fois ; après une panique, `free` ne touche plus au module.
 * Exportée pour contacts/moteur.ts seulement (même module wasm, mêmes gardes).
 */
export class Poignee<H extends { free(): void }> {
  #h: H | undefined;
  readonly #g: number;
  constructor(h: H, g: number) {
    this.#h = h;
    this.#g = g;
  }
  /** Appel avec la poignée brute. */
  protected avec<T>(f: (h: H) => T): T {
    return appel(this.#g, () => {
      if (!this.#h) throw err("poignee_liberee");
      return f(this.#h);
    });
  }
  /** Appel avec la poignée brute et sa génération (pour rendre une nouvelle poignée). */
  protected avecG<T>(f: (h: H, g: number) => T): T {
    return appel(this.#g, () => {
      if (!this.#h) throw err("poignee_liberee");
      return f(this.#h, this.#g);
    });
  }
  /** Appel qui consomme la poignée brute : le module la libère (efface ses secrets), réussite ou non. */
  protected consommer<T>(f: (h: H, g: number) => T): T {
    return appel(this.#g, () => {
      const h = this.#h;
      if (!h) throw err("poignee_liberee");
      this.#h = undefined;
      return f(h, this.#g);
    });
  }
  /** Libère la poignée (efface ses secrets) ; sans effet la seconde fois. */
  free(): void {
    const h = this.#h;
    this.#h = undefined;
    if (h && !broken && this.#g === gen) appel(this.#g, () => h.free());
  }
}

/** Clés d'un salon (`K_trame`, étiquette, `K_preuve_s`), dans le module. */
export class ClesSalon extends Poignee<wasm.ClesSalon> {
  /** `K_preuve_s` (32 octets), montrée au serveur pour détruire le salon ; copie à effacer. */
  kPreuve(): Uint8Array {
    return this.avec((h) => h.kPreuve());
  }
  /** `V_preuve_s` = SHA-256(`K_preuve_s`), donnée au serveur à la création. */
  vPreuve(): Uint8Array {
    return this.avec((h) => h.vPreuve());
  }
  /** Identifiant public du salon (16 octets). */
  tag(): Uint8Array {
    return this.avec((h) => h.tag());
  }
  /** Interne : la poignée brute, pour un appel déjà gardé. */
  brut<T>(f: (h: wasm.ClesSalon) => T): T {
    return this.avec(f);
  }
}

function cles(x: unknown): ClesSalon {
  if (!(x instanceof ClesSalon)) throw err("argument_invalide");
  return x;
}

/** Un participant du salon et son état MLS (engine/salon/src/groupe.rs). */
export class Salon extends Poignee<wasm.Salon> {
  /** Trame du KeyPackage à publier à l'arrivée. */
  keyPackage(c: ClesSalon): Uint8Array {
    return cles(c).brut((k) => this.avec((h) => h.keyPackage(k)));
  }
  /**
   * Trames du Commit d'ajout (suite post-quantique, D42-48 : plusieurs morceaux, à envoyer dans
   * l'ordre, à la suite) ; `keyPackage` : les octets d'un événement `keyPackage`.
   */
  ajouter(c: ClesSalon, keyPackage: Uint8Array): Uint8Array[] {
    octets(keyPackage);
    return cles(c).brut((k) => this.avec((h) => h.ajouter(k, keyPackage)));
  }
  /**
   * Trames d'un seul Commit qui ajoute plusieurs arrivants (1 à 4 KeyPackages de sièges
   * distincts ; D42-50). Un seul refusé refuse tout : l'appelant reprend alors un par un.
   */
  ajouterPlusieurs(c: ClesSalon, keyPackages: Uint8Array[]): Uint8Array[] {
    for (const k of keyPackages) octets(k);
    return cles(c).brut((k) => this.avec((h) => h.ajouterPlusieurs(k, keyPackages)));
  }
  /** Trames du Commit qui retire le siège. */
  retirer(c: ClesSalon, siege: number): Uint8Array[] {
    nombre(siege);
    return cles(c).brut((k) => this.avec((h) => h.retirer(k, siege)));
  }
  /** Trames du Commit de renouvellement (toutes les 100 trames envoyées et toutes les heures). */
  renouveler(c: ClesSalon): Uint8Array[] {
    return cles(c).brut((k) => this.avec((h) => h.renouveler(k)));
  }
  /**
   * Trames du Commit qui nomme ou renomme le salon (D42-69) : créateur seulement
   * (`commit_refuse`), nom déjà nettoyé par `nettoyerNomSalon` (`nom_salon_invalide`) ; liste
   * vide si c'est déjà son nom. Écho attendu comme pour tout Commit ; à rejouer s'il perd.
   */
  renommer(c: ClesSalon, nom: string): Uint8Array[] {
    texte(nom);
    return cles(c).brut((k) => this.avec((h) => h.renommer(k, nom)));
  }
  /** Nom du salon à l'époque courante (contexte du groupe MLS, D42-69), ou `undefined`. */
  nom(): string | undefined {
    return this.avec((h) => h.nom());
  }
  /**
   * Trame d'une enveloppe (en-tête tiré du contenu) et son identifiant (tiré s'il manque).
   * Refus à traiter, jamais à contourner : `commit_en_cours` (attendre l'écho de notre Commit),
   * `retrait_en_attente` (retirer d'abord les sièges de `aRetirer()`), `rotation_refusee`
   * (message `rotation` d'un autre que le créateur, d'un numéro `n` qui n'est pas celui du
   * dernier `marquerExclu` ou qui a déjà servi, ou tant que la rotation précédente attend son
   * écho). L'écho d'une rotation envoyée rend `rotationAcceptee` ou `rotationARenvoyer`.
   */
  envoyer(c: ClesSalon, e: EnveloppeEnvoi): { trame: Uint8Array; id: Uint8Array } {
    objet(e);
    return cles(c).brut((k) => this.avec((h) => h.envoyer(k, e)));
  }
  /** Trame rangée au rang `seq`, envoyée par `siegeEmetteur` (attesté par le serveur) ; toutes, attente comprise. */
  recevoirTrame(c: ClesSalon, trame: Uint8Array, seq: number, siegeEmetteur: number): Evenement {
    octets(trame);
    nombre(seq);
    nombre(siegeEmetteur);
    return cles(c).brut((k) => this.avec((h) => h.recevoirTrame(k, trame, seq, siegeEmetteur)));
  }
  /** Arrivée (0x02) ou reprise (0x0A) annoncée par le serveur. */
  annoncer(siege: number, nonceArrivee: Uint8Array): void {
    nombre(siege);
    octets(nonceArrivee);
    this.avec((h) => h.annoncer(siege, nonceArrivee));
  }
  /** Liste complète des sièges occupés, donnée à l'accueil du WebSocket. */
  remplacerAnnonces(createurSiege: number, liste: Annonce[]): void {
    nombre(createurSiege);
    if (!Array.isArray(liste)) throw err("argument_invalide");
    for (const a of liste) {
      objet(a);
      nombre(a.siege);
      octets(a.nonce);
    }
    this.avec((h) => h.remplacerAnnonces(createurSiege, liste));
  }
  /** Siège annoncé parti (0x03). Pour un 0x09 : `marquerExclu`. */
  marquerParti(siege: number): void {
    nombre(siege);
    this.avec((h) => h.marquerParti(siege));
  }
  /**
   * Exclusion ou rotation de l'invitation annoncée par le serveur (0x09) : siège exclu
   * (`undefined` pour le siège `0xFF`, nouveau lien sans exclu) et numéro `r`. Un message
   * `rotation` n'est envoyé et accepté que si son `n` est ce numéro.
   */
  marquerExclu(siege: number | undefined, r: number): void {
    if (siege !== undefined) nombre(siege);
    nombre(r);
    this.avec((h) => h.marquerExclu(siege, r));
  }
  abandonnerCommit(): void {
    this.avec((h) => h.abandonnerCommit());
  }
  /**
   * Clé SFrame de l'époque (32 octets) : SECRET, copie que l'appelant met à zéro après usage.
   * Mêmes refus qu'`envoyer` : `commit_en_cours`, `retrait_en_attente`, `non_membre`.
   */
  exporterSframe(): Uint8Array {
    return this.avec((h) => h.exporterSframe());
  }
  /** Code de vérification du siège (5 groupes de 5 chiffres). */
  empreinte(siege: number): string {
    nombre(siege);
    return this.avec((h) => h.empreinte(siege));
  }
  /** Code du salon, le même chez tous les membres (5 groupes de 5 chiffres). */
  codeSalon(): string {
    return this.avec((h) => h.codeSalon());
  }
  /** Sièges des membres, en ordre croissant (vide hors du groupe). */
  membres(): number[] {
    return this.avec((h) => h.membres());
  }
  /** Époque MLS (`undefined` hors du groupe). */
  epoque(): number | undefined {
    return this.avec((h) => h.epoque());
  }
  /**
   * Sièges des feuilles parties (0x03) ou exclues (0x09) encore dans l'arbre (suivi par arrivée :
   * une nouvelle annonce sur le siège n'efface rien) : tant qu'il en reste, `envoyer` lève
   * `retrait_en_attente` et tout Commit doit les retirer (`retirer` de l'un les retire tous).
   */
  aRetirer(): number[] {
    return this.avec((h) => h.aRetirer());
  }
  /**
   * État de ce membre à garder sur l'appareil (décision du propriétaire du 6 décembre, campagne
   * d'essais, n° 5) : SECRET (clés MLS, clé privée de signature), à chiffrer aussitôt par une clé
   * non extractible (`salon/preuve.ts`, `ecrireEtat`) puis à mettre à zéro. Refus : `non_membre`,
   * `commit_en_cours` (réessayer après l'écho).
   */
  exporter(): Uint8Array {
    return this.avec((h) => h.exporter());
  }
  /** Vrai pour un état relu tant qu'aucun Commit ne l'a fait changer d'époque : envoyer `renouveler`. */
  renouvellementRequis(): boolean {
    return this.avec((h) => h.renouvellementRequis());
  }
  /**
   * Signature (64 octets) de son profil pour un message `carnet` : pseudonyme déjà vérifié,
   * couleur 0 à 9 (`message_invalide` sinon). Une reprise du siège l'annule.
   */
  signerProfil(pseudo: string, couleur: number): Uint8Array {
    texte(pseudo);
    nombre(couleur);
    return this.avec((h) => h.signerProfil(pseudo, couleur));
  }
  /**
   * Refonde le salon sous d'autres clés (rotation de l'invitation, après `clesDepuisMaitre`) :
   * cette poignée est consommée (état MLS effacé, tout appel suivant lève `poignee_liberee`) ; la
   * nouvelle garde l'identité (même code de vérification), les annonces et le dernier rang vu.
   * Le créateur recrée le groupe ; les autres publient un nouveau `keyPackage` et attendent
   * leur Welcome. Les clés d'identité de l'ancien groupe sont gardées : un siège connu ne revient
   * qu'avec la même clé, et l'on n'entre que dans le groupe du créateur connu. Chez le créateur :
   * à l'écho `rotationAcceptee` de sa rotation, jamais avant ni à `rotationARenvoyer`.
   */
  refonder(c: ClesSalon): Salon {
    return cles(c).brut((k) => this.consommer((h, g) => new Salon(h.refonder(k), g)));
  }

  // --- Salon à entrée libre (conception 2026-12-08-salon-entree-libre-design.md, D42-113) ---

  /** Groupe v4 (entrée par la description déposée) ? */
  estV4(): boolean {
    return this.avec((h) => h.estV4());
  }
  /**
   * Description à déposer (`PUT /api/rooms/description`) : `rD` (dernier rang traité, lié à son
   * chiffrement) et le blob de 65 536 octets. Refus : `non_membre`, `commit_en_cours`,
   * `rotation_refusee`, `trop_grand`.
   */
  description(c: ClesSalon, profils: ProfilSigne[]): { rD: number; blob: Uint8Array } {
    if (!Array.isArray(profils)) throw err("argument_invalide");
    return cles(c).brut((k) => this.avec((h) => h.description(k, profils)));
  }
  /**
   * Entre par la description lue : trames de l'external commit, à envoyer dans l'ordre. Le
   * groupe est provisoire jusqu'à l'écho : `recevoirTrame` rend `entree`, ou lève
   * `entree_perdue` (relire la description, recommencer après 0 à 500 ms). Contrat :
   * `remplacerAnnonces` fait, toutes les trames depuis `rD` passées à `recevoirTrame`.
   */
  entrerParDescription(c: ClesSalon, rD: number, blob: Uint8Array): Uint8Array[] {
    nombre(rD);
    octets(blob);
    return cles(c).brut((k) => this.avec((h) => h.entrerParDescription(k, rD, blob)));
  }
  entreeEnCours(): boolean {
    return this.avec((h) => h.entreeEnCours());
  }
  /** Profils du carnet de la description par laquelle nous sommes entrés (vidés à la lecture). */
  profilsEntree(): ProfilSigne[] {
    return this.avec((h) => h.profilsEntree());
  }
  /**
   * Corps de `PUT /api/rooms/return-key` (1 312 octets : clé publique de retour ‖ clé de la
   * feuille ‖ signature). `graine` : 32 octets, SECRET, que l'appelant garde (coffre, état).
   */
  cleRetourSignee(graine: Uint8Array): Uint8Array {
    octets(graine);
    return this.avec((h) => h.cleRetourSignee(graine));
  }
  /**
   * Colis de rotation (créateur) pour `(siege, nonce)`, dont `corps` est la clé de retour lue
   * (`GET /api/rooms/return-keys`) ; `exclu` : siège exclu (jamais servi) ; `kMaitre` :
   * `K_maître_s'` (SECRET). Refus : `commit_refuse`, `colis_invalide`.
   */
  colis(exclu: number | undefined, siege: number, nonce: Uint8Array, corps: Uint8Array, n: number, kMaitre: Uint8Array): Uint8Array {
    if (exclu !== undefined) nombre(exclu);
    nombre(siege);
    octets(nonce);
    octets(corps);
    nombre(n);
    octets(kMaitre);
    return this.avec((h) => h.colis(exclu, siege, nonce, corps, n, kMaitre));
  }
  /** Ouvre notre colis : `n` et `K_maître_s'` (SECRET : `clesDepuisMaitre`, puis `fill(0)`). */
  ouvrirColis(graine: Uint8Array, colis: Uint8Array): { n: number; kMaitre: Uint8Array } {
    octets(graine);
    octets(colis);
    return this.avec((h) => h.ouvrirColis(graine, colis));
  }
  /** Nouvelle invitation après un colis ouvert : cette poignée est consommée ; la nouvelle entre par la description. */
  rejoindreRotation(c: ClesSalon, n: number): Salon {
    nombre(n);
    return cles(c).brut((k) => this.consommer((h, g) => new Salon(h.rejoindreRotation(k, n), g)));
  }
  /** Nouveau groupe de la rotation `n` (créateur) ; cette poignée reste intacte. */
  preparerRotation(c: ClesSalon, n: number): Salon {
    nombre(n);
    return cles(c).brut((k) => this.avecG((h, g) => new Salon(h.preparerRotation(k, n), g)));
  }
}

// --- Moteur -------------------------------------------------------------------------------------

export type SalonEngine = {
  /** Tailles du format (mêmes noms que engine/vectors/salon-v4.json). */
  constantes(): { TAILLE_TRAME: number; TAILLE_O: number; MAX_CHARGE: number; JSON_MAX: number };
  /** `K_accès_s` (montrée au serveur) et `V_accès_s` : copies que l'appelant efface. */
  cleAcces(kLien: Uint8Array): { k: Uint8Array; v: Uint8Array };
  clesSalon(kLien: Uint8Array, kMdp: Uint8Array): ClesSalon;
  /** `K_maître_s` (32 octets) : chez le créateur, pour le message `rotation`. SECRET, copie à effacer. */
  cleMaitre(kLien: Uint8Array, kMdp: Uint8Array): Uint8Array;
  /** Clés du salon tirées de `K_maître_s` seule (message `rotation` reçu, preuve de membre) : celles de `clesSalon`. */
  clesDepuisMaitre(kMaitre: Uint8Array): ClesSalon;
  /** Trame de 4 140 octets ; nonce tiré dans le module. */
  sceller(cles: ClesSalon, enTete: EnTete, charge: Uint8Array): Uint8Array;
  /** Tout échec : `trame_corrompue`. */
  ouvrir(cles: ClesSalon, trame: Uint8Array): EnTete & { charge: Uint8Array };
  lireEnTete(trame: Uint8Array): EnTete;
  /** L'en-tête dit-il ce que dit le contenu (`null` : contrôle MLS) ? Écart : `message_invalide`. */
  enTeteCoherent(enTete: EnTete, enveloppe: Enveloppe | null): void;
  encoder(e: Enveloppe): Uint8Array;
  decoder(octets: Uint8Array): Enveloppe;
  estVolatile(m: Message): boolean;
  nettoyerTexte(s: string): string;
  /** Texte à envoyer : `nettoyerTexte`, puis blancs rognés en tête et en fin (CONV-20). */
  preparerTexte(s: string): string;
  nettoyerNom(s: string): string;
  /** Nom du salon (D42-69) : 1 à 40 points de code après nettoyage, sinon `nom_salon_invalide`. */
  nettoyerNomSalon(s: string): string;
  verifierPseudo(s: string): string;
  /** Clé d'unicité d'un pseudonyme vérifié ; c'est aussi le `p_canon` du compte (envoyé au serveur). */
  cleUnicite(s: string): string;
  /**
   * Pseudo du compte (même règle que `verifierPseudo`) : nettoyé (affichage), sinon l'erreur
   * détaillée `pseudo_longueur` ou `pseudo_caracteres`. Ici et non dans le
   * moteur des partages, pour ne pas y mettre les tables Unicode de la règle.
   */
  pseudoValide(s: string): string;
  /** `pseudoValide` pour un pseudo choisi maintenant : sans « - » (D42-159). */
  pseudoNouveau(s: string): string;
  /** Vrai si `p_canon` (`cleUnicite`) est celui d'un pseudo réservé. */
  pseudoReserve(pCanon: string): boolean;
  /**
   * Pseudonyme de salon (accents latins permis : décision du 6 décembre, n° 27) : même règle que
   * `verifierPseudo`, avec l'erreur détaillée de `pseudoValide`.
   */
  pseudoSalonValide(s: string): string;
  /** Pseudonyme sans ses accents (« Chloé » → « Chloe ») : forme comparée aux pseudos de compte. */
  pseudoSansAccents(s: string): string;
  /** Vrai si la clé d'unicité est celle d'un nom réservé dans un salon (SALON-ACCES-15). */
  pseudoReserveSalon(cle: string): boolean;
  codeVerification(clePublique: Uint8Array): string;
  /**
   * `J_gestion` (32 octets) tiré de `S_gestion` : ce qui va dans `X-Shh-Manage` pour toutes les
   * routes du salon, jamais `S_gestion` lui-même (le serveur en tirerait la clé de rôle du
   * créateur ; spec salon v3 §15.2). SECRET, copie que l'appelant met à zéro après usage.
   */
  jetonGestion(sGestion: Uint8Array): Uint8Array;
  /** Clé publique de rôle (32 octets) tirée de `S_gestion` : clé d'identité du créateur, celle de son code de vérification. */
  clePubliqueRole(sGestion: Uint8Array): Uint8Array;
  /**
   * État d'un message à l'écran (engine/salon/src/effacement.rs). Un instant qui n'est ni un
   * entier sûr positif ni un bigint de 0 à 2^64 − 1 : `argument_invalide`. `finMs` est rendu en
   * nombre (exact jusqu'à 2^53 − 1).
   */
  etatEffacement(e: EntreeEffacement): EtatEffacement;
  /** Clé publique de retour (1 216 octets) tirée de la graine (32 octets, SECRET). */
  cleRetour(graine: Uint8Array): Uint8Array;
  /** Ouvre une description (vecteurs communs) : GroupInfo et carnet, sinon `description_invalide`. */
  ouvrirDescription(cles: ClesSalon, rD: number, blob: Uint8Array): { groupInfo: Uint8Array; carnet: Uint8Array };
  /** Lit un carnet binaire (vecteurs communs). */
  decoderCarnet(carnet: Uint8Array): ProfilSigne[];
  /** Ouvre un colis (vecteurs communs) : `K_maître_s'` (SECRET), sinon `colis_invalide`. */
  ouvrirColis(graine: Uint8Array, cleRole: Uint8Array, siege: number, n: number, colis: Uint8Array): Uint8Array;
  Salon: {
    /**
     * Nouveau participant au siège donné par le serveur. Avec `sGestion` (secret du lien de
     * gestion, 32 octets, que l'appelant met à zéro ensuite) : identité du créateur, la clé de
     * rôle tirée de `S_gestion` (même clé et même code de vérification à chaque retour) ; sans
     * lui : identité éphémère neuve. `createur` (créer le groupe : création du salon,
     * renouvellement) exige `sGestion` (`argument_invalide` sinon). Le créateur qui revient
     * (rechargement, « Quitter » puis retour, autre appareil) passe `sGestion` avec
     * `createur = false` : son rôle est rendu dès le Commit qui l'ajoute (`createurRevenu`).
     * `nom` (déjà nettoyé) : nom du salon du groupe que fonde le créateur (D42-69), ignoré sinon.
     */
    creer(siege: number, nonceArrivee: Uint8Array, cles: ClesSalon, createur: boolean, sGestion?: Uint8Array, nom?: string): Salon;
    /**
     * Relit un état gardé (`Salon.exporter`) sous les clés du salon : même siège, même identité,
     * même époque ; `etat_illisible` sinon. Rien n'est chiffré à l'époque relue tant qu'un
     * Commit n'a pas eu lieu (`renouvellementRequis`). L'appelant met `etat` à zéro ensuite.
     */
    importer(etat: Uint8Array, cles: ClesSalon): Salon;
  };
};

function moteur(g: number): SalonEngine {
  const a = <T>(f: () => T) => appel(g, f);
  return {
    constantes: () => a(() => wasm.constantes()),
    cleAcces: (kLien) => (octets(kLien), a(() => wasm.cleAcces(kLien))),
    clesSalon: (kLien, kMdp) => {
      octets(kLien);
      octets(kMdp);
      return new ClesSalon(
        a(() => wasm.clesSalon(kLien, kMdp)),
        g,
      );
    },
    cleMaitre: (kLien, kMdp) => (octets(kLien), octets(kMdp), a(() => wasm.cleMaitre(kLien, kMdp))),
    clesDepuisMaitre: (kMaitre) => {
      octets(kMaitre);
      return new ClesSalon(
        a(() => wasm.clesDepuisMaitre(kMaitre)),
        g,
      );
    },
    sceller: (c, enTete, charge) => {
      objet(enTete);
      octets(charge);
      return cles(c).brut((h) => wasm.sceller(h, enTete, charge));
    },
    ouvrir: (c, trame) => (octets(trame), cles(c).brut((h) => wasm.ouvrir(h, trame))),
    lireEnTete: (trame) => (octets(trame), a(() => wasm.lireEnTete(trame))),
    enTeteCoherent: (enTete, e) => {
      objet(enTete);
      if (e !== null) objet(e);
      a(() => wasm.enTeteCoherent(enTete, e));
    },
    encoder: (e) => (objet(e), a(() => wasm.encoder(e))),
    decoder: (b) => (octets(b), a(() => wasm.decoder(b))),
    estVolatile: (m) => (objet(m), a(() => wasm.estVolatile(m))),
    nettoyerTexte: (s) => (texte(s), a(() => wasm.nettoyerTexte(s))),
    preparerTexte: (s) => (texte(s), a(() => wasm.preparerTexte(s))),
    nettoyerNom: (s) => (texte(s), a(() => wasm.nettoyerNom(s))),
    nettoyerNomSalon: (s) => (texte(s), a(() => wasm.nettoyerNomSalon(s))),
    verifierPseudo: (s) => (texte(s), a(() => wasm.verifierPseudo(s))),
    cleUnicite: (s) => (texte(s), a(() => wasm.cleUnicite(s))),
    pseudoValide: (s) => (texte(s), a(() => wasm.pseudoValide(s))),
    pseudoNouveau: (s) => (texte(s), a(() => wasm.pseudoNouveau(s))),
    pseudoReserve: (s) => (texte(s), a(() => wasm.pseudoReserve(s))),
    pseudoSalonValide: (s) => (texte(s), a(() => wasm.pseudoSalonValide(s))),
    pseudoSansAccents: (s) => (texte(s), a(() => wasm.pseudoSansAccents(s))),
    pseudoReserveSalon: (s) => (texte(s), a(() => wasm.pseudoReserveSalon(s))),
    codeVerification: (c) => (octets(c), a(() => wasm.codeVerification(c))),
    jetonGestion: (s) => (octets(s), a(() => wasm.jetonGestion(s))),
    clePubliqueRole: (s) => (octets(s), a(() => wasm.clePubliqueRole(s))),
    etatEffacement: (e) => {
      objet(e);
      const regle = nombre(e.regle);
      const args = [instant(e.maintenantMs), e.vuParMoiMs === null ? undefined : instant(e.vuParMoiMs), booleen(e.effaceParServeur)] as const;
      const r = a(() => wasm.etatEffacement(regle, ...args));
      return r.etat === "rebours" ? { etat: "rebours", finMs: Number(r.finMs) } : r;
    },
    cleRetour: (graine) => (octets(graine), a(() => wasm.cleRetour(graine))),
    ouvrirDescription: (c, rD, blob) => (nombre(rD), octets(blob), cles(c).brut((h) => wasm.ouvrirDescription(h, rD, blob))),
    decoderCarnet: (c) => (octets(c), a(() => wasm.decoderCarnet(c))),
    ouvrirColis: (graine, cleRole, siege, n, colis) => {
      octets(graine);
      octets(cleRole);
      nombre(siege);
      nombre(n);
      octets(colis);
      return a(() => wasm.ouvrirColis(graine, cleRole, siege, n, colis));
    },
    Salon: {
      creer: (siege, nonceArrivee, c, createur, sGestion, nom) => {
        nombre(siege);
        octets(nonceArrivee);
        booleen(createur);
        if (sGestion !== undefined) octets(sGestion);
        if (nom !== undefined) texte(nom);
        return new Salon(
          cles(c).brut((h) => wasm.Salon.creer(siege, nonceArrivee, h, createur, sGestion, nom)),
          g,
        );
      },
      importer: (etat, c) => {
        octets(etat);
        return new Salon(
          cles(c).brut((h) => wasm.Salon.importer(etat, h)),
          g,
        );
      },
    },
  };
}

/** Le moteur courant (une génération) ; refait après une panique. */
let courant: { g: number; m: SalonEngine } | undefined;

async function load(): Promise<void> {
  const m = await WebAssembly.compile(await salonWasmBytes());
  await init({ module_or_path: m });
  module = m;
  wasm.setPanicHandler(panique);
}

let loading: Promise<void> | undefined;

/**
 * Interne au site : le module chargé (`loadSalonEngine`), sa génération (pour les poignées) et un
 * appel gardé (panique, génération passée). Pour contacts/moteur.ts seulement, qui se sert du
 * même module wasm sans rien charger de plus.
 */
export async function moduleSalon(): Promise<{ g: number; a: <T>(f: () => T) => T }> {
  await loadSalonEngine();
  const g = gen;
  return { g, a: (f) => appel(g, f) };
}

/**
 * Le module du salon, chargé une seule fois ; un échec (réseau) laisse réessayer au besoin
 * suivant. Après une panique, rend un moteur neuf (instance neuve, mémoire de l'ancienne déjà
 * effacée) ; l'ancien moteur et ses poignées lèvent `salon_casse`.
 */
export async function loadSalonEngine(): Promise<SalonEngine> {
  if (!loading) {
    loading = load();
    loading.catch(() => (loading = undefined));
  }
  await loading;
  if (broken) {
    // Mémoire de l'instance arrêtée mise à zéro avant de la quitter (déjà fait si l'arrêt est
    // passé par un appel gardé ; défensif sinon : panique signalée hors d'un appel).
    casser();
    wasm.__wbg_reset_state();
    broken = false;
    gen++;
    // Le gestionnaire est gardé par la colle Rust dans l'instance : à reposer dans la neuve.
    wasm.setPanicHandler(panique);
  }
  if (courant?.g !== gen) courant = { g: gen, m: moteur(gen) };
  return courant.m;
}
