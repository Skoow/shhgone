// Nom d'appareil d'une session (conception compte §8.5, §9.3) : calculé sur l'appareil, chiffré
// par K_etiquette en 64 octets fixes ; le serveur ne le voit jamais en clair.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ETIQUETTE_LEN, estMobile, lienPasskey, lienSession, nettoyerNom, nomAppareil, ouvrirEtiquette, scellerEtiquette } from "./device";

const key = () => crypto.subtle.importKey("raw", new Uint8Array(32).fill(9), "AES-GCM", false, ["encrypt", "decrypt"]);
const H = new Uint8Array(16).fill(1);
const L = lienSession(new Uint8Array(16).fill(7));

describe("nom d'appareil", () => {
  it("navigateur et sorte d'appareil, rien d'autre (ni version, ni système précis)", () => {
    // COMPTE-10 (6 décembre) : famille du système, jamais de version.
    expect(nomAppareil("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe("Firefox · Linux");
    expect(nomAppareil("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari · iPhone");
    expect(nomAppareil("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36")).toBe("Chrome · Android");
    expect(nomAppareil("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0")).toBe("Edge · Windows");
    expect(nomAppareil("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36 EdgA/140.0")).toBe("Edge · Android");
    expect(nomAppareil("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/140.0 Mobile/15E148 Safari/605.1.15")).toBe("Edge · iPhone");
    expect(nomAppareil("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")).toBe("Safari · macOS");
    expect(nomAppareil("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36")).toBe("Chrome · ChromeOS");
    expect(nomAppareil("Mozilla/5.0 (Mobile; rv:140.0) Gecko/140.0 Firefox/140.0")).toBe("Firefox · téléphone");
    expect(nomAppareil("")).toBe("Navigateur · ordinateur");
  });
});

// Décision du 25 novembre (conception §18) : téléphone ou tablette → passkey de l'appareil ;
// ordinateur → téléphone d'abord. Sans reniflage de l'agent.
describe("téléphone ou ordinateur", () => {
  const mm = (coarse: boolean) => (q: string) => ({ matches: q === "(pointer: coarse)" && coarse });
  it("userAgentData.mobile à true : mobile, quel que soit le pointeur", () => {
    expect(estMobile({ userAgentData: { mobile: true }, matchMedia: mm(false) })).toBe(true);
  });
  it("pointeur principal grossier (Safari iOS, tablettes, Android tablette où mobile vaut false) : mobile", () => {
    expect(estMobile({ matchMedia: mm(true) })).toBe(true);
    expect(estMobile({ userAgentData: { mobile: false }, matchMedia: mm(true) })).toBe(true);
  });
  it("souris ou pavé tactile : ordinateur ; rien de connu, matchMedia qui jette, mobile non booléen : ordinateur", () => {
    expect(estMobile({ userAgentData: { mobile: false }, matchMedia: mm(false) })).toBe(false);
    expect(estMobile({})).toBe(false);
    expect(estMobile({ userAgentData: { mobile: "true" }, matchMedia: mm(false) })).toBe(false);
    expect(
      estMobile({
        matchMedia: () => {
          throw new Error("x");
        },
      }),
    ).toBe(false);
  });
  it("par défaut : lit le navigateur sans jeter (environnement de test : ordinateur)", () => {
    expect(estMobile()).toBe(false);
  });
});

describe("étiquette chiffrée", () => {
  it("64 octets fixes, quelle que soit la longueur du nom ; s'ouvre avec la même clé et le même h", async () => {
    const k = await key();
    for (const nom of ["A", "Firefox · ordinateur", "é".repeat(40)]) {
      const e = await scellerEtiquette(k, H, L, nom);
      expect(e.length).toBe(ETIQUETTE_LEN);
      expect(ETIQUETTE_LEN).toBe(64);
      const out = await ouvrirEtiquette(k, H, L, e);
      expect(out).toBe(nom.length > 17 && nom.startsWith("é") ? "é".repeat(17) : nom); // 35 octets au plus, coupé sur un caractère
      expect(new TextDecoder().decode(e)).not.toContain("Firefox");
    }
  });

  // COMPTE-9 (6 décembre) : contrôles et inversions de sens retirés, au scellement et à la lecture.
  it("nom nettoyé : ni contrôle ni inversion de sens", async () => {
    const k = await key();
    expect(nettoyerNom(" iPad\u202Etxt.exe\u0007 ")).toBe("iPadtxt.exe");
    expect(await ouvrirEtiquette(k, H, L, await scellerEtiquette(k, H, L, "\u2067Mon\u200F iPhone\u2069"))).toBe("Mon iPhone");
  });

  it("autre h, octet changé ou mauvaise taille : null", async () => {
    const k = await key();
    const e = await scellerEtiquette(k, H, L, "Firefox · ordinateur");
    expect(await ouvrirEtiquette(k, new Uint8Array(16), L, e)).toBeNull();
    const bad = e.slice();
    bad[20]! ^= 1;
    expect(await ouvrirEtiquette(k, H, L, bad)).toBeNull();
    expect(await ouvrirEtiquette(k, H, L, e.slice(0, 63))).toBeNull();
  });
});

describe("étiquette liée à sa passkey ou à sa session (CETQ2, audit du 29 novembre)", () => {
  it("le nom d'une session ne s'ouvre pas pour une autre session, ni pour une passkey (échange par le serveur)", async () => {
    const k = await key();
    const e = await scellerEtiquette(k, H, lienSession(new Uint8Array(16).fill(1)), "Safari · téléphone");
    expect(await ouvrirEtiquette(k, H, lienSession(new Uint8Array(16).fill(1)), e)).toBe("Safari · téléphone");
    expect(await ouvrirEtiquette(k, H, lienSession(new Uint8Array(16).fill(2)), e)).toBeNull();
    expect(await ouvrirEtiquette(k, H, lienPasskey(new Uint8Array(16).fill(1)), e)).toBeNull();
  });
  it("vecteurs communs (engine/vectors/etiquette-v2.json) : même chiffré, à l'octet près", async () => {
    const V = JSON.parse(readFileSync(new URL("../../../engine/vectors/etiquette-v2.json", import.meta.url), "utf8"));
    const un = (x: string) => new Uint8Array(Buffer.from(x, "hex"));
    const k = await crypto.subtle.importKey("raw", un(V.k_etiquette), "AES-GCM", false, ["encrypt", "decrypt"]);
    for (const c of V.cas) {
      const e = await scellerEtiquette(k, un(V.h), un(c.lien), c.nom, un(c.nonce));
      expect(Buffer.from(e).toString("hex")).toBe(c.etiquette);
      expect(await ouvrirEtiquette(k, un(V.h), un(c.lien), e)).toBe(c.nom);
    }
  });
});
