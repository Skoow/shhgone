// Portefeuille de jetons (conception du paiement §7) : formules disponibles d'après le serveur,
// jeton gardé d'abord, sinon un lot obtenu en aveugle (signé ici par node:crypto, RSA brut sur la
// clé de test des vecteurs), gardé chiffré ; jetons d'une clé trop vieille jetés. S16 : lot
// demandé en avance, à une heure tirée au hasard, et jetons « mûrs » dépensés d'abord.
import { constants, createPrivateKey, privateDecrypt } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { b64u, unb64u } from "../engine/pure";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { lireCles, type Net } from "./api";
import {
  DELAI_MAX_MS,
  DELAI_MIN_MS,
  JETONS_PAR_LOT,
  MUR_MS,
  clesVerifiees,
  delaiAleatoire,
  formulesDisponibles,
  jetonValable,
  planifierReapprovisionnement,
  GoManquants,
  prendreJeton,
  prendreJetonAppel,
  reapprovisionnerAppel,
  prendreJetons,
  reapprovisionner,
  refusCles,
} from "./jetons";
import { garder, garderEtat, garderJeton, lireClesVues, lireEtatGarde, lireJetons, lirePasses, nouvelId, oublier, oublierEtat, tirerPass } from "./pass";

const PP = JSON.parse(readFileSync(new URL("../../../engine/vectors/privacypass.json", import.meta.url), "utf8"));
const sk = createPrivateKey({ key: Buffer.from(PP.sk_pkcs8_hex, "hex"), format: "der", type: "pkcs8" });
const MAINTENANT = new Date("2026-11-20T10:00:00Z");
const rep = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

const SPKI = b64u(Buffer.from(PP.spki_hex, "hex") as unknown as Uint8Array<ArrayBuffer>);
/** Une autre clé (342 octets) : le vecteur, un octet du module changé. */
const AUTRE = (() => {
  const b = Buffer.from(PP.spki_hex, "hex");
  b[200]! ^= 1;
  return b64u(b as unknown as Uint8Array<ArrayBuffer>);
})();
type Cle = { jour: string; offre: "plus" | "pro" | "appel"; spki: string };
const CLES: Cle[] = [{ jour: "2026-11-20", offre: "plus", spki: SPKI }];

function serveur(etat: "payee" | "revoquee" = "payee", reserve = 30, cles: Cle[] = CLES, o: { jour?: number; etatJson?: Record<string, unknown> } = {}) {
  const appels: string[] = [];
  let duJour = o.jour ?? Infinity;
  const fetch = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    appels.push(`${init.method} ${path}`);
    if (path === "/api/payment/status") return rep({ v: 1, etat, offre: "plus", fin: "2026-12-20", droits: [], ...o.etatJson });
    if (path === "/api/payment/tokens/keys") return rep({ v: 1, emetteur: PP.issuer_name, cles });
    if (path === "/api/payment/tokens") {
      const { requetes, usage } = JSON.parse(init.body as string) as { requetes: string[]; usage?: string };
      if (reserve < requetes.length) return rep({ error: "aucun_jeton" }, 409);
      if (duJour < requetes.length) return rep({ error: "limite_jour" }, 409);
      duJour -= requetes.length;
      reserve -= requetes.length;
      return rep({ offre: usage ?? "plus", reponses: requetes.map((r) => b64u(new Uint8Array(privateDecrypt({ key: sk, padding: constants.RSA_NO_PADDING }, unb64u(r).slice(3))))) });
    }
    return rep({ error: "not_found" }, 404);
  }) as unknown as typeof globalThis.fetch;
  return { n: { origin: "https://shhgone.test", fetch } as Net, appels };
}

async function avecPass(idb: IDBFactory) {
  await garder(idb, { id: nouvelId(), pass: tirerPass(), offre: "plus", jours: 30, moyen: "carte", enAttente: false, cree: 1 });
}

