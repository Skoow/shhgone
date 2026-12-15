// État de la messagerie gardé sur l'appareil (plan du transport, tâche 8 ; décisions 10, 16, 23, 28).
import { describe, expect, it, vi } from "vitest";
import { COMPTE_DB, effacer, sauver } from "../account/persist";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { ouvrirEtat, type ConvGardee, type Etat } from "./etat";
import { fauxVerrous } from "./faux-verrous.test-helper";

const H = new Uint8Array(16).fill(0x11);
const octets = (n: number, x: number) => new Uint8Array(n).fill(x);
const S_CONV = octets(32, 0xc5);
const CLAIR = new TextEncoder().encode("rendez-vous a la gare a midi");
const conv = (x = 1): ConvGardee => ({
  ikAutre: octets(32, 0xa0 + x),
  boite: octets(16, x),
  ecriture: octets(32, 0xe0 + x),
  lecture: octets(32, 0xd0 + x),
  // L'état MLS exporté contient S_conv (conversation.rs, exporter).
  mls: new Uint8Array([...octets(40, 0x4d), ...S_CONV, ...octets(40, 0x4d)]),
  curseur: 7,
  envois: [
    { id: "00".repeat(16), trames: [octets(4140, 0x71), octets(4140, 0x72)], depuis: 1_700_000_000_000, epoque: 3, clair: CLAIR, minuteur: 2 },
    { id: "ff".repeat(16), trames: [octets(4140, 0x73)], depuis: 1_700_000_000_001, epoque: 4, clair: null, minuteur: 0 },
  ],
  accepte: false,
  qr: true,
  actif: true,
  maj: 1_700_000_000_002,
  pseudo: "bob",
  profil: true,
  retenus: [{ id: "11".repeat(16), trames: [octets(4140, 0x74)], depuis: 1_700_000_000_003, epoque: 5, clair: CLAIR, minuteur: 1 }],
  recents: [{ id: "33".repeat(16), trames: [], depuis: 1_700_000_000_004, epoque: 5, clair: CLAIR, minuteur: 3 }],
  vus: ["22".repeat(16)],
});
const cleDe = (c: ConvGardee) => Buffer.from(c.boite).toString("hex");

async function ouvrir(idb: FakeIdb, v: LockManager, h = H): Promise<Etat> {
  const e = await ouvrirEtat(h, idb, v);
  if (e === "autre_onglet") throw new Error("autre_onglet");
  return e;
}

const entrees = (idb: FakeIdb) => idb.raw().get(COMPTE_DB)?.get("entries") ?? new Map();

