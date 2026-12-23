// Ce que le compte garde sur l'appareil (conception compte §9, D7 ; conception du compte par
// passkey §5.5) : session gardée (toujours, D42-65) et clé locale (passkey qui n'ouvre pas les
// données ici), chiffrées par une clé AES-GCM NON EXTRACTIBLE dans IndexedDB `shhdrop-compte` ;
// rien en clair ; « Se déconnecter » supprime la base entière.
import { describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { COMPTE_DB, ecrireMessagerie, ecrireReglageVerrou, effacer, effacerMessagerie, inscrireAvantEffacer, lire, lireCle, lireGens, lireMessagerie, lireReglageVerrou, sauver, sauverCle, sauverGens, sessionGardee, type Sauvegarde } from "./persist";

const sv = (): Sauvegarde => ({
  jeton: "J".repeat(42) + "A", // base64url canonique de 32 octets
  h: new Uint8Array(16).fill(0x11),
  kCompte: new Uint8Array(32).fill(0x22),
  credId: new Uint8Array(20).fill(0x33),
  parRecup: false,
  genProfil: 4,
  genPrive: 9,
});

/** Tout ce qui est « sur disque », en octets et en texte. */
function disque(idb: ReturnType<typeof fakeIndexedDB>): { bytes: Uint8Array[]; keys: CryptoKey[]; text: string } {
  const bytes: Uint8Array[] = [];
  const keys: CryptoKey[] = [];
  let text = "";
  const walk = (v: unknown) => {
    if (v instanceof Uint8Array) bytes.push(v);
    else if (v instanceof CryptoKey) keys.push(v);
    else if (typeof v === "string") text += v;
    else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x);
  };
  for (const [, stores] of idb.raw()) for (const [, m] of stores) for (const [k, v] of m) (walk(k), walk(v));
  return { bytes, keys, text };
}
const has = (hay: Uint8Array, needle: Uint8Array) => Buffer.from(hay).includes(Buffer.from(needle));

describe("persistance de la session et de la clé locale", () => {
  it("lire sans base : null, et rien n'est créé", async () => {
    const idb = fakeIndexedDB();
    expect(await lire(idb)).toBeNull();
    expect(await lireCle(idb, new Uint8Array(16))).toBeNull();
    expect([...idb.raw().keys()]).toEqual([]);
  });

  it("sauver puis lire : même contenu ; base shhdrop-compte ; clé non extractible ; aucun clair", async () => {
    const idb = fakeIndexedDB();
    await sauver(idb, sv());
    await sauverCle(idb, { h: sv().h, kCompte: new Uint8Array(32).fill(0x44) });
    expect(await lire(idb)).toEqual(sv());
    expect(await lireCle(idb, sv().h)).toEqual(new Uint8Array(32).fill(0x44));
    expect([...idb.raw().keys()]).toEqual([COMPTE_DB]);
    expect(COMPTE_DB).toBe("shhdrop-compte");
    const d = disque(idb);
    expect(d.keys.length).toBe(1);
    expect(d.keys[0]!.extractable).toBe(false);
    expect(d.text).not.toContain("JJJJ");
    for (const b of d.bytes) {
      for (const secret of [sv().kCompte, new Uint8Array(32).fill(0x44), sv().h, sv().credId!, new TextEncoder().encode("JJJJJJJJ")]) expect(has(b, secret)).toBe(false);
    }
  });

  it("clé locale : seulement pour son compte ; session sans passkey liée (clé de récupération)", async () => {
    const idb = fakeIndexedDB();
    await sauverCle(idb, { h: sv().h, kCompte: sv().kCompte });
    expect(await lireCle(idb, new Uint8Array(16).fill(0x12))).toBeNull();
    await sauver(idb, { ...sv(), credId: null, parRecup: true });
    expect(await lire(idb)).toMatchObject({ credId: null, parRecup: true });
  });

  it("effacer (« Se déconnecter ») : session gardée et clé locale partent", async () => {
    const idb = fakeIndexedDB();
    await sauver(idb, sv());
    await sauverCle(idb, { h: sv().h, kCompte: sv().kCompte });
    await effacer(idb);
    expect(await lire(idb)).toBeNull();
    expect([...idb.raw().keys()]).toEqual([]);
    expect(await lireCle(idb, sv().h)).toBeNull();
  });

  it("effacer : la base part même si un arrêt inscrit échoue", async () => {
    const idb = fakeIndexedDB();
    await sauver(idb, sv());
    inscrireAvantEffacer(idb, async () => {
      throw new Error("arret");
    });
    await expect(effacer(idb)).rejects.toThrow("arret");
    expect([...idb.raw().keys()]).toEqual([]);
  });

  it("enregistrement abîmé ou illisible : null (la session redemande la passkey)", async () => {
    const idb = fakeIndexedDB();
    await sauver(idb, sv());
    for (const [, stores] of idb.raw()) for (const [, m] of stores) for (const [, v] of m) if ((v as { ct?: Uint8Array }).ct) (v as { ct: Uint8Array }).ct[0]! ^= 1;
    expect(await lire(idb)).toBeNull();
  });
});

