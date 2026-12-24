// Clé de la liste de « Salons » gardée sur l'appareil (décision du propriétaire du 16 décembre : le
// verrou d'ouverture remplace l'effacement après 60 min). Base du compte sur un IndexedDB simulé.
import { describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { effacer, garder, rouvrir, type Contexte } from "./liste-gardee";
import { COMPTE_DB, effacer as effacerBase, lireListe, sauverGens } from "./persist";

const H = new Uint8Array(16).fill(0x11);
const H2 = new Uint8Array(16).fill(0x22);
const KL = new Uint8Array(32).map((_, i) => 0xa0 + i);

function banc() {
  const idb = fakeIndexedDB();
  const x: Contexte = { idb, h: H };
  return { idb, x };
}
/** Tous les octets « sur disque » de la base simulée. */
function octets(idb: ReturnType<typeof fakeIndexedDB>): Uint8Array[] {
  const r: Uint8Array[] = [];
  const walk = (v: unknown) => {
    if (v instanceof Uint8Array) r.push(v);
    else if (typeof v === "string") r.push(new TextEncoder().encode(v));
    else if (v && typeof v === "object" && !(v instanceof CryptoKey)) for (const y of Object.values(v)) walk(y);
  };
  for (const [, stores] of idb.raw()) for (const [, m] of stores) for (const [k, v] of m) (walk(k), walk(v));
  return r;
}
const contient = (hay: Uint8Array, needle: Uint8Array) => Buffer.from(hay).includes(Buffer.from(needle));
const cles = (idb: ReturnType<typeof fakeIndexedDB>) => [...(idb.raw().get(COMPTE_DB)?.values() ?? [])].flatMap((m) => [...m.keys()]);

describe("clé de la liste gardée sur l'appareil", () => {
  it("jamais K_L en clair sur disque : octets bruts relus", async () => {
    const b = banc();
    await garder(b.x, KL);
    const tout = octets(b.idb);
    expect(tout.length).toBeGreaterThan(0);
    for (const o of tout) expect(contient(o, KL)).toBe(false);
    const texte = new TextEncoder().encode(Buffer.from(KL).toString("base64url"));
    for (const o of tout) expect(contient(o, texte)).toBe(false);
    expect(await lireListe(b.idb, H)).toEqual(KL);
  });

  it("liste_rouverte_sans_limite_de_temps : rouverte des jours plus tard, quelle que soit l'heure", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 16) });
    try {
      const b = banc();
      await garder(b.x, KL);
      vi.setSystemTime(Date.UTC(2027, 2, 1));
      expect(await rouvrir(b.x)).toEqual(KL);
      expect(await rouvrir(b.x)).toEqual(KL);
    } finally {
      vi.useRealTimers();
    }
  });

  it("enregistrements retirés (« activite » : 60 min ; « parcours » : D42-148) : effacés au chargement", async () => {
    const b = banc();
    await garder(b.x, KL);
    const m = [...b.idb.raw().get(COMPTE_DB)!.values()].find((s) => s.has("liste"))!;
    for (const id of ["activite", "parcours"]) m.set(id, structuredClone(m.get("liste")));
    expect(cles(b.idb)).toEqual(expect.arrayContaining(["activite", "parcours"]));
    expect(await rouvrir(b.x)).toEqual(KL);
    expect(cles(b.idb)).not.toContain("activite");
    expect(cles(b.idb)).not.toContain("parcours");
  });

  it("autre compte sur l'appareil : rien ne se rouvre", async () => {
    const b = banc();
    await garder(b.x, KL);
    expect(await rouvrir({ idb: b.idb, h: H2 })).toBeNull();
  });

  it("« Se déconnecter » (base entière effacée), ou clé effacée : plus rien à rouvrir ; rien n'est créé sans base", async () => {
    const b = banc();
    await garder(b.x, KL);
    await effacerBase(b.idb);
    expect(await rouvrir(b.x)).toBeNull();
    expect(b.idb.raw().has(COMPTE_DB)).toBe(false);
    await garder(b.x, KL);
    await sauverGens(b.idb, H, { genProfil: 1, genPrive: 1 });
    await effacer(b.idb);
    expect(await rouvrir(b.x)).toBeNull();
    expect(cles(b.idb)).toContain("gens");
  });
});
