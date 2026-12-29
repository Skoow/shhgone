// Contacts de la messagerie de bout en bout (étape 1, plan, tâche 9 ; conversations sur les boîtes,
// étape 2, tâche 10) : vrai binaire Go (SHH_COMPTES=1), comptes par passkey simulée
// (compte-client.ts), bibliothèque src/contacts/contacts.ts jouée sous Node comme le site la jouera
// (aucun écran encore), messages par les boîtes (WebSocket du serveur). L'état de l'appareil est
// propre à chaque page : une page neuve est un autre appareil du même compte.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { utf8 } from "../src/engine/pure";
import { loadEngine, type Wasm } from "../src/engine/load";
import type { Net } from "../src/account/api";
import type { Contacts } from "../src/contacts/contacts";
import type { Niveau } from "../src/contacts/api";
import { alea, hex, inscrire, page, type Compte, type Page } from "./compte-client";
import { capturingFetch, type Captured } from "./scan";
import { startServer, type TestServer } from "./server";

const PSEUDO = { a: "AlexaQz", b: "BobetteVw", c: "ChloeKx", d: "DartagnanPy" };
/** `x` écrit `texte` à `ik` ; `y` le reçoit. */
async function dire(x: Page, ik: Uint8Array, y: Page, texte: string) {
  await vi.waitFor(async () => expect(await x.x.messagerie().ecrire(ik, utf8(texte), 5)).toBeTruthy(), { timeout: 10_000 });
  await vi.waitFor(() => expect(y.recus).toContain(texte), { timeout: 10_000 });
}

