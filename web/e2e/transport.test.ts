// Transport de la messagerie de bout en bout (étape 2, plan du transport, tâche 11) : vrai binaire Go
// (SHH_COMPTES=1), comptes par passkey simulée, bibliothèque des contacts et des conversations
// jouée sous Node comme le site la jouera (aucun écran encore), WebSocket des boîtes vu et
// intercepté comme par les outils d'un navigateur (compte-client.ts, `reseauWs`). Une page tuée est
// fermée d'un coup : rien de plus ne part ; rouverte sur le même appareil, elle relit l'état gardé.
// L'heure de l'appareil (Date.now) est avancée d'une heure pour faire venir la mise à jour horaire ;
// le serveur garde la sienne. Coupures (a) et (d) : conversations.test.ts (décision 29) ; absence de
// plus de 7 jours : TestTrouApresPurge (Go, horloge injectée) et retour_apres_trou (TS), aucune
// horloge réglable dans le binaire servi.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { b64u, utf8 } from "../src/engine/pure";
import { loadEngine, type Wasm } from "../src/engine/load";
import type { Net } from "../src/account/api";
import { chargerMoteurContacts } from "../src/contacts/moteur";
import type { ConvGardee } from "../src/messagerie/etat";
import type { MessageAppel } from "../src/salon/appel";
import { alea, coffrePrive, hex, inscrire, page, reseauWs, type Appareil, type Compte, type Page } from "./compte-client";
import { capturingFetch, type Captured } from "./scan";
import { startServer, type TestServer } from "./server";

const PSEUDO = { a: "AnaisTrq", b: "BastienWv", c: "CelianeKx", d: "DelphineKq" };
const VECTEUR = JSON.parse(readFileSync(new URL("../../engine/vectors/retrogradation-v1.json", import.meta.url), "utf8")) as { graine_b: string; ik_b: string; key_package: string; erreur: string };
const HEURE = 3_600_000;
const T = { timeout: 30_000, interval: 100 };
const DEPOSER = 0x02, ACCUSE = 0x82;
const M = await chargerMoteurContacts();
const egal = (x: Uint8Array, y: Uint8Array) => x.length === y.length && x.every((v, i) => v === y[i]);
const serie = (de: string, n: number) => Array.from({ length: n }, (_, i) => `${de} ${i + 1}`);

