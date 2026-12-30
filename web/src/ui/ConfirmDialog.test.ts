// @vitest-environment happy-dom
// Fenêtre Oui / Non : une action qui échoue se dit, la fenêtre reste ouverte et peut être relancée.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "../i18n/i18n.svelte";
import ConfirmDialog from "./ConfirmDialog.svelte";

let c: Record<string, unknown> | undefined;
afterEach(() => {
  if (c) void unmount(c);
  document.body.innerHTML = "";
});

it("échec de l'action : dit dans la fenêtre, qui reste ouverte ; réussite ensuite : elle se ferme", async () => {
  const onyes = vi.fn().mockRejectedValueOnce(new Error("panne")).mockResolvedValue(undefined);
  c = mount(ConfirmDialog, { target: document.body, props: { open: true, title: "T", message: "M", yesLabel: "Oui", noLabel: "Non", onyes } });
  flushSync();
  const dialogue = document.querySelector("dialog")!;
  const oui = () => document.querySelector<HTMLButtonElement>("[data-confirm-yes]")!.click();
  oui();
  await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toBe(t("account.err.autre")));
  expect(dialogue.open).toBe(true);
  oui();
  await vi.waitFor(() => expect(dialogue.open).toBe(false));
  expect(document.querySelector('[role="alert"]')).toBeNull();
});