// D42-43 : plus grands gen vus, gardés à part de la session.
describe("gen vus des coffres", () => {
  it("jamais moins que déjà retenu ; un autre compte : rien ; h jamais écrit ; effacés avec la base", async () => {
    const idb = fakeIndexedDB();
    const h = new Uint8Array(16).fill(0xa7);
    expect(await lireGens(idb, h)).toBeNull();
    await sauverGens(idb, h, { genProfil: 4, genPrive: 9 });
    await sauverGens(idb, h, { genProfil: 3, genPrive: 12 });
    expect(await lireGens(idb, h)).toEqual({ genProfil: 4, genPrive: 12 });
    expect(await lireGens(idb, new Uint8Array(16).fill(1))).toBeNull();
    const d = disque(idb);
    expect(d.text).not.toContain(Buffer.from(h).toString("base64url"));
    expect(d.bytes.some((b) => Buffer.from(b).includes(Buffer.from(h)))).toBe(false);
    await effacer(idb);
    expect(await lireGens(idb, h)).toBeNull();
  });

  it("deux onglets à la fois : jamais de recul", async () => {
    const h = new Uint8Array(16).fill(0xa7);
    vi.resetModules();
    const autre = await import("./persist");
    for (let i = 0; i < 20; i++) {
      const idb = fakeIndexedDB();
      await sauverGens(idb, h, { genProfil: 5, genPrive: 5 });
      await Promise.all([sauverGens(idb, h, { genProfil: 7, genPrive: 5 }), autre.sauverGens(idb, h, { genProfil: 6, genPrive: 6 })]);
      expect(await lireGens(idb, h)).toEqual({ genProfil: 7, genPrive: 6 });
    }
  });
});

// Verrou d'ouverture (16 décembre) : copie du réglage du coffre de profil, pour décider au chargement.
describe("copie du réglage du verrou", () => {
  it("reglage_absent_actif_5_min : sans base (rien n'est créé), autre compte ou après « Se déconnecter » ; chiffrée, h jamais écrit", async () => {
    const idb = fakeIndexedDB();
    const h = new Uint8Array(16).fill(0xa7);
    expect(await lireReglageVerrou(idb, h)).toEqual({ actif: true, delai: 300_000 });
    expect([...idb.raw().keys()]).toEqual([]);
    await ecrireReglageVerrou(idb, h, { actif: false, delai: 900_000 });
    expect(await lireReglageVerrou(idb, h)).toEqual({ actif: false, delai: 900_000 });
    expect(await lireReglageVerrou(idb, new Uint8Array(16).fill(1))).toEqual({ actif: true, delai: 300_000 });
    const d = disque(idb);
    expect(d.text).not.toContain("actif");
    expect(d.bytes.some((b) => Buffer.from(b).includes(Buffer.from(h)))).toBe(false);
    await effacer(idb);
    expect(await lireReglageVerrou(idb, h)).toEqual({ actif: true, delai: 300_000 });
  });
});

// Page « /s » (D42-75) : savoir si une session est gardée, sans rien créer ni déchiffrer.
describe("sessionGardee", () => {
  it("sans base : faux, rien créé ; clé locale seule : faux ; session gardée : vrai ; déconnexion : faux", async () => {
    const idb = fakeIndexedDB();
    expect(await sessionGardee(idb)).toBe(false);
    expect([...idb.raw().keys()]).toEqual([]);
    await sauverCle(idb, { h: new Uint8Array(16), kCompte: new Uint8Array(32) });
    expect(await sessionGardee(idb)).toBe(false);
    await sauver(idb, sv());
    expect(await sessionGardee(idb)).toBe(true);
    await effacer(idb);
    expect(await sessionGardee(idb)).toBe(false);
    expect(COMPTE_DB).toBe("shhdrop-compte");
  });
});

