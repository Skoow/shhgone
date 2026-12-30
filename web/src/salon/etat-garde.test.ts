// Retour sur le même appareil (décision du propriétaire du 6 décembre, campagne d'essais, n° 5) :
// le client relit l'état MLS gardé (`restaurer`), se reconnecte avec `depuis` = dernier rang vu,
// relit le rattrapage sous la même identité, puis renouvelle (l'état relu ne chiffre rien à son
// époque). Repli sur une reprise (nouvelle identité) si le siège a été repris ailleurs ou si l'état
// est en retard sur le groupe. Faux WebSocket, fausse horloge, faux moteur : seul client.ts est
// éprouvé ici ; le stockage chiffré est éprouvé dans preuve.test.ts, le moteur dans
// engine/salon/tests/groupe.rs (etat_garde_*).
import { describe, expect, it } from "vitest";
import { ClientSalon, type Deps, type EvClient, type Horloge, type WsLike } from "./client";
import { DEPUIS_REPRISE } from "./protocole";
import type { ClesSalon, SalonEngine } from "./engine";

const JETON = "A".repeat(43);
const NONCE0 = new Uint8Array(16).fill(1);
const NONCE1 = new Uint8Array(16).fill(2);
const AUTRE = new Uint8Array(16).fill(9);
const TAILLE_TRAME = 4140;

