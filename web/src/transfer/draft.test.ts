// Brouillon d'envoi dès l'ajout (spec §41.14) contre le faux serveur de la démo (même contrat
// que le serveur Go) : envoi avant le clic, retrait qui efface sur le serveur, manifeste des
// seuls éléments gardés, abandon, et « le serveur ne voit rien ».
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { findIn, needle } from "../../e2e/scan";
import { CHUNK, CHUNK_CT, DATA_CHUNKS, HEADER, SEG_CHUNKS, SEG_PLAIN, jetonsPour, utf8 } from "../engine/pure";
import { createFakeServer } from "../demo/fake-server";
import { openShare, type CaptchaProof, type Item } from "../index";
import { PARTAGE_MIN } from "../limits";
import { PUT_IN_FLIGHT, createDraft, failedElement } from "./draft";

const ORIGIN = "https://demo.test";
const PW = "Kq7!mP2#x?a";
const solveCaptcha = async (): Promise<CaptchaProof> => ({ kind: "pow", payload: "demo" });

function setup(rate = 40 * 1048576) {
  const fake = createFakeServer({ rateBytesPerS: rate });
  const seen: { method: string; path: string; body: Buffer; headers: string }[] = [];
  const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
    const req = new Request(u, i);
    seen.push({
      method: req.method,
      path: new URL(req.url).pathname,
      body: Buffer.from(await req.clone().arrayBuffer()),
      headers: JSON.stringify([...req.headers]),
    });
    return fake.handle(req);
  }) as typeof globalThis.fetch;
  return { fake, seen, net: { fetch, retryDelayMs: 1 } };
}

const file = (n: number, seed: number) => new Blob([new Uint8Array(n).map((_, i) => (i * seed + 7) & 255)]);
const until = async (f: () => boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("délai dépassé");
    await new Promise((r) => setTimeout(r, 10));
  }
};
const fileItem = (name: string, data: Blob): Item => ({ kind: "file", name, mime: "application/octet-stream", data });

