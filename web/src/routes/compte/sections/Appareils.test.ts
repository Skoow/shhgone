// @vitest-environment happy-dom
// « Connexion ouverte » : une liste sans la session de cet appareil (fermée ailleurs) ne reste pas sur « Chargement ».
import { mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import { t } from "../../../i18n/i18n.svelte";

vi.mock("../../../account/session.svelte", async (original) => ({ ...(await original<object>()), appareils: vi.fn().mockResolvedValue([]) }));

it("session absente de la liste : dite fermée, plus de chargement", async () => {
  const { default: Appareils } = await import("./Appareils.svelte");
  const c = mount(Appareils, { target: document.body });
  await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toBe(t("account.session.closed")));
  expect(document.querySelector("[aria-busy]")).toBeNull();
  void unmount(c);
});
