// Boîtes simulées, pour les tests seulement : WebSocket des boîtes (GET /api/boxes/ws), mêmes formes
// et mêmes règles que server/internal/boites (boîte tirée du jeton d'écriture, lecteurs gardés par
// empreinte, rattrapage depuis max(curseur du lecteur, depuis), trou au rattrapage et en direct,
// dépôt rejoué reconnu tant que sa dernière trame est gardée, acquittement borné au dernier rang,
// trames lues par tous effacées, création, point de plus haute époque lue dans le point ;
// abonnement en double ou message mal formé : fermeture 4003). Un message par code, dans `recevoir`.
// Messages remis dans l'ordre par des microtâches (horloge simulée de vitest comprise).
import { createHash } from "node:crypto";

type Bytes = Uint8Array<ArrayBuffer>;
type Cnx = { envoyer: (m: Uint8Array) => void; abos: Map<string, { l: string; curseur: number }>; fermer: (code: number) => void };
/** `depots` : id du dépôt → rang de sa dernière trame. */
type Boite = { v: string; trames: Map<number, Uint8Array>; rang: number; trou: number; lecteurs: Map<string, number>; point: { epoque: number; point: Uint8Array } | null; depots: Map<string, number> };

/** Trames d'un dépôt : chacune annonce sa taille (bits 1-2 des drapeaux). */
export function couper(m: Uint8Array): Uint8Array[] {
  const l: Uint8Array[] = [];
  for (let o = 0; o < m.length; ) {
    const n = [4140, 512, 1024, 2048][(m[o + 4]! >> 1) & 3]!;
    l.push(m.slice(o, (o += n)));
  }
  return l;
}
const sha = (...p: (Uint8Array | string)[]) => new Uint8Array(createHash("sha256").update(Buffer.concat(p.map((x) => Buffer.from(x as Uint8Array)))).digest());
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const u64 = (n: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n));
  return b;
};
const lireU64 = (b: Uint8Array, o: number) => Number(new DataView(b.buffer, b.byteOffset).getBigUint64(o));
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x])) as Bytes;
const POINT = 65536;
/** Identifiants d'appel rendus (0x08), à la forme du serveur. */
export const RELAIS = { urls: ["turn:turn.example:3478?transport=udp"], username: `1:${"0".repeat(32)}`, credential: `${"A".repeat(27)}=`, ttl_s: 14400 };
export type Requete = "creer" | "poser_point" | "lire_point";
export type Retenue = "attente" | "echec" | "pleine" | "inconnue";

/** Boîte (hex) et empreinte `v` du jeton d'écriture. */
export function boiteDe(ecriture: Uint8Array): { boite: string; v: string } {
  const v = sha("shhgone/v1/boite/verif", ecriture);
  return { boite: hex(sha("shhgone/v1/boite/id", v).slice(0, 16)), v: hex(v) };
}
const lecteur = (j: Uint8Array) => hex(sha("shhgone/v1/boite/lecteur", j));

export class FauxBoites {
  readonly boites = new Map<string, Boite>();
  /** Dépôts reçus (boîte, nombre de trames), dans l'ordre. */
  readonly depots: { boite: string; trames: Uint8Array[] }[] = [];
  /** Requêtes 0x05 à 0x07 reçues, dans l'ordre. */
  readonly requetes: Requete[] = [];
  /** Trames rangées et accusées, mais pas remises en direct (l'écho arrive au prochain abonnement). */
  sansEcho = false;
  /** Dépôts perdus en route : ni rangés ni accusés. */
  perdreDepots = false;
  /** Dépôts refusés (0x83, raison « trame ») : rien n'est rangé. */
  refuserTrames = false;
  /** Dépôts refusés (0x83, raison « pleine » : budget de la messagerie atteint) : rien n'est rangé. */
  pleine = false;
  /** Dépôts rangés et remis aux autres connexions, mais ni accusés ni remis à celle qui dépose. */
  perdreAccuses = false;
  /** Boîtes des trames volatiles relayées, dans l'ordre. */
  readonly volatiles: string[] = [];
  /** Prochaines trames volatiles perdues en route (connexion coupée, deux Commits passés entre-temps). */
  perdreVolatiles = 0;
  /** Relais d'appel ouvert (0x08) ; faux : refus, comme un serveur sans TURN. */
  appels = true;
  /** Jeton `demande` accepté (dépensé) ; par défaut, tout jeton non vide. */
  depenser: (jeton: string) => boolean = (j) => j !== "";
  private readonly connexions = new Set<Cnx>();
  private readonly retenues = new Map<Requete, { mode: Retenue; porte: Promise<void>; r: { vues: number } }>();