describe("brouillon (spec §41.14)", { timeout: 60_000 }, () => {
  it("l'envoi commence dès l'ajout ; retirer un fichier en cours efface ses segments ; le destinataire ne voit que le gardé", async () => {
    const { fake, seen, net } = setup(8 * 1048576); // 8 Mio/s : l'envoi dure
    // Empaquetage contigu (campagne d'essais n° 23) : a au segment 0, b bout à bout aux
    // segments 1 et 2, entièrement à lui (retrait à cheval sur un segment partagé : plus bas).
    const kept = file(4 * 1048576, 3);
    const removed = file(8 * 1048576, 5);
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync([
      { id: "a", data: kept },
      { id: "b", data: removed },
    ]);
    // Création et envoi avant tout clic ; la limite de l'envoi part de là.
    expect(d.fenetre).toBeUndefined();
    await until(() => seen.some((r) => r.method === "PUT"));
    expect(d.fenetre!.ms).toBe(6 * 3600_000);
    expect(Date.now() - d.fenetre!.debut).toBeLessThan(20_000);
    await until(() => d.status("a")?.phase === "pret" && d.status("b")?.phase === "envoi");
    expect(d.progress().total).toBeGreaterThan(4 * 1048576 + 8 * 1048576);
    d.sync([{ id: "a", data: kept }]); // croix sur b pendant son envoi
    expect(d.status("b")).toBeUndefined();
    expect(d.progress().total).toBe(d.status("a")!.total);
    expect(d.removing).toBe(8 * 1048576); // place rendue seulement après l'effacement confirmé
    await until(() => seen.some((r) => r.path === "/api/shares/erase"));
    const er = JSON.parse(seen.find((r) => r.path === "/api/shares/erase")!.body.toString());
    // b placé après a (segment 0) ; seuls ses segments déjà partis sont effacés (D42-6),
    // le reste de sa place est rendu sans requête.
    const erasedAt = seen.findIndex((r) => r.path === "/api/shares/erase");
    const bSegs = seen.slice(0, erasedAt).filter((r) => r.method === "PUT").map((r) => Number(r.path.split("/").pop())).filter((n) => n >= 1);
    expect(er).toEqual({ from: 1, to: Math.max(...bSegs) + 1 });
    await until(() => fake.inspect()[0]!.present.every((n) => n < 1));
    await until(() => d.removing === 0);

    const r = await d.finalize([{ id: "a", item: fileItem("garde.bin", kept) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items.map((e) => e.name)).toEqual(["garde.bin"]);
    const got = await o.item(0);
    expect(Buffer.from(got).equals(Buffer.from(await kept.arrayBuffer()))).toBe(true);
    expect(fake.inspect()[0]).toMatchObject({ bucket: 80 });
  });

  it("D42-99 : sans bourrage, le partage finit à sa taille réelle (81 morceaux pour 5 Mio, pas le palier 160) et se lit ; avec, au palier", async () => {
    for (const [sansBourrage, attendu] of [
      [true, 81],
      [false, 160],
    ] as const) {
      const { fake, net } = setup();
      const data = file(5 * 1048576, 11);
      const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true, sansBourrage });
      d.sync([{ id: "a", data }]);
      await until(() => d.status("a")?.phase === "pret");
      const r = await d.finalize([{ id: "a", item: fileItem("a.bin", data) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
      expect(fake.inspect()[0]).toMatchObject({ bucket: attendu });
      const o = await openShare(r.link, PW, ORIGIN, undefined, net);
      expect(o.bucket).toBe(attendu);
      expect(Buffer.from(await o.item(0)).equals(Buffer.from(await data.arrayBuffer()))).toBe(true);
    }
  });

  it("sans mot de passe (D42-28, password: null) : lien « #l », ouvert par le lien seul ; finalize porte les mêmes champs, de mêmes tailles, qu'avec un mot de passe", async () => {
    const bodies: Record<string, unknown>[] = [];
    const links: string[] = [];
    for (const password of [PW, null]) {
      const { seen, net } = setup();
      const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
      const f = file(100_000, 11);
      d.sync([{ id: "a", data: f }]);
      const r = await d.finalize([{ id: "a", item: fileItem("a.bin", f) }], { ttlHours: 1, maxOpens: 1, password, solveCaptcha });
      links.push(r.link);
      const body = JSON.parse(seen.find((x) => x.path === "/api/shares/finalize")!.body.toString()) as Record<string, unknown>;
      bodies.push(Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === "string" ? v.length : v])));
      // Le lien entier (et donc la marque « l ») n'est dans aucune requête.
      const frag = r.link.slice(r.link.indexOf("#"));
      for (const x of seen) expect(findIn(Buffer.concat([Buffer.from(x.path), x.body, Buffer.from(x.headers)]), [needle("fragment", frag.slice(1))]), x.path).toEqual([]);
      const o = await openShare(r.link, password === null ? "" : PW, ORIGIN, undefined, net);
      expect(Buffer.from(await o.item(0)).equals(Buffer.from(await f.arrayBuffer()))).toBe(true);
      await o.done();
    }
    expect(links[0]).toMatch(/\/s#[A-Za-z0-9_-]{43}$/);
    expect(links[1]).toMatch(/\/s#l[A-Za-z0-9_-]{43}$/);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[1]).toMatchObject({ salt: 22, kdf_ops: 3, kdf_mem: 67_108_864, proof_v: 43, envelope: 80 });
  });

  it("formule payante (conception du paiement §11) : jeton pris une fois, à la création, en PrivateToken ; jamais ailleurs", async () => {
    expect(() => createDraft(ORIGIN, { palier: 1 })).toThrow("jeton_absent");
    const { seen, net } = setup();
    let pris = 0;
    const jeton = "J".repeat(472);
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true, palier: 1, jeton: async () => (pris++, { jeton, rendre: async () => undefined }) });
    const f = file(70_000, 3);
    d.sync([{ id: "a", data: f }]);
    await until(() => d.status("a")?.phase === "pret");
    const r = await d.finalize([{ id: "a", item: fileItem("a.bin", f) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    expect(r.link).toContain("#");
    expect(pris).toBe(1);
    const avec = seen.filter((x) => x.headers.includes("PrivateToken"));
    expect(avec.map((x) => `${x.method} ${x.path}`)).toEqual(["POST /api/shares"]);
    expect(avec[0]!.headers).toContain(`PrivateToken token=${jeton}`);
    // Limites de la formule au clic : 3 jours et 10 ouvertures permis en Plus, pas 7 jours.
    const d2 = createDraft(ORIGIN, { ...net, palier: 1, jeton: async () => ({ jeton, rendre: async () => undefined }) });
    await expect(d2.finalize([{ id: "x", item: fileItem("x", f) }], { ttlHours: 168, maxOpens: 1, password: PW, solveCaptcha })).rejects.toThrow("duree_invalide");
    await expect(d2.finalize([{ id: "x", item: fileItem("x", f) }], { ttlHours: 72, maxOpens: 11, password: PW, solveCaptcha })).rejects.toThrow("ouvertures_invalides");
    const d3 = createDraft(ORIGIN, { ...net });
    await expect(d3.finalize([{ id: "x", item: fileItem("x", f) }], { ttlHours: 48, maxOpens: 1, password: PW, solveCaptcha })).rejects.toThrow("duree_invalide");
  });

  it("ordre et éléments du manifeste = ceux du clic ; note non remise : envoyée au clic ; le serveur ne voit rien", async () => {
    const { seen, net } = setup();
    const MARK = "MOT-REPERE-brouillon";
    const a = new Uint8Array(300_000).map((_, i) => i & 255);
    a.set(utf8(MARK), 1000);
    const blobA = new Blob([a]), blobB = file(10, 9);
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync([
      { id: "a", data: blobA },
      { id: "b", data: blobB },
    ]);
    await until(() => d.status("a")?.phase === "pret" && d.status("b")?.phase === "pret");
    const r = await d.finalize(
      [
        { id: "t", item: { kind: "text", name: "note-repere", mime: "text/plain", data: utf8(`texte ${MARK}`) } },
        { id: "b", item: fileItem("b-repere.bin", blobB) },
        { id: "a", item: fileItem("a-repere.bin", blobA) },
      ],
      { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha },
    );
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items.map((e) => e.name)).toEqual(["note-repere", "b-repere.bin", "a-repere.bin"]);
    // Petits éléments empaquetés ; emprise = morceaux nécessaires (D41-38) :
    // a (300 000 octets) occupe 5 morceaux, b commence au morceau 5.
    // La note (D41-36), jamais remise au brouillon, part au clic : morceau 6, après b.
    expect(o.manifest.items.map((e) => e.offset)).toEqual([6 * 65536, 5 * 65536, 0]);
    expect(o.manifest.items[0]!.text).toBe(`texte ${MARK}`);
    const smallPuts = seen.filter((x) => x.method === "PUT").map((x) => (x.body.length % CHUNK_CT === 0 ? x.body.length : x.body.length - HEADER) / CHUNK_CT);
    // Aucun bourrage envoyé (D41-38) : trois envois, a (5 morceaux) et b (1), puis la note (1).
    // a et b partent en même temps (ELEMENTS_IN_FLIGHT) : leur ordre d'arrivée dépend des
    // lectures de fichier (Blob.arrayBuffer), plus lentes pour a sous charge ; il n'est donc pas
    // vérifié. La note, elle, part au clic, après qu'a et b sont « prêts » : toujours la dernière.
    expect(smallPuts).toHaveLength(3);
    expect(smallPuts.slice(0, 2).sort((x, y) => x - y)).toEqual([1, 5]);
    expect(smallPuts[2]).toBe(1);
    const kLien = r.link.split("#")[1]!;
    const hay = Buffer.concat(seen.filter((x) => !x.path.includes("/unlock") && !x.path.includes("/meta")).map((x) => Buffer.concat([x.body, Buffer.from(x.path + x.headers)])));
    expect(findIn(hay, [needle("contenu", MARK), needle("nom", "a-repere"), needle("mdp", PW), needle("lien", kLien)])).toEqual([]);
    // Empreinte SHA-256 : dans le manifeste chiffré, celle des octets envoyés ;
    // aucune pour la note ; jamais visible par le serveur (ni en hexadécimal, ni en octets).
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    const sumA = sha(Buffer.from(await blobA.arrayBuffer()));
    const sumB = sha(Buffer.from(await blobB.arrayBuffer()));
    expect(o.manifest.items.map((e) => e.sha256)).toEqual([undefined, sumB, sumA]);
    expect(findIn(hay, [needle("empreinte", sumA), needle("empreinte b", sumB), needle("empreinte (octets)", new Uint8Array(Buffer.from(sumA, "hex")))])).toEqual([]);
  });

  it("A5b : empreintes en trop pour le manifeste (200 fichiers aux noms longs) : envoi sans empreinte, jamais bloqué", async () => {
    const { net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    const blobs = Array.from({ length: 200 }, (_, i) => file(10 + i, i + 1));
    d.sync(blobs.map((data, i) => ({ id: `f${i}`, data })));
    await until(() => blobs.every((_, i) => d.status(`f${i}`)?.phase === "pret"), 60_000);
    const long = (i: number) => `${"n".repeat(112)}-${String(i).padStart(3, "0")}.bin`;
    const r = await d.finalize(
      blobs.map((data, i) => ({ id: `f${i}`, item: fileItem(long(i), data) })),
      { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha },
    );
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items).toHaveLength(200);
    expect(o.manifest.items.every((e) => e.sha256 === undefined)).toBe(true);
  }, 120_000);

  it("A6 : warm() demande le défi et lance la preuve dès l'arrivée ; au premier fichier, création sans nouveau défi ni attente", async () => {
    const { seen, net } = setup();
    let solved = 0;
    const solve = async (): Promise<CaptchaProof> => (solved++, { kind: "pow", payload: "demo" });
    const d = createDraft(ORIGIN, { ...net, solveCaptcha: solve, auto: true });
    d.warm();
    d.warm(); // une seule demande
    await until(() => solved === 1);
    expect(seen.map((r) => `${r.method} ${r.path}`)).toEqual(["GET /api/captcha"]);
    await new Promise((r) => setTimeout(r, 3200)); // minimum de 3 s du serveur écoulé pendant la composition
    const t0 = Date.now();
    d.sync([{ id: "a", data: file(100, 1) }]);
    await until(() => d.created);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(seen.filter((r) => r.path === "/api/captcha")).toHaveLength(1);
    expect(solved).toBe(1);
    await d.abandon();
  });

  it("A6 : warm() puis premier fichier pendant la demande du défi : un seul défi", async () => {
    const { seen, net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.warm();
    d.sync([{ id: "a", data: file(100, 1) }]);
    await until(() => d.created);
    expect(seen.filter((r) => r.path === "/api/captcha")).toHaveLength(1);
    await d.abandon();
    d.warm(); // abandonné : plus aucune requête
    await new Promise((r) => setTimeout(r, 30));
    expect(seen.filter((r) => r.path === "/api/captcha")).toHaveLength(1);
  });

  it("D42-50 : deux petits fichiers envoyés en même temps, jamais plus ; un grand élément part seul ; tout se relit à l'identique", async () => {
    const fake = createFakeServer({ rateBytesPerS: 40 * 1048576 });
    let max = 0;
    let avecGrand = 0;
    const ids = ["p1", "p2", "p3", "p4", "p5", "p6", "g", "q"];
    const actif = (id: string) => ["chiffrement", "envoi"].includes(d.status(id)?.phase ?? "");
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      const req = new Request(u, i);
      if (req.method === "PUT") {
        const n = ids.filter(actif).length;
        max = Math.max(max, n);
        if (actif("g") && n > 1) avecGrand++;
        await new Promise((r) => setTimeout(r, 30));
      }
      return fake.handle(req);
    }) as typeof globalThis.fetch;
    const net = { fetch, retryDelayMs: 1 };
    const petits = [1, 2, 3, 4, 5, 6].map((k) => ({ id: `p${k}`, data: file(150_000 + k * 1000, k) }));
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync(petits);
    await until(() => petits.every((x) => d.status(x.id)?.phase === "pret"));
    expect(max).toBe(2); // ELEMENTS_IN_FLIGHT
    const autres = [
      { id: "g", data: file(2 * SEG_PLAIN + 5000, 9) },
      { id: "q", data: file(120_000, 11) },
    ];
    d.sync([...petits, ...autres]);
    await until(() => autres.every((x) => d.status(x.id)?.phase === "pret"));
    expect(avecGrand).toBe(0);
    const items = [...petits, ...autres];
    const r = await d.finalize(
      items.map((x, k) => ({ id: x.id, item: fileItem(`f${k}.bin`, x.data) })),
      { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha },
    );
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    for (const [k, x] of items.entries()) expect(Buffer.from(await o.item(k)).equals(Buffer.from(await x.data.arrayBuffer())), x.id).toBe(true);
  });

  it("A13 : PUT_IN_FLIGHT (3) envois de segments en vol au plus, dans l'ordre ; le fichier se relit à l'identique", async () => {
    const fake = createFakeServer({ rateBytesPerS: 40 * 1048576 });
    let inFlight = 0;
    let max = 0;
    const order: number[] = [];
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      const req = new Request(u, i);
      const put = req.method === "PUT";
      if (put) {
        order.push(Number(new URL(req.url).pathname.split("/").pop()));
        inFlight++;
        max = Math.max(max, inFlight);
      }
      try {
        if (put) await new Promise((r) => setTimeout(r, 30));
        return await fake.handle(req);
      } finally {
        if (put) inFlight--;
      }
    }) as typeof globalThis.fetch;
    const net = { fetch, retryDelayMs: 1 };
    const big = file(5 * SEG_PLAIN + 1000, 7);
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync([{ id: "a", data: big }]);
    await until(() => d.status("a")?.phase === "pret");
    expect(max).toBe(PUT_IN_FLIGHT);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(d.status("a")!.sent).toBe(d.status("a")!.total);
    const r = await d.finalize([{ id: "a", item: fileItem("g.bin", big) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await big.arrayBuffer()))).toBe(true);
  });

  it("texte seul : rien n'est créé avant le clic", async () => {
    const { seen, net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync([]);
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toEqual([]);
    const r = await d.finalize([{ id: "t", item: { kind: "text", name: "n", mime: "text/plain", data: utf8("bonjour") } }], {
      ttlHours: 1,
      maxOpens: 1,
      password: PW,
      solveCaptcha,
    });
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items[0]!.text).toBe("bonjour");
  });

  it("abandon : brouillon détruit sur le serveur (keepalive)", async () => {
    const { fake, seen, net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync([{ id: "a", data: file(100, 1) }]);
    await until(() => d.status("a")?.phase === "pret");
    expect(fake.shares()).toBe(1);
    d.abandon();
    await until(() => seen.some((r) => r.path === "/api/manage/destroy"));
    await until(() => fake.shares() === 0);
  });

  it("note (D41-36) : envoyée dès sa validation (prête avant le clic) ; modifiée : renvoyée, le destinataire lit la nouvelle version", async () => {
    const { seen, net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    const v1 = new Blob([utf8("première version")]), v2 = new Blob([utf8("seconde version")]);
    d.sync([{ id: "n", data: v1 }]);
    await until(() => d.status("n")?.phase === "pret");
    const puts = seen.filter((x) => x.method === "PUT").length;
    expect(puts).toBe(1);
    d.sync([{ id: "n", data: v2 }]);
    await until(() => d.status("n")?.phase === "pret" && seen.filter((x) => x.method === "PUT").length === 2);
    const r = await d.finalize([{ id: "n", item: { kind: "text", name: "n", mime: "text/plain", data: v2 } }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    expect(seen.filter((x) => x.method === "PUT").length).toBe(2); // rien de plus au clic
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items[0]!.text).toBe("seconde version");
    // L'ancienne version, remplacée, est recouverte d'aléa à finalize (void) : jamais lisible.
    const fin = JSON.parse(seen.find((x) => x.path === "/api/shares/finalize")!.body.toString());
    expect(fin.void).toEqual([[0, 1]]);
  });

  it("le fichier change de contenu (nettoyage) : l'ancien est effacé, le nouveau renvoyé sous une clé neuve", async () => {
    const { seen, net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    const v1 = file(100, 1), v2 = file(80, 2);
    d.sync([{ id: "a", data: v1 }]);
    await until(() => d.status("a")?.phase === "pret");
    d.sync([{ id: "a", data: v2 }]);
    await until(() => d.status("a")?.phase === "pret");
    const r = await d.finalize([{ id: "a", item: fileItem("a", v2) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect((await o.item(0)).length).toBe(80);
    expect(o.manifest.items[0]!.offset).toBe(65536); // nouvelle place : l'ancienne n'est jamais réutilisée
    // Petit élément remplacé : aucun effacement immédiat ; ses morceaux sont
    // remplacés par de l'aléa à finalize (void).
    expect(seen.some((x) => x.path === "/api/shares/erase")).toBe(false);
    const fin = JSON.parse(seen.find((x) => x.path === "/api/shares/finalize")!.body.toString());
    expect(fin.void).toEqual([[0, 1]]);
  });

  it("place au-delà de la réservation : grow avant le segment", async () => {
    const { seen, net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    const small = file(100, 1), big = file(6 * 1048576, 3);
    d.sync([{ id: "a", data: small }]);
    await until(() => d.status("a")?.phase === "pret");
    d.sync([
      { id: "a", data: small },
      { id: "b", data: big },
    ]);
    await until(() => d.status("b")?.phase === "pret");
    const creates = seen.filter((r) => r.path === "/api/shares").map((r) => JSON.parse(r.body.toString()).bucket);
    const grows = seen.filter((r) => r.path === "/api/shares/grow").map((r) => JSON.parse(r.body.toString()).bucket);
    expect(creates).toEqual([80]);
    // Empaquetage contigu (campagne d'essais n° 23) : b bout à bout après a, morceaux 1 à 96
    // (segments 0 et 1) : un seul agrandissement, avant le segment 1.
    expect(grows).toEqual([160]);
  });

  it("D42-6 : 30 Mio : création au palier 400 (plafond du serveur), puis grow au fil de l'envoi", async () => {
    const { seen, net } = setup();
    const big = file(30 * 1048576, 5); // 8 segments
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync([{ id: "a", data: big }]);
    const r = await d.finalize([{ id: "a", item: fileItem("gros.bin", big) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const creates = seen.filter((x) => x.path === "/api/shares").map((x) => JSON.parse(x.body.toString()).bucket);
    const grows = seen.filter((x) => x.path === "/api/shares/grow").map((x) => JSON.parse(x.body.toString()).bucket);
    expect(creates).toEqual([400]);
    expect(grows).toEqual([800]); // avant le segment 6
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await big.arrayBuffer()))).toBe(true);
  });

  it("D42-6 : grand fichier retiré pendant son premier segment : sa place non envoyée est rendue, le suivant se place juste après", async () => {
    const { fake, seen, net } = setup(4 * 1048576); // un segment par seconde
    // Déterministe (CI : sur une machine lente, le segment 2 était déjà chiffré et
    // compté avant que l'attente par sondage voie « envoi », et l'effacement couvrait 1 à 3) : b est
    // retiré à l'instant où il passe en « envoi » (microtâche), avant le chiffrement du segment 2.
    // a remplit le segment 0 : b commence au segment 1, entièrement à lui (empaquetage contigu,
    // campagne d'essais n° 23 ; le retrait dans un segment partagé : test suivant).
    const a = file(SEG_PLAIN, 1), b = file(40 * 1048576, 2), c = file(5 * 1048576, 3);
    let removed = false;
    let draft: ReturnType<typeof createDraft> | undefined; // lu par onChange, appelé dès la création
    const d = (draft = createDraft(ORIGIN, {
      ...net,
      solveCaptcha,
      auto: true,
      onChange: () => {
        if (removed || draft?.status("b")?.phase !== "envoi") return;
        removed = true;
        queueMicrotask(() => draft!.sync([{ id: "a", data: a }, { id: "c", data: c }])); // b (segments 1 à 10) retiré pendant l'envoi du segment 1
      },
    }));
    d.sync([{ id: "a", data: a }, { id: "b", data: b }]);
    await until(() => removed && d.status("b") === undefined);
    const r = await d.finalize([{ id: "a", item: fileItem("a", a) }, { id: "c", item: fileItem("c", c) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    expect(JSON.parse(seen.find((x) => x.path === "/api/shares/erase")!.body.toString())).toEqual({ from: 1, to: 2 });
    expect(seen.some((x) => x.path === "/api/shares/grow")).toBe(false); // c aux segments 2 et 3, sous la réservation
    expect(fake.inspect()[0]).toMatchObject({ bucket: 400 });
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items[1]!.offset).toBe(2 * SEG_PLAIN);
    expect(Buffer.from(await o.item(1)).equals(Buffer.from(await c.arrayBuffer()))).toBe(true);
  });

  it("empaquetage contigu (campagne d'essais n° 23) : grand élément à cheval sur un segment partagé, retiré : ses segments à lui effacés, son début remplacé d'aléa (void)", async () => {
    const fake = createFakeServer({ rateBytesPerS: 4 * 1048576 });
    const seen: { path: string; body: string }[] = [];
    let draft: ReturnType<typeof createDraft> | undefined;
    const a = file(1000, 1), b = file(3 * SEG_PLAIN, 2), c = file(100_000, 3);
    let removed = false;
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      const req = new Request(u, i);
      const path = new URL(req.url).pathname;
      // b (morceaux 1 à 192 : segment 0 partagé avec a, segments 1 et 2, un morceau au
      // segment 3) retiré dès que sa plage du segment 1 part.
      if (!removed && req.method === "PUT" && path.endsWith("/segments/1")) {
        removed = true;
        queueMicrotask(() => draft!.sync([{ id: "a", data: a }, { id: "c", data: c }]));
      }
      seen.push({ path, body: req.method === "POST" ? await req.clone().text() : "" });
      return fake.handle(req);
    }) as typeof globalThis.fetch;
    const net = { fetch, retryDelayMs: 1 };
    const d = (draft = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true }));
    d.sync([{ id: "a", data: a }, { id: "b", data: b }]);
    await until(() => removed && d.status("b") === undefined && d.status("c")?.phase === "pret" && d.removing === 0);
    const r = await d.finalize([{ id: "a", item: fileItem("a", a) }, { id: "c", item: fileItem("c", c) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const er = JSON.parse(seen.find((x) => x.path === "/api/shares/erase")!.body) as { from: number; to: number };
    expect(er.from).toBe(1);
    expect([2, 3]).toContain(er.to);
    const fin = JSON.parse(seen.find((x) => x.path === "/api/shares/finalize")!.body) as { void: [number, number][] };
    expect(fin.void[0]).toEqual([1, 64]); // début de b, dans le segment 0 de a : jamais réutilisé
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items[1]!.offset).toBeGreaterThanOrEqual(2 * SEG_PLAIN); // après les segments effacés
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await a.arrayBuffer()))).toBe(true);
    expect(Buffer.from(await o.item(1)).equals(Buffer.from(await c.arrayBuffer()))).toBe(true);
  });

  it("empaquetage contigu (campagne d'essais n° 23) : des fichiers de plus de 4 Mio bout à bout, sans frontière de segment ; relus à l'identique", async () => {
    const { seen, net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    // 3 fichiers de 5 Mio + 1 octet (81 morceaux) : 243 morceaux, 4 segments (avant : 6).
    const files = [1, 2, 3].map((k) => ({ id: `f${k}`, data: file(5 * 1048576 + 1, k) }));
    d.sync(files);
    await until(() => files.every((x) => d.status(x.id)?.phase === "pret"));
    const r = await d.finalize(files.map((x) => ({ id: x.id, item: fileItem(`${x.id}.bin`, x.data) })), { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const puts = seen.filter((x) => x.method === "PUT").map((x) => Number(x.path.split("/").pop()));
    expect(Math.max(...puts)).toBe(3);
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items.map((e) => e.offset)).toEqual([0, 81 * 65536, 162 * 65536]);
    for (const [k, x] of files.entries()) expect(Buffer.from(await o.item(k)).equals(Buffer.from(await x.data.arrayBuffer())), x.id).toBe(true);
  });

  it("élément qui ne tient pas (« trop_gros ») : rien d'envoyé ; relancé seul quand un retrait rend de la place, puis accepté", async () => {
    const { net } = setup();
    // Taille seule lue avant le refus (place) : pas besoin des 2 Gio en mémoire. Seul, il tient
    // juste ; la limite du jour du faux serveur n'entre pas en jeu.
    const big = Object.defineProperty(new Blob([]), "size", { value: DATA_CHUNKS * CHUNK });
    const a = file(1000, 1);
    const phases: string[] = [];
    let draft: ReturnType<typeof createDraft> | undefined;
    const d = (draft = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true, onChange: () => phases.push(draft?.status("big")?.phase ?? "-") }));
    d.sync([{ id: "a", data: a }, { id: "big", data: big }]);
    await until(() => d.status("big")?.phase === "erreur");
    expect((d.status("big")!.error as Error).message).toBe("trop_gros");
    expect(d.status("big")!.sent).toBe(0);
    phases.length = 0;
    d.sync([{ id: "big", data: big }]); // a retiré : place rendue
    await until(() => phases.some((p) => p === "chiffrement" || p === "envoi"));
    await d.abandon();
  });

  it("limite du jour (day_left) : connue à la création ; un palier qui la dépasse ne tient pas", async () => {
    const fake = createFakeServer({ dayLeftBytes: 20 * 1048576 });
    const net = { fetch: ((u: RequestInfo | URL, i?: RequestInit) => fake.handle(new Request(u, i))) as typeof globalThis.fetch, retryDelayMs: 1 };
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    expect(d.day()).toBeUndefined();
    d.sync([{ id: "a", data: file(1000, 1) }]);
    await until(() => d.day() !== undefined);
    const day = d.day()!;
    expect(day.fits(1)).toBe(true); // palier 80 : 79 × 64 Kio réservés, sous 20 Mio + la réservation
    // D42-104 : le serveur a compté la création PARTAGE_MIN (10 Mio, plus que le palier 80) ;
    // ce partage peut donc grandir jusqu'à 10 Mio + le reste du jour.
    expect(day.left).toBe(PARTAGE_MIN + 20 * 1048576);
    expect(day.fits(60)).toBe(false); // palier 4000 : ≈ 250 Mio
    await d.abandon();
  });

  it("effacement refusé (503 busy) réessayé ; deux retraits rapides tous deux effacés", async () => {
    const { fake, seen, net } = setup();
    let busy = 1;
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      if (new URL(String(u instanceof Request ? u.url : u)).pathname === "/api/shares/erase" && busy-- > 0)
        return new Response(JSON.stringify({ error: "busy" }), { status: 503, headers: { "Content-Type": "application/json" } });
      return net.fetch(u, i);
    }) as typeof globalThis.fetch;
    const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true });
    // Grands éléments (un segment chacun) : seuls effacés sur le serveur.
    const a = file(SEG_PLAIN, 1), b = file(SEG_PLAIN, 2), c = file(SEG_PLAIN, 3);
    d.sync([
      { id: "a", data: a },
      { id: "b", data: b },
      { id: "c", data: c },
    ]);
    await until(() => ["a", "b", "c"].every((x) => d.status(x)?.phase === "pret"));
    d.sync([{ id: "a", data: a }]);
    expect(d.removing).toBe(2 * SEG_PLAIN);
    await until(() => d.removing === 0, 10_000);
    expect(seen.filter((r) => r.path === "/api/shares/erase").length).toBe(2);
    expect(fake.inspect()[0]!.present).toEqual([0]);
  });

  it("tout déjà envoyé au clic : onProgress commence par (0, n) puis (n, n) ; erreur d'un fichier → Réessayer", async () => {
    const { net } = setup();
    let fail = 1;
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      if (i?.method === "PUT" && fail-- > 0) return new Response(JSON.stringify({ error: "bad_request" }), { status: 400 });
      return net.fetch(u, i);
    }) as typeof globalThis.fetch;
    const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true });
    const a = file(100, 1);
    d.sync([{ id: "a", data: a }]);
    await until(() => d.status("a")?.phase === "erreur");
    d.retry("a");
    await until(() => d.status("a")?.phase === "pret");
    const prog: [number, number][] = [];
    await d.finalize([{ id: "a", item: fileItem("a", a) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha, onProgress: (x, n) => prog.push([x, n]) });
    expect(prog).toEqual([[0, 1], [1, 1]]);
  });

  // 20 petits fichiers de 1 Mo envoyés sans bourrage (≈ 20 Mo, pas 80 Mio) ;
  // un grand n'envoie que ses morceaux ; un petit retiré n'est pas lu par le destinataire.
  it("empaquetage : octets envoyés ≈ somme des tailles ; petit retiré absent pour le destinataire", async () => {
    const { seen, fake, net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    const smalls = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, data: file(1_000_000, i + 1) }));
    const big = { id: "big", data: file(5 * 1048576, 99) };
    d.sync([...smalls, big]);
    await until(() => [...smalls, big].every((x) => d.status(x.id)?.phase === "pret"));
    const puts = seen.filter((r) => r.method === "PUT");
    const sent = puts.reduce((n, r) => n + r.body.length, 0);
    const sum = 20 * 1_000_000 + 5 * 1048576;
    // Arrondi au morceau de 64 Kio par élément (et 16 octets d'étiquette) : moins de 6 % ici ;
    // avant (un segment au moins par élément) : 20 × 4 Mio + 2 × 4 Mio = 88 Mio.
    expect(sent).toBeLessThan(sum * 1.06);
    expect(sent).toBeGreaterThanOrEqual(sum);
    // Emprise de chaque petit élément (une requête chacun) : ses seuls morceaux, ⌈1 000 000 / 64 Kio⌉ = 16 (D41-38).
    const smallPuts = puts.filter((r) => r.body.length < SEG_CHUNKS * CHUNK_CT);
    expect(smallPuts.length).toBeGreaterThanOrEqual(20);
    for (const r of smallPuts.slice(0, 20)) {
      expect((r.body.length % CHUNK_CT === 0 ? r.body.length : r.body.length - HEADER) / CHUNK_CT).toBe(16);
    }
    d.sync([...smalls.slice(1), big]); // retrait du premier petit
    await new Promise((r) => setTimeout(r, 20));
    expect(d.removing).toBe(0); // place rendue tout de suite
    const r = await d.finalize(
      [...smalls.slice(1), big].map((x) => ({ id: x.id, item: fileItem(`${x.id}.bin`, x.data) })),
      { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha },
    );
    expect(seen.some((x) => x.path === "/api/shares/erase")).toBe(false);
    const fin = JSON.parse(seen.find((x) => x.path === "/api/shares/finalize")!.body.toString());
    expect(fin.void).toEqual([[0, 16]]);
    const o = await openShare(r.link, PW, ORIGIN, undefined, net);
    expect(o.manifest.items.map((e) => e.name)).toEqual([...smalls.slice(1).map((x) => `${x.id}.bin`), "big.bin"]);
    const got = await o.item(0);
    expect(Buffer.from(got).equals(Buffer.from(await smalls[1]!.data.arrayBuffer()))).toBe(true);
    expect(Buffer.from(await o.item(19)).equals(Buffer.from(await big.data.arrayBuffer()))).toBe(true);
    expect(fake.inspect()[0]!.state).toBe("draining"); // ouverture unique consommée
  });
});

