// @vitest-environment happy-dom
// Lien d'invitation illisible (réseau, serveur) : il n'est plus dans l'adresse, « Réessayer » le rouvre.
import { flushSync, mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";

const ouverts = vi.hoisted(() => [] as string[]);
vi.mock("../../salon/salon.svelte", async (orig) => {
  const vrai = await orig<typeof import("../../salon/salon.svelte")>();
  return {
    ...vrai,
    ouvrirInvitation: async (cle: Uint8Array) => {
      ouverts.push(cle.join());
      vrai.vue.erreur = ouverts.length === 1 ? { code: "reseau" } : null;
      vrai.vue.etape = ouverts.length === 1 ? "vide" : "motdepasse";
    },
  };
});
const Salon = (await import("./Salon.svelte")).default;

it("« Réessayer » rouvre le même lien, secret intact", async () => {
  setLang("fr");
  history.replaceState(null, "", `/room#c${"A".repeat(42)}E`);
  const app = mount(Salon as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  const bouton = () => [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === "Réessayer");
  await vi.waitFor(() => expect(bouton()).toBeTruthy());
  expect(location.hash).toBe("");
  bouton()!.click();
  await vi.waitFor(() => expect(document.querySelector("input[type=password]")).not.toBeNull());
  expect(ouverts).toHaveLength(2);
  expect(ouverts[1]).toBe(ouverts[0]);
  void unmount(app);
});
