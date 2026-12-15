// Flux des contacts contre un faux serveur (mêmes routes et formes que handlers_annuaire.go) :
// annuaire signé par une clé Ed25519 de test, jetons signés en aveugle avec la clé RSA des
// vecteurs privacypass.json, coffres privés en mémoire (relus par priveEnJson à chaque écriture).
// Un journal commun range les écritures de coffre et les requêtes, dans l'ordre.
import { constants, createHash, createPrivateKey, generateKeyPairSync, privateDecrypt, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { b64u, unb64u } from "../engine/pure";
import { enteteSession } from "../account/api";
import { priveEnJson, priveVide, type Coffre, type CoffrePrive } from "../account/vaults";
import { ouvrirEtat, type Etat } from "../messagerie/etat";
import { fauxVerrous } from "../messagerie/faux-verrous.test-helper";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { ouvrirContacts, type Contacts } from "./contacts";

type Bytes = Uint8Array<ArrayBuffer>;
type Obj = Record<string, unknown>;
const PP = JSON.parse(readFileSync(new URL("../../../engine/vectors/privacypass.json", import.meta.url), "utf8"));
const RSA = createPrivateKey({ key: Buffer.from(PP.sk_pkcs8_hex, "hex"), format: "der", type: "pkcs8" });
const SPKI = new Uint8Array(Buffer.from(PP.spki_hex, "hex"));
/** Heure du serveur, loin de l'horloge de l'appareil (point d'attention 5). */
const MAINTENANT = Date.UTC(2031, 2, 1, 23, 59);
const JOUR = Math.floor(MAINTENANT / 86_400_000);
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const cat = (...p: (Uint8Array | string)[]) => new Uint8Array(Buffer.concat(p.map((x) => (typeof x === "string" ? Buffer.from(x) : x))));
const be32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const jsonDe = (b: unknown) => JSON.parse(b as string) as Obj;

type Fiche = { pseudo: string; ik: string; cle: string; cert: string; boite: string; niveau: string; code?: string; kps: string[]; dernier: number };

class FauxServeur {
  readonly journal: string[] = [];
  readonly sessionsVues: string[] = [];
  readonly corps: string[] = [];
  readonly comptes = new Map<string, string>();
  readonly annuaire = new Map<string, Fiche>();
  readonly depots = new Map<string, { n: number; blob: string; jour: number }[]>();
  readonly depenses = new Set<string>();
  /** Fiche rendue par la route du QR à la place de celle de la boîte (serveur menteur). */
  substitut: string | null = null;
  sigFausse = false;
  /** Publication des KeyPackages en panne (503). */
  kpsEnPanne = false;
  /** Heure du serveur (en-tête `Date`, jour des entrées signées). */
  maintenant = MAINTENANT;
  private n = 1;
  private readonly ed = generateKeyPairSync("ed25519");
  readonly net = { origin: `https://${PP.issuer_name}`, fetch: ((u: string, i: RequestInit) => this.repondre(u, i)) as unknown as typeof fetch };

  private signer(...p: (Uint8Array | string)[]): Uint8Array {
    return new Uint8Array(sign(null, cat(...p), this.ed.privateKey));
  }

  ouvrir(pseudo: string): ReturnType<typeof enteteSession> {
    this.comptes.set(`s-${pseudo}`, pseudo);
    return enteteSession(`s-${pseudo}`);
  }

  ficheDe(pseudo: string): Fiche {
    return this.annuaire.get(pseudo.toLowerCase())!;
  }

  /** Copie d'un dépôt sous un autre numéro (rejeu par le serveur). */
  copier(boite: string): void {
    const l = this.depots.get(boite)!;
    l.push({ ...l[l.length - 1]!, n: this.n++ });
  }

  private jeton(j: unknown): boolean {
    if (typeof j !== "string" || j === "" || this.depenses.has(j)) return false;
    this.depenses.add(j);
    return true;
  }

  private kp(f: Fiche): string {
    const i = f.kps.findIndex((_, k) => k !== f.dernier);
    if (i < 0) return f.kps[f.dernier]!;
    const [kp] = f.kps.splice(i, 1);
    if (i < f.dernier) f.dernier--;
    return kp!;
  }

  private fiche(f: Fiche | undefined): Obj {
    return f === undefined ? { trouve: false } : { trouve: true, ik: f.ik, cle_demandes: f.cle, cert_cle: f.cert, boite: f.boite, kp: this.kp(f) };
  }

  private async repondre(url: string, init: RequestInit): Promise<Response> {
    const route = url.slice(this.net.origin.length + "/api/".length);
    const h = init.headers as Record<string, string>;
    const session = this.comptes.get(h["X-Shh-Session"] ?? "");
    if (h["X-Shh-Session"] !== undefined) this.sessionsVues.push(route);
    this.journal.push(`${init.method} ${route.replace(/^requests\/[^/]+/, "requests/B")}`);
    if (typeof init.body === "string") this.corps.push(init.body);
    const ok = (o: Obj) => new Response(JSON.stringify(o), { status: 200, headers: { Date: new Date(this.maintenant).toUTCString() } });
    const non = (status: number, error: string) => new Response(JSON.stringify({ error }), { status });
    const b = typeof init.body === "string" ? jsonDe(init.body) : {};
    const enSession = ["directory/entry", "directory/keypackages", "directory/tokens"].includes(route);
    if (enSession && session === undefined) return non(401, "session");
    // JWK `x` : la clé publique brute (32 octets) en base64url sans bourrage.
    if (route === "directory/key") return ok({ cle: this.ed.publicKey.export({ format: "jwk" }).x });
    if (route === "directory/entry") {
      const ik = unb64u(b.ik as string);
      const p = Buffer.from(b.pseudo as string);
      const corps = cat(new Uint8Array([p.length]), p, ik, be32(Math.floor(this.maintenant / 86_400_000)));
      const sBoite = unb64u(b.s_boite as string);
      const boite = new Uint8Array(createHash("sha256").update(cat("shhgone/v1/boite-demandes", sBoite)).digest()).slice(0, 16);
      // Les KeyPackages restent, sauf si l'ik change (annuaire/base.go, ecrireTx).
      const avant = this.annuaire.get(session!.toLowerCase());
      const kps = avant !== undefined && avant.ik === b.ik ? { kps: avant.kps, dernier: avant.dernier } : { kps: [], dernier: 0 };
      this.annuaire.set(session!.toLowerCase(), { pseudo: session!, ik: b.ik as string, cle: b.cle_demandes as string, cert: b.cert_cle as string, boite: b64u(boite), niveau: b.niveau as string, code: b.code as string | undefined, ...kps });
      this.depots.set(b64u(boite), this.depots.get(b64u(boite)) ?? []);
      return ok({ entree: b64u(cat(corps, this.signer("shhgone/v1/annuaire", corps))) });
    }
    if (route === "directory/keypackages") {
      if (this.kpsEnPanne) return non(503, "indisponible");
      const f = this.ficheDe(session!);
      f.kps = b.kps as string[];
      f.dernier = b.dernier_recours as number;
      return ok({});
    }
    if (route === "directory/token-keys") {
      const cles = [];
      for (let j = JOUR; j <= JOUR + 7; j++)
        for (const [sorte, o] of [
          ["recherche", 1],
          ["demande", 2],
        ] as const) {
          const sig = this.signer("shhgone/v1/cle-jetons", new Uint8Array([o]), be32(j), SPKI);
          if (this.sigFausse) sig[0]! ^= 1;
          cles.push({ jour: new Date(j * 86_400_000).toISOString().slice(0, 10), sorte, spki: b64u(SPKI), sig: b64u(sig as Bytes) });
        }
      return ok({ v: 1, emetteur: PP.issuer_name, cles });
    }
    if (route === "directory/tokens") {
      const signer = (l: unknown) => (l as string[]).map((r) => b64u(new Uint8Array(privateDecrypt({ key: RSA, padding: constants.RSA_NO_PADDING }, unb64u(r).slice(3)))));
      return ok({ recherche: signer(b.recherche), demande: signer(b.demande) });
    }
    if (route === "directory/search") {
      if (!this.jeton(b.jeton)) return non(403, "jeton");
      const f = this.annuaire.get((b.pseudo as string).toLowerCase());
      const trouve = f !== undefined && (f.niveau === "trouvable" ? b.code === undefined : f.niveau === "code" && b.code === f.code);
      return ok(this.fiche(trouve ? f : undefined));
    }
    if (route === "directory/suggest") {
      if (!this.jeton(b.jeton)) return non(403, "jeton");
      return ok({ pseudos: [...this.annuaire.values()].filter((f) => f.niveau === "trouvable" && f.pseudo.toLowerCase().startsWith(b.debut as string)).map((f) => f.pseudo) });
    }
    const m = /^requests\/([^/]+)(?:\/(key|read|ack))?$/.exec(route)!;
    const boite = m[1]!;
    const f = [...this.annuaire.values()].find((x) => x.boite === boite);
    if (m[2] === "key") {
      if (!this.jeton(b.jeton)) return non(403, "jeton");
      return ok(this.fiche(this.substitut !== null ? this.ficheDe(this.substitut) : f));
    }
    if (m[2] === undefined) {
      if (!this.jeton(/^PrivateToken token=(.+)$/.exec(h.Authorization ?? "")?.[1])) return non(403, "jeton");
      const blob = new Uint8Array(init.body as Uint8Array);
      expect(blob.length).toBe(16_384);
      this.depots.get(boite)?.push({ n: this.n++, blob: b64u(blob), jour: Math.floor(this.maintenant / 86_400_000) });
      return ok({});
    }
    const sBoite = unb64u(b.s_boite as string);
    if (b64u(new Uint8Array(createHash("sha256").update(cat("shhgone/v1/boite-demandes", sBoite)).digest()).slice(0, 16)) !== boite) return non(403, "preuve");
    const l = this.depots.get(boite)!;
    if (m[2] === "read") return ok({ demandes: l.map((x) => ({ n: x.n, demande: x.blob, jour: x.jour })) });
    this.depots.set(
      boite,
      l.filter((x) => !(b.n as number[]).includes(x.n)),
    );
    return ok({});
  }
}

function fauxCoffre(journal: string[]): Coffre<CoffrePrive> & { plein: boolean } {
  let valeur = priveVide();
  let gen = 0;
  return {
    plein: false,
    get valeur() {
      return valeur;
    },
    get gen() {
      return gen;
    },
    async relire() {
      return valeur;
    },
    async ecrire(patch) {
      if (this.plein) throw new Error("coffre_trop_grand");
      const v = patch(valeur);
      priveEnJson(v);
      valeur = v;
      gen++;
      journal.push("coffre");
      return v;
    },
  };
}

/** Un autre onglet : sa propre copie du coffre, mise à jour seulement par ses écritures et relectures. */
function onglet(base: Coffre<CoffrePrive>): Coffre<CoffrePrive> {
  let valeur = base.valeur;
  return {
    get valeur() {
      return valeur;
    },
    get gen() {
      return base.gen;
    },
    async relire() {
      return (valeur = await base.relire());
    },
    async ecrire(patch) {
      return (valeur = await base.ecrire(() => patch(valeur)));
    },
  };
}

/** Appareil : sa base du compte et ses verrous. */
type Appareil = { idb: ReturnType<typeof fakeIndexedDB>; verrous: LockManager };
type Compte = { c: Contacts; coffre: ReturnType<typeof fauxCoffre>; ik: () => Uint8Array; appareil: Appareil; etat: Etat };

const H = new Uint8Array(16).fill(7);
const nouvelAppareil = (): Appareil => ({ idb: fakeIndexedDB(), verrous: fauxVerrous() });

/** État de la messagerie de l'appareil ; ses écritures de l'appareil vont au journal (« etat »). */
async function etatDe(a: Appareil, journal: string[]): Promise<Etat> {
  const e = await ouvrirEtat(H, a.idb, a.verrous);
  if (e === "autre_onglet") throw new Error("autre_onglet");
  return {
    get appareil() {
      return e.appareil;
    },
    conversations: e.conversations,
    ecrireAppareil: async (m) => {
      await e.ecrireAppareil(m);
      journal.push("etat");
    },
    ecrire: (b, m) => e.ecrire(b, m),
    fermer: () => e.fermer(),
  };
}

/** Page d'un compte sur l'appareil `appareil`, puis inscription. */
async function page(srv: FauxServeur, pseudo: string, coffre: ReturnType<typeof fauxCoffre>, appareil: Appareil, niveau: "trouvable" | "code" | "introuvable" = "trouvable", code?: string): Promise<Compte> {
  const etat = await etatDe(appareil, srv.journal);
  const c = await ouvrirContacts({ net: srv.net, session: srv.ouvrir(pseudo), coffre, pseudo: () => pseudo, etat });
  const x = { c, coffre, ik: () => unb64u(srv.ficheDe(pseudo).ik), appareil, etat };
  await c.inscrireAnnuaire(niveau, code);
  return x;
}

const compte = (srv: FauxServeur, pseudo: string, niveau: "trouvable" | "code" | "introuvable" = "trouvable", code?: string) => page(srv, pseudo, fauxCoffre(srv.journal), nouvelAppareil(), niveau, code);

/** Même compte sur un autre appareil : mémoire et état vides, même coffre, inscription refaite. */
const rouvrir = (srv: FauxServeur, x: Compte, pseudo: string) => page(srv, pseudo, x.coffre, nouvelAppareil());

/** Même appareil, page rechargée : l'ancienne est fermée, la nouvelle relit l'état gardé. */
async function recharger(srv: FauxServeur, x: Compte, pseudo: string): Promise<Compte> {
  x.c.fermer();
  x.etat.fermer();
  await new Promise((r) => setTimeout(r, 0));
  return page(srv, pseudo, x.coffre, x.appareil);
}

const boiteDe = (srv: FauxServeur, pseudo: string) => srv.ficheDe(pseudo).boite;

describe("inscription à l'annuaire", () => {
  it("identité, boîte et QR écrits au coffre avant toute requête ; certificat au jour du serveur ; 20 KeyPackages", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    expect(srv.journal.slice(0, 2)).toEqual(["coffre", "PUT directory/entry"]);
    const v = a.coffre.valeur;
    expect(v.identite).toMatch(/^[0-9a-f]{64}$/);
    expect(v.boite).toMatch(/^[0-9a-f]{64}$/);
    expect(v.qr).toMatch(/^[0-9a-f]{32}$/);
    expect(v.entree).toMatch(/^[0-9a-f]+$/);
    const f = srv.ficheDe("alice");
    expect(f.kps).toHaveLength(20);
    expect(f.dernier).toBe(0);
    // Certificat dans la credential : ik ‖ appareil ‖ jour (u32 BE), jour du serveur (2031).
    const kp = Buffer.from(unb64u(f.kps[1]!));
    const i = kp.indexOf(Buffer.from(unb64u(f.ik)));
    expect(kp.readUInt32BE(i + 64)).toBe(JOUR);
    expect(JOUR).not.toBe(Math.floor(Date.now() / 86_400_000));
    // Rien de secret ne part : ni la graine, ni le secret du QR.
    const tout = srv.corps.join("");
    for (const s of [v.identite!, v.qr!]) {
      expect(tout).not.toContain(s);
      expect(tout).not.toContain(b64u(Buffer.from(s, "hex") as unknown as Bytes));
    }
    // Une seconde inscription garde la même identité.
    await a.c.inscrireAnnuaire("introuvable");
    expect(a.coffre.valeur.identite).toBe(v.identite);
  });
});