describe("brouillon perdu pendant le chiffrement", { timeout: 60_000 }, () => {
  it("keep répond 404 pendant qu'un segment se chiffre : l'élément ne reste pas en « envoi », le clic aboutit", async () => {
    const { fake, net } = setup(400 * 1048576);
    let lose = false;
    let unknown = false; // brouillon inconnu du serveur : la reprise (D42-31) répond 404 aussi
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      const req = new Request(u, i);
      const path = new URL(req.url).pathname;
      if (lose && path === "/api/shares/keep") {
        lose = false;
        unknown = true;
        return new Response('{"error":"not_found"}', { status: 404 });
      }
      if (unknown && path === "/api/manage/resume") {
        unknown = false;
        return new Response('{"error":"not_found"}', { status: 404 });
      }
      return fake.handle(req);
    }) as typeof globalThis.fetch;
    // Chiffrement ralenti : la fenêtre « dans sealer.piece » dure environ une seconde.
    const subtle = crypto.subtle as unknown as { encrypt: (...a: unknown[]) => Promise<ArrayBuffer> };
    const real = subtle.encrypt.bind(crypto.subtle);
    let slow = true;
    subtle.encrypt = async (...a) => {
      if (slow) await new Promise((r) => setTimeout(r, 15));
      return real(...a);
    };
    try {
      const d = createDraft(ORIGIN, { ...net, fetch, solveCaptcha, auto: true, keepMs: 40 });
      const data = file(9 * 1048576, 3);
      d.sync([{ id: "a", data }]);
      await until(() => d.status("a")?.phase === "chiffrement");
      await new Promise((r) => setTimeout(r, 100));
      lose = true;
      await until(() => d.status("a")?.phase === "attente");
      slow = false;
      await new Promise((r) => setTimeout(r, 1500));
      expect(d.status("a")?.phase).toBe("attente");
      const done = d.finalize([{ id: "a", item: fileItem("a.bin", data) }], { password: PW, ttlHours: 24, maxOpens: 1, solveCaptcha });
      const r = await Promise.race([done.then(() => "finalisé"), new Promise((res) => setTimeout(() => res("bloqué"), 15_000))]);
      expect(r).toBe("finalisé");
    } finally {
      subtle.encrypt = real;
    }
  });
});

