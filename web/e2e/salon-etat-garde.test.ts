// Retour sur le même appareil (décision du propriétaire du 6 décembre, campagne d'essais, n° 5 ;
// constats CONV-2, SALON-ACCES-10, SM-7) : client de PRODUCTION (web/src/salon/client.ts), vrai
// binaire Go (SHH_SALONS=1), vrai module du salon, sous Node, trois membres. B « recharge » : son
// client est fermé sans « Quitter » (la place reste), son état MLS a été exporté juste avant
// (ce que salon.svelte.ts chiffre dans la base shhdrop-salon). A écrit pendant l'absence. B revient
// par `restaurer` : même siège, même identité (même code de vérification), le message de
// l'absence est relu, et la conversation continue dans les deux sens après son renouvellement.
// Le parcours par l'interface (rechargement de la page) : web/ui-e2e/salon.spec.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generatePassword, passwordKey } from "../src/engine";
import { loadSalonEngine, type SalonEngine } from "../src/salon/engine";
import { ClientSalon, type EvClient, type WsLike } from "../src/salon/client";
import { preparer } from "../src/salon/creation";
import * as api from "../src/salon/api";
import { solveAltcha } from "./altcha";
import { startServer, type TestServer } from "./server";

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Membre = { c: ClientSalon; evs: EvClient[] };

function deps(srv: TestServer, eng: SalonEngine) {
  return {
    net: { origin: srv.origin, fetch: (...a: Parameters<typeof fetch>) => fetch(...a) },
    eng,
    ouvrirWS: (url: string) => new WebSocket(url, { headers: { Origin: srv.origin } } as never) as unknown as WsLike,
  };
}

async function attendre(m: Membre, pred: (e: EvClient) => boolean, ms = 30_000): Promise<EvClient> {
  const fin = Date.now() + ms;
  for (;;) {
    const e = m.evs.find(pred);
    if (e) return e;
    if (Date.now() > fin) throw new Error(`attente dépassée (siège ${m.c.siege}) : ${JSON.stringify(m.evs.map((x) => x.k))}`);
    await dormir(20);
  }
}
const texteRecu = (x: string) => (e: EvClient) => e.k === "message" && e.enveloppe.message.k === "texte" && e.enveloppe.message.x === x;

async function attendreMembres(m: Membre, sieges: number[]): Promise<void> {
  const fin = Date.now() + 20_000;
  while (JSON.stringify(m.c.membres()) !== JSON.stringify(sieges)) {
    if (Date.now() > fin) throw new Error(`membres ${JSON.stringify(m.c.membres())}`);
    await dormir(20);
  }
}