describe("recherche", () => {
  it("le code ne part que s'il a été saisi ; « trouvable » cherché avec un code : absent ; « code » : trouvé avec le bon code seulement", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    await compte(srv, "chloe", "code", "1234");
    const corps = () => jsonDe(srv.corps[srv.corps.length - 1]);
    expect(await a.c.chercher("Bob")).not.toBeNull();
    expect("code" in corps()).toBe(false);
    expect(await a.c.chercher("bob", "")).not.toBeNull();
    expect("code" in corps()).toBe(false);
    expect(await a.c.chercher("bob", "1234")).toBeNull();
    expect(corps().code).toBe("1234");
    expect(await a.c.chercher("chloe")).toBeNull();
    expect(await a.c.chercher("chloe", "9999")).toBeNull();
    expect((await a.c.chercher("chloe", "1234"))?.ik).toEqual(unb64u(srv.ficheDe("chloe").ik));
    expect(await a.c.chercher("personne")).toBeNull();
  });

  it("recherche sans session ; jetons émis avec la session seulement", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await a.c.chercher("alice");
    expect(new Set(srv.sessionsVues)).toEqual(new Set(["directory/entry", "directory/keypackages", "directory/tokens"]));
  });

  it("clé de jetons mal signée : refusée, aucun jeton demandé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    srv.sigFausse = true;
    await expect(a.c.chercher("alice")).rejects.toThrow("cle_jetons_invalide");
    expect(srv.journal).not.toContain("POST directory/tokens");
  });

  it("réserve vide, recherches simultanées : un seul remplissage", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await Promise.all([a.c.chercher("alice"), a.c.chercher("alice"), a.c.chercher("alice")]);
    expect(srv.journal.filter((x) => x === "POST directory/tokens")).toHaveLength(1);
  });

  it("suggestions : 300 ms après la frappe, une requête par rafale, rien sous 3 caractères", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "albert");
    const compter = () => srv.journal.filter((x) => x === "POST directory/suggest").length;
    expect(await a.c.suggerer("al")).toEqual([]);
    const [x, y] = await Promise.all([a.c.suggerer("alb"), a.c.suggerer("albe")]);
    expect(x).toBeNull();
    expect(y).toEqual(["albert"]);
    expect(compter()).toBe(1);
  });
});

