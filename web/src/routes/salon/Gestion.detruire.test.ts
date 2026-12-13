// @vitest-environment happy-dom
// « Détruire la discussion » dans les réglages (créateur) : un échec (429, coupure réseau) est dit,
// avec « Réessayer » ; jamais « détruit » tant que le serveur ne l'a pas fait (défaut de gravité
// moyenne trouvé le 6 décembre : l'échec était ignoré).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const detruire = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
let app: Record<string, unknown> | null = null;
let svelte: typeof import("svelte");

beforeEach(async () => {
  vi.resetModules();
  detruire.mockReset();
  vi.doMock("../../salon/salon.svelte", async (orig) => ({ ...(await orig<typeof import("../../salon/salon.svelte")>()), detruire }));
  svelte = await import("svelte");
  (await import("../../i18n/i18n.svelte")).setLang("fr");
  const { vue } = await import("../../salon/salon.svelte");
  vue.createur = true;
  vue.offrePayante = false;
  vue.places = 4;
  vue.finMs = Date.now() + 3600_000;
  const Gestion = (await import("./Gestion.svelte")).default;
  app = svelte.mount(Gestion as never, { target: document.body }) as Record<string, unknown>;
  svelte.flushSync();
});
afterEach(async () => {
  if (app) void svelte.unmount(app);
  app = null;
  document.body.innerHTML = "";
  vi.doUnmock("../../salon/salon.svelte");
});

const bouton = (nom: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === nom);
async function cliquer(b: HTMLButtonElement | undefined): Promise<void> {
  expect(b).toBeDefined();
  b!.click();
  svelte.flushSync();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  svelte.flushSync();
}

describe("Réglages : « Détruire la discussion » qui échoue", () => {
  it("échec (429 ou réseau) : erreur et « Réessayer » ; le second essai réussit, l'erreur part", async () => {
    detruire.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(document.querySelector("[data-detruire-echec]")).toBeNull();
    await cliquer(bouton("Détruire la discussion")[0]);
    await cliquer(bouton("Détruire la discussion").at(-1)); // confirmation
    expect(detruire).toHaveBeenCalledTimes(1);
    const err = document.querySelector("[data-detruire-echec]")!;
    expect(err.getAttribute("role")).toBe("alert");
    expect(err.textContent).toBe("La destruction n'a pas abouti. Réessayez.");
    expect(document.body.textContent).not.toMatch(/a été détruit/);
    await cliquer(bouton("Réessayer")[0]);
    expect(detruire).toHaveBeenCalledTimes(2);
    expect(document.querySelector("[data-detruire-echec]")).toBeNull();
    expect(bouton("Réessayer")).toHaveLength(0);
  });

  it("succès du premier coup : aucune erreur", async () => {
    detruire.mockResolvedValueOnce(true);
    await cliquer(bouton("Détruire la discussion")[0]);
    await cliquer(bouton("Détruire la discussion").at(-1));
    expect(detruire).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-detruire-echec]")).toBeNull();
  });
});
