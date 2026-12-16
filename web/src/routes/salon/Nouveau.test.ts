// @vitest-environment happy-dom
// « /room/new » : sans session, la vitrine fictive du salon (aucun moteur, aucune requête),
// « Créer un compte » et « J'ai déjà un compte » (« ?next=room »), la ligne « rejoindre sans
// compte » (D42-26 (2)) ; avec une session, le formulaire de création, sans vitrine.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { fr } from "../../i18n/fr";
import { en } from "../../i18n/en";
import { attendre, demonter, monter } from "../compte/pages.test-helper";

const C = vi.hoisted(() => ({ etatCompte: vi.fn() }));
vi.mock("../../account/session.svelte", async (orig) => ({ ...(await orig<object>()), ...C }));
const E = vi.hoisted(() => ({ loadSalonEngine: vi.fn() }));
vi.mock("../../salon/engine", async (orig) => ({ ...(await orig<object>()), ...E }));
const S = vi.hoisted(() => ({ creer: vi.fn(), preparer: vi.fn(), arret: vi.fn() }));
vi.mock("../../salon/salon.svelte", async (orig) => ({ ...(await orig<object>()), creer: (...a: unknown[]) => S.creer(...a), preparerPreuveCreation: () => (S.preparer(), S.arret) }));
const { account } = await import("../../account/session.svelte");
const { default: Nouveau } = await import("./Nouveau.svelte");

const texte = () => document.body.textContent!;
let fetchs: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setLang("fr");
  fetchs = vi.fn(() => Promise.reject(new Error("aucune requête attendue")));
  vi.stubGlobal("fetch", fetchs);
  C.etatCompte.mockReset();
  C.etatCompte.mockResolvedValue({ limites: { salons: 1, places: 4, heures: 24 } });
  E.loadSalonEngine.mockReset();
  S.preparer.mockReset();
  S.arret.mockReset();
});
afterEach(() => {
  demonter();
  vi.unstubAllGlobals();
  account.etat = "absent";
});