// (I1, I2, M1) : brouillon figé pendant la finalisation, abandon qui
// réveille les attentes, « Réessayer » qui relance les éléments en erreur.
describe("Finalisation", { timeout: 60_000 }, () => {
  it("I1 : contenu remplacé (« Nettoyer » fini) pendant finalize : le partage scellé reste lisible, la mise à jour est différée", async () => {
    const { net, seen } = setup();
    const orig = file(5 * 1048576, 3);
    const cleaned = file(5 * 1048576 - 1000, 5);
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync([{ id: "a", data: orig }]);
    await until(() => d.status("a")?.phase === "pret");
    const p = d.finalize([{ id: "a", item: fileItem("x.pdf", orig) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    await new Promise((r) => setTimeout(r, 0));
    d.sync([{ id: "a", data: cleaned }]); // gelé : rien n'est retiré ni effacé
    d.retry("a");
    const res = await p;
    expect(seen.some((r) => r.path === "/api/shares/erase")).toBe(false);
    const o = await openShare(res.link, PW, ORIGIN, undefined, net);
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await orig.arrayBuffer()))).toBe(true);
  });

  it("I1 : finalize échoue : la mise à jour différée s'applique ensuite", async () => {
    const { net } = setup();
    const orig = file(100_000, 3);
    const cleaned = file(90_000, 5);
    let failFin = true;
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      if (failFin && new URL(new Request(u, i).url).pathname === "/api/shares/finalize") return new Response('{"error":"bad_request"}', { status: 400 });
      return net.fetch(u, i);
    }) as typeof globalThis.fetch;
    const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true });
    d.sync([{ id: "a", data: orig }]);
    await until(() => d.status("a")?.phase === "pret");
    const p = d.finalize([{ id: "a", item: fileItem("x.pdf", orig) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    await new Promise((r) => setTimeout(r, 0));
    d.sync([{ id: "a", data: cleaned }]);
    await expect(p).rejects.toThrow("bad_request");
    await new Promise((r) => setTimeout(r, 0));
    expect(d.status("a")?.phase).not.toBe("pret"); // contenu nettoyé renvoyé sous une clé neuve
    await until(() => d.status("a")?.phase === "pret");
    failFin = false;
    const res = await d.finalize([{ id: "a", item: fileItem("x.pdf", cleaned) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const o = await openShare(res.link, PW, ORIGIN, undefined, net);
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await cleaned.arrayBuffer()))).toBe(true);
  });

  it("I2 : abandon pendant l'attente de finalize : la promesse se termine (rejet), sans attendre la fin des envois", async () => {
    const fake = createFakeServer({ rateBytesPerS: 2 * 1048576 });
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => fake.handle(new Request(u, i))) as typeof globalThis.fetch;
    const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true });
    const data = file(20 * 1048576, 1);
    d.sync([{ id: "a", data }]);
    const p = d.finalize([{ id: "a", item: fileItem("x.bin", data) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const settled = p.then(() => "résolue", () => "rejetée");
    await until(() => d.status("a")?.phase === "envoi");
    await d.abandon();
    const r = await Promise.race([settled, new Promise((res) => setTimeout(() => res("en attente"), 2000))]);
    expect(r).toBe("rejetée");
  });

  it("M1 : un élément en erreur au clic est relancé par finalize (« Réessayer » ne tourne plus en boucle)", async () => {
    const { net } = setup();
    let failPut = true;
    let puts = 0;
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      if (i?.method === "PUT") {
        puts++;
        if (failPut) return new Response('{"error":"bad_request"}', { status: 400 });
      }
      return net.fetch(u, i);
    }) as typeof globalThis.fetch;
    const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true });
    const data = file(100_000, 1);
    d.sync([{ id: "a", data }]);
    await until(() => d.status("a")?.phase === "erreur");
    failPut = false;
    const before = puts;
    const res = await d.finalize([{ id: "a", item: fileItem("x.bin", data) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    expect(puts).toBeGreaterThan(before);
    const o = await openShare(res.link, PW, ORIGIN, undefined, net);
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await data.arrayBuffer()))).toBe(true);
  });

  it("fichier relancé puis retiré pendant l'effacement : jamais renvoyé ; gardé : envoyé une seule fois", async () => {
    for (const garde of [false, true]) {
      const { net } = setup();
      let refuse = true;
      let effacement = false;
      let puts = 0;
      let ouvrir!: () => void;
      const porte = new Promise<void>((r) => (ouvrir = r));
      const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
        const path = new URL(new Request(u, i).url).pathname;
        if (i?.method === "PUT") {
          puts++;
          if (refuse && path.endsWith("/segments/1")) return new Response('{"error":"bad_request"}', { status: 400 });
        }
        if (path.endsWith("/erase")) {
          effacement = true;
          await porte;
        }
        return net.fetch(u, i);
      }) as typeof globalThis.fetch;
      const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true });
      const a = { id: "a", data: file(12 * 1048576, 3) };
      const b = { id: "b", data: file(1000, 5) };
      d.sync([a]);
      await until(() => d.status("a")?.phase === "erreur");
      refuse = false;
      d.retry("a");
      await until(() => effacement);
      const avant = puts;
      d.sync(garde ? [a, b] : [b]);
      ouvrir();
      await until(() => d.removing === 0 && d.status("b")?.phase === "pret" && (!garde || d.status("a")?.phase === "pret"));
      await new Promise((r) => setTimeout(r, 200));
      expect(d.status("a")?.phase).toBe(garde ? "pret" : undefined);
      expect(puts - avant).toBeLessThanOrEqual(garde ? 5 : 1); // a : 4 plages au plus ; b : 1
      await d.abandon();
    }
  });

  it("clic annulé pendant la création : le brouillon créé ensuite est détruit par l'abandon, ou sert au clic suivant", async () => {
    for (const abandon of [true, false]) {
      const { fake, seen, net } = setup();
      const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
        const r = await net.fetch(u, i);
        if (new URL(new Request(u, i).url).pathname === "/api/shares") await new Promise((ok) => setTimeout(ok, 200));
        return r;
      }) as typeof globalThis.fetch;
      const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha });
      const note = [{ id: "t", item: { kind: "text", name: "n", mime: "text/plain", data: utf8("bonjour") } as Item }];
      const ac = new AbortController();
      const f = { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha } as const;
      const p = d.finalize(note, { ...f, signal: ac.signal });
      const annule = expect(p).rejects.toThrow();
      await until(() => seen.some((r) => r.path === "/api/shares"));
      ac.abort();
      await annule;
      if (abandon) {
        await d.abandon();
        await until(() => fake.inspect().every((x) => (x.state as string) !== "uploading"));
      } else {
        const o = await openShare((await d.finalize(note, f)).link, PW, ORIGIN, undefined, net);
        expect(o.manifest.items[0]!.text).toBe("bonjour");
        expect(seen.filter((r) => r.path === "/api/shares")).toHaveLength(1);
      }
    }
  });

  it("paiement : jetons rendus sur un refus du serveur, jamais sur un 502 du mandataire (peut-être dépensés)", async () => {
    for (const [reponse, rendus] of [
      [() => new Response('{"error":"busy","retry_after_s":5}', { status: 503 }), 1],
      [() => new Response(null, { status: 502 }), 0],
    ] as const) {
      const { net } = setup();
      const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => (new URL(new Request(u, i).url).pathname === "/api/shares/pay" ? reponse() : net.fetch(u, i))) as typeof globalThis.fetch;
      let n = 0;
      const J = "J".repeat(472);
      const jetons = async (k: number) => ({ jetons: Array.from({ length: k }, () => J), rendre: async () => void n++ });
      const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true, palier: 1, jeton: async () => ({ jeton: J, rendre: async () => undefined }), jetons });
      d.sync([{ id: "a", data: file(16 * 1048576, 3) }]);
      await until(() => d.status("a")?.phase === "erreur");
      expect(n).toBe(rendus);
      await d.abandon();
    }
  });

  it("paiement en plusieurs tranches : nombre exact de jetons ; un 402 en route : cette tranche repayée une fois ; sans portefeuille : aucun_jeton", async () => {
    const J = "J".repeat(472);
    for (const oubli of [false, true]) {
      const { net } = setup();
      let payes = 1; // le jeton de la création
      let refus = oubli;
      const lots: number[] = [];
      const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
        const req = new Request(u, i);
        const p = new URL(req.url).pathname;
        if (p === "/api/shares/pay") {
          payes += ((await req.json()) as { jetons: string[] }).jetons.length;
          return new Response(JSON.stringify({ payes }));
        }
        if (refus && p.endsWith("/segments/3")) {
          refus = false;
          payes--; // tranche oubliée par le serveur
          return new Response('{"error":"jetons"}', { status: 402 });
        }
        return net.fetch(u, i);
      }) as typeof globalThis.fetch;
      const jetons = async (k: number) => (lots.push(k), { jetons: Array.from({ length: k }, () => J), rendre: async () => undefined });
      const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true, palier: 1, jeton: async () => ({ jeton: J, rendre: async () => undefined }), jetons });
      d.sync([{ id: "a", data: file(25 * 1048576, 3) }]);
      await until(() => d.status("a")?.phase === "pret" || d.status("a")?.phase === "erreur");
      expect(d.status("a")!.phase).toBe("pret");
      expect(payes).toBe(jetonsPour(7)); // 25 Mio : segments 0 à 6
      expect(lots.reduce((a, b) => a + b, 1)).toBe(jetonsPour(7) + (oubli ? 1 : 0));
      await d.abandon();
    }
    const { net } = setup();
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true, palier: 1, jeton: async () => ({ jeton: J, rendre: async () => undefined }) });
    d.sync([{ id: "a", data: file(16 * 1048576, 3) }]);
    await until(() => d.status("a")?.phase === "erreur");
    expect(d.status("a")!.error).toEqual(new Error("aucun_jeton"));
    await d.abandon();
  });

  it("création payante refusée : jeton rendu sur un refus du serveur, jamais sur un 502 du mandataire", async () => {
    for (const [reponse, rendus] of [
      [() => new Response('{"error":"frozen"}', { status: 503 }), 1],
      [() => new Response(null, { status: 502 }), 0],
    ] as const) {
      const { net } = setup();
      const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
        const q = new Request(u, i);
        return q.method === "POST" && new URL(q.url).pathname === "/api/shares" ? reponse() : net.fetch(u, i);
      }) as typeof globalThis.fetch;
      let n = 0;
      const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, palier: 1, jeton: async () => ({ jeton: "J".repeat(472), rendre: async () => void n++ }) });
      const f = file(1000, 1);
      await expect(d.finalize([{ id: "a", item: fileItem("a", f) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha })).rejects.toThrow();
      expect(n).toBe(rendus);
      await d.abandon();
    }
  });

  it("M1 : un élément qui échoue encore : son erreur, marquée avec le rang de sa ligne (failedElement)", async () => {
    const { net } = setup();
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      if (i?.method === "PUT" && /\/segments\/[1-9]/.test(new URL(new Request(u, i).url).pathname)) return new Response('{"error":"bad_request"}', { status: 400 });
      return net.fetch(u, i);
    }) as typeof globalThis.fetch;
    const d = createDraft(ORIGIN, { fetch, retryDelayMs: 1, solveCaptcha, auto: true });
    const ok = file(1000, 2);
    const bad = file(5 * 1048576, 1); // grand : bout à bout après ok, sa fin au segment 1
    d.sync([{ id: "ok", data: ok }]);
    await until(() => d.status("ok")?.phase === "pret");
    d.sync([{ id: "ok", data: ok }, { id: "b", data: bad }]);
    const e = await d.finalize([{ id: "ok", item: fileItem("ok", ok) }, { id: "b", item: fileItem("b", bad) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha }).catch((x: unknown) => x);
    expect(failedElement(e)).toBe(1); // ligne en cause : jamais prise pour un refus anti-robot
    expect(e).toEqual(new Error("bad_request"));
  });
});

