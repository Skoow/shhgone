// Transport des boîtes (plan du transport, tâche 9) : faux WebSocket, horloge simulée, faux état.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConvGardee, Envoi, Etat } from "./etat";
import { FauxBoites, boiteDe, fausseFenetre } from "./faux-boites.test-helper";
import { ECHECS_RECU_MAX, ouvrirTransport, type Deps, type Signal } from "./transport";

class FauxWs {
  static readonly OPEN = 1;
  static tous: FauxWs[] = [];
  binaryType = "blob";
  readyState = 0;
  envoyes: Uint8Array[] = [];
  ferme: number | undefined;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  readonly ouverture: unknown[];
  constructor(...a: unknown[]) {
    this.ouverture = a;
    FauxWs.tous.push(this);
  }
  send(b: Uint8Array) {
    this.envoyes.push(new Uint8Array(b));
  }
  close(code?: number) {
    this.readyState = 3;
    this.ferme = code;
  }
  ouvrir() {
    this.readyState = 1;
    this.onopen?.({});
  }
  recoit(b: Uint8Array) {
    this.onmessage?.({ data: b.slice().buffer });
  }
  coupe(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  de(t: number) {
    return this.envoyes.filter((m) => m[0] === t);
  }
}

const dernier = () => FauxWs.tous[FauxWs.tous.length - 1]!;
const octets = (n: number, x: number) => new Uint8Array(n).fill(x);
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const u64 = (n: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n));
  return b;
};
const lireU64 = (b: Uint8Array, o: number) => Number(new DataView(b.buffer, b.byteOffset).getBigUint64(o));
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x]));

const BOITE = octets(16, 0xb1);
const B = hex(BOITE);
const LECTURE = octets(32, 0xd1);
const ECRITURE = octets(32, 0xe1);
const T1 = octets(4140, 0x71);
const T2 = octets(4140, 0x72);
const ID = "aa".repeat(16);

const enTrame = (boite: Uint8Array, rang: number, t: Uint8Array) => cat([0x81], boite, u64(rang), t);
const enAccuse = (id: string, premier: number) => cat([0x82], Buffer.from(id, "hex"), u64(premier));
const enRefus = (id: string, code: number) => cat([0x83], Buffer.from(id, "hex"), [code]);
/** `0x85` : rang jamais dépassé, sauf donné. */
const enBoite = (t: number, boite: Uint8Array, rang = Number.MAX_SAFE_INTEGER) => (t === 0x85 ? cat([t], boite, u64(rang)) : cat([t], boite));

/** Faux état en mémoire : conflit définitif, comme messagerie/etat.ts. */
function fauxEtat(convs: ConvGardee[] = []) {
  const conversations = new Map(convs.map((c) => [hex(c.boite), c]));
  const journal: string[] = [];
  let conflit = false;
  const e: Etat = {
    appareil: { identite: null, kps: [], vues: [], decisions: 0, publies: [] },
    conversations,
    ecrireAppareil: async () => undefined,
    async ecrire(boite, maj) {
      if (conflit) throw new Error("conflit");
      conversations.set(boite, maj(conversations.get(boite)));
      journal.push("ecrire");
    },
    async effacer(boite) {
      conversations.delete(boite);
    },
    fermer() {},
    avantEffacer() {},
  };
  return { e, journal, perdre: () => (conflit = true) };
}

const envoi = (id = ID, trames = [T1], depuis = Date.now()): Envoi => ({ id, trames, depuis, echeance: depuis, epoque: 1, clair: null, minuteur: 0, profil: false });
const conv = (envois: Envoi[] = [], curseur = 0, boite = BOITE): ConvGardee => ({
  ikAutre: octets(32, 0xa1),
  boite,
  ecriture: ECRITURE,
  lecture: LECTURE,
  mls: octets(10, 0x4d),
  curseur,
  envois,
  accepte: true,
  qr: false,
  actif: false,
  maj: 0,
  pseudo: "",
  profil: false,
  retenus: null,
  recents: [],
  expires: [],
  refuses: [],
  vus: [],
  perdue: false,
  cree: 0,
  retourDepuis: null,
});

function monter(convs: ConvGardee[] = [], o: Partial<Deps> = {}) {
  const et = fauxEtat(convs);
  const recus: [string, number][] = [];
  const signaux: Signal[] = [];
  const volatiles: [string, Uint8Array][] = [];
  const d: Deps = {
    net: { origin: "https://shhgone.test", fetch: () => Promise.reject(new Error("fetch")) },
    etat: et.e,
    recevoir: async (boite, rang) => {
      recus.push([boite, rang]);
      et.journal.push(`recevoir ${rang}`);
    },
    volatile: async (boite, trame) => {
      volatiles.push([boite, trame]);
    },
    relire: async (boite) => {
      et.journal.push(`relire ${boite}`);
    },
    aJour: async () => undefined,
    signaler: (s) => {
      signaux.push(s);
    },
    ...o,
  };
  return { t: ouvrirTransport(d), et, recus, signaux, volatiles };
}

const tick = () => vi.advanceTimersByTimeAsync(0);

/** Connexion ouverte, boîte abonnée et à jour. */
async function pret(t: ReturnType<typeof ouvrirTransport>, curseur = 0) {
  t.abonner(B, LECTURE, curseur);
  const ws = dernier();
  ws.ouvrir();
  ws.recoit(enBoite(0x85, BOITE));
  await tick();
  return ws;
}

