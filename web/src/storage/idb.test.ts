// Accès au stockage chiffré de l'appareil (storage/idb.ts) et effacement des bases de l'ancien
// service (storage/anciennes-bases.ts).
import { describe, expect, it, vi } from "vitest";
import { BASES_RETIREES, effacerAnciennesBases } from "./anciennes-bases";
import { fakeIndexedDB } from "./fake-idb.test-helper";
import { idbBackend } from "./idb";

const cle = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
const rec = () => ({ iv: new Uint8Array(12), ct: new Uint8Array([1, 2, 3]) });

describe("storage/idb : base IndexedDB", () => {
  it("exists : faux tant que rien n'est gardé, et la vérification ne crée aucune base", async () => {
    const idb = fakeIndexedDB();
    expect(await idbBackend(idb, "shh-test").exists()).toBe(false);
    expect(idb.raw().has("shh-test")).toBe(false);
    await idbBackend(idb, "shh-test").put("a", rec());
    expect(await idbBackend(idb, "shh-test").exists()).toBe(true);
  });
  it("la clé gardée fait foi : un second chargement rend la même ; non extractible", async () => {
    const idb = fakeIndexedDB();
    const k1 = await idbBackend(idb, "shh-test").key(await cle());
    const k2 = await idbBackend(idb, "shh-test").key(await cle());
    expect(k2).toBe(k1);
    expect(k1.extractable).toBe(false);
  });
  it("put, all, del, clear, drapeaux, drop", async () => {
    const b = idbBackend(fakeIndexedDB(), "shh-test");
    await b.put("a", rec());
    await b.put("b", rec());
    expect((await b.all()).map(([k]) => k).sort()).toEqual(["a", "b"]);
    await b.del("a");
    expect((await b.all()).map(([k]) => k)).toEqual(["b"]);
    await b.setFlag("on", true);
    expect(await b.flag("on")).toBe(true);
    await b.clear();
    expect(await b.all()).toEqual([]);
    await b.drop();
    expect(await b.exists()).toBe(false);
  });
  it("del : dit si l'entrée existait", async () => {
    const b = idbBackend(fakeIndexedDB(), "shh-test");
    await b.put("a", rec());
    expect(await b.del("a")).toBe(true);
    expect(await b.del("a")).toBe(false);
  });
  it("putSi_refuse_version_changee : écrit (ou efface) seulement à la version lue (0 si absent), puis la suivante", async () => {
    const b = idbBackend(fakeIndexedDB(), "shh-test");
    expect(await b.putSi("a", rec(), 1)).toBe(false);
    expect(await b.all()).toEqual([]);
    expect(await b.putSi("a", rec(), 0)).toBe(true);
    expect(await b.putSi("a", rec(), 0)).toBe(false);
    expect(await b.putSi("a", { ...rec(), ct: new Uint8Array([9]) }, 1)).toBe(true);
    expect(await b.all()).toEqual([["a", { iv: new Uint8Array(12), ct: new Uint8Array([9]), v: 2 }]]);
    expect(await b.putSi("a", null, 1)).toBe(false);
    expect(await b.putSi("a", null, 2)).toBe(true);
    expect(await b.all()).toEqual([]);
  });
  it("connexion coupée par le navigateur : la prochaine opération rouvre la base", async () => {
    const idb = fakeIndexedDB();
    const ouverts: IDBDatabase[] = [];
    const open = idb.open.bind(idb);
    idb.open = (...a) => {
      const r = open(...a);
      const succes = () => ouverts.push(r.result);
      queueMicrotask(succes);
      return r;
    };
    const b = idbBackend(idb, "shh-test");
    await b.put("a", rec());
    ouverts[0]!.transaction = () => {
      throw new DOMException("fermée", "InvalidStateError");
    };
    ouverts[0]!.onclose!({} as Event);
    expect(await b.get("a")).toEqual(rec());
  });
});

describe("bases de l'ancien service", () => {
  it("toutes supprimées au démarrage, clé et entrées comprises ; celles du compte et de l'appareil restent", async () => {
    const idb = fakeIndexedDB();
    const GARDEES = ["shhdrop-compte", "shhdrop-appareil"];
    for (const nom of [...BASES_RETIREES, ...GARDEES]) {
      const b = idbBackend(idb, nom);
      await b.key(await cle());
      await b.put("entree", rec());
    }
    effacerAnciennesBases(idb);
    await new Promise((r) => setTimeout(r, 0));
    expect([...idb.raw().keys()].sort()).toEqual([...GARDEES].sort());
  });

  it("entrées de l'onglet : liens et partages gardés retirés, le reste non", () => {
    const m: Record<string, string> = { "shh.og": "x", "shh.ol": "x", "shhdrop-salon-lien": "x", "shhdrop-partages-onglet:a": "x", autre: "x" };
    vi.stubGlobal("sessionStorage", Object.defineProperty(m, "removeItem", { value: (k: string) => void delete m[k] }));
    effacerAnciennesBases(fakeIndexedDB());
    vi.unstubAllGlobals();
    expect(Object.keys(m)).toEqual(["autre"]);
  });

  it("aucune base : rien n'est créé ; IndexedDB absent ou qui lève : aucune erreur", () => {
    const idb = fakeIndexedDB();
    effacerAnciennesBases(idb);
    expect(idb.raw().size).toBe(0);
    expect(() => effacerAnciennesBases(undefined)).not.toThrow();
    const casse = {
      deleteDatabase: () => {
        throw new DOMException("refus", "SecurityError");
      },
    };
    expect(() => effacerAnciennesBases(casse)).not.toThrow();
  });
});