/** A trouve B par pseudo et lui envoie une demande ; B relève. */
async function demander(srv: FauxServeur, a: Compte, pseudoB: string, b: Compte, message = "Salut") {
  await a.c.envoyerDemande((await a.c.chercher(pseudoB))!, message);
  return b.c.releverDemandes();
}

describe("demande, relève et décisions", () => {
  it("acceptée : coffre écrit avant l'accusé, contact au jour du serveur, conversation prouvée dans les deux sens, même code de sécurité", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const [r, ...reste] = await demander(srv, a, "bob", b, "  Salut Bob  ");
    expect(reste).toEqual([]);
    expect(r).toMatchObject({ sorte: "nouvelle", pseudo: "alice", message: "Salut Bob", qr: false });
    expect(r!.ik).toEqual(a.ik());
    const avant = srv.journal.length;
    await b.c.accepter(r!);
    expect(srv.journal.slice(avant)).toEqual(["coffre", "etat", "POST requests/B/ack"]);
    expect(b.coffre.valeur.contacts).toEqual([{ ik: hex(a.ik()), pseudo: "alice", verifie: false, depuis: JOUR }]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
    const t = new TextEncoder();
    expect(a.c.recevoir(b.ik(), b.c.envoyer(a.ik(), t.encode("bonjour")))).toEqual({ sorte: "message", donnees: t.encode("bonjour"), minuteur: null });
    expect(b.c.recevoir(a.ik(), a.c.envoyer(b.ik(), t.encode("salut")))).toEqual({ sorte: "message", donnees: t.encode("salut"), minuteur: null });
    expect(a.c.codeSecurite(b.ik())).toBe(b.c.codeSecurite(a.ik()));
    expect(() => a.c.codeSecurite(a.ik())).toThrow("meme_compte");
    await expect(a.c.envoyerDemande((await a.c.chercher("alice"))!, "")).rejects.toThrow("meme_compte");
    await expect(b.c.envoyerDemande((await b.c.chercher("alice"))!, "")).rejects.toThrow("deja_demande");
    // Rien de la demande en clair chez le serveur.
    expect(srv.corps.join("")).not.toContain("Salut Bob");
  });

  it("refusée puis redemandée : « seconde » ; bloquée : la suivante est jetée sans réponse", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const [r1] = await demander(srv, a, "bob", b);
    const avant = srv.journal.length;
    await b.c.refuser(r1!);
    expect(srv.journal.slice(avant)).toEqual(["coffre", "etat", "POST requests/B/ack"]);
    expect(b.coffre.valeur.refuses).toEqual([hex(a.ik())]);
    // Une demande en cours par contact et par page : la suivante vient d'une autre page.
    const [r2] = await demander(srv, await rouvrir(srv, a, "alice"), "bob", b);
    expect(r2!.sorte).toBe("seconde");
    await b.c.bloquer(r2!);
    expect(b.coffre.valeur).toMatchObject({ bloques: [hex(a.ik())], refuses: [] });
    expect(await demander(srv, await rouvrir(srv, a, "alice"), "bob", b)).toEqual([]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
  });

  it("dépôt copié par le serveur : reconnu (empreinte), jeté, un seul contact ; une copie relevée plus tard : déjà contact", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    // KeyPackage de dernier recours seul : OpenMLS le garde, la copie s'ouvrirait de nouveau.
    const f = srv.ficheDe("bob");
    f.kps = [f.kps[0]!];
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "");
    srv.copier(boiteDe(srv, "bob"));
    const l = await b.c.releverDemandes();
    expect(l).toHaveLength(1);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    expect(await b.c.releverDemandes()).toEqual(l);
    srv.copier(boiteDe(srv, "bob"));
    await b.c.accepter(l[0]!);
    // Autre session de B (empreintes oubliées) : la copie restante vient d'un contact.
    expect(await (await rouvrir(srv, b, "bob")).c.releverDemandes()).toEqual([]);
    expect(b.coffre.valeur.contacts).toHaveLength(1);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
  });

  it("deux demandes du même compte : seconde refusée dans la page ; d'une autre page, seule la plus récente reste, acceptée, conversation dans les deux sens", async () => {
    const srv = new FauxServeur();
    const a1 = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a1.c.envoyerDemande((await a1.c.chercher("bob"))!, "un");
    await expect(a1.c.envoyerDemande((await a1.c.chercher("bob"))!, "deux")).rejects.toThrow("deja_demande");
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    expect(await b.c.releverDemandes()).toMatchObject([{ message: "un" }]);
    const a2 = await rouvrir(srv, a1, "alice");
    await a2.c.envoyerDemande((await a2.c.chercher("bob"))!, "trois");
    const l = await b.c.releverDemandes();
    expect(l).toMatchObject([{ message: "trois", sorte: "nouvelle" }]);
    expect(srv.depots.get(boiteDe(srv, "bob"))!.map((x) => x.n)).toEqual([l[0]!.n]);
    await b.c.accepter(l[0]!);
    expect(await b.c.releverDemandes()).toEqual([]);
    const t = new TextEncoder();
    expect(a2.c.recevoir(b.ik(), b.c.envoyer(a2.ik(), t.encode("bonjour")))).toEqual({ sorte: "message", donnees: t.encode("bonjour"), minuteur: null });
    expect(b.c.recevoir(a2.ik(), a2.c.envoyer(b.ik(), t.encode("salut")))).toEqual({ sorte: "message", donnees: t.encode("salut"), minuteur: null });
  });

  it("double clic : deux envois simultanés vers le même compte, un seul dépôt, la seconde refusée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const f = (await a.c.chercher("bob"))!;
    const r = await Promise.allSettled([a.c.envoyerDemande(f, "x"), a.c.envoyerDemande(f, "y")]);
    expect(r.map((x) => x.status)).toEqual(["fulfilled", "rejected"]);
    expect((r[1] as PromiseRejectedResult).reason).toEqual(new Error("deja_demande"));
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    const [d] = await b.c.releverDemandes();
    await b.c.accepter(d!);
    const t = new TextEncoder();
    expect(a.c.recevoir(b.ik(), b.c.envoyer(a.ik(), t.encode("bonjour")))).toEqual({ sorte: "message", donnees: t.encode("bonjour"), minuteur: null });
  });

  it("demande du même compte pendant une décision : ni montrée ni acquittée, puis jetée (déjà contact)", async () => {
    const srv = new FauxServeur();
    const a1 = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const [r] = await demander(srv, a1, "bob", b);
    const ecrire = b.coffre.ecrire.bind(b.coffre);
    let lacher!: () => void;
    b.coffre.ecrire = async (p) => {
      await new Promise<void>((x) => (lacher = x));
      return ecrire(p);
    };
    const acceptee = b.c.accepter(r!);
    await expect(b.c.accepter(r!)).rejects.toThrow("demande_inconnue");
    const a2 = await rouvrir(srv, a1, "alice");
    await a2.c.envoyerDemande((await a2.c.chercher("bob"))!, "encore");
    expect(await b.c.releverDemandes()).toEqual([]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(2);
    b.coffre.ecrire = ecrire;
    lacher();
    await acceptee;
    expect(await b.c.releverDemandes()).toEqual([]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
    expect(b.coffre.valeur.contacts).toHaveLength(1);
    const t = new TextEncoder();
    expect(b.c.recevoir(a1.ik(), a1.c.envoyer(b.ik(), t.encode("salut")))).toEqual({ sorte: "message", donnees: t.encode("salut"), minuteur: null });
  });

  it("âge de l'entrée jugé au jour du dépôt : relevée 10 jours plus tard, vérifiée ; déposée 2 jours après l'entrée, vérifiée ; 3 jours, « non vérifié », la demande reste et s'accepte", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const c = await compte(srv, "chloe");
    const d = await compte(srv, "dan");
    // Fiches trouvées le jour de l'entrée d'alice : aucune réécriture avant l'envoi.
    const [fc, fd] = [(await a.c.chercher("chloe"))!, (await a.c.chercher("dan"))!];
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "");
    srv.maintenant = MAINTENANT + 10 * 86_400_000;
    expect(await b.c.releverDemandes()).toMatchObject([{ pseudo: "alice" }]);
    srv.maintenant = MAINTENANT + 2 * 86_400_000;
    await a.c.envoyerDemande(fc, "");
    srv.maintenant = MAINTENANT + 3 * 86_400_000;
    await a.c.envoyerDemande(fd, "");
    expect(srv.journal.filter((x) => x === "PUT directory/entry")).toHaveLength(4);
    srv.maintenant = MAINTENANT + 12 * 86_400_000;
    expect(await c.c.releverDemandes()).toMatchObject([{ pseudo: "alice" }]);
    const [r] = await d.c.releverDemandes();
    expect(r).toMatchObject({ sorte: "nouvelle", pseudo: null });
    await d.c.accepter(r!);
    expect(d.coffre.valeur.contacts).toEqual([{ ik: hex(a.ik()), pseudo: "", verifie: false, depuis: JOUR + 12 }]);
  });

  it("entrée du coffre d'un jour passé, ou illisible : réécrite avant l'envoi, la demande arrive vérifiée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const e0 = a.coffre.valeur.entree;
    srv.maintenant = MAINTENANT + 86_400_000;
    const f = (await a.c.chercher("bob"))!;
    const avant = srv.journal.length;
    await a.c.envoyerDemande(f, "");
    expect(srv.journal.slice(avant)).toEqual(["PUT directory/entry", "coffre", "GET directory/token-keys", "POST directory/tokens", "POST requests/B"]);
    expect(a.coffre.valeur.entree).not.toBe(e0);
    srv.maintenant = MAINTENANT + 3 * 86_400_000;
    expect((await b.c.releverDemandes())[0]!.pseudo).toBe("alice");
    // Même jour : rien n'est réécrit.
    const c = await compte(srv, "chloe");
    const g = (await c.c.chercher("bob"))!;
    const n = srv.journal.length;
    await c.c.envoyerDemande(g, "");
    expect(srv.journal.slice(n)).toEqual(["GET directory/token-keys", "POST directory/tokens", "POST requests/B"]);
    // Entrée du coffre abîmée : réécrite.
    const e = c.coffre.valeur.entree!;
    await c.coffre.ecrire((p) => ({ ...p, entree: e.slice(0, -2) + (e.endsWith("00") ? "01" : "00") }));
    const d = await compte(srv, "dan");
    const m = srv.journal.length;
    await c.c.envoyerDemande((await c.c.chercher("dan"))!, "");
    expect(srv.journal.slice(m)).toEqual(["POST directory/search", "PUT directory/entry", "coffre", "POST requests/B"]);
    expect((await d.c.releverDemandes())[0]!.pseudo).toBe("chloe");
  });

  it("niveau et code au coffre : un ancien onglet « trouvable » ne défait pas « introuvable » choisi ailleurs", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    expect(a.coffre.valeur).toMatchObject({ niveau: "trouvable" });
    expect(a.coffre.valeur.code).toBeUndefined();
    const vieux = await ouvrirContacts({ net: srv.net, session: srv.ouvrir("alice"), coffre: onglet(a.coffre), pseudo: () => "alice", etat: await etatDe(nouvelAppareil(), []) });
    await vieux.inscrireAnnuaire("trouvable");
    await a.c.inscrireAnnuaire("code", "0427");
    expect(a.coffre.valeur).toMatchObject({ niveau: "code", code: "0427" });
    await a.c.inscrireAnnuaire("introuvable");
    expect(a.coffre.valeur).toMatchObject({ niveau: "introuvable" });
    expect(a.coffre.valeur.code).toBeUndefined();
    // Le lendemain, l'ancien onglet (sa copie du coffre dit encore « trouvable ») envoie.
    srv.maintenant = MAINTENANT + 86_400_000;
    const avant = srv.corps.length;
    await vieux.envoyerDemande((await vieux.chercher("bob"))!, "");
    const puts = srv.corps.slice(avant).map(jsonDe).filter((b) => "niveau" in b);
    expect(puts).toMatchObject([{ niveau: "introuvable" }]);
    expect(srv.ficheDe("alice").niveau).toBe("introuvable");
  });

  it("Welcome refusé (KeyPackage d'un autre appareil) : ni montré ni acquitté, laissé à la purge ; la relève suivante ne l'acquitte pas", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b1 = await compte(srv, "bob");
    const f = (await a.c.chercher("bob"))!;
    // Un autre appareil de B republie ses KeyPackages : la fiche trouvée vise ceux de b1.
    const b2 = await rouvrir(srv, b1, "bob");
    await a.c.envoyerDemande(f, "");
    expect(await b2.c.releverDemandes()).toEqual([]);
    expect(await b2.c.releverDemandes()).toEqual([]);
    expect(srv.journal).not.toContain("POST requests/B/ack");
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    // L'appareil dont c'était le KeyPackage l'ouvre.
    expect(await b1.c.releverDemandes()).toMatchObject([{ pseudo: "alice" }]);
  });

  it("coffre plein : rien n'est acquitté, la demande reste en attente", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const [r] = await demander(srv, a, "bob", b);
    b.coffre.plein = true;
    await expect(b.c.accepter(r!)).rejects.toThrow("coffre_trop_grand");
    expect(srv.journal).not.toContain("POST requests/B/ack");
    expect(await b.c.releverDemandes()).toEqual([r]);
    b.coffre.plein = false;
    await b.c.accepter(r!);
    expect(srv.journal.slice(-3)).toEqual(["coffre", "etat", "POST requests/B/ack"]);
  });

  it("sans inscription dans cette page : identite_absente", async () => {
    const srv = new FauxServeur();
    const coffre = fauxCoffre(srv.journal);
    const c = await ouvrirContacts({ net: srv.net, session: srv.ouvrir("x"), coffre, pseudo: () => "x", etat: await etatDe(nouvelAppareil(), []) });
    await expect(c.releverDemandes()).rejects.toThrow("identite_absente");
    expect(() => c.monQr()).toThrow("identite_absente");
  });
});

