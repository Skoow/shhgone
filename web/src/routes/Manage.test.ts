// @vitest-environment happy-dom
// Page de gestion (UI §9.6, refondue le 3 décembre, D42-74) : une carte au visuel de celles de
// « Partages » : état en mot (En cours / Terminé), « Se termine le … (dans …) » mis à jour chaque
// minute, ouvertures, « Supprimer ce partage » avec confirmation, puis « Supprimé » ; aucun nom de
// fichier ni contenu. Relecture toutes les 60 s page visible ; une relecture en vol ne fait pas
// réapparaître un partage supprimé.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import { NotFoundError } from "../index";

const status = vi.fn();
const destroy = vi.fn();
vi.mock("../index", async (orig) => ({
  ...(await orig<typeof import("../index")>()),
  shareStatus: (...a: unknown[]) => status(...a),
  destroyShare: (...a: unknown[]) => destroy(...a),
}));
const { default: Manage } = await import("./Manage.svelte");

const LINK = "https://x.test/#m" + "B".repeat(43);
const S = { opensUsed: 1, maxOpens: 3, expiresInS: 3600, state: "ready" };
const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  flushSync();
};
let app: Record<string, unknown> | null = null;
beforeEach(() => {
  setLang("fr");
  // happy-dom : pas d'animation (la dissolution est sautée, comme sans Web Animations).
  (Element.prototype as unknown as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  status.mockReset();
  destroy.mockReset();
});
const show = () => {
  app = mount(Manage as never, { target: document.body, props: { take: () => ({ kind: "m", link: LINK }) } }) as Record<string, unknown>;
  flushSync();
};
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;
const confirmer = async () => {
  button("Supprimer ce partage").click();
  await settle();
  [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Supprimer").at(-1)!.click();
  await settle();
};
const fin = () => document.querySelector("[data-share-end]")!.textContent!.replace(/[ \n\t]+/g, " ").trim();

describe("Manage", () => {
  it("carte comme dans Partages : En cours, fin sur une ligne (parenthèses en italique), ouvertures ; aucun nom de fichier", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 3, 9, 41, 0));
    status.mockResolvedValue(S);
    show();
    await settle();
    const carte = document.querySelector("[data-manage-card]")!;
    expect(carte.querySelector("[data-share-tag]")!.textContent).toBe("En cours");
    expect(fin()).toBe("Se termine le 3 déc. à 10 h 41 (dans 1 h)");
    expect(carte.querySelector("[data-share-end] .rel")).not.toBeNull();
    expect(carte.querySelector("[data-opens]")!.textContent).toBe("Ouvert 1 / 3");
    expect(carte.querySelector("h2")!.textContent).toBe("Votre partage");
    // Supprimer : bouton destructif en contour, confirmation d'abord.
    const del = button("Supprimer ce partage");
    expect(del.classList.contains("danger-line")).toBe(true);
    del.click();
    await settle();
    expect(destroy).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Supprimer ce partage pour tout le monde");
    // Plus de bouton « Actualiser » ni d'heure de lecture : relu seul chaque minute.
    expect(document.querySelector("[data-read-at]")).toBeNull();
  });

  it("temps restant mis à jour chaque minute ; relu toutes les 60 s page visible", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 3, 9, 41, 0));
    status.mockResolvedValue(S);
    show();
    await settle();
    expect(status).toHaveBeenCalledTimes(1);
    expect(fin()).toContain("(dans 1 h)");
    status.mockResolvedValue({ ...S, expiresInS: 3540, opensUsed: 2 });
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(status).toHaveBeenCalledTimes(2);
    expect(fin()).toContain("(dans 59 min)");
    expect(document.querySelector("[data-opens]")!.textContent).toBe("Ouvert 2 / 3");
  });

  it("absent du serveur (échu ou supprimé ailleurs) : Terminé, sans bouton de suppression", async () => {
    status.mockRejectedValue(new NotFoundError());
    show();
    await settle();
    expect(document.querySelector("[data-share-tag]")!.textContent).toBe("Terminé");
    expect(document.querySelector("[data-manage-ended]")!.textContent).toContain("n'existe plus");
    expect(button("Supprimer ce partage")).toBeUndefined();
  });

  it("relecture en vol pendant la suppression : l'écran reste « Supprimé »", async () => {
    vi.useFakeTimers();
    status.mockResolvedValueOnce(S);
    show();
    await settle();
    let late!: (s: typeof S) => void;
    status.mockReturnValueOnce(new Promise((r) => (late = r)));
    destroy.mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(60_000);
    await confirmer();
    await vi.advanceTimersByTimeAsync(300);
    await settle();
    expect(document.querySelector("h1")!.textContent).toBe("Supprimé");
    late(S);
    await settle();
    expect(document.querySelector("h1")!.textContent).toBe("Supprimé");
  });

  it("le lien de gestion seul suffit : suppression par son secret, puis « Supprimé » clair", async () => {
    status.mockResolvedValueOnce(S);
    show();
    await settle();
    destroy.mockResolvedValue(undefined);
    await confirmer();
    await new Promise((r) => setTimeout(r, 50));
    await settle();
    expect(destroy).toHaveBeenCalledWith(LINK, expect.any(String));
    expect(document.querySelector("h1")!.textContent).toBe("Supprimé");
    expect(document.querySelector("[data-manage-deleted]")!.textContent).toContain("Ce partage est supprimé pour tout le monde");
  });
});
