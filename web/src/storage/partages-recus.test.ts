// @vitest-environment happy-dom
// « Partages », onglet « Reçus » (D42-75, demande du propriétaire du 3 décembre) : un partage
// ouvert avec succès n'est gardé QU'AVEC un compte connecté ; on garde son lien (« #K » ou « #lK »),
// jamais le mot de passe (« #K.mdp » refusé) ; état du dernier passage ; « Se déconnecter » efface ;
// page « /s » : mode lu localement, rien d'écrit si la session a disparu entre-temps.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "./fake-idb.test-helper";
import { idbBackend } from "./idb";
import { LIEN_RECU, PARTAGES_DB, cleDe, estSalon, fragmentRecu, nettoyer, ouvrirPartages, type Partage } from "./partages";

const K = "k".repeat(43);
const LIEN = "https://x.example/s#" + K;
const LIEN_SANS_MDP = "https://x.example/s#l" + "q".repeat(43);
const T0 = Date.UTC(2026, 11, 3, 9, 0);
const recu = (o: Partial<Partage> = {}): Partage => ({
  id: "A".repeat(22),
  sorte: "recu",
  origine: "local",
  gestion: "",
  invitation: "",
  lien: LIEN,
  nom: "Photos",
  taille: 10,
  elements: 2,
  creeLe: T0,
  echeance: T0 + 3600_000,
  ouvertures: 2,
  ouverturesMax: 0,
  etat: "actif",
  vuLe: T0,
  finLe: 0,
  detruitIci: false,
  ...o,
});

describe("entrée « recu » (D42-75)", () => {
  it("lien de partage seulement, jamais le mot de passe ; ni gestion ni invitation ; pas un salon", () => {
    expect(nettoyer(recu())).toMatchObject({ sorte: "recu", lien: LIEN });
    expect(nettoyer(recu({ lien: LIEN_SANS_MDP }))?.lien).toBe(LIEN_SANS_MDP);
    // Lien du QR code qui porte le mot de passe, lien de gestion, autre chemin : refusés.
    for (const lien of [LIEN + ".motdepasse", "https://x.example/s#m" + K, "https://x.example/room#c" + K, "https://x.example/x#" + K, "", undefined]) expect(nettoyer(recu({ lien }))).toBeNull();
    expect(nettoyer(recu({ gestion: "https://x.example/s#m" + K }))).toBeNull();
    expect(nettoyer(recu({ invitation: "https://x.example/room#c" + K }))).toBeNull();
    // Champs inconnus (mot de passe) ignorés. Un envoi garde son lien de partage depuis la décision
    // du propriétaire n° 20 (campagne d'essais du 6 décembre), même forme sans mot de passe ; un
    // lien qui porte le mot de passe rend l'entrée invalide, comme pour un reçu.
    expect(nettoyer({ ...recu(), motDePasse: "x" })).not.toHaveProperty("motDePasse");
    const envoi = { ...recu(), sorte: "envoi", gestion: "https://x.example/s#m" + K, ouverturesMax: 1 };
    expect(nettoyer(envoi)?.lien).toBe(LIEN);
    expect(nettoyer({ ...envoi, lien: LIEN + ".motdepasse" })).toBeNull();
    expect(nettoyer({ ...envoi, lien: undefined })).not.toHaveProperty("lien");
    expect(LIEN_RECU.test(LIEN + ".mdp")).toBe(false);
    expect(estSalon(recu())).toBe(false);
    expect(cleDe(recu())).toBe("#" + K);
    expect(fragmentRecu(LIEN_SANS_MDP)).toBe("#l" + "q".repeat(43));
    expect(fragmentRecu(LIEN + ".mdp")).toBe("");
  });

  it("stockage : ajouté, gardé une fois par lien, chiffré (ni lien ni nom en clair)", async () => {
    const idb = fakeIndexedDB();
    const s = (await ouvrirPartages({ backend: idbBackend(idb, PARTAGES_DB), now: () => T0 }))!;
    const p = await s.ajouter({ sorte: "recu", gestion: "", lien: LIEN, nom: "Photos", taille: 10, elements: 2, creeLe: T0, echeance: T0 + 3600_000, ouvertures: 2 });
    expect(p).toMatchObject({ sorte: "recu", lien: LIEN, ouvertures: 2, ouverturesMax: 0, origine: "local" });
    expect((await s.ajouter({ sorte: "recu", gestion: "", lien: LIEN, creeLe: T0, echeance: T0 + 1 })).id).toBe(p.id);
    const raw = [...idb.raw().get(PARTAGES_DB)!.get("entries")!.values()].map((r) => Buffer.from((r as { ct: Uint8Array }).ct).toString("latin1")).join("\n");
    expect(raw.length).toBeGreaterThan(100);
    for (const clair of [K, "Photos"]) expect(raw).not.toContain(clair);
    // Modifier garde le lien.
    expect((await s.modifier(p.id, { ouvertures: 0, vuLe: T0 + 5 }))?.lien).toBe(LIEN);
    await expect(s.ajouter({ sorte: "recu", gestion: "", lien: LIEN + ".mdp", creeLe: T0, echeance: T0 })).rejects.toThrow();
  });
});

