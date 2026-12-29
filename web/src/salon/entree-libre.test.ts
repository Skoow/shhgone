// Salon à entrée libre (conception 2026-12-08-salon-entree-libre-design.md, D42-113), côté
// client : entrée par la description sans aucun membre en ligne, course perdue, salon sans
// description (chemin d'avant), dépôts de la description et de la clé de retour, rotation par
// colis, renouvellement sans refondation. Faux WebSocket, fausse horloge, faux moteur, faux
// serveur HTTP : seul client.ts est éprouvé ici ; le parcours réel est dans les tests e2e.
import { describe, expect, it } from "vitest";
import { ClientSalon, ENVOI_MS, type Deps, type EvClient, type Horloge, type WsLike } from "./client";
import type { Entree } from "./api";
import type { ClesSalon, SalonEngine } from "./engine";

const JETON = "A".repeat(43);
const NONCE0 = new Uint8Array(16).fill(1);
const NONCE1 = new Uint8Array(16).fill(2);
const NONCE2 = new Uint8Array(16).fill(3);
const TAILLE_TRAME = 4140;
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");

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
  const attentes: { ms: number; f: () => void }[] = [];
  let t = 0;
  const h: Horloge = {
    maintenant: () => t,
    plus_tard: (ms, f) => {
      const a = { ms, f };
      attentes.push(a);
      return () => {
        const i = attentes.indexOf(a);
        if (i >= 0) attentes.splice(i, 1);
      };
    },
  };
  return { h, avancer: (ms: number) => void (t += ms), attentes, tout: () => attentes.splice(0).forEach((a) => a.f()) };
}