let fen: ReturnType<typeof fausseFenetre>;
/** Tirage du délai de reconnexion (Uint16Array) : `alea`, 0 par défaut (délai plein). */
let alea = 0;
const vraiAlea = crypto.getRandomValues.bind(crypto);

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  FauxWs.tous = [];
  vi.stubGlobal("WebSocket", FauxWs);
  fen = fausseFenetre();
  vi.stubGlobal("document", fen.document);
  vi.stubGlobal("addEventListener", fen.fenetre.addEventListener.bind(fen.fenetre));
  vi.stubGlobal("removeEventListener", fen.fenetre.removeEventListener.bind(fen.fenetre));
  alea = 0;
  vi.spyOn(crypto, "getRandomValues").mockImplementation(<T extends ArrayBufferView | null>(b: T): T => {
    if (b instanceof Uint16Array) b.fill(alea);
    else vraiAlea(b as Uint8Array<ArrayBuffer>);
    return b;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("messagerie/transport", () => {
  it("connexion : WebSocket de /api/boxes/ws sans rien d'autre (ni paramètre ni sous-protocole), binaire, abonnement avec lecture et depuis", async () => {
    const { t } = monter([conv([], 7)]);
    t.abonner(B, LECTURE, 7);
    const ws = dernier();
    expect(ws.ouverture).toEqual(["wss://shhgone.test/api/boxes/ws"]);
    expect(ws.binaryType).toBe("arraybuffer");
    ws.ouvrir();
    expect(ws.envoyes).toEqual([cat([0x01, 0, 1], BOITE, LECTURE, u64(7))]);
    t.fermer();
    expect(ws.ferme).toBe(1000);
  });

  it("rien_ne_part_avant_ecriture : envoyer un id absent de la boîte d'envoi gardée est refusé", async () => {
    const { t } = monter([conv()]);
    const ws = await pret(t);
    await expect(t.envoyer(B, ID)).rejects.toThrow("envoi_absent");
    expect(ws.de(0x02)).toEqual([]);
  });

  it("envoi : dépôt id ‖ ecriture ‖ k ‖ trames de l'envoi gardé", async () => {
    const e = envoi(ID, [T1, T2]);
    const { t, et } = monter([conv()]);
    const ws = await pret(t);
    await et.e.ecrire(B, (c) => ({ ...c!, envois: [e] }));
    await t.envoyer(B, ID);
    expect(ws.de(0x02)).toEqual([cat([0x02], Buffer.from(ID, "hex"), ECRITURE, [2], T1, T2)]);
  });

  it("renvoi_apres_rattrapage : aucun dépôt avant 0x85 puis aJour résolu", async () => {
    let fini!: () => void;
    const aJour = vi.fn(() => new Promise<void>((r) => (fini = r)));
    const { t } = monter([conv([envoi()])], { aJour });
    t.abonner(B, LECTURE, 0);
    const ws = dernier();
    ws.ouvrir();
    await t.envoyer(B, ID);
    await tick();
    expect(ws.de(0x02)).toEqual([]);
    ws.recoit(enBoite(0x85, BOITE));
    await tick();
    expect(aJour).toHaveBeenCalledWith(B);
    expect(ws.de(0x02)).toEqual([]);
    fini();
    await tick();
    expect(ws.de(0x02)).toHaveLength(1);
  });

  it("renvoi_apres_coupure : l'envoi sans accusé repart, mêmes octets, après la reconnexion", async () => {
    const { t } = monter([conv([envoi()])]);
    const ws = await pret(t);
    const avant = ws.de(0x02);
    expect(avant).toHaveLength(1);
    ws.coupe();
    await vi.advanceTimersByTimeAsync(1000);
    const ws2 = dernier();
    expect(ws2).not.toBe(ws);
    ws2.ouvrir();
    ws2.recoit(enBoite(0x85, BOITE));
    await tick();
    expect(ws2.de(0x02)).toEqual(avant);
  });

  it("accuse_retire_envoi : l'accusé retire l'envoi de l'état gardé", async () => {
    const { t, et } = monter([conv([envoi()])]);
    const ws = await pret(t);
    expect(t.etatEnvoi(ID)).toBe("envoi");
    ws.recoit(enAccuse(ID, 4));
    await tick();
    expect(et.e.conversations.get(B)!.envois).toEqual([]);
    expect(t.etatEnvoi(ID)).toBe("depose");
  });

  it("pas_encore_remis_apres_10s : sans accusé 10 s après la mise en boîte d'envoi", async () => {
    const { t } = monter([conv([envoi()])]);
    const ws = await pret(t);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(t.etatEnvoi(ID)).toBe("envoi");
    await vi.advanceTimersByTimeAsync(1);
    expect(t.etatEnvoi(ID)).toBe("pas_encore_remis");
    ws.recoit(enAccuse(ID, 1));
    await tick();
    expect(t.etatEnvoi(ID)).toBe("depose");
  });

  it("trame_relue_retire_envoi : trame identique à une trame gardée → envoi retiré, puis reçue, puis acquittée", async () => {
    const e = envoi(ID, [T1, T2]);
    const { t, et } = monter([conv([e])]);
    const ws = await pret(t);
    et.journal.length = 0;
    ws.recoit(enTrame(BOITE, 1, T2));
    await tick();
    expect(et.e.conversations.get(B)!.envois).toEqual([]);
    expect(et.journal).toEqual(["ecrire", "recevoir 1"]);
    expect(ws.de(0x03)).toEqual([cat([0x03], BOITE, LECTURE, u64(1))]);
  });

  it("trame d'un autre contenu : l'envoi reste", async () => {
    const { t, et } = monter([conv([envoi()])]);
    const ws = await pret(t);
    ws.recoit(enTrame(BOITE, 1, T2));
    await tick();
    expect(et.e.conversations.get(B)!.envois).toHaveLength(1);
  });

  it("lu_apres_ecriture : 0x03 seulement après recevoir résolu, un seul pour le lot (dernier rang)", async () => {
    const attentes: (() => void)[] = [];
    const recevoir = vi.fn(() => new Promise<void>((r) => attentes.push(r)));
    const { t } = monter([conv()], { recevoir });
    const ws = await pret(t);
    for (const r of [1, 2, 3]) ws.recoit(enTrame(BOITE, r, T1));
    await tick();
    expect(recevoir).toHaveBeenCalledTimes(1);
    expect(ws.de(0x03)).toEqual([]);
    attentes.shift()!();
    await tick();
    attentes.shift()!();
    await tick();
    expect(ws.de(0x03)).toEqual([]);
    attentes.shift()!();
    await tick();
    expect(recevoir.mock.calls.map((c) => (c as unknown[])[1])).toEqual([1, 2, 3]);
    expect(ws.de(0x03)).toEqual([cat([0x03], BOITE, LECTURE, u64(3))]);
  });

  it("rang_ancien_ignore : rang ≤ curseur, rejeu et trame volatile (rang 0) ne sont pas reçus ; la volatile est remise à part, sans acquittement", async () => {
    const { t, recus, volatiles } = monter([conv([], 7)]);
    const ws = await pret(t, 7);
    for (const r of [5, 7, 0, 8, 8, 6]) ws.recoit(enTrame(BOITE, r, T1));
    await tick();
    expect(recus).toEqual([[B, 8]]);
    expect(volatiles).toEqual([[B, T1]]);
  });

  it("curseur_au_dela_du_rang (rang menteur) : remis à 0, rien d'acquitté, boîte relue", async () => {
    const { t, et, recus } = monter([conv([], 7)]);
    t.abonner(B, LECTURE, Number.MAX_SAFE_INTEGER);
    const ws = dernier();
    ws.ouvrir();
    ws.recoit(enBoite(0x85, BOITE, 2));
    await tick();
    expect(et.journal).toEqual([`relire ${B}`]);
    expect(ws.de(0x03)).toEqual([]);
    const ws2 = dernier();
    expect(ws2).not.toBe(ws);
    ws2.ouvrir();
    expect(ws2.de(0x01)).toEqual([cat([0x01, 0, 1], BOITE, LECTURE, u64(0))]);
    ws2.recoit(enTrame(BOITE, 2, T1));
    ws2.recoit(enBoite(0x85, BOITE, 2));
    await tick();
    expect(recus).toEqual([[B, 2]]);
  });

  it("au rattrapage : le curseur est acquitté une fois (boîte relue depuis le curseur gardé)", async () => {
    const { t } = monter([conv([], 7)]);
    const ws = await pret(t, 7);
    expect(ws.de(0x03)).toEqual([cat([0x03], BOITE, LECTURE, u64(7))]);
  });

  it("recevoir rejeté (écriture ratée) alors que l'état s'écrirait : ni curseur écrit ni 0x03, connexion coupée, trame relue", async () => {
    const recus: number[] = [];
    let rate = true;
    const { t, et } = monter([conv([], 0)], {
      recevoir: async (_b, rang) => {
        recus.push(rang);
        if (rate) throw new Error("quota");
      },
    });
    const ws = await pret(t);
    et.journal.length = 0;
    ws.recoit(enTrame(BOITE, 1, T1));
    await tick();
    expect(et.journal).toEqual([]);
    expect(et.e.conversations.get(B)!.curseur).toBe(0);
    expect(ws.de(0x03)).toEqual([]);
    expect(ws.ferme).toBe(1000);
    rate = false;
    await vi.advanceTimersByTimeAsync(1000);
    const ws2 = dernier();
    ws2.ouvrir();
    expect(lireU64(ws2.de(0x01)[0]!, 3 + 48)).toBe(0);
    ws2.recoit(enTrame(BOITE, 1, T1));
    await tick();
    expect(recus).toEqual([1, 1]);
    expect(ws2.de(0x03)).toEqual([cat([0x03], BOITE, LECTURE, u64(1))]);
  });

  it("trame 0x81 de taille inexacte : connexion coupée, rien de reçu", async () => {
    const { t, recus } = monter([conv()]);
    const ws = await pret(t);
    ws.recoit(enTrame(BOITE, 1, T1.subarray(1)));
    await tick();
    expect(recus).toEqual([]);
    expect(ws.ferme).toBe(1000);
  });

  it("abonner une boîte connue avec un autre depuis : réabonnée depuis ce curseur (boîte recréée, rangs repartis à 1)", async () => {
    const { t, recus } = monter([conv([], 7)]);
    const ws = await pret(t, 7);
    t.abonner(B, LECTURE, 0);
    expect(ws.ferme).toBe(1000);
    const ws2 = dernier();
    expect(ws2).not.toBe(ws);
    ws2.ouvrir();
    expect(ws2.de(0x01)).toEqual([cat([0x01, 0, 1], BOITE, LECTURE, u64(0))]);
    ws2.recoit(enBoite(0x85, BOITE));
    ws2.recoit(enTrame(BOITE, 1, T1));
    await tick();
    expect(recus).toEqual([[B, 1]]);
    expect(ws2.de(0x03)).toEqual([cat([0x03], BOITE, LECTURE, u64(1))]);
  });

  it("refus_d_un_envoi_ne_bloque_pas_les_suivants : premier envoi refusé (trame), retiré avec ses copies en clair et signalé ; le second déposé puis remis", async () => {
    const id2 = "bb".repeat(16);
    const refuse = { ...envoi(), clair: octets(5, 0x63), minuteur: 4 };
    const { t, et, signaux } = monter([{ ...conv([refuse, envoi(id2, [T2])]), recents: [{ ...refuse, trames: [] }] }]);
    const ws = await pret(t);
    ws.recoit(enRefus(ID, 3));
    await tick();
    expect(signaux).toEqual([{ sorte: "envoi_refuse", boite: B, id: ID, raison: "trame" }]);
    const g = et.e.conversations.get(B)!;
    expect([g.envois.map((e) => e.id), g.recents]).toEqual([[id2], []]);
    expect(ws.de(0x02).map((m) => hex(m.subarray(1, 17)))).toEqual([ID, id2]);
    ws.recoit(enAccuse(id2, 1));
    await tick();
    expect(et.e.conversations.get(B)!.envois).toEqual([]);
  });

  it("refus boîte inconnue d'un dépôt : envoi retiré, signalé, le suivant part", async () => {
    const id2 = "bb".repeat(16);
    const { t, et, signaux } = monter([conv([envoi(), envoi(id2, [T2])])]);
    const ws = await pret(t);
    ws.recoit(enRefus(ID, 1));
    await tick();
    expect(signaux).toEqual([{ sorte: "envoi_refuse", boite: B, id: ID, raison: "boite" }]);
    expect(et.e.conversations.get(B)!.envois.map((e) => e.id)).toEqual([id2]);
    expect(ws.de(0x02).map((m) => hex(m.subarray(1, 17)))).toEqual([ID, id2]);
  });

  it("recu_rejete_trois_fois_suspend_la_boite_sans_boucle : 3 connexions au plus, boîte suspendue signalée, plus reçue ni rouverte ; l'envoi reste gardé", async () => {
    const recus: number[] = [];
    const { t, signaux } = monter([conv([envoi()])], {
      recevoir: async (_b, rang) => {
        recus.push(rang);
        throw new Error("quota");
      },
    });
    let ws = await pret(t);
    for (let i = 1; i <= ECHECS_RECU_MAX; i++) {
      ws.recoit(enTrame(BOITE, 1, T2));
      await tick();
      if (i === ECHECS_RECU_MAX) break;
      expect(ws.ferme).toBe(1000);
      await vi.advanceTimersByTimeAsync(2 ** (i - 1) * 1000);
      ws = dernier();
      ws.ouvrir();
      ws.recoit(enBoite(0x85, BOITE));
      await tick();
    }
    expect(signaux).toEqual([{ sorte: "boite_suspendue", boite: B }]);
    expect(ws.ferme).toBeUndefined();
    ws.recoit(enTrame(BOITE, 1, T2));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(FauxWs.tous).toHaveLength(ECHECS_RECU_MAX);
    expect(recus).toEqual([1, 1, 1]);
    t.abonner(B, LECTURE, 0);
    await expect(t.envoyer(B, ID)).resolves.toBeUndefined();
    expect([FauxWs.tous.length, ws.de(0x01).length]).toEqual([ECHECS_RECU_MAX, 1]);
  });

  it("erreur reseau de recevoir : jamais comptée, la boîte n'est pas suspendue et la trame passe quand le réseau revient", async () => {
    let rejets = 0;
    const { t, signaux } = monter([conv()], {
      recevoir: async () => {
        if (rejets++ < 2 * ECHECS_RECU_MAX) throw new Error("reseau");
      },
    });
    let ws = await pret(t);
    for (let i = 0; ; i++) {
      ws.recoit(enTrame(BOITE, 1, T2));
      await tick();
      if (ws.ferme === undefined) break;
      await vi.advanceTimersByTimeAsync(Math.min(2 ** i, 60) * 1000);
      ws = dernier();
      ws.ouvrir();
      ws.recoit(enBoite(0x85, BOITE));
      await tick();
    }
    expect([rejets, FauxWs.tous.length, signaux]).toEqual([2 * ECHECS_RECU_MAX + 1, 2 * ECHECS_RECU_MAX + 1, []]);
    expect(ws.de(0x03).at(-1)).toEqual(cat([0x03], BOITE, LECTURE, u64(1)));
  });

  it("boîte oubliée pendant un recevoir qui sera rejeté : ni suspendue ni signalée, et réabonnable", async () => {
    let rejeter!: (e: Error) => void;
    const { t, signaux } = monter([conv()], { recevoir: () => new Promise<void>((_, r) => (rejeter = r)) });
    const ws = await pret(t);
    ws.recoit(enTrame(BOITE, 1, T1));
    await tick();
    t.oublier(B);
    rejeter(new Error("quota"));
    await tick();
    expect([signaux, ws.ferme]).toEqual([[], undefined]);
    t.abonner(B, LECTURE, 0);
    expect(ws.de(0x01)).toHaveLength(2);
  });

  it("fermeture_4003_signalee_et_comptee : 4003 et 4007 signalées ; comptées comme un échec (attente doublée même après 60 s de connexion)", async () => {
    const { t, signaux } = monter([conv()]);
    const ws = await pret(t);
    ws.coupe(1006);
    await vi.advanceTimersByTimeAsync(1000);
    dernier().ouvrir();
    await vi.advanceTimersByTimeAsync(60_000);
    const n = FauxWs.tous.length;
    dernier().coupe(4003);
    await tick();
    expect(signaux).toEqual([{ sorte: "fermeture", code: 4003 }]);
    await vi.advanceTimersByTimeAsync(1999);
    expect(FauxWs.tous).toHaveLength(n);
    await vi.advanceTimersByTimeAsync(1);
    expect(FauxWs.tous).toHaveLength(n + 1);
    dernier().ouvrir();
    dernier().coupe(4007);
    await tick();
    expect(signaux.at(-1)).toEqual({ sorte: "fermeture", code: 4007 });
    await vi.advanceTimersByTimeAsync(60_000);
    dernier().ouvrir();
    dernier().coupe(1000);
    await tick();
    expect(signaux).toHaveLength(2);
  });

  it("conflit (onglet qui a perdu l'état) : transport arrêté, signalé, plus rien ne part", async () => {
    const { t, et, signaux } = monter([conv([envoi()])], {
      recevoir: async () => {
        throw new Error("conflit");
      },
    });
    const ws = await pret(t);
    ws.recoit(enTrame(BOITE, 1, T1));
    await tick();
    expect(signaux).toEqual([{ sorte: "autre_onglet" }]);
    expect(ws.ferme).toBe(1000);
    expect(ws.de(0x03)).toEqual([]);
    await expect(t.envoyer(B, ID)).rejects.toThrow("autre_onglet");
    et.perdre();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FauxWs.tous).toHaveLength(1);
  });

  it("trou_remonte : 0x86 signalé avant la trame suivante", async () => {
    let fini!: () => void;
    const signaux: Signal[] = [];
    const { t, recus } = monter([conv()], {
      signaler: (s) => {
        signaux.push(s);
        return new Promise<void>((r) => (fini = r));
      },
    });
    const ws = await pret(t);
    ws.recoit(enBoite(0x86, BOITE));
    ws.recoit(enTrame(BOITE, 9, T1));
    await tick();
    expect(signaux).toEqual([{ sorte: "trou", boite: B }]);
    expect(recus).toEqual([]);
    fini();
    await tick();
    expect(recus).toEqual([[B, 9]]);
  });

  it("file_videe_quand_perdue : boîte oubliée pendant un trou ; trames en attente jetées, ni acquittement, ni dépôt, ni réabonnement", async () => {
    let fini!: () => void;
    const { t, recus } = monter([conv([envoi()])], { signaler: () => new Promise<void>((r) => (fini = r)) });
    const ws = await pret(t);
    expect(ws.de(0x02)).toHaveLength(1);
    ws.recoit(enBoite(0x86, BOITE));
    for (const r of [1, 2, 3]) ws.recoit(enTrame(BOITE, r, T1));
    await tick();
    t.oublier(B);
    fini();
    await tick();
    expect(recus).toEqual([]);
    expect(ws.de(0x03)).toEqual([]);
    await expect(t.envoyer(B, ID)).rejects.toThrow("non_abonne");
    ws.recoit(enTrame(BOITE, 4, T1));
    ws.recoit(enRefus(ID, 2));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ws.de(0x02)).toHaveLength(1);
    ws.coupe();
    await vi.advanceTimersByTimeAsync(1000);
    dernier().ouvrir();
    await tick();
    expect(dernier()).not.toBe(ws);
    expect([dernier().de(0x01), dernier().de(0x02)]).toEqual([[], []]);
    expect(recus).toEqual([]);
  });

  it("oublier pendant le rattrapage (aJour en cours) : rien n'est déposé ensuite", async () => {
    let fini!: () => void;
    const { t } = monter([conv([envoi()])], { aJour: () => new Promise<void>((r) => (fini = r)) });
    t.abonner(B, LECTURE, 0);
    const ws = dernier();
    ws.ouvrir();
    ws.recoit(enBoite(0x85, BOITE));
    await tick();
    t.oublier(B);
    fini();
    await tick();
    expect(ws.de(0x02)).toEqual([]);
  });

  it("abonnement refusé (0x84) signalé", async () => {
    const { t, signaux } = monter([conv()]);
    const ws = await pret(t);
    ws.recoit(enBoite(0x84, BOITE));
    await tick();
    expect(signaux).toEqual([{ sorte: "refus", boite: B }]);
  });

  it("refus boîte pleine : l'envoi repart 60 s plus tard", async () => {
    const { t } = monter([conv([envoi()])]);
    const ws = await pret(t);
    ws.recoit(enRefus(ID, 2));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(ws.de(0x02)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ws.de(0x02)).toHaveLength(2);
  });

  it("attente_doublee_60s : 1 s doublée jusqu'à 60 s, remise à 1 s après 15 s de connexion stable", async () => {
    const { t } = monter([conv()]);
    t.abonner(B, LECTURE, 0);
    const attentes: number[] = [];
    for (let i = 0; i < 8; i++) {
      const n = FauxWs.tous.length;
      dernier().coupe();
      let ms = 0;
      while (FauxWs.tous.length === n) {
        await vi.advanceTimersByTimeAsync(1000);
        ms += 1000;
      }
      attentes.push(ms);
    }
    expect(attentes).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]);
    dernier().ouvrir();
    await vi.advanceTimersByTimeAsync(15_000);
    const n = FauxWs.tous.length;
    dernier().coupe();
    await vi.advanceTimersByTimeAsync(1000);
    expect(FauxWs.tous).toHaveLength(n + 1);
  });

  it("ouverture_bornee : connexion pas ouverte en 15 s, abandonnée et refaite ; ouverte, elle reste", async () => {
    const { t } = monter([conv()]);
    t.abonner(B, LECTURE, 0);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(dernier().ferme).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1 + 1000);
    expect(FauxWs.tous[0]!.readyState).toBe(3);
    expect(FauxWs.tous).toHaveLength(2);
    dernier().ouvrir();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FauxWs.tous).toHaveLength(2);
    t.fermer();
  });

  it("reveil_remet_l_attente : après `online`, une nouvelle coupure attend 1 s, pas l'attente doublée d'avant", async () => {
    const { t } = monter([conv()]);
    t.abonner(B, LECTURE, 0);
    for (let i = 0; i < 4; i++) {
      dernier().coupe();
      await vi.advanceTimersByTimeAsync(1000 * 2 ** i);
    }
    dernier().coupe();
    fen.fenetre.dispatchEvent(new Event("online"));
    const n = FauxWs.tous.length;
    dernier().coupe();
    await vi.advanceTimersByTimeAsync(1000);
    expect(FauxWs.tous).toHaveLength(n + 1);
  });

  it("attente_tiree : délai tiré entre la moitié et le tout de l'attente (appareils étalés après un redémarrage)", async () => {
    const { t } = monter([conv()]);
    t.abonner(B, LECTURE, 0);
    alea = 0xffff;
    dernier().coupe();
    await vi.advanceTimersByTimeAsync(499);
    expect(FauxWs.tous).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FauxWs.tous).toHaveLength(2);
    alea = 0x8000;
    dernier().coupe();
    await vi.advanceTimersByTimeAsync(1499);
    expect(FauxWs.tous).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FauxWs.tous).toHaveLength(3);
  });

  it("reseau_revenu : `online` ouvre aussitôt la connexion attendue et renouvelle celle qui est ouverte ; rien après fermer()", async () => {
    const { t } = monter([conv()]);
    const ws = await pret(t);
    for (let i = 0; i < 4; i++) dernier().coupe();
    expect(FauxWs.tous).toHaveLength(1);
    fen.fenetre.dispatchEvent(new Event("online"));
    expect(FauxWs.tous).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(14_000);
    expect(FauxWs.tous).toHaveLength(2);
    dernier().ouvrir();
    expect(dernier().de(0x01)).toHaveLength(1);
    fen.fenetre.dispatchEvent(new Event("online"));
    expect(FauxWs.tous[1]!.ferme).toBe(1000);
    expect(FauxWs.tous).toHaveLength(3);
    expect(ws.ferme).toBeUndefined();
    t.fermer();
    fen.fenetre.dispatchEvent(new Event("online"));
    fen.montrer(false);
    await vi.advanceTimersByTimeAsync(60_000);
    fen.montrer(true);
    expect(FauxWs.tous).toHaveLength(3);
  });

  it("page_revenue : renouvelée après 30 s cachée, gardée avant ; connexion attendue ouverte aussitôt", async () => {
    const { t } = monter([conv()]);
    await pret(t);
    fen.montrer(false);
    await vi.advanceTimersByTimeAsync(29_999);
    fen.montrer(true);
    expect(FauxWs.tous).toHaveLength(1);
    fen.montrer(false);
    await vi.advanceTimersByTimeAsync(30_000);
    fen.montrer(true);
    expect(FauxWs.tous[0]!.ferme).toBe(1000);
    expect(FauxWs.tous).toHaveLength(2);
    dernier().coupe();
    fen.montrer(false);
    fen.montrer(true);
    expect(FauxWs.tous).toHaveLength(3);
  });

  it("abonnement_par_lots_64 : toutes les boîtes à l'ouverture, par messages de 64 au plus", async () => {
    const boites = Array.from({ length: 130 }, (_, i) => Uint8Array.from({ length: 16 }, (_, j) => (j === 0 ? i : 0x40)));
    const { t } = monter(boites.map((b) => conv([], 0, b)));
    for (const b of boites) t.abonner(hex(b), LECTURE, 0);
    expect(FauxWs.tous).toHaveLength(1);
    const ws = dernier();
    ws.ouvrir();
    const n = ws.de(0x01).map((m) => (m[1]! << 8) | m[2]!);
    expect(n).toEqual([64, 64, 2]);
    expect(ws.de(0x01).every((m, i) => m.length === 3 + n[i]! * 56)).toBe(true);
    expect(lireU64(ws.de(0x01)[0]!, 3 + 48)).toBe(0);
  });

  it("au-delà de 1 024 boîtes : les suivantes signalées « trop_de_boites », la connexion reste (jamais de 4007)", async () => {
    const boites = Array.from({ length: 1026 }, (_, i) => Uint8Array.from({ length: 16 }, (_, j) => (j < 2 ? (i >> (8 * j)) & 0xff : 0x40)));
    const { t, signaux } = monter(boites.map((b) => conv([], 0, b)));
    for (const b of boites.slice(0, 1025)) t.abonner(hex(b), LECTURE, 0);
    const ws = dernier();
    ws.ouvrir();
    expect(ws.de(0x01).reduce((s, m) => s + ((m[1]! << 8) | m[2]!), 0)).toBe(1024);
    t.abonner(hex(boites[1025]!), LECTURE, 0);
    await tick();
    expect(ws.ferme).toBeUndefined();
    expect(FauxWs.tous).toHaveLength(1);
    expect(ws.de(0x01)).toHaveLength(16);
    expect(signaux).toEqual([
      { sorte: "trop_de_boites", boite: hex(boites[1024]!) },
      { sorte: "trop_de_boites", boite: hex(boites[1025]!) },
    ]);
  });

  it("acquittements envoyés d'un coup, sans seau (le serveur ignore sans transaction un rang déjà acquitté)", async () => {
    const boites = Array.from({ length: 700 }, (_, i) => Uint8Array.from({ length: 16 }, (_, j) => (j < 2 ? (i >> (8 * j)) & 0xff : 0x40)));
    const { t } = monter(boites.map((b) => conv([], 3, b)));
    for (const b of boites) t.abonner(hex(b), LECTURE, 3);
    const ws = dernier();
    ws.ouvrir();
    for (const b of boites) ws.recoit(enBoite(0x85, b));
    await tick();
    expect(ws.de(0x03)).toHaveLength(700);
  });

  // Revue finale, I1 : une file en ordre par boîte (un dépôt à la fois), dépôts étalés sous la
  // rafale du serveur (10 par seconde, rafale de 30).
  const idDe = (m: Uint8Array) => hex(m.subarray(1, 17));
  const boiteDuDepot = (m: Uint8Array, boites: Uint8Array[]) => boites.find((b) => egalOctets(m.subarray(17, 49), ecritureDe(b)))!;
  const ecritureDe = (b: Uint8Array) => Uint8Array.from({ length: 32 }, (_, i) => b[i % 16]! ^ 0x5a);
  const egalOctets = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

  it("I1 un_depot_a_la_fois : deux envois gardés, le second ne part qu'après l'accusé du premier", async () => {
    const id2 = "bb".repeat(16);
    const { t } = monter([conv([envoi(), envoi(id2, [T2])])]);
    const ws = await pret(t);
    expect(ws.de(0x02).map(idDe)).toEqual([ID]);
    ws.recoit(enAccuse(ID, 1));
    await tick();
    expect(ws.de(0x02).map(idDe)).toEqual([ID, id2]);
  });

  it("I1 ordre_garde_apres_refus_limite : un envoi fait pendant que la boîte attend sa relance ne passe pas devant", async () => {
    const id2 = "bb".repeat(16);
    const { t, et } = monter([conv([envoi()])]);
    const ws = await pret(t);
    ws.recoit(enRefus(ID, 4));
    await tick();
    await et.e.ecrire(B, (c) => ({ ...c!, envois: [...c!.envois, envoi(id2, [T2])] }));
    await t.envoyer(B, id2);
    await vi.advanceTimersByTimeAsync(500);
    expect(ws.de(0x02).map(idDe)).toEqual([ID]);
    await vi.advanceTimersByTimeAsync(500);
    expect(ws.de(0x02).map(idDe)).toEqual([ID, ID]);
    ws.recoit(enAccuse(ID, 1));
    await tick();
    expect(ws.de(0x02).map(idDe)).toEqual([ID, ID, id2]);
  });

  it("I1 depots_etales : 40 boîtes à renvoyer, 30 dépôts d'un coup puis 10 par seconde", async () => {
    const boites = Array.from({ length: 40 }, (_, i) => Uint8Array.from({ length: 16 }, (_, j) => (j === 0 ? i : 0x50)));
    const { t } = monter(boites.map((b, i) => conv([envoi(String(i).padStart(2, "0").repeat(16))], 0, b)));
    for (const b of boites) t.abonner(hex(b), LECTURE, 0);
    const ws = dernier();
    ws.ouvrir();
    for (const b of boites) ws.recoit(enBoite(0x85, b));
    await tick();
    expect(ws.de(0x02)).toHaveLength(30);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ws.de(0x02)).toHaveLength(40);
  });

  it("I1 ordre_des_rangs : 40 envois sur 20 boîtes, serveur au seau de 30 (10 par seconde) ; dans chaque boîte, rangs dans l'ordre de l'état", async () => {
    const boites = Array.from({ length: 20 }, (_, i) => Uint8Array.from({ length: 16 }, (_, j) => (j === 0 ? i : 0x60)));
    const ids = boites.map((_, i) => [0, 1].map((k) => (String(i).padStart(2, "0") + k).padEnd(32, "c")));
    const { t } = monter(boites.map((b, i) => ({ ...conv(ids[i]!.map((id) => envoi(id)), 0, b), ecriture: ecritureDe(b) })));
    for (const b of boites) t.abonner(hex(b), LECTURE, 0);
    const ws = dernier();
    ws.ouvrir();
    // Faux serveur : seau de 30, 10 jetons par seconde ; accusé avec le rang, sinon refus « limite ».
    let jetons = 30;
    let vus = 0;
    const rangs = new Map<string, string[]>();
    const servir = () => {
      for (const m of ws.de(0x02).slice(vus)) {
        vus++;
        if (jetons < 1) {
          ws.recoit(enRefus(idDe(m), 4));
          continue;
        }
        jetons--;
        const b = hex(boiteDuDepot(m, boites));
        rangs.set(b, [...(rangs.get(b) ?? []), idDe(m)]);
        ws.recoit(enAccuse(idDe(m), rangs.get(b)!.length));
      }
    };
    for (const b of boites) ws.recoit(enBoite(0x85, b));
    for (let s = 0; s < 100; s++) {
      await tick();
      servir();
      await vi.advanceTimersByTimeAsync(100);
      jetons = Math.min(30, jetons + 1);
    }
    expect([...rangs.values()].flat()).toHaveLength(40);
    for (const [i, b] of boites.entries()) expect(rangs.get(hex(b))).toEqual(ids[i]);
  });
});

