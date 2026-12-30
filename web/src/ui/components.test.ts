// @vitest-environment happy-dom
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import { resetAnnounce } from "./announce";
import Banner from "./Banner.svelte";
import IconButton from "./IconButton.svelte";
import InlineConfirm from "./InlineConfirm.svelte";
import Segmented from "./Segmented.svelte";
import Sheet from "./Sheet.svelte";
import TextField from "./TextField.svelte";

const text = (s: string) => createRawSnippet(() => ({ render: () => `<span>${s}</span>` }));
const mounted: Record<string, unknown>[] = [];
function show(C: unknown, props: Record<string, unknown>) {
  const c = mount(C as never, { target: document.body, props }) as Record<string, unknown>;
  mounted.push(c);
  flushSync();
  return c;
}
const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  flushSync();
};

beforeEach(() => setLang("fr"));
afterEach(() => {
  while (mounted.length) void unmount(mounted.pop()!);
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetAnnounce();
});

describe("IconButton", () => {
  it("le nom accessible vient de label ; label est obligatoire dans le type", () => {
    show(IconButton, { label: "Retirer", children: text("x") });
    expect(document.querySelector("button")!.getAttribute("aria-label")).toBe("Retirer");
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "IconButton.svelte"), "utf8");
    expect(src).toMatch(/\n\s+label: string;/); // ni « label?: » ni valeur par défaut
  });
});

describe("Segmented", () => {
  it("radiogroup nommé, un seul coché, la valeur suit le choix", () => {
    const opts = [
      { value: 1, label: "1 h" },
      { value: 12, label: "12 h" },
    ];
    show(Segmented, { label: "Durée", options: opts, value: 12 });
    const g = document.querySelector('[role="radiogroup"]')!;
    expect(g.getAttribute("aria-label")).toBe("Durée");
    const radios = [...g.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.checked)).toEqual([false, true]);
    radios[0]!.click();
    flushSync();
    expect(radios.map((r) => r.checked)).toEqual([true, false]);
  });
});

describe("TextField", () => {
  it("label relié, erreur par aria-describedby, aucun attribut style", () => {
    show(TextField, { label: "Mot de passe", error: "Trop court", hint: "12 caractères", autocomplete: "one-time-code" });
    const i = document.querySelector("input")!;
    const label = document.querySelector("label")!;
    expect(label.htmlFor).toBe(i.id);
    expect(i.getAttribute("aria-invalid")).toBe("true");
    const ids = i.getAttribute("aria-describedby")!.split(" ");
    expect(ids.map((id) => document.getElementById(id)!.textContent)).toEqual(["12 caractères", "Trop court"]);
    expect(document.getElementById(ids[1]!)!.getAttribute("role")).toBe("alert");
    expect(i.getAttribute("autocomplete")).toBe("one-time-code");
  });
});

describe("Banner", () => {
  it("danger -> alert ; info et warn -> status ; une action au plus", () => {
    show(Banner, { kind: "danger", children: text("x"), action: { label: "Réessayer", onpress: () => {} } });
    show(Banner, { kind: "warn", children: text("y") });
    const roles = [...document.querySelectorAll(".banner")].map((b) => b.getAttribute("role"));
    expect(roles).toEqual(["alert", "status"]);
    expect(document.querySelectorAll("button").length).toBe(1);
  });
});

describe("InlineConfirm", () => {
  it("remplace le bouton, focus sur Annuler, Annuler rend le focus au déclencheur", async () => {
    const onconfirm = vi.fn();
    show(InlineConfirm, { label: "Supprimer", message: "Sûr ?", confirmLabel: "Supprimer", onconfirm, kind: "danger" });
    const trigger = document.querySelector("button")!;
    trigger.focus();
    trigger.click();
    await settle();
    expect(document.querySelector('[role="group"]')).not.toBeNull();
    expect(document.activeElement?.textContent).toContain("Annuler");
    expect(onconfirm).not.toHaveBeenCalled();
    (document.activeElement as HTMLButtonElement).click();
    await settle();
    expect(document.activeElement?.textContent).toContain("Supprimer");
  });
  it("Confirmer appelle onconfirm une fois", async () => {
    const onconfirm = vi.fn();
    show(InlineConfirm, { label: "Go", message: "Sûr ?", confirmLabel: "Oui", onconfirm });
    document.querySelector("button")!.click();
    await settle();
    const yes = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Oui"))!;
    yes.click();
    yes.click();
    expect(onconfirm).toHaveBeenCalledTimes(1);
  });
  // Campagne d'essais du 6 décembre (PG-11).
  it("Échap = Annuler (focus rendu au déclencheur) ; describedby relie le déclencheur et la question à leur objet", async () => {
    const onconfirm = vi.fn();
    show(InlineConfirm, { label: "Supprimer", message: "Sûr ?", confirmLabel: "Oui", onconfirm, describedby: "carte-x" });
    const trigger = document.querySelector("button")!;
    expect(trigger.getAttribute("aria-describedby")).toBe("carte-x");
    trigger.focus();
    trigger.click();
    await settle();
    const groupe = document.querySelector('[role="group"]')!;
    expect(groupe.getAttribute("aria-describedby")).toBe("carte-x");
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(document.querySelector('[role="group"]')).toBeNull();
    expect(document.activeElement?.textContent).toContain("Supprimer");
    expect(onconfirm).not.toHaveBeenCalled();
  });
});

