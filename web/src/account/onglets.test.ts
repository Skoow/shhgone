// Deux onglets (deux graphes de modules, même appareil) et réponse perdue : le coffre du compte ne
// perd rien, et « Se déconnecter » ne laisse rien.
import { beforeEach, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { compteDeLApp, FauxAuthentificateur, fauxServeur } from "./passkey.test-helper";
import { configurerNavigateur } from "./webauthn";

let srv: ReturnType<typeof fauxServeur>, idb: FakeIdb, auth: FauxAuthentificateur;
let panne: (path: string) => boolean;

/** Un onglet : son propre graphe de modules, même appareil (idb). */
async function onglet() {
  vi.resetModules();
  const C = await import("./session.svelte");
  const W = await import("./webauthn");
  W.configurerNavigateur(() => auth.navigateur([]));
  C.configurerCompte({
    net: { origin: "https://shh.test", fetch: (async (u: string, i: RequestInit) => {
      if (panne(new URL(u).pathname)) throw new TypeError("réseau");
      return srv.fetch(u, i);
    }) as never },
    idb: () => idb, agent: () => "Mozilla/5.0 Firefox/140.0", rpId: () => "shh.test",
    planifier: () => undefined,
  });
  return C;
}
const compte = () => [...srv.comptes.values()][0]!;
/** Onglet connecté à un compte créé dans l'app. */
async function connecte() {
  configurerNavigateur(() => auth.navigateur([]));
  await compteDeLApp(srv, idb);
  const c = await onglet();
  await c.seConnecter("defaut", async () => ({ altcha: "x", hp: "", shown_at: "t" }));
  return c;
}

beforeEach(() => {
  srv = fauxServeur();
  idb = fakeIndexedDB();
  auth = new FauxAuthentificateur({ prf: "creation" });
  panne = () => false;
});

it("onglet B écrit le coffre pendant la déconnexion de A : aucune session ne reste sur l'appareil", async () => {
  const a = await connecte();
  const b = await onglet();
  await b.restaurer();
  b.ecouterAutresOnglets();
  const boucle = (async () => {
    for (let i = 0; i < 400 && b.account.etat === "ouvert"; i++) await b.ecrireProfil({ langue: i % 2 ? "fr" : "en" }).catch(() => undefined);
  })();
  await a.seDeconnecter();
  await boucle;
  await new Promise((r) => setTimeout(r, 100));
  expect([...idb.raw().keys()]).not.toContain("shhdrop-compte");
});

it("pseudo changé au serveur, coffre en panne : l'écran et le serveur disent le même pseudo", async () => {
  const a = await connecte();
  panne = (p) => p.includes("vault");
  await a.changerPseudo("Zoe").catch(() => undefined);
  panne = () => false;
  expect(compte().pCanon).toBe("zoe");
  expect(a.account.profil?.pseudo).toBe("Zoe");
});

it("deux onglets : pseudo changé dans A, réglage écrit ensuite dans B : rien n'est défait", async () => {
  const a = await connecte();
  const b = await onglet();
  await b.restaurer();
  await a.changerPseudo("Zoe");
  await b.ecrireTheme("light");
  expect(b.account.profil?.pseudo).toBe("Zoe");
  const c = await onglet();
  await c.restaurer();
  expect(c.account.profil?.pseudo).toBe("Zoe");
  expect(c.themeDuCompte()).toBe("light");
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
