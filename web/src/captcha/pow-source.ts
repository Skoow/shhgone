// Worker de la preuve de travail : essais et développement. Les builds remplacent ce module
// (greffon shh-pow, vite.config.ts) par pow-source.verified.ts (script lu avec son empreinte
// SHA-384, Worker depuis un Blob) ; le build s'arrête si ce module y entre.
import { scriptUrl } from "../app/trusted";
import powWorkerUrl from "./pow.worker.ts?worker&url";

export async function startPowWorker(): Promise<Worker> {
  return new Worker(scriptUrl(powWorkerUrl), { type: "module" });
}
