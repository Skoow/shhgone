// Production (spec moteur §7) : le moteur est le fichier assets/engine-EMPREINTE.wasm, lu par
// fetch avec `integrity` (empreinte SHA-384 inscrite dans ce script par le greffon shh-engine) :
// le navigateur refuse des octets différents, et tout échec devient Error("reseau"), comme une
// coupure (aucun moteur partiel : load.ts ne garde rien). Pas d'import() dynamique (spec §28.3).
//
// Argon2id : un Worker NEUF par calcul, arrêté après (argon2.ts). new Worker(url) n'a pas de
// contrôle d'intégrité : son script (assets/engine-kdf-EMPREINTE.js) est lu une fois par fetch avec
// son empreinte, puis lancé depuis un Blob de notre origine (CSP : worker-src blob:) par
// la politique Trusted Types « shhdrop » (app/trusted.ts). Le Worker reçoit le module compilé
// des octets vérifiés ci-dessus : il ne lit aucun fichier.
import { integrity, piecesIntegrity, piecesSrc, src, workerIntegrity, workerSrc } from "virtual:shh-engine";
import { declarerScriptBlob, scriptUrl } from "../app/trusted";
import type { StartWorker } from "./argon2";

async function verified(url: string, sri: string): Promise<ArrayBuffer> {
  try {
    const res = await fetch(url, { integrity: sri, credentials: "same-origin", redirect: "error" });
    if (!res.ok) throw new Error("reseau");
    return await res.arrayBuffer();
  } catch {
    throw new Error("reseau");
  }
}

export function wasmBytes(): Promise<ArrayBuffer> {
  return verified(src, integrity);
}

// Adresses blob: des scripts vérifiés, gardées pour la page (scripts publics, sans secret).
const scripts = new Map<string, Promise<string>>();

function verifiedScript(url: string, sri: string): Promise<string> {
  let p = scripts.get(url);
  if (!p) {
    p = verified(url, sri).then((b) => declarerScriptBlob(URL.createObjectURL(new Blob([b], { type: "text/javascript" }))));
    scripts.set(url, p);
    p.catch(() => scripts.delete(url));
  }
  return p;
}

const workerScript = (): Promise<string> => verifiedScript(workerSrc, workerIntegrity);

/**
 * A9 : script du Worker lu et vérifié d'avance (au chargement du moteur : premier fichier,
 * arrivée sur la page d'ouverture), sans créer de Worker (toujours un Worker neuf par calcul).
 * Un échec est silencieux : startWorker relira le fichier.
 */
export function preloadWorker(): void {
  workerScript().catch(() => undefined);
}

export const startWorker: StartWorker = async () => new Worker(scriptUrl(await workerScript()));

/**
 * Worker de chiffrement des pièces du salon (salon/pieces.worker.ts, SM-1), un neuf par pièce :
 * script assets/engine-pieces-EMPREINTE.js lu avec son empreinte au premier envoi, puis lancé
 * depuis un Blob, comme celui d'Argon2id ; il reçoit le module compilé déjà vérifié.
 */
export const startPiecesWorker: StartWorker = async () => new Worker(scriptUrl(await verifiedScript(piecesSrc, piecesIntegrity)));