class FauxWS implements WsLike {
  binaryType = "";
  readyState = 0;
  envoyes: Uint8Array[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  send(b: Uint8Array): void {
    this.envoyes.push(b.slice());
  }
  close(): void {
    this.readyState = 3;
  }
  ouvrir(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  recevoir(b: Uint8Array): void {
    this.onmessage?.({ data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) });
  }
}

function horloge() {
  const attentes: (() => void)[] = [];
  const h: Horloge = {
    maintenant: () => 0,
    plus_tard: (_ms, f) => {
      attentes.push(f);
      return () => attentes.splice(attentes.indexOf(f) >>> 0, 1);
    },
  };
  return { h, tout: () => attentes.splice(0).forEach((f) => f()) };
}

function u64(b: Uint8Array, o: number, v: number): void {
  new DataView(b.buffer).setBigUint64(o, BigInt(v));
}
function liste(seq: number, sieges: [number, Uint8Array][]): Uint8Array {
  const b = new Uint8Array(11 + 25 * sieges.length);
  b[0] = 0x0d;
  u64(b, 1, seq);
  b[10] = sieges.length;
  sieges.forEach(([s, n], i) => {
    b[11 + 25 * i] = s;
    b.set(n, 12 + 25 * i);
  });
  return b;
}
function trame(seq: number, siege: number): Uint8Array {
  const b = new Uint8Array(9 + 1 + 8 + TAILLE_TRAME);
  b[0] = 0x01;
  u64(b, 1, seq);
  b[9] = siege;
  return b;
}
function pong(p: Uint8Array): Uint8Array {
  const b = new Uint8Array(17);
  b[0] = 0x08;
  b.set(p, 9);
  return b;
}
function depuis(ws: FauxWS): bigint {
  const a = ws.envoyes[0]!;
  expect(a.length).toBe(51);
  return new DataView(a.buffer, a.byteOffset).getBigUint64(43);
}

type Faux = {
  importes: Uint8Array[];
  crees: number[];
  /** Arguments de chaque `Salon.creer` : groupe fondé ou non, nom mis dans le groupe. */
  fondations: { fonder: boolean; nom: string | undefined }[];
  recues: number[];
  renouvellements: number;
  /** Réponse du moteur à chaque trame reçue (par défaut : un message lisible). */
  reponse: (seq: number) => unknown;
  importerLeve: boolean;
};

/** Faux moteur : `importer` rend un membre du groupe (époque 3) à renouveler ; `creer`, un arrivant. */
function moteur(): { eng: SalonEngine; f: Faux } {
  const f: Faux = { importes: [], crees: [], fondations: [], recues: [], renouvellements: 0, reponse: () => ({ type: "ignore" }), importerLeve: false };
  const salon = (dansLeGroupe: boolean, aRenouveler = dansLeGroupe, nomDuGroupe?: string) => {
    let renouveler = aRenouveler;
    let epoque = dansLeGroupe ? 3 : undefined;
    return {
      annoncer() {},
      remplacerAnnonces() {},
      marquerParti() {},
      marquerExclu() {},
      aRetirer: () => [],
      membres: () => (epoque !== undefined ? [0, 1] : []),
      epoque: () => epoque,
      nom: () => nomDuGroupe,
      keyPackage: () => new Uint8Array(TAILLE_TRAME),
      renouvellementRequis: () => renouveler,
      estV4: () => false,
      entreeEnCours: () => false,
      renouveler() {
        if (!renouveler) throw new Error("commit_en_cours");
        f.renouvellements++;
        renouveler = false;
        epoque = (epoque ?? 0) + 1;
        return [new Uint8Array(TAILLE_TRAME)];
      },
      envoyer() {
        if (renouveler) throw new Error("commit_en_cours");
        return { trame: new Uint8Array(TAILLE_TRAME), id: new Uint8Array(16) };
      },
      exporter: () => new Uint8Array([1, 2, 3]),
      recevoirTrame(_c: ClesSalon, _t: Uint8Array, seq: number) {
        f.recues.push(seq);
        const r = f.reponse(seq);
        if (r instanceof Error) throw r;
        return r;
      },
      empreinte: () => "",
      codeSalon: () => "",
      free() {},
    };
  };
  const eng = {
    Salon: {
      importer(etat: Uint8Array) {
        if (f.importerLeve) throw new Error("etat_illisible");
        f.importes.push(etat.slice());
        return salon(true);
      },
      creer(siege: number, _nonce: Uint8Array, _c: ClesSalon, fonder: boolean, _sGestion?: Uint8Array, nom?: string) {
        f.crees.push(siege);
        f.fondations.push({ fonder, nom });
        // Groupe fondé par le créateur : membre tout de suite, nom dans le groupe (D42-69).
        return fonder ? salon(true, false, nom) : salon(false);
      },
    },
    lireEnTete: () => ({ volatile: false, regle: 0 }),
    cleAcces: () => ({ k: new Uint8Array(32), v: new Uint8Array(32) }),
    jetonGestion: () => new Uint8Array(32),
  } as unknown as SalonEngine;
  return { eng, f };
}

const cles = { kPreuve: () => new Uint8Array(32), free() {} } as unknown as ClesSalon;

function banc(o: { importerLeve?: boolean } = {}) {
  const { h, tout } = horloge();
  const sockets: FauxWS[] = [];
  const m = moteur();
  m.f.importerLeve = o.importerLeve === true;
  const deps: Deps = {
    net: {
      origin: "https://shhgone.test",
      // Seule requête permise : la description (entrée libre, D42-113), absente ici (salon sans
      // description déposée : chemin d'avant, le créateur seul refonde).
      fetch: (async (url: string) => {
        if (String(url).endsWith("/api/rooms/description")) return new Response(null, { status: 204 });
        throw new Error("aucun appel attendu");
      }) as unknown as typeof fetch,
    },
    eng: m.eng,
    ouvrirWS: () => {
      const ws = new FauxWS();
      sockets.push(ws);
      return ws;
    },
    horloge: h,
    alea: (n) => new Uint8Array(n).fill(7),
  };
  const restaurer = () => ClientSalon.restaurer(deps, { kLien: new Uint8Array(32), cles, jeton: JETON, siege: 1, etat: new Uint8Array([1, 2, 3]), dernierSeq: 40, depart: 2, dernierR: 0, nonce: NONCE1 });
  const reprendre = (o: { sGestion?: Uint8Array; nom?: string }) => ClientSalon.reprendre(deps, { kLien: new Uint8Array(32), cles, jeton: JETON, siege: 0, ...o });
  return { restaurer, reprendre, sockets, f: m.f, tout };
}

function accueillir(ws: FauxWS, seq: number, moi: Uint8Array = NONCE1): void {
  ws.recevoir(liste(seq, [[0, NONCE0], [1, moi]]));
  const p = ws.envoyes.find((b) => b[0] === 0x04);
  if (p) ws.recevoir(pong(p.slice(1)));
}

describe("retour sur le même appareil : état MLS gardé", () => {
  it("même identité : reconnexion depuis le dernier rang, rattrapage relu, puis renouvellement", () => {
    const b = banc();
    const c = b.restaurer();
    const evs: EvClient[] = [];
    c.ecouter((e) => evs.push(e));
    expect(b.f.importes).toEqual([new Uint8Array([1, 2, 3])]);
    expect(b.f.crees).toEqual([]); // aucun nouvel état MLS
    expect(c.dansLeGroupe()).toBe(true);
    const ws = b.sockets[0]!;
    ws.ouvrir();
    expect(new TextDecoder().decode(ws.envoyes[0]!.slice(0, 43))).toBe(JETON);
    expect(depuis(ws)).toBe(40n); // pas une reprise (DEPUIS_REPRISE)
    ws.recevoir(liste(41, [[0, NONCE0], [1, NONCE1]]));
    // Rang déjà vu : ignoré ; rangs suivants : relus par le même état.
    ws.recevoir(trame(40, 0));
    ws.recevoir(trame(42, 0));
    ws.recevoir(trame(43, 0));
    expect(b.f.recues).toEqual([42, 43]);
    expect(b.f.renouvellements).toBe(0); // rien avant la fin du rattrapage
    const p = ws.envoyes.find((x) => x[0] === 0x04)!;
    ws.recevoir(pong(p.slice(1)));
    expect(evs.filter((e) => e.k === "restauration")).toEqual([{ k: "restauration", ok: true }]);
    expect(b.f.renouvellements).toBe(1);
    // Le Commit de renouvellement part (trame client 0x01), seul en vol.
    expect(ws.envoyes.filter((x) => x[0] === 0x01)).toHaveLength(1);
  });

  it("siège repris ailleurs pendant l'absence (autre nonce) : reprise, nouvelle identité", () => {
    const b = banc();
    const c = b.restaurer();
    const evs: EvClient[] = [];
    c.ecouter((e) => evs.push(e));
    const ws1 = b.sockets[0]!;
    ws1.ouvrir();
    ws1.recevoir(liste(41, [[0, NONCE0], [1, AUTRE]]));
    expect(evs.some((e) => e.k === "restauration" && !e.ok)).toBe(true);
    expect(c.dansLeGroupe()).toBe(false);
    const ws2 = b.sockets[1]!;
    ws2.ouvrir();
    expect(depuis(ws2)).toBe(DEPUIS_REPRISE);
    accueillir(ws2, 42, AUTRE);
    expect(b.f.crees).toEqual([1]); // identité neuve au même siège
    expect(b.f.renouvellements).toBe(0);
  });

  it("état en retard sur le groupe (epoque_perdue au premier rattrapage) : reprise tout de suite", () => {
    const b = banc();
    b.f.reponse = (seq) => (seq === 42 ? new Error("epoque_perdue") : { type: "ignore" });
    const c = b.restaurer();
    const evs: EvClient[] = [];
    c.ecouter((e) => evs.push(e));
    const ws1 = b.sockets[0]!;
    ws1.ouvrir();
    ws1.recevoir(liste(41, [[0, NONCE0], [1, NONCE1]]));
    ws1.recevoir(trame(42, 0));
    expect(evs.filter((e) => e.k === "restauration")).toEqual([{ k: "restauration", ok: false }]);
    const ws2 = b.sockets[1]!;
    ws2.ouvrir();
    expect(depuis(ws2)).toBe(DEPUIS_REPRISE);
  });

  // Page rechargée entre l'envoi de notre Commit et son écho : le moteur le dit manqué. Parcours
  // réel, à deux et à trois : web/e2e/salon-etat-garde.test.ts.
  it("notre Commit, parti après la sauvegarde, rejoué en boucle : une seule reprise", () => {
    const b = banc();
    b.f.reponse = (seq) => (seq >= 42 ? new Error("epoque_perdue") : { type: "ignore" });
    const c = b.restaurer();
    const evs: EvClient[] = [];
    c.ecouter((e) => evs.push(e));
    const ws1 = b.sockets[0]!;
    ws1.ouvrir();
    ws1.recevoir(liste(41, [[0, NONCE0], [1, NONCE1]]));
    for (const seq of [42, 43, 44]) ws1.recevoir(trame(seq, 1));
    expect(evs.filter((e) => e.k === "restauration")).toEqual([{ k: "restauration", ok: false }]);
    expect(b.sockets).toHaveLength(2);
    b.sockets[1]!.ouvrir();
    expect(depuis(b.sockets[1]!)).toBe(DEPUIS_REPRISE);
  });

  it("état illisible : restaurer lève, l'appelant passe par une reprise", () => {
    const b = banc({ importerLeve: true });
    expect(() => b.restaurer()).toThrow("etat_illisible");
    expect(b.sockets).toHaveLength(0);
  });

  it("exporterEtat : rien avant la fin du rattrapage ; ensuite l'état et de quoi revenir", () => {
    const b = banc();
    const c = b.restaurer();
    expect(c.exporterEtat()).toBeNull();
    const ws = b.sockets[0]!;
    ws.ouvrir();
    accueillir(ws, 41);
    const e = c.exporterEtat()!;
    expect(e).not.toBeNull();
    expect(e.jeton).toBe(JETON);
    expect(e.siege).toBe(1);
    // Dernier rang REÇU (40, celui de l'état relu) : l'accueil 0x0D ne prend pas de rang
    // (PREND_UN_RANG) ; garder 41 sauterait ce rang au prochain retour, garder 40 le fait resservir.
    expect(e.dernierSeq).toBe(40);
    expect(e.nonce).toEqual(NONCE1);
    expect(e.etat).toEqual(new Uint8Array([1, 2, 3]));
  });

  // Défaut du 6 décembre (salons-rejoints.spec.ts) : la page quittée tôt, l'état n'avait pas été
  // gardé ; la page écrit maintenant à la fin du rattrapage, sans attendre (cadence-etat.ts).
  it("fin du rattrapage annoncée (« rattrape ») : l'état sûr peut être écrit tout de suite", () => {
    const b = banc();
    const c = b.restaurer();
    const evs: EvClient[] = [];
    c.ecouter((e) => evs.push(e));
    const ws = b.sockets[0]!;
    ws.ouvrir();
    ws.recevoir(liste(41, [[0, NONCE0], [1, NONCE1]]));
    expect(evs.some((e) => e.k === "rattrape")).toBe(false);
    expect(c.exporterEtat()).toBeNull();
    const p = ws.envoyes.find((x) => x[0] === 0x04)!;
    ws.recevoir(pong(p.slice(1)));
    expect(evs.filter((e) => e.k === "rattrape")).toHaveLength(1);
  });

  // Défaut du 6 décembre : le créateur revenu sans état gardé (page quittée moins d'une seconde
  // après l'entrée), seul, refondait le groupe SANS le nom ; le membre entré ensuite voyait
  // « Salon ». Le nom gardé dans « Salons » est remis dans le groupe refondé.
  it("créateur revenu sans état gardé, seul, sans description déposée : le groupe refondé porte le nom gardé", async () => {
    const b = banc();
    const c = b.reprendre({ sGestion: new Uint8Array(32).fill(5), nom: "Équipe" });
    const evs: EvClient[] = [];
    c.ecouter((e) => evs.push(e));
    const ws = b.sockets[0]!;
    ws.ouvrir();
    expect(depuis(ws)).toBe(DEPUIS_REPRISE);
    ws.recevoir(liste(41, [[0, NONCE0]]));
    // Deux pongs : l'accueil connu en entier (identité), puis rejoué.
    for (let i = 0; i < 2; i++) ws.recevoir(pong(ws.envoyes.filter((x) => x[0] === 0x04).at(-1)!.slice(1)));
    await new Promise((r) => setTimeout(r, 0)); // lecture de la description (aucune : 204)
    expect(c.dansLeGroupe()).toBe(true);
    expect(b.f.fondations.at(-1)).toEqual({ fonder: true, nom: "Équipe" });
    expect(c.nom).toBe("Équipe");
    expect(evs.some((e) => e.k === "nom" && e.nom === "Équipe")).toBe(true);
  });

  it("membre revenu sans état gardé : le nom gardé n'est jamais mis dans un groupe (seul le créateur fonde)", async () => {
    const b = banc();
    const c = b.reprendre({ nom: "Équipe" });
    const ws = b.sockets[0]!;
    ws.ouvrir();
    ws.recevoir(liste(41, [[0, NONCE0], [1, NONCE1]]));
    for (let i = 0; i < 2; i++) ws.recevoir(pong(ws.envoyes.filter((x) => x[0] === 0x04).at(-1)!.slice(1)));
    await new Promise((r) => setTimeout(r, 0)); // lecture de la description (aucune : 204)
    expect(b.f.fondations.every((x) => !x.fonder && x.nom === undefined)).toBe(true);
    expect(c.nom).toBeUndefined();
  });
});
