// Chiffrement des pièces du salon dans un Worker (décision du propriétaire du 6 décembre,
// campagne d'essais, SM-1) et attente des refus passagers à l'envoi (SM-3, SM-4, SM-6). Le
// Worker est simulé dans le processus : `traiter` (pieces.worker.ts) reçoit les mêmes demandes que
// dans un vrai Worker ; la pièce envoyée ainsi est relue octet pour octet par la page.
import { afterEach, describe, expect, it } from "vitest";
import { SalonError, type Net } from "./api";
import { attenteAvantReprise, creerPatiemment, envoyerPiece, lirePiece, PAUSE_MAX_MS, SANS_WORKER, scellerDansUnWorker, type PhaseEnvoi } from "./pieces";
import { oublier, traiter } from "./pieces.worker";
import { assembler, codeErreur, type Demande, type Reponse } from "./scellement";
import { loadEngine } from "../engine/load";

const JETON = "J".repeat(43);

afterEach(() => oublier());

function fauxServeur(refus: Response[] = []) {
  const segs = new Map<number, Uint8Array>();
  let bucket = 0;
  const vus: string[] = [];
  const n: Net = {
    origin: "https://x.test",
    fetch: async (url, init) => {
      const u = new URL(String(url));
      const m = /\/segments\/(\d+)$/.exec(u.pathname);
      vus.push(`${init?.method} ${u.pathname}`);
      if (u.pathname.endsWith("/attachments") && init?.method === "POST") {
        const r = refus.shift();
        if (r) return r;
        bucket = JSON.parse(String(init.body)).bucket;
        return new Response(JSON.stringify({ piece: "AAAAAAAAAAAAAAAAAAAAAA", upload_token: "jeton-d-envoi-signe-xyz" }), { status: 201 });
      }
      if (m && init?.method === "PUT") {
        const s = Number(m[1]);
        const b = new Uint8Array(init.body as Uint8Array);
        const attendu = Math.min(64, bucket - 64 * s) * 65552 + (s === 0 ? 48 : 0);
        if (b.length !== attendu) return new Response(JSON.stringify({ error: "bad_request" }), { status: 400 });
        segs.set(s, b);
        return new Response(null, { status: 204 });
      }
      if (u.pathname.endsWith("/finalize")) return new Response("{}", { status: 200 });
      if (m) return new Response(segs.get(Number(m[1]))!.slice(), { status: 200 });
      return new Response("{}", { status: 404 });
    },
  };
  return { n, vus };
}