// D42-31 : « rien ne se perd après un redémarrage ». Le serveur garde le brouillon et ses
// segments acquittés ; seuls les jetons changent. Le client reprend par S_gestion, sans rien
// renvoyer de ce qui a été acquitté, sans repartir de zéro ; brouillon inconnu : repli d'avant.
describe("brouillon : redémarrage du serveur (D42-31)", { timeout: 60_000 }, () => {
  /** fetch du faux serveur, redémarré après `after` segments acquittés puis injoignable `down` requêtes. */
  function restarting(after: number, down: number, resume?: () => Response | undefined) {
    const s = setup(16 * 1048576);
    const acked = new Set<string>();
    let resent = 0, puts = 0, left = -1, resumes = 0;
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      const req = new Request(u, i);
      const url = new URL(req.url);
      if (left > 0) {
        left--;
        throw new TypeError("fetch failed"); // serveur arrêté
      }
      if (url.pathname === "/api/manage/resume") {
        resumes++;
        const r = resume?.();
        if (r) return r;
      }
      const key = `${url.pathname}${url.search}`;
      if (req.method === "PUT" && acked.has(key)) resent++;
      const r = await s.net.fetch(u, i);
      if (req.method === "PUT" && r.status === 204) {
        acked.add(key);
        if (++puts === after) {
          s.fake.restart();
          left = down;
        }
      }
      return r;
    }) as typeof globalThis.fetch;
    return { ...s, fetch, stats: () => ({ resent, resumes, acked: acked.size }) };
  }

  it("redémarrage au milieu d'un gros fichier : reprise au premier segment manquant, rien de renvoyé, contenu ouvert intact", async () => {
    const r = restarting(2, 2);
    const data = file(18 * 1048576, 7); // 5 segments
    const d = createDraft(ORIGIN, { fetch: r.fetch, retryDelayMs: 1, solveCaptcha, auto: true });
    d.sync([{ id: "a", data }]);
    const res = await d.finalize([{ id: "a", item: fileItem("gros.bin", data) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    const st = r.stats();
    expect(st.resumes).toBe(1); // une seule reprise pour tous les appels en cours
    expect(st.resent).toBe(0); // aucun segment acquitté renvoyé
    expect(r.seen.filter((x) => x.method === "POST" && x.path === "/api/shares")).toHaveLength(1); // jamais recréé
    expect(r.seen.filter((x) => x.path === "/api/manage/destroy")).toHaveLength(0);
    const o = await openShare(res.link, PW, ORIGIN, undefined, r.net);
    const got = Buffer.from(await o.item(0));
    expect(createHash("sha256").update(got).digest("hex")).toBe(createHash("sha256").update(Buffer.from(await data.arrayBuffer())).digest("hex"));
  });

  it("lecteur pendant un redémarrage : jeton de lecture repris par l'octroi, même ouverture, contenu intact", async () => {
    const { fake, seen, net } = setup();
    const data = file(9 * 1048576, 5); // 3 segments : la lecture de l'élément en demande après l'ouverture
    const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
    d.sync([{ id: "a", data }]);
    const res = await d.finalize([{ id: "a", item: fileItem("a.bin", data) }], { ttlHours: 1, maxOpens: 2, password: PW, solveCaptcha });
    const o = await openShare(res.link, PW, ORIGIN, undefined, net);
    fake.restart(); // jetons de lecture oubliés, octroi gardé
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await data.arrayBuffer()))).toBe(true);
    await o.done();
    const unlocks = seen.filter((x) => x.path === "/api/shares/unlock");
    expect(unlocks).toHaveLength(2);
    expect(unlocks[1]!.headers).toContain(o.grant); // même ouverture : aucune consommée de plus
    expect(unlocks[0]!.headers).not.toContain("x-shh-grant");
  });

  it("le serveur ne connaît plus le brouillon (404 à la reprise) : repli d'avant, nouveau brouillon, partage correct", async () => {
    const r = restarting(1, 0, () => new Response('{"error":"not_found"}', { status: 404, headers: { "Content-Type": "application/json" } }));
    // 6 segments : avec 3 envois en vol (D42-50), il en reste à envoyer après le redémarrage.
    const data = file(22 * 1048576, 3);
    const d = createDraft(ORIGIN, { fetch: r.fetch, retryDelayMs: 1, solveCaptcha, auto: true });
    d.sync([{ id: "a", data }]);
    await until(() => r.stats().resumes > 0 && !d.created); // brouillon oublié (lost), rien n'est montré
    const res = await d.finalize([{ id: "a", item: fileItem("x.bin", data) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    expect(r.seen.filter((x) => x.method === "POST" && x.path === "/api/shares").length).toBe(2);
    const o = await openShare(res.link, PW, ORIGIN, undefined, r.net);
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await data.arrayBuffer()))).toBe(true);
  });
});