describe("portefeuille de jetons", () => {
  it("aucun pass : aucune formule, aucune requête", async () => {
    const { n, appels } = serveur();
    expect(await formulesDisponibles(fakeIndexedDB(), n, MAINTENANT)).toEqual([]);
    expect(appels).toEqual([]);
  });

  it("commande restée « en attente » sur l'appareil (page de retour fermée tôt), payée chez le serveur : rangée comme payée, état gardé", async () => {
    const idb = fakeIndexedDB();
    await garder(idb, { id: nouvelId(), pass: tirerPass(), offre: "plus", jours: 30, moyen: "carte", enAttente: true, cree: 1 });
    const { n, appels } = serveur();
    expect(await formulesDisponibles(idb, n, MAINTENANT)).toEqual(["plus"]);
    expect((await lirePasses(idb)).map((g) => g.enAttente)).toEqual([false]);
    // L'état reste gardé pour la journée : aucune nouvelle demande.
    expect(await formulesDisponibles(idb, n, MAINTENANT)).toEqual(["plus"]);
    expect(appels.filter((a) => a.endsWith("/status"))).toHaveLength(1);
  });

  it("pass payé : Plus disponible ; révoqué : rien", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    expect(await formulesDisponibles(idb, serveur().n, MAINTENANT)).toEqual(["plus"]);
    // Le même jour, l'état gardé est resservi ; le lendemain UTC, il est relu : révoqué.
    expect(await formulesDisponibles(idb, serveur("revoquee").n, MAINTENANT)).toEqual(["plus"]);
    expect(await formulesDisponibles(idb, serveur("revoquee").n, new Date("2026-11-21T10:00:00Z"))).toEqual([]);
  });

  it("un lot obtenu en aveugle, un jeton rendu, les autres gardés puis pris d'abord", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, appels } = serveur();
    const { jeton: j1 } = await prendreJeton(idb, "plus", n, MAINTENANT);
    expect(j1).toMatch(/^[A-Za-z0-9_-]{472}$/);
    expect(appels.filter((a) => a.endsWith("/api/payment/tokens"))).toHaveLength(1);
    expect(await lireJetons(idb)).toHaveLength(JETONS_PAR_LOT - 1);
    const { jeton: j2 } = await prendreJeton(idb, "plus", n, MAINTENANT);
    expect(j2).not.toBe(j1);
    expect(appels.filter((a) => a.endsWith("/api/payment/tokens"))).toHaveLength(1); // pris dans le portefeuille
    expect(await lireJetons(idb)).toHaveLength(JETONS_PAR_LOT - 2);
    // Pro : aucun pass Pro.
    await expect(prendreJeton(idb, "pro", n, MAINTENANT)).rejects.toThrow("aucun_jeton");
  });

  it("réserve épuisée : aucun_jeton ; jeton d'une clé d'avant-hier jeté", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    await expect(prendreJeton(idb, "plus", serveur("payee", 0).n, MAINTENANT)).rejects.toThrow("aucun_jeton");
    await garderJeton(idb, { jeton: "A".repeat(472), offre: "plus", jour: "2026-11-18" });
    await expect(prendreJeton(idb, "plus", serveur("payee", 0).n, MAINTENANT)).rejects.toThrow("aucun_jeton");
    expect(await lireJetons(idb)).toEqual([]);
    expect(jetonValable("2026-11-19", MAINTENANT)).toBe(true);
    expect(jetonValable("2026-11-20", MAINTENANT)).toBe(true);
    expect(jetonValable("2026-11-18", MAINTENANT)).toBe(false);
    // Jour de Paris (point 14) : à 23 h 30 UTC le 20, il est 0 h 30 le 21 à Paris ; la clé du 19 n'est plus acceptée.
    expect(jetonValable("2026-11-21", new Date("2026-11-20T23:30:00Z"))).toBe(true);
    expect(jetonValable("2026-11-19", new Date("2026-11-20T23:30:00Z"))).toBe(false);
    expect(jetonValable("2026-11-19", new Date("2026-11-20T22:59:59Z"))).toBe(true);
  });
});

