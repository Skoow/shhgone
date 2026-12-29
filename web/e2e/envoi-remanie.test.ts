// Liste remaniée pendant l'envoi (spec §41.14, retrait d'un élément) : vrai binaire Go, ajouts,
// retraits, remplacements et relances tirés au hasard (graines fixes) pendant que les envois
// partent, traînent ou échouent ; puis finalisation, relecture et comparaison octet pour octet de
// ce qui reste (un effacement qui toucherait un morceau gardé, ou un trou, s’y verrait).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openShare } from "../src/transfer/client";
import { createDraft } from "../src/transfer/draft";
import { solveAltcha } from "./altcha";
import { startServer, type TestServer } from "./server";

const PW = "Kq7!mP2#x?a";
const KIO = 1024;
const TAILLES = [0, 1, 700, 60 * KIO, 65 * KIO, 900 * KIO, 3900 * KIO, 4096 * KIO, 4500 * KIO, 9000 * KIO];

/** mulberry32 : suite reproductible. */
function hasard(graine: number) {
  let a = graine;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const octets = (n: number, k: number) => {
  const u = new Uint8Array(n);
  for (let i = 0, x = k * 2654435761; i < n; i++) u[i] = (x = (x * 1103515245 + 12345) >>> 0) >>> 16;
  return u;
};

describe("liste remaniée pendant l'envoi, vrai serveur", () => {
  let srv: TestServer;
  beforeAll(async () => {
    srv = await startServer();
  });
  afterAll(() => srv.dispose());

  /** `etat.bloque` : tant que vrai, aucun envoi n'arrive (réseau très lent). */
  function essai(graine: number) {
    const h = hasard(graine);
    const etat = { bloque: false, lent: 40, coupe: 0.1 };
    const vus: string[] = [];
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      const url = new URL(String(u instanceof Request ? u.url : u));
      if (i?.method === "PUT") {
        const fin = Date.now() + h() * etat.lent;
        while (etat.bloque || Date.now() < fin) {
          if (i.signal?.aborted) throw new DOMException("x", "AbortError");
          await pause(5);
        }
        if (h() < etat.coupe) throw new TypeError("coupure");
      }
      const r = await globalThis.fetch(u, i);
      vus.push(`${i?.method ?? "GET"} ${url.pathname} ${r.status}`);
      if (i?.method === "PUT" && h() < etat.coupe / 2) throw new TypeError("réponse perdue");
      return r;
    }) as typeof globalThis.fetch;
    const d = createDraft(srv.origin, { fetch, retryDelayMs: 5, solveCaptcha: solveAltcha, auto: true });
    const finir = async (liste: { id: string; data: Blob }[]) => {
      const r = await d.finalize(
        liste.map((x) => ({ id: x.id, item: { kind: "file" as const, name: `${x.id}.bin`, mime: "application/octet-stream", data: x.data } })),
        { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha: solveAltcha },
      );
      const o = await openShare(r.link, PW, srv.origin);
      expect(o.manifest.items.map((x) => x.name)).toEqual(liste.map((x) => `${x.id}.bin`));
      for (const [i, x] of liste.entries()) {
        const lu = Buffer.from(await o.item(i));
        expect(lu.equals(Buffer.from(await x.data.arrayBuffer())), `graine ${graine}, ${x.id}`).toBe(true);
      }
      await o.done();
      await d.abandon();
    };
    return { h, etat, d, vus, finir };
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8])("graine %i : ce qui reste se relit octet pour octet", async (graine) => {
    const { h, etat, d, vus, finir } = essai(graine);
    let liste: { id: string; data: Blob }[] = [];
    let n = 0;
    const neuf = () => new Blob([octets(TAILLES[Math.floor(h() * TAILLES.length)]!, graine * 1000 + n)]);
    for (let k = 0; k < 60; k++) {
      const x = h();
      if (x < 0.45 || liste.length === 0) liste = [...liste, { id: `f${++n}`, data: neuf() }];
      else {
        const i = Math.floor(h() * liste.length);
        if (x < 0.75) liste = liste.filter((_, j) => j !== i);
        else if (x < 0.95) liste = liste.map((e, j) => (j === i ? (n++, { id: e.id, data: neuf() }) : e));
        else for (const e of liste) d.retry(e.id);
      }
      d.sync(liste);
      // Le réseau se fige par moments : des envois retirés ne sont jamais arrivés.
      if (h() < (etat.bloque ? 0.08 : 0.25)) etat.bloque = !etat.bloque;
      await pause(h() * 120);
    }
    if (liste.length === 0) d.sync((liste = [{ id: "seul", data: neuf() }]));
    etat.bloque = false;
    etat.coupe = 0;
    await finir(liste);
    expect(vus.filter((v) => / (4\d\d)$/.test(v)), vus.join("\n")).toEqual([]);
  });

  it("photos retirées avant d'être arrivées, l'une après l'autre : la suivante part et se relit", async () => {
    const { etat, d, vus, finir } = essai(99);
    etat.coupe = 0;
    etat.bloque = true;
    for (let k = 0; k < 14; k++) {
      d.sync([{ id: `p${k}`, data: new Blob([octets(3900 * KIO, k)]) }]);
      const fin = Date.now() + 15_000;
      while (d.status(`p${k}`)?.phase !== "envoi" && Date.now() < fin) await pause(10);
      expect(d.status(`p${k}`)?.phase, vus.join("\n")).toBe("envoi");
      d.sync([]);
      await pause(20);
    }
    etat.bloque = false;
    const liste = [{ id: "ok", data: new Blob([octets(3900 * KIO, 77)]) }];
    d.sync(liste);
    await finir(liste);
  });
});