describe("liste remaniée avant l'arrivée des envois (spec §41.14, retrait d'un élément)", { timeout: 60_000 }, () => {
  /** Envois qui pendent tant que `bloque`, ou qui durent `ms` ; interruptibles. */
  function reseauLent(o: { bloque: boolean; ms: number }) {
    const fake = createFakeServer({ rateBytesPerS: 1e12 });
    return (async (u: RequestInfo | URL, i?: RequestInit) => {
      const req = new Request(u, i);
      if (req.method === "PUT") {
        const s = i?.signal ?? req.signal;
        for (const fin = Date.now() + o.ms; o.bloque || Date.now() < fin; ) {
          if (s.aborted) throw new DOMException("x", "AbortError");
          await new Promise((r) => setTimeout(r, 5));
        }
      }
      return fake.handle(req);
    }) as typeof globalThis.fetch;
  }

  it("photos retirées avant d'être arrivées : leur place est effacée puis reprise, la suivante s'envoie", async () => {
    const etat = { bloque: true, ms: 0 };
    const d = createDraft(ORIGIN, { fetch: reseauLent(etat), retryDelayMs: 1, solveCaptcha, auto: true });
    for (let k = 0; k < 14; k++) {
      d.sync([{ id: `p${k}`, data: file(3_900_000, k + 3) }]);
      await until(() => ["envoi", "erreur"].includes(d.status(`p${k}`)?.phase ?? ""));
      expect(d.status(`p${k}`)?.phase).toBe("envoi");
      d.sync([]);
    }
    etat.bloque = false;
    d.sync([{ id: "ok", data: file(3_900_000, 11) }]);
    await until(() => ["pret", "erreur"].includes(d.status("ok")?.phase ?? ""));
    expect(d.status("ok")?.phase).toBe("pret");
  });

  it("douze photos, envoi lent, « Tout nettoyer » : aucune ligne en erreur", async () => {
    const d = createDraft(ORIGIN, { fetch: reseauLent({ bloque: false, ms: 700 }), retryDelayMs: 1, solveCaptcha, auto: true });
    const liste = Array.from({ length: 12 }, (_, k) => ({ id: `p${k}`, data: file(3_900_000, k + 3) }));
    d.sync([...liste]);
    await until(() => liste.filter((x) => d.status(x.id)?.phase === "envoi").length >= 2);
    for (const [k, x] of liste.entries()) {
      liste[k] = { id: x.id, data: file(3_899_000, k + 40) };
      d.sync([...liste]);
      await new Promise((r) => setTimeout(r, 100));
    }
    const phases = () => liste.map((x) => d.status(x.id)?.phase);
    await until(() => phases().every((p) => p === "pret" || p === "erreur"), 40_000);
    expect(phases()).not.toContain("erreur");
  });
});

