// Liste de « Salons » (décision du propriétaire du 6 décembre : code d'accès retiré, confirmation
// par passkey sur Salons) : clé d'enveloppe de K_L = HKDF-SHA-256(sortie PRF d'une passkey du
// compte, « shhdrop/v3/salons/liste/prf »). HKDF du moteur (RustCrypto, build WebAssembly sous
// Node) comparé à celui de WebCrypto. Le code d'accès (Argon2id d'un code à 6 chiffres) est retiré :
// plus aucune dérivation « shhdrop/v3/salons/verrou/code ».
import { describe, expect, it } from "vitest";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
async function hkdf(ikm: Uint8Array, info: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", ikm as Uint8Array<ArrayBuffer>, "HKDF", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode(info) }, k, 256)));
}

describe("liste de Salons : dérivation", () => {
  it("clé PRF : HKDF « shhdrop/v3/salons/liste/prf », distincte de l'ancienne étiquette du verrou", async () => {
    const { cleListeSalonsPrf } = await import("./index");
    const p = new Uint8Array(32).fill(0x31);
    const k = await cleListeSalonsPrf(p);
    expect(k.length).toBe(32);
    expect(hex(k)).toBe(await hkdf(p, "shhdrop/v3/salons/liste/prf"));
    expect(hex(k)).not.toBe(await hkdf(p, "shhdrop/v3/salons/verrou/prf"));
  });

  it("le code d'accès est retiré du moteur", async () => {
    const m = (await import("./index")) as Record<string, unknown>;
    expect(m.cleVerrouCode).toBeUndefined();
    expect(m.cleVerrouPrf).toBeUndefined();
  });
});
