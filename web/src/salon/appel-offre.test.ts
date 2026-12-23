// Droits d'appel (conception des appels §5.1, D42-66) : rien présenté d'abord ; un seul jeton
// d'appel (campagne d'essais du 6 décembre, n° 30) seulement sur 402, rendu au portefeuille si le
// serveur le refuse ; sinon la sonde gratuite, qui n'ouvre rien : la fenêtre gratuite ne part
// qu'au premier décroché (n° 8), par relaisGratuit.
import { describe, expect, it } from "vitest";
import { droitAppel, erreurAppel, relaisGratuit, type DemandeRelais, type SondeAppel } from "./appel-offre";
import { AttenteAppel, TropDAppels } from "./appel";
import type { Relais } from "../appel/relais";
import { SalonError } from "./api";
import type { JetonAppel } from "../paiement/jetons";

const RELAIS: Relais = { urls: ["turn:turn.example:3478?transport=udp"], username: "1:00", credential: "x", ttlS: 60, gratuit: false, attenteS: 0 };
const GRATUIT: Relais = { ...RELAIS, ttlS: 120, gratuit: true, attenteS: 1920 };

type Vu = { jetonAnonyme?: string; gratuit?: boolean };

/** Jeton d'appel dont chaque retour au portefeuille est compté. */
function jeton(v: string): JetonAppel & { rendus: number } {
  const j = { jeton: v, rendus: 0, rendre: async () => void j.rendus++ };
  return j;
}

/** Faux serveur : droit payant si `paye`, jeton accepté s'il vaut « J » ; sonde : gratuit possible (120 s) sauf `sonde` levée. */
function serveur(o: { paye?: boolean; gratuit?: () => Relais; sonde?: () => { gratuit: boolean; ttlS: number } } = {}) {
  const vus: Vu[] = [];
  let sondes = 0;
  const demander: DemandeRelais = async (d) => {
    vus.push(d);
    if (d.gratuit) return (o.gratuit ?? (() => GRATUIT))();
    if (o.paye) return RELAIS;
    if (d.jetonAnonyme === "J") return RELAIS;
    if (d.jetonAnonyme !== undefined) throw new SalonError(400, "bad_request");
    throw new SalonError(402, "offre_requise");
  };
  const sonder: SondeAppel = async () => {
    sondes++;
    return (o.sonde ?? (() => ({ gratuit: true, ttlS: 120 })))();
  };
  return { vus, demander, sonder, sondes: () => sondes };
}

