// Magasin du salon (salon.svelte.ts) avec le vrai moteur, une base simulée et un faux client :
// ce qui reste, ou non, sur l'appareil.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";

vi.mock("../captcha/pow", () => ({ solvePow: async () => ({ kind: "pow", payload: "x" }) }));
vi.mock("../transfer/api", async (orig) => ({
  ...(await orig<typeof import("../transfer/api")>()),
  captcha: async () => ({ challenge: {}, receivedAt: -10_000, expiresAt: Infinity, shownAt: "t" }),
}));
vi.mock("../account/session.svelte", async (orig) => ({ ...(await orig<typeof import("../account/session.svelte")>()), creerSalon: vi.fn(async () => ({})) }));

import { loadOpenGrant, saveOpenGrant } from "../session/open-grant";
import { effacerTracesAppareil } from "../storage/appareil";
import { ClientSalon, type EvClient } from "./client";
import { loadSalonEngine, type Message, type Regle } from "./engine";
import { indexEtat, lireEtat } from "./preuve";
import { conversation, creer, entrer, envoyerFichiers, oublier, ouvrirInvitation, pieces, vue } from "./salon.svelte";

const JETON = "A".repeat(43);
const id = (n: number) => new Uint8Array(16).fill(n);
let idb: FakeIdb;
let ecoute: (e: EvClient) => void;
let retires: number[];

function fauxClient() {
  return {
    siege: 0,
    jeton: JETON,
    createur: true,
    pret: true,
    fini: false,
    v4: true,
    ecouter: (f: typeof ecoute) => ((ecoute = f), () => undefined),
    envoyer: (_m: Message, _r: Regle, _i?: Uint8Array, local?: (l: number) => void) => (local?.(1), 1),
    lu: () => undefined,
    accuser: () => undefined,
    retirerTrames: (s: number[]) => void retires.push(...s),
    membres: () => [0, 1],
    dansLeGroupe: () => true,
    graineRetour: () => new Uint8Array(32),
    signerProfil: () => null,
    exporterEtat: () => ({ etat: new Uint8Array([1]), jeton: JETON, siege: 0, nonce: new Uint8Array(16), dernierSeq: 1, depart: 0, dernierR: 0 }),
    fermer: () => undefined,
    arreter(raison: "deconnecte") {
      this.fini = true;
      ecoute({ k: "fin", raison });
    },
  };
}
const recu = (seq: number, n: number, message: Message, o: { regle?: Regle; heureMs?: number } = {}) =>
  ecoute({ k: "message", seq, siege: 1, epoque: 1, enveloppe: { id: id(n), heureMs: o.heureMs ?? Date.now(), regle: o.regle ?? 2, message } } as EvClient);
const gardes = async () => (await lireEtat((await indexEtat(JETON))!))?.journal.map((j) => j.seq) ?? null;

