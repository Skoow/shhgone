// Essai de charge local (29 novembre 2026), lancé à la main seulement : SHH_CHARGE=<n> npx vitest run
// e2e/charge.test.ts. n personnes simultanées, chacune avec sa propre adresse (serveur derrière
// un « proxy » de confiance local, X-Shh-Client-IP) : création d'un partage (preuve anti-robot,
// fichier de 2 Mio), méta, ouverture et lecture complète. Mesure : durées (médiane, 95e
// centile), erreurs, mémoire du serveur (VmRSS, VmHWM). Ne prouve rien d'un vrai réseau ni d'un
// vrai disque : il trouve les goulots et les erreurs sous concurrence.
// Salons (3 décembre 2026) : SHH_CHARGE_SALONS=<s> [SHH_CHARGE_MEMBRES=4] [SHH_CHARGE_MESSAGES=20]
// [SHH_CHARGE_SALONS_PARALLELES=2] npx vitest run e2e/charge.test.ts --silent=false. s salons
// créés et remplis de leurs membres (vrai moteur du salon, client e2e/salon-client.ts, une
// adresse par personne), puis tous les membres de tous les salons envoient leurs messages en
// même temps, gardés ouverts ; chacun doit lire, à l'identique, tous ceux des autres membres de
// son salon. Jamais en CI (sauté sans ces variables).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createShare, openShare } from "../src/transfer/client";
import type { EnveloppeEnvoi } from "../src/salon/engine";
import { solveAltcha } from "./altcha";
import { ClientSalon, alea, egal, type Recu, type Srv } from "./salon-client";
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

const SALONS = Number(process.env.SHH_CHARGE_SALONS ?? "0");
const MEMBRES = Number(process.env.SHH_CHARGE_MEMBRES ?? "4");
const MESSAGES = Number(process.env.SHH_CHARGE_MESSAGES ?? "20");
const PARALLELES = Number(process.env.SHH_CHARGE_SALONS_PARALLELES ?? "2");