describe("fichier ajouté hors ligne ou page cachée", () => {
  const poser = (nom: string, value: unknown) => {
    const avant = Object.getOwnPropertyDescriptor(globalThis, nom);
    Object.defineProperty(globalThis, nom, { value, configurable: true });
    return () => (avant ? Object.defineProperty(globalThis, nom, avant) : delete (globalThis as Record<string, unknown>)[nom]);
  };

  it.each(["online", "visibilitychange"])("%s : l'envoi part sans autre geste ; fermé, plus aucun écouteur", async (signal) => {
    const { seen, net } = setup();
    const cible = new EventTarget();
    const ecouteurs = new Set<unknown>();
    const add = cible.addEventListener.bind(cible);
    const remove = cible.removeEventListener.bind(cible);
    cible.addEventListener = (t: string, f: never) => (ecouteurs.add(t), add(t, f));
    cible.removeEventListener = (t: string, f: never) => (ecouteurs.delete(t), remove(t, f));
    const etat = { onLine: signal !== "online", visibilityState: signal === "online" ? "visible" : "hidden" };
    const page = Object.assign(cible, etat);
    const rendre = [poser("navigator", page), poser("window", page), poser("document", page)];
    try {
      const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
      d.sync([{ id: "a", data: file(1000, 3) }]);
      await new Promise((r) => setTimeout(r, 50));
      expect(seen).toHaveLength(0);
      Object.assign(page, { onLine: true, visibilityState: "visible" });
      cible.dispatchEvent(new Event(signal));
      await until(() => d.status("a")?.phase === "pret");
      expect([...ecouteurs].sort()).toEqual(["online", "visibilitychange"]);
      await d.abandon();
      expect(ecouteurs.size).toBe(0);
    } finally {
      for (const f of rendre) f();
    }
  });
});

