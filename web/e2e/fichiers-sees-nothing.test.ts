// « Le serveur ne voit rien » : fichiers de la messagerie (photos, vidéos, documents ; conception
// de la messagerie §9 ; server/internal/boites/fichiers.go) — CE TEST BLOQUE TOUTE MISE EN LIGNE.
// Vrai binaire Go, deux comptes, une conversation acceptée. A scelle un fichier au format commun,
// le crée par le WebSocket des boîtes et envoie ses segments ; sa graine R et son nom partent dans
// un message chiffré ; B lit le message, puis le fichier. On fouille disque, sorties, mémoire,
// requêtes, réponses et messages du WebSocket ; lu puis effacé, plus rien n'en reste.
// L'app parle le même protocole (engine/messagerie, vecteurs boites-ws-v1.json) ; ici il est écrit
// à la main, sans rien reprendre d'elle.
import { createHmac, hkdfSync } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { b64u, CHUNK_CT, concat, HEADER, SEG_CHUNKS, unb64u, utf8 } from "../src/engine/pure";

// Aléas de 32 octets tirés par le moteur pendant le scellement : la graine R, puis la graine k de
// l'élément. Fouillés comme des secrets.
const tirages = vi.hoisted(() => ({ liste: [] as Uint8Array[], garder: false }));
vi.mock("../src/engine/provider", async (orig) => {
  const m = await orig<typeof import("../src/engine/provider")>();
  return {
    ...m,
    createProvider: () => {
      const p = m.createProvider();
      return {
        ...p,
        random: (n: number) => {
          const b = p.random(n);
          if (n === 32 && tirages.garder) tirages.liste.push(new Uint8Array(b));
          return b;
        },
      };
    },
  };
});
import { contentKeys, contentKeysChecked, elementSealer, newSeed, openStream, readHeader, sealFinal, seedBytes, seedFromBytes } from "../src/engine/index";
import { loadEngine } from "../src/engine/load";
import type { ConvGardee } from "./client/etat";
import { alea, hex, inscrire, page, reseauWs, type Page } from "./compte-client";
import { capturingFetch, findIn, needle, scanDir, scanProcessMemory, type Captured, type Needle } from "./scan";
import { startServer, type TestServer } from "./server";

type Bytes = Uint8Array<ArrayBuffer>;
const NOM = "Zvq-radiographie-7f3a.jpeg";
const MIME = "image/x-repere-Qwz81";
const CONTENU = "REPERE-IMAGE-KwyjiboZuvq";
const TEXTE = "Xylofrq-mot-repere";
const PSEUDO = { a: "ArmelleQxv", b: "BasileWkz" };
const EN_TETES = { "x-shh-client-ip": "203.0.113.77", "user-agent": "ReperUA/1.0", referer: "https://repere-referer.example/ReperRef", "accept-language": "xx-ReperLang" };
/** Ce qu'un navigateur ou un proxy ajoute à une requête : jamais gardé, journalisé ni rendu. */
const reperes = [
  needle("IP (texte)", "203.0.113.77"),
  { label: "IP (4 octets)", forms: [Buffer.from([203, 0, 113, 77])] },
  needle("User-Agent", "ReperUA/1.0"),
  needle("Referer", "ReperRef"),
  needle("Accept-Language", "ReperLang"),
];
const CREER = 0x0a, OUVRIR = 0x0b, FINIR = 0x0c, RESULTAT = 0x87, REFUS = 0x83, REFUS_FICHIER = 10;
const T = { timeout: 30_000, interval: 100 };

const hk = (ikm: Uint8Array, info: string) => new Uint8Array(hkdfSync("sha256", ikm, new Uint8Array(0), info, 32));
const fenetres = (label: string, s: string) => Array.from({ length: s.length - 7 }, (_, i) => needle(`${label}[${i}]`, s.slice(i, i + 8)));
const u32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
};