const u64 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer).setBigUint64(o, BigInt(v));
function enr(type: number, seq: number, n: number): Uint8Array {
  const b = new Uint8Array(9 + n);
  b[0] = type;
  u64(b, 1, seq);
  return b;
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
function trame(seq: number, siege: number, octet = 0): Uint8Array {
  const b = enr(0x01, seq, 1 + 8 + TAILLE_TRAME);
  b[9] = siege;
  b[18] = octet;
  return b;
}
function exclusion(seq: number, siege: number | undefined, r: number): Uint8Array {
  const b = enr(0x09, seq, 1 + 16 + 4);
  b[9] = siege ?? 0xff;
  new DataView(b.buffer).setUint32(26, r);
  return b;
}
function reglages(seq: number, depart: number): Uint8Array {
  const b = enr(0x10, seq, 8 + 4 + 1);
  u64(b, 9, depart);
  return b;
}
function description(seq: number, rD: number): Uint8Array {
  const b = enr(0x12, seq, 8);
  u64(b, 9, rD);
  return b;
}
function arrivee(type: number, seq: number, siege: number, nonce: Uint8Array): Uint8Array {
  const b = enr(type, seq, 17);
  b[9] = siege;
  b.set(nonce, 10);
  return b;
}
/** Siège en ligne (0x07). */
function presence(siege: number): Uint8Array {
  const b = enr(0x07, 0, 10);
  b[9] = siege;
  b[10] = 1;
  return b;
}
/** Pong du dernier ping envoyé. */
function pongDe(ws: FauxWS): Uint8Array {
  const b = enr(0x08, 0, 8);
  b.set(ws.envoyes.filter((x) => x[0] === 0x04).at(-1)!.slice(1), 9);
  return b;
}
const vide = () => new Promise((r) => setTimeout(r, 0));

/** Faux moteur v4 : `etat.membre` dit si le salon est dans le groupe ; tout est noté. */
function moteur() {
  const journal: string[] = [];
  const nonces: Uint8Array[] = [];
  const etat = { membre: false, externe: false, v4: true, panne: false, membres: [0, 1, 2], recevoir: (_t: Uint8Array, _seq: number): unknown => ({ type: "ignore" }) };
  let generation = 0;
  const salon = (g: number) => ({
    annoncer() {},
    remplacerAnnonces() {},
    marquerParti() {},
    marquerExclu(s: number | undefined, r: number) {
      journal.push(`exclu ${s} ${r}`);
    },
    aRetirer: () => [],
    membres: () => (etat.membre ? etat.membres : []),
    epoque: () => (etat.membre ? 3 : undefined),
    estV4: () => etat.v4 && etat.membre,
    ajouter: () => (journal.push("ajouter"), { commit: [new Uint8Array(TAILLE_TRAME)] }),
    ajouterPlusieurs: () => (journal.push("ajouter"), { commit: [new Uint8Array(TAILLE_TRAME)] }),
    entreeEnCours: () => etat.externe,
    keyPackage: () => {
      journal.push("keyPackage");
      return new Uint8Array(TAILLE_TRAME);
    },
    entrerParDescription(_c: ClesSalon, rD: number, blob: Uint8Array) {
      if (blob[0] === 2) throw new Error("description_invalide");
      journal.push(`entrer ${g} ${rD} ${blob[0]}`);
      etat.externe = true;
      return [new Uint8Array(TAILLE_TRAME).fill(0xee)];
    },
    recevoirTrame(_c: ClesSalon, t: Uint8Array, seq: number) {
      journal.push(`trame ${g} ${seq} ${t[0]}`);
      const r = etat.recevoir(t, seq);
      if (r instanceof Error) throw r;
      return r;
    },
    description(_c: ClesSalon, profils: unknown[]) {
      journal.push(`description ${g} ${profils.length}`);
      return { rD: 40 + g, blob: new Uint8Array(65536).fill(g) };
    },
    cleRetourSignee: (graine: Uint8Array) => {
      journal.push(`retour ${graine[0]}`);
      return new Uint8Array(1312).fill(graine[0]! + 1);
    },
    profilsEntree: () => [{ siege: 2, pseudo: "Zoé", couleur: 1, sig: new Uint8Array(64) }],
    ouvrirColis(graine: Uint8Array, colis: Uint8Array) {
      journal.push(`colis ${graine[0]} ${colis[0]}`);
      return { n: colis[0]!, kMaitre: new Uint8Array(32).fill(8) };
    },
    rejoindreRotation(_c: ClesSalon, n: number) {
      journal.push(`rejoindreRotation ${n}`);
      etat.membre = false;
      etat.externe = false;
      return salon(++generation);
    },
    preparerRotation(_c: ClesSalon, n: number) {
      journal.push(`preparerRotation ${n}`);
      return salon(++generation);
    },
    colis(exclu: number | undefined, siege: number, _n: Uint8Array, corps: Uint8Array, r: number) {
      if (corps[0] === 0) throw new Error("colis_invalide");
      journal.push(`faireColis ${exclu} ${siege} ${r}`);
      return new Uint8Array(1236).fill(siege);
    },
    envoyer(_c: ClesSalon, e: { message: { k: string } }) {
      if (etat.panne) throw new Error("salon_casse");
      journal.push(`envoyer ${e.message.k}`);
      return { trame: new Uint8Array(TAILLE_TRAME), id: new Uint8Array(16) };
    },
    empreinte: () => "",
    codeSalon: () => "",
    renouvellementRequis: () => false,
    nom: () => undefined,
    free() {},
  });
  const eng = {
    Salon: {
      creer(siege: number, nonce: Uint8Array, _c: ClesSalon, fonder: boolean) {
        nonces.push(nonce);
        journal.push(`creer ${siege} ${fonder}`);
        if (fonder) etat.membre = true;
        return salon(generation);
      },
    },
    lireEnTete: () => ({ volatile: false, regle: 0 }),
    cleAcces: () => ({ k: new Uint8Array(32), v: new Uint8Array(32) }),
    jetonGestion: () => new Uint8Array(32).fill(4),
    clesDepuisMaitre: () => ({ free() {} }),
  } as unknown as SalonEngine;
  return { eng, journal, nonces, etat };
}

type Requete = { methode: string; chemin: string; corps: unknown };

const CLES = { kPreuve: () => new Uint8Array(32), free() {} } as unknown as ClesSalon;
type Reponses = Record<string, [number, unknown] | [number, unknown][]>;

/** Faux serveur HTTP : `reponses[chemin]` rend [statut, corps] (ou une suite, consommée dans l'ordre). */
function reglage(o: { reponses?: Reponses }) {
  const { h, avancer, attentes, tout } = horloge();
  const sockets: FauxWS[] = [];
  const requetes: Requete[] = [];
  const m = moteur();
  const reponses = o.reponses ?? {};
  const deps: Deps = {
    net: {
      origin: "https://shhgone.test",
      fetch: (async (url: string, init?: RequestInit) => {
        const chemin = String(url).replace("https://shhgone.test/api/rooms", "");
        requetes.push({ methode: init?.method ?? "GET", chemin, corps: init?.body ? JSON.parse(String(init.body)) : undefined });
        const cle = `${init?.method ?? "GET"} ${chemin}`;
        let r = reponses[cle] ?? [200, {}];
        if (Array.isArray(r[0])) r = (r as [number, unknown][]).length > 1 ? (r as [number, unknown][]).shift()! : (r as [number, unknown][])[0]!;
        const [statut, corps] = r as [number, unknown];
        return new Response(statut === 204 ? null : JSON.stringify(corps), { status: statut });
      }) as typeof fetch,
    },
    eng: m.eng,
    ouvrirWS: () => {
      const ws = new FauxWS();
      sockets.push(ws);
      return ws;
    },
    horloge: h,
    alea: (n) => new Uint8Array(n).fill(7),
    carnet: () => [{ siege: 1, pseudo: "Moi", couleur: 0, sig: new Uint8Array(64) }],
  };
  return { deps, avancer, attentes, tout, sockets, requetes, m };
}

function banc(o: { siege?: number; createur?: boolean; reponses?: Reponses } = {}) {
  const { deps, avancer, attentes, tout, sockets, requetes, m } = reglage(o);
  const siege = o.siege ?? 1;
  const entree: Entree = { jeton: JETON, siege, seq: 2, nonce: siege === 0 ? NONCE0 : NONCE1, expiresInS: 3600, maxMembers: 4, budgetLeft: 0, appels: false };
  const c = ClientSalon.ouvrir(
    deps,
    { kLien: new Uint8Array(32), cles: CLES, sGestion: o.createur ? new Uint8Array(32).fill(5) : undefined, creerGroupe: o.createur, graineRetour: new Uint8Array(32).fill(9) },
    entree,
  );
  const evs: EvClient[] = [];
  c.ecouter((e) => evs.push(e));
  const ws = sockets[0]!;
  ws.ouvrir();
  /** Accueil au rang seq puis pong : rattrapage fini. */
  const accueillir = (seq: number) => {
    ws.recevoir(liste(seq, [[0, NONCE0], [1, NONCE1], [2, NONCE2]]));
    const p = ws.envoyes.find((b) => b[0] === 0x04)!;
    const pong = new Uint8Array(17);
    pong[0] = 0x08;
    pong.set(p.slice(1), 9);
    ws.recevoir(pong);
  };
  const trames = () => ws.envoyes.filter((b) => b[0] === 0x01);
  return { c, ws, sockets, m, evs, requetes, avancer, attentes, tout, accueillir, trames };
}

const DESC = (rD: number, octet = 1): [number, unknown] => [200, { r_d: rD, description: b64(new Uint8Array(65536).fill(octet)) }];

describe("entrée libre : arrivant", () => {
  it("personne en ligne : la description suffit ; external commit envoyé, aucun KeyPackage ; à l'écho, description et clé de retour déposées, carnet lu, « prêt »", async () => {
    const b = banc({ reponses: { "GET /description": DESC(5) } });
    b.accueillir(6);
    await vide();
    expect(b.m.journal).toContain("entrer 0 5 1");
    expect(b.m.journal).not.toContain("keyPackage");
    expect(b.trames()).toHaveLength(1);
    expect(b.trames()[0]![1]).toBe(0xee);
    // Écho de notre Commit : membre.
    b.m.etat.recevoir = () => {
      b.m.etat.membre = true;
      b.m.etat.externe = false;
      return { type: "entree", rejoues: [] };
    };
    b.ws.recevoir(trame(7, 1));
    await vide();
    await vide();
    expect(b.c.dansLeGroupe()).toBe(true);
    const carnet = b.evs.find((e) => e.k === "carnet");
    expect(carnet).toMatchObject({ k: "carnet", seq: 7, profils: [{ siege: 2, pseudo: "Zoé" }] });
    const puts = b.requetes.filter((r) => r.methode === "PUT").map((r) => r.chemin);
    expect(puts).toEqual(expect.arrayContaining(["/description", "/return-key"]));
    expect(b.requetes.find((r) => r.chemin === "/description" && r.methode === "PUT")!.corps).toMatchObject({ r_d: 40 });
    // La graine passée au client signe la clé de retour ; elle n'est jamais envoyée telle quelle.
    expect(b.m.journal).toContain("retour 9");
    expect(JSON.stringify(b.requetes)).not.toContain(b64(new Uint8Array(32).fill(9)));
    expect(b.evs.some((e) => e.k === "pret")).toBe(true);
    expect(b.c.pret).toBe(true);
  });

  it("message d'avant notre entrée, illisible : ignoré ; plus tard, le même refus refait l'identité", async () => {
    const b = banc({ reponses: { "GET /description": DESC(5) } });
    b.m.etat.membres = [0, 1];
    b.accueillir(6);
    await vide();
    b.m.etat.recevoir = () => {
      b.m.etat.membre = true;
      b.m.etat.externe = false;
      return { type: "entree", rejoues: [] };
    };
    b.ws.recevoir(trame(7, 1));
    b.m.etat.recevoir = () => new Error("epoque_perdue");
    b.ws.recevoir(trame(8, 0));
    await vide();
    expect(b.sockets).toHaveLength(1);
    b.avancer(10_000);
    b.ws.recevoir(trame(9, 0));
    await vide();
    expect(b.sockets).toHaveLength(2); // reprise : nouvelle connexion, nouvelle identité
  });

  it("course perdue (entree_perdue) : nouvelle lecture après un délai tiré dans [0, 500] ms", async () => {
    const b = banc({ reponses: { "GET /description": [DESC(5), DESC(7), DESC(7)] } });
    b.accueillir(6);
    await vide();
    b.m.etat.recevoir = () => {
      b.m.etat.externe = false;
      return new Error("entree_perdue");
    };
    b.ws.recevoir(trame(7, 2));
    const delai = b.attentes.at(-1)!;
    expect(delai.ms).toBeGreaterThanOrEqual(0);
    expect(delai.ms).toBeLessThanOrEqual(500);
    const avant = b.requetes.filter((r) => r.chemin === "/description").length;
    b.attentes.splice(0).forEach((a) => a.ms <= 500 && a.f());
    await vide();
    expect(b.requetes.filter((r) => r.chemin === "/description").length).toBe(avant + 1);
    expect(b.m.journal.filter((l) => l.startsWith("entrer "))).toHaveLength(2);
    // Perdue encore et description inchangée : rien n'est renvoyé, la prochaine est attendue.
    b.ws.recevoir(trame(8, 1));
    b.attentes.splice(0).forEach((a) => a.ms <= 500 && a.f());
    await vide();
    expect(b.m.journal.filter((l) => l.startsWith("entrer "))).toHaveLength(2);
    expect(b.attentes.some((a) => a.ms === 10_000)).toBe(true);
  });

  it("reprise : le 0x0D porte notre ancienne arrivée, le 0x0A la nouvelle ; identité née à la nouvelle, aucune trame de l'accueil perdue", async () => {
    const { deps, sockets, m } = reglage({ reponses: { "GET /description": DESC(5) } });
    const c = ClientSalon.reprendre(deps, { kLien: new Uint8Array(32), cles: CLES, jeton: JETON, siege: 1 });
    const evs: EvClient[] = [];
    c.ecouter((e) => evs.push(e));
    const ws = sockets[0]!;
    ws.ouvrir();
    ws.recevoir(liste(5, [[0, NONCE0], [1, NONCE1]]));
    ws.recevoir(trame(6, 0, 0xab));
    ws.recevoir(arrivee(0x0a, 7, 1, NONCE2));
    ws.recevoir(trame(8, 0, 0xcd));
    expect(m.journal.filter((l) => l.startsWith("creer "))).toEqual([]);
    ws.recevoir(pongDe(ws));
    expect(m.nonces).toEqual([NONCE2]);
    expect(m.journal).toEqual(expect.arrayContaining(["trame 0 6 171", "trame 0 8 205"]));
    ws.recevoir(pongDe(ws));
    await vide();
    expect(m.journal).toContain("entrer 0 5 1");
    expect(evs.filter((e) => e.k === "liste")).toHaveLength(1);
  });

  it("reprise : siège pris après la description (absent du 0x0D) : identité née au 0x0A", async () => {
    const { deps, sockets, m } = reglage({ reponses: { "GET /description": DESC(5) } });
    ClientSalon.reprendre(deps, { kLien: new Uint8Array(32), cles: CLES, jeton: JETON, siege: 1 });
    const ws = sockets[0]!;
    ws.ouvrir();
    ws.recevoir(liste(5, [[0, NONCE0]]));
    ws.recevoir(arrivee(0x02, 6, 1, NONCE1));
    ws.recevoir(arrivee(0x0a, 7, 1, NONCE2));
    ws.recevoir(pongDe(ws));
    ws.recevoir(pongDe(ws));
    await vide();
    expect(m.nonces).toEqual([NONCE2]);
    expect(m.journal).toContain("entrer 0 5 1");
  });

  it("entrées toujours refusées : 50 nouveaux essais, puis fin « entree_refusee », jamais une boucle", async () => {
    const b = banc({ reponses: { "GET /description": Array.from({ length: 80 }, (_, i) => DESC(5 + i)) } });
    b.accueillir(6);
    await vide();
    b.m.etat.recevoir = () => {
      b.m.etat.externe = false;
      return new Error("entree_perdue");
    };
    for (let i = 0; i < 60; i++) {
      b.ws.recevoir(trame(7 + i, 1));
      b.attentes.splice(0).forEach((a) => a.ms <= 500 && a.f());
      await vide();
    }
    expect(b.m.journal.filter((l) => l.startsWith("entrer "))).toHaveLength(51);
    expect(b.evs.at(-1)).toEqual({ k: "fin", raison: "entree_refusee" });
  });

  it("description illisible : relue au 0x12 suivant, sans attendre 10 s", async () => {
    const b = banc({ reponses: { "GET /description": [DESC(5, 2), DESC(6, 1)] } });
    b.accueillir(6);
    await vide();
    expect(b.m.journal.some((l) => l.startsWith("entrer "))).toBe(false);
    expect(b.attentes.some((a) => a.ms === 10_000)).toBe(true);
    b.ws.recevoir(description(6, 6));
    await vide();
    expect(b.m.journal).toContain("entrer 0 6 1");
    expect(b.attentes.some((a) => a.ms === 10_000)).toBe(false);
  });

  it("salon sans description (ouvert avant l'entrée libre) : KeyPackage publié comme avant ; un 0x12 relance l'entrée libre", async () => {
    const b = banc({ reponses: { "GET /description": [[204, null], DESC(8)] } });
    b.accueillir(6);
    await vide();
    expect(b.m.journal).toContain("keyPackage");
    expect(b.m.journal.some((l) => l.startsWith("entrer "))).toBe(false);
    b.ws.recevoir(description(6, 8));
    await vide();
    expect(b.m.journal).toContain("entrer 0 8 1");
  });

  it("un arrivant n'est jamais ajouté par Welcome dans un groupe v4 (aucun Commit d'ajout)", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": [204, null] } });
    b.accueillir(6);
    await vide();
    // Le créateur a déposé (description absente) ; un KeyPackage reçu ne déclenche aucun ajout.
    b.m.etat.recevoir = () => ({ type: "keyPackage", octets: new Uint8Array(10) });
    b.m.etat.membres = [0]; // le siège 1 n'est pas encore dans le groupe
    b.ws.recevoir(presence(0));
    b.ws.recevoir(presence(1));
    const avant = b.trames().length;
    b.ws.recevoir(trame(7, 1));
    expect(b.trames().length).toBe(avant);
    expect(b.m.journal).not.toContain("ajouter");
  });
});