/** Faux Worker : chaque demande passe par `traiter`, une à la fois, comme dans pieces.worker.ts. */
class FauxWorker {
  onmessage: ((m: MessageEvent<Reponse>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  arrete = false;
  demandes: string[] = [];
  private file: Promise<void> = Promise.resolve();
  constructor(private readonly casser?: (d: Demande) => Reponse | null) {}
  postMessage(d: Demande): void {
    this.demandes.push(d.t);
    this.file = this.file.then(async () => {
      const force = this.casser?.(d);
      const r = force ?? (await traiter(d)).r;
      if (!this.arrete) this.onmessage?.({ data: r } as MessageEvent<Reponse>);
    });
  }
  terminate(): void {
    this.arrete = true;
    oublier();
  }
}

async function avecWorker(casser?: (d: Demande) => Reponse | null) {
  const { module } = await loadEngine();
  const w = new FauxWorker(casser);
  const sceller = (b: Blob, nom: string, mime: string) => scellerDansUnWorker(async () => w as unknown as Worker, module, b, nom, mime);
  return { w, sceller, module };
}

describe("chiffrement d'une pièce dans un Worker (SM-1)", () => {
  for (const taille of [0, 70_000, 64 * 65536 + 10]) {
    it(`${taille} octets : segments chiffrés par le Worker, graine rendue, Worker arrêté ; relue octet pour octet`, async () => {
      const f = fauxServeur();
      const { w, sceller } = await avecWorker();
      const data = new Uint8Array(taille);
      for (let i = 0; i < data.length; i += 65536) crypto.getRandomValues(data.subarray(i, Math.min(data.length, i + 65536)));
      const phases: PhaseEnvoi["k"][] = [];
      const ref = await envoyerPiece(f.n, JETON, new Blob([data]), { nom: "a.bin", mime: "application/octet-stream", vocal: false, sceller, phase: (p) => phases.push(p.k) });
      expect(ref.r.length).toBe(32);
      expect(w.demandes[0]).toBe("preparer");
      expect(w.demandes.at(-1)).toBe("graine");
      expect(w.arrete).toBe(true);
      expect(phases).toEqual(["chiffrement", "envoi"]);
      const lu = new Uint8Array(await (await lirePiece(f.n, JETON, ref)).arrayBuffer());
      expect(lu).toEqual(data);
    }, 60_000);
  }

  it("Worker impossible à créer : SANS_WORKER (repli dans la page)", async () => {
    const { module } = await loadEngine();
    await expect(scellerDansUnWorker(async () => Promise.reject(new Error("csp")), module, new Blob([]), "a", "text/plain")).rejects.toThrow(SANS_WORKER);
  });

  it("erreur du Worker en cours d'envoi : la pièce échoue (chiffrement_echec), Worker arrêté, rien finalisé", async () => {
    const f = fauxServeur();
    const { w, sceller } = await avecWorker((d) => (d.t === "segment" && d.s === 1 ? { t: "erreur", code: "chiffrement_echec" } : null));
    await expect(envoyerPiece(f.n, JETON, new Blob([new Uint8Array(64 * 65536 + 10)]), { nom: "a", mime: "text/plain", vocal: false, sceller })).rejects.toThrow("chiffrement_echec");
    expect(w.arrete).toBe(true);
    expect(f.vus.some((v) => v.endsWith("/finalize"))).toBe(false);
  });

  it("« Annuler » pendant l'envoi : AbortError, Worker arrêté tout de suite", async () => {
    const ac = new AbortController();
    const f = fauxServeur();
    const fetch0 = f.n.fetch;
    f.n.fetch = async (url, init) => {
      if (String(url).endsWith("/segments/0")) ac.abort();
      return fetch0(url, init);
    };
    const { w, sceller } = await avecWorker();
    await expect(envoyerPiece(f.n, JETON, new Blob([new Uint8Array(64 * 65536 + 10)]), { nom: "a", mime: "text/plain", vocal: false, sceller, signal: ac.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(w.arrete).toBe(true);
    expect(f.vus.some((v) => v.endsWith("/finalize"))).toBe(false);
  });

  it("Worker : segment ou graine avant « preparer » refusés ; second « preparer » refusé ; refus du moteur gardés, le reste devient chiffrement_echec", async () => {
    expect((await traiter({ t: "segment", s: 0 })).r).toEqual({ t: "erreur", code: "chiffrement_echec" });
    expect((await traiter({ t: "graine" })).r).toEqual({ t: "erreur", code: "chiffrement_echec" });
    const { module } = await loadEngine();
    const d: Demande = { t: "preparer", module, blob: new Blob([new Uint8Array(10)]), nom: "a", mime: "text/plain" };
    expect((await traiter(d)).r).toMatchObject({ t: "pret" });
    expect((await traiter(d)).r).toEqual({ t: "erreur", code: "chiffrement_echec" });
    expect(codeErreur(new Error("trop_gros"))).toBe("trop_gros");
    expect(codeErreur(new Error("autre"))).toBe("chiffrement_echec");
    expect(codeErreur("x")).toBe("chiffrement_echec");
  });

  it("assembler : numéro de segment hors du paquet refusé", async () => {
    const fin = { bucket: 1, header: new Uint8Array(48), tail: new Uint8Array(65552) };
    await expect(assembler(1, fin, [], async () => new Uint8Array())).rejects.toThrow("segment_invalide");
    await expect(assembler(-1, fin, [], async () => new Uint8Array())).rejects.toThrow("segment_invalide");
  });
});

describe("refus passagers à l'envoi (SM-3, SM-4, SM-6)", () => {
  it("attenteAvantReprise : coupure et 5xx selon les reprises ; 429 limit au plus PAUSE_MAX_MS ; quota, budget et 4xx remontent", () => {
    expect(attenteAvantReprise(new Error("reseau"), 0)).toBe(1000);
    expect(attenteAvantReprise(new SalonError(503, "x"), 99)).toBe(30000);
    expect(attenteAvantReprise(new SalonError(429, "limit", undefined, 42), 0)).toBe(42000);
    expect(attenteAvantReprise(new SalonError(429, "limit"), 0)).toBe(1000);
    expect(attenteAvantReprise(new SalonError(429, "limit", undefined, PAUSE_MAX_MS / 1000 + 1), 0)).toBeNull();
    expect(attenteAvantReprise(new SalonError(429, "quota", undefined, 60), 0)).toBeNull();
    expect(attenteAvantReprise(new SalonError(409, "budget", undefined, undefined, 10), 0)).toBeNull();
    expect(attenteAvantReprise(new Error("autre"), 0)).toBeNull();
  });

  it("création refusée en 429 limit puis acceptée : attente du délai donné, compte à rebours annoncé", async () => {
    const f = fauxServeur([new Response(JSON.stringify({ error: "limit", retry_after_s: 7 }), { status: 429, headers: { "Retry-After": "7" } })]);
    const attentes: number[] = [];
    const pauses: number[] = [];
    const r = await creerPatiemment(f.n, JETON, 1, false, { attendre: async (ms) => void attentes.push(ms), pause: (t) => pauses.push(t) });
    expect(r.envoi).toBe("jeton-d-envoi-signe-xyz");
    expect(attentes).toEqual([7000]);
    expect(pauses).toHaveLength(1);
  });

  it("création refusée en 429 quota (volume du jour) : aucune attente, le refus remonte", async () => {
    const f = fauxServeur([new Response(JSON.stringify({ error: "quota" }), { status: 429, headers: { "Retry-After": "3600" } })]);
    const attentes: number[] = [];
    await expect(creerPatiemment(f.n, JETON, 1, false, { attendre: async (ms) => void attentes.push(ms) })).rejects.toMatchObject({ status: 429, code: "quota" });
    expect(attentes).toEqual([]);
  });

  it("annulée pendant l'attente : AbortError avant la création suivante", async () => {
    const ac = new AbortController();
    const f = fauxServeur([new Response(JSON.stringify({ error: "limit", retry_after_s: 5 }), { status: 429 })]);
    await expect(creerPatiemment(f.n, JETON, 1, false, { attendre: async () => ac.abort(), signal: ac.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(f.vus.filter((v) => v.startsWith("POST")).length).toBe(1);
  });
});