/** Fichier scellé au format commun : ses segments, tels qu'ils partent, et sa graine R. */
async function sceller(blob: Blob): Promise<{ morceaux: number; segments: Bytes[]; r: Bytes }> {
  const seed = await newSeed();
  const cles = await contentKeys(seed);
  const el = await elementSealer(blob, 0);
  const fin = await sealFinal([{ kind: "file", name: NOM, mime: MIME, size: blob.size, first: 0, sealer: el }], cles, {});
  const tout = alea(HEADER + fin.bucket * CHUNK_CT);
  // La plage du morceau 0 commence par la place de l'en-tête (engine/core/src/elements.rs).
  for (const [j, p] of el.pieces.entries()) {
    const m = p.seg * SEG_CHUNKS + p.from;
    tout.set(await el.piece(j), m === 0 ? 0 : HEADER + m * CHUNK_CT);
  }
  tout.set(fin.header, 0);
  tout.set(fin.tail, tout.length - CHUNK_CT);
  const segments: Bytes[] = [];
  for (let o = 0, f = HEADER + SEG_CHUNKS * CHUNK_CT; o < tout.length; o = f, f += SEG_CHUNKS * CHUNK_CT) segments.push(tout.slice(o, f));
  return { morceaux: fin.bucket, segments, r: await seedBytes(seed) };
}