describe("entrée libre : créateur", () => {
  it("création : description (aucune) et clé de retour déposées à la fin du rattrapage, puis « prêt »", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": [204, null] } });
    expect(b.c.pret).toBe(false);
    b.accueillir(3);
    await vide();
    await vide();
    const puts = b.requetes.filter((r) => r.methode === "PUT").map((r) => r.chemin);
    expect(puts.sort()).toEqual(["/description", "/return-key"]);
    expect(b.evs.filter((e) => e.k === "pret")).toHaveLength(1);
    expect(b.c.pret).toBe(true);
  });

  it("clé de retour refusée par le serveur : jamais « prêt »", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": [204, null], "PUT /return-key": [500, { error: "internal" }] } });
    b.accueillir(3);
    await vide();
    await vide();
    expect(b.requetes.some((r) => r.chemin === "/return-key")).toBe(true);
    expect(b.evs.some((e) => e.k === "pret")).toBe(false);
    expect(b.c.pret).toBe(false);
  });

  it("moteur tombé en panne pendant un envoi : la discussion le dit, elle ne reste pas ouverte sans effet", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": [204, null] } });
    b.accueillir(3);
    await vide();
    await vide();
    b.m.etat.panne = true;
    b.c.envoyer({ k: "texte", x: "salut" }, 0);
    await vide();
    expect(b.evs.at(-1)).toEqual({ k: "fin", raison: "interrompu" });
  });

  it("description à jour (R_d ≥ notre époque) : rien n'est redéposé", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": DESC(5) } });
    b.accueillir(6);
    await vide();
    await vide();
    expect(b.requetes.filter((r) => r.methode === "PUT" && r.chemin === "/description")).toHaveLength(0);
  });

  it("dépôt de la description refusé (cadence) : refait 4 à 6 s plus tard", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": [204, null], "PUT /description": [[429, { error: "rate" }], [200, {}]] } });
    b.accueillir(6);
    await vide();
    await vide();
    const depots = () => b.requetes.filter((r) => r.methode === "PUT" && r.chemin === "/description").length;
    expect(depots()).toBe(1);
    b.attentes.splice(0).forEach((a) => a.ms >= 4_000 && a.ms <= 6_000 && a.f());
    await vide();
    expect(depots()).toBe(2);
  });

  it("notre carnet accepté (pseudonyme donné après le dépôt) : description redéposée à la même époque, carnet à jour ; autre message : rien", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": DESC(40) } });
    b.accueillir(6);
    await vide();
    await vide();
    const depots = () => b.requetes.filter((r) => r.methode === "PUT" && r.chemin === "/description");
    expect(depots()).toHaveLength(0);
    const accuse = (seq: number) => enr(0x0f, seq, 0);
    b.c.envoyer({ k: "texte", texte: "x" } as never, 0);
    b.ws.recevoir(accuse(7));
    await vide();
    expect(depots()).toHaveLength(0);
    b.c.envoyer({ k: "carnet", p: [] } as never, 0);
    b.ws.recevoir(accuse(8));
    await vide();
    await vide();
    expect(depots()).toHaveLength(1);
    expect(depots()[0]!.corps).toMatchObject({ r_d: 40 });
  });

  it("renouvellement (0x10) en v4 : aucun groupe recréé, la description est redéposée", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": DESC(5) } });
    b.accueillir(6);
    await vide();
    await vide();
    const creations = b.m.journal.filter((l) => l.startsWith("creer ")).length;
    b.ws.recevoir(reglages(6, 6));
    await vide();
    expect(b.m.journal.filter((l) => l.startsWith("creer ")).length).toBe(creations);
    expect(b.evs.some((e) => e.k === "renouvellement")).toBe(true);
    expect(b.c.dansLeGroupe()).toBe(true);
    expect(b.requetes.filter((r) => r.methode === "PUT" && r.chemin === "/description").length).toBe(1);
  });

  it("rotation : colis pour chaque clé de retour valable, jamais pour l'exclu ni pour soi ; sièges sans colis listés ; G' adopté au 0x09", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": DESC(5) } });
    b.accueillir(6);
    await vide();
    const cles = { free() {} } as unknown as ClesSalon;
    const k = (o: number) => new Uint8Array(1312).fill(o);
    const p = b.c.preparerRotationV4(1, cles, new Uint8Array(32).fill(8), new Uint8Array(32).fill(6), 2, [
      { siege: 0, nonce: NONCE0, cle: k(1) },
      { siege: 1, nonce: NONCE1, cle: k(0) }, // signature refusée par le moteur
      { siege: 2, nonce: NONCE2, cle: k(1) }, // l'exclu
    ]);
    expect(p.colis).toEqual([]);
    expect(p.sansColis).toEqual([1]);
    expect(p.description.length).toBe(65536);
    const p2 = b.c.preparerRotationV4(1, cles, new Uint8Array(32).fill(8), new Uint8Array(32).fill(6), undefined, [{ siege: 1, nonce: NONCE1, cle: k(1) }]);
    expect(p2.colis.map((c) => c.siege)).toEqual([1]);
    expect(p2.sansColis).toEqual([2]);
    b.ws.recevoir(exclusion(7, undefined, 1));
    await vide();
    const rot = b.evs.find((e) => e.k === "rotation");
    expect(rot).toBeDefined();
    expect(b.c.dansLeGroupe()).toBe(true);
    // Aucun message `rotation` dans l'ancien groupe : la clé ne voyage que dans les colis.
    expect(b.trames().length).toBe(0);
  });
});