// S16 (conception du paiement §7, §15) : l'émission ne doit pas précéder la dépense de quelques
// secondes. Réapprovisionnement programmé à une heure aléatoire, jetons mûrs dépensés d'abord.
describe("émetteur épinglé (audit du 5 décembre)", () => {
  it("un émetteur autre que l'hôte du site : clés refusées, aucun jeton préparé", async () => {
    const { n } = serveur();
    const autre = { ...n, fetch: (async (url: string, init: RequestInit) => {
      if (new URL(url).pathname === "/api/payment/tokens/keys") return rep({ v: 1, emetteur: "shhgone.test.acheteur-42", cles: CLES });
      return n.fetch(url, init);
    }) as unknown as typeof fetch } as Net;
    expect(await lireCles(autre)).toBeNull();
    expect(await lireCles(n)).not.toBeNull();
  });
});

describe("S16 : émission en avance, à une heure aléatoire", () => {
  const emissions = (appels: string[]) => appels.filter((a) => a.endsWith("/api/payment/tokens")).length;
  const plus = (ms: number) => new Date(MAINTENANT.getTime() + ms);

  it("réapprovisionner : réserve vide → un lot gardé entier ; réserve non vide → aucune requête", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, appels } = serveur();
    expect(await reapprovisionner(idb, "plus", n, MAINTENANT)).toBe(JETONS_PAR_LOT);
    const gardes = await lireJetons(idb);
    expect(gardes).toHaveLength(JETONS_PAR_LOT);
    expect(gardes.every((j) => j.obtenu === MAINTENANT.getTime() && j.jour === "2026-11-20")).toBe(true);
    expect(await reapprovisionner(idb, "plus", n, MAINTENANT)).toBe(0);
    expect(emissions(appels)).toBe(1);
    // Sans pass Pro : rien, aucune émission.
    expect(await reapprovisionner(idb, "pro", n, MAINTENANT)).toBe(0);
    expect(emissions(appels)).toBe(1);
  });

  it("aucun pass, ou réserve du serveur épuisée : rien gardé, aucune erreur", async () => {
    const { n, appels } = serveur();
    expect(await reapprovisionner(fakeIndexedDB(), "plus", n, MAINTENANT)).toBe(0);
    expect(appels.filter((a) => a.includes("/tokens"))).toEqual([]);
    const idb = fakeIndexedDB();
    await avecPass(idb);
    expect(await reapprovisionner(idb, "plus", serveur("payee", 0).n, MAINTENANT)).toBe(0);
    expect(await lireJetons(idb)).toEqual([]);
  });

  it("dépense après un réapprovisionnement : aucune émission au moment du partage", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, appels } = serveur();
    await reapprovisionner(idb, "plus", n, MAINTENANT);
    for (let i = 0; i < JETONS_PAR_LOT; i++) await prendreJeton(idb, "plus", n, plus(MUR_MS + i));
    expect(emissions(appels)).toBe(1);
  });

  it("jeton mûr (obtenu au moins MUR_MS avant) dépensé avant un jeton frais ; à maturité égale, le plus près d'expirer", async () => {
    const idb = fakeIndexedDB();
    const t = MAINTENANT.getTime();
    await garderJeton(idb, { jeton: "F".repeat(472), offre: "plus", jour: "2026-11-20", obtenu: t - 1_000 });
    await garderJeton(idb, { jeton: "M".repeat(472), offre: "plus", jour: "2026-11-20", obtenu: t - MUR_MS });
    await garderJeton(idb, { jeton: "V".repeat(472), offre: "plus", jour: "2026-11-19", obtenu: t - 2 * MUR_MS });
    const { n, appels } = serveur();
    expect((await prendreJeton(idb, "plus", n, MAINTENANT)).jeton).toBe("V".repeat(472));
    expect((await prendreJeton(idb, "plus", n, MAINTENANT)).jeton).toBe("M".repeat(472));
    // Plus aucun jeton mûr : le frais est dépensé (jamais d'attente imposée au partage).
    expect((await prendreJeton(idb, "plus", n, MAINTENANT)).jeton).toBe("F".repeat(472));
    expect(appels).toEqual([]);
  });

  it("jeton gardé par une version précédente (sans heure d'obtention) : compté comme mûr", async () => {
    const idb = fakeIndexedDB();
    await garderJeton(idb, { jeton: "A".repeat(472), offre: "plus", jour: "2026-11-20" });
    expect((await lireJetons(idb))[0]!.obtenu).toBe(0);
  });

  it("délai tiré au hasard par crypto.getRandomValues, dans [DELAI_MIN_MS, DELAI_MAX_MS)", () => {
    expect(delaiAleatoire(new Uint32Array([0]))).toBe(DELAI_MIN_MS);
    expect(delaiAleatoire(new Uint32Array([0xffffffff]))).toBeLessThan(DELAI_MAX_MS);
    expect(delaiAleatoire(new Uint32Array([0x80000000]))).toBe(DELAI_MIN_MS + (DELAI_MAX_MS - DELAI_MIN_MS) / 2);
    expect(DELAI_MIN_MS).toBeGreaterThanOrEqual(MUR_MS);
    const vus = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const d = delaiAleatoire();
      expect(d).toBeGreaterThanOrEqual(DELAI_MIN_MS);
      expect(d).toBeLessThan(DELAI_MAX_MS);
      vus.add(d);
    }
    expect(vus.size).toBeGreaterThan(1);
  });

  it("planifier : une seule minuterie par offre, délai aléatoire, réapprovisionne au déclenchement ; annulable", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, appels } = serveur();
    const minuteries: { f: () => void; ms: number; annulee: boolean }[] = [];
    const minuteur = (f: () => void, ms: number) => {
      const m = { f, ms, annulee: false };
      minuteries.push(m);
      return () => {
        m.annulee = true;
      };
    };
    let fini: Promise<unknown> | undefined;
    const o = { n, minuteur, horloge: () => MAINTENANT, apres: (p: Promise<unknown>) => void (fini = p) };
    const annuler = planifierReapprovisionnement(idb, "plus", o);
    planifierReapprovisionnement(idb, "plus", o); // déjà planifiée : rien de plus
    expect(minuteries).toHaveLength(1);
    expect(minuteries[0]!.ms).toBeGreaterThanOrEqual(DELAI_MIN_MS);
    expect(minuteries[0]!.ms).toBeLessThan(DELAI_MAX_MS);
    expect(emissions(appels)).toBe(0); // rien avant l'heure tirée
    minuteries[0]!.f();
    await fini;
    expect(emissions(appels)).toBe(1);
    expect(await lireJetons(idb)).toHaveLength(JETONS_PAR_LOT);
    // Après le déclenchement, une nouvelle planification est possible ; annulée, elle ne part pas.
    const annuler2 = planifierReapprovisionnement(idb, "plus", o);
    expect(minuteries).toHaveLength(2);
    annuler2();
    expect(minuteries[1]!.annulee).toBe(true);
    annuler(); // sans effet sur une minuterie déjà partie
  });
});

