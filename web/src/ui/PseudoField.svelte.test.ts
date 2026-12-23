// @vitest-environment happy-dom
// Pseudo du compte (conception compte §21.5, §21.15.2 ; liste de règles du 28 novembre) : règles
// cochées pendant la frappe, sans requête ; vérification 400 ms après la dernière frappe, seulement
// quand les règles sont tenues ; « Disponible » ou « Ce pseudo n'est pas disponible » (erreur reliée au champ) ; petit
// carré dans le champ (vide, rond, coche, croix), avec sa bulle (2 décembre) ; ligne rouge du
// motif précis sous le champ (2 décembre) ; une réponse en retard (frappe suivante) est ignorée.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang, t } from "../i18n/i18n.svelte";
import PseudoField from "./PseudoField.svelte";

let c: Record<string, unknown> | undefined;
beforeEach(() => {
  setLang("fr");
  vi.useFakeTimers();
});
afterEach(() => {
  if (c) void unmount(c);
  c = undefined;
  document.body.innerHTML = "";
  vi.useRealTimers();
});
function show(verifier: (p: string) => Promise<string>) {
  const v = vi.fn(verifier);
  c = mount(PseudoField as never, { target: document.body, props: { verifier: v } }) as Record<string, unknown>;
  flushSync();
  return { input: document.querySelector("input")!, v };
}
const type = (i: HTMLInputElement, s: string) => {
  i.value = s;
  i.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
};
const settle = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  flushSync();
};
const status = () => document.querySelector("[data-pseudo-status]")?.textContent?.trim() ?? "";
const carre = () => document.querySelector("[data-field-status]")!.getAttribute("data-field-status");
const regle = (id: string) => document.querySelector(`[data-regle=${id}]`)!.getAttribute("data-etat");
/** Ligne rouge sous la liste (vide si rien ne va mal), lecteurs d'écran compris. */
const ligne = () => document.querySelector("[data-pseudo-err]")!.textContent!.trim();
/** Ce que la ligne montre à l'écran (sans le texte réservé aux lecteurs d'écran). */
const vue = () => [...document.querySelector("[data-pseudo-err]")!.querySelectorAll("span:not(.sr-only):not([aria-hidden])")].map((e) => e.textContent).join("");
/** Bulle du carré : bouton nommé, et texte de la bulle (role="tooltip", reliée au bouton). */
function bulle(): { nom: string; texte: string } | null {
  const b = document.querySelector<HTMLButtonElement>("[data-pseudo-tip]");
  if (!b) return null;
  const tip = document.getElementById(b.getAttribute("aria-describedby")!)!;
  expect(tip.getAttribute("role")).toBe("tooltip");
  return { nom: b.getAttribute("aria-label")!, texte: tip.textContent!.trim() };
}

