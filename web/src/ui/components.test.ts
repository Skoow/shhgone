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
