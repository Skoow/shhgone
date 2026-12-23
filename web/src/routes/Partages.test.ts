// @vitest-environment happy-dom
// « Partages » (/shares) et « Salons » (/rooms) (spec §33, D42-30 ; deux pages depuis le
// 28 novembre) : vide (sans rien créer sur l'appareil), onglets « En cours (n) » / « Terminés (n) »
// (Partages : « En cours » / « Ouverts » / « Terminés », envoyés et reçus ensemble, retours du
// 12 décembre), lignes (« Se termine le 3 déc. à 16 h 15 (dans 8 h 26) » ; plus d'étiquette
// En cours / Terminé, seule « Plus d'ouverture » reste), « Supprimer le partage » par le lien de
// gestion, « Effacer l'historique » (Oui / Non, garde les actifs),
// salon (« Détruire la discussion », « Copier l'invitation »), salons rejoints et couronne de l'admin
// (D42-69), confirmation par passkey de la liste de Salons (décision du propriétaire du 6 décembre :
// code d'accès retiré) ; stockage refusé dit à l'écran.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";

const MANAGE = "https://x.example/s#m" + "m".repeat(43);
const MANAGE2 = "https://x.example/s#m" + "n".repeat(43);
const MANAGE3 = "https://x.example/s#m" + "o".repeat(43);
const SALON_G = "https://x.example/salon#s" + "s".repeat(43);
const SALON_I = "https://x.example/salon#c" + "c".repeat(43);
let svelte: typeof import("svelte");
let app: Record<string, unknown> | null = null;
const net = vi.hoisted(() => ({ destroyShare: vi.fn(), shareStatus: vi.fn(), watchShares: vi.fn(), freeDayToday: vi.fn(async (): Promise<{ octets: number } | null> => null) }));
/** Surveillance en direct : par défaut, attend sans fin (jusqu'à l'arrêt de la page) ; jamais le vrai réseau. */
const attendre = (_s: unknown, _o: unknown, signal?: AbortSignal) => new Promise((_ok, ko) => signal?.addEventListener("abort", () => ko(new DOMException("annulé", "AbortError"))));
const copies: string[] = [];

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", fakeIndexedDB());
  net.destroyShare.mockReset().mockResolvedValue(undefined);
  net.shareStatus.mockReset();
  net.watchShares.mockReset().mockImplementation(attendre);
  net.freeDayToday.mockReset().mockResolvedValue({ octets: 0 }) // jamais null par défaut : pas de nouvel essai qui déborde sur le test suivant;
  copies.length = 0;
  vi.doMock("../index", async (orig) => ({ ...(await orig<typeof import("../index")>()), ...net }));
  vi.doMock("../ui/clipboard", () => ({ copyText: async (s: string) => (copies.push(s), "copied") }));
  svelte = await import("svelte");
  (await import("../i18n/i18n.svelte")).setLang("fr");
  // Avec un compte ouvert (D42-73) ; « sans compte » : describe plus bas.
  sessionStorage.clear();
  await (await import("../storage/partages.svelte")).passerAuCompte();
  // Liste de « Salons » confirmée par la passkey (simulée ici ; décision du propriétaire du 6 décembre).
  await ouvrirSalons();
});
/** Compte simulé pour la confirmation : passkey avec PRF, coffre vide. */
const compteSimule = (annuler = false) => ({
  preparer: async () => undefined,
  prete: () => true,
  confirmer: async () => {
    if (annuler) throw new Error("annule");
    return { credId: new Uint8Array([1, 2]) as Uint8Array<ArrayBuffer>, prf: new Uint8Array(32).fill(3) as Uint8Array<ArrayBuffer> };
  },
  refaire: async () => undefined,
});
async function ouvrirSalons() {
  const C = await import("../salon/confirmation.svelte");
  C.configurerConfirmation({ derivation: async (x) => x.slice() as Uint8Array<ArrayBuffer>, compte: compteSimule() });
  await C.preparerConfirmation();
  expect(await C.confirmer()).toBe("ok");
}
afterEach(() => {
  if (app) void svelte.unmount(app);
  app = null;
  document.body.innerHTML = "";
  vi.doUnmock("../index");
  vi.doUnmock("../ui/clipboard");
  vi.unstubAllGlobals();
});
const settle = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 0));
  svelte.flushSync();
};
async function page(sorte: "envoi" | "salon" = "envoi") {
  const P = (await import("./Partages.svelte")).default;
  app = svelte.mount(P as never, { target: document.body, props: { sorte } }) as Record<string, unknown>;
  await settle();
}
const texte = () => document.body.textContent!.replace(/\s+/g, " ");
const bouton = (re: RegExp, root: ParentNode = document) => [...root.querySelectorAll("button")].find((b) => re.test(b.textContent!.replace(/\s+/g, " ").trim()))!;
const click = async (b: HTMLElement) => {
  b.click();
  await settle();
};
const cartes = () => [...document.querySelectorAll<HTMLElement>("[data-share-card]")];
/** « 29 nov. à 12 h 14 » à l'heure locale, comme la page. */
const jourHeure = (ms: number) => {
  const d = new Date(Math.round(ms / 60_000) * 60_000);
  return `${d.getDate()}\u00a0${new Intl.DateTimeFormat("fr", { month: "short" }).format(d)} à ${d.getHours()}\u202fh\u202f${String(d.getMinutes()).padStart(2, "0")}`;
};
const onglet = (o: "on" | "open" | "off") => click(document.querySelector<HTMLElement>(`[data-tab=${o}]`)!);