describe("Salon, sans session : vitrine et bloc d'action", () => {
  it("titre, vitrine fictive résumée (détail masqué), deux actions vers l'inscription et la connexion, rejoindre sans compte", async () => {
    await monter(Nouveau);
    const h1 = document.querySelector("h1")!;
    expect(h1.textContent).toBe(fr["salon.vitrine.title"]);
    expect(h1.closest(".titre-bandeau")).not.toBeNull();
    expect(document.activeElement).toBe(h1);

    const v = document.querySelector("[data-vitrine]")!;
    expect(v.getAttribute("aria-label")).toBe(fr["salon.vitrine.label"]);
    expect(v.querySelector(".sr-only")!.textContent).toBe(fr["salon.vitrine.resume"]);
    const detail = v.querySelector(".ecran")!;
    expect(detail.getAttribute("aria-hidden")).toBe("true");
    // Rien de focalisable dans la vitrine.
    expect(v.querySelectorAll("a, button, input, textarea, select, [tabindex]")).toHaveLength(0);
    // Tout ce qu'elle doit montrer.
    expect(v.querySelector("[data-apercu]")!.textContent).toBe(fr["salon.vitrine.apercu"]);
    const vt = v.textContent!;
    for (const nom of ["Camille", "Noé", "Inès"]) expect(vt).toContain(nom);
    expect(new Set([...v.querySelectorAll(".msg")].map((m) => [...m.classList].find((c) => /^c\d$/.test(c)))).size).toBeGreaterThanOrEqual(4);
    // Photos de profil : images locales du dépôt (aucun service externe), pas d'initiales.
    expect(v.querySelectorAll(".membres .pastille")).toHaveLength(4);
    const photos = [...v.querySelectorAll<HTMLImageElement>(".membres .pastille img")];
    expect(photos).toHaveLength(4);
    for (const i of photos) expect(i.getAttribute("src")).not.toMatch(/^(https?:)?\/\//);
    // Présence : pastille verte (en ligne) ou rouge (hors ligne), toujours dite en texte.
    expect(v.querySelectorAll(".membres .point.hors")).toHaveLength(1);
    expect(v.querySelectorAll(".membres .point.en")).toHaveLength(3);
    expect(vt).toContain(fr["salon.room.seen.min"].replace("{n}", "12"));
    expect(vt).toContain(fr["salon.vitrine.m1"]);
    expect(v.querySelectorAll(".vocal .onde i").length).toBeGreaterThan(10);
    for (const k of ["salon.vitrine.photo", "salon.vitrine.pdf", "salon.vitrine.zip"] as const) expect(vt).toContain(fr[k]);
    expect(v.querySelector("[data-ecrit]")!.textContent).toContain("Noé écrit…");
    expect(v.querySelector("[data-appels] .badge")).toBeNull();
    // L'échéance n'est dite qu'à un endroit : l'en-tête (pas de bandeau « se ferme dans » en plus).
    // En-tête compact (comme le vrai salon) : en ligne, places libres, échéance (forme longue ;
    // la forme courte « 15 min » ne sert que sur téléphone).
    const statut = [...v.querySelectorAll(".statut > span:not(.sep)")].map((e) => e.querySelector(".long")?.textContent ?? e.textContent);
    expect(statut.map((x) => x!.replace(/\s+/g, " ").trim())).toEqual(["3 en ligne", "2 places libres", "s'efface dans 15 min"]);
    expect(v.querySelector("[data-fin]")).toBeNull();
    expect(vt).not.toContain(fr["salon.fin.alerte.other"].replace("{n}", "15"));

    const ins = document.querySelector<HTMLAnchorElement>("a[data-inscription]")!;
    const cnx = document.querySelector<HTMLAnchorElement>("a[data-connexion]")!;
    expect(ins.textContent).toBe("Créer un compte");
    expect(ins.getAttribute("href")).toBe("/account/sign-up?next=room");
    expect(cnx.textContent).toBe("J'ai déjà un compte");
    expect(cnx.getAttribute("href")).toBe("/account/sign-in?next=room");
    for (const k of ["salon.vitrine.join.titre", "salon.vitrine.join.badge", "salon.vitrine.join.texte"] as const) expect(texte()).toContain(fr[k]);
    for (const k of ["salon.vitrine.p1", "salon.vitrine.p2", "salon.vitrine.p3", "salon.vitrine.p4"] as const) expect(texte()).toContain(fr[k]);

    // Aucune requête, aucun moteur, aucun formulaire de création.
    await attendre();
    expect(fetchs).not.toHaveBeenCalled();
    expect(E.loadSalonEngine).not.toHaveBeenCalled();
    expect(C.etatCompte).not.toHaveBeenCalled();
    expect(S.preparer).not.toHaveBeenCalled();
    expect(document.querySelector(".form")).toBeNull();
  });

  it("en anglais : mêmes éléments, textes anglais", async () => {
    setLang("en");
    await monter(Nouveau);
    expect(document.querySelector("h1")!.textContent).toBe(en["salon.vitrine.title"]);
    expect(document.querySelector("[data-vitrine]")!.getAttribute("aria-label")).toBe(en["salon.vitrine.label"]);
    expect(document.querySelector("a[data-connexion]")!.textContent).toBe(en["salon.vitrine.login"]);
    expect(texte()).toContain(en["salon.room.typing.un"].replace("{nom}", "Noé"));
    for (const k of ["salon.vitrine.join.titre", "salon.vitrine.join.badge", "salon.vitrine.join.texte"] as const) expect(texte()).toContain(en[k]);
  });
});

describe("Salon, avec une session : l'écran de création", () => {
  it("formulaire de création, ni vitrine ni bloc d'action", async () => {
    vi.stubGlobal("__COMPTES__", true);
    account.etat = "ouvert";
    await monter(Nouveau);
    expect(document.querySelector("h1")!.textContent).toBe(fr["salon.new.title"]);
    expect(document.querySelector("[data-vitrine]")).toBeNull();
    expect(document.querySelector("[data-salon-entree]")).toBeNull();
    expect(document.querySelector(".form")).not.toBeNull();
    expect([...document.querySelectorAll("button")].some((b) => b.textContent!.includes(fr["salon.new.create"]))).toBe(true);
    expect(C.etatCompte).toHaveBeenCalled();
  });

  // Audit visuel M8 : la preuve anti-robot part à l'ouverture du formulaire, sans attendre le clic ;
  // formulaire quitté sans créer : arrêtée.
  it("preuve_lancee_a_l_ouverture_du_formulaire", async () => {
    vi.stubGlobal("__COMPTES__", true);
    account.etat = "ouvert";
    await monter(Nouveau);
    expect(S.preparer).toHaveBeenCalledTimes(1);
    expect(S.arret).not.toHaveBeenCalled();
    demonter();
    expect(S.arret).toHaveBeenCalledTimes(1);
  });

  it("nombre de personnes lu dans les limites du compte (gratuit 4, Plus et Pro 10), jamais deviné", async () => {
    vi.stubGlobal("__COMPTES__", true);
    account.etat = "ouvert";
    let fin!: (v: unknown) => void;
    C.etatCompte.mockReturnValueOnce(new Promise((r) => (fin = r)));
    await monter(Nouveau);
    expect(document.querySelector("[data-places]")).toBeNull();
    fin({ limites: { salons: 1, places: 4, heures: 24 } });
    await attendre();
    expect(document.querySelector("[data-places]")!.textContent).toBe("Jusqu'à 4\u202fpersonnes, vous compris.");
    demonter();
    C.etatCompte.mockResolvedValueOnce({ limites: { salons: 5, places: 20, heures: 24 } });
    setLang("en");
    await monter(Nouveau);
    await attendre();
    expect(document.querySelector("[data-places]")!.textContent).toBe("Up to 20\u00a0people, including you.");
  });

  it("durées par offre (décision du propriétaire du 6 décembre) : gratuit jusqu'à 24 h, 3 jours (Plus) et 7 jours (Pro) visibles, inactifs, avec le nom de l'offre", async () => {
    vi.stubGlobal("__COMPTES__", true);
    account.etat = "ouvert";
    const durees = () =>
      [...document.querySelectorAll<HTMLInputElement>(`[aria-label="${fr["salon.new.duration"]}"] input[type=radio]`)].map(
        (i) => [i.nextElementSibling!.textContent!.trim(), i.disabled] as const,
      );
    C.etatCompte.mockResolvedValueOnce({ limites: { salons: 1, places: 20, heures: 24 } });
    await monter(Nouveau);
    await attendre();
    expect(durees()).toEqual([
      ["1\u202fh", false],
      ["6\u202fh", false],
      ["12\u202fh", false],
      ["24\u202fh", false],
      ["3\u202fjoursPlus", true],
      ["7\u202fjoursPro", true],
    ]);
    demonter();
    C.etatCompte.mockResolvedValueOnce({ limites: { salons: 10, places: 20, heures: 168 } });
    await monter(Nouveau);
    await attendre();
    expect(durees().every(([, inactive]) => !inactive)).toBe(true);
  });

  it("redémarrage annoncé imminent (D42-32) : « Créer la discussion » désactivé, avec la raison et l'heure de retour", async () => {
    vi.stubGlobal("__COMPTES__", true);
    account.etat = "ouvert";
    const { maintenance } = await import("../../maintenance/etat.svelte");
    const retour = Math.floor(new Date(2026, 11, 2, 6, 30).getTime() / 1000);
    maintenance.annonce = { debut: retour - 1800, dureeMin: 30, retour, imminente: true };
    try {
      await monter(Nouveau);
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent!.includes(fr["salon.new.create"]))!;
      expect(b.disabled).toBe(true);
      const note = document.querySelector("[data-maintenance]")!;
      expect(b.getAttribute("aria-describedby")).toBe(note.id);
      expect(note.textContent).toBe("Le serveur va redémarrer\u202f: réessayez après la maintenance (vers 6\u202fh\u202f30).");
    } finally {
      maintenance.annonce = null;
    }
  });

  it("D42-87 : 429 limit → salons ouverts à la fois depuis le réseau (plus de nouveaux salons par jour, 7 décembre), FR et EN ; 409 palier → limite de l'offre", async () => {
    vi.stubGlobal("__COMPTES__", true);
    account.etat = "ouvert";
    S.creer.mockResolvedValue({ code: "limite", retryS: 5 * 3600 + 120 });
    const essai = async () => {
      await monter(Nouveau);
      [...document.querySelectorAll("button")].find((b) => b.textContent!.includes(fr["salon.new.create"]) || b.textContent!.includes(en["salon.new.create"]))!.click();
      await attendre();
      return document.querySelector("[role=alert], .banner, [data-kind=danger]")?.textContent ?? texte();
    };
    // ROBUSTESSE-15 (6 décembre) : le chiffre et la box partagée sont dits, sans en faire une limite d'offre.
    // 7 décembre : plus de plafond de nouveaux salons par jour, seuls les salons ouverts à la fois (VivantsParBloc).
    expect(await essai()).toContain("Trop de discussions ouvertes en même temps depuis ce réseau (5\u202fau plus\u202f; les appareils d'une même box ou d'un même réseau comptent ensemble). Une place se libère dès qu'une de ces discussions se termine. Réessayez dans 5\u202fh");
    expect(texte()).not.toMatch(/aujourd'hui/u);
    expect(texte()).not.toMatch(/par jour|Plus ou Pro/u);
    demonter();
    setLang("en");
    expect(await essai()).toContain("Too many chats open at the same time from this network (5\u00a0at most; devices on the same box or network count together). A place frees up as soon as one of these chats ends. Try again in 5");
    demonter();
    setLang("fr");
    S.creer.mockResolvedValue({ code: "limite" });
    expect(await essai()).toContain("Réessayez plus tard.");
    demonter();
    S.creer.mockResolvedValue({ code: "palier", salons: 0, places: 10, heures: 24 });
    expect(await essai()).toContain("Cette durée ou ce nombre de places dépasse votre offre.");
  });

  // D42-109 (8 décembre) : 2e salon du jour d'un compte gratuit : message clair, offres proposées,
  // bouton inactif jusqu'à l'heure dite ; plus de cadran des salons ouverts.
  it("D42-109 : 429 salon_jour → 1 salon créé par jour en gratuit, lien vers les offres ; aucun cadran", async () => {
    vi.stubGlobal("__COMPTES__", true);
    account.etat = "ouvert";
    S.creer.mockResolvedValue({ code: "jour", retryS: 5 * 3600 + 120 });
    await monter(Nouveau);
    expect(document.querySelector("[data-salons-cadran], [data-cadran]")).toBeNull();
    const creerB = [...document.querySelectorAll("button")].find((b) => b.textContent!.includes(fr["salon.new.create"]))!;
    creerB.click();
    await attendre();
    const bloc = document.querySelector("[data-salons-limite]")!;
    expect(bloc.textContent!.replace(/\s+/g, " ")).toContain("Avec l'offre gratuite, vous pouvez créer 1 discussion par jour (rejoindre une discussion reste sans limite). Prochaine discussion dans 5 h");
    expect(bloc.textContent).toContain("Avec Plus ou Pro, créez autant de discussions que vous voulez.");
    expect(bloc.querySelector("a")!.getAttribute("href")).toMatch(/\/pricing$/u);
    expect(creerB.disabled || creerB.getAttribute("aria-disabled") === "true").toBe(true);
  });

});

// Décision du propriétaire du 6 décembre (campagne d'essais, « salon créé ou rejoint liste fermée,
// puis page rechargée tôt », option a) : liste de « Salons » fermée dans la page (création juste
// après l'inscription), « Créer la discussion » lance d'abord la cérémonie de confirmation, avant toute
// requête ; annulée, rien n'est créé et l'écran le dit. La logique (scellé, rechargement) est
// éprouvée par salon/confirmation.svelte.test.ts.
describe("Salon, avec une session, liste de Salons fermée : la passkey au clic « Créer la discussion »", () => {
  const ceremonie = vi.fn();
  const bouton = (txt: string) => [...document.querySelectorAll("button")].find((b) => b.textContent!.includes(txt))!;
  const configurer = async () => {
    const { configurerConfirmation } = await import("../../salon/confirmation.svelte");
    configurerConfirmation({ compte: { preparer: async () => undefined, prete: () => true, confirmer: ceremonie, refaire: async () => undefined } });
  };
  beforeEach(async () => {
    vi.stubGlobal("__COMPTES__", true);
    account.etat = "ouvert";
    const { configurerPartages } = await import("../../storage/partages.svelte");
    const { memoryBackend } = await import("../../storage/idb");
    configurerPartages(memoryBackend(), { mode: "compte" });
    ceremonie.mockReset();
    await configurer();
    S.creer.mockReset();
    S.creer.mockResolvedValue({ code: "serveur" });
  });
  afterEach(async () => {
    const { configurerPartages } = await import("../../storage/partages.svelte");
    const { configurerConfirmation } = await import("../../salon/confirmation.svelte");
    configurerPartages(undefined);
    configurerConfirmation(null);
  });

  it("la cérémonie part au clic, avant toute requête ; annulée : rien n'est créé, l'écran le dit ; « Continuer sans confirmer » crée", async () => {
    ceremonie.mockRejectedValue(new Error("annule"));
    await monter(Nouveau);
    await attendre();
    expect(document.querySelector("[data-salon-avant-note]")!.textContent).toBe(fr["salon.avant.note"]);
    const b = bouton(fr["salon.new.create"]);
    expect(b.disabled).toBe(false);
    b.click();
    // Dans le même tour que le geste : aucune requête, aucune attente avant la cérémonie.
    expect(ceremonie).toHaveBeenCalledTimes(1);
    expect(fetchs).not.toHaveBeenCalled();
    await attendre();
    expect(S.creer).not.toHaveBeenCalled();
    const refus = document.querySelector("[data-salon-avant-refus]")!;
    expect(refus.textContent).toContain(fr["salon.avant.refus.creer"]);
    expect(refus.textContent).toContain(fr["salon.avant.pourquoi.creer"]);
    expect(document.querySelector("[data-salon-avant-note]")).toBeNull();
    // Réessayer : le même bouton relance la cérémonie.
    bouton(fr["salon.new.create"]).click();
    expect(ceremonie).toHaveBeenCalledTimes(2);
    await attendre();
    expect(S.creer).not.toHaveBeenCalled();
    // Choix explicite : créer sans confirmer (la passkey n'est plus demandée pour ce salon).
    bouton(fr["salon.avant.sans"]).click();
    await attendre();
    expect(S.creer).toHaveBeenCalledTimes(1);
    expect(ceremonie).toHaveBeenCalledTimes(2);
    expect(document.querySelector("[data-salon-avant-refus], [data-salon-avant-note]")).toBeNull();
    expect(fetchs).not.toHaveBeenCalled();
  });

  it("confirmée : la liste s'ouvre, puis le salon est créé ; en anglais, les mêmes textes", async () => {
    ceremonie.mockResolvedValue({ credId: new Uint8Array([1, 2, 3]), prf: null });
    await monter(Nouveau);
    await attendre();
    bouton(fr["salon.new.create"]).click();
    expect(ceremonie).toHaveBeenCalledTimes(1);
    await attendre();
    const { confirmation } = await import("../../salon/confirmation.svelte");
    expect(confirmation.statut).toBe("ouverte");
    expect(S.creer).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-salon-avant-refus], [data-salon-avant-note]")).toBeNull();
    demonter();
    await configurer();
    ceremonie.mockRejectedValue(new Error("annule"));
    setLang("en");
    await monter(Nouveau);
    await attendre();
    expect(document.querySelector("[data-salon-avant-note]")!.textContent).toBe(en["salon.avant.note"]);
    bouton(en["salon.new.create"]).click();
    await attendre();
    expect(document.querySelector("[data-salon-avant-refus]")!.textContent).toContain(en["salon.avant.refus.creer"]);
    expect(bouton(en["salon.avant.sans"])).toBeDefined();
  });
});