describe("contacts de bout en bout", () => {
  let srv: TestServer;
  let n: Net;
  let W: Wasm;
  const log: Captured[] = [];
  const pages: Contacts[] = [];
  let a: Page, b: Page, c: Page, d: Page;

  /** Page ouverte (`p` : page précédente du même compte, rechargée), fermée à la fin. */
  async function ouvrir(compte: Compte, niveau?: Niveau, p?: Page): Promise<Page> {
    const x = await page(n, W, compte, niveau, p?.coffre);
    pages.push(x.x);
    return x;
  }

  const compte = async (pseudo: string, niveau?: Niveau) => ouvrir(await inscrire(n, W, n.origin, pseudo, { photo: null, appareil: "Appareil", passkey: "Passkey" }), niveau);

  /** Requêtes vers `route`, dans l'ordre. */
  const requetes = (route: RegExp) => log.filter((r) => route.test(new URL(r.url).pathname));
  const LECTURE = /^\/api\/requests\/[^/]+\/read$/;
  /** Jour du serveur (en-tête `Date`) d'une réponse. */
  const jour = (r: Captured) => Math.floor(Date.parse(/^date: (.+)$/m.exec(r.responseHeaders)![1]!) / 86_400_000);

  beforeAll(async () => {
    srv = await startServer({ comptes: { cle: alea(32) } });
    // Origine localhost : rp.id des passkeys et émetteur des jetons (hôte de SHH_ORIGIN).
    n = { origin: srv.origin.replace("127.0.0.1", "localhost"), fetch: capturingFetch(log) };
    W = (await loadEngine()).wasm;
    a = await compte(PSEUDO.a);
    b = await compte(PSEUDO.b);
    c = await compte(PSEUDO.c);
    d = await compte(PSEUDO.d, "introuvable");
  }, 300_000);

  afterAll(async () => {
    for (const x of pages) x.fermer();
    await srv?.dispose();
  });

  it("A trouve B par pseudo (suggestions en tapant) et lui écrit ; B accepte ; messages dans les deux sens ; même code de sécurité", async () => {
    const [x, y] = await Promise.all([a.x.suggerer("Bob"), a.x.suggerer("Bobe")]);
    expect(x).toBeNull();
    expect(y).toEqual([PSEUDO.b]);
    expect(requetes(/^\/api\/directory\/suggest$/)).toHaveLength(1);
    const f = (await a.x.chercher(PSEUDO.b))!;
    await a.x.envoyerDemande(f, "Bonjour, c'est Alexa");
    const [r, ...reste] = await b.x.releverDemandes();
    expect(reste).toEqual([]);
    expect(r).toMatchObject({ sorte: "nouvelle", pseudo: PSEUDO.a, message: "Bonjour, c'est Alexa", qr: false });
    const depuis = jour(requetes(LECTURE).at(-1)!);
    await b.x.accepter(r!);
    expect(b.coffre.valeur.contacts).toEqual([{ ik: hex(r!.ik), pseudo: PSEUDO.a, verifie: false, depuis }]);
    expect(await b.x.releverDemandes()).toEqual([]);
    await dire(b, r!.ik, a, "bonjour Alexa");
    // A écrit une fois le profil de B reçu : contact au coffre, conversation acceptée.
    await dire(a, f.ik, b, "bonjour Bobette");
    expect(a.coffre.valeur.contacts).toMatchObject([{ ik: hex(f.ik), pseudo: PSEUDO.b, verifie: false }]);
    expect(a.x.codeSecurite(f.ik)).toMatch(/^\d{60}$/);
    expect(a.x.codeSecurite(f.ik)).toBe(b.x.codeSecurite(r!.ik));
  });

  it("C refuse, A redemande d'une page neuve : « seconde » ; C bloque, A redemande : rien n'arrive", async () => {
    await a.x.envoyerDemande((await a.x.chercher(PSEUDO.c))!, "Première");
    const [r1] = await c.x.releverDemandes();
    expect(r1).toMatchObject({ sorte: "nouvelle", message: "Première" });
    await c.x.refuser(r1!);
    expect(c.coffre.valeur.refuses).toEqual([hex(r1!.ik)]);
    // L'expéditeur ne sait rien du refus : sa demande reste en cours dans cette page.
    await expect(a.x.envoyerDemande((await a.x.chercher(PSEUDO.c))!, "Encore")).rejects.toThrow("deja_demande");
    const a2 = await ouvrir(a.compte, "trouvable", a);
    await a2.x.envoyerDemande((await a2.x.chercher(PSEUDO.c))!, "Seconde");
    const [r2, ...reste] = await c.x.releverDemandes();
    expect(reste).toEqual([]);
    expect(r2).toMatchObject({ sorte: "seconde", pseudo: PSEUDO.a, message: "Seconde" });
    await c.x.bloquer(r2!);
    expect(c.coffre.valeur).toMatchObject({ bloques: [hex(r1!.ik)], refuses: [] });
    const a3 = await ouvrir(a.compte, "trouvable", a);
    await a3.x.envoyerDemande((await a3.x.chercher(PSEUDO.c))!, "Troisième");
    expect(await c.x.releverDemandes()).toEqual([]);
    // Déposée, jetée sans réponse et effacée de la boîte : le relevé suivant du serveur est vide.
    expect(await c.x.releverDemandes()).toEqual([]);
    const [avant, apres] = requetes(LECTURE).slice(-2).map((r) => JSON.parse(r.response.toString("utf8")).demandes as unknown[]);
    expect(avant).toHaveLength(1);
    expect(apres).toEqual([]);
    expect(c.coffre.valeur.contacts ?? []).toEqual([]);
    // a2 puis a3 sont d'autres appareils de A : chacun reprend la conversation avec B par le point,
    // le précédent s'arrête (« autre_appareil »). La suite se fait sur le dernier ouvert.
    await vi.waitFor(() => expect([a.x.messagerie().statut(), a2.x.messagerie().statut()]).toEqual(["autre_appareil", "autre_appareil"]), { timeout: 30_000 });
    a = a3;
  });

  it("D « introuvable » : la recherche répond comme pour un pseudo absent ; son QR mène à une demande reçue, preuve du QR valide", async () => {
    expect(await a.x.chercher(PSEUDO.d)).toBeNull();
    expect(await a.x.chercher("PersonneZq")).toBeNull();
    const [introuvable, absent] = requetes(/^\/api\/directory\/search$/)
      .slice(-2)
      .map((r) => `${r.status} ${r.response.toString("utf8")}`);
    expect(introuvable).toBe('200 {"trouve":false}');
    expect(absent).toBe(introuvable);
    const qr = await d.x.afficherQr();
    expect(qr).toMatch(/^shg1:/);
    const f = (await a.x.chercherQr(qr))!;
    await a.x.envoyerDemande(f, "");
    const secret = d.coffre.valeur.qr;
    const [r] = await d.x.releverDemandes();
    expect(r).toMatchObject({ sorte: "nouvelle", pseudo: PSEUDO.a, qr: true });
    expect(d.coffre.valeur.qr).not.toBe(secret);
    await d.x.accepter(r!);
    expect(d.coffre.valeur.contacts).toMatchObject([{ ik: hex(r!.ik), pseudo: PSEUDO.a, verifie: true }]);
    await dire(a, f.ik, d, "salut Dartagnan");
    // Le QR ne porte pas de pseudo, et celui du profil de D (déclaré) n'est pas gardé.
    expect(a.coffre.valeur.contacts).toContainEqual(expect.objectContaining({ ik: hex(f.ik), pseudo: "", verifie: true }));
  });
});