describe("memoriserRecu, finirRecu, page « /s » (D42-75)", () => {
  let idb: FakeIdb;
  let P: typeof import("./partages.svelte");
  beforeEach(async () => {
    vi.resetModules();
    idb = fakeIndexedDB();
    vi.stubGlobal("indexedDB", idb);
    sessionStorage.clear();
    P = await import("./partages.svelte");
  });
  afterEach(() => vi.unstubAllGlobals());
  const ouvert = (o: Partial<import("./partages.svelte").Recu> = {}) => ({ lien: LIEN, nom: "Photos", taille: 10, elements: 2, echeance: Date.now() + 3600_000, restantes: 3, ...o });

  it("sans compte : jamais gardé, aucune base", async () => {
    await P.passerSansCompte();
    await P.memoriserRecu(ouvert());
    expect(await P.tousLesPartages()).toEqual([]);
    expect([...idb.raw().keys()]).not.toContain(PARTAGES_DB);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(K);
  });

  it("avec un compte : ajouté (signal « ajout » pour le coffre), puis mis à jour ici seulement ; déconnexion : effacé", async () => {
    await P.passerAuCompte();
    const vus: string[] = [];
    P.surChangement((c) => vus.push(c.sorte + ":" + c.partage.sorte));
    await P.memoriserRecu(ouvert({ restantes: 3 }));
    const [a] = await P.tousLesPartages();
    expect(a).toMatchObject({ sorte: "recu", lien: LIEN, nom: "Photos", ouvertures: 3, taille: 10, elements: 2 });
    expect(vus).toEqual(["ajout:recu"]);
    // Retour : dernier état connu, aucun nouveau signal (l'état n'est pas synchronisé).
    await P.memoriserRecu(ouvert({ restantes: 0 }));
    const l = await P.tousLesPartages();
    expect(l).toHaveLength(1);
    expect(l[0]!.ouvertures).toBe(0);
    expect(vus).toEqual(["ajout:recu"]);
    // Introuvable au retour : « Terminé » ; un lien inconnu ne crée rien.
    await P.finirRecu("https://x.example/s#" + "z".repeat(43));
    await P.finirRecu(LIEN);
    const [f] = await P.tousLesPartages();
    expect(f!.etat).toBe("detruit");
    expect(f!.finLe).toBeGreaterThan(0);
    expect(await P.tousLesPartages()).toHaveLength(1);
    // Nom hostile (contrôle) : gardé sans nom.
    await P.memoriserRecu(ouvert({ lien: LIEN_SANS_MDP, nom: "a\u0007b" }));
    expect((await P.tousLesPartages()).find((p) => p.lien === LIEN_SANS_MDP)?.nom).toBe("");
    await P.quitterCompte();
    expect([...idb.raw().keys()]).not.toContain(PARTAGES_DB);
    expect(await P.tousLesPartages()).toEqual([]);
  });

  it("retirer de ma liste : retiré (signal « retrait »), le partage n'est pas touché", async () => {
    await P.passerAuCompte();
    await P.memoriserRecu(ouvert());
    const vus: string[] = [];
    P.surChangement((c) => vus.push(c.sorte));
    const [a] = await P.tousLesPartages();
    await P.retirerPartage(a!.id);
    expect(await P.tousLesPartages()).toEqual([]);
    expect(vus).toEqual(["retrait"]);
  });

  it("page « /s » : session gardée → gardé ; session disparue entre-temps (déconnexion ailleurs) → rien d'écrit ; sans session → rien, et rien d'effacé", async () => {
    let session = true;
    await P.modePageDuLien(async () => session);
    expect(P.mesPartages.mode).toBe("compte");
    await P.memoriserRecu(ouvert());
    expect(await P.tousLesPartages()).toHaveLength(1);
    session = false;
    await P.memoriserRecu(ouvert({ lien: LIEN_SANS_MDP }));
    expect((await P.tousLesPartages()).map((p) => p.lien)).toEqual([LIEN]);

    vi.resetModules();
    const Q = await import("./partages.svelte");
    await Q.modePageDuLien(async () => false);
    expect(Q.mesPartages.mode).toBe("onglet");
    await Q.memoriserRecu(ouvert({ lien: LIEN_SANS_MDP }));
    // La base du compte n'est ni effacée ni écrite par la page « /s » (la coque s'en charge).
    expect([...idb.raw().keys()]).toContain(PARTAGES_DB);
  });
});
