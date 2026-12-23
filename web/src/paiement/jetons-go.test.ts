// D42-81, D42-97 : jetons de 10 Mo envoyés (10 240 = 100 Go). k jetons
// pris d'abord dans le portefeuille, le reste obtenu en une seule demande ; Go restants estimés
// sur l'appareil (dernier état lu, sans nouvelle requête) ; refus détaillé (GoManquants).
import { constants, createPrivateKey, privateDecrypt } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { b64u, unb64u } from "../engine/pure";
import { JETONS_PAR_PAIEMENT } from "../transfer/api";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { lireEtat, type Net } from "./api";
import { offreGardee } from "./disponibles";
import { formulesDisponibles, GoManquants, jetonsRestantsLocal, JETONS_MAX_LOT, JETONS_PAR_LOT, prendreJeton, prendreJetons, reapprovisionner } from "./jetons";
import { garder, garderJeton, lireJetons, nouvelId, tirerPass } from "./pass";

const PP = JSON.parse(readFileSync(new URL("../../../engine/vectors/privacypass.json", import.meta.url), "utf8"));
const sk = createPrivateKey({ key: Buffer.from(PP.sk_pkcs8_hex, "hex"), format: "der", type: "pkcs8" });
const MAINTENANT = new Date("2026-11-20T10:00:00Z");
const SPKI = b64u(Buffer.from(PP.spki_hex, "hex") as unknown as Uint8Array<ArrayBuffer>);
const rep = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

/** Faux serveur : `go` Go restants ce mois-ci (réserve réelle), état avec jetons_restants et recharge. */
function serveur(go: number, statut: Record<string, unknown> = {}) {
  const lots: number[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === "/api/payment/status") return rep({ v: 1, etat: "payee", offre: "plus", fin: "2027-11-20", droits: [], jetons_restants: go, recharge: "2026-12-20", ...statut });
    if (path === "/api/payment/tokens/keys") return rep({ v: 1, emetteur: PP.issuer_name, cles: [{ jour: "2026-11-20", offre: "plus", spki: SPKI }] });
    if (path === "/api/payment/tokens") {
      const { requetes } = JSON.parse(init.body as string) as { requetes: string[] };
      lots.push(requetes.length);
      if (go < requetes.length) return rep({ error: "aucun_jeton" }, 409);
      go -= requetes.length;
      return rep({ offre: "plus", reponses: requetes.map((r) => b64u(new Uint8Array(privateDecrypt({ key: sk, padding: constants.RSA_NO_PADDING }, unb64u(r).slice(3))))) });
    }
    return rep({ error: "not_found" }, 404);
  }) as unknown as typeof globalThis.fetch;
  return { n: { origin: "https://shhgone.test", fetch } as Net, lots };
}

const SANS_RESEAU: Net = { origin: "https://shhgone.test", fetch: (async () => rep({ error: "not_found" }, 404)) as unknown as typeof globalThis.fetch };

async function avecPass(idb: IDBFactory) {
  await garder(idb, { id: nouvelId(), pass: tirerPass(), offre: "plus", jours: 365, moyen: "crypto", enAttente: false, cree: 1 });
}

