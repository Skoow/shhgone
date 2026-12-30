/// <reference lib="webworker" />
// Worker de la preuve de travail (UI §9.4.2) : ne calcule que des SHA-256 sur le défi public.
// Message reçu : le défi ; message rendu : { number, took } ou { number: null }.
import { parseChallenge, search } from "./search";

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (e: MessageEvent<unknown>) => {
  const t0 = performance.now();
  try {
    const c = parseChallenge(e.data);
    const number = await search(c, crypto.subtle);
    scope.postMessage({ number, took: Math.round(performance.now() - t0) });
  } catch {
    scope.postMessage({ number: null, took: 0 });
  }
};
