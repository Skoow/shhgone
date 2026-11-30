// Essai de charge local (29 novembre 2026), lancé à la main seulement : SHH_CHARGE=<n> npx vitest run
// e2e/charge.test.ts. n personnes simultanées, chacune avec sa propre adresse (serveur derrière
// un « proxy » de confiance local, X-Shh-Client-IP) : création d'un partage (preuve anti-robot,
// fichier de 2 Mio), méta, ouverture et lecture complète. Mesure : durées (médiane, 95e
// centile), erreurs, mémoire du serveur (VmRSS, VmHWM). Ne prouve rien d'un vrai réseau ni d'un
// vrai disque : il trouve les goulots et les erreurs sous concurrence.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createShare, openShare } from "../src/transfer/client";
import { solveAltcha } from "./altcha";
import { startServer } from "./server";

const N = Number(process.env.SHH_CHARGE ?? "0");
// Taille de chaque partage, en Mio (2 par défaut) : SHH_CHARGE_MIO=500 pour de gros fichiers, avec
// SHH_CHARGE_STOCKAGE_GIO=12 (le quota du jour suit le plafond de stockage, 4 Gio en test).
const TAILLE = Number(process.env.SHH_CHARGE_MIO ?? "2") * 1024 * 1024;
const PW = "Kq7!mP2#x?a";
const MIB = 1048576;

/** Temps processeur du serveur (utilisateur + système), en secondes. */
function cpu(pid: number): number {
  const f = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ");
  return (Number(f[11]) + Number(f[12])) / 100;
}
function rss(pid: number): { rss: number; pic: number } {
  const s = readFileSync(`/proc/${pid}/status`, "utf8");
  const v = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+) kB`, "m").exec(s)?.[1] ?? 0) * 1024;
  return { rss: v("VmRSS"), pic: v("VmHWM") };
}
const centile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] ?? 0;

describe.skipIf(N <= 0)("charge locale", () => {
  it(`${N} personnes simultanées : créer, ouvrir, tout lire`, async () => {
    const srv = await startServer({ env: { SHH_BEHIND_PROXY: "1", SHH_DISABLE_DUMPABLE_HARDENING: "0", ...(process.env.SHH_CHARGE_STOCKAGE_GIO ? { SHH_STORAGE_MAX: String(Number(process.env.SHH_CHARGE_STOCKAGE_GIO) * 2 ** 30) } : {}), ...(process.env.SHH_CHARGE_GOMEMLIMIT ? { GOMEMLIMIT: process.env.SHH_CHARGE_GOMEMLIMIT, GOMAXPROCS: "2" } : {}) }, timeoutMs: 20_000 });
    try {
      const avant = rss(srv.pid);
      const cpu0 = cpu(srv.pid);
      const durees: { creer: number; ouvrir: number }[] = [];
      const erreurs: string[] = [];
      const statuts = new Map<string, number>(); // « 503 PUT /api/shares/segments » → nombre
      const t0 = Date.now();
      await Promise.all(
        Array.from({ length: N }, async (_, i) => {
          const ip = `198.18.${(i >> 8) & 255}.${i & 255}`;
          const net = {
            fetch: ((u: RequestInfo | URL, init?: RequestInit) => {
              const h = new Headers(init?.headers);
              h.set("X-Shh-Client-IP", ip);
              return fetch(u, { ...init, headers: h }).then((r) => {
                if (r.status >= 400) {
                  const k = `${r.status} ${init?.method ?? "GET"} ${new URL(String(u)).pathname.replace(/\/\d+$/, "/n")}`;
                  statuts.set(k, (statuts.get(k) ?? 0) + 1);
                }
                return r;
              }, (e: unknown) => {
                const k = `réseau ${init?.method ?? "GET"} ${new URL(String(u)).pathname.replace(/\/\d+$/, "/n")} : ${String((e as Error)?.cause ?? e).slice(0, 60)}`;
                statuts.set(k, (statuts.get(k) ?? 0) + 1);
                throw e;
              });
            }) as typeof fetch,
          };
          try {
            const data = new Blob([new Uint8Array(TAILLE).fill((i + 3) & 255)]);
            const a = Date.now();
            const r = await createShare(srv.origin, [{ kind: "file", name: `f${i}.bin`, mime: "application/octet-stream", data }], { ttlHours: 1, maxOpens: 2, password: PW, solveCaptcha: solveAltcha, ...net });
            const b = Date.now();
            const o = await openShare(r.link, PW, srv.origin, undefined, net);
            // Lecture en flux (comme « Enregistrer ») : taille et contenu vérifiés au passage.
            let n = 0, faux = false;
            const v = (i + 3) & 255;
            await o.saveItem(0, (c) => {
              n += c.length;
              if (c[0] !== v || c[c.length - 1] !== v) faux = true;
            });
            if (n !== TAILLE || faux) throw new Error("lu " + n + (faux ? " (contenu faux)" : ""));
            durees.push({ creer: b - a, ouvrir: Date.now() - b });
          } catch (e) {
            erreurs.push(`${durees.length >= 0 ? "" : ""}${String((e as Error)?.message ?? e)}`);
          }
        }),
      );
      const apres = rss(srv.pid);
      const cpuServeur = cpu(srv.pid) - cpu0;
      const c = durees.map((d) => d.creer), o = durees.map((d) => d.ouvrir);
      console.log(
        `CHARGE n=${N} en ${((Date.now() - t0) / 1000).toFixed(1)} s ; réussis ${durees.length}, erreurs ${erreurs.length} ${[...new Set(erreurs)].slice(0, 5).join(" | ")}\n` +
          `  créer : médiane ${centile(c, 50)} ms, 95e ${centile(c, 95)} ms, max ${Math.max(0, ...c)} ms (dont ≥ 3 s d'attente anti-robot voulue)\n` +
          `  ouvrir et tout lire : médiane ${centile(o, 50)} ms, 95e ${centile(o, 95)} ms, max ${Math.max(0, ...o)} ms\n` +
          `  mémoire du serveur : ${(avant.rss / MIB).toFixed(0)} Mio avant, ${(apres.rss / MIB).toFixed(0)} Mio après, pic ${(apres.pic / MIB).toFixed(0)} Mio\n` +
          `  réponses ≥ 400 : ${[...statuts].map(([k, v]) => `${k} ×${v}`).join(", ") || "aucune"}\n` +
          `  processeur du serveur : ${cpuServeur.toFixed(1)} s en tout (le reste du temps : les clients de l'essai, Argon2id et preuve anti-robot)`,
      );
      expect(erreurs).toEqual([]);
    } finally {
      await srv.dispose();
    }
  }, 900_000);
});