beforeEach(async () => {
  idb = fakeIndexedDB();
  retires = [];
  vi.stubGlobal("indexedDB", idb);
  vi.stubGlobal("location", { origin: "https://shhgone.test", hash: "", pathname: "/" });
  vi.spyOn(ClientSalon, "rejoindre").mockResolvedValue({ jeton: JETON, siege: 0, seq: 0, nonce: new Uint8Array(16), expiresInS: 3600, maxMembers: 4, budgetLeft: 0, appels: false });
  vi.spyOn(ClientSalon, "ouvrir").mockImplementation(() => fauxClient() as unknown as ClientSalon);
  expect(await creer({ ttlHours: 24, maxMembers: 4 })).toBeNull();
  ecoute({ k: "groupe", dansLeGroupe: true } as EvClient);
  expect(await entrer("Alice", "pret")).toBe(true);
}, 30_000);
afterEach(() => {
  oublier();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("déconnexion du compte, salon ouvert", () => {
  it("le salon s'arrête, rien n'est réécrit sur l'appareil", async () => {
    recu(5, 5, { k: "texte", x: "secret" });
    await vi.waitFor(async () => expect(await gardes()).toEqual([5]), 3000);
    recu(6, 6, { k: "texte", x: "autre" });
    await effacerTracesAppareil();
    expect(vue.fin).toBe("deconnecte");
    expect(conversation()?.elements).toEqual([]);
    oublier();
    await new Promise((r) => setTimeout(r, 1200));
    expect(idb.raw().get("shhdrop-salon")?.get("etats")?.size ?? 0).toBe(0);
    expect(idb.raw().get("shhdrop-salon")?.get("preuves")?.size ?? 0).toBe(0);
  });

  it("déconnexion dans un autre onglet : le salon s'arrête ici aussi", async () => {
    const c = new BroadcastChannel("shhdrop-salon-fermer");
    c.postMessage("fermer");
    await vi.waitFor(() => expect(vue.fin).toBe("deconnecte"));
    c.close();
  });

  it("partage ouvert dans l'onglet : sa clé part aussi", async () => {
    saveOpenGrant({ v: 1, link: "l" + "A".repeat(43), grant: "B".repeat(54), last: Date.now() });
    expect(loadOpenGrant()).not.toBeNull();
    await effacerTracesAppareil();
    expect(loadOpenGrant()).toBeNull();
  });

  it("salon quitté juste avant : son écriture en cours ne survit pas", async () => {
    recu(5, 5, { k: "texte", x: "secret" });
    oublier();
    await effacerTracesAppareil();
    await new Promise((r) => setTimeout(r, 200));
    expect(idb.raw().get("shhdrop-salon")?.get("etats")?.size ?? 0).toBe(0);
  });
});

it("rattrapage : un message de plus de 24 h part, un récent et la règle restent", async () => {
  recu(4, 4, { k: "regle", regle: 3 }, { regle: 0, heureMs: Date.now() - 48 * 3_600_000 });
  recu(5, 5, { k: "texte", x: "ancien" }, { heureMs: Date.now() - 25 * 3_600_000 });
  recu(6, 6, { k: "texte", x: "récent" });
  ecoute({ k: "rattrape" });
  expect(conversation()!.elements.flatMap((e) => (e.k === "bulle" ? [e.seq] : []))).toEqual([6]);
  await vi.waitFor(async () => expect(await gardes()).toEqual([4, 6]), 3000);
});

it("modification acceptée après le retrait : pas gardée, retirée du serveur", async () => {
  const eng = await loadSalonEngine();
  recu(5, 5, { k: "texte", x: "a" });
  recu(6, 6, { k: "retrait", cible: id(5) });
  const enveloppe = { id: id(7), heureMs: Date.now(), regle: 2 as Regle, message: { k: "modif" as const, cible: id(5), x: "b" } };
  expect(eng.encoder(enveloppe).length).toBeGreaterThan(0);
  ecoute({ k: "accepte", local: 1, id: id(7), seq: 7, enveloppe } as EvClient);
  expect(retires).toEqual([7]);
  await vi.waitFor(async () => expect(await gardes()).toEqual([5, 6]), 3000);
});

describe("salon quitté ou remplacé pendant une attente", () => {
  it("page quittée pendant le chargement : aucun salon ne s'ouvre après coup", async () => {
    oublier();
    const p = ouvrirInvitation(new Uint8Array(32).fill(3));
    oublier();
    await p;
    expect(vue.etape).toBe("vide");
    expect(vue.erreur).toBeNull();
  });

  it("autre lien ouvert pendant une création : la création s'arrête et ne prend pas sa place", async () => {
    const { creerSalon } = await import("../account/session.svelte");
    vi.mocked(creerSalon).mockClear();
    const p = creer({ ttlHours: 24, maxMembers: 4 });
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    void ouvrirInvitation(new Uint8Array(32).fill(4));
    expect(await p).toEqual({ code: "reseau" });
    expect(creerSalon).not.toHaveBeenCalled();
    expect(vue.pret).toBeNull();
    expect(vue.etape).not.toBe("pret");
  }, 15_000);

  it("fichier choisi ici, salon quitté pendant le nettoyage : jamais proposé dans le suivant", async () => {
    const p = envoyerFichiers([new File([new Uint8Array(40).fill(1)], "a.jpg", { type: "image/jpeg" })]);
    oublier();
    await p;
    expect(pieces.aConfirmer).toEqual([]);
  });

  it("renommage en cours : oublié avec le salon", () => {
    vue.renommage = { etat: "attente", nom: "Club" };
    oublier();
    expect(vue.renommage).toBeNull();
  });
});

it("pseudonyme perdu contre un siège antérieur, su à l'acceptation de notre profil : retour au champ", () => {
  expect(vue.etape).toBe("conversation");
  ecoute({ k: "arrivee", siege: 1, seq: 3 });
  recu(4, 4, { k: "profil", pseudo: "ALICE", couleur: 1, avatar: null });
  expect(vue.etape).toBe("conversation");
  ecoute({ k: "accepte", local: 1, id: id(9), seq: 9 } as EvClient);
  expect([vue.etape, vue.monPseudo]).toEqual(["explication", null]);
});
