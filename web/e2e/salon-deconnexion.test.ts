// « Se déconnecter » efface l'état MLS de l'appareil mais garde la place : au retour (jeton gardé
// dans le coffre), `reprendre` prend une nouvelle identité au même siège. Client de production,
// vrai binaire Go, vrai moteur.
import { afterAll, beforeAll, expect, it } from "vitest";
import { generatePassword, passwordKey } from "../src/engine";
import { loadSalonEngine, type SalonEngine } from "../src/salon/engine";
import { ClientSalon, type EvClient, type WsLike } from "../src/salon/client";
import { preparer } from "../src/salon/creation";
import * as api from "../src/salon/api";
import { solveAltcha } from "./altcha";
import { startServer, type TestServer } from "./server";

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Membre = { c: ClientSalon; evs: EvClient[] };

let srv: TestServer;
let eng: SalonEngine;
let kLien: Uint8Array;
let mdp: string;
let sGestion: Uint8Array;
const ouverts: ClientSalon[] = [];

const deps = () => ({
  net: { origin: srv.origin, fetch: (...a: Parameters<typeof fetch>) => fetch(...a) },
  eng,
  ouvrirWS: (url: string) => new WebSocket(url, { headers: { Origin: srv.origin } } as never) as unknown as WsLike,
});

async function cles() {
  const meta = await api.meta({ origin: srv.origin, fetch }, eng.cleAcces(kLien).k);
  return eng.clesSalon(kLien, await passwordKey(mdp, meta.salt, { ops: meta.kdfOps, mem: meta.kdfMem }));
}

function suivre(c: ClientSalon): Membre {
  const evs: EvClient[] = [];
  c.ecouter((e) => evs.push(e));
  ouverts.push(c);
  return { c, evs };
}

async function jusqua(quoi: string, f: () => boolean): Promise<void> {
  const fin = Date.now() + 15_000;
  while (!f()) {
    if (Date.now() > fin) throw new Error(`attente dépassée : ${quoi}`);
    await dormir(20);
  }
}
const lu = (m: Membre, x: string) => jusqua(`« ${x} » chez le siège ${m.c.siege}`, () => m.evs.some((e) => e.k === "message" && e.enveloppe.message.k === "texte" && e.enveloppe.message.x === x));
const dire = (m: Membre, x: string) => m.c.envoyer({ k: "texte", x }, 0);

async function revenir(m: Membre, createur: boolean): Promise<Membre> {
  const { jeton, siege } = m.c;
  m.c.fermer();
  await dormir(200);
  return suivre(ClientSalon.reprendre(deps(), { kLien, cles: await cles(), jeton, siege, sGestion: createur ? sGestion : undefined }));
}

beforeAll(async () => {
  srv = await startServer({ salons: true });
  eng = await loadSalonEngine();
});
afterAll(async () => {
  for (const c of ouverts) c.fermer();
  await srv?.dispose();
});

it("invité puis créateur déconnectés et revenus, deux fois : messages dans les deux sens, aucun perdu, aucune boucle", async () => {
  mdp = generatePassword();
  const p = await preparer(eng, mdp, { ttlHours: 1, maxMembers: 4 });
  kLien = p.kLien.slice();
  sGestion = p.sGestion.slice();
  const { shown_at, ...defi } = await (await fetch(srv.origin + "/api/captcha")).json();
  const preuve = (await solveAltcha(defi)) as { payload: string };
  await dormir(3100);
  const r = await fetch(srv.origin + "/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shh-Access": p.entetes.acces, "X-Shh-Manage": p.entetes.gestion },
    body: JSON.stringify({ ...p.corps, altcha: preuve.payload, hp: "", shown_at }),
  });
  expect(r.status).toBe(201);
  let a = suivre((await ClientSalon.entrer(deps(), { kLien, cles: p.cles, sGestion, creerGroupe: true })).client);
  await jusqua("groupe fondé", () => a.c.pret);
  let b = suivre((await ClientSalon.entrer(deps(), { kLien, cles: await cles() })).client);
  await jusqua("entrée de l'invité", () => b.c.dansLeGroupe() && a.c.membres().length === 2);

  for (const tour of [1, 2]) {
    b = await revenir(b, false);
    dire(b, `invité revenu ${tour}`); // écrit avant d'être rentré : part à l'entrée
    await lu(a, `invité revenu ${tour}`);
    dire(a, `réponse du créateur ${tour}`);
    await lu(b, `réponse du créateur ${tour}`);

    a = await revenir(a, true);
    dire(a, `créateur revenu ${tour}`);
    await lu(b, `créateur revenu ${tour}`);
    dire(b, `réponse de l'invité ${tour}`);
    await lu(a, `réponse de l'invité ${tour}`);
  }
  for (const m of [a, b]) {
    // Appareil revenu sans état : le nombre de places vient de l'accueil du serveur.
    expect(m.evs.find((e) => e.k === "reglages")).toMatchObject({ places: 4, depart: 0 });
    expect(m.evs.some((e) => e.k === "renouvellement")).toBe(false);
    expect(m.c.membres()).toEqual([0, 1]);
    expect(m.c.siege).toBe(m === a ? 0 : 1);
  }
});
