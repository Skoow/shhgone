// Boîtes simulées, pour les tests seulement : routes HTTP (POST /api/boxes, PUT /api/boxes/point,
// POST /api/boxes/point/read) et WebSocket (GET /api/boxes/ws), mêmes formes et mêmes règles que
// server/internal/boites (boîte tirée du jeton d'écriture, lecteurs gardés par empreinte, rattrapage
// depuis max(curseur du lecteur, depuis), trou au rattrapage et en direct, dépôt rejoué reconnu tant
// que sa dernière trame est gardée, acquittement borné au dernier rang, trames lues par tous
// effacées, point de plus haute époque). Un message par code, dans `recevoir`.
// Messages remis dans l'ordre par des microtâches (horloge simulée de vitest comprise).
import { createHash } from "node:crypto";

type Bytes = Uint8Array<ArrayBuffer>;
type Cnx = { envoyer: (m: Uint8Array) => void; abos: Map<string, { l: string; curseur: number }>; fermer: (code: number) => void };
/** `depots` : id du dépôt → rang de sa dernière trame. */
type Boite = { v: string; trames: Map<number, Uint8Array>; rang: number; trou: number; lecteurs: Map<string, number>; point: { epoque: number; point: Uint8Array } | null; depots: Map<string, number> };

const TRAME = 4140;
const sha = (...p: (Uint8Array | string)[]) => new Uint8Array(createHash("sha256").update(Buffer.concat(p.map((x) => Buffer.from(x as Uint8Array)))).digest());
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const u64 = (n: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n));
  return b;
};
const lireU64 = (b: Uint8Array, o: number) => Number(new DataView(b.buffer, b.byteOffset).getBigUint64(o));
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x])) as Bytes;
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, "base64url"));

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
  /** Requêtes HTTP des boîtes (méthode et route). */
  readonly requetes: string[] = [];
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
  /** Jeton `demande` accepté (dépensé) ; par défaut, tout jeton non vide. */
  depenser: (jeton: string) => boolean = (j) => j !== "";
  private readonly connexions = new Set<Cnx>();

  /** Trames effacées par l'âge (rétention de 30 jours) : `trou` au rang le plus haut ; 0x86 au prochain dépôt remis en direct à qui ne les a pas eues. */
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

  /** Réponse d'une route des boîtes (`route` après /api/), sinon null. */
  http(route: string, init: RequestInit): Response | null {
    if (!route.startsWith("boxes")) return null;
    this.requetes.push(`${init.method} ${route}`);
    const ok = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
    const non = (status: number, error: string) => new Response(JSON.stringify({ error }), { status });
    if (route === "boxes") {
      const b = JSON.parse(init.body as string) as { ecriture: string; lecteurs: string[]; jeton?: string };
      const { boite, v } = boiteDe(unb64(b.ecriture));
      let x = this.boites.get(boite);
      if (x === undefined) {
        if (b.jeton === undefined || !this.depenser(b.jeton)) return non(403, "jeton");
        x = { v, trames: new Map(), rang: 0, trou: 0, lecteurs: new Map(), point: null, depots: new Map() };
        this.boites.set(boite, x);
      }
      const ls = b.lecteurs.map((l) => lecteur(unb64(l)));
      for (const l of [...x.lecteurs.keys()]) if (!ls.includes(l)) x.lecteurs.delete(l);
      for (const l of ls) if (!x.lecteurs.has(l)) x.lecteurs.set(l, x.rang);
      this.effacerLus(x);
      return ok({ boite: b64(Buffer.from(boite, "hex")) });
    }
    if (route === "boxes/point") {
      const c = new Uint8Array(init.body as Uint8Array);
      const x = this.boites.get(boiteDe(c.subarray(0, 32)).boite);
      if (x === undefined) return non(404, "not_found");
      const epoque = lireU64(c, 32);
      if (c.length !== 40 + 65536) return non(400, "bad_request");
      if (x.point !== null && epoque <= x.point.epoque) return non(409, "perime");
      x.point = { epoque, point: c.slice(40) };
      return ok({});
    }
    if (route === "boxes/point/read") {
      const x = this.boites.get(boiteDe(unb64((JSON.parse(init.body as string) as { ecriture: string }).ecriture)).boite);
      if (x?.point == null) return non(404, "not_found");
      return new Response(cat(u64(x.point.epoque), x.point.point), { status: 200 });
    }
    return non(404, "not_found");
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
    if (m[0] === 0x01) {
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
        if (c.abos.has(boite)) throw new Error("abonnement_en_double");
        const depuis = Math.max(x.lecteurs.get(l)!, Math.min(lireU64(m, o + 48), x.rang));
        if (depuis < x.trou) c.envoyer(cat([0x86], id));
        for (const [r, t] of [...x.trames].sort((a, b) => a[0] - b[0])) if (r > depuis) c.envoyer(cat([0x81], id, u64(r), t));
        c.abos.set(boite, { l, curseur: x.rang });
        c.envoyer(cat([0x85], id));
      }
    } else if (m[0] === 0x02) {
      if (this.perdreDepots) return;
      const id = m.subarray(1, 17);
      const k = m[49]!;
      const trames = Array.from({ length: k }, (_, i) => m.slice(50 + i * TRAME, 50 + (i + 1) * TRAME));
      if (m.length !== 50 + k * TRAME) throw new Error("depot_invalide");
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