  /**
   * Requêtes `sorte` retenues jusqu'à `lacher()` : `attente` (réponse différée), `echec` (connexion
   * coupée en 1006, comme le réseau), `pleine` et `inconnue` (refus 0x83 codes 2 et 1) ; la requête n'est pas traitée.
   */
  retenir(sorte: Requete, mode: Retenue) {
    let ouvrir!: () => void;
    const r = {
      vues: 0,
      lacher: () => {
        this.retenues.delete(sorte);
        ouvrir();
      },
    };
    this.retenues.set(sorte, { mode, porte: new Promise<void>((o) => (ouvrir = o)), r });
    return r;
  }

  /** Trames effacées par l'âge (rétention de 7 jours) : `trou` au rang le plus haut ; 0x86 au prochain dépôt remis en direct à qui ne les a pas eues. */
  purger(boite: string): void {
    const b = this.boites.get(boite)!;
    b.trou = b.rang;
    b.trames.clear();
  }

  /** Trame déposée par un tiers (jeton d'écriture connu du serveur seul : hostile), remise en direct. */
  injecter(boite: string, trame: Uint8Array): number {
    return this.ranger(boite, [trame]);
  }

  /** Trames rangées à la suite et remises aux abonnés (sauf `sansEcho`) ; rend le rang de la première. */
  private ranger(boite: string, trames: Uint8Array[], sauf?: Cnx): number {
    const x = this.boites.get(boite)!;
    const premier = x.rang + 1;
    trames.forEach((t, i) => x.trames.set(premier + i, t));
    x.rang += trames.length;
    if (this.sansEcho) return premier;
    for (const d of this.connexions) {
      const a = d.abos.get(boite);
      if (a === undefined || d === sauf) continue;
      if (a.curseur < x.trou) d.envoyer(cat([0x86], Buffer.from(boite, "hex")));
      trames.forEach((t, i) => d.envoyer(cat([0x81], Buffer.from(boite, "hex"), u64(premier + i), t)));
      a.curseur = x.rang;
    }
    return premier;
  }

  /** Coupe toutes les connexions (serveur redémarré ; 4003, 4007 : refus du protocole). */
  couper(code = 1001): void {
    for (const c of [...this.connexions]) c.fermer(code);
  }

  /** Trames de rang ≤ au plus petit curseur des lecteurs effacées (`effacerLus`). */
  private effacerLus(x: Boite): void {
    if (x.lecteurs.size === 0) return;
    const min = Math.min(...x.lecteurs.values());
    for (const r of x.trames.keys()) if (r <= min) x.trames.delete(r);
  }

  /** Boîte du jeton créée (contre `jeton`, base64url, comme les autres routes) ou lecteurs remplacés ; null : jeton refusé. */
  creer(ecriture: Uint8Array, lecteurs: Uint8Array[], jeton: string): string | null {
    const { boite, v } = boiteDe(ecriture);
    let x = this.boites.get(boite);
    if (x === undefined) {
      if (!this.depenser(jeton)) return null;
      x = { v, trames: new Map(), rang: 0, trou: 0, lecteurs: new Map(), point: null, depots: new Map() };
      this.boites.set(boite, x);
    }
    const ls = lecteurs.map(lecteur);
    for (const l of [...x.lecteurs.keys()]) if (!ls.includes(l)) x.lecteurs.delete(l);
    for (const l of ls) if (!x.lecteurs.has(l)) x.lecteurs.set(l, x.rang);
    this.effacerLus(x);
    return boite;
  }