describe("salon : retour sur le même appareil avec l'état gardé", () => {
  let srv: TestServer;
  let eng: SalonEngine;
  const ouverts: ClientSalon[] = [];

  beforeAll(async () => {
    srv = await startServer({ salons: true });
    eng = await loadSalonEngine();
  });
  afterAll(async () => {
    for (const c of ouverts) c.fermer();
    await srv?.dispose();
  });

  async function cles(kLien: Uint8Array, mdp: string) {
    const acces = eng.cleAcces(kLien);
    const meta = await api.meta({ origin: srv.origin, fetch }, acces.k);
    const kMdp = await passwordKey(mdp, meta.salt, { ops: meta.kdfOps, mem: meta.kdfMem });
    try {
      return eng.clesSalon(kLien, kMdp);
    } finally {
      kMdp.fill(0);
    }
  }

  async function membre(o: { kLien: Uint8Array; mdp: string; sGestion?: Uint8Array; creerGroupe?: boolean; cles?: ReturnType<SalonEngine["clesSalon"]> }): Promise<Membre> {
    const evs: EvClient[] = [];
    const { client } = await ClientSalon.entrer(deps(srv, eng), { kLien: o.kLien, cles: o.cles ?? (await cles(o.kLien, o.mdp)), sGestion: o.sGestion, creerGroupe: o.creerGroupe });
    client.ecouter((e) => evs.push(e));
    ouverts.push(client);
    return { c: client, evs };
  }

  /** Salon neuf et son créateur, connecté. */
  async function ouvrir(): Promise<{ a: Membre; kLien: Uint8Array; mdp: string }> {
    const mdp = generatePassword();
    const p = await preparer(eng, mdp, { ttlHours: 1, maxMembers: 4 });
    const kLien = p.kLien.slice();
    const cap = await (await fetch(srv.origin + "/api/captcha")).json();
    const recu = Date.now();
    const { shown_at, ...defi } = cap;
    const preuve = await solveAltcha(defi);
    await dormir(Math.max(0, recu + 3100 - Date.now()));
    const r = await fetch(srv.origin + "/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shh-Access": p.entetes.acces, "X-Shh-Manage": p.entetes.gestion },
      body: JSON.stringify({ ...p.corps, altcha: (preuve as { payload: string }).payload, hp: "", shown_at }),
    });
    expect(r.status).toBe(201);
    const a = await membre({ kLien, mdp, sGestion: p.sGestion, creerGroupe: true, cles: p.cles });
    await attendre(a, (e) => e.k === "connexion" && e.etat === "ouvert");
    return { a, kLien, mdp };
  }

  it("B recharge, A écrit pendant l'absence, B revient avec son état : même identité, message relu, conversation qui continue", async () => {
    const { a, kLien, mdp } = await ouvrir();
    const b = await membre({ kLien, mdp });
    await attendre(b, (e) => e.k === "groupe" && e.dansLeGroupe);
    const c = await membre({ kLien, mdp });
    await attendre(c, (e) => e.k === "groupe" && e.dansLeGroupe);
    for (const m of [a, b, c]) await attendreMembres(m, [0, 1, 2]);

    a.c.envoyer({ k: "texte", x: "avant le rechargement" }, 0);
    await attendre(b, texteRecu("avant le rechargement"));
    await attendre(c, texteRecu("avant le rechargement"));
    const codeB = a.c.codeSalon();
    expect(codeB).not.toBeNull();

    // « Rechargement » de B : l'état est exporté (rien en vol), puis la page disparaît sans « Quitter ».
    let garde: ReturnType<ClientSalon["exporterEtat"]> = null;
    const fin = Date.now() + 10_000;
    while (!(garde = b.c.exporterEtat())) {
      if (Date.now() > fin) throw new Error("aucun état exportable");
      await dormir(50);
    }
    const siegeB = b.c.siege;
    b.c.fermer();

    a.c.envoyer({ k: "texte", x: "pendant l'absence de B" }, 0);
    await attendre(c, texteRecu("pendant l'absence de B"));

    // Retour de B sur le même appareil : clés refaites (lien et mot de passe, ou K_maître_s gardée).
    const evs: EvClient[] = [];
    const b2c = ClientSalon.restaurer(deps(srv, eng), { kLien, cles: await cles(kLien, mdp), jeton: garde.jeton, siege: garde.siege, etat: garde.etat, dernierSeq: garde.dernierSeq, depart: garde.depart, dernierR: garde.dernierR, nonce: garde.nonce });
    garde.etat.fill(0);
    b2c.ecouter((e) => evs.push(e));
    ouverts.push(b2c);
    const b2: Membre = { c: b2c, evs };
    expect(b2.c.siege).toBe(siegeB);
    await attendre(b2, texteRecu("pendant l'absence de B"));
    await attendre(b2, (e) => e.k === "restauration" && e.ok);
    // Même identité : même code de vérification chez A ; aucune reprise (nouvelle identité) faite.
    expect(a.c.codeSalon()).toBe(codeB);
    expect(b2.evs.some((e) => e.k === "restauration" && !e.ok)).toBe(false);
    expect(b2.evs.some((e) => e.k === "nouvelleEntree")).toBe(false);

    // Après son renouvellement (Commit), B écrit de nouveau ; A et C le lisent, et B lit A.
    b2.c.envoyer({ k: "texte", x: "B est revenu" }, 0);
    await attendre(a, texteRecu("B est revenu"));
    await attendre(c, texteRecu("B est revenu"));
    a.c.envoyer({ k: "texte", x: "bon retour" }, 0);
    await attendre(b2, texteRecu("bon retour"));
    for (const m of [a, b2, c]) await attendreMembres(m, [0, 1, 2]);
  });

  // L'état gardé est d'avant le Commit : le renouvellement du premier retour part, la page se
  // recharge avant de garder le nouvel état. Sans reprise, B et les autres ne se liraient plus.
  it.each([2, 3])("B recharge juste après l'envoi de son Commit, à %i : reprise, puis messages dans les deux sens", async (n) => {
    const { a, kLien, mdp } = await ouvrir();
    const sieges = Array.from({ length: n }, (_, i) => i);
    const invites: Membre[] = [];
    while (invites.length < n - 1) {
      const m = await membre({ kLien, mdp });
      await attendre(m, (e) => e.k === "groupe" && e.dansLeGroupe);
      invites.push(m);
    }
    const b = invites[0]!;
    const autres = [a, ...invites.slice(1)];
    for (const m of [a, ...invites]) await attendreMembres(m, sieges);
    let garde: ReturnType<ClientSalon["exporterEtat"]> = null;
    for (let i = 0; !(garde = b.c.exporterEtat()); i++) {
      if (i > 200) throw new Error("aucun état exportable");
      await dormir(50);
    }
    b.c.fermer();
    const revenir = async (): Promise<Membre> => {
      const evs: EvClient[] = [];
      const c = ClientSalon.restaurer(deps(srv, eng), { ...garde!, kLien, cles: await cles(kLien, mdp) });
      c.ecouter((e) => evs.push(e));
      ouverts.push(c);
      return { c, evs };
    };
    const b2 = await revenir();
    await attendre(b2, (e) => e.k === "membres" && e.parMoi === true);
    b2.c.fermer();

    const b3 = await revenir();
    await attendre(b3, (e) => e.k === "restauration" && !e.ok);
    await attendre(b3, (e) => e.k === "groupe" && e.dansLeGroupe);
    b3.c.envoyer({ k: "texte", x: "B est revenu" }, 0);
    for (const m of autres) await attendre(m, texteRecu("B est revenu"));
    for (const [i, m] of autres.entries()) {
      m.c.envoyer({ k: "texte", x: `bon retour ${i}` }, 0);
      await attendre(b3, texteRecu(`bon retour ${i}`));
    }
    for (const m of [...autres, b3]) await attendreMembres(m, sieges);
    expect(b3.evs.filter((e) => e.k === "restauration")).toHaveLength(1);
  });
});