describe("messagerie/etat", () => {
  it("chiffre_et_relu : identité, KeyPackages, empreintes vues et conversation relus tels quels à la page suivante", async () => {
    const idb = fakeIndexedDB();
    const v = fauxVerrous();
    const a = await ouvrir(idb, v);
    expect(a.appareil).toEqual({ identite: null, kps: [], vues: [], decisions: 0, publies: [] });
    expect(a.conversations.size).toBe(0);
    await a.ecrireAppareil((x) => ({ ...x, identite: octets(300, 0x1d), kps: [octets(2500, 0x6b)], vues: ["ab".repeat(32)], decisions: 3, publies: [octets(3000, 0x6c)] }));
    await a.ecrire(cleDe(conv()), () => conv());
    await a.ecrire(cleDe(conv()), (c) => ({ ...c!, curseur: 9, envois: c!.envois.slice(1), accepte: true }));
    a.fermer();
    await new Promise((r) => setTimeout(r, 0));
    const b = await ouvrir(idb, v);
    expect(b.appareil).toEqual({ identite: octets(300, 0x1d), kps: [octets(2500, 0x6b)], vues: ["ab".repeat(32)], decisions: 3, publies: [octets(3000, 0x6c)] });
    expect([...b.conversations]).toEqual([[cleDe(conv()), { ...conv(), curseur: 9, envois: conv().envois.slice(1), accepte: true }]]);
  });

  it("cles_prefixees_messagerie : seules des clés messagerie/… sont écrites, à côté de la session", async () => {
    const idb = fakeIndexedDB();
    await sauver(idb, { jeton: "J".repeat(42) + "A", h: H, kCompte: octets(32, 2), credId: null, parRecup: true, genProfil: 1, genPrive: 1 });
    const e = await ouvrir(idb, fauxVerrous());
    await e.ecrireAppareil((x) => ({ ...x, identite: octets(10, 1) }));
    await e.ecrire(cleDe(conv(1)), () => conv(1));
    await e.ecrire(cleDe(conv(2)), () => conv(2));
    const neuves = [...entrees(idb).keys()].filter((k) => k !== "session");
    expect(neuves).toHaveLength(3);
    for (const k of neuves) expect(k).toMatch(/^messagerie\//);
  });

  it("aucun_clair_dans_la_base : ni S_conv, ni identité, ni jeton, ni texte, ni clair d'un envoi", async () => {
    const idb = fakeIndexedDB();
    const e = await ouvrir(idb, fauxVerrous());
    const identite = octets(64, 0x1d);
    await e.ecrireAppareil((x) => ({ ...x, identite }));
    await e.ecrire(cleDe(conv()), () => conv());
    const secrets = [S_CONV, identite, conv().ecriture, conv().lecture, conv().ikAutre, CLAIR, conv().envois[0]!.trames[0]!.slice(0, 32)];
    const bytes: Uint8Array[] = [];
    let text = "";
    const walk = (v: unknown) => {
      if (v instanceof Uint8Array) bytes.push(v);
      else if (typeof v === "string") text += v;
      else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x);
    };
    for (const [k, v] of entrees(idb)) (walk(k), walk(v));
    for (const s of secrets) {
      for (const b of bytes) expect(Buffer.from(b).includes(Buffer.from(s.slice(0, 16)))).toBe(false);
      for (const f of ["hex", "base64", "base64url"] as const) expect(text).not.toContain(Buffer.from(s).toString(f).slice(0, 16));
    }
    expect(text).not.toContain("rendez-vous");
  });

  it("second_onglet_refuse : un second onglet n'ouvre pas la messagerie, il l'ouvre une fois le premier fermé", async () => {
    const idb = fakeIndexedDB();
    const v = fauxVerrous();
    const a = await ouvrir(idb, v);
    expect(await ouvrirEtat(H, idb, v)).toBe("autre_onglet");
    a.fermer();
    await new Promise((r) => setTimeout(r, 0));
    expect(await ouvrirEtat(H, idb, v)).not.toBe("autre_onglet");
  });

  it("Web Locks absents (contexte non sûr, navigateur ancien) : erreur nommée verrous_absents", async () => {
    vi.stubGlobal("navigator", {});
    try {
      await expect(ouvrirEtat(H, fakeIndexedDB())).rejects.toThrow("verrous_absents");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("onglet_gele_refuse : verrou perdu, écriture à une version ancienne refusée, et toutes les suivantes", async () => {
    const idb = fakeIndexedDB();
    const gele = await ouvrir(idb, fauxVerrous());
    await gele.ecrire(cleDe(conv(1)), () => conv(1));
    // Un autre onglet a pris le verrou et écrit la conversation.
    const vivant = await ouvrir(idb, fauxVerrous());
    await vivant.ecrire(cleDe(conv(1)), (c) => ({ ...c!, curseur: 20 }));
    await expect(gele.ecrire(cleDe(conv(1)), (c) => ({ ...c!, curseur: 8 }))).rejects.toThrow("conflit");
    // Une clé que l'autre onglet n'a pas touchée n'est plus écrite non plus.
    await expect(gele.ecrire(cleDe(conv(2)), () => conv(2))).rejects.toThrow("conflit");
    await expect(gele.ecrireAppareil((x) => x)).rejects.toThrow("conflit");
    expect(gele.conversations.get(cleDe(conv(1)))!.curseur).toBe(7);
    await vivant.ecrire(cleDe(conv(1)), (c) => ({ ...c!, curseur: 21 }));
    vivant.fermer();
    const relu = await ouvrir(idb, fauxVerrous());
    expect(relu.conversations.get(cleDe(conv(1)))!.curseur).toBe(21);
    expect(relu.conversations.has(cleDe(conv(2)))).toBe(false);
  });

  it("écritures simultanées d'un même onglet : rangées l'une après l'autre, aucune refusée", async () => {
    const idb = fakeIndexedDB();
    const e = await ouvrir(idb, fauxVerrous());
    await e.ecrire(cleDe(conv()), () => conv());
    await Promise.all([1, 2, 3].map((n) => e.ecrire(cleDe(conv()), (c) => ({ ...c!, curseur: c!.curseur + n }))));
    e.fermer();
    expect((await ouvrir(idb, fauxVerrous())).conversations.get(cleDe(conv()))!.curseur).toBe(13);
  });

  it("enregistrement illisible : conversation absente (retour par le coffre), puis réécrite", async () => {
    const idb = fakeIndexedDB();
    const a = await ouvrir(idb, fauxVerrous());
    await a.ecrire(cleDe(conv()), () => conv());
    a.fermer();
    for (const [k, v] of entrees(idb)) if (k.startsWith("messagerie/conv/")) (v as { ct: Uint8Array }).ct[0]! ^= 1;
    const b = await ouvrir(idb, fauxVerrous());
    expect(b.conversations.size).toBe(0);
    await b.ecrire(cleDe(conv()), (c) => ({ ...(c ?? conv()), curseur: 1 }));
    b.fermer();
    expect((await ouvrir(idb, fauxVerrous())).conversations.get(cleDe(conv()))!.curseur).toBe(1);
  });

  it("autre compte sur l'appareil : l'état du précédent est effacé, rien n'en est rendu", async () => {
    const idb = fakeIndexedDB();
    const a = await ouvrir(idb, fauxVerrous());
    await a.ecrireAppareil((x) => ({ ...x, identite: octets(10, 1) }));
    await a.ecrire(cleDe(conv()), () => conv());
    a.fermer();
    const b = await ouvrir(idb, fauxVerrous(), octets(16, 0x22));
    expect(b.appareil).toEqual({ identite: null, kps: [], vues: [], decisions: 0, publies: [] });
    expect(b.conversations.size).toBe(0);
    expect([...entrees(idb).keys()]).toEqual([]);
  });

  it("deconnexion_efface : après « Se déconnecter », la page suivante repart d'un état vide", async () => {
    const idb = fakeIndexedDB();
    const a = await ouvrir(idb, fauxVerrous());
    await a.ecrireAppareil((x) => ({ ...x, identite: octets(10, 1) }));
    await a.ecrire(cleDe(conv()), () => conv());
    a.fermer();
    await effacer(idb);
    const b = await ouvrir(idb, fauxVerrous());
    expect(b.appareil.identite).toBeNull();
    expect(b.conversations.size).toBe(0);
  });

  it("deconnexion_avec_etat_ouvert : « Se déconnecter » efface la base pendant une écriture ; l'état est fermé d'abord, rien ne revient sur le disque, verrou rendu", async () => {
    const idb = fakeIndexedDB();
    const v = fauxVerrous();
    const a = await ouvrir(idb, v);
    await a.ecrire(cleDe(conv(1)), () => conv(1));
    const enCours = a.ecrire(cleDe(conv(2)), () => conv(2)).catch((e: Error) => e.message);
    await effacer(idb);
    await enCours;
    await expect(a.ecrire(cleDe(conv(3)), () => conv(3))).rejects.toThrow("conflit");
    await new Promise((r) => setTimeout(r, 0));
    expect([...entrees(idb).keys()]).toEqual([]);
    const b = await ouvrir(idb, v);
    expect(b.conversations.size).toBe(0);
  });
});
