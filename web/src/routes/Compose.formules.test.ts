// @vitest-environment happy-dom
// Pass payé sur l'appareil : la liste des formules reçue par le composeur choisit Pro d'office,
// sans boucle d'effets (effect_update_depth_exceeded, constaté le 3 décembre avec un accès offert).
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it } from "vitest";
import { formatBytes } from "../i18n/format";
import { limitesDe, type Formule } from "../limits";

const { setLang } = await import("../i18n/i18n.svelte");
const { default: Compose } = await import("./Compose.svelte");

let c: Record<string, unknown> | null = null;
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
});

it("formules [plus, pro] : Pro choisi une fois, aucune boucle", () => {
  setLang("fr");
  const vues: Formule[] = [];
  c = mount(Compose as never, { target: document.body, props: { formules: ["plus", "pro"], onformule: (f: Formule) => vues.push(f) } }) as Record<string, unknown>;
  expect(() => flushSync()).not.toThrow();
  expect(vues.at(-1)).toBe("pro");
  expect(vues.filter((f) => f === "pro")).toHaveLength(1);
  // Voile de dépôt : la limite de Pro, pas celle de l'offre gratuite.
  expect(document.querySelector(".overlay")!.textContent).toContain(formatBytes(limitesDe("pro").contentMax, "fr"));
});