// État du pass gardé sur l'appareil (signalement, S16 suite) : POST /status (avec P)
// une fois par jour (jour de Paris, point 14) et par pass, ou après un événement qui le change, pas à chaque chargement.
describe("état du pass gardé jusqu'au lendemain (minuit à Paris)", () => {
  const etats = (appels: string[]) => appels.filter((a) => a.endsWith("/api/payment/status")).length;

  it("un seul POST /status le même jour ; un nouveau le lendemain (minuit à Paris, 23 h UTC l'hiver) ; gardé chiffré", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, appels } = serveur();
    expect(await formulesDisponibles(idb, n, MAINTENANT)).toEqual(["plus"]);
    expect(await formulesDisponibles(idb, n, new Date("2026-11-20T22:59:59Z"))).toEqual(["plus"]);
    expect(etats(appels)).toBe(1);
    const disque = JSON.stringify([...idb.raw().values()].flatMap((s) => [...s.values()].flatMap((m) => [...m.entries()])), (_k, x) => (x instanceof Uint8Array ? Buffer.from(x).toString("latin1") : x));
    expect(disque).not.toContain("payee");
    expect(disque).not.toContain("2026-12-20");
    expect(await formulesDisponibles(idb, n, new Date("2026-11-20T23:00:01Z"))).toEqual(["plus"]);
    expect(etats(appels)).toBe(2);
    expect(await lirePasses(idb)).toHaveLength(1); // l'état gardé n'est pas un pass
  });

  it("pass rangé de nouveau (retour de paiement) ou oublié : état redemandé", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n, appels } = serveur();
    await formulesDisponibles(idb, n, MAINTENANT);
    const g = (await lirePasses(idb))[0]!;
    await garder(idb, g);
    await formulesDisponibles(idb, n, MAINTENANT);
    expect(etats(appels)).toBe(2);
    await oublierEtat(idb, g.id);
    await formulesDisponibles(idb, n, MAINTENANT);
    expect(etats(appels)).toBe(3);
    await oublier(idb, g.id);
    expect(await formulesDisponibles(idb, n, MAINTENANT)).toEqual([]);
    expect(etats(appels)).toBe(3);
  });

  it("émission refusée (pass révoqué ou épuisé) : état oublié, redemandé au chargement suivant", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const ok = serveur();
    await formulesDisponibles(idb, ok.n, MAINTENANT);
    await expect(prendreJeton(idb, "plus", serveur("payee", 0).n, MAINTENANT)).rejects.toThrow("aucun_jeton");
    const rev = serveur("revoquee");
    expect(await formulesDisponibles(idb, rev.n, MAINTENANT)).toEqual([]);
    expect(etats(rev.appels)).toBe(1);
  });

  it("serveur muet : rien gardé, redemandé ensuite", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const muet = { origin: "https://shhgone.test", fetch: (async () => new Response("", { status: 503 })) as unknown as typeof fetch } as Net;
    expect(await formulesDisponibles(idb, muet, MAINTENANT)).toEqual([]);
    const { n, appels } = serveur();
    expect(await formulesDisponibles(idb, n, MAINTENANT)).toEqual(["plus"]);
    expect(etats(appels)).toBe(1);
  });
});

