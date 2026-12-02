// Droits d'appel (conception des appels §5.1, D42-66) : rien présenté d'abord ; jeton anonyme
// seulement sur 402 ; sinon la demande gratuite, seule à ouvrir la fenêtre gratuite du salon.
import { describe, expect, it } from "vitest";
import { relaisAppel, type DemandeRelais } from "./appel-offre";
import { AttenteAppel } from "./appel";
import { SalonError, type Relais } from "./api";

const RELAIS: Relais = { urls: ["turn:turn.example:3478?transport=udp"], username: "1:00", credential: "x", ttlS: 60, gratuit: false, attenteS: 0 };
const GRATUIT: Relais = { ...RELAIS, ttlS: 120, gratuit: true, attenteS: 1920 };

type Vu = { jetonAnonyme?: string; gratuit?: boolean };

/** Faux serveur : droit payant si `paye`, jeton accepté s'il vaut « J », gratuit sinon (ou `gratuit` levé). */
function serveur(o: { paye?: boolean; gratuit?: () => Relais } = {}) {
  const vus: Vu[] = [];
  const demander: DemandeRelais = async (d) => {
    vus.push(d);
    if (d.gratuit) return (o.gratuit ?? (() => GRATUIT))();
    if (o.paye) return RELAIS;
    if (d.jetonAnonyme === "J") return RELAIS;
    if (d.jetonAnonyme !== undefined) throw new SalonError(400, "bad_request");
    throw new SalonError(402, "offre_requise");
  };
  return { vus, demander };
}

describe("relaisAppel : payant, jeton, puis gratuit", () => {
  it("droit payant déjà pris par ce siège : aucun jeton, rien de gratuit", async () => {
    const s = serveur({ paye: true });
    let jetons = 0;
    expect(await relaisAppel(s.demander, async () => (jetons++, "J"))).toBe(RELAIS);
    expect([s.vus, jetons]).toEqual([[{}], 0]);
  });

  it("402 avec un pass : un jeton, puis la même demande avec lui (la fenêtre gratuite n'est pas touchée)", async () => {
    const s = serveur();
    expect(await relaisAppel(s.demander, async () => "J")).toBe(RELAIS);
    expect(s.vus).toEqual([{}, { jetonAnonyme: "J" }]);
  });

  it("402 sans pass, ou jeton refusé : demande gratuite", async () => {
    const a = serveur();
    expect(await relaisAppel(a.demander, async () => null)).toBe(GRATUIT);
    expect(a.vus).toEqual([{}, { gratuit: true }]);
    const b = serveur();
    expect(await relaisAppel(b.demander, async () => "faux")).toBe(GRATUIT);
    expect(b.vus).toEqual([{}, { jetonAnonyme: "faux" }, { gratuit: true }]);
    // Portefeuille illisible : comme sans pass.
    const c = serveur();
    expect(
      await relaisAppel(c.demander, async () => {
        throw new Error("idb");
      }),
    ).toBe(GRATUIT);
  });

  it("attente en cours : AttenteAppel avec les secondes dites par le serveur", async () => {
    const s = serveur({
      gratuit: () => {
        throw new SalonError(429, "appel_attente", undefined, 1234);
      },
    });
    const e = await relaisAppel(s.demander, async () => null).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AttenteAppel);
    expect((e as AttenteAppel).secondes).toBe(1234);
  });

  it("autre erreur (404, 429 limit, réseau) : rendue telle quelle, sans jeton de plus", async () => {
    let jetons = 0;
    const err = new SalonError(429, "limit", undefined, 3600);
    await expect(
      relaisAppel(
        async () => {
          throw err;
        },
        async () => (jetons++, "J"),
      ),
    ).rejects.toBe(err);
    expect(jetons).toBe(0);
    const limite = serveur({
      gratuit: () => {
        throw err;
      },
    });
    await expect(relaisAppel(limite.demander, async () => null)).rejects.toBe(err);
  });
});