  /** Réponse à une requête 0x05 à 0x07 : 0x87 (données) ou 0x83 (code). */
  private repondre(m: Uint8Array): Uint8Array | null {
    const id = m.subarray(1, 17);
    const ecr = m.subarray(17, 49);
    const res = (d: Uint8Array | number[] = []) => cat([0x87], id, d);
    const refus = (code: number) => cat([0x83], id, [code]);
    if (m[0] === 0x05) {
      const n = m[49]!;
      const o = 50 + n * 32;
      if (m.length < o + 2 || m.length !== o + 2 + ((m[o]! << 8) | m[o + 1]!)) return null;
      if (n === 0 || n > 200) return refus(8);
      const boite = this.creer(ecr, Array.from({ length: n }, (_, i) => m.subarray(50 + i * 32, 82 + i * 32)), Buffer.from(m.subarray(o + 2)).toString("base64url"));
      return boite === null ? refus(5) : res(Buffer.from(boite, "hex"));
    }
    const x = this.boites.get(boiteDe(ecr).boite);
    if (m[0] === 0x06) {
      if (m.length !== 49 + POINT) return null;
      const p = m.slice(49);
      if (x === undefined) return refus(1);
      if (Buffer.from(p.subarray(0, 4)).toString() !== "SHP1") return refus(8);
      const epoque = lireU64(p, 4);
      if (x.point !== null && epoque <= x.point.epoque) return refus(6);
      if (this.pleine && x.point === null) return refus(2);
      x.point = { epoque, point: p };
      return res();
    }
    if (m.length !== 49) return null;
    if (x === undefined) return refus(1);
    return x.point === null ? refus(7) : res(x.point.point);
  }

  /** Classe à poser comme WebSocket global (vi.stubGlobal). */
  get WebSocket(): typeof WebSocket {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const srv = this;
    class Ws {
      static readonly OPEN = 1;
      binaryType = "blob";
      readyState = 0;
      onopen: ((e: unknown) => void) | null = null;
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onclose: ((e: { code: number }) => void) | null = null;
      private readonly c: Cnx = { envoyer: (m: Uint8Array) => this.remettre(m), abos: new Map<string, { l: string; curseur: number }>(), fermer: (code) => this.close(code) };
      constructor(readonly url: string) {
        queueMicrotask(() => {
          if (this.readyState !== 0) return;
          this.readyState = 1;
          srv.connexions.add(this.c);
          this.onopen?.({});
        });
      }
      private remettre(m: Uint8Array) {
        queueMicrotask(() => {
          if (this.readyState === 1) this.onmessage?.({ data: m.slice().buffer });
        });
      }
      close(code = 1000) {
        if (this.readyState === 3) return;
        this.readyState = 3;
        srv.connexions.delete(this.c);
        queueMicrotask(() => this.onclose?.({ code }));
      }
      send(m: Uint8Array) {
        if (this.readyState !== 1) throw new Error("ws_fermee");
        srv.recevoir(this.c, new Uint8Array(m));
      }
    }
    return Ws as unknown as typeof WebSocket;
  }