// S17 (conception du paiement §7, §15) : clés publiées 7 jours à l'avance ; l'appareil garde
// celles qu'il a vues et refuse une clé différente pour un (jour, formule) déjà vu.
describe("S17 : même clé pour tous, vérifiée par l'appareil", () => {
  const emissions = (appels: string[]) => appels.filter((a) => a.endsWith("/api/payment/tokens")).length;

  it("clés vues gardées (chiffrées, avec le pass) ; la même clé ensuite : acceptée", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const cles = [...CLES, { jour: "2026-11-27", offre: "pro" as const, spki: AUTRE }];
    const v = await clesVerifiees(idb, serveur("payee", 30, cles).n, MAINTENANT);
    expect(v?.refusees).toEqual([]);
    expect(v?.cles.map((c) => `${c.jour}/${c.offre}`)).toEqual(["2026-11-20/plus", "2026-11-27/pro"]);
    expect((await lireClesVues(idb)).map((c) => `${c.jour}/${c.offre}/${c.differente}`).sort()).toEqual(["2026-11-20/plus/false", "2026-11-27/pro/false"]);
    // Sur « disque » : chiffré (ni la clé ni le jour en clair).
    const disque = JSON.stringify([...idb.raw().values()].flatMap((s) => [...s.values()].flatMap((m) => [...m.entries()])), (_k, x) => (x instanceof Uint8Array ? Buffer.from(x).toString("latin1") : x));
    expect(disque).not.toContain("2026-11-27");
    expect(disque).not.toContain(SPKI.slice(0, 40));
    expect((await clesVerifiees(idb, serveur("payee", 30, cles).n, MAINTENANT))?.refusees).toEqual([]);
    expect(await lirePasses(idb)).toHaveLength(1); // les enregistrements de clés ne sont pas des pass
  });

  it("clé différente pour un (jour, formule) déjà vu : refusée, ni émission ni dépense sous elle, même si le serveur revient ensuite à l'ancienne", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    await clesVerifiees(idb, serveur().n, MAINTENANT);
    await garderJeton(idb, { jeton: "A".repeat(472), offre: "plus", jour: "2026-11-20", obtenu: 1 });
    const { n, appels } = serveur("payee", 30, [{ jour: "2026-11-20", offre: "plus", spki: AUTRE }]);
    const v = await clesVerifiees(idb, n, MAINTENANT);
    expect(v?.refusees).toEqual([{ jour: "2026-11-20", offre: "plus" }]);
    expect(v?.cles).toEqual([]);
    // Écran : avertissement et formule Plus retirée aujourd'hui (lu sur l'appareil, aucune requête).
    const avant = appels.length;
    expect(await refusCles(idb, MAINTENANT)).toEqual({ avertir: true, formules: ["plus"] });
    expect(await refusCles(idb, new Date("2026-11-21T10:00:00Z"))).toEqual({ avertir: true, formules: [] });
    expect(await refusCles(fakeIndexedDB(), MAINTENANT)).toEqual({ avertir: false, formules: [] });
    expect(appels.length).toBe(avant);
    await expect(prendreJeton(idb, "plus", n, MAINTENANT)).rejects.toThrow("cle_differente");
    expect(await reapprovisionner(idb, "plus", n, MAINTENANT)).toBe(0);
    expect(emissions(appels)).toBe(0);
    expect(await lireJetons(idb)).toHaveLength(1); // gardé, jamais dépensé
    // Retour à l'ancienne clé : toujours refusée (le serveur s'est contredit pour ce jour).
    const s2 = serveur();
    expect((await clesVerifiees(idb, s2.n, MAINTENANT))?.refusees).toEqual([{ jour: "2026-11-20", offre: "plus" }]);
    await expect(prendreJeton(idb, "plus", s2.n, MAINTENANT)).rejects.toThrow("cle_differente");
    expect(emissions(s2.appels)).toBe(0);
  });

  it("clé jamais vue alors qu'un autre jour a été vu : rien à comparer, acceptée ; clés d'avant la veille oubliées", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    await clesVerifiees(idb, serveur().n, MAINTENANT);
    const demain = new Date("2026-11-21T10:00:00Z");
    const v = await clesVerifiees(idb, serveur("payee", 30, [{ jour: "2026-11-21", offre: "plus", spki: AUTRE }]).n, demain);
    expect(v?.refusees).toEqual([]);
    expect((await lireClesVues(idb)).map((c) => c.jour).sort()).toEqual(["2026-11-20", "2026-11-21"]);
    await clesVerifiees(idb, serveur("payee", 30, []).n, new Date("2026-11-22T10:00:00Z"));
    expect((await lireClesVues(idb)).map((c) => c.jour)).toEqual(["2026-11-21"]);
  });

  it("sans pass : rien n'est gardé ni créé", async () => {
    const idb = fakeIndexedDB();
    expect((await clesVerifiees(idb, serveur().n, MAINTENANT))?.refusees).toEqual([]);
    expect(await lireClesVues(idb)).toEqual([]);
    expect(idb.raw().size).toBe(0);
  });
});

