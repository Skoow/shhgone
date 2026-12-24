// Lecture du son d'un appel : flux posé une fois, lecture demandée, refus de lecture signalé et
// relancé sur un geste (sans navigateur : faux éléments).
import { describe, expect, it, vi } from "vitest";
import { VEILLE_MS, fermerClavier, lire, relancer, veiller, type Lecteur } from "./appel-media";

const refus = () => Object.assign(new Error("refus"), { name: "NotAllowedError" });
const abandon = () => Object.assign(new Error("abandon"), { name: "AbortError" });

class FauxLecteur implements Lecteur {
  srcObject: MediaProvider | null = null;
  paused = true;
  readyState = 0;
  poses = 0;
  lectures = 0;
  /** Réponse des prochains play() : "ok", une erreur rendue par la promesse, ou levée tout de suite. */
  reponse: "ok" | Error | { leve: Error } = "ok";
  #src: MediaProvider | null = null;
  constructor() {
    Object.defineProperty(this, "srcObject", {
      get: () => this.#src,
      set: (x: MediaProvider | null) => {
        this.poses++;
        this.#src = x;
      },
    });
  }
  play(): Promise<void> {
    this.lectures++;
    const r = this.reponse;
    if (r === "ok") {
      this.paused = false;
      return Promise.resolve();
    }
    if (r instanceof Error) return Promise.reject(r);
    throw r.leve;
  }
}
const flux = (n: string) => ({ id: n }) as unknown as MediaStream;
const attendre = () => new Promise((ok) => setTimeout(ok, 0));

describe("lire", () => {
  it("pose le flux une seule fois et redemande la lecture à chaque appel ; null vide l'élément", async () => {
    const el = new FauxLecteur();
    const a = flux("a");
    lire(el, a);
    lire(el, a);
    expect(el.poses).toBe(1);
    expect(el.lectures).toBe(2);
    expect(el.paused).toBe(false);
    // Flux neuf (nouvelle piste) : reposé.
    const b = flux("b");
    lire(el, b);
    expect(el.srcObject).toBe(b);
    expect(el.poses).toBe(2);
    lire(el, null);
    expect(el.srcObject).toBe(null);
    expect(el.lectures).toBe(3);
    await attendre();
  });

  it("lecture refusée sans geste : signalée ; reprise : signalée aussi ; un abandon n'est pas un refus", async () => {
    const el = new FauxLecteur();
    const vu: boolean[] = [];
    el.reponse = refus();
    lire(el, flux("a"), (x) => vu.push(x));
    await attendre();
    expect(vu).toEqual([true]);
    el.reponse = { leve: refus() };
    lire(el, flux("a"), (x) => vu.push(x));
    expect(vu).toEqual([true, true]);
    el.reponse = abandon();
    lire(el, flux("b"), (x) => vu.push(x));
    await attendre();
    expect(vu).toEqual([true, true]);
    el.reponse = "ok";
    lire(el, flux("b"), (x) => vu.push(x));
    await attendre();
    expect(vu).toEqual([true, true, false]);
  });
});

describe("veiller", () => {
  const avecPiste = (piste: { readyState: string; muted: boolean }) => ({ getAudioTracks: () => [piste] }) as unknown as MediaStream;

  it("son qui ne démarre pas alors que la piste en reçoit : rebranché au second regard, pas avant ; arrêt : plus rien", () => {
    vi.useFakeTimers();
    try {
      const el = new FauxLecteur();
      const f = avecPiste({ readyState: "live", muted: false });
      lire(el, f);
      const arret = veiller(el);
      el.readyState = 1;
      vi.advanceTimersByTime(VEILLE_MS);
      expect([el.poses, el.lectures]).toEqual([1, 1]);
      vi.advanceTimersByTime(VEILLE_MS);
      // Retiré puis reposé, lecture redemandée.
      expect([el.poses, el.lectures, el.srcObject]).toEqual([3, 2, f]);
      // Toujours sans données : de nouveau deux regards.
      vi.advanceTimersByTime(VEILLE_MS);
      expect(el.poses).toBe(3);
      vi.advanceTimersByTime(VEILLE_MS);
      expect(el.poses).toBe(5);
      arret();
      vi.advanceTimersByTime(4 * VEILLE_MS);
      expect(el.poses).toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it("élément qui joue, piste muette (rien n'arrive encore), piste finie ou élément vide : laissé", () => {
    vi.useFakeTimers();
    try {
      const joue = new FauxLecteur();
      lire(joue, avecPiste({ readyState: "live", muted: false }));
      joue.readyState = 3;
      const muette = new FauxLecteur();
      lire(muette, avecPiste({ readyState: "live", muted: true }));
      const finie = new FauxLecteur();
      lire(finie, avecPiste({ readyState: "ended", muted: false }));
      const vide = new FauxLecteur();
      const arrets = [joue, muette, finie, vide].map((el) => veiller(el));
      vi.advanceTimersByTime(4 * VEILLE_MS);
      expect([joue.poses, muette.poses, finie.poses, vide.poses]).toEqual([1, 1, 1, 0]);
      for (const a of arrets) a();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("fermerClavier", () => {
  const champ = (o: Record<string, unknown>) => {
    const x = { quitte: 0, blur() {
        x.quitte++;
      }, ...o };
    return x;
  };
  it("quitte un champ de saisie (texte, zone de texte, contenteditable), jamais un bouton ni un champ en lecture seule", () => {
    for (const o of [{ tagName: "TEXTAREA" }, { tagName: "INPUT", type: "text" }, { tagName: "input", type: "search" }, { tagName: "INPUT", type: "password" }, { tagName: "INPUT" }, { tagName: "DIV", isContentEditable: true }]) {
      const c = champ(o);
      expect(fermerClavier({ activeElement: c }), JSON.stringify(o)).toBe(true);
      expect(c.quitte).toBe(1);
    }
    for (const o of [{ tagName: "BUTTON" }, { tagName: "INPUT", type: "checkbox" }, { tagName: "INPUT", type: "button" }, { tagName: "BODY" }, { tagName: "TEXTAREA", readOnly: true }, { tagName: "SELECT" }]) {
      const c = champ(o);
      expect(fermerClavier({ activeElement: c }), JSON.stringify(o)).toBe(false);
      expect(c.quitte).toBe(0);
    }
    expect(fermerClavier({ activeElement: null })).toBe(false);
  });
});

describe("relancer", () => {
  it("relance seulement les éléments arrêtés qui ont un flux ; vrai si tout joue", async () => {
    const arrete = new FauxLecteur();
    arrete.srcObject = flux("a");
    const joue = new FauxLecteur();
    joue.srcObject = flux("b");
    joue.paused = false;
    const vide = new FauxLecteur();
    expect(await relancer([arrete, joue, vide])).toBe(true);
    expect([arrete.lectures, joue.lectures, vide.lectures]).toEqual([1, 0, 0]);
    expect(arrete.paused).toBe(false);
    const encore = new FauxLecteur();
    encore.srcObject = flux("c");
    encore.reponse = refus();
    expect(await relancer([encore])).toBe(false);
  });
});
