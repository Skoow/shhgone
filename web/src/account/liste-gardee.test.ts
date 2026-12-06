// Clé de la liste de « Salons » gardée 60 min (décision du propriétaire du 6 décembre, « Garder
// 60 min », et ses précisions : fenêtre glissante, heure du serveur, horloge de l'appareil sans
// effet). Base du compte sur un IndexedDB simulé ; l'heure du serveur est donnée par le
// test (en vrai : en-tête `Date` des réponses du compte, account/api.ts `heureServeur`).
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { INACTIVITE_MS } from "../app/activite";
import { TOLERANCE_MS, decider, fermer, garder, noterActivite, rouvrir, type Contexte } from "./liste-gardee";
import { effacer as effacerBase, lireActivite, lireListe, sauverActivite } from "./persist";
import * as A from "./api";

const H = new Uint8Array(16).fill(0x11);
const H2 = new Uint8Array(16).fill(0x22);
const KL = new Uint8Array(32).map((_, i) => 0xa0 + i);
const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 6, 11, 30); // heure du serveur à la confirmation

function banc(h: Uint8Array = H) {
  const idb = fakeIndexedDB();
  let serveur: number | null = T0;
  const x: Contexte = { idb, h, serveur: () => serveur };
  return { idb, x, regler: (t: number | null) => void (serveur = t), autre: (h2: Uint8Array): Contexte => ({ idb, h: h2, serveur: () => serveur }) };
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("décision sur l'heure du serveur", () => {
  it("ouverte avant 60 min, fermée à 60 min pile et au-delà ; heure inconnue ou en retard : fermée", () => {
    expect(decider(T0, T0)).toBe("ouvrir");
    expect(decider(T0, T0 + 59 * MIN + 59_999)).toBe("ouvrir");
    expect(decider(T0, T0 + INACTIVITE_MS)).toBe("effacer");
    expect(decider(T0, T0 + 3 * INACTIVITE_MS)).toBe("effacer");
    expect(decider(T0, null)).toBe("effacer");
    expect(decider(null, T0)).toBe("effacer");
    // En-tête Date à la seconde : un écart d'une seconde est toléré, pas plus.
    expect(decider(T0, T0 - TOLERANCE_MS)).toBe("ouvrir");
    expect(decider(T0, T0 - TOLERANCE_MS - 1)).toBe("effacer");
  });
});

describe("clé de la liste gardée 60 min", () => {
  it("jamais K_L en clair sur disque : octets bruts relus", async () => {
    const b = banc();
    await garder(b.x, KL);
    const tout = octets(b.idb);
    expect(tout.length).toBeGreaterThan(0);
    for (const o of tout) expect(contient(o, KL)).toBe(false);
    // Ni en base64url (JSON chiffré seulement).
    const texte = new TextEncoder().encode(Buffer.from(KL).toString("base64url"));
    for (const o of tout) expect(contient(o, texte)).toBe(false);
    expect(await lireListe(b.idb, H)).toEqual(KL);
  });

  it("rouverte à 45 min : le compteur repart ; encore ouverte 59 min après ce nouveau départ ; fermée 60 min après", async () => {
    const b = banc();
    await garder(b.x, KL);
    b.regler(T0 + 45 * MIN);
    expect(await rouvrir(b.x)).toEqual(KL);
    expect(await lireActivite(b.idb, H)).toBe(T0 + 45 * MIN);
    b.regler(T0 + 45 * MIN + 59 * MIN);
    expect(await rouvrir(b.x)).toEqual(KL);
    b.regler(T0 + 45 * MIN + 59 * MIN + 60 * MIN);
    expect(await rouvrir(b.x)).toBeNull();
    // Effacé : même avec une heure revenue dans la fenêtre, plus rien.
    b.regler(T0);
    expect(await rouvrir(b.x)).toBeNull();
    expect(await lireListe(b.idb, H)).toBeNull();
  });

  it("à 60 min pile : fermée et effacée", async () => {
    const b = banc();
    await garder(b.x, KL);
    b.regler(T0 + 60 * MIN);
    expect(await rouvrir(b.x)).toBeNull();
    expect(await lireListe(b.idb, H)).toBeNull();
    expect(await lireActivite(b.idb, H)).toBeNull();
  });

  it("une activité notée prolonge la fenêtre (heure du serveur)", async () => {
    const b = banc();
    await garder(b.x, KL);
    b.regler(T0 + 50 * MIN);
    await noterActivite(b.x);
    b.regler(T0 + 100 * MIN);
    expect(await rouvrir(b.x)).toEqual(KL);
  });

  it("hors ligne au chargement (aucune heure du serveur) : fermée et effacée", async () => {
    const b = banc();
    await garder(b.x, KL);
    b.regler(null);
    expect(await rouvrir(b.x)).toBeNull();
    expect(await lireListe(b.idb, H)).toBeNull();
  });

  it("heure du serveur antérieure à la dernière activité gardée : fermée et effacée", async () => {
    const b = banc();
    await garder(b.x, KL);
    b.regler(T0 - 10 * MIN);
    expect(await rouvrir(b.x)).toBeNull();
    expect(await lireListe(b.idb, H)).toBeNull();
  });

  it("horloge de l'appareil reculée ou avancée : sans effet, seule l'heure du serveur décide", async () => {
    for (const local of [0, T0 - 24 * 60 * MIN, T0 - 60 * MIN, T0 + 5 * MIN, T0 + 365 * 24 * 60 * MIN]) {
      vi.spyOn(Date, "now").mockReturnValue(local);
      vi.spyOn(performance, "now").mockReturnValue(local);
      const b = banc();
      await garder(b.x, KL);
      // Remise juste après la dernière activité alors que 61 min ont passé au serveur : fermée.
      b.regler(T0 + 61 * MIN);
      expect(await rouvrir(b.x)).toBeNull();
      const c = banc();
      await garder(c.x, KL);
      c.regler(T0 + 30 * MIN);
      expect(await rouvrir(c.x)).toEqual(KL);
      vi.restoreAllMocks();
    }
  });

  it("autre compte sur l'appareil : rien ne se rouvre, l'enregistrement part", async () => {
    const b = banc();
    await garder(b.x, KL);
    expect(await rouvrir(b.autre(H2))).toBeNull();
    expect(await lireListe(b.idb, H)).toBeNull();
  });

  it("« Se déconnecter » (base entière effacée) : plus rien à rouvrir", async () => {
    const b = banc();
    await garder(b.x, KL);
    await effacerBase(b.idb);
    expect(await rouvrir(b.x)).toBeNull();
  });

  it("fermeture par inactivité dans un onglet : effacée, sauf activité récente d'un autre onglet (gardée)", async () => {
    const b = banc();
    await garder(b.x, KL);
    // Un autre onglet a noté une activité il y a 10 min : l'enregistrement reste.
    b.regler(T0 + 70 * MIN);
    await sauverActivite(b.idb, H, T0 + 60 * MIN);
    await fermer(b.x);
    expect(await lireListe(b.idb, H)).toEqual(KL);
    // Plus aucune activité depuis 60 min : effacé.
    b.regler(T0 + 120 * MIN);
    await fermer(b.x);
    expect(await lireListe(b.idb, H)).toBeNull();
    expect(await lireActivite(b.idb, H)).toBeNull();
  });

  it("sans heure du serveur, rien n'est gardé", async () => {
    const b = banc();
    b.regler(null);
    await garder(b.x, KL);
    expect(await lireListe(b.idb, H)).toBeNull();
  });
});

describe("heure du serveur (en-tête Date) : fuseau et heure d'été sans effet", () => {
  const TZ = process.env.TZ;
  afterEach(() => {
    process.env.TZ = TZ;
    A._oublierHeureServeur();
  });
  async function heureVue(date: string, tz: string): Promise<number | null> {
    process.env.TZ = tz;
    let mono = 1_000;
    A._oublierHeureServeur(() => mono);
    const n: A.Net = { origin: "https://shh.test", fetch: (async () => new Response("{}", { status: 200, headers: { Date: date } })) as unknown as typeof fetch };
    await A.etat(n, "J".repeat(42) + "A").catch(() => undefined);
    return A.heureServeur();
  }

  it("même heure UTC quel que soit le fuseau de l'appareil", async () => {
    const d = "Sun, 25 Oct 2026 00:50:00 GMT";
    const vues = [];
    for (const tz of ["UTC", "Europe/Paris", "America/New_York", "Pacific/Kiritimati"]) vues.push(await heureVue(d, tz));
    expect(new Set(vues)).toEqual(new Set([Date.UTC(2026, 9, 25, 0, 50)]));
  });

  it("passage à l'heure d'hiver à Paris (25 octobre 2026) : 50 min réelles restent 50 min", async () => {
    process.env.TZ = "Europe/Paris";
    // 02:50 CEST puis 02:40 CET à l'horloge de Paris : 50 min réelles, pas -10 min.
    const avant = Date.UTC(2026, 9, 25, 0, 50);
    const apres = (await heureVue("Sun, 25 Oct 2026 01:40:00 GMT", "Europe/Paris"))!;
    expect(apres - avant).toBe(50 * MIN);
    expect(decider(avant, apres)).toBe("ouvrir");
    // Passage à l'heure d'été (29 mars 2026) : 70 min réelles ferment, même si l'horloge locale saute d'une heure.
    expect(decider(Date.UTC(2026, 2, 29, 0, 30), Date.UTC(2026, 2, 29, 1, 40))).toBe("effacer");
  });

  it("entre deux réponses, l'heure avance avec l'horloge monotone de la page, jamais avec celle de l'appareil", async () => {
    let mono = 5_000;
    A._oublierHeureServeur(() => mono);
    const n: A.Net = { origin: "https://shh.test", fetch: (async () => new Response("{}", { status: 200, headers: { Date: "Sun, 06 Dec 2026 11:30:00 GMT" } })) as unknown as typeof fetch };
    await A.etat(n, "J".repeat(42) + "A").catch(() => undefined);
    vi.spyOn(Date, "now").mockReturnValue(0);
    mono += 61 * MIN;
    expect(A.heureServeur()).toBe(T0 + 61 * MIN);
  });

  it("aucune réponse du compte dans la page : heure inconnue", () => {
    A._oublierHeureServeur();
    expect(A.heureServeur()).toBeNull();
  });
});
