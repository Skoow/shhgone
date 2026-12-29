// Session du salon, réponses lentes ou dans le désordre (essais croisés du 29 décembre 2026) : faux
// moteur, faux client, faux serveur.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  offres: [] as string[],
  creation: null as null | (() => Promise<unknown>),
}));
vi.mock("./engine", () => ({ loadSalonEngine: async () => ({ jetonGestion: () => new Uint8Array(32).fill(4), cleUnicite: (p: string) => p, nettoyerNomSalon: (x: string) => x, codeSalon: () => "" }) }));
vi.mock("./creation", async (orig) => ({
  ...(await orig<typeof import("./creation")>()),
  preparer: async () => ({ kLien: new Uint8Array(32).fill(1), sGestion: new Uint8Array(32).fill(2), kMaitre: new Uint8Array(32), cles: { free: vi.fn() }, entetes: {}, corps: {} }),
  oublier: vi.fn(),
}));
vi.mock("../captcha/pow", () => ({ solvePow: async () => ({ kind: "pow", payload: "x" }) }));
vi.mock("../transfer/api", async (orig) => ({ ...(await orig<typeof import("../transfer/api")>()), captcha: async () => ({ challenge: {}, receivedAt: -10_000, expiresAt: Infinity, shownAt: "t" }) }));
vi.mock("../account/session.svelte", async (orig) => ({ ...(await orig<typeof import("../account/session.svelte")>()), creerSalon: vi.fn(async () => (h.creation ? h.creation() : {})) }));
vi.mock("./appel-offre", async (orig) => ({ ...(await orig<typeof import("./appel-offre")>()), offresAppel: async () => h.offres }));
vi.mock("./pieces", async (orig) => ({ ...(await orig<typeof import("./pieces")>()) }));
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), detruire: vi.fn(async () => undefined), gestion: vi.fn(), reglages: vi.fn(), signaler: vi.fn() }));

import * as api from "./api";
import { ClientSalon } from "./client";
import * as pieces from "./pieces";
import { navigateurAppel } from "../appel/navigateur";
import { FauxFlux, piste } from "../appel/faux-pair.test-helper";
import * as S from "./salon.svelte";
import { creer, oublier, ouvrirGestion, quitterEtSignaler, reglerPlaces, renouveler, vue } from "./salon.svelte";

const O = { ttlHours: 24, maxMembers: 4 } as const;
const entree = { jeton: "A".repeat(43), siege: 0, seq: 0, nonce: new Uint8Array(16), expiresInS: 3600, maxMembers: 4, budgetLeft: 0, appels: true };
type Faux = { emettre: (e: unknown) => void; ferme: boolean };
const clients: Faux[] = [];
function fauxClient() {
  const l: ((e: unknown) => void)[] = [];
  const f: Faux = { emettre: (e) => [...l].forEach((x) => x(e)), ferme: false };
  clients.push(f);
  return {
    siege: 0, createur: true, nom: null, pret: true, jeton: entree.jeton, v4: false,
    ecouter: (x: (e: unknown) => void) => (l.push(x), () => void l.splice(l.indexOf(x), 1)),
    jetonGestion: () => new Uint8Array(32).fill(4),
    dansLeGroupe: () => true,
    fermer: () => void (f.ferme = true),
    arreter: vi.fn(),
    appel: () => true,
    etatAGarder: () => null,
  } as unknown as ClientSalon;
}
async function laisser(p: Promise<unknown>) {
  let fini = false;
  void p.finally(() => (fini = true)).catch(() => undefined);
  for (let i = 0; i < 200 && !fini; i++) {
    await vi.advanceTimersByTimeAsync(500);
    await new Promise((r) => setImmediate(r));
  }
  return p;
}
const vide = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};
/** Une promesse tenue à la main. */
function retenue<T>() {
  let ok!: (v: T) => void;
  const p = new Promise<T>((r) => (ok = r));
  return { p, ok };
}