describe("état de l'appareil gardé", () => {
  it("rechargement_garde_identite : même clé d'appareil, aucun KeyPackage republié ; un Welcome d'avant le rechargement s'ouvre, la demande montrée revient", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b1 = await compte(srv, "bob");
    const identite = b1.etat.appareil.identite;
    expect(identite).not.toBeNull();
    expect(b1.etat.appareil.kps).toEqual([]);
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "avant");
    expect(await b1.c.releverDemandes()).toMatchObject([{ message: "avant" }]);
    const publies = () => srv.journal.filter((x) => x === "POST directory/keypackages").length;
    expect(publies()).toBe(2);
    const b2 = await recharger(srv, b1, "bob");
    expect(publies()).toBe(2);
    expect(b2.etat.appareil.identite).toEqual(identite);
    // Demande montrée mais pas tranchée : montrée de nouveau, puis acceptée.
    const [r] = await b2.c.releverDemandes();
    expect(r).toMatchObject({ message: "avant", pseudo: "alice" });
    await b2.c.accepter(r!);
    const t = new TextEncoder();
    expect(a.c.recevoir(b2.ik(), b2.c.envoyer(a.ik(), t.encode("bonjour")))).toEqual({ sorte: "message", donnees: t.encode("bonjour"), minuteur: null });
    // Un Welcome fait pour un KeyPackage publié avant le rechargement, envoyé après.
    const c = await compte(srv, "carole");
    const f = (await c.c.chercher("bob"))!;
    const b3 = await recharger(srv, b2, "bob");
    await c.c.envoyerDemande(f, "apres");
    expect(await b3.c.releverDemandes()).toMatchObject([{ message: "apres", pseudo: "carole" }]);
    expect(publies()).toBe(3);
  });

  it("KeyPackages gardés avant leur publication : publication perdue, publiés à la page suivante tels quels", async () => {
    const srv = new FauxServeur();
    srv.kpsEnPanne = true;
    const coffre = fauxCoffre(srv.journal);
    const appareil = nouvelAppareil();
    const e = await etatDe(appareil, []);
    const c = await ouvrirContacts({ net: srv.net, session: srv.ouvrir("bob"), coffre, pseudo: () => "bob", etat: e });
    await expect(c.inscrireAnnuaire("trouvable")).rejects.toThrow();
    c.fermer();
    const gardes = e.appareil.kps.map((k) => b64u(k as Bytes));
    expect(gardes).toHaveLength(20);
    e.fermer();
    await new Promise((r) => setTimeout(r, 0));
    srv.kpsEnPanne = false;
    const b = await page(srv, "bob", coffre, appareil);
    expect(srv.ficheDe("bob").kps).toEqual(gardes);
    expect(b.etat.appareil.kps).toEqual([]);
    expect(srv.journal.slice(-2)).toEqual(["POST directory/keypackages", "etat"]);
  });

  it("empreinte gardée à la décision : une copie du dépôt relevée après un rechargement est jetée, pas « seconde »", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    // KeyPackage de dernier recours seul : OpenMLS le garde, la copie s'ouvrirait de nouveau.
    const fb = srv.ficheDe("bob");
    fb.kps = [fb.kps[0]!];
    const [r] = await demander(srv, a, "bob", b);
    const depot = srv.depots.get(boiteDe(srv, "bob"))![0]!;
    await b.c.refuser(r!);
    srv.depots.get(boiteDe(srv, "bob"))!.push({ ...depot, n: 999 });
    const b2 = await recharger(srv, b, "bob");
    expect(await b2.c.releverDemandes()).toEqual([]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
  });
});

