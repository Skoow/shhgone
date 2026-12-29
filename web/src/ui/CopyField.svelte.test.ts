// @vitest-environment happy-dom
// CopyField : « Copié » ne vaut que pour la valeur copiée (« Générer un autre » du mot de passe).
import { flushSync, mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import CopyField from "./CopyField.svelte";

it("nouvelle valeur juste après une copie : « Copier », plus « Copié »", async () => {
  setLang("fr");
  vi.stubGlobal("navigator", { clipboard: { writeText: async () => undefined } });
  const props = $state({ label: "Mot de passe", value: "premier" });
  const c = mount(CopyField, { target: document.body, props });
  flushSync();
  const bouton = document.querySelector("button")!;
  bouton.click();
  await vi.waitFor(() => (flushSync(), expect(bouton.textContent).toContain("Copié")));
  props.value = "second";
  flushSync();
  expect(bouton.textContent).toContain("Copier");
  void unmount(c);
  vi.unstubAllGlobals();
});
