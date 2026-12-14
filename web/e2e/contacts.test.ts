// Contacts de la messagerie, étape 1, de bout en bout (plan, tâche 9) : vrai binaire Go
// (SHH_COMPTES=1), comptes par passkey simulée (compte-client.ts), bibliothèque
// src/contacts/contacts.ts jouée sous Node comme le site la jouera (aucun écran à l'étape 1).
// L'état de l'appareil (identité d'appareil, conversations, jetons) ne vit qu'en mémoire : chaque
// compte garde sa page (ouvrirContacts) d'un bout à l'autre ; une page neuve est une page rechargée.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEngine, type Wasm } from "../src/engine/load";
import { enteteSession, type Net } from "../src/account/api";
import type { Coffre, CoffrePrive } from "../src/account/vaults";
import { ouvrirContacts, type Contacts } from "../src/contacts/contacts";
import type { Niveau } from "../src/contacts/api";
import { alea, coffrePrive, inscrire, type Compte } from "./compte-client";
import { capturingFetch, type Captured } from "./scan";
import { startServer, type TestServer } from "./server";

const PSEUDO = { a: "AlexaQz", b: "BobetteVw", c: "ChloeKx", d: "DartagnanPy" };
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const texte = (b: Uint8Array) => new TextDecoder().decode(b);
const octets = (s: string) => new TextEncoder().encode(s);

type Page = { compte: Compte; coffre: Coffre<CoffrePrive>; x: Contacts };

describe("contacts de bout en bout", () => {
  let srv: TestServer;
  let n: Net;
  let W: Wasm;
  const log: Captured[] = [];
  const pages: Contacts[] = [];
  let a: Page, b: Page, c: Page, d: Page;

  async function ouvrir(compte: Compte, coffre: Coffre<CoffrePrive>, niveau: Niveau = "trouvable"): Promise<Page> {
    const x = await ouvrirContacts({ net: n, session: enteteSession(compte.session), coffre, pseudo: () => compte.pseudo });
    pages.push(x);
    await x.inscrireAnnuaire(niveau);
    return { compte, coffre, x };
  }

  async function compte(pseudo: string, niveau?: Niveau): Promise<Page> {
    const c = await inscrire(n, W, n.origin, pseudo, { photo: null, appareil: "Appareil", passkey: "Passkey" });
    return ouvrir(c, await coffrePrive(n, W, c), niveau);
  }

  /** Réponses (statut et corps) des requêtes vers `route`, dans l'ordre. */
  const reponses = (route: RegExp) => log.filter((r) => route.test(new URL(r.url).pathname)).map((r) => `${r.status} ${r.response.toString("utf8")}`);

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
    const f = (await a.x.chercher(PSEUDO.b))!;
    await a.x.envoyerDemande(f, "Bonjour, c'est Alexa");
    const [r, ...reste] = await b.x.releverDemandes();
    expect(reste).toEqual([]);
    expect(r).toMatchObject({ sorte: "nouvelle", pseudo: PSEUDO.a, message: "Bonjour, c'est Alexa", qr: false });
    await b.x.accepter(r!);
    expect(b.coffre.valeur.contacts).toEqual([{ ik: hex(r!.ik), pseudo: PSEUDO.a, verifie: false, depuis: Math.floor(Date.now() / 86_400_000) }]);
    expect(await b.x.releverDemandes()).toEqual([]);
    expect(texte(a.x.recevoir(f.ik, b.x.envoyer(r!.ik, octets("bonjour Alexa"))))).toBe("bonjour Alexa");
    expect(texte(b.x.recevoir(r!.ik, a.x.envoyer(f.ik, octets("bonjour Bobette"))))).toBe("bonjour Bobette");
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
    const a2 = await ouvrir(a.compte, a.coffre);
    await a2.x.envoyerDemande((await a2.x.chercher(PSEUDO.c))!, "Seconde");
    const [r2, ...reste] = await c.x.releverDemandes();
    expect(reste).toEqual([]);
    expect(r2).toMatchObject({ sorte: "seconde", pseudo: PSEUDO.a, message: "Seconde" });
    await c.x.bloquer(r2!);
    expect(c.coffre.valeur).toMatchObject({ bloques: [hex(r1!.ik)], refuses: [] });
    const a3 = await ouvrir(a.compte, a.coffre);
    await a3.x.envoyerDemande((await a3.x.chercher(PSEUDO.c))!, "Troisième");
    expect(await c.x.releverDemandes()).toEqual([]);
    // Jetée sans réponse et effacée de la boîte : le relevé suivant du serveur est vide.
    expect(await c.x.releverDemandes()).toEqual([]);
    expect(reponses(/^\/api\/requests\/[^/]+\/read$/).at(-1)).toBe('200 {"demandes":[]}');
    expect(c.coffre.valeur.contacts ?? []).toEqual([]);
  });

  it("D « introuvable » : la recherche répond comme pour un pseudo absent ; son QR mène à une demande reçue, preuve du QR valide", async () => {
    expect(await a.x.chercher(PSEUDO.d)).toBeNull();
    expect(await a.x.chercher("PersonneZq")).toBeNull();
    const [introuvable, absent] = reponses(/^\/api\/directory\/search$/).slice(-2);
    expect(introuvable).toBe('200 {"trouve":false}');
    expect(absent).toBe(introuvable);
    const qr = d.x.monQr();
    expect(qr).toMatch(/^shg1:/);
    const f = (await a.x.chercherQr(qr))!;
    await a.x.envoyerDemande(f, "");
    const [r] = await d.x.releverDemandes();
    expect(r).toMatchObject({ sorte: "nouvelle", pseudo: PSEUDO.a, qr: true });
    const secret = d.coffre.valeur.qr;
    await d.x.accepter(r!);
    expect(d.coffre.valeur.contacts).toMatchObject([{ ik: hex(r!.ik), pseudo: PSEUDO.a, verifie: true }]);
    expect(d.coffre.valeur.qr).not.toBe(secret);
    expect(texte(d.x.recevoir(r!.ik, a.x.envoyer(f.ik, octets("salut Dartagnan"))))).toBe("salut Dartagnan");
  });
});