describe("D42-81 : état du pass, Go restants", () => {
  it("lireEtat : jetons_restants et recharge lus ; valeurs invalides ignorées", async () => {
    const pass = tirerPass();
    expect(await lireEtat(pass, serveur(97).n)).toMatchObject({ jetonsRestants: 97, recharge: "2026-12-20" });
    for (const bad of [{ jetons_restants: -1 }, { jetons_restants: 1.5 }, { recharge: "20 décembre" }, { jetons_restants: "97" }]) {
      const e = await lireEtat(pass, serveur(97, bad).n);
      expect(e).not.toBeNull();
      expect(e!.jetonsRestants).toBeUndefined();
    }
  });

  it("lireEtat (campagne d'essais du 6 décembre) : jetons du jour, premier jour et accès offert lus ; valeurs invalides ignorées", async () => {
    const pass = tirerPass();
    expect(await lireEtat(pass, serveur(97, { jetons_jour_restants: 12, debut: "2026-11-04", offert: true }).n)).toMatchObject({ jetonsJour: 12, debut: "2026-11-04", offert: true });
    const e = await lireEtat(pass, serveur(97, { jetons_jour_restants: -1, debut: "4 novembre", offert: "oui" }).n);
    expect(e).not.toBeNull();
    expect(e!.jetonsJour).toBeUndefined();
    expect(e!.debut).toBeUndefined();
    expect(e!.offert).toBeUndefined();
  });

  it("jetonsRestantsLocal : sans pass ni état, rien ; ensuite état lu + jetons valables du portefeuille, sans requête", async () => {
    const idb = fakeIndexedDB();
    expect(await jetonsRestantsLocal(idb, "plus", MAINTENANT)).toBeNull();
    await avecPass(idb);
    const { n, lots } = serveur(100);
    expect(await formulesDisponibles(idb, n, MAINTENANT)).toEqual(["plus"]);
    expect(await jetonsRestantsLocal(idb, "plus", MAINTENANT)).toEqual({ reste: 100, recharge: "2026-12-20", prochaine: "2026-12-20" });
    await garderJeton(idb, { jeton: "a".repeat(472), offre: "plus", jour: "2026-11-20", obtenu: 1 });
    await garderJeton(idb, { jeton: "b".repeat(472), offre: "plus", jour: "2026-11-17", obtenu: 1 }); // trop vieux : pas compté
    await garderJeton(idb, { jeton: "c".repeat(472), offre: "pro", jour: "2026-11-20", obtenu: 1 }); // autre formule
    expect(await jetonsRestantsLocal(idb, "plus", MAINTENANT)).toEqual({ reste: 101, recharge: "2026-12-20", prochaine: "2026-12-20" });
    // Remise à neuf passée depuis la lecture : état périmé, rien n'est affiché.
    expect(await jetonsRestantsLocal(idb, "plus", new Date("2026-12-20T00:00:01Z"))).toBeNull();
    expect(lots).toEqual([]);
  });

  it("offreGardee (D42-91, cadran de la page Partages) : dernier état gardé seulement, aucune requête ; Pro avant Plus ; échue : rien", async () => {
    const idb = fakeIndexedDB();
    expect(await offreGardee(idb, MAINTENANT)).toBeNull();
    await avecPass(idb);
    expect(await offreGardee(idb, MAINTENANT)).toBeNull(); // état jamais lu ici : rien (et aucune lecture)
    await formulesDisponibles(idb, serveur(100).n, MAINTENANT);
    expect(await offreGardee(idb, MAINTENANT)).toBe("plus");
    expect(await offreGardee(idb, new Date("2027-11-20T00:00:01Z"))).toBeNull(); // fin atteinte
    await garder(idb, { id: nouvelId(), pass: tirerPass(), offre: "pro", jours: 30, moyen: "crypto", enAttente: false, cree: 1 });
    await formulesDisponibles(idb, serveur(100, { offre: "pro" }).n, MAINTENANT);
    expect(await offreGardee(idb, MAINTENANT)).toBe("pro");
  });
});