describe("le serveur ne voit rien : fichiers de la messagerie", () => {
  let srv: TestServer;
  let a: Page, b: Page;
  let convA: ConvGardee, convB: ConvGardee;
  let ws: WebSocket;
  const log: Captured[] = [];
  const fichier = alea(16); // id tiré par A
  let scelle: Awaited<ReturnType<typeof sceller>>;
  let secrets: Needle[]; // jamais nulle part hors des appareils
  let extraits: Needle[]; // milieu de chaque segment chiffré
  let jetons: string[];
  let contenu: Bytes;
  let lu: { nom: string; mime: string; octets: Bytes };

  /** Requête 0x0A à 0x0C sur la connexion des boîtes ; données de 0x87, ou code de 0x83. */
  async function demander(type: number, ...champs: Uint8Array[]): Promise<Uint8Array | number> {
    const id = type === CREER ? fichier : alea(16);
    const reponse = new Promise<Uint8Array | number>((ok) => {
      const recu = (e: MessageEvent) => {
        const m = new Uint8Array(e.data as ArrayBuffer);
        if (hex(m.subarray(1, 17)) !== hex(id)) return;
        ws.removeEventListener("message", recu);
        if (m[0] === RESULTAT) ok(m.slice(17));
        else if (m[0] === REFUS) ok(m[17]!);
      };
      ws.addEventListener("message", recu);
    });
    ws.send(concat(new Uint8Array([type]), id, ...champs));
    return reponse;
  }
  /** Prêt, morceaux, jeton et masque d'une réponse à 0x0A ou 0x0B. */
  function etatDe(x: Uint8Array | number) {
    if (typeof x === "number") throw new Error(`refus ${x}`);
    const v = new DataView(x.buffer, x.byteOffset);
    const n = v.getUint16(5);
    return { pret: x[0] === 1, morceaux: v.getUint32(1), jeton: Buffer.from(x.subarray(7, 7 + n)).toString("latin1"), masque: hex(x.subarray(7 + n)) };
  }
  const ouvrir = async (c: ConvGardee, lecture = c.lecture) => demander(OUVRIR, c.boite, lecture, fichier);
  const segment = (n: number, jeton: string, corps?: Bytes) =>
    capturingFetch(log)(`${srv.origin}/api/boxes/files/segments/${n}`, { method: corps ? "PUT" : "GET", headers: { ...EN_TETES, Authorization: `Bearer ${jeton}` }, body: corps });
  async function base<T>(f: (db: import("node:sqlite").DatabaseSync) => T): Promise<T> {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(srv.dataDir, "messagerie.db"), { readOnly: true });
    try {
      return f(db);
    } finally {
      db.close();
    }
  }
  const surDisque = () => readdirSync(join(srv.dataDir, "fichiers"));

  beforeAll(async () => {
    srv = await startServer({ comptes: { cle: alea(32) }, env: { SHH_FICHIERS: "1" } });
    const n = { origin: srv.origin.replace("127.0.0.1", "localhost"), fetch: globalThis.fetch.bind(globalThis) };
    const W = (await loadEngine()).wasm;
    const nouveau = async (pseudo: string) => page(n, W, await inscrire(n, W, n.origin, pseudo, { photo: null, appareil: "Appareil", passkey: "Passkey" }));
    a = await nouveau(PSEUDO.a);
    b = await nouveau(PSEUDO.b);
    const fiche = (await a.x.chercher(PSEUDO.b))!;
    await a.x.envoyerDemande(fiche, "Bonjour");
    const [demande] = await b.x.releverDemandes();
    await b.x.accepter(demande!);
    await vi.waitFor(() => expect(a.coffre.valeur.contacts).toHaveLength(1), T);
    [convA, convB] = [[...a.etat.conversations.values()][0]!, [...b.etat.conversations.values()][0]!];

    contenu = new Uint8Array(6 * 1048576).map((_, i) => (i * 131 + 7) & 255);
    for (const o of [0, 3 * 1048576, contenu.length - 64]) contenu.set(utf8(CONTENU), o);
    tirages.garder = true;
    scelle = await sceller(new Blob([contenu]));
    tirages.garder = false;

    // Le WebSocket posé par page() : en-tête Origin du site, messages gardés dans reseauWs.
    ws = new WebSocket(`${srv.origin.replace("http", "ws")}/api/boxes/ws`);
    ws.binaryType = "arraybuffer";
    await new Promise((ok, non) => ((ws.onopen = ok), (ws.onerror = non)));

    const envoi = etatDe(await demander(CREER, convA.ecriture, convA.lecture, u32(scelle.morceaux)));
    expect([envoi.pret, envoi.morceaux, /^0+$/.test(envoi.masque)]).toEqual([false, scelle.morceaux, true]);
    for (const [i, s] of scelle.segments.entries()) expect((await segment(i, envoi.jeton, s)).status).toBe(204);
    await a.x.messagerie().ecrire(fiche.ik, utf8(JSON.stringify({ t: TEXTE, f: b64u(fichier), r: b64u(scelle.r), m: scelle.morceaux })), 5);

    // B : la graine vient du message, les segments du serveur.
    await vi.waitFor(() => expect(b.recus).toHaveLength(1), T);
    const recu = JSON.parse(b.recus[0]!) as { f: string; r: string; m: number };
    expect(recu.f).toBe(b64u(fichier));
    const lecture = etatDe(await ouvrir(convB));
    expect([lecture.pret, lecture.morceaux]).toEqual([true, recu.m]);
    jetons = [envoi.jeton, lecture.jeton];
    const lire = async (i: number) => new Uint8Array(await (await segment(i, lecture.jeton)).arrayBuffer());
    const { engagement } = await readHeader(await lire(0));
    const rd = await openStream(lire, recu.m, await contentKeysChecked(await seedFromBytes(unb64u(recu.r)), engagement));
    const morceaux: Bytes[] = [];
    await rd.streamItem(0, (c) => void morceaux.push(c.slice() as Bytes));
    const e = rd.manifest.items[0]!;
    lu = { nom: e.name, mime: e.mime, octets: concat(...morceaux) as Bytes };

    // R capturée est bien celle du fichier (engagement de l'en-tête) ; l'autre tirage : la graine k.
    const [r, k] = tirages.liste;
    expect(tirages.liste).toHaveLength(2);
    expect(hex(createHmac("sha256", r!).update("shhdrop/v2/engagement").digest())).toBe(hex(engagement));
    secrets = [
      ...fenetres("nom", NOM),
      ...fenetres("type", MIME.slice(8)),
      ...fenetres("contenu", CONTENU),
      ...fenetres("message", TEXTE),
      needle("R", r as Bytes),
      needle("K_contenu", hk(r!, "shhdrop/v2/contenu")),
      needle("graine k de l'élément", k as Bytes),
      needle("clé de l'élément", hk(k!, "shhdrop/v2/element")),
      ...[a, b].flatMap((p, i) => p.coffre.valeur.conversations!.map((c) => needle(`S_conv de ${i ? "B" : "A"}`, new Uint8Array(Buffer.from(c.sConv, "hex"))))),
    ];
    extraits = scelle.segments.map((s, i) => ({ label: `segment ${i}`, forms: [Buffer.from(s.subarray(s.length / 2 - 32, s.length / 2 + 32))] }));
  }, 300_000);

  afterAll(async () => {
    ws?.close();
    for (const p of [a, b]) {
      p?.x.fermer();
      p?.etat.fermer();
    }
    vi.unstubAllGlobals();
    await srv?.dispose();
  });

  it("B lit le fichier de A, identique, avec son nom et son type", () => {
    expect([lu.nom, lu.mime]).toEqual([NOM, MIME]);
    expect(Buffer.compare(lu.octets, contenu)).toBe(0);
  });

  it("disque, fichier présent : aucun repère ; le segment chiffré y est (témoin)", () => {
    expect(scanDir(srv.dataDir, [...secrets, ...reperes])).toEqual([]);
    expect(surDisque()).toEqual([b64u(fichier)]);
    expect(scanDir(srv.dataDir, extraits).map((x) => x.slice(srv.dataDir.length))).toEqual(extraits.map((x) => `/fichiers/${b64u(fichier)} : ${x.label}`));
  });

  it("base : fichier, boîte, empreintes des lecteurs, taille et heure ronde de fin, rien d'autre", async () => {
    const colonnes = await base((db) => db.prepare("SELECT m.name AS t, p.name AS c FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name IN ('fichiers', 'attendus') ORDER BY 1, p.cid").all());
    expect(colonnes.map((x) => `${x.t}.${x.c}`)).toEqual(["attendus.fichier", "attendus.l", "fichiers.fichier", "fichiers.boite", "fichiers.auteur", "fichiers.morceaux", "fichiers.fin", "fichiers.masque"]);
    const [f, ...reste] = await base((db) => db.prepare("SELECT * FROM fichiers").all());
    expect(reste).toEqual([]);
    expect([hex(f!.fichier as Uint8Array), hex(f!.boite as Uint8Array), f!.morceaux, f!.masque]).toEqual([hex(fichier), hex(convA.boite), scelle.morceaux, null]);
    const heure = Math.floor(Date.now() / 3_600_000); // fin en heures, jamais plus fine
    expect([heure + 23, heure + 24]).toContain(f!.fin);
    const attendus = await base((db) => db.prepare("SELECT * FROM attendus").all());
    expect(attendus.map((x) => hex(x.fichier as Uint8Array))).toEqual([hex(fichier)]);
    // Lecteurs gardés par empreinte seulement.
    expect(scanDir(srv.dataDir, [needle("lecture de A", convA.lecture as Bytes), needle("lecture de B", convB.lecture as Bytes), needle("écriture", convA.ecriture as Bytes)])).toEqual([]);
  });

  it("requêtes des segments : le jeton seul ; ni session, ni cookie, ni boîte, ni compte, ni repère", () => {
    const n = scelle.segments.length;
    const chemins = log.map((r) => `${r.method} ${new URL(r.url).pathname}`);
    expect(chemins.slice(0, n)).toEqual(scelle.segments.map((_, i) => `PUT /api/boxes/files/segments/${i}`));
    expect(new Set(chemins.slice(n))).toEqual(new Set(scelle.segments.map((_, i) => `GET /api/boxes/files/segments/${i}`)));
    const liens = [
      ...secrets,
      needle("boîte", convA.boite as Bytes),
      needle("lecture de A", convA.lecture as Bytes),
      needle("lecture de B", convB.lecture as Bytes),
      needle("écriture", convA.ecriture as Bytes),
      ...[a, b].flatMap((p) => [needle("h", p.compte.h), needle("pseudo", p.compte.pseudo), needle("session", p.compte.session)]),
    ];
    for (const r of log) {
      expect(new URL(r.url).search).toBe("");
      expect(r.headers.map(([k]) => k).filter((k) => !(k in EN_TETES))).toEqual(["authorization"]);
      expect(findIn(Buffer.concat([Buffer.from(r.url + JSON.stringify(r.headers)), r.body, r.response, Buffer.from(r.responseHeaders)]), liens), r.url).toEqual([]);
      expect(findIn(Buffer.concat([r.response, Buffer.from(r.responseHeaders)]), reperes), r.url).toEqual([]);
      expect(r.responseHeaders).not.toMatch(/^set-cookie:/m);
    }
    // Témoin : la fouille lit bien les jetons, qui portent l'identifiant du fichier.
    expect(log.every((r) => findIn(Buffer.from(JSON.stringify(r.headers)), [needle("fichier", fichier)]).length > 0)).toBe(true);
  });

  it("messages du WebSocket des boîtes : aucun repère ; l'identifiant du fichier passe (témoin)", () => {
    const tout = Buffer.concat(reseauWs.messages.map((x) => x.m));
    expect(findIn(tout, secrets)).toEqual([]);
    expect(findIn(tout, [needle("fichier", fichier)])).toEqual(["fichier"]);
  });

  it("mémoire du processus serveur : ni nom, ni type, ni contenu, ni clé", async () => {
    const res = await scanProcessMemory(srv.pid, secrets);
    if (!res.ok) {
      const why = `lecture de /proc/${srv.pid}/mem impossible (${res.why})`;
      if (process.env.CI) throw new Error(`[le serveur ne voit rien : fichiers] fouille mémoire obligatoire en CI : ${why}`);
      console.warn(`[le serveur ne voit rien : fichiers] fouille mémoire IGNORÉE (hors CI) : ${why}`);
      return;
    }
    expect(res.rwRegions).toBeGreaterThan(0);
    expect(res.rwFailedBytes).toBeLessThanOrEqual(res.rwBytes / 2);
    expect(res.hits).toEqual([]);
    const ctl = await scanProcessMemory(srv.pid, [needle("fichier", fichier)]);
    expect(ctl.ok && ctl.hits).toEqual(["fichier"]);
  });

  it("refusé à qui n'est pas un lecteur de la boîte, ou sans le bon jeton", async () => {
    expect(await ouvrir(convB, alea(32))).toBe(REFUS_FICHIER);
    expect(await demander(OUVRIR, alea(16), convB.lecture, fichier)).toBe(REFUS_FICHIER);
    for (const j of [jetons[0]!, b64u(alea(64))]) expect((await segment(0, j)).ok).toBe(false);
  });

  it("lu par B : effacé du disque et de la base, l'ancien jeton ne rend plus rien ; après arrêt, aucune trace ; sorties propres", async () => {
    expect(await demander(FINIR, convB.boite, convB.lecture, fichier)).toHaveLength(0);
    expect(surDisque()).toEqual([]);
    expect(await ouvrir(convA)).toBe(REFUS_FICHIER);
    expect((await segment(0, jetons[1]!)).status).toBe(404);
    expect(await base((db) => [db.prepare("SELECT * FROM fichiers").all(), db.prepare("SELECT * FROM attendus").all()])).toEqual([[], []]);
    expect(scanDir(srv.dataDir, extraits)).toEqual([]);
    await srv.stop();
    expect(scanDir(srv.dataDir, [...extraits, ...secrets, ...reperes, needle("fichier", fichier)])).toEqual([]);
    expect(scanDir(srv.dataDir, [needle("boîte", convA.boite as Bytes)]).length).toBeGreaterThan(0); // témoin
    const tous = [...extraits, ...secrets, ...reperes, needle("fichier", fichier), needle("boîte", convA.boite as Bytes), ...jetons.map((j) => needle("jeton", j))];
    expect(findIn(srv.stdout(), tous)).toEqual([]);
    expect(findIn(srv.stderr(), tous)).toEqual([]);
  });
});
