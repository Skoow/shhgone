// salonWasm (vite.config.ts) : assets/salon-*.wasm n'est écrit que si un script construit cite son
// adresse. Le module virtuel peut être chargé puis retiré par le tree-shaking (site public sans
// __SALONS__ : la carte de confirmation des salons importe le module de compte, éliminé par
// __COMPTES__ = false) ; écrit au chargement, il restait orphelin (check-dist.mjs).
// Lit le module construit (src/salon/pkg/, npm run build:engine), comme le build.
import { describe, expect, it } from "vitest";
import { salonWasm } from "../vite.config";

type Emis = { type: string; fileName: string; source: Uint8Array };

function plugin(demo: boolean) {
  const p = salonWasm("/", demo);
  const emis: Emis[] = [];
  const ctx = { emitFile: (f: Emis) => (emis.push(f), "id"), error: (m: string) => { throw new Error(m); } };
  const load = () => (p.load as (this: unknown, id: string) => string | null).call(ctx, "\0virtual:shh-salon");
  const generateBundle = (bundle: Record<string, unknown>) => (p.generateBundle as (this: unknown, o: unknown, b: unknown) => void).call(ctx, {}, bundle);
  return { load, generateBundle, emis };
}

const chunk = (code: string) => ({ type: "chunk", fileName: "assets/index-a.js", code });

describe("salonWasm : .wasm du salon écrit seulement s'il est cité", () => {
  it("cité par un script construit : écrit une fois, sous l'adresse que le script cite", () => {
    const p = plugin(false);
    const code = p.load();
    const src = /export const src = "([^"]+)"/.exec(code ?? "")?.[1];
    expect(src).toMatch(/^\/assets\/salon-[A-Za-z0-9_-]{8}\.wasm$/);
    expect(p.emis).toEqual([]);
    p.generateBundle({ "assets/index-a.js": chunk(`const s=${JSON.stringify(src)};`) });
    expect(p.emis.map((e) => e.fileName)).toEqual([src!.slice(1)]);
    expect(p.emis[0].source.length).toBeGreaterThan(1024);
  });

  it("module virtuel chargé puis retiré du script (tree-shaking) : rien d'écrit, aucun orphelin", () => {
    const p = plugin(false);
    p.load();
    p.generateBundle({ "assets/index-a.js": chunk("const a=1;"), "index.html": { type: "asset", fileName: "index.html", source: "" } });
    expect(p.emis).toEqual([]);
  });

  it("module virtuel jamais chargé : rien d'écrit", () => {
    const p = plugin(false);
    p.generateBundle({ "assets/index-a.js": chunk("const a=1;") });
    expect(p.emis).toEqual([]);
  });

  it("démo : module en base64 dans le script, jamais de .wasm écrit", () => {
    const p = plugin(true);
    expect(p.load()).toMatch(/^export const wasm = "/);
    p.generateBundle({ "assets/index-a.js": chunk("const a=1;") });
    expect(p.emis).toEqual([]);
  });
});
