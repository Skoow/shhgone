// « Le serveur ne voit rien », identités ajoutées (conception 2026-12-25-identites-design.md §10,
// étape 7) — CE TEST BLOQUE TOUTE MISE EN LIGNE.
// Vrai binaire Go. A a trois identités : la sienne, « velo » (jetable, 7 jours) et « pro » (fixe),
// chacune en discussion avec D. Le site n'a pas d'identités : son client joue chacune comme
// l'app, entrée et KeyPackages envoyés aux routes des identités, sans session. On fouille le
// dossier de données, les requêtes, les WebSocket, les sorties et la mémoire : rien de secret,
// et rien qui relie deux identités de A.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Net } from "../src/account/api";
import type { Coffre, CoffrePrive } from "../src/account/vaults";
import { creerCoffre, priveDeJson, priveEnJson, priveVide } from "../src/account/vaults";
import { b64u, unb64u } from "../src/engine/pure";
import { loadEngine, type Wasm } from "../src/engine/load";
import { jetonFinaliser, jetonPreparer } from "../src/paiement/moteur";
import * as salon from "../src/salon/pkg/shhdrop_salon_wasm.js";
import { alea, cleAes, hex, inscrire, page, reseauWs, type Compte, type ConnexionWs, type Page } from "./compte-client";
import { capturingFetch, findIn, needle, scanDir, scanProcessMemory, type Captured, type Needle } from "./scan";
import { startServer, type TestServer } from "./server";

type Bytes = Uint8Array<ArrayBuffer>;
const unhex = (s: string) => new Uint8Array(Buffer.from(s, "hex")) as Bytes;
const octets = (label: string, b: Uint8Array) => needle(label, b as Bytes);

type Identite = { pseudo: string; nom: string; id: Bytes; duree: number; p: Page };
type Ligne = { table: string; octets: Buffer; nombres: string };