describe("D42-81 : prendreJetons", () => {
  it("k jetons : d'abord le portefeuille, le reste en UNE demande ; Go restants décomptés ; rendre les remet", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, lots } = serveur(100);
    await formulesDisponibles(idb, n, MAINTENANT);
    await garderJeton(idb, { jeton: "a".repeat(472), offre: "plus", jour: "2026-11-20", obtenu: 1 });
    const lot = await prendreJetons(idb, "plus", 5, n, MAINTENANT);
    expect(lot.jetons).toHaveLength(5);
    expect(lot.jetons[0]).toBe("a".repeat(472));
    expect(new Set(lot.jetons).size).toBe(5);
    expect(lots).toEqual([4]);
    expect(await lireJetons(idb)).toEqual([]);
    expect(await jetonsRestantsLocal(idb, "plus", MAINTENANT)).toEqual({ reste: 96, recharge: "2026-12-20", prochaine: "2026-12-20" });
    await lot.rendre();
    expect((await lireJetons(idb)).map((j) => j.jeton).sort()).toEqual([...lot.jetons].sort());
  });

  it("deux prises au même instant (deux onglets) : jamais le même jeton", async () => {
    const idb = fakeIndexedDB();
    for (let i = 0; i < 10; i++) await garderJeton(idb, { jeton: String(i).repeat(472), offre: "plus", jour: "2026-11-20" });
    const lots = await Promise.all([0, 1].map(() => prendreJetons(idb, "plus", 3, SANS_RESEAU, MAINTENANT)));
    expect(new Set(lots.flatMap((l) => l.jetons)).size).toBe(6);
    expect(await lireJetons(idb)).toHaveLength(4);
  });

  it("réserve insuffisante : GoManquants (besoin, reste, date) ; jetons déjà pris remis", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, lots } = serveur(3);
    await formulesDisponibles(idb, n, MAINTENANT);
    await garderJeton(idb, { jeton: "a".repeat(472), offre: "plus", jour: "2026-11-20", obtenu: 1 });
    const e = await prendreJetons(idb, "plus", 5, n, MAINTENANT).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GoManquants);
    expect((e as Error).message).toBe("aucun_jeton");
    expect(e).toMatchObject({ offre: "plus", besoin: 5, reste: 4, recharge: "2026-12-20" });
    expect(lots).toEqual([]); // 3 Go restants selon l'état lu : aucune demande de 4, vouée au refus
    expect((await lireJetons(idb)).map((j) => j.jeton)).toEqual(["a".repeat(472)]);
  });

  it("estimation contredite par le refus (Go dépensés sur un autre appareil) : aucun chiffre affiché", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    await formulesDisponibles(idb, serveur(100).n, MAINTENANT); // état lu : 100 Go
    const e = await prendreJetons(idb, "plus", 5, serveur(2).n, MAINTENANT).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GoManquants);
    expect(e).toMatchObject({ besoin: 5, reste: null, recharge: null });
  });

  it("lot ramené aux Go restants : 1 Go → une demande d'un jeton (pas un lot entier refusé) ; 0 Go → aucune demande", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, lots } = serveur(1);
    await formulesDisponibles(idb, n, MAINTENANT);
    expect(JETONS_PAR_LOT).toBeGreaterThan(1);
    expect((await prendreJeton(idb, "plus", n, MAINTENANT)).jeton).toMatch(/^[A-Za-z0-9_-]{472}$/);
    expect(lots).toEqual([1]);
    expect(await jetonsRestantsLocal(idb, "plus", MAINTENANT)).toEqual({ reste: 0, recharge: "2026-12-20", prochaine: "2026-12-20" });
    await expect(prendreJeton(idb, "plus", n, MAINTENANT)).rejects.toThrow("aucun_jeton");
    expect(await reapprovisionner(idb, "plus", n, MAINTENANT)).toBe(0);
    expect(lots).toEqual([1]); // aucune demande de plus
  });

  it("remise à neuf le jour où l'offre s'arrête : pas de prochaine remise à neuf, ni de date dans le refus", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n } = serveur(0, { fin: "2026-12-20" });
    await formulesDisponibles(idb, n, MAINTENANT);
    expect(await jetonsRestantsLocal(idb, "plus", MAINTENANT)).toEqual({ reste: 0, recharge: "2026-12-20", prochaine: null });
    const e = await prendreJetons(idb, "plus", 2, n, MAINTENANT).catch((x: unknown) => x);
    expect(e).toMatchObject({ besoin: 2, reste: 0, recharge: null });
  });

  it("nombre hors bornes (0, plus que JETONS_MAX_LOT, non entier) : refusé sans requête", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, lots } = serveur(100);
    for (const k of [0, JETONS_MAX_LOT + 1, 1.5]) await expect(prendreJetons(idb, "plus", k, n, MAINTENANT)).rejects.toThrow("aucun_jeton");
    expect(lots).toEqual([]);
    expect(JETONS_MAX_LOT).toBe(JETONS_PAR_PAIEMENT); // = share.JetonsParPaiement (≤ paiement.MaxRequetes)
  });
});
