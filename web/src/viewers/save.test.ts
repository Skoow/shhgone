// Destinations des téléchargements reçus (UI §9.9, §9.8.6).
import { describe, expect, it, vi } from "vitest";
import { CLICK_GAP_MS, blobDownloads, inDirectory, needsMemoryWarning, pickFile, type DirHandle } from "./save";

function writable() {
  const w = { data: [] as number[], closed: 0, aborted: 0 };
  return {
    w,
    impl: {
      async write(c: Uint8Array<ArrayBuffer>) {
        w.data.push(...c);
      },
      async close() {
        w.closed++;
      },
      async abort() {
        w.aborted++;
      },
    },
  };
}

describe("pickFile", () => {
  it("nom proposé = nom nettoyé ; sélecteur fermé → null ; autre erreur remontée", async () => {
    const { impl } = writable();
    const picker = vi.fn(async () => ({ createWritable: async () => impl }));
    expect(await pickFile(picker, "facture.pdf")).not.toBeNull();
    expect(picker).toHaveBeenCalledWith({ suggestedName: "facture.pdf" });
    expect(await pickFile(async () => Promise.reject(new DOMException("x", "AbortError")), "a")).toBeNull();
    await expect(pickFile(async () => Promise.reject(new DOMException("x", "SecurityError")), "a")).rejects.toThrow();
  });
});

describe("pickFile : arrêt", () => {
  it("fichier neuf (vide) retiré ; fichier existant à remplacer gardé", async () => {
    for (const [size, retires] of [
      [0, 1],
      [12, 0],
    ] as const) {
      const { w, impl } = writable();
      const remove = vi.fn(async () => undefined);
      const s = await pickFile(async () => ({ createWritable: async () => impl, getFile: async () => ({ size }), remove }), "a.txt");
      await s!.abort();
      expect(w.aborted).toBe(1);
      expect(remove).toHaveBeenCalledTimes(retires);
    }
  });
});

describe("ouverture en écriture refusée", () => {
  it("le fichier vide créé par le navigateur est retiré, l'erreur remonte", async () => {
    const createWritable = async () => Promise.reject(new DOMException("plein", "QuotaExceededError"));
    const removeEntry = vi.fn(async () => undefined);
    const dir: DirHandle = {
      getFileHandle: async (_n, o) => (o?.create ? { createWritable } : Promise.reject(new DOMException("absent", "NotFoundError"))),
      removeEntry,
    };
    await expect(inDirectory(dir)("a.txt")).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(removeEntry).toHaveBeenCalledWith("a.txt");
    const remove = vi.fn(async () => undefined);
    await expect(pickFile(async () => ({ createWritable, getFile: async () => ({ size: 0 }), remove }), "a.txt")).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(remove).toHaveBeenCalledOnce();
  });
});

describe("inDirectory", () => {
  it("un seul dossier, aucun écrasement : un nom déjà présent reçoit « (2) », deux noms égaux aussi", async () => {
    const existing = new Set(["photo.jpg"]);
    const created: string[] = [];
    const dir: DirHandle = {
      async getFileHandle(n, o) {
        if (o?.create) {
          created.push(n);
          existing.add(n);
          return { createWritable: async () => writable().impl };
        }
        if (existing.has(n)) return { createWritable: async () => writable().impl };
        throw new DOMException("absent", "NotFoundError");
      },
      removeEntry: async () => undefined,
    };
    const put = inDirectory(dir);
    await put("photo.jpg");
    await put("photo.jpg");
    await put("../note.txt");
    expect(created).toEqual(["photo (2).jpg", "photo (3).jpg", "note.txt"]);
  });

  it("un sous-dossier porte déjà ce nom : nom suivant", async () => {
    const dir: DirHandle = {
      async getFileHandle(n, o) {
        if (n === "photos") throw new DOMException("dossier", "TypeMismatchError");
        if (!o?.create) throw new DOMException("absent", "NotFoundError");
        crees.push(n);
        return { createWritable: async () => writable().impl };
      },
      removeEntry: async () => undefined,
    };
    const crees: string[] = [];
    await inDirectory(dir)("photos");
    expect(crees).toEqual(["photos (2)"]);
  });

  it("téléchargement arrêté : le fichier vide créé est retiré, le nom resservi au nouvel essai", async () => {
    const files = new Set<string>();
    const dir: DirHandle = {
      async getFileHandle(n, o) {
        if (!o?.create && !files.has(n)) throw new DOMException("absent", "NotFoundError");
        files.add(n);
        return { createWritable: async () => writable().impl };
      },
      removeEntry: async (n) => void files.delete(n),
    };
    const put = inDirectory(dir);
    await (await put("photo.jpg")).abort();
    expect([...files]).toEqual([]);
    await (await put("photo.jpg")).close();
    expect([...files]).toEqual(["photo.jpg"]);
  });
});

