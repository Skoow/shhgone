// Module WebAssembly de messagerie (crate shhdrop-salon-wasm, engine/salon-wasm), construit pour les
// essais seulement (scripts/build-engine.mjs --essais) : chargement, gardes des appels et des
// poignées, enveloppe des messages.
//
// Panique (un bogue : aucune entrée ne doit en provoquer) : sur wasm32, elle arrête l'instance sans
// exécuter aucun `Drop`. Le module est marqué cassé, sa mémoire mise à zéro aussitôt, et tout appel
// suivant (ce moteur, ses poignées) lève `salon_casse` ; un nouvel appel de `loadSalonEngine()` rend
// une instance neuve.
import { readFile } from "node:fs/promises";
import init, * as wasm from "./pkg/shhdrop_salon_wasm.js";
import type { Enveloppe } from "./pkg/shhdrop_salon_wasm.js";

export type { Message } from "./pkg/shhdrop_salon_wasm.js";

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

function octets(x: unknown): Uint8Array {
  if (!(x instanceof Uint8Array)) throw err("argument_invalide");
  return x;
}

// --- Poignées -----------------------------------------------------------------------------------

/**
 * Poignée du module : libérée une fois ; après une panique, `free` ne touche plus au module.
 * Exportée pour moteur.ts (même module wasm, mêmes gardes).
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

// --- Moteur -------------------------------------------------------------------------------------

export type SalonEngine = {
  encoder(e: Enveloppe): Uint8Array;
  decoder(octets: Uint8Array): Enveloppe;
  /** Clé d'unicité d'un pseudonyme vérifié ; c'est aussi le `p_canon` du compte (envoyé au serveur). */
  cleUnicite(s: string): string;
};

function moteur(g: number): SalonEngine {
  const a = <T>(f: () => T) => appel(g, f);
  return {
    encoder: (e) => a(() => wasm.encoder(e)),
    decoder: (b) => (octets(b), a(() => wasm.decoder(b))),
    cleUnicite: (s) => a(() => wasm.cleUnicite(s)),
  };
}

/** Le moteur courant (une génération) ; refait après une panique. */
let courant: { g: number; m: SalonEngine } | undefined;

async function load(): Promise<void> {
  const m = await WebAssembly.compile(await readFile(new URL("./pkg/shhdrop_salon_wasm_bg.wasm", import.meta.url)));
  await init({ module_or_path: m });
  module = m;
  wasm.setPanicHandler(panique);
}

let loading: Promise<void> | undefined;

/**
 * Le module chargé (`loadSalonEngine`), sa génération (pour les poignées) et un
 * appel gardé (panique, génération passée). Pour moteur.ts, qui se sert du
 * même module wasm sans rien charger de plus.
 */
export async function moduleSalon(): Promise<{ g: number; a: <T>(f: () => T) => T }> {
  await loadSalonEngine();
  const g = gen;
  return { g, a: (f) => appel(g, f) };
}

/**
 * Le module, chargé une seule fois. Après une panique, rend un moteur neuf (instance neuve, mémoire de l'ancienne déjà
 * effacée) ; l'ancien moteur et ses poignées lèvent `salon_casse`.
 */
export async function loadSalonEngine(): Promise<SalonEngine> {
  await (loading ??= load());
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