describe("Partages", () => {
  it("vide : titre seul (plus de sous-titre, 12 décembre), titre et icône sur la même ligne, aucun second lien d'envoi, plus de phrase du bas ; aucune base créée", async () => {
    const idb = globalThis.indexedDB as unknown as ReturnType<typeof fakeIndexedDB>;
    // Seule la confirmation de Salons (beforeEach, décision du propriétaire du 6 décembre) a écrit
    // sur l'appareil : son réglage. La page vide, elle, ne crée ni n'écrit rien.
    const surDisque = () => [...idb.raw()].map(([n, stores]) => [n, [...stores].map(([s, m]) => [s, [...m.keys()]])]);
    const avant = JSON.stringify(surDisque());
    await page();
    expect(document.querySelector("h1")!.textContent).toBe("Partages");
    // Plus de phrase sous le titre ni de « Nouveau partage » (décision du propriétaire du 12 décembre).
    expect(texte()).not.toContain("Vos partages envoyés et ceux reçus avec ce compte");
    expect(texte()).not.toContain("Nouveau partage");
    expect(document.querySelector("[data-shares-empty=envoi]")).not.toBeNull();
    expect(texte()).toContain("Aucun partage de fichiers");
    // Un seul endroit pour créer : le bouton en tête de page ; plus de second lien dans l'encadré vide.
    expect(document.querySelector("[data-shares-empty=envoi] a")).toBeNull();
    // L'icône et le titre dans le même en-tête ; la phrase dessous.
    const vide = document.querySelector("[data-shares-empty=envoi]")!;
    expect(vide.querySelector(".hd")!.textContent!.trim()).toBe("Aucun partage de fichiers");
    expect(vide.querySelector(".hd .art svg")).not.toBeNull();
    // Plus de phrase du bas sur la liste et le compte (3 décembre).
    expect(document.querySelector("[data-shares-device]")).toBeNull();
    expect(texte()).not.toMatch(/Avec votre compte|Cette liste s'efface/);
    expect(document.querySelector("[data-history-clear]")).toBeNull();
    expect(document.querySelector("[data-tabs]")).toBeNull();
    expect(JSON.stringify(surDisque())).toBe(avant);
  });

  it("une page par sorte : les salons ne sont jamais dans Partages, ni les envois dans Salons", async () => {
    const { garderPartage } = await import("../storage/partages.svelte");
    const now = Date.now();
    await garderPartage({ sorte: "envoi", gestion: MANAGE, creeLe: now, echeance: now + 3600_000, ouverturesMax: 1, taille: 1, elements: 1, nom: "Devis" });
    await garderPartage({ sorte: "salon", gestion: SALON_G, invitation: SALON_I, creeLe: now, echeance: now + 3600_000 });
    await page("envoi");
    expect(cartes().map((c) => c.getAttribute("data-sorte"))).toEqual(["envoi"]);
    svelte.unmount(app!);
    app = null;
    await page("salon");
    expect(document.querySelector("h1")!.textContent).toBe("Discussions");
    expect(texte()).toContain("Vos discussions créées ou rejointes, sur tous vos appareils.");
    expect(cartes().map((c) => c.getAttribute("data-sorte"))).toEqual(["salon"]);
  });

  it("envoi en cours : icône ↑ (envoyé), « Se termine le … (… h …) », ouvertures, taille ; « Supprimer le partage » le dit pour tout le monde", async () => {
    const { garderPartage } = await import("../storage/partages.svelte");
    const now = Date.now();
    const echeance = now + 3 * 3600_000;
    await garderPartage({ sorte: "envoi", gestion: MANAGE, creeLe: now, echeance, ouverturesMax: 3, taille: 2048, elements: 2, nom: "Devis" });
    await page();
    const [e] = cartes();
    // Envoyés et reçus dans la même liste (12 décembre) : le sens est dit par l'icône (↑ envoyé).
    const ic = e!.querySelector("[data-share-icon]")!;
    expect(ic.getAttribute("data-share-icon")).toBe("envoi");
    expect(ic.getAttribute("title")).toBe("Envoyé");
    expect(e!.querySelector("h3")!.textContent).toBe("Devis");
    // Plus d'étiquette « En cours » (12 décembre) : elle redisait l'onglet.
    expect(e!.querySelector("[data-share-tag]")).toBeNull();
    expect(document.querySelector("[data-tab=on]")!.getAttribute("aria-selected")).toBe("true");
    const fin = e!.querySelector("[data-share-end]")!;
    expect(fin.textContent).toMatch(new RegExp(`^Se termine le ${jourHeure(echeance)} \\(dans (2\u202fh\u202f5\\d\u202fmin|3\u202fh|3\u202fh\u202f01\u202fmin)\\)$`));
    // « 3 h 01 min » : échéance de test hors du quart d'heure, arrondie à la minute supérieure, comptée
    // depuis la minute commencée (même écart que l'heure affichée, comme la page de gestion).
    // Le temps restant, entre parenthèses, en italique (CSS de .rel).
    expect(fin.querySelector(".rel")!.textContent).toMatch(/^\(dans /);
    expect(e!.textContent).toContain("Ouvert 0 / 3");
    expect(e!.textContent).toContain("2\u202féléments");
    // Plus de « s'efface dans » ni de « créé le ».
    expect(texte()).not.toMatch(/S'efface dans|Créé le/);
    // Jamais affiché : le lien de gestion d'un envoi.
    expect(document.body.textContent).not.toContain("m".repeat(43));
    // Supprimer le partage (confirmation sur place) : pour tout le monde, par le lien de gestion seul.
    await click(bouton(/^Supprimer le partage$/, e));
    expect(texte()).toContain("Supprimer ce partage pour tout le monde ? Plus personne ne pourra l'ouvrir.".replace(/\s+/g, " "));
    await click(bouton(/^Supprimer$/, e));
    expect(net.destroyShare).toHaveBeenCalledWith(MANAGE, location.origin);
    // Détruit : il passe dans l'onglet « Terminés ».
    await vi.waitFor(() => expect(document.querySelector("[data-tab=off]")!.textContent).toBe("Terminés (1)"));
    expect(document.querySelector("[data-tab=on]")!.textContent).toBe("En cours (0)");
    await onglet("off");
    expect(document.querySelector("[data-tab=off]")!.getAttribute("aria-selected")).toBe("true");
    const fini = cartes()[0]!;
    expect(fini.getAttribute("data-state")).toBe("detruit");
    // Compte d'ouvertures plus suivi : le dernier connu serait peut-être faux.
    expect(fini.querySelector("[data-opens]")).toBeNull();
    // Plus d'étiquette « Terminé » (12 décembre) : l'onglet et « Terminé le … » le disent.
    expect(fini.querySelector("[data-share-tag]")).toBeNull();
    expect(fini.querySelector("[data-share-end]")!.textContent).toMatch(/^Terminé le \d+\s\S+ à \d+\u202fh\u202f\d\d \(il y a moins d'une minute\)$/);
    expect(fini.textContent).toContain("Supprimé par vous.");
    // Supprimé par la personne elle-même : la page reste sur « En cours » (PG-12 ne bascule que sur une fin venue d'ailleurs).
  });

  // « Retirer de la liste » retiré de Partages (0145d46d, retours du 12 décembre) : un partage en
  // cours reste dans la liste jusqu'à sa fin, seul « Supprimer le partage » (pour tout le monde) agit.
  it("partage en cours : plus de « Retirer de la liste » ; seul « Supprimer le partage », rien n'est détruit à l'affichage", async () => {
    const { garderPartage, tousLesPartages } = await import("../storage/partages.svelte");
    const now = Date.now();
    await garderPartage({ sorte: "envoi", gestion: MANAGE, creeLe: now, echeance: now + 3600_000, ouverturesMax: 1, taille: 1, elements: 1 });
    await page();
    const e = cartes()[0]!;
    expect(e.textContent).toContain("Partage sans nom");
    expect(bouton(/^Retirer/, e)).toBeUndefined();
    expect(e.querySelector("[data-share-remove]")).toBeNull();
    expect(bouton(/^Supprimer le partage$/, e)).toBeDefined();
    expect(net.destroyShare).not.toHaveBeenCalled();
    expect(await tousLesPartages()).toHaveLength(1);
  });

  it("terminés : « Effacer l'historique » (Oui / Non) retire tous les terminés et garde les actifs ; plus de « Retirer » un par un", async () => {
    const { garderPartage, noterDetruit, tousLesPartages } = await import("../storage/partages.svelte");
    const now = Date.now();
    const a = await garderPartage({ sorte: "envoi", gestion: MANAGE, creeLe: now, echeance: now + 3600_000, ouverturesMax: 1, taille: 1, elements: 1, nom: "Actif" });
    const b = await garderPartage({ sorte: "envoi", gestion: MANAGE2, creeLe: now, echeance: now + 3600_000, ouverturesMax: 1, taille: 1, elements: 1, nom: "Fini 1" });
    const c = await garderPartage({ sorte: "envoi", gestion: MANAGE3, creeLe: now, echeance: now + 3600_000, ouverturesMax: 1, taille: 1, elements: 1, nom: "Fini 2" });
    await garderPartage({ sorte: "salon", gestion: SALON_G, invitation: SALON_I, creeLe: now, echeance: now - 1000 });
    await noterDetruit(b!);
    await noterDetruit(c!);
    await page();
    // Onglets : « En cours » par défaut ; « Ouverts » (12 décembre) ; les terminés dans le dernier.
    expect([...document.querySelectorAll("[data-tabs] [role=tab]")].map((o) => o.textContent)).toEqual(["En cours (1)", "Ouverts (0)", "Terminés (2)"]);
    expect(document.querySelector("[data-tab=on]")!.getAttribute("aria-selected")).toBe("true");
    expect(cartes().map((x) => x.querySelector("h3")!.textContent)).toEqual(["Actif"]);
    expect(document.querySelector("[data-history-clear]")).toBeNull();
    await onglet("off");
    expect(cartes().map((x) => x.querySelector("h3")!.textContent).sort()).toEqual(["Fini 1", "Fini 2"]);
    // Plus de « Retirer » un par un (0145d46d, 12 décembre) : « Effacer l'historique » seul.
    for (const fini of cartes()) {
      expect(fini.querySelector("[data-share-remove]")).toBeNull();
      expect(bouton(/^Retirer/, fini)).toBeUndefined();
    }
    // Effacer l'historique : « Non » ne fait rien ; « Oui » retire les terminés de cette page.
    const zone = document.querySelector<HTMLElement>("[data-history-clear]")!;
    await click(bouton(/^Effacer l'historique$/, zone));
    expect(texte()).toContain("Retirer de la liste les 2 partages terminés ? Ceux en cours restent.".replace(/\s+/g, " "));
    await click(bouton(/^Non$/, zone));
    expect((await tousLesPartages()).map((p) => p.id)).toEqual(expect.arrayContaining([a, b, c]));
    expect(await tousLesPartages()).toHaveLength(4);
    await click(bouton(/^Effacer l'historique$/, document.querySelector<HTMLElement>("[data-history-clear]")!));
    await click(bouton(/^Oui$/, document.querySelector<HTMLElement>("[data-history-clear]")!));
    // L'actif reste ; le salon terminé (autre page) aussi.
    expect((await tousLesPartages()).map((p) => p.sorte + ":" + (p.nom || "salon")).sort()).toEqual(["envoi:Actif", "salon:salon"]);
    expect(cartes()).toEqual([]);
    expect(document.querySelector("[data-history-clear]")).toBeNull();
    await onglet("on");
    expect(cartes().map((x) => x.querySelector("h3")!.textContent)).toEqual(["Actif"]);
    expect(net.destroyShare).not.toHaveBeenCalled();
  });

  it("Salons : « Effacer l'historique » dit ce qu'il efface et vide aussi la base des salons de cet appareil (état MLS du salon en cours gardé)", async () => {
    const { garderPartage, tousLesPartages } = await import("../storage/partages.svelte");
    const preuve = await import("../salon/preuve");
    const now = Date.now();
    await garderPartage({ sorte: "salon", gestion: SALON_G, invitation: SALON_I, creeLe: now, echeance: now - 1000 });
    // Salon en cours (autre que celui de la liste) : son état gardé, avec un message.
    const i = await preuve.indexEtat("J".repeat(43));
    const env = new TextEncoder().encode("message gardé");
    await preuve.ecrireEtat(i, { etat: new Uint8Array([7, 7]), jeton: "J".repeat(43), siege: 2, nonce: new Uint8Array(16), dernierSeq: 9, depart: 0, dernierR: 0, places: 4, silence: 0, averti: null, journal: [{ seq: 9, siege: 1, epoque: 1, env, vuMs: null }], carnet: [] }, now + 3600_000);
    await page("salon");
    await onglet("off");
    const zone = document.querySelector<HTMLElement>("[data-history-clear]")!;
    await click(bouton(/^Effacer l'historique$/, zone));
    expect(texte()).toContain(
      "Retirer de la liste la seule discussion terminée et effacer de cet appareil les messages et pièces jointes de toutes vos discussions ? Les discussions en cours restent dans la liste, et vous y gardez votre place.".replace(/\s+/g, " "),
    );
    await click(bouton(/^Oui$/, document.querySelector<HTMLElement>("[data-history-clear]")!));
    for (let k = 0; k < 20 && (await preuve.lireEtat(i))?.journal.length !== 0; k++) await settle();
    expect(await tousLesPartages()).toEqual([]);
    const e = await preuve.lireEtat(i);
    expect(e?.journal).toEqual([]);
    expect(e?.etat).toEqual(new Uint8Array([7, 7]));
    expect(e?.dernierSeq).toBe(9);
  });

  it("Salons : « Détruire la discussion » (page du lien de gestion), « Copier l'invitation », date de fin, sans étiquette", async () => {
    const { garderPartage } = await import("../storage/partages.svelte");
    const now = Date.now();
    const echeance = now + 24 * 3600_000;
    await garderPartage({ sorte: "salon", gestion: SALON_G, invitation: SALON_I, creeLe: now, echeance });
    await page("salon");
    const s = cartes()[0]!;
    expect(s.querySelector("[data-share-icon]")!.getAttribute("data-share-icon")).toBe("salon");
    expect(s.querySelector("h3")!.textContent).toBe("Discussion");
    // Plus d'étiquette « En cours » (12 décembre) : elle redisait l'onglet.
    expect(s.querySelector("[data-share-tag]")).toBeNull();
    expect(s.querySelector("[data-share-end]")!.textContent).toMatch(new RegExp(`^Se termine le ${jourHeure(echeance)} \\(dans (23\u202fh\u202f5\\d\u202fmin|1\u202fj)\\)$`));
    // Lien de gestion vers CE site (le fragment seulement est repris de l'entrée).
    // Bouton, jamais un lien : le secret de gestion n'entre ni dans l'adresse ni dans
    // l'historique du navigateur (audit du 5 décembre) ; il est remis en mémoire à « /room ».
    const gerer = s.querySelector<HTMLButtonElement>("button[data-room-manage]")!;
    // SALON-ACCES-9 et 14 (6 décembre) : plus de « Gérer le salon » ni de « Retirer de la liste »
    // pour un salon créé encore ouvert ; « Détruire la discussion » mène à la page du lien de gestion.
    expect(gerer.textContent).toBe("Détruire la discussion");
    expect(s.textContent).not.toContain("Retirer de la liste");
    expect(s.innerHTML).not.toContain(SALON_G.slice(SALON_G.indexOf("#") + 2));
    const { reprendreFragment } = await import("../salon/liens");
    gerer.click();
    expect(reprendreFragment()).toBe(SALON_G.slice(SALON_G.indexOf("#")));
    expect(location.pathname).toBe("/room");
    expect(location.hash).toBe("");
    expect(reprendreFragment()).toBeNull();
    // Créé ici : couronne « Vous l'avez créé ». Le créateur rouvre son salon même sans retour gardé
    // (5 décembre ; créateur en un clic, campagne d'essais du 6 décembre) : « Ouvrir la discussion ».
    expect(s.querySelector("[data-room-admin]")!.getAttribute("aria-label")).toBe("Vous l'avez créé");
    expect(s.querySelector("[data-room-open]")!.textContent!.trim()).toBe("Ouvrir la discussion");
    await click(bouton(/^Copier l'invitation$/, s));
    expect(copies).toEqual([SALON_I]);
    expect(s.textContent).toContain("Le mot de passe de la discussion n'est pas gardé"); // « salon » devenu « discussion » (233c0654)
    expect(document.querySelector<HTMLAnchorElement>("[data-shares-page=salon] .ph a, [data-shares-page=salon] header a")).toBeNull();
  });

  it("Salons : mot de passe d'un salon créé (D42-113) masqué, « Afficher » et « Copier » ; ancien salon : « non gardé » ; jamais pour un salon rejoint", async () => {
    const { memoriserSalon } = await import("../storage/partages.svelte");
    const now = Date.now();
    const retour = { jeton: "j".repeat(43), siege: 0, kMaitre: "k".repeat(43), pseudo: "Admin", couleur: 1, mdp: "Kq7!mP2#x?a" };
    await memoriserSalon({ gestion: SALON_G, invitation: SALON_I, invitationActuelle: SALON_I, nom: "Projet", retour, echeance: now + 3600_000 });
    await memoriserSalon({ invitation: "https://x.example/salon#c" + "d".repeat(43), nom: "Famille", retour: { ...retour, siege: 3, mdp: "Zz9!qQ1#y?b" }, echeance: now + 3600_000 });
    await page("salon");
    const s = cartes().find((c) => c.getAttribute("data-sorte") === "salon")!;
    const v = s.querySelector("[data-room-password-value]")!;
    expect(v.textContent).toBe("••••••");
    expect(s.textContent).not.toContain("Kq7!mP2#x?a");
    await click(bouton(/^Afficher$/, s));
    expect(v.textContent).toBe("Kq7!mP2#x?a");
    await click(bouton(/^Masquer$/, s));
    expect(v.textContent).toBe("••••••");
    await click(bouton(/^Copier le mot de passe$/, s));
    expect(copies.at(-1)).toBe("Kq7!mP2#x?a");
    expect(s.textContent).not.toContain("Kq7!mP2#x?a");
    // Salon rejoint : jamais de mot de passe (il n'est d'ailleurs pas gardé).
    const j = cartes().find((c) => c.getAttribute("data-sorte") === "rejoint")!;
    expect(j.querySelector("[data-room-password]")).toBeNull();
    expect(j.textContent).not.toContain("Zz9!qQ1#y?b");
  });

  it("Salons : salon créé avant l'entrée libre (retour sans mot de passe) : « Mot de passe non gardé »", async () => {
    const { memoriserSalon } = await import("../storage/partages.svelte");
    const retour = { jeton: "j".repeat(43), siege: 0, kMaitre: "k".repeat(43), pseudo: "Admin", couleur: 1 };
    await memoriserSalon({ gestion: SALON_G, invitation: SALON_I, invitationActuelle: SALON_I, nom: "Projet", retour, echeance: Date.now() + 3600_000 });
    await page("salon");
    const s = cartes()[0]!;
    expect(s.querySelector("[data-room-password-absent]")!.textContent).toBe("Mot de passe non gardé (discussion créée avant le 9\u202fdécembre).");
    expect(s.querySelector("[data-room-password-value]")).toBeNull();
  });

  it("Salons : salon rejoint (D42-69) avec son nom, « Ouvrir la discussion » sans mot de passe, sans couronne ni gestion", async () => {
    const { memoriserSalon, garderPartage } = await import("../storage/partages.svelte");
    const now = Date.now();
    const retour = { jeton: "j".repeat(43), siege: 2, kMaitre: "k".repeat(43), pseudo: "Lou", couleur: 1 };
    await memoriserSalon({ invitation: SALON_I, nom: "Famille", retour, echeance: now + 3600_000 });
    await garderPartage({ sorte: "salon", gestion: SALON_G, invitation: "https://x.example/salon#c" + "e".repeat(43), creeLe: now, echeance: now + 7200_000 });
    await page("salon");
    expect(document.querySelector("[data-tab=on]")!.textContent).toBe("En cours (2)");
    const j = cartes().find((c) => c.getAttribute("data-sorte") === "rejoint")!;
    expect(j.querySelector("h3")!.textContent).toBe("Famille");
    expect(j.querySelector("[data-room-admin]")).toBeNull();
    expect(j.querySelector("[data-room-manage]")).toBeNull();
    expect(j.querySelector("[data-room-copy]")).toBeNull();
    const ouvrir = j.querySelector<HTMLButtonElement>("button[data-room-open]")!;
    expect(ouvrir.textContent!.trim()).toBe("Ouvrir la discussion");
    expect(j.innerHTML).not.toContain("c".repeat(43));
    // Jamais affichés : jeton, clé du salon.
    expect(document.body.innerHTML).not.toContain("j".repeat(43));
    expect(document.body.innerHTML).not.toContain("k".repeat(43));
    // Retirer : la confirmation dit qu'il faudra le lien et le mot de passe.
    await click(bouton(/^Retirer de la liste$/, j));
    expect(texte()).toContain("il faudra son lien et son mot de passe pour y revenir");
    await click(bouton(/^Annuler$/, j));
    expect(cartes()).toHaveLength(2);
    const admin = cartes().find((c) => c.getAttribute("data-sorte") === "salon")!;
    expect(admin.querySelector("[data-room-admin]")!.getAttribute("aria-label")).toBe("Vous l'avez créé");
    // Code d'accès retiré (6 décembre) : plus aucun écran ni réglage de code.
    expect(document.querySelector("[data-lock-setup], [data-lock-pages], [data-lock-screen], [data-lock-now]")).toBeNull();
  });

  it("Salons, liste fermée (aucune clé de la liste sur l'appareil) : ni liste, ni onglets, ni nom ; carte « Confirmez que c'est vous » ; un geste rouvre la liste", async () => {
    const { memoriserSalon } = await import("../storage/partages.svelte");
    const C = await import("../salon/confirmation.svelte");
    await memoriserSalon({ invitation: SALON_I, nom: "Famille", retour: { jeton: "j".repeat(43), siege: 2, kMaitre: "k".repeat(43), pseudo: "Lou", couleur: 1 }, echeance: Date.now() + 3600_000 });
    (await import("../storage/cle-liste")).poserCle(null);
    await C.preparerConfirmation();
    await page("salon");
    const carte = document.querySelector("[data-rooms-confirm]")!;
    expect(carte).not.toBeNull();
    expect(carte.querySelector("h2")!.textContent).toBe("Confirmez que c'est vous");
    // Texte du 8 décembre (demande du propriétaire).
    expect(carte.querySelector("p")!.textContent).toBe("Vos discussions sont protégées. Confirmez avec votre passkey pour les afficher.");
    expect(cartes()).toEqual([]);
    expect(document.querySelector("[data-tabs]")).toBeNull();
    expect(texte()).not.toContain("Famille");
    expect(document.body.innerHTML).not.toContain("k".repeat(43));
    // Ni code à taper, ni « Verrouiller » : un seul bouton.
    expect(document.querySelector("[data-rooms-confirm] input")).toBeNull();
    expect(texte()).not.toContain("Code d'accès");
    await click(bouton(/^Confirmer avec ma passkey$/));
    expect(C.confirmation.statut).toBe("ouverte");
    expect(document.querySelector("[data-rooms-confirm]")).toBeNull();
    expect(cartes()).toHaveLength(1);
    expect(cartes()[0]!.querySelector("h3")!.textContent).toBe("Famille");
  });

  it("Salons, cérémonie annulée : la carte reste, rien n'est montré", async () => {
    const C = await import("../salon/confirmation.svelte");
    C.configurerConfirmation({ derivation: async (x) => x.slice() as Uint8Array<ArrayBuffer>, compte: compteSimule(true) });
    await C.preparerConfirmation();
    await page("salon");
    await click(bouton(/^Confirmer avec ma passkey$/));
    expect(C.confirmation.statut).toBe("fermee");
    expect(document.querySelector("[data-rooms-confirm]")).not.toBeNull();
    expect(document.querySelector("[data-rooms-confirm-error]")).toBeNull();
  });

  it("plus de cadran sur la page Partages (5 décembre) : aucune lecture des partages du jour", async () => {
    await page();
    expect(document.querySelector("[data-partages-cadran]")).toBeNull();
    expect(net.freeDayToday).not.toHaveBeenCalled();
  });

  it("Supprimer sans réseau : l'erreur est dite, l'état reste", async () => {
    net.destroyShare.mockRejectedValue(new Error("reseau"));
    const { garderPartage } = await import("../storage/partages.svelte");
    await garderPartage({ sorte: "envoi", gestion: MANAGE, creeLe: Date.now(), echeance: Date.now() + 3600_000, ouverturesMax: 1, taille: 1, elements: 1 });
    await page();
    const e = cartes()[0]!;
    await click(bouton(/^Supprimer le partage$/, e));
    await click(bouton(/^Supprimer$/, e));
    // PG-8 : un message propre à la suppression, en alerte sur la carte (pas « État non mis à jour »).
    const echec = e.querySelector("[data-destroy-failed]")!;
    expect(echec.textContent!.replace(/\s+/g, " ")).toBe("Pas supprimé : connexion impossible. Réessayez.");
    expect(echec.getAttribute("role")).toBe("alert");
    expect(e.getAttribute("data-state")).toBe("actif");
  });

  it("stockage refusé : dit à l'écran", async () => {
    // La confirmation de Salons (beforeEach) a déjà ouvert la base : le refus est posé ici sur le
    // stockage de la liste lui-même (null : indisponible).
    vi.stubGlobal("indexedDB", undefined);
    (await import("../storage/partages.svelte")).configurerPartages(null);
    await page();
    expect(document.querySelector("[data-shares-unavailable]")).not.toBeNull();
  });
});

// Campagne d'essais du 6 décembre (docs/suivi/campagne-essais/partages-gestion.md).
describe("Partages : campagne d'essais du 6 décembre", () => {
  const LIEN = "https://x.example/s#" + "k".repeat(43);
  /** Entrée complète (comme venue du coffre), pour poser un état précis. */
  async function poser(o: Record<string, unknown>) {
    const { nettoyer } = await import("../storage/partages");
    const { importerPartages } = await import("../storage/partages.svelte");
    const now = Date.now();
    const p = nettoyer({ id: "P".repeat(22), sorte: "envoi", origine: "compte", gestion: MANAGE, invitation: "", nom: "Devis", taille: 1, elements: 1, creeLe: now - 60_000, echeance: now + 3600_000, ouvertures: 0, ouverturesMax: 3, etat: "actif", vuLe: now, finLe: 0, detruitIci: false, ...o })!;
    expect(p).not.toBeNull();
    await importerPartages([p]);
    return p;
  }

  it("décision n° 20 : « Copier le lien » sur un envoi en cours : le lien de partage de CE site, jamais le mot de passe", async () => {
    await poser({ lien: LIEN });
    await page();
    const e = cartes()[0]!;
    await click(e.querySelector<HTMLButtonElement>("button[data-share-copy]")!);
    expect(copies).toHaveLength(1);
    expect(copies[0]!.startsWith(location.origin)).toBe(true);
    expect(copies[0]).toMatch(/\/s#k{43}$/);
    expect(e.textContent).toContain("Lien copié. Le mot de passe n'est pas gardé");
    // Le lien n'est jamais écrit dans la page.
    expect(document.body.innerHTML).not.toContain("k".repeat(43));
  });

  it("décision n° 21 : « Vérifier le contenu » est un bouton ; le lien est confié à l'onglet, puis « /s » s'ouvre SANS fragment", async () => {
    const nav = vi.fn();
    vi.doMock("../app/router.svelte", async (orig) => ({ ...(await orig<typeof import("../app/router.svelte")>()), navigate: nav }));
    try {
      await poser({ lien: LIEN });
      await page();
      const e = cartes()[0]!;
      expect(e.querySelector("a[data-share-check]")).toBeNull();
      await click(e.querySelector<HTMLButtonElement>("button[data-share-check]")!);
      expect(nav).toHaveBeenCalledWith("/s");
      expect(JSON.parse(sessionStorage.getItem("shh.ol")!)).toMatchObject({ v: 1, link: "k".repeat(43) });
      expect(location.hash).toBe("");
    } finally {
      vi.doUnmock("../app/router.svelte");
    }
  });

  it("PG-6 et PG-12 : partage effacé par le serveur pendant l'affichage : cause dite, annonce, la page passe sur « Terminés »", async () => {
    net.watchShares.mockResolvedValueOnce([{ opensUsed: 1, maxOpens: 3, expiresInS: 0, state: "absent", cause: "recipient" }]);
    await poser({});
    await page();
    await vi.waitFor(() => expect(document.querySelector("[data-tab=off]")!.getAttribute("aria-selected")).toBe("true"));
    const c = cartes()[0]!;
    expect(c.getAttribute("data-state")).toBe("detruit");
    const cause = c.querySelector("[data-share-cause]")!;
    expect(cause.getAttribute("data-share-cause")).toBe("destinataire");
    expect(cause.textContent).toBe("Supprimé par le destinataire.");
  });

  it("PG-6 : sans cause donnée par le serveur : le texte général", async () => {
    await poser({ etat: "detruit", finLe: Date.now() - 1000 });
    await page();
    await onglet("off");
    const cause = cartes()[0]!.querySelector("[data-share-cause]")!;
    expect(cause.getAttribute("data-share-cause")).toBe("inconnue");
    expect(cause.textContent).toBe("Effacé du serveur avant son échéance.");
  });

  it("PG-13 : échu selon l'horloge de l'appareil, pas encore confirmé par le serveur : « Supprimer le partage » reste", async () => {
    await poser({ echeance: Date.now() - 60_000 });
    await page();
    await onglet("off");
    const c = cartes()[0]!;
    expect(c.getAttribute("data-state")).toBe("expire");
    expect(bouton(/^Supprimer le partage$/, c)).toBeDefined();
    expect(c.querySelector("[data-share-cause]")!.textContent).toContain("en attente de la confirmation du serveur");
  });

  it("PG-19 : toutes les ouvertures prises : étiquette « Plus d'ouverture », distincte de « En cours »", async () => {
    await poser({ etat: "epuise", ouvertures: 3 });
    await page();
    // Ouvert au moins une fois : volet « Ouverts » (12 décembre) ; l'étiquette reste la seule gardée.
    expect(cartes()).toEqual([]);
    await onglet("open");
    const tag = cartes()[0]!.querySelector("[data-share-tag]")!;
    expect(tag.getAttribute("data-share-tag")).toBe("epuise");
    expect(tag.textContent).toBe("Plus d'ouverture");
  });

  it("PG-11 : chaque action de la carte est reliée au nom du partage (aria-describedby)", async () => {
    await poser({ lien: LIEN });
    await page();
    const c = cartes()[0]!;
    const h = c.querySelector("h3")!;
    expect(c.getAttribute("aria-labelledby")).toBe(h.id);
    for (const b of c.querySelectorAll("button")) expect(b.getAttribute("aria-describedby")).toBe(h.id);
  });

  it("PG-18 : dès 10 partages, recherche par nom (sans accent ni casse), sur l'appareil seulement", async () => {
    const { garderPartage } = await import("../storage/partages.svelte");
    const now = Date.now();
    for (let i = 0; i < 10; i++) await garderPartage({ sorte: "envoi", gestion: "https://x.example/s#m" + String.fromCharCode(65 + i).repeat(43), creeLe: now, echeance: now + 3600_000 + i * 60_000, ouverturesMax: 1, taille: 1, elements: 1, nom: i === 4 ? "Échéancier" : `Devis ${i}` });
    await page();
    const champ = document.querySelector<HTMLInputElement>("[data-shares-search]")!;
    expect(document.querySelector(`label[for="${champ.id}"]`)!.textContent).toBe("Chercher un partage par son nom");
    champ.value = "echeancier";
    champ.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(cartes().map((c) => c.querySelector("h3")!.textContent)).toEqual(["Échéancier"]);
    champ.value = "zzz";
    champ.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(cartes()).toEqual([]);
    expect(texte()).toContain("Aucun nom ne correspond.");
    expect(net.shareStatus).not.toHaveBeenCalled();
  });
});

// D42-75 (3 décembre) : avec un compte, les partages reçus sont gardés ; carte d'un reçu : fin, état
// du dernier passage avec sa date, mot de passe redemandé, « Rouvrir » (lien de CE site) ; jamais
// « Supprimer le partage ». Retours du 12 décembre (9f9f34c3, 0145d46d) : envoyés et reçus dans la
// même liste (icône ↑ / ↓, plus de sélecteur « Envoyés » / « Reçus »), volet « Ouverts » (un reçu
// n'est gardé qu'après son ouverture), plus de « Retirer de ma liste ».
describe("Reçus (D42-75)", () => {
  const LIEN = "https://x.example/s#" + "k".repeat(43);
  const LIEN_L = "https://x.example/s#l" + "q".repeat(43);
  it("envoyés et reçus dans une liste (icône ↑ / ↓), volet « Ouverts », Rouvrir, mot de passe redemandé ; ni Supprimer ni Retirer", async () => {
    const { garderPartage, memoriserRecu, tousLesPartages } = await import("../storage/partages.svelte");
    const now = Date.now();
    await garderPartage({ sorte: "envoi", gestion: MANAGE, creeLe: now, echeance: now + 3600_000, ouverturesMax: 1, taille: 1, elements: 1, nom: "Envoyé" });
    await memoriserRecu({ lien: LIEN, nom: "Photos de Lou", taille: 2048, elements: 3, echeance: now + 7200_000, restantes: 2 });
    // Échéance plus tardive : ordre certain (à échéance égale, le plus récemment créé d'abord, PG-17).
    await memoriserRecu({ lien: LIEN_L, nom: "", taille: 10, elements: 1, echeance: now + 7200_000 + 60_000, restantes: 0 });
    await page();
    // Plus de sélecteur ni de phrase sous le titre (12 décembre).
    expect(document.querySelector("[data-vues]")).toBeNull();
    expect(texte()).not.toContain("Vos partages envoyés et ceux reçus avec ce compte");
    expect([...document.querySelectorAll("[data-tabs] [role=tab]")].map((o) => o.textContent)).toEqual(["En cours (1)", "Ouverts (2)", "Terminés (0)"]);
    expect(cartes().map((c) => c.querySelector("h3")!.textContent)).toEqual(["Envoyé"]);
    await onglet("open");
    expect(document.querySelector("[data-tab=open]")!.getAttribute("aria-selected")).toBe("true");
    const [a, b] = cartes();
    expect(cartes()).toHaveLength(2);
    expect(a!.dataset.sorte).toBe("recu");
    // Le sens est dit par l'icône (↓ reçu), avec son nom au survol.
    expect(a!.querySelector("[data-share-icon]")!.getAttribute("data-share-icon")).toBe("recu");
    expect(a!.querySelector("[data-share-icon]")!.getAttribute("title")).toBe("Reçu");
    expect(a!.querySelector("h3")!.textContent).toBe("Photos de Lou");
    expect(b!.querySelector("h3")!.textContent).toBe("Partage sans nom");
    expect(a!.querySelector("[data-share-tag]")).toBeNull();
    expect(a!.querySelector("[data-share-end]")!.textContent!.replace(/\s+/g, " ")).toMatch(/^Se termine le .+ \(dans .+\)$/);
    expect(a!.querySelector("[data-recu-vu]")!.textContent).toMatch(/^État au .+\s:\sencore 2\snouvelles ouvertures possibles$/u);
    expect(b!.querySelector("[data-recu-vu]")!.textContent).toMatch(/plus de nouvelle ouverture possible$/);
    // Mot de passe redemandé (lien « #K ») ; sans mot de passe (« #lK ») : rien.
    expect(a!.querySelector("[data-recu-mdp]")!.textContent).toBe("Protégé par un mot de passe\u202f: il vous sera redemandé.");
    expect(b!.querySelector("[data-recu-mdp]")).toBeNull();
    // Rouvrir (décision n° 21) : un bouton, jamais un lien ; le secret n'est nulle part dans la page.
    expect(a!.querySelector("a[data-recu-open]")).toBeNull();
    expect(a!.querySelector<HTMLButtonElement>("button[data-recu-open]")!.textContent!.trim()).toBe("Rouvrir");
    expect(document.body.innerHTML).not.toContain("k".repeat(43));
    expect(document.body.innerHTML).not.toContain("q".repeat(43));
    // Supprimer un reçu reste à l'expéditeur ; plus de « Retirer de ma liste » (12 décembre).
    expect(bouton(/^Supprimer le partage$/, a!)).toBeUndefined();
    expect(bouton(/^Retirer/, a!)).toBeUndefined();
    expect(net.destroyShare).not.toHaveBeenCalled();
    expect((await tousLesPartages()).filter((p) => p.sorte === "recu").map((p) => p.lien).sort()).toEqual([LIEN, LIEN_L].sort());
  });

  it("Partages et Salons : plus de phrase « … après quelques minutes » (demande du 8 décembre)", async () => {
    await page("salon");
    expect(document.querySelector("[data-shares-sync]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/quelques minutes/u);
  });

  it("Partages : plus de phrase « … après quelques minutes » (demande du 8 décembre)", async () => {
    await page();
    expect(document.querySelector("[data-shares-sync]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/quelques minutes/u);
  });

  // Plus de vue « Reçus » ni de son état vide propre (0145d46d) : la liste vide est celle de la page.
  it("reçu introuvable au dernier passage : dans « Terminés », dit honnêtement, sans « Rouvrir »", async () => {
    const { finirRecu, memoriserRecu } = await import("../storage/partages.svelte");
    await memoriserRecu({ lien: LIEN, nom: "Devis", taille: 1, elements: 1, echeance: Date.now() + 3600_000, restantes: 1 });
    await finirRecu(LIEN);
    await page();
    expect(document.querySelector("[data-tab=off]")!.textContent).toBe("Terminés (1)");
    await onglet("off");
    const [c] = cartes();
    expect(c!.dataset.sorte).toBe("recu");
    expect(c!.getAttribute("data-state")).toBe("detruit");
    expect(c!.querySelector("[data-share-end]")!.textContent).toMatch(/^Terminé le /);
    expect(c!.textContent).toContain("Introuvable à votre dernier passage");
    expect(c!.querySelector("[data-recu-open]")).toBeNull();
  });

  it("Partages : jamais de confirmation, même liste de Salons fermée (décision du 6 décembre)", async () => {
    const { memoriserRecu } = await import("../storage/partages.svelte");
    const C = await import("../salon/confirmation.svelte");
    await memoriserRecu({ lien: LIEN, nom: "Photos de Lou", taille: 2048, elements: 3, echeance: Date.now() + 7200_000, restantes: 2 });
    (await import("../storage/cle-liste")).poserCle(null);
    await page();
    expect(document.querySelector("[data-rooms-confirm], [data-lock-screen]")).toBeNull();
    await onglet("open");
    expect(cartes()).toHaveLength(1);
    expect(texte()).toContain("Photos de Lou");
  });
});

// D42-73 (3 décembre) : sans compte, aucune liste de salons ; la liste des partages vit dans l'onglet.
describe("sans compte", () => {
  beforeEach(async () => {
    const P = await import("../storage/partages.svelte");
    await P.quitterCompte();
  });
  // La ligne honnête est « Effacés quand vous fermez cet onglet. » sous la liste ; le sous-titre qui
  // le redisait est retiré (12 décembre : une information dite à un seul endroit).
  it("Partages : la ligne honnête, et le partage gardé dans l'onglet seulement (rien dans IndexedDB)", async () => {
    const idb = globalThis.indexedDB as unknown as ReturnType<typeof fakeIndexedDB>;
    const { garderPartage, memoriserSalon } = await import("../storage/partages.svelte");
    const now = Date.now();
    await garderPartage({ sorte: "envoi", gestion: MANAGE, creeLe: now, echeance: now + 3600_000, ouverturesMax: 1, taille: 1, elements: 1, nom: "Devis" });
    // Un salon n'est jamais gardé sans compte.
    expect(await garderPartage({ sorte: "salon", gestion: SALON_G, invitation: SALON_I, creeLe: now, echeance: now + 3600_000 })).toBeNull();
    await memoriserSalon({ invitation: SALON_I, nom: "Famille", retour: { jeton: "j".repeat(43), siege: 2, kMaitre: "k".repeat(43), pseudo: "Lou", couleur: 1 }, echeance: now + 3600_000 });
    await page();
    expect(document.querySelector("h1")!.textContent).toBe("Partages");
    expect(document.querySelector("[data-shares-session]")!.textContent!.replace(/\s+/g, " ").trim()).toBe("Effacés quand vous fermez cet onglet.");
    expect(cartes().map((c) => c.querySelector("h3")!.textContent)).toEqual(["Devis"]);
    // Sans compte : ni sélecteur Envoyés / Reçus, ni reçu gardé (D42-75).
    expect(document.querySelector("[data-vues]")).toBeNull();
    expect(texte().match(/Effacés quand vous fermez cet onglet/g)).toHaveLength(1);
    // Rien de durable : seule la clé (base de l'onglet) existe, la base du compte est absente.
    expect([...idb.raw().keys()]).not.toContain("shhdrop-partages");
    expect(Object.keys(sessionStorage).some((k) => k.startsWith("shhdrop-partages:e:"))).toBe(true);
    // Le contenu de l'onglet est chiffré : ni le lien de gestion ni le nom en clair.
    expect(JSON.stringify({ ...sessionStorage })).not.toMatch(/Devis|#m/);
  });
  it("Salons : aucune liste ; même carte que Partages (« Créer un compte » dedans, build avec comptes)", async () => {
    await page("salon");
    expect(document.querySelector("h1")!.textContent).toBe("Discussions");
    const e = document.querySelector("[data-rooms-signin]")!;
    expect(e.textContent).toContain("Retrouvez vos discussions");
    expect(e.textContent).toContain("Un compte gratuit garde les discussions que vous créez et celles où vous entrez.");
    // Ni « avec » ni « sans compte » répétés (5 décembre) ; sans comptes (vitest), aucun lien.
    expect(e.textContent).not.toMatch(/Sans compte/);
    expect(e.querySelector("a")).toBeNull();
    expect(document.querySelector("header [data-shares-page], .ph .act button")).not.toBeNull();
    expect(document.querySelector("[data-lock-row]")).toBeNull();
    expect(cartes()).toEqual([]);
  });
});