describe("blobDownloads", () => {
  it("Blob application/octet-stream ; 1 s entre deux déclenchements ; abort() ne déclenche rien", async () => {
    let t = 0;
    const clicks: { name: string; at: number; type: string; size: number }[] = [];
    const urls = new Map<string, Blob>();
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation((b) => {
      const u = `blob:x/${urls.size}`;
      urls.set(u, b as Blob);
      return u;
    });
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const sleep = vi.fn(async (ms: number) => void (t += ms));
    const mk = blobDownloads({ click: (u, name) => clicks.push({ name, at: t, type: urls.get(u)!.type, size: urls.get(u)!.size }), now: () => t, sleep }, 4);
    for (const n of ["a.bin", "b.bin"]) {
      const s = mk(n);
      await s.write(new Uint8Array([1, 2, 3]));
      await s.write(new Uint8Array([4, 5]));
      await s.close();
    }
    const c = mk("c.bin");
    await c.write(new Uint8Array([9]));
    await c.abort();
    expect(clicks).toEqual([
      { name: "a.bin", at: 0, type: "application/octet-stream", size: 5 },
      { name: "b.bin", at: CLICK_GAP_MS, type: "application/octet-stream", size: 5 },
    ]);
    // Les tranches sont mises à zéro une fois copiées : le Blob garde bien les octets écrits.
    for (const b of urls.values()) expect([...new Uint8Array(await b.arrayBuffer())]).toEqual([1, 2, 3, 4, 5]);
    create.mockRestore();
    revoke.mockRestore();
  });
});

describe("avertissement mémoire (UI §9.2.5, spec §18.7)", () => {
  const MiB = 1048576;
  const IOS = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15", maxTouchPoints: 5 } as Navigator;
  const DESKTOP = { userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0", maxTouchPoints: 0 } as Navigator;
  it("sans sélecteur de fichier, un fichier de plus de 200 Mio sur un appareil à petite mémoire : prévenir", () => {
    expect(needsMemoryWarning([10 * MiB, 300 * MiB], false, IOS)).toBe(true);
    expect(needsMemoryWarning([200 * MiB], false, IOS)).toBe(false);
    expect(needsMemoryWarning([300 * MiB], false, { ...DESKTOP, deviceMemory: 2 } as Navigator)).toBe(true);
  });
  it("avec sélecteur (écriture en flux), ou sur un appareil qui a la mémoire : rien", () => {
    expect(needsMemoryWarning([1500 * MiB], true, IOS)).toBe(false);
    expect(needsMemoryWarning([1500 * MiB], false, DESKTOP)).toBe(false);
    expect(needsMemoryWarning([], false, IOS)).toBe(false);
  });
});

describe("URL du repli révoquées à la fin de lecture", () => {
  it("l'URL d'un téléchargement du repli est suivie : revokeAll la révoque sans attendre 60 s", async () => {
    const { liveUrls, revokeAll } = await import("./blobs");
    revokeAll();
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:x-1");
    const revoked = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    try {
      const sink = blobDownloads({ click: () => undefined, now: () => 0, sleep: async () => undefined })("a.bin");
      await sink.write(new Uint8Array([1, 2]));
      await sink.close();
      expect(liveUrls()).toBe(1);
      revokeAll();
      expect(revoked).toHaveBeenCalledWith("blob:x-1");
      expect(liveUrls()).toBe(0);
    } finally {
      create.mockRestore();
      revoked.mockRestore();
    }
  });
});
