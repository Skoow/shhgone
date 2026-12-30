// Production (spec moteur §7) : le moteur est le fichier assets/engine-EMPREINTE.wasm, lu par
// fetch avec `integrity` (empreinte SHA-384 inscrite dans ce script par le greffon shh-engine) :
// le navigateur refuse des octets différents, et tout échec devient Error("reseau"), comme une
// coupure (aucun moteur partiel : load.ts ne garde rien).
import { integrity, src } from "virtual:shh-engine";

export async function wasmBytes(): Promise<ArrayBuffer> {
  try {
    const res = await fetch(src, { integrity, credentials: "same-origin", redirect: "error" });
    if (!res.ok) throw new Error("reseau");
    return await res.arrayBuffer();
  } catch {
    throw new Error("reseau");
  }
}
