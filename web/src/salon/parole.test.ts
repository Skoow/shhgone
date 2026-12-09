// « Qui parle » : niveau tiré des statistiques WebRTC et hystérésis (sans navigateur).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Energie } from "./appel";
import { Parole, niveauEnergie, suivreParole } from "./parole";

describe("parole", () => {
  it("niveauEnergie : racine de l'énergie ajoutée sur la durée ajoutée ; 0 sans durée ou si un compteur recule", () => {
    // 0,1 s à un niveau constant de 0,3 : énergie 0,3² × 0,1.
    expect(niveauEnergie({ e: 1, d: 10 }, { e: 1 + 0.09 * 0.1, d: 10.1 })).toBeCloseTo(0.3, 6);
    expect(niveauEnergie({ e: 1, d: 10 }, { e: 1, d: 10.1 })).toBe(0);
    expect(niveauEnergie({ e: 1, d: 10 }, { e: 1.5, d: 10 })).toBe(0);
    expect(niveauEnergie({ e: 1, d: 10 }, { e: 0.2, d: 10.1 })).toBe(0);
    expect(niveauEnergie({ e: 1, d: 10 }, { e: 0.5, d: 9 })).toBe(0);
    expect(niveauEnergie({ e: 0, d: 0 }, { e: 5, d: 0.1 })).toBe(1);
  });

  it("parle au-dessus du seuil, se tait seulement après la tenue sous 70 % du seuil", () => {
    const p = new Parole(0.04, 450);
    expect(p.mesure(0.01, 0)).toBe(false);
    expect(p.mesure(0.05, 100)).toBe(true);
    expect(p.parle).toBe(true);
    // Entre deux syllabes : au-dessus de 70 % du seuil, rien ne change.
    expect(p.mesure(0.03, 200)).toBe(false);
    expect(p.mesure(0.01, 300)).toBe(false);
    expect(p.mesure(0.01, 700)).toBe(false);
    expect(p.parle).toBe(true);
    // Une reprise remet la tenue à zéro.
    expect(p.mesure(0.06, 720)).toBe(false);
    expect(p.mesure(0.0, 800)).toBe(false);
    expect(p.mesure(0.0, 1260)).toBe(true);
    expect(p.parle).toBe(false);
  });
});

describe("suivreParole", () => {
  /** Horloge et minuterie à la main ; `lectures` : ce que rend chaque lecture, dans l'ordre. */
  function banc(lectures: (Energie | null | "erreur")[]) {
    let t = 0;
    let g: (() => void) | null = null;
    let arretee = false;
    const etats: boolean[] = [];
    let i = 0;
    let appels = 0;
    const lire = () => {
      appels++;
      const x = lectures[Math.min(i++, lectures.length - 1)];
      return x === "erreur" ? Promise.reject(new Error("stats")) : Promise.resolve(x ?? null);
    };
    const arret = suivreParole(lire, (oui) => etats.push(oui), {
      pas: 100,
      maintenant: () => t,
      repeter: (f) => {
        g = f;
        return () => {
          arretee = true;
        };
      },
    });
    return {
      etats,
      arret,
      get arretee() {
        return arretee;
      },
      get appels() {
        return appels;
      },
      async tic(n = 1) {
        for (let k = 0; k < n; k++) {
          t += 100;
          g?.();
          await new Promise((ok) => setTimeout(ok, 0));
        }
      },
      appelSansAttendre() {
        g?.();
      },
    };
  }
  const voix = (k: number, niveau: number) => ({ e: k * niveau * niveau * 0.1, d: k * 0.1 });

  it("s'allume quand l'énergie reçue monte, s'éteint après la tenue, et s'éteint à l'arrêt", async () => {
    // Silence (deux relevés), voix à 0,2 pendant trois relevés, puis silence.
    const l: Energie[] = [{ e: 0, d: 0 }, { e: 0, d: 0.1 }];
    let e = 0;
    let d = 0.1;
    for (let k = 0; k < 3; k++) l.push({ e: (e += 0.2 * 0.2 * 0.1), d: (d += 0.1) });
    for (let k = 0; k < 8; k++) l.push({ e, d: (d += 0.1) });
    const b = banc(l);
    await b.tic(2);
    expect(b.etats).toEqual([]);
    await b.tic(1);
    expect(b.etats).toEqual([true]);
    await b.tic(4);
    expect(b.etats).toEqual([true]);
    await b.tic(4);
    expect(b.etats).toEqual([true, false]);
    // Reparle, puis arrêt pendant qu'il parle : « se tait » est dit, la minuterie est arrêtée.
    const c = banc([voix(0, 0.5), voix(1, 0.5), voix(2, 0.5)]);
    await c.tic(2);
    expect(c.etats).toEqual([true]);
    c.arret();
    expect(c.etats).toEqual([true, false]);
    expect(c.arretee).toBe(true);
  });

  it("sans lecture (pas de connexion) ou lecture en erreur : rien ne s'allume", async () => {
    const b = banc([null, "erreur", null, { e: 0, d: 0 }, null, { e: 5, d: 1 }]);
    await b.tic(6);
    expect(b.etats).toEqual([]);
  });

  it("une seule lecture à la fois : un tic pendant une lecture en cours est sauté", async () => {
    const b = banc([{ e: 0, d: 0 }]);
    b.appelSansAttendre();
    b.appelSansAttendre();
    expect(b.appels).toBe(1);
    // La lecture finie, le tic suivant relit.
    await new Promise((ok) => setTimeout(ok, 0));
    await b.tic(1);
    expect(b.appels).toBe(2);
  });

  it("plus aucun Web Audio pour les appels (iPhone : la sortie du son ne doit pas en dépendre)", () => {
    for (const f of ["./parole.ts", "./appel.ts", "../routes/salon/Appel.svelte"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, "");
      expect(src, f).not.toMatch(/AudioContext|createMediaStreamSource|createAnalyser/);
    }
  });
});
