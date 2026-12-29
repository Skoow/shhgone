// Deux onglets (deux graphes de modules, même appareil), rechargement, horloge fausse et réponse
// perdue : le coffre du compte ne perd rien.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { unb64u } from "../engine/pure";
import { cleRecupDerivees, cleRecupLire } from "../engine/index";
import { memoryBackend } from "../storage/idb";
import { FauxAuthentificateur, fauxServeur } from "./passkey.test-helper";

type Srv = ReturnType<typeof fauxServeur>;
let srv: Srv, idb: FakeIdb, backend: ReturnType<typeof memoryBackend>, auth: FauxAuthentificateur;
/** Coupe la réponse (après traitement) des requêtes choisies. */
let perdre: (path: string) => boolean;
let panne: (path: string) => boolean;

/** Un onglet : son propre graphe de modules, même appareil (idb, base des partages). */
async function onglet(o: { maintenant?: () => number } = {}) {
  vi.resetModules();
  const C = await import("./session.svelte");
  const W = await import("./webauthn");
  const P = await import("../storage/partages.svelte");
  const L = await import("../storage/cle-liste");
  const K = await import("./keys");
  const V = await import("./vaults");
  let planifie: (() => void) | null = null;
  W.configurerNavigateur(() => auth.navigateur([]));
  P.configurerPartages(backend, { mode: "compte" });
  C.configurerCompte({
    net: { origin: "https://shh.test", fetch: (async (u: string, i: RequestInit) => {
      const p = new URL(u).pathname;
      if (panne(p)) throw new TypeError("réseau");
      const r = await srv.fetch(u, i);
      if (perdre(p)) throw new TypeError("réseau");
      return r;
    }) as never },
    idb: () => idb, agent: () => "Mozilla/5.0 Firefox/140.0", rpId: () => "shh.test",
    planifier: (_ms, f) => ((planifie = f), () => (planifie = null)),
    ...(o.maintenant ? { maintenant: o.maintenant } : {}),
  });
  return { C, P, L, K, V, tic: () => planifie?.(), attend: () => planifie !== null };
}
type Onglet = Awaited<ReturnType<typeof onglet>>;
const compte = () => [...srv.comptes.values()][0]!;
async function inscrire(t: Onglet) {
  await t.C.preparerInscription({ altcha: "p", hp: "", shown_at: "t" });
  await t.C.creerPasskey("Lea", "fr");
  const cle = t.C.cleAffichee();
  await t.C.terminerInscription();
  return async () => {
    const c = compte();
    const k = await t.K.ouvrirRecup((await cleRecupDerivees(await cleRecupLire(cle))).kekR, c.h, unb64u(c.envR));
    const cles = await t.K.clesDuCompte(k);
    return t.V.priveDeJson(await t.V.ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, c.coffres.prive.gen));
  };
}
const preuve = async () => ({ altcha: "x", hp: "", shown_at: "t" });
const lien = (x: string) => "https://shh.test/s#m" + x.repeat(43);
const envoi = (x: string, creeLe = Date.now()) => ({ sorte: "envoi" as const, gestion: lien(x), creeLe, echeance: Date.now() + 86_400_000, ouverturesMax: 1, taille: 5, elements: 1 });