describe("QR", () => {
  it("scanné : preuve valide, contact « vérifié », secret remplacé ; le même QR ensuite : preuve sans valeur", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob", "introuvable");
    const c = await compte(srv, "chloe");
    expect(await a.c.chercher("bob")).toBeNull();
    const qr = b.c.monQr();
    const secret = b.coffre.valeur.qr;
    await a.c.envoyerDemande((await a.c.chercherQr(qr))!, "");
    const [r] = await b.c.releverDemandes();
    expect(r).toMatchObject({ qr: true, pseudo: "alice" });
    await b.c.accepter(r!);
    expect(b.coffre.valeur.contacts![0]!.verifie).toBe(true);
    expect(b.coffre.valeur.qr).not.toBe(secret);
    expect(b.c.monQr()).not.toBe(qr);
    await c.c.envoyerDemande((await c.c.chercherQr(qr))!, "");
    const [r2] = await b.c.releverDemandes();
    expect(r2).toMatchObject({ qr: false, pseudo: "chloe" });
    await b.c.accepter(r2!);
    expect(b.coffre.valeur.contacts![1]).toMatchObject({ pseudo: "chloe", verifie: false });
  });

  it("ik rendue par le serveur autre que celle du QR : envoi refusé, rien déposé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await compte(srv, "eve");
    srv.substitut = "eve";
    await expect(a.c.chercherQr(b.c.monQr())).rejects.toThrow("ik_differente");
    expect(srv.journal.some((x) => x === "POST requests/B")).toBe(false);
  });
});