describe("PseudoField", () => {
  it("vide : règles affichées, rien coché ni barré, carré vide ; plus de paragraphe d'aide", () => {
    const { input } = show(async () => "libre");
    expect(document.querySelector("label")!.textContent).toBe("Pseudo");
    expect(carre()).toBe("vide");
    expect([regle("lettres"), regle("longueur"), regle("speciaux")]).toEqual(["neutre", "neutre", "neutre"]);
    expect(document.querySelector("[data-regle=disponible]")).toBeNull();
    const regles = [...document.querySelectorAll("[data-pseudo-regles] li")].map((l) => l.textContent!.replace(/\s+/g, " ").trim());
    // Liste découpée (2 décembre, D42-65) : lettres et chiffres, longueur, majuscules et
    // minuscules avec les caractères spéciaux, puis l'information.
    // Trois lignes (8 décembre), dans cet ordre ; la place de - et _ n'est plus listée.
    expect(regles[0]).toContain("Lettres majuscules et minuscules, chiffres");
    expect(regles[1]).toContain("Caractères spéciaux : - et _");
    expect(regles[2]).toContain("De 2 à 24 caractères");
    expect(document.body.textContent).not.toContain("entre deux lettres ou chiffres");
    expect(regles[3]).toBe("Majuscules permises : Lea et lea sont le même pseudo. Vu par les membres de vos discussions. Corrections libres jusqu'à la fin du lendemain de l'inscription (minuit UTC), puis 3 changements sur 12 mois au plus.");
    // Règle du pseudo (réponses finales du 6 décembre, n° 4) : jamais « 24 h ».
    expect(regles[3]).not.toMatch(/24\s*h/u);
    expect(document.body.textContent).not.toContain("Lettres et chiffres sans accent (A-Z, 0-9). Vu par");
    // Les règles décrivent le champ.
    expect(input.getAttribute("aria-describedby")).toContain(document.querySelector("[data-pseudo-regles]")!.id);
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });
  it("frappe : règles cochées ou barrées tout de suite, état dit en texte ; aucune requête tant qu'elles ne sont pas tenues", async () => {
    const { input, v } = show(async () => "libre");
    type(input, "L");
    expect([regle("lettres"), regle("longueur"), regle("speciaux")]).toEqual(["ok", "ko", "ok"]);
    expect(document.querySelector("[data-regle=longueur]")!.textContent).toContain("non respectée");
    expect(carre()).toBe("ko");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    type(input, "Lé");
    expect([regle("lettres"), regle("longueur"), regle("speciaux")]).toEqual(["ko", "ok", "ok"]);
    // Séparateur mal placé : les trois lignes tenues, mais la ligne rouge sous le champ le dit.
    type(input, "Le-");
    expect([regle("lettres"), regle("longueur"), regle("speciaux")]).toEqual(["ok", "ok", "ok"]);
    expect(ligne()).toBe("- et _ doivent être entre deux lettres ou chiffres");
    expect(carre()).toBe("ko");
    // Un caractère spécial autre que - et _ fait passer la ligne 2 au rouge, pas la ligne 1.
    type(input, "Le!a");
    expect([regle("lettres"), regle("speciaux")]).toEqual(["ok", "ko"]);
    await settle(1000);
    expect(v).not.toHaveBeenCalled();
  });
  it("vérification 400 ms après la dernière frappe, une seule fois ; rond puis coche verte, « Disponible »", async () => {
    const { input, v } = show(async () => "libre");
    type(input, "Le");
    await settle(200);
    type(input, "Lea");
    expect(carre()).toBe("verif");
    await settle(399);
    expect(v).not.toHaveBeenCalled();
    await settle(1);
    expect(v).toHaveBeenCalledTimes(1);
    expect(v).toHaveBeenCalledWith("Lea");
    expect(status()).toBe("Disponible");
    expect(carre()).toBe("ok");
    expect([regle("lettres"), regle("longueur"), regle("speciaux")]).toEqual(["ok", "ok", "ok"]);
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });
  it("« Ce pseudo n'est pas disponible » : croix, ligne rouge reliée au champ (région polie), bulle « Pas disponible »", async () => {
    const { input } = show(async () => "pris");
    type(input, "Lea");
    await settle(400);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(carre()).toBe("ko");
    const ids = input.getAttribute("aria-describedby")!.split(" ");
    expect(ids.map((id) => document.getElementById(id)!.textContent).join(" ")).toContain("Ce pseudo n'est pas disponible");
    expect(ligne()).toBe("Ce pseudo n'est pas disponible");
    const err = document.querySelector("[data-pseudo-err]")!;
    expect(err.getAttribute("aria-live")).toBe("polite");
    expect(err.querySelector("svg")).not.toBeNull(); // petite croix
    expect(bulle()).toEqual({ nom: "Pas disponible", texte: "Pas disponible" });
  });
  it("bulle de la coche : « Disponible » (survol, focus, lecteurs d'écran) ; aucune bulle pendant la vérification ni champ vide", async () => {
    const { input } = show(async () => "libre");
    expect(bulle()).toBeNull();
    type(input, "Lea");
    expect(bulle()).toBeNull(); // rond qui tourne
    await settle(400);
    expect(bulle()).toEqual({ nom: "Disponible", texte: "Disponible" });
    expect(ligne()).toBe("");
    // Survol à la souris : la bulle s'ouvre.
    const b = document.querySelector<HTMLButtonElement>("[data-pseudo-tip]")!;
    const tip = document.getElementById(b.getAttribute("aria-describedby")!)!;
    expect(tip.hidden).toBe(true);
    const ev = new Event("pointerenter") as Event & { pointerType: string };
    Object.defineProperty(ev, "pointerType", { value: "mouse" });
    b.dispatchEvent(ev);
    flushSync();
    expect(tip.hidden).toBe(false);
  });
  it("forme refusée : motif précis dans la bulle et pour les lecteurs d'écran ; à l'écran, seulement s'il n'est pas déjà dans la liste ; rien tant que le champ est vide", async () => {
    const { input, v } = show(async () => "libre");
    const cas: [string, string, string, boolean][] = [
      ["Lea!", "Caractères non autorisés\u202f: seulement A-Z, 0-9, -\u00a0et\u00a0_", "Caractères non autorisés", false],
      ["Léa", "Caractères non autorisés\u202f: seulement A-Z, 0-9, -\u00a0et\u00a0_", "Caractères non autorisés", false],
      ["L", "2\u202fcaractères au moins", "Trop court", false],
      ["A".repeat(25), "24\u202fcaractères au plus", "Trop long", false],
      ["-Lea", "- et _ doivent être entre deux lettres ou chiffres", "Séparateur mal placé", true],
      ["Le__a", "- et _ doivent être entre deux lettres ou chiffres", "Séparateur mal placé", true],
    ];
    for (const [saisie, msg, court, montre] of cas) {
      type(input, saisie);
      expect(ligne(), saisie).toBe(msg);
      expect(vue(), saisie).toBe(montre ? msg : "");
      expect(bulle(), saisie).toEqual({ nom: court, texte: court });
      expect(input.getAttribute("aria-describedby"), saisie).toContain(document.querySelector("[data-pseudo-err]")!.id);
    }
    type(input, "");
    expect(ligne()).toBe("");
    expect(bulle()).toBeNull();
    expect(input.getAttribute("aria-describedby")).not.toContain(document.querySelector("[data-pseudo-err]")!.id);
    await settle(1000);
    expect(v).not.toHaveBeenCalled();
  });
  it("anglais : « This username is not available », bulle « Not available » ; « Available »", async () => {
    setLang("en");
    const { input } = show(async (p) => (p === "Lea" ? "pris" : "libre"));
    type(input, "Lea");
    await settle(400);
    expect(ligne()).toBe("This username is not available");
    expect(bulle()).toEqual({ nom: "Not available", texte: "Not available" });
    type(input, "Le--a");
    expect(vue()).toBe("- and _ must be between two letters or digits");
    type(input, "Lea!");
    expect(ligne()).toBe("Characters not allowed: only A-Z, 0-9, -\u00a0and\u00a0_");
    type(input, "Leo");
    await settle(400);
    expect(bulle()).toEqual({ nom: "Available", texte: "Available" });
  });
  it("refus du moteur : messages exacts (§39.4)", async () => {
    for (const [code, msg] of [["pseudo_reserve", "Ce pseudo n'est pas disponible."], ["pseudo_caracteres", t("account.err.pseudoCaracteres")], ["pseudo_longueur", t("account.err.pseudoLongueur")]]) {
      const { input } = show(async () => code!);
      type(input, "Admin");
      await settle(400);
      expect(input.getAttribute("aria-invalid"), code).toBe("true");
      expect(document.body.textContent, code).toContain(msg);
      void unmount(c!);
      c = undefined;
      document.body.innerHTML = "";
    }
  });
  it("panne de la vérification : rien n'est affirmé ; `relance` la refait", async () => {
    let reponse: () => Promise<string> = () => Promise.reject(new Error("reseau"));
    const props = $state({ verifier: vi.fn(() => reponse()), relance: 0 });
    c = mount(PseudoField as never, { target: document.body, props }) as Record<string, unknown>;
    type(document.querySelector("input")!, "Lea");
    await settle(400);
    expect(props.verifier).toHaveBeenCalledTimes(1);
    expect(carre()).toBe("attente");
    expect(status()).not.toContain("Disponible");
    reponse = async () => "libre";
    props.relance = 1;
    flushSync();
    await settle(400);
    expect(props.verifier).toHaveBeenCalledTimes(2);
    expect(carre()).toBe("ok");
  });
  it("« plus tard » (aucune étape encore) : rien n'est affirmé", async () => {
    const { input } = show(async () => "plus_tard");
    type(input, "Lea");
    await settle(400);
    expect(status()).toBe("La disponibilité sera vérifiée à l'étape suivante.");
    expect(carre()).toBe("attente");
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });
  it("réponse en retard d'une frappe précédente : ignorée", async () => {
    let first!: (v: string) => void;
    let n = 0;
    const { input } = show((p) => (n++ === 0 ? new Promise<string>((r) => (first = r)) : Promise.resolve(p === "Leo" ? "libre" : "pris")));
    type(input, "Lea");
    await settle(400);
    type(input, "Leo");
    await settle(400);
    expect(status()).toBe("Disponible");
    first("pris");
    await settle(0);
    expect(status()).toBe("Disponible");
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });
});

describe("pseudo avec accents (essais du 28 novembre)", () => {
  it("« Léa » : « Utiliser « Lea » » proposé ; un geste le pose et le vérifie", async () => {
    const { input, v } = show(async () => "libre");
    type(input, "Léa");
    const b = document.querySelector<HTMLButtonElement>("[data-sans-accent]")!;
    expect(b.textContent).toBe("Utiliser « Lea » (sans accent)");
    b.click();
    flushSync();
    expect(input.value).toBe("Lea");
    await settle(400);
    expect(v).toHaveBeenCalledWith("Lea");
    expect(document.querySelector("[data-sans-accent]")).toBeNull();
    // Un caractère qui n'a pas d'équivalent sans accent : rien de proposé.
    type(input, "Lea_!");
    expect(document.querySelector("[data-sans-accent]")).toBeNull();
  });
});
