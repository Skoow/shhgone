// Appels à deux dans une conversation : deux comptes, vrai moteur et vrai transport contre les
// boîtes simulées ; faux WebRTC (faux-pair.test-helper.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FauxFlux, FauxPC, HOTE, piste, RELAIS as CANDIDAT_RELAIS } from "../appel/faux-pair.test-helper";
import { compte, FauxServeur, recharger, type Compte } from "../contacts/faux-serveur.test-helper";
import { RELAIS } from "./faux-boites.test-helper";
import { ouvrirAppels, REDITE_MS, type Appels } from "./appels";

vi.setConfig({ testTimeout: 20_000 });
const attendre = (f: () => void) => vi.waitFor(f, { timeout: 5000 });
/** La sonnerie elle-même : l'état « sonne » vient de la présence, une trame plus tôt. */
const attendreSonnerie = (z: Bout, de: Compte) => attendre(() => expect(z.appels.de(de.ik())?.sonnerie).toBeTruthy());

async function lier(a: Compte, b: Compte, pseudo: string) {
  await a.c.envoyerDemande((await a.c.chercher(pseudo))!, "Salut");
  const [r] = await b.c.releverDemandes();
  await b.c.accepter(r!);
}

type Bout = { appels: Appels; manques: string[]; pcs: FauxPC[]; sons: (string | null)[]; pistes: ReturnType<typeof piste>[]; micro: Promise<void> };
const ouverts: Appels[] = [];
const nomDe = (ik: Uint8Array) => (ik.every((o, i) => o === a.ik()[i]) ? "alice" : ik.every((o, i) => o === b.ik()[i]) ? "bob" : "carole");
function brancher(x: Compte, masquerIp = false, redite?: number): Bout {
  const pcs: FauxPC[] = [];
  const sons: (string | null)[] = [];
  const manques: string[] = [];
  const pistes: Bout["pistes"] = [];
  const appels = ouvrirAppels({
    ik: x.ik(),
    signaler: (ik, m) => x.c.messagerie().signalerAppel(ik, m),
    relais: (ik) => x.c.messagerie().relais(ik),
    masquerIp: () => masquerIp,
    change: () => {},
    manque: (ik, video) => void manques.push(`${nomDe(ik)}${video ? " vidéo" : ""}`),
    sonnerie: (m) => void sons.push(m),
    media: async (o) => {
      const l = [...(o.audio ? [piste("audio")] : []), ...(o.video ? [piste("video")] : [])];
      pistes.push(...l);
      await bout.micro;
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
      const t = setTimeout(f, ms === REDITE_MS && redite !== undefined ? redite : ms);
      return () => clearTimeout(t);
    },
  });
  x.surAppel = (ik, m) => appels.recu(ik, m);
  ouverts.push(appels);
  const bout: Bout = { appels, manques, pcs, sons, pistes, micro: Promise.resolve() };
  return bout;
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
    await attendreSonnerie(y, a);
    expect([x.sons.at(-1), y.sons.at(-1)]).toEqual(["sortant", "entrant"]);
    expect(y.appels.de(a.ik())!.sonnerie?.video).toBe(true);
    await y.appels.de(a.ik())!.decrocher();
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

  it("« Masquer mon adresse IP » chez l'un : l'autre le voit, relais des deux côtés, aucune adresse directe envoyée", async () => {
    const x = brancher(a, true);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    expect(y.appels.de(a.ik())!.participants[0]!.masque).toBe(true);
    await y.appels.de(a.ik())!.decrocher();
    await attendre(() => expect([x.pcs[0]?.candidats.length, y.pcs[0]?.candidats.length]).toEqual([1, 1]));
    for (const z of [x, y]) expect(z.pcs[0]!.config.iceTransportPolicy).toBe("relay");
    const signaux = [...a.appels, ...b.appels].flatMap((m) => (m.k === "appel_signal" ? [m.x] : []));
    expect(signaux.length).toBeGreaterThan(0);
    expect(signaux.join("")).not.toContain("typ host");
  });

  it("refusé : l'appelant le voit et son appel s'arrête, plus rien ne sonne, aucun appel manqué", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    y.appels.refuser(a.ik());
    await attendre(() => expect(x.appels.issue(b.ik())).toBe("refus"));
    expect([x.appels.de(b.ik())!.etat, x.pistes.every((p) => p.arretee)]).toEqual(["aucun", true]);
    expect([x.sons.at(-1), y.sons.at(-1), y.manques]).toEqual([null, null, []]);
  });

  it("l'appelant raccroche avant la réponse : un appel manqué", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), true);
    await attendreSonnerie(y, a);
    x.appels.de(b.ik())!.quitter();
    await attendre(() => expect(y.manques).toEqual(["alice vidéo"]));
    expect([y.sons.at(-1), y.appels.de(a.ik())!.etat]).toEqual([null, "aucun"]);
  });

  it("un autre contact appelle pendant un appel : occupé pour lui, un appel manqué pour nous, l'appel en cours continue", async () => {
    const c = await compte(srv, "carole");
    await lier(c, b, "bob");
    await attendre(() => expect([...c.etat.conversations.values()].map((g) => [g.accepte, g.envois.length])).toEqual([[true, 0]]));
    const x = brancher(a);
    const y = brancher(b);
    const z = brancher(c);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    await y.appels.de(a.ik())!.decrocher();
    await attendre(() => expect(x.appels.de(b.ik())!.participants).toHaveLength(1));
    const avant = y.sons.length;
    await z.appels.appeler(b.ik(), false);
    await attendre(() => expect(z.appels.issue(b.ik())).toBe("occupe"));
    expect([z.appels.de(b.ik())!.etat, y.manques, y.sons.length]).toEqual(["aucun", ["carole"], avant]);
    expect([x.appels.de(b.ik())!.etat, y.appels.de(a.ik())!.etat]).toEqual(["dans", "dans"]);
    await expect(y.appels.appeler(c.ik(), false)).rejects.toThrow("appel_en_cours");
  });

  it("sonnerie perdue en route (connexion coupée) : redite, elle sonne une fois et l'appel se fait", async () => {
    const x = brancher(a, false, 50);
    const y = brancher(b);
    srv.boites.perdreVolatiles = 2;
    await x.appels.appeler(b.ik(), true);
    await attendreSonnerie(y, a);
    expect(y.appels.de(a.ik())!.sonnerie!.video).toBe(true);
    await y.appels.de(a.ik())!.decrocher();
    await attendre(() => expect(x.appels.de(b.ik())!.participants).toHaveLength(1));
    expect(y.sons).toEqual(["entrant", null]);
  });

  it("refus perdu en route : redit à la sonnerie suivante, sans ressonner", async () => {
    const x = brancher(a, false, 50);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    const vrai = b.c.messagerie().signalerAppel;
    let perdus = 0;
    b.c.messagerie().signalerAppel = (ik, m) => (m.k === "appel_refus" && perdus++ === 0 ? true : vrai(ik, m));
    y.appels.refuser(a.ik());
    await attendre(() => expect(x.appels.issue(b.ik())).toBe("refus"));
    expect([perdus > 1, y.sons, y.manques]).toEqual([true, ["entrant", null], []]);
  });

  it("décroché, présence perdue en route : redite à la sonnerie suivante, l'appelant le voit", async () => {
    const x = brancher(a, false, 50);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    const vrai = b.c.messagerie().signalerAppel;
    let perdues = 0;
    b.c.messagerie().signalerAppel = (ik, m) => (m.k === "appel_present" && perdues++ === 0 ? true : vrai(ik, m));
    await y.appels.de(a.ik())!.decrocher();
    await attendre(() => expect(x.appels.de(b.ik())!.participants).toHaveLength(1));
    expect(perdues).toBeGreaterThan(1);
  });

  /** Le relais d'appel de b échoue `n` fois ; `avant` : juste avant l'échec. */
  function relaisCoupe(n: number, avant: () => unknown = () => undefined): void {
    const vrai = b.c.messagerie().relais;
    b.c.messagerie().relais = async (ik) => {
      if (n-- <= 0) return vrai(ik);
      await avant();
      throw new Error("coupe");
    };
  }

  it("décroché pendant une coupure : ça ressonne avec l'erreur, décroché à nouveau, tous les micros rendus", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), true);
    await attendreSonnerie(y, a);
    relaisCoupe(2);
    const z = y.appels.de(a.ik())!;
    for (let i = 0; i < 2; i++) {
      await z.decrocher();
      expect([z.sonnerie?.video, z.erreur, y.sons.at(-1), y.manques, y.pistes]).toEqual([true, "relais", "entrant", [], []]);
    }
    await z.decrocher();
    await attendre(() => expect(x.appels.de(b.ik())!.participants).toHaveLength(1));
    expect([z.etat, z.erreur, y.sons.at(-1)]).toEqual(["dans", null, null]);
    z.quitter();
    await attendre(() => expect(x.appels.de(b.ik())!.etat).toBe("aucun"));
    expect([...x.pistes, ...y.pistes].map((p) => p.arretee)).toEqual([true, true, true, true]);
  });

  it("décroché pendant une coupure, puis refusé : l'appelant le voit", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    relaisCoupe(1);
    await y.appels.de(a.ik())!.decrocher();
    y.appels.refuser(a.ik());
    await attendre(() => expect(x.appels.issue(b.ik())).toBe("refus"));
    expect([y.manques, y.sons.at(-1), x.pistes.every((p) => p.arretee)]).toEqual([[], null, true]);
  });

  it("décroché pendant une coupure, l'appelant a raccroché entre-temps : appel manqué, rien ne ressonne", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    const z = y.appels.de(a.ik())!;
    relaisCoupe(1, () => {
      x.appels.de(b.ik())!.quitter();
      return attendre(() => expect(z.participants).toHaveLength(0));
    });
    await z.decrocher();
    expect([z.etat, z.sonnerie, y.sons.at(-1), y.manques]).toEqual(["aucun", null, null, ["alice"]]);
  });

  it("décroché pendant une coupure : la sonnerie finit 30 s après le premier signal, pas après l'échec", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    relaisCoupe(1);
    const z = y.appels.de(a.ik())!;
    const vrai = performance.now.bind(performance);
    const heure = vi.spyOn(performance, "now").mockImplementation(() => vrai() + 29_000);
    await z.decrocher();
    expect(z.sonnerie).not.toBeNull();
    await attendre(() => expect(y.manques).toEqual(["alice"]));
    heure.mockRestore();
    expect([z.etat, z.sonnerie, y.sons.at(-1)]).toEqual(["aucun", null, null]);
  });

  it("l'appelant raccroche pendant que le micro de l'autre s'ouvre : micro rendu", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), true);
    await attendreSonnerie(y, a);
    let ouvrir!: () => void;
    y.micro = new Promise((r) => (ouvrir = r));
    const z = y.appels.de(a.ik())!;
    const fin = z.decrocher();
    await attendre(() => expect(y.pistes).toHaveLength(2));
    x.appels.de(b.ik())!.quitter();
    await attendre(() => expect(z.participants).toHaveLength(0));
    ouvrir();
    await fin;
    expect([z.etat, [...x.pistes, ...y.pistes].map((p) => p.arretee), y.manques]).toEqual(["aucun", [true, true, true, true], ["alice vidéo"]]);
  });

  it("raccroché, fin perdue en route : redite à la présence suivante de l'autre, l'appel finit des deux côtés", async () => {
    const x = brancher(a);
    const y = brancher(b);
    await x.appels.appeler(b.ik(), false);
    await attendreSonnerie(y, a);
    const z = y.appels.de(a.ik())!;
    await z.decrocher();
    await attendre(() => expect(x.appels.de(b.ik())!.participants).toHaveLength(1));
    const vrai = b.c.messagerie().signalerAppel;
    let perdues = 0;
    b.c.messagerie().signalerAppel = (ik, m) => (m.k === "appel_fin" && perdues++ === 0 ? true : vrai(ik, m));
    z.quitter();
    expect([z.etat, z.participants]).toEqual(["aucun", []]);
    x.appels.de(b.ik())!.basculerMicro(); // présence redite
    await attendre(() => expect(x.appels.de(b.ik())!.etat).toBe("aucun"));
    expect([perdues, z.etat, [...x.pistes, ...y.pistes].every((p) => p.arretee)]).toEqual([2, "aucun", true]);
    // Rappeler marche aussitôt.
    await y.appels.appeler(a.ik(), false);
    await attendreSonnerie(x, b);
  });

  it("occupé, refus perdu en route : redit, un seul appel manqué", async () => {
    const x = brancher(a, false, 50);
    const y = brancher(b);
    const c = await compte(srv, "carole");
    await lier(b, c, "carole");
    await attendre(() => expect([...b.etat.conversations.values()].map((g) => g.accepte)).toEqual([true, true]));
    await y.appels.appeler(c.ik(), false);
    const vrai = b.c.messagerie().signalerAppel;
    let perdus = 0;
    b.c.messagerie().signalerAppel = (ik, m) => (m.k === "appel_refus" && perdus++ === 0 ? true : vrai(ik, m));
    await x.appels.appeler(b.ik(), false);
    await attendre(() => expect(x.appels.issue(b.ik())).toBe("occupe"));
    expect([perdus > 1, y.manques]).toEqual([true, ["alice"]]);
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
