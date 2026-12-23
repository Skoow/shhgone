// @vitest-environment happy-dom
// Page de gestion (UI §9.6, refondue le 3 décembre, D42-74) : une carte au visuel de celles de
// « Partages » : état en mot (En cours / Terminé), « Se termine le … (dans …) » mis à jour chaque
// minute, ouvertures, « Supprimer ce partage » avec confirmation, puis « Supprimé » ; aucun nom de
// fichier ni contenu. Suivi en direct (PG-4, 6 décembre) par la surveillance de « Partages » ; une
// surveillance en vol ne fait pas réapparaître un partage supprimé.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import { LimitError, NotFoundError, ServerError } from "../index";

const status = vi.fn();
const destroy = vi.fn();
const watch = vi.fn();
/** Par défaut : la surveillance attend sans fin, jusqu'à son arrêt. */
const enAttente = (_s: unknown, _o: unknown, signal: AbortSignal) => new Promise((_ok, ko) => signal.addEventListener("abort", () => ko(new DOMException("annulé", "AbortError"))));
vi.mock("../index", async (orig) => ({
  ...(await orig<typeof import("../index")>()),
  shareStatus: (...a: unknown[]) => status(...a),
  destroyShare: (...a: unknown[]) => destroy(...a),
  watchShares: (...a: unknown[]) => watch(...a),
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
  watch.mockReset().mockImplementation(enAttente);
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
  it("première lecture en échec : ni « En cours » ni « Lecture de l'état… » ; « Réessayer », et relecture seule après la pause", async () => {
    vi.useFakeTimers();
    status.mockRejectedValue(new Error("reseau"));
    show();
    await settle();
    expect(document.querySelector("[role=alert]")).not.toBeNull();
    expect(document.querySelector("[data-share-tag]")).toBeNull();
    expect(document.body.textContent).not.toContain("Lecture de l'état");
    button("Réessayer").click();
    await settle();
    expect(status).toHaveBeenCalledTimes(2);
    status.mockResolvedValue(S);
    await vi.advanceTimersByTimeAsync(5000);
    await settle();
    expect(document.querySelector("[data-opens]")!.textContent).toBe("Ouvert 1 / 3");
    expect(document.querySelector("[role=alert]")).toBeNull();
    expect(button("Réessayer")).toBeUndefined();
    expect(watch).toHaveBeenCalledTimes(1);
  });

  it("écran quitté avant la première réponse : le suivi ne part pas", async () => {
    let repondre = (_: unknown) => undefined as void;
    status.mockReturnValue(new Promise((ok) => (repondre = ok)));
    show();
    void unmount(app!);
    app = null;
    repondre(S);
    await settle();
    expect(watch).not.toHaveBeenCalled();
  });

  it("suppression en échec : coupure, rien d'affirmé ; limite de débit et erreur du serveur, leur propre texte", async () => {
    status.mockResolvedValue(S);
    show();
    await settle();
    for (const [e, dit] of [
      [new Error("reseau"), "suppression pas confirmée"],
      [new LimitError(30, "rate"), "Trop de requêtes depuis votre connexion"],
      [new ServerError(false), "le serveur n'a pas répondu"],
    ] as const) {
      destroy.mockRejectedValueOnce(e);
      await confirmer();
      expect(document.querySelector("[role=alert]")!.textContent!.replace(/\s+/g, " ")).toContain(dit);
    }
  });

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
    // Plus de bouton « Actualiser » ni d'heure de lecture : suivi en direct.
    expect(document.querySelector("[data-read-at]")).toBeNull();
    // PG-5 : le lien de suppression n'est pas gardé dans l'adresse ; la page le dit.
    expect(document.querySelector("[data-manage-return]")!.textContent).toContain("rouvrez votre lien de gestion");
  });

  it("PG-4 : suivi en direct (surveillance, état connu envoyé) ; ouverture vue tout de suite ; temps restant chaque minute", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 3, 9, 41, 0));
    status.mockResolvedValue(S);
    let repondre!: (e: unknown) => void;
    watch.mockImplementationOnce(() => new Promise((r) => (repondre = r)));
    show();
    await settle();
    expect(status).toHaveBeenCalledTimes(1);
    expect(watch).toHaveBeenCalledTimes(1);
    expect(watch.mock.calls[0]![0]).toEqual([{ manage: LINK, opensUsed: 1, state: "ready" }]);
    expect(fin()).toContain("(dans 1 h)");
    repondre([{ opensUsed: 2, maxOpens: 3, expiresInS: 3600, state: "ready" }]);
    await settle();
    expect(document.querySelector("[data-opens]")!.textContent).toBe("Ouvert 2 / 3");
    // Relancée aussitôt avec l'état reçu ; plus aucune relecture par minuterie.
    expect(watch).toHaveBeenCalledTimes(2);
    expect(watch.mock.calls[1]![0]).toEqual([{ manage: LINK, opensUsed: 2, state: "ready" }]);
    await vi.advanceTimersByTimeAsync(60_000 + 50); // au début de la minute suivante (+ 50 ms, Manage.svelte)
    await settle();
    expect(status).toHaveBeenCalledTimes(1);
    expect(fin()).toContain("(dans 59 min)");
  });

  it("PG-4 : effacé pendant l'affichage (surveillance : absent) : Terminé, sans bouton de suppression", async () => {
    status.mockResolvedValue(S);
    watch.mockResolvedValueOnce([{ opensUsed: 0, maxOpens: 0, expiresInS: 0, state: "absent" }]);
    show();
    await settle();
    await settle();
    expect(document.querySelector("[data-share-tag]")!.textContent).toBe("Terminé");
    expect(button("Supprimer ce partage")).toBeUndefined();
  });

  it("absent du serveur (échu ou supprimé ailleurs) : Terminé, sans bouton de suppression", async () => {
    status.mockRejectedValue(new NotFoundError());
    show();
    await settle();
    expect(document.querySelector("[data-share-tag]")!.textContent).toBe("Terminé");
    expect(document.querySelector("[data-manage-ended]")!.textContent).toContain("n'existe plus");
    expect(button("Supprimer ce partage")).toBeUndefined();
  });

  it("surveillance en vol pendant la suppression : arrêtée ; l'écran reste « Supprimé »", async () => {
    vi.useFakeTimers();
    status.mockResolvedValueOnce(S);
    let late!: (e: unknown) => void;
    let signal!: AbortSignal;
    watch.mockImplementationOnce((_s: unknown, _o: unknown, sig: AbortSignal) => ((signal = sig), new Promise((r) => (late = r))));
    show();
    await settle();
    destroy.mockResolvedValue(undefined);
    await confirmer();
    await vi.advanceTimersByTimeAsync(300);
    await settle();
    expect(signal.aborted).toBe(true);
    expect(document.querySelector("h1")!.textContent).toBe("Supprimé");
    late([S]);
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

  it("suppression en échec (réseau) : le dit, carte toujours là, suivi repris ; puis introuvable : « Supprimé »", async () => {
    status.mockResolvedValue(S);
    show();
    await settle();
    expect(watch).toHaveBeenCalledTimes(1);
    destroy.mockRejectedValueOnce(new Error("reseau"));
    await confirmer();
    await settle();
    expect(document.querySelector("[data-manage-deleted]")).toBeNull();
    expect(document.querySelector("[data-share-tag]")!.textContent).toBe("En cours");
    expect(document.body.textContent).toContain("le partage n'a pas été supprimé");
    expect(watch).toHaveBeenCalledTimes(2);
    destroy.mockRejectedValueOnce(new NotFoundError());
    await confirmer();
    await vi.waitFor(() => {
      flushSync();
      expect(document.querySelector("h1")!.textContent).toBe("Supprimé");
    });
  });

  it("page cachée : suivi coupé, aucune requête ; visible : une lecture, puis le suivi", async () => {
    status.mockResolvedValue(S);
    show();
    await settle();
    const signal = watch.mock.calls[0]![2] as AbortSignal;
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(signal.aborted).toBe(true);
    expect([status.mock.calls.length, watch.mock.calls.length]).toEqual([1, 1]);
    visible.mockRestore();
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect([status.mock.calls.length, watch.mock.calls.length]).toEqual([2, 2]);
  });

  it("limite (429) : aucune nouvelle lecture avant l'attente demandée par le serveur", async () => {
    vi.useFakeTimers();
    status.mockResolvedValue(S);
    watch.mockRejectedValueOnce(new LimitError(30));
    show();
    await settle();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(watch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(watch).toHaveBeenCalledTimes(2);
  });
});