describe("le serveur ne voit rien : identités ajoutées", () => {
  let srv: TestServer;
  let W: Wasm;
  const log: Captured[] = [];
  const fetchVu = capturingFetch(log);
  let web: string; // l'émetteur des jetons est « localhost »
  const net = (): Net => ({ origin: web, fetch: fetchVu });
  let A: Compte, D: Compte;
  let premiere: Page, dan: Page;
  const ajoutees: Identite[] = [];
  /** Par création : lignes de la base qui portent `h` de A, avant et après. */
  const autourDeA: [string[], string[]][] = [];

  /** Toutes les lignes de toutes les bases : octets et textes bout à bout, et nombres. */
  async function lignes(): Promise<Ligne[]> {
    const { DatabaseSync } = await import("node:sqlite");
    return readdirSync(srv.dataDir)
      .filter((f) => f.endsWith(".db"))
      .flatMap((f) => {
        const db = new DatabaseSync(join(srv.dataDir, f), { readOnly: true });
        try {
          const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
          return tables.flatMap(({ name }) =>
            db.prepare(`SELECT * FROM "${name}"`).all().map((l) => ({
              table: name,
              octets: Buffer.concat(Object.values(l).flatMap((v) => (typeof v === "string" || v instanceof Uint8Array ? [Buffer.from(v as string), Buffer.from("|")] : []))),
              nombres: Object.values(l).filter((v) => typeof v === "number").join(),
            })),
          );
        } finally {
          db.close();
        }
      });
  }

  const lignesDeA = async () => (await lignes()).filter((l) => l.octets.includes(A.h)).map((l) => `${l.table} ${l.octets.toString("hex")} ${l.nombres}`).sort();

  async function appel(method: string, route: string, body?: unknown, session?: string): Promise<Record<string, any>> {
    const headers = { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(session === undefined ? {} : { "X-Shh-Session": session }) };
    const r = await fetchVu(`${web}/api/${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    expect(r.status, route).toBe(200);
    return (await r.json()) as Record<string, any>;
  }

  /** Jeton « identité » du jour : un seul par compte. */
  async function jetonIdentite(c: Compte): Promise<Bytes> {
    const { emetteur, cles } = await appel("GET", "directory/token-keys");
    const cle = (cles as { sorte: string; jour: string; spki: string }[]).filter((x) => x.sorte === "identite").sort((x, y) => x.jour.localeCompare(y.jour))[0]!;
    const spki = unb64u(cle.spki) as Bytes;
    const d = await jetonPreparer(spki, emetteur);
    const r = await appel("POST", "directory/tokens", { identite: [b64u(d.requete)] }, c.session);
    return (await jetonFinaliser(spki, emetteur, d.etat, unb64u(r.identite[0]) as Bytes)) as Bytes;
  }

  /** Coffre d'une identité, gardé ici : l'app le range dans le coffre privé du compte. */
  async function coffreAPart(): Promise<Coffre<CoffrePrive>> {
    let garde: { gen: number; blob: Bytes } | undefined;
    return creerCoffre({
      sorte: "prive",
      cle: await cleAes(alea(32)),
      h: alea(16),
      transport: {
        lire: async () => garde!,
        ecrire: async (gen, blob) => {
          garde = { gen: gen + 1, blob };
          return gen + 1;
        },
      },
      versJson: priveEnJson,
      deJson: priveDeJson,
      valeur: priveVide(),
      gen: 1,
    });
  }

  async function creer(pseudo: string, nom: string, duree: number, jeton: Bytes): Promise<Identite> {
    const coffre = await coffreAPart();
    let creee = false;
    const routes: typeof fetch = async (url, init) => {
      const chemin = new URL(String(url)).pathname;
      const corps = () => JSON.parse(String(init!.body)) as Record<string, unknown>;
      const vers = (method: string, route: string, body: unknown) => fetchVu(`${web}${route}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (chemin === "/api/directory/entry") {
        if (creee) return vers("PUT", "/api/identities", { ecriture: corps() });
        const avant = await lignesDeA();
        const r = await vers("POST", "/api/identities", { ecriture: corps(), jeton: b64u(jeton), duree });
        expect(r.status).toBe(200);
        creee = true;
        autourDeA.push([avant, await lignesDeA()]);
        return r;
      }
      if (chemin === "/api/directory/keypackages") return vers("POST", "/api/identities/keypackages", { s_boite: b64u(unhex(coffre.valeur.boite!)), ...corps() });
      return fetchVu(url, init);
    };
    const p = await page({ origin: web, fetch: routes }, W, { ...A, h: alea(16), pseudo }, "trouvable", coffre);
    return { pseudo, nom, id: alea(8), duree, p };
  }

  const boiteConv = (p: Page) => salon.clesBoite(unhex(p.coffre.valeur.conversations![0]!.sConv));

  /** Ce que le serveur connaît d'une identité, au plus. */
  function connus(p: Page): Needle[] {
    const v = p.coffre.valeur;
    return [octets("ik", salon.ikIdentite(unhex(v.identite!))), octets("boîte de demandes", salon.boiteDemandes(unhex(v.boite!))), octets("boîte de la discussion", boiteConv(p).boite)];
  }
  /** Les trois identités de A : nom, repères ; la première a en plus le compte et sa session. */
  const identitesDeA = (): [string, Needle[]][] => [
    ["première", [...connus(premiere), octets("h", A.h), octets("session", unb64u(A.session)), needle("pseudo", A.pseudo)]],
    ...ajoutees.map((x): [string, Needle[]] => [x.pseudo, [...connus(x.p), needle("pseudo", x.pseudo)]]),
  ];
  const presentes = (b: Buffer) => identitesDeA().filter(([, l]) => findIn(b, l).length > 0).map(([n]) => n);

  const jamaisRecus = (): Needle[] => [
    octets("K_compte de A", A.kCompte),
    ...ajoutees.flatMap((x) => [needle(`nom de ${x.pseudo}`, x.nom), octets(`id de ${x.pseudo}`, x.id)]),
    ...[premiere, ...ajoutees.map((x) => x.p)].flatMap((p) => {
      const v = p.coffre.valeur;
      const de = p.compte.pseudo;
      return [
        octets(`graine de ${de}`, unhex(v.identite!)),
        octets(`secret du QR de ${de}`, unhex(v.qr!)),
        octets(`clé privée de demandes de ${de}`, unhex(v.demandes!.slice(4, 68))),
        octets(`S_conv de ${de}`, unhex(v.conversations![0]!.sConv)),
      ];
    }),
  ];

  beforeAll(async () => {
    srv = await startServer({ comptes: { cle: alea(32) } });
    web = srv.origin.replace("127.0.0.1", "localhost");
    W = (await loadEngine()).wasm;
    const compte = (pseudo: string) => inscrire(net(), W, web, pseudo, { photo: null, appareil: "Tel", passkey: "Cle" });
    A = await compte("AnaRepereQz8");
    D = await compte("DanRepereWk3");
    dan = await page(net(), W, D);
    premiere = await page(net(), W, A);
    // Un compte n'a qu'un jeton « identité » par jour ; il est anonyme : le second vient de D.
    ajoutees.push(await creer("VeloRepereJt5", "NomRepereVeloHx7", 7, await jetonIdentite(A)));
    ajoutees.push(await creer("ProRepereLm2", "NomRepereProBd9", 0, await jetonIdentite(D)));
    const pages = [premiere, ...ajoutees.map((x) => x.p)];
    for (const p of pages) await p.x.envoyerDemande((await p.x.chercher(D.pseudo))!, "Bonjour");
    const l = await dan.x.releverDemandes();
    expect(l.map((d) => d.pseudo).sort()).toEqual(pages.map((p) => p.compte.pseudo).sort());
    for (const d of l) await dan.x.accepter(d);
    for (const p of pages) await vi.waitFor(() => expect(p.coffre.valeur.contacts).toHaveLength(1), { timeout: 30_000 });
    // Le coffre privé du compte porte les identités, comme l'app l'écrit.
    const identites = ajoutees.map(({ id, duree, pseudo, nom, p }) => {
      const { v: _v, salons: _s, recus: _r, rejoints: _j, envois: _e, ...jeu } = JSON.parse(new TextDecoder().decode(priveEnJson(p.coffre.valeur)));
      return { id: hex(id), ...(duree === 0 ? { sorte: "fixe" } : { sorte: "jetable", fin: Date.now() + duree * 86_400_000 }), pseudo, nom, ...jeu };
    });
    await premiere.coffre.ecrire((p) => ({ ...p, inconnus: { ...p.inconnus, identites } }));
    for (const p of [...pages, dan]) p.x.fermer();
  }, 300_000);

  afterAll(async () => {
    await srv?.dispose();
  });

  it("ni nom, ni identifiant du coffre, ni graine, ni S_conv : dossier de données, requêtes, réponses, WebSocket", () => {
    const secrets = jamaisRecus();
    expect(secrets).toHaveLength(17);
    // Témoin : tout est dans le coffre de A, en clair sur l'appareil, et le coffre a été envoyé.
    const clair = Buffer.from(priveEnJson(premiere.coffre.valeur));
    expect(findIn(clair, secrets).sort()).toEqual(secrets.map((n) => n.label).filter((x) => x !== "K_compte de A").sort());
    expect(log.some((r) => r.method === "PUT" && r.url.endsWith("/api/account/vault/private"))).toBe(true);
    expect(scanDir(srv.dataDir, secrets)).toEqual([]);
    for (const r of log) expect(findIn(Buffer.concat([Buffer.from(r.url + JSON.stringify(r.headers) + r.responseHeaders), r.body, r.response]), secrets), r.url).toEqual([]);
    for (const { m } of reseauWs.messages) expect(findIn(Buffer.from(m), secrets)).toEqual([]);
  });

  it("disque : jamais deux identités de A dans la même ligne ; témoin : la première est à côté de h", async () => {
    const vues = new Map<string, Set<string>>();
    for (const l of await lignes()) {
      const p = presentes(l.octets);
      expect(p.length, `${l.table} : ${p}`).toBeLessThanOrEqual(1);
      if (p[0] !== undefined) vues.set(p[0], (vues.get(p[0]) ?? new Set()).add(l.table));
    }
    for (const [n] of identitesDeA()) expect([...vues.get(n)!], n).toEqual(expect.arrayContaining(["annuaire", "boites"]));
    const [ik] = connus(premiere);
    expect((await lignes()).filter((l) => l.octets.includes(A.h) && findIn(l.octets, [ik!]).length === 1).map((l) => l.table)).toContain("annuaire");
  });

  it("disque : aucune suite de 16 octets commune à deux identités de A, format des KeyPackages à part", async () => {
    const toutes = await lignes();
    const suites = (reperes: Needle[], n = 16) => {
      // Lignes qui portent un repère, puis celles (KeyPackages) qui portent l'identifiant de son entrée.
      const siennes = toutes.filter((l) => findIn(l.octets, reperes).length > 0);
      const id = siennes.find((l) => l.table === "annuaire")!.octets.subarray(0, 16);
      const s = new Set<string>();
      for (const l of toutes.filter((x) => siennes.includes(x) || x.octets.includes(id))) for (let i = 0; i + n <= l.octets.length; i++) s.add(l.octets.toString("latin1", i, i + n));
      return s;
    };
    // Format fixe des KeyPackages : chez D aussi, au moins une moitié de la suite.
    const format = suites([octets("h de D", D.h)], 8);
    const fixe = (x: string) => format.has(x.slice(0, 8)) || format.has(x.slice(8));
    const l = identitesDeA().map(([n, r]) => [n, suites(r)] as const);
    for (const [n, s] of l) expect(s.size, n).toBeGreaterThan(20 * 2000); // témoin : ses KeyPackages y sont
    for (const [i, [n, s]] of l.entries()) for (const [m, t] of l.slice(i + 1)) expect([...s].filter((x) => t.has(x) && !fixe(x)).map((x) => Buffer.from(x, "latin1").toString("hex")), `${n} et ${m}`).toEqual([]);
  });

  it("créer une identité ne change aucune ligne du compte : rien ne les compte", () => {
    expect(autourDeA).toHaveLength(2);
    for (const [avant, apres] of autourDeA) {
      expect(avant.length).toBeGreaterThan(3);
      expect(apres).toEqual(avant);
    }
  });

  it("réseau : routes des identités sans session ; jamais deux identités de A dans une requête ni sur une connexion", () => {
    const siennes = log.filter((r) => new URL(r.url).pathname.startsWith("/api/identities"));
    expect(siennes.length).toBeGreaterThanOrEqual(4);
    expect(siennes.filter((r) => r.headers.some(([k]) => k === "x-shh-session" || k === "cookie"))).toEqual([]);
    for (const r of log) expect(presentes(Buffer.concat([Buffer.from(r.url + JSON.stringify(r.headers) + r.responseHeaders), r.body, r.response])).length, r.url).toBeLessThanOrEqual(1);
    const parConnexion = new Map<ConnexionWs, Buffer[]>();
    for (const { m, cx } of reseauWs.messages) parConnexion.set(cx, [...(parConnexion.get(cx) ?? []), Buffer.from(m)]);
    // Seules celles de A créent une boîte (0x05) ; D, lui, est abonné aux trois.
    const deA = [...parConnexion.values()].filter((l) => l.some((m) => m[0] === 0x05)).map((l) => presentes(Buffer.concat(l)));
    for (const p of deA) expect(p.length).toBeLessThanOrEqual(1);
    expect(new Set(deA.flat()).size).toBe(3); // témoin
  });

  it("mémoire du processus serveur : ni nom, ni identifiant du coffre, ni graine, ni S_conv", async () => {
    const res = await scanProcessMemory(srv.pid, jamaisRecus());
    if (!res.ok) {
      if (process.env.CI) throw new Error(`fouille mémoire obligatoire en CI : ${res.why}`);
      console.warn(`[le serveur ne voit rien : identités] fouille mémoire IGNORÉE (hors CI) : ${res.why}`);
      return;
    }
    expect(res.hits).toEqual([]);
    const ctl = await scanProcessMemory(srv.pid, [connus(ajoutees[0]!.p)[0]!]);
    expect(ctl.ok && ctl.hits).toEqual(["ik"]); // témoin
  });

  it("après l'arrêt : dossier de données, stdout et stderr propres", async () => {
    await srv.stop();
    expect(scanDir(srv.dataDir, jamaisRecus())).toEqual([]);
    for (const s of [srv.stdout(), srv.stderr()]) expect([findIn(s, jamaisRecus()), presentes(s)]).toEqual([[], []]);
  });
});
