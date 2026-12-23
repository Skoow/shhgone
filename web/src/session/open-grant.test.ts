import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { CONFIE_KEY, CONFIE_MS, INACTIVITY_MS, OPEN_GRANT_KEY, clearOpenGrant, confierLienPartage, lireLienConfieAuChargement, oublierLienConfie, prendreLienConfie, reprendreLienPartage, loadOpenGrant, saveOpenGrant, startInactivityGuard, watchOpenGrant } from "./open-grant";

// sessionStorage minimal (environnement node).
class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  clear() {
    this.m.clear();
  }
}

const LINK = "A".repeat(43);
const GRANT = "G".repeat(54);
let ss: MemStorage;

beforeEach(() => {
  ss = new MemStorage();
  vi.stubGlobal("sessionStorage", ss);
});
afterEach(() => vi.unstubAllGlobals());

describe("open-grant (spec §41.4)", () => {
  it("écrit exactement { v, link, grant, last } sous shh.og, et le relit", () => {
    saveOpenGrant({ v: 1, link: LINK, grant: GRANT, last: 5, password: "secret" } as never);
    expect([...ss.m.keys()]).toEqual([OPEN_GRANT_KEY]);
    expect(JSON.parse(ss.getItem(OPEN_GRANT_KEY)!)).toEqual({ v: 1, link: LINK, grant: GRANT, last: 5 });
    expect(ss.getItem(OPEN_GRANT_KEY)).not.toContain("secret");
    expect(loadOpenGrant()).toEqual({ v: 1, link: LINK, grant: GRANT, last: 5 });
    clearOpenGrant();
    expect(loadOpenGrant()).toBeNull();
  });

  it("partage sans mot de passe (D42-28) : la marque « l » est gardée devant la clé ; toute autre lettre refusée", () => {
    saveOpenGrant({ v: 1, link: "l" + LINK, grant: GRANT, last: 5 });
    expect(loadOpenGrant()).toEqual({ v: 1, link: "l" + LINK, grant: GRANT, last: 5 });
    clearOpenGrant();
    for (const bad of ["m" + LINK, "L" + LINK, "ll" + LINK, "l" + LINK + "A"]) {
      saveOpenGrant({ v: 1, link: bad, grant: GRANT, last: 5 });
      expect(ss.length, bad).toBe(0);
    }
  });

  it("forme inattendue : rien d'écrit, ou entrée effacée à la lecture", () => {
    saveOpenGrant({ v: 1, link: LINK + "A", grant: GRANT, last: 5 });
    saveOpenGrant({ v: 1, link: LINK, grant: "x", last: 5 });
    expect(ss.length).toBe(0);
    for (const bad of ["{", "null", JSON.stringify({ v: 2, link: LINK, grant: GRANT, last: 1 }), JSON.stringify({ v: 1, link: LINK, grant: GRANT, last: 1, pw: "x" })]) {
      ss.setItem(OPEN_GRANT_KEY, bad);
      expect(loadOpenGrant(), bad).toBeNull();
      expect(ss.length).toBe(0);
    }
  });

  it("stockage refusé : aucune exception", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    });
    expect(() => saveOpenGrant({ v: 1, link: LINK, grant: GRANT, last: 1 })).not.toThrow();
    expect(loadOpenGrant()).toBeNull();
    expect(() => clearOpenGrant()).not.toThrow();
  });

  it("garde d'inactivité : 30 min sans activité → effacée, une fois ; l'activité repousse", () => {
    let t = 0;
    let tick: () => void = () => undefined;
    const every = (_ms: number, f: () => void) => ((tick = f), () => void (tick = () => undefined));
    const expire = vi.fn();
    saveOpenGrant({ v: 1, link: LINK, grant: GRANT, last: 0 });
    const g = startInactivityGuard(() => t, expire, every);
    t = INACTIVITY_MS - 1;
    tick();
    g.touch();
    t += INACTIVITY_MS - 1;
    tick();
    expect(loadOpenGrant()).not.toBeNull();
    t += 1;
    tick();
    expect(loadOpenGrant()).toBeNull();
    expect(expire).toHaveBeenCalledTimes(1);
    expect(g.stopped).toBe(true);
    g.touch();
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("une activité après 30 min d'absence ne sauve pas l'entrée", () => {
    let t = 0;
    const expire = vi.fn();
    saveOpenGrant({ v: 1, link: LINK, grant: GRANT, last: 0 });
    const g = startInactivityGuard(() => t, expire, () => () => undefined);
    t = INACTIVITY_MS;
    g.touch();
    expect(loadOpenGrant()).toBeNull();
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("le type de l'entrée n'a ni mot de passe, ni R, ni clé de contenu (source)", () => {
    const src = readFileSync(new URL("./open-grant.ts", import.meta.url), "utf8");
    const type = /export type OpenGrantEntry = \{([^}]*)\}/.exec(src)![1]!;
    expect(type.replace(/\/\*.*?\*\//g, "").match(/\b\w+(?=\s*:)/g)).toEqual(["v", "link", "grant", "last"]);
    expect(src).not.toMatch(/password|kContenu|\bR\b\s*:/);
  });

  // Décision du propriétaire du 6 décembre (campagne d'essais, n° 21) : lien confié par « Partages ».
  it("lien confié : « #K » ou « #lK » seulement, repris UNE fois, valable 30 s ; mot de passe ou autre forme refusés", () => {
    expect(confierLienPartage("#" + LINK, 1000)).toBe(true);
    expect([...ss.m.keys()]).toEqual([CONFIE_KEY]);
    expect(JSON.parse(ss.getItem(CONFIE_KEY)!)).toEqual({ v: 1, link: LINK, t: 1000 });
    expect(reprendreLienPartage(1000 + CONFIE_MS)).toBe("#" + LINK);
    expect(ss.length).toBe(0);
    expect(reprendreLienPartage(1000)).toBeNull();
    expect(confierLienPartage("#l" + LINK, 0)).toBe(true);
    expect(reprendreLienPartage(CONFIE_MS + 1)).toBeNull(); // trop vieux : effacé quand même
    expect(ss.length).toBe(0);
    for (const bad of ["#" + LINK + ".motdepasse", "#m" + LINK, LINK, "#" + LINK + "A", ""]) {
      expect(confierLienPartage(bad, 0), bad).toBe(false);
      expect(ss.length, bad).toBe(0);
    }
    ss.setItem(CONFIE_KEY, "{pas du json");
    expect(reprendreLienPartage(0)).toBeNull();
    expect(ss.length).toBe(0);
  });

  // Reste de l'intégration de la campagne d'essais : effacé dès la lecture, jamais laissé dans
  // l'onglet par une page « /s » qui ne va pas au bout.
  it("lien confié : lu et effacé au chargement de « /s », pris une fois en mémoire ; toute autre page l'efface", () => {
    expect(confierLienPartage("#" + LINK, 1000)).toBe(true);
    lireLienConfieAuChargement(1000);
    expect(ss.length).toBe(0); // effacé avant même que l'écran ne le prenne
    expect(prendreLienConfie()).toBe("#" + LINK);
    expect(prendreLienConfie()).toBeNull();
    // Rien de confié : rien en mémoire.
    lireLienConfieAuChargement(1000);
    expect(prendreLienConfie()).toBeNull();
    // Application ou page d'information chargée à la place de « /s » : effacé à son démarrage.
    expect(confierLienPartage("#l" + LINK, 1000)).toBe(true);
    oublierLienConfie();
    expect(ss.length).toBe(0);
    vi.stubGlobal("sessionStorage", undefined);
    expect(() => oublierLienConfie()).not.toThrow();
  });
});

describe("garde au niveau de l'application", () => {
  function setup() {
    let t = 1_000_000;
    const ticks: (() => void)[] = [];
    const listeners = new Map<string, () => void>();
    const target = {
      addEventListener: (ev: string, f: () => void) => listeners.set(ev, f),
      removeEventListener: (ev: string) => listeners.delete(ev),
    };
    const stop = watchOpenGrant(target, () => t, (_ms, f) => {
      ticks.push(f);
      return () => ticks.splice(0);
    });
    return { dormir: (ms: number) => void (t += ms), advance: (ms: number) => ((t += ms), ticks.forEach((f) => f())), act: (ev = "pointerdown") => listeners.get(ev)?.(), listeners, stop };
  }

  it("30 min sans activité, quel que soit l'écran : l'entrée (K_lien) est effacée", () => {
    const w = setup();
    saveOpenGrant({ v: 1, link: LINK, grant: GRANT, last: 0 });
    w.advance(INACTIVITY_MS - 60_000);
    expect(loadOpenGrant()).not.toBeNull();
    w.advance(60_000);
    expect(ss.getItem(OPEN_GRANT_KEY)).toBeNull();
  });

  it("une activité repousse l'échéance ; la garde continue après un effacement (entrée suivante)", () => {
    const w = setup();
    expect([...w.listeners.keys()].sort()).toEqual(["keydown", "pointerdown", "scroll", "visibilitychange"]);
    saveOpenGrant({ v: 1, link: LINK, grant: GRANT, last: 0 });
    w.advance(INACTIVITY_MS - 1000);
    w.act("keydown");
    w.advance(INACTIVITY_MS - 1000);
    expect(loadOpenGrant()).not.toBeNull();
    w.advance(1000);
    expect(loadOpenGrant()).toBeNull();
    w.act();
    saveOpenGrant({ v: 1, link: LINK, grant: GRANT, last: 0 });
    w.advance(INACTIVITY_MS);
    expect(loadOpenGrant()).toBeNull();
  });

  it("activité après 30 min d'absence : l'entrée est effacée quand même (pas de sauvetage)", () => {
    const w = setup();
    saveOpenGrant({ v: 1, link: LINK, grant: GRANT, last: 0 });
    w.dormir(INACTIVITY_MS + 5000); // aucun tick : un onglet en veille
    w.act();
    expect(loadOpenGrant()).toBeNull();
  });

  it("stop : écouteurs retirés", () => {
    const w = setup();
    w.stop();
    expect(w.listeners.size).toBe(0);
  });
});