/** Identifiants de requête (16 octets) tirés dans l'ordre de `ids` (délai de reconnexion : plein). */
function tirer(ids: Uint8Array[]) {
  const file = [...ids];
  return vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint8Array | Uint16Array) => {
    if (a instanceof Uint16Array) a.fill(0);
    else a.set(file.shift()!);
    return a;
  }) as never);
}

describe("messagerie/transport : création et point", () => {
  it("creation_et_point_passent_par_le_websocket : 0x05 à 0x07 sur la connexion des boîtes, résolues par 0x87 ; no_point → absent, boîte inconnue → inconnue, coupure → reseau", async () => {
    const ids = [1, 2, 3, 4, 5, 6].map((x) => octets(16, x));
    tirer(ids);
    const { t } = monter();
    const L2 = octets(32, 0xd2);
    const cree = t.creer(ECRITURE, [LECTURE, L2], octets(3, 0x4a));
    const ws = dernier();
    expect(ws.ouverture).toEqual(["wss://shhgone.test/api/boxes/ws"]);
    ws.ouvrir();
    expect(ws.envoyes).toEqual([cat([0x05], ids[0]!, ECRITURE, [2], LECTURE, L2, [0, 3], octets(3, 0x4a))]);
    ws.recoit(cat([0x87], octets(16, 9), BOITE));
    ws.recoit(cat([0x87], ids[0]!, BOITE));
    expect(await cree).toEqual(BOITE);
    const point = cat(Buffer.from("SHP1"), u64(9), octets(65536 - 12, 0x50));
    const pose = t.poserPoint(ECRITURE, point);
    expect(ws.de(0x06)).toEqual([cat([0x06], ids[1]!, ECRITURE, point)]);
    ws.recoit(cat([0x87], ids[1]!));
    await expect(pose).resolves.toBeUndefined();
    const lu = t.lirePoint(ECRITURE);
    expect(ws.de(0x07)).toEqual([cat([0x07], ids[2]!, ECRITURE)]);
    ws.recoit(cat([0x87], ids[2]!, point));
    expect(await lu).toEqual({ epoque: 9, point });
    const absent = t.lirePoint(ECRITURE);
    ws.recoit(enRefus(hex(ids[3]!), 7));
    expect(await absent).toBe("absent");
    const inconnue = t.lirePoint(ECRITURE);
    ws.recoit(enRefus(hex(ids[4]!), 1));
    expect(await inconnue).toBe("inconnue");
    const coupee = t.poserPoint(ECRITURE, point);
    ws.coupe();
    await expect(coupee).rejects.toThrow("reseau");
    t.fermer();
  });

  it("requete_en_vol_au_renouvellement : partie, rejetée `reseau` ; pas encore partie, gardée et envoyée une fois à l'ouverture", async () => {
    tirer([1, 2].map((x) => octets(16, x)));
    const { t } = monter();
    const partie = t.lirePoint(ECRITURE);
    dernier().ouvrir();
    expect(dernier().de(0x07)).toHaveLength(1);
    fen.fenetre.dispatchEvent(new Event("online"));
    await expect(partie).rejects.toThrow("reseau");
    const attend = t.lirePoint(ECRITURE);
    fen.fenetre.dispatchEvent(new Event("online"));
    const ws = dernier();
    expect(ws.de(0x07)).toHaveLength(0);
    ws.ouvrir();
    expect(ws.de(0x07)).toHaveLength(1);
    ws.recoit(enRefus(hex(octets(16, 2)), 7));
    expect(await attend).toBe("absent");
    t.fermer();
  });

  it("rang au-delà de MAX_SAFE_INTEGER : trame refusée, jamais arrondie", async () => {
    const { t, recus } = monter([conv()]);
    const ws = await pret(t);
    const trop = new Uint8Array(8);
    new DataView(trop.buffer).setBigUint64(0, 2n ** 53n);
    ws.recoit(cat([0x81], BOITE, trop, T1));
    await tick();
    expect(recus).toEqual([]);
    t.fermer();
  });

  it("refus d'une requête : code de la table commune ; résultat de taille fausse : reponse_invalide", async () => {
    const ids = [1, 2, 3].map((x) => octets(16, x));
    tirer(ids);
    const { t } = monter();
    const pose = t.poserPoint(ECRITURE, octets(65536, 0));
    const ws = dernier();
    ws.ouvrir();
    ws.recoit(enRefus(hex(ids[0]!), 2));
    await expect(pose).rejects.toThrow("boite_pleine");
    const cree = t.creer(ECRITURE, [LECTURE], octets(2, 1));
    ws.recoit(enRefus(hex(ids[1]!), 5));
    await expect(cree).rejects.toThrow("jeton");
    const lu = t.lirePoint(ECRITURE);
    ws.recoit(cat([0x87], ids[2]!, octets(10, 0)));
    await expect(lu).rejects.toThrow("reponse_invalide");
    t.fermer();
  });
});

