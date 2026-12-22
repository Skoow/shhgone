// Parcours complets contre le vrai serveur (binaire Go). Chaque groupe démarre son propre
// serveur : limites, difficulté ALTCHA et clés des jetons vivent en mémoire du serveur.
import { createHash, randomBytes } from "node:crypto";
import { closeSync, mkdtempSync, openAsBlob, openSync, rmSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { utf8, type Item } from "../src/engine/pure";
import { AttemptsBlockedError, BadPasswordError, GrantInvalidError, NotFoundError, StillOpenError, createShare, destroyShare, fetchMeta, openShare, shareStatus } from "../src/transfer/client";
import { parseLink } from "../src/engine";
import { solveAltcha } from "./altcha";
import { startServer, type TestServer } from "./server";

const PW = "Kq7!mP2#x?a"; // forme d'un mot de passe généré (D41-15)
const KIB = 1024;
const MIB = 1024 * KIB;

function pseudo(n: number, seed: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}

const textItem = (s: string): Item => ({ kind: "text", name: "", mime: "text/plain", data: utf8(s) });

function useServer(): () => TestServer {
  let srv: TestServer;
  beforeAll(async () => {
    srv = await startServer();
  });
  afterAll(async () => {
    await srv?.dispose();
  });
  return () => srv;
}

const share = (srv: TestServer, items: Item[], maxOpens = 1, extra: Partial<Parameters<typeof createShare>[2]> = {}) =>
  createShare(srv.origin, items, { ttlHours: 1, maxOpens, password: PW, solveCaptcha: solveAltcha, ...extra });

describe("création puis ouverture (texte, image 300 Kio, fichier 5 Mio)", () => {
  const srv = useServer();
  it("contenu identique", async () => {
    const image = pseudo(300 * KIB, 1);
    const fichier = pseudo(5 * MIB, 2);
    const items: Item[] = [
      textItem("Bonjour é😀"),
      { kind: "file", name: "photo.jpg", mime: "image/jpeg", data: image },
      { kind: "file", name: "rapport.bin", mime: "application/octet-stream", data: fichier },
    ];
    const prog: [number, number][] = [];
    const t0 = Date.now();
    const r = await share(srv(), items, 1, { onProgress: (d, t) => prog.push([d, t]) });
    // Le serveur exige ≥ 3 s entre l'affichage du défi et la création : createShare attend.
    expect(Date.now() - t0).toBeGreaterThanOrEqual(3000);
    expect(r.expiresInS).toBeGreaterThan(3500);
    expect(r.expiresInS).toBeLessThanOrEqual(3600 + 900);
    expect((await parseLink(r.link)).kind).toBe("s");
    expect((await parseLink(r.manage)).kind).toBe("m");
    // Spec §41.14 : image au segment 0, fichier aux segments 1 et 2 (9 Mio), note (D41-37,
    // élément remis au clic) dans le segment suivant.
    expect(prog.at(-1)).toEqual([4, 4]);

    expect((await fetchMeta(r.link, srv().origin)).expiresInS).toBeGreaterThan(3500);
    const dl: [number, number][] = [];
    const o = await openShare(r.link, PW, srv().origin, (d, t) => dl.push([d, t]));
    // À l'ouverture : en-tête et manifeste, lus ensemble (A4) ; la note, déchiffrée dès
    // l'ouverture (D41-37), est dans un de ces deux segments, gardés (A3) : aucune lecture de plus.
    // Les deux lectures partent ensemble : l'ordre des rappels varie (CI).
    // Empaquetage contigu (campagne d'essais n° 23, ENVOI-9) : la note suit le fichier dans le
    // segment 1 ; l'ouverture lit donc les trois segments (en-tête, note, manifeste).
    expect([...dl].sort((x, y) => x[0] - y[0])).toEqual([[1, 3], [2, 3], [3, 3]]);
    expect(o.manifest.items.map((e) => [e.kind, e.name, e.mime])).toEqual([
      ["text", "", "text/plain"],
      ["file", "photo.jpg", "image/jpeg"],
      ["file", "rapport.bin", "application/octet-stream"],
    ]);
    expect(o.manifest.items[0]!.text).toBe("Bonjour é😀");
    expect(Buffer.from(await o.item(1)).equals(Buffer.from(image))).toBe(true);
    expect(Buffer.from(await o.item(2)).equals(Buffer.from(fichier))).toBe(true);
    // Les trois segments, lus à l'ouverture, sont repris (A3) : aucune lecture de plus ; chaque
    // segment n'est téléchargé qu'une fois.
    expect([...dl].sort((x, y) => x[0] - y[0])).toEqual([[1, 3], [2, 3], [3, 3]]);
    await o.done();
    // maxOpens = 1 et téléchargement terminé : partage effacé.
    await expect(fetchMeta(r.link, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
  });
});

// Nom du partage : écrit dans le manifeste chiffré, nettoyé par le moteur, relu
// tel quel à l'ouverture ; sans nom, rien ; trop long, refusé avant toute requête de finalisation.
describe("nom du partage : aller-retour chiffré", () => {
  const srv = useServer();
  it("nettoyé à l'envoi, rendu avec le lien, relu par le destinataire ; absent sans nom ; 81 caractères refusés", async () => {
    const r = await share(srv(), [textItem("x")], 1, { title: "  Photos\u202e du  week-end 😀 " });
    expect(r.title).toBe("Photos du week-end 😀");
    const o = await openShare(r.link, PW, srv().origin);
    expect(o.manifest.title).toBe("Photos du week-end 😀");
    expect(o.manifest.items[0]!.text).toBe("x");
    await o.done();
    const sans = await share(srv(), [textItem("y")]);
    expect(sans.title).toBeUndefined();
    const o2 = await openShare(sans.link, PW, srv().origin);
    expect(o2.manifest).not.toHaveProperty("title");
    await o2.done();
    await expect(share(srv(), [textItem("z")], 1, { title: "a".repeat(81) })).rejects.toThrow("titre_trop_long");
  });
});

describe("mauvais mot de passe ×10", () => {
  const srv = useServer();
  it("essais restants de 9 à 1 puis connexion bloquée", async () => {
    const r = await share(srv(), [textItem("x")]);
    for (const left of [9, 8, 7, 6, 5, 4, 3, 2, 1]) {
      const e = await openShare(r.link, PW + "-faux", srv().origin).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(BadPasswordError);
      expect((e as BadPasswordError).attemptsLeft).toBe(left);
    }
    // Campagne d'essais du 6 décembre, n° 22 : le 10e essai faux bloque la connexion (pas le
    // partage) ; même le bon mot de passe attend la fin du blocage depuis cette connexion. Le
    // partage n'est supprimé qu'au-delà de 50 essais faux au total (tests Go du paquet share).
    const b = await openShare(r.link, PW + "-faux", srv().origin).catch((x: unknown) => x);
    expect(b).toBeInstanceOf(AttemptsBlockedError);
    expect((b as AttemptsBlockedError).retryAfterS).toBeGreaterThan(0);
    await expect(openShare(r.link, PW, srv().origin)).rejects.toBeInstanceOf(AttemptsBlockedError);
  });
});

describe("maxOpens = 2", () => {
  const srv = useServer();
  it("deux ouvertures, la troisième est introuvable", async () => {
    const r = await share(srv(), [textItem("deux fois")], 2);
    for (let i = 0; i < 2; i++) {
      const o = await openShare(r.link, PW, srv().origin);
      expect(o.manifest.items[0]!.text).toBe("deux fois");
      await o.done();
    }
    await expect(openShare(r.link, PW, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
  });
  it("deux ouvertures simultanées réussissent", async () => {
    const data = pseudo(5 * MIB, 3);
    const r = await share(srv(), [{ kind: "file", name: "a.bin", mime: "application/octet-stream", data }], 2);
    const [a, b] = await Promise.all([openShare(r.link, PW, srv().origin), openShare(r.link, PW, srv().origin)]);
    expect(Buffer.from(await a.item(0)).equals(Buffer.from(data))).toBe(true);
    expect(Buffer.from(await b.item(0)).equals(Buffer.from(data))).toBe(true);
    await Promise.all([a.done(), b.done()]);
    await expect(openShare(r.link, PW, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("gestion : shareStatus et destruction", () => {
  const srv = useServer();
  it("opensUsed exact, puis destruction par le lien de gestion", async () => {
    const r = await share(srv(), [textItem("à détruire")], 3);
    expect(await shareStatus(r.manage, srv().origin)).toMatchObject({ opensUsed: 0, maxOpens: 3, state: "ready" });
    const o = await openShare(r.link, PW, srv().origin);
    await o.done();
    const st = await shareStatus(r.manage, srv().origin);
    expect(st).toMatchObject({ opensUsed: 1, maxOpens: 3, state: "ready" });
    expect(st.expiresInS).toBeGreaterThan(3500);
    await destroyShare(r.manage, srv().origin, {});
    await expect(openShare(r.link, PW, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
    await expect(fetchMeta(r.link, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
    await expect(shareStatus(r.manage, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
    await expect(destroyShare(r.manage, srv().origin, {})).rejects.toBeInstanceOf(NotFoundError);
  });
  it("destruction par un destinataire : seulement la dernière ouverture, octroi exigé", async () => {
    const r = await share(srv(), [textItem("b")], 2);
    // Lien + mot de passe sans ouverture : pas d'octroi, refusé (seul l'expéditeur détruit ainsi).
    await expect(destroyShare(r.link, srv().origin, { password: PW })).rejects.toBeInstanceOf(GrantInvalidError);
    expect(await shareStatus(r.manage, srv().origin)).toMatchObject({ opensUsed: 0 }); // intact
    const o1 = await openShare(r.link, PW, srv().origin);
    await expect(o1.destroy()).rejects.toBeInstanceOf(StillOpenError); // une ouverture reste
    const o2 = await openShare(r.link, PW, srv().origin);
    await expect(o1.destroy()).rejects.toBeInstanceOf(StillOpenError); // pas la dernière
    expect(await shareStatus(r.manage, srv().origin)).toMatchObject({ opensUsed: 2, state: "draining" });
    await o2.destroy(); // la dernière ouverture détruit
    await expect(shareStatus(r.manage, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
    o1.wipe();
    o2.wipe();
  });
  it("S1 : maxOpens=1, signalement après la dernière ouverture (draining) via Opened.report", async () => {
    const r = await share(srv(), [textItem("à signaler")], 1);
    const o = await openShare(r.link, PW, srv().origin);
    expect(await shareStatus(r.manage, srv().origin)).toMatchObject({ opensUsed: 1, state: "draining" });
    // destroyShare (lien + mot de passe) relit meta : impossible en « draining ».
    await expect(destroyShare(r.link, srv().origin, { password: PW })).rejects.toBeInstanceOf(NotFoundError);
    expect(await o.report(2)).toBe(true); // une voix sur une ouverture permise : effacé
    await expect(shareStatus(r.manage, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
    await expect(o.destroy()).rejects.toBeInstanceOf(NotFoundError);
    o.wipe();
    await expect(o.destroy()).rejects.toThrow("cles_effacees");
  });
});

// Groupe à part (un serveur neuf par groupe : volume gratuit du jour et envois en cours à part).
describe("gestion : types de lien", () => {
  const srv = useServer();
  it("lien de partage sans mot de passe refusé ; mauvais type de lien refusé", async () => {
    const r = await share(srv(), [textItem("c")]);
    await expect(destroyShare(r.link, srv().origin, {})).rejects.toThrow("mot_de_passe_requis");
    await expect(openShare(r.manage, PW, srv().origin)).rejects.toThrow("lien_invalide");
    await expect(shareStatus(r.link, srv().origin)).rejects.toThrow("lien_invalide");
  });
});

describe("réseau coupé pendant l'envoi", () => {
  const srv = useServer();
  it("l'envoi d'un segment reprend après deux coupures", async () => {
    let putAttempts = 0;
    const flaky: typeof fetch = async (input, init) => {
      const url = String(input);
      if (init?.method === "PUT" && /\/segments\/1(\?|$)/.test(url)) {
        putAttempts++;
        if (putAttempts <= 2) throw new TypeError("fetch failed"); // comme une coupure réseau
      }
      return globalThis.fetch(input, init);
    };
    const data = pseudo(5 * MIB, 4); // 5 Mio + réserve du manifeste → palier 160 → 3 segments
    const r = await share(srv(), [{ kind: "file", name: "a.bin", mime: "application/octet-stream", data }], 1, {
      fetch: flaky,
    });
    expect(putAttempts).toBe(3); // budget de coupure : nouveaux essais après 1 s puis 2 s
    const o = await openShare(r.link, PW, srv().origin);
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(data))).toBe(true);
    await o.done();
  }, 20_000); // défi (3,1 s) + nouveaux essais (1 s, 2 s) + Argon2id après l'envoi (spec §41.14)
  it("coupure persistante puis annulation : AbortError, le partage créé est détruit (keepalive)", async () => {
    let n = 0;
    let manage = "";
    let url = "";
    const ac = new AbortController();
    const destroyed: { status: number; keepalive: boolean | undefined }[] = [];
    const dead: typeof fetch = async (input, init) => {
      if (init?.method === "PUT") {
        if (++n === 3) ac.abort(); // l'écran annule pendant la coupure
        throw new TypeError("fetch failed");
      }
      const r = await globalThis.fetch(input, init);
      if (String(input).endsWith("/api/manage/destroy")) {
        url = String(input);
        manage = new Headers(init?.headers).get("X-Shh-Manage") ?? "";
        destroyed.push({ status: r.status, keepalive: init?.keepalive });
      }
      return r;
    };
    // Un fichier : un texte seul ne fait aucun PUT (il part dans le manifeste, spec §41.14).
    const one: Item = { kind: "file", name: "x", mime: "text/plain", data: utf8("x") };
    const e = await share(srv(), [one], 1, { fetch: dead, signal: ac.signal }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DOMException);
    expect((e as DOMException).name).toBe("AbortError");
    expect(n).toBe(3); // un appel par essai (1 s, puis 2 s d'attente)
    expect(destroyed).toEqual([{ status: 204, keepalive: true }]);
    // Le serveur n'a plus le partage : un second destroy avec S_gestion répond 404.
    expect(manage).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const again = await globalThis.fetch(url, { method: "POST", headers: { "X-Shh-Manage": manage } });
    expect(again.status).toBe(404);
  }, 20_000);
});

// Spec §24 : gros fichier (File/Blob adossé au disque) chiffré, envoyé, reçu et déchiffré en
// flux ; la mémoire du processus ne grandit pas avec la taille du fichier. 250 Mio − 64 Kio :
// plus grand contenu du palier 4000 en v2 (63 segments, dernier morceau réservé au manifeste) ; 300 Mio
// tomberaient dans le palier 8000
// (125 segments, 500 Mio envoyés). Les segments à jeton valide ont leur propre limite
// (600 par minute) : les ~130 requêtes passent sans attente.
describe("gros fichier en flux (250 Mio)", () => {
  const srv = useServer();
  const SIZE = 250 * MIB - 65536;
  let dir: string;
  let file: string;
  let sourceHash: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "shh-gros-"));
    file = join(dir, "gros.bin");
    const h = createHash("sha256");
    const fd = openSync(file, "w");
    for (let left = SIZE; left > 0; left -= MIB) {
      const part = randomBytes(Math.min(MIB, left));
      h.update(part);
      writeSync(fd, part);
    }
    closeSync(fd);
    sourceHash = h.digest("hex");
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("SHA-256 identique, croissance de la RSS et des ArrayBuffer < 150 Mo", async () => {
    const blob = (await openAsBlob(file, { type: "application/octet-stream" })) as unknown as Blob;
    expect(blob.size).toBe(SIZE);
    globalThis.gc?.();
    const m0 = process.memoryUsage();
    const base = m0.rss;
    const baseAb = m0.arrayBuffers;
    let peak = base;
    let peakAb = baseAb;
    const sample = () => {
      const m = process.memoryUsage();
      peak = Math.max(peak, m.rss);
      peakAb = Math.max(peakAb, m.arrayBuffers);
    };
    const timer = setInterval(sample, 20);
    try {
      const prog: [number, number][] = [];
      const r = await share(srv(), [{ kind: "file", name: "gros.bin", mime: "application/octet-stream", data: blob }], 1, {
        onProgress: (d, t) => prog.push([d, t]),
      });
      expect(prog.at(-1)).toEqual([63, 63]); // palier 4000
      const o = await openShare(r.link, PW, srv().origin);
      expect(o.manifest.items[0]).toMatchObject({ kind: "file", name: "gros.bin", size: SIZE });
      await expect(o.item(0)).rejects.toThrow("trop_gros_pour_apercu");
      const h = createHash("sha256");
      let got = 0;
      await o.saveItem(0, (c) => {
        h.update(c);
        got += c.length;
      });
      expect(got).toBe(SIZE);
      expect(h.digest("hex")).toBe(sourceHash);
      o.wipe();
      await o.done();
      await expect(fetchMeta(r.link, srv().origin)).rejects.toBeInstanceOf(NotFoundError);
    } finally {
      clearInterval(timer);
      sample();
    }
    const growth = peak - base;
    const growthAb = peakAb - baseAb;
    console.log(
      `RSS : base ${(base / MIB).toFixed(0)} Mio, pic ${(peak / MIB).toFixed(0)} Mio, croissance ${(growth / MIB).toFixed(0)} Mio ; ` +
        `ArrayBuffer : croissance ${(growthAb / MIB).toFixed(0)} Mio`,
    );
    expect(growth).toBeLessThan(150e6);
    expect(growthAb).toBeLessThan(150e6);
  }, 400_000);
});