describe.skipIf(SALONS <= 0)("charge locale des salons", () => {
  it(`${SALONS} salons de ${MEMBRES} membres, ${MESSAGES} messages chacun, envoyés en même temps`, async () => {
    const srv = await startServer({ salons: true, env: { SHH_BEHIND_PROXY: "1", SHH_DISABLE_DUMPABLE_HARDENING: "0", ...(process.env.SHH_CHARGE_STOCKAGE_GIO ? { SHH_STORAGE_MAX: String(Number(process.env.SHH_CHARGE_STOCKAGE_GIO) * 2 ** 30) } : {}) }, timeoutMs: 20_000 });
    const clients: ClientSalon[] = [];
    try {
      const avant = rss(srv.pid);
      const cpu0 = cpu(srv.pid);
      const statuts = new Map<string, number>();
      const note = (k: string) => statuts.set(k, (statuts.get(k) ?? 0) + 1);
      // Une adresse par personne (salon s, membre m), comme une vraie connexion : HTTP et WebSocket.
      const reseau = (s: number, m: number): Srv => {
        const ip = `198.19.${s & 255}.${m + 1}`;
        return {
          origin: srv.origin,
          entetes: { "X-Shh-Client-IP": ip },
          fetch: ((u: RequestInfo | URL, init?: RequestInit) => {
            const h = new Headers(init?.headers);
            h.set("X-Shh-Client-IP", ip);
            return fetch(u, { ...init, headers: h }).then((r) => {
              if (r.status >= 400) note(`${r.status} ${init?.method ?? "GET"} ${new URL(String(u)).pathname}`);
              return r;
            });
          }) as typeof fetch,
        };
      };
      // 1. Création et entrées : PARALLELES salons à la fois (2 par défaut), les membres d'un salon
      // l'un après l'autre (chacun ajouté au groupe chiffré par le créateur dès son KeyPackage).
      // Toutes à la fois, les Argon2id des entrées (64 Mio, calculés dans le seul fil de ce
      // processus de test) bloquaient les autres clients plus de 5 s : leur accueil sur le
      // WebSocket arrivait trop tard (fermeture 4001), ce qu'un vrai appareil par personne ne fait pas.
      const erreursEntree: string[] = [];
      const entrees: number[] = [];
      const t0 = Date.now();
      const remplir = async (s: number): Promise<ClientSalon[] | null> => {
        try {
          const a = Date.now();
          const cr = await ClientSalon.creer(reseau(s, 0), { maxMembers: MEMBRES });
          clients.push(cr.createur);
          const membres = [cr.createur];
          for (let m = 1; m < MEMBRES; m++) {
            const c = await ClientSalon.rejoindre(reseau(s, m), cr.lien, cr.mdp);
            clients.push(c);
            membres.push(c);
            const sieges = membres.map((x) => x.siege).sort((x, y) => x - y);
            await Promise.all(membres.map((x) => x.attendreMembres(sieges, 120_000)));
          }
          entrees.push(Date.now() - a);
          return membres;
        } catch (e) {
          erreursEntree.push(`salon ${s} : ${String((e as Error)?.message ?? e).slice(0, 160)}`);
          return null;
        }
      };
      let suivant = 0;
      const pleinsPar: (ClientSalon[] | null)[] = [];
      await Promise.all(
        Array.from({ length: Math.max(1, PARALLELES) }, async () => {
          for (let s = suivant++; s < SALONS; s = suivant++) pleinsPar[s] = await remplir(s);
        }),
      );
      const salons = pleinsPar.filter((x): x is ClientSalon[] => x !== null && x !== undefined);
      const tEntrees = Date.now() - t0;
      const pleins = rss(srv.pid);

      // 2. Tous les membres de tous les salons envoient en même temps ; chacun lit tout ce que
      // les autres membres de son salon ont envoyé, enveloppe identique.
      const erreursMsg: string[] = [];
      const latences: number[] = [];
      const t1 = Date.now();
      await Promise.all(
        salons.map(async (membres, s) => {
          const envois = new Map<ClientSalon, EnveloppeEnvoi[]>();
          await Promise.all(
            membres.map(async (c) => {
              const l: EnveloppeEnvoi[] = [];
              envois.set(c, l);
              for (let k = 0; k < MESSAGES; k++) {
                const e: EnveloppeEnvoi = { id: alea(16), heureMs: Date.now(), regle: 0, message: { k: "texte", x: `salon ${s}, siège ${c.siege}, message ${k + 1}` } };
                l.push(e);
                try {
                  await c.envoyer(e);
                } catch (err) {
                  erreursMsg.push(`envoi salon ${s} siège ${c.siege} : ${String((err as Error)?.message ?? err).slice(0, 160)}`);
                  return;
                }
              }
            }),
          );
          await Promise.all(
            membres.map(async (lecteur) => {
              for (const auteur of membres) {
                if (auteur === lecteur) continue;
                for (const e of envois.get(auteur) ?? []) {
                  try {
                    const r = await lecteur.attendre((x: Recu) => x.k === "evt" && x.evenement.type === "message" && egal(x.evenement.enveloppe.id, e.id!), 120_000);
                    if (r.k !== "evt" || r.evenement.type !== "message") continue;
                    if (r.evenement.deSiege !== auteur.siege || JSON.stringify(r.evenement.enveloppe.message) !== JSON.stringify(e.message)) erreursMsg.push(`salon ${s} : message altéré chez le siège ${lecteur.siege}`);
                    latences.push(r.recuMs - e.heureMs);
                  } catch (err) {
                    erreursMsg.push(`lecture salon ${s} siège ${lecteur.siege} : ${String((err as Error)?.message ?? err).slice(0, 160)}`);
                    return;
                  }
                }
              }
            }),
          );
        }),
      );
      const tMessages = Date.now() - t1;
      const apres = rss(srv.pid);
      const cpuServeur = cpu(srv.pid) - cpu0;
      const ecarts = clients.flatMap((c) => c.erreurs);
      const attendus = salons.length * MEMBRES * (MEMBRES - 1) * MESSAGES;
      console.log(
        `CHARGE SALONS s=${SALONS} × ${MEMBRES} membres × ${MESSAGES} messages\n` +
          `  entrées : ${salons.length}/${SALONS} salons pleins en ${(tEntrees / 1000).toFixed(1)} s (par salon : médiane ${centile(entrees, 50)} ms, max ${Math.max(0, ...entrees)} ms) ; erreurs ${erreursEntree.length} ${[...new Set(erreursEntree)].slice(0, 3).join(" | ")}\n` +
          `  messages : ${salons.length * MEMBRES * MESSAGES} envoyés, ${latences.length}/${attendus} lectures en ${(tMessages / 1000).toFixed(1)} s ; envoi → lecture : médiane ${centile(latences, 50)} ms, 95e ${centile(latences, 95)} ms, max ${Math.max(0, ...latences)} ms ; erreurs ${erreursMsg.length} ${[...new Set(erreursMsg)].slice(0, 3).join(" | ")}\n` +
          `  mémoire du serveur : ${(avant.rss / MIB).toFixed(0)} Mio avant, ${(pleins.rss / MIB).toFixed(0)} Mio salons pleins, ${(apres.rss / MIB).toFixed(0)} Mio après, pic ${(apres.pic / MIB).toFixed(0)} Mio\n` +
          `  réponses ≥ 400 : ${[...statuts].map(([k, v]) => `${k} ×${v}`).join(", ") || "aucune"} ; écarts au protocole : ${ecarts.length}\n` +
          `  processeur du serveur : ${cpuServeur.toFixed(1)} s en tout`,
      );
      expect(erreursEntree).toEqual([]);
      expect(erreursMsg).toEqual([]);
      expect(ecarts).toEqual([]);
      expect(latences.length).toBe(attendus);
    } finally {
      for (const c of clients) await c.fermer().catch(() => undefined);
      await srv.dispose();
    }
  }, 1_800_000);
});
