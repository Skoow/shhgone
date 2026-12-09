import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { BARRES_VOCAL, PLANCHER, barresDe, ondeDeLAdresse, ondeDesOctets } from "./onde-vocal";

describe("onde d'un vocal (calculée sur l'appareil, I2 du 9 décembre)", () => {
  it("48 barres par défaut, entre 40 et 60, rapportées à la tranche la plus forte", () => {
    expect(BARRES_VOCAL).toBeGreaterThanOrEqual(40);
    expect(BARRES_VOCAL).toBeLessThanOrEqual(60);
    const e = new Float32Array(4800);
    for (let i = 2400; i < 4800; i++) e[i] = i % 2 ? 0.5 : -0.5; // seconde moitié forte
    const b = barresDe(e);
    expect(b).toHaveLength(BARRES_VOCAL);
    expect(b[0]).toBe(PLANCHER);
    expect(b.at(-1)).toBe(1);
    expect(Math.min(...b)).toBeGreaterThanOrEqual(PLANCHER);
  });
  it("silence ou vide : onde plate au plancher", () => {
    expect(barresDe(new Float32Array(100), 10)).toEqual(new Array(10).fill(PLANCHER));
    expect(barresDe(new Float32Array(0), 5)).toEqual(new Array(5).fill(PLANCHER));
  });
  it("décodage par la fabrique donnée ; stéréo mélangée ; échec → null", async () => {
    const canal = new Float32Array(480).fill(0.2);
    const ok = { decodeAudioData: vi.fn(async () => ({ numberOfChannels: 2, length: 480, getChannelData: () => canal })) };
    expect(await ondeDesOctets(new ArrayBuffer(8), 12, () => ok)).toEqual(new Array(12).fill(1));
    const ko = { decodeAudioData: vi.fn(async () => Promise.reject(new Error("format"))) };
    expect(await ondeDesOctets(new ArrayBuffer(8), 12, () => ko)).toBeNull();
    expect(await ondeDesOctets(new ArrayBuffer(8), 12, () => null)).toBeNull();
  });
  it("seulement une adresse blob: (jamais le réseau)", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await ondeDeLAdresse("https://exemple.test/a.webm")).toBeNull();
    expect(f).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it("une seule lecture, celle de l'adresse blob: vérifiée juste avant (aucune requête réseau)", () => {
    const src = readFileSync(new URL("./onde-vocal.ts", import.meta.url), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
    expect(src.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect(src).toMatch(/if \(!url\.startsWith\("blob:"\)\) return null;[\s\S]*fetch\(url\)/);
    expect(src).not.toMatch(/XMLHttpRequest|sendBeacon|WebSocket|\/api\//);
  });
  it("jamais AudioContext (aucune sortie audio ouverte) : OfflineAudioContext seulement", () => {
    const src = readFileSync(new URL("./onde-vocal.ts", import.meta.url), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
    expect(src).not.toMatch(/(?<!Offline)AudioContext|createMediaStreamSource/);
  });
});
