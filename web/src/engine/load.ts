// Chargement du moteur WebAssembly (spec moteur §7), une seule fois, au premier besoin. Les octets
// viennent de ./source, remplacé au build par source.verified.ts (greffon shh-engine,
// vite.config.ts) : fichier lu avec son empreinte SHA-384. Tout échec de lecture est
// Error("reseau") et ne laisse aucun moteur : l'appel suivant recommence.
import init, * as wasm from "./pkg/shhdrop_wasm.js";
import { wasmBytes } from "./source";

/** Fonctions et classes du moteur (engine/wasm/src/lib.rs). */
export type Wasm = Omit<typeof wasm, "default" | "initSync">;

export type Engine = {
  wasm: Wasm;
  module: WebAssembly.Module;
};

async function load(): Promise<Engine> {
  const module = await WebAssembly.compile(await wasmBytes());
  await init({ module_or_path: module });
  const { default: _init, initSync: _sync, ...exports } = wasm;
  return { wasm: exports, module };
}

/** Instance neuve du même module, après une panique (index.ts) : les objets de l'ancienne deviennent inutilisables. */
export function resetEngine(e: Engine): void {
  // Les secrets que l'instance arrêtée tenait ne
  // restent pas dans sa mémoire jusqu'au ramasse-miettes : elle est mise à zéro avant d'être
  // remplacée. Aucun appel n'y entre plus (index.ts : `broken`, objets périmés refusés).
  new Uint8Array(engineMemory(e).buffer).fill(0);
  e.wasm.__wbg_reset_state();
}

/** Mémoire de l'instance en cours (initSync rend l'instance déjà faite, sans en créer). */
export function engineMemory(e: Engine): WebAssembly.Memory {
  return wasm.initSync({ module: e.module }).memory;
}

let loading: Promise<Engine> | undefined;

/** Le moteur, chargé une seule fois ; un échec (réseau) laisse réessayer au besoin suivant. */
export function loadEngine(): Promise<Engine> {
  if (!loading) {
    loading = load();
    loading.catch(() => (loading = undefined));
  }
  return loading;
}
