import { describe, expect, it, vi } from "vitest";
import { partagerImage } from "./image";

const f = new File([new Uint8Array([1, 2, 3])], "qr.png", { type: "image/png" });

describe("partagerImage (point F)", () => {
  it("feuille du système si elle accepte les fichiers : l'image seule, pas de texte ni de lien", async () => {
    const share = vi.fn(async () => {});
    const dl = vi.fn();
    expect(await partagerImage(f, { canShare: () => true, share }, dl)).toBe("partage");
    expect(share).toHaveBeenCalledWith({ files: [f] });
    expect(dl).not.toHaveBeenCalled();
  });
  it("partage annulé : rien n'est téléchargé", async () => {
    const dl = vi.fn();
    expect(await partagerImage(f, { canShare: () => true, share: async () => Promise.reject(new Error("AbortError")) }, dl)).toBe("annule");
    expect(dl).not.toHaveBeenCalled();
  });
  it("sans partage de fichiers (ordinateur, Firefox) : téléchargement du PNG", async () => {
    const share = vi.fn(async () => {});
    const dl = vi.fn();
    expect(await partagerImage(f, { canShare: () => false, share }, dl)).toBe("telecharge");
    expect(await partagerImage(f, {}, dl)).toBe("telecharge");
    expect(share).not.toHaveBeenCalled();
    expect(dl).toHaveBeenCalledTimes(2);
    expect(dl).toHaveBeenCalledWith(f);
  });
});
