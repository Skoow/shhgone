// @vitest-environment happy-dom
// Nom du salon dans l'en-tête (D42-69) : le succès n'est annoncé qu'à l'écho du Commit ; un refus
// avant l'envoi (groupe ouvert avec une version d'avant le nom : `nom_ancienne_version` du moteur,
// prouvé dans engine/salon, renommage_refuse_si_feuille_ancienne) est dit dans le formulaire, sans
// jamais annoncer « changé ».
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";

const m = vi.hoisted(() => ({ renommer: vi.fn(), annonces: [] as string[] }));
vi.mock("../../salon/salon.svelte", async (orig) => ({ ...(await orig<typeof import("../../salon/salon.svelte")>()), renommerSalon: m.renommer }));
vi.mock("../../ui/announce", () => ({ announce: (s: string) => void m.annonces.push(s) }));

const { vue } = await import("../../salon/salon.svelte");
const NomSalon = (await import("./NomSalon.svelte")).default;

let app: Record<string, unknown> | null = null;
let reglage: Record<string, unknown> | null = null;
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
async function monter() {
  setLang("fr");
  // En-tête (nom, annonce du succès) et carte des Paramètres (crayon, champ), montés ensemble
  // comme dans la conversation.
  app = mount(NomSalon as never, { target: document.body }) as Record<string, unknown>;
  reglage = mount(NomSalon as never, { target: document.body, props: { reglage: true } }) as Record<string, unknown>;
  await settle();
}
async function soumettre(nom: string) {
  document.querySelector<HTMLButtonElement>("[data-salon-renommer]")!.click();
  await settle();
  const champ = document.querySelector<HTMLInputElement>("#salon-nom")!;
  champ.value = nom;
  champ.dispatchEvent(new Event("input", { bubbles: true }));
  document.querySelector<HTMLFormElement>("[data-salon-nom-form]")!.requestSubmit();
  await settle();
}

beforeEach(() => {
  m.renommer.mockReset();
  m.annonces.length = 0;
  Object.assign(vue, { createur: true, dansLeGroupe: true, nom: null, renommage: null });
});
afterEach(() => {
  for (const x of [app, reglage]) if (x) void unmount(x);
  app = reglage = null;
  document.body.innerHTML = "";
  Object.assign(vue, { createur: false, dansLeGroupe: false, nom: null, renommage: null });
});

describe("nom du salon : succès seulement à l'écho", () => {
  it("groupe ouvert avec une ancienne version : refus clair dans le formulaire, aucun succès annoncé", async () => {
    m.renommer.mockReturnValue("ancienne_version");
    await monter();
    await soumettre("Famille");
    expect(m.renommer).toHaveBeenCalledWith("Famille");
    expect(document.querySelector("[data-salon-nom-form] [role=alert]")!.textContent).toContain("ouverte avec une version précédente du site");
    expect(document.querySelector("[data-salon-nom-form]")).not.toBeNull();
    expect(m.annonces).toEqual([]);
    expect(document.body.textContent).not.toContain("changé");
  });

  it("envoyé : « Envoi… » sans succès ; succès annoncé seulement quand le nom revient du groupe", async () => {
    m.renommer.mockImplementation((n: string) => ((vue.renommage = { etat: "attente", nom: n }), "ok"));
    await monter();
    await soumettre("Famille");
    expect(document.querySelector("[data-salon-nom-etat=attente]")!.textContent).toBe("Envoi…");
    expect(m.annonces).toEqual([]);
    expect(document.querySelector("h1")!.textContent).toBe("Discussion");
    vue.nom = "Famille";
    vue.renommage = { etat: "accepte", nom: "Famille" };
    await settle();
    expect(document.querySelector("h1")!.textContent).toBe("Famille");
    expect(document.querySelector("[data-salon-nom-etat]")).toBeNull();
    expect(m.annonces).toEqual(["Nom de la discussion changé pour tous les membres."]);
  });

  it("abandonné après coup (rejoué puis refusé) : dit, jamais annoncé comme changé", async () => {
    m.renommer.mockImplementation((n: string) => ((vue.renommage = { etat: "attente", nom: n }), "ok"));
    await monter();
    await soumettre("Famille");
    vue.renommage = { etat: "refuse", nom: "Famille", raison: "ancienne_version" };
    await settle();
    expect(document.querySelector("[data-salon-nom-etat=refuse]")!.textContent).toContain("version précédente");
    expect(m.annonces).toEqual([]);
  });
  it("CONV-13 : 41 émojis ne sont plus coupés en silence ; compteur, puis refus du moteur dit", async () => {
    m.renommer.mockReturnValue("invalide");
    await monter();
    const nom = "🎉".repeat(41);
    await soumettre(nom);
    // Rien n'est tronqué par le champ (maxlength compte en UTF-16) : le moteur reçoit tout.
    expect(m.renommer).toHaveBeenCalledWith(nom);
    expect(document.querySelector("[data-salon-nom-compte]")!.textContent).toBe("41 / 40");
    expect(document.querySelector("#salon-nom-err")!.textContent).toContain("40 caractères au plus");
  });
});
