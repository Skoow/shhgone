// Faux serveur des contacts, pour les tests seulement (mêmes routes et formes que
// handlers_annuaire.go) : annuaire signé par une clé Ed25519 de test, jetons signés en aveugle avec
// la clé RSA des vecteurs privacypass.json, coffres privés en mémoire (relus par priveEnJson à chaque
// écriture), boîtes des conversations (messagerie/faux-boites.test-helper.ts, WebSocket posé en
// global à l'ouverture d'une page). Un journal commun range les écritures de coffre et les
// requêtes, dans l'ordre.
import type { MessageAppel } from "../salon/appel";
import { constants, createHash, createPrivateKey, generateKeyPairSync, privateDecrypt, randomBytes, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, vi } from "vitest";
import { b64u, unb64u } from "../engine/pure";
import { enteteSession } from "../account/api";
import { priveEnJson, priveVide, type Coffre, type CoffrePrive } from "../account/vaults";
import { ouvrirEtat, type Etat } from "../messagerie/etat";
import { FauxBoites, fausseFenetre } from "../messagerie/faux-boites.test-helper";
import { fauxVerrous } from "../messagerie/faux-verrous.test-helper";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { ouvrirContacts, type Contacts } from "./contacts";

export type Bytes = Uint8Array<ArrayBuffer>;
type Obj = Record<string, unknown>;
const PP = JSON.parse(readFileSync(new URL("../../../engine/vectors/privacypass.json", import.meta.url), "utf8"));
const RSA = createPrivateKey({ key: Buffer.from(PP.sk_pkcs8_hex, "hex"), format: "der", type: "pkcs8" });
const SPKI = new Uint8Array(Buffer.from(PP.spki_hex, "hex"));
/** Heure du serveur, loin de l'horloge de l'appareil (point d'attention 5). */
export const MAINTENANT = Date.UTC(2031, 2, 1, 23, 59);
export const JOUR = Math.floor(MAINTENANT / 86_400_000);
export const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const cat = (...p: (Uint8Array | string)[]) => new Uint8Array(Buffer.concat(p.map((x) => (typeof x === "string" ? Buffer.from(x) : x))));
const be32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
export const jsonDe = (b: unknown) => JSON.parse(b as string) as Obj;

type Fiche = { pseudo: string; ik: string; cle: string; jourCle: number; cert: string; boite: string; niveau: string; code?: string; kps: string[]; dernier: number };

export class FauxServeur {
  readonly journal: string[] = [];
  readonly sessionsVues: string[] = [];
  readonly corps: string[] = [];
  readonly comptes = new Map<string, string>();
  readonly annuaire = new Map<string, Fiche>();
  readonly depots = new Map<string, { n: number; blob: string; jour: number }[]>();
  readonly depenses = new Set<string>();
  /** Fenêtres de recherche : échéance (heure du serveur) et requêtes restantes. */
  readonly fenetres = new Map<string, { fin: number; suggestions: number; recherches: number; codes: number }>();
  readonly boites = new FauxBoites();
  /** Fiche rendue par la route du QR à la place de celle de la boîte (serveur menteur). */
  substitut: string | null = null;
  sigFausse = false;
  /** Publication des KeyPackages en panne (503). */
  kpsEnPanne = false;
  /** Relevé remplacé (curseur reçu → lot rendu), pour un serveur qui ne finit pas. */
  releve: ((apres?: { jour: number; n: number }) => { n: number; blob: string; jour: number }[]) | null = null;
  /** Heure du serveur (en-tête `Date`, jour des entrées signées). */
  maintenant = MAINTENANT;
  n = 1;
  /** Numéros de chaque acquittement, dans l'ordre. */
  readonly acquittes: number[][] = [];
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