describe("droitAppel : payant, jeton d'appel, puis sonde gratuite", () => {
  it("droit payant déjà pris par ce siège : aucun jeton, aucune sonde", async () => {
    const s = serveur({ paye: true });
    let pris = 0;
    expect(await droitAppel(s.demander, s.sonder, async () => (pris++, jeton("J")))).toEqual({ relais: RELAIS, ttlS: 0, limiteJour: null });
    expect([s.vus, pris, s.sondes()]).toEqual([[{}], 0, 0]);
  });

  it("402 avec un pass : UN jeton d'appel, puis la même demande avec lui (fenêtre gratuite intacte)", async () => {
    const s = serveur();
    const j = jeton("J");
    expect((await droitAppel(s.demander, s.sonder, async () => j)).relais).toBe(RELAIS);
    expect(s.vus).toEqual([{}, { jetonAnonyme: "J" }]);
    expect([j.rendus, s.sondes()]).toEqual([0, 0]);
  });

  it("coupure pendant que le jeton est présenté : il a pu être dépensé, jamais rendu ni rejoué", async () => {
    const j = jeton("J");
    let demandes = 0;
    const demander: DemandeRelais = async (d) => {
      demandes++;
      if (d.jetonAnonyme) throw new TypeError("reseau");
      throw new SalonError(402, "offre_requise");
    };
    await expect(droitAppel(demander, serveur().sonder, async () => j)).rejects.toThrow("reseau");
    expect([j.rendus, demandes]).toEqual([0, 2]);
  });

  it("402 sans pass : sonde seulement, aucune demande gratuite (la fenêtre part au premier décroché)", async () => {
    const s = serveur();
    expect(await droitAppel(s.demander, s.sonder, async () => null)).toEqual({ relais: null, ttlS: 120, limiteJour: null });
    expect(s.vus).toEqual([{}]);
    expect(s.sondes()).toBe(1);
  });

  it("jeton invalide : jeté, puis sonde ; portefeuille illisible : comme sans pass", async () => {
    const s = serveur();
    const faux = jeton("faux");
    expect((await droitAppel(s.demander, s.sonder, async () => faux)).relais).toBeNull();
    expect(s.vus).toEqual([{}, { jetonAnonyme: "faux" }]);
    expect(faux.rendus).toBe(0);
    const c = serveur();
    const d = await droitAppel(c.demander, c.sonder, async () => {
      throw new Error("idb");
    });
    expect(d.relais).toBeNull();
  });

  it("plafond du jour atteint (5 avec Plus, 20 avec Pro) : dit, puis gratuit", async () => {
    const s = serveur();
    expect(await droitAppel(s.demander, s.sonder, async () => ({ limite: 5 }))).toEqual({ relais: null, ttlS: 120, limiteJour: 5 });
    expect(s.vus).toEqual([{}]);
  });

  it("droit payant pris entre-temps (sonde : payant) : identifiants sans jeton", async () => {
    let n = 0;
    const demander: DemandeRelais = async () => {
      if (n++ === 0) throw new SalonError(402, "offre_requise");
      return RELAIS;
    };
    const d = await droitAppel(demander, async () => ({ gratuit: false, ttlS: 0 }), async () => null);
    expect(d.relais).toBe(RELAIS);
  });

  it("attente en cours ou appel gratuit qui finit : AttenteAppel avec les secondes du serveur", async () => {
    const a = serveur({
      sonde: () => {
        throw new SalonError(429, "appel_attente", undefined, 1234);
      },
    });
    const e = await droitAppel(a.demander, a.sonder, async () => null).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AttenteAppel);
    expect([(e as AttenteAppel).secondes, (e as AttenteAppel).finit]).toEqual([1234, false]);
    const b = serveur({
      sonde: () => {
        throw new SalonError(429, "appel_se_termine", undefined, 1805);
      },
    });
    const f = await droitAppel(b.demander, b.sonder, async () => null).catch((x: unknown) => x);
    expect((f as AttenteAppel).finit).toBe(true);
  });

  it("trop de requêtes : TropDAppels avec la durée ; autre erreur telle quelle, sans jeton", async () => {
    let pris = 0;
    const e = await droitAppel(
      async () => {
        throw new SalonError(429, "rate", undefined, 3600);
      },
      async () => ({ gratuit: true, ttlS: 120 }),
      async () => (pris++, jeton("J")),
    ).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(TropDAppels);
    expect((e as TropDAppels).secondes).toBe(3600);
    expect(pris).toBe(0);
    const err = new SalonError(404, "not_found");
    await expect(
      droitAppel(
        async () => {
          throw err;
        },
        async () => ({ gratuit: true, ttlS: 120 }),
      ),
    ).rejects.toBe(err);
  });
});

describe("relaisGratuit", () => {
  it("demande gratuite (ouvre la fenêtre du salon) ; refus traduits", async () => {
    const s = serveur();
    expect(await relaisGratuit(s.demander)).toBe(GRATUIT);
    expect(s.vus).toEqual([{ gratuit: true }]);
    const t = serveur({
      gratuit: () => {
        throw new SalonError(429, "appel_attente", undefined, 30);
      },
    });
    await expect(relaisGratuit(t.demander)).rejects.toBeInstanceOf(AttenteAppel);
  });

  it("erreurAppel : 429 sans durée donne au moins 1 s ; autre code inchangé", () => {
    expect((erreurAppel(new SalonError(429, "appel_attente")) as AttenteAppel).secondes).toBe(60);
    const x = new SalonError(429, "autre");
    expect(erreurAppel(x)).toBe(x);
  });
});
