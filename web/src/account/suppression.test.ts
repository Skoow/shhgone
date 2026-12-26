// Suppression totale du compte (conception compte §21.12 « suppression simplifiée » ; décision du
// propriétaire du 28 novembre : l'offre payée part toujours avec le compte). Ordre exact : (a)
// révocation de chaque pass (rien d'autre à arrêter : un achat = une période, D42-44) ; puis
// (b) POST supprimer, l'appareil oublie le compte, (c) les pass et jetons quittent l'appareil ;
// enfin effacement de toutes les données du site sur l'appareil (toujours). Échec de (a) :
// rien n'est supprimé. Partages en cours (6 décembre, n° 10) : détruits AVANT tout, si la case est cochée.
import { describe, expect, it, vi } from "vitest";
import type { PassGarde } from "../paiement/pass";
import { ErreurPartages, ErreurPass, supprimerTout, type Progres } from "./suppression";

async function tout(it: AsyncIterable<Progres>): Promise<Progres[]> {
  const out: Progres[] = [];
  for await (const p of it) out.push(p);
  return out;
}

const pass = (id: string, moyen: PassGarde["moyen"], n: number): PassGarde => ({ id, pass: new Uint8Array(32).fill(n), offre: moyen === "offert" ? "pro" : "plus", jours: 30, moyen, enAttente: false, cree: n });

describe("supprimerTout", () => {
  function deps(passes: PassGarde[] = []) {
    const log: string[] = [];
    return {
      log,
      d: {
        avant: vi.fn(async () => void log.push("avant")),
        passes: vi.fn(async () => passes),
        revoquer: vi.fn(async (p: Uint8Array) => (log.push(`revoquer ${p[0]}`), "ok" as "ok" | "erreur")),
        supprimerIdentites: vi.fn(async () => void log.push("identités")),
        supprimerCompte: vi.fn(async () => (log.push("supprimer"), 2)),
        oublierCompte: vi.fn(async () => void log.push("oublier compte")),
        oublierPass: vi.fn(async (ids: readonly string[]) => void log.push(`oublier pass ${ids.join(",")}`)),
        effacerAppareil: vi.fn(async () => void log.push("effacer appareil")),
      },
    };
  }

  it("sans offre payée : ordre exact ; fin : salons fermés ; aucune requête de pass", async () => {
    const { d, log } = deps();
    const p = await tout(supprimerTout(d));
    expect(log).toEqual(["avant", "identités", "supprimer", "oublier compte", "effacer appareil"]);
    expect(p).toEqual([{ etape: "compte" }, { etape: "fini", salonsFermes: 2 }]);
    expect(d.revoquer).not.toHaveBeenCalled();
  });

  it("avec deux pass payés et un accès offert : pass révoqués (rien d'autre), PUIS compte supprimé, puis pass effacés", async () => {
    const { d, log } = deps([pass("A", "carte", 1), pass("B", "offert", 2), pass("C", "carte", 3)]);
    const p = await tout(supprimerTout(d));
    expect(log).toEqual(["avant", "revoquer 1", "revoquer 2", "revoquer 3", "identités", "supprimer", "oublier compte", "oublier pass A,B,C", "effacer appareil"]);
    expect(p).toEqual([{ etape: "pass" }, { etape: "compte" }, { etape: "fini", salonsFermes: 2 }]);
  });

  it("révocation impossible (réseau, serveur) : rien n'est supprimé, ErreurPass ; les pass suivants ne sont pas touchés", async () => {
    const { d, log } = deps([pass("A", "carte", 1), pass("B", "offert", 2)]);
    d.revoquer.mockResolvedValueOnce("erreur");
    await expect(tout(supprimerTout(d))).rejects.toBeInstanceOf(ErreurPass);
    expect(log).toEqual(["avant"]);
    expect(d.revoquer).toHaveBeenCalledTimes(1);
    expect(d.supprimerCompte).not.toHaveBeenCalled();
    expect(d.oublierCompte).not.toHaveBeenCalled();
    expect(d.oublierPass).not.toHaveBeenCalled();
    expect(d.effacerAppareil).not.toHaveBeenCalled();
  });

  it("réessai après un échec : la révocation reprend depuis le début (idempotente), puis tout part", async () => {
    const { d, log } = deps([pass("A", "carte", 1)]);
    d.revoquer.mockResolvedValueOnce("erreur");
    await expect(tout(supprimerTout(d))).rejects.toBeInstanceOf(ErreurPass);
    log.length = 0;
    await tout(supprimerTout(d));
    expect(log).toEqual(["avant", "revoquer 1", "identités", "supprimer", "oublier compte", "oublier pass A", "effacer appareil"]);
  });

  it("refus avant (attente après une récupération, réseau) : rien n'est supprimé, aucun pass touché", async () => {
    const { d, log } = deps([pass("A", "carte", 1)]);
    d.avant.mockRejectedValueOnce(Object.assign(new Error("attente"), { code: "attente" }));
    await expect(tout(supprimerTout(d))).rejects.toThrow("attente");
    expect(log).toEqual([]);
    expect(d.supprimerCompte).not.toHaveBeenCalled();
  });

  it("identités ajoutées pas supprimées : le compte reste, l'erreur passe", async () => {
    const { d, log } = deps();
    d.supprimerIdentites.mockRejectedValueOnce(new Error("reseau"));
    await expect(tout(supprimerTout(d))).rejects.toThrow("reseau");
    expect(log).toEqual(["avant"]);
  });

  it("refus du serveur : le compte reste ouvert sur l'appareil, l'erreur passe", async () => {
    const { d, log } = deps();
    d.supprimerCompte.mockRejectedValueOnce(Object.assign(new Error("recent"), { code: "recent" }));
    await expect(tout(supprimerTout(d))).rejects.toThrow("recent");
    expect(log).toEqual(["avant", "identités"]);
    expect(d.oublierCompte).not.toHaveBeenCalled();
  });

  // Décision du propriétaire du 6 décembre (campagne d'essais, n° 10).
  it("case « Supprimer aussi mes partages en cours » cochée : partages détruits AVANT les pass et le compte", async () => {
    const { d, log } = deps([pass("A", "carte", 1)]);
    const detruirePartages = vi.fn(async () => (log.push("partages"), 0));
    const p = await tout(supprimerTout({ ...d, detruirePartages }));
    expect(log).toEqual(["avant", "partages", "revoquer 1", "identités", "supprimer", "oublier compte", "oublier pass A", "effacer appareil"]);
    expect(p[0]).toEqual({ etape: "partages" });
  });

  it("un partage pas détruit : ErreurPartages, rien d'autre (ni pass révoqué, ni compte supprimé)", async () => {
    const { d, log } = deps([pass("A", "carte", 1)]);
    const detruirePartages = vi.fn(async () => (log.push("partages"), 2));
    const e = await tout(supprimerTout({ ...d, detruirePartages })).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErreurPartages);
    expect((e as ErreurPartages).echecs).toBe(2);
    expect(log).toEqual(["avant", "partages"]);
    expect(d.revoquer).not.toHaveBeenCalled();
    expect(d.supprimerCompte).not.toHaveBeenCalled();
    expect(d.effacerAppareil).not.toHaveBeenCalled();
  });

  it("case décochée (pas de detruirePartages) : aucune étape « partages »", async () => {
    const { d } = deps();
    expect((await tout(supprimerTout(d))).map((x) => x.etape)).toEqual(["compte", "fini"]);
  });
});