describe("entrée libre : membre restant après une rotation", () => {
  function membre(reponses: Record<string, [number, unknown] | [number, unknown][]>) {
    const b = banc({ reponses: { "GET /description": DESC(5), ...reponses } });
    b.m.etat.membre = true; // état gardé : déjà dans le groupe v4
    b.accueillir(6);
    return b;
  }

  it("au 0x09 : colis ouvert, nouvelles clés, trames tamponnées rejouées, entrée par la nouvelle description (aucun geste)", async () => {
    const colis = new Uint8Array(1236).fill(1);
    const b = membre({ "GET /parcel": [200, { parcel: b64(colis) }] });
    await vide();
    b.ws.recevoir(exclusion(7, 2, 1));
    b.ws.recevoir(trame(8, 0, 0xaa)); // déjà du nouveau groupe : tamponnée
    expect(b.m.journal.some((l) => l.startsWith("trame ") && l.endsWith(" 8 170"))).toBe(false);
    await vide();
    await vide();
    expect(b.m.journal).toContain("colis 9 1");
    expect(b.m.journal).toContain("rejoindreRotation 1");
    expect(b.m.journal).toContain("trame 1 8 170");
    expect(b.evs.find((e) => e.k === "rotation")).toBeDefined();
    await vide();
    expect(b.m.journal.some((l) => l.startsWith("entrer 1 "))).toBe(true);
    expect(b.c.fini).toBe(false);
  });

  it("lecture du colis coupée (500) : refaite 10 s plus tard, puis l'entrée se fait", async () => {
    const b = membre({ "GET /parcel": [[500, { error: "internal" }], [200, { parcel: b64(new Uint8Array(1236).fill(1)) }]] });
    await vide();
    b.ws.recevoir(exclusion(7, 2, 1));
    await vide();
    await vide();
    expect(b.m.journal).not.toContain("rejoindreRotation 1");
    b.attentes.filter((a) => a.ms === 10_000).forEach((a) => a.f());
    await vide();
    await vide();
    expect(b.m.journal).toContain("rejoindreRotation 1");
    expect(b.c.fini).toBe(false);
  });

  it("aucun colis (clé de retour jamais publiée) : « l'invitation a changé »", async () => {
    const b = membre({ "GET /parcel": [404, { error: "no_parcel" }] });
    await vide();
    b.ws.recevoir(exclusion(7, 2, 1));
    await vide();
    await vide();
    expect(b.evs.at(-1)).toEqual({ k: "fin", raison: "invitation_changee" });
  });

  it("revenu sans état après une rotation (0x09 vu au rattrapage, aucun colis ouvert) : « l'invitation a changé », jamais une boucle sur la description", async () => {
    const b = banc({ reponses: { "GET /description": DESC(9, 2) } });
    b.ws.recevoir(liste(6, [[0, NONCE0], [1, NONCE1], [2, NONCE2]]));
    b.ws.recevoir(exclusion(7, 2, 1));
    const p = b.ws.envoyes.find((x) => x[0] === 0x04)!;
    const pong = new Uint8Array(17);
    pong[0] = 0x08;
    pong.set(p.slice(1), 9);
    b.ws.recevoir(pong);
    await vide();
    await vide();
    expect(b.m.journal.some((l) => l.startsWith("entrer "))).toBe(false);
    expect(b.evs.at(-1)).toEqual({ k: "fin", raison: "invitation_changee" });
    expect(b.attentes.some((a) => a.ms === 10_000)).toBe(false);
  });

  it("après le colis ouvert, une description illisible n'est pas prise pour une rotation manquée", async () => {
    const colis = new Uint8Array(1236).fill(1);
    const b = membre({ "GET /parcel": [200, { parcel: b64(colis) }], "GET /description": [DESC(5), DESC(9, 2)] });
    await vide();
    b.ws.recevoir(exclusion(7, 2, 1));
    await vide();
    await vide();
    await vide();
    expect(b.m.journal).toContain("rejoindreRotation 1");
    expect(b.c.fini).toBe(false);
    expect(b.attentes.some((a) => a.ms === 10_000)).toBe(true);
  });

  it("colis d'une rotation plus ancienne que le dernier 0x09 : refusé", async () => {
    const vieux = new Uint8Array(1236).fill(1);
    const b = membre({ "GET /parcel": [200, { parcel: b64(vieux) }] });
    await vide();
    b.ws.recevoir(exclusion(7, 2, 2));
    await vide();
    await vide();
    expect(b.m.journal).not.toContain("rejoindreRotation 1");
    expect(b.evs.at(-1)).toEqual({ k: "fin", raison: "invitation_changee" });
  });

  const deux = (): [number, unknown][] => [1, 2].map((n) => [200, { parcel: b64(new Uint8Array(1236).fill(n)) }]);

  it("deuxième rotation annoncée pendant la lecture du colis : le colis suivant est lu", async () => {
    const b = membre({ "GET /parcel": deux() });
    await vide();
    b.ws.recevoir(exclusion(7, 2, 1));
    b.ws.recevoir(exclusion(8, undefined, 2));
    for (let i = 0; i < 4; i++) await vide();
    expect(b.m.journal).toContain("rejoindreRotation 2");
    expect(b.c.fini).toBe(false);
  });

  it("deuxième rotation annoncée avant d'être rentré dans le nouveau groupe : son colis est lu", async () => {
    const b = membre({ "GET /parcel": deux() });
    await vide();
    b.ws.recevoir(exclusion(7, 2, 1));
    for (let i = 0; i < 3; i++) await vide();
    expect(b.m.journal).toContain("rejoindreRotation 1");
    b.ws.recevoir(exclusion(8, undefined, 2));
    for (let i = 0; i < 3; i++) await vide();
    expect(b.m.journal).toContain("rejoindreRotation 2");
  });
});

