// Appels à deux dans une conversation : deux comptes, vrai moteur et vrai transport contre les
// boîtes simulées ; faux WebRTC (faux-pair.test-helper.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FauxFlux, FauxPC, HOTE, piste, RELAIS as CANDIDAT_RELAIS } from "../appel/faux-pair.test-helper";
import { compte, FauxServeur, recharger, type Compte } from "../contacts/faux-serveur.test-helper";
import { RELAIS } from "./faux-boites.test-helper";
import { ouvrirAppels, type Appels } from "./appels";

vi.setConfig({ testTimeout: 20_000 });
const attendre = (f: () => void) => vi.waitFor(f, { timeout: 5000 });

async function lier(a: Compte, b: Compte, pseudo: string) {
  await a.c.envoyerDemande((await a.c.chercher(pseudo))!, "Salut");
  const [r] = await b.c.releverDemandes();
  await b.c.accepter(r!);
}

type Bout = { appels: Appels; pcs: FauxPC[]; sons: (string | null)[]; pistes: ReturnType<typeof piste>[] };
const ouverts: Appels[] = [];
function brancher(x: Compte, masquerIp = false): Bout {
  const pcs: FauxPC[] = [];
  const sons: (string | null)[] = [];
  const pistes: Bout["pistes"] = [];
  const appels = ouvrirAppels({
    ik: x.ik(),
    signaler: (ik, m) => x.c.messagerie().signalerAppel(ik, m),
    relais: (ik) => x.c.messagerie().relais(ik),
    masquerIp: () => masquerIp,
    change: () => {},
    sonnerie: (m) => void sons.push(m),
    media: async (o) => {
      const l = [...(o.audio ? [piste("audio")] : []), ...(o.video ? [piste("video")] : [])];
      pistes.push(...l);
      return new FauxFlux(l) as unknown as MediaStream;
    },
    pair: (c) => {
      const pc = new FauxPC(c);
      pcs.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    flux: () => new FauxFlux() as unknown as MediaStream,
    alea: () => crypto.getRandomValues(new Uint8Array(16)),
    maintenant: () => performance.now(),
    plusTard: (ms, f) => {
      const t = setTimeout(f, ms);
      return () => clearTimeout(t);
    },
  });
  x.surAppel = (ik, m) => appels.recu(ik, m);
  ouverts.push(appels);
  return { appels, pcs, sons, pistes };
}

let srv: FauxServeur;
let a: Compte;
let b: Compte;
beforeEach(async () => {
  srv = new FauxServeur();
  a = await compte(srv, "alice");
  b = await compte(srv, "bob");
  await lier(a, b, "bob");
  // Les deux pages abonnées, à jour, sans envoi en cours.
  await attendre(() => {
    for (const x of [a, b]) {
      const [g] = [...x.etat.conversations.values()];
      expect([g?.accepte, g?.envois.length]).toEqual([true, 0]);
    }
  });
});
afterEach(() => {
  for (const x of ouverts.splice(0)) x.fermer();
  vi.unstubAllGlobals();
});

describe("appel à deux dans une conversation", () => {
  it("sonne, est décroché, connecté en direct, raccroché ; rien n'est rangé par le serveur ni dans les messages", async () => {
    const x = brancher(a);
    const y = brancher(b);
    const depots = srv.boites.depots.length;
    await x.appels.appeler(b.ik(), true);
    await attendre(() => expect(y.appels.de(a.ik())?.etat).toBe("sonne"));
    expect([x.sons.at(-1), y.sons.at(-1)]).toEqual(["sortant", "entrant"]);
    expect(y.appels.de(a.ik())!.sonnerie?.video).toBe(true);
    await y.appels.decrocher(a.ik());
    await attendre(() => {
      for (const z of [x, y]) {
        expect(z.pcs).toHaveLength(1);
        expect(z.pcs[0]!.remoteDescription).not.toBeNull();
        expect(z.pcs[0]!.candidats.map((c) => c.candidate)).toEqual([HOTE, CANDIDAT_RELAIS]);
      }
    });
    for (const z of [x, y]) {
      expect(z.sons.at(-1)).toBeNull();
      expect(z.pcs[0]!.config.iceTransportPolicy).toBe("all");
      expect(z.pcs[0]!.config.iceServers?.[0]).toMatchObject({ urls: RELAIS.urls, username: RELAIS.username, credential: RELAIS.credential });
    }
    x.appels.de(b.ik())!.quitter();
    await attendre(() => expect(y.appels.de(a.ik())!.participants).toEqual([]));
    expect(x.pistes.every((p) => p.arretee)).toBe(true);
    expect(srv.boites.volatiles.length).toBeGreaterThan(0);
    expect(srv.boites.depots).toHaveLength(depots);
    expect([a.recus, b.recus]).toEqual([[], []]);
  });

  it("« Masquer mon adresse IP » : relais seulement, aucune adresse directe envoyée", async () => {
    const x = brancher(a, true);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendre(() => expect(y.appels.de(a.ik())?.etat).toBe("sonne"));
    await y.appels.decrocher(a.ik());
    await attendre(() => expect([x.pcs[0]?.candidats.length, y.pcs[0]?.candidats.length]).toEqual([1, 1]));
    expect(x.pcs[0]!.config.iceTransportPolicy).toBe("relay");
    const signaux = b.appels.flatMap((m) => (m.k === "appel_signal" ? [m.x] : []));
    expect(signaux.length).toBeGreaterThan(0);
    expect(signaux.join("")).not.toContain("typ host");
  });

  it("refusé : l'appelant le voit, plus rien ne sonne", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendre(() => expect(y.appels.de(a.ik())?.etat).toBe("sonne"));
    y.appels.de(a.ik())!.refuser();
    await attendre(() => expect([...x.appels.de(b.ik())!.appeles.values()]).toEqual(["refus"]));
    expect([x.sons.at(-1), y.sons.at(-1)]).toEqual([null, null]);
  });

  it("un second contact qui appelle pendant un appel ne sonne pas ; décrocher raccroche le premier", async () => {
    const c = await compte(srv, "carole");
    await lier(c, b, "bob");
    await attendre(() => expect([...c.etat.conversations.values()].map((g) => [g.accepte, g.envois.length])).toEqual([[true, 0]]));
    const x = brancher(a);
    const y = brancher(b);
    const z = brancher(c);
    await x.appels.appeler(b.ik(), false);
    await attendre(() => expect(y.appels.de(a.ik())?.etat).toBe("sonne"));
    await y.appels.decrocher(a.ik());
    await attendre(() => expect(x.appels.de(b.ik())!.participants).toHaveLength(1));
    const avant = y.sons.length;
    await z.appels.appeler(b.ik(), false);
    await attendre(() => expect(y.appels.de(c.ik())?.etat).toBe("sonne"));
    expect(y.sons).toHaveLength(avant);
    await y.appels.decrocher(c.ik());
    expect(y.appels.de(c.ik())!.etat).toBe("dans");
    await attendre(() => expect(x.appels.de(b.ik())!.participants).toEqual([]));
  });

  it("contact retiré : ses messages d'appel sont ignorés, et rien ne lui part", async () => {
    await b.coffre.ecrire((p) => ({ ...p, contacts: [] }));
    expect(b.c.messagerie().signalerAppel(a.ik(), { k: "appel_fin", appel: new Uint8Array(16) })).toBe(false);
    const n = srv.boites.volatiles.length;
    expect(a.c.messagerie().signalerAppel(b.ik(), { k: "appel_fin", appel: new Uint8Array(16) })).toBe(true);
    await attendre(() => expect(srv.boites.volatiles).toHaveLength(n + 1));
    await new Promise((r) => setTimeout(r, 50));
    expect(b.appels).toEqual([]);
  });

  it("page rechargée entre deux messages d'appel : la suite reste lisible (aucune clé de message reprise)", async () => {
    const fin = (n: number) => ({ k: "appel_fin", appel: new Uint8Array(16).fill(n) }) as const;
    a.c.messagerie().signalerAppel(b.ik(), fin(1));
    await attendre(() => expect(b.appels).toHaveLength(1));
    const a2 = await recharger(srv, a, "alice");
    await attendre(() => expect(a2.c.messagerie().signalerAppel(b.ik(), fin(2))).toBe(true));
    await attendre(() => expect(b.appels).toHaveLength(2));
    await a2.c.messagerie().ecrire(b.ik(), new TextEncoder().encode("après l'appel"), 5);
    await attendre(() => expect(b.recus).toEqual(["après l'appel"]));
  });

  it("serveur sans relais d'appel : l'appel échoue proprement, micro jamais demandé", async () => {
    srv.boites.appels = false;
    const x = brancher(a);
    await x.appels.appeler(b.ik(), false).catch(() => undefined);
    expect([x.appels.de(b.ik())!.etat, x.pistes]).toEqual(["aucun", []]);
  });
});