  constructor() {
    this.boites.depenser = (j) => this.jeton(j);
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

  private fiche(f: Fiche | undefined, kp: boolean): Obj {
    if (f === undefined) return { trouve: false };
    const o: Obj = { trouve: true, ik: f.ik, cle_demandes: f.cle, jour_cle: f.jourCle, cert_cle: f.cert, boite: f.boite };
    if (kp) o.kp = this.kp(f);
    return o;
  }

  /** Une requête de la fenêtre `id` (annuaire/fenetre.go) : ouverte, et `k` (et `codes`) pas épuisés. */
  private prendre(id: unknown, k: "suggestions" | "recherches", code = false): boolean {
    const w = this.fenetres.get(id as string);
    if (w === undefined || this.maintenant >= w.fin || w[k] === 0 || (code && w.codes === 0)) return false;
    w[k]--;
    if (code) w.codes--;
    return true;
  }

  private async repondre(url: string, init: RequestInit): Promise<Response> {
    const route = url.slice(this.net.origin.length + "/api/".length);
    const h = init.headers as Record<string, string>;
    const session = this.comptes.get(h["X-Shh-Session"] ?? "");
    if (h["X-Shh-Session"] !== undefined) this.sessionsVues.push(route);
    if (typeof init.body === "string") this.corps.push(init.body);
    this.journal.push(`${init.method} ${route.replace(/^requests\/[^/]+/, "requests/B")}`);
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
      this.annuaire.set(session!.toLowerCase(), { pseudo: session!, ik: b.ik as string, cle: b.cle_demandes as string, jourCle: b.jour_cle as number, cert: b.cert_cle as string, boite: b64u(boite), niveau: b.niveau as string, code: b.code as string | undefined, ...kps });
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
          ["identite", 3],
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
    if (route === "directory/window") {
      if (!this.jeton(b.jeton)) return non(403, "jeton");
      const id = b64u(new Uint8Array(randomBytes(16)));
      this.fenetres.set(id, { fin: this.maintenant + 120_000, suggestions: 60, recherches: 10, codes: 3 });
      return ok({ fenetre: id });
    }
    if (route === "directory/search") {
      if (!this.prendre(b.fenetre, "recherches", b.code !== undefined)) return non(403, "fenetre");
      const f = this.annuaire.get((b.pseudo as string).toLowerCase());
      const trouve = f !== undefined && (f.niveau === "trouvable" ? b.code === undefined : f.niveau === "code" && b.code === f.code);
      return ok(this.fiche(trouve ? f : undefined, false));
    }
    if (route === "directory/suggest") {
      if (!this.prendre(b.fenetre, "suggestions")) return non(403, "fenetre");
      return ok({ pseudos: [...this.annuaire.values()].filter((f) => f.niveau === "trouvable" && f.pseudo.toLowerCase().startsWith(b.debut as string)).map((f) => f.pseudo) });
    }
    const m = /^requests\/([^/]+)(?:\/(key|read|ack))?$/.exec(route)!;
    const boite = m[1]!;
    const f = [...this.annuaire.values()].find((x) => x.boite === boite);
    if (m[2] === "key") {
      if (!this.jeton(b.jeton)) return non(403, "jeton");
      return ok(this.fiche(this.substitut !== null ? this.ficheDe(this.substitut) : f, true));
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
    if (m[2] === "read") {
      const c = b.apres as { jour: number; n: number } | undefined;
      const lot = this.releve?.(c) ?? [...l]
        .sort((x, y) => x.jour - y.jour || x.n - y.n)
        .filter((x) => c === undefined || x.jour > c.jour || (x.jour === c.jour && x.n > c.n))
        .slice(0, 32);
      return ok({ demandes: lot.map((x) => ({ n: x.n, demande: x.blob, jour: x.jour })) });
    }
    expect((b.n as number[]).length).toBeLessThanOrEqual(32);
    this.acquittes.push(b.n as number[]);
    this.depots.set(
      boite,
      l.filter((x) => !(b.n as number[]).includes(x.n)),
    );
    return ok({});
  }
}

export function fauxCoffre(journal: string[]): Coffre<CoffrePrive> & { plein: boolean } {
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
export function onglet(base: Coffre<CoffrePrive>): Coffre<CoffrePrive> {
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
export type Appareil = { idb: ReturnType<typeof fakeIndexedDB>; verrous: LockManager };
/**
 * `recus` : messages reçus (texte), dans l'ordre ; `declarer` : pseudo que la page dit être le sien
 * (profil) ; `appels` : messages d'appel reçus, donnés aussi à `surAppel` ; `avantRecu` : appelé avant de ranger un message reçu (son rejet rejette `recu`).
 */
export type Compte = { c: Contacts; coffre: ReturnType<typeof fauxCoffre>; ik: () => Uint8Array; appareil: Appareil; etat: Etat; recus: string[]; appels: MessageAppel[]; surAppel?: (ik: Uint8Array, m: MessageAppel) => void; declarer: (p: string) => void; avantRecu?: () => Promise<void> };

export const H = new Uint8Array(16).fill(7);
export const nouvelAppareil = (): Appareil => ({ idb: fakeIndexedDB(), verrous: fauxVerrous() });

/** État de la messagerie de l'appareil ; ses écritures de l'appareil vont au journal (« etat »). */
export async function etatDe(a: Appareil, journal: string[]): Promise<Etat> {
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
    effacer: (b) => e.effacer(b),
    fermer: () => e.fermer(),
    avantEffacer: (f) => e.avantEffacer(f),
  };
}

/** Page d'un compte sur l'appareil `appareil`, puis inscription. */
export async function page(srv: FauxServeur, pseudo: string, coffre: ReturnType<typeof fauxCoffre>, appareil: Appareil, niveau: "trouvable" | "code" | "introuvable" = "trouvable", code?: string): Promise<Compte> {
  vi.stubGlobal("WebSocket", srv.boites.WebSocket);
  const f = fausseFenetre();
  vi.stubGlobal("document", f.document);
  vi.stubGlobal("addEventListener", f.fenetre.addEventListener.bind(f.fenetre));
  vi.stubGlobal("removeEventListener", f.fenetre.removeEventListener.bind(f.fenetre));
  const etat = await etatDe(appareil, srv.journal);
  const recus: string[] = [];
  let nom = pseudo;
  const x: Compte = { c: undefined as unknown as Contacts, coffre, ik: () => unb64u(srv.ficheDe(pseudo).ik), appareil, etat, recus, appels: [], declarer: (p: string) => void (nom = p) };
  x.c = await ouvrirContacts({
    net: srv.net,
    session: srv.ouvrir(pseudo),
    coffre,
    pseudo: () => nom,
    etat,
    recu: async (_, b) => {
      await x.avantRecu?.();
      recus.push(new TextDecoder().decode(b));
    },
    appel: (ik, m) => {
      x.appels.push(m);
      x.surAppel?.(ik, m);
    },
  });
  await x.c.inscrireAnnuaire(niveau, code);
  return x;
}

export const compte = (srv: FauxServeur, pseudo: string, niveau: "trouvable" | "code" | "introuvable" = "trouvable", code?: string) => page(srv, pseudo, fauxCoffre(srv.journal), nouvelAppareil(), niveau, code);

/** Même compte sur un autre appareil : mémoire et état vides, même coffre, inscription refaite. */
export const rouvrir = (srv: FauxServeur, x: Compte, pseudo: string) => page(srv, pseudo, x.coffre, nouvelAppareil());

/** Même appareil, page rechargée : l'ancienne est fermée, la nouvelle relit l'état gardé. */
export async function recharger(srv: FauxServeur, x: Compte, pseudo: string): Promise<Compte> {
  x.c.fermer();
  x.etat.fermer();
  await new Promise((r) => setTimeout(r, 0));
  return page(srv, pseudo, x.coffre, x.appareil);
}

export const boiteDe = (srv: FauxServeur, pseudo: string) => srv.ficheDe(pseudo).boite;
