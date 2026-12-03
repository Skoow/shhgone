// Verrou de « Mes salons » (D42-70) : dérivations du moteur. Clé du code = HKDF-SHA-256(Argon2id(
// code, sel de 16 octets, 64 Mio, 3 passes), « shhdrop/v3/salons/verrou/code ») ; clé PRF =
// HKDF-SHA-256(sortie PRF, « shhdrop/v3/salons/verrou/prf »). HKDF du moteur (RustCrypto, build
// WebAssembly sous Node) comparé à celui de WebCrypto ; Argon2id remplacé par un double (son
// propre code est prouvé par les vecteurs de engine.test.ts) pour vérifier les paramètres passés.
import { beforeEach, describe, expect, it, vi } from "vitest";

const kdf = vi.hoisted(() => ({ calls: [] as { password: string; salt: Uint8Array; params: unknown }[] }));
vi.mock("./argon2", async (orig) => ({
  ...(await orig<typeof import("./argon2")>()),
  passwordKey: async (_e: unknown, password: string, salt: Uint8Array, params: unknown) => {
    kdf.calls.push({ password, salt: salt.slice(), params });
    return new Uint8Array(32).fill(password.charCodeAt(0));
  },
}));

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
async function hkdf(ikm: Uint8Array, info: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", ikm as Uint8Array<ArrayBuffer>, "HKDF", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode(info) }, k, 256)));
}

beforeEach(() => void (kdf.calls.length = 0));

describe("verrou de Mes salons : dérivations", () => {
  it("clé du code : Argon2id (64 Mio, 3 passes, sel donné) puis HKDF « shhdrop/v3/salons/verrou/code »", async () => {
    const { cleVerrouCode } = await import("./index");
    const sel = new Uint8Array(16).fill(7);
    const k = await cleVerrouCode("1234", sel);
    expect(kdf.calls).toEqual([{ password: "1234", salt: sel, params: { ops: 3, mem: 64 * 1024 * 1024 } }]);
    expect(hex(k)).toBe(await hkdf(new Uint8Array(32).fill("1".charCodeAt(0)), "shhdrop/v3/salons/verrou/code"));
    // Un autre code donne une autre clé.
    expect(hex(await cleVerrouCode("9234", sel))).not.toBe(hex(k));
  });

  it("clé PRF : HKDF « shhdrop/v3/salons/verrou/prf », distincte de celle du code", async () => {
    const { cleVerrouPrf } = await import("./index");
    const p = new Uint8Array(32).fill(0x31);
    const k = await cleVerrouPrf(p);
    expect(hex(k)).toBe(await hkdf(p, "shhdrop/v3/salons/verrou/prf"));
    expect(hex(k)).not.toBe(await hkdf(p, "shhdrop/v3/salons/verrou/code"));
  });
});