type Vecteur = { label: string; type: number; champs: Record<string, string>; octets: string };
const VECTEURS = JSON.parse(readFileSync(new URL("../../../engine/vectors/boites-ws-v1.json", import.meta.url), "utf8")) as {
  codes: Record<string, number>;
  client: Vecteur[];
  serveur: Vecteur[];
};

describe("vecteurs_boites_ws_v1 : engine/vectors/boites-ws-v1.json (écrit par le serveur Go)", () => {
  const v = (l: Vecteur[], label: string) => {
    const m = l.find((x) => x.label === label)!;
    const c = Object.fromEntries(Object.entries(m.champs).map(([k, x]) => [k, Uint8Array.from(Buffer.from(x, "hex"))]));
    return { m: Uint8Array.from(Buffer.from(m.octets, "hex")), c, n: (k: string) => Number(m.champs[k]) };
  };
  const client = (label: string) => v(VECTEURS.client, label);
  const serveur = (label: string) => v(VECTEURS.serveur, label);

  it("table des codes de refus", () => {
    expect(VECTEURS.codes).toEqual({ boite: 1, pleine: 2, trame: 3, limite: 4, jeton: 5, perime: 6, no_point: 7, requete: 8, fermee: 9 });
  });

  it("abonner, déposer, lu : octets du client", async () => {
    const ab = client("abonner, deux boîtes");
    const dep = client("déposer, une trame");
    const lu = client("lu");
    expect(hex(lu.c.boite!)).toBe(hex(ab.c.boite_0!));
    const ecr = { ...conv([], 0, ab.c.boite_0!), ecriture: dep.c.ecriture! };
    const recevoir = vi.fn(async () => undefined);
    const { t, et } = monter([ecr, conv([], 0, ab.c.boite_1!)], { recevoir });
    t.abonner(hex(ab.c.boite_0!), ab.c.lecture_0!, ab.n("depuis_0"));
    t.abonner(hex(ab.c.boite_1!), ab.c.lecture_1!, ab.n("depuis_1"));
    const ws = dernier();
    ws.ouvrir();
    expect(ws.envoyes).toEqual([ab.m]);
    ws.recoit(enBoite(0x85, ab.c.boite_0!));
    await tick();
    ws.recoit(enTrame(ab.c.boite_0!, lu.n("rang"), T1));
    await tick();
    expect(ws.de(0x03).at(-1)).toEqual(lu.m);
    const id = hex(dep.c.id!);
    await et.e.ecrire(hex(ab.c.boite_0!), (c) => ({ ...c!, envois: [envoi(id, [dep.c.trame_0!])] }));
    await t.envoyer(hex(ab.c.boite_0!), id);
    expect(ws.de(0x02)).toEqual([dep.m]);
    t.fermer();
  });

  it("créer, remplacer les lecteurs, poser et lire le point : octets du client, résultats et refus du serveur", async () => {
    const cr = client("créer contre un jeton");
    const rl = client("remplacer les lecteurs");
    const po = client("poser le point");
    const li = client("lire le point");
    tirer([cr, rl, po, li, li, li].map((x) => x.c.id!));
    const { t } = monter();
    const cree = t.creer(cr.c.ecriture!, [cr.c.lecture_0!, cr.c.lecture_1!], cr.c.jeton!);
    const ws = dernier();
    ws.ouvrir();
    expect(ws.envoyes).toEqual([cr.m]);
    const rc = serveur("résultat de créer");
    ws.recoit(rc.m);
    expect(await cree).toEqual(rc.c.donnees);
    const remplace = t.creer(rl.c.ecriture!, [rl.c.lecture_0!]);
    expect(ws.de(0x05)[1]).toEqual(rl.m);
    ws.recoit(rc.m);
    await remplace;
    const pose = t.poserPoint(po.c.ecriture!, po.c.point!);
    expect(ws.de(0x06)).toEqual([po.m]);
    ws.recoit(serveur("résultat de poser le point").m);
    await expect(pose).resolves.toBeUndefined();
    const lu = t.lirePoint(li.c.ecriture!);
    expect(ws.de(0x07)).toEqual([li.m]);
    const rl2 = serveur("résultat de lire le point");
    ws.recoit(rl2.m);
    expect(await lu).toEqual({ epoque: lireU64(rl2.c.donnees!, 4), point: rl2.c.donnees });
    const absent = t.lirePoint(li.c.ecriture!);
    ws.recoit(serveur("refus, aucun point").m);
    expect(await absent).toBe("absent");
    const plein = t.lirePoint(li.c.ecriture!);
    ws.recoit(serveur("refus, boîte pleine").m);
    await expect(plein).rejects.toThrow("boite_pleine");
    t.fermer();
  });

  it("trame, trame volatile, accusé, à jour, trou, abonnement refusé : lus du serveur", async () => {
    const tr = serveur("trame");
    const vol = serveur("trame volatile (rang 0)");
    const B0 = tr.c.boite!;
    const dep = client("déposer, une trame");
    const id = hex(dep.c.id!);
    const recus: number[] = [];
    const { t, et, signaux, volatiles } = monter([{ ...conv([], 0, B0), ecriture: dep.c.ecriture! }], {
      recevoir: async (_b, rang) => {
        recus.push(rang);
      },
    });
    t.abonner(hex(B0), LECTURE, 0);
    const ws = dernier();
    ws.ouvrir();
    ws.recoit(serveur("trou").m);
    ws.recoit(serveur("à jour").m);
    await tick();
    ws.recoit(tr.m);
    ws.recoit(vol.m);
    await tick();
    expect(recus).toEqual([tr.n("rang")]);
    expect(volatiles).toEqual([[hex(B0), vol.c.trame]]);
    expect(signaux).toContainEqual({ sorte: "trou", boite: hex(B0) });
    await et.e.ecrire(hex(B0), (c) => ({ ...c!, envois: [envoi(id, [dep.c.trame_0!])] }));
    await t.envoyer(hex(B0), id);
    ws.recoit(serveur("accusé").m);
    await tick();
    expect(et.e.conversations.get(hex(B0))!.envois).toEqual([]);
    ws.recoit(serveur("abonnement refusé").m);
    await tick();
    expect(signaux).toContainEqual({ sorte: "refus", boite: hex(B0) });
    t.fermer();
  });

  it("relais d'appel et trame volatile : octets du client, réponse du serveur ; rien sans boîte prête", async () => {
    const r = client("relais d'appel");
    const vol = client("volatil");
    const B1 = hex(r.c.boite!);
    tirer([r.c.id!, r.c.id!]);
    const { t } = monter([{ ...conv([], 0, r.c.boite!), ecriture: vol.c.ecriture! }]);
    await expect(t.relais(B1)).rejects.toThrow("non_abonne");
    t.abonner(B1, r.c.lecture!, 0);
    const ws = dernier();
    ws.ouvrir();
    expect([t.pret(B1), t.volatil(B1, vol.c.trame!)]).toEqual([false, false]);
    ws.recoit(enBoite(0x85, r.c.boite!));
    await tick();
    expect([t.pret(B1), t.volatil(B1, vol.c.trame!)]).toEqual([true, true]);
    expect(ws.de(0x04)).toEqual([vol.m]);
    const x = t.relais(B1);
    expect(ws.de(0x08)).toEqual([r.m]);
    ws.recoit(serveur("résultat du relais d'appel").m);
    expect(await x).toEqual({ urls: ["turn:relais.example:3478"], username: `1:${"a".repeat(32)}`, credential: `${"b".repeat(27)}=`, ttlS: 14400, gratuit: false, attenteS: 0 });
    const ferme = t.relais(B1);
    ws.recoit(enRefus(hex(r.c.id!), 8));
    await expect(ferme).rejects.toThrow("requete");
    t.fermer();
    expect(t.volatil(B1, vol.c.trame!)).toBe(false);
  });
});