  private recevoir(c: Cnx, m: Uint8Array) {
    if (m[0] === 0x04) {
      if (couper(m.subarray(33)).length !== 1) return c.fermer(4003);
      const { boite } = boiteDe(m.subarray(1, 33));
      if (!this.boites.has(boite)) return c.envoyer(cat([0x83], new Uint8Array(16), [1]));
      this.volatiles.push(boite);
      if (this.perdreVolatiles > 0) return void this.perdreVolatiles--;
      for (const d of this.connexions) if (d !== c && d.abos.has(boite)) d.envoyer(cat([0x81], Buffer.from(boite, "hex"), u64(0), m.subarray(33)));
    } else if (m[0] === 0x08) {
      if (m.length !== 65) return c.fermer(4003);
      const abonnee = c.abos.get(hex(m.subarray(17, 33)))?.l === lecteur(m.subarray(33));
      c.envoyer(abonnee && this.appels ? cat([0x87], m.subarray(1, 17), new TextEncoder().encode(JSON.stringify(RELAIS))) : cat([0x83], m.subarray(1, 17), [abonnee ? 8 : 1]));
    } else if (m[0] === 0x05 || m[0] === 0x06 || m[0] === 0x07) {
      const sorte = (["creer", "poser_point", "lire_point"] as const)[m[0] - 5]!;
      this.requetes.push(sorte);
      const r = this.retenues.get(sorte);
      if (r !== undefined) r.r.vues++;
      if (r?.mode === "echec") return c.fermer(1006);
      if (r?.mode === "pleine") return c.envoyer(cat([0x83], m.subarray(1, 17), [2]));
      if (r?.mode === "inconnue") return c.envoyer(cat([0x83], m.subarray(1, 17), [1]));
      const repondre = () => {
        const x = this.repondre(m);
        if (x === null) c.fermer(4003);
        else c.envoyer(x);
      };
      if (r === undefined) repondre();
      else void r.porte.then(repondre);
    } else if (m[0] === 0x01) {
      const n = (m[1]! << 8) | m[2]!;
      for (let i = 0; i < n; i++) {
        const o = 3 + i * 56;
        const id = m.subarray(o, o + 16);
        const boite = hex(id);
        const x = this.boites.get(boite);
        const l = lecteur(m.subarray(o + 16, o + 48));
        if (x === undefined || !x.lecteurs.has(l)) {
          c.envoyer(cat([0x84], id));
          continue;
        }
        if (c.abos.has(boite)) return c.fermer(4003);
        const depuis = Math.max(x.lecteurs.get(l)!, Math.min(lireU64(m, o + 48), x.rang));
        if (depuis < x.trou) c.envoyer(cat([0x86], id));
        for (const [r, t] of [...x.trames].sort((a, b) => a[0] - b[0])) if (r > depuis) c.envoyer(cat([0x81], id, u64(r), t));
        c.abos.set(boite, { l, curseur: x.rang });
        c.envoyer(cat([0x85], id, u64(x.rang)));
      }
    } else if (m[0] === 0x02) {
      if (this.perdreDepots) return;
      const id = m.subarray(1, 17);
      const k = m[49]!;
      const trames = couper(m.subarray(50));
      if (k < 1 || k > 16 || trames.length !== k) return c.fermer(4003);
      const { boite, v } = boiteDe(m.subarray(17, 49));
      const x = this.boites.get(boite);
      if (x === undefined || x.v !== v) return c.envoyer(cat([0x83], id, [1]));
      if (this.refuserTrames) return c.envoyer(cat([0x83], id, [3]));
      if (this.pleine) return c.envoyer(cat([0x83], id, [2]));
      const der = x.depots.get(hex(id));
      if (der !== undefined && x.trames.has(der)) return c.envoyer(cat([0x82], id, u64(der - k + 1)));
      this.depots.push({ boite, trames });
      // Accusé avant la remise en direct, comme le serveur.
      const premier = x.rang + 1;
      x.depots.set(hex(id), x.rang + k);
      if (this.perdreAccuses) return void this.ranger(boite, trames, c);
      c.envoyer(cat([0x82], id, u64(premier)));
      this.ranger(boite, trames);
    } else if (m[0] === 0x03) {
      const x = this.boites.get(hex(m.subarray(1, 17)));
      const l = lecteur(m.subarray(17, 49));
      if (!x?.lecteurs.has(l)) return;
      const r = Math.min(lireU64(m, 49), x.rang);
      if (r <= x.lecteurs.get(l)!) return;
      x.lecteurs.set(l, r);
      this.effacerLus(x);
    }
  }
}

/**
 * Fenêtre simulée pour le transport (environnement node) : `online` sur `globalThis`, `document`
 * avec `visibilityState` ; `montrer(false)` cache la page, `montrer(true)` la remontre. À poser
 * avec `vi.stubGlobal` (retiré par `vi.unstubAllGlobals`).
 */
export function fausseFenetre(): { fenetre: EventTarget; document: EventTarget & { visibilityState: string }; montrer: (v: boolean) => void } {
  const fenetre = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  return {
    fenetre,
    document,
    montrer(v) {
      document.visibilityState = v ? "visible" : "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    },
  };
}
