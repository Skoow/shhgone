// « Retirer pour tous » (décision du propriétaire du 6 décembre) : le `0x02` du message part tout
// de suite ; ceux de ses modifications partent chacun après son propre délai, tiré par
// crypto.getRandomValues dans [RETRAIT_MIN_MS, RETRAIT_MAX_MS], pour que le serveur ne puisse plus
// les compter ; rien ne part après la fermeture. Faux WebSocket, fausse horloge, faux moteur :
// seul client.ts est éprouvé ici (spécification du salon v3 §21).
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClientSalon, ENVOI_MS, RETRAIT_MAX_MS, RETRAIT_MIN_MS, delaiRetrait, type Deps, type Horloge, type WsLike } from "./client";
import type { ClesSalon, SalonEngine } from "./engine";

const JETON = "A".repeat(43);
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
  couper(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
}

/** Fausse horloge à temps réglable : `avancer` déclenche dans l'ordre ce qui arrive à échéance. */
function horloge() {
  let t = 0;
  let attentes: { at: number; f: () => void }[] = [];
  const h: Horloge = {
    maintenant: () => t,
    plus_tard: (ms, f) => {
      const a = { at: t + ms, f };
      attentes.push(a);
      return () => {
        attentes = attentes.filter((x) => x !== a);
      };
    },
  };
  const avancer = (ms: number) => {
    const fin = t + ms;
    for (;;) {
      const a = attentes.filter((x) => x.at <= fin).sort((x, y) => x.at - y.at)[0];
      if (!a) break;
      attentes = attentes.filter((x) => x !== a);
      t = a.at;
      a.f();
    }
    t = fin;
  };
  return { h, avancer, maintenant: () => t };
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

/** Faux moteur minimal : un membre qui attend son Welcome (aucune trame en vol). */
function moteur(): SalonEngine {
  const salon = {
    annoncer() {},
    remplacerAnnonces() {},
    marquerParti() {},
    marquerExclu() {},
    aRetirer: () => [],
    membres: () => [],
    epoque: () => undefined,
    nom: () => undefined,
    keyPackage: () => new Uint8Array(TAILLE_TRAME),
    renouvellementRequis: () => false,
    estV4: () => false,
    entreeEnCours: () => false,
    renouveler: () => [],
    envoyer() {
      throw new Error("pas_membre");
    },
    exporter: () => new Uint8Array([1, 2, 3]),
    recevoirTrame: () => ({ type: "ignore" }),
    empreinte: () => "",
    codeSalon: () => "",
    free() {},
  };
  return {
    Salon: { importer: () => salon, creer: () => salon },
    lireEnTete: () => ({ volatile: false, regle: 0 }),
    cleAcces: () => ({ k: new Uint8Array(32), v: new Uint8Array(32) }),
    jetonGestion: () => new Uint8Array(32),
  } as unknown as SalonEngine;
}

const cles = { kPreuve: () => new Uint8Array(32), free() {} } as unknown as ClesSalon;
const NONCE0 = new Uint8Array(16).fill(1);
const NONCE1 = new Uint8Array(16).fill(2);

/** Aléa déterministe qui varie à chaque appel (les délais tirés sont tous distincts). */
function aleaVariable() {
  let k = 0;
  return (n: number) => {
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = (k * 37 + i * 101 + 13) & 0xff;
    k++;
    return b;
  };
}

/** `rattrape` faux : accueil reçu, aucun pong. */
function banc(alea?: Deps["alea"], rattrape = true) {
  const { h, avancer, maintenant } = horloge();
  const sockets: FauxWS[] = [];
  const deps: Deps = {
    net: {
      origin: "https://shhgone.test",
      fetch: (async () => {
        throw new Error("aucun appel attendu");
      }) as unknown as typeof fetch,
    },
    eng: moteur(),
    ouvrirWS: () => {
      const ws = new FauxWS();
      // Chaque envoi relevé aussitôt : l'heure de chaque 0x02 est celle de son envoi.
      const send = ws.send.bind(ws);
      ws.send = (b) => {
        send(b);
        relever();
      };
      sockets.push(ws);
      return ws;
    },
    horloge: h,
    ...(alea ? { alea } : {}),
  };
  /** `0x02` envoyés (toutes connexions), avec l'heure de la fausse horloge. */
  const retraits: { seq: number; t: number }[] = [];
  /** Premier octet de chaque trame envoyée (toutes connexions). */
  const types: number[] = [];
  let ping = new Uint8Array(9);
  const relever = () => {
    for (const s of sockets) {
      for (const b of s.envoyes.splice(0)) {
        types.push(b[0]!);
        if (b[0] === 0x04) ping = b.slice();
        if (b[0] === 0x02) retraits.push({ seq: Number(new DataView(b.buffer, b.byteOffset).getBigUint64(1)), t: maintenant() });
      }
    }
  };
  const c = ClientSalon.reprendre(deps, { kLien: new Uint8Array(32), cles, jeton: JETON, siege: 1 });
  const ws = sockets[0]!;
  ws.ouvrir();
  ws.recevoir(liste(41, [[0, NONCE0], [1, NONCE1]]));
  /** Pong du dernier ping envoyé. */
  const pong = (w: FauxWS) => {
    const b = new Uint8Array(17);
    b[0] = 0x08;
    b.set(ping.slice(1), 9);
    w.recevoir(b);
  };
  // Reprise : un pong pour l'arrivée, un pour la fin du rattrapage.
  if (rattrape) for (let i = 0; i < 2; i++) pong(ws);
  return { c, ws, sockets, avancer, retraits, maintenant, types, pong };
}

afterEach(() => vi.restoreAllMocks());

describe("retraits des modifications étalés", () => {
  it("délai : uniforme dans [5 s, 60 s], bornes atteintes", () => {
    expect(RETRAIT_MIN_MS).toBe(5_000);
    expect(RETRAIT_MAX_MS).toBe(60_000);
    expect(delaiRetrait(() => new Uint8Array(4))).toBe(RETRAIT_MIN_MS);
    expect(delaiRetrait(() => new Uint8Array(4).fill(0xff))).toBe(RETRAIT_MAX_MS);
    expect(delaiRetrait(() => new Uint8Array([0x80, 0, 0, 0]))).toBe(RETRAIT_MIN_MS + Math.floor((RETRAIT_MAX_MS - RETRAIT_MIN_MS + 1) / 2));
  });

  it("le message part tout de suite, ses modifications plus tard, chacune à son heure", () => {
    const b = banc(aleaVariable());
    b.c.retirerPourTous(50, new Uint8Array(16).fill(3), 0);
    b.c.retirerTrames([51, 52, 53, 54]);
    expect(b.retraits).toEqual([{ seq: 50, t: 0 }]);
    b.avancer(RETRAIT_MIN_MS - 1);
    expect(b.retraits).toHaveLength(1); // rien avant 5 s
    b.avancer(RETRAIT_MAX_MS - RETRAIT_MIN_MS + 1);
    expect(b.retraits.map((r) => r.seq).sort()).toEqual([50, 51, 52, 53, 54]);
    const heures = b.retraits.filter((r) => r.seq !== 50).map((r) => r.t);
    for (const t of heures) {
      expect(t).toBeGreaterThanOrEqual(RETRAIT_MIN_MS);
      expect(t).toBeLessThanOrEqual(RETRAIT_MAX_MS);
    }
    expect(new Set(heures).size).toBe(heures.length); // pas toutes au même instant
    b.avancer(10 * RETRAIT_MAX_MS);
    expect(b.retraits).toHaveLength(5); // chacun une seule fois
  });

  it("aléa tiré par crypto.getRandomValues, jamais par Math.random", () => {
    const aleaCrypto = vi.spyOn(crypto, "getRandomValues");
    const hasard = vi.spyOn(Math, "random");
    const b = banc(); // aléa par défaut du client
    aleaCrypto.mockClear();
    b.c.retirerTrames([51, 52]);
    expect(aleaCrypto).toHaveBeenCalledTimes(2);
    b.avancer(RETRAIT_MAX_MS);
    expect(b.retraits.map((r) => r.seq).sort()).toEqual([51, 52]);
    expect(hasard).not.toHaveBeenCalled();
  });

  it("rien ne part après la fermeture", () => {
    const b = banc(aleaVariable());
    b.c.retirerPourTous(50, new Uint8Array(16).fill(3), 0);
    b.c.retirerTrames([51, 52, 53]);
    b.c.fermer();
    b.avancer(10 * RETRAIT_MAX_MS);
    expect(b.retraits).toEqual([{ seq: 50, t: 0 }]);
  });

  it("connexion coupée à l'heure dite : nouvel essai après un nouveau délai, sur la connexion rouverte", () => {
    const b = banc(aleaVariable());
    b.c.retirerTrames([51]);
    b.ws.couper();
    b.avancer(RETRAIT_MAX_MS); // premier essai : connexion rouverte mais pas encore ouverte
    expect(b.retraits).toEqual([]);
    expect(b.sockets.length).toBeGreaterThan(1);
    const neuf = b.sockets.at(-1)!;
    neuf.ouvrir();
    neuf.recevoir(liste(42, [[0, NONCE0], [1, NONCE1]]));
    b.pong(neuf);
    b.pong(neuf);
    b.avancer(RETRAIT_MAX_MS);
    expect(b.retraits.map((r) => r.seq)).toEqual([51]);
    expect(b.retraits[0]!.t).toBeGreaterThanOrEqual(2 * RETRAIT_MIN_MS); // deux délais au moins
  });
});

// Conception du 9 décembre (J2) : « Précédent », le balayage et ‹ ramènent à la liste sans question ;
// la page du salon démontée appelle oublier(), qui ferme la connexion par fermer() : aucun départ
// (0x03) ne part, la place est gardée. Seul « Quitter le salon » (quitter()) l'envoie.
describe("sortir de la page n'est pas quitter le salon", () => {
  it("fermer() : connexion fermée, aucun 0x03, rien après", () => {
    const b = banc(aleaVariable());
    b.c.fermer();
    b.avancer(10 * RETRAIT_MAX_MS);
    expect(b.types).not.toContain(0x03);
    expect(b.ws.readyState).toBe(3);
  });
  it("quitter() : le départ 0x03 part", () => {
    const b = banc(aleaVariable());
    expect(b.c.quitter()).toBe(true);
    expect(b.types).toContain(0x03);
  });
  it("quitter() sans connexion : rien n'est quitté, on peut réessayer", () => {
    const b = banc(aleaVariable());
    b.ws.readyState = 3;
    expect(b.c.quitter()).toBe(false);
    expect(b.c.fini).toBe(false);
  });
});

describe("connexion morte", () => {
  it("reveiller(true) (réseau revenu, longue mise en veille) : connexion renouvelée ; reveiller() : gardée", () => {
    const b = banc(aleaVariable());
    b.c.reveiller();
    expect(b.sockets).toHaveLength(1);
    b.c.reveiller(true);
    expect(b.sockets).toHaveLength(2);
    expect(b.ws.readyState).toBe(3);
    b.c.fermer();
    b.c.reveiller(true);
    expect(b.sockets).toHaveLength(2);
  });

  it("connexion qui ne s'ouvre jamais, ou accueil sans suite : rouverte après 15 s sans rien recevoir", () => {
    expect(ENVOI_MS).toBe(15_000);
    const b = banc(aleaVariable(), false);
    b.avancer(ENVOI_MS - 1);
    expect(b.sockets).toHaveLength(1);
    b.avancer(1 + 1_000);
    expect(b.sockets).toHaveLength(2);
    b.avancer(ENVOI_MS + 2_000); // la seconde ne s'ouvre pas
    expect(b.sockets).toHaveLength(3);
    b.c.fermer();
    b.avancer(600_000);
    expect(b.sockets).toHaveLength(3);
  });

  it("reconnexion : délai tiré entre la moitié et le tout", () => {
    for (const [octet, ms] of [[0, 1_000], [0x80, 750]] as const) {
      const b = banc((n) => new Uint8Array(n).fill(octet, 0, 1));
      b.ws.couper();
      b.avancer(ms - 1);
      expect(b.sockets).toHaveLength(1);
      b.avancer(1);
      expect(b.sockets).toHaveLength(2);
    }
  });

  it("« lu » et « retirer pour tous » pendant une coupure : envoyés à la fin du rattrapage suivant, une fois", () => {
    const b = banc(aleaVariable());
    b.ws.couper();
    b.c.lu(41);
    b.c.retirerPourTous(50, new Uint8Array(16).fill(3), 0);
    b.avancer(1_000);
    const n = b.sockets.at(-1)!;
    n.ouvrir();
    n.recevoir(liste(42, [[0, NONCE0], [1, NONCE1]]));
    b.types.length = 0;
    b.pong(n);
    b.pong(n);
    expect(b.types.filter((x) => x === 0x05)).toHaveLength(1);
    expect(b.retraits.map((r) => r.seq)).toEqual([50]);
  });
});
