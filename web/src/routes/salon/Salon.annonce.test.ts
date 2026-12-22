// @vitest-environment happy-dom
// Page d'une discussion ouverte sans lien dans l'adresse : « Lien incomplet » n'est ni affiché ni
// annoncé tant que le lien gardé pour l'onglet n'a pas été cherché.
import { flushSync, mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { onAnnounce } from "../../ui/announce";

const lien = vi.hoisted(() => ({ rendre: (_: string | null) => undefined as void }));
vi.mock("../../salon/liens", async (orig) => ({
  ...(await orig<typeof import("../../salon/liens")>()),
  lienDeLOnglet: () => new Promise<string | null>((ok) => (lien.rendre = ok)),
}));
const reveiller = vi.hoisted(() => vi.fn());
vi.mock("../../salon/salon.svelte", async (orig) => ({ ...(await orig<typeof import("../../salon/salon.svelte")>()), reveiller }));
const Salon = (await import("./Salon.svelte")).default;

it("« Lien incomplet » seulement une fois sûr", async () => {
  setLang("fr");
  const dits: string[] = [];
  const fin = onAnnounce((x) => dits.push(x));
  const app = mount(Salon as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  await new Promise((ok) => setTimeout(ok, 20));
  expect(document.body.textContent).not.toContain("Lien incomplet");
  expect(dits).not.toContain("Lien incomplet");
  lien.rendre(null);
  await vi.waitFor(() => expect(document.body.textContent).toContain("Lien incomplet"));
  fin();
  void unmount(app);
});

it("connexion renouvelée quand le réseau revient ou après 30 s cachée, seulement réveillée avant", () => {
  let maintenant = 1_000_000;
  let etat = "visible";
  vi.spyOn(Date, "now").mockImplementation(() => maintenant);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => etat as DocumentVisibilityState);
  const montrer = (v: string) => {
    etat = v;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const app = mount(Salon as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  try {
    window.dispatchEvent(new Event("online"));
    montrer("hidden");
    maintenant += 29_999;
    montrer("visible");
    montrer("hidden");
    maintenant += 30_000;
    montrer("visible");
    expect(reveiller.mock.calls).toEqual([[true], [false], [true]]);
  } finally {
    void unmount(app);
    vi.restoreAllMocks();
  }
});