describe("transport de la messagerie de bout en bout", () => {
  let srv: TestServer;
  let secrets: string;
  let n: Net;
  let W: Wasm;
  const log: Captured[] = [];
  const pages: Page[] = [];
  /** Réponse servie à la place de celle du serveur (interception réseau, comme page.route). */
  let intercepter: ((chemin: string, corps: string, r: Response) => Promise<Response>) | null = null;
  let a: Page, b: Page;
  let ikA: Uint8Array, ikB: Uint8Array;
  /** Avance de l'horloge de l'appareil. */
  let decalage = 0;

  async function ouvrir(compte: Compte, coffre?: Page["coffre"], appareil?: Appareil): Promise<Page> {
    const p = await page(n, W, compte, "trouvable", coffre, appareil);
    pages.push(p);
    return p;
  }
  /** Page fermée d'un coup (onglet tué) : plus rien ne part. */
  function tuer(p: Page) {
    p.x.fermer();
    p.etat.fermer();
  }
  /** Même appareil, page rouverte (verrou de l'ancienne rendu) : elle relit l'état gardé. */
  async function rouvrir(p: Page): Promise<Page> {
    await new Promise((r) => setTimeout(r, 0));
    return ouvrir(p.compte, p.coffre, p.appareil);
  }

  /** Conversation acceptée de `p` avec `ik`, telle qu'elle est gardée. */
  function gardee(p: Page, ik: Uint8Array): ConvGardee {
    const g = [...p.etat.conversations.values()].find((x) => x.accepte && egal(x.ikAutre, ik));
    if (g === undefined) throw new Error("conversation absente");
    return g;
  }
  function epoque(p: Page, ik: Uint8Array): number {
    const c = M.importerConversation(gardee(p, ik).mls);
    try {
      return c.epoque();
    } finally {
      c.free();
    }
  }
  /** A et B à la même époque, `min` au moins, rien en attente d'envoi ni de retour. */
  async function calme(min = 0): Promise<number> {
    await vi.waitFor(() => {
      expect(epoque(a, ikB)).toBeGreaterThanOrEqual(min);
      expect(epoque(a, ikB)).toBe(epoque(b, ikA));
      expect([gardee(a, ikB).envois, gardee(b, ikA).envois]).toEqual([[], []]);
      expect([gardee(a, ikB).retenus, gardee(b, ikA).retenus]).toEqual([null, null]);
    }, T);
    return epoque(a, ikB);
  }
  const ecrire = async (p: Page, ik: Uint8Array, textes: string[]) => {
    for (const t of textes) await p.x.messagerie().ecrire(ik, utf8(t), 5);
  };
  let tour = 0;
  /** Un message dans chaque sens, reçu une fois de l'autre côté. */
  async function parler() {
    const x = `de A, tour ${++tour}`;
    const y = `de B, tour ${tour}`;
    const [ra, rb] = [a.recus.length, b.recus.length];
    await ecrire(a, ikB, [x]);
    await ecrire(b, ikA, [y]);
    await vi.waitFor(() => {
      expect(b.recus.slice(rb)).toEqual([x]);
      expect(a.recus.slice(ra)).toEqual([y]);
    }, T);
  }
  /** Commits (dépôts de plusieurs trames, comptés par identifiant de dépôt) envoyés depuis `i` par les connexions qui lisent avec `lecture`. */
  const commits = (i: number, lecture: Uint8Array) =>
    new Set(
      reseauWs.messages
        .slice(i)
        .filter((x) => x.envoye && x.m[0] === DEPOSER && x.m[49]! >= 2 && x.cx.lectures.includes(hex(lecture)))
        .map((x) => hex(x.m.subarray(1, 17))),
    ).size;

  beforeAll(async () => {
    secrets = mkdtempSync(join(tmpdir(), "shh-e2e-turn-"));
    const turn = join(secrets, "turn");
    writeFileSync(turn, hex(alea(32)));
    chmodSync(turn, 0o400);
    srv = await startServer({ comptes: { cle: alea(32) }, env: { SHH_TURN_URLS: "turn:relais.example:3478?transport=udp", SHH_TURN_SECRET_FILE: turn } });
    const capture = capturingFetch(log);
    n = {
      origin: srv.origin.replace("127.0.0.1", "localhost"),
      fetch: async (u, i) => {
        const r = await capture(u, i);
        const chemin = new URL(typeof u === "string" ? u : u instanceof URL ? u.href : u.url).pathname;
        return intercepter ? intercepter(chemin, typeof i?.body === "string" ? i.body : "", r) : r;
      },
    };
    W = (await loadEngine()).wasm;
    const vrai = Date.now.bind(Date);
    vi.spyOn(Date, "now").mockImplementation(() => vrai() + decalage);
    const nouveau = async (pseudo: string) => inscrire(n, W, n.origin, pseudo, { photo: null, appareil: "Appareil", passkey: "Passkey" });
    a = await ouvrir(await nouveau(PSEUDO.a));
    b = await ouvrir(await nouveau(PSEUDO.b));
  }, 300_000);

  afterAll(async () => {
    for (const p of pages) tuer(p);
    vi.restoreAllMocks();
    await srv?.dispose();
    rmSync(secrets, { recursive: true, force: true });
  });

  it("demande, acceptation par la boîte, A a B dans ses contacts ; 20 messages dans chaque sens ; une mise à jour croisée ; tout reçu une fois, dans l'ordre", async () => {
    const f = (await a.x.chercher(PSEUDO.b))!;
    await a.x.envoyerDemande(f, "Bonjour");
    const [r] = await b.x.releverDemandes();
    await b.x.accepter(r!);
    [ikA, ikB] = [r!.ik, f.ik];
    await vi.waitFor(() => expect(a.coffre.valeur.contacts).toMatchObject([{ ik: hex(ikB), pseudo: PSEUDO.b, verifie: false }]), T);
    // B s'est mis à jour juste après son profil (décision 18).
    expect(await calme()).toBe(2);
    const deA = serie("de A", 20);
    const deB = serie("de B", 20);
    await Promise.all([ecrire(a, ikB, deA), ecrire(b, ikA, deB)]);
    await vi.waitFor(() => {
      expect(b.recus).toEqual(deA);
      expect(a.recus).toEqual(deB);
    }, T);
    // Une heure plus tard, les deux pages rouvertes ensemble font chacune leur Commit horaire à la
    // même époque : l'un gagne, l'autre est abandonné (avant ou après son dépôt) puis refait ; deux
    // époques de plus, et un Commit au moins déposé de chaque côté.
    const ep = await calme();
    const i = reseauWs.messages.length;
    decalage += HEURE + 60_000;
    tuer(a);
    tuer(b);
    [a, b] = await Promise.all([rouvrir(a), rouvrir(b)]);
    expect(await calme(ep + 2)).toBe(ep + 2);
    expect(commits(i, gardee(a, ikB).lecture)).toBeGreaterThanOrEqual(1);
    expect(commits(i, gardee(b, ikA).lecture)).toBeGreaterThanOrEqual(1);
    await parler();
  });

  for (const [nom, sens, type] of [
    ["(b) après l'écriture d'état, avant le dépôt de son Commit (0x02 retenu)", true, DEPOSER],
    ["(c) après le dépôt de son Commit, avant l'accusé (0x82 retenu)", false, ACCUSE],
  ] as const)
    it(`coupure ${nom} : page de A tuée, rouverte ; même époque que B, messages suivants lisibles des deux côtés`, async () => {
      await parler();
      const avant = await calme();
      const lecture = hex(gardee(a, ikB).lecture);
      const pris = new Promise<Uint8Array>((ok) => {
        reseauWs.retenir = (x) => {
          if (x.envoye !== sens || x.m[0] !== type || !x.cx.lectures.includes(lecture)) return false;
          ok(x.m);
          return true;
        };
      });
      // Une heure plus tard, A rouverte fait son Commit horaire ; la page est tuée au point voulu.
      decalage += HEURE + 60_000;
      tuer(a);
      a = await rouvrir(a);
      const m = await pris;
      tuer(a);
      reseauWs.retenir = null;
      // Le message retenu est le dépôt du Commit (plusieurs trames), ou son accusé (même identifiant).
      const id = hex(m.subarray(1, 17));
      expect(reseauWs.messages.some((x) => x.envoye && x.m[0] === DEPOSER && x.m[49]! >= 2 && hex(x.m.subarray(1, 17)) === id)).toBe(true);
      a = await rouvrir(a);
      await calme(avant + 1);
      await parler();
      await parler();
    });

  it("appel à deux : message d'appel reçu en direct, jamais rangé ; identifiants du relais demandés sur la boîte", async () => {
    await calme();
    const rang = [gardee(a, ikB).curseur, gardee(b, ikA).curseur];
    const m = { k: "appel_present", appel: alea(16), video: true } as MessageAppel;
    await vi.waitFor(() => expect(a.x.messagerie().signalerAppel(ikB, m)).toBe(true), T);
    await vi.waitFor(() => expect(b.appels).toHaveLength(1), T);
    expect(b.appels[0]).toMatchObject({ k: "appel_present", video: true });
    const [ra, rb] = await Promise.all([a.x.messagerie().relais(ikB), b.x.messagerie().relais(ikA)]);
    for (const r of [ra, rb]) expect(r).toMatchObject({ urls: ["turn:relais.example:3478?transport=udp"], ttlS: 14_400 });
    expect(ra.username).not.toBe(rb.username);
    await calme();
    expect([gardee(a, ikB).curseur, gardee(b, ikA).curseur]).toEqual(rang);
    await parler();
  });

  it("B hors ligne pendant 15 messages de A, puis revient : tout arrive, une fois, dans l'ordre", async () => {
    await calme();
    tuer(b);
    const quinze = serie("hors ligne", 15);
    await ecrire(a, ikB, quinze);
    await vi.waitFor(() => expect(gardee(a, ikB).envois).toEqual([]), T);
    b = await rouvrir(b);
    await vi.waitFor(() => expect(b.recus).toEqual(quinze), T);
    await parler();
  });

  it("rétrogradation : l'annuaire (réponse interceptée) sert pour D le KeyPackage 0x0001 du vecteur ; C refuse (suite_refusee), aucune boîte créée, rien déposé", async () => {
    const c = await ouvrir(await inscrire(n, W, n.origin, PSEUDO.c, { photo: null, appareil: "Appareil", passkey: "Passkey" }));
    // D a la clé d'identité du vecteur (graine_b) : le KeyPackage servi porte son certificat.
    const compteD = await inscrire(n, W, n.origin, PSEUDO.d, { photo: null, appareil: "Appareil", passkey: "Passkey" });
    const coffreD = await coffrePrive(n, W, compteD);
    await coffreD.ecrire((p) => ({ ...p, identite: VECTEUR.graine_b, boite: hex(alea(32)), qr: hex(alea(16)) }));
    await ouvrir(compteD, coffreD);
    intercepter = async (chemin, _, r) => {
      // Seule clé par boîte de l'essai : celle de D, prise à l'envoi.
      if (!/^\/api\/requests\/[^/]+\/key$/.test(chemin)) return r;
      const o = JSON.parse(await r.text()) as Record<string, unknown>;
      o.kp = b64u(new Uint8Array(Buffer.from(VECTEUR.key_package, "hex")));
      const h = new Headers(r.headers);
      h.delete("content-length");
      return new Response(JSON.stringify(o), { status: r.status, headers: h });
    };
    const debut = log.length;
    try {
      const f = (await c.x.chercher(PSEUDO.d))!;
      expect(hex(f.ik)).toBe(VECTEUR.ik_b);
      await expect(c.x.envoyerDemande(f, "Bonjour")).rejects.toThrow(VECTEUR.erreur);
    } finally {
      intercepter = null;
    }
    const apres = log.slice(debut);
    const routes = apres.map((r) => `${r.method} ${new URL(r.url).pathname}`);
    expect(routes).toContain("POST /api/directory/search");
    expect(routes.filter((x) => /\/api\/requests\/[^/]+\/key$/.test(x))).toHaveLength(1);
    expect(routes.filter((x) => /\/api\/boxes|\/api\/requests\/[^/]+$/.test(x))).toEqual([]);
    expect(c.coffre.valeur.conversations ?? []).toEqual([]);
    expect([...c.etat.conversations.values()]).toEqual([]);
  });
});