describe("faux serveur des boîtes : mêmes règles que boites.go", () => {
  const L1 = octets(32, 0x11);
  const L2 = octets(32, 0x22);

  /** Boîte créée avec deux lecteurs, et une connexion qui reçoit ses messages. */
  async function boite() {
    vi.useRealTimers();
    const srv = new FauxBoites();
    srv.creer(ECRITURE, [L1, L2], "j");
    const x = srv.boites.get(boiteDe(ECRITURE).boite)!;
    const recus: Uint8Array[] = [];
    const ws = new srv.WebSocket("wss://shhgone.test/api/boxes/ws");
    ws.onmessage = (e) => recus.push(new Uint8Array(e.data as ArrayBuffer));
    await new Promise<void>((r) => (ws.onopen = () => r()));
    const id = Buffer.from(boiteDe(ECRITURE).boite, "hex");
    const lu = (l: Uint8Array, rang: number) => ws.send(cat([0x03], id, l, u64(rang)));
    const deposer = async (depot: string, ...trames: Uint8Array[]) => {
      ws.send(cat([0x02], Buffer.from(depot, "hex"), ECRITURE, [trames.length], ...trames));
      await new Promise((r) => setTimeout(r));
      return lireU64(recus.at(-1)!, 17);
    };
    return { x, lu, deposer };
  }

  it("faux_serveur_efface_les_lus : trames effacées quand tous les lecteurs les ont acquittées ; acquittement au-delà borné au dernier rang", async () => {
    const { x, lu, deposer } = await boite();
    expect(await deposer(ID, T1, T2)).toBe(1);
    lu(L1, 2);
    expect([...x.trames.keys()]).toEqual([1, 2]);
    lu(L2, 1);
    expect([...x.trames.keys()]).toEqual([2]);
    lu(L2, 99);
    expect([x.trames.size, [...x.lecteurs.values()]]).toEqual([0, [2, 2]]);
  });

  it("faux_serveur_depot_rejoue_apres_effacement_est_neuf : reconnu (même premier rang) tant que sa dernière trame est gardée, neuf ensuite", async () => {
    const { x, lu, deposer } = await boite();
    expect(await deposer(ID, T1, T2)).toBe(1);
    expect(await deposer(ID, T1, T2)).toBe(1);
    expect(x.rang).toBe(2);
    lu(L1, 2);
    lu(L2, 2);
    expect(await deposer(ID, T1, T2)).toBe(3);
    expect(x.rang).toBe(4);
  });
});