// État de la messagerie (plan du transport, décisions 16 et 28) : enregistrements `messagerie/…`
// du magasin `entries`, chiffrés comme le reste, écrits seulement à la version lue.
describe("état de la messagerie", () => {
  const clair = new TextEncoder().encode("etat MLS secret de la conversation");

  it("sans base : rien, et rien n'est créé", async () => {
    const idb = fakeIndexedDB();
    expect((await lireMessagerie(idb)).size).toBe(0);
    expect([...idb.raw().keys()]).toEqual([]);
  });

  it("cles_prefixees_messagerie : une autre clé est refusée, rien n'est écrit", async () => {
    const idb = fakeIndexedDB();
    for (const k of ["session", "gens", "messagerie", "Messagerie/x", "x/messagerie/y"]) await expect(ecrireMessagerie(idb, k, clair, 0)).rejects.toThrow("cle_invalide");
    expect([...idb.raw().keys()]).toEqual([]);
    expect(await ecrireMessagerie(idb, "messagerie/appareil", clair, 0)).toBe("ok");
    expect([...idb.raw().get(COMPTE_DB)!.get("entries")!.keys()]).toEqual(["messagerie/appareil"]);
  });

  it("chiffre_et_relu : relu avec sa version ; aucun clair sur disque ; lié à sa clé ; la session est à part", async () => {
    const idb = fakeIndexedDB();
    await sauver(idb, sv());
    expect(await ecrireMessagerie(idb, "messagerie/a", clair, 0)).toBe("ok");
    expect(await ecrireMessagerie(idb, "messagerie/a", new Uint8Array([7]), 1)).toBe("ok");
    expect(await ecrireMessagerie(idb, "messagerie/b", clair, 0)).toBe("ok");
    const lu = await lireMessagerie(idb);
    expect([...lu.keys()].sort()).toEqual(["messagerie/a", "messagerie/b"]);
    expect(lu.get("messagerie/a")).toEqual({ version: 2, valeur: new Uint8Array([7]) });
    expect(lu.get("messagerie/b")).toEqual({ version: 1, valeur: clair });
    for (const b of disque(idb).bytes) expect(has(b, clair.slice(0, 12))).toBe(false);
    // Enregistrement d'une clé recopié sous une autre : illisible (données authentifiées), version gardée.
    const e = idb.raw().get(COMPTE_DB)!.get("entries")!;
    e.set("messagerie/a", e.get("messagerie/b"));
    expect((await lireMessagerie(idb)).get("messagerie/a")).toEqual({ version: 1, valeur: null });
    expect(await lire(idb)).toEqual(sv());
  });

  it("conflit_de_version_refuse : une écriture à une version dépassée ne change rien", async () => {
    const idb = fakeIndexedDB();
    expect(await ecrireMessagerie(idb, "messagerie/a", clair, 0)).toBe("ok");
    expect(await ecrireMessagerie(idb, "messagerie/a", new Uint8Array([1]), 0)).toBe("conflit");
    expect(await ecrireMessagerie(idb, "messagerie/a", new Uint8Array([1]), 2)).toBe("conflit");
    expect((await lireMessagerie(idb)).get("messagerie/a")).toEqual({ version: 1, valeur: clair });
  });

  it("deconnexion_efface : « Se déconnecter » emporte l'état ; effacerMessagerie n'emporte que lui", async () => {
    const idb = fakeIndexedDB();
    await sauver(idb, sv());
    await ecrireMessagerie(idb, "messagerie/a", clair, 0);
    await effacerMessagerie(idb);
    expect((await lireMessagerie(idb)).size).toBe(0);
    expect(await lire(idb)).toEqual(sv());
    await ecrireMessagerie(idb, "messagerie/a", clair, 0);
    await effacer(idb);
    expect((await lireMessagerie(idb)).size).toBe(0);
    expect([...idb.raw().keys()]).toEqual([]);
  });
});
