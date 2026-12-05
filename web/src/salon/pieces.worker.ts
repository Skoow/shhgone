// Worker de chiffrement d'une pièce du salon (décision du propriétaire du 6 décembre, campagne
// d'essais, SM-1). Un Worker NEUF par pièce, arrêté par la page après la graine ou à l'abandon :
// sa mémoire (graine R, clés, clairs) est rendue avec lui. Il instancie le moteur des partages à
// partir du module compilé que lui donne la page (déjà vérifié par son empreinte), avec son
// propre fournisseur WebCrypto (AES-256-GCM et aléa de WebCrypto, disponibles dans un Worker) ;
// il ne lit aucun fichier et ne fait aucune requête : la page envoie les segments au serveur.
//
// Échange (scellement.ts) : « preparer » (fichier, nom, type) → « pret » (palier) ; puis
// « segment » s → segment entier chiffré (transféré, jamais copié) ; enfin « graine » → R
// (32 octets, SECRET, pour le message MLS `piece`, transférée à la page qui l'efface après usage).
import { contentKeys, elementSealer, initSync, newSeed, sealFinal, seedBytes, type JsContentKeys, type JsElementSealer, type JsSeed } from "../engine/pkg/shhdrop_wasm.js";
import { createProvider } from "../engine/provider";
import { assembler, codeErreur, type Demande, type Fin, type Plage, type Reponse } from "./scellement";

type Etat = { seed: JsSeed; keys: JsContentKeys; el: JsElementSealer; blob: Blob; fin: Fin; plages: Plage[] };
let etat: Etat | null = null;

export function oublier(): void {
  if (!etat) return;
  for (const x of [etat.el, etat.keys, etat.seed]) {
    try {
      x.free();
    } catch {
      // instance arrêtée : rien à oublier
    }
  }
  etat = null;
}

/** Chiffre la plage j : octets du fichier lus, chiffrés par le moteur, puis effacés. */
async function chiffrer(e: Etat, j: number): Promise<Uint8Array> {
  const [lo, hi] = e.el.range(j);
  const part = new Uint8Array(await e.blob.slice(lo, hi).arrayBuffer());
  try {
    if (part.length !== hi - lo) throw new Error("lecture_incomplete");
    return await e.el.piece(j, part);
  } finally {
    part.fill(0);
  }
}

export async function traiter(d: Demande): Promise<{ r: Reponse; transfert: Transferable[] }> {
  try {
    if (d.t === "preparer") {
      if (etat) throw new Error("deja_prepare");
      initSync({ module: d.module });
      const provider = createProvider();
      const seed = newSeed(provider);
      let keys: JsContentKeys | undefined;
      let el: JsElementSealer | undefined;
      try {
        keys = await contentKeys(seed);
        el = await elementSealer(provider, d.blob.size, 0, 0);
        const fin = await sealFinal([{ kind: "file", name: d.nom, mime: d.mime, size: d.blob.size, first: 0, sealer: el.id }], keys, undefined, undefined, undefined, 0, false);
        etat = { seed, keys, el, blob: d.blob, fin, plages: el.pieces() };
        return { r: { t: "pret", bucket: fin.bucket }, transfert: [] };
      } catch (e) {
        for (const x of [el, keys, seed]) x?.free();
        throw e;
      }
    }
    if (!etat) throw new Error("pas_prepare");
    const e = etat;
    if (d.t === "segment") {
      const buf = await assembler(d.s, e.fin, e.plages, (j) => chiffrer(e, j));
      return { r: { t: "segment", s: d.s, buf }, transfert: [buf.buffer] };
    }
    const r = seedBytes(e.seed) as Uint8Array<ArrayBuffer>;
    oublier();
    return { r: { t: "graine", r }, transfert: [r.buffer] };
  } catch (e) {
    oublier();
    return { r: { t: "erreur", code: codeErreur(e) }, transfert: [] };
  }
}

type Scope = { onmessage: ((e: MessageEvent<Demande>) => void) | null; postMessage(m: Reponse, t?: Transferable[]): void };
const g = globalThis as unknown as Partial<Scope> & { WorkerGlobalScope?: unknown };
if (g.WorkerGlobalScope !== undefined) {
  // Une demande à la fois, dans l'ordre d'arrivée (la page peut demander le segment suivant
  // pendant qu'elle envoie celui-ci).
  let file: Promise<void> = Promise.resolve();
  g.onmessage = (m) => {
    file = file.then(async () => {
      const { r, transfert } = await traiter(m.data);
      g.postMessage!(r, transfert);
    });
  };
}
