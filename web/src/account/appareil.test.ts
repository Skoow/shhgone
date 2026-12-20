// Clé d'appareil (D42-119) : une paire ECDSA P-256 par appareil, gardée dans `shhdrop-appareil`,
// clé privée non extractible ; signature r ‖ s de « shhdrop/v3/compte/appareil\0 » ‖ défi.
import { describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { utf8 } from "../engine/pure";
import { defiRecup, signerAppareil } from "./appareil";

const verifie = async (cle: Uint8Array, sig: Uint8Array, defi: Uint8Array) => {
  const pub = await crypto.subtle.importKey("raw", cle as Uint8Array<ArrayBuffer>, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const msg = new Uint8Array([...utf8("shhdrop/v3/compte/appareil\0"), ...defi]);
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, sig as Uint8Array<ArrayBuffer>, msg);
};

describe("clé d'appareil", () => {
  it("même clé à chaque signature, et après une relecture de la base ; signature vérifiable, liée au défi", async () => {
    const idb = fakeIndexedDB();
    const defi = new Uint8Array(32).fill(3);
    const a = await signerAppareil(idb, defi);
    expect([a.cle.length, a.sig.length, a.cle[0]]).toEqual([65, 64, 4]);
    expect(await verifie(a.cle, a.sig, defi)).toBe(true);
    expect(await verifie(a.cle, a.sig, new Uint8Array(32).fill(4))).toBe(false);
    expect((await signerAppareil(idb, defi)).cle).toEqual(a.cle);
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]);
    // Page rechargée (module neuf), même base : même clé.
    vi.resetModules();
    const relu = await import("./appareil");
    expect((await relu.signerAppareil(idb, defi)).cle).toEqual(a.cle);
    // Autre appareil : autre clé.
    expect((await signerAppareil(fakeIndexedDB(), defi)).cle).not.toEqual(a.cle);
  });

  it("sans IndexedDB : une clé en mémoire ; défi de 32 octets seulement ; défi de recup = SHA-256 de la preuve", async () => {
    const x = await signerAppareil(null, new Uint8Array(32));
    expect((await signerAppareil(null, new Uint8Array(32))).cle).toEqual(x.cle);
    await expect(signerAppareil(null, new Uint8Array(31))).rejects.toThrow("appareil");
    expect(Buffer.from(await defiRecup("abc")).toString("hex")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
