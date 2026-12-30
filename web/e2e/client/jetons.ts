// Jetons anonymes (Privacy Pass, crate shhdrop-jetons-wasm), construits pour les essais seulement
// (scripts/build-engine.mjs --essais).
import { readFile } from "node:fs/promises";
import init, * as wasm from "./pkg/shhdrop_jetons_wasm.js";

let pret: Promise<unknown> | undefined;
const charger = () => (pret ??= readFile(new URL("./pkg/shhdrop_jetons_wasm_bg.wasm", import.meta.url)).then((b) => init({ module_or_path: b })));

/**
 * Demande d'un jeton Privacy Pass (RFC 9578 type 2) pour la clé publique SPKI du jour : requête
 * (259 octets) et état SECRET (288 octets) à garder jusqu'à la réponse, puis à mettre à zéro.
 */
export async function jetonPreparer(spki: Uint8Array<ArrayBuffer>, emetteur: string): Promise<{ requete: Uint8Array<ArrayBuffer>; etat: Uint8Array<ArrayBuffer> }> {
  await charger();
  return wasm.jetonPreparer(spki, emetteur) as { requete: Uint8Array<ArrayBuffer>; etat: Uint8Array<ArrayBuffer> };
}

/** Jeton final (354 octets), vérifié (« jeton_invalide » sinon). */
export async function jetonFinaliser(spki: Uint8Array<ArrayBuffer>, emetteur: string, etat: Uint8Array<ArrayBuffer>, reponse: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  await charger();
  return wasm.jetonFinaliser(spki, emetteur, etat, reponse) as Uint8Array<ArrayBuffer>;
}
