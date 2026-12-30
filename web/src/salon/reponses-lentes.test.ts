// Session du salon, réponses lentes ou dans le désordre (essais croisés du 29 décembre 2026) : faux
// moteur, faux client, faux serveur.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  offres: [] as string[],
  creation: null as null | (() => Promise<unknown>),
}));
vi.mock("./engine", () => ({ loadSalonEngine: async () => ({ jetonGestion: () => new Uint8Array(32).fill(4), cleUnicite: (p: string) => p, nettoyerNomSalon: (x: string) => x, codeSalon: () => "", pseudoSalonValide: (p: string) => p, pseudoReserveSalon: () => false, decoder: (o: unknown) => o }) }));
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
    exporterEtat: () => null,
    graineRetour: () => new Uint8Array(32),
    signerProfil: () => null,
    accuser: () => undefined,
    envoyer: (_m: unknown, _r: number, _l: unknown, parti?: (local: number) => void) => parti?.(1),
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

describe("écran de la conversation quitté en plein appel", () => {
  const enAppel = async () => {
    vi.spyOn(api, "relaisAppel").mockResolvedValue({ urls: ["turn:turn.example:3478"], username: "1:00", credential: "x", ttlS: 3600, gratuit: false, attenteS: 0 });
    vi.spyOn(navigateurAppel, "liberer").mockImplementation(() => undefined);
    vi.spyOn(navigateurAppel, "flux").mockImplementation(() => new FauxFlux() as unknown as MediaStream);
    const flux = new FauxFlux([piste("audio"), piste("video")]);
    vi.spyOn(navigateurAppel, "media").mockResolvedValue(flux as unknown as MediaStream);
    await laisser(creer(O));
    const c = clients.at(-1)!;
    vue.monPseudo = "Zed";
    vue.etape = "conversation";
    await S.appel()!.rejoindre(true, [2]);
    expect([S.appel()!.etat, flux.pistes.map((p) => p.arretee)]).toEqual(["dans", [false, false]]);
    return { c, arretees: () => flux.pistes.map((p) => p.arretee) };
  };
  /** Le profil du siège 1, au même pseudonyme, a pris rang avant le nôtre. */
  const refuser = (c: Faux) => {
    c.emettre({ k: "arrivee", siege: 1, seq: 4 });
    expect(S.changerPseudo("Hugo")).toBeNull();
    c.emettre({ k: "message", seq: 5, siege: 1, epoque: 1, enveloppe: { id: new Uint8Array(16), heureMs: 0, regle: 0, message: { k: "profil", pseudo: "Hugo", couleur: 1, avatar: null } } });
    c.emettre({ k: "accepte", local: 1, seq: 6 });
  };
  it("pseudonyme refusé : l'appel et la conversation restent, un autre est demandé ; appel fini sans l'avoir changé : le champ de l'entrée, micro et caméra éteints", async () => {
    const { c, arretees } = await enAppel();
    refuser(c);
    expect([vue.etape, vue.monPseudo, S.appel()!.etat, arretees()]).toEqual(["conversation", null, "dans", [false, false]]);
    S.appel()!.quitter();
    expect([vue.etape, arretees()]).toEqual(["explication", [true, true]]);
  });
  it("pseudonyme changé pendant l'appel : la conversation reste après l'appel", async () => {
    const { c, arretees } = await enAppel();
    refuser(c);
    expect(S.changerPseudo("Zedbis")).toBeNull();
    S.appel()!.quitter();
    expect([vue.etape, vue.monPseudo, arretees()]).toEqual(["conversation", "Zedbis", [true, true]]);
  });
  it.each(["expire", "detruit", "exclu", "remplace", "interrompu", "quitte", "introuvable", "modere", "invitation_changee", "complet", "deconnecte"])("fin « %s » : micro et caméra éteints", async (raison) => {
    const { c, arretees } = await enAppel();
    c.emettre({ k: "fin", raison });
    expect([vue.etape, S.appel()!.etat, arretees()]).toEqual(["fin", "aucun", [true, true]]);
  });
  it("page quittée, place rendue sous un autre siège : micro et caméra éteints", async () => {
    const un = await enAppel();
    un.c.emettre({ k: "nouvelleEntree", siege: 3 });
    expect(un.arretees()).toEqual([true, true]);
    oublier();
    const deux = await enAppel();
    oublier();
    expect(deux.arretees()).toEqual([true, true]);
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
  it("rien ne sonne devant le champ du pseudonyme (aucune carte pour répondre)", async () => {
    const sons = await import("./sons");
    const spy = vi.spyOn(sons, "sonnerieAppel").mockImplementation(() => undefined);
    await laisser(creer(O));
    vue.etape = "explication";
    clients.at(-1)!.emettre({ k: "message", seq: 1, siege: 2, epoque: 1, enveloppe: { regle: 0, message: { k: "appel_sonne", appel: new Uint8Array(16).fill(3), video: false, pour: [0] } } });
    expect(spy.mock.calls.every(([m]) => m === null)).toBe(true);
  });
});