// Campagne d'essais du 6 décembre : limite du jour (n° 3), état relu avant d'émettre (OFFRES-9,
// OFFRES-17), jour du serveur plutôt que l'horloge de l'appareil (OFFRES-13).
describe("campagne d'essais du 6 décembre : émission", () => {
  const emissions = (appels: string[]) => appels.filter((a) => a.endsWith("/api/payment/tokens")).length;
  const etats = (appels: string[]) => appels.filter((a) => a.endsWith("/api/payment/status")).length;
  const etatPaye = { etat: "payee", offre: "plus" as const, fin: "2026-12-20", droits: [], jour: "2026-11-20" };

  it("limite du jour rendue par le serveur : GoManquants « jour », état du jour mis à zéro", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const { n } = serveur("payee", 300, CLES, { jour: 5, etatJson: { jetons_restants: 300, jetons_jour_restants: 1536, recharge: "2026-12-20" } });
    const e = await prendreJetons(idb, "plus", 10, n, MAINTENANT).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GoManquants);
    expect((e as GoManquants).motif).toBe("jour");
    expect((e as GoManquants).reste).toBeNull();
    const g = (await lirePasses(idb))[0]!;
    expect((await lireEtatGarde(idb, g.id))?.jetonsJour).toBe(0);
  });

  it("limite du jour connue sur l'appareil : aucune demande au-delà, lot plafonné, décompté", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const etatJson = { jetons_restants: 3000, jetons_jour_restants: 4, recharge: "2026-12-20" };
    const { n, appels } = serveur("payee", 3000, CLES, { etatJson });
    const e = await prendreJetons(idb, "plus", 10, n, MAINTENANT).catch((x: unknown) => x);
    expect(e instanceof GoManquants && e.motif === "jour").toBe(true);
    expect(emissions(appels)).toBe(0);
    // Réapprovisionnement : lot plafonné à 4, puis plus rien aujourd'hui.
    expect(await reapprovisionner(idb, "plus", n, MAINTENANT)).toBe(4);
    const g = (await lirePasses(idb))[0]!;
    expect((await lireEtatGarde(idb, g.id))?.jetonsJour).toBe(0);
    expect((await lireEtatGarde(idb, g.id))?.jetonsRestants).toBe(2996);
  });

  it("état de plus d'une heure relu avant d'émettre (révoqué entre-temps : aucune émission) ; plus récent : resservi", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const g = (await lirePasses(idb))[0]!;
    await garderEtat(idb, g.id, { ...etatPaye, lu: MAINTENANT.getTime() - 2 * 3_600_000 });
    const rev = serveur("revoquee");
    await expect(prendreJeton(idb, "plus", rev.n, MAINTENANT)).rejects.toThrow("aucun_jeton");
    expect(etats(rev.appels)).toBe(1);
    expect(emissions(rev.appels)).toBe(0);

    const idb2 = fakeIndexedDB();
    await avecPass(idb2);
    const g2 = (await lirePasses(idb2))[0]!;
    await garderEtat(idb2, g2.id, { ...etatPaye, lu: MAINTENANT.getTime() - 30 * 60_000 });
    const ok = serveur();
    await prendreJeton(idb2, "plus", ok.n, MAINTENANT);
    expect(etats(ok.appels)).toBe(0);
    expect(emissions(ok.appels)).toBe(1);
  });

  it("appel : plafond du jour (409 limite_appels) rendu avec son attente, une heure si le serveur ne la dit pas", async () => {
    for (const [corps, limite] of [[{ retry_after_s: 1234 }, 1234], [{}, 3600]] as const) {
      const idb = fakeIndexedDB();
      await avecPass(idb);
      const { n } = serveur("payee", 30, [{ jour: "2026-11-20", offre: "appel", spki: SPKI }]);
      const fetch = (async (u: string, i: RequestInit) => (u.endsWith("/payment/tokens") ? rep({ error: "limite_appels", ...corps }, 409) : n.fetch(u, i))) as typeof n.fetch;
      expect(await prendreJetonAppel(idb, { ...n, fetch }, MAINTENANT)).toEqual({ limite });
    }
  });

  it("appel : le pass Pro sert avant le pass Plus", async () => {
    const idb = fakeIndexedDB();
    const pro = tirerPass();
    await garder(idb, { id: nouvelId(), pass: pro, offre: "pro", jours: 30, moyen: "crypto", enAttente: false, cree: 1 });
    await avecPass(idb); // Plus, plus récent
    const { n } = serveur("payee", 30, [{ jour: "2026-11-20", offre: "appel", spki: SPKI }]);
    const presentes: (string | null)[] = [];
    const fetch = ((u: string, i: RequestInit) => {
      if (u.endsWith("/payment/tokens")) presentes.push(new Headers(i.headers).get("X-Shh-Pass"));
      return n.fetch(u, i);
    }) as typeof n.fetch;
    expect(await prendreJetonAppel(idb, { ...n, fetch }, MAINTENANT)).toMatchObject({ jeton: expect.any(String) });
    expect(presentes).toEqual([b64u(pro)]);
  });

  it("appel : clé du jour différente de celle déjà vue (S17) : jeton gardé jeté, aucun nouveau demandé", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    await clesVerifiees(idb, serveur("payee", 30, [{ jour: "2026-11-20", offre: "appel", spki: SPKI }]).n, MAINTENANT);
    await garderJeton(idb, { jeton: "A".repeat(472), offre: "appel", jour: "2026-11-20" });
    const { n, appels } = serveur("payee", 30, [{ jour: "2026-11-20", offre: "appel", spki: AUTRE }]);
    await clesVerifiees(idb, n, MAINTENANT);
    expect(await prendreJetonAppel(idb, n, MAINTENANT)).toBeNull();
    expect(emissions(appels)).toBe(0);
    expect(await lireJetons(idb)).toEqual([]);
  });

  it("horloge en retard après une nouvelle ouverture : jetons d'un jour à venir gardés, pas dépensés", async () => {
    const idb = fakeIndexedDB();
    await garderJeton(idb, { jeton: "D".repeat(472), offre: "plus", jour: "2026-11-20" });
    await garderJeton(idb, { jeton: "E".repeat(472), offre: "appel", jour: "2026-11-20" });
    const enRetard = new Date("2026-11-19T10:00:00Z");
    const { n } = serveur("payee", 0);
    await expect(prendreJeton(idb, "plus", n, enRetard)).rejects.toThrow("aucun_jeton");
    await prendreJetonAppel(idb, n, enRetard).catch(() => undefined);
    expect((await lireJetons(idb)).map((j) => j.offre).sort()).toEqual(["appel", "plus"]);
  });

  it("horloge de l'appareil en retard d'un jour : le jour du serveur (liste des clés) est suivi", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const enRetard = new Date("2026-11-19T10:00:00Z"); // le serveur est au 20
    const { n, appels } = serveur();
    expect((await prendreJeton(idb, "plus", n, enRetard)).jeton).toMatch(/^[A-Za-z0-9_-]{472}$/);
    expect(emissions(appels)).toBe(1);
    expect((await lireJetons(idb)).every((x) => x.jour === "2026-11-20")).toBe(true);
    expect(jetonValable("2026-11-20", enRetard, idb)).toBe(true);
    expect(jetonValable("2026-11-18", enRetard, idb)).toBe(false);
  });

  it("horloge de l'appareil en retard d'un jour : jeton d'appel obtenu, puis réserve du jour du serveur gardée", async () => {
    const idb = fakeIndexedDB();
    await avecPass(idb);
    const enRetard = new Date("2026-11-19T10:00:00Z");
    const { n, appels } = serveur("payee", 30, [{ jour: "2026-11-20", offre: "appel", spki: SPKI }]);
    expect(await prendreJetonAppel(idb, n, enRetard)).toMatchObject({ jeton: expect.stringMatching(/^[A-Za-z0-9_-]{472}$/) });
    await reapprovisionnerAppel(idb, n, enRetard);
    await reapprovisionnerAppel(idb, n, enRetard);
    expect((await lireJetons(idb)).map((x) => [x.offre, x.jour])).toEqual([["appel", "2026-11-20"]]);
    const avant = emissions(appels);
    expect(await prendreJetonAppel(idb, n, enRetard)).toMatchObject({ jeton: expect.any(String) });
    expect(emissions(appels)).toBe(avant);
  });
});