describe("réponse d'une exclusion perdue", () => {
  /** Rotation 1 préparée, réponse perdue : connexion neuve, accueil avec ou sans son 0x09. */
  async function perdue(appliquee: boolean) {
    const r = reglage({ reponses: { "GET /description": DESC(5) } });
    const c = ClientSalon.ouvrir(
      r.deps,
      { kLien: new Uint8Array(32), cles: CLES, sGestion: new Uint8Array(32).fill(5), creerGroupe: true, graineRetour: new Uint8Array(32).fill(9) },
      { jeton: JETON, siege: 0, seq: 2, nonce: NONCE0, expiresInS: 3600, maxMembers: 4, budgetLeft: 0, appels: false },
    );
    const evs: EvClient[] = [];
    c.ecouter((e) => evs.push(e));
    const accueil = (i: number, ...suite: Uint8Array[]) => {
      const ws = r.sockets[i]!;
      ws.ouvrir();
      ws.recevoir(liste(6, [[0, NONCE0], [1, NONCE1]]));
      for (const x of suite) ws.recevoir(x);
      ws.recevoir(pongDe(ws));
    };
    accueil(0);
    c.preparerRotationV4(1, { free() {} } as unknown as ClesSalon, new Uint8Array(32).fill(8), new Uint8Array(32).fill(6), undefined, []);
    const p = c.rotationAppliquee(1);
    expect(r.sockets).toHaveLength(2);
    accueil(1, ...(appliquee ? [exclusion(7, undefined, 1)] : []));
    return { rendu: await p, evs, c };
  }

  it("appliquée par le serveur : dite telle, la nouvelle invitation est adoptée", async () => {
    const { rendu, evs } = await perdue(true);
    expect(rendu).toBe(true);
    expect(evs.some((e) => e.k === "rotation")).toBe(true);
  });

  it("deux demandes à la fois : les deux ont leur réponse", async () => {
    const { c } = await perdue(false);
    const p = [c.rotationAppliquee(1), c.rotationAppliquee(1)];
    c.fermer();
    expect(await Promise.all(p)).toEqual([false, false]);
  });

  it("jamais arrivée au serveur : dite telle", async () => {
    const { rendu, evs } = await perdue(false);
    expect(rendu).toBe(false);
    expect(evs.some((e) => e.k === "rotation")).toBe(false);
  });
});

