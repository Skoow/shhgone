// État de la messagerie gardé sur l'appareil (plan du transport, tâche 8 ; décisions 10, 16, 23, 28).
import { describe, expect, it, vi } from "vitest";
import { COMPTE_DB, ecrireMessagerie, effacer, lireMessagerie, sauver } from "../account/persist";
import { dump, fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { REFUSES, echeance, ouvrirEtat, purgerClairs, sortir, type ConvGardee, type Envoi, type Etat } from "./etat";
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
    { id: "00".repeat(16), trames: [octets(4140, 0x71), octets(4140, 0x72)], depuis: 1_700_000_000_000, echeance: 1_700_000_300_000, epoque: 3, clair: CLAIR, minuteur: 2, profil: false },
    { id: "ff".repeat(16), trames: [octets(4140, 0x73)], depuis: 1_700_000_000_001, echeance: 1_700_000_000_001, epoque: 4, clair: null, minuteur: 0, profil: false },
  ],
  accepte: false,
  qr: true,
  actif: true,
  maj: 1_700_000_000_002,
  pseudo: "bob",
  profil: true,
  retenus: [{ id: "11".repeat(16), trames: [octets(4140, 0x74)], depuis: 1_700_000_000_003, echeance: 1_702_592_000_003, epoque: 5, clair: CLAIR, minuteur: 1, profil: true }],
  recents: [{ id: "33".repeat(16), trames: [], depuis: 1_700_000_000_004, echeance: 1_700_003_600_004, epoque: 5, clair: CLAIR, minuteur: 3, profil: false }],
  expires: ["44".repeat(16)],
  refuses: [{ id: "55".repeat(16), raison: "boite" }],
  vus: ["22".repeat(16)],
  perdue: true,
  cree: 1_699_000_000_000,
  retourDepuis: 1_699_500_000_000,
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
    const disque = dump(idb.raw());
    expect(disque).toContain("messagerie/conv/");
    for (const s of secrets) for (const f of ["latin1", "hex", "base64", "base64url"] as const) expect(disque).not.toContain(Buffer.from(s.slice(0, 15)).toString(f));
    expect(disque).not.toContain("rendez-vous");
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

  it("ouverture en échec : verrou rendu, la suivante réussit", async () => {
    const idb = fakeIndexedDB();
    const v = fauxVerrous();
    idb.failOpen = true;
    await expect(ouvrirEtat(H, idb, v)).rejects.toThrow();
    idb.failOpen = false;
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

  it("enregistrement illisible : ses octets (copies en clair chiffrées, clés) ne restent pas sur l'appareil", async () => {
    const idb = fakeIndexedDB();
    const a = await ouvrir(idb, fauxVerrous());
    await a.ecrire(cleDe(conv()), () => conv());
    a.fermer();
    for (const [k, v] of entrees(idb)) if (k.startsWith("messagerie/conv/")) (v as { ct: Uint8Array }).ct[0]! ^= 1;
    await ouvrir(idb, fauxVerrous());
    await vi.waitFor(() => expect([...entrees(idb).keys()].filter((k) => k.startsWith("messagerie/conv/"))).toEqual([]));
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

  it("echeance_par_minuteur : Commit, « Dès lu » (borne de la boîte d'envoi, 30 j), 5 min, 1 h, 24 h, 7 j, 30 j", () => {
    const t = 1_700_000_000_000;
    expect([0, 1, 2, 3, 4, 5, 6].map((m) => echeance(m, t) - t)).toEqual([0, 2_592_000_000, 300_000, 3_600_000, 86_400_000, 604_800_000, 2_592_000_000]);
  });

  const T = 1_700_000_000_000;
  const envoi = (id: string, minuteur: number, trames: Uint8Array[] = []): Envoi => ({ id: id.repeat(32), trames, depuis: T, echeance: echeance(minuteur, T), epoque: 2, clair: minuteur === 0 ? null : CLAIR, minuteur, profil: false });
  const avec = (e: Partial<ConvGardee>): ConvGardee => ({ ...conv(), envois: [], retenus: null, recents: [], ...e });

  it("envoi_non_remis_perd_son_clair_et_garde_ses_trames : à l'échéance, le clair part, les trames chiffrées restent ; un Commit reste tel quel", () => {
    const c = avec({ envois: [envoi("a", 2, [octets(4140, 0x71)]), envoi("b", 0, [octets(4140, 0x72)])] });
    expect(purgerClairs(c, T + 299_999)).toBe(c);
    expect(purgerClairs(c, T + 300_000).envois).toEqual([{ ...c.envois[0]!, clair: null }, c.envois[1]]);
  });

  it("horloge_reculee_efface : maintenant plus de 5 min sous `depuis` vaut échéance passée", () => {
    const c = avec({ envois: [envoi("a", 6, [octets(4140, 0x71)])], recents: [envoi("b", 6)] });
    expect(purgerClairs(c, T - 300_000)).toBe(c);
    const x = purgerClairs(c, T - 300_001);
    expect([x.envois[0]!.clair, x.recents]).toEqual([null, []]);
  });

  it("retenus_suivent_la_meme_regle : copie retenue d'un retour effacée à son échéance, comme les récents", () => {
    const c = avec({ retenus: [envoi("a", 2), envoi("b", 3)], recents: [envoi("a", 2), envoi("b", 3)] });
    const x = purgerClairs(c, T + 300_000);
    expect([x.retenus, x.recents]).toEqual([[c.retenus![1]], [c.recents[1]]]);
    expect(purgerClairs(c, T + 3_600_000)).toMatchObject({ retenus: [], recents: [] });
  });

  it("des_lu_jamais_dans_recents : une copie « Dès lu » n'est jamais gardée dans les récents", () => {
    expect(purgerClairs(avec({ recents: [envoi("a", 1)] }), T).recents).toEqual([]);
  });

  it("des_lu_retenu_jusqu_a_l_accuse : un « Dès lu » de l'utilisateur quitte les retenus avec la boîte d'envoi ; le profil y reste", () => {
    const profil = { ...envoi("p", 1), profil: true };
    const c = avec({ envois: [envoi("a", 1)], retenus: [envoi("a", 1), envoi("b", 1), profil] });
    expect(purgerClairs(c, T).retenus).toEqual([c.retenus![0], profil]);
    expect(purgerClairs(sortir(c, "a".repeat(32), null), T).retenus).toEqual([profil]);
  });

  it("sortir : l'envoi quitte la file ; refusé par le serveur, ses copies en clair (récents, retenus) aussi", () => {
    const c = avec({ envois: [envoi("a", 3), envoi("b", 3)], recents: [envoi("a", 3)], retenus: [envoi("a", 3)] });
    expect(sortir(c, "a".repeat(32), null)).toMatchObject({ envois: [c.envois[1]], recents: c.recents, retenus: c.retenus });
    expect(sortir(c, "a".repeat(32), "trame")).toMatchObject({ envois: [c.envois[1]], recents: [], retenus: [], refuses: [...c.refuses, { id: "a".repeat(32), raison: "trame" }] });
  });

  it("refus gardés : les REFUSES derniers", () => {
    let c = avec({ refuses: [] });
    for (let i = 0; i <= REFUSES; i++) c = sortir(c, String(i), "boite");
    expect(c.refuses.map((r) => r.id)).toEqual(Array.from({ length: REFUSES }, (_, i) => String(i + 1)));
  });

  it("effacer : la conversation quitte la base et la mémoire ; récrite ensuite depuis rien ; refusée après une écriture d'un autre onglet", async () => {
    const idb = fakeIndexedDB();
    const v = fauxVerrous();
    const a = await ouvrir(idb, v);
    await a.ecrire(cleDe(conv(1)), () => conv(1));
    await a.ecrire(cleDe(conv(2)), () => conv(2));
    await a.effacer(cleDe(conv(1)));
    expect([...a.conversations.keys()]).toEqual([cleDe(conv(2))]);
    expect([...entrees(idb).keys()]).toEqual(["messagerie/conv/" + cleDe(conv(2))]);
    await a.ecrire(cleDe(conv(1)), (c) => {
      expect(c).toBeUndefined();
      return conv(1);
    });
    // Un autre onglet a écrit la conversation 2 : l'effacement est refusé, rien ne change.
    const [, l] = [...(await lireMessagerie(idb))].find(([k]) => k.endsWith(cleDe(conv(2))))!;
    await ecrireMessagerie(idb, "messagerie/conv/" + cleDe(conv(2)), l.valeur!, l.version);
    await expect(a.effacer(cleDe(conv(2)))).rejects.toThrow("conflit");
    expect(entrees(idb).has("messagerie/conv/" + cleDe(conv(2)))).toBe(true);
    a.fermer();
    await new Promise((r) => setTimeout(r, 0));
    const b = await ouvrir(idb, v);
    expect([...b.conversations.keys()].sort()).toEqual([cleDe(conv(1)), cleDe(conv(2))]);
  });

  it("champs_absents_lus_par_defaut : un envoi gardé avant l'échéance la reçoit de son minuteur (un ancien « 5 min » est échu), sans `profil` c'est un message, sans `expires` ni `refuses` aucun, sans `perdue` pas perdue, sans `cree` créée à `maj`, sans `retour_depuis` aucun retour en cours", async () => {
    const idb = fakeIndexedDB();
    const a = await ouvrir(idb, fauxVerrous());
    await a.ecrire(cleDe(conv()), () => conv());
    a.fermer();
    // Enregistrement écrit par la version d'avant (sans `echeance`) : réécrit tel quel, sans ce champ.
    const [[cle, l]] = [...(await lireMessagerie(idb))].filter(([k]) => k.startsWith("messagerie/conv/"));
    const j = JSON.parse(new TextDecoder().decode(l!.valeur!)) as { envois: { echeance?: number }[]; recents: { echeance?: number }[]; retenus: { echeance?: number }[] };
    delete (j as { expires?: string[] }).expires;
    delete (j as { refuses?: unknown[] }).refuses;
    delete (j as { perdue?: boolean }).perdue;
    delete (j as { cree?: number }).cree;
    delete (j as { retour_depuis?: number }).retour_depuis;
    for (const e of [...j.envois, ...j.recents, ...j.retenus] as { echeance?: number; profil?: boolean }[]) {
      delete e.echeance;
      delete e.profil;
    }
    await ecrireMessagerie(idb, cle!, new TextEncoder().encode(JSON.stringify(j)), l!.version);
    const b = await ouvrir(idb, fauxVerrous());
    const g = b.conversations.get(cleDe(conv()))!;
    const sansProfil = (l: Envoi[]) => l.map((e) => ({ ...e, profil: false }));
    expect(g).toEqual({ ...conv(), envois: sansProfil(conv().envois), retenus: sansProfil(conv().retenus!), recents: sansProfil(conv().recents), expires: [], refuses: [], perdue: false, cree: conv().maj, retourDepuis: null });
    expect(purgerClairs(g, T + 300_000).envois[0]!.clair).toBeNull();
  });
});
