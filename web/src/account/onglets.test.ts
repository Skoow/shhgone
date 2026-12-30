// Deux onglets (deux graphes de modules, même appareil) : « Se déconnecter » ne laisse rien, une session rouverte
// ailleurs est reprise.
import { beforeEach, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { compteDeLApp, ecrireParLApp, FauxAuthentificateur, fauxServeur } from "./passkey.test-helper";
import { configurerNavigateur } from "./webauthn";

let srv: ReturnType<typeof fauxServeur>, idb: FakeIdb, auth: FauxAuthentificateur;

/** Un onglet : son propre graphe de modules, même appareil (idb). */
async function onglet() {
  vi.resetModules();
  const C = await import("./session.svelte");
  const W = await import("./webauthn");
  W.configurerNavigateur(() => auth.navigateur([]));
  C.configurerCompte({
    net: { origin: "https://shh.test", fetch: srv.fetch },
    idb: () => idb, agent: () => "Mozilla/5.0 Firefox/140.0", rpId: () => "shh.test",
  });
  return C;
}
const compte = () => [...srv.comptes.values()][0]!;
/** Onglet connecté à un compte créé dans l'app. */
async function connecte() {
  configurerNavigateur(() => auth.navigateur([]));
  await compteDeLApp(srv);
  const c = await onglet();
  await c.seConnecter("defaut", async () => ({ altcha: "x", hp: "", shown_at: "t" }));
  return c;
}

beforeEach(() => {
  srv = fauxServeur();
  idb = fakeIndexedDB();
  auth = new FauxAuthentificateur({ prf: "creation" });
});

it("onglet B relit le coffre changé par l'app pendant la déconnexion de A : aucune session ne reste sur l'appareil", async () => {
  const a = await connecte();
  const b = await onglet();
  await b.restaurer();
  b.ecouterAutresOnglets();
  const boucle = (async () => {
    for (let i = 0; i < 400 && b.account.etat === "ouvert"; i++) {
      await ecrireParLApp(compte(), { langue: i % 2 ? "fr" : "en" });
      await b.etatCompte().catch(() => undefined);
    }
  })();
  await a.seDeconnecter();
  await boucle;
  await new Promise((r) => setTimeout(r, 100));
  expect([...idb.raw().keys()]).not.toContain("shhdrop-compte");
});

it("connexion refaite dans B : A, dont la session est fermée par le serveur, garde celle de B et la reprend", async () => {
  const a = await connecte();
  const b = await onglet();
  await b.seConnecter("defaut", async () => ({ altcha: "x", hp: "", shown_at: "t" }));
  await expect(a.etatCompte()).rejects.toThrow();
  expect(a.account.etat).toBe("ouvert");
  expect(a.account.sessionFermee).toBe(false);
  const c = await onglet();
  await c.restaurer();
  expect(c.account.etat).toBe("ouvert");
});

it("au démarrage, les enregistrements d'une ancienne version partent de l'appareil", async () => {
  await connecte();
  const e = idb.raw().get("shhdrop-compte")!.get("entries")!;
  e.set("verrou", { iv: new Uint8Array(12), ct: new Uint8Array(16) });
  const c = await onglet();
  await c.restaurer();
  expect([...e.keys()]).not.toContain("verrou");
  expect(c.account.etat).toBe("ouvert");
});