beforeEach(() => {
  clients.length = 0;
  h.creation = null;
  h.offres = [];
  vi.stubGlobal("document", undefined);
  vi.stubGlobal("location", { origin: "https://shhgone.test", hash: "", pathname: "/" });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.spyOn(ClientSalon, "rejoindre").mockResolvedValue(entree);
  vi.spyOn(ClientSalon, "ouvrir").mockImplementation(() => fauxClient());
});
afterEach(() => {
  oublier();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("page quittée pendant la création", () => {
  it("le salon créé trop tard ne s'ouvre pas tout seul", async () => {
    const r = retenue<unknown>();
    const partie = vi.fn();
    h.creation = () => (partie(), r.p);
    const p = creer(O);
    for (let i = 0; i < 40 && partie.mock.calls.length === 0; i++) {
      await vi.advanceTimersByTimeAsync(500);
      await vide(2);
    }
    expect(partie).toHaveBeenCalled();
    oublier(); // la personne quitte, ou ouvre un autre salon
    r.ok({});
    await laisser(p);
    expect(vue.etape).toBe("vide");
    expect(clients.filter((c) => !c.ferme)).toHaveLength(0);
  });
  it("autre salon ouvert pendant la création : il reste à l'écran et n'est pas remplacé en laissant sa connexion ouverte", async () => {
    await laisser(creer({ ...O, nom: "A" }));
    oublier();
    const r = retenue<unknown>();
    const partie = vi.fn();
    h.creation = () => (partie(), r.p);
    const p = creer({ ...O, nom: "lent" });
    for (let i = 0; i < 40 && partie.mock.calls.length === 0; i++) {
      await vi.advanceTimersByTimeAsync(500);
      await vide(2);
    }
    h.creation = null;
    await laisser(creer({ ...O, nom: "B" }));
    const deB = clients.at(-1)!;
    r.ok({});
    await laisser(p);
    oublier();
    expect(deB.ferme).toBe(true);
  });
});

describe("lien de gestion lent", () => {
  it("un autre salon ouvert entre-temps n'est pas recouvert par « gestion »", async () => {
    const r = retenue<{ present: number; expiresInS: number }>();
    vi.mocked(api.gestion).mockReturnValue(r.p as never);
    const p = ouvrirGestion(new Uint8Array(32).fill(7));
    await vide();
    await laisser(creer(O));
    expect(vue.etape).toBe("pret");
    r.ok({ present: 1, expiresInS: 60 });
    await p;
    expect(vue.etape).toBe("pret");
    expect(vue.gestionSeule).toBeNull();
  });
  it("page quittée entre-temps : rien ne s'affiche", async () => {
    const r = retenue<{ present: number; expiresInS: number }>();
    vi.mocked(api.gestion).mockReturnValue(r.p as never);
    const p = ouvrirGestion(new Uint8Array(32).fill(7));
    await vide();
    oublier();
    r.ok({ present: 1, expiresInS: 60 });
    await p;
    expect(vue.etape).toBe("vide");
  });
});

describe("réglages lents", () => {
  it("places : la réponse d'un salon quitté ne change pas l'autre", async () => {
    await laisser(creer(O));
    const r = retenue<unknown>();
    vi.mocked(api.reglages).mockReturnValue(r.p as never);
    const p = reglerPlaces(9);
    oublier();
    await laisser(creer(O));
    r.ok({ maxMembers: 9, expiresInS: 10 });
    await p;
    expect(vue.places).toBe(4);
  });
  it("renouvellement : la réponse d'un salon quitté ne change pas la fin de l'autre", async () => {
    await laisser(creer(O));
    const r = retenue<unknown>();
    const partie = vi.fn();
    vi.mocked(api.reglages).mockImplementation((() => (partie(), r.p)) as never);
    const p = renouveler(24);
    for (let i = 0; i < 40 && partie.mock.calls.length === 0; i++) {
      await vi.advanceTimersByTimeAsync(500);
      await vide(2);
    }
    expect(partie).toHaveBeenCalled();
    oublier();
    await laisser(creer(O));
    const fin = vue.finMs;
    r.ok({ maxMembers: 4, expiresInS: 86_400 });
    await p;
    expect(Math.abs(vue.finMs - fin)).toBeLessThan(5_000);
  });
  it("salon fini pendant la preuve anti-robot : une erreur est rendue, pas une exception", async () => {
    await laisser(creer(O));
    const p = renouveler(24);
    clients.at(-1)!.emettre({ k: "fin", raison: "expire" });
    await expect(laisser(p)).resolves.toEqual(expect.any(String));
  });
});

describe("quitter et signaler", () => {
  it("la fin arrive avant la réponse HTTP : rendu vrai, sans exception", async () => {
    await laisser(creer(O));
    const r = retenue<void>();
    vi.mocked(api.signaler).mockReturnValue(r.p as never);
    const p = quitterEtSignaler(1);
    clients.at(-1)!.emettre({ k: "fin", raison: "quitte" });
    r.ok();
    await expect(p).resolves.toBe(true);
  });
});

describe("place rendue sous un autre siège (nouvelle entrée) en plein appel", () => {
  const avecAppel = async () => {
    await laisser(creer(O));
    const c = clients.at(-1)!;
    vi.spyOn(navigateurAppel, "media").mockImplementation(async () => new FauxFlux([piste("audio")]) as unknown as MediaStream);
    const a = S.appel()!;
    a.offre = true;
    return { c, a };
  };
  it("un pass Plus ou Pro reste reconnu pour l'appel suivant", async () => {
    const { c, a } = await avecAppel();
    vue.offreAppel = true;
    c.emettre({ k: "nouvelleEntree", siege: 3 });
    expect(S.appel()).not.toBe(a);
    expect(S.appel()!.offre).toBe(true);
  });
  it("l'appel coupé est dit ; hors d'un appel, rien", async () => {
    const { c } = await avecAppel();
    c.emettre({ k: "nouvelleEntree", siege: 2 });
    expect(S.appel()!.erreur).toBeNull();
    void S.appel()!.rejoindre(false);
    expect(S.appel()!.etat).toBe("entree");
    c.emettre({ k: "nouvelleEntree", siege: 3 });
    expect([S.appel()!.etat, S.appel()!.erreur]).toEqual(["aucun", "place"]);
  });
});

it("pass Plus ou Pro reconnu même si l'état du serveur n'est pas encore lu", async () => {
  h.offres = ["plus"];
  vi.mocked(ClientSalon.rejoindre).mockResolvedValue({ ...entree, appels: false });
  await laisser(creer(O));
  await vide();
  expect([vue.offreAppel, S.appel()!.offre]).toEqual([true, true]);
});

describe("Fin du salon pendant un envoi de pièce", () => {
  it("l'envoi s'arrête (plus aucune requête pour un salon fini)", async () => {
    await laisser(creer(O));
    let sig: AbortSignal | undefined;
    vi.spyOn(pieces, "envoyerPiece").mockImplementation((_n, _j, _b, o) => {
      sig = (o as { signal: AbortSignal }).signal;
      return new Promise(() => undefined);
    });
    await S.envoyerFichiers([new File(["x"], "a.txt", { type: "text/plain" })], true);
    await vide();
    expect(sig).toBeDefined();
    clients.at(-1)!.emettre({ k: "fin", raison: "detruit" });
    await vide();
    expect(sig!.aborted).toBe(true);
  });
});

describe("son coupé pendant que ça sonne", () => {
  it("la sonnerie en cours se tait", async () => {
    const sons = await import("./sons");
    const spy = vi.spyOn(sons, "sonnerieAppel").mockImplementation(() => undefined);
    await laisser(creer(O));
    const c = clients.at(-1)!;
    c.emettre({ k: "message", seq: 1, siege: 2, epoque: 1, enveloppe: { regle: 0, message: { k: "appel_sonne", appel: new Uint8Array(16).fill(3), video: false, pour: [0] } } });
    expect(spy).toHaveBeenLastCalledWith("entrant");
    S.silencieux("toujours");
    expect(spy).toHaveBeenLastCalledWith(null);
  });
});