describe("partage prêt sur le serveur, réponse perdue ou en route", { timeout: 60_000 }, () => {
  /** `finalize` abouti dont la réponse se perd (`perdue`) ou tarde ; `status` échoue `coupures` fois. */
  function serveur(o: { perdue: boolean; tardeMs?: number; coupures?: number }) {
    const { fake, seen, net } = setup();
    let perdue = o.perdue;
    let coupures = o.coupures ?? 0;
    const fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      const p = new URL(String(u)).pathname;
      if (p === "/api/manage/status" && coupures-- > 0) throw new TypeError("coupure");
      const r = await net.fetch(u, i);
      if (p !== "/api/shares/finalize") return r;
      if (o.tardeMs) await new Promise((ok) => setTimeout(ok, o.tardeMs));
      if (perdue) {
        perdue = false;
        throw new TypeError("réponse perdue");
      }
      return r;
    }) as typeof globalThis.fetch;
    return { fake, seen, net: { fetch, retryDelayMs: 1 } };
  }
  async function envoyer(s: ReturnType<typeof serveur>, keepMs?: number) {
    const data = file(1000, 3);
    const d = createDraft(ORIGIN, { ...s.net, solveCaptcha, auto: true, keepMs });
    d.sync([{ id: "a", data }]);
    const r = await d.finalize([{ id: "a", item: fileItem("a.bin", data) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
    expect(s.seen.map((x) => x.path)).not.toContain("/api/manage/destroy");
    const o = await openShare(r.link, PW, ORIGIN, undefined, s.net);
    expect(Buffer.from(await o.item(0)).equals(Buffer.from(await data.arrayBuffer()))).toBe(true);
  }

  it("coupure aussi sur l'état demandé ensuite : le partage n'est pas détruit, le lien est rendu", async () => {
    await envoyer(serveur({ perdue: true, coupures: 6 })); // les 6 essais de `status` échouent
  });

  it("signe de vie refusé (404) pendant que la réponse arrive : le partage n'est pas détruit", async () => {
    await envoyer(serveur({ perdue: false, tardeMs: 300 }), 40);
  });
});

it("lecture interrompue : la requête en cours est abandonnée, la lecture suivante marche ; octets demandés comptés", { timeout: 60_000 }, async () => {
  const { net } = setup();
  const data = file(9 * 1048576, 5);
  const d = createDraft(ORIGIN, { ...net, solveCaptcha, auto: true });
  d.sync([{ id: "a", data }]);
  const r = await d.finalize([{ id: "a", item: fileItem("a.bin", data) }], { ttlHours: 1, maxOpens: 1, password: PW, solveCaptcha });
  let pend = false;
  let coupees = 0;
  const fetch = ((u: RequestInfo | URL, i?: RequestInit) =>
    pend && String(u).includes("/segments/")
      ? new Promise<Response>((_, ko) => i!.signal!.addEventListener("abort", () => (coupees++, ko(new DOMException("x", "AbortError")))))
      : net.fetch(u, i)) as typeof globalThis.fetch;
  const o = await openShare(r.link, PW, ORIGIN, undefined, { fetch, retryDelayMs: 1 });
  const ouverture = o.demandes;
  expect(ouverture).toBeGreaterThan(0);
  pend = true;
  const ac = new AbortController();
  const lecture = o.saveItem(0, () => undefined, ac.signal);
  lecture.catch(() => undefined);
  await until(() => o.demandes > ouverture);
  ac.abort();
  await expect(lecture).rejects.toMatchObject({ name: "AbortError" });
  expect(coupees).toBeGreaterThan(0);
  pend = false;
  const lu: Buffer[] = [];
  await o.saveItem(0, (c) => void lu.push(Buffer.from(c)));
  expect(Buffer.concat(lu).equals(Buffer.from(await data.arrayBuffer()))).toBe(true);
});