beforeEach(() => {
  srv = fauxServeur();
  idb = fakeIndexedDB();
  backend = memoryBackend();
  auth = new FauxAuthentificateur({ prf: "creation" });
  perdre = panne = () => false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("horloge de l'appareil en avance de 40 jours : le coffre garde un envoi encore actif", async () => {
  const a = await onglet();
  const lire = await inscrire(a);
  await a.P.garderPartage(envoi("A"));
  await a.C.seDeconnecter();
  expect((await lire()).envois).toHaveLength(1);
  const b = await onglet({ maintenant: () => Date.now() + 40 * 86_400_000 });
  await b.C.seConnecter("defaut", preuve);
  expect((await lire()).envois).toHaveLength(1);
});

it("salon renommé puis page rechargée avant l'écriture différée, puis « Se déconnecter » : le nouveau nom est au coffre", async () => {
  const a = await onglet();
  const lire = await inscrire(a);
  const kl = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const poser = (t: Onglet) => t.L.poserCle(kl);
  poser(a);
  const s = { gestion: "https://shh.test/r#s" + "S".repeat(43), invitation: "https://shh.test/r#c" + "I".repeat(43), echeance: Date.now() + 86_400_000, retour: { jeton: "J".repeat(43), siege: 0, kMaitre: "K".repeat(43), pseudo: "Lea", couleur: 0 } };
  await a.P.memoriserSalon({ ...s, nom: "Ancien" });
  a.tic();
  await vi.waitFor(async () => expect((await lire()).salons).toHaveLength(1));
  await a.P.memoriserSalon({ ...s, nom: "Nouveau", retour: { ...s.retour, kMaitre: "N".repeat(42) + "A" } });
  const b = await onglet(); // rechargement
  poser(b);
  await b.C.restaurer();
  expect(b.C.account.etat).toBe("ouvert");
  if (b.attend()) b.tic();
  await b.C.seDeconnecter();
  expect(JSON.stringify((await lire()).salons)).toContain("Nouveau");
});

it("envoi fait dans l'onglet B, « Se déconnecter » dans l'onglet A : l'envoi est au coffre", async () => {
  const a = await onglet();
  const lire = await inscrire(a);
  const b = await onglet();
  await b.C.restaurer();
  b.C.ecouterAutresOnglets();
  await b.P.garderPartage(envoi("B"));
  await a.C.seDeconnecter();
  await vi.waitFor(() => expect(b.C.account.etat).toBe("absent"));
  await new Promise((r) => setTimeout(r, 50));
  expect((await lire()).envois).toHaveLength(1);
});

it("onglet B écrit le coffre pendant la déconnexion de A : aucune session ne reste sur l'appareil", async () => {
  const a = await onglet();
  await inscrire(a);
  const b = await onglet();
  await b.C.restaurer();
  b.C.ecouterAutresOnglets();
  const boucle = (async () => { for (let i = 0; i < 400 && b.C.account.etat === "ouvert"; i++) await b.C.ecrirePrive((p) => ({ ...p }), { differe: false }).catch(() => undefined); })();
  // Base des partages lente à effacer (disque) : le signal aux autres onglets part après.
  a.P.configurerPartages({ ...backend, drop: async () => { await new Promise((r) => setTimeout(r, 100)); await backend.drop(); } }, { mode: "compte" });
  await a.C.seDeconnecter();
  await boucle;
  await new Promise((r) => setTimeout(r, 100));
  expect([...idb.raw().keys()]).not.toContain("shhdrop-compte");
});

it("pseudo changé au serveur, coffre en panne : l'écran et le serveur disent le même pseudo, ou réessayer suffit", async () => {
  const a = await onglet();
  await inscrire(a);
  panne = (p) => p.includes("vault");
  await a.C.changerPseudo("Zoe").catch(() => undefined);
  panne = () => false;
  expect(compte().pCanon).toBe("zoe");
  expect(a.C.account.profil?.pseudo).toBe("Zoe");
});

it("deux onglets : pseudo changé dans A, photo ou réglage écrit ensuite dans B : rien n'est défait", async () => {
  const a = await onglet();
  await inscrire(a);
  const b = await onglet();
  await b.C.restaurer();
  await a.C.changerPseudo("Zoe");
  await b.C.ecrireTheme("light");
  expect(b.C.account.profil?.pseudo).toBe("Zoe");
  const c = await onglet();
  await c.C.restaurer();
  expect(c.C.account.profil?.pseudo).toBe("Zoe");
  expect(c.C.themeDuCompte()).toBe("light");
});

it("deux onglets : retrait dans A, ajout dans B, écritures croisées : le retrait tient, l'ajout aussi", async () => {
  const a = await onglet();
  const lire = await inscrire(a);
  const id = await a.P.garderPartage(envoi("A"));
  a.tic();
  await vi.waitFor(async () => expect((await lire()).envois).toHaveLength(1));
  const b = await onglet();
  await b.C.restaurer();
  await a.P.retirerPartage(id!);
  await b.P.garderPartage(envoi("B"));
  b.tic(); a.tic();
  await vi.waitFor(async () => expect((await lire()).envois.map((e) => e.gestion)).toEqual([lien("B")]));
});