describe("entrée libre : réseau", () => {
  it("entrée refusée faute de place sur le serveur (0x0C) : la même trame repart après le délai", async () => {
    const b = banc({ reponses: { "GET /description": DESC(5) } });
    b.accueillir(6);
    await vide();
    expect(b.trames()).toHaveLength(1);
    b.ws.recevoir(enr(0x0c, 0, 0));
    b.attentes.filter((a) => a.ms === 10_150).forEach((a) => a.f());
    expect(b.trames()).toHaveLength(2);
    expect(b.trames()[1]).toEqual(b.trames()[0]);
  });

  it("lecture de la description ratée : relue après 2,5 s, puis 10 s", async () => {
    const b = banc({ reponses: { "GET /description": [[500, { error: "internal" }], [500, { error: "internal" }], DESC(5)] } });
    b.accueillir(6);
    await vide();
    expect(b.attentes.map((a) => a.ms)).toContain(2_500);
    b.attentes.splice(0).forEach((a) => a.ms === 2_500 && a.f());
    await vide();
    expect(b.attentes.map((a) => a.ms)).toContain(10_000);
    b.attentes.splice(0).forEach((a) => a.ms === 10_000 && a.f());
    await vide();
    expect(b.m.journal).toContain("entrer 0 5 1");
  });

  it("dépôt du carnet à la même époque refusé : refait au dépôt de secours", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": DESC(40), "PUT /description": [[429, { error: "rate" }], [200, {}]] } });
    b.accueillir(6);
    await vide();
    await vide();
    b.c.envoyer({ k: "carnet", p: [] } as never, 0);
    b.ws.recevoir(enr(0x0f, 7, 0));
    await vide();
    await vide();
    const depots = () => b.requetes.filter((r) => r.methode === "PUT" && r.chemin === "/description").length;
    expect(depots()).toBe(1);
    b.attentes.splice(0).forEach((a) => a.ms >= 4_000 && a.ms <= 6_000 && a.f());
    await vide();
    await vide();
    expect(depots()).toBe(2);
  });

  it("trame ralentie puis renvoyée : sa garde de 15 s est réarmée", async () => {
    const b = banc({ siege: 0, createur: true, reponses: { "GET /description": DESC(40) } });
    b.accueillir(6);
    await vide();
    b.c.envoyer({ k: "texte", texte: "x" } as never, 0);
    const n = b.trames().length;
    const ralenti = enr(0x0b, 0, 4);
    new DataView(ralenti.buffer).setUint32(9, 1);
    b.ws.recevoir(ralenti);
    expect(b.attentes.map((a) => a.ms)).not.toContain(ENVOI_MS);
    const i = b.attentes.findIndex((a) => a.ms === 1_150);
    b.attentes.splice(i, 1)[0]!.f();
    expect(b.trames()).toHaveLength(n + 1);
    expect(b.attentes.map((a) => a.ms)).toContain(ENVOI_MS);
  });
});
