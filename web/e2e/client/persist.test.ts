// État de la messagerie gardé dans la base du compte (persist.ts) : chiffré, versionné, effacé
// avec le compte.
import { describe, expect, it } from "vitest";
import { COMPTE_DB, effacer, lire, sauver, type Sauvegarde } from "../../src/account/persist";
import { fakeIndexedDB } from "../../src/storage/fake-idb.test-helper";
import { ecrireMessagerie, effacerMessagerie, lireMessagerie } from "./persist";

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
