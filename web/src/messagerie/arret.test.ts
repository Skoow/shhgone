// Arrêts propres de la messagerie (revue finale, I3) : module du salon cassé (panique) ou état
// impossible à écrire ; statut montré, plus de reconnexion. La panique est simulée comme dans
// salon/panique.test.ts : le gestionnaire de panique, puis WebAssembly.RuntimeError.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as pkg from "../salon/pkg/shhdrop_salon_wasm.js";
import { compte, FauxServeur, type Compte } from "../contacts/faux-serveur.test-helper";

let panique: (() => void) | undefined;

vi.mock("../salon/pkg/shhdrop_salon_wasm.js", async (importOriginal) => {
  const m = await importOriginal<typeof import("../salon/pkg/shhdrop_salon_wasm.js")>();
  return {
    ...m,
    setPanicHandler: vi.fn((f: () => void) => {
      panique = f;
      m.setPanicHandler(f);
    }),
  };
});

vi.setConfig({ testTimeout: 20_000 });
const attendre = (f: () => void) => vi.waitFor(f, { timeout: 5000 });

/** A et B liés, conversation acceptée des deux côtés, puis horloge simulée ; rend le compteur de connexions ouvertes ensuite. */
async function lies(srv: FauxServeur): Promise<{ a: Compte; b: Compte; ouvertures: () => number }> {
  const a = await compte(srv, "alice");
  const b = await compte(srv, "bob");
  await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
  const [r] = await b.c.releverDemandes();
  await b.c.accepter(r!);
  await attendre(() => expect([...a.etat.conversations.values()].map((g) => [g.accepte, g.envois.length])).toEqual([[true, 0]]));
  await attendre(() => expect([...b.etat.conversations.values()].map((g) => g.envois.length)).toEqual([0]));
  // L'écho du dernier Commit peut encore arriver après l'accusé : chaque curseur au dernier rang.
  await attendre(() => {
    for (const x of [a, b]) for (const [boite, g] of x.etat.conversations) expect(g.curseur).toBe(srv.boites.boites.get(boite)!.rang);
  });
  let n = 0;
  const Ws = srv.boites.WebSocket;
  vi.stubGlobal(
    "WebSocket",
    class extends (Ws as unknown as new (u: string) => object) {
      static readonly OPEN = 1;
      constructor(u: string) {
        super(u);
        n++;
      }
    },
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  return { a, b, ouvertures: () => n };
}

const boiteDe = (x: Compte) => [...x.etat.conversations.keys()][0]!;
const hasard = () => crypto.getRandomValues(new Uint8Array(4140));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("messagerie : arrêts propres (revue finale, I3)", () => {
  it("moteur_casse : panique du module à la réception ; statut « moteur_casse », aucun curseur passé en silence, aucune reconnexion", async () => {
    const srv = new FauxServeur();
    const { a, b, ouvertures } = await lies(srv);
    const curseurs = [a, b].map((x) => x.etat.conversations.get(boiteDe(x))!.curseur);
    vi.spyOn(pkg.Conversation.prototype, "recevoirTrame").mockImplementationOnce(function () {
      panique!();
      throw new WebAssembly.RuntimeError("unreachable");
    });
    srv.boites.injecter(boiteDe(a), hasard());
    await vi.advanceTimersByTimeAsync(0);
    await attendre(() => expect([a.c.messagerie().statut(), b.c.messagerie().statut()]).toEqual(["moteur_casse", "moteur_casse"]));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(ouvertures()).toBe(0);
    expect([a, b].map((x) => x.etat.conversations.get(boiteDe(x))!.curseur)).toEqual(curseurs);
  });

  it("stockage : l'état ne s'écrit plus (quota) ; après trois échecs de suite, statut « stockage », plus de reconnexion", async () => {
    const srv = new FauxServeur();
    const { a, ouvertures } = await lies(srv);
    a.etat.ecrire = () => Promise.reject(new Error("quota"));
    srv.boites.injecter(boiteDe(a), hasard());
    await vi.advanceTimersByTimeAsync(60_000);
    await attendre(() => expect(a.c.messagerie().statut()).toBe("stockage"));
    const n = ouvertures();
    expect(n).toBeLessThanOrEqual(3);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(ouvertures()).toBe(n);
  });
});