describe("Sheet", () => {
  it("showModal, Échap/close ferme et le focus revient au déclencheur", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const onclose = vi.fn();
    let open = false;
    const props = {
      get open() {
        return open;
      },
      set open(v: boolean) {
        open = v;
      },
      title: "QR",
      children: text("contenu"),
      onclose,
    };
    show(Sheet, props);
    let dlg = document.querySelector("dialog")!;
    expect(dlg.open).toBe(false);
    // Sans $state en test : le parent « change » la prop puis on remonte le composant.
    open = true;
    void unmount(mounted.pop()!);
    show(Sheet, props);
    await settle();
    dlg = document.querySelector("dialog")!;
    expect(dlg.open).toBe(true);
    expect(dlg.getAttribute("aria-labelledby")).toBeTruthy();
    expect(dlg.textContent).toContain("contenu");
    opener.blur();
    dlg.close(); // ce que fait Échap
    await settle();
    await new Promise((r) => setTimeout(r, 0));
    expect(props.open).toBe(false);
    expect(document.activeElement).toBe(opener);
    expect(onclose).toHaveBeenCalled();
  });
});

describe("InlineConfirm : Annuler inactif pendant l'action (mineur 5)", () => {
  it("Annuler désactivé tant que onconfirm s'exécute", async () => {
    let release!: () => void;
    const onconfirm = vi.fn(() => new Promise<void>((r) => (release = r)));
    show(InlineConfirm, { label: "Go", message: "Sûr ?", confirmLabel: "Oui", onconfirm });
    document.querySelector("button")!.click();
    await settle();
    const [cancel, yes] = [...document.querySelectorAll<HTMLButtonElement>('[role="group"] button')];
    yes!.click();
    flushSync();
    expect(cancel!.disabled).toBe(true);
    cancel!.click();
    expect(document.querySelector('[role="group"]')).not.toBeNull(); // pas de retour au bouton d'origine
    release();
    await settle();
    expect(document.querySelector('[role="group"]')).toBeNull();
  });
});

describe("InlineConfirm : une action confirmée n'est lancée qu'une fois", () => {
  it("téléphone : feuille refermée pendant l'action, second appui sur la question revenue dans la page", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const onconfirm = vi.fn(() => new Promise<void>(() => undefined));
    show(InlineConfirm, { label: "Détruire", message: "Sûr ?", confirmLabel: "Oui", onconfirm });
    document.querySelector("button")!.click();
    await settle();
    const oui = () => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent!.trim() === "Oui");
    const dlg = document.querySelector("dialog")!;
    expect(dlg.contains(oui()[0]!)).toBe(true);
    oui()[0]!.click();
    flushSync();
    dlg.close();
    await settle();
    for (const b of oui()) b.click();
    expect(onconfirm).toHaveBeenCalledTimes(1);
  });
});

describe("Sheet : clic sur le fond", () => {
  it("ferme si l'appui a commencé sur le fond, jamais après une sélection commencée dedans", async () => {
    show(Sheet, { open: true, title: "Renommer", children: text("champ") });
    await settle();
    const dlg = document.querySelector("dialog")!;
    dlg.getBoundingClientRect = () => ({ left: 100, right: 200, top: 100, bottom: 200 }) as DOMRect;
    const a = (type: string, x: number) => dlg.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 150, bubbles: true }));
    a("pointerdown", 150);
    a("click", 10);
    expect(dlg.open).toBe(true);
    a("pointerdown", 10);
    a("click", 10);
    expect(dlg.open).toBe(false);
  });
});
